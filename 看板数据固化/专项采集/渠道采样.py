"""独立、有限、只读的授权采集。按参数和批次缓存原始响应，不调用看板原有的通用导入器。"""
import datetime as dt,sys,os,json,time,re,hashlib,sys,collections
from pathlib import Path
from sorftime_mcp import connect
ROOT=Path(__file__).resolve().parents[2]
ARCH=ROOT.parent/'研报数据整理'/'数据归档'
BATCH=os.environ.get('DNS_BATCH','20261227')
if not re.fullmatch('[0-9]{8}(?:_v[0-9]+)?',BATCH):raise ValueError('无效批次')
PROJ='DNS看板海外配件_'+BATCH
PROJECT=ARCH/'按项目归档'/PROJ
PROVIDER=ARCH/'按数据来源归档'/'Sorftime信息收集'/PROJ
RAW=PROJECT/'json'
OBS=ROOT/'看板数据固化/专项批次'/BATCH/'Sorftime'
SITE_NAMES={'US':'美国','GB':'英国','DE':'德国','FR':'法国','IT':'意大利','ES':'西班牙','JP':'日本','CA':'加拿大'}
LOCAL=dt.timezone(dt.timedelta(hours=8))
def now():return dt.datetime.now(LOCAL).isoformat(timespec='seconds')
def store_new(f,blob):
 f.parent.mkdir(parents=True,exist_ok=True)
 if f.exists():
  if f.read_bytes()!=blob:raise ValueError('不同内容不能覆盖同批次 '+f.name)
  return
 tmp=f.with_suffix('.'+str(os.getpid())+'.tmp')
 with tmp.open('xb') as stream:
  stream.write(blob);stream.flush();os.fsync(stream.fileno())
 try:tmp.rename(f)
 finally:
  if tmp.exists():tmp.unlink()
def key(name,args):
 s='-'.join(str(v) for k,v in sorted(args.items()) if k!='amz_site')
 suffix=hashlib.sha256(json.dumps(args,ensure_ascii=False,sort_keys=True).encode()).hexdigest()[:10]
 return f"{BATCH}_Sorftime_{SITE_NAMES[args['amz_site']]}_{name}_{re.sub(r'[^a-zA-Z0-9._-]','_',s)[:62]}_{suffix}.json"
def read(name,**args):
 f=RAW/key(name,args)
 if f.exists():return json.loads(f.read_bytes())['response']
def log_event(entry):
 OBS.mkdir(parents=True,exist_ok=True)
 with (OBS/'查询记录.jsonl').open('a',encoding='utf-8') as f:f.write(json.dumps(entry,ensure_ascii=False)+'\n')
class Channel:
 def __init__(self,cap=500):
  self.mcp=connect();self.start=self.credit=self.mcp.balance();self.cap=cap;self.good=self.count=self.err=0;self.last_at=0
  print('起始余额',self.credit,'本次查询预算上限',self.cap,flush=True)
 def check(self):
  self.credit=self.mcp.balance()
  print(now(),self.count,'次调用',self.good,'次有效',self.err,'次异常或无数据，当前余额',self.credit,'期间账户差额',self.start-self.credit,flush=True)
  if self.credit<100 or self.start-self.credit>self.cap:raise RuntimeError('达到查询预算边界，停止新增查询')
 def fetch(self,name,**args):
  fname=key(name,args);f=RAW/fname;other=PROVIDER/'json'/fname
  if f.exists() or other.exists():
   b=(f if f.exists() else other).read_bytes();store_new(f,b);store_new(other,b);return json.loads(b)['response']
  if self.count and self.count%20==0:self.check()
  if self.start-self.credit>=self.cap or self.credit<100:raise RuntimeError('余额保护')
  delay=0.65-(time.monotonic()-self.last_at)
  if delay>0:time.sleep(delay)
  self.last_at=time.monotonic()
  meta={'time':now(),'tool':name,'args':args,'file':fname}
  self.count+=1
  try:
   result=self.mcp.call(name,**args)
   if not isinstance(result,dict) or 'data' not in result:raise ValueError('结构不符')
   b=json.dumps({**meta,'source':'https://mcp.sorftime.com/','response':result},ensure_ascii=False,separators=(',',':')).encode('utf-8')
   if re.search(rb'[?&]key=|api[_-]?key["=:]|Authorization:|Bearer [a-zA-Z0-9_.-]{20}',b,re.I):raise ValueError('响应含需复核字段')
   store_new(f,b);store_new(other,b)
   self.good+=1
   log_event({**meta,'status':'ok','bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
   return result
  except (RuntimeError,KeyError,ValueError,IndexError) as e:
   self.err+=1;err=str(e) if type(e)==RuntimeError else type(e).__name__
   log_event({**meta,'status':'unavailable','error':err[:65]})
   print('查无结果或错误',name,args,err[:65],flush=True)
   if re.search('quota|credit|expired|403|429|401|limit|余额|不足',err,re.I):raise
   return None
if __name__=='__main__':
 cl=Channel(120)
 for name,kw in [('category_products_extended',{'page':1}),('category_products_extended_report',{'rank_range':6}),('category_trend',{'trend_index':0}),('category_report',{}),('product_search',{'brand':'NOVOO','page':1}),('product_search_from_history',{'brand':'NOVOO','page':1,'search_time':'2026-11'})]:
  if name.startswith('category_'):kw.update(node_id='17387627011')
  r=cl.fetch(name,amz_site='US',**kw)
  if r:
   d=r['data'];print(name,'响应键',list(d)[:30] if isinstance(d,dict) else len(d),json.dumps(d,ensure_ascii=False)[:550])
  cl.check()

