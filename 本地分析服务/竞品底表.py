"""只从交付候选读数。各节点、日期、币种分别记录，无跨类市场合计。"""
from collections import defaultdict
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode
import csv
import hashlib
import html
import json
import os
import re

NAMES = ['分站点竞品品牌量价', '分站点竞品商品明细', '美国同款两次观察', '细类覆盖与缺口']
NOTES = [
    '按采集日、站点、细类和品牌单列。销售额只累计有可用金额的款，查看金额覆盖后再比较。自有品牌单独标注。',
    '含品牌、ASIN、父体、第三方月销量、月销售额、页面价与来源行。11 月补充类目和 12 月商品检索分别注明。',
    '美国站相同节点、ASIN、父体和品牌的两次估量与页面价，不能当作自然月环比。缺额不参与金额差值。',
    '各站点细类的原始行数、父体排除、可归属商品和可用金额。不同类目可能包含同款，请勿跨行求市场规模。',
]


def read_packet(folder):
    src = (Path(folder)/'dashboard/data.js').read_bytes()
    d = json.JSONDecoder().raw_decode(src.decode('utf8').split('const DDATA=', 1)[1])[0]
    manifest = json.loads((Path(folder)/'dashboard/manifest.json').read_bytes())
    if manifest['build_id']!=d['_snapshot']['build_id'] or hashlib.sha256(src).hexdigest()!=manifest['files_sha256']['data.js']:
        raise ValueError('竞品资料与交付清单不符')
    return d['_rivals']


def money(x):
    return f'{Decimal(x)/100:.2f}' if x is not None else ''


def safe(v):
    if v is None:
        return ''
    if isinstance(v,str) and re.search(r'^[\s\x00-\x1f]*[=＋＝@+＠\-－]',v) and not re.fullmatch(r'-?\d+(?:\.\d+)?',v):
        return "'"+v
    return v


def groups(z):
    groups=defaultdict(list)
    for r in z['rows']:
        groups[' '.join(r[2].split()).casefold()].append(r)
    return sorted(groups.items(),key=lambda item:-sum(r[4] for r in item[1]))


def tables(folder):
    db=read_packet(folder)
    prefix=['采集日','批次','站点','细类','节点','金额口径']
    brand=[prefix+['品牌','角色','可核商品数','月销量件','有金额款数','已知月销售额','前次同款数','走量款ASIN','该款月销量','已知销额最高ASIN','该款月销售额']]
    items=[prefix+['品牌','角色','商品ASIN','父ASIN','第三方月销量件','第三方月销售额','页面价','金额状态','上架日','来源表或查询工具','页号或清洗表行号','商品标题']]
    history=[['站点','细类','节点','品牌','角色','ASIN','父ASIN','前次日期','本次日期','前次月销量','本次月销量','两次销量差','前次月销售额USD','本次月销售额USD',
              '两次销额差USD','前次页面价USD','本次页面价USD','前次清洗表','前次行号','本次页码']]
    coverage=[prefix+['原始行','唯一ASIN','父体与待核组','同父多款或冲突组','无正销量组','无明确品牌','可归品牌款数','其中有金额款数','无正金额','负码','金额存疑','版本冲突','竞品品牌数','同款匹配数']]
    for z in sorted(db['nodes'],key=lambda z:(bool(z.get('archived')),z['site'],z['group'],z['id'])):
        old=z.get('archived')
        ident=[z['date'],'Sorftime 历史清洗表' if old else 'Sorftime 商品检索',z['site'],z['label'],z['id'],'USD' if z['site']=='US' else '原值，币种待核']
        a=z['audit']
        coverage.append(ident+[a.get(i,0) for i in ['raw','asin','parents','held','missing','unattributed','shown','withAmount','缺额','负码','金额存疑','版本冲突','rivalBrands','matched']])
        for key,rows in groups(z):
            role='自有参照' if key in {'novoo','wie'} else '竞品'
            amounts=[r for r in rows if r[5]]
            best=max(amounts,key=lambda r:r[5]) if amounts else None
            brand.append(ident+[rows[0][2],role,len(rows),sum(r[4] for r in rows),len(amounts),
                        money(sum(r[5] for r in amounts) if amounts else None),sum(bool(r[9]) for r in rows),
                        rows[0][0],rows[0][4],best[0] if best else '',money(best[5]) if best else ''])
            for r in rows:
                items.append(ident+[r[2],role,r[0],r[1],r[4],money(r[5]),money(r[6]),r[10] or '可核正值',r[7],z['book'] if old else 'product_search',r[8],r[3]])
                if r[9]:
                    v,c,p,line=r[9]
                    history.append([z['site'],z['label'],z['id'],r[2],role,r[0],r[1],z['previous'],z['date'],v,r[4],r[4]-v,money(c),money(r[5]),
                                    money(r[5]-c) if c and r[5] else '',money(p),money(r[6]),z['book'],line,r[8]])
    return [brand,items,history,coverage]


def render(folder, number):
    loc=Path(folder)/'核对底表'
    info,panels={},[]
    for i,(name,rows,note) in enumerate(zip(NAMES,tables(folder),NOTES),number+1):
        path=loc/f'{i:02d}_{name}.csv'
        tmp=path.with_suffix('.csv.part')
        if path.resolve()!=path.absolute() or tmp.exists():
            raise ValueError('底表目录或暂存文件需核对')
        with tmp.open('x',encoding='utf-8-sig',newline='') as handle:
            writer=csv.writer(handle)
            for row in rows:
                if len(row)!=len(rows[0]):
                    raise ValueError('竞品底表列数不符')
                writer.writerow([safe(x) for x in row])
        with tmp.open(encoding='utf-8-sig',newline='') as f:
            check=csv.reader(f)
            for expected in rows:
                if next(check)!=[str(safe(x)) for x in expected]:
                    raise ValueError('竞品底表读回不符')
            if next(check,None) is not None:
                raise ValueError('竞品底表有多余行')
        os.replace(tmp,path)
        info[path.name]={'records':len(rows)-1,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
        panels.append(f'<section><b>{i:02d}</b><div><h2><a href="{path.name}" download>{name}</a></h2><p>{note}</p></div><span>{len(rows)-1:,} 行</span></section>')
    return info,panels


def morning(folder):
    db=read_packet(folder)
    z=next(n for n in db['nodes'] if (n['site'],n['sub'])==('US','dock'))
    brands=dict(groups(z))
    def link(sub,brand,asin=''):
        query=urlencode({'site':'US','category':sub,'brand':brand,'asin':asin})
        return html.escape('dashboard/marketing.html?'+query+'#work-rivals',quote=True)
    def usd(x):
        return '$'+f'{Decimal(x)/100:,.2f}' if x else '待核'
    lines=[]
    for name in ['Anker','UGREEN','Dell','Acer','NOVOO']:
        rows=brands.get(name.casefold())
        if not rows:continue
        known=[r for r in rows if r[5]]
        qty=sum(r[4] for r in rows)
        lines.append(f'<tr><th><a href="{link("dock",name)}">{html.escape(name)}</a></th><td>{qty:,}</td><td>{usd(sum(r[5] for r in known))}</td><td>{len(known)} / {len(rows)}</td></tr>')
    callout=''
    if brands.get('anker'):
        rows=brands['anker']
        v=rows[0]
        a=max(rows,key=lambda r:r[5] or 0)
        if a[5] and v[0]!=a[0]:
            def ports(row):
                found=re.search(r'\b(\d{1,2})\s*[- ]?in[- ]?\s*1\b',row[3],re.I)
                return (found[1]+' 合 1 款 ') if found else ''
            callout=f'''<h3>Anker 哪款卖得多，哪款销售额高？</h3>
<p><a href="{link('dock','Anker',v[0])}">{ports(v)}{v[0]}</a> 预估月销 {v[4]:,} 件，销售额 {usd(v[5])}。</p>
<p><a href="{link('dock','Anker',a[0])}">{ports(a)}{a[0]}</a> 卖出约 {a[4]:,} 件，已知销售额最高，达 {usd(a[5])}。点击商品可核对接口组合、页面价和前次观察。</p>'''
    return f'''<article class="sheet rvm"><h2>美国站扩展坞，哪家靠哪些商品走量？</h2>
<p class="sub">Sorftime 商品检索 · {z["date"]} 采集。选取四个竞品品牌及 NOVOO 参照，点击品牌查看每款商品。</p>
<div class="grid"><div class="rvt"><table><thead><tr><th>品牌</th><th>月销件数</th><th>已知月销售额</th><th>金额覆盖</th></tr></thead><tbody>{''.join(lines)}</tbody></table>
<p class="foot">金额覆盖为有销售额的款数 / 总款数。只合计有金额的商品，单位为美元。商品样本、榜单前百与财报收入分别核对。</p></div>
<div class="aside">{callout}<p><a href="dashboard/index.html?site=US&amp;category=dock&amp;brand=Anker&amp;compare=UGREEN#work-rivals">并排看 Anker 与 UGREEN</a></p></div></div></article>'''
