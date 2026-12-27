'use strict';
/* 不开启 --live 时拦截外网，用可复核的接口样例验证交互。--live 仅查证消耗 1 轮，模型已启用时合计 3 轮。 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const pw=(()=>{try{return require('playwright')}catch{return require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))}})();
const site='https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com';
const endpoint='https://nick-cloudbase-d9gkay1fica10168c-1477032709.ap-shanghai.app.tcloudbase.com/dns-board-chat-v1';
const executable=process.env.CHROME_PATH||path.join(process.env.LOCALAPPDATA||'','ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const dir=path.resolve(process.argv[2]||'看板'),out=path.resolve(process.argv[3]||'._pipeline/chat_browser');
fs.mkdirSync(out,{recursive:true});
const live=process.argv.includes('--live');
const verifyFlash=process.argv.includes('--expect-flash-max');
if(verifyFlash&&!live)throw Error('核对线上模型需要同时开启 --live');
const report={mode:live?'真实线上':'本机拦截接口样例',checks:[],errors:[],pages:[],api:[]};
const ok=(label,v)=>{report.checks.push({label,pass:!!v});assert.ok(v,label)};
const later=t=>new Promise(r=>setTimeout(r,t));
const count=()=>report.api.filter(a=>a.method==='POST').length;
const sampleWeb=[{title:'绿联科技近期公告',ref:'深交所 · 301606 · 2026-12-24',fact:'仅核对公告标题和日期。',url:'https://disc.static.szse.cn/download/disc/disk03/finalpage/2026-12-24/a60423e9-f393-4460-8b12-52722d6c30d6.PDF'}];
async function main(){
  const b=await pw.chromium.launch({headless:true,...(fs.existsSync(executable)?{executablePath:executable}:{}),args:['--disable-gpu','--disable-background-networking']});
  let p,context;
  const save=()=>fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify(report,null,2));
  let responseMode='ok',ready=true,bodySent;
  try{
    context=await b.newContext({viewport:{width:1440,height:945},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce',acceptDownloads:true});
    p=await context.newPage();p.setDefaultTimeout(live?65000:12000);
    p.on('pageerror',e=>report.errors.push(e.message.slice(0,180)));
    if(!live)await context.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.href===endpoint){
        const headers={'access-control-allow-origin':site,'access-control-allow-headers':'Content-Type,X-DNS-Panel','access-control-allow-methods':'GET, POST, OPTIONS'};
        const method=r.request().method();
        if(method==='OPTIONS')return r.fulfill({status:204,headers});
        if(method==='GET')return r.fulfill({headers,json:{v:1,ready,model:ready?'glm-5.4':null,limit:100,external:true}});
        bodySent=r.request().postDataJSON();
        if(responseMode==='delay'){await later(900);return r.fulfill({headers,json:{code:'answered',answer:'已经停止的内容不应出现'}}).catch(()=>{})}
        if(responseMode==='limit')return r.fulfill({headers,status:429,json:{code:'day',quota:{day:'2026-12-27',limit:100,used:100}}});
        if(responseMode==='unavailable')return r.fulfill({headers,status:503,json:{code:'quota_unavailable'}});
        const q=bodySent.question;const answer=bodySent.web?'本次补充查看了绿联科技的公告标题，详细内容请查原文。[W1]':
          /美国扩展坞|上面|这两家/.test(q)?'Anker 预估月销 68,346 件，已知销售额 $3,686,560.40。UGREEN 为 26,540 件和 $1,176,636.47。两者相差 41,806 件。[K1]\n核对走量款和已知销售额最高的商品，注意金额覆盖率。[K1]':'请先核对材料日期和样本口径。[K1]';
        return r.fulfill({headers,json:{v:1,ready,answer:ready?answer:'',code:ready?'answered':'sources',model:ready?'glm-5.4':null,web:bodySent.web?sampleWeb:[],quota:{day:'2026-12-27',limit:100,used:3}}});
      }
      if(u.origin!==site)return r.abort();
      const file=path.resolve(dir,'.'+decodeURIComponent(u.pathname));
      if(!file.startsWith(dir+path.sep)||!fs.existsSync(file))return r.abort();
      return r.fulfill({path:file});
    });
    p.on('request',r=>{if(r.url()===endpoint){const x={method:r.method()};if(x.method==='POST'){x.size=Buffer.byteLength(r.postData()||'');bodySent=r.postDataJSON()}report.api.push(x)}});
    if(verifyFlash){
      report.modelTurns=[];
      p.on('response',async res=>{
        if(res.url()!==endpoint||res.request().method()!=='POST')return;
        try{
          const v=await res.json();
          report.modelTurns.push({status:res.status(),code:v.code,model:v.model,effort:v.reasoning_effort,
            input:v.usage?.input,output:v.usage?.output,used:v.quota?.used,limit:v.quota?.limit,
            external:v.web?.length,publicOnly:!/(reasoning_content|DNS_GLM_STANDARD_KEY|\b[a-f0-9]{30,}\.[\w-]{12,})/i.test(JSON.stringify(v))});
        }catch{report.errors.push('模型回执不可读')}
      });
    }
    const box=p.locator('#daTalkBox'),input=box.locator('textarea'),feed=box.locator('.da-talk-feed');
    const open=async(id,hash='')=>{
      const file=id==='strategy'?'index':id;
      const url=live?site+'/?department='+id+hash:site+'/'+file+'.html'+hash;
      await p.goto(url,{waitUntil:'domcontentloaded',timeout:85000});
      if(live){
        const notice=p.getByText(/^(确定访问|继续访问)$/).first();
        await notice.or(p.locator('#daTalk')).first().waitFor({state:'visible',timeout:58000});
        if(await notice.isVisible()){
          report.notices=(report.notices||0)+1;
          await notice.click({timeout:22000});
        }
      }
      await p.waitForFunction(id=>window.PAGE_INFO?.id===id&&document.getElementById('daTalk')&&window.DNSOnlineChat,id,{timeout:70000});
      const meta=await p.evaluate(()=>({page:PAGE_INFO.id,build:DDATA._snapshot.build_id,rows:DDATA._rivals.nodes.reduce((n,z)=>n+z.rows.length,0),nodes:DDATA._rivals.nodes.length,cards:document.querySelectorAll('.card[data-mid],.cco[data-mid]').length}));
      report.pages.push(meta);ok(id+' 商品数据完整',meta.rows===35031&&meta.nodes===99);ok(id+' 五部门入口唯一',await p.locator('#daTalk').count()===1);
      if(!hash)await p.locator('#daTalk').click();
      await box.waitFor({state:'visible'});ok(id+' 对话框已打开',await input.isVisible());
    };
    const connected=async()=>{await p.waitForFunction(()=>document.querySelector('#dcCloud')?.getAttribute('aria-pressed')==='true'&&!document.querySelector('#daTalkBox button[type=submit]')?.disabled);};
    const toggle=async()=>{await box.locator('#dcCloud').click();await connected()};
    const submit=async q=>{await input.fill(q);await input.press('Enter')};
    const ask=async q=>{let n=await feed.locator('.da-turn').count();await submit(q);await p.waitForFunction(n=>document.querySelectorAll('#daTalkBox .da-turn').length>n&&!document.querySelector('#daTalkBox .dc-working'),n);return feed.locator('.da-turn').last()};
    const snap=async name=>{await box.screenshot({path:path.join(out,name+'.png')})};
    const fits=async(name)=>{const sizes=await box.evaluate(e=>[e,...e.querySelectorAll('.da-talk-inner,.da-context,.da-talk-feed,.da-compose,.dc-result')].map(a=>[a.className,a.clientWidth,a.scrollWidth]));ok(name+' 没有横向溢出',!sizes.some(a=>a[1]+2<a[2]));ok(name+' 可以输入与发送',await box.locator('button[type=submit]').isVisible()&&await input.isVisible())};
    for(const id of ['strategy','product','design','hr','marketing']){
      await open(id);const n=count();
      const q=id==='hr'?'海能的岗位和薪资如何？':'美国扩展坞 Anker 和 UGREEN 的销量与销售额？';
      const row=await ask(q);ok(id+' 本地可取数',id==='hr'?/海能/.test(await row.innerText()):/68,346/.test(await row.innerText()));
      ok(id+' 本地提问不外发',count()===n);await box.getByText('清空对话',{exact:true}).click();
      await toggle();ok(id+' AI 状态',!/正在连接|仅本地可用/.test(await box.locator('.da-badge').innerText()));
      if(id==='marketing')await snap('市场部对话入口');
      await fits(id);
      if(id==='hr'){
        await box.locator('#daTalkScope').selectOption('hr');ok('招聘禁止联网补充',!await box.locator('#dcWeb').isVisible());
        await box.locator('#daTalkScope').selectOption('selected');ok('自选禁止联网补充',!await box.locator('#dcWeb').isVisible());
        await box.locator('#daTalkScope').selectOption('page');ok('当前部门不调用外部来源',!await box.locator('#dcWeb').isVisible());
      }
      await input.press('Escape');await box.waitFor({state:'hidden'});ok(id+' 可关闭',!await box.isVisible());
    }
    await open('marketing','#work-chat');await connected();
    const flag=await box.locator('.da-badge').innerText();report.model=flag;
    if(verifyFlash)ok('访客入口显示指定模型',flag.toLowerCase()==='glm-5.3-flash');
    const switcher=box.locator('#dcWeb');
    const guard=count();await submit('请查我的手机号 13800138000');
    ok('隐私内容未进入历史和请求',count()===guard&&await feed.locator('.da-turn').count()===0);
    await input.fill('');await input.fill('换行');await input.press('Shift+Enter');ok('换行不提交',(await input.inputValue()).includes('\n'));
    const r1=await ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？');
    if(!live||/glm/i.test(flag)){
      ok('模型回答有引用',await r1.locator('.dc-ref').count()>0);
      const text=(await r1.locator('.dc-paragraphs').innerText()).replace(/[,，\s]/g,'');
      ok('解读列出两家样本销量与已知销售额',['68346','26540','3686560.4','1176636.47'].every(x=>text.includes(x)));
      await r1.locator('.dc-ref').first().click();ok('引用回到原始数据',/68,346/.test(await r1.locator('.dc-cite').first().innerText()));
      await snap('引用回查');
      ok('摘要字段限定',bodySent.docs.length===1&&bodySent.docs.every(d=>Object.keys(d).sort().join(',')==='fact,ref,title'));
      ok('不回传全部数据或个人输入',!/_rivals|13800138000|_snapshot|cookie|https:/.test(JSON.stringify(bodySent)));
      const r2=await ask('结合上面的结果，下一步该核对什么？');
      ok('追问沿用有效主题',bodySent.prior.includes('Anker')&&bodySent.docs[0].fact.includes('68,346'));
      ok('追问回复仍能回查看板',await r2.locator('.dc-ref').count()>0&&/\[K1\]/.test(await r2.locator('.dc-paragraphs').innerText()));
      await snap('连续追问');
      if(!live){
        await box.locator('#daTalkScope').selectOption('reports');await ask('奥海半年报营收和利润为什么不同步？');
        ok('切换范围清除上文',!bodySent.prior&&!JSON.stringify(bodySent.docs).includes('UGREEN'));
        await box.locator('#daTalkScope').selectOption('all');await box.getByText('清空对话',{exact:true}).click();
        await p.evaluate(()=>window.dropTestSource=DNSChatSources.register({visibility:'public',id:'M984',title:'线材专刊',pages:['marketing'],items:[{title:'钛合金接插件放行',date:'2026-12-27',summary:'公开测试内容',url:'https://example.org/read',billing:'不得外发'}]}));
        await ask('M984 线材专刊');ok('实时新增模块已被读到',bodySent.docs?.[0].fact.includes('钛合金接插件')&&!JSON.stringify(bodySent).includes('不得外发'));
        await p.evaluate(()=>window.dropTestSource());const prev=count();await ask('M984 线材专刊');ok('撤销模块不再被读到',count()===prev);
      }
    }else{
      ok('未配置模型明确提示',/模型尚未接通/.test(await box.innerText()));ok('模型未启用仍可查看数值',/68,346/.test(await r1.innerText()));
    }
    await box.getByText('清空对话',{exact:true}).click();
    await switcher.check();const ref=await ask('绿联科技最新公告');
    if(!live||/glm/i.test(flag)){
      ok('联网解读指向公告原文',/\[W\d+\]/.test(await ref.locator('.dc-paragraphs').innerText()));
      await ref.locator('.dc-ref').filter({hasText:/\[W\d+\]/}).first().click();
      ok('换到公告问题已清除竞品上文',!bodySent.prior&&!JSON.stringify(bodySent.docs).includes('68,346'));
    }
    ok('公告来源网址可打开',await ref.locator('.dc-reference-box a[href^="https://disc.static.szse.cn/"],.dc-reference-box a[href^="https://static.cninfo.com.cn/"]').count()>0);
    ok('联网来源有日期与标题',/绿联/.test(await ref.locator('.dc-sources').textContent())&&/2026-/.test(await ref.locator('.dc-sources').textContent()));
    await snap('公告来源');
    const [dl]=await Promise.all([p.waitForEvent('download'),box.getByText('导出问答',{exact:true}).click()]);
    const csv=fs.readFileSync(await dl.path(),'utf8');ok('导出保留外部证据',csv.includes('[W1]')&&csv.includes('绿联')&&!csv.includes('13800138000'));
    await p.setViewportSize({width:390,height:844});await fits('手机');await snap('手机联网');
    await p.evaluate(()=>document.documentElement.dataset.theme='dark');await snap('手机暗色');await fits('暗色');
    await p.setViewportSize({width:360,height:640});await fits('窄屏');await p.setViewportSize({width:844,height:390});await fits('横屏');
    await p.setViewportSize({width:1280,height:850});
    if(!live){
      await switcher.uncheck();
      responseMode='limit';const cap=await ask('美国扩展坞 Anker 的销量');ok('100 轮封顶有提示',/100 轮已用完/.test(await cap.innerText()));
      responseMode='unavailable';const down=await ask('美国扩展坞 Anker 的销量');ok('额度异常仍保留查数',/暂停模型调用/.test(await down.innerText())&&/68,346/.test(await down.innerText()));
      responseMode='delay';await submit('美国扩展坞 Anker 的销量');await box.getByText('停止',{exact:true}).click();await later(1100);
      ok('停止后不写回旧回答',!(await feed.innerText()).includes('已经停止的内容不应出现')&&(await feed.innerText()).includes('已停止等待'));
      await submit('美国 Anker 扩展坞销量');await box.getByText('清空对话',{exact:true}).click();await later(1100);
      ok('清空中止请求并清除消息',!await feed.locator('.da-turn').count()&&!/已经停止/.test(await feed.innerText()));
      ready=false;responseMode='ok';await box.locator('#dcLocal').click();await toggle();await switcher.check();await ask('绿联科技最新公告');
      ok('无密钥联网只发问题',bodySent.mode==='search'&&!bodySent.docs.length&&!bodySent.prior);
    }
    if(verifyFlash){
      ok('三个问题各自只发送一轮',count()===3&&report.modelTurns.length===3);
      ok('线上各轮均使用指定模型、最高思考强度及全站额度',report.modelTurns.every(x=>x.status===200&&x.code==='answered'&&x.model==='glm-5.3-flash'&&x.effort==='max'&&x.input>0&&x.output>0&&x.limit===100&&x.publicOnly));
      ok('仅联网提问命中外部原文',report.modelTurns.every((x,i)=>i===2?x.external>0:x.external===0));
    }
    ok('没有页面运行错误',!report.errors.length);
    console.log(report.mode,report.checks.length+' 项通过',report.model,'云请求',count());save();
  }catch(e){
    if(p)await p.screenshot({path:path.join(out,'失败位置.png')}).catch(()=>{});
    report.failure=e.message.slice(0,600);save();throw e;
  }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
