# -*- coding: utf-8 -*-
"""标准化人工投递箱入库引擎（v21）：
把半自动/人工交付源（同业招聘 Excel、Sorftime 电商大盘 CSV/Excel、同业年报 PDF）
通过统一校验、口径标准化、原子落库（common.save_row）和自动归档接进看板 CSV 体系。

目录结构（看板数据固化/人工投递箱/）：
  - 同业招聘/          ← 投放 BOSS直聘清洗表(.xlsx，兼容 同业招聘信息搜集/ 的 岗位明细+细分统计 版式) 或周度汇总(.csv)
  - Sorftime电商大盘/  ← 投放 Sorftime 品类/品牌月度导出表(.csv/.xlsx，宽表或长表均支持，自动对齐 79_market.js 站点_指标列名)
  - 年报PDF/           ← 投放 安克/奥海/佳禾/海能/绿联 年度报告(.pdf)，自动解析前五大客户集中度入库 P80/P251-P254
  - 模板/              ← 标准填写模板（扫描器自动忽略）
  - 已入库/YYYY-MM/    ← 成功入库后的原始文件归档留痕
  - 处理失败/          ← 校验未通过的原始文件 + 错误说明(.err.txt)

用法：
  python ingest_drops.py                                   # 扫描投递箱并正式入库
  python ingest_drops.py --dry-run                         # 仅校验预览，不写CSV不移动文件
  python ingest_drops.py --import-file <路径> --kind recruitment [--date 2026-11-29] [--dry-run]
"""
import argparse
import csv
import datetime
import os
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent  # 看板数据固化/
DROP_ROOT = BASE / '人工投递箱'
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import common
import _annual_report_customers as arc

# 同业招聘 P号映射（P83安克 / P266奥海 / P267佳禾 / P268海能 / P269绿联）
RECRUIT_MAP = {
    '安克': (83, '安克'),
    '安克创新': (83, '安克'),
    '300866': (83, '安克'),
    'P83': (83, '安克'),
    '奥海': (266, '奥海'),
    '奥海科技': (266, '奥海'),
    '002993': (266, '奥海'),
    'P266': (266, '奥海'),
    '佳禾': (267, '佳禾'),
    '佳禾智能': (267, '佳禾'),
    '300793': (267, '佳禾'),
    'P267': (267, '佳禾'),
    '海能': (268, '海能'),
    '海能实业': (268, '海能'),
    '300787': (268, '海能'),
    'P268': (268, '海能'),
    '绿联': (269, '绿联'),
    '绿联科技': (269, '绿联'),
    '301606': (269, '绿联'),
    'P269': (269, '绿联'),
}

RECRUIT_COLS = ['数据日期', '在招职位数', '研发技术岗数', '起薪均值K', '顶薪均值K', '高薪岗占比%', '数据来源', '备注']
TECH_KEYWORDS = ('研发', '技术', '软件', '硬件', '嵌入式', '算法', '测试', '数据', '结构', '电子', '系统', '安全', '云平台', 'IOT', 'AI')

# Sorftime 电商大盘映射（与 看板/模块/275_电商大盘_各类产品.json & 280_电商大盘_各品牌.json 100%对齐）
SORFTIME_MARKETS = ('美国', '欧洲', '日本')
MARKET_ALIASES = {
    '美国': '美国', '美站': '美国', '美': '美国', 'US': '美国', 'USA': '美国', 'AMAZON.COM': '美国',
    '欧洲': '欧洲', '欧站': '欧洲', '欧': '欧洲', 'EU': '欧洲', 'EUR': '欧洲',
    '日本': '日本', '日站': '日本', '日': '日本', 'JP': '日本', 'JPN': '日本', 'AMAZON.CO.JP': '日本',
}
CAT_METRICS = ('月销量', '月销额USD', '均价USD', 'Top3产品份额%', '自营销量份额%', '退货率%', '品牌数')
BRAND_METRICS = ('月销量', '月销额USD', '均价USD', '品类份额%', '类目排名', '在售商品数', '评论均值')

SORFTIME_TARGETS = {
    # 品类 P275-P279
    'P275': (275, '线材', 'cat'), '线材': (275, '线材', 'cat'), 'CABLE': (275, '线材', 'cat'),
    'P276': (276, '充电器', 'cat'), '充电器': (276, '充电器', 'cat'), 'CHARGER': (276, '充电器', 'cat'),
    'P277': (277, '移动电源', 'cat'), '移动电源': (277, '移动电源', 'cat'), '充电宝': (277, '移动电源', 'cat'), 'POWERBANK': (277, '移动电源', 'cat'),
    'P278': (278, '扩展坞', 'cat'), '扩展坞': (278, '扩展坞', 'cat'), 'HUB': (278, '扩展坞', 'cat'),
    'P279': (279, '耳机', 'cat'), '耳机': (279, '耳机', 'cat'), 'HEADPHONE': (279, '耳机', 'cat'),
    # 品牌 P280-P285
    'P280': (280, '品牌1', 'brand'), '品牌1': (280, '品牌1', 'brand'), '品牌 1': (280, '品牌1', 'brand'),
    'P281': (281, '品牌2', 'brand'), '品牌2': (281, '品牌2', 'brand'), '品牌 2': (281, '品牌2', 'brand'),
    'P282': (282, '品牌3', 'brand'), '品牌3': (282, '品牌3', 'brand'), '品牌 3': (282, '品牌3', 'brand'),
    'P283': (283, '品牌4', 'brand'), '品牌4': (283, '品牌4', 'brand'), '品牌 4': (283, '品牌4', 'brand'),
    'P284': (284, '品牌5', 'brand'), '品牌5': (284, '品牌5', 'brand'), '品牌 5': (284, '品牌5', 'brand'),
    'P285': (285, '品牌6', 'brand'), '品牌6': (285, '品牌6', 'brand'), '品牌 6': (285, '品牌6', 'brand'),
}

# 列名别名归一（长表/宽表指标名均兼容）
METRIC_ALIASES = {
    '月销量': '月销量', '品牌月销量': '月销量', '销量': '月销量', 'MONTHLY_UNITS': '月销量', 'UNITS': '月销量',
    '月销额USD': '月销额USD', '月销售额': '月销额USD', '月销额': '月销额USD', 'GMV': '月销额USD', 'REVENUE': '月销额USD',
    '均价USD': '均价USD', '均价': '均价USD', '平均价格': '均价USD', 'AVG_PRICE': '均价USD', 'PRICE': '均价USD',
    'Top3产品份额%': 'Top3产品份额%', 'Top3份额': 'Top3产品份额%', 'TOP3产品份额': 'Top3产品份额%', 'TOP3_SHARE': 'Top3产品份额%',
    '自营销量份额%': '自营销量份额%', 'Amazon自营份额': '自营销量份额%', '自营份额': '自营销量份额%', 'AMZ_SHARE': '自营销量份额%',
    '退货率%': '退货率%', '退货率': '退货率%', 'RETURN_RATE': '退货率%',
    '品牌数': '品牌数', 'BRAND_COUNT': '品牌数',
    '品类份额%': '品类份额%', '品类份额': '品类份额%', '市场份额': '品类份额%', 'SHARE': '品类份额%',
    '类目排名': '类目排名', '排名': '类目排名', 'RANK': '类目排名',
    '在售商品数': '在售商品数', '商品数': '在售商品数', 'ASIN数': '在售商品数', 'LISTINGS': '在售商品数',
    '评论均值': '评论均值', '平均评论数': '评论均值', 'AVG_REVIEWS': '评论均值',
}


def _to_float(val):
    if val is None:
        return None
    s = str(val).replace(',', '').replace('%', '').replace('$', '').replace('￥', '').strip()
    if not s or s in ('-', '—', 'N/A', 'None', 'null'):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _infer_date(path, explicit=None):
    if explicit:
        return common.parse_date_label(explicit)
    name = Path(path).stem
    m = re.search(r'(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})', name)
    if m:
        return f'{m.group(1)}-{m.group(2)}-{m.group(3)}'
    m2 = re.search(r'(20\d{2})[-_.]?(\d{2})', name)
    if m2:
        return common.parse_date_label(f'{m2.group(1)}-{m2.group(2)}')
    mtime = datetime.date.fromtimestamp(os.path.getmtime(path))
    return mtime.isoformat()


def _resolve_company(token):
    t = str(token or '').strip()
    if t.upper() in RECRUIT_MAP:
        return RECRUIT_MAP[t.upper()]
    if t in RECRUIT_MAP:
        return RECRUIT_MAP[t]
    for key, val in RECRUIT_MAP.items():
        if key in t:
            return val
    return None


def _resolve_sorftime_target(token):
    t = str(token or '').strip()
    if not t:
        return None
    tu = t.upper()
    if tu in SORFTIME_TARGETS:
        return SORFTIME_TARGETS[tu]
    if t in SORFTIME_TARGETS:
        return SORFTIME_TARGETS[t]
    for key, val in SORFTIME_TARGETS.items():
        if key in t or key in tu:
            return val
    return None


def _sorftime_columns(kind):
    metrics = CAT_METRICS if kind == 'cat' else BRAND_METRICS
    return ['数据日期'] + [f'{mkt}_{m}' for mkt in SORFTIME_MARKETS for m in metrics] + ['数据来源', '备注']


def _sorftime_csv_path(pid, name, kind):
    prefix = '行业数据' if kind == 'cat' else '竞对同业'
    return os.path.join(common.CSV_DIR, f'{prefix}-P{pid}-{name}电商大盘.csv')


def _read_tabular_rows(path):
    """读取 CSV 或 Excel(.xlsx) 为 list[dict]（自动去除表头首尾空白）。"""
    p = Path(path)
    ext = p.suffix.lower()
    if ext == '.csv':
        for enc in ('utf-8-sig', 'utf-8', 'gb18030'):
            try:
                with p.open(encoding=enc, newline='') as f:
                    reader = csv.DictReader(f)
                    if not reader.fieldnames:
                        return []
                    return [{(k or '').strip(): (v.strip() if isinstance(v, str) else v)
                             for k, v in r.items()} for r in reader]
            except UnicodeDecodeError:
                continue
        raise RuntimeError(f'CSV编码无法识别: {p.name}')
    if ext in ('.xlsx', '.xlsm'):
        import openpyxl
        wb = openpyxl.load_workbook(str(p), read_only=True, data_only=True)
        try:
            ws = wb[wb.sheetnames[0]]
            it = ws.iter_rows(values_only=True)
            headers = [str(h or '').strip() for h in next(it, ())]
            rows = []
            for tup in it:
                if not any(v is not None and str(v).strip() != '' for v in tup):
                    continue
                rows.append({headers[i]: tup[i] for i in range(min(len(headers), len(tup))) if headers[i]})
            return rows
        finally:
            wb.close()
    raise RuntimeError(f'不支持的文件格式: {p.suffix}')


def ingest_recruitment_file(path, date_override=None, dry_run=False):
    """入库同业招聘文件：兼容 BOSS直聘清洗表(.xlsx，含 岗位明细/细分统计) 与标准周度汇总(.csv)。"""
    p = Path(path)
    ext = p.suffix.lower()
    records = []

    if ext in ('.xlsx', '.xlsm'):
        import openpyxl
        wb = openpyxl.load_workbook(str(p), read_only=True, data_only=True)
        try:
            if '岗位明细' in wb.sheetnames:
                comp = _resolve_company(p.name)
                if not comp:
                    raise RuntimeError(f'文件名未识别到目标同业公司(安克/奥海/佳禾/海能/绿联): {p.name}')
                pid, short = comp
                ws = wb['岗位明细']
                it = ws.iter_rows(values_only=True)
                headers = [str(h or '').strip() for h in next(it, ())]
                idx = {h: i for i, h in enumerate(headers)}
                total = tech = high_pay = 0
                min_sals, max_sals = [], []
                cat_counts = {}
                for row in it:
                    title = str(row[idx['岗位title']] or '').strip() if '岗位title' in idx and idx['岗位title'] < len(row) else ''
                    if not title:
                        continue
                    total += 1
                    cat_big = str(row[idx['岗位大类']] or '').strip() if '岗位大类' in idx and idx['岗位大类'] < len(row) else ''
                    cat_sub = str(row[idx['岗位细分类型']] or '').strip() if '岗位细分类型' in idx and idx['岗位细分类型'] < len(row) else ''
                    cat_key = cat_sub or cat_big or '其他'
                    cat_counts[cat_key] = cat_counts.get(cat_key, 0) + 1
                    combo = (cat_big + ' ' + cat_sub + ' ' + title).upper()
                    if any(k in combo for k in TECH_KEYWORDS):
                        tech += 1
                    lo = _to_float(row[idx['起薪(K/月)']]) if '起薪(K/月)' in idx and idx['起薪(K/月)'] < len(row) else None
                    hi = _to_float(row[idx['顶薪(K/月)']]) if '顶薪(K/月)' in idx and idx['顶薪(K/月)'] < len(row) else None
                    if lo is not None and 1 <= lo <= 300:
                        min_sals.append(lo)
                    if hi is not None and 1 <= hi <= 500:
                        max_sals.append(hi)
                    if (lo is not None and lo >= 20) or (hi is not None and hi >= 30):
                        high_pay += 1
                if total == 0:
                    raise RuntimeError(f'岗位明细表无有效岗位行: {p.name}')
                top_cats = '; '.join(f'{k}:{v}' for k, v in sorted(cat_counts.items(), key=lambda kv: -kv[1])[:5])
                date_str = _infer_date(p, date_override)
                vals = {
                    '在招职位数': total,
                    '研发技术岗数': tech,
                    '起薪均值K': round(sum(min_sals) / len(min_sals), 1) if min_sals else '',
                    '顶薪均值K': round(sum(max_sals) / len(max_sals), 1) if max_sals else '',
                    '高薪岗占比%': round(high_pay / total * 100, 1),
                    '数据来源': f'人工投递箱({p.name})',
                    '备注': f'明细汇总共{total}岗；细分Top: {top_cats}',
                }
                csv_fp = os.path.join(common.CSV_DIR, f'竞对同业-P{pid}-{short}招聘监测.csv')
                if not dry_run:
                    common.save_row(csv_fp, date_str, vals, RECRUIT_COLS)
                records.append({'pid': f'P{pid}', 'date': date_str, 'csv': csv_fp, 'values': vals})
                return records
        finally:
            wb.close()

    # 标准汇总 CSV/Excel（每行一个公司一期）
    rows = _read_tabular_rows(p)
    if not rows:
        raise RuntimeError(f'招聘汇总表为空: {p.name}')
    for r in rows:
        comp = _resolve_company(r.get('公司') or r.get('P号') or p.name)
        if not comp:
            continue
        pid, short = comp
        date_str = common.parse_date_label(r.get('数据日期') or _infer_date(p, date_override))
        cnt = _to_float(r.get('在招职位数') or r.get('职位数') or r.get('岗位数'))
        if cnt is None or cnt < 0:
            raise RuntimeError(f'{p.name} 缺少有效的 在招职位数: {r}')
        vals = {
            '在招职位数': int(round(cnt)),
            '研发技术岗数': '' if _to_float(r.get('研发技术岗数')) is None else int(round(_to_float(r.get('研发技术岗数')))),
            '起薪均值K': '' if _to_float(r.get('起薪均值K')) is None else round(_to_float(r.get('起薪均值K')), 1),
            '顶薪均值K': '' if _to_float(r.get('顶薪均值K')) is None else round(_to_float(r.get('顶薪均值K')), 1),
            '高薪岗占比%': '' if _to_float(r.get('高薪岗占比%')) is None else round(_to_float(r.get('高薪岗占比%')), 1),
            '数据来源': str(r.get('数据来源') or f'人工投递箱({p.name})').strip(),
            '备注': str(r.get('备注') or '').strip(),
        }
        csv_fp = os.path.join(common.CSV_DIR, f'竞对同业-P{pid}-{short}招聘监测.csv')
        if not dry_run:
            common.save_row(csv_fp, date_str, vals, RECRUIT_COLS)
        records.append({'pid': f'P{pid}', 'date': date_str, 'csv': csv_fp, 'values': vals})
    if not records:
        raise RuntimeError(f'未解析到任何有效同业招聘记录: {p.name}')
    return records


def ingest_sorftime_file(path, date_override=None, dry_run=False):
    """入库 Sorftime 品类/品牌月度大盘文件（兼容宽表 美国_月销量 与长表 市场+月销量）。
    同一日期分批投放美/欧/日时，自动合并写入而不覆盖已落库的其他站点列。"""
    p = Path(path)
    rows = _read_tabular_rows(p)
    if not rows:
        raise RuntimeError(f'Sorftime 文件为空: {p.name}')
    file_target = _resolve_sorftime_target(p.name)
    # 聚合为 {(pid, name, kind, date_str): {col: val, ...}}
    grouped = {}
    for r in rows:
        target = _resolve_sorftime_target(r.get('P号') or r.get('对象') or r.get('品类') or r.get('品牌')) or file_target
        if not target:
            continue
        pid, name, kind = target
        metrics = CAT_METRICS if kind == 'cat' else BRAND_METRICS
        date_raw = r.get('数据日期') or r.get('月份') or r.get('日期') or date_override
        date_str = common.parse_date_label(date_raw) if date_raw else _infer_date(p)
        bucket = grouped.setdefault((pid, name, kind, date_str), {})

        # 1) 识别宽表列：<市场>_<指标>
        wide_hit = False
        for k, v in r.items():
            if '_' not in k:
                continue
            mkt_raw, met_raw = k.split('_', 1)
            mkt = MARKET_ALIASES.get(mkt_raw.strip().upper()) or MARKET_ALIASES.get(mkt_raw.strip())
            met = METRIC_ALIASES.get(met_raw.strip()) or METRIC_ALIASES.get(met_raw.strip().upper())
            if mkt and met in metrics:
                num = _to_float(v)
                if num is not None:
                    bucket[f'{mkt}_{met}'] = f'{num:g}'
                    wide_hit = True

        # 2) 识别长表行：存在 市场/站点 列
        if not wide_hit:
            mkt_raw = str(r.get('市场') or r.get('站点') or '').strip()
            mkt = MARKET_ALIASES.get(mkt_raw.upper()) or MARKET_ALIASES.get(mkt_raw)
            if not mkt:
                # 兜底从文件名探测站点
                for ak, av in MARKET_ALIASES.items():
                    if len(ak) >= 2 and ak in p.name.upper():
                        mkt = av
                        break
            if mkt:
                for k, v in r.items():
                    met = METRIC_ALIASES.get(k.strip()) or METRIC_ALIASES.get(k.strip().upper())
                    if met in metrics:
                        num = _to_float(v)
                        if num is not None:
                            bucket[f'{mkt}_{met}'] = f'{num:g}'
        if r.get('备注'):
            bucket['备注'] = str(r['备注']).strip()

    records = []
    for (pid, name, kind, date_str), vals in sorted(grouped.items()):
        data_vals = {k: v for k, v in vals.items() if '_' in k}
        if not data_vals:
            continue
        cols = _sorftime_columns(kind)
        csv_fp = _sorftime_csv_path(pid, name, kind)
        payload = {**data_vals,
                   '数据来源': f'Sorftime类目报告({p.name})',
                   '备注': vals.get('备注') or 'Sorftime第三方类目Top100估算口径'}
        if not dry_run:
            common.save_row(csv_fp, date_str, payload, cols)
        records.append({'pid': f'P{pid}', 'date': date_str, 'csv': csv_fp, 'cols_updated': len(data_vals)})
    if not records:
        raise RuntimeError(f'未从 {p.name} 解析到任何符合 79_market.js 口径的有效站点指标')
    return records


def ingest_annual_pdf_file(path, dry_run=False):
    """入库年报 PDF 到 P80/P251-P254 大客户集中度 CSV。"""
    p = Path(path)
    hit = arc.detect_peer_from_filename(p.name)
    if not hit:
        raise RuntimeError(f'PDF文件名未匹配到5家同业(安克/奥海/佳禾/海能/绿联): {p.name}')
    pid, short, full_name = hit
    res = arc.ingest_pdf_to_csv(pid, str(p), dry_run=dry_run)
    return [{'pid': res['pid'], 'date': res['date'], 'csv': res['csv'],
             'share': res['share'], 'amount_yi': res['amount_yi']}]


def _archive_file(src, ok, err_msg='', dry_run=False):
    if dry_run:
        return None
    stamp = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
    if ok:
        ym = datetime.datetime.now().strftime('%Y-%m')
        dst_dir = DROP_ROOT / '已入库' / ym
    else:
        dst_dir = DROP_ROOT / '处理失败'
    dst_dir.mkdir(parents=True, exist_ok=True)
    dst = dst_dir / f'{stamp}_{src.name}'
    shutil.move(str(src), str(dst))
    if not ok and err_msg:
        (dst_dir / f'{stamp}_{src.name}.err.txt').write_text(err_msg + '\n', encoding='utf-8')
    return dst


def scan_and_ingest(drop_root=None, dry_run=False):
    """扫描 人工投递箱 三个收件夹，校验落库并归档，返回汇总 dict。"""
    root = Path(drop_root or DROP_ROOT)
    lanes = [
        ('同业招聘', ('.xlsx', '.xlsm', '.csv'), ingest_recruitment_file),
        ('Sorftime电商大盘', ('.xlsx', '.xlsm', '.csv'), ingest_sorftime_file),
        ('年报PDF', ('.pdf',), ingest_annual_pdf_file),
    ]
    summary = {'processed': 0, 'ok': 0, 'failed': 0, 'items': []}
    for lane_name, exts, handler in lanes:
        lane_dir = root / lane_name
        if not lane_dir.is_dir():
            continue
        files = sorted(
            fp for fp in lane_dir.iterdir()
            if fp.is_file() and fp.suffix.lower() in exts
            and not fp.name.startswith(('~', '.', '_'))
            and '模板' not in fp.name
        )
        for fp in files:
            summary['processed'] += 1
            try:
                recs = handler(fp, dry_run=dry_run)
                # 年报PDF成功入库后同步留一份到 看板数据固化/源文件/，方便 collect_P251 复核
                if lane_name == '年报PDF' and not dry_run:
                    os.makedirs(arc.SRC_DIR, exist_ok=True)
                    shutil.copy2(str(fp), os.path.join(arc.SRC_DIR, fp.name))
                _archive_file(fp, ok=True, dry_run=dry_run)
                summary['ok'] += 1
                summary['items'].append({'lane': lane_name, 'file': fp.name, 'ok': True, 'records': recs})
                print(f'[入库成功{"(DRY)" if dry_run else ""}] {lane_name}/{fp.name} → {len(recs)} 条 ({[r["pid"] for r in recs]})')
            except Exception as e:  # noqa: BLE001
                _archive_file(fp, ok=False, err_msg=str(e), dry_run=dry_run)
                summary['failed'] += 1
                summary['items'].append({'lane': lane_name, 'file': fp.name, 'ok': False, 'error': str(e)})
                print(f'[入库失败{"(DRY)" if dry_run else ""}] {lane_name}/{fp.name}: {e}')
    if summary['processed'] == 0:
        print(f'人工投递箱暂无待处理文件（目录: {root}）')
    return summary


def main(argv=None):
    ap = argparse.ArgumentParser(description='标准化人工投递箱校验与入库工具')
    ap.add_argument('--dry-run', action='store_true', help='仅解析校验预览，不写CSV也不移动原文件')
    ap.add_argument('--import-file', help='直接导入指定外部文件（只读不移动原文件）')
    ap.add_argument('--kind', choices=('recruitment', 'sorftime', 'pdf'),
                    help='配合 --import-file 指定文件类型')
    ap.add_argument('--date', help='显式指定数据日期（YYYY-MM-DD 或 YYYY-MM）')
    args = ap.parse_args(argv)

    if args.import_file:
        if not args.kind:
            raise SystemExit('使用 --import-file 时须同时指定 --kind (recruitment|sorftime|pdf)')
        fp = Path(args.import_file)
        if args.kind == 'recruitment':
            recs = ingest_recruitment_file(fp, date_override=args.date, dry_run=args.dry_run)
        elif args.kind == 'sorftime':
            recs = ingest_sorftime_file(fp, date_override=args.date, dry_run=args.dry_run)
        else:
            recs = ingest_annual_pdf_file(fp, dry_run=args.dry_run)
        print(f'[单文件导入{"(DRY)" if args.dry_run else ""}] {fp.name} → {len(recs)} 条:')
        for r in recs:
            print(' ', r)
        return 0

    res = scan_and_ingest(dry_run=args.dry_run)
    return 0 if res['failed'] == 0 else 1


if __name__ == '__main__':
    raise SystemExit(main())
