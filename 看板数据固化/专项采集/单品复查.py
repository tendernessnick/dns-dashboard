"""品牌候选含新品、已下架、历史别名线索。旧美国样品只借标识，不继承任何旧数值。"""
from 品牌逐月 import *
def pool():
 data=discover()
 legacy=ROOT.parent/'工作资料/sorftime亚马逊/DNS-IBS/数据验证/_work/双向复核_NOVOO.json'
 if legacy.is_file():
  old=json.loads(legacy.read_bytes())
  for row in old['candidates']:
   asin=row['asin']
   if row.get('brand','').strip().upper()!='NOVOO' or not re.fullmatch('[A-Z0-9]{10}',asin):continue
   item=data['US'].setdefault(asin,dict(asin=asin,parent=row.get('parent_asin') or asin,title=row.get('title') or '',nodes=[],origins=[]))
   item['origins'].append('id-only:US-20261207')
 return data
def main():
 rows=pool()
 stats={s:len(v) for s,v in rows.items()};n=sum(stats.values());print('候选',stats,n,flush=True)
 if not 30<n<=800:raise ValueError('候选规模需核实')
 store_new(OBS/'NOVOO_当批加历史线索.json',json.dumps(rows,ensure_ascii=False,indent=1).encode())
 if 'check' in sys.argv:return
 cl=Channel(n*11+50)
 for s in SITES:
  for i,a in enumerate(rows[s]):
   for typ in ('SalesVolume','SalesAmount'):
    v=cl.fetch('product_trend',amz_site=s,asin=a,type=typ,period='Monthly',query_start='2025-01-01',query_end='2026-11-30')
    if v is not None:
     if v['data']['asin']!=a or v['data']['type']!={'SalesVolume':1,'SalesAmount':2}[typ]:raise ValueError('响应对象错位')
     if len(v['data']['data'])%2:raise ValueError('返回月份未成对')
   if cl.count>=30 and cl.err>cl.count*.2:raise RuntimeError('异常过多，待核实')
  print('完成候选',s,len(rows[s]),flush=True)
 cl.check()
if __name__=='__main__':main()

