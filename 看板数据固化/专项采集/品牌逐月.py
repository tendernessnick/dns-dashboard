"""逐站逐月发现 NOVOO。只采当前批次，搜索空月及负数不作零售；历史发现与趋势复查分表。"""
from 类目范围 import *
MONTHS=[f'{y}-{m:02d}' for y in [2025,2026] for m in range(1,13) if (y,m)<=(2026,11)]
def yearwalk():
 cl=Channel(1450)
 print('七站逐月品牌枚举，不用当前列表倒推。',flush=True)
 for s in SITES:
  for month in reversed(MONTHS):
   k=dict(brand='NOVOO',amz_site=s,search_time=month)
   r=cl.fetch('product_search_from_history',page=1,**k)
   if not r:continue
   if not 1<=r['page_count']<30:raise ValueError('超出正常页数')
   for page in range(2,r['page_count']+1):cl.fetch('product_search_from_history',page=page,**k)
  print('完成',s,flush=True)
 cl.check()
def discover():
 result=collections.defaultdict(dict)
 def add(s,w,origin):
  if (w.get('brand') or '').upper().strip()!='NOVOO' or not re.fullmatch('[A-Z0-9]{10}',w['asin']):return
  a=result[s].setdefault(w['asin'],{'asin':w['asin'],'parent':w.get('parent_asin') or w['asin'],'title':w.get('title') or '','origins':[],'nodes':[]})
  a['origins'].append(origin)
  for t in (w.get('sub_category') or []):
   if len(t)>=2 and t[1] not in a['nodes']:a['nodes'].append(t[1])
 for s in SITES:
  for month in ['live']+list(reversed(MONTHS)):
   tool='product_search' if month=='live' else 'product_search_from_history'
   args={'brand':'NOVOO','amz_site':s}
   if month!='live':args['search_time']=month
   h=read(tool,page=1,**args)
   if not h:continue
   for p in range(1,h['page_count']+1):
    f=read(tool,page=p,**args)
    if f:
     for w in f['data']:add(s,w,month)
 for s,part,node in entries():
  f=read('product_search',amz_site=s,node_id=node,page=1)
  if not f:continue
  for p in range(1,f['page_count']+1):
   obj=read('product_search',amz_site=s,node_id=node,page=p)
   if obj:
    for w in obj['data']:
     if (w.get('brand') or '').strip().upper()=='NOVOO':add(s,w,'category:'+part)
 return result
def probe():
 cl=Channel(100)
 for n,site in [('B0FQ5XC171','US'),('B0CQYVNTS1','ES')]:
  for t in ('SalesVolume','SalesAmount'):
   resp=cl.fetch('product_trend',amz_site=site,asin=n,type=t,period='Monthly',query_start='2025-01-01',query_end='2026-11-30')
   print(n,t,'结果',str(resp)[:475],flush=True)
   cl.check()
 k=cl.fetch('category_report',amz_site='US',node_id='778660',query_start='2026-11-01',query_date='2026-11-30')
 if k: print('历史报告',k['data']['top100_monthly_sales_volume'],str(k['doc']['top100_monthly_sales_volume'])[:126])
 cl.check()
if __name__=='__main__':
 if 'probe' in sys.argv:probe()
 elif 'count' in sys.argv:
  pool=discover();print({s:len(v) for s,v in pool.items()})
  store_new(OBS/'NOVOO_当批发现候选.json',json.dumps(pool,ensure_ascii=False,indent=1).encode())
 else:yearwalk()

