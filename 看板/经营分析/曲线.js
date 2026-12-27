(function(g){
  'use strict';
  const {el,div,put,txt,btn,num,summary,table,stat,csv,badge,select}=g.DNSWorkbenchUI;
  const F=g.DNSForecast;
  const svg=(tag,attrs={},value)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    if(value!=null)node.textContent=value;
    return node;
  };
  function chart(history,pred=null,label='月度销量',unit='件'){
    const box=div('da-chart'),hint=el('span','da-small'),legend=div('da-legend',el('span','da-legend-real','历史观测'),pred?el('span','da-legend-next','外推与误差参考带'):null);
    const plot=svg('svg',{role:'img','aria-label':label+'，具体数值见下表','preserveAspectRatio':'xMidYMid meet'});
    const rows=history.slice(-36);
    box.append(plot,div('da-split',legend,hint));
    function draw(){
      const w=Math.max(248,Math.round(box.clientWidth||740)),h=w<470?198:234;
      const z=rows.filter(r=>Number.isFinite(r[1])).map(r=>r[1]);
      plot.replaceChildren();
      if(!z.length)return;
      plot.setAttribute('viewBox','0 0 '+w+' '+h);plot.setAttribute('height',h);plot.setAttribute('width','100%');
      const compact=n=>Math.abs(n)>=1000000?num(n/10000,0)+'万':Math.abs(n)>=10000?num(n/10000,1)+'万':num(n,n>=100?0:1);
      const hi=Math.max(...z,pred?.high||0),low=Math.min(...z,pred?.low??Infinity);
      const gap=Math.max(1,hi-low),bottom=Math.max(0,low-gap*.16),top=hi+gap*.13;
      const l=w<420?45:65,rt=16,ty=13,bt=30,xEnd=w-rt,yEnd=h-bt;
      const trainEnd=xEnd-(pred?Math.max(54,w*.16):0);
      const x=i=>l+(trainEnd-l)*i/Math.max(1,rows.length-1),y=v=>ty+(top-v)/(top-bottom)*(yEnd-ty);
      for(let i=0;i<=3;i++){
        const k=bottom+(top-bottom)*i/3,yy=y(k);
        plot.append(svg('line',{x1:l,x2:xEnd,y1:yy,y2:yy,class:'da-gridline'}),svg('text',{x:l-6,y:yy+4,'text-anchor':'end',class:'da-axis'},compact(k)));
      }
      const dates=[0,Math.floor((rows.length-1)/2),rows.length-1];
      if(w>560)dates.push(Math.floor(rows.length/4),Math.floor(rows.length*.75));
      for(const i of [...new Set(dates)])plot.append(svg('text',{x:x(i),y:h-7,class:'da-axis','text-anchor':i===0?'start':i===rows.length-1?'end':'middle'},w<400?rows[i][0].slice(2):rows[i][0]));
      let path='',gapLine=true;
      for(let i=0;i<rows.length;i++){
        const value=rows[i][1];
        if(!Number.isFinite(value)){gapLine=true;continue}
        path+=(gapLine?'M':'L')+x(i).toFixed(2)+','+y(value).toFixed(2)+' ';gapLine=false;
      }
      if(pred){
        const pEnd=xEnd-3;
        const last=rows.at(-1)[1],coord=trainEnd+','+y(last);
        plot.append(svg('rect',{x:trainEnd,y:ty,width:xEnd-trainEnd,height:yEnd-ty,class:'da-future'}),
          svg('polygon',{points:coord+' '+pEnd+','+y(pred.high)+' '+pEnd+','+y(pred.low),class:'da-cone'}),
          svg('line',{x1:trainEnd,y1:y(last),x2:pEnd,y2:y(pred.point),class:'da-proj'}),
          svg('circle',{cx:pEnd,cy:y(pred.point),r:4,class:'da-proj-point'}),
          svg('text',{x:xEnd,y:h-7,'text-anchor':'end',class:'da-axis'},w<400?pred.target.slice(5)+'月':pred.target));
      }
      plot.append(svg('path',{d:path,class:'da-trace',fill:'none'}));
      rows.forEach(([dt,m],i)=>{
        if(!Number.isFinite(m))return;
        const dot=svg('circle',{cx:x(i),cy:y(m),r:i===rows.length-1?4:2,class:'da-dot'});
        dot.append(svg('title',{},dt+' · '+num(m,0)+unit));
        plot.append(dot);
        const span=(trainEnd-l)/Math.max(1,rows.length-1);
        const band=svg('rect',{x:x(i)-span/2,y:ty,width:span,height:yEnd-ty,fill:'transparent'});
        band.addEventListener('pointerenter',()=>{hint.textContent=dt+' · '+num(m,0)+unit;dot.setAttribute('r','5')});
        band.addEventListener('pointerleave',()=>{dot.setAttribute('r',i===rows.length-1?'4':'2')});
        plot.append(band);
      });
      hint.textContent=rows.at(-1)[0]+' · '+num(rows.at(-1)[1],0)+unit;
    }
    draw();
    if(typeof ResizeObserver==='function'){
      let lastWidth=0,frame=0;
      const watch=new ResizeObserver(()=>{
        if(!box.isConnected){watch.disconnect();if(frame)cancelAnimationFrame(frame);return}
        const width=box.clientWidth;
        if(!width||width===lastWidth||frame)return;
        // 观察回调中只记录宽度，下一帧才写 SVG。高度变化不再触发相同重绘。
        frame=requestAnimationFrame(()=>{
          frame=0;
          if(!box.isConnected){watch.disconnect();return}
          if(box.clientWidth>0&&box.clientWidth!==lastWidth){lastWidth=box.clientWidth;draw()}
        });
      });
      watch.observe(box);
    }
    return box;
  }
  function prediction(rows,label,tuning={},provider=true){
    const wrap=div('da-stack'),body=div('da-stack'),ctrl=div('da-row');
    let horizon=tuning.h||2;
    function render(){
      const r=F.run(rows,{h:horizon,cutoff:tuning.cutoff||null,asOf:tuning.asOf,provider});
      body.replaceChildren();
      if(!r.ok){
        body.append(txt(r.reason,'da-alert'));
        if(rows.length)body.append(chart(rows,null,label));
        return;
      }
      const v=n=>num(n,0),agg=div('da-stats',
        stat(r.target+(r.weak?' 试算量':' 参考量'),v(r.point)+' 件',r.model+(r.weak?' · 仅供情景参考':'')),
        stat('误差参考带',v(r.low)+' – '+v(r.high),'按历史绝对误差第 80 百分位'),
        stat('滚动回测 WAPE',num(r.test.wape,1,'%'),'同期持平基线 '+num(r.base.wape,1,'%')),
        stat('平均绝对误差',v(r.test.mae)+' 件','六个留出月 · 偏差 '+v(r.test.bias)+' 件'));
      const warn=txt((r.weak?'仅供情景参考。':'')+r.label+'。按 '+r.cutoff+' 及以前 '+r.n+' 个连续月计算，提前 '+r.h+' 个月。'+
       (r.omitted?'因缺月或缺值，较早的 '+r.omitted+' 条不参与。':'')+
       (provider?'预测针对当期榜单样本，不能换算为 NOVOO 备货量或全市场需求。':'不包含未来促销、假期、缺货或新渠道影响。'),r.weak?'da-alert':'da-note');
      const audit=r.test.points.map((p,i)=>[p.cutoff,p.target,v(p.actual),v(p.pred),v(r.base.points[i].pred),v(p.pred-p.actual)]);
      const detail=summary('回看逐月预测、误差与模型选择',div('da-stack',
        table(['起报月','目标月','观察值','模型参考值','持平基线','误差'],audit,'按月留出回测'),
        txt('每次只使用起报月及以前的历史。模型在 '+r.locked+' 时用更早的五个目标月按平均绝对误差选定，后六个月只用于评价。计算采用今天取得的历史版本，无法还原历次发布后的修订。'),
        txt('WAPE = 绝对误差之和 ÷ 实际销量之和。偏差按预测减实际计算。误差参考带使用六次绝对误差排序的第 5 项上下浮动，最低取零，不表示未来落入该区间的概率。'),
        table(['候选模型','选模期月数','选模期平均绝对误差'],r.tune.map(t=>[t.name,t.n,v(t.mae)+' 件']),'模型选择记录'),
        btn('导出回测与预测',()=>csv(label+'_回测_'+r.cutoff,[['序列',label],['口径',provider?'Sorftime 类目榜单前100估计':'仅本地输入'],['模型',r.model],['提前月数',r.h],['选模截止',r.locked],['起报月','目标月','实际','参考','持平基线','预测减实际'],...r.test.points.map((p,i)=>[p.cutoff,p.target,p.actual,p.pred,r.base.points[i].pred,p.pred-p.actual]),[r.cutoff,r.target,'',r.point,r.basePoint,''],['误差参考下界',r.low],['误差参考上界',r.high],['WAPE %',r.test.wape],['基线 WAPE %',r.base.wape]]))));
      const signal=div('da-split',badge(r.label,r.weak?'da-amber':'da-green'),txt('持平情景 '+v(r.basePoint)+' 件。'+(r.weak?'暂无证据支持用该模型替代持平基线。':'请同时复核季节性和业务事件。'),'da-note'));
      if(tuning.save)signal.append(btn('带入预测复盘',()=>{
        tuning.save({source:provider?'sorftime':'private',seriesId:tuning.seriesId||'local',label,unit:'件',
          cutoff:r.cutoff,target:r.target,h:r.h,model:r.model,point:r.point,basePoint:r.basePoint,
          low:r.low,high:r.high,wape:r.test.wape});
      },'da-button da-primary'));
      put(body,signal,agg,chart(r.history,r,label),warn,detail,summary('查看本次采用的历史数据',table(['月份','销量（件）'],r.history.slice().reverse().map(([d,x])=>[d,v(x)]),'月份与销量')));
    }
    const horizonSelect=select('预测步长',[[1,'提前 1 个月'],[2,'提前 2 个月'],[3,'提前 3 个月']],horizon,v=>{horizon=Number(v);render();tuning.onChange?.(horizon)});
    put(ctrl,horizonSelect,badge('已剔除未结束月'));
    put(wrap,div('da-split',el('h3','da-sub',label),ctrl),body);render();return wrap;
  }
  function matrix(m,h,click){
    const reference=m.asOf.slice(0,7),last=F.inc(reference,-1);
    const rows=m.nodes.map(z=>({z,r:F.run(z.history,{h,asOf:reference,cutoff:last,provider:true})}));
    const types=(obj)=>!obj.r.ok?'历史不足':obj.r.id==='last'?'选择持平':obj.r.gain>0?'优于持平':'未优于持平';
    const states=['优于持平','选择持平','未优于持平','历史不足'];
    const counts=states.map(k=>rows.filter(t=>types(t)===k).length);
    const display=div('da-stack'),filters=div('da-filters'),area=div('da-stack');
    let site='',kind='',group='';
    const chosen=()=>rows.filter(t=>(!site||t.z.site===site)&&(!kind||types(t)===kind)&&(!group||t.z.group===group))
      .sort((x,y)=>(x.r.test?.wape??Infinity)-(y.r.test?.wape??Infinity)||x.z.label.localeCompare(y.z.label));
    function fill(){
      const items=chosen();area.replaceChildren();
      if(!items.length){area.append(txt('没有满足当前条件的节点，可更改站点或清空筛选。'));return}
      const values=items.map(({z,r})=>[m.sites[z.site],btn(z.label,()=>click(z),'da-link'),types({r}),r.ok?r.model:'—',
        r.ok?num(r.test.wape,1,'%'):'—',r.ok?num(r.base.wape,1,'%'):'—',!r.ok?'历史不足':r.weak?'仅看情景':r.id==='last'?'持平参照':'复核趋势']);
      const tableBox=table(['站点','类目','与持平相比','模型','留出 WAPE','持平 WAPE','用途'],values,'逐站逐类目回测成绩');
      tableBox.classList.add('da-matrix-scroll');
      area.append(txt('当前 '+items.length+' 个节点。点击细分类目可回到对应时间轴。','da-small'),tableBox);
    }
    put(filters,select('站点',[['','全部站点'],...Object.entries(m.sites)],site,x=>{site=x;fill()}),
      select('品类',[['','全部品类'],...Object.entries(m.groups)],group,x=>{group=x;fill()}),
      select('结果',[['','全部结果'],...states],kind,x=>{kind=x;fill()}),
      btn('导出回测对照',()=>csv('七站回测_提前'+h+'个月_'+last,[['站点','节点','名称','步长','训练末月','目标月','模型','结论','模型WAPE%','持平WAPE%','模型MAE件','持平MAE件','可用性','参考件数','持平件数','分母口径'],
        ...chosen().map(({z,r})=>[z.site,z.id,z.label,h,last,r.target,r.model,types({r}),r.test?.wape,r.base?.wape,r.test?.mae,r.base?.mae,r.ok?(r.weak?'仅看情景':'需结合业务核实'):r.reason,r.point,r.basePoint,'单站单类目榜单前100，非品牌实绩'])])));
    put(display,txt('同一套滚动回测，目标月 '+F.inc(last,h)+'。每个站点和细分类目单独评估，跨站只计节点个数，销量不相加。'),
      div('da-stats',...states.map((k,i)=>stat(k,counts[i]+' 个',i===3?'不输出点预测':i===0?'在六个留出月内':'保留持平结果作参照'))),
      txt('按最近六个完整月实际误差计算。模型未优于持平、误差超过 35% 或分母无效时标为仅看情景。35% 是本看板的复核提示线，可结合业务容忍度另定。'),
      filters,area);
    fill();return summary('横向核对 '+rows.length+' 个站点类目 · 提前 '+h+' 个月，'+counts[0]+' 个优于持平',display);
  }
  function privatePanel(ctx){
    const wrap=div('da-stack'),area=el('textarea','da-input'),error=el('p','da-note'),content=div('da-stack');
    area.placeholder='月份,销量\nYYYY-MM,件数';area.setAttribute('aria-label','本机月销量两列数据');area.spellcheck=false;area.autocomplete='off';area.rows=5;area.maxLength=24000;
    const now=new Date(Date.now()+28800000).toISOString().slice(0,7),cutoff=F.inc(now,-1);
    const short=el('input','da-input');short.type='text';short.placeholder='如 SKU_A01';short.autocomplete='off';short.maxLength=48;short.setAttribute('aria-label','本机品种代号');
    short.addEventListener('input',()=>{content.replaceChildren();error.textContent=''});
    const compute=btn('计算本机序列',()=>{
      try{
        const code=short.value.trim()||'local';
        if(!/^[A-Za-z0-9_-]{1,48}$/.test(code)||['constructor','__proto__','prototype'].includes(code))throw Error('品种代号只允许字母、数字、连字符和下划线。');
        const r=F.parse(area.value,cutoff);content.replaceChildren(prediction(r,'自有销量 · '+code,{h:1,cutoff,asOf:now,seriesId:code,save:ctx?.saveForecast},false));
        error.textContent='已读取 '+r.length+' 个月。数据仅保留在当前页。';
      }catch(e){content.replaceChildren();error.textContent=e.message;}
    },'da-button da-primary');
    const reset=btn('清空输入和结果',()=>{area.value='';short.value='';content.replaceChildren();error.textContent='已清空输入及本次结果。已单独带入的记录请在复盘中管理。';area.focus()});
    area.addEventListener('input',()=>{content.replaceChildren();error.textContent=''});
    error.setAttribute('role','status');
    return put(wrap,el('h3','da-sub','用自己的实际销量回测'),txt('请粘贴同一 SKU、同一渠道、同一单位的月份和销量两列，至少连续 18 个月，末月为 '+cutoff+'。输入只在当前页面内计算，不进入模型和聊天记录。'),put(el('label','da-field'),el('span','','品种代号 · 可选，不同序列请使用不同代号'),short),area,
      div('da-row',compute,reset,btn('下载空白月度模板',()=>csv('月销量模板',[['月份','销量'],...Array.from({length:24},(_,i)=>[F.inc(cutoff,i-23),''])]))),error,content);
  }
  g.DNSCharts=Object.freeze({chart,prediction,privatePanel,matrix});
})(window);

