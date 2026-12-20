"""Read-only business questions. User text and object identities never enter the model payload."""
from datetime import date
import re
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select

from app.agent.provider import DeepSeekPlanner, ProviderUnavailable
from app.auth.models import User, UserRole
from app.auth.router import check_write, current_user
from app.auth.service import identity, now
from app.business_report import ZONE, Period, fees, inventory, local_day, periods, report_session, service, total
from app.catalog.models import ProductModel, Warehouse
from app.inventory.models import InventoryAccount as Account, InventoryDocument as Document
from app.service_records.models import ServiceRecord
from app.work_fees.models import WorkerFee as Fee

router = APIRouter()
STOCK = 'get_inventory_report'
SERVICE = 'get_service_report'
FEES = 'get_worker_fee_report'
BILL = 'get_customer_bill_report'
Tool = Literal['get_inventory_report', 'get_service_report', 'get_worker_fee_report', 'get_customer_bill_report']
DATES = {'今天': 'today', '今日': 'today', '昨天': 'yesterday', '昨日': 'yesterday',
         '最近7天': 'last7', '近7天': 'last7', '最近一周': 'last7', '近七天': 'last7',
         '这个月': 'month', '本月': 'month', '上个月': 'last_month', '上月': 'last_month'}
TOPICS = {
    STOCK: ('库存', '入库', '进货', '出库', '预留', '可售', '提货', '缺货'),
    SERVICE: ('售后', '档案', '归档', '服务记录'),
    BILL: ('应收','收款','实收','退款','预收','客户余额','预付','多付','货款','客户欠款','欠款','客户欠','客户还欠','未收'),
    FEES: ('工费', '干了多少活', '工作量', '工单', '安装', '维修', '待付', '没结', '未结', '已付', '已扣', '欠', '师傅'),
}
LABELS = {
    'inbound': '入库', 'total_out': '总出库', 'available': '当前可售', 'reserved': '当前预留',
    'on_hand': '当前在库', 'pickup': '预留提货', 'blocked': '有预留且可售为零的库房型号组合',
    'archived': '新增档案', 'serviced': '实际服务', 'imprecise_dates': '日期待核实',
    'jobs': '参与工单', 'installation': '安装工单', 'repair': '维修工单', 'review_count': '待核对申报',
    'confirmed_cents': '已确认工费', 'payable_cents': '本期工作仍待付', 'outstanding_cents': '当前全部待付',
    'charged_cents':'本期新增应收','received_cents':'本期收款含代收','refunded_cents':'本期退款',
    'due_cents':'截至期末客户还欠','advance_cents':'截至期末客户余额',
    'paid_cents': '门店已付', 'deducted_cents': '代收款已扣',
}
ADVICE = {
    'blocked': '查看当前库存与预留，核对留货需求后再安排补货。',
    'review_count': '打开待核对申报，核对实际工作和申报金额。',
    'imprecise_dates': '回查档案中的服务日期，避免漏计实际服务。',
    'outstanding_cents': '核对待付明细，区分已支付和代收款抵扣。',
    'total_out': '结合型号排名和提货记录核对出库变化。',
}


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid')


class Window(Input):
    period: Period = 'today'
    start: date | None = None
    end: date | None = None


class Context(Window):
    tools: list[Tool] = Field(min_length=1, max_length=4)
    warehouse: UUID | None = None
    model: UUID | None = None
    worker: UUID | None = None
    ranking: bool = False


class Question(Window):
    question: str = Field(default='', max_length=200)
    previous: Context | None = None


class Plan(Input):
    tools: list[Tool] = Field(min_length=1, max_length=4)
    focus: list[str] = Field(default_factory=list, max_length=4)


class Highlights(Input):
    highlights: list[str] = Field(min_length=1, max_length=4)
    checks: list[str] = Field(default_factory=list, max_length=3)


class Clarify(Exception):
    pass


def resolve(db, payload):
    text = re.sub(r'[\s，。？！、,?!]+', '', payload.question).lower()
    if not text:
        return Context(**payload.model_dump(include=set(Window.model_fields)), tools=list(TOPICS)), {}, []
    if re.search('利润|营业额|收入|销售额|成本', text):
        raise Clarify('没有完整的销售和成本记录，无法计算营收或利润。')
    prior = payload.previous
    if prior and len(set(prior.tools)) != len(prior.tools):
        raise Clarify('请清空筛选条件后再查询。')
    window = (prior or payload).model_dump(include=set(Window.model_fields))
    dates = [key for key in DATES if key in text]
    if len(dates) > 1:
        raise Clarify('请指定一个时间段，报表会自动提供上期对比。')
    if dates:
        comparing = prior and prior.period == 'month' and DATES[dates[0]] == 'last_month' and (
            '相比' in text or '对比' in text)
        if not comparing:
            window = {'period': DATES[dates[0]]}
        text = text.replace(dates[0], '')
    reset_scope = '全部' in text or '全店' in text
    catalog = {
        'warehouse': db.execute(select(Warehouse.id, Warehouse.name)).all(),
        'model': db.execute(select(ProductModel.id, ProductModel.name)).all(),
        'worker': db.execute(select(User.id, User.username).join(UserRole).where(UserRole.role == 'technician')).all(),
    }
    candidates = [(name.lower().replace(' ', ''), key, uid) for key, rows in catalog.items()
                  for uid, name in rows if name.strip()]
    found = {}
    for name, key, uid in sorted(candidates, key=lambda r: -len(r[0])):
        if name in text:
            if key in found or sum(item[0] == name for item in candidates) > 1:
                raise Clarify('匹配到多个对象，请一次指定一个明确的库房、型号或师傅。')
            found[key] = uid
            text = text.replace(name, '')
    ranking = '最多' in text or '排名' in text
    overview = any(word in text for word in ('业务', '经营', '异常', '概览'))
    topics = [word for words in TOPICS.values() for word in words if word in text]
    if '欠款' in topics or '客户欠' in topics or '客户还欠' in topics:
        topics = [word for word in topics if word != '欠']
    signals = [tool for tool, words in TOPICS.items() if any(word in topics for word in words)]
    if ranking and ('型号' not in text or '出库' not in text):
        raise Clarify('目前支持按出库量查看型号排名，请问“哪个型号出库最多”。')
    words = [word for group in TOPICS.values() for word in group] + [
        '客户', '业务', '经营', '概览', '异常', '分析', '统计', '对比', '相比', '上期', '变化', '情况', '多少',
        '怎么样', '有哪些', '帮我', '查一下', '看看', '只看', '还有', '有', '几个', '几单', '几台', '多少钱',
        '多少活', '哪个', '型号', '最多', '排名', '全部', '全店', '门店', '怎么', '请', '的', '呢', '吗',
        '和', '了', '还', '钱', '查', '看', '单', '台', '件', '比', '与', '总共', '一共', '最近',
        '记录', '新增', '需要', '注意', '未付', '待核对', '请问', '给我', '多少笔', '多少条', '做了',
        '帮忙', '增加', '减少', '结清', '多少单', '多少件', '多少台', '没付', '现在', '多少次']
    for word in sorted(words, key=len, reverse=True):
        text = text.replace(word, '')
    if text:
        raise Clarify('有未识别的内容，未发送给模型。请用已登记的完整名称和报表指标，自选日期请在上方设置。')
    tools = list(TOPICS) if overview else signals
    if not tools:
        if 'worker' in found:
            tools = [FEES]
        elif 'warehouse' in found or 'model' in found:
            tools = [STOCK]
        elif prior and (dates or any(k in payload.question for k in ('上期', '对比', '全店', '全部'))):
            tools = prior.tools
        else:
            raise Clarify('请说明要查库存、售后、客户账款还是工费。')
    ranking = ranking or bool(prior and prior.ranking and not signals and not overview and STOCK in tools)
    names = {}
    for key, compatible in [('worker', FEES in tools), ('warehouse', STOCK in tools),
                            ('model', STOCK in tools or SERVICE in tools)]:
        if key in found and not compatible:
            raise Clarify('该对象不适用于所选指标，请分开查询。')
        if compatible and not overview:
            uid = found.get(key) or (str(getattr(prior, key)) if not reset_scope and prior and getattr(prior, key) else None)
            if uid:
                label = dict(catalog[key]).get(uid)
                if label is None:
                    raise Clarify('之前的筛选条件已失效，请清空后重新提问。')
                names[key] = label
                found[key] = uid
    if overview and found:
        raise Clarify('经营概览按全店统计，指定对象时请说明具体指标。')
    hints = ['经营概览'] if overview else topics or [TOPICS[t][0] for t in tools]
    return Context(**window, tools=tools, ranking=ranking, **found), names, hints


def fact(key, value, previous=None, **extra):
    return {'id': key, 'label': LABELS.get(key, key), 'value': value, 'previous': previous, **extra}


def get_inventory_report(db, ctx, names, current, previous):
    filters = []
    combinations = 1
    for uid, field, table in [(ctx.model, Account.model_id, ProductModel), (ctx.warehouse, Account.warehouse_id, Warehouse)]:
        if uid:
            filters.append(field == str(uid))
        else:
            combinations *= db.scalar(select(func.count()).select_from(table))
    status, values = inventory(db, *current, combinations, filters)
    before, old = inventory(db, *previous, combinations, filters)
    comparable = status == before == 'covered'
    results = [fact(k, values[k], old[k] if comparable else None, coverage=status)
               for k in ('inbound', 'total_out', 'pickup')]
    balances = db.execute(select(func.sum(Account.on_hand), func.sum(Account.reserved),
        func.count().filter((Account.on_hand == Account.reserved) & (Account.reserved > 0))).where(*filters)).one()
    on_hand, reserved, blocked = balances
    if on_hand is not None:
        results.extend([fact('on_hand', on_hand), fact('reserved', reserved),
                        fact('available', on_hand - reserved), fact('blocked', blocked)])
    day = func.coalesce(Document.occurred_date, local_day(Document.occurred_at))
    qty = Document.effective_quantity
    this = total(qty, day.between(*current))
    last = total(qty, day.between(*previous))
    grouped = (select(ProductModel.name, this.label('qty'), last.label('prior')).select_from(Document)
               .join(Account, Document.account_id == Account.id).join(ProductModel, ProductModel.id == Account.model_id)
               .where(*filters, Document.kind.in_(['outbound', 'pickup']), day.between(previous[0], current[1]))
               .group_by(ProductModel.id, ProductModel.name))
    if ctx.ranking:
        top = db.execute(grouped.having(this > 0).order_by(this.desc()).fetch(1, with_ties=True)).all()
        for row in top:
            results.append(fact('top_model', row.qty, row.prior if comparable else None, coverage=status,
                                name=row.name, label_text='出库最多'))
    if comparable:
        row = db.execute(grouped.having(this != last).order_by(func.abs(this - last).desc(), ProductModel.name).limit(1)).first()
        if row:
            results.append(fact('contributor', row.qty, row.prior, name=row.name, label_text='出库变化最大'))
    return results


def get_service_report(db, ctx, names, current, previous):
    filters = [ServiceRecord.fields['model'].astext == names['model']] if ctx.model else []
    values, old = [service(db, *period, filters) for period in (current, previous)]
    return [fact(k, v, old[k]) for k, v in values.items()]


def get_worker_fee_report(db, ctx, names, current, previous):
    filters = [Fee.worker_id == str(ctx.worker)] if ctx.worker else []
    values, old = [fees(db, *period, filters) for period in (current, previous)]
    from app.business_report import outstanding_amount
    outstanding = outstanding_amount(db, filters)
    return [fact(k, v, old[k]) for k, v in values.items()] + [fact('outstanding_cents', outstanding)]


def get_customer_bill_report(db, ctx, names, current, previous):
    from app.billing import customer_metrics
    values, old = [customer_metrics(db,*period) for period in (current,previous)]
    return [fact(k,v,old[k]) for k,v in values.items()]


TOOLS = {BILL: get_customer_bill_report, STOCK: get_inventory_report, SERVICE: get_service_report, FEES: get_worker_fee_report}


def authorize(db, request):
    check_write(request, db)
    user = current_user(request, db)
    if 'owner' not in identity(db, user)['roles']:
        raise HTTPException(403, 'Owner required')
    return user.id


@router.post('/api/reports/analysis')
def analyze(payload: Question, request: Request):
    state = request.app.state
    with state.sessions.begin() as db:
        actor = authorize(db, request)
        try:
            ctx, names, hints = resolve(db, payload)
        except Clarify as exc:
            return {'source': 'clarify', 'message': str(exc)}
    stamp = now().astimezone(ZONE)
    current, previous = periods(ctx.period, stamp.date(), ctx.start, ctx.end)
    provider = DeepSeekPlanner(state.settings.deepseek_settings_file)
    summary = not hints
    source = 'local'
    highlights = []
    tools = ctx.tools
    if not summary:
        try:
            answer, _ = provider.complete_json(
                '根据 topics 选择必要的只读工具，每种一次。库存、型号出库走 inventory，售后档案走 service，'
                '安装维修工单和工费走 worker_fee，客户账款走 customer_bill，经营概览用全部。按问题选择最多4个相关指标的英文键。'
                '只输出 JSON {"tools":["工具全名"],"focus":["指标键"]}。',
                {'allowed': list(TOOLS), 'topics': hints, 'metrics': LABELS, 'period': ctx.period,
                 'ranking': ctx.ranking, 'filters': sorted(names)})
            plan = Plan.model_validate_json(answer)
            if sorted(plan.tools) == sorted(tools) and len(set(plan.focus)) == len(plan.focus):
                tools = plan.tools
                highlights = plan.focus
                source = 'deepseek'
        except (ProviderUnavailable, ValidationError):
            pass
    with state.sessions.begin() as db:
        report_session(db)
        if authorize(db, request) != actor:
            raise HTTPException(403, 'Account changed')
        if not summary and resolve_again(db, payload) != (ctx, names, hints):
            return {'source': 'clarify', 'message': '筛选对象发生变化，请重新查询。'}
        facts = [row for tool in tools for row in TOOLS[tool](db, ctx, names, current, previous)]
    if not set(highlights) <= {r['id'] for r in facts if r['id'] in LABELS}:
        source, highlights = 'local', []
    checks = [r['id'] for r in facts if r['id'] in ADVICE and r['value']]
    if summary:
        safe = [{k: row[k] for k in ('id', 'value', 'previous')} for row in facts
                if row['id'] in LABELS and row['value'] is not None and row.get('coverage', 'covered') == 'covered']
        try:
            allowed = {r['id'] for r in safe}
            options = {key: ADVICE[key] for key in checks if key in allowed}
            answer, _ = provider.complete_json(
                '你是门店经营分析员。按相对变化、待付、待核对、缺货的重要性挑选1到4个指标。'
                '从 options 挑选最值得先核对的0到3项，选项为空时返回空数组。只输出 JSON '
                '{"highlights":["指标id"],"checks":["选项键"]}。不重复，不补充原因或数值。'
                'unfinished 表示今日未结束，不能据此判断下滑。金额单位分，previous 为空时不可比较。',
                {'facts': safe, 'options': options, 'unfinished': current[1] == stamp.date()})
            selection = Highlights.model_validate_json(answer)
            chosen = selection.highlights
            if (len(set(chosen)) == len(chosen) and set(chosen) <= allowed and
                    len(set(selection.checks)) == len(selection.checks) and set(selection.checks) <= options.keys()):
                source, highlights = 'deepseek', chosen
                checks = list(dict.fromkeys(selection.checks + checks))
        except (ProviderUnavailable, ValidationError):
            pass
        with state.sessions.begin() as db:
            if authorize(db, request) != actor:
                raise HTTPException(403, 'Account changed')
    if not highlights:
        highlights = [r['id'] for r in facts if r['id'] in LABELS and r['value']][:4]
    if ctx.worker:
        highlights = list(dict.fromkeys(['jobs', 'payable_cents', 'outstanding_cents', *highlights]))
    advice = [ADVICE[key] for key in checks]
    return {'source': source, 'tools': tools, 'context': ctx, 'names': names, 'facts': facts,
            'current': current, 'previous': previous, 'unfinished': current[1] == stamp.date(),
            'highlights': highlights, 'advice': advice, 'queried_at': stamp}


def resolve_again(db, payload):
    try:
        return resolve(db, payload)
    except Clarify:
        return None
