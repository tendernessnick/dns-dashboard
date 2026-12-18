# -*- coding: utf-8 -*-
"""IDC 个人计算设备追踪。用同一版全球产品分表计算平板总量和同比。"""
import csv
import re
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from bs4 import BeautifulSoup
import common

PID = 48
TITLE = '平板出货'
BACKFILL = 'incremental_verify'
CSV = common.dataset_csv('行业数据-P48-平板.csv')
COLUMNS = ['数据日期', '出货量(百万台)', '同比%', '单位', '数据来源', '备注']
URL = 'https://www.idc.com/tech-market-trends/personal-computing-devices/'


def parse_product_table(html):
    """拒收预测表、区域表、百分比表或缺少同期的片段。列顺序不影响解析。"""
    soup = BeautifulSoup(html, 'html.parser')
    tables = [tb for tb in soup.select('table') if tb.caption and re.fullmatch(
        r'Worldwide shipments by product,\s*20\d{2}Q[1-4]\s+to\s+20\d{2}Q[1-4]\s*\(units\)',
        tb.caption.get_text(' ', strip=True), re.I)]
    if len(tables) != 1:
        raise ValueError('全球产品出货量表缺失或重复')
    table = tables[0]
    labels = [th.get_text(' ', strip=True) for th in table.select('thead th')]
    required = ('Quarter', 'Detachable Tablet', 'Slate Tablet')
    if any(labels.count(label) != 1 for label in required):
        raise ValueError('平板分项表头发生变化')
    periods = {}
    for tr in table.select('tbody tr'):
        values = [td.get_text(strip=True) for td in tr.select('th,td')]
        if len(values) != len(labels):
            raise ValueError('平板分项行宽不符')
        quarter, *cells = [values[labels.index(label)] for label in required]
        if not re.fullmatch(r'20\d{2}Q[1-4]', quarter) or quarter in periods:
            raise ValueError('季度无效或重复')
        if not all(re.fullmatch(r'(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d+)', cell) for cell in cells):
            raise ValueError('平板分项必须是台数')
        periods[quarter] = tuple(int(cell.replace(',', '')) for cell in cells)
    bounds = re.findall(r'20\d{2}Q[1-4]', table.caption.get_text())
    if not periods or [min(periods), max(periods)] != bounds:
        raise ValueError('表题与季度范围不一致')
    q = max(periods)
    prev = str(int(q[:4]) - 1) + q[4:]
    if prev not in periods:
        raise ValueError('缺上年同季，无法按同版基数计算同比')
    now, base = sum(periods[q]), sum(periods[prev])
    if not all(10_000_000 <= val <= 120_000_000 for val in (now, base)):
        raise ValueError('出货量量级异常')
    date = common.parse_date_label(q)
    if date > common.TODAY:
        raise ValueError('本季度尚未结束')
    yoy = (Decimal(now - base) * 100 / base).quantize(Decimal('.1'), rounding=ROUND_HALF_UP)
    note = (f'{q} 可拆卸式 {periods[q][0]} 台 + 板式 {periods[q][1]} 台。'
            f'{prev} 同版基数 {periods[prev][0]} + {periods[prev][1]} 台。同比使用未取整台数。')
    return dict(zip(COLUMNS, [date, round(now / 1_000_000, 3), float(yoy), '百万台',
                              'IDC Worldwide Quarterly Personal Computing Device Tracker（产品分表）', note]))


def run():
    row = parse_product_table(common.http_get(URL, encoding='utf-8', retries=1, timeout=30))
    if Path(CSV).is_file():
        with open(CSV, encoding='utf-8-sig', newline='') as stream:
            last = max((item['数据日期'] for item in csv.DictReader(stream)), default='')
        if row['数据日期'] < last:
            return '跳过', '官网季度早于已保存观测，保留原表'
    common.save_batch(CSV, [row], COLUMNS)
    common.report_pending(PID, TITLE, common.pending_quarters(CSV))
    return '成功', f'{row["数据日期"]} 全球平板 {row["出货量(百万台)"]} 百万台，同比 {row["同比%"]}%'


if __name__ == '__main__':
    print(common.run_collector(globals()))
