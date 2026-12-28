from pathlib import Path
import sys,json
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/sys.argv[2];d.mkdir(exist_ok=True)
r=Path(sys.argv[1]).resolve()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel="chrome")
 p=b.new_page(reduced_motion='reduce');p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort());p.set_default_timeout(5000)
 results={}
 for a,k,w,h in [('marketing','P22',390,844),('design','P21',390,844),('index','财报',390,844),('index','海运预报',390,844),('index','岗位薪酬',390,844),('index','P22',390,844),('index','MWC',390,844),('index','P22',1440,900),('index','财报',1280,720),('index','财报',1024,768)]:
  p.set_viewport_size({'width':w,'height':h})
  p.goto((r/(a+'.html')).as_uri(),wait_until='load')
  s=p.locator('#moduleSearch');s.fill(k);p.wait_for_timeout(100)
  s.press('Enter');p.wait_for_load_state('load');p.wait_for_timeout(1400)
  i=a+'_'+k+'_'+str(w)
  results[i]=p.evaluate('''()=>[location.hash,document.activeElement.id,...[...document.querySelectorAll('.workspace-highlight,.workspace-sub-hit,.mast,#workspaceNavigation,#da-view:not([hidden]),#hr-explorer')].map(e=>{
   const b=e.getBoundingClientRect(),t=12+b.top, x=b.x+b.width/2,z=document.elementFromPoint(x,t);return [e.id,e.className,b.top,b.bottom,e.contains(z),z?.className]})]''')
  p.screenshot(path=d/('cross_'+i+'.png'));print(i,results[i],flush=True)
  (d/'cross.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
 b.close()
