// 35_bind.js —— 渲染器：数值绑定（.val卡片 / .sc指标条 / ticker / statline）
// v14：大数字滚动动画（REDUCE降级）、涨跌chip格式化（▲▼+绝对值，红涨绿跌）、.sc 较前值chip
function v8count(el,to,dec){
  // v21：管理层阅读优先，数字直接显示真实末值，不经过滚动中间帧。
  el.textContent=fmtN(to,dec);
}
function v8dec(b){return (b[1]==null)?2:b[1]}
// 同期字段不跨期补值。仅“最新”允许不同期的独立行情，标明其日期。
function templateValue(pid,key,last){
  var m=/^(字段|最新):(.+)$/.exec(key);
  if(!m)return null;
  var data=DDATA[pid],idx=(data.cols||[]).indexOf(m[2])+1;
  if(idx<1)return '—';
  var row=last;
  if(m[1]==='最新'){
    for(var i=data.rows.length-1;i>=0;i--){
      if(data.rows[i][idx]!=null){row=data.rows[i];break}
    }
  }
  var val=row[idx];
  if(val==null||val==='')return '—';
  var n=Number(val),text=Number.isFinite(n)?fmtN(n,m[2]==='研发技术岗数'?0:null):String(val);
  return row[0]===last[0]?text:row[0]+' · '+text;
}
function applyBind(pid, el, valEl, subEl){
  var s=getSeries(pid);if(!s)return;
  var b=BIND[pid]||[null,null];
  var last=s.rows[s.rows.length-1],v=last[1];
  if(subEl&&subEl.hasAttribute('data-sub-template')){
    var date=String(last[0]),parts={'日期':date,'期间':date.slice(0,7),'年度':date.slice(0,4),'月份':Number(date.slice(5,7))+'月'};
    if(pid==='P37'){
      var scfi=(DDATA._records||{}).P37||{};
      parts['航线日期']=scfi.date===date&&scfi.route_date?scfi.route_date:'日期待核';
    }
    subEl.textContent=subEl.getAttribute('data-sub-template').replace(/\{([^}]+)\}/g,function(_,k){
      return Object.prototype.hasOwnProperty.call(parts,k)?parts[k]:(templateValue(pid,k,last) ?? '');
    }).replace(/—\s*(?:%|元\/吨|亿元|次\/年)/g,'—');
    var timing=(DDATA._freshness||{})[pid];
    if(timing&&timing.freshness_status==='pending'&&timing.next_release){
      var next=document.createElement('span');
      next.style.display='inline-block';
      next.textContent='下次发布 '+timing.next_release;
      subEl.append(document.createTextNode(' '),next);
    }
  }
  if(valEl){
    valEl.innerHTML='<span class="vnum"></span>'+(b[0]?'<span class="unit">'+b[0]+'</span>':'');
    var vn=valEl.querySelector('.vnum');
    if(vn)v8count(vn,v,v8dec(b));
  }
  if(subEl&&s.rows.length>1&&canCompare(el)){
    var pv=s.rows[s.rows.length-2][1];
    var ds=deltaState(v-pv,v8dec(b));
    if(ds){
      var txt=ds.dir==='flat'?('— '+ds.absText):(ds.arrow+' '+(ds.dir==='up'?'+':'')+ds.absText);
      var pill='<span class="dpill '+ds.dir+'">'+txt+'</span>';
      subEl.insertAdjacentHTML('afterbegin',pill+' ');
    }
  }
}
root.querySelectorAll('[data-k]').forEach(function(el){
  var ids=el.getAttribute('data-k').split(' ');var pid='P'+ids[0];
  if(!DDATA[pid])return;
  var valEl=el.querySelector('.val'),subEl=el.querySelector('.sub');
  if(valEl&&BIND[pid])applyBind(pid,el,valEl,subEl);
  if(el.classList.contains('sc')&&BIND[pid]){
    var s=getSeries(pid);if(s){var b=BIND[pid]||[null,null];
      var vEl=el.querySelector('.v');
      if(vEl)vEl.innerHTML='<span class="vnum">'+fmtN(s.rows[s.rows.length-1][1],b[1])+'</span>'+(b[0]?'<small>'+b[0]+'</small>':'');
      var sEl=el.querySelector('.s');
      if(sEl&&!sEl.textContent.includes('·'))sEl.textContent=s.rows[s.rows.length-1][0]+' · '+sEl.textContent;
      /* v14/P0：较前值chip（0变动走中性flat，不误标红涨） */
      if(vEl&&s.rows.length>1&&canCompare(el)){
        var pv=s.rows[s.rows.length-2][1];
        var ds2=deltaState(s.rows[s.rows.length-1][1]-pv,v8dec(b));
        if(ds2){
          var chg=document.createElement('span');
          chg.className='chg '+ds2.dir;
          chg.textContent=ds2.dir==='flat'?('— '+ds2.absText):((ds2.dir==='up'?'▲+':'▼')+ds2.absText);
          vEl.appendChild(chg);
        }
      }
    }
  }
});
root.querySelectorAll('[data-tk]').forEach(function(el){
  var pid=el.getAttribute('data-tk');var s=getSeries(pid);if(!s)return;
  var b=BIND[pid]||[null,null];var v=s.rows[s.rows.length-1][1];
  var vEl=el.querySelector('.v');
  if(vEl){
    if(b[0]==='%'){var ds3=deltaState(v,b[1]);var sign=ds3&&ds3.dir==='up'?'+':'';vEl.textContent=sign+fmtN(v,b[1])+'%';
      vEl.style.color=!ds3||ds3.dir==='flat'?'':(ds3.dir==='up'?'var(--up)':'var(--down)');}
    else vEl.innerHTML='<span class="vnum">'+fmtN(v,b[1])+'</span>'+(b[0]?'<small>'+b[0]+'</small>':'');
  }
});
root.querySelectorAll('[data-vk]').forEach(function(el){
  var pid=el.getAttribute('data-vk');var s=getSeries(pid);if(!s)return;
  var b=BIND[pid]||[null,null];var v=s.rows[s.rows.length-1][1];
  var bEl=el.querySelector('b');if(bEl)bEl.textContent=(v>=0?'':'')+fmtN(v,b[1])+((b[0]==='%')?'%':'');
});
/* v14.1修复：静态日期占位统一刷新。
   背景：骨架ticker日期行、卡JSON指标行标签/指标条说明/环形文案中的日期是构建期占位，
   此前绑定器只刷新数值导致"数值新、日期旧"。此块按各自数据最新一行的日期同步，
   只替换已存在的日期token（前缀日期·来源 / 最新MM-DD /（MM-DD）/（M月）），不动来源等其余文本。 */
(function(){
  function pidOf(host){
    if(!host)return null;
    var p=host.getAttribute('data-tk')||host.getAttribute('data-vk')||host.getAttribute('data-ring');
    if(!p){var dk=host.getAttribute('data-k');p=dk?('P'+String(dk).trim().split(/\s+/)[0].replace(/^P/,'')):null;}
    return p;
  }
  function fresh(el){
    var key=pidOf(el.closest('[data-tk],[data-vk],[data-k],[data-ring]'));
    var s=getSeries(key);
    if(!s||!s.rows||!s.rows.length)return;
    var last=String(s.rows[s.rows.length-1][0]);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(last))return;
    if(el.closest('.tk')||el.closest('.sc')&&/^P2[1-5]$/.test(key)){
      var record=DDATA._records?.[key];
      var origin=record?.date===last&&record.source?record.source:s.src;
      el.textContent=last+' · '+(origin||'来源待核');return;
    }
    var md=last.slice(5,10),mo=Number(last.slice(5,7))+'月',t=el.textContent;
    var out=t.replace(/(^|\s)(\d{1,2}-\d{1,2})(期)?(\s*·)/,'$1'+md+'$3$4')
             .replace(/最新(\d{1,2}-\d{1,2})/,'最新'+md)
             .replace(/（(\d{1,2}-\d{1,2})）/,'（'+md+'）')
             .replace(/（(\d{1,2})月）/,'（'+mo+'）')
             .replace(/(^|\s)(\d{1,2})月(\s*·)/,'$1'+mo+'$3');
    if(out!==t)el.textContent=out;
  }
  root.querySelectorAll('.tk>.s,.sc>.s,.statline>.k,.rs').forEach(fresh);
})();
