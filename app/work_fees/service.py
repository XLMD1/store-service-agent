from datetime import UTC

from fastapi import HTTPException
from sqlalchemy import select

from app.auth.models import User, UserRole, new_id
from app.auth.service import digest
from app.service_records.completion import completion_date
from app.service_records.models import ServiceRecord, Ticket
from app.work_fees.models import FeeEvent, WorkerFee, WorkOrder


def ticket_claims(db, record_id=None, worker_id=None, *, with_completion=False):
    """Keep visit assignments intact. Only the last assignment accepts a new claim."""
    tickets = select(Ticket.record_id, Ticket.state, Ticket.events, ServiceRecord.voided).join(
        ServiceRecord, ServiceRecord.id == Ticket.record_id)
    fees = select(WorkerFee.id, WorkerFee.worker_id, WorkerFee.work_id, WorkerFee.state,
                  WorkOrder.service_record_id).join(WorkOrder, WorkOrder.id == WorkerFee.work_id)
    if record_id:
        tickets = tickets.where(Ticket.record_id == record_id)
    if worker_id:
        fees = fees.where(WorkerFee.worker_id == worker_id)
    visits = {}
    completed = {}
    for record, state, events, voided in db.execute(tickets):
        if state == 'done' and not voided:
            completed[record] = completion_date(events)[0]
        for index, event in enumerate(events):
            if event['action'] == 'scheduled':
                visits[event['work_id']] = (index, event['day'], state == 'done' and not voided)
    if not visits:
        return {}
    groups = {}
    for fid, worker, work, state, record in db.execute(fees.where(WorkerFee.work_id.in_(visits))):
        index, day, ready = visits[work]
        groups.setdefault((record, worker), []).append((index, fid, state, day, ready))
    claims = {}
    for (record, _), group in groups.items():
        group.sort()
        reported = any(row[2] not in ('assigned', 'cancelled') for row in group)
        for _, fid, state, day, ready in group:
            blocked = None
            if state == 'assigned':
                if reported or fid != group[-1][1]:
                    blocked = '已合并到本单工费'
                elif not ready and not with_completion:
                    blocked = '待老板确认完工'
            claims[fid] = dict(blocked=blocked, days=[row[3] for row in group])
            if state == 'assigned' and not blocked and completed.get(record):
                claims[fid]['completed_on'] = completed[record].isoformat()
    return claims


def work_summary(work):
    return {
        'id': work.id, 'kind': work.kind, 'location': work.location, 'description': work.description,
        'scheduled_on': work.scheduled_on.isoformat() if work.scheduled_on else None,
        'reference': work.reference, 'service_record_id': work.service_record_id,
        'backfill_from': work.backfill_from.isoformat() if work.backfill_from else None,
    }


def fee_state(fee):
    return {
        'version': fee.version, 'state': fee.state, 'worked_on': fee.worked_on.isoformat() if fee.worked_on else None,
        'report': fee.report, 'claimed_cents': fee.claimed_cents, 'confirmed_cents': fee.confirmed_cents,
        'settlement': fee.settlement,
    }


def payments(settlement):
    return settlement.get('parts', [settlement]) if settlement else []


def remaining(fee):
    return (fee.confirmed_cents or 0) - sum(p['amount_cents'] for p in payments(fee.settlement))


def fee_summary(fee, work, worker_name):
    return {'id': fee.id, 'worker_id': fee.worker_id, 'worker_name': worker_name,
            'work': work_summary(work), 'remaining_cents': remaining(fee), **fee_state(fee)}


def event_summary(event):
    return {
        'actor_id': event.actor_id, 'operation_id': event.operation_id,
        'occurred_at': event.occurred_at.astimezone(UTC).isoformat(),
        'decision': event.decision, 'before': event.before,
        'after': {name: event.result[name] for name in event.before},
    }


def find_workers(db, ids):
    workers = dict(db.execute(select(User.id, User.username).join(UserRole)
                              .where(User.enabled.is_(True), UserRole.role == 'technician',
                                     User.id.in_(ids))).all())
    if len(workers) != len(ids):
        raise HTTPException(422, 'Choose active technicians')
    return workers


def start_work(db, actor, payload, *, cutoff=None):
    request_id = str(payload.request_id)
    fingerprint = digest(payload.model_dump_json())
    existing = db.scalar(select(WorkOrder).where(WorkOrder.created_by == actor.id,
                                                 WorkOrder.request_id == request_id))
    if existing:
        if existing.request_digest != fingerprint:
            raise HTTPException(409, 'Work request already used with different details')
        return existing, False
    fields = payload.work.model_dump()
    record_id = fields.pop('service_record_id')
    if record_id and db.get(ServiceRecord, str(record_id)) is None:
        raise HTTPException(404, 'Service record not found')
    work = WorkOrder(created_by=actor.id, request_id=request_id, request_digest=fingerprint,
                     service_record_id=str(record_id) if record_id else None, backfill_from=cutoff, **fields)
    db.add(work)
    db.flush()
    return work, True


def report_fee(fee, report):
    fee.worked_on = report.worked_on
    fee.report = report.model_dump(mode='json')
    fee.claimed_cents = report.total
    fee.state = 'review'


def apply_decision(fee, decision):
    action = decision.action
    parts = payments(fee.settlement)
    if action in ('return', 'cancel'):
        if fee.state not in (('review',) if action == 'return' else ('assigned', 'review', 'returned')):
            raise HTTPException(409, 'Only unresolved work may be returned or cancelled')
        fee.state = 'returned' if action == 'return' else 'cancelled'
    elif action in ('approve', 'correct_amount'):
        if action == 'approve':
            if fee.state != 'review':
                raise HTTPException(409, 'Fee is not awaiting review')
            if (not decision.amount_cents or fee.claimed_cents != decision.amount_cents) and not decision.reason:
                raise HTTPException(422, 'Explain the approved amount')
        elif fee.state not in ('payable', 'free') or parts:
            raise HTTPException(409, 'Reverse payments before adjusting')
        fee.confirmed_cents = decision.amount_cents
        fee.state = 'payable' if decision.amount_cents else 'free'
    else:
        if action == 'reopen':
            if not parts:
                raise HTTPException(409, 'Fee is not settled')
            parts = parts[:-1]
        else:
            if fee.state != 'payable' or remaining(fee) <= 0:
                raise HTTPException(409, 'Only a positive payable fee can be settled')
            amount = decision.amount_cents if decision.amount_cents is not None else remaining(fee)
            if not 0 < amount <= remaining(fee) or decision.occurred_on < fee.worked_on:
                raise HTTPException(422, 'Invalid settlement amount or date')
            if decision.collected_cents is not None and decision.returned_cents is not None:
                if decision.collected_cents - decision.returned_cents != amount:
                    raise HTTPException(422, '代收款减去上交门店的钱，应等于本次抵扣的工费。')
            deducted = sum(p['amount_cents'] for p in parts if p['action'] == 'deducted')
            if action == 'paid' and (fee.report.get('reported_deduction_cents') or 0) > deducted and not decision.deduction_review:
                raise HTTPException(422, '师傅申报的扣款未核实，请先登记抵扣或说明核对结果。')
            parts = [*parts, {**decision.model_dump(mode='json'), 'amount_cents': amount}]
        fee.settlement = {**parts[-1], 'parts': parts} if parts else None
        fee.state = 'payable' if remaining(fee) else (parts[-1]['action'] if len({p['action'] for p in parts}) == 1 else 'mixed')


def previous_result(db, user, fee, payload):
    event = db.scalar(select(FeeEvent).where(FeeEvent.actor_id == user.id,
                                             FeeEvent.operation_id == str(payload.operation_id)))
    if event:
        if event.fee_id != fee.id or event.request_digest != digest(payload.model_dump_json()):
            raise HTTPException(409, 'Operation already used with different details')
        return event.result
    if fee.version != payload.version:
        raise HTTPException(409, 'Fee changed, reload before continuing')
    return None


def append_event(db, user, fee, before, decision, result, payload=None):
    db.add(FeeEvent(fee_id=fee.id, actor_id=user.id,
                    operation_id=str(payload.operation_id) if payload else new_id(),
                    request_digest=digest(payload.model_dump_json()) if payload else digest(fee.id),
                    decision=decision, before=before, result=result))
    db.flush()
    return result
