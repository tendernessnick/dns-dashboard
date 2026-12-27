"""按需抓取官方海域 Open Data 公报；固定 URL，不读取或外送订单、航线和用户地理位置。"""
from pathlib import Path
from datetime import datetime,timedelta,timezone
from email.utils import parsedate_to_datetime
import re,os,json,hashlib,urllib.request,urllib.error,sys
ROOT=Path(__file__).resolve().parents[2]
CACHE=ROOT/'看板'/'经营分析'/'资料'/'海运天气.json'
ARCHIVE=ROOT.parent/'研报数据整理'/'数据归档'
zone=timezone(timedelta(hours=8))
UTC=timezone.utc
TG='https://tgftp.nws.noaa.gov/data/'
SOURCES={
 'HKO':('华南沿岸','香港天文台','https://data.weather.gov.hk/openData/json/gb/sccw_json_datagov_uc.json'),
 'PZZ655':('洛杉矶及长滩近海','美国国家气象局',TG+'forecasts/marine/coastal/pz/pzz655.txt'),
 'PZZ530':('旧金山湾北部','美国国家气象局',TG+'forecasts/marine/coastal/pz/pzz530.txt'),
 'ANZ338':('纽约港','美国国家气象局',TG+'forecasts/marine/coastal/an/anz338.txt'),
 'EGRR':('东北大西洋 · 远洋海区','英国气象局 · NOAA 转发',TG+'raw/fq/fqnt21.egrr..txt'),
 'RJTD':('日本横滨 · NAVTEX 海区','日本气象厅 · NOAA 转发',TG+'raw/fq/fqjp63.rjtd..txt')}
def iso(d):return d.astimezone(zone).isoformat(timespec='seconds')
def day_time(code,ref):
 d,h,m=int(code[:2]),int(code[2:4]),int(code[4:])
 if not 1<=d<=31 or not 0<=h<=23 or not 0<=m<=59:raise ValueError('报头时间')
 opts=[(ref+timedelta(days=i)).replace(hour=h,minute=m,second=0,microsecond=0) for i in range(-18,19) if (ref+timedelta(days=i)).day==d]
 return min(opts,key=lambda t:abs((ref-t).total_seconds()))
def parse(k,raw,ref):
 name,source,url=SOURCES[k];t=raw.decode('utf-8-sig').replace('\r','').strip()
 item={'code':k,'area':name,'source':source,'url':url,'warnings':'','lines':[]}
 if k=='HKO':
  d=json.loads(t);issue=datetime.fromisoformat(d['updateTime']);expire=issue+timedelta(hours=24)
  if not re.search('二十四小时|24小时',d['weatherForecast'].get('title','').replace(' ','')):raise ValueError('海区时段口径待核')
  item.update(warnings=d.get('warnings') or '',summary=d.get('generalSituation',''),outlook=d.get('weatherOutlook',{}).get('info',''))
  for row in d['weatherForecast']['data']:
   item['lines'].append([row['locationName'],''.join(row.get(v,'') or '' for v in ('windInfo','weatherDescription','seaSituation'))])
  if len(item['lines'])<5 or not any('香港' in x[0] for x in item['lines']):raise ValueError('海区不完整')
  item['period']='发布后 24 小时，可能提前修订'
 elif k[0:3] in ('PZZ','ANZ'):
  expire=datetime.strptime(re.search(r'Expires:(\d{12})',t).group(1),'%Y%m%d%H%M').replace(tzinfo=UTC)
  wmo=re.search(r'(?m)^FZUS\d\d\s+K[A-Z]{3}\s+(\d{6})',t);issue=day_time(wmo[1],expire)
  h=re.split(r'(?m)^'+k+r'-\d{6}-',t)
  if len(h)!=2:raise ValueError('海区不匹配')
  chunk=h[1].split('$$')[0]
  alerts=re.findall(r'(?s)\.\.\.([A-Z][^.\n]*(?:WARNING|ADVISORY|WATCH)[^.]{0,260})\.\.\.',chunk)
  item.update(warnings=' '.join(' '.join(a.split()) for a in alerts),summary={'PZZ655':'穆古角至圣马特奥角内海，含圣卡塔利娜岛和阿纳卡帕岛。','PZZ530':'海湾大桥以北海域、圣巴勃罗湾及相邻水域。','ANZ338':'纽约港海域，时段按美东当地时间。'}[k],period='按报头有效期限核对，预报时段采用当地时间')
  pts=list(re.finditer(r'(?m)^\.([A-Z][A-Z0-9 ]{1,40})\.\.\.',chunk))
  for i,m in enumerate(pts[:6]):
   msg=' '.join(chunk[m.end():pts[i+1].start() if i+1<len(pts) else len(chunk)].split())
   item['lines'].append([m[1].strip(),msg[:520]])
  if not item['lines'] or not 0<(expire-issue).total_seconds()<=36*3600:raise ValueError('未读取有效时段')
 elif k=='EGRR':
  if 'FQNT21 EGRR' not in t or 'METAREA 1' not in t:raise ValueError('英国海区报头')
  issue=day_time(re.search('FQNT21 EGRR '+r'(\d{6})',t)[1],ref)
  until=re.search(r'UNTIL (\d{4}) UTC ON [A-Z]+ (\d{1,2}) ([A-Z]+) (\d{4})',t)
  if not until:raise ValueError('英国海区有效期缺失')
  expire=datetime.strptime(' '.join(until.groups()),'%H%M %d %B %Y').replace(tzinfo=UTC)
  if not 0<(expire-issue).total_seconds()<=36*3600:raise ValueError('英国海区时段')
  blocks=[b.strip() for b in re.split(r'\n\s*\n',t) if b.strip()]
  item.update(summary='英国气象局东北大西洋远洋公报。海区很广，不能据此判断欧洲目的港能否靠泊。',period='以英国气象局报头为准，行内时刻为 UTC')
  for b in blocks:
   words=b.splitlines()
   if len(words)<2:continue
   title=words[0].strip()
   if title in ('STORM WARNING','GALE WARNING','STORM WARNINGS'):item['warnings']=' '.join(words[1:])[:380]
   if re.search('SOLE|SHANNON|FASTNET|BAILEY|ROCKALL|FAEROES|FAIR ISLE|HEBRIDES|NORTHERN SECTION|CENTRAL SECTION|GENERAL SYNOPSIS',title) and len(title)<85:
    item['lines'].append([title,' '.join(words[1:])[:460]])
  item['lines']=item['lines'][:7]
  if not item['lines']:raise ValueError('公报未拆出海区')
 else:
  if 'FQJP63 RJTD' not in t or 'YOKOHAMA NAVTEX' not in t:raise ValueError('日本海区报头')
  issue=day_time(re.search(r'FQJP63 RJTD (\d{6})',t)[1],ref);expire=None
  body=t.split('REMARKS',1)
  item.update(summary='日本横滨 NAVTEX 广播覆盖区，非单一港口天气。',period='原文未给统一失效时间，仅供回看，使用前核对后续公报',warnings=body[-1].strip('=\n ')[:300] if len(body)>1 else '')
  item['lines']=[['SYNOPSIS',' '.join(body[0].splitlines()[3:])[:600]]]
 if issue>ref+timedelta(minutes=15) or not issue.tzinfo:raise ValueError('未来或无时区')
 item.update(issued=iso(issue),expires=iso(expire) if expire else None,received=iso(ref),digest=hashlib.sha256(raw).hexdigest())
 return item
def get_one(k):
 u=SOURCES[k][2]
 class Direct(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*args):raise ValueError('非预期跳转')
 opener=urllib.request.build_opener(Direct())
 for attempt in range(2):
  try:
   with opener.open(urllib.request.Request(u,headers={'User-Agent':'DNS-Marine-Planning/1.0'}),timeout=7) as res:
    if res.status!=200 or res.url!=u:raise ValueError('非预期跳转')
    raw=res.read(90000)
   break
  except urllib.error.HTTPError as err:
   if attempt or err.code not in (408,500,502,503,504):raise
  except (ConnectionError,TimeoutError,urllib.error.URLError):
   if attempt:raise
 if len(raw)>=90000 or len(raw)<50:raise ValueError('响应体异常')
 return parse(k,raw,datetime.now(UTC)),raw
def archive(k,obj,raw):
 ext='json' if k=='HKO' else 'txt';stamp=re.sub(r'\D','',obj['issued'])[:12]
 proj='DNS看板海运天气';filename=f"{stamp[:8]}_{'HKO' if k=='HKO' else 'NOAA'}_{k}_海域预报{stamp[8:]}_{obj['digest'][:8]}.{ext}"
 for base in [ARCHIVE/'按项目归档'/proj,ARCHIVE/'按数据来源归档'/('香港天文台信息收集' if k=='HKO' else 'NOAA信息收集')/proj]:
  f=base/ext/filename;f.parent.mkdir(parents=True,exist_ok=True)
  if f.exists() and f.read_bytes()!=raw:raise ValueError('归档冲突')
  if not f.exists():f.write_bytes(raw)
  p=base/'索引.md'
  if not p.exists():p.write_text('| 文件名 | 来源URL | 获取日期 | 实际颗粒度 | 备注 |\n|---|---|---|---|---|\n',encoding='utf8')
  if filename not in p.read_text('utf8'):
   with p.open('a',encoding='utf8') as out:out.write(f"| {ext}/{filename} | {obj['url']} | {obj['received']} | {obj['area']} | 官方预报，发布 {obj['issued']}，不定时更新，非船期 |\n")
def collect(save=True):
 import concurrent.futures as cf
 prior=json.loads(CACHE.read_bytes()) if CACHE.is_file() else {'items':[]}
 by={v['code']:v for v in prior['items']}
 items=[];errs=[]
 with cf.ThreadPoolExecutor(max_workers=2) as ex:
  futures={k:ex.submit(get_one,k) for k in SOURCES}
  for k,f in futures.items():
   try:
    item,raw=f.result()
    if k in by and by[k].get('issued','')>item['issued']:raise ValueError('旧公报')
    if save:archive(k,item,raw)
    items.append(item)
   except Exception as e:
    errs.append(k)
    if k in by:items.append(dict(by[k],retained=True))
    if save:print(k,type(e).__name__,str(e)[:95],flush=True)
 if not items:raise RuntimeError('海运公报暂不可用')
 packet={'schema':1,'readAt':iso(datetime.now(UTC)),'items':items,'failed':errs}
 if save and len(errs)<len(SOURCES):
  CACHE.parent.mkdir(exist_ok=True,parents=True);tmp=CACHE.with_suffix('.json.tmp')
  tmp.write_text(json.dumps(packet,ensure_ascii=False,indent=2),encoding='utf8');os.replace(tmp,CACHE)
 return packet
if __name__=='__main__':
 m=collect()
 print([(v['code'],v['issued'],v['expires'],len(v['lines'])) for v in m['items']],m['failed'])

