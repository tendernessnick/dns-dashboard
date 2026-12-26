// Wave 2 独立验收。file:// + offline；不采集，不构建，不修改候选。
// DNS_BOARD_DIR / DNS_QA_LEGACY_DIR / DNS_WAVE2_OUTPUT；node tests/verify_wave2_acceptance.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.DNS_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..');const board=path.resolve(process.env.DNS_BOARD_DIR||path.join(root,'看板'));
const output=path.resolve(process.env.DNS_WAVE2_OUTPUT||path.join(os.tmpdir(),'dns-wave2-qa'));
const views=JSON.parse(fs.readFileSync(path.join(root,'看板','页面.json'),'utf8')).页面;
const checks=[],errors=[],network=[],screens=[];
fs.mkdirSync(output,{recursive:true});
async function check(id,fn){try{let detail=await fn();checks.push({id,status:'pass',detail});}catch(e){checks.push({id,status:'fail',error:e.message,stack:e.stack});}console.log(JSON.stringify(checks.at(-1)));}
async function settle(s){await s.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});}
async function ready(s,id){await s.waitForFunction(id=>window.__provOK===true&&window.PAGE_INFO?.id===id&&window.DNSAnalytics&&window.DNSStudio,id);await settle(s);}
async function full(s){await s.evaluate(()=>DNSStudio.setMode('full'));await settle(s);}
async function load(p,view){await p.goto(pathToFileURL(path.join(board,view.文件)).href,{waitUntil:'load'});await ready(p,view.ID);}
async function keyboard(p,s,trigger){
  await trigger.click();const dialog=s.locator('#moduleDetail');await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.evaluate(x=>x.tagName),'DIALOG');assert.equal(await dialog.evaluate(x=>x.matches(':modal')),true);
  const vis=[];for(const x of await dialog.locator('button:not([disabled]),a[href],input,select,textarea,[tabindex="0"]').all())if(await x.isVisible())vis.push(x);
  assert.ok(vis.length>=2);await vis.at(-1).focus();await p.keyboard.press('Tab');assert.ok(await dialog.evaluate(x=>x.contains(document.activeElement)));
  await vis[0].focus();await p.keyboard.press('Shift+Tab');assert.ok(await dialog.evaluate(x=>x.contains(document.activeElement)));
  await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.ok(await trigger.evaluate(x=>document.activeElement===x));
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.DNS_BROWSER_EXECUTABLE});
 const context=await browser.newContext({offline:true,reducedMotion:'reduce',viewport:{width:1440,height:1000}});
 await context.route(/^https?:/,r=>{network.push(r.request().url());return r.abort();});
 context.on('page',p=>{p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push({url:p.url(),message:e.message}));});
 const page=await context.newPage();
 try{
  for(const view of views){await load(page,view);
   await check('lens-'+view.ID,async()=>{assert.equal(await page.locator('#deptLens').isVisible(),true);assert.equal(await page.locator('.workspace-metric').count(),3);assert.equal(await page.evaluate(()=>DNSAnalytics.isAvailable()),true);});
  }
  await load(page,views.find(x=>x.ID==='strategy'));
  await check('governance-128-candidate-38',async()=>{assert.equal(await page.locator('.sla-wafer').count(),128);assert.equal(await page.locator('.sla-wafer.is-neutral-locked').count(),38);});
  await check('movers-eligibility-P39-P37-P31-P32',async()=>{
   const result=await page.evaluate(()=>{const movers=DNSStudio.computeTopMovers(99);return{movers,bad:movers.filter(m=>{const f=DDATA._freshness[m.pid];return ['P39','P37','P31','P32'].includes(m.pid)||!f||f.retained_previous||f.freshness_status!=='fresh';})};});
   assert.deepEqual(result.bad,[]);return result.movers.map(m=>m.pid);
  });
  await check('P31-P32-two-columns-preserved',async()=>{
   const values=await page.evaluate(()=>['P31','P32'].map(p=>({p,cols:DDATA[p].cols,ids:(DNSAnalytics.getCoverageAudit().A24||[]).filter(x=>x.pids.includes(p)).map(x=>x.id)})));
   for(const v of values){assert.deepEqual(v.cols,['数值','期货主力元/吨']);assert.ok(v.ids.length>0);}return values;
  });
  await check('short-evidence-index-no-parsing',async()=>{
   const r=await page.evaluate(()=>{const a=DDATA._analytics;const m=Object.values(a.metrics).find(x=>x.value!==null&&!x.is_diagnostic_only);const ref=m.evidence_refs[0];return{ref,resolved:DNSAnalytics.getEvidence(ref),fake:DNSAnalytics.getEvidence('E.999999'),valid:DNSAnalytics.validateEvidenceRefs(m)};});
   assert.match(r.ref,/^E\.\d+$/);assert.ok(r.resolved);assert.equal(r.fake,null);assert.equal(r.valid,true);
  });
  await check('no-evidence-empty-state',async()=>{
   await page.evaluate(()=>{window.__qaAnalytics=DDATA._analytics;DDATA._analytics=JSON.parse(JSON.stringify(DDATA._analytics));for(const m of Object.values(DDATA._analytics.metrics))m.evidence_refs=[];DNSStudio.setMode('briefing');});
   try{assert.deepEqual(await page.evaluate(()=>DNSStudio.computeTopMovers(6)),[]);assert.match(await page.locator('.br-movers').innerText(),/缺|不足|暂无|无/);}finally{await page.evaluate(()=>{DDATA._analytics=window.__qaAnalytics;delete window.__qaAnalytics;DNSStudio.setMode('full');});}
  });
  await check('four-peer-quadrant-closed',async()=>{
   await page.evaluate(()=>{window.__qaPeer=JSON.stringify(DDATA._analytics.peer_matrix);for(const g of DDATA._analytics.peer_matrix){g.rows=g.rows.slice(0,4);g.comparable=false;}DNSStudio.setMode('briefing');});
   try{assert.equal(await page.locator('.studio-briefing .pm-quad-line').count(),0);assert.match(await page.locator('.studio-briefing').innerText(),/4\/5|缺|关闭|未齐|不足/);}finally{await page.evaluate(()=>{DDATA._analytics.peer_matrix=JSON.parse(window.__qaPeer);delete window.__qaPeer;DNSStudio.setMode('full');});}
  });
  let planned=0;const mids=new Set();
  for(const view of views){await load(page,view);await full(page);
   await check('planned-originals-expand-'+view.ID,async()=>{
    const cards=await page.locator('.planned-card').evaluateAll(xs=>xs.map(x=>({mid:x.dataset.mid,id:x.dataset.plannedId,hidden:!!x.closest('[data-copanel][hidden]')})));
    for(const c of cards){planned++;mids.add(c.mid);const input=page.locator('#moduleSearch');await input.fill(c.mid);const result=page.locator('.workspace-search-result').filter({hasText:c.id}).first();await result.click();
      const card=page.locator('[data-mid="'+c.mid+'"]');assert.ok(await card.isVisible(),c.mid);assert.equal(await card.locator('.vnum,.chart,.dpill').count(),0);
      const more=card.locator('.plan-details');if(await more.count()){if(!await more.evaluate(x=>x.open))await more.locator('summary').click();assert.equal(await more.evaluate(x=>x.open),true);}
      await input.fill('');
    }return cards;
   });
  }
  await check('planned-total-18-identities-16',async()=>{assert.equal(planned,18);assert.equal(mids.size,16);return{planned,identities:mids.size};});
  await load(page,views.find(x=>x.ID==='hr'));await full(page);
  await check('five-paused-cards-unfold',async()=>{
   assert.equal(await page.locator('.hr-paused-band [data-mid]').count(),5);
   const ids=await page.locator('.hr-paused-band [data-mid]').evaluateAll(xs=>xs.map(x=>x.dataset.mid));
   for(const id of ids){await page.locator('#moduleSearch').fill(id);await page.locator('.workspace-search-result').first().click();assert.equal(await page.locator('[data-mid="'+id+'"]').isVisible(),true);await page.locator('#moduleSearch').fill('');}
   assert.equal(await page.locator('.hr-paused-band .vnum,.hr-paused-band a[href^="http"]').count(),0);return ids;
  });
  await load(page,views.find(x=>x.ID==='product'));await page.evaluate(()=>DNSStudio.setMode('briefing'));await settle(page);
  await check('P36-blocked-close-no-raw-fallback',async()=>{
   const state=await page.evaluate(()=>({signed:DDATA._analytics.metrics['MOVE.P36.close'],resolved:DNSAnalytics.getMetric('MOVE.P36.close'),cost:DNSStudio.computeCostLens().find(x=>x.pid==='P36')}));
   fs.writeFileSync(path.join(output,'P36-blocked-close.json'),JSON.stringify(state,null,2));
   await page.screenshot({path:path.join(output,'P36-blocked-close.png')});
   assert.equal(state.signed.value,null);assert.equal(state.signed.quality_flag,'blocked');
   assert.equal(state.cost,undefined,'超期收盘已被Python阻断，当前成本简报不得回退实时价计算涨跌：'+JSON.stringify(state));
  });
  await check('product-candidate-cost-routing-modal-keyboard-psel',async()=>{
   const before=await page.evaluate(()=>JSON.stringify(PSEL));const cells=page.locator('.br-cost-cell');const count=await cells.count();assert.ok(count>0);
   const kinds=[];for(const trigger of await cells.all()){
    const tag=await trigger.evaluate(x=>x.tagName);kinds.push(tag);
    if(tag==='BUTTON'){await keyboard(page,page,trigger);assert.equal(await page.evaluate(()=>JSON.stringify(PSEL)),before);}
    else{assert.equal(tag,'A');assert.equal(await trigger.getAttribute('data-dashboard-page'),'strategy');assert.match(await trigger.getAttribute('href'),/index\.html$/);assert.match(await trigger.innerText(),/前往战略看板核对原卡/);}
   }
   if(kinds.includes('A')){await page.locator('a.br-cost-cell').first().click();await ready(page,'strategy');}
   return{cells:count,kinds,qualificationGuard:'P36-blocked-close-no-raw-fallback'};
  });
  await load(page,views.find(x=>x.ID==='strategy'));await full(page);
  await check('theme-reset-slot-drift-1px',async()=>{
   const bar=page.locator('.theme-filter-bar').first();assert.ok(await bar.isVisible());const host=bar.locator('..');
   const before=await host.boundingBox();const payload=await page.evaluate(()=>JSON.stringify(NEWS));
   const nonall=bar.locator('[data-theme-id]:not([data-theme-id="all"])').first();await nonall.click();await settle(page);
   const selected=await host.boundingBox();assert.ok(Math.abs(selected.height-before.height)<=1,JSON.stringify({before,selected}));
   await nonall.click();await settle(page);assert.equal(await bar.locator('[data-theme-id="all"]').getAttribute('aria-pressed'),'true');
   const after=await host.boundingBox();assert.ok(Math.abs(after.height-before.height)<=1);assert.equal(await page.evaluate(()=>JSON.stringify(NEWS)),payload);return{before,selected,after};
  });
  for(const skin of ['light','dark'])for(const width of [320,390]){
   await page.setViewportSize({width,height:1000});await load(page,views.find(x=>x.ID==='strategy'));
   await page.evaluate(s=>document.querySelector('#dns-dash').setAttribute('data-theme',s),skin);await settle(page);
   await check('nav-label-fit-'+skin+'-'+width,async()=>{
    const labels=await page.locator('.department-link').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(node);const text=range.getBoundingClientRect();return{label:node.textContent.trim(),box:{left:box.left,right:box.right,width:box.width},text:{left:text.left,right:text.right,width:text.width}};}));
    const bad=labels.filter(x=>x.text.left<x.box.left-1||x.text.right>x.box.right+1);assert.deepEqual(bad,[],JSON.stringify(labels));return labels;
   });
  }
  await page.setViewportSize({width:1440,height:1000});await load(page,views.find(x=>x.ID==='strategy'));
  for(const media of ['screen','print'])for(const skin of ['light','dark']){
   await page.emulateMedia({media});
   await page.evaluate(s=>document.querySelector('#dns-dash').setAttribute('data-theme',s),skin);await settle(page);
   await check((media==='print'?'print-':'')+'lens-text-contrast-'+skin,async()=>{
    const result=await page.locator('#deptLens').evaluate(host=>{
     const parse=s=>{const m=s.match(/[\d.]+/g);return m?[+m[0],+m[1],+m[2],m.length>3?+m[3]:1]:null;};
     const over=(fg,bg)=>[0,1,2].map(i=>fg[i]*fg[3]+bg[i]*(1-fg[3])).concat(1);
     const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
     return [...host.querySelectorAll('*')].filter(n=>n.getClientRects().length&&n.textContent.trim()&&[...n.childNodes].some(c=>c.nodeType===3&&c.textContent.trim())).map(n=>{
      const style=getComputedStyle(n);let fg=parse(style.color);const layers=[];for(let p=n;p;p=p.parentElement){let c=parse(getComputedStyle(p).backgroundColor);if(c)layers.push(c);}let bg=[255,255,255,1];for(const c of layers.reverse())bg=over(c,bg);fg=over(fg,bg);const a=lum(fg),b=lum(bg);const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);const fs=parseFloat(style.fontSize),bold=+style.fontWeight>=700;return{text:n.textContent.trim().slice(0,90),class:n.className,foreground:style.color,background:bg,ratio,required:fs>=24||fs>=18.66&&bold?3:4.5};
     });
    });
    fs.writeFileSync(path.join(output,'contrast-'+media+'-'+skin+'.json'),JSON.stringify(result,null,2));
    if(media==='print')await page.screenshot({path:path.join(output,'print-'+skin+'-contrast.png')});
    const bad=result.filter(x=>x.ratio+0.001<x.required);assert.deepEqual(bad,[]);return{count:result.length,min:Math.min(...result.map(x=>x.ratio))};
   });
  }
  await page.emulateMedia({media:'screen'});
  const legacy=process.env.DNS_QA_LEGACY_DIR;
  if(legacy){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'dns-wave2-legacy-'));
   try{for(const view of views)fs.copyFileSync(path.join(board,view.文件),path.join(temp,view.文件));
    const bAnalytics=process.env.DNS_QA_B_ANALYTICS||path.join(root,'legacy','data_analytics.js');
    fs.copyFileSync(bAnalytics,path.join(temp,'data.js'));
    await page.goto(pathToFileURL(path.join(temp,'product.html')).href);await ready(page,'product');await page.evaluate(()=>DNSStudio.setMode('briefing'));await settle(page);
    await check('B-product-four-cost-modal-keyboard-psel',async()=>{const before=await page.evaluate(()=>JSON.stringify(PSEL));const cells=page.locator('.br-cost-cell');assert.equal(await cells.count(),4);for(const trigger of await cells.all()){assert.equal(await trigger.evaluate(x=>x.tagName),'BUTTON');await keyboard(page,page,trigger);assert.equal(await page.evaluate(()=>JSON.stringify(PSEL)),before);}const crude=await page.evaluate(()=>DNSStudio.computeCostLens().find(x=>x.pid==='P36'));assert.equal(crude.val,'87.52');assert.equal(crude.date,'2026-12-17');assert.equal(Math.round(crude.pct*100)/100,1.26);});
    await page.goto(pathToFileURL(path.join(temp,'index.html')).href);await ready(page,'strategy');
    await check('B-matrix-128-locked-31',async()=>{assert.equal(await page.locator('.sla-wafer').count(),128);assert.equal(await page.locator('.sla-wafer.is-neutral-locked').count(),31);});
    fs.copyFileSync(path.join(legacy,'data.js'),path.join(temp,'data.js'));
    for(const view of views){await page.goto(pathToFileURL(path.join(temp,view.文件)).href);await ready(page,view.ID);
     await check('legacy-fallback-'+view.ID,async()=>{assert.equal(await page.evaluate(()=>DNSAnalytics.isAvailable()),false);assert.equal(await page.locator('#deptLens').isVisible(),true);assert.deepEqual(await page.evaluate(()=>DNSStudio.computeTopMovers(6)),[]);if(view.ID==='strategy'){assert.equal(await page.locator('.sla-wafer').count(),128);assert.equal(await page.locator('.sla-wafer.is-neutral-locked').count(),31);}});
    }
   }finally{fs.rmSync(temp,{recursive:true,force:true});}
  }
  if(process.env.DNS_QA_SKIP_SCREENS!=='1'){
   for(const skin of ['light','dark'])for(const width of [320,390,768,1440])for(const view of views){
    await page.setViewportSize({width,height:1000});await page.goto(pathToFileURL(path.join(board,'数据看板-单文件版.html')).href+'#page='+view.ID);
    const frame=await(await page.locator('[data-dashboard-frame]').elementHandle()).contentFrame();await ready(frame,view.ID);
    await frame.evaluate(skin=>{document.querySelector('#dns-dash').setAttribute('data-theme',skin);document.querySelector('#dns-dash').dispatchEvent(new CustomEvent('dns:theme-change'));},skin);await settle(frame);await page.waitForTimeout(1700);
    await check('offline-'+skin+'-'+width+'-'+view.ID,async()=>{assert.equal(await frame.locator('#deptLens').isVisible(),true);assert.equal(await frame.locator('.workspace-metric').count(),3);assert.equal(await frame.evaluate(()=>DNSAnalytics.isAvailable()),true);assert.ok(await frame.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));});
    const name=skin+'-'+width+'-'+view.ID+'.png';await page.screenshot({path:path.join(output,name)});screens.push(name);
   }
   await page.setViewportSize({width:1440,height:1000});await load(page,views.find(x=>x.ID==='strategy'));await full(page);
   await page.emulateMedia({media:'print'});await settle(page);await page.pdf({path:path.join(output,'print-strategy.pdf'),format:'A4',printBackground:true});await page.screenshot({path:path.join(output,'print-strategy.png'),fullPage:true});
  }
  await require('./wave3_additional.cjs')({context,board,output,views,check});
  await check('zero-uncaught-page-errors',async()=>assert.deepEqual(errors,[]));
 }finally{await context.close();await browser.close();fs.writeFileSync(path.join(output,'wave2-browser-result.json'),JSON.stringify({checks,errors,network,screens,pass:checks.filter(x=>x.status==='pass').length,fail:checks.filter(x=>x.status==='fail').length},null,2));}
 if(checks.some(x=>x.status==='fail'))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2;});
