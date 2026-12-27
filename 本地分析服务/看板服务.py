"""仅在回环地址提供看板和可选的本地解读。不会代理任意 URL，也不记录问题、岗位或内部表单。"""
from __future__ import annotations
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import sys,os,subprocess,socket,json,time,threading,hashlib,secrets,webbrowser,urllib.request as req
from urllib.parse import urlsplit,unquote
from urllib.error import URLError
import argparse,tempfile,shutil,re,mimetypes,contextlib,atexit
from 准备模型 import BASE,SPEC,VERSION,digest
ROOT=Path(__file__).resolve().parents[1]
OPEN=req.build_opener(req.ProxyHandler({}))
LIMIT=18000
PAGES={'index.html','product.html','marketing.html','design.html','hr.html','data.js','数据看板-单文件版.html'}
def local_port():
 with socket.socket() as s:
  s.bind(('127.0.0.1',0))
  return s.getsockname()[1]
def strict_string(v,limit):
 if not isinstance(v,str) or len(v)>limit:raise ValueError('字段超限')
 return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]','',v).strip()
def packet(obj):
 if not isinstance(obj,dict) or set(obj)-{'question','facts','scope','mode'}:raise ValueError('仅接受查询与证据')
 question=strict_string(obj.get('question'),420);scope=strict_string(obj.get('scope'),80)
 mode=strict_string(obj.get('mode','interpret'),35)
 facts=obj.get('facts')
 if not question or not isinstance(facts,list) or not 1<=len(facts)<=10:raise ValueError('缺少证据')
 facts=[strict_string(f,470) for f in facts]
 if any(not f for f in facts):raise ValueError('空证据')
 return question,scope,mode,facts
class Model:
 def __init__(self):
  self.guard=threading.Lock();self.proc=None;self.key=None;self.port=None;self.state='idle';self.tag='Qwen2.5 1.5B Instruct · Q4_K_M'
  self.model=BASE/next(k for k in SPEC if k.endswith('gguf'));self.exe=BASE/VERSION/'llama-server.exe'
  self.available=self.model.is_file() and self.exe.is_file()
  self.idle_since=time.monotonic()
 def check(self):
  if not self.available:raise RuntimeError('模型未准备')
  if self.proc is not None and self.proc.poll() is None:return
  self.state='loading'
  if self.model.stat().st_size!=SPEC[self.model.name][1] or digest(self.model)!=SPEC[self.model.name][2]:raise RuntimeError('模型校验失败')
  archive=BASE/next(s for s in SPEC if s.endswith('.zip'))
  if not archive.is_file() or digest(archive)!=SPEC[archive.name][2]:raise RuntimeError('运行库校验失败')
  import zipfile
  with zipfile.ZipFile(archive) as z:
   expected={Path(x.filename).name:hashlib.sha256(z.read(x)).hexdigest() for x in z.infolist() if not x.is_dir() and (x.filename.endswith('.dll') or x.filename.endswith('llama-server.exe'))}
   for x in list(self.exe.parent.glob('*.dll'))+[self.exe]:
    if x.is_symlink() or expected.get(x.name)!=digest(x):raise RuntimeError('运行文件校验未通过')
   if not all((self.exe.parent/x).is_file() for x in expected):raise RuntimeError('运行文件不齐')
  self.port=local_port();self.key=secrets.token_urlsafe(40)
  with tempfile.TemporaryDirectory(prefix='dns-local-') as td:
   token=Path(td)/'session';token.write_text(self.key+'\n',encoding='ascii')
   cmd=[str(self.exe),'-m',str(self.model),'-c','4096','-t','4','-tb','6','-np','1','-ngl','0','--host','127.0.0.1','--port',str(self.port),'--api-key-file',str(token),'--no-webui','--no-warmup','--log-disable','--jinja','--no-context-shift']
   env={k:v for k,v in os.environ.items() if k.upper() in {'WINDIR','SYSTEMROOT','COMSPEC','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','TEMP','TMP','SYSTEMDRIVE','USERPROFILE','LOCALAPPDATA'}}
   env['PATH']=str(self.exe.parent)+os.pathsep+str(Path(env.get('SystemRoot','C:/Windows'))/'System32')
   self.proc=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
     cwd=self.exe.parent,env=env,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
   if os.name=='nt':
    from 进程回收 import attach
    attach(self.proc)
   for _ in range(120):
    if self.proc.poll() is not None:raise RuntimeError('模型子进程退出')
    try:
     with OPEN.open('http://127.0.0.1:%d/health'%self.port,timeout=.7) as resp:
      if resp.status==200 and json.load(resp).get('status')=='ok':
       self.state='ready';return
    except (OSError,ValueError):pass
    time.sleep(.3)
   self.stop();raise RuntimeError('模型加载超时')
 def stop(self):
  if self.proc is not None and self.proc.poll() is None:
   self.proc.terminate()
   try:self.proc.wait(timeout=5)
   except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait(timeout=5)
  self.proc=None;self.key=None;self.state='idle'
 def infer(self,obj):
  question,scope,mode,facts=packet(obj)
  if not self.guard.acquire(timeout=.1):raise BlockingIOError('已有问题处理中')
  try:
   self.check()
   from 证据解读 import task
   sysmsg,details,schema,decode=task(question,scope,mode,facts)
   prompt=json.dumps(details,ensure_ascii=False)
   body={'messages':[{'role':'system','content':sysmsg},{'role':'user','content':prompt}],'max_tokens':48,'temperature':0.1,'seed':37,'stream':False,'response_format':{'type':'json_schema','json_schema':{'name':'evidence_explanation','strict':True,'schema':schema}}}
   request=req.Request('http://127.0.0.1:%d/v1/chat/completions'%self.port,data=json.dumps(body,ensure_ascii=False).encode('utf8'),headers={'Authorization':'Bearer '+self.key,'Content-Type':'application/json'})
   with OPEN.open(request,timeout=70) as resp:
    data=json.loads(resp.read(80000))
   result=json.loads(data['choices'][0]['message']['content'])
   return {**decode(result),'engine':self.tag}
  except Exception:
   if self.state=='loading':self.stop()
   raise
  finally:self.idle_since=time.monotonic();self.guard.release()
 def release_if_idle(self):
  if self.proc and time.monotonic()-self.idle_since>600 and self.guard.acquire(blocking=False):
   try:self.stop()
   finally:self.guard.release()
MODEL=Model()
atexit.register(MODEL.stop)
MARINE_LOCK=threading.Lock()
MARINE_LAST=0.0
MARINE_RESULT=None
def marine():
 global MARINE_LAST,MARINE_RESULT
 if not MARINE_LOCK.acquire(blocking=False):raise BlockingIOError('海运公报正在获取')
 try:
  if MARINE_RESULT and time.monotonic()-MARINE_LAST<600:return MARINE_RESULT
  path=ROOT/'看板数据固化'/'专项采集'
  if str(path) not in sys.path:sys.path.insert(0,str(path))
  from 海运公报 import collect
  MARINE_RESULT=collect(save=False);MARINE_LAST=time.monotonic()
  return MARINE_RESULT
 finally:MARINE_LOCK.release()
def check_root(root):
 root=root.resolve(strict=True)
 folders=[(ROOT/'._pipeline/staging').resolve(),(ROOT/'发布产物/releases').resolve(),(ROOT/'本地交付').resolve()]
 if (ROOT/'runtime/python.exe').is_file():folders=[(ROOT/'dashboard').resolve()]
 if not any(root.is_relative_to(r) for r in folders):raise ValueError('仅可使用已构建看板')
 if not all((root/p).is_file() for p in ('index.html','hr.html','data.js','manifest.json')):raise ValueError('缺少构建清单或部门页')
 manifest=json.loads((root/'manifest.json').read_bytes()); hashes=manifest['files_sha256']
 allowed={}
 for p,h in hashes.items():
  if p not in PAGES and not (p.startswith('媒体/') and p.rsplit('.',1)[-1].lower() in {'jpg','jpeg','webp','png','gif'}):continue
  q=(root/p).resolve(strict=True)
  if not q.is_relative_to(root) or q.is_symlink() or digest(q)!=h:raise ValueError('交付文件已改变')
  allowed['/'+p]=q
 if any('/'+v not in allowed for v in ['index.html','hr.html','data.js']):raise ValueError('缺少页面')
 return allowed
class LocalHandler(BaseHTTPRequestHandler):
 server_version='DNSLocal'
 sys_version=''
 def log_message(self,*a):pass
 def host_ok(self):return self.headers.get('Host')==self.server.addr
 def respond(self,code,body,typ='application/json; charset=utf-8'):
  if not isinstance(body,bytes):body=json.dumps(body,ensure_ascii=False).encode('utf-8')
  self.send_response(code)
  for h,k in [('Content-Type',typ),('Content-Length',str(len(body))),('X-Content-Type-Options','nosniff'),('Cross-Origin-Resource-Policy','same-origin'),('Cache-Control','no-store'),('X-Frame-Options','SAMEORIGIN'),('Referrer-Policy','no-referrer'),('Content-Security-Policy',"base-uri 'none'; object-src 'none'; frame-ancestors 'self'; connect-src 'self'; form-action 'self'")]:self.send_header(h,k)
  self.end_headers()
  if self.command!='HEAD':
   try:self.wfile.write(body)
   except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
 def do_HEAD(self):self.do_GET()
 def do_GET(self):
  if not self.host_ok():return self.respond(403,{})
  u=unquote(urlsplit(self.path).path)
  if u=='/api/status':return self.respond(200,{'engine':MODEL.tag,'ready':MODEL.available,'state':MODEL.state,'local':True})
  if u=='/favicon.ico':return self.respond(204,b'','image/x-icon')
  if u=='/':u='/index.html'
  if u not in self.server.paths:return self.respond(404,{})
  p=self.server.paths[u];typ=mimetypes.guess_type(p.name)[0] or 'application/octet-stream'
  if p.suffix=='.js':typ='application/javascript'
  return self.respond(200,p.read_bytes(),typ+('; charset=utf-8' if p.suffix in ('.html','.js') else ''))
 def do_POST(self):
  if not self.host_ok() or self.headers.get('Origin')!='http://'+self.server.addr or self.headers.get('X-DNS-Panel')!='1':return self.respond(403,{})
  if self.path not in ('/api/interpret','/api/marine'):return self.respond(404,{})
  if self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding'):return self.respond(415,{})
  try:n=int(self.headers.get('Content-Length','0'))
  except ValueError:return self.respond(400,{})
  if not 0<n<=LIMIT:return self.respond(413,{})
  try:
   self.connection.settimeout(12);obj=json.loads(self.rfile.read(n))
   if self.path=='/api/marine':
    if obj!={}:return self.respond(400,{})
    try:return self.respond(200,marine())
    except BlockingIOError:return self.respond(429,{})
    except Exception:return self.respond(503,{})
   packet(obj)
  except Exception:return self.respond(400,{'error':'问题或证据不合要求'})
  try:return self.respond(200,MODEL.infer(obj))
  except BlockingIOError:return self.respond(429,{'error':'已有解读正在运行，可稍后重试'})
  except Exception:return self.respond(503,{'error':'本机模型暂不可用或输出未通过检查，保留可复核的数值答案'})
class LocalServer(ThreadingHTTPServer):
 def service_actions(self):MODEL.release_if_idle()
def web_server(port=0):
 # 这台 Windows 主机的系统动态端口偶尔分配到浏览器禁止的低位端口。
 if port:return LocalServer(('127.0.0.1',port),LocalHandler)
 for _ in range(20):
  try:return LocalServer(('127.0.0.1',21000+secrets.randbelow(24000)),LocalHandler)
  except OSError:continue
 raise OSError('找不到空闲的本机看板端口')
def start():
 parser=argparse.ArgumentParser();parser.add_argument('--port',type=int,default=0);parser.add_argument('--root',type=Path);parser.add_argument('--no-open',action='store_true')
 parser.add_argument('--check',action='store_true',help='校验本地交付和模型，确认可用后退出，不打开浏览器')
 a=parser.parse_args()
 if a.root is None:
  conf=json.loads(Path(__file__).with_name('本地版本.json').read_bytes())
  a.root=ROOT/conf['path']
  if digest(a.root/'manifest.json')!=conf['manifest_sha256']:raise ValueError('入口与交付清单不一致')
 paths=check_root(a.root)
 with web_server(a.port) as srv:
  srv.paths=paths;srv.addr='127.0.0.1:'+str(srv.server_port)
  if a.check:
   try:
    result=MODEL.infer({'question':'如何核对一次回测？','scope':'离线自检','mode':'forecast','facts':['回测需要和基线使用相同的时间窗口。']})
    if result.get('evidence')!=1:raise RuntimeError('证据编号异常')
    print('本地文件、回环端口、模型和证据选择均已验证。',flush=True)
   finally:MODEL.stop()
   return
  url='http://'+srv.addr+'/';print('本机地址',url,'按 Ctrl+C 关闭。',flush=True)
  if not a.no_open:webbrowser.open(url)
  try:srv.serve_forever(poll_interval=2)
  except KeyboardInterrupt:pass
  finally:MODEL.stop()
if __name__=='__main__':start()

