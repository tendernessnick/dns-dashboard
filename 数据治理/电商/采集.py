"""Sorftime 官方 MCP 只读采样。按预算逐条取数，不扫描全站商品，不创建系统计划任务。"""
from __future__ import annotations
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from ..基础 import (ROOT,BATCHES,period,batch_date,read_policy,today,raw_folder,sha,
                   atomic,canonical,require)

def calls(tag):
    log=BATCHES/tag/'Sorftime/查询记录.jsonl'
    if not log.is_file():return []
    return [json.loads(s)for s in log.read_text('utf-8-sig').splitlines() if s.strip()]

def check_archive(tag, *,mirror=False,build_index=False):
    folder=raw_folder(tag);other=raw_folder(tag,True)
    log=calls(tag);ok={k['file']:k for k in log if k['status']=='ok'}
    require(ok,'没有可用的查询记录 '+tag)
    def row(f):
        require(Path(f).name==f and re.fullmatch(r'[一-龥A-Za-z0-9._-]+\.json',f),'归档文件名格式异常')
        b=(folder/f).read_bytes();info=ok[f]
        require(sha(b)==info['sha256'],'原件与日志不符 '+f)
        if mirror:require((other/f).read_bytes()==b,'两份原始归档不同 '+f)
        doc=json.loads(b)
        require(all(doc[k]==info[k] for k in ('tool','args','time','file')) and doc['source']=='https://mcp.sorftime.com/','来源信息改变 '+f)
        require(doc['time'][:10]==batch_date(tag),'查询日期与批号不同 '+f)
        return '| [原件](json/'+f+') | '+doc['time']+' | '+doc['tool']+' | '+canonical(doc['args']).replace('|','／')+' | '+info['sha256']+' |'
    content=[row(f)for f in sorted(ok)]
    orphans=[p.name for p in folder.glob('*.json')if p.name not in ok]
    require(not orphans,'存在未登记文件 '+str(orphans[:4]))
    if build_index:
        text=['# Amazon 五类市场 · '+tag,'','Sorftime 官方 MCP　https://mcp.sorftime.com/　采集时间为北京时间。每一行链接同目录的不可变响应。','',
              '| 证据 | 取得时间 | 调用 | 选择条件 | SHA-256 |','| --- | --- | --- | --- | --- |',*content,'']
        for f in (folder,other):atomic(f.parent/'索引.md','\n'.join(text))
    return {'batch':tag,'ok':len(ok),'unavailable':sum(k['status']!='ok'for k in log),'mirrorsChecked':mirror}

def previous(day, *,include_day=True):
    return sorted((f.name for f in BATCHES.iterdir()if f.is_dir() and re.fullmatch(r'\d{8}(?:_v[1-9]\d*)?',f.name)
                   and (batch_date(f.name)<=day if include_day else batch_date(f.name)<day)
                   and (f/'Sorftime/查询记录.jsonl').is_file()),
                  key=lambda k:(k[:8],int(k.partition('_v')[2] or 1)),reverse=True)

def C(tool,site,args,cost):
    return {'tool':tool,'args':{'amz_site':site,**args},'reserve':cost}

def plan(tag,kind='due',watch=(),policy=None,*,simulate=False,due_details=False):
    p=policy or read_policy();d=batch_date(tag)
    require(simulate or d<=today(),'不得为未来日期采集')
    prior={};trends={}
    for b in previous(d):
        for item in calls(b):
            if item['status']=='ok':
                prior.setdefault((item['tool'],canonical(item['args'])),batch_date(b))
                a=item['args']
                if item['tool']=='product_trend' and a.get('period')=='Monthly'and a.get('type')=='SalesVolume':
                    trends.setdefault((a['amz_site'],a['asin']),[]).append((a.get('query_start',''),a.get('query_end','')))
    requested=[]
    def include(record):
        t=record['tool'];date=prior.get((t,canonical(record['args'])))
        if date==d:return
        elapsed=(dt.date.fromisoformat(d)-dt.date.fromisoformat(date)).days if date else None
        if t=='product_detail' and due_details and date and elapsed<p['cadence']['category_products']:return
        if kind=='due' and date and elapsed<p['cadence'][t]:
            if t not in ('category_trend','category_report') or period(d)[-1]==period(date)[-1]:return
        requested.append(record)
    if kind in ('panel','due'):
        from ..基础 import span
        # 历史榜单由区间内曾上榜的商品构成，可超过 100 条。完成月一经取得不重复购买。
        for m in reversed(period(d)):
            start,end=span(m)
            if (dt.date.fromisoformat(d)-dt.date.fromisoformat(end)).days<2:continue
            for site,leaves in p['historyPanel'].items():
                for sub in leaves:
                    job=C('category_products',site,{'node_id':p['nodes'][site][sub],'query_start':start,'query_date':end},50)
                    if (job['tool'],canonical(job['args'])) not in prior:requested.append(job)
    if kind in ('tree','due'):
        for n in p['usParents']:include(C('category_tree','US',{'node_id':n},5))
    for s,leaves in p['nodes'].items():
        for _,n in leaves.items():
            if kind in ('top','due'):include(C('category_products',s,{'node_id':n},10))
            if kind in ('nodes','due'):
                include(C('category_trend',s,{'node_id':n,'trend_index':0},25))
                include(C('category_report',s,{'node_id':n},50))
    if kind=='due':
        # 周榜只有同日完整的全矩阵才能封版。个别节点提前到期时，其余节点也列入预算。
        def is_top(row):
            return row['tool']=='category_products' and 'query_date' not in row['args']
        if any(is_top(r) for r in requested):
            requested=[r for r in requested if not is_top(r)]
            for s,subs in p['nodes'].items():
                for n in subs.values():
                    item=C('category_products',s,{'node_id':n},10)
                    if prior.get((item['tool'],canonical(item['args'])))!=d:requested.append(item)
    if kind=='details':
        for s,a in sorted(set(watch)):
            require(s in p['sites'] and re.fullmatch('[A-Z0-9]{10}',a),'商品代码非法')
            include(C('product_detail',s,{'asin':a},1))
    if kind in ('watch','due'):
        months=period(d)
        from ..基础 import span
        for s,a in sorted(set(watch)):
            require(s in p['sites'] and re.fullmatch('[A-Z0-9]{10}',a),'跟踪对象格式错误')
            if any(lo and lo<=span(months[0])[0]and hi>=span(months[-1])[1] for lo,hi in trends.get((s,a),[])):continue
            include(C('product_trend',s,dict(asin=a,type='SalesVolume',period='Monthly',
                    query_start=span(months[0])[0],query_end=span(months[-1])[1]),5))
    return requested

def take(tag,jobs,budget):
    require(batch_date(tag)==today(),'采集日期必须等于北京时间的今天')
    require(type(budget)is int and budget>0,'在线采集须指定正整数积分上限')
    if not jobs:return {'requests':0,'reason':'本批已具备对应证据'}
    os.environ['DNS_BATCH']=tag
    sys.path.insert(0,str(ROOT/'看板数据固化/专项采集'))
    from 渠道采样 import Channel,BATCH
    require(BATCH==tag,'同一进程不能切换采集批次')
    ch=Channel(budget);errors=0;used=reserve=0
    require(ch.start>budget,'余额低于预留额度')
    for i,j in enumerate(jobs):
        if i and (i%5==0 or jobs[i-1]['tool']!=j['tool'] or i==1 or used+reserve+j['reserve']>budget):
            ch.check();used=max(0,ch.start-ch.credit);reserve=0
        if used+reserve+j['reserve']>budget or ch.credit-reserve-j['reserve']<100:break
        require(j['tool'] in {'category_tree','category_report','category_products','category_trend','product_trend','product_search','product_detail'},'非白名单操作')
        out=ch.fetch(j['tool'],**j['args'])
        reserve+=j['reserve']
        errors=0 if out else errors+1
        if errors>=4:break
    ch.check()
    if ch.good or calls(tag):check_archive(tag,mirror=True,build_index=True)
    return {'requested':len(jobs),'requests':ch.count,'ok':ch.good,'unavailable':ch.err,'accountDelta':ch.start-ch.credit,
            'remaining':len(jobs)-ch.count}

