'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL,fileURLToPath}=require('node:url');
const {chromium,executablePath}=require('./浏览器环境.cjs');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'._pipeline/qa/navigation');
const nav=path.join(root,'项目导航.html'),url=f=>pathToFileURL(path.join(root,f)).href;
fs.mkdirSync(out,{recursive:true});
const results={navigation:[],errors:[],failures:[],network:[],direct:[],widths:[]};
(async()=>{
 const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
 const c=await b.newContext({offline:true,viewport:{width:1360,height:950},reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai'});
 try{
  await c.route(/^https?:\/\//,r=>{results.network.push(new URL(r.request().url()).origin);return r.abort()});
  const p=await c.newPage();p.setDefaultTimeout(8500);p.on('pageerror',e=>results.errors.push(e.message.slice(0,175)));
  await p.goto(pathToFileURL(nav).href);
  const index=JSON.parse(await p.locator('#catalog').textContent());results.build=index.build;
  assert.equal(index.modules.length,new Set(index.modules.map(m=>m.id)).size);
  for(const m of index.modules)assert.ok(fs.existsSync(path.join(root,m.file)),m.file);
  const anchors=await p.locator('a[href]').evaluateAll(links=>links.map(a=>a.href));
  for(const link of anchors){
    if(link==='http://127.0.0.1:8791/')continue;
    const target=fileURLToPath(new URL(link));assert.ok(target.startsWith(root+path.sep)&&fs.existsSync(target),target)}
  for(const w of [1360,960,390,360]){
    await p.setViewportSize({width:w,height:920});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    results.widths.push(w);
    if(w===1360||w===390)await p.screenshot({path:path.join(out,'导航-'+w+'.png')});
  }
  await p.setViewportSize({width:1360,height:950});
  const search=p.locator('#query');await p.keyboard.press('/');
  assert.equal(await search.evaluate(i=>i===document.activeElement),true);
  await search.fill('P258');assert.equal(await p.locator('article.row').count(),1);
  assert.equal(await p.locator('article.row').getAttribute('data-module'),'M113');
  await p.keyboard.press('Escape');await p.locator('#filters [data-value="new"]').click();
  assert.equal(await p.locator('article.row').count(),7);
  await p.locator('#filters [data-value="gaps"]').click();assert.equal(await p.locator('article.row').count(),8);
  await p.locator('#depts [data-value="hr"]').click();assert.equal(await p.locator('article.row').count(),12);
  await search.fill('M119');await search.press('Enter');
  await p.locator('[data-module-number="M119"].workspace-highlight').waitFor({state:'visible',timeout:15000});
  assert.equal(await p.evaluate(()=>PAGE_INFO.id),'hr');
  assert.equal(await p.evaluate(()=>DDATA._snapshot.build_id),index.build);
  await p.goto(url('项目导航.html'));await p.locator('#next').click();assert.equal(await p.locator('#page').textContent(),'2 / 11');
  await p.locator('#prev').click();await search.fill('不存在的模块__');assert.equal(await p.locator('article').count(),0);
  await p.locator('#reset').click();
  for(const info of index.pages){
    const list=index.modules.filter(m=>m.pages.includes(info.id));
    const first=list.find(m=>m.state==='本地专题')||list.find(m=>m.id==='M095')||list[0];
    await p.goto(url('看板/'+info.file)+'#module-'+first.id,{waitUntil:'load',timeout:30000});
    await p.locator('[data-module-number="'+first.id+'"].workspace-highlight').waitFor({state:'visible',timeout:12000});
    const initial=await p.evaluate(()=>({id:PAGE_INFO.id,build:DDATA._snapshot.build_id,focus:document.activeElement.dataset.moduleNumber}));
    assert.equal(initial.id,info.id);assert.equal(initial.build,index.build);
    results.direct.push(initial);
    const coverage=await p.evaluate(async ids=>{
      const row=[];
      for(const id of ids){
        const hash='#module-'+id;
        if(location.hash!==hash){
          const changed=new Promise(done=>window.addEventListener('hashchange',done,{once:true}));location.hash=hash;await changed;
        }
        await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
        const all=document.querySelectorAll('[data-module-number="'+id+'"]'),el=all[0];
        const r=el?.getBoundingClientRect();
        row.push({id,ok:all.length===1&&el.classList.contains('workspace-highlight')&&!el.closest('[hidden]')&&
          r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&document.activeElement===el});
      }
      return row;
    },list.map(x=>x.id));
    results.navigation.push({page:info.id,total:coverage.length,ok:coverage.filter(x=>x.ok).length});
    for(const x of coverage)if(!x.ok)results.failures.push([info.id,x.id]);
  }
  assert.deepEqual(results.errors,[]);assert.deepEqual(results.network,[]);assert.deepEqual(results.failures,[]);
  console.log('项目导航通过',results.navigation.reduce((a,v)=>a+v.ok,0),'个部门内定位，未发起外部访问');
 }finally{fs.writeFileSync(path.join(out,'navigation.json'),JSON.stringify(results,null,2));await b.close()}
})().catch(e=>{console.error(e.message.slice(0,530));process.exitCode=1});
