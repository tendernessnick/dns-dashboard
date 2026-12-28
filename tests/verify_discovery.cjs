'use strict';
/* 真实浏览器复验首屏定位、指标语义、对话布局与单文件路由。数据以候选自身为准，不调用外部服务。 */
const {chromium,executablePath}=require('./浏览器环境.cjs');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const board=path.resolve(process.argv[2]||'看板');
const out=path.resolve(process.argv[3]||'._pipeline/qa/discovery');
fs.mkdirSync(out,{recursive:true});
const report={checks:[],failures:[],pageErrors:[],outbound:[],measurements:{},shots:[]};
function check(test,value,detail){
  if(!value){report.failures.push({test,detail});console.error('未通过',test,detail)}
  else report.checks.push(test);
}
function save(){fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(report,null,2))}
const source=name=>pathToFileURL(path.join(board,name+'.html')).href;
const widths=[[1440,900],[1280,720],[1024,768],[768,1024],[390,844],[375,667],[320,670]];
(async()=>{
  const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
  const c=await b.newContext({offline:true,reducedMotion:'reduce',viewport:{width:1440,height:900},locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  const p=await c.newPage();p.setDefaultTimeout(8500);
  p.on('pageerror',err=>report.pageErrors.push(err.message));
  await c.route(/^https?:/,r=>{const req=r.request();if(['fetch','xhr'].includes(req.resourceType()))report.outbound.push([req.method(),new URL(req.url()).host]);return r.abort()});
  const shot=async name=>{await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});report.shots.push(name)};
  const viewport=async(w,h)=>{await p.setViewportSize({width:w,height:h});await p.waitForTimeout(105)};
  const load=async(name='index',w=1440,h=900)=>{
    await viewport(w,h);await p.goto(source(name),{waitUntil:'load',timeout:35000});
    await p.waitForFunction(()=>window.DNSWorkspace&&window.DNSReadings&&document.querySelector('#dns-workbench[data-ready]'));
    await p.waitForTimeout(140);
  };
  const step=async(name,fn)=>{
    try{await fn()}catch(e){check(name,false,String(e.stack||e).slice(0,1200));await shot('异常-'+name).catch(()=>{})}
    finally{save()}
  };
  const find=async(s,f=p)=>{const input=f.locator('#moduleSearch');await input.fill(s);await f.locator('.workspace-search-result').first().waitFor();return input};
  const visit=async(s,f=p)=>{await (await find(s,f)).press('Enter');await p.waitForTimeout(215)};
  const pal=async s=>{
    if(!await p.locator('.palette-dialog').isVisible())await p.keyboard.press('Control+k');
    await p.locator('.pal-input').fill(s);return p.locator('.pal-preview').innerText();
  };
  const ask=async s=>{
    const feed=p.locator('.da-turn'),n=await feed.count(),field=p.locator('#daTalkBox textarea');
    await field.fill(s);await field.press('Enter');await p.waitForFunction(n=>document.querySelectorAll('.da-turn').length>n,n);
    return feed.last().locator('.da-reply').innerText();
  };
  const target=async(f,selector)=>f.locator(selector).first().evaluate(node=>{
    const bb=node.getBoundingClientRect(),head=document.querySelector('.mast').getBoundingClientRect();
    const rail=document.querySelector('#workspaceNavigation').getBoundingClientRect();
    const top=Math.max(head.bottom,innerWidth<1280?rail.bottom:0);
    const hit=document.elementFromPoint(bb.x+bb.width/2,bb.top+Math.min(bb.height/2,16));
    return {y:Math.round(bb.top),top:Math.round(top),visible:bb.top>=top-1&&bb.top+16<innerHeight&&node.contains(hit),text:node.innerText.slice(0,95)};
  });
  try{
    await step('五部门首屏',async()=>{
      for(const name of ['index','marketing','product','design','hr']){
        await load(name);
        const expected=await p.evaluate(()=>PAGE_INFO.moduleCount);
        const health=await p.evaluate(()=>{
          const trigger=document.querySelector('.degraded-banner-btn[data-open-degraded]');
          if(!trigger)return null;
          const promised=document.querySelector('#dns-dash').dataset.issuePids.split(' ').filter(Boolean).sort();
          trigger.click();
          const rows=Array.from(document.querySelectorAll('#provRows tr[data-source-key]'),r=>r.dataset.sourceKey).sort();
          document.getElementById('provToggle').click();scrollTo({top:0,behavior:'instant'});
          return [promised,rows];
        });
        if(health)check(name+' 待核数与明细同一范围',JSON.stringify(health[0])===JSON.stringify(health[1]),health);
        const index=await p.evaluate(()=>DNSWorkspace.entries.map(e=>[e.number,!!DNSWorkspace.find(e.number.toLowerCase()).find(x=>x.card===e.card)]));
        check(name+' 所有本页编号均可定位',index.length===expected&&index.every(x=>x[1]),index.filter(x=>!x[1]));
        for(const [w,h] of widths){
          await viewport(w,h);
          const result=await p.evaluate(()=>{
            const header=document.querySelector('.mast').getBoundingClientRect();
            const input=document.querySelector('#moduleSearch').getBoundingClientRect();
            const ai=document.querySelector('#daTalk').getBoundingClientRect();
            const card=document.querySelector('.dv-answer')?.getBoundingClientRect();
            return {overflow:document.documentElement.scrollWidth-innerWidth,searchWidth:input.width,aiRight:ai.right,header:header.height,lead:card&&card.bottom};
          });
          check(name+' '+w+' 首屏可查找和提问',result.overflow<2&&result.searchWidth>=64&&result.aiRight<=w+1&&result.header<=130,result);
          if(name==='index'){
            report.measurements['首屏'+w]=result;
            if([1440,1280,390].includes(w))check('首屏能看到销量差 '+w,result.lead<h,result);
          }
          if([1440,390].includes(w))await shot(name+'-'+w);
        }
        await viewport(1280,800);await p.locator('#themeToggle').click();
        check(name+' 暗色可用',await p.locator('#dns-dash').getAttribute('data-theme')==='dark');
        if(name==='index')await shot('战略暗色');
        await p.locator('#themeToggle').click();
      }
    });
    await step('目录与检索',async()=>{
      await load();
      await p.keyboard.press('/');
      check('斜杠聚焦常驻搜索',await p.evaluate(()=>document.activeElement.id==='moduleSearch'));
      await shot('按板块查找');
      const results=p.locator('#moduleSearchResults .workspace-search-result');
      await p.locator('.workspace-browse button').filter({hasText:'竞对同业数据'}).click();
      const expected=await p.locator('#dnav .tlink').filter({hasText:'竞对同业数据'}).locator('.nav-count').innerText();
      check('同业分组未截断',await results.count()===+expected,[await results.count(),expected]);
      await p.keyboard.press('ArrowDown');await p.keyboard.press('End');
      const last=await p.evaluate(()=>document.activeElement.dataset.moduleId);
      await p.keyboard.press('Enter');await p.waitForTimeout(140);
      check('末项落到原卡',!!last&&await p.locator('.workspace-highlight').getAttribute('data-mid')===last,last);
      for(const [s,match] of [['安克营收','安克创新'],['绿联营收','绿联科技'],['美元兑人民币','P21'],['美元指数','P22'],['岗位薪酬','人力'],['M113','市场'],['M115','设计'],['M119','人力'],['产品验证','产品部'],['季报','财报'],['同款降价','价格变化'],['招聘','岗位与薪酬'],['复盘','预测'],['海运预报','航线'],['美国扩展坞 Anker','Anker'],['德国扩展坞 绿联','UGREEN']]){
        await find(s);const hit=await results.first().innerText();check('检索 '+s,hit.includes(match),hit);
      }
      await find('美元指数');check('中文全名只命中 P22',await results.count()===1&&await results.first().getAttribute('data-match-pid')==='P22');
      await find('美元');check('宽泛名称可选多个美元指标',await results.count()>=2);
      await find('P22');await p.keyboard.press('Escape');
      check('目录中文名优先取准',(await pal('美元指数')).includes('美元指数')&&await p.locator('.pal-item').count()===1);
      await pal('');await p.locator('.pal-categories select').selectOption('m5');
      check('目录下拉与板块数一致',await p.locator('.pal-item').count()===+expected);
      await p.keyboard.press('Escape');await viewport(390,844);
      await pal('竞对同业数据');
      for(let i=1;i<+expected;i++)await p.keyboard.press('ArrowDown');
      const box=await p.evaluate(()=>{const a=document.querySelector('.pal-item.on').getBoundingClientRect(),b=document.querySelector('.pal-list').getBoundingClientRect();return [a.top,a.bottom,b.top,b.bottom]});
      check('手机可见选中项',box[0]>=box[2]-1&&box[1]<=box[3]+1,box);
      await p.keyboard.press('Enter');await p.waitForTimeout(180);
      check('目录可打开末项',await p.locator('.workspace-highlight').getAttribute('data-mid')===last);
      await load();await visit('M019');
      const pin=p.locator('[data-module-number="M019"] [data-pin-mid]');
      await pin.click();check('钉选后常驻目录可找到',await p.locator('.quick-rail').innerText().then(t=>t.includes('本页重点')&&t.includes('伦铜')));
      await pin.click();
    });
    await step('命中字段与快照',async()=>{
      await load();
      for(const [id,label] of [['P21','元/美元'],['P22','美元指数'],['P23','离岸人民币'],['P24','元/欧元'],['P25','元/英镑'],['P51','MWC'],['P53','广交会']]){
        const preview=await pal(id);
        check('准确预览 '+id,preview.includes(label)&&preview.includes(id),preview.slice(0,100));
        if(id==='P22')await shot('美元指数预览');
        await p.locator('[data-pal-detail]').click();
        const text=await p.locator('#moduleDetail').innerText();
        check('原始详情 '+id,text.includes(id)&&text.includes(label),text.slice(0,150));
        await p.keyboard.press('Escape');await p.waitForTimeout(55);
      }
      for(const pid of ['P66','P68','P78','P231']){
        const preview=await pal(pid);
        check('快照没有涨跌与对比 '+pid,preview.includes('快照')&&!preview.includes('3.45%')&&!await p.locator('[data-pal-cmp]').count(),preview.slice(0,175));
      }
      const sources=await p.evaluate(()=>['P21','P22','P23','P24','P25'].map(pid=>{
        const rec=DDATA._records[pid];
        const text=document.querySelector('.sc[data-k="'+pid.slice(1)+'"] .s')?.textContent||'';
        return {pid,text,expected:rec.source,pass:text.includes(rec.date)&&text.includes(rec.source)};
      }));
      check('汇率五项与观察日来源一致',sources.every(s=>s.pass),sources);
      const invalid=await p.evaluate(()=>DNSStudio.getCompareCatalog().filter(m=>DNSReadings.isSnapshot(m.pid)||DNSReadings.status(m.pid).blocked).map(m=>m.pid));
      check('快照和留值项未进入对比池',invalid.length===0,invalid);
      for(const pid of ['P38','P46']){
        const preview=await pal(pid);
        if(await p.evaluate(id=>DDATA._freshness[id].retained_previous,pid)){
          check('保留值不作当前走势 '+pid,preview.includes('保留旧值')&&!await p.locator('.pal-spark-box,[data-pal-cmp]').count(),preview.slice(0,170));
        }
      }
      check('认证数和份额分开',(await pal('P56')).includes('Qi2 占比'));
      check('不同内存规格列出',(await pal('P58')).includes('DDR4 8Gb'));
      await pal('P22');await p.locator('[data-pal-cmp]').click();await p.locator('.cmp-svg').waitFor();
      const active=await p.locator('[data-cmp-rm]').evaluateAll(nodes=>nodes.map(n=>n.dataset.cmpRm));
      check('美元指数只加入 P22',active.length===1&&active[0]==='P22',active);
      const ticks=await p.locator('.cmp-svg .cmp-axis-text[text-anchor=end]').evaluateAll(nodes=>nodes.map(n=>n.textContent).filter(t=>/^-?[\d.]+$/.test(t)));
      check('纵轴无重复值',ticks.length>=5&&new Set(ticks).size===ticks.length,ticks);
      await p.keyboard.press('Escape');
    });
    await step('正确落点',async()=>{
      for(const [name,word,sel,w,h] of [['marketing','P22','.workspace-sub-hit',390,844],['design','P21','.workspace-sub-hit',390,844],['index','财报','#da-view',390,844],['index','海运预报','#da-view',1024,768],['index','岗位薪酬','#hr-explorer',390,844],['index','M053','[data-module-number=M053]',1440,900]]){
        await load(name,w,h);await visit(word);await p.locator(sel).first().waitFor({timeout:18000});await p.waitForTimeout(220);
        const data=await target(p,sel);
        check(name+' 跳转 '+word+' 不被顶栏遮挡',data.visible,data);
      }
    });
    await step('看板与对话',async()=>{
      await load();await p.locator('.rv-ask').click();
      const input=p.locator('#daTalkBox textarea'),box=p.locator('#daTalkBox');
      const preset=await input.inputValue();
      check('与当前对照组一致且不自动发送',/Anker.*UGREEN/.test(preset)&&!await p.locator('.da-turn').count(),preset);
      const pair=await ask(preset);
      check('品牌对照与看板数字一致',await p.locator('#dns-workbench .dv-answer').innerText().then(t=>pair.includes(t)),pair.slice(0,150));
      await p.locator('#daTalkScope').selectOption('metrics');
      for(const [s,ids] of [['沪铜与美元兑人民币',['P27','P21']],['美元指数',['P22']],['汇率和布伦特原油',['P21','P36']],['美元中间价',['P21']],['USD/CNY',['P21']],['沪铜与铝价',['P27','P40']],['美国CPI和中国CPI',['P2','P5']],['沪铜和离岸美元兑人民币汇率',['P27','P23']]]){
        const text=await ask(s),actual=[...new Set(text.match(/P\d+\b/g)||[])];
        check('逐项回答 '+s,actual.length===ids.length&&ids.every(k=>actual.includes(k))&&(!s.includes('CPI')||text.includes('%')),text);
      }
      for(const s of ['P66','P68','M047','M048','P78']){
        const text=await ask(s),id={M047:'P66',M048:'P68'}[s]||s;
        const price=await p.evaluate(pid=>TOPS[pid]?.sample_stats?.median_price?.toFixed(2),id);
        check('问答没有将行号当涨跌 '+s,text.includes('快照')&&!text.includes('较前一观测日')&&(!price||text.includes(price)),text);
      }
      await input.fill('留下一段草稿\n继续追问');const count=await p.locator('.da-turn').count();
      for(const mode of ['full','side','wide']){
        await box.locator('[data-window="'+mode+'"]').click();
        const bb=await box.boundingBox();
        check('切换'+mode+'保留内容',bb.width>=(mode==='full'?1438:mode==='wide'?1080:548)&&await input.inputValue()==='留下一段草稿\n继续追问'&&await p.locator('.da-turn').count()===count&&await p.locator('#daTalkScope').inputValue()==='metrics',bb);
        report.measurements[mode]=Math.round(bb.width);
      }
      await p.keyboard.press('Escape');await p.waitForTimeout(120);
      check('关闭后回到原操作',await p.evaluate(()=>document.activeElement.matches('.rv-ask')));
      await p.keyboard.press('Alt+q');await input.waitFor();
      check('重开保留范围草稿',await p.locator('#daTalkScope').inputValue()==='metrics'&&await input.inputValue()==='留下一段草稿\n继续追问');
      await box.getByText('清空对话',{exact:true}).click();await ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？');await shot('对话大窗');
      await box.locator('[data-window=full]').click();await shot('对话全屏');
      await viewport(375,667);
      const sizing=await p.locator('.da-talk-feed').boundingBox();
      report.measurements.shortFeed=sizing.height;check('短屏保留回答',sizing.height>330,sizing);
      await viewport(844,390);await p.locator('#daTalkScope').selectOption('selected');
      await box.locator('input[value=P22]').check();await p.waitForTimeout(90);
      const done=box.getByText('按选择查数',{exact:true});
      const visible=await done.evaluate(n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))});
      check('横屏可确认自选',visible);
      await done.click();
      const landscape=await p.locator('.da-talk-feed').boundingBox(),form=await p.locator('.da-compose').boundingBox();
      check('横屏自选后的回答完整可滚动',landscape.height>180&&landscape.y+landscape.height<=form.y+1,[landscape,form]);
      const rejected=await ask('沪铜与美元兑人民币');check('自选不越界',rejected.includes('超出当前选择'),rejected);
      await p.keyboard.press('Escape');
      await load('marketing');await p.locator('#rv-find').fill('Selore&S-Global');
      if(await p.locator('.rv-detail').count()){
        const name=await p.locator('.rv-title h3').innerText();
        await p.locator('.rv-ask').click();const a=await ask(await p.locator('#daTalkBox textarea').inputValue());
        check('带符号品牌不被分词拆散',a.includes(name)&&a.includes('预估月销'),a.slice(0,150));
      }
    });
    await step('筛选与追问',async()=>{
      await load('marketing');
      const proof=await p.evaluate(()=>{
        const z=DDATA._rivals.nodes.find(n=>n.site==='US'&&n.sub==='dock');
        const rows=z.rows.filter(r=>r[2]==='Anker'),item=rows.find(r=>r[0]==='B0FCLC1RMM')||rows[0];
        const same=rows.filter(r=>r[9]);
        const faulty=DDATA._rivals.nodes.reduce((n,group)=>n+group.rows.filter(r=>/(?:^|\s)0 (口|合)/.test(DNSRivals.productName(r,group))).length,0);
        const versions=['2.0','3.0','3.1','3.2'].map(s=>DNSRivals.productName(['A','','Example','Example USB '+s+' Ports 4K HDMI 100W'],z));
        return {faulty,versions,asin:item[0],units:item[4].toLocaleString('zh-CN'),same:same.length,qty:same.reduce((n,r)=>n+r[4],0).toLocaleString('zh-CN')};
      });
      check('USB 版本号不会变成接口数',proof.faulty===0&&proof.versions.every(t=>!/[012] 口/.test(t)),proof);
      const scoped=async()=>{
        await p.locator('.rv-ask').click();
        const prompt=await p.locator('#daTalkBox textarea').inputValue();
        return [prompt,await ask(prompt)];
      };
      await p.locator('#rv-find').fill(proof.asin);
      const one=await scoped();
      check('仅问命中的商品',one[0].includes(proof.asin)&&one[1].includes(proof.units+' 件')&&!one[1].includes('款商品预估月销'),one[1]);
      const sameDate=await ask('这款在哪天采集的？');
      check('日期追问保持原商品',sameDate.includes(proof.asin)&&sameDate.includes('Sorftime')&&!sameDate.includes('前 100'),sameDate);
      await p.keyboard.press('Escape');
      const within=await p.evaluate(()=>{
        for(const n of DDATA._rivals.nodes)if(n.site==='US'&&n.sub==='dock'){
          const a=n.rows.find(r=>/P\d/.test(r[0]));if(a)return [a[0],a[4].toLocaleString('zh-CN')];
        }
      });
      if(within){
        await p.locator('#rv-find').fill(within[0]);const item=await scoped();
        check('商品编号内的 P 加数字不会触发行情保护',item[1].includes(within[0])&&item[1].includes(within[1]+' 件'),item);
        const mixed=await ask(within[0]+' 的销量和 P21');
        check('真正的跨范围问题仍然识别',mixed.includes('独立报价'),mixed);
        await p.keyboard.press('Escape');
      }
      await p.locator('#rv-find').fill('Anker');
      await p.locator('#rv-filter').selectOption('match');const pair=await scoped();
      check('筛选与问答按全分页复算',pair[0].includes(proof.same+' 款')&&pair[1].includes(proof.qty+' 件'),pair[1]);
      const amountOnly=await ask('只看销售额');
      check('单品牌没有双品牌金额比较文案',!amountOnly.includes('谁更高')&&amountOnly.includes('已知月销售额'),amountOnly);
      await p.keyboard.press('Escape');await p.locator('#rv-filter').selectOption('amount');
      await p.locator('#daTalk').click();
      const subset=await ask('刚才这些商品只看销量');
      check('切换筛选后，追问仍指向该轮原商品集合',subset.includes(proof.qty+' 件')&&subset.includes(proof.same+' 款'),subset);
      await p.locator('.da-turn').last().getByText('返回筛选明细').click();
      check('返回留在所问筛选',await p.locator('#rv-filter').inputValue()==='match'&&await p.locator('.rv-filter-total').innerText().then(t=>t.includes(proof.qty)));
      await p.locator('#rv-site').selectOption('DE');await p.locator('#rv-find').fill('UGREEN');
      await p.locator('#rv-vs').selectOption('anker');await scoped();
      const amount=await ask('只看销售额');
      check('非美站金额保留品牌、币种和缺额限制',amount.includes('UGREEN')&&amount.includes('Anker')&&amount.includes('币种待核')&&!amount.includes('前 100'),amount);
      const us=await ask('美国呢？');
      const facts=await p.evaluate(()=>{const z=DDATA._rivals.nodes.find(n=>n.site==='US'&&n.sub==='dock');return ['anker','ugreen'].map(key=>z.rows.filter(r=>r[2].toLowerCase()===key).reduce((n,r)=>n+r[4],0).toLocaleString('zh-CN'))});
      check('换站保留品牌细类和商品检索范围',us.includes('美国站')&&facts.every(s=>us.includes(s))&&!us.includes('榜单前 100'),us);
      const back=await ask('切换到德国看看');
      check('口语化切站不会退回榜单',back.includes('德国站')&&!back.includes('前 100')&&back.includes('Anker')&&back.includes('UGREEN'),back);
      const next=await ask('那美国的数据呢？');
      check('连续换站仍核对两个指定品牌',facts.every(s=>next.includes(s))&&!next.includes('前 100'),next);
      const why=await ask('为什么差这么多？');
      check('不由销量倒推成因',why.includes('无法判断')&&!why.includes('榜单前 100'),why);
      const date=await ask('上面的数据是哪个日期的？');
      check('追问日期沿用相同样本',date.includes('美国站')&&date.includes('Sorftime')&&date.includes('Anker')&&date.includes('UGREEN'),date);
      const qty=await ask('只看销量');
      check('只看销量时不混用其他口径',facts.every(s=>qty.includes(s))&&!qty.includes('销售额'),qty);
      const beyond=await ask('比较两家全部品类销量');
      check('不将单个细类当作全部品类',beyond.includes('不能')&&!beyond.includes('件。'),beyond);
      const owners=await ask('海能和奥海哪家销量多？');
      check('切换公司时不套用原品牌',owners.includes('奥海')&&owners.includes('海能')&&!owners.includes('UGREEN'),owners);
      const own=await ask('换成亚马逊自有品牌');
      check('亚马逊自有品牌不被识别为本项目品牌',!own.includes('NOVOO')&&own.includes('亚马逊'),own);
      for(const q of ['店铺实际销量是多少？','扣掉平台佣金后销售额是多少？','商家收到的实际回款金额是多少？','结算单上的实收金额呢？']){
        const actual=await ask(q);
        check('不以三方估算代答 '+q,actual.includes('实际成交依据')&&actual.includes('结算单')&&!facts.some(s=>actual.includes(s)),actual);
      }
      const sample=await ask('那两家的销售额是多少？');
      check('查询样本金额仍取前一可核对样本',sample.includes('Anker')&&sample.includes('UGREEN')&&sample.includes('款可核金额'),sample);
      const absent=await ask('法国呢？');
      check('缺同类记录时可继续查数',!absent.includes('当前证据不完整')&&!absent.includes('榜单前 100')&&(absent.includes('法国')||absent.includes('待确认')),absent);
      await p.keyboard.press('Escape');
      await load('index',390,844);
      check('手机视角入口可见',await p.locator('#da-mobile-view').isVisible());
      await p.locator('.rv-edit-filters').click();await p.locator('#rv-site').selectOption('DE');
      check('手机切站可操作',await p.locator('.rv-shell').getAttribute('data-node')==='DE/dock');
      await p.locator('#da-mobile-view').selectOption('brand');
      check('手机切换分析视角',await p.locator('#da-area-market').getAttribute('data-view')==='brand');
    });
    await step('单文件跨部门',async()=>{
      await viewport(390,844);await p.goto(source('数据看板-单文件版'),{waitUntil:'load',timeout:55000});
      const inside=async id=>{
        await p.waitForFunction(x=>{const win=document.querySelector('[data-dashboard-frame]')?.contentWindow;return win?.PAGE_INFO?.id===x&&win.document.readyState==='complete'&&win.DNSWorkspace},id,{timeout:30000});
        return p.frames().find(f=>f.parentFrame()===p.mainFrame());
      };
      let f=await inside('strategy');
      for(const [s,page,selector] of [['M113','marketing','[data-module-number=M113]'],['P22','strategy','.workspace-sub-hit'],['岗位薪酬','hr','#hr-explorer'],['M115','design','[data-module-number=M115]'],['产品验证','product','#dnsProductMount']]){
        await visit(s,f);f=await inside(page);await f.locator(selector).first().waitFor();await p.waitForTimeout(235);
        const data=await target(f,selector);
        check('单文件保留外壳和落点 '+s,p.url().includes('#page='+page)&&data.visible,[p.url().split('#').at(-1),data]);
      }
    });
    check('无页面脚本异常',!report.pageErrors.length,report.pageErrors);
    check('离线不发出问答数据',!report.outbound.length,report.outbound);
  }finally{save();await b.close()}
  console.log('查找与问答验收',report.checks.length,'通过，',report.failures.length,'未通过。');
  if(report.failures.length)process.exitCode=2;
})().catch(e=>{console.error(e);process.exitCode=2});

