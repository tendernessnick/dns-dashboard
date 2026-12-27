/* 严格按步长的样本外回测。只读截至起报月的记录，保留基线、模型锁定日和逐期结果。 */
(function (g) {
  'use strict';
  const inc = (s,step) => {
    const [y,m]=s.split('-').map(Number),m0=y*12+m-1+step;
    return Math.floor(m0/12)+'-'+String(m0%12+1).padStart(2,'0');
  };
  const month = s=>typeof s==='string'&&/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(s);
  const mean = a=>a.reduce((x,y)=>x+y,0)/a.length;
  const median = a=>{const b=a.slice().sort((x,y)=>x-y);return b.length%2?b[(b.length-1)/2]:(b[b.length/2-1]+b[b.length/2])/2};
  const algs=[
    {id:'last',name:'上月持平',min:1,fn:a=>a.at(-1)},
    {id:'med3',name:'近三月中位数',min:3,fn:a=>median(a.slice(-3))},
    {id:'avg3',name:'三月移动平均',min:3,fn:a=>mean(a.slice(-3))},
    {id:'smooth',name:'指数平滑 α = 0.4',min:3,fn:a=>a.slice(1).reduce((v,x)=>0.4*x+0.6*v,a[0])},
    {id:'year',name:'上年同月',min:12,fn:(a,h)=>a[a.length+h-13]}
  ];
  function metrics(test){
    const denom=test.reduce((n,r)=>n+Math.abs(r.actual),0);
    const errors=test.map(r=>r.pred-r.actual),abs=errors.map(Math.abs);
    return {wape:denom?abs.reduce((a,b)=>a+b,0)/denom*100:null,mae:mean(abs),bias:mean(errors),n:errors.length};
  }
  function score(values,periods,h,model,lo,hi){
    const r=[];
    for(let t=lo;t<hi;t++){
      const end=t-h+1,train=values.slice(0,end);
      if(train.length<model.min)throw Error('历史不足');
      const pred=model.fn(train,h);
      r.push({cutoff:periods[end-1],target:periods[t],actual:values[t],pred});
    }
    return {id:model.id,name:model.name,...metrics(r),points:r};
  }
  /* 留出期前先锁定模型，h>1 时在选模期和留出期之间留足 h-1 期隔离，严防前视信息。 */
  function run(input,{h=1,cutoff=null,asOf=null,provider=false}={}){
    const deny=(reason,extra={})=>({ok:false,reason,...extra});
    if(!Number.isInteger(h)||h<1||h>3)return deny('只提供提前一至三个月的月度预测。');
    if(!Array.isArray(input)||!input.length||input.length>360)return deny('缺少可回测的月度序列。');
    if(cutoff && !month(cutoff))return deny('截止月份格式无效。');
    const valid=[],seen=new Set();
    for(const r of input){
      if(!Array.isArray(r)||!month(r[0]))return deny('月份格式应为 YYYY-MM。');
      if(cutoff && r[0]>cutoff)continue;
      if(seen.has(r[0]))return deny('同一月份出现多条记录，请先核对重复项。');
      seen.add(r[0]);valid.push(r);
    }
    valid.sort((a,b)=>a[0].localeCompare(b[0]));
    const raw=valid.length;let keep=[];
    for(const pair of valid){
      const v=pair[1];
      if(!Number.isFinite(v)||v<0||(provider&&v===0)||v>1e13){keep=[];continue}
      if(keep.length&&inc(keep.at(-1)[0],1)!==pair[0])keep=[];
      keep.push(pair);
    }
    if(!keep.length)return deny('末月缺数、量纲不符或没有有效数据。');
    const periods=keep.map(p=>p[0]),a=keep.map(p=>p[1]),n=a.length,last=periods.at(-1);
    if(cutoff&&last!==cutoff)return deny('截止月没有可信观测，不能用更早数据顶替。');
    if(asOf&&month(asOf)&&last<inc(asOf,-1))return deny('最新完整月份仍有缺口，先补数再外推。');
    if(n<18+h-1)return deny('需要至少 '+(18+h-1)+' 个连续完整月，现有 '+n+' 个。缺月不补零。',{n});
    if(a.filter(v=>v>0).length<10||a.slice(-6).every(x=>x===0))return deny('连续零销量或有效动销月份过少，建议按间歇需求单独分析。');
    const testFrom=n-6, tuneEnd=testFrom-(h-1),tuneStart=tuneEnd-5;
    const choices=algs.filter(m=>m.min<=tuneStart-h+1);
    const candidates=choices.map(m=>score(a,periods,h,m,tuneStart,tuneEnd));
    candidates.sort((x,y)=>x.mae-y.mae || choices.findIndex(m=>m.id===x.id)-choices.findIndex(m=>m.id===y.id));
    const winner=choices.find(m=>m.id===candidates[0].id);
    const test=score(a,periods,h,winner,testFrom,n);
    const base=score(a,periods,h,algs[0],testFrom,n);
    const point=winner.fn(a,h),errs=test.points.map(r=>Math.abs(r.pred-r.actual)).sort((x,y)=>x-y);
    const error=errs[Math.ceil(.8*errs.length)-1];
    const gain=base.mae>0?(1-test.mae/base.mae)*100:null;
    if(![test.mae,point,error,base.mae].every(Number.isFinite))return deny('无法复算误差。');
    const label=winner.id==='last'?'沿用持平基线':gain!==null&&gain>0?'留出期优于持平基线':'未优于持平基线';
    const weak=test.wape===null||test.wape>35||(winner.id!=='last'&&!(gain>0));
    return {ok:true,h,n,raw,cutoff:last,target:inc(last,h),locked:periods[tuneEnd-1],model:winner.name,
      id:winner.id,point,low:Math.max(0,point-error),high:point+error,basePoint:a.at(-1),
      last:a.at(-1),gain,weak,label,base,test,tune:candidates.map(v=>({name:v.name,mae:v.mae,n:v.n})),
      history:keep,omitted:raw-n,unit:'件'};
  }
  function parse(text,until) {
    if(typeof text!=='string'||text.length>24000)throw Error('请提供 360 月以内的小型月度表。');
    const lines=text.replace(/^\ufeff/,'').trim().split(/\r?\n/).map(l=>l.trim()).filter(Boolean)
      .map(l=>l.replace(/^"([^"]*)"\s*[,，\t]\s*"([^"]*)"$/,'$1,$2').replace(/^"([^"]*)"\s*[,，\t]\s*(\d+)$/,'$1,$2'));
    if(lines.length>361)throw Error('月份过多。');
    if(/^(?:月份|月度|month|日期)[\t,， ]/i.test(lines[0]||''))lines.shift();
    if(!lines.length)throw Error('请先粘贴两列数据。');
    const rows=lines.map((s,i)=>{
      const t=s.split(/\s*[,，\t]\s*|\s+/);const v=Number(t[1]);
      if(t.length!==2 || !month(t[0]) || !/^(0|[1-9]\d{0,11})$/.test(t[1]) || !Number.isSafeInteger(v))throw Error('第 '+(i+1)+' 行需为 YYYY-MM 和非负整数销量。');
      if(until&&t[0]>until)throw Error('第 '+(i+1)+' 行是未结束月或未来月份，请移除。');
      return [t[0],v];
    });
    if(new Set(rows.map(r=>r[0])).size!==rows.length)throw Error('月份重复，未自动相加。');
    return rows.sort((a,b)=>a[0].localeCompare(b[0]));
  }
  const api={run,inc,metrics,parse};
  if(typeof module==='object'&&module.exports)module.exports=api;else g.DNSForecast=Object.freeze(api);
})(typeof window==='undefined'?{}:window);

