from pathlib import Path
from playwright.sync_api import sync_playwright
from contextlib import contextmanager
import json,sys,traceback
board=Path(sys.argv[1]).resolve()
out=Path(__file__).parent/sys.argv[2];out.mkdir(exist_ok=True)
doc={};errors=[]
def save(k,v):
 doc[k]=v
 (out/'round3.json').write_text(json.dumps(doc,ensure_ascii=False,indent=2),encoding='utf8')
 print(k,str(v)[:190],flush=True)
def snap(k):p.screenshot(path=out/(k+'.png'),animations="disabled")
@contextmanager
def test(k):
 try:yield
 except Exception as e:
  save('err_'+k,traceback.format_exc()[-1100:])
  snap('err_'+k)
def goto(n='index',w=1440,h=900,hash=''):
 p.set_viewport_size({'width':w,'height':h})
 p.goto((board/(n+'.html')).as_uri()+hash,wait_until='load')
 if n=='数据看板-单文件版':
  return frame('strategy')
 p.locator('#daTalk').wait_for()
 p.wait_for_timeout(200)
 return p
def frame(page):
 p.wait_for_function('v=>document.querySelector("iframe")?.contentWindow?.PAGE_INFO?.id===v&&document.querySelector("iframe")?.contentDocument?.querySelector("#daTalk")',arg=page,timeout=12500)
 p.wait_for_timeout(550)
 return p.frames[1]
def jump(f,query):
 s=f.locator('#moduleSearch')
 s.fill(query);p.wait_for_timeout(60)
 r=f.locator('.workspace-search-result').all_inner_texts()
 s.press('Enter')
 return r
def geo(f,selector):
 return f.eval_on_selector_all(selector,"els=>els.filter(e=>e.offsetWidth&&e.offsetHeight).map(e=>{let b=e.getBoundingClientRect(),x=b.left+b.width/2,y=Math.min(b.bottom-1,b.top+15);return [e.id,e.className,e.dataset.moduleNumber,e.dataset.k,Math.round(b.top),Math.round(b.bottom),e.contains(document.elementFromPoint(x,y))]})")
def ask(f,text=''):
 i=f.locator('#daTalkBox textarea')
 if text:i.fill(text)
 i.press('Enter');p.wait_for_timeout(140)
 return f.locator('.da-turn').last.inner_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel="chrome")
 p=b.new_page(reduced_motion='reduce',offline=True);p.set_default_timeout(4000)
 p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
 p.on('pageerror',lambda e:errors.append(str(e)))
 if 'search' in sys.argv:
  for w,h in [(1440,900),(390,844),(320,640)]:
   with test('cn'+str(w)):
    f=goto('index',w,h)
    f.locator('#moduleSearch').fill('美元指数');p.wait_for_timeout(90)
    save('cn'+str(w),f.locator('.workspace-search-result').all_inner_texts())
    snap('top_dxy_'+str(w));f.locator('#moduleSearch').press('Enter');p.wait_for_timeout(450)
    save('selected_cn'+str(w),geo(f,'.workspace-sub-hit,.mast,#workspaceNavigation'))
    snap('jump_dxy_'+str(w));p.keyboard.press('Control+k');f.locator('.pal-input').fill('美元指数');p.wait_for_timeout(120);snap('ctrl_dxy_'+str(w))
    p.keyboard.press('Escape')
  with test('keyboard'):
   f=goto('index',390,844)
   f.locator('#moduleSearch').focus();p.wait_for_timeout(100);snap('empty_narrow')
   f.locator('.workspace-browse button').nth(4).click();p.wait_for_timeout(100);snap('category_narrow')
   save('browse_cat',{'count':f.locator('.workspace-search-result').count(),'focus':f.evaluate('document.activeElement.id'),'value':f.locator('#moduleSearch').input_value()})
   f.locator('#moduleSearch').fill('P22');f.locator('#moduleSearch').press('Tab');p.wait_for_timeout(100);save('tab',f.evaluate('document.activeElement.outerHTML.slice(0,350)'))
  with test('filtersearch'):
   f=goto('index')
   for phrase in ['美国扩展坞 Anker','德国扩展坞 UGREEN','英国扩展坞','日本扩展坞','美国站扩展坞Anker','安克扩展坞','德国充电宝 Anker','美国手机充电器 Anker','法国扩展坞 Anker','深圳 产品经理 薪酬','安克薪酬','产品验证','同款降价','美元兑人民币','美元指数','DXY','美元指数DXY','USD/CNY','欧元兑人民币','美元兑离岸人民币','美指','Qi2','P22 P24','季报','航运','绿联科技','招聘','P22汇率']:
    f.locator('#moduleSearch').fill(phrase)
    save('search_'+phrase,f.locator('.workspace-search-result').all_inner_texts()[:4])
 if 'single' in sys.argv:
  for w,h in [(390,844),(1440,900)]:
   with test('single'+str(w)):
    f=goto('数据看板-单文件版',w,h)
    f.locator('#themeToggle').click();p.wait_for_timeout(100)
    for query,target in [('M113','marketing'),('M115','design'),('P22','strategy'),('岗位薪酬','hr'),('M117','product'),('历史 JD','hr'),('P51','strategy')]:
     result=jump(f,query);f=frame(target)
     info=f.evaluate('()=>({id:PAGE_INFO.id,focus:document.activeElement.id,attr:document.documentElement.dataset.boardFocus,theme:document.querySelector("#dns-dash").dataset.theme,sw:document.documentElement.scrollWidth,w:innerWidth,bp:document.querySelector(".bp-tab[aria-pressed=true]")?.dataset.bpView})')
     save('solo_'+str(w)+'_'+query,[p.url.split('#')[-1],result[:1],info,geo(f,'.workspace-highlight,.workspace-sub-hit,#hr-explorer,.mast,#workspaceNavigation')])
     if w==390:snap('solo_'+query)
    for idx,target in enumerate(['hr','product','hr','strategy','design','marketing','strategy']):
     p.go_back(wait_until='domcontentloaded');p.wait_for_timeout(100);p.wait_for_function('()=>{let d=document.querySelector("iframe")?.contentWindow;let id=new URLSearchParams(location.hash.slice(1)).get("page")||"strategy";return d?.PAGE_INFO?.id===id&&d?.document.querySelector("#daTalk")}',timeout=12000);p.wait_for_timeout(450)
     f=p.frames[1]
     save('back_'+str(w)+'_'+str(idx),[target,p.url.split('#')[-1][-80:],f.evaluate('()=>[PAGE_INFO.id,document.activeElement.id,document.documentElement.dataset.boardFocus]'),geo(f,'.workspace-highlight,.workspace-sub-hit,#hr-explorer')])
 if 'brand' in sys.argv:
  with test('brands'):
   f=goto('index')
   for market,sub,brand,other in [('US','dock','Anker','ugreen'),('DE','dock','UGREEN','anker'),('US','dock','Selore&S-Global',''),('US','dock','NOVOO',''),('US','dock','WAVLINK',''),('US','dock','Dell',''),('US','dock','B0FCLC1RMM',''),('JP','dock','Anker',''),('DE','dock','UGREEN',''),('US','dock','Anker','novoo')]:
    f.locator('#rv-site').select_option(market)
    f.locator('#rv-sub').select_option(sub)
    f.locator('#rv-find').fill(brand)
    if not f.locator('.rv-ask').count():
     save('missing_'+market+brand,f.locator('.rv-body').inner_text()[:130]);continue
    if other:f.locator('#rv-vs').select_option(other)
    dims=f.evaluate('''()=>[document.querySelector(".rv-shell").dataset.node,document.querySelector(".rv-body").dataset.brand,document.querySelector(".rv-body").dataset.compare,[...document.querySelectorAll(".rv-detail .rv-measure strong")].map(n=>n.innerText),document.querySelector(".rv-actions")?.innerText]''')
    f.locator('.rv-ask').click();field=f.locator('#daTalkBox textarea');prompt=field.input_value()
    answer=ask(f);save('ask_'+market+'_'+brand+'_'+other,[dims,prompt,answer[:990]])
    if brand in ['Selore&S-Global','NOVOO','B0FCLC1RMM'] or market=='DE':snap('pair_'+market+'_'+brand)
    p.keyboard.press('Escape');p.wait_for_timeout(80)
  with test('mobile_filters'):
   for n in ['marketing','index']:
    f=goto(n,375,667)
    f.locator('.rv-edit-filters').click();f.locator('#rv-site').select_option('DE');f.locator('#rv-find').fill('UGREEN')
    f.locator('.rv-edit-filters').click();f.locator('.rv-ask').click();answer=ask(f)
    save('mobile_filter_'+n,[answer[:400],geo(f,'.da-talk-feed,.da-compose,.da-context,#daTalkBox')]);snap('mobile_filter_'+n)
    p.keyboard.press('Escape');p.wait_for_timeout(100)
    save('mobile_focus_'+n,f.evaluate('()=>[document.activeElement.className,document.activeElement.getBoundingClientRect().top]'))
   f=goto('index',320,568);f.locator('#daTalk').click();f.locator('#daTalkScope').select_option('selected')
   f.locator('.da-watch-items input[value=P22]').check()
   save('mini_selected',geo(f,'.da-talk-feed,.da-context,.da-compose,.da-watch-tags button,.da-compose button[type=submit]'));snap('mini_selected')
   f.locator('.da-watch-tags button').last.click();p.wait_for_timeout(200);save('mini_result',geo(f,'.da-talk-feed,.da-context,.da-compose,.da-watch-tags button,.da-compose button[type=submit]'));snap('mini_result')
 save('errors',errors);b.close()
