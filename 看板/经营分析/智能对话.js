/* 只在指定的线上看板或回环预览中启用。离线文件没有外发通道。 */
(function(g){
  'use strict';
  const {el,txt,btn,div,put,anchor,summary}=g.DNSWorkbenchUI;
  const src=g.DNSChatSources;
  const origins=new Set(['https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com','https://nick-cloudbase-d9gkay1fica10168c-1477032709.tcloudbaseapp.com']);
  const api='https://nick-cloudbase-d9gkay1fica10168c-1477032709.ap-shanghai.app.tcloudbase.com/dns-board-chat-v1';
  const reasons={
    day:'今天的 100 轮已用完。北京时间零点重置，可继续在看板查数。',
    pace:'短时间内提问较多，请稍后再试。已列出的看板依据可继续核对。',
    duplicate:'这次提问已提交过，未重复调用。',
    private:'问题或引用可能含私人信息，请去掉敏感内容后再试。',
    quota_unavailable:'暂时无法核对剩余次数，已暂停模型调用。',
    format:'问题或摘要不符合要求。请缩短问题，或缩小资料范围。',
    unavailable:'模型暂时没有返回可用回答，已保留可核对的资料。',
    withheld:'这次解读未通过引用或数值检查，仅展示原始依据。',
    no_evidence:'可用资料不足。可以补充公司、站点、品类或指标编号。',
    no_model:'模型尚未接通。当前显示可核对的资料。'
  };
  function channel(ctx,ui){
    const {input,flag,info,status,context,submit,intro,live}=ui;
    const url=origins.has(location.origin)?api:'';
    const bar=div('dc-modebar'),modes=div('dc-modes'),local=btn('看板查数',()=>switchMode(false),'dc-mode'),
      ai=btn('AI 对话',()=>switchMode(true),'dc-mode'),online=el('input'),net=put(el('label','dc-web'),online,el('span','','联网补充'));
    bar.hidden=!url;bar.append(modes,net);modes.append(local,ai);context.prepend(bar);
    modes.setAttribute('role','group');modes.setAttribute('aria-label','问答方式');
    local.id='dcLocal';ai.id='dcCloud';online.type='checkbox';online.id='dcWeb';
    net.title='允许本轮在授权的公开来源中补充资料，结果附原文和日期。个人表单不会上传。';
    let enabled=false,remote=null,checking=false,unavailable=false,previous=null,generation=0,used=null,busy=false;
    const maySearch=()=>!['page','selected','hr'].includes(ui.scope())&&ctx.state.platform!=='zhaopin';
    const fingerprint=()=>[ctx.page,ui.scope(),ctx.state.platform,ctx.state.jobScope,ctx.topicRevision||0,(ctx.state.selected||[]).join(','),
      ctx.state.market.site,ctx.state.market.archiveSub||ctx.state.market.sub,ctx.state.market.rivalUI?.brand,ctx.state.market.rivalUI?.other].join('|');
    function currentSelection(){
      if(!['all','market','page'].includes(ui.scope())||ctx.state.platform==='zhaopin'||!g.DNSRivals||
         !document.querySelector('#dns-workbench[data-tool="market"] [data-view="rivals"] .rv-detail'))return null;
      const market=ctx.state.market,st=market.rivalUI,z=g.DNSRivals.current(ctx.data._rivals,market.site,market.archiveSub||market.sub);
      if(!st?.brand||!z)return null;
      const brands=g.DNSRivals.brands(z);
      const selected=[st.brand,st.other].filter(Boolean).map(k=>brands.get(k)).filter(Boolean);
      if(!selected.length||selected.some(b=>src.sensitive(b.name)||b.name.length>34))return null;
      const category=ctx.payload.market.sites[z.site]+z.label;
      const names=selected.map(b=>b.name).join(' 和 ');
      return {label:category+' · '+names,question:category+' '+names+' 的销量与销售额？'};
    }
    function reset(){previous=null;online.checked=false}
    function guide(title,message){
      if(!intro.isConnected)return;
      intro.replaceChildren(el('h3','da-sub',title),txt(message));
      const selected=currentSelection();
      if(selected&&!online.checked){
        const ask=btn('核对这组数据',()=>{input.value=selected.question;ui.ask()},'da-link');
        ask.disabled=busy||checking;
        intro.append(div('dc-selection',el('span','da-small','当前正在查看'),el('strong','',selected.label),ask));
      }
    }
    function refresh(){
      modes.querySelectorAll('button').forEach(b=>b.disabled=busy);
      local.setAttribute('aria-pressed',String(!enabled));ai.setAttribute('aria-pressed',String(enabled));
      net.hidden=!enabled||!maySearch();
      if(net.hidden)online.checked=false;
      online.disabled=busy||unavailable;
      if(!enabled){
        submit.textContent='提问';
        input.placeholder='输入问题，例如“美国 Anker 扩展坞哪款销售额最高？”';
        guide('想先核对哪一组数据？','输入品牌、品类或指标名称。结果会列出统计范围、日期和依据。');
        return;
      }
      const ready=remote?.ready,web=online.checked&&maySearch();
      flag.textContent=checking?'正在连接':unavailable?'仅本地可用':ready?(remote.model||'模型已连接').toUpperCase():web?'联网查证':'看板资料';
      flag.className='da-badge'+(ready||web?' da-green':'');
      status.textContent=checking?'正在确认对话服务状态。':unavailable?'对话服务暂时不可用，当前只在本页查数。':
        ready?'按当前范围取数。'+(used?'今日全站已用 '+used.used+' / '+used.limit+' 轮。':'全站每天可用 100 轮。'):
        maySearch()?'模型尚未接通。可查看板，或开启联网补充查原文。':'模型尚未接通，当前范围只查本页资料。';
      input.placeholder=web?'例如“绿联科技最近发布了哪些公告？”':'输入问题，或继续追问上一条结果';
      submit.textContent=ready?'发送':web?'联网查证':'查资料';
      info.textContent=ready?'发送本轮问题、必要的上文节选与命中的公开摘要。请勿填写个人资料或密钥。':
        web?'只向看板服务发送本轮问题，用于匹配公开来源。联网查证计入每天 100 轮。':'当前只在本页查数，不消耗模型额度。按 Shift + Enter 换行。';
      const title=ready?'你想从这些数据里弄清什么？':web?'查一查公开原文':'从一个具体问题开始';
      const message=web?'可查同行公告、欧洲央行参考汇率、Anker 和 UGREEN 的官网规格及消费科技快讯。外部信息会与看板资料分开。':
        ready?'先核对数据，再追问差距、风险或下一步。点引用就能核对依据。':'可以按品牌、商品或指标查数。没有依据的数字会留空。';
      guide(title,message);
    }
    async function statusCheck(){
      if(!url||checking)return;
      const n=++generation;checking=true;unavailable=false;ui.update();ui.suggest();
      try{
        const r=await fetch(url,{mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
        const v=await r.json();
        if(!r.ok||v.v!==1||v.limit!==100||typeof v.ready!=='boolean')throw Error();
        if(n===generation)remote=v;
      }catch{if(n===generation){remote=null;unavailable=true}}
      finally{if(n===generation){checking=false;ui.update();ui.suggest()}}
    }
    function switchMode(on){
      if(!url||busy)return;
      if(enabled!==on){enabled=on;reset();ui.clearContext()}
      ui.update();ui.suggest();input.focus({preventScroll:true});
      if(on)statusCheck();
    }
    online.addEventListener('change',()=>{previous=null;ui.clearContext();ui.update();ui.suggest();input.focus({preventScroll:true})});
    function shortcuts(defaults,started){
      if(!enabled)return !started&&currentSelection()?defaults.filter(a=>!a.includes('Anker 和 UGREEN')):defaults;
      if(online.checked&&maySearch()){
        if(ui.scope()==='metrics')return ['欧洲央行最新美元兑人民币参考汇率','欧元兑人民币参考汇率'];
        if(ui.scope()==='reports')return ['绿联科技最新公告','安克创新近期发布了哪些公告？'];
        return ['绿联科技最新公告','安克和绿联官网的扩展坞有哪些规格？','欧洲央行美元兑人民币汇率','消费科技新闻'];
      }
      if(started&&previous?.docs?.length&&remote?.ready)return ['结合上面的结果，下一步该核对什么？','用一句话总结刚才的结论'];
      if(!started&&ui.scope()==='all'&&ctx.state.platform!=='zhaopin'){
        const byPage={
          marketing:['美国扩展坞 Anker 和 UGREEN 的销量与销售额？','美国 Anker 扩展坞哪款销售额最高？','绿联科技最新公告'],
          product:['美国充电宝哪个品牌卖得最好？','Anker 美国墙充销量和销售额如何？','有哪些充电器拆解资料？'],
          design:['有哪些充电器拆解资料？','最近有哪些耳机评测？','美国 Anker 扩展坞哪款销售额最高？'],
          hr:['海能的岗位和薪资如何？','五家公司技术人员占比怎么样？','奥海有哪些岗位？'],
          index:['美国扩展坞 Anker 和 UGREEN 的差距在哪？','奥海半年报营收和利润为什么不同步？','本部门有哪些经营核查事项？']
        };
        const presets=byPage[ctx.page]||defaults;
        return currentSelection()?presets.filter(a=>!a.includes('Anker 和 UGREEN')):presets;
      }
      return defaults;
    }
    function makePlan(q,scope,hit){
      const key=fingerprint(),old=previous?.key===key?previous:null;
      const ev=src.collect(q,scope,ctx,hit,old);
      if(ev.blocked)return {blocked:true};
      const docs=src.toWire(ev.docs),web=ev.canWeb&&online.checked&&maySearch();
      const prev=ev.follow&&old?(old.q.slice(0,102)+(old.answer?' 上轮解读节选 '+old.answer.slice(0,100):'')).slice(0,215):'';
      if(!ev.guardStop)previous={key,docs:ev.docs,q:ev.follow&&old?old.q:q,hit,group:hit.context?.group||old?.group};
      else previous=null;
      const localOnly=!enabled||ev.guardStop||unavailable||checking||(!web&&(!remote?.ready||!docs.length));
      const offerWeb=ev.canWeb&&!web&&!unavailable&&maySearch()&&
        /官网|最新公告|公告|披露|回购|募投|美通社|汇率|央行|中间价|近期.*动态|消费科技|新品规格/.test(q);
      const mode=remote?.ready?'chat':'search';
      return {localOnly,web,offerWeb,key,docs:ev.docs.slice(0,docs.length),body:localOnly?null:{
        id:crypto.randomUUID(),page:ctx.page==='index'?'strategy':ctx.page,scope,mode,question:q,web,
        prior:mode==='chat'?prev:'',boundary:mode==='chat'?ev.boundary:'',docs:mode==='chat'?docs:[]
      }};
    }
    function externalAction(q,plan){
      if(!plan?.offerWeb)return null;
      const a=btn('用公开来源再核对',()=>{
        if(busy||checking||!enabled||!maySearch()||plan.key!==fingerprint()){
          live.textContent=status.textContent='已切换范围。请在当前范围重新提问。';return;
        }
        input.value=q;online.checked=true;
        online.dispatchEvent(new Event('change'));ui.ask();
      },'da-link');
      a.title='开启联网补充并重新查询，计入全站每日额度';return a;
    }
    function sourceList(nodes,kind,container,open=false){
      if(!nodes.length)return null;
      const list=div('dc-references'),section=summary((kind==='K'?'看板依据':'外部原文')+' · '+nodes.length,list,open);
      section.classList.add('dc-reference-box');
      nodes.forEach((n,i)=>{
        const source=div('dc-cite'),label='['+kind+(i+1)+'] ',title=textOf(n.title,120),href=src.link(n.url);
        source.append(href?anchor(label+title+' ↗',href):el('strong','',label+title),txt(textOf(n.ref,285),'da-small'),txt(textOf(n.fact,1550),'da-note'));
        source.tabIndex=-1;list.append(source);
      });container.append(section);return section;
    }
    function textOf(s,n){return typeof s==='string'?s.slice(0,n):''}
    function showText(answer,wanted,holder){
      for(const part of answer.split(/\n+/)){
        if(!part.trim())continue;
        const p=el('p','da-body');
        for(const w of part.split(/(\[[KW]\d+\])/g)){
          const match=w.match(/^\[([KW])(\d+)\]$/),target=match?wanted[match[1]]:null;
          if(target&&target.querySelectorAll('.dc-cite').length>=Number(match[2])){
            const b=btn(w,()=>{target.open=true;const e=target.querySelectorAll('.dc-cite')[Number(match[2])-1];e?.focus({preventScroll:true});e?.scrollIntoView({block:'nearest'})},'dc-ref');
            b.setAttribute('aria-label','核对'+(match[1]==='K'?'看板依据':'外部原文')+match[2]);p.append(b);
          }else p.append(document.createTextNode(w));
        }
        holder.append(p);
      }
    }
    function draw(host,item,plan,out){
      host.hidden=false;host.className='dc-result';host.replaceChildren();
      const web=Array.isArray(out.web)?out.web.slice(0,4):[],answer=out.code==='answered'?textOf(out.answer,3200):'';
      const title=answer?'AI 解读':web.length?'外部查证结果':'本轮未能解读';
      const top=div('dc-result-heading',el('strong','',title));
      if(answer&&out.model)top.append(el('span','da-small',String(out.model).toUpperCase()));
      const body=div('dc-paragraphs'),refs=div('dc-sources');
      const wanted={K:sourceList(plan.docs,'K',refs,false),W:sourceList(web,'W',refs,!answer)};
      if(answer){
        showText(answer,wanted,body);item.ai=answer;item.model=out.model;
        if(previous&&!src.sensitive(answer))previous.answer=answer;
        if(navigator.clipboard?.writeText){
          const copy=btn('复制解读',async()=>{
            try{await navigator.clipboard.writeText(answer+'\n\n'+item.sources.join('\n'));copy.textContent='已复制'}
            catch{copy.textContent='请选中文字复制'}
          },'da-link');top.append(copy);
        }
      }else if(!web.length||out.code!=='sources')body.append(txt(reasons[out.code]||'本轮未取得模型解读。','da-note'));
      if(out.note)body.append(txt(textOf(out.note,240),'da-small'));
      item.sources=[...plan.docs.map((x,i)=>'[K'+(i+1)+'] '+x.ref+(x.url?' '+src.link(x.url):'')),
        ...web.map((x,i)=>'[W'+(i+1)+'] '+x.ref+' '+x.title+' '+src.link(x.url))];
      if(web.length)item.external=web.map(x=>x.fact).join('\n');
      host.append(top,body,refs);
      if(out.quota?.limit===100&&Number.isInteger(out.quota.used)){
        used=out.quota;refresh();
        if(!remote?.ready)host.append(txt('全站今日 '+out.quota.used+' / 100 轮 · 北京时间零点重置','da-small'));
      }
      live.textContent=answer?'AI 已完成解读。':web.length?'已列出 '+web.length+' 条外部资料。':body.textContent;
    }
    async function request(plan,host,item,signal,isCurrent){
      host.hidden=false;host.className='dc-result';
      const message=plan.web?'正在核对公开原文':'正在根据看板依据解读';
      const progress=txt(message+'…','da-note dc-working'),started=Date.now();
      host.replaceChildren(progress);
      const timer=setInterval(()=>{progress.textContent=message+' · '+Math.floor((Date.now()-started)/1000)+' 秒'},1000);
      try{
        const r=await fetch(url,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
          signal,headers:{'Content-Type':'application/json','X-DNS-Panel':'1'},body:JSON.stringify(plan.body)});
        const out=await r.json();if(!isCurrent())return;
        if(!out.code||(!r.ok&&!Object.hasOwn(reasons,out.code)))throw Error();
        if(out.code==='no_model')remote={ready:false};
        draw(host,item,plan,out);
      }catch{
        if(!isCurrent())return;
        const msg=signal.aborted?'已停止等待。已发出的请求仍可能计入额度。':'本轮连接未完成，已保留看板资料。请稍后再试。';
        host.replaceChildren(txt(msg,'da-small'));live.textContent=msg;
      }finally{clearInterval(timer)}
    }
    return {refresh,reset,shortcuts,makePlan,request,sourceList,externalAction,available:!!url,get enabled(){return enabled},
      lookup:(q,scope,last)=>src.lookup(q,scope,ctx,last,previous?.key===fingerprint()?previous:null),
      get checking(){return enabled&&checking},get ready(){return enabled&&remote?.ready},
      setBusy(v){busy=v;refresh()},open(){if(url&&location.hash==='#work-chat'&&!enabled)switchMode(true);else if(enabled)statusCheck()}};
  }
  g.DNSOnlineChat=Object.freeze({channel});
})(window);
