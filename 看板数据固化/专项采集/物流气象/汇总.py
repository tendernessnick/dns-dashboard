"""核对历史观测，计算按月暴露频率与在途复核窗口。所有事实带有原件摘要。"""
from __future__ import annotations
import argparse,calendar,csv,gzip,io,json,math,re,sqlite3,sys,tarfile,zipfile,zlib
from collections import Counter,defaultdict
from contextlib import closing
from datetime import date,datetime,timedelta,timezone
from pathlib import Path
from 采集 import (BATCH,CFG,CN,DIR,ROOT,UTC,PUBLIC,AWC,HKO,PUBLISHED,config,current,iso,compact,
                   digest,latest,read,receipts,require,source,write_new,checked)
sys.path.insert(0,str(DIR.parent))
from 海运公报 import SOURCES,parse as marine_parse

GOV=CFG.parent
DB=GOV/'本地库/物流气象.sqlite3'
LEGACY=PUBLIC.with_name('海运天气.json')
def db_open(path=DB):
    path.parent.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(path,timeout=40)
    db.row_factory=sqlite3.Row
    db.execute('PRAGMA synchronous=FULL')
    db.executescript((GOV/'历史库.sql').read_text('utf8'))
    return db
def num(value,minimum=0,maximum=1000):
    try:v=float(value)
    except (ValueError,TypeError):return None
    return v if math.isfinite(v) and minimum<=v<=maximum else None
def moment(a):
    t=datetime.fromtimestamp(a,UTC)if type(a) in (float,int) else datetime.fromisoformat(str(a).replace('Z','+00:00'))
    require(t.tzinfo is not None,'报文缺少时区')
    return t
def parse_land(body,info):
    for r in csv.DictReader(io.StringIO(body.decode('utf-8-sig'))):
        gust=num(r['max_wind_speed'],0,110)
        count=int(r.get('mean_wind_speed_Measurement_Code','0')or 0)
        viscnt=int(r['mean_visibility_Measurement_Code'])
        vis=num(r['mean_visibility'],0,300)if viscnt>=4 else None
        flag=r['total_precipitation_Measurement_Code']
        rain=num(r['total_precipitation'],0,3000) if flag in ('D','F','G','24')else None
        code=r['observed_pres_wx']
        code=code if re.fullmatch('[01]{6}',code)else None
        yield (info['code'],r['DATE'],'ssod',info['sha256'],gust if count>=4 else None,vis,rain,code,None,count,None,viscnt,flag)

def buoy_rows(body,year=0):
    content=gzip.decompress(body) if year else body
    lines=content.decode('ascii').splitlines()
    keys=lines[0].split()
    w=keys.index('WSPD');h=keys.index('WVHT')
    require(lines[1].split()[w]=='m/s'and lines[1].split()[h]=='m','浮标单位待核对')
    seen={}
    for line in lines[2:]:
        v=line.split()
        if not v or len(v)<=max(w,h):continue
        stamp=datetime(*map(int,v[:5]),tzinfo=UTC)
        if year and stamp.year!=year:continue
        values=(num(v[w],0,85),num(v[h],0,45))
        if stamp in seen:
            require(seen[stamp]==values,'同一观测时刻数值矛盾，须复核原件')
            continue
        seen[stamp]=values
        yield stamp,*values
def parse_buoy(body,info):
    data=defaultdict(lambda:[{},{}])
    for stamp,wavewind,wave in buoy_rows(body,info['year']):
        pair=data[stamp.date().isoformat()]
        for dic,x in zip(pair,(wavewind,wave)):
            if x is not None:dic[stamp.hour]=max(x,dic.get(stamp.hour,0))
    for day,(winds,waves) in sorted(data.items()):
        yield (info['code'],day,'buoy',info['sha256'],max(winds.values(),default=None),None,None,None,
               max(waves.values(),default=None),len(winds),len(waves),None,None)
def compute(traces,station,year,limits,buoy=False,thermal=None):
    metrics=('wind','wave')if buoy else ('wind','visibility','rain','thunder','fog','snow')
    stats={(month,k):[0,0]for month in range(1,13)for k in metrics}
    # 某些无人站全年天气码恒为 000000，无法判断是否记录过天气现象。
    # 保留全部编码，按站年排除该列，不影响其他要素。
    traces=list(traces)
    flags_available=any(v[7] and v[7]!='000000' for v in traces)
    if not buoy and thermal is not None:
        stats.update({(month,k):[0,0]for month in range(1,13)for k in ('heat','cold')})
    for row in traces:
        _,day,kind,_,wind,vis,rain,flags,wave,win_count,wav_count,_,_=row
        d=date.fromisoformat(day)
        if d.year!=year:continue
        def inc(key,hit):
            z=stats[d.month,key];z[0]+=int(hit);z[1]+=1
        if wind is not None and (not buoy or win_count>=limits['validHoursBuoy']):inc('wind',wind>=limits['windMs'])
        if buoy:
            if wave is not None and wav_count>=limits['validHoursBuoy']:inc('wave',wave>=limits['waveM'])
        else:
            if vis is not None:inc('visibility',vis<limits['visKm'])
            if rain is not None:inc('rain',rain>=limits['rainMm'])
            if thermal is not None:
                high,low=thermal.get(day,(None,None))
                if high is not None:inc('heat',high>=limits['heatC'])
                if low is not None:inc('cold',low<=limits['coldC'])
            if flags and flags_available:
                for name,pos in (('thunder',4),('fog',0),('snow',2)):inc(name,flags[pos]=='1')
    for (m,key),(hits,observed) in stats.items():
        possible=calendar.monthrange(year,m)[1]
        require(0<=hits<=observed<=possible,'月度样本数冲突')
        yield (station,f'{year}-{m:02}',key,hits,observed,possible,int(observed>=limits['goodMonthCoverage']*possible))

def aggregate(monthly,limits,first,last):
    stats=defaultdict(lambda:defaultdict(lambda:[[]for _ in range(12)]))
    for station,ym,key,h,n,possible,ok in monthly:
        yr,mm=map(int,ym.split('-'))
        if first<=yr<=last:stats[station][key][mm-1].append((yr,h,n,possible,ok))
    result={}
    for st,idx in stats.items():
        result[st]={}
        for key,mats in idx.items():
            entries=[]
            for mi,rs in enumerate(mats,1):
                qualified=[r for r in rs if r[-1]]
                n=sum(r[2]for r in qualified);hits=sum(r[1]for r in qualified)
                # 列顺序见治理文档。附保留年份，避免只给一个无来源的百分比。
                entries.append([hits,n,len(qualified),
                    round(100*hits/n,1) if n and len(qualified)>=limits['minYears']else None,
                    sum(r[2]for r in rs),sum(calendar.monthrange(y,mi)[1]for y in range(first,last+1)),
                    sum(1<<(r[0]-first)for r in qualified)])
            result[st][key]=entries
    return result

def hindcast(monthly,limits,first,last):
    """留出最后完整年。以当年有效天数加权比较季节比例和全年同一比例，只使用此前年度。"""
    groups=defaultdict(list)
    for station,ym,key,hits,n,total,ok in monthly:
        if ok and first<=int(ym[:4])<=last:groups[(station,key)].append((int(ym[:4]),int(ym[-2:]),hits,n))
    outcome={}
    for (station,key),rs in groups.items():
        train=[r for r in rs if r[0]<last]
        if not train:continue
        annual=sum(r[2]for r in train)/sum(r[3]for r in train)
        errors=[];paired=[]
        for _,m,h,n in sorted(r for r in rs if r[0]==last):
            subset=[r for r in train if r[1]==m]
            if len(subset)<limits['minYears']:continue
            p=sum(r[2]for r in subset)/sum(r[3]for r in subset)
            errors.append((n,abs(h-n*p),abs(h-n*annual)))
            paired.append([m,h,n,round(100*p,2),round(100*annual,2)])
        if len(errors)<9:continue
        count=sum(r[0]for r in errors)
        values=[round(100*sum(r[i]for r in errors)/count,2) for i in (1,2)]
        outcome.setdefault(station,{})[key]={'months':len(errors),'days':count,
            'season':values[0],'flat':values[1],'records':paired}
    return outcome

def greatarc(lat,lon,a,b):
    x,y=map(math.radians,(lat,a));dx=math.radians(lat-a);dy=math.radians(lon-b)
    return 12742*math.asin(min(1,math.sqrt(math.sin(dx/2)**2+math.cos(x)*math.cos(y)*math.sin(dy/2)**2)))
def tracks(body,cfg,first,last):
    with zipfile.ZipFile(io.BytesIO(body))as z:
        stream=z.read('bst_all.txt').decode('ascii').replace('\r','').splitlines()
    ptr=0;years=set();events={};radius=cfg['thresholds']['trackKm']
    while ptr<len(stream):
        header=stream[ptr];ptr+=1
        if not header.strip():continue
        require(header.startswith('66666 '),'JMA 原件报头有误')
        _,sid,n=header.split()[:3];size=int(n)
        stroke=stream[ptr:ptr+size];ptr+=size
        require(len(stroke)==size,'气旋记录被截断')
        name=header[30:50].strip()or sid
        for line in stroke:
            fields=line.split();ymdh,mark,grade,lat,lon=fields[:5]
            yr=int(ymdh[:2]);yr+=(1900 if yr>=51 else 2000)
            if not first<=yr<=last:continue
            require(mark=='002'and len(ymdh)==8,'气旋轨迹格式异常')
            years.add(yr)
            if grade not in ('3','4','5','9'):continue
            stamp=datetime.strptime(str(yr)+ymdh[2:],'%Y%m%d%H').replace(tzinfo=UTC)
            for key,(label,a,b) in cfg['trackPoints'].items():
                dist=greatarc(int(lat)/10,int(lon)/10,a,b)
                if dist>radius:continue
                k=(key,stamp.strftime('%Y-%m'),sid)
                if k not in events:events[k]=[stamp.isoformat(),dist,int(grade),name]
                else:
                    q=events[k]
                    if dist<q[1]:q[0]=stamp.isoformat();q[1]=dist
                    q[2]=max(q[2],int(grade))
    require(years==set(range(first,last+1)),'气旋资料缺年')
    by={}
    for key in cfg['trackPoints']:
        rows=[]
        for m in range(1,13):
            ms=[(k,v)for k,v in events.items()if k[0]==key and k[1].endswith(f'-{m:02}')]
            yrs=sorted({int(k[1][:4]) for k,v in ms})
            recent=sorted(ms,key=lambda x:x[1][0],reverse=True)[:3]
            rows.append({'events':len(ms),'years':yrs,'last':[[k[2],v[3],v[0][:10],round(v[1])] for k,v in recent]})
        by[key]=rows
    return by,[(k[0],k[1],k[2],v[0],round(v[1],3),v[2],v[3]) for k,v in sorted(events.items())]

def air_details(item):
    raw=str(item.get('visib')if item.get('visib')is not None else '')
    vis=num(raw.rstrip('+'),0,150)
    cloud=[num(x.get('base'),0,80000)for x in (item.get('clouds')or[])if x.get('cover')in ('BKN','OVC','VV')]
    cloud.append(num(item.get('vertVis'),0,80000))
    return {'wind':num(item.get('wspd'),0,250),'gust':num(item.get('wgst'),0,250),
            'vis':round(vis*1.609344,3)if vis is not None else None,'floor':raw.endswith('+'),
            'cloud':min((v for v in cloud if v is not None),default=None),'wx':str(item.get('wxString')or'')[:88],
            'shear':num(item.get('wshearSpd'),0,250)}
def aviation(kind,item,received):
    code=item['icaoId'];air={'code':code}
    if kind=='metar':
        stamp=moment(item['obsTime']);raw=item['rawOb']
        air.update(issued=iso(stamp),raw=raw[:1100],**air_details(item))
    else:
        stamp=moment(item['issueTime']);raw=item['rawTAF'];begin=moment(item['validTimeFrom']);end=moment(item['validTimeTo'])
        require(begin<end and 0<(end-stamp).total_seconds()<=42*3600,'机场预报日期超界')
        groups=[]
        for g in item['fcsts']:
            a,b=moment(g['timeFrom']),moment(g['timeTo'])
            if a>=end or b<=begin:continue
            require(a<b,'机场预报时段异常')
            groups.append(dict(start=iso(max(a,begin)),end=iso(min(b,end)),change=g.get('fcstChange')or'BASE',
                               chance=num(g.get('probability'),0,100),**air_details(g)))
        require(groups or re.search(r'\b(?:CNL|NIL)\b',raw),'缺少预报组')
        air.update(issued=iso(stamp),validFrom=iso(begin),validTo=iso(end),groups=groups,raw=raw[:2500],
                   cancelled=bool(re.search(r'\b(?:CNL|NIL)\b',raw)))
    require(code in raw[:40] and stamp<=received+timedelta(minutes=5),'机场报文与时间不符')
    return air

def latest_buoy(body,received):
    rows=sorted((x for x in buoy_rows(body)if x[0]<=received+timedelta(minutes=5)),reverse=True)
    data={}
    for col,key in ((1,'wind'),(2,'wave')):
        r=next((v for v in rows if v[col]is not None),None)
        if r:data[key]={'issued':iso(r[0]),'value':r[col]}
    return data
def hko_forecast(d,received):
    stamp=moment(d['updateTime'])
    require(stamp<=received+timedelta(minutes=5),'发布时间未到')
    days=[]
    for row in d['weatherForecast']:
        when=datetime.strptime(row['forecastDate'],'%Y%m%d').date()
        require(0<=(when-stamp.astimezone(CN).date()).days<=10,'九天预报日期无效')
        days.append([when.isoformat(),row['forecastWind'][:100],row['forecastWeather'][:130],row.get('PSR')or''])
    return {'issued':iso(stamp),'days':days}
def warnings(d,received):
    items=[]
    for key,v in d.items():
        if v.get('actionCode')in ('CANCEL','CANCELLED','CNL'):continue
        stamp=moment(v.get('updateTime') or v['issueTime'])
        if stamp>received+timedelta(minutes=5):continue
        items.append({'id':key,'code':v.get('code') or key,'label':v.get('name')or key,'type':v.get('type')or'',
                      'action':v.get('actionCode')or'','issued':iso(stamp),
                      'end':iso(moment(v['expireTime']))if v.get('expireTime')else None})
    return {'issued':iso(received),'items':items}


def verify_inventory(valid,cfg,year):
    bare=read(*valid['isd','ISD',0])
    old={r['ICAO']:r for r in csv.DictReader(io.StringIO(bare.decode('utf8')))if r.get('ICAO') in cfg['airports'] and r.get('END','')>='20250101'}
    watch={v[2]:k for k,v in (cfg['airports']|cfg['coasts']).items()}
    body=read(*valid['inventory','NCEI',year])
    found={}
    with tarfile.open(fileobj=io.BytesIO(body),mode='r:gz')as tar:
        for m in tar:
            key=m.name.split('_')
            if len(key)!=3 or key[1]not in watch:continue
            require(m.isfile() and m.size<30000,'测站索引异常')
            v=json.load(tar.extractfile(m));lon,lat=v['location']['coordinates']
            code=watch[key[1]];meta=(cfg['airports']|cfg['coasts'])[code]
            distance=greatarc(lat,lon,meta[3],meta[4])
            require(distance<6,'与登记坐标不符 '+code)
            if code in cfg['airports']:
                ref=old[code]
                require(greatarc(lat,lon,float(ref['LAT']),float(ref['LON']))<6,'机场旧站坐标不符 '+code)
            found[code]=[key[1],lat,lon,round(distance,2)]
    require(set(found)==set(watch.values()),'SSOD 清单未找到全部登记站')
    return found

def land_and_sea(db,valid,cfg,first,last):
    stations=cfg['airports']|cfg['coasts']|cfg['buoys']
    monthly=[];counts=Counter();catalog={}
    for code,meta in stations.items():
        buoy=code in cfg['buoys']
        kind='buoy' if buoy else 'ssod'
        for year in range(first,last+2):
            src=valid.get((kind,code,year))
            if src is None:
                if year<=last:monthly.extend(compute([],code,year,cfg['thresholds'],buoy))
                continue
            folder,info=src;raw=read(folder,info)
            require(info['url']==source(kind,code,year,cfg),'测站映射变化，需要重采 '+code)
            existing=db.execute('SELECT * FROM day_value WHERE station=? AND digest=? ORDER BY day_utc',(code,info['sha256'])).fetchall()
            if not existing:
                rows=list(parse_buoy(raw,info)if buoy else parse_land(raw,info))
                db.executemany('INSERT INTO day_value VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',rows)
            else:rows=existing
            require(rows and all(r[1].startswith(str(year))for r in rows),'原始年度日表冲突')
            thermal=None
            if not buoy:
                thermal={x['DATE']:(num(x['max_temperature'],-95,65),num(x['min_temperature'],-95,65))
                         for x in csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))}
                require(all(not (hi is not None and lo is not None)or hi>=lo for hi,lo in thermal.values()),'日高低温倒置')
                db.executemany('INSERT OR IGNORE INTO thermal_value VALUES(?,?,?,?,?)',((code,day,info['sha256'],hi,lo)for day,(hi,lo)in thermal.items()))
            if year<=last:
                monthly.extend(compute(rows,code,year,cfg['thresholds'],buoy,thermal));counts[kind]+=len(rows)
            else:counts['yearToDate']+=len(rows)
            catalog[code]={'first':catalog.get(code,{}).get('first',rows[0][1]),'last':rows[-1][1],
                           'name':info.get('name',code),'source':info['url'],'year':year}
    return monthly,counts,catalog

def parse_bulletin(code,raw,received):
    # WMO 报头只有日、时及分。英国和日本转发以 UTC 为基准解码，回执展示为东八区。
    require(received.tzinfo is not None,'公报接收时刻缺少时区')
    return marine_parse(code,raw,received.astimezone(UTC))

def observation_packet(db,valid,failed,cfg,now):
    airports={k:{'name':v[0],'iata':v[1],'area':v[-1]} for k,v in cfg['airports'].items()}
    buoys={k:{'name':v[0],'route':v[1],'location':v[2]}for k,v in cfg['buoys'].items()}
    packet={'airports':airports,'buoys':buoys,'marine':{'schema':1,'items':[],'failed':[]},'warnings':None,'hk':None}
    old={r['code']:r for r in json.loads(LEGACY.read_bytes())['items'] if moment(r['received'])<=now}if LEGACY.is_file()else {}
    def keep(kind,code,entry,stamp,end=None):
        db.execute('INSERT OR IGNORE INTO wx_signal VALUES(?,?,?,?,?,?,?)',(kind,code,stamp,entry.get('validFrom'),end,entry['digest'],compact(entry)))
        if kind=='marine' and code in ('EGRR','RJTD') and not entry.get('retained'):
            # 只隔离同源、同一份原文解析时区所致的 8 小时差，不删除原记录。
            db.execute("""INSERT OR IGNORE INTO signal_correction
                SELECT kind,station,issued,digest,?,'WMO 报头按 UTC 解码',? FROM wx_signal
                WHERE kind=? AND station=? AND digest=? AND datetime(issued,'+8 hours')=datetime(?)""",
                (stamp,iso(current()),kind,code,entry['digest'],stamp))
    # 缺单站或源端报文倒退时，回到本机已写入且不晚于回放时刻的上一条。绝不把旧报标为当前。
    def best_airport(kind,station,item):
        prior=db.execute("""SELECT normalized_json FROM verified_signal WHERE kind=? AND station=? AND
            datetime(json_extract(normalized_json,'$.received'))<=datetime(?) ORDER BY datetime(issued) DESC,
            datetime(json_extract(normalized_json,'$.received')) DESC LIMIT 1""",(kind,station,iso(now))).fetchone()
        if prior:
            historical=json.loads(prior[0])
            if item is None or moment(historical['issued'])>moment(item['issued']):return dict(historical,retained=True)
        return item
    for k,(folder,info) in sorted(valid.items()):
        kind,code,_=k
        if kind not in ('metar','taf','warning','hkforecast','realtime','marine'):continue
        raw=read(folder,info)
        prior=bool(k in failed and failed[k]>=info['received'])
        received=moment(info['received'])
        meta=dict(digest=info['sha256'],received=iso(received),retained=prior)
        if kind in ('metar','taf'):
            for row in json.loads(raw):
                st=row['icaoId']
                if st not in airports:continue
                air=aviation(kind,row,received)
                key='obs' if kind=='metar'else 'taf'
                air.update(meta,url=AWC+kind+'?ids='+st+'&format=json')
                if key not in airports[st]or air['issued']>airports[st][key]['issued']:airports[st][key]=air
                keep(kind,st,air,air['issued'],air.get('validTo'))
        if kind=='realtime':
            entry=latest_buoy(raw,received);entry.update(meta,url=info['url'])
            buoys[code]['latest']=entry
            keep(kind,code,entry,meta['received'])
        if kind=='warning':
            v=warnings(json.loads(raw),received);v.update(meta,url=info['url'])
            packet['warnings']=v;keep(kind,code,v,v['issued'])
        if kind=='hkforecast':
            v=hko_forecast(json.loads(raw),received);v.update(meta,url=info['url'])
            packet['hk']=v;keep(kind,code,v,v['issued'])
        if kind=='marine':
            item=parse_bulletin(code,raw,received)
            if prior:item['retained']=True
            if code in old and old[code]['issued']>item['issued']and moment(old[code]['received'])<=now:
                item=dict(old[code],retained=True)
            if item.get('retained'):packet['marine']['failed'].append(code)
            packet['marine']['items'].append(item);keep(kind,code,item,item['issued'],item.get('expires'))
    for st,item in airports.items():
        for kind,key in [('metar','obs'),('taf','taf')]:
            picked=best_airport(kind,st,item.get(key))
            if picked:item[key]=picked
    for code in SOURCES:
        if any(v['code']==code for v in packet['marine']['items']):continue
        packet['marine']['failed'].append(code)
        if code in old and moment(old[code]['received'])<=now:packet['marine']['items'].append(dict(old[code],retained=True))
    rows=packet['marine']['items'];rows.sort(key=lambda a:list(SOURCES).index(a['code']))
    packet['marine']['readAt']=max((r['received']for r in rows),default=None)
    return packet

def render_index(archive,folder):
    lines=['# 物流气象原件索引','','官方来源的操作快照和历史观测单独留存。采集日志保留所有回执。同一内容只存一次，修订不覆盖原件。','',
           '| 资料 | 站点 | 属年 | 北京时间 | 行数 | 来源与原件 |','| --- | --- | --- | --- | ---: | --- |']
    for f,info in archive:
        if f!=folder:continue
        row=[info['kind'],info['code'],str(info['year']or '当次'),info['received'],str(info.get('rows','—'))]
        row.append('[来源]('+info['url']+') · '+('[原件]('+info['file']+')'if info['status']=='ok'else '未取得 · '+info.get('error','待核')))
        lines.append('| '+' | '.join(row)+' |')
    write_new(folder/'索引.md',('\n'.join(lines)+'\n').encode(),sealed=False)

def build(cutoff=None,activate=False,dbpath=DB):
    cfg=config();now=moment(cutoff)if cutoff else current()
    require(now<=current()+timedelta(minutes=1),'不允许以未来时间生成')
    valid,bad=latest(now);archive=list(receipts(now))
    require(valid,'没有本机原件，请先执行采集')
    first=now.year-cfg['historyYears'];last=now.year-1
    refs=[(k,a[1]['sha256'],a[1]['received'])for k,a in sorted(valid.items())]
    all_fails=[(k,t)for k,t in sorted(bad.items())if k not in valid or t>=valid[k][1]['received']]
    for k,(folder,info)in valid.items():
        if k[0]in ('ssod','buoy')and not first<=k[2]<=last+1:continue
        require(info['url']==source(*k,cfg),'资料来源与配置不符 '+k[1])
    policy=digest(CFG.read_bytes())
    hkraw=(GOV/'香港气候常值.json').read_bytes();normals=json.loads(hkraw)
    require(normals['url']==PUBLISHED and all(len(normals[k])==12 for k in ('monsoon','t1','t3','t8','rain','rain25','thunder','fog')),'历史常值不完整')
    read_at=max(x[1]['received']for x in archive)
    batchday=read_at[:10].replace('-','')
    out=BATCH/batchday/'物流气象'
    with closing(db_open(dbpath))as db,db:
        for folder,v in archive:
            k=(v['kind'],v['code'],v['year']);status=v['status']
            db.execute('INSERT OR IGNORE INTO receipt VALUES(?,?,?,?,?,?,?)',(v['received'],*k,status,v.get('sha256'),v.get('error')))
            if status=='ok':
                read(folder,v)
                db.execute('INSERT OR IGNORE INTO raw_document VALUES(?,?,?,?,?,?,?,?)',
                 (v['sha256'],*k,v['url'],(folder/v['file']).relative_to(ROOT).as_posix(),v['received'],v['rows']))
        coords=verify_inventory(valid,cfg,last)
        monthly,counts,stations=land_and_sea(db,valid,cfg,first,last)
        stats=aggregate(monthly,cfg['thresholds'],first,last)
        src=valid.get(('tracks','JMA',last));require(src,'缺少气旋档案')
        track_data,events=tracks(read(*src),cfg,first,last)
        db.executemany('INSERT OR IGNORE INTO cyclone_visit VALUES(?,?,?,?,?,?,?,?,?)',((*v,src[1]['sha256'],policy)for v in events))
        packet=observation_packet(db,valid,bad,cfg,now)
        pack=dict(schema=1,asOf=read_at[:10],readAt=read_at,revision=cfg['revision'],thresholds=cfg['thresholds'],
                  coasts=cfg['coasts'],historic={'first':first,'last':last,'counts':dict(counts),'stations':stations,'coordinates':coords},
                  climate=stats,backtest=hindcast(monthly,cfg['thresholds'],first,last),trackPoints=cfg['trackPoints'],tracks=track_data,normal=normals,**packet)
        pack['status']={'unresolved':[list(key)for key,t in all_fails],'sources':len(valid),'trackVisits':len(events)}
        pack['sources']={'track':'https://www.jma.go.jp/jma/jma-eng/jma-center/rsmc-hp-pub-eg/besttrack.html',
                         'station':'https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly/synoptic-summary-of-the-day',
                         'buoy':'https://www.ndbc.noaa.gov/faq/measdes.shtml','airport':'https://aviationweather.gov/data/api/'}
        raw=compact(pack).encode()
        require(len(raw)<600000 and all(not s in raw.lower() for s in (b'file://',b'api_key',b'authorization:',b'<script',b'</script')),'气象静态资料超限或含异常标记')
        batch=batchday+'-'+digest(raw)[:15]
        db.execute('INSERT OR IGNORE INTO wx_run VALUES(?,?,?,?,?,?,?)',(batch,read_at,policy,compact(cfg),compact(refs),digest(raw),zlib.compress(raw)))
        db.executemany('INSERT OR IGNORE INTO monthly_rate VALUES(?,?,?,?,?,?,?,?)',((batch,*r)for r in monthly))
        require(db.execute('PRAGMA integrity_check').fetchone()[0]=='ok' and not db.execute('PRAGMA foreign_key_check').fetchall(),'历史库完整性检查失败')
        db.commit()
    index=out/'复核'/batch
    base=[('月度核查.csv',['测站','UTC年月','观察项','触发天','有效天','日历天','计入基线'],monthly),
          ('气旋逐次.csv',['区域','UTC年月','气旋编号','最近观测时间UTC','最近距离千米','最高类别代码','气旋名称'],events)]
    details=[(code,kind,last,m,h,n,x,y)for code,obj in pack['backtest'].items()for kind,check in obj.items()for m,h,n,x,y in check['records']]
    base.append(('回测逐月.csv',['站点','要素','留出年','月份','真实触发日','有效天','前九年同月估计%','前九年全年估计%'],details))
    for name,labels,rows in base:
        s=io.StringIO(newline='');w=csv.writer(s);w.writerow(labels);w.writerows(rows)
        write_new(index/name,s.getvalue().encode('utf-8-sig'))
    write_new(index/'摘要.json',raw)
    write_new(index/'核验.json',json.dumps({'batch':batch,'input':refs,'rules':cfg,'check':pack['status'],
        'normal':digest(hkraw),'digest':digest(raw),'counts':dict(counts)},ensure_ascii=False,indent=2).encode())
    if cutoff is None:render_index(archive,out)
    if activate:
        require(not cutoff,'历史回放不得替换当期资料')
        if PUBLIC.exists():require(json.loads(PUBLIC.read_bytes())['readAt']<=read_at,'不能用较旧资料覆盖')
        require(len(stations)==len(cfg['airports'])+len(cfg['coasts'])+len(cfg['buoys']),'测站资料不全，未替换')
        require(all(sum(1 for v in stats[k]['wind'] if v[3]is not None)>=1 for k in cfg['airports']),'机场覆盖率过低，未替换')
        write_new(PUBLIC,raw,sealed=False)
    print(compact(dict(batch=batch,bytes=len(raw),asOf=read_at,counts=counts,stations=len(stations),status=pack['status'],
                       air=sum('taf'in v and 'obs'in v for v in packet['airports'].values()),marine=len(pack['marine']['items']),
                       candidate=activate)))
    return pack
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cutoff',help='按带时区的历史时点回放')
    p.add_argument('--write-packet',action='store_true',help='校验后写入看板受控资料，不启用正式版本')
    args=p.parse_args();build(args.cutoff,args.write_packet)

