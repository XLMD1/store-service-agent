"""Owner ledger. Inventory documents and service tickets remain the source of delivery facts."""
import json
from collections import defaultdict
from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from app.auth.models import User
from app.auth.router import check_write, current_user, database
from app.auth.service import digest, ensure_permission, lock_accounts, now
from app.billing_export import period_workbook
from app.catalog.models import Customer, ProductModel, Warehouse
from app.operations.models import Operation
from app.inventory.models import InventoryAccount, InventoryDocument, Reservation, SaleOrder
from app.service_records.models import ServiceCustomerLink, ServiceRecord, Ticket
from app.work_fees.models import BillingEntry as Entry, WorkerFee, WorkOrder
from app.work_fees.router import manager
from app.work_fees.schemas import ActualDay, Cents, ConfirmedInput, Description
from app.work_fees.service import payments, remaining, ticket_claims

router = APIRouter(prefix='/api/billing')
session = Depends(database, scope='function')
ZONE = ZoneInfo('Asia/Shanghai')
CHARGES = ('goods', 'service', 'opening')
CASH = ('receipt', 'collection')


class Posting(ConfirmedInput):
    operation_id: UUID
    kind: Literal['goods','service','opening','receipt','refund','credit','collection','handover','reverse','quote']
    day: ActualDay
    amount: Cents
    note: Description
    source: UUID | None = None
    source_version: int | None = None
    method: Literal['cash','wechat','bank','other'] | None = None
    unit: Cents | None = None
    discount: Cents = 0
    category: Literal['visit','material','install','repair','warranty'] | None = None


def require(ok, message):
    if not ok:
        raise HTTPException(422, message)


def entries(db, cid=None, end=None):
    query = select(Entry).where(Entry.customer_id.is_not(None))
    if cid:
        query = query.where(Entry.customer_id == cid)
    if end:
        query = query.where(Entry.day <= end)
    return list(db.scalars(query.order_by(Entry.day, Entry.created_at, Entry.id)))


def active(rows):
    voided = {r.details['source'] for r in rows if r.kind == 'reverse'}
    return [r for r in rows if r.kind != 'reverse' and r.id not in voided]


def order_deposits(rows):
    deposits={r.details['prepaid_order']:r for r in rows if r.details.get('prepaid_order')}
    reserved={key:r.amount for key,r in deposits.items()}
    for r in rows:
        if r.details.get('prepaid_used'):
            reserved[r.details['order_id']]-=r.details['prepaid_used']
        elif r.kind=='release' or r.details.get('prepaid_refund'):
            reserved[r.details['order_id']]-=r.amount
    return deposits,reserved


def balance(rows):
    charges, deposits, allocations = {}, {}, []
    valid = active(rows)
    locked,reserved=order_deposits(valid)
    for r in valid:
        if r.kind in CHARGES:
            charges[r.id] = r.amount
        elif r.kind in (*CASH,'release') and not r.details.get('prepaid_order'):
            deposits[r.id] = r.amount
        elif r.kind == 'credit':
            charges[r.details['source']] -= r.amount

    # Apply the reserved money before ordinary FIFO. Released funds enter FIFO once.
    for r in valid:
        if r.kind=='goods' and (applied:=r.details.get('prepaid_used')):
            receipt=locked[r.details['order_id']].id
            used=min(applied,charges[r.id])
            charges[r.id]-=used
            if used:
                allocations.append(dict(charge=r.id,receipt=receipt,amount=used))
            # A later credit returns the difference as unrestricted customer funds.
            if applied>used:
                deposits[r.id]=applied-used
    for r in valid:
        if r.kind=='refund' and not r.details.get('prepaid_refund'):
            deposits[r.details['source']]-=r.amount
    # Rebuild FIFO from effective documents so a reversal never leaves orphan allocations.
    receipts = iter(deposits)
    current = next(receipts, None)
    for key in charges:
        while charges[key] and current:
            used = min(charges[key], deposits[current])
            if used:
                allocations.append(dict(charge=key, receipt=current, amount=used))
                charges[key] -= used
                deposits[current] -= used
            if not deposits[current]:
                current = next(receipts, None)
    return dict(due=sum(charges.values()), advance=sum(deposits.values())+sum(reserved.values()),
                available=sum(deposits.values()), reserved=reserved, allocations=allocations,
                unallocated=deposits, unpaid=charges)


def movements(rows, start, end):
    by_id = {r.id:r for r in rows}
    for r in rows:
        if start <= r.day <= end:
            original = by_id[r.details['source']] if r.kind == 'reverse' else r
            sign = -1 if r.kind == 'reverse' else 1
            yield original.kind, sign*r.amount, r


def totals(rows, start, end):
    sums = defaultdict(int)
    for kind, amount, _ in movements(rows,start,end):
        sums[kind] += amount
    return dict(charged_cents=sums['goods']+sums['service']-sums['credit'],
                received_cents=sums['receipt']+sums['collection'], refunded_cents=sums['refund'])


def customer_metrics(db,start,end):
    rows = entries(db,end=end)
    groups = defaultdict(list)
    for row in rows:
        groups[row.customer_id].append(row)
    balances = [balance(group) for group in groups.values()]
    return dict(**totals(rows,start,end),due_cents=sum(b['due'] for b in balances),
                advance_cents=sum(b['advance'] for b in balances))


def customer_balances(db,end):
    groups = defaultdict(list)
    for row in entries(db,end=end):
        groups[row.customer_id].append(row)
    for cid,name in db.execute(select(Customer.id,Customer.display_name).where(Customer.id.in_(groups.keys()))):
        b = balance(groups[cid])
        yield dict(id=cid,name=name,due_cents=b['due'],advance_cents=b['advance'])


def customer_rows(db,start,end):
    return [dict(customer_id=r.customer_id,day=r.day,kind=kind,amount=amount,reverse=r.kind=='reverse')
            for kind,amount,r in movements(entries(db,end=end),start,end)
            if kind in (*CASH,'goods','service','credit','refund')]


def retained(db):
    result = defaultdict(int)
    for settlement in db.scalars(select(WorkerFee.settlement).where(WorkerFee.settlement['occurred_on'].astext.is_not(None))):
        for p in payments(settlement):
            if p.get('collection_id'):
                result[p['collection_id']] += p['amount_cents']
    return result


def outstanding_collection(row, rows, deducted):
    return row.amount - deducted[row.id] - sum(r.amount for r in rows
        if r.kind=='handover' and r.details['source']==row.id)


def sales_totals(db, start, end):
    goods = [r for r in active(entries(db,end=end)) if r.kind=='goods' and r.day>=start]
    parts = sum(r.details.get('parts',0) for r in goods)
    total = sum(r.amount for r in goods)
    return dict(parts=parts, inventory=total-parts, total=total)


def sources(db, cid):
    reserved = set()
    for order in db.scalars(select(SaleOrder).where(SaleOrder.customer_id==cid).order_by(SaleOrder.created_at.desc())):
        reserved.update(line.get('reservation') for line in order.lines)
        for event in reversed(order.events):
            if not event['amount']:
                continue
            labels=[]
            for item in event['items']:
                line=order.lines[item['index']]
                labels.append(f"{line['name']} × {item['qty']/1000:g}{line['unit']}")
            yield dict(id=event['id'],kind='goods',version=1,quantity=1,day=event['day'],
                       fixed=event['amount'],parts=event['parts'],order_id=order.id,
                       label=event['day']+' · '+'、'.join(labels)+' · '+event['id'][:8])

    for doc, model, warehouse in db.execute(select(InventoryDocument, ProductModel.name, Warehouse.name)
            .join(Operation, Operation.id == InventoryDocument.operation_id)
            .join(InventoryAccount, InventoryDocument.account_id == InventoryAccount.id)
            .join(ProductModel, ProductModel.id == InventoryAccount.model_id)
            .join(Warehouse, Warehouse.id == InventoryAccount.warehouse_id)
            .outerjoin(Reservation, Reservation.id == InventoryDocument.reservation_id)
            .where(((InventoryDocument.kind=='outbound') & (Operation.result['customer']['id'].astext==cid)) |
                   ((InventoryDocument.kind=='pickup') & (Reservation.customer_id==cid)),
                   Operation.result['sale_id'].astext.is_(None), InventoryDocument.effective_quantity > 0).order_by(InventoryDocument.registered_at.desc())):
        day = doc.occurred_date or doc.occurred_at.astimezone(ZONE).date()
        yield dict(id=doc.id, kind='goods', version=doc.version, quantity=doc.effective_quantity, day=day.isoformat(),
                   reservation=doc.reservation_id, label=f"{day} · {warehouse} · {model} × {doc.effective_quantity} · "
                   + ('预留提货' if doc.reservation_id else '普通出库') + ' · '+doc.id[:8])
    for ticket, record in db.execute(select(Ticket, ServiceRecord).join(ServiceRecord, Ticket.record_id==ServiceRecord.id)
            .join(ServiceCustomerLink,ServiceCustomerLink.contact_id==ServiceRecord.contact_id)
            .where(ServiceCustomerLink.customer_id==cid, ServiceRecord.voided.is_(False))):
        yield dict(id=ticket.id,kind='service',label=('安装' if ticket.kind=='installation' else '维修')
                   +' · '+str(record.fields.get('address') or '')+' · '+ticket.id[:8])
    for reservation, model in db.execute(select(Reservation, ProductModel.name)
            .join(InventoryAccount,Reservation.account_id==InventoryAccount.id)
            .join(ProductModel,ProductModel.id==InventoryAccount.model_id).where(Reservation.customer_id==cid)):
        if reservation.id in reserved:
            continue
        yield dict(id=reservation.id,kind='quote',label=model+' · '+reservation.id[:8])


@router.get('/customers/{customer_id}')
def statement(customer_id: UUID, user=Depends(manager), db=session):
    cid = str(customer_id)
    customer = db.get(Customer,cid)
    if not customer:
        raise HTTPException(404)
    rows = entries(db,cid)
    valid = active(rows)
    deducted = retained(db)
    actors = dict(db.execute(select(User.id,User.username)).all())
    sold = {r.details['source'] for r in active(entries(db)) if r.kind=='goods'}
    documents = list(sources(db,cid))
    return dict(name=customer.display_name, archived=customer.archived, **balance(rows),
        sources=[s for s in documents if s['id'] not in sold],
        shipments=[dict(id=s['id'], label=s['label'], order_id=s.get('order_id'), billed=s['id'] in sold)
                   for s in documents if s['kind']=='goods'],
        rows=[dict(id=r.id,actor=actors.get(r.actor_id),kind=r.kind,day=r.day,amount=r.amount,valid=r in valid,
                   held=outstanding_collection(r,valid,deducted) if r.kind=='collection' else None,
                   **{k:v for k,v in r.details.items() if k!='fingerprint'}) for r in rows])


def replay(db,user,payload):
    old = db.get(Entry,str(payload.operation_id))
    if old and (old.actor_id != user.id or old.details['fingerprint'] != digest(payload.model_dump_json())):
        raise HTTPException(409,'Operation changed')
    return old


def save(db,user,payload,cid,kind,day,amount,details,*,entry_id=None):
    row = Entry(id=str(entry_id or payload.operation_id), customer_id=cid, actor_id=user.id,kind=kind,
                day=day, amount=amount,details={**details,'fingerprint':digest(payload.model_dump_json())})
    db.add(row)
    db.flush()
    return {'id':row.id}


@router.post('/customers/{customer_id}',dependencies=[Depends(check_write)])
def post(customer_id: UUID, payload: Posting, user=Depends(manager), db=session):
    return record(db,user,str(customer_id),payload)


def record(db,user,cid,payload,*,prepaid_used=0):
    if old := replay(db,user,payload):
        if old.customer_id!=cid:
            raise HTTPException(409)
        return {'id':old.id}
    customer = db.get(Customer,cid,with_for_update=True)
    if customer and customer.archived:
        raise HTTPException(409, '客户已归档，请先恢复客户。')
    if not customer:
        raise HTTPException(404)
    rows = entries(db,cid)
    valid = active(rows)
    kind, amount = payload.kind,payload.amount
    require((payload.source is not None) == (kind not in ('receipt','opening')),'请核对来源。')
    source = str(payload.source) if payload.source else None
    details = dict(note=payload.note,source=source,method=payload.method)
    require(amount or kind in ('reverse','service'), '金额必须大于零。')
    if kind in ('goods','service','quote','collection'):
        item = next((s for s in sources(db,cid) if s['id']==source and
                     s['kind']==('service' if kind=='collection' else kind)),None)
        require(item, '请核对来源单据和客户。')
        details['label'] = item['label']
        if kind=='goods':
            if 'fixed' in item:
                require(payload.unit==item['fixed'] and not payload.discount,'要货单金额已包含优惠，请核对交付明细。')
                details.update(parts=item['parts'],order_id=item['order_id'])
                if prepaid_used:
                    details['prepaid_used']=prepaid_used
            else:
                doc=db.get(InventoryDocument,source,with_for_update=True)
                require(doc and doc.version==item['version'],'请刷新原单。')
            require(payload.source_version==item['version'],'出库单已变化，请刷新核实。')
            details['source_version']=item['version']
            require(not any(r.kind=='goods' and r.details['source']==source for r in active(entries(db))),
                    '这张出库单已经记过货款。')
            require(item['day'] == payload.day.isoformat(), '请按原单交付日登记。')
            require(payload.unit and amount==item['quantity']*payload.unit-payload.discount,'请核对单价、数量和优惠。')
            details.update(quantity=item['quantity'],unit=payload.unit,discount=payload.discount)
        elif kind=='service':
            require(payload.category and (payload.category=='warranty')==(amount==0),'请核对收费类别和金额。')
            require(not any(r.kind==kind and r.details['source']==source and r.details['category']==payload.category
                            for r in valid),'该工单已有同类费用，请核对原单。')
            details['category']=payload.category
        elif kind=='quote':
            require(not any(r.kind=='quote' and r.details['source']==source for r in valid),'已有报价，请先撤销旧报价。')
        else:
            ensure_permission(db,user,'work_fee.report')
    elif kind in ('credit','refund','handover','reverse'):
        target = next((r for r in valid if r.id==source),None)
        require(target and payload.day>=target.day,'请核对原单和日期。')
        require(not target.details.get('prepaid_order') and not target.details.get('prepaid_refund')
                and not (kind=='reverse' and (target.kind=='release' or target.details.get('prepaid_used'))),
                '该记录涉及留货预付款，请从要货单处理。已提货请用退货或减免。')
        details['label']=target.kind+' · '+target.id[:8]
        deducted = retained(db)
        if kind=='reverse':
            require(not any(r.details['source']==source for r in valid) and not deducted[source],
                    '这笔账还有关联记录，请先核对并撤销相关的退款、上交或抵扣记录。')
            if target.kind=='credit':
                require(not any(r.kind=='refund' and r.details['source']==target.details['source'] for r in valid),
                        '已按这笔减免退款，请先核对退款记录。')
            amount=target.amount
        elif kind=='handover':
            require(target.kind=='collection' and amount<=outstanding_collection(target,valid,deducted),'上交金额超过了师傅还需上交的钱。')
        else:
            if kind=='refund' and target.details.get('prepaid_used'):
                require(amount<=balance(rows)['unallocated'].get(source,0) and
                        amount<=balance([r for r in rows if r.day<=payload.day])['unallocated'].get(source,0),
                        '退款超过本单减免后可退的预付款。')
            else:
                require(target.kind in ((*CASH,'release') if kind=='refund' else CHARGES),'请选择有效原单。')
            require(amount+sum(r.amount for r in valid if r.kind==kind and r.details['source']==source)<=target.amount,
                    '超出原单可处理金额。')
            if kind=='refund':
                require(amount<=balance([r for r in rows if r.day<=payload.day])['available']
                        and amount<=balance(rows)['available'],'退款超过客户余额。请先在原账单上登记“退货或减免金额”。')
    elif kind=='opening':
        require(not any(r.kind=='opening' for r in valid),'该客户已经登记过历史欠款。')
    if kind in (*CASH,'refund'):
        require(payload.method,'请选择收付款方式。')
    return save(db,user,payload,cid,kind,payload.day,amount,details)


@router.get('/collect/{ticket_id}')
def my_collections(ticket_id: UUID, user=Depends(current_user), db=session):
    ensure_permission(db,user,'work_fee.report')
    rows = active(entries(db))
    used = retained(db)
    return [dict(day=r.day,amount=r.amount,held=outstanding_collection(r,rows,used))
            for r in rows if r.kind=='collection' and r.actor_id==user.id and r.details['source']==str(ticket_id)]


@router.post('/collect/{ticket_id}',dependencies=[Depends(check_write)])
def collect(ticket_id: UUID, payload: Posting, user=Depends(current_user), db=session):
    lock_accounts(db)
    ensure_permission(db,user,'work_fee.report')
    require(payload.kind=='collection' and payload.source==ticket_id,'请选择当前工单。')
    cid = db.scalar(select(ServiceCustomerLink.customer_id).select_from(Ticket)
        .join(WorkerFee,WorkerFee.work_id==Ticket.current_work)
        .join(ServiceRecord,ServiceRecord.id==Ticket.record_id)
        .join(ServiceCustomerLink,ServiceCustomerLink.contact_id==ServiceRecord.contact_id)
        .where(Ticket.id==str(ticket_id), WorkerFee.worker_id==user.id, WorkerFee.state!='cancelled'))
    require(cid,'请老板先关联客户并核对派工。')
    return record(db,user,cid,payload)


def fee_collections(db, worker_id, *, include_customer=False):
    rows = active(entries(db))
    used = retained(db)
    receipts = [r for r in rows if r.kind=='collection' and r.actor_id==worker_id]
    names = {}
    if include_customer and receipts:
        names = dict(db.execute(select(Customer.id, Customer.display_name)
                     .where(Customer.id.in_({r.customer_id for r in receipts}))).all())
    return [dict(id=r.id,day=r.day,label=r.details['label'],held=held,
                 **({'customer': names.get(r.customer_id)} if include_customer else {}))
            for r in receipts if (held:=outstanding_collection(r,rows,used))>0]


def validate_collection(db,fee,decision):
    require(decision.collected_cents is None and decision.returned_cents is None,'已关联代收，勿重复填写线下凭据。')
    require(decision.action=='deducted','代收款只能用于抵扣。')
    row = db.get(Entry,str(decision.collection_id))
    require(row and row.actor_id==fee.worker_id and row.kind=='collection' and row.day<=decision.occurred_on,
            '请核对师傅及代收日期。')
    rows = active(entries(db,row.customer_id))
    amount = decision.amount_cents if decision.amount_cents is not None else remaining(fee)
    require(row in rows and amount<=outstanding_collection(row,rows,retained(db)), '可抵扣代收款不足。')


CUSTOMER_KINDS = {'goods':'应收货款', 'service':'售后收费', 'credit':'退货或减免', 'receipt':'客户收款',
                  'collection':'师傅代收', 'refund':'退款', 'opening':'历史欠款', 'quote':'留货报价',
                  'handover':'师傅上交代收款', 'release':'预付款转余额'}
METHODS = {'cash':'现金', 'bank':'转账', 'wechat':'微信', 'other':'其他'}


def customer_orders(rows, start, opening, closing, reservations, tickets, business):
    # Follow document links before grouping. Names, amounts and notes are not identifiers.
    roots = {}
    for r in rows:
        source = r.details.get('source')
        if r.kind not in ('credit', 'refund', 'reverse', 'handover', 'release'):
            roots[r.id] = r.details.get('order_id') or reservations.get(source) or source or r.id

    targets = defaultdict(set)
    for a in closing['allocations']:
        targets[a['receipt']].add(roots[a['charge']])
    for receipt, keys in targets.items():
        if roots[receipt] == receipt and len(keys) == 1 and not closing['unallocated'].get(receipt):
            roots[receipt] = next(iter(keys))

    by_id = {r.id: r for r in rows}
    groups = {}
    for r in rows:
        parent = r
        while parent.id not in roots:
            parent = by_id[parent.details['source']]
        key = roots[r.id] = roots[parent.id]
        group = groups.setdefault(key, dict(id=key, day=r.day.isoformat(), ids=[], title='',
            gross=0, credit=0, due=0, received=0, refunded=0, available=0, links=[], kinds=set()))
        if r.kind in ('goods', 'quote') or r.details.get('prepaid_order'):
            group['business'] = 'goods'
        elif r.kind in ('service', 'collection'):
            group['business'] = tickets.get(key)
        if r.day >= start:
            group['ids'].append(r.id)
        if r.kind in CHARGES or r.kind == 'quote' or not group['title']:
            group['title'] = r.details.get('label') or ('留货预付款' if r.details.get('prepaid_order')
                                                        else CUSTOMER_KINDS[r.kind])
    for r in active(rows):
        group = groups[roots[r.id]]
        group['kinds'].add(r.kind)
        if r.kind in CHARGES:
            group['gross'] += r.amount
            group['due'] += closing['unpaid'][r.id]
        elif r.kind == 'credit':
            group['credit'] += r.amount
        elif r.kind in CASH:
            group['received'] += r.amount
        elif r.kind == 'refund':
            group['refunded'] += r.amount
        group['available'] += closing['unallocated'].get(r.id, 0)

    changed = set()
    for charge, due in opening['unpaid'].items():
        key = roots[charge]
        groups[key]['previous_due'] = groups[key].get('previous_due', 0) + due
        if closing['unpaid'].get(charge) != due:
            changed.add(key)
    for a in closing['allocations']:
        key, origin = roots[a['charge']], roots[a['receipt']]
        if key != origin:
            groups[key]['links'].append(dict(label='抵入', ref=origin, amount=a['amount']))
            groups[origin]['links'].append(dict(label='抵给', ref=key, amount=a['amount']))
            if by_id[a['charge']].day >= start:
                changed.add(origin)
    result = []
    for key, group in groups.items():
        if business and group.get('business') != business:
            continue
        if not group['ids'] and key not in changed and not (business and group['due']):
            continue
        kinds = group.pop('kinds')
        group['reserved'] = closing['reserved'].get(key, 0)
        group['has_charge'] = bool(kinds.intersection(CHARGES))
        group['voided'] = not kinds
        group['quote'] = kinds == {'quote'}
        group['applied'] = group['gross'] - group['credit'] - group['due']
        if business:
            group.setdefault('previous_due', 0)
            group['charged_cents'] = 0
        result.append(group)
    if business:
        selected = {g['id']:g for g in result}
        for kind, amount, entry in movements(rows, start, rows[-1].day):
            group = selected.get(roots[entry.id])
            if group and kind in ('goods', 'service', 'credit'):
                group['charged_cents'] += -amount if kind == 'credit' else amount
        for group in result:
            group['applied_net'] = group['previous_due'] + group['charged_cents'] - group['due']
    return result


def customer_period(db,start,end,details=None,person=None,orders=None,business=None):
    grouped = defaultdict(list)
    for r in entries(db,cid=person,end=end):
        grouped[r.customer_id].append(r)
    reservations, tickets = {}, {}
    if orders is not None:
        if business:
            ids = {r.details['source'] for rows in grouped.values() for r in rows
                   if r.kind in ('service', 'collection')}
            if ids:
                tickets = dict(db.execute(select(Ticket.id, Ticket.kind).where(Ticket.id.in_(ids))).all())
        docs = [r.details['source'] for rows in grouped.values() for r in rows
                if r.kind == 'goods' and not r.details.get('order_id')]
        if docs:
            reservations = dict(db.execute(select(InventoryDocument.id, InventoryDocument.reservation_id)
                .where(InventoryDocument.id.in_(docs), InventoryDocument.reservation_id.is_not(None))).all())
    customers = []
    for cid, name in db.execute(select(Customer.id,Customer.display_name).order_by(Customer.display_name,Customer.id)):
        rows = grouped[cid]
        if not rows:
            continue
        opening = balance([r for r in rows if r.day<start])
        closing = balance(rows)
        if orders is not None:
            groups = customer_orders(rows, start, opening, closing, reservations, tickets, business)
            if business and not groups:
                continue
            orders[cid] = groups
            if business:
                selected = {key for group in groups for key in group['ids']}
        if details is not None:
            for kind, amount, entry in movements(rows, start, end):
                if business and entry.id not in selected:
                    continue
                info = entry.details
                label = CUSTOMER_KINDS[kind]
                if entry.kind == 'reverse':
                    label = '撤销' + label
                elif info.get('prepaid_order'):
                    label = '留货预付款'
                context = info.get('label', '')
                if kind in ('credit', 'refund', 'handover') or entry.kind == 'reverse':
                    context = '关联记录 ' + info['source'][:8]
                if kind == 'quote':
                    context += '（报价不计应收）'
                elif kind in ('handover', 'release'):
                    context += '（不重复计入收付）'
                details[cid].append(dict(id=entry.id, day=entry.day.isoformat(), label=label,
                    amount=amount, context=context, method=METHODS.get(info.get('method'), ''),
                    note=info.get('note') or '', source=info.get('source') or info.get('order_id') or ''))
        if business:
            customers.append(dict(id=cid, name=name, opening=sum(g['previous_due'] for g in groups),
                **{k:sum(g[k] for g in groups) for k in ('charged_cents', 'applied_net', 'due')}))
            continue
        customers.append(dict(id=cid,name=name,opening=opening['due']-opening['advance']
            +sum(v for k,v,_ in movements(rows,start,end) if k=='opening'),
            **totals(rows,start,end),due=closing['due'],advance=closing['advance']))
    return customers


def worker_period(db,start,end,details=None,person=None):
    workers = {}
    for fee,name,work in db.execute(select(WorkerFee,User.username,WorkOrder).join(User,User.id==WorkerFee.worker_id)
                               .join(WorkOrder, WorkOrder.id==WorkerFee.work_id)
                               .where(WorkerFee.confirmed_cents.is_not(None),WorkerFee.worked_on<=end,
                                      WorkerFee.worker_id==person if person else True)
                               .order_by(User.username,WorkerFee.id)):
        w = workers.setdefault(fee.worker_id,dict(id=fee.worker_id,name=name,opening=0,confirmed=0,paid=0,deducted=0))
        w['opening' if fee.worked_on<start else 'confirmed'] += fee.confirmed_cents
        if details is not None:
            context = dict(id=fee.id, context=fee.report['result'] if work.kind=='manual' else work.location+' · '+work.description, method='', source=work.id)
            actual_work = (fee.report or {}).get('result') or ''
            if fee.worked_on < start:
                context.update(worked_on=fee.worked_on.isoformat(), actual_work=actual_work,
                               opening_due=fee.confirmed_cents)
            else:
                details[fee.worker_id].append(dict(**context, day=fee.worked_on.isoformat(),
                    label='确认工费', amount=fee.confirmed_cents, actual_work=actual_work,
                    note='' if work.kind=='manual' else actual_work))
        for part in sorted(payments(fee.settlement), key=lambda p: p['occurred_on']):
            day = date.fromisoformat(part['occurred_on'])
            if day<start:
                w['opening'] -= part['amount_cents']
                if details is not None and fee.worked_on < start:
                    context['opening_due'] -= part['amount_cents']
            elif day<=end:
                w[part['action']] += part['amount_cents']
                if details is not None:
                    details[fee.worker_id].append(dict(**context, day=part['occurred_on'],
                        label='支付工费' if part['action']=='paid' else '抵扣工费',
                        amount=part['amount_cents'], note=part.get('note') or ''))
        w['due']=w['opening']+w['confirmed']-w['paid']-w['deducted']
    return list(workers.values())


def fee_alerts(db,today,person=None):
    claims = ticket_claims(db)
    groups = defaultdict(list)
    for fee,work,name in db.execute(select(WorkerFee,WorkOrder,User.username)
            .join(WorkOrder,WorkOrder.id==WorkerFee.work_id).join(User,User.id==WorkerFee.worker_id)
            .where(WorkerFee.state!='cancelled', WorkerFee.worker_id==person if person else True)):
        if claims.get(fee.id, {}).get('blocked'):
            continue
        day = fee.worked_on or work.scheduled_on
        flags = []
        parts = payments(fee.settlement)
        if fee.state in ('assigned','returned') and day and day <= today-timedelta(days=7):
            flags.append('超过一周未申报或待补充')
        if (fee.worked_on and fee.worked_on>today) or any(p['occurred_on']>today.isoformat() for p in parts):
            flags.append('未来日期')
        if fee.state=='payable' and not remaining(fee):
            flags.append('零元待付')
        if any(p.get('collected_cents') is not None and p.get('returned_cents') is not None
               and p['collected_cents']-p['returned_cents']!=p['amount_cents'] for p in parts):
            flags.append('代收款减去上交金额后，与抵扣金额不符')
        retained_amount = sum(p['amount_cents'] for p in parts if p['action']=='deducted')
        if ((fee.report or {}).get('reported_deduction_cents') or 0)>retained_amount and not any(
                p.get('deduction_review') for p in parts):
            flags.append('申报已扣待核对')
        groups[(fee.worker_id,day,fee.report['result'] if work.kind=='manual' else work.location.strip(),work.kind)].append(
            dict(id=fee.id,worker=name,day=day,flags=flags))
    for key,group in groups.items():
        for item in group:
            if key[1] and len(group)>1:
                item['flags'].append('同日同址疑似重复，核对是否再次上门')
            if item['flags']:
                yield item


def month_range(first):
    require(first.day==1,'请选择月份。')
    last = (first.replace(day=28)+timedelta(days=4)).replace(day=1)-timedelta(days=1)
    return first,last


@router.get('/month')
def month(first: ActualDay, user=Depends(manager), db=session):
    start,end=month_range(first)
    prior = db.scalar(select(Entry).where(Entry.kind=='month',Entry.day==start,
        Entry.details['snapshot']['customers'].astext.is_not(None),
        Entry.details['snapshot']['workers'].astext.is_not(None)).order_by(Entry.created_at.desc()))
    today = now().astimezone(ZONE).date()
    data = dict(customers=customer_period(db,start,min(today,end)), workers=worker_period(db,start,min(today,end)))
    revision = digest(json.dumps(data,sort_keys=True))
    return dict(**data,alerts=list(fee_alerts(db,today)),revision=revision,complete=end<today,previous=prior.details['snapshot'] if prior else None,
                changed=bool(prior and prior.details['revision']!=revision),saved_at=prior.created_at if prior else None)


class Close(ConfirmedInput):
    first: ActualDay
    revision: str
    operation_id: UUID


@router.post('/month', dependencies=[Depends(check_write)])
def close(payload: Close, user=Depends(manager), db=session):
    if old:=replay(db,user,payload):
        return {'id':old.id}
    data=month(payload.first,user,db)
    require(data['complete'] and data['revision']==payload.revision,'仅可确认已结束且未变化的月份。')
    require(not data['previous'] or data['changed'],'本期已核对。')
    return save(db,user,payload,None,'month',payload.first,0,
                dict(revision=data['revision'],snapshot={k:data[k] for k in ('customers','workers')}))


Scope = Literal['customers', 'workers']


@router.get('/people')
def people(scope: Scope, user=Depends(manager), db=session):
    if scope == 'customers':
        query = select(Customer.id, Customer.display_name, Customer.phone).where(
            Customer.id.in_(select(Entry.customer_id))).order_by(Customer.display_name, Customer.id)
        return [dict(id=cid, name=name, phone=phone) for cid, name, phone in db.execute(query)]
    query = select(User.id, User.username).where(User.id.in_(select(WorkerFee.worker_id))).order_by(User.username)
    return [dict(id=uid, name=name) for uid, name in db.execute(query)]


@router.get('/period')
def period(scope: Scope, start: ActualDay, end: ActualDay, user=Depends(manager), db=session,
           excel: bool = False, person_id: UUID | None = None,
           business: Literal['goods', 'installation', 'repair'] | None = None):
    require(not business or scope == 'customers', '业务类型仅适用于客户对账。')
    require(start <= end, '开始日期不能晚于结束日期。')
    today = now().astimezone(ZONE).date()
    person = str(person_id) if person_id else None
    complete = not business and not person and start.day == 1 and month_range(start)[1] == end and end < today
    details = defaultdict(list)
    orders = {} if scope == 'customers' and (business or not excel) else None
    rows = (customer_period(db, start, end, details, person, orders, business) if scope == 'customers'
            else worker_period(db, start, end, details, person))
    for items in details.values():
        items.sort(key=lambda item: item['day'], reverse=True)
    if excel:
        if person and not rows:
            raise HTTPException(404, '该日期范围内没有此人的账单。')
        return period_workbook(scope, start, end, rows, details, person, business, orders)
    result = dict(rows=rows, complete=complete, details=details)
    if orders is not None:
        result['orders'] = orders
    if scope == 'workers':
        result['alerts'] = [a for a in fee_alerts(db, today, person) if a['day'] and start <= a['day'] <= end]
    if complete:
        # Earlier combined snapshots also contain the selected section.
        prior = db.scalar(select(Entry).where(Entry.kind == 'month', Entry.day == start,
            Entry.details['snapshot'][scope].astext.is_not(None)).order_by(Entry.created_at.desc()))
        previous = prior.details['snapshot'][scope] if prior else None
        result.update(previous=previous, changed=bool(prior and previous != rows),
                      saved_at=prior.created_at if prior else None,
                      revision=digest(json.dumps([scope, start.isoformat(), rows], sort_keys=True)))
    return result


class PeriodClose(Close):
    scope: Scope


@router.post('/period', dependencies=[Depends(check_write)])
def close_period(payload: PeriodClose, user=Depends(manager), db=session):
    if old := replay(db, user, payload):
        return {'id': old.id}
    first, last = month_range(payload.first)
    require(last < now().astimezone(ZONE).date(), '仅可确认已结束的月份。')
    data = period(payload.scope, first, last, user, db)
    require(data['revision'] == payload.revision, '账目已变化，请重新查询。')
    require(data['previous'] is None or data['changed'], '本期已核对。')
    return save(db, user, payload, None, 'month', first, 0,
                dict(revision=payload.revision, snapshot={payload.scope: data['rows']}))
