"""读取本机原始证据，按实际日期保留各次观察和源字段。无网络依赖。"""
from __future__ import annotations
from collections import Counter,defaultdict
from xml.etree import ElementTree as ET
from zipfile import ZipFile
import datetime as dt
import json
from pathlib import Path
import re
import unicodedata
from ..基础 import ROOT,SOURCE,STUDY,period,batch_date,raw_folder,sha,canonical,require,atomic,day,span
from .采集 import calls,previous

def clean(s):
    return ' '.join(''.join(t for t in unicodedata.normalize('NFKC',str(s or '')) if unicodedata.category(t)not in('Cf','Cc')).split())
def record_key(kind,file,digest,args):
    return sha(canonical([kind,file,digest,args]).encode('utf-8'))
def currency(desc,expected):
    codes=set(re.findall(r'\b(?:USD|GBP|EUR|JPY|CAD|AUD)\b',desc or ''))
    return expected if codes=={expected} else '待核'
def number(v):
    if v in ('',None)or type(v)is bool:return None
    try:
        x=float(v);return int(x)if x.is_integer()else x if abs(x)<1e16 else None
    except (TypeError,ValueError,OverflowError):return None

def add_source(con,kind,path,digest,fetched,args,n):
    rel=path.resolve().relative_to(ROOT.parent).as_posix()
    uid=record_key(kind,rel,digest,args)
    con.execute('INSERT OR IGNORE INTO evidence VALUES(?,?,?,?,?,?,?)',(uid,kind,fetched,rel,digest,canonical(args),n))
    return uid

def product(r,source,line,site,n,asof,when,pool,ccy,local=None):
    subs=r.get('sub_category') or []
    matches=[str(x[0]) for x in subs if isinstance(x,list)and len(x)>=2 and str(x[1])==n]
    title=clean(r.get('title'));sub=clean(r.get('sub_title'))
    title=title+(' '+sub if sub and sub not in title else '')
    return (source,line,site,n,asof,when,pool,clean(r.get('asin')).upper(),
            clean(r.get('parent_asin')).upper(),clean(r.get('brand')),title,
            number(r.get('price')),ccy,number(r.get('monthly_sales_volume')),number(r.get('monthly_sales_amount')),
            clean(r.get('buybox_seller')),clean(r.get('delivery_type')),number(r.get('has_brand_store')if not isinstance(r.get('has_brand_store'),bool)
            else int(r['has_brand_store'])),number(r.get('seller_count')),clean(r.get('online_date'))[:10],
            clean(local if local else matches[0] if matches else ''))
INSERT_PRODUCT='INSERT OR IGNORE INTO product_observation VALUES('+','.join(['?']*21)+')'
def series(data,months):
    require(type(data)is list and len(data)%2==0,'趋势不是成对返回')
    seen=set()
    for d,v in zip(data[::2],data[1::2]):
        key=str(d)
        require(re.fullmatch(r'20\d{2}(?:0[1-9]|1[0-2])',key)and key not in seen,'月份缺失或重复')
        seen.add(key);month=key[:4]+'-'+key[-2:]
        if month in months:yield month,number(v)

def load_mcp(con,tag,config,asof):
    """同一来源的历史行仅追加。更新分析日期不能改掉原始采集日或最初的发布口径。"""
    months=period(asof);details=[]
    included={(s,n)for s,sub in config['nodes'].items()for n in sub.values()}
    raw=raw_folder(tag)
    log=calls(tag);entries=[r for r in log if r['status']=='ok']
    for info in entries:
        method=info['tool'];arg=info['args'];s=arg['amz_site'];n=str(arg.get('node_id',''))
        if s not in config['sites']:continue
        if method not in {'category_products','category_tree','category_trend','category_report','category_products_extended_report',
                          'product_search','product_trend','product_search_from_history','product_detail','category_name_search'}:continue
        if method not in ('product_trend','product_search_from_history','product_detail','category_tree','category_name_search')and (s,n) not in included:continue
        if method=='product_search'and ('brand'in arg or 'keyword'in arg or not n):continue
        if method=='product_search_from_history'and (arg.get('brand','').casefold()!='novoo' or arg.get('search_time')not in months):continue
        if arg.get('query_date')and arg['query_date'][:7]not in months:continue
        path=raw/info['file'];require(path.parent==raw and path.is_file()and path.absolute()==path.resolve(),'原始文件缺失或路径无效')
        digest=info['sha256'];b=path.read_bytes();require(sha(b)==digest,'原件校验失败 '+path.name)
        evt=json.loads(b);require(evt['args']==arg and evt['tool']==method and evt['file']==path.name and evt['time']==info['time'],'证据定位不一致')
        date=day(evt['time'][:10]);require(date==batch_date(tag)and date<=asof,'批次与取得日不符')
        r=evt['response'];a=r['data'];doc=r.get('doc',{});code=config['sites'][s][1]
        uid=add_source(con,method,path,digest,evt['time'],arg,len(a)if type(a)is list else 1)
        if method in ('category_products','product_search','product_search_from_history'):
            require(type(a)is list,'商品响应结构改变')
            if method=='category_products':
                when=arg.get('query_date',date);pool='榜单快照' if 'query_date'not in arg else '月内上榜'
                if pool=='月内上榜':
                    when=when[:7];require(span(when)==(arg.get('query_start'),arg['query_date']),'历史查询不是完整自然月')
            else:
                when=arg.get('search_time',date);pool='商品检索' if method=='product_search' else '品牌月表'
            ccy=currency(doc.get('data.price')or doc.get('price'),code)
            if 'page'in arg:require(r.get('page')==arg['page'],'原件页码异常')
            con.executemany(INSERT_PRODUCT,(product(row,uid,i,s,n or 'brand',date,when,pool,ccy)for i,row in enumerate(a,1)))
        elif method=='category_trend'and arg.get('trend_index',0)==0:
            con.executemany('INSERT OR IGNORE INTO node_metric VALUES(?,?,?,?,?,?,?)',
                            ((uid,s,n,m,'Top100月趋势',v,'件')for m,v in series(a,months)))
        elif method in ('category_report','category_products_extended_report'):
            if method=='category_report':
                require(a.get('node_id')==n,'榜单对应节点错误')
                vals=[('报告前百件数','top100_monthly_sales_volume','件'),('报告前三品牌份额','top3_brand_sales_volume_share','%')]
            else:vals=[('扩展池件数','monthly_sales_volume','件'),('扩展池刊登数','product_count','款')]
            for k,x,u in vals:
                con.execute('INSERT OR IGNORE INTO node_metric VALUES(?,?,?,?,?,?,?)',
                            (uid,s,n,arg.get('query_date',date)[:7] if arg.get('query_date') else date,k,number(a.get(x)),u))
        elif method=='product_trend'and arg.get('period')=='Monthly'and arg.get('type')=='SalesVolume':
            require(a['asin']==arg['asin'],'单品趋势 ASIN 不符')
            con.executemany('INSERT OR IGNORE INTO asin_metric VALUES(?,?,?,?,?,?,?)',
                            ((uid,s,a['asin'],m,'ASIN趋势',v,'件')for m,v in series(a['data'],months)))
        details.append(uid)
    return details

def sheet_names(p):
    with ZipFile(p)as z:
        return [n.get('name')for n in ET.fromstring(z.read('xl/workbook.xml')).iter()if n.tag.endswith('}sheet')]
def sheet_rows(p,n):
    """只读用户已有的明细和缓存数据，不回写。汇总表与整列位置变动无关。"""
    with ZipFile(p)as z:
        shared=[''.join(e.itertext())for e in ET.fromstring(z.read('xl/sharedStrings.xml'))] if 'xl/sharedStrings.xml'in z.namelist() else []
        for _,row in ET.iterparse(z.open('xl/worksheets/sheet%d.xml'%n)):
            if not row.tag.endswith('}row'):continue
            out={}
            for c in row:
                a=c.get('r','')
                if not a:continue
                v=c.findtext('{*}v')if c.get('t')!='inlineStr'else ''.join(c.itertext())
                if c.get('t')=='s'and v is not None:v=shared[int(v)]
                out[re.sub('[0-9]+','',a)]=v
            yield int(row.get('r')),out
            row.clear()
def legacy(con,config,asof):
    sources=[];months=period(asof);nodes=set(config['nodes']['US'].values())
    library=json.loads((ROOT/'看板/经营分析/资料/竞品销售.json').read_bytes())
    directory=SOURCE/'AAA细分产品数据收集'
    for book in library['books']:
        if not (months[0]<=book['date'][:7]<=asof[:7]):continue
        files=list(directory.glob('*/'+book['file']))
        if not files:continue
        require(len(files)==1,'旧资料存在同名副本');p=files[0];digest=sha(p.read_bytes())
        require(digest==book['sha256'],'旧表有新修订，请登记新来源，勿覆盖已核批次 '+p.name)
        location={'sheet':book['sheet'],'dateEvidence':'原始检索时间','market':'US'}
        uid=add_source(con,'历史清洗表',p,digest,book['date'],location,book['rows']);sources.append(uid)
        if con.execute('SELECT 1 FROM product_observation WHERE source_id=? LIMIT 1',(uid,)).fetchone():continue
        it=sheet_rows(p,sheet_names(p).index(book['sheet'])+1);_,names=next(it)
        require({'asin','parent_asin','title','brand','price','monthly_sales_volume','出现节点'}<=set(names.values()),'旧表表头异常')
        count=0;items=[]
        for line,cells in it:
            data={names.get(k):v for k,v in cells.items()};count+=1
            for label in clean(data.get('出现节点')).split('、'):
                node=book['nodes'][label.strip()]
                if node not in nodes:continue
                items.append(product(data,uid,line,'US',node,book['date'],book['date'],'历史清洗表','USD',label))
        require(count==book['rows'],'旧表条数变化')
        con.executemany(INSERT_PRODUCT,items)
    macro=SOURCE/'AAA亚马逊宏观数据收集/四品类宏观数据.xlsx'
    if macro.is_file():
        sheet='02_类目月销趋势'
        it=sheet_rows(macro,sheet_names(macro).index(sheet)+1);_,cols=next(it)
        rows=[(r['C'],m,number(r.get(k)))for _,r in it if r.get('C')in nodes for k,m in cols.items() if m in months]
        # 取自工作簿自身“口径说明”，不使用文件修改日期代替采集日。
        note=next(v['B']for _,v in sheet_rows(macro,sheet_names(macro).index('09_口径说明')+1)if v.get('A')=='采集日期')
        observed=day(re.match(r'\d{4}-\d{2}-\d{2}',note)[0])
        uid=add_source(con,'四品类历史宏观表',macro,sha(macro.read_bytes()),observed,
                       {'sheet':sheet,'site':'US','time':'来源表无逐行时戳'},len(rows));sources.append(uid)
        con.execute("UPDATE evidence SET fetched=? WHERE source_id=? AND fetched LIKE '核查于%'",(observed,uid))
        con.executemany('INSERT OR IGNORE INTO node_metric VALUES(?,?,?,?,?,?,?)',
                        ((uid,'US',n,m,'旧宏观表',v,'件')for n,m,v in rows))
    return sources

def research_inventory(out):
    """按页面定位研究来源，图表和转述仅用于核对研究问题，不把文案当作成交证据。"""
    docs=[]
    for p in sorted(STUDY.glob('跨境电商业务分析与战略洞察*.pptx')):
        if '副本'in p.stem or p.name.startswith('~'):continue
        with ZipFile(p)as z:
            hits=[]
            for f in z.namelist():
                m=re.fullmatch(r'ppt/slides/slide(\d+).xml',f)
                if not m:continue
                s=''.join(e.text or ''for e in ET.fromstring(z.read(f)).iter('{http://schemas.openxmlformats.org/drawingml/2006/main}t'))
                if re.search(r'sorftime|softime',s,re.I):hits.append(int(m[1]))
            docs.append({'file':p.name,'sha256':sha(p.read_bytes()),'slides':sorted(hits),'class':'研究转述，不作观测'})
    atomic(out/'历史研究定位.json',json.dumps(docs,ensure_ascii=False,indent=2))
    return docs

