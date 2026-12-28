from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
out=Path(__file__).parent/sys.argv[2];out.mkdir(exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel='chrome')
 page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce')
 page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
 page.goto((Path(sys.argv[1])/'index.html').resolve().as_uri())
 page.wait_for_timeout(500)
 page.keyboard.press('Control+k')
 s=page.locator('.pal-input');data={}
 for phrase in ['M047','P66','P68','M048','M052','P38','P46','P56','P58','P21 P22','USD','人民币','美元','美元汇率','美元指数','安克营收','安克 营收','绿联营收','中国 CPI','欧元','绿联工资','薪资','薪酬','产品验证','招聘','查汇率','铜价','海运','美国扩展坞','安克','P10','P24','P23','M018','M040','DXY','布伦特原油','P36','美国扩展坞 Anker','M113','P001','P2','P20','P66 P68','人民币中间价']:
  s.fill(phrase);page.wait_for_timeout(42)
  data[phrase]=page.evaluate(r'''()=>({count:document.querySelectorAll('.pal-item').length,items:[...document.querySelectorAll('.pal-item')].slice(0,6).map(e=>e.innerText.replaceAll('\n','|')),preview:document.querySelector('.pal-preview').innerText.slice(0,420)})''')
  if phrase in ['P66','P68','P38','P46','P58','P21 P22','P10','P36','P56','人民币']:page.screenshot(path=out/('extra_'+phrase+'.png'))
 print(json.dumps({k:v['items'][:1] for k,v in data.items()},ensure_ascii=False))
 (out/'misc.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
 b.close()

