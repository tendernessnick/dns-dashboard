// 17_spark.js —— 渲染器：KPI卡迷你走势（v31 双皮肤适配 + 悬停查值）
// 规则：.card.kpi 无 .chart、无多品类/多行清单、且 data-k 首个P号序列≥3点时自动注入。
(function(){
  var W=200,H=38,P=3;
  function sparkMeta(el,vals){
    var paper=(typeof isPrintPaperMode==='function')?isPrintPaperMode():false;
    if(paper){
      var pc='#232428';
      if(canCompare(el)&&vals[vals.length-1]!==vals[0]){
        pc=vals[vals.length-1]>=vals[0]?'#A81C20':'#0B6647';
      }
      return {c:pc,surface:'#FFFFFF',area:'.09'};
    }
    var cs=getComputedStyle(root);
    var dark=(typeof isDarkVisualMode==='function')?isDarkVisualMode(root):(root.getAttribute('data-theme')==='dark');
    var base=(cs.getPropertyValue('--chart-neutral')||'#27272A').trim();
    var surf=(cs.getPropertyValue('--chart-surface')||(dark?'#131417':'#FFFFFF')).trim();
    var c=base;
    if(canCompare(el)&&vals[vals.length-1]!==vals[0]){
      c=(cs.getPropertyValue(vals[vals.length-1]>=vals[0]?'--up':'--down')||
        (vals[vals.length-1]>=vals[0]?'#C82829':'#0F7B58')).trim();
    }
    return {c:c,surface:surf,area:dark?'.16':'.09'};
  }
  root.querySelectorAll('.card.kpi').forEach(function(card){
    if(card.getAttribute('data-trend')==='none')return;
    if(card.querySelector('.chart'))return;
    if(card.querySelector('ul.multi,[data-multi],.sparkrow'))return;
    var dk=card.getAttribute('data-k');if(!dk)return;
    var pid='P'+dk.split(' ')[0];
    var s=getSeries(pid);if(!s||s.rows.length<3)return;
    var row=document.createElement('div');row.className='sparkrow';
    row.innerHTML='<div class="spark" data-v8spark="'+pid+'"></div>';
    var foot=card.querySelector('.foot');
    if(foot)card.insertBefore(row,foot);else card.appendChild(row);
  });
  function spark(el){
    var pid=el.getAttribute('data-v8spark');
    var s=getSeries(pid);if(!s||s.rows.length<2)return;
    var n=s.rows.length;
    var vals=s.rows.map(function(r){return r[1]});
    var mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
    var rg=(mx-mn)||Math.abs(mx)*0.02||1;
    function X(i){return P+i*(W-2*P)/(n-1)}
    function Y(v){return P+(1-(v-mn)/rg)*(H-2*P)}
    var m=sparkMeta(el,vals),c=m.c;
    var pts=vals.map(function(v,i){return X(i).toFixed(1)+','+Y(v).toFixed(1)}).join(' ');
    el.innerHTML='<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" aria-hidden="true">'
      +'<polygon fill="'+c+'" opacity="'+m.area+'" points="'+P+','+(H-P)+' '+pts+' '+(W-P)+','+(H-P)+'"/>'
      +'<polyline fill="none" stroke="'+c+'" stroke-width="1.7" vector-effect="non-scaling-stroke" stroke-linejoin="round" points="'+pts+'"/>'
      +'<ellipse cx="'+X(n-1).toFixed(1)+'" cy="'+Y(vals[n-1]).toFixed(1)+'" rx="'+(2.6*W/(el.clientWidth||W)).toFixed(2)+'" ry="'+(2.6*H/(el.clientHeight||H)).toFixed(2)+'" fill="'+m.surface+'" stroke="'+c+'" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg>'
      +'<div class="sguide"></div><div class="sdot"></div>';
    if(!el.querySelector('.ctool')){
      var tip=document.createElement('div');tip.className='ctool';el.appendChild(tip);
    }
  }
  root.querySelectorAll('[data-v8spark]').forEach(function(el){
    spark(el);
    if(el._sparkBound)return;el._sparkBound=1;
    function hide(){var g=el.querySelector('.sguide'),d=el.querySelector('.sdot'),t=el.querySelector('.ctool');
      if(g)g.style.display='none';if(d)d.style.display='none';if(t)t.style.display='none';}
    el.addEventListener('pointermove',function(e){
      var pid=el.getAttribute('data-v8spark');
      var s=getSeries(pid);if(!s||s.rows.length<2)return;
      var n=s.rows.length,vals=s.rows.map(function(r){return r[1]});
      var mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
      var rg=(mx-mn)||Math.abs(mx)*0.02||1;
      var r=el.getBoundingClientRect();if(!r.width||!r.height){hide();return}
      var px=(e.clientX-r.left)/r.width*W;
      var i=Math.round((px-P)/(W-2*P)*(n-1));i=Math.max(0,Math.min(n-1,i));
      var v=vals[i],gl=el.querySelector('.sguide'),dt=el.querySelector('.sdot'),tip=el.querySelector('.ctool');
      if(!gl||!dt||!tip)return;
      if(v==null){hide();return}
      var lx=(P+i*(W-2*P)/(n-1))/W*r.width, ly=(P+(1-(v-mn)/rg)*(H-2*P))/H*r.height;
      var m=sparkMeta(el,vals);
      gl.style.left=lx+'px';gl.style.display='block';
      dt.style.left=lx+'px';dt.style.top=ly+'px';dt.style.borderColor=m.c;dt.style.background=m.surface;dt.style.display='block';
      var b=BIND[pid]||[null,null],dec=(b[1]==null)?2:b[1],unit=b[0]||'';
      var dd='';if(i>0&&vals[i-1]!=null&&canCompare(el)){
        var ds=deltaState(v-vals[i-1],dec);
        if(ds)dd='<span class="d '+ds.dir+'">（较前期 '+(ds.dir==='flat'?'持平':ds.signedText)+'）</span>';}
      tip.innerHTML='<span class="ct-date" style="display:block">'+escH(s.rows[i][0])+'</span>'
        +'<span class="ct-value"><b>'+fmtN(v,dec)+'</b> <span class="ct-unit">'+escH(unit)+'</span></span>'
        +(dd?'<span style="display:block">'+dd+'</span>':'');
      tip.style.maxWidth=Math.max(1,r.width-8)+'px';tip.style.whiteSpace='normal';
      tip.style.display='block';
      var tx=lx+10;if(tx+tip.offsetWidth>r.width+8)tx=lx-tip.offsetWidth-10;
      tip.style.left=Math.max(2,Math.min(tx,r.width-tip.offsetWidth-2))+'px';
      var ty=ly-tip.offsetHeight-8;
      if(ty<0)ty=ly+12;
      tip.style.top=ty+'px';
    });
    el.addEventListener('pointerleave',hide);
    el.addEventListener('pointercancel',hide);
    el.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')hide()});
  });
  function redrawSparks(){
    root.querySelectorAll('[data-v8spark]').forEach(function(el){
      var p=el.closest('[data-copanel]');
      if(!p||!p.hidden)spark(el);
    });
  }
  root.addEventListener('dns:theme-change',redrawSparks);
  root.addEventListener('dns:print-mode-change',redrawSparks);
  if('ResizeObserver' in window){
    var ro=new ResizeObserver(function(es){es.forEach(function(e){if(e.target.classList.contains('spark'))spark(e.target)})});
    root.querySelectorAll('[data-v8spark]').forEach(function(el){ro.observe(el)});
  }
})();
