"""从本批归档对产品线索做二次核验；隔离无效时间及低特异词，保留原快照。"""
from 选型规则 import REVISION,FAMILIES,evidence
from 产品验证线索 import summarise
from 品类底表 import *
from decimal import Decimal as D
QA=ROOT/'看板数据固化/专项批次'/BATCH/'选型'
def run():
 source=json.loads((SAVE/'产品线索.json').read_bytes())
 d={'schema':1,'asOf':source['asOf'],'nodes':[],'method':REVISION}
 asof=dt.date.fromisoformat(d['asOf'])
 QA.mkdir(parents=True,exist_ok=True)
 issues=QA/'原件复核线索.jsonl'
 flagged={};rem=[];alternate=[];totals=Counter();sig_map=defaultdict(set);newmarks=[]
 if issues.is_file():
  for l in issues.read_text('utf8').splitlines():
   x=json.loads(l);flagged[x['key'],x['label'],x['asin']]=x
 for s,sub,n in entries():
  row=next(r for r in source['nodes'] if r['site']==s and r['id']==n)
  sample,q=grab(s,n);valid,stats=choice(sample,q['conflictAsin'])
  known=[(t,dt.date.fromisoformat(t['online_date'])) for t in valid if t.get('online_date') not in (None,'','1970-01-01') and re.fullmatch(r'20\d\d-\d\d-\d\d|199\d-\d\d-\d\d',t['online_date']) and t['online_date']<=d['asOf']]
  zero=sum(t.get('online_date')=='1970-01-01' for t in valid)
  key=s+'/'+sub+'/'+n
  if row['base']!=stats['parents'] or row['unitsN']!=len(valid):raise ValueError('主口径变化 '+key)
  old=row.pop('recent',None);row['signals']=[];row['unknownDate']=len(valid)-len(known)
  row['dateMethod']='excluded-sentinel-v2';row['excludedEpoch']=zero
  totals['excludedEpoch']+=zero
  if old:totals['beforeCount']+=1
  if len(known)>=20 and len(known)*5>=row['base']*4:
   recent=[x for x,t in known if (asof-t).days<180]
   kSales=sum(x['monthly_sales_volume'] for x,t in known)
   row['recent']=summarise('上架不足 180 天',recent,len(known),kSales)
   row['recent'].update(known=len(known),knownUnits=kSales)
   totals['afterCount']+=1
  if old and 'recent' not in row:totals['withheld']+=1
  if len(valid)>=20 and len(valid)*5>=stats['parents']*4:
   for label,pattern in FAMILIES[row['group']]:
    picked=[]
    for x in valid:
     proof=evidence(label,pattern,x)
     if not proof:continue
     picked.append((x,proof))
     ident=(key,label,x['asin']);sig_map[key,label].add(x['asin'])
     if ident in flagged:
      f=flagged[ident]
      if f['tier']=='A':
       # 原匹配来自法语颜色 blanc 的后缀。只在同一文案另有完整主动降噪语句时保留。
       if 'ANC_COLOR' in f['flags'] and proof[0]=='réduction active du bruit':alternate.append([*ident,proof[0]])
       else:rem.append([*ident,f['flags'],proof])
     if len(picked)<2:newmarks.append([*ident,proof[0],proof[1]])
    if not picked:continue
    hits=summarise(label,[x for x,p in picked],len(valid),row['positiveVolume'])
    lead,proof=min(picked,key=lambda p:(-p[0]['monthly_sales_volume'],p[0]['asin']))
    hits.update(proof=dict(asin=lead['asin'],brand=lead['brand'],title=proof[1],match=proof[0][:60]))
    row['signals'].append(hits);totals['nSignals']+=1;totals['hits']+=len(picked)
  d['nodes'].append(row)
 totals['initialFlags']=sum(1 for x in flagged.values() if x['tier']=='A');totals['remainingReview']=len(rem);totals['independentPhrase']=len(alternate)
 print('复算',dict(totals),'剩余判断',rem[:6],flush=True)
 save(d,QA/'选型v2_复核.json')
 save({'stats':dict(totals),'retained':rem,'independentPhrase':alternate},QA/'选型v2_复检记录.json')
 if rem:raise ValueError('存在未闭环的原件语义问题')
 save(d,SAVE/'选型证据.json')
 with (QA/'选型v2_命中例子.csv').open('w',encoding='utf-8-sig',newline='') as f:
  w=csv.writer(f);w.writerow(['站点/类目/节点','信号','ASIN','命中','上下文']);w.writerows([[("'"+v) if re.match(r'^\s*[=+\-@]',v) else v for v in line] for line in newmarks])
if __name__=='__main__':run()

