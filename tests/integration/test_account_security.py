import ctypes

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.auth.devices import recover_owner
from app.auth.models import Device, User, AccountAudit
from app.auth.service import now, digest
from tests.integration.test_auth import csrf, login, OWNER
from tests.integration.test_work_fees import technician

NEW = 'New-Sample-Account-124'
CHANGE = '/api/devices/password'
ISSUE = '/api/devices/recovery-code'
PROOF = dict(current=OWNER['password'], confirmed=True)


def submit(client, path, **body):
    return client.post(path, headers=csrf(client), json=body)


def test_promotion_requires_fresh_login(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'demo-promoted')
        assert owner.patch('/api/accounts/'+uid, headers=csrf(owner),
                           json=dict(roles=['owner'], confirmed=True)).is_success
        assert worker.get('/api/auth/me').status_code == 401
        login(worker, dict(username='demo-promoted', password='Sample-Stock-Password-123'))
        assert worker.get('/api/auth/me').json()['roles'] == ['owner']


def test_worker_password_rejects_blank_on_create_and_reset(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'demo-reset')
        assert submit(owner, '/api/devices/reset/'+uid, password=' '*12,
                      owner_password=OWNER['password'], revoke_devices=True, confirmed=True).status_code == 422
        assert worker.get('/api/auth/me').is_success
        assert submit(owner, '/api/accounts', username='demo-new', password=' '*12,
                      roles=['technician'], confirmed=True).status_code == 422


@pytest.mark.parametrize('worker', [False, True])
def test_change_password(application, worker):
    with TestClient(application) as owner, TestClient(application) as first, TestClient(application) as second:
        login(owner)
        if worker:
            uid = technician(owner, first, 'sample-tech')
            account = dict(username='sample-tech', password='Sample-Stock-Password-123')
        else:
            account = OWNER
            uid = login(first).json()['id']
        login(second, account)
        with application.state.sessions.begin() as db:
            for state in ('active', 'pending', 'approved'):
                db.add(Device(user_id=uid, token_hash=digest(state), label='sample', state=state, created=now()))
        data = dict(current=account['password'], password=NEW, repeat=NEW, confirmed=True)
        for changes in [dict(password='short'), dict(repeat='wrong-repeat-password'),
                        dict(confirmed=False), dict(user_id=uid), dict(password=data['current'],repeat=data['current'])]:
            assert submit(first, CHANGE, **(data|changes)).status_code == 422
        assert first.post(CHANGE, json=data).status_code == 403
        assert submit(first, CHANGE, **(data|dict(current='wrong'))).status_code == 403
        if worker:
            assert submit(first, ISSUE, **PROOF).status_code == 403
        assert submit(first, CHANGE, **data).is_success
        assert first.get('/api/auth/me').status_code == second.get('/api/auth/me').status_code == 401
        assert submit(second, '/api/auth/login', **account).status_code == 401
        login(first, account|dict(password=NEW))
        with application.state.sessions() as db:
            assert sorted(db.scalars(select(Device.state))) == ['active','revoked','revoked']
            assert db.scalar(select(AccountAudit).where(AccountAudit.action=='password_change')).changes == {}


def test_owner_recovery(application, offline_manage, monkeypatch):
    m = offline_manage
    monkeypatch.setattr(ctypes.windll.shell32, 'IsUserAnAdmin', lambda: False)
    with pytest.raises(PermissionError):
        m.recover_password()
    monkeypatch.setattr(ctypes.windll.shell32, 'IsUserAnAdmin', lambda: True)
    from dataclasses import asdict
    monkeypatch.setattr(m, 'store_config', lambda: asdict(application.state.settings))
    with TestClient(application) as client:
        uid = login(client).json()['id']
        assert submit(client, ISSUE, **(PROOF|dict(current='wrong'))).status_code == 403
        old = submit(client, ISSUE, **PROOF).json()['code']
        code = submit(client, ISSUE, **PROOF).json()['code']
        assert code != old
        with application.state.sessions.begin() as db:
            db.add(Device(user_id=uid, token_hash=digest('test'), state='active', label='sample', created=now()))
        with pytest.raises(ValueError), application.state.sessions.begin() as db:
            recover_owner(db, OWNER['username'], old, NEW)
        answers = iter([OWNER['username'], '1'])
        hidden = iter([code, NEW, NEW])
        monkeypatch.setattr('builtins.input', lambda _: next(answers))
        monkeypatch.setattr(m, 'getpass', lambda _: next(hidden))
        m.recover_password()
        assert client.get('/api/auth/me').status_code == 401
        login(client, OWNER|dict(password=NEW))
        with application.state.sessions() as db:
            assert db.get(User, uid).recovery_hash is None
            assert db.scalar(select(Device.state)) == 'revoked'
        with pytest.raises(ValueError), application.state.sessions.begin() as db:
            recover_owner(db, OWNER['username'], code, NEW+'x')


def test_phone_change_keeps_approval_but_cannot_issue_recovery(application):
    origin = 'https://192.168.1.5:8443'

    async def mobile(scope, receive, send):
        scope['store_lan'] = origin
        await application(scope, receive, send)

    phone = TestClient(mobile, base_url=origin)

    def send(path, data):
        return phone.post(path, headers={**csrf(phone), 'Origin': origin}, json=data)

    with TestClient(application) as owner:
        login(owner)
        code = send('/api/auth/login', OWNER).json()['pairing']
        item = owner.get('/api/devices').json()['items'][0]
        path = '/api/devices/'+item['id']+'/decision'
        assert submit(owner, path, password=OWNER['password'], confirmed=True, code=code).is_success
        assert send('/api/devices/finish', {}).is_success
        assert send(ISSUE, PROOF).status_code == 403
        assert send(CHANGE, dict(**PROOF, password=NEW, repeat=NEW)).is_success
        assert owner.get('/api/auth/me').status_code == phone.get('/api/auth/me').status_code == 401
        assert send('/api/auth/login', OWNER|dict(password=NEW)).json()['username'] == OWNER['username']
