from baseline import *
from contextlib import contextmanager
@contextmanager
def browser_context():
    with sync_playwright() as pw:
        b=pw.chromium.launch(headless=True,channel='chrome')
        try:yield b
        finally:b.close()
def page(b,r='index',w=1440,h=900):
    p=b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce')
    p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
    p.set_default_timeout(3500)
    p.goto((base/(r+'.html')).as_uri(),wait_until='load')
    p.wait_for_timeout(350)
    return p
def snapshot(p,name):p.screenshot(path=out/('baseline_'+name+'.png'))
def seq(b):
    p=page(b)
    p.keyboard.press('Control+k')
    s=p.locator('.pal-input');result={}
    for phrase in ['铜','沪铜','美元','美元兑人民币','公司','安克','财报','复盘','岗位薪酬','BOSS','M113','M114','M120','P36','M063','M095','海运预报','海运','运价','NOVOO','竞品','竞对同业数据','大宗商品数据','行业数据','宏观数据','P83','P2','P11','P51','M040','M005']:
        s.fill(phrase)
        result[phrase]=p.evaluate(r'''() =>({items:[...document.querySelectorAll('.pal-item')].map(e=>e.innerText.replaceAll('\n','|')), header:document.querySelector('.pal-preview').innerText.slice(0,360)})''')
        print(phrase,len(result[phrase]['items']),result[phrase]['items'][:2],flush=True)
        if phrase in ['财报','沪铜','M063','M113','P36','P83','M005']:snapshot(p,'search_'+phrase)
    (out/'baseline_search.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    s.fill('沪铜');s.press('Enter');p.wait_for_timeout(350);snapshot(p,'after_沪铜')
    p.keyboard.press('Escape');p.keyboard.press('Alt+q');qa={}
    for phrase in ['美国扩展坞 Anker 和 UGREEN 的销量与销售额？','德国呢？','请帮我对比最近的沪铜与美元兑人民币','当前美国站 NOVOO 扩展坞的份额是多少？','奥海半年报增收后利润也涨了吗？','预测美国扩展坞下一完整月销量','本部门有哪些经营核查事项？']:
        p.locator('#daTalkBox textarea').fill(phrase);p.locator('#daTalkBox textarea').press('Enter')
        p.wait_for_timeout(100)
        qa[phrase]=p.locator('.da-turn').last.inner_text()
        print(phrase,qa[phrase][:105],flush=True)
        if '预测美国' in phrase:snapshot(p,'chat_predict')
    (out/'baseline_answers.json').write_text(json.dumps(qa,ensure_ascii=False,indent=2),encoding='utf-8')
    p.close()
    for w,h in [(375,667),(320,568),(844,390),(1280,720)]:
        p=page(b,w=w,h=h);p.keyboard.press('Alt+q')
        p.locator('#daTalkBox textarea').fill('预测美国扩展坞下一完整月销量');p.locator('#daTalkBox textarea').press('Enter')
        p.wait_for_timeout(180);snapshot(p,f'chat_predict_{w}')
        print(w, p.evaluate(r'''()=>[...document.querySelectorAll('dialog[open] :is(.da-talk-feed,.da-compose,.da-suggestions,.da-context,textarea,button[type=submit])')].filter(e=>e.offsetWidth).map(e=>[e.className,e.getBoundingClientRect().y,e.offsetHeight,e.scrollHeight,e.offsetWidth,e.scrollWidth])'''),flush=True)
        p.close()
if __name__=='__main__':
    with browser_context() as b:seq(b)

