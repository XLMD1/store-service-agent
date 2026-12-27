"""Settlement follows the original inbound document, including later quantity corrections."""
from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy import Date, cast, func, select

from app.auth.models import User
from app.auth.router import check_write, current_user, database
from app.auth.service import ensure_permission, lock_accounts, now
from app.catalog.models import ProductModel, Warehouse
from app.inventory.models import InventoryAccount, InventoryDocument as Doc, SupplierEntry as Entry
from app.inventory.purchase_export import supplier_workbook
from app.operations.models import Operation
from app.operations.schemas import Purchase
from app.work_fees.schemas import ActualDay, ConfirmedInput

router = APIRouter()
ZONE = ZoneInfo('Asia/Shanghai')


class Settlement(ConfirmedInput):
    operation_id: UUID
    version: int
    sequence: int
    note: str = Field(default='', max_length=500)


class Transfer(Settlement):
    kind: Literal['pay', 'refund']
    day: ActualDay
    amount: int = Field(strict=True, gt=0, le=99999999999999)
    method: Literal['cash', 'wechat', 'bank', 'other']


class UpdatePrice(Settlement):
    kind: Literal['price']
    purchase: Purchase


class Cancel(Settlement):
    kind: Literal['cancel']
    source: UUID
    note: str = Field(min_length=1, max_length=500)


def statement(doc, original, entries, before=None):
    purchase = original or {}
    cancelled = {e['source'] for e in entries if e['kind'] == 'cancel'}
    paid = 0
    for e in entries:
        if e['kind'] == 'price':
            purchase = e['purchase']
        elif e['kind'] in ('pay', 'refund') and e['operation_id'] not in cancelled:
            if before and date.fromisoformat(e['day']) >= before:
                continue
            paid += e['amount'] if e['kind'] == 'pay' else -e['amount']
    unit = purchase.get('unit_cents')
    supplier = purchase.get('supplier', '')
    total = None if unit is None else unit * doc.effective_quantity
    delta = (total or 0) - paid
    status = 'missing' if total is None or not supplier else (
        'due' if delta > 0 else 'refund' if delta < 0 else 'settled')
    return dict(id=doc.id, version=doc.version, sequence=len(entries), supplier=supplier,
                quantity=doc.effective_quantity, unit=unit, total=total, paid=paid,
                due=max(delta, 0), credit=max(-delta, 0), status=status)


@router.post('/suppliers/{document_id}', dependencies=[Depends(check_write)])
def post(document_id: UUID, body: Transfer | UpdatePrice | Cancel, user=Depends(current_user),
         db=Depends(database, scope='function')):
    lock_accounts(db)
    ensure_permission(db, user, 'inventory.purchase')
    key = str(body.operation_id)
    data = body.model_dump(mode='json')
    previous = db.get(Entry, key)
    if previous:
        if previous.actor_id != user.id or previous.document_id != str(document_id) or previous.details != data:
            raise HTTPException(409, '本次操作已使用，请刷新后核对。')
        return {'id': key}
    doc = db.scalar(select(Doc).where(Doc.id == str(document_id), Doc.kind == 'inbound').with_for_update())
    if not doc:
        raise HTTPException(404, '未找到已确认的入库单。')
    history = list(db.scalars(select(Entry.details).where(Entry.document_id == doc.id).order_by(Entry.sequence)))
    if body.version != doc.version or body.sequence != len(history):
        raise HTTPException(409, '这笔入库或付款已变化，请刷新后核对。')
    row = statement(doc, db.get(Operation, doc.operation_id).result.get('purchase'), history)
    if body.kind == 'price':
        purchase = body.purchase
        if not purchase.supplier or purchase.unit_cents is None:
            raise HTTPException(422, '请填写供货商和单价。')
        if purchase.unit_cents * doc.effective_quantity > 99999999999999:
            raise HTTPException(422, '货款金额超出范围。')
        if row['supplier'] and purchase.supplier != row['supplier'] and row['paid']:
            raise HTTPException(422, '这笔单据已有付款，不能直接更换供货商。')
    elif body.kind == 'cancel':
        target = next((e for e in history if e['operation_id'] == str(body.source)), None)
        if not target or target['kind'] not in ('pay', 'refund') or any(
                e.get('source') == str(body.source) for e in history):
            raise HTTPException(409, '请选择未撤销的付款或退款记录。')
        if target['kind'] == 'pay' and target['amount'] > row['paid']:
            raise HTTPException(422, '撤销后已付金额会小于零，请先核对退款。')
    else:
        if row['status'] == 'missing':
            raise HTTPException(422, '请先补全供货商和进货单价。')
        if body.amount > row['due' if body.kind == 'pay' else 'credit']:
            raise HTTPException(422, '金额超过这张入库单的待付或待退金额。')
    db.add(Entry(id=key, document_id=doc.id, actor_id=user.id, sequence=len(history)+1,
                 created_at=now(), details=data))
    return {'id': key}


@router.get('/suppliers')
def suppliers(start: date | None = None, end: date | None = None, supplier: str = '',
              exact_supplier: str | None = None,
              status: Literal['all', 'missing', 'due', 'refund', 'settled'] = 'all',
              excel: bool = False, user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.purchase')
    if start and end and start > end:
        raise HTTPException(422, '开始日期不能晚于结束日期。')
    day = func.coalesce(Doc.occurred_date, cast(func.timezone('Asia/Shanghai', Doc.occurred_at), Date))
    query = (select(Doc, day, Warehouse.name, ProductModel.name, Operation.result['purchase'], Entry, User.username)
             .select_from(Doc).join(InventoryAccount, Doc.account_id == InventoryAccount.id)
             .join(Warehouse, InventoryAccount.warehouse_id == Warehouse.id)
             .join(ProductModel, InventoryAccount.model_id == ProductModel.id)
             .join(Operation, Doc.operation_id == Operation.id)
             .outerjoin(Entry, Entry.document_id == Doc.id).outerjoin(User, User.id == Entry.actor_id)
             .where(Doc.kind == 'inbound'))
    if end:
        query = query.where(day <= end)
    documents = {}
    for doc, date_, warehouse, model, original, entry, actor in db.execute(
            query.order_by(day.desc(), Doc.registered_at.desc(), Doc.id, Entry.sequence)):
        info = documents.setdefault(doc.id, (doc, date_, warehouse, model, original, []))
        if entry:
            info[-1].append(dict(**entry.details, actor=actor, at=entry.created_at.astimezone(ZONE).isoformat()))
    cutoff = start - timedelta(days=1) if start and start > date.min else None
    groups = {}
    for doc, date_, warehouse, model, original, entries in documents.values():
        prior = cutoff and date_ <= cutoff
        row = statement(doc, original, entries, start if prior else None)
        name = row['supplier']
        if exact_supplier is not None and name != exact_supplier:
            continue
        if supplier.strip().casefold() not in name.casefold():
            continue
        if (prior and not row['due']) or (not prior and status not in ('all', row['status'])):
            continue
        group = groups.setdefault(name, dict(name=name, opening=0, total=0, paid=0, due=0, credit=0, missing=0, orders=[]))
        if prior:
            group['opening'] += row['due']
            continue
        row.update(day=date_.isoformat(), warehouse=warehouse, model=model, note=doc.basis_note, entries=entries)
        group['orders'].append(row)
        group['missing'] += int(row['status'] == 'missing')
        for field in ('total', 'paid', 'due', 'credit'):
            group[field] += row[field] or 0
    items = sorted((g for g in groups.values() if g['orders'] or status == 'all'),
                   key=lambda g: (-g['due'], -g['credit'], -g['opening'], g['name']))
    if excel:
        if exact_supplier is not None and not items:
            raise HTTPException(404, '当前筛选条件下没有该供货商的账单。')
        return supplier_workbook(items, start, end, exact_supplier, cutoff)
    return {'groups': items, 'cutoff': cutoff}
