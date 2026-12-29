"""五类市场是独立日期的研究快照，其中的金额单位按站点锁定。"""
import datetime as dt
import math,re,json
from pathlib import Path
def ok(test,why):
    if not test:raise ValueError('五类市场 / '+why)
def validate_market(packet):
    ok(packet.get('schema')==1 and packet['source']=='Sorftime','资料版本错误')
    date=dt.date.fromisoformat(packet['asOf'])
    i=date.year*12+date.month-1
    ok(packet['months']==['%04d-%02d'%(n//12,n%12+1)for n in range(i-12,i)],'历史应为最近十二个完整月')
    ok(set(packet['groups'])=={'audio','bank','cable','hub','charger'},'类别集合不符')
    ok(re.fullmatch('[a-f0-9]{64}',packet['ruleSha']),'规则摘要错误')
    seen=set();nodes=set()
    for r in packet['observations']:
        site=r['site'];g=r['group'];key=(site,g)
        ok(site in packet['sites'] and g in packet['groups'] and key not in seen,'重复或未知分析范围');seen.add(key)
        ok(packet['sites'][site][1]=={'US':'USD','DE':'EUR','FR':'EUR','IT':'EUR','ES':'EUR','GB':'GBP','JP':'JPY','CA':'CAD','AU':'AUD','MX':'MXN','BR':'BRL','IN':'INR','SA':'SAR','AE':'AED'}.get(site),'币种与站点不符')
        ok(r['raw']==sum(r['state'].values())and r['n']==r['state'].get('纳入',0)and r['raw']==sum(x['raw']for x in r['nodes']),'样本状态数不守恒')
        ok(0<=r['priceN']<=r['n']<=r['raw'] and 0<=r['pricedUnits']<=r['units']and r['n']<=r['units'],'量价分母错误')
        ok(r['n']==sum(x['n']for x in r['nodes']),'节点去重与汇总不符')
        for z in r['nodes']:
            ok(re.fullmatch(r'\d+',z['id'])and (site,z['id'])not in nodes,'同站节点重复或编号错误')
            nodes.add((site,z['id']))
            ok(len(z['curve'])==12 and all(x is None or type(x)is int and x>0 for x in z['curve']),'月趋势缺失标记不符')
            ok(z['leaf']in packet['labels']and (site!='US'or z['parents']),'节点缺证据')
        if any('distribution' in z for z in r['nodes']):
            lanes=[z.get('distribution') for z in r['nodes']]
            ok(all(lanes),'同组细类缺少统计')
            for field in ('n','units','pricedUnits','priceN'):
                ok(sum(x[field]for x in lanes)==r[field],'细类无法还原品类总数 '+field)
            ok(sorted(pair for x in lanes for pair in x['samples'])==sorted(r['samples']),'细类价量明细与品类不一致')
            for z,x in zip(r['nodes'],lanes):
                ok(x['n']==z['n'] and len(x['samples'])==x['priceN'] and sum(v[1]for v in x['samples'])==x['pricedUnits'],'细类款数或价量不一致')
                ok(len(x['bands'])==len(r['bands']),'细类与品类使用了不同价段')
                for b,parent in zip(x['bands'],r['bands']):
                    ok((b['lo'],b['hi'])==(parent['lo'],parent['hi']),'细类区间边界不一致')
                    values=[v for a,v in x['samples']if a>=b['lo']*100 and (b['hi']is None or a<b['hi']*100)]
                    ok(len(values)==b['n'] and sum(values)==b['units'],'细类价格段无法还原')
                    ok(b['qualified']==(b['n']>=packet['quality']['minBin']),'细类样本下限不符')
                if x['main'] is not None:
                    main=x['bands'][x['main']]
                    ok(x['priceOk'] and main['qualified'] and main['units']==max(a['units']for a in x['bands']),'细类主力价位不符')
                ok(all(v['topUnits']<=v['units']<=x['units'] and re.fullmatch(r'[A-Z0-9]{10}',v['asin'])for v in x['picks']),'细类代表款不符')
        if 'samples'in r:
            samples=r['samples']
            ok(len(samples)==r['priceN'] and sum(x[1] for x in samples)==r['pricedUnits'] and all(
                type(v)is int and v>0 for row in samples for v in row),'价量明细无法对账')
        bands=r['bands'];ok(bands[0]['lo']==0 and bands[-1]['hi']is None,'价格段首尾不完整')
        ok(sum(x['n']for x in bands)==r['priceN']and sum(x['units']for x in bands)==r['pricedUnits'],'价格段数值不守恒')
        for j,b in enumerate(bands):
            ok((b['hi']is None or b['hi']>b['lo'])and (j==0 or bands[j-1]['hi']==b['lo']),'价格段重叠或缺口')
            ok((not b['n'] and b['range']is None)or (b['n']>0 and len(b['range'])==5 and sorted(b['range'])==b['range']),'分位数异常')
            ok(b['qualified']==(b['n']>=packet['quality']['minBin']),'价带最小样本判断错误')
            if 'samples'in r:
                members=[u for p,u in samples if p>=100*b['lo'] and (b['hi'] is None or p<100*b['hi'])]
                ok(len(members)==b['n'] and sum(members)==b['units'],'单款明细与价带分配不符')
            if b['n']:
                t=b['sample'];ok(t['price']>=b['lo']and (b['hi']is None or t['price']<b['hi'])and t['units']==b['range'][-1],'价带示例不匹配')
        if r['main']is not None:
            leader=bands[r['main']]
            ok(r['volumeOk']and r['priceOk']and leader['qualified'] and leader['units']==max(b['units']for b in bands),'主力价格段不符合样本要求')
        ok(all(0<x['units']<=r['units'] and x['n']<=r['n']for x in r['brands']),'品牌销量或款数异常')
        ok(sum(x['units']for x in r['brands'])<=r['units'],'头部品牌重复累计')
        ok(r['peer']['basis']in ('same','transfer','market','thin','insufficient'),'未知可比口径')
        for summary in r['peer']['rows']:
            ok(0<=summary['score']<=100 and 0<summary['weight']<=100,'匹配依据异常')
        for a in r['brands']+r['extras']+r['peer']['rows']+([r['peer']['own']]if 'own'in r['peer']else[]):
            ok(0<a['priceN']<=a['n']if a['price']is not None else a['priceN']==0,'缺失价格被补算')
            if a.get('trend'):ok(len(a['trend'])==12,'品牌月度错位')
            for row in a['products']:
                ok(0<row['units']<=a['units']and re.fullmatch('[A-Z0-9]{10}',row['asin'])and row['label'].casefold()==a['label'].casefold(),'代表款不属于指定品牌')
                ok(re.fullmatch('[a-f0-9]{12}',row['evidence']) and row['row']>=1,'原件定位缺失')
                if 'flow'in row:ok(len(row['flow'])==12,'单品历史错位')
        if r['history']:ok([m[0]for m in r['history']['rows']]==packet['months'],'区间榜单月份错位')
        if 'weightedAsp' in r:
            ok((r['weightedAsp'] is None and r['priceN']==0) or (type(r['weightedAsp']) in (int,float) and r['weightedAsp']>0 and math.isfinite(r['weightedAsp'])),'量权均价异常')
        if 'weightedMedianPrice' in r:
            ok((r['weightedMedianPrice'] is None and r['priceN']==0) or (type(r['weightedMedianPrice']) in (int,float) and r['weightedMedianPrice']>0 and math.isfinite(r['weightedMedianPrice'])),'量权中位价异常')
        if 'subforms' in r:
            sfs=r['subforms']
            ok(sum(x['n'] for x in sfs)==r['n'] and sum(x['units'] for x in sfs)==r['units'],'细分形态款数或销量不守恒')
            ok(sum(x['priceN'] for x in sfs)==r['priceN'] and sum(x['pricedUnits'] for x in sfs)==r['pricedUnits'],'细分形态有价样本不守恒')
        if r.get('focusSlice') is not None:
            fs=r['focusSlice']
            ok(0<=fs['n']<=r['n'] and 0<=fs['units']<=r['units'] and 0<=fs['priceN']<=fs['n'] and 0<=fs['pricedUnits']<=fs['units'],'聚焦切片越界')
            ok(sum(b['n'] for b in fs['bands'])==fs['priceN'] and sum(b['units'] for b in fs['bands'])==fs['pricedUnits'],'聚焦切片价带不守恒')
            ok(len(fs['samples'])==fs['priceN'] and sum(v[1] for v in fs['samples'])==fs['pricedUnits'],'聚焦切片逐款明细不守恒')
            if site=='ES' and g=='audio':
                ok(fs.get('incomplete') is True and 'in_ear' in fs.get('missingLeaves',[]),'西班牙站音频聚焦切片须标明缺 in_ear 节点')
        if 'qualityScorecard' in r:
            qs=r['qualityScorecard']
            ok(0<=qs['purityFocusPctN']<=100 and 0<=qs['purityFocusPctUnits']<=100,'纯度占比越界')
            pa=qs['parentHeldAudit']
            ok(pa['groups']==pa['sameUnitsGroups']+pa['diffUnitsGroups']+pa['zeroUnitsGroups'] and pa['sameUnitsDedupVolume']>=0,'同父体隔离审计不守恒')
    if 'currencyVerification' in packet:
        for s,cv in packet['currencyVerification'].items():
            ok(s in packet['sites'] and cv['expectedCurrency']==packet['sites'][s][1],'币种核验站点不匹配')
            if s!='US' and cv['verified']:
                ok(cv['matchedAsins']>=20 and 0.95<=cv['medianPriceRatio']<=1.05 and cv['within15Pct']>=85.0,'非美币种交叉核验未达门槛')
    if packet.get('focusGaps',{}).get('tag'):
        tg=packet['focusGaps']['tag'];tot=tg['totals']
        ok(tg['status']=='track_a_only_gap_in_five_markets' and 'ES' in tg['missingSites'],'防丢卡缺口口径不完整')
        ok(0<=tot['cardRows']<=tot['rows'] and 0<=tot['cardUnits']<=tot['units'],'防丢卡卡片占比越界')
    ok(seen=={(s,g)for s in packet['sites']for g in packet['groups']},'站点品类矩阵不全')
    return packet

def load_market(board):
    path=Path(board)/'经营分析/资料/五类市场.json'
    ok(path.is_file() and path.resolve()==path.absolute() and 1<path.stat().st_size<3000000,'缺少经核验的研究数据')
    raw=path.read_text('utf-8-sig')
    ok(not re.search(r'(?i)api[_-]?key\s*["=:]|bearer\s+[a-z0-9]{12}|[?&](?:key|token)=|file://|[a-z]:\\(?:users|个人资料)|"seller_id"|buybox_seller_id|authorization:',raw),'资料存在私有字段')
    def unique(pairs):
        data=dict(pairs);ok(len(pairs)==len(data),'重复键');return data
    return validate_market(json.loads(raw,object_pairs_hook=unique,parse_constant=lambda x:ok(False,'非实数')))

