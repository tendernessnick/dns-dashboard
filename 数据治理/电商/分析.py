"""五类市场的可重算统计。来源、月份和站点始终作为分组键。"""
from __future__ import annotations
import datetime as dt
from collections import Counter,defaultdict
from decimal import Decimal,ROUND_HALF_UP
from math import floor,log
from ..基础 import ROOT,period,require,canonical,sha,batch_date
from .清洗 import brand_id,name,evidence_tags,UNKNOWN,match,fold
from .规范 import (SUBFORM_LABELS,FOCUS_SUBFORMS,COMPANY_FOCUS_CATEGORIES,
                  classify_subform,weighted_price_stats,summarize_tag_gap)
from .样本 import load_universe,metadata
def rnd(x,n=1):
    return float(Decimal(str(x)).quantize(Decimal(1).scaleb(-n),rounding=ROUND_HALF_UP))
def pct(x,total):
    return rnd(100*x/total,2)if total>0 else None
def quantile(values,q):
    t=sorted(values)
    if not t:return None
    pos=(len(t)-1)*q;i=floor(pos)
    return t[i]+(pos-i)*(t[min(i+1,len(t)-1)]-t[i])
def dist(vals,scale=1):
    return [rnd(quantile(vals,q)/scale,2)for q in (0,.25,.5,.75,1)] if vals else None
def valid(items):return [x for x in items if x['state']=='纳入']
def by_brand(items):
    d=defaultdict(list)
    for x in items:
        if x['key'] and x['key'] not in UNKNOWN:d[x['key']].append(x)
    return sorted(d.items(),key=lambda pair:(-sum(r['units']for r in pair[1]),pair[0]))
def tally(items):
    return sum(x['units']for x in items)
def by_price(items,bands,minimum):
    rows=[x for x in items if x['money']];grand=tally(rows)
    result=[]
    for lo,hi in zip([0]+bands,bands+[None]):
        group=[x for x in rows if lo*100<=x['money']and(hi is None or x['money']<hi*100)]
        vals=[x['units']for x in group];n=len(group)
        result.append({'lo':lo,'hi':hi,'n':n,'units':sum(vals),'mix':pct(n,len(rows)),'share':pct(sum(vals),grand),
             'range':dist(vals),'qualified':n>=minimum,'topShare':pct(max(vals,default=0),sum(vals)),
             'topAsin':min(group,key=lambda x:(-x['units'],x['asin']))['asin'] if group else None})
    require(sum(b['units']for b in result)==grand and sum(b['n']for b in result)==len(rows),'价带不守恒')
    return result
def leaf_distribution(raw, leaf, limits, policy):
    """按全品类去重后的唯一归属细类分解。子表合起来必须还原母表。"""
    q=policy['quality']
    members=valid(raw)
    priced=[x for x in members if x['money']]
    buckets=by_price(members,limits,q['minBin'])
    n,missing=len(members),sum(x['state']=='缺销量'for x in raw)
    usable=n>=q['minGroup'] and n/(n+missing or 1)>=q['minVolumeCoverage']
    price_ok=bool(usable and len(priced)/(n or 1)>=q['minPriceCoverage'])
    lead=max(range(len(buckets)),key=lambda i:buckets[i]['units'])
    if not price_ok or not buckets[lead]['qualified']:lead=None
    observed=by_brand(members)
    focus={brand_id(x) for x in policy['own']+policy['anchors']+policy['adjacentBrands']}
    picks=[]
    for i,(key,items) in enumerate(observed):
        if i>=1 and key not in focus:continue
        best=min(items,key=lambda x:(-x['units'],x['asin']))
        require(best['leaf']==leaf,'细类归属异常')
        picks.append({'label':name(best['brand']),'n':len(items),'units':tally(items),'asin':best['asin'],
          'topUnits':best['units'],'price':best['money']/100 if best['money'] else None,
          'evidence':best['source_id'][:12],'row':best['line']})
    w_asp,w_med=weighted_price_stats([(x['money'],x['units'])for x in priced])
    return {'n':n,'missing':missing,'units':tally(members),'priceN':len(priced),'pricedUnits':tally(priced),
      'samples':sorted([[x['money'],x['units']]for x in priced]),'prices':dist([x['money']for x in priced],100),
      'weightedAsp':w_asp,'weightedMedianPrice':w_med,
      'bands':buckets,'main':lead,'priceOk':price_ok,'volumeOk':usable,'picks':picks}

def subform_breakdown(items,group):
    """按细分形态统计款数、销量与价位，确保合计数与母表严格守恒。"""
    labels=SUBFORM_LABELS[group];focus_set=FOCUS_SUBFORMS[group]
    total_n=len(items);total_u=tally(items)
    buckets=defaultdict(list)
    for x in items:
        sf=x.get('subform') or classify_subform(group,x['leaf'],x['title'])
        buckets[sf].append(x)
    out=[]
    for key,label in labels.items():
        rows=buckets.pop(key,[])
        priced=[x for x in rows if x['money']]
        w_asp,w_med=weighted_price_stats([(x['money'],x['units'])for x in priced])
        p_dist=dist([x['money']for x in priced],100)
        u=tally(rows)
        out.append({'key':key,'label':label,'focus':key in focus_set,'n':len(rows),'units':u,
            'priceN':len(priced),'pricedUnits':tally(priced),
            'shareN':pct(len(rows),total_n) or 0.0,'shareUnits':pct(u,total_u) or 0.0,
            'medianPrice':p_dist[2] if p_dist else None,'weightedAsp':w_asp,'weightedMedianPrice':w_med})
    for key,rows in sorted(buckets.items()):
        priced=[x for x in rows if x['money']]
        w_asp,w_med=weighted_price_stats([(x['money'],x['units'])for x in priced])
        p_dist=dist([x['money']for x in priced],100)
        u=tally(rows)
        out.append({'key':key,'label':key,'focus':key in focus_set,'n':len(rows),'units':u,
            'priceN':len(priced),'pricedUnits':tally(priced),
            'shareN':pct(len(rows),total_n) or 0.0,'shareUnits':pct(u,total_u) or 0.0,
            'medianPrice':p_dist[2] if p_dist else None,'weightedAsp':w_asp,'weightedMedianPrice':w_med})
    return out

def build_focus_slice(site,group,items,limits,policy):
    """为聚焦品类抽取纯净形态切片（如无线耳机中的 TWS+OWS、充电器中的墙充+有线桌面站）。"""
    if group not in ('audio','charger','cable','bank'):return None
    focus_set=FOCUS_SUBFORMS[group]
    subset=[x for x in items if (x.get('subform') or classify_subform(group,x['leaf'],x['title'])) in focus_set]
    priced=[x for x in subset if x['money']]
    q=policy['quality']
    n=len(subset);u=tally(subset);pn=len(priced);pu=tally(priced)
    vol_ok=bool(n>=q['minGroup'])
    price_ok=bool(vol_ok and pn/(n or 1)>=q['minPriceCoverage'])
    bands=by_price(subset,limits,q['minBin'])
    opps=[(i,b) for i,b in enumerate(bands) if b['qualified'] and b['n'] and b['units']>0]
    lead=max(opps,key=lambda ib:ib[1]['units'])[0] if opps and price_ok else None
    if lead is not None and bands[lead]['units']<max(r['units']for r in bands):lead=None
    w_asp,w_med=weighted_price_stats([(x['money'],x['units'])for x in priced])
    br=by_brand(subset)
    top_brands=[]
    for rank_i,(k,rows) in enumerate(br[:5],1):
        best=min(rows,key=lambda x:(-x['units'],x['asin']))
        b_prices=[x['money']for x in rows if x['money']]
        top_brands.append({'rank':rank_i,'label':name(best['brand']),'n':len(rows),'units':tally(rows),
            'share':pct(tally(rows),u),'price':rnd(quantile(b_prices,.5)/100,2) if b_prices else None,
            'topAsin':best['asin'],'topTitle':best['title'][:120],'topUnits':best['units']})
    missing_leaves=[]
    incomplete_note=''
    if group=='audio':
        for req_leaf in ('in_ear','open_ear'):
            if req_leaf not in policy['nodes'][site]:missing_leaves.append(req_leaf)
        if missing_leaves:
            incomplete_note=f"{policy['sites'][site][0]}站缺少 {'、'.join(policy['labels'][x] for x in missing_leaves)}（{', '.join(missing_leaves)}）目录节点，当前聚焦切片不代表该站完整 TWS/OWS 市场。"
    label_map={'audio':'聚焦 TWS + OWS（不含头戴/贴耳与骨传导）','charger':'聚焦墙充 / GaN + 有线桌面站（不含无线支架与传统笔电砖）',
               'cable':'聚焦 USB / Lightning / 雷电充数据线（不含打印机/老式线）','bank':'聚焦常规 / 磁吸 / 自带线便携充电宝'}
    slice_obj={'label':label_map[group],'subforms':sorted(focus_set),'n':n,'units':u,'priceN':pn,'pricedUnits':pu,
        'shareOfGroupN':pct(n,len(items)) or 0.0,'shareOfGroupUnits':pct(u,tally(items)) or 0.0,
        'prices':dist([x['money']for x in priced],100),'weightedAsp':w_asp,'weightedMedianPrice':w_med,
        'samples':sorted([[x['money'],x['units']]for x in priced]),'bands':bands,'main':lead,
        'volumeOk':vol_ok,'priceOk':price_ok,'cr3':pct(sum(tally(v)for _,v in br[:3]),u) if len(br)>=3 else None,
        'brands':top_brands,'missingLeaves':missing_leaves,'incomplete':bool(missing_leaves),'incompleteNote':incomplete_note}
    if group=='audio':
        bc=[x for x in items if (x.get('subform') or classify_subform(group,x['leaf'],x['title']))=='bone_conduction']
        slice_obj['boneConduction']={'n':len(bc),'units':tally(bc),'shareOfGroupUnits':pct(tally(bc),tally(items)) or 0.0}
    return slice_obj

def parent_held_audit(raw):
    """[BLOCKING-3] 保持主分母严格待核，同时量化披露同父体多 ASIN 被隔离的去重父体数与头部样例。"""
    held=[r for r in raw if r['state']=='待核' and r['reason']=='同父体多 ASIN']
    groups=defaultdict(list)
    for r in held:
        groups[r['parent'] or r['asin']].append(r)
    same_pos=diff_u=zero_u=0;dedup_vol=0;examples=[]
    for parent,rows in groups.items():
        uvals={r['units'] for r in rows}
        pos=[r['units'] for r in rows if type(r['units'])is int and r['units']>0]
        if len(uvals)==1 and len(pos)==len(rows):
            same_pos+=1;u=pos[0];dedup_vol+=u
            prices=[r['money'] for r in rows if r['money']]
            spread=rnd((max(prices)-min(prices))/min(prices)*100,1) if len(prices)>=2 and min(prices)>0 else 0.0
            examples.append({'parent':parent,'brand':name(rows[0]['brand']),'units':u,
                'asins':sorted({r['asin'] for r in rows}),'leaves':sorted({r['leaf'] for r in rows}),'priceSpreadPct':spread})
        elif not pos:
            zero_u+=1
        else:
            diff_u+=1
    examples.sort(key=lambda x:(-x['units'],x['parent']))
    return {'groups':len(groups),'rows':len(held),'sameUnitsGroups':same_pos,'diffUnitsGroups':diff_u,
        'zeroUnitsGroups':zero_u,'sameUnitsDedupVolume':dedup_vol,'topExamples':examples[:3]}

def recent_change(series):
    last=series[-3:];before=series[-6:-3]
    if len(before)!=3 or len(last)!=3 or any(v is None for v in last+before) or sum(before)==0:return None
    return rnd((sum(last)/sum(before)-1)*100)
def item(x,history,months):
    h=history.get((x['site'],x['asin']))
    out={'asin':x['asin'],'label':name(x['brand']),'leaf':x['leaf'],'title':x['title'][:310],'units':x['units'],
         'price':x['money']/100 if x['money']else None,'channel':x['channel'],'listed':x['listed'] if
          '2000-01-01'<x['listed']<=x['as_of'] and len(x['listed'])==10 else '',
         'tags':evidence_tags(x['group'],x['title']),'evidence':x['source_id'][:12], 'row':x['line']}
    if x.get('verified'):out['check']=x['verified']
    if x.get('nodeProof'):out['nodeProof']=x['nodeProof'][:12]
    if x.get('wirelessSource'):out['wirelessProof']=x['wirelessSource'][:12]
    if h:
        vals=[h.get(m)for m in months]
        out.update(flow=vals,move=recent_change(vals))
    return out
def summary(items):
    units=tally(items);n=len(items);prices=[r['money']for r in items if r['money']]
    by_model=Counter(r['channel']for r in items if r['channel']!='未识别')
    return {'n':n,'units':units,'price':rnd(quantile(prices,.5)/100,2)if prices else None,'priceN':len(prices),
        'third':pct(by_model['第三方'],sum(by_model.values())),'merchantN':sum(by_model.values()),
        'lane':dict(Counter(x['leaf']for x in items))}
def detail(items,history,months,limit=2):
    z=summary(items)
    leads=sorted(items,key=lambda x:(-x['units'],x['asin']))[:limit]
    z.update(label=name(leads[0]['brand']),products=[item(x,history,months)for x in leads],focus=pct(leads[0]['units'],z['units']))
    return z

def distance(x,y):
    if x is None or y is None or x<=0 or y<=0:return None
    return min(x,y)/max(x,y)
def peer_score(ref,candidate,weights):
    """缺维度时按已知权重归一，返回每一项和可用权重，避免把缺失填满。"""
    a=ref;b=candidate
    share=lambda x,k:x['lane'].get(k,0)/x['n']
    vals={'volume':distance(a['units'],b['units']),'range':distance(a['n'],b['n']),
          'price':distance(a['price'],b['price']) if a['priceN']>=a['n']*.5 and b['priceN']>=b['n']*.5 else None,
          'mix':sum(min(share(a,k),share(b,k))for k in a['lane'])if a['lane']and b['lane']else None,
          'route':1-abs(a['third']-b['third'])/100 if a['third']is not None and b['third']is not None and
                         a['merchantN']>=a['n']*.5 and b['merchantN']>=b['n']*.5 else None}
    used=sum(weights[k]for k,v in vals.items() if v is not None)
    total=rnd(100*sum(v*weights[k]for k,v in vals.items()if v is not None)/used)if used else None
    return total,used,{k:rnd(v*100)if v is not None else None for k,v in vals.items()}

def comparable_item(row):
    """销量相近只是第一层。先筛公司可讨论的产品形态，再谈品牌画像。"""
    s=fold(row['title']);g=row['group']
    if g=='charger':
        if match(r'4[.,]0\s*mm|barrel|round (?:tip|connector)|ac power cord|connector tip|square tip|for (?:hp |dell )?(?:usb.c )?dock|charg(?:e|ing) cable only|power cable only|raspberry|universal tips|switch adapter',s):return False
        return bool(match(r'\bgan\b|fast charging block|type[- ]?c|usb[- ]?c|\bpd\b|power delivery|usb typ c|充電器.{0,12}急速',s))
    if g=='bank':return bool(match(r'power[ -]?bank|portable charger|magnetic|batterie externe|bateria externa|モバイルバッテリー',s)) and not match(r'only for|battery pack for (?:heated|vr|camera|doorbell)|camera battery|trail camera|dji|starlink|quest [23]|security camera|for cpap|for arlo|for ring',s)
    if g=='cable':
        return bool(match(r'usb|type[- ]?c|lightning|thunderbolt',s)) and not match(r'charging adapter|usb[- ]?a? to dc |dc plug|ac adapter|usb to barrel|replacement for|cigarette lighter|female to|barrel|fire tv|roku |earphone|garmin|fitbit|watch charger|power supply|for (?:electric|ring|alexa|echo|wyze|security|led)|wall plug|charger plug|power cord for',s)
    if g=='hub':
        return bool(match(r'usb|thunderbolt|type[- ]?c|hdmi|docking|ドッキング',s))and not match(r'kvm switch|ps[45] |switch 2 dock|case only|steam deck dock|charging stand for|nintendo switch dock',s)
    return not match(r'\b(?:mono|trucker|call center|industrial|walkie talkie|hearing aid|hearing protection)\b|bluetooth headset with microphone|single ear|one ear|片耳専用',s)
def peers(current,own_groups,top,p,history,months,batch,source):
    """只在同站同池比较。无同类自有证据时提供探索对象并显式降低结论强度。"""
    data=by_brand(current);params=p['peers'];weights=params['weights']
    own={brand_id(x)for x in p['own']}
    skip={brand_id(x)for x in p['own']+p['anchors']+p['adjacentBrands']}|set(top[:3])
    own_rows=[r for r in current if r['key']in own]
    candidates=[]
    for key,items in data:
        if len(items)<params['minRecords'] or key in skip:continue
        strongest=max(items,key=lambda r:r['units'])
        if not comparable_item(strongest):continue
        if sum(comparable_item(x)for x in items)<len(items)*.5:continue
        candidates.append((key,items,summary(items)))
    if not candidates:return {'basis':'insufficient','rows':[],'asOf':batch,'pool':source}
    if own_rows:
        ref=summary(own_rows)
        basis='same'if len(own_rows)>=2 else 'thin'
    elif own_groups:
        obs=[summary(t)for t in own_groups.values()if len(t)>=2]
        if not obs:obs=[summary(t)for t in own_groups.values()]
        ref={'n':quantile([a['n']for a in obs],.5),'units':quantile([a['units'] for a in obs],.5),
             'price':None,'priceN':0,'third':None,'lane':{},'merchantN':0}
        good=[a['third'] for a in obs if a['third']is not None and a['merchantN']>=a['n']*.5]
        if good:ref.update(third=quantile(good,.5),merchantN=ref['n'])
        basis='transfer'
    else:
        arr=[c[2]for c in candidates]
        med=lambda k:quantile([r[k] for r in arr if r[k]is not None],.5)
        ref={'n':med('n'),'units':med('units'),'price':med('price'),'priceN':med('n'),
             'lane':{},'third':med('third'),'merchantN':med('n')}
        basis='market'
    # 没有同类自有样本时，用该类目有价商品的中位价作产品定位约束，不能拿扩展坞价格套给线材。
    if basis=='transfer':
        amount=[x['money']for x in current if x['money']]
        if amount and len(amount)>=.7*len(current):
            ref['price']=rnd(quantile(amount,.5)/100,2);ref['priceN']=ref['n']
    ref['priceBasis']='同站同类样本' if basis in ('transfer','market') else 'NOVOO 同类'
    out=[]
    for key,rows,b in candidates:
        total,weight,parts=peer_score(ref,b,weights)
        if total is None or parts['volume']<12.5 or parts['range']<12.5:continue
        if basis in ('same','thin')and parts['mix']==0:continue
        if parts['price']is not None and parts['price']<40:continue
        if ref['price'] and parts['price']is None:continue
        if 'third' in ref and ref['third']is not None and b['third']is not None and parts['route']is not None and parts['route']<25:continue
        out.append((total,weight,key,rows,parts))
    order=sorted(out,key=lambda q:(-q[0]*(.5+q[1]/200),-q[1],q[2]))
    selected=[]
    for score,w,k,rows,parts in order[:params['count']]:
        profile=detail(rows,history,months)
        profile['products']=detail([r for r in rows if comparable_item(r)],history,months)['products']
        selected.append({**profile,'score':rnd(score*(.5+w/200)),'knownScore':score,'weight':w,'components':parts})
    return {'basis':basis,'ref':ref,'pool':source,'asOf':batch,'compared':len(candidates),'referenceGroups':list(own_groups),
            'rows':selected}

def month_group(facts,s,g,months,p,tracked):
    panel=set(p['historyPanel'].get(s,[]))
    required=set(p['nodes'][s])&set(p['groups'][g]['leaves'])
    if not required<=panel:return None
    out=[];series={k:[]for k in sorted(tracked)}
    for m in months:
        rows=facts.get(('月内上榜',s,g,m),[])
        keep=valid(rows);n=len(rows)
        raw_by=Counter(o['leaf']for o in rows)
        coverage=len(keep)/(len(keep)+sum(x['state']=='缺销量'for x in rows) or 1)
        eligible=required<=set(raw_by) and len(keep)>=p['quality']['minGroup'] and coverage>=p['quality']['minVolumeCoverage']
        val=tally(keep) if eligible else None
        out.append([m,val,len(keep),n])
        for k in series:
            members=[r for r in keep if r['key']==k]
            series[k].append(tally(members) if eligible and members else None)
    return {'rows':out,'change':recent_change([r[1]for r in out]),'brands':series}

def match_legacy(facts,s,g,reference):
    if s!='US':return None
    old=[x for (pool,site,cat,d),group in facts.items()if pool=='历史清洗表'and site==s and cat==g for x in valid(group)]
    dated=sorted({x['as_of'] for x in old})
    if len(dated)!=1 or not reference:return None
    before={(x['asin'],x['key']):x for x in old}
    pairs=[(before[(x['asin'],x['key'])],x)for x in reference if (x['asin'],x['key']) in before]
    if not pairs:return None
    return {'first':dated[0],'last':reference[0]['as_of'],'n':len(pairs),'then':sum(x['units']for x,y in pairs),
            'now':sum(y['units']for x,y in pairs),'rising':sum(y['units']>x['units']for x,y in pairs),
            'falling':sum(y['units']<x['units']for x,y in pairs)}

def build_market(con,tag,p):
    date=batch_date(tag);months=period(date)
    facts,sources,verified_currencies=load_universe(con,tag,p)
    trend,reports,asin,vintage,parents=metadata(con,p,months)
    tag_gap=summarize_tag_gap(ROOT/'看板/经营分析/资料/竞品销售.json',ROOT/'看板/经营分析/资料/自有品牌.json')
    result={'schema':1,'source':'Sorftime','asOf':date,'revision':p['version'],'ruleSha':sha(canonical(p).encode()),
            'months':months,'sites':p['sites'],'labels':p['labels'],'groups':{k:v['label']for k,v in p['groups'].items()},
            'quality':p['quality'],'weights':p['peers']['weights'],
            'subformLabels':SUBFORM_LABELS,'focusSubforms':{k:sorted(v)for k,v in FOCUS_SUBFORMS.items()},
            'currencyVerification':verified_currencies,
            'focusAlignment':{'focusCategories':list(COMPANY_FOCUS_CATEGORIES),
                'baselineCategories':[{'key':'hub','label':'扩展坞','focusRole':'baseline_non_focus',
                    'reason':'NOVOO 当前 56.2% 存量销量基盘（自有品牌.json 核验 257,957 件），保留作自有基盘对照，不占五大聚焦品类定义'}]},
            'focusGaps':{'tag':tag_gap} if tag_gap else {},
            'observations':[]}
    own={brand_id(x)for x in p['own']}
    required={brand_id(x)for x in p['anchors']+p['adjacentBrands']}|own
    for s,(country,currency)in p['sites'].items():
        search={g:[]for g in p['groups']}
        days=set()
        for (pool,site,g,when),items in facts.items():
            if pool=='商品检索'and site==s:
                days.add(when);search[g]=items
        require(len(days)<=1,'同站商品检索不能拼接多个采集日')
        taken=next(iter(days),'')
        reference_ok=taken and (dt.date.fromisoformat(date)-dt.date.fromisoformat(taken)).days<=p['quality']['maxReferenceAgeDays']
        home={g:[x for x in valid(items)if x['key']in own]for g,items in search.items()}
        home={g:v for g,v in home.items()if v}
        for g,setting in p['groups'].items():
            raw=facts['榜单快照',s,g,date];items=valid(raw)
            states=Counter(x['state'] for x in raw)
            missing=states['缺销量']
            priced=[x for x in items if x['money']]
            n=len(items);vol=tally(items);price_n=len(priced);base=tally(priced)
            q=p['quality']
            enabled=bool(n>=q['minGroup'] and n/(n+missing or 1)>=q['minVolumeCoverage'])
            pricing=bool(enabled and price_n/(n or 1)>=q['minPriceCoverage'])
            dists=dist([x['money']for x in priced],100)
            w_asp,w_med=weighted_price_stats([(x['money'],x['units'])for x in priced])
            limits=setting['jpyBands'if currency=='JPY'else'bands']
            bands=by_price(items,limits,q['minBin'])
            for band in bands:
                members=[x for x in priced if band['lo']*100<=x['money'] and (band['hi'] is None or x['money']<band['hi']*100)]
                if not members:continue
                lead=min(members,key=lambda a:(-a['units'],a['asin']))
                band['sample']=item(lead,asin,months)
                attributes=Counter(v for x in members for v in evidence_tags(g,x['title']))
                band['features']=[[k,n]for k,n in attributes.most_common(3)if n>=3]
                band['brands']=len(by_brand(members))
            opportunities=[(i,b) for i,b in enumerate(bands)if b['qualified'] and b['n'] and b['units']>0]
            main=max(opportunities,key=lambda ib:ib[1]['units'])[0] if opportunities and pricing else None
            if main is not None and bands[main]['units']<max(r['units']for r in bands):main=None
            br=by_brand(items);ranks=[k for k,_ in br];pool=dict(br)
            watch=list(dict.fromkeys(ranks[:5]+[k for k in sorted(required)if k in ranks]))
            hist=month_group(facts,s,g,months,p,required|set(watch))
            leaders=[]
            for k in watch:
                v=pool[k];line=detail(v,asin,months,3 if k in required else 2)
                line.update(rank=1+sum(tally(w)>line['units']for _,w in br),share=pct(line['units'],vol))
                if hist:line.update(trend=hist['brands'][k],change=recent_change(hist['brands'][k]))
                leaders.append(line)
            if hist:hist['brands']={k:v for k,v in hist['brands'].items() if k in required and k not in watch}
            # 消费者看到的是品牌名。独立品牌不因企业关系相近而被并表。
            nodes=[]
            for key in setting['leaves']:
                if key not in p['nodes'][s]:continue
                code=p['nodes'][s][key];k=(s,code)
                raw_=[x for x in raw if x['node']==code]
                require(raw_,'节点没有本次原件 '+s+key)
                labels=Counter(x['category_label']for x in raw_ if x['category_label'])
                local=labels.most_common(1)[0][0]if labels else ''
                if s=='US':require(parents[k],'美国节点未通过父目录交叉验证 '+key)
                curve=[trend.get(k,{}).get(m)for m in months]
                nodes.append({'id':code,'leaf':key,'local':local,'parents':[x[0]for x in parents[k]],'raw':len(raw_),
                    'n':len(valid(raw_)),'curve':curve,'date':vintage.get(k),'change':recent_change(curve),
                    'ref':raw_[0]['source_id'][:12],'report':reports.get(k,{})})
                if p.get('breakdown')=='assigned_leaf':
                    limits=setting['jpyBands' if currency=='JPY' else 'bands']
                    nodes[-1]['distribution']=leaf_distribution(raw_,key,limits,p)
            ref_raw=search[g];ref_rows=valid(ref_raw)
            ref_frac=len(ref_rows)/(len(ref_rows)+sum(x['state']=='缺销量'for x in ref_raw)or 1)
            use_search=bool(reference_ok and len(ref_rows)>=q['minGroup'] and ref_frac>=q['minVolumeCoverage'])
            profile=peers(ref_rows,home,ranks,p,asin,months,taken,'商品检索')if use_search else peers(items,{},ranks,p,asin,months,date,'榜单快照')
            profile.update(knownN=len(ref_rows),refDate=taken,refCoverage=rnd(100*ref_frac,1))
            # 没有进入本次榜单的重点品牌可在更宽的检索样本里单独定位，不能除以榜单销量。
            extra=[]
            if use_search:
                for k,v in by_brand(ref_rows):
                    if k in required and k not in watch:extra.append(detail(v,asin,months))
            if profile.get('basis')in('same','thin'):
                profile['own']=detail([r for r in (ref_rows if use_search else items)if r['key']in own],asin,months)
            subforms=subform_breakdown(items,g)
            focus_slice=build_focus_slice(s,g,items,limits,p)
            focus_n=sum(sf['n']for sf in subforms if sf['focus'])
            focus_u=sum(sf['units']for sf in subforms if sf['focus'])
            unattr_u=vol-sum(tally(v)for _,v in br)
            held_audit=parent_held_audit(raw)
            missing_leaves=focus_slice['missingLeaves'] if focus_slice else []
            scorecard={'focusRole':'baseline_non_focus' if g=='hub' else 'focus',
                'purityFocusPctN':pct(focus_n,n) if n else 0.0,
                'purityFocusPctUnits':pct(focus_u,vol) if vol else 0.0,
                'volumeCoveragePct':pct(n,n+missing) if (n+missing) else 0.0,
                'priceCoveragePct':pct(price_n,n) if n else 0.0,
                'unattributedBrandUnits':unattr_u,
                'unattributedBrandUnitsPct':pct(unattr_u,vol) if vol else 0.0,
                'missingLeaves':missing_leaves,
                'parentHeldAudit':held_audit}
            record={'site':s,'group':g,'nodes':nodes,'n':n,'raw':len(raw),'state':dict(states),'units':vol,'volumeOk':enabled,
                'priceOk':pricing,'priceN':price_n,'samples':sorted([[x['money'],x['units']] for x in priced]),'pricedUnits':base,'prices':dists,
                'weightedAsp':w_asp,'weightedMedianPrice':w_med,'bands':bands,'main':main,
                'subforms':subforms,'focusSlice':focus_slice,'qualityScorecard':scorecard,
                'brands':leaders,'named':len(br),'cr3':pct(sum(tally(v)for _,v in br[:3]),vol)if len(br)>=3 else None,
                'topShare':pct(max([r['units']for r in items],default=0),vol),'peer':profile,'extras':extra,
                'history':hist,'legacy':match_legacy(facts,s,g,ref_rows),'crossProof':sum('wirelessSource'in i for i in items),
                'newCount':sum((dt.date.fromisoformat(date)-dt.timedelta(days=89)).isoformat()<=r['listed']<=date for r in items if len(r['listed'])==10)}
            result['observations'].append(record)
    return result,facts,sources

