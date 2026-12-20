from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from pydantic import Field
from app.operations.schemas import AdjustmentParameters
from app.auth.service import ensure_permission, now

from app.agent.models import AgentTaskItem
from app.auth.router import check_write, current_user, database
from app.auth.service import identity
from app.operations.models import Draft, Operation
from app.operations.schemas import Confirmation, DraftCreate, DraftUpdate
from app.operations.service import PERMISSIONS, check_actor, confirm_operation, draft_result, prepare_draft


router = APIRouter(prefix='/api')


@router.post('/drafts', status_code=201, dependencies=[Depends(check_write)])
def create_draft(payload: DraftCreate, user=Depends(current_user), db=Depends(database, scope='function')):
    return prepare_draft(db, user, payload.parameters, kind=payload.kind)


@router.get('/drafts')
def pending_drafts(manual_only: bool = False, user=Depends(current_user), db=Depends(database, scope='function')):
    permissions = identity(db, user)['permissions']
    kinds = [kind for kind, permission in PERMISSIONS.items() if permission in permissions]
    query = select(Draft)
    if manual_only:
        query = query.where(~select(AgentTaskItem.id).where(AgentTaskItem.draft_id == Draft.id).exists())
    rows = db.scalars(query.where(Draft.created_by == user.id, Draft.kind.in_(kinds),
                                         Draft.state.in_(['missing', 'ready'])).order_by(Draft.id))
    return [draft_result(db, row) for row in rows]


@router.get('/drafts/{draft_id}')
def get_draft(draft_id: UUID, user=Depends(current_user), db=Depends(database, scope='function')):
    row = db.get(Draft, str(draft_id))
    if not row:
        raise HTTPException(404, 'Draft not found')
    check_actor(db, user, row.created_by, row.kind)
    if row.state == 'deleted':
        raise HTTPException(404, 'Draft not found')
    return draft_result(db, row)


@router.patch('/drafts/{draft_id}', dependencies=[Depends(check_write)])
def edit_draft(draft_id: UUID, payload: DraftUpdate, user=Depends(current_user), db=Depends(database, scope='function')):
    # Use the same operation -> draft lock order as confirmation, including old operations.
    db.scalars(select(Operation).where(Operation.draft_id == str(draft_id)).order_by(Operation.id).with_for_update()).all()
    row = db.scalar(select(Draft).where(Draft.id == str(draft_id)).with_for_update())
    if not row:
        raise HTTPException(404, 'Draft not found')
    check_actor(db, user, row.created_by, row.kind)
    if row.version != payload.expected_version or row.state not in ('missing', 'ready'):
        raise HTTPException(409, 'Draft version changed or already submitted')
    return prepare_draft(db, user, payload.parameters, row)


@router.delete('/drafts/{draft_id}', status_code=204, dependencies=[Depends(check_write)])
def delete_draft(draft_id: UUID, expected_version: int = Query(ge=1),
                 user=Depends(current_user), db=Depends(database, scope='function')):
    operations = db.scalars(select(Operation).where(Operation.draft_id == str(draft_id))
                            .order_by(Operation.id).with_for_update()).all()
    row = db.scalar(select(Draft).where(Draft.id == str(draft_id)).with_for_update())
    if not row:
        raise HTTPException(404, 'Draft not found')
    check_actor(db, user, row.created_by, row.kind)
    if row.state == 'deleted':
        return
    if row.version != expected_version or row.state not in ('missing', 'ready'):
        raise HTTPException(409, 'Draft changed or already submitted')
    for operation in operations:
        if operation.state == 'pending':
            operation.state = 'superseded'
    row.state = 'deleted'
    row.version += 1


@router.post('/operations/{operation_id}/confirm', dependencies=[Depends(check_write)])
def confirm(operation_id: UUID, payload: Confirmation, user=Depends(current_user), db=Depends(database, scope='function')):
    return confirm_operation(db, user, operation_id, payload)


@router.get('/operations/{operation_id}')
def operation_result(operation_id: UUID, user=Depends(current_user), db=Depends(database, scope='function')):
    row = db.get(Operation, str(operation_id))
    if not row:
        raise HTTPException(404, 'Operation not found')
    draft = db.get(Draft, row.draft_id)
    check_actor(db, user, row.actor_id, draft.kind)
    return {'id': row.id, 'state': row.state, 'result': row.result}


class CountItem(AdjustmentParameters):
    account_version: int = Field(strict=True, ge=1)


class CountConfirmation(Confirmation):
    operation_id: UUID


@router.post('/stock-count/preview', dependencies=[Depends(check_write)])
def preview_count(items: list[CountItem], user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.correct')
    if not items or len({row.warehouse_id for row in items}) != 1 or len({row.model_id for row in items}) != len(items):
        raise HTTPException(422, '请在同一库房逐个型号盘点，不要重复')
    stamp = now().isoformat()
    drafts = []
    for row in sorted(items, key=lambda item: str(item.model_id)):
        params = row.model_dump(mode='json', exclude={'account_version'})
        params['occurred'] = {'precision': 'datetime', 'at': stamp}
        draft = prepare_draft(db, user, params, kind='inventory_adjustment')
        if not draft['preview'] or draft['target_versions']['account'] != row.account_version:
            raise HTTPException(409, '库存已变化或资料不完整，请重新盘点')
        drafts.append(draft)
    return drafts


@router.post('/stock-count/confirm', dependencies=[Depends(check_write)])
def confirm_count(items: list[CountConfirmation], user=Depends(current_user), db=Depends(database, scope='function')):
    ensure_permission(db, user, 'inventory.correct')
    if not items or len({row.operation_id for row in items}) != len(items):
        raise HTTPException(422, '请选择有效的盘点记录')
    receipts = []
    for row in sorted(items, key=lambda item: str(item.operation_id)):
        draft = db.get(Draft, str(row.draft_id))
        if not draft or draft.kind != 'inventory_adjustment':
            raise HTTPException(422, '只能确认盘点调整')
        receipts.append(confirm_operation(db, user, row.operation_id, row))
    return receipts
