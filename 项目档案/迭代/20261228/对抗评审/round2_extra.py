from pathlib import Path
from playwright.sync_api import sync_playwright
import sys,json,traceback,contextlib
home=Path(__file__).parent
board=Path(sys.argv[1]).resolve()
out=home/sys.argv[2]
out.mkdir(exist_ok=True)
data={}
def note(k,x):
    data[k]=x
    (out/'extra.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
    print(k,str(x)[:230],flush=True)
@contextlib.contextmanager
def item(key):
    try:yield
    except Exception as e:note('error_'+key,traceback.format_exc()[-800:])
def snap(tag):p.screenshot(path=out/(tag+'.png'))
def close():
    if p.locator('dialog[open]').count():p.keyboard.press('Escape');p.wait_for_timeout(90)
def pal(key):
    close()
    p.keyboard.press('Control+k')
    s=p.locator('.pal-input')
    s.fill(key);p.wait_for_timeout(85)
def root(name='index',w=1440,h=900):
    p.set_viewport_size({'width':w,'height':h})
    p.goto((board/(name+'.html')).as_uri(),wait_until='load')
    p.wait_for_selector('#daTalk')
    p.wait_for_timeout(220)
def submit(text):
    s=p.locator('#daTalkBox textarea')
    s.fill(text);s.press('Enter');p.wait_for_timeout(60)
    return p.locator('#daTalkBox .da-turn').last.inner_text()
def geometry(sel):
    return p.eval_on_selector_all(sel,"els=>els.filter(e=>e.offsetWidth&&e.offsetHeight).map(e=>{const {x,y,width,height,bottom,right}=e.getBoundingClientRect(),cx=Math.floor(x+width/2),cy=Math.floor(y+height/2);return [e.className,e.id,e.dataset.matchPid||e.dataset.mid,x,y,width,height,bottom,right,e.contains(document.elementFromPoint(cx,cy)),e.scrollTop,e.scrollHeight]})")
errors=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(headless=True,channel='chrome')
    p=b.new_page(reduced_motion='reduce')
    p.set_default_timeout(2600)
    p.route('http://**/*',lambda r:r.abort());p.route('https://**/*',lambda r:r.abort())
    p.on('pageerror',lambda e:errors.append(str(e)))
    if 'm' in sys.argv:
        root()
        for pid in ['P21','P22','P23','P24','P25','P51','P53','P36','P27']:
          with item(pid):
            pal(pid)
            p.locator('[data-pal-detail]').click();p.wait_for_timeout(130)
            text=p.locator('dialog[open]').inner_text()
            note('drawer_'+pid,{'text':text[:630]+' [...] '+text[-500:],'title':p.locator('#detailTitle').inner_text()})
            snap('drawer_'+pid)
            close()
            pal(pid)
            if p.locator('[data-pal-cmp]').count():
                p.locator('[data-pal-cmp]').click();p.wait_for_timeout(150)
                txt=p.locator('dialog[open]').inner_text()
                note('cmp_'+pid,{'list':p.eval_on_selector_all('[data-cmp-rm]','els=>els.map(n=>n.dataset.cmpRm)'),'end':txt[-490:],'ticks':p.eval_on_selector_all('dialog[open] .cmp-axis-text','els=>els.map(n=>n.textContent).slice(0,5)')})
                snap('cmp_'+pid)
                close()
                root()
            pal(pid)
            p.keyboard.press('Enter');p.wait_for_timeout(210)
            note('jump_'+pid,{'matches':geometry('.workspace-sub-hit,.workspace-highlight'),'active':p.evaluate('()=>document.activeElement.id')})
            if pid in ['P21','P51','P36']:snap('jump_'+pid)
        note('P36_read',p.locator('[data-bullet-pid="P36"]').first.inner_text())
    if 'q' in sys.argv:
        root()
        with item('questions'):
            p.locator('#daTalk').click()
            answers={}
            for phrase in ['美元中间价','美元兑人民币中间价','美元指数和汇率','沪铜与人民币汇率','沪铜、美元汇率和伦铜对比','沪铜与欧元兑人民币','沪铜和离岸美元兑人民币汇率','离岸人民币汇率','美指','美元指数与英镑','USD/CNY','USDCNY','欧元汇率','欧元区的零售情况','P22和P21','P22 汇率','P21和美元指数','P22与汇率','P22和美元中间价','汇率和布伦特原油','沪铜与铝价','请帮我对比最近的沪铜与美元兑人民币']:
                answers[phrase]=submit(phrase)
            note('answers',answers)
            p.locator('#daTalkScope').select_option('selected')
            p.locator('.da-watch-items input[value=P22]').check()
            note('selected', {question:submit(question) for question in ['美元指数','美元兑人民币','沪铜与美元兑人民币','P22及P21','查自选','汇率']})
            p.locator('#daTalkScope').select_option('metrics')
            p.locator('#daTalkBox textarea').fill('草稿测试 A 与 B\n第二行')
            for mode in ['full','side','wide','full','wide']:
                p.locator('[data-window="'+mode+'"].da-window-option').click();p.wait_for_timeout(90)
                note('mode_'+mode,{'box':geometry('#daTalkBox,.da-talk-feed,.da-compose'),'size':p.locator('#daTalkBox').get_attribute('data-window'),'turns':p.locator('.da-turn').count(),'scope':p.locator('#daTalkScope').input_value(),'draft':p.locator('#daTalkBox textarea').input_value()})
                snap('mode_'+mode)
            close()
            note('after_close',p.evaluate('()=>document.activeElement.id'))
            p.keyboard.press('Alt+q');p.wait_for_timeout(140)
            note('reopen_extra',{'turns':p.locator('.da-turn').count(),'draft':p.locator('#daTalkBox textarea').input_value(),'scope':p.locator('#daTalkScope').input_value()})
            p.locator('.da-turn-jump').first.click();p.wait_for_timeout(150)
            note('history_click',{'first':geometry('.da-turn:first-child, .da-questions .da-turn-jump:first-of-type,.da-talk-feed'),'active':p.locator('.da-turn-jump[aria-current]').all_text_contents()})
        with item('watch'):
            root(w=844,h=390);p.locator('#daTalk').click();p.locator('#daTalkScope').select_option('selected');p.locator('input[value="P22"]').check();p.wait_for_timeout(130)
            note('watch_small',geometry('.da-context,.da-compose,.da-watch-items,.da-watch-tags,.da-watch-tags button,.da-talk-feed,.da-compose button[type=submit]'))
            snap('watch_selected_landscape')
            p.locator('.da-watch-tags button').last.click();p.wait_for_timeout(200)
            note('watch_result',geometry('.da-context,.da-compose,.da-watch-items,.da-watch-tags,.da-watch-tags button,.da-talk-feed,.da-compose button[type=submit]'))
            snap('watch_result_landscape')
    if 's' in sys.argv:
        for n,w,h in [('index',390,844),('index',1440,900)]:
          with item('long'+str(w)):
            root(n,w,h)
            pal('竞对同业数据')
            for i in range(54):p.keyboard.press('ArrowDown')
            note('long'+str(w),{'pos':geometry('.pal-list,.pal-item.on'),'last':p.locator('.pal-item.on').inner_text()})
            snap('long'+str(w));p.keyboard.press('Enter');p.wait_for_timeout(260)
            note('opened'+str(w),{'pos':geometry('.workspace-highlight'),'active':p.evaluate('()=>document.activeElement.dataset.mid')})
            root(n,w,h)
            s=p.locator('#moduleSearch');s.fill('竞对同业数据');s.press('ArrowDown');p.keyboard.press('End');p.wait_for_timeout(100)
            note('toplong'+str(w),{'pos':geometry('#moduleSearchResults,.workspace-search-result:focus'),'last':p.evaluate('()=>document.activeElement.innerText.slice(0,96)')})
            snap('toplong'+str(w));p.keyboard.press('Enter');p.wait_for_timeout(220)
            note('topopened'+str(w),{'pos':geometry('.workspace-highlight'),'active':p.evaluate('()=>document.activeElement.dataset.mid')})
        for start,phrase in [('index','M113'),('index','M115'),('index','M119'),('marketing','P22'),('product','P51'),('design','P21'),('index','财报'),('index','海运预报'),('index','复盘'),('index','P22'),('index','MWC'),('index','美元'),('index','汇率'),('index','P23'),('index','USD/CNY'),('index','USD/CNH'),('index','DXY'),('index','P36'),('index','原油'),('index','a_nonexistent_word')]:
          with item(phrase):
            root(start,390,844)
            s=p.locator('#moduleSearch');s.fill(phrase);p.wait_for_timeout(100)
            matches=p.locator('.workspace-search-result').all_inner_texts()
            if not matches:
                note('main_'+start+'_'+phrase,{'matches':[]});continue
            s.press('Enter');p.wait_for_timeout(560)
            note('main_'+start+'_'+phrase,{'matches':matches[:4],'location':p.url.split('/')[-1],'active':p.evaluate('()=>document.activeElement.dataset.mid||document.activeElement.id'),'pos':geometry('.workspace-highlight,.workspace-sub-hit,#da-view:focus,dialog[open]')})
            if phrase in ['P22','M113','M115','M119','P51','P21','P36']:snap('topjump_'+start+'_'+phrase)
    note('page_errors',errors)
    b.close()
