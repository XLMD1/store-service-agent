"""A device token identifies one browser profile, never an IP address."""
from datetime import timedelta
import secrets
import time
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import Field, SecretStr
from sqlalchemy import select, update

from app.auth.models import AccountAudit, AuthSession, Device, User, UserRole
from app.auth.router import COOKIE, session_row, account_manager, check_write, current_user, database, issue_session
from app.auth.schemas import StrictModel
from app.auth.service import (digest, hash_password, identity, lock_accounts, login_budget,
                              now, verify_password)

router = APIRouter(prefix='/api/devices')
db_scope = Depends(database, scope='function')
write = Depends(check_write)
TOKEN = '__Host-store_device'
WINDOW = timedelta(minutes=5)


def require_local(request):
    if request.scope.get('store_lan') or not request.client or request.client.host not in (
            '127.0.0.1', '::1', 'testclient'):
        raise HTTPException(403, 'Store computer required')


def device_for(request, db):
    token = request.cookies.get(TOKEN)
    if token:
        return db.scalar(select(Device).where(Device.token_hash == digest(token)))


def revoke(db, device):
    device.state = 'revoked'
    device.code_hash = None
    db.execute(update(AuthSession).where(AuthSession.device_id == device.id,
               AuthSession.revoked_at.is_(None)).values(revoked_at=now()))


def revoke_all(db, uid):
    for d in db.scalars(select(Device).where(Device.user_id == uid, Device.state != 'revoked')):
        revoke(db, d)


def mobile_login(request, response, db, user):
    found = device_for(request, db)
    if found and found.user_id == user.id and found.state == 'active':
        issue_session(request, response, db, user_id=user.id, device_id=found.id)
        return identity(db, user)
    if found and found.state == 'active':
        return JSONResponse({'detail': 'Bound to another account'}, status_code=403)
    if 'owner' not in identity(db, user)['roles'] and 'technician' not in identity(db, user)['roles']:
        return JSONResponse({'detail': 'Mobile access unavailable'}, status_code=403)
    token = secrets.token_urlsafe(40)
    code = f'{secrets.randbelow(1000000):06d}'
    agent = request.headers.get('user-agent', '')
    label = next((x for x in ('HarmonyOS', 'iPhone', 'iPad', 'Android', 'Windows') if x in agent), '浏览器')
    if found and found.state == 'pending':
        revoke(db, found)
    db.add(Device(user_id=user.id, token_hash=digest(token), code_hash=hash_password(code),
                  label=label, state='pending', created=now()))
    response.set_cookie(TOKEN, token, secure=True, httponly=True, samesite='strict',
                        max_age=365 * 86400, path='/')
    return {'pairing': code}


@router.get('/profiles')
def profiles(request: Request, db=db_scope):
    if request.scope.get('store_lan'):
        device = device_for(request, db)
        user = db.get(User, device.user_id) if device and device.state == 'active' else None
        return {'mobile': True, 'names': [user.username] if user and user.enabled else []}
    require_local(request)
    return {'mobile': False, 'names': list(db.scalars(select(User.username).where(
        User.enabled.is_(True)).order_by(User.username)))}


@router.post('/finish')
def finish(request: Request, response: Response, session=write, db=db_scope):
    if not request.scope.get('store_lan'):
        raise HTTPException(403)
    lock_accounts(db)
    d = device_for(request, db)
    if not d or d.created + WINDOW <= now() or d.state not in ('pending', 'approved'):
        raise HTTPException(410, 'Expired')
    if d.state == 'pending':
        return {'waiting': True}
    user = db.get(User, d.user_id)
    if not user.enabled:
        raise HTTPException(403)
    if 'owner' not in identity(db, user)['roles']:
        for old in db.scalars(select(Device).where(Device.user_id == user.id, Device.id != d.id)):
            revoke(db, old)
    d.state = 'active'
    session.revoked_at = now()
    issue_session(request, response, db, user_id=user.id, device_id=d.id)
    return identity(db, user)


@router.get('/personal')
def personal(request: Request, user=Depends(current_user), db=db_scope):
    if not user.draft_key:
        user = db.scalar(select(User).where(User.id == user.id).with_for_update()
                         .execution_options(populate_existing=True))
        if not user.draft_key:
            user.draft_key = secrets.token_hex(32)
    peers = request.app.state.lan.peers
    for key, seen in list(peers.items()):
        if seen < time.time()-60:
            peers.pop(key, None)
    peers[digest(request.cookies['store_session'])] = time.time()
    return dict(uid=user.id, key=user.draft_key, mobile=bool(request.scope.get('store_lan')),
                days=user.remember_days, maintenance=request.app.state.maintenance)


@router.get('')
def devices(request: Request, actor=Depends(current_user), db=db_scope):
    if 'owner' not in identity(db, actor)['roles']:
        raise HTTPException(403)
    rows = db.execute(select(Device, User.username, UserRole.role).join(User, User.id == Device.user_id)
                      .join(UserRole, UserRole.user_id == User.id).where(
                          Device.state.in_(['pending', 'approved', 'active'])).order_by(Device.created.desc()))
    # Show approved phones under 已授权 even before the phone finishes login.
    return {'items': [dict(id=d.id, user_id=d.user_id, username=name, label=d.label,
                           state='active' if d.state == 'approved' else d.state,
                           created=d.created, owner=role == 'owner')
                      for d, name, role in rows if d.state == 'active' or d.created + WINDOW > now()]}


class Approval(StrictModel):
    code: str | None = Field(None, pattern=r'^[0-9]{6}$')
    password: SecretStr
    confirmed: bool = Field(strict=True)


def reauth(request, db, actor, password):
    budget = login_budget(db, actor.username, request.client.host)
    if not budget or not verify_password(password.get_secret_value(), actor.password_hash):
        return JSONResponse({'detail': 'Password verification failed'}, status_code=403)
    budget.attempts = 0


@router.post('/{device_id}/decision', dependencies=[write])
def decision(device_id: UUID, data: Approval, request: Request, actor=Depends(account_manager), db=db_scope):
    d = db.get(Device, str(device_id), with_for_update=True)
    if not d or not data.confirmed or d.state not in ('pending', 'approved', 'active'):
        raise HTTPException(409)
    user = db.get(User, d.user_id)
    owner = 'owner' in identity(db, user)['roles']
    if owner:
        require_local(request)
    error = reauth(request, db, actor, data.password)
    if error:
        return error
    if data.code:
        if not user.enabled or d.state != 'pending' or d.created + WINDOW <= now():
            raise HTTPException(409)
        if not verify_password(data.code, d.code_hash):
            d.attempts += 1
            if d.attempts >= 5:
                revoke(db, d)
            return JSONResponse({'detail': 'Invalid pairing code'}, status_code=422)
        d.state, d.code_hash = 'approved', None
    else:
        revoke(db, d)
    db.add(AccountAudit(actor_id=actor.id, target_id=user.id, action='device',
                        changes={'device': d.id, 'state': d.state}))
    return {'state': d.state}


class Reset(StrictModel):
    password: SecretStr = Field(min_length=12, max_length=256)
    owner_password: SecretStr
    revoke_devices: bool = Field(strict=True)
    confirmed: bool = Field(strict=True)


@router.post('/reset/{uid}', dependencies=[write])
def reset(uid: UUID, data: Reset, request: Request, actor=Depends(account_manager), db=db_scope):
    if not data.password.get_secret_value().strip():
        raise HTTPException(422, 'Password cannot be blank')
    user = db.get(User, str(uid), with_for_update=True)
    if not user or not data.confirmed or identity(db, user)['roles'] != ['technician']:
        raise HTTPException(403)
    error = reauth(request, db, actor, data.owner_password)
    if error:
        return error
    replace_password(db, user, data.password.get_secret_value(), data.revoke_devices)
    db.add(AccountAudit(actor_id=actor.id, target_id=user.id, action='password_reset',
                        changes={'revoke_devices': data.revoke_devices}))
    return {'ok': True}


@router.post('/remember/{days}', dependencies=[write])
def remember(days: int, actor=Depends(account_manager), db=db_scope):
    if days not in (0, 1, 7, 30):
        raise HTTPException(422)
    actor.remember_days = days
    db.execute(update(AuthSession).where(AuthSession.user_id == actor.id,
        AuthSession.device_id.is_not(None), AuthSession.expires_at > now()+timedelta(days=days))
        .values(expires_at=now()+timedelta(days=days)))
    return {'days': days}


def replace_password(db, user, password, revoke_devices):
    user.password_hash = hash_password(password)
    db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked_at=now()))
    for d in db.scalars(select(Device).where(Device.user_id == user.id)):
        if d.state != 'revoked' and (revoke_devices or d.state != 'active'):
            revoke(db, d)


class PasswordProof(StrictModel):
    current: SecretStr = Field(min_length=1, max_length=256)
    confirmed: bool = Field(strict=True)


class ChangePassword(PasswordProof):
    password: SecretStr = Field(min_length=12, max_length=256)
    repeat: SecretStr = Field(min_length=12, max_length=256)


def verified_actor(request: Request, actor=Depends(current_user), db=db_scope):
    lock_accounts(db)
    db.refresh(actor)
    if not actor.enabled or not session_row(request, db):
        raise HTTPException(401)
    return actor


@router.post('/password', dependencies=[write])
def change_password(data: ChangePassword, request: Request, response: Response,
                    actor=Depends(verified_actor), db=db_scope):
    new = data.password.get_secret_value()
    if not data.confirmed or data.password != data.repeat or not new.strip() or data.current == data.password:
        raise HTTPException(422)
    if error := reauth(request, db, actor, data.current):
        return error
    replace_password(db, actor, new, False)
    db.add(AccountAudit(actor_id=actor.id, target_id=actor.id, action='password_change', changes={}))
    response.delete_cookie(COOKIE, path='/', secure=bool(request.scope.get('store_lan'))
                           or request.app.state.settings.cookie_secure, httponly=True, samesite='strict')
    return {'ok': True}


@router.post('/recovery-code', dependencies=[write])
def issue_recovery(data: PasswordProof, request: Request, actor=Depends(verified_actor), db=db_scope):
    require_local(request)
    if not data.confirmed or 'owner' not in identity(db, actor)['roles']:
        raise HTTPException(403)
    if error := reauth(request, db, actor, data.current):
        return error
    code = secrets.token_hex(20).upper()
    actor.recovery_hash = hash_password(code)
    db.add(AccountAudit(actor_id=actor.id, target_id=actor.id, action='recovery_issued', changes={}))
    return {'code': '-'.join(code[i:i+5] for i in range(0, len(code), 5))}


def recover_owner(db, username, code, password):
    """Called only by the elevated maintenance program, never exposed as a web route."""
    from app.auth.models import LoginThrottle
    lock_accounts(db)
    user = db.scalar(select(User).join(UserRole).where(
        User.username == username, User.enabled.is_(True), UserRole.role == 'owner').with_for_update())
    normalized = code.strip().replace('-', '').upper()
    if not user or not user.recovery_hash or not verify_password(normalized, user.recovery_hash):
        raise ValueError('账号或恢复码无效，请核对是否为最新恢复码。')
    if not 12 <= len(password) <= 256 or not password.strip() or verify_password(password, user.password_hash):
        raise ValueError('请设置 12 至 256 个字符的新密码，与原密码不同。')
    replace_password(db, user, password, True)
    user.recovery_hash = None
    db.execute(update(LoginThrottle).where(LoginThrottle.key == digest('user:' + username)).values(attempts=0))
    db.add(AccountAudit(actor_id=user.id, target_id=user.id, action='owner_recovery',
                        changes={'revoke_devices': True}))
