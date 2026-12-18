# -*- coding: utf-8 -*-
"""P72 产品品类-价格带结构：读入 P66（Amazon线材榜）与 P68（Amazon手机配件榜）最新一批TOP30价格，
分箱统计各价格带占比与均价，写宽表。
分箱（左闭右开，末档为闭）：线材 <5 / 5-10 / 10-15 / 15-20 / 20-30 / 30+（美元）；
手机配件 <5 / 5-10 / 10-20 / 20-40 / 40+（美元）。
样本=当日榜内价格非空的商品；单类目有价样本<3则判失败（不编造）。
兼容历史列名“充电”，实际为手机配件样本。"""
import csv
import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

PID = 72
TITLE = '价格带结构'
BACKFILL = 'latest'
CSV = common.dataset_csv('产品品类-P72-价格带结构.csv')
P66 = common.dataset_csv('行业数据-P66-Amazon线材榜.csv')
P68 = common.dataset_csv('产品品类-P68-Amazon手机充电配件榜TOP30.csv')

BINS = {
    '线材': [('线材_5美元以下%', lambda p: p < 5),
            ('线材_5-10美元%', lambda p: 5 <= p < 10),
            ('线材_10-15美元%', lambda p: 10 <= p < 15),
            ('线材_15-20美元%', lambda p: 15 <= p < 20),
            ('线材_20-30美元%', lambda p: 20 <= p < 30),
            ('线材_30美元以上%', lambda p: p >= 30)],
    '充电': [('充电_5美元以下%', lambda p: p < 5),
            ('充电_5-10美元%', lambda p: 5 <= p < 10),
            ('充电_10-20美元%', lambda p: 10 <= p < 20),
            ('充电_20-40美元%', lambda p: 20 <= p < 40),
            ('充电_40美元以上%', lambda p: p >= 40)],
}
COLS = (['数据日期', '线材均价USD', '线材_5美元以下%', '线材_5-10美元%', '线材_10-15美元%',
         '线材_15-20美元%', '线材_20-30美元%', '线材_30美元以上%', '线材样本数',
         '充电均价USD', '充电_5美元以下%', '充电_5-10美元%', '充电_10-20美元%',
         '充电_20-40美元%', '充电_40美元以上%', '充电样本数', '单位', '数据来源', '备注'])
MIN_SAMPLE = 3


def _latest_batch(path, source_hint, on_date=None):
    """读最新批次，或复核指定历史日。仅允许同日实存的价格。"""
    if not os.path.exists(path):
        raise RuntimeError(f'缺少上游榜单 {os.path.basename(path)}（须先跑P66/P68）')
    with open(path, encoding='utf-8-sig', newline='') as f:
        rows = [r for r in csv.DictReader(f, strict=True)
                if on_date is None or r['数据日期'] == on_date]
    if not rows:
        raise RuntimeError(f'{os.path.basename(path)} 无数据行')
    snap = max(str(r.get('数据日期', '')) for r in rows)
    if datetime.date.fromisoformat(snap).isoformat() != snap or snap > common.TODAY:
        raise ValueError(f'{source_hint} 快照日期异常: {snap}')
    seen_rank, seen_asin, prices = set(), set(), []
    for r in rows:
        if str(r.get('数据日期', '')) != snap:
            continue
        rk = str(r.get('排名', '')).strip()
        if not rk.isdecimal() or not 1 <= int(rk) <= 30 or int(rk) in seen_rank:
            raise ValueError(f'{source_hint} 排名无效或重复: {rk}')
        seen_rank.add(int(rk))
        if 'ASIN' in r:
            asin = (r['ASIN'] or '').strip().upper()
            if not asin or asin in seen_asin:
                raise ValueError(f'{source_hint} ASIN缺失或重复')
            seen_asin.add(asin)
        origin = r.get('数据来源') or ''
        if snap >= '2026-12-18':
            node = '21209107011' if source_hint.startswith('P66') else '2407761011'
            if 'USD' not in origin or node not in origin:
                raise ValueError(f'{source_hint} 缺少美元币种或节点证据')
        if '回退' in origin:
            raise ValueError(f'{source_hint} 不是指定节点样本')
        v = str(r.get('价格USD', '')).strip()
        if not v:
            continue
        try:
            p = Decimal(v)
        except InvalidOperation:
            raise ValueError(f'{source_hint} 价格格式异常: 第{rk}名') from None
        if not p.is_finite() or not 0 < p < 10000:
            raise ValueError(f'{source_hint} 价格异常: 第{rk}名')
        prices.append(p)
    if seen_rank != set(range(1, len(seen_rank) + 1)):
        raise ValueError(f'{source_hint} 排名不连续')
    if not prices:
        raise RuntimeError(f'{source_hint} 快照{snap}无有效价格')
    return snap, prices


def _stats(prices, cat):
    n = len(prices)
    mean = sum(Decimal(str(p)) for p in prices) / n
    out = {'均价': mean.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP), '样本数': n}
    for name, cond in BINS[cat]:
        out[name] = round(sum(1 for p in prices if cond(p)) / n * 100, 1)
    return out


def calculate_row(cables, accessories, on_date=None):
    snap66, prices66 = _latest_batch(cables, 'P66线材榜', on_date)
    snap68, prices68 = _latest_batch(accessories, 'P68手机配件榜', on_date)
    if snap66 != snap68:
        raise ValueError(f'上游快照不同日 P66={snap66} P68={snap68}，保留上期统计')
    vals = {'数据日期': snap66, '单位': '',
            '数据来源': f'Amazon Best Sellers（P66线材、P68手机充电配件，同日快照{snap66}）',
            '备注': 'USD，左闭右开，仅计有价样本。充电列为手机充电器与电源适配器节点，含移动电源等。'}
    for cat, prices in (('线材', prices66), ('充电', prices68)):
        if len(prices) < MIN_SAMPLE:
            raise ValueError(f'{cat}有价样本不足{MIN_SAMPLE}，不写统计')
        stats = _stats(prices, cat)
        for k in ('均价', '样本数'):
            vals[cat + k + ('USD' if k == '均价' else '')] = stats[k]
        vals.update({name: stats[name] for name, _ in BINS[cat]})
    return vals


def run():
    try:
        vals = calculate_row(P66, P68)
        if vals['数据日期'] != common.TODAY:
            return '失败', f"缺少当日快照，两榜均停留在{vals['数据日期']}，保留上期统计"
        common.save_batch(CSV, [vals], COLS)
    except Exception as e:  # noqa: BLE001
        return '失败', str(e)
    return '成功', (f"{vals['数据日期']} 线材均价${vals['线材均价USD']}(n={vals['线材样本数']})，"
                  f"手机配件均价${vals['充电均价USD']}(n={vals['充电样本数']})")


if __name__ == '__main__':
    print(common.run_collector(globals()))
