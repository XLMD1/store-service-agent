"""Service tickets reference an archived intake and separate per-visit work orders."""
from datetime import date, timedelta
import re
from typing import Literal
from uuid import UUID, uuid5
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, ValidationError
from sqlalchemy import select

from app.agent.provider import DeepSeekPlanner, ProviderUnavailable
from app.auth.models import User, new_id
from app.auth.router import check_write, current_user, database
from app.auth.service import digest, ensure_permission, identity, lock_accounts, now
from app.service_records.archive import find_contact, find_record, save_supplement, verified_contact_fields
from app.service_records.models import ServiceRecord, ServiceRecordDraft, Ticket
from app.service_records.router import confirm_archive, preview_archive
from app.service_records.schemas import ArchiveConfirm, ArchivePreview, DraftFields, SupplementConfirm
from app.catalog.models import Customer
from app.service_records.models import ServiceCustomerLink
from app.service_records.ocr import recognize_photo
from app.sources.photos import read_original
from app.sources.router import save_source, visible_source, source_in_use
from app.work_fees.models import WorkerFee, WorkOrder
from app.work_fees.router import create_job, update_report
from app.work_fees.schemas import ReportFields, ReportUpdate, ConfirmedInput, Description, Input, JobCreate, Location, ShortText, Version, WorkFields

router = APIRouter(prefix='/api/tickets')
session = Depends(database, scope='function')
zone = ZoneInfo('Asia/Shanghai')


class Raw(Input):
    kind: Literal["repair", "installation"] = "repair"
    text: Description


class Selection(Input):
    symptoms: list[str]


@router.post('/draft', dependencies=[Depends(check_write)])
def suggest(payload: Raw, request: Request, user=Depends(current_user), db=session):
    ensure_permission(db, user, 'work_fee.manage')
    text = payload.text
    fields = {}
    for name, pattern in {
        'phone': r'(?<!\d)(1[3-9]\d{9})(?!\d)',
        'address': r'(?:地址[：:]?|^|[，,\s])([^，,。\s]{1,20}(?:小区|花园|公寓|路|街)[\d栋楼号单元室门-]*)',
        'customer_name': r'([\u4e00-\u9fff](?:先生|女士))',
        'model': r'(?<![A-Z0-9])([A-Z0-9]{3,12}-[A-Z0-9]{3,16}|G\d{2}B1S)(?![A-Z0-9])',
        'error_code': r'(?<![a-z0-9])([EF]\d{1,3})(?![a-z0-9])',
    }.items():
        found = set(re.findall(pattern,text,re.I))
        if len(found)==1:
            fields[name]=found.pop()
    days=[i for i,label in enumerate(('今天','明天','后天')) if label in text]
    appointments=[i for i in days if re.search(('今天','明天','后天')[i]+r'(?:上午|下午|晚上)?(?:安排|上门|派工)',text)]
    if len(appointments)==1:
        days=appointments
    if len(days)==1:
        fields['due']=now().astimezone(zone).date()+timedelta(days=days[0])
    if payload.kind == 'installation':
        fields.pop('error_code', None)
        items = [w for w in ('壁挂炉', '热水器', '油烟机', '燃气灶', '净水器') if w in text]
        if len(items) == 1:
            fields['install_item'] = items[0]
            counts = re.findall(r'(?<![\d.一二两三四五六七八九十百千万])([1-9]\d*|[一二两三四五六七八九十])\s*台', text)
            if len(counts) == 1:
                count = counts[0].replace('两', '二')
                fields['install_count'] = count if count.isdigit() else str('一二三四五六七八九十'.index(count)+1)
        return {'fields': fields, 'source': 'local'}
    words = [w for w in ('壁挂炉','热水器','采暖','热水','不热','漏水','噪音','无法启动','不点火','异响','报错','停机','显示')
             if w in (text.replace('热水器','') if w=='热水' else text)]
    source='local'
    if words:
        try:
            answer,_=DeepSeekPlanner(request.app.state.settings.deepseek_settings_file).complete_json(
                '按设备、现象的顺序排列所有给定关键词，每词原样返回一次。只有设备名称也要返回。输出 JSON {"symptoms":["关键词"]}',
                {'keywords':words})
            selected=Selection.model_validate_json(answer).symptoms
            if selected and len(set(selected))==len(selected) and set(selected)<=set(words):
                words=selected+[w for w in words if w not in selected]
                source='deepseek'
        except (ProviderUnavailable,ValidationError):
            pass
    fields['problem']=' · '.join(words+[fields.get('error_code','')]).strip(' ·')
    return {'fields':fields, 'source':source}


def ticket_photo(db, user, source_id, *, lock=False):
    source = visible_source(db, user, source_id, owner_only=True, for_update=lock)
    if not source.photo_type or source.extracted_draft_ids or db.scalar(select(source_in_use(source.id))):
        raise HTTPException(409, 'Review existing source')
    return source


@router.post('/photos/{source_id}/preview', dependencies=[Depends(check_write)])
def preview_ticket_photo(source_id: UUID, request: Request, user=Depends(current_user), db=session):
    ensure_permission(db, user, 'work_fee.manage')
    source = ticket_photo(db, user, source_id)
    state = request.app.state
    try:
        text = getattr(state, 'service_ocr', recognize_photo)(read_original(state.settings, source))
    except OSError as error:
        raise HTTPException(503, 'Photo recognition temporarily unavailable') from error
    # Keep photos and OCR text local. Multi-line forms need explicit review.
    return {'text': re.sub(r'(?<=[\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])', '', text)}


class LinkCustomer(ConfirmedInput):
    customer_id: UUID


def check_link_access(db, user, contact_id):
    for permission in ('work_fee.manage', 'reservation.confirm', 'service.read'):
        ensure_permission(db, user, permission)
    find_contact(db, contact_id)
    return db.get(ServiceCustomerLink, str(contact_id))


@router.get('/contacts/{contact_id}/customer')
def linked_customer(contact_id: UUID, user=Depends(current_user), db=session):
    link = check_link_access(db, user, contact_id)
    return {'customer_id': link.customer_id if link else None}


@router.post('/contacts/{contact_id}/customer', dependencies=[Depends(check_write)])
def link_customer(contact_id: UUID, payload: LinkCustomer, user=Depends(current_user), db=session):
    lock_accounts(db)
    link = check_link_access(db, user, contact_id)
    target = str(payload.customer_id)
    if link and link.customer_id != target:
        raise HTTPException(409, 'Address already linked')
    if not link:
        if not db.get(Customer, target):
            raise HTTPException(404, 'Customer not found')
        db.add(ServiceCustomerLink(contact_id=str(contact_id), customer_id=target, actor_id=user.id))
        db.flush()
    return {'customer_id': target}


class Intake(ConfirmedInput):
    kind: Literal['installation', 'repair'] = 'repair'
    request_id: UUID
    contact_id: UUID | None = None
    create_new: bool = Field(default=False, strict=True)
    customer_name: ShortText | None = None
    address: Location | None = None
    phone: ShortText | None = None
    model: ShortText | None = None
    device: ShortText | None = None
    error_code: ShortText | None = None
    problem: Description
    original: Description | None = None
    photo_source_id: UUID | None = None
    due: date | None = None


class Change(ConfirmedInput):
    report: ReportFields | None = None
    request_id: UUID
    version: Version
    action: str
    note: Description | None = None
    workers: list[UUID] = Field(default_factory=list, max_length=20)
    day: date | None = None
    location: Location | None = None


def scope(db, user):
    ensure_permission(db, user, 'service.read')
    permissions = identity(db, user)['permissions']
    if 'work_fee.manage' in permissions:
        return True
    ensure_permission(db, user, 'work_fee.report')
    return False


@router.post('', dependencies=[Depends(check_write)])
def intake(payload: Intake, user=Depends(current_user), db=session):
    lock_accounts(db)
    ensure_permission(db, user, 'work_fee.manage')
    ensure_permission(db, user, 'service.confirm')
    key = str(payload.request_id)
    excluded = {'kind'} if payload.kind == 'repair' else set()
    if not payload.photo_source_id:
        excluded.add('photo_source_id')
    elif payload.original:
        raise HTTPException(422, 'Choose one original')
    fingerprint = digest(payload.model_dump_json(exclude=excluded))
    existing = db.scalar(select(Ticket).where(Ticket.actor_id == user.id, Ticket.request_id == key))
    if existing:
        if fingerprint != existing.fingerprint:
            raise HTTPException(409, 'Intake changed')
        return {'id': existing.id}
    if payload.create_new == bool(payload.contact_id):
        raise HTTPException(422, 'Choose an address or explicitly create one')
    if payload.kind == 'installation' and payload.error_code:
        raise HTTPException(422, 'Installation cannot include a fault code')
    fields = DraftFields(**payload.model_dump(include={'customer_name','address','phone','model','error_code','problem'}))
    if payload.contact_id:
        c = find_contact(db, payload.contact_id)
        if (fields.customer_name, fields.phone, fields.address) != (c.name, c.phone, c.address):
            raise HTTPException(409, 'Selected address changed')
    verified_contact_fields(fields.model_dump())
    if payload.photo_source_id:
        source = ticket_photo(db, user, payload.photo_source_id, lock=True)
    else:
        source = save_source(db, user, str(uuid5(payload.request_id, 'ticket')),
                         {'text': payload.original or payload.problem, 'source_label': '安装需求' if payload.kind == 'installation' else '售后报修'})
    draft = ServiceRecordDraft(source_id=source.id, request_id=new_id(),
        request_digest=digest(fields.model_dump_json()), fields=fields.model_dump())
    db.add(draft)
    db.flush()
    if payload.photo_source_id:
        source.extracted_draft_ids = [draft.id]
    preview = preview_archive(draft.id, ArchivePreview(version=draft.version, contact_id=payload.contact_id,
                              create_new=payload.create_new), source, user, db)
    receipt = confirm_archive(draft.id, ArchiveConfirm(operation_id=preview['operation_id'], confirmed=True),
                              source, user, db)
    ticket = Ticket(record_id=receipt['id'], actor_id=user.id, request_id=key, fingerprint=fingerprint,
                    kind=payload.kind, device=payload.device, due=payload.due, state='new', events=[])
    db.add(ticket)
    db.flush()
    return {'id': ticket.id}


class ArchivedIntake(ConfirmedInput):
    version: Version
    kind: Literal['repair', 'installation']


@router.post('/archive/{record_id}', dependencies=[Depends(check_write)])
def from_archive(record_id: UUID, payload: ArchivedIntake, user=Depends(current_user), db=session):
    lock_accounts(db)
    ensure_permission(db, user, 'work_fee.manage')
    ensure_permission(db, user, 'service.confirm')
    record = find_record(db, record_id, for_update=True)
    if record.voided or record.version != payload.version:
        raise HTTPException(409, 'Review latest record')
    ticket = db.scalar(select(Ticket).where(Ticket.record_id == record.id))
    if not ticket:
        verified_contact_fields(record.fields)
        ticket = Ticket(record_id=record.id, actor_id=user.id, request_id=new_id(),
                        fingerprint=digest(payload.model_dump_json()), kind=payload.kind, state='new', events=[])
        db.add(ticket)
        db.flush()
    elif ticket.kind != payload.kind:
        raise HTTPException(409, 'Ticket already exists')
    return {'id': ticket.id}


@router.get('')
def listing(user=Depends(current_user), db=session):
    owner = scope(db, user)
    query = select(Ticket, ServiceRecord).join(ServiceRecord, Ticket.record_id == ServiceRecord.id)
    if not owner:
        query = query.where(select(WorkerFee.id).where(WorkerFee.work_id == Ticket.current_work,
                                                     WorkerFee.worker_id == user.id).exists())
    today = now().astimezone(zone).date()
    names = {}
    if owner:
        for work, name in db.execute(select(WorkerFee.work_id, User.username).join(User, User.id == WorkerFee.worker_id)
                                     .join(Ticket, Ticket.current_work == WorkerFee.work_id)):
            names.setdefault(work, []).append(name)
    items = []
    for t, r in db.execute(query.order_by(Ticket.created_at.desc(), Ticket.id)):
        items.append(dict(id=t.id, kind=t.kind, record_id=r.id, contact_id=r.contact_id, device=t.device, state=t.state,
                          created=t.created_at.astimezone(zone).date(), due=t.due, callback=t.callback if owner else None,
                          visits=sum(e['action']=='scheduled' for e in t.events),
                          workers=names.get(t.current_work, []), voided=r.voided, version=len(t.events)+1, fields={k:r.fields.get(k) for k in
                          ('customer_name','address','phone','problem','model','error_code')}))
    return {'today': today, 'items': items}


def authorized(db, ticket, user, owner):
    if not ticket or (not owner and not db.scalar(select(WorkerFee.id).where(
            WorkerFee.work_id == ticket.current_work, WorkerFee.worker_id == user.id))):
        raise HTTPException(404, 'Ticket not found')


@router.get('/{ticket_id}')
def detail(ticket_id: UUID, user=Depends(current_user), db=session):
    owner = scope(db, user)
    ticket = db.get(Ticket, str(ticket_id))
    authorized(db, ticket, user, owner)
    query = (select(WorkerFee, WorkOrder, User.username).join(WorkOrder, WorkOrder.id == WorkerFee.work_id)
             .join(User, User.id == WorkerFee.worker_id).where(WorkOrder.service_record_id == ticket.record_id))
    if not owner:
        query = query.where(WorkerFee.worker_id == user.id)
    fees = [dict(id=f.id, current=w.id == ticket.current_work, worker=name, day=w.scheduled_on, state=f.state, location=w.location,
                 amount=f.confirmed_cents, result=(f.report or {}).get('result'))
            for f,w,name in db.execute(query.order_by(WorkOrder.scheduled_on.desc()))]
    return {'fees':fees, 'events':[{k:e[k] for k in ('action','note','at','name','day')}
            for e in ticket.events if owner or e['action']!='callback'], 'version':len(ticket.events)+1}


@router.post('/{ticket_id}/change', dependencies=[Depends(check_write)])
def change(ticket_id: UUID, payload: Change, user=Depends(current_user), db=session):
    lock_accounts(db)
    owner = scope(db,user)
    ticket = db.get(Ticket, str(ticket_id), with_for_update=True)
    authorized(db,ticket,user,owner)
    action = payload.action
    if not owner and action not in ('working','parts','result'):
        raise HTTPException(403, 'Owner required')
    fingerprint = digest(payload.model_dump_json(exclude={'report'} if not payload.report else set()))
    for event in ticket.events:
        if event['actor']==user.id and event['key']==str(payload.request_id):
            if event['digest']!=fingerprint:
                raise HTTPException(409, 'Request changed')
            return {'id':ticket.id}
    record = find_record(db,ticket.record_id,for_update=True)
    allowed = {'new':{'scheduled'}, 'scheduled':{'working','parts','result','done','scheduled'},
               'working':{'parts','result','done','scheduled'}, 'parts':{'working','result','scheduled','done'},
               'done':{'callback'}}
    if record.voided or len(ticket.events)+1!=payload.version or action not in allowed[ticket.state] | {'device'}:
        raise HTTPException(409, 'Review the latest ticket')
    if action != 'scheduled' and (payload.workers or payload.location):
        raise HTTPException(422, 'Unexpected dispatch fields')
    if action not in ('scheduled', 'done', 'callback') and payload.day:
        raise HTTPException(422, 'Unexpected date')
    if payload.report:
        ensure_permission(db, user, 'work_fee.report')
        if action != 'result' or payload.report.result != payload.note:
            raise HTTPException(422, 'Feedback must match the report')
        fee = db.scalar(select(WorkerFee).where(WorkerFee.work_id == ticket.current_work,
                                                WorkerFee.worker_id == user.id).with_for_update())
        if not fee or fee.state != 'assigned':
            raise HTTPException(409, 'Review current fee')
        update_report(UUID(fee.id), ReportUpdate(operation_id=payload.request_id, version=fee.version,
                                                 report=payload.report), user, db)
    if action == 'device':
        if not payload.note or len(payload.note) > 100:
            raise HTTPException(422, 'Device label required')
        ticket.device = payload.note
    if action=='scheduled':
        if not payload.workers or len(set(payload.workers)) != len(payload.workers) or not payload.day or not payload.location:
            raise HTTPException(422, 'Choose workers, date and location')
        job = JobCreate(confirmed=True,request_id=uuid5(payload.request_id,ticket.id),worker_ids=payload.workers,
                        work=WorkFields(kind=ticket.kind,location=payload.location,scheduled_on=payload.day,
                                        description=payload.note or (record.fields.get('problem') or '售后报修')[:2000],
                                        service_record_id=ticket.record_id))
        ticket.current_work=create_job(job,user,db)['work']['id']
        ticket.due=payload.day
    elif action in ('parts','result','done','callback') and not payload.note:
        raise HTTPException(422, 'Result required')
    if action=='done':
        ensure_permission(db,user,'service.confirm')
        key=uuid5(payload.request_id,ticket.id)
        source=save_source(db,user,str(key),{'text':payload.note,'source_label':'工单完工结果'})
        save_supplement(db,user,record,SupplementConfirm(confirmed=True,version=record.version,
                        result=payload.note,source_id=source.id,operation_id=key))
    if action in ('done','callback'):
        ticket.callback=payload.day
    if action in ('working','parts'):
        ticket.due=None
    if action not in ('result','callback','device'):
        ticket.state=action
    elif action=='result' and ticket.state=='scheduled':
        ticket.state='working'
        ticket.due=None
    ticket.events=[*ticket.events,dict(action=action, work_id=ticket.current_work, note=payload.note, actor=user.id, name=user.username,
        key=str(payload.request_id), digest=fingerprint, at=now().isoformat(), day=payload.day.isoformat() if payload.day else None)]
    return {'id':ticket.id}
