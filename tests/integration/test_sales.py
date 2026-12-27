from uuid import uuid4

from tests.integration.test_auth import csrf
from tests.integration.test_inventory_opening import opening, balance
from tests.integration.test_inventory_reservations import stock


def test_mixed_order(stock):
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    path='/api/sales'
    bill='/api/billing/customers/'+cid

    def post(body,url=path):
        return client.post(url,headers=csrf(client),json={'confirmed':True,**body})

    def change(mode,version,qty):
        return dict(operation_id=str(uuid4()),version=version,mode=mode,quantities=qty)

    machine=dict(warehouse_id=p['warehouse_id'],model_id=p['model_id'],price=10000,qty=2000)
    part=dict(name='样例软管',unit='米',price=300,qty=1500)
    order=dict(operation_id=str(uuid4()),customer_id=cid,mode='reserve',lines=[machine,part],discount=101)
    assert post({**order,'lines':[machine,{**machine,'qty':7000}]}).status_code==422
    assert balance(client,p)['reserved']==3
    res=post(order)
    assert res.status_code==200,res.text
    assert post(order).json()==res.json()
    assert balance(client,p)['reserved']==5
    assert not any(s['kind']=='goods' for s in client.get(bill).json()['sources'])
    url=path+'/'+res.json()['id']
    first=change('pickup',1,[1000,500])
    result=post(first,url)
    assert result.status_code==200,result.text
    assert post(first,url).json()==result.json()
    assert post(change('cancel',1,[0,1000]),url).status_code==409
    assert post(change('pickup',2,[1000,1000]),url).status_code==200
    assert balance(client,p)['on_hand']==8
    statement=client.get(bill).json()
    assert not any(s['kind']=='goods' for s in statement['sources'])
    sources=[s for s in statement['rows'] if s['kind']=='goods']
    assert len(sources)==2 and sum(s['amount'] for s in sources)==20349
    for s in sources:
        body=dict(operation_id=str(uuid4()),kind='goods',day=s['day'],note='样例确认',amount=s['amount'],
                  source=s['source'],unit=s['amount'],source_version=1)
        assert post(body,bill).status_code==422
    assert client.get(bill).json()['due']==20349
    metrics=client.get('/api/reports/business?period=today&details=true').json()['sales']
    assert metrics['total']==20349 and metrics['parts']==sum(s['parts'] for s in sources)
    assert metrics['inventory']+metrics['parts']==metrics['total']
    assert client.get(path+'/parts').json()[0]['name']==part['name']
    direct={**order,'operation_id':str(uuid4()),'mode':'direct','lines':[part]}
    assert post(direct).status_code==200
    assert balance(client,p)['on_hand']==8
    held=post({**order,'operation_id':str(uuid4()),'lines':[part]}).json()
    assert post(change('cancel',1,[1500]),path+'/'+held['id']).json()['lines'][0]['left']==0
    assert client.get('/api/inventory/reconciliation').json()['consistent']


def test_sales_permissions_and_reservation_protection(stock,application):
    from fastapi.testclient import TestClient
    from tests.integration.test_auth import create_user,login
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    body=dict(operation_id=str(uuid4()),customer_id=cid,mode='reserve',confirmed=True,
              lines=[dict(warehouse_id=p['warehouse_id'],model_id=p['model_id'],price=3000,qty=1000)])
    create_user(client,roles=['technician'])
    with TestClient(application) as tech:
        login(tech,{'username':'demo-stock','password':'Sample-Stock-Password-123'})
        assert tech.get('/api/sales').status_code==403
        assert tech.post('/api/sales',headers=csrf(tech),json=body).status_code==403
    order=client.post('/api/sales',headers=csrf(client),json=body).json()
    rid=order['lines'][0]['reservation']
    for kind in ('reservation_cancel','reservation_pickup'):
        r=client.post('/api/drafts',headers=csrf(client),json={'kind':kind,'parameters':{
            'reservation_id':rid,'quantity':1,'occurred':{'precision':'date','date':'2026-10-02'},
            'basis_note':'样例单独操作'}})
        assert r.status_code==409
    assert balance(client,p)['reserved']==4


def test_checkout(stock):
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    bill='/api/billing/customers/'+cid
    def post(url,data):
        return client.post(url,headers=csrf(client),json=dict(confirmed=True,**data))
    order=dict(operation_id=str(uuid4()),customer_id=cid,mode='reserve',
               lines=[dict(warehouse_id=p['warehouse_id'],model_id=p['model_id'],price=3000,qty=1000)])
    assert post('/api/sales',dict(order,received=3001,method='cash')).status_code==422
    assert post('/api/sales',order).status_code==200
    url='/api/sales/'+order['operation_id']
    pick=dict(operation_id=str(uuid4()),mode='pickup',version=1,quantities=[1000],received=1200)
    assert post(url,pick).status_code==422
    assert post(url,dict(pick,method='cash',received=3001)).status_code==422
    assert balance(client,p)['on_hand']==10 and not client.get(bill).json()['rows']
    pick.update(method='wechat')
    for _ in range(2):
        assert post(url,pick).status_code==200
    assert post(url,dict(pick,received=1300)).status_code==409
    result=client.get(bill).json()
    assert result['due']==1800 and len(result['rows'])==2
    assert result['rows'][1]['method']=='wechat'
    assert post(bill,dict(operation_id=str(uuid4()),kind='receipt',amount=2800,
                          day=result['rows'][0]['day'],method='cash',note='样例预付款')).status_code==200
    direct=dict(order,operation_id=str(uuid4()),mode='direct',received=2000,method='cash')
    assert post('/api/sales',dict(direct,expected_balance=0)).status_code==409
    assert post('/api/sales',dict(direct,received=2001)).status_code==422
    for _ in range(2):
        assert post('/api/sales',direct).status_code==200
    result=client.get(bill).json()
    assert result['due']==result['advance']==0 and len(result['rows'])==5
    assert balance(client,p)['on_hand']==8
    free=dict(direct,operation_id=str(uuid4()),discount=3000,received=0,method=None)
    assert post('/api/sales',free).status_code==422
    assert post('/api/sales',dict(free,gift=True)).status_code==200
    assert len(client.get(bill).json()['rows'])==5


def test_single_checkout(stock):
    from tests.integration.test_inventory_reservations import reservation, reservation_action
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    rid=reservation(client,p,1)['reservation']['id']
    draft=reservation_action(client,'reservation_pickup',rid)
    url='/api/sales/single/'+draft['operation_id']
    body=dict(confirmed=True,unit=5000,received=300,method='cash',confirmation=dict(
        draft_id=draft['id'],draft_version=draft['version'],parameters=draft['parameters']))
    for _ in range(2):
        r=client.post(url,headers=csrf(client),json=body)
        assert r.status_code==200,r.text
    assert client.post(url,headers=csrf(client),json=dict(body,unit=4000)).status_code==409
    assert client.get('/api/billing/customers/'+cid).json()['due']==4700


def test_order_prepayment_isolation_and_cancellation(stock):
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    path='/api/sales'
    bill='/api/billing/customers/'+cid
    def post(url,data,status=200):
        r=client.post(url,headers=csrf(client),json=dict(confirmed=True,**data))
        assert r.status_code==status,r.text
        return r.json()
    def statement():
        return client.get(bill).json()
    def action(mode,version,qty):
        return dict(operation_id=str(uuid4()),mode=mode,version=version,quantities=[qty])
    line=dict(warehouse_id=p['warehouse_id'],model_id=p['model_id'],qty=3000,price=10000)
    order=dict(operation_id=str(uuid4()),mode='reserve',customer_id=cid,lines=[line],received=28000,method='wechat')
    post(path,dict(order,method=None),422)
    for _ in range(2):
        post(path,order)
    url=path+'/'+order['operation_id']
    b=statement()
    assert b['due']==b['available']==0 and b['advance']==28000 and len(b['rows'])==1
    receipt=b['rows'][0]
    assert receipt['prepaid_order']==order['operation_id']
    for kind in ['reverse','refund']:
        post(bill,dict(operation_id=str(uuid4()),kind=kind,amount=100,day=receipt['day'],
                       source=receipt['id'],note='样例',method='cash'),422)
    post(path,dict(order,operation_id=str(uuid4()),mode='direct',lines=[dict(name='配件',unit='个',qty=1000,price=3000)],
                   received=0,method=None))
    assert statement()['due']==3000 and statement()['advance']==28000
    pick=action('pickup',1,1000)
    post(url,dict(pick,received=1,method='cash'),422)
    for _ in range(2):
        post(url,pick)
    assert statement()['due']==3000 and statement()['advance']==18000
    cancel=action('cancel',2,1000)
    post(url,cancel,422)
    post(url,dict(cancel,disposition='refund'),422)
    assert balance(client,p)['reserved']==5
    for _ in range(2):
        post(url,dict(cancel,disposition='refund',method='wechat'))
    b=statement()
    assert b['advance']==10000 and b['due']==3000 and b['available']==0
    assert [r['amount'] for r in b['rows'] if r['kind']=='refund']==[8000]
    cancel=dict(action('cancel',3,1000),disposition='balance')
    for _ in range(2):
        post(url,cancel)
    b=statement()
    assert b['due']==0 and b['advance']==b['available']==7000
    assert balance(client,p)['reserved']==3
    assert sum(r['amount'] for r in b['rows'] if r['kind']=='receipt')==28000
    assert client.get(path).json()[0]['prepaid_left']==0
    post(bill,dict(operation_id=str(uuid4()),kind='refund',amount=7000,day=receipt['day'],
                   source=b['rows'][-1]['id'],note='样例退余额',method='cash'))
    assert statement()['advance']==0


def test_order_deposit_consumed_in_parts(stock):
    client,p=stock
    cid=p['opening_reservations'][0]['customer_id']
    def post(url,**data):
        r=client.post(url,headers=csrf(client),json=dict(confirmed=True,operation_id=str(uuid4()),**data))
        assert r.status_code==200,r.text
        return r.json()
    order=post('/api/sales',customer_id=cid,mode='reserve',received=1500,method='bank',
               lines=[dict(name='配件',unit='米',qty=3000,price=1000)],discount=1)
    url='/api/sales/'+order['id']
    post(url,mode='cancel',version=1,quantities=[1000])
    post(url,mode='pickup',version=2,quantities=[1000])
    post(url,mode='pickup',version=3,quantities=[1000],received=499,method='cash')
    b=client.get('/api/billing/customers/'+cid).json()
    assert b['due']==b['advance']==0
    assert [r['amount'] for r in b['rows'] if r['kind']=='receipt']==[1500,499]

    goods=next(r for r in b['rows'] if r['kind']=='goods')
    bill='/api/billing/customers/'+cid
    post(bill,kind='credit',amount=250,source=goods['id'],day=goods['day'],note='样例退货')
    post(bill,kind='refund',amount=250,method='wechat',source=goods['id'],day=goods['day'],note='样例退款')
    assert client.get(bill).json()['advance']==0
    data = client.get('/api/billing/period', params=dict(scope='customers', start=goods['day'],
                      end=goods['day'], person_id=cid)).json()
    group, = data['orders'][cid]
    assert group['id'] == order['id']
    assert (group['gross'], group['credit'], group['applied'], group['due']) == (1999, 250, 1749, 0)
    assert set(group['ids']) == {e['id'] for e in data['details'][cid]}
