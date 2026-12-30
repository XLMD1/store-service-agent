from datetime import date, datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text, update

from app.service_records.models import ServiceRecord
from tests.integration.test_auth import csrf, login
from tests.integration.test_inventory_opening import opening, balance, confirm
from tests.integration.test_inventory_operations import opened, inbound
from tests.integration.test_inventory_reservations import reservation_action
from tests.integration.test_service_archive import archive, draft_path
from tests.integration.test_work_fees import BASE, REPORT, WORK, decide, post, technician

URL = '/api/reports/business'


def query(client, start, end=None):
    response = client.get(URL, params={'period': 'custom', 'start': start, 'end': end or start, 'details': True})
    assert response.status_code == 200, response.text
    return response.json()


def test_owner_only_and_periods(application, opening):
    owner, _ = opening
    with TestClient(application) as worker:
        assert worker.get(URL).status_code == 401
        technician(owner, worker, 'demo-worker')
        assert worker.get(URL).status_code == 403
        assert worker.get(URL, params={'details': True}).status_code == 403
        assert worker.get(URL, params={'trend_only': True}).status_code == 403
    for params in [{'period': 'custom'}, {'start': '2026-10-01'},
                   {'period': 'custom', 'start': '2026-10-02', 'end': '2026-10-01'},
                   {'period': 'custom', 'start': '2099-01-01', 'end': '2099-01-01'}]:
        assert owner.get(URL, params=params).status_code == 422
    result = owner.get(URL).json()
    assert result['current']['unfinished']
    assert result['current']['coverage'] == 'uninitialized'
    assert result['current']['metrics']['inbound'] is None
    assert result['changes']['inbound'] is None
    assert result['changes']['archived'] == {'delta': 0, 'percent': None}


def test_short_month_and_year_boundary():
    from app.business_report import periods
    today = date(2024, 3, 31)
    assert periods('month', today)[1] == (date(2024, 2, 1), date(2024, 2, 29))
    assert periods('last_month', today)[1] == (date(2024, 1, 1), date(2024, 1, 31))
    assert periods('last7', date(2026, 1, 3))[1] == (date(2025, 12, 21), date(2025, 12, 27))


def test_snapshot_and_beijing_midnight(opened, monkeypatch):
    from app import business_report
    owner, params = opened
    for hour in (15, 16):
        occurred = {'precision': 'datetime', 'at': f'2026-10-02T{hour}:00:00+00:00'}
        assert confirm(owner, inbound(owner, {**params, 'occurred': occurred})).status_code == 200
    original = business_report.snapshot

    def checked(db):
        assert db.scalar(text('SHOW transaction_read_only')) == 'on'
        assert db.scalar(text('SHOW transaction_isolation')) == 'repeatable read'
        return original(db)

    monkeypatch.setattr(business_report, 'snapshot', checked)
    result = query(owner, '2026-10-03')
    assert result['current']['metrics']['inbound'] == result['previous']['metrics']['inbound'] == 5
    assert query(owner, '2026-09-30')['current']['coverage'] == 'before_t0'


def test_corrected_flow_and_current_balance(opened):
    client, params = opened
    receipt = confirm(client, inbound(client, params)).json()
    selected = balance(client, params)['reservations'][0]['id']
    assert confirm(client, reservation_action(client, 'reservation_pickup', selected)).status_code == 200
    for kind, fields in [('inventory_outbound', {**params, 'quantity': 2}),
                         ('inventory_correction', {'document_id': receipt['business_id'],
                                                   'new_quantity': 4, 'basis_note': '样例更正'})]:
        draft = client.post('/api/drafts', headers=csrf(client), json={'kind': kind, 'parameters': fields})
        assert confirm(client, draft.json()).status_code == 200
    report = query(client, '2026-10-02', '2026-10-03')
    m = report['current']['metrics']
    assert (m['inbound'], m['outbound'], m['pickup'], m['total_out'], m['net']) == (4, 2, 1, 3, 1)
    assert report['snapshot']['inventory'] == {'on_hand': 11, 'reserved': 2, 'available': 9}
    assert report['previous']['coverage'] == 'partial'
    assert report['changes']['inbound'] is None
    current = report['current']
    trend_data = client.get(URL, params={'period':'custom', 'start':current['start'], 'end':current['end'],
                                        'trend_only':True}).json()
    assert trend_data['details'] == {key:report['details'][key] for key in ('stock','trend')}
    assert all(value == current['metrics'][key] for key,value in trend_data['current']['metrics'].items())
    assert trend_data['current']['coverage'] == current['coverage']
    rows = report['details']['stock']
    assert sorted((r['kind'], r['quantity']) for r in rows) == [('inbound', 4), ('outbound', 2), ('pickup', 1)]
    assert report['details']['models'][0]['quantity'] == 3
    assert [r['total_out'] for r in report['details']['trend']] == [2, 1]
    assert report['details']['balances'][0]['available'] == 9
    trend = query(client, '2026-10-01', '2026-11-30')['details']['trend']
    assert len(trend) == 31 and trend[-1]['end'] == '2026-11-30'
    assert sum(point['total_out'] for point in trend) == 3
    assert sum(point['inbound'] for point in trend) == 4
    assert 'details' not in client.get(URL).json()
    assert query(client, '2026-10-03')['changes']['total_out'] == {'delta': -1, 'percent': -50}


def test_service_dates_and_voids(application, opening):
    owner, _ = opening
    for day, precision in [('2026-10-01', 'day'), ('2026-10', 'month'), ('2026-10-02', 'day')]:
        path, _ = draft_path(owner, address='虚构地址', phone='13800000000', problem='样例',
                             uncertain_fields=['repair_date'] if day == '2026-10-02' else [],
                             repair_date=day, repair_date_precision=precision)
        archive(owner, path)
    with application.state.sessions.begin() as db:
        db.execute(update(ServiceRecord).values(archived_at=datetime(2026, 10, 1, 16, tzinfo=timezone.utc)))
    result = query(owner, '2026-10-02')
    m = result['current']['metrics']
    assert (m['archived'], m['serviced'], m['imprecise_dates']) == (3, 0, 2)
    assert result['previous']['metrics']['serviced'] == 1
    assert '13800000000' not in str(result)
    assert len(result['details']['records']) == 3
    assert sum(row['imprecise_dates'] for row in result['details']['records']) == 2
    assert query(owner, '2026-10-01')['details']['records'][0]['serviced']
    with application.state.sessions.begin() as db:
        db.execute(update(ServiceRecord).values(voided=True))
    assert query(owner, '2026-10-02')['current']['metrics']['archived'] == 0


def test_shared_job_payment_and_reopen(application, opening):
    owner, _ = opening
    with TestClient(application) as a, TestClient(application) as b:
        workers = {technician(owner, a, 'demo-a'): a, technician(owner, b, 'demo-b'): b}
        job = post(owner, '/jobs', request_id=str(uuid4()), work=WORK, worker_ids=list(workers), confirmed=True)
        for fee in job.json()['fees']:
            client = workers[fee['worker_id']]
            submitted = client.put(BASE + '/' + fee['id'] + '/report', headers=csrf(client),
                                   json={'operation_id': str(uuid4()), 'version': fee['version'], 'report': REPORT})
            assert query(owner, '2026-11-11')['current']['metrics']['review_count'] == 1
            approved = decide(owner, submitted.json(), 'approve', amount_cents=6000).json()
        paid = decide(owner, approved, 'paid', occurred_on='2026-11-12', note='样例').json()
        report = query(owner, '2026-11-12')
        m = report['previous']['metrics']
        assert (m['repair'], m['confirmed_cents'], m['payable_cents'], m['paid_cents']) == (1, 12000, 6000, 0)
        assert report['current']['metrics']['paid_cents'] == report['snapshot']['payable_cents'] == 6000
        assert len(report['details']['fees']) == 1
        assert len(report['details']['outstanding']) == 1
        workers = query(owner, '2026-11-11')['details']['workers']
        assert [row['jobs'] for row in workers] == [1, 1]
        assert sum(row['confirmed_cents'] for row in workers) == 12000
        assert WORK['location'] not in str(report)
        reopened = decide(owner, paid, 'reopen', reason='样例撤销').json()
        assert query(owner, '2026-11-12')['snapshot']['payable_cents'] == 12000
        assert decide(owner, reopened, 'deducted', occurred_on='2026-11-12', note='样例').status_code == 200
        m = query(owner, '2026-11-12')['current']['metrics']
        assert (m['paid_cents'], m['deducted_cents']) == (0, 6000)
