# -*- coding: utf-8 -*-
"""P69 美国电子及家电零售店月度销售额。仅采纳 FRED RSEAS 官方同序列。"""
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=RSEAS'
PID, TITLE = 69, '美国电子及家电零售店销售额'
CSV = common.dataset_csv('行业数据-P69-美国电子及家电商店零售额.csv')
COLUMNS = ['数据日期', '数值', '单位', '数据来源', '备注']
BACKFILL_MONTHS = 24


def _fetch_fred(retries=2):
    """直连FRED，偶发超时多重试（common.http_get显式直连，免疫系统代理）"""
    last = None
    for i in range(retries):
        try:
            txt = common.http_get(CSV_URL, retries=0, timeout=30)
            if txt.lstrip('\ufeff').splitlines()[0].strip() == 'observation_date,RSEAS':
                return txt, '直连'
            last = RuntimeError(f'HTTP异常响应(前100字符): {txt[:60]}')
        except Exception as e:  # noqa: BLE001
            last = e
        time.sleep(3)
    raise RuntimeError(f'直连FRED失败: {last}')


def _fetch_fred_api():
    """备用1：FRED官方API（api.stlouisfed.org，需免费key，见_keys.py）。
    与fredgraph.csv同一序列RSEAS同源同口径；返回[(date, value)]升序。"""
    import json as _json
    FRED_API_KEY = common.get_secret('FRED_API_KEY', required=True)
    api = ('https://api.stlouisfed.org/fred/series/observations?series_id=RSEAS'
           f'&api_key={FRED_API_KEY}&file_type=json&sort_order=desc&limit=36')
    try:
        d = _json.loads(common.http_get(api, retries=1, timeout=30))
    except Exception as e:
        raise RuntimeError(str(e).replace(FRED_API_KEY, '[已隐藏]')) from None
    obs = d.get('observations') or []
    if d.get('error_code') or not obs:
        raise RuntimeError(f'FRED API异常: {str(d.get("error_message"))[:80]}')
    rows = []
    for o in obs:
        v = str(o.get('value', '')).strip()
        if v in ('.', ''):
            continue
        try:
            rows.append((o['date'], float(v)))
        except (KeyError, ValueError):
            continue
    rows.reverse()  # desc→asc
    if len(rows) < BACKFILL_MONTHS:
        raise RuntimeError(f'API有效月份数不足: {len(rows)}')
    return rows, 'FRED官方API'


def run():
    rows, how = None, ''
    try:  # 主：fredgraph.csv直连
        text, how = _fetch_fred()
        rows = []
        for line in text.strip().splitlines():
            parts = line.split(',')
            if len(parts) != 2 or parts[0] == 'observation_date':
                continue
            if not re.match(r'^\d{4}-\d{2}-\d{2}$', parts[0]):
                continue
            v = parts[1].strip()
            if v in ('.', ''):
                continue
            try:
                rows.append((parts[0], float(v)))
            except ValueError:
                continue
        if len(rows) < BACKFILL_MONTHS:
            return '失败', f'RSEAS有效月份数不足: {len(rows)}'
    except Exception as e1:  # noqa: BLE001
        try:  # 备1：FRED官方API（2026-11-05新增，key见_keys.py）
            rows, how = _fetch_fred_api()
        except Exception as e2:  # noqa: BLE001
            return '失败', f'FRED CSV/API 均不可用: {type(e1).__name__}, {type(e2).__name__}'
    rows = sorted(rows)[-BACKFILL_MONTHS:]
    note = f'美国电子及家电零售店销售额（月度季调，{how}）'
    # v18.8：量级校验提前到落库之前（旧顺序先写24行再验，异常值已固化才报失败）
    last_d, last_v = rows[-1]
    if not (5000 <= last_v <= 20000):
        return '失败', f'最新值量级异常: {last_v}（未写库）'
    batch = [{'数据日期': common.parse_date_label(d[:7]), '数值': v,
              '单位': '百万美元', '数据来源': 'FRED (St. Louis Fed) RSEAS', '备注': note}
             for d, v in rows]
    common.save_batch(CSV, batch, COLUMNS)
    detail = f'回填{len(rows)}个月，最新{last_d[:7]}={last_v:g}百万美元（{how}）'
    return '成功', detail


if __name__ == '__main__':
    print(common.run_collector(globals()))