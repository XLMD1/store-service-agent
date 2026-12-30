"""Real PostgreSQL data recovery, not an EXE install or Windows service test.

Opt in with OFFLINE_TEST_PG_BIN pointing to PostgreSQL 18's bin directory.
Only a new temporary cluster on a free loopback port is used.
"""
from dataclasses import replace
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
from uuid import uuid4
from zipfile import ZipFile

from fastapi.testclient import TestClient
import psycopg
import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.engine import make_url

from app.config import Settings
from app.main import create_app
from tests.integration.test_auth import OWNER, csrf, login
from tests.integration.test_inventory_agent import Planner, create_task, plan_inbound, run
from tests.integration.test_inventory_opening import add, balance, confirm, draft
from tests.integration.test_knowledge_versions import create_version, image_bytes, import_data, transition, transition_data
from tests.integration.test_service_archive import archive
from tests.integration.test_source_photos import photo, picture
from tests.integration.test_work_fees import BASE, decide, report, technician


@pytest.fixture
def recovery_databases(offline_manage, monkeypatch):
    m = offline_manage
    configured = os.environ.get('OFFLINE_TEST_PG_BIN')
    if not configured:
        pytest.skip('Set OFFLINE_TEST_PG_BIN to opt in to the isolated PostgreSQL recovery check')
    pg = Path(configured).resolve()
    for name in ('initdb', 'pg_ctl', 'pg_dump', 'pg_restore'):
        assert (pg / (name + '.exe')).is_file(), f'Missing PostgreSQL executable: {name}'
    monkeypatch.setattr(m, 'PG', pg)
    monkeypatch.setattr(m, 'RELEASE', Path(__file__).resolve().parents[2])
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    monkeypatch.setattr(m, 'PORT', str(port))
    password = secrets.token_hex(32)
    app_password = secrets.token_hex(32)
    m.prepare_data_directory()
    m.initialize_cluster(m.DATA / 'postgres', password)
    assert (m.DATA / 'postgres/PG_VERSION').read_text().strip() == '18'
    (m.DATA / 'cluster.json').write_text(json.dumps({'admin': password, 'app': app_password}))
    try:
        # A long-lived postgres child can inherit a PIPE on Windows and keep communicate() open.
        m.run(pg / 'pg_ctl.exe', '-D', m.DATA / 'postgres', '-l', m.DATA / 'postgres.log',
              '-o', f'-h 127.0.0.1 -p {port}', '-w', 'start',
              stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, timeout=30)
        registration = []
        with monkeypatch.context() as service:
            service.setattr(m, 'exists', lambda _: False)
            service.setattr(m, 'run', lambda *a, **k: registration.append(a))
            service.setattr(m, 'control', lambda *a: None)
            source = m.setup_cluster()
        request, = registration
        assert request[1:4] == ('register', '-N', m.DB_SERVICE)
        assert request[-6:] == ('-U', r'NT AUTHORITY\LocalService', '-S', 'auto', '-o', f'-p {port} -h 127.0.0.1')
        with psycopg.connect(host='127.0.0.1', port=port, user='store_admin', password=password,
                             dbname='postgres', autocommit=True, connect_timeout=5) as admin:
            admin.execute('CREATE DATABASE restored_store OWNER store_app')
        originals = m.DATA / 'restored-originals'
        originals.mkdir()
        target = {**source, 'database_url': make_url(source['database_url']).set(
                  database='restored_store').render_as_string(hide_password=False),
                  'source_files_dir': str(originals)}
        yield m, source, target
    finally:
        if (m.DATA / 'postgres/postmaster.pid').exists():
            m.run(pg / 'pg_ctl.exe', '-D', m.DATA / 'postgres', '-m', 'fast', '-w', 'stop',
                  stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, timeout=30)


def test_database_restart_during_retention_preserves_store(recovery_databases, monkeypatch):
    from tests.test_offline_install import release
    m, config, _ = recovery_databases
    m.migrate(config)
    m.owner_setup(config, OWNER['username'], OWNER['password'], False)
    seed_sample(create_app(Settings(**config)))
    before = fingerprint(config)
    pg = m.PG
    old, previous, current = (release(m, n) for n in '123')
    (m.ROOT / 'active').write_text(previous.name)
    cluster = m.DATA / 'postgres'
    command = [f'"{old / "pg/bin/pg_ctl.exe"}" runservice -N StoreAssistantDB -D "{cluster}"']

    def control(action, service):
        assert service == m.DB_SERVICE
        args = ['-m', 'fast', 'stop'] if action == 'Stop' else [
            '-l', m.DATA / 'postgres.log', '-o', f'-h 127.0.0.1 -p {m.PORT}', 'start']
        subprocess.run([pg / 'pg_ctl.exe', '-D', cluster, '-w', *args], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, timeout=30)

    with monkeypatch.context() as service:
        service.setattr(m, 'RELEASE', current)
        service.setattr(m, 'PG', current / 'pg/bin')
        service.setattr(m, 'control', control)
        service.setattr(m, 'database_command', lambda: command[-1])
        service.setattr(m, 'run', lambda *args: command.append(args[-1]))
        assert m.prepare_retention() == previous
    assert fingerprint(config) == before


def fingerprint(config):
    """All table contents, including raw scans/checkpoints; never print personal fields."""
    engine = create_engine(config['database_url'], hide_parameters=True)
    try:
        with engine.connect() as db:
            return {name: hashlib.sha256(json.dumps(sorted(
                db.execute(text(f'SELECT row_to_json(t)::text FROM "{name}" t')).scalars()),
                ensure_ascii=False).encode()).hexdigest() for name in inspect(db).get_table_names()}
    finally:
        engine.dispose()


def seed_sample(app):
    with TestClient(app) as owner, TestClient(app) as worker:
        login(owner)
        warehouse = add(owner, 'warehouses', {'name': '示例2号库'})
        model = add(owner, 'models', {'name': '示例型号A', 'aliases': []})
        customer = add(owner, 'customers', {'display_name': '虚构客户'})
        params = {'warehouse_id': warehouse['id'], 'model_id': model['id'],
                  't0': '2026-10-01T00:00:00+08:00', 'on_hand': 10,
                  'opening_reservations': [{'customer_id': customer['id'], 'remaining_quantity': 3,
                                            'basis_note': '虚构期初留货'}], 'basis_note': '虚构盘点'}
        assert confirm(owner, draft(owner, params)).status_code == 200
        app.state.agent_planner = Planner([plan_inbound(), {**plan_inbound(), 'quantity': 1}])
        task = run(owner, create_task(owner)).json()
        committed = task['items'][0]['draft']
        receipt = confirm(owner, committed).json()
        task = owner.get('/api/agent/tasks/' + task['id']).json()
        assert [item['state'] for item in task['items']] == ['completed', 'awaiting_confirmation']
        source = photo(owner, picture()).json()
        path = '/api/sources/' + source['id']
        response = owner.post(path + '/drafts', headers=csrf(owner), json={
            'request_id': str(uuid4()), 'fields': {'phone': '13800000000', 'address': '虚构恢复测试地址',
                                                 'problem': '虚构故障'}})
        assert response.status_code == 201, response.text
        archive(owner, path + '/drafts/' + response.json()['id'])
        technician(owner, worker, 'sample-tech')
        fee = decide(owner, report(worker), 'approve', amount_cents=5000, reason='虚构核定').json()
        manual = create_version(owner, import_data())
        assert transition(worker, manual, transition_data('review', 1)).status_code == 200
        assert transition(owner, manual, transition_data('publish', 2)).status_code == 200
        return params, task, committed, receipt, path, fee, manual


def test_v2_upgrade_preserves_existing_owner_and_desktop_session(recovery_databases):
    from alembic import command
    from alembic.config import Config
    from app.auth.service import digest, hash_password

    m, source, _ = recovery_databases
    config = Config('alembic.ini')
    config.attributes['database_url'] = source['database_url']
    command.upgrade(config, '0031_customer_archive')
    uid, token = str(uuid4()), secrets.token_hex(32)
    engine = create_engine(source['database_url'])
    try:
        with engine.begin() as db:
            db.execute(text("INSERT INTO users (id, username, password_hash, enabled) VALUES (:id, :name, :pw, true)"),
                       dict(id=uid, name=OWNER['username'], pw=hash_password(OWNER['password'])))
            db.execute(text("INSERT INTO user_roles (user_id, role) VALUES (:id, 'owner')"), dict(id=uid))
            db.execute(text("INSERT INTO auth_sessions (id, user_id, token_hash, csrf_hash, expires_at) "
                            "VALUES (:id, :uid, :token, :csrf, now() + interval '1 hour')"),
                       dict(id=str(uuid4()), uid=uid, token=digest(token), csrf=secrets.token_hex(32)))
    finally:
        engine.dispose()
    m.migrate(source)
    app = create_app(Settings(**source))
    try:
        with TestClient(app) as client:
            client.cookies.set('store_session', token)
            assert client.get('/api/auth/me').json()['id'] == uid
            assert client.get('/api/devices/personal').json()['days'] == 7
            client.cookies.clear()
            assert login(client).json()['id'] == uid
    finally:
        app.state.engine.dispose()


def test_migration_backup_restore_preserves_business_facts_and_receipts(recovery_databases):
    m, source, target = recovery_databases
    m.migrate(source)
    m.owner_setup(source, OWNER['username'], OWNER['password'], False)
    settings = replace(Settings(**source), deepseek_settings_file=str(m.DATA / 'disabled-provider.json'))
    app = create_app(settings)
    try:
        params, task, committed, receipt, path, fee, manual = seed_sample(app)
        # Exercise recovery with a paired phone and existing account secrets.
        with app.state.sessions.begin() as db:
            from app.auth.models import Device, User
            from app.auth.service import now
            owner = db.scalars(select(User).filter_by(username=OWNER['username'])).one()
            owner.draft_key = secrets.token_hex(32)
            owner.recovery_hash = secrets.token_hex(32)
            db.add(Device(user_id=owner.id, token_hash=secrets.token_hex(32),
                          state='active', label='sample phone', created=now()))
    finally:
        app.state.engine.dispose()
    connections = Path(source['source_files_dir']) / '.connections'
    connections.mkdir(exist_ok=True)
    (connections / 'server.key').write_bytes(b'sample-only')
    before = fingerprint(source)
    m.migrate(source)  # 1.0.1 and 1.0.2 have the same migration head; no artificial DDL upgrade claim.
    assert fingerprint(source) == before
    backup = m.DATA / 'sample-backup.zip'
    m.create_backup(source, backup)
    with ZipFile(backup) as archive_file:
        assert archive_file.testzip() is None
        assert not any('server.key' in name for name in archive_file.namelist())
        assert 'store.json' not in archive_file.namelist() and 'cluster.json' not in archive_file.namelist()
    m.restore(target, backup)
    m.migrate(target)
    assert fingerprint(target) == before
    m.reset_restored_sessions(target)
    engine = create_engine(target['database_url'])
    try:
        with engine.connect() as db:
            assert not db.scalar(text('SELECT count(*) FROM auth_sessions WHERE revoked_at IS NULL'))
            assert db.execute(text("SELECT state FROM lan_devices")).scalars().all() == ['revoked']
            assert not db.scalar(text("SELECT count(*) FROM users WHERE draft_key IS NOT NULL OR recovery_hash IS NOT NULL"))
    finally:
        engine.dispose()
    source_originals = {p.name: p.read_bytes() for p in Path(source['source_files_dir']).glob('*.original')}
    assert source_originals and {p.name: p.read_bytes() for p in Path(target['source_files_dir']).glob('*')} == source_originals
    restored = create_app(Settings(**target))
    try:
        with TestClient(restored) as owner, TestClient(restored) as worker:
            login(owner)
            login(worker, {'username': 'sample-tech', 'password': 'Sample-Stock-Password-123'})
            actual = balance(owner, params)
            assert (actual['on_hand'], actual['reserved'], actual['available']) == (12, 3, 9)
            assert owner.get(path + '/original').content == picture()
            assert owner.get(manual + '/scans/1').content == image_bytes()
            assert worker.get(BASE + '/' + fee['id']).json()['confirmed_cents'] == 5000
            task_path = '/api/agent/tasks/' + task['id']
            assert [item['state'] for item in owner.get(task_path).json()['items']] == ['completed', 'awaiting_confirmation']
            stable = fingerprint(target)
            assert confirm(owner, committed).json() == receipt
            assert owner.get('/api/operations/' + committed['operation_id']).json()['result'] == receipt
            assert fingerprint(target) == stable
            assert worker.get(path + '/original').status_code == 404
    finally:
        restored.state.engine.dispose()


@pytest.mark.parametrize('damage', ['checksum', 'extra', 'path'])
def test_damaged_backup_is_rejected_before_database_or_originals_change(offline_manage, tmp_path, monkeypatch, damage):
    m = offline_manage
    originals = tmp_path / 'originals'
    originals.mkdir()
    (originals / 'keep.original').write_bytes(b'existing sample')
    files = {'database.dump': b'sample dump'}
    if damage == 'path':
        files['../escape'] = b'bad path'
    hashes = {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}
    if damage == 'checksum':
        hashes['database.dump'] = '0' * 64
    backup = tmp_path / 'damaged.zip'
    with ZipFile(backup, 'w') as archive_file:
        for name, data in files.items():
            archive_file.writestr(name, data)
        archive_file.writestr('manifest.json', json.dumps({'format': 1, 'files': hashes}))
        if damage == 'extra':
            archive_file.writestr('unlisted', b'bad extra file')
    monkeypatch.setattr(m, 'run', lambda *a, **k: pytest.fail('Must reject before pg_restore runs'))
    with pytest.raises(ValueError):
        m.restore({'database_url': 'postgresql+psycopg://sample@127.0.0.1/sample',
                   'source_files_dir': str(originals)}, backup)
    assert {p.name: p.read_bytes() for p in originals.iterdir()} == {'keep.original': b'existing sample'}
    assert not (m.DATA / 'escape').exists()
