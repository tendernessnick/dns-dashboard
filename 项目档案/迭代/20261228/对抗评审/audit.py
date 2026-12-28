from pathlib import Path
from playwright.sync_api import sync_playwright
import re, argparse, json, time
report_dir=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument("root",type=Path)
parser.add_argument("tag",type=str)
parser.add_argument("--pages",action='store_true')
a=parser.parse_args()
assert a.root.is_dir() and (a.root/'index.html').is_file() and re.fullmatch('[a-zA-Z0-9_-]+',a.tag)
save=report_dir/a.tag
save.mkdir(exist_ok=True)
results={}
def note(key,value):
    results[key]=value
    (save/'audit.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    print(key,str(value)[:160],flush=True)
def screen(p,title):
    p.screenshot(path=save/(title+'.png'),timeout=9000)
def page(b,r='index',w=1440,h=900):
    p=b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce')
    p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
    p.set_default_timeout(4000)
    p.goto((a.root/(r+'.html')).resolve().as_uri(),wait_until='load')
    p.wait_for_timeout(300)
    return p
def head(p):
    return p.evaluate(r'''()=>{const controls=[...document.querySelectorAll('a[href],button,input,select,textarea,summary,[role="button"]')].filter(e=>{const r=e.getBoundingClientRect(),x=r.left+.5*r.width,y=r.top+.5*r.height,hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&x>0&&y>0&&x<innerWidth&&y<innerHeight&&getComputedStyle(e).visibility==='visible'&&getComputedStyle(e).opacity!=='0'&&hit&&e.contains(hit)});return {width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,mods:document.querySelectorAll('[data-module-number]').length,visible:controls.length,controls:controls.map(e=>(e.getAttribute('aria-label')||e.placeholder||e.textContent.trim()).replace(/s+/g,' ').slice(0,40))}}''')
def rects(p,css):
    return p.evaluate(r'''(css)=>[...document.querySelectorAll(css)].filter(e=>e.offsetWidth!==0).map(e=>{const r=e.getBoundingClientRect();return {c:e.className,t:e.nodeName==='BUTTON'?e.textContent:'',x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),bot:Math.round(r.bottom),scrollHeight:e.scrollHeight,scrollWidth:e.scrollWidth,scrollTop:e.scrollTop}})''',css)
def probe(p):
    p.keyboard.press('Control+k');s=p.locator('.pal-input');rs={}
    for phrase in ['P21','P22','P23','P24','P25','P51','P53','沪铜','美元','美元指数','美元兑人民币','MWC','广交会','DXY','财报','同行财报','复盘','岗位薪酬','BOSS','M113','M114','M120','M063','M095','海运预报','NOVOO','竞对同业数据','宏观数据']:
        s.fill(phrase);p.wait_for_timeout(90)
        rs[phrase]=p.evaluate(r'''() =>({count:document.querySelectorAll('.pal-item').length,items:[...document.querySelectorAll('.pal-item')].slice(0,3).map(e=>e.innerText.replaceAll('\n','|')), header:document.querySelector('.pal-preview').innerText.slice(0,360)})''')
        if phrase in ['P22','P51','财报','岗位薪酬']:screen(p,'search_'+phrase)
    note('search',rs)
    s.fill('竞对同业数据');p.wait_for_timeout(100)
    for _ in range(17):s.press('ArrowDown')
    note('search_scroll',rects(p,'.pal-list,.pal-item.on'))
    screen(p,'search_17');s.fill('P22');p.wait_for_timeout(120)
    if p.locator('[data-pal-cmp]').count():
        p.locator('[data-pal-cmp]').first.click();p.wait_for_timeout(250);screen(p,'compare_P22')
        note('cmp',p.evaluate(r'''()=>({ticks:[...document.querySelectorAll('dialog[open] .cmp-axis-text')].map(e=>e.textContent),other:document.querySelector('dialog[open]').innerText.replace(document.querySelector('dialog[open] select')?.innerText||'','').slice(-470)})'''))
    p.keyboard.press('Escape');p.wait_for_timeout(180)
def talk(p,w,h):
    p.keyboard.press('Alt+q');p.wait_for_timeout(160)
    screen(p,f'chat_{w}');sel='#daTalkBox textarea'
    p.locator(sel).fill('预测美国扩展坞下一完整月销量');p.locator(sel).press('Enter');p.wait_for_timeout(230)
    screen(p,f'chat_answer_{w}')
    q='#daTalkBox, #daTalkBox :is(.da-talk-top,.da-context,.da-talk-feed,.da-suggestions,.da-compose,textarea,button[type=submit])'
    note(f'chat_{w}',rects(p,q))
    if w==1280:
        qs={}
        for phrase in ['请帮我对比最近的沪铜与美元兑人民币','比较一下沪铜和美元中间价','美元指数','美元中间价','美元指数和人民币中间价各是多少？','欧元区零售','P27 P21','P22呢','美国扩展坞 Anker 和 UGREEN 的销量与销售额？','德国呢？']:
            p.locator(sel).fill(phrase);p.locator(sel).press('Enter');p.wait_for_timeout(70)
            qs[phrase]=p.locator('.da-turn').last.inner_text()
        note('qa',qs)
        p.locator('#daTalkScope').select_option('metrics');p.locator(sel).fill('草稿保留测试')
        p.keyboard.press('Escape');p.wait_for_timeout(150);p.keyboard.press('Alt+q');p.wait_for_timeout(170)
        note('reopen',{'scope':p.locator('#daTalkScope').input_value(),'draft':p.locator(sel).input_value(),'turns':p.locator('.da-turn').count()})
    p.locator('#daTalkScope').select_option('selected');p.wait_for_timeout(170)
    screen(p,f'watch_{w}');note(f'watch_{w}',rects(p,q))
with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True,channel='chrome')
    for name,w,h in [('index',1440,900),('index',1280,720),('index',390,844),('index',375,667),('index',844,390)]+([(r,1366,768) for r in ['marketing','product','design','hr']] if a.pages else []):
        p=page(b,name,w,h)
        key=name+'_'+str(w);note(key,head(p));screen(p,key)
        try:
            if name=='index' and w==1440:probe(p)
            if name=='index' and w!=1440:talk(p,w,h)
        except Exception as e:
            note('error_'+key,str(e)[:420]);screen(p,key+'_error')
        finally:p.close()
    b.close()
