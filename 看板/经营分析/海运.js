(function(g){
  'use strict';
  const {q,el,put,div,txt,btn,anchor,dateCN,summary,select,badge,stat}=g.DNSWorkbenchUI;
  function health(r,now=Date.now()){
    if(!r||!Number.isFinite(Date.parse(r.issued)))return '无可用公报';
    if(r.retained)return '更新失败 · 保留旧报';
    if(Date.parse(r.issued)>now+5*60000)return '发布时间待核';
    if(!r.expires||!Number.isFinite(Date.parse(r.expires)))return '只供回看';
    if(Date.parse(r.expires)<=now)return '已过期 · 请更新';
    return '报头有效期内';
  }
  const cn={TODAY:'今日',TONIGHT:'今晚','REST OF TODAY':'今日余下时间','THIS AFTERNOON':'今天下午','THIS EVENING':'今天傍晚',
    'REST OF TONIGHT':'今晚余下时间','EARLY THIS MORNING':'今天清晨',MON:'周一',TUE:'周二',WED:'周三',THU:'周四',FRI:'周五',SAT:'周六',SUN:'周日',SYNOPSIS:'天气形势','GENERAL SYNOPSIS':'大范围天气形势'};
  function period(v){const night=/ NIGHT$/.test(v);return (cn[v.replace(/ NIGHT$/,'')]||v.replace(/ NIGHT$/,''))+(night?'夜间':'');}
  function weatherFacts(line){
    if(!line)return '';
    const s=line[1],wind=s.match(/(?:wind|winds)\s+((?:less than |around |up to )?\d+(?:\s+to\s+\d+)?)\s*kt/i),sea=s.match(/(?:seas|waves)\s+((?:less than |around |up to )?\d+(?:\s+to\s+\d+)?)\s*ft/i);
    function range(m,ratio){
      let a=m[1].match(/\d+/g);return (/less than|up to/i.test(m[1])?'不超过':/around/i.test(m[1])?'约':'')+a.map(x=>ratio?(Number(x)*ratio).toFixed(1):x).join('–');
    }
    return [wind?'风速 '+range(wind)+' 节':'',sea?'浪高 '+range(sea,.3048)+' 米（换算）':'',/\bfog\b/i.test(s)?'留意雾情':'',/thunderstorm/i.test(s)?'留意雷暴':''].filter(Boolean).join('，');
  }
  function mount(root,ctx){
    let data=ctx.payload.marine,dest='PZZ655';
    const routes=[['PZZ655','美西 · 洛杉矶近海'],['PZZ530','美西 · 旧金山湾北部'],['ANZ338','美东 · 纽约港'],['EGRR','欧洲方向 · 东北大西洋'],['RJTD','日本方向 · 横滨海区']];
    const route=select('目的海域',routes,dest,v=>{dest=v;draw()});
    const day=el('input','da-input');day.type='date';day.setAttribute('aria-label','计划离港日（北京时间）');
    const eta=el('input','da-input');eta.type='date';eta.setAttribute('aria-label','计划抵达日（北京时间）');
    const forms=div('da-filters',route,put(el('label','da-field'),el('span','','计划离港日'),day),put(el('label','da-field'),el('span','','计划抵达日'),eta));
    const status=txt('','da-small');status.setAttribute('role','status');const comparison=div('da-marine-pair'),note=div('da-stack');
    const clear=btn('重置日期',()=>{day.value='';eta.value='';if(status.textContent.includes('保留原计划日期'))status.textContent='';draw()});forms.append(clear);
    const links=div('da-row'),canLive=location.protocol==='http:'&&location.hostname==='127.0.0.1';
    const refresh=btn('更新官方公报',async()=>{
      if(refresh.disabled)return;
      refresh.disabled=true;status.textContent='正在核对六份官方公报…';
      try{
        const res=await fetch('/api/marine',{method:'POST',headers:{'Content-Type':'application/json','X-DNS-Panel':'1'},body:'{}',signal:AbortSignal.timeout(50000)});
        if(!res.ok)throw Error();
        const next=await res.json();if(next.schema!==1||!next.items?.length)throw Error();
        data=next;ctx.payload.marine=next;draw();status.textContent=next.failed?.length?'部分海区更新失败，已在相应海区标注。':'已核对最新返回。各海区有效期按报头显示。';
      }catch{status.textContent='未能取得新公报。下方保留原发布时刻，可打开各海区原文核实。'}finally{refresh.disabled=false}
    });
    function card(z,where,dt){
      if(!z)return div('da-box',el('h3','da-sub',where),txt('这个海区暂时未取得公报。'));
      const att=health(z),current=att==='报头有效期内';
      const header=div('da-split',el('h3','da-sub',where+' · '+z.area),badge(att,current?'da-green':'da-amber'));
      const block=div('da-box da-stack',header,txt('发布 '+dateCN(z.issued)+' 北京时间'+(z.expires?'　截止 '+dateCN(z.expires):''),'da-small'));
      if(!current)block.append(txt('以下用于回看，不能据此判断今天的港口作业情况。','da-alert'));
      if(dt&&current){
        const start=Date.parse(dt+'T00:00:00+08:00'),end=start+86400000;
        block.append(txt(start>=Date.parse(z.expires)||end<=Date.parse(z.issued)?
          '所选日期在公报覆盖时段外，临近靠离港时应重新核实。':'所选日期与报头有效期有交集，请核对实际靠离港时刻及后续修订。','da-note'));
      }
      if(z.summary)block.append(txt(z.summary));
      if(z.warnings)block.append(div('da-alert',el('strong','','公报内的警示原文'),txt(z.warnings,'da-body'),txt('单项警示可能早于公报到期，限所列区域和时段。','da-small')));
      const lines=div('da-stack');z.lines.forEach(([title,line],i)=>{
        const quick=weatherFacts([title,line]);const label=period(title);
        lines.append(div('da-weather-line',el('strong','',label),quick?txt(quick+'。仅摘首组风浪数。','da-body'):null,txt(line||'原报未列详细预报。',quick?'da-small':'da-body')));
      });
      if(z.lines.length)block.append(lines.firstElementChild);
      if(lines.childElementCount)block.append(summary('展开其他 '+lines.childElementCount+' 条海区或时段记录',lines));
      if(z.outlook)block.append(txt('其后 48 小时展望　'+z.outlook));
      block.append(txt(z.period,'da-small'),anchor(z.source+' · 查看原文 ↗',z.url));
      return block;
    }
    function draw(){
      const start=data.items.find(x=>x.code==='HKO'),finish=data.items.find(x=>x.code===dest);
      note.replaceChildren();comparison.replaceChildren(card(start,'离港参考',day.value),card(finish,'到港或航路参考',eta.value));
      if(day.value&&eta.value){
        const days=Math.round((Date.parse(eta.value)-Date.parse(day.value))/86400000);
        note.append(txt(days<0?'计划抵达日早于离港日，请核对日期。':'计划在途 '+days+' 个自然日。天气公报覆盖时间有限，中途需按船公司更新复核。',days<0?'da-alert':'da-note'));
      }
      note.append(txt('复核顺序　先查订舱与截关时间，再向船代核实泊位、装卸和船期。海域警示无法单独推定封港或延误天数。此处供业务跟进，不用于航行决策。'));
    }
    day.addEventListener('change',draw);eta.addEventListener('change',draw);
    if(canLive)links.append(refresh);
    links.append(btn('核算订单与在途天数',()=>ctx.open('operations','orders')));
    put(root,div('da-split',el('h2','da-title','海运天气与交期核对'),links),
      txt('从华南沿岸出发。选择实际涉及的海区，可选填计划日期。美国公报时段采用当地时间，标题下方的发布和截止时刻统一为北京时间。'),
      forms,status,note,comparison,txt(canLive?'更新仅请求固定公共海区，不会上传所选日期或任何订单。':'当前是离线快照。点击海区原文核查最新预报，或通过本机服务按需更新。','da-small'));
    draw();
    return {refresh(code){
      if(code&&routes.some(r=>r[0]===code)&&code!==dest){
        dest=code;q('select',route).value=code;
        if(day.value||eta.value)status.textContent='已切换海区，保留原计划日期。请确认日期是否仍适用。';
      }
      draw();
    }};
  }
  g.DNSMarine={mount,health,weatherFacts};
})(window);

