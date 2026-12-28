from tasks import *
with browser_context() as b:
    p=page(b)
    p.keyboard.press('Control+k');s=p.locator('.pal-input')
    result={}
    for phrase in ['P21','P22','P23','P24','P25','P26','P27','P50','P51','P53','P35','P36','P22 P21','汇率','DXY','USDCNH','欧元','美元指数','欧元汇率','CES','MWC','广交会','美元中间价','同行财报','岗位','薪酬','人力','美国','五家公司','上新','安克 上新','有线耳机','价格带','销量预测']:
        s.fill(phrase)
        result[phrase]=p.evaluate(r'''() =>({items:[...document.querySelectorAll('.pal-item')].map(e=>e.innerText.replaceAll('\n','|')), header:document.querySelector('.pal-preview').innerText.slice(0,360)})''')
        if phrase in ['P22','P51','汇率','美元','岗位']:snapshot(p,'search_'+phrase)
    (out/'baseline_moresearch.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print({k:v['header'][:74] for k,v in result.items() if k.startswith('P')},flush=True)
    s.press('Escape')
    cards=p.evaluate(r'''()=> [...document.querySelectorAll('[data-module-number]')].map(e=>[e.dataset.moduleNumber,e.dataset.sourcePids,e.getAttribute('data-k'),(e.innerText||'').slice(0,280),e.getAttribute('data-card-kind')])''')
    (out/'baseline_modules.json').write_text(json.dumps(cards,ensure_ascii=False,indent=2),encoding='utf-8')
    p.keyboard.press('Alt+q');qa={}
    for phrase in ['美元兑人民币最近一次中间价？','美元兑人民币','美元中间价','汇率','请帮我对比最近的沪铜与美元兑人民币','比较一下沪铜和美元中间价','P27 P21','P22呢','现在哪些数据过期了','美元指数和人民币中间价各是多少？','美国笔记本扩展坞中，NOVOO与Anker销量相差多少？','海能岗位薪资？']:
        p.locator('#daTalkBox textarea').fill(phrase);p.locator('#daTalkBox textarea').press('Enter')
        p.wait_for_timeout(80)
        qa[phrase]=p.locator('.da-turn').last.inner_text()
        print(phrase,qa[phrase][:165].replace('\n',' '),flush=True)
    (out/'baseline_moreanswers.json').write_text(json.dumps(qa,ensure_ascii=False,indent=2),encoding='utf-8')
    p.close()
