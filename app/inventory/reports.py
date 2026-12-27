from collections import defaultdict
from datetime import date, datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import Date, and_, case, cast, func, or_, select, true

from app.auth.router import current_user, database
from app.auth.service import ensure_permission, now
from app.catalog.models import ProductModel, Warehouse
from app.inventory.models import InventoryAccount, InventoryDocument, Ledger, Reservation, SupplierEntry


from app.operations.models import Operation
from app.inventory.purchase_export import purchase_workbook

router = APIRouter()


def validate_targets(db, warehouse_id, model_id):
    if warehouse_id and not db.get(Warehouse, str(warehouse_id)):
        raise HTTPException(404, 'Warehouse not found')
    if model_id and not db.get(ProductModel, str(model_id)):
        raise HTTPException(404, 'Model not found')


def object_query(warehouse_id, model_id):
    query = select(Warehouse, ProductModel, InventoryAccount).select_from(Warehouse).join(ProductModel, true()).outerjoin(
        InventoryAccount, and_(InventoryAccount.warehouse_id == Warehouse.id,
                               InventoryAccount.model_id == ProductModel.id))
    if warehouse_id:
        query = query.where(Warehouse.id == str(warehouse_id))
    if model_id:
        query = query.where(ProductModel.id == str(model_id))
    return query


def objects(warehouse, model):
    return {'warehouse': {'id': warehouse.id, 'name': warehouse.name},
            'model': {'id': model.id, 'name': model.name}}


def document_rows(db, warehouse_id, model_id, kinds, *, period=None):
    # One statement gives original amounts, corrections and coverage the same snapshot.
    include = InventoryDocument.kind.in_(kinds + ['correction'])
    if period is not None:
        # Corrections have their own occurrence timestamps, including after the report period.
        day = func.coalesce(InventoryDocument.occurred_date,
                            cast(func.timezone('Asia/Shanghai', InventoryDocument.occurred_at), Date))
        include = or_(and_(InventoryDocument.kind.in_(kinds), day.between(*period)),
                      InventoryDocument.kind == 'correction')
    query = object_query(warehouse_id, model_id).add_columns(InventoryDocument).outerjoin(
        InventoryDocument, and_(InventoryDocument.account_id == InventoryAccount.id, include))
    return db.execute(query.order_by(Warehouse.name, Warehouse.id, ProductModel.name,
        ProductModel.id, InventoryDocument.registered_at, InventoryDocument.id)).all()


def document_results(rows, kinds):
    corrections = defaultdict(list)
    for warehouse, model, account, row in rows:
        if row and row.kind == 'correction':
            corrections[row.original_document_id].append({'id': row.id,
                'old_quantity': row.old_quantity, 'new_quantity': row.new_quantity,
                'registered_at': row.registered_at.isoformat(), 'basis_note': row.basis_note})
    result = []
    for warehouse, model, account, row in rows:
        if row and row.kind in kinds:
            result.append({'id': row.id, **objects(warehouse, model), 'kind': row.kind,
                'original_quantity': row.original_quantity, 'effective_quantity': row.effective_quantity,
                'version': row.version, 'reservation_id': row.reservation_id,
                'occurred': {'precision': row.occurred_precision,
                    'date': row.occurred_date.isoformat() if row.occurred_date else None,
                    'at': row.occurred_at.isoformat() if row.occurred_at else None},
                'registered_at': row.registered_at.isoformat(), 'basis_note': row.basis_note,
                'corrections': corrections[row.id]})
    return result


@router.get('/documents')
def documents(warehouse_id: UUID | None = None, model_id: UUID | None = None,
              user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.read')
    validate_targets(db, warehouse_id, model_id)
    kinds = ['inbound', 'outbound', 'pickup']
    return document_results(document_rows(db, warehouse_id, model_id, kinds), kinds)


@router.get('/statistics')
def statistics(start: date, end: date, warehouse_id: UUID | None = None, model_id: UUID | None = None,
               group_by: Literal['date', 'warehouse', 'model', 'supplier'] = 'date',
               purchases: bool = False, supplier: str = '', excel: bool = False,
               user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.read')
    purchases = purchases or excel or bool(supplier) or group_by == 'supplier'
    if purchases:
        ensure_permission(db, user, 'inventory.purchase')
    if start > end:
        raise HTTPException(422, 'Start date must not be after end date')
    validate_targets(db, warehouse_id, model_id)
    stamp = now()
    today = stamp.astimezone(ZoneInfo('Asia/Shanghai')).date()
    rows = document_rows(db, warehouse_id, model_id, ['inbound'], period=(start, end))
    coverage = {}
    for warehouse, model, account, row in rows:
        status = 'uninitialized'
        if account:
            opening_day = account.t0.astimezone(ZoneInfo('Asia/Shanghai')).date()
            status = 'before_t0' if end < opening_day else 'future' if start > today else (
                'partial' if start <= opening_day or end > today else 'covered')
        coverage[(warehouse.id, model.id)] = {**objects(warehouse, model),
            'status': 'opened' if account else 'uninitialized',
            't0': account.t0.isoformat() if account else None, 'coverage_status': status}
    selected = document_results(rows, ['inbound'])
    if purchases:
        # Only confirmed receipts carry costs. Corrections change the effective units on the original document.
        ids = [doc.operation_id for _, _, _, doc in rows if doc and doc.kind == 'inbound']
        prices = {}
        for offset in range(0, len(ids), 5000):
            prices.update(db.execute(select(Operation.id, Operation.result['purchase'])
                                     .where(Operation.id.in_(ids[offset:offset + 5000]))).all())
        by_document = {doc.id: prices.get(doc.operation_id) or {} for _, _, _, doc in rows if doc}
        document_ids = list(by_document)
        for offset in range(0, len(document_ids), 5000):
            revisions = select(SupplierEntry.document_id, SupplierEntry.details['purchase']).where(
                SupplierEntry.document_id.in_(document_ids[offset:offset + 5000]),
                SupplierEntry.details['kind'].astext == 'price').order_by(SupplierEntry.sequence)
            by_document.update(db.execute(revisions).all())
        for row in selected:
            purchase = by_document[row['id']]
            unit = purchase.get('unit_cents')
            row.update(supplier=purchase.get('supplier', ''), unit_cents=unit,
                       amount_cents=None if unit is None else unit * row['effective_quantity'])
        selected = [row for row in selected if supplier.strip().casefold() in row['supplier'].casefold()]
    groups = {}
    for row in selected:
        occurred = row['occurred']
        day = date.fromisoformat(occurred['date']) if occurred['date'] else datetime.fromisoformat(
            occurred['at']).astimezone(ZoneInfo('Asia/Shanghai')).date()
        row['day'] = day.isoformat()
        if group_by == 'supplier':
            key = row['supplier']
            label = key or '未登记供货方'
        elif group_by == 'date':
            key = label = row['day']
        else:
            key, label = row[group_by]['id'], row[group_by]['name']
        if key not in groups:
            groups[key] = {'key': key, 'label': label, 'quantity': 0}
        groups[key]['quantity'] += row['effective_quantity']
        if purchases:
            group = groups[key]
            group['amount_cents'] = group.get('amount_cents', 0) + (row['amount_cents'] or 0)
            group['unpriced'] = group.get('unpriced', 0) + int(row['amount_cents'] is None)
    result = {'start': start.isoformat(), 'end': end.isoformat(), 'group_by': group_by,
        'total_quantity': sum(row['effective_quantity'] for row in selected),
        'groups': [groups[key] for key in sorted(groups)], 'documents': selected,
        'coverage': list(coverage.values()), 'queried_at': stamp.isoformat()}
    if purchases:
        result.update(total_cents=sum(g['amount_cents'] for g in groups.values()),
                      unpriced=sum(g['unpriced'] for g in groups.values()))
        selected.sort(key=lambda row: (row['day'], row['registered_at']), reverse=True)
        if excel:
            return purchase_workbook(result)
    return result


@router.get('/reconciliation')
def reconciliation(warehouse_id: UUID | None = None, model_id: UUID | None = None,
                   user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.correct')
    validate_targets(db, warehouse_id, model_id)
    return check_inventory(db, warehouse_id, model_id)


@router.get('/alerts')
def alerts(request: Request, user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.correct')
    summary = getattr(request.app.state, 'stock_alerts', None)
    return summary if summary is not None else alert_summary(db)


def alert_summary(db):
    result = check_inventory(db)
    return {'count': sum(row['consistent'] is False for row in result['items']),
            'queried_at': result['queried_at']}


def check_inventory(db, warehouse_id=None, model_id=None):
    ledger = select(Ledger.account_id, func.sum(Ledger.on_hand_delta).label('on_hand'),
        func.sum(Ledger.reserved_delta).label('reserved')).group_by(Ledger.account_id).subquery()
    reservations = select(Reservation.account_id, func.sum(Reservation.registered_quantity -
        Reservation.picked_quantity - Reservation.cancelled_quantity).label('remaining')).group_by(
            Reservation.account_id).subquery()
    documents = select(InventoryDocument.account_id,
        func.sum(case((InventoryDocument.kind.in_(['opening', 'inbound', 'adjustment']), InventoryDocument.effective_quantity),
            (InventoryDocument.kind.in_(['outbound', 'pickup']), -InventoryDocument.effective_quantity), else_=0)).label('on_hand'),
        func.sum(case((InventoryDocument.kind == 'reserve', InventoryDocument.effective_quantity),
            (InventoryDocument.kind.in_(['cancel', 'pickup']), -InventoryDocument.effective_quantity), else_=0)).label('reserved_delta')
        ).group_by(InventoryDocument.account_id).subquery()
    # Aggregate separately to avoid multiplying ledger rows by reservation rows.
    query = object_query(warehouse_id, model_id).add_columns(
        func.coalesce(ledger.c.on_hand, 0), func.coalesce(ledger.c.reserved, 0),
        func.coalesce(reservations.c.remaining, 0), func.coalesce(documents.c.on_hand, 0),
        func.coalesce(documents.c.reserved_delta, 0)).outerjoin(documents,
        documents.c.account_id == InventoryAccount.id).outerjoin(ledger,
        ledger.c.account_id == InventoryAccount.id).outerjoin(reservations,
        reservations.c.account_id == InventoryAccount.id)
    items = []
    for warehouse, model, account, ledger_h, ledger_r, remaining, document_h, document_r_delta in db.execute(query.order_by(
            Warehouse.name, Warehouse.id, ProductModel.name, ProductModel.id)):
        items.append({**objects(warehouse, model), 'status': 'opened' if account else 'uninitialized',
            'account_id': account.id if account else None,
            'on_hand': account.on_hand if account else None, 'reserved': account.reserved if account else None,
            'ledger_on_hand': ledger_h if account else None, 'ledger_reserved': ledger_r if account else None,
            'reservation_remaining': remaining if account else None,
            'documents_on_hand': document_h if account else None,
            'documents_reserved': account.opening_reserved + document_r_delta if account else None,
            'consistent': (account.on_hand == ledger_h == document_h and
                account.reserved == ledger_r == remaining == account.opening_reserved + document_r_delta) if account else None})
    opened = [row for row in items if row['status'] == 'opened']
    return {'items': items, 'consistent': all(row['consistent'] for row in opened) if opened else None,
            'queried_at': now().isoformat()}
