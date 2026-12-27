"""Read-only monthly timeline of confirmed business events."""
from calendar import monthrange
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import DateTime, case, cast, column, func, select
from sqlalchemy.dialects.postgresql import JSONB

from app.auth.models import User
from app.auth.router import current_user
from app.auth.service import identity
from app.business_report import ZONE, local_day, report_session
from app.catalog.models import Customer, ProductModel, Warehouse
from app.inventory.models import InventoryAccount, InventoryDocument as Doc, Reservation, SaleOrder
from app.operations.models import Operation
from app.service_records.models import ServiceContact, ServiceRecord, Ticket
from app.work_fees.models import BillingEntry, FeeEvent, WorkerFee, WorkOrder

router = APIRouter()


def items(events):
    return func.jsonb_array_elements(events).table_valued(column('value', JSONB), joins_implicitly=True).c.value


@router.get('/api/activity')
def activity(day: date, recent: bool = False, db=Depends(report_session, scope='function'), user=Depends(current_user)):
    roles = identity(db, user)['roles']
    owner = 'owner' in roles
    if not owner and 'technician' not in roles:
        raise HTTPException(403, 'Business history unavailable')
    if recent:
        # Most stores only need the last few days. Include older records for quiet stores.
        start = day - timedelta(days=min(day.toordinal() - 1, 30))
        rows = timeline(db, user, owner, start, day)
        if len(rows) < 5 and start > date.min:
            rows.extend(timeline(db, user, owner, date.min, start - timedelta(days=1)))
        return rows[:5]
    return timeline(db, user, owner, day.replace(day=1), day.replace(day=monthrange(day.year, day.month)[1]))


def timeline(db, user, owner, first, last):
    rows = []

    def add(group, kind, key, when, actor, summary, amount=None, entry=None):
        instant = when.astimezone(ZONE) if isinstance(when, datetime) else None
        rows.append(dict(group=group, kind=kind, id=key, actor=actor, entry=entry, summary=summary, amount=amount,
                         day=instant.date().isoformat() if instant else str(when),
                         time=instant.strftime('%H:%M:%S') if instant else ''))

    if owner:
        # A multi-line sale has one inventory document per stock line. Show the order
        # event once, including any parts that do not have inventory documents.
        stock_day = func.coalesce(Doc.occurred_date, local_day(Doc.occurred_at))
        sale_times = {}
        stock_rows = {}
        deliveries_by_source = set()
        stock = (select(Doc, User.username, ProductModel.name, Warehouse.name, Customer.display_name,
                        Operation.result['sale_id'].astext)
                 .join_from(Doc, Operation, Operation.id == Doc.operation_id)
                 .join(User, User.id == Doc.actor_id).join(InventoryAccount, InventoryAccount.id == Doc.account_id)
                 .join(ProductModel, ProductModel.id == InventoryAccount.model_id)
                 .join(Warehouse, Warehouse.id == InventoryAccount.warehouse_id)
                 .outerjoin(Reservation, Reservation.id == Doc.reservation_id)
                 .outerjoin(Customer, Customer.id == func.coalesce(Reservation.customer_id, Operation.result['customer']['id'].astext))
                 .where(stock_day.between(first, last)))
        for doc, actor, model, warehouse, customer, sale_id in db.execute(stock):
            if sale_id:
                sale_times[doc.id] = doc.occurred_at
                continue
            qty = f'{doc.old_quantity} → {doc.new_quantity}' if doc.kind == 'correction' else doc.original_quantity
            add('stock', doc.kind, doc.id, doc.occurred_at or doc.occurred_date, actor,
                ' · '.join(filter(None, (customer, warehouse, f'{model} × {qty}'))))
            stock_rows[doc.id] = rows[-1]

        def products(lines):
            return '、'.join(f"{line['name']} × {n / 1000:g}{line['unit']}" for line, n in lines)

        orders = (select(SaleOrder.id, SaleOrder.created_at, SaleOrder.lines, Customer.display_name, User.username)
                  .join_from(SaleOrder, Customer).join(User, User.id == SaleOrder.actor_id)
                  .where(SaleOrder.mode == 'reserve', local_day(SaleOrder.created_at).between(first, last)))
        for key, stamp, lines, name, actor in db.execute(orders):
            add('sale', 'reserve', key, stamp, actor, name + ' · ' + products((l, l['qty']) for l in lines))

        event = items(SaleOrder.events)
        operator = select(User.username).where(User.id == event['actor'].astext).correlate(event.table).scalar_subquery()
        deliveries = (select(SaleOrder.id, SaleOrder.lines, Customer.display_name, event, operator)
                      .join_from(SaleOrder, Customer).where(event['day'].astext.between(first.isoformat(), last.isoformat())))
        for key, lines, name, e, actor in db.execute(deliveries):
            deliveries_by_source.add((key, e['id'], e['day']))
            summary = products((lines[i['index']], i['qty']) for i in e['items'])
            stamp = next((sale_times[i['document']] for i in e['items'] if sale_times.get(i.get('document'))), None)
            add('sale', e['mode'], key, stamp or e['day'], actor, name + ' · ' + summary,
                e['amount'] if e['mode'] != 'cancel' else None)

        bills = (select(BillingEntry, Customer.display_name, User.username)
                 .join_from(BillingEntry, Customer, Customer.id == BillingEntry.customer_id)
                 .join(User, User.id == BillingEntry.actor_id)
                 .where(BillingEntry.day.between(first, last), BillingEntry.kind != 'month'))
        for entry, name, actor in db.execute(bills):
            source = entry.details.get('source') or ''
            if entry.kind == 'goods':
                if (entry.details.get('order_id'), source, entry.day.isoformat()) in deliveries_by_source:
                    continue
                original = stock_rows.get(source)
                if original and original['day'] == entry.day.isoformat():
                    original['amount'] = entry.amount
                    continue
            kind = 'deposit' if entry.kind == 'receipt' and entry.details.get('prepaid_order') else entry.kind
            booked = entry.created_at.astimezone(ZONE)
            add('bill', kind, entry.customer_id, booked if booked.date() == entry.day else entry.day,
                actor, name, entry.amount, entry.id)

    tickets = (select(Ticket.id, Ticket.kind, ServiceContact.name)
               .join_from(Ticket, ServiceRecord, ServiceRecord.id == Ticket.record_id)
               .join(ServiceContact, ServiceContact.id == ServiceRecord.contact_id))
    if owner:
        created = (tickets.add_columns(Ticket.created_at, User.username).join(User, User.id == Ticket.actor_id)
                   .where(local_day(Ticket.created_at).between(first, last)))
        for key, kind, name, stamp, actor in db.execute(created):
            add('ticket', 'new', key, stamp, actor, ('安装' if kind == 'installation' else '维修') + ' · ' + (name or '未填写称呼'))
    else:
        tickets = tickets.where(select(WorkerFee.id).where(WorkerFee.work_id == Ticket.current_work,
                                                          WorkerFee.worker_id == user.id).exists())
    event = items(Ticket.events)
    changed = cast(event['at'].astext, DateTime(timezone=True))
    changes = tickets.add_columns(event).where(local_day(changed).between(first, last))
    if not owner:
        changes = changes.where(event['actor'].astext == user.id, event['action'].astext != 'callback')
        collections = (tickets.join(BillingEntry, BillingEntry.details['source'].astext == Ticket.id)
                       .add_columns(BillingEntry.day, BillingEntry.amount)
                       .where(BillingEntry.actor_id == user.id, BillingEntry.kind == 'collection',
                              BillingEntry.day.between(first, last)))
        for key, _, name, day, amount in db.execute(collections):
            add('ticket', 'collection', key, day, user.username, name, amount)
    for key, kind, name, e in db.execute(changes):
        stamp = datetime.fromisoformat(e['at']).astimezone(ZONE)
        add('ticket', e['action'], key, stamp, e['name'], ('安装' if kind == 'installation' else '维修') + ' · ' + (name or '未填写称呼'))

    # Standalone worker reports start the fee directly, without an initial FeeEvent.
    context = case((WorkOrder.kind == 'manual', WorkerFee.report['result'].astext), else_=WorkOrder.location)
    reports = (select(WorkerFee.id, WorkerFee.worked_on, User.username, context)
               .join_from(WorkerFee, WorkOrder).join(User, User.id == WorkerFee.worker_id)
               .where(WorkerFee.worked_on.between(first, last), WorkOrder.created_by == WorkerFee.worker_id,
                      WorkOrder.backfill_from.is_(None)))
    if not owner:
        reports = reports.where(WorkerFee.worker_id == user.id)
    for key, worked, actor, location in db.execute(reports):
        add('fee', 'report', key, worked, actor, location)
    fees = (select(FeeEvent, User.username, context)
            .join_from(FeeEvent, User, User.id == FeeEvent.actor_id)
            .join(WorkerFee, WorkerFee.id == FeeEvent.fee_id).join(WorkOrder, WorkOrder.id == WorkerFee.work_id)
            .where(local_day(FeeEvent.occurred_at).between(first, last)))
    if not owner:
        fees = fees.where(WorkerFee.worker_id == user.id, FeeEvent.actor_id == user.id)
    for event, actor, location in db.execute(fees):
        add('fee', event.decision['action'], event.fee_id, event.occurred_at, actor, location)
    return sorted(rows, key=lambda r: (r['day'], r['time'], r['id']), reverse=True)
