# -*- coding: utf-8 -*-
"""按 Counterpoint 全球智能手机出货份额表取同一季度的五个品牌与其他。"""
import csv
from pathlib import Path
import re

from bs4 import BeautifulSoup
import common

PID = 49
TITLE = '全球智能手机品牌出货份额'
BACKFILL = 'incremental_verify'
URL = 'https://www.counterpointresearch.com/en/insights/global-smartphone-share'
CSV = common.dataset_csv('行业数据-P49-手机品牌份额.csv')
COLUMNS = ['数据日期', '三星%', '苹果%', '小米%', 'vivo%', 'OPPO%', '其他%', '单位', '数据来源', '备注']
BRANDS = ('samsung', 'apple', 'xiaomi', 'vivo', 'oppo', 'others')


def share_record(period, shares):
    if not re.fullmatch(r'20\d{2}Q[1-4]', period) or set(shares) != set(BRANDS):
        raise ValueError('季度或品牌口径不完整，保留旧快照')
    values = [float(shares[b]) for b in BRANDS]
    if not all(0 < v < 60 for v in values) or abs(sum(values) - 100) > 2:
        raise ValueError('份额量级或合计异常')
    date = common.parse_date_label(period)
    if date > common.TODAY:
        raise ValueError('本季度尚未结束')
    note = f'{period} 全球智能手机出货量份额，按原表保留取整差异。'
    return dict(zip(COLUMNS, [date, *values, '%', 'Counterpoint Research', note]))


def parse_shares(html):
    soup = BeautifulSoup(html, 'html.parser')
    candidates = {}
    for table in soup.select('table'):
        rows = [[c.get_text(' ', strip=True) for c in tr.select('td,th')] for tr in table.select('tr')]
        if not rows or not rows[0]:
            continue
        heading = table.find_previous(['h2', 'h3', 'h4', 'strong', 'p'])
        context = ' '.join([rows[0][0], heading.get_text(' ', strip=True) if heading else ''])
        if not re.search(r'Global Smartphone (?:Shipments? )?Market Share', context, re.I):
            continue
        for i, cell in enumerate(rows[0][1:], 1):
            match = re.fullmatch(r'Q([1-4])\s*(20\d{2})', cell, re.I)
            year_first = re.fullmatch(r'(20\d{2})\s*Q([1-4])', cell, re.I)
            if not match and not year_first:
                continue
            period = match[2] + 'Q' + match[1] if match else year_first[1] + 'Q' + year_first[2]
            # 原页按发布期叠放多张表，较早版本的对比列不得覆盖当前表。
            if period in candidates:
                continue
            values = candidates[period] = {}
            for row in rows[1:]:
                if len(row) <= i:
                    continue
                brand = row[0].strip(' *').lower()
                if brand not in BRANDS:
                    continue
                if brand in values:
                    raise ValueError('重复品牌行')
                value = re.fullmatch(r'(\d+(?:\.\d+)?)\s*%', row[i])
                if value:
                    values[brand] = float(value[1])
    if not candidates:
        raise ValueError('未找到全球手机份额表')
    return share_record(max(candidates), candidates[max(candidates)])


def save_share(row):
    if Path(CSV).is_file():
        with open(CSV, encoding='utf-8-sig', newline='') as stream:
            last = max((item['数据日期'] for item in csv.DictReader(stream)), default='')
        if row['数据日期'] < last:
            return '跳过', '来源季度早于已有记录，已保留原表'
    common.save_batch(CSV, [row], COLUMNS)
    return '成功', f'{row["数据日期"]} 五个品牌与其他份额均已核对'


def run():
    return save_share(parse_shares(common.http_get(URL, retries=1, timeout=30)))


if __name__ == '__main__':
    print(common.run_collector(globals()))
