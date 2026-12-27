"""原始快照双份核验和复查索引。仅列公开工具参数，不写入账号信息和连接串。"""
from 渠道采样 import *
import csv,urllib.parse,collections
def main():
 entries=[json.loads(l) for l in (OBS/'查询记录.jsonl').read_text('utf8').splitlines()]
 manifest={r['file']:r for r in entries if r['status']=='ok'}
 files={p.name for p in RAW.glob('*.json')}
 assert set(manifest)==files==set(x.name for x in (PROVIDER/'json').glob('*.json')),'原件清单未闭合'
 output=['# 海外配件数据原始快照','',
 '数据由用户授权的 Sorftime 官方 MCP 只读工具返回。下表给出工具和查询参数。入口不含凭据，须由有权限的用户自行连接。美国、英德法意西和日本按站点独立记录。服务端未提供可确认的数值时保留缺失，不补零。更新频率为按需采集，每批独立留存。','',
 '| 文件名 | 来源URL | 获取日期 | 实际颗粒度 | 备注（工具与参数） |','|---|---|---|---|---|']
 checks=0;sz=0;names=collections.Counter()
 for fn,v in sorted(manifest.items()):
  a=(RAW/fn).read_bytes();b=(PROVIDER/'json'/fn).read_bytes()
  if hashlib.sha256(a).hexdigest()!=v['sha256'] or len(a)!=v['bytes'] or a!=b:raise ValueError('原件核验失败 '+fn)
  doc=json.loads(a);assert doc['tool']==v['tool'] and doc['args']==v['args']
  assert not re.search(rb'(?i)[?&](?:key|token)=|Bearer [A-Za-z0-9_-]{18}|(?:authorization|api[_-]?key)[" ]*\s*[:=]',a),'响应需隐私复核'
  sz+=len(a);checks+=1;names[v['tool']]+=1
  detail=', '.join(f'{k}={x}' for k,x in v['args'].items() if k!='amz_site')
  output.append(f"| [json/{fn}](json/{fn}) | https://mcp.sorftime.com/ | {v['time'][:10]} | {SITE_NAMES[v['args']['amz_site']]} | {v['tool']} · {detail} |")
 for base in [PROJECT,PROVIDER]:
  f=base/'索引.md';f.write_text('\n'.join(output)+'\n',encoding='utf8')
 print('双份索引',checks,sz,'字节',names)
 src=ROOT/'看板/经营分析/资料'
 s=json.loads((src/'海外渠道.json').read_bytes());own=json.loads((src/'自有品牌.json').read_bytes())
 def publish(name,header,rows):
  path=OBS/(name+'.csv')
  def safe(value):return "'"+value if isinstance(value,str) and re.match(r'^\s*[=+@-]',value) else value
  with path.open('w',encoding='utf-8-sig',newline='') as f:
   w=csv.writer(f);w.writerow(header);w.writerows([[safe(v) for v in row] for row in rows])
 rows=[];line=[];bd=[]
 for r in s['nodes']:
  site=r['site'];p=r['pages'];t=r['top'] or {};ext=r['extended'] or {};sample=r['sample'];mine=t.get('own') or {}
  rows.append([site,s['groups'][r['group']],r['label'],r['id'],t.get('volume'),t.get('amount'),s['currency'][site],t.get('cr3'),mine.get('volume'),mine.get('share'),t.get('missingBrandUnits'),p['readPages'],p['totalPages'],p['uniqueAsin'],sample['eligible'],sample['missing'],sample['held'],sample['volume'],sample['coverage'],sample['publishShare'],ext.get('volume'),ext.get('listings'),ext.get('amount'),s['asOf']])
  for mo,x in r['history']:line.append([site,r['label'],r['id'],mo,x,'category_trend','历史版本，本次未结束月剔除'])
  for label,record in [('榜单前100',t),('周度扩展池',ext),('分页有效父体',sample)]:
   if not record or record.get('publishShare')==False:continue
   brands=list(record.get('top',[]))
   if record.get('own') and record['own'] not in brands:brands.append(record['own'])
   for b in brands:bd.append([site,r['label'],r['id'],label,b['name'],b.get('rank'),b['volume'],record.get('volume'),b['share'],b['count'],s['asOf']])
 publish('七站类目核对',['站点','品类','细分类目','节点ID','榜单月估量件','榜单月销额','原币','可识别前三品牌占比%','NOVOO榜单估量','NOVOO榜单占比%','未拆到品牌件数','已读取页','返回总页','节点唯一ASIN','有效父体','缺量父体','隔离父体','正值样本件数','有效覆盖%','分页份额可展示','扩展估量','扩展商品数','扩展销售额','采集日'],rows)
 publish('各月类目趋势',['站点','细分类目','节点ID','月份','榜单趋势估量件','工具','说明'],line)
 publish('头部品牌与NOVOO',['站点','细分类目','节点ID','样本口径','品牌','可见名次','月估量件','分母件','同样本份额%','商品数','采集日'],bd)
 publish('跨节点去重样本',['站点','品类','节点数','跨节点重复命中数','父体总数','冲突或同父','缺量','正值样本','正值样本件数','覆盖%','NOVOO件数','NOVOO份额%','份额是否可用'],[[v['site'],s['groups'][v['group']],v['nodeCount'],v['crossHits'],v['parents'],v['held'],v['missing'],v['eligible'],v['volume'],v['coverage'],(v['own'] or {}).get('volume'),(v['own'] or {}).get('share'),v['publishShare']] for v in s['cross']])
 publish('同款相邻月',['站点','品类','当月','同父同款数','上月件数','本月件数','同款变化%'],[[r['site'],s['groups'][r['group']],*p,round((p[3]/p[2]-1)*100,2) if p[1]>=3 and p[2] else None] for r in own['groups'] for p in r['matchedPairs']])
 receipt={'copies':2,'filesPerCopy':checks,'bytesPerCopy':sz,'byTool':dict(names),'monthAudit':own['audit'],'status':dict(collections.Counter(r['status'] for r in entries)),'rows':{'nodes':len(rows),'history':len(line),'brandRows':len(bd)},'holes':own['holes']}
 (OBS/'归档核验.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf8');print(receipt['rows'])
if __name__=='__main__':main()

