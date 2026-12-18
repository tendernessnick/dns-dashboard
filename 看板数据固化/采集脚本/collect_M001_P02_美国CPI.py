# -*- coding: utf-8 -*-
"""P02 宏观数据-美国CPI：OECD SDMX接口取美国CPI总指数并计算同比，回填2024-01至今月度。"""
import csv
import math
import re
import io
import os

import common

PID = '02'
TITLE = '美国CPI'
BACKFILL = 'latest'
CSV_PATH = common.dataset_csv('宏观数据-P02-美国CPI.csv')
COLUMNS = ['数据日期', 'CPI指数', '同比%', '单位', '数据来源', '备注']
URL = ('https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/'
       'USA.M.N.CPI.IX._T.N.?startPeriod=2023-01&format=csvfilewithlabels')


def shift_month(period, n):
    """'2026-09' 平移n个月 → '2025-09'"""
    y, m = int(period[:4]), int(period[5:7])
    t = (y * 12 + (m - 1)) + n
    return f'{t // 12:04d}-{t % 12 + 1:02d}'


def parse_prices(text):
    expected = {'REF_AREA': 'USA', 'FREQ': 'M', 'METHODOLOGY': 'N', 'MEASURE': 'CPI',
                'UNIT_MEASURE': 'IX', 'EXPENDITURE': '_T', 'ADJUSTMENT': 'N', 'BASE_PER': '2015'}
    series = {}
    for row in csv.DictReader(io.StringIO(text.lstrip('\ufeff'))):
        if not all(row.get(k) == v for k, v in expected.items()):
            raise ValueError('OECD 返回的系列、季调方式或基期不符合美国 CPI 定义')
        period = row['TIME_PERIOD']
        if not re.fullmatch(r'\d{4}-(?:0[1-9]|1[012])', period) or period > common.TODAY[:7]:
            raise ValueError('OECD 所属期异常')
        if row['OBS_VALUE'] in ('', '..'):
            continue
        value = float(row['OBS_VALUE'])
        if not math.isfinite(value) or value <= 0:
            raise ValueError('OECD 指数异常')
        if period in series and series[period] != value:
            raise ValueError(f'美国 CPI {period} 存在冲突值')
        series[period] = value
    records = []
    for period in sorted(series):
        if period < '2024-01':
            continue
        prior = shift_month(period, -12)
        prev = series.get(prior)
        yoy = f'{(series[period] / prev - 1) * 100:.2f}' if prev else ''
        records.append({'数据日期': common.parse_date_label(period), 'CPI指数': f'{series[period]:.4f}',
                        '同比%': yoy, '单位': '指数(2015=100)', '数据来源': 'OECD SDMX(美国CPI总指数)',
                        '备注': '' if prev else f'缺少{prior}同期指数，同比留空'})
    if len(records) < 12 or not any(r['同比%'] for r in records):
        raise ValueError('OECD 有效历史不足或全部缺失同比')
    return records


def run():
    try:
        records = parse_prices(common.http_get(URL, retries=2, timeout=45))
        old = {r['数据日期']: r for r in common._existing_csv(CSV_PATH, COLUMNS)}
        if any(old.get(r['数据日期'], {}).get('同比%') and not r['同比%'] for r in records):
            raise ValueError('上游去年同期基数缺失，拒绝清空既有同比')
        if old and max(old) > records[-1]['数据日期']:
            raise ValueError('OECD 返回的最新月份倒退')
        n = common.save_batch(CSV_PATH, records, COLUMNS)
        last = records[-1]
        detail = '同比' + last['同比%'] + '%' if last['同比%'] else last['备注']
        return '成功', f"{n}个月，最新{last['数据日期']} 指数={last['CPI指数']} {detail}"
    except Exception as exc:
        return '失败', str(exc)


if __name__ == '__main__':
    print(common.run_collector(globals()))
