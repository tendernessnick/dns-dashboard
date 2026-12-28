// 15_chart.js —— v32 精密投研金融折线图 + Wave 1 升级：
// FE-A1 经济学语义阈值线（ruleY 纸色遮罩标签）
// FE-A2 Stephen Few 历史分位子弹轨（纯只读消费 DNSAnalytics.getPercentile，零前端私算）
// FE-A3 分列留值/超期/部分留值诚实端点编码（虚环 + 留/旧微标 + 斜纹虚框标价牌，兼容双皮肤与黑白打印）
// FE-B1 时序图内嵌重大事件时间锚点（精确观测日 ≤5 发丝虚线编号点 + 预告/非精确日图下注脚条，统一“同期公开事件参考”非因果语义）
var charts=[],v8seq=0;
function v8cols(el){
  var paper=(typeof isPrintPaperMode==='function')?isPrintPaperMode():false;
  if(paper){
    // 打印纸面直出高对比静态色板，避免 matchMedia('print') 切换瞬间读到过渡中的暗色 CSS 变量。
    return{
      dark:false,
      paper:true,
      up:'#A81C20',
      down:'#0B6647',
      base:'#232428',
      warn:'#8C4D08',
      rule:'#635F56',
      event:'#3D5270',
      grid:'#ECE9E1',
      baseline:'#B8B3A7',
      surface:'#FFFFFF',
      muted:'#52514B',
      ink:'#121315'
    };
  }
  var cs=getComputedStyle(root);
  var dark=(typeof isDarkVisualMode==='function')?isDarkVisualMode(root):(root.getAttribute('data-theme')==='dark');
  var isLead=!!(el&&el.closest&&el.closest('.focus-item:first-child'));
  var surface=isLead?(dark?'#171920':'#FBF9F5'):(cs.getPropertyValue('--chart-surface')||(dark?'#131418':'#FFFFFF')).trim();
  return{
    dark:dark,
    paper:false,
    up:(cs.getPropertyValue('--up')||'#C42529').trim()||'#C42529',
    down:(cs.getPropertyValue('--down')||'#0E7A56').trim()||'#0E7A56',
    base:(cs.getPropertyValue('--chart-neutral')||'#232428').trim()||'#232428',
    warn:dark?'#E3A94B':'#9A5B13',
    rule:dark?'rgba(228,224,214,.48)':'#7C776D',
    event:dark?'#93A8C8':'#475B78',
    grid:(cs.getPropertyValue('--chart-grid')||(dark?'rgba(255,255,255,.065)':'#ECE9E1')).trim(),
    baseline:(cs.getPropertyValue('--chart-baseline')||(dark?'rgba(255,255,255,.20)':'#C6C1B5')).trim(),
    surface:surface,
    muted:(cs.getPropertyValue('--ink-3')||cs.getPropertyValue('--n500')||'#6C6A62').trim(),
    ink:(cs.getPropertyValue('--ink-1')||cs.getPropertyValue('--n900')||'#121315').trim()
  };
}

function chartColName(key,ci){
  var d=(typeof DDATA!=='undefined'&&DDATA)?DDATA[key]:null;
  if(!d||!Array.isArray(d.cols))return '';
  var offset=(Array.isArray(d.rows)&&d.rows[0]&&d.cols.length===d.rows[0].length)?0:1;
  return String(d.cols[ci-offset]||'');
}

// FE-A1：读取声明式参照线（按实际绘制列名推导量纲，支持多列切换如 P10 同比% / P2 CPI指数，旧包安全回退）
function resolveChartRules(key,colName,unitStr,ci){
  var baseU=String(unitStr||'').trim();
  var parenM=/\(([^)]+)\)$/.exec(colName||'');
  var effUnit=/%$/.test(colName||'')?'%':(parenM?parenM[1]:((!ci||ci===1)?baseU:''));
  if(typeof window!=='undefined'&&window.DNSAnalytics&&DNSAnalytics.isAvailable()){
    var rules=DNSAnalytics.getRules(key);
    if(rules.length){
      return rules.filter(function(r){
        if(r.kind!=='reference_line')return false;
        if(colName&&r.field&&r.field!==colName)return false;
        if(r.unit==='%'&&effUnit!=='%')return false;
        if(effUnit==='%'&&r.unit!=='%')return false;
        if(effUnit&&r.unit&&r.unit!==effUnit)return false;
        return true;
      });
    }
  }
  if(typeof isAnalyticsEligible==='function'&&!isAnalyticsEligible(key))return [];
  if(key==='P1'&&(!colName||colName==='数值')){
    return [{rule_id:'fallback.P1',threshold:50,label:'PMI 50 荣枯线',unit:'点'}];
  }
  if(key==='P13'&&(!colName||colName==='数值')){
    return [{rule_id:'fallback.P13',threshold:0,label:'信心 0 基准',unit:'点'}];
  }
  if(effUnit==='%'&&(/同比/.test(colName||'')||key==='P38')){
    return [{rule_id:'fallback.'+key,threshold:0,label:'同比 0% 基准',unit:'%'}];
  }
  return [];
}

// FE-A2：Stephen Few 历史分位子弹轨（严格只读消费 DNSAnalytics.getPercentile，挂在主卡 .chart 上方）
function syncFewBulletTrack(el,key,colName){
  var card=el&&el.closest?el.closest('.card[data-mid]'):null;
  var isAux=!card||el.classList.contains('focus-chart')||el.classList.contains('pr-big-chart')||!!el.closest('dialog');
  if(isAux)return;
  var chartsInCard=card.querySelectorAll('.chart[data-chart="'+key+'"]');
  if(chartsInCard.length>1&&chartsInCard[0]!==el)return;

  var existing=card.querySelector(':scope > .few-bullet-bar[data-bullet-pid="'+key+'"]');
  var pct=(typeof window!=='undefined'&&window.DNSAnalytics&&DNSAnalytics.isAvailable())?DNSAnalytics.getPercentile(key):null;
  if(!pct){
    if(existing)existing.remove();
    return;
  }
  // 核对证据列名：如 P10 分位针对“同比%”列，也在标签显式注明口径与截止日（含 P36 最后合格收盘日反例保护）
  var ev=(pct.h&&Array.isArray(pct.h.evidence_refs)&&pct.h.evidence_refs[0])?DNSAnalytics.getEvidence(pct.h.evidence_refs[0]):null;
  var targetField=(ev&&Array.isArray(ev.fields)&&ev.fields[1])?ev.fields[1]:'';
  var fieldNote=(targetField&&colName&&targetField!==colName)?('（'+targetField+'口径）'):'';
  var winLabel=pct.window_kind==='closes'?('前'+pct.window+'收盘'):(pct.window_kind==='calendar_months'?('前'+pct.window+'连续月'):('前'+pct.window+'观测'));

  if(!existing){
    existing=document.createElement('div');
    existing.className='few-bullet-bar';
    existing.setAttribute('data-bullet-pid',key);
    el.parentNode.insertBefore(existing,el);
  }
  existing.replaceChildren();

  if(pct.insufficient){
    existing.classList.add('is-insufficient');
    var insText=document.createElement('span');
    insText.className='few-bullet-empty';
    insText.textContent='历史分位'+fieldNote+'：样本不足（n='+(pct.h?pct.h.sample_n:0)+'/'+pct.window+'）';
    existing.appendChild(insText);
    return;
  }
  existing.classList.remove('is-insufficient');

  var hVal=pct.h.value;
  var zVal=pct.z?pct.z.value:null;
  var cp=pct.h.compare_period;
  var asOfStr=pct.h.as_of||'—';
  var tipParts=[
    pct.h.label+fieldNote,
    '当期合格观测日：'+asOfStr,
    cp?('历史比较窗：'+cp.start+' 至 '+cp.end+'（'+winLabel+'，n='+pct.h.sample_n+'）'):('样本量 n='+pct.h.sample_n),
    '历史百分位 H = '+hVal.toFixed(2)+'%',
    zVal!==null?('标准化偏离 Z = '+(zVal>=0?'+':'')+zVal.toFixed(2)+'σ'):'Z 值因零方差或样本限制停算'
  ];
  if(pct.h.quality_flag==='not_checked')tipParts.push('状态：源序列未做双源核验（仅描述位置）');
  if(Array.isArray(pct.h.limitations)&&pct.h.limitations.length)tipParts.push(pct.h.limitations.join('；'));
  existing.title=tipParts.join('\n');

  var head=document.createElement('div');
  head.className='few-bullet-meta';
  var lbl=document.createElement('span');
  lbl.className='few-bullet-label';
  lbl.textContent='历史分位 · '+winLabel+fieldNote;
  var stat=document.createElement('span');
  stat.className='few-bullet-stat';
  var position=hVal>=75?'偏高':hVal<=25?'偏低':'居中';
  stat.textContent=position+'，处于第 '+hVal.toFixed(1)+' 百分位'+(pct.h.quality_flag==='not_checked'?' · 未双源核验':'');
  head.appendChild(lbl);
  head.appendChild(stat);

  var track=document.createElement('div');
  track.className='few-bullet-track';
  track.setAttribute('role','img');
  track.setAttribute('aria-label',pct.h.label+' '+hVal.toFixed(1)+'%，样本 '+pct.h.sample_n);
  var qMid=document.createElement('span');
  qMid.className='few-bullet-iqr';
  var med=document.createElement('span');
  med.className='few-bullet-median';
  var marker=document.createElement('span');
  marker.className='few-bullet-marker';
  marker.style.left=Math.max(0,Math.min(100,hVal)).toFixed(2)+'%';
  track.appendChild(qMid);
  track.appendChild(med);
  track.appendChild(marker);

  existing.appendChild(head);
  existing.appendChild(track);
  var explain=document.createElement('details'),summary=document.createElement('summary'),description=document.createElement('p');
  explain.className='few-explain';
  summary.textContent=(pct.window_kind==='closes'?'合格收盘截至 ':'统计截至 ')+asOfStr+' · '+pct.h.sample_n+' 个样本 · 如何读图';
  description.textContent='刻度由低到高，中央竖线是中位数，色带是中间一半样本。百分位按历史位置计算，相同值取中间名次。下四分之一标为偏低，上四分之一标为偏高。'+
    (pct.window_kind==='closes'?'仅使用已收盘的有效记录，截止日可能早于上方报价日。':'')+
    (cp?'比较区间为 '+cp.start+' 至 '+cp.end+'。':'')+
    (zVal!==null?'与历史均值相差 '+Math.abs(zVal).toFixed(2)+' 个标准差（Z = '+zVal.toFixed(2)+'）。':'');
  explain.append(summary,description);existing.appendChild(explain);
}

// FE-B1：图下事件与预告参考注脚条（主卡挂载；对同行按底线对齐的 .material-quote / .financial-kpi 置于图前，保持同行 .chart/.foot 零像素错位）
function syncEventFootnoteStrip(el,key,inChartPins,footnoteEvents){
  var card=el&&el.closest?el.closest('.card[data-mid]'):null;
  var isAux=!card||el.classList.contains('focus-chart')||el.classList.contains('pr-big-chart')||!!el.closest('dialog');
  if(isAux)return;
  var chartsInCard=card.querySelectorAll('.chart[data-chart="'+key+'"]');
  if(chartsInCard.length>1&&chartsInCard[0]!==el)return;

  var existing=card.querySelector(':scope > .chart-event-strip[data-event-pid="'+key+'"]');
  var combined=[];
  inChartPins.forEach(function(p){combined.push({num:p.num,ev:p.ev,inChart:true});});
  footnoteEvents.forEach(function(ev){if(combined.length<5)combined.push({num:null,ev:ev,inChart:false});});

  if(!combined.length){
    if(existing)existing.remove();
    return;
  }
  var placeBeforeChart=card.classList.contains('material-quote')||card.classList.contains('financial-kpi');
  if(!existing){
    existing=document.createElement('div');
    existing.className='chart-event-strip'+(placeBeforeChart?' is-above-chart':'');
    existing.setAttribute('data-event-pid',key);
    if(placeBeforeChart)el.parentNode.insertBefore(existing,el);
    else if(el.nextSibling)el.parentNode.insertBefore(existing,el.nextSibling);
    else el.parentNode.appendChild(existing);
  }
  existing.replaceChildren();

  var lead=document.createElement('span');
  lead.className='event-strip-kicker';
  lead.textContent='同期公开事件参考｜';
  existing.appendChild(lead);

  var CIRCLED=['①','②','③','④','⑤'];
  combined.forEach(function(entry){
    var ev=entry.ev;
    var tag=ev.source_url?document.createElement('a'):document.createElement('span');
    tag.className='event-ref-chip'+(ev.is_forecast?' is-forecast':'');
    if(ev.source_url){
      tag.href=ev.source_url;
      tag.target='_blank';
      tag.rel='noopener noreferrer';
    }
    var prefix=entry.num?CIRCLED[entry.num-1]+' ':'';
    var dateLabel=ev.date.slice(0,4)===(typeof getSnapshotDate==='function'?getSnapshotDate().slice(0,4):'2026')?ev.date.slice(5):ev.date;
    tag.textContent=prefix+dateLabel+' '+ev.label_short+(ev.is_forecast?' [预告/待核]':'');
    var dateRange=ev.date+(ev.end_date&&ev.end_date!==ev.date?' ~ '+ev.end_date:'');
    tag.title='同期公开事件参考｜'+ev.label_short+' · '+dateRange+' · '+ev.summary+' · 来源：'+ev.source_label+'（'+ev.status_badge+'）';
    existing.appendChild(tag);
  });
}

function drawChart(el,redraw,seriesOverride){
  var key=el.getAttribute('data-chart');
  var ci=parseInt(el.getAttribute('data-col')||'1',10)||1;
  var colName=chartColName(key,ci);
  var s=seriesOverride||getSeries(key,ci);
  if(!s||s.rows.length<2){
    syncFewBulletTrack(el,key,colName);
    syncEventFootnoteStrip(el,key,[],[]);
    el.innerHTML='<div class="nodata">有效数据点不足 · 累积后展示趋势</div>';
    return;
  }
  syncFewBulletTrack(el,key,colName);

  var b=BIND[key]||[null,null];
  var W=el.clientWidth||300,H=el.clientHeight||118;
  var mini=H<145;
  var pl=mini?42:50,pr=mini?60:68,pt=24,pb=mini?22:26,n=s.rows.length;
  var vals=s.rows.map(function(r){return r[ci]});
  var mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
  var rg=(mx-mn)||Math.abs(mx)*0.02||1,lo=mn-rg*0.16,hi=mx+rg*0.16;
  function X(i){return pl+i*(W-pl-pr)/(n-1)}
  function Y(v){return pt+(1-(v-lo)/(hi-lo))*(H-pt-pb)}
  // 仅缩短实际日期的显示宽度，不推断日频/月频或填造观测期。
  function XL(t){t=String(t);return /^\d{4}-\d{2}-\d{2}$/.test(t)&&W<500?t.slice(2):t}
  function dec(){return (b[1]==null)?2:b[1]}

  // FE-A3：分列留值/超期诚实识别（绝不把有效现货写成旧期货）
  var ret=(typeof inspectSeriesRetention==='function')?inspectSeriesRetention(key,ci,s.rows):{endpointRetained:false,endpointStale:false,badgeText:'',noteText:'',pointIndices:[]};
  var isRetainedEnd=!!(ret.endpointRetained||ret.endpointStale);

  var CC=v8cols(el),isUp=vals[n-1]>=vals[0],comparable=canCompare(el);
  var seriesTone=comparable&&vals[n-1]!==vals[0]?(isUp?'up':'down'):'base';
  var c=seriesTone==='up'?CC.up:(seriesTone==='down'?CC.down:CC.base);
  var endColor=isRetainedEnd?CC.warn:c;
  pl=Math.max(pl,Math.max(fmtT(lo).length,fmtT(hi).length)*6.0+10);
  var rawChipT=fmtN(vals[n-1],dec());
  var chipT=isRetainedEnd?((ret.badgeText||'留')+' '+rawChipT):rawChipT;
  var cw=chipT.replace(/[^\x00-\xff]/g,'xx').length*(mini?6.6:7.1)+14,chh=20;
  pr=Math.max(pr,cw+10);
  var gid='v8g'+(++v8seq),hid='v8h'+v8seq;
  var areaTop=isRetainedEnd?(CC.dark?'.12':'.07'):(CC.dark?'.26':'.14');
  var areaMid=isRetainedEnd?(CC.dark?'.03':'.015'):(CC.dark?'.07':'.03');
  var chipTextColor=isRetainedEnd?endColor:(CC.dark&&(c===CC.base)?'#08090B':'#FFFFFF');

  // FE-B1：匹配可见时间窗内的事件锚点（最多 5 个，仅精确观测日进画布，其余与预告落注脚条）
  var visFrom=String(s.rows[0][0]||''),visTo=String(s.rows[n-1][0]||'');
  var rawEvents=(!el.classList.contains('focus-chart')&&typeof window!=='undefined'&&window.DNSAnalytics&&DNSAnalytics.isAvailable())
    ?DNSAnalytics.getEvents(key,visFrom,visTo):[];
  var dateIndexMap=Object.create(null);
  s.rows.forEach(function(r,idx){dateIndexMap[String(r[0])]=idx;});
  var inChartPins=[],footnoteEvents=[],pinByIndex=Object.create(null);
  rawEvents.forEach(function(ev){
    if(inChartPins.length+footnoteEvents.length>=5)return;
    if(!ev.is_forecast&&Object.prototype.hasOwnProperty.call(dateIndexMap,ev.date)&&H>=96){
      var idx=dateIndexMap[ev.date];
      var pinObj={num:inChartPins.length+1,index:idx,ev:ev};
      inChartPins.push(pinObj);
      (pinByIndex[idx]||(pinByIndex[idx]=[])).push(pinObj);
    }else{
      footnoteEvents.push(ev);
    }
  });
  syncEventFootnoteStrip(el,key,inChartPins,footnoteEvents);

  var svg='<svg class="redraw terminal-plot'+(isRetainedEnd?' is-retained-plot':'')+'" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="时间序列'+(isRetainedEnd?'（含保留旧值/超期标注）':'')+'，悬停或左右滑动查看实际日期与数值">';
  // 窄列优先保留指标、单位和点数，避免两段表头相撞。
  var label=el.getAttribute('data-series-label');
  var unitTxt=label?(label+(b[0]?' · '+b[0]:'')):(b[0]?'单位：'+b[0]:'');
  var metaTxt=(ret.noteText?(ret.noteText+' · '):('期初 '+fmtT(vals[0])+' · '))+n+' 点';
  function textWidth(t){return t.replace(/[^\x00-\xff]/g,'xx').length*7.8}
  var left=pl,right=W-pr;
  if(mini||textWidth(unitTxt+metaTxt)+16>right-left)metaTxt=(ret.noteText?(ret.badgeText||'旧')+' · ':'')+n+' 点';
  if(textWidth(unitTxt+metaTxt)+12>right-left){left=2;right=W-2}
  if(textWidth(unitTxt+metaTxt)+8>right-left)metaTxt='';
  svg+='<text class="plot-unit" x="'+left+'" y="12" style="font-size:12px;fill:'+CC.muted+'">'+escH(unitTxt)+'</text>';
  svg+='<text class="plot-meta'+(isRetainedEnd?' is-retained-meta':'')+'" x="'+right+'" y="12" text-anchor="end" style="font-size:12px;fill:'+(isRetainedEnd?endColor:CC.muted)+'">'+escH(metaTxt)+'</text>';
  var span=hi-lo,rawStep=span/(mini?2.8:3.5),mag=Math.pow(10,Math.floor(Math.log(rawStep)/Math.LN10));
  var nm=rawStep/mag,step=(nm>=5?10:nm>=2?5:nm>=1?2:1)*mag;
  for(var tv=Math.ceil(lo/step)*step,i2=0;tv<=hi+1e-9;tv=(Math.ceil(lo/step)*step+(++i2)*step)){
    var yy=Y(tv);
    svg+='<line class="grid" x1="'+pl+'" y1="'+yy.toFixed(1)+'" x2="'+(W-pr)+'" y2="'+yy.toFixed(1)+'" style="stroke:'+CC.grid+';stroke-width:1"/>';
    svg+='<text x="'+(pl-7)+'" y="'+(yy+3.5).toFixed(1)+'" text-anchor="end" style="fill:'+CC.muted+'">'+fmtT(tv)+'</text>';
  }
  /* 期初基准虚线 */
  var y0=Y(vals[0]);
  svg+='<line class="baseline" x1="'+pl+'" y1="'+y0.toFixed(1)+'" x2="'+(W-pr)+'" y2="'+y0.toFixed(1)+'" style="stroke:'+CC.baseline+';stroke-dasharray:3 4;stroke-width:1"/>';

  /* FE-A1：经济学语义阈值线 ruleY（严格匹配字段/单位与当前可见纵轴区间，带纸色遮罩标签） */
  var activeRules=resolveChartRules(key,colName,b[0],ci);
  activeRules.forEach(function(rl){
    if(rl.threshold<lo||rl.threshold>hi)return;
    var ry=Y(rl.threshold);
    var shortTag=rl.threshold===50?'PMI 50':(rl.unit==='%'?(rl.threshold+'%'):('基准 '+rl.threshold));
    var tagW=textWidth(shortTag)*0.76+10;
    svg+='<g class="semantic-rule-group"><title>'+escH(rl.label)+'</title>'
      +'<line class="semantic-rule" x1="'+pl+'" y1="'+ry.toFixed(1)+'" x2="'+(W-pr)+'" y2="'+ry.toFixed(1)+'" style="stroke:'+CC.rule+';stroke-dasharray:5 3;stroke-width:1.15"/>';
    if(W-pl-pr>=110){
      var maskY=Math.max(pt+1,Math.min(H-pb-13,ry-6.5));
      svg+='<rect class="rule-mask" x="'+(pl+4)+'" y="'+maskY.toFixed(1)+'" width="'+tagW.toFixed(1)+'" height="13" rx="2.5" style="fill:'+CC.surface+';fill-opacity:.92;stroke:'+CC.grid+';stroke-width:.8"/>'
        +'<text class="rule-label" x="'+(pl+9)+'" y="'+(maskY+9.6).toFixed(1)+'" style="font-size:10px;font-weight:600;fill:'+CC.muted+'">'+escH(shortTag)+'</text>';
    }
    svg+='</g>';
  });

  /* 指数多段渐消面积光晕 + 清晰矢量主曲线 */
  var pts=s.rows.map(function(r,i){return [X(i),Y(r[ci])]});
  var line=pts.map(function(p){return p[0].toFixed(1)+','+p[1].toFixed(1)}).join(' ');
  svg+='<defs><linearGradient id="'+gid+'" x1="0" y1="0" x2="0" y2="1">'
    +'<stop offset="0%" stop-color="'+c+'" stop-opacity="'+areaTop+'"/>'
    +'<stop offset="56%" stop-color="'+c+'" stop-opacity="'+areaMid+'"/>'
    +'<stop offset="100%" stop-color="'+c+'" stop-opacity="0"/></linearGradient>';
  if(isRetainedEnd){
    svg+='<pattern id="'+hid+'" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
      +'<rect width="6" height="6" fill="'+CC.surface+'"/>'
      +'<line x1="0" y1="0" x2="0" y2="6" stroke="'+endColor+'" stroke-opacity="'+(CC.dark?'.24':'.16')+'" stroke-width="1.5"/></pattern>';
  }
  svg+='</defs>';
  svg+='<polygon class="area-a" fill="url(#'+gid+')" points="'+pl+','+(H-pb)+' '+line+' '+(W-pr)+','+(H-pb)+'"/>';
  svg+='<polyline class="line-a" fill="none" stroke="'+c+'"'+(isRetainedEnd?' stroke-opacity=".82"':'')+' stroke-width="'+(mini?'1.9':'2.1')+'" stroke-linejoin="round" stroke-linecap="round" points="'+line+'"/>';

  /* FE-B1：画布内精确观测日事件发丝虚线与编号圆点（≤5） */
  inChartPins.forEach(function(pin){
    var ex=pts[pin.index][0];
    var dRange=pin.ev.date+(pin.ev.end_date&&pin.ev.end_date!==pin.ev.date?' ~ '+pin.ev.end_date:'');
    var tipText='同期公开事件参考｜'+pin.ev.label_short+' · '+dRange+' · '+pin.ev.summary+' · '+pin.ev.source_label+'（'+pin.ev.status_badge+'）';
    svg+='<g class="event-pin-mark"><title>'+escH(tipText)+'</title>'
      +'<line class="event-pin-line" x1="'+ex.toFixed(1)+'" y1="'+(pt+12)+'" x2="'+ex.toFixed(1)+'" y2="'+(H-pb)+'" style="stroke:'+CC.event+';stroke-dasharray:2 2.5;stroke-width:1;stroke-opacity:.75"/>'
      +'<circle cx="'+ex.toFixed(1)+'" cy="'+(pt+6.5)+'" r="6" style="fill:'+CC.surface+';stroke:'+CC.event+';stroke-width:1.2"/>'
      +'<text class="event-pin-num" x="'+ex.toFixed(1)+'" y="'+(pt+9.8)+'" text-anchor="middle" style="font-size:9.5px;font-weight:700;fill:'+CC.event+'">'+pin.num+'</text></g>';
  });

  /* FE-A3：部分留值中间异常点虚环标记（如 P40 特定存疑留值日） */
  if(Array.isArray(ret.pointIndices)&&ret.pointIndices.length){
    ret.pointIndices.forEach(function(idx){
      if(idx<0||idx>=n-1)return;
      var rxp=pts[idx][0],ryp=pts[idx][1];
      svg+='<circle class="retained-mid-point" cx="'+rxp.toFixed(1)+'" cy="'+ryp.toFixed(1)+'" r="4.1" style="fill:'+CC.surface+';stroke:'+CC.warn+';stroke-width:1.5;stroke-dasharray:2.2 1.8"><title>'+escH(s.rows[idx][0]+' · 沿用上期记录')+'</title></circle>';
    });
  }

  /* 最高/最低点标注（安全边界钳制） */
  if(!mini&&W>=380){
    var imx=0,imn=0;vals.forEach(function(v,i){if(v>vals[imx])imx=i;if(v<vals[imn])imn=i});
    if(imx!==imn){
      [[imx,-7],[imn,14]].forEach(function(m){
        var i=m[0],dy=m[1];if(i===0||i===n-1)return;
        var mxp=pts[i][0],myp=pts[i][1];
        var tx=Math.max(pl+22,Math.min(W-pr-22,mxp));
        var ty=Math.max(pt+10,Math.min(H-pb-4,myp+dy));
        svg+='<circle class="minmax" cx="'+mxp.toFixed(1)+'" cy="'+myp.toFixed(1)+'" r="2.7" fill="'+CC.surface+'" stroke="'+c+'" stroke-width="1.6"/>';
        svg+='<text class="mmlabel" x="'+tx.toFixed(1)+'" y="'+ty.toFixed(1)+'" text-anchor="middle" style="fill:'+CC.muted+'">'+fmtT(vals[i])+'</text>';
      });
    }
  }

  /* 末值双环端点 + 右轴标价牌（FE-A3：留值/超期态切换为高区分度虚线外环 + 斜纹虚框「留/旧」标价牌） */
  var lx=pts[n-1][0],ly=pts[n-1][1];
  var cy=Math.max(pt+chh/2+1,Math.min(H-pb-chh/2-1,ly));
  if(isRetainedEnd){
    svg+='<circle class="retained-halo" cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="7.2" fill="none" stroke="'+endColor+'" stroke-width="1.5" stroke-dasharray="2.6 2.1"/>';
    svg+='<circle class="last-point is-retained" cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="3.2" fill="'+CC.surface+'" stroke="'+endColor+'" stroke-width="1.9"/>';
    svg+='<g class="chip-a is-retained-chip"><title>'+escH(ret.noteText||'保留旧值/超期记录')+'</title>'
      +'<rect class="chiprect" x="'+(W-cw-2).toFixed(1)+'" y="'+(cy-chh/2).toFixed(1)+'" width="'+cw.toFixed(1)+'" height="'+chh+'" rx="4" style="fill:url(#'+hid+');stroke:'+endColor+';stroke-width:1.35;stroke-dasharray:3 2"/>'
      +'<text class="chiptext" x="'+(W-2-cw/2).toFixed(1)+'" y="'+(cy+4).toFixed(1)+'" text-anchor="middle" style="fill:'+chipTextColor+';font-size:11.5px;font-weight:700">'+escH(chipT)+'</text></g>';
  }else{
    svg+='<circle cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="6.5" fill="'+c+'" fill-opacity="'+(CC.dark?'.26':'.16')+'"/>';
    svg+='<circle class="last-point" cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="3.1" fill="'+CC.surface+'" stroke="'+c+'" stroke-width="1.9"/>';
    svg+='<g class="chip-a" data-series-tone="'+seriesTone+'"><rect class="chiprect" x="'+(W-cw-2).toFixed(1)+'" y="'+(cy-chh/2).toFixed(1)+'" width="'+cw.toFixed(1)+'" height="'+chh+'" rx="4" style="fill:'+c+';stroke:none"/>'
      +'<text class="chiptext" x="'+(W-2-cw/2).toFixed(1)+'" y="'+(cy+4).toFixed(1)+'" text-anchor="middle" style="fill:'+chipTextColor+';font-size:12px;font-weight:600">'+escH(chipT)+'</text></g>';
  }

  var lb=[0,n-1],mid=Math.floor((n-1)/2);
  if(n>=3&&Math.min(X(mid)-X(0),X(n-1)-X(mid))>textWidth(XL(s.rows[0][0]))*1.5+6)lb.splice(1,0,mid);
  var tight=W-pl-pr<textWidth(XL(s.rows[0][0])+XL(s.rows[n-1][0]))+8;
  for(var li=0;li<lb.length;li++){var i3=lb[li];
    var a=i3===0?'start':(i3===n-1?'end':'middle');
    var dLbl=XL(s.rows[i3][0])+(i3===n-1&&isRetainedEnd?'('+(ret.badgeText||'旧')+')':'');
    svg+='<text class="plot-date'+(i3===n-1&&isRetainedEnd?' is-retained-date':'')+'" x="'+(tight?(i3===0?2:W-2):X(i3)).toFixed(1)+'" y="'+(H-5)+'" text-anchor="'+a+'" style="font-size:12px;fill:'+(i3===n-1&&isRetainedEnd?endColor:CC.muted)+'">'+escH(dLbl)+'<title>'+escH(s.rows[i3][0]+(i3===n-1&&ret.noteText?' · '+ret.noteText:''))+'</title></text>';
  }
  svg+='<line class="guide" x1="0" y1="'+pt+'" x2="0" y2="'+(H-pb)+'" style="display:none"/>';
  svg+='<circle class="hdot" r="4.6" style="display:none;fill:'+CC.surface+'"/>';
  svg+='<rect class="hit" x="0" y="0" width="'+W+'" height="'+H+'"/>';
  svg+='</svg>';
  var tip=document.createElement('div');tip.className='ctool';
  el.innerHTML=svg;el.appendChild(tip);
  var gl=el.querySelector('.guide'),hd=el.querySelector('.hdot'),hit=el.querySelector('.hit');
  function v8hideTick(){tip.style.display='none';gl.style.display='none';hd.style.display='none'}
  hit.addEventListener('pointermove',function(e){
    var r=el.getBoundingClientRect();if(!r.width)return;
    var x=(e.clientX-r.left)/r.width*W;
    var i=Math.round((x-pl)/((W-pl-pr)/(n-1)));i=Math.max(0,Math.min(n-1,i));
    var px=X(i),py=Y(s.rows[i][ci]);
    gl.setAttribute('x1',px);gl.setAttribute('x2',px);gl.style.display='block';
    hd.setAttribute('cx',px);hd.setAttribute('cy',py);hd.setAttribute('stroke',isRetainedEnd&&i===n-1?endColor:c);hd.style.display='block';
    var dtxt='';if(i>0&&comparable){var ds=deltaState(s.rows[i][ci]-s.rows[i-1][ci],dec());
      if(ds)dtxt='<span class="d '+ds.dir+'">（较前期 '+(ds.dir==='flat'?'持平':ds.signedText)+'）</span>';}
    var pointRetained=(i===n-1&&isRetainedEnd)||(Array.isArray(ret.pointIndices)&&ret.pointIndices.indexOf(i)>=0);
    var retHtml=pointRetained?'<span class="ct-ret-warn" style="display:block;font-size:11px;color:'+endColor+'">⚠ '+escH(i===n-1&&ret.noteText?ret.noteText:'该观测日沿用上期记录')+'</span>':'';
    tip.innerHTML='<span class="ct-date" style="display:block">'+escH(s.rows[i][0])+'</span>'
      +'<span class="ct-value"><b>'+fmtN(s.rows[i][ci],dec())+'</b> <span class="ct-unit">'+escH(b[0]||'')+'</span></span>'
      +(dtxt?'<span style="display:block">'+dtxt+'</span>':'')
      +retHtml;
    var extra=el.getAttribute('data-companion'),data=DDATA[key];
    var idx=extra&&data?(data.cols||[]).indexOf(extra)+1:0;
    if(idx>0&&s.rows[i][idx]!=null){
      var note=document.createElement('div');
      note.textContent=extra.replace(/(?:次\/年|%|\(亿元\))$/,'')+' '+fmtN(s.rows[i][idx],2)+
        (/亿元/.test(extra)?' 亿元':/%/.test(extra)?'%':' 次/年');
      tip.appendChild(note);
    }
    var pinsHere=pinByIndex[i];
    if(pinsHere&&pinsHere.length){
      pinsHere.forEach(function(pObj){
        var evDiv=document.createElement('div');
        evDiv.className='ct-event-note';
        evDiv.textContent='同期公开事件参考｜'+pObj.num+' '+pObj.ev.label_short;
        tip.appendChild(evDiv);
      });
    }
    tip.style.maxWidth=Math.max(1,W-8)+'px';tip.style.whiteSpace='normal';
    tip.style.display='block';
    var tx=px+10;if(tx+tip.offsetWidth>W-2)tx=px-tip.offsetWidth-10;
    tx=Math.max(2,Math.min(tx,W-tip.offsetWidth-2));
    var ty=py-tip.offsetHeight-10;if(ty<2)ty=py+10;
    tip.style.left=tx+'px';tip.style.top=Math.max(2,Math.min(ty,H-tip.offsetHeight-2))+'px';
  });
  hit.addEventListener('pointerleave',v8hideTick);
  hit.addEventListener('pointercancel',v8hideTick);
  hit.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')v8hideTick()});
}
root.querySelectorAll('.chart').forEach(function(el){drawChart(el);charts.push(el)});
