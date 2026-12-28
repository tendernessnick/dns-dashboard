"""按批号核对原件、WMO 报头、月表和数据库载荷。默认核对受控摘要，不连网、不切换看板。"""
from __future__ import annotations
import argparse
from collections import defaultdict
from contextlib import closing
import csv,io,json,re,sqlite3,zlib
from pathlib import Path
from 采集 import PUBLIC,ROOT,BATCH,current,iso,receipts,compact,digest,read,require
from 汇总 import DB,aggregate,hindcast,db_open,parse_bulletin,moment

def public_id():
    body=PUBLIC.read_bytes()
    return json.loads(body)['readAt'][:10].replace('-','')+'-'+digest(body)[:15]

def verify(batch,db,*,public=False):
    require(re.fullmatch(r'20\d{6}-[0-9a-f]{15}',batch),'气象批号格式错误')
    base=BATCH/batch[:8]/'物流气象/复核'/batch
    raw=(base/'摘要.json').read_bytes()
    result=json.loads(raw)
    meta=json.loads((base/'核验.json').read_bytes())
    h=digest(raw)
    require(meta['batch']==batch and batch[9:]==h[:15] and meta['digest']==h,'摘要哈希或批号不符')
    if public:require(raw==PUBLIC.read_bytes(),'受控摘要与复核版本不同')
    run=db.execute('SELECT * FROM wx_run WHERE batch=?',(batch,)).fetchone()
    require(run and run['result_sha']==h and zlib.decompress(run['payload'])==raw,'批次存证不符')
    require(json.loads(run['source_refs'])==meta['input'] and json.loads(run['policy_json'])==meta['rules'],'规则或输入版本不一致')
    require(meta['counts']==result['historic']['counts'] and meta['check']==result['status'],'统计清单不一致')
    issue=moment(result['readAt'])
    archive={(r['kind'],r['code'],r['year'],r['sha256'],r['received']):(f,r)
             for f,r in receipts(issue) if r['status']=='ok'}
    documents={}
    for key,sha,at in meta['input']:
        ptr=(*key,sha,at)
        require(ptr in archive,'对应时点未找到正式回执')
        f,row=archive[ptr];source=read(f,row)
        a=db.execute('SELECT url FROM raw_document WHERE source=? AND station=? AND year=? AND digest=?',(*key,sha)).fetchone()
        require(a and a[0]==row['url'],'本机库原件索引与回执不一致')
        if key[0]=='marine':documents[tuple(key)]=(source,row)
    overrides=[]
    for row in result['marine']['items']:
        if row.get('retained'):continue
        code=row['code']
        data,info=documents['marine',code,0]
        expected=parse_bulletin(code,data,moment(info['received']))
        require(row['digest']==expected['digest'],'公报原件摘要不一致')
        if row['issued']!=expected['issued'] or row['expires']!=expected['expires']:
            overrides.append(code+' 报头时区已更正')
    src=(base/'月度核查.csv').read_text('utf-8-sig')
    vals=list(csv.reader(io.StringIO(src)))
    monthly=[(*line[:3],*map(int,line[3:])) for line in vals[1:]]
    dbrows=list(map(tuple,db.execute('SELECT station,ym,measure,hits,observed,possible,eligible FROM monthly_rate WHERE batch=?',(batch,))))
    require(sorted(monthly)==sorted(dbrows),'月表与数据库不一致')
    lo,hi=result['historic']['first'],result['historic']['last'];t=result['thresholds']
    require(aggregate(monthly,t,lo,hi)==result['climate'],'月度摘要复算不符')
    if 'backtest'in result:
        calc=hindcast(monthly,t,lo,hi)
        require(calc==result['backtest'],'回测摘要复算不符')
        fields=list(csv.reader(io.StringIO((base/'回测逐月.csv').read_text('utf-8-sig'))))
        expected=sorted([[k,metric,*map(str,(hi,*row))] for k,feats in calc.items()for metric,val in feats.items()for row in val['records']])
        require(expected==sorted(fields[1:]),'回测明细与统计不符')
    else:overrides.append('开发草稿未纳入回测')
    observed=defaultdict(set)
    for line in list(csv.reader(io.StringIO((base/'气旋逐次.csv').read_text('utf-8-sig'))))[1:]:
        k,ym,sid=line[:3];observed[k,int(ym[-2:])].add((ym,sid))
    for k,items in result['tracks'].items():
        for m,a in enumerate(items,1):
            seen=observed[k,m]
            require(a['events']==len(seen) and a['years']==sorted({int(v[0][:4])for v in seen}),'气旋月份或系统数不一致')
    require(sum(map(len,observed.values()))==result['status']['trackVisits'],'气旋统计总数不符')
    state='superseded' if overrides else 'checked'
    return dict(batch=batch,sha256=h,asOf=result['readAt'],state=state,raw_inputs=len(meta['input']),
                monthly=len(monthly),notes=overrides)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    choice=p.add_mutually_exclusive_group()
    choice.add_argument('--batch',help='指定复核批号')
    choice.add_argument('--all',action='store_true',help='逐份核对历次摘要，列出已更正的旧草稿')
    p.add_argument('--record',action='store_true',help='追加本机核对回执')
    a=p.parse_args();require(DB.is_file(),'找不到气象历史库，请先离线运行汇总')
    production=public_id()
    db=db_open()if a.record else sqlite3.connect(DB.resolve().as_uri()+'?mode=ro',uri=True)
    db.row_factory=sqlite3.Row
    with closing(db),db:
        require(db.execute('PRAGMA integrity_check').fetchone()[0]=='ok' and not db.execute('PRAGMA foreign_key_check').fetchall(),'SQLite 完整性核对失败')
        batches=[x[0] for x in db.execute('SELECT batch FROM wx_run ORDER BY built_at,batch')]if a.all else [a.batch or production]
        if a.all:require(production in batches,'库中缺少受控摘要版本')
        ok=True
        for batch in batches:
            try:r=verify(batch,db,public=batch==production)
            except (ValueError,KeyError,OSError,TypeError,IndexError,sqlite3.Error,zlib.error)as e:
                r=dict(batch=batch,state='mismatch',notes=[str(e)[:160]])
            if a.record:
                db.execute('INSERT OR IGNORE INTO batch_review VALUES(?,?,?,?)',(batch,iso(current()),r['state'],compact(r['notes'])))
            r['currentPacket']=batch==production
            if r['state']=='mismatch' or r['state']=='superseded' and (not a.all or r['currentPacket']):ok=False
            print(compact(r))
    return 0 if ok else 1

if __name__=='__main__':raise SystemExit(main())
