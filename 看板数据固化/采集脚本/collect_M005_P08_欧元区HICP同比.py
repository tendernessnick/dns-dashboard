# -*- coding: utf-8 -*-
"""P08 欧元区 HICP。保留 2025 年前后旧版历史，2026 年起使用 ECOICOP v2 月表。"""
import os
import common

PID, TITLE = '08', '欧元区HICP同比'
BACKFILL = 'full_refresh'
CSV_PATH = common.dataset_csv('宏观数据-P08-欧元区HICP同比.csv')
COLUMNS = ['数据日期', '数值', '单位', '数据来源', '备注']


def backfill_history():
    # RCH_A 是年变化率。TOTAL 取全项目。期别来自数据维度，绝不从网页发布日期推算。
    series = common.estat_series('prc_hicp_minr', {
        'freq': 'M', 'geo': 'EA21', 'coicop18': 'TOTAL', 'unit': 'RCH_A',
    }, since='2026-01', with_status=True)
    if not series or min(series) != '2026-01':
        raise RuntimeError('Eurostat 新口径 HICP 序列缺失')
    records = []
    for period, (value, flag) in sorted(series.items()):
        if period > common.TODAY[:7]:
            raise ValueError('HICP 所属期超前')
        note = '欧元区21国全项目同比'
        if flag:
            note += '，状态标记 ' + str(flag)
        records.append({'数据日期': common.parse_date_label(period), '数值': f'{value:g}', '单位': '%',
                        '数据来源': 'Eurostat(prc_hicp_minr)' + (' 快报' if 'p' in str(flag).lower() else ''),
                        '备注': note})
    common.save_batch(CSV_PATH, records, COLUMNS)
    return len(records), max(series)


def run():
    try:
        count, latest = backfill_history()
        return '成功', f'Eurostat 全项目年变化率，2026年起{count}个月，至{latest}'
    except Exception as exc:
        return '失败', str(exc)


if __name__ == '__main__':
    print(common.run_collector(globals()))
