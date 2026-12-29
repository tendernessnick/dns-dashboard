/* 共用问答入口。默认在页面查数，进入 AI 对话后仅提交命中的公开摘要。 */
(function(g){
  'use strict';
  const {el,div,txt,put,btn,select,summary,badge,anchor,csv,num}=g.DNSWorkbenchUI;
  const sample={
    market:['美国扩展坞 Anker 和 UGREEN 的销量与销售额？','五类市场美国充电宝各价格段和单款销量如何？','美国扩展坞同档参照有哪些？','德国扩展坞的头部品牌与 NOVOO 份额？','预测美国充电宝下一完整月销量'],
    reports:['奥海半年报营收和利润为什么不同步？','五家公司技术人员占比怎么样？','看海能半年报的现金流和利润'],
    hr:['海能的岗位和薪资如何？','奥海有哪些岗位？','能把两个平台的岗位数相加吗？'],
    weather:['华南到洛杉矶要复核哪些海况？','深圳机场空运天气如何？','香港机场历年12月的风险呢？'],
    metrics:['美元兑人民币最近一次中间价？','沪铜报价波动的历史情景如何？','SCFI 运价可以用来判断方向吗？'],
    selected:['仅核对所选指标的数值和时间','这些指标中哪些需要重新核实？','自选数据最近怎么变化？'],
    content:['有什么关于降噪耳机的评测？','有哪些充电器拆解资料？','看最近的新品和众筹'],
    all:['美国扩展坞 Anker 和 UGREEN 的销量与销售额？','本部门有哪些经营核查事项？','预测美国扩展坞下一完整月销量','奥海半年报增收后利润也涨了吗？']
  };
  const labels={all:'全板公开资料',page:'当前部门',selected:'自选指标',market:'海外市场',reports:'财报与人员',hr:'招聘 · 当前平台',metrics:'行情与指标',content:'评测与资讯',weather:'航线气象'};
  function mount(ctx){
    const dialog=el('dialog','da-talk');dialog.id='daTalkBox';dialog.setAttribute('aria-labelledby','daTalkTitle');
    const title=el('h2','da-title','问看板');title.id='daTalkTitle';
    const flag=badge('本地查数'),status=txt('','da-small'),evidence=div('da-talk-feed'),choices=div('da-suggestions'),input=el('textarea','da-input');
    const scopeWrap=div('da-row'),region=el('span','da-small'),live=el('div','da-hidden');
    const picker=el('details','da-watch'),picked=el('summary',''),search=el('input','da-input'),matches=div('da-watch-items'),pickedTags=div('da-watch-tags');
    search.placeholder='输入指标名或编号';search.type='search';search.autocomplete='off';search.setAttribute('aria-label','筛选自选指标');
    picker.hidden=true;picker.append(picked,search,matches,pickedTags);
    ctx.state.selected=[];
    const candidates=Object.entries(ctx.payload.directory.series)
      .filter(([id])=>ctx.data[id]?.rows?.length&&ctx.data[id]?.cols?.length&&!g.DNSReadings?.isSnapshot(id,ctx.data)&&!['P83','P266','P267','P268','P269'].includes(id));
    function chooseMetrics(){
      const list=ctx.state.selected,q=search.value.trim().toLowerCase();
      picked.textContent=list.length?'自选 '+list.length+' / 4　'+list.join('、'):'选择 1 至 4 项指标';
      matches.replaceChildren();pickedTags.replaceChildren();
      const options=candidates.filter(([p,v])=>(p+' '+v[0]+' '+v[1]).toLowerCase().includes(q));
      for(const [p,v] of options){
        const box=el('input');box.type='checkbox';box.value=p;box.checked=list.includes(p);box.disabled=!box.checked&&list.length>=4;
        const l=put(el('label','da-watch-one'),box,el('span','',p+' · '+v[0]),el('small','',ctx.data[p].rows.at(-1)[0]||'日期未列'));
        box.addEventListener('change',()=>{
          const next=box.checked?[...list,p]:list.filter(x=>x!==p);
          if(next.length>4)return;
          const old=matches.scrollTop;ctx.state.selected=next;last=null;cloud.reset();updateFlag();chooseMetrics();
          matches.scrollTop=old;matches.querySelector('input[value="'+p+'"]')?.focus({preventScroll:true});meters();
        });
        matches.append(l);
      }
      if(!options.length)matches.append(txt('没有匹配的可读数值指标。','da-small'));
      const done=btn('按选择查数',()=>{picker.open=false;input.value='仅核对所选指标的数值和时间';askNow()});done.disabled=!list.length||active;
      pickedTags.append(btn('清空选择',()=>{ctx.state.selected=[];search.value='';last=null;cloud.reset();updateFlag();chooseMetrics();meters();search.focus()}),done);
    }
    search.addEventListener('input',chooseMetrics);
    const isLocal=location.hostname==='127.0.0.1'&&location.protocol==='http:';
    let scope='all',last=null,origin=null,controller=null,active=false,epoch=0,ready=false,history=[];
    let switchingMode=false,ignoreCloseEvents=0,lastAnchor=null,lastChannel='local',lastStateKey='';
    // 同一批商品的追问共用最初的筛选。切换页面上的控件不会改写旧回答的返回目标。
    const filterSnapshots=new WeakMap();
    const model=el('input');model.type='checkbox';model.id='daAIEnabled';model.checked=false;
    const modelLabel=put(el('label','da-check'),model,el('span','','本机 AI 解读'));modelLabel.hidden=true;
    const exit=btn('关闭',()=>dialog.close());exit.setAttribute('aria-label','关闭问看板');
    const avatarImg=el('img');avatarImg.alt='';avatarImg.decoding='async';avatarImg.draggable=false;
    const avatarBadge=put(el('span','da-mascot-avatar'),avatarImg);avatarBadge.setAttribute('aria-hidden','true');avatarBadge.hidden=true;
    // 仅切换现有对话的布局。草稿、引用、滚动位置和请求都属于同一个会话。
    const views=div('da-window-modes'),previousQuestions=el('nav','da-questions');
    views.setAttribute('role','group');views.setAttribute('aria-label','对话窗口大小');
    previousQuestions.setAttribute('aria-label','跳转到本次提问');
    const windowSizes=[
      ['wide','大窗','M3 5h18v14H3z M7 9h10M7 13h6'],
      ['full','全屏','M4 10V4h6m4 0h6v6m0 4v6h-6M10 20H4v-6'],
      ['side','侧栏','M3 5h18v14H3z M13 5v14'],
      ['mascot','小窗','M3 5h18v14H3z M12 11h7v6h-7z']
    ];
    let mascotModeBtn=null;
    function getMascotAnchor(){
      const direct=g.DNSMascot?.getAnchorRect?.();
      if(direct&&Number.isFinite(direct.x)&&Number.isFinite(direct.y))return direct;
      const st=g.DNSMascot?.getState?.();
      if(st&&st.mounted){
        const actor=document.querySelector('#dns-mascot-root .dns-mascot-actor');
        const r=actor?.getBoundingClientRect();
        return {
          x:Number.isFinite(st.x)?st.x:(r?Math.round(r.left):window.innerWidth-120),
          y:Number.isFinite(st.y)?st.y:(r?Math.round(r.top):window.innerHeight-170),
          w:r&&r.width>0?Math.round(r.width):(st.state==='peek'?62:96),
          h:r&&r.height>0?Math.round(r.height):(st.state==='peek'?116:146),
          dock:st.dock||'float'
        };
      }
      return null;
    }
    function positionMascot(anchor){
      if(anchor)lastAnchor=anchor;
      const vw=window.innerWidth,vh=window.innerHeight;
      if(vw<=610){
        dialog.style.removeProperty('--mascot-chat-left');
        dialog.style.removeProperty('--mascot-chat-top');
        return;
      }
      const a=anchor||lastAnchor||getMascotAnchor();
      const margin=12,vMargin=16,gap=14;
      const panelW=Math.min(420,vw-24),panelH=Math.min(600,vh-32);
      let left=vw-margin-panelW,top=vh-vMargin-panelH;
      if(a&&Number.isFinite(a.x)&&Number.isFinite(a.y)){
        const aw=a.w||96,ah=a.h||146,dock=a.dock||'float';
        const onLeft=dock==='left'||(dock!=='right'&&(a.x+aw/2)<vw/2);
        if(onLeft){
          const rightSpace=vw-margin-(a.x+aw+gap);
          const leftSpace=a.x-gap-margin;
          left=rightSpace>=panelW?a.x+aw+gap:leftSpace>=panelW?a.x-gap-panelW:vw-margin-panelW;
        }else{
          const leftSpace=a.x-gap-margin;
          const rightSpace=vw-margin-(a.x+aw+gap);
          left=leftSpace>=panelW?a.x-gap-panelW:rightSpace>=panelW?a.x+aw+gap:margin;
        }
        const centerY=a.y+ah/2;
        top=centerY-panelH*0.65;
      }
      left=Math.max(margin,Math.min(vw-margin-panelW,Math.round(left)));
      top=Math.max(vMargin,Math.min(vh-vMargin-panelH,Math.round(top)));
      dialog.style.setProperty('--mascot-chat-left',left+'px');
      dialog.style.setProperty('--mascot-chat-top',top+'px');
    }
    function syncMascotChrome(){
      const mounted=Boolean(g.DNSMascot?.isMounted?.());
      const isMascot=dialog.dataset.window==='mascot';
      if(mascotModeBtn)mascotModeBtn.hidden=!mounted;
      title.textContent=isMascot?'和宏 AI 小助手':'问看板';
      exit.setAttribute('aria-label',isMascot?'关闭和宏 AI 小助手':'关闭问看板');
      const sprite=mounted?g.DNSMascot?.sprites?.idle:'';
      if(isMascot&&sprite){
        if(avatarImg.src!==sprite)avatarImg.src=sprite;
        avatarBadge.hidden=false;
      }else{
        avatarBadge.hidden=true;
      }
    }
    function emitState(){
      const detail={
        open:Boolean(dialog.open),
        mode:dialog.dataset.window||'wide',
        busy:active,
        cloudAvailable:Boolean(cloud.available),
        cloudEnabled:Boolean(cloud.enabled)
      };
      const key=[detail.open,detail.mode,detail.busy,detail.cloudAvailable,detail.cloudEnabled].join('|');
      if(key===lastStateKey)return;
      lastStateKey=key;
      document.dispatchEvent(new CustomEvent('dns:dialogue:state',{detail}));
    }
    function emitBusy(on,channel){
      document.dispatchEvent(new CustomEvent('dns:dialogue:busy',{detail:{busy:Boolean(on),channel:channel||'local'}}));
    }
    function emitReplied(ok,titleText){
      document.dispatchEvent(new CustomEvent('dns:dialogue:replied',{detail:{ok:Boolean(ok),title:String(titleText||''),open:Boolean(dialog.open)}}));
    }
    function setWindowSize(mode){
      const wasOpen=dialog.open;
      const prevMode=dialog.dataset.window;
      const wasModal=wasOpen&&prevMode!=='mascot';
      const nextModal=mode!=='mascot';
      const top=evidence.getBoundingClientRect().top;
      const anchor=Array.from(evidence.children).find(n=>n.getBoundingClientRect().bottom>top+1);
      const offset=anchor?anchor.getBoundingClientRect().top-top:0;
      dialog.dataset.window=mode;
      syncMascotChrome();
      views.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.window===mode)));
      if(mode==='mascot')positionMascot(lastAnchor||getMascotAnchor());
      if(wasOpen&&wasModal!==nextModal){
        switchingMode=true;
        ignoreCloseEvents++;
        try{
          dialog.close();
          if(nextModal)dialog.showModal();
          else dialog.show();
        }finally{
          switchingMode=false;
        }
      }
      if(dialog.open&&anchor){
        const adjust=()=>{evidence.scrollTop+=anchor.getBoundingClientRect().top-evidence.getBoundingClientRect().top-offset};
        adjust();
        if(evidence.querySelector('.da-chart'))window.dispatchEvent(new Event('resize'));
      }
      if(dialog.open)emitState();
    }
    for(const [mode,name,path] of windowSizes){
      const b=btn('',()=>setWindowSize(mode),'da-window-option');
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg'),stroke=document.createElementNS(icon.namespaceURI,'path');
      icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');stroke.setAttribute('d',path);
      icon.append(stroke);b.append(icon,el('span','da-window-label',name));
      b.dataset.window=mode;b.title=name;b.setAttribute('aria-label',name);
      if(mode==='mascot'){mascotModeBtn=b;b.hidden=!g.DNSMascot?.isMounted?.()}
      views.append(b);
    }
    setWindowSize('wide');
    const titleGroup=div('da-row da-talk-title-group',title,flag);
    const head=div('da-talk-top',div('da-talk-brand',avatarBadge,titleGroup),div('da-window-actions',views,exit));
    const form=el('form','da-compose'),submit=btn('提问',()=>{},'da-button da-primary');submit.type='submit';
    const discover=btn('AI 找指标',findEvidence);discover.hidden=true;discover.title='根据输入框的问题从可用指标目录推荐取数范围';
    input.maxLength=420;input.wrap='soft';input.placeholder='输入问题，例如“预测德国扩展坞下一个完整月销量”';input.setAttribute('aria-label','看板问题');input.rows=2;input.autocomplete='off';input.spellcheck=false;
    const clear=btn('清空对话',reset),download=btn('导出问答',save);
    const cancel=btn('停止解读',()=>{controller?.abort()});cancel.hidden=true;
    const info=txt('计算在本页完成。只发送本轮问题和所选证据给本机模型，关闭页面后不保留历史。','da-small');
    const toolbox=div('da-split',div('da-row',modelLabel,clear,download),div('da-row',discover,cancel,submit));
    const intro=div('da-talk-intro',el('h3','da-sub','先从一个业务问题开始'),txt('可查销售、招聘与公开财报，或对一个市场做回测。回答会分开列出原始依据、计算结果和可选的模型解释。'));
    live.setAttribute('role','status');live.setAttribute('aria-live','polite');
    evidence.setAttribute('aria-label','当前问答记录');evidence.tabIndex=0;evidence.setAttribute('role','region');
    const context=div('da-context',scopeWrap,picker,region,status,previousQuestions);
    function indexTurns(){
      previousQuestions.replaceChildren();
      previousQuestions.hidden=!history.length;
      if(!history.length)return;
      previousQuestions.append(el('h3','','本次提问（'+history.length+'）'));
      const turns=Array.from(evidence.querySelectorAll('.da-turn'));
      history.forEach((item,i)=>{
        const jump=btn(item.q,()=>{
          const turn=turns[i];
          turn.scrollIntoView({block:'start',behavior:'instant'});
          turn.focus({preventScroll:true});
        },'da-turn-jump');
        jump.title=item.q;
        previousQuestions.append(jump);
      });
      syncTurn();
    }
    function syncTurn(){
      if(!dialog.open||!history.length||previousQuestions.offsetWidth===0)return;
      const top=evidence.getBoundingClientRect().top+24;
      const turns=Array.from(evidence.children);
      let idx=turns.findIndex(n=>n.getBoundingClientRect().bottom>top);
      if(evidence.scrollHeight-evidence.clientHeight-evidence.scrollTop<3)idx=turns.length-1;
      const buttons=previousQuestions.querySelectorAll('button');
      buttons.forEach((b,i)=>{
        if(i===idx){
          if(!b.hasAttribute('aria-current')){
            b.setAttribute('aria-current','location');
            const r=b.getBoundingClientRect(),p=previousQuestions.getBoundingClientRect();
            if(r.bottom>p.bottom||r.top<p.top)previousQuestions.scrollTop+=r.top-p.top-35;
          }
        }else b.removeAttribute('aria-current');
      });
    }
    evidence.addEventListener('scroll',syncTurn,{passive:true});
    const cloud=g.DNSOnlineChat.channel(ctx,{input,flag,info,status,context,submit,intro,live,scope:()=>scope,
      clearContext:()=>{last=null},update:updateFlag,suggest:suggestions,ask:askNow});
    put(form,input,toolbox,info);
    put(dialog,div('da-talk-inner',head,context,evidence,choices,form,live));
    function sizeInput(){
      input.style.height='auto';
      if(input.value)input.style.height=(input.scrollHeight+2)+'px';
    }
    input.addEventListener('input',sizeInput);
    document.body.append(dialog);
    function updateFlag(){
      if(ready&&model.checked){flag.textContent='本机 AI 可用';flag.className='da-badge da-green';status.textContent='本机小模型只解释证据，不接收订单、测算表和联系人。'}
      else{flag.textContent='本地查数与统计';flag.className='da-badge';status.textContent=ready?'模型解读已关闭，可继续查数和回测。':isLocal?'本机模型未连接，可继续查数。':'当前文件在本地查数，不消耗线上额度。'}
      info.textContent=ready&&model.checked?'只将本轮问题和命中证据发到 127.0.0.1。请勿输入客户资料、密钥或员工信息。':'Enter 提问，Shift + Enter 换行。对话只保留在这次页面会话中。';
      if(cloud.available&&!cloud.enabled){
        flag.textContent='本页查数';status.textContent='所有计算都在当前页面完成，不占用每日对话次数。';
      }
      modelLabel.hidden=!ready||cloud.enabled;
      cloud.refresh();submit.disabled=active||cloud.checking;
      showFinder();
      if(dialog.open)emitState();
    }
    function showFinder(){
      discover.hidden=cloud.enabled||!ready||!model.checked||active||ctx.state.platform==='zhaopin'||!['all','metrics','page'].includes(scope);
    }
    async function findEvidence(){
      const s=input.value.trim();
      if(!s||active){status.textContent='先在输入框写下要查的业务问题，再点击“AI 找指标”。';input.focus();return}
      if(/私密|个人|员工|账户|账号|@|手机号|[0-9]{10}|密钥|密码|口令|[a-z0-9_\-]{26,}|cookie|token|api.?key|粘贴|本地表单|订单号|身份证/i.test(s)){
        status.textContent='指标检索只使用业务主题，请勿填写个人或敏感信息。';return;
      }
      const local=scope==='page'?new Set(Array.from(document.querySelectorAll('[data-source-pids]')).flatMap(n=>n.dataset.sourcePids.split(' '))):null;
      const list=candidates.filter(([pid])=>!local||local.has(pid));
      const meta=list.map(([pid,m])=>pid+'|'+m[0].replace(/[|\r\n]/g,' ').slice(0,29));
      if(!meta.length){status.textContent='当前范围没有可检索的数值序列。';return}
      const chunks=[];for(let i=0;i<meta.length;i+=9)chunks.push(meta.slice(i,i+9).join('\n'));
      const id=++epoch,job=new AbortController();controller=job;busy(true,'local-ai');
      const timer=setTimeout(()=>job.abort(),74000);status.textContent='正在本机根据指标名称筛选。尚未读取数值。';
      try{
        const reply=await fetch('/api/interpret',{method:'POST',credentials:'omit',cache:'no-store',signal:job.signal,
          headers:{'Content-Type':'application/json','X-DNS-Panel':'1'},
          body:JSON.stringify({question:s,mode:'catalog',scope:labels[scope],facts:chunks})});
        if(!reply.ok)throw Error();
        const packet=await reply.json();if(id!==epoch)return;
        const ids=(packet.selected||[]).filter(p=>list.some(x=>x[0]===p)).slice(0,3);
        if(!ids.length){status.textContent='未找到直接相关的指标。可改用指标编号或选择资料范围。';return}
        ctx.state.selected=ids;controller=null;selectScope('selected');picker.open=true;
        const label=ids.map(i=>i+' '+ctx.payload.directory.series[i][0]).join('、');
        status.textContent='本机 AI 推荐 '+label+'。可修改勾选，再点击“按选择查数”。';
        picked.focus();
      }catch{if(id===epoch)status.textContent='本次指标检索未完成，可在“自选指标”手动选择。'}
      finally{clearTimeout(timer);if(id===epoch){controller=null;busy(false,'local-ai')}}
    }
    async function detect(){
      if(!isLocal){updateFlag();return}
      try{
        const r=await fetch('/api/status',{signal:AbortSignal.timeout(3500),cache:'no-store'});
        const x=r.ok?await r.json():{}; ready=!!(x.ready&&x.local);model.checked=ready;
      }catch{ready=false}
      updateFlag();
    }
    model.addEventListener('change',updateFlag);
    function suggestions(){
      const guide=scope==='page'?({index:'all',hr:'hr',marketing:'market',product:'content',design:'content'}[ctx.page]):scope;
      const a=ctx.state.platform==='zhaopin'&&scope!=='reports'?(ctx.state.jobScope==='affiliate'?['海盈智联的岗位有哪些？','志泽科技在惠州有多少岗位？','可以和母公司一起算吗？']:sample.hr):(sample[guide==='all'&&ctx.page==='hr'?'hr':guide]||sample.all);
      choices.replaceChildren();
      const followUps=last?.rivalBrands?.length===2&&!last.filtered?['为什么差这么多？','这两个品牌同款有变化吗？','上面的数据是哪个日期的？']:null;
      const offered=cloud.shortcuts(followUps||a,history.length).filter(s=>s!==history.at(-1)?.q);
      for(const s of offered.slice(0,history.length?2:4)){const b=btn(s,()=>{input.value=s;askNow()},'da-suggestion');b.disabled=active||cloud.checking;choices.append(b)}
    }
    function meters(){
      const s=ctx.state.market,p=ctx.payload.market;
      region.textContent=scope==='selected'?(ctx.state.selected.map(k=>ctx.payload.directory.series[k][0]).join('、')||'只读选中项，未选择时不返回全板结果。'):
        scope==='market'?'默认采用 '+p.sites[s.site]+' · '+(s.archiveSub?g.DNSRivals.current(ctx.data._rivals,s.site,s.archiveSub)?.label+'（11 月样本）':p.sub[s.sub][1])+'，可在提问中另行指定。':
        scope==='hr'?'独立招聘来源　'+(ctx.state.platform==='zhaopin'?'智联招聘 · '+(ctx.state.jobScope==='affiliate'?'控股公司单列':'同业对照主体'):'BOSS 直聘'):
        scope==='page'?ctx.department+' · 本部门卡片与所挂工具':
        '基础看板截至 '+(ctx.data._snapshot?.as_of||'各项标示日')+'。新资料按各自日期。';
    }
    function selectScope(key){
      let opts=Object.entries(labels);
      if(ctx.state.platform==='zhaopin')opts=opts.filter(([v])=>v==='hr'||v==='reports');
      if(!opts.some(([v])=>v===key))key=ctx.state.platform==='zhaopin'?'hr':opts[0][0];
      if(scope!==key){last=null;controller?.abort();cloud.reset()}
      scope=key;
      picker.hidden=key!=='selected';picker.open=key==='selected'&&!ctx.state.selected.length;
      if(key==='selected'){search.value='';chooseMetrics()}
      scopeWrap.replaceChildren(select('取数范围',opts,key,v=>{selectScope(v);scopeWrap.querySelector('select').focus()},'daTalkScope'));
      const sel=scopeWrap.querySelector('select');if(sel)sel.disabled=active;
      meters();suggestions();updateFlag();
    }
    function reset(){
      epoch++;controller?.abort();history=[];last=null;input.value='';ctx.state.selected=[];matches.replaceChildren();pickedTags.replaceChildren();evidence.replaceChildren(intro);
      cloud.reset();busy(false,lastChannel);selectScope(ctx.state.platform==='zhaopin'?'hr':'all');download.disabled=true;indexTurns();sizeInput();
      if(dialog.open)input.focus();
    }
    function busy(on,channel){
      const changed=active!==on;
      if(channel)lastChannel=channel;
      active=on;cloud.setBusy(on);submit.disabled=on||cloud.checking;cancel.hidden=!on;download.disabled=on||!history.length;
      cancel.textContent=cloud.enabled?'停止':'停止解读';submit.hidden=on;model.disabled=on;
      showFinder();
      choices.querySelectorAll('button').forEach(b=>b.disabled=on);
      const picker=scopeWrap.querySelector('select');if(picker)picker.disabled=on;
      if(scope==='selected')chooseMetrics();
      if(changed){
        emitBusy(on,channel||lastChannel);
        if(dialog.open)emitState();
      }
    }
    function save(){
      if(!history.length)return;
      csv('看板问答_'+ctx.payload.market.asOf,[['问题','资料范围','看板结果','引用','AI 解读','模型','记录时间','外部核对'],
        ...history.map(r=>[r.q,r.scope,r.a.title+' '+r.a.facts.join('\n'),[...r.a.refs,...(r.sources||[])].join('\n'),r.ai||'',r.model||'未使用模型',r.at,r.external||''])]);
    }
    function follow(a,savedFilters){
      if(a.action?.[0]==='confirmBrand'&&a.rephrase){
        if(active)return;
        input.value=a.rephrase;input.focus();askNow();return;
      }
      dialog.close();
      let [which,mode]=a.action;
      if(which==='switch'){
        const bs=document.querySelectorAll('#dns-hr-channel .da-channel-top .da-hroptions button');bs[mode==='boss'?0:1]?.click();
        if(mode==='affiliate')document.querySelector('#da-zl-entity button:nth-child(2)')?.click();
        document.getElementById('dns-hr-channel')?.scrollIntoView({block:'start'});return;
      }
      if(which==='market'&&mode==='usfocus'&&a.context?.usfocus){
        ctx.state.usfocus={...a.context.usfocus};ctx.open('market','usfocus');return;
      }
      if(which==='market'&&mode==='five'&&a.context?.five){
        ctx.state.five={...a.context.five};ctx.open('market','five');return;
      }
      if(a.context?.site){
        const m=ctx.state.market;m.site=a.context.site;m.sub=a.context.sub;
        if(mode==='rivals'&&a.context.rivalBrands){
          const [brand,other]=a.context.rivalBrands;
          m.archiveSub=a.context.rivalSub!==m.sub?a.context.rivalSub:'';
          m.rivalUI=savedFilters?{...savedFilters,route:true}:{metric:'qty',sort:'qty',page:1,brand,other:other||'',filter:'',query:'',listPage:0,linkAsin:a.context.asin||'',route:true};
        }else m.archiveSub='';
        if(a.horizon)m.horizon=a.horizon;
        if(mode==='own'||mode==='portfolio'){m.month=a.context.month||ctx.payload.own?.last;m.asin=a.context.asin||''}
      }
      ctx.open(which,mode);
      if(a.quote&&which==='operations'&&mode==='fx'){
        document.getElementById('da-stress-id')?.closest('details')?.dispatchEvent(new CustomEvent('dns-show-quote',{detail:a.quote}));
      }
    }
    function write(q,a,plan){
      const row=div('da-turn'),question=div('da-user',el('span','da-small',labels[scope]+(plan?.body?.web?' · 联网补充':'')),txt(q,'da-body'));
      const response=div('da-reply',el('h3','da-sub',a.title));
      if(a.graph){
        const r=a.graph;
        const baseline=r.id==='last'?'沿用上期销量作为基准':r.gain>0?'回测平均绝对误差低于持平基线':'回测未优于持平基线';
        response.append(txt(baseline+(r.weak?'。仅作情景参考。':'。预测有误差，实际销量可能不同。'),r.weak?'da-alert':'da-note'));
        response.append(div('da-stats',statPoint(r.target+' 参考量',num(r.point)+' 件'),statPoint('回测加权绝对百分比误差（WAPE）',num(r.test.wape,1,'%'))));
      }
      const ref=a.context,brands=ref?.rivalBrands;
      const z=brands?.length===2&&!ref.asin&&g.DNSRivals.current(ctx.data._rivals,ref.site,ref.rivalSub||ref.sub);
      const pair=a.pairStats;
      const showPair=z&&pair?.length===2;
      if(showPair){
        response.append(g.DNSRivals.comparison(z,pair[0],pair[1]));
        response.append(txt(z.date+' 采集，来源为 Sorftime 同站同细类样本。'+(z.site!=='US'?'金额币种待核，未换算。':''),'da-small'));
      }
      let brandIndex=-1;
      a.facts.forEach(t=>{
        if(showPair){
          if(t.includes('款商品预估月销')){brandIndex++;return}
          if(t.startsWith('两者样本销量相差'))return;
          if(t.startsWith('走量款')&&pair[brandIndex])t=pair[brandIndex].name+' '+t;
        }
        response.append(txt(t,'da-body'));
      });
      if(a.graph)response.append(g.DNSCharts.chart(a.graph.history,a.graph,a.title));
      if(a.refs.length)response.append(summary('查看 '+a.refs.length+' 条依据',div('da-stack',...a.refs.map(f=>{
        const pid=f.match(/^P(\d+)\b/),page=f.match(/第\s*(\d+)\s*页/);
        const doc=page?ctx.payload.filings.reports.find(x=>f.includes(x.company)&&(f.includes(x.term)||a.title.includes(x.term))):null;
        if(doc)return anchor(f+' ↗',doc.source+'#page='+page[1]);
        if(pid&&typeof PROV!=='undefined'){
          const record=ctx.data._records?.['P'+pid[1]];
          if(record?.url?.startsWith('https://')&&record.date&&f.includes(record.date)&&g.DNSReadings?.isSnapshot('P'+pid[1],ctx.data))return anchor(f+' · 查看原件 ↗',record.url);
          const src=PROV.find(x=>Number(x.id)===Number(pid[1]));if(src?.url?.startsWith('https://'))return anchor(f+' ↗',src.url);
        }
        if(ctx.state.platform==='zhaopin'){
          const source=ctx.state.jobScope==='affiliate'?ctx.payload.jobAffiliates:ctx.payload.jobs;
          const co=source?.companies.find(c=>f.includes(c.legal));if(co)return anchor(f+' ↗',co.url);
        }
        const marine=ctx.payload.marine.items.find(v=>f.includes('· '+v.code+' ·'));if(marine)return anchor(f+' ↗',marine.url);
        return txt(f,'da-small');
      }))));
      if(a.action){
        const members=a.context?.members;
        if(members&&!filterSnapshots.has(members))filterSnapshots.set(members,{...ctx.state.market.rivalUI});
        const view=members?filterSnapshots.get(members):null;
        if(a.fiveTargets?.length){
          for(const part of a.fiveTargets)response.append(btn('查看'+part.label,()=>follow({...a,context:{group:'five',five:{...part.state}}},view),'da-link'));
        }else response.append(btn(a.action[2],()=>follow(a,view),'da-link'));
      }
      const ai=div('da-explanation');ai.hidden=true;
      if(plan&&!plan.localOnly){
        const expandable=summary('展开查数结果',response,!plan.docs.length);
        expandable.classList.add('dc-calculation');
        if(a.stop&&plan.docs.length)expandable.open=false;
        row.append(question,ai,expandable);
        if(a.stop&&!plan.docs.length&&plan.web)expandable.open=false;
      }else{
        response.append(ai);row.append(question,response);
        if(plan?.docs?.length&&a.chatDocs){
          response.replaceChildren(el('h3','da-sub',a.title));cloud.sourceList(plan.docs,'K',response,true);
        }
      }
      const online=cloud.externalAction(q,plan);if(online)row.append(online);
      row.tabIndex=-1;
      evidence.append(row);indexTurns();return {row,ai};
    }
    function statPoint(name,value){return div('da-stat',el('span','',name),el('strong','',value))}
    async function askNow(){
      const query=input.value.trim();if(!query||active){input.focus();return}
      if(cloud.checking){status.textContent='正在确认连接，请稍后发送。';return}
      if(g.DNSChatSources.credential(query)||cloud.enabled&&g.DNSChatSources.sensitive(query)){
        status.textContent='请移除个人资料、网址或密钥后再提问。这段内容没有发出。';live.textContent=status.textContent;input.focus();return;
      }
      if(scope==='selected'&&ctx.state.selected.length)picker.open=false;
      const id=++epoch;updateFlag();
      input.value='';sizeInput();intro.remove();
      let hit,plan,lookupFailed=false;
      try{
        hit=cloud.enabled?cloud.lookup(query,scope,last):g.DNSLookup.answer(query,scope,ctx,last);
        if(cloud.enabled){
          plan=cloud.makePlan(query,scope,hit);
          if(plan.blocked){
            input.value=query;status.textContent='此内容不能发往云端。可切换到看板查数，或移除私人信息。';
            if(!history.length)evidence.replaceChildren(intro);
            live.textContent=status.textContent;input.focus();return;
          }
        }
        last=hit.context?{...hit.context,refs:hit.refs.slice()}:hit.stop?last:{group:scope,refs:hit.refs.slice()};
      }catch(e){
        lookupFailed=true;
        console.error('查数异常',e);hit={title:'当前证据不完整',facts:['暂时无法核算该问题，请换一个指标或查询范围。'],refs:[],stop:true};
      }
      const item={q:query,scope:labels[scope],a:hit,at:new Date().toISOString()};
      if(hit.chatDocs)item.sources=hit.chatDocs.map(d=>[d.ref,d.url].filter(Boolean).join(' '));
      history.push(item);
      if(history.length>25){history.shift();evidence.firstElementChild?.remove()}
      const {row,ai}=write(query,hit,plan);meters();suggestions();busy(false,'local');input.focus({preventScroll:true});
      row.scrollIntoView({block:'start',behavior:'instant'});live.textContent=hit.title+'。'+hit.facts[0];
      if(cloud.enabled){
        if(!plan?.body){emitReplied(!lookupFailed,hit.title);return}
        const ch=plan.body.web?'cloud-web':'cloud-ai';
        const job=new AbortController();controller=job;
        const timeout=setTimeout(()=>job.abort(),58500);busy(true,ch);
        try{
          await cloud.request(plan,ai,item,job.signal,()=>id===epoch);
          if(id===epoch&&dialog.open){
            const fold=row.querySelector('.dc-calculation');
            if(fold&&!item.ai&&!item.external)fold.open=true;
            if(fold&&(item.external||item.ai)){
              const c=fold.querySelector('.da-reply > .da-link');
              if(c)fold.before(c);
              if(hit.chatDocs||hit.stop||!hit.graph&&!hit.action&&!hit.refs.some(r=>/PDF|第\s*\d+\s*页/.test(r)))fold.hidden=true;
            }
            if(evidence.scrollTop+evidence.clientHeight>=row.offsetTop-evidence.offsetTop-24)row.scrollIntoView({block:'start',behavior:'instant'});
          }
        }finally{
          clearTimeout(timeout);
          if(id===epoch){
            controller=null;busy(false,ch);suggestions();
            if(!job.signal.aborted)emitReplied(Boolean(item.ai||item.external),hit.title);
          }
        }
        return;
      }
      if(!ready||!model.checked||hit.stop||!hit.refs.length){emitReplied(!lookupFailed,hit.title);return}
      const job=new AbortController();controller=job;const timeout=setTimeout(()=>job.abort(),76000);
      busy(true,'local-ai');ai.hidden=false;ai.append(txt('正在本机解读，计算结果已列出。','da-small'));
      let localAiOk=false;
      try{
        const r=await fetch('/api/interpret',{method:'POST',credentials:'omit',cache:'no-store',signal:job.signal,
          headers:{'Content-Type':'application/json','X-DNS-Panel':'1'},
          body:JSON.stringify({question:query,scope:heading(labels[scope]+' · '+hit.title,80),facts:hit.facts.slice(0,8).map(s=>heading(s,430)),mode:hit.graph?'forecast':'interpret'})});
        if(!r.ok)throw Error('unavailable');
        const out=await r.json();if(id!==epoch)return;
        if(!out.meaning||!out.next||!out.engine)throw Error('invalid');
        item.ai=out.meaning+' '+out.next;item.model=out.engine;localAiOk=true;
        ai.replaceChildren(el('strong','','本机 AI 解读 · '+out.topic),txt(out.meaning,'da-body'),txt('可核对的下一步　'+out.next,'da-note'),txt(out.engine+' · 模型从已核定解释中选读，数字由看板计算。','da-small'));
        if(Number.isInteger(out.evidence)&&out.evidence>=1&&out.evidence<=hit.facts.length){
          ai.append(summary('模型选取的证据',txt(hit.facts[out.evidence-1])));
        }
        live.textContent='本机 AI 解读已完成。';
      }catch(e){
        if(id===epoch)ai.replaceChildren(txt(job.signal.aborted?'解读已停止。上方查数结果已保留。':'未取得通过检查的模型解读。请以上方计算和取数依据为准。','da-small'));
      }finally{
        clearTimeout(timeout);
        if(id===epoch){
          controller=null;busy(false,'local-ai');
          if(!job.signal.aborted)emitReplied(localAiOk,hit.title);
        }
      }
    }
    function heading(s,n){return String(s).slice(0,n)}
    input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();askNow()}});
    form.addEventListener('submit',e=>{e.preventDefault();askNow()});
    dialog.addEventListener('click',e=>{if(e.target===dialog&&dialog.dataset.window!=='mascot')dialog.close()});
    dialog.addEventListener('close',()=>{
      if(ignoreCloseEvents>0){ignoreCloseEvents--;return}
      if(switchingMode||dialog.open)return;
      controller?.abort();
      emitState();
      if(origin?.isConnected&&!origin.hidden&&!origin.closest?.('#daTalkBox'))origin.focus({preventScroll:true});
    });
    dialog.addEventListener('keydown',e=>{
      if(e.key?.toLowerCase()==='q'&&e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!e.repeat&&dialog.dataset.window==='mascot'){
        e.preventDefault();e.stopPropagation();setWindowSize('wide');input.focus({preventScroll:true});return;
      }
      if(e.key!=='Escape')e.stopPropagation();
    });
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&dialog.open&&dialog.dataset.window==='mascot'){
        if(document.querySelectorAll('dialog[open]').length>1)return;
        e.preventDefault();dialog.close();
      }
    });
    document.addEventListener('dns:mascot:lifecycle',e=>{
      syncMascotChrome();
      if(e.detail&&e.detail.mounted===false&&dialog.open&&dialog.dataset.window==='mascot')dialog.close();
    });
    window.addEventListener('resize',()=>{
      if(dialog.open&&dialog.dataset.window==='mascot')positionMascot(lastAnchor||getMascotAnchor());
    });
    reset();updateFlag();detect();syncMascotChrome();
    return {
      reset,
      open(key,query){
        const wasOpen=dialog.open;
        if(!wasOpen)origin=document.activeElement;
        if(dialog.dataset.window==='mascot'){
          setWindowSize('wide');
          if(!dialog.open)dialog.showModal();
        }else if(!wasOpen){
          dialog.showModal();
        }
        syncMascotChrome();
        selectScope(key||scope);cloud.open();if(query)input.value=query;sizeInput();syncTurn();emitState();
        input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length);
      },
      openMascot(anchor){
        if(anchor)lastAnchor=anchor;
        const wasOpen=dialog.open;
        if(!wasOpen)origin=document.activeElement;
        if(dialog.dataset.window!=='mascot')setWindowSize('mascot');
        positionMascot(anchor||lastAnchor);
        if(!dialog.open)dialog.show();
        syncMascotChrome();
        if(!active)selectScope(scope);
        cloud.openForMascot();sizeInput();syncTurn();emitState();
        input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length);
      },
      closeMascot(){
        if(dialog.open&&dialog.dataset.window==='mascot')dialog.close();
      },
      repositionMascot(anchor){
        if(anchor)lastAnchor=anchor;
        if(dialog.open&&dialog.dataset.window==='mascot')positionMascot(anchor||lastAnchor);
      },
      getState(){
        return {open:Boolean(dialog.open),mode:dialog.dataset.window||'wide'};
      }
    };
  }
  g.DNSDialogue={mount};
})(window);

