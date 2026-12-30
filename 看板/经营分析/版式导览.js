/* 版式导览.js —— 「子母页」双层导览引擎 + 上手引导弹层
 * 第一层：板块母页矩阵（#sectionHub）、左栏模式切换（.sp-rail-mode）与吸顶单子页面包屑（.sp-breadcrumb + .sp-bc-pills）
 * 第二层：板块内分组筛选条（.sec-group-bar），保护 .co-tabs / [data-copanel] / .peer-matrix-card 联动
 * 引导层：零首屏占高「上手指南」按钮（.sp-guide-btn）与原生弹层（#spGuideDialog）
 * 兼容：默认 all 全景 + 全部组态，localStorage 安全降级，无 data-mid / data-module-number 复制，不改 #dnav 内部 DOM。
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'dns.dashboard.subpages.v1';
  var MEM_KEY = '__DNS_DASHBOARD_SUBPAGES_V1__';
  var MODULE_SEL = '.card[data-mid],.cco[data-mid]';

  var mounted = false;
  var dash = null;
  var mainEl = null;
  var ctxObj = null;
  var hubEl = null;
  var breadcrumbEl = null;
  var bcLabelEl = null;
  var bcPillsEl = null;
  var bcPrevBtn = null;
  var bcNextBtn = null;
  var modeAllBtn = null;
  var modeFocusedBtn = null;
  var foldAllBtn = null;
  var railModeEl = null;
  var railAllBtn = null;
  var railFocusedBtn = null;
  var navEl = null;
  var guideBtn = null;
  var guideDialog = null;
  var suppressGuideFocusReturn = false;

  var sections = [];
  var sectionMap = Object.create(null);
  var bcPillMap = Object.create(null);
  var origReveal = null;
  var navSyncFrame = 0;
  var redrawFrame = 0;

  var state = {
    mode: 'all', // 'all' | 'focused'
    activeSection: '',
    groups: Object.create(null), // { [secId]: 'all' | '<index>' }
    collapsed: Object.create(null), // { [secId]: true }
    lastSection: ''
  };

  function readStorage() {
    try {
      var raw = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && typeof parsed.lastSection === 'string') {
          state.lastSection = parsed.lastSection;
        }
      }
    } catch (err) {}
    try {
      if (!state.lastSection && global[MEM_KEY] && typeof global[MEM_KEY].lastSection === 'string') {
        state.lastSection = global[MEM_KEY].lastSection;
      }
    } catch (err) {}
  }

  function writeStorage(lastSection) {
    state.lastSection = lastSection || '';
    var payload = { lastSection: state.lastSection };
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {}
    try { global[MEM_KEY] = payload; } catch (err) {}
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function countModulesIn(node) {
    if (!node) return 0;
    var count = node.matches && node.matches(MODULE_SEL) ? 1 : 0;
    return count + node.querySelectorAll(MODULE_SEL).length;
  }

  function reducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) {
      return false;
    }
  }

  function getPageId() {
    var raw = (global.PAGE_INFO && global.PAGE_INFO.id) || (ctxObj && ctxObj.page) || 'strategy';
    raw = String(raw).toLowerCase();
    return raw === 'index' ? 'strategy' : raw;
  }

  function getPageLabel() {
    var label = (global.PAGE_INFO && global.PAGE_INFO.label) || (ctxObj && ctxObj.department) || '';
    if (label) return String(label);
    var map = {
      strategy: '战略主看板',
      marketing: '市场部看板',
      product: '产品部看板',
      design: '设计部看板',
      hr: '人力部看板'
    };
    return map[getPageId()] || '经营分析看板';
  }

  function isElementVisiblyShown(node) {
    if (!node || !node.isConnected) return false;
    if (node.closest('.sp-hidden-sec') || node.closest('.sp-group-hidden') || node.closest('.sp-sec-collapsed > :not(.sec-head)')) {
      return false;
    }
    var copanel = node.closest('[data-copanel]');
    if (copanel && copanel.hidden) return false;
    return node.clientWidth > 0;
  }

  function redrawVisibleCharts(scope) {
    try {
      global.dispatchEvent(new Event('resize'));
    } catch (err) {}
    if (redrawFrame) global.cancelAnimationFrame(redrawFrame);
    redrawFrame = global.requestAnimationFrame(function () {
      redrawFrame = 0;
      var rootNode = scope || mainEl || dash;
      if (!rootNode) return;
      var fnDrawChart = typeof global.drawChart === 'function' ? global.drawChart : null;
      var fnDrawShare = typeof global.drawShare === 'function' ? global.drawShare : null;
      if (fnDrawChart) {
        var chartNodes = rootNode.querySelectorAll('.chart');
        for (var i = 0; i < chartNodes.length; i++) {
          var chartNode = chartNodes[i];
          if (!isElementVisiblyShown(chartNode)) continue;
          try { fnDrawChart(chartNode, true); } catch (err) {}
        }
      }
      if (fnDrawShare) {
        var shareNodes = rootNode.querySelectorAll('.share');
        for (var j = 0; j < shareNodes.length; j++) {
          var shareNode = shareNodes[j];
          if (!isElementVisiblyShown(shareNode)) continue;
          try { fnDrawShare(shareNode); } catch (err) {}
        }
      }
    });
  }

  function syncNavActive(secId) {
    if (!navEl || !secId) return;
    var links = navEl.querySelectorAll('a[href^="#"]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.classList.contains('dept-entry')) continue;
      var href = a.getAttribute('href') || '';
      var active = href === '#' + secId;
      a.classList.toggle('on', active);
      if (active) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
  }

  function queueNavPin() {
    if (state.mode !== 'focused' || !state.activeSection || navSyncFrame) return;
    navSyncFrame = global.requestAnimationFrame(function () {
      navSyncFrame = 0;
      if (state.mode === 'focused' && state.activeSection) {
        syncNavActive(state.activeSection);
      }
    });
  }

  function areAllCollapsed() {
    if (!sections.length) return false;
    for (var i = 0; i < sections.length; i++) {
      if (!state.collapsed[sections[i].id]) return false;
    }
    return true;
  }

  function updateFoldAllButton() {
    if (!foldAllBtn) return;
    var allClosed = areAllCollapsed();
    foldAllBtn.textContent = allClosed ? '全部展开' : '全部收起';
    foldAllBtn.setAttribute('aria-pressed', String(allClosed));
    foldAllBtn.title = allClosed ? '展开全部板块内容' : '收起全部板块仅留标题行';
  }

  function updateSectionButtons() {
    for (var i = 0; i < sections.length; i++) {
      var info = sections[i];
      var isFocused = state.mode === 'focused';
      if (info.enterBtn) {
        info.enterBtn.textContent = isFocused ? '返回全部 ↙' : '进入子页 ↗';
        info.enterBtn.setAttribute('aria-label', isFocused ? '返回全部板块母页' : '进入 ' + info.title + ' 单子页');
        info.enterBtn.setAttribute('aria-pressed', String(isFocused && state.activeSection === info.id));
      }
      if (info.collapseBtn) {
        var isCollapsed = !!state.collapsed[info.id];
        info.collapseBtn.textContent = isCollapsed ? '展开' : '收起';
        info.collapseBtn.setAttribute('aria-expanded', String(!isCollapsed));
        info.collapseBtn.setAttribute('aria-label', (isCollapsed ? '展开 ' : '收起 ') + info.title + ' 板块');
      }
      if (info.hubCard) {
        var isCurrent = (isFocused && state.activeSection === info.id);
        info.hubCard.classList.toggle('is-active', isCurrent);
        info.hubCard.setAttribute('aria-current', isCurrent ? 'true' : 'false');
      }
      var pill = bcPillMap[info.id];
      if (pill) {
        var isPillActive = (isFocused && state.activeSection === info.id);
        pill.classList.toggle('is-active', isPillActive);
        pill.setAttribute('aria-pressed', String(isPillActive));
        if (isPillActive) pill.setAttribute('aria-current', 'true');
        else pill.removeAttribute('aria-current');
      }
    }
    updateFoldAllButton();
  }

  function updateModeControls() {
    var focused = state.mode === 'focused';
    dash.dataset.subpageMode = focused ? 'focused' : 'all';
    dash.dataset.activeSection = focused ? state.activeSection : '';

    if (modeAllBtn) modeAllBtn.setAttribute('aria-pressed', String(!focused));
    if (modeFocusedBtn) modeFocusedBtn.setAttribute('aria-pressed', String(focused));
    if (railAllBtn) railAllBtn.setAttribute('aria-pressed', String(!focused));
    if (railFocusedBtn) railFocusedBtn.setAttribute('aria-pressed', String(focused));

    if (hubEl) hubEl.hidden = focused;
    if (breadcrumbEl) breadcrumbEl.hidden = !focused;

    if (focused && state.activeSection && sectionMap[state.activeSection]) {
      var idx = sectionMap[state.activeSection].index;
      var info = sections[idx];
      var total = String(sections.length).padStart(2, '0');
      var curNo = info.no || String(idx + 1).padStart(2, '0');
      if (bcLabelEl) {
        bcLabelEl.textContent = '第 ' + curNo + ' / ' + total + ' 子页 · ' + info.title + '（' + info.count + ' 项）';
      }
      if (bcPrevBtn) {
        bcPrevBtn.disabled = idx <= 0;
        if (idx > 0) bcPrevBtn.title = '上一子页：' + sections[idx - 1].title;
        else bcPrevBtn.removeAttribute('title');
      }
      if (bcNextBtn) {
        bcNextBtn.disabled = idx >= sections.length - 1;
        if (idx < sections.length - 1) bcNextBtn.title = '下一子页：' + sections[idx + 1].title;
        else bcNextBtn.removeAttribute('title');
      }
    }
    updateSectionButtons();
  }

  function setCollapsed(secNode, collapsed, opts) {
    if (!secNode || !secNode.id || !sectionMap[secNode.id]) return false;
    var next = !!collapsed;
    if (next) state.collapsed[secNode.id] = true;
    else delete state.collapsed[secNode.id];
    secNode.classList.toggle('sp-sec-collapsed', next);
    updateSectionButtons();
    if (!next && !(opts && opts.silent)) {
      redrawVisibleCharts(secNode);
    }
    return true;
  }

  function setAllCollapsed(collapsed) {
    if (!sections.length) return;
    var next = !!collapsed;
    for (var i = 0; i < sections.length; i++) {
      var info = sections[i];
      if (next) state.collapsed[info.id] = true;
      else delete state.collapsed[info.id];
      info.el.classList.toggle('sp-sec-collapsed', next);
    }
    updateSectionButtons();
    if (!next) {
      redrawVisibleCharts(mainEl);
    }
  }

  function enter(secId, opts) {
    if (!mounted) mount();
    var info = sectionMap[secId];
    if (!info) return false;
    var options = opts || {};

    state.mode = 'focused';
    state.activeSection = info.id;
    writeStorage(info.id);

    for (var i = 0; i < sections.length; i++) {
      var s = sections[i];
      var active = s.id === info.id;
      s.el.classList.toggle('sp-hidden-sec', !active);
      if (active && state.collapsed[s.id]) {
        delete state.collapsed[s.id];
        s.el.classList.remove('sp-sec-collapsed');
      }
    }

    updateModeControls();
    syncNavActive(info.id);
    // 65_nav.js 监听 scroll/resize 后可能重写 aria-current，紧随一帧二次锁定
    global.setTimeout(queueNavPin, 0);
    global.setTimeout(queueNavPin, 120);

    if (options.scroll !== false) {
      var desktopSticky = false;
      try {
        desktopSticky = !!(global.matchMedia && global.matchMedia('(min-width: 1280px)').matches);
      } catch (err) {}
      var target = desktopSticky ? info.el : (breadcrumbEl || info.el);
      if (target && target.scrollIntoView) {
        target.scrollIntoView({
          behavior: reducedMotion() ? 'instant' : 'smooth',
          block: 'start'
        });
      }
    }
    redrawVisibleCharts(info.el);
    return true;
  }

  function showAll(opts) {
    if (!mounted) mount();
    var options = opts || {};
    var prevId = state.activeSection;

    state.mode = 'all';
    state.activeSection = '';
    for (var i = 0; i < sections.length; i++) {
      sections[i].el.classList.remove('sp-hidden-sec');
    }

    updateModeControls();
    if (options.scroll !== false && hubEl) {
      hubEl.scrollIntoView({
        behavior: reducedMotion() ? 'instant' : 'smooth',
        block: 'start'
      });
    }
    if (prevId && sectionMap[prevId] && options.focusHubCard) {
      sectionMap[prevId].hubCard?.focus({ preventScroll: true });
    }
    redrawVisibleCharts(mainEl);
    return true;
  }

  function setGroup(secId, groupKey, opts) {
    if (!mounted) mount();
    var info = sectionMap[secId];
    if (!info || !info.groupBar) return false;
    var key = (groupKey == null || groupKey === '') ? 'all' : String(groupKey);
    var options = opts || {};

    state.groups[secId] = key;
    var children = info.el.children;
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (!child.hasAttribute('data-sp-group')) continue;
      var gIdx = child.getAttribute('data-sp-group');
      var hide = key !== 'all' && gIdx !== key;
      child.classList.toggle('sp-group-hidden', hide);
    }

    var buttons = info.groupBar.querySelectorAll('[data-sp-group-btn]');
    for (var b = 0; b < buttons.length; b++) {
      var btn = buttons[b];
      var active = btn.getAttribute('data-sp-group-btn') === key;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    }

    if (!options.silent) {
      redrawVisibleCharts(info.el);
    }
    return true;
  }

  function revealCard(card) {
    if (!card || !card.isConnected) return false;
    var changed = false;
    var sec = card.closest ? card.closest('section.mod') : null;
    if (sec && sec.id && sectionMap[sec.id]) {
      if (state.mode === 'focused' && state.activeSection !== sec.id) {
        enter(sec.id, { scroll: false });
        changed = true;
      }
      if (sec.classList.contains('sp-sec-collapsed')) {
        setCollapsed(sec, false, { silent: true });
        changed = true;
      }
      var grouped = card.closest('[data-sp-group]');
      if (grouped && grouped.classList.contains('sp-group-hidden')) {
        setGroup(sec.id, 'all', { silent: true });
        changed = true;
      }
    }
    var result = typeof origReveal === 'function' ? origReveal(card) : true;
    if (changed && sec) redrawVisibleCharts(sec);
    return result;
  }

  function installRevealWrapper() {
    var current = global.DNSRevealCard;
    if (typeof current === 'function' && current._spWrapped) return;
    origReveal = typeof current === 'function' ? current : null;
    function wrappedReveal(card) {
      return revealCard(card);
    }
    wrappedReveal._spWrapped = true;
    global.DNSRevealCard = wrappedReveal;
  }

  function setupSectionGroups(info) {
    var sec = info.el;
    var children = Array.prototype.slice.call(sec.children);
    var grpHeadings = children.filter(function (c) { return c.tagName === 'H3' && c.classList.contains('grp'); });
    if (grpHeadings.length < 2) return;

    var groups = [];
    var currentIdx = -1;
    var coGroupIdx = -1;
    var skipNode = function (node) {
      return node.classList.contains('sec-head') ||
        node.id === 'fxCostPanel' ||
        node.classList.contains('roadmap-overview-panel') ||
        node.classList.contains('sec-group-bar');
    };

    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (skipNode(child)) continue;

      if (child.tagName === 'H3' && child.classList.contains('grp')) {
        currentIdx += 1;
        groups.push({
          index: String(currentIdx),
          title: (child.textContent || '').trim() || ('分组 ' + (currentIdx + 1)),
          count: 0,
          nodes: []
        });
      }
      if (currentIdx >= 0) {
        child.setAttribute('data-sp-group', String(currentIdx));
        groups[currentIdx].nodes.push(child);
        if (child.classList.contains('co-tabs') || child.hasAttribute('data-copanel')) {
          coGroupIdx = currentIdx;
        }
      }
    }

    // 特别保护：.co-tabs / [data-copanel] / .peer-matrix-card 强制归属同一分组索引，不破坏公司页签切换
    if (coGroupIdx >= 0) {
      var targetIdx = String(coGroupIdx);
      for (var k = 0; k < children.length; k++) {
        var node = children[k];
        if (skipNode(node)) continue;
        if (node.classList.contains('peer-matrix-card') || node.classList.contains('co-tabs') || node.hasAttribute('data-copanel')) {
          var prevIdx = node.getAttribute('data-sp-group');
          if (prevIdx !== targetIdx) {
            if (prevIdx != null && groups[Number(prevIdx)]) {
              groups[Number(prevIdx)].nodes = groups[Number(prevIdx)].nodes.filter(function (n) { return n !== node; });
            }
            node.setAttribute('data-sp-group', targetIdx);
            if (groups[coGroupIdx].nodes.indexOf(node) < 0) groups[coGroupIdx].nodes.push(node);
          }
        }
      }
    }

    // 按分组统计模块数（仅统计原卡片，不复制 data-mid）
    var totalCount = 0;
    for (var g = 0; g < groups.length; g++) {
      var gCount = 0;
      for (var m = 0; m < groups[g].nodes.length; m++) {
        gCount += countModulesIn(groups[g].nodes[m]);
      }
      groups[g].count = gCount;
      totalCount += gCount;
    }

    var bar = el('div', 'sec-group-bar');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', info.title + ' 内部分组筛选');

    function shortGroupLabel(fullTitle) {
      var trimmed = String(fullTitle || '').trim();
      var shortened = trimmed.replace(/（[^（）]*）\s*$/, '').trim();
      return shortened || trimmed;
    }

    function addGroupBtn(key, label, count, active, fullTitle) {
      var b = el('button', 'sp-grp-btn' + (active ? ' is-active' : ''));
      b.type = 'button';
      b.setAttribute('data-sp-group-btn', key);
      b.setAttribute('aria-pressed', String(active));
      if (fullTitle && fullTitle !== label) b.title = fullTitle;
      b.appendChild(el('span', 'sp-grp-label', label));
      var cSpan = el('span', 'sp-grp-count', String(count));
      b.appendChild(cSpan);
      b.addEventListener('click', function () {
        setGroup(info.id, key);
      });
      bar.appendChild(b);
    }

    addGroupBtn('all', '全部', totalCount || info.count, true);
    for (var p = 0; p < groups.length; p++) {
      var fullGrpTitle = groups[p].title;
      addGroupBtn(groups[p].index, shortGroupLabel(fullGrpTitle), groups[p].count, false, fullGrpTitle);
    }

    var fxPanel = sec.querySelector(':scope > #fxCostPanel');
    var anchor = fxPanel || sec.querySelector(':scope > .sec-head');
    if (anchor) anchor.after(bar);
    else sec.prepend(bar);

    info.groupBar = bar;
    state.groups[info.id] = 'all';
  }

  var HR_RECRUIT_COMPANIES = {
    M062: '安克创新',
    M070: '奥海科技',
    M078: '佳禾智能',
    M086: '海能实业',
    M094: '绿联科技'
  };

  function annotateHrCompanyTags() {
    if (getPageId() !== 'hr') return;
    var hr2 = sectionMap.hr2 && sectionMap.hr2.el;
    if (!hr2) return;
    var keys = Object.keys(HR_RECRUIT_COMPANIES);
    for (var i = 0; i < keys.length; i++) {
      var modNo = keys[i];
      var card = hr2.querySelector('.card[data-module-number="' + modNo + '"],.cco[data-module-number="' + modNo + '"]');
      if (!card) continue;
      var top = card.querySelector('.card-top');
      if (!top || top.querySelector(':scope > .sp-co-tag')) continue;
      var titleEl = top.querySelector('.t');
      if (!titleEl) continue;
      var tag = el('span', 'sp-co-tag', HR_RECRUIT_COMPANIES[modNo]);
      titleEl.before(tag);
    }
  }

  function enhanceSectionHead(info) {
    var head = info.el.querySelector(':scope > .sec-head');
    if (!head || head.querySelector(':scope > .sp-sec-actions')) return;

    var actions = el('div', 'sp-sec-actions');
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', info.title + ' 板块操作');

    var enterBtn = el('button', 'sp-sec-btn sp-sec-enter', '进入子页 ↗');
    enterBtn.type = 'button';
    enterBtn.addEventListener('click', function () {
      if (state.mode === 'focused') showAll();
      else enter(info.id, { scroll: true });
    });

    var collapseBtn = el('button', 'sp-sec-btn sp-sec-collapse', '收起');
    collapseBtn.type = 'button';
    collapseBtn.setAttribute('aria-expanded', 'true');
    collapseBtn.addEventListener('click', function () {
      setCollapsed(info.el, !info.el.classList.contains('sp-sec-collapsed'));
    });

    actions.appendChild(enterBtn);
    actions.appendChild(collapseBtn);
    head.appendChild(actions);

    // 折叠态标题整行点击直接展开（排除操作组与交互元素）
    head.addEventListener('click', function (event) {
      if (state.mode !== 'all' || !info.el.classList.contains('sp-sec-collapsed')) return;
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest('.sp-sec-actions, a, button, input, select, textarea, summary')) return;
      setCollapsed(info.el, false);
    });

    info.enterBtn = enterBtn;
    info.collapseBtn = collapseBtn;
  }

  function buildRailModeSwitcher() {
    var rail = document.getElementById('workspaceNavigation');
    if (!rail || !navEl) return;
    var existing = rail.querySelector(':scope > .sp-rail-mode');
    if (existing) {
      railModeEl = existing;
      railAllBtn = existing.querySelector('[data-sp-mode="all"]');
      railFocusedBtn = existing.querySelector('[data-sp-mode="focused"]');
      return;
    }

    railModeEl = el('div', 'sp-rail-mode');
    railModeEl.setAttribute('role', 'group');
    railModeEl.setAttribute('aria-label', '左栏浏览模式');

    railAllBtn = el('button', 'sp-rail-mode-btn', '全景');
    railAllBtn.type = 'button';
    railAllBtn.setAttribute('data-sp-mode', 'all');
    railAllBtn.setAttribute('aria-pressed', 'true');
    railAllBtn.title = '显示全部板块全景';
    railAllBtn.addEventListener('click', function () { showAll({ scroll: false }); });

    railFocusedBtn = el('button', 'sp-rail-mode-btn', '单子页');
    railFocusedBtn.type = 'button';
    railFocusedBtn.setAttribute('data-sp-mode', 'focused');
    railFocusedBtn.setAttribute('aria-pressed', 'false');
    railFocusedBtn.title = '切换为单子页聚焦阅读';
    railFocusedBtn.addEventListener('click', function () {
      if (state.mode === 'focused') return;
      if (sections.length) enter(sections[0].id, { scroll: true });
    });

    railModeEl.appendChild(railAllBtn);
    railModeEl.appendChild(railFocusedBtn);

    var railHead = rail.querySelector(':scope > .rail-head');
    if (railHead) railHead.after(railModeEl);
    else navEl.before(railModeEl);
  }

  function buildHubAndBreadcrumb() {
    var totalModules = sections.reduce(function (sum, s) { return sum + s.count; }, 0);

    // 板块母页导航卡矩阵（严禁复制 data-mid / data-module-number）
    hubEl = el('section', 'sp-hub');
    hubEl.id = 'sectionHub';
    hubEl.setAttribute('aria-label', '板块总览与子页切换');

    var head = el('div', 'sp-hub-head');
    var titleWrap = el('div', 'sp-hub-heading');
    titleWrap.appendChild(el('h2', 'sp-hub-title', '板块总览与子页切换'));
    titleWrap.appendChild(el('span', 'sp-hub-meta', sections.length + ' 个子页 · ' + totalModules + ' 个模块'));
    titleWrap.appendChild(el('span', 'sp-hub-hint', '点任一板块专注看这一页'));

    var controls = el('div', 'sp-hub-controls');

    var switchGroup = el('div', 'sp-mode-switch');
    switchGroup.setAttribute('role', 'group');
    switchGroup.setAttribute('aria-label', '板块浏览模式');

    modeAllBtn = el('button', 'sp-mode-btn', '全部全景');
    modeAllBtn.type = 'button';
    modeAllBtn.setAttribute('data-sp-mode', 'all');
    modeAllBtn.setAttribute('aria-pressed', 'true');
    modeAllBtn.addEventListener('click', function () { showAll({ scroll: false }); });

    modeFocusedBtn = el('button', 'sp-mode-btn', '单子页聚焦');
    modeFocusedBtn.type = 'button';
    modeFocusedBtn.setAttribute('data-sp-mode', 'focused');
    modeFocusedBtn.setAttribute('aria-pressed', 'false');
    modeFocusedBtn.addEventListener('click', function () {
      if (sections.length) enter(sections[0].id, { scroll: true });
    });

    switchGroup.appendChild(modeAllBtn);
    switchGroup.appendChild(modeFocusedBtn);

    foldAllBtn = el('button', 'sp-fold-all-btn', '全部收起');
    foldAllBtn.type = 'button';
    foldAllBtn.setAttribute('aria-pressed', 'false');
    foldAllBtn.addEventListener('click', function () {
      setAllCollapsed(!areAllCollapsed());
    });

    controls.appendChild(switchGroup);
    controls.appendChild(foldAllBtn);
    head.appendChild(titleWrap);
    head.appendChild(controls);
    hubEl.appendChild(head);

    var grid = el('div', 'sp-hub-grid');
    grid.setAttribute('data-sp-count', String(sections.length));
    for (var i = 0; i < sections.length; i++) {
      (function (info) {
        var card = el('button', 'sp-hub-card');
        card.type = 'button';
        card.setAttribute('data-hub-section', info.id);
        card.setAttribute('aria-current', 'false');

        var top = el('div', 'sp-hub-card-top');
        top.appendChild(el('span', 'sp-hub-no', info.no));
        top.appendChild(el('span', 'sp-hub-count', info.count + ' 项'));

        var title = el('span', 'sp-hub-card-title', info.title);
        var desc = el('span', 'sp-hub-card-desc', info.subtitle || '点击进入该板块独立子页');

        card.appendChild(top);
        card.appendChild(title);
        card.appendChild(desc);

        card.addEventListener('click', function () {
          enter(info.id, { scroll: true });
        });

        grid.appendChild(card);
        info.hubCard = card;
      })(sections[i]);
    }
    hubEl.appendChild(grid);

    // 单子页面包屑 + 序号快切胶囊 + 翻页切换栏
    breadcrumbEl = el('nav', 'sp-breadcrumb');
    breadcrumbEl.hidden = true;
    breadcrumbEl.setAttribute('aria-label', '当前子页导航');

    var backBtn = el('button', 'sp-bc-back', '← 返回全部板块母页');
    backBtn.type = 'button';
    backBtn.setAttribute('data-sp-action', 'all');
    backBtn.addEventListener('click', function () {
      showAll({ scroll: true, focusHubCard: true });
    });

    bcPillsEl = el('div', 'sp-bc-pills');
    bcPillsEl.setAttribute('role', 'group');
    bcPillsEl.setAttribute('aria-label', '子页序号快切');
    bcPillMap = Object.create(null);

    for (var p = 0; p < sections.length; p++) {
      (function (info) {
        var pill = el('button', 'sp-bc-pill', info.no || String(info.index + 1).padStart(2, '0'));
        pill.type = 'button';
        pill.title = info.title;
        pill.setAttribute('data-sp-pill', info.id);
        pill.setAttribute('aria-label', '切换到子页 ' + (info.no || String(info.index + 1).padStart(2, '0')) + ' ' + info.title);
        pill.setAttribute('aria-pressed', 'false');
        pill.addEventListener('click', function () {
          enter(info.id, { scroll: true });
        });
        bcPillsEl.appendChild(pill);
        bcPillMap[info.id] = pill;
      })(sections[p]);
    }

    bcLabelEl = el('div', 'sp-bc-label');
    bcLabelEl.setAttribute('aria-live', 'polite');

    var pager = el('div', 'sp-bc-pager');
    pager.setAttribute('role', 'group');
    pager.setAttribute('aria-label', '子页翻页');

    bcPrevBtn = el('button', 'sp-bc-nav', '‹ 上一子页');
    bcPrevBtn.type = 'button';
    bcPrevBtn.setAttribute('data-sp-action', 'prev');
    bcPrevBtn.addEventListener('click', function () {
      var cur = sectionMap[state.activeSection];
      if (cur && cur.index > 0) enter(sections[cur.index - 1].id, { scroll: true });
    });

    bcNextBtn = el('button', 'sp-bc-nav', '下一子页 ›');
    bcNextBtn.type = 'button';
    bcNextBtn.setAttribute('data-sp-action', 'next');
    bcNextBtn.addEventListener('click', function () {
      var cur = sectionMap[state.activeSection];
      if (cur && cur.index < sections.length - 1) enter(sections[cur.index + 1].id, { scroll: true });
    });

    pager.appendChild(bcPrevBtn);
    pager.appendChild(bcNextBtn);
    breadcrumbEl.appendChild(backBtn);
    breadcrumbEl.appendChild(bcPillsEl);
    breadcrumbEl.appendChild(bcLabelEl);
    breadcrumbEl.appendChild(pager);

    // 挂载位置：在人力页必须放在 #hr-talent 之后，确保 #hr-explorer 仍是首个 .hrt-module
    var hrTalent = mainEl.querySelector(':scope > #hr-talent');
    if (hrTalent) {
      hrTalent.after(hubEl, breadcrumbEl);
    } else if (sections[0] && sections[0].el) {
      sections[0].el.before(hubEl, breadcrumbEl);
    } else {
      mainEl.prepend(hubEl, breadcrumbEl);
    }
  }

  // ==================== 上手指南按钮与原生 <dialog> 弹层 ====================
  function ensureFullStudioMode() {
    try {
      if (dash && dash.getAttribute('data-studio-mode') === 'briefing') {
        if (global.DNSStudio && typeof global.DNSStudio.setMode === 'function') {
          global.DNSStudio.setMode('full');
        }
      }
    } catch (err) {}
  }

  function ensureBossHrChannel() {
    try {
      if (dash && dash.getAttribute('data-hr-channel') === 'zhaopin') {
        var bossBtn = document.querySelector('#dns-hr-channel .da-hroptions button');
        if (bossBtn) bossBtn.click();
      }
    } catch (err) {}
  }

  function pulseHighlight(node) {
    if (!node || !node.classList) return;
    node.classList.remove('sp-guide-pulse');
    void node.offsetWidth;
    node.classList.add('sp-guide-pulse');
    global.setTimeout(function () {
      node.classList.remove('sp-guide-pulse');
    }, 1500);
  }

  function jumpToModule(modNo) {
    ensureFullStudioMode();
    var target = String(modNo || '').toUpperCase();
    var card = dash && dash.querySelector('.card[data-module-number="' + target + '"],.cco[data-module-number="' + target + '"]');
    if (card) {
      revealCard(card);
      try {
        card.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'start' });
      } catch (err) {}
      pulseHighlight(card);
      return true;
    }
    try { global.location.hash = '#module-' + target; } catch (err) {}
    return false;
  }

  function jumpToSectionOrModule(secId, fallbackModNo) {
    ensureFullStudioMode();
    if (secId && sectionMap[secId]) {
      enter(secId, { scroll: true });
      return true;
    }
    if (fallbackModNo) return jumpToModule(fallbackModNo);
    return false;
  }

  function openMarketView(view) {
    ensureFullStudioMode();
    var opened = false;
    try {
      if (ctxObj && typeof ctxObj.open === 'function') {
        ctxObj.open('market', view);
        opened = true;
      }
    } catch (err) {}
    if (!opened) {
      try {
        var marketBtn = document.querySelector('[data-da-tool="market"]');
        if (marketBtn) {
          if (marketBtn.getAttribute('aria-expanded') !== 'true') marketBtn.click();
          opened = true;
        }
        var viewBtn = document.querySelector('[data-market-view="' + view + '"]');
        if (viewBtn) {
          viewBtn.click();
          opened = true;
        }
      } catch (err) {}
    }
    if (!opened) {
      try { global.location.hash = '#work-' + view; } catch (err) {}
      return;
    }
    // 确保挂载完成后的子视角标签准确切到目标 view
    global.setTimeout(function () {
      try {
        var vBtn = document.querySelector('[data-market-view="' + view + '"]');
        if (vBtn && vBtn.getAttribute('aria-pressed') !== 'true') vBtn.click();
      } catch (err) {}
    }, 60);
  }

  function openWorkbenchTool(toolId) {
    ensureFullStudioMode();
    var opened = false;
    try {
      var btn = document.querySelector('[data-da-tool="' + toolId + '"]');
      if (btn) {
        if (btn.getAttribute('aria-expanded') !== 'true') btn.click();
        else {
          var pane = document.getElementById('da-view');
          if (pane && pane.scrollIntoView) pane.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'start' });
        }
        opened = true;
      }
    } catch (err) {}
    if (!opened) {
      try {
        if (ctxObj && typeof ctxObj.open === 'function') {
          ctxObj.open(toolId);
          opened = true;
        }
      } catch (err) {}
    }
    if (!opened) {
      try { global.location.hash = '#work-' + toolId; } catch (err) {}
    }
  }

  function jumpToHrExplorer(viewName) {
    ensureFullStudioMode();
    ensureBossHrChannel();
    global.setTimeout(function () {
      try {
        if (viewName) {
          var tab = document.querySelector('[data-bp-view="' + viewName + '"]');
          if (tab) tab.click();
        }
      } catch (err) {}
      try {
        var panel = document.getElementById('hr-explorer');
        if (panel && panel.scrollIntoView) {
          panel.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'start' });
          pulseHighlight(panel);
        }
      } catch (err) {}
    }, 30);
  }

  function getGuideEntries() {
    var pageId = getPageId();
    if (pageId === 'marketing') {
      return [
        { title: '同款涨降价 M113', desc: '定位同款价格异动与调价幅度', run: function () { jumpToModule('M113'); } },
        { title: '五类市场价格带', desc: '按站点与品类查看价格带分布', run: function () { openMarketView('five'); } },
        { title: '海空运气象 M131', desc: '定位航运气象与季节风险卡片', run: function () { jumpToModule('M131'); } }
      ];
    }
    if (pageId === 'product') {
      return [
        { title: '同款比价与选型', desc: '进入技术标准与选型独立子页', run: function () { jumpToSectionOrModule('product1', 'M113'); } },
        { title: '规格与产品验证', desc: '打开工作台产品验证分析工具', run: function () { openWorkbenchTool('product'); } },
        { title: '技术标准演进 M117', desc: '定位协议与认证演进追踪卡片', run: function () { jumpToModule('M117'); } }
      ];
    }
    if (pageId === 'design') {
      return [
        { title: '设计特征与取舍 M115', desc: '定位核心设计体验与取舍卡片', run: function () { jumpToModule('M115'); } },
        { title: '两款设计对比', desc: '打开工作台设计取舍对比工具', run: function () { openWorkbenchTool('product'); } },
        { title: '拆解原文 M101', desc: '定位竞品结构拆解与实测详情', run: function () { jumpToModule('M101'); } }
      ];
    }
    if (pageId === 'hr') {
      return [
        { title: '岗位与薪酬总览', desc: '滚动至核心招聘分析区', run: function () { jumpToHrExplorer(''); } },
        { title: '五家同业挂牌对比', desc: '进入同业招聘与公告背景子页', run: function () { jumpToSectionOrModule('hr2', 'M062'); } },
        { title: '历史 JD 摘要', desc: '切换至历史职位描述归档视图', run: function () { jumpToHrExplorer('archive'); } }
      ];
    }
    return [
      { title: '竞品量价对比', desc: '打开工作台竞品销售对比', run: function () { openMarketView('rivals'); } },
      { title: '美站业务布局', desc: '查看五大聚焦品类与打法建议', run: function () { openMarketView('usfocus'); } },
      { title: '本周外部重要变化', desc: '进入外部研究专题（M110）', run: function () { jumpToSectionOrModule('m6', 'M110'); } }
    ];
  }

  function createQuestionIcon() {
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    var circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '10');
    circle.setAttribute('cy', '10');
    circle.setAttribute('r', '7.2');

    var path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M7.8 7.8a2.25 2.25 0 0 1 4.4.6c0 1.45-2.2 1.85-2.2 3.3');

    var dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('cx', '10');
    dot.setAttribute('cy', '14.1');
    dot.setAttribute('r', '.65');
    dot.setAttribute('fill', 'currentColor');
    dot.setAttribute('stroke', 'none');

    svg.appendChild(circle);
    svg.appendChild(path);
    svg.appendChild(dot);
    return svg;
  }

  function closeGuideDialog(skipFocusReturn) {
    if (!guideDialog) return;
    suppressGuideFocusReturn = !!skipFocusReturn;
    try {
      if (typeof guideDialog.close === 'function' && guideDialog.open) guideDialog.close();
      else guideDialog.removeAttribute('open');
    } catch (err) {
      guideDialog.removeAttribute('open');
    }
  }

  function openGuideDialog() {
    if (!guideDialog) buildGuideDialog();
    if (!guideDialog) return;
    suppressGuideFocusReturn = false;
    try {
      if (typeof guideDialog.showModal === 'function') {
        if (!guideDialog.open) guideDialog.showModal();
      } else {
        guideDialog.setAttribute('open', '');
      }
    } catch (err) {
      guideDialog.setAttribute('open', '');
    }
    var firstJump = guideDialog.querySelector('.sp-guide-jump');
    if (firstJump) firstJump.focus({ preventScroll: true });
  }

  function buildGuideDialog() {
    if (guideDialog && guideDialog.isConnected) return;
    var existing = document.getElementById('spGuideDialog');
    if (existing) {
      guideDialog = existing;
      return;
    }

    guideDialog = el('dialog', 'sp-guide-dialog');
    guideDialog.id = 'spGuideDialog';
    guideDialog.setAttribute('aria-labelledby', 'spGuideTitle');

    var inner = el('div', 'sp-guide-inner');

    var head = el('div', 'sp-guide-head');
    var heading = el('div', 'sp-guide-heading');
    var title = el('h2', 'sp-guide-title', '上手指南');
    title.id = 'spGuideTitle';
    heading.appendChild(title);
    heading.appendChild(el('p', 'sp-guide-sub', getPageLabel() + ' · 快速找到核心入口'));

    var closeBtn = el('button', 'sp-guide-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭上手指南');
    closeBtn.addEventListener('click', function () { closeGuideDialog(false); });

    head.appendChild(heading);
    head.appendChild(closeBtn);
    inner.appendChild(head);

    // ① 本页先看什么（3 个一键直达按钮）
    var sec1 = el('div', 'sp-guide-section');
    sec1.appendChild(el('h3', 'sp-guide-sec-title', '本页先看什么'));
    var jumpsWrap = el('div', 'sp-guide-jumps');
    var entries = getGuideEntries();
    for (var i = 0; i < entries.length; i++) {
      (function (item, idx) {
        var b = el('button', 'sp-guide-jump');
        b.type = 'button';
        b.appendChild(el('span', 'sp-guide-jump-no', '0' + (idx + 1)));
        var body = el('span', 'sp-guide-jump-body');
        body.appendChild(el('strong', 'sp-guide-jump-title', item.title));
        body.appendChild(el('span', 'sp-guide-jump-desc', item.desc));
        b.appendChild(body);
        b.appendChild(el('span', 'sp-guide-jump-arrow', '↗'));
        b.addEventListener('click', function () {
          closeGuideDialog(true);
          global.requestAnimationFrame(function () {
            try { item.run(); } catch (err) {}
          });
        });
        jumpsWrap.appendChild(b);
      })(entries[i], i);
    }
    sec1.appendChild(jumpsWrap);
    inner.appendChild(sec1);

    // ② 怎么看更省力（三层阅读法）
    var sec2 = el('div', 'sp-guide-section');
    sec2.appendChild(el('h3', 'sp-guide-sec-title', '怎么看更省力'));
    var layers = el('ol', 'sp-guide-layers');
    var tips = [
      ['顶部工作台', '动态筛选与下钻'],
      ['左侧 / 板块母页', '切「单子页聚焦」或「全部收起」'],
      ['板块内分组', '只看关心的小类']
    ];
    for (var t = 0; t < tips.length; t++) {
      var li = el('li', 'sp-guide-layer');
      li.appendChild(el('strong', 'sp-guide-layer-name', tips[t][0]));
      li.appendChild(el('span', 'sp-guide-layer-desc', tips[t][1]));
      layers.appendChild(li);
    }
    sec2.appendChild(layers);
    inner.appendChild(sec2);

    // ③ 三个常用快捷键
    var sec3 = el('div', 'sp-guide-section sp-guide-section-last');
    sec3.appendChild(el('h3', 'sp-guide-sec-title', '三个常用快捷键'));
    var keysWrap = el('div', 'sp-guide-keys');
    var shortcuts = [
      ['/', '全局检索指标/公司/编号'],
      ['Ctrl+K', '悬停实时预览'],
      ['Alt+Q', 'AI 问当前数据']
    ];
    for (var k = 0; k < shortcuts.length; k++) {
      var chip = el('div', 'sp-guide-key-item');
      chip.appendChild(el('kbd', 'sp-guide-kbd', shortcuts[k][0]));
      chip.appendChild(el('span', 'sp-guide-key-desc', shortcuts[k][1]));
      keysWrap.appendChild(chip);
    }
    sec3.appendChild(keysWrap);
    inner.appendChild(sec3);

    guideDialog.appendChild(inner);

    guideDialog.addEventListener('click', function (event) {
      if (event.target === guideDialog) closeGuideDialog(false);
    });
    guideDialog.addEventListener('close', function () {
      var skip = suppressGuideFocusReturn;
      suppressGuideFocusReturn = false;
      if (!skip && guideBtn && guideBtn.isConnected) {
        guideBtn.focus({ preventScroll: true });
      }
    });

    dash.appendChild(guideDialog);
  }

  function placeGuideButton() {
    var quickActions = document.querySelector('#workspaceOverview .studio-action-bar .studio-quick-actions');
    var fallbackHead = hubEl ? hubEl.querySelector(':scope > .sp-hub-head .sp-hub-controls') : null;
    var host = quickActions || fallbackHead;
    if (!host) return false;

    if (!guideBtn) {
      guideBtn = el('button', 'studio-action-pill sp-guide-btn');
      guideBtn.type = 'button';
      guideBtn.title = '打开本页上手指南与常用快捷键';
      guideBtn.setAttribute('aria-haspopup', 'dialog');
      guideBtn.setAttribute('aria-controls', 'spGuideDialog');
      guideBtn.appendChild(createQuestionIcon());
      guideBtn.appendChild(el('span', '', '上手指南'));
      guideBtn.addEventListener('click', openGuideDialog);
    }

    if (guideBtn.parentNode !== host) {
      guideBtn.classList.toggle('sp-guide-btn-fallback', !quickActions);
      host.appendChild(guideBtn);
    }
    return !!quickActions;
  }

  function handleNavClick(event) {
    if (event.defaultPrevented || event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    var link = event.target && event.target.closest ? event.target.closest('a[href^="#"]') : null;
    if (!link || link.classList.contains('dept-entry')) return;
    var targetId = (link.getAttribute('href') || '').slice(1);
    var info = sectionMap[targetId];
    if (!info) return;

    if (state.mode === 'focused') {
      event.preventDefault();
      enter(info.id, { scroll: true });
    } else if (info.el.classList.contains('sp-sec-collapsed')) {
      setCollapsed(info.el, false);
    }
  }

  function handleKeydown(event) {
    if (state.mode !== 'focused' || event.defaultPrevented || event.isComposing) return;
    if (document.querySelector('dialog[open]')) return;
    var t = event.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;

    var cur = sectionMap[state.activeSection];
    if (!cur) return;

    var insideBreadcrumb = breadcrumbEl && breadcrumbEl.contains(t);
    if (!insideBreadcrumb) return;
    if (event.key === 'ArrowLeft') {
      if (cur.index > 0) {
        event.preventDefault();
        enter(sections[cur.index - 1].id, { scroll: true });
      }
    } else if (event.key === 'ArrowRight') {
      if (cur.index < sections.length - 1) {
        event.preventDefault();
        enter(sections[cur.index + 1].id, { scroll: true });
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      showAll({ scroll: true, focusHubCard: true });
    }
  }

  function handleHashChange() {
    var hash = (global.location && global.location.hash) || '';
    if (!hash || hash === '#') return;

    var modMatch = /^#module-(M\d{3})(?:-(P\d+))?$/i.exec(hash);
    if (modMatch) {
      var modNo = modMatch[1].toUpperCase();
      var card = dash.querySelector('.card[data-module-number="' + modNo + '"],.cco[data-module-number="' + modNo + '"]');
      if (card) revealCard(card);
      return;
    }

    var secId = hash.slice(1);
    if (sectionMap[secId]) {
      if (state.mode === 'focused' && state.activeSection !== secId) {
        enter(secId, { scroll: true });
      } else if (sectionMap[secId].el.classList.contains('sp-sec-collapsed')) {
        setCollapsed(sectionMap[secId].el, false);
      }
    }
  }

  function handleFocusPid(event) {
    var raw = event && event.detail && event.detail.pid;
    var match = /^P?(\d+)([a-z]?)$/i.exec(String(raw || '').trim());
    if (!match) return;
    var normPid = 'P' + Number(match[1]) + match[2].toLowerCase();
    var numOnly = String(Number(match[1])) + match[2].toLowerCase();
    var cards = dash.querySelectorAll(MODULE_SEL);
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var sourcePids = (card.getAttribute('data-source-pids') || '').toUpperCase().split(/\s+/);
      var plannedId = (card.getAttribute('data-planned-id') || '').toUpperCase();
      var dataK = (card.getAttribute('data-k') || '').toLowerCase().split(/\s+/);
      if (sourcePids.indexOf(normPid) >= 0 || plannedId === normPid || dataK.indexOf(numOnly) >= 0) {
        revealCard(card);
        break;
      }
    }
  }

  function getState() {
    var groupsCopy = Object.create(null);
    for (var k in state.groups) {
      if (Object.prototype.hasOwnProperty.call(state.groups, k)) groupsCopy[k] = state.groups[k];
    }
    return {
      mode: state.mode,
      activeSection: state.activeSection,
      sections: sections.map(function (s) { return s.id; }),
      groups: groupsCopy,
      collapsed: Object.keys(state.collapsed)
    };
  }

  function mount(ctx) {
    if (ctx && typeof ctx === 'object') ctxObj = ctx;

    dash = document.getElementById('dns-dash');
    if (!dash) return api;
    if (dash.dataset.subpagesReady === '1') {
      installRevealWrapper();
      placeGuideButton();
      return api;
    }

    mainEl = dash.querySelector('.d-main');
    if (!mainEl) return api;

    var secNodes = Array.prototype.slice.call(mainEl.querySelectorAll(':scope > section.mod'));
    if (!secNodes.length) return api;

    readStorage();
    sections = [];
    sectionMap = Object.create(null);

    for (var i = 0; i < secNodes.length; i++) {
      var secEl = secNodes[i];
      if (!secEl.id) continue;
      var head = secEl.querySelector(':scope > .sec-head');
      var noNode = head && head.querySelector('.sec-no');
      var h2Node = head && head.querySelector('h2');
      var pNode = head && head.querySelector('p');
      var info = {
        index: sections.length,
        id: secEl.id,
        el: secEl,
        no: (noNode && noNode.textContent || String(i + 1).padStart(2, '0')).trim(),
        title: (h2Node && h2Node.textContent || secEl.id).trim(),
        subtitle: (pNode && pNode.textContent || '').trim(),
        count: countModulesIn(secEl),
        hubCard: null,
        enterBtn: null,
        collapseBtn: null,
        groupBar: null
      };
      sections.push(info);
      sectionMap[info.id] = info;
    }

    if (!sections.length) return api;

    navEl = document.getElementById('dnav');
    buildHubAndBreadcrumb();
    buildRailModeSwitcher();

    for (var j = 0; j < sections.length; j++) {
      enhanceSectionHead(sections[j]);
      setupSectionGroups(sections[j]);
    }
    annotateHrCompanyTags();

    buildGuideDialog();
    var placedInQuick = placeGuideButton();
    if (!placedInQuick) {
      global.addEventListener('load', function () {
        placeGuideButton();
      }, { once: true });
    }

    if (navEl) navEl.addEventListener('click', handleNavClick);
    global.addEventListener('scroll', queueNavPin, { passive: true });
    global.addEventListener('resize', queueNavPin, { passive: true });
    global.addEventListener('keydown', handleKeydown);
    global.addEventListener('hashchange', handleHashChange);
    dash.addEventListener('dns:focus-pid', handleFocusPid);

    installRevealWrapper();

    // 默认加载必须为全景模式且所有板块分组默认处于「全部」态
    state.mode = 'all';
    state.activeSection = '';
    updateModeControls();

    dash.dataset.subpagesReady = '1';
    mounted = true;
    return api;
  }

  var api = Object.freeze({
    mount: mount,
    enter: enter,
    showAll: showAll,
    setGroup: setGroup,
    revealCard: revealCard,
    getState: getState
  });

  global.DNSSubpages = api;

  // 兜底挂载（总控.js 会优先调用 window.DNSSubpages?.mount?.(info)，幂等防重）
  if (document.readyState === 'complete') {
    mount();
  } else {
    global.addEventListener('load', function () {
      mount();
    }, { once: true });
  }
})(window);
