'use strict';
const {chromium,executablePath}=require('../浏览器环境.cjs');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const board=path.resolve(process.argv[2]||'看板'),out=path.resolve(process.argv[3]||'._pipeline/qa/weather');
fs.mkdirSync(out,{recursive:true});
const report={checks:[],errors:[],outbound:[],shots:[],answers:[],matrix:[]};
const save=()=>fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2));
const check=(value,what)=>{assert.ok(value,what);report.checks.push(what)};
(async()=>{
 const b=await chromium.launch({headless:true,executablePath});
 const c=await b.newContext({offline:true,reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:900}});
 const p=await c.newPage();p.setDefaultTimeout(8500);
 await p.addInitScript(()=>{
   const old=window.setInterval;
   window.setInterval=function(fn,ms,...args){
     if(ms===60000&&String(fn).includes('tick()'))window.__wxTestTick=fn;
     return old.call(window,fn,ms,...args);
   };
 });
 p.on('pageerror',e=>report.errors.push(e.message));
 await c.route(/^https?:/,r=>{report.outbound.push(r.request().url().slice(0,76));return r.abort()});
 const shot=async name=>{await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});report.shots.push(name)};
 const tab=async name=>{await p.locator('[data-wx="'+name+'"]').click();await p.waitForTimeout(60)};
 const resize=async (w,h)=>{await p.setViewportSize({width:w,height:h});await p.waitForTimeout(100)};
 const start=async(name='marketing')=>{
  await p.goto(pathToFileURL(path.join(board,name+'.html')).href+'#work-marine',{waitUntil:'load',timeout:35000});
  await p.locator('.wx-console').waitFor();await p.waitForTimeout(250);
 };
 try{
  await start();
  check(await p.locator('.da-marine-pair>.da-box').count()===2,'原海运两端公报');
  check(await p.evaluate(()=>{
    const d=JSON.parse(document.getElementById('da-data').textContent);
    return d.marine.items.every(v=>{const fresh=d.weather.marine.items.find(x=>x.code===v.code);return !fresh||Date.parse(v.issued)>=Date.parse(fresh.issued)});
  }),'海运使用最新可用报文');
  await p.getByText('试算延误的额外费用',{exact:true}).click();
  for(const [i,s]of ['7','3','45.2','95.12'].entries())await p.locator('.wx-cost-form input').nth(i).fill(s);
  check((await p.locator('.wx-charge-answer').innerText()).includes('275.92'),'额外费用情景精度');
  await p.getByRole('button',{name:'清空费用'}).click();check((await p.locator('.wx-charge-answer').innerText()).includes('补全'),'费用重置');
  await p.getByText('试算延误的额外费用',{exact:true}).click();
  const widths=[[1440,900],[1366,768],[1280,720],[1040,780],[768,1024],[844,390],[390,844],[375,667],[320,670]];
  for(const name of ['sea','air','season']){
   await tab(name);
   if(name==='season'){await p.locator('#wx-station').selectOption('KJFK');await p.locator('#wx-month').selectOption('12')}
   for(const [w,h]of widths){
    await resize(w,h);
    await p.locator('.wx-console').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));await p.waitForTimeout(75);
    const geo=await p.evaluate(()=>{
      const list=[...document.querySelectorAll('.wx-console button,.wx-console input,.wx-console select,.wx-console strong,.wx-console .wx-month b,.wx-console .wx-hero,.wx-console .wx-shelf')].filter(el=>el.getBoundingClientRect().width>0&&!el.closest('details:not([open])'));
      return {overflow:document.documentElement.scrollWidth-innerWidth,bad:list.filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1||e.scrollWidth>e.clientWidth+2&&e.tagName!=='SELECT'&&e.tagName!=='INPUT'}).map(x=>[x.outerHTML.slice(0,75),x.scrollWidth,x.clientWidth]).slice(0,7)}
    });
    report.matrix.push({name,w,h,...geo});
    if([1440,390,320].includes(w))await shot(name+'-'+w);
    check(geo.overflow<2,name+' '+w+' 无整页溢出');
   }
   await resize(1440,900);
  }
  check((await p.locator('.wx-hero').innerText()).includes('纽约'),'选择城市');
  const control=p.locator('.wx-console summary').filter({hasText:'季节规律回测'});
  await control.click();check((await p.locator('.wx-console').innerText()).includes('平均绝对误差'),'季节性复盘对照');
  await control.click();
  await p.locator('#wx-metric').selectOption('fog');
  const outOf=await p.locator('.wx-hero').innerText();check(/有效日/.test(outOf),'按要素显示分子与分母');
  await p.locator('.wx-months').first().locator('button').nth(7).click();
  check(await p.locator('#wx-month').inputValue()==='8','点击月份更新明细');
  await p.locator('#wx-station').selectOption('EHAM');await p.locator('#wx-metric').selectOption('rain');
  check((await p.locator('.wx-ratio').innerText()).includes('样本不足'),'空值不当零');
  await p.locator('#wx-station').selectOption('46026');
  check(await p.locator('#wx-metric').inputValue()==='wave','浮标切换到浪高');
  await p.locator('#wx-month').selectOption('12');
  const download=p.waitForEvent('download');await p.getByRole('button',{name:'导出本站月表'}).click();
  const file=await download;const text=fs.readFileSync(await file.path(),'utf8');
  check(text.trim().split(/\r?\n/).length===25&&text.includes('46026')&&!text.includes('ZGSZ'),'导出只含两项海况的十二个月');
  await p.locator('#wx-track').selectOption('PRD');await p.locator('#wx-month').selectOption('8');await shot('轨迹');
  await p.locator('.wx-cyclone').scrollIntoViewIfNeeded();await shot('气旋区');
  await p.locator('#themeToggle').click();await p.waitForTimeout(140);await shot('暗色');await p.locator('#themeToggle').click();
  await tab('air');await p.locator('#wx-destination').selectOption('EDDF');
  const disclosure=p.locator('.wx-airfacts details').first();
  await disclosure.locator('summary').focus();await p.keyboard.press('Enter');
  await p.evaluate(()=>window.__wxTestTick());
  check(await disclosure.evaluate(e=>e.open&&e.contains(document.activeElement)),'重新核对有效期时保留展开的航空原报与键盘位置');
  await disclosure.locator('summary').click();
  const time=p.locator('.wx-timing input');
  await time.nth(0).fill('2031-07-21T14:12');await time.nth(1).fill('2031-07-20T12:01');
  check((await p.locator('.wx-console').innerText()).includes('抵达早于起飞'),'跨日倒序');
  check(await p.locator('.wx-airfacts').count()===1&&await p.locator('.wx-airfacts .wx-leg').count()===0,'无效日期不保留旧机场判断');
  await time.nth(1).fill('2031-07-22T16:12');check((await p.locator('.wx-console').innerText()).match(/未覆盖|缺失|过复核时限/g)?.length>=2,'超期不判断');
  await p.getByRole('button',{name:'清空时刻'}).click();
  await p.locator('#wx-destination').selectOption('ZGSZ');
  check((await p.locator('.wx-console').innerText()).includes('机场相同'),'同站提醒');
  await p.locator('#wx-destination').selectOption('KJFK');
  await p.getByRole('button',{name:'看本站月度规律'}).nth(1).click();
  check(await p.locator('#wx-station').inputValue()==='KJFK','空运返回原观测站');
  await tab('sea');await p.locator('select[aria-label="目的海域"]').selectOption('PZZ530');
  await p.locator('input[type=date][aria-label*=离港]').fill('2031-07-22');
  await p.locator('input[type=date][aria-label*=抵达]').fill('2031-07-21');
  check((await p.locator('.wx-console').innerText()).includes('早于离港日'),'原计划日期规则');
  await p.getByRole('button',{name:'看全年分布'}).click();
  check(await p.locator('#wx-station').inputValue()==='46026'&&await p.locator('#wx-month').inputValue()==='7','计划抵达月联动到目的浮标');
  const ask=async(s)=>{
    const turns=p.locator('.da-turn');const i=await turns.count();const input=p.locator('#daTalkBox textarea');
    await input.fill(s);await input.press('Enter');await p.waitForFunction(i=>document.querySelectorAll('.da-turn').length>i,i);
    const msg=await turns.last().locator('.da-reply').innerText();report.answers.push([s,msg]);return msg;
  };
  await p.locator('#daTalk').click();
  check(/纽约肯尼迪.*12 月/.test(await ask('纽约肯尼迪机场历年12月天气有哪些风险？')),'纽约机场十二月');
  check(/纽约肯尼迪.*8 月/.test(await ask('8月呢？')),'追问保持机场');
  check(/珠江口.*热带风暴/.test(await ask('珠江口历年8月有哪些热带气旋风险？')),'气旋季节');
  check(/未覆盖|不能|没有/.test(await ask('深圳去新加坡机场空运天气')),'不以近站代答');
  check(/深圳宝安.*洛杉矶/s.test(await ask('深圳宝安到洛杉矶的空运天气怎么样？')),'双机场实况');
  await p.locator('.da-turn').last().locator('.da-reply button.da-link').last().click();
  check(await p.locator('#wx-origin').inputValue()==='ZGSZ'&&await p.locator('#wx-destination').inputValue()==='KLAX','回答回到指定两端机场');
  await start('index');check(await p.locator('[data-wx=air]').isVisible(),'战略页可打开天气');
  check(report.errors.length===0,'无前端异常');check(report.outbound.length===0,'未发出网络请求');
  check(!report.matrix.some(z=>z.bad.length),'控件完整展示');
 }catch(e){report.failure=e.message;await shot('异常').catch(()=>{});throw e}
 finally{save();await b.close()}
 console.log('天气场景',report.checks.length,'检查通过，',report.matrix.length,'个尺寸与场景组合。')
})().catch(e=>{console.error(e.stack?.slice(0,680));process.exitCode=1})

