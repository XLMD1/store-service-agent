from datetime import datetime
from uuid import uuid4

from fastapi.testclient import TestClient

from app.business_report import ZONE
from tests.integration.test_inventory_opening import opening
from tests.integration.test_inventory_reservations import stock
from tests.integration.test_tickets import send, URL
from tests.integration.test_work_fees import technician, report


def test_activity_orders_and_visibility(stock, application):
    owner, params = stock
    today = datetime.now(ZONE).date()
    url = '/api/activity?day=' + today.isoformat()
    cid = params['opening_reservations'][0]['customer_id']
    order = str(uuid4())
    machine = dict(warehouse_id=params['warehouse_id'], model_id=params['model_id'], price=10000, qty=2000)
    part = dict(name='样例软管', unit='米', price=300, qty=1500)
    assert send(owner, '/api/sales', confirmed=True, operation_id=order, customer_id=cid, mode='reserve',
                lines=[machine, part], received=100, method='cash').is_success
    for version, qty in enumerate(([1000, 500], [1000, 1000]), 1):
        assert send(owner, '/api/sales/' + order, confirmed=True, mode='pickup', operation_id=str(uuid4()),
                    version=version, quantities=qty).is_success
    ticket = send(owner, URL, confirmed=True, request_id=str(uuid4()), create_new=True, customer_name='样例客户',
                address='样例花园', device='厨房', model='QA2026', problem='样例问题')
    path = URL + '/' + ticket.json()['id'] + '/change'
    with TestClient(application) as worker:
        wid = technician(owner, worker, 'demo-worker')
        assert send(owner, path, confirmed=True, request_id=str(uuid4()), action='scheduled', version=1,
                    workers=[wid], day=today.isoformat(), location='样例花园').is_success
        assert send(worker, path, confirmed=True, request_id=str(uuid4()), action='progress', version=2,
                    note='现场未具备条件').is_success
        assert [r['kind'] for r in worker.get(url).json()] == ['progress']
        with TestClient(application) as other:
            technician(owner, other, 'another-worker')
            assert other.get(url).json() == []
        report(worker)
        assert [r['kind'] for r in worker.get(url + '&recent=true').json()] == ['progress', 'report']
        mine = worker.get('/api/activity?day=2026-11-11').json()
        assert [(r['group'], r['actor']) for r in mine if r['group'] == 'fee'] == [('fee', 'demo-worker')]
    rows = owner.get(url).json()
    assert owner.get(url + '&recent=true').json() == rows[:5]
    assert len(rows) > 5
    assert owner.get('/api/activity?day=2010-01-01&recent=true').json() == []
    assert sorted(r['kind'] for r in rows if r['group'] == 'sale') == ['pickup', 'pickup', 'reserve']
    assert all('样例软管' in r['summary'] and r['id'] == order for r in rows if r['group'] == 'sale')
    assert not any(r['kind'] in ('reserve', 'pickup') and r['group'] == 'stock' for r in rows)
    assert [r['kind'] for r in rows if r['group'] == 'bill'] == ['deposit']
    assert {'new', 'scheduled', 'progress'} <= {r['kind'] for r in rows}
    assert owner.get('/api/activity?day=2010-01-01').json() == []
