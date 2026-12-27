from collections import Counter
from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO

from fastapi import Response
from xlsxwriter import Workbook

from app.inventory.purchase_export import sheet_factory


def _work_items(book, sheet, rows, details, header, money):
    page = sheet('逐单工费', ['日期', '在哪干的什么活', '工费（元）', '师傅已自扣（元）',
                          '门店已付款（元）', '还需支付（元）', '结算状态'], [16, 45, 16, 19, 19, 18, 15])
    page.activate()
    page.set_landscape()
    page.fit_to_pages(1, 0)
    page.repeat_rows(0, 1)
    text = book.add_format({'text_wrap': True, 'valign': 'vcenter'})
    group = book.add_format({'bold': True, 'bg_color': '#E4F5F1', 'font_color': '#075D55'})
    index = 2
    totals = [0] * 4
    for row in rows:
        events = details.get(row['id'], [])
        items = [e for e in events if e['label'] == '确认工费']
        if not items:
            continue
        settled = Counter()
        for event in events:
            settled[event['id'], event['label']] += event['amount']
        subtotal = [0] * 4
        page.merge_range(index, 0, index, 6, '师傅 · ' + row['name'], group)
        index += 1
        for item in reversed(items):
            page.write(index, 0, item['day'])
            page.write(index, 1, item['actual_work'], text)
            deducted = settled[item['id'], '抵扣工费']
            paid = settled[item['id'], '支付工费']
            due = item['amount'] - deducted - paid
            amounts = [item['amount'], deducted, paid, due]
            for i, amount in enumerate(amounts):
                subtotal[i] += amount
                totals[i] += amount
            page.write_row(index, 2, [Decimal(v) / 100 for v in amounts], money)
            status = '已结清' if due == 0 else ('部分结算' if paid or deducted else '未结算')
            page.write(index, 6, status)
            index += 1
        page.write(index, 1, row['name'] + '小计', group)
        page.write_row(index, 2, [Decimal(v) / 100 for v in subtotal], money)
        index += 1
    if index == 2:
        page.merge_range(index, 0, index, 6, '所选工作日期内没有已确认工费。', group)
        index += 1
    page.merge_range(index, 0, index, 1, '工费合计', header)
    page.write_row(index, 2, [Decimal(v) / 100 for v in totals], money)


def period_workbook(scope, start, end, rows, details, person_id=None, business=None, orders=None):
    customers = scope == 'customers'
    person = '客户' if customers else '师傅'
    title = '客户' if customers else '工费'
    columns = (dict(opening='此前客户欠款', charged_cents='新增账款', received_cents='已收金额',
                    refunded_cents='退款', due='客户还欠', advance='客户余额（含预付款）') if customers else
               dict(opening='此前欠师傅', confirmed='已确认工费', paid='已付工费', deducted='已抵扣工费', due='还需付给师傅'))
    business_name = {'goods':'要货货款', 'installation':'安装收费', 'repair':'维修收费'}.get(business)
    if business:
        columns = dict(opening='此前客户欠款', charged_cents='新增账款', applied_net='本期净抵账', due='客户还欠')
    output = BytesIO()
    with Workbook(output, {'in_memory': True, 'strings_to_formulas': False, 'strings_to_urls': False}) as book:
        header = book.add_format({'bold': True, 'font_color': 'white', 'bg_color': '#087E74'})
        heading = book.add_format({'bold': True, 'font_size': 14, 'font_color': '#123D47'})
        money = book.add_format({'num_format': '"¥"#,##0.00;[Red]-"¥"#,##0.00'})
        period = f'{start} 至 {end}'
        sheet = sheet_factory(book, header, heading, f'{business_name} · {period}' if business else period)
        summary = sheet(title+'汇总', [person, *columns.values(), '期间笔数', person+'编号'],
                        [24, *[22]*len(columns), 14, 40])
        log = sheet(title+'明细', ['日期', person, '业务', '金额（元）', '方式', '业务说明', '备注',
                    person+'编号', '账目编号' if customers else '工费编号', '关联单号' if customers else '工作单号'],
                    [16, 24, 20, 18, 12, 44, 40, 40, 40, 40])
        if not customers:
            _work_items(book, sheet, rows, details, header, money)
        if business:
            items = sheet('逐单对账', ['客户', '原单', *columns.values(), '单号'], [22, 58, 20, 18, 18, 18, 40])
            line = 2
            for row in rows:
                for group in orders[row['id']]:
                    items.write_row(line, 0, [row['name'], group['title']])
                    items.write_row(line, 2, [Decimal(group[k])/100 for k in
                                    ('previous_due', 'charged_cents', 'applied_net', 'due')], money)
                    items.write(line, 6, group['id'])
                    line += 1
            items.autofilter(1, 0, line-1, 6)
        index = 2
        for n, row in enumerate(rows, 2):
            events = details.get(row['id'], [])
            summary.write(n, 0, row['name'])
            summary.write_row(n, 1, [Decimal(row[k])/100 for k in columns], money)
            summary.write_row(n, len(columns)+1, [len(events), row['id']])
            for event in events:
                log.write_row(index, 0, [event['day'], row['name'], event['label']])
                log.write_number(index, 3, Decimal(event['amount'])/100, money)
                log.write_row(index, 4, [event['method'], event['context'], event['note'],
                                         row['id'], event['id'], event['source']])
                index += 1
        last = len(rows)+2
        summary.write(last, 0, '合计', header)
        summary.write_row(last, 1, [Decimal(sum(r[k] for r in rows))/100 for k in columns], money)
        summary.write(last, len(columns)+1, index-2)
        summary.write(last+2, 0, '本期净抵账为分配到所选业务的抵账净变化，含余额抵扣和撤销。跨单分摊见逐单对账，实际收付见全部业务。'
                      if business else '此前客户欠款含本期补录的历史欠款，负数表示客户有余额。退货或减免从新增账款中扣减。撤销记录按负数列示。'
                      if customers else '工费按工作日计入，付款及抵扣按实际日期逐笔列示。')
        if start > date.min:
            cutoff = start - timedelta(days=1)
            summary.write(last+3, 0, f'此前客户欠款为截至 {cutoff} 的未结款项。'
                          if customers else f'此前欠师傅为截至 {cutoff} 未结清的工费。')
        summary.autofilter(1, 0, last-1, len(columns)+2)
        log.autofilter(1, 0, index-1, 9)
    prefix = f'{scope}-{person_id[:8]}' if person_id else scope
    if business:
        prefix += '-' + business
    return Response(output.getvalue(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': f'attachment; filename="{prefix}-{start}-{end}.xlsx"'})
