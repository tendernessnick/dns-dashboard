const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const executablePath=path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
(async()=>{
 const origin=process.argv[2],dest=process.argv[3],checks=[],bad=[],external=[];
 const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
 const add=(name,ok,msg)=>{checks.push({name,ok,detail:msg});if(!ok)bad.push(name)};
 try{
  const ctx=await b.newContext({viewport:{width:1450,height:965},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  let post=0;
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin){external.push(u.hostname);return r.abort()}
    if(r.request().method()==='POST'){
      const data=r.request().postDataJSON();post++;
      add('服务输入仅限本次问题和已核实的证据 '+post,u.pathname==='/api/interpret'&&Object.keys(data).every(k=>['question','mode','scope','facts'].includes(k))&&data.facts.length<=8&&!JSON.stringify(data).includes('NO-EXPORT-TEST'));
    }
    return r.continue();
  });
  const p=await ctx.newPage();
  p.on('pageerror',e=>bad.push(e.message));p.setDefaultTimeout(15000);
  await p.goto(origin+'/marketing.html');
  await p.locator('[data-da-tool="forecast"]').click();
  await p.locator('[data-market-view="private"]').click();
  await p.locator('[aria-label="本机月销量两列数据"]').fill('NO-EXPORT-TEST');
  await p.locator('[data-da-tool="market"]').click();
  await p.locator('#daTalk').click();await p.locator('#daAIEnabled').waitFor({state:'visible'});
  add('便携版 AI 可用',await p.locator('#daAIEnabled').isChecked());
  async function ask(q,re,should=true){
    const n=post, input=p.locator('#daTalkBox textarea');
    await input.fill(q);await input.press('Enter');
    const box=p.locator('.da-reply').last();await box.waitFor();
    if(should)await p.locator('#daTalkBox').getByRole('button',{name:'停止解读'}).waitFor({state:'hidden',timeout:82000});
    const s=await box.innerText();
    add(q,re.test(s)&&(!should?post===n:post===n+1&&s.includes('本机 AI 解读')&&s.includes('Qwen2.5')&&/金额覆盖|走量款与销售额|币种待核|同款变化|商品范围/.test(s)),s.slice(0,780));
  }
  await ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？',/68,346.*1,176,636\.47/s);
  await p.screenshot({path:path.join(dest,'便携模型-品牌对比.png')});
  await ask('美国 Anker 扩展坞同款变化',/47,634.*65,740.*3,160,306\.24/s);
  await ask('日本 Anker 充电宝销售额',/币种待核/);
  await ask('美国站扩展坞 Anker 实际销量扣掉退货后多少？',/净销售|店铺|实绩/,false);
  await ask('B0DXJQT19B 预估月销量和销售额多少？',/18,417.*478,657\.83/s);
  add('本机请求数与外发检查',post===4&&!external.length,external);
 }catch(e){bad.push(String(e.message).slice(0,360))}
 finally{await b.close();fs.writeFileSync(path.join(dest,'本机竞品问答.json'),JSON.stringify({checks,bad,external},null,2));console.log('本机模型',checks.length,'问题',bad);if(bad.length)process.exitCode=1}
})();
