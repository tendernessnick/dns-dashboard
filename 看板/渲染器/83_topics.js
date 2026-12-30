// 83_topics.js —— Wave 5-F 可扩展专题卡型（topic）轻交互层
// 职责：1) 状态/品类/关键词快筛胶囊（纯前端显隐，无数据漂移，键盘可操作，aria-pressed）；
//       2) M111/M112 一键平滑联动聚焦上方五强矩阵或外盘折算诊断面板，并展开折叠区。
//       3) 断网与关 JS 时，服务端静态渲染的完整 HTML 仍直接可读。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function toast(msg) {
    if (!msg) return;
    if (window.DNSStudio && typeof window.DNSStudio.notify === 'function') {
      window.DNSStudio.notify(msg);
      return;
    }
    dash.dispatchEvent(new CustomEvent('dns:studio-toast', { detail: { message: msg } }));
  }

  function expandAncestors(el) {
    var cur = el;
    while (cur && cur !== dash) {
      if (cur.tagName === 'DETAILS' && !cur.open) cur.open = true;
      cur = cur.parentElement;
    }
  }

  function highlightAndScroll(target, msg) {
    if (!target) return false;
    if (dash.getAttribute('data-studio-mode') === 'briefing' &&
        window.DNSStudio && typeof window.DNSStudio.setMode === 'function') {
      window.DNSStudio.setMode('full');
    }
    expandAncestors(target);
    var hadTabindex = target.hasAttribute('tabindex');
    if (!hadTabindex) target.setAttribute('tabindex', '-1');
    target.classList.add('workspace-highlight');
    var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    window.requestAnimationFrame(function () {
      target.scrollIntoView({ behavior: behavior, block: 'center', inline: 'nearest' });
      try { target.focus({ preventScroll: true }); } catch (e) {}
    });
    window.setTimeout(function () {
      target.classList.remove('workspace-highlight');
      if (!hadTabindex && target.getAttribute('tabindex') === '-1') target.removeAttribute('tabindex');
    }, 1800);
    if (msg) toast(msg);
    return true;
  }

  function setGroupPressed(card, group, activeValue) {
    card.querySelectorAll('button[data-topic-filter][data-filter-group="' + group + '"]').forEach(function (btn) {
      var on = btn.getAttribute('data-topic-filter') === activeValue;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  var LIMIT = 4;

  function ensureMoreControl(card, state, onToggle) {
    var wrap = card.querySelector('.topic-more-wrap');
    if (wrap) return wrap;
    var body = card.querySelector('.topic-body') || card;
    wrap = document.createElement('div');
    wrap.className = 'topic-more-wrap';
    wrap.hidden = true;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'topic-more-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', onToggle);
    wrap.appendChild(btn);
    var emptyEl = body.querySelector('.topic-no-match');
    if (emptyEl) body.insertBefore(wrap, emptyEl);
    else body.appendChild(wrap);
    return wrap;
  }

  function applyTruncation(card, items, state, onToggle) {
    var matchedCount = items.length;
    var expanded = !!state.expanded;
    var canToggle = matchedCount > LIMIT;
    items.forEach(function (item, idx) {
      item.classList.toggle('topic-more-hidden', canToggle && !expanded && idx >= LIMIT);
    });
    card.classList.toggle('is-topic-expanded', canToggle && expanded);
    var wrap = card.querySelector('.topic-more-wrap');
    if (canToggle || wrap) {
      wrap = ensureMoreControl(card, state, onToggle);
      wrap.hidden = !canToggle;
      var btn = wrap.querySelector('.topic-more-btn');
      if (btn && canToggle) {
        var rest = matchedCount - LIMIT;
        btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        btn.textContent = expanded
          ? ('收起至前 ' + LIMIT + ' 条 ▴')
          : ('展开其余 ' + rest + ' 条（共 ' + matchedCount + ' 条） ▾');
      }
    }
  }

  function applyFilters(card, state, onToggle) {
    var mode = card.getAttribute('data-topic-mode') || '';
    var countEl = card.querySelector('.topic-filter-count');
    var emptyEl = card.querySelector('.topic-no-match');
    var total = 0;
    var shown = 0;

    if (mode === 'events_timeline') {
      var statusFilter = state.status || 'all';
      var items = Array.prototype.slice.call(card.querySelectorAll('.topic-event-item'));
      var matched = [];
      total = items.length;
      items.forEach(function (item) {
        var st = item.getAttribute('data-status') || '';
        var match = (statusFilter === 'all' || st === statusFilter);
        item.hidden = !match;
        if (!match) item.classList.remove('topic-more-hidden');
        else {
          shown++;
          matched.push(item);
        }
      });
      applyTruncation(card, matched, state, onToggle);
      card.querySelectorAll('.topic-event-group').forEach(function (grp) {
        var matchedInGroup = grp.querySelectorAll('.topic-event-item:not([hidden])');
        var hasMatch = matchedInGroup.length > 0;
        grp.hidden = !hasMatch;
        var hasVisible = false;
        for (var i = 0; i < matchedInGroup.length; i++) {
          if (!matchedInGroup[i].classList.contains('topic-more-hidden')) {
            hasVisible = true;
            break;
          }
        }
        grp.classList.toggle('topic-more-group-hidden', hasMatch && !hasVisible);
      });
    } else if (mode === 'standards_tracker') {
      var stdFilter = state.status || 'all';
      var stdItems = Array.prototype.slice.call(card.querySelectorAll('.topic-std-item'));
      var matchedStd = [];
      total = stdItems.length;
      stdItems.forEach(function (item) {
        var st = item.getAttribute('data-status') || '';
        var match = (stdFilter === 'all' || st === stdFilter);
        item.hidden = !match;
        if (!match) item.classList.remove('topic-more-hidden');
        else {
          shown++;
          matchedStd.push(item);
        }
      });
      applyTruncation(card, matchedStd, state, onToggle);
    } else if (mode === 'theme_matrix') {
      var catFilter = state.category || 'all';
      var kwFilter = state.keyword || 'all';
      var cards = Array.prototype.slice.call(card.querySelectorAll('.topic-theme-card'));
      total = cards.length;
      cards.forEach(function (item) {
        var cat = item.getAttribute('data-category') || '';
        var kws = (item.getAttribute('data-keywords') || '').split('|').filter(Boolean);
        var matchCat = (catFilter === 'all' || cat === catFilter);
        var matchKw = (kwFilter === 'all' || kws.indexOf(kwFilter) >= 0);
        var match = matchCat && matchKw;
        item.hidden = !match;
        if (match) shown++;
      });
    }

    if (countEl && total > 0) {
      countEl.textContent = '显示 ' + shown + ' / ' + total + ' 项';
    }
    if (emptyEl) {
      emptyEl.hidden = !(total > 0 && shown === 0);
    }
  }

  function initTopicCard(card) {
    if (!card || card.dataset.topicBound === '1') return;
    card.dataset.topicBound = '1';
    var state = { status: 'all', category: 'all', keyword: 'all', expanded: false };
    var toggleMore = function () {
      state.expanded = !state.expanded;
      applyFilters(card, state, toggleMore);
    };

    card.querySelectorAll('button[data-topic-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.getAttribute('data-filter-group') || 'status';
        var val = btn.getAttribute('data-topic-filter') || 'all';
        // 点击已激活的非「全部」关键词/状态胶囊支持再次点击恢复全部
        if (val !== 'all' && state[group] === val) val = 'all';
        state[group] = val;
        state.expanded = false;
        setGroupPressed(card, group, val);
        applyFilters(card, state, toggleMore);
      });
    });

    var resetBtn = card.querySelector('button[data-topic-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state = { status: 'all', category: 'all', keyword: 'all', expanded: false };
        ['status', 'category', 'keyword'].forEach(function (g) { setGroupPressed(card, g, 'all'); });
        applyFilters(card, state, toggleMore);
      });
    }

    applyFilters(card, state, toggleMore);
  }

  function handleJump(btn) {
    var targetKey = btn.getAttribute('data-topic-jump') || '';
    var target = null;
    var label = '';

    if (targetKey === 'peerMatrix') {
      target = document.getElementById('peerMatrix') || dash.querySelector('.peer-matrix-card');
      label = '已定位至上市竞对五强同口径对标矩阵';
      if (target) {
        var tab = btn.getAttribute('data-peer-tab');
        var basis = btn.getAttribute('data-peer-basis');
        if (tab) {
          var tabBtn = target.querySelector('[data-pm-tab="' + tab + '"]');
          if (tabBtn) tabBtn.click();
        }
        if (basis) {
          window.requestAnimationFrame(function () {
            var basisBtn = target.querySelector('[data-pm-basis="' + basis + '"]');
            if (basisBtn) basisBtn.click();
          });
        }
      }
    } else if (targetKey === 'fxCostPanel') {
      target = document.getElementById('fxCostPanel');
      label = '已定位至外盘折人民币与期现覆盖诊断面板';
      if (target) {
        var horizon = btn.getAttribute('data-fx-horizon');
        if (horizon) {
          var hBtn = target.querySelector('[data-fx-h="' + horizon + '"]');
          if (hBtn) hBtn.click();
        }
      }
    } else if (targetKey) {
      target = document.getElementById(targetKey);
      label = '已定位至对应专题面板';
    }

    if (!target) {
      toast('当前视图暂未挂载对应联动面板（可能处于基础快照回退模式）');
      return;
    }
    highlightAndScroll(target, label);
  }

  function initTopics() {
    var cards = Array.prototype.slice.call(dash.querySelectorAll('.card.topic-card[data-topic-mode]'));
    if (!cards.length) return;
    cards.forEach(initTopicCard);

    if (dash.dataset.topicDelegated !== '1') {
      dash.dataset.topicDelegated = '1';
      dash.addEventListener('click', function (ev) {
        var jumpBtn = ev.target && ev.target.closest ? ev.target.closest('button[data-topic-jump]') : null;
        if (jumpBtn && dash.contains(jumpBtn)) {
          handleJump(jumpBtn);
        }
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initTopics, { once: true });
  else initTopics();
})();
