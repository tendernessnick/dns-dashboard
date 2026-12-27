'use strict';
/* 只打开本地候选，断网验证实际交互。 */
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {chromium}=(()=>{for(const src of [process.env.DNS_PLAYWRIGHT_MODULE,'playwright',process.env.USERPROFILE&&path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')].filter(Boolean)){
  try{return require(src)}catch{}
}throw Error('需要本地 Playwright，请设置 DNS_PLAYWRIGHT_MODULE')})();
const fallback=path.join(process.env.LOCALAPPDATA||'','ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const executablePath=process.env.DNS_BROWSER_EXECUTABLE||(fs.existsSync(fallback)?fallback:undefined);
const base=path.resolve(process.argv[2]||process.env.DNS_BOARD_DIR||'看板'),out=path.resolve(process.argv[3]||'._pipeline/qa/topics');
fs.mkdirSync(out,{recursive:true});
const report={checks:[],exceptions:[],network:[],pages:{}};
const check=(title,v)=>{report.checks.push({name:title,pass:!!v});assert.ok(v,title)};
const main=async()=>{
 const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
 const c=await b.newContext({offline:true,reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai',acceptDownloads:true,viewport:{width:1440,height:970}});
 const p=await c.newPage();p.setDefaultTimeout(8000);
 await c.route(/^https?:\/\//,r=>{report.network.push(new URL(r.request().url()).origin);return r.abort()});
 p.on('pageerror',e=>report.exceptions.push(e.message.slice(0,140)));p.on('console',m=>{if(m.type()==='error')report.exceptions.push(m.text().slice(0,160))});
 let f,tag;
 const card=id=>f.locator('[data-module-number="'+id+'"]');
 const scope=id=>card(id).locator('.dept-observation');
 const text=id=>scope(id).innerText();
 const choose=async(id,k,v)=>{await f.locator('#lt-'+id+'-'+k).selectOption(v)};
 const load=async(page,single)=>{
   const name=page==='strategy'?'index':page;
   tag=(single?'单文件':'分页面')+' · '+page;
   await p.setViewportSize({width:1440,height:970});
   const addr=pathToFileURL(path.join(base,(single?'数据看板-单文件版':name)+'.html')).href;
   await p.goto(addr+(single?'#page='+page:''),{timeout:35000,waitUntil:'load'});
   if(single){
     await p.waitForFunction(id=>document.querySelector('iframe')?.contentWindow?.PAGE_INFO?.id===id,page,{timeout:25000});
     f=await (await p.locator('iframe').first().elementHandle()).contentFrame();
   }else f=p;
   await f.locator('#daTalk').waitFor({state:'attached'});
   const snap=await f.evaluate(()=>({id:PAGE_INFO.id,build:DDATA._snapshot.build_id,planned:PAGE_INFO.plannedCount,
     count:PAGE_INFO.moduleCount,local:[...document.querySelectorAll('[data-local-topic]')].map(x=>x.closest('[data-mid]').dataset.moduleNumber).sort(),
     failed:document.querySelectorAll('.dept-observation .da-alert').length,hr:!!DDATA._hrTalent}));
   report.pages[tag]=snap;
   check(tag+' 入口版本和范围',snap.id===page&&snap.hr===(page==='hr')&&snap.planned===(page==='strategy'?5:0)&&!snap.failed);
   const expected={strategy:[],marketing:['M113','M114'],design:['M115'],product:['M113','M114'],hr:['M118','M119','M120']};
   check(tag+' 挂载且编号唯一',JSON.stringify(snap.local)===JSON.stringify(expected[page]));
   if(!single)await card(page==='strategy'?'M063':snap.local[0]).evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
 };
 const ask=async(query)=>{
   await f.locator('#daTalk').click();
   const input=f.locator('#daTalkBox textarea');await input.fill(query);await input.press('Enter');
   const result=await f.locator('#daTalkBox .da-turn .da-reply').last().innerText();
   await input.press('Escape');return result;
 };
 const detail=async(id,words)=>{
   await card(id).locator('[data-detail-module]').first().click();
   const panel=f.locator('#moduleDetail');await panel.waitFor({state:'visible'});
   const content=await panel.innerText();
   check(tag+' '+id+' 详情内容与筛选相符',words.test(content)&&content.includes('使用边界')&&!/规划中|尚未接入数据/.test(content));
   await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
 };
 const verifyWidth=async(page)=>{
   for(const [w,theme] of [[390,'light'],[360,'dark'],[1366,'dark']]){
     await f.evaluate(t=>document.documentElement.dataset.theme=t,theme);
     await p.setViewportSize({width:w,height:860});await p.waitForTimeout(115);
     const defects=await f.evaluate(()=>[document.documentElement,...document.querySelectorAll('.dept-observation,.lt-filters,.lt-scope,.lt-band,.lt-price-row')].filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
     check(tag+' '+theme+' '+w+' 无横向溢出 '+JSON.stringify(defects),!defects.length);
   }
 };
 try{
  for(const single of [false,true]){
   await load('marketing',single);
   check(tag+' 比价数量与原始页面价',/12 款两次价格可比/.test(await text('M113'))&&(await text('M113')).includes('$21.99 → $25.99'));
   check(tag+' 价位分母与贡献率',(await text('M114')).includes('264,318')&&(await text('M114')).includes('62.4%'));
   await scope('M113').locator('[data-turn="next"]').click();check(tag+' 翻到末页',await scope('M113').locator('[data-turn="next"]').isDisabled());
   await choose('M113','view','up');check(tag+' 条件改变后复位',await scope('M113').locator('.lt-price-row').count()===1);
   const [file]=await Promise.all([p.waitForEvent('download'),scope('M113').getByText('导出 1 款',{exact:true}).click()]);
   const data=fs.readFileSync(await file.path(),'utf8');check(tag+' 导出仅有命中商品和前次价格',data.includes('B0DXJQT19B')&&data.includes('21.99')&&data.includes('25.99')&&!data.includes('B0874M3KW4'));
   await detail('M113',/Anker B0DXJQT19B/);
   await choose('M113','brand','ugreen');await choose('M113','view','all');
   check(tag+' 本页问答读取当前品牌',(await ask('M113')).includes('UGREEN'));
   await choose('M114','site','IT');
   check(tag+' 跨卡站点同步且不得把指数标美元',await f.locator('#lt-M113-site').inputValue()==='IT'&&(await text('M114')).includes('98 款')&&!(await text('M114')).includes('$'));
   await choose('M113','view','all');check(tag+' 缺历史价格不比较',(await text('M113')).includes('无法判断价格涨跌'));
   await choose('M113','site','ES');await choose('M113','sub','wall');
   check(tag+' 稀疏类目不可美化为零销量',(await text('M113')).includes('不能按零销量解读')&&!(await scope('M114').locator('.lt-plot').count()));
   await verifyWidth('marketing');
   await load('product',single);await choose('M114','sub','wall');
   check(tag+' 切换细类保留一致范围',await f.locator('#lt-M113-sub').inputValue()==='wall');
   await scope('M114').getByText('核对价格带与标题',{exact:true}).click();
   check(tag+' 直达同类选型',await f.locator('#da-sub').inputValue()==='wall'&&await f.locator('.da-opp').isVisible());
   await load('design',single);await choose('M115','signal','高速接口');
   check(tag+' 证据和待验项随特征切换',(await text('M115')).includes('B0FCLC1RMM')&&(await text('M115')).includes('移动硬盘'));
   await detail('M115',/B0FCLC1RMM/);
   await scope('M115').locator('.lt-product button').click();
   check(tag+' 链接准确定位样品',await f.locator('[data-rv-asin="B0FCLC1RMM"][open]').count()===1);
   await verifyWidth('design');
   await load('hr',single);
   check(tag+' 挂牌月薪排除时薪',(await text('M119')).includes('1,931')&&(await text('M119')).includes('32.50'));
   await choose('M118','company','佳禾智能');
   check(tag+' 两卡联动并保护小样本',await f.locator('#lt-M119-company').inputValue()==='佳禾智能'&&/不足 10 条/.test(await text('M119'))&&!await scope('M119').locator('.lt-measures').count());
   await choose('M119','company','绿联科技');await choose('M119','role','研发技术');
   check(tag+' 筛选结果一致',await f.locator('#lt-M118-role').inputValue()==='研发技术'&&(await text('M118')).includes('251 条'));
   await detail('M119',/BOSS 直聘独立样本/);
   await choose('M120','company','绿联科技');
   check(tag+' 人员原页和对应人事公告',/5,097/.test(await text('M120'))&&(await text('M120')).includes('董事会秘书变更')&&(await scope('M120').locator('.lt-annual a').getAttribute('href')).endsWith('#page=63'));
   await choose('M120','company','安克创新');check(tag+' 无匹配标题不推断没有变化',/不能据此判断没有人事变动/.test(await text('M120')));
   await verifyWidth('hr');
   await scope('M118').getByText('单独查看智联').click();check(tag+' 智联视图隔离 BOSS',!(await card('M119').isVisible())&&await f.locator('#dns-hr-other').isVisible());
   await load('strategy',single);
   check(tag+' 区分正式发布与渠道上架',(await text('M063')).includes('B0HP9BN1H6')&&(await card('M063').innerText()).includes('正式发布待核'));
   await choose('M063','sub','wall');check(tag+' 上架记录按细类独立切换',(await text('M063')).includes('手机墙充'));
   check(tag+' 其他公司不伪造正式发布',await f.locator('.planned-card .c-planned').filter({hasText:'缺型号证据'}).count()===3);
  }
  check('全部加载同一构建',new Set(Object.values(report.pages).map(x=>x.build)).size===1);
  check('未触发网络、未调用线上模型',!report.network.length);
  check('没有脚本异常',!report.exceptions.length);
  console.log('专题交互通过',report.checks.length);
 }catch(e){report.failure=String(e.message).slice(0,420);console.log(report.failure);await p.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e}
 finally{fs.writeFileSync(path.join(out,'topic-browser.json'),JSON.stringify(report,null,2));await b.close()}
};
main().catch(()=>process.exitCode=1);
