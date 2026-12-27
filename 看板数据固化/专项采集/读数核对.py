"""全页逐条核查。返回总页数仅代表可检索池；分母覆盖、榜单与月度历史必须单列。"""
from 类目范围 import *
from collections import Counter,defaultdict
from decimal import Decimal
def grab(s,n):
 head=read('product_search',amz_site=s,node_id=n,page=1)
 if not head or not isinstance(head.get('page_count'),int):raise ValueError('未获取首张')
 m=head['page_count'];rows=[];fail=[];ids=set();over=0;shift=set();conf=[];people={}
 for p in range(1,m+1):
  w=read('product_search',amz_site=s,node_id=n,page=p)
  if not w or w.get('page')!=p or not (0<len(w.get('data',[]))<=20):fail.append(p);continue
  if w.get('page_count')!=m:shift.add(w.get('page_count'))
  for item in w['data']:
   a=item['asin']
   if not re.fullmatch('[A-Z0-9]{10}',a):raise ValueError('ASIN 不合法')
   if a in ids:
    over+=1
    if any(people[a].get(k)!=item.get(k) for k in ['monthly_sales_volume','brand','parent_asin']):conf.append(a)
    continue
   ids.add(a);people[a]=item;rows.append(item)
 pids=Counter(x.get('parent_asin') or x['asin'] for x in rows)
 return rows,dict(totalPages=m,readPages=m-len(fail),unread=fail,changed=sorted(shift),duplicateAsin=over,conflictAsin=sorted(set(conf)),uniqueAsin=len(rows),uniqueParent=len(pids),sameParent=sum(v-1 for v in pids.values()))
def main():
 counters=Counter();summaries={};lookup=defaultdict(set);cat=defaultdict(set);v=Counter()
 for s,sub,n in entries():
  rows,r=grab(s,n)
  for k,w in r.items():
   if isinstance(w,int):counters[k]+=w
  r['missingVolume']=sum(it.get('monthly_sales_volume',-1)<0 for it in rows)
  r['zeroVolume']=sum(it.get('monthly_sales_volume')==0 for it in rows)
  r['brandHits']=sum(str(it.get('brand')).strip().upper()=='NOVOO' for it in rows)
  for it in rows:
   pid=it.get('parent_asin') or it['asin']
   lookup[(s,pid)].add(sub);cat[(s,pid)].add(SUB[sub][0])
   v[(s,it['asin'])]+=1
  r.update(site=s,sub=sub,node=n)
  summaries[s+'/'+sub]=r
  if r['unread'] or r['changed'] or r['conflictAsin'] or r['sameParent']:print('复核',s,sub,{k:v for k,v in r.items() if v and k in ('unread','changed','conflictAsin','sameParent')})
 print('合计',counters,'站内唯一 ASIN',len(v),'唯一父体',len(lookup),'跨节点父体',sum(len(val)>1 for val in lookup.values()),'跨品类父体',sum(len(val)>1 for val in cat.values()))
 print('有效销量覆盖',sum(o['uniqueAsin']-o['missingVolume'] for o in summaries.values()),'其中零值',sum(o['zeroVolume'] for o in summaries.values()),'品牌命中',sum(o['brandHits'] for o in summaries.values()))
 (OBS/'全页核对.json').write_text(json.dumps({'counters':counters,'uniqueSiteAsin':len(v),'uniqueSiteParent':len(lookup),'multiNode':sum(len(val)>1 for val in lookup.values()),'multiCategory':sum(len(val)>1 for val in cat.values()),'nodes':summaries},ensure_ascii=False,indent=2),encoding='utf-8')
if __name__=='__main__':main()

