from datetime import date
from uuid import UUID
from zoneinfo import ZoneInfo
from typing import Literal
from uuid import uuid5
from pydantic import Field

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select

from app.auth.models import User, UserRole
from app.auth.router import check_write, current_user, database
from app.auth.service import digest, ensure_permission, identity, lock_accounts, now
from app.service_records.models import Ticket
from app.work_fees.models import FeeEvent, WorkerFee, WorkOrder
from app.work_fees.schemas import NotebookWork, ReportFields, ConfirmedInput, Deduction, RequestDeduction, Settle, Version
from app.work_fees.service import payments, remaining, ticket_claims
from app.work_fees.schemas import (Approve, Backfill, FeeDecision, FeeState, JobCreate, ReportUpdate, WorkerAdd,
                                   WorkReport)
from app.work_fees.service import (append_event, apply_decision, event_summary, fee_state, fee_summary, find_workers,
                                   previous_result, report_fee, start_work, work_summary)


router = APIRouter(prefix='/api/work-fees')
PAGE_SIZE = 50
NEEDS_REVIEW = (WorkerFee.state == 'review') | (
    (WorkerFee.state == 'payable') & WorkerFee.report['pending_deduction'].astext.is_not(None))
FEE_ROWS = (select(WorkerFee, WorkOrder, User.username).select_from(WorkerFee)
            .join(WorkOrder, WorkerFee.work_id == WorkOrder.id).join(User, WorkerFee.worker_id == User.id))


def manager(user=Depends(current_user), db=Depends(database, scope='function')):
    lock_accounts(db)
    ensure_permission(db, user, 'work_fee.manage')
    return user


def worker(user=Depends(current_user), db=Depends(database, scope='function')):
    lock_accounts(db)
    ensure_permission(db, user, 'work_fee.report')
    return user


def read_scope(db, user):
    db.refresh(user)
    permissions = identity(db, user)['permissions']
    if user.enabled:
        if 'work_fee.manage' in permissions:
            return None
        if 'work_fee.report' in permissions:
            return user.id
    raise HTTPException(403, 'Work fee access is required')


def find_fee(db, fee_id, *, worker_id=None, write=False):
    query = FEE_ROWS.where(WorkerFee.id == str(fee_id))
    if worker_id:
        query = query.where(WorkerFee.worker_id == worker_id)
    row = db.execute(query.with_for_update(of=WorkerFee) if write else query).first()
    if row is None:
        raise HTTPException(404, 'Work fee not found')
    return row


@router.get('/workers')
def workers(history: bool = False, user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'work_fee.manage')
    rows = db.execute(select(User.id, User.username).join(UserRole)
                      .where(UserRole.role == 'technician', True if history else User.enabled.is_(True)).order_by(User.username))
    return {'items': [{'id': worker_id, 'name': name} for worker_id, name in rows]}


@router.get('/overview')
def overview(user=Depends(current_user), db=Depends(database, scope='function')):
    lock_accounts(db)
    scope = read_scope(db, user)
    today = now().astimezone(ZoneInfo('Asia/Shanghai')).date()
    conditions = [WorkerFee.worker_id == scope] if scope else []
    result = {'today': today, 'review': db.scalar(select(func.count()).select_from(WorkerFee)
              .where(*conditions, NEEDS_REVIEW))}
    if scope:
        claims = ticket_claims(db, worker_id=scope)
        blocked = [fid for fid, claim in claims.items() if claim['blocked']]
        result['assigned'] = db.scalar(select(func.count()).select_from(WorkerFee).where(WorkerFee.id.not_in(blocked))
                                       .where(*conditions, WorkerFee.state.in_(['assigned', 'returned'])))
        result['payable'] = sum(remaining(f) for f in db.scalars(select(WorkerFee)
            .where(*conditions, WorkerFee.state == 'payable')))
        rows = db.execute(FEE_ROWS.where(*conditions, WorkOrder.scheduled_on == today)
                          .order_by(WorkerFee.state != 'assigned', WorkerFee.id))
        tickets = dict(db.execute(select(Ticket.current_work, Ticket.id).join(
            WorkerFee, WorkerFee.work_id == Ticket.current_work).where(WorkerFee.worker_id == scope)).all())
        result['jobs'] = [fee_summary(*row) | {'claim':claims.get(row[0].id)} |
                          ({'ticket_id': tickets[row[1].id]} if row[1].id in tickets else {})
                          for row in rows]
    return result


@router.get('')
def list_fees(worker_id: UUID | None = None, from_on: date | None = None, to_on: date | None = None,
              basis: Literal['work', 'settled'] = 'work',
              state: FeeState | None = None, offset: int = Query(0, ge=0), user=Depends(current_user),
              db=Depends(database, scope='function')):
    lock_accounts(db)
    scope = read_scope(db, user)
    selected = str(worker_id) if worker_id else scope
    if scope and scope != selected:
        raise HTTPException(403, 'Only your own fees are visible')
    if from_on and to_on and from_on > to_on:
        raise HTTPException(422, 'Work date range is reversed')
    claims = ticket_claims(db, worker_id=selected)
    conditions = [WorkerFee.id.not_in([fid for fid, claim in claims.items() if claim['blocked']])]
    if selected:
        conditions.append(WorkerFee.worker_id == selected)
    if state == 'review':
        conditions.append(NEEDS_REVIEW)
    elif state:
        conditions.append(WorkerFee.state.in_(['assigned','returned']) if state=='assigned' else WorkerFee.state == state)
    day = func.coalesce(WorkerFee.worked_on, WorkOrder.scheduled_on)
    if basis == 'work':
        if from_on:
            conditions.append(day >= from_on)
        if to_on:
            conditions.append(day <= to_on)
    else:
        conditions.append(WorkerFee.settlement['occurred_on'].astext.is_not(None))
    totals = dict.fromkeys(('payable', 'deducted', 'paid'), 0)
    summary = dict(claimed=0, confirmed=0, count=0) if basis == 'work' else None
    items, count = [], 0
    pending_total = 0
    for fee, work, name in db.execute(FEE_ROWS.where(*conditions).order_by(day.desc().nulls_last(), WorkerFee.id)):
        parts = payments(fee.settlement)
        if basis == 'settled':
            parts = [p for p in parts if (not from_on or p['occurred_on'] >= from_on.isoformat())
                     and (not to_on or p['occurred_on'] <= to_on.isoformat())]
            if not parts:
                continue
        elif fee.state == 'payable':
            totals['payable'] += remaining(fee)
        for part in parts:
            totals[part['action']] += part['amount_cents']
        if summary is not None and fee.state != 'cancelled' and fee.claimed_cents is not None:
            if fee.state in ('review', 'payable'):
                pending_total += fee.report.get('pending_deduction', {}).get('amount_cents', 0)
            summary['count'] += 1
            summary['claimed'] += fee.claimed_cents
            summary['confirmed'] += fee.confirmed_cents or 0
        if offset <= count < offset + PAGE_SIZE:
            items.append({**fee_summary(fee, work, name), 'matched_payments': parts})
        count += 1
    return {'items': items, 'totals': totals, 'claim_summary': summary, 'pending_deductions': pending_total, 'next_offset': offset + PAGE_SIZE if count > offset + PAGE_SIZE else None}


class BatchItem(ConfirmedInput):
    fee_id: UUID
    version: Version


class BatchFields(ConfirmedInput):
    operation_id: UUID
    items: list[BatchItem] = Field(min_length=1, max_length=50)


class BatchApprove(BatchFields):
    action: Literal['approve']


class BatchPay(BatchFields):
    payment: Settle


@router.post('/batch', dependencies=[Depends(check_write)])
def batch_pay(payload: BatchPay | BatchApprove, user=Depends(manager), db=Depends(database, scope='function')):
    from app.billing import replay, save
    if old := replay(db,user,payload):
        return old.details['result']
    payment = getattr(payload, 'payment', None)
    if payment and (payment.action != 'paid' or payment.amount_cents is not None
                    or payment.collection_id or payment.deduction_review):
        raise HTTPException(422, 'Only full remaining payments are supported')
    if len({item.fee_id for item in payload.items}) != len(payload.items):
        raise HTTPException(422, 'Repeated fee')
    results = []
    for item in payload.items:
        action = payment
        if not payment:
            fee, _, _ = find_fee(db, item.fee_id, write=True)
            if fee.state != 'review' or not fee.claimed_cents or fee.report.get('reported_deduction_cents') or fee.report.get('pending_deduction'):
                raise HTTPException(409, '涉及扣款或金额为零的工费请逐笔核对。')
            action = Approve(action='approve', amount_cents=fee.claimed_cents)
        decision = FeeDecision(operation_id=uuid5(payload.operation_id, str(item.fee_id)),
                               confirmed=True, version=item.version, decision=action)
        results.append(decide(item.fee_id, decision, user, db))
    if len({r['worker_id'] for r in results}) != 1:
        raise HTTPException(422, 'Select one technician')
    from fastapi.encoders import jsonable_encoder
    result = jsonable_encoder({'items':results})
    save(db,user,payload,None,'batch',payment.occurred_on if payment else now().astimezone(ZoneInfo('Asia/Shanghai')).date(),0,dict(result=result))
    return result


@router.post('/jobs', status_code=201, dependencies=[Depends(check_write)])
def create_job(payload: JobCreate, user=Depends(manager), db=Depends(database, scope='function')):
    ids = [str(worker_id) for worker_id in payload.worker_ids]
    work, created = start_work(db, user, payload)
    if created:
        find_workers(db, ids)
        db.add_all(WorkerFee(work_id=work.id, worker_id=worker_id, state='assigned') for worker_id in ids)
        db.flush()
    rows = db.execute(FEE_ROWS.where(WorkerFee.work_id == work.id).order_by(WorkerFee.worker_id))
    return {'work': work_summary(work), 'fees': [fee_summary(*row) for row in rows]}


@router.post('/jobs/{work_id}/workers', dependencies=[Depends(check_write)])
def add_worker(work_id: UUID, payload: WorkerAdd, user=Depends(manager), db=Depends(database, scope='function')):
    work = db.get(WorkOrder, str(work_id))
    if work is None:
        raise HTTPException(404, 'Work order not found')
    worker_id = str(payload.worker_id)
    existing = db.execute(FEE_ROWS.where(WorkerFee.work_id == work.id, WorkerFee.worker_id == worker_id)).first()
    if existing:
        return fee_summary(*existing)
    if work.kind == 'manual':
        raise HTTPException(409, '个人记工不能添加其他师傅。')
    if work.backfill_from:
        raise HTTPException(409, 'Historical work must use a verified backfill')
    name = find_workers(db, [worker_id])[worker_id]
    fee = WorkerFee(work_id=work.id, worker_id=worker_id, state='assigned')
    db.add(fee)
    db.flush()
    return fee_summary(fee, work, name)


def check_notebook(db, worker_id, report, exclude=None):
    same_day = select(WorkerFee.id).join(WorkOrder).where(
        WorkerFee.worker_id == worker_id, WorkerFee.state != 'cancelled',
        func.coalesce(WorkerFee.worked_on, WorkOrder.scheduled_on) == report.worked_on,
        WorkerFee.id != exclude,
    )
    if db.scalar(same_day.where((WorkerFee.report['result'].astext == report.result) |
                                (WorkOrder.description == report.result)).limit(1)):
        raise HTTPException(409, '当天已有相同工作。请查看原单，确为另一笔请填写重复补报说明。')
    if db.scalar(same_day.where(WorkOrder.service_record_id.is_not(None)).limit(1)):
        raise HTTPException(409, '当天已有工单，请从原单申报。确为另一份工作，请填写重复补报说明。')


@router.post('/reports', status_code=201, dependencies=[Depends(check_write)])
def create_report(payload: WorkReport, user=Depends(worker), db=Depends(database, scope='function')):
    work, created = start_work(db, user, payload)
    if not created:
        fee = db.scalar(select(WorkerFee).where(WorkerFee.work_id == work.id, WorkerFee.worker_id == user.id))
        return fee_summary(fee, work, user.username)
    if work.service_record_id and db.scalar(select(Ticket.id).where(Ticket.record_id == work.service_record_id)):
        raise HTTPException(409, '已有服务工单，请从本单工费申报。')
    if work.kind == 'manual' and work.description != payload.report.result:
        raise HTTPException(422, '请核对工作内容。')
    if work.kind == 'manual' and not payload.repeat_reason:
        check_notebook(db, user.id, payload.report)
    if work.kind != 'manual' and not payload.repeat_reason and db.scalar(select(WorkerFee.id).join(WorkOrder)
            .where(WorkerFee.worker_id == user.id, WorkOrder.id != work.id,
                   WorkOrder.location == work.location, WorkOrder.kind == work.kind,
                   WorkerFee.state != 'cancelled',
                   func.coalesce(WorkerFee.worked_on, WorkOrder.scheduled_on) == payload.report.worked_on).limit(1)):
        raise HTTPException(409, '同日已有相同工作，请查看原单。确为另一次上门请填写重复补报说明。')
    fee = WorkerFee(work_id=work.id, worker_id=user.id)
    report_fee(fee, payload.report)
    check_request(db, fee)
    if payload.repeat_reason:
        fee.report['repeat_reason'] = payload.repeat_reason
    db.add(fee)
    db.flush()
    return fee_summary(fee, work, user.username)


class ProxyReport(ConfirmedInput):
    operation_id: UUID
    worker_id: UUID
    fee_id: UUID | None = None
    version: Version | None = None
    report: ReportFields


@router.post('/proxy', dependencies=[Depends(check_write)])
def proxy(payload: ProxyReport, user=Depends(manager), db=Depends(database, scope='function')):
    previous = db.scalar(select(FeeEvent).where(FeeEvent.actor_id == user.id,
                                                FeeEvent.operation_id == str(payload.operation_id)))
    if previous:
        if previous.request_digest != digest(payload.model_dump_json()):
            raise HTTPException(409, 'Operation changed')
        return previous.result
    uid = str(payload.worker_id)
    name = db.scalar(select(User.username).join(UserRole).where(User.id == uid, UserRole.role == 'technician'))
    if not name:
        raise HTTPException(422, 'Unknown worker')
    if payload.fee_id:
        fee, work, name = find_fee(db, payload.fee_id, worker_id=uid, write=True)
        if fee.state != 'assigned' or fee.version != payload.version:
            raise HTTPException(409, 'Already reported')
        if work.service_record_id:
            claim = ticket_claims(db, work.service_record_id, uid).get(fee.id)
            if claim and claim['blocked']:
                raise HTTPException(409, claim['blocked'])
    else:
        check_notebook(db, uid, payload.report)
        work, created = start_work(db, user, WorkReport(request_id=payload.operation_id,
            work=NotebookWork(kind='manual', description=payload.report.result), report=payload.report))
        if not created:
            raise HTTPException(409)
        fee = WorkerFee(work_id=work.id, worker_id=uid, version=0, state='assigned')
        db.add(fee)
    before = fee_state(fee)
    report_fee(fee, payload.report)
    check_request(db, fee)
    fee.version += 1
    db.flush()
    return append_event(db, user, fee, before, {'action': 'proxy'}, fee_summary(fee, work, name), payload)


@router.post('/backfill', status_code=201, dependencies=[Depends(check_write)])
def backfill(payload: Backfill, user=Depends(manager), db=Depends(database, scope='function')):
    if payload.report.pending_deduction:
        raise HTTPException(422, '补录请直接登记实际结算。')
    if payload.report.worked_on < payload.cutoff_on:
        raise HTTPException(422, 'Work is before the verified backfill boundary')
    work, created = start_work(db, user, payload, cutoff=payload.cutoff_on)
    worker_id = str(payload.worker_id)
    if not created:
        row = db.execute(FEE_ROWS.where(WorkerFee.work_id == work.id, WorkerFee.worker_id == worker_id)).one()
        return fee_summary(*row)
    name = find_workers(db, [worker_id])[worker_id]
    fee = WorkerFee(work_id=work.id, worker_id=worker_id, version=1)
    report_fee(fee, payload.report)
    before = fee_state(fee)
    apply_decision(fee, Approve(action='approve', amount_cents=payload.amount_cents, reason=payload.reason))
    if payload.settlement:
        if payload.settlement.collection_id:
            raise HTTPException(422,'旧单请使用已核对的线下凭据。')
        apply_decision(fee, payload.settlement)
    db.add(fee)
    db.flush()
    decision = {'action': 'backfill', 'reason': payload.reason, 'cutoff_on': payload.cutoff_on.isoformat(),
                'settlement': fee.settlement}
    return append_event(db, user, fee, before, decision, fee_summary(fee, work, name))


@router.get('/collections')
def collections(user=Depends(worker), db=Depends(database, scope='function')):
    from app.billing import fee_collections
    return {'items': fee_collections(db, user.id)}


def check_request(db, fee, collection_id=None):
    pending = fee.report.get('pending_deduction')
    if not pending:
        return None
    if collection_id is not None:
        pending = {**pending, 'collection_id': None if collection_id == 'offline' else collection_id}
    deduction = Deduction.model_validate(pending)
    settlement = Settle(action='deducted', note='师傅线下自扣', **deduction.model_dump())
    if deduction.collection_id:
        from app.billing import validate_collection, Entry
        validate_collection(db, fee, settlement)
        entry = db.get(Entry, str(deduction.collection_id))
        settlement.note = '师傅自扣 · ' + entry.details['label'] + ' · ' + entry.id[:8]
    return settlement


@router.post('/{fee_id}/deduction', dependencies=[Depends(check_write)])
def request_deduction(fee_id: UUID, payload: RequestDeduction, user=Depends(worker),
                      db=Depends(database, scope='function')):
    fee, work, name = find_fee(db, fee_id, worker_id=user.id, write=True)
    if original := previous_result(db, user, fee, payload):
        return original
    if fee.state != 'payable' or fee.report.get('pending_deduction'):
        raise HTTPException(409, '请核对工费状态。')
    if payload.deduction.amount_cents > remaining(fee) or payload.deduction.occurred_on < fee.worked_on:
        raise HTTPException(422, '请核对扣取日期和剩余工费。')
    before = fee_state(fee)
    fee.report = {**fee.report, 'pending_deduction': payload.deduction.model_dump(mode='json')}
    check_request(db, fee)
    fee.version += 1
    return append_event(db, user, fee, before, {'action': 'request_deduction'}, fee_summary(fee, work, name), payload)


@router.get('/{fee_id}')
def read_fee(fee_id: UUID, user=Depends(current_user), db=Depends(database, scope='function')):
    fee, work, name = find_fee(db, fee_id, worker_id=read_scope(db, user))
    events = db.scalars(select(FeeEvent).where(FeeEvent.fee_id == fee.id)
                        .order_by(FeeEvent.occurred_at, FeeEvent.id))
    result = {**fee_summary(fee, work, name), 'events': [event_summary(event) for event in events]}
    if work.service_record_id:
        result['claim'] = ticket_claims(db, work.service_record_id, fee.worker_id).get(fee.id)
    if fee.worker_id != user.id and (fee.state == 'payable' or (fee.report or {}).get('pending_deduction')):
        from app.billing import fee_collections
        result['collections'] = fee_collections(db, fee.worker_id, include_customer=True)
    if work.service_record_id and fee.worker_id == user.id and not fee.report:
        ticket = db.scalar(select(Ticket).where(Ticket.record_id == work.service_record_id))
        if ticket:
            result['feedback'] = next((e['note'] for e in reversed(ticket.events)
                                       if e.get('work_id') == work.id and e['actor'] == user.id
                                       and e['action'] == 'result'), None)
    return result


@router.put('/{fee_id}/report', dependencies=[Depends(check_write)])
def update_report(fee_id: UUID, payload: ReportUpdate, user=Depends(worker),
                  db=Depends(database, scope='function')):
    fee, work, name = find_fee(db, fee_id, worker_id=user.id, write=True)
    original = previous_result(db, user, fee, payload)
    if original is not None:
        return original
    if fee.state == 'assigned' and work.service_record_id:
        claim = ticket_claims(db, work.service_record_id, fee.worker_id).get(fee.id)
        if claim and claim['blocked']:
            raise HTTPException(409, claim['blocked'])
    if fee.state not in {'assigned', 'review', 'returned'}:
        raise HTTPException(409, 'The owner has already reviewed this fee')
    before = fee_state(fee)
    repeat = (fee.report or {}).get('repeat_reason')
    if work.kind == 'manual' and not repeat and (fee.worked_on != payload.report.worked_on
                                               or fee.report['result'] != payload.report.result):
        check_notebook(db, user.id, payload.report, fee.id)
    report_fee(fee, payload.report)
    if repeat:
        fee.report['repeat_reason'] = repeat
    check_request(db, fee)
    fee.version += 1
    return append_event(db, user, fee, before, {'action': 'report'}, fee_summary(fee, work, name), payload)


@router.post('/{fee_id}/decisions', dependencies=[Depends(check_write)])
def decide(fee_id: UUID, payload: FeeDecision, user=Depends(manager), db=Depends(database, scope='function')):
    fee, work, name = find_fee(db, fee_id, write=True)
    original = previous_result(db, user, fee, payload)
    if original is not None:
        return original
    before = fee_state(fee)
    if isinstance(payload.decision, Settle) and payload.decision.collection_id:
        from app.billing import validate_collection
        validate_collection(db,fee,payload.decision)
    pending = (fee.report or {}).get('pending_deduction')
    action = payload.decision.action
    if action in ('confirm_deduction', 'reject_deduction'):
        if not pending or fee.state not in ('review', 'payable'):
            raise HTTPException(409, '没有待核对的扣款。')
        if action == 'confirm_deduction':
            settlement = check_request(db, fee, payload.decision.collection_id)
            if fee.state == 'review':
                apply_decision(fee, Approve(action='approve', amount_cents=fee.claimed_cents))
            apply_decision(fee, settlement)
        elif fee.state != 'payable':
            raise HTTPException(409, '请退回申报。')
        fee.report = {k:v for k,v in fee.report.items() if k != 'pending_deduction'}
    else:
        if pending and action not in ('return', 'cancel'):
            raise HTTPException(409, '请先核对师傅自扣。')
        apply_decision(fee, payload.decision)
    fee.version += 1
    return append_event(db, user, fee, before, payload.decision.model_dump(mode='json'),
                        fee_summary(fee, work, name), payload)
