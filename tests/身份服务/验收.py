"""本机登记服务专项验收，只读正式看板，账号和 Excel 一律在隔离目录创建。"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing,contextmanager
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import sys
import tempfile
import threading
import time
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'身份服务'))
import 账户 as repo
import 服务 as app

PROD=repo.PRIVATE/repo.FILENAME
REPORT={'checks':[],'screens':[],'viewports':[]}
TMP_SECRET=secrets.token_urlsafe(18)

def verify(value,case):
    if not value:raise AssertionError(case)
    REPORT['checks'].append(case)
    print('通过',case,flush=True)

def user(key='audit-user',**changes):
    item={'account':key,'password':TMP_SECRET,'name':'演示用户','role':'员工','department':'市场部'}
    item.update(changes)
    return item

def request(srv,method,path,data=None,session='',origin=None,extra=None):
    c=http.client.HTTPConnection('127.0.0.1',srv.server_port,timeout=65)
    headers={'Host':srv.authority,'Content-Type':'application/json','Origin':origin or srv.origin,
             'X-DNS-Identity':'1','X-DNS-Panel':'1','Cookie':session,**(extra or {})}
    c.request(method,path,body=json.dumps(data,ensure_ascii=False).encode()if data is not None else None,headers=headers)
    with closing(c):
        r=c.getresponse()
        return r.status,r.read(),dict(r.getheaders())

@contextmanager
def serving(store):
    server=app.Gateway(store,0)
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:yield server
    finally:server.shutdown();server.server_close();thread.join(5)

def check_xml(path,n):
    with ZipFile(path)as z:
        assert z.testzip() is None
        for i,letter in [(1,'G'),(2,'C')]:
            root=ET.fromstring(z.read(f'xl/worksheets/sheet{i}.xml'))
            assert not root.findall('.//{*}f')
            assert not [cell for cell in root.findall('.//{*}c') if cell.get('t')=='e']
            for item in ('hyperlinks','printOptions','pageMargins','pageSetup'):
                assert len(root.findall('{*}'+item))<=1
            for view in root.findall('.//{*}sheetView'):
                assert len(view.findall('{*}pane'))==1 and view.find('{*}pane').get('state')=='frozen'
            table=ET.fromstring(z.read(f'xl/tables/table{i}.xml'))
            assert table.find('{*}autoFilter').get('ref')=='A1:'+letter+str(max(n+1,2))
            assert TMP_SECRET.encode() not in z.read(f'xl/worksheets/sheet{i}.xml')
        assert TMP_SECRET.encode()not in z.read('xl/sharedStrings.xml')

def checks(store,where):
    check_xml(store.file,0)
    with serving(store)as g:
        verify(g.server_address[0]=='127.0.0.1','仅监听本机回环地址')
        for ref in ['/board/index.html','/board/marketing.html','/board/product.html','/board/design.html','/board/hr.html','/me']:
            code,b,h=request(g,'GET',ref)
            verify(code==303 and h['Location'].startswith('/login')and not b,'未登录转到登录页 '+ref)
        for ref in ['/board/data.js','/api/status','/api/identity','/board/accounts.xlsx']:
            verify(request(g,'GET',ref)[0]==401,'未登录不发送资料 '+ref)
        for ref in ('/api/interpret','/api/marine'):
            verify(request(g,'POST',ref,{})[0]==401,'未登录不可调用 '+ref)
        verify(request(g,'POST','/api/register',user(),origin='http://localhost:1')[0]==403,'仅接受同源登记')
        verify(request(g,'POST','/api/register',user(),extra={'X-DNS-Identity':''})[0]==403,'拒绝非应用表单')
        verify(request(g,'POST','/api/register',user(role='高层领导'))[0]==400,'职务限定两项')
        verify(request(g,'POST','/api/register',user(department='=SUM(1)'))[0]==400,'拒绝部门公式')
        verify(request(g,'POST','/api/register',user(account='+operator'))[0]==400,'拒绝账号公式')
        verify(request(g,'POST','/api/register',user(name='=SUM(1)'))[0]==400,'拒绝姓名公式')
        verify(request(g,'POST','/api/register',user(password='短'))[0]==400,'密码长度提示')
        verify(request(g,'POST','/api/register',user(extra=True))[0]==400,'拒绝隐式额外字段')
        code,b,h=request(g,'POST','/api/register',user())
        ck=h.get('Set-Cookie','');token=ck.split(';')[0]
        verify(code==201 and 'HttpOnly' in ck and 'SameSite=Strict'in ck and 'no-store'in h.get('Cache-Control',''),'首次注册与私有会话')
        verify(len(store.users())==1 and json.loads(b)['home']=='/board/marketing.html','登记写入与部门默认页')
        verify('verify'not in json.loads(b)and TMP_SECRET.encode()not in b,'前端不接收口令或验证材料')
        verify(request(g,'POST','/api/register',user('AUDIT-USER'))[0]==409,'账号大小写一致去重')
        verify(request(g,'POST','/api/login',dict(account='audit-user',password=secrets.token_urlsafe(16)))[0]==401,'错误密码拒绝')
        verify(request(g,'GET','/board/hr.html',session=token)[0]==200,'员工可查看其他部门')
        verify(request(g,'GET','/board/data.js',session=token)[0]==200,'登录后可加载当前数据')
        for ref in ('/board/manifest.json','/board/users.xlsx','/auth/register.xlsx','/api/users'):
            verify(request(g,'GET',ref,session=token)[0]==404,'登记数据不在静态清单 '+ref)
        code,s,h=request(g,'GET','/board/product.html',session=token)
        verify(code==200 and b"/auth/session.js" in s and b"fetch('/api/interpret',{method:'POST',credentials:'same-origin'" in s,'本机模型使用同源会话')
        verify(json.loads(request(g,'GET','/api/status',session=token)[1])['local'],'模型状态可查')
        with patch.object(app.local,'marine',return_value={'mock':True}):
            verify(json.loads(request(g,'POST','/api/marine',{},token)[1]).get('mock'),'同源海运接口模拟')
        with patch.object(app.local.MODEL,'infer',return_value={'mock':True}):
            verify(json.loads(request(g,'POST','/api/interpret',{'question':'示例','scope':'内部','facts':['示例输入']},token)[1]).get('mock'),'同源模型解读模拟')
        status=request(g,'POST','/api/logout',{},token)
        verify(status[0]==200 and 'Max-Age=0'in status[2]['Set-Cookie']and request(g,'GET','/board/data.js',session=token)[0]==401,'注销后会话失效')
        with ThreadPoolExecutor(max_workers=3)as pool:
            future=[pool.submit(request,g,'POST','/api/register',user(key,department='电商运营部',role='部门主管'))for key in ['manager-a','manager-b','MANAGER-A']]
            codes=sorted(f.result()[0]for f in future)
        verify(codes==[201,201,409]and len(store.users())==3,'并发登记、重复请求无数据丢失')
        verify(len({v.verify for v in store.users().values()})==3,'相同口令具有独立随机盐')
        verify(all('s1$'not in str(v)for v in store.users().values()),'日志表示省略验证资料')
        check_xml(store.file,3);verify(True,'两张表的字段、过滤器、冻结、内容和口令隔离')
        verify(not list(store.folder.glob('写入中_*')),'写入中间目录已移除')
        verify(len(list(store.backups.glob('*.xlsx')))==3 and
               sorted(len(repo.read_book(p.read_bytes()))for p in store.backups.glob('*.xlsx'))==[0,1,2],
               '成功更新前保留可读旧版')
        created=store.add(user('00000001',department='电商运营部'))
        verify(created.account=='00000001' and store.users()['00000001'].department=='电商运营部','数字编号前导零与自填部门')
        verify(created.public()['home']=='/board/index.html','其他部门进入战略看板')
        check_xml(store.file,4)
    store=repo.ExcelAccounts(where)
    with serving(store)as g:
        inp={'account':'audit-user','password':TMP_SECRET}
        verify(request(g,'GET','/api/identity',session=token)[0]==401,'服务重启旧会话失效')
        code,b,h=request(g,'POST','/api/login',inp)
        verify(code==200 and json.loads(b)['role']=='员工','重启后由 Excel 登录')
        sess=h['Set-Cookie'].split(';')[0]
        store.set_state('audit-user','停用')
        verify(request(g,'GET','/api/identity',session=sess)[0]==401 and request(g,'POST','/api/login',inp)[0]==401,'停用即时中止会话并拒绝重登')
        store.set_state('audit-user','启用')
        new=request(g,'POST','/api/login',inp)
        verify(new[0]==200,'启用后可重新登录')
        session=new[2]['Set-Cookie'].split(';')[0]
        fresh=secrets.token_urlsafe(20)
        store.reset_password('audit-user',fresh)
        verify(request(g,'GET','/api/identity',session=session)[0]==401,'维护端重置后旧会话失效')
        verify(request(g,'POST','/api/login',inp)[0]==401,'维护端重置后旧密码失效')
        inp['password']=fresh
        updated=request(g,'POST','/api/login',inp)
        verify(updated[0]==200,'可通过新密码重新登录')
        session=updated[2]['Set-Cookie'].split(';')[0]
        with patch.object(app.time,'monotonic',return_value=time.monotonic()+app.MAX_AGE+1):
            verify(g.sessions.get(session.split('=',1)[1])is None,'会话到期后强制重新登录')
        raw=store.file.read_bytes()
        try:
            store.file.write_bytes(b'corrupt workbook in isolated test')
            verify(request(g,'POST','/api/login',inp)[0]==503,'损坏登记表禁止登录')
            verify(request(g,'POST','/api/register',user('hold-user'))[0]==503,'损坏登记表拒绝写入')
        finally:store.file.write_bytes(raw)
        lock=store.folder/'~$用户登记.xlsx'
        lock.touch()
        try:verify(request(g,'POST','/api/register',user('hold-user'))[0]==409,'表格占用提示')
        finally:lock.unlink()
        with patch.object(repo,'export_book',side_effect=OSError()):
            verify(request(g,'POST','/api/register',user('hold-user'))[0]==503,'导出失败时不替换原件')
        verify(store.file.read_bytes()==raw,'错误与冲突均保留原件')
        for _ in range(app.ACCOUNT_LIMIT):g.sessions.throttle(('test','throttle'))
        try:g.sessions.throttle(('test','throttle'))
        except repo.Issue as e:verify(e.status==429,'短时连续失败限制')
        else:raise AssertionError('未限制连续请求')

def browser(store,output):
    from playwright.sync_api import sync_playwright
    with serving(store)as g,sync_playwright()as pw:
        browser=pw.chromium.launch(headless=True,channel='chrome')
        ctx=browser.new_context(viewport={'width':1440,'height':900},locale='zh-CN',reduced_motion='reduce')
        external=[];errors=[]
        def intercept(route):
            if route.request.url.startswith(g.origin+'/'):route.continue_()
            else:external.append(route.request.url.split('/')[2]);route.abort()
        ctx.route('**/*',intercept)
        p=ctx.new_page();p.set_default_timeout(14000)
        p.on('pageerror',lambda e:errors.append(str(e)[:100]))
        def shot(name):
            p.screenshot(path=output/(name+'.png'),animations='disabled',full_page=False)
            REPORT['screens'].append(name)
        def layout(which,w,h):
            p.set_viewport_size({'width':w,'height':h});p.wait_for_timeout(180)
            brief=p.evaluate("""()=>{let vis=[],all=['.dns-current>summary','#themeToggle','#daTalk','#moduleSearch'];for(let k of all){let n=document.querySelector(k);if(!n)continue;let r=n.getBoundingClientRect();vis.push([k,r.x,r.right,r.y,r.bottom,!!n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))])}
              return {overflow:document.documentElement.scrollWidth-innerWidth,visible:vis}}""")
            REPORT['viewports'].append({'page':which,'width':w,'height':h,**brief})
            ordered=sorted(brief['visible'],key=lambda r:r[1])
            separated=all(b[1]-a[2]>=2 for a,b in zip(ordered,ordered[1:]))
            verify(separated and brief['overflow']<=1 and all(v[1]>=-1 and v[2]<=w+1 and v[-1] for v in brief['visible']),which+' '+str(w)+' 宽度、顶栏间距及操作')
        p.goto(g.origin+'/');p.locator('#gate').wait_for();shot('登录')
        for w,h in [(320,645),(390,844),(768,1024),(1366,768)]:layout('登录',w,h)
        p.locator('#switch').click();p.wait_for_url('**/register');p.locator('#personal').wait_for()
        layout('注册',1440,932);shot('注册')
        for w,h in [(320,640),(375,667),(390,844)]:
            layout('注册',w,h)
            if w==390:shot('手机注册')
        p.locator('[name=account]').fill('demo-coordinator')
        p.locator('[name=name]').fill('演示用户')
        p.locator('[name=department]').select_option('其他部门')
        verify(p.locator('[name=otherDepartment]').is_visible(),'可填写其他部门')
        p.locator('[name=department]').select_option('市场部')
        p.get_by_label('部门主管',exact=True).check()
        p.locator('[name=password]').fill(TMP_SECRET)
        p.locator('[name=confirm]').fill(TMP_SECRET+'a')
        p.locator('#submit').click()
        verify('不一致' in p.locator('#warning').inner_text(),'两次密码不一致提示')
        p.locator('[name=confirm]').fill(TMP_SECRET);p.locator('#submit').click()
        p.wait_for_url('**/board/marketing.html',timeout=60000)
        p.locator('#daTalk').wait_for()
        verify(p.evaluate("PAGE_INFO.id==='marketing'"),'注册进入本部门首页')
        for w,h in [(320,640),(375,667),(390,844),(610,790),(768,1024),(844,390),(1040,760),(1041,720),(1120,730),(1191,780),(1279,740),(1280,800),(1440,900)]:
            layout('看板',w,h)
            if w in (1440,390,320):
                p.locator('.dns-current summary').click();p.locator('.dns-current strong').filter(has_text='演示用户').wait_for()
                p.wait_for_timeout(120);shot('账户菜单-'+str(w))
                p.locator('.dns-current summary').click()
        p.locator('#moduleSearch').fill('岗位薪酬');p.locator('#moduleSearch').press('Enter')
        p.wait_for_url('**/board/hr.html*',timeout=18000)
        p.locator('#hr-explorer').wait_for()
        verify(p.evaluate("PAGE_INFO.id==='hr'"),'跨部门检索与自报主管权限无关')
        p.locator('#daTalk').click()
        p.locator('#daTalkBox textarea').wait_for()
        if p.locator('#daAIEnabled').is_checked():p.locator('#daAIEnabled').uncheck()
        p.locator('#daTalkBox textarea').fill('美元指数')
        p.locator('#daTalkBox textarea').press('Enter')
        p.locator('.da-turn .da-reply').first.wait_for()
        verify('美元指数'in p.locator('.da-turn .da-reply').first.inner_text(),'本机查数可用')
        p.keyboard.press('Escape')
        p.locator('.dns-current>summary').click();p.locator('.dns-current a').click()
        p.locator('#profile').wait_for();shot('个人信息')
        verify('市场部'in p.locator('#profile').inner_text()and '部门主管'in p.locator('#profile').inner_text(),'个人信息显示登记值')
        p.locator('#home').click();p.wait_for_url('**/board/hr.html*')
        verify('#hr-explorer'in p.url,'保留返回定位')
        second=ctx.new_page();second.goto(g.origin+'/board/design.html');second.locator('#daTalk').wait_for()
        p.locator('.dns-current>summary').click();p.locator('.dns-current button').click()
        p.wait_for_url('**/login*');second.wait_for_url('**/login*')
        verify(not p.locator('#dns-dash').count() and not second.locator('#dns-dash').count(),'退出后同时关闭其他页面的会话')
        p.goto(g.origin+'/board/product.html#module-M114');p.locator('#gate').wait_for()
        p.locator('[name=account]').fill('DEMO-COORDINATOR');p.locator('[name=password]').fill(TMP_SECRET)
        p.locator('#submit').click();p.wait_for_url('**/board/product.html#module-M114')
        p.locator('[data-module-number="M114"].workspace-highlight').wait_for()
        verify(p.evaluate("PAGE_INFO.id==='product'"),'受保护的部门链接登录后回到原卡')
        p.locator('.dns-current>summary').click();p.locator('.dns-current a').click()
        p.locator('#logout').click();p.wait_for_url('**/login*')
        p.locator('#gate').wait_for();verify(p.locator('#gate').is_visible(),'从个人信息正常退出')
        verify(not external,'本机测试无外部请求')
        verify(not errors,'无浏览器脚本错误')
        browser.close()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--only',choices=['all','browser','data'],default='all')
    args=parser.parse_args()
    output=ROOT/'._pipeline/qa/access-20261228'/('验证-'+time.strftime('%Y%m%d-%H%M%S'))
    output.mkdir(exist_ok=False,parents=True)
    before=PROD.read_bytes()if PROD.exists()else None
    try:
        with tempfile.TemporaryDirectory(dir=output,prefix='隔离_')as td:
            where=Path(td)/'私有'
            print('记录目录',output,flush=True)
            store=repo.ExcelAccounts(where)
            if args.only!='browser':checks(store,where)
            if args.only!='data':browser(store,output)
        after=PROD.read_bytes()if PROD.exists()else None
        verify(before==after,'测试未修改正式账号表')
        REPORT['passed']=True
    finally:
        (output/'结果.json').write_text(json.dumps(REPORT,ensure_ascii=False,indent=2),encoding='utf8')
    print('共通过',len(REPORT['checks']),'项。')

if __name__=='__main__':main()
