"""私有账本、对账记录、分析导出和看板摘要共享一次经验证计算。"""
from __future__ import annotations
from collections import Counter,defaultdict
from contextlib import closing
import json,re,sys
from pathlib import Path
from ..基础 import (ROOT,PACK,DB,BATCHES,connect,atomic,write_csv,canonical,read_policy,batch_date,
                    require,sha,period,now,raw_folder)
from ..历史 import put_blob,get_blob
from .采集 import check_archive,previous,calls
from .归集 import load_mcp,legacy,research_inventory
from .分析 import build_market
from .跟踪 import track
from 看板.品类契约 import validate_market

def save_run(con,run,packet,facts,sources,policy):
    raw=canonical(packet);digest=sha(raw.encode())
    receipt=sha(canonical(sorted(sources)).encode())
    prior=con.execute('SELECT rule_sha,source_manifest,summary_sha FROM market_run WHERE run_id=?',(run,)).fetchone()
    if prior:
        require(tuple(prior)==(packet['ruleSha'],receipt,digest),'旧版统计已锁定。新证据请用新批次，口径修订请调整治理版本。')
        return False
    put_blob(con,packet)
    con.execute('INSERT INTO market_run VALUES(?,?,?,?,?,?,?,?)',(run,packet['asOf'],packet['revision'],packet['ruleSha'],
                 canonical(policy),receipt,digest,now().isoformat()))
    con.executemany('INSERT INTO coverage VALUES(?,?)',((run,v)for v in sorted(sources)))
    con.executemany('INSERT INTO selection VALUES(?,?,?,?,?,?,?,?,?)',(
        (run,r['source_id'],r['line'],r['node'],r['group'],r['leaf'],r['state'],r['reason'],r.get('nodeProof')or r.get('wirelessSource')or'')
        for rows in facts.values()for r in rows))
    for z in packet['observations']:
        s=z['site'];g=z['group']
        for t in z['nodes']:
            con.execute('INSERT INTO taxonomy_history VALUES(?,?,?,?,?,?,?,?,?)',(run,s,t['id'],g,t['leaf'],packet['labels'][t['leaf']],t['local'],
                canonical(t['parents']),'目录树与对应节点商品' if t['parents'] else '本地站点节点与对应商品'))
        def insert(kind,date,key,obj):
            con.execute('INSERT INTO market_summary VALUES(?,?,?,?,?,?,?)',(run,s,g,kind,date,str(key),canonical(obj)))
        insert('profile',packet['asOf'],g,{k:v for k,v in z.items()if k not in {'history','brands','peer','bands','nodes','extras'}})
        for b in z['bands']:insert('band',packet['asOf'],b['lo'],b)
        for node in z['nodes']:
            if 'distribution'in node:insert('leaf',packet['asOf'],node['id'],node['distribution'])
        for b in z['brands']:insert('brand',packet['asOf'],b['label'],b)
        for b in z['peer']['rows']:insert('peer',z['peer']['asOf'],b['label'],b)
        if z['history']:
            for m in z['history']['rows']:insert('panel',m[0],g,m)
    return True

def reconciliation(con,folder,run,packet):
    """同节点、同月、同接口才做数值核对。榜单与 ASIN 趋势只记录样本差异。"""
    months=packet['months']
    rows=con.execute("""SELECT m.site,m.node,m.period,m.measure,m.raw_value,e.fetched,substr(m.source_id,1,12)
     FROM node_metric m JOIN evidence e USING(source_id)
     WHERE m.measure IN ('旧宏观表','Top100月趋势') AND m.site='US' AND m.period BETWEEN ? AND ?
     AND substr(e.fetched,1,10)<=? ORDER BY e.fetched""",(months[0],months[-1],packet['asOf'])).fetchall()
    obs=defaultdict(list);old={}
    for s,n,m,k,v,d,u in rows:
        if k=='旧宏观表':old[n,m]=(v,d,u)
        else:obs[n,m].append((v,d,u))
    pairs=[]
    for (n,m),(v,d,u)in sorted(old.items()):
        if not obs[n,m]:continue
        x=obs[n,m];a=x[0];b=x[-1]
        note='当月尚未结束，旧值留档'if m>=d[:7]else('一致'if b[0]==v else '来源修订，需复核')
        verified='仅一版'if len(x)==1 else '两次查询一致'if a[0]==b[0]else '两次查询不同'
        pairs.append([n,m,d,v,a[1][:10],a[0],b[1][:10],b[0],note,verified,u,a[2],b[2]])
    write_csv(folder/'宏观旧表复核.csv',['节点','所属月','旧表取得日','旧表件数','首次归档日','首次件数','复核日','复核件数','使用边界','复查结论','旧表凭据','首次凭据','复核凭据'],pairs)
    # 独立单品接口可与月内上榜的同 ASIN 对照，不能把不同读数相加或平均。
    dual=[tuple(r)for r in con.execute("""SELECT p.site,p.segment,p.node,p.asin,p.brand,p.period,p.units,a.raw_value,
        CASE WHEN a.raw_value<=0 OR a.raw_value IS NULL THEN '趋势无正值' WHEN p.units=a.raw_value THEN '同值' ELSE '两入口不同' END,
        substr(p.source_id,1,12),substr(a.source_id,1,12)
        FROM selected_products p JOIN asin_metric a ON p.site=a.site AND p.asin=a.asin AND p.period=a.period
        JOIN coverage c ON c.source_id=a.source_id AND p.run_id=c.run_id WHERE p.pool='月内上榜' AND p.state='纳入' AND p.run_id=?
        ORDER BY p.site,p.segment,p.asin,p.period""",(run,))]
    write_csv(folder/'单品月度两入口复核.csv',['站点','品类','节点','ASIN','品牌','月份','月内上榜预估件数','单品趋势原值','结果','榜单凭据','趋势凭据'],dual)
    return {'legacyPairs':len(pairs),'legacyDiffer':sum(v[3]!=v[7]for v in pairs),'legacyPartial':sum('未结束'in v[8]for v in pairs),
        'recheckedEqual':sum(v[9]=='两次查询一致'and v[3]!=v[7]for v in pairs),'asinCheck':dict(Counter(x[8]for x in dual))}

def exports(z,out):
    sites=z['sites'];groups=z['groups']
    def scale(row):return [row['site'],sites[row['site']][0],groups[row['group']],sites[row['site']][1]]
    cols=['站点','市场','品类','价格原币'];macro=[];bands=[];leaders=[];refs=[];monthly=[];nodes=[];proof=[];watch=[]
    for a in z['observations']:
        k=scale(a);p=a['peer'];h=a['history']
        macro.append([*k,z['asOf'],a['raw'],a['n'],a['units'],a['priceN'],a['pricedUnits'],*(a['prices'] or [None]*5),
           a['cr3'],a['named'],h.get('change') if h else None,'可用'if a['priceOk']else '只作样本参考'])
        for r in a['bands']:
            bands.append([*k,r['lo'],r['hi'],r['n'],r['mix'],r['units'],r['share'],*(r['range']or [None]*5),r['topShare'],
                        r['topAsin'],'可读' if r['qualified']and a['priceOk']else '勿据此判主力'])
        for r in a['nodes']:
            nodes.append([*k,r['id'],z['labels'][r['leaf']],r['local'],' / '.join(r['parents']),r['raw'],r['n'],r['ref'],r['date'],*r['curve']])
        if h:
            for m,v,n,total in h['rows']:monthly.append([*k,m,total,n,v])
        for origin,batch,rows in [('畅销榜',z['asOf'],a['brands']),('检索补充',p['refDate'],a['extras']),
                                 ('同档候选 · '+p['pool'],p['asOf'],p['rows']),('自有参照',p['asOf'],[p['own']]if p.get('own')else[])]:
            for b in rows:
                if 'score'in b:refs.append([*k,batch,p['pool'],{'same':'同类自有','transfer':'跨类规模','thin':'自有仅一款','market':'市场参照'}[p['basis']],
                  b['label'],b['score'],b['weight'],b['n'],b['units'],b['price'],b['third'],b['merchantN'],*[b['components'].get(q)for q in ['volume','range','price','mix','route']]])
                leaders.append([*k,batch,origin,b['label'],b.get('rank'),b['n'],b['units'],b.get('share'),b['price'],b['priceN'],b['third'],
                  b['merchantN'],b['focus'],b.get('change'),*(b.get('trend')or [None]*12)])
                for t in b['products']:
                    c=t.get('check')or{}
                    proof.append([*k,origin,batch,b['label'],z['labels'][t['leaf']],t['asin'],t['title'],t['units'],t['price'],t['channel'],' / '.join(t['tags']),t['listed'],t['evidence'],t['row'],
                       c.get('date'),c.get('units'),c.get('price'),c.get('store'),c.get('fba'),c.get('ref')])
                    if t.get('flow'):watch.append([*k,origin,b['label'],t['asin'],*t['flow']])
    write_csv(out/'01_市场概览.csv',cols+['观察日','原始行','可用款','预估月销件','有价款','有价样本销量','最低价','价格P25','价格中位','价格P75','最高价','前三品牌占比%','识别品牌数','月内上榜近三月较前三月%','状态'],macro)
    write_csv(out/'02_价格带.csv',cols+['下界含','上界不含','款数','款数占比%','预估月销件','销量占比%','单款最低','单款P25','单款中位','单款P75','单款最高','最大单款贡献%','代表ASIN','使用建议'],bands)
    write_csv(out/'03_品牌与月度.csv',cols+['采集日','口径','品牌','榜单样本排名','款数','预估月销件','榜单样本占比%','中位价','有价款','第三方占已知卖家款%','已知卖家款','头款贡献%','月内上榜近三月较前三月%',*z['months']],leaders)
    write_csv(out/'04_同档参照.csv',cols+['采集日','来源','基准','品牌','相近分','可用权重','款数','预估月销件','中位价','第三方占已知卖家款%','已知卖家款','量相近','款数相近','价格相近','细类相近','卖家方式相近'],refs)
    write_csv(out/'05_代表商品.csv',cols+['口径','原采集日','品牌','细类','ASIN','原题节选','原样本预估月销件','价格','销售方','标题线索','上架日','来源ID前12位','来源行','详情复核日','详情近月销量','详情价','详情销售方','详情FBA','详情凭据'],proof)
    write_csv(out/'06_美国月内上榜.csv',cols+['完整月','区间出现行','可用款','预估月销量件'],monthly)
    write_csv(out/'07_节点趋势.csv',cols+['节点','细类','站点原称','上级节点','当期出现行','归入该节点的款数','当期凭据','趋势取得日',*z['months']],nodes)
    write_csv(out/'08_重点单品趋势.csv',cols+['选中范围','品牌','ASIN',*z['months']],watch)
    result=dict(market=len(macro),priceBands=len(bands),peers=len(refs),products=len(proof),nodes=len(nodes),monthly=len(monthly),watch=len(watch))
    leaves=[];segments=[];picks=[]
    for r in z['observations']:
        for node in r['nodes']:
            if 'distribution'not in node:continue
            d=node['distribution'];k=[*scale(r),z['labels'][node['leaf']],node['id']]
            leaves.append([*k,node['raw'],d['n'],d['units'],d['priceN'],d['pricedUnits'],*(d['prices'] or [None]*5),
                '可核对' if d['priceOk'] else '覆盖不足',node['ref']])
            for b in d['bands']:
                segments.append([*k,b['lo'],b['hi'],b['n'],b['units'],b['share'],*(b['range'] or [None]*5),b['topAsin'],
                    '可比较' if d['priceOk']and b['qualified']else '仅供核对'])
            for a in d['picks']:
                picks.append([*k,a['label'],a['n'],a['units'],a['asin'],a['topUnits'],a['price'],a['evidence'],a['row']])
    if leaves:
        prefix=cols+['细类','节点']
        write_csv(out/'12_细类量价.csv',prefix+['原始行','纳入款','预估月销件','有价款','有价销量件','最低','P25','价格中位','P75','最高','适用性','凭据'],leaves,sealed=True)
        write_csv(out/'13_细类价带.csv',prefix+['下界含','上界不含','款数','销量件','占有价销量%','单款最低','P25','单款中位','P75','单款最高','代表ASIN','适用性'],segments,sealed=True)
        write_csv(out/'14_细类代表款.csv',prefix+['品牌','品牌款数','品牌预估件','代表ASIN','单款预估件','价格','来源编号','原件行'],picks,sealed=True)
        result.update(leafRows=len(leaves),leafBands=len(segments),leafProducts=len(picks))
    return result

def process(tag,*,publish=False,db=DB,policy_path=None):
    d=batch_date(tag);p=read_policy(policy_path)if policy_path else read_policy()
    run=tag+'_'+p['version'];out=BATCHES/tag/'五类市场'/p['version']
    out.mkdir(exist_ok=True,parents=True)
    with closing(connect(db))as c:
        z,facts,sources=build_market(c,tag,p)
        validate_market(z)
        with c:changed=save_run(c,run,z,facts,sources,p)
        rev=get_blob(c,c.execute('SELECT summary_sha FROM market_run WHERE run_id=?',(run,)).fetchone()[0])
        require(rev==z,'归档回读不一致')
        summary=exports(z,out)
        summary.update(reconciliation(c,out,run,z))
        counts={pool:dict(Counter(r['state']for k,v in facts.items() if k[0]==pool for r in v))for pool in sorted({k[0]for k in facts})}
        summary.update({'run':run,'materials':len(sources),'outcomes':counts,'summary_sha':sha(canonical(z).encode()),
                        'lowCoverage':[[x['site'],x['group']]for x in z['observations']if not x['priceOk']]})
        write_csv(out/'09_入选与隔离明细.csv',['站点','日期或月份','来源','品类','细类','节点','ASIN','父体','品牌','判定','调整说明','原始月量','原始价格','价币','源ID','原件行'],
            ([r['site'],r['period'],r['pool'],z['groups'][r['group']],z['labels'][r['leaf']],r['node'],r['asin'],r['parent'],r['brand'],r['state'],
             r['reason'],r['units'],r['price'],r['currency'],r['source_id'],r['line']]for rows in facts.values()for r in rows))
        write_csv(out/'10_来源定位.csv',['源ID','工具','取得时间','自公司工作区根目录的相对路径','源文件SHA256','查询参数','源条目数'],
             c.execute('SELECT e.* FROM evidence e JOIN coverage c USING(source_id) WHERE c.run_id=? ORDER BY 1',(run,)))
        atomic(out/'批次复核.json',json.dumps(summary,indent=2,ensure_ascii=False),sealed=True)
        atomic(out/'指标快照.json',canonical(z),sealed=True)
        watch=track(c,run,z,out=out)
        if publish:
            require(Path(db).resolve()==DB.resolve(),'测试库不可写入看板')
            if PACK.exists():require(json.loads(PACK.read_bytes())['asOf']<=d,'旧批只能回看，不得覆盖看板')
            atomic(PACK,canonical(z))
        return {**summary,'重点款':watch['summary'],'inserted':changed,'publishedSource':publish}

