/* 用最近 101 次同口径读数复算 100 个单步或 20 个五步区间。数量仅在当前页面使用。 */
(function(g){
  'use strict';
  const defs=Object.freeze({
    P21:['美元兑人民币中间价','元/美元',4,'应收美元','元','美元折算金额，不含点差、手续费或已锁汇部分。'],
    P26:['伦敦铜价','美元/吨',2,'用铜吨数','美元','只看原铜报价变化，未计升贴水、加工费或汇兑。'],
    P27:['沪铜期货','元/吨',2,'用铜吨数','元','期货报价只是参考，合同点价、废料回收和税费另核。'],
    P36:['布伦特原油','美元/桶',3,'参考桶数','美元','仅复核油价对同量金额的影响，不能直接折成海运费。'],
    P31:['PVC 现货基准价','元/吨',2,'用料吨数','元','只用现货列。期货列不补缺。'],
    P32:['PP 现货基准价','元/吨',2,'用料吨数','元','只用现货列。期货列不补缺。']
  });
  const parseDate=s=>{
    if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))return NaN;
    const d=Date.parse(s+'T00:00:00Z');
    return Number.isFinite(d)&&new Date(d).toISOString().slice(0,10)===s?d:NaN;
  };
  function evaluate(data,pid,step=5){
    const deny=why=>({ok:false,why,pid,step});
    if(!Object.hasOwn(defs,pid)||![1,5].includes(step))return deny('该指标或观察间隔暂不支持报价情景。');
    const d=data?.[pid],q=data?._freshness?.[pid],allow=g.DNSAnalytics?.isPidEligible?.(pid);
    if(!allow||!q||q.retained_previous||q.collect_status!=='success'||q.freshness_status!=='fresh'||q.degraded_reasons?.length||!['pass','not_checked'].includes(q.verification_status))
      return deny('存在过期、留值、采集或核验问题。请核对来源后再试。');
    if(!Array.isArray(d?.rows)||d.rows.length<101)return deny('需要 101 次同口径观察，历史不足。');
    const rows=d.rows.slice(-101),last=rows.at(-1),asOf=parseDate(data._snapshot?.as_of);
    for(let i=0;i<rows.length;i++){
      const r=rows[i],day=parseDate(r?.[0]);
      if(!Array.isArray(r)||!Number.isFinite(day)||!Number.isFinite(r[1])||r[1]<=0||r[1]>1e10)return deny('最近 101 次记录存在日期、缺值或单位问题。不用其他列替代。');
      if(i>0){const gap=(day-parseDate(rows[i-1][0]))/86400000;
        if(!(gap>0&&gap<=10))return deny('日期重复、倒序或间隔超过 10 个自然日，不能按连续观察比较。');}
    }
    if(!Number.isFinite(asOf)||last[0]!==q.period_date||parseDate(last[0])>asOf)return deny('末次读数、核验日期和看板基准日不一致。');
    const windows=[];
    for(let i=step;i<=100;i+=step){
      const a=rows[i-step],b=rows[i],change=b[1]/a[1]-1;
      if(!Number.isFinite(change))return deny('观察变动无法复算。');
      windows.push([a[0],b[0],a[1],b[1],change]);
    }
    const sorted=windows.map(x=>x[4]).sort((a,b)=>a-b);
    const rank=p=>sorted[Math.ceil(p*sorted.length)-1];
    const scenarios=[['低位变化 P10',rank(.1)],['保持原值',0],['高位变化 P90',rank(.9)]].map(([k,v])=>[k,v,last[1]*(1+v)]);
    return {ok:true,pid,step,windows,scenarios,first:rows[0][0],date:last[0],base:last[1],verified:q.verification_status==='pass'};
  }
  function format(r){
    if(!r.ok)return r.why;
    const [name,unit,digits]=defs[r.pid],n=g.DNSWorkbenchUI.num;
    const leg=([tag,v,p])=>tag+' '+(v>0?'+':'')+n(v*100,2,'%')+'，对应 '+n(p,digits)+' '+unit;
    return name+'按每 '+r.step+' 个观测间隔复算 '+r.windows.length+' 段。'+leg(r.scenarios[0])+'。'+leg(r.scenarios[2])+'。这是历史波动情景，不代表未来覆盖概率。'+(r.verified?'':'该项尚未双源核验。');
  }
  function panel(data){
    const {el,put,div,txt,btn,num,summary,select,table,csv}=g.DNSWorkbenchUI;
    let pid='P21',step=5;
    const root=div('da-scope da-stack'),res=div('da-stack'),amt=el('input','da-input'),unit=el('span',''),cost=div('da-stack'),notice=txt('','da-alert');
    const detail=summary('报价波动试算 · 汇率、铜价、原油与塑料',root);
    amt.type='text';amt.autocomplete='off';amt.inputMode='decimal';amt.maxLength=20;amt.placeholder='可选，填正数';
    const field=put(el('label','da-field'),unit,amt);cost.setAttribute('aria-live','polite');
    const opts=select('试算参考',Object.entries(defs).map(([p,v])=>[p,p+' · '+v[0]]),pid,v=>{pid=v;amt.value='';draw()},'da-stress-id');
    const gap=select('每段观察间隔',[['1','1 个间隔'],['5','5 个间隔']],String(step),v=>{step=Number(v);draw()},'da-stress-gap');
    const form=div('da-filters',opts,gap,field,btn('清空数量',()=>{amt.value='';update();amt.focus()}));
    notice.hidden=true;notice.setAttribute('role','status');
    put(root,txt('选定单一报价，再看同一批历史变动对应的金额差。这里只用于报价讨论，下面的汇率、费用和锁汇表单不会被自动改写。'),notice,form,res,cost);
    let r;
    function draw(){
      notice.hidden=true;r=evaluate(data,pid,step);
      const [name,units,digits,label,ccy,note]=defs[pid];
      unit.textContent=label;amt.setAttribute('aria-label',label);amt.disabled=!r.ok;res.replaceChildren();cost.replaceChildren();
      if(!r.ok){res.append(txt(r.why,'da-alert'));return}
      const show=v=>num(v,digits);
      res.append(txt(name+' · '+r.date+' 观察值 '+show(r.base)+' '+units+'。'+(r.verified?'本项通过数据核验。':'本项尚未双源核验，使用前先核实原始报价。'),r.verified?'da-note':'da-alert'));
      res.append(table(['历史情景','相对变化','换算值（'+units+'）'],r.scenarios.map(([k,v,q])=>[k,(v>0?'+':'')+num(100*v,2,'%'),show(q)]),'同一报价的历史变化重演'));
      const w=summary('看 '+r.windows.length+' 段计算依据与口径',div('da-stack',
        txt('从 '+r.first+' 到 '+r.date+'，取末尾 101 次有效观察。每 '+step+' 个间隔构成一段，相邻段只共用端点。观察间隔不等于自然日。'),
        txt('每段变动为终值除以起值再减 1。升序排列后，P10 和 P90 取序号向上取整的对应值。将历史变动施加在末次读数上。两端可能同方向，均不代表未来覆盖概率。'),
        table(['起日','终日','起值','终值','变动'],r.windows.map(x=>[x[0],x[1],show(x[2]),show(x[3]),num(x[4]*100,3,'%')]),'报价历史分段试算'),
        btn('导出公开报价依据',()=>csv(pid+'_分段依据_'+r.date,[['指标',pid,name,'单位',units],['观察间隔',step,'末次时间',r.date,'末值',r.base],['核验状态',r.verified?'已核验':'未双源核验'],['起日','终日','起值','终值','相对变动（小数）'],...r.windows,['情景','变动（小数）','模拟值'],...r.scenarios]))));
      res.append(txt(note+' 金额差只在本页计算，不进入对话或公开依据导出。'),w);update();
    }
    function update(){
      cost.replaceChildren();
      if(!r?.ok||!amt.value.trim())return;
      const [name,units,digits,label,ccy]=defs[pid],v=amt.value.trim();
      if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?$/.test(v)||Number(v)<=0||!r.scenarios.every(x=>Number(v)*x[2]<1e13)){
        cost.append(txt('数量应为正数，最多 9 位整数和 4 位小数。超出试算精度时请缩小金额。','da-alert'));return;
      }
      const amount=Number(v);
      cost.append(table(['数量不变','折合金额（'+ccy+'）','较原值增减（'+ccy+'）'],r.scenarios.map(([k,v,p])=>[k,num(amount*p,2),num((p-r.base)*amount,2)]),'本机手工输入的同量金额差'));
      cost.append(txt('折合金额 = 数量 × 情景值。差额按未取整的报价计算。'));
    }
    detail.addEventListener('dns-show-quote',e=>{
      const next=e.detail;if(!next||!Object.hasOwn(defs,next.pid)||![1,5].includes(next.step))return;
      detail.open=true;
      if(amt.value.trim()&&(next.pid!==pid||next.step!==step)){
        notice.textContent='保留原试算数量和口径。如要对照 '+next.pid+' 的 '+next.step+' 个观察间隔，请先清空数量并选择参考。';notice.hidden=false;
      }else{
        pid=next.pid;step=next.step;
        opts.querySelector('select').value=pid;gap.querySelector('select').value=String(step);draw();
      }
      requestAnimationFrame(()=>{opts.querySelector('select').focus({preventScroll:true});detail.scrollIntoView({block:'start',behavior:'instant'})});
    });
    amt.addEventListener('input',()=>{notice.hidden=true;update()});draw();return detail;
  }
  g.DNSQuoteRisk=Object.freeze({evaluate,format,panel,has:pid=>Object.hasOwn(defs,pid)});
})(window);
