/* 经营分析总入口。只在本页实际展开时加载相应工具，避免一次拉长首页。 */
(function(){
  'use strict';
  const {q,el,div,put,txt,btn,anchor,num,summary,stat,badge}=window.DNSWorkbenchUI;
  function run(){
    const root=q('#dns-workbench'),pack=q('#da-data');
    if(!root||!pack||root.dataset.ready)return;
    const payload=JSON.parse(pack.textContent),page=PAGE_INFO.id==='strategy'?'index':PAGE_INFO.id;
    const department=PAGE_INFO.label;
    const info={page,department,data:DDATA,payload,state:{platform:'boss',market:{site:'US',sub:'dock'}},open,ask,saveForecast:seed=>open('ledger',seed)};
    if(payload.schema!==1)return;
    root.className='da-scope da-workbench';root.dataset.ready='1';
    const pane=div('da-view'),tabs=div('da-tools'),loaded=new Map(),toolButtons=new Map(),body=div('da-hosts');
    // 不同招聘范围的本机草稿各自保存于本页内存。非当前范围的表单整块从文档移除。
    const opsByScope=new Map();
    const sheetName=()=>info.state.platform==='boss'?'原平台工作区':info.state.jobScope==='affiliate'?'智联控股公司工作区':'智联同业工作区';
    const sheetKey=()=>info.state.platform==='boss'?'boss':info.state.jobScope==='affiliate'?'affiliate':'main';
    const oldId=key=>key==='review'?'dnsReviewMount':key==='product'?'dnsProductMount':'da-area-'+key;
    let current='',origin=null,assistant=null;
    const talk=btn('AI 问看板',()=>ask(null,null),'da-ask');
    talk.title='查数、AI 对话与来源核对（Alt + Q）';
    talk.setAttribute('aria-keyshortcuts','Alt+Q');
    talk.setAttribute('aria-haspopup','dialog');talk.id='daTalk';
    const symbol=document.createElementNS('http://www.w3.org/2000/svg','svg');
    symbol.setAttribute('viewBox','0 0 24 24');symbol.setAttribute('width','20');symbol.setAttribute('height','20');symbol.setAttribute('aria-hidden','true');
    const icon=document.createElementNS(symbol.namespaceURI,'path');
    icon.setAttribute('d','M5 4.5h14a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-7l-5 3v-3H5A2.5 2.5 0 0 1 2.5 16V7A2.5 2.5 0 0 1 5 4.5Zm2.5 9v-2m4.5 2v-5m4.5 5v-3');
    icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','1.7');icon.setAttribute('fill','none');icon.setAttribute('stroke-linecap','round');icon.setAttribute('stroke-linejoin','round');symbol.append(icon);talk.prepend(symbol);
    const tray=div('da-launch',tabs);
    tray.dataset.workbenchTier='primary';
    const find=q('.global-find');
    if(find){find.classList.add('da-scope');find.append(talk)}else tray.prepend(talk);
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','经营研究工具');
    const sectionTitles={market:'竞品与渠道',forecast:'预测与复盘',ledger:'复盘档案',review:'经营核查',reports:page==='hr'?'年报与人员':'同行财报',operations:page==='hr'?'人均测算':'日常测算',marine:'物流气象',product:page==='design'?'设计取舍':'产品验证'};
    const primary={
      index:['market','reports','review','forecast'],marketing:['market','forecast','operations','marine'],
      product:['market','product','forecast','review'],design:['product','market','review'],hr:['reports','operations','review']
    }[page];
    const secondary=['reports','operations','marine','review','market','forecast'].filter(k=>!primary.includes(k));
    const priority=[...primary,...secondary,'ledger'];
    const more=el('details','da-more'),extra=div('da-extra'),moreName=el('summary','','更多工具');
    put(more,moreName,extra);
    const forecastSwitch=div('da-forecast-switch');
    const returnForecast=btn('销量回测',()=>open('forecast'),'da-tool');
    forecastSwitch.append(returnForecast);
    const close=btn('收起',()=>hide(true),'da-close');close.setAttribute('aria-label','收起当前研究工具');close.title='收起当前研究工具（Esc）';
    const closeSvg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    closeSvg.setAttribute('viewBox','0 0 12 12');closeSvg.setAttribute('width','11');closeSvg.setAttribute('height','11');closeSvg.setAttribute('aria-hidden','true');
    const closePath=document.createElementNS(closeSvg.namespaceURI,'path');
    closePath.setAttribute('d','M2.5 2.5l7 7m0-7l-7 7');closePath.setAttribute('stroke','currentColor');closePath.setAttribute('stroke-width','1.6');closePath.setAttribute('stroke-linecap','round');
    closeSvg.append(closePath);close.prepend(closeSvg);
    const collapsedHint=txt('互动分析工作台已收起 · 点击上方任一工具标签立即展开','da-collapsed-hint');
    collapsedHint.setAttribute('role','status');
    const syncHint=()=>{collapsedHint.hidden=page==='design'||!pane.hidden||info.state.platform==='zhaopin'};
    const heading=el('span','da-panel-name');const header=div('da-panel-top',heading,close);
    pane.id='da-view';pane.hidden=true;pane.tabIndex=-1;pane.setAttribute('role','region');
    put(pane,header,body);root.append(tray,collapsedHint,pane);syncHint();
    priority.forEach(k=>{
      const b=btn(sectionTitles[k],()=>{if(current===k)hide(false);else open(k)},'da-tool');
      b.dataset.daTool=k;b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','da-view');
      toolButtons.set(k,b);
      (k==='ledger'?forecastSwitch:primary.includes(k)?tabs:extra).append(b);
    });
    tabs.append(more);header.insertBefore(forecastSwitch,close);forecastSwitch.hidden=true;
    document.addEventListener('pointerdown',e=>{if(more.open&&!more.contains(e.target))more.open=false});
    more.addEventListener('keydown',e=>{if(e.key==='Escape'){more.open=false;moreName.focus()}});
    function originButton(k){
      if(k==='ledger')k='forecast';
      return secondary.includes(k)?moreName:toolButtons.get(k);
    }
    function hide(returnFocus){
      pane.hidden=true;const was=current;current='';syncHint();
      for(const b of toolButtons.values())b.setAttribute('aria-expanded','false');
      moreName.textContent='更多工具';root.dataset.tool='';
      if(returnFocus)(originButton(was)||origin||talk).focus();
    }
    function ensureAssistant(){
      if(!assistant)assistant=window.DNSDialogue.mount(info);
      return assistant;
    }
    function ask(scope,query){
      ensureAssistant().open(scope,query);
    }
    window.DNSMascotChat=Object.freeze({
      open(anchor){ensureAssistant().openMascot(anchor)},
      close(){assistant?.closeMascot()},
      toggle(anchor){
        const state=assistant?.getState?.();
        if(state?.open&&state.mode==='mascot')assistant.closeMascot();
        else ensureAssistant().openMascot(anchor);
      },
      reposition(anchor){assistant?.repositionMascot(anchor)},
      isOpen(){return assistant?.getState?.()||{open:false,mode:'wide'}},
      isReady(){return true}
    });
    document.addEventListener('keydown',e=>{
      if(e.key?.toLowerCase()==='q'&&e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!e.repeat&&!e.defaultPrevented&&
         !document.querySelector('dialog[open]:not(#daTalkBox[data-window="mascot"])')&&!e.target.closest?.('input,textarea,select,[contenteditable="true"]')){
        e.preventDefault();ask(null,null);
      }
    });
    function open(k,mode,scroll=true){
      if(k==='chat'){ask(mode||'all',null);return}
      if(k==='forecast')mode=mode==='private'?'private':'forecast';
      if(k==='market'&&['forecast','private'].includes(mode))k='forecast';
      if(!toolButtons.has(k)||toolButtons.get(k).hidden)return;
      current=k;origin=document.activeElement;pane.hidden=false;more.open=false;syncHint();
      root.dataset.tool=k;
      forecastSwitch.hidden=!['forecast','ledger'].includes(k);
      returnForecast.setAttribute('aria-pressed',String(k==='forecast'));
      moreName.textContent=secondary.includes(k)?sectionTitles[k]:'更多工具';
      heading.textContent=sectionTitles[k]+(k==='operations'&&page==='hr'?' · '+sheetName()+' · 草稿独立':'');pane.setAttribute('aria-label',heading.textContent);
      toolButtons.forEach((button,key)=>button.setAttribute('aria-expanded',String(key===k||(key==='forecast'&&k==='ledger'))));
      const id=k==='forecast'?'market':k;
      loaded.forEach((v,key)=>v.host.hidden=key!==id);
      let obj=loaded.get(id);
      if(!obj){
        const host=div('da-content');host.id=oldId(id);body.append(host);obj={host,api:null};loaded.set(id,obj);
        try{
          if(id==='review')obj.api=window.DNSReview.mount(host,{page,data:DDATA});
          if(id==='market')obj.api=window.DNSMarketResearch.mount(host,info,mode||'rivals');
          if(id==='marine'){obj.api=window.DNSMarine.mount(host,info);if(mode)obj.api.refresh(mode)}
          if(id==='ledger')obj.api=window.DNSLedger.mount(host,{seed:mode||null});
          if(id==='operations')obj.api=window.DNSOps.mount(host,{page,data:DDATA,initial:mode||(page==='hr'?'people':page==='index'?'fx':'orders')});
          if(id==='reports')obj.api=window.DNSReports.mount(host,{page,reports:payload.filings.reports,initial:mode||(page==='hr'?'staff':'finance')});
          if(id==='product')obj.api=window.DNSProduct.mount(host,{page,data:DDATA});
        }catch(e){
          host.replaceChildren(txt('本模块暂时无法显示。原有看板和其他工具可继续使用。','da-alert'));
          console.error('经营分析挂载失败',id,e);
        }
      }else if(id==='market'&&obj.api?.select)obj.api.select(mode||'rivals');
      else if(id==='ledger'&&mode)obj.api?.addSeed(mode);
      else if(id==='reports'&&mode){
        const tab=obj.host.querySelector('[data-rep-mode="'+mode+'"]');
        if(tab&&tab.getAttribute('aria-pressed')!=='true')tab.click();
      }
      else if(id==='marine')obj.api?.refresh?.(mode);
      else if(id==='operations'&&mode){
        const tb=Array.from(obj.host.querySelectorAll('[role=tab]')).find(b=>({orders:/订单/,fx:/汇率/,people:/人均/}[mode]||/0x00/).test(b.textContent));
        if(tb&&tb.getAttribute('aria-selected')!=='true')tb.click();
      }
      if(scroll)requestAnimationFrame(()=>{if(!pane.hidden){pane.focus({preventScroll:true});(matchMedia('(max-width:480px)').matches?pane:root).scrollIntoView({block:'start',behavior:'instant'})}});
    }
    pane.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&!document.querySelector('dialog[open]')&&!/SELECT|INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();hide(true)}
    });
    if(page==='hr'&&payload.jobs){
      window.DNSRecruitment.mount(q('#dns-hr-channel'),q('#dns-hr-other'),payload.jobs,(name,scope)=>{
        const previous=sheetKey(),sheet=loaded.get('operations');
        info.state.platform=name;info.state.jobScope=scope;hide(false);
        if(name!=='boss')info.closeBoss?.();
        if(previous!==sheetKey()){
          if(sheet){sheet.host.remove();opsByScope.set(previous,sheet);loaded.delete('operations')}
          const saved=opsByScope.get(sheetKey());
          if(saved){opsByScope.delete(sheetKey());saved.host.hidden=true;body.append(saved.host);loaded.set('operations',saved)}
        }
        assistant?.reset();
        for(const [k,b] of toolButtons)b.hidden=name==='zhaopin'&&k!=='operations'&&k!=='reports';
        more.hidden=name==='zhaopin';more.open=false;
        if(q('#toTop'))q('#toTop').title=name==='zhaopin'?'回到平台选择':'回到顶部';
      },payload.jobAffiliates);
    }
    window.DNSDepartment.mount(info);
    window.DNSDiscovery.mount(info);
    window.DNSSubpages?.mount?.(info);
    window.DNSAskMetric=pid=>{
      if(!/^P\d+$/.test(pid)||!payload.directory.series[pid]||info.state.platform==='zhaopin')return;
      ask('metrics',pid+' 的最新记录、日期和来源是什么？');
    };
    if(page==='hr')q('#hr-explorer')?.dispatchEvent(new CustomEvent('dns:boss-bind',{detail:info}));
    function route(){
      const entry=location.hash.match(/^#work-(market|rivals|five|usfocus|overview|forecast|ledger|reports|operations|product|review|marine|air|season|chat|brand|portfolio|opportunity|own|private|staff|fx|orders|people)$/);
      if(!entry)return false;
      const target=entry[1],params=new URLSearchParams(location.search);
      const m=info.state.market;
      const key=DDATA._rivals?.nodes.find(v=>v.site===params.get('site')&&v.sub===params.get('category'))
        ||payload.market.nodes.find(v=>v.site===params.get('site')&&v.sub===params.get('category'));
      if(key){
        m.site=key.site;m.sub=key.archived?payload.market.nodes.find(n=>n.site===key.site&&n.group===key.group).sub:key.sub;
        m.archiveSub=key.archived?key.sub:'';
      }
      if(['market','rivals'].includes(target)){
        const brand=window.DNSRivals.term((params.get('brand')||'').slice(0,90));
        m.rivalUI={metric:'qty',sort:'qty',page:1,brand,requested:brand,other:window.DNSRivals.term((params.get('compare')||'').slice(0,90)),
          filter:'',query:'',listPage:0,route:true,linkAsin:(params.get('asin')||'').toUpperCase().slice(0,10)};
      }
      if(target==='five'&&DDATA._fiveMarkets){
        const p=DDATA._fiveMarkets;
        info.state.five={site:Object.hasOwn(p.sites,params.get('site'))?params.get('site'):'US',
          group:Object.hasOwn(p.groups,params.get('group'))?params.get('group'):'bank',
          tab:['price','brands','peer','history'].includes(params.get('view'))?params.get('view'):'price'};
      }
      if(target==='usfocus'&&DDATA._usFocus){
        const u=DDATA._usFocus.regions?.US;
        info.state.usfocus={region:params.get('region')==='EU'?'EU':'US',
          cat:u?.categories&&Object.hasOwn(u.categories,params.get('group'))?params.get('group'):'tag'};
      }
      if(['rivals','five','usfocus','overview','brand','portfolio','opportunity','own','private'].includes(target))open('market',target);
      else if(['fx','orders','people'].includes(target))open('operations',target);
      else if(['air','season'].includes(target))open('marine',target);
      else if(target==='staff')open('reports','staff');
      else open(target);
      return true;
    }
    if(!route()&&!location.hash){
      if(['index','marketing','product'].includes(page)&&DDATA._rivals){
        if(page==='index')info.state.market.rivalUI={brand:'anker',other:'ugreen',page:1,metric:'qty',sort:'qty',query:'',filter:'',listPage:0,route:true};
        if(page==='product')info.state.market.sub='wall';
        open('market','rivals',false);
      }
    }
    window.addEventListener('hashchange',route);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();
