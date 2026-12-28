"""从一个已校验的候选生成独立的 Windows 便携版，不改变正式指针，不读取任何用户凭据。"""
import shutil,os,re,sys,json,zipfile,hashlib,subprocess
from pathlib import Path
from 准备模型 import SPEC,VERSION,BASE,digest
from 看板服务 import check_root,ROOT
RUNTIME=BASE/'portable'
PY='python-3.14.11-embed-amd64.zip'
FILE_CHECKS={PY:'52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964',
             'llama-cpp-LICENSE.txt':'94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d',
             'Qwen-LICENSE.txt':'832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e'}
def portable_folder(trial,rivals):
 if trial:return ROOT/('._pipeline/competitor_review/便携验证' if rivals else '._pipeline/overnight_20261227/便携验证')
 return ROOT/'本地交付'/'待分发'/('DNS经营看板_竞品版' if rivals else 'DNS经营看板')

def make(tag,trial=True,*,rivals=False):
 if not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}',tag):raise ValueError('版本标识无效')
 source=ROOT/'._pipeline/staging'/tag
 if not source.exists():source=ROOT/'发布产物/releases'/tag
 check_root(source)
 manifest=json.loads((source/'manifest.json').read_bytes())
 if manifest['build_id']!=tag or manifest['gate_level']=='blocked':raise ValueError('候选未通过')
 loc=portable_folder(trial,rivals)
 if loc.exists() and not (loc/'service'/'本地版本.json').is_file():raise FileExistsError('已有非本工具目录')
 if loc.resolve()!=loc.absolute():raise ValueError('交付目录不能是链接')
 def cp(file,dst):
  if file.resolve()!=file.absolute() or not file.is_file() or dst.resolve()!=dst.absolute() or not dst.is_relative_to(loc):raise ValueError('复制范围不符')
  dst.parent.mkdir(parents=True,exist_ok=True)
  if dst.is_file() and digest(dst)==digest(file):return
  tmp=dst.with_suffix(dst.suffix+'.part');shutil.copy2(file,tmp)
  if digest(file)!=digest(tmp):raise ValueError('文件复制不完整')
  os.replace(tmp,dst)
 for p,h in FILE_CHECKS.items():
  if digest(RUNTIME/p)!=h:raise ValueError('便携依赖校验失败')
 for n,(_,size,sha) in SPEC.items():
  if (BASE/n).stat().st_size!=size or digest(BASE/n)!=sha:raise ValueError('推理包校验失败')
 for name,expected in manifest['files_sha256'].items():
  if any(x in ('..','.','') for x in name.split('/')) or digest(source/name)!=expected:raise ValueError('无效清单路径')
  cp(source/name,loc/'dashboard'/name)
 cp(source/'manifest.json',loc/'dashboard'/'manifest.json')
 for n in ('准备模型.py','看板服务.py','证据解读.py','进程回收.py'):
  cp(Path(__file__).resolve().parent/n,loc/'service'/n)
 cp(ROOT/'看板数据固化/专项采集/海运公报.py',loc/'看板数据固化/专项采集/海运公报.py')
 # 使用目标版本里的公报，避免另一批原始海区资料覆盖已经逐区择新的快照。
 packet=json.loads(re.search(r'id="da-data">([^<]+)</script>',(source/'index.html').read_text('utf-8-sig'))[1])
 dest=loc/'看板/经营分析/资料/海运天气.json'
 if dest.resolve()!=dest.absolute():raise ValueError('海区快照目标路径异常')
 dest.parent.mkdir(exist_ok=True,parents=True)
 dest.write_text(json.dumps(packet['marine'],ensure_ascii=False,allow_nan=False),encoding='utf8')
 config={'build':tag,'path':'dashboard','manifest_sha256':digest(source/'manifest.json')}
 (loc/'service'/'本地版本.json').write_text(json.dumps(config,ensure_ascii=False,indent=2),encoding='utf8')
 (loc/'service'/'start.py').write_text("from 看板服务 import start\nif __name__=='__main__':start()\n",encoding='utf8')
 pybase=loc/'runtime';pybase.mkdir(exist_ok=True)
 with zipfile.ZipFile(RUNTIME/PY) as z:
  for entry in z.infolist():
   f=Path(entry.filename)
   if entry.is_dir() or f.is_absolute() or '..' in f.parts or len(f.parts)!=1:continue
   if f.name=='python314._pth':continue
   (pybase/f).write_bytes(z.read(entry))
 (pybase/'python314._pth').write_text('python314.zip\n.\n../service\n../看板数据固化/专项采集\n',encoding='utf8')
 for n in SPEC:cp(BASE/n,pybase/'ai'/n)
 for p in (BASE/VERSION).iterdir():
  if p.is_file() and (p.name=='llama-server.exe' or p.suffix=='.dll' or p.name.startswith('LICENSE')):cp(p,pybase/'ai'/VERSION/p.name)
 for n in ('llama-cpp-LICENSE.txt','Qwen-LICENSE.txt'):cp(RUNTIME/n,loc/'licenses'/n)
 cp(pybase/'LICENSE.txt',loc/'licenses'/'Python-LICENSE.txt')
 if (pybase/'ai'/VERSION/'LICENSE-LLVM-OpenMP').exists():cp(BASE/VERSION/'LICENSE-LLVM-OpenMP',loc/'licenses'/'LLVM-OpenMP-LICENSE.txt')
 cmd='@echo off\r\nsetlocal\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\n"%~dp0runtime\\python.exe" -B -X utf8 "%~dp0service\\start.py" %*\r\nif errorlevel 1 pause\r\nendlocal\r\n'
 (loc/'启动本地AI看板.cmd').write_bytes(cmd.encode('utf8'))
 (loc/'打开离线看板.html').write_text('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DNS 经营看板</title><meta http-equiv="refresh" content="0;url=dashboard/index.html"><a href="dashboard/index.html">打开离线看板</a></html>',encoding='utf-8')
 from 专题简报 import make as make_brief
 from 核对底表 import make as make_source_tables
 make_source_tables(loc)
 make_brief(loc)
 cp(Path(__file__).resolve().parent/'使用说明.md',loc/'使用说明.md')
 guide=(loc/'使用说明.md').read_text(encoding='utf8').replace('**','').replace('# ','').replace('#','')
 (loc/'使用说明.txt').write_text(guide,encoding='utf-8-sig')
 (loc/'来源与运行组件.txt').write_text('内部使用。应用只监听 127.0.0.1。无需管理员权限或安装 Python。\n模型与运行库使用下列原始发行文件。随附许可位于 licenses 文件夹。内置 Python 的搜索路径仅限本应用。\n'+
  '\n'.join(n+'\n'+u+'\nSHA256 '+s for n,(u,z,s) in SPEC.items())+'\nhttps://www.python.org/ftp/python/3.14.11/'+PY+'\nSHA256 '+FILE_CHECKS[PY]+'\n构建编号 '+tag+'\n',encoding='utf-8-sig')
 print('便携目录',loc)
 print('文件数',sum(x.is_file() for x in loc.rglob('*')),'静态清单',len(manifest['files_sha256']),'本地组件',VERSION)
 return loc
if __name__=='__main__':make(sys.argv[1],trial='--deliver' not in sys.argv,rivals='--rivals' in sys.argv)

