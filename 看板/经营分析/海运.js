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
  function mergeSea(before,update){
    if(!before?.items?.length)return update;
    if(!update?.items?.length)return before;
    const map=new Map(update.items.map(v=>[v.code,v])),failed=new Set(update.failed||[]);
    for(const row of before.items){
      const next=map.get(row.code);
      if(!next||!Number.isFinite(Date.parse(next.issued))||Date.parse(row.issued)>Date.parse(next.issued)){
        map.set(row.code,{...row,retained:true});failed.add(row.code);
      }
    }
    return {...update,items:Array.from(map.values()),failed:[...failed]};
  }
  function seaView(root,ctx,extras){
    let data=ctx.payload.marine,dest='PZZ655';
    const routes=[['PZZ655','美西 · 洛杉矶近海'],['PZZ530','美西 · 旧金山湾北部'],['ANZ338','美东 · 纽约港'],['EGRR','欧洲方向 · 东北大西洋'],['RJTD','日本方向 · 横滨海区']];
    const route=select('目的海域',routes,dest,v=>{dest=v;draw()});
    const day=el('input','da-input');day.type='date';day.setAttribute('aria-label','计划离港日（北京时间）');
    const eta=el('input','da-input');eta.type='date';eta.setAttribute('aria-label','计划抵达日（北京时间）');
    const dates=div('da-filters wx-dates',put(el('label','da-field'),el('span','','计划离港日'),day),put(el('label','da-field'),el('span','','计划抵达日'),eta));
    const forms=div('da-filters wx-route',route,dates);
    const status=txt('','da-small');status.setAttribute('role','status');const comparison=div('da-marine-pair'),note=div('da-stack');
    const clear=btn('重置日期',()=>{day.value='';eta.value='';if(status.textContent.includes('保留原计划日期'))status.textContent='';draw()});dates.append(clear);
    if(extras)foldDates(forms,dates,'填写离港与抵达日',[day,eta]);
    const links=div('da-row'),canLive=location.protocol==='http:'&&location.hostname==='127.0.0.1';
    const refresh=btn('更新官方公报',async()=>{
      if(refresh.disabled)return;
      refresh.disabled=true;status.textContent='正在核对六份官方公报…';
      try{
        const res=await fetch('/api/marine',{method:'POST',headers:{'Content-Type':'application/json','X-DNS-Panel':'1'},body:'{}',signal:AbortSignal.timeout(50000)});
        if(!res.ok)throw Error();
        const next=await res.json();if(next.schema!==1||!next.items?.length)throw Error();
        data=mergeSea(data,next);ctx.payload.marine=data;draw();status.textContent=data.failed?.length?'部分海区更新失败，已在相应海区标注。':'已核对最新返回。各海区有效期按报头显示。';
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
      if(extras)extras(start,finish,day.value,eta.value,dest);
      if(day.value&&eta.value){
        const days=Math.round((Date.parse(eta.value)-Date.parse(day.value))/86400000);
        note.append(txt(days<0?'计划抵达日早于离港日，请核对日期。':'计划在途 '+days+' 个自然日。天气公报覆盖时间有限，中途需按船公司更新复核。',days<0?'da-alert':'da-note'));
      }
      note.append(txt('复核顺序　先查订舱与截关时间，再向船代核实泊位、装卸和船期。海域警示无法单独推定封港或延误天数。此处供业务跟进，不用于航行决策。'));
    }
    day.addEventListener('change',draw);eta.addEventListener('change',draw);
    if(canLive)links.append(refresh);
    links.append(btn('核算订单与在途天数',()=>ctx.open('operations','orders')));
    put(root,div('da-split',el(extras?'h3':'h2',extras?'da-sub':'da-title',extras?'核对两端公报与计划日':'海运天气与交期核对'),links),
      txt('从华南沿岸出发。计划日期和报头用北京时间，公报正文按原时区。'),
      forms,status,...(extras?[extras.host]:[]),note,comparison,txt(canLive?'更新仅请求固定公共海区，不会上传所选日期或任何订单。':'当前是离线快照。点击海区原文核查最新预报，或通过本机服务按需更新。','da-small'));
    draw();
    return {refresh(code){
      if(code&&routes.some(r=>r[0]===code)&&code!==dest){
        dest=code;q('select',route).value=code;
        if(day.value||eta.value)status.textContent='已切换海区，保留原计划日期。请确认日期是否仍适用。';
      }
      draw();
    }};
  }
  // 海运旧版入口可独立工作。新批次额外叠加机场、海况浮标及同期气候，互不代填。


  const {csv,table}=g.DNSWorkbenchUI;
  function foldDates(host,fields,label,dates){
    const trigger=btn(label,()=>{
      fields.hidden=!fields.hidden;trigger.setAttribute('aria-expanded',String(!fields.hidden));
      if(!fields.hidden)dates[0].focus({preventScroll:true});
      sync();
    },'da-button wx-toggle-dates');
    function sync(){
      const shown=dates.filter(x=>x.value).map(x=>x.value.replace('T',' ').slice(5));
      trigger.textContent=fields.hidden?(shown.length?shown.join(' → '):label):'收起计划时间';
    }
    host.insertBefore(trigger,fields);
    function arrange(){
      const compact=g.innerWidth<=700;
      if(!compact){fields.hidden=false;trigger.hidden=true}
      else{trigger.hidden=false;if(!dates.some(e=>e===document.activeElement||e.value))fields.hidden=true}
      trigger.setAttribute('aria-expanded',String(!fields.hidden));sync();
    }
    arrange();
    g.matchMedia?.('(max-width:700px)').addEventListener('change',arrange);
    dates.forEach(e=>e.addEventListener('change',sync));return sync;
  }
  const stamp=s=>dateCN(s).slice(5);
  const monthNow=()=>new Date(Date.now()+8*3600000).getUTCMonth()+1;
  const age=(r,n=Date.now())=>(n-Date.parse(r?.issued))/60000;
  const valid=(v,n,limit)=>!!v&&!v.retained&&age(v,n)>=-5&&age(v,n)<=limit;
  const f=v=>Number.isFinite(v)?String(Number(v.toFixed(2))):'未报';
  const R=(label,val,scale)=>Number.isFinite(val)?label+f(val)+scale:'';
  const opts=o=>Object.entries(o).map(([k,v])=>[k,v.name||v[0]]);
  function flag(x,t){
    if(!x)return [];
    const result=[],s=x.wx||'';
    if(/TS|SQ|FC/.test(s))result.push('雷暴或强对流');
    if(/SN|FZ|PL|GR|GS|IC/.test(s))result.push('冰雪或冻降水');
    if(/FG/.test(s))result.push('雾');
    if(/\+.*(?:RA|SH)/.test(s))result.push('强降雨');
    if(Number.isFinite(x.vis)&&!x.floor&&x.vis<t.visKm)result.push('能见度低于 '+t.visKm+' 公里');
    if(Number.isFinite(x.wind)&&x.wind>=t.windKts)result.push('风速达 '+t.windKts+' 节');
    if(Number.isFinite(x.gust)&&x.gust>=t.gustKts)result.push('阵风达 '+t.gustKts+' 节');
    if(Number.isFinite(x.cloud)&&x.cloud<t.ceilingFt)result.push('低云幕');
    if(x.shear>0)result.push('低空风切变');
    return result;
  }
  function flightText(x){
    if(!x)return '无可核对记录';
    return [R('风速 ',x.wind,' 节'),R('阵风 ',x.gust,' 节'),R(x.floor?'能见度至少约 ':'能见度 ',x.vis,' 公里'),
      R('云幕 ',x.cloud,' 英尺'),x.wx?'天气码 '+x.wx:''].filter(Boolean).join('，')||'该时段未单列这些要素';
  }
  function airRisk(row,t,planned,now=Date.now()){
    const a=row?.taf,o=row?.obs;
    const start=Date.parse(a?.validFrom),end=Date.parse(a?.validTo);
    const obs=valid(o,now,t.validMinsObs);
    const reasons=[];
    let reason='';
    if(!a||a.cancelled)reason='预报缺失或已取消';
    else if(a.retained)reason='未能更新预报';
    else if(!Number.isFinite(start)||!(end>start)||!Number.isFinite(age(a,now))||age(a,now)<-5)reason='预报时间待核';
    else if(end<=now||age(a,now)>t.validHoursTafIssue*60)reason='预报已过复核时限';
    else if(planned&&planned<now-5*60000)reason='所选时刻已经过去';
    else if(planned&&(planned<start||planned>=end))reason='预报未覆盖交接时刻';
    else if(!a.groups?.length)reason='预报无分时资料';
    const groups=reason?[]:a.groups.filter(v=>planned?(Date.parse(v.start)<=planned&&planned<Date.parse(v.end)):Date.parse(v.end)>now);
    if(!reason&&!groups.length)reason='所选时段缺预报组';
    const from=(x,d)=>{for(const r of flag(x,t))reasons.push([r,d])};
    if(!reason)for(const x of groups)from(x,'预报');
    if(obs&&!planned)from(o,'观测');
    return {obs,groups,reason,risks:[...new Set(reasons.map(x=>x[0]))],obsRisks:obs?flag(o,t):[]};
  }
  const difference=(a,b)=>a&&b&&a!==b;
  const months=Array.from({length:12},(_,i)=>[String(i+1),i+1+' 月']);
  const metricLabel=t=>({
    wind:'日内最大风速 ≥ '+t.windMs+' 米/秒',wave:'有效浪高 ≥ '+t.waveM+' 米',
    visibility:'日平均能见度 < '+t.visKm+' 公里',rain:'24 小时降水 ≥ '+t.rainMm+' 毫米',
    thunder:'报有雷暴',fog:'报有雾',snow:'报有雪或冰粒',heat:'日最高温 ≥ '+(t.heatC??35)+' ℃',cold:'日最低温 ≤ '+(t.coldC??0)+' ℃'
  });
  const F=(a)=>Number.isFinite(a?.[3])?a[3].toFixed(1)+'%':'样本不足';
  const spanText=d=>d.historic.first+'—'+d.historic.last+' 年';
  const stName=(d,k)=>d.airports[k]?d.airports[k].name+'机场':d.coasts[k]?.[0]||d.buoys[k]?.name||k;
  const trackMap={ZGSZ:'PRD',ZGGG:'PRD',VHHH:'PRD',WAGL:'PRD',RJAA:'KANTO',YOKO:'KANTO'};
  function pointFact(d,k,m){
    const a=d.tracks[k][m-1],count=d.historic.last-d.historic.first+1;
    return d.trackPoints[k][0]+' '+m+' 月，'+count+' 年中有 '+a.years.length+' 年出现热带风暴及以上中心进入 '+d.thresholds.trackKm+' 公里范围，累计 '+a.events+' 个系统。';
  }
  function climateFact(d,k,m,key){
    const a=d.climate[k]?.[key]?.[m-1],label=metricLabel(d.thresholds)[key];
    return stName(d,k)+' '+m+' 月'+label+'的记录'+(Number.isFinite(a?.[3])?'占 '+F(a)+'（'+a[0]+' / '+a[1]+' 个有效日，'+a[2]+' 个合格年份）。':'不足，合格年份 '+(a?.[2]||0)+' 个，不报频率。');
  }
  function historicalCheck(d,k,key){
    const row=d.backtest?.[k]?.[key],last=d.historic.last;
    if(!row)return last+' 年同月回测的可比月份不足 9 个，暂不评估季节规律的参考效果。';
    return '用 '+d.historic.first+'—'+(last-1)+' 年估计 '+last+' 年的 '+row.months+' 个可比月份，同月比例的平均绝对误差为 '+row.season.toFixed(2)+' 个百分点，全年固定比例为 '+row.flat.toFixed(2)+' 个百分点。'+(row.season<row.flat?'同月参考在这次回测中误差较小。':'同月参考未优于全年固定比例，排期时避免单靠月份判断。');
  }
  function hkFact(d,m){
    const a=d.normal;
    return '香港天文台 '+a.from+'—'+a.to+' 年常值显示，'+m+' 月强烈季候风信号平均有 '+f(a.monsoon[m-1])+' 天，月雨量 '+f(a.rain[m-1])+' 毫米。';
  }
  function warningTitle(text){
    const words=[];
    if(/风暴|STORM WARNING/.test(text))words.push('风暴警告');
    if(/GALE WARNING/.test(text))words.push('烈风警告');
    if(/GALE WATCH/.test(text))words.push('烈风监视');
    if(/SMALL CRAFT ADVISORY/.test(text))words.push('小型船只提示');
    if(/烈风/.test(text))words.push('分区烈风');
    if(/强风/.test(text))words.push('分区强风');
    if(/雷暴|THUNDERSTORM/.test(text))words.push('雷暴提示');
    return words.join('、')||'分区警示';
  }
  function routeSummary(z,now,dt){
    const s=health(z,now);
    if(s!=='报头有效期内')return s;
    const epoch=dt&&Date.parse(dt+'T00:00:00+08:00');
    if(dt&&(epoch>=Date.parse(z.expires)||epoch+86400000<=Date.parse(z.issued)))return '计划日期在公报范围外';
    if(dt&&epoch+86400000<=now)return '计划日期已过';
    if(z.warnings)return '公报列有'+warningTitle(z.warnings)+'，请核时段';
    return '有效时段内，仍需核对船期';
  }
  function routeKey(d,code){
    return Object.keys(d.buoys).find(k=>d.buoys[k].route===code)||Object.keys(d.coasts).find(k=>d.coasts[k][1]===code);
  }
  function takeoff(t){
    return '能见度低于 '+t.visKm+' 公里、云幕低于 '+t.ceilingFt+' 英尺、风速达到 '+t.windKts+' 节、阵风达到 '+t.gustKts+' 节，或报有低空风切变、雾、冰雪、强降雨及雷暴等情况时，建议复核交接。阈值供业务筛查，不能代替机场运行标准。';
  }
  function scopeLink(d,k){
    const z=d.historic.stations[k];
    return z?.source?anchor('核对 '+z.year+' 年原件 ↗',z.source):null;
  }
  function hourView(x){
    const change={BASE:'主时段',TEMPO:'短时变化',BECMG:'逐渐变化',FM:'从该时刻起',PROB:'概率组',PROB30:'概率 30%',PROB40:'概率 40%'};
    return (change[x.change]||x.change)+(Number.isFinite(x.chance)?' '+x.chance+'%':'')+'　'+stamp(x.start)+' 至 '+stamp(x.end);
  }
  function normalSeason(d,code,month){
    const key=d.buoys[code]?'wave':'wind';
    return climateFact(d,code,month,key);
  }
  function fmtAsk(d,k,m,key){
    const phrase={wind:'大风',wave:'浪高',rain:'降水',thunder:'雷暴',fog:'雾日',snow:'降雪',visibility:'能见度',heat:'高温天气',cold:'低温天气'};
    return (d.buoys[k]?d.buoys[k].name+'浮标':stName(d,k))+'历年'+m+'月'+phrase[key]+'有哪些物流风险？'
  }
  function askBtn(ctx,prompt){return btn('问这组天气',()=>ctx.ask('weather',prompt),'da-link')}
  function weatherSignal(d,now){
    const a=d.warnings;
    if(!valid(a,now,d.thresholds.validMinsAlert))return '香港预警快照已过复核时限，请查天文台原报。';
    const relevant=a.items.filter(x=>!x.end||Date.parse(x.end)>now).filter(x=>/台风|热带|气旋|季候风|雷暴|暴雨|水浸|山泥|强风|风暴|风球|火灾|酷热|寒冷|霜冻/.test(x.label));
    return (relevant.length?relevant.map(x=>[x.type,x.label].filter(Boolean).join('')).join('、'):'快照未列热带气旋、强风或暴雨等相关信号')+'。采集于 '+dateCN(a.received)+'，仍需复核更新。';
  }
  function seaExtras(ctx,showSeason){
    const d=ctx.payload.weather;
    const repaint=(start,finish,day,eta,dest)=>{
      const now=Date.now(),k=routeKey(d,dest),host=repaint.host;
      const board=div('wx-legs');
      for(const [label,row,date] of [['华南沿岸',start,day],[finish?.area||'目的海域',finish,eta]]){
        const state=routeSummary(row,now,date),att=state!=='有效时段内，仍需核对船期';
        board.append(div('wx-leg',el('span','wx-key',label),el('strong',att?'wx-warn':'',state),
          txt(row?.expires?'报头截止 '+dateCN(row.expires)+' 北京时间':'无统一截止时刻，仅供回看','da-small')));
      }
      host.replaceChildren(board);
      const issue=[start,finish].some((r,i)=>health(r,now)!=='报头有效期内'||r.warnings||routeSummary(r,now,i?eta:day).includes('范围外'));
      if(issue)host.append(txt('发货前先让船代核对警示生效时段、截关与泊位。远期到港日要靠近抵达时再查。','wx-action'));
      const z=d.buoys[k],m=eta?Number(eta.slice(5,7)):monthNow();
      if(z){
        const p=z.latest,tt=d.thresholds.validMinsBuoy;
        const cells=[['wave','有效浪高',' 米'],['wind','风速',' 米/秒']].map(([a,name,u])=>{
          const v=p?.[a];
          return !p?.retained&&valid(v,now,tt)?name+' '+f(v.value)+u+'（'+stamp(v.issued)+'）':name+'待更新';
        });
        host.append(div('wx-shelf',div('wx-flow',el('strong','','浮标 '+k+' · '+z.name),txt(cells.join('，')+'。时间为北京时间。','da-body'),txt(z.location+'。单点实况，不推断到港时海况。','da-small')),
          anchor('查看浮标观测 ↗','https://www.ndbc.noaa.gov/station_page.php?station='+k)));
      }
      if(k)host.append(div('wx-shelf',div('wx-flow',el('strong','',m+' 月历史参考'),txt(normalSeason(d,k,m)+' '+spanText(d)+'，不据此判断本次是否延误。','da-body')),
        btn('看全年分布',()=>showSeason(k,m))));
      const h=d.hk,meta=div('wx-flow',txt(weatherSignal(d,now),'da-body'),anchor('香港天文台预警原报 ↗','https://www.hko.gov.hk/sc/wxinfo/warning/warnc.htm'));
      if(h){
        const special=day?h.days.filter(r=>r[0]===day):h.days;
        const stale=!valid(h,now,24*60);
        meta.append(txt('香港陆地预报发布于 '+dateCN(h.issued)+'。'+(stale?'本版已过复核时限，只供回看。':'只用于评估香港方向交仓和短驳，不能替代深圳港区或海面天气。')));
        if(!special.length)meta.append(txt('计划离港日未在九天预报中单列。'));
        else meta.append(table(['香港日期','风向风力','天气','显著雨概率'],special,'香港陆地预报')),
        meta.append(anchor('九天预报数据 ↗',h.url));
      }
      host.append(summary('香港预警与陆地短驳天气',meta));
    };
    repaint.host=div('wx-flow');return repaint;
  }
  function airportView(root,ctx,showSeason){
    const d=ctx.payload.weather,t=d.thresholds,all=Object.entries(d.airports);
    const pair=['ZGSZ','KLAX'],dates=[],choices=[],heads=div('wx-ports'),times=div('wx-ports wx-timing'),layout=div('wx-airfacts'),warning=txt('','da-alert');
    const label=k=>d.airports[k].name+' · '+d.airports[k].iata;
    function buildSide(i){
      const left=i===0;
      const control=select(left?'起飞机场':'抵达机场',all.map(([k])=>[k,label(k)]),pair[i],v=>{pair[i]=v;paint()},left?'wx-origin':'wx-destination');
      const field=el('input','da-input');field.type='datetime-local';field.setAttribute('aria-label',left?'计划起飞时刻（北京时间）':'计划抵达时刻（北京时间）');field.addEventListener('change',paint);
      dates.push(field);choices.push(q('select',control));
      times.append(put(el('label','da-field'),el('span','',left?'计划起飞 · 北京时间':'计划抵达 · 北京时间'),field));
      return control;
    }
    heads.append(buildSide(0),buildSide(1));
    const clear=btn('清空时刻',()=>{dates.forEach(x=>x.value='');syncTimes();paint()});
    const options=div('wx-controls',heads,times,clear);
    const syncTimes=foldDates(options,times,'填写起降时刻',dates);
    const tips=div('wx-flow',txt(takeoff(t)),txt('预报中的短时变化、渐变和概率组可能与主时段重叠。本页并列提示可能情况，不合并成确定天气。若交接临近，应再向货代核对承运人、航班和机场动态。'),
      txt('航空实况和机场预报来自美国国家气象局航空天气中心。风用节，能见度由英里换算为公里。空白字段不代表天气正常。'),
      anchor('航空天气中心资料说明 ↗',d.sources.airport));
    function row(i,time){
      const code=pair[i],item=d.airports[code],v=airRisk(item,t,time),obs=item.obs,taf=item.taf;
      const risk=v.reason||v.risks.join('、')||'已查时段未见所列复核信号';
      const node=div('wx-leg wx-flow',div('da-split',el('h3','da-sub',label(code)),el('span','wx-key',code)),
        el('strong',v.reason||v.risks.length?'wx-warn':'wx-ok',risk));
      node.append(txt(v.reason?'请查更新后的机场预报，暂不据此安排衔接。':v.risks.length?'向货代核对截货、地面装卸和改配舱位，确认后再承诺交期。':'仍需核对实际航班、转运时间和货站安排。','da-body'));
      if(taf){
        node.append(txt('预报 '+stamp(taf.issued)+' 发布，覆盖 '+stamp(taf.validFrom)+' 至 '+stamp(taf.validTo)+'。','da-small'));
        if(!v.reason){
          const hit=v.groups.filter(x=>flag(x,t).length),target=hit.length?hit:v.groups.slice(0,1);
          for(const x of target.slice(0,3))node.append(div('wx-period',el('b','',hourView(x)),txt(flightText(x)+'。','da-body')));
          if(hit.length>3)node.append(txt('另有 '+(hit.length-3)+' 个预报组，请展开原报。'));
        }
      }
      if(obs)node.append(div('wx-period',el('b','',v.obs?'实况观测 · '+stamp(obs.issued):'实况已过复核时限 · '+stamp(obs.issued)),
          txt(v.obs?flightText(obs)+'。':'旧报不作当前判断。','da-body')));
      else node.append(txt('实况资料缺失，可直接核对机场原报。'));
      const raw=div('wx-flow');
      if(taf){raw.append(txt('机场预报原文，时刻为 UTC。','da-small'),el('code','wx-raw',taf.raw));
        for(const x of taf.groups)raw.append(txt(hourView(x)+'　'+flightText(x),'da-small'));
        raw.append(anchor('核对 TAF ↗',taf.url))}
      if(obs)raw.append(txt('实况原文，时刻为 UTC。','da-small'),el('code','wx-raw',obs.raw),anchor('核对 METAR ↗',obs.url));
      node.append(summary('查看原报与全部预报组',raw),btn('看本站月度规律',()=>showSeason(code,time?new Date(time+8*3600000).getUTCMonth()+1:monthNow())));
      return node;
    }
    function paint(){
      const at=dates.map(x=>x.value?Date.parse(x.value+':00+08:00'):null);
      const err=pair[0]===pair[1]?'起飞与抵达机场相同，请检查选择。':at[0]&&at[1]&&at[1]<at[0]?'计划抵达早于起飞，请核对跨日与时区。':'';
      warning.hidden=!err;warning.textContent=err;layout.replaceChildren();
      if(err){bottom.replaceChildren();return}
      layout.append(row(0,at[0]),row(1,at[1]));
      const prompt=label(pair[0])+' 到 '+label(pair[1])+' 的空运天气需要复核什么？';
      const keep=div('da-row',at.some(Boolean)?btn('问两地完整预报（不带计划时刻）',()=>ctx.ask('weather',prompt),'da-link'):askBtn(ctx,prompt),
        btn('核算在途天数',()=>ctx.open('operations','orders')));
      bottom.replaceChildren(keep,summary('筛查阈值、时区与使用边界',tips));
    }
    const bottom=div('wx-flow');
    root.append(el('h3','da-sub','核对起降机场与转运时刻'),
      txt('填写北京时间可筛选预报时段。两端天气无法代表整条航路。'),options,warning,layout,bottom);
    paint();
    return {set(k,end){
      if(k&&d.airports[k]){
        const side=end||d.airports[k].area==='出发'?0:1;
        pair[side]=k;
        if(!end&&pair[1-side]===k)pair[1-side]=side?'ZGSZ':'KLAX';
        if(end&&d.airports[end])pair[1]=end;
        choices.forEach((e,i)=>e.value=pair[i]);dates.forEach(e=>e.value='');syncTimes();
      }paint()
    },paint};
  }


  function seasonView(root,ctx){
    const d=ctx.payload.weather,t=d.thresholds,labels=metricLabel(t),first=d.historic.first,last=d.historic.last;
    const entries=[...Object.keys(d.airports),...Object.keys(d.coasts),...Object.keys(d.buoys)];
    let st='ZGSZ',m=monthNow(),key='wind',point='PRD';
    const group=select('历史观测点',entries.map(k=>[k,stName(d,k)+' · '+(d.airports[k]?.iata||k)]),st,v=>set(v,null),'wx-station');
    const month=select('月份',months,String(m),v=>{m=+v;paint()},'wx-month');
    const criterion=select('关注要素',[],key,v=>{key=v;paint()},'wx-metric');
    const toolbar=div('da-filters wx-select',group,month,criterion,btn('导出本站月表',download));
    const result=div('wx-flow');result.setAttribute('aria-live','polite');
    const stormSelect=select('区域参考点',opts(d.trackPoints),point,v=>{point=v;drawStorm()},'wx-track');
    const storms=div('wx-flow'),stormSection=div('wx-cyclone',div('da-split',el('h3','da-sub','西北太平洋热带气旋'),stormSelect),storms);
    const years=a=>Array.from({length:last-first+1},(_,i)=>a[6]&(1<<i)?i+first:null).filter(Boolean).join('、')||'无';
    function download(){
      const rows=[['站点','站号','基线','UTC 月份','要素','触发日数','合格月有效日数','合格年数','有效日占比（%）','全部有效日数','全部日历天数','合格年份','原始资料']];
      for(const [name,values]of Object.entries(d.climate[st]))values.forEach((a,i)=>rows.push([stName(d,st),st,spanText(d),i+1,labels[name],a[0],a[1],a[2],a[3],a[4],a[5],years(a),d.buoys[st]?d.sources.buoy:d.sources.station]));
      csv('物流气象_'+st+'_'+first+'-'+last,rows);
    }
    function overview(list,format,title){
      const graph=div('wx-months');graph.setAttribute('role','group');graph.setAttribute('aria-label',title);
      const max=Math.max(.1,...list.filter(Number.isFinite));
      list.forEach((n,i)=>{
        const b=btn('',()=>{m=i+1;q('select',month).value=String(m);paint();q('.wx-months button[aria-pressed="true"]',result)?.focus({preventScroll:true})},'wx-month');
        b.setAttribute('aria-label',(i+1)+' 月 '+title+' '+format(n));b.setAttribute('aria-pressed',String(i+1===m));
        const bar=el('i','');bar.style.height=Number.isFinite(n)?n*100/max+'%':'0%';
        b.classList.toggle('wx-blank',!Number.isFinite(n));
        put(b,el('b','',format(n)),div('wx-track',bar),el('span','',i+1+'月'));graph.append(b);
      });
      return graph;
    }
    function drawStorm(){
      const a=d.tracks[point],r=a[m-1],meta=d.trackPoints[point];
      const extra=div('wx-flow',txt('参考点位于北纬 '+meta[1]+'°、东经 '+meta[2]+'°。按日本气象厅复盘轨迹的 UTC 时间计，只取热带风暴、强热带风暴、台风或热带风暴以上等级的中心。范围只用于区域筛查。'),
        txt('每一系统每月每区只计一次。气旋可跨月或跨区，不能将各月各区相加作为全年不同气旋数。只核对原始观测时刻，轨迹点之间不插值。经过附近不代表登陆、停航或误期。'));
      if(r.years.length)extra.append(txt('出现年份 '+r.years.join('、')+'。'),table(['气旋','最近点日期 UTC','距参考点'],r.last.map(x=>[x[1]+' '+x[0],x[2],x[3]+' 公里']),'最近三次接近记录'));
      extra.append(anchor('日本气象厅 · 气旋历史路径 ↗',d.sources.track));
      const call=btn('问本月气旋记录',()=>ctx.ask('weather',meta[0]+'历年'+m+'月有哪些热带气旋风险？'),'da-link');
      storms.replaceChildren(txt(pointFact(d,point,m)+' 历年记录不能视为下一次出运的发生概率。','da-body'),
         overview(a.map(item=>item.years.length),v=>v+' 年','曾有气旋进入的年份数'),div('da-split',txt('每月显示有气旋中心进入的年份数，统计期为 '+spanText(d)+'。','da-small'),call),summary('查看参考点、最近气旋和统计限制',extra));
    }
    function paint(){
      const values=d.climate[st][key],a=values[m-1],season=values.map(v=>v[3]);
      const max=Math.max(...season.filter(Number.isFinite));
      const peaks=season.map((x,i)=>x===max?i+1:0).filter(Boolean);
      const caption=labels[key],title=stName(d,st)+' · '+m+' 月';
      const main=div('wx-hero',div('wx-flow',el('h3','da-sub',title),txt(caption,'da-body')),
         div('wx-ratio',el('strong','',F(a)),txt(Number.isFinite(a[3])?a[0]+' / '+a[1]+' 个有效日，'+a[2]+' 年合格':'只有 '+a[2]+' 个合格年份，暂不计算比例','da-small')));
      const summaryText=max>0?'该时段内，'+peaks.join('、')+' 月的触发日占比最高，达 '+max.toFixed(1)+'%。':max===0?'所有可用月份均未观察到触发，仍需留意短时变化和漏报。':'没有月份达到最低覆盖标准。';
      const actions={heat:'核对电池类货物的存放温度要求，缩短露天等候时间。站外温度不能替代箱内实测。',cold:'核对低温保护、结露和交接验收要求。站外温度不能替代箱内实测。',wind:'先向货代确认装卸限制、截货时间与备用交仓窗口。',wave:'核对船公司跳港通知、泊位和免堆期，留意集装箱滞港成本。',visibility:'核对机场动态及中转衔接，提早确认改配舱位。',rain:'检查装卸防雨、纸箱防潮与到货验收留证。',thunder:'留意临时地面作业限制，核对截货与装卸窗口。',fog:'临近出发时查能见度、机场流量或引航状态。',snow:'复核除冰、地面转运和中转仓的防冻安排。'};
      const notes=div('wx-flow',
        txt(spanText(d)+'，以 UTC 自然日归属。每年同月有效日达到 '+Math.round(t.goodMonthCoverage*100)+'% 才入样，至少 '+t.minYears+' 个合格年才显示比例。分子是满足阈值的有效日，分母是所有合格年份该月的有效日。'),
        txt('本月完整日历 '+a[5]+' 天，各年合计可用 '+a[4]+' 天。计入比例的年份为 '+years(a)+'。'),
        txt(d.buoys[st]?d.buoys[st].location+'。每天至少有 '+t.validHoursBuoy+' 个不同时次的小时记录，按要素分别校验。有效浪高反映较高三分之一波浪的平均，不是最大单浪。':(d.coasts[st]?.[4]?d.coasts[st][4]+'。':'')+'以 NOAA SSODv2 日值为依据。日平均能见度不能代表起降时刻。降水只取能确定 24 小时累计的编码。天气现象只统计报有记录的日子，无报告不能排除短时天气。'),
        txt('历史比例描述样本的季节性，不能直接换算成航班取消率、封港率或预计延误天数。'),
        anchor(d.buoys[st]?'NOAA 浮标指标说明 ↗':'NOAA 陆站日值说明 ↗',d.buoys[st]?d.sources.buoy:d.sources.station));
      const src=d.historic.stations[st]?.source;
      if(src){
        const yr=d.historic.stations[st].year;
        const refs=div('da-row');
        for(let y=first;y<=last;y++){const link=d.buoys[st]?src.replace('h'+yr+'.txt.gz','h'+y+'.txt.gz'):src.replace('/'+yr+'/csv/','/'+y+'/csv/').replace('_'+yr+'.csv','_'+y+'.csv');refs.append(anchor(y+' 年',link))}
        notes.append(refs);
      }
      const benchmark=d.backtest?.[st]?.[key];
      const validation=div('wx-flow',txt(historicalCheck(d,st,key),'da-body'));
      if(benchmark)validation.append(txt('只用留出年以前的数据。逐月对比实际触发日比例，以当月有效天数加权。表中数值只保留两位小数。回测考察天气频率，不能用于估计货损或延误概率。'),
        table(['月份','实际触发日','实际比例','同月参考','全年固定比例'],benchmark.records.map(([k,h,n,p,s])=>[k+' 月',h+' / '+n,(100*h/n).toFixed(2)+'%',p.toFixed(2)+'%',s.toFixed(2)+'%']),'留出年逐月回测'));
      const all=table(['要素','触发日 / 有效日','合格年数','有效日占比'],Object.entries(d.climate[st]).map(([k,v])=>[labels[k],v[m-1][0]+' / '+v[m-1][1],v[m-1][2],F(v[m-1])]),title+'各项天气记录');
      result.replaceChildren(main,overview(season,v=>Number.isFinite(v)?v.toFixed(1)+'%':'—',caption),
        div('da-split',txt(summaryText+(Number.isFinite(a[3])?actions[key]:''),'da-body'),askBtn(ctx,fmtAsk(d,st,m,key))),
        txt(spanText(d)+'。点击月份查看分子与分母。“—”表示样本不足。各项天气可以发生在同一天，请勿合计。','da-small'),
        summary('同月其他要素、有效年与原件',div('wx-flow',all,notes)),
        summary('季节规律回测 · '+(benchmark?(benchmark.season<benchmark.flat?'同月参考误差较小':'同月参考未优于全年比例'):'可比月份不足'),validation));
      drawStorm();
      const n=d.normal;const facts=div('wx-flow',txt(hkFact(d,m)+' 香港信号适用于香港，本组常值与上方十年样本独立。','da-body'),
        table(['香港长期参考','月均值'],[['3 号及以上热带气旋警告',n.t3[m-1]],['8 号及以上热带气旋警告',n.t8[m-1]],['强烈季候风信号',n.monsoon[m-1]],['日雨量 ≥ 25 毫米',n.rain25[m-1]],['天文台雷暴',n.thunder[m-1]],['天文台大雾',n.fog[m-1]]].map(([k,v])=>[k,Number.isFinite(v)?v.toFixed(2)+' 天':'原表为短横线']),'香港天文台气候常值'),
        anchor('香港天文台 · 官方气候常值 ↗',n.url));
      reference.replaceChildren(summary('香港 '+m+' 月季候风、气旋信号与降雨常值',facts));
    }
    function set(k,index,metric,area){
      if(k&&d.climate[k])st=k;
      if(index>=1&&index<=12)m=Number(index);
      point=area&&d.tracks[area]?area:trackMap[st]||point;
      q('select',group).value=st;q('select',month).value=String(m);q('select',stormSelect).value=point;
      const input=q('select',criterion);input.replaceChildren();
      for(const id of Object.keys(d.climate[st]))input.add(new Option(labels[id],id));
      key=metric&&d.climate[st][metric]?metric:d.buoys[st]?'wave':'wind';
      input.value=key;paint();
    }
    const reference=div('wx-flow');
    root.append(div('da-split',el('h3','da-sub','跨年度看同月出货风险'),txt(spanText(d)+' · 仅用完整年份','da-small')),
      toolbar,result,stormSection,reference);
    set(st,m);
    return {set};
  }


  function answer(question,ctx,prior,now=Date.now()){
    const d=ctx?.payload?.weather;if(d?.schema!==1)return null;
    const query=String(question||'').normalize('NFKC').trim()
      .replace(/(十二|十一|十|[一二三四五六七八九])月/g,(_,a)=>(['','一','二','三','四','五','六','七','八','九','十','十一','十二'].indexOf(a))+'月'),t=d.thresholds;
    if(/航空货运需求|航空运价|空运价格|空运报价|机场吞吐|IATA|\bCTK\b|吨公里|销量|销售额|中间价|美元指数|关税|铜价|油价|汇率|市占率|(?:月|年|季)报|利率|库存|股价|财报|招工|薪酬|岗位|开票|采购订单|合同金额/i.test(query))return null;
    const byAirport={ZGSZ:/深圳|宝安|\b(?:ZGSZ|SZX)\b/i,VHHH:/香港|赤鱲角|\b(?:VHHH|HKG)\b/i,ZGGG:/广州|白云|\b(?:ZGGG|CAN)\b/i,
      KLAX:/洛杉矶|\b(?:KLAX|LAX)\b/i,KSFO:/旧金山|三藩市|\b(?:KSFO|SFO)\b/i,KJFK:/纽约|肯尼迪|\b(?:KJFK|JFK)\b/i,
      EDDF:/法兰克福|\b(?:EDDF|FRA)\b/i,EHAM:/阿姆斯特丹|史基浦|\b(?:EHAM|AMS)\b/i,EGLL:/希思罗|伦敦|\b(?:EGLL|LHR)\b/i,RJAA:/成田|东京|\b(?:RJAA|NRT)\b/i};
    const bySea={'46025':/圣莫尼卡|洛杉矶|长滩|46025/,'46026':/旧金山|三藩市|46026/,'44065':/纽约|44065/,
      WAGL:/横澜岛|华南沿岸|珠江口|华南外海/,HOEK:/荷兰角|鹿特丹/,YOKO:/横滨/};
    const pts={PRD:/华南|深圳|香港|珠江口|横澜岛|广州/,BASHI:/巴士海峡/,SCS:/南海中部|南海区域/,KANTO:/关东近海|横滨|成田|东京/};
    const prev=prior?.group==='weather'&&prior.wx?prior.wx:null;
    function matches(o){return Object.keys(o).filter(k=>o[k].test(query)).sort((a,b)=>query.search(o[a])-query.search(o[b]))}
    const named=matches(byAirport),sea=matches(bySea),points=matches(pts);
    const mo=query.match(/(?:^|[^\d])(?:[0]?(1[0-2]|[1-9]))\s*月/),priorMonth=prev?.month;
    const explicitAir=/空运|机场|空港|航班|航空气象|起降|飞机|转机|METAR|\bTAF\b|宝安|白云|肯尼迪|希思罗|成田|\b(?:HKG|SZX|CAN|LAX|JFK|NRT|SFO|FRA|AMS|LHR|ZGSZ|VHHH|ZGGG|KLAX|KJFK|RJAA|KSFO|EDDF|EHAM|EGLL)\b/i.test(query);
    const seasonal=/历年|往年|气候|历史|同期|季节|常年|通常|哪些月份|几月|哪个月|同月|多发|高发|每年|分月|回测/.test(query)||!!mo&&!/日|号|20\d\d年|实时|当前|这次|今天|明天|未来/.test(query);
    const air=explicitAir||(prev?.mode==='air'&&!/海运|海区|港口|浪高|浮标|海况|气旋|季候风|香港预警|风球/.test(query)&&(/呢|天气|风险|雷暴|大风|降水|气象|能见度|气候|上次|换|延误|机场|预报|实况|转机|雷雨|问的|交接|起飞|降落/.test(query)||named.length>0));
    const area=/台风|热带气旋|热带风暴|气旋|路径|巴士海峡|南海中部|关东近海/.test(query);
    const isBuoy=/浮标|外海实况|近海实况|海浪实况/.test(query);
    const isHko=/香港.*(?:预警|警告|暴雨|季候风|风球|台风信号|气旋信号|九天|降水|短驳)|(?:香港|华南)陆地/.test(query);
    const month=mo?Number(mo[1]):priorMonth||monthNow();
    const unsupported=/新加坡|芝加哥|匹兹堡|巴黎|戴高乐|曼谷|西雅图|釜山|汉堡|仁川|羽田|奥克兰|多伦多|温哥华|迪拜|雅加达|悉尼|东莞|上海|浦东|北京首都|新泽西|纽瓦克|拉瓜迪亚|大阪|慕尼黑|马德里|米兰|通州|首尔|樟宜|关西|厦门|珠海|天津|杭州|武汉|青岛|成都/.test(query);
    const detail=/气象|气候|天气|大风|强风|气旋|浓雾|风浪|台风|物流风险|气候风险|机场风险|航运风险|能见度|雷暴|降雨|暴雨|风速|海况|浪高|季候风|浮标|雾日|降雪|风球|雷雨|风暴|雷电|季节风险|霜冻|高温|低温|降水|降雨|低云/.test(query);
    const explicitSea=/海运|船|海况|港口|海区|外海|航路|靠港|海浪|浪高|港内|海风|码头|洋面|海域|离港/.test(query);
    if(!(air||isBuoy||isHko||area||seasonal&&(detail||!!prev)||prev&&/接着|呢|同样|换成|改为|相比|回测|误差|可靠吗|准不准|准确/.test(query)))return null;
    function ret(title,facts,refs,mode,wx,stop=false){
      return {title,facts,refs,stop,context:{group:'weather',wx},action:['marine',mode,wx.mode==='season'?'查看相应月度规律':wx.mode==='air'?'打开机场出运核对':'查看海运天气']};
    }
    const cannot=why=>ret('需要指定地点或时段',[why,'可选择已收录的站点和月份，不用相邻城市代答。'],[],air?'air':'season',{mode:air?'air':'season'},true);
    if(/(?:\d{1,}|零)月/.test(query)&&!mo)return cannot('月份应在 1 至 12 之间。');
    if([...query.matchAll(/(?:^|[^\d])(?:[0]?(1[0-2]|[1-9]))\s*月/g)].length>1)return cannot('请一次选择一个月份。全年每月分布可在分月规律中直接比较。');
    if(unsupported||(air&&/港内|海运|码头|港区/.test(query)))return cannot('所问路线含未覆盖地点，或同时涉及海运和空运。请分开查询。');
    if(/超时|晚点多久|延误几天|损失多少|预计.{0,8}延误|延误概率|取消概率|准点率|延期率|是否保证/.test(query))
      return cannot('气象记录不包含承运人的实际延误和损失。需要运输节点、时间戳、航班或船期、原因码与费用记录，才能估计实际影响。');
    if(seasonal||prev?.mode==='season'&&!/今天|实时|明天|实况|当下|现在|最新|短期|预报/.test(query)){
      if(/(?:19|20)\d{2}\s*年/.test(query)&&!/历年|同期|常年/.test(query))return cannot('这里提供多年同月统计。指定某年某日需要单独核对当天观测，不用多年频率代答。');
      const k=explicitAir?named[0]:sea[0]||named[0]||prev?.station;
      if(!named.length&&!sea.length&&!points.length&&!prev?.station&&!prev?.point&&!prev?.airports)return cannot('目前没有确认要查询的气象站点。请写清具体机场、浮标、沿岸站或气旋参考点。');
      const byDate=/(?:上个月|上月|下个月|下月|今年|明年|去年|前两年|最近[一二三四五六七八九十\d]+年)/.test(query);
      if(byDate&&!/历年|通常|常年|多年/.test(query))return cannot('这里按多年同月统计，不能以一段气候基线代替指定年份的实况或未来预报。');
      if(/香港/.test(query)&&/风球|气旋警告|信号|常值|季候风|香港降雨|香港雨量/.test(query)){
        const idx=month-1;
        return ret('香港 '+month+' 月 · 气候常值',[hkFact(d,month),'8 号及以上信号的月均日数'+(Number.isFinite(d.normal.t8[idx])?'为 '+f(d.normal.t8[idx])+' 天。':'原表为短横线，不填作零。')+'不可推断深圳码头作业。'],[d.normal.source+' · 1991—2020 年'],{tab:'season',st:'WAGL',month,normal:true},{mode:'season',month,station:'WAGL',normal:true});
      }
      if(area||prev?.point&&!k&&!explicitAir){
        const point=points[0]||prev?.point;
        if(!point||(!points.length&&(named.length||sea.length)))return cannot('请明确珠江口、巴士海峡、南海中部或关东近海。');
        const counts=d.tracks[point].map(r=>r.years.length),top=Math.max(...counts),hot=counts.map((v,i)=>v===top?i+1:0).filter(Boolean);
        return ret(d.trackPoints[point][0]+' · 历年气旋接近记录',[pointFact(d,point,month),
          '按出现年份数计，'+hot.join('、')+' 月最多，均为 '+top+' 年。按 UTC 月份统计，同一系统在本区域同月只算一次。',
          '中心距离用于提示复核，不代表登陆、停航或未来发生概率。'],['日本气象厅 RSMC Tokyo · '+spanText(d)+' · 最佳路径'],{tab:'season',st:point==='KANTO'?'YOKO':'WAGL',month,point},{mode:'season',point,month});
      }
      if(!explicitAir&&!explicitSea&&!isBuoy&&!/外海|沿岸|陆站|港|横澜岛/.test(query)&&named.length&&sea.length)return cannot('所问城市有机场和海况资料，请说明机场、港口或浮标。');
      const viaAir=air||(!explicitSea&&!isBuoy&&!/外海|陆站|横澜岛|荷兰角|圣莫尼卡|港口|纽约港|海边/.test(query)&&named.length>0);
      const codes=viaAir?named:sea.length?sea:named;
      if(!codes.length&&prev?.stations&&!/机场|港|海域|站点|码头/.test(query))codes.push(...prev.stations);
      if(!codes.length&&prev?.station&&!/机场|港|海域|站点|码头/.test(query))codes.push(prev.station);
      if(!codes.length&&prev?.airports&&!/机场|港|码头/.test(query))codes.push(...prev.airports);
      if(!codes.length||codes.length>2||explicitSea&&!sea.length&&named.length)return cannot('请明确一个已覆盖的沿岸站、海况浮标或机场，例如纽约港入口浮标、深圳宝安机场。');
      const key=/高温|酷热|炎热/.test(query)?'heat':/严寒|低温|冰点|零度|寒冷/.test(query)?'cold':/浪高|海浪|风浪/.test(query)?'wave':/能见度/.test(query)?'visibility':/雷暴|雷雨|雷电/.test(query)?'thunder':/雾/.test(query)?'fog':/降水|降雨|暴雨/.test(query)?'rain':/降雪|冰雪|雪/.test(query)?'snow':/强风|大风|风速/.test(query)?'wind':prev?.metric||null;
      const facts=[],refs=[];
      for(const code of codes){
        const firstKey=key||(d.buoys[code]?'wave':'wind');
        if(!d.climate[code]?.[firstKey])return cannot('所选站点没有该项观测，请更换有对应记录的浮标或陆站。');
        const series=d.climate[code][firstKey],high=Math.max(...series.map(r=>r[3]).filter(Number.isFinite));
        const best=series.map((x,i)=>x[3]===high?i+1:0).filter(Boolean);
        facts.push(climateFact(d,code,month,firstKey)+(high>0?'一年中 '+best.join('、')+' 月占比最高，为 '+high.toFixed(1)+'%。':''));
        if(!key&&d.airports[code])facts.push(climateFact(d,code,month,'thunder')+climateFact(d,code,month,'fog'));
        if(/回测|误差|可靠吗|准不准|准吗|准确/.test(query))facts.push(historicalCheck(d,code,firstKey));
        refs.push('NOAA '+(d.buoys[code]?'NDBC':'SSODv2')+' · '+code+' · '+spanText(d)+' UTC 自然日');
      }
      facts.push('只计有效日覆盖达到 '+Math.round(100*t.goodMonthCoverage)+'% 的同月，少于 '+t.minYears+' 个合格年份不报频率。历史天气不等于延误概率。');
      return ret(spanText(d)+' · '+month+' 月出运参考',facts,refs,{tab:'season',st:codes[0],month,metric:key},{mode:'season',station:codes[0],stations:[...codes],month,metric:key});
    }
    if(air){
      if(!named.length&&/(?:[\u4e00-\u9fff]{2,6})机场/.test(query)&&!/这个机场|那个机场|该机场|上个机场|刚才的机场/.test(query))return cannot('当前没有确认所问机场，请提供已收录的机场名称或代码。');
      const codes=named.length?named:prev?.airports||prev?.stations?.filter(k=>!!d.airports[k])||[];
      if(named.length===1&&/(?:到|前往|飞往|至|抵达|直飞|飞到)[\u4e00-\u9fffA-Z]{2,12}(?:机场|空港|空运|航班)/i.test(query)&&!/(?:到|抵达)(?:机场|空港)(?:时|后的|后|的)/.test(query))
        return cannot('未能确认两端机场，请分别写明起飞和抵达机场。');
      if(!codes.length||codes.length>2)return cannot('请指定起飞机场或抵达机场，例如深圳宝安、香港国际、法兰克福。');
      if(/(?:后天|下周|下个月|\d{1,2}月\d{1,2}[日号]|\d{4}[-/]\d{1,2}[-/]\d{1,2}|明天|\d+[点时])/.test(query))
        return ret('请核对计划时刻',['所问时刻可能只与部分预报重叠，请在机场面板用北京时间填写起降时间。超出预报覆盖时段时无法判断。'],[],{tab:'air',a:codes[0],b:codes[1]},{mode:'air',airports:codes},true);
      const facts=[],refs=[];
      for(const k of codes){
        const row=d.airports[k],v=airRisk(row,t,null,now);
        if(!row)return cannot('该机场没有有效的资料映射。');
        facts.push(row.name+'（'+k+'）'+(v.reason?' · '+v.reason+'，请重新核实。':'尚未结束的预报组及有效实况'+(v.risks.length?'提示 '+v.risks.join('、')+'。':'未见所列复核信号。')+'预报覆盖 '+dateCN(row.taf.validFrom)+' 至 '+dateCN(row.taf.validTo)+' 北京时间。'));
        if(v.obs)facts.push(row.name+'实况 '+dateCN(row.obs.issued)+' 北京时间，'+flightText(row.obs)+'。');
        else facts.push(row.name+'实况缺失或已过复核时限，不作当前判断。');
        if(row.taf)refs.push('NOAA AWC · '+k+' 机场预报 · 北京时间 '+dateCN(row.taf.issued));
        if(row.obs)refs.push('NOAA AWC · '+k+' 机场实况 · 北京时间 '+dateCN(row.obs.issued));
      }
      facts.push('按站点报文的快照核对。请向货代确认截货时间和改配舱位，机场天气不能直接推断航班延误。');
      return ret('空运天气 · 核对两端交接',facts,refs,{tab:'air',a:codes[0],b:codes[1]},{mode:'air',airports:codes});
    }
    if(isBuoy){
      const k=sea.find(s=>d.buoys[s]);if(!k)return cannot('目前收录圣莫尼卡、旧金山和纽约港入口三支浮标。');
      const item=d.buoys[k],s=item.latest;
      return ret(item.name+' · 浮标 '+k,[...['wave','wind'].map(a=>{
        const r=s?.[a];const title=a==='wave'?'有效浪高':'风速';
        return !s?.retained&&valid(r,now,t.validMinsBuoy)?title+' '+f(r.value)+(a==='wave'?' 米':' 米/秒')+'，北京时间 '+dateCN(r.issued)+'。':title+'暂无有效实况。';
      }),item.location+'，不能代表港池作业条件。'],['NOAA NDBC · '+k],item.route,{mode:'sea',station:k});
    }
    if(area&&!isHko&&!/华南|珠江口|深圳|香港/.test(query))return cannot('本页没有可确认的该海区当前气旋路径，请在航行前核对主管机构的有效公报。');
    if(isHko||area&&/华南|珠江口|深圳|香港/.test(query)){
      return ret('香港预警快照',[weatherSignal(d,now),'此为香港信号，深圳港区及作业安排须另行确认。'],d.warnings?['香港天文台 · '+dateCN(d.warnings.received)]:[],null,{mode:'sea'});
    }
    return null;
  }
  function charge(values){
    const [days,free,rate,other]=values.map(s=>String(s).trim());
    if(!days||!free||!rate||!other)return null;
    if(![days,free].every(x=>/^\d{1,3}$/.test(x))||![rate,other].every(x=>/^\d{1,9}(?:\.\d{1,2})?$/.test(x)))return false;
    const count=Math.max(0,Number(days)-Number(free));
    const total=(count*Math.round(Number(rate)*100)+Math.round(Number(other)*100))/100;
    return {count,total};
  }
  function chargeView(){
    const controls=[],output=txt('','wx-charge-answer');output.setAttribute('aria-live','polite');
    const box=div('wx-flow',txt('只按你填写的一票货物情景试算。天数由你假设，实际费率、免收期和计费起点以合同为准。日期、金额均仅留在本页，不传给问答。'));
    let currency='人民币';
    const form=div('wx-cost-form',select('一种币种',['人民币','美元','港元','欧元','英镑','日元'],currency,v=>{currency=v;show()}));
    for(const [i,name] of ['假定延误天数','剩余免收天数','每天额外费用','一次性额外费用'].entries()){
      const field=el('input','da-input');field.type='text';field.autocomplete='off';field.inputMode=i<2?'numeric':'decimal';
      field.placeholder=i<2?'非负整数':'没有则填 0';field.maxLength=12;field.setAttribute('aria-label',name);
      field.addEventListener('input',show);controls.push(field);
      form.append(put(el('label','da-field'),el('span','',name),field));
    }
    function show(){
      const a=charge(controls.map(f=>f.value));
      output.textContent=a===null?'补全四项后显示预计新增费用。':a===false?'天数须在 0 至 999 之间。金额须为非负数，最多两位小数。':
        '收费 '+a.count+' 天，情景下新增费用 '+a.total.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency+'。';
    }
    show();
    box.append(form,div('da-split',output,btn('清空费用',()=>{controls.forEach(x=>x.value='');show()})),
      txt('新增费用 = 超出免收期的天数 × 每天额外费用 + 一次性额外费用。切换币种只更改计价单位，不换算汇率。未计入罚款和货损。','da-small'));
    return summary('试算延误的额外费用',box);
  }
  function mount(root,ctx){
    const d=ctx.payload.weather;
    if(!d||d.schema!==1||!d.climate||!d.airports||!d.buoys||!d.normal||!d.thresholds||!d.tracks)return seaView(root,ctx);
    const sections={sea:div('wx-flow'),air:div('wx-flow'),season:div('wx-flow')};
    const base=div('wx-console wx-flow'),views=div('wx-switch'),buttons=new Map();
    const header=div('da-split',el('h2','da-title','出运天气与季节风险'),views);
    const status=txt('','da-small');
    const records=div('wx-flow',txt('本版收录 '+Object.keys(d.airports).length+' 座机场、'+Object.keys(d.coasts).length+' 个沿岸站、'+Object.keys(d.buoys).length+' 个海况浮标和 '+ctx.payload.marine.items.length+' 个海区。按业务需要选择实际站点，示例线路不代表公司真实货运路线。'),
      txt('静态看板不会自动更新。当前资料只用于核对出货安排，不能独立判断封港、停航、取消、延误天数或损失金额。计划日期仅在本页使用。'),
      txt('航空实况最多参考 '+d.thresholds.validMinsObs+' 分钟，浮标实况 '+d.thresholds.validMinsBuoy+' 分钟，香港预警摘要 '+d.thresholds.validMinsAlert+' 分钟。机场预报还须位于其报头范围。历史样本按 UTC，业务时刻按北京时间。'));
    const update=()=>{status.textContent='快照采集于 '+dateCN(d.readAt)+' 北京时间。各项另列观测和有效时刻，出运前请复核。'};
    let active='sea',currentAir=null,currentSeason=null;
    function show(tab,pick){
      if(!sections[tab])tab='sea';active=tab;
      for(const [k,pane]of Object.entries(sections)){pane.hidden=k!==tab;buttons.get(k).setAttribute('aria-pressed',String(k===tab))}
      if(tab==='air'){
        if(!currentAir)currentAir=airportView(sections.air,ctx,toMonth);
        if(pick?.a)currentAir.set(pick.a,pick.b);
        else currentAir.paint();
      }
      if(tab==='season'){
        if(!currentSeason)currentSeason=seasonView(sections.season,ctx);
        if(pick)currentSeason.set(pick.st,pick.month,pick.metric,pick.point);
      }
      update();
    }
    function toMonth(st,m){
      show('season',{st,month:m});
      q('#wx-station',base).focus({preventScroll:true});base.scrollIntoView({block:'start'});
    }
    for(const [mode,name]of [['sea','海运出货'],['air','空运交接'],['season','分月规律']]){
      const b=btn(name,()=>{show(mode);if(mode==='sea')sea.refresh()});
      b.dataset.wx=mode;buttons.set(mode,b);views.append(b);
    }
    views.setAttribute('role','group');views.setAttribute('aria-label','选择运输方式或历史视角');
    const extras=seaExtras(ctx,toMonth);
    const sea=seaView(sections.sea,ctx,extras);
    put(base,header,status,...Object.values(sections),chargeView(),summary('资料范围、时间与使用限制',records));root.append(base);
    show('sea');
    const tick=()=>{if(root.isConnected&&!root.hidden&&!document.hidden&&!root.closest('[hidden]')){
      if(active==='season')return;
      // 报文过期要及时重算。保留展开状态、键盘焦点和原文的滚动位置。
      const pane=sections[active],focus=document.activeElement;
      const detail=[...pane.querySelectorAll('details')].map(e=>({open:e.open,label:e.firstElementChild?.textContent}));
      const controls='button,summary,a';
      const index=pane.contains(focus)?[...pane.querySelectorAll(controls)].indexOf(focus):-1;
      const scroll=[...pane.querySelectorAll('.da-table-wrap,.wx-raw')].map(e=>[e.scrollLeft,e.scrollTop]);
      if(active==='sea')sea.refresh();
      if(active==='air')currentAir?.paint();
      [...pane.querySelectorAll('details')].forEach((e,i)=>{if(detail[i]?.label===e.firstElementChild?.textContent)e.open=detail[i].open});
      [...pane.querySelectorAll('.da-table-wrap,.wx-raw')].forEach((e,i)=>{if(scroll[i]){e.scrollLeft=scroll[i][0];e.scrollTop=scroll[i][1]}});
      if(index>=0&&!focus.isConnected){
        const x=pane.querySelectorAll(controls)[index];
        if(x?.textContent===focus.textContent)x.focus({preventScroll:true});
      }
      update();
    }};
    const timer=g.setInterval?.(()=>{if(root.isConnected)tick();else g.clearInterval?.(timer)},60000);
    return {refresh(code){
      if(!code){show(active);if(active==='sea')sea.refresh();return}
      const tab=typeof code==='object'?code.tab:code;
      if(tab==='air'||tab==='season')show(tab,typeof code==='object'?code:null);
      else{show('sea');sea.refresh(code)}
    }};
  }
  g.DNSMarine={mount,health,weatherFacts,answer,airRisk,flightText,flag,climateFact,pointFact,charge,mergeSea};
})(window);
