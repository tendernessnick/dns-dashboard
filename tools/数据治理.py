"""本机治理入口。除“采集”外不连接外部服务，部门资料、历史版本和登记表互相隔离。"""
from __future__ import annotations
import argparse
from collections import Counter
from contextlib import closing
import datetime as dt
import json
from pathlib import Path
import re
import sqlite3
import os,shutil,subprocess
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from 数据治理.基础 import DB,BATCHES,SCHEME,PACK,STORAGE,read_policy,connect,period,canonical,day,require,now,today,batch_date,sha,atomic,write_csv
from 数据治理.历史 import backfill,snapshot,audit,list_versions,get_blob,catalog
from 数据治理.电商.采集 import plan,take,previous,check_archive,calls
from 数据治理.电商.归集 import load_mcp,legacy,research_inventory
from 数据治理.电商.产出 import process
from 数据治理.电商.跟踪 import track, trace, watch_ids, ingest_details, roster

def show(d):
    print(json.dumps(d,ensure_ascii=False,allow_nan=False,indent=2))
def version(v):
    require(re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[a-z0-9]{12}',v),'构建编号不合规')
    return v
def require_id(pid):
    require(re.fullmatch(r'P[1-9]\d{0,4}',pid),'指标编号应类似 P22')
    return pid

def targets(kind,asof=None):
    if not PACK.exists():return []
    p=json.loads(PACK.read_bytes());items=set()
    for r in p['observations']:
        brands=r['brands'];own=r['peer'].get('own')
        focus=[*brands[:1],*(b for b in brands+r['extras'] if b['label'].lower()in ('ugreen','anker','soundcore')),
               *r['peer']['rows']]
        if own:focus.append(own)
        for b in focus:
            if kind=='watch'and r['site']!='US'and not b.get('products',[{}])[0].get('flow'):continue
            items.add((r['site'],b['products'][0]['asin']))
    # 任何结论均不能凭缺失事实反推。只补查询当前参照所依赖的自有商品。
    if kind=='details' and DB.exists():
        with closing(connect())as c:
            run=c.execute('SELECT run_id FROM market_run WHERE summary_sha=?',(sha(canonical(p).encode()),)).fetchone()
            items.update(watch_ids(c,asof or today()))
            if run:
                items.update(tuple(r)for r in c.execute("""SELECT DISTINCT site,asin FROM selected_products
                  WHERE run_id=? AND lower(brand)='novoo' AND pool='商品检索' AND units>0""",(run[0],)))
    return sorted(items)

def jobs(tag,kind,simulate=False):
    asof=batch_date(tag)
    v=plan(tag,kind,targets('watch',asof) if kind in ('due','watch')else (),simulate=simulate)
    if kind in ('details','due'):
        v+=plan(tag,'details',targets('details',asof),simulate=simulate,due_details=kind=='due')
    return v

def archive(tag,config):
    cutoff=batch_date(tag)
    # 在同一事务中登记可用证据。缺少某份先前原件时停止，保留上一版输出。
    batches=[t for t in previous(cutoff) if batch_date(t)[:7]>=period(cutoff)[0]]
    require(tag in batches,'指定批次没有原始日志')
    out=BATCHES/tag/'核查';out.mkdir(exist_ok=True,parents=True)
    receipt=[]
    with closing(connect())as conn:
        with conn:
            for t in sorted(batches):
                r=check_archive(t,mirror=True,build_index=(t==tag))
                r['imported']=len(load_mcp(conn,t,config,cutoff));receipt.append(r)
            books=legacy(conn,config,cutoff)
            detail_count=ingest_details(conn,config)
    studies=research_inventory(out)
    return dict(batches=receipt,historicalSources=len(books),studies=len(studies),newDetails=detail_count)

def export_xlsx():
    from 看板.品类契约 import load_market
    doc=load_market(ROOT/'看板')
    runtimes=[Path.home()/'.cache/codex-runtimes/codex-primary-runtime/dependencies/node']
    if os.environ.get('DNS_SHEET_NODE_HOME'):runtimes.insert(0,Path(os.environ['DNS_SHEET_NODE_HOME']))
    try:runtimes+=sorted((Path(os.environ.get('PROGRAMFILES','C:/Program Files'))/'WindowsApps').glob('OpenAI.CodexPrimaryRuntime.*/dependencies/node'),reverse=True)
    except OSError:pass
    exe='node.exe'if os.name=='nt'else'node'
    base=next((p for p in runtimes if (p/'bin'/exe).is_file()and (p/'node_modules/@oai/artifact-tool/package.json').is_file()),None)
    require(base,'需要本机工作簿导出组件。请设置 DNS_SHEET_NODE_HOME 指向含 bin 和 node_modules 的 Node 运行环境。')
    job=now().strftime('%Y%m%dT%H%M%S%f')
    wd=ROOT/'._pipeline/qa/五类运营表'/job
    dest=ROOT/'本地交付/outputs'/job
    wd.mkdir(exist_ok=False,parents=True)
    require(wd.resolve()==wd.absolute()and dest.resolve()==dest.absolute(),'导出路径异常')
    relative=wd/'node_modules';node=base/'bin'/exe;modules=base/'node_modules'
    opts={'creationflags':getattr(subprocess,'CREATE_NO_WINDOW',0),'cwd':wd,'check':True,'timeout':180}
    subprocess.run([str(node),'-e',"require('node:fs').symlinkSync(process.argv[1],process.argv[2],'junction')",str(modules),str(relative)],**opts)
    require(relative.resolve()==modules.resolve(),'组件位置与运行库不一致')
    entry=wd/'导出五类运营表.mjs'
    shutil.copyfile(ROOT/'tools/导出五类运营表.mjs',entry)
    # 导出和核验先在工作目录完成，读回实际文件后才出现在交付目录。
    focus=wd/'复核名单.json'
    atomic(focus,canonical(roster(doc)),sealed=True)
    subprocess.run([str(node),str(entry),str(PACK),str(wd/'结果'),str(wd),str(focus)],**opts)
    xlsx=next((wd/'结果').glob('*.xlsx'))
    require((wd/'验收.json').is_file() and xlsx.stat().st_size>5000,'运营表未完成验证')
    atomic(dest/xlsx.name,xlsx.read_bytes(),sealed=True)
    return {'report':(dest/xlsx.name).relative_to(ROOT).as_posix(),'asOf':doc['asOf']}

def backup():
    require(DB.exists(),'请先建立历史库')
    dest=STORAGE/'备份'/now().strftime('%Y%m%dT%H%M%S%f.sqlite3')
    dest.parent.mkdir(parents=True,exist_ok=True)
    with closing(connect())as c,closing(sqlite3.connect(dest))as b:
        c.backup(b,pages=512)
        require(b.execute('pragma integrity_check').fetchone()[0]=='ok','备份完整性错误')
    digest=sha(dest.read_bytes())
    atomic(dest.with_suffix('.sha256'),digest+'  '+dest.name+'\n',sealed=True)
    return {'database':dest.relative_to(ROOT).as_posix(),'sha256':digest}

def run(argv=None):
    ap=argparse.ArgumentParser(description='五类市场、全看板原始读数和多版本回看')
    ap.add_argument('action',choices=['计划','采集','入库','计算','更新资料','复核','核对原件','版本','历史补录','回看','查商品','查来源','备份','导出库','运营表','跟踪','查复核'],nargs='?',default='计划')
    ap.add_argument('--batch',default=today().replace('-',''),help='北京时间 YYYYMMDD 或独立修订批 YYYYMMDD_v2')
    ap.add_argument('--kind',choices=['due','top','nodes','panel','tree','watch','details'],default='due')
    ap.add_argument('--budget',type=int,default=0,help='仅限本次在线采集，积分上限，默认 0')
    ap.add_argument('--id',default='',help='构建编号。不填时回看最近的已归档版本')
    ap.add_argument('--pid',default='P22')
    ap.add_argument('--site',default='US')
    ap.add_argument('--asin');ap.add_argument('--source');ap.add_argument('--date',help='只查询指定观测日')
    ap.add_argument('--limit',type=int,default=10)
    a=ap.parse_args(argv);tag=a.batch
    require(1<=a.limit<=500,'条数须处于 1 至 500')
    p=read_policy()
    if a.action in ('计划','采集'):
        queue=jobs(tag,a.kind,simulate=a.action=='计划')
        reserve=sum(i['reserve'] for i in queue)
        show({'批次':tag,'模拟未来':batch_date(tag)>today(),'窗口':period(batch_date(tag)),'请求':len(queue),'按工具':dict(Counter(v['tool']for v in queue)),
              '积分预留':reserve,'已用本地缓存':not queue,'联网':a.action=='采集' and bool(queue) and a.budget>0})
        if a.action=='采集'and queue:
            # 策略变更必须用新版本，不能购买会被已锁定批次吞没的追加结果。
            require(not (BATCHES/tag/'五类市场'/p['version']/'批次复核.json').exists(),'本期已封版。请使用新采集批次。')
            require(0<a.budget<=10000,'请明确本次可用积分上限，单次不超过 10000')
            require(reserve<=a.budget,'预算不够完整执行。请先按 --kind 选一组，不购买残缺批次。')
            result=take(tag,queue,a.budget);show(result)
            if result.get('remaining')or result.get('unavailable'):return 2
    elif a.action=='核对原件':show(check_archive(tag,mirror=True))
    elif a.action=='入库':show(archive(tag,p))
    elif a.action in ('计算','更新资料'):show(process(tag,publish=a.action=='更新资料'))
    elif a.action=='备份':show(backup())
    elif a.action=='运营表':show(export_xlsx())
    elif a.action=='历史补录':
        r=backfill();show(r)
        if r['errors']:return 2
    else:
        require(DB.is_file(),'尚未初始化本机历史库。先运行 历史补录 和 入库。')
        with closing(connect())as c:
            if a.action=='复核':
                result=audit(c,deep=True)
                if PACK.is_file():
                    from 看板.品类契约 import load_market
                    z=load_market(ROOT/'看板')
                    rec=c.execute('SELECT run_id,summary_sha FROM market_run WHERE summary_sha=?',(sha(canonical(z).encode()),)).fetchone()
                    require(rec and get_blob(c,rec[1])==z,'分析摘要与历史库不一致')
                    result['market']=rec[0]
                show(result)
            elif a.action=='查来源':
                require(a.source and re.fullmatch('[0-9a-f]{12,64}',a.source),'输入至少 12 位来源编号')
                rows=c.execute("SELECT * FROM evidence WHERE source_id LIKE ?",(a.source+'%',)).fetchall()
                require(len(rows)==1,'来源不存在或前缀不唯一')
                path=ROOT.parent/rows[0]['source_path']
                require(path.is_file() and sha(path.read_bytes())==rows[0]['source_sha'],'来源原件缺失或发生修订')
                show(dict(rows[0]))
            elif a.action=='跟踪':
                run=tag+'_'+p['version']
                rec=c.execute('SELECT summary_sha FROM market_run WHERE run_id=?',(run,)).fetchone()
                require(rec,'请使用已经计算的日期批次和规则版本')
                desc=get_blob(c,rec[0])
                show(track(c,run,desc,out=BATCHES/tag/'五类市场'/p['version']))
            elif a.action=='查复核':
                require(a.site in p['sites']and re.fullmatch('[A-Z0-9]{10}',a.asin or ''),'请指定站点和有效 ASIN')
                show(trace(c,a.site,a.asin,a.limit))
            elif a.action=='查商品':
                require(a.site in p['sites']and re.fullmatch('[A-Z0-9]{10}',a.asin or ''),'请指定站点和有效 ASIN')
                rows=c.execute("""SELECT run_id,site,segment,leaf,as_of,period,pool,asin,brand,price,currency,units,state,reason,
                  source_id,line FROM selected_products WHERE site=? AND asin=? ORDER BY period DESC,as_of DESC LIMIT ?""",
                  (a.site,a.asin,a.limit)).fetchall()
                show([dict(r)for r in rows])
            elif a.action=='版本':
                all_versions=list_versions(c);show(all_versions[:a.limit])
            elif a.action=='回看':
                builds=list_versions(c);require(builds,'请先执行 历史补录')
                chosen=version(a.id) if a.id else builds[0]['build_id']
                v=snapshot(c,chosen,require_id(a.pid))
                when=day(a.date)if a.date else ''
                rows=[r for r in v['rows'] if not when or r[0]==when]
                show({'build':chosen,'pid':a.pid,'source':v.get('src'),'columns':v['cols'],'matched':len(rows),'rows':rows[-a.limit:]})
            elif a.action=='导出库':
                # 导出与引擎无关的行式数据，二进制对象解压成带摘要的标准 JSON。
                folder=STORAGE/'迁移导出'/now().strftime('%Y%m%dT%H%M%S%f')
                folder.mkdir(parents=True,exist_ok=False);files={}
                tables=sorted(x[0]for x in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"))
                c.execute('BEGIN')
                for t in tables:
                    require(re.fullmatch('[a-z_]+',t),'未知数据库表')
                    path=folder/(t+'.jsonl');n=0
                    with path.open('x',encoding='utf-8',newline='\n')as fp:
                        for row in c.execute('SELECT * FROM '+t):
                            obj=dict(row)
                            if t=='payload':obj={'sha':obj['sha'],'json':get_blob(c,obj['sha'])}
                            fp.write(canonical(obj)+'\n');n+=1
                    files[path.name]={'rows':n,'sha256':sha(path.read_bytes())}
                atomic(folder/'清单.json',canonical({'format':'dns-rows/v1','files':files}),sealed=True)
                show({'directory':folder.relative_to(ROOT).as_posix(),'tables':len(files)})
    return 0
if __name__=='__main__':
    try:raise SystemExit(run())
    except (ValueError,OSError,sqlite3.Error,RuntimeError,KeyError,subprocess.SubprocessError)as exc:
        msg=str(exc)
        if re.search(r'(?i)https?:|api.?key|token=|bearer ',msg):msg='服务连接或响应异常，请查看本机采集日志。'
        print('未完成 · '+msg[:230],file=sys.stderr);raise SystemExit(2)

