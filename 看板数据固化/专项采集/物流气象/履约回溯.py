"""只在本机导入脱敏的运输节点事件。未提供履约记录时不产出延误率。"""
from __future__ import annotations
import argparse, csv, datetime as dt, hashlib, json, re, sqlite3, sys
from collections import defaultdict
from contextlib import closing
from decimal import Decimal
from pathlib import Path
from 汇总 import DB,GOV,db_open,moment
from 采集 import config,UTC,current,iso,require,write_new,compact,digest

FIELDS=['事件代号','记录时刻','方式','测站','计划时刻','实际时刻','已核原因','直接增费','币种','依据代号']
CAUSES={'未核实','气象','承运人','清关','仓库','客户','设备','无延误','其他'}
DATA=GOV/'本地库'
def timestamp(s):
    require(re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)',s),'时间需含 UTC 偏移')
    return moment(s).astimezone(UTC).isoformat(timespec='seconds')
def parse_event(r,cfg,cutoff):
    code=r['事件代号'];mode=r['方式'];station=r['测站'];cause=r['已核原因']
    require(re.fullmatch(r'WX-[A-Z0-9]{8,32}',code),'只接收脱敏代号 WX- 加 8 至 32 位字母数字')
    ports=set(cfg['coasts'])|set(cfg['buoys'])
    require((mode=='海运'and station in ports)or(mode=='空运'and station in cfg['airports']),'运输方式与测站不对应')
    planned=timestamp(r['计划时刻']);actual=timestamp(r['实际时刻'])if r['实际时刻']else None
    as_of=timestamp(r['记录时刻']);require(moment(as_of)<=cutoff,'记录时刻在未来')
    require(not actual or actual<=as_of,'实际时刻晚于核对时间')
    require(cause in CAUSES,'原因不在核准字典')
    note=r['依据代号'];require(not note or re.fullmatch('[A-Z0-9_-]{4,42}',note),'只接收依据代号')
    require(cause=='未核实'or actual and note,'已核原因需要实际记录及依据代号')
    require(cause!='无延误'or actual<=planned,'晚于计划时刻不能登记无延误')
    cur=r['币种'];cost=r['直接增费'];minor=None
    if cost:
        require(cur in {'USD','CNY','EUR','HKD','GBP','JPY'}and re.fullmatch(r'[0-9]{1,10}(?:\.[0-9]{1,2})?',cost),'币种或费用格式错误')
        require(cur!='JPY'or Decimal(cost)==int(Decimal(cost)),'本表日元按整数登记')
        require(note,'费用需对应凭证代号')
        minor=int(Decimal(cost)*(1 if cur=='JPY'else 100))
    else:require(not cur,'空金额没有币种')
    return (code,as_of,mode,station,planned,actual,cause,minor,cur or None,note or None)
def import_events(db,file,cutoff):
    source=Path(file)
    require(source.resolve().is_relative_to(DATA.resolve())and source.suffix=='.csv','请将脱敏交接表放到本地库，避免写到公开位置')
    cfg=config();added=0;repeat=0
    with source.open(encoding='utf-8-sig',newline='')as f,db:
        reader=csv.DictReader(f)
        require(reader.fieldnames==FIELDS,'列必须与空白模板一致，不接收额外列')
        for n,r in enumerate(reader,2):
            require(None not in r and None not in r.values(),f'第 {n} 行字段不完整')
            try:v=parse_event(r,cfg,cutoff)
            except ValueError as e:raise ValueError(f'第 {n} 行需复核，{e}')from None
            h=digest(compact(v).encode())
            previous=db.execute('SELECT digest FROM shipment_version WHERE event_id=? AND as_of=?',v[:2]).fetchone()
            if previous:
                require(previous[0]==h,'相同事件与记录时间已有不同内容。修订请使用新记录时间')
                repeat+=1;continue
            db.execute('INSERT INTO shipment_version VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(*v,h,iso(cutoff)));added+=1
    return {'inserted':added,'repeated':repeat}
def summary(db,as_of):
    cutoff=as_of.astimezone(UTC).isoformat(timespec='seconds')
    rows=db.execute("""SELECT * FROM shipment_version e WHERE e.as_of=(
       SELECT max(x.as_of) FROM shipment_version x WHERE x.event_id=e.event_id AND x.as_of<=?)""",(cutoff,)).fetchall()
    groups={}
    for r in rows:
        key=(r['mode'],r['station'],r['planned_utc'][:7])
        g=groups.setdefault(key,dict(mode=r['mode'],station=r['station'],month=r['planned_utc'][:7],
            events=0,closed=0,late=0,weatherConfirmedLate=0,weatherDayAvailable=0,costByCurrency={},costRecords=0))
        g['events']+=1
        day=r['planned_utc'][:10]
        match=db.execute("""SELECT d.day_utc FROM day_value d JOIN raw_document a ON
            a.digest=d.digest AND a.station=d.station WHERE d.station=? AND d.day_utc=?
            AND datetime(a.first_received)<=datetime(?) ORDER BY datetime(a.first_received) DESC LIMIT 1""",
            (r['station'],day,cutoff)).fetchone()
        if match:g['weatherDayAvailable']+=1
        if not r['actual_utc']:continue
        g['closed']+=1
        if r['actual_utc']>r['planned_utc']:
            g['late']+=1
            if r['cause']=='气象':
                g['weatherConfirmedLate']+=1
                if r['extra_minor']is not None:
                    g['costRecords']+=1;curr=r['currency'];totals=g['costByCurrency']
                    totals[curr]=totals.get(curr,0)+r['extra_minor']
    for x in groups.values():
        x['costByCurrency']={k:str(Decimal(v)/(1 if k=='JPY'else 100))for k,v in x['costByCurrency'].items()}
        x['lateSharePct']=round(100*x['late']/x['closed'],1)if x['closed']>=30 and x['closed']==x['events']else None
    return {'asOf':cutoff,'eventCount':len(rows),'actuals':list(groups.values()),
            'note':'仅对本机提供的事件统计。资料未全或已完成数少于 30 时不报延误率。只合计以气象为已核原因且有费用依据的延误事件，不同币种分开计。是否有同日天气只用于核查资料，不替代原因码。'}
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--import-csv',type=Path);p.add_argument('--cutoff')
    p.add_argument('--blank',action='store_true')
    a=p.parse_args();time=current()
    if a.blank:write_new(DATA/'履约导入模板.csv',(','.join(FIELDS)+'\r\n').encode('utf-8-sig'))
    with closing(db_open())as db:
        if a.import_csv:print(import_events(db,a.import_csv,time))
        t=moment(a.cutoff)if a.cutoff else time;require(t<=time,'回溯截至时间不能晚于现在')
        result=summary(db,t);print('履约节点',result['eventCount'],'个，分组',len(result['actuals']),'个')
        if result['eventCount']:
            write_new(DATA/'履约核查'/('核查_'+digest(compact(result).encode())[:12]+'.json'),
                      json.dumps(result,ensure_ascii=False,indent=2).encode())

