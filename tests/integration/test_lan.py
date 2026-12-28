from uuid import uuid4

from cryptography import x509
from fastapi.testclient import TestClient

from app.lan import issue, private
from tests.integration.test_auth import OWNER, csrf, login
from tests.integration.test_work_fees import technician, post, REPORT


def test_pairing_and_revoke(application):
    origin = 'https://192.168.1.5:8443'

    async def mobile(scope, receive, send):
        scope['store_lan'] = origin
        await application(scope, receive, send)

    phone = TestClient(mobile, base_url=origin)

    def send(path, data):
        return phone.post('/api/'+path, headers={**csrf(phone), 'Origin': origin}, json=data)

    with TestClient(application) as owner:
        login(owner)
        assert phone.get('/api/devices/profiles').json()['names'] == []
        response = send('auth/login', OWNER)
        code = response.json()['pairing']
        assert phone.get('/api/auth/me').status_code == 401
        assert send('devices/finish', {}).json()['waiting']
        item = owner.get('/api/devices').json()['items'][0]
        path = '/api/devices/'+item['id']+'/decision'
        data = dict(password=OWNER['password'], confirmed=True)
        assert owner.post(path, headers=csrf(owner), json={**data, 'code': code}).is_success
        assert send('devices/finish', {}).json()['username'] == OWNER['username']
        assert phone.get('/api/devices/personal').json()['mobile']
        assert phone.get('/api/connections').status_code == 403
        assert owner.post(path, headers=csrf(owner), json=data).is_success
        assert phone.get('/api/auth/me').status_code == 401

        # A phone may go offline between approval and its next poll.
        code = send('auth/login', OWNER).json()['pairing']
        item = owner.get('/api/devices').json()['items'][0]
        path = '/api/devices/'+item['id']+'/decision'
        assert owner.post(path, headers=csrf(owner), json={**data, 'code': code}).is_success
        assert owner.get('/api/devices').json()['items'][0]['id'] == item['id']
        assert owner.post(path, headers=csrf(owner), json=data).is_success
        assert send('devices/finish', {}).status_code == 410
        assert phone.get('/api/auth/me').status_code == 401


def test_maintenance_and_proxy(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'demo-tech')
        assert owner.get('/api/accounts/'+uid+'/handover').json()['items'] == []
        assert worker.get('/api/devices').status_code == 403
        assert owner.get('/api/connections').json()['url'] is None
        proxy = dict(worker_id=uid, report=REPORT, confirmed=True, operation_id=str(uuid4()))
        assert post(worker, '/proxy', **proxy).status_code == 403
        fee = post(owner, '/proxy', **proxy)
        assert fee.is_success, fee.text
        assert fee.json()['state'] == 'review'
        assert post(owner, '/proxy', **proxy).json() == fee.json()
        proxy['operation_id'] = str(uuid4())
        assert post(owner, '/proxy', **proxy).status_code == 409
        action = dict(password=OWNER['password'], confirmed=True)
        url = '/api/connections/maintenance'
        action['enabled'] = True
        assert owner.post(url, headers=csrf(owner), json=action).is_success
        assert post(owner, '/proxy', **proxy).status_code == 503
        action['enabled'] = False
        assert owner.post(url, headers=csrf(owner), json=action).is_success
        reset = dict(password='Sample-replaced-123', owner_password=OWNER['password'],
                     confirmed=True, revoke_devices=True)
        assert owner.post('/api/devices/reset/'+uid, headers=csrf(owner), json=reset).is_success
        assert worker.get('/api/auth/me').status_code == 401


def test_local_certificate(tmp_path):
    assert private('192.168.1.5') and not private('127.0.0.1') and not private('8.8.8.8')
    issue(tmp_path, '192.168.1.5')
    root = x509.load_der_x509_certificate((tmp_path/'store.cer').read_bytes())
    server = x509.load_pem_x509_certificate((tmp_path/'server.pem').read_bytes())
    server.verify_directly_issued_by(root)
    assert len(list(tmp_path.glob('*.key'))) == 1

def test_https_listener_on_isolated_loopback(application, monkeypatch):
    import httpx
    import ssl
    from app import lan
    monkeypatch.setattr(lan, 'interfaces', lambda: ['127.0.0.1'])
    monkeypatch.setattr(lan, 'private', lambda host: host == '127.0.0.1')
    with TestClient(application) as owner:
        login(owner)
        data = dict(confirmed=True, password=OWNER['password'], ip='127.0.0.1')
        def configure(ip):
            return owner.post('/api/connections', json={**data, 'ip': ip}, headers=csrf(owner)).json()
        try:
            assert configure(data['ip'])['url'] == 'https://127.0.0.1:8443'
            cert = owner.get('/api/connections/certificate').content
            context = ssl.create_default_context(cadata=cert)
            with httpx.Client(verify=context, trust_env=False, base_url='https://127.0.0.1:8443') as phone:
                assert phone.get('/api/devices/profiles').json() == {'mobile': True, 'names': []}
                assert phone.get('/', headers={'host':'example.com'}).status_code == 403
                assert phone.post('/api/auth/login', headers=csrf(phone), json=OWNER).status_code == 403
        finally:
            assert configure('')['url'] is None

def test_handover_then_proxy_on_existing_fee(application):
    from tests.integration.test_tickets import send
    with TestClient(application) as owner, TestClient(application) as a, TestClient(application) as b:
        login(owner)
        first = technician(owner, a, 'demo-first')
        second = technician(owner, b, 'demo-second')
        ticket = send(owner, '/api/tickets', confirmed=True, request_id=str(uuid4()),
                      create_new=True, address='样例楼', problem='样例维修').json()['id']
        change = '/api/tickets/'+ticket+'/change'
        account = '/api/accounts/'+first
        job = dict(confirmed=True, action='scheduled', day='2026-11-11', location='样例楼')
        def schedule(uid, version):
            assert send(owner, change, **job, request_id=str(uuid4()), workers=[uid], version=version).is_success
        def disable():
            return owner.patch(account, headers=csrf(owner), json=dict(enabled=False, confirmed=True))
        schedule(first, 1)
        assert owner.get(account+'/handover').json()['items'][0]['id'] == ticket
        assert disable().status_code == 409
        assert owner.patch(account, headers=csrf(owner),
                           json=dict(roles=['owner'], confirmed=True)).status_code == 409
        schedule(second, 2)
        assert disable().is_success
        fee_id = b.get('/api/tickets/'+ticket).json()['fees'][0]['id']
        fee = owner.get('/api/work-fees/'+fee_id).json()
        data = dict(confirmed=True, worker_id=second, fee_id=fee_id, version=fee['version'],
                    report=REPORT, operation_id=str(uuid4()))
        assert post(owner, '/proxy', **data).status_code == 409
        assert send(owner, change, confirmed=True, request_id=str(uuid4()),
                    action='done', version=3, note='样例完工').is_success
        assert post(owner, '/proxy', **data).is_success
        assert post(owner, '/proxy', **data).is_success
        data['operation_id'] = str(uuid4())
        assert post(owner, '/proxy', **data).status_code == 409
        assert len(owner.get('/api/tickets/'+ticket).json()['fees']) == 2

def test_worker_replacement_and_owner_countdown(application):
    from time import time
    from tests.integration.test_auth import create_user
    origin = 'https://192.168.1.5:8443'

    async def mobile(scope, receive, send):
        scope['store_lan'] = origin
        await application(scope, receive, send)

    with TestClient(application) as owner:
        login(owner)
        create_user(owner, 'demo-worker', ['technician'])
        action = dict(password=OWNER['password'], confirmed=True)
        phones = [TestClient(mobile, base_url=origin) for _ in range(2)]
        for phone in phones:
            data = dict(username='demo-worker', password='Sample-Stock-Password-123')
            response = phone.post('/api/auth/login', json=data, headers={**csrf(phone), 'Origin':origin})
            code = response.json()['pairing']
            item = owner.get('/api/devices').json()['items'][0]
            path = '/api/devices/'+item['id']+'/decision'
            bad = f'{(int(code)+1)%1000000:06d}'
            assert owner.post(path, headers=csrf(owner), json={**action, 'code':bad}).status_code == 422
            assert owner.post(path, headers=csrf(owner), json={**action, 'code':code}).is_success
            assert phone.post('/api/devices/finish', json={}, headers={**csrf(phone),'Origin':origin}).is_success
            assert phone.get('/api/auth/me').json()['roles'] == ['technician']
        assert phones[0].get('/api/auth/me').status_code == 401
        assert phones[1].get('/api/devices/personal').is_success
        url = '/api/connections/maintenance'
        action['enabled'] = True
        deadline = owner.post(url, headers=csrf(owner), json=action).json()['maintenance']
        assert 175 < deadline-time() <= 180
        assert phones[1].get('/api/devices/personal').json()['maintenance'] == deadline
        assert owner.post(url, headers=csrf(owner), json=action).json()['maintenance'] == deadline
        action['enabled'] = False
        assert owner.post(url, headers=csrf(owner), json=action).json()['maintenance'] is None
