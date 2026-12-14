from uuid import uuid4

from fastapi.testclient import TestClient

from tests.integration.test_auth import csrf, login
from tests.integration.test_work_fees import technician, BASE, REPORT

URL = '/api/tickets'


def send(client, url, **data):
    return client.post(url, headers=csrf(client), json=data)


def test_ticket_flow(application):
    with TestClient(application) as owner, TestClient(application) as worker, TestClient(application) as other:
        login(owner)
        a = technician(owner, worker, 'worker1')
        b = technician(owner, other, 'worker2')
        body = dict(request_id=str(uuid4()), confirmed=True, create_new=True, address='样例花园12号',
                    model='G28B1S', device='厨房', problem='不热')
        assert send(worker, URL, **body).status_code == 403
        assert send(owner, URL, **(body | {'confirmed':False})).status_code == 422
        first = send(owner, URL, **body)
        assert first.status_code == 200, first.text
        assert send(owner, URL, **body).json() == first.json()
        assert send(owner, URL, **(body | {'problem':'changed'})).status_code == 409
        ticket = URL + '/' + first.json()['id']
        change = ticket + '/change'
        assert not worker.get(URL).json()['items']
        assert worker.get(ticket).status_code == 404
        job = dict(confirmed=True, request_id=str(uuid4()), action='scheduled', day='2026-11-11',
                   workers=[a,b], location='样例花园12号', version=1)
        assert send(owner, change, **job).status_code == 200
        assert send(owner, change, **job).status_code == 200
        assert len(owner.get(ticket).json()['fees']) == 2
        assert owner.get(URL).json()['items'][0]['visits'] == 1
        assert len(worker.get(ticket).json()['fees']) == 1

        def act(client, version, action, **extra):
            return send(client, change, request_id=str(uuid4()), confirmed=True, note='样例结果',
                        version=version, action=action, **extra).status_code

        assert act(worker, 2, 'done') == 403
        assert act(worker, 2, 'working') == 200
        assert act(other, 2, 'working') == 409
        assert act(worker, 3, 'parts') == 200
        assert act(owner, 4, 'scheduled', day='2026-11-12', workers=[a], location='样例花园12号') == 200
        assert other.get(ticket).status_code == 404
        assert act(worker, 5, 'result') == 200
        fee_id = worker.get(ticket).json()['fees'][0]['id']
        assert worker.get(BASE+'/'+fee_id).json()['feedback'] == '样例结果'
        assert act(owner, 6, 'done', day='2026-11-15') == 200
        assert owner.get(URL).json()['items'][0]['callback'] == '2026-11-15'
        assert worker.get(URL).json()['items'][0]['callback'] is None
        assert act(owner, 7, 'callback') == 200
        assert all(e['action'] != 'callback' for e in worker.get(ticket).json()['events'])
        assert act(owner, 8, 'scheduled') == 409
        assert act(worker, 8, 'device') == 403
        assert act(owner, 8, 'device') == 200
        item = owner.get(URL).json()['items'][0]
        assert item['device'] == '样例结果'
        assert item['state']=='done' and not item['callback']
        assert item['visits'] == 2
        history = owner.get('/api/service-records/contacts/'+item['contact_id']).json()
        assert history['items'][0]['latest_result']=='样例结果'
        assert len(owner.get(ticket).json()['fees'])==3
        fee = worker.get(BASE).json()['items'][0]
        assert fee['state']=='assigned'
        assert worker.put(BASE+'/'+fee['id']+'/report',headers=csrf(worker),json={
            'version':fee['version'],'operation_id':str(uuid4()),'report':REPORT}).status_code == 200


def test_ticket_ai_is_preview_only(application, monkeypatch):
    from app.agent.provider import DeepSeekPlanner
    def fake(self, prompt, context):
        assert context=={'keywords':['壁挂炉','不热']}
        return '{"symptoms":["壁挂炉","不热"]}', {}
    monkeypatch.setattr(DeepSeekPlanner,'complete_json',fake)
    with TestClient(application) as owner:
        login(owner)
        r=send(owner,URL+'/draft',text='王先生，样例小区603，13800001234，壁挂炉不热 E3 明天上门').json()
        assert r['fields']['phone']=='13800001234' and r['fields']['error_code']=='E3'
        assert r['source']=='deepseek' and r['fields']['address']=='样例小区603'
        assert not owner.get(URL).json()['items']


def test_address_selection_and_device_history(application):
    with TestClient(application) as owner:
        login(owner)

        def intake(address, device, **extra):
            return send(owner, URL, confirmed=True, request_id=str(uuid4()), phone='13800009999',
                        address=address, problem='样例报修', device=device, **extra)

        assert intake('样例一号楼', '厨房').status_code == 422
        assert intake('样例一号楼', '厨房', create_new=True).status_code == 200
        contact = owner.get(URL).json()['items'][0]['contact_id']
        assert intake('样例二号楼', '厨房', contact_id=contact).status_code == 409
        assert intake('样例二号楼', '厨房', create_new=True).status_code == 200
        assert intake('样例一号楼', '阳台', contact_id=contact).status_code == 200
        rows = owner.get(URL).json()['items']
        assert len(rows) == 3
        assert {t['device'] for t in rows if t['contact_id'] == contact} == {'厨房', '阳台'}
        assert len({t['contact_id'] for t in rows}) == 2


def test_draft_rejects_invented_terms_and_ambiguous_fields(application, monkeypatch):
    from app.agent.provider import DeepSeekPlanner
    monkeypatch.setattr(DeepSeekPlanner, 'complete_json', lambda *args: ('{"symptoms":["不存在"]}', {}))
    with TestClient(application) as owner:
        login(owner)
        r = send(owner, URL+'/draft', text='13800001111，13800002222，今天或明天，壁挂炉报错 E3 E4').json()
        assert r == {'fields': {'problem': '壁挂炉 · 报错'}, 'source': 'local'}


def test_installation_feedback(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        wid = technician(owner, worker, 'worker1')
        ticket = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True,
                      kind='installation', address='样例花园', problem='安装').json()['id']
        day = owner.get(URL).json()['today']
        path = URL+'/'+ticket+'/change'
        assert send(owner, path, confirmed=True, version=1, request_id=str(uuid4()), action='scheduled',
                    workers=[wid], location='样例花园', day=day).status_code == 200
        assert worker.get(BASE+'/overview').json()['jobs'][0]['ticket_id'] == ticket
        data = dict(confirmed=True, request_id=str(uuid4()), action='result', version=2,
                    note=REPORT['result'], report=REPORT | {'worked_on': day})
        assert send(worker, path, **(data | {'note':'冲突'})).status_code == 422
        for _ in range(2):
            assert send(worker, path, **data).status_code == 200
        fee = worker.get(BASE).json()['items'][0]
        assert fee['state']=='review' and fee['work']['kind']=='installation'
        assert send(owner, path, confirmed=True, request_id=str(uuid4()), action='done',
                    version=3, note='安装完成').status_code == 200
        report = owner.get('/api/reports/business?period=today&details=true').json()
        assert report['details']['tickets']=={'received':1,'dispatches':1,'completed':1}


def test_archive_order_reuses_record(application):
    from tests.integration.test_service_archive import archive, draft_path
    with TestClient(application) as owner:
        login(owner)
        path, _ = draft_path(owner, address='样例花园', problem='报修')
        archive(owner, path)
        record = owner.get(path).json()['archive']['id']
        endpoint = URL+'/archive/'+record
        body = dict(confirmed=True, version=1, kind='repair')
        result = send(owner, endpoint, **body)
        assert result.status_code == 200
        assert send(owner, endpoint, **body).json() == result.json()
        assert len(owner.get(URL).json()['items']) == 1


def test_ticket_photo_and_explicit_customer_link(application):
    from tests.integration.test_source_photos import photo, picture
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        application.state.service_ocr = lambda data: '样例花园3号，E3'
        source = photo(owner, picture()).json()['id']
        preview = URL + '/photos/' + source + '/preview'
        assert send(worker, preview).status_code == 403
        assert send(owner, preview).json()['text'] == '样例花园3号，E3'
        assert not owner.get(URL).json()['items']
        body = dict(request_id=str(uuid4()), confirmed=True, create_new=True, address='样例花园3号',
                    problem='E3', photo_source_id=source)
        first = send(owner, URL, **body)
        assert first.status_code == 200, first.text
        assert send(owner, URL, **body).json() == first.json()
        assert send(owner, URL, **(body | {'request_id':str(uuid4())})).status_code == 409
        contact = owner.get(URL).json()['items'][0]['contact_id']
        path = URL + '/contacts/' + contact + '/customer'
        assert owner.get(path).json()['customer_id'] is None
        target = send(owner, '/api/catalog/customers', display_name='样例客户', confirmed=True).json()['id']
        assert send(worker, path, customer_id=target, confirmed=True).status_code == 403
        assert send(owner, path, customer_id=target, confirmed=False).status_code == 422
        for _ in range(2):
            assert send(owner, path, customer_id=target, confirmed=True).status_code == 200
        assert send(owner, path, customer_id=str(uuid4()), confirmed=True).status_code == 409
        assert owner.get(path).json()['customer_id'] == target


def test_ticket_preserves_omitted_keywords(application, monkeypatch):
    from app.service_records.tickets import now, zone, timedelta
    monkeypatch.setattr('app.service_records.tickets.DeepSeekPlanner.complete_json',
                        lambda *args: ('{"symptoms":["不热"]}', {}))
    with TestClient(application) as owner:
        login(owner)
        fields = send(owner, URL+'/draft', text='今天热水器G24B1S不热，明天安排上门').json()['fields']
        assert fields['model'] == 'G24B1S' and '热水器' in fields['problem']
        assert fields['due'] == str(now().astimezone(zone).date()+timedelta(days=1))


def test_install_intake_separates_repair_fields(application, monkeypatch):
    def unexpected(*args):
        raise AssertionError('Installation parsing should stay local')
    monkeypatch.setattr('app.service_records.tickets.DeepSeekPlanner.complete_json', unexpected)
    with TestClient(application) as owner:
        login(owner)
        def draft(text):
            return send(owner, URL+'/draft', kind='installation', text=text).json()['fields']
        fields = draft('样例小区，明天安装两台壁挂炉 G24B1S，旧机报 E3')
        assert fields['install_item'] == '壁挂炉' and fields['install_count'] == '2'
        assert fields['model'] == 'G24B1S' and 'due' in fields
        assert 'error_code' not in fields and 'problem' not in fields
        assert 'install_count' not in draft('装壁挂炉一台或两台')
        assert 'install_count' not in draft('安装十二台壁挂炉')
        assert 'install_item' not in draft('壁挂炉和热水器各一台')
        body = dict(kind='installation', confirmed=True, request_id=str(uuid4()),
                    create_new=True, address='样例小区', device='阳台', problem='壁挂炉 · 2 台 · 拆旧')
        assert send(owner, URL, **body, error_code='E3').status_code == 422
        assert send(owner, URL, **body).status_code == 200
        item = owner.get(URL).json()['items'][0]
        assert item['device'] == '阳台' and item['fields']['problem'] == body['problem']
        assert not item['fields']['error_code']
