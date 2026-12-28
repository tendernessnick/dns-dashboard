"""物流天气只读采集。只允许官方站点的固定公开产品。不读取或上传业务输入。"""
from __future__ import annotations
import argparse
from collections import Counter
import csv
from datetime import date, datetime, timedelta, timezone
import gzip, hashlib, io, json, os, re, sys, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit
import requests

ROOT=Path(__file__).resolve().parents[3]
DIR=Path(__file__).resolve().parent
CFG=ROOT/'数据治理/气象/站点与阈值.json'
BATCH=ROOT/'看板数据固化/专项批次'
PUBLIC=ROOT/'看板/经营分析/资料/物流气象.json'
CN=timezone(timedelta(hours=8))
UTC=timezone.utc
NCEI='https://www.ncei.noaa.gov/oa/synoptic-summary-of-the-day/'
NDBC='https://www.ndbc.noaa.gov/data/'
AWC='https://aviationweather.gov/api/data/'
HKO='https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=sc'
NOWCAST='https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=sc'
PUBLISHED='https://www.hko.gov.hk/en/cis/normal/1991_2020/normals.htm'
JMA='https://www.jma.go.jp/jma/jma-eng/jma-center/rsmc-hp-pub-eg/Besttracks/bst_all.zip'
HOSTS={'www.jma.go.jp','www.ncei.noaa.gov','www.ndbc.noaa.gov','aviationweather.gov','data.weather.gov.hk','tgftp.nws.noaa.gov'}
def require(ok,error):
    if not ok:raise ValueError(error)
def iso(t):
    return t.astimezone(CN).isoformat(timespec='seconds')
def current():
    return datetime.now(UTC)
def compact(obj):
    return json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':'))
def digest(b):
    return hashlib.sha256(b).hexdigest()
def write_new(file,raw,*,sealed=True):
    file.parent.mkdir(parents=True,exist_ok=True)
    require(file.resolve()==file.absolute(),'不允许链接到其他位置')
    if file.exists():
        if file.read_bytes()==raw:return
        require(not sealed,'同批文件不同，拒绝覆盖')
    fd,tmp=tempfile.mkstemp(dir=file.parent,prefix='.weather-',suffix='.tmp')
    try:
        with os.fdopen(fd,'wb')as f:f.write(raw);f.flush();os.fsync(f.fileno())
        if sealed and file.exists():require(file.read_bytes()==raw,'目标已由其他进程写入')
        else:os.replace(tmp,file)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

def config():
    obj=json.loads(CFG.read_bytes())
    require(obj['schema']==1 and 5<=obj['historyYears']<=20,'气象配置版本不符')
    require(all(re.fullmatch('[A-Z]{4}',k)and re.fullmatch('[A-Z0-9-]{11}',v[2])and re.fullmatch('[A-Z]{3}',v[1])for k,v in obj['airports'].items()),'机场站号无效')
    require(all(re.fullmatch('[A-Z]{4}',k)and re.fullmatch('[A-Z0-9-]{11}',v[2])for k,v in obj['coasts'].items()),'沿岸站号无效')
    require(all(re.fullmatch('[0-9]{5}',k)for k in obj['buoys']),'浮标号无效')
    require(len({v[2]for v in obj['airports'].values()})==len(obj['airports']),'同一气象站不可重复')
    t=obj['thresholds']
    require(-50<=t['coldC']<t['heatC']<=60 and all(type(x)in(int,float)and 0<x<99999 for k,x in t.items() if k!='coldC') and
            0.5<=t['goodMonthCoverage']<=1 and t['minYears']<=obj['historyYears'] and
            6<=t['validHoursBuoy']<=24,'复核阈值无效')
    return obj

def source(kind,code,year,cfg):
    if kind=='ssod':
        station=(cfg['airports']|cfg['coasts'])[code][2]
        return NCEI+f'v2/access/by-year/{year}/csv/SSOD_{station}_{year}.csv'
    if kind=='buoy':
        require(code in cfg['buoys'],'未知浮标')
        return NDBC+f'historical/stdmet/{code}h{year}.txt.gz'
    if kind=='realtime':
        require(code in cfg['buoys'],'未知浮标')
        return NDBC+f'realtime2/{code}.txt'
    if kind in ('metar','taf'):return AWC+kind+'?ids='+','.join(cfg['airports'])+'&format=json'
    if kind=='tracks':return JMA
    if kind=='warning':return HKO
    if kind=='hkforecast':return NOWCAST
    if kind=='marine':
        sys.path.insert(0,str(DIR.parent))
        import 海运公报
        return 海运公报.SOURCES[code][2]
    if kind=='isd':return 'https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv'
    if kind=='inventory':return NCEI+f'v2/inventory/ssod_v2.0.0_d{year}-inv.tar.gz'
    if kind=='ssoddoc':return NCEI+'doc/ssodv2_DOCUMENTATION.pdf'
    raise ValueError('未登记数据源')
def request(session,url,timeout=25):
    u=urlsplit(url)
    require(u.scheme=='https' and u.hostname in HOSTS and u.netloc==u.hostname,'拒绝未登记来源')
    for i in range(3):
        try:
            with session.get(url,timeout=(9,timeout),allow_redirects=False,stream=True)as r:
                if r.status_code in (408,500,502,503,504)and i<2:
                    time.sleep(1.5*(i+1));continue
                require(r.status_code==200 and r.url==url,'响应状态 '+str(r.status_code))
                pieces=[];total=0
                for block in r.iter_content(65536):
                    total+=len(block)
                    require(total<=7000000,'原件异常过大');pieces.append(block)
                return b''.join(pieces),r.headers.get('Last-Modified'),r.headers.get('Date')
        except (requests.ConnectionError,requests.Timeout):
            if i==2:raise
            time.sleep(1.5*(i+1))
def checked(kind,code,year,body,cfg,received):
    require(body,'空响应')
    if kind=='ssod':
        data=list(csv.DictReader(io.StringIO(body.decode('utf-8-sig'))))
        row=(cfg['airports']|cfg['coasts'])[code]
        require(data and all(x['STATION']==row[2] and x['DATE'].startswith(str(year)+'-') for x in data),'站点或年份不符')
        require(len({x['DATE'] for x in data})==len(data)<=366,'重复日期')
        require(all(abs(float(x['LATITUDE'])-row[3])<0.08 and abs(float(x['LONGITUDE'])-row[4])<0.08 for x in data),'机场位置复核失败')
        require(all(date.fromisoformat(x['DATE'])<=received.date()for x in data),'出现未来观测')
        require({'mean_visibility','mean_visibility_Measurement_Code','max_wind_speed','max_temperature','min_temperature','total_precipitation','total_precipitation_Measurement_Code','observed_pres_wx'}<=data[0].keys(),'SSOD 字段改变')
        return len(data),data[0]['Station_name']
    if kind in ('buoy','realtime'):
        blob=gzip.decompress(body) if kind=='buoy'else body
        lines=blob.decode('ascii').splitlines()
        require('WVHT'in lines[0] and 'WSPD'in lines[0]and 'm/s'in lines[1],'浮标报头错误')
        require(len(lines)>2,'浮标记录为空')
        if kind=='buoy':
            # 早期 NDBC 年文件可能带上年 12 月 31 日 23:50。只接受跨年 1 小时边界，入库按 UTC 年排除边行。
            def valid_year(s):
                cols=list(map(int,s.split()[:5]))
                return cols[0]==year or cols[:4]in([year-1,12,31,23],[year+1,1,1,0])
            require(all(valid_year(l)for l in lines[2:]if l.strip())and any(l.startswith(str(year))for l in lines[2:]),'浮标年度不符')
        return len(lines)-2,cfg['buoys'][code][0]
    if kind in ('metar','taf'):
        z=json.loads(body)
        require(isinstance(z,list)and 0<len(z)<=len(cfg['airports'])*3 and all(k['icaoId']in cfg['airports']for k in z),'机场报文范围异常')
        for item in z:
            raw=item['rawOb']if kind=='metar'else item['rawTAF']
            require(item['icaoId']in raw[:40],'机场标识不一致')
            issue=datetime.fromtimestamp(item['obsTime'],UTC)if kind=='metar'else datetime.fromisoformat(item['issueTime'].replace('Z','+00:00'))
            require(issue.tzinfo is not None and issue<=received+timedelta(minutes=5),'机场报头在未来或缺少时区')
        return len(z),','.join(x['icaoId'] for x in z)
    if kind in ('warning','hkforecast'):
        obj=json.loads(body)
        require(type(obj)is dict and (kind=='warning' or len(obj.get('weatherForecast',[]))>=5),'香港资料结构异常')
        return len(obj) if kind=='warning' else len(obj['weatherForecast']),'香港'
    if kind=='marine':
        import 海运公报
        item=海运公报.parse(code,body,received)
        return len(item['lines']),item['area']
    if kind=='tracks':
        import zipfile
        with zipfile.ZipFile(io.BytesIO(body))as z:
            require(z.namelist()==['bst_all.txt'] and z.getinfo('bst_all.txt').file_size<24000000,'气旋轨迹文件变化')
            text=z.read('bst_all.txt').decode('ascii')
            require('66666 '+str(year)[-2:]in text,'气旋轨迹缺少完整历史年度')
            return text.count('66666 '),'日本气象厅 RSMC Tokyo'
    if kind=='isd':
        require(b'"ICAO"'in body[:300] and b'ZGSZ'in body,'旧站点目录缺失')
        return body.count(b'\n')-1,'机场坐标参照'
    if kind=='inventory':require(body.startswith(b'\x1f\x8b'),'目录文件异常')
    if kind=='ssoddoc':require(body.startswith(b'%PDF'),'口径文件异常')
    return 1,kind

def log_path(day):
    require(re.fullmatch(r'20\d{6}',day),'日期不符')
    return BATCH/day/'物流气象/采集记录.jsonl'
def receipt(log,row):
    log.parent.mkdir(parents=True,exist_ok=True)
    with log.open('a',encoding='utf-8',newline='')as f:
        f.write(compact(row)+'\n');f.flush();os.fsync(f.fileno())
def receipts(cutoff=None):
    for fn in sorted(BATCH.glob('20??????/物流气象/采集记录.jsonl')):
        for line in fn.read_text('utf-8-sig').splitlines():
            if not line.strip():continue
            item=json.loads(line)
            if cutoff and datetime.fromisoformat(item['received'])>cutoff:continue
            yield fn.parent,item
def read(folder,info):
    f=folder/info['file']
    require(f.is_file() and f.resolve().is_relative_to(folder.resolve()) and f.absolute()==f.resolve(),'气象原件不存在')
    b=f.read_bytes();require(digest(b)==info['sha256'],'气象原件摘要不一致')
    return b
def latest(cutoff=None):
    valid={};failed={}
    for folder,v in receipts(cutoff):
        key=(v['kind'],v['code'],v['year'])
        if v['status']=='ok':
            if key not in valid or v['received']>=valid[key][1]['received']:valid[key]=(folder,v)
        elif key not in failed or v['received']>=failed[key]:failed[key]=v['received']
    return valid,failed

def jobs(cfg,stage,year):
    years=range(year-1,year-cfg['historyYears']-1,-1)
    if stage in ('history','all'):
        yield ('tracks','JMA',year-1)
        yield ('isd','ISD',0)
        yield ('inventory','NCEI',year-1)
        yield ('ssoddoc','NCEI',0)
        for yr in years:
            for code in cfg['airports']|cfg['coasts']:yield ('ssod',code,yr)
            for code in cfg['buoys']:yield ('buoy',code,yr)
    if stage in ('year','all'):
        for code in cfg['airports']|cfg['coasts']:yield ('ssod',code,year)
    if stage in ('brief','all'):
        for kind in ('metar','taf','warning','hkforecast'):yield (kind,'ALL',0)
        for code in cfg['buoys']:yield ('realtime',code,0)
        for code in ('HKO','PZZ655','PZZ530','ANZ338','EGRR','RJTD'):yield ('marine',code,0)

def json_safe_dates(body):
    return {x['DATE']for x in csv.DictReader(io.StringIO(body.decode('utf-8-sig')))}
def fetch(stage,force=False):
    cfg=config();d=current();year=d.year
    valid,_=latest(d);response=Counter();session=requests.Session()
    session.headers.update({'User-Agent':'DNS-Logistics-Weather/1.0 (limited business weather monitoring)'})
    for kind,code,yr in jobs(cfg,stage,year):
        token=(kind,code,yr);url=source(kind,code,yr,cfg)
        old=valid.get(token)
        if old and not force and old[1]['url']==url:
            age=(current()-datetime.fromisoformat(old[1]['received'])).total_seconds()
            if (kind in ('ssod','buoy','isd','inventory','ssoddoc')and yr!=year)or age<(21600 if kind=='ssod' else 900):
                read(*old);response['cached']+=1;continue
        t=current()
        try:
            b,changed,server=request(session,url)
            t=current();count,name=checked(kind,code,yr,b,cfg,t);h=digest(b)
            if old and kind=='marine':
                import 海运公报
                prior=海运公报.parse(code,read(*old),datetime.fromisoformat(old[1]['received']).astimezone(UTC))
                fresh=海运公报.parse(code,b,t)
                require(prior['issued']<=fresh['issued'],'拒绝时间倒退的海区公报')
            if old and kind=='ssod':
                # 未完年重新拉取时，不允许短暂服务降级导致旧观测日丢失。
                prev=json_safe_dates(read(*old))
                require(prev<=json_safe_dates(b),'新年表丢失历史日期，保留上一完整原件')
            ext={'tracks':'zip','buoy':'txt.gz','inventory':'tar.gz','ssoddoc':'pdf','isd':'csv','ssod':'csv','realtime':'txt','marine':'json' if code=='HKO'else 'txt'}.get(kind,'json')
            namefile=f'原始/{kind}/{code}_{yr or "快照"}_{h[:16]}.{ext}'
            log=log_path(t.astimezone(CN).strftime('%Y%m%d'))
            write_new(log.parent/namefile,b)
            item=dict(kind=kind,code=code,year=yr,status='ok',received=iso(t),url=url,sha256=h,file=namefile,rows=count,bytes=len(b),name=name,modified=changed,server=server)
            receipt(log,item);response['ok']+=1
            print('ok',kind,code,yr,count,name[:65],flush=True)
        except (ValueError,KeyError,IndexError,AttributeError,TypeError,requests.RequestException,EOFError,gzip.BadGzipFile) as e:
            t=current();log=log_path(t.astimezone(CN).strftime('%Y%m%d'))
            detail=str(e)[:100] if type(e)==ValueError else type(e).__name__
            receipt(log,dict(kind=kind,code=code,year=yr,status='failed',received=iso(t),url=url,error=detail))
            response['failed']+=1;print('missing',kind,code,yr,detail,flush=True)
            if detail in ('响应状态 429','响应状态 403','响应状态 401'):break
        time.sleep(.42)
    print(compact(response),flush=True)
    return response
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('stage',choices=['history','year','brief','all'])
    p.add_argument('--force',action='store_true',help='重新核对来源，保留旧原件')
    x=p.parse_args()
    report=fetch(x.stage,x.force)
    sys.exit(1 if report.get('failed')else 0)

