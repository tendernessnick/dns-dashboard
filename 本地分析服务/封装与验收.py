"""封装本次便携交付。显式核对组件和表格，逐项读回压缩包。原入口、用户笔记和采集证据不参加打包。"""
from pathlib import Path
from 制作便携版 import ROOT,BASE,SPEC,VERSION,FILE_CHECKS,RUNTIME,PY,digest
from 核对底表 import TABLES
from 竞品底表 import NAMES
import json,re,hashlib,zipfile,os,sys,time
from datetime import datetime
static=['经营晨读.html','打开离线看板.html','启动本地AI看板.cmd','使用说明.md','使用说明.txt','来源与运行组件.txt',
        '看板数据固化/专项采集/海运公报.py','看板/经营分析/资料/海运天气.json','service/start.py','service/本地版本.json',
        'service/准备模型.py','service/进程回收.py','service/证据解读.py','service/看板服务.py','dashboard/manifest.json',
        'licenses/llama-cpp-LICENSE.txt','licenses/LLVM-OpenMP-LICENSE.txt','licenses/Python-LICENSE.txt','licenses/Qwen-LICENSE.txt',
        '核对底表/打开底表索引.html','核对底表/底表清单.json']
control='交付校验清单.json'
def readjson(p):return json.loads(p.read_bytes())
def verify(v,why):
 if not v:raise ValueError(why)
def textcheck(p):
 if p.suffix.lower() not in ('.md','.json','.txt','.py','.csv','.html','.js','.cmd','._pth'):return
 raw=p.read_bytes()
 patterns=[rb'(?i)[?&](api_?key|access_?token|authkey|secret|session_token|signature|token)=[a-z0-9+/_.-]{8,}',rb'(?i)authorization[ \t]*:[ \t]*bearer[ \t]+[a-z0-9_./-]{12,}',
           rb'(?i)(?:file:/{3}|file://[a-z0-9._-]+/|[a-z]:[\\/]{1,5}users[\\/]|92145[\\/]|[a-z]:[\\/]{1,3}[^ /\n]{1,12}[\\/]+[^ /]{0,20}2026-2027)',rb'(?i)sk-[a-z0-9]{20,}',rb'-----BEGIN [A-Z ]*PRIVATE KEY-----',rb'(?i)(?<![a-z_])(?:api[-_]?key|key|password|secret)["\x27]?\s*[:=]\s*["\x27][A-Za-z0-9_.-]{26,}["\x27]']
 for i,pat in enumerate(patterns):
  if re.search(pat,raw):raise ValueError('内部路径或敏感标识待复核 %d '%i+p.name)
def collect(loc):
 conf=readjson(loc/'service/本地版本.json');tag=conf['build']
 verify(re.fullmatch('[0-9]{8}T[0-9]{6}Z-[a-z0-9]{12}',tag),'标识错误')
 stage=ROOT/'._pipeline/staging'/tag
 if not stage.exists():stage=ROOT/'发布产物/releases'/tag
 manifest=readjson(stage/'manifest.json')
 verify(manifest['gate_level'] in ('degraded','pass') and manifest['build_id']==tag,'不允许封装此版本')
 verify(digest(stage/'manifest.json')==conf['manifest_sha256']==digest(loc/'dashboard/manifest.json'),'看板清单不相符')
 allowed=set(static)
 known={'dashboard/'+k:v for k,v in manifest['files_sha256'].items()}
 t=readjson(loc/'核对底表/底表清单.json')
 verify(t['build']==tag,'底表与看板版本不一致')
 names=[a[0] for a in TABLES]
 if '12_'+NAMES[0]+'.csv' in t['files']:names+=NAMES
 verify(set(t['files'])=={str(i).zfill(2)+'_'+name+'.csv' for i,name in enumerate(names,1)},'意外底表')
 known.update({'核对底表/'+k:v['sha256'] for k,v in t['files'].items()})
 for name,(_,n,h) in SPEC.items():
  known['runtime/ai/'+name]=h
  verify((loc/'runtime/ai'/name).stat().st_size==n,'推理文件大小不匹配')
 for name,h in FILE_CHECKS.items():
  if name.endswith('.txt'):known['licenses/'+name]=h
 verify(digest(RUNTIME/PY)==FILE_CHECKS[PY],'Python 发行包已改变')
 with zipfile.ZipFile(RUNTIME/PY) as z:
  for m in z.infolist():
   if m.is_dir() or len(Path(m.filename).parts)!=1:continue
   if m.filename=='python314._pth':
    verify((loc/'runtime/python314._pth').read_text('utf8').splitlines()==['python314.zip','.','../service','../看板数据固化/专项采集'],'运行库搜索路径变化')
    allowed.add('runtime/'+m.filename)
   else:known['runtime/'+m.filename]=hashlib.sha256(z.read(m)).hexdigest()
 with zipfile.ZipFile(BASE/next(s for s in SPEC if s.endswith('.zip'))) as z:
  for m in z.infolist():
   name=Path(m.filename).name
   if not m.is_dir() and (name.startswith('LICENSE') or name=='llama-server.exe' or name.endswith('.dll')):
    known['runtime/ai/'+VERSION+'/'+name]=hashlib.sha256(z.read(m)).hexdigest()
 for a in ['准备模型.py','看板服务.py','证据解读.py','进程回收.py']:
  known['service/'+a]=digest(ROOT/'本地分析服务'/a)
 known['看板数据固化/专项采集/海运公报.py']=digest(ROOT/'看板数据固化/专项采集/海运公报.py')
 known['使用说明.md']=digest(ROOT/'本地分析服务/使用说明.md')
 allowed.update(known)
 orig=loc/'dashboard/index.html';html=orig.read_text('utf-8-sig')
 data=json.loads(re.search(r'id="da-data">([^<]+)</script>',html)[1])
 verify(data['marine']==readjson(loc/'看板/经营分析/资料/海运天气.json'),'海运初始快照与交付看板不符')
 verify('智联' in (loc/'经营晨读.html').read_text('utf8') and '22 条疑似重合' in (loc/'经营晨读.html').read_text('utf8'),'晨读平台数量未更新')
 check=set();length=0;rows=[]
 for file in loc.rglob('*'):
  verify(file.resolve()==file.absolute(),'不能封装链接')
  if not file.is_file():continue
  rel=file.relative_to(loc).as_posix()
  if rel==control:continue
  if rel not in allowed:raise ValueError('不在清单中的文件 '+rel)
  verify(rel.lower() not in check,'重名文件 '+rel);check.add(rel.lower())
  h=digest(file);size=file.stat().st_size
  if rel in known:verify(h==known[rel],'文件摘要与来源不一致 '+rel)
  textcheck(file)
  rows.append({'file':rel,'bytes':size,'sha256':h});length+=size
 rows.sort(key=lambda r:r['file'])
 verify(allowed==set(r['file'] for r in rows),'缺少许可或运行组件 '+str(allowed-set(r['file'] for r in rows))[:120])
 receipt={'build':tag,'kind':'internal_windows_x64','gate':manifest['gate_level'],'scope':'local','files':rows,'total_bytes':length}
 pc=loc/control
 pc.write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf8')
 return receipt
def package(loc,info):
 name='DNS经营看板_竞品版_20261227' if loc.name=='DNS经营看板_竞品版_20261227' else 'DNS经营看板_20261227'
 target=loc.parent/(name+'_Windows便携版.zip')
 tmp=target.with_suffix('.zip.partial')
 verify(not tmp.exists() and target.absolute()==target.resolve(),'先处理上一次未完成的归档')
 if target.exists():
  with zipfile.ZipFile(target) as prior:
   verify(name+'/'+control in prior.namelist() and json.loads(prior.read(name+'/'+control)).get('kind')=='internal_windows_x64','已有非本工具生成的归档')
 entries=info['files']+[{'file':control,'sha256':digest(loc/control),'bytes':(loc/control).stat().st_size}]
 try:
  with zipfile.ZipFile(tmp,'x',allowZip64=True) as z:
   for rec in entries:
    rel=rec['file'];file=loc/rel
    method=zipfile.ZIP_STORED if file.suffix.lower() in ('.gguf','.zip','.jpg','.webp','.png') else zipfile.ZIP_DEFLATED
    z.write(file,name+'/'+rel,compress_type=method,compresslevel=4 if method==zipfile.ZIP_DEFLATED else None)
  with zipfile.ZipFile(tmp) as z:
   verify(len(z.namelist())==len(entries)==len(set(z.namelist())),'压缩包重名或缺项')
   for rec in entries:
    rel=name+'/'+rec['file'];e=z.getinfo(rel);verify(e.file_size==rec['bytes'],'压缩包字节数错误')
    h=hashlib.sha256()
    with z.open(e) as f:
     for buf in iter(lambda:f.read(2**20),b''):h.update(buf)
    verify(h.hexdigest()==rec['sha256'],'压缩包读回不符 '+rel)
  checksum=digest(tmp);os.replace(tmp,target)
  target.with_suffix('.zip.sha256').write_text(checksum+'  '+target.name+'\n',encoding='utf8')
  return {'zip':target.name,'bytes':target.stat().st_size,'sha256':checksum,'checked':len(entries)}
 finally:
  if tmp.exists() and tmp.resolve()==tmp.absolute():tmp.unlink()
if __name__=='__main__':
 trial='--deliver' not in sys.argv
 loc=(ROOT/('._pipeline/overnight_20261227/便携验证' if trial else '本地交付/DNS经营看板_20261227'))
 if '--rivals' in sys.argv:
  loc=ROOT/('._pipeline/competitor_review/便携验证' if trial else '本地交付/DNS经营看板_竞品版_20261227')
 verify(loc.is_dir() and loc.resolve()==loc.absolute(),'找不到便携目录')
 info=collect(loc)
 report={k:v for k,v in info.items() if k!='files'}
 report['checked']=len(info['files'])
 print(report,flush=True)
 if '--zip' in sys.argv:
  report.update(package(loc,info));print(report,flush=True)
 output=ROOT/'优化实施_20261227/测试/实测'/info['build'];output.mkdir(exist_ok=True,parents=True)
 (output/('便携试封.json' if trial else '交付封装.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')

