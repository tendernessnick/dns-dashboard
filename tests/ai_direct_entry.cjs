'use strict';
/* 真实冷访。只验证到入口和服务状态，不发送用户问题、不消耗模型轮数。 */
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const pw=(()=>{try{return require('playwright')}catch{return require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))}})();
const bin=process.env.CHROME_PATH||path.join(process.env.LOCALAPPDATA||'','ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const app='https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/';
const cdn='https://nick-cloudbase-d9gkay1fica10168c-1477032709.tcloudbaseapp.com/dns-dashboard/';
const cases=[[app,'','marketing'],[cdn,'','marketing'],[app,'?department=hr','hr']];
const result=[];
(async()=>{
 const b=await pw.chromium.launch({headless:true,...(fs.existsSync(bin)?{executablePath:bin}:{})});
 try{
   for(const [host,search,want] of cases){
     const c=await b.newContext({viewport:{width:1280,height:880},reducedMotion:'reduce',locale:'zh-CN'}),p=await c.newPage();
     p.setDefaultTimeout(45000);let outbound=0,notices=0;const errors=[];
     p.on('pageerror',e=>errors.push(e.message.slice(0,110)));
     p.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/dns-board-chat-v1'))outbound++});
     await p.goto(host+'chat.html'+search,{waitUntil:'domcontentloaded',timeout:58000});
     const notice=p.getByText(/^(确定访问|继续访问)$/).first(),talk=p.locator('#daTalkBox');
     await notice.or(talk).first().waitFor({state:'visible'});
     if(await notice.isVisible()){notices++;await notice.click()}
     await talk.waitFor({state:'visible'});
     await p.waitForFunction(()=>document.querySelector('#dcCloud')?.getAttribute('aria-pressed')==='true'&&!document.querySelector('#daTalkBox button[type=submit]')?.disabled);
     const x=await p.evaluate(()=>({page:PAGE_INFO.id,build:DDATA._snapshot.build_id,hash:location.hash,flag:document.querySelector('#daTalkBox .da-badge')?.innerText}));
     result.push({...x,host,notices,outbound,errors});console.log(want,x.page,x.hash,x.flag,notices,outbound);
     assert.equal(x.page,want);assert.equal(x.hash,'#work-chat');assert.notEqual(x.flag,'仅本地可用');assert.equal(outbound,0);assert.deepEqual(errors,[]);
     await c.close();
   }
 }finally{
   await b.close();
   if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2));
 }
})().catch(e=>{console.error(e);process.exitCode=1});
