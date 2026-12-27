"""按月品牌查询为主表，独立 ASIN 趋势只核验。不同版本、月份与单品口径绝不互相回填。"""
from 品牌逐月 import *
from 品类底表 import SAVE,save
from collections import Counter,defaultdict
import csv
def category(site,rec):
 title=rec.get('title') or ''
 if re.search(r'\bomars\b',title,re.I):return 'hold','标题含其他品牌'
 known={SUB[k][0] for k,n in SITES[site].items() if n in rec['nodes']}
 if len(known)==1:return next(iter(known)),'平台类目'
 if len(known)>1:return 'hold','多类目未决'
 if re.search(r'power\s?station|outdoor generator|tragbare.{0,12}(strom|power)',title,re.I):return 'outside','户外电源站另列'
 if re.search(r'air[\s-]?tag|tracker|smart[\s-]?tag|bluetooth tag|localiza|rastreador|find my|finder|locator|air card|geolocal|tracking tag|tag card|apple find',title,re.I):return 'tag','商品标题'
 if re.search(r'\bhub\b|docking|station d.{1,2}accueil|base de conexi|estaci.n de acoplamiento|replicador de puertos|多機能ハブ',title,re.I):return 'hub','商品标题'
 if re.search(r'power\s?bank|充电宝|mobile battery',title,re.I):return 'bank','商品标题'
 if re.search(r'charg(?:er|eur)|ladeger.t|caricatore|caricabatterie|cargador|AC式充電器',title,re.I) and not re.search(r'adaptateur de voyage|carcasa|tablet stand|custodia|universale da viaggio|reiseadapter|adaptador de enchufe',title,re.I):return 'charger','商品标题'
 return 'outside','未确认为关注品类'
def trendrow(s,a,t):
 source=read('product_trend',amz_site=s,asin=a,type=t,period='Monthly',query_start='2025-01-01',query_end='2026-11-30')
 if not source:return {}
 obj=source['data'];assert obj['asin']==a and obj['type']=={'SalesVolume':1,'SalesAmount':2}[t]
 arr=obj['data'];ts={}
 if len(arr)%2:raise ValueError('日期值不成对')
 for ym,x in zip(arr[::2],arr[1::2]):
  raw=str(ym);key=raw[:4]+'-'+raw[4:]
  if key in ts or key not in MONTHS:raise ValueError('趋势键错误')
  ts[key]=x
 return ts
def positive(x):return type(x) in (float,int) and x>0
def archive_evidence(data):
 """2026-12-04 的独立原始趋势只作旁证。不读取旧汇总表中的金额或推算值。"""
 old=ROOT.parent/'工作资料/sorftime亚马逊/DNS-IBS'
 labels={'扩展坞/Hub':'hub','充电器/电源':'charger','防丢器/智能标签':'tag'}
 evidence=[];seen=set();audit=[]
 for site in SITES:
  index=old/'汇总资料'/site/'assets/chart_data.json'
  if not index.is_file():continue
  catalog=json.loads(index.read_bytes())
  for row in catalog['products']:
   if row.get('brand')!='NOVOO' or row.get('site')!=site or row.get('category') not in labels:continue
   asin=row['asin']
   if not re.fullmatch('[A-Z0-9]{10}',asin) or (site,asin) in seen:continue
   f=old/'raw_data/NOVOO/history'/site/(asin+'_SalesVolume.json')
   if not f.is_file():continue
   raw=f.read_bytes();date=dt.datetime.fromtimestamp(f.stat().st_mtime,LOCAL).date().isoformat()
   if date!='2026-12-04':continue
   packet=json.loads(next(l[5:] for l in raw.decode('utf-8-sig').splitlines() if l.startswith('data:')))
   series=json.loads(packet['result']['content'][0]['text'])['data']
   if series['asin']!=asin or series['type']!=1 or len(series['data'])%2:continue
   values={str(k):v for k,v in zip(series['data'][::2],series['data'][1::2])}
   if len(values)*2!=len(series['data']):raise ValueError('旧档月份重复')
   group=labels[row['category']]
   vals=[values.get(m.replace('-','')) for m in MONTHS]
   seen.add((site,asin))
   evidence.append({'site':site,'asin':asin,'group':group,'monthly':[v if positive(v) else None for v in vals]})
   audit.append([date,site,asin,group,str(f.relative_to(old)),hashlib.sha256(raw).hexdigest(),*vals])
 data['archive']={'date':'2026-12-04','months':MONTHS,'brand':'NOVOO','items':evidence}
 with (OBS/'旧批独立旁证_20261204.csv').open('w',encoding='utf-8-sig',newline='') as stream:
  wr=csv.writer(stream);wr.writerow(['原文件本地日期','站点','ASIN','旧批归类','原件相对位置','SHA256',*MONTHS]);wr.writerows(audit)
 print('独立旧档',len(evidence),'意大利 2026-08 正值线索',sum(v['site']=='IT' and positive(v['monthly'][MONTHS.index('2026-08')]) for v in evidence))
def run():
 pool=json.loads((OBS/'NOVOO_当批加历史线索.json').read_bytes());snap={};holes=[];pages=0;raw=0;kept={};monthStats={};diff=[];family=[];allData={}
 for s in SITES:
  for a,w in pool[s].items():w['group'],w['basis']=category(s,w)
  for mo in MONTHS:
   args={'amz_site':s,'brand':'NOVOO','search_time':mo}
   first=read('product_search_from_history',page=1,**args)
   if not first:holes.append({'site':s,'month':mo});continue
   byParent=defaultdict(list);byAsin=defaultdict(list);conflict=set()
   for p in range(1,1+first['page_count']):
    f=read('product_search_from_history',page=p,**args)
    if not f or f['page']!=p or f['page_count']!=first['page_count']:raise ValueError((s,mo,'缺页'))
    pages+=1
    for row in f['data']:
     raw+=1
     if row['brand'].strip().upper()!='NOVOO':continue
     a=row['asin'];pid=row.get('parent_asin') or a
     byAsin[a].append(dict(volume=row.get('monthly_sales_volume'),amount=row.get('monthly_sales_amount'),parent=pid,page=p))
   for a,versions in byAsin.items():
    # 同月同 ASIN 同值折叠，父体、金额或估量不一致时全组隔离，不能选择较大的一行。
    signatures={(v['volume'],v['amount'],v['parent']) for v in versions}
    if len(signatures)>1:conflict.add(a)
    for dup in versions[1:]:
     family.append([s,mo,dup['parent'],a,'同 ASIN 多版冲突' if a in conflict else '同 ASIN 同值重复'])
    snap[s,mo,a]=versions[0] if a not in conflict else dict(volume=None,amount=None,parent=versions[0]['parent'],page=versions[0]['page'])
    byParent[versions[0]['parent']].append(a)
   for par,aa in byParent.items():
    for a in aa:
     g=pool[s][a]['group']
     x=snap[s,mo,a];v=x['volume'];reason=None
     if a in conflict:reason='同 ASIN 多版冲突'
     elif g not in GROUPS:reason=pool[s][a]['basis']
     elif len(aa)>1:reason='同月同父体，整组待核'
     elif not positive(v):reason='销量无正值证据'
     if reason:family.append([s,mo,par,a,reason])
     else:kept[s,mo,a]=v
     x['why']=reason or '纳入'
     monthStats.setdefault((s,g,mo),[]).append(kept.get((s,mo,a)))
 data={'schema':1,'brand':'NOVOO','first':MONTHS[0],'last':MONTHS[-1],'items':[],'groups':[],'holes':holes,'basis':'product_search_from_history'}
 validEst=Counter();proof=Counter();sourceStatus=Counter();held=Counter()
 qas=[]
 for s,rr in pool.items():
  for a,x in rr.items():
   vol=trendrow(s,a,'SalesVolume');amt=trendrow(s,a,'SalesAmount')
   if vol:proof['volume_series']+=1
   if amt:proof['amount_series']+=1
   if vol and amt:proof['both']+=1
   if any(positive(z) for z in vol.values()):proof['volume_positive']+=1
   if any(positive(z) for z in amt.values()):proof['amount_positive']+=1
   if x['group'] not in GROUPS:held[x['basis']]+=1
   matched=0;disagree=0;positiveM=0;recent=None;lastKnown=None;lastQty=None;rawPos=0
   for month in MONTHS:
    seen=snap.get((s,month,a),{});historic=seen.get('volume');tv=vol.get(month);ta=amt.get(month);qa='未取得独立趋势'
    if (s,month,a) in kept:
     positiveM+=1;lastKnown=month;lastQty=kept[s,month,a]
     if month==MONTHS[-1]:recent=lastQty
    if positive(historic):rawPos+=1
    if seen:
     if positive(tv) and positive(historic):
      if tv==historic:matched+=1;qa='同值'
      else:disagree+=1;qa='两入口数值不同';diff.append([s,month,a,historic,tv])
     elif vol:qa='至少一侧无正值'
     sourceStatus[qa]+=1
    elif positive(tv):qa='仅趋势有值，未回填'
    if seen or tv is not None or ta is not None:
     qas.append([s,month,a,x['group'],x['basis'],seen.get('parent'),seen.get('page'),historic,seen.get('amount'),seen.get('why','无品牌快照'),tv,ta,qa])
   status='对应月有差异' if disagree else ('可比月同值' if matched else ('未获可比正值' if vol else '未取得单品趋势'))
   if positiveM==0 and rawPos:status='父体或归类待核'
   if positiveM:validEst[s]+=1
   if x['group'] not in GROUPS:continue
   points=[]
   for when in MONTHS:
    sr=snap.get((s,when,a),{});cv=vol.get(when)
    if not sr and not positive(cv):continue
    points.append([when,kept.get((s,when,a)),sr.get('why','无品牌快照'),cv if positive(cv) else None])
   data['items'].append({'site':s,'group':x['group'],'asin':a,'title':x['title'][:108],'recent':recent,'positive':positiveM,
     'status':status,'matched':matched,'different':disagree,'latest':lastKnown,'latestVolume':lastQty,'basis':x['basis'],'months':points})
  for g in GROUPS:
   if not any(x['group']==g for x in rr.values()):continue
   history=[]
   for mo in MONTHS:
    a=monthStats.get((s,g,mo),[]);values=[v for v in a if v is not None]
    history.append([mo,sum(values) if values else None,len(values),len(a)-len(values)])
   pairs=[]
   for j,mo in enumerate(MONTHS):
    if j==0:continue
    prev=MONTHS[j-1]
    same=[a for a,x in rr.items() if x['group']==g and (s,mo,a) in kept and (s,prev,a) in kept
          and snap[s,mo,a]['parent']==snap[s,prev,a]['parent']]
    pairs.append([mo,len(same),sum(kept[s,prev,a] for a in same) if same else None,sum(kept[s,mo,a] for a in same) if same else None])
   data['groups'].append(dict(site=s,group=g,history=history,matchedPairs=pairs))
 data['audit']={'attemptedMonths':len(SITES)*len(MONTHS),'receivedMonths':len(SITES)*len(MONTHS)-len(holes),'pages':pages,'rawRows':raw,
   'holdReasons':dict(Counter(x[-1] for x in family)),
   'candidates':sum(map(len,pool.values())),'includedRows':len(kept),'excludedRows':len(family),'candidatesOutside':dict(held),'verified':dict(proof),'compared':dict(sourceStatus)}
 if len(kept)+len(family)!=raw:raise ValueError('筛除对账失败')
 if sum(i['positive'] for i in data['items'])!=len(kept):raise ValueError('条目汇总不符')
 archive_evidence(data)
 save(data,SAVE/'自有品牌.json')
 for name,head,rows in [
  ('品牌月度与趋势对账',['站点','月','ASIN','类目','分类证据','当月父体','页码','月快照估量','月快照金额原值','纳入情况','单品趋势量','趋势金额原值','交叉核查'],qas),
  ('品牌待核与排除',['站点','月份','父体','ASIN','理由'],family),
  ('两入口月量差异',['站点','月份','ASIN','品牌快照估量','单品趋势估量'],diff),
  ('分站点品牌月量',['站点','品类','月份','正值样本估量','有效父体数','本月排除候选数'],[[x['site'],GROUPS[x['group']],*h] for x in data['groups'] for h in x['history']])]:
  with (OBS/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
   w=csv.writer(f);w.writerow(head);w.writerows(rows)
 print('数据核对',data['audit'])
 print('11月',[(i['site'],i['group'],i['history'][-1][1:]) for i in data['groups'] if i['history'][-1][1] is not None])
 print('不作跨月填补',Counter(x[-1] for x in family))
if __name__=='__main__':run()

