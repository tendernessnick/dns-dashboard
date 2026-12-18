// 82_briefing.js —— v33 高管决策工作台核心层：
// 1) 共享状态总线 DNSStudio（重点钉选、视图切换、同业数据结构、安全外链与轻提示）
// 2) 高管简报（1屏决策舱）：和宏核心成本传导仪表 + 本期波动雷达 + 重点钉选 + 五强速览 + 近期动态
// 3) 同业五强横向对标矩阵（Peer Comparison Matrix）：直接注入竞对板块页签上方，全实测数据可排序
// 全部基于现有 DDATA/NEWS/REVIEWS/TOPS/PROV 纯前端实时计算，不改动任何数据文件或测试契约。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  var PIN_STORAGE_KEY = 'dns.dashboard.pins.v1';
  var PIN_MEM_KEY = '__DNS_DASHBOARD_PINS_V1__';

  function safeArray(v) { return Array.isArray(v) ? v : []; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function safeUrl(value) {
    try {
      var u = new URL(String(value || ''));
      return /^https?:$/.test(u.protocol) ? u.href : '';
    } catch (e) { return ''; }
  }
  function validRows(pid, col) {
    var d = typeof DDATA !== 'undefined' ? DDATA[pid] : null;
    if (!d || !Array.isArray(d.rows)) return [];
    var idx = col || 1;
    return d.rows.filter(function (r) {
      return Array.isArray(r) && r[0] && typeof r[idx] === 'number' && Number.isFinite(r[idx]);
    });
  }
  function fmtVal(pid, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
    var b = (typeof BIND !== 'undefined' && BIND[pid]) || ['', null];
    var dec = b[1] == null ? (Math.abs(v) >= 1000 ? 0 : 2) : b[1];
    return typeof fmtN === 'function' ? fmtN(v, dec) : v.toFixed(dec);
  }
  function unitOf(pid) {
    var b = (typeof BIND !== 'undefined' && BIND[pid]) || ['', null];
    return b[0] || '';
  }
  // 判断序列是否为百分比/比率/利率类（不可再做相对百分比缩放或基期=100归一化）
  function isPercentSeries(pid) {
    var unit = unitOf(pid);
    if (/%|百分点|bp|基点/i.test(unit)) return true;
    var d = typeof DDATA !== 'undefined' ? DDATA[pid] : null;
    var col0 = d && Array.isArray(d.cols) && d.cols.length ? String(d.cols[0] || '') : '';
    if (/%$|同比|环比|占比|收益率|毛利率|增速$/i.test(col0)) return true;
    return false;
  }
  function formatDeltaPill(v, dec, suffix) {
    var suf = suffix == null ? '%' : suffix;
    var ds = typeof deltaState === 'function' ? deltaState(v, dec == null ? 2 : dec) : null;
    if (!ds) return '<span class="peer-na">—</span>';
    if (ds.dir === 'flat') return '<span class="dpill flat">— ' + ds.absText + suf + '</span>';
    return '<span class="dpill ' + ds.dir + '">' + ds.arrow + ' ' + (ds.dir === 'up' ? '+' : '') + ds.absText + suf + '</span>';
  }
  function pctPill(v, dec) {
    return formatDeltaPill(v, dec == null ? 2 : dec, '%');
  }
  function trendColor(v, dark, dec) {
    var ds = typeof deltaState === 'function' ? deltaState(v, dec == null ? 2 : dec) : null;
    if (!ds || ds.dir === 'flat') return dark ? '#CFD4DE' : '#232428';
    return ds.dir === 'up' ? (dark ? '#F26466' : '#C42529') : (dark ? '#32C98A' : '#0E7A56');
  }
  function provOf(pid) {
    var num = String(pid || '').replace(/^P/i, '');
    if (typeof PROV === 'undefined' || !Array.isArray(PROV)) return null;
    for (var i = 0; i < PROV.length; i++) {
      if (String(PROV[i].id) === num) return PROV[i];
    }
    return null;
  }
  function notify(msg) {
    dash.dispatchEvent(new CustomEvent('dns:studio-toast', { detail: { message: msg } }));
  }

  // ===== 1. 重点钉选（Pin to Brief）存储（file:// 与离线单文件 iframe 同步） =====
  function loadPins() {
    var raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(PIN_STORAGE_KEY) || 'null'); } catch (e) {}
    try { if (!Array.isArray(raw) && window.parent && Array.isArray(window.parent[PIN_MEM_KEY])) raw = window.parent[PIN_MEM_KEY]; } catch (e) {}
    try { if (!Array.isArray(raw) && Array.isArray(window[PIN_MEM_KEY])) raw = window[PIN_MEM_KEY]; } catch (e) {}
    // 兼容旧版已钉选卡片，跨部门切换时保留其他页面的选择。
    if (!Array.isArray(raw)) return [];
    var aliases = window.MODULE_ALIASES || {};
    return Array.from(new Set(raw.filter(function (id) { return typeof id === 'string'; })
      .map(function (id) { return Object.prototype.hasOwnProperty.call(aliases, id) ? aliases[id] : id; })
      .filter(function (id) { return /^M\d{3}_/.test(id) && !/["\\\r\n]/.test(id); })));
  }
  var pins = loadPins();
  function savePins() {
    try { window.localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(pins)); } catch (e) {}
    try { window[PIN_MEM_KEY] = pins.slice(); } catch (e) {}
    try { if (window.parent && window.parent !== window) window.parent[PIN_MEM_KEY] = pins.slice(); } catch (e) {}
    dash.dispatchEvent(new CustomEvent('dns:pins-change', { detail: { pins: pins.slice() } }));
  }
  function isPinned(mid) { return pins.indexOf(mid) >= 0; }
  function togglePin(mid) {
    var idx = pins.indexOf(mid);
    if (idx >= 0) {
      pins.splice(idx, 1);
      savePins();
      notify('已取消重点标记');
      return false;
    }
    pins.unshift(mid);
    if (pins.length > 12) pins.pop();
    savePins();
    notify('已加入本周重点钉选');
    return true;
  }

  // ===== 2. 迷你 SVG 走势火花线构建器（无外部依赖，自适应双皮肤） =====
  function miniSparkSvg(values, color, width, height) {
    var w = width || 96, h = height || 28, p = 3;
    if (!values || values.length < 2) return '<span class="peer-na">—</span>';
    var mn = Math.min.apply(null, values), mx = Math.max.apply(null, values);
    var rg = (mx - mn) || Math.abs(mx) * 0.05 || 1;
    var pts = values.map(function (v, i) {
      var x = p + i * (w - 2 * p) / (values.length - 1);
      var y = p + (1 - (v - mn) / rg) * (h - 2 * p);
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    var last = pts[pts.length - 1].split(',');
    return '<svg class="studio-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">'
      + '<polyline fill="none" stroke="' + color + '" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(' ') + '"/>'
      + '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.4" fill="' + color + '"/></svg>';
  }

  // ===== 3. 同业五强实测数据组装 =====
  var PEER_DEFS = [
    { name: '安克创新', code: '300866', revPid: 'P205', turnPid: 'P82', mixPid: 'P79', isAnkerMix: true },
    { name: '奥海科技', code: '002993', revPid: 'P201', turnPid: 'P211', mixPid: 'P221' },
    { name: '绿联科技', code: '301606', revPid: 'P204', turnPid: 'P214', mixPid: 'P224' },
    { name: '海能实业', code: '300787', revPid: 'P203', turnPid: 'P213', mixPid: 'P223' },
    { name: '佳禾智能', code: '300793', revPid: 'P202', turnPid: 'P212', mixPid: 'P222' }
  ];

  function collectPeers() {
    return PEER_DEFS.map(function (def) {
      var revRows = validRows(def.revPid, 1);
      var lastRev = revRows.length ? revRows[revRows.length - 1] : null;
      var revVal = lastRev ? lastRev[1] : null;
      var revYoy = lastRev && typeof lastRev[2] === 'number' && Number.isFinite(lastRev[2]) ? lastRev[2] : null;
      var npVal = lastRev && typeof lastRev[3] === 'number' && Number.isFinite(lastRev[3]) ? lastRev[3] : null;
      var npYoy = lastRev && typeof lastRev[4] === 'number' && Number.isFinite(lastRev[4]) ? lastRev[4] : null;
      var revDate = lastRev ? lastRev[0] : '';
      var sparkVals = revRows.slice(-12).map(function (r) { return r[1]; });

      var turnRows = validRows(def.turnPid, 1);
      var lastTurn = turnRows.length ? turnRows[turnRows.length - 1] : null;
      var invTurn = lastTurn ? lastTurn[1] : null;
      var arTurn = lastTurn && typeof lastTurn[2] === 'number' && Number.isFinite(lastTurn[2]) ? lastTurn[2] : null;
      var turnDate = lastTurn ? lastTurn[0] : '';

      var mixText = '—', mixPct = null, mixSub = '';
      var mixData = typeof DDATA !== 'undefined' ? DDATA[def.mixPid] : null;
      if (mixData && Array.isArray(mixData.rows) && mixData.rows.length) {
        var mr = mixData.rows[mixData.rows.length - 1];
        if (def.isAnkerMix) {
          mixPct = typeof mr[1] === 'number' ? mr[1] : null;
          mixText = '充电储能类';
          mixSub = (typeof mr[3] === 'number' ? ('毛利率 ' + mr[3].toFixed(2) + '%') : '');
        } else if (Array.isArray(mixData.cols)) {
          var bestIdx = -1, bestV = -1;
          mixData.cols.forEach(function (colName, idx) {
            var v = mr[idx + 1];
            if (typeof v === 'number' && Number.isFinite(v) && v > bestV) {
              bestV = v; bestIdx = idx;
            }
          });
          if (bestIdx >= 0) {
            mixText = String(mixData.cols[bestIdx]).replace(/%$/, '');
            mixPct = bestV;
            mixSub = mr[0] ? ('报告期 ' + mr[0].slice(0, 7)) : '';
          }
        }
      }
      return {
        name: def.name, code: def.code, revPid: def.revPid,
        revVal: revVal, revYoy: revYoy, npVal: npVal, npYoy: npYoy, revDate: revDate,
        sparkVals: sparkVals, invTurn: invTurn, arTurn: arTurn, turnDate: turnDate,
        mixText: mixText, mixPct: mixPct, mixSub: mixSub
      };
    }).filter(function (p) { return p.revVal != null; });
  }

  function renderPeerMatrix(host, compact) {
    var peers = collectPeers();
    if (!peers.length) return;
    var sortKey = 'revVal';
    var sortDir = -1;
    var maxRev = Math.max.apply(null, peers.map(function (p) { return p.revVal || 0; })) || 1;

    function fmtPct(v) {
      if (v == null || !Number.isFinite(v)) return '<span class="peer-na">—</span>';
      return pctPill(v, 1);
    }

    function paint() {
      var dark = dash.getAttribute('data-theme') === 'dark';
      var sorted = peers.slice().sort(function (a, b) {
        var av = a[sortKey], bv = b[sortKey];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return (av - bv) * sortDir;
      });
      var cols = [
        { k: 'revVal', label: '累计营收（亿元）' },
        { k: 'revYoy', label: '营收同比' },
        { k: 'npVal', label: '归母净利（亿元）' },
        { k: 'invTurn', label: '存货周转（次/年）' },
        { k: 'arTurn', label: '应收周转（次/年）' }
      ];
      var ths = '<th class="pm-co-col">上市同业 / 代码</th>'
        + cols.map(function (c) {
            var active = sortKey === c.k;
            var arrow = active ? (sortDir < 0 ? ' ↓' : ' ↑') : '';
            return '<th><button type="button" class="pm-sort' + (active ? ' on' : '') + '" data-pm-sort="' + c.k + '">' + c.label + arrow + '</button></th>';
          }).join('')
        + (!compact ? '<th>季度营收走势</th><th>第一主营及占比</th>' : '');

      var trs = sorted.map(function (p) {
        var barW = Math.max(4, Math.round((p.revVal / maxRev) * 100));
        var lineColor = trendColor(p.revYoy, dark, 1);
        var npDs = p.npYoy != null && typeof deltaState === 'function' ? deltaState(p.npYoy, 1) : null;
        return '<tr class="pm-row" data-pm-co="' + esc(p.name) + '" tabindex="0">'
          + '<td class="pm-co"><b>' + esc(p.name) + '</b><span class="pm-code">' + esc(p.code) + '</span>'
          + (p.revDate ? '<small class="pm-date">' + esc(p.revDate.slice(0, 7)) + '</small>' : '') + '</td>'
          + '<td class="pm-rev"><div class="pm-rev-top"><b>' + p.revVal.toFixed(2) + '</b></div>'
          + '<div class="pm-bar-track" aria-hidden="true"><span class="pm-bar-fill" style="width:' + barW + '%"></span></div></td>'
          + '<td>' + fmtPct(p.revYoy) + '</td>'
          + '<td class="pm-np"><b>' + (p.npVal == null ? '—' : p.npVal.toFixed(2)) + '</b>'
          + (npDs ? '<small class="' + npDs.dir + '">' + (npDs.dir === 'flat' ? '0.0%' : npDs.signedText + '%') + '</small>' : '') + '</td>'
          + '<td class="pm-num">' + (p.invTurn == null ? '—' : p.invTurn.toFixed(2)) + '</td>'
          + '<td class="pm-num">' + (p.arTurn == null ? '—' : p.arTurn.toFixed(2)) + '</td>'
          + (!compact
              ? '<td class="pm-spark">' + miniSparkSvg(p.sparkVals, lineColor, 94, 26) + '</td>'
                + '<td class="pm-mix"><span>' + esc(p.mixText) + ' <b>' + (p.mixPct == null ? '' : p.mixPct.toFixed(1) + '%') + '</b></span>'
                + (p.mixSub ? '<small>' + esc(p.mixSub) + '</small>' : '') + '</td>'
              : '')
          + '</tr>';
      }).join('');

      host.innerHTML = '<div class="pm-head">'
        + '<div><span class="pm-kicker">同业横向对标</span><h3>五家上市竞对财务与周转一览</h3>'
        + '<p>点击列标题实时排序 · 点击公司行直接切至下方该公司完整档案（营收/净利为年初累计，周转率为年报口径）</p></div>'
        + '<button type="button" class="studio-pill-btn accent" data-open-compare-preset="peers">叠加五家营收曲线 ↗</button>'
        + '</div>'
        + '<div class="pm-table-wrap"><table class="pm-table"><thead><tr>' + ths + '</tr></thead><tbody>' + trs + '</tbody></table></div>';

      host.querySelectorAll('[data-pm-sort]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var next = btn.getAttribute('data-pm-sort');
          if (sortKey === next) sortDir = -sortDir;
          else { sortKey = next; sortDir = -1; }
          paint();
        });
      });
      host.querySelectorAll('.pm-row').forEach(function (tr) {
        function activate() {
          var co = tr.getAttribute('data-pm-co');
          if (dash.getAttribute('data-studio-mode') === 'briefing') setStudioMode('full');
          var tab = dash.querySelector('[data-cotab="' + co + '"]');
          if (tab) {
            tab.click();
            tab.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        tr.addEventListener('click', activate);
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
        });
      });
    }

    paint();
    dash.addEventListener('dns:theme-change', paint);
  }

  // ===== 4. 核心成本传导与本期异动计算 =====
  var COST_DEFS = [
    { pid: 'P26', name: 'LME 伦铜', role: 'cost', upHint: '铜成本承压', downHint: '铜成本缓和' },
    { pid: 'P27', name: '沪铜主力', role: 'cost', upHint: '国内铜价偏强', downHint: '国内铜价回落' },
    { pid: 'P21', name: 'USD / CNY', role: 'fx', upHint: '出口汇兑改善', downHint: '汇兑偏紧' },
    { pid: 'P36', name: '布伦特原油', role: 'cost', upHint: '能源塑化承压', downHint: '能源成本回落' },
    { pid: 'P37', name: 'SCFI 海运价', role: 'cost', upHint: '海运费用上行', downHint: '海运费用缓和' }
  ];

  function computeCostLens() {
    return COST_DEFS.map(function (c) {
      var rows = validRows(c.pid, 1);
      if (!rows.length) return null;
      var last = rows[rows.length - 1];
      var prev = rows.length >= 2 ? rows[rows.length - 2] : null;
      var pct = (prev && prev[1] !== 0) ? ((last[1] - prev[1]) / Math.abs(prev[1]) * 100) : null;
      var ds = pct != null && typeof deltaState === 'function' ? deltaState(pct, 2) : null;
      var favorable = (!ds || ds.dir === 'flat') ? null : (c.role === 'fx' ? ds.dir === 'up' : ds.dir === 'down');
      var hint = pct == null ? '单点观测' : ((!ds || ds.dir === 'flat' || Math.abs(pct) < 0.05) ? '基本持平' : (pct > 0 ? c.upHint : c.downHint));
      return {
        pid: c.pid, name: c.name, val: fmtVal(c.pid, last[1]), unit: unitOf(c.pid),
        date: last[0], pct: pct, favorable: favorable, hint: hint,
        spark: rows.slice(-24).map(function (r) { return r[1]; })
      };
    }).filter(Boolean);
  }

  function computeTopMovers(limit) {
    var seen = Object.create(null);
    var list = [];
    dash.querySelectorAll('.card[data-mid][data-k]').forEach(function (card) {
      // P0：严格排除不可直接相减/无趋势/非时序卡，以及本身已是百分比/利率/增速的序列
      if (card.getAttribute('data-change') === 'none' || card.getAttribute('data-trend') === 'none') return;
      var kind = card.getAttribute('data-card-kind') || '';
      if (kind === 'list' || kind === 'review' || kind === 'share' || kind === 'ring' || kind === 'market' || kind === 'multi' || kind === 'planned' || kind === 'cco' || card.querySelector('[data-toplist]')) return;
      var mid = card.getAttribute('data-mid');
      var titleNode = card.querySelector('.card-top .t');
      var title = titleNode ? titleNode.textContent.trim() : mid;
      var section = card.closest('.mod');
      var secName = section && section.querySelector('.sec-head h2') ? section.querySelector('.sec-head h2').textContent.trim() : '';
      var pid = 'P' + card.getAttribute('data-k').split(/\s+/)[0];
      if (!pid || seen[pid] || isPercentSeries(pid)) return;
      var rows = validRows(pid, 1);
      if (rows.length < 3) return;
      var last = rows[rows.length - 1], prev = rows[rows.length - 2];
      if (!Number.isFinite(prev[1]) || prev[1] === 0) return;
      var pct = (last[1] - prev[1]) / Math.abs(prev[1]) * 100;
      if (!Number.isFinite(pct)) return;
      seen[pid] = true;
      list.push({
        pid: pid, mid: mid, title: title, secName: secName,
        val: fmtVal(pid, last[1]), unit: unitOf(pid), date: last[0],
        pct: pct, absPct: Math.abs(pct),
        spark: rows.slice(-18).map(function (r) { return r[1]; })
      });
    });
    list.sort(function (a, b) { return b.absPct - a.absPct; });
    return list.slice(0, limit || 6);
  }

  function collectRecentEvents(limit) {
    var events = [];
    var seenUrls = Object.create(null);
    if (typeof NEWS !== 'undefined') {
      Object.keys(NEWS).forEach(function (k) {
        safeArray(NEWS[k]).slice(0, 4).forEach(function (it) {
          if (!it || !it.title) return;
          var u = safeUrl(it.url);
          if (u && seenUrls[u]) return;
          if (u) seenUrls[u] = true;
          events.push({
            kind: '资讯', date: String(it.iso || it.date || ''), title: String(it.title_display || it.title_zh || it.title),
            source: String(it.src || it.source || ''), url: u
          });
        });
      });
    }
    if (typeof REVIEWS !== 'undefined') {
      Object.keys(REVIEWS).forEach(function (k) {
        var r = REVIEWS[k];
        safeArray(r && r.items).slice(0, 3).forEach(function (it) {
          if (!it || !it.name) return;
          var u = safeUrl(it.url);
          if (u && seenUrls[u]) return;
          if (u) seenUrls[u] = true;
          events.push({
            kind: '拆解/评测', date: String(it.iso || it.date || ''), title: String(it.name),
            source: String(it.tag || k), url: u
          });
        });
      });
    }
    events.sort(function (a, b) { return b.date.localeCompare(a.date); });
    return events.slice(0, limit || 6);
  }

  function jumpToModule(mid) {
    if (dash.getAttribute('data-studio-mode') === 'briefing') setStudioMode('full');
    var card = dash.querySelector('[data-mid="' + mid + '"]');
    if (!card) return;
    var panel = card.closest('[data-copanel]');
    if (panel && panel.hidden) {
      var co = panel.getAttribute('data-copanel');
      var tab = dash.querySelector('[data-cotab="' + co + '"]');
      if (tab) tab.click();
    }
    window.requestAnimationFrame(function () {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('workspace-highlight');
      setTimeout(function () { card.classList.remove('workspace-highlight'); }, 1600);
    });
  }

  // ===== 5. 渲染「高管 1 屏简报」画布 =====
  var briefingEl = null;

  function renderBriefing() {
    if (!briefingEl) return;
    var dark = dash.getAttribute('data-theme') === 'dark';
    var costItems = computeCostLens();
    var movers = computeTopMovers(6);
    var events = collectRecentEvents(6);
    var hasPeers = !!dash.querySelector('.co-tabs');
    var pageId = typeof PAGE_INFO !== 'undefined' ? PAGE_INFO.id : '';

    var html = '';

    // Panel A: 和宏核心成本传导条（战略/产品页）
    if (costItems.length && (pageId === 'strategy' || pageId === 'product' || !pageId)) {
      html += '<div class="br-block br-cost">'
        + '<div class="br-block-head"><div><span class="br-kicker">COST PRESSURE LENS</span><h3>和宏核心成本与汇率传导</h3></div>'
        + '<div class="br-head-actions"><span class="br-hint">仅据最新相邻观测计算，不构成趋势预测</span>'
        + '<button type="button" class="studio-pill-btn" data-open-compare-preset="cost">同屏叠加走势 ↗</button></div></div>'
        + '<div class="br-cost-grid">'
        + costItems.map(function (c) {
            var lineCol = trendColor(c.pct, dark, 2);
            var tone = c.favorable === true ? 'good' : (c.favorable === false ? 'pressure' : 'flat');
            return '<button type="button" class="br-cost-cell" data-br-detail-pid="' + esc(c.pid) + '">'
              + '<div class="br-cost-top"><span class="br-cost-name">' + esc(c.name) + '</span>'
              + '<span class="br-tone ' + tone + '">' + esc(c.hint) + '</span></div>'
              + '<div class="br-cost-val"><b>' + esc(c.val) + '</b><small>' + esc(c.unit) + '</small></div>'
              + '<div class="br-cost-mid">'
              + (c.pct != null ? pctPill(c.pct, 2) : '')
              + '<span class="br-date">' + esc(c.date) + '</span></div>'
              + '<div class="br-cost-spark">' + miniSparkSvg(c.spark, lineCol, 140, 30) + '</div>'
              + '</button>';
          }).join('')
        + '</div></div>';
    }

    // Panel B & C: 本期异动雷达 + 重点钉选 双栏
    html += '<div class="br-split">';

    // 左侧：本期波动雷达
    html += '<div class="br-block br-movers">'
      + '<div class="br-block-head"><div><span class="br-kicker">TOP MOVERS</span><h3>本期波动最显著指标（前 6 项）</h3></div>'
      + '<span class="br-hint">仅统计可比数值序列，排除累计/预测与百分比指标</span></div>';
    if (movers.length) {
      html += '<div class="br-mover-list">'
        + movers.map(function (m) {
            var col = trendColor(m.pct, dark, 2);
            return '<button type="button" class="br-mover-row" data-br-jump="' + esc(m.mid) + '">'
              + '<div class="br-mover-info"><span class="br-mover-sec">' + esc(m.secName || m.pid) + '</span>'
              + '<b>' + esc(m.title) + '</b><small>' + esc(m.date) + '</small></div>'
              + '<div class="br-mover-spark">' + miniSparkSvg(m.spark, col, 76, 24) + '</div>'
              + '<div class="br-mover-num"><b>' + esc(m.val) + ' <small>' + esc(m.unit) + '</small></b>'
              + pctPill(m.pct, 2) + '</div>'
              + '</button>';
          }).join('')
        + '</div>';
    } else {
      html += '<p class="br-empty">当前部门视角以图文拆解与定性情报为主，可查看右侧近期动态或切回全景底稿。</p>';
    }
    html += '</div>';

    // 右侧：重点钉选 + 近期动态
    html += '<div class="br-side-col">';

    // 重点钉选卡
    var pagePinned = pins.map(function (mid) {
      var card = dash.querySelector('.card[data-mid="' + mid + '"]');
      if (!card) return null;
      var t = card.querySelector('.card-top .t');
      var v = card.querySelector('.val');
      return { mid: mid, title: t ? t.textContent.trim() : mid, val: v ? v.textContent.trim() : '' };
    }).filter(Boolean);

    html += '<div class="br-block br-pins">'
      + '<div class="br-block-head"><div><span class="br-kicker">PINNED FOCUS</span><h3>本周重点钉选（' + pagePinned.length + '）</h3></div>'
      + '<button type="button" class="studio-pill-btn" data-open-present="1">以此开讲 ↗</button></div>';
    if (pagePinned.length) {
      html += '<div class="br-pin-list">'
        + pagePinned.map(function (item) {
            return '<div class="br-pin-item"><button type="button" class="br-pin-go" data-br-jump="' + esc(item.mid) + '">'
              + '<b>' + esc(item.title) + '</b>' + (item.val ? '<span>' + esc(item.val) + '</span>' : '') + '</button>'
              + '<button type="button" class="br-pin-rm" data-unpin-mid="' + esc(item.mid) + '" aria-label="取消钉选">×</button></div>';
          }).join('')
        + '</div>';
    } else {
      html += '<p class="br-empty">在全景底稿中点击任意卡片右上角 <b>☆</b> 即可将本周最关心的指标钉选至此，汇报演示模式也会优先放映。</p>';
    }
    html += '</div>';

    // 近期关键事件
    html += '<div class="br-block br-events">'
      + '<div class="br-block-head"><div><span class="br-kicker">RECENT WIRE</span><h3>近期关键动态与拆解</h3></div></div>';
    if (events.length) {
      html += '<ul class="br-event-list">'
        + events.map(function (ev) {
            var inner = '<span class="br-ev-tag">' + esc(ev.date || ev.kind) + '</span>'
              + '<span class="br-ev-title">' + esc(ev.title) + '</span>'
              + '<span class="br-ev-src">' + esc(ev.source) + (ev.url ? ' ↗' : '') + '</span>';
            return '<li>' + (ev.url
              ? '<a href="' + esc(ev.url) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>'
              : '<span class="br-ev-plain">' + inner + '</span>') + '</li>';
          }).join('')
        + '</ul>';
    } else {
      html += '<p class="br-empty">暂无已收录的近期外部动态。</p>';
    }
    html += '</div>';

    html += '</div></div>'; // end br-side-col & br-split

    // Panel D: 简报内置五强同业紧凑对标
    if (hasPeers) {
      html += '<div class="br-block br-peers-slot"></div>';
    }

    briefingEl.innerHTML = html;

    var peerSlot = briefingEl.querySelector('.br-peers-slot');
    if (peerSlot) renderPeerMatrix(peerSlot, true);

    briefingEl.querySelectorAll('[data-br-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () { jumpToModule(btn.getAttribute('data-br-jump')); });
    });
    briefingEl.querySelectorAll('[data-br-detail-pid]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pid = btn.getAttribute('data-br-detail-pid');
        var opener = dash.querySelector('button[data-detail-pid="' + pid + '"]');
        if (opener) { opener.click(); return; }
        var card = dash.querySelector('.card[data-k="' + pid.replace(/^P/, '') + '"], .card[data-k^="' + pid.replace(/^P/, '') + ' "]');
        if (card) {
          var b = card.querySelector('button[data-detail-module]');
          if (b) { b.click(); return; }
          jumpToModule(card.getAttribute('data-mid'));
        }
      });
    });
    briefingEl.querySelectorAll('[data-unpin-mid]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        togglePin(btn.getAttribute('data-unpin-mid'));
        renderBriefing();
      });
    });
  }

  // ===== 6. 视图模式切换（全景底稿 / 高管简报） =====
  function setStudioMode(mode) {
    var next = mode === 'briefing' ? 'briefing' : 'full';
    dash.setAttribute('data-studio-mode', next);
    dash.querySelectorAll('[data-set-mode]').forEach(function (b) {
      var active = b.getAttribute('data-set-mode') === next;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (briefingEl) {
      briefingEl.hidden = next !== 'briefing';
      if (next === 'briefing') renderBriefing();
    }
    if (next === 'full') {
      window.requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
    }
    notify(next === 'briefing' ? '已切换至高管 1 屏简报' : '已返回全景底稿视图');
  }

  // ===== 7. 初始化 Studio 顶栏操控条 + 同业横向矩阵 =====
  function initBriefingLayer() {
    if (dash.dataset.studioBriefingReady) return;
    dash.dataset.studioBriefingReady = 'true';
    dash.setAttribute('data-studio-mode', 'full');

    // A) 在报头底部插入优雅的 Studio 功能操控条（与「数据范围与说明」并排，零拥挤）
    var hero = document.getElementById('workspaceOverview');
    if (hero) {
      var bar = document.createElement('div');
      bar.className = 'studio-action-bar';
      bar.setAttribute('aria-label', '高管工作台工具');
      bar.innerHTML =
        '<div class="studio-mode-switch" role="group" aria-label="视图模式">'
        + '<button type="button" class="studio-mode-btn on" data-set-mode="full" aria-pressed="true">全景底稿</button>'
        + '<button type="button" class="studio-mode-btn" data-set-mode="briefing" aria-pressed="false">高管简报</button>'
        + '</div>'
        + '<div class="studio-quick-actions">'
        + '<button type="button" class="studio-action-pill" data-open-palette="1" title="全局命令与实时预览（Ctrl+K / ⌘K）">'
        + '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5"/><path d="m13 13 4 4"/></svg>'
        + '<span>命令面板</span><kbd>Ctrl K</kbd></button>'
        + '<button type="button" class="studio-action-pill" data-open-compare="1" title="多指标同屏叠加对比沙盘">'
        + '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 14.5 7.5 10l3.5 2.5L17 5.5"/><path d="M3 10.5 8 7l4 4.5L17 9"/></svg>'
        + '<span>多指标对比</span><em class="studio-badge" data-compare-count hidden>0</em></button>'
        + '<button type="button" class="studio-action-pill" data-open-present="1" title="会议室大屏汇报演示模式">'
        + '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="10.5" rx="1.5"/><path d="M10 14v3M6.5 17h7"/></svg>'
        + '<span>汇报演示</span></button>'
        + '</div>';
      hero.appendChild(bar);

      bar.querySelectorAll('[data-set-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          setStudioMode(btn.getAttribute('data-set-mode'));
        });
      });
    }

    // B) 创建高管简报容器（默认 hidden，切到「高管简报」时呈现）
    var toolbar = dash.querySelector('.toolbar');
    briefingEl = document.createElement('section');
    briefingEl.className = 'studio-briefing';
    briefingEl.setAttribute('aria-label', '高管简报');
    briefingEl.hidden = true;
    if (toolbar && toolbar.parentNode) {
      toolbar.parentNode.insertBefore(briefingEl, toolbar.nextSibling);
    }

    // C) 在竞对板块的 .co-tabs 正上方注入「五强横向对标矩阵」（始终可见，直接补足同业横向对比短板）
    var coTabs = dash.querySelector('.co-tabs');
    if (coTabs && coTabs.parentNode) {
      var matrixHost = document.createElement('div');
      matrixHost.className = 'peer-matrix-card';
      coTabs.parentNode.insertBefore(matrixHost, coTabs);
      renderPeerMatrix(matrixHost, false);
    }

    // 联动重绘
    dash.addEventListener('dns:theme-change', function () {
      if (!briefingEl.hidden) renderBriefing();
    });
    dash.addEventListener('dns:pins-change', function () {
      if (!briefingEl.hidden) renderBriefing();
    });
    // 委托打开对比预设（供 Peer Matrix 与高管简报直接触发）
    dash.addEventListener('click', function (ev) {
      var presetBtn = ev.target && ev.target.closest ? ev.target.closest('[data-open-compare-preset]') : null;
      if (presetBtn && window.DNSStudio && typeof window.DNSStudio.openComparePreset === 'function') {
        window.DNSStudio.openComparePreset(presetBtn.getAttribute('data-open-compare-preset'));
      }
      var presentBtn = ev.target && ev.target.closest ? ev.target.closest('[data-open-present]') : null;
      if (presentBtn && window.DNSStudio && typeof window.DNSStudio.openPresent === 'function') {
        window.DNSStudio.openPresent();
      }
      var paletteBtn = ev.target && ev.target.closest ? ev.target.closest('[data-open-palette]') : null;
      if (paletteBtn && window.DNSStudio && typeof window.DNSStudio.openPalette === 'function') {
        window.DNSStudio.openPalette();
      }
      var cmpBtn = ev.target && ev.target.closest ? ev.target.closest('[data-open-compare]') : null;
      if (cmpBtn && window.DNSStudio && typeof window.DNSStudio.openCompare === 'function') {
        window.DNSStudio.openCompare();
      }
    });
  }

  // 暴露统一前端工作台接口供 84_compare / 86_palette / 88_present 协作
  window.DNSStudio = {
    esc: esc,
    safeUrl: safeUrl,
    validRows: validRows,
    fmtVal: fmtVal,
    unitOf: unitOf,
    isPercentSeries: isPercentSeries,
    formatDeltaPill: formatDeltaPill,
    pctPill: pctPill,
    trendColor: trendColor,
    provOf: provOf,
    miniSparkSvg: miniSparkSvg,
    collectPeers: collectPeers,
    computeCostLens: computeCostLens,
    computeTopMovers: computeTopMovers,
    collectRecentEvents: collectRecentEvents,
    isPinned: isPinned,
    togglePin: togglePin,
    getPins: function () { return pins.slice(); },
    setMode: setStudioMode,
    getMode: function () { return dash.getAttribute('data-studio-mode') || 'full'; },
    jumpToModule: jumpToModule,
    notify: notify
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBriefingLayer, { once: true });
  else initBriefingLayer();
})();
