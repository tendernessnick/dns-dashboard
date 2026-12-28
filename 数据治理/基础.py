"""有日期的输入、参数和私有历史库。SQLite/CSV/JSON 共用一种数据定义。"""
from __future__ import annotations
import calendar
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / '看板数据固化'
BATCHES = FIX / '专项批次'
STORAGE = FIX / '历史库'
DB = STORAGE / '看板历史.sqlite3'
PACK = ROOT / '看板/经营分析/资料/五类市场.json'
STUDY = ROOT.parent / '工作资料/202612电商行业研究'
SOURCE = ROOT.parent / '工作资料/sorftime亚马逊'
SCHEME = ROOT / '数据治理/治理方案.md'
ARCHIVE = ROOT.parent / '研报数据整理/数据归档'
CN = dt.timezone(dt.timedelta(hours=8))
def now():
    return dt.datetime.now(CN)
def today():
    return now().date().isoformat()
def day(value):
    return dt.date.fromisoformat(value).isoformat()
def batch_date(tag):
    require(re.fullmatch(r'\d{8}(?:_v[1-9]\d*)?',tag),'批次为 YYYYMMDD 或 YYYYMMDD_v2')
    return dt.datetime.strptime(tag[:8],'%Y%m%d').date().isoformat()
def period(asof,n=12):
    d=dt.date.fromisoformat(asof)
    i=d.year*12+d.month-1
    return ['%04d-%02d'%(v//12,v%12+1) for v in range(i-n,i)]
def span(month):
    y,m=map(int,month.split('-'))
    return (f'{month}-01',f'{month}-{calendar.monthrange(y,m)[1]:02}')
def require(ok,why):
    if not ok:raise ValueError(why)
def sha(b):
    return hashlib.sha256(b).hexdigest()
def canonical(o):
    return json.dumps(o,ensure_ascii=False,separators=(',',':'),sort_keys=True,allow_nan=False)
def atomic(path,data,*,sealed=False):
    path=Path(path)
    path.parent.mkdir(exist_ok=True,parents=True)
    require(path.absolute()==path.resolve(),'目标路径含跳转')
    raw=data if isinstance(data,bytes) else data.encode('utf8')
    if path.is_file():
        if path.read_bytes()==raw:return False
        if sealed:raise ValueError(f'同版本禁止覆盖不同内容。请按规则建立修订批 {path.name}')
    fd,tmp=tempfile.mkstemp(prefix='.pending-',dir=path.parent)
    try:
        with os.fdopen(fd,'wb')as f:
            f.write(raw);f.flush();os.fsync(f.fileno())
        if sealed and path.exists():
            require(path.read_bytes()==raw,'同批次输出内容不同')
        else:os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
    return True

def write_csv(path,cols,rows,*,sealed=False):
    out=io.StringIO(newline='')
    w=csv.writer(out);w.writerow(cols)
    def safe(v):
        if isinstance(v,str) and re.match(r'^[\s\u200b\ufeff]*[=+\-@]',v):return "'"+v
        return v
    for row in rows:w.writerow([safe(v) for v in row])
    return atomic(path,out.getvalue().encode('utf-8-sig'),sealed=sealed)

def read_policy(path=SCHEME):
    def obj(pairs):
        a=dict(pairs);require(len(a)==len(pairs),'治理配置的键重复');return a
    fence=chr(96)*3
    match=re.findall(fence+r'json\s*\n(.*?)\n'+fence,Path(path).read_text('utf-8-sig'),flags=re.S)
    require(len(match)==1,'治理方案应当只有一段可执行 JSON')
    p=json.loads(match[0],object_pairs_hook=obj)
    require(re.fullmatch(r'\d+\.\d+\.\d+',p['version']),'规则版本格式错误')
    require(p['platform']=='Amazon' and p['months']==12,'本主题限定 Amazon 和最近十二个完整月')
    require(p.get('breakdown','assigned_leaf')=='assigned_leaf','细类须按唯一归属计算')
    require(set(p['sites'])==set(p['nodes']) and 'US' in p['sites'],'站点与目录范围不一致')
    leaves=[s for g in p['groups'].values()for s in g['leaves']]
    require(len(set(leaves))==len(leaves) and set(leaves)==set(p['labels']),'细类重复或缺少名称')
    require(set(p['groups'])=={'audio','cable','hub','bank','charger'},'只允许五个核心品类')
    for site,sub in p['nodes'].items():
        require(site in ('US','GB','DE','FR','IT','ES','JP','CA','AU','IN','BR','MX','AE','SA') and
                re.fullmatch('[A-Z]{3}',p['sites'][site][1]),'站点或币种不合法')
        require(sub and set(sub)<=set(leaves) and len(set(sub.values()))==len(sub) and all(
            re.fullmatch('[1-9][0-9]{3,16}',i)for i in sub.values()),'节点缺失、重复或不合规 '+site)
        require(all(set(g['leaves']).intersection(sub)for g in p['groups'].values()),'站点缺少整类 '+site)
    for g in p['groups'].values():
        for k in ('bands','jpyBands'):
            a=g[k];require(a and sorted(set(a))==a and all(type(v)in(int,float) and v>0 and math.isfinite(v)for v in a),'价带应为正数且递增')
    require(set(p['peers']['weights'])=={'volume','range','price','mix','route'} and
        sum(p['peers']['weights'].values())==100 and all(x>0 for x in p['peers']['weights'].values()),'同档参照权重应为正且合计为 100')
    require(1<=p['peers']['count']<=8 and p['peers']['minRecords']>=2,'参照品牌候选数量不合规')
    require(all(0<v<=1 for k,v in p['quality'].items() if 'Coverage' in k) and
            all(type(v)is int and v>0 for k,v in p['quality'].items() if 'Coverage' not in k),'覆盖率或样本门槛不合法')
    require(not set(p['forceKeep'])&set(p['skipAsin']),'同一商品同时要求纳入和排除')
    for name in ('forceKeep','skipAsin'):
        for k,v in p[name].items():
            require(re.fullmatch(r'[A-Z]{2}/[a-z_]+/[A-Z0-9]{10}',k) and v.strip(),'人工更正要填写 站点/细类/ASIN 和证据')
    return p

def raw_folder(tag,other=False):
    batch_date(tag)
    return (ARCHIVE/('按数据来源归档/Sorftime信息收集' if other else '按项目归档')/('DNS看板海外配件_'+tag)/'json')
def connect(path=DB):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    con=sqlite3.connect(path,timeout=40)
    con.execute('PRAGMA foreign_keys=ON')
    con.execute('PRAGMA busy_timeout=40000')
    con.execute('PRAGMA journal_mode=WAL')
    con.execute('PRAGMA synchronous=FULL')
    con.row_factory=sqlite3.Row
    for f in sorted((ROOT/'数据治理/表结构').glob('*.sql')):
        con.executescript(f.read_text('utf-8-sig'))
    return con

def unique_rows(path):
    with path.open(encoding='utf-8-sig',newline='')as f:yield from csv.DictReader(f)

