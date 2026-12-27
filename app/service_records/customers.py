"""Customer matching and ownership shared by intake and archive confirmation."""
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select

from app.auth.service import digest, ensure_permission, identity
from app.catalog.models import Customer
from app.catalog.router import write_catalog
from app.catalog.schemas import CustomerCreate
from app.service_records.archive import address_key, contact_summary, find_contact, phone_key
from app.service_records.models import ServiceContact, ServiceCustomerLink
from app.work_fees.schemas import ConfirmedInput


class LinkCustomer(ConfirmedInput):
    customer_id: UUID


def check_customer_access(db, user):
    for permission in ('work_fee.manage', 'reservation.confirm', 'service.read'):
        ensure_permission(db, user, permission)


def check_link_access(db, user, contact_id):
    check_customer_access(db, user)
    find_contact(db, contact_id)
    return db.get(ServiceCustomerLink, str(contact_id))


def bind_customer(db, user, contact_id, payload):
    link = check_link_access(db, user, contact_id)
    target = str(payload.customer_id)
    if link and link.customer_id != target:
        raise HTTPException(409, 'Address already linked')
    if not link:
        customer = db.get(Customer, target, with_for_update=True)
        if customer and customer.archived:
            raise HTTPException(409, '客户已归档，请先恢复客户。')
        if not customer:
            raise HTTPException(404, 'Customer not found')
        db.add(ServiceCustomerLink(contact_id=str(contact_id), customer_id=target, actor_id=user.id))
        db.flush()
    return {'customer_id': target}


def customer_matches(db, customer_name, phone, address):
    phone = phone_key(phone)
    name, address = address_key(customer_name), address_key(address)

    def matches(n, p, a):
        return ((phone and phone_key(p) == phone) or (address and address_key(a) == address)
                or (name and address_key(n) == name))

    customers = {c.id: c for c in db.scalars(select(Customer).where(Customer.archived.is_(False)))}
    ids = {c.id for c in customers.values() if matches(c.display_name, c.phone, c.address)}
    contacts = {}
    unlinked = []
    for contact, cid in db.execute(select(ServiceContact, ServiceCustomerLink.customer_id)
            .outerjoin(ServiceCustomerLink, ServiceCustomerLink.contact_id == ServiceContact.id)
            .order_by(ServiceContact.id)):
        hit = matches(contact.name, contact.phone, contact.address)
        if cid:
            if cid not in customers:
                continue
            contacts.setdefault(cid, []).append(contact_summary(contact))
            if hit:
                ids.add(cid)
        elif hit:
            unlinked.append(contact_summary(contact))
    rows = [{'id': cid, 'name': customers[cid].display_name, 'phone': customers[cid].phone,
             'address': customers[cid].address, 'note': customers[cid].note,
             'contacts': contacts.get(cid, [])} for cid in sorted(ids)]
    return {'customers': rows, 'unlinked': unlinked, 'review': digest(repr((rows, unlinked)))}


def archive_ownership(db, user, contact):
    # Historical clerks may archive fresh records but cannot manage existing links.
    ensure_permission(db, user, 'service.confirm')
    ensure_permission(db, user, 'reservation.confirm')
    can_link = 'work_fee.manage' in identity(db, user)['permissions']
    if contact.id and not can_link:
        raise HTTPException(403, 'Owner review required')
    link = db.get(ServiceCustomerLink, contact.id) if contact.id else None
    if link:
        customer = db.get(Customer, link.customer_id, with_for_update=True)
        if customer.archived:
            raise HTTPException(409, '客户已归档，请先恢复客户。')
        return {'linked': {'id': customer.id, 'name': customer.display_name,
                           'phone': customer.phone, 'address': customer.address, 'note': customer.note}}
    matches = customer_matches(db, contact.name, contact.phone, contact.address)
    if not can_link and (matches['customers'] or matches['unlinked']):
        raise HTTPException(403, 'Owner review required')
    return {'customers': matches['customers'], 'unlinked': [
        row for row in matches['unlinked'] if row['id'] != contact.id]}


def exact_customer_ids(contact, ownership):
    name, phone = address_key(contact.name), phone_key(contact.phone)
    if not name or not phone:
        return []
    return [row['id'] for row in ownership.get('customers', [])
            if any(address_key(item.get('name')) == name and phone_key(item.get('phone')) == phone
                   and address_key(item.get('address')) == address_key(contact.address)
                   for item in [row, *row['contacts']])]


def assign_archive_customer(db, user, contact, ownership, choice, ticket_customer=None):
    target = str(choice.customer_id) if choice.customer_id else ticket_customer
    if ownership.get('linked'):
        if choice.create_customer or (target and target != ownership['linked']['id']):
            raise HTTPException(409, 'Address already linked')
        return
    if target:
        if not ticket_customer and target not in {row['id'] for row in ownership['customers']}:
            raise HTTPException(409, 'Review customer matches')
    else:
        if not choice.create_customer and (ownership['customers'] or ownership['unlinked']):
            raise HTTPException(409, 'Choose a customer or explicitly create one')
        customer = write_catalog(db, user, 'customer', Customer, CustomerCreate(
            display_name=contact.name or '称呼未知', phone=phone_key(contact.phone),
            address=contact.address, confirmed=True))
        db.add(ServiceCustomerLink(contact_id=contact.id, customer_id=customer['id'], actor_id=user.id))
        db.flush()
        return
    bind_customer(db, user, contact.id, LinkCustomer(customer_id=target, confirmed=True))
