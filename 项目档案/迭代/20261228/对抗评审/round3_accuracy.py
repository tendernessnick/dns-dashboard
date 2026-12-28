from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json
folder=Path(__file__).parent/sys.argv[2]
folder.mkdir(exist_ok=True)
data={}
def save(k,value):
 data[k]=value;(folder/'accuracy.json').write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf8')
 print(k,str(value)[:236],flush=True)
def snap(k):p.screenshot(path=folder/(k+'.png'),animations='disabled')
def answer(q):
 field=p.locator('#daTalkBox textarea');field.fill(q);field.press('Enter');p.wait_for_timeout(100);return p.locator('.da-turn').last.inner_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,channel='chrome')
 p=b.new_page(viewport={'width':1440,'height':960},offline=True,reduced_motion='reduce')
 p.set_default_timeout(5000)
 p.route("http://**/*",lambda r:r.abort());p.route("https://**/*",lambda r:r.abort())
 p.goto((Path(sys.argv[1]).resolve()/'marketing.html').as_uri());p.wait_for_selector('#daTalk')
 save('zero',p.evaluate("""()=>{let rows=DDATA._rivals.nodes.flatMap(z=>z.rows.map(r=>[z.site,z.sub,r[0],r[3],DNSRivals.productName(r,z)])).filter(r=>/(?:^|\\s)0 (口|合)/.test(r[4]));return {n:rows.length, examples:rows.slice(0,15)}}"""))
 for code in ['B0BTD871Y3','B0FCLC1RMM','B0DXJQT19B']:
  p.locator('#rv-find').fill(code);p.wait_for_timeout(100)
  raw=p.evaluate("a=>DDATA._rivals.nodes.find(z=>z.site==='US'&&z.sub==='dock').rows.find(r=>r[0]===a).slice(0,10)",code)
  p.locator('.rv-ask').evaluate('n=>n.scrollIntoView({block:"center"})');p.wait_for_timeout(115)
  save('detail_'+code,[raw,p.locator('.rv-item').count(),p.locator('.rv-item').first.inner_text()[:720],p.locator('.rv-ask').inner_text()])
  snap('detail_'+code)
  p.locator('.rv-ask').click();prompt=p.locator('#daTalkBox textarea').input_value();ans=answer(prompt)
  snap('by_brand_'+code)
  all_ans=answer(code+' 的月销量和销售额')
  save('analytic_'+code,[prompt,ans,all_ans]);snap('by_asin_'+code)
  p.keyboard.press('Escape');p.wait_for_timeout(100)
 p.locator('#rv-find').fill('Anker');p.locator('#rv-filter').select_option('match')
 save('matched',p.locator('.rv-actions').inner_text()[:110])
 p.locator('.rv-ask').click();prompt=p.locator('#daTalkBox textarea').input_value()
 save('matched_reply',[prompt,answer(prompt)])
 p.keyboard.press('Escape');p.wait_for_timeout(100)
 p.locator('#rv-find').fill('')
 p.locator('#rv-site').select_option('DE')
 p.locator('#rv-find').fill('UGREEN')
 p.locator('#rv-vs').select_option('anker')
 p.locator('.rv-ask').click();prompt=p.locator('#daTalkBox textarea').input_value()
 save('fresh_DE',answer(prompt))
 for q in ['美国呢？','日本呢？','改成美国再看一遍','德国这两个品牌同款有变化吗？','为什么差这么多？','上面的数据是哪个日期的？']:
  save('follow_'+q,answer(q))
 b.close()
