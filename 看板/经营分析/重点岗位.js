/* BOSS 专属。复用探索器的交集和行号，不读取其他平台的记录。 */
(function(g){
  'use strict';
  const {q,el,div,put,btn,txt,table,counts,num,pct,select,summary,csv,anchor}=g.DNSWorkbenchUI;
  const F=g.DNSBossFacts;
  const label=(s,v)=>div('bp-pair',el('dt','',s),el('dd','',v));
  const heading=s=>el('h3','bp-heading',s);
  const note=s=>txt(s,'bp-note');
  const field=(s,input)=>put(el('label','hrt-field'),el('span','bp-label',s),input);
  const choice=(s,value,selected)=>{const n=el('option','',s);n.value=value;n.selected=selected;return n};
  const pretty=v=>v==null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:2});
  const stat=(s,v,t)=>div('bp-stat',el('span','',s),el('b','',v),el('small','',t));
  const formatK=v=>pretty(v)+' K';
  const status=(r,w)=>!w.previous?'首批基线':r.change?'本次新见组合':'上期已有同组合';
  function references(ctx,companies){
    // 复用已有互动易答复。回答日不等于产品发布日期，外部资料不进入岗位样本。
    const head=q('#hr3 .sec-head');if(!head||q('#bpReferences'))return;
    const feeds=typeof NEWS==='object'?NEWS:ctx.data._news||{};
    const saved=companies.flatMap(name=>{
      const key=(name==='安克创新'?'安克':name)+'互动';
      return (feeds[key]||[]).flatMap(item=>{
        const answer=item.title?.split(/／答[：:]/)[1]?.trim();
        const topic=answer?.match(/AI\s*NAS|私有云|氮化镓|服务器电源|数据中心电源|电源模块|机器人|机器狗|算力电源|充电储能|本地AI中枢|耳机|眼镜|储能|摄像头|充电器|快充|音频|充电宝|扩展坞|芯片/i);
        if(!topic||!/^https:\/\/irm\.cninfo\.com\.cn\/ircs\/question\//.test(item.url)||
            !/^\d{4}-\d{2}-\d{2}$/.test(item.answer_iso)||item.answer_iso>ctx.data._snapshot.as_of)return [];
        return [{name,answer,topic:topic[0],day:item.answer_iso,url:item.url}];
      });
    }).sort((a,b)=>b.day.localeCompare(a.day));
    const panel=div('bp-ref da-scope'),list=div('bp-stories');
    panel.id='bpReferences';panel.setAttribute('aria-label','独立业务与政策资料');
    function paint(name){
      const items=saved.filter(r=>!name||r.name===name),seen=new Set();
      list.replaceChildren();
      for(const r of items){
        if(seen.has(name?r.url:r.name))continue;
        seen.add(name?r.url:r.name);
        const title=r.name+' · '+r.topic+'　'+r.day+' 答复';
        list.append(summary(title,div('da-stack',txt(r.answer),anchor('核对互动易答复 ↗',r.url))));
      }
      if(!seen.size)list.append(txt('当前快照没有匹配的公司答复，不能据此判断该公司没有产品更新。'));
    }
    const selectCompany=select('公司答复',[['','各公司各一条'],...companies],'',paint,'bpReferenceCompany');
    panel.append(div('bp-section-head',heading('同行产品与技术答复'),selectCompany),
      txt('仅列已有互动易快照中的公司答复。日期为答复日，未作为产品发布日期或招聘依据。'),list,
      div('bp-ref-links',btn('查各站点竞品销售',()=>ctx.open('market','rivals'),'da-link'),
        btn('核对年报人员结构',()=>ctx.open('reports','staff'),'da-link'),
        anchor('深圳社保政策 ↗','https://hrss.sz.gov.cn/szsi/sbjxxgk/zcfggfxwj/zcfg/index.html'),
        anchor('深圳公积金政策 ↗','https://zjj.sz.gov.cn/ztfw/zfgjj/zcfg/')),
      txt('销售数据沿用现有渠道样本。社保和公积金链接打开官方目录，本站未采集缴费基数或推算用工成本。','da-small'));
    paint('');head.after(panel);
  }
  function historic(root,archive,ctx){
    if(!archive||archive.platform!=='boss'){root.append(note('没有可查阅的 BOSS 历史 JD 摘要。'));return}
    const {company,scope,location,batches}=archive;
    const days=batches.slice().reverse();
    let current=days[0],kind='all',selected=null,visible=[];
    const info=div('bp-hint'),results=div('bp-jobs'),reading=div('bp-read'),empty=div('bp-empty');
    reading.tabIndex=-1;reading.setAttribute('aria-label','历史 JD 摘要');
    const total=el('span','bp-count');total.setAttribute('role','status');
    const search=el('input','hrt-input');search.type='search';search.maxLength=64;search.autocomplete='off';
    search.placeholder='搜职责、技能或岗位名';search.id='bpJdSearch';
    const dateBox=select('历史采集日',days.map(x=>x.day),current.day,day=>{
      current=days.find(d=>d.day===day);
      if(kind==='appeared'&&current===days.at(-1))kind='all';
      selected=null;draw();
    },'bpJdDate');
    const mode=select('查阅范围',[['all','全部非实习 JD'],['pay','提到奖金或补贴'],['appeared','本次进入前两页']],kind,k=>{kind=k;selected=null;draw()},'bpJdMode');
    const clear=()=>{kind='all';search.value='';selected=null;draw()};
    const exportButton=btn('导出历史摘要',()=>{
      if(!visible.length||ctx.state.platform!=='boss')return;
      csv('BOSS直聘_绿联技术岗JD摘要_'+current.day,[['平台','采集日','公司','抽样范围','原表序号','岗位标题','工作地','挂牌薪资原文','经验','学历','职责摘编','要求摘编','JD明示待遇','平台发布日期','与上次前两页对照'],
        ...visible.map(r=>['BOSS直聘',current.day,company,scope,r.row,r.title,location,r.pay,r.experience,r.education,r.duties,r.needs,r.benefits.join('、')||'未披露','页面未显示',r.firstInWindow===null?'无前次':r.firstInWindow?'本次进入前两页，非确认新发布':'两次均可见'])]);
    },'hrt-btn');
    exportButton.id='bpJdExport';
    search.addEventListener('input',()=>{selected=null;draw()});
    put(root,div('bp-section-head',heading(company+' · 历史职位说明'),exportButton),
      note('历史样本独立查阅。只收录 BOSS 直聘'+scope+'，不参与本批挂牌、薪资或新增计算。'),
      div('bp-history-tools',dateBox,mode,field('检索 JD',search),btn('重置',clear,'hrt-btn')),info,
      div('bp-section-head',total,note('同名的不同挂牌保留原序号。')),empty,div('bp-reader',results,reading));
    function show(r,scroll){
      selected=r.row;
      ctx.bossReading={day:current.day,row:r,company,scope};
      ctx.topicRevision=(ctx.topicRevision||0)+1;
      for(const button of results.children)button.setAttribute('aria-pressed',String(Number(button.dataset.jdRow)===r.row));
      const payNote=r.benefits.length?r.benefits.join('，')+'。调薪机会和年终奖不计入固定月薪。':'该 JD 未明确列出奖金、补贴或固定与浮动薪酬的比例。';
      reading.replaceChildren(div('bp-section-head',el('h4','bp-jd-title',r.title),el('b','bp-value',r.pay)),
        note([location,r.experience,r.education].join(' · ')),
        put(el('dl','bp-defs'),label('主要职责',r.duties),label('任职要求',r.needs),label('薪酬结构与待遇',payNote),
          label('上架日期','页面未显示'+(r.firstInWindow==null?'':r.firstInWindow?'。本次进入前两页，可能与排序变化有关。':'。上次前两页也出现过这条挂牌。'))),
        note('BOSS 直聘 · '+current.day+' · '+scope+' · 岗位明细 #'+r.row+'。职责和要求由历史截图识别后摘编，薪资保留表内原文。'),
        btn('问这条 JD',()=>ctx.ask('hr','解读当前历史 JD 的职责、任职要求和薪酬结构'),'bp-inline'));
      if(scroll&&matchMedia('(max-width:740px)').matches){reading.focus({preventScroll:true});reading.scrollIntoView({block:'start'})}
    }
    function draw(){
      const isBase=current===days.at(-1),data=current.entries;
      q('select',mode).value=kind;q('[value="appeared"]',mode).disabled=isBase;
      const keyword=search.value.normalize('NFKC').trim().toLowerCase();
      visible=data.filter(r=>(kind==='all'||kind==='pay'&&r.benefits.length||kind==='appeared'&&r.firstInWindow)&&
        (!keyword||[r.title,r.duties,r.needs,...r.benefits].join(' ').normalize('NFKC').toLowerCase().includes(keyword)));
      const extra=current.observed-data.length;
      info.textContent=current.day+' 查看前两页 '+current.observed+' 条，'+(extra?'排除 '+extra+' 条实习，':'')+'保留 '+data.length+' 条。'+
        (isBase?'这是本组较早的样本。':'与 '+days.at(-1).day+' 相比，'+data.filter(r=>r.firstInWindow).length+' 条链接仅本次可见，无法据此确定发布时间。');
      total.textContent='匹配 '+visible.length+' / '+data.length+' 条';exportButton.disabled=!visible.length;
      results.replaceChildren();reading.replaceChildren();empty.replaceChildren();empty.hidden=!!visible.length;
      results.parentElement.hidden=!visible.length;
      if(!visible.length){ctx.bossReading=null;empty.append(note('未找到相符的历史 JD，请调整关键词或查阅范围。'),btn('显示本日全部摘要',clear,'hrt-btn'));return}
      for(const r of visible){
        const b=btn('',()=>show(r,true),'bp-job-pick');b.dataset.jdRow=r.row;
        b.append(el('span','bp-no','#'+r.row),el('span','',r.title),el('small','',r.firstInWindow?'本次进入':r.benefits.length?'含待遇':''));
        results.append(b);
      }
      results.scrollTop=0;
      show(visible.find(r=>r.row===selected)||visible[0],false);
    }
    draw();
    return ()=>{q('select',dateBox).value=days[0].day;current=days[0];search.value='';selected=null;kind='appeared';draw()};
  }
  function mount(ctx,root,hr,api){
    const w=ctx.payload.bossWatch,archive=ctx.payload.bossArchive;
    const rows=F.rows(hr,w),date=w.day,dict=hr.dicts;
    references(ctx,dict.company);
    const ids=hr.recordFields.indexOf('id');
    const list=div('bp-list'),filters=q('#hrtExpFilters',root),body=q('#hrtExpBody',root),pager=q('#hrtExpPager',root);
    const signal=div('bp-panel'),tracking=div('bp-tracking'),history=div('bp-history da-scope');
    const modes=div('bp-modes'),tabs=new Map(),statistics=q('#hrtExpSummary',root);
    const viewIds={overview:'hr-explorer',list:'hr-list',watch:'hr-watch',archive:'hr-jd'};
    const selectors=div('bp-primary'),extra=el('details','bp-extra'),more=el('summary','','更多条件');
    const filterGroups=div('bp-quick'),subGroups=div('bp-tags');
    const hint=note(''),listNote=note('点岗位标题可查看招聘主体、薪资原文和挂牌条件。');
    let view='overview',matched=[],currentKey='',currentView='',compareBy='company',compareMetric='mid';
    const openPanels=new Set();
    root.classList.add('bp-root');
    const set=(patch,reset=false)=>api.apply(patch,reset);
    const details=el('dialog','bp-modal');
    details.setAttribute('aria-labelledby','bpTitle');
    const dismiss=btn('关闭',()=>details.close(),'hrt-btn');
    const detailContent=div('bp-content');details.append(div('bp-section-head',el('b','','BOSS 直聘 · 挂牌详情'),dismiss),detailContent);
    details.addEventListener('click',e=>{if(e.target===details&&e.clientX!==0){const r=details.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)details.close()}});
    function inspect(r){
      if(!r||ctx.state.platform!=='boss')return;
      const place=[r.city,r.district,r.area].filter(x=>x&&!/未显示/.test(x)).join(' · ');
      const title=el('h3','bp-jd-title',r.title);title.id='bpTitle';
      const prices=r.mid===null?'时薪单列，不换算月薪。':
        '月薪中点 '+formatK(r.mid)+'。'+(r.months?'按 '+r.months+' 薪折算区间约 '+pretty(r.lo*r.months/10)+'–'+pretty(r.hi*r.months/10)+' 万元/年。':'未标薪数，不换算年薪。');
      const labels=r.labels.map(k=>F.options.get(k)).filter(o=>o.name.includes(' / ')).map(o=>o.name);
      detailContent.replaceChildren(title,note(r.company+' · '+place+' · #'+r.id),
        put(el('dl','bp-defs'),label('招聘主体',r.legal),label('职能来源',r.role+' · '+r.source+'（列表板块为“'+r.board+'”）'),
          label('经验与学历',r.exp+' · '+r.edu),label('薪资原文',r.pay+'　'+prices),
          label('薪酬结构','本批列表没有 JD 正文，底薪、绩效、奖金及补贴明细未知。'),
          label('重点方向',labels.join('、')||'未命中细分方向'),label('挂牌时间','采集于 '+date+'。'+(r.posted?'平台发布于 '+r.posted+'。':'平台发布日期未知。')+status(r,w)+'。'),
          label('记录核对',r.dup>1?'本批有 '+r.dup+' 条挂牌字段相同。缺少稳定的逐岗标识，保留原记录，不推断人数。':'按 BOSS 企业列表的非实习挂牌记录统计。')),
        note('列表未采集完整 JD。旧批次同名岗位的要求和待遇不补入这条记录。'));
      details.showModal();details.scrollTop=0;
    }
    root.addEventListener('click',e=>{const b=e.target.closest('[data-bp-id]');if(b)inspect(rows[Number(b.dataset.bpId)-1])});
    const exportNow=btn('导出筛选岗位',()=>{
      if(!matched.length||ctx.state.platform!=='boss'||view==='archive')return;
      const cols=['平台','采集日','原表序号','公司','实际招聘主体','职位标题','职能','分类来源','专业域','重点方向（可交叉）','工作城市','区县','商圈','经验','学历','薪资原文','月薪下限K','月薪中点K','月薪上限K','明确薪数','时薪下限元','时薪上限元','同字段条数','平台发布日期','对照日','对照状态','JD正文','薪酬结构'];
      csv('BOSS直聘_非实习挂牌_'+date,[cols,...matched.map(r=>['BOSS直聘',date,r.id,r.company,r.legal,r.title,r.role,r.source,r.tech,
        r.labels.map(k=>F.options.get(k).name).join('、'),r.city,r.district,r.area,r.exp,r.edu,r.pay,r.lo,r.mid,r.hi,r.months,r.hlo,r.hhi,
        r.dup,r.posted||'未取得',w.previous||'无可比批次',status(r,w),'本批未采集','未取得'])]);
    },'hrt-btn');exportNow.id='bpExport';
    const pick=el('select','hrt-select');pick.id='bpTrack';pick.setAttribute('aria-label','重点岗位');
    pick.append(choice('全部方向','all',true));
    for(const [key,name,,parts] of F.groups){
      const opt=el('optgroup');opt.label=name;opt.append(choice('全部'+name,key,false));
      for(const [k,t] of parts)opt.append(choice(t,k,false));pick.append(opt);
    }
    const wide=el('optgroup');wide.label='跨职能标题线索';
    for(const [id,value] of F.options)if(id.startsWith('title-'))wide.append(choice(value.name,id,false));
    pick.append(wide);
    pick.addEventListener('change',()=>set({track:pick.value}));
    const pay=el('select','hrt-select');pay.id='bpPay';
    const payOptions=[['all','全部计薪方式'],['monthly','月薪'],['hourly','时薪'],['unmarked','月薪未标薪数'],...Array.from(new Set(rows.map(r=>r.months).filter(Boolean))).sort((a,b)=>a-b).map(n=>[String(n),n+' 薪'])];
    for(const [v,t] of payOptions)pay.append(choice(t,v,v==='all'));
    pay.addEventListener('change',()=>set({payKind:pay.value}));
    const days=el('select','hrt-select');days.id='bpDay';
    const dated=Array.from(new Set(rows.map(r=>r.posted).filter(Boolean))).sort().reverse();
    days.append(choice(dated.length?'全部发布日期':'本批未取得发布日期','all',true));
    for(const day of dated)days.append(choice(day,day,false));
    if(dated.length)days.append(choice('已有发布日期','known',false),choice('日期未知','unknown',false));
    if(w.previous)days.append(choice('对比上期新见组合','new',false));
    days.disabled=!dated.length&&!w.previous;days.addEventListener('change',()=>set({day:days.value}));
    const fields=key=>q('#hrtF'+key,root).closest('.hrt-field');
    const search=fields('Q');q('label',search).textContent='搜索岗位或地点';q('input',search).placeholder='输入职名、商圈或关键词';q('input',search).maxLength=72;
    const reset=q('#hrtClearAll',root);reset.title='清除岗位方向、关键词和全部其他条件';
    selectors.append(fields('Co'),fields('Fn'),field('重点岗位',pick),fields('City'),search,reset);
    const grid=q('.hrt-select-grid',root);
    grid.append(field('计薪方式',pay),field('平台发布日期',days));
    extra.append(more,grid,q('.hrt-exp-chips-row',root));
    filters.replaceChildren(selectors,filterGroups,subGroups,hint,extra);
    const titleBar=div('bp-actionbar',modes,exportNow);
    modes.setAttribute('role','group');modes.setAttribute('aria-label','BOSS 岗位查阅方式');
    for(const [k,s] of [['overview','岗位与薪酬'],['list','岗位明细'],['watch','上新跟踪'],['archive','历史 JD']]){
      const b=btn(s,()=>switchView(k,true),'bp-tab');b.dataset.bpView=k;modes.append(b);tabs.set(k,b);
    }
    const tags=q('#hrtActiveTags',root);
    filters.classList.remove('is-collapsed');filters.classList.add('bp-filter');
    list.append(listNote,body,pager);
    root.replaceChildren(titleBar,filters,tags,statistics,signal,list,tracking,history,details);
    const appeared=historic(history,archive,ctx);
    const nav=q('.hrt-nav',root.parentElement);
    const deep=btn('五家全量对比 ↓',()=>{q('#hr-overview').scrollIntoView({block:'start'})},'bp-inline');
    const ask=btn('问当前筛选',()=>ctx.ask('hr','当前筛选的岗位有多少条，月薪四分位和薪数如何？'),'bp-inline');
    exportNow.before(deep,ask);
    nav.setAttribute('aria-label','下方为独立全样本分析');
    nav.prepend(el('strong','bp-navname','全量分析'));
    if(q('#bpReferences')){
      const link=el('a','hrt-nav-link','产品与政策参考');link.href='#bpReferences';nav.insertBefore(link,nav.lastElementChild);
    }
    const selectView=k=>{
      view=k;
      ctx.bossView=k;ask.hidden=k==='archive';
      for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(k===key));
      signal.hidden=k!=='overview';list.hidden=k!=='list';tracking.hidden=k!=='watch';
      history.hidden=k!=='archive';filters.hidden=statistics.hidden=exportNow.hidden=k==='archive';
      if(k==='archive')tags.hidden=true;
      if(k!=='list'&&details.open)details.close();
    };
    function switchView(k,route){
      if(ctx.state.platform!=='boss'||!tabs.has(k))return;
      selectView(k);set({});
      if(route&&g===g.top){
        try{g.history.replaceState(null,'',g.location.href.split('#')[0]+'#'+viewIds[k])}catch{}
      }
    }
    function matchKind(r,k){
      if(k==='all')return true;
      if(k==='hourly')return r.mid===null;
      if(k==='monthly')return r.mid!==null;
      if(k==='unmarked')return r.mid!==null&&r.months==null;
      return String(r.months)===k;
    }
    function matches(i,f){
      const r=rows[i];return F.pick(r,f.track)&&matchKind(r,f.payKind)&&
        (f.day==='all'||(f.day==='new'?!!r.change:f.day==='known'?!!r.posted:f.day==='unknown'?!r.posted:r.posted===f.day));
    }
    function clearAndList(patch){
      selectView('list');set(patch);root.scrollIntoView({block:'start'});
      tabs.get('list').focus({preventScroll:true});
    }
    function fold(id,title,...children){
      const box=el('details','bp-fold');box.id=id;box.open=openPanels.has(id);
      box.append(el('summary','',title),...children);
      box.addEventListener('toggle',()=>{if(box.isConnected)box.open?openPanels.add(id):openPanels.delete(id)});
      return box;
    }
    function payComparison(){
      const grouping=[['company','公司','company'],['role','职能','fn'],['city','工作城市','city'],['exp','经验','exp'],['edu','学历','edu']];
      const metric=[['lo','起薪'],['mid','区间中点'],['hi','顶薪']];
      const area=div('bp-compare da-scope'),target=div('bp-comp-table');
      const groupSelect=select('分组',grouping.map(([k,t])=>[k,t]),compareBy,k=>{compareBy=k;paint()},'bpCompareBy');
      const metricSelect=select('月薪口径',metric,compareMetric,k=>{compareMetric=k;paint()},'bpCompareMetric');
      let records=[];
      const save=btn('导出分组分位数',()=>{
        if(ctx.state.platform!=='boss'||view!=='overview'||!records.length)return;
        csv('BOSS直聘_月薪分位_'+date,[
          ['来源','采集日期','分组','组名','挂牌数','有效月薪数','时薪数','明确薪数','薪资口径','P25千元','中位数千元','P75千元','样本提示','筛选条件'],
          ...records.map(a=>['BOSS直聘',date,a.group,a.name,a.p.n,a.p.monthly,a.p.hourly,a.p.marked,a.metric,...(a.pay||[null,null,null]),a.note,ctx.bossSelection?.range||'全部'])]);
      },'hrt-btn');save.id='bpGroupExport';
      function paint(){
        const [field,group,filter]=grouping.find(r=>r[0]===compareBy),i=metric.findIndex(r=>r[0]===compareMetric);
        records=counts(matched,field).map(([name])=>{
          const p=F.profile(matched.filter(r=>r[field]===name));
          return {group,name,p,metric:metric[i][1],pay:p.pay[i],note:!p.monthly?'无月薪':p.monthly<10?'仅看个例':p.monthly<30?'小样本':'可对照'};
        });
        const content=records.map(a=>[btn(a.name,()=>clearAndList({[filter]:dict[field==='role'?'function':field].indexOf(a.name)}),'bp-inline'),
          num(a.p.n),num(a.p.monthly),...((a.pay||[null,null,null]).map(pretty)),a.note]);
        target.replaceChildren(table([group,'挂牌','月薪','P25','中位数','P75','提示'],content,'BOSS 直聘分组薪酬对照'));
      }
      const controls=div('bp-compare-tools',groupSelect,metricSelect,save);
      area.append(controls,target,note('单位为千元/月。每组至少需要 10 条有效月薪。点击组名可查看对应挂牌，导出包含全部组和当前筛选范围。'));
      paint();return fold('bpCompare','按公司、职能或工作地对比薪资分位数',area);
    }
    function drawProfile(p){
      signal.replaceChildren();
      if(!p.n){
        signal.append(div('bp-empty',heading('没有匹配的 BOSS 挂牌'),note('本批标题可能未写明具体方向。请放宽筛选条件，不能据此判断企业没有招聘。'),btn('清空筛选',()=>set({},true),'hrt-btn')));
        return;
      }
      const cross=div('bp-split'),left=div('bp-block'),right=div('bp-block');
      const byCo=counts(matched,'company'),byCity=counts(matched,'city');
      const pctOf=(n,d)=>pct(n,d,1);
      const top=byCo[0],city=byCity[0];
      const topPlaces=byCity.slice(0,3).map(([name,count])=>name.replace(/市$/,'')+' '+num(count)+' 条').join('、');
      const tr=div('bp-bars');const maxCo=top[1];
      for(const [name,n] of byCo){
        const band=F.profile(matched.filter(r=>r.company===name));
        const sel=btn('',()=>clearAndList({company:dict.company.indexOf(name)}),'bp-bar');
        const fill=el('i','');fill.style.width=(n*100/maxCo)+'%';
        sel.title='只看'+name+'的 '+num(n)+' 条挂牌';
        sel.append(el('b','',name),put(el('span','bp-track'),fill),el('span','',num(n)+' 条'),
          el('span','bp-mini',band.pay[1]?pretty(band.pay[1][1])+' K':band.monthly?'样本较少':'仅时薪'));
        tr.append(sel);
      }
      const scope=F.options.get(api.get().track);
      const summaryLine=(byCo.length>1?top[0]+'有 '+num(top[1])+' 条，占所选岗位的 '+pctOf(top[1],p.n)+'。':'')+
        (byCity.length>1?'工作地较集中在'+city[0]+'，占 '+pctOf(city[1],p.n)+'。':'工作地为'+city[0]+'。');
      const brief=div('bp-lede',el('strong','',scope?scope.name:'当前筛选'),el('span','',summaryLine),
        btn('查看 '+num(p.n)+' 条明细',()=>clearAndList({}),'bp-inline'));
      left.append(div('bp-section-head',heading('哪些公司在招'),el('span','bp-note','挂牌量 / 月薪中点中位数')),tr,
        note('工作地 · '+topPlaces+'。点击公司可查看具体岗位。'));
      const payText='月薪样本 '+num(p.monthly)+' 条'+(p.hourly?'，时薪 '+p.hourly+' 条另列':'');
      right.append(div('bp-section-head',heading('挂牌月薪分布'),el('span','bp-note','千元/月')));
      if(p.pay[1]){
        const matrix=el('table','bp-matrix');matrix.setAttribute('aria-label','挂牌月薪的下四分位、中位数和上四分位');
        const head=el('thead'),body=el('tbody'),tr=el('tr');
        for(const title of ['口径','P25','中位数','P75']){const th=el('th','',title);th.scope='col';tr.append(th)}
        head.append(tr);
        for(const [i,label] of ['起薪','区间中点','顶薪'].entries()){
          const row=el('tr'),th=el('th','',label);th.scope='row';row.append(th);
          for(const v of p.pay[i])row.append(el('td','',pretty(v)));
          body.append(row);
        }
        matrix.append(head,body);
        right.append(matrix,note(payText+'。P25 和 P75 是下、上四分位数。'+(p.monthly<30?'样本偏少。':'')));
      }else{
        right.append(note(!p.monthly?'仅有时薪，未计算月薪分位数。':payText+'，不足 10 条，仅列挂牌个例。'));
        const examples=div('bp-examples');
        for(const r of matched.filter(r=>!p.monthly||r.mid!==null).slice(0,3)){
          const b=btn('',()=>inspect(r),'bp-example');b.append(el('span','',r.title),el('b','',r.pay));examples.append(b);
        }
        right.append(examples);
      }
      cross.append(left,right);
      const dims=[['city','工作城市','city'],['role','一级职能','fn'],['exp','经验要求','exp'],['edu','学历要求','edu']];
      const places=div('bp-dimensions');
      for(const [f,name,filter] of dims){
        const column=div('bp-dimension',heading(name));
        const entries=counts(matched,f);
        const block=div('bp-picks');
        for(const [term,count] of entries){
          const item=btn('',()=>clearAndList({[filter]:dict[f==='role'?'function':f].indexOf(term)}),'bp-term');
          item.append(el('span','',term),el('b','',num(count)),el('small','',pctOf(count,p.n)));
          block.append(item);
        }
        column.append(block);places.append(column);
      }
      const ns=counts(matched.filter(r=>r.mid!==null),r=>r.months?r.months+' 薪':'未标薪数');
      const payStructure=div('bp-salary-line',el('b','','薪数'));
      for(const [name,n] of ns){
        payStructure.append(btn(name+' · '+num(n),()=>clearAndList({payKind:name==='未标薪数'?'unmarked':name.split(' ')[0]}),'bp-amount'));
      }
      if(p.hourly)payStructure.append(btn('时薪 · '+num(p.hourly),()=>clearAndList({payKind:'hourly'}),'bp-amount'));
      const check=div('bp-sample-list');
      const chosen=new Set();
      for(const r of matched){
        const key=r.company+'|'+r.title;
        if(chosen.has(key))continue;
        chosen.add(key);
        const line=btn('',()=>inspect(r),'bp-example');
        line.append(el('span','',r.company+' · '+r.title),el('b','',r.pay));check.append(line);
        if(chosen.size===3)break;
      }
      const more=fold('bpDistribution','按城市、职能、经验和学历查看分布',places,note('占比以当前筛选的挂牌条数为分母，含未显示条件的记录。岗位要求不能用于推断候选人年龄、来源行业或实际收入。'));
      const method=fold('bpMethods','薪酬及重复挂牌口径',note('分别将月薪起薪、逐条区间中点、顶薪从低到高排列，按 (n−1) × 分位比例线性插值。中点为每条上下限的平均值。样本不足 10 条时只展示个例，10–29 条请谨慎解读。薪数只按标注计算，奖金、提成和补贴没有明细时不推算。'),
        note('按企业页的非实习挂牌逐行统计，本次筛选中有 '+num(matched.filter(r=>r.dup>1).length)+' 条在全批中存在同字段记录。无法确认这些记录对应几个编制，未擅自合并。平台、招聘主体和原表序号可在明细中核对。'));
      signal.append(brief,cross,payStructure,payComparison(),more,method,div('bp-section-head bp-ex-head',heading('岗位举例'),note('按当前排序选取不同职名，点击查看条件')),check);
    }
    function drawWatch(p){
      const changed=matched.filter(r=>r.change),prior=w.previous;
      const title=prior?'与 '+prior+' 的同口径列表对照':'当前为首批完整基线，尚不能判断新增';
      const change=prior?'本次新见 '+p.changes+' 组，涉及 '+num(changed.length)+' 条挂牌。按实际招聘主体、岗位原题和工作城市核对。标题改写、迁址或再次上架也会形成新组合。':'尚无同口径的上期五家公司完整列表。11 月的绿联技术岗只覆盖前两页，不能作为全量对照。';
      const subtitle=p.dated?'当前有 '+num(p.dated)+' 条确认平台发布日期，可按日期筛选。':'本批没有可核实的平台发布日期，无法按上新日统计。';
      tracking.replaceChildren(heading(title),note(change),note('本批采集于 '+date+'。'+subtitle));
      const quick=div('bp-watch-actions');
      if(prior&&changed.length)quick.append(btn('只看本次新见组合',()=>clearAndList({day:'new'}),'hrt-btn'));
      if(appeared)quick.append(btn('核对绿联前两页的历史变化',()=>{switchView('archive',true);appeared()},'bp-inline'));
      tracking.append(quick);
      if(!p.n){tracking.append(note('当前条件未命中挂牌，可先清空筛选。'));return}
      const wrap=div('bp-watchtable da-scope');
      const firms=counts(matched,'company').map(([name])=>name);
      const metric=[['n','本批挂牌'],...(prior?[['changes','新见组合']]:[]),...(p.dated?[['dated','已列发布日期']]:[])];
      function paint(key){
        const matrix=counts(matched,'role').map(([role])=>{
          const group=matched.filter(r=>r.role===role);
          return [role,...firms.map(co=>{
            const cell=F.profile(group.filter(r=>r.company===co));
            if(!cell[key])return '—';
            const props={company:dict.company.indexOf(co),fn:dict.function.indexOf(role)};
            if(key==='changes')props.day='new';
            if(key==='dated'&&api.get().day==='all')props.day='known';
            const b=btn(num(cell[key]),()=>clearAndList(props),'bp-inline');
            b.setAttribute('aria-label',co+' '+role+' '+num(cell[key])+'，查看明细');return b;
          }),num(F.profile(group)[key])];
        });
        matrix.push(['合计',...firms.map(name=>num(F.profile(matched.filter(r=>r.company===name))[key])),num(p[key])]);
        wrap.replaceChildren(table(['职能',...firms,'合计'],matrix,'BOSS 直聘公司与职能对照'));
      }
      const before=div('bp-section-head',heading(prior?'公司与职能对照':'基线 · 各公司的在招职能'),
        metric.length>1?select('对照项目',metric,'n',paint,'bpWatchMetric'):note('上新待对照 · 点击数字查看当期岗位'));
      paint('n');
      tracking.append(before,wrap,note('横杠表示当前条件下没有匹配记录。'+(prior?'同一组合可能有多条挂牌。合计按实际招聘主体、岗位原题和工作城市去重。':'当前表格只统计当期挂牌，不代表新增。')));
    }
    function draw(raw,flt){
      matched=raw.map(r=>rows[r[ids]-1]);
      const p=F.profile(matched);
      tags.hidden=view==='archive'||!tags.children.length;
      tabs.get('list').textContent='岗位明细'+(view==='archive'?'':' '+num(p.n));
      tabs.get('watch').textContent='上新跟踪'+(view==='archive'?'':w.previous?' · '+num(p.changes)+' 组':' · 待对照');
      pick.value=flt.track;pay.value=flt.payKind;days.value=flt.day;
      exportNow.disabled=ask.disabled=!p.n;
      const advanced=['tech','line','exp','edu','payKind','day'].filter(k=>flt[k]!=='all').length+
        ['campus','hasMonths','lineClear','excludeUnknownLine','crossOnly'].filter(k=>flt[k]).length;
      more.textContent='更多条件'+(advanced?' · 已选 '+advanced+' 项':'')+'　专业、业务线、经验、学历、薪数及日期';
      if(advanced)extra.open=true;
      if(view==='archive'){ctx.bossSelection=null;if(currentView!==view)ctx.topicRevision=(ctx.topicRevision||0)+1;currentView=view;return}
      const group=F.groups.find(([k,,,parts])=>k===flt.track||parts.some(([v])=>v===flt.track));
      const active=F.options.get(flt.track);
      // 方向选项的计数保留其余筛选条件。切换方向不会丢失企业和工作地。
      const base=flt.track==='all'?raw:api.withoutTrack();
      const count=k=>base.reduce((total,r)=>total+Number(F.pick(rows[r[ids]-1],k)),0);
      const priorFocus=document.activeElement?.dataset?.bpTrack;
      const chip=(k,t,n,selected)=>{
        const b=btn('',()=>set({track:k}),'bp-chip');b.dataset.bpTrack=k;b.setAttribute('aria-pressed',String(selected));
        b.append(el('span','',t),el('small','',num(n)));return b;
      };
      filterGroups.replaceChildren(chip('all','全部',base.length,flt.track==='all'));
      for(const [key,name] of F.groups)filterGroups.append(chip(key,name,count(key),group?.[0]===key));
      subGroups.replaceChildren();subGroups.hidden=!group;
      if(group)for(const [k,s] of group[3])subGroups.append(chip(k,s,count(k),flt.track===k));
      if(priorFocus)q('[data-bp-track="'+priorFocus+'"]',root)?.focus({preventScroll:true});
      hint.textContent=(active?active.tip+' ':'')+'同一岗位可命中多个方向，各方向数量不可相加。'+(group?'方向显示 0 仅表示当前条件未命中。':'');
      if(group?.[0]==='product'&&flt.track!=='product'){
        const option='title-'+flt.track;
        hint.append(' ',btn('放宽到各职能的相关标题',()=>set({fn:'all',track:option}),'bp-inline'));
      }else if(flt.track.startsWith('title-')){
        hint.append(' ',btn('返回产品管理口径',()=>set({fn:'all',track:flt.track.slice(6)}),'bp-inline'));
      }
      statistics.replaceChildren(stat('非实习挂牌',num(p.n)+' 条','所选企业 '+new Set(matched.map(r=>r.company)).size+' 家'),
        stat('可比月薪',num(p.monthly)+' 条',num(p.hourly)+' 条时薪另列'),
        stat('月薪中点中位数',p.pay[1]?formatK(p.pay[1][1]):'—',p.pay[1]?'中间一半 '+pretty(p.pay[1][0])+'–'+pretty(p.pay[1][2])+' K':p.monthly?'不足 10 条，查看个例':'无月薪样本'),
        stat('明确薪数',num(p.marked)+' 条',num(p.unknown)+' 条月薪未标薪数'));
      const names=[['company','company'],['fn','function'],['city','city'],['tech','tech'],['line','line'],['exp','exp'],['edu','edu'],['role','role']]
        .filter(([k])=>flt[k]!=='all').map(([k,d])=>dict[d][flt[k]]);
      if(active)names.push(active.name);
      if(flt.payKind!=='all')names.push(pay.selectedOptions[0].textContent);
      if(flt.day!=='all')names.push(days.selectedOptions[0].textContent);
      if(flt.q.trim())names.push('已按关键词筛选');
      for(const b of root.querySelectorAll('[data-chip][aria-pressed="true"]'))names.push(b.textContent.replace(/\s+[\d,]+$/,''));
      if(flt.scopeMode!=='all')names.push({main:'技术主表',official:'平台技术板块',cross:'跨板块技术线索'}[flt.scopeMode]);
      const key=JSON.stringify(flt);
      if(currentKey!==key||currentView!==view){ctx.topicRevision=(ctx.topicRevision||0)+1;currentKey=key;currentView=view}
      ctx.bossSelection={date,summary:p,range:names.join(' · ')||'全部公司与岗位',examples:[...new Set(matched.map(r=>r.title))].slice(0,3)};
      if(view==='overview')drawProfile(p);
      if(view==='watch')drawWatch(p);
    }
    function route(){
      if(ctx.state.platform!=='boss')return;
      const key=Object.keys(viewIds).find(k=>'#'+viewIds[k]===location.hash);
      if(key){switchView(key,false);requestAnimationFrame(()=>root.scrollIntoView({block:'start',behavior:'instant'}))}
    }
    ctx.bossDrill=api.jump;
    ctx.closeBoss=()=>{if(details.open)details.close()};
    g.addEventListener('hashchange',route);
    selectView('overview');
    if(Object.values(viewIds).some(id=>location.hash==='#'+id))queueMicrotask(route);
    return {matches,draw,selectView};
  }
  g.DNSBossFocus=Object.freeze({mount});
})(window);
