"""看板维护工具。生成离线项目导航，核对版本，或把指定的本地正式版本同步到仓库阅读副本。"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import hashlib
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
sys.path.insert(0,str(ROOT/'看板'))
sys.path.insert(0,str(ROOT/'看板数据固化/采集脚本'))
import _release_transaction as release
import _pipeline_runtime as runtime
from _module_catalog import Catalog
from 页面配置 import load_pages
from 经营工作台 import resources

NAV='项目导航.html'
SPECIAL={
    'M043':'竞品销售 · 美国站细类走量品牌',
    'M044':'NOVOO · 同类商品对照',
}
def require(ok,msg):
    if not ok:raise ValueError(msg)

def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def rows(path):
    with path.open(encoding='utf-8-sig',newline='') as stream:return list(csv.DictReader(stream,strict=True))

def layout(root=ROOT):
    board=root/'看板';datasets=root/'看板数据固化'
    registered=rows(datasets/'词条注册表.csv')
    mapping=rows(datasets/'模块编号映射.csv')
    catalog=Catalog(mapping)
    glossary={v['P号']:v for v in registered}
    require(set(glossary)==set(catalog.by_pid) and len(registered)==len(glossary),'模块和词条映射不一致')
    provenance=rows(datasets/'溯源表.csv')
    require(set(glossary)=={i['P号'] for i in provenance} and len(provenance)==len(registered),'词条与溯源表不一致')
    topics=read_json(board/'分析配置/专题模块.json')['topics']
    cards={p.stem:read_json(p) for p in sorted((board/'模块').glob('*.json'))}
    require(set(cards)==set(catalog.cards),'配置文件与登记的模块不一致')
    _,pages=load_pages(board)
    ownership=defaultdict(list);summary=[]
    for page in pages:
        pid=page['ID']
        refs=[r['引用'] for r in rows(board/page['布局']) if r['类型']=='C']
        require(len(refs)==len(set(refs)) and set(refs)<=set(cards),pid+' 布局存在重复或未登记模块')
        for ref in refs:ownership[ref].append(pid)
        styles,scripts=resources(pid)
        for file in [*styles,*scripts]:
            source=board/file
            require(source.is_file() and source.resolve()==source.absolute(),'工作台资源缺失或路径异常 '+file)
        planned=sum(cards[k]['类型']=='planned' for k in refs)
        summary.append({'id':pid,'title':'战略部' if pid=='strategy' else page['名称'].replace('看板',''),'file':page['文件'],'total':len(refs),
                        'active':len(refs)-planned,'planned':planned,'topic':sum(cards[k]['类型']=='topic' for k in refs)})
    require(set(ownership)==set(cards),'有未分配到部门的模块')
    modules=[]
    for key,c in cards.items():
        number=c['模块编号'];row=catalog.cards[key];kind=c['类型']
        deps=row['数据键'].split()
        require(c['ID']==key and row['模块编号']==number and row['所属公司']==c.get('面板',''),'模块身份不符 '+key)
        require(row['用途']=={'topic':'专题','planned':'规划'}.get(kind,'看板'),'登记状态不符 '+key)
        if kind=='planned':state='发布待核'
        elif kind=='topic':state='配置专题' if key in topics or number in topics else '本地专题'
        elif number in SPECIAL:state='竞品分析'
        elif deps and all(glossary[d]['状态']=='入口/受限' for d in deps):state='原文入口' if kind=='cco' else '缺资料'
        else:state='普通模块'
        label=SPECIAL.get(number,row['模块名称'])
        if row['所属公司']:label=row['所属公司']+' · '+label
        desc=c.get('用途') or c.get('使用提示') or c.get('说明') or c.get('状态说明') or c.get('标题提示') or ''
        if kind=='planned':desc='渠道上架记录可查，正式发布日和首发价待核。' if number in ('M063','M095') else '缺少能同时核对公司、型号和正式发布日期的资料。'
        if number in SPECIAL:desc='按同站同一细类查看现有商品样本。原合并站点序列仍停用。'
        if not isinstance(desc,str):desc=''
        modules.append({'id':number,'title':label,'state':state,'pages':ownership[key],
                        'kind':kind,'file':'看板/模块/'+key+'.json','keys':deps,'old':c.get('预留编号',''),
                        'note':re.sub(r'\s+',' ',desc)[:200]})
    return {'pages':summary,'modules':modules,'registered':len(registered),
            'onlyData':sum(r['用途']=='仅数据' for r in mapping),'status':dict(Counter(m['state'] for m in modules))}

def render_nav(root=ROOT,board=None):
    source=board or root/'看板'
    snap,data=release.parse_data_snapshot(source)
    info=layout(root)
    info.update(build=snap['build_id'],asOf=snap['as_of'],quality=snap['gate_level'],series=snap['counts']['loaded_csv_series_count'])
    require(info['registered']==snap['counts']['registered_item_count'],'导航使用的快照与词条表不匹配')
    require(len([k for k in data if re.fullmatch(r'P[1-9]\d*',k)])==info['series'],'快照序列数量不符')
    for p in info['pages']:
        html=(source/p['file']).read_text('utf-8-sig')
        meta=re.search(r'var PAGE_INFO=(\{[^\n;]*\});',html)
        require(meta is not None,'未找到页面登记 '+p['id'])
        meta=json.loads(meta[1])
        require(meta['moduleCount']==p['total'] and meta['plannedCount']==p['planned'] and meta['id']==p['id'],
                '请先同步通过验收的页面，当前页数或状态不一致 '+p['file'])
        check=set(re.findall(r'\sdata-module-number="(M\d+)"',html))
        require(check=={m['id'] for m in info['modules'] if p['id'] in m['pages']},p['id']+' 的模块与布局不符')
    template=(root/'tools/导航模板.html').read_text('utf8')
    require(template.count('<!--CATALOG-->')==1,'导航模板占位符不唯一')
    packet=json.dumps(info,ensure_ascii=False,allow_nan=False,separators=(',',':')).replace('<',r'\u003c').replace('>',r'\u003e').replace('&',r'\u0026')
    return template.replace('<!--CATALOG-->',packet)

def verify_previous_mirror(root,expected,approved):
    """多轮本地迭代允许从已知、完整的上一版继续，只接受逐字节相同的生成文件。"""
    require(bool(re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}',expected)),'来源编号无效')
    old=release.validate_release(root/'发布产物/releases'/expected)
    require(old['build_id']==expected,'旧版清单标识不符')
    for name in approved:
        target=root/'看板'/name
        require(target.is_file() and target.resolve()==target.absolute() and
                runtime.sha256_file(target)==old['files_sha256'].get(name),'阅读副本有其他改动 '+name)
    nav=root/NAV
    require(nav.is_file()and nav.resolve()==nav.absolute(),'项目导航路径异常')
    actual=nav.read_bytes()
    version=release.parse_data_snapshot(root/'看板')[0]['build_id']
    require(version==expected,'副本来源编号不符')
    for receipt in sorted((root/'._pipeline/mirrors').glob('*/receipt.json'),reverse=True):
        meta=read_json(receipt)
        if meta.get('version')==expected and meta.get('nav_sha256')==hashlib.sha256(actual).hexdigest():return
    # 兼容未保存导航摘要的旧回执，仅允许与 HEAD 的差异为构建编号本身。
    head=subprocess.check_output(['git','show','HEAD:'+NAV],cwd=root)
    original=json.loads(re.search(rb'id="catalog">([^<]+)</script>',head)[1])['build'].encode('ascii')
    require(head.count(original)==1 and head.replace(original,expected.encode('ascii'))==actual,'项目导航有其他改动，请先核对并保存')

def mirror(root,target,previous=None):
    """只更新已验证清单中的派生文件。原文件保留在私有事务目录以便故障恢复。"""
    with runtime.lease_context(root,allow_join=False):
        active=release.read_active(root)
        require(active and active['build_id']==target,'只允许同步当前正式编号，不能同步其他候选')
        source=Path(active['release_dir']);manifest=release.validate_release(source)
        require(manifest['build_id']==target and manifest['gate_level'] in ('pass','degraded'),'禁止同步未通过校验的产物')
        paths=manifest['files_sha256']
        board=root/'看板'
        approved={p['文件'] for p in load_pages(board)[1]}|{release.BUNDLE_NAME,'data.js'}
        require(approved=={k for k in paths if '/' not in k},'仅允许同步登记的五页、数据和单文件')
        require(all(k in approved or re.fullmatch(r'媒体/P\d+/[^/\\]+[.](?:png|jpg|jpeg|webp)',k,re.I) for k in paths),'清单存在非交付文件')
        if (root/'.git').exists():
            done=subprocess.run(['git','status','--porcelain','--',*['看板/'+x for x in sorted(approved)],NAV],
                                cwd=root,stdout=subprocess.PIPE,check=True)
            if previous:
                verify_previous_mirror(root,previous,approved)
            else:
                require(not done.stdout.strip(),'阅读副本或导航有未提交的改动，请先核对并保存')
        nav=render_nav(root,source)
        writes={board/k:source/k for k in paths if not (board/k).is_file() or runtime.sha256_file(board/k)!=paths[k]}
        if not (root/NAV).is_file() or (root/NAV).read_text('utf-8-sig')!=nav:writes[root/NAV]=None
        for dst in writes:require(dst.resolve()==dst.absolute() and not dst.is_symlink(),'目标路径异常 '+dst.name)
        if not writes:return {'version':target,'changed':0}
        stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
        backup=root/'._pipeline/mirrors'/stamp
        backup.mkdir(parents=True,exist_ok=False)
        changed=[]
        for dst in writes:
            if dst.is_file():
                saved=backup/dst.relative_to(root);saved.parent.mkdir(exist_ok=True,parents=True)
                shutil.copy2(dst,saved)
        try:
            for dst,src in writes.items():
                release._atomic_bytes(dst,src.read_bytes() if src else nav.encode('utf8'))
                changed.append(dst)
            require(all(runtime.sha256_file(board/k)==v for k,v in paths.items()),'阅读副本写后校验失败')
            require(render_nav(root)==(root/NAV).read_text('utf8'),'项目导航与阅读副本不同步')
            receipt={'version':target,'from':previous,'nav_sha256':runtime.sha256_file(root/NAV),'changed':len(writes),'files':[p.relative_to(root).as_posix() for p in writes]}
            runtime.atomic_write_json(backup/'receipt.json',receipt)
            return receipt
        except BaseException:
            for dst in reversed(changed):
                saved=backup/dst.relative_to(root)
                if saved.exists():release._atomic_bytes(dst,saved.read_bytes())
                elif dst.is_file():dst.unlink()
            raise

def status(root,check=False):
    data=layout(root)
    active=release.read_active(root)
    version=release.parse_data_snapshot(root/'看板')[0]
    print('阅读副本',version['build_id'],'   本地正式版',active['build_id'] if active else '本机尚无正式指针')
    print('模块',len(data['modules']),'｜仅数据',data['onlyData'],'｜注册词条',data['registered'],'｜数值序列',version['counts']['loaded_csv_series_count'])
    print('  '.join(k+' '+str(v) for k,v in data['status'].items()))
    print('部门模块数量  '+'   '.join(p['title']+' '+str(p['total']) for p in data['pages']))
    print('快照评估日',version['as_of'],'｜数据质量',version['gate_level'],'｜未查询任何线上状态')
    if check:
        require((root/NAV).read_text('utf-8-sig')==render_nav(root),'项目导航需要重新生成')
        if active:
            src=Path(active['release_dir']);m=release.validate_release(src)
            require(m['build_id']==version['build_id'],'正式入口与阅读副本版本不同。回退后如需同步请执行 mirror。')
            for k,v in m['files_sha256'].items():
                path=root/'看板'/k
                require(path.is_file(),'缺少阅读副本文件 '+k)
                require(runtime.sha256_file(path)==v,'内容或换行格式不一致 '+k)
            print('正式清单、阅读副本及导航一致，共',len(m['files_sha256']),'个文件。')
        else:
            print('已核对仓库阅读副本和导航。本机尚无发布目录，未比对本地正式清单。')
    return 0

def history(root):
    active=release.read_active(root)
    for folder,stage in [(root/'发布产物/releases','正式'),(root/'._pipeline/staging','候选')]:
        if not folder.is_dir():continue
        for f in sorted(folder.glob('*/manifest.json'),reverse=True):
            if f.is_symlink():continue
            m=read_json(f)
            print('当前' if active and active['build_id']==m['build_id'] else stage,m['build_id'],
                  m['as_of'],m['gate_level'],len(m['degraded_reasons']),'条质量提示')
    return 0

def export_check(root):
    """独立从 Git HEAD 导出，逐字节核对正式清单。不会提交或读取私人批次。"""
    active=release.read_active(root)
    require(active,'本机缺少正式指针，无法验证 Git 交付。')
    meta=release.validate_release(active['release_dir'])
    files=meta['files_sha256']
    head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    expected={'看板/'+k:v for k,v in files.items()}
    expected[NAV]=hashlib.sha256(render_nav(root).encode('utf8')).hexdigest()
    with tempfile.TemporaryDirectory(prefix='dns-export-') as tmp:
        artifact=Path(tmp)/'mirror.zip'
        subprocess.run(['git','archive','--format=zip','--output',str(artifact),head,'--','看板',NAV],
                       cwd=root,check=True,stdin=subprocess.DEVNULL)
        with zipfile.ZipFile(artifact) as z:
            names=set(z.namelist())
            missing=sorted(set(expected)-names)
            require(not missing,'Git 未包含正式文件 '+', '.join(missing))
            changed=[key for key,value in expected.items() if hashlib.sha256(z.read(key)).hexdigest()!=value]
            require(not changed,'Git 导出与本地正式清单不同 '+', '.join(changed))
    print('Git',head[:12],'｜构建',meta['build_id'],'｜',len(files),'个正式文件及项目导航的 SHA-256 均一致。')
    return 0

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['status','check','history','catalog','mirror','export-check'],nargs='?',default='status')
    parser.add_argument('--release',help='仅 mirror 使用，须与当前本地正式版一致')
    parser.add_argument('--from-release',help='仅 mirror 使用。校验副本与上一正式版本完全相同后继续同步')
    a=parser.parse_args(argv)
    if a.from_release and a.action!='mirror':parser.error('仅 mirror 接收 --from-release')
    if a.action=='mirror':
        if not a.release:parser.error('mirror 需要 --release 指定本地正式编号')
        print(json.dumps(mirror(ROOT,a.release,a.from_release),ensure_ascii=False));return 0
    if a.release:parser.error('该操作不接收 --release')
    if a.action=='catalog':
        release._atomic_bytes(ROOT/NAV,render_nav().encode('utf8'));print('已生成',NAV);return 0
    if a.action=='history':return history(ROOT)
    if a.action=='export-check':return export_check(ROOT)
    return status(ROOT,a.action=='check')

if __name__=='__main__':
    try:sys.exit(main())
    except (OSError,ValueError,KeyError,release.ReleaseError,runtime.PipelineBusy,subprocess.CalledProcessError) as exc:
        print('未完成。',str(exc),file=sys.stderr);sys.exit(2)
