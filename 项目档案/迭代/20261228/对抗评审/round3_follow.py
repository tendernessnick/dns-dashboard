from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
d=Path(__file__).parent/sys.argv[2];d.mkdir(exist_ok=True)
res={}
def add(k,v):
 res[k]=v;(d/'follow.json').write_text(json.dumps(res,ensure_ascii=False,indent=2),encoding='utf8')
 print(k,str(v)[:142],flush=True)
def snap(name):p.screenshot(path=d/(name+'.png'),animations='disabled')
def ask(q):
 i=p.locator('#daTalkBox textarea');i.fill(q);i.press('Enter');p.wait_for_timeout(90)
 return p.locator('#daTalkBox .da-turn').last.inner_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel='chrome')
 p=b.new_page(offline=True,reduced_motion='reduce',viewport={'width':1440,'height':960})
 p.set_default_timeout(5000)
 p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
 p.goto((Path(sys.argv[1]).resolve()/'marketing.html').as_uri());p.wait_for_selector('#daTalk')
 p.locator('#rv-site').select_option('DE');p.locator('#rv-find').fill('UGREEN');p.locator('#rv-vs').select_option('anker')
 for idx,prompt in enumerate(['美国呢？','那日本呢？','同样看美国站','换成美国','美国扩展坞呢？','同款有几款？','上面的数据是哪个日期的？','这组数据的来源呢？','为什么差这么多？','只看销量','绿联呢？','哪个品牌卖得更多？','看看同款','P21']):
  p.locator('.rv-ask').click()
  initial=p.locator('#daTalkBox textarea').input_value();first=ask(initial)
  if idx==0:snap('de_pair')
  nxt=ask(prompt);add(prompt,[first,nxt])
  if idx in (0,2,5,6,8,11,12):snap('follow_'+str(idx))
  p.get_by_text('清空对话',exact=True).click();p.keyboard.press('Escape');p.wait_for_timeout(80)
 b.close()
