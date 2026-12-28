// 30_multi.js —— 渲染器：多品类/多SKU（data-multi：ul渲染li，strip容器渲染.sc）
root.querySelectorAll('[data-multi]').forEach(function(el){
  var pid=el.getAttribute('data-multi');var d=DDATA[pid];
  if(!d||!d.rows||!d.rows.length||!d.cols)return;
  var b=BIND[pid]||[null,null];var unit=b[0]||'';var last=d.rows[d.rows.length-1];
  if(el.tagName==='UL'){
    var mix=el.closest('.business-mix');
    if(pid==='P72'){
      var basis=document.createElement('div');basis.className='price-period';
      var counts=['线材样本数','充电样本数'].map(function(k){var i=d.cols.indexOf(k);return i<0||last[i+1]==null?'—':last[i+1]});
      basis.textContent=last[0]+' · 有价样本　线材 '+counts[0]+' 条 / 手机充电配件 '+counts[1]+' 条';
      el.before(basis);
      var top=typeof TOPS==='undefined'?{}:TOPS;
      var dates=['P66','P68'].map(function(k){return (top[k]||{}).date}).filter(Boolean);
      var notes=[];
      if(dates.some(function(date){return date!==last[0]})){
        notes.push('当前榜单日期为 '+Array.from(new Set(dates)).join('、')+'，与本表不同期。');
      }
      if(last[0]<'2026-12-18')notes.push('早期快照未逐页核对币种与类目，价格仅供参考。');
      if(notes.length){
        var noteBox=document.createElement('p');noteBox.className='price-caution';
        noteBox.textContent=notes.join('');el.before(noteBox);
      }
      drawPriceBands(el,d.cols,last);
      return;
    }
    if(mix){
      var period=document.createElement('div');period.className='sub';
      period.textContent=String(last[0]).slice(0,7)+' · 分产品营收占比';
      el.before(period);
    }
    var html='';
    for(var i=1;i<=d.cols.length&&i<last.length;i++){var v=last[i];
      if(v===null||v===undefined)continue;
      /* v14：单位启发式——列名含%显示%，含样本/数量不标单位，其余用注册表单位 */
      var cn=String(d.cols[i-1]),u=cn.indexOf('%')>=0?'%':((cn.indexOf('样本')>=0||cn.indexOf('数量')>=0||cn.indexOf('总数')>=0)?'':unit);
      var bar=mix?' style="--share:'+Math.max(0,Math.min(100,v))+'%"':'';
      if(u==='%')cn=cn.replace(/%$/,'');
      html+='<li'+bar+'><span>'+escH(cn)+'</span><b>'+fmtN(v,b[1])+'</b>'+(u?'<span class="mu">'+escH(u)+'</span>':'')+'</li>';}
    if(html)el.innerHTML=html;
  }else{
    var note=el.querySelector('[data-multi-note]');
    for(var j=1;j<=d.cols.length&&j<last.length;j++){
      // DRAM 和 NAND 分表发布，各规格按自己的最近有效报价日显示。
      var quote=last;
      if(pid==='P58'){
        for(var q=d.rows.length-1;q>=0;q--){
          if(d.rows[q][j]!=null){quote=d.rows[q];break}
        }
      }
      var v2=quote[j];
      if(v2===null||v2===undefined)continue;
      var sc=document.createElement('div');sc.className='sc';
      var quoteDate=quote[0],spec=d.cols[j-1];
      if(pid==='P58'){
        spec=spec.replace(/均价USD$/,'').replace(/_/g,' ');
        var sla=((DDATA._freshness||{}).P58||{}).sla_days,asOf=(DDATA._snapshot||{}).as_of;
        if(sla>0&&asOf&&Date.parse(asOf)-Date.parse(quote[0])>sla*86400000)quoteDate+=' · 超期';
      }
      sc.innerHTML='<span class="k">'+escH(spec)+'</span><span class="v"><span class="vnum">'+fmtN(v2,b[1])+'</span>'+(unit?'<small>'+escH(unit)+'</small>':'')+'</span><span class="s">'+escH(quoteDate)+'</span>';
      el.insertBefore(sc,note||null);}
  }
});

// 两个榜单使用不同分档，各自绘制，数字直接标在条形旁。缺测与实测 0% 分开显示。
function drawPriceBands(el,columns,row){
  function node(tag,cls,text){
    var item=document.createElement(tag);item.className=cls;
    if(text!==undefined)item.textContent=text;
    return item;
  }
  el.classList.add('price-bands');
  el.replaceChildren();
  ['线材','充电'].forEach(function(key){
    var name=key==='充电'?'手机充电配件':'线材';
    var group=node('li','price-group'),head=node('div','price-head');
    var col=columns.indexOf(key+'均价USD'),mean=col>=0?row[col+1]:null;
    head.append(node('strong','',name),node('span','','均价'),node('b','',mean==null?'—':fmtN(mean,2)+' 美元'));
    group.appendChild(head);
    columns.forEach(function(column,i){
      if(!column.startsWith(key+'_')||!column.endsWith('%'))return;
      var amount=row[i+1];
      var label=column.slice(key.length+1,-1).replace('美元以下',' 美元以下').replace('美元以上',' 美元以上').replace(/(\d)美元$/,'$1 美元').replace('-','–');
      var line=node('div','price-bin'),track=node('span','bin-track');
      track.setAttribute('aria-hidden','true');
      track.style.setProperty('--share',(amount==null?0:Math.min(100,Math.max(0,amount)))+'%');
      line.append(node('span','',label),track,node('b','',amount==null?'—':fmtN(amount,1)+'%'));
      group.appendChild(line);
    });
    el.appendChild(group);
  });
}
