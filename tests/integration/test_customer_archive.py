from uuid import uuid4

from fastapi.testclient import TestClient
from tests.integration.test_auth import csrf, login
from tests.integration.test_inventory_opening import opening
from tests.integration.test_inventory_reservations import stock
from tests.integration.test_tickets import send
from tests.integration.test_work_fees import technician


def test_archive_restore_preserves_history_and_blocks_writes(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'worker1')
        catalog = '/api/catalog/customers'
        cid = send(owner, catalog, display_name='归档示例甲', confirmed=True).json()['id']
        path = catalog + '/' + cid
        profile = '/api/tickets/customers/' + cid
        bill = '/api/billing/customers/' + cid
        data = dict(confirmed=True, revision=owner.get(profile).json()['revision'])
        sale = dict(customer_id=cid, mode='direct', operation_id=str(uuid4()), confirmed=True,
                    received=1000, method='cash', lines=[dict(name='配件', unit='个', price=1000, qty=1000)])
        assert send(owner, '/api/sales', **sale).is_success
        rows = owner.get(bill).json()['rows']
        assert len(rows) == 2
        assert owner.request('DELETE', path, headers=csrf(owner), json=data).status_code == 409
        assert send(worker, path+'/archive', **data).status_code == 403
        assert send(owner, path+'/archive', revision=data['revision'], confirmed=False).status_code == 422
        assert send(owner, path+'/archive', **data).is_success
        assert send(owner, path+'/archive', **data).status_code == 409
        assert not owner.get(catalog).json()
        assert not owner.get('/api/catalog/customer-directory').json()
        assert owner.get('/api/catalog/customer-directory?archived=true').json()[0]['id'] == cid
        assert not send(owner, '/api/tickets/customer-matches', customer_name='归档示例甲').json()['customers']
        assert owner.get(bill).json()['rows'] == rows
        assert send(owner, '/api/sales', **dict(sale, operation_id=str(uuid4()))).status_code == 422
        assert send(owner, bill, confirmed=True, operation_id=str(uuid4()), kind='receipt',
                    method='cash', day='2026-10-02', amount=10, note='测试').status_code == 409
        data['revision'] = owner.get(profile).json()['revision']
        assert send(owner, path+'/restore', **data).is_success
        assert owner.get(catalog).json()[0]['id'] == cid
        assert owner.get(bill).json()['rows'] == rows
        assert send(owner, '/api/tickets/customer-matches', customer_name='归档示例甲').json()['customers'][0]['id'] == cid


def test_archive_pending_business(stock):
    owner, params = stock
    cid = params['opening_reservations'][0]['customer_id']
    path = '/api/catalog/customers/' + cid + '/archive'
    profile = '/api/tickets/customers/' + cid
    data = dict(confirmed=True, revision=owner.get(profile).json()['revision'])
    assert '待提货' in send(owner, path, **data).json()['detail']
    other = send(owner, '/api/catalog/customers', display_name='配件示例', confirmed=True).json()['id']
    sale = dict(customer_id=other, mode='reserve', confirmed=True, operation_id=str(uuid4()),
                received=100, method='cash', lines=[dict(name='配件', unit='个', price=1000, qty=1000)])
    assert send(owner, '/api/sales', **sale).is_success
    result = owner.get('/api/tickets/customers/'+other).json()
    assert len(result['archive_blockers']) == 2
    fields = dict(customer_name='工单示例', phone='13800009999', address='测试路')
    review = send(owner, '/api/tickets/customer-matches', **fields).json()['review']
    assert send(owner, '/api/tickets', **fields, confirmed=True, request_id=str(uuid4()), create_new=True,
                new_customer_review=review, problem='安装样例', kind='installation').is_success
    person = next(x for x in owner.get('/api/catalog/customer-directory').json() if x['display_name']=='工单示例')
    assert '未完成' in owner.get('/api/tickets/customers/'+person['id']).json()['archive_blockers'][0]


def test_only_active_unused_customer_can_be_deleted(application):
    with TestClient(application) as owner:
        login(owner)
        catalog = '/api/catalog/customers'
        cid = send(owner, catalog, display_name='空白样例', confirmed=True).json()['id']
        path = catalog + '/' + cid
        profile = '/api/tickets/customers/' + cid

        def change():
            return dict(confirmed=True, revision=owner.get(profile).json()['revision'])

        assert send(owner, path + '/archive', **change()).is_success
        assert owner.request('DELETE', path, headers=csrf(owner), json=change()).status_code == 409
        assert send(owner, path + '/restore', **change()).is_success
        assert owner.request('DELETE', path, headers=csrf(owner), json=change()).is_success
        assert owner.get(profile).status_code == 404
