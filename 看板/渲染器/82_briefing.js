// 82_briefing.js —— v33 高管决策工作台核心层 + Wave 1 结构、防误导与专题面板升级：
// 1) FIX-FE 安全止血：computeCostLens / computeTopMovers 严格资格门禁（硬拒留值/未知/冻结/超期/未核验入异动榜，封堵 P39/P37）；
//    修复 product.html 成本格死点击（本页无卡时用 data-analytics-ref 打开只读证据摘要，旧包无证据时提供真实战略看板链接）。
// 2) FE-A6 角色专属一分钟导读带 #deptLens：紧随 #workspaceOverview 下方默认可见，五部门定制三列（核心观察/关键变化锚点/数据边界与缺口条）。
// 3) FE-B2 外盘折人民币分解 & 成本风险观察面板 #fxCostPanel（挂在 #m2 顶部，无 data-mid，不转正 M112）。
// 4) FE-B3 上市竞对五强系统对比面板 .peer-matrix-card（原生 SVG 2D 四象限散点 + ytd/quarter/ttm 显式切换 + 2025年报周转/CR5 与 2026H1主营构成独立标签页）。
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
  function A() {
    return (typeof window !== 'undefined' && window.DNSAnalytics && window.DNSAnalytics.isAvailable()) ? window.DNSAnalytics : null;
  }
  function checkEligible(pid, opts) {
    if (typeof window !== 'undefined' && window.DNSAnalytics && typeof window.DNSAnalytics.isPidEligible === 'function') {
      return window.DNSAnalytics.isPidEligible(pid, opts);
    }
    if (typeof isAnalyticsEligible === 'function') return isAnalyticsEligible(pid, opts);
    return false;
  }
  function isNotCheckedPid(pid) {
    var f = (typeof DDATA !== 'undefined' && DDATA && DDATA._freshness) ? DDATA._freshness[pid] : null;
    return !f || f.verification_status !== 'pass';
  }
  function validRows(pid, col) {
    var d = typeof DDATA !== 'undefined' ? DDATA[pid] : null;
    if (!d || !Array.isArray(d.rows) || window.DNSReadings?.isSnapshot(pid)) return [];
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
  function fmtNum(v, dec) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
    var d = dec == null ? 2 : dec;
    return typeof fmtN === 'function' ? fmtN(v, d) : v.toFixed(d);
  }
  function unitOf(pid) {
    var b = (typeof BIND !== 'undefined' && BIND[pid]) || ['', null];
    return window.DNSReadings?.unit(pid) || b[0] || '';
  }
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
  function isPrintPaper() {
    return (typeof isPrintPaperMode === 'function') ? isPrintPaperMode() : false;
  }
  function isDark() {
    return (typeof isDarkVisualMode === 'function') ? isDarkVisualMode(dash) : (dash.getAttribute('data-theme') === 'dark');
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
  function currentPageId() {
    return (typeof PAGE_INFO !== 'undefined' && PAGE_INFO && PAGE_INFO.id) ? PAGE_INFO.id : 'strategy';
  }
  function findLocalCardForPid(pid) {
    var num = String(pid || '').replace(/^P/i, '');
    var cards = Array.from(dash.querySelectorAll('.card[data-mid], .cco[data-mid]'));
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      var sp = (c.getAttribute('data-source-pids') || '').split(/\s+/);
      var dk = (c.getAttribute('data-k') || '').split(/\s+/);
      if (sp.indexOf('P' + num) >= 0 || dk.indexOf(num) >= 0) return c;
    }
    return null;
  }
  function findLocalCardByModuleNumber(modNo) {
    if (!modNo) return null;
    return dash.querySelector('.card[data-module-number="' + modNo + '"], .cco[data-module-number="' + modNo + '"]');
  }
  function analyticsRefForPid(pid) {
    var api = A();
    if (!api) return '';
    var candidates = [
      'MOVE.' + pid + '.close',
      'A07.' + pid + '.return20',
      'A06.' + pid + '.H252',
      'A09.' + pid + '.ratio'
    ];
    var hits = [];
    candidates.forEach(function (id) {
      var m = api.getMetric(id);
      if (m && m.value !== null && api.validateEvidenceRefs(m)) hits.push(id);
    });
    if (hits.length) return hits.join(',');
    var allMetrics = (typeof DDATA !== 'undefined' && DDATA && DDATA._analytics && DDATA._analytics.metrics) || {};
    Object.keys(allMetrics).forEach(function (k) {
      if (hits.length >= 4) return;
      var raw = allMetrics[k];
      if (raw && Array.isArray(raw.pids) && raw.pids.indexOf(pid) >= 0) {
        var vm = api.getMetric(k);
        if (vm && vm.value !== null && api.validateEvidenceRefs(vm)) hits.push(k);
      }
    });
    return hits.join(',');
  }

  // ===== 1. 重点钉选（Pin to Brief）存储 =====
  function loadPins() {
    var raw = null;
    try { raw = JSON.parse(window.localStorage.getItem(PIN_STORAGE_KEY) || 'null'); } catch (e) {}
    try { if (!Array.isArray(raw) && window.parent && Array.isArray(window.parent[PIN_MEM_KEY])) raw = window.parent[PIN_MEM_KEY]; } catch (e) {}
    try { if (!Array.isArray(raw) && Array.isArray(window[PIN_MEM_KEY])) raw = window[PIN_MEM_KEY]; } catch (e) {}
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

  // ===== 2. 迷你 SVG 走势火花线构建器 =====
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

  // ===== 3. 同业五强固定实体与同报告期对齐数据（FE-B3：严禁跨报告期混排） =====
  var PEER_ENTITIES = [
    { entity_id: 'anker', name: '安克创新', short: '安克', code: '300866', revPid: 'P205', turnPid: 'P82', cr5Pid: 'P80', mixPid: 'P79', isAnkerMix: true },
    { entity_id: 'aohai', name: '奥海科技', short: '奥海', code: '002993', revPid: 'P201', turnPid: 'P211', cr5Pid: 'P251', mixPid: 'P221' },
    { entity_id: 'jiahe', name: '佳禾智能', short: '佳禾', code: '300793', revPid: 'P202', turnPid: 'P212', cr5Pid: 'P252', mixPid: 'P222' },
    { entity_id: 'haineng', name: '海能实业', short: '海能', code: '300787', revPid: 'P203', turnPid: 'P213', cr5Pid: 'P253', mixPid: 'P223' },
    { entity_id: 'ugreen', name: '绿联科技', short: '绿联', code: '301606', revPid: 'P204', turnPid: 'P214', cr5Pid: 'P254', mixPid: 'P224' }
  ];
  var ENTITY_BY_ID = Object.create(null);
  PEER_ENTITIES.forEach(function (e) { ENTITY_BY_ID[e.entity_id] = e; });

  // 供演示模式与旧包回退共用：严格对齐五家最新共同报告期，绝不各自取不同期末末行
  function collectPeers() {
    var api = A();
    if (api) {
      var groups = api.getPeerMatrix();
      var ytdGrp = groups.find(function (g) { return g.basis === 'ytd' && /^income\./.test(g.scope_id); });
      if (!ytdGrp || !ytdGrp.comparable || ytdGrp.rows.length !== 5) return [];
      if (ytdGrp.rows.every(function (r) { return r.eligible; })) {
        return ytdGrp.rows.map(function (r) {
          var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, code: '', revPid: r.pid };
          var m = r.metrics || {};
          var revVal = m.revenue && typeof m.revenue.value === 'number' ? m.revenue.value : null;
          var revYoy = m.revenue_yoy && typeof m.revenue_yoy.value === 'number' ? m.revenue_yoy.value : null;
          var npVal = m.profit && typeof m.profit.value === 'number' ? m.profit.value : null;
          var npYoy = m.profit_yoy && typeof m.profit_yoy.value === 'number' ? m.profit_yoy.value : null;
          var shareVal = m.share && typeof m.share.value === 'number' ? m.share.value : null;
          var revRows = validRows(ent.revPid, 1);
          return {
            entity_id: r.entity_id, name: ent.name, code: ent.code, revPid: ent.revPid,
            revVal: revVal, revYoy: revYoy, npVal: npVal, npYoy: npYoy, parentShare: shareVal,
            revDate: ytdGrp.period_end, sparkVals: revRows.slice(-12).map(function (x) { return x[1]; })
          };
        });
      }
    }

    // 旧包优雅回退：先验资格，再求共同报告期末（避免混用不同季度）
    var eligibleDefs = PEER_ENTITIES.filter(function (def) { return checkEligible(def.revPid); });
    if (!eligibleDefs.length) return [];
    var dateSets = eligibleDefs.map(function (def) {
      var map = Object.create(null);
      validRows(def.revPid, 1).forEach(function (r) { map[String(r[0])] = r; });
      return map;
    });
    var commonDates = Object.keys(dateSets[0]).filter(function (d) {
      return dateSets.every(function (m) { return !!m[d]; });
    }).sort();
    var targetDate = commonDates.length ? commonDates[commonDates.length - 1] : '';
    if (!targetDate) return [];

    return PEER_ENTITIES.map(function (def) {
      if (!checkEligible(def.revPid)) {
        return { entity_id: def.entity_id, name: def.name, code: def.code, revPid: def.revPid, revVal: null, revYoy: null, npVal: null, npYoy: null, parentShare: null, revDate: targetDate, sparkVals: [] };
      }
      var revRows = validRows(def.revPid, 1);
      var row = null;
      for (var i = revRows.length - 1; i >= 0; i--) {
        if (String(revRows[i][0]) === targetDate) { row = revRows[i]; break; }
      }
      var revVal = row ? row[1] : null;
      var revYoy = row && typeof row[2] === 'number' && Number.isFinite(row[2]) ? row[2] : null;
      var npVal = row && typeof row[3] === 'number' && Number.isFinite(row[3]) ? row[3] : null;
      var npYoy = row && typeof row[4] === 'number' && Number.isFinite(row[4]) ? row[4] : null;
      var parentShare = (revVal != null && revVal > 0 && npVal != null) ? (100 * npVal / revVal) : null;
      return {
        entity_id: def.entity_id, name: def.name, code: def.code, revPid: def.revPid,
        revVal: revVal, revYoy: revYoy, npVal: npVal, npYoy: npYoy, parentShare: parentShare,
        revDate: targetDate, sparkVals: revRows.slice(-12).map(function (r) { return r[1]; })
      };
    });
  }

  // ===== FE-B3：原生 SVG 2D 散点图（ytd 四象限：营收同比% × 归母净利占营收比%；缺公司自动关闭中位数与象限！） =====
  function buildPeerScatterSvg(basis, rows, comparable, medXMetric, medYMetric, dark) {
    var points = [];
    rows.forEach(function (r) {
      var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, short: r.entity_id, code: '' };
      var m = r.metrics || {};
      var xm = null, ym = null;
      if (basis === 'ytd') { xm = m.revenue_yoy; ym = m.share; }
      else if (basis === 'quarter') { xm = m.revenue_yoy; ym = m.profit; }
      else if (basis === 'ttm') { xm = m.revenue; ym = m.profit; }
      if (xm && typeof xm.value === 'number' && ym && typeof ym.value === 'number') {
        points.push({ ent: ent, x: xm.value, y: ym.value, xm: xm, ym: ym });
      }
    });
    var allFiveComplete = comparable === true && rows.length === 5 && points.length === 5;
    if (!points.length) {
      return '<div class="pm-scatter-empty">当前口径缺少可绘制的同报告期二维坐标点。</div>';
    }

    var W = 460, H = 248, pl = 52, pr = 26, pt = 24, pb = 34;
    var xs = points.map(function (p) { return p.x; });
    var ys = points.map(function (p) { return p.y; });
    var useMedianCross = (basis === 'ytd' && allFiveComplete && medXMetric && typeof medXMetric.value === 'number' && medYMetric && typeof medYMetric.value === 'number');
    if (useMedianCross) { xs.push(medXMetric.value); ys.push(medYMetric.value); }
    else if (Math.min.apply(null, ys) < 0 && Math.max.apply(null, ys) > 0) { ys.push(0); }

    var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    var yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);
    var xSpan = (xMax - xMin) || Math.abs(xMax) * 0.2 || 10;
    var ySpan = (yMax - yMin) || Math.abs(yMax) * 0.2 || 5;
    var loX = xMin - xSpan * 0.18, hiX = xMax + xSpan * 0.22;
    var loY = yMin - ySpan * 0.20, hiY = yMax + ySpan * 0.22;

    function X(v) { return pl + ((v - loX) / (hiX - loX)) * (W - pl - pr); }
    function Y(v) { return pt + (1 - (v - loY) / (hiY - loY)) * (H - pt - pb); }

    var paper = isPrintPaper();
    var gridCol = dark ? '#FFFFFF14' : '#E5E1D7';
    var axisCol = dark ? '#FFFFFF47' : '#9C9689';
    var medCol = dark ? '#E3A94B' : (paper ? '#7D480B' : '#8C5311');
    var mutedCol = dark ? '#9399A6' : (paper ? '#57554E' : '#6C6A62');
    var inkCol = dark ? '#F0F2F5' : '#16171A';
    var accentCol = dark ? '#E8545C' : '#A31D24';
    var dotCol = dark ? '#9FB5D6' : '#334E68';
    var medTextOpacity = paper ? '1' : '.88';
    var noteTextOpacity = paper ? '1' : '.85';

    var xAxisTitle = basis === 'ttm' ? 'X：近四季滚动营收 TTM（亿元）' : (basis === 'quarter' ? 'X：单季营收同比（%）' : 'X：累计营收同比（%）');
    var yAxisTitle = basis === 'ytd' ? 'Y：归母净利占营收比（% · 非毛利率）' : (basis === 'quarter' ? 'Y：单季归母净利（亿元）' : 'Y：近四季归母净利 TTM（亿元）');
    var xUnit = basis === 'ttm' ? '亿' : '%';
    var yUnit = basis === 'ytd' ? '%' : '亿';

    var svg = '<svg class="pm-scatter-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="同报告期五强二维散点对照图">';
    svg += '<text class="pm-sc-muted" x="' + pl + '" y="14" fill="' + mutedCol + '" font-size="10.5" font-weight="600">' + esc(yAxisTitle) + '</text>';
    svg += '<text class="pm-sc-muted" x="' + (W - pr) + '" y="14" text-anchor="end" fill="' + mutedCol + '" font-size="10">' + (allFiveComplete ? '5/5 齐备' : (points.length + '/5 已披露 · 象限中位线已关闭')) + '</text>';

    for (var g = 0; g <= 3; g++) {
      var xv = loX + (hiX - loX) * g / 3;
      var yv = loY + (hiY - loY) * g / 3;
      var gx = X(xv), gy = Y(yv);
      svg += '<line class="pm-sc-grid" x1="' + pl + '" y1="' + gy.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + gy.toFixed(1) + '" stroke="' + gridCol + '" stroke-width="1"/>';
      svg += '<line class="pm-sc-grid" x1="' + gx.toFixed(1) + '" y1="' + pt + '" x2="' + gx.toFixed(1) + '" y2="' + (H - pb) + '" stroke="' + gridCol + '" stroke-width="1"/>';
      svg += '<text class="pm-sc-muted" x="' + (pl - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" fill="' + mutedCol + '" font-size="10">' + yv.toFixed(1) + yUnit + '</text>';
      svg += '<text class="pm-sc-muted" x="' + gx.toFixed(1) + '" y="' + (H - pb + 14) + '" text-anchor="middle" fill="' + mutedCol + '" font-size="10">' + xv.toFixed(1) + xUnit + '</text>';
    }

    // 0 线（当可见范围内跨越 0 时绘出盈亏/零增长线）
    if (loY < 0 && hiY > 0) {
      var yZero = Y(0);
      svg += '<line class="pm-sc-axis" x1="' + pl + '" y1="' + yZero.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + yZero.toFixed(1) + '" stroke="' + axisCol + '" stroke-dasharray="2 2" stroke-width="1"/>';
    }
    if (loX < 0 && hiX > 0) {
      var xZero = X(0);
      svg += '<line class="pm-sc-axis" x1="' + xZero.toFixed(1) + '" y1="' + pt + '" x2="' + xZero.toFixed(1) + '" y2="' + (H - pb) + '" stroke="' + axisCol + '" stroke-dasharray="2 2" stroke-width="1"/>';
    }

    // 四象限中位数准星（仅在 ytd 且 5/5 齐备可比时开启；缺任意一家立即关闭整组中位数与象限！）
    if (useMedianCross) {
      var mx = X(medXMetric.value), my = Y(medYMetric.value);
      svg += '<line class="pm-quad-line" x1="' + mx.toFixed(1) + '" y1="' + pt + '" x2="' + mx.toFixed(1) + '" y2="' + (H - pb) + '" stroke="' + medCol + '" stroke-dasharray="4 3" stroke-width="1.2"/>';
      svg += '<line class="pm-quad-line" x1="' + pl + '" y1="' + my.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + my.toFixed(1) + '" stroke="' + medCol + '" stroke-dasharray="4 3" stroke-width="1.2"/>';
      svg += '<text class="pm-sc-med" x="' + (W - pr - 4) + '" y="' + (pt + 12) + '" text-anchor="end" fill="' + medCol + '" font-size="9.5" opacity="' + medTextOpacity + '">右上：营收增速&gt;中位 · 归母比&gt;中位</text>';
      svg += '<text class="pm-sc-muted" x="' + (pl + 4) + '" y="' + (H - pb - 5) + '" fill="' + mutedCol + '" font-size="9.5" opacity="' + noteTextOpacity + '">中位线：X ' + medXMetric.value.toFixed(2) + '% / Y ' + medYMetric.value.toFixed(2) + '%</text>';
    }

    // 绘制企业散点与防重叠标签
    points.forEach(function (ptItem, idx) {
      var px = X(ptItem.x), py = Y(ptItem.y);
      var isAnker = ptItem.ent.entity_id === 'anker';
      var fill = isAnker ? accentCol : dotCol;
      var labelLeft = px > W - pr - 64;
      var dy = (idx % 2 === 0) ? -7 : 13;
      var ty = Math.max(pt + 11, Math.min(H - pb - 4, py + dy));
      var tip = ptItem.ent.name + '（' + ptItem.ent.code + '）\n'
        + ptItem.xm.label + '：' + ptItem.x.toFixed(2) + ' ' + ptItem.xm.unit + '\n'
        + ptItem.ym.label + '：' + ptItem.y.toFixed(2) + ' ' + ptItem.ym.unit
        + '\n状态：未核验 · 同报告期公开财报对照';
      svg += '<g class="pm-scatter-pt" data-pm-co="' + esc(ptItem.ent.name) + '" style="cursor:pointer"><title>' + esc(tip) + '</title>'
        + '<circle class="' + (isAnker ? 'is-anker' : '') + '" cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (isAnker ? '5.2' : '4.4') + '" fill="' + fill + '" stroke="' + (dark ? '#131418' : '#FFFFFF') + '" stroke-width="1.5"/>'
        + '<text class="pm-sc-ink" x="' + (px + (labelLeft ? -7 : 7)).toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="' + (labelLeft ? 'end' : 'start') + '" fill="' + inkCol + '" font-size="10.8" font-weight="600">' + esc(ptItem.ent.short) + '</text>'
        + '</g>';
    });

    svg += '<text class="pm-sc-muted" x="' + ((pl + W - pr) / 2).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" fill="' + mutedCol + '" font-size="10.5" font-weight="600">' + esc(xAxisTitle) + '</text>';
    svg += '</svg>';
    return svg;
  }

  // ===== FE-B3：五强系统对比面板（严格分离：同报告期业绩[ytd/quarter/ttm] / 2025年报周转与CR5 / 2026H1主营构成与2025分部） =====
  function renderPeerMatrix(host, compact) {
    var api = A();
    var activeTab = 'income';   // 'income' | 'annual' | 'segment'
    var incomeBasis = 'ytd';    // 'ytd' | 'quarter' | 'ttm'

    function bindCompanyJump(container) {
      container.querySelectorAll('[data-pm-co]').forEach(function (nodeEl) {
        function activate(ev) {
          if (ev && ev.target && ev.target.closest && ev.target.closest('button[data-analytics-ref], a[href]')) return;
          var co = nodeEl.getAttribute('data-pm-co');
          if (!co) return;
          if (dash.getAttribute('data-studio-mode') === 'briefing') setStudioMode('full');
          var tab = dash.querySelector('[data-cotab="' + co + '"]');
          if (tab) {
            tab.click();
            tab.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        nodeEl.addEventListener('click', activate);
        if (nodeEl.tagName === 'TR') {
          nodeEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e); }
          });
        }
      });
    }

    function paintFallback() {
      var peers = collectPeers();
      if (!peers.length) {
        host.innerHTML = '<div class="pm-empty-gate">五强财报序列未通过当前时效门禁，已暂停横向矩阵展示。</div>';
        return;
      }
      var dark = isDark();
      var periodStr = peers[0].revDate || '—';
      var trs = peers.map(function (p) {
        var lineCol = trendColor(p.revYoy, dark, 1);
        return '<tr class="pm-row" data-pm-co="' + esc(p.name) + '" tabindex="0">'
          + '<td class="pm-co"><b>' + esc(p.name) + '</b><span class="pm-code">' + esc(p.code) + '</span><small class="pm-date">' + esc(periodStr) + '</small></td>'
          + '<td class="pm-num"><b>' + (p.revVal == null ? '—' : p.revVal.toFixed(2)) + '</b></td>'
          + '<td>' + (p.revYoy != null ? pctPill(p.revYoy, 2) : '<span class="peer-na">—</span>') + '</td>'
          + '<td class="pm-num"><b>' + (p.npVal == null ? '—' : p.npVal.toFixed(2)) + '</b></td>'
          + '<td class="pm-num">' + (p.parentShare == null ? '—' : p.parentShare.toFixed(2) + '%') + '</td>'
          + (!compact ? '<td class="pm-spark">' + miniSparkSvg(p.sparkVals, lineCol, 88, 24) + '</td>' : '')
          + '</tr>';
      }).join('');

      host.innerHTML = '<div class="pm-head">'
        + '<div><div class="pm-kicker-row"><span class="pm-kicker">PEER BENCHMARK · 同报告期固定顺序对照</span>'
        + '<span class="pm-nc-badge">未核验 · 基础快照只读模式</span></div>'
        + '<h3>上市竞对五强同报告期业绩一览（报告期末 ' + esc(periodStr) + '）</h3>'
        + '<p>归母净利占营收比 = 100 × 归母净利 / 营收 ≠ 毛利率或合并净利率；年报周转与半年报主营构成请点击企业行在下方独立卡片核对，不跨期混排。</p></div>'
        + '<button type="button" class="studio-pill-btn accent" data-open-compare-preset="peers">叠加五家营收曲线 ↗</button>'
        + '</div>'
        + '<div class="pm-table-wrap"><table class="pm-table"><thead><tr>'
        + '<th>公司（固定顺序）</th><th>累计营收（亿元）</th><th>累计营收同比</th><th>累计归母净利（亿元）</th><th>归母净利占营收比</th>'
        + (!compact ? '<th>累计营收轨迹</th>' : '')
        + '</tr></thead><tbody>' + trs + '</tbody></table></div>';
      bindCompanyJump(host);
    }

    function paintAnalytics() {
      var groups = api.getPeerMatrix();
      if (!groups.length) { paintFallback(); return; }
      var dark = isDark();

      function findGrp(basis, scopePrefix) {
        return groups.find(function (g) {
          return g.basis === basis && (!scopePrefix || g.scope_id.indexOf(scopePrefix) === 0);
        }) || null;
      }

      var tabBar = '<div class="pm-scope-tabs" role="tablist" aria-label="五强对标报告期维度">'
        + [
            { id: 'income', label: '同报告期业绩与四象限' },
            { id: 'annual', label: '2025年报周转与CR5' },
            { id: 'segment', label: '2026H1 主营构成' },
            { id: 'charging', label: '2025年报充电储能分部' }
          ].map(function (t) {
            var on = activeTab === t.id;
            return '<button type="button" role="tab" class="pm-scope-tab' + (on ? ' is-active' : '') + '" data-pm-tab="' + t.id + '" aria-selected="' + (on ? 'true' : 'false') + '">' + esc(t.label) + '</button>';
          }).join('')
        + '</div>';

      var bodyHtml = '';

      if (activeTab === 'income') {
        var grp = findGrp(incomeBasis, 'income.');
        var periodEnd = grp ? grp.period_end : '—';
        var medShare = api.getMetric('A15.median');
        var medGrowth = api.getMetric('A16.median');
        var basisMeta = {
          ytd: { title: '年初至报告期末累计（YTD）', note: '直接读取同报告期累计营收与累计归母净利；负基数或跨零盈亏项不作利润同比百分比排名，改列同比金额差。' },
          quarter: { title: '单季还原（Quarter · 相邻累计差分）', note: 'Q2–Q4 由同财年相邻累计金额差分还原（金额取整可能含尾差）；注意安克单季营收同比(+16.97%)与累计归母净利同比(+16.97%)分属不同口径。' },
          ttm: { title: '滚动近四季还原（TTM）', note: '由「上年全年 + 本期累计 − 上年同期累计」还原近四个季度滚动营收与归母净利规模，不混用累计同比标签。' }
        }[incomeBasis];

        var basisSwitch = '<div class="pm-basis-switch" role="group" aria-label="切换利润表核算时间基础">'
          + [
              { k: 'ytd', label: '累计 ytd' },
              { k: 'quarter', label: '单季 quarter' },
              { k: 'ttm', label: '近四季 ttm' }
            ].map(function (b) {
              var on = incomeBasis === b.k;
              return '<button type="button" class="pm-basis-btn' + (on ? ' is-active' : '') + '" data-pm-basis="' + b.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(b.label) + '</button>';
            }).join('')
          + '</div>';

        var rows = grp ? grp.rows : [];
        var isComp = !!(grp && grp.comparable && rows.length === 5);

        var scatterHtml = !compact
          ? ('<div class="pm-scatter-box">'
            + buildPeerScatterSvg(incomeBasis, rows, isComp, medGrowth, medShare, dark)
            + '</div>')
          : '';

        var theadHtml = '';
        var tbodyHtml = '';
        if (incomeBasis === 'ytd') {
          theadHtml = '<tr><th>公司（固定顺序）</th><th>累计营收（亿元）</th><th>累计营收同比</th><th>累计归母净利（亿元）</th><th>归母净利同比 / 金额差</th><th>归母净利占营收比</th><th>同比变动(pp)</th><th>证据</th></tr>';
          tbodyHtml = rows.map(function (r) {
            var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, code: '' };
            var m = r.metrics || {};
            var refs = ['revenue','revenue_yoy','profit','profit_yoy','profit_change','share','share_yoy_pp'].map(function (k) { return r.cells[k]; }).filter(Boolean).join(',');
            var pChg = m.profit_change && typeof m.profit_change.value === 'number' ? m.profit_change.value : null;
            var pYoy = m.profit_yoy && typeof m.profit_yoy.value === 'number' ? m.profit_yoy.value : null;
            var profitDeltaCell = pYoy !== null
              ? (pctPill(pYoy, 2) + (pChg !== null ? ' <small class="pm-sub-delta">(' + (pChg >= 0 ? '+' : '') + pChg.toFixed(2) + '亿)</small>' : ''))
              : (pChg !== null ? ('<span class="pm-amt-diff">同比 ' + (pChg >= 0 ? '+' : '') + pChg.toFixed(2) + ' 亿（跨零不排增速）</span>') : '<span class="peer-na">缺期</span>');
            var shYoy = m.share_yoy_pp && typeof m.share_yoy_pp.value === 'number' ? m.share_yoy_pp.value : null;
            return '<tr class="pm-row" data-pm-co="' + esc(ent.name) + '" tabindex="0">'
              + '<td class="pm-co"><b>' + esc(ent.name) + '</b><span class="pm-code">' + esc(ent.code) + '</span></td>'
              + '<td class="pm-num"><b>' + (m.revenue && m.revenue.value !== null ? fmtNum(m.revenue.value, 2) : '缺期') + '</b></td>'
              + '<td>' + (m.revenue_yoy && m.revenue_yoy.value !== null ? pctPill(m.revenue_yoy.value, 2) : '<span class="peer-na">缺期</span>') + '</td>'
              + '<td class="pm-num"><b>' + (m.profit && m.profit.value !== null ? fmtNum(m.profit.value, 2) : '缺期') + '</b></td>'
              + '<td>' + profitDeltaCell + '</td>'
              + '<td class="pm-num"><b>' + (m.share && m.share.value !== null ? fmtNum(m.share.value, 2) + '%' : '缺期') + '</b></td>'
              + '<td>' + (shYoy !== null ? formatDeltaPill(shYoy, 2, ' pp') : '<span class="peer-na">—</span>') + '</td>'
              + '<td>' + (refs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(refs) + '" data-analytics-title="' + esc(ent.name + ' · ' + periodEnd + ' 累计业绩证据') + '">核对 ↗</button>' : '—') + '</td>'
              + '</tr>';
          }).join('');
        } else if (incomeBasis === 'quarter') {
          theadHtml = '<tr><th>公司（固定顺序）</th><th>单季营收（亿元）</th><th>上年同季营收</th><th>单季营收同比</th><th>单季归母净利（亿元）</th><th>上年同季归母净利</th><th>证据</th></tr>';
          tbodyHtml = rows.map(function (r) {
            var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, code: '' };
            var m = r.metrics || {};
            var refs = Object.keys(r.cells || {}).map(function (k) { return r.cells[k]; }).join(',');
            return '<tr class="pm-row" data-pm-co="' + esc(ent.name) + '" tabindex="0">'
              + '<td class="pm-co"><b>' + esc(ent.name) + '</b><span class="pm-code">' + esc(ent.code) + '</span></td>'
              + '<td class="pm-num"><b>' + (m.revenue && m.revenue.value !== null ? fmtNum(m.revenue.value, 2) : '缺同季') + '</b></td>'
              + '<td class="pm-num">' + (m.prior_revenue && m.prior_revenue.value !== null ? fmtNum(m.prior_revenue.value, 2) : '缺同季') + '</td>'
              + '<td>' + (m.revenue_yoy && m.revenue_yoy.value !== null ? pctPill(m.revenue_yoy.value, 2) : '<span class="peer-na">缺同季</span>') + '</td>'
              + '<td class="pm-num"><b>' + (m.profit && m.profit.value !== null ? fmtNum(m.profit.value, 2) : '缺同季') + '</b></td>'
              + '<td class="pm-num">' + (m.prior_profit && m.prior_profit.value !== null ? fmtNum(m.prior_profit.value, 2) : '缺同季') + '</td>'
              + '<td>' + (refs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(refs) + '" data-analytics-title="' + esc(ent.name + ' · ' + periodEnd + ' 单季还原证据') + '">核对 ↗</button>' : '—') + '</td>'
              + '</tr>';
          }).join('');
        } else {
          theadHtml = '<tr><th>公司（固定顺序）</th><th>滚动四季营收 TTM（亿元）</th><th>滚动四季归母净利 TTM（亿元）</th><th>核算区间</th><th>证据</th></tr>';
          tbodyHtml = rows.map(function (r) {
            var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, code: '' };
            var m = r.metrics || {};
            var cp = m.revenue && m.revenue.compare_period;
            var refs = Object.keys(r.cells || {}).map(function (k) { return r.cells[k]; }).join(',');
            return '<tr class="pm-row" data-pm-co="' + esc(ent.name) + '" tabindex="0">'
              + '<td class="pm-co"><b>' + esc(ent.name) + '</b><span class="pm-code">' + esc(ent.code) + '</span></td>'
              + '<td class="pm-num"><b>' + (m.revenue && m.revenue.value !== null ? fmtNum(m.revenue.value, 2) : '缺期') + '</b></td>'
              + '<td class="pm-num"><b>' + (m.profit && m.profit.value !== null ? fmtNum(m.profit.value, 2) : '缺期') + '</b></td>'
              + '<td class="pm-period-cell">' + (cp ? esc(cp.start + ' → ' + cp.end) : esc(periodEnd)) + '</td>'
              + '<td>' + (refs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(refs) + '" data-analytics-title="' + esc(ent.name + ' · ' + periodEnd + ' TTM 滚动四季证据') + '">核对 ↗</button>' : '—') + '</td>'
              + '</tr>';
          }).join('');
        }

        if (!isComp) {
          PEER_ENTITIES.forEach(function (entity) {
            if (!rows.some(function (r) { return r.entity_id === entity.entity_id; })) {
              tbodyHtml += '<tr class="pm-missing"><td>' + esc(entity.name) + '</td><td colspan="' +
                (incomeBasis === 'ytd' ? 7 : incomeBasis === 'quarter' ? 6 : 4) + '">当期缺少同口径披露，未参与比较</td></tr>';
            }
          });
        }
        bodyHtml = '<div class="pm-subbar">'
          + '<div class="pm-subbar-meta"><strong>共同报告期末：' + esc(periodEnd) + ' · ' + esc(basisMeta.title) + '</strong>'
          + '<span>' + (isComp ? '5/5 家同口径齐备' : '部分企业缺期 · 已关闭整组中位数与象限') + '</span></div>'
          + basisSwitch
          + '</div>'
          + '<p class="pm-boundary-note">' + esc(basisMeta.note) + '</p>'
          + '<div class="pm-income-layout' + (compact ? ' is-compact' : '') + '">'
          + scatterHtml
          + '<div class="pm-table-wrap"><table class="pm-table"><thead>' + theadHtml + '</thead><tbody>'
          + (tbodyHtml || '<tr><td colspan="8">当前报告期无可比记录</td></tr>')
          + '</tbody></table></div></div>';

      } else if (activeTab === 'annual') {
        var turnGrp = findGrp('annual', 'turnover.');
        var cr5Grp = findGrp('annual', 'clients.');
        var annualEnd = (turnGrp && turnGrp.period_end) || (cr5Grp && cr5Grp.period_end) || '2025-12-31';
        var cr5Med = api.getMetric('A20.median');
        var turnByEnt = Object.create(null), cr5ByEnt = Object.create(null);
        if (turnGrp) turnGrp.rows.forEach(function (r) { turnByEnt[r.entity_id] = r; });
        if (cr5Grp) cr5Grp.rows.forEach(function (r) { cr5ByEnt[r.entity_id] = r; });

        var annualRows = PEER_ENTITIES.map(function (ent) {
          var tr = turnByEnt[ent.entity_id], cr = cr5ByEnt[ent.entity_id];
          var tm = (tr && tr.metrics) || {}, cm = (cr && cr.metrics) || {};
          var refs = []
            .concat(tr && tr.cells ? Object.keys(tr.cells).map(function (k) { return tr.cells[k]; }) : [])
            .concat(cr && cr.cells ? Object.keys(cr.cells).map(function (k) { return cr.cells[k]; }) : [])
            .slice(0, 6).join(',');
          var invChg = tm.inventory_change && tm.inventory_change.value !== null ? tm.inventory_change.value : null;
          var arChg = tm.receivable_change && tm.receivable_change.value !== null ? tm.receivable_change.value : null;
          var cr5D = cm.delta_pp && cm.delta_pp.value !== null ? cm.delta_pp.value : null;
          return '<tr class="pm-row" data-pm-co="' + esc(ent.name) + '" tabindex="0">'
            + '<td class="pm-co"><b>' + esc(ent.name) + '</b><span class="pm-code">' + esc(ent.code) + '</span></td>'
            + '<td class="pm-num"><b>' + (tm.inventory_days && tm.inventory_days.value !== null ? fmtNum(tm.inventory_days.value, 1) + ' 天' : '—') + '</b>'
            + (invChg !== null ? ' <small>(' + (invChg >= 0 ? '+' : '') + invChg.toFixed(1) + '天)</small>' : '') + '</td>'
            + '<td class="pm-num"><b>' + (tm.receivable_days && tm.receivable_days.value !== null ? fmtNum(tm.receivable_days.value, 1) + ' 天' : '—') + '</b>'
            + (arChg !== null ? ' <small>(' + (arChg >= 0 ? '+' : '') + arChg.toFixed(1) + '天)</small>' : '') + '</td>'
            + '<td class="pm-num"><b>' + (cm.share && cm.share.value !== null ? fmtNum(cm.share.value, 2) + '%' : '—') + '</b>'
            + (cr5D !== null ? ' ' + formatDeltaPill(cr5D, 2, ' pp') : '') + '</td>'
            + '<td class="pm-num">' + (cm.amount && cm.amount.value !== null ? fmtNum(cm.amount.value, 2) + ' 亿' : '—') + '</td>'
            + '<td>' + (refs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(refs) + '" data-analytics-title="' + esc(ent.name + ' · ' + annualEnd + ' 年报周转与CR5原文页码证据') + '">年报页码 ↗</button>' : '—') + '</td>'
            + '</tr>';
        }).join('');

        bodyHtml = '<div class="pm-subbar"><div class="pm-subbar-meta">'
          + '<strong>独立年报窗口：' + esc(annualEnd) + '（365 / 正周转率折算天数 · 同年年报前五大客户汇总）</strong>'
          + (cr5Med && cr5Med.value !== null && cr5Grp && cr5Grp.comparable ? '<span>五家 CR5 中位数：' + cr5Med.value.toFixed(2) + '%</span>' : '')
          + '</div></div>'
          + '<p class="pm-boundary-note">严格锁定同年完整年报（' + esc(annualEnd) + '），不与 2026Q3 季报或 2026H1 半年报混列；点击「年报页码」可核对巨潮 PDF 页码与 SHA-256 证据。</p>'
          + '<div class="pm-table-wrap"><table class="pm-table"><thead><tr>'
          + '<th>公司（固定顺序）</th><th>存货周转天数（同比差）</th><th>应收周转天数（同比差）</th><th>前五客户占比 CR5（同比）</th><th>前五客户销售额</th><th>原文证据</th>'
          + '</tr></thead><tbody>' + annualRows + '</tbody></table></div>';

      } else {
        var ankerSegGrp = findGrp('segment', 'charging_annual.');
        var h1SegGrp = findGrp('segment', 'reported_h1.');
        var ankerHtml = '';
        if (ankerSegGrp && ankerSegGrp.rows.length) {
          var ar = ankerSegGrp.rows[0], am = ar.metrics || {};
          var aRefs = Object.keys(ar.cells || {}).map(function (k) { return ar.cells[k]; }).join(',');
          ankerHtml = '<div class="pm-seg-anker-box">'
            + '<div class="pm-seg-box-head"><div><span class="pm-seg-period">2025年报分部（' + esc(ankerSegGrp.period_end) + ' · P79）</span>'
            + '<h4>安克创新 · 充电储能类分部独立披露</h4></div>'
            + (aRefs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(aRefs) + '" data-analytics-title="安克创新 · 2025年报充电储能分部证据">核对证据 ↗</button>' : '')
            + '</div>'
            + '<div class="pm-seg-kpis">'
            + '<div><span>充电储能收入</span><b>' + (am.revenue && am.revenue.value !== null ? fmtNum(am.revenue.value, 2) + ' 亿元' : '—') + '</b>'
            + (am.revenue_yoy && am.revenue_yoy.value !== null ? ' ' + pctPill(am.revenue_yoy.value, 2) : '') + '</div>'
            + '<div><span>占总营收比</span><b>' + (am.share && am.share.value !== null ? fmtNum(am.share.value, 2) + '%' : '—') + '</b>'
            + (am.share_yoy && am.share_yoy.value !== null ? ' ' + formatDeltaPill(am.share_yoy.value, 2, ' pp') : '') + '</div>'
            + '<div><span>分部毛利率</span><b>' + (am.margin && am.margin.value !== null ? fmtNum(am.margin.value, 2) + '%' : '—') + '</b>'
            + (am.margin_yoy && am.margin_yoy.value !== null ? ' ' + formatDeltaPill(am.margin_yoy.value, 2, ' pp') : '') + '</div>'
            + '</div></div>';
        }

        var h1CardsHtml = '';
        if (h1SegGrp && h1SegGrp.rows.length) {
          h1CardsHtml = '<div class="pm-seg-h1-wrap">'
            + '<div class="pm-seg-h1-title">四家制造同业 · ' + esc(h1SegGrp.period_end) + ' 半年报各自原报主营构成（分类定义不同，禁做五家横向排名或 100% 归一堆叠）</div>'
            + '<div class="pm-seg-h1-grid">'
            + h1SegGrp.rows.map(function (r) {
                var ent = ENTITY_BY_ID[r.entity_id] || { name: r.entity_id, short: r.entity_id, code: '' };
                var m = r.metrics || {};
                var refs = Object.keys(r.cells || {}).map(function (k) { return r.cells[k]; }).join(',');
                var parts = ['part1', 'part2', 'part3', 'part4', 'part5'].map(function (k) { return m[k]; }).filter(function (x) { return x && typeof x.value === 'number'; });
                var tot = m.total && typeof m.total.value === 'number' ? m.total.value : null;
                var bars = parts.map(function (pm) {
                  var cleanLbl = pm.label.replace(new RegExp('^' + ent.short), '').replace(/占比$/, '');
                  var w = Math.max(1, Math.min(100, pm.value));
                  return '<div class="pm-mix-item"><div class="pm-mix-line"><span>' + esc(cleanLbl) + '</span><b>' + pm.value.toFixed(2) + '%</b></div>'
                    + '<div class="pm-mix-bar"><span style="width:' + w.toFixed(2) + '%"></span></div></div>';
                }).join('');
                var totNote = tot !== null ? ('原列合计 ' + tot.toFixed(2) + '%' + (Math.abs(tot - 100) > 0.005 ? '（保留取整尾差）' : '')) : '';
                return '<div class="pm-seg-card" data-pm-co="' + esc(ent.name) + '">'
                  + '<div class="pm-seg-card-top"><b>' + esc(ent.name) + ' <small>' + esc(ent.code) + '</small></b>'
                  + (refs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(refs) + '" data-analytics-title="' + esc(ent.name + ' · 2026H1 主营构成证据') + '">证据 ↗</button>' : '')
                  + '</div>'
                  + bars
                  + '<div class="pm-seg-card-foot">' + esc(totNote) + (r.pid === 'P221' ? ' · 主营构成，不推断并表贡献' : '') + '</div>'
                  + '</div>';
              }).join('')
            + '</div></div>';
        }
        bodyHtml = (activeTab === 'charging' ? ankerHtml : h1CardsHtml) || '<p class="pm-empty-gate">本期未提供可核对的分部数据。</p>';
      }

      host.innerHTML = '<div class="pm-head">'
        + '<div><div class="pm-kicker-row"><span class="pm-kicker">PEER SYSTEM COMPARISON · 五强分期同口径系统对标</span>'
        + '<span class="pm-nc-badge">未核验 · 同报告期对照</span></div>'
        + '<h3>上市竞对五强财务、周转与主营构成对照面板</h3>'
        + '<p>归母净利占营收比 = 100 × 归母净利 / 营收 ≠ 毛利率 / 合并净利率；季报、年报与半年报严格分栏隔离，点击公司可直达下方企业档案。</p></div>'
        + '<button type="button" class="studio-pill-btn accent" data-open-compare-preset="peers">叠加五家营收曲线 ↗</button>'
        + '</div>'
        + tabBar
        + bodyHtml;

      host.querySelectorAll('[data-pm-tab]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeTab = btn.getAttribute('data-pm-tab');
          paintAnalytics();
          host.querySelector('[data-pm-tab][aria-selected=true]').focus({ preventScroll: true });
        });
      });
      host.querySelectorAll('[data-pm-basis]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          incomeBasis = btn.getAttribute('data-pm-basis');
          paintAnalytics();
          host.querySelector('[data-pm-basis][aria-pressed=true]').focus({ preventScroll: true });
        });
      });
      bindCompanyJump(host);
    }

    function paint() {
      if (A()) paintAnalytics();
      else paintFallback();
    }

    paint();
    dash.addEventListener('dns:theme-change', paint);
    dash.addEventListener('dns:print-mode-change', paint);
  }

  // ===== 4. FIX-FE 核心成本观察与本期异动计算（严格先筛资格再排序截取，绝不放留值/未知/冻结入榜） =====
  var COST_DEFS = [
    { pid: 'P26', name: 'LME 伦铜', role: 'cost', upHint: '外盘铜报价上行', downHint: '外盘铜报价回落' },
    { pid: 'P27', name: '沪铜主力', role: 'cost', upHint: '沪铜主力上行', downHint: '沪铜主力回落' },
    { pid: 'P21', name: 'USD / CNY', role: 'fx', upHint: '中间价上行', downHint: '中间价下行' },
    { pid: 'P36', name: '布伦特原油', role: 'cost', upHint: '原油报价上行', downHint: '原油报价回落' },
    { pid: 'P37', name: 'SCFI 海运价', role: 'cost', upHint: '海运指数上行', downHint: '海运指数回落' }
  ];

  function computeCostLens() {
    var api = A();
    var allMetrics = (api && typeof DDATA !== 'undefined' && DDATA && DDATA._analytics && DDATA._analytics.metrics)
      ? DDATA._analytics.metrics : null;
    return COST_DEFS.map(function (c) {
      // FIX-FE：严格资格拦截（硬拒 P37 等留值/超期/未知/冻结项）
      if (!checkEligible(c.pid)) return null;
      var moveId = 'MOVE.' + c.pid + '.close';
      var hasMoveMetric = !!(allMetrics && Object.prototype.hasOwnProperty.call(allMetrics, moveId));
      var moveM = api ? api.getMetric(moveId) : null;
      // BUG-W2-01：新分析包已声明该指标但被阻断/样本不足/无值/校验未过时，严禁回退原始实时行自算涨跌
      if (api && hasMoveMetric) {
        if (!moveM || typeof moveM.value !== 'number' || !Number.isFinite(moveM.value)
            || moveM.quality_flag === 'blocked' || moveM.quality_flag === 'insufficient'
            || moveM.is_diagnostic_only === true || !moveM.as_of
            || (typeof api.validateEvidenceRefs === 'function' && !api.validateEvidenceRefs(moveM))) {
          return null;
        }
      }
      var rows = validRows(c.pid, 1);
      if (!rows.length) return null;
      if (moveM && typeof moveM.value === 'number') {
        rows = rows.filter(function (r) { return r[0] <= moveM.as_of; });
        if (!rows.length || rows[rows.length - 1][0] !== moveM.as_of) return null;
      } else {
        moveM = null;
      }
      var last = rows[rows.length - 1];
      var prev = rows.length >= 2 ? rows[rows.length - 2] : null;
      var pct = (moveM && typeof moveM.value === 'number')
        ? moveM.value
        : ((prev && prev[1] !== 0) ? ((last[1] - prev[1]) / Math.abs(prev[1]) * 100) : null);
      var dateStr = (moveM && moveM.as_of) ? moveM.as_of : last[0];
      var ds = pct != null && typeof deltaState === 'function' ? deltaState(pct, 2) : null;
      var notChecked = isNotCheckedPid(c.pid);
      var baseHint = pct == null ? '单点观测' : ((!ds || ds.dir === 'flat' || Math.abs(pct) < 0.05) ? '相邻观测持平' : (pct > 0 ? c.upHint : c.downHint));
      return {
        pid: c.pid, name: c.name, val: fmtVal(c.pid, last[1]), unit: unitOf(c.pid),
        date: dateStr, pct: pct, favorable: null, notChecked: notChecked,
        hint: baseHint + (notChecked ? ' · 未核验' : ''),
        spark: rows.slice(-24).map(function (r) { return r[1]; })
      };
    }).filter(Boolean);
  }

  function collectBlockedCostNotes() {
    var api = A();
    var allMetrics = (api && typeof DDATA !== 'undefined' && DDATA && DDATA._analytics && DDATA._analytics.metrics)
      ? DDATA._analytics.metrics : null;
    if (!api || !allMetrics) return [];
    return COST_DEFS.map(function (c) {
      if (!checkEligible(c.pid)) return null;
      var moveId = 'MOVE.' + c.pid + '.close';
      if (!Object.prototype.hasOwnProperty.call(allMetrics, moveId)) return null;
      var moveM = api.getMetric(moveId);
      var validNum = !!(moveM && typeof moveM.value === 'number' && Number.isFinite(moveM.value)
        && moveM.quality_flag !== 'blocked' && moveM.quality_flag !== 'insufficient'
        && moveM.is_diagnostic_only !== true && moveM.as_of
        && (typeof api.validateEvidenceRefs !== 'function' || api.validateEvidenceRefs(moveM)));
      if (validNum) return null;
      var raw = allMetrics[moveId] || {};
      var gaps = (moveM && Array.isArray(moveM.data_gaps) && moveM.data_gaps.length)
        ? moveM.data_gaps
        : (Array.isArray(raw.data_gaps) ? raw.data_gaps : []);
      var reason = gaps.length ? gaps.join('；') : (raw.quality_flag === 'insufficient' ? '样本不足' : '未通过当前收盘资格校验');
      return { pid: c.pid, name: c.name, reason: reason };
    }).filter(Boolean);
  }

  function computeTopMovers(limit) {
    var maxItems = limit || 6;
    var pageId = currentPageId();
    var api = A();

    // 1) 新包优先消费 Python 已过门禁同比较窗的 DNSAnalytics.getMovers(pageId)
    if (api) {
      var mvList = api.getMovers(pageId);
      var resolved = [];
      mvList.forEach(function (m) {
        if (!m || !Array.isArray(m.pids) || !m.pids.length) return;
        var pid = m.pids[0];
        if (!checkEligible(pid, { requireVerifiedPass: true })) return;
        var card = (m.mids && m.mids[0] && findLocalCardByModuleNumber(m.mids[0])) || findLocalCardForPid(pid);
        if (!card || card.getAttribute('data-change') === 'none' || card.getAttribute('data-trend') === 'none') return;
        if (isPercentSeries(pid)) return;
        var rows = validRows(pid, 1).filter(function (r) { return r[0] <= m.as_of; });
        if (!rows.length || rows[rows.length - 1][0] !== m.as_of) return;
        var lastVal = rows[rows.length - 1][1];
        var titleNode = card.querySelector('.card-top .t');
        var sec = card.closest('.mod');
        var secName = sec && sec.querySelector('.sec-head h2') ? sec.querySelector('.sec-head h2').textContent.trim() : '';
        var cp = m.compare_period;
        resolved.push({
          pid: pid, mid: card.getAttribute('data-mid'), metricId: m.id,
          title: titleNode ? titleNode.textContent.trim() : m.label,
          secName: secName,
          val: lastVal !== null ? fmtVal(pid, lastVal) : '—',
          unit: unitOf(pid),
          date: cp ? (cp.start.slice(5) + '→' + cp.end) : (m.as_of || ''),
          pct: m.value,
          absPct: Math.abs(m.value),
          spark: rows.slice(-18).map(function (r) { return r[1]; })
        });
      });
      return resolved.slice(0, maxItems);
    }

    // 旧包没有同窗、同口径的逐项证据，原卡仍可查阅，禁止从末两行自行拼榜。
    return [];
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
    if (!mid) return;
    if (dash.getAttribute('data-studio-mode') === 'briefing') setStudioMode('full');
    var card = dash.querySelector('[data-mid="' + mid + '"]');
    if (!card) return;
    if (typeof window.DNSRevealCard === 'function') {
      window.DNSRevealCard(card);
    } else {
      var panel = card.closest('[data-copanel]');
      if (panel && panel.hidden) {
        var co = panel.getAttribute('data-copanel');
        var tab = dash.querySelector('[data-cotab="' + co + '"]');
        if (tab) tab.click();
      }
    }
    window.requestAnimationFrame(function () {
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      card.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      card.classList.add('workspace-highlight');
      setTimeout(function () { card.classList.remove('workspace-highlight'); }, 1600);
    });
  }

  // ===== 5. FE-A6 角色专属一分钟导读带 #deptLens（#workspaceOverview 正下方默认可见，严格不增第 4 个 .workspace-metric） =====
  var DEPT_LENS_COPY = {
    strategy: {
      roleLabel: '战略与经营导读',
      windowFocus: '聚焦宏观景气（PMI）、外盘铜折算参考与上市竞对五强同报告期业绩对照。',
      boundary: '外盘铜×中间价仅作公开折算参考，不代表和宏内部 BOM 成本或采购建议；留值与超期项已从当前异动隔离。',
      fallbackSlots: [
        { label: '美国制造业 PMI', pid: 'P1', target_mid: 'M002_美国制造业PMIISM', empty_text: '前往 M002 核对最新制造业 PMI 与 50 荣枯分界' },
        { label: 'LME 伦铜报价', pid: 'P26', target_mid: 'M019_伦铜CFD', empty_text: '前往 M019 核对外盘伦铜最新有效收盘' },
        { label: '同业五强业绩', pid: 'P205', target_mid: 'M055_累计营收', empty_text: '前往竞对板块查看五强同报告期业绩矩阵' }
      ]
    },
    marketing: {
      roleLabel: '市场与渠道导读',
      windowFocus: '聚焦 Amazon 美国站线材/充电配件全样本价格带中位数与全球手机品牌季度份额变化。',
      boundary: 'Amazon 榜单为单日 30 席样本价格分布，不等同销量或 GMV；手机品牌份额保留原表取整差（98%/101%），不归一化。',
      fallbackSlots: [
        { label: 'Amazon 线材榜中位价', pid: 'P66', target_mid: 'M047_Amazon线材榜', isTopMedian: true, empty_text: '前往 M047 查看线材榜 30 席价格带' },
        { label: '充电配件榜中位价', pid: 'P68', target_mid: 'M048_Amazon手机充电配件榜', isTopMedian: true, empty_text: '前往 M048 查看充电配件榜 30 席价格带' },
        { label: '手机品牌季度份额', pid: 'P49', target_mid: 'M033_手机品牌份额多季度', empty_text: '前往 M033 查看多季品牌份额与取整说明' }
      ]
    },
    design: {
      roleLabel: '工业与体验设计导读',
      windowFocus: '聚焦公开充电产品拆解内部工艺、音频第三方评测反馈及 WPC Qi2 无线充认证进展。',
      boundary: '公开拆解与评测仅反映已收录单品样本，不代表全量消费者意见；WPC 认证库计数不代表新品出货量。',
      fallbackSlots: [
        { label: '充电产品拆解样本', target_mid: 'M101_充电头网拆解报告', empty_text: '查看已收录拆解图片、内部结构与用料摘要' },
        { label: '音频产品公开评测', target_mid: 'M102_我爱音频网评测', empty_text: '按主题胶囊快筛第三方体验与评测原文' },
        { label: 'WPC Qi2 认证观察', pid: 'P56', target_mid: 'M041_Qi2磁吸认证占比', empty_text: '查看认证库 Qi2 / Qi2.2 代理占比记录' }
      ]
    },
    product: {
      roleLabel: '产品规划与规格导读',
      windowFocus: '聚焦全球手机/PC/平板季度出货方向、WPC Qi2 认证结构及 Amazon 充电配件主力价格区间。',
      boundary: '终端出货同比与认证条目仅作上游生态背景，不等同配件实际订单；单日榜单席位不代表市场销量份额。',
      fallbackSlots: [
        { label: '全球手机出货同比', pid: 'P44', col: 2, target_mid: 'M034_全球手机出货量', empty_text: '前往 M034 查看全球智能手机季度出货记录' },
        { label: 'WPC Qi2 认证结构', pid: 'P56', target_mid: 'M041_Qi2磁吸认证占比', empty_text: '前往 M041 查看无线充认证总量与结构' },
        { label: '充电配件价格带', pid: 'P68', target_mid: 'M048_Amazon手机充电配件榜', isTopMedian: true, empty_text: '前往 M048 核对美国站充电配件价格分布' }
      ]
    },
    hr: {
      roleLabel: '人力与组织背景导读',
      windowFocus: '聚焦上市同行公开募投扩产公告、投资者互动问答业务线索及本页监测范围状态。',
      boundary: '挂牌职位数不代表实际招聘人数，跨范围不计算增幅。公告仅作业务背景。',
      fallbackSlots: [
        { label: '同行募投与扩产公告', target_mid: 'M061_产能扩产募投公告', empty_text: '查阅已收录的公开产能与募投项目公告原文' },
        { label: '投资者问答业务线索', target_mid: 'M059_投资者问答与公告线索', empty_text: '从互动易公开问答了解同行业务方向背景' },
        { label: '公开招聘监测状态', target_mid: null, empty_text: '五家同业按企业主页非实习挂牌统计，薪资仅含月薪岗位。' }
      ]
    }
  };

  function formatLensMetricChip(m) {
    if (!m || typeof m.value !== 'number') return '';
    var u = m.unit || '';
    var isCount = (u === '个' || u === '席' || u === '条' || u === '类') || ((u === 'bp' || u === '天') && Number.isInteger(m.value));
    var dec = isCount ? 0 : 2;
    var num = fmtNum(m.value, dec);
    var sign = ((u === 'pp' || u === 'bp' || /同比|差|gap|return|change|delta/.test(m.id)) && m.value > 0) ? '+' : '';
    var unitStr = (u === '%' || u === 'pp' || u === 'bp') ? u : (' ' + u);
    var nc = m.quality_flag === 'not_checked' ? ' · 未核验' : '';
    var dt = m.as_of ? ('（截至 ' + m.as_of.slice(5) + nc + '）') : (nc ? '（未核验）' : '');
    return m.label + ' ' + sign + num + unitStr + dt;
  }

  function countLocalGovernanceGaps() {
    var provList = (typeof PROV !== 'undefined' && Array.isArray(PROV)) ? PROV : [];
    var fMap = (typeof DDATA !== 'undefined' && DDATA && DDATA._freshness) ? DDATA._freshness : null;
    var retained = 0, unknown = 0, paused = 0, staleOnly = 0;
    provList.forEach(function (p) {
      var pid = 'P' + p.id;
      var isFrz = p.status === '暂停采集' || (typeof isFrozenPid === 'function' && isFrozenPid(pid));
      if (isFrz) { paused++; return; }
      var f = fMap && fMap[pid];
      if (!f) return;
      if (f.retained_previous === true) retained++;
      else if ((f.freshness_status || 'unknown') === 'unknown') unknown++;
      else if (f.freshness_status === 'stale') staleOnly++;
    });
    return { totalProv: provList.length, retained: retained, unknown: unknown, paused: paused, staleOnly: staleOnly };
  }

  function renderDeptLens() {
    var host = document.getElementById('deptLens');
    if (!host) return;
    var pageId = currentPageId();
    var copy = DEPT_LENS_COPY[pageId] || DEPT_LENS_COPY.strategy;
    var api = A();
    var snapAsOf = (typeof DDATA !== 'undefined' && DDATA && DDATA._snapshot && DDATA._snapshot.as_of)
      || (typeof getSnapshotDate === 'function' ? getSnapshotDate() : '—');
    var dataAsOf = (typeof DDATA !== 'undefined' && DDATA && DDATA._snapshot && DDATA._snapshot.data_as_of) || snapAsOf;

    var slotsHtml = '';
    var apiSlots = api ? api.getLens(pageId) : [];
    if (apiSlots.length) {
      slotsHtml = apiSlots.map(function (slot) {
        var hasTarget = !!(slot.target_mid && dash.querySelector('[data-mid="' + slot.target_mid + '"]'));
        var summaryText = (Array.isArray(slot.metrics) && slot.metrics.length)
          ? slot.metrics.map(formatLensMetricChip).filter(Boolean).join('；')
          : slot.empty_text;
        if (hasTarget) {
          return '<button type="button" class="lens-anchor-item" data-lens-jump="' + esc(slot.target_mid) + '">'
            + '<span class="lens-anchor-head"><b>' + esc(slot.label) + '</b><span class="lens-go">定位核对 ↙</span></span>'
            + '<span class="lens-anchor-body">' + esc(summaryText) + '</span>'
            + '</button>';
        }
        if (slot.metric_ids.length) {
          return '<button type="button" class="lens-anchor-item" data-analytics-ref="' + esc(slot.metric_ids.join(',')) + '" data-analytics-title="' + esc(slot.label) + '">'
            + '<span class="lens-anchor-head"><b>' + esc(slot.label) + '</b><span class="lens-go">查看证据 ↗</span></span>'
            + '<span class="lens-anchor-body">' + esc(summaryText) + '</span></button>';
        }
        return '<div class="lens-anchor-item is-static">'
          + '<span class="lens-anchor-head"><b>' + esc(slot.label) + '</b><span class="lens-static-tag">状态说明</span></span>'
          + '<span class="lens-anchor-body">' + esc(summaryText) + '</span>'
          + '</div>';
      }).join('');
    } else {
      // 旧包无 _analytics 时优雅回退：仅读取通过严格资格门禁的本页在期卡片或定性说明，人力页零数值编造
      slotsHtml = copy.fallbackSlots.map(function (fb) {
        var hasTarget = !!(fb.target_mid && dash.querySelector('[data-mid="' + fb.target_mid + '"]'));
        var text = fb.empty_text;
        if (fb.pid && checkEligible(fb.pid)) {
          if (fb.isTopMedian && typeof TOPS !== 'undefined' && TOPS[fb.pid] && TOPS[fb.pid].sample_stats && typeof TOPS[fb.pid].sample_stats.median_price === 'number') {
            var st = TOPS[fb.pid].sample_stats;
            text = '30 席全样本中位价 $' + st.median_price.toFixed(2) + '（快照 ' + (TOPS[fb.pid].date || '—') + (isNotCheckedPid(fb.pid) ? ' · 未核验' : '') + '）';
          } else {
            var colIdx = fb.col || 1;
            var rows = validRows(fb.pid, colIdx);
            if (rows.length) {
              var last = rows[rows.length - 1];
              text = '最新合格记录 ' + fmtVal(fb.pid, last[colIdx]) + ' ' + (fb.col === 2 ? '%' : unitOf(fb.pid)) + '（截至 ' + last[0] + (isNotCheckedPid(fb.pid) ? ' · 未核验' : '') + '）';
            }
          }
        }
        if (hasTarget) {
          return '<button type="button" class="lens-anchor-item" data-lens-jump="' + esc(fb.target_mid) + '">'
            + '<span class="lens-anchor-head"><b>' + esc(fb.label) + '</b><span class="lens-go">定位模块 ↙</span></span>'
            + '<span class="lens-anchor-body">' + esc(text) + '</span>'
            + '</button>';
        }
        if (fb.pid && pageId !== 'strategy' && pageId !== 'hr' && checkEligible(fb.pid)) {
          return '<a class="lens-anchor-item" data-dashboard-page="strategy" href="index.html"><span class="lens-anchor-head"><b>'
            + esc(fb.label) + '</b><span class="lens-go">战略看板 ↗</span></span><span class="lens-anchor-body">' + esc(text) + '</span></a>';
        }
        return '<div class="lens-anchor-item is-static">'
          + '<span class="lens-anchor-head"><b>' + esc(fb.label) + '</b><span class="lens-static-tag">范围说明</span></span>'
          + '<span class="lens-anchor-body">' + esc(text) + '</span>'
          + '</div>';
      }).join('');
    }

    var gaps = countLocalGovernanceGaps();
    var gapTags = [];
    if (gaps.retained > 0) gapTags.push('<span class="lens-gap-chip is-retained">留值隔离 ' + gaps.retained + ' 项</span>');
    if (gaps.staleOnly > 0) gapTags.push('<span class="lens-gap-chip is-retained">超期 ' + gaps.staleOnly + ' 项</span>');
    if (gaps.unknown > 0) gapTags.push('<span class="lens-gap-chip is-unknown">时钟待核 ' + gaps.unknown + ' 项</span>');
    if (gaps.paused > 0) gapTags.push('<span class="lens-gap-chip is-frozen">暂停/未获批 ' + gaps.paused + ' 项（不计故障率）</span>');
    if (!gapTags.length) gapTags.push('<span class="lens-gap-chip is-clean">本页在板词条均在有效期内</span>');

    host.innerHTML =
      '<div class="dept-lens-grid">'
      + '<div class="dept-lens-col">'
      + '<span class="dept-lens-kicker">① 核心观察与评估窗 · ' + esc(copy.roleLabel) + '</span>'
      + '<p class="dept-lens-lead">' + esc(copy.windowFocus) + '</p>'
      + '<div class="dept-lens-clocks">'
      + '<span>快照评估日 <b>' + esc(snapAsOf) + '</b></span>'
      + '<span>最新观测截至 <b>' + esc(dataAsOf) + '</b></span>'
      + (!api ? '<span class="lens-fallback-pill">基础快照模式</span>' : '')
      + '</div>'
      + '<small class="dept-lens-clock-note">历史快照仅回答“截至评估日已知观测”，不授权今日实时交易或行动。</small>'
      + '</div>'
      + '<div class="dept-lens-col">'
      + '<span class="dept-lens-kicker">② 关键变化与核对锚点（点击直达原卡）</span>'
      + '<div class="lens-anchor-list">' + slotsHtml + '</div>'
      + '</div>'
      + '<div class="dept-lens-col">'
      + '<span class="dept-lens-kicker">③ 数据边界与缺口隔离条</span>'
      + '<div class="lens-gap-chips">' + gapTags.join('') + '</div>'
      + '<p class="dept-lens-boundary">' + esc(copy.boundary) + '</p>'
      + ((gaps.retained + gaps.staleOnly) > 0
          ? '<button type="button" class="lens-prov-link" data-open-degraded="1">在附录核对本页异常/留值明细 ↓</button>'
          : '<a class="lens-prov-link" href="#appendix">查阅本页数据溯源索引 ↓</a>')
      + '</div>'
      + '</div>';

    host.hidden = false;
    host.querySelectorAll('[data-lens-jump]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        jumpToModule(btn.getAttribute('data-lens-jump'));
      });
    });
  }

  // ===== 6. FE-B2 外盘折人民币分解 & 成本风险观察面板 #fxCostPanel（挂在 #m2 顶部，无 data-mid，不转正 M112） =====
  function mountFxCostPanel() {
    var secM2 = document.getElementById('m2');
    if (!secM2 || document.getElementById('fxCostPanel')) return;
    var api = A();
    if (!api) return;
    var fx = api.getFxCost();
    if (!fx) return;

    var panel = document.createElement('section');
    panel.id = 'fxCostPanel';
    panel.className = 'fx-cost-panel';
    panel.setAttribute('aria-label', '外盘折人民币分解与成本风险观察面板');

    var horizon = '20'; // '20' | '7d'

    function metricById(id) { return api.getMetric(id); }

    function paintFx() {
      var suf = horizon === '7d' ? '7d' : '20';
      var mStart = metricById('A08.start' + suf);
      var mEnd = metricById('A08.end' + suf);
      var mPrice = metricById('A08.price' + suf);
      var mFx = metricById('A08.fx' + suf);
      var mInter = metricById('A08.interaction' + suf);
      var mRet = metricById('A08.return' + suf);
      var mDiff = metricById('A08.difference' + suf);

      var a07Pids = [
        { pid: 'P26', name: '伦铜美元收盘' },
        { pid: 'P21', name: '人民币中间价(未核)' },
        { pid: 'P27', name: '沪铜主力收盘' },
        { pid: 'P36', name: '布伦特原油收盘' }
      ];
      var a08Refs = ['A08.start' + suf, 'A08.end' + suf, 'A08.return' + suf, 'A08.price' + suf, 'A08.fx' + suf, 'A08.interaction' + suf, 'A08.difference' + suf]
        .filter(function (id) { var m = metricById(id); return m && m.value !== null; }).join(',');

      var zone1Body = '';
      if ([mRet,mStart,mEnd,mPrice,mFx,mInter].every(function (m) { return m && Number.isFinite(m.value); })) {
        var cp = mRet.compare_period;
        var parts = [
          { label: '美元铜价贡献 r', val: mPrice ? mPrice.value : 0, unit: (mPrice && mPrice.unit) || 'pp', cls: 'is-price' },
          { label: '汇率中间价贡献 f', val: mFx ? mFx.value : 0, unit: (mFx && mFx.unit) || 'pp', cls: 'is-fx' },
          { label: '交叉项 r×f', val: mInter ? mInter.value : 0, unit: (mInter && mInter.unit) || 'pp', cls: 'is-inter' }
        ];
        var maxAbs = Math.max.apply(null, parts.map(function (p) { return Math.abs(p.val || 0); }).concat([Math.abs(mRet.value), 0.5]));
        var barsHtml = parts.map(function (p) {
          var v = typeof p.val === 'number' ? p.val : 0;
          var w = Math.min(50, Math.abs(v) / maxAbs * 48);
          var leftPos = v >= 0 ? 50 : (50 - w);
          return '<div class="fx-decomp-row">'
            + '<span class="fx-decomp-lbl">' + esc(p.label) + '</span>'
            + '<div class="fx-decomp-track"><span class="fx-zero-line"></span>'
            + '<span class="fx-decomp-fill ' + p.cls + (v >= 0 ? ' is-pos' : ' is-neg') + '" style="left:' + leftPos.toFixed(2) + '%;width:' + Math.max(0.8, w).toFixed(2) + '%"></span></div>'
            + '<b class="fx-decomp-val">' + (v > 0 ? '+' : '') + v.toFixed(2) + ' ' + esc(p.unit) + '</b>'
            + '</div>';
        }).join('');

        var commonChips = a07Pids.map(function (it) {
          var cm = metricById('A07.' + it.pid + '.return' + suf);
          if (!cm || typeof cm.value !== 'number') return '';
          return '<span class="fx-common-chip">' + esc(it.name) + ' <b>' + (cm.value > 0 ? '+' : '') + cm.value.toFixed(2) + '%</b></span>';
        }).filter(Boolean).join('');

        zone1Body = '<div class="fx-convert-hero">'
          + '<div class="fx-convert-nums"><span class="fx-eq-tag">L = P26 × P21</span>'
          + '<b>' + fmtNum(mStart.value, 2) + ' → ' + fmtNum(mEnd.value, 2) + ' <small>元/吨</small></b>'
          + pctPill(mRet.value, 2)
          + (mDiff && typeof mDiff.value === 'number' ? '<span class="fx-diff-note">汇率及交叉贡献合计 ' + (mDiff.value > 0 ? '+' : '') + mDiff.value.toFixed(2) + ' pp</span>' : '')
          + '</div>'
          + '<span class="fx-window-meta">共同有效日：' + (cp ? esc(cp.start + ' → ' + cp.end) : '—') + '（n=' + mRet.sample_n + '）</span>'
          + '</div>'
          + '<div class="fx-decomp-bars">' + barsHtml + '</div>'
          + (commonChips ? '<div class="fx-common-row"><span class="fx-common-lead">共同日期窗口内各品种变化：</span>' + commonChips + '</div>' : '');
      } else {
        var gapReason = (mRet && Array.isArray(mRet.data_gaps) && mRet.data_gaps.length) ? mRet.data_gaps.join('；') : '该窗口缺少精确共同有效报价日，不作跨日插补。';
        zone1Body = '<p class="fx-gap-msg">当前比较窗未满足同日交集条件：' + esc(gapReason) + '</p>';
      }

      // 分区 2：A09 20d/60d 简单收益波动比（独立截止日，不年化、不跨窗排名）
      var volDefs = [
        { pid: 'P26', name: 'LME 伦铜收盘' },
        { pid: 'P27', name: '沪铜主力收盘' },
        { pid: 'P36', name: '布伦特原油收盘' }
      ];
      var volCards = volDefs.map(function (vd) {
        var mr = metricById('A09.' + vd.pid + '.ratio');
        var m20 = metricById('A09.' + vd.pid + '.sd20');
        var m60 = metricById('A09.' + vd.pid + '.sd60');
        var vRefs = ['A09.' + vd.pid + '.ratio', 'A09.' + vd.pid + '.sd20', 'A09.' + vd.pid + '.sd60']
          .filter(function (id) { var x = metricById(id); return x && x.value !== null; }).join(',');
        if (!mr || typeof mr.value !== 'number') {
          var vGap = (mr && mr.data_gaps && mr.data_gaps[0]) || '合格收盘样本不足 61 点';
          return '<div class="fx-vol-card is-gap"><span class="fx-vol-name">' + esc(vd.name) + '（' + vd.pid + '）</span>'
            + '<p class="fx-gap-msg">' + esc(vGap) + '</p></div>';
        }
        return '<div class="fx-vol-card">'
          + '<div class="fx-vol-top"><span class="fx-vol-name">' + esc(vd.name) + ' <small>' + vd.pid + '</small></span>'
          + (vRefs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(vRefs) + '" data-analytics-title="' + esc(vd.name + ' · 20/60收盘收益波动比证据') + '">取证 ↗</button>' : '')
          + '</div>'
          + '<div class="fx-vol-val"><b>' + mr.value.toFixed(2) + '<small> 倍</small></b>'
          + '<span class="fx-vol-sub">sd20 ' + (m20 && m20.value !== null ? m20.value.toFixed(2) + '%' : '—') + ' / sd60 ' + (m60 && m60.value !== null ? m60.value.toFixed(2) + '%' : '—') + '</span></div>'
          + '<div class="fx-vol-foot">独立合格收盘截至 <b>' + esc(mr.as_of || '—') + '</b> · n=' + mr.sample_n + '</div>'
          + '</div>';
      }).join('');

      // 分区 3：A24 四表期现同日对齐覆盖诊断条（强制标“仅历史覆盖诊断 · 留值禁算当前基差”）
      var covDefs = [
        { pid: 'P31', name: 'PVC（SG-5）期现（P31）' },
        { pid: 'P32', name: 'PP（拉丝级）期现（P32）' },
        { pid: 'P39', name: '锡锭期现（P39）' },
        { pid: 'P40', name: '铝（A00）期现（P40）' }
      ];
      var covRows = covDefs.map(function (cd) {
        var mCov = metricById('A24.' + cd.pid + '.coverage');
        var mBoth = metricById('A24.' + cd.pid + '.both');
        var mDays = metricById('A24.' + cd.pid + '.days');
        var mSpot = metricById('A24.' + cd.pid + '.spot');
        var mFut = metricById('A24.' + cd.pid + '.futures');
        var mEmp = metricById('A24.' + cd.pid + '.empty');
        var cRefs = ['A24.' + cd.pid + '.coverage', 'A24.' + cd.pid + '.both', 'A24.' + cd.pid + '.days', 'A24.' + cd.pid + '.spot', 'A24.' + cd.pid + '.futures']
          .filter(function (id) { return !!metricById(id); }).join(',');
        var covPct = mCov && typeof mCov.value === 'number' ? mCov.value : null;
        var dateNotes = (mCov && Array.isArray(mCov.limitations))
          ? mCov.limitations.filter(function (t) { return /末日：/.test(t); }).join(' · ')
          : '';
        return '<div class="fx-cov-item">'
          + '<div class="fx-cov-head"><b>' + esc(cd.name) + '</b>'
          + '<span class="fx-cov-ratio">同日双有效 <b>' + (mBoth && mBoth.value !== null ? mBoth.value : '—') + '</b> / ' + (mDays && mDays.value !== null ? mDays.value : '—') + ' 日（' + (covPct !== null ? covPct.toFixed(1) + '%' : '—') + '）</span>'
          + (cRefs ? '<button type="button" class="pm-ev-btn" data-analytics-ref="' + esc(cRefs) + '" data-analytics-title="' + esc(cd.name + ' · 历史期现覆盖诊断证据') + '">诊断证据 ↗</button>' : '')
          + '</div>'
          + '<div class="fx-cov-bar"><span style="width:' + (covPct !== null ? Math.max(0, Math.min(100, covPct)).toFixed(1) : '0') + '%"></span></div>'
          + '<div class="fx-cov-meta">现货有效 ' + (mSpot && mSpot.value !== null ? mSpot.value : '—') + ' 日 · 期货有效 ' + (mFut && mFut.value !== null ? mFut.value : '—') + ' 日'
          + (mEmp && mEmp.value ? ' · 双空 ' + mEmp.value + ' 日' : '')
          + (dateNotes ? ' · ' + esc(dateNotes) : '') + '</div>'
          + '</div>';
      }).join('');

      panel.innerHTML =
        '<div class="fx-panel-head">'
        + '<div><div class="pm-kicker-row"><span class="pm-kicker">COMMODITY &amp; FX ANALYTICS · 外盘折算与波动/覆盖观察</span>'
        + '<span class="fx-nc-badge">P21 未核验 · 外盘折算参考</span></div>'
        + '<h3>外盘伦铜折人民币变化分解、收盘波动比与期现覆盖体检</h3>'
        + '<p>严格基于公开有效收盘与中间价同日交集计算；未计税费、运费、加工费、套保与合同条款，不代表和宏内部成本或操作指令。</p></div>'
        + (a08Refs ? '<button type="button" class="studio-pill-btn" data-analytics-ref="' + esc(a08Refs) + '" data-analytics-title="外盘伦铜折人民币分解（A08）完整证据">核对折算证据 ↗</button>' : '')
        + '</div>'
        + '<div class="fx-zones-grid">'
        + '<div class="fx-zone fx-zone-decomp">'
        + '<div class="fx-zone-head"><strong>① 伦铜折人民币恒等分解（r + f + r×f）</strong>'
        + '<div class="fx-horizon-switch" role="group" aria-label="折算比较窗口">'
        + '<button type="button" class="pm-basis-btn' + (horizon === '20' ? ' is-active' : '') + '" data-fx-h="20">近20共同间隔</button>'
        + '<button type="button" class="pm-basis-btn' + (horizon === '7d' ? ' is-active' : '') + '" data-fx-h="7d">7日历日对照</button>'
        + '</div></div>'
        + zone1Body
        + '</div>'
        + '<div class="fx-zone fx-zone-vol">'
        + '<div class="fx-zone-head"><strong>② 短期/中期收益波动比（sd20 / sd60 · 未年化）</strong>'
        + '<span class="fx-zone-sub">各自按最后合格收盘截止，不跨品种排强弱</span></div>'
        + '<div class="fx-vol-grid">' + volCards + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="fx-zone fx-zone-diag">'
        + '<div class="fx-zone-head"><strong>③ 国内四张期现表历史同日覆盖体检（A24）</strong>'
        + '<span class="fx-diag-badge">仅历史覆盖诊断 · 留值禁算当前基差</span></div>'
        + '<div class="fx-cov-grid">' + covRows + '</div>'
        + '</div>';

      panel.querySelectorAll('[data-fx-h]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          horizon = btn.getAttribute('data-fx-h');
          paintFx();
        });
      });
    }

    paintFx();
    var secHead = secM2.querySelector('.sec-head');
    if (secHead && secHead.nextSibling) secM2.insertBefore(panel, secHead.nextSibling);
    else secM2.appendChild(panel);
  }

  // ===== 7. 渲染「高管 1 屏简报」画布（FIX-FE：product.html 跨页成本格零死点击） =====
  var briefingEl = null;

  function renderBriefing() {
    if (!briefingEl) return;
    var dark = isDark();
    var costItems = computeCostLens();
    var movers = computeTopMovers(6);
    var events = collectRecentEvents(6);
    var hasPeers = !!dash.querySelector('.co-tabs');
    var pageId = currentPageId();

    var html = '';

    // Panel A: 核心成本与汇率观察（战略/产品页）
    var blockedCostNotes = collectBlockedCostNotes();
    var blockedCostHtml = blockedCostNotes.length
      ? '<div class="br-cost-blocked-note" role="note"><b>已阻断 · 暂不输出当前涨跌：</b>'
        + blockedCostNotes.map(function (n) {
            return '<span>' + esc(n.name) + '（' + esc(n.pid) + '）：' + esc(n.reason) + '</span>';
          }).join('；')
        + '（历史原卡仍可在战略主看板全景底稿查阅）</div>'
      : '';
    if (!costItems.length && (pageId === 'strategy' || pageId === 'product' || !pageId)) {
      html += '<div class="br-block br-cost"><h3>原材料与汇率</h3><p>缺少可核验的在期报价，暂不展示成本变化。</p>' + blockedCostHtml + '</div>';
    }
    if (costItems.length && (pageId === 'strategy' || pageId === 'product' || !pageId)) {
      html += '<div class="br-block br-cost">'
        + '<div class="br-block-head"><div><span class="br-kicker">COST &amp; FX OBSERVATION</span><h3>公开原材料与汇率在期观察</h3></div>'
        + '<div class="br-head-actions"><span class="br-hint">仅列通过时效门禁的在期观测（留值项已隔离），不代表内部采购成本</span>'
        + '<button type="button" class="studio-pill-btn" data-open-compare-preset="cost">同屏叠加走势 ↗</button></div></div>'
        + '<div class="br-cost-grid" data-cost-count="' + costItems.length + '">'
        + costItems.map(function (c) {
            var lineCol = trendColor(c.pct, dark, 2);
            var localCard = findLocalCardForPid(c.pid);
            var analyticsRef = !localCard ? analyticsRefForPid(c.pid) : '';
            var inner = '<div class="br-cost-top"><span class="br-cost-name">' + esc(c.name) + '</span>'
              + '<span class="br-tone flat">' + esc(c.hint) + '</span></div>'
              + '<div class="br-cost-val"><b>' + esc(c.val) + '</b><small>' + esc(c.unit) + '</small></div>'
              + '<div class="br-cost-mid">'
              + (c.pct != null ? pctPill(c.pct, 2) : '')
              + '<span class="br-date">' + esc(c.date) + '</span></div>'
              + '<div class="br-cost-spark">' + miniSparkSvg(c.spark, lineCol, 140, 30) + '</div>';

            if (localCard) {
              return '<button type="button" class="br-cost-cell" data-br-detail-pid="' + esc(c.pid) + '">' + inner + '</button>';
            }
            if (analyticsRef) {
              return '<button type="button" class="br-cost-cell" data-analytics-ref="' + esc(analyticsRef) + '" data-analytics-title="' + esc(c.name + '（' + c.pid + '）· 只读分析与取证摘要') + '">'
                + inner + '<span class="br-cross-hint">查看只读证据摘要 ↗</span></button>';
            }
            return '<a class="br-cost-cell is-cross-dept-link" data-dashboard-page="strategy" href="index.html">'
              + inner + '<span class="br-cross-hint">前往战略看板核对原卡 →</span></a>';
          }).join('')
        + '</div>' + blockedCostHtml + '</div>';
    }

    // Panel B & C: 本期异动雷达 + 重点钉选 双栏
    html += '<div class="br-split">';

    html += '<div class="br-block br-movers">'
      + '<div class="br-block-head"><div><span class="br-kicker">ELIGIBLE TOP MOVERS</span><h3>相邻有效观测变化显著指标（前 6 项）</h3></div>'
      + '<span class="br-hint">仅含在期、未留值且核验通过的同窗序列</span></div>';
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
      html += '<p class="br-empty">当前页面无同时满足“在期、未留值、双源核验通过”的可比价格/数量异动序列（留值、未知与定性模块已按门禁隔离，可切回全景底稿查阅历史归档）。</p>';
    }
    html += '</div>';

    html += '<div class="br-side-col">';

    var pagePinned = pins.map(function (mid) {
      var card = dash.querySelector('.card[data-mid="' + mid + '"]');
      if (!card) return null;
      var t = card.querySelector('.card-top .t');
      var v = card.querySelector('.val');
      var dk = card.getAttribute('data-k') || '';
      var primaryPid = dk ? ('P' + dk.split(/\s+/)[0]) : '';
      var deps = (card.getAttribute('data-source-pids') || primaryPid).split(/\s+/).filter(Boolean);
      var degraded = !deps.length || !deps.every(function (p) { return checkEligible(p); });
      return { mid: mid, title: t ? t.textContent.trim() : mid, val: v && !degraded ? v.textContent.trim() : '', degraded: degraded };
    }).filter(Boolean);

    html += '<div class="br-block br-pins">'
      + '<div class="br-block-head"><div><span class="br-kicker">PINNED FOCUS</span><h3>本周重点钉选（' + pagePinned.length + '）</h3></div>'
      + '<button type="button" class="studio-pill-btn" data-open-present="1">以此开讲 ↗</button></div>';
    if (pagePinned.length) {
      html += '<div class="br-pin-list">'
        + pagePinned.map(function (item) {
            return '<div class="br-pin-item"><button type="button" class="br-pin-go" data-br-jump="' + esc(item.mid) + '">'
              + '<b>' + esc(item.title) + (item.degraded ? ' <small class="br-pin-warn">留值/降级归档</small>' : '') + '</b>'
              + (item.val ? '<span>' + esc(item.val) + '</span>' : '') + '</button>'
              + '<button type="button" class="br-pin-rm" data-unpin-mid="' + esc(item.mid) + '" aria-label="取消钉选">×</button></div>';
          }).join('')
        + '</div>';
    } else {
      html += '<p class="br-empty">在全景底稿中点击任意卡片右上角 <b>☆</b> 即可将重点模块钉选至此。</p>';
    }
    html += '</div>';

    html += '<div class="br-block br-events">'
      + '<div class="br-block-head"><div><span class="br-kicker">RECENT WIRE</span><h3>近期公开动态与拆解线索</h3></div></div>';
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

    html += '</div></div>';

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
        var card = findLocalCardForPid(pid);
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

  // ===== 8. 视图模式切换（默认全景底稿 full） =====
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

  // ===== 9. 初始化 Studio 顶栏、一分钟导读带、外盘折算面板与五强矩阵 =====
  function initBriefingLayer() {
    if (dash.dataset.studioBriefingReady) return;
    dash.dataset.studioBriefingReady = 'true';
    dash.setAttribute('data-studio-mode', 'full');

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

    // FE-A6：角色专属一分钟导读带（#workspaceOverview 正下方默认可见）
    renderDeptLens();

    // 高管简报容器（默认 hidden）
    var toolbar = dash.querySelector('.toolbar');
    briefingEl = document.createElement('section');
    briefingEl.className = 'studio-briefing';
    briefingEl.setAttribute('aria-label', '高管简报');
    briefingEl.hidden = true;
    if (toolbar && toolbar.parentNode) {
      toolbar.parentNode.insertBefore(briefingEl, toolbar.nextSibling);
    }

    // FE-B2：战略主看板大宗商品板块顶部挂载外盘折人民币分解与风险观察面板
    mountFxCostPanel();

    // FE-B3：竞对板块 .co-tabs 正上方挂载五强系统对比面板
    var coTabs = dash.querySelector('.co-tabs');
    if (coTabs && coTabs.parentNode) {
      var matrixHost = document.createElement('div');
      matrixHost.className = 'peer-matrix-card';
      coTabs.parentNode.insertBefore(matrixHost, coTabs);
      renderPeerMatrix(matrixHost, false);
    }

    dash.addEventListener('dns:theme-change', function () {
      if (!briefingEl.hidden) renderBriefing();
    });
    dash.addEventListener('dns:print-mode-change', function () {
      if (!briefingEl.hidden) renderBriefing();
    });
    dash.addEventListener('dns:pins-change', function () {
      if (!briefingEl.hidden) renderBriefing();
    });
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
