"""仅由用户显式运行的本机安装步骤。仅取开源发行包和模型到项目私有缓存，逐字节校验后才启用。"""
from pathlib import Path
import hashlib,os,sys,time,zipfile,urllib.request,shutil
BASE=Path(__file__).resolve().parents[1]/'._pipeline'/'model_runtime'
if (Path(__file__).resolve().parents[1]/'runtime'/'python.exe').is_file():
 BASE=Path(__file__).resolve().parents[1]/'runtime'/'ai'
VERSION='b13721'
SPEC={
 'llama-b13721-bin-win-cpu-x64.zip':('https://github.com/ggml-org/llama.cpp/releases/download/b13721/llama-b13721-bin-win-cpu-x64.zip',27791359,'70a96c31253011ed1950834ecb530e59a69054539a57d09ac87f83ca1ceea9a4'),
 'qwen2.5-1.5b-instruct-q4_k_m.gguf':('https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',1117320736,'6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e')}
def digest(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def get(name,u,n,expected):
 target=BASE/name
 if target.exists():
  if target.stat().st_size==n and digest(target)==expected:return target
  raise RuntimeError('已存在同名文件但验证失败，保留原文件')
 partial=BASE/(name+'.part')
 for i in range(4):
  try:
   start=partial.stat().st_size if partial.exists() else 0
   if start>=n:break
   req=urllib.request.Request(u,headers={'User-Agent':'DNS-dashboard-local-setup/1.0','Range':f'bytes={start}-'} if start else {'User-Agent':'DNS-dashboard-local-setup/1.0'})
   with urllib.request.urlopen(req,timeout=75) as resp:
    if not resp.url.startswith('https://') or resp.status not in [200,206]:raise RuntimeError('下载状态异常')
    if resp.status==206 and not resp.headers.get('Content-Range','').startswith('bytes '+str(start)+'-'):raise RuntimeError('分段响应不匹配')
    with partial.open('ab' if resp.status==206 else 'wb') as f:
     prev=f.tell()//(100*1024**2)
     while True:
      block=resp.read(1024**2)
      if not block:break
      f.write(block)
      if f.tell()>n:raise RuntimeError('超出预期尺寸')
      if f.tell()//(100*1024**2)>prev:
       prev+=1;print(name,round(100*f.tell()/n,1),'%',flush=True)
   if partial.stat().st_size==n:break
  except (OSError,RuntimeError) as e:
   print(name,'下载暂不可用',type(e).__name__,getattr(e,'code',''),flush=True)
   time.sleep(2+2*i)
 if not partial.exists() or partial.stat().st_size!=n or digest(partial)!=expected:raise RuntimeError('完整性未通过，未加载')
 os.replace(partial,target);print('校验通过',target.name,flush=True)
 return target
def install():
 BASE.mkdir(parents=True,exist_ok=True)
 if BASE.is_symlink():raise RuntimeError('拒绝链接路径')
 for name,(url,size,sha) in SPEC.items():
  fp=get(name,url,size,sha)
  if name.endswith('.zip'):
   dest=BASE/VERSION;dest.mkdir(exist_ok=True)
   with zipfile.ZipFile(fp) as z:
    for item in z.infolist():
     b=Path(item.filename).name
     if item.is_dir() or not (b=='llama-server.exe' or b.endswith('.dll') or b.lower().startswith('license')):continue
     if (dest/b).resolve().parent!=dest.resolve():raise ValueError('拒绝外部路径')
     payload=z.read(item)
     if (dest/b).exists():
      if (dest/b).read_bytes()!=payload:raise ValueError('缓存与发行包不一致')
     else:(dest/b).write_bytes(payload)
   if not (dest/'llama-server.exe').is_file():raise ValueError('缺少启动程序')
if __name__=='__main__':
 try:install()
 except Exception as e:print('准备未完成',type(e).__name__,str(e) if isinstance(e,RuntimeError) else '',flush=True);sys.exit(1)

