from io import BytesIO
from urllib.parse import quote
from decimal import Decimal

from fastapi import Response
from xlsxwriter import Workbook


def sheet_factory(book, header, title, period):
    def sheet(name, labels, widths):
        page = book.add_worksheet(name)
        page.merge_range(0, 0, 0, len(labels) - 1, f"{name}   {period}", title)
        page.set_row(0, 30)
        page.set_row(1, 24)
        page.write_row(1, 0, labels, header)
        page.freeze_panes(2, 0)
        for index, width in enumerate(widths):
            page.set_column(index, index, width)
        return page
    return sheet


def purchase_workbook(report):
    output = BytesIO()
    options = {'in_memory': True, 'strings_to_formulas': False, 'strings_to_urls': False}
    with Workbook(output, options) as book:
        header = book.add_format({'bold': True, 'font_color': 'white', 'bg_color': '#087E74', 'valign': 'vcenter'})
        money = book.add_format({'num_format': '"¥"#,##0.00'})
        title = book.add_format({'bold': True, 'font_size': 14, 'font_color': '#123D47'})

        sheet = sheet_factory(book, header, title, f"{report['start']} 至 {report['end']}")
        group = {'date': '入库日期', 'warehouse': '库房', 'model': '型号', 'supplier': '供货方'}[report['group_by']]
        summary = sheet('进货汇总', [group, '有效入库量', '已登记货款（元）', '缺单价笔数'], [32, 18, 24, 18])
        for index, row in enumerate(report['groups'], 2):
            summary.write_row(index, 0, [row['label'], row['quantity']])
            summary.write_number(index, 2, Decimal(row['amount_cents']) / 100, money)
            summary.write_number(index, 3, row['unpriced'])
        total = len(report['groups']) + 2
        summary.write_row(total, 0, ['合计', report['total_quantity']], header)
        summary.write_number(total, 2, Decimal(report['total_cents']) / 100, money)
        summary.write_number(total, 3, report['unpriced'])
        summary.merge_range(total + 2, 0, total + 2, 3, '货款按有效数量乘单价统计，缺单价的记录只计数量。')

        detail = sheet('进货明细', ['入库日期', '供货方', '库房', '型号', '原数量', '有效数量', '单价（元）',
                                '货款（元）', '到货备注', '入库单号'], [16, 26, 18, 22, 12, 12, 18, 22, 36, 40])
        for index, row in enumerate(report['documents'], 2):
            detail.write_row(index, 0, [row['day'], row['supplier'] or '未登记', row['warehouse']['name'],
                                        row['model']['name'], row['original_quantity'], row['effective_quantity']])
            if row['unit_cents'] is not None:
                detail.write_number(index, 6, Decimal(row['unit_cents']) / 100, money)
                detail.write_number(index, 7, Decimal(row['amount_cents']) / 100, money)
            else:
                detail.write_string(index, 6, '未登记')
            detail.write_row(index, 8, [row['basis_note'], row['id']])
        detail.autofilter(1, 0, len(report['documents']) + 1, 9)
    filename = f"purchases-{report['start']}-{report['end']}.xlsx"
    return Response(output.getvalue(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': f'attachment; filename="{filename}"', 'Cache-Control': 'no-store'})


def supplier_workbook(groups, start, end, supplier=None, cutoff=None):
    output = BytesIO()
    with Workbook(output, {'in_memory': True, 'strings_to_formulas': False, 'strings_to_urls': False}) as book:
        header = book.add_format({'bold': True, 'font_color': 'white', 'bg_color': '#087E74'})
        title = book.add_format({'bold': True, 'font_size': 14, 'font_color': '#123D47'})
        money = book.add_format({'num_format': '"¥"#,##0.00'})
        period = f"按入库日 {start or '不限'} 至 {end or '不限'} · 本期单据截至导出时"
        sheet = sheet_factory(book, header, title, period)
        columns = ['供货商', '入库笔数', '货款', '净已付', '本期入库还需付' if cutoff else '还需付', '待退回', '待补资料']
        if cutoff:
            columns.append('此前欠供货商')
        summary = sheet('供货商汇总', columns, [32, 14, 18, 18, 20, 18, 14, 20][:len(columns)])
        orders = sheet('入库对账', ['入库日期', '供货商', '库房', '型号', '有效数量', '单价', '货款', '净已付',
                      '还需付', '待退回', '入库单号', '到货备注'], [16, 24, 18, 20, 14, 16, 18, 18, 18, 18, 40, 36])
        log = sheet('往来明细', ['实际日期', '供货商', '业务', '金额', '方式', '备注', '登记人', '登记时间（北京）',
                    '入库单号', '操作编号', '撤销原记录'], [16, 26, 18, 16, 12, 36, 20, 24, 40, 40, 40])
        kinds = {'price': '修改资料', 'cancel': '撤销错账', 'pay': '付款', 'refund': '收到退款'}
        methods = {'bank': '转账', 'wechat': '微信', 'cash': '现金', 'other': '其他'}
        i = j = 2
        fields = ['total', 'paid', 'due', 'credit']
        for n, group in enumerate(groups, 2):
            name = group['name'] or '未登记'
            summary.write_row(n, 0, [name, len(group['orders'])])
            summary.write_row(n, 2, [Decimal(group[k])/100 for k in fields], money)
            summary.write(n, 6, group['missing'])
            if cutoff:
                summary.write_number(n, 7, Decimal(group['opening'])/100, money)
            for row in group['orders']:
                orders.write_row(i, 0, [row['day'], name, row['warehouse'], row['model'], row['quantity']])
                orders.write_row(i, 5, [Decimal(row[k])/100 if row[k] is not None else '未登记'
                                        for k in ['unit', *fields]], money)
                orders.write_row(i, 10, [row['id'], row['note']])
                i += 1
                for e in row['entries']:
                    log.write_row(j, 0, [e.get('day', e['at'][:10]), name, kinds[e['kind']]])
                    if 'amount' in e:
                        log.write_number(j, 3, Decimal(e['amount'])/100, money)
                    note = e['note']
                    if 'purchase' in e:
                        note = f"{e['purchase']['supplier']} · 单价 {e['purchase']['unit_cents']/100:.2f} 元 " + note
                    log.write_row(j, 4, [methods.get(e.get('method'), ''), note, e['actor'], e['at'][:19],
                                         row['id'], e['operation_id'], e.get('source', '')])
                    j += 1
        last = len(groups)+2
        summary.write_row(last, 0, ['合计', sum(len(g['orders']) for g in groups)], header)
        summary.write_row(last, 2, [Decimal(sum(g[k] for g in groups))/100 for k in fields], money)
        summary.write(last, 6, sum(g['missing'] for g in groups))
        summary.write(last+2, 0, '缺单价不计货款。净已付扣除退款及已撤销记录，待退回与还需付分单统计。')
        if cutoff:
            summary.write_number(last, 7, Decimal(sum(g['opening'] for g in groups))/100, money)
            summary.write(last+3, 0, f'此前欠供货商为截至 {cutoff} 的未付货款，按有效单价与数量计算，不计入本期入库还需付。')
        orders.autofilter(1, 0, i-1, 11)
        log.autofilter(1, 0, j-1, 10)
    disposition = 'attachment; filename="suppliers.xlsx"'
    if supplier:
        name = ''.join(c if c.isalnum() or c in '-_' else '_' for c in supplier[:48])
        filename = f'供货商对账-{name}-{start or "起始"}-{end or "至今"}.xlsx'
        disposition += "; filename*=UTF-8''" + quote(filename)
    return Response(output.getvalue(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': disposition})
