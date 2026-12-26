// 精选入口只呈现已有观测和原文，不生成事件判断或新的数据源。
(function(){
  function startReading(){
    function node(tag,cls,text){
      var el=document.createElement(tag);if(cls)el.className=cls;
      if(text!=null)el.textContent=String(text);return el;
    }
    root.querySelectorAll('[data-focus-kind]').forEach(function(box){
      var kind=box.dataset.focusKind,pid=box.dataset.focusPid,body=box.querySelector('.focus-content');
      var card=Array.from(root.querySelectorAll('[data-mid]')).find(function(c){return c.dataset.mid===box.dataset.focusModule});
      if(!body||!card)return;
      if(box.dataset.focusModule==='M062_招聘职位量监测'){
        var items=['P83','P266','P267','P268','P269'].map(function(k){
          var series=DDATA[k],info=(DDATA._freshness||{})[k]||{};
          if(!series||!series.rows.length||info.freshness_status!=='fresh'||info.retained_previous)return null;
          return series.rows[series.rows.length-1];
        });
        var aligned=items.every(function(v){return v&&v[0]===items[0][0]&&Number.isInteger(v[1])});
        var note=aligned?items[0][0]+' · 五家合计 '+fmtN(items.reduce(function(n,v){return n+v[1]},0),0)+' 条非实习挂牌':'各家公司采集日或时效不同，请分开查看';
        body.appendChild(node('p','focus-module-text',note));
        return;
      }
      if(kind==='series'){
        var data=DDATA[pid],rows=data&&data.rows?data.rows.filter(function(r){return r[1]!=null}):[];
        if(!rows.length){body.appendChild(node('p','focus-empty','暂无有效观测'));return}
        var last=rows[rows.length-1],bind=BIND[pid]||['',2];
        var val=node('p','focus-value',(bind[0]==='%'&&Number(last[1])>0?'+':'')+fmtN(Number(last[1]),bind[1]));
        val.appendChild(node('span','focus-unit',bind[0]||''));body.appendChild(val);
        body.appendChild(node('p','focus-date','观测日期 '+last[0]));
        var chart=node('div','chart focus-chart');chart.setAttribute('data-chart',pid);
        if(card.getAttribute('data-change')==='none')chart.setAttribute('data-change','none');
        if(card.getAttribute('data-trend')!=='none'&&rows.length>1){
          body.appendChild(chart);drawChart(chart,true);charts.push(chart);
        }
        var action=box.querySelector('button');action.textContent='查看完整趋势 ↗';
        action.setAttribute('data-detail-pid',pid);action.removeAttribute('data-detail-module');
      }else if(kind==='review'){
        var reviews=typeof REVIEWS!=='undefined'&&REVIEWS[pid],saved=reviews&&reviews.items||[];
        var choices=saved.map(function(it){return {item:it,photo:window.DNSReviewMedia(it)}});
        var choice=choices.find(function(c){return c.photo.src&&c.item.desc})||choices.find(function(c){return c.photo.src})||choices[0];
        var item=choice&&choice.item;
        if(!item){body.appendChild(node('p','focus-empty','当前没有可展示的图文'));box.querySelector('.focus-link-label').textContent='暂无可用原文';return}
        var sourceURL='';
        try{var parsed=new URL(String(item.url||''));if(/^https?:$/.test(parsed.protocol))sourceURL=parsed.href}catch(_){}
        function mediaPlaceholder(reason){
          var text=reason==='pending-review'?'图片待核对':reason==='load-error'
            ?'图片暂未加载'+(sourceURL?' · 点击查看原文':''):(reviews.noimg||'暂无配图');
          var empty=node('div','focus-image-placeholder',text);empty.setAttribute('data-media-state',reason);return empty;
        }
        var src=choice.photo.src;
        if(src){
          var img=node('img','focus-image');img.src=src;img.alt=item.name||'产品图片';img.loading='lazy';img.decoding='async';
          img.setAttribute('data-media-state','loading');
          img.addEventListener('load',function(){img.setAttribute('data-media-state','loaded')},{once:true});
          img.addEventListener('error',function(){img.replaceWith(mediaPlaceholder('load-error'))},{once:true});body.appendChild(img);
        }else{
          body.appendChild(mediaPlaceholder(choice.photo.reason));
        }
        body.appendChild(node('h3','focus-story',item.name));
        body.appendChild(node('p','focus-date',item.date||'发布日期未提供'));
        box.setAttribute('data-article-pid',pid);
        box.setAttribute('data-article-index',String(saved.indexOf(item)));
        if(sourceURL){box.href=sourceURL;box.target='_blank';box.rel='noopener noreferrer';box.setAttribute('aria-label','打开原文：'+(item.name||'图文资料'))}
        else{box.querySelector('.focus-link-label').textContent='原文链接未提供';box.classList.add('source-unavailable')}
      }else if(kind==='top'){
        var top=typeof TOPS!=='undefined'&&TOPS[pid],items=top&&top.items||[];
        if(!items.length){body.appendChild(node('p','focus-empty','当前没有榜单样本'));return}
        var list=node('ol','focus-toplist');
        items.slice(0,3).forEach(function(it){var li=node('li');li.appendChild(node('span','focus-rank',it.rank));
          var entities={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"};
          var title=String(it.title||'').replace(/&(?:amp|lt|gt|quot);|&#39;/g,function(v){return entities[v]});
          li.appendChild(node('span','focus-product',title));li.appendChild(node('b','focus-price',it.price==null?'价格未提供':'$'+it.price));list.appendChild(li)});
        body.appendChild(list);body.appendChild(node('p','focus-date','样本日期 '+(top.date||'未提供')));
        box.querySelector('button').textContent='查看榜单样本 ↗';
      }else{
        var feed=card.querySelector('.feed li .fi span');
        var desc=card.querySelector('.desc');
        body.appendChild(node('p','focus-module-text',feed?feed.textContent:desc?desc.textContent:'查看现有说明与来源入口'));
        var status=card.querySelector('.chip');if(status)body.appendChild(node('p','focus-date',status.textContent));
      }
    });
    // 自然阅读顺序：规划位置放在末尾，单张规划卡原位展开。
    var scopeRoot=(typeof root!=='undefined'&&root)?root:(document.getElementById('dns-dash')||document);
    scopeRoot.querySelectorAll('.plan-details summary').forEach(function(s){s.textContent='查看建设规划'});

    // ===== Wave 1 · FE-B6 规划卡紧凑收起与顶部路线图索引面板（仅用 data-target-mid 定位原件，严禁复制 data-mid） =====
    var planCards=Array.from(scopeRoot.querySelectorAll('.card.planned-card[data-module-status="planned"]'));
    planCards.forEach(function(card){
      var toggle=card.querySelector('.plan-toggle-btn');
      if(!toggle||toggle.getAttribute('data-plan-bound')==='1')return;
      toggle.setAttribute('data-plan-bound','1');
      toggle.addEventListener('click',function(){
        var open=card.classList.toggle('is-plan-open');
        toggle.setAttribute('aria-expanded',open?'true':'false');
        toggle.textContent=open?'收起说明':'展开说明';
      });
    });

    if(planCards.length&&!scopeRoot.querySelector('.roadmap-overview-panel')){
      var pageId=(typeof PAGE_INFO!=='undefined'&&PAGE_INFO&&PAGE_INFO.id)?PAGE_INFO.id:'';
      var analyticsPlans=(typeof window!=='undefined'&&window.DNSAnalytics&&typeof window.DNSAnalytics.getRoadmap==='function')
        ?window.DNSAnalytics.getRoadmap(pageId):[];
      var planGroupByMid=Object.create(null);
      analyticsPlans.forEach(function(item){if(item&&item.mid)planGroupByMid[item.mid]=item;});

      var hostSection=null;
      var sections=Array.from(scopeRoot.querySelectorAll('section.mod'));
      for(var sIdx=0;sIdx<sections.length;sIdx++){
        var secCards=sections[sIdx].querySelectorAll('.card[data-mid],.cco[data-mid]');
        var secPlans=sections[sIdx].querySelectorAll('.card.planned-card[data-module-status="planned"]');
        if(secCards.length>0&&secCards.length===secPlans.length){hostSection=sections[sIdx];break;}
      }
      if(!hostSection)hostSection=planCards[planCards.length-1].closest('section.mod');

      if(hostSection){
        var panel=node('div','roadmap-overview-panel');
        panel.setAttribute('role','region');
        panel.setAttribute('aria-label','本页规划预留路线图索引');

        var pHead=node('div','roadmap-overview-head');
        var pLeft=node('div','roadmap-overview-copy');
        pLeft.appendChild(node('span','roadmap-kicker','ROADMAP INDEX'));
        pLeft.appendChild(node('strong','roadmap-title','本页 '+planCards.length+' 项建设规划路线图（默认紧凑收起，点击直达原位展开）'));
        pHead.appendChild(pLeft);

        var expandAllBtn=node('button','roadmap-expand-all','展开全部说明');
        expandAllBtn.type='button';
        expandAllBtn.setAttribute('aria-pressed','false');
        var allOpen=false;
        expandAllBtn.addEventListener('click',function(){
          allOpen=!allOpen;
          expandAllBtn.setAttribute('aria-pressed',allOpen?'true':'false');
          expandAllBtn.textContent=allOpen?'收起全部说明':'展开全部说明';
          planCards.forEach(function(card){
            card.classList.toggle('is-plan-open',allOpen);
            var btn=card.querySelector('.plan-toggle-btn');
            if(btn){btn.setAttribute('aria-expanded',allOpen?'true':'false');btn.textContent=allOpen?'收起说明':'展开说明';}
          });
        });
        pHead.appendChild(expandAllBtn);
        panel.appendChild(pHead);

        var grid=node('div','roadmap-index-grid');
        planCards.forEach(function(card){
          var mid=card.getAttribute('data-mid')||'';
          var modNo=card.getAttribute('data-module-number')||'';
          var rPid=card.getAttribute('data-planned-id')||'';
          var tNode=card.querySelector(':scope > .card-top > .t');
          var cTitle=tNode?tNode.textContent.trim():mid;
          var coPanel=card.closest('[data-copanel]');
          var secEl=card.closest('section.mod');
          var secH2=secEl&&secEl.querySelector('.sec-head h2');
          var metaFromAnalytics=planGroupByMid[mid];
          var groupLabel=(coPanel&&coPanel.getAttribute('data-copanel'))||(metaFromAnalytics&&metaFromAnalytics.group)||(secH2?secH2.textContent.trim():'规划预留');

          var jump=node('button','roadmap-jump-btn');
          jump.type='button';
          jump.setAttribute('data-target-mid',mid);
          jump.title='定位并展开 '+modNo+'（预留 '+rPid+'）';
          var codeEl=node('span','roadmap-item-code',modNo+(rPid?' · '+rPid:''));
          var nameEl=node('span','roadmap-item-name',cTitle);
          var grpEl=node('span','roadmap-item-group',groupLabel);
          jump.appendChild(codeEl);
          jump.appendChild(nameEl);
          jump.appendChild(grpEl);
          jump.addEventListener('click',function(){
            if(typeof window!=='undefined'&&typeof window.DNSRevealCard==='function'){
              window.DNSRevealCard(card);
            }else{
              if(coPanel&&coPanel.hidden){
                var modScope=coPanel.closest('.mod')||scopeRoot;
                var tabBtn=Array.from(modScope.querySelectorAll('[data-cotab]')).find(function(b){
                  return b.getAttribute('data-cotab')===coPanel.getAttribute('data-copanel');
                });
                if(tabBtn)tabBtn.click();
              }
              card.classList.add('is-plan-open');
              var tb=card.querySelector('.plan-toggle-btn');
              if(tb){tb.setAttribute('aria-expanded','true');tb.textContent='收起说明';}
            }
            var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            card.scrollIntoView({behavior:reduce?'auto':'smooth',block:'center'});
            var detailBtn=card.querySelector('button[data-detail-module]');
            if(detailBtn)detailBtn.focus({preventScroll:true});
          });
          grid.appendChild(jump);
        });
        panel.appendChild(grid);

        var secHead=hostSection.querySelector('.sec-head');
        if(secHead&&secHead.nextSibling)hostSection.insertBefore(panel,secHead.nextSibling);
        else hostSection.appendChild(panel);
      }
    }


    var large=document.getElementById('readingSize');
    if(large)large.addEventListener('click',function(){
      var on=scopeRoot.classList.toggle('large-reading');large.setAttribute('aria-pressed',String(on));
      large.textContent=on?'标准字号':'放大阅读';
      if(typeof charts!=='undefined'&&Array.isArray(charts))charts.forEach(function(el){if(el.clientWidth)drawChart(el,true)});
      if(typeof shareEls!=='undefined'&&Array.isArray(shareEls))shareEls.forEach(function(el){if(el.clientWidth)drawShare(el)});
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startReading,{once:true});else startReading();
})();
