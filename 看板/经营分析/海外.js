/* 同一页面保留三套分母。每套使用工具自己返回的估量，从不将品牌检索除以榜单。 */
(function(global){
  'use strict';
  const {el,put,div,txt,btn,anchor,num,pct,med,summary,select,stat,table,bars,csv,badge,counts}=global.DNSWorkbenchUI;
  const {chart,prediction,privatePanel}=global.DNSCharts;
  const n=x=>num(x,0);
  const share=x=>num(x,Number.isFinite(x)&&x<1?3:2,'%');
  function leaders(probe,required=true){
    if(!probe?.volume||!probe.top?.length)return txt('该口径缺少有效销量。');
    const list=probe.top.slice(0,5);
    if(probe.own&&!list.some(r=>r.name.toUpperCase()==='NOVOO'))list.push(probe.own);
    const top=list.map(r=>[r.name,r.share,r.name.toUpperCase()==='NOVOO']);
    const ranking=div('da-stack',bars(top,Math.max(1,...top.map(r=>r[1]||0)),share));
    ranking.append(table(['品牌','估计件数','份额','商品数'],list.map(r=>[r.name,n(r.volume),share(r.share),n(r.count)]),'同一商品池内的品牌结构'));
    if(probe.zeroMarker)ranking.append(txt('原报将 NOVOO 列为 0 件，零值含义待核。暂不显示品牌份额，不能据此判定实际零销量。','da-alert'));
    else if(!probe.own&&required)ranking.append(txt('这份样本没有单列 NOVOO。未入榜或未披露都不表示没有销量。'));
    return ranking;
  }
  function find(m,s,sub){return m.nodes.find(x=>x.site===s&&x.sub===sub)}
  function formatPeriod(m){return m.asOf.slice(0,10)}
  function mount(root,ctx,initial='rivals'){
    const market=ctx.payload.market,flag=ctx.state.market,area=div('da-stack'),controls=div('da-filters'),modeRow=div('da-tabs');
    const actions=div('da-row'),tabButtons=new Map();let mode=initial;
    if(!market?.nodes?.length){root.append(txt('无可核实的渠道数据。'));return}
    const modes=[['rivals','竞品销售'],['brand','榜单份额'],['overview','七站对照'],['portfolio','NOVOO 月报'],['own','NOVOO 单品'],['forecast','类目回测'],['private','自有销量回测']];
    let insight=null,privateSheet=null;
    if(global.DNSOpportunity&&ctx.payload.opportunity)modes.splice(1,0,['opportunity','价格与选型']);
    if(global.DNSFiveMarkets&&ctx.data._fiveMarkets)modes.splice(1,0,['five','五类市场']);
    if(global.DNSUSFocus&&ctx.data._usFocus)modes.splice(1,0,['usfocus','美站聚焦与业务布局']);
    const shortView=select('分析视角',modes.filter(([k])=>!['forecast','private'].includes(k)),mode,v=>pick(v),'da-mobile-view');
    shortView.classList.add('da-mobile-view');
    if(!modes.some(r=>r[0]===mode))mode='overview';
    const record=()=>find(market,flag.site,flag.sub);
    const getGroup=()=>market.sub[flag.sub]?.[0]||'hub';
    // 品牌历史允许存在于缺少类目榜单的站点。仅用于选择大类，绝不生成榜单节点或分母。
    const choices=s=>{
      const list=market.nodes.filter(x=>x.site===s);
      for(const g of ctx.payload.own?.groups||[]){
        if(g.site!==s||list.some(x=>x.group===g.group))continue;
        const sub=Object.keys(market.sub).find(k=>market.sub[k][0]===g.group);
        if(sub&&g.history.some(x=>x[1]>0))list.push({site:s,group:g.group,sub,label:market.groups[g.group]+' · 仅品牌历史',monthlyOnly:true});
      }
      return list;
    };
    const getProbe=()=>market.cross.find(r=>r.site===flag.site&&r.group===getGroup());
    const viewTitle=el('h2','da-title','海外销量与竞争格局');
    const head=div('da-split',viewTitle,actions);
    function pick(name,scroll=false){
      const wasArchived=flag.archiveSub&&mode==='rivals'&&name!=='rivals';
      if(wasArchived)flag.archiveSub='';
      if(mode==='rivals'&&name!=='rivals')fillControls();
      mode=name;root.dataset.view=mode;
      const forecasting=['forecast','private'].includes(mode);
      shortView.hidden=forecasting;
      if(!forecasting)shortView.querySelector('select').value=mode;
      head.hidden=mode==='rivals'||mode==='five'||mode==='usfocus';
      viewTitle.textContent=forecasting?'销量预测与回测':'海外销量与竞争格局';
      tabButtons.forEach((b,key)=>{
        b.hidden=['forecast','private'].includes(key)!==forecasting;
        b.setAttribute('aria-pressed',String(key===mode));
      });
      clusters.forEach(c=>{c.el.hidden=c.forecast!==forecasting});
      render();
      if(wasArchived)area.prepend(txt('11 月补充类目只有商品快照。当前已切换到 '+market.sites[flag.site]+' · '+market.sub[flag.sub][1]+'，请按上方范围核对。','da-alert'));
      if(scroll)root.scrollIntoView({block:'start'});
    }
    const clusterDefs=[
      {label:'竞品拆解',keys:['rivals','brand','overview'],forecast:false},
      {label:'市场布局',keys:['usfocus','five','opportunity'],forecast:false},
      {label:'自有追踪',keys:['portfolio','own'],forecast:false},
      {label:'预测回测',keys:['forecast','private'],forecast:true}
    ];
    const modeMap=new Map(modes),clusters=[],assigned=new Set();
    clusterDefs.forEach(def=>{
      const entries=def.keys.filter(k=>modeMap.has(k)).map(k=>[k,modeMap.get(k)]);
      if(!entries.length)return;
      const box=div(def.forecast?'da-tab-cluster da-tab-forecast':'da-tab-cluster');
      box.setAttribute('role','group');
      box.setAttribute('aria-label',def.label);
      const tag=el('span','da-cluster-label',def.label);
      tag.setAttribute('aria-hidden','true');
      box.append(tag);
      entries.forEach(([k,l])=>{
        const b=btn(l,()=>pick(k));
        b.dataset.marketView=k;
        tabButtons.set(k,b);
        assigned.add(k);
        box.append(b);
      });
      clusters.push({el:box,forecast:def.forecast});
      modeRow.append(box);
    });
    modes.forEach(([k,l])=>{
      if(assigned.has(k))return;
      const b=btn(l,()=>pick(k));
      b.dataset.marketView=k;
      tabButtons.set(k,b);
      modeRow.append(b);
    });
    modeRow.setAttribute('role','group');modeRow.setAttribute('aria-label','海外分析视角');
    function changeSite(s){
      const lastGroup=getGroup();
      flag.site=s;
      const options=choices(s);
      if(!options.some(x=>x.sub===flag.sub)){
        const v=options.find(k=>k.group===lastGroup)||options[0];
        flag.sub=v.sub;
      }
      fillControls('da-site');render();
    }
    function fillControls(focus){
      const list=choices(flag.site);
      if(!list.some(k=>k.sub===flag.sub))flag.sub=list[0].sub;
      const group=getGroup();
      const groupSelect=select('品类',Object.entries(market.groups).filter(([k])=>list.some(x=>x.group===k)),group,v=>{
        flag.sub=list.find(k=>k.group===v).sub;fillControls('da-group');render();
      },'da-group');
      const sub=select('细分类目',list.filter(x=>x.group===group).map(x=>[x.sub,x.label]),flag.sub,k=>{flag.sub=k;render()},'da-sub');
      controls.replaceChildren(select('站点',Object.entries(market.sites),flag.site,changeSite,'da-site'),groupSelect,sub);
      if(focus)controls.querySelector('#'+focus)?.focus({preventScroll:true});
    }
    function source(z){
      return div('da-row',badge('Amazon '+z.site+' · '+z.id),anchor('查看站内类目 ↗','https://'+market.domains[z.site]+'/b?node='+z.id),anchor('Sorftime ↗',market.provider));
    }
    function overview(z){
      const gName=market.groups[getGroup()],current=market.sites[z.site]+ ' · '+z.label;
      const all=Object.keys(market.sites).map(s=>find(market,s,z.sub));
      const active=all.filter(k=>k&&k.top?.volume).length;
      area.append(div('da-split',el('h3','da-sub',current+' · 榜单样本'),badge('采集 '+formatPeriod(market))));
      if(z.top){
        const r=z.top,own=r.own;
        area.append(div('da-stats',stat('月销量估计',n(r.volume)+' 件','类目榜单前 100'),stat('月销额估计',num(r.amount,0),market.currency[z.site]+' · 原币'),
          stat('可见前三品牌合计',share(r.cr3),r.top.slice(0,3).map(a=>a.name).join(' / ')),
          stat('NOVOO 样本份额',own?share(own.share):r.zeroMarker?'零值待核':'未单列',own?n(own.volume)+' 件 · '+own.count+' 个商品':r.zeroMarker?'原报 0 件，不能判定实际零销量':'不能推断为零销售','da-strong')));
      }
      area.append(txt('本次采集的近月估计与下面的完整自然月历史分开显示。站点之间币种、类目覆盖和榜单构成各有不同。'));
      const tr=all.map((k,i)=>{
        const site=Object.keys(market.sites)[i],o=k?.top;
        if(!k||!o)return [market.sites[site],'未取到同类目','—','—','—','—','—'];
        const chosen=btn(market.sites[site],()=>changeSite(site),'da-link');if(site===z.site)chosen.setAttribute('aria-current','true');
        return [chosen,n(o.volume),o.top[0]?.name||'—',share(o.top[0]?.share),share(o.cr3),o.own?n(o.own.volume):o.zeroMarker?'原报 0 · 待核':'未单列',o.own?share(o.own.share):'—'];
      });
      area.append(div('da-split',el('h3','da-sub','相同细分类目的站点对照'),el('span','da-small',active+' / 7 个站点有榜单口径')),
        table(['站点','估量（件）','可见首位品牌','首位份额','前三份额','NOVOO（件）','NOVOO 份额'],tr,'各站点相同细分类目，仅比较榜单结构'));
      if(z.history?.length){
        const v=z.history.at(-1),vv=z.history.at(-2);
        const valid=vv&&vv[1]>0&&Number.isFinite(v[1])&&global.DNSForecast.inc(vv[0],1)===v[0];
        const change=valid?(v[1]/vv[1]-1)*100:null;
        area.append(div('da-split',el('h3','da-sub','完整自然月走势'),btn('查看预测与回测',()=>ctx.open('forecast'))),
          txt(v[0]+' 历史趋势口径 '+n(v[1])+' 件'+(valid?'，环比 '+(change>=0?'+':'')+num(change,1,'%'):'')+'。未结束月不参与回测。'),
          chart(z.history,null,current));
      }
      area.append(source(z),summary('各数据口径能回答什么',div('da-stack',
        txt('榜单报告用于看前 100 商品中的品牌份额。类目趋势用于回看每月榜单的历史变化。月报合并样本与单日榜单快照不同，不用一个入口的品牌分子除以另一入口的品类总数。'),
        txt('扩展商品池为工具维护的周度快照，覆盖 Best Sellers 前 100 及月估量超过 10 件的商品，不表示站内所有在售链接。'),
        txt('分页搜索可以查看更广的品牌覆盖。按站点、ASIN 和父体去重，在有正销量证据的样本中计算占比，缺值不记为零。不同节点不直接相加。'),
        txt('本批已取 '+market.nodes.length+' 个站点类目、'+n(market.audit.counters.readPages)+' 页，跨节点去重后 '+n(market.audit.uniqueSiteAsin)+' 个站点与 ASIN 组合。'+gName+'的相邻节点可在品牌份额中查看。'))));
    }
    function brand(z){
      const t=z.top,s=z.sample,u=z.extended,p=getProbe(),group=market.groups[z.group],marketName=market.sites[z.site],details=div('da-stack');
      const key=div('da-stack');
      if(t){
        key.append(el('h3','da-sub','榜单前 100 · '+z.label),txt('份额分母为同一份类目报告中的 '+n(t.volume)+' 件。按销量重排品牌，突出 NOVOO。'),leaders(t));
        const separate=global.DNSRivals.current(ctx.data._rivals,z.site,z.sub);
        if(separate?.ranked?.length)key.append(global.DNSRivals.rankedBoard(separate,market));
        if(t.missingBrandUnits>0)key.append(txt('有 '+n(t.missingBrandUnits)+' 件未拆到可识别品牌，仍计入分母。','da-alert'));
      }
      if(u){
        details.append(el('h3','da-sub','扩展商品池 · '+z.label),
          txt('周度快照含 '+n(u.listings)+' 个商品、'+n(u.variants)+' 个变体，近月估量 '+n(u.volume)+' 件。'),
          leaders(u,false),txt('只返回头部品牌。近三个月上架的商品占池内销量 '+share(u.fresh3)+'，不能从前三以外的空白推断销量。'));
      }else details.append(el('h3','da-sub','扩展报告暂缺'),txt('该节点没有同口径的扩展报告。下面独立展示按页取得的商品样本。'));
      area.append(el('h3','da-sub',marketName+' · 头部品牌与自有品牌'),div('da-two',div('da-box da-stack',key),div('da-box da-stack',details)));
      function searchable(v,title,full=false){
        const card=div('da-stack',el('h3','da-sub',title),txt('有效父体 '+n(v.eligible)+' / '+n(v.parents)+'，正值覆盖 '+share(v.coverage)+'。缺量 '+n(v.missing)+'，冲突或同父多条待核 '+n(v.held)+'。'));
        if(v.publishShare)card.append(txt('有正值的样本合计 '+n(v.volume)+' 件。仅表示这个商品池内部的占比，不能称为全市场份额。'),leaders(v));
        else card.append(txt('覆盖不足。本看板要求至少 20 个有效父体且正值覆盖达到 80%，才展示这个样本的品牌份额。可改看同站榜单报告。','da-alert'));
        if(v.ownEvidence?.length)card.append(summary('查看 NOVOO 样本内商品与证据',table(['ASIN','商品名','月估量','星级'],v.ownEvidence.map(r=>[anchor(r.asin+' ↗','https://'+market.domains[z.site]+'/dp/'+r.asin),r.title,n(r.volume),num(r.ratings,1)]),'NOVOO 样本内可核对商品')));
        if(full)card.append(txt('只使用本次分页检索实际覆盖的 '+v.nodeCount+' 个节点。共去除 '+n(v.crossHits)+' 次同一 ASIN 跨节点命中，同父多条和冲突数据先隔离。'));
        return card;
      }
      area.append(summary('查看 '+z.label+' 的分页样本 · '+s.eligible+' 个有效父体',searchable(s,'当前细分类目 · 已核 '+z.pages.readPages+' / '+z.pages.totalPages+' 页'),true));
      if(p)area.append(summary('合并同站 '+group+' 相关节点并去重 · 与上方分母不同',searchable(p,marketName+' · '+group+' 去重样本',true),false));
      area.append(source(z));
    }
    function portfolio(){
      const h=ctx.payload.own;
      if(!h){area.append(txt('当前未装配独立的品牌历史快照。'));return}
      const groups=['hub','charger','bank','cable','audio','tag'],sites=Object.keys(market.sites);
      const years=h.groups[0].history.map(x=>x[0]).reverse();
      const field=div('da-stack');
      let chosen=years.includes(flag.month)?flag.month:years[0];const snap=(s,g)=>h.groups.find(r=>r.site===s&&r.group===g);
      const row=(s,g)=>snap(s,g)?.history.find(r=>r[0]===chosen);
      function display(){
        field.replaceChildren();
        const matrix=sites.map(site=>[market.sites[site],...groups.map(g=>{
          const v=row(site,g);
          if(h.holes.some(w=>w.site===site&&w.month===chosen))return '缺月';
          if(!v?.[1])return '—';
          const jump=btn(n(v[1])+' / '+v[2],()=>{
            const sel=choices(site).find(w=>w.group===g);
            if(!sel)return;flag.site=site;flag.sub=sel.sub;flag.month=chosen;flag.asin='';fillControls();pick('own',true);
          },'da-link');
          jump.title=market.sites[site]+market.groups[g]+'，样本 '+v[1]+' 件，共 '+v[2]+' 个有效父体。打开单品核对。';
          return jump;
        })]);
        field.append(table(['站点',...groups.map(g=>market.groups[g])],matrix,'各站品牌月度可核销量和有效父体数'),
          txt('每格为当月正值样本件数 / 有效父体数。点击进入相应站点和品类。横线表示无可核正值，不能作为零销量或未经营的证据。'));
        const pairStats=h.groups.map(r=>({r,v:r.matchedPairs.find(t=>t[0]===chosen)})).filter(x=>x.v?.[1]>0).sort((a,b)=>b.v[1]-a.v[1]);
        const previous=global.DNSForecast.inc(chosen,-1);
        field.append(el('h3','da-sub','同款复核 · '+previous+' 至 '+chosen));
        if(!pairStats.length)field.append(txt('缺少相邻两个月都能核实的同款样本。'));
        else{
          const pairRows=pairStats.map(({r,v})=>[market.sites[r.site],market.groups[r.group],n(v[1]),n(v[2]),n(v[3]),v[1]>=3?num((v[3]/v[2]-1)*100,1,'%'):'少于 3 款']);
          field.append(table(['站点','品类','同款数','前月件数','当月件数','同款变化'],pairRows,'同站同 ASIN 同父体的相邻月样本'),
            txt('只比较连续两个月都具有正销量、且 ASIN 和父体均未变化的商品。少于三款时不报变化率。该表会排除新品和缺数商品，不能当作全品牌增幅。'));
        }
        const a=h.audit,c=a.compared;
        const archive=h.archive,oldIndex=archive?.months.indexOf(chosen);
        if(archive && oldIndex>=0){
          const rows=archive.items.filter(x=>x.monthly[oldIndex]>0 && (chosen!=='2026-08'||x.site==='IT'));
          const title=(chosen==='2026-08'?'意大利缺月旁证':'查看单独保存的旧批趋势')+' · '+rows.length+' 个正值线索';
          if(rows.length)field.append(summary(title,div('da-stack',
            txt('原文件日期 '+archive.date+'。以下是独立的单品趋势快照，商品池、父体和估算时间与本批品牌查询不同。仅供核验，不合计、不补入上方表格。','da-alert'),
            table(['站点','旧批分类','商品 ASIN',chosen+'（件）'],rows.map(x=>[market.sites[x.site],market.groups[x.group],anchor(x.asin+' ↗','https://'+market.domains[x.site]+'/dp/'+x.asin),n(x.monthly[oldIndex])]),'旧批次独立旁证')),chosen==='2026-08'));
        }
        field.append(summary('查看发现范围、缺口和独立核验情况',div('da-stack',
          txt('主表采用 Sorftime 品牌月快照。'+h.first+' 至 '+h.last+' 共取得 '+a.receivedMonths+' / '+a.attemptedMonths+' 个站点月份、'+a.pages+' 页。'+h.holes.map(x=>market.sites[x.site]+' '+x.month+' 未取得月表。').join('')),
          txt('共有 '+n(a.rawRows)+' 条历史记录，纳入 '+n(a.includedRows)+' 条，另有 '+n(a.excludedRows)+' 条因缺量、类目待核、重复或冲突而排除。未采用旧批次销量。'),
          txt('另按 '+n(a.candidates)+' 个站点商品线索查询单品趋势。其中 '+n(a.verified.volume_series)+' 个返回非空销量序列。两个入口同月均有正值时，'+n(c['同值'])+' 条一致，'+n(c['两入口数值不同'])+' 条不同。查询额度受限，未完成全部交叉核验。'),
          txt('单品趋势仅用于提示差异，未覆盖主表或填补缺月。业务判断还需对照店铺实际订单、退款和变体关系。'))));
      }
      const output=btn('导出七站月度样本',()=>csv('NOVOO_分站点分品类_'+h.last,[['来源','品牌','站点','品类','月份','正值样本件数','有效父体','当月未纳入候选','同款数','同款上月量','同款本月量','备注'],...h.groups.flatMap(g=>g.history.map(r=>{
        const pair=g.matchedPairs.find(p=>p[0]===r[0]);
        return ['Sorftime 品牌月快照','NOVOO',g.site,market.groups[g.group],...r,pair?.[1],pair?.[2],pair?.[3],h.holes.some(x=>x.site===g.site&&x.month===r[0])?'缺月':'非全市场或店铺实绩'];
      }))]));
      area.append(div('da-split',el('h3','da-sub','NOVOO · 可核月销量'),div('da-row',select('完整月份',years,chosen,v=>{flag.month=chosen=v;display()}),output)),
        txt('品牌月快照按站点、月份、ASIN 和父体核对，分品类展示。这个样本不能与类目榜单相除，也不代表退货后的实际销售。','da-alert'),field);
      display();
    }
    function brandHistory(z){
      const h=ctx.payload.own,site=market.sites[z.site],g=getGroup();
      if(!h?.items){area.append(txt('当前版本暂无品牌逐月复查结果。跨节点的当期样本可在品牌份额中核对。'));return}
      const candidates=h.items.filter(x=>x.site===z.site&&x.group===g),result=h.groups.find(x=>x.site===z.site&&x.group===g);
      area.append(el('h3','da-sub',site+' · NOVOO '+market.groups[g]),txt('销量来自逐月品牌快照，单品趋势另行核验。未取得趋势的候选仍标出状态。榜单分母不用于这份明细。'));
      if(!result||!candidates.length){area.append(txt('现有品牌检索和历史候选中，暂未核到该品类的有效明细。不能据此判定没有销售。','da-alert'));return}
      const dates=result.history.map(r=>r[0]),pos=dates.includes(flag.month)?dates.indexOf(flag.month):dates.length-1;
      const last=result.history[pos],prior=result.history[pos-1]||[global.DNSForecast.inc(last[0],-1),null,null,null];
      const choose=select('核对月份',dates.slice().reverse(),last[0],v=>{flag.month=v;render();area.querySelector('#da-own-month')?.focus({preventScroll:true})},'da-own-month');
      area.append(choose);
      const sub=div('da-stats',stat('候选 ASIN',n(candidates.length),'不等于在售数'),stat(last[0]+' · 已核估量',Number.isFinite(last[1])?n(last[1])+' 件':'缺少证据',last[2]+' 个可核父体'),
        stat(prior[0]+' · 已核估量',Number.isFinite(prior[1])?n(prior[1])+' 件':'缺少证据',prior[2]===null?'早于样本范围':prior[2]+' 个可核父体'),stat('本期待核数量',n(last[3]),'缺数、冲突或候选未覆盖'));
      area.append(sub,txt('只统计有明确正值且可以唯一归属的父体。样本范围随月份变动，不把两期差额解释为实际增长。'));
      if(result.history.some(p=>p[1]>0))area.append(chart(result.history.map(x=>x.slice(0,2)),null,site+'品牌样本'));
      area.append(summary('逐月覆盖与销量',table(['月份','样本估量（件）','有效父体','未纳入候选'],result.history.slice().reverse().map(r=>[r[0],n(r[1]),n(r[2]),n(r[3])]),'品牌历史逐月覆盖')));
      const amount=r=>r.months?.find(v=>v[0]===last[0])?.[1]??null;
      const sorted=candidates.slice().sort((a,b)=>(amount(b)??-1)-(amount(a)??-1));
      const detailSlot=div('da-stack');detailSlot.tabIndex=-1;
      const detail=r=>{
        const back=btn('收起单品明细',()=>{detailSlot.replaceChildren();detailSlot.hidden=true;area.querySelector('[data-asin="'+r.asin+'"]')?.focus()});
        detailSlot.hidden=false;
        detailSlot.replaceChildren(div('da-split',el('h3','da-sub',r.asin+' · 逐月核对'),back),
          txt(r.title),txt('归类依据为'+r.basis+'。主表与单品趋势各自保留，仅使用符合规则的品牌快照计算上方汇总。'),
          anchor('查看 Amazon 商品页 ↗','https://'+market.domains[z.site]+'/dp/'+r.asin),
          r.months?.length?table(['月份','纳入品牌快照（件）','来源状态','独立趋势（件）','差异'],r.months.slice().reverse().map(([m,v,a,t])=>[m,n(v),a,n(t),v>0&&t>0?(v===t?'同值':'分别保留'):'无法对比']),'逐月单品快照与趋势对照'):txt('目前没有可用的月度正值证据。'));
        detailSlot.focus({preventScroll:true});detailSlot.scrollIntoView({block:'center'});
      };
      detailSlot.hidden=true;
      area.append(detailSlot,table(['ASIN','商品',last[0]+' 估量','最近有值月','有正值月数','趋势核对'],sorted.map(r=>{
        const go=btn(r.asin,()=>detail(r),'da-link');go.dataset.asin=r.asin;go.title='展开逐月记录和单品依据';
        return [go,r.title,n(amount(r)),r.latest||'—',r.positive,r.status+(r.different?' · '+r.different+' 月':'')];
      }),'本次发现的 NOVOO 候选及单品趋势核对'));
      const wanted=flag.asin&&sorted.find(r=>r.asin===flag.asin);flag.asin='';
      if(wanted)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(detailSlot.isConnected&&mode==='own')detail(wanted)}));
      if(h.holes?.some(x=>x.site===z.site))area.append(txt('月枚举缺口　'+h.holes.filter(x=>x.site===z.site).map(x=>x.month).join('、')+'。结果可能偏低。','da-alert'));
      area.append(txt('仅作样本观察。空白代表没有可核月快照，单品独立查询已达到服务用量上限。已取得的单品趋势仅用来核对，未反向填入月快照。'));
    }
    function render(){
      const z=record();
      if(insight){global.DNSOpportunity.unmount(insight);insight=null;}
      area.replaceChildren();controls.hidden=['private','portfolio','rivals','five','usfocus'].includes(mode);actions.replaceChildren();
      if(mode==='usfocus'){global.DNSUSFocus.mount(area,ctx,pick);return}
      if(mode==='five'){global.DNSFiveMarkets.mount(area,ctx,pick);return}
      if(mode==='rivals'){global.DNSRivals.mount(area,ctx,pick);return}
      if(mode==='private'){
        if(!privateSheet)privateSheet=privatePanel(ctx);
        area.append(privateSheet);return;
      }
      if(mode==='portfolio'){portfolio();return}
      const pieces=controls.querySelectorAll('label');if(pieces[2])pieces[2].hidden=mode==='own';
      if(mode==='own'){
        const site=flag.site,g=getGroup(),h=ctx.payload.own;
        const groupLabel=market.groups[g];
        if(!z)area.append(txt('此站点只有 NOVOO 品牌月快照，没有可配对的类目榜单。本页不计算市场份额。','da-alert'));
        actions.append(btn('询问当前范围',()=>ctx.ask('market',market.sites[site]+' NOVOO '+groupLabel+' '+(flag.month||h.last)+' 月销量是多少？')));
        const series=h.groups.find(row=>row.site===site&&row.group===g);
        if(series)actions.append(btn('导出分月品牌样本',()=>csv('NOVOO_'+site+'_'+groupLabel,[['来源','站点','大类','月份','样本估量件','有效父体','未纳入候选','备注'],...series.history.map(row=>['Sorftime 品牌历史',site,groupLabel,...row,h.holes.some(k=>k.site===site&&k.month===row[0])?'缺月':'正值样本，非净销售'])])));
        brandHistory({site});return;
      }
      if(!z&&choices(flag.site).some(x=>x.sub===flag.sub&&x.monthlyOnly)){
        area.append(txt(market.sites[flag.site]+' · '+market.groups[getGroup()]+' 没有可核实的类目榜单。品牌月快照另有记录，不能用它计算榜单份额、类目预测或价格带。','da-alert'),btn('核对 NOVOO 品牌月快照',()=>pick('own',true)));return;
      }
      if(!z){area.append(txt('该站点未配置此类目。'));return}
      actions.append(btn('询问当前范围',()=>ctx.ask('market',market.sites[z.site]+z.label+'的'+(mode==='forecast'?'下一完整月参考量和历史误差是多少？':mode==='opportunity'?'价格带和功能线索有哪些？':'头部品牌和 NOVOO 样本份额怎么样？'))));
      actions.append(btn('导出同类目榜单',()=>csv(z.label+'_'+market.asOf,[['来源','采集日','站点','细分类目','节点','估算量件','销额','原币','首位品牌','首位样本占比%','前三样本占比%','NOVOO件数','NOVOO样本占比%','未拆分件数','品牌备注'],...market.nodes.filter(v=>v.sub===z.sub&&v.top).map(v=>['Sorftime 类目榜单前100',market.asOf,v.site,v.label,v.id,v.top.volume,v.top.amount,market.currency[v.site],v.top.top[0]?.name,v.top.top[0]?.share,v.top.cr3,v.top.own?.volume,v.top.own?.share,v.top.missingBrandUnits,v.top.zeroMarker?'原报 0 件，零值待核，不认定实际零销售':v.top.own?'仅指同一榜单内的估量':'未单列，不能认定销量为零'])])));
      if(mode==='overview')overview(z);
      else if(mode==='brand')brand(z);
      else if(mode==='opportunity'){
        const node=ctx.payload.opportunity?.nodes.find(x=>x.site===z.site&&x.id===z.id&&x.sub===z.sub);
        if(!node){area.append(txt('该节点缺少可核对的产品线索，未用其他市场补数。'));return}
        insight=div('da-opp');area.append(insight);
        global.DNSOpportunity.mount(insight,{page:ctx.page,record:node,market:z,asOf:market.asOf});
        area.append(txt('日期核验　当前节点有 '+num(node.unknownDate)+' 个正销量样本缺少可信上架日，其中 '+num(node.excludedEpoch)+' 个为 1970 年占位日期。这些记录不参与上新比例。功能线索仅匹配文案，仍需实测。','da-small'));
        area.append(source(z));
      }
      else if(mode==='forecast'){
        const last=global.DNSForecast.inc(market.asOf.slice(0,7),-1);
        const comparison=div('da-stack');
        function refresh(h){
          flag.horizon=h;
          const link=n=>{flag.site=n.site;flag.sub=n.sub;fillControls();pick('forecast',true)};
          comparison.replaceChildren(global.DNSCharts.matrix(market,h,link));
        }
        refresh(flag.horizon||2);
        const localMonth=new Date(Date.now()+28800000).toISOString().slice(0,7);
        if(localMonth>market.asOf.slice(0,7))area.append(txt('当前打开的是 '+market.asOf+' 的历史快照。以下为当时可作出的推演，不能作为本月更新预测。','da-alert'));
        area.append(prediction(z.history,market.sites[z.site]+' · '+z.label+' · 类目榜单月销量',{cutoff:last,asOf:market.asOf.slice(0,7),h:flag.horizon||2,seriesId:z.site+'_'+z.id,save:ctx.saveForecast,onChange:refresh},true),
          txt('预测从最后一个完整月 '+last+' 起算，提前两个月即跨过采集时的未结束月。'),comparison,source(z));
      }
    }
    root.classList.add('da-stack');put(root,head,shortView,modeRow,controls,area);fillControls();pick(mode);
    return {select(k){fillControls();pick(k)}};
  }
  global.DNSMarketResearch=Object.freeze({mount,find});
})(window);

