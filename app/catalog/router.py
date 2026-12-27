import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.auth.router import check_write, current_user, database
from app.auth.service import digest, ensure_permission, identity, lock_accounts
from app.catalog.models import CatalogAudit, Customer, ProductModel, Warehouse
from app.catalog.schemas import CustomerChange, CustomerCreate, CustomerEdit, ModelCreate, ModelUpdate, WarehouseCreate, WarehouseUpdate


router = APIRouter(prefix='/api/catalog')


def serialize(row):
    return {column.name: getattr(row, column.name) for column in row.__table__.columns}


def customer_access(db, user):
    db.refresh(user)
    if not user.enabled or not {'inventory.opening', 'reservation.confirm'}.intersection(identity(db, user)['permissions']):
        raise HTTPException(403, 'Permission denied')


def write_catalog(db, user, kind, cls, payload, target=None):
    lock_accounts(db)
    if cls is Customer:
        customer_access(db, user)
    else:
        ensure_permission(db, user, 'catalog.manage')
    values = payload.model_dump(exclude={'confirmed', 'expected_version'}, exclude_unset=True)
    if cls is Customer and 'note' in values:
        values['note'] = (values['note'] or '').strip() or None
    before = None
    if target:
        row = db.scalar(select(cls).where(cls.id == str(target)).with_for_update())
        if not row:
            raise HTTPException(404, 'Catalog item not found')
        if row.version != payload.expected_version:
            raise HTTPException(409, 'Catalog version changed')
        if not values or any(value is None for value in values.values()):
            raise HTTPException(422, 'Supply non-null catalog changes')
        before = serialize(row)
        for key, value in values.items():
            setattr(row, key, value)
        row.version += 1
    else:
        if cls is Warehouse:
            values['code'] = payload.code
        row = cls(**values)
        db.add(row)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, 'Catalog identifier already exists') from None
    result = serialize(row)
    db.add(CatalogAudit(actor_id=user.id, target_id=row.id, kind=kind,
                        changes={'before': before, 'after': result}))
    return result


@router.get('/warehouses')
def warehouses(user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.read')
    return [serialize(row) for row in db.scalars(select(Warehouse).order_by(Warehouse.code))]


@router.get('/models')
def models(user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.read')
    return [serialize(row) for row in db.scalars(select(ProductModel).order_by(ProductModel.name))]


@router.get('/customer-directory')
def customer_directory(archived: bool = False, user=Depends(current_user), db=Depends(database, scope='function')):
    from app.inventory.models import Reservation
    from app.service_records.models import ServiceContact, ServiceCustomerLink, ServiceRecord, Ticket

    ensure_permission(db, user, 'reservation.confirm')
    ensure_permission(db, user, 'service.read')
    remaining = Reservation.registered_quantity - Reservation.picked_quantity - Reservation.cancelled_quantity
    from app.operations.models import Draft
    outbound = set(db.scalars(select(Draft.parameters['customer_id'].astext).where(
        Draft.kind=='inventory_outbound', Draft.state=='succeeded', Draft.parameters['customer_id'].astext.is_not(None))))
    from app.inventory.models import SaleOrder
    parts, held = set(), set()
    for cid, mode, lines in db.execute(select(SaleOrder.customer_id, SaleOrder.mode, SaleOrder.lines)):
        outbound.add(cid)
        if mode=='reserve':
            held.add(cid)
            if any(not line['model_id'] and line['left'] for line in lines):
                parts.add(cid)
    totals = (select(Reservation.customer_id, func.sum(remaining).label('pending'))
              .group_by(Reservation.customer_id).subquery())
    work_kind = func.coalesce(Ticket.kind, ServiceRecord.fields['work_kind'].astext)
    history = (select(ServiceRecord.contact_id,
                      func.array_agg(work_kind.distinct()).filter(
                          ServiceRecord.voided.is_(False), work_kind.is_not(None)).label('kinds'))
               .outerjoin(Ticket, Ticket.record_id == ServiceRecord.id)
               .group_by(ServiceRecord.contact_id).subquery())
    links, kinds, unlinked = {}, {}, []
    for cid, contact, ticket_kinds in db.execute(select(ServiceCustomerLink.customer_id, ServiceContact, history.c.kinds)
            .select_from(ServiceContact)
            .outerjoin(ServiceCustomerLink, ServiceContact.id == ServiceCustomerLink.contact_id)
            .outerjoin(history, ServiceContact.id == history.c.contact_id)
            .where(ServiceCustomerLink.customer_id.is_not(None) | history.c.contact_id.is_not(None))
            .order_by(ServiceContact.address, ServiceContact.id)):
        if not cid:
            unlinked.append({'id': None, 'contact_id': contact.id, 'display_name': contact.name,
                             'phone': contact.phone, 'address': contact.address, 'contacts': [],
                             'pending': None, 'ticket_kinds': sorted(ticket_kinds or [])})
            continue
        kinds.setdefault(cid, set()).update(ticket_kinds or [])
        links.setdefault(cid, []).append({'id': contact.id, 'address': contact.address, 'name': contact.name, 'phone': contact.phone})
    rows = db.execute(select(Customer, totals.c.pending).where(Customer.archived.is_(archived))
                      .outerjoin(totals, Customer.id == totals.c.customer_id)
                      .order_by(totals.c.pending.desc().nullslast(), Customer.display_name, Customer.id))
    return [{**serialize(row), 'has_reservations': pending is not None or row.id in held, 'pending_parts':row.id in parts,
             'pending': (0 if pending is None and row.id in outbound else pending), 'contacts': links.get(row.id, []),
             'ticket_kinds': sorted(kinds.get(row.id, []))} for row, pending in rows] + ([] if archived else unlinked)


@router.get('/customers')
def customers(user=Depends(current_user), db=Depends(database, scope='function')):
    customer_access(db, user)
    return [serialize(row) for row in db.scalars(select(Customer).where(Customer.archived.is_(False)).order_by(Customer.display_name, Customer.id))]


def customer_revision(customer):
    return digest(json.dumps(serialize(customer), sort_keys=True))


def customer_blocker(db, cid):
    from app.inventory.models import SaleOrder
    if db.scalar(select(SaleOrder.id).where(SaleOrder.customer_id==cid).limit(1)):
        return '已有要货单，需保留客户和交付记录。'
    from app.work_fees.models import BillingEntry
    if db.scalar(select(BillingEntry.id).where(BillingEntry.customer_id==cid).limit(1)):
        return '已有账务记录，需保留客户和账单。'
    from app.inventory.models import Reservation
    from app.operations.models import Draft
    from app.service_records.models import ServiceCustomerLink

    if db.scalar(select(Draft.id).where(Draft.kind=='inventory_outbound', Draft.state=='succeeded',
            Draft.parameters['customer_id'].astext == cid).limit(1)):
        return '已有普通出库记录，不能删除客户。'
    if db.scalar(select(Reservation.id).where(Reservation.customer_id == cid).limit(1)):
        return '已有预留或提货记录，不能删除客户。'
    if db.scalar(select(ServiceCustomerLink.contact_id).where(ServiceCustomerLink.customer_id == cid).limit(1)):
        return '已关联服务地址，请保留有售后历史的客户。未使用的地址可先移除。'
    if db.scalar(select(Draft.id).where(Draft.state.in_(['missing', 'ready']),
            (Draft.parameters['customer_id'].astext == cid) |
            Draft.parameters['opening_reservations'].contains([{'customer_id': cid}])).limit(1)):
        return '有待处理的出库、留货或期初草稿，请先核对草稿。'
    return None


def archive_blockers(db, cid):
    from app.billing import active, balance, entries, outstanding_collection, retained, sources
    from app.inventory.models import Reservation, SaleOrder
    from app.service_records.models import ServiceCustomerLink, ServiceRecord, Ticket

    reasons = []
    if db.scalar(select(Reservation.id).where(Reservation.customer_id == cid,
            Reservation.registered_quantity > Reservation.picked_quantity + Reservation.cancelled_quantity).limit(1)) or any(
            line['left'] for lines in db.scalars(select(SaleOrder.lines).where(
                SaleOrder.customer_id == cid, SaleOrder.mode == 'reserve')) for line in lines):
        reasons.append('有待提货商品，请先提货或取消留货')
    if db.scalar(select(Ticket.id).join(ServiceRecord, ServiceRecord.id == Ticket.record_id)
            .join(ServiceCustomerLink, ServiceCustomerLink.contact_id == ServiceRecord.contact_id)
            .where(ServiceCustomerLink.customer_id == cid, ServiceRecord.voided.is_(False), Ticket.state != 'done').limit(1)):
        reasons.append('有未完成的服务工单')
    rows = entries(db, cid)
    account = balance(rows)
    if account['due']:
        reasons.append('客户还有欠款')
    if account['advance']:
        reasons.append('客户还有余额或预付款')
    valid = active(rows)
    sold = {r.details['source'] for r in valid if r.kind == 'goods'}
    if any(s['kind'] == 'goods' and s['id'] not in sold for s in sources(db, cid)):
        reasons.append('有出库或提货单尚未记货款')
    collections = [r for r in valid if r.kind == 'collection']
    if collections:
        deducted = retained(db)
        if any(outstanding_collection(r, valid, deducted) for r in collections):
            reasons.append('师傅还有未上交的代收款')
    return reasons


def customer_for_change(db, user, cid, revision, *, restoring=False):
    lock_accounts(db)
    ensure_permission(db, user, 'catalog.manage')
    ensure_permission(db, user, 'reservation.confirm')
    row = db.scalar(select(Customer).where(Customer.id == str(cid)).with_for_update())
    if not row:
        raise HTTPException(404, 'Customer not found')
    if row.archived != restoring:
        raise HTTPException(409, '客户状态已变化，请刷新客户资料。')
    if customer_revision(row) != revision:
        raise HTTPException(409, 'Customer changed')
    return row


@router.post('/customers/{customer_id}/archive', dependencies=[Depends(check_write)])
def archive_customer(customer_id: UUID, payload: CustomerChange, user=Depends(current_user),
                     db=Depends(database, scope='function')):
    row = customer_for_change(db, user, customer_id, payload.revision)
    if reasons := archive_blockers(db, row.id):
        raise HTTPException(409, '暂不能归档。' + '。'.join(reasons) + '。')
    return change_archive_status(db, user, row, True)


@router.post('/customers/{customer_id}/restore', dependencies=[Depends(check_write)])
def restore_customer(customer_id: UUID, payload: CustomerChange, user=Depends(current_user),
                     db=Depends(database, scope='function')):
    row = customer_for_change(db, user, customer_id, payload.revision, restoring=True)
    return change_archive_status(db, user, row, False)


def change_archive_status(db, user, row, archived):
    row.archived = archived
    db.add(CatalogAudit(actor_id=user.id, target_id=row.id,
                        kind='customer_archive' if archived else 'customer_restore',
                        changes={'before': not archived, 'after': archived}))
    return serialize(row)


@router.patch('/customers/{customer_id}', dependencies=[Depends(check_write)])
def edit_customer(customer_id: UUID, payload: CustomerEdit, user=Depends(current_user),
                  db=Depends(database, scope='function')):
    row = customer_for_change(db, user, customer_id, payload.revision)
    before = serialize(row)
    row.display_name = payload.display_name
    row.phone = (payload.phone or '').strip() or None
    row.address = (payload.address or '').strip() or None
    if 'note' in payload.model_fields_set:
        row.note = (payload.note or '').strip() or None
    after = serialize(row)
    if before != after:
        db.add(CatalogAudit(actor_id=user.id, target_id=row.id, kind='customer_edit',
                            changes={'before': before, 'after': after}))
    return after


@router.delete('/customers/{customer_id}', dependencies=[Depends(check_write)])
def delete_customer(customer_id: UUID, payload: CustomerChange, user=Depends(current_user),
                    db=Depends(database, scope='function')):
    row = customer_for_change(db, user, customer_id, payload.revision)
    if customer_blocker(db, row.id):
        raise HTTPException(409, 'Customer in use')
    db.add(CatalogAudit(actor_id=user.id, target_id=row.id, kind='customer_delete',
                        changes={'before': serialize(row), 'after': None}))
    db.delete(row)
    db.flush()
    return {'deleted': True}


@router.post('/warehouses', status_code=201, dependencies=[Depends(check_write)])
def add_warehouse(payload: WarehouseCreate, user=Depends(current_user), db=Depends(database, scope='function')):
    return write_catalog(db, user, 'warehouse', Warehouse, payload)


@router.post('/models', status_code=201, dependencies=[Depends(check_write)])
def add_model(payload: ModelCreate, user=Depends(current_user), db=Depends(database, scope='function')):
    return write_catalog(db, user, 'model', ProductModel, payload)


@router.post('/customers', status_code=201, dependencies=[Depends(check_write)])
def add_customer(payload: CustomerCreate, user=Depends(current_user), db=Depends(database, scope='function')):
    return write_catalog(db, user, 'customer', Customer, payload)


@router.patch('/warehouses/{target}', dependencies=[Depends(check_write)])
def edit_warehouse(target: UUID, payload: WarehouseUpdate, user=Depends(current_user), db=Depends(database, scope='function')):
    return write_catalog(db, user, 'warehouse', Warehouse, payload, target)


@router.patch('/models/{target}', dependencies=[Depends(check_write)])
def edit_model(target: UUID, payload: ModelUpdate, user=Depends(current_user), db=Depends(database, scope='function')):
    return write_catalog(db, user, 'model', ProductModel, payload, target)
