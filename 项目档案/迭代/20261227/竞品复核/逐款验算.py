"""从工具原始页独立检查实际发行文件中的每条量价，避免只验证生成函数本身。"""
from pathlib import Path
from collections import defaultdict, Counter
from decimal import Decimal as D
import json
import sys
import re
import hashlib
import datetime

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT.parent / '研报数据整理/数据归档/按项目归档/DNS看板海外配件_20261227/json'
OLD = ROOT.parent / '工作资料/sorftime亚马逊/AAA细分产品数据收集'
SUBS = {'usb_hubs':'usb_hub','docking_stations':'dock','wall_chargers':'wall','laptop_chargers':'laptop',
        'tablet_chargers':'tablet','charging_stations':'station','usb_cables':'usb','thunderbolt_cables':'thunderbolt',
        'lightning_cables':'lightning','hdmi_cables':'hdmi','displayport_cables':'displayport','dvi_cables':'dvi',
        'vga_cables':'vga','ethernet_cables':'ethernet','power_banks':'bank','power_stations':'power_station',
        'earbud_in_ear_headphones':'in_ear','on_ear_headphones':'on_ear','over_ear_headphones':'over_ear',
        'open_ear_headphones':'open_ear','single_ear_bt_headsets':'bt_single','computer_headsets':'pc_headset',
        'powersports_bt_headsets':'moto','headphone_amps':'dac'}


def normalized(s):
    return ' '.join((s or '').split()).lower()


def positive(v):
    return v and v > 0


def check(base):
    actual = (base / 'data.js').read_text(encoding='utf8')
    content = json.JSONDecoder().raw_decode(actual.split('const DDATA=', 1)[1])[0]
    db = content['_rivals']
    source = ROOT / '看板/经营分析/资料/竞品销售.json'
    assert db == json.loads(source.read_bytes())
    pages, earlier, ext, reports = {}, defaultdict(list), {}, {}
    counts, details = Counter(), []
    periods = defaultdict(set)
    for p in SRC.glob('*.json'):
        if '_product_search_' not in p.name and '_category_products_extended_report_' not in p.name and '_category_report_' not in p.name:
            continue
        raw = json.loads(p.read_bytes(), parse_float=D)
        a = raw['args']
        if raw['tool'] == 'product_search' and set(a)=={'amz_site','node_id','page'}:
            key = a['amz_site'], a['node_id'], a['page']
            assert key not in pages
            pages[key] = raw['response']['data']
            counts['currentRaw'] += len(pages[key])
        if raw['tool'] == 'category_products_extended_report' and a['rank_range'] == 6:
            ext[a['amz_site'], a['node_id']] = raw['response']
        if raw['tool']=='category_report' and set(a)=={'amz_site','node_id'}:
            reports[a['amz_site'],a['node_id']]=raw['response']['data']['brands_list']
    counts['currentPages'] = len(pages)
    for p in OLD.glob('*/raw_full/*/*.json'):
        sub = SUBS[p.parent.name]
        file_date = datetime.datetime.fromtimestamp(p.stat().st_mtime, datetime.timezone(datetime.timedelta(hours=8))).date()
        periods[sub].add(file_date.isoformat())
        s = p.read_text(encoding='utf-8-sig')
        payload = json.loads(next(x[5:] for x in s.splitlines() if x.startswith('data:')))
        doc = json.loads(payload['result']['content'][0]['text'], parse_float=D)
        counts['historicalPages'] += 1
        counts['historicalRaw'] += len(doc['data'])
        for r in doc['data']:
            earlier[sub, r['asin']].append(r)
    assert len(periods) == len(SUBS)
    assert len(pages) == 2148
    def row_ok(rec, r, fields):
        return (normalized(rec.get('brand')) == normalized(r[2]) and
                (rec.get('parent_asin') or rec['asin']) == (r[1] or r[0]) and rec['asin']==r[0] and
                rec.get('monthly_sales_volume') == fields[0] and
                (fields[1] is None or rec['monthly_sales_amount'] * 100 == fields[1]) and
                (fields[2] is None or rec['price'] * 100 == fields[2]))
    def verify_old(z, r, fields):
        s=z['sub']
        assert periods[s] == {z.get('previous',z['date'])}
        bucket=earlier[s, r[0]]
        if not any(row_ok(x,r,fields) for x in bucket):
            details.append([s,r[0],'旧页无可匹配的同款量价',len(bucket)])
        counts['previous' if z.get('previous') else 'extra'] += 1
    countBrands=set()
    for n in db['nodes']:
        seen=set()
        if n.get('archived'):
            for r in n['rows']:
                verify_old(n,r,r[4:7])
            continue
        k=n['site'],n['id']
        for name,units,number in n['ranked']:
            base_rows=[r for r in reports[k] if normalized(r['brand'])==normalized(name) and r['monthly_sales_volume']>0]
            assert units==sum(r['monthly_sales_volume'] for r in base_rows) and number==sum(r['product_count'] for r in base_rows)
            counts['independentLeaderboardBrandRows']+=1
        raw=ext.get(k)
        if raw:
            assert len(n['ext']) <= len(raw['data']['top_brands'])
            for brand,v,amt,num in n['ext']:
                assert any(x['brand'].strip()==brand and x['product_count']==num and x['monthly_sales_volume']==v and
                           (amt is None or 100*x['monthly_sales_amount']==amt) for x in raw['data']['top_brands'])
                counts['extBrandRows'] += 1
        for r in n['rows']:
            p=r[1] or r[0]
            assert p not in seen
            seen.add(p)
            records=[x for x in pages[k+(r[8],)] if x['asin']==r[0]]
            assert records and any(row_ok(x,r,r[4:7]) for x in records),(k,r[0])
            counts['displayed'] += 1
            countBrands.add((n['site'], r[0]))
            if r[5]:counts['usableAmount']+=1
            else:
                x=records[0]
                assert r[10] in {'缺额','负码','金额存疑','版本冲突'}
                if r[10]=='金额存疑':assert n['site']=='JP'
                if r[10]=='负码':assert x['monthly_sales_amount']<0
                if r[10]=='缺额':assert not positive(x['monthly_sales_amount'])
                counts[r[10]]+=1
            if r[9]:verify_old(n,r,r[9])
    counts['siteAsins']=len(countBrands)
    counts['mismatches']=len(details)
    report={'build':content['_snapshot']['build_id'],'sourceSHA256':hashlib.sha256(source.read_bytes()).hexdigest(),
        'counts':dict(counts),'exceptions':details}
    print(json.dumps(report['counts'],ensure_ascii=False))
    if details:print(details[:9])
    path=Path(__file__).parent / ('逐款验算_'+base.name+'.json')
    path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    assert not details, '底表与节点原值存在差异'


if __name__ == '__main__':
    check(Path(sys.argv[1]).resolve())
