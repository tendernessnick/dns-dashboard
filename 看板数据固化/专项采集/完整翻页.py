"""按实际 page_count 遍历已确定的站点与节点。仅本轮有界执行，复跑复用已归档页。"""
from 类目范围 import *
def plan():
 jobs=[]
 for s,sub,n in entries():
  head=read('product_search',amz_site=s,node_id=n,page=1)
  if not head:raise ValueError(f'首张缺失 {s} {sub}')
  last=head['page_count']
  if not 1<=last<=200:raise ValueError('首张页数异常')
  jobs.append(dict(site=s,sub=sub,node=n,reported_pages=last,planned_additional_pages=last-1))
 return jobs
def main():
 jobs=plan()
 budget=sum(x['planned_additional_pages']*2 for x in jobs)
 print('站点类目',len(jobs),'最多新增页',budget//2,'预计用量上限',budget,flush=True)
 if budget>5200:raise RuntimeError('当前分页规模需要复核')
 store_new(OBS/'完整翻页计划.json',json.dumps(jobs,ensure_ascii=False,indent=2).encode())
 cl=Channel(int(budget*1.1)+8)
 for job in jobs:
  s,n=job['site'],job['node']
  for p in range(2,1+job['reported_pages']):
   page=cl.fetch('product_search',amz_site=s,node_id=n,page=p)
   if not page:continue
   if page.get('page')!=p or page.get('page_count')!=job['reported_pages']:
    print('页码或最新总页数变化，留待局部核验',s,n,p,page.get('page'),page.get('page_count'),flush=True)
   if cl.count>=20 and cl.err>max(12,cl.count*.08):raise RuntimeError('异常比例超限')
  print(now(),s,job['sub'],job['reported_pages'],'完成翻页核查',flush=True)
 cl.check()
if __name__=='__main__':main()

