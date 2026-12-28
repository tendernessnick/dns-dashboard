from pathlib import Path
import json,sys
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/sys.argv[2];d.mkdir(exist_ok=True)
r=Path(sys.argv[1]).resolve()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel="chrome")
 p=b.new_page(reduced_motion='reduce',viewport={'width':1366,'height':768});p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort());p.set_default_timeout(5000)
 p.goto((r/'index.html').as_uri(),wait_until='load')
 p.wait_for_timeout(150)
 data={'source':p.evaluate("""()=>['P66','P68','P38','P46','P56','P58','P78','P51','P53'].map(p=>[p,DDATA[p]?.cols,DDATA[p]?.rows?.slice(-2),DDATA._freshness[p]?.freshness_status,DDATA._freshness[p]?.verification_status,DDATA._freshness[p]?.retained_previous,TOPS?.[p]?.sample_stats])""")}
 p.locator('#daTalk').click()
 for phrase in ['P66','P68','M047','M048','P38','P46','P56','P58','M041','P78','P51','P53','P22 P21','P21和P27和P37','P27和不存在的P888','美国CPI和中国CPI','在岸人民币','离岸人民币','美元兑离岸人民币','沪铜和美元','黄金与沪铜','绿联营收']:
  s=p.locator('#daTalkBox textarea');s.fill(phrase);s.press('Enter');p.wait_for_timeout(35)
  data[phrase]=p.locator('.da-turn').last.inner_text()
  if phrase in ['P66','P68','P56','P78','美国CPI和中国CPI']:p.screenshot(path=d/('ask_'+phrase+'.png'))
 (d/'query.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
 print(json.dumps(data,ensure_ascii=False)[:2856])
 b.close()
