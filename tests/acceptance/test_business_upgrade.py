"""Opt-in test of two trusted local EXE payloads against a temporary PG18 cluster.

Set M5_OLD_SETUP and M5_NEW_SETUP to the EXEs, and OFFLINE_TEST_PG_BIN as in
test_offline_recovery. No Windows services are registered.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

import pytest
from sqlalchemy import create_engine, text

from tests.acceptance.test_offline_recovery import recovery_databases, fingerprint


def unpack(exe, target):
    manifest = json.loads(exe.with_name('update.json').read_text(encoding='utf-8'))
    with exe.open('rb') as handle:
        assert hashlib.file_digest(handle, 'sha256').hexdigest() == manifest['sha256']
    with ZipFile(exe) as package:
        assert package.testzip() is None
        assert 'GB1S.zip' in package.namelist()
        assert not any(n.startswith(('docs/', '.local/', 'tests/', '.git/')) or
                       Path(n).name in {'deepseek-settings.json', 'store.json', 'cluster.json'}
                       for n in package.namelist())
        package.extractall(target)
    return manifest['version']


def runtime(folder, config, program):
    # Credentials travel only through stdin. The child loads the bundled interpreter and packages.
    subprocess.run([folder / 'python/python.exe', '-c',
        'import json,sys,manage; config=json.load(sys.stdin);' + program],
        cwd=folder, input=json.dumps(config).encode(), check=True, timeout=120,
        env={**os.environ, 'DEEPSEEK_API_KEY': '', 'QA_PROJECT': str(Path(__file__).resolve().parents[2]),
             'QA_SITE': str(Path(sys.prefix) / 'Lib/site-packages')})


@pytest.mark.skipif(not (os.getenv('M5_OLD_SETUP') and os.getenv('M5_NEW_SETUP')), reason='Supply local release pair')
def test_packaged_business_upgrade(recovery_databases, tmp_path):
    manager, source, target = recovery_databases
    old, new = tmp_path / 'old', tmp_path / 'new'
    assert unpack(Path(os.environ['M5_OLD_SETUP']), old) in ('1.0.3', '1.1.0', '1.2.0')
    assert unpack(Path(os.environ['M5_NEW_SETUP']), new) == '1.3.0'
    for path in ('app/service_records/tickets.py', 'app/web/tickets.js', 'app/web/service-archive.js',
                 'migrations/versions/0029_sale_orders.py', 'migrations/versions/0030_supplier_entries.py',
                 'app/inventory/suppliers.py', 'app/inventory/purchase_export.py', 'app/sales.py', 'app/activity.py',
                 'app/web/sales.js', 'app/web/sales.css', 'app/service_records/customers.py',
                 'migrations/versions/0028_customer_note.py',
                 'migrations/versions/0027_billing.py', 'app/billing.py','app/billing_export.py','app/web/billing.js','app/web/billing.css',
                 'migrations/versions/0026_customer_links.py', 'app/business_report.py', 'app/business_analysis.py', 'app/web/business-report.js',
                 'app/web/business-report.css', 'app/web/app.js', 'app/web/index.html'):
        assert (new / path).read_bytes() == Path(path).read_bytes()
    runtime(old, source, """
import os
from app.updates import VERSION
from app.main import create_app
from app.config import Settings
assert VERSION in ('1.0.3', '1.1.0', '1.2.0')
# Only fixture helpers and pytest come from the development checkout.
sys.path.extend([os.environ['QA_PROJECT'], os.environ['QA_SITE']])
from tests.acceptance.test_offline_recovery import seed_sample, OWNER
manage.migrate(config)
manage.owner_setup(config, OWNER['username'], OWNER['password'], True)
seed_sample(create_app(Settings(**config)))
""")
    before = fingerprint(source)
    # Historical customers must gain only a null note.
    engine = create_engine(source['database_url'], hide_parameters=True)
    with engine.connect() as db:
        customers = sorted(db.execute(text(
            'SELECT row_to_json(t)::text FROM (SELECT customers.*, NULL::varchar AS note FROM customers) t'
        )).scalars())
    engine.dispose()
    empty = hashlib.sha256(b'[]').hexdigest()
    expected = dict(before, service_tickets=empty, service_customer_links=empty,billing_entries=empty, sale_orders=empty, supplier_entries=empty,
                    customers=hashlib.sha256(json.dumps(customers, ensure_ascii=False).encode()).hexdigest(),
                    alembic_version=hashlib.sha256(json.dumps(['{"version_num":"0030_supplier_entries"}']).encode()).hexdigest())
    backup = tmp_path / 'before.zip'
    manager.create_backup(source, backup)
    runtime(new, source, 'manage.migrate(config)')
    assert fingerprint(source) == expected
    manager.restore(target, backup)
    runtime(new, target, 'manage.migrate(config)')
    assert fingerprint(target) == expected
    for db in (source, target):
        runtime(new, db, """
from app.main import create_app
from app.config import Settings
from fastapi.testclient import TestClient
with TestClient(create_app(Settings(**config))) as client:
    def post(path, body):
        csrf = client.get('/api/auth/csrf').json()['csrf_token']
        return client.post(path, json=body, headers={'origin':config['origin'], 'x-csrf-token':csrf})
    assert post('/api/auth/login', {'username':'demo-owner','password':'Sample-Owner-Password-123'}).is_success
    assert client.get('/api/version').json()['version'] == '1.3.0'
    assert client.get('/api/tickets').json()['items'] == []
    summary = client.get('/api/reports/business?details=true').json()
    assert summary['snapshot']['inventory'] == {'on_hand':12, 'reserved':3, 'available':9}
    assert summary['snapshot']['payable_cents'] == 5000
    assert client.get('/web/business-report.js').is_success
    assert post('/api/reports/analysis', {'question':'今天库存'}).json()['source'] == 'local'
""")
