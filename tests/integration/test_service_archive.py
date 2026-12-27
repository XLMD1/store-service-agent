from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import create_app
from tests.integration.test_auth import csrf, create_user, login
from tests.integration.test_sources import source_payload, submit


def draft_path(client, **fields):
    source = submit(client, source_payload()).json()
    path = f"/api/sources/{source['id']}/drafts"
    draft = client.post(path, headers=csrf(client), json={'request_id': str(uuid4()), 'fields': fields})
    assert draft.status_code == 201, draft.text
    return path + '/' + draft.json()['id'], source['id']


def preview(client, path, version=1, contact_id=None):
    association = {'contact_id': contact_id} if contact_id else {'create_new': True}
    return client.post(path + '/archive-preview', headers=csrf(client),
                       json={'version': version, **association})


def confirm(client, path, operation, **choice):
    return client.post(path + '/archive-confirm', headers=csrf(client),
                       json={'operation_id': operation, 'confirmed': True, **choice})


def search(client, query):
    result = client.post('/api/service-records/search', headers=csrf(client), json={'q': query})
    assert result.status_code == 200, result.text
    return result.json()


def test_archive_requires_review_for_same_phone_and_rechecks_changes(application):
    with TestClient(application) as owner:
        login(owner)
        directory = '/api/catalog/customer-directory'
        first, _ = draft_path(owner, phone='13800001234', address='样例甲', problem='漏水')
        archive(owner, first)
        customer, = owner.get(directory).json()
        assert customer['id']
        second, _ = draft_path(owner, phone='138-0000-1234', address='样例乙', problem='漏水')
        info = preview(owner, second).json()
        assert info['ownership']['customers'][0]['id'] == customer['id']
        decision = dict(operation_id=info['operation_id'], confirmed=True)
        def submit_choice(**choice):
            return owner.post(second+'/archive-confirm', headers=csrf(owner), json={**decision, **choice})
        assert submit_choice().status_code == 409
        assert submit_choice(customer_id=str(uuid4())).status_code == 409
        owner.post('/api/catalog/customers', headers=csrf(owner),
                   json=dict(display_name='样例乙',phone='13800001234',confirmed=True))
        assert submit_choice(customer_id=customer['id']).status_code == 409
        decision['operation_id'] = preview(owner, second).json()['operation_id']
        assert submit_choice(customer_id=customer['id'],create_customer=True).status_code == 422
        result = submit_choice(customer_id=customer['id'])
        assert result.status_code == 200, result.text
        assert submit_choice(customer_id=customer['id']).json() == result.json()
        rows = owner.get(directory).json()
        assert len(rows) == 2 and all(r['id'] for r in rows)
        assert len(next(r for r in rows if r['id']==customer['id'])['contacts']) == 2


def test_directory_filters_and_worker_scope(application):
    from tests.integration.test_work_fees import WORK, post, technician

    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        worker_id = technician(owner, worker, 'sample-tech')

        def directory(client=owner, **params):
            return client.post('/api/service-records/directory', headers=csrf(client), json=params)

        first, _ = draft_path(owner, phone='138 0000 1234', address='样例一号', customer_name='王先生',
                              problem='不热', model='G28B1S', error_code='E3', repair_date='2026-11-01',
                              repair_date_precision='day')
        one = archive(owner, first)
        second, _ = draft_path(owner, phone='13800001234', address='样例二号', problem='噪音')
        two = archive(owner, second)
        assert [r['id'] for r in directory().json()['items']] == [two['contact_id'], one['contact_id']]
        assert len(directory(q='1234').json()['items']) == 2
        for q in ('王先', 'g28', 'e3', '不热', '样例一'):
            assert directory(q=q).json()['items'][0]['id'] == one['contact_id']
        assert directory(model='g28', error_code='e3').json()['items'][0]['id'] == one['contact_id']
        assert not directory(model='G28',error_code='E30').json()['items']
        assert not directory(model='G28',error_code='E3',repair_date='2026-11-02').json()['items']
        assert not directory(q='%').json()['items']
        assert not directory(q='二号', repair_date='2026-11-01').json()['items']
        assert directory(q='样例', repair_date='2026-11-01').json()['items'][0]['id'] == one['contact_id']
        extra, _ = draft_path(owner, address='样例一号', problem='复访')
        archive(owner, extra, contact_id=one['contact_id'])
        rows = directory(q='13800001234').json()['items']
        assert len(rows) == 2 and rows[0]['summary']['problem'] == '复访'
        assert directory(q='E3').json()['items'][0]['summary']['problem'] == '不热'
        assert post(owner, '/jobs', request_id=str(uuid4()), worker_ids=[worker_id], confirmed=True,
                    work={**WORK, 'scheduled_on': '2026-11-01', 'service_record_id': one['id']}).status_code == 201
        assert directory(worker_name='sample-tech').json()['items'][0]['id'] == one['contact_id']
        assert directory(worker, mine=True).json()['items'][0]['id'] == one['contact_id']
        assert directory(worker, worker_name='other').status_code == 403
        assert not search(owner, '1234')['items']


def archive(client, path, **options):
    reviewed = preview(client, path, **options)
    assert reviewed.status_code == 200, reviewed.text
    choice = {'create_customer': True} if 'ownership' in reviewed.json() and not options.get('contact_id') else {}
    result = confirm(client, path, reviewed.json()['operation_id'], **choice)
    assert result.status_code == 200, result.text
    return result.json()


def test_archive_search_keeps_same_phone_addresses_separate(application, settings):
    with TestClient(application) as client:
        login(client)
        first, source_id = draft_path(client, phone='138 0000 0000', address='虚构花园一号',
                                      problem='无法启动', treatment='检查供电')
        one = archive(client, first)
        second, _ = draft_path(client, phone='13800000000', address='虚构花园二号', problem='不制热')
        two = archive(client, second)
        assert one['contact_id'] != two['contact_id']
        third, _ = draft_path(client, phone='13800000000', address='虚构花园二号', problem='二次报修')
        archive(client, third, contact_id=two['contact_id'])

    restarted = create_app(settings)
    try:
        with TestClient(restarted) as client:
            login(client)
            assert {item['address'] for item in search(client, '13800000000')['items']} == {'虚构花园一号', '虚构花园二号'}
            assert [row['id'] for row in search(client, '花园二号')['items']] == [two['contact_id']]
            result = client.get(f"/api/service-records/contacts/{one['contact_id']}")
            [row] = result.json()['items']
            assert row['fields']['problem'] == '无法启动'
            assert row['fields']['repair_date'] is None
            assert row['source_id'] == source_id
            assert client.get('/api/sources/' + source_id).status_code == 200
            assert client.get(f"/api/service-records/contacts/{two['contact_id']}").json()['items'][0]['fields']['problem'] == '二次报修'
            assert search(client, '从未存在的地址')['items'] == []
    finally:
        restarted.state.engine.dispose()


def test_archive_requires_valid_current_confirm_and_only_writes_once(application):
    with TestClient(application) as client:
        login(client)
        path, _ = draft_path(client, phone='138…45', uncertain_fields=['phone'], problem='虚构问题')
        assert preview(client, path).status_code == 422
        fields = {'phone': '138…45', 'address': '虚构街道', 'problem': '虚构问题', 'uncertain_fields': ['phone']}
        assert client.put(path, headers=csrf(client), json={'version': 1, 'fields': fields}).status_code == 200
        original = preview(client, path, version=2).json()['operation_id']
        assert client.put(path, headers=csrf(client), json={'version': 2, 'fields': fields}).status_code == 200
        assert confirm(client, path, original).status_code == 409
        current = preview(client, path, version=3).json()['operation_id']
        assert client.post(path + '/archive-confirm', json={'operation_id': current, 'confirmed': True}).status_code == 403
        assert client.post(path + '/archive-confirm', headers=csrf(client),
                           json={'operation_id': current, 'confirmed': False}).status_code == 422
        result = confirm(client, path, current)
        assert result.status_code == 200, result.text
        assert confirm(client, path, current).json() == result.json()
        assert confirm(client, path, str(uuid4())).status_code == 409
        assert client.get(path).json()['state'] == 'archived'
        assert client.put(path, headers=csrf(client), json={'version': 3, 'fields': fields}).status_code == 409
        assert search(client, '13845')['items'] == []


def test_archive_access_respects_confirmation_and_original_source_permissions(application):
    with TestClient(application) as owner, TestClient(application) as tech:
        login(owner)
        create_user(owner, username='demo-tech', roles=['technician'])
        login(tech, {'username': 'demo-tech', 'password': 'Sample-Stock-Password-123'})
        tech_path, _ = draft_path(tech, address='虚构地址', problem='虚构问题')
        assert preview(tech, tech_path).status_code == 403
        path, source = draft_path(owner, address='虚构地址', problem='虚构问题')
        assert preview(tech, path).status_code == 404
        saved = archive(owner, path)
        timeline = tech.get(f"/api/service-records/contacts/{saved['contact_id']}").json()['items']
        assert timeline[0]['source_id'] is None
        assert tech.get('/api/sources/' + source).status_code == 404


def test_import_kinds_share_customer_and_require_fresh_review(application):
    with TestClient(application) as owner:
        login(owner)
        url = '/api/catalog/customer-directory'
        fields = dict(customer_name='样例客户', address='样例小区', phone='13800001234', problem='样例服务')
        path, source = draft_path(owner, **fields)

        def imports(view):
            return [row['id'] for row in owner.get('/api/sources?view=' + view).json()['items']]

        def check(kind, **choice):
            return owner.post(path+'/archive-preview', headers=csrf(owner),
                              json=dict(version=1, work_kind=kind, **choice)).json()

        assert imports('pending') == [source]
        old = check('repair', create_new=True)
        info = check('installation', create_new=True)
        assert confirm(owner, path, old['operation_id']).status_code == 409
        first = confirm(owner, path, info['operation_id'], create_customer=True).json()
        assert first['work_kind'] == 'installation'
        assert confirm(owner, path, info['operation_id'], create_customer=True).json() == first
        assert imports('pending') == [] and imports('archived') == [source]
        customer, = owner.get(url).json()
        assert customer['ticket_kinds'] == ['installation']
        path, _ = draft_path(owner, **fields)
        info = check('repair', create_new=True)
        assert info['exact_ids'] == [customer['id']]
        assert confirm(owner, path, info['operation_id'], create_customer=True).status_code == 409
        info = check('repair', contact_id=first['contact_id'])
        assert confirm(owner, path, info['operation_id']).is_success
        path, _ = draft_path(owner, **fields)
        info = check('other', contact_id=first['contact_id'])
        assert confirm(owner, path, info['operation_id']).is_success
        customer, = owner.get(url).json()
        assert customer['ticket_kinds'] == ['installation', 'other', 'repair']
        assert len(customer['contacts']) == 1
        rows = owner.post('/api/service-records/directory', headers=csrf(owner), json={'kind':'other'}).json()
        assert rows['items'][0]['ticket_kinds'] == customer['ticket_kinds']
        listing = owner.get('/api/tickets?include_history=true').json()
        assert not listing['items'] and len(listing['history']) == 3
        assert owner.post('/api/tickets', headers=csrf(owner), json=dict(request_id=str(uuid4()),
                          confirmed=True, create_new=True, address='样例乙', problem='测试')).is_success
        assert len(imports('all')) == 3 and len(imports('tickets')) == 1
