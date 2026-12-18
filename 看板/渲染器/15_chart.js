// 15_chart.js —— v32 精密投研金融折线图：双皮肤 + 反白曜石焦点画布自适应、实心价格标签、多段渐消光晕。
// 取数/窗口/纵轴范围与原版完全一致；红绿只表达可比较序列的区间涨跌。
// 累计/预测等 data-change=none 序列使用中性炭黑/银灰，不显示前值差。
var charts=[],v8seq=0;
function v8cols(el){
  var cs=getComputedStyle(root);
  var dark=root.getAttribute('data-theme')==='dark';
  var isLead=!!(el&&el.closest&&el.closest('.focus-item:first-child'));
  var surface=isLead?(dark?'#171920':'#FBF9F5'):(cs.getPropertyValue('--chart-surface')||(dark?'#131418':'#FFFFFF')).trim();
  return{
    dark:dark,
    up:(cs.getPropertyValue('--up')||'#C42529').trim()||'#C42529',
    down:(cs.getPropertyValue('--down')||'#0E7A56').trim()||'#0E7A56',
    base:(cs.getPropertyValue('--chart-neutral')||'#232428').trim()||'#232428',
    grid:(cs.getPropertyValue('--chart-grid')||(dark?'rgba(255,255,255,.065)':'#ECE9E1')).trim(),
    baseline:(cs.getPropertyValue('--chart-baseline')||(dark?'rgba(255,255,255,.20)':'#C6C1B5')).trim(),
    surface:surface,
    muted:(cs.getPropertyValue('--ink-3')||cs.getPropertyValue('--n500')||'#6C6A62').trim(),
    ink:(cs.getPropertyValue('--ink-1')||cs.getPropertyValue('--n900')||'#121315').trim()
  };
}
function drawChart(el,redraw,seriesOverride){
  var key=el.getAttribute('data-chart');
  var ci=parseInt(el.getAttribute('data-col')||'1',10)||1;
  var s=seriesOverride||getSeries(key,ci);
  if(!s||s.rows.length<2){el.innerHTML='<div class="nodata">有效数据点不足 · 累积后展示趋势</div>';return;}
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
  var CC=v8cols(el),isUp=vals[n-1]>=vals[0],comparable=canCompare(el);
  var c=comparable&&vals[n-1]!==vals[0]?(isUp?CC.up:CC.down):CC.base;
  pl=Math.max(pl,Math.max(fmtT(lo).length,fmtT(hi).length)*6.0+10);
  var chipT=fmtN(vals[n-1],dec()),cw=chipT.length*(mini?7.1:7.6)+14,chh=20;
  pr=Math.max(pr,cw+10);
  var gid='v8g'+(++v8seq);
  var areaTop=CC.dark?'.26':'.14',areaMid=CC.dark?'.07':'.03';
  var chipTextColor=CC.dark&&(c===CC.base)?'#08090B':'#FFFFFF';
  var svg='<svg class="redraw terminal-plot" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="时间序列，悬停或左右滑动查看实际日期与数值">';
  // 窄列优先保留指标、单位和点数，避免两段表头相撞。
  var label=el.getAttribute('data-series-label');
  var unitTxt=label?(label+(b[0]?' · '+b[0]:'')):(b[0]?'单位：'+b[0]:'');
  var metaTxt='期初 '+fmtT(vals[0])+' · '+n+' 点';
  function textWidth(t){return t.replace(/[^\x00-\xff]/g,'xx').length*7.8}
  var left=pl,right=W-pr;
  if(mini||textWidth(unitTxt+metaTxt)+16>right-left)metaTxt=n+' 点';
  if(textWidth(unitTxt+metaTxt)+12>right-left){left=2;right=W-2}
  if(textWidth(unitTxt+metaTxt)+8>right-left)metaTxt='';
  svg+='<text class="plot-unit" x="'+left+'" y="12" style="font-size:12px;fill:'+CC.muted+'">'+escH(unitTxt)+'</text>';
  svg+='<text class="plot-meta" x="'+right+'" y="12" text-anchor="end" style="font-size:12px;fill:'+CC.muted+'">'+escH(metaTxt)+'</text>';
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
  /* 指数多段渐消面积光晕 + 清晰矢量主曲线 */
  var pts=s.rows.map(function(r,i){return [X(i),Y(r[ci])]});
  var line=pts.map(function(p){return p[0].toFixed(1)+','+p[1].toFixed(1)}).join(' ');
  svg+='<defs><linearGradient id="'+gid+'" x1="0" y1="0" x2="0" y2="1">'
    +'<stop offset="0%" stop-color="'+c+'" stop-opacity="'+areaTop+'"/>'
    +'<stop offset="56%" stop-color="'+c+'" stop-opacity="'+areaMid+'"/>'
    +'<stop offset="100%" stop-color="'+c+'" stop-opacity="0"/></linearGradient></defs>';
  svg+='<polygon class="area-a" fill="url(#'+gid+')" points="'+pl+','+(H-pb)+' '+line+' '+(W-pr)+','+(H-pb)+'"/>';
  svg+='<polyline class="line-a" fill="none" stroke="'+c+'" stroke-width="'+(mini?'1.9':'2.1')+'" stroke-linejoin="round" stroke-linecap="round" points="'+line+'"/>';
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
  /* 末值双环端点 + 机构实心右轴实时标价牌 */
  var lx=pts[n-1][0],ly=pts[n-1][1];
  svg+='<circle cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="6.5" fill="'+c+'" fill-opacity="'+(CC.dark?'.26':'.16')+'"/>';
  svg+='<circle class="last-point" cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" r="3.1" fill="'+CC.surface+'" stroke="'+c+'" stroke-width="1.9"/>';
  var cy=Math.max(pt+chh/2+1,Math.min(H-pb-chh/2-1,ly));
  svg+='<g class="chip-a"><rect class="chiprect" x="'+(W-cw-2).toFixed(1)+'" y="'+(cy-chh/2).toFixed(1)+'" width="'+cw.toFixed(1)+'" height="'+chh+'" rx="4" style="fill:'+c+';stroke:none"/>'
    +'<text class="chiptext" x="'+(W-2-cw/2).toFixed(1)+'" y="'+(cy+4).toFixed(1)+'" text-anchor="middle" style="fill:'+chipTextColor+';font-size:12px;font-weight:600">'+escH(chipT)+'</text></g>';
  var lb=[0,n-1],mid=Math.floor((n-1)/2);
  if(n>=3&&Math.min(X(mid)-X(0),X(n-1)-X(mid))>textWidth(XL(s.rows[0][0]))*1.5+6)lb.splice(1,0,mid);
  var tight=W-pl-pr<textWidth(XL(s.rows[0][0])+XL(s.rows[n-1][0]))+8;
  for(var li=0;li<lb.length;li++){var i3=lb[li];
    var a=i3===0?'start':(i3===n-1?'end':'middle');
    svg+='<text class="plot-date" x="'+(tight?(i3===0?2:W-2):X(i3)).toFixed(1)+'" y="'+(H-5)+'" text-anchor="'+a+'" style="font-size:12px;fill:'+CC.muted+'">'+escH(XL(s.rows[i3][0]))+'<title>'+escH(s.rows[i3][0])+'</title></text>';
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
    hd.setAttribute('cx',px);hd.setAttribute('cy',py);hd.setAttribute('stroke',c);hd.style.display='block';
    var dtxt='';if(i>0&&comparable){var ds=deltaState(s.rows[i][ci]-s.rows[i-1][ci],dec());
      if(ds)dtxt='<span class="d '+ds.dir+'">（较前期 '+(ds.dir==='flat'?'持平':ds.signedText)+'）</span>';}
    tip.innerHTML='<span class="ct-date" style="display:block">'+escH(s.rows[i][0])+'</span>'
      +'<span class="ct-value"><b>'+fmtN(s.rows[i][ci],dec())+'</b> <span class="ct-unit">'+escH(b[0]||'')+'</span></span>'
      +(dtxt?'<span style="display:block">'+dtxt+'</span>':'');
    var extra=el.getAttribute('data-companion'),data=DDATA[key];
    var idx=extra&&data?(data.cols||[]).indexOf(extra)+1:0;
    if(idx>0&&s.rows[i][idx]!=null){
      var note=document.createElement('div');
      note.textContent=extra.replace(/(?:次\/年|%|\(亿元\))$/,'')+' '+fmtN(s.rows[i][idx],2)+
        (/亿元/.test(extra)?' 亿元':/%/.test(extra)?'%':' 次/年');
      tip.appendChild(note);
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
