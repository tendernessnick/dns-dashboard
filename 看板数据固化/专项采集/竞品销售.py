"""离线重建同站同类目的商品销售明细。只读 Sorftime 导出与用户已有的清洗表。"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BOARD = ROOT / '看板'
DATA = BOARD / '经营分析/资料'
ARCHIVE = ROOT.parent / '研报数据整理/数据归档/按项目归档/DNS看板海外配件_20261227/json'
TABLES = ROOT.parent / '工作资料/sorftime亚马逊/AAA细分产品数据收集'
LOG = ROOT / '看板数据固化/专项批次/20261227/Sorftime/查询记录.jsonl'
REPORT = ROOT / '看板数据固化/专项批次/20261227/竞品'
sys.path.insert(0, str(BOARD))
from 竞品契约 import validate_rivals

# 日期来自各目录 raw_full 下同批原始页（北京时间），不用工作簿最后修改日代替。
HISTORY = {
    'cable': ('cable', '2026-11-18'), 'charger': ('charger', '2026-11-17'),
    'headphone': ('audio', '2026-11-24'), 'hub': ('hub', '2026-11-18'),
    'powerbank': ('bank', '2026-11-18'),
}
EXTRA = {
    '202505011': ('hdmi', 'HDMI 视频线'), '203593555011': ('displayport', 'DisplayPort 视频线'),
    '202506011': ('dvi', 'DVI 视频线'), '15782091': ('vga', 'VGA 视频线'),
    '464398': ('ethernet', '以太网线'), '3015405011': ('pc_headset', '电脑耳麦'),
    '18021376011': ('bt_single', '单耳蓝牙耳机'), '3248694011': ('moto', '骑行蓝牙耳机'),
    '13880161': ('dac', '耳放与解码器'), '215739576011': ('power_station', '户外电源站'),
}
GENERIC = {'', 'unknown', 'none', '-', 'unbranded', 'generic', 'n/a', 'no brand', 'brandless',
           'not available', '无品牌', 'ノーブランド品', 'generisch', 'générique', 'genérico', 'generico'}
FIELDS = ('brand', 'parent_asin', 'monthly_sales_volume', 'monthly_sales_amount', 'price')
D = Decimal


def key(value):
    return ' '.join(str(value or '').split()).casefold()


def clean(value):
    s = ''.join(' ' if unicodedata.category(c) in ('Cc', 'Cf') else c for c in str(value or ''))
    return ' '.join(s.split())


def cents(v):
    return int((D(str(v)) * 100).quantize(D(1), rounding=ROUND_HALF_UP)) if v and v > 0 else None


def money(x, site):
    """不补算金额。全部 7 站校验量价乘积合理区间 [0.4, 1.8]，JP 另检查日元小数，异常原件保留但隔离。"""
    amount, price, v = x['monthly_sales_amount'], x.get('price'), x['monthly_sales_volume']
    if amount is None or amount == 0:
        return None, '缺额'
    if amount < 0:
        return None, '负码'
    if site == 'JP' and amount % 1:
        return None, '金额存疑'
    if price and price > 0 and not D('0.4') <= D(str(amount)) / D(str(price)) / v <= D('1.8'):
        return None, '金额存疑'
    return cents(amount), ''


def usable(rows, site):
    indexed = {}
    conflicts, money_conflicts = set(), set()
    for x in rows:
        a = x['asin']
        if a in indexed:
            prev = indexed[a]
            if any(prev.get(k) != x.get(k) for k in FIELDS[:3]):
                conflicts.add(a)
            if any(prev.get(k) != x.get(k) for k in FIELDS[3:]):
                money_conflicts.add(a)
        else:
            indexed[a] = x
    groups = defaultdict(list)
    for x in indexed.values():
        groups[x.get('parent_asin') or x['asin']].append(x)
    audit = Counter(raw=len(rows), asin=len(indexed), parents=len(groups))
    keep = []
    for parent, bucket in groups.items():
        x = bucket[0]
        if len(bucket) != 1 or x['asin'] in conflicts:
            audit['held'] += 1
            continue
        v = x['monthly_sales_volume']
        if v is None or v <= 0:
            audit['missing'] += 1
            continue
        if int(v) != v:
            raise ValueError('非整数件数')
        audit['eligible'] += 1
        audit['volume'] += int(v)
        if key(x['brand']) in GENERIC:
            audit['unattributed'] += 1
            audit['unattributedVolume'] += int(v)
            continue
        price = cents(x['price'])
        amount, why = money(x, site)
        if x['asin'] in money_conflicts:
            price, amount, why = None, None, '版本冲突'
        date = str(x.get('online_date') or '')[:10]
        try:
            if not dt.date(1995, 1, 1) <= dt.date.fromisoformat(date) <= dt.date.fromisoformat(x['_date']):
                date = ''
        except ValueError:
            date = ''
        if why:
            audit[why] += 1
        title = clean(x.get('title'))
        subtitle = clean(x.get('sub_title'))
        if subtitle and not title.endswith(subtitle) and subtitle not in title:
            title = (title + ' ' + subtitle).strip()
        keep.append([x['asin'], parent if parent != x['asin'] else '', clean(x['brand']), title[:360],
                     int(v), amount, price, date, x['_page'], None, why])
    keep.sort(key=lambda row: (-row[4], row[0]))
    audit['shown'] = len(keep)
    audit['withAmount'] = sum(x[5] is not None for x in keep)
    audit['brands'] = len({key(x[2]) for x in keep})
    audit['rivalBrands'] = len({key(x[2]) for x in keep} - {'novoo', 'wie'})
    return keep, dict(audit)


def historical(base):
    import openpyxl
    results, sources = {}, []
    for stem, (group, date) in HISTORY.items():
        directory = base / (stem + '品类信息')
        paths = list(directory.glob('*全量产品数据.xlsx'))
        if len(paths) != 1:
            raise ValueError(f'{stem} 清洗表不唯一')
        file = paths[0]
        book = openpyxl.load_workbook(file, read_only=True, data_only=True)
        try:
            # “出现节点”承载多叶子命中。各叶子可单独核对，禁止跨叶子相加。
            nodes = {}
            for row in book['汇总'].values:
                nid = str(row[2 if stem == 'charger' else 1])
                if row[0] in book.sheetnames and nid.isdigit():
                    nodes[row[0]] = nid
            if not nodes:
                raise ValueError('缺少节点注册表 ' + file.name)
            sheet = book['去除无关品类后数据']
            it = iter(sheet.values)
            fields = list(next(it))
            buckets = defaultdict(list)
            for line, values in enumerate(it, 2):
                row = dict(zip(fields, values))
                row['_page'], row['_date'] = line, date
                for node in str(row['出现节点']).split('、'):
                    buckets[nodes[node.strip()]].append(row)
            for nid, values in buckets.items():
                if nid in results:
                    raise ValueError('不同历史表重复节点 ' + nid)
                rows, audit = usable(values, 'US')
                results[nid] = dict(rows=rows, audit=audit, date=date, group=group, file=file.name)
            sources.append(dict(file=file.name, sha256=hashlib.sha256(file.read_bytes()).hexdigest(),
                                date=date, sheet=sheet.title, rows=sheet.max_row - 1, nodes=nodes))
        finally:
            book.close()
    return results, sources


def snapshots(folder, log):
    manifest = {v['file']: v['sha256'] for v in map(json.loads, log.read_text(encoding='utf-8-sig').splitlines())
                if v.get('status') == 'ok' and v.get('file') and v.get('sha256')}
    catalog = defaultdict(dict)
    extended, reports = {}, {}
    files = []
    for f in sorted(folder.glob('*.json')):
        if not re.search(r'_(?:product_search_(?!from_history)|category_products_extended_report_|category_report_)', f.name):
            continue
        raw = f.read_bytes()
        h = hashlib.sha256(raw).hexdigest()
        if manifest.get(f.name) != h:
            raise ValueError('归档文件与查询记录不符 ' + f.name)
        obj = json.loads(raw, parse_float=D)
        args = obj['args']
        node = args.get('node_id')
        if not node:
            continue
        k = (args['amz_site'], str(node))
        response = obj['response']
        if obj['tool'] == 'product_search' and set(args) == {'amz_site', 'node_id', 'page'}:
            p = args['page']
            if p != response['page'] or p in catalog[k] or not 1 <= len(response['data']) <= 20:
                raise ValueError('页码或条数异常 ' + f.name)
            if '(USD)' not in response['doc']['data.monthly_sales_amount']:
                raise ValueError('商品检索金额文档已改变，需重新核对')
            catalog[k][p] = obj
        elif obj['tool'] == 'category_products_extended_report' and args['rank_range'] == 6:
            if k in extended:
                raise ValueError('扩展报告重复')
            extended[k] = obj
        elif obj['tool'] == 'category_report' and set(args) == {'amz_site', 'node_id'}:
            if k in reports:
                raise ValueError('同批类目报告重复')
            reports[k] = obj
        else:
            continue
        files.append([f.name, h])
    return catalog, extended, reports, files


def reported_brands(obj, item, day):
    """独立榜单只用原报正值。榜内品牌销量不进入逐款检索价格或销售额。"""
    report = obj['response']['data']
    if obj['time'][:10] != day or str(report['node_id']) != item['id'] or report['top100_monthly_sales_volume'] != item['top']['volume']:
        raise ValueError('榜单采集日、节点或总量不一致')
    by = {}
    for row in report['brands_list']:
        slug = key(row['brand'])
        if slug in GENERIC or row['monthly_sales_volume'] <= 0:
            continue
        v = by.setdefault(slug, [clean(row['brand']), 0, 0])
        v[1] += row['monthly_sales_volume']
        v[2] += row['product_count']
    return sorted(by.values(), key=lambda x: (-x[1], key(x[0])))


def comparison(ext, currency, day):
    if not ext:
        return []
    doc = ext['response']['doc']
    report = ext['response']['data']
    if ext['time'][:10] != day or ('(' + currency + ')') not in doc['top_brands.monthly_sales_amount']:
        raise ValueError('扩展报告币种或日期不符')
    return [[clean(x['brand']), x['monthly_sales_volume'], cents(x['monthly_sales_amount']), x['product_count']]
            for x in report['top_brands'] if x.get('monthly_sales_volume', 0) > 0 and key(x['brand']) not in GENERIC]


def build(folder=ARCHIVE, tables=TABLES, log=LOG):
    market = json.loads((DATA / '海外渠道.json').read_bytes())
    old, books = historical(tables)
    bypage, extended, reports, files = snapshots(folder, log)
    out = dict(schema=1, asOf=market['asOf'], source='Sorftime', nodes=[], books=books)
    trace = {'sources': files, 'books': books, 'nodes': []}
    for item in market['nodes']:
        site, nid = item['site'], item['id']
        k = (site, nid)
        pages = bypage.pop(k)
        expected = item['pages']['totalPages']
        if sorted(pages) != list(range(1, expected + 1)):
            raise ValueError('分页记录不全 ' + str(k))
        raw = []
        for i, entry in sorted(pages.items()):
            if entry['response']['page_count'] != expected or entry['time'][:10] != market['asOf']:
                raise ValueError('返回页数或采集日异常')
            for r in entry['response']['data']:
                r['_page'], r['_date'] = i, market['asOf']
                raw.append(r)
        rows, audit = usable(raw, site)
        prior = old.pop(nid, None) if site == 'US' else None
        node = dict(site=site, sub=item['sub'], group=item['group'], id=nid, label=item['label'],
                    date=market['asOf'], pages=expected, rows=rows, audit=audit,
                    ranked=reported_brands(reports.pop(k), item, market['asOf']),
                    ext=comparison(extended.pop(k, None), market['currency'][site], market['asOf']))
        if prior:
            same = {(r[0], r[1], key(r[2])): r for r in prior['rows']}
            for r in rows:
                match = same.get((r[0], r[1], key(r[2])))
                if match:
                    r[9] = [match[4], match[5], match[6], match[8]]
            node.update(previous=prior['date'], book=prior['file'])
            audit['matched'] = sum(bool(x[9]) for x in rows)
        out['nodes'].append(node)
    if bypage or extended or reports or set(old) != set(EXTRA):
        raise ValueError(f'未核对的节点 {list(bypage)}, {list(extended)}, {set(old) ^ set(EXTRA)}')
    for nid, (sub, label) in EXTRA.items():
        v = old[nid]
        out['nodes'].append(dict(site='US', id=nid, sub=sub, group=v['group'], label=label, date=v['date'],
                                 archived=True, rows=v['rows'], audit=v['audit'], book=v['file'], ext=[], ranked=[]))
    validate_rivals(out, market)
    for item in out['nodes']:
        trace['nodes'].append({k: v for k, v in item.items() if k not in ('rows', 'ext', 'ranked')})
    return out, trace


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, default=ARCHIVE)
    parser.add_argument('--tables', type=Path, default=TABLES)
    parser.add_argument('--log', type=Path, default=LOG)
    parser.add_argument('--verify', action='store_true', help='与当前看板数据逐字节核对，不写盘')
    a = parser.parse_args()
    data, trace = build(a.archive, a.tables, a.log)
    encoded = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    dst = DATA / '竞品销售.json'
    if a.verify:
        if dst.read_bytes() != encoded:
            raise ValueError('重新计算结果与在板资料不同')
    else:
        tmp = dst.with_suffix('.part')
        tmp.write_bytes(encoded)
        tmp.replace(dst)
        REPORT.mkdir(parents=True, exist_ok=True)
        trace['sha256'] = hashlib.sha256(encoded).hexdigest()
        (REPORT / '竞品来源与覆盖.json').write_text(json.dumps(trace, ensure_ascii=False, indent=2), encoding='utf8')
    print('数据字节', len(encoded), hashlib.sha256(encoded).hexdigest())
    for archived in [False, True]:
        nodes = [n for n in data['nodes'] if bool(n.get('archived')) == archived]
        stats = Counter()
        for n in nodes:
            stats.update(n['audit'])
        print('11月补充' if archived else '12月主批', len(nodes), stats)


if __name__ == '__main__':
    main()
