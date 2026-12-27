/* Sorftime 逐品牌、逐商品视图。每次只读一个站点的一个类目，不拼接多口径销售额。 */
(function (global) {
  'use strict';
  const {el,put,div,txt,btn,select,anchor,summary,num,table,csv,pct} = global.DNSWorkbenchUI;
  const norm = s => String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const OWN = new Set(['novoo','wie']);
  const aliases = {安克:'anker',绿联:'ugreen',倍思:'baseus',贝尔金:'belkin',宏碁:'acer',宏基:'acer',声阔:'soundcore',
    苹果:'apple',戴尔:'dell',三星:'samsung',索尼:'sony',小米:'xiaomi',飞利浦:'philips',罗技:'logitech',漫步者:'edifier',
    联想:'lenovo',威迅:'vention',酷态科:'cuktech',爱沃可:'iwalk',亚马逊自营:'amazon basics',亚马逊倍思:'amazon basics'};
  const term = s => aliases[norm(s)] || norm(s);
  const label = (v, cls='') => el('span',cls,v);
  const int = x => num(x,0);
  const money = (v,z,exact=true) => v>0 ? (z.site==='US'?'$':'')+num(v/100,exact&&z.site!=='JP'?2:0) : '—';
  const unit = z => z.site==='US'?'美元':'币种待核';
  const source = z => z.archived ? '11 月清洗表' : '商品检索';
  const sourceLine = (z,r) => z.archived ? '清洗表第 '+r[8]+' 行' : '商品检索第 '+r[8]+' 页';
  const by = (metric='qty') => (a,b) => (metric==='money'?(b.amount||0)-(a.amount||0):b.units-a.units)
    || b.units-a.units || a.name.localeCompare(b.name,'zh-CN');
  const sortRows = metric => (a,b) => ((metric==='money'?b[5]-a[5]:metric==='price'?b[6]-a[6]:
    metric==='new'?b[7].localeCompare(a[7]):metric==='change'?(b[4]-b[9][0])-(a[4]-a[9][0]):b[4]-a[4])||b[4]-a[4]||a[0].localeCompare(b[0]));
  const cache = new WeakMap();
  function brands(z) {
    if (cache.has(z)) return cache.get(z);
    const result = new Map();
    for(const row of z.rows) {
      const k=norm(row[2]);
      if(!result.has(k)) result.set(k,{key:k,name:row[2],rows:[],units:0,amount:null,covered:0,matched:0,own:OWN.has(k)});
      const b=result.get(k);
      b.rows.push(row); b.units+=row[4];
      if(row[5]>0){b.amount=(b.amount||0)+row[5];b.covered++}
      if(row[9])b.matched++;
    }
    for(const b of result.values()){
      b.volumeTop=b.rows.slice().sort(sortRows('qty'))[0];
      b.amountTop=b.covered?b.rows.slice().sort(sortRows('money'))[0]:null;
    }
    cache.set(z,result); return result;
  }
  function features(r,z) {
    const raw=r[3], found=[];
    function add(re,fn) {
      const hit=raw.match(re);
      if(hit)found.push(fn?fn(hit):hit[0].replace(/\s+/g,'').toUpperCase());
    }
    if(z.group==='hub'){
      add(/\b(\d{1,2})\s*[- ]?in[- ]?\s*1\b/i,m=>m[1]+' 合 1');
      if(!found.length) add(/\b(\d{1,2})[ -]?ports?\b/i,m=>m[1]+' 口');
      add(/\b(?:4K|8K)(?:\s*[@x/]\s*\d{2,3}\s*Hz)?\b/i);
      if(/dual (?:monitor|display)/i.test(raw))found.push('双屏');
      else if(/dual hdmi/i.test(raw))found.push('双 HDMI');
    }
    if(z.group==='bank') add(/\b\d{1,3}(?:[,.]?\d{3})?\s*mAh\b/i);
    if(z.group==='audio'){
      if(/\b(?:ANC|active noise cancel(?:ing|ling|lation)?)\b/i.test(raw))found.push('主动降噪');
      if(/open[- ]ear/i.test(raw))found.push('开放式');
      if(/clip[- ]on|ear clip/i.test(raw))found.push('耳夹式');
      if(/bone conduction/i.test(raw))found.push('骨传导');
      add(/\bBluetooth\s*\d(?:\.\d)?\b/i,m=>m[0].replace(/bluetooth\s*/i,'蓝牙 '));
    }
    if(['cable','charger','bank','hub'].includes(z.group)){
      add(/\b\d{1,4}(?:\.\d+)?\s*W\b/i);
      if(z.group==='cable'){
        add(/\b(?:USB[- ]?[AC]|HDMI|CAT[ -]?[5-8]e?|Thunderbolt\s*[345])\b/i);
        add(/\b\d+(?:\.\d+)?\s*(?:ft|feet|meter|m)\b/i,m=>m[0].toLowerCase());
        add(/\b\d+\s*Gbps\b/i);
      }
      if(/\bGaN\b/i.test(raw)) found.push('GaN');
    }
    if(z.group==='tag'){
      if(/Find My/i.test(raw))found.push('Find My');
      if(/Android/i.test(raw))found.push('Android');
      if(/\bUWB\b/i.test(raw))found.push('UWB');
    }
    add(/\b(\d+)[- ]?(?:pack|pcs)\b/i,m=>m[1]+' 件装');
    return [...new Set(found)].slice(0,4);
  }
  function productName(r,z) {
    const all=features(r,z);
    const model=r[3].slice(0,66).match(/\b(?:Nano|Prime|MagGo|PowerCore|Nexode|Rev[oO]dok|FineTrack|AirPods(?:\s+Pro)?|[A-Z]{1,5}[-]?\d{2,5}[A-Z]{0,3})\b/);
    const modelName=model&&!/^(?:USB|HDMI|CAT|[WH]\d|PD|QC)/i.test(model[0])?model[0]:'';
    const form=z.group==='hub'?(/docking station|\bdock\b/i.test(r[3])?'扩展坞':/\bhub\b/i.test(r[3])?'集线器':''):'';
    const concise=[[modelName,form].filter(Boolean).join(' '),...all].filter(Boolean).join(' · ');
    if(all.length>=2)return concise;
    return r[3].replace(new RegExp('^'+r[2].replace(/[.*+?^$()|[\]\\]/g,'\\$&')+'[\\s,–-]*','i'),'').slice(0,65)||r[0];
  }
  function bestText(b,z) {
    const q=b.volumeTop, a=b.amountTop;
    const first='走量款 '+productName(q,z)+'，月销 '+int(q[4])+' 件';
    return first+(a?(a[0]===q[0]?'，已知销售额也最高，'+money(a[5],z)+'。':'。已知销售额最高的是 '+productName(a,z)+'，'+money(a[5],z)+'。'):'。该品牌没有可核销售额。');
  }
  function current(data,site,sub) {return data?.nodes.find(n=>n.site===site&&n.sub===sub)}
  function altNode(data,site,group) {
    const list=data.nodes.filter(n=>n.site===site&&!n.archived);
    return list.find(n=>n.group===group&&n.rows.length)||list.find(n=>n.group===group)||list.find(n=>n.rows.length)||list[0];
  }
  function change(v,p) {return v>0&&p>0?(v>p?'+':'')+num((v/p-1)*100,1,'%'):'—'}
  function stamp(z) {return (z.archived?'历史样本 · ':'')+z.date+' 采集'}
  function rankedBoard(z,market,initial='',open=false){
    const sample=market.nodes.find(n=>n.site===z.site&&n.id===z.id)?.top;
    if(!sample?.volume||!z.ranked?.length)return null;
    const box=div('da-stack rv-ranked'),field=el('input','da-input'),slice=div('rv-ranked-list'),status=txt('','rv-small');
    field.type='search';field.value=initial;field.maxLength=90;
    field.placeholder='在榜单中查品牌';field.setAttribute('aria-label','按名称筛选独立榜单');
    const list=()=>{
      const name=term(field.value);
      return name?z.ranked.filter(r=>norm(r[0]).includes(name)):z.ranked;
    };
    const download=btn('导出榜单品牌',()=>csv(z.site+'_'+z.label+'_榜单品牌_'+z.date,
      [['来源','采集日','站点','细类','节点','品牌','预估月销量件','榜内商品数','前百总件数','榜内销量占比%'],
       ...list().map(([name,v,count])=>['Sorftime category_report',z.date,z.site,z.label,z.id,name,v,count,sample.volume,Number((v/sample.volume*100).toFixed(5))])]));
    function render(){
      const rows=list();download.disabled=!rows.length;
      status.textContent='匹配 '+rows.length+' / '+z.ranked.length+' 个品牌，分母固定为同榜 '+int(sample.volume)+' 件。';
      slice.replaceChildren(rows.length?table(['品牌','月销件数','榜内占比','商品数'],rows.map(([n,v,k])=>[n,int(v),pct(v,sample.volume,2),int(k)]),'类目前百报告中有正销量的可识别品牌'):
        txt('前百榜单没有匹配的品牌正值，不能据此记为零。','da-note'));
    }
    field.addEventListener('input',render);render();
    put(box,txt('这份报告仅提供品牌在类目前百商品中的销量。没有逐款量价，不能用于补齐商品检索或推算品牌销售额。'),
      div('da-row',put(el('label','da-field da-grow'),label('榜单品牌'),field),download),status,slice);
    const result=summary('查看前百榜单中的 '+z.ranked.length+' 个可识别品牌',box,open);
    result.classList.add('rv-rank-report');
    return result;
  }
  function sameItems(z,b) {
    const sample=b.rows.filter(r=>r[9]), paired=sample.filter(r=>r[5]&&r[9][1]);
    const sum=(rs,get)=>rs.length?rs.reduce((s,r)=>s+get(r),0):null;
    const amount=sum(paired,r=>r[5]), oldAmount=sum(paired,r=>r[9][1]);
    const units=sum(sample,r=>r[4]),oldUnits=sum(sample,r=>r[9][0]);
    return {sample,paired,amount,oldAmount,units,oldUnits,
      lead:sample.slice().sort((a,b)=>Math.abs(b[4]-b[9][0])-Math.abs(a[4]-a[9][0]))[0]};
  }
  function motion(z,b,link){
    const s=sameItems(z,b);
    if(!z.previous||!s.sample.length)return null;
    const body=div('da-stack'), lead=s.lead, diff=lead[4]-lead[9][0];
    const line=div('rv-motion-link',label(b.name+' · '+int(s.sample.length)+' 款可比，变化最大的是'),
      btn(lead[0],()=>link(lead),'rv-text-link'),label((diff>0?'+':'')+int(diff)+' 件'));
    body.append(line,table(['采集日','同款月销量（件）','同款月销售额（美元）'],[
      [z.previous,int(s.oldUnits),money(s.oldAmount,z)],[z.date,int(s.units),money(s.amount,z)],
      ['两次变化',s.sample.length>=3?change(s.units,s.oldUnits):'样本少',s.paired.length>=3?change(s.amount,s.oldAmount):'样本少']
    ],b.name+' 同款两次观察'),txt('销量只统计两次都有正值的 '+s.sample.length+' 款，销售额仅取其中两次都有金额的 '+s.paired.length+' 款。两次采集相隔 '+Math.round((Date.parse(z.date)-Date.parse(z.previous))/86400000)+' 天，不是自然月环比。','rv-small'));
    return body;
  }
  function rowCsv(z,rows,market,title) {
    const headers=['来源','采集日期','站点','类目','节点','品牌','角色','ASIN','父 ASIN','商品原题','预估月销量（件）','已知预估月销售额','页面价','货币口径','金额状态','上架日期','来源定位','前次采集','前次同款估量','前次同款销售额','前次同款页面价','前次清洗表行号','历史底表','商品链接'];
    csv(title+'_'+z.site+'_'+z.label+'_'+z.date,[headers,...rows.map(r=>[
      'Sorftime · '+source(z),z.date,market.sites[z.site],z.label,z.id,r[2],OWN.has(norm(r[2]))?'自有参照':'竞品',
      r[0],r[1],r[3],r[4],r[5]?r[5]/100:null,r[6]?r[6]/100:null,z.site==='US'?'USD':'检索原值，币种待核，不换算',
      r[10]||'有数值',r[7],sourceLine(z,r),r[9]?z.previous:'',r[9]?.[0],r[9]?.[1]?r[9][1]/100:null,
      r[9]?.[2]?r[9][2]/100:null,r[9]?.[3],r[9]||z.archived?z.book:'','https://'+market.domains[z.site]+'/dp/'+r[0]])]);
  }
  function rivals(root,ctx,pick) {
    const db=ctx.data._rivals, state=ctx.state.market, market=ctx.payload.market;
    if(!db||db.asOf!==market.asOf){
      root.append(txt('本版未附同批商品明细，请核对资料版本。可查看独立的榜单报告。','da-alert'),btn('看榜单份额',()=>pick('brand')));return;
    }
    const st=state.rivalUI||(state.rivalUI={metric:'qty',sort:'qty',page:1,brand:'',other:'',filter:'',query:'',listPage:0});
    let z=current(db,state.site,state.archiveSub||state.sub);
    if(!z){root.append(txt('这个站点没有对应的商品检索。','da-alert'),btn('查看 NOVOO 月样本',()=>pick('own')));return}
    const shell=div('rv-shell'), filters=div('rv-filters'), body=div('rv-body'), live=el('div','da-hidden');
    live.setAttribute('aria-live','polite');
    shell.dataset.rivalView='';put(shell,filters,body,live);root.append(shell);
    function chooseNode(n, keep=false) {
      if(!n)return;
      z=n;state.site=z.site; state.archiveSub=z.archived?z.sub:'';
      state.sub=z.archived?altNode(db,z.site,z.group).sub:z.sub;
      Object.assign(st,{other:'',brand:keep?st.brand:'',requested:keep?st.brand:'',filter:'',query:'',page:1,listPage:0,sort:st.metric,linkAsin:''});
      draw();
    }
    function returnFocus(selector) {
      const e=shell.querySelector(selector);if(e)e.focus({preventScroll:true});
    }
    function draw(){
      const list=db.nodes.filter(n=>n.site===z.site);
      const categories=Object.entries(market.groups).filter(([g])=>list.some(n=>n.group===g));
      const options=list.filter(n=>n.group===z.group).map(n=>[n.sub,n.label+(n.archived?'（11 月）':'')]);
      const site=select('站点',Object.entries(market.sites),z.site,v=>{
        const same=current(db,v,z.sub);
        chooseNode(same||altNode(db,v,z.group),!!same);returnFocus('#rv-site');
        if(!same)filters.append(txt('新站点没有原细类，已切到'+z.label+'。','rv-caution'));
      },'rv-site');
      const group=select('品类',categories,z.group,v=>{
        chooseNode(altNode(db,z.site,v));returnFocus('#rv-group');
      },'rv-group');
      const sub=select('细类',options,z.sub,v=>{chooseNode(current(db,z.site,v));returnFocus('#rv-sub')},'rv-sub');
      const find=el('input','da-input');find.type='search';find.id='rv-find';find.value=st.query;
      find.placeholder='品牌、ASIN 或标题词';find.autocomplete='off';find.maxLength=100;
      const field=put(el('label','da-field rv-find'),label('找品牌或商品'),find);
      find.addEventListener('input',()=>{st.query=find.value;st.listPage=0;st.page=1;st.filter='';paint(true)});
      find.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();body.querySelector('.rv-brand')?.click()}});
      const exportButton=btn('导出本类商品',()=>rowCsv(z,z.rows,market,'类目商品'),'da-button rv-download');
      exportButton.disabled=!z.rows.length;
      filters.replaceChildren(site,group,sub,field,exportButton);
      shell.dataset.node=z.site+'/'+z.sub;
      if(st.node!==shell.dataset.node){
        st.node=shell.dataset.node;
        if(!st.linkAsin&&!st.route){st.page=1;st.query='';find.value='';st.filter='';st.other='';st.listPage=0}
      }
      if(st.linkAsin){
        const r=z.rows.find(a=>a[0]===st.linkAsin);
        if(r){st.brand=norm(r[2]);st.query=r[0];find.value=st.query;st.page=1;st.filter='';st.other=''}
        else{st.query=st.linkAsin;find.value=st.query}
      }
      paint();st.route=false;st.linkAsin='';
    }
    function paint(searching=false) {
      body.replaceChildren();
      const index=brands(z), raw=[...index.values()], all=raw.filter(b=>!b.own).sort(by(st.metric));
      const own=raw.filter(b=>b.own), wanted=term(st.query);
      const exactBrand=index.has(wanted);
      const matches=(r)=>!wanted||(exactBrand?norm(r[2])===wanted:
        norm(r[2]).includes(wanted)||norm(r[0]).includes(wanted)||norm(r[1]).includes(wanted)||norm(r[3]).includes(wanted));
      const filtered=all.filter(b=>!wanted||b.rows.some(matches));
      const focalOwn=own.filter(b=>!wanted||b.rows.some(matches));
      const visible=[...filtered,...focalOwn];
      const prev=st.brand;
      if(!visible.some(b=>b.key===st.brand))st.brand=visible[0]?.key||'';
      if(!index.has(st.other)||st.other===st.brand||searching||prev!==st.brand)st.other='';
      const selected=index.get(st.brand), right=index.get(st.other), a=z.audit;
      body.dataset.brand=st.brand;body.dataset.compare=st.other;
      const prefix=market.sites[z.site]+' · '+z.label;
      function profile(name, asin=''){
        const rows=[];
        for(const n of db.nodes){
          if(n.site!==z.site||n===z)continue;
          const b=asin?null:brands(n).get(name);
          const p=asin&&n.rows.find(r=>norm(r[0])===asin);
          if(!p&&!b)continue;
          const selectNode=btn(n.label,()=>{
            Object.assign(st,{brand:p?norm(p[2]):name,route:true,other:'',requested:'',filter:'',query:'',linkAsin:p?p[0]:'',page:1,listPage:0,sort:st.metric});
            z=n;state.site=z.site;state.archiveSub=z.archived?z.sub:'';
            state.sub=z.archived?altNode(db,z.site,z.group).sub:z.sub;
            draw();shell.scrollIntoView({block:'start'});returnFocus('#rv-find');
          },'da-link');
          rows.push([selectNode,n.date,p?'1':int(b.rows.length),int(p?p[4]:b.units),money(p?p[5]:b.amount,n),p?(p[5]?'1 / 1':'0 / 1'):b.covered+' / '+b.rows.length]);
        }
        if(!rows.length)return null;
        return div('da-stack',txt('同站点逐类查看。相邻类目可能包含同一父体，11 月补充类目使用独立底表，各行不能相加。'),
          table(['细类','采集日','款数','月销量','已知月销售额'+(z.site==='US'?'（美元）':'（原值）'),'金额覆盖'],rows,'本站同品牌其他细类'));
      }
      const meta=div('rv-meta',label(prefix,'rv-scope'),label(stamp(z)),label('Sorftime 预估月销量及销售额'),a.shown?label(unit(z)+' · '+int(a.withAmount)+' / '+int(a.shown)+' 款有金额'):null);
      body.append(meta);
      if(z.archived)body.append(txt('这个细类只收录了 '+z.date+' 的美国站清洗表，未并入 12 月快照。','rv-caution'));
      if(z.site!=='US'&&a.shown)body.append(txt('商品接口统一标注 USD，与站点口径存在疑点。价格和销售额显示原值，币种待核，不换算。'+(z.ext.length?'下方另有标明 '+market.currency[z.site]+' 的独立品牌报告。':''),'rv-caution'));
      if(!z.archived&&a.shown&&(a.eligible<20||a.eligible/a.parents<.8||!a.eligible)){
        body.append(txt('仅 '+int(a.eligible||0)+' / '+int(a.parents)+' 个父体有可用销量。样本覆盖不足，只能核对已收录商品，不能推断全类排名或份额。','rv-caution'));
        if(z.ranked?.length&&selected){
          const refs=z.ranked.filter(r=>!OWN.has(norm(r[0]))).slice(0,3);
          const jump=btn('核对独立榜单',()=>pick('brand',true),'da-link');
          body.append(div('rv-independent',label('前百榜单另报'),label(refs.map(r=>r[0]+' '+int(r[1])+' 件').join('，')),jump));
        }
      }
      const mismatch=st.requested&&st.requested!==st.brand;
      if(mismatch)body.append(txt('当前样本未找到 '+st.requested+'，以下展示可核对的其他品牌。','rv-caution'));
      st.requested='';
      if(!z.rows.length||!selected){
        const empty=div('rv-empty',el('strong','',!z.rows.length?'没有能归到品牌的正销量样本':'当前细类没有匹配的商品'),
          txt(!z.rows.length?'缺失不等于零销量。可以查看该站点的独立榜单，或选择其他站点。':'请检查品牌拼写，或切换站点、细类后再查。'));
        const elsewhere=wanted&&profile(wanted,/^[a-z0-9]{10}$/.test(wanted)?wanted:'');
        if(elsewhere)empty.append(el('strong','','在本站其他细类找到 “'+st.query+'”'),elsewhere);
        if(z.rows.length||wanted)empty.append(btn('清空搜索',()=>{st.query='';draw();returnFocus('#rv-find')}));
        const reportMatch=z.ranked?.some(r=>norm(r[0]).includes(wanted));
        if(!z.archived&&(!z.rows.length||reportMatch)){
          const panel=rankedBoard(z,market,st.query,true);
          if(panel)empty.append(panel);
        }
        body.append(empty);evidence(body,z,market);live.textContent='没有匹配的商品';return;
      }
      const grid=div('rv-grid'),rail=div('rv-rail'),detail=div('rv-detail');
      grid.append(rail,detail);body.append(grid);
      const sortgroup=div('rv-switch');
      sortgroup.setAttribute('role','group');sortgroup.setAttribute('aria-label','品牌排序依据');
      for(const [k,name] of [['qty','按销量'],['money','按已知销售额']]){
        const b=btn(name,()=>{st.metric=st.sort=k;st.page=1;st.listPage=0;st.filter='';paint();returnFocus('[data-rv-rank="'+k+'"]')},'rv-metric');
        b.dataset.rvRank=k;b.setAttribute('aria-pressed',String(k===st.metric));sortgroup.append(b);
      }
      const railtop=div('rv-rail-top',el('h3','','竞品品牌'),label(int(filtered.length)+' 个'));
      rail.append(railtop,sortgroup);
      const nPer=7, nPages=Math.max(1,Math.ceil(filtered.length/nPer));
      const pos=filtered.findIndex(b=>b===selected);
      if(!st.paging&&pos>=0)st.listPage=Math.floor(pos/nPer);
      st.paging=false;st.listPage=Math.max(0,Math.min(st.listPage,nPages-1));
      const max=Math.max(1, ...all.map(b=>st.metric==='money'?b.amount||0:b.units));
      const renderBrand=(b,i,ref=false)=>{
        const value=st.metric==='money'?b.amount:b.units;
        const active=b===selected;
        const line=btn('',()=>{
          if(st.brand===b.key&&st.other){st.other=''}
          if(b.key===st.other)st.other=st.brand;
          st.brand=b.key;st.page=1;st.filter='';paint();
          returnFocus('.rv-brand[aria-pressed="true"]');
          if(matchMedia('(max-width:740px)').matches)shell.querySelector('.rv-detail')?.scrollIntoView({block:'start'});
        },'rv-brand'+(ref?' rv-ref':''));
        line.dataset.rival=b.key;line.setAttribute('aria-pressed',String(active));
        const bar=el('i','rv-bar');bar.style.width=Math.min(100,(value||0)/max*100)+'%';
        const name=label(b.name,'rv-bname');name.title=b.name;
        const val=label(st.metric==='money'?money(value,z,false)+(b.covered<b.rows.length&&value?'*':''):int(value)+' 件','rv-bval');
        put(line,div('rv-bline',name,val),div('rv-track',bar));
        return line;
      };
      const short=filtered.slice(st.listPage*nPer,(st.listPage+1)*nPer);
      const listing=div('rv-list',...short.map((b,i)=>renderBrand(b,st.listPage*nPer+i)));
      rail.append(listing);
      if(nPages>1)rail.append(pager(st.listPage+1,nPages,v=>{st.listPage=v-1;st.paging=true;paint();returnFocus('.rv-list .rv-brand')},'品牌'));
      if(focalOwn.length){
        rail.append(label('自有品牌参照','rv-ref-label'),...focalOwn.map(b=>renderBrand(b,0,true)));
      }
      if(st.metric==='money')rail.append(txt('* 只合计有金额的商品。','rv-small'));
      const compare=select('同类对照',[['','选择另一品牌'],...[...own,...all].filter(b=>b!==selected).map(b=>[b.key,b.name+(b.own?'（自有）':'')])],st.other,k=>{
        st.other=k;st.page=1;st.filter='';paint();returnFocus('#rv-vs');
      },'rv-vs');
      const top=div('rv-title',el('h3','',selected.name+(right?' 与 '+right.name:'')),compare);
      detail.append(top);
      const headline=div('rv-totals'+(right?' rv-pair':''));
      for(const b of [selected,right].filter(Boolean)){
        const count=label(int(b.rows.length)+' 款','rv-count');
        const coverage=int(b.covered)+' / '+int(b.rows.length)+' 款有金额';
        const values=div('rv-measures',
          div('rv-measure',label('预估月销量'),el('strong','',int(b.units)+' 件')),
          div('rv-measure',label('已知月销售额'+(z.site==='US'?'（美元）':'（原值）')),el('strong','',money(b.amount,z))));
        const h=div('rv-total',div('rv-tname',right?el('strong','',b.name):null,count,label(coverage)),values);
        headline.append(h);
      }
      detail.append(headline);
      if(!right){
        const otherNodes=profile(selected.key);
        if(otherNodes){
          const jump=summary('同品牌其他细类 · '+selected.name,otherNodes);
          jump.classList.add('rv-profile');detail.append(jump);
        }
      }
      if(!right){
        const lead=div('rv-observation');
        const q=selected.volumeTop, a=selected.amountTop;
        const jump=(r,tag)=>{
          const link=btn(productName(r,z),()=>{st.query=r[0];st.page=1;st.filter='';st.linkAsin=r[0];draw();returnFocus('.rv-item summary')},'rv-text-link');
          link.title=r[0]+' · '+r[3];link.setAttribute('aria-label',tag+' '+r[0]+' '+productName(r,z));return link;
        };
        lead.append(label('走量款','rv-lead-key'),jump(q,'走量款'),label(int(q[4])+' 件 · '+pct(q[4],selected.units,1)));
        if(a&&a!==q)lead.append(label('销额最高','rv-lead-key'),jump(a,'已知销售额最高款'),label(money(a[5],z)));
        else if(a)lead.append(label('该款已知销售额也最高，'+money(a[5],z)+'。','rv-lead-same'));
        else lead.append(label('暂无可核销售额','rv-lead-same'));
        detail.append(lead);
      }else{
        const more=selected.units>=right.units?selected:right, less=more===selected?right:selected;
        const note=more.units===less.units?'两品牌样本销量相同。':more.name+' 比 '+less.name+' 多 '+int(more.units-less.units)+' 件。';
        const can=selected.covered===selected.rows.length&&right.covered===right.rows.length;
        const sentence=can?(selected.amount===right.amount?'两者销售额相同。':(selected.amount>right.amount?selected:right).name+' 销售额高出 '+money(Math.abs(selected.amount-right.amount),z)+'。'):'有商品缺少销售额，暂不比较品牌总额差距。';
        const focus=setBrand=>setBrand.name+' 的第一款占本品牌样本销量 '+pct(setBrand.volumeTop[4],setBrand.units,1);
        detail.append(txt(note+sentence+' '+focus(selected)+'，'+right.name+' 为 '+pct(right.volumeTop[4],right.units,1)+'。','rv-compare-note'));
      }
      const set=[selected,right].filter(Boolean);
      if(z.previous&&set.some(b=>b.matched)){
        const inside=div('da-stack');
        for(const b of set){
          const panel=motion(z,b,r=>{
            Object.assign(st,{other:'',brand:b.key,linkAsin:r[0],query:r[0],page:1,sort:'qty',filter:''});
            draw();returnFocus('.rv-item summary');
            shell.querySelector('.rv-item')?.scrollIntoView({block:'center'});
          });
          if(panel)inside.append(panel);
        }
        const toggle=summary('同款变化 · '+z.previous.slice(5).replace('-','/')+' 至 '+z.date.slice(5).replace('-','/')+'　'+set.map(b=>b.name+' '+b.matched+' 款').join(' / '),inside);
        toggle.classList.add('rv-motion');detail.append(toggle);
      }
      let products=set.flatMap(b=>b.rows).filter(r=>!wanted||matches(r)||!!right);
      const original=products.length;
      const options=[['qty','月销量从高到低'],['money','销售额从高到低'],['price','价格从高到低'],['new','上架日期从新到旧']];
      if(z.previous)options.push(['change','同款销量增量']);
      if(!options.some(([k])=>k===st.sort))st.sort=st.metric;
      const sort=select('商品排序',options,st.sort,k=>{st.sort=k;st.page=1;paint();returnFocus('#rv-sort')},'rv-sort');
      const filters=[['','全部商品'],['amount','仅有销售额'],['new','近 180 天上架']];
      if(z.previous)filters.push(['match','两次均有销量']);
      if(!filters.some(([k])=>k===st.filter))st.filter='';
      const filter=select('商品范围',filters,st.filter,k=>{st.filter=k;st.page=1;paint();returnFocus('#rv-filter')},'rv-filter');
      const limit=new Date(Date.parse(z.date)-180*86400000).toISOString().slice(0,10);
      products=products.filter(r=>(st.sort!=='change'||r[9])&&(!st.filter||st.filter==='amount'&&r[5]||st.filter==='new'&&r[7]&&r[7]>limit||st.filter==='match'&&r[9])).sort(sortRows(st.sort));
      const download=btn('导出明细',()=>rowCsv(z,products,market,set.map(b=>b.name).join('_')),'rv-export');
      download.disabled=!products.length;download.id='rv-export';
      detail.append(div('rv-actions',el('h4','','商品明细 · '+int(products.length)+' 款'),filter,sort,download));
      if(wanted||products.length!==original)detail.append(txt('上方为品牌在本类的全部可用商品，筛选仅限下方明细。','rv-small'));
      if(st.filter==='new'||st.sort==='new')detail.append(txt('上架日按第三方记录，缺失日期不计入新品，不能据此认定正式发布日期。','rv-small'));
      if(st.sort==='change'||st.filter==='match')detail.append(txt('仅比较 '+z.previous+' 与 '+z.date+' 同一站点、细类、品牌、ASIN 和父体的商品。间隔不等于一个自然月。','rv-small'));
      const pageSize=6;
      const maxPage=Math.max(1,Math.ceil(products.length/pageSize));st.page=Math.max(1,Math.min(st.page,maxPage));
      const list=div('rv-items');list.setAttribute('aria-label','商品月销量与销售额');list.setAttribute('role','list');
      if(products.length) {
        const col=div('rv-item-head',label('商品 / ASIN'),label('月销量（件）'),label('月销售额'),label('页面价'));
        detail.append(col);
        for(const r of products.slice((st.page-1)*pageSize,st.page*pageSize)){
          const other=right&&norm(r[2])===right.key;
          const item=el('details','rv-item'+(other?' rv-alt':''));item.dataset.rvAsin=r[0];item.setAttribute('role','listitem');
          const name=el('strong','rv-name',productName(r,z));name.title=r[3];
          const info=div('rv-desc',name,div('rv-code',right?label(r[2],'rv-tag'):null,label(r[0]),r[9]?label('有前次记录','rv-prev'):null));
          const value=(tag,v,css)=>div('rv-value '+css,label(tag,'rv-mobile-key'),el('strong','',v));
          const values=put(el('summary','rv-line'),info,value('月销量（件）',int(r[4]),'rv-vqty'),
            value('月销售额',r[5]?money(r[5],z):'待核','rv-vmoney'),value('页面价',money(r[6],z),'rv-vprice'));
          if(st.sort==='change'||st.filter==='match')values.querySelector('.rv-vqty').append(label(change(r[4],r[9][0]),'rv-delta'));
          const proof=div('rv-proof',txt(r[3]||'原始标题缺失','rv-original'),
            div('rv-sources',label(r[2]),label('父体 '+(r[1]||'未单列')),label('上架日 '+(r[7]||'待核')),
              label('节点 '+z.id+' · '+sourceLine(z,r)),anchor('查看 Amazon 商品 ↗','https://'+market.domains[z.site]+'/dp/'+r[0])));
          if(r[10])proof.append(txt('销售额未计入，原因是'+r[10]+'。没有用页面价格乘销量补值。','rv-caution'));
          if(r[9]){
            const p=r[9];
            proof.append(table(['观察日期','预估月销量','已知月销售额','页面价'],[
              [z.previous,int(p[0]),money(p[1],z),money(p[2],z)],[z.date,int(r[4]),money(r[5],z),money(r[6],z)],
              ['两次变化',change(r[4],p[0]),change(r[5],p[1]),change(r[6],p[2])]],'同款两次快照变化'),
              txt('旧记录来自《'+z.book+'》清洗表第 '+p[3]+' 行。同款快照变化不等于自然月环比，无法分离促销、套装和库存影响。','rv-small'));
          }else if(z.previous)proof.append(txt('前次清洗表中没有匹配的同父同款正销量样本。','rv-small'));
          if(z.archived)proof.append(txt('底表《'+z.book+'》 · 去除无关品类后数据。','rv-small'));
          put(item,values,proof);if(st.linkAsin===r[0]||wanted===norm(r[0]))item.open=true;
          list.append(item);
        }
      }else list.append(txt('没有符合条件的商品。可选择“全部商品”或按销量排序。','rv-caution'));
      detail.append(list);
      if(maxPage>1)detail.append(pager(st.page,maxPage,v=>{st.page=v;paint();returnFocus('.rv-item summary')},'商品'));
      detail.append(txt('点开商品查看原题、上架日与来源。规格取自标题，销售额只合计有值款，未扣除退货或渠道费用。','rv-small'));
      evidence(body,z,market);
      live.textContent=prefix+'，'+filtered.length+' 个竞品品牌，当前 '+selected.name+'，'+products.length+' 款商品。';
    }
    draw();
  }
  function pager(p,total,go,what){
    const prev=btn('上一页',()=>go(p-1),'rv-pg'),next=btn('下一页',()=>go(p+1),'rv-pg');
    prev.disabled=p===1;next.disabled=p===total;prev.setAttribute('aria-label',what+'上一页');next.setAttribute('aria-label',what+'下一页');
    return div('rv-pager',prev,label(p+' / '+total),next);
  }
  function evidence(root,z,m){
    const a=z.audit;
    if(z.ext.length){
      const c=m.currency[z.site];
      root.append(summary('独立核对 · 扩展商品池的头部品牌（'+c+'）',div('da-stack',
        txt('另一份 Sorftime 扩展报告明确标注了币种。其选品池和更新时间不同，不能与上方逐款结果相加或相除。'),
        table(['报告中的品牌','商品数','预估月销量（件）','预估月销售额（'+c+'）'],z.ext.map(r=>[r[0],int(r[3]),int(r[1]),r[2]?num(r[2]/100,2):'—']),'扩展商品池原报品牌'))));
    }
    root.append(summary('样本范围、排除原因与来源',div('da-stack',
      txt((z.archived?'取自《'+z.book+'》中“去除无关品类后数据”工作表。':'Sorftime 商品检索共 '+int(z.pages)+' 页。')+'共 '+int(a.raw)+' 行，去重后 '+int(a.parents)+' 个父体，'+int(a.held||0)+' 个重复或冲突组、'+int(a.missing||0)+' 个无正销量组及 '+int(a.unattributed||0)+' 个品牌不明确的商品未进入品牌表。'),
      txt('展示 '+int(a.shown)+' 款，'+int(a.withAmount)+' 款有可用金额。无正金额 '+int(a['缺额']||0)+' 款，负码 '+int(a['负码']||0)+' 款，金额异常或冲突 '+int((a['金额存疑']||0)+(a['版本冲突']||0))+' 款。不同类目可能出现同一商品，请勿相加。'),
      txt('按商品品牌分组，仅归并大小写和空格。子品牌与上市公司不合并，NOVOO 和 WIE 单独作为参照。商品检索、榜单前百、扩展池与店铺实绩口径各自独立。'),
      div('da-row',label('Amazon '+z.site+' · '+z.id),anchor('查看站内类目 ↗','https://'+m.domains[z.site]+'/b?node='+z.id),anchor('Sorftime ↗',m.provider)))));
  }
  global.DNSRivals=Object.freeze({mount:rivals,brands,current,productName,bestText,money,norm,term,by,unit,sortRows,sameItems,rankedBoard,rowCsv});
})(window);


/* 和交互表共用品牌分组与排除口径。只处理明确的单一站点/商品快照问题。 */
(function(global){
  'use strict';
  const R=global.DNSRivals,{num}=global.DNSWorkbenchUI;
  const extras=[[/HDMI\s*(?:视频)?线/i,'hdmi'],[/DisplayPort|DP\s*(?:视频)?线/i,'displayport'],[/DVI\s*(?:视频)?线/i,'dvi'],
    [/VGA\s*(?:视频)?线/i,'vga'],[/网线|以太网线/i,'ethernet'],[/电脑耳麦/,'pc_headset'],[/单耳蓝牙耳机/,'bt_single'],
    [/骑行蓝牙耳机/,'moto'],[/耳放|解码器/,'dac'],[/户外电源站/,'power_station']];
  function evaluate(q,ctx,prior,sites,matched,names,explicit) {
    const db=ctx.data._rivals;
    if(!db)return null;
    const isFollow=prior?.rivalBrands?.length&&q.length<38&&(
      /^(?:那|它们?|他们|这个品牌|这款|该款|这家|刚才的?|它的|同款|再看|换成|还有|的|月销量|销量|销售额|销额|呢|哪款|多少件|比较|最高|最低|多少|如何|是多少|卖得|最|好|多|[？?。，\s])+$/.test(q)
      ||(names.length&&/呢|那|换成|再看/.test(q)&&!matched.length)
    );
    const identifiers=Array.from(q.toUpperCase().matchAll(/\bB0[A-Z0-9]{8}\b/g),m=>m[0]);
    const direct=identifiers[0],archive=extras.find(([rx])=>rx.test(q))?.[1];
    const scope=ctx.state.market;
    if(/当月|自然月|历史|20\d{2}[年./-]|\d{1,2}月|去年|今年|上月|下月|上个月|下个月|预测|预期|回测|未来|同比|环比|趋势|份额|占比|排名|前百|前\s*100|榜单|Top\s*\d|全站|全球|扩展池|扩展商品|跨节点|价格带|标题词|功能线索|同站去重|自有|真实|净销|退款|退货|营收|财报|毛利|公司收入|成本|利润|折算|换算|人民币|订单/i.test(q))return null;
    const extraAliases=['威迅','酷态科','爱沃可'];
    const requested=[...new Set([...names,...extraAliases.filter(x=>q.includes(x)).map(R.term),...(/\bNOVOO\b/i.test(q)?['novoo']:[])])]
      .filter(x=>!/^b0[a-z0-9]{8}$|^vs$|^dvi$|^vga$|^displayport$|^sku$|^gmv$/i.test(x));
    if(!requested.length&&!isFollow&&!direct&&/当前品牌|这个品牌|这个牌子|这一品牌/.test(q)&&
       document.querySelector('#dns-workbench[data-tool="market"] [data-view="rivals"] .rv-detail')&&scope.rivalUI?.brand){
      requested.push(scope.rivalUI.brand);
    }
    if(!direct&&!isFollow&&!/销量|销售额|月销|销额|销售金额|哪款|卖得|卖出|卖了|热销|走量|卖多少|主力款|单品|同款变化|GMV/i.test(q))return null;
    if(!direct&&!requested.length&&!isFollow&&!/竞品|对手|哪个品牌|哪款(?:商品|产品)?(?:卖得|销量|销售额)|热销款/.test(q))return null;
    const stop=(why,how='请指定一个站点、细类和商品品牌。')=>({title:'竞品样本范围待确认',facts:[why,how],refs:[],stop:true,action:['market','rivals','打开竞品销售']});
    if(/未名品牌|未知品牌|未知牌子|某品牌|无名品牌|手表|自行车|冰箱|电视机|手机壳|游戏机|智能手环|无线鼠标|扫地机/.test(q))return stop('没有可确认的品牌或对应细类，不能套用上次结果。');
    if(!direct&&/\d[\d,.]*\s*(?:w\b|瓦|mah|毫安|合\s*1|in[- ]?1|gbps|件装|米长|个装)|只看白色|只看黑色|不含套装/i.test(q)){
      return stop('同一品牌包含多种规格，不能用整个品牌的销量代答。','请在竞品销售中搜索规格词或提供准确商品 ASIN。');
    }
    if(identifiers.length>1||sites.length!==1||/跨站|各站|欧洲|所有站/.test(q))return stop('逐款量价只核对一个站点，不把多站或不同 ASIN 的金额相加。');
    if(/全品类|所有品类|各品类|所有类目|整站|全部品类/.test(q))return stop('同款商品会在多个类目出现，不提供跨类合计。','在“同品牌其他细类”里可以逐个核对。');
    const choices=[...new Set(matched.map(m=>m[1]))];
    if(choices.includes('in_ear')&&choices.length>1&&!/入耳式|耳塞|真无线|TWS/i.test(q))choices.splice(choices.indexOf('in_ear'),1);
    if(choices.length>1&&!archive)return stop('问题包含多个细类。请选择其中一个以免重复计量。');
    let site=explicit[0]||(isFollow?prior.site:sites[0]);
    let sub=archive||choices[0]||(isFollow?prior.rivalSub:scope.archiveSub||scope.sub);
    let z=R.current(db,site,sub);
    if(direct){
      if(ctx.payload.own?.items.some(r=>r.asin===direct&&(!explicit.length||r.site===site)))return null;
      const hits=db.nodes.filter(n=>(!explicit.length||n.site===site)&&(!(archive||choices.length)||n.sub===sub)&&n.rows.some(r=>r[0]===direct));
      if(!hits.length)return stop('在指定范围内没有找到 '+direct+' 的可核销量。','可检查ASIN与站点，缺失不等于零销量。');
      if(hits.length>1&&!hits.includes(z))return stop('该 ASIN 在多个站点或类目有记录。','可选择 '+hits.slice(0,5).map(n=>ctx.payload.market.sites[n.site]+n.label).join('、')+'。');
      if(!hits.includes(z))z=hits[0];site=z.site;sub=z.sub;
    }
    if(!z)return stop('该站点没有对应的商品快照。');
    const pool=R.brands(z), label=ctx.payload.market.sites[z.site]+'站 · '+z.label;
    let row=direct&&z.rows.find(r=>r[0]===direct);
    if(!direct&&isFollow&&prior.asin&&!requested.length&&!/哪款|走量|最高|最低/.test(q))row=z.rows.find(r=>r[0]===prior.asin);
    let keys=row?[R.norm(row[2])]:requested.length?requested:isFollow?prior.rivalBrands:[];
    if(row&&requested.length&&!requested.includes(keys[0]))return stop('指定品牌与该 ASIN 的来源品牌不一致。','请核对 '+row[2]+' '+row[0]+'。');
    if(!keys.length){
      if(!/^(?:请|查|看|帮我|一下|美国|英国|德国|法国|意大利|西班牙|日本|站|的|笔记本|电脑|扩展坞|拓展坞|墙充|充电器|充电宝|数据线|耳机|竞品|竞争对手|对手|哪个品牌|哪款|走量|热销款?|商品|产品|卖得|最好|最多|最高|销量|销售额|和|与|如何|多少|是|谁|[?？ ，、。])+$/i.test(q))return null;
      const metric=/销售额|销额/.test(q)?'money':'qty';
      if(/哪款|热销款|走量款/.test(q)&&!/哪个品牌/.test(q)){
        row=z.rows.filter(r=>!pool.get(R.norm(r[2])).own&&(metric==='qty'||r[5])).sort(R.sortRows(metric))[0];
        if(!row)return stop('该细类没有可用的竞品单款记录。');
        keys=[R.norm(row[2])];
      }else keys=[...pool.values()].filter(b=>!b.own&&(metric==='qty'||b.amount)).sort(R.by(metric)).slice(0,2).map(b=>b.key);
    }
    if(keys.length>2)return stop('当前支持同类两个品牌并排核对。');
    const listed=keys.map(k=>pool.get(k));
    if(!row&&keys.length&&listed.some(b=>!b)&&z.ranked?.length){
      const independent=keys.map(k=>z.ranked.find(r=>R.norm(r[0])===k));
      if(independent.every(Boolean)){
        return {title:label+' · 仅有独立榜单对照',
          facts:['商品检索没有完整匹配，本次只列同站点、同一细类前百榜单的品牌销量。',...independent.map(r=>r[0]+' 上榜 '+r[2]+' 款，榜内预估月销 '+num(r[1])+' 件。'),
            '这份报告没有品牌销售额和对应的逐款量价，不能把类目总额分配给品牌。'],
          refs:['Sorftime · category_report · '+z.date+' · '+z.site+' 节点 '+z.id],
          context:{group:'market',site,sub},action:['market','brand','核对独立榜单']};
      }
    }
    if(!listed.length||listed.some(b=>!b))return stop(label+' 没有足够的 '+keys.filter(k=>!pool.has(k)).join('、')+' 品牌记录。','没有用整类销量替代。请核对品牌拼写，或换一个站点和细类。');
    if(listed.every(b=>b.own))return null;
    if(z.site!=='US'&&/欧元|英镑|美金|美元|日元|GBP|JPY|USD|EUR/i.test(q)||z.site==='US'&&/欧元|英镑|日元|GBP|EUR|JPY/i.test(q))return stop('本次商品检索不能确认所问币种的金额。','可查看原始商品记录或同站点单独标明币种的扩展报告。');
    const refs=['Sorftime · '+(z.archived?z.book:'product_search')+' · '+z.date+' · Amazon '+z.site+' 节点 '+z.id];
    const facts=[];
    if(row){
      facts.push(row[2]+' '+row[0]+' · '+R.productName(row,z)+'。预估月销 '+num(row[4])+' 件，'+(row[5]?'月销售额 '+R.money(row[5],z):'销售额待核')+(row[6]?'，页面价 '+R.money(row[6],z):'')+'。');
      if(row[9])facts.push('同款在 '+z.previous+' 的预估月销量为 '+num(row[9][0])+' 件'+(row[9][1]?'，销售额 '+R.money(row[9][1],z):'')+'。两次快照不等于自然月环比。');
      refs.push(row[0]+' · '+(z.archived?'清洗表第 '+row[8]+' 行':'第 '+row[8]+' 页'));
    }else{
      for(const b of listed){
        facts.push(b.name+' 的 '+b.rows.length+' 款商品预估月销 '+num(b.units)+' 件。'+(b.amount?'其中 '+b.covered+' 款有金额，已知月销售额 '+R.money(b.amount,z)+'。':'没有可核销售额。'));
        const top=b.volumeTop, amt=b.amountTop;
        facts.push('走量款 '+top[0]+'（'+R.productName(top,z)+'）为 '+num(top[4])+' 件。'+(amt?'已知销售额最高的'+(amt===top?'也是该款':'是 '+amt[0])+'，'+R.money(amt[5],z)+'。':''));
        if(/同款|两次|前次/.test(q)){
          const s=R.sameItems(z,b);
          if(s.sample.length){
            facts.push(z.previous+' 至 '+z.date+'，'+s.sample.length+' 个同款样本从 '+num(s.oldUnits)+' 件到 '+num(s.units)+' 件。'+(s.paired.length?s.paired.length+' 款两次都有金额，从 '+R.money(s.oldAmount,z)+' 到 '+R.money(s.amount,z)+'。':'没有同款金额对照。')+'这是两次快照，不能当作自然月环比。');
            refs.push(z.book+' · '+z.previous+' · 同节点、品牌、ASIN 和父体');
          }else facts.push('没有匹配的前次同款样本。');
        }
        refs.push(b.name+' · '+top[0]+(amt&&amt!==top?' / '+amt[0]:''));
      }
      if(listed.length===2)facts.push('两者样本销量相差 '+num(Math.abs(listed[0].units-listed[1].units))+' 件。'+(listed.some(b=>b.covered!==b.rows.length)?'部分商品缺额，不能从已知金额推断总额差距。':''));
    }
    if(z.site!=='US')facts.push('价格和销售额为商品接口原值，币种待核，不作换算。');
    if(z.audit.eligible<20||z.audit.eligible/z.audit.parents<.8)facts.push('当前细类正销量覆盖偏低，只供核查已收录的商品。');
    facts.push('仅为同站同类目的第三方估计，不能当作品牌全店实绩。');
    const fallback=ctx.payload.market.nodes.find(n=>n.site===site&&n.group===z.group);
    return {title:label+' · '+listed.map(b=>b.name).join(' 与 ')+' · 商品快照',facts,refs,
      action:['market','rivals','展开品牌和商品明细'],context:{group:'market',site,sub:z.archived?fallback.sub:sub,rivalSub:sub,rivalBrands:keys,asin:row?.[0]||''}};
  }
  global.DNSRivalQuery=evaluate;
})(window);
