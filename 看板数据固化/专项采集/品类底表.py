"""榜单、扩展报告、分页搜索各用自己的分母。存在交叉的类目不累加对外宣称市场规模。"""
from 类目范围 import *
from 读数核对 import grab
from statistics import median
from decimal import Decimal,ROUND_HALF_UP
from collections import Counter,defaultdict
import csv,math
SAVE=ROOT/'看板'/'经营分析'/'资料'
CCY={'US':'USD','GB':'GBP','DE':'EUR','FR':'EUR','IT':'EUR','ES':'EUR','JP':'JPY'}
MARKETS={'US':'www.amazon.com','GB':'www.amazon.co.uk','DE':'www.amazon.de','FR':'www.amazon.fr','IT':'www.amazon.it','ES':'www.amazon.es','JP':'www.amazon.co.jp'}
def namekey(a):
 return ' '.join((a or '').strip().split()).casefold()
def nonneg(a):return a if type(a) in (float,int) and math.isfinite(a) and a>=0 else None
def fraction(num,total):
 if num is None or total is None or total<=0:return None
 return float((Decimal(num)*100/Decimal(total)).quantize(Decimal('.0001'),rounding=ROUND_HALF_UP))
def sum_money(rows):
 vals=[nonneg(i.get('monthly_sales_amount')) for i in rows]
 if not vals or None in vals:return None
 return float(sum(Decimal(str(x)) for x in vals))
def small_brand(a,denom):
 units=nonneg(a['monthly_sales_volume'])
 return {'name':a['brand'] or '品牌未列','volume':units,'share':fraction(units,denom),'count':a['product_count']}
def bucket(values):
 values=sorted(x for x in values if x is not None and x>0)
 if not values:return []
 return [round(values[int((len(values)-1)*x)],2) for x in (.25,.5,.75)]
def ranked(a,total):
 # 只合并同一来源同一分母内大小写不同的同名品牌，绝不穿透母公司。
 pool={};unknown=0
 for x in a:
  slug=namekey(x.get('brand'));sold=nonneg(x.get('monthly_sales_volume'))
  if not slug or slug in {'unknown','none','-','unbranded'} or sold is None:
   unknown+=sold or 0
   continue
  d=pool.setdefault(slug,dict(name=x['brand'].strip(),volume=0,count=0))
  d['volume']+=sold;d['count']+=x.get('product_count',1) or 0
 result=sorted(pool.values(),key=lambda x:(-x['volume'],x['name'].casefold()))
 for index,w in enumerate(result):
  w['share']=fraction(w['volume'],total)
  w['rank']=result[index-1]['rank'] if index and result[index-1]['volume']==w['volume'] else index+1
 return result,unknown
def mine(rows):return next((x for x in rows if x['name'].upper()=='NOVOO'),None)
def top(raw,currency):
 src=raw['data'];n=nonneg(src['top100_monthly_sales_volume']);value=nonneg(src['top100_monthly_sales_amount'])
 if n is None or n==0: return None
 if 'in '+currency not in raw['doc']['top100_monthly_sales_amount']:value=None
 group=src['brands_list'];summed=sum(nonneg(v['monthly_sales_volume']) or 0 for v in group)
 for b in group:
  pct=fraction(nonneg(b['monthly_sales_volume']),n);given=nonneg(b.get('monthly_sales_share'))
  if pct is not None and given is not None and abs(given-pct)>.03:raise ValueError('来源内部品牌比例不符')
 ranks,unknown=ranked(group,n)
 answer={'volume':n,'amount':value,'top':ranks[:5],'own':mine(ranks),'brands':len(ranks),'missingBrandUnits':n-summed+unknown,
         'cr3':fraction(sum(z['volume'] for z in ranks[:3]),n),'apiCr3':nonneg(src.get('top3_brand_sales_volume_share')),
         'returnRate':nonneg(src.get('return_rate')),'samples':sum(v.get('product_count',0) for v in group)}
 answer['zeroMarker']=bool(answer['own'] and not answer['own']['volume'])
 if answer['zeroMarker']:answer['own']=None
 if summed>n or any((v.get('share') or 0)>100 for v in ranks):raise ValueError('品牌销量大于分母')
 return answer
def extended(raw,ccy):
 if not raw:return None
 z=raw['data'];vol=nonneg(z['monthly_sales_volume'])
 if not vol or z['rank_range']!=6:return None
 amt=nonneg(z.get('monthly_sales_amount')) if '('+ccy+')' in raw['doc']['monthly_sales_amount'] else None
 rank,_=ranked(z['top_brands'],vol)
 return {'volume':vol,'amount':amt,'listings':z['product_count'],'variants':z['variation_count'],'top':rank[:3],'own':mine(rank),
          'fresh3':fraction(z['new_listings_3m']['monthly_sales_volume'],vol),'fresh6':fraction(z['new_listings_6m']['monthly_sales_volume'],vol)}
def choice(rows,conflicts=None):
 """按站点父体把冲突组整体隔离，完全一样的 ASIN 重复命中只保留一行。"""
 store=defaultdict(dict)
 for r in rows:
  k=r.get('parent_asin') or r['asin']
  store[k][r['asin']]=r
 valid=[];held=0;missing=0;conflicts=set(conflicts or ())
 for p,d in store.items():
  if len(d)>1 or set(d).intersection(conflicts):held+=1;continue
  r=next(iter(d.values()));vol=nonneg(r.get('monthly_sales_volume'))
  if vol is None or not vol:missing+=1;continue
  valid.append(r)
 return valid,dict(parents=len(store),eligible=len(valid),missing=missing,held=held)
def describe(rows,conflicts=None):
 valid,d=choice(rows,conflicts);n=sum(t['monthly_sales_volume'] for t in valid)
 d['coverage']=fraction(d['eligible'],d['parents'])
 d['volume']=n if n else None
 rank,unknown=ranked(valid,n);d['unlabeled']=unknown
 d['top']=rank[:5];d['own']=mine(rank);d['publishShare']=bool(n and d['coverage']>=80 and d['eligible']>=20)
 if not d['publishShare']:
  for a in d['top']+([d['own']] if d['own'] else []):a.update(share=None,rank=None)
 d['priceQuartiles']=bucket([nonneg(x.get('price')) for x in valid])
 d['rated']=sum(1 for x in valid if (nonneg(x.get('ratings')) or 0)>0)
 d['ownEvidence']=[{'asin':r['asin'],'parent':r['parent_asin'],'title':r.get('title','')[:132],'volume':r['monthly_sales_volume'],'price':nonneg(r['price']),'ratings':nonneg(r.get('ratings'))} for r in valid if namekey(r.get('brand'))=='novoo']
 return d
def series(r):
 if not r:return []
 seq=r['data'];out=[];last=''
 if len(seq)%2:raise ValueError('趋势长度')
 for dt,v in zip(seq[::2],seq[1::2]):
  s=str(dt);key=s[:4]+'-'+s[4:]
  if not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])',key) or key<=last:raise ValueError('次序')
  last=key;out.append([key,nonneg(v) if v!=0 else None])
 return out
def save(data,path):
 path.parent.mkdir(exist_ok=True,parents=True)
 text=json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)
 if re.search(r'(?i)(mcp\.sorftime\.com/[^" ]*\?key=|bearer |token=|(?:api|secret)[_-]key[:=])',text):raise ValueError('数据不应含凭证')
 tmp=path.with_suffix('.tmp');tmp.write_text(text,encoding='utf8');os.replace(tmp,path)
def build():
 snapshot=dt.datetime.strptime(BATCH[:8],'%Y%m%d').strftime('%Y-%m-%d')
 data=dict(schema=1,asOf=snapshot,sites={s:SITE_NAMES[s] for s in SITES},currency=CCY,groups=GROUPS,sub=SUB,
           domains=MARKETS,nodes=[],cross=[],source='Sorftime MCP',provider='https://www.sorftime.com/')
 idx=json.loads((OBS/'全页核对.json').read_bytes())
 data['audit']={k:v for k,v in idx.items() if k!='nodes'}
 by=defaultdict(list);qa=[];bad=defaultdict(set)
 for s,sub,n in entries():
  group,label=SUB[sub];kw=dict(amz_site=s,node_id=n)
  t=read('category_report',**kw)
  if not t or str(t['data']['node_id'])!=n:raise ValueError('未核对节点 '+s+' '+sub)
  a=top(t,CCY[s]);e=extended(read('category_products_extended_report',rank_range=6,**kw),CCY[s])
  tr=series(read('category_trend',trend_index=0,**kw))
  rows,p=grab(s,n);full=describe(rows,p['conflictAsin'])
  if p['unread'] or p['changed']:raise ValueError('分页待完整复核')
  by[s,group].extend(rows);bad[s,group].update(p['conflictAsin'])
  rec={'site':s,'group':group,'label':label,'sub':sub,'id':n,'top':a,'extended':e,'sample':full,
       'pages':p,'history':[v for v in tr if v[0]<snapshot[:7]],'partial':next((v for v in tr if v[0]==snapshot[:7]),None)}
  if a and a['missingBrandUnits']:qa.append([s,label,a['missingBrandUnits']])
  data['nodes'].append(rec)
 for (site,group),items in by.items():
  ids=defaultdict(set)
  for v in items:ids[v['asin']].add((v['monthly_sales_volume'],namekey(v.get('brand'))))
  conflicts=bad[site,group]|{i for i,v in ids.items() if len(v)>1}
  stats=describe(items,conflicts);stats.update(site=site,group=group,uniqueAsin=len(ids),nodeCount=sum(t['group']==group and t['site']==site for t in data['nodes']),crossHits=len(items)-len(ids))
  data['cross'].append(stats)
 if len(data['nodes'])!=len(list(entries())):raise ValueError('节点不完整')
 save(data,SAVE/'海外渠道.json')
 print('站点节点',len(data['nodes']),'扩展报告',sum(bool(x['extended']) for x in data['nodes']),'跨类去重样本',len(data['cross']),'榜单 NOVOO',sum(bool(o['top'] and o['top']['own']) for o in data['nodes']))
 print('可给出同分母分页份额',sum(i['publishShare'] for i in data['cross']),'未拆分品牌估量',qa[:9])
 return data
if __name__=='__main__':build()

