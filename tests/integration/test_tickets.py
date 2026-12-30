from uuid import uuid4

from fastapi.testclient import TestClient

from tests.integration.test_auth import csrf, login
from tests.integration.test_work_fees import technician, BASE, REPORT, decide

URL = '/api/tickets'


def send(client, url, **data):
    return client.post(url, headers=csrf(client), json=data)


def test_customer_note_distinguishes_names_without_merging(application):
    with TestClient(application) as owner:
        login(owner)
        path = '/api/catalog/customers'
        fields = dict(display_name='同名样例', phone='13800001234', address=None, confirmed=True)
        ids = [send(owner, path, **fields, note=note).json()['id'] for note in (' 城东 ', '城南')]
        assert len(set(ids)) == 2
        assert send(owner, path, **fields, note='x'*201).status_code == 422
        assert {x['note'] for x in owner.get('/api/catalog/customer-directory').json()} == {'城东', '城南'}
        matches = send(owner, URL+'/customer-matches', phone=fields['phone']).json()['customers']
        assert {x['id']: x['note'] for x in matches} == dict(zip(ids, ['城东', '城南']))
        def edit(**values):
            profile = owner.get(URL+'/customers/'+ids[0]).json()
            return owner.patch(path+'/'+ids[0], headers=csrf(owner),
                               json=dict(**fields, revision=profile['revision'], **values)).json()
        assert edit()['note'] == '城东'
        assert edit(note='北区')['note'] == '北区'
        assert edit(note='')['note'] is None
        assert owner.get(URL+'/customers/'+ids[1]).json()['note'] == '城南'


def test_intake_matches_review_and_atomic_customer_registration(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        match = URL + '/customer-matches'
        fields = dict(customer_name='样例甲', phone='138-0000-1234', address='样例 一号楼')
        assert send(worker, match, **fields).status_code == 403
        initial = send(owner, match, **fields).json()
        assert initial['customers'] == initial['unlinked'] == []
        body = dict(**fields, confirmed=True, request_id=str(uuid4()), create_new=True,
                    new_customer_review=initial['review'], problem='安装样例', kind='installation')
        result = send(owner, URL, **body)
        assert result.status_code == 200, result.text
        assert send(owner, URL, **body).json() == result.json()
        assert send(owner, URL, **dict(body, request_id=str(uuid4()))).status_code == 409
        assert len(owner.get(URL).json()['items']) == 1
        customer, = owner.get('/api/catalog/customer-directory').json()
        assert customer['id'] and customer['phone'] == '13800001234'
        assert customer['ticket_kinds'] == ['installation']
        for query in [dict(phone='13800001234'), dict(address='样例一号楼'), dict(customer_name='样例甲')]:
            row, = send(owner, match, **query).json()['customers']
            assert row['id'] == customer['id'] and len(row['contacts']) == 1
        send(owner, '/api/catalog/customers', display_name='样例甲', confirmed=True)
        assert len(send(owner, match, **fields).json()['customers']) == 2


def seed_legacy_contact(application, contact_id):
    # Recreate a pre-linking service address only in the isolated test database.
    from app.catalog.models import Customer
    from app.service_records.models import ServiceCustomerLink
    with application.state.sessions.begin() as db:
        link = db.get(ServiceCustomerLink, contact_id)
        customer = db.get(Customer, link.customer_id)
        db.delete(link)
        db.flush()
        db.delete(customer)


def test_create_customer_with_selected_history(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        for i in range(3):
            assert send(owner, URL, request_id=str(uuid4()), confirmed=True, create_new=True,
                        customer_name='样例甲', phone='13800001234', address=f'样例{i}号楼', problem='样例报修',
                        new_customer_review=send(owner, URL+'/customer-matches',customer_name='样例甲',
                            phone='13800001234', address=f'样例{i}号楼').json()['review']).is_success
            seed_legacy_contact(application, next(x['contact_id'] for x in owner.get(URL).json()['items']
                                                 if x['fields']['address']==f'样例{i}号楼'))
        directory = '/api/catalog/customer-directory'
        a, b, c = [dict(id=r['contact_id'], name=r['display_name'], phone=r['phone'], address=r['address'])
                   for r in owner.get(directory).json()]
        endpoint = URL+'/customers/from-history'
        customer = dict(display_name='样例甲', phone='138-0000-1234', confirmed=True, note='样例备注')
        data = dict(customer=customer, contacts=[a,b])
        assert send(worker, endpoint, **data).status_code == 403
        assert send(owner, endpoint, **dict(data, customer=dict(customer, confirmed=False))).status_code == 422
        assert send(owner, endpoint, **dict(data, customer=dict(customer, phone='13900001234'))).status_code == 409
        assert send(owner, endpoint, customer=customer, contacts=[a,dict(b,address='已变化')]).status_code == 409
        assert all(not r['id'] for r in owner.get(directory).json())
        result = send(owner, endpoint, **data)
        assert result.status_code == 200, result.text
        assert result.json()['note'] == '样例备注'
        assert send(owner, endpoint, customer=customer, contacts=[c,a]).status_code == 409
        linked, old = owner.get(directory).json()
        assert linked['id'] == result.json()['id']
        assert {x['id'] for x in linked['contacts']} == {a['id'],b['id']}
        assert old['contact_id'] == c['id'] and old['id'] is None


def test_unlinked_contact_overview_is_owner_only(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        separate = send(owner, URL, request_id=str(uuid4()), confirmed=True, create_new=True,
                        address='样例二号楼', problem='报修样例', kind='repair').json()
        contact_id = next(t['contact_id'] for t in owner.get(URL).json()['items'] if t['id'] == separate['id'])
        seed_legacy_contact(application, contact_id)
        overview = URL + '/contacts/' + contact_id + '/overview'
        assert worker.get(overview).status_code == 403
        result = owner.get(overview).json()
        assert result['customer_id'] is None
        body = dict(confirmed=True, contact_id=contact_id, request_id=str(uuid4()), address='样例二号楼', problem='样例复访')
        assert send(owner, URL, **body).status_code == 409
        cid = send(owner, '/api/catalog/customers', display_name='样例老客户', confirmed=True).json()['id']
        assert send(owner, URL+'/contacts/'+contact_id+'/customer', customer_id=cid, confirmed=True).is_success
        assert send(owner, URL, **body).is_success
        customer, = owner.get('/api/catalog/customer-directory').json()
        assert customer['id'] == cid and len(customer['contacts']) == 1
        assert [t['id'] for t in result['contact']['tickets']] == [separate['id']]


def test_intake_customer_link_atomic_and_scoped(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        a, b = [send(owner, '/api/catalog/customers', display_name='同名样例', confirmed=True).json()['id']
                for _ in range(2)]
        path = URL + '/customers/'
        body = dict(request_id=str(uuid4()), confirmed=True, create_new=True, address='样例一号楼',
                    problem='安装样例', kind='installation', link_customer=dict(customer_id=a, confirmed=True))
        assert send(worker, URL, **body).status_code == 403
        assert worker.get(path + a).status_code == 403
        assert send(owner, URL, **dict(body, link_customer=dict(customer_id=a, confirmed=False))).status_code == 422
        first = send(owner, URL, **body)
        assert first.status_code == 200, first.text
        assert send(owner, URL, **body).json() == first.json()
        address, = owner.get(path + a).json()['contacts']
        overview = URL + '/contacts/' + address['id'] + '/overview'
        assert owner.get(overview).json() == {'customer_id': a}
        assert worker.get(overview).status_code == 403
        assert [t['id'] for t in address['tickets']] == [first.json()['id']]
        body.update(kind='repair', problem='报修样例', create_new=False, contact_id=address['id'],
                    request_id=str(uuid4()), link_customer=dict(customer_id=b, confirmed=True))
        assert send(owner, URL, **body).status_code == 409
        assert not owner.get(path + b).json()['contacts']
        assert len(owner.get(URL).json()['items']) == 1
        body['link_customer']['customer_id'] = a
        assert send(owner, URL, **body).status_code == 200
        body['link_customer']['customer_id'] = b
        assert send(owner, URL, **body).status_code == 409
        body.update(request_id=str(uuid4()), create_new=True, address='样例二号楼', contact_id=None)
        assert send(owner, URL, **body).status_code == 200
        assert len(owner.get(path + b).json()['contacts']) == 1
        assert len(owner.get(path + a).json()['contacts'][0]['tickets']) == 2
        rows = owner.get('/api/catalog/customer-directory').json()
        assert len(rows) == 2
        assert {row['id']: row['ticket_kinds'] for row in rows} == {
            a: ['installation', 'repair'], b: ['repair']}


def test_customer_profile_addresses_and_deletion(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        cid = send(owner, '/api/catalog/customers', display_name='样例客户', confirmed=True).json()['id']
        profile = URL + '/customers/' + cid
        path = '/api/catalog/customers/' + cid
        def change(client, method, url, **data):
            return client.request(method, url, headers=csrf(client), json=data)
        old = dict(revision=owner.get(profile).json()['revision'], confirmed=True)
        edit = dict(**old, display_name='样例客户', phone='13800001234', address='样例花园')
        assert change(worker, 'PATCH', path, **edit).status_code == 403
        assert change(owner, 'PATCH', path, **edit).status_code == 200
        assert change(owner, 'DELETE', path, **old).status_code == 409
        info = owner.get(profile).json()
        assert info['phone'] == edit['phone'] and info['address'] == edit['address']
        token = dict(revision=info['revision'], confirmed=True)
        assert change(worker, 'DELETE', path, **token).status_code == 403
        assert change(owner, 'DELETE', path, **dict(token, confirmed=False)).status_code == 422
        addr = profile + '/addresses'
        data = dict(**token, name='样例联系人', phone='13800005678', address='样例花园 2 号')
        assert send(worker, addr, **data).status_code == 403
        contact = send(owner, addr, **data).json()
        assert send(owner, addr, **data).json() == contact
        assert len(owner.get(profile).json()['contacts']) == 1
        customer, = owner.get('/api/catalog/customer-directory').json()
        assert customer['pending'] is None and customer['ticket_kinds'] == []
        assert change(owner, 'DELETE', path, **token).status_code == 409
        assert change(owner, 'DELETE', addr + '/' + contact['id'], **token).status_code == 200
        assert change(owner, 'DELETE', path, **token).status_code == 200
        assert owner.get(profile).status_code == 404
        assert not any(x['id'] == cid for x in owner.get('/api/catalog/customers').json())

        cid = send(owner, '/api/catalog/customers', display_name='样例乙', confirmed=True).json()['id']
        profile = URL + '/customers/' + cid
        token = dict(revision=owner.get(profile).json()['revision'], confirmed=True)
        contact = send(owner, profile + '/addresses', **dict(data, **token)).json()
        ticket = send(owner, URL, confirmed=True, request_id=str(uuid4()), contact_id=contact['id'],
                      customer_name=data['name'], phone=data['phone'], address=data['address'], problem='样例报修')
        assert ticket.status_code == 200, ticket.text
        assert not owner.get(profile).json()['contacts'][0].get('removable')
        assert change(owner, 'DELETE', profile + '/addresses/' + contact['id'], **token).status_code == 409


def test_ticket_unfinished_and_direct_finish(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        worker_id = technician(owner, worker, 'sample-worker')
        for direct in (True, False):
            item = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True,
                        kind='installation', address=f'样例楼{int(direct)}', problem='样例安装').json()
            path = URL+'/'+item['id']
            def act(client, action, version, **fields):
                return send(client, path+'/change', confirmed=True, request_id=str(uuid4()),
                            version=version, action=action, **fields)
            assert act(owner,'scheduled',1,workers=[worker_id],day='2026-12-15',location='样例楼').is_success
            version = 2
            if not direct:
                assert act(worker,'progress',2).status_code == 422
                assert act(worker,'progress',2,note='现场未具备条件').is_success
                assert act(owner,'progress',3,note='已和客户沟通').is_success
                assert act(worker,'parts',4).is_success
                waiting = owner.get(URL).json()['items'][0]
                assert waiting['state'] == 'parts'
                assert waiting['calendar_visits'][0]['note'] is None
                assert act(worker,'progress',5,note='配件已到').is_success
                assert act(worker,'result',6,note='安装完成').is_success
                version = 7
            assert act(worker,'done',version,note='完成').status_code == 403
            assert act(owner,'done',version,note='已安装并验收').is_success
            assert act(owner,'progress',version+1,note='未完成').status_code == 409
            detail = owner.get(path).json()
            assert len(detail['fees']) == 1 and detail['fees'][0]['state'] == 'assigned'
            assert detail['events'][-1]['action'] == 'done'


def test_ticket_flow(application, monkeypatch):
    from datetime import datetime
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
        related = URL+'?related_to='+first.json()['id']
        assert owner.get(URL+'?summary=todo').json() == {'count': 1, 'followup': 0}
        assert not worker.get(related).json()['items']
        assert not worker.get(URL+'?summary=devices').json()['items']
        item, = owner.get(related).json()['items']
        assert owner.get(URL+'?summary=devices').json()['items'] == [
            {'contact_id': item['contact_id'], 'device': '厨房'}]
        assert owner.get(URL+'?contact_id='+item['contact_id']).json()['items'] == [item]
        assert owner.get(URL+'?ticket_id='+item['id']).json()['items'] == [item]
        job = dict(confirmed=True, request_id=str(uuid4()), action='scheduled', day='2026-11-11',
                   workers=[a,b], location='样例花园12号', version=1)
        assert send(owner, change, **job).status_code == 200
        assert send(owner, change, **job).status_code == 200
        assert len(owner.get(ticket).json()['fees']) == 2
        assert worker.get(URL+'?summary=todo').json() == {'count': 1, 'followup': 0}
        assert owner.get(URL+'?summary=todo').json() == {'count': 0, 'followup': 0}
        assert worker.get(related).json() == worker.get(URL).json()
        assert owner.get(URL).json()['items'][0]['visits'] == 1
        assert len(worker.get(ticket).json()['fees']) == 1
        source_id = owner.get(ticket).json()['source_id']
        assert owner.get('/api/sources/'+source_id).json()['text'] == (body.get('original') or body['problem'])
        assert worker.get(ticket).json()['source_id'] is None
        assert worker.get('/api/sources/'+source_id).status_code == 404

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
        assert owner.get(URL).json()['items'][0]['completed_on'] is None
        with monkeypatch.context() as clock:
            clock.setattr('app.service_records.tickets.now', lambda: datetime.fromisoformat('2026-11-12T16:01:00+00:00'))
            assert act(owner, 6, 'done', day='2026-11-15') == 200
        assert worker.get(URL).json()['items'][0]['completed_on'] == '2026-11-13'
        assert owner.get(URL).json()['items'][0]['callback'] == '2026-11-15'
        assert worker.get(URL).json()['items'][0]['callback'] is None
        visits = owner.get(URL).json()['items'][0]['calendar_visits']
        assert [(v['day'],v['state'],v['note']) for v in visits] == [
            ('2026-11-11','parts','样例结果'), ('2026-11-12','done','样例结果')]
        assert set(visits[0]['workers']) == {'worker1','worker2'}
        assert visits[1]['workers'] == ['worker1']
        assert all(v['workers'] == ['worker1'] for v in worker.get(URL).json()['items'][0]['calendar_visits'])
        assert act(owner, 7, 'callback') == 200
        assert owner.get(URL).json()['items'][0]['calendar_visits'] == visits
        assert all(e['action'] != 'callback' for e in worker.get(ticket).json()['events'])
        assert act(owner, 8, 'scheduled') == 409
        assert act(worker, 8, 'device') == 403
        assert act(owner, 8, 'device') == 200
        item = owner.get(URL).json()['items'][0]
        assert item['device'] == '样例结果'
        assert item['state']=='done' and not item['callback']
        assert item['completed_on']=='2026-11-13'
        assert item['completion_estimated']
        assert item['visits'] == 2
        history = owner.get('/api/service-records/contacts/'+item['contact_id']).json()
        assert history['items'][0]['latest_result']=='样例结果'
        assert len(owner.get(ticket).json()['fees'])==3
        assert len(owner.get(ticket).json()['claims']) == 2
        assert len(worker.get(BASE).json()['items']) == 1
        assert worker.get(BASE+'/overview').json()['assigned'] == 1
        assert len(other.get(BASE).json()['items']) == 1
        old = next(r for r in worker.get(ticket).json()['fees'] if not r['current'])
        assert worker.put(BASE+'/'+old['id']+'/report',headers=csrf(worker),json={
            'version':1,'operation_id':str(uuid4()),'report':REPORT}).status_code == 409
        fee = worker.get(BASE).json()['items'][0]
        assert fee['state']=='assigned'
        assert worker.put(BASE+'/'+fee['id']+'/report',headers=csrf(worker),json={
            'version':fee['version'],'operation_id':str(uuid4()),'report':REPORT}).status_code == 200


def test_completion_review(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'dateworker')
        key = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True,
                   address='日期样例', problem='样例维修').json()['id']
        path = URL + '/' + key

        def change(client, version, action, **values):
            values.setdefault('request_id', str(uuid4()))
            return send(client, path+'/change', confirmed=True, version=version, action=action, **values)


        def check(phase, pending, returned):
            for client, expected in ((owner, pending), (worker, returned)):
                assert client.get(URL+'?summary=todo').json()['followup'] == expected
                assert client.get(URL).json()['items'][0]['state'] == phase

        assert change(owner, 1, 'scheduled', workers=[uid], day='2025-11-01', location='日期样例').is_success
        report = dict(request_id=str(uuid4()), completed_on='2025-11-02', note='完成')
        assert change(worker, 2, 'result', **report).is_success
        assert change(worker, 2, 'result', **report).is_success
        check('result', 1, 0)
        assert change(worker, 3, 'result', note='重复提交').status_code == 409
        assert change(worker, 3, 'returned', note='退回').status_code == 403
        assert change(owner, 3, 'returned').status_code == 422
        assert change(owner, 3, 'device', note='样例标识').is_success
        check('result', 1, 0)
        assert change(owner, 4, 'returned', note='补充配件名称').is_success
        check('returned', 0, 1)
        assert worker.get(path).json()['events'][-1]['note'] == '补充配件名称'
        assert change(worker, 5, 'result', note='更换水管', completed_on='2025-11-02').is_success
        check('result', 1, 0)
        assert change(owner, 6, 'done', note='更换水管', completed_on='2025-11-02').is_success
        check('done', 0, 0)


def test_actual_completion_and_correction(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        uid = technician(owner, worker, 'dateworker')
        key = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True,
                   address='日期样例', problem='样例维修').json()['id']
        path = URL + '/' + key

        def change(client, version, action, **values):
            values.setdefault('request_id', str(uuid4()))
            return send(client, path+'/change', confirmed=True, version=version, action=action, **values)

        def count(day):
            return owner.get('/api/reports/business', params=dict(period='custom', start=day, end=day,
                             details=True)).json()['details']['tickets']['completed']

        assert change(owner, 1, 'scheduled', workers=[uid], day='2025-11-01', location='日期样例').is_success
        assert change(worker, 2, 'result', completed_on='2099-01-01', note='完成').status_code == 422
        assert change(worker, 2, 'result', completed_on='2025-11-02', note='完成').is_success
        assert owner.get(path).json()['events'][-1]['completed_on']=='2025-11-02'
        assert count('2025-11-02') == 0
        assert change(owner, 3, 'done', completed_on='2025-11-02', note='确认', day='2025-11-05').is_success
        assert count('2025-11-02') == 1
        original = owner.get(path).json()['events'][-1]
        assert original['day']=='2025-11-05'
        fee = worker.get(BASE).json()['items'][0]
        assert worker.get(BASE+'/'+fee['id']).json()['claim']['completed_on']=='2025-11-02'
        assert worker.put(BASE+'/'+fee['id']+'/report',headers=csrf(worker),json={
            'version':fee['version'],'operation_id':str(uuid4()),'report':dict(REPORT,worked_on='2025-11-02')}).is_success
        correction = dict(completed_on='2025-11-03', note='核对师傅工作记录',request_id=str(uuid4()))
        assert change(worker, 4, 'correct_completion', **correction).status_code == 403
        assert change(owner, 4, 'correct_completion', completed_on='2025-11-03').status_code == 422
        for _ in range(2):
            assert change(owner, 4, 'correct_completion', **correction).is_success
        assert count('2025-11-02') == 0 and count('2025-11-03') == 1
        assert owner.get(path).json()['events'][-2]==original
        assert owner.get(URL).json()['items'][0]['completed_on']=='2025-11-03'
        assert worker.get(BASE+'/'+fee['id']).json()['worked_on']=='2025-11-02'
        submitted = owner.get(BASE+'/'+fee['id']).json()
        approved = decide(owner, submitted, 'approve', amount_cents=6000)
        assert approved.is_success
        paid = decide(owner, approved.json(), 'paid', occurred_on='2025-11-04', note='样例已结清')
        assert paid.is_success
        settled = owner.get(BASE+'/'+fee['id']).json()
        assert change(owner, 5, 'correct_completion', completed_on='2025-11-01', note='复核').is_success
        assert owner.get(BASE+'/'+fee['id']).json()==settled
        assert count('2025-11-03') == 0 and count('2025-11-01') == 1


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
        assert intake('样例二号楼', '厨房', create_new=True).status_code == 409
        customer_id = owner.get(URL+'/contacts/'+contact+'/customer').json()['customer_id']
        assert intake('样例二号楼', '厨房', create_new=True,
                      link_customer=dict(customer_id=customer_id, confirmed=True)).status_code == 200
        assert intake('样例一号楼', '阳台', contact_id=contact).status_code == 200
        rows = owner.get(URL).json()['items']
        assert len(rows) == 3
        assert {t['device'] for t in rows if t['contact_id'] == contact} == {'厨房', '阳台'}
        assert len({t['contact_id'] for t in rows}) == 2
        same = [t for t in rows if t['contact_id'] == contact]
        assert owner.get(URL+'?related_to='+same[0]['id']).json()['items'] == same
        assert owner.get(URL+'?contact_id='+contact).json()['items'] == same
        from app.service_records.models import ServiceRecord
        with application.state.sessions.begin() as db:
            db.get(ServiceRecord, same[0]['record_id']).voided = True
        assert owner.get(URL+'?summary=todo').json()['count'] == 2
        assert len(owner.get(URL+'?summary=devices').json()['items']) == 2


def test_draft_rejects_invented_terms_and_ambiguous_fields(application, monkeypatch):
    from app.agent.provider import DeepSeekPlanner
    monkeypatch.setattr(DeepSeekPlanner, 'complete_json', lambda *args: ('{"symptoms":["不存在"]}', {}))
    with TestClient(application) as owner:
        login(owner)
        r = send(owner, URL+'/draft', text='13800001111，13800002222，今天或明天，壁挂炉报错 E3 E4').json()
        assert r == {'fields': {'problem': '壁挂炉 · 报错'}, 'source': 'local'}


def test_combined_fee_review(application):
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
        fee_id = worker.get(URL+'/'+ticket).json()['fees'][0]['id']
        data['completed_on'] = day
        data['report']['pending_deduction'] = dict(amount_cents=2000, occurred_on=day)
        for _ in range(2):
            assert send(worker, path, **data).is_success
        assert worker.get(BASE+'/'+fee_id).json()['state'] == 'assigned'
        assert owner.get(URL+'/'+ticket).json()['pending_report']['items'] == REPORT['items']
        assert send(owner, path, confirmed=True, request_id=str(uuid4()), action='returned',
                    version=3, note='请核对金额').is_success
        data.update(version=4, request_id=str(uuid4()))
        data['report']['items'] = [dict(name='安装', quantity=1, amount_cents=8000)]
        assert send(worker, path, **data).is_success
        done = dict(confirmed=True, request_id=str(uuid4()), action='done', completed_on=day,
                    version=5, note='安装完成')
        for _ in range(2):
            assert send(owner, path, **done).is_success
        fee = worker.get(BASE+'/'+fee_id).json()
        assert fee['state']=='review' and fee['claimed_cents']==8000 and fee['version']==2
        assert fee['report']['pending_deduction']['amount_cents']==2000
        assert owner.get(BASE+'?state=review').json()['claim_summary']['count']==1
        assert worker.get(BASE+'/overview').json()['assigned']==0
        stale = dict(operation_id=str(uuid4()), version=1, report=data['report'])
        assert worker.put(BASE+'/'+fee_id+'/report', headers=csrf(worker), json=stale).status_code == 409


def test_combined_fee_shared_assignment(application):
    with TestClient(application) as owner, TestClient(application) as worker, TestClient(application) as other:
        login(owner)
        workers = [technician(owner, worker, 'worker1'), technician(owner, other, 'worker2')]
        ticket = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True,
                      address='样例花园', problem='维修').json()['id']
        path = URL+'/'+ticket

        def change(client, version, action, **values):
            return send(client, path+'/change', confirmed=True, version=version, action=action,
                        request_id=str(uuid4()), **values)

        assert change(owner, 1, 'scheduled', workers=workers, location='样例花园', day='2025-01-01').is_success
        report = REPORT | {'worked_on':'2025-01-02'}
        assert change(worker, 2, 'result', completed_on='2025-01-01', note=report['result'], report=report).status_code == 422
        assert change(worker, 2, 'result', completed_on='2025-01-02', note=report['result'], report=report).is_success
        assert other.get(path).json()['pending_report'] is None
        assert change(other, 3, 'result', completed_on='2025-01-02', note=report['result'], report=report).status_code == 409
        assert change(owner, 3, 'done', completed_on='2025-01-01', note='样例确认').is_success
        fee = worker.get(BASE).json()['items'][0]
        assert fee['worked_on']=='2025-01-01' and fee['state']=='review'
        assert other.get(BASE+'/overview').json()['assigned']==1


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
        assert send(worker, path, **data).status_code == 409
        fee_id = worker.get(URL+'/'+ticket).json()['fees'][0]['id']
        record = owner.get(URL).json()['items'][0]['record_id']
        assert send(worker, BASE+'/reports', request_id=str(uuid4()), repeat_reason='同工单补报',
                    work={'service_record_id':record,'kind':'installation','location':'样例花园','description':'安装'},
                    report=REPORT).status_code == 409
        assert worker.get(BASE+'/overview').json()['assigned'] == 0
        report_url = BASE+'/'+fee_id+'/report'
        payload = dict(operation_id=str(uuid4()), version=1, report=REPORT | {'worked_on': day, 'items': [
            {'name':'安装工费','quantity':1,'amount_cents':10000},
            {'name':'交通费','quantity':1,'amount_cents':2000}]})
        assert worker.put(report_url,headers=csrf(worker),json=payload).status_code == 409
        assert send(worker,path,**(data | {'report':None})).is_success
        assert send(owner, path, confirmed=True, request_id=str(uuid4()), action='done',
                    version=3, note='安装完成').status_code == 200
        for _ in range(2):
            assert worker.put(report_url,headers=csrf(worker),json=payload).is_success
        fee = worker.get(BASE).json()['items'][0]
        assert fee['state']=='review' and fee['claimed_cents']==12000
        ledger = owner.get(BASE+'?state=review&offset=50').json()
        assert not ledger['items']
        assert ledger['claim_summary'] == {'claimed':12000,'confirmed':0,'count':1}
        assert decide(owner,fee,'approve',amount_cents=12000).json()['state']=='payable'
        report = owner.get('/api/reports/business?period=today&details=true').json()
        assert report['details']['tickets']=={'received':1,'dispatches':1,'completed':1}


def test_archive_order_reuses_record(application):
    from tests.integration.test_service_archive import archive, draft_path
    with TestClient(application) as owner:
        login(owner)
        path, _ = draft_path(owner, address='样例花园', problem='报修')
        archive(owner, path)
        record = owner.get(path).json()['archive']['id']
        combined = URL+'?include_history=true'
        entry, = owner.get(combined).json()['history']
        assert entry['record_id'] == record
        path = '/api/service-records/contacts/'+entry['contact_id']+'?record_id='
        assert owner.get(path+record).json()['items'][0]['id'] == record
        assert owner.get(path+str(uuid4())).json()['items'] == []
        with TestClient(application) as worker:
            technician(owner,worker,'demo-archive')
            assert worker.get(combined).json()['history'] == []
        endpoint = URL+'/archive/'+record
        body = dict(confirmed=True, version=1, kind='repair')
        result = send(owner, endpoint, **body)
        assert result.status_code == 200
        assert send(owner, endpoint, **body).json() == result.json()
        assert len(owner.get(URL).json()['items']) == 1
        assert owner.get(combined).json()['history'] == []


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
        assert owner.get(URL+'/'+first.json()['id']).json()['source_id'] == source
        contact = owner.get(URL).json()['items'][0]['contact_id']
        path = URL + '/contacts/' + contact + '/customer'
        assert owner.get(path).json()['customer_id']
        seed_legacy_contact(application, contact)
        assert owner.get(path).json()['customer_id'] is None
        unlinked, = owner.get('/api/catalog/customer-directory').json()
        assert unlinked['contact_id'] == contact and unlinked['id'] is None
        assert unlinked['ticket_kinds'] == ['repair']
        target = send(owner, '/api/catalog/customers', display_name='样例客户', confirmed=True).json()['id']
        assert send(worker, path, customer_id=target, confirmed=True).status_code == 403
        assert send(owner, path, customer_id=target, confirmed=False).status_code == 422
        for _ in range(2):
            assert send(owner, path, customer_id=target, confirmed=True).status_code == 200
        assert send(owner, path, customer_id=str(uuid4()), confirmed=True).status_code == 409
        assert owner.get(path).json()['customer_id'] == target
        assert worker.get('/api/catalog/customer-directory').status_code == 403
        rows = owner.get('/api/catalog/customer-directory').json()
        assert len(rows) == 1 and rows[0]['ticket_kinds'] == ['repair']
        customer = next(row for row in rows if row['id'] == target)
        assert customer['contacts'] == [{'id': contact, 'address': '样例花园3号', 'name': None, 'phone': None}]
        assert customer['pending'] is None
        directory = '/api/service-records/directory'
        assert not send(owner, directory, kind='installation').json()['items']
        assert send(owner, directory, kind='repair').json()['items'][0]['ticket_kinds'] == ['repair']
        new = dict(display_name='样例新增', confirmed=True)
        assert send(worker, path + '/new', **new).status_code == 403
        assert send(owner, path + '/new', **new).status_code == 409
        other = send(owner, URL, request_id=str(uuid4()), confirmed=True, create_new=True,
                     address='样例花园4号', problem='样例报修').json()['id']
        other_contact = next(t['contact_id'] for t in owner.get(URL).json()['items'] if t['id'] == other)
        path = URL + '/contacts/' + other_contact + '/customer'
        seed_legacy_contact(application, other_contact)
        result = send(owner, path + '/new', **new).json()
        assert owner.get(path).json()['customer_id'] == result['id']
        assert send(owner, path + '/new', **new).status_code == 409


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
