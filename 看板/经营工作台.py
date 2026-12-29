"""仅从受控白名单组装经营研究区。公司、招聘、渠道三个口径在前端数据中物理分键。"""
from pathlib import Path
import datetime as dt
from collections import Counter
import json,csv,re,math,hashlib
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parent
F=ROOT/'经营分析'
SOURCE=F/'资料'
FIX=ROOT.parent/'看板数据固化'
HR={'P83','P266','P267','P268','P269'}
PACKETS={'海外渠道.json','同业报告.json','海运天气.json','智联招聘.json','智联关联.json','自有品牌.json','选型证据.json','BOSS历史岗位.json','物流气象.json'}
def require(ok,reason):
 if not ok:raise ValueError('经营分析 / '+reason)
def precise(value):raise ValueError('无效数字 '+value)
def unique(pairs):
 o=dict(pairs);require(len(o)==len(pairs),'JSON 键重复');return o
def load(key):
 path=SOURCE/key
 require(key in PACKETS and path.resolve()==path.absolute() and path.is_file() and 0<path.stat().st_size<6000000,key+' 缺失或超出大小')
 raw=path.read_text(encoding='utf-8-sig')
 require(not re.search(r'(?i)api[_-]?key\s*["=:]|bearer\s+[a-z0-9]{12}|[?&](?:key|token)=|file://|[a-z]:\\\\(?:users|personal|个人资料)',raw),'资料中存在凭据或本地路径')
 d=json.loads(raw,parse_constant=precise,object_pairs_hook=unique);require(d.get('schema')==1,'未识别的数据版本 '+key)
 return d
def check_market(m):
 seen=set()
 for item in m['nodes']:
  key=item['site'],item['sub']
  require(key not in seen and item['site'] in m['sites'] and item['sub'] in m['sub'] and m['sub'][item['sub']][0]==item['group'],'站点节点重复或混淆')
  seen.add(key)
  p=item['pages']; require(p['totalPages']==p['readPages'] and p['totalPages']>=1,'翻页未闭合')
  r=item['top']
  if r:
   require(r['volume']>0 and 0<=r['missingBrandUnits']<=r['volume'],'榜单汇总异常')
   for brand in r['top']+([r['own']] if r.get('own') else []):
    require(0<=brand['volume']<=r['volume'] and abs(brand['volume']/r['volume']*100-brand['share'])<.00011,'份额分母不匹配')
  hist=item['history'];months=[a[0] for a in hist]
  require(months==sorted(set(months)) and all(dt<m['asOf'][:7] for dt in months),'历史包含重复或未结束月份')
  require(all(v is None or (type(v) in (int,float) and v>0 and math.isfinite(v)) for _,v in hist),'历史含负码或伪零')
  require(not item['sample']['publishShare'] or item['sample']['coverage']>=80,'样本不足时不能给份额')
 require(sum(t['pages']['readPages'] for t in m['nodes'])==m['audit']['counters']['readPages'],'总页数不匹配')
def check_zl(z,aff=False):
 require(z.get('ruleVersion')==('affiliate.1' if aff else '2026-12-27.2'),'独立招聘口径版本不符')
 if aff:
  require(z['group']=='绿联科技' and z['report']=='2026半年报' and z['page']==139 and {s['code'] for s in z['companies']}=={'CZ364746580','CZ593501120'},'关联主体身份待核')
 require(z['platform']=='zhaopin' and z['date'] and not re.search('zhipin[.]com|liepin[.]com|BOSS招聘主体|联系人|先生|女士|(?<![0-9])1[3-9][0-9]{9}(?![0-9])',json.dumps(z,ensure_ascii=False),re.I),'招聘数据串源或含个人字段')
 rows=z['rows']; ids=set();known={c['name']:c for c in z['companies']}
 require(len(known)==len(z['companies']),'重复公司')
 keys={'id','company','page','title','city','district','education','experience','function','pay','low','high','months','skills'}
 for a in rows:
  require(set(a)==keys and a['company'] in known,'未知字段、主体或来源')
  c=known[a['company']]
  require(a['id'].startswith(('ZA-' if aff else 'Z-')+c['code']+'-') and a['id'] not in ids and 1<=a['page']<=len(c['pages']),'智联挂牌定位异常')
  require(type(a['low']) in (float,int) and 0<a['low']<=a['high']<500 and a['title'],'公开薪资异常')
  ids.add(a['id'])
 for c in known.values():
  require(c['observed']==c['held']+c['included'] and c['included']==sum(a['company']==c['name'] for a in rows),'平台分母对账失败')
  root='https://www.zhaopin.com/companydetail/jobs-'+c['code']
  require(c['url']==root+'/' and all(p in [root+'?p='+str(i)]+([root+'/'] if i==1 else []) for i,p in enumerate(c['pages'],1)),'岗位页 URL 不符')
 for c in z['unavailable']:require(c['url'].startswith('https://www.zhaopin.com/'),'核验记录串源')
 for x in z.get('heldTitles',[]):require(set(x)=={'company','title','city'} and x['company'] in known,'智联隔离索引超出允许字段')
 for c in known.values():
  require(sum(x['company']==c['name'] for x in z.get('heldTitles',[]))==c['held'],'智联隔离索引未对齐')
def check_reports(d):
 ids=set()
 for r in d['reports']:
  key=r['stock'],r['term'];require(key not in ids and r['source'].startswith('https://static.cninfo.com.cn/finalpage/'),'财报来源或期间重复');ids.add(key)
  for x in r['products']+r['regions']:require(abs((x['revenue']-x['cost'])-x['gross'])<.01 and 1<=x['page']<=r['pages'],'分项毛利或页码差异')
  c=r['consolidated'];require(1<=c['page']<=r['pages'],'合并利润表页码异常')
  for name,amt,gr,rate in [('current','cost','gross','margin'),('previous','previousCost','previousGross','previousMargin')]:
   rev=r['key']['revenue'][name]
   require(rev>0 and abs((rev-c[amt])-c[gr])<.01 and abs(100*c[gr]/rev-c[rate])<1e-6,'合并毛利不一致')
   for fee in c['expenses'].values():
    require(abs(fee[name]*100/rev-fee['ratio' if name=='current' else 'previousRatio'])<1e-6,'费用率差异')
  if r['staff']:require(sum(r['staff']['roles'].values())==sum(r['staff']['education'].values())==r['staff']['total'] and r['term'].endswith('年报') and '半年' not in r['term'],'财报员工口径异常')
 require(len(ids)==10,'财报数量不符')
def check_own(own,market):
 require(own['brand']=='NOVOO' and own['basis']=='product_search_from_history','第三方品牌历史数据口径不符')
 a=own['audit']
 require(a['includedRows']+a['excludedRows']==a['rawRows'] and a['receivedMonths']+len(own['holes'])==a['attemptedMonths'],'品牌分流不闭合')
 allowed=set(market['sites']);codes=set();matches=Counter();volumes=Counter()
 for r in own['items']:
  s=r['site'];code=(s,r['asin']);require(code not in codes and s in allowed and r['group'] in market['groups'] and re.fullmatch('[A-Z0-9]{10}',code[1]),'重复或未知品牌商品')
  codes.add(code);ids=set()
  for month,v,desc,trend in r['months']:
   require(own['first']<=month<=own['last'] and month not in ids,'单品快照月份错位')
   ids.add(month);key=(s,r['group'],month)
   if v is not None:
    require(type(v) is int and v>0 and desc=='纳入','成交记录含缺失码')
    matches[key]+=1;volumes[key]+=v
  require(sum(x[1] is not None for x in r['months'])==r['positive'],'单品有效月份错误')
  require(next((x[1] for x in r['months'] if x[0]==own['last']),None)==r['recent'],'末月与明细不符')
 require(sum(matches.values())==a['includedRows'],'品牌月度明细遗漏')
 for r in own['groups']:
  mlist=[m[0] for m in r['history']]
  require(mlist==sorted(set(mlist)) and mlist[-1]==own['last'],'品牌历史月份不唯一')
  for when,v,count,excluded in r['history']:
   key=(r['site'],r['group'],when)
   require(count==matches[key] and v==(volumes[key] if count else None) and excluded>=0,'月份汇总与逐 ASIN 证据不一致')
def check_signals(signals,market):
 require(signals.get('method') in ('2026-12-27.2','2026-12-29.1','2026-12-29.2') and signals['asOf']==market['asOf'],'选型规则版本或日期错误')
 known={(i['site'],i['sub'],i['id']):i for i in market['nodes']};seen=set()
 for x in signals['nodes']:
  k=(x['site'],x['sub'],x['id']);require(k in known and k not in seen and known[k]['group']==x['group'],'特征节点错位')
  seen.add(k);pc=known[k]['sample'];require(x['base']==pc['parents'] and x['unitsN']==pc['eligible'],'特征分母错位')
  require(x.get('dateMethod')=='excluded-sentinel-v2' and type(x.get('excludedEpoch')) is int and 0<=x['excludedEpoch']<=x['unknownDate']<=x['unitsN'],'上架日占位排除记录不符')
  if x['bands']:
   require(x['priceN']>=20 and x['priceN']/x['base']>=.8 and sum(b['n'] for b in x['bands'])==x['priceN'] and sum(b['units'] for b in x['bands'])==x['priceVolume'],'价格带不闭合')
   for b in x['bands']:
    require(abs(b['unitsPct']-100*b['units']/x['priceVolume'])<.001 and 0<=b['ownUnits']<=b['units'],'错误价带分母或品牌数')
  for g in x['signals']:
   require(x['unitsN']>=20 and x['unitsN']/x['base']>=.8 and x['positiveVolume']==pc['volume'] and 0<g['n']<=x['unitsN'],'标题样本不合格')
   require(0<=g['units']<=x['positiveVolume'] and abs(g['unitsPct']-100*g['units']/x['positiveVolume'])<.001 and re.fullmatch('[A-Z0-9]{10}',g['proof']['asin']),'标题证据不符')
   require(g['proof']['match'] and g['proof']['match'] in g['proof']['title'],'标题证据不完整')
  if 'recent' in x:
   recent=x['recent']
   require(x['unitsN']-x['unknownDate']==recent['known'] and recent['known']>=20 and recent['known']/x['base']>=.8,'上架日期覆盖不合格')
   require(0<=recent['units']<=recent['knownUnits'] and abs(recent['unitsPct']-100*recent['units']/recent['knownUnits'])<.001,'上新估量与分母不符')
 require(seen==set(known),'产品线索节点数不完整')
def shared_directory():
 def table(name):
  with (FIX/name).open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
 reg={a['P号']:a for a in table('词条注册表.csv')};sources={a['P号']:a for a in table('溯源表.csv')}
 metas={}
 for k,v in reg.items():
  src=sources.get(k,{})
  metas[k]=[v['词条'],v['板块'],v['单位'],v['更新频率'],src.get('来源',''),v.get('资讯key',''),v['状态']]
 mapping=table('模块编号映射.csv')
 modules=[(a['模块编号'],a['模块名称'],a['数据键'].split()) for a in mapping]
 owners={a['模块编号']:a['所属公司'] for a in mapping if a.get('所属公司')}
 # 跨部门只共享模块位置。招聘明细、专题快照等仍由所属页面装配。
 from 页面配置 import load_pages
 pages=load_pages(str(ROOT))[1]
 by_id={a['模块ID']:a['模块编号'] for a in mapping}
 locations={}
 for page in pages:
  with (ROOT/page['布局']).open(encoding='utf-8-sig',newline='') as stream:
   for row in csv.DictReader(stream):
    if row['类型']=='C':
     number=by_id[row['引用']]
     locations.setdefault(number,[]).append(page['ID'])
 return {'series':metas,'modules':modules,'chatOwners':owners,'locations':locations}
def resources(view):
 # 隔离复制与页面注入共用声明顺序，资料仍使用独立白名单，不允许从浏览器选择路径。
 spec=json.loads((ROOT/'工作台资源.json').read_text('utf-8-sig'),object_pairs_hook=unique)
 require(spec.get('版本')==1 and spec.get('分组'),'工作台资源清单版本错误')
 page_ids={'strategy','marketing','product','design','hr'}
 styles=[];js=[];seen=set()
 for part in spec['分组']:
  allowed=part['范围']
  require(isinstance(allowed,list) and allowed and (allowed==['*'] or set(allowed)<=page_ids),'工作台资源页面错误')
  for kind,ext,output in [('脚本','.js',js),('样式','.css',styles)]:
   for name in part[kind]:
    require(re.fullmatch(r'[\w-]+/[\w-]+\.'+ext[1:],name) and name not in seen,'资源重复或路径无效 '+name)
    seen.add(name)
    if '*' in allowed or view in allowed:output.append(name)
 require(js and js[-1]=='经营分析/总控.js','须在所有依赖之后初始化工作台')
 for name in ('经营分析/招聘.js','经营分析/岗位口径.js','经营分析/重点岗位.js','经营分析/重点岗位.css'):
  require((name in js+styles)==(view=='hr'),'招聘代码仅能进入人力页')
 return styles,js
def read_asset(p):
 path=ROOT/p
 require(path.resolve()==path.absolute() and path.is_file(),'未允许的前端文件')
 text=path.read_text(encoding='utf-8-sig')
 require(not re.search(r'</(?:script|style)\b',text,re.I),'内联闭合标记 '+p)
 return text
def safe_json(o):
 return json.dumps(o,ensure_ascii=False,allow_nan=False,separators=(',',':')).replace('<',r'\u003c').replace('>',r'\u003e').replace('&',r'\u0026').replace('\u2028',r'\u2028').replace('\u2029',r'\u2029')

def add_boss(data):
 # 历史 JD 为单独复核的摘编，只随人力页构建，永远不并入当前挂牌。
 import hr_talent_contract as hr
 archive=load('BOSS历史岗位.json')
 hr._safe(archive)
 require(archive.get('platform')=='boss' and hr.sha(hr.inline_json(archive).encode())==
         '580d3c982cd4a3ed3f4f28121411afeecbcc60fec9ab440318c8ee535367c2b7','BOSS 历史 JD 摘要与复核版不符')
 data['bossArchive']=archive
 folder=ROOT/'分析配置'
 if not (folder/hr.FILE).exists():return
 file=folder/hr.WATCH_FILE
 require(file.is_file() and file.resolve()==file.absolute(),'缺少本批 BOSS 招聘主体和对照资料')
 watch=json.loads(file.read_text('utf-8'),parse_constant=precise,object_pairs_hook=unique)
 profile=json.loads((folder/hr.FILE).read_text('utf-8'))
 hr._safe(watch)
 require(watch['platform']=='boss' and watch['day']==profile['cutoff_date'] and
         len(watch['rows'])==len(profile['records']),'BOSS 原表与当期画像不符')
 data['bossWatch']=watch

def merge_marine(previous,current):
 # 两个受控来源逐海区比较真实签发时刻。新批遗漏或倒退时保留有据的旧值和提示。
 def stamp(v):
  try:
   x=dt.datetime.fromisoformat(v)
   if x.tzinfo and x.utcoffset() is not None:return x.astimezone(dt.timezone.utc)
  except (ValueError,TypeError):pass
  return None
 allowed={'HKO','PZZ655','PZZ530','ANZ338','EGRR','RJTD'}
 table={};failed=set(current.get('failed',[]))
 for batch in (previous,current):
  seen=set()
  for item in batch.get('items',[]):
   key=item['code'];require(key in allowed and key not in seen,'海区编号无效或重复')
   seen.add(key)
   require(item['url'].startswith(('https://data.weather.gov.hk/openData/','https://tgftp.nws.noaa.gov/data/')),'未允许的海运公报')
   issued=stamp(item.get('issued'))
   if not issued:continue
   earlier=table.get(key)
   if earlier is None or issued>=stamp(earlier['issued']):table[key]=item
 for key,row in list(table.items()):
  if not any(x['code']==key and x is row for x in current.get('items',[])):
   table[key]={**row,'retained':True};failed.add(key)
 failed.update(allowed-set(table))
 return {**current,'items':list(table.values()),'failed':sorted(failed)}

def packet(view):
 data={'schema':1,'directory':shared_directory(),'market':load('海外渠道.json'),'filings':load('同业报告.json'),'marine':load('海运天气.json')}
 check_market(data['market']);check_reports(data['filings'])
 data['weather']=load('物流气象.json')
 climate=data['weather']
 require(re.fullmatch(r'20\d\d-\d\d-\d\d',climate.get('asOf','')) and climate.get('airports') and climate.get('historic'),'气象缺日期、机场或基准期')
 require(climate['historic']['first']<=climate['historic']['last']<int(climate['asOf'][:4]),'气象基准年份异常')
 require(all(len(month)==12 for d in climate['climate'].values() for month in d.values()),'气候月份缺行')
 for v in climate['sources'].values():
  u=urlsplit(v)
  require(u.scheme=='https' and u.hostname in {'www.jma.go.jp','www.ncei.noaa.gov','www.ndbc.noaa.gov','aviationweather.gov','www.hko.gov.hk','www.weather.gov','data.weather.gov.hk'} and not (u.username or u.password),'气象来源未登记')
 data['marine']=merge_marine(data['marine'],climate['marine'])
 for row in data['marine']['items']:
  require(row['url'].startswith(('https://data.weather.gov.hk/openData/','https://tgftp.nws.noaa.gov/data/')),'未允许的海运公报')
 if view=='hr':
  add_boss(data)
  data['jobs']=load('智联招聘.json');check_zl(data['jobs'])
  data['jobAffiliates']=load('智联关联.json');check_zl(data['jobAffiliates'],True)
  require(not set(c['code'] for c in data['jobs']['companies']).intersection(c['code'] for c in data['jobAffiliates']['companies']),'同一智联主体在两个观察范围重复')
 data['own']=load('自有品牌.json');check_own(data['own'],data['market'])
 data['opportunity']=load('选型证据.json');check_signals(data['opportunity'],data['market'])
 return data
def embed(html,view):
 if view not in {'strategy','marketing','hr','product','design'}:return html
 styles,js=resources(view)
 anchor='<section class="dept-lens" id="deptLens"'
 require(html.count(anchor)==1 and html.count('</body>')==1 and html.count('</head>')==1,'骨架位置异常')
 targets='<section id="dns-workbench" aria-label="经营分析与测算"></section>'
 if view=='hr':targets='<section id="dns-hr-channel"></section>'+targets+'<section id="dns-hr-other" hidden></section>'
 # 只嵌入静态白名单资料。智联明细仅随人力页面，不进入公共 DDATA 或其他页面。
 data=safe_json(packet(view));code='\n'.join(read_asset(s) for s in js);css='\n'.join(read_asset(s) for s in styles)
 html=html.replace(anchor,targets+'\n'+anchor,1)
 html=html.replace('</head>','<style id="da-styles">\n'+css+'\n</style></head>',1)
 head,tail=html.rsplit('</body>',1)
 return head+'<script type="application/json" id="da-data">'+data+'</script>\n<script id="da-engine">\n'+code+'\n</script>\n</body>'+tail

