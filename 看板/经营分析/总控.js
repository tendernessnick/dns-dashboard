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
    const canExplore=page==='product'||page==='design';
    const pane=div('da-view'),tabs=div('da-tools'),loaded=new Map(),toolButtons=new Map(),body=div('da-hosts');
    // 不同招聘范围的本机草稿各自保存于本页内存。非当前范围的表单整块从文档移除。
    const opsByScope=new Map();
    const sheetName=()=>info.state.platform==='boss'?'原平台工作区':info.state.jobScope==='affiliate'?'智联控股公司工作区':'智联同业工作区';
    const sheetKey=()=>info.state.platform==='boss'?'boss':info.state.jobScope==='affiliate'?'affiliate':'main';
    const oldId=key=>key==='review'?'dnsReviewMount':key==='product'?'dnsProductMount':'da-area-'+key;
    let current='',origin=null,assistant=null;
    const talk=btn('问看板',()=>ask('all',null),'da-ask');
    talk.title='打开内嵌问答与预测核查（Alt + Q）';
    talk.setAttribute('aria-keyshortcuts','Alt+Q');
    talk.setAttribute('aria-haspopup','dialog');talk.id='daTalk';
    const symbol=document.createElementNS('http://www.w3.org/2000/svg','svg');
    symbol.setAttribute('viewBox','0 0 24 24');symbol.setAttribute('width','20');symbol.setAttribute('height','20');symbol.setAttribute('aria-hidden','true');
    const icon=document.createElementNS(symbol.namespaceURI,'path');
    icon.setAttribute('d','M5 4.5h14a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-7l-5 3v-3H5A2.5 2.5 0 0 1 2.5 16V7A2.5 2.5 0 0 1 5 4.5Zm2.5 9v-2m4.5 2v-5m4.5 5v-3');
    icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','1.7');icon.setAttribute('fill','none');icon.setAttribute('stroke-linecap','round');icon.setAttribute('stroke-linejoin','round');symbol.append(icon);talk.prepend(symbol);
    const tray=div('da-launch',talk,tabs);
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','经营研究工具');
    const sectionTitles={market:'海外市场',forecast:'预测回测',ledger:'预测复盘',review:'经营核查',reports:'财报与人员',operations:'日常测算',marine:'海运预报',product:page==='design'?'设计取舍':'产品验证'};
    const priority=page==='hr'?['reports','operations','review','market','forecast','marine']:
      canExplore?['product','market','forecast','review','reports','operations','marine']:
      page==='marketing'?['market','forecast','operations','marine','review','reports']:['market','forecast','review','reports','operations','marine'];
    const close=btn('收起',()=>hide(true),'da-close');close.setAttribute('aria-label','收起当前研究工具');
    const heading=el('span','da-panel-name');const header=div('da-panel-top',heading,close);
    pane.id='da-view';pane.hidden=true;pane.tabIndex=-1;pane.setAttribute('role','region');
    put(pane,header,body);root.append(tray,pane);
    priority.splice(priority.indexOf('forecast')+1,0,'ledger');
    priority.forEach(k=>{
      const b=btn(sectionTitles[k],()=>{if(current===k)hide(false);else open(k)},'da-tool');
      b.dataset.daTool=k;b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','da-view');
      toolButtons.set(k,b);tabs.append(b);
    });
    function hide(returnFocus){
      pane.hidden=true;const was=current;current='';
      for(const b of toolButtons.values())b.setAttribute('aria-expanded','false');
      if(returnFocus)(toolButtons.get(was)||origin||talk).focus();
    }
    function ask(scope,query){
      if(!assistant)assistant=window.DNSDialogue.mount(info);
      assistant.open(scope,query);
    }
    document.addEventListener('keydown',e=>{
      if(e.key?.toLowerCase()==='q'&&e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!e.repeat&&!e.defaultPrevented&&
         !document.querySelector('dialog[open]')&&!e.target.closest?.('input,textarea,select,[contenteditable="true"]')){
        e.preventDefault();ask(info.state.platform==='zhaopin'?'hr':'all',null);
      }
    });
    function open(k,mode,scroll=true){
      if(k==='chat'){ask(mode||'all',null);return}
      if(k==='forecast')mode='forecast';
      if(!toolButtons.has(k)||toolButtons.get(k).hidden)return;
      current=k;origin=document.activeElement;pane.hidden=false;
      heading.textContent=sectionTitles[k]+(k==='operations'&&page==='hr'?' · '+sheetName()+' · 草稿独立':'');pane.setAttribute('aria-label',heading.textContent);
      toolButtons.forEach((button,key)=>button.setAttribute('aria-expanded',String(key===k)));
      const id=k==='forecast'?'market':k;
      loaded.forEach((v,key)=>v.host.hidden=key!==id);
      let obj=loaded.get(id);
      if(!obj){
        const host=div('da-content');host.id=oldId(id);body.append(host);obj={host,api:null};loaded.set(id,obj);
        try{
          if(id==='review')obj.api=window.DNSReview.mount(host,{page,data:DDATA});
          if(id==='market')obj.api=window.DNSMarketResearch.mount(host,info,mode||'overview');
          if(id==='marine'){obj.api=window.DNSMarine.mount(host,info);if(mode)obj.api.refresh(mode)}
          if(id==='ledger')obj.api=window.DNSLedger.mount(host,{seed:mode||null});
          if(id==='operations')obj.api=window.DNSOps.mount(host,{page,data:DDATA,initial:mode||(page==='hr'?'people':page==='index'?'fx':'orders')});
          if(id==='reports')obj.api=window.DNSReports.mount(host,{page,reports:payload.filings.reports,initial:mode||(page==='hr'?'staff':'finance')});
          if(id==='product')obj.api=window.DNSProduct.mount(host,{page,data:DDATA});
        }catch(e){
          host.replaceChildren(txt('本模块暂时无法显示。原有看板和其他工具可继续使用。','da-alert'));
          console.error('经营分析挂载失败',id,e);
        }
      }else if(id==='market'&&obj.api?.select)obj.api.select(mode||'overview');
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
        if(previous!==sheetKey()){
          if(sheet){sheet.host.remove();opsByScope.set(previous,sheet);loaded.delete('operations')}
          const saved=opsByScope.get(sheetKey());
          if(saved){opsByScope.delete(sheetKey());saved.host.hidden=true;body.append(saved.host);loaded.set('operations',saved)}
        }
        assistant?.reset();
        for(const [k,b] of toolButtons)b.hidden=name==='zhaopin'&&k!=='operations'&&k!=='reports';
        if(name==='zhaopin'&&q('#toTop'))q('#toTop').title='回到平台选择';
      },payload.jobAffiliates);
    }
    function attachMarket(){
      const m=payload.market,focus=m.nodes.find(r=>r.site==='US'&&r.sub==='dock'),nod=m.nodes.filter(r=>r.sub==='dock'&&r.top?.own);
      if(!focus||!focus.top)return;
      for(const [mid,title,view] of [['M043','海外品类销量','overview'],['M044','头部品牌与 NOVOO','brand']]){
        const host=q('[data-module-number="'+mid+'"]');
        if(!host)continue;
        host.classList.add('da-replaced');
        const line=div('da-scope da-inline');
        const link=btn('展开七站明细',()=>{info.state.market.site=view==='brand'?'DE':'US';info.state.market.sub='dock';open('market',view)},'da-button da-primary');
        put(line,div('da-split',el('h3','da-sub',title),link));
        if(view==='overview'){
          const sample=m.nodes.filter(r=>r.site==='US'&&['dock','bank','usb'].includes(r.sub)&&r.top);
          line.append(div('da-stats',...sample.map(r=>stat(r.label,num(r.top.volume)+' 件','美国 · 榜单前 100'))));
        }else{
          const picks=['DE','FR','IT'].map(s=>nod.find(r=>r.site===s)).filter(Boolean);
          line.append(div('da-stats',...picks.map(r=>stat(m.sites[r.site]+' · 扩展坞',num(r.top.own.share,2,'%'),'NOVOO · 榜单前 100'))));
        }
        line.append(txt('Sorftime 近月估计，采集于 '+m.asOf+'。逐站查看，榜单和按页检索样本分别计算。','da-note'));
        const meta=summary('查看旧版预留口径',txt('旧版美、欧、日合计词条未启用。当前明细按各国站点独立取数，避免跨币种相加。'));
        line.append(meta);host.prepend(line);
      }
    }
    attachMarket();
    const links=[['M113','查看品牌价格与样本','market','brand'],['M114','查看需求趋势与误差','forecast'],['M115','对照设计特征和证据','product'],['M118','切至智联企业样本','zl'],['M119','切至智联薪酬分析','zl']];
    for(const [mid,name,k,mode] of links){
      const c=q('[data-module-number="'+mid+'"]');if(!c)continue;
      const launch=btn(name,()=>{if(k==='zl'){q('#dns-hr-channel .da-hroptions button:nth-child(2)')?.click();q('#dns-hr-channel')?.scrollIntoView({block:'start'})}else open(k,mode)},'da-button');
      c.append(div('da-scope da-linkrow',launch));
    }
    const entry=location.hash.match(/^#work-(market|forecast|ledger|reports|operations|product|review|marine|chat|brand|portfolio|opportunity|own|private|staff|fx|orders|people)$/);
    if(entry){
      const target=entry[1],params=new URLSearchParams(location.search);
      const key=payload.market.nodes.find(v=>v.site===params.get('site')&&v.sub===params.get('category'));
      if(key){info.state.market.site=key.site;info.state.market.sub=key.sub}
      if(['brand','portfolio','opportunity','own','private'].includes(target))open('market',target);
      else if(['fx','orders','people'].includes(target))open('operations',target);
      else if(target==='staff')open('reports','staff');
      else open(target);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();

