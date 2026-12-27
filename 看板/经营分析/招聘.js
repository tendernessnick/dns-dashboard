/* 招聘平台切换。原有 BOSS 画像和智联明细不相互写入。 */
(function(global){
  'use strict';
  const {q,el,put,div,txt,btn,anchor,num,pct,med,summary,select,stat,table,bars,csv,badge,counts}=global.DNSWorkbenchUI;
  const workSignals=[
    ['电源和充电',/充电|电源|快充|排插|插座|PFC|BUCKBOOST|电力电子/i],
    ['储能和逆变',/储能|逆变|光伏|户外电源|充电桩/i],
    ['硬件与嵌入式',/硬件|软件工程|DSP|ARM|单片机|电路设计|电路开发|数字电源/i],
    ['电声与结构',/声学|耳机|音响|结构|注塑|模具|丝印/i],
    ['贴片及产线',/SMT|AOI|焊接|波峰焊|贴片|镭雕|印刷|NPM/i],
    ['测试与质量',/测试|质量|IATF|ISO9001|ATE电子|[CDPS]QE|QE\b|8D报告|安规|IEC[0-9]/i],
    ['采购与物控',/采购|物控|仓管|物料|PMC|报关|ERP/i],
    ['海外与交付',/外贸|海外|日语|英语|进出口|报关|业务跟单|国际贸易/i]
  ];
  const tagsFor=r=>[r.title,...r.skills].join(' ');
  const quantile=(array,fraction)=>{
    const arr=array.filter(Number.isFinite).sort((a,b)=>a-b);
    if(!arr.length)return null;
    const k=(arr.length-1)*fraction,i=Math.floor(k);
    return arr[i]+(arr[Math.ceil(k)]-arr[i])*(k-i);
  };
  function profileRows(rows,z,apply){
    const panel=div('da-stack');
    const co=[...new Set(rows.map(r=>r.company))];
    const byJob=counts(rows,'function').map(([role,count])=>{
      const group=rows.filter(x=>x.function===role);
      const mids=group.map(x=>(x.low+x.high)/2),enough=group.length>=5;
      return [role,count,enough?num(quantile(mids,.25),2):'小样本',num(med(mids),2),enough?num(quantile(mids,.75),2):'小样本',
        group.filter(x=>x.months).length,group.filter(x=>x.low>=20).length];
    });
    const pay=summary('按职能看月薪分位与明确薪数',div('da-stack',
      table(['推断职能','挂牌数','P25（K）','中位（K）','P75（K）','明确薪数','起薪 ≥ 20K'],byJob,'智联月薪中点分位'),
      txt('每条用起薪和顶薪的中点，分位数按排序后位置线性插值。少于 5 条的组只列中位数以供回查，不据此推断市场薪级。未明示薪数的记录没有折成年薪。')));
    const blocks=workSignals.map(([label,re])=>{
      const hits=rows.filter(r=>re.test(tagsFor(r)));if(!hits.length)return null;
      const samples=hits.flatMap(r=>[r.title,...r.skills]).filter(text=>re.test(text));
      const row=[btn(label,()=>apply(label),'da-link'),...co.map(c=>num(hits.filter(x=>x.company===c).length)),pct(hits.length,rows.length),[...new Set(samples)].slice(0,3).join('、')];
      return row;
    }).filter(Boolean);
    const signal=summary('按技术与业务词查看岗位依据',div('da-stack',
      txt('来自智联标题和公开标签。一个岗位可出现多个主题，不能把各行相加。点击主题可限缩到相关岗位。'),
      blocks.length?table(['标签主题',...co,'在当前筛选中','词例和岗位举例'],blocks,'同一智联快照的职位主题交集'):txt('这些岗位没有命中已定义的技术与业务标签。')));
    const geo=counts(rows,r=>r.city+' '+r.district).map(([place,count])=>{
      const g=rows.filter(r=>r.city+' '+r.district===place);return [place,count,counts(g,'function').slice(0,2).map(([f,c])=>f+' '+c).join('、'),
      num(med(g.map(r=>(r.low+r.high)/2)),2)+' K'];
    });
    const places=summary('地点与职能分布',div('da-stack',table(['地点','挂牌','较多的职能','薪资中点中位数'],geo,'智联城市与区域分布'),
      txt('同一企业各区的岗位颗粒度以平台显示为准，不能据此反推用工人数或办公人数。')));
    return put(panel,signal,pay,places);
  }
  function mount(channel,root,main,onChange,affiliates){
    if(!main||main.platform!=='zhaopin'||!Array.isArray(main.rows)||!main.companies.length) throw Error('智联独立快照缺失');
    const extra=affiliates?.platform==='zhaopin'&&affiliates?.ruleVersion==='affiliate.1'&&affiliates?.companies?.length;
    const dash=q('#dns-dash'), modes=div('da-hroptions'), current=el('span','da-date'), message=txt('','da-small');
    channel.className='da-scope da-hr-channel';channel.setAttribute('aria-label','选择招聘数据来源');
    modes.setAttribute('role','group');modes.setAttribute('aria-label','招聘平台');
    const group=div('da-channel-top',modes,current);
    channel.append(group,message);
    const boss=btn('BOSS 直聘',()=>change('boss',true)),zl=btn('智联招聘',()=>change('zhaopin',true));
    const future=btn('猎聘 · 未采集',()=>{});future.disabled=true;future.title='未采集，暂无可分析记录';
    modes.append(boss,zl,future);
    const core=btn('同业对照主体',()=>change('zhaopin',true,'main'));
    const related=btn('绿联控股公司 · 单列',()=>change('zhaopin',true,'affiliate'));
    const choose=div('da-row da-hroptions',core,related);
    choose.id='da-zl-entity';choose.hidden=true;choose.setAttribute('role','group');choose.setAttribute('aria-label','智联企业范围');
    if(extra)channel.append(choose);
    const isBoss=()=>dash.dataset.hrChannel!=='zhaopin';
    function change(name,editHash,scope='main'){
      const b=name==='boss';
      if(!b && name!=='zhaopin')return;
      const aff=!!(extra&&!b&&scope==='affiliate'),z=aff?affiliates:main;
      choose.hidden=b||!extra;core.setAttribute('aria-pressed',String(!aff));related.setAttribute('aria-pressed',String(aff));
      dash.dataset.zlEntity=b?'':aff?'affiliate':'main';
      dash.dataset.hrChannel=name;boss.setAttribute('aria-pressed',String(b));zl.setAttribute('aria-pressed',String(!b));
      const snapshot = typeof DDATA!=='undefined' && DDATA?._hrTalent;
      current.textContent=b?'BOSS 直聘 · '+(snapshot?.cutoff_date||'按各卡观测日'):'智联招聘 · '+z.date+(aff?' · 控股公司':'');
      message.textContent=b?'本页职位量、薪酬与人才画像来自 BOSS 直聘。切换平台后独立计算。':
        aff?'海盈智联与志泽科技各自招聘。这些岗位与绿联母公司的招聘、主样本和薪资均分开。':'只显示智联同业对照主体。控股公司另列，疑似重合的记录不进入薪资或导出。';
      root.hidden=b;
      if(!b && root.dataset.basis!==(aff?'affiliate':'main')){
        root.replaceChildren();root.dataset.basis=aff?'affiliate':'main';build(z,aff);
      }
      if(editHash){
        try {if(window===window.top)history.replaceState(null,'',location.pathname.startsWith('about:')?'':location.href.split('#')[0]+(b?'#jobs-boss':aff?'#jobs-zhaopin-affiliate':'#jobs-zhaopin'))}catch{}
      }
      if(typeof onChange==='function')onChange(name,aff?'affiliate':'main');
      if(b)requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
    }
    function build(z,aff){
      const basis=z.companies.reduce((t,c)=>t+c.observed,0),held=z.companies.reduce((t,c)=>t+c.held,0);
      const hdr=div('da-split',div('',el('h2','da-title',aff?'智联招聘 · 绿联控股公司观察':'智联招聘 · 同业岗位'),txt(aff?'按实际招聘法人分列。绿联 2026 年半年报第 139 页披露两家制造企业的控股关系。没有把这里的挂牌归入母公司。':'企业页挂牌按观测日保留。月薪按标示上下限折算为千元，面议及未标年薪月数不作推断。')),badge(aff?'关联主体单列':'平台独立口径','da-green'));
      const context=div('da-stats',stat('企业页可核挂牌',num(basis),'纳入前的可见行'),stat('待核隔离',num(held),aff?'同集团近似职名或同页重复候选':'同名或同城相似，不参与统计'),stat('本版分析样本',num(z.rows.length),'不代表新增编制'),stat(aff?'独立招聘主体':'企业明细覆盖',aff?z.companies.length+' 家':z.companies.length+' / '+(z.unavailable.length+z.companies.length),aff?'不与其他范围相加':'其余公司单列检索状态'));
      const coRows=z.companies.map(c=>[c.name,anchor(c.legal+' ↗',c.url),num(c.observed),num(c.held),num(c.included),c.relation]);
      const audit=summary('核对挂牌来源、未命中企业和排除规则',div('da-stack',
        table(['同业','智联法律主体','可见挂牌','隔离','纳入','主体关系'],coRows,'智联招聘企业对账'),
        txt(aff?'将同集团同名、同城标准化职名或相近岗位族单独待核。同企业同城、标准化职名与薪酬相同的重复候选只保留首次。筛查可能排除不同空缺，样本不用于推算集团招聘规模。':'先核对法律主体和列表行序。同公司同名、同公司同城去掉职级和括号后同名的挂牌单独待核。同城的质量工程简称、售后维修语序、跟单及电源采购近似名称也按疑似重合处理。此举可能排除不同空缺，仍不能把两个平台相加。'),
        summary('查看隔离的智联职名（不参与薪资和导出）',div('da-stack',
          txt('这里只列本平台原词，不带薪资。相同职名可能对应不同列表行，不能据此认定是同一编制。'),
          table(['所属公司','工作城市','待核职名'],(z.heldTitles||[]).map(row=>[row.company,row.city,row.title]),'智联待核职名'))),
        aff?table(['公司','隔离原因','条数'],z.companies.flatMap(c=>Object.entries(c.reasons).map(([k,v])=>[c.name,k,v])),'控制关系与同源疑似重合'):table(['企业','本次状态','核查说明'],z.unavailable.map(c=>[anchor(c.name+' ↗',c.url),c.status,c.name==='绿联科技'&&extra?'母公司暂无可核清单。可切换到“绿联控股公司”查看两个关联主体。':c.note]),'智联未取得企业清单的情况'),
        txt('职位卡未展示完整条件时标为未显示。职能由岗位标题规则归类，技能词取自列表标签，缺少职位描述时不外推任职要求。')));
      const filters=div('da-filters'),filterOptions={company:'',function:'',experience:'',education:'',query:'',skill:''};
      const area=div('da-stack'),live=el('span','da-small');live.setAttribute('role','status');
      const optionFields=[['company','公司'],['function','职能'],['experience','经验'],['education','学历']];
      const choices=optionFields.map(([k,label])=>select(label,[['','全部'+label],...counts(z.rows,k).map(x=>x[0])],'',v=>{filterOptions[k]=v;page=0;draw()},'da-hr-'+k));
      const signalPicker=select('岗位标签',[['','全部主题'],...workSignals.map(x=>x[0])],'',v=>{filterOptions.skill=v;page=0;draw()},'da-hr-signal');
      choices.push(signalPicker);
      const term=el('input','da-input');term.type='search';term.placeholder='岗位或标签，如储能';term.maxLength=80;term.autocomplete='off';term.setAttribute('aria-label','搜索智联岗位或标签');
      let page=0;const pageSize=12;
      term.addEventListener('input',()=>{filterOptions.query=term.value.trim().toLowerCase();page=0;draw()});
      const reset=btn('重置',()=>{for(let k in filterOptions)filterOptions[k]='';choices.forEach(f=>q('select',f).value='');term.value='';page=0;draw();term.focus()});
      const filtered=()=>z.rows.filter(r=>optionFields.every(([k])=>!filterOptions[k]||r[k]===filterOptions[k])&&
        (!filterOptions.skill||workSignals.find(([v])=>v===filterOptions.skill)?.[1].test(tagsFor(r)))&&
        (!filterOptions.query||[r.title,...r.skills,r.district,r.city].join(' ').toLowerCase().includes(filterOptions.query)));
      const download=btn('导出筛选明细',()=>{const rows=filtered();if(!rows.length)return;
        csv((aff?'智联招聘_绿联控股公司单列_':'智联招聘_')+z.date,[['来源','采集日',aff?'关联主体（非母公司）':'同业','法律主体','岗位','挂牌月薪','起薪千元','顶薪千元','薪数','职能推断','城市','区域','经验','学历','技能与标签','列表位置','来源页'],
          ...rows.map(r=>{const c=z.companies.find(x=>x.name===r.company);return ['智联招聘',z.date,r.company,c.legal,r.title,r.pay,r.low,r.high,r.months,r.function,r.city,r.district,r.experience,r.education,r.skills.join('、'),r.id,c.pages[r.page-1]]})])});
      put(filters,...choices,put(el('label','da-field da-grow'),el('span','','检索'),term),reset);
      function draw(){
        const rows=filtered(),n=rows.length,m=rows.filter(r=>Number.isFinite(r.low)&&Number.isFinite(r.high)),mid=m.map(r=>(r.low+r.high)/2);
        area.replaceChildren();live.textContent='筛选后 '+n+' 条';download.disabled=!n;
        if(!n){area.append(txt('当前条件没有匹配的智联岗位。可重置筛选或换一个关键词。','da-alert'));return}
        const stats=div('da-stats',stat('月薪中点中位数',num(med(mid),2,' K'),'可解析月薪 '+m.length+' 条'),stat('研发技术',num(rows.filter(r=>r.function==='研发技术').length),'按标题规则判断'),stat('起薪 ≥ 20K',pct(m.filter(r=>r.low>=20).length,m.length),'以可解析月薪为分母'),stat('明确薪数',num(rows.filter(r=>r.months).length),'未标明的不按 12 薪推算'));
        const pairs=counts(rows,'function'),exp=counts(rows,'experience'),edu=counts(rows,'education');
        const side=(label,items)=>div('da-chartbox',el('h3','da-sub',label),bars(items,n,v=>num(v)+' 条'));
        const profile=div('da-columns',side('职能分布',pairs),side('经验分布',exp),side('学历分布',edu));
        const byCompany=counts(rows,'company').map(([co,n])=>{
          const list=rows.filter(r=>r.company===co);return [co,n,num(med(list.map(r=>r.low)),1),num(med(list.map(r=>r.high)),1),num(med(list.map(r=>(r.low+r.high)/2)),1),counts(list,'function').slice(0,2).map(x=>x[0]+' '+x[1]).join('、')];
        });
        const comp=table(['公司','挂牌','起薪中位 K','顶薪中位 K','中点中位 K','样本中较多的职能'],byCompany,'按企业对照当前智联筛选');
        const foot=txt('同一岗位的起薪与顶薪取算术均值，再取样本中位数。挂牌薪资无法代表实发收入，少量样本请回看岗位。');
        const pages=Math.max(1,Math.ceil(n/pageSize));page=Math.max(0,Math.min(pages-1,page));
        const tr=rows.slice(page*pageSize,(page+1)*pageSize).map(r=>{
          const c=z.companies.find(v=>v.name===r.company);
          const more=summary(r.title,div('da-jobinfo',txt(r.function+' · '+r.city+' '+r.district),txt(r.skills.join('、')||'无其他公开标签'),txt('页面定位 '+r.id),anchor('核对公司列表第 '+r.page+' 页 ↗',c.pages[r.page-1])));
          return [more,r.company,r.pay,r.experience,r.education];
        });
        const previous=btn('上一页',()=>jump(-1)), next=btn('下一页',()=>jump(1));previous.disabled=page===0;next.disabled=page===pages-1;
        previous.dataset.turn='prev';next.dataset.turn='next';
        const pagination=div('da-row',previous,el('span','da-small',(page+1)+' / '+pages),next);
        const rowsHead=div('da-split',el('h3','da-sub','职位明细 · 展开查看技能与来源'),pagination);
        rowsHead.id='daHRList';rowsHead.tabIndex=-1;
        const tableWrap=table(['智联岗位','同业','薪资原文','经验','学历'],tr,'智联职位明细');
        tableWrap.classList.add('da-jobs-table');
        const extensions=profileRows(rows,z,v=>{filterOptions.skill=v;page=0;q('select',signalPicker).value=v;draw();q('select',signalPicker).focus()});
        put(area,stats,profile,comp,foot,extensions,rowsHead,tableWrap);
        function jump(d){
          page+=d;draw();let button=q('[data-turn="'+(d<0?'prev':'next')+'"]',area);
          if(button&&!button.disabled)button.focus({preventScroll:true});else q('#daHRList',area).focus({preventScroll:true});
          q('#daHRList',area).scrollIntoView({block:'start'});
        }
      }
      root.className='da-scope da-hr-view';
      put(root,hdr,context,audit,div('da-split',el('h3','da-sub','岗位与薪酬筛选'),div('da-row',live,download)),filters,area);
      draw();
    }
    window.addEventListener('keydown',e=>{
      if(isBoss()||document.querySelector('dialog[open]'))return;
      if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k') || (e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))){
        e.preventDefault();e.stopImmediatePropagation();q('input[type=search]',root)?.focus();
      }
    },true);
    window.addEventListener('hashchange',()=>{
      if(location.hash==='#jobs-zhaopin-affiliate')change('zhaopin',false,'affiliate');
      else if(location.hash==='#jobs-zhaopin')change('zhaopin',false);
      else if(!isBoss())change('boss',false);
    });
    change(['#jobs-zhaopin','#jobs-zhaopin-affiliate'].includes(location.hash)?'zhaopin':'boss',false,location.hash==='#jobs-zhaopin-affiliate'?'affiliate':'main');
  }
  global.DNSRecruitment={mount};
})(window);

