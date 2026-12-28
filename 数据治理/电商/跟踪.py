"""仅复查已经选中的代表款。详情与榜单不等价，跨日只在同一接口内比较。"""
from __future__ import annotations
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
import json
from statistics import median
from ..基础 import ROOT, BATCHES, canonical, require, sha, write_csv, atomic, period
from .清洗 import brand_id, sale_channel, cents
from .归集 import currency, number


def roster(pack):
    """以站点和 ASIN 为键，合并多种关注原因，保留原来的统计范围。"""
    result = {}
    for obj in pack['observations']:
        site, segment, peer = obj['site'], obj['group'], obj['peer']
        leaders = [b for b in obj['brands'] + obj['extras'] if brand_id(b['label']) in {'anker','ugreen','soundcore'}]
        pools = [('榜首', obj['brands'][:1]), ('关注品牌', leaders), ('同档参照', peer['rows']),
                 ('自有', [peer['own']] if peer.get('own') else [])]
        for role, items in pools:
            for brand in items:
                item = brand['products'][0]
                key = site, item['asin']
                if key in result:
                    old = result[key]
                    require(brand_id(old['brand']) == brand_id(brand['label']) and segment == old['segment'],
                            '同站代表款品牌或品类冲突，请先复核')
                    if role not in old['roles']:
                        old['roles'].append(role)
                    continue
                if role in ('同档参照','自有'):
                    source, day = peer['pool'], peer['asOf']
                else:
                    source, day = ('榜单快照', pack['asOf']) if brand.get('rank') else ('商品检索', peer['refDate'])
                result[key] = dict(site=site, segment=segment, asin=item['asin'], brand=brand['label'],
                    roles=[role], pool=source, day=day, detail=item.get('check'), item=item,
                    currency=pack['sites'][site][1], leaf=item['leaf'])
    return sorted(result.values(), key=lambda rec:(rec['site'],rec['segment'],rec['asin']))


def ingest_details(conn, config):
    """只对新增证据取原件。不保存卖家身份或其账号编号，负值和零另存原始标记。"""
    added = 0
    for ref in conn.execute("""SELECT e.* FROM evidence e LEFT JOIN detail_observation d USING(source_id)
                               WHERE e.source_type='product_detail' AND d.source_id IS NULL ORDER BY e.fetched,e.source_id"""):
        args = json.loads(ref['arguments'])
        site, requested = args['amz_site'], args['asin']
        if site not in config['sites']:
            continue
        path = ROOT.parent / ref['source_path']
        require(path.resolve() == path.absolute() and path.resolve().is_relative_to(ROOT.parent), '单品原件路径异常')
        data = path.read_bytes()
        require(sha(data)==ref['source_sha'], '单品复查原件与归档不一致')
        doc = json.loads(data)
        require(args == doc['args'] and doc['time'] == ref['fetched'] and doc['tool']=='product_detail', '单品复查请求与归档不符')
        response = doc['response']
        item = response['data']
        require(item['asin'] == requested, '复查商品编号不符')
        code = currency(response.get('doc',{}).get('price'),config['sites'][site][1])
        price = cents(item.get('price')) if code!='待核' else None
        units = number(item.get('monthly_sales_volume'))
        fba = item.get('is_fba')
        nodes = [str(x[1]) for x in item.get('sub_category') or [] if isinstance(x,list) and len(x)>=2]
        conn.execute('INSERT INTO detail_observation VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',(
            ref['source_id'], ref['fetched'], site, requested, item.get('brand') or '', item.get('parent_asin')or'',
            price/100 if price else None, code, units if type(units)is int and units>0 else None,
            canonical(item.get('monthly_sales_volume')), sale_channel(item.get('buybox_seller')),
            int(fba) if type(fba)is bool else None, canonical(sorted(set(nodes)))))
        added += 1
    return added


def gap(primary, secondary):
    if type(primary)is not int or primary<=0 or type(secondary)is not int or secondary<=0:
        return None
    return float((Decimal(secondary-primary)*100/Decimal(primary)).quantize(Decimal('.01'),rounding=ROUND_HALF_UP))


def track(conn,run,pack,*,out=None):
    """保存固定名单，并从来源表和单品原件逐条复验。每个版本的清单保持不可变。"""
    header = ['站点','品类','细类','品牌','ASIN','关注原因','主样本','样本日','原币','样本价','样本预估月销件',
              '详情日','详情价','详情预估月销件','详情原始量标记','详情相对主样本差异%','核查标记','详情卖家方式','详情FBA','样本来源','原件行','详情来源']
    audit = []
    current = conn.execute('SELECT * FROM market_run WHERE run_id=?',(run,)).fetchone()
    require(current and current['summary_sha']==sha(canonical(pack).encode()),'待跟踪范围与核准摘要不同')
    config = json.loads(current['rule_json'])
    counts = Counter()
    ids = {}
    for row in conn.execute('SELECT source_id FROM coverage WHERE run_id=?',(run,)):
        ref = row[0]
        require(ref[:12]not in ids,'来源编号前缀存在冲突')
        ids[ref[:12]] = ref
    with conn:
        ingest_details(conn,config)
        for watch in roster(pack):
            t, ck = watch['item'], watch['detail']
            s, asin = watch['site'], watch['asin']
            ref = ids[t['evidence']]
            original = conn.execute("""SELECT site,asin,brand,period,pool,units,segment FROM selected_products
                WHERE run_id=? AND source_id=? AND line=? AND state='纳入' AND asin=?""",(run,ref,t['row'],asin)).fetchall()
            require(len(original)==1,'主样本无法唯一定位 '+s+'/'+asin)
            a=original[0]
            require((a['site'],brand_id(a['brand']),a['period'],a['pool'],a['units'],a['segment'])==
                    (s,brand_id(watch['brand']),watch['day'],watch['pool'],t['units'],watch['segment']),'主样本明细与页面不一致 '+asin)
            detail_id=ids[ck['ref']] if ck else None
            values=(run,s,asin,watch['segment'],watch['brand'],watch['leaf'],canonical(watch['roles']),watch['pool'],
                    watch['day'],ref,t['row'],t['price'],t['units'],watch['currency'],detail_id)
            conn.execute('INSERT OR IGNORE INTO watch_item VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',values)
            require(tuple(conn.execute('SELECT * FROM watch_item WHERE run_id=? AND site=? AND asin=?',(run,s,asin)).fetchone())==values,
                    '旧名单锁定，新增或修改请用新批次')
            d=conn.execute('SELECT * FROM detail_observation WHERE source_id=?',(detail_id,)).fetchone() if ck else None
            if ck:
                require(d and (d['site'],d['asin'],brand_id(d['brand']),d['units'],d['price'],d['fetched'][:10],d['fba'],d['seller_type'])==
                        (s,asin,brand_id(watch['brand']),ck['units'],ck['price'],ck['date'],ck['fba'],ck['store']),'单品二次核查与原件不符 '+asin)
            deviation=gap(t['units'],d['units']) if d else None
            status=('缺匹配详情' if not d else '详情缺正销量' if deviation is None else '同值' if d['units']==t['units'] else
                    '相差至少10%' if abs(d['units']-t['units'])*10>=t['units'] else '差异不足10%')
            counts[status]+=1
            audit.append([s,pack['groups'][watch['segment']],pack['labels'][watch['leaf']],watch['brand'],asin,'、'.join(watch['roles']),
                watch['pool'],watch['day'],watch['currency'],t['price'],t['units'],d['fetched'][:10] if d else '',d['price'] if d else None,
                d['units'] if d else None,d['raw_volume'] if d else '',deviation,status,d['seller_type'] if d else '',
                '待核' if not d or d['fba'] is None else '是' if d['fba'] else '否',ref,t['row'],detail_id or ''])
    require(len(audit)==conn.execute('SELECT COUNT(*) FROM watch_item WHERE run_id=?',(run,)).fetchone()[0],'重点商品名单不一致')
    rank={'相差至少10%':0,'缺匹配详情':1,'详情缺正销量':2,'差异不足10%':3,'同值':4}
    audit.sort(key=lambda x:(rank[x[16]],-abs(x[15]or 0),x[0],x[4]))
    def stats(items):
        a=[abs(x[15]) for x in items if x[15] is not None]
        return {'n':len(items),'comparable':len(a),'medianAbsDiffPct':round(median(a),2) if a else None,
                'outcomes':dict(Counter(x[16]for x in items))}
    proof={'run':run,'asOf':pack['asOf'],'summary':stats(audit),
        'byPool':{k:stats([x for x in audit if x[6]==k])for k in sorted({x[6]for x in audit})},
        'bySite':{k:stats([x for x in audit if x[0]==k])for k in sorted({x[0]for x in audit})}}
    if out:
        write_csv(out/'11_重点款二次核查.csv',header,audit,sealed=True)
        atomic(out/'重点款核查.json',json.dumps(proof,ensure_ascii=False,indent=2),sealed=True)
    return proof


def watch_ids(conn,asof):
    """最近十二个完整月及本期已启用名单，按站点和 ASIN 去重。不扫描全站。"""
    return set(tuple(r)for r in conn.execute("""SELECT DISTINCT w.site,w.asin FROM watch_item w JOIN market_run r USING(run_id)
        JOIN report_asset b ON b.sha=r.summary_sha AND b.part='DDATA' AND b.source_key='_fiveMarkets'
        WHERE r.as_of BETWEEN ? AND ?""",(period(asof)[0]+'-01',asof)))


def trace(conn,site,asin,limit=24):
    return [dict(r) for r in conn.execute("""SELECT fetched,site,asin,brand,price,currency,units,
        CASE WHEN units IS NULL THEN '缺正销量' ELSE '可核' END AS volumeStatus,
        seller_type,fba,substr(source_id,1,12) AS ref FROM detail_observation
        WHERE site=? AND asin=? ORDER BY fetched DESC,source_id DESC LIMIT ?""",(site,asin,limit))]

