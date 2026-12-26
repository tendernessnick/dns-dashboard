// 20_share.js —— 品牌份额横条（M033 / P49）+ Wave 1 · FE-A4：
// 默认单期排行视图（保留 .share-brand / .share-value 严格兼容且不使用 .dpill/.chg），当 _analytics 就绪时展示同品牌 ±pp 环比/同比胶囊；
// 支持一键切换「多季堆叠横条演变」视图（时间正序、共享坐标容纳 >100% 如 101%、严格不归一化并显式标注取整差）。
var shareEls=[];
function quarterTag(isoStr){
  var m=/^(\d{4})-(\d{2})-\d{2}$/.exec(String(isoStr||''));
  if(!m)return String(isoStr||'');
  var mon=Number(m[2]);
  var q=mon<=3?1:(mon<=6?2:(mon<=9?3:4));
  return m[1]+'Q'+q;
}
function formatPpText(prefix,val){
  if(typeof val!=='number'||!Number.isFinite(val))return null;
  var rounded=Math.round(val*10)/10;
  if(rounded===0)rounded=0;
  var sign=rounded>0?'+':(rounded<0?'-':'');
  var dir=rounded>0?'is-up':(rounded<0?'is-down':'is-flat');
  return {text:prefix+' '+sign+Math.abs(rounded).toFixed(1)+'pp',dir:dir};
}
function drawShare(el){
  var pid=el.getAttribute('data-share');var d=DDATA[pid];
  function node(tag,cls,text){var target=document.createElement(tag);if(cls)target.className=cls;if(text!=null)target.textContent=String(text);return target}
  if(!d||!Array.isArray(d.rows)||!d.rows.length||!Array.isArray(d.cols)||!d.cols.length){
    el.replaceChildren(node('div','nodata','暂无有效品牌份额记录'));return;
  }
  var records=d.rows.filter(function(row){return Array.isArray(row)&&row[0]}).slice().sort(function(a,b){
    return String(a[0])<String(b[0])?-1:(String(a[0])>String(b[0])?1:0);
  });
  if(!records.length){el.replaceChildren(node('div','nodata','暂无有效品牌份额记录'));return}
  var latest=records[records.length-1];
  var paper=(typeof isPrintPaperMode==='function')?isPrintPaperMode():false;
  var dark=(typeof isDarkVisualMode==='function')?isDarkVisualMode(root):(root.getAttribute('data-theme')==='dark');
  var COLORS=dark
    ?['#E8545C','#F0F2F5','#9EA4B3','#767D8D','#5A6170','#464D5B']
    :['#A31D24','#141517','#4C515A','#6B707B','#8A8E96','#A8ACB3'];
  var OTHER_COLOR=dark?'#32353E':'#D2CEC3';

  var analyticsPeriods=(typeof window!=='undefined'&&window.DNSAnalytics&&DNSAnalytics.isAvailable())
    ?DNSAnalytics.getBrandShares(pid):[];
  var latestAnalytics=null;
  if(analyticsPeriods.length){
    for(var ai=analyticsPeriods.length-1;ai>=0;ai--){
      if(analyticsPeriods[ai].period_end===String(latest[0])){latestAnalytics=analyticsPeriods[ai];break;}
    }
  }
  var brandDeltaMap=Object.create(null);
  if(latestAnalytics&&Array.isArray(latestAnalytics.series)){
    latestAnalytics.series.forEach(function(item){
      brandDeltaMap[item.brand]=item;
    });
  }

  var canStack=records.length>=2;
  var viewMode=(canStack&&el.getAttribute('data-share-view')==='stacked')?'stacked':'latest';

  function buildModeSwitch(){
    if(!canStack)return null;
    var sw=node('div','share-view-switch');
    sw.setAttribute('role','group');
    sw.setAttribute('aria-label','切换品牌份额展示视图');
    [
      {mode:'latest',label:'本期排行'},
      {mode:'stacked',label:'多季堆叠演变'}
    ].forEach(function(opt){
      var btn=node('button','share-mode-btn'+(viewMode===opt.mode?' is-active':''),opt.label);
      btn.type='button';
      btn.setAttribute('data-share-mode',opt.mode);
      btn.setAttribute('aria-pressed',viewMode===opt.mode?'true':'false');
      btn.addEventListener('click',function(){
        if(viewMode===opt.mode)return;
        el.setAttribute('data-share-view',opt.mode);
        drawShare(el);
        var nextBtn=el.querySelector('[data-share-mode="'+opt.mode+'"]');
        if(nextBtn)nextBtn.focus({preventScroll:true});
      });
      sw.appendChild(btn);
    });
    return sw;
  }

  var brandLabels=d.cols.map(function(col){return String(col).replace(/%$/,'');});

  if(viewMode==='stacked'){
    var metaS=node('div','share-current-meta');
    metaS.appendChild(node('span','share-current-date','多季演变 '+quarterTag(records[0][0])+' → '+quarterTag(latest[0])));
    var rightMetaS=node('div','share-meta-actions');
    rightMetaS.appendChild(node('span','share-current-unit','时间正序 · 原值不归一化'));
    var swS=buildModeSwitch();
    if(swS)rightMetaS.appendChild(swS);
    metaS.appendChild(rightMetaS);

    // 固定品牌色图例（按原列顺序保持跨季色彩一致）
    var colorByCol=brandLabels.map(function(lbl,idx){
      return /^(?:其他|其它|others?)$/i.test(lbl.trim())?OTHER_COLOR:COLORS[idx%COLORS.length];
    });
    var legend=node('div','share-stack-legend');
    brandLabels.forEach(function(lbl,idx){
      var item=node('span','share-legend-item');
      var dot=node('i','share-legend-swatch');
      dot.style.backgroundColor=colorByCol[idx];
      item.appendChild(dot);
      item.appendChild(node('span',null,lbl));
      legend.appendChild(item);
    });

    // 计算多季最大合计以建立共享百分比坐标（容纳 >100% 如 101%，严禁压回 100%）
    var periodRows=records.map(function(rec){
      var dateStr=String(rec[0]);
      var segs=[],sum=0,allValid=true;
      brandLabels.forEach(function(lbl,idx){
        var v=rec[idx+1];
        var valid=typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
        if(!valid)allValid=false;
        var num=valid?v:0;
        sum+=num;
        segs.push({brand:lbl,value:valid?v:null,color:colorByCol[idx]});
      });
      sum=Number(sum.toFixed(2));
      return {date:dateStr,qLabel:quarterTag(dateStr),segs:segs,total:allValid?sum:null,residual:allValid?Number((sum-100).toFixed(2)):null};
    });
    var maxTotal=periodRows.reduce(function(mx,r){return Math.max(mx,r.total||100);},100);
    var axisMax=Math.max(104,Math.ceil(maxTotal+2));
    var ref100Pct=(100/axisMax*100).toFixed(3)+'%';

    var stackWrap=node('div','share-stacked-view');
    stackWrap.setAttribute('role','list');
    stackWrap.setAttribute('aria-label','多季度品牌份额非归一化堆叠横条');

    var roundingNotes=[];
    periodRows.forEach(function(pr){
      if(pr.total!=null&&Math.abs(pr.total-100)>0.05){
        var diffStr=(pr.residual>0?'+':'')+Number(pr.residual.toFixed(1))+'pp';
        roundingNotes.push(pr.qLabel+' 合计 '+Number(pr.total.toFixed(1))+'%（'+diffStr+'）');
      }
      var rowEl=node('div','share-stack-row');
      rowEl.setAttribute('role','listitem');
      var qCol=node('span','share-stack-period',pr.qLabel);
      qCol.title='观测期末 '+pr.date;

      var barArea=node('div','share-stack-bar-area');
      var barBg=node('div','share-stack-track');
      pr.segs.forEach(function(seg){
        if(seg.value==null||seg.value<=0)return;
        var segEl=node('span','share-stack-seg'+(seg.color===OTHER_COLOR?' is-other-seg':''));
        segEl.style.width=(seg.value/axisMax*100).toFixed(3)+'%';
        segEl.style.backgroundColor=seg.color;
        segEl.title=pr.qLabel+' · '+seg.brand+'：'+seg.value+'%';
        if(seg.value>=12){
          var inTxt=node('small','share-stack-seg-txt',String(seg.value)+'%');
          if(paper&&seg.color===OTHER_COLOR){inTxt.style.color='#121315';inTxt.style.textShadow='none';}
          segEl.appendChild(inTxt);
        }
        barBg.appendChild(segEl);
      });
      var refLine=node('span','share-ref-100');
      refLine.style.left=ref100Pct;
      refLine.title='100% 统一坐标基准线';
      barArea.appendChild(barBg);
      barArea.appendChild(refLine);

      var sumCol=node('span','share-stack-sum'+(pr.total!=null&&Math.abs(pr.total-100)>0.05?' is-unrounded':''),
        pr.total!=null?(Number(pr.total.toFixed(1))+'%'):'缺项');
      if(pr.residual!=null&&Math.abs(pr.residual)>0.05){
        sumCol.title=pr.qLabel+' 原始六列相加为 '+pr.total+'%（取整差 '+(pr.residual>0?'+':'')+pr.residual+'pp，不作归一化）';
      }
      rowEl.appendChild(qCol);
      rowEl.appendChild(barArea);
      rowEl.appendChild(sumCol);
      stackWrap.appendChild(rowEl);
    });

    var noteText=roundingNotes.length
      ?(roundingNotes.join(' / ')+'（取整差不归一化；竖虚线为 100% 基准，“其他”为品牌集合）。')
      :'按时间正序原值堆叠，竖虚线为 100% 基准，不作二次归一化。';
    var noteS=node('p','share-history-note',noteText);
    el.replaceChildren(metaS,legend,stackWrap,noteS);
    return;
  }

  // 默认单期视图（保持 .share-brand / .share-value 文本纯净，绝不使用 .dpill / .chg 类名）
  var entries=d.cols.map(function(label,index){
    var value=latest[index+1];
    return {label:String(label).replace(/%$/,''),index:index,
      value:typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100?value:null};
  });
  entries.sort(function(a,b){
    if(a.value==null)return b.value==null?a.index-b.index:1;
    if(b.value==null)return -1;
    return b.value-a.value||a.index-b.index;
  });
  var meta=node('div','share-current-meta');
  meta.appendChild(node('span','share-current-date','观测日期 '+String(latest[0])));
  var rightMeta=node('div','share-meta-actions');
  var unitSpan=node('span','share-current-unit','份额（%） · 本期从高到低');
  var totalPercent=entries.reduce(function(sum,x){return sum+(x.value||0)},0);
  if(entries.every(function(x){return x.value!=null})&&Math.abs(totalPercent-100)>.05){
    unitSpan.textContent='原表取整后合计 '+Number(totalPercent.toFixed(1))+'%';
  }
  rightMeta.appendChild(unitSpan);
  var sw=buildModeSwitch();
  if(sw)rightMeta.appendChild(sw);
  meta.appendChild(rightMeta);

  var list=node('ol','share-ranking');list.setAttribute('aria-label','最新一期品牌份额');
  var brandRank=0;
  entries.forEach(function(entry){
    var isOther=/^(?:其他|其它|others?)$/i.test(entry.label.trim());
    var row=node('li','share-rank-row'+(isOther?' share-other':'')),head=node('div','share-rank-head');
    var brandWrap=node('span','share-brand-wrap');
    if(!isOther){
      brandRank++;
      var idx=node('span','share-rank-idx',(brandRank<10?'0':'')+brandRank);
      idx.setAttribute('aria-hidden','true');
      brandWrap.appendChild(idx);
    }else{
      var dashIdx=node('span','share-rank-idx share-rank-other','—');
      dashIdx.setAttribute('aria-hidden','true');
      brandWrap.appendChild(dashIdx);
    }
    brandWrap.appendChild(node('span','share-brand',entry.label));
    head.appendChild(brandWrap);

    var valGroup=node('span','share-val-group');
    var bDelta=!isOther?brandDeltaMap[entry.label]:null;
    if(bDelta){
      var qoqFmt=bDelta.qoq_pp?formatPpText('环比',bDelta.qoq_pp.value):null;
      var yoyFmt=bDelta.yoy_pp?formatPpText('同比',bDelta.yoy_pp.value):null;
      if(qoqFmt){
        var qPill=node('span','share-pp-pill '+qoqFmt.dir,qoqFmt.text);
        qPill.title='相邻自然季度份额差（百分点 pp，未核验 · 原值相减不归一化）';
        valGroup.appendChild(qPill);
      }
      if(yoyFmt){
        var yPill=node('span','share-pp-pill '+yoyFmt.dir,yoyFmt.text);
        yPill.title='上年同季度份额差（百分点 pp，未核验 · 原值相减不归一化）';
        valGroup.appendChild(yPill);
      }
    }
    valGroup.appendChild(node('span','share-value',entry.value==null?'—':String(entry.value)+'%'));
    head.appendChild(valGroup);

    var track=node('div','share-track'),fill=node('span','share-fill');
    track.setAttribute('aria-hidden','true');fill.style.display='block';fill.style.height='100%';
    fill.style.width=(entry.value==null?0:entry.value)+'%';
    fill.style.backgroundColor=isOther?OTHER_COLOR:COLORS[(brandRank-1)%COLORS.length];
    if(entry.value==null){row.classList.add('share-missing');row.title='该系列本期缺失或不在有效百分比范围内'}
    track.appendChild(fill);row.appendChild(head);row.appendChild(track);list.appendChild(row);
  });

  // 汇总历史各期非 100% 取整差说明，方便单期态也能一目了然
  var non100=[];
  records.forEach(function(rec){
    var vals=d.cols.map(function(_,idx){return rec[idx+1];});
    if(vals.every(function(v){return typeof v==='number'&&Number.isFinite(v);})){
      var sVal=Number(vals.reduce(function(a,b){return a+b;},0).toFixed(1));
      if(Math.abs(sVal-100)>0.05)non100.push(quarterTag(rec[0])+' 合计 '+sVal+'%');
    }
  });
  var noteMsg=non100.length
    ?('横条以 100% 为统一基准；'+non100.join(' / ')+'（取整差不归一化）。可切至「多季堆叠演变」对照各季。')
    :'仅展示本期份额；历史各期记录可切至多季演变或查看卡片详情。横条以 100% 为统一基准。';
  var note=node('p','share-history-note',noteMsg);
  el.replaceChildren(meta,list,note);
}
root.querySelectorAll('.sharechart').forEach(function(el){drawShare(el);shareEls.push(el)});
