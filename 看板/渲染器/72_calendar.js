// 72_calendar.js —— 渲染器：议息日历动态覆盖（data-cal 锚点 ← CAL，v18.6）
// P16美联储 / P20欧洲央行：collect_P16_议息日历.py 解析官网日历与决议数据 → 议息日历.json → data.js。
// CAL 有值时覆盖模块JSON静态快照（时间线 + 说明行）；无数据时保留静态兜底不动。
// 锚点约定（v18.9统一）：data-cal 与 data-cal-desc 都存完整P号（如"P16"），与 CAL 键同名——
// v18.6的两套键（锚点存数字/CAL带P前缀）曾致静默失败，现一处同名处处同名。
(function(){
  var calendars=typeof CAL==='undefined'?{}:CAL;
  function safeUrl(value){
    try{var u=new URL(value);return /^https?:$/.test(u.protocol)?u.href:''}catch(e){return ''}
  }
  function localISO(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
  function isoDay(value){
    var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(value||'').trim());
    return m?(m[1]+'-'+m[2]+'-'+m[3]):'';
  }
  // P0：议息新闻 30 天窗口锚定快照基准日（as_of/generated_at/data_as_of/ASOF/抓取时间），杜绝离线单文件跨月失效
  function resolveRefISO(d){
    if(typeof DDATA!=='undefined'&&DDATA&&DDATA._snapshot){
      var s=DDATA._snapshot;
      var hit=isoDay(s.as_of)||isoDay(s.generated_at)||isoDay(s.data_as_of);
      if(hit)return hit;
    }
    if(typeof ASOF==='string'){var a=isoDay(ASOF);if(a)return a;}
    if(d&&d.资讯采集&&d.资讯采集.抓取时间){var c=isoDay(d.资讯采集.抓取时间);if(c)return c;}
    return '';
  }
  function boundsOf(refISO){
    var anchor=refISO;
    if(!anchor){var now=new Date();anchor=localISO(now);}
    var p=anchor.split('-').map(Number);
    var end=new Date(p[0],p[1]-1,p[2]);
    var start=new Date(p[0],p[1]-1,p[2]-30);
    return {upper:localISO(end),lower:localISO(start),year:p[0],anchored:!!refISO};
  }
  function itemDate(it,win,allowUnanchored){
    var rawIso=isoDay(it.iso||'');
    var rawMd=/^(\d{2})-(\d{2})$/.test(String(it.date||'').trim())?String(it.date).trim():'';
    if(!win.anchored&&allowUnanchored){
      if(rawIso){
        var p0=rawIso.split('-').map(Number),d0=new Date(p0[0],p0[1]-1,p0[2]);
        return localISO(d0)===rawIso?rawIso:'';
      }
      if(rawMd){
        var pm=rawMd.split('-').map(Number);
        return (pm[0]>=1&&pm[0]<=12&&pm[1]>=1&&pm[1]<=31)?(win.year+'-'+rawMd):'';
      }
      return '';
    }
    var date=rawIso;
    if(!date&&rawMd){
      date=(win.year-(rawMd>win.upper.slice(5)?1:0))+'-'+rawMd;
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return '';
    var parts=date.split('-').map(Number),parsed=new Date(parts[0],parts[1]-1,parts[2]);
    return localISO(parsed)===date&&date>=win.lower&&date<=win.upper?date:'';
  }
  function fallbackNews(pid,win){
    var bank=pid==='P16'?/\b(?:fed|fomc|federal reserve)\b|美联储|联邦公开市场/i:/\b(?:ecb|european central bank)\b|欧洲央行/i;
    var policy=/\b(?:fomc|monetary policy|interest rates?|discount rate|rate (?:cut|hike|decision)s?)\b|货币政策|议息|利率|加息|降息|决议|纪要/i;
    var seen={},items=[];
    Object.keys(typeof NEWS==='undefined'?{}:NEWS).forEach(function(key){
      (NEWS[key]||[]).forEach(function(it){
        var title=[it.title,it.title_zh].filter(Boolean).join(' '),url=safeUrl(it.url),date=itemDate(it,win,false);
        if(!bank.test(title)||!policy.test(title)||/non-monetary|in addition to decisions setting interest rates|非货币政策/i.test(title)||!url||seen[url]||!date)return;
        var path=new URL(url).pathname;if(!path.replace(/\//g,'')||/\/$/.test(path)||/\/(?:index|home)(?:\.[^/]+)?$/i.test(path))return;
        seen[url]=true;items.push(Object.assign({},it,{iso:date,url:url,source:it.source||new URL(url).hostname}));
      });
    });
    return items.sort(function(a,b){return b.iso.localeCompare(a.iso)});
  }
  root.querySelectorAll('[data-cal]').forEach(function(el){
    var pid=el.getAttribute('data-cal');     // 完整P号，即CAL键
    var d=calendars[pid]||{};
    var win=boundsOf(resolveRefISO(d));
    if(d.时间线&&d.时间线.length){
      el.innerHTML=d.时间线.map(function(it){
        var cls=it.下一个?' class="next"':'';
        return '<li'+cls+'><b>'+escH(it.日期)+'</b>'+escH(it.文本||'')+'</li>';
      }).join('');
    }
    var card=el.closest('.card');   // desc在所在卡内找（多面板同号不漏刷）
    var desc=card&&card.querySelector('[data-cal-desc="'+pid+'"]');
    if(desc&&d.说明)desc.textContent=d.说明;
    if(!card)return;
    card.classList.add('calendar-card');
    var saved=(d.相关新闻||[]).filter(function(it){return it.title&&safeUrl(it.url)&&itemDate(it,win,true)});
    var items=saved.length?saved:fallbackNews(pid,win),info=d.资讯采集||{};
    var section=card.querySelector('[data-calendar-news="'+pid+'"]');
    if(!section){
      section=document.createElement('section');section.className='calendar-news';section.setAttribute('data-calendar-news',pid);
      var foot=card.querySelector('.foot');if(foot)card.insertBefore(section,foot);else card.appendChild(section);
    }
    section.innerHTML='<h4 class="calendar-news-title">相关新闻 · 近30天</h4><ul class="feed calendar-news-feed"></ul>';
    var ul=section.querySelector('ul.feed');
    if(items.length){
      ul.innerHTML=items.map(function(it){
        var zh=it.title_zh&&it.title_zh!==it.title;
        return '<li><a class="fi story-link" href="'+escH(safeUrl(it.url))+'" target="_blank" rel="noopener noreferrer">'
          +'<i class="dchip">'+escH(it.date||(it.iso||'').slice(5))+'</i><span class="story-body">'
          +'<span class="story-title" title="'+escH(zh?it.title_zh+'\n'+it.title:it.title)+'">'+escH(it.title_display||(zh?it.title_zh:it.title))+'</span>'
          +'<small class="story-source">'+escH(it.source||'已有资讯')+(it.translation_status==='needs_review'?' · 英文原题待校译':'')+' · 阅读原文 ↗</small></span></a></li>';
      }).join('');
    }else{
      ul.innerHTML='<li class="feed-empty">暂无新消息</li>';
    }
    if(window.DNSPager)window.DNSPager.mount(ul,{label:(pid==='P16'?'美联储':'欧洲央行')+'相关新闻',kind:'news',variant:'calendar',pageSize:2});
    var notice=document.createElement('p');notice.className='calendar-news-status';
    if(info.状态==='失败')notice.textContent=items.length?'官方资讯暂未更新，当前显示已保存条目。':'官方资讯暂未更新；会议日程与决议说明仍保留。';
    notice.title=notice.textContent;notice.setAttribute('aria-hidden',String(!notice.textContent));section.appendChild(notice);
  });
})();
