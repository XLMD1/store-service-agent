"""Service tickets reference an archived intake and separate per-visit work orders."""
from datetime import date, timedelta
import re
from typing import Literal
from uuid import UUID, uuid5
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field, ValidationError
from sqlalchemy import String, cast, func, select
from sqlalchemy.dialects.postgresql import JSONPATH

from app.agent.provider import DeepSeekPlanner, ProviderUnavailable
from app.auth.models import User, new_id
from app.auth.router import check_write, current_user, database
from app.auth.service import digest, ensure_permission, identity, lock_accounts, now
from app.service_records.archive import address_key, phone_key, contact_summary, find_contact, find_record, save_supplement, verified_contact_fields
from app.service_records.models import ServiceRecord, ServiceRecordDraft, Ticket
from app.service_records.router import save_archive, preview_archive
from app.service_records.customers import LinkCustomer, bind_customer, check_customer_access, check_link_access, customer_matches
from app.service_records.schemas import CustomerArchiveConfirm, ArchivePreview, DraftFields, SupplementConfirm
from app.catalog.models import CatalogAudit, Customer
from app.catalog.router import archive_blockers, customer_blocker, customer_for_change, customer_revision, write_catalog
from app.catalog.schemas import CustomerCreate
from app.service_records.models import ServiceAgentTask, ServiceContact, ServiceCustomerLink
from app.service_records.ocr import recognize_photo
from app.sources.access import source_visible_to
from app.sources.models import Source
from app.sources.photos import read_original
from app.sources.router import save_source, visible_source, source_in_use
from app.work_fees.service import append_event, fee_state, fee_summary, remaining, report_fee, ticket_claims
from app.service_records.completion import completion_date
from app.work_fees.models import WorkerFee, WorkOrder
from app.work_fees.router import create_job, find_fee
from app.work_fees.schemas import ReportFields, ConfirmedInput, Description, Input, JobCreate, Location, ShortText, Version, WorkFields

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


@router.get('/customers/{customer_id}')
def customer_overview(customer_id: UUID, user=Depends(current_user), db=session):
    check_customer_access(db, user)
    customer = db.get(Customer, str(customer_id))
    if not customer:
        raise HTTPException(404, 'Customer not found')
    contacts = {c.id: {**contact_summary(c), 'tickets': []} for c in db.scalars(
        select(ServiceContact).join(ServiceCustomerLink, ServiceCustomerLink.contact_id == ServiceContact.id)
        .where(ServiceCustomerLink.customer_id == customer.id).order_by(ServiceContact.address, ServiceContact.id))}
    fill_customer_tickets(db, contacts)
    return {'id': customer.id, 'display_name': customer.display_name, 'phone': customer.phone,
            'archived': customer.archived, 'archive_blockers': [] if customer.archived else archive_blockers(db, customer.id),
            'revision': customer_revision(customer), 'delete_blocker': customer_blocker(db, customer.id),
            'address': customer.address, 'note': customer.note, 'contacts': list(contacts.values())}


def fill_customer_tickets(db, contacts):
    if contacts:
        unused = set(db.scalars(select(CatalogAudit.target_id).where(
            CatalogAudit.kind == 'customer_address', CatalogAudit.target_id.in_(contacts))))
        unused.difference_update(db.scalars(select(ServiceRecord.contact_id).where(ServiceRecord.contact_id.in_(contacts))))
        for cid in unused:
            contacts[cid]['removable'] = True
        rows = (select(Ticket, ServiceRecord).join(ServiceRecord, Ticket.record_id == ServiceRecord.id)
                .where(ServiceRecord.contact_id.in_(contacts), ServiceRecord.voided.is_(False))
                .order_by(Ticket.created_at.desc(), Ticket.id))
        for t, r in db.execute(rows):
            contacts[r.contact_id]['tickets'].append({
                'id': t.id, 'kind': t.kind, 'state': ticket_phase(t), 'device': t.device,
                'created': t.created_at.astimezone(zone).date(),
                'fields': {k: r.fields.get(k) for k in ('model', 'problem')}})


class AddressChange(ConfirmedInput):
    revision: str = Field(pattern=r'^[a-f0-9]{64}$')


class NewAddress(AddressChange):
    name: ShortText
    phone: ShortText | None = None
    address: Location


@router.post('/customers/{customer_id}/addresses', dependencies=[Depends(check_write)])
def add_address(customer_id: UUID, payload: NewAddress, user=Depends(current_user), db=session):
    customer = customer_for_change(db, user, customer_id, payload.revision)
    check_customer_access(db, user)
    phone = phone_key(payload.phone)
    if payload.phone and not phone:
        raise HTTPException(422, 'Invalid contact phone')
    key = address_key(payload.address)
    existing = db.scalar(select(ServiceContact).join(ServiceCustomerLink)
        .where(ServiceCustomerLink.customer_id == customer.id, ServiceContact.address_key == key,
               ServiceContact.phone_key == phone, ServiceContact.name == payload.name))
    if existing:
        return contact_summary(existing)
    contact = ServiceContact(name=payload.name, phone=payload.phone, phone_key=phone,
                             address=payload.address, address_key=key)
    db.add(contact)
    db.flush()
    db.add(ServiceCustomerLink(customer_id=customer.id, contact_id=contact.id, actor_id=user.id))
    db.add(CatalogAudit(actor_id=user.id, target_id=contact.id, kind='customer_address',
                        changes={'customer_id': customer.id}))
    return contact_summary(contact)


@router.delete('/customers/{customer_id}/addresses/{contact_id}', dependencies=[Depends(check_write)])
def remove_address(customer_id: UUID, contact_id: UUID, payload: AddressChange, user=Depends(current_user), db=session):
    customer = customer_for_change(db, user, customer_id, payload.revision)
    link = check_link_access(db, user, contact_id)
    cid = str(contact_id)
    if not link or link.customer_id != customer.id:
        raise HTTPException(404, 'Address not found')
    if (not db.scalar(select(CatalogAudit.id).where(CatalogAudit.target_id == cid,
                                                   CatalogAudit.kind == 'customer_address'))
            or db.scalar(select(ServiceRecord.id).where(ServiceRecord.contact_id == cid))
            or db.scalar(select(ServiceAgentTask.id).where(ServiceAgentTask.contact_id == cid))
            or db.scalar(select(ServiceRecordDraft.id).where(
                ServiceRecordDraft.archive_preview['contact_id'].astext == cid))):
        raise HTTPException(409, 'Address in use')
    db.delete(link)
    db.flush()
    db.delete(db.get(ServiceContact, cid))
    db.add(CatalogAudit(actor_id=user.id, target_id=cid, kind='address_removed',
                        changes={'customer_id': customer.id}))
    db.flush()
    return {'deleted': True}


@router.get('/contacts/{contact_id}/customer')
def linked_customer(contact_id: UUID, user=Depends(current_user), db=session):
    link = check_link_access(db, user, contact_id)
    return {'customer_id': link.customer_id if link else None}


@router.get('/contacts/{contact_id}/overview')
def contact_overview(contact_id: UUID, user=Depends(current_user), db=session):
    check_customer_access(db, user)
    contact = find_contact(db, contact_id)
    link = db.get(ServiceCustomerLink, contact.id)
    if link:
        return {'customer_id': link.customer_id}
    address = {**contact_summary(contact), 'tickets': []}
    fill_customer_tickets(db, {contact.id: address})
    return {'customer_id': None, 'contact': address}


@router.post('/contacts/{contact_id}/customer', dependencies=[Depends(check_write)])
def link_customer(contact_id: UUID, payload: LinkCustomer, user=Depends(current_user), db=session):
    lock_accounts(db)
    return bind_customer(db, user, contact_id, payload)


@router.post('/contacts/{contact_id}/customer/new', dependencies=[Depends(check_write)])
def register_contact(contact_id: UUID, payload: CustomerCreate, user=Depends(current_user), db=session):
    lock_accounts(db)
    if check_link_access(db, user, contact_id):
        raise HTTPException(409, 'Address already linked')
    customer = write_catalog(db, user, 'customer', Customer, payload)
    bind_customer(db, user, contact_id, LinkCustomer(customer_id=customer['id'], confirmed=True))
    return customer


class HistoryContact(Input):
    id: UUID
    name: str | None
    phone: str
    address: str | None


class CustomerFromHistory(Input):
    customer: CustomerCreate
    contacts: list[HistoryContact] = Field(min_length=1)


@router.post('/customers/from-history', dependencies=[Depends(check_write)])
def create_from_history(payload: CustomerFromHistory, user=Depends(current_user), db=session):
    lock_accounts(db)
    check_customer_access(db, user)
    phone = phone_key(payload.customer.phone)
    for item in payload.contacts:
        contact = find_contact(db, item.id)
        if (not phone or phone_key(contact.phone) != phone or contact_summary(contact) != item.model_dump(mode='json')
                or db.get(ServiceCustomerLink, contact.id)):
            raise HTTPException(409, 'Service history changed')
    customer = write_catalog(db, user, 'customer', Customer, payload.customer)
    link = LinkCustomer(customer_id=customer['id'], confirmed=True)
    for item in payload.contacts:
        bind_customer(db, user, item.id, link)
    return customer


class CustomerSearch(Input):
    customer_name: ShortText | None = None
    phone: ShortText | None = None
    address: Location | None = None


@router.post('/customer-matches', dependencies=[Depends(check_write)])
def match_intake_customer(payload: CustomerSearch, user=Depends(current_user), db=session):
    check_customer_access(db, user)
    return customer_matches(db, payload.customer_name, payload.phone, payload.address)


class Intake(ConfirmedInput):
    kind: Literal['installation', 'repair'] = 'repair'
    request_id: UUID
    contact_id: UUID | None = None
    link_customer: LinkCustomer | None = None
    new_customer_review: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')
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
    completed_on: date | None = None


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
    if payload.new_customer_review is None:
        excluded.add('new_customer_review')
    elif payload.link_customer:
        raise HTTPException(422, 'Choose one customer action')
    if not payload.link_customer:
        excluded.add('link_customer')
    else:
        check_customer_access(db, user)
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
    if payload.new_customer_review:
        check_customer_access(db, user)
        if customer_matches(db, fields.customer_name, fields.phone, fields.address)['review'] != payload.new_customer_review:
            raise HTTPException(409, 'Customer matches changed')
        if payload.contact_id and db.get(ServiceCustomerLink, str(payload.contact_id)):
            raise HTTPException(409, 'Address already linked')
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
    decision = CustomerArchiveConfirm(operation_id=preview['operation_id'], confirmed=True,
                                      create_customer=bool(payload.new_customer_review))
    receipt = save_archive(draft, decision, source, user, db,
                           str(payload.link_customer.customer_id) if payload.link_customer else None)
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
        link = db.get(ServiceCustomerLink, record.contact_id)
        if link and db.get(Customer, link.customer_id).archived:
            raise HTTPException(409, '客户已归档，请先恢复客户。')
        if not link:
            raise HTTPException(409, 'Link the historical service address first')
        verified_contact_fields(record.fields)
        ticket = Ticket(record_id=record.id, actor_id=user.id, request_id=new_id(),
                        fingerprint=digest(payload.model_dump_json()), kind=payload.kind, state='new', events=[])
        db.add(ticket)
        db.flush()
    elif ticket.kind != payload.kind:
        raise HTTPException(409, 'Ticket already exists')
    return {'id': ticket.id}


def calendar_visits(ticket, names):
    visits = []
    current = None
    for event in ticket.events:
        action = event['action']
        if action == 'scheduled':
            if current and current['state'] == 'scheduled':
                current['state'] = 'rescheduled'
            workers = names.get(event['work_id'])
            current = None
            if workers:
                current = dict(day=event['day'], workers=workers, state='scheduled', note=None)
                visits.append(current)
        elif current and action in ('working', 'parts', 'progress', 'result', 'returned', 'done'):
            current.update(state=action, note=event['note'])
    return visits


def ticket_phase(ticket):
    if ticket.state == 'working':
        latest = next((e['action'] for e in reversed(ticket.events) if e['action'] != 'device'), None)
        if latest in ('result', 'returned'):
            return latest
    return ticket.state


@router.get('')
def listing(include_history: bool = False, summary: Literal['todo', 'devices'] | None = None,
            related_to: UUID | None = None, contact_id: UUID | None = None, ticket_id: UUID | None = None,
            user=Depends(current_user), db=session):
    owner = scope(db, user)
    query = select(Ticket, ServiceRecord).select_from(ServiceRecord).join(
        Ticket, Ticket.record_id == ServiceRecord.id, isouter=owner and include_history)
    if not owner:
        query = query.where(select(WorkerFee.id).where(WorkerFee.work_id == Ticket.current_work,
                                                     WorkerFee.worker_id == user.id).exists())
    if summary == 'todo':
        state = 'new' if owner else 'scheduled'
        # Mirror ticket_phase without loading notes or customer details on the dashboard.
        actions = func.jsonb_path_query_array(Ticket.events, cast('$[*] ? (@.action != "device").action', JSONPATH))
        latest = actions.op('->>', return_type=String)(-1)
        target = 'result' if owner else 'returned'
        count, followup = db.execute(query.with_only_columns(
            func.count().filter(Ticket.state == state),
            func.count().filter(Ticket.state == 'working', latest == target)
        ).where(ServiceRecord.voided.is_(False), Ticket.state.in_((state, 'working')))).one()
        return {'count': count, 'followup': followup}
    if summary == 'devices':
        devices = query.with_only_columns(ServiceRecord.contact_id, Ticket.device).where(
            ServiceRecord.voided.is_(False), Ticket.device.is_not(None)).order_by(Ticket.created_at.desc(), Ticket.id)
        return {'items': db.execute(devices).mappings().all()}
    if related_to:
        # Resolve the address only from tickets this account can already see.
        address = query.with_only_columns(ServiceRecord.contact_id).where(
            Ticket.id == str(related_to)).correlate(None).scalar_subquery()
        query = query.where(ServiceRecord.contact_id == address)
    if contact_id:
        query = query.where(ServiceRecord.contact_id == str(contact_id))
    if ticket_id:
        query = query.where(Ticket.id == str(ticket_id))
    today = now().astimezone(zone).date()
    names = {}
    assignments = (select(WorkerFee.work_id, User.username).join(User, User.id == WorkerFee.worker_id)
                   .join(WorkOrder, WorkOrder.id == WorkerFee.work_id)
                   .join(Ticket, Ticket.record_id == WorkOrder.service_record_id))
    if not owner:
        assignments = assignments.where(WorkerFee.worker_id == user.id)
    if related_to or contact_id or ticket_id:
        assignments = assignments.where(Ticket.id.in_(query.with_only_columns(Ticket.id).correlate(None)))
    for work, name in db.execute(assignments):
        names.setdefault(work, []).append(name)
    items = []
    history = []
    for t, r in db.execute(query.order_by(Ticket.created_at.desc(), Ticket.id)):
        if t is None:
            if not r.voided:
                history.append(dict(record_id=r.id, contact_id=r.contact_id, kind=r.fields.get('work_kind'),
                                    created=r.archived_at.astimezone(zone).date(),
                                    fields={k:r.fields.get(k) for k in
                                            ('customer_name','address','phone','problem','model','error_code')}))
            continue
        completed_on, estimated = completion_date(t.events) if t.state=='done' else (None, False)
        items.append(dict(id=t.id, kind=t.kind, record_id=r.id, contact_id=r.contact_id, device=t.device, state=ticket_phase(t),
                          completed_on=completed_on, completion_estimated=estimated,
                          created=t.created_at.astimezone(zone).date(), due=t.due, callback=t.callback if owner else None,
                          visits=sum(e['action']=='scheduled' for e in t.events), calendar_visits=calendar_visits(t, names),
                          workers=names.get(t.current_work, []) if owner else [], voided=r.voided, version=len(t.events)+1, fields={k:r.fields.get(k) for k in
                          ('customer_name','address','phone','problem','model','error_code')}))
    result = {'today': today, 'items': items}
    if include_history:
        result['history'] = history
    return result


def authorized(db, ticket, user, owner):
    if not ticket or (not owner and not db.scalar(select(WorkerFee.id).where(
            WorkerFee.work_id == ticket.current_work, WorkerFee.worker_id == user.id))):
        raise HTTPException(404, 'Ticket not found')


def completion_submission(ticket):
    if ticket_phase(ticket) in ('result', 'returned'):
        return next(e for e in reversed(ticket.events) if e['action'] == 'result')
    return {}


def completion_fee(db, ticket, worker_id):
    fee_id = db.scalar(select(WorkerFee.id).where(WorkerFee.work_id == ticket.current_work,
                                                 WorkerFee.worker_id == worker_id))
    if not fee_id:
        raise HTTPException(409, '派工已变更，请重新核对工单。')
    row = find_fee(db, fee_id, worker_id=worker_id, write=True)
    claim = ticket_claims(db, ticket.record_id, worker_id, with_completion=True).get(fee_id)
    if row[0].state != 'assigned' or not claim or claim['blocked']:
        raise HTTPException(409, '本单已有工费记录，请在工费账本核对。')
    return row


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
                 claimed=f.claimed_cents, amount=remaining(f) if f.state=='payable' else f.confirmed_cents, result=(f.report or {}).get('result'))
            for f,w,name in db.execute(query.order_by(WorkOrder.scheduled_on.desc()))]
    groups = ticket_claims(db, ticket.record_id, None if owner else user.id)
    claims = [row | groups.get(row['id'], {}) for row in fees if not groups.get(row['id'], {}).get('blocked')]
    source_id = db.scalar(select(Source.id).join(ServiceRecordDraft, ServiceRecordDraft.source_id == Source.id)
                          .join(ServiceRecord, ServiceRecord.draft_id == ServiceRecordDraft.id)
                          .where(ServiceRecord.id == ticket.record_id, Source.deleted_at.is_(None),
                                 source_visible_to(user.id)))
    submission = completion_submission(ticket)
    pending = submission.get('report') if owner or submission.get('actor') == user.id else None
    return {'pending_report': pending, 'source_id': source_id, 'fees':fees, 'claims':claims, 'events':[{k:e.get(k) for k in ('action','note','at','name','day','completed_on')}
            for e in ticket.events if owner or e['action']!='callback'], 'version':len(ticket.events)+1}


@router.post('/{ticket_id}/change', dependencies=[Depends(check_write)])
def change(ticket_id: UUID, payload: Change, user=Depends(current_user), db=session):
    lock_accounts(db)
    owner = scope(db,user)
    ticket = db.get(Ticket, str(ticket_id), with_for_update=True)
    authorized(db,ticket,user,owner)
    action = payload.action
    if not owner and action not in ('working','parts','result','progress'):
        raise HTTPException(403, 'Owner required')
    # Preserve request fingerprints for retries from clients predating actual completion dates.
    omitted = {key for key in ('report', 'completed_on') if getattr(payload, key) is None}
    fingerprint = digest(payload.model_dump_json(exclude=omitted))
    for event in ticket.events:
        if event['actor']==user.id and event['key']==str(payload.request_id):
            if event['digest']!=fingerprint:
                raise HTTPException(409, 'Request changed')
            return {'id':ticket.id}
    record = find_record(db,ticket.record_id,for_update=True)
    allowed = {'new':{'scheduled'}, 'scheduled':{'working','parts','progress','result','done','scheduled'},
               'working':{'parts','progress','result','done','scheduled'}, 'parts':{'working','parts','progress','result','scheduled','done'},
               'done':{'callback','correct_completion'}}
    allowed['result'] = {'done', 'returned'}
    allowed['returned'] = allowed['working']
    if record.voided or len(ticket.events)+1!=payload.version or action not in allowed[ticket_phase(ticket)] | {'device'}:
        raise HTTPException(409, 'Review the latest ticket')
    if action != 'scheduled' and (payload.workers or payload.location):
        raise HTTPException(422, 'Unexpected dispatch fields')
    if action not in ('scheduled', 'done', 'callback') and payload.day:
        raise HTTPException(422, 'Unexpected date')
    if payload.completed_on and (action not in ('result','done','correct_completion') or
                                 payload.completed_on > now().astimezone(zone).date()):
        raise HTTPException(422, '实际完工日期不能晚于今天。')
    if action == 'returned':
        ensure_permission(db,user,'service.confirm')
    if action == 'correct_completion':
        ensure_permission(db,user,'service.confirm')
        if not payload.completed_on or not payload.note:
            raise HTTPException(422, '请填写实际完工日期和更正原因。')
        if completion_date(ticket.events) == (payload.completed_on, False):
            raise HTTPException(422, '实际完工日期未变化。')
    if payload.report:
        ensure_permission(db, user, 'work_fee.report')
        if action != 'result' or payload.report.result != payload.note:
            raise HTTPException(422, 'Feedback must match the report')
        if owner or not payload.completed_on:
            raise HTTPException(409, '随单申报须由师傅填写实际完工日期。')
        deduction = payload.report.pending_deduction
        if (payload.report.worked_on != payload.completed_on or payload.report.reported_deduction_cents
                or (deduction and deduction.collection_id)):
            raise HTTPException(422, '请核对实际完工日期与自扣信息。')
        completion_fee(db, ticket, user.id)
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
    elif action in ('progress','result','returned','done','callback') and not payload.note:
        raise HTTPException(422, 'Result required')
    completed = payload.completed_on
    if action=='done':
        ensure_permission(db,user,'service.confirm')
        submission = completion_submission(ticket) if ticket_phase(ticket) == 'result' else {}
        if submission.get('report'):
            fee, work, name = completion_fee(db, ticket, submission['actor'])
            report = ReportFields.model_validate(submission['report'])
            completed = payload.completed_on or report.worked_on
            if report.pending_deduction and report.pending_deduction.occurred_on < completed:
                raise HTTPException(422, '自扣日期早于完工日期，请核对日期或退回师傅补充。')
            before = fee_state(fee)
            report_fee(fee, report.model_copy(update={'worked_on': completed}))
            fee.version += 1
            append_event(db, db.get(User, fee.worker_id), fee, before, {'action': 'report'},
                         fee_summary(fee, work, name))
        key=uuid5(payload.request_id,ticket.id)
        source=save_source(db,user,str(key),{'text':payload.note,'source_label':'工单完工结果'})
        save_supplement(db,user,record,SupplementConfirm(confirmed=True,version=record.version,
                        result=payload.note,source_id=source.id,operation_id=key))
    if action in ('done','callback'):
        ticket.callback=payload.day
    if action in ('working','parts'):
        ticket.due=None
    if action in ('progress','result','returned'):
        ticket.state='working'
        ticket.due=None
    elif action not in ('callback','device','correct_completion'):
        ticket.state=action
    ticket.events=[*ticket.events,dict(action=action, work_id=ticket.current_work, note=payload.note, actor=user.id, name=user.username,
        key=str(payload.request_id), digest=fingerprint, at=now().isoformat(), day=payload.day.isoformat() if payload.day else None,
        completed_on=completed.isoformat() if completed else None,
        **({'report': payload.report.model_dump(mode='json')} if payload.report else {}))]
    return {'id':ticket.id}
