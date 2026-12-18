// 20_share.js —— 主页显示最新观测期的品牌份额横条；v32 建筑序号索引 + 机构色阶 + 双皮肤适配。
var shareEls=[];
function drawShare(el){
  var pid=el.getAttribute('data-share');var d=DDATA[pid];
  function node(tag,cls,text){var target=document.createElement(tag);if(cls)target.className=cls;if(text!=null)target.textContent=String(text);return target}
  if(!d||!Array.isArray(d.rows)||!d.rows.length||!Array.isArray(d.cols)||!d.cols.length){
    el.replaceChildren(node('div','nodata','暂无有效品牌份额记录'));return;
  }
  var records=d.rows.filter(function(row){return Array.isArray(row)&&row[0]});
  if(!records.length){el.replaceChildren(node('div','nodata','暂无有效品牌份额记录'));return}
  var latest=records.reduce(function(last,row){return String(row[0])>String(last[0])?row:last},records[0]);
  var dark=root.getAttribute('data-theme')==='dark';
  var COLORS=dark
    ?['#E8545C','#F0F2F5','#9EA4B3','#767D8D','#5A6170','#464D5B']
    :['#A31D24','#141517','#4C515A','#6B707B','#8A8E96','#A8ACB3'];
  var OTHER_COLOR=dark?'#32353E':'#D2CEC3';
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
  meta.appendChild(node('span','share-current-unit','份额（%） · 本期从高到低'));
  var totalPercent=entries.reduce(function(sum,x){return sum+(x.value||0)},0);
  if(entries.every(function(x){return x.value!=null})&&Math.abs(totalPercent-100)>.05){
    meta.lastElementChild.textContent='原表取整后合计 '+Number(totalPercent.toFixed(1))+'%';
  }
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
    head.appendChild(node('span','share-value',entry.value==null?'—':String(entry.value)+'%'));
    var track=node('div','share-track'),fill=node('span','share-fill');
    track.setAttribute('aria-hidden','true');fill.style.display='block';fill.style.height='100%';
    fill.style.width=(entry.value==null?0:entry.value)+'%';
    fill.style.backgroundColor=isOther?OTHER_COLOR:COLORS[(brandRank-1)%COLORS.length];
    if(entry.value==null){row.classList.add('share-missing');row.title='该系列本期缺失或不在有效百分比范围内'}
    track.appendChild(fill);row.appendChild(head);row.appendChild(track);list.appendChild(row);
  });
  var note=node('p','share-history-note','仅展示本期份额；历史各期记录见卡片详情。横条以100%为统一基准。');
  el.replaceChildren(meta,list,note);
}
root.querySelectorAll('.sharechart').forEach(function(el){drawShare(el);shareEls.push(el)});
