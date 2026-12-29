"""每次分析在相同取数范围内选择一个完整版本。缺项单列，不以旧行填补最新榜单。"""
from __future__ import annotations
import datetime as dt
import json
from collections import Counter,defaultdict
from ..基础 import ROOT,BATCHES,period,require,canonical,sha,raw_folder,batch_date
from .清洗 import classify_batch,brand_id,classify,cents,sale_channel
from .采集 import calls,previous

def verify_search_currencies(rows,p):
    """用已由 doc 明确确认本币的榜单快照作为锚点，按站点交叉验证商品检索价格是否为本币。"""
    top_prices=defaultdict(list)
    srch_prices=defaultdict(list)
    for r in rows:
        site=r['site'];price=r['price']
        if type(price)not in(int,float)or price<=0:continue
        expected=p['sites'][site][1]
        if r['pool']=='榜单快照' and r['currency']==expected:
            top_prices[(site,r['asin'])].append(float(price))
        elif r['pool']=='商品检索':
            srch_prices[(site,r['asin'])].append(float(price))
    report={}
    for site,(_,expected)in p['sites'].items():
        ratios=[]
        for (s,asin),tvals in top_prices.items():
            if s!=site:continue
            svals=srch_prices.get((s,asin))
            if not svals:continue
            tavg=sum(tvals)/len(tvals);savg=sum(svals)/len(svals)
            if tavg>0:ratios.append(savg/tavg)
        ratios.sort();n=len(ratios)
        if n:
            med=ratios[n//2] if n%2 else (ratios[n//2-1]+ratios[n//2])/2
            w15=sum(0.85<=x<=1.15 for x in ratios)/n
        else:
            med=None;w15=0.0
        if site=='US':
            report[site]={'expectedCurrency':expected,'matchedAsins':n,'medianPriceRatio':round(med,4) if med is not None else None,
                'within15Pct':round(w15*100,1),'verified':True,'basis':'doc_confirmed'}
        else:
            passed=bool(n>=20 and med is not None and 0.95<=med<=1.05 and w15>=0.85)
            report[site]={'expectedCurrency':expected,'matchedAsins':n,'medianPriceRatio':round(med,4) if med is not None else None,
                'within15Pct':round(w15*100,1),'verified':passed,'basis':'cross_interface_verified' if passed else 'unverified'}
    return report

def load_universe(con,tag,p):
    asof=batch_date(tag);months=period(asof)
    site_nodes={(s,n)for s,o in p['nodes'].items()for n in o.values()}
    source_ids=set();valid_files=set()
    snapshots={}
    top_batch=tag
    ref=BATCHES/tag/'批次引用.json'
    if ref.is_file():
        rule=json.loads(ref.read_bytes());top_batch=rule['base']
        require(rule['purpose']=='supplement' and batch_date(top_batch)==asof and tag!=top_batch and
                sha((BATCHES/top_batch/'Sorftime/查询记录.jsonl').read_bytes())==rule['baseLog'],'所引整批榜单的日期或原始清单不符')
        require(all(x['tool'] in ('product_detail','product_trend')for x in calls(tag)),'补充批禁止重选部分榜单')
    # 同参数跨批次按取得时间选择，仍给出获取日。禁止迟于 as-of 的快照穿越进旧版。
    index={}
    allowed_batches=[t for t in previous(asof) if t[:8]<tag[:8] or (t[:8]==tag[:8]and
        int(t.partition('_v')[2]or 1)<=int(tag.partition('_v')[2]or 1))]
    for b in allowed_batches:
        for x in calls(b):
            if x['status']=='ok':valid_files.add(x['sha256'])
    for row in con.execute('SELECT * FROM evidence ORDER BY fetched DESC, source_id'):
        if row['source_type'] in ('历史清洗表','四品类历史宏观表'):
            if row['fetched'][:4].isdigit()and row['fetched'][:10]>asof:continue
            source_ids.add(row['source_id']);continue
        if row['source_sha']not in valid_files or row['fetched'][:10]>asof:continue
        a=json.loads(row['arguments']);s=a['amz_site'];n=a.get('node_id')
        if row['source_type']=='category_products':
            if (s,n)not in site_nodes:continue
            if 'query_date'in a:
                if a['query_date'][:7]not in months:continue
                k=(s,n,a['query_date'][:7])
            else:
                # 当天每一个节点必须有本批原件，修订批不能拿旧版补残缺的文件。
                if ('/'+top_batch+'_Sorftime_')not in row['source_path']:continue
                k=(s,n,'current')
            if k in snapshots:continue
            snapshots[k]=row['source_id']
        elif row['source_type']=='product_search':
            if (s,n)not in site_nodes:continue
            k=('商品检索',s)
            if k not in index:index[k]=row['fetched'][:10]
            if row['fetched'][:10]!=index[k]:continue
        elif row['source_type']in('product_trend','category_trend','category_report','category_tree','category_products_extended_report'):
            k=(row['source_type'],s,n,a.get('asin'),a.get('type'),a.get('query_date'),a.get('trend_index'))
            if k in index:continue
            index[k]=row['fetched'][:10]
        source_ids.add(row['source_id'])
    missing=[(s,n)for s,n in sorted(site_nodes)if (s,n,'current')not in snapshots]
    require(not missing,'榜单批次不完整，保持上一版。仍缺 '+str(missing[:6]))
    con.execute('DROP TABLE IF EXISTS temp.chosen')
    con.execute('CREATE TEMP TABLE chosen(source_id TEXT PRIMARY KEY)')
    con.executemany('INSERT INTO chosen VALUES(?)',[(x,)for x in sorted(source_ids)])
    rows=[dict(x)for x in con.execute("""SELECT * FROM product_observation JOIN chosen USING(source_id)
      WHERE pool!='品牌月表' AND as_of<=? AND period>=? ORDER BY site,pool,period,node,asin,source_id,line""",(asof,months[0]))
          if (x['site'],x['node'])in site_nodes]
    # 单品复查只补充同站同款的节点证据与成交按钮履约标识，不覆盖原检索读数。
    details={}
    for b in con.execute("SELECT * FROM evidence JOIN chosen USING(source_id) WHERE source_type='product_detail' ORDER BY fetched"):
        a=json.loads(b['arguments']);s=a['amz_site']
        x=json.loads((ROOT.parent/b['source_path']).read_bytes())['response']
        info=x['data']
        if info.get('asin')!=a['asin']:continue
        details[s,a['asin']]=(b,info,x.get('doc',{}))
    for r in rows:
        proof=details.get((r['site'],r['asin']))
        if not proof or r['pool']not in ('商品检索','榜单快照'):continue
        b,info,doc=proof
        if brand_id(info.get('brand'))!=brand_id(r['brand']):continue
        t=b['fetched'][:10]
        if abs((dt.date.fromisoformat(t)-dt.date.fromisoformat(r['as_of'])).days)>2:continue
        if not r['category_label'] and r['node']in {str(u[1])for u in info.get('sub_category')or[]if len(u)>1}:r['nodeProof']=b['source_id']
        from .归集 import currency
        ccy=currency(doc.get('price'),p['sites'][r['site']][1])
        price=cents(info.get('price')) if ccy!='待核' else None
        method=info.get('is_fba')
        r['verified']={'date':t,'price':price/100 if price else None,'ref':b['source_id'][:12],
            'units':info.get('monthly_sales_volume') if (info.get('monthly_sales_volume')or 0)>0 else None,
            'store':sale_channel(info.get('buybox_seller')),'fba':method if type(method)is bool else None}
    # 用已确认本币的榜单快照作为锚点，按站点交叉验证商品检索价格币种
    verified_currencies=verify_search_currencies(rows,p)
    # 同站点、同品牌、同款的更早完整标题可作无线属性旁证，从不借用其销量。
    audio_nodes={(s,n)for s,nodes in p['nodes'].items()for k,n in nodes.items()if k in p['groups']['audio']['leaves']}
    wireless={}
    for r in rows:
        if (r['site'],r['node'])not in audio_nodes or not r['category_label']:continue
        if classify('audio','',r['title']):continue
        key=(r['site'],brand_id(r['brand']),r['asin'])
        if key not in wireless or r['period']<wireless[key][0]:wireless[key]=(r['period'],r['source_id'])
    classified=classify_batch(rows,p,wireless,verified_search_currencies=verified_currencies)
    facts=defaultdict(list)
    for r in classified:facts[r['pool'],r['site'],r['group'],r['period']].append(r)
    return facts,source_ids,verified_currencies

def metadata(con,p,months):
    trend={};reports={};asin={};vintage={};parents=defaultdict(list)
    for r in con.execute("""SELECT m.*,e.fetched FROM node_metric m JOIN chosen USING(source_id)
          JOIN evidence e USING(source_id) ORDER BY e.fetched"""):
        val=r['raw_value'];k=(r['site'],r['node'])
        if r['measure']=='Top100月趋势'and r['period'] in months:
            trend.setdefault(k,{})[r['period']]=int(val)if val is not None and val>0 and int(val)==val else None
            vintage[k]=r['fetched'][:10]
        elif len(r['period'])==10 and val and val>0:
            reports.setdefault(k,{})[r['measure']]=[r['period'],val]
    for r in con.execute("""SELECT m.*,e.fetched FROM asin_metric m JOIN chosen USING(source_id)
          JOIN evidence e USING(source_id) ORDER BY e.fetched"""):
        if r['period']in months and r['measure']=='ASIN趋势' and r['raw_value'] is not None:
            key=(r['site'],r['asin']);v=r['raw_value']
            asin.setdefault(key,{})[r['period']]=int(v) if v>0 and int(v)==v else None
    for r in con.execute("SELECT * FROM evidence JOIN chosen USING(source_id) WHERE source_type='category_tree'"):
        a=json.loads(r['arguments'])
        if a['amz_site']!='US':continue
        raw=json.loads((ROOT.parent/r['source_path']).read_bytes())
        for item in raw['response']['data']:
            parents[a['amz_site'],str(item['node_id'])].append([a['node_id'],item['category_name']])
    return trend,reports,asin,vintage,parents

