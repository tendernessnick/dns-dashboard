'use strict';
// 在封装后的网页中操作，独立读取 DOM 与下载文件。全程禁用网络和真实模型。
const {chromium,executablePath}=require('./浏览器环境.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const base=path.resolve(process.argv[2]||process.env.DNS_BOARD_DIR||'看板');
const out=path.resolve(process.argv[3]||'._pipeline/qa/boss-focus');
fs.mkdirSync(out,{recursive:true});
const report={passed:[],errors:[],outbound:[],builds:[]};
const check=(name,ok)=>{assert.ok(ok,name);report.passed.push(name)};
async function verify(){
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
  const c=await browser.newContext({offline:true,reducedMotion:'reduce',acceptDownloads:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:950}});
  const p=await c.newPage();p.setDefaultTimeout(5000);
  p.on('pageerror',e=>report.errors.push(e.message.slice(0,250)));
  p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,150))});
  await c.route(/^https?:\/\//,r=>{report.outbound.push(new URL(r.request().url()).origin);return r.abort()});
  try{
    for(const solo of (process.argv.includes('--preview')?[false]:[false,true])){
      const source=solo?'单文件':'人力页',test=(s,ok)=>check(source+' · '+s,ok);
      await p.setViewportSize({width:1440,height:950});
      const uri=pathToFileURL(path.join(base,solo?'数据看板-单文件版.html':'hr.html')).href;
      await p.goto(uri+(solo?'#page=hr':''),{timeout:45000,waitUntil:'load'});
      if(solo)await p.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.PAGE_INFO?.id==='hr',null,{timeout:30000});
      const f=solo?await (await p.locator('iframe').first().elementHandle()).contentFrame():p;
      const at=s=>f.locator(s).first(),text=s=>at(s).innerText(),click=s=>at(s).click(),option=(s,v)=>at(s).selectOption(v);
      const view=v=>click('[data-bp-view="'+v+'"]'),total=()=>text('#hrtExpSummary');
      const capture=async(name,s='#hr-explorer')=>{
        if(solo)return;
        if(s)await at(s).evaluate(n=>n.scrollIntoView({block:'start',behavior:'instant'}));
        await p.waitForTimeout(90);await p.screenshot({path:path.join(out,name+'.png')});
      };
      const download=async s=>{
        const file=p.waitForEvent('download',{timeout:12000});await click(s);const result=await file;
        const content=fs.readFileSync(await result.path(),'utf8').replace(/^\ufeff/,'');
        return {name:result.suggestedFilename(),lines:content.split(/\r?\n/),content};
      };
      const ask=async (prompt=null,open=true)=>{
        if(open)await click('#daTalk');
        const input=at('#daTalkBox textarea');if(prompt)await input.fill(prompt);
        const count=await f.locator('#daTalkBox .da-turn').count();
        await input.press('Enter');
        const reply=f.locator('#daTalkBox .da-turn').nth(count).locator('.da-reply');
        await reply.waitFor({state:'attached'});
        const value=await reply.innerText();await input.press('Escape');await at('#daTalkBox').waitFor({state:'hidden'});return value;
      };
      await at('#bpTrack').waitFor({state:'visible',timeout:16000});
      const snap=await f.evaluate(()=>({n:DDATA._hrTalent?.totals?.n,day:DDATA._hrTalent?.cutoff_date,id:DDATA._snapshot.build_id,
        errors:document.querySelectorAll('.bp-root .da-alert').length,first:document.querySelector('.hrt-module')?.id,
        visible:document.querySelector('#dns-dash').dataset.hrChannel}));
      report.builds.push(snap.id);
      test('首屏优先选择 BOSS 岗位，沿用同一份画像',!snap.errors&&snap.first==='hr-explorer'&&snap.visible==='boss'&&snap.n>0);
      const ref=snap.day==='2026-12-26';
      const before=await total();
      test('挂牌与月薪分母分开',!ref||before.includes('1,935')&&before.includes('1,931')&&before.includes('4 条时薪')&&before.includes('1,623')&&before.includes('308'));
      const matrix=await f.locator('.bp-matrix tbody tr').allInnerTexts();
      test('起薪、中点、顶薪分别计算',!ref||matrix[0].includes('18\t25\t30')&&matrix[1].includes('22.5\t32.5\t45')&&matrix[2].includes('30\t40\t55'));
      await capture('01-人力岗位总览');
      if(ref){
        await click('#bpCompare>summary');
        const table=await text('#bpCompare');
        test('同一口径分公司比较，有效分母与小样本分开',table.includes('1,122')&&table.includes('614')&&table.includes('仅看个例'));
        await option('#bpCompareBy','role');await option('#bpCompareMetric','hi');
        const comparison=await download('#bpGroupExport');
        test('分组导出十项职能，单列时薪与未标项',comparison.lines.length===11&&comparison.lines.slice(1).every(l=>l.includes('BOSS直聘')&&l.includes('顶薪'))&&comparison.content.includes('研发技术')&&!/猎聘|智联招聘/.test(comparison.content));
        await capture('08-职能薪酬对比','#bpCompare');
        await click('#bpCompare>summary');
      }
      await click('[data-bp-track="rd"]');await click('[data-bp-track="firmware"]');
      test('筛选嵌入式并重算',!ref||/141 条/.test(await total())&&/35 K/.test(await total())&&(await text('.bp-bars')).includes('116 条'));
      await capture('02-嵌入式');
      await click('.bp-actionbar .bp-inline:nth-last-child(2)');
      const payAnswer=await ask(null,false);
      test('按筛选查数且引用本批',/BOSS/.test(payAnswer)&&payAnswer.includes(snap.day)&&(!ref||/141 条/.test(payAnswer)&&/30\.00 \/ 35\.00 \/ 45\.00/.test(payAnswer)));
      if(ref){
        await option('#hrtFCo',{label:'绿联科技'});
        test('筛选不丢岗位方向',/19 条/.test(await total())&&(await at('#bpTrack').inputValue())==='firmware');
        const file=await download('#bpExport');
        test('导出同公司全部 19 条，无其他招聘平台或敏感字段',file.name.includes('BOSS')&&file.lines.length===20&&file.lines.slice(1).every(x=>x.includes('绿联科技')&&x.includes('BOSS直聘')&&x.includes('嵌入式'))&&!/智联招聘|猎聘|job_detail|先生|女士|https?:/.test(file.content));
        test('按方向提问复用页面筛选',/19 条/.test(await ask('绿联的嵌入式岗位薪资上下四分位数？')));
        test('按标题问只算字面出现',/9 条/.test(await ask('绿联标题包含“嵌入式”的岗位有多少？')));
        await view('list');await click('.hrt-table .bp-job');
        const job=await text('.bp-modal');
        test('逐岗原文及主体',/绿联科技股份有限公司/.test(job)&&/薪资原文/.test(job)&&/平台发布日期未知/.test(job)&&/没有 JD/.test(job));
        await p.keyboard.press('Escape');await view('overview');await click('#hrtClearAll');
        test('清空回到完整基线',await total()===before);
        await option('#bpTrack','cable');
        test('产品管理缺证据时不混用测试岗',/没有匹配/.test(await text('.bp-panel'))&&await at('#bpExport').isDisabled());
        await click('.bp-filter .bp-inline');test('跨职能标题由用户主动展开',(await at('#bpTrack').inputValue())==='title-cable'&&!(await at('#bpExport').isDisabled()));
        await click('#hrtClearAll');await option('#hrtFCo',{label:'佳禾智能'});
        test('小样本保护',/不足 10/.test(await total())&&!(await f.locator('.bp-matrix').count()));
        await click('#hrtClearAll');await click('.bp-extra summary');await option('#bpPay','hourly');
        test('时薪 4 条独立',/4 条时薪/.test(await total())&&/无月薪样本/.test(await total())&&!/32\.5/.test(await total()));
        const hourly=await download('#bpExport');
        test('时薪导出无月薪换算',hourly.lines.length===5&&hourly.lines.slice(1).every(s=>s.includes('元/时')&&s.includes('","","","","",')));
        await click('#hrtClearAll');await option('#bpPay','unmarked');
        test('未标薪数不补 12 薪',/308 条/.test(await total())&&/0 条月薪未标/.test(await total())===false);
        await click('#hrtClearAll');if(await at('.bp-extra').evaluate(n=>n.open))await click('.bp-extra summary');
        await view('watch');const watch=await text('.bp-tracking');
        test('首批不报全量新增，未知不作零',/首批完整基线/.test(watch)&&/待对照/.test(watch)&&/发布日期/.test(watch)&&!/新增 0 条/.test(watch));
        await capture('03-上新跟踪');
        test('基线公司职能矩阵不把基线列为新增',(await text('.bp-watchtable')).includes('1,935')&&await f.locator('.bp-watchtable tbody tr').count()===11);
        await click('.bp-watch-actions .bp-inline');
        test('前两页对照仅6条进入',/6 \/ 29/.test(await text('.bp-history'))&&(await at('#bpJdMode').inputValue())==='appeared');
      }else await view('archive');
      await option('#bpJdMode','pay');await click('[data-jd-row="9"]');
      test('历史 JD 隔离且待遇有依据',/3 \/ 29/.test(await text('.bp-history'))&&/办公补贴 100/.test(await text('.bp-read'))&&!await at('#hrtExpSummary').isVisible()&&!await at('#bpExport').isVisible());
      await capture('04-JD摘要');
      const history=await download('#bpJdExport');
      test('历史导出不含当前明细或原始链接',history.lines.length===4&&history.name.includes('2026-11-29')&&!/2026-12-26|https?:|猎聘|智联招聘|先生|女士/.test(history.content));
      await click('.bp-read .bp-inline');const jd=await ask(null,false);
      test('问单份历史摘编，无本期数据',/2026-11-29/.test(jd)&&/办公补贴/.test(jd)&&!jd.includes('1,935'));
      await option('#bpJdDate','2026-11-26');await option('#bpJdMode','all');
      test('不同历史日期独立，首批禁用新见筛选',/30 \/ 30/.test(await text('.bp-history'))&&await at('#bpJdMode option[value=appeared]').evaluate(o=>o.disabled));
      await at('#bpJdSearch').fill('无此职位ZZZ');test('历史空命中不回退',await at('#bpJdExport').isDisabled()&&!await at('.bp-read').isVisible());
      await at('#bpJdSearch').fill('HomeKit');test('搜索历史职责',/HomeKit/.test(await text('.bp-read')));
      await view('overview');
      test('回到当前快照',await total()===before);
      for(const [question,expected] of [['有多少岗位是今天新增的？',/不能|无法/],['BOSS 招聘候选人的年龄分布？',/没有候选人/],['把智联和 BOSS 岗位数合并',/不能相加/],['猎聘有多少岗位？',/尚未接入猎聘/]]){
        const answer=await ask(question);test('拒绝无依据问题 '+question,expected.test(answer)&&!answer.includes('1,935'));
      }
      if(ref){
        await option('#lt-M118-company','绿联科技');await option('#lt-M119-role','研发技术');
        await f.locator('[data-module-number=M119]').getByText('查看筛选岗位',{exact:true}).click();
        test('M119 跳转保留筛选',/251 条/.test(await total())&&await at('.bp-list').isVisible()&&(await at('#hrtFCo').inputValue())==='1');
      }
      await click('#dns-hr-channel .da-channel-top button:nth-child(2)');
      test('智联正文物理分区',!await at('#hr-explorer').isVisible()&&!await at('#hr-talent').isVisible()&&await at('#dns-hr-other').isVisible()&&!await at('#bpExport').isVisible());
      test('猎聘尚未采集',await at('#dns-hr-channel .da-channel-top button:nth-child(3)').isDisabled());
      const blocked=await ask('BOSS 绿联的岗位月薪中位数？');
      test('智联问答不得读出 BOSS 工资',blocked.includes('只看智联')&&!blocked.includes('32.50'));
      await click('#da-zl-entity button:nth-child(2)');
      test('关联公司仍分开',/控股公司/.test(await text('#dns-hr-other'))&&!await at('.bp-root').isVisible());
      await click('#dns-hr-channel .da-channel-top button:first-child');await view('overview');
      if(ref)await click('#hrtClearAll');
      test('切回 BOSS 不混入智联',!await at('#dns-hr-other').isVisible()&&await total()===before);
      await option('#bpTrack','lead');await click('[data-bp-track="sales"]');
      test('管理岗可以独立查看',await at('#bpTrack').inputValue()==='sales'&&/销售负责人/.test(await text('.bp-lede')));
      await click('#hrtClearAll');
      if(ref){
        await option('#bpTrack','senior-audit');
        test('高级审计与管理职名分开',/2 条/.test(await total())&&/审计/.test(await text('.bp-examples')));
        await click('#hrtClearAll');
      }
      test('业务资料和政策目录独立',await f.locator('#bpReferences .bp-ref-links a').count()===2&&
        (await at('#bpReferences a[href*="hrss.sz.gov.cn"]').getAttribute('href')).startsWith('https://hrss.sz.gov.cn/')&&
        (await at('#bpReferences a[href*="zjj.sz.gov.cn"]').getAttribute('href')).startsWith('https://zjj.sz.gov.cn/'));
      await option('#bpReferenceCompany','绿联科技');
      test('同业业务答复未进入薪酬筛选',await total()===before&&(!ref||(await text('.bp-stories')).includes('绿联科技')));
      await capture('09-业务与政策入口','#bpReferences');
      for(const width of [1100,768,390,360]){
        await p.setViewportSize({width,height:844});await p.waitForTimeout(100);
        for(const key of ['overview','watch','archive','list']){
          await view(key);
          const size=await f.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth,document.querySelector('#hr-explorer').scrollWidth,document.querySelector('#hr-explorer').clientWidth]);
          test(width+'px '+key+' 无页面溢出 '+size.join('/'),size[0]<=size[1]+2&&size[2]<=size[3]+2);
          if(width===390&&key==='overview')await capture('05-手机岗位','#hrtExpSummary');
          if(width===390&&key==='archive')await capture('06-手机JD','.bp-history');
        }
      }
      await click('.hrt-mobile-list .bp-job');test('手机明细可用',await at('.bp-modal').isVisible());await p.keyboard.press('Escape');
      await view('overview');
      if(!solo){
        await p.setViewportSize({width:1390,height:930});
        await f.evaluate(()=>{document.querySelector('#dns-dash').dataset.theme='dark';document.documentElement.dataset.theme='dark'});
        await capture('07-深色');
        for(const [hash,view] of [['hr-jd','archive'],['hr-watch','watch'],['hr-explorer','overview'],['hr-list','list']]){
          await f.evaluate(h=>{location.hash=h},hash);
          await at('[data-bp-view="'+view+'"][aria-pressed=true]').waitFor({state:'visible'});
          test('入口 #'+hash,await at('[data-bp-view="'+view+'"]').getAttribute('aria-pressed')==='true');
        }
      }
    }
    check('各入口同一构建',new Set(report.builds).size===1);
    check('没有外发请求',!report.outbound.length);
    check('无前端异常 '+report.errors.join(' / '),!report.errors.length);
    console.log('BOSS 人力交互通过',report.passed.length);
  }catch(e){
    report.failure=String(e.message).slice(0,620);console.error(report.failure,report.errors,report.passed.slice(-2));
    await p.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e;
  }finally{
    fs.writeFileSync(path.join(out,'boss-browser.json'),JSON.stringify(report,null,2));
    await browser.close();
  }
}
verify().catch(()=>process.exitCode=1);
