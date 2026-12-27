// 86_palette.js —— v33 Raycast 级全局命令面板（Ctrl+K / ⌘K）
// 左侧模糊搜索全页模块、P号与快捷指令；右侧实时渲染最新读数、迷你折线图、拆解图或新闻头条，不打断当前阅读流。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  function S() { return window.DNSStudio; }

  var dialogEl = null;
  var items = [];
  var filtered = [];
  var activeIdx = 0;

  function collectItems() {
    var out = [];
    if(typeof window.DNSOpenRivals==='function' && PAGE_INFO.id!=='hr'){
      out.push({kind:'action',id:'act-rivals',title:'竞品销售 · 按品牌和商品核对',meta:'本部门 · Sorftime',
        kw:'竞对 竞争对手 竞品 品牌 单品 销量 销售额 月销 量价 商品 asin anker ugreen 安克 绿联',run:function(){window.DNSOpenRivals()}});
    }
    // 1. 高频快捷指令
    out.push({ kind: 'action', id: 'act-brief', title: '切换高管 1 屏简报 / 全景底稿', meta: '工作台视图', kw: '简报 briefing 高管 总览 模式 切换', run: function () { S().setMode(S().getMode() === 'briefing' ? 'full' : 'briefing'); } });
    out.push({ kind: 'action', id: 'act-cmp-cost', title: '多指标叠加：和宏成本传导（铜 × 汇率 × 原油 × 运价）', meta: '对比沙盘预设', kw: '对比 compare 成本 铜 汇率 原油 运价 叠加', run: function () { if (S().openComparePreset) S().openComparePreset('cost'); } });
    out.push({ kind: 'action', id: 'act-cmp-peers', title: '多指标叠加：上市同业五强营收曲线', meta: '对比沙盘预设', kw: '对比 compare 竞对 同业 安克 绿联 奥海 营收 叠加', run: function () { if (S().openComparePreset) S().openComparePreset('peers'); } });
    out.push({ kind: 'action', id: 'act-present', title: '开启会议室汇报演示模式（← / → 翻页）', meta: '投影大屏', kw: '演示 present 汇报 会议室 投屏 ppt', run: function () { if (S().openPresent) S().openPresent(); } });
    out.push({ kind: 'action', id: 'act-theme', title: '切换暖石画廊 / 暗色指挥舱主题', meta: '外观皮肤', kw: '暗色 亮色 主题 皮肤 dark light theme', run: function () { var b = document.getElementById('themeToggle'); if (b) b.click(); } });
    out.push({ kind: 'action', id: 'act-prov', title: '展开附录 · 数据溯源与新鲜度核验表', meta: '数据溯源', kw: '溯源 附录 来源 逾期 受限 prov appendix', run: function () { var b = document.getElementById('provbtn'); if (b) b.click(); } });

    // 2. 跨部门页面直达
    dash.querySelectorAll('.department-link[data-dashboard-page]').forEach(function (a) {
      if (a.classList.contains('on')) return;
      var label = a.textContent.trim();
      out.push({
        kind: 'dept', id: 'dept-' + a.getAttribute('data-dashboard-page'),
        title: '切换至「' + label + '」', meta: '跨部门视角',
        kw: '部门 切换 看板 ' + label,
        run: function () { a.click(); }
      });
    });

    // 3. 本页全部真实模块（支持实时右侧预览）
    dash.querySelectorAll('.card[data-mid], .cco[data-mid]').forEach(function (card) {
      var mid = card.getAttribute('data-mid') || '';
      var tNode = card.querySelector('.card-top .t, .cn');
      var title = tNode ? tNode.textContent.trim() : mid;
      if(card.classList.contains('da-replaced'))title=card.querySelector('.da-inline h3')?.textContent||title;
      var sec = card.closest('.mod');
      var secTitle = sec && sec.querySelector('.sec-head h2') ? sec.querySelector('.sec-head h2').textContent.trim() : '本页模块';
      var panel = card.closest('[data-copanel]');
      var co = panel ? panel.getAttribute('data-copanel') : '';
      var dk = card.getAttribute('data-k') || '';
      var pid = dk ? ('P' + dk.split(/\s+/)[0]) : (card.getAttribute('data-planned-id') || (card.dataset.sourcePids || '').split(' ')[0]);
      var kind = card.getAttribute('data-card-kind') || '';
      out.push({
        kind: 'module', id: mid, mid: mid, number: card.dataset.moduleNumber, pid: pid, cardKind: kind,
        title: (co ? co + ' · ' : '') + title,
        meta: [secTitle, pid].filter(Boolean).join(' · '),
        kw: [title, mid, card.dataset.legacyMid, secTitle, co, pid, card.dataset.sourcePids].join(' ').toLowerCase(),
        card: card
      });
    });
    return out;
  }

  function renderPreview(item, host) {
    if (!item) {
      host.innerHTML = '<div class="pal-empty">输入关键词搜索指标、M 编号、P 号或快捷指令</div>';
      return;
    }
    if (item.kind === 'action' || item.kind === 'dept') {
      host.innerHTML =
        '<div class="pal-prev-action">'
        + '<span class="br-kicker">' + S().esc(item.meta) + '</span>'
        + '<h3>' + S().esc(item.title) + '</h3>'
        + '<p>按 <b>Enter</b> 或点击下方按钮立即执行该指令。</p>'
        + '<button type="button" class="studio-pill-btn accent" data-pal-exec="1">立即执行 ↵</button>'
        + '</div>';
      var btn = host.querySelector('[data-pal-exec]');
      if (btn) btn.addEventListener('click', function () { dialogEl.close(); item.run(); });
      return;
    }

    var dark = (typeof isDarkVisualMode === 'function') ? isDarkVisualMode(dash) : (dash.getAttribute('data-theme') === 'dark');
    var card = item.card;
    var pid = item.pid;
    var prov = pid ? S().provOf(pid) : null;
    var rows = pid ? S().validRows(pid, 1) : [];
    var isComparable = card && card.getAttribute('data-change') !== 'none';

    var bodyHtml = '';
    if (rows.length >= 1) {
      var last = rows[rows.length - 1];
      var prev = rows.length >= 2 ? rows[rows.length - 2] : null;
      var noTrend = card && card.getAttribute('data-trend') === 'none';
      var isPct = S().isPercentSeries ? S().isPercentSeries(pid) : false;
      var deltaHtml = '';
      if (isComparable && !noTrend && prev) {
        if (isPct) deltaHtml = S().formatDeltaPill(last[1] - prev[1], 2, ' pp');
        else if (prev[1] !== 0) deltaHtml = S().pctPill((last[1] - prev[1]) / Math.abs(prev[1]) * 100, 2);
      }
      var vals = rows.slice(-30).map(function (r) { return r[1]; });
      var col = (isComparable && !noTrend && vals.length >= 2)
        ? S().trendColor(vals[vals.length - 1] - vals[0], dark, 4)
        : (dark ? '#CFD4DE' : '#232428');
      bodyHtml += '<div class="pal-kpi-row">'
        + '<div class="pal-kpi-val"><b>' + S().esc(S().fmtVal(pid, last[1])) + '</b><small>' + S().esc(S().unitOf(pid)) + '</small></div>'
        + deltaHtml
        + '</div>'
        + '<div class="pal-date">最新观测：' + S().esc(last[0]) + ' · 累计 ' + rows.length + ' 个有效点</div>';
      if (vals.length >= 2 && !noTrend) {
        bodyHtml += '<div class="pal-spark-box">' + S().miniSparkSvg(vals, col, 320, 74) + '</div>';
      }
    } else if (item.cardKind === 'review' && typeof REVIEWS !== 'undefined' && REVIEWS[pid] && REVIEWS[pid].items && REVIEWS[pid].items.length) {
      var rItems = REVIEWS[pid].items.slice(0, 3);
      bodyHtml += '<ul class="pal-mini-list">' + rItems.map(function (it) {
        return '<li><b>' + S().esc(it.name) + '</b><small>' + S().esc(it.date || '') + '</small></li>';
      }).join('') + '</ul>';
    } else if (card && card.getAttribute('data-news') && typeof NEWS !== 'undefined') {
      var nItems = (NEWS[card.getAttribute('data-news')] || []).slice(0, 3);
      bodyHtml += '<ul class="pal-mini-list">' + nItems.map(function (it) {
        return '<li><b>' + S().esc(it.title_display || it.title_zh || it.title) + '</b><small>' + S().esc(it.iso || it.date || '') + '</small></li>';
      }).join('') + '</ul>';
    } else {
      var desc = card ? card.querySelector('.desc, .plan-purpose, .cd') : null;
      bodyHtml += '<p class="pal-desc">' + S().esc(desc ? desc.textContent.trim() : '点击下方定位到原卡片查看完整内容与来源。') + '</p>';
    }

    var metaRows = '';
    if (prov) {
      metaRows = '<div class="pal-meta-grid">'
        + '<div><span>来源</span><b>' + S().esc(prov.source || '—') + '</b></div>'
        + '<div><span>频率</span><b>' + S().esc(prov.freq || '—') + '</b></div>'
        + '<div><span>状态</span><b>' + S().esc(prov.status || '—') + '</b></div>'
        + '</div>';
    }

    var canCmp = rows.length >= 2 && card && card.getAttribute('data-article-navigation') !== 'external';
    var hasDetail = !!(card && card.querySelector('button[data-detail-module], button[data-detail-pid]'));

    host.innerHTML =
      '<div class="pal-prev-mod">'
      + '<span class="br-kicker">' + S().esc(item.meta) + '</span>'
      + '<h3>' + S().esc(item.title) + '</h3>'
      + bodyHtml
      + metaRows
      + '<div class="pal-prev-actions">'
      + '<button type="button" class="studio-pill-btn accent" data-pal-jump="1">定位到卡片 ↵</button>'
      + (hasDetail ? '<button type="button" class="studio-pill-btn" data-pal-detail="1">打开详情抽屉</button>' : '')
      + (canCmp ? '<button type="button" class="studio-pill-btn" data-pal-cmp="1">+ 加入同屏对比</button>' : '')
      + '</div></div>';

    var jBtn = host.querySelector('[data-pal-jump]');
    if (jBtn) jBtn.addEventListener('click', function () { dialogEl.close(); S().jumpToModule(item.mid); });
    var dBtn = host.querySelector('[data-pal-detail]');
    if (dBtn) dBtn.addEventListener('click', function () {
      dialogEl.close();
      if (typeof window.DNSRevealCard === 'function') window.DNSRevealCard(card);
      var opener = card.querySelector('button[data-detail-module], button[data-detail-pid]');
      if (opener) opener.click();
    });
    var cBtn = host.querySelector('[data-pal-cmp]');
    if (cBtn) cBtn.addEventListener('click', function () {
      dialogEl.close();
      if (S().toggleComparePid) S().toggleComparePid(pid);
      if (S().openCompare) S().openCompare();
    });
  }

  function paintList() {
    var listEl = dialogEl.querySelector('.pal-list');
    var prevEl = dialogEl.querySelector('.pal-preview');
    if (!filtered.length) {
      listEl.innerHTML = '<div class="pal-empty">未找到匹配指令或模块</div>';
      renderPreview(null, prevEl);
      return;
    }
    if (activeIdx >= filtered.length) activeIdx = 0;
    if (activeIdx < 0) activeIdx = filtered.length - 1;
    listEl.innerHTML = filtered.slice(0, 14).map(function (it, idx) {
      var badge = it.kind === 'action' ? '指令' : (it.kind === 'dept' ? '部门' : (it.number || it.pid || '模块'));
      return '<button type="button" class="pal-item' + (idx === activeIdx ? ' on' : '') + '" data-pal-idx="' + idx + '">'
        + '<span class="pal-item-badge">' + S().esc(badge) + '</span>'
        + '<span class="pal-item-main"><b>' + S().esc(it.title) + '</b><small>' + S().esc(it.meta) + '</small></span>'
        + '</button>';
    }).join('');

    listEl.querySelectorAll('[data-pal-idx]').forEach(function (btn) {
      var idx = Number(btn.getAttribute('data-pal-idx'));
      btn.addEventListener('mouseenter', function () {
        if (activeIdx !== idx) {
          activeIdx = idx;
          listEl.querySelectorAll('.pal-item').forEach(function (x, i) { x.classList.toggle('on', i === activeIdx); });
          renderPreview(filtered[activeIdx], prevEl);
        }
      });
      btn.addEventListener('click', function () { executeItem(filtered[idx]); });
    });
    renderPreview(filtered[activeIdx], prevEl);
  }

  function executeItem(item) {
    if (!item) return;
    dialogEl.close();
    if (item.kind === 'action' || item.kind === 'dept') item.run();
    else S().jumpToModule(item.mid);
  }

  function applyQuery(q) {
    var norm = String(q || '').trim().toLowerCase();
    if (!norm) {
      filtered = items.slice(0, 14);
    } else {
      var terms = norm.split(/\s+/);
      filtered = items.filter(function (it) {
        var hay = (it.title + ' ' + it.meta + ' ' + it.kw).toLowerCase();
        return terms.every(function (t) {
          if (/^m\d+$/.test(t)) return !!it.number && Number(it.number.slice(1)) === Number(t.slice(1));
          if (/^p\d+$/.test(t)) return hay.split(/\s+/).includes('p' + Number(t.slice(1)));
          return hay.indexOf(t) >= 0;
        });
      });
    }
    activeIdx = 0;
    paintList();
  }

  function openPalette() {
    if (!dialogEl) return;
    items = collectItems();
    if (!dialogEl.open) dialogEl.showModal();
    var inp = dialogEl.querySelector('.pal-input');
    if (inp) { inp.value = ''; applyQuery(''); inp.focus(); }
  }

  function initPalette() {
    if (dash.dataset.studioPaletteReady) return;
    dash.dataset.studioPaletteReady = 'true';

    dialogEl = document.createElement('dialog');
    dialogEl.className = 'studio-dialog palette-dialog';
    dialogEl.setAttribute('aria-label', '全局命令与实时预览面板');
    dialogEl.innerHTML =
      '<div class="pal-head">'
      + '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg>'
      + '<input type="search" class="pal-input" placeholder="搜索 M 编号、P 号、模块名、公司或指令…" autocomplete="off" aria-label="搜索命令或指标">'
      + '<button type="button" class="pal-esc" data-pal-close="1">Esc</button>'
      + '</div>'
      + '<div class="pal-body">'
      + '<div class="pal-list" role="listbox" aria-label="匹配结果"></div>'
      + '<div class="pal-preview"></div>'
      + '</div>'
      + '<div class="pal-foot"><span>↑ ↓ 切换预览</span><span>Enter 执行 / 跳转</span><span>支持跨指标实时读数预览，不离开当前位置</span></div>';
    dash.appendChild(dialogEl);

    var inp = dialogEl.querySelector('.pal-input');
    inp.addEventListener('input', function () { applyQuery(inp.value); });
    dialogEl.querySelector('[data-pal-close]').addEventListener('click', function () { dialogEl.close(); });
    dialogEl.addEventListener('click', function (ev) { if (ev.target === dialogEl) dialogEl.close(); });
    dialogEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); dialogEl.close(); return; }
      if (ev.key === 'ArrowDown') { ev.preventDefault(); activeIdx = (activeIdx + 1) % Math.max(1, Math.min(14, filtered.length)); paintList(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); var len = Math.max(1, Math.min(14, filtered.length)); activeIdx = (activeIdx - 1 + len) % len; paintList(); }
      else if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); executeItem(filtered[activeIdx]); }
    });

    // 全局 Ctrl+K / ⌘K 唤起（不覆盖 / 快捷键，保持原搜索测试契约）
    document.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '').toLowerCase() === 'k') {
        if (document.querySelector('dialog[open]') && !dialogEl.open) return;
        ev.preventDefault();
        if (dialogEl.open) dialogEl.close();
        else openPalette();
      }
    });

    if (window.DNSStudio) {
      window.DNSStudio.openPalette = openPalette;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPalette, { once: true });
  else initPalette();
})();
