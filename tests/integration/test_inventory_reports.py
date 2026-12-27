from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text

from tests.integration.test_auth import csrf, login, create_user
from tests.integration.test_inventory_opening import opening, draft, confirm, add
from tests.integration.test_inventory_operations import opened, inbound
from tests.integration.test_inventory_reservations import reservation_action, change
from tests.integration.test_inventory_opening import balance


def statistics(client, params, **extra):
    return client.get('/api/inventory/statistics', params={
        'start': '2026-10-02', 'end': '2026-10-02',
        'warehouse_id': params['warehouse_id'], 'model_id': params['model_id'], **extra})


def test_statistics_uses_effective_inbound_only_and_beijing_inclusive_dates(opened):
    client, params = opened
    first = confirm(client, inbound(client, params)).json()
    second = {**params, 'quantity': 8, 'occurred': {'precision': 'datetime', 'at': '2026-10-02T15:59:59+00:00'}}
    assert confirm(client, inbound(client, second)).status_code == 200
    outside = {**params, 'quantity': 9, 'occurred': {'precision': 'datetime', 'at': '2026-10-02T16:00:00+00:00'}}
    assert confirm(client, inbound(client, outside)).status_code == 200
    for group in ['date', 'warehouse', 'model']:
        response = statistics(client, params, group_by=group)
        assert response.status_code == 200, response.text
        result = response.json()
        assert result['total_quantity'] == 13
        assert len(result['documents']) == 2 and sum(x['quantity'] for x in result['groups']) == 13
        assert len(result['groups']) == 1
        assert result['coverage'][0]['coverage_status'] == 'covered'
        assert result['queried_at']
    result = statistics(client, params, start='2026-10-03', end='2026-10-03').json()
    assert result['total_quantity'] == 9
    docs = client.get('/api/inventory/documents', params={'warehouse_id': params['warehouse_id']}).json()
    assert len(docs) == 3 and first['business_id'] in [row['id'] for row in docs]
    assert all(row['kind'] == 'inbound' and row['corrections'] == [] for row in docs)


def test_statistics_distinguishes_before_t0_zero_and_uninitialized(opened):
    client, params = opened
    before = statistics(client, params, start='2026-09-01', end='2026-09-30').json()
    assert before['total_quantity'] == 0 and before['coverage'][0]['coverage_status'] == 'before_t0'
    same_day = statistics(client, params, start='2026-10-01', end='2026-10-01').json()
    assert same_day['coverage'][0]['coverage_status'] == 'partial'
    zero = statistics(client, params).json()
    assert zero['total_quantity'] == 0 and zero['coverage'][0]['status'] == 'opened'
    model = add(client, 'models', {'name': '未建账统计示例型号'})
    unknown = statistics(client, params, model_id=model['id']).json()
    assert unknown['total_quantity'] == 0 and unknown['coverage'][0]['coverage_status'] == 'uninitialized'
    assert unknown['coverage'][0]['t0'] is None


def test_report_validation_and_reconciliation_permission(application, opened):
    client, params = opened
    assert statistics(client, params, start='2026-10-03', end='2026-10-02').status_code == 422
    assert statistics(client, params, group_by='invalid').status_code == 422
    assert statistics(client, params, warehouse_id=str(uuid4())).status_code == 404
    assert client.get('/api/inventory/documents', params={'model_id': str(uuid4())}).status_code == 404
    create_user(client, roles=['technician'])
    with TestClient(application) as worker:
        assert worker.get('/api/inventory/statistics', params={'start': '2026-10-01', 'end': '2026-10-02'}).status_code == 401
        login(worker, {'username': 'demo-stock', 'password': 'Sample-Stock-Password-123'})
        assert statistics(worker, params).status_code == 403
        assert worker.get('/api/inventory/documents').status_code == 403
        assert worker.get('/api/inventory/reconciliation').status_code == 403
        assert worker.get('/api/inventory/alerts').status_code == 403
        for action in ('preview', 'confirm'):
            assert worker.post('/api/stock-count/' + action, headers=csrf(worker), json=[]).status_code == 403


def test_reconciliation_checks_ledger_and_reservation_sums_and_unknown(application, opened):
    client, params = opened
    model = add(client, 'models', {'name': '未建账对账示例型号'})
    response = client.get('/api/inventory/reconciliation', params={'warehouse_id': params['warehouse_id']})
    assert response.status_code == 200, response.text
    result = response.json()
    rows = {row['model']['id']: row for row in result['items']}
    item = rows[params['model_id']]
    assert item['consistent'] and result['consistent']
    assert (item['on_hand'], item['ledger_on_hand'], item['reserved'], item['ledger_reserved'], item['reservation_remaining']) == (10, 10, 3, 3, 3)
    assert rows[model['id']]['status'] == 'uninitialized' and rows[model['id']]['consistent'] is None
    with application.state.sessions.begin() as db:
        db.execute(text('UPDATE inventory_accounts SET on_hand=11'))
    broken = client.get('/api/inventory/reconciliation').json()
    assert broken['consistent'] is False
    assert any(row['on_hand'] == 11 and row['consistent'] is False for row in broken['items'])


def test_statistics_corrections_retain_original_date_and_do_not_count_adjustments(application, opened):
    client, params = opened
    purchase = {'supplier': '示例供货方', 'unit_cents': 12005}
    receipt = confirm(client, inbound(client, {**params, 'purchase': purchase})).json()
    body = {'kind': 'inventory_adjustment', 'parameters': {
        'warehouse_id': params['warehouse_id'], 'model_id': params['model_id'], 'on_hand': 18,
        'occurred': {'precision': 'date', 'date': '2026-10-03'}, 'basis_note': '虚构盘点核对'}}
    response = client.post('/api/drafts', headers=csrf(client), json=body)
    assert response.status_code == 201, response.text
    assert confirm(client, response.json()).status_code == 200
    selected=balance(client,params)['reservations'][0]['id']
    assert confirm(client,reservation_action(client,'reservation_pickup',selected,2)).status_code==200
    correction = client.post('/api/drafts', headers=csrf(client), json={
        'kind': 'inventory_correction', 'parameters': {'document_id': receipt['business_id'],
            'new_quantity': 4, 'basis_note': '虚构原入库5更正4'}})
    assert correction.status_code == 201, correction.text
    assert confirm(client, correction.json()).status_code == 200
    result = statistics(client, params).json()
    assert result['total_quantity'] == 4 and len(result['documents']) == 1
    assert statistics(client, params, purchases=True).json()['total_cents'] == 48020
    doc = result['documents'][0]
    assert (doc['original_quantity'], doc['effective_quantity'], doc['version']) == (5, 4, 2)
    assert [(x['old_quantity'], x['new_quantity']) for x in doc['corrections']] == [(5, 4)]
    assert statistics(client, params, start='2026-10-03', end='2026-10-03').json()['total_quantity'] == 0
    assert client.get('/api/inventory/reconciliation').json()['consistent']
    with application.state.sessions.begin() as db:
        db.execute(text("UPDATE inventory_documents SET effective_quantity=3 WHERE id=:id"), {'id': receipt['business_id']})
    assert client.get('/api/inventory/reconciliation').json()['consistent'] is False


def test_zeroed_inbound_remains_traceable_without_counting_as_new_inbound(opened):
    client, params = opened
    receipt = confirm(client, inbound(client, params)).json()
    correction = client.post('/api/drafts', headers=csrf(client), json={
        'kind': 'inventory_correction', 'parameters': {'document_id': receipt['business_id'],
            'new_quantity': 0, 'basis_note': '虚构有效入库归零核实'}})
    assert correction.status_code == 201, correction.text
    assert confirm(client, correction.json()).status_code == 200
    result = statistics(client, params).json()
    assert result['total_quantity'] == 0 and result['groups'][0]['quantity'] == 0
    docs = client.get('/api/inventory/documents', params={'warehouse_id': params['warehouse_id']}).json()
    assert len(docs) == 1 and docs[0]['id'] == receipt['business_id']
    assert docs[0]['original_quantity'] == 5 and docs[0]['effective_quantity'] == 0
    assert docs[0]['corrections'][0]['new_quantity'] == 0


def test_stock_count_atomic_and_replay(opening, application):
    client, params = opening
    other = {**params, 'model_id': add(client, 'models', {'name': '样例B'})['id']}
    for row in (params, other):
        assert confirm(client, draft(client, row)).status_code == 200

    def count(path, body):
        return client.post('/api/stock-count/' + path, headers=csrf(client), json=body)

    items = [dict(warehouse_id=row['warehouse_id'], model_id=row['model_id'], account_version=1,
                  on_hand=n, basis_note='样例盘点') for row, n in [(params, 8), (other, 12)]]
    assert count('preview', [{**items[0], 'on_hand': 2}]).status_code == 422
    assert count('preview', [{**items[0], 'account_version': 2}]).status_code == 409
    drafts = count('preview', items).json()
    payload = [dict(operation_id=d['operation_id'], draft_id=d['id'], draft_version=d['version'],
                    parameters=d['parameters']) for d in drafts]
    payload.sort(key=lambda row: row['operation_id'])
    assert count('confirm', [payload[0], {**payload[1], 'draft_version': 2}]).status_code == 409
    assert all(balance(client, row)['on_hand'] == 10 for row in (params, other))
    result = count('confirm', payload)
    assert result.status_code == 200, result.text
    assert count('confirm', payload).json() == result.json()
    rows = client.get('/api/inventory/ledger?kind=adjustment').json()
    assert sorted(row['on_hand_after'] for row in rows) == [8, 12]
    assert client.get('/api/inventory/reconciliation').json()['consistent']
    with application.state.sessions.begin() as db:
        db.execute(text('UPDATE inventory_accounts SET on_hand=11'))
    pending = count('preview', [{**items[0], 'account_version': 2, 'on_hand': 9}]).json()[0]
    assert count('confirm', [dict(operation_id=pending['operation_id'], draft_id=pending['id'],
        draft_version=pending['version'], parameters=pending['parameters'])]).status_code == 409


def test_cross_warehouse_ledger_preserves_balances_and_customer_after_correction(opening):
    client, params = opening
    customer = params['opening_reservations'][0]['customer_id']
    for row in [params, {**params, 'warehouse_id': add(client, 'warehouses', {'code':'M8','name':'样例库'})['id']}]:
        assert confirm(client, draft(client, row)).status_code == 200
    source = confirm(client, change(client, 'inventory_outbound', params, customer_id=customer)).json()
    correction = client.post('/api/drafts', headers=csrf(client), json={'kind':'inventory_correction',
        'parameters':{'document_id':source['business_id'], 'new_quantity':1, 'basis_note':'样例更正'}})
    assert confirm(client, correction.json()).status_code == 200
    assert len(client.get('/api/inventory/ledger?kind=opening').json()) == 2
    url = '/api/inventory/ledger?customer_id=' + customer
    rows = client.get(url).json()
    assert [r['on_hand_after'] for r in rows] == [9, 8]
    assert all(r['customer']=='示例客户甲' for r in rows)
    assert client.get(url+'&offset=1&limit=1').json() == rows[1:]


def test_count_rejects_inventory_change_after_preview(opened):
    client, params = opened
    preview = client.post('/api/stock-count/preview', headers=csrf(client), json=[{
        'warehouse_id': params['warehouse_id'], 'model_id': params['model_id'],
        'account_version': 1, 'on_hand': 7, 'basis_note': '样例盘点'}]).json()[0]
    assert confirm(client, inbound(client, params)).status_code == 200
    response = client.post('/api/stock-count/confirm', headers=csrf(client), json=[{
        'operation_id': preview['operation_id'], 'draft_id': preview['id'],
        'draft_version': preview['version'], 'parameters': preview['parameters']}])
    assert response.status_code == 409
    assert balance(client, params)['on_hand'] == 15


def test_purchase_prices_and_excel_only_use_confirmed_inbound(opened, application):
    from io import BytesIO
    from zipfile import ZipFile
    from xml.etree import ElementTree
    from tests.integration.test_work_fees import technician

    owner, params = opened
    priced = dict(params, purchase={'supplier': '=示例厂商', 'unit_cents': 12005})
    pending = inbound(owner, priced)
    assert statistics(owner, params, purchases=True).json()['total_cents'] == 0
    assert confirm(owner, pending).is_success
    assert confirm(owner, pending).is_success
    assert confirm(owner, inbound(owner, params)).is_success
    assert 'supplier' not in statistics(owner, params).json()['documents'][0]
    report = statistics(owner, params, group_by='supplier').json()
    assert (report['total_quantity'], report['total_cents'], report['unpriced']) == (10, 60025, 1)
    assert statistics(owner, params, supplier='厂商').json()['total_quantity'] == 5
    response = statistics(owner, params, supplier='厂商', excel=True)
    with ZipFile(BytesIO(response.content)) as book:
        assert book.testzip() is None
        summary = ElementTree.fromstring(book.read('xl/worksheets/sheet1.xml'))
        detail = ElementTree.fromstring(book.read('xl/worksheets/sheet2.xml'))
        for sheet in (summary, detail):
            pane = sheet.find('.//{*}pane')
            assert pane.get('ySplit') == '2'
            assert pane.get('xSplit') is None
        assert len(detail.findall('.//{*}row')) == 3
        assert detail.find(".//{*}c[@r='H3']/{*}v").text == '600.25'
        assert detail.find('.//{*}f') is None
        assert '=示例厂商' in book.read('xl/sharedStrings.xml').decode()
    with TestClient(application) as worker:
        technician(owner, worker, 'sample-worker')
        for query in ({'excel': True}, {'purchases': True}, {'supplier': '厂商'}, {'group_by': 'supplier'}):
            assert statistics(worker, params, **query).status_code == 403


def test_supplier_prices_payments_corrections_and_refunds(opened, application):
    from io import BytesIO
    from zipfile import ZipFile
    from tests.integration.test_work_fees import technician

    owner, params = opened
    base = '/api/inventory/suppliers'
    receipt = confirm(owner, inbound(owner, params)).json()
    path = base + '/' + receipt['business_id']

    def current():
        return owner.get(base).json()['groups'][0]['orders'][0]

    def post(row, **data):
        return owner.post(path, headers=csrf(owner), json=dict(
            confirmed=True, operation_id=str(uuid4()), version=row['version'], sequence=row['sequence'], **data))

    row = current()
    assert row['status'] == 'missing'
    pay = dict(kind='pay', day='2026-10-02', amount=10000, method='bank')
    assert post(row, **pay).status_code == 422
    price = dict(supplier='示例厂商', unit_cents=2000)
    assert post(row, kind='price', purchase=price).is_success
    assert statistics(owner, params, supplier='示例').json()['total_cents'] == 10000
    prior, = owner.get(base, params={'start':'2026-10-03'}).json()['groups']
    assert prior['opening'] == 10000 and not prior['orders'] and prior['due'] == 0
    row = current()
    assert row['due'] == 10000
    assert post(row, **{**pay, 'amount':10001}).status_code == 422
    first = dict(**pay, operation_id=str(uuid4()), confirmed=True, sequence=row['sequence'], version=row['version'])
    first['amount'] = 4000
    assert owner.post(path, headers=csrf(owner), json={**first,'confirmed':False}).status_code == 422
    for _ in range(2):
        assert owner.post(path, headers=csrf(owner), json=first).is_success
    assert owner.post(path, headers=csrf(owner), json={**first,'amount':1}).status_code == 409
    assert post(row, **pay).status_code == 409
    assert current()['due'] == 6000
    assert owner.get(base, params={'start':'2026-10-03'}).json()['groups'][0]['opening'] == 6000
    assert post(current(), kind='price', purchase={**price,'supplier':'其他厂商'}).status_code == 422
    undo = dict(kind='cancel', source=first['operation_id'], note='样例误记')
    assert post(current(), **undo).is_success
    assert owner.get(base, params={'start':'2026-10-03'}).json()['groups'][0]['opening'] == 10000
    assert post(current(), **undo).status_code == 409
    assert post(current(), **pay).is_success
    assert current()['status'] == 'settled'
    correction = owner.post('/api/drafts', headers=csrf(owner), json={
        'kind':'inventory_correction','parameters':{'document_id':receipt['business_id'],
        'new_quantity':4, 'basis_note':'样例数量更正'}})
    assert confirm(owner, correction.json()).is_success
    assert current()['credit'] == 2000
    assert post(current(), **{**pay,'kind':'refund','amount':2000}).is_success
    assert current()['paid'] == 8000 and current()['status'] == 'settled'
    assert owner.get(base, params={'status':'due'}).json()['groups'] == []
    with ZipFile(BytesIO(owner.get(base, params={'excel':True}).content)) as book:
        assert book.testzip() is None
        for n in range(1,4):
            xml = book.read(f'xl/worksheets/sheet{n}.xml')
            assert b'xSplit' not in xml and b'ySplit="2"' in xml
        assert b'<v>80</v>' in book.read('xl/worksheets/sheet1.xml')
    with TestClient(application) as worker:
        technician(owner, worker, 'sample-worker')
        assert worker.get(base).status_code == 403
        assert worker.get(base+'?excel=true').status_code == 403
        assert worker.post(path, headers=csrf(worker), json=first).status_code == 403


def test_supplier_parallel_payments_only_apply_once(opened, application):
    from concurrent.futures import ThreadPoolExecutor
    from tests.integration.test_auth import OWNER

    owner, params = opened
    price = {'supplier': '示例并发供货商', 'unit_cents': 1000}
    receipt = confirm(owner, inbound(owner, dict(params, purchase=price))).json()
    base = '/api/inventory/suppliers'
    path = base + '/' + receipt['business_id']
    row = owner.get(base).json()['groups'][0]['orders'][0]
    payload = dict(confirmed=True, version=row['version'], sequence=0, kind='pay',
                   day='2026-10-02', amount=5000, method='bank')
    with TestClient(application) as second:
        login(second, OWNER)
        with ThreadPoolExecutor(max_workers=2) as pool:
            requests = [pool.submit(c.post, path, headers=csrf(c), json=dict(payload, operation_id=str(uuid4())))
                        for c in (owner, second)]
            assert sorted(r.result().status_code for r in requests) == [200, 409]
    group = owner.get(base).json()['groups'][0]
    assert group['paid'] == 5000 and group['due'] == 0
    assert len(group['orders'][0]['entries']) == 1


def test_supplier_exact_name_selection_and_export(opened):
    from io import BytesIO
    from urllib.parse import unquote
    from zipfile import ZipFile

    owner, params = opened
    url = '/api/inventory/suppliers'
    name = '样例甲&乙'
    for supplier in [name, name+'分店', name]:
        purchase = dict(supplier=supplier, unit_cents=1300)
        assert confirm(owner, inbound(owner, dict(params, purchase=purchase))).is_success
    assert len(owner.get(url, params=dict(supplier=name)).json()['groups']) == 2
    query = dict(exact_supplier=name, start='2026-10-02', end='2026-10-02', status='due')
    group, = owner.get(url, params=query).json()['groups']
    assert group['name']==name and len(group['orders'])==2 and group['due']==13000
    reply=owner.get(url, params=dict(query, excel=True))
    assert '样例甲' in unquote(reply.headers['content-disposition'])
    with ZipFile(BytesIO(reply.content)) as book:
        strings = book.read('xl/sharedStrings.xml').decode()
        assert '样例甲&amp;乙' in strings and '分店' not in strings
        assert b'<v>130</v>' in book.read('xl/worksheets/sheet1.xml')
    assert owner.get(url, params=dict(query,status='settled')).json()['groups']==[]
    assert owner.get(url, params=dict(query,excel=True,exact_supplier='样例甲')).status_code==404


def test_supplier_opening_uses_actual_payment_day_and_separate_suppliers(opened):
    from io import BytesIO
    from zipfile import ZipFile

    owner, params = opened
    url = '/api/inventory/suppliers'
    for name in ('样例甲', '样例甲分店'):
        purchase = dict(supplier=name, unit_cents=2000)
        confirm(owner, inbound(owner, dict(params, purchase=purchase))).raise_for_status()
    group, = owner.get(url, params=dict(exact_supplier='样例甲')).json()['groups']
    row, = group['orders']
    for sequence, day, amount in [(0,'2026-10-02',4000),(1,'2026-10-03',6000)]:
        owner.post(url+'/'+row['id'], headers=csrf(owner), json=dict(confirmed=True,
            operation_id=str(uuid4()), version=row['version'], sequence=sequence, kind='pay',
            day=day, amount=amount, method='bank')).raise_for_status()
    query = dict(start='2026-10-03', end='2026-10-31')
    data = owner.get(url, params=query).json()
    assert data['cutoff']=='2026-10-02'
    assert {g['name']:g['opening'] for g in data['groups']} == {'样例甲':6000, '样例甲分店':10000}
    query['exact_supplier']='样例甲'
    assert owner.get(url, params=dict(query,start='2026-10-04')).json()['groups']==[]
    with ZipFile(BytesIO(owner.get(url, params=dict(query,excel=True)).content)) as book:
        labels=book.read('xl/sharedStrings.xml').decode()
        assert '此前欠供货商' in labels and '截至 2026-10-02' in labels and '分店' not in labels
        assert b'<v>60</v>' in book.read('xl/worksheets/sheet1.xml')
