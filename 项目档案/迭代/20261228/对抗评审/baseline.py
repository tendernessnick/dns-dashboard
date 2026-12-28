from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
out=Path(__file__).resolve().parent
base=Path.cwd()/'发布产物'/'releases'/'20261228T041417Z-665bfcb50f65'
def inspect_dashboard(p):
    return p.evaluate('''() => {const rect=e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(i=>Math.round(i))};return {width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight, text:document.body.innerText.slice(0,1450), navs:[...document.querySelectorAll('input,textarea,select,button,a,[role="button"],summary')].filter(e=>e.offsetWidth&&e.offsetHeight&&e.getBoundingClientRect().y<innerHeight&&e.getBoundingClientRect().bottom>0).map(e=>[e.id||e.className,e.placeholder||e.textContent.trim().slice(0,35),rect(e)]),mods:document.querySelectorAll('[data-module-number]').length}}''')
def chat(p,name):
    p.keyboard.press('Alt+q');p.wait_for_timeout(220)
    p.screenshot(path=out/(name+'_chat.png'))
    return p.evaluate('''() => {const rect=e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(i=>Math.round(i))};return {text:document.querySelector('dialog[open]')?.innerText.slice(0,800),controls:[...document.querySelectorAll('dialog[open],dialog[open] :is(.da-talk-top,.da-context,.da-talk-feed,.da-suggestions,.da-compose,textarea,button)')].filter(e=>e.offsetWidth&&e.offsetHeight).map(e=>[e.className,e.tagName=='BUTTON'?e.textContent.slice(0,20):'',rect(e)])}}''')
def run():
    with sync_playwright() as pw:
        b=pw.chromium.launch(headless=True, channel='chrome')
        for w,h,file in [(1440,900,'index'),(390,844,'index'),(1366,768,'marketing'),(1366,768,'product'),(1366,768,'design'),(1366,768,'hr'),(375,667,'hr'),(1280,720,'index')]:
            p=b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce')
            p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
            name='baseline_'+str(w)+'_'+file
            p.goto((base/(file+'.html')).as_uri(),wait_until='load');p.wait_for_timeout(350)
            p.screenshot(path=out/(name+'.png'));v=inspect_dashboard(p)
            if file=='index' or w<600: v['chat']=chat(p,name)
            (out/(name+'.json')).write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
            print(name,v['width'],v['height'],len(v['navs']),v['mods'],v.get('chat',{}).get('controls',[])[:4],flush=True)
            p.close()
        b.close()
if __name__=='__main__':run()

