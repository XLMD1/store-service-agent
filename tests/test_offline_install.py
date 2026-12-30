"""Installer flow checks; Windows services/runtime installation are substituted."""
from contextlib import nullcontext
import json
from pathlib import Path
from types import SimpleNamespace

import pytest


@pytest.fixture
def installation(offline_manage, monkeypatch, tmp_path):
    m = offline_manage
    m.RELEASE.mkdir(parents=True)
    (m.RELEASE / 'Maintenance.exe').write_bytes(b'test placeholder')
    (m.ROOT / 'active').write_text('old-release')
    config = {'database_url': 'postgresql+psycopg://sample@127.0.0.1/sample',
              'source_files_dir': str(m.DATA / 'originals')}
    m.CONFIG.write_text(json.dumps(config))
    events = []
    monkeypatch.setattr('builtins.input', lambda _: '1')
    monkeypatch.setattr(m.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=0))
    monkeypatch.setattr(m, 'prepare_data_directory', lambda: events.append('permissions'))
    monkeypatch.setattr(m, 'setup_cluster', lambda: config)
    monkeypatch.setattr(m, 'database_command', lambda: None)
    monkeypatch.setattr(m, 'exists', lambda _: True)
    monkeypatch.setattr(m, 'stop_web', lambda: events.append('stop'))
    monkeypatch.setattr(m, 'create_backup', lambda *a: events.append('backup'))
    monkeypatch.setattr(m, 'migrate', lambda _: events.append('migrate'))
    monkeypatch.setattr(m, 'reset_restored_sessions', lambda _: events.append('reset_sessions'))
    monkeypatch.setattr(m, 'owner_setup', lambda *a: events.append('owner'))
    monkeypatch.setattr(m, 'restore', lambda *a: events.append('restore'))
    monkeypatch.setattr(m, 'verified_start', lambda: events.append('start'))
    monkeypatch.setattr(m, 'run', lambda *a, **k: events.append(('service', a)))
    monkeypatch.setattr(m, 'powershell', lambda _: None)
    monkeypatch.setattr(m.winreg, 'CreateKey', lambda *a: nullcontext(None))
    monkeypatch.setattr(m.winreg, 'SetValueEx', lambda *a: None)
    monkeypatch.setenv('PUBLIC', str(tmp_path / 'public'))
    monkeypatch.setenv('ProgramData', str(tmp_path / 'program-data'))
    (tmp_path / 'public/Desktop').mkdir(parents=True)
    (tmp_path / 'program-data/Microsoft/Windows/Start Menu/Programs').mkdir(parents=True)
    return m, config, events


def release(m, digit):
    path = m.ROOT / 'releases' / (digit * 32)
    for name in ('manage.py', 'Workbench.exe', 'Maintenance.exe', 'pg/bin/pg_ctl.exe', 'python/python.exe'):
        (path / name).parent.mkdir(parents=True, exist_ok=True)
        (path / name).write_bytes(b'sample')
    return path


def upgrade_sample(m, monkeypatch):
    old, previous, current = (release(m, d) for d in '123')
    (m.ROOT / 'active').write_text(previous.name)
    monkeypatch.setattr(m, 'RELEASE', current)
    monkeypatch.setattr(m, 'PG', current / 'pg/bin')
    backup = m.create_backup

    def create(config, dest):
        backup(config, dest)
        dest.write_bytes(b'new')

    monkeypatch.setattr(m, 'create_backup', create)
    monkeypatch.setattr(m, 'database_command', lambda: f'"{current / "pg/bin/pg_ctl.exe"}" runservice -N StoreAssistantDB')
    (m.DATA / ('upgrade-' + 'a' * 32 + '.zip')).write_bytes(b'old')
    return old, previous, current


def test_multiple_upgrades_keep_last_active_and_latest_backup(installation, monkeypatch):
    m, _, _ = installation
    old, previous, current = upgrade_sample(m, monkeypatch)
    extra = release(m, '4')
    manual = m.DATA / '门店备份-20261230-111111.zip'
    protected = [manual, extra / 'backup.zip', m.DATA / 'upgrade-custom.zip', m.DATA / 'postgres/PG_VERSION',
                 m.ROOT / 'releases' / ('5' * 32) / 'other.txt']
    for p in protected:
        p.parent.mkdir(exist_ok=True)
        p.write_bytes(b'keep')
    m.install()
    assert not old.exists() and previous.exists() and current.exists()
    assert [p.read_bytes() for p in m.DATA.glob('upgrade-*.zip') if p not in protected] == [b'new']
    latest = release(m, '6')
    monkeypatch.setattr(m, 'RELEASE', latest)
    m.install()
    assert not previous.exists() and current.exists() and latest.exists()
    assert all(p.read_bytes() == b'keep' for p in protected)
    assert len(list(m.DATA.glob('upgrade-*.zip'))) == 2


@pytest.mark.parametrize('failure', ['start', 'migration', 'unknown_active', 'unknown_db'])
def test_no_release_cleanup_without_verified_upgrade(installation, monkeypatch, failure):
    m, _, _ = installation
    old, previous, current = upgrade_sample(m, monkeypatch)
    if failure in ('start', 'migration'):
        def fail(*args):
            raise RuntimeError('failed upgrade')
        monkeypatch.setattr(m, 'verified_start' if failure == 'start' else 'migrate', fail)
        with pytest.raises(RuntimeError):
            m.install()
        assert len(list(m.DATA.glob('upgrade-*.zip'))) == 2
    else:
        if failure == 'unknown_active':
            (m.ROOT / 'active').write_text('../data')
        else:
            monkeypatch.setattr(m, 'database_command', lambda: None)
        m.install()
    assert all(p.exists() for p in (old, previous, current))


def test_upgrade_preserves_configuration_and_activates_after_backup_and_start(installation):
    m, _, events = installation
    before = m.CONFIG.read_bytes()
    m.install()
    assert m.CONFIG.read_bytes() == before
    assert (m.ROOT / 'active').read_text() == 'new'
    assert events.index('stop') < events.index('backup') < events.index('migrate') < events.index('start')
    assert 'owner' not in events and 'restore' not in events
    service = next(event[1] for event in events if isinstance(event, tuple))
    assert service[1:3] == ('config', m.WEB)
    assert service[-6:] == ('obj=', r'NT AUTHORITY\LocalService', 'start=', 'auto', 'depend=', m.DB_SERVICE)


@pytest.mark.parametrize('fail', [False, True])
def test_repoint_first_install_database_before_removing_it(installation, monkeypatch, fail):
    m, _, events = installation
    old, previous, current = upgrade_sample(m, monkeypatch)
    cluster = m.DATA / 'postgres'
    cluster.mkdir()
    (cluster / 'PG_VERSION').write_text('18')
    (m.DATA / 'cluster.json').write_text('{"admin":"sample"}')
    args = f' runservice -N "StoreAssistantDB" -D "{cluster}" -o "-p 55433 -h 127.0.0.1"'
    original = f'"{old / "pg/bin/pg_ctl.exe"}"{args}'
    commands = [original]
    monkeypatch.setattr(m, 'database_command', lambda: commands[-1])
    monkeypatch.setattr(m, 'control', lambda action, service: events.append((action, service)))

    def run(*cmd):
        if cmd[2] == m.DB_SERVICE:
            assert old.exists() and 'backup' in events
            commands.append(cmd[-1])

    def connect(_):
        if fail:
            raise RuntimeError('database failed')
        return nullcontext(SimpleNamespace(execute=lambda _: SimpleNamespace(fetchone=lambda: (str(cluster),))))

    monkeypatch.setattr(m, 'run', run)
    monkeypatch.setattr(m, 'connect_admin', connect)
    if fail:
        with pytest.raises(RuntimeError, match='database failed'):
            m.install()
        assert commands[-1] == original and old.exists() and 'migrate' not in events
        assert (m.ROOT / 'active').read_text() == previous.name
    else:
        m.install()
        assert not old.exists() and len(commands) == 2
    assert commands[1] == f'"{current / "pg/bin/pg_ctl.exe"}"{args}'
    assert events.index('backup') < events.index(('Stop', m.DB_SERVICE)) < events.index(('Start', m.DB_SERVICE))


def test_locked_release_does_not_fail_upgrade(installation, monkeypatch, capsys):
    m, _, _ = installation
    old, previous, current = upgrade_sample(m, monkeypatch)

    def locked(path):
        assert path == old
        raise PermissionError('locked')

    monkeypatch.setattr(m.shutil, 'rmtree', locked)
    m.install()
    assert '暂时无法清理' in capsys.readouterr().out
    assert (m.ROOT / 'active').read_text() == current.name
    assert old.exists() and previous.exists()


@pytest.mark.parametrize('failure', ['backup', 'migrate', 'start'])
def test_upgrade_failure_does_not_activate_new_release(installation, monkeypatch, failure):
    m, _, events = installation
    before = m.CONFIG.read_bytes()
    def fail(*args):
        events.append(failure)
        raise OSError('simulated failure')
    monkeypatch.setattr(m, {'backup': 'create_backup', 'migrate': 'migrate',
                           'start': 'verified_start'}[failure], fail)
    with pytest.raises(OSError):
        m.install()
    assert m.CONFIG.read_bytes() == before
    assert (m.ROOT / 'active').read_text() == 'old-release'
    if failure == 'backup':
        assert 'migrate' not in events and events[-1] == 'start'
    if failure == 'migrate':
        assert 'start' not in events
        assert not any(isinstance(event, tuple) for event in events)
    if failure == 'start':
        assert any(isinstance(event, tuple) for event in events)  # Service path may already be new.


@pytest.mark.parametrize('from_backup', [False, True])
def test_first_install_creates_owner_only_without_a_backup(installation, monkeypatch, tmp_path, from_backup):
    m, config, events = installation
    m.CONFIG.unlink()
    (m.ROOT / 'active').unlink()
    backup = tmp_path / 'sample.zip'
    backup.write_bytes(b'test placeholder')
    answers = iter(['2', str(backup)] if from_backup else ['1', 'sample-owner'])
    monkeypatch.setattr('builtins.input', lambda _: next(answers))
    monkeypatch.setattr(m, 'getpass', lambda _: 'Sample-Owner-Password-123')
    monkeypatch.setattr(m, 'exists', lambda _: False)
    m.install()
    assert json.loads(m.CONFIG.read_text()) == config
    assert json.loads((m.DATA / 'deepseek.json').read_text()) == {'disabled': True}
    assert ('restore' in events) == from_backup
    assert ('reset_sessions' in events) == from_backup
    if from_backup:
        assert events.index('migrate') < events.index('reset_sessions') < events.index('start')
    assert ('owner' in events) != from_backup
    assert (m.ROOT / 'active').read_text() == 'new'
    service = next(event[1] for event in events if isinstance(event, tuple))
    assert service[1:3] == ('create', m.WEB)


def test_failed_first_restore_never_publishes_configuration(installation, monkeypatch, tmp_path):
    m, _, events = installation
    m.CONFIG.unlink()
    (m.ROOT / 'active').unlink()
    backup = tmp_path / 'bad.zip'
    backup.write_bytes(b'test placeholder')
    answers = iter(['2', str(backup)])
    monkeypatch.setattr('builtins.input', lambda _: next(answers))
    def fail(*args):
        raise ValueError('corrupt backup')
    monkeypatch.setattr(m, 'restore', fail)
    with pytest.raises(ValueError):
        m.install()
    assert not m.CONFIG.exists()
    assert 'migrate' not in events and 'owner' not in events and 'start' not in events
    assert not (m.ROOT / 'active').exists()


def test_cancelled_upgrade_has_no_installation_effect(installation, monkeypatch):
    m, _, events = installation
    monkeypatch.setattr('builtins.input', lambda _: '')
    m.install()
    assert events == []
    assert (m.ROOT / 'active').read_text() == 'old-release'


@pytest.mark.parametrize('fails', [False, True])
def test_initdb_password_file_is_removed_even_on_failure(offline_manage, monkeypatch, fails):
    m = offline_manage
    files = []
    def initdb(*args, **kwargs):
        path = Path(args[args.index('--pwfile') + 1])
        files.append(path)
        assert path.read_text() == 'sample-only-password'
        if fails:
            raise OSError('initdb failed')
    monkeypatch.setattr(m, 'run', initdb)
    if fails:
        with pytest.raises(OSError):
            m.initialize_cluster(m.DATA / 'postgres', 'sample-only-password')
    else:
        m.initialize_cluster(m.DATA / 'postgres', 'sample-only-password')
    assert files and all(not path.exists() for path in files)


def test_unrecognized_sid_does_not_change_permissions(offline_manage, monkeypatch):
    m = offline_manage
    monkeypatch.setattr(m.subprocess, 'check_output', lambda *a, **k: 'invalid SID')
    monkeypatch.setattr(m, 'run', lambda *a, **k: pytest.fail('Must not change ACLs for an invalid SID'))
    with pytest.raises(ValueError, match='无法识别安装账号'):
        m.prepare_data_directory()


@pytest.mark.parametrize('changed', [False, True])
def test_backup_rejects_unrestorable_original(offline_manage, monkeypatch, tmp_path, changed):
    m = offline_manage
    originals = m.DATA / 'originals'
    originals.mkdir()
    original = originals / ('00000000-0000-0000-0000-000000000001.original' if changed else 'sample.original')
    original.write_bytes(b'sample')
    config = {'database_url': 'postgresql+psycopg://sample@127.0.0.1/sample',
              'source_files_dir': str(originals)}

    def fake_run(exe, *args, **kwargs):
        if exe.name == 'pg_dump.exe':
            Path(args[-1]).write_bytes(b'sample dump')

    monkeypatch.setattr(m, 'run', fake_run)
    output = tmp_path / 'backup.zip'
    if changed:
        checksum = m.checksum

        def change_after_hash(path):
            digest = checksum(path)
            if path == original:
                path.write_bytes(b'updated')
            return digest

        monkeypatch.setattr(m, 'checksum', change_after_hash)
    with pytest.raises(ValueError, match='备份校验失败' if changed else '无法识别'):
        m.create_backup(config, output)
    assert not output.exists()
    assert original.read_bytes() == (b'updated' if changed else b'sample')
