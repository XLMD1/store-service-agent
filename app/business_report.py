"""Owner-only local reporting. All comparisons use the same database snapshot."""
from datetime import date, datetime, timedelta
from math import ceil
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import Date, cast, func, select, text

from app.auth.models import User
from app.auth.router import current_user, database
from app.auth.service import identity, now
from app.catalog.models import ProductModel, Warehouse
from app.inventory.models import InventoryAccount as Account, InventoryDocument as Document
from app.service_records.completion import completion_date
from app.service_records.models import ServiceRecord, Ticket
from app.billing import customer_balances, customer_rows, customer_metrics
from app.work_fees.models import WorkerFee as Fee, WorkOrder
from app.work_fees.service import payments, remaining

router = APIRouter()
ZONE = ZoneInfo('Asia/Shanghai')
DAY = timedelta(days=1)
Period = Literal['today', 'yesterday', 'last7', 'month', 'last_month', 'custom']


def periods(period, today, start=None, end=None):
    if period == 'custom':
        if not start or not end or not start <= end <= today:
            raise HTTPException(422, 'Invalid report dates')
    elif start or end:
        raise HTTPException(422, 'Dates require a custom period')
    elif period in ('month', 'last_month'):
        last = today.replace(day=1) - DAY
        if period == 'month':
            return (last + DAY, today), (last.replace(day=1), last.replace(day=min(today.day, last.day)))
        prior = last.replace(day=1) - DAY
        return (last.replace(day=1), last), (prior.replace(day=1), prior)
    else:
        end = today - DAY if period == 'yesterday' else today
        start = end - 6 * DAY if period == 'last7' else end
    length = end - start + DAY
    if start - date.min < length:
        raise HTTPException(422, 'Comparison outside calendar range')
    return (start, end), (start - length, start - DAY)


def local_day(column):
    return cast(func.timezone('Asia/Shanghai', column), Date)


def total(column, condition):
    return func.coalesce(func.sum(column).filter(condition), 0)


def inventory(db, start, end, combinations, filters=()):
    opening = local_day(Account.t0)
    opened, covered = db.execute(select(func.count().filter(opening <= end),
                                        func.count().filter(opening < start)).where(*filters)).one()
    if not opened:
        status = 'before_t0' if db.scalar(select(func.count()).select_from(Account).where(*filters)) else 'uninitialized'
        return status, dict.fromkeys(['inbound', 'outbound', 'pickup', 'total_out', 'net'])
    day = func.coalesce(Document.occurred_date, local_day(Document.occurred_at))
    kinds = ('inbound', 'outbound', 'pickup')
    rows = db.execute(select(Document.kind, func.sum(Document.effective_quantity))
                      .join(Account, Document.account_id == Account.id)
                      .where(*filters, Document.kind.in_(kinds), day.between(start, end)).group_by(Document.kind))
    metrics = dict.fromkeys(kinds, 0)
    metrics.update(rows.all())
    metrics['total_out'] = metrics['outbound'] + metrics['pickup']
    metrics['net'] = metrics['inbound'] - metrics['total_out']
    return 'covered' if covered == combinations else 'partial', metrics


def service_dates(start, end):
    archived = local_day(ServiceRecord.archived_at).between(start, end)
    uncertain = ServiceRecord.fields['uncertain_fields'].contains(['repair_date'])
    precise = (ServiceRecord.fields['repair_date_precision'].astext == 'day') & uncertain.is_not(True)
    serviced = ServiceRecord.fields['repair_date'].astext.between(start.isoformat(), end.isoformat())
    return archived, precise & serviced, archived & precise.is_not(True)


def service(db, start, end, filters=()):
    archived, serviced, imprecise = service_dates(start, end)
    return db.execute(select(
        func.count().filter(archived).label('archived'),
        func.count().filter(serviced).label('serviced'),
        func.count().filter(imprecise).label('imprecise_dates'),
    ).where(ServiceRecord.voided.is_(False), *filters)).mappings().one()


def fee_rows(db, start, end, filters=(), outstanding=False):
    worked = Fee.worked_on.between(start, end) & Fee.state.not_in(['assigned', 'cancelled', 'returned'])
    include = worked | Fee.settlement['occurred_on'].astext.is_not(None)
    if outstanding:
        include |= Fee.state == 'payable'
    query = (select(Fee, WorkOrder.kind, User.username, worked).join(WorkOrder, Fee.work_id == WorkOrder.id)
             .join(User, Fee.worker_id == User.id).where(include, *filters).order_by(Fee.worked_on.desc(), Fee.id))
    for fee, kind, username, in_period in db.execute(query):
        parts = [{'day': p['occurred_on'], 'action': p['action'], 'amount': p['amount_cents']}
                 for p in payments(fee.settlement) if start.isoformat() <= p['occurred_on'] <= end.isoformat()]
        if in_period or parts or (outstanding and fee.state == 'payable'):
            yield dict(id=fee.id, work_id=fee.work_id, worker_id=fee.worker_id, username=username,
                       worked_on=fee.worked_on, state=fee.state, kind=kind, worked=bool(in_period),
                       confirmed_cents=fee.confirmed_cents, remaining_cents=remaining(fee),
                       settled=bool(parts), settled_on=parts[-1]['day'] if parts else None, payments=parts)


def fees(db, start, end, filters=()):
    rows = list(fee_rows(db, start, end, filters))
    worked = [r for r in rows if r['worked']]
    jobs = {r['work_id']: r['kind'] for r in worked}
    return dict(jobs=len(jobs), installation=list(jobs.values()).count('installation'),
                repair=list(jobs.values()).count('repair'), review_count=sum(r['state']=='review' for r in worked),
                confirmed_cents=sum(r['confirmed_cents'] or 0 for r in worked),
                payable_cents=sum(r['remaining_cents'] for r in worked),
                **{action+'_cents': sum(p['amount'] for r in rows for p in r['payments'] if p['action']==action)
                   for action in ('paid','deducted')})


def outstanding_amount(db, filters=()):
    return sum(remaining(f) for f in db.scalars(select(Fee).where(Fee.state == 'payable', *filters)))


def snapshot(db):
    on_hand, reserved = db.execute(select(func.sum(Account.on_hand), func.sum(Account.reserved))).one()
    return {'inventory': None if on_hand is None else {
                'on_hand': on_hand, 'reserved': reserved, 'available': on_hand - reserved},
            'payable_cents': outstanding_amount(db)}


def stock_breakdown(db, start, end):
    # Keep contact details, free text and settlement evidence out of the report.
    day = func.coalesce(Document.occurred_date, local_day(Document.occurred_at))
    accounts = select(Warehouse.name.label('warehouse'), ProductModel.name.label('model'),
                      Account.model_id).select_from(Account).join(Warehouse).join(ProductModel)
    stock = db.execute(accounts.join(Document, Document.account_id == Account.id).add_columns(
        Document.id, day.label('day'), Document.kind, Document.effective_quantity.label('quantity')
    ).where(Document.kind.in_(['inbound', 'outbound', 'pickup']), day.between(start, end))
        .order_by(day.desc(), Document.id)).mappings().all()
    days = (end - start).days + 1
    step = ceil(days / 31)
    trend = [{'start': start + i * DAY, 'end': start + min(days - 1, i + step - 1) * DAY,
              'inbound': 0, 'total_out': 0} for i in range(0, days, step)]
    for row in stock:
        incoming = row.kind == 'inbound'
        trend[(row.day - start).days // step]['inbound' if incoming else 'total_out'] += row.quantity
    return accounts, stock, trend


def breakdown(db, start, end):
    accounts, stock, trend = stock_breakdown(db, start, end)
    balances = db.execute(accounts.add_columns(
        Account.on_hand, Account.reserved, (Account.on_hand - Account.reserved).label('available')
    ).order_by(Warehouse.name, ProductModel.name)).mappings().all()
    archived, serviced, imprecise = service_dates(start, end)
    records = db.execute(select(
        ServiceRecord.id, ServiceRecord.contact_id, ServiceRecord.fields['model'].astext.label('model'),
        local_day(ServiceRecord.archived_at).label('day'), ServiceRecord.fields['repair_date'].astext.label('repair_date'),
        archived.label('archived'), serviced.label('serviced'), imprecise.label('imprecise_dates')
    ).where(ServiceRecord.voided.is_(False), archived | serviced).order_by(ServiceRecord.archived_at.desc())
    ).mappings().all()
    rows = list(fee_rows(db, start, end, outstanding=True))
    workers = {}
    for row in rows:
        if row['worked']:
            worker = workers.setdefault(row['worker_id'], {'id': row['worker_id'], 'name': row['username'],
                                                           'jobs': 0, 'confirmed_cents': 0})
            worker['jobs'] += 1
            worker['confirmed_cents'] += row['confirmed_cents'] or 0

    models = {}
    for row in stock:
        if row.kind != 'inbound' and row.quantity:
            model = models.setdefault(row.model_id, {'id': row.model_id, 'name': row.model, 'quantity': 0})
            model['quantity'] += row.quantity
    tickets = {'received': 0, 'dispatches': 0, 'completed': 0}
    for created, events in db.execute(select(Ticket.created_at, Ticket.events).join(
            ServiceRecord, ServiceRecord.id == Ticket.record_id).where(ServiceRecord.voided.is_(False))):
        tickets['received'] += start <= created.astimezone(ZONE).date() <= end
        completed_on, _ = completion_date(events)
        if completed_on and start <= completed_on <= end:
            tickets['completed'] += 1
        for event in events:
            if event['action']=='scheduled' and start <= datetime.fromisoformat(event['at']).astimezone(ZONE).date() <= end:
                tickets['dispatches'] += 1
    return {'tickets': tickets, 'stock': stock, 'records': records, 'balances': balances, 'trend': trend,
            'customer_balances':list(customer_balances(db,end)),
            'bills': customer_rows(db,start,end),
            'fees': [row for row in rows if row['worked'] or row['settled']],
            'outstanding': [row for row in rows if row['state'] == 'payable'],
            'workers': sorted(workers.values(), key=lambda r: (-r['jobs'], r['name'])),
            'models': sorted(models.values(), key=lambda r: (-r['quantity'], r['name']))}


def report_session(db=Depends(database, scope='function')):
    db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'))
    return db


@router.get('/api/reports/business')
def business_report(period: Period = 'today', start: date | None = None, end: date | None = None,
                    details: bool = False, trend_only: bool = False,
                    db=Depends(report_session, scope='function'), user=Depends(current_user)):
    if 'owner' not in identity(db, user)['roles']:
        raise HTTPException(403, 'Owner required')
    stamp = now().astimezone(ZONE)
    today = stamp.date()
    current, previous = periods(period, today, start, end)
    combinations = (db.scalar(select(func.count()).select_from(Warehouse)) *
                    db.scalar(select(func.count()).select_from(ProductModel)))
    if trend_only:
        first, last = current
        coverage, stock = inventory(db, first, last, combinations)
        _, documents, trend = stock_breakdown(db, first, last)
        return {'current': {'start': first, 'end': last, 'days': (last - first).days + 1,
                            'coverage': coverage, 'metrics': stock},
                'details': {'stock': documents, 'trend': trend}}
    result = {'queried_at': stamp, 'snapshot': snapshot(db), 'changes': {}}
    for key, (first, last) in [('current', current), ('previous', previous)]:
        coverage, stock = inventory(db, first, last, combinations)
        result[key] = {'start': first, 'end': last, 'days': (last - first).days + 1,
                       'unfinished': last == today, 'coverage': coverage,
                       'metrics': {**stock, **service(db, first, last), **fees(db, first, last), **customer_metrics(db,first,last)}}
    for name, value in result['current']['metrics'].items():
        base = result['previous']['metrics'][name]
        if name in stock and any(result[key]['coverage'] != 'covered' for key in ('current', 'previous')):
            result['changes'][name] = None
        else:
            delta = value - base
            result['changes'][name] = {'delta': delta, 'percent': round(delta * 100 / base, 2) if base > 0 else None}
    if details:
        from app.billing import sales_totals
        result['sales'] = sales_totals(db,*current)
        result['details'] = breakdown(db, *current)
    return result
