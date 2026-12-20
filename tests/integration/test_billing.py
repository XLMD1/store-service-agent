from uuid import uuid4

from fastapi.testclient import TestClient
from tests.integration.test_auth import csrf, login
from tests.integration.test_work_fees import BASE, WORK, REPORT, decide, post, report, technician
from tests.integration.test_business_report import query
from tests.integration.test_inventory_opening import opening, confirm, draft
from tests.integration.test_inventory_reservations import stock, reservation, reservation_action


def test_split_fee(application):
    with TestClient(application) as o, TestClient(application) as w:
        login(o)
        technician(o,w,'demo-bill')
        def submit(**extra):
            return post(w,'/reports',request_id=str(uuid4()),work=WORK,report=REPORT|extra)
        assert submit(worked_on='2099-01-01').status_code == 422
        assert submit(reported_deduction_cents=8000).status_code == 422
        f = submit(reported_deduction_cents=1000).json()
        assert submit().status_code == 409
        returned = decide(o,f,'return',reason='核对上门记录').json()
        assert returned['state']=='returned'
        f = w.put(BASE+'/'+f['id']+'/report', headers=csrf(w),json=dict(operation_id=str(uuid4()),
            version=returned['version'],report=REPORT|dict(reported_deduction_cents=1000))).json()
        p=decide(o,f,'approve',amount_cents=6000).json()
        evidence=dict(occurred_on='2026-11-11',note='样例',collected_cents=50000,returned_cents=49000)
        assert decide(o,p,'deducted',**evidence).status_code==422
        assert decide(o,p,'paid',note='样例',occurred_on='2026-11-11').status_code==422
        part=decide(o,p,'deducted',amount_cents=1000,**evidence).json()
        assert part['remaining_cents']==5000 and part['state']=='payable'
        assert w.get(BASE+'/overview').json()['payable']==5000
        assert decide(o,part,'paid',occurred_on='2099-01-01',note='样例').status_code==422
        assert decide(o,part,'paid',occurred_on='2026-12-02',note='样例',amount_cents=5001).status_code==422
        done=decide(o,part,'paid',occurred_on='2026-12-02',note='样例').json()
        assert done['state']=='mixed'
        assert o.get(BASE).json()['totals']==dict(paid=5000,deducted=1000,payable=0)
        assert query(o,'2026-11-11')['current']['metrics']['deducted_cents']==1000
        assert query(o,'2026-12-02')['current']['metrics']['paid_cents']==5000
        assert decide(o,done,'reopen',reason='样例冲正').json()['remaining_cents']==5000
        assert query(o,'2026-12-02')['current']['metrics']['paid_cents']==0


def test_only_explicit_customer_documents(stock):
    from tests.integration.test_inventory_opening import add
    from tests.integration.test_inventory_reservations import change
    o,params=stock
    a=params['opening_reservations'][0]['customer_id']
    b=add(o,'customers',{'display_name':'示例客户甲'})['id']
    base='/api/billing/customers/'
    def available(cid):
        return {s['id'] for s in o.get(base+cid).json()['sources'] if s['kind']=='goods'}
    unknown=confirm(o,change(o,'inventory_outbound',params,basis_note='示例客户甲')).json()
    assert not available(a) and not available(b)
    doc=confirm(o,change(o,'inventory_outbound',params,customer_id=b)).json()
    assert doc['customer']['id']==b
    assert available(b)=={doc['business_id']} and not available(a)
    def bill(cid,row):
        return o.post(base+cid,headers=csrf(o),json=dict(operation_id=str(uuid4()),kind='goods',
            confirmed=True,day='2026-10-02',amount=2000,unit=1000,source=row['business_id'],
            source_version=1,note='样例'))
    assert bill(a,doc).status_code==422
    assert bill(b,unknown).status_code==422
    assert bill(b,doc).status_code==200
    assert not available(b)
    shipment, = o.get(base+b).json()['shipments']
    assert shipment['id']==doc['business_id'] and shipment['billed']
    assert o.get(base+a).json()['shipments']==[]
    reserved=reservation(o,params,quantity=1)['reservation']['id']
    pickup=confirm(o,reservation_action(o,'reservation_pickup',reserved)).json()
    assert available(a)=={pickup['business_id']} and not available(b)
    shipment, = o.get(base+a).json()['shipments']
    assert shipment['id']==pickup['business_id'] and not shipment['billed']


def test_customer_billing(stock, application):
    o,params=stock
    cid=params['opening_reservations'][0]['customer_id']
    path='/api/billing/customers/'+cid
    def read():
        return o.get(path).json()
    def write(kind,amount,**fields):
        return o.post(path,headers=csrf(o),json=dict(confirmed=True,kind=kind,day='2026-10-03',amount=amount,
            operation_id=str(fields.pop('op',uuid4())),note='样例',**fields))
    with TestClient(application) as w:
        technician(o,w,'bill-worker')
        assert w.get(path).status_code==403
        assert w.get('/api/billing/month?first=2026-10-01').status_code==403
    reserved=reservation(o,params,quantity=3,basis_kind='paid')['reservation']['id']
    assert read()['advance']==0
    assert write('quote',200000,source=reserved).status_code==200
    op=str(uuid4())
    receipt=write('receipt',100000,method='cash',op=op)
    assert write('receipt',100000,method='cash',op=op).json()==receipt.json()
    assert write('receipt',120000,method='cash',op=op).status_code==409
    assert read()['advance']==100000
    assert confirm(o,reservation_action(o,'reservation_pickup',reserved,quantity=2)).status_code==200
    source=next(r['id'] for r in read()['sources'] if r['kind']=='goods')
    assert write('goods',400000,source=source,unit=200000,source_version=0).status_code==422
    sale=write('goods',400000,source=source,unit=200000,source_version=1)
    assert sale.status_code==200, sale.text
    assert write('goods',400000,source=source,unit=200000,source_version=1).status_code==422
    assert query(o,'2026-10-03')['current']['metrics']['due_cents']==300000
    assert read()['due']==300000 and len(read()['allocations'])==1
    assert write('refund',1,method='cash',source=op).status_code==422
    assert write('credit',400000,source=sale.json()['id']).status_code==200
    assert write('refund',100000,method='cash',source=op).status_code==200
    assert read()['due']==read()['advance']==0
    assert write('reverse',0,source=op).status_code==422
    month='/api/billing/month'
    data=o.get(month+'?first=2026-10-01').json()
    close=dict(confirmed=True,first='2026-10-01',revision=data['revision'],operation_id=str(uuid4()))
    assert o.post(month,headers=csrf(o),json=close).status_code==200
    assert write('receipt',1,method='cash').status_code==200
    assert o.get(month+'?first=2026-10-01').json()['changed']


def test_batch_and_free(application):
    with TestClient(application) as o, TestClient(application) as w:
        login(o)
        technician(o,w,'sample')
        free=decide(o,report(w),'approve',amount_cents=0,reason='样例').json()
        assert free['state']=='free'
        def another():
            f=post(w,'/reports',request_id=str(uuid4()),work=WORK,report=REPORT,repeat_reason='二次上门').json()
            p=decide(o,f,'approve',amount_cents=6000).json()
            return dict(fee_id=p['id'],version=p['version'],confirmed=True)
        items=[another(),another()]
        data=dict(confirmed=True,operation_id=str(uuid4()),items=items,
                  payment=dict(action='paid',occurred_on='2026-11-12',note='样例'))
        items[1]['version']+=1
        assert post(o,'/batch',**data).status_code==409
        assert o.get(BASE).json()['totals']['payable']==12000
        items[1]['version']-=1
        assert post(o,'/batch',**data).status_code==200
        assert post(o,'/batch',**data).status_code==200
        assert o.get(BASE).json()['totals']['paid']==12000
        assert post(o,'/batch',**(data|dict(items=items[:1]))).status_code==409


def test_service_collection(stock,application):
    from tests.integration.test_tickets import send, URL
    o,params=stock
    cid=params['opening_reservations'][0]['customer_id']
    ledger='/api/billing/customers/'+cid
    with TestClient(application) as w, TestClient(application) as other:
        worker=technician(o,w,'sample')
        technician(o,other,'sample2')
        tid=send(o,URL,request_id=str(uuid4()),confirmed=True,create_new=True,address='样例花园',
            problem='样例',link_customer=dict(customer_id=cid,confirmed=True)).json()['id']
        assert send(o,URL+'/'+tid+'/change',confirmed=True,request_id=str(uuid4()),action='scheduled',
            day='2026-11-11',workers=[worker],location='样例花园',version=1).status_code==200
        def entry(kind,amount,source=tid,**kw):
            return dict(confirmed=True,kind=kind,amount=amount,source=source,day='2026-11-11',
                        note='样例',operation_id=str(uuid4()),**kw)
        assert send(o,ledger,**entry('service',10000,category='visit')).status_code==200
        url='/api/billing/collect/'+tid
        cash=entry('collection',10000,method='cash')
        assert send(other,url,**cash).status_code==422
        assert send(w,url,**cash).status_code==200
        assert send(w,url,**cash).status_code==200
        assert other.get(url).json()==[]
        assert o.get(ledger).json()['due']==0
        key=cash['operation_id']
        assert send(o,ledger,**entry('handover',9000,key)).status_code==200
        assert send(o,ledger,**entry('handover',1001,key)).status_code==422
        f=post(w,'/reports',request_id=str(uuid4()),work=WORK,report=REPORT,repeat_reason='样例').json()
        fee=decide(o,f,'approve',amount_cents=6000).json()
        evidence=dict(note='样例',occurred_on='2026-11-11',collection_id=key)
        assert decide(o,fee,'deducted',amount_cents=1001,**evidence).status_code==422
        part=decide(o,fee,'deducted',amount_cents=1000,**evidence)
        assert part.status_code==200,part.text
        assert w.get(url).json()[0]['held']==0
        assert query(o,'2026-11-11')['current']['metrics']['received_cents']==10000
