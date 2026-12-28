// 75_workspace.js —— 本页模块检索与定位；不筛掉卡片，不改数据、布局或溯源。
(function () {
  function initWorkspaceSearch() {
    var workspaceRoot = document.getElementById('dns-dash');
    var input = document.getElementById('moduleSearch');
    var results = document.getElementById('moduleSearchResults');
    var clearButton = document.getElementById('clearModuleSearch');
    var overview = document.getElementById('workspaceOverview');
    if (!workspaceRoot || !input || !results || !clearButton || !overview) return;
    if (input.getAttribute('data-workspace-search-ready') === 'true') return;

    var finder = null;
    var suppressSuggestions = false;
    var composing = false;
    var selectedCard = null;
    var addedTabindex = false;

    function normalized(value) {
      return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function normalizedPid(value) {
      var match = /^P?(\d+)([a-z]?)$/i.exec(String(value || '').trim());
      return match ? 'p' + Number(match[1]) + match[2].toLowerCase() : '';
    }

    // 只索引标题和身份信息。图文正文、新闻标题和数据说明均不进入检索语料。
    var entries = Array.prototype.map.call(workspaceRoot.querySelectorAll('.card[data-mid],.cco[data-mid]'), function (card) {
      var moduleId = card.getAttribute('data-mid') || '';
      var titleNode = card.querySelector('.card-top .t,.cn');
      var title = (titleNode ? titleNode.textContent : moduleId.replace(/^M\d+_/, '')).trim();
      var liveTitle = {'M043':'竞品销售 · 类目走量品牌与销售额','M044':'NOVOO 与同类商品对照'};
      if (liveTitle[card.dataset.moduleNumber] && typeof DDATA !== 'undefined' && DDATA._rivals) title=liveTitle[card.dataset.moduleNumber];
      var section = card.closest('.mod');
      var sectionTitle = section && section.querySelector('.sec-head h2');
      var sectionName = sectionTitle ? sectionTitle.textContent.trim() : '本页模块';
      var panel = card.closest('[data-copanel]');
      var company = panel ? panel.getAttribute('data-copanel') : '';
      var oldId = card.getAttribute('data-legacy-mid') || '';
      var canonicalNumber = card.getAttribute('data-module-number') || '';
      var plannedPid = card.getAttribute('data-planned-id') || '';
      var pids = [];
      [plannedPid, card.getAttribute('data-k'), card.getAttribute('data-source-pids')].forEach(function (value) {
        String(value || '').split(/\s+/).forEach(function (part) {
          var pid = normalizedPid(part);
          if (pid && pids.indexOf(pid) < 0) pids.push(pid);
        });
      });
      var sourceLabel = pids.map(function (pid) { return pid.replace(/^p/, 'P'); }).join(' / ');
      var detail = [sectionName, company, canonicalNumber, plannedPid ? (card.dataset.cardKind==='topic'?'专题 · 原编号 ':'规划 ') + plannedPid : sourceLabel].filter(Boolean).join(' · ');
      return { card: card, id: card.id, moduleId: moduleId, title: title, detail: detail, number: canonicalNumber,
        pids: pids, text: normalized([title, moduleId, oldId, canonicalNumber, sourceLabel, sectionName, company].join(' ')) };
    }).filter(function (entry) { return entry.id && entry.moduleId; });

    function clearSelection() {
      if (selectedCard) {
        selectedCard.classList.remove('workspace-highlight');
        if (addedTabindex && selectedCard.getAttribute('tabindex') === '-1') selectedCard.removeAttribute('tabindex');
      }
      selectedCard = null;
      addedTabindex = false;
    }

    function collapseResults() {
      results.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      overview.setAttribute('data-search-active', 'false');
    }

    function jumpTo(entry, fromLink) {
      collapseResults();
      if (entry.run) { entry.run(); return; }
      var card = entry.card;
      if (window.DNSStudio?.getMode?.()==='briefing') window.DNSStudio.setMode('full');
      if (workspaceRoot.dataset.hrChannel==='zhaopin') workspaceRoot.querySelector('#dns-hr-channel .da-hroptions button')?.click();
      for (var group=card.closest('details');group;group=group.parentElement?.closest('details')) group.open=true;
      if (!card.isConnected) return;
      var panel = card.closest('[data-copanel]');
      if (panel && panel.hidden) {
        var scope = panel.closest('.mod') || workspaceRoot;
        var company = panel.getAttribute('data-copanel');
        var buttons = scope.querySelectorAll('[data-cotab]');
        for (var i = 0; i < buttons.length; i++) {
          if (buttons[i].getAttribute('data-cotab') === company) {
            buttons[i].click();
            break;
          }
        }
        if (panel.hidden) return; // 缺失切换控件时不手改面板状态，也不聚焦隐藏内容。
      }
      if (typeof window.DNSRevealCard === 'function') window.DNSRevealCard(card);
      // 先收起工具栏下拉再定位，保留关键词供再次聚焦或继续输入时检索。
      collapseResults();
      clearSelection();
      selectedCard = card;
      addedTabindex = !card.hasAttribute('tabindex');
      if (addedTabindex) card.setAttribute('tabindex', '-1');
      card.classList.add('workspace-highlight');
      // v29：查询里含本卡的词条号（如 P278）时，一卡多词条的翻页卡翻到该词条所在页
      var pid = entry.pid || '';
      var inner = pid && entry.pids.includes(pid.toLowerCase()) && card.querySelector('[data-k="'+pid.slice(1)+'"]');
      if (pid) workspaceRoot.dispatchEvent(new CustomEvent('dns:focus-pid', { detail: { pid: pid } }));
      workspaceRoot.querySelectorAll('.workspace-sub-hit').forEach(function(n){n.classList.remove('workspace-sub-hit')});
      if (inner) inner.classList.add('workspace-sub-hit');
      window.requestAnimationFrame(function () {
        if (selectedCard !== card || !card.isConnected) return;
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var target=inner||card;
        var large=target.getBoundingClientRect().height > window.innerHeight * .66;
        target.scrollIntoView({ behavior: reduce || fromLink ? 'instant' : 'smooth', block: fromLink || large ? 'start' : 'center', inline: 'nearest' });
        card.focus({ preventScroll: true });
      });
    }

    function find(value) {
      var query=normalized(value);
      if(finder)return finder.find(query);
      if(!query)return [];
      return entries.filter(function(entry){
        return query.split(' ').every(function(term){
          if(/^m\d+$/.test(term))return Number(term.slice(1))===Number(entry.number.slice(1));
          return /^p\d+[a-z]?$/.test(term)?entry.pids.includes(normalizedPid(term)):entry.text.includes(term);
        });
      });
    }
    function renderResults() {
      var query=normalized(input.value),matches=find(query);
      var show=(!suppressSuggestions || query) && (query || matches.length) && document.activeElement===input;
      results.replaceChildren();clearButton.hidden=!input.value;
      results.setAttribute('data-match-count',String(query?matches.length:0));
      if(!show){collapseResults();return}
      results.hidden=false;
      input.setAttribute('aria-expanded','true');
      overview.setAttribute('data-search-active','true');
      var summary=document.createElement('p');
      summary.className=matches.length?'workspace-search-summary':'workspace-search-empty';
      summary.setAttribute('role','status');
      summary.textContent=!query?'常用入口与本页重点':matches.length?
        '共 '+matches.length+' 个结果　 · 　↑ ↓ 选择，回车打开':'没有匹配结果，试试“汇率”“薪酬”或模块编号。';
      if(!query){
        var categories=document.createElement('div');categories.className='workspace-browse';
        categories.setAttribute('role','group');categories.setAttribute('aria-label','按板块浏览');
        workspaceRoot.querySelectorAll('#dnav .tlink:not(.dept-entry)').forEach(function(a){
          var title=a.querySelector('.nav-label')?.textContent.trim(),count=a.querySelector('.nav-count')?.textContent.trim();
          if(!title)return;
          var b=document.createElement('button');b.type='button';b.textContent=title+(count?' '+count:'');
          b.addEventListener('click',function(){input.value=title;input.focus({preventScroll:true});renderResults();input.select()});
          categories.appendChild(b);
        });
        if(categories.childElementCount&&workspaceRoot.dataset.hrChannel!=='zhaopin')results.appendChild(categories);
      }
      results.appendChild(summary);
      var list=document.createElement('ul');
      list.className='workspace-search-list';
      if(!matches.length&&finder)matches=[finder.ask(input.value.trim())];
      matches.forEach(function(entry){
        var item=document.createElement('li');
        item.className='workspace-search-item';
        var button=document.createElement('button');
        button.type='button';button.className='workspace-search-result';
        if(entry.card){
          button.setAttribute('data-workspace-target',entry.id);
          button.setAttribute('data-module-id',entry.moduleId);
          button.setAttribute('aria-controls',entry.id);
        }
        if(entry.pid)button.dataset.matchPid=entry.pid;
        var tag=document.createElement('span'),title=document.createElement('span'),detail=document.createElement('span');
        tag.className='workspace-result-tag';tag.textContent=entry.tag||entry.number||'工具';
        title.className='workspace-result-title';title.textContent=entry.title;
        detail.className='workspace-result-meta';detail.textContent=entry.detail;
        button.append(tag,title,detail);
        button.addEventListener('click',function(){jumpTo(entry)});
        item.appendChild(button);list.appendChild(item);
      });
      results.appendChild(list);
      results.scrollTop=0;
    }
    window.DNSWorkspace=Object.freeze({
      bind:function(api){finder=api;finder.index(entries)},
      find:find, jump:jumpTo, entries:entries,
      open:function(number,pid){
        var entry=entries.find(function(x){return x.number===number});
        if(entry)jumpTo(Object.assign({},entry,{pid:pid||''}),true);
        return !!entry;
      }
    });

    function clearSearch(restoreFocus) {
      input.value = '';
      clearSelection();
      renderResults();
      if (restoreFocus) {suppressSuggestions=true;input.focus({preventScroll:true});suppressSuggestions=false}
      collapseResults();
    }

    function isEditing(target) {
      if (!target || target.nodeType !== 1) return false;
      return /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable ||
        !!target.closest('[role="textbox"]');
    }

    input.setAttribute('aria-controls', results.id);
    var searchBox=input.closest('.module-search');
    document.addEventListener('pointerdown',function(event){
      if(!searchBox.contains(event.target))collapseResults();
    });
    searchBox.addEventListener('focusout',function(event){
      if(event.relatedTarget&&!searchBox.contains(event.relatedTarget))collapseResults();
    });
    input.addEventListener('click',function(){if(!composing&&results.hidden)renderResults()});
    results.addEventListener('keydown',function(e){
      if(e.isComposing||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      var buttons=Array.from(results.querySelectorAll('button'));
      var i=buttons.indexOf(e.target);if(i<0)return;
      e.preventDefault();e.stopPropagation();
      var n=e.key==='Home'?0:e.key==='End'?buttons.length-1:i+(e.key==='ArrowDown'?1:-1);
      if(n<0){input.focus({preventScroll:true});return}
      var next=buttons[Math.min(n,buttons.length-1)];
      next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',behavior:'instant'});
    });
    input.addEventListener('focus', function () { if (!composing) renderResults(); });
    input.addEventListener('compositionstart', function () { composing = true; });
    input.addEventListener('compositionend', function () { composing = false; renderResults(); });
    input.addEventListener('input', function (event) {
      if (!composing && !event.isComposing) renderResults();
    });
    input.addEventListener('keydown', function (event) {
      if (composing || event.isComposing || event.keyCode===229 || results.hidden) return;
      var first=results.querySelector('.workspace-search-result');
      if (!first) return;
      if (event.key==='Enter' || event.key==='ArrowDown') {
        event.preventDefault();
        if(event.key==='Enter')first.click();else first.focus();
      }
    });
    clearButton.addEventListener('click', function () { clearSearch(true); });
    document.addEventListener('keydown', function (event) {
      if (document.querySelector('dialog[open]')) return;
      if (event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 ||
          event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '/' && !isEditing(event.target)) {
        event.preventDefault();
        input.focus({preventScroll:true});input.select();
        return;
      }
      if (event.key === 'Escape' && (input.value || !results.hidden)) {
        if (isEditing(event.target) && event.target !== input) return;
        var fromResults = results.contains(event.target);
        clearSearch(fromResults || event.target === input);
        if (fromResults || event.target === input) event.preventDefault();
      }
    });
    renderResults();
    input.setAttribute('data-workspace-search-ready', 'true');
    // 项目导航与交接文档可以按 M 号打开原位，复用检索的公司切换和折叠区展开逻辑。
    function openFromLink(){
      var m=/^#module-(M\d{3})(?:-(P\d+))?$/i.exec(location.hash);
      if(!m)return;
      var entry=entries.find(function(x){return x.number===m[1].toUpperCase()});
      if(!entry)return;
      if(window.DNSStudio?.getMode?.()==='briefing')window.DNSStudio.setMode('full');
      var group=entry.card.closest('details');
      if(group)group.open=true;
      jumpTo(Object.assign({},entry,{pid:(m[2]||'').toUpperCase()}),true);
    }
    window.addEventListener('hashchange',openFromLink);
    if(document.readyState==='complete')openFromLink();
    else window.addEventListener('load',openFromLink,{once:true});
  }

  // 旧骨架在ENGINE之后补卡片DOM id；等页面初始化完毕再建索引，缺失新控件则安全退出。
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWorkspaceSearch, { once: true });
  else initWorkspaceSearch();
})();
