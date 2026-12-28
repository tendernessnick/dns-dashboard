from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
root=Path(sys.argv[1]).resolve()
d=Path(__file__).parent/sys.argv[2];d.mkdir(exist_ok=True)
result={}
def save(key,v):
 result[key]=v;(d/'matrix.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
 print(key,str(v)[:390],flush=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel='chrome')
 p=b.new_page(viewport={'width':1440,'height':900},offline=True,reduced_motion='reduce')
 p.route("http://**/*",lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
 p.set_default_timeout(7000)
 for name in ['index','hr','marketing','product','design']:
  p.goto((root/(name+'.html')).as_uri());p.wait_for_selector('#daTalk')
  save('number_'+name,p.evaluate("""()=>{const w=DNSWorkspace,list=w.entries,missing=[],extra=[],misplaced=[];
   for (const e of list){const h=w.find(e.number);if(!h.some(x=>x.card===e.card))missing.push(e.number);
    for(const pid of e.pids){
     let code=w.find(pid);if(!code.some(x=>x.card===e.card&&x.pid===pid.toUpperCase()))misplaced.push([e.number,pid]);
    }
   }
   const info=JSON.parse(document.querySelector('#da-data').textContent);
   for(const id of Object.keys(info.directory.locations)){const q=w.find(id);if(q.length!==1||q[0].number!==id)extra.push(id)}
   return {total:list.length,missing,extra,misplaced};}"""))
  for w in [320,360,390,740,768,820,1024,1040,1041,1100,1279,1280,1366,1440]:
   p.set_viewport_size({'width':w,'height':720});p.wait_for_timeout(60)
   state=p.evaluate("""()=>{let q=s=>document.querySelector(s),s=q('.mast'),d=q('.workspace-stage'),m=q('#moduleSearch'),a=q('#daTalk'),b=q('.department-links');
   const nav=q('#workspaceNavigation');
   return [document.documentElement.scrollWidth-innerWidth,Math.round(s.getBoundingClientRect().height),Math.round(nav.getBoundingClientRect().height),m.clientWidth,a.getBoundingClientRect().right,b.clientWidth,Math.round(d.getBoundingClientRect().width),q('.desk-readings')?.scrollWidth-q('.desk-readings')?.clientWidth||0,Array.from(document.querySelectorAll('.desk-reading')).map(n=>n.scrollWidth-n.clientWidth)]}""")
   result[name+'_'+str(w)]=state
   if w in [320,1041,1280]:p.screenshot(path=d/(name+'_'+str(w)+'.png'),animations='disabled')
  save('last_'+name,result[name+'_1440'])
 b.close()
