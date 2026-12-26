// 88_present.js —— v33 会议室汇报演示模式 + 重点卡片钉选（★） + 图文拆解视觉画廊灯箱 + 榜单价格带快览
// 全部尊重 MEDIA_OMISSIONS、外链安全策略、稳定分页契约与零数据伪造原则。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  function S() { return window.DNSStudio; }

  // ===== 1. 重点钉选按钮（★）注入常规卡片右上角 =====
  function syncPinButtons() {
    dash.querySelectorAll('[data-pin-mid]').forEach(function (btn) {
      var mid = btn.getAttribute('data-pin-mid');
      var on = S().isPinned(mid);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = on ? '★' : '☆';
      btn.title = on ? '已钉选为本周重点（点击取消）' : '钉选为本周重点（将在高管简报与汇报演示优先呈现）';
    });
  }

  function injectCardPins() {
    dash.querySelectorAll('.card[data-mid]').forEach(function (card) {
      if (card.getAttribute('data-module-status') === 'planned') return;
      var top = card.querySelector('.card-top');
      if (!top) return;
      var mid = card.getAttribute('data-mid');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'studio-card-btn pin-btn';
      btn.setAttribute('data-pin-mid', mid);
      btn.setAttribute('aria-label', '钉选本周重点');
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        S().togglePin(mid);
        syncPinButtons();
      });
      (top.querySelector('.card-tools') || top).appendChild(btn);
    });
    syncPinButtons();
    dash.addEventListener('dns:pins-change', syncPinButtons);
  }

  // ===== 2. Amazon 榜单全样本价格带微条 + FE-A5 全样本落点图（严格消费 TOPS[pid].sample_stats + top30_strips[pid].points） =====
  function buildTop30StripSvg(pid, top, stats, cur) {
    if (typeof window === 'undefined' || !window.DNSAnalytics || !DNSAnalytics.isAvailable()) return '';
    var strip = DNSAnalytics.getTop30Strip(pid);
    if (!strip || !Array.isArray(strip.points) || !strip.points.length) return '';
    var minP = stats.min_price, maxP = stats.max_price, midP = stats.median_price;
    if (typeof minP !== 'number' || typeof maxP !== 'number' || maxP < minP) return '';

    var ankerAsins = Object.create(null);
    if (top && Array.isArray(top.items)) {
      top.items.forEach(function (it) {
        if (it && it.asin && /anker/i.test(String(it.title || ''))) {
          ankerAsins[String(it.asin).trim().toUpperCase()] = true;
        }
      });
    }

    var priced = [];
    strip.points.forEach(function (pt) {
      if (typeof pt.price !== 'number' || !Number.isFinite(pt.price) || pt.price <= 0) return;
      var isAnker = (typeof pt.brand === 'string' && /anker/i.test(pt.brand)) || !!ankerAsins[pt.asin];
      priced.push({ rank: pt.rank, asin: pt.asin, price: pt.price, brand: pt.brand, isAnker: isAnker });
    });
    if (!priced.length) return '';

    var q25 = null, q75 = null;
    if (Array.isArray(strip.metrics)) {
      strip.metrics.forEach(function (m) {
        if (!m || typeof m.value !== 'number') return;
        if (/\.(?:q1|q25)$/i.test(m.id)) q25 = m.value;
        else if (/\.(?:q3|q75)$/i.test(m.id)) q75 = m.value;
      });
    }

    var W = 320, H = 36, padL = 10, padR = 10;
    var span = (maxP - minP) || 1;
    function pxOf(val) {
      var clamped = Math.max(minP, Math.min(maxP, val));
      return padL + ((clamped - minP) / span) * (W - padL - padR);
    }

    var svg = '<div class="top30-strip-wrap" role="region" aria-label="Amazon 榜单全样本正价落点分布">'
      + '<svg class="top30-strip-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="榜单 1 至 30 名正价样本落点图">';
    svg += '<line class="top30-axis" x1="' + padL + '" y1="18" x2="' + (W - padR) + '" y2="18"/>';
    if (q25 !== null && q75 !== null && q75 >= q25) {
      var qx1 = pxOf(q25), qx2 = pxOf(q75);
      svg += '<rect class="top30-iqr-box" x="' + qx1.toFixed(1) + '" y="8" width="' + Math.max(2, qx2 - qx1).toFixed(1) + '" height="20" rx="2">'
        + '<title>四分位价格区间 Q1 ' + cur + q25.toFixed(2) + ' — Q3 ' + cur + q75.toFixed(2) + '</title></rect>';
    }
    if (typeof midP === 'number' && Number.isFinite(midP)) {
      var mx = pxOf(midP);
      svg += '<line class="top30-median-line" x1="' + mx.toFixed(1) + '" y1="5" x2="' + mx.toFixed(1) + '" y2="31">'
        + '<title>全样本中位价 ' + cur + midP.toFixed(2) + '</title></line>';
    }
    // 先画普通墨点，再叠画 Anker 高亮绯红实点，确保重点品牌点不被遮挡；price==null 严格不画点
    [false, true].forEach(function (wantAnker) {
      priced.forEach(function (pt) {
        if (pt.isAnker !== wantAnker) return;
        var cx = pxOf(pt.price);
        var cy = 18 + ((pt.rank % 3) - 1) * 4.4;
        var r = pt.isAnker ? 3.7 : 2.8;
        var cls = pt.isAnker ? 'top30-dot is-anker' : 'top30-dot';
        var tip = '#' + pt.rank + ' · ' + pt.asin + (pt.isAnker ? ' · Anker' : (pt.brand ? ' · ' + pt.brand : '')) + ' · ' + cur + pt.price.toFixed(2);
        svg += '<circle class="' + cls + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r + '"><title>' + S().esc(tip) + '</title></circle>';
      });
    });
    svg += '</svg>';

    var missingCnt = strip.points.length - priced.length;
    var footParts = ['正价落点 ' + priced.length + '/' + strip.points.length + ' 席'];
    if (missingCnt > 0) footParts.push('缺价 ' + missingCnt + ' 席未绘点');
    if (q25 !== null && q75 !== null) footParts.push('IQR ' + cur + q25.toFixed(2) + '–' + cur + q75.toFixed(2));
    footParts.push('单日席位价格分布 · 不代表销量');
    svg += '<div class="top30-strip-legend">'
      + '<span class="top30-leg-dots"><i class="dot-anker"></i>Anker 已识别席位 <i class="dot-peer"></i>其余正价席位</span>'
      + '<span class="top30-leg-note">' + S().esc(footParts.join(' · ')) + '</span>'
      + '</div></div>';
    return svg;
  }

  function injectToplistPriceRibbons() {
    if (typeof TOPS === 'undefined') return;
    dash.querySelectorAll('[data-toplist]').forEach(function (ul) {
      var pid = ul.getAttribute('data-toplist');
      var top = TOPS[pid];
      var stats = top && top.sample_stats;
      if (!stats || typeof stats !== 'object') return;
      var minP = stats.min_price, maxP = stats.max_price, midP = stats.median_price;
      if (typeof minP !== 'number' || !Number.isFinite(minP) || typeof maxP !== 'number' || !Number.isFinite(maxP)) return;
      var total = typeof stats.total === 'number' && Number.isFinite(stats.total) ? stats.total : null;
      var ankerCount = typeof stats.anker_count === 'number' && Number.isFinite(stats.anker_count) ? stats.anker_count : null;
      var cur = (!stats.currency || stats.currency === 'USD') ? '$' : (S().esc(stats.currency) + ' ');
      var card = ul.closest('.card');
      var pager = ul.closest('.content-pager');
      if (!card || !pager || card.querySelector('.price-band-ribbon')) return;
      var ribbon = document.createElement('div');
      ribbon.className = 'price-band-ribbon';
      ribbon.innerHTML =
        '<div class="price-band-summary">'
        + '<span>全样本价格带' + (total != null ? '（' + total + ' 条）' : '') + ' <b>' + cur + minP.toFixed(2) + ' — ' + cur + maxP.toFixed(2) + '</b></span>'
        + (typeof midP === 'number' && Number.isFinite(midP) ? '<span>中位价 <b>' + cur + midP.toFixed(2) + '</b></span>' : '')
        + (ankerCount != null && total != null ? '<span class="pb-anker">Anker 占 <b>' + ankerCount + '/' + total + '</b> 席</span>' : '')
        + '</div>'
        + buildTop30StripSvg(pid, top, stats, cur);
      pager.parentNode.insertBefore(ribbon, pager);
    });
  }

  // ===== 3. 拆解 / 评测视觉策展画廊灯箱（Gallery Lightbox） =====
  var galleryDialog = null;

  function openPhoto(img) {
    var viewer = document.createElement('dialog');
    viewer.className = 'studio-dialog gal-viewer';
    viewer.setAttribute('aria-label', img.alt || '查看大图');
    viewer.innerHTML =
      '<div class="studio-dlg-head"><span class="gal-photo-title"></span>'
      + '<button type="button" class="studio-pill-btn" data-photo-size>实际大小</button>'
      + '<button type="button" class="studio-dlg-close">关闭大图 ✕</button></div>'
      + '<div class="gal-photo-body" tabindex="0"></div>';
    viewer.querySelector('.gal-photo-title').textContent = img.alt;
    var body = viewer.querySelector('.gal-photo-body');
    var photo = img.cloneNode();
    photo.className = 'gal-full';
    photo.loading = 'eager';
    var size = viewer.querySelector('[data-photo-size]');
    size.addEventListener('click', function () {
      var actual = body.classList.toggle('gal-actual');
      size.textContent = actual ? '适应窗口' : '实际大小';
      body.scrollTo(0, 0);
    });
    photo.addEventListener('error', function () {
      size.hidden = true;
      body.textContent = '图片暂未加载';
    }, { once: true });
    body.appendChild(photo);
    viewer.querySelector('.studio-dlg-close').addEventListener('click', function () { viewer.close(); });
    viewer.addEventListener('click', function (ev) { if (ev.target === viewer) viewer.close(); });
    viewer.addEventListener('close', function () { viewer.remove(); }, { once: true });
    dash.appendChild(viewer);
    viewer.showModal();
  }

  function openGallery(pid, title) {
    if (!galleryDialog || typeof REVIEWS === 'undefined' || !REVIEWS[pid]) return;
    var r = REVIEWS[pid];
    var allItems = Array.isArray(r.items) ? r.items : [];
    var activeFilter = '全部';

    // 提取高频标签作为筛选胶囊
    var tagCounts = Object.create(null);
    allItems.forEach(function (it) {
      if (it && it.tag) tagCounts[it.tag] = (tagCounts[it.tag] || 0) + 1;
      if (it && Array.isArray(it.chips)) {
        it.chips.slice(0, 2).forEach(function (ch) {
          var t = typeof ch === 'string' ? ch : (ch && ch.t);
          if (t && t.length <= 10) tagCounts[t] = (tagCounts[t] || 0) + 1;
        });
      }
    });
    var filterTags = ['全部'].concat(Object.keys(tagCounts).sort(function (a, b) { return tagCounts[b] - tagCounts[a]; }).slice(0, 6));

    function renderGallery() {
      var list = activeFilter === '全部' ? allItems : allItems.filter(function (it) {
        if (!it) return false;
        if (it.tag === activeFilter) return true;
        if (Array.isArray(it.chips) && it.chips.some(function (ch) { return (typeof ch === 'string' ? ch : (ch && ch.t)) === activeFilter; })) return true;
        return String(it.name || '').indexOf(activeFilter) >= 0;
      });
      var filtersHtml = filterTags.map(function (t) {
        return '<button type="button" class="studio-pill-btn' + (t === activeFilter ? ' accent' : '') + '" data-gal-filter="' + S().esc(t) + '">' + S().esc(t) + '</button>';
      }).join('');

      var cardsHtml = list.map(function (it) {
        var photo = window.DNSReviewMedia(it);
        var url = S().safeUrl(it.url);
        var chips = Array.isArray(it.chips) ? it.chips.slice(0, 4).map(function (ch) {
          var txt = typeof ch === 'string' ? ch : (ch && ch.t);
          return txt ? '<span class="gal-chip">' + S().esc(txt) + '</span>' : '';
        }).join('') : '';
        var media = photo.src
          ? '<button type="button" class="gal-expand" title="查看大图" aria-label="查看大图 · ' + S().esc(it.name || '') + '">'
            + '<img class="gal-img" src="' + S().esc(photo.src) + '" alt="' + S().esc(it.name || '') + '" loading="lazy" decoding="async"></button>'
          : '<div class="gal-noimg">' + (photo.reason === 'pending-review' ? '图片待核对' : photo.reason === 'load-error' ? '图片暂未加载' : '暂无配图') + '</div>';
        return '<article class="gal-card">'
          + '<div class="gal-media">' + media + '</div>'
          + '<div class="gal-info">'
          + '<div class="gal-meta"><span>' + S().esc(it.date || '') + '</span>' + (it.tag ? '<b>' + S().esc(it.tag) + '</b>' : '') + '</div>'
          + '<h3>' + S().esc(it.name || '') + '</h3>'
          + (chips ? '<div class="gal-chips">' + chips + '</div>' : '')
          + (it.desc ? '<p>' + S().esc(it.desc) + '</p>' : '')
          + (url ? '<a class="gal-link" href="' + S().esc(url) + '" target="_blank" rel="noopener noreferrer">阅读原始文章 ↗</a>' : '<span class="gal-link muted">暂无原文链接</span>')
          + '</div></article>';
      }).join('');

      galleryDialog.innerHTML =
        '<div class="studio-dlg-head">'
        + '<div><span class="br-kicker">VISUAL GALLERY · ' + S().esc(pid) + '</span><h2>' + S().esc(title) + '（共 ' + list.length + ' 篇）</h2></div>'
        + '<button type="button" class="studio-dlg-close" data-gal-close="1">关闭 ✕</button>'
        + '</div>'
        + '<div class="gal-filters">' + filtersHtml + '</div>'
        + '<div class="gal-grid">' + (cardsHtml || '<p class="br-empty">当前筛选条件下暂无图文记录</p>') + '</div>';

      galleryDialog.querySelector('[data-gal-close]').addEventListener('click', function () { galleryDialog.close(); });
      galleryDialog.querySelectorAll('.gal-img').forEach(function (img) {
        var button = img.closest('.gal-expand');
        button.addEventListener('click', function () { openPhoto(img); });
        img.addEventListener('error', function () {
          var empty = document.createElement('div');
          empty.className = 'gal-noimg';
          empty.textContent = '图片暂未加载';
          button.replaceWith(empty);
        }, { once: true });
      });
      galleryDialog.querySelectorAll('[data-gal-filter]').forEach(function (b) {
        b.addEventListener('click', function () { activeFilter = b.getAttribute('data-gal-filter'); renderGallery(); });
      });
    }

    if (!galleryDialog.open) galleryDialog.showModal();
    renderGallery();
  }

  function injectReviewGalleries() {
    if (typeof REVIEWS === 'undefined') return;
    dash.querySelectorAll('.card[data-card-kind="review"][data-k]').forEach(function (card) {
      var top = card.querySelector('.card-top');
      if (!top) return;
      var pid = 'P' + card.getAttribute('data-k').split(/\s+/)[0];
      if (!REVIEWS[pid] || !Array.isArray(REVIEWS[pid].items) || !REVIEWS[pid].items.length) return;
      var titleNode = top.querySelector('.t');
      var title = titleNode ? titleNode.textContent.trim() : pid;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'studio-card-btn gallery-btn';
      btn.setAttribute('data-gallery-pid', pid);
      btn.title = '在大图策展画廊中浏览与筛选';
      btn.textContent = '画廊视图';
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openGallery(pid, title);
      });
      (top.querySelector('.card-tools') || top).appendChild(btn);
    });
  }

  // ===== 4. 会议室大屏汇报演示模式（Boardroom Present Mode · ← / → 翻页） =====
  var presentDialog = null;
  var slides = [];
  var slideIdx = 0;

  function buildSlides() {
    var deck = [];
    var pageTitle = (dash.querySelector('.hero-heading h1') || {}).textContent || 'DNS 数据看板';
    var pageSub = (dash.querySelector('.m-sub') || {}).textContent || '';
    var asof = (document.getElementById('asof') || {}).textContent || '';

    // Slide 1: 执行摘要（封面 + 核心成本/异动快览，FIX-FE 严格资格门禁：留值/未知/冻结绝不进当前异动封面）
    deck.push({
      id: 'cover',
      kicker: 'EXECUTIVE BRIEFING',
      title: pageTitle.trim(),
      subtitle: pageSub.trim() + (asof ? ' · 全库最新观测 ' + asof.trim() : ''),
      render: function (stage) {
        var cost = S().computeCostLens();
        var movers = S().computeTopMovers(4);
        var items = cost.length ? cost : movers;
        var gridHtml = items.length
          ? ('<div class="pr-cover-grid">'
            + items.map(function (it) {
                var pct = it.pct;
                return '<div class="pr-kpi-card">'
                  + '<span class="pr-kpi-lbl">' + S().esc(it.name || it.title) + (it.notChecked ? ' <small class="pr-nc-tag">未核验</small>' : '') + '</span>'
                  + '<div class="pr-kpi-val"><b>' + S().esc(it.val) + '</b><small>' + S().esc(it.unit) + '</small></div>'
                  + '<div class="pr-kpi-foot">'
                  + (pct != null ? S().pctPill(pct, 2) : '')
                  + '<span>' + S().esc([it.date, it.hint].filter(Boolean).join(' · ')) + '</span></div></div>';
              }).join('')
            + '</div>')
          : '<div class="pr-empty-gate">当前页面无可验证的在期异动或成本序列（留值、超期与日期未知项已按治理门禁隔离，详见各原始卡片历史归档）。</div>';
        stage.innerHTML = gridHtml
          + '<p class="pr-cover-note">键盘 <b>← / →</b> 切换演示页 · 所有图表均支持鼠标悬停实时查值 · <b>Esc</b> 退出演示</p>';
      }
    });

    // Slide 2: 若当前页包含五强竞对，生成同业横向对标投影页（严格同报告期 + 归母净利占营收比命名 + 未核验标注）
    if (dash.querySelector('.co-tabs')) {
      deck.push({
        id: 'peers',
        kicker: 'PEER BENCHMARK MATRIX · 未核验 · 同报告期公开财报对照',
        title: '上市同业五强同报告期核心指标对照',
        subtitle: '安克创新 · 奥海科技 · 佳禾智能 · 海能实业 · 绿联科技（归母净利占营收比 ≠ 毛利率/合并净利率）',
        render: function (stage) {
          var peers = S().collectPeers();
          if (!peers.length) {
            stage.innerHTML = '<div class="pr-empty-gate">当前快照无通过时效资格的五强同报告期财报记录。</div>';
            return;
          }
          var rows = peers.map(function (p) {
            return '<tr><td><b>' + S().esc(p.name) + '</b> <small>' + S().esc(p.code) + '</small></td>'
              + '<td>' + S().esc(p.revDate || '—') + '</td>'
              + '<td><b>' + (p.revVal == null ? '—' : p.revVal.toFixed(2) + ' 亿') + '</b></td>'
              + '<td>' + (p.revYoy != null ? S().pctPill(p.revYoy, 1) : '—') + '</td>'
              + '<td><b>' + (p.npVal == null ? '—' : p.npVal.toFixed(2) + ' 亿') + '</b></td>'
              + '<td>' + (p.parentShare == null ? '—' : p.parentShare.toFixed(2) + '%') + '</td></tr>';
          }).join('');
          stage.innerHTML = '<div class="pr-table-wrap"><table class="pr-table"><thead><tr><th>公司（固定顺序）</th><th>报告期末</th><th>累计营收</th><th>累计营收同比</th><th>累计归母净利</th><th>归母净利占营收比</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
        }
      });
    }

    // Slide 3..N: 优先展示已通过严格资格门禁的「重点钉选」卡片，其次精选在期趋势卡（留值/未知/冻结绝不误作健康演示页）
    function isCardSlideEligible(card) {
      if (!card || card.getAttribute('data-module-status') === 'planned') return false;
      var pids = (card.getAttribute('data-source-pids') || '').split(/\s+/).filter(Boolean);
      if (!pids.length) {
        var dk0 = card.getAttribute('data-k') || '';
        if (dk0) pids = dk0.split(/\s+/).filter(Boolean).map(function (x) { return 'P' + x; });
      }
      if (!pids.length) return false;
      return pids.every(function (p) {
        return typeof isAnalyticsEligible === 'function' && isAnalyticsEligible(p);
      });
    }

    var mids = S().getPins().filter(function (mid) {
      var c = dash.querySelector('.card[data-mid="' + mid + '"]');
      return isCardSlideEligible(c);
    });
    if (!mids.length) {
      var seenP = Object.create(null);
      dash.querySelectorAll('.card[data-mid][data-k]').forEach(function (card) {
        if (mids.length >= 6) return;
        if (card.closest('[data-copanel][hidden]')) return;
        if (!isCardSlideEligible(card)) return;
        var pid = 'P' + card.getAttribute('data-k').split(/\s+/)[0];
        if (seenP[pid] || S().validRows(pid, 1).length < 4) return;
        seenP[pid] = true;
        mids.push(card.getAttribute('data-mid'));
      });
    }

    mids.forEach(function (mid) {
      var card = dash.querySelector('.card[data-mid="' + mid + '"]');
      if (!card) return;
      var t = (card.querySelector('.card-top .t') || {}).textContent || mid;
      var sec = card.closest('.mod');
      var secT = (sec && sec.querySelector('.sec-head h2') ? sec.querySelector('.sec-head h2').textContent : '重点指标').trim();
      var dk = card.getAttribute('data-k') || '';
      var pid = dk ? ('P' + dk.split(/\s+/)[0]) : '';
      var rows = pid ? S().validRows(pid, 1) : [];
      var prov = pid ? S().provOf(pid) : null;
      deck.push({
        id: 'mod-' + mid,
        kicker: (S().isPinned(mid) ? '★ 重点钉选 · ' : '') + secT + ' · ' + card.dataset.moduleNumber + (pid ? ' · ' + pid : ''),
        title: t.trim(),
        subtitle: prov ? ('数据来源：' + (prov.source || '—') + ' · 频率：' + (prov.freq || '—')) : '',
        render: function (stage) {
          var noTrend = card.getAttribute('data-trend') === 'none';
          if (rows.length >= 2 && !noTrend && typeof drawChart === 'function') {
            var last = rows[rows.length - 1];
            var prev = rows[rows.length - 2];
            var comparable = card.getAttribute('data-change') !== 'none';
            var isPct = S().isPercentSeries ? S().isPercentSeries(pid) : false;
            var deltaPill = '';
            if (comparable) {
              if (isPct) deltaPill = S().formatDeltaPill(last[1] - prev[1], 2, ' pp');
              else if (prev[1] !== 0) deltaPill = S().pctPill((last[1] - prev[1]) / Math.abs(prev[1]) * 100, 2);
            }
            stage.innerHTML =
              '<div class="pr-chart-hero">'
              + '<div class="pr-hero-val"><b>' + S().esc(S().fmtVal(pid, last[1])) + '</b><small>' + S().esc(S().unitOf(pid)) + '</small>'
              + deltaPill
              + '</div><span class="pr-hero-dt">最新观测：' + S().esc(last[0]) + ' · 共 ' + rows.length + ' 期实测</span></div>'
              + '<div class="chart pr-big-chart" data-chart="' + S().esc(pid) + '"' + (comparable ? '' : ' data-change="none"') + '></div>';
            var ch = stage.querySelector('.pr-big-chart');
            window.requestAnimationFrame(function () {
              if (ch && ch.clientWidth > 0) drawChart(ch, true);
            });
          } else {
            var desc = card.querySelector('.desc, .sub');
            stage.innerHTML = '<div class="pr-text-stage">'
              + (card.querySelector('.val') ? '<div class="pr-hero-val"><b>' + S().esc(card.querySelector('.val').textContent.trim()) + '</b></div>' : '')
              + '<p>' + S().esc(desc ? desc.textContent.trim() : '详见原看板卡片数据与来源链接。') + '</p></div>';
          }
        }
      });
    });
    return deck;
  }

  function renderSlide() {
    if (!presentDialog || !slides.length) return;
    if (slideIdx < 0) slideIdx = slides.length - 1;
    if (slideIdx >= slides.length) slideIdx = 0;
    var s = slides[slideIdx];
    var pct = Math.round(((slideIdx + 1) / slides.length) * 100);
    presentDialog.innerHTML =
      '<div class="pr-bar"><span class="pr-bar-fill" style="width:' + pct + '%"></span></div>'
      + '<div class="pr-top">'
      + '<div class="pr-brand">DNS 深圳和宏 · 会议室汇报模式</div>'
      + '<div class="pr-dots">' + slides.map(function (sl, i) {
          return '<button type="button" class="pr-dot' + (i === slideIdx ? ' on' : '') + '" data-pr-goto="' + i + '" title="' + S().esc(sl.title) + '">' + (i + 1) + '</button>';
        }).join('') + '</div>'
      + '<button type="button" class="studio-dlg-close" data-pr-close="1">退出演示 (Esc)</button>'
      + '</div>'
      + '<div class="pr-main">'
      + '<div class="pr-head"><span class="br-kicker">' + S().esc(s.kicker) + '</span><h2>' + S().esc(s.title) + '</h2>'
      + (s.subtitle ? '<p>' + S().esc(s.subtitle) + '</p>' : '') + '</div>'
      + '<div class="pr-stage"></div>'
      + '</div>'
      + '<div class="pr-foot">'
      + '<button type="button" class="studio-pill-btn" data-pr-prev="1">← 上一页</button>'
      + '<span class="pr-counter">第 ' + (slideIdx + 1) + ' / ' + slides.length + ' 页</span>'
      + '<button type="button" class="studio-pill-btn accent" data-pr-next="1">下一页 →</button>'
      + '</div>';

    s.render(presentDialog.querySelector('.pr-stage'));
    presentDialog.querySelector('[data-pr-close]').addEventListener('click', function () { presentDialog.close(); });
    presentDialog.querySelector('[data-pr-prev]').addEventListener('click', function () { slideIdx--; renderSlide(); });
    presentDialog.querySelector('[data-pr-next]').addEventListener('click', function () { slideIdx++; renderSlide(); });
    presentDialog.querySelectorAll('[data-pr-goto]').forEach(function (b) {
      b.addEventListener('click', function () { slideIdx = Number(b.getAttribute('data-pr-goto')); renderSlide(); });
    });
  }

  function openPresent() {
    if (!presentDialog) return;
    slides = buildSlides();
    slideIdx = 0;
    if (!presentDialog.open) presentDialog.showModal();
    renderSlide();
  }

  function initPresentAndGallery() {
    if (dash.dataset.studioPresentReady) return;
    dash.dataset.studioPresentReady = 'true';

    injectCardPins();
    injectToplistPriceRibbons();
    injectReviewGalleries();

    galleryDialog = document.createElement('dialog');
    galleryDialog.className = 'studio-dialog gallery-dialog';
    galleryDialog.setAttribute('aria-label', '拆解与新品视觉画廊');
    galleryDialog.addEventListener('click', function (ev) { if (ev.target === galleryDialog) galleryDialog.close(); });
    dash.appendChild(galleryDialog);

    presentDialog = document.createElement('dialog');
    presentDialog.className = 'studio-dialog present-dialog';
    presentDialog.setAttribute('aria-label', '会议室汇报演示模式');
    presentDialog.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowRight' || ev.key === ' ') { ev.preventDefault(); slideIdx++; renderSlide(); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); slideIdx--; renderSlide(); }
    });
    dash.appendChild(presentDialog);

    if (window.DNSStudio) {
      window.DNSStudio.openPresent = openPresent;
      window.DNSStudio.openGallery = openGallery;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPresentAndGallery, { once: true });
  else initPresentAndGallery();
})();
