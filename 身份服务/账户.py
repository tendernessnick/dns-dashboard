"""本机账号登记和 Excel 读写。所有生产写入都经过同一个登记服务。"""
from __future__ import annotations

import base64
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import io
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import unicodedata
import uuid
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PRIVATE = ROOT / '本地交付' / '身份数据'
FILENAME = '用户登记.xlsx'
DEPARTMENTS = {'战略部': 'index.html', '市场部': 'marketing.html', '产品部': 'product.html',
               '设计部': 'design.html', '人力部': 'hr.html', '其他部门': 'index.html'}
ROLES = ('员工', '部门主管')
STATES = ('启用', '停用')
METHOD = 'scrypt-v1'
HEADER = ('用户编号', '账号', '姓名', '部门', '职位', '登录状态', '注册时间（北京时间）')
VERIFY_HEADER = ('用户编号', '验证方法', '口令验证值（仅供服务读取）')
CN_TZ = timezone(timedelta(hours=8))
BASE_DATE = datetime(1899, 12, 30)
MODEL_ERROR = '登记表格式或记录不完整。请联系维护人员核对，原表已保留。'
READ_ERROR = '暂时无法读取登记表，请确认文件可用后重试。'
LOCK_ERROR = '登记表正在使用。请关闭打开该表的 Excel 或 WPS 窗口，再重试。'
WRITE_ERROR = '登记表暂时无法更新。请检查写入组件或联系维护人员，原表已保留。'
MAX_BOOK = 16 * 1024 * 1024
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
_LOCAL_LOCK = threading.Lock()
_KDF_LOCK = threading.BoundedSemaphore(2)


class Issue(Exception):
    """只向浏览器返回本服务定义的中文提示。"""

    def __init__(self, message, status=400, control=''):
        self.status = status
        self.control = control
        super().__init__(message)


def need(condition):
    if not condition:
        raise Issue(MODEL_ERROR, 503)


def canonical_name(text):
    if not isinstance(text, str):
        raise Issue('请填写姓名。', control='name')
    key = ' '.join(unicodedata.normalize('NFKC', text).split())
    if not 1 <= len(key) <= 32 or not key[0].isalpha() or any(
            not (c.isalpha() or c in " ·'’.-" or unicodedata.category(c).startswith('M')) for c in key):
        raise Issue('请填写姓名，可使用中文、字母、空格、间隔号或连字符。', control='name')
    return key


def canonical_user(text):
    if not isinstance(text, str):
        raise Issue('请输入账号。', control='account')
    value = unicodedata.normalize('NFKC', text).strip().lower()
    if not re.fullmatch('[a-z0-9][a-z0-9._-]{2,31}', value):
        raise Issue('账号需 3 到 32 位，以字母或数字开头，可使用点、下划线和短横线。', control='account')
    return value


def department_input(value):
    if not isinstance(value,str):
        raise Issue('请填写所属部门。',control='department')
    d=' '.join(unicodedata.normalize('NFKC',value).split())
    if d and d in DEPARTMENTS and d!='其他部门':return d
    if not 2<=len(d)<=24 or d=='其他部门' or not d[0].isalpha() or not all(
            c.isalnum() or c in ' /·()&-' for c in d):
        raise Issue('请填写 2 到 24 个字符的部门名称。',control='otherDepartment')
    return d


def password_input(s):
    if not isinstance(s,str) or not 12 <= len(s) <= 128 or not s.strip() or '\x00' in s:
        raise Issue('请使用 12 到 128 个字符的密码，可以输入一句好记的话。',control='password')
    try:
        return s.encode('utf8')
    except UnicodeError:
        raise Issue('请检查密码中的特殊字符。', control='password') from None


def derive(data, salt):
    with _KDF_LOCK:
        return hashlib.scrypt(data, salt=salt, n=2**17, r=8, p=1, maxmem=192*1024*1024, dklen=32)


def verifier(password):
    salt = secrets.token_bytes(16)
    result = derive(password_input(password),salt)
    return 's1$' + base64.urlsafe_b64encode(salt+result).decode('ascii')


def unpack(value):
    need(re.fullmatch(r's1\$[A-Za-z0-9_-]{64}',value))
    raw = base64.b64decode(value[3:], altchars=b'-_', validate=True)
    need(len(raw)==48)
    return raw[:16],raw[16:]


def check_password(data, value):
    salt,expected = unpack(value)
    return hmac.compare_digest(derive(data,salt),expected)


def serial_date():
    stamp = datetime.now(CN_TZ).replace(tzinfo=None,microsecond=0)
    return round((stamp-BASE_DATE).total_seconds()/86400,10)


@dataclass(frozen=True)
class Person:
    uid: str
    account: str
    name: str
    department: str
    role: str
    state: str
    registered: float
    verify: str = field(repr=False)

    def row(self):
        return [self.uid,self.account,self.name,self.department,self.role,self.state,self.registered]

    def public(self):
        return {'account':self.account,'name':self.name,'department':self.department,'role':self.role,
                'registered':(BASE_DATE+timedelta(seconds=round(self.registered*86400))).strftime('%Y-%m-%d %H:%M'),
                'home':'/board/'+DEPARTMENTS.get(self.department,'index.html')}

    def stamp(self):
        # 会话绑定不可重复的编号和当前记录，不持有原密码。
        return hashlib.sha256(json.dumps([self.row(),self.verify],ensure_ascii=False).encode()).digest()


def xml(z,name):
    data=z.read(name)
    need(b'<!DOCTYPE' not in data and b'<!ENTITY' not in data)
    return ET.fromstring(data)


def parse_rows(z,part,shared,header):
    root=xml(z,part)
    need(root.find('.//{*}f') is None)
    records=[]
    for row in root.findall('{*}sheetData/{*}row'):
        values=['']*len(header)
        seen=set()
        for cell in row.findall('{*}c'):
            ref=cell.get('r','')
            typ=cell.get('t','n')
            need(typ in ('s','str','inlineStr','n'))
            v=cell.findtext('{*}v') or ''
            if typ=='s' and v!='':
                need(v.isdecimal() and int(v)<len(shared))
                v=shared[int(v)]
            if typ=='inlineStr':
                v=''.join(n.text or '' for n in cell.iterfind('.//{*}t'))
            if v=='':continue
            need(re.fullmatch('[A-Z][1-9][0-9]*',ref))
            j=ord(ref[0])-65
            need(0<=j<len(header) and j not in seen and len(v)<=200)
            seen.add(j)
            values[j]=v
        if any(values):records.append(values)
    need(records and tuple(records[0])==header)
    return records[1:]


def read_book(raw):
    """直接核对已保存的 OOXML。按稳定用户编号联接，两张表排序可各自改变。"""
    try:
        need(0<len(raw)<=MAX_BOOK)
        with ZipFile(io.BytesIO(raw))as z:
            files=z.infolist()
            need(len(files)<=200 and sum(x.file_size for x in files)<64*1024*1024)
            need(len(set(z.namelist()))==len(files))
            need(not any('vbaProject' in x.filename or 'externalLinks' in x.filename for x in files))
            book=xml(z,'xl/workbook.xml')
            props=book.find('{*}workbookPr')
            need(props is None or props.get('date1904','0') in ('0','false'))
            sheets=book.findall('{*}sheets/{*}sheet')
            need([s.get('name') for s in sheets]==['人员登记','登录验证'])
            targets={r.get('Id'):r.get('Target') for r in xml(z,'xl/_rels/workbook.xml.rels') if r.get('Type','').endswith('/worksheet')}
            for i,s in enumerate(sheets,1):
                rid=s.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
                need(targets.get(rid) in (f'/xl/worksheets/sheet{i}.xml',f'worksheets/sheet{i}.xml'))
            shared=[]
            if 'xl/sharedStrings.xml' in z.namelist():
                shared=[''.join(t.text or '' for t in item.iterfind('.//{*}t'))for item in xml(z,'xl/sharedStrings.xml').findall('{*}si')]
            people=parse_rows(z,'xl/worksheets/sheet1.xml',shared,HEADER)
            checks=parse_rows(z,'xl/worksheets/sheet2.xml',shared,VERIFY_HEADER)
        need(len(people)==len(checks))
        verification={}
        for uid,method,value in checks:
            need(method==METHOD and uid not in verification)
            unpack(value)
            verification[uid]=value
        result={}
        for uid,key,name,department,role,status,created in people:
            need(re.fullmatch(r'[0-9a-f]{32}',uid))
            need(uid in verification and key not in result)
            need(canonical_user(key)==key and canonical_name(name)==name)
            need(department_input(department)==department and role in ROLES and status in STATES)
            stamp=float(created)
            need(math.isfinite(stamp) and 36526<=stamp<100000)
            result[key]=Person(uid,key,name,department,role,status,round(stamp,9),verification.pop(uid))
        need(not verification)
        return result
    except (ValueError,TypeError,ET.ParseError,KeyError,IndexError,OverflowError,Issue,BadZipFile,RuntimeError,OSError):
        raise Issue(MODEL_ERROR,503) from None


def node_path():
    guesses=[Path.home()/'.cache/codex-runtimes/codex-primary-runtime/dependencies/node']
    if os.environ.get('DNS_IDENTITY_NODE_HOME'):
        guesses.insert(0,Path(os.environ['DNS_IDENTITY_NODE_HOME']))
    pf=Path(os.environ.get('PROGRAMFILES','C:/Program Files'))
    try:guesses.extend(sorted((pf/'WindowsApps').glob('OpenAI.CodexPrimaryRuntime.*/dependencies/node'),reverse=True))
    except OSError:pass
    for base in guesses:
        node=base/'bin'/('node.exe'if os.name=='nt'else'node')
        modules=base/'node_modules'
        if node.is_file() and (modules/'@oai/artifact-tool/package.json').is_file():
            return node,modules
    raise Issue('未找到 Excel 写入组件。请联系维护人员检查本机运行环境。',503)


def export_book(rows,target,work):
    node,packages=node_path()
    # 运行目录只有生成器和包链接，不写账号或原始密码。
    work.mkdir(exist_ok=True)
    need(work.resolve()==work.absolute())
    entry=work/'登记表.mjs'
    dependency=work/'node_modules'
    if not dependency.exists():
        subprocess.run([str(node),'-e',"require('node:fs').symlinkSync(process.argv[1],process.argv[2],'junction')",
                        str(packages),str(dependency)],capture_output=True,timeout=15,check=True,creationflags=HIDDEN)
    need(dependency.resolve()==packages.resolve())
    need(entry.resolve()==entry.absolute())
    shutil.copyfile(HERE/'登记表.mjs',entry)
    body={'people':[r.row() for r in rows], 'verifiers':[[r.uid,METHOD,r.verify] for r in rows],
          'departments':list(DEPARTMENTS),'roles':list(ROLES),'states':list(STATES)}
    opts={k:v for k,v in os.environ.items()if k.upper()in {
        'SYSTEMROOT','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','SYSTEMDRIVE','APPDATA','PATH'}}
    subprocess.run([str(node),str(entry),str(target)],cwd=work,env=opts,
                   input=json.dumps(body,ensure_ascii=False).encode('utf8'),capture_output=True,check=True,
                   timeout=55,creationflags=HIDDEN)


@contextmanager
def exclusive(folder):
    """同一文件跨进程写锁。锁由操作系统管理，进程退出时自动释放。"""
    with _LOCAL_LOCK:
        p=folder/'登记写入.lock'
        need(p.resolve()==p.absolute())
        with p.open('a+b') as fh:
            if os.name=='nt':
                import msvcrt
                if not fh.tell():fh.write(b'0');fh.flush()
                fh.seek(0)
                try:msvcrt.locking(fh.fileno(),msvcrt.LK_LOCK,1)
                except OSError:raise Issue('另一个登记请求正在处理，请稍后重试。',409) from None
            else:
                import fcntl
                fcntl.flock(fh.fileno(),fcntl.LOCK_EX)
            try:yield
            finally:
                if os.name=='nt':
                    fh.seek(0);msvcrt.locking(fh.fileno(),msvcrt.LK_UNLCK,1)
                else:fcntl.flock(fh.fileno(),fcntl.LOCK_UN)


def folder_setup(where):
    root=Path(where).absolute()
    new=not root.exists()
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    need(root.resolve()==root)
    if os.name=='nt' and (new or not any(root.glob('*.xlsx'))):
        # 空目录初始化时设置权限，不能借启动服务改动既有账号目录 ACL。
        cmd='[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'
        sid=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',cmd],capture_output=True,
                           timeout=15,check=True,creationflags=HIDDEN).stdout.strip().decode('ascii')
        need(re.fullmatch(r'S-1-\d+(?:-\d+)+',sid))
        subprocess.run(['icacls.exe',str(root),'/inheritance:r','/grant:r',f'*{sid}:(OI)(CI)F','*S-1-5-18:(OI)(CI)F'],
                       capture_output=True,check=True,timeout=15,creationflags=HIDDEN)
    return root


class ExcelAccounts:
    def __init__(self,folder=PRIVATE):
        self.folder=folder_setup(folder)
        self.file=self.folder/FILENAME
        self.backups=self.folder/'备份'
        self.marker=self.folder/'已初始化'
        with exclusive(self.folder):
            if not self.file.exists():
                # 避免误把文件被移走当成首次使用。
                if self.marker.exists() or self.backups.exists():raise Issue(READ_ERROR,503)
                self._save({},None)
            self.users()
            if not self.marker.exists():self.marker.write_text('DNS identity v1\n',encoding='ascii')

    def _read(self):
        try:
            need(self.file.resolve()==self.file.absolute())
            need(self.file.stat().st_size<=MAX_BOOK)
            return self.file.read_bytes()
        except OSError:raise Issue(READ_ERROR,503)from None

    def users(self):
        return read_book(self._read())

    def _vacant(self):
        if any(self.folder.glob('~$*.xlsx')):raise Issue(LOCK_ERROR,409)

    def _save(self,users,old):
        self._vacant()
        try:
            with tempfile.TemporaryDirectory(dir=self.folder,prefix='写入中_')as td:
                dst=Path(td)/FILENAME
                export_book(list(users.values()),dst,Path(td)/'运行组件')
                new=dst.read_bytes()
                check=read_book(new)
                need(set(check)==set(users))
                for key,r in users.items():
                    actual=check[key]
                    need(abs(actual.registered-r.registered)<.000001 and replace(actual,registered=r.registered)==r)
                self._vacant()
                if old is not None:
                    if self._read()!=old:raise Issue('登记表刚刚更新，请重新提交。',409)
                    self.backups.mkdir(exist_ok=True,mode=0o700)
                    need(self.backups.resolve()==self.backups.absolute())
                    archive=self.backups/('登记前_'+datetime.now(CN_TZ).strftime('%Y%m%d_%H%M%S_%f')+'.xlsx')
                    with archive.open('xb')as out:
                        out.write(old);out.flush();os.fsync(out.fileno())
                    need(archive.read_bytes()==old)
                    if self._read()!=old:raise Issue('登记表刚刚更新，请重新提交。',409)
                elif self.file.exists():raise Issue('登记表已存在，请重新打开。',409)
                with dst.open('r+b')as f:os.fsync(f.fileno())
                os.replace(dst,self.file)
                return check
        except PermissionError:raise Issue(LOCK_ERROR,409)from None
        except (OSError,subprocess.SubprocessError):raise Issue(WRITE_ERROR,503)from None

    def add(self,body):
        key=canonical_user(body.get('account'))
        name=canonical_name(body.get('name'))
        department=department_input(body.get('department'));role=body.get('role')
        if not isinstance(role,str) or role not in ROLES:
            raise Issue('请选择员工或部门主管。', control='role')
        value=verifier(body.get('password'))
        with exclusive(self.folder):
            self._vacant()
            old=self._read()
            users=read_book(old)
            if key in users:raise Issue('这个账号已登记，请直接登录或换一个账号。',409,'account')
            users[key]=Person(uuid.uuid4().hex,key,name,department,role,'启用',serial_date(),value)
            return self._save(users,old)[key]

    def authenticate(self,body):
        name=canonical_user(body.get('account'))
        data=password_input(body.get('password'))
        user=self.users().get(name)
        # 不通过响应时间区分账号是否存在或已停用。
        valid=check_password(data,user.verify if user else 's1$'+'A'*64)
        if not user or not valid or user.state!='启用':
            raise Issue('账号或密码不正确，或账号已停用。请核对后重试。',401)
        return user

    def reset_password(self,account,password):
        key=canonical_user(account)
        value=verifier(password)
        with exclusive(self.folder):
            self._vacant()
            old=self._read();users=read_book(old)
            if key not in users:raise Issue('账号不存在。')
            users[key]=replace(users[key],verify=value)
            self._save(users,old)

    def set_state(self,account,state):
        if state not in STATES:raise ValueError('状态无效')
        key=canonical_user(account)
        with exclusive(self.folder):
            self._vacant()
            old=self._read();users=read_book(old)
            if key not in users:raise Issue('账号不存在。')
            if users[key].state!=state:
                users[key]=replace(users[key],state=state)
                self._save(users,old)

