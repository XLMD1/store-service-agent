"""Set STORE_SETUP_DIR to the folder containing v1.3.0, v2.0.0 and v2.0.1.

Uses OFFLINE_TEST_PG_BIN and a disposable PostgreSQL cluster. Windows service,
registry, desktop and runtime setup operations are isolated from the host.
"""
import json
import os
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, text

from tests.acceptance.test_business_upgrade import runtime, unpack
from tests.acceptance.test_offline_recovery import fingerprint, recovery_databases


def original_rows(engine, columns):
    with engine.connect() as db:
        return {name: sorted(db.execute(text(
            f'SELECT row_to_json(t)::text FROM (SELECT {fields} FROM "{name}") t'
        )).scalars()) for name, fields in columns.items()}


@pytest.mark.skipif(not os.getenv('STORE_SETUP_DIR'), reason='Supply local release packages')
@pytest.mark.parametrize('version', ['1.3.0', '2.0.0'])
def test_packaged_upgrade(recovery_databases, version):
    m, source, target = recovery_databases
    packages = Path(os.environ['STORE_SETUP_DIR'])
    old, new = (m.ROOT / 'releases' / uuid4().hex for _ in range(2))
    for tag, folder in [(version, old), ('2.0.1', new)]:
        assert unpack(packages / f'v{tag}' / f'门店助手-v{tag}-Win10-x64.exe', folder) == tag
    runtime(old, source, """
import os
from app.main import create_app
from app.config import Settings
sys.path.extend([os.environ['QA_PROJECT'], os.environ['QA_SITE']])
from tests.acceptance.test_offline_recovery import seed_sample, OWNER
manage.migrate(config)
manage.owner_setup(config, OWNER['username'], OWNER['password'], True)
seed_sample(create_app(Settings(**config)))
manage.create_backup(config, manage.DATA / 'manual.zip')
""")
    manual = m.DATA / 'manual.zip'
    digest = m.checksum(manual)
    m.CONFIG.write_text(json.dumps(source))
    (m.ROOT / 'active').write_text(old.name)
    stale = m.DATA / ('upgrade-' + uuid4().hex + '.zip')
    stale.write_bytes(b'old')
    originals = {p.name: m.checksum(p) for p in Path(source['source_files_dir']).glob('*.original')}
    assert originals
    engine = create_engine(source['database_url'], hide_parameters=True)
    inspector = inspect(engine)
    columns = {name: ','.join('"' + c['name'] + '"' for c in inspector.get_columns(name))
               for name in inspector.get_table_names() if name != 'alembic_version'}
    before = original_rows(engine, columns)
    runtime(new, source, """
import builtins, os, subprocess
from types import SimpleNamespace
from unittest.mock import MagicMock
from pathlib import Path
root = manage.ROOT
old = root / 'releases' / (root / 'active').read_text()
os.environ.update(PUBLIC=str(root), ProgramData=str(root))
(root / 'Desktop').mkdir()
(root / 'Microsoft/Windows/Start Menu/Programs').mkdir(parents=True)
builtins.input = lambda _: '1'
def isolated_run(args, **kwargs):
    if args[0] in (manage.SC, manage.RELEASE / 'vcredist_x64.exe'):
        return SimpleNamespace(returncode=0)
    assert args[0] in (manage.PG / 'pg_dump.exe', manage.PG / 'pg_restore.exe')
    return subprocess.run(args, **kwargs)
manage.subprocess = SimpleNamespace(run=isolated_run, DEVNULL=subprocess.DEVNULL)
manage.winreg = MagicMock()
manage.powershell = lambda _: None
manage.prepare_data_directory = manage.stop_web = manage.verified_start = lambda: None
manage.setup_cluster = lambda: config
manage.exists = lambda _: True
manage.database_command = lambda: f'"{old / "pg/bin/pg_ctl.exe"}" runservice -N StoreAssistantDB'
manage.install()
""")
    assert json.loads(m.CONFIG.read_text()) == source
    assert (m.ROOT / 'active').read_text() == new.name and old.is_dir()
    assert not stale.exists() and m.checksum(manual) == digest
    after = original_rows(engine, columns)
    engine.dispose()
    assert [name for name in before if before[name] != after[name]] == []
    backup, = m.DATA.glob('upgrade-*.zip')
    m.restore(target, backup)
    runtime(new, target, 'manage.migrate(config)')
    assert fingerprint(source) == fingerprint(target)
    for config in (source, target):
        assert {p.name: m.checksum(p) for p in Path(config['source_files_dir']).glob('*.original')} == originals
        runtime(new, config, """
from app.main import create_app
from app.config import Settings
from fastapi.testclient import TestClient
with TestClient(create_app(Settings(**config))) as client:
    csrf = client.get('/api/auth/csrf').json()['csrf_token']
    assert client.post('/api/auth/login', json={'username':'demo-owner','password':'Sample-Owner-Password-123'},
                       headers={'origin':config['origin'],'x-csrf-token':csrf}).is_success
    assert client.get('/api/version').json()['version'] == '2.0.1'
    assert client.get('/api/tickets').is_success
    assert client.get('/web/billing.js').is_success
    summary = client.get('/api/reports/business?details=true').json()['snapshot']
    assert summary['inventory'] == {'on_hand':12, 'reserved':3, 'available':9}
    assert summary['payable_cents'] == 5000
""")
