"""将已发布的全看板资料落入可重建历史库。历史库是查询副本，永不参与发布指针切换。"""
from __future__ import annotations
from contextlib import closing
import datetime as dt
from html.parser import HTMLParser
from html import unescape
from collections import Counter
import json
from pathlib import Path
import re
import sqlite3
import zlib
import _release_transaction as release
from .基础 import DB,ROOT,STORAGE,atomic,canonical,connect,now,require,sha,unique_rows,write_csv

TAG=re.compile(r'[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}')
PAGE={'index':'战略','marketing':'市场','product':'产品','design':'设计','hr':'人力'}
def put_blob(con,value):
    raw=canonical(value).encode('utf-8')
    key=sha(raw)
    if not con.execute('SELECT 1 FROM payload WHERE sha=?',(key,)).fetchone():
        con.execute('INSERT INTO payload VALUES(?,?,?,?)',(key,'zlib-json-utf8',len(raw),zlib.compress(raw,4)))
    return key
def get_blob(con,key):
    row=con.execute('SELECT content,bytes FROM payload WHERE sha=?',(key,)).fetchone()
    require(row,'归档对象不存在')
    raw=zlib.decompress(row[0]);require(sha(raw)==key and len(raw)==row[1],'归档对象校验失败')
    return json.loads(raw)

def valid_date(x):
    try:return dt.date.fromisoformat(str(x)).isoformat() if re.fullmatch(r'\d{4}-\d{2}-\d{2}',str(x))else None
    except ValueError:return None

def read_pages(path):
    # 仅匹配源模板生成的模块容器，剔除 JS 字符串，以原页面为准。旧编号由本项目映射表解释。
    html=path.read_text('utf-8-sig')
    for m in re.finditer(r'<script\b[^>]*type="application/json"[^>]*id="([^"]+)"[^>]*>(.*?)</script>',html,re.S):
        yield ('packet',m[1],json.loads(m[2]))
    strip=re.sub(r'<(?:script|style)\b[^>]*>.*?</(?:script|style)>','',html,flags=re.S)
    for tag in re.findall(r'<(?:div|article|section)\s[^>]*\bdata-mid="[^"]+"[^>]*>',strip):
        attr={k:unescape(v)for k,v in re.findall(r'\b(data-[\w-]+)="([^"]*)"',tag)}
        if attr.get('data-mid'):yield ('card',attr['data-mid'],attr)

def persist(con,folder):
    folder=Path(folder);tag=folder.name;require(TAG.fullmatch(tag),'历史构建编号格式异常')
    b=(folder/'manifest.json').read_bytes();digest=sha(b);m=json.loads(b)
    require(m['build_id']==tag and m['gate_level']in('pass','degraded'),'正式版本编号或状态不符')
    prior=con.execute('SELECT manifest_sha FROM board_release WHERE build_id=?',(tag,)).fetchone()
    if prior:
        require(prior[0]==digest,'同编号发布清单发生变化')
        return False
    # 老版和新版均按发布时自己的清单逐字节核查，不套用新版布局规则。
    for name,expected in m['files_sha256'].items():
        p=folder/name
        require(p.resolve()==p.absolute() and p.is_relative_to(folder) and p.is_file() and
                sha(p.read_bytes())==expected,'历史文件校验不符 '+tag+' / '+name)
    snap,data=release.parse_data_snapshot(folder)
    require(snap and snap['build_id']==tag and snap['as_of']==m['as_of'],'历史数据与清单不符')
    mappings={r['旧模块ID']:r['模块编号'] for r in unique_rows(ROOT/'看板数据固化/模块编号映射.csv') if r['旧模块ID']}
    with con:
        con.execute('INSERT INTO board_release VALUES(?,?,?,?,?,?,?,?,?)',
                    (tag,m['generated_at'],m['as_of'],m.get('data_as_of'),m['gate_level'],digest,canonical(m),'发布产物/releases/'+tag,now().isoformat()))
        def record(part,key,obj):
            h=put_blob(con,obj)
            con.execute('INSERT INTO report_asset VALUES(?,?,?,?)',(tag,part,key,h));return h
        for code,obj in data.items():
            h=record('DDATA',code,obj)
            if not re.fullmatch(r'P\d+',code):continue
            info=data.get('_meta',{}).get(code,{})
            rows=obj.get('rows',[])
            con.execute('INSERT INTO metric_series VALUES(?,?,?,?,?,?,?)',
                (tag,code,h,info.get('k')or code,info.get('keyType','原版未注明'),obj.get('src')or'',canonical(obj['cols'])))
            if not con.execute('SELECT 1 FROM metric_row WHERE series_sha=? LIMIT 1',(h,)).fetchone():
                con.executemany('INSERT INTO metric_row VALUES(?,?,?,?,?)',((h,i,str(row[0]),valid_date(row[0]),canonical(row[1:]))for i,row in enumerate(rows)))
        js=(folder/'data.js').read_text('utf-8-sig')
        for key in ['DDATA._news','TOPS','CAL','REVIEWS']:
            match=re.search(r'(?m)^(?:var\s+|const\s+|let\s+)?'+re.escape(key)+r'\s*=\s*',js)
            if match:
                obj=json.JSONDecoder().raw_decode(js,match.end())[0]
                record('附件',key,obj)
        for page in PAGE:
            path=folder/(page+'.html')
            if path.name not in m['files_sha256']:continue
            for kind,key,info in read_pages(path):
                if kind=='packet':
                    for part,value in info.items():record(page+'/'+key,part,value)
                else:
                    number=info.get('data-module-number') or mappings.get(key) or key
                    con.execute('INSERT INTO module_view VALUES(?,?,?,?,?,?,?)',(tag,page,number,key,
                               info.get('data-source-pids')or'',info.get('data-card-kind')or'',m['files_sha256'][path.name]))
        total=con.execute('SELECT COUNT(*) FROM metric_series WHERE build_id=?',(tag,)).fetchone()[0]
        require(total==m['counts']['loaded_csv_series_count'],'历史序列数量不一致 '+tag)
    return True

def event(con,result):
    tag=result.get('active_build_id');kind=result.get('activation')
    if not (tag and result.get('exit_code')in (0,1) and kind in ('activated','rolled_back','rollback') and result.get('generated_at')):return
    if con.execute('SELECT 1 FROM board_release WHERE build_id=?',(tag,)).fetchone():
        con.execute('INSERT OR IGNORE INTO board_event VALUES(?,?,?,?,?)',
          (result['build_id'],tag,result['generated_at'],result.get('command',kind),canonical({k:result.get(k)for k in
           ('build_id','active_build_id','previous_build_id','activation','gate_level','generated_at')})))

def backfill(path=DB,root=ROOT):
    with closing(connect(path)) as con:
        added=[];bad=[]
        for f in sorted((root/'发布产物/releases').glob('*/manifest.json')):
            try:
                if persist(con,f.parent):added.append(f.parent.name)
            except (ValueError,KeyError,OSError,TypeError)as e:bad.append([f.parent.name,str(e)[:190]])
        with con:
            for f in sorted((root/'._pipeline/runs').glob('*/result.json')):
                event(con,json.loads(f.read_bytes()))
        status={'new':len(added),'total':con.execute('SELECT COUNT(*) FROM board_release').fetchone()[0],
                'errors':bad,'events':con.execute('SELECT count(*) FROM board_event').fetchone()[0]}
        if not bad:catalog(con,root)
        return status
def _backup_sqlite(source, dest_dir, keep):
    if not source.is_file():
        return None
    dest_dir.mkdir(parents=True, exist_ok=True)
    stamp = now().strftime('%Y%m%dT%H%M%S%f')
    dest = dest_dir / f'{stamp}.sqlite3'
    with closing(sqlite3.connect(f'file:{source}?mode=ro', uri=True)) as src, closing(sqlite3.connect(dest)) as dst:
        src.backup(dst, pages=512)
        require(dst.execute('PRAGMA integrity_check').fetchone()[0] == 'ok', '自动备份完整性错误 ' + source.name)
    digest = sha(dest.read_bytes())
    atomic(dest.with_suffix('.sha256'), digest + '  ' + dest.name + '\n', sealed=True)
    existing = sorted((p for p in dest_dir.glob('*.sqlite3') if p.is_file()), key=lambda p: p.name, reverse=True)
    for old in existing[max(1, int(keep)):]:
        old.unlink(missing_ok=True)
        old.with_suffix('.sha256').unlink(missing_ok=True)
    return {'database': str(dest.name), 'sha256': digest}


def auto_backup(root=ROOT, *, keep=5, weather_keep=3):
    """发布启用后自动备份历史库与气象库并裁剪过期副本。"""
    root = Path(root)
    results = {}
    main_db = root / '看板数据固化' / '历史库' / '看板历史.sqlite3'
    if main_db.is_file():
        results['board_history'] = _backup_sqlite(main_db, main_db.parent / '备份', keep)
    wx_db = root / '数据治理' / '气象' / '本地库' / '物流气象.sqlite3'
    if wx_db.is_file():
        wx_backup_dir = wx_db.parent / '备份'
        wx_sha = sha(wx_db.read_bytes())
        newest = sorted(wx_backup_dir.glob('*.sha256'), key=lambda p: p.name, reverse=True) if wx_backup_dir.is_dir() else []
        prev_sha = newest[0].read_text('utf-8').split()[0] if newest and newest[0].read_text('utf-8').strip() else ''
        if wx_sha != prev_sha:
            results['weather'] = _backup_sqlite(wx_db, wx_backup_dir, weather_keep)
        else:
            results['weather'] = {'skipped': 'unchanged', 'sha256': wx_sha}
    return results


def active_receipt(root,result):
    """激活成功之后追加。失败留痕供历史补录，不能回滚已经成功的发布。"""
    root=Path(root)
    if root.resolve()!=ROOT or not (root/'数据治理/治理方案.md').is_file():return
    tag=result.get('active_build_id')
    if not (result.get('exit_code')in(0,1) and result.get('activation') in ('activated','rolled_back','rollback') and tag):return
    with closing(connect())as con:
        persist(con,root/'发布产物/releases'/tag)
        with con:event(con,result)
        catalog(con,root)
    try:
        auto_backup(root)
    except Exception as backup_err:
        import sys
        print('本地自动备份失败，可用 tools/数据治理.py 备份 补做。' + type(backup_err).__name__, file=sys.stderr)
        try:
            atomic(root / '._pipeline' / 'runs' / result['build_id'] / 'backup_pending.json',
                   canonical({'build_id': tag, 'error': type(backup_err).__name__}), sealed=True)
        except OSError:
            pass
def list_versions(con):
    return [dict(r)for r in con.execute("""SELECT b.build_id,b.as_of,b.made_at,b.gate,b.data_as_of,
     (SELECT count(*)FROM metric_series WHERE build_id=b.build_id) series,
     (SELECT count(DISTINCT module_id)FROM module_view WHERE build_id=b.build_id) modules,
     (SELECT min(event_time)FROM board_event WHERE built=b.build_id) receipt
     FROM board_release b ORDER BY b.made_at DESC""")]
def snapshot(con,tag,pid):
    row=con.execute('SELECT series_sha FROM metric_series WHERE build_id=? AND pid=?',(tag,pid)).fetchone()
    if not row:raise ValueError('指定版本没有该指标 '+pid)
    return get_blob(con,row[0])
def catalog(con,root):
    dest=root/'本地交付/历史回看.html'
    # 仅输出本地版本链接与指标端点，禁止把路径、凭据或数据库嵌入静态站点。
    versions=list_versions(con)
    if not versions:return
    metrics={};labels={}
    for row in con.execute("""SELECT s.build_id,s.pid,s.label,s.key_type,s.source,s.columns_json,r.raw_key,r.value_json,
        (SELECT count(*) FROM metric_row t WHERE t.series_sha=s.series_sha AND t.raw_key=r.raw_key) AS same_key
        FROM metric_series s JOIN metric_row r ON s.series_sha=r.series_sha
        AND r.pos=(SELECT max(pos) FROM metric_row tmp WHERE tmp.series_sha=s.series_sha)"""):
        v=metrics.setdefault(row['build_id'],{})
        labels[row['pid']]=row['label']
        v[row['pid']]=[row['raw_key'],json.loads(row['value_json']),json.loads(row['columns_json']),row['source'],row['key_type'],row['same_key']]
    series={};shared={}
    for row in con.execute("SELECT build_id,pid,series_sha FROM metric_series ORDER BY build_id,pid"):
        h=row['series_sha'];code=h[:18]
        if code not in shared:
            seq=get_blob(con,h)
            shared[code]=[r for r in seq['rows']if valid_date(r[0])]
        series.setdefault(row['build_id'],{})[row['pid']]=code
    # 目录用维护表的现行名称检索。出现记录、部门、数据依赖与观测均来自各版本，旧模块不补当前数据。
    cards={};modules={};topics={};market={}
    for rec in unique_rows(root/'看板数据固化/模块编号映射.csv'):
        cards[rec['模块编号']]=' · '.join(x for x in (rec.get('所属公司'),rec['模块名称']) if x)
    for rec in unique_rows(root/'看板数据固化/词条注册表.csv'):
        if rec['P号'] in labels:
            labels[rec['P号']]=rec['词条'] or labels[rec['P号']]
    for tag,page,mid,old,dep,kind in con.execute('SELECT build_id,page,module_id,legacy,sources,card_kind FROM module_view ORDER BY build_id,module_id,page'):
        cell=modules.setdefault(tag,{}).setdefault(mid,[[],[],kind])
        cell[0].append(page)
        cell[1]=list(dict.fromkeys(cell[1]+dep.split()))
        cards.setdefault(mid,old)
    visible=set(k for group in modules.values()for k in group)
    cards={k:v for k,v in cards.items()if k in visible}
    for v in versions:
        tag=v['build_id']
        # 旧页面没有模块锚点时只提供部门入口，避免声称已定位到具体卡片。
        original=root/'发布产物/releases'/tag/'index.html'
        v['anchors']=original.is_file() and b'#module-(M' in original.read_bytes()
    for tag,digest in con.execute("SELECT build_id,sha FROM report_asset WHERE part='DDATA' AND source_key='_fiveMarkets'"):
        topics[tag]=digest
        if digest in market:continue
        src=get_blob(con,digest)
        from 看板.品类契约 import validate_market
        validate_market(src)
        groups={}
        for z in src['observations']:
            key=z['site']+'/'+z['group']
            groups[key]={'n':z['n'],'units':z['units'],'priceN':z['priceN'],'prices':z['prices'],'ok':z['priceOk'],
             'main':z['main'],'bands':[[a['lo'],a['hi'],a['n'],a['units'],a['share']]for a in z['bands']],
             'leads':[[a['label'],a['n'],a['units'],a['products'][0]['asin']]for a in z['brands']],
             'origin':z['peer']['pool'],'basis':z['peer']['basis'],'day':z['peer']['asOf'],
             'peers':[[a['label'],a['n'],a['units'],a['products'][0]['asin']]for a in z['peer']['rows']]}
        # 快照只显示当时随版确认的二次读数，不叠加日后才获取的单品资料。
        from .电商.跟踪 import roster, gap
        for pick in roster(src):
            item=pick['item'];detail=pick['detail']or{}
            delta=gap(item['units'],detail.get('units'))
            cell=groups[pick['site']+'/'+pick['segment']]
            cell.setdefault('watch',[]).append([pick['brand'],pick['asin'],pick['pool'],pick['day'],item['units'],
                detail.get('date'),detail.get('units'),delta,item['evidence'],detail.get('ref')])
        market[digest]={'asOf':src['asOf'],'revision':src['revision'],'sites':src['sites'],'names':src['groups'],'groups':groups}
    packet=canonical({'versions':versions,'metrics':metrics,'labels':labels,'series':series,'rows':shared,
        'modules':modules,'cards':cards,'topics':topics,'market':market}).replace('<',r'\u003c').replace('>',r'\u003e').replace('&',r'\u0026')
    template=(ROOT/'数据治理/历史回看模板.html').read_text('utf8')
    require(template.count('<!--RECORDS-->')==1,'历史回看模板异常')
    atomic(dest,template.replace('<!--RECORDS-->',packet))
def audit(con,deep=False):
    bad=con.execute('PRAGMA foreign_key_check').fetchall()
    require(not bad and con.execute('PRAGMA integrity_check').fetchone()[0]=='ok','历史库完整性错误')
    if deep:
        for (key,)in con.execute('SELECT sha FROM payload'):get_blob(con,key)
    tables=['board_release','module_view','metric_series','metric_row','board_event','payload','evidence',
            'node_metric','asin_metric','product_observation','market_run','selection','market_summary','watch_item','detail_observation']
    return {k:con.execute('SELECT count(*) FROM '+k).fetchone()[0]for k in tables}

