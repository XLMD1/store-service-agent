from uuid import uuid4

from fastapi.testclient import TestClient
from tests.integration.test_auth import csrf, login
from tests.integration.test_work_fees import BASE, WORK, REPORT, decide, post, report, technician
from tests.integration.test_business_report import query
from tests.integration.test_inventory_opening import opening, confirm, draft
from tests.integration.test_inventory_reservations import stock, reservation, reservation_action


def check_excel(owner, url, title, count, amount):
    from io import BytesIO
    from xml.etree import ElementTree
    from zipfile import ZipFile
    reply=owner.get(url+'&excel=true')
    assert reply.status_code==200 and '.xlsx' in reply.headers['content-disposition']
    with ZipFile(BytesIO(reply.content)) as book:
        assert book.testzip() is None
        assert title+'汇总' in book.read('xl/workbook.xml').decode()
        assert title+'明细' in book.read('xl/workbook.xml').decode()
        labels = ('客户还欠','新增账款','已收金额','客户余额（含预付款）') if title=='客户' else (
            '还需付给师傅','已确认工费','已付工费','已抵扣工费')
        assert all(label in book.read('xl/sharedStrings.xml').decode() for label in labels)
        from datetime import date, timedelta
        cutoff = date.fromisoformat(url.split('start=')[1][:10]) - timedelta(days=1)
        note = f'此前客户欠款为截至 {cutoff} 的未结款项' if title=='客户' else f'此前欠师傅为截至 {cutoff} 未结清的工费'
        assert note in book.read('xl/sharedStrings.xml').decode()
        xml=ElementTree.fromstring(book.read('xl/worksheets/sheet2.xml'))
        assert len(xml.findall('.//{*}row'))==count+2
        assert float(xml.find(".//{*}c[@r='D3']/{*}v").text)==amount
        assert xml.find('.//{*}pane').get('xSplit') is None
        assert xml.find('.//{*}f') is None
        if title == '工费':
            assert '逐单工费' in book.read('xl/workbook.xml').decode()
            items = ElementTree.fromstring(book.read('xl/worksheets/sheet3.xml'))
            strings = [''.join(s.itertext()) for s in ElementTree.fromstring(book.read('xl/sharedStrings.xml'))]
            def value(cell):
                raw = cell.find('{*}v').text
                return strings[int(raw)] if cell.get('t') == 's' else float(raw)
            lines = [[value(c) for c in r.findall('{*}c') if c.find('{*}v') is not None]
                     for r in items.findall('.//{*}row')]
            assert lines[1] == ['日期', '在哪干的什么活', '工费（元）', '师傅已自扣（元）',
                                '门店已付款（元）', '还需支付（元）', '结算状态']
            return lines[2:]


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
        url='/api/billing/period?scope=workers&start=2026-11-12&end=2026-12-02'
        assert w.get(url).status_code==403
        result=o.get(url).json()
        assert not result['complete'] and 'customers' not in result
        previous = result['details'][result['rows'][0]['id']][0]
        assert previous['opening_due'] == 5000 and previous['worked_on'] == '2026-11-11'
        assert previous['actual_work'] == REPORT['result']
        assert w.get(url+'&excel=true').status_code==403
        assert check_excel(o,url,'工费',1,50)[-1] == ['工费合计', 0, 0, 0, 0]
        full=url.replace('11-12','11-11')
        events=o.get(full).json()['details'][result['rows'][0]['id']]
        assert [(e['label'],e['amount']) for e in events]==[('支付工费',5000),('确认工费',6000),('抵扣工费',1000)]
        for suffix in ('', '&person_id='+result['rows'][0]['id']):
            assert check_excel(o,full+suffix,'工费',3,50) == [
                ['师傅 · demo-bill'], ['2026-11-11', REPORT['result'], 60, 10, 50, 0, '已结清'],
                ['demo-bill小计', 60, 10, 50, 0], ['工费合计', 60, 10, 50, 0]]
        partial = ['2026-11-11', REPORT['result'], 60, 10, 0, 50, '部分结算']
        assert check_excel(o,full.replace('12-02','11-30'),'工费',2,60)[1] == partial
        row=result['rows'][0]
        assert (row['opening'],row['confirmed'],row['paid'],row['due'])==(5000,0,5000,0)
        assert o.get(BASE).json()['totals']==dict(paid=5000,deducted=1000,payable=0)
        assert query(o,'2026-11-11')['current']['metrics']['deducted_cents']==1000
        assert query(o,'2026-12-02')['current']['metrics']['paid_cents']==5000
        assert decide(o,done,'reopen',reason='样例冲正').json()['remaining_cents']==5000
        assert check_excel(o,full,'工费',2,60)[1] == partial
        assert query(o,'2026-12-02')['current']['metrics']['paid_cents']==0


def test_manual_work_excel(application):
    with TestClient(application) as owner, TestClient(application) as worker:
        login(owner)
        technician(owner, worker, 'demo-manual')
        work = dict(kind='manual', description=REPORT['result'])
        fee = post(worker, '/reports', request_id=str(uuid4()), work=work, report=REPORT).json()
        approved = decide(owner, fee, 'approve', amount_cents=6000).json()
        url = '/api/billing/period?scope=workers&start=2026-11-01&end=2026-11-30'
        assert check_excel(owner, url, '工费', 1, 60)[1] == [
            REPORT['worked_on'], REPORT['result'], 60, 0, 0, 60, '未结算']
        first = decide(owner, approved, 'paid', amount_cents=1500, occurred_on='2026-11-12', note='样例').json()
        assert decide(owner, first, 'paid', amount_cents=2000, occurred_on='2026-11-13', note='样例').is_success
        assert check_excel(owner, url, '工费', 3, 20)[1] == [
            REPORT['worked_on'], REPORT['result'], 60, 0, 35, 25, '部分结算']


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
    data = o.get('/api/billing/period?scope=customers&start=2026-10-01&end=2026-10-31').json()
    group, = data['orders'][cid]
    assert group['id'] == reserved and len(group['ids']) == 3
    assert group['applied'] == 100000 and group['due'] == 300000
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
    period='/api/billing/period'
    def get(scope):
        return o.get(period,params=dict(scope=scope,start='2026-10-01',end='2026-10-31')).json()
    customers=get('customers')
    assert customers['changed'] and customers['previous']==data['customers']
    events=customers['details'][cid]
    assert len(events)==6 and sum(e['amount'] for e in events if e['label']=='客户收款')==100001
    check_excel(o,period+'?scope=customers&start=2026-10-01&end=2026-10-31','客户',6,2000)
    assert 'alerts' not in customers and not get('workers')['changed']
    payload=dict(close,scope='customers',revision=customers['revision'],operation_id=str(uuid4()))
    assert o.post(period,headers=csrf(o),json=dict(payload,scope='workers')).status_code==422
    assert o.post(period,headers=csrf(o),json=payload).is_success
    assert not get('customers')['changed'] and get('workers')['previous']==data['workers']
    range_url=period+'?scope=customers&start=2026-10-04&end=2026-11-01'
    assert o.get(range_url).json()['rows'][0]['opening']==-1
    assert o.get(range_url.replace('2026-11-01','2026-10-03')).status_code==422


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
        sample = dict(kind='manual', description=REPORT['result'])
        assert post(w,'/reports',request_id=str(uuid4()),work=sample,report=REPORT).status_code==409
        url='/api/billing/collect/'+tid
        cash=entry('collection',10000,method='cash')
        assert send(other,url,**cash).status_code==422
        assert send(w,url,**cash).status_code==200
        assert send(w,url,**cash).status_code==200
        assert other.get(url).json()==[]
        assert o.get(ledger).json()['due']==0
        key=cash['operation_id']
        handover=entry('handover',9000,key)
        assert send(o,ledger,**handover).status_code==200
        assert send(o,ledger,**handover).status_code==200
        statement=o.get(ledger).json()
        assert statement['due']==0 and statement['available']==0
        assert sum(row['amount'] for row in statement['rows']
                   if row['valid'] and row['kind'] in ('receipt','collection'))==10000
        assert sum(row['amount'] for row in statement['rows']
                   if row['valid'] and row['kind']=='handover' and row['source']==key)==9000
        assert next(row for row in statement['rows'] if row['id']==key)['held']==1000
        assert send(o,ledger,**entry('handover',1001,key)).status_code==422
        f=post(w,'/reports',request_id=str(uuid4()),work=WORK,report=REPORT,repeat_reason='样例').json()
        fee=decide(o,f,'approve',amount_cents=6000).json()
        evidence=dict(note='样例',occurred_on='2026-11-11',collection_id=key)
        assert decide(o,fee,'deducted',amount_cents=1001,**evidence).status_code==422
        part=decide(o,fee,'deducted',amount_cents=1000,**evidence)
        assert part.status_code==200,part.text
        assert w.get(url).json()[0]['held']==0
        assert decide(o,part.json(),'reopen',reason='样例重核').is_success
        assert w.get(BASE+'/collections').json()['items'][0]['held']==1000
        assert not other.get(BASE+'/collections').json()['items']
        def claim(text):
            return post(w,'/reports',request_id=str(uuid4()),work=dict(kind='manual',description=text),
                report=REPORT|dict(result=text,worked_on='2026-11-10',pending_deduction=dict(
                    occurred_on='2026-11-11',amount_cents=1000,collection_id=key)))
        a,b=claim('样例一').json(),claim('样例二').json()
        assert claim('样例一').status_code==409
        assert decide(o,a,'approve',amount_cents=6000).status_code==409
        op=str(uuid4())
        for _ in range(2):
            result=decide(o,a,'confirm_deduction',operation_id=op).json()
            assert result['remaining_cents']==5000
        assert decide(o,b,'confirm_deduction').status_code==422
        assert o.get(BASE+'/'+b['id']).json()['state']=='review'
        assert w.get(url).json()[0]['held']==0
        assert o.get(ledger).json()['due']==0
        assert query(o,'2026-11-11')['current']['metrics']['received_cents']==10000

        # A new claim carries only an amount and date. The owner selects an existing receipt.
        assert decide(o,result,'reopen',reason='样例撤回抵扣').is_success
        def unlinked(client, text, amount=1000, day='2026-11-11'):
            return post(client,'/reports',request_id=str(uuid4()),work=dict(kind='manual',description=text),
                report=REPORT|dict(result=text,worked_on='2026-11-10',pending_deduction=dict(
                    occurred_on=day,amount_cents=amount))).json()

        submitted=unlinked(w,'样例老板关联')
        assert decide(w,submitted,'confirm_deduction',collection_id=key).status_code==403
        for invalid in [unlinked(other,'其他师傅'),unlinked(w,'超过可用',1001),
                        unlinked(w,'日期太早',day='2026-11-10')]:
            assert decide(o,invalid,'confirm_deduction',collection_id=key).status_code==422
            assert o.get(BASE+'/'+invalid['id']).json()['state']=='review'
        op=str(uuid4())
        for _ in range(2):
            linked=decide(o,submitted,'confirm_deduction',collection_id=key,operation_id=op).json()
            assert linked['remaining_cents']==5000
            assert linked['settlement']['collection_id']==key
        assert decide(o,submitted,'confirm_deduction',collection_id='offline',operation_id=op).status_code==409
        assert decide(o,b,'confirm_deduction',collection_id=key).status_code==422
        assert w.get(url).json()[0]['held']==0
        assert o.get(ledger).json()['due']==0
        assert query(o,'2026-11-11')['current']['metrics']['received_cents']==10000
        assert decide(o,b,'confirm_deduction',collection_id='offline').json()['settlement']['collection_id'] is None


def test_customer_business_filter(stock):
    from io import BytesIO
    from zipfile import ZipFile
    from tests.integration.test_tickets import send, URL

    owner, params = stock
    cid = params['opening_reservations'][0]['customer_id']
    path = '/api/billing/customers/'+cid
    for kind, address in [('installation','样例甲楼'), ('repair','样例乙楼')]:
        ticket = send(owner, URL, request_id=str(uuid4()), confirmed=True, create_new=True,
                      kind=kind, address=address, problem='样例',
                      link_customer=dict(customer_id=cid, confirmed=True)).json()['id']
        assert send(owner, path, confirmed=True, operation_id=str(uuid4()), day='2026-10-02',
                    kind='service', amount=10000, category='visit', source=ticket, note=address).is_success
    assert send(owner, path, confirmed=True, operation_id=str(uuid4()), day='2026-10-03',
                kind='receipt', amount=15000, method='bank', note='合并收款').is_success
    url = '/api/billing/period?scope=customers&start=2026-10-01&end=2026-10-31'
    assert owner.get(url+'&business=goods').json()['rows'] == []
    assert owner.get(url+'&business=invalid').status_code == 422
    assert owner.get(url.replace('customers','workers')+'&business=goods').status_code == 422
    for kind, paid, title, excluded in [('installation',10000,'安装收费','样例乙楼'), ('repair',5000,'维修收费','样例甲楼')]:
        link = url+'&business='+kind
        data = owner.get(link).json()
        assert not data['complete']
        row, = data['rows']
        assert (row['charged_cents'],row['applied_net'],row['due']) == (10000,paid,10000-paid)
        assert len(data['orders'][cid]) == len(data['details'][cid]) == 1
        for suffix in ('', '&person_id='+cid):
            with ZipFile(BytesIO(owner.get(link+suffix+'&excel=true').content)) as book:
                strings = book.read('xl/sharedStrings.xml').decode()
                assert title in strings and excluded not in strings
                assert '逐单对账' in book.read('xl/workbook.xml').decode()
                assert f'<v>{paid//100}</v>' in book.read('xl/worksheets/sheet3.xml').decode()
    prior = owner.get(url.replace('10-01','10-04')+'&business=repair').json()['rows'][0]
    assert (prior['opening'],prior['applied_net'],prior['due']) == (5000,0,5000)


def test_shared_customer_payment(stock):
    owner, params = stock
    cid = params['opening_reservations'][0]['customer_id']
    def post(url, **data):
        response = owner.post(url, headers=csrf(owner), json=dict(
            confirmed=True, operation_id=str(uuid4()), **data))
        assert response.is_success, response.text
        return response.json()['id']
    orders = [post('/api/sales', customer_id=cid, mode='direct',
                   lines=[dict(name='示例配件', unit='个', qty=1000, price=10000)]) for _ in range(2)]
    path = '/api/billing/customers/'+cid
    day = owner.get(path).json()['rows'][0]['day']
    receipt = post(path, kind='receipt', amount=15000, day=day, method='bank', note='样例合并付款')
    data = owner.get('/api/billing/period', params=dict(scope='customers', start=day, end=day)).json()
    groups = {g['id']: g for g in data['orders'][cid]}
    assert sorted(groups[o]['due'] for o in orders) == [0, 5000]
    assert sorted(link['amount'] for link in groups[receipt]['links']) == [5000, 10000]
    assert groups[receipt]['ids'] == [receipt]
    assert sum(len(g['ids']) for g in groups.values()) == 3
    assert data['rows'][0]['received_cents'] == 15000


def test_previous_order_reopens_after_receipt_reversal(stock):
    owner, params = stock
    cid = params['opening_reservations'][0]['customer_id']
    path = '/api/billing/customers/'+cid
    def write(kind, amount, **extra):
        response = owner.post(path, headers=csrf(owner), json=dict(confirmed=True, kind=kind,
            amount=amount, day=extra.pop('day', '2026-10-30'), operation_id=str(uuid4()), note='样例', **extra))
        assert response.is_success, response.text
        return response.json()['id']
    charge = write('opening', 10000)
    receipt = write('receipt', 8000, method='bank')
    write('reverse', 0, source=receipt, day='2026-11-01')
    data = owner.get('/api/billing/period?scope=customers&start=2026-11-01&end=2026-11-02').json()
    prior = next(g for g in data['orders'][cid] if g['id'] == charge)
    assert (prior['previous_due'], prior['due'], prior['ids']) == (2000, 10000, [])


def test_customer_reversal_across_periods(stock):
    owner, params = stock
    cid = params['opening_reservations'][0]['customer_id']
    path = '/api/billing/customers/'+cid
    def write(kind, day, **values):
        reply = owner.post(path, headers=csrf(owner), json=dict(confirmed=True, kind=kind, day=day,
            operation_id=str(uuid4()), note='=样例记录', **values))
        assert reply.is_success, reply.text
        return reply.json()['id']
    source = write('receipt', '2026-10-30', amount=1299, method='cash')
    write('reverse', '2026-11-01', amount=0, source=source)
    url = '/api/billing/period?scope=customers&start=2026-11-01&end=2026-11-01'
    data = owner.get(url).json()
    row, = data['rows']
    assert (row['opening'], row['received_cents'], row['advance'], row['due']) == (-1299,-1299,0,0)
    group, = data['orders'][cid]
    assert group['voided'] and group['id'] == source
    event, = data['details'][cid]
    assert (event['label'],event['amount'],event['source']) == ('撤销客户收款',-1299,source)
    check_excel(owner,url,'客户',1,-12.99)


def test_personal_statements_and_exports(stock, application):
    from io import BytesIO
    from zipfile import ZipFile
    from tests.integration.test_inventory_opening import add

    owner, params = stock
    customers = [add(owner,'customers',dict(display_name='样例同名',phone='1390000000'+str(i)))['id']
                 for i in range(2)]
    workers = []
    for i,cid in enumerate(customers):
        assert owner.post('/api/billing/customers/'+cid, headers=csrf(owner), json=dict(
            confirmed=True, operation_id=str(uuid4()), day='2026-11-01', amount=2000+i,
            kind='receipt', method='bank', note='客户样例'+str(i))).is_success
        with TestClient(application) as worker:
            workers.append(technician(owner,worker,'sample-fee-'+str(i)))
            assert decide(owner, report(worker),'approve',amount_cents=6000).is_success
            assert worker.get('/api/billing/people?scope=customers').status_code==403
    for scope,ids in [('customers',customers),('workers',workers)]:
        choices=owner.get('/api/billing/people?scope='+scope).json()
        assert {p['id'] for p in choices}==set(ids)
        url=f'/api/billing/period?start=2026-11-01&end=2026-11-30&scope={scope}&person_id='
        for index,uid in enumerate(ids):
            data=owner.get(url+uid).json()
            assert not data['complete'] and 'previous' not in data
            assert [r['id'] for r in data['rows']]==[uid]
            assert list(data['details'])==[uid]
            reply=owner.get(url+uid+'&excel=true')
            assert uid[:8] in reply.headers['content-disposition']
            with ZipFile(BytesIO(reply.content)) as book:
                strings=book.read('xl/sharedStrings.xml').decode()
                assert uid in strings and ids[1-index] not in strings
        assert owner.get(url+str(uuid4())+'&excel=true').status_code==404


def test_notebook_batch_and_later_deduction(application):
    with TestClient(application) as o, TestClient(application) as w:
        login(o)
        technician(o,w,'demo-book')
        f=report(w)
        batch=dict(action='approve',operation_id=str(uuid4()),confirmed=True,items=[
            dict(fee_id=f['id'],version=f['version'],confirmed=True)])
        assert post(w,'/batch',**batch).status_code==403
        other=post(w,'/reports',request_id=str(uuid4()),work=dict(kind='manual',description='样例安装'),
                   report=REPORT|dict(result='样例安装',pending_deduction=dict(
                       occurred_on='2026-11-11',amount_cents=6000))).json()
        invalid=batch['items']+[dict(fee_id=other['id'],version=other['version'],confirmed=True)]
        assert post(o,'/batch',**(batch|dict(items=invalid))).status_code==409
        assert o.get(BASE+'/'+f['id']).json()['state']=='review'
        assert decide(o,other,'confirm_deduction').json()['state']=='deducted'
        for _ in range(2):
            a=post(o,'/batch',**batch).json()['items'][0]
        request=dict(operation_id=str(uuid4()),version=a['version'],confirmed=True,
                     deduction=dict(occurred_on='2026-11-12',amount_cents=2500))
        path='/'+a['id']+'/deduction'
        for _ in range(2):
            pending=post(w,path,**request).json()
        assert o.get(BASE+'?state=review').json()['items'][0]['id']==a['id']
        assert decide(o,pending,'paid',occurred_on='2026-11-12',note='样例').status_code==409
        rejected=decide(o,pending,'reject_deduction',reason='请核对').json()
        pending=post(w,path,**(request|dict(operation_id=str(uuid4()),version=rejected['version']))).json()
        part=decide(o,pending,'confirm_deduction').json()
        assert part['remaining_cents']==3500
        assert decide(o,part,'paid',occurred_on='2026-11-13',note='样例').json()['state']=='mixed'
