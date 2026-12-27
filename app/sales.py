"""One customer order, multiple stock documents, one receivable per delivery."""
from uuid import UUID, uuid4
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import select

from app.auth.router import check_write
from app.auth.service import digest, now
from app.billing import ZONE, require, session, entries, active, balance, Posting, record, save, order_deposits
from app.catalog.models import Customer, Warehouse, ProductModel
from app.inventory.models import SaleOrder, InventoryDocument
from app.operations.models import Operation
from app.operations.schemas import Confirmation
from app.operations.service import prepare_draft, confirm_operation
from app.work_fees.router import manager
from app.work_fees.schemas import Cents, ConfirmedInput, Input, Version

router = APIRouter(prefix='/api/sales')


class Line(Input):
    model_id: UUID | None = None
    warehouse_id: UUID | None = None
    name: str = Field(default='', max_length=100)
    unit: str = Field(default='', max_length=10)
    price: Cents
    # Thousandths allow fractional lengths while inventory remains integral.
    qty: int = Field(strict=True, ge=1, le=100_000_000)


class Checkout(ConfirmedInput):
    received: Cents = 0
    method: Literal['cash','wechat','bank','other'] | None = None
    expected_balance: int | None = Field(default=None, strict=True)
    gift: bool = Field(default=False, strict=True)

    def fingerprint(self):
        # Preserve replay of orders created before checkout fields existed.
        skip = set() if self.received or self.method or self.gift or self.expected_balance is not None else set(Checkout.model_fields)-{'confirmed'}
        if isinstance(self,Delivery) and not self.disposition:
            skip.add('disposition')
        return digest(self.model_dump_json(exclude=skip))


class Order(Checkout):
    operation_id: UUID
    customer_id: UUID
    mode: Literal['reserve', 'direct']
    lines: list[Line] = Field(min_length=1, max_length=100)
    discount: Cents = 0
    note: str = Field(default='', max_length=500)


class Delivery(Checkout):
    operation_id: UUID
    version: Version
    mode: Literal['pickup', 'cancel']
    disposition: Literal['refund','balance'] | None = None
    quantities: list[Cents] = Field(min_length=1, max_length=100)


def describe(order):
    return dict(id=order.id, customer_id=order.customer_id, day=order.created_at.astimezone(ZONE).date(),
                lines=order.lines, mode=order.mode, note=order.note, version=len(order.events)+1,
                events=[{k:v for k,v in e.items() if k!='fingerprint'} for e in order.events])


@router.get('')
def orders(customer_id: UUID | None = None, user=Depends(manager), db=session):
    query = select(SaleOrder, Customer.display_name, Customer.phone, Customer.address).join(Customer)
    if customer_id:
        query = query.where(SaleOrder.customer_id==str(customer_id))
    else:
        query = query.where(SaleOrder.mode=='reserve')
    rows=entries(db, str(customer_id) if customer_id else None)
    billed={r.details['source'] for r in active(rows) if r.kind=='goods'}
    deposits,reserved=order_deposits(rows)
    result=[]
    for order,name,phone,address in db.execute(query.order_by(SaleOrder.created_at.desc())):
        data=describe(order)
        data.update(prepaid=deposits[order.id].amount if order.id in deposits else 0,prepaid_left=reserved.get(order.id,0))
        for event in data['events']:
            event['billed']=event['id'] in billed
        result.append(dict(**data,customer=name,phone=phone,address=address))
    return result


@router.get('/parts')
def parts(user=Depends(manager), db=session):
    latest = {}
    for lines in db.scalars(select(SaleOrder.lines).order_by(SaleOrder.created_at.desc())):
        for line in lines:
            if not line['model_id']:
                latest.setdefault(line['name'], {k:line[k] for k in ('name','unit','price')})
    return list(latest.values())


def stock_document(db, user, order, line, qty, mode, timestamp):
    kind = {'direct':'inventory_outbound','reserve':'reservation_create',
            'pickup':'reservation_pickup','cancel':'reservation_cancel'}[mode]
    params = dict(quantity=qty//1000, occurred=dict(precision='datetime', at=timestamp.isoformat()),
                  basis_note=order.note or '客户要货单')
    linked = mode in ('pickup','cancel')
    if linked:
        params.update(reservation_id=line['reservation'])
    else:
        params.update(customer_id=order.customer_id, model_id=line['model_id'], warehouse_id=line['warehouse_id'])
    d = prepare_draft(db,user,params,kind=kind,order_id=order.id if linked else None)
    require(d['preview'], '请先核对库存和建账时间')
    confirmation = Confirmation(draft_id=d['id'],draft_version=d['version'],parameters=d['parameters'])
    return confirm_operation(db,user,d['operation_id'],confirmation,order_id=order.id)


def settle(db,user,cid,payload,source,day,amount,unit,prepaid_used=0):
    require(amount<=100_000_000,'单次货款不能超过 100 万元。')
    require(amount or payload.gift,'请核对价格，零元交付需要确认赠送。')
    current = balance(entries(db,cid))
    if payload.expected_balance is not None and payload.expected_balance!=current['due']-current['available']:
        raise HTTPException(409,'客户账单已变化，请重新打开并核对。')
    require(payload.received<=max(0,amount-prepaid_used-current['available']),'实收超过抵扣后的本次货款，请核对金额。')
    require(bool(payload.method)==bool(payload.received),'请核对本次实收及收款方式。')
    if amount:
        record(db,user,cid,Posting(confirmed=True,operation_id=uuid4(),kind='goods',source=source,
               source_version=1,day=day,amount=amount,unit=unit,note='交付自动记账 · '+source[:8]),prepaid_used=prepaid_used)
    if payload.received:
        record(db,user,cid,Posting(confirmed=True,operation_id=uuid4(),kind='receipt',
               day=now().astimezone(ZONE).date(),amount=payload.received,method=payload.method,
               note='交付收款 · '+source))


class Single(Checkout):
    confirmation: Confirmation
    unit: Cents


@router.post('/single/{operation_id}',dependencies=[Depends(check_write)])
def single(operation_id:UUID,payload:Single,user=Depends(manager),db=session):
    op=db.get(Operation,str(operation_id),with_for_update=True)
    if not op:
        raise HTTPException(404)
    replay=op.state=='succeeded'
    receipt=confirm_operation(db,user,operation_id,payload.confirmation)
    fingerprint=payload.fingerprint()
    if replay:
        if receipt.get('checkout',{}).get('fingerprint')!=fingerprint:
            raise HTTPException(409,'该操作已提交，请核对原单和客户账单。')
        return receipt
    require(receipt['kind'] in ('reservation_pickup','inventory_outbound'),'仅支持客户提货或出库。')
    customer=receipt['reservation']['customer'] if receipt['reservation'] else receipt.get('customer')
    require(customer,'请选择客户。')
    doc=db.get(InventoryDocument,receipt['business_id'])
    day=doc.occurred_date or doc.occurred_at.astimezone(ZONE).date()
    require(day<=now().astimezone(ZONE).date(),'不能提前登记未来的交付。')
    amount=payload.unit*doc.effective_quantity
    settle(db,user,customer['id'],payload,doc.id,day,amount,payload.unit)
    op.result=dict(receipt,checkout=dict(amount=amount,received=payload.received,fingerprint=fingerprint))
    return op.result


def cancel_prepayment(db,user,order,payload,event,rows,locked,deposits):
    remaining=sum((l['total']*(l['picked']+l['left'])//l['qty'] -
                   l['total']*l['picked']//l['qty']) for l in rows)
    amount=max(0,locked-remaining)
    require(not payload.received,'取消留货不能登记收款。')
    if not amount:
        require(not payload.disposition and not payload.method,'本次没有需要处理的预付款。')
        return
    require(payload.disposition,'请选择退还预付款或转为客户余额。')
    refund=payload.disposition=='refund'
    require(refund==bool(payload.method),'请核对退款方式。')
    original=deposits[order.id]
    details=dict(source=original.id,order_id=order.id,method=payload.method,
                 note=('取消留货退款' if refund else '预付款转余额')+' · '+order.id[:8])
    if refund:
        details['prepaid_refund']=True
    save(db,user,payload,order.customer_id,'refund' if refund else 'release',
         event['day'],amount,details,entry_id=uuid4())
    event.update(disposition=payload.disposition,returned=amount,method=payload.method)


def deliver(db,user,order,payload,quantities,stamp):
    require(len(quantities)==len(order.lines) and any(quantities),'请选择本次办理数量')
    require(not db.scalar(select(SaleOrder.id).where(SaleOrder.events.contains([{'id':str(payload.operation_id)}]))),
            '交付编号已使用，请核对原单。')
    rows = [dict(line) for line in order.lines]
    event = dict(id=str(payload.operation_id), mode=payload.mode, actor=user.id,
                 fingerprint=payload.fingerprint(), day=stamp.astimezone(ZONE).date().isoformat(),
                 items=[], amount=0, parts=0)
    for index,(line,n) in enumerate(zip(rows,quantities)):
        if not n:
            continue
        require(n<=line['left'] and (not line['model_id'] or n%1000==0),'数量超过剩余或库存数量不是整数')
        doc = None
        if line['model_id']:
            doc = stock_document(db,user,order,line,n,payload.mode,stamp)['business_id']
        # Cumulative rounding keeps split pickups identical to one full pickup.
        amount = 0
        if payload.mode!='cancel':
            total = line['total']
            amount = (total*(line['picked']+n)//line['qty'] - total*line['picked']//line['qty'])
            line['picked'] += n
        line['left'] -= n
        event['items'].append(dict(index=index, qty=n, amount=amount, document=doc))
        event['amount'] += amount
        if not line['model_id']:
            event['parts'] += amount
    deposits,reserved=order_deposits(entries(db,order.customer_id))
    locked=reserved.get(order.id,0)
    if payload.mode=='cancel':
        cancel_prepayment(db,user,order,payload,event,rows,locked,deposits)
    else:
        require(not getattr(payload,'disposition',None),'提货时不能退还预付款。')
        event['prepaid_used']=min(locked,event['amount'])
    order.lines = rows
    order.events = [*order.events,event]
    db.flush()
    if payload.mode!='cancel':
        settle(db,user,order.customer_id,payload,event['id'],event['day'],event['amount'],event['amount'],event['prepaid_used'])


@router.post('',dependencies=[Depends(check_write)])
def create(payload: Order,user=Depends(manager),db=session):
    key = str(payload.operation_id)
    fingerprint = payload.fingerprint()
    old = db.get(SaleOrder,key)
    if old:
        if old.actor_id!=user.id or old.fingerprint!=fingerprint:
            raise HTTPException(409,'要货单已变化')
        return describe(old)
    cid = str(payload.customer_id)
    customer = db.get(Customer,cid,with_for_update=True)
    require(customer and not customer.archived,'请选择未归档的客户')
    rows = []
    for item in payload.lines:
        line = item.model_dump(mode='json')
        if item.model_id:
            require(item.warehouse_id and item.qty%1000==0,'请选择库房，库存商品按整台填写')
            model = db.get(ProductModel,line['model_id'])
            warehouse = db.get(Warehouse,line['warehouse_id'])
            require(model and warehouse,'请核对库房和型号')
            line.update(name=model.name,unit='台',warehouse=warehouse.name)
        else:
            require(not item.warehouse_id and item.name and item.unit,'请填写配件名称和单位')
        rows.append(dict(**line, gross=(item.qty*item.price+500)//1000, left=item.qty, picked=0))
    gross = sum(x['gross'] for x in rows)
    require(payload.discount<=gross<=100_000_000,'请核对商品总价和优惠，单笔上限 100 万元')
    require(payload.gift or (gross>payload.discount and all(x['gross'] for x in rows)),'请确认零元商品为赠送。')
    if payload.mode=='reserve':
        require(payload.received<=gross-payload.discount,'预付款不能超过优惠后的货款。')
        require(bool(payload.received)==bool(payload.method),'请核对预付款和收款方式。')
    stamp = now()
    order = SaleOrder(id=key,actor_id=user.id,customer_id=cid,mode=payload.mode,created_at=stamp,
                      note=payload.note,fingerprint=fingerprint,lines=rows,events=[])
    cumulative = 0
    for line in rows:
        end = cumulative + line['gross']
        share = (end*payload.discount//gross - cumulative*payload.discount//gross) if gross else 0
        line['total'] = line['gross'] - share
        cumulative = end
        if payload.mode=='reserve' and line['model_id']:
            receipt=stock_document(db,user,order,line,line['qty'],'reserve',stamp)
            line['reservation']=receipt['reservation']['id']
    db.add(order)
    if payload.mode=='reserve' and payload.received:
        day=stamp.astimezone(ZONE).date()
        save(db,user,payload,cid,'receipt',day,payload.received,
             dict(source=None,method=payload.method,note='留货预付款 · '+key[:8],prepaid_order=key,order_id=key),
             entry_id=uuid4())
    if payload.mode=='direct':
        deliver(db,user,order,payload,[l['qty'] for l in rows],stamp)
    db.flush()
    return describe(order)


@router.post('/{order_id}',dependencies=[Depends(check_write)])
def pickup(order_id:UUID,payload:Delivery,user=Depends(manager),db=session):
    order=db.get(SaleOrder,str(order_id),with_for_update=True)
    require(order and order.mode=='reserve','未找到留货单')
    for event in order.events:
        if event['id']==str(payload.operation_id):
            if event['actor']!=user.id or event['fingerprint']!=payload.fingerprint():
                raise HTTPException(409,'办理内容已变化')
            return describe(order)
    if payload.version!=len(order.events)+1:
        raise HTTPException(409,'留货单已变化，请刷新核实')
    deliver(db,user,order,payload,payload.quantities,now())
    return describe(order)
