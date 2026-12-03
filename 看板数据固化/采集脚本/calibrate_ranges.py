# -*- coding: utf-8 -*-
"""合理区间（合理区间）自动体检与校准建议工具（v21，纯只读不改生产CSV）：
扫描 看板数据固化/CSV数据/*.csv 历史分布，对比 词条注册表.csv「合理区间」配置，识别：
  1) 历史已触界/越界（极易在未来正常波动时误杀，如曾发生的宏观6词条误拒）
  2) 边界余量过窄（距历史极值 < 15% 跨度）
  3) 在板数值序列缺失合理区间（自动按历史分布给出保守建议草案，供人工审定）

用法：
  python 看板数据固化/采集脚本/calibrate_ranges.py
  python 看板数据固化/采集脚本/calibrate_ranges.py --out 看板数据固化/_区间体检报告.md
"""
import argparse
import csv
import glob
import math
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent  # 看板数据固化/
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import common


def _percentile(sorted_vals, p):
    if not sorted_vals:
        return None
    k = (len(sorted_vals) - 1) * p
    lo = int(math.floor(k))
    hi = int(math.ceil(k))
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def _suggest_bounds(vals):
    """基于历史样本分布给出保守的 [拒]/[疑] 建议区间字符串。"""
    lo, hi = min(vals), max(vals)
    span = max(hi - lo, abs(hi) * 0.2, 1.0)
    # 全部非负且远大于0的价格/指数序列，下界不低于0
    non_neg = lo >= 0
    sus_lo = round(max(0.0, lo - span * 0.25) if non_neg else (lo - span * 0.25), 3)
    sus_hi = round(hi + span * 0.25, 3)
    rej_lo = round(max(0.0, lo - span * 0.80) if non_neg else (lo - span * 0.80), 3)
    rej_hi = round(hi + span * 0.80, 3)
    return f'[拒]{rej_lo:g}~{rej_hi:g};[疑]{sus_lo:g}~{sus_hi:g}'


def audit_ranges(base_dir=None):
    """扫描全库台账并返回结构化体检结果 dict。"""
    bdir = Path(base_dir or BASE)
    reg_fp = bdir / '词条注册表.csv'
    csv_dir = bdir / 'CSV数据'
    common._RANGE_CACHE = None
    reg_rows = {}
    with reg_fp.open(encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            pid = (r.get('P号') or '').strip()
            if pid:
                reg_rows[pid] = r

    # 独立解析合理区间规格（不依赖全局路径缓存，支持单测注入目录）
    range_map = {}
    for pid, r in reg_rows.items():
        spec = (r.get('合理区间') or '').strip()
        if not spec:
            continue
        segs = []
        for part in spec.split(';'):
            part = part.strip()
            if not part:
                continue
            mode = '疑'
            m = re.match(r'^\[(拒|疑)\](.*)$', part)
            if m:
                mode, part = m.group(1), m.group(2).strip()
            col = '*'
            if '=' in part:
                col, part = part.split('=', 1)
                col, part = col.strip(), part.strip()
            lohi = part.split('~')
            lo = float(lohi[0]) if lohi and lohi[0].strip() != '' else None
            hi = float(lohi[1]) if len(lohi) > 1 and lohi[1].strip() != '' else None
            segs.append((mode, col, lo, hi))
        if segs:
            range_map[pid] = segs

    violations = []
    tight = []
    missing = []
    checked_series = 0

    for fp in sorted(csv_dir.glob('*.csv')):
        m = re.search(r'-P(\d+)-', fp.name)
        if not m:
            continue
        pid = f'P{int(m.group(1))}'
        reg = reg_rows.get(pid) or {}
        if (reg.get('主键类型') or '').strip() == '联合主键':
            continue  # 横截面快照/公告类跳过时间序列包络体检
        title = (reg.get('词条') or fp.stem).strip()
        status = (reg.get('状态') or '').strip()
        with fp.open(encoding='utf-8-sig', newline='') as f:
            reader = csv.DictReader(f)
            cols = reader.fieldnames or []
            rows = list(reader)
        if not rows:
            continue

        segs = range_map.get(pid, [])
        for col in cols:
            if col in common.SKIP_CHECK_COLS or col == '数据日期':
                continue
            vals = []
            for r in rows:
                s = str(r.get(col) or '').replace(',', '').strip()
                if not s:
                    continue
                try:
                    v = float(s)
                    if math.isfinite(v):
                        vals.append(v)
                except ValueError:
                    continue
            if len(vals) < 6:
                continue
            checked_series += 1
            vals.sort()
            vmin, vmax = vals[0], vals[-1]
            span = vmax - vmin
            if not segs:
                if status == '在板' and len(vals) >= 10:
                    missing.append({
                        'pid': pid, 'title': title, 'col': col, 'n': len(vals),
                        'min': vmin, 'max': vmax, 'suggested': _suggest_bounds(vals),
                    })
                continue

            has_col_specific = any(sc == col for _, sc, _, _ in segs)
            for mode, sc, lo, hi in segs:
                if sc != col and not (sc == '*' and not has_col_specific):
                    continue
                if mode != '拒':
                    continue
                bad_cnt = sum(1 for v in vals if (lo is not None and v < lo) or (hi is not None and v > hi))
                if bad_cnt > 0:
                    violations.append({
                        'pid': pid, 'title': title, 'col': col,
                        'rule': f'[拒]{lo}~{hi}', 'min': vmin, 'max': vmax,
                        'breaches': bad_cnt, 'n': len(vals),
                        'suggested': _suggest_bounds(vals),
                    })
                elif span > 0:
                    lo_margin = ((vmin - lo) / span) if lo is not None else 9.0
                    hi_margin = ((hi - vmax) / span) if hi is not None else 9.0
                    # 若序列天然以0为硬底且lo=0，下界贴0不算过窄
                    if lo == 0 and vmin >= 0:
                        lo_margin = 9.0
                    min_margin = min(lo_margin, hi_margin)
                    if min_margin < 0.15:
                        tight.append({
                            'pid': pid, 'title': title, 'col': col,
                            'rule': f'[拒]{lo}~{hi}', 'min': vmin, 'max': vmax,
                            'margin_pct': round(min_margin * 100, 1),
                        })

    return {
        'checked_series': checked_series,
        'violations': violations,
        'tight': tight,
        'missing': missing,
    }


def render_markdown(res):
    lines = [
        '# 合理区间校准体检报告',
        '',
        f'- **体检数值列数**：`{res["checked_series"]}`',
        f'- **历史已越界 `[拒]`（高风险误杀）**：`{len(res["violations"])}` 项',
        f'- **余量过窄（< 15% 历史跨度）**：`{len(res["tight"])}` 项',
        f'- **在板序列尚未配置合理区间**：`{len(res["missing"])}` 项',
        '',
    ]
    if res['violations']:
        lines += ['## 1. 历史已越界 `[拒]` 区间（建议优先放宽）', '',
                  '| P号 | 词条 | 列 | 当前规则 | 历史范围 | 越界点数 | 建议参考 |',
                  '| :--- | :--- | :--- | :--- | :--- | ---: | :--- |']
        for x in res['violations']:
            lines.append(f'| `{x["pid"]}` | {x["title"]} | {x["col"]} | `{x["rule"]}` | '
                         f'{x["min"]:g}~{x["max"]:g} | {x["breaches"]}/{x["n"]} | `{x["suggested"]}` |')
        lines.append('')
    if res['tight']:
        lines += ['## 2. 边界余量偏窄（< 15% 跨度）', '',
                  '| P号 | 词条 | 列 | 当前规则 | 历史范围 | 最小余量 |',
                  '| :--- | :--- | :--- | :--- | :--- | ---: |']
        for x in res['tight']:
            lines.append(f'| `{x["pid"]}` | {x["title"]} | {x["col"]} | `{x["rule"]}` | '
                         f'{x["min"]:g}~{x["max"]:g} | {x["margin_pct"]}% |')
        lines.append('')
    if res['missing']:
        lines += ['## 3. 在板数值序列待补合理区间（按历史分布生成的参考草案）', '',
                  '| P号 | 词条 | 列 | 样本数 | 历史范围 | 参考区间草案 |',
                  '| :--- | :--- | :--- | ---: | :--- | :--- |']
        for x in res['missing']:
            lines.append(f'| `{x["pid"]}` | {x["title"]} | {x["col"]} | {x["n"]} | '
                         f'{x["min"]:g}~{x["max"]:g} | `{x["suggested"]}` |')
        lines.append('')
    return '\n'.join(lines) + '\n'


def main(argv=None):
    ap = argparse.ArgumentParser(description='合理区间自动校准体检工具（只读）')
    ap.add_argument('--out', help='可选：输出 Markdown 体检报告路径')
    args = ap.parse_args(argv)
    res = audit_ranges()
    print(f'体检完成：共检查 {res["checked_series"]} 个数值列 | '
          f'历史越界={len(res["violations"])} | 余量过窄={len(res["tight"])} | 待补配置={len(res["missing"])}')
    for x in res['violations'][:10]:
        print(f'  [越界] {x["pid"]} {x["title"]}.{x["col"]}: {x["rule"]} vs 历史 {x["min"]:g}~{x["max"]:g}')
    for x in res['tight'][:10]:
        print(f'  [偏窄] {x["pid"]} {x["title"]}.{x["col"]}: {x["rule"]} (余量{x["margin_pct"]}%)')
    if args.out:
        out_fp = Path(args.out)
        out_fp.parent.mkdir(parents=True, exist_ok=True)
        out_fp.write_text(render_markdown(res), encoding='utf-8')
        print(f'报告已写 → {out_fp}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
