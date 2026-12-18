// 本地发布版及开发版复用。只读页面，外部请求全部禁用。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.DNS_PLAYWRIGHT_MODULE || 'playwright');

const source = path.resolve(__dirname, '../看板');
const board = path.resolve(process.env.DNS_BOARD_DIR || source);
const proof = process.env.DNS_SCREENSHOT_DIR;
const pages = JSON.parse(fs.readFileSync(path.join(source, '页面.json'), 'utf8').replace(/^\uFEFF/, '')).页面;
const widths = [1528, 1440, 1100, 1024, 768, 390, 320];
const materials = ['M025', 'M026', 'M027', 'M028'];
const financial = ['M055', 'M056', 'M057'];
const companies = {'安克创新':'M059','奥海科技':'M068','佳禾智能':'M076','海能实业':'M084','绿联科技':'M092'};
const moduleSelector = id => '[data-module-number="' + id + '"]';
const errors = [];
const seen = new Set();
let headers = 0, views = 0;

async function settle(scope) {
  await scope.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
async function ready(scope, id) {
  await scope.waitForFunction(id => window.__provOK === true && window.PAGE_INFO?.id === id &&
    document.querySelector('#moduleSearch')?.dataset.workspaceSearchReady === 'true', id);
  await settle(scope);
}
async function shot(page, name, ids) {
  if (!proof) return;
  fs.mkdirSync(proof, {recursive:true});
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
  await settle(page);
  const clip = await page.evaluate(ids => {
    const boxes = ids.map(id => document.querySelector('[data-module-number="' + id + '"]').getBoundingClientRect());
    const x = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.x))) - 10);
    const y = Math.floor(Math.min(...boxes.map(b => b.y)) + window.scrollY) - 10;
    return {x, y, width: Math.min(document.documentElement.clientWidth, Math.ceil(Math.max(...boxes.map(b => b.right))) + 10) - x,
      height:Math.ceil(Math.max(...boxes.map(b => b.bottom)) + window.scrollY) + 10 - y};
  }, ids);
  await page.screenshot({path:path.join(proof, name+'.png'), clip, fullPage:true, animations:'disabled', timeout:30000});
}
async function measure(scope, label, width, strategy) {
  const data = await scope.evaluate(({materials,financial,strategy}) => {
    const issues = [], numbers = [];
    let titles = 0;
    const get = n => document.querySelector('[data-module-number="'+n+'"]');
    const rect = el => el.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.card[data-mid],.cco[data-mid]')];
    if (document.documentElement.scrollWidth > innerWidth+1) issues.push('整页横向溢出');
    for (const card of cards) {
      const n = card.dataset.moduleNumber;
      if (!/^M\d{3}$/.test(n) || !card.dataset.mid.startsWith(n + '_') || numbers.includes(n)) issues.push(n+' 编号无效');
      numbers.push(n);
      if (!card.getClientRects().length) continue;
      const title = card.querySelector(':scope > .card-top > .t, :scope > .chead .cn');
      const head = card.querySelector(':scope > .card-top');
      const tools = head?.querySelector(':scope > .card-tools');
      if (head && (!title || !title.textContent.trim() || head.querySelector('.val,.sub,.foot,.feed,.chart,.multi,.card-action-row'))) issues.push(n+' 标题容器结构错误');
      if (title) {
        titles++;
        const box = rect(title), parent = rect(card);
        if (box.height < 12 || title.scrollWidth > title.clientWidth+2 || title.scrollHeight > title.clientHeight+2 ||
            box.right > parent.right+1 || box.left < parent.left-1) issues.push(n+' 标题裁切');
        if (tools && rect(tools).width) {
          const t = rect(tools);
          if ((box.right > t.left+1 && box.left < t.right-1 && box.bottom > t.top+1 && box.top < t.bottom-1) ||
              t.right > parent.right+1) issues.push(n+' 工具与标题冲突');
        }
      }
      if (/\{(?:日期|年度|期间|字段:|最新:|航线日期)|\bNaN\b|—\s*%/.test(card.innerText)) issues.push(n+' 数值或占位符错误');
      if (card.matches('.cco') && card.querySelector('a.btn-ext')?.getAttribute('href') !==
          PROV.find(p => p.id===Number(card.dataset.k))?.url) issues.push(n+' 入口与溯源不符');
    }
    for (const n of ['M062','M070','M078','M086','M094']) {
      const card = get(n);
      if (!card) continue;
      const key=card.dataset.sourcePids, state=DDATA._freshness[key]||{};
      if (!card.textContent.includes('暂停采集') || card.querySelector('a[href],.val,.chart,[data-news]') ||
          DDATA[key]?.rows?.length || DDATA._records?.[key]?.url || state.collected_at ||
          PROV.find(p=>'P'+p.id===key)?.url) issues.push(n+' 暂停项仍有数据或采集信息');
    }
    if (get('M052')) {
      const groups=[...get('M052').querySelectorAll('.price-group')];
      const counts=groups.map(group=>group.querySelectorAll('.price-bin').length);
      if(counts.join(',')!=='6,5') issues.push('价格分档缺失');
      if (groups.length===2) {
        const [a,b]=groups.map(rect);
        if(innerWidth>=1024 && (a.right>b.left||Math.abs(a.top-b.top)>2)) issues.push('价格分布应并排');
        if(innerWidth<480 && a.bottom>b.top) issues.push('价格分布应单列');
      }
    }
    if (strategy) {
      const close=(a,b)=>Math.abs(a-b)<2;
      const boxes=materials.map(n=>rect(get(n)));
      for (const i of [0,2]) {
        const a=boxes[i],b=boxes[i+1];
        if (innerWidth>=768) {
          if (!close(a.top,b.top) || a.right>b.left || !close(a.width,b.width) || !close(a.bottom,b.bottom)) issues.push(materials[i]+' 未成对平铺');
          const y=(id,sel)=>rect(get(id).querySelector(sel)).top;
          if (!close(y(materials[i],'.chart'),y(materials[i+1],'.chart'))) issues.push(materials[i]+' 图表未对齐');
        } else if (a.bottom>b.top || !close(a.left,b.left)) issues.push(materials[i]+' 手机未单列');
      }
      if (boxes[1].bottom>boxes[2].top) issues.push('塑料两行重叠');
      const feet=[];
      for (const n of financial) {
        const card=get(n), chart=card.querySelector('.chart svg.terminal-plot'), sub=card.querySelector('.sub');
        if (!chart || rect(chart).height<150 || rect(chart).top-rect(sub).top<24) issues.push(n+' 财务图尺寸或间距异常');
        feet.push(rect(card.querySelector('.foot')).top);
      }
      if (innerWidth>=1000 && !feet.every(y=>close(y,feet[0]))) issues.push('三张财务卡脚注错位 '+feet.join(','));
      for(const n of ['M025','M026']){
        const card=get(n), key=card.dataset.sourcePids, data=DDATA[key], sub=card.querySelector('.sub').textContent;
        const i=data.cols.indexOf('期货主力元/吨')+1;
        for(const col of [1,i]){
          const latest=data.rows.filter(row=>row[col]!=null).at(-1);
          if (latest && !sub.includes(latest[0])) issues.push(n+' 缺报价日期 '+latest[0]);
        }
      }
      const priceDay=DDATA.P72.rows.at(-1)[0];
      if ([TOPS.P66,TOPS.P68].some(t=>t.date!==priceDay) && !get('M052').querySelector('.price-caution')?.textContent.includes('不同期')) issues.push('跨期价格带缺说明');
      if (!get('M029').querySelector('.sub').textContent.includes('SCFIS')) issues.push('航线口径缺失');
    }
    return {numbers,titles,issues};
  }, {materials,financial,strategy});
  assert.deepEqual(data.issues, [], label+' '+width);
  data.numbers.forEach(n => seen.add(n));
  headers += data.titles;
  views++;
}

async function checkSearch(scope) {
  for (const [query, expected] of [['M025',['M025']],['m25',['M025']],['31_PVCSG5',['M025']],
      ['P96',['M068','M076','M084','M092']],['M076',['M076']],['P278',['M043']]]) {
    await scope.locator('#moduleSearch').fill(query);
    const found=await scope.locator('.workspace-search-result').evaluateAll(buttons=>buttons.map(b=>b.dataset.moduleId.split('_')[0]).sort());
    assert.deepEqual(found, expected, query);
    if (['M076','P278'].includes(query)) {
      await scope.locator('.workspace-search-result').first().click();
      await settle(scope);
      assert.ok(await scope.locator(moduleSelector(expected[0])+'.workspace-highlight').isVisible(),query+' 定位');
      if (query==='P278') assert.ok(await scope.locator('section[data-market-pid="P278"]').isVisible(),'多词条翻到指定页');
    }
  }
  await scope.locator('#moduleSearch').fill('');
  await scope.locator('#provbtn').click();
  await scope.locator('#pfQ').fill('M121');
  assert.equal(await scope.locator('#prov-P28 [data-goto]').count(),0,'仅数据项不提供无效回跳');
  assert.ok(await scope.locator('#prov-P28 .source-only').isVisible());
  await scope.locator('#pfQ').fill('');
  for (const [status, expected] of [['入口/受限','P85'],['暂停采集','P83'],['停显保留','P29'],['静态维护','P99']]){
    await scope.locator('#pfStatus').selectOption(status);
    assert.equal(await scope.locator('#prov-'+expected+' .pchip').innerText(),status);
  }
  await scope.locator('#pfStatus').selectOption('');
  for (const [company, id] of Object.entries(companies).slice(1)){
    await scope.locator('#pfQ').fill(id.toLowerCase());
    const row=scope.locator('#prov-P96');
    assert.equal(await scope.locator('#provRows tr').count(),1,id);
    const refs=await row.locator('details a').evaluateAll(as=>as.map(a=>[a.textContent,a.href]));
    assert.equal(refs.length,1,id+' 本公司原文');
    assert.ok(refs[0][0].includes(company),id+' 详情指向'+company);
    await row.locator('[data-goto]').press('Enter');
    await settle(scope);
    const card=scope.locator(moduleSelector(id));
    assert.ok(await card.isVisible(),id+' 回跳');
    const latest=await card.evaluate(el=>NEWS[el.dataset.news].map(item=>item.iso).sort().at(-1));
    assert.ok((await row.locator('.pfresh').innerText()).includes('本公司提问 '+latest),id+' 日期属于本公司');
    assert.ok((await row.locator('.ptitle').innerText()).includes(company),id+' 附录标题应区分公司');
    const links=await card.locator('.story-link[href]').evaluateAll(nodes=>nodes.map(a=>a.href));
    assert.ok(links.includes(refs[0][1]),id+' 原文来自本公司列表');
    await card.locator('.src-ref').first().click();
    assert.equal(await scope.locator('#pfQ').inputValue(),id,'从脚注打开同公司附录');
  }
  await scope.locator('#pfQ').fill('P96');
  assert.equal(await scope.locator('#prov-P96 details a').count(),4,'共享来源列出四家公司');
}
async function main() {
  const browser=await chromium.launch({headless:true,executablePath:process.env.DNS_BROWSER_EXECUTABLE});
  try {
    const page=await browser.newPage({viewport:{width:1528,height:970}, reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,route=>route.abort());
    for (const view of pages) {
      await page.goto(pathToFileURL(path.join(board,view.文件)).href,{waitUntil:'load'});
      await ready(page,view.ID);
      for(const width of widths) {
        await page.setViewportSize({width,height:970});
        await settle(page);
        await page.waitForTimeout(240);
        await measure(page,view.ID,width,view.ID==='strategy');
        if(view.ID==='strategy'&&[1528,768,390].includes(width)){
          await shot(page,'materials'+width,materials);
          await shot(page,'finance'+width,financial);
          if(width===1528)await shot(page,'prices'+width,['M051','M052']);
        }
      }
      if(view.ID==='strategy'){
        await page.setViewportSize({width:1528,height:970});
        await settle(page);
        for (const [company,id] of Object.entries(companies).slice(1)) {
          await page.locator('[data-cotab="'+company+'"]').first().click();
          await settle(page);
          const panel=page.locator('[data-copanel="'+company+'"]').first();
          assert.ok(await panel.isVisible());
          assert.ok(await panel.locator('.business-mix .multi li').count()>0,id+' 业务构成');
          const all=await panel.locator('.business-mix .multi li').evaluateAll(rows=>rows.every(li=>{
            const pct=li.style.getPropertyValue('--share');
            return pct.endsWith('%') && parseFloat(pct)>=0 && parseFloat(pct)<=100 && Math.abs(parseFloat(pct)-parseFloat(li.querySelector('b').textContent))<0.1;
          }));
          assert.ok(all,id+' 占比条与读数一致');
          if(company==='奥海科技')await shot(page,'segments1528',['M064','M065','M066']);
        }
        await checkSearch(page);
        await page.evaluate(()=>localStorage.setItem('dns.dashboard.pins.v1',JSON.stringify(['82_存货应收周转','79_分业务营收拆分','M056_存货应收周转'])));
        await page.reload();
        await ready(page,'strategy');
        assert.deepEqual(await page.evaluate(()=>window.DNSStudio.getPins().sort()),['M056_存货应收周转','M057_分业务营收拆分']);
        await page.evaluate(()=>localStorage.removeItem('dns.dashboard.pins.v1'));
      }
    }
    assert.equal(seen.size,fs.readdirSync(path.join(source,'模块')).filter(f=>/^M\d{3}_.*\.json$/.test(f)).length);
    await page.setViewportSize({width:1528,height:970});
    await page.goto(pathToFileURL(path.join(board,'数据看板-单文件版.html')).href);
    const frame=await (await page.locator('[data-dashboard-frame]').elementHandle()).contentFrame();
    await ready(frame,'strategy');
    await measure(frame,'离线版',1528,true);
    await checkSearch(frame);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({result:'PASS',modules:seen.size,views,headers,widths,companies:Object.keys(companies).length,offline:true,pageErrors:errors.length}));
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
