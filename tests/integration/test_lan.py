from uuid import uuid4

import pytest
from cryptography import x509
from fastapi.testclient import TestClient

from app.lan import issue, physical_addresses, private
from tests.integration.test_auth import OWNER, csrf, login
from tests.integration.test_work_fees import technician, post, REPORT


def test_recommend_wifi_before_wired_and_ignore_tunnels():
    profiles = {}
    physical_addresses('71 192.168.1.2 Public\n6 10.0.0.1 Private', profiles)
    assert profiles == {'192.168.1.2': 'Public', '10.0.0.1': 'Private'}
    assert list(physical_addresses('6 10.0.0.1\n71 192.168.1.2\n131 172.19.0.1')) == [
        '192.168.1.2', '10.0.0.1']
    assert physical_addresses('6 10.1.2.3') == {'10.1.2.3': 'ethernet'}
    assert physical_addresses('71 169.254.2.1\n6 8.8.8.8\n131 10.0.0.1') == {}


def test_network_preview_does_not_wait_for_powershell(application, monkeypatch):
    from threading import Event
    from app import lan
    release = Event()
    calls = []

    def detect(profiles, *, propagate_errors=False):
        calls.append(True)
        release.wait(5)
        profiles['192.168.1.2'] = 'Public'
        return {'192.168.1.2': 'wifi'}

    monkeypatch.setattr(lan, 'interfaces', detect)
    with TestClient(application) as owner:
        login(owner)
        url = '/api/connections?preview=true'
        listener = application.state.lan
        try:
            assert owner.get(url).json()['checking']
            assert owner.get(url).json()['checking']
            assert owner.get('/api/devices').is_success
        finally:
            release.set()
            listener.scan.join(2)
        assert owner.get(url).json()['profiles'] == {'192.168.1.2': 'Public'}
        assert len(calls) == 1
        assert owner.get(url+'&refresh=true').json()['checking']
        listener.scan.join(2)
        assert len(calls) == 2
        listener.network_snapshot = (lan.time.monotonic()-31, {}, {}, None)
        assert owner.get(url).json()['checking']
        listener.scan.join(2)
        assert len(calls) == 3


def test_network_timeout_is_distinct_from_empty_scan_and_can_retry(application, monkeypatch):
    from subprocess import TimeoutExpired
    from app import lan

    def timeout(_profiles, *, propagate_errors):
        assert propagate_errors
        raise TimeoutExpired('powershell', lan.NETWORK_SCAN_SECONDS)

    monkeypatch.setattr(lan, 'interfaces', timeout)
    with TestClient(application) as owner:
        login(owner)
        url = '/api/connections?preview=true'
        listener = application.state.lan
        assert owner.get(url).json()['checking']
        listener.scan.join(2)
        result = owner.get(url).json()
        assert result['network_error']=='timeout' and result['interfaces']==[]
        assert owner.post('/api/connections', headers=csrf(owner), json={
            'confirmed':True, 'password':OWNER['password'], 'ip':'192.168.2.23'}).status_code==408

        monkeypatch.setattr(lan, 'interfaces', lambda *_args, **_kwargs: {'192.168.2.23':'ethernet'})
        assert owner.get(url+'&refresh=true').json()['checking']
        listener.scan.join(2)
        result = owner.get(url).json()
        assert result['network_error'] is None and result['networks']=={'192.168.2.23':'ethernet'}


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
        assert send('connections/share', dict(enabled=True, confirmed=True)).status_code == 403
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

        code = send('auth/login', OWNER).json()['pairing']
        item = owner.get('/api/devices').json()['items'][0]
        path = '/api/devices/'+item['id']+'/decision'
        assert owner.post(path, headers=csrf(owner), json={**data, 'code': code}).is_success
        assert send('devices/finish', {}).is_success
        def stop(**extra):
            return owner.post('/api/connections', headers=csrf(owner), json={**data, **extra})
        assert stop().is_success
        assert not stop(revoke_devices=True, password='wrong').is_success
        assert phone.get('/api/auth/me').is_success
        assert stop(revoke_devices=True).is_success
        assert phone.get('/api/auth/me').status_code == 401
        assert owner.get('/api/devices').json()['items'] == []


def test_maintenance_and_proxy(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'demo-tech')
        assert owner.get('/api/accounts/'+uid+'/handover').json()['items'] == []
        assert worker.get('/api/devices').status_code == 403
        assert worker.post('/api/connections/share', headers=csrf(worker),
                           json=dict(enabled=True, confirmed=True)).status_code == 403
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


def test_local_certificate(tmp_path, monkeypatch):
    from datetime import timedelta
    from app import lan
    assert private('192.168.1.5') and not private('127.0.0.1') and not private('8.8.8.8')
    issue(tmp_path, '192.168.1.5')
    root = x509.load_der_x509_certificate((tmp_path/'store.cer').read_bytes())
    server = x509.load_pem_x509_certificate((tmp_path/'server.pem').read_bytes())
    server.verify_directly_issued_by(root)
    assert len(list(tmp_path.glob('*.key'))) == 1
    issued = lan.now()
    info = lan.certificate_info(tmp_path, '192.168.1.5')
    assert '门店助手' in info['name'] and '192.168.1.5' in info['name']
    assert info['state'] == 'valid' and info['restricted']
    limits = root.extensions.get_extension_for_class(x509.NameConstraints)
    assert limits.critical and str(limits.value.permitted_subtrees[0].value) == '192.168.1.5/32'
    assert limits.value.excluded_subtrees == [x509.DNSName('invalid')]
    assert limits.value.permitted_subtrees[1:] == limits.value.excluded_subtrees
    for cert in (root, server):
        assert list(cert.extensions.get_extension_for_class(x509.ExtendedKeyUsage).value) == [
            x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]
    assert server.extensions.get_extension_for_class(x509.KeyUsage).value.digital_signature
    assert lan.certificate_info(tmp_path, '192.168.1.6')['state'] == 'invalid'
    monkeypatch.setattr(lan, 'now', lambda: issued + timedelta(days=335))
    assert lan.certificate_info(tmp_path, '192.168.1.5')['state'] == 'expiring'
    monkeypatch.setattr(lan, 'now', lambda: issued + timedelta(days=366))
    assert lan.certificate_info(tmp_path, '192.168.1.5')['state'] == 'expired'
    (tmp_path/'store.cer').write_bytes(b'bad')
    assert lan.certificate_info(tmp_path, '192.168.1.5')['state'] == 'invalid'

def test_legacy_certificate_and_safe_upgrade(tmp_path, monkeypatch):
    from app import lan
    ip = '192.168.1.5'
    original = x509.CertificateBuilder.add_extension

    root_use = True

    def legacy(builder, ext, critical):
        nonlocal root_use
        if isinstance(ext, x509.ExtendedKeyUsage) and root_use:
            root_use = False
            return builder
        if isinstance(ext, x509.NameConstraints) or ext == lan.SIGNING:
            return builder
        return original(builder, ext, critical)

    with monkeypatch.context() as patch:
        patch.setattr(x509.CertificateBuilder, 'add_extension', legacy)
        issue(tmp_path, ip)
    old = lan.certificate_info(tmp_path, ip)
    assert old['state'] == 'valid' and not old['restricted']
    with monkeypatch.context() as patch:
        def denied(path):
            assert path.stat().st_size == 0
            raise PermissionError
        patch.setattr(lan, 'secure_key', denied)
        with pytest.raises(PermissionError):
            lan.install_certificate(tmp_path, ip)
        assert lan.certificate_info(tmp_path, ip) == old
    lan.install_certificate(tmp_path, ip)
    new = lan.certificate_info(tmp_path, ip)
    assert new['restricted'] and new['fingerprint'] != old['fingerprint']
    from types import SimpleNamespace
    app = SimpleNamespace(state=SimpleNamespace(settings=SimpleNamespace(source_files_dir=tmp_path)))
    listener = lan.Listener(app)
    listener.root = tmp_path
    protected = []
    monkeypatch.setattr(lan, 'secure_key', protected.append)
    listener.start()
    assert protected == [tmp_path/'server.key'] and listener.server is None
    monkeypatch.setattr(lan, 'site_limits', lambda address: None)
    assert lan.certificate_info(tmp_path, ip)['state'] == 'invalid'


def test_https_listener_on_isolated_loopback(application, monkeypatch):
    import httpx
    import ssl
    from app import lan
    monkeypatch.setattr(lan, 'interfaces', lambda profiles=None, **_kwargs: {'127.0.0.1': 'wifi'})
    monkeypatch.setattr(lan, 'private', lambda host: host == '127.0.0.1')
    with TestClient(application) as owner:
        login(owner)
        data = dict(confirmed=True, password=OWNER['password'], ip='127.0.0.1')
        def configure(ip):
            return owner.post('/api/connections', json={**data, 'ip': ip}, headers=csrf(owner)).json()
        def share(enabled=True):
            return owner.post('/api/connections/share', headers=csrf(owner),
                              json=dict(enabled=enabled, confirmed=True))
        assert share().status_code == 409
        assert owner.get('/api/connections').json()['networks'] == {'127.0.0.1': 'wifi'}
        assert owner.post('/api/connections', json={**data, 'ip': '172.19.0.1'}, headers=csrf(owner)).status_code == 422
        try:
            assert configure(data['ip'])['url'] == 'https://127.0.0.1:8443'
            cert = owner.get('/api/connections/certificate').content
            assert configure(data['ip'])['certificate']['restricted']
            assert owner.get('/api/connections/certificate').content == cert
            with httpx.Client(trust_env=False) as download:
                first = share().json()
                assert first['qr'].startswith('data:image/svg+xml') and first['seconds'] == 300
                url = first['url']
                assert download.get(url).content == cert
                assert download.get(url, headers={'host':'example.org'}).status_code == 403
                assert download.post(url).status_code == 403
                assert download.get('http://127.0.0.1:8442/api/auth/me').status_code == 403
                renewed = share().json()['url']
                assert renewed != url and download.get(url).status_code == 403
                assert download.get(renewed).content == cert
                assert share(False).is_success
                assert application.state.lan.download is None
                monkeypatch.setattr(lan, 'SHARE_SECONDS', 1)
                assert share().is_success
                application.state.lan.download_thread.join(timeout=4)
                assert not application.state.lan.download_thread.is_alive()
            context = ssl.create_default_context(cadata=cert)
            with httpx.Client(verify=context, trust_env=False, base_url='https://127.0.0.1:8443') as phone:
                assert phone.get('/api/devices/profiles').json() == {'mobile': True, 'names': []}
                assert phone.get('/', headers={'host':'example.com'}).status_code == 403
                assert phone.post('/api/auth/login', headers=csrf(phone), json=OWNER).status_code == 403
            assert owner.post('/api/connections', json={**data, 'revoke_devices': True}, headers=csrf(owner)).status_code == 422
            monkeypatch.setattr(lan, 'interfaces', lambda profiles=None: {'192.168.1.2': 'wifi'})
            assert owner.get('/api/connections').json()['url'] is None
            monkeypatch.setattr(lan, 'address_available', lambda ip: False)
            assert owner.get('/api/connections?backup_only=true').json()['url'] is None
            assert share().status_code == 409
            monkeypatch.setattr(lan, 'address_available', lambda ip: True)
            (application.state.lan.root/'server.key').write_bytes(b'bad')
            assert share().status_code == 409
            assert owner.get('/api/connections?backup_only=true').json()['certificate']['state'] == 'invalid'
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
