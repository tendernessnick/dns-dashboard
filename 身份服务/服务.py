"""本机登记入口。Excel 提供身份事实，部门和职位只影响登记内容与默认首页。"""
from __future__ import annotations

import argparse
from collections import deque
import hashlib
import hmac
from html import escape as html_escape
from http.cookies import SimpleCookie, CookieError
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import json
import os
from pathlib import Path
import re
import secrets
import getpass
import sys
import threading
import time
from urllib.parse import urlsplit, unquote, quote
import urllib.request
import webbrowser

from 账户 import ExcelAccounts, Issue, HERE, ROOT, PRIVATE, STATES, DEPARTMENTS, ROLES, canonical_user, node_path

sys.path.insert(0,str(ROOT))
sys.path.insert(0,str(ROOT/'本地分析服务'))
import _release_transaction as release
import 看板服务 as local

ASSETS = HERE/'网页'
PORT = 8791
MAX_AGE = 8*60*60
ACCOUNT_LIMIT = 8
LIMIT_WINDOW = 5*60
TRACE_LIMIT = 120
MIME = {'.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8',
        '.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.png':'image/png',
        '.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp'}
PUBLIC = {'/auth/ui.css':'入口.css','/auth/ui.js':'入口.js','/auth/coast.svg':'港口.svg',
          '/auth/session.js':'会话.js','/auth/session.css':'会话.css'}
LOGO = ROOT/'看板/品牌/dns-logo.png'
GATE = ('/','/login','/register','/me')
AUTH_PATHS = ('/api/login','/api/register','/api/logout')
CONTENT_PATHS = ('/api/interpret','/api/marine')
SCOPES = {'index.html','marketing.html','design.html','product.html','hr.html'}

def allowed(record, resource):
    """未来的角色授权在这里依据独立核准记录进行。前端自报字段不参与授权。"""
    return record.state=='启用' and (resource in SCOPES or resource in ('data.js','/api/status',*CONTENT_PATHS)
                        or resource.startswith('媒体/'))


class Sessions:
    def __init__(self,accounts, *, lifetime=MAX_AGE):
        self.accounts=accounts
        self.lifetime=lifetime
        self.lock=threading.Lock()
        self.entries={}
        self.failures={}
        self.frequency=deque()

    @staticmethod
    def key(token):
        return hashlib.sha256(token.encode('ascii')).digest()

    def issue(self,user,replace=''):
        token=secrets.token_urlsafe(32)
        current=time.monotonic()
        with self.lock:
            self.entries={k:v for k,v in self.entries.items() if v[0]>current}
            if replace:self.entries.pop(self.key(replace),None)
            if len(self.entries)>=1024:self.entries.pop(next(iter(self.entries)))
            self.entries[self.key(token)]=(current+self.lifetime,user.account,user.stamp())
        return token

    def revoke(self,token):
        with self.lock:self.entries.pop(self.key(token),None)

    def get(self,token):
        if not token:return None
        key=self.key(token)
        with self.lock:item=self.entries.get(key)
        if not item:return None
        if time.monotonic()>=item[0]:
            self.revoke(token)
            return None
        # 每次取受保护资料都重新核对当前表。停用、修改口令或改动登记后要求重新登录。
        user=self.accounts.users().get(item[1])
        if not user or user.state!='启用' or not hmac.compare_digest(user.stamp(),item[2]):
            self.revoke(token)
            return None
        with self.lock:
            if self.entries.get(key)!=item:return None
        return user

    def throttle(self,key,consume=True):
        t=time.monotonic()
        with self.lock:
            while self.frequency and self.frequency[0]<t-60:self.frequency.popleft()
            for who,q in list(self.failures.items()):
                while q and q[0]<t-LIMIT_WINDOW:q.popleft()
                if not q:del self.failures[who]
            if not consume:
                self.failures.pop(key,None)
                return
            if len(self.frequency)>=TRACE_LIMIT or len(self.failures.get(key,()))>=ACCOUNT_LIMIT:
                raise Issue('尝试次数过多，请稍候再登录。',429)
            self.frequency.append(t)
            self.failures.setdefault(key,deque()).append(t)


class Delivery:
    """只提供当前正式版本清单中的页面、共享数据和静态图片。"""
    def __init__(self):
        self.lock=threading.Lock()
        self.tag=''
        self.paths={}
        self.refresh()

    def refresh(self):
        with self.lock:
            pointer=release.read_active(ROOT)
            if not pointer:raise Issue('本机正式看板尚未启用。',503)
            if pointer['build_id']==self.tag:return
            folder=Path(pointer['release_dir'])
            paths=local.check_root(folder)
            if not all('/'+page in paths for page in SCOPES):raise Issue('部门页面不齐，请重新核对构建清单。',503)
            self.paths={k.lstrip('/'):v for k,v in paths.items() if k!='/数据看板-单文件版.html'}
            self.hashes=json.loads((folder/'manifest.json').read_bytes())['files_sha256']
            self.tag=pointer['build_id']

    def load(self,ref,role=''):
        if ref in SCOPES:self.refresh()
        with self.lock:
            path=self.paths.get(ref)
            if not path:raise Issue('未找到该页面。',404)
            if path.resolve()!=path.absolute():raise Issue('页面路径已变更，请联系维护人员。',503)
            body=path.read_bytes()
            if hashlib.sha256(body).hexdigest()!=self.hashes.get(ref):
                raise Issue('看板文件已变更，暂不提供该版本。',503)
        if ref in SCOPES:
            html=body.decode('utf-8-sig')
            if html.count('</body>')!=1 or html.count('</head>')!=1:raise Issue('页面结构已更新，请核对登录入口。',503)
            if role:
                html=html.replace('<html ',f'<html data-dns-role="{html_escape(role,quote=True)}" ',1)
            html=html.replace('</head>','<link rel="stylesheet" href="/auth/session.css"></head>',1)
            html=html.replace('</body>','<script src="/auth/session.js"></script></body>',1)
            # 只让本机解释接口携带同源会话。外部模型及其他请求不改写。
            html=html.replace("fetch('/api/interpret',{method:'POST',credentials:'omit'",
                              "fetch('/api/interpret',{method:'POST',credentials:'same-origin'")
            return html.encode('utf-8'),MIME['.html']
        return body,MIME[path.suffix.lower()]


class Gateway(ThreadingHTTPServer):
    daemon_threads=True
    allow_reuse_address=False
    def __init__(self,accounts,port=PORT, *,lifetime=MAX_AGE,delivery=None):
        self.delivery=delivery or Delivery()
        self.accounts=accounts
        self.sessions=Sessions(accounts,lifetime=lifetime)
        super().__init__(('127.0.0.1',port),Handler)
        self.authority='127.0.0.1:'+str(self.server_port)
        self.origin='http://'+self.authority
        self.cookie='dns_user_'+str(self.server_port)
        self.stop_file=None

    def handle_error(self,request,client_address):
        # 任何未经处理的例外都不得把请求体或 Cookie 写入日志。
        print('本机请求处理异常，已关闭该连接。',file=sys.stderr,flush=True)

    def service_actions(self):
        local.MODEL.release_if_idle()
        if self.stop_file and self.stop_file.is_file():
            self.stop_file.unlink(missing_ok=True)
            self.stop_file=None
            threading.Thread(target=self.shutdown,daemon=True).start()


class Handler(BaseHTTPRequestHandler):
    server_version='DNSIdentity'
    sys_version=''
    def log_message(self,*args):pass

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def token(self):
        cookie=SimpleCookie()
        try:cookie.load(self.headers.get('Cookie',''))
        except CookieError:return ''
        value=cookie.get(self.server.cookie)
        return value.value if value and re.fullmatch('[A-Za-z0-9_-]{43}',value.value) else ''

    def send_data(self,code,body,mime='application/json; charset=utf-8',*,cookie=None,location=None,board=False):
        if not isinstance(body,bytes):body=json.dumps(body,ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','private, no-store, max-age=0')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
        policy="default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self' data: blob:; "
        if board:policy+="script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'self' blob:;"
        self.send_header('Content-Security-Policy',policy)
        if cookie is not None:
            suffix='; Path=/; HttpOnly; SameSite=Strict'
            if not cookie:suffix+='; Max-Age=0'
            self.send_header('Set-Cookie',self.server.cookie+'='+cookie+suffix)
        if location:self.send_header('Location',location)
        self.end_headers()
        if self.command!='HEAD' and body:self.wfile.write(body)

    def route(self):
        if self.headers.get_all('Host',[])!=[self.server.authority] or self.client_address[0]!='127.0.0.1':
            raise Issue('请通过本机登记入口访问。',403)
        if not self.path.startswith('/') or self.path.startswith('//') or len(self.path)>2048:raise Issue('地址无效。',400)
        url=urlsplit(self.path)
        return unquote(url.path,errors='strict')

    def post_data(self,limit,header):
        if self.headers.get_all('Origin',[])!=[self.server.origin] or self.headers.get_all(header,[])!=['1']:
            raise Issue('请返回本机页面完成操作。',403)
        if self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding'):
            raise Issue('请求格式不受支持。',415)
        lengths=self.headers.get_all('Content-Length',[])
        if len(lengths)!=1 or not lengths[0].isdecimal() or len(lengths[0])>8:raise Issue('请求长度无效。')
        size=int(lengths[0])
        if not 0<size<=limit:raise Issue('输入内容过长。',413)
        payload=json.loads(self.rfile.read(size).decode('utf8'))
        if type(payload)is not dict:raise Issue('请检查填写内容。')
        return payload

    def serve_get(self):
        path=self.route()
        if path=='/favicon.ico':return self.send_data(204,b'','image/x-icon')
        if path=='/health':return self.send_data(200,{'service':'dns-identity-v1','ready':True})
        if path=='/auth/options':
            active=self.server.sessions.get(self.token())
            return self.send_data(200,{'departments':list(DEPARTMENTS),'roles':list(ROLES),
                                       'home':active.public()['home'] if active else ''})
        if path=='/auth/logo.png':return self.send_data(200,LOGO.read_bytes(),MIME['.png'])
        if path in PUBLIC:
            target=ASSETS/PUBLIC[path]
            return self.send_data(200,target.read_bytes(),MIME[target.suffix])
        if path in ('/','/login','/register'):
            return self.send_data(200,(ASSETS/'入口.html').read_bytes(),MIME['.html'])
        user=self.server.sessions.get(self.token())
        if not user:
            if path=='/me' or path=='/board/' or path.removeprefix('/board/') in SCOPES:
                nxt=quote(self.path,safe='') if path.startswith('/board/') else ''
                return self.send_data(303,b'',location='/login'+('?next='+nxt if nxt else ''))
            raise Issue('请先登录。',401)
        if path=='/api/identity':return self.send_data(200,user.public())
        if path=='/me':return self.send_data(200,(ASSETS/'入口.html').read_bytes(),MIME['.html'])
        if path=='/api/status' and allowed(user,path):
            m=local.MODEL
            return self.send_data(200,{'engine':m.tag,'ready':m.available,'state':m.state,'local':True})
        if path=='/board/':return self.send_data(303,b'',location=user.public()['home'])
        if path.startswith('/board/'):
            name=path.removeprefix('/board/')
            if allowed(user,name):
                raw,mime=self.server.delivery.load(name,role=user.role)
                return self.send_data(200,raw,mime,board=name in SCOPES)
        raise Issue('未找到该页面。',404)

    def serve_post(self):
        path=self.route()
        if path in AUTH_PATHS:
            data=self.post_data(4096,'X-DNS-Identity')
            current=self.token()
            if path=='/api/logout':
                self.server.sessions.revoke(current)
                return self.send_data(200,{'ok':True},cookie='')
            fields={'account','password'}
            if path=='/api/register':fields|={'name','department','role'}
            if set(data)!=fields:raise Issue('请完整填写当前表单。')
            name=canonical_user(data.get('account'))
            key=(path,name)
            self.server.sessions.throttle(key)
            user=self.server.accounts.add(data) if path=='/api/register' else self.server.accounts.authenticate(data)
            self.server.sessions.throttle(key,False)
            return self.send_data(201 if path=='/api/register' else 200,user.public(),
                cookie=self.server.sessions.issue(user,current))
        if path in CONTENT_PATHS:
            data=self.post_data(local.LIMIT,'X-DNS-Panel')
            user=self.server.sessions.get(self.token())
            if not user or not allowed(user,path):raise Issue('请重新登录。',401)
            if path=='/api/marine':
                if data:raise Issue('请求格式不正确。')
                try:result=local.marine()
                except BlockingIOError:raise Issue('海运公报正在获取。',429) from None
                except Exception:raise Issue('暂时无法刷新公报，请查看原有资料。',503) from None
            else:
                local.packet(data)
                try:result=local.MODEL.infer(data)
                except BlockingIOError:raise Issue('已有问题正在解读，请稍后重试。',429)from None
                except Exception:raise Issue('本机模型暂不可用，已保留查数结果。',503)from None
            return self.send_data(200,result)
        raise Issue('未找到该操作。',404)

    def handle_method(self,fn):
        try:return fn()
        except Issue as e:return self.send_data(e.status,{'error':str(e),'control':e.control})
        except (ValueError,UnicodeError,RecursionError,TypeError):return self.send_data(400,{'error':'输入内容格式不正确。'})
        except (BrokenPipeError,ConnectionError,TimeoutError):return
        except Exception:return self.send_data(503,{'error':'服务暂时不可用，请联系维护人员核对登记表和正式版本。'})

    def do_GET(self):return self.handle_method(self.serve_get)
    def do_HEAD(self):return self.do_GET()
    def do_POST(self):return self.handle_method(self.serve_post)


def running(port):
    try:
        op=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with op.open(f'http://127.0.0.1:{port}/health',timeout=1)as r:
            return r.url==f'http://127.0.0.1:{port}/health' and json.loads(r.read(512))=={'service':'dns-identity-v1','ready':True}
    except (ValueError,OSError):return False


def main():
    parser=argparse.ArgumentParser(description='本机账号、登录及看板查看')
    parser.add_argument('--open',action='store_true',help='打开本机登录页面')
    parser.add_argument('--port',type=int,default=PORT,help='仅绑定到本机回环地址')
    parser.add_argument('--check',action='store_true',help='核对登记表与当前正式清单后退出')
    parser.add_argument('--account',help='由维护人员在本机指定要启用或停用的账号')
    parser.add_argument('--state',choices=STATES)
    parser.add_argument('--reset-password',action='store_true',help='维护人员核验身份后交互设置新密码')
    parser.add_argument('--stop',action='store_true',help='通过私有本机文件通知同目录服务退出')
    args=parser.parse_args()
    if not 1024<=args.port<=65535:parser.error('请选择可用的本机端口。')
    if sum(bool(x)for x in (args.check,args.open,args.stop,args.reset_password,args.state))>1:
        parser.error('一次只允许一个操作。')
    if bool(args.account)!=bool(args.state or args.reset_password):
        parser.error('请同时提供账号和启停状态或重置操作。')
    marker=PRIVATE/('服务实例-'+str(args.port)+'.txt')
    if args.stop:
        if not running(args.port):
            print('该端口没有正在运行的登记服务。');return
        if not marker.is_file() or marker.resolve()!=marker.absolute():raise Issue('此实例不属于本机当前登记目录。',409)
        key=marker.read_text('ascii')
        if not re.fullmatch('[a-f0-9]{32}',key):raise Issue('该实例记录无效。',409)
        flag=PRIVATE/('请求停止-'+key)
        if flag.exists() or flag.resolve()!=flag.absolute():raise Issue('已有停止请求。',409)
        flag.touch(exist_ok=False)
        for _ in range(45):
            if not marker.exists():
                print('本机登记服务已停止。');return
            time.sleep(.1)
        raise Issue('尚未收到停止确认，请在启动窗口按 Ctrl+C。',409)
    store=ExcelAccounts()
    if args.state:
        store.set_state(args.account,args.state)
        print('登录状态已更新。')
        return
    if args.reset_password:
        if not sys.stdin.isatty():raise Issue('请在本机的交互式终端执行。',400)
        first=getpass.getpass('输入新密码（不回显） ')
        second=getpass.getpass('再次输入新密码 ')
        if first!=second:raise Issue('两次密码不一致，未做修改。')
        store.reset_password(args.account,first)
        print('口令已更新，旧会话已失效。')
        return
    if args.check:
        node_path()
        delivery=Delivery()
        print('仅本机。登记表结构已核对，当前构建',delivery.tag,'，登记账号数',len(store.users()))
        return
    if args.open and running(args.port):
        webbrowser.open(f'http://127.0.0.1:{args.port}/')
        return
    with Gateway(store,args.port)as srv:
        if marker.resolve()!=marker.absolute():raise Issue('本机实例目录异常。',503)
        key=secrets.token_hex(16)
        marker.write_text(key,'ascii')
        srv.stop_file=PRIVATE/('请求停止-'+key)
        try:
            print('仅本机开放',srv.origin,'关闭此窗口或按 Ctrl+C 停止。',flush=True)
            if args.open:webbrowser.open(srv.origin+'/')
            srv.serve_forever(poll_interval=.4)
        except KeyboardInterrupt:pass
        finally:
            local.MODEL.stop()
            if marker.is_file() and marker.read_text('ascii')==key:marker.unlink()


if __name__=='__main__':
    try:main()
    except Issue as error:
        print(str(error),file=sys.stderr)
        raise SystemExit(2)
    except Exception:
        print('无法启动。请检查端口、本地正式版本和身份数据目录权限。',file=sys.stderr)
        raise SystemExit(2)

