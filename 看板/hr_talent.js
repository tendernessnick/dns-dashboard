/* Wave 9-F · 同行人才深度分析前端模块（hr_talent.js）
 * 仅在 hr.html 运行；零全局污染、零外部请求、零假数据、严谨 XSS 转义。
 * 数据源：DDATA._hrTalent 或回退解析 #hr-talent-data JSON 脚本块
 */
(function () {
  'use strict';
  if (!window.PAGE_INFO || window.PAGE_INFO.id !== 'hr') return;

  var PAGE_SIZE = 20;

  var MACRO_GROUPS = [
    { id: 'tech_prod', label: '技术与产品', cls: 'seg-g1', colorVar: 'var(--hrt-g1)', fnNames: ['研发技术', '产品管理'] },
    { id: 'mfg_scm', label: '制造与供应链', cls: 'seg-g2', colorVar: 'var(--hrt-g2)', fnNames: ['生产制造与质量', '供应链与采购物流'] },
    { id: 'growth_biz', label: '增长与商业化', cls: 'seg-g3', colorVar: 'var(--hrt-g3)', fnNames: ['电商运营与客服', '市场品牌与内容', '销售与大客户'] },
    { id: 'design', label: '设计体验', cls: 'seg-g4', colorVar: 'var(--hrt-g4)', fnNames: ['工业与视觉交互设计'] },
    { id: 'support', label: '职能与待定', cls: 'seg-g5', colorVar: 'var(--hrt-g5)', fnNames: ['职能支持', '综合/专项/待定'] }
  ];

  var EXP_ORDER = ['经验不限', '在校/应届', '1年以内', '1-3年', '3-5年', '5-10年', '10年以上', '页面未显示'];
  var EDU_ORDER = ['学历不限', '高中', '中专/中技', '大专', '本科', '硕士', '博士', '页面未显示'];
  var EXP_SHORT = {
    '经验不限': '不限',
    '在校/应届': '应届',
    '1年以内': '<1年',
    '1-3年': '1-3年',
    '3-5年': '3-5年',
    '5-10年': '5-10年',
    '10年以上': '10年+',
    '页面未显示': '未显示'
  };
  var EDU_SHORT = {
    '学历不限': '不限',
    '高中': '高中',
    '中专/中技': '中专',
    '大专': '大专',
    '本科': '本科',
    '硕士': '硕士',
    '博士': '博士',
    '页面未显示': '未显示'
  };
  var EV_SHORT = {
    0: '未指明',
    1: '年报产品',
    2: '年报规划',
    3: '标题方向',
    4: '跨线平台',
    5: '多方向'
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtInt(n) {
    if (n == null || !isFinite(n)) return '—';
    return Math.round(n).toLocaleString('en-US');
  }

  function fmtNum(n, digits) {
    if (n == null || !isFinite(n)) return '—';
    var d = digits == null ? 2 : digits;
    var s = Number(n).toFixed(d);
    return s.replace(/\.?0+$/, '');
  }

  function fmtPct(num, den, digits) {
    if (!den || den <= 0 || num == null || !isFinite(num)) return '0%';
    var d = digits == null ? 1 : digits;
    return fmtNum((num * 100) / den, d) + '%';
  }

  function quantile(sorted, p) {
    if (!sorted.length) return null;
    if (sorted.length === 1) return sorted[0];
    var pos = (sorted.length - 1) * p;
    var lo = Math.floor(pos);
    var hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function round2(v) {
    return v == null || !isFinite(v) ? null : Math.round(v * 100) / 100;
  }

  function meanOf(arr) {
    if (!arr.length) return null;
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function heatLevel(val, maxVal) {
    if (!val || val <= 0 || !maxVal || maxVal <= 0) return 0;
    var ratio = Math.log1p(val) / Math.log1p(maxVal);
    if (ratio <= 0.24) return 1;
    if (ratio <= 0.44) return 2;
    if (ratio <= 0.64) return 3;
    if (ratio <= 0.84) return 4;
    return 5;
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function loadPayload() {
    var data = null;
    try {
      if (window.DDATA && window.DDATA._hrTalent && typeof window.DDATA._hrTalent === 'object') {
        data = window.DDATA._hrTalent;
      }
    } catch (e) {}
    if (!data) {
      var el = document.getElementById('hr-talent-data');
      if (el && el.textContent) {
        try {
          data = JSON.parse(el.textContent);
        } catch (e) {
          return null;
        }
      }
    }
    if (!data || typeof data !== 'object') return null;
    if (!Array.isArray(data.recordFields) || !data.dicts || !Array.isArray(data.records) ||
        !Array.isArray(data.companies) || !Array.isArray(data.archetypes)) {
      return null;
    }
    return data;
  }

  function renderNotice(mount, title, desc) {
    mount.innerHTML =
      '<div class="hrt-root"><div class="hrt-fallback" role="status">' +
      '<strong>' + esc(title) + '</strong>' +
      '<span>' + esc(desc) + '</span>' +
      '</div></div>';
  }

  function init() {
    var mount = document.getElementById('hr-talent');
    if (!mount) return;
    if (mount.getAttribute('data-hrt-ready') === 'true') return;

    var hr = loadPayload();
    if (!hr) {
      renderNotice(mount, '同行人才深度分析暂未加载', '当前页面未包含有效的离线深度分析数据包，原有五家招聘概览卡片不受影响。');
      return;
    }

    var dicts = hr.dicts;
    var rf = hr.recordFields;
    var ri = Object.create(null);
    for (var f = 0; f < rf.length; f++) ri[rf[f]] = f;
    var requiredCols = ['id', 'company', 'title', 'board', 'source', 'function', 'scope', 'tech', 'line', 'evidence',
      'city', 'district', 'area', 'exp', 'edu', 'role', 'lo', 'hi', 'months', 'campus', 'hlo', 'hhi', 'dup'];
    for (var rc = 0; rc < requiredCols.length; rc++) {
      if (ri[requiredCols[rc]] == null) {
        renderNotice(mount, '同行人才深度分析字段不匹配', '数据包缺少必要字段，已安全跳过渲染。');
        return;
      }
    }

    mount.setAttribute('data-hrt-ready', 'true');

    var records = hr.records;
    var companies = hr.companies;
    var archetypes = hr.archetypes;
    var linesMeta = Array.isArray(hr.lines) ? hr.lines : [];
    var titleTerms = Array.isArray(hr.titleTerms) ? hr.titleTerms : [];
    var profiles = Array.isArray(hr.profiles) ? hr.profiles : [];
    var totals = hr.totals || {};

    // 索引映射与预处理
    var fnDict = dicts.function || [];
    var techDict = dicts.tech || [];
    var lineDict = dicts.line || [];
    var evDict = dicts.evidence || [];
    var coDict = dicts.company || [];
    var cityDict = dicts.city || [];
    var areaDict = dicts.area || [];
    var distDict = dicts.district || [];
    var expDict = dicts.exp || [];
    var eduDict = dicts.edu || [];
    var titleDict = dicts.title || [];
    var kwDict = dicts.keywords || [];
    var scopeDict = dicts.scope || [];
    var boardDict = dicts.board || [];
    var srcDict = dicts.source || [];
    var roleDict = dicts.role || [];

    var macroByFnIdx = Object.create(null);
    MACRO_GROUPS.forEach(function (mg, mi) {
      mg.fnIndices = [];
      mg.fnNames.forEach(function (name) {
        var idx = fnDict.indexOf(name);
        if (idx >= 0) {
          mg.fnIndices.push(idx);
          macroByFnIdx[idx] = mi;
        }
      });
    });

    // line 证据索引（优先按公司+方向，其次按方向全局）
    var lineEvByCoLine = Object.create(null);
    var lineEvByLine = Object.create(null);
    linesMeta.forEach(function (entry) {
      if (!Array.isArray(entry) || entry.length < 4) return;
      var ci = entry[0], li = entry[1], ei = entry[2], pages = Array.isArray(entry[3]) ? entry[3] : [];
      lineEvByCoLine[ci + ':' + li] = { ev: ei, pages: pages };
      if (!lineEvByLine[li]) lineEvByLine[li] = { ev: ei, pages: [] };
      pages.forEach(function (pg) {
        if (lineEvByLine[li].pages.indexOf(pg) < 0) lineEvByLine[li].pages.push(pg);
      });
    });

    // 从真实记录补全无年报页的通用/多方向/未指明证据
    var lineDefaultEv = Object.create(null);
    lineDefaultEv[0] = 0;
    lineDefaultEv[1] = 4;
    lineDefaultEv[2] = 5;

    // 预建按 id 查记录表（供岗位卡样例展开）
    var recById = Object.create(null);
    // 预建搜索文本缓存（纯本地一次构建，<3ms）
    var recSearch = new Array(records.length);
    for (var i = 0; i < records.length; i++) {
      var row = records[i];
      recById[row[ri.id]] = row;
      var ti = row[ri.title];
      var kws = '';
      if (titleTerms[ti]) {
        kws = titleTerms[ti].map(function (ki) { return kwDict[ki] || ''; }).join(' ');
      }
      recSearch[i] = (
        (coDict[row[ri.company]] || '') + ' ' +
        (titleDict[ti] || '') + ' ' +
        (fnDict[row[ri.function]] || '') + ' ' +
        (techDict[row[ri.tech]] || '') + ' ' +
        (lineDict[row[ri.line]] || '') + ' ' +
        (cityDict[row[ri.city]] || '') + ' ' +
        (distDict[row[ri.district]] || '') + ' ' +
        (areaDict[row[ri.area]] || '') + ' ' +
        (boardDict[row[ri.board]] || '') + ' ' +
        kws
      ).toLowerCase();
    }

    // 统计计算（严格从原始记录重算，绝不平均分组均值）
    function computeStats(rows) {
      var n = rows.length;
      var los = [], his = [], mids = [];
      var annLo = [], annHi = [], annMid = [];
      var hourly = 0, campus = 0, unmarked = 0, extraDup = 0;
      var seenDup = Object.create(null);
      for (var k = 0; k < rows.length; k++) {
        var r = rows[k];
        if (r[ri.campus] === 1) campus++;
        var hlo = r[ri.hlo];
        var lo = r[ri.lo];
        var hi = r[ri.hi];
        var mo = r[ri.months];
        if (hlo != null) {
          hourly++;
        } else if (lo != null && hi != null) {
          var mid = (lo + hi) / 2;
          los.push(lo);
          his.push(hi);
          mids.push(mid);
          if (mo != null && mo > 0) {
            annLo.push((lo * mo) / 10);
            annHi.push((hi * mo) / 10);
            annMid.push((mid * mo) / 10);
          } else {
            unmarked++;
          }
        }
        if (r[ri.dup] > 1) {
          var key = r[ri.company] + '|' + r[ri.title] + '|' + r[ri.exp] + '|' + r[ri.edu] + '|' + r[ri.city] + '|' + r[ri.district] + '|' + (lo == null ? '' : lo) + '|' + (hi == null ? '' : hi) + '|' + (mo == null ? '' : mo) + '|' + (hlo == null ? '' : hlo);
          if (seenDup[key]) extraDup++;
          else seenDup[key] = true;
        }
      }
      los.sort(function (a, b) { return a - b; });
      his.sort(function (a, b) { return a - b; });
      mids.sort(function (a, b) { return a - b; });
      annLo.sort(function (a, b) { return a - b; });
      annHi.sort(function (a, b) { return a - b; });
      annMid.sort(function (a, b) { return a - b; });
      return {
        n: n,
        monthly: mids.length,
        hourly: hourly,
        campus: campus,
        annualN: annMid.length,
        unmarked: unmarked,
        extraDup: extraDup,
        loMean: round2(meanOf(los)),
        hiMean: round2(meanOf(his)),
        midP25: round2(quantile(mids, 0.25)),
        midP50: round2(quantile(mids, 0.5)),
        midP75: round2(quantile(mids, 0.75)),
        midMean: round2(meanOf(mids)),
        annLoP50: round2(quantile(annLo, 0.5)),
        annHiP50: round2(quantile(annHi, 0.5)),
        annMidP50: round2(quantile(annMid, 0.5))
      };
    }

    function modeMonths(monthsArr) {
      if (!Array.isArray(monthsArr) || !monthsArr.length) return null;
      var best = monthsArr[0];
      for (var k = 1; k < monthsArr.length; k++) {
        if (monthsArr[k][1] > best[1]) best = monthsArr[k];
      }
      return best;
    }

    function sampleBadgeHTML(n) {
      if (n < 10) return '<span class="hrt-badge hrt-badge-tiny">n&lt;10 仅看个例</span>';
      if (n < 30) return '<span class="hrt-badge hrt-badge-small">n&lt;30 小样本</span>';
      return '';
    }

    function lineEvidence(companyIdx, lineIdx) {
      if (lineIdx === 0 || lineIdx === 1 || lineIdx === 2) {
        return { ev: lineDefaultEv[lineIdx], pages: [] };
      }
      if (companyIdx !== 'all' && companyIdx != null && lineEvByCoLine[companyIdx + ':' + lineIdx]) {
        return lineEvByCoLine[companyIdx + ':' + lineIdx];
      }
      if (lineEvByLine[lineIdx]) {
        var copyPages = lineEvByLine[lineIdx].pages.slice().sort(function (a, b) { return a - b; });
        return { ev: lineEvByLine[lineIdx].ev, pages: copyPages };
      }
      return { ev: 3, pages: [] };
    }

    function evBadgeHTML(evIdx, pages) {
      var label = EV_SHORT[evIdx] || evDict[evIdx] || '未指明';
      var title = (evDict[evIdx] || label) + (pages && pages.length ? ' · 2025年报 PDF 第 ' + pages.join('、') + ' 页' : '');
      return '<span class="hrt-ev hrt-ev-' + evIdx + '" title="' + esc(title) + '">' + esc(label) + '</span>';
    }

    function formatSalaryShort(row) {
      if (row[ri.hlo] != null) {
        var hlo = row[ri.hlo], hhi = row[ri.hhi];
        return { main: fmtNum(hlo, 1) + (hhi != null && hhi !== hlo ? '–' + fmtNum(hhi, 1) : '') + '元/时', sub: '时薪单列', isHourly: true };
      }
      var lo = row[ri.lo], hi = row[ri.hi], mo = row[ri.months];
      if (lo == null || hi == null) return { main: '未标', sub: '', isHourly: false };
      return {
        main: fmtNum(lo, 1) + '–' + fmtNum(hi, 1) + 'K',
        sub: mo != null ? mo + '薪 · 月中 ' + fmtNum((lo + hi) / 2, 1) + 'K' : '未标薪数 · 月中 ' + fmtNum((lo + hi) / 2, 1) + 'K',
        isHourly: false
      };
    }

    // ==================== 全局交互状态 ====================
    var focus = null;
    var state = {
      fnMode: 'pct',          // 'pct' | 'n'
      fnActiveMacro: null,    // macro id or null
      fnActiveCompany: null,  // company index or null

      techView: 'matrix',     // 'matrix' | 'specialty' | 'line'
      techScope: 'main',      // 'main' (1,2) | 'official' (1) | 'cross' (3)
      techCompany: 'all',     // 'all' | 0..4
      techOnlyIdentified: false,

      chartCompany: 'all',    // 'all' | 0..4
      chartBoxMode: 'company',// 'company' | 'function'
      chartGeoMode: 'city',   // 'city' | 'area'
      chartHideSZ: false,

      personaCompany: 'all',  // 'all' | 0..4
      personaFn: 'all',       // 'all' | 'techCards' | 'nonTechCards' | fnIdx
      personaExpanded: Object.create(null),

      expOpenMobile: false,
      expFilters: {
        company: 'all',
        fn: 'all',
        tech: 'all',
        line: 'all',
        city: 'all',
        exp: 'all',
        edu: 'all',
        track: 'all', payKind: 'all', day: 'all',
        q: '',
        campus: false,
        hasMonths: false,
        lineClear: false,
        excludeUnknownLine: false,
        crossOnly: false,
        scopeMode: 'all',     // 'all' | 'main' | 'official' | 'cross'
        role: 'all',
        sort: 'id_asc'
      },
      expPage: 1
    };

    // 构建外层骨架
    var root = document.createElement('div');
    root.className = 'hrt-root';
    root.innerHTML =
      '<header class="hrt-head">' +
        '<div class="hrt-head-main">' +
          '<h2 class="hrt-title">同行岗位与薪酬</h2>' +
          '<p class="hrt-subtitle">五家同业共 ' + esc(fmtInt(totals.n || records.length)) + ' 条非实习挂牌。下方展示招聘需求，不能推断候选人数、年龄或实际收入。</p>' +
        '</div>' +
        '<div class="hrt-head-meta">' +
          '<strong>BOSS 直聘 · ' + esc(hr.cutoff_date || '—') + '</strong>' +
          '<span>采集日与职位发布日期分开记录</span>' +
        '</div>' +
      '</header>' +
      '<nav class="hrt-nav" aria-label="深度分析模块跳转">' +
        '<a class="hrt-nav-link" href="#hr-overview"><span class="hrt-idx">01</span>总览与发现</a>' +
        '<a class="hrt-nav-link" href="#hr-functions"><span class="hrt-idx">02</span>全职能结构</a>' +
        '<a class="hrt-nav-link" href="#hr-tech-matrix"><span class="hrt-idx">03</span>技术双轴</a>' +
        '<a class="hrt-nav-link" href="#hr-profile-charts"><span class="hrt-idx">04</span>条件分布图</a>' +
        '<a class="hrt-nav-link" href="#hr-personas"><span class="hrt-idx">05</span>' + fmtInt(archetypes.length) + ' 张岗位卡</a>' +
        '<a class="hrt-nav-link" href="#hr-explorer">返回岗位筛选 ↑</a>' +
      '</nav>' +
      '<section id="hr-overview" class="hrt-module" aria-label="人才总览与关键发现"></section>' +
      '<section id="hr-functions" class="hrt-module" aria-label="全职能部门结构对比"></section>' +
      '<section id="hr-tech-matrix" class="hrt-module" aria-label="技术岗双轴拆解"></section>' +
      '<section id="hr-profile-charts" class="hrt-module" aria-label="招聘条件画像分布图"></section>' +
      '<section id="hr-personas" class="hrt-module" aria-label="代表性岗位卡"></section>' +
      '<section id="hr-explorer" class="hrt-module" aria-label="可交互岗位探索器"></section>';

    mount.innerHTML = '';
    mount.appendChild(root);

    var elOverview = root.querySelector('#hr-overview');
    var elFunctions = root.querySelector('#hr-functions');
    var elTech = root.querySelector('#hr-tech-matrix');
    var elCharts = root.querySelector('#hr-profile-charts');
    var elPersonas = root.querySelector('#hr-personas');
    var elExplorer = root.querySelector('#hr-explorer');
    root.querySelector('.hrt-head').after(elExplorer);

    // 平滑跳⑥联动助手
    function resetExplorerFiltersSilent() {
      clearTimeout(qTimer);
      state.expFilters = {
        company: 'all', fn: 'all', tech: 'all', line: 'all', city: 'all', exp: 'all', edu: 'all',
        track: 'all', payKind: 'all', day: 'all',
        q: '', campus: false, hasMonths: false, lineClear: false, excludeUnknownLine: false,
        crossOnly: false, scopeMode: 'all', role: 'all', sort: 'id_asc'
      };
      state.expPage = 1;
    }

    function jumpToExplorer(patch) {
      resetExplorerFiltersSilent();
      if (focus) focus.selectView('list');
      Object.keys(patch).forEach(function (k) {
        if (k in state.expFilters) state.expFilters[k] = patch[k];
      });
      state.expPage = 1;
      renderExplorer();
      var behavior = prefersReducedMotion() ? 'auto' : 'smooth';
      if (typeof elExplorer.scrollIntoView === 'function') {
        elExplorer.scrollIntoView({ behavior: behavior, block: 'start' });
      }
      elExplorer.classList.remove('hrt-flash');
      void elExplorer.offsetWidth;
      elExplorer.classList.add('hrt-flash');
      var sumBar = elExplorer.querySelector('.hrt-summary-bar');
      if (sumBar) {
        sumBar.setAttribute('tabindex', '-1');
        try { sumBar.focus({ preventScroll: true }); } catch (e) {}
      }
    }

    // ==================== ① 人才总览与关键发现 ====================
    function renderOverview() {
      var globalMaxHi = 1;
      companies.forEach(function (c) {
        if (c.hi && c.hi[3] > globalMaxHi) globalMaxHi = c.hi[3];
        if (c.mid && c.mid[2] > globalMaxHi) globalMaxHi = c.mid[2];
      });
      globalMaxHi = Math.ceil(globalMaxHi / 10) * 10;

      var rowsHTML = companies.map(function (c) {
        var ci = c.company;
        var name = coDict[ci] || '—';
        var loAvg = c.lo && c.lo[3] != null ? c.lo[3] : null;
        var hiAvg = c.hi && c.hi[3] != null ? c.hi[3] : null;
        var midP50 = c.mid && c.mid[1] != null ? c.mid[1] : null;
        var midP25 = c.mid && c.mid[0] != null ? c.mid[0] : null;
        var midP75 = c.mid && c.mid[2] != null ? c.mid[2] : null;
        var modeM = modeMonths(c.months);
        var modeText = modeM ? (modeM[0] + '薪 (' + fmtInt(modeM[1]) + ')') : '均未标注';
        var annText = c.annualN > 0 && c.annualMidWan != null
          ? ('年薪中位 ' + fmtNum(c.annualMidWan, 2) + '万 (n=' + fmtInt(c.annualN) + ')')
          : '无可估年薪';

        var techBadges = '';
        if (c.officialTech != null) {
          techBadges += '<span class="hrt-badge hrt-badge-official">官方技术 ' + fmtInt(c.officialTech) + '</span>';
        } else if (c.inferredTech != null) {
          techBadges += '<span class="hrt-badge hrt-badge-inferred">推断技术 ' + fmtInt(c.inferredTech) + '</span>';
        }
        if (c.cross > 0) {
          techBadges += ' <span class="hrt-badge hrt-badge-cross">跨线 +' + fmtInt(c.cross) + '</span>';
        }

        var cityStr = (c.cityTop || []).slice(0, 2).map(function (pair) {
          return (cityDict[pair[0]] || '').replace(/市$/, '') + ' ' + fmtInt(pair[1]);
        }).join(' · ');

        var x1 = loAvg != null ? (loAvg / globalMaxHi) * 100 : 0;
        var x2 = hiAvg != null ? (hiAvg / globalMaxHi) * 100 : 0;
        var xm = midP50 != null ? (midP50 / globalMaxHi) * 100 : 0;
        var xp25 = midP25 != null ? (midP25 / globalMaxHi) * 100 : 0;
        var xp75 = midP75 != null ? (midP75 / globalMaxHi) * 100 : 0;

        var barHTML =
          '<div class="hrt-band" aria-hidden="true">' +
            '<span class="hrt-band-base"></span>' +
            '<span class="hrt-band-range" style="left:' + x1.toFixed(1) + '%;width:' + Math.max(1, x2 - x1).toFixed(1) + '%"></span>' +
            '<span class="hrt-band-iqr" style="left:' + xp25.toFixed(1) + '%;width:' + Math.max(1.5, xp75 - xp25).toFixed(1) + '%"></span>' +
            '<span class="hrt-band-med" style="left:' + xm.toFixed(1) + '%"></span>' +
          '</div>';

        return (
          '<div class="hrt-co-row' + (c.small ? ' is-small' : '') + '">' +
            '<div class="hrt-co-name">' +
              '<strong>' + esc(name) + '</strong>' +
              '<div>' + (c.small ? sampleBadgeHTML(c.n) : '<span class="hrt-badge">' + esc(srcDict[c.source] || '官方板块') + '</span>') + '</div>' +
            '</div>' +
            '<div class="hrt-co-n"><strong class="hrt-num">' + fmtInt(c.n) + '</strong><small>月薪 ' + fmtInt(c.monthly) + (c.hourly ? ' · 时薪 ' + c.hourly : '') + '</small></div>' +
            '<div class="hrt-co-sal">' +
              '<div class="hrt-co-sal-top"><strong class="hrt-num">' + (midP50 != null ? fmtNum(midP50, 1) + 'K' : '—') + '</strong><span>中点中位 · 均起顶 ' + (loAvg != null ? fmtNum(loAvg, 1) + '–' + fmtNum(hiAvg, 1) + 'K' : '—') + '</span></div>' +
              barHTML +
            '</div>' +
            '<div class="hrt-co-cell"><strong>' + esc(modeText) + '</strong><small>' + esc(annText) + '</small></div>' +
            '<div class="hrt-co-cell"><div>' + techBadges + '</div><small>' + (c.officialTech != null ? '原五卡保留官方值' : '原五卡官方列留空') + '</small></div>' +
            '<div class="hrt-co-cell"><strong>' + esc(cityStr || '—') + '</strong><small>应届 ' + fmtInt(c.campus) + ' 条 · 未标薪数 ' + fmtInt(c.unmarked) + '</small></div>' +
            '<div class="hrt-co-action"><button type="button" class="hrt-btn hrt-btn-link" data-jump-co="' + ci + '">明细 →</button></div>' +
          '</div>'
        );
      }).join('');

      // 动态计算 3 条核心发现
      var allStats = hr.all || {};
      var mainTechN = totals.mainTech || 0;
      var nonTechN = (totals.n || records.length) - mainTechN;
      var unknownLineN = totals.unknownLine || 0;
      var singleDirN;
      var exactSingleDir = 0, exactTechKnown = 0;
      for (var k = 0; k < records.length; k++) {
        var r = records[k];
        if (r[ri.scope] === 1 || r[ri.scope] === 2) {
          if (r[ri.tech] >= 2) exactTechKnown++;
          if (r[ri.line] >= 3) exactSingleDir++;
        }
      }
      singleDirN = exactSingleDir;
      var byCity = cityDict.map(function (city, ci) {
        return [city, records.filter(function (r) { return r[ri.city] === ci; }).length];
      }).filter(function (pair) { return pair[1]; }).sort(function (a, b) { return b[1] - a[1]; });
      var commonMonths = companies.map(function (c) {
        var mode = modeMonths(c.months);
        return mode && mode[0] ? esc(coDict[c.company]) + ' ' + mode[0] + ' 薪（' + fmtInt(mode[1]) + ' 条）' : '';
      }).filter(Boolean).join('、');

      var findingsHTML =
        '<div class="hrt-findings">' +
          '<article class="hrt-finding">' +
            '<span class="hrt-finding-tag">发现 01 · 结构与归属</span>' +
            '<strong>研发职能与业务方向分开判断</strong>' +
            '<p>研发技术主表 <b>' + fmtInt(mainTechN) + '</b> 条（' + fmtPct(mainTechN, totals.n) + '），其余 9 大职能 <b>' + fmtInt(nonTechN) + '</b> 条（' + fmtPct(nonTechN, totals.n) + '）。技术专业明确率 <b>' + fmtPct(exactTechKnown, mainTechN) + '</b>，但仅 <b>' + fmtInt(singleDirN) + '</b> 条（' + fmtPct(singleDirN, mainTechN) + '）写明单一业务方向，<b>' + fmtInt(unknownLineN) + '</b> 条未指明。</p>' +
          '</article>' +
          '<article class="hrt-finding">' +
            '<span class="hrt-finding-tag">发现 02 · 薪酬与倍率</span>' +
            '<strong>月薪区间与标注薪数</strong>' +
            '<p>全样本月薪中点中位数 <b>' + fmtNum(allStats.mid ? allStats.mid[1] : null, 1) + 'K</b>，有薪数估算年薪中位 <b>' + fmtNum(allStats.annualMidWan, 1) + '万</b>（n=' + fmtInt(totals.annual) + '）。' +
              (commonMonths ? '各家最常标注的是' + commonMonths + '。' : '') + '未标薪数 ' + fmtInt(totals.unmarked) + ' 条不补 12 薪。</p>' +
          '</article>' +
          '<article class="hrt-finding">' +
            '<span class="hrt-finding-tag">发现 03 · 地域与方向</span>' +
            '<strong>岗位工作地分布</strong>' +
            '<p>共覆盖 ' + fmtInt(byCity.length) + ' 个城市。挂牌较多的工作地为 ' + byCity.slice(0, 4).map(function (x) { return esc(x[0]) + ' ' + fmtInt(x[1]) + ' 条（' + fmtPct(x[1], totals.n) + '）'; }).join('、') + '。工作地不代表候选人的居住地。</p>' +
          '</article>' +
        '</div>';

      // 年报证据汇总表
      var pagesByCo = {};
      linesMeta.forEach(function (entry) {
        var ci = entry[0], li = entry[1], ei = entry[2], pgs = entry[3] || [];
        if (!pagesByCo[ci]) pagesByCo[ci] = [];
        pagesByCo[ci].push({ line: lineDict[li] || '', ev: ei, pages: pgs });
      });
      var reportRows = Object.keys(pagesByCo).sort(function (a, b) { return Number(a) - Number(b); }).map(function (ci) {
        var items = pagesByCo[ci];
        var pgSet = [];
        items.forEach(function (it) {
          it.pages.forEach(function (p) { if (pgSet.indexOf(p) < 0) pgSet.push(p); });
        });
        pgSet.sort(function (a, b) { return a - b; });
        var lineList = items.map(function (it) {
          return esc(it.line) + '（' + esc(EV_SHORT[it.ev] || '') + (it.pages.length ? ' p' + it.pages.join('/') : '') + '）';
        }).join('；');
        return '<tr><td><strong>' + esc(coDict[Number(ci)] || '') + '</strong></td><td class="hrt-mono">' + esc(pgSet.join('、') || '—') + '</td><td>' + lineList + '</td></tr>';
      }).join('');

      var disclaimersHTML = (hr.disclaimers || []).map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('');

      elOverview.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">01 · OVERVIEW & FINDINGS</span>' +
            '<h3>五家总览对比与核心发现</h3>' +
            '<p class="hrt-mod-desc">细线表示平均起薪–顶薪区间，绯红矩形框为月薪中点 P25–P75，竖标为中位数。安克/绿联采用平台官方板块，奥海/海能/佳禾采用标题归类。</p>' +
          '</div>' +
        '</div>' +
        '<div class="hrt-co-strip">' +
          '<div class="hrt-co-head"><div>公司与来源</div><div>挂牌量</div><div>月薪中点 / 均起顶薪 (K/月)</div><div>常见薪数 / 估算年薪</div><div>技术口径（与原五卡隔离）</div><div>核心城市与应届</div><div>操作</div></div>' +
          rowsHTML +
        '</div>' +
        findingsHTML +
        '<div class="hrt-caliber" role="note" aria-label="统计口径常驻提示">' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.n) + '</b> 非实习挂牌</span>' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.monthly) + '</b> 有效月薪</span>' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.hourly) + '</b> 时薪单列</span>' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.campus) + '</b> 应届标记</span>' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.annual) + '</b> 有薪数 / <b>' + fmtInt(totals.unmarked) + '</b> 未标</span>' +
          '<span class="hrt-caliber-item"><b>' + fmtInt(totals.groups) + '</b> 组字段相同的挂牌（+' + fmtInt(totals.extra) + ' 额外行）</span>' +
          '<span class="hrt-caliber-note">本批没有 JD 正文 · 挂牌数不代表招聘人数 · 排除实习及待核 ' + fmtInt(totals.raw - totals.n) + ' 条</span>' +
        '</div>' +
        '<details class="hrt-details">' +
          '<summary>方法说明、证据边界与 2025 年报页码锚点（共 ' + linesMeta.length + ' 条方向映射）</summary>' +
          '<div class="hrt-details-body">' +
            '<ul class="hrt-disclaimer-list">' + disclaimersHTML + '</ul>' +
            '<div class="hrt-scroll-x"><table class="hrt-mini-table">' +
              '<thead><tr><th>公司</th><th>年报 PDF 页序</th><th>映射方向与依据</th></tr></thead>' +
              '<tbody>' + reportRows + '</tbody>' +
            '</table></div>' +
          '</div>' +
        '</details>';

      elOverview.querySelectorAll('[data-jump-co]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          jumpToExplorer({ company: Number(btn.getAttribute('data-jump-co')) });
        });
      });
    }

    // ==================== ② 全职能部门结构对比 ====================
    function renderFunctions() {
      var isPct = state.fnMode === 'pct';

      // 构建五家 + 合计行数据
      var totalFnCounts = fnDict.map(function () { return 0; });
      companies.forEach(function (c) {
        (c.functions || []).forEach(function (cnt, idx) { totalFnCounts[idx] += cnt; });
      });

      var rows = [{ key: 'all', name: '五家合计', n: totals.n || records.length, small: false, source: 'mix', counts: totalFnCounts }];
      companies.forEach(function (c) {
        rows.push({
          key: c.company,
          name: coDict[c.company] || '',
          n: c.n,
          small: !!c.small,
          source: c.source,
          counts: c.functions || []
        });
      });

      var legendHTML = MACRO_GROUPS.map(function (mg) {
        var active = state.fnActiveMacro === mg.id;
        return '<button type="button" class="hrt-legend-btn" data-macro="' + mg.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
          '<span class="hrt-swatch" style="background:' + mg.colorVar + '"></span>' +
          esc(mg.label) +
        '</button>';
      }).join('');

      var stackHTML = rows.map(function (row) {
        var isActiveRow = state.fnActiveCompany === row.key;
        var segs = MACRO_GROUPS.map(function (mg) {
          var cnt = 0;
          mg.fnIndices.forEach(function (fi) { cnt += row.counts[fi] || 0; });
          var pct = row.n > 0 ? (cnt * 100) / row.n : 0;
          var dim = state.fnActiveMacro && state.fnActiveMacro !== mg.id;
          var showTxt = pct >= 9;
          var txt = isPct ? (Math.round(pct) + '%') : String(cnt);
          var tip = row.name + ' · ' + mg.label + '：' + fmtInt(cnt) + ' 条（' + fmtPct(cnt, row.n) + '）';
          return cnt > 0
            ? '<div class="hrt-stack-seg ' + mg.cls + (dim ? ' is-dim' : '') + '" style="flex:' + cnt + ' 0 0%" title="' + esc(tip) + '">' + (showTxt ? esc(txt) : '') + '</div>'
            : '';
        }).join('');

        var badge = row.source === 'mix'
          ? '<span class="hrt-badge">混合口径</span>'
          : (row.source === 0
            ? '<span class="hrt-badge hrt-badge-official">官方板块</span>'
            : '<span class="hrt-badge hrt-badge-inferred">标题归类</span>');
        var sBadge = row.small ? ' ' + sampleBadgeHTML(row.n) : '';

        return '<button type="button" class="hrt-stack-row" data-fn-row="' + row.key + '" aria-pressed="' + (isActiveRow ? 'true' : 'false') + '" aria-expanded="' + (isActiveRow ? 'true' : 'false') + '">' +
          '<div class="hrt-stack-label"><strong>' + esc(row.name) + '</strong><div>' + badge + sBadge + '</div></div>' +
          '<div class="hrt-stack-track" aria-hidden="true">' + segs + '</div>' +
          '<div class="hrt-stack-n">' + fmtInt(row.n) + '<small>点击展开</small></div>' +
        '</button>';
      }).join('');

      // 展开 10 细分职能（默认展示全部合计，或跟随点击的宏组/公司）
      var selectedCoKey = state.fnActiveCompany != null ? state.fnActiveCompany : 'all';
      var selectedRow = rows.find(function (r) { return r.key === selectedCoKey; }) || rows[0];
      var activeMacroObj = state.fnActiveMacro ? MACRO_GROUPS.find(function (m) { return m.id === state.fnActiveMacro; }) : null;

      var fnList = fnDict.map(function (name, fi) {
        return { fi: fi, name: name, cnt: selectedRow.counts[fi] || 0, macroIdx: macroByFnIdx[fi] };
      });
      if (activeMacroObj) {
        fnList = fnList.filter(function (item) { return activeMacroObj.fnIndices.indexOf(item.fi) >= 0; });
      }
      var maxFnVal = 1;
      fnList.forEach(function (it) { if (it.cnt > maxFnVal) maxFnVal = it.cnt; });

      var detailTitle = selectedRow.name + (activeMacroObj ? ' · ' + activeMacroObj.label + '（细分）' : ' · 全部 10 大职能域');
      var barsHTML = fnList.map(function (item) {
        var pr = profiles.find(function (p) {
          return p.kind === 'function' && p.key === item.fi &&
            (selectedRow.key === 'all' ? p.company === null : p.company === selectedRow.key);
        });
        var med = pr && pr.mid ? pr.mid[1] : null;
        var wPct = maxFnVal > 0 ? (item.cnt * 100) / maxFnVal : 0;
        var isUnresolved = item.name === '综合/专项/待定';
        var valText = isPct
          ? ('<b>' + fmtPct(item.cnt, selectedRow.n) + '</b> · ' + fmtInt(item.cnt) + ' 条')
          : ('<b>' + fmtInt(item.cnt) + '</b> 条 · ' + fmtPct(item.cnt, selectedRow.n));
        var mg = MACRO_GROUPS[item.macroIdx] || MACRO_GROUPS[0];
        var jumpDisabled = item.cnt === 0;
        return '<div class="hrt-hbar-row">' +
          '<div class="hrt-hbar-label">' +
            '<span class="hrt-swatch" style="background:' + mg.colorVar + '"></span>' +
            '<span>' + esc(item.name) + '</span>' +
            (med != null ? '<small class="hrt-num" style="color:var(--hrt-ink-muted)">中位 ' + fmtNum(med, 1) + 'K</small>' : '') +
          '</div>' +
          '<div class="hrt-hbar-track"><div class="hrt-hbar-fill' + (isUnresolved ? ' is-hatch' : '') + '" style="width:' + wPct.toFixed(1) + '%;background:' + (isUnresolved ? '' : mg.colorVar) + '"></div></div>' +
          '<div class="hrt-hbar-val">' + valText + '</div>' +
          '<div class="hrt-hbar-action"><button type="button" class="hrt-btn" data-jump-fn="' + item.fi + '" data-jump-fco="' + selectedRow.key + '"' + (jumpDisabled ? ' disabled' : '') + '>明细 →</button></div>' +
        '</div>';
      }).join('');

      elFunctions.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">02 · ALL FUNCTIONS (10 DOMAINS)</span>' +
            '<h3>全职能部门结构对比</h3>' +
            '<p class="hrt-mod-desc">覆盖全部 ' + fmtInt(records.length) + ' 条非实习岗位（不只看技术岗）。先聚合为 5 大宏组水平堆叠条，点击任一宏组或公司展开 10 项细分职能与月薪中位数。</p>' +
          '</div>' +
          '<div class="hrt-controls">' +
            '<div class="hrt-seg" role="group" aria-label="数值单位切换">' +
              '<button type="button" class="hrt-seg-btn" data-fn-mode="pct" aria-pressed="' + (isPct ? 'true' : 'false') + '">占比 %</button>' +
              '<button type="button" class="hrt-seg-btn" data-fn-mode="n" aria-pressed="' + (!isPct ? 'true' : 'false') + '">数量 n</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="hrt-source-banner">' +
          '<span><span class="hrt-badge hrt-badge-official">平台官方板块</span> 安克创新、绿联科技（合计 <b>' + fmtInt(records.filter(function(r){return r[ri.source] === 0;}).length) + '</b> 条）</span>' +
          '<span><span class="hrt-badge hrt-badge-inferred">标题规则归类</span> 奥海科技、海能实业、佳禾智能（合计 <b>' + fmtInt(records.filter(function(r){return r[ri.source] === 1;}).length) + '</b> 条，其中 ' + fmtInt(totals.unresolvedFunction) + ' 条待定）</span>' +
        '</div>' +
        '<div class="hrt-macro-legend" role="group" aria-label="点击宏组高亮并筛选细分">' +
          legendHTML +
          ((state.fnActiveMacro || state.fnActiveCompany != null) ? '<button type="button" class="hrt-btn" data-fn-reset="1">重置展开</button>' : '') +
        '</div>' +
        '<div class="hrt-stack-list">' + stackHTML + '</div>' +
        '<div class="hrt-fn-detail">' +
          '<div class="hrt-fn-detail-head">' +
            '<strong>' + esc(detailTitle) + '</strong>' +
            '<span style="font-size:12px;color:var(--hrt-ink-muted)">当前口径 n=' + fmtInt(selectedRow.n) + (selectedRow.small ? '（小样本，谨慎外推）' : '') + '</span>' +
          '</div>' +
          '<div class="hrt-hbar-list">' + barsHTML + '</div>' +
        '</div>';

      elFunctions.querySelectorAll('[data-fn-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.fnMode = btn.getAttribute('data-fn-mode');
          renderFunctions();
        });
      });
      elFunctions.querySelectorAll('[data-macro]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-macro');
          state.fnActiveMacro = state.fnActiveMacro === id ? null : id;
          renderFunctions();
        });
      });
      elFunctions.querySelectorAll('[data-fn-row]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-fn-row');
          var next = v === 'all' ? 'all' : Number(v);
          state.fnActiveCompany = state.fnActiveCompany === next ? null : next;
          renderFunctions();
        });
      });
      var resetBtn = elFunctions.querySelector('[data-fn-reset]');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          state.fnActiveMacro = null;
          state.fnActiveCompany = null;
          renderFunctions();
        });
      }
      elFunctions.querySelectorAll('[data-jump-fn]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var fi = Number(btn.getAttribute('data-jump-fn'));
          var co = btn.getAttribute('data-jump-fco');
          jumpToExplorer({ fn: fi, company: co === 'all' ? 'all' : Number(co) });
        });
      });
    }

    // ==================== ③ 技术岗双轴拆解 ====================
    function scopeMatch(sc) {
      if (state.techScope === 'official') return sc === 1;
      if (state.techScope === 'cross') return sc === 3;
      return sc === 1 || sc === 2;
    }

    function renderTechMatrix() {
      // 过滤当前口径 + 公司下的技术记录
      var scopeRowsAll = [];
      var filtered = [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (!scopeMatch(r[ri.scope])) continue;
        scopeRowsAll.push(r);
        if (state.techCompany === 'all' || r[ri.company] === state.techCompany) {
          filtered.push(r);
        }
      }

      var techKnown = 0, singleLine = 0, unknownLine = 0;
      filtered.forEach(function (r) {
        if (r[ri.tech] >= 2) techKnown++;
        if (r[ri.line] >= 3) singleLine++;
        if (r[ri.line] === 0) unknownLine++;
      });

      var coCountsScope = {};
      scopeRowsAll.forEach(function (r) {
        var ci = r[ri.company];
        coCountsScope[ci] = (coCountsScope[ci] || 0) + 1;
      });

      var coPillsHTML = '<button type="button" class="hrt-pill" data-tech-co="all" aria-pressed="' + (state.techCompany === 'all' ? 'true' : 'false') + '">全部五家 <span class="hrt-pcount">' + fmtInt(scopeRowsAll.length) + '</span></button>' +
        coDict.map(function (name, ci) {
          var cnt = coCountsScope[ci] || 0;
          return '<button type="button" class="hrt-pill' + (cnt === 0 ? ' is-muted' : '') + '" data-tech-co="' + ci + '" aria-pressed="' + (state.techCompany === ci ? 'true' : 'false') + '">' +
            esc(name) + ' <span class="hrt-pcount">' + cnt + '</span></button>';
        }).join('');

      var bodyHTML = '';
      if (!filtered.length) {
        var emptyReason = state.techScope === 'official'
          ? '奥海科技、海能实业、佳禾智能未在 BOSS 平台切分「技术」官方板块；请切至「主表 ' + fmtInt(totals.mainTech) + '（含三家推断）」查看标题推断结果。'
          : (state.techScope === 'cross'
            ? '该公司在非技术板块下暂无跨板块研发线索；仅安克创新（69 条）与绿联科技（14 条）存在跨板块研发线索。'
            : '当前筛选组合下暂无匹配技术挂牌。');
        bodyHTML = '<div class="hrt-empty-panel"><strong>当前视图 0 条</strong>' + esc(emptyReason) + '</div>';
      } else if (state.techView === 'matrix') {
        var lineTotals = Object.create(null);
        var techTotals = Object.create(null);
        var cellMap = Object.create(null);
        var maxCell = 0;

        filtered.forEach(function (r) {
          var li = r[ri.line], ti = r[ri.tech];
          if (state.techOnlyIdentified && (li === 0 || ti === 1)) return;
          lineTotals[li] = (lineTotals[li] || 0) + 1;
          techTotals[ti] = (techTotals[ti] || 0) + 1;
          var key = li + ':' + ti;
          cellMap[key] = (cellMap[key] || 0) + 1;
          if (cellMap[key] > maxCell) maxCell = cellMap[key];
        });

        var lineOrder = Object.keys(lineTotals).map(Number).sort(function (a, b) {
          var rankA = a === 0 ? 3 : (a === 1 ? 1 : (a === 2 ? 2 : 0));
          var rankB = b === 0 ? 3 : (b === 1 ? 1 : (b === 2 ? 2 : 0));
          if (rankA !== rankB) return rankA - rankB;
          return lineTotals[b] - lineTotals[a];
        });
        var techOrder = Object.keys(techTotals).map(Number).sort(function (a, b) {
          if (a === 1) return 1;
          if (b === 1) return -1;
          return techTotals[b] - techTotals[a];
        });

        if (!lineOrder.length || !techOrder.length) {
          bodyHTML = '<div class="hrt-empty-panel"><strong>隐藏未指明/未归类后为空</strong>请关闭「仅看已识别」查看未指明业务线与未归类技术。</div>';
        } else {
          var thead = '<tr><th class="hrt-rowhead">业务线（含证据） \\ 专业域</th>' +
            techOrder.map(function (ti) {
              var isLastCol = ti === 1;
              return '<th class="' + (isLastCol ? 'hrt-col-last is-hatch-col' : '') + '" title="' + esc(techDict[ti]) + '">' + esc(techDict[ti].replace(/\//g, '/\u200b')) + '</th>';
            }).join('') +
            '<th class="hrt-col-total">合计</th></tr>';

          var seenMetaSep = false;
          var tbody = lineOrder.map(function (li) {
            var isMeta = li === 0 || li === 1 || li === 2;
            var sepCls = '';
            if (isMeta && !seenMetaSep) { seenMetaSep = true; sepCls = ' is-meta-sep'; }
            var hatchRow = li === 0 ? ' is-hatch-row' : '';
            var evInfo = lineEvidence(state.techCompany, li);
            var pgStr = evInfo.pages.length ? ('p' + evInfo.pages.join('/')) : '';

            var tds = techOrder.map(function (ti) {
              var v = cellMap[li + ':' + ti] || 0;
              var isLastCol = ti === 1;
              var cls = 'hrt-cell-td' + (isLastCol ? ' hrt-col-last is-hatch-col' : '');
              if (v === 0) return '<td class="' + cls + '"><span class="hrt-hm-zero" aria-hidden="true">·</span></td>';
              var lvl = heatLevel(v, maxCell);
              var aria = lineDict[li] + ' × ' + techDict[ti] + '：' + v + ' 条，点击在探索器查看明细';
              return '<td class="' + cls + '"><button type="button" class="hrt-hm-btn lvl-' + lvl + '" data-hm-line="' + li + '" data-hm-tech="' + ti + '" aria-label="' + esc(aria) + '" title="' + esc(aria) + '">' + v + '</button></td>';
            }).join('');

            return '<tr class="' + sepCls + hatchRow + '">' +
              '<th class="hrt-rowhead" scope="row"><div class="hrt-line-label">' +
                '<span class="hrt-line-name">' + esc(lineDict[li]) + '</span>' +
                '<span class="hrt-line-meta">' + evBadgeHTML(evInfo.ev, evInfo.pages) + (pgStr ? '<span class="hrt-page-tag">' + esc(pgStr) + '</span>' : '') + '</span>' +
              '</div></th>' +
              tds +
              '<td class="hrt-col-total hrt-num">' + lineTotals[li] + '</td>' +
            '</tr>';
          }).join('');

          // 合计行（列合计支持直接点击筛选专业域）
          var colSumRow = '<tr class="is-meta-sep"><th class="hrt-rowhead" scope="row"><span class="hrt-line-name">列合计（点击专业看明细）</span></th>' +
            techOrder.map(function (ti) {
              var isLastCol = ti === 1;
              var ariaCol = techDict[ti] + ' 合计 ' + techTotals[ti] + ' 条，点击在探索器查看明细';
              return '<td class="hrt-col-total hrt-num' + (isLastCol ? ' hrt-col-last is-hatch-col' : '') + '">' +
                '<button type="button" class="hrt-col-sum-btn" data-jump-tech="' + ti + '" aria-label="' + esc(ariaCol) + '" title="' + esc(ariaCol) + '">' + techTotals[ti] + '</button></td>';
            }).join('') +
            '<td class="hrt-col-total hrt-num">' + Object.keys(lineTotals).reduce(function (s, k) { return s + lineTotals[k]; }, 0) + '</td></tr>';

          bodyHTML =
            '<div class="hrt-matrix-wrap"><table class="hrt-matrix" aria-label="技术岗位业务线与专业域交叉热力图">' +
              '<thead>' + thead + '</thead><tbody>' + tbody + colSumRow + '</tbody>' +
            '</table></div>' +
            '<div class="hrt-hm-legend">' +
              '<span class="hrt-hm-scale">低 <span class="hrt-hm-chip c0"></span><span class="hrt-hm-chip c1"></span><span class="hrt-hm-chip c2"></span><span class="hrt-hm-chip c3"></span><span class="hrt-hm-chip c4"></span><span class="hrt-hm-chip c5"></span> 高（对数绯红梯度，深底自动反白）</span>' +
              '<span>斜纹末行/末列 = 未指明业务线 / 未归类技术</span>' +
              '<span>点击任意非零格直接筛选 岗位明细并平滑跳转</span>' +
            '</div>';
        }
      } else if (state.techView === 'specialty') {
        var byTech = Object.create(null);
        filtered.forEach(function (r) {
          var ti = r[ri.tech];
          if (!byTech[ti]) byTech[ti] = [];
          byTech[ti].push(r);
        });
        var specItems = Object.keys(byTech).map(Number).map(function (ti) {
          var st = computeStats(byTech[ti]);
          return { ti: ti, name: techDict[ti], n: st.n, midP50: st.midP50, midP25: st.midP25, midP75: st.midP75 };
        }).sort(function (a, b) {
          if (a.ti === 1) return 1;
          if (b.ti === 1) return -1;
          return b.n - a.n;
        });
        var maxSp = specItems.length ? Math.max.apply(null, specItems.map(function (x) { return x.n; })) : 1;
        bodyHTML = '<div class="hrt-fn-detail"><div class="hrt-hbar-list">' +
          specItems.map(function (it) {
            var isUnk = it.ti === 1;
            var w = (it.n * 100) / maxSp;
            return '<div class="hrt-hbar-row">' +
              '<div class="hrt-hbar-label"><span>' + esc(it.name) + '</span>' + (it.n < 30 ? sampleBadgeHTML(it.n) : '') + '</div>' +
              '<div class="hrt-hbar-track"><div class="hrt-hbar-fill' + (isUnk ? ' is-hatch' : '') + '" style="width:' + w.toFixed(1) + '%"></div></div>' +
              '<div class="hrt-hbar-val"><b>' + it.n + '</b> 条 · ' + (it.midP50 != null ? '中位 ' + fmtNum(it.midP50, 1) + 'K' : '—') + '</div>' +
              '<div class="hrt-hbar-action"><button type="button" class="hrt-btn" data-jump-tech="' + it.ti + '">明细 →</button></div>' +
            '</div>';
          }).join('') +
        '</div></div>';
      } else {
        // 业务线构成视图
        var byLine = Object.create(null);
        filtered.forEach(function (r) {
          var li = r[ri.line];
          if (!byLine[li]) byLine[li] = [];
          byLine[li].push(r);
        });
        var lineItems = Object.keys(byLine).map(Number).map(function (li) {
          var st = computeStats(byLine[li]);
          var ev = lineEvidence(state.techCompany, li);
          return { li: li, name: lineDict[li], n: st.n, midP50: st.midP50, ev: ev.ev, pages: ev.pages };
        }).sort(function (a, b) {
          var rA = a.li === 0 ? 3 : (a.li === 1 ? 1 : (a.li === 2 ? 2 : 0));
          var rB = b.li === 0 ? 3 : (b.li === 1 ? 1 : (b.li === 2 ? 2 : 0));
          if (rA !== rB) return rA - rB;
          return b.n - a.n;
        });
        var maxLn = lineItems.length ? Math.max.apply(null, lineItems.map(function (x) { return x.n; })) : 1;
        bodyHTML = '<div class="hrt-fn-detail"><div class="hrt-hbar-list">' +
          lineItems.map(function (it) {
            var isUnk = it.li === 0;
            var w = (it.n * 100) / maxLn;
            var pg = it.pages.length ? '<span class="hrt-page-tag">p' + esc(it.pages.join('/')) + '</span>' : '';
            return '<div class="hrt-hbar-row">' +
              '<div class="hrt-hbar-label"><span>' + esc(it.name) + '</span>' + evBadgeHTML(it.ev, it.pages) + pg + '</div>' +
              '<div class="hrt-hbar-track"><div class="hrt-hbar-fill' + (isUnk ? ' is-hatch' : '') + '" style="width:' + w.toFixed(1) + '%"></div></div>' +
              '<div class="hrt-hbar-val"><b>' + it.n + '</b> 条（' + fmtPct(it.n, filtered.length) + '）</div>' +
              '<div class="hrt-hbar-action"><button type="button" class="hrt-btn" data-jump-line="' + it.li + '">明细 →</button></div>' +
            '</div>';
          }).join('') +
        '</div></div>';
      }

      elTech.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">03 · TECH DUAL-AXIS (SPECIALTY × INFERRED LINE)</span>' +
            '<h3>技术岗双轴拆解</h3>' +
            '<p class="hrt-mod-desc">基于岗位标题与 2025 年报公开业务分部推断，非公司官方组织架构。跨板块研发线索（' + fmtInt(totals.cross) + ' 条）仍归原职能，单列展示以免重复计入主表 ' + fmtInt(totals.mainTech) + '。</p>' +
          '</div>' +
          '<div class="hrt-controls">' +
            '<div class="hrt-seg" role="group" aria-label="技术视图切换">' +
              '<button type="button" class="hrt-seg-btn" data-tech-view="matrix" aria-pressed="' + (state.techView === 'matrix' ? 'true' : 'false') + '">双轴热力图</button>' +
              '<button type="button" class="hrt-seg-btn" data-tech-view="specialty" aria-pressed="' + (state.techView === 'specialty' ? 'true' : 'false') + '">专业域排行</button>' +
              '<button type="button" class="hrt-seg-btn" data-tech-view="line" aria-pressed="' + (state.techView === 'line' ? 'true' : 'false') + '">业务线构成</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="hrt-tech-toolbar">' +
          '<div class="hrt-tech-row">' +
            '<div class="hrt-seg" role="group" aria-label="技术口径切换">' +
              '<button type="button" class="hrt-seg-btn" data-tech-scope="official" aria-pressed="' + (state.techScope === 'official' ? 'true' : 'false') + '">仅平台官方 ' + fmtInt(totals.officialTech) + '</button>' +
              '<button type="button" class="hrt-seg-btn" data-tech-scope="main" aria-pressed="' + (state.techScope === 'main' ? 'true' : 'false') + '">主表 ' + fmtInt(totals.mainTech) + '（含三家推断）</button>' +
              '<button type="button" class="hrt-seg-btn" data-tech-scope="cross" aria-pressed="' + (state.techScope === 'cross' ? 'true' : 'false') + '">跨板块线索 83</button>' +
            '</div>' +
            (state.techView === 'matrix'
              ? '<button type="button" class="hrt-pill" data-tech-only-id="1" aria-pressed="' + (state.techOnlyIdentified ? 'true' : 'false') + '">隐藏未指明/未归类</button>'
              : '') +
          '</div>' +
          '<div class="hrt-pill-group" role="group" aria-label="技术视图公司筛选">' + coPillsHTML + '</div>' +
          '<div class="hrt-tech-stats">' +
            '<span>当前口径：<b>' + fmtInt(filtered.length) + '</b> 条</span>' +
            '<span>专业明确：<b>' + fmtInt(techKnown) + '</b>（' + fmtPct(techKnown, filtered.length) + '）</span>' +
            '<span>单一业务方向：<b>' + fmtInt(singleLine) + '</b>（' + fmtPct(singleLine, filtered.length) + '）</span>' +
            '<span>业务未指明：<b>' + fmtInt(unknownLine) + '</b>（' + fmtPct(unknownLine, filtered.length) + '）</span>' +
          '</div>' +
        '</div>' +
        bodyHTML;

      elTech.querySelectorAll('[data-tech-view]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.techView = btn.getAttribute('data-tech-view');
          renderTechMatrix();
        });
      });
      elTech.querySelectorAll('[data-tech-scope]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.techScope = btn.getAttribute('data-tech-scope');
          renderTechMatrix();
        });
      });
      elTech.querySelectorAll('[data-tech-co]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-tech-co');
          state.techCompany = v === 'all' ? 'all' : Number(v);
          renderTechMatrix();
        });
      });
      var onlyIdBtn = elTech.querySelector('[data-tech-only-id]');
      if (onlyIdBtn) {
        onlyIdBtn.addEventListener('click', function () {
          state.techOnlyIdentified = !state.techOnlyIdentified;
          renderTechMatrix();
        });
      }
      elTech.querySelectorAll('[data-hm-line]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          jumpToExplorer({
            company: state.techCompany,
            scopeMode: state.techScope,
            tech: Number(btn.getAttribute('data-hm-tech')),
            line: Number(btn.getAttribute('data-hm-line'))
          });
        });
      });
      elTech.querySelectorAll('[data-jump-tech]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          jumpToExplorer({
            company: state.techCompany,
            scopeMode: state.techScope,
            tech: Number(btn.getAttribute('data-jump-tech'))
          });
        });
      });
      elTech.querySelectorAll('[data-jump-line]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          jumpToExplorer({
            company: state.techCompany,
            scopeMode: state.techScope,
            line: Number(btn.getAttribute('data-jump-line'))
          });
        });
      });
    }

    // ==================== ④ 招聘条件画像 4 图（纯内联 SVG） ====================
    function buildExpEduSVG(rows) {
      var expOrderIdx = EXP_ORDER.map(function (name) { return expDict.indexOf(name); }).filter(function (x) { return x >= 0; });
      var eduOrderIdx = EDU_ORDER.map(function (name) { return eduDict.indexOf(name); }).filter(function (x) { return x >= 0; });
      var pairCounts = Object.create(null);
      var maxCell = 0, disclosed = 0;
      rows.forEach(function (r) {
        var ei = r[ri.exp], di = r[ri.edu];
        if (expDict[ei] !== '页面未显示' && eduDict[di] !== '页面未显示') disclosed++;
        var k = ei + ':' + di;
        pairCounts[k] = (pairCounts[k] || 0) + 1;
        if (pairCounts[k] > maxCell) maxCell = pairCounts[k];
      });

      var padL = 56, padT = 32, cw = 56, ch = 28, gap = 3;
      var W = padL + eduOrderIdx.length * (cw + gap) + 12;
      var H = padT + expOrderIdx.length * (ch + gap) + 14;

      var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="经验与学历交叉热力矩阵">'];
      // 列头
      eduOrderIdx.forEach(function (di, col) {
        var cx = padL + col * (cw + gap) + cw / 2;
        parts.push('<text x="' + cx + '" y="20" text-anchor="middle" font-size="11" font-weight="600">' + esc(EDU_SHORT[eduDict[di]] || eduDict[di]) + '</text>');
      });
      // 行与单元格
      expOrderIdx.forEach(function (ei, rowI) {
        var y = padT + rowI * (ch + gap);
        var eName = expDict[ei];
        parts.push('<text x="' + (padL - 7) + '" y="' + (y + ch / 2 + 4) + '" text-anchor="end" font-size="10.8" font-weight="600">' + esc(EXP_SHORT[eName] || eName) + '</text>');
        eduOrderIdx.forEach(function (di, colI) {
          var x = padL + colI * (cw + gap);
          var v = pairCounts[ei + ':' + di] || 0;
          var dName = eduDict[di];
          if (v === 0) {
            parts.push('<rect x="' + x + '" y="' + y + '" width="' + cw + '" height="' + ch + '" rx="3" fill="var(--hrt-hm-0)" stroke="var(--border-subtle)" stroke-width="0.6" />');
            parts.push('<text x="' + (x + cw / 2) + '" y="' + (y + ch / 2 + 3.5) + '" text-anchor="middle" font-size="10" fill="var(--border-strong)">·</text>');
          } else {
            var lvl = heatLevel(v, maxCell);
            var label = eName + ' × ' + dName + '：' + v + ' 条，点击筛选 岗位明细';
            parts.push(
              '<g class="hrt-svg-cell" role="button" tabindex="0" data-ee-exp="' + ei + '" data-ee-edu="' + di + '" aria-label="' + esc(label) + '">' +
                '<title>' + esc(label) + '</title>' +
                '<rect x="' + x + '" y="' + y + '" width="' + cw + '" height="' + ch + '" rx="3" fill="var(--hrt-hm-' + lvl + ')" />' +
                '<text class="hrt-svg-num" x="' + (x + cw / 2) + '" y="' + (y + ch / 2 + 4) + '" text-anchor="middle" font-size="11" font-weight="700" style="fill:var(--hrt-hm-' + lvl + '-ink)">' + v + '</text>' +
              '</g>'
            );
          }
        });
      });
      parts.push('</svg>');
      return { svg: parts.join(''), disclosed: disclosed };
    }

    function buildSalaryBoxSVG(allRows) {
      var groups = [];
      if (state.chartBoxMode === 'company') {
        coDict.forEach(function (name, ci) {
          var sub = allRows.filter(function (r) { return r[ri.company] === ci; });
          var st = computeStats(sub);
          groups.push({ key: ci, kind: 'company', label: name, n: st.monthly, total: st.n, p25: st.midP25, p50: st.midP50, p75: st.midP75, mean: st.midMean });
        });
      } else {
        fnDict.forEach(function (name, fi) {
          var sub = allRows.filter(function (r) { return r[ri.function] === fi; });
          if (!sub.length) return;
          var st = computeStats(sub);
          groups.push({ key: fi, kind: 'fn', label: name, n: st.monthly, total: st.n, p25: st.midP25, p50: st.midP50, p75: st.midP75, mean: st.midMean });
        });
        groups.sort(function (a, b) { return (b.p50 || 0) - (a.p50 || 0); });
      }

      var maxX = 60;
      groups.forEach(function (g) {
        if (g.p75 != null && g.p75 > maxX) maxX = g.p75;
        if (g.mean != null && g.mean > maxX) maxX = g.mean;
      });
      maxX = Math.ceil(maxX / 10) * 10;

      var padL = state.chartBoxMode === 'company' ? 76 : 120;
      var padR = 112, padT = 16, rowH = groups.length > 6 ? 26 : 36, padB = 34;
      var plotW = 310;
      var W = padL + plotW + padR;
      var H = padT + groups.length * rowH + padB;

      function xOf(val) { return padL + (val / maxX) * plotW; }

      var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="月薪中点 P25 至 P75 分布箱须图">'];
      // 垂直网格线
      var ticks = [];
      for (var t = 0; t <= maxX; t += Math.max(10, Math.round(maxX / 5 / 5) * 5)) ticks.push(t);
      if (ticks[ticks.length - 1] !== maxX) ticks.push(maxX);
      ticks.forEach(function (tv) {
        var gx = xOf(tv);
        parts.push('<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (H - padB) + '" stroke="var(--chart-grid)" stroke-width="1" />');
        parts.push('<text class="hrt-svg-num" x="' + gx.toFixed(1) + '" y="' + (H - padB + 15) + '" text-anchor="middle" font-size="10.5">' + tv + 'K</text>');
      });

      groups.forEach(function (g, i) {
        var cy = padT + i * rowH + rowH / 2;
        var tip = g.label + '：月薪 n=' + g.n + '，中点 P25=' + fmtNum(g.p25, 1) + 'K / 中位=' + fmtNum(g.p50, 1) + 'K / P75=' + fmtNum(g.p75, 1) + 'K / 均值=' + fmtNum(g.mean, 1) + 'K';
        parts.push('<g class="hrt-svg-row-btn" role="button" tabindex="0" data-box-kind="' + g.kind + '" data-box-key="' + g.key + '" aria-label="' + esc(tip) + '">');
        parts.push('<title>' + esc(tip) + '</title>');
        parts.push('<rect class="hrt-row-bg" x="2" y="' + (cy - rowH / 2 + 2) + '" width="' + (W - 4) + '" height="' + (rowH - 4) + '" rx="4" fill="transparent" />');
        parts.push('<text x="' + (padL - 8) + '" y="' + (cy + 4) + '" text-anchor="end" font-size="11.2" font-weight="600" style="fill:var(--ink-1)">' + esc(g.label) + '</text>');
        if (g.n > 0 && g.p25 != null && g.p75 != null) {
          var x25 = xOf(g.p25), x75 = xOf(g.p75), x50 = xOf(g.p50), xm = xOf(g.mean);
          parts.push('<line x1="' + x25.toFixed(1) + '" y1="' + cy + '" x2="' + x75.toFixed(1) + '" y2="' + cy + '" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" opacity="0.28" />');
          parts.push('<circle cx="' + x25.toFixed(1) + '" cy="' + cy + '" r="3" fill="var(--bg-surface)" stroke="var(--accent)" stroke-width="1.5" />');
          parts.push('<circle cx="' + x75.toFixed(1) + '" cy="' + cy + '" r="3" fill="var(--bg-surface)" stroke="var(--accent)" stroke-width="1.5" />');
          parts.push('<line x1="' + x50.toFixed(1) + '" y1="' + (cy - 8) + '" x2="' + x50.toFixed(1) + '" y2="' + (cy + 8) + '" stroke="var(--accent)" stroke-width="2.5" />');
          // 空心菱形表示均值
          parts.push('<polygon points="' + xm.toFixed(1) + ',' + (cy - 5) + ' ' + (xm + 5).toFixed(1) + ',' + cy + ' ' + xm.toFixed(1) + ',' + (cy + 5) + ' ' + (xm - 5).toFixed(1) + ',' + cy + '" fill="var(--bg-surface)" stroke="var(--ink-1)" stroke-width="1.6" />');
        }
        var rightTxt = g.n > 0 ? (fmtNum(g.p50, 1) + 'K · n=' + g.n + (g.total < 30 ? '*' : '')) : '无月薪';
        parts.push('<text class="hrt-svg-num" x="' + (padL + plotW + 10) + '" y="' + (cy + 4) + '" font-size="10.8" style="fill:var(--ink-2)">' + esc(rightTxt) + '</text>');
        parts.push('</g>');
      });

      // 图例
      var ly = H - 8;
      parts.push('<line x1="' + padL + '" y1="' + ly + '" x2="' + (padL + 16) + '" y2="' + ly + '" stroke="var(--accent)" stroke-width="5" opacity="0.3" stroke-linecap="round" />');
      parts.push('<text x="' + (padL + 22) + '" y="' + (ly + 3.5) + '" font-size="10">P25–P75</text>');
      parts.push('<line x1="' + (padL + 78) + '" y1="' + (ly - 5) + '" x2="' + (padL + 78) + '" y2="' + (ly + 5) + '" stroke="var(--accent)" stroke-width="2.4" />');
      parts.push('<text x="' + (padL + 84) + '" y="' + (ly + 3.5) + '" font-size="10">中位数</text>');
      parts.push('<polygon points="' + (padL + 132) + ',' + (ly - 4) + ' ' + (padL + 136) + ',' + ly + ' ' + (padL + 132) + ',' + (ly + 4) + ' ' + (padL + 128) + ',' + ly + '" fill="var(--bg-surface)" stroke="var(--ink-1)" stroke-width="1.5" />');
      parts.push('<text x="' + (padL + 141) + '" y="' + (ly + 3.5) + '" font-size="10">均值（* 为 n&lt;30）</text>');
      parts.push('</svg>');
      return parts.join('');
    }

    function buildMonthsSVG(rows) {
      var counts = Object.create(null);
      var unmarked = 0, hourly = 0;
      rows.forEach(function (r) {
        if (r[ri.hlo] != null) { hourly++; return; }
        var m = r[ri.months];
        if (m != null) counts[m] = (counts[m] || 0) + 1;
        else unmarked++;
      });
      var standardM = [13, 14, 15, 16, 17, 18, 20];
      Object.keys(counts).map(Number).forEach(function (m) {
        if (standardM.indexOf(m) < 0) standardM.push(m);
      });
      standardM.sort(function (a, b) { return a - b; });
      var bars = standardM.map(function (m) { return { label: m + '薪', val: counts[m] || 0, unmarked: false }; });
      bars.push({ label: '未标注', val: unmarked, unmarked: true });

      var maxV = Math.max.apply(null, bars.map(function (b) { return b.val; }).concat([1]));
      var W = 500, H = 228, padL = 42, padR = 16, padT = 22, padB = 40;
      var plotW = W - padL - padR, plotH = H - padT - padB;
      var slot = plotW / bars.length;
      var bw = Math.min(38, slot - 12);

      var parts = [
        '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="薪资倍率分布图">',
        '<defs><pattern id="hrtDiagMonths" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--border-strong)" stroke-width="1.5" opacity="0.55" /></pattern></defs>'
      ];
      // 横向基准线
      [0, 0.5, 1].forEach(function (frac) {
        var gy = padT + plotH * (1 - frac);
        parts.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--chart-grid)" stroke-width="1" />');
        parts.push('<text class="hrt-svg-num" x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10">' + Math.round(maxV * frac) + '</text>');
      });

      // 分隔线在未标注前
      var sepX = padL + (bars.length - 1) * slot;
      parts.push('<line x1="' + sepX.toFixed(1) + '" y1="' + (padT - 4) + '" x2="' + sepX.toFixed(1) + '" y2="' + (padT + plotH + 16) + '" stroke="var(--border-default)" stroke-dasharray="3,3" />');

      bars.forEach(function (b, idx) {
        var cx = padL + idx * slot + slot / 2;
        var bh = maxV > 0 ? (b.val / maxV) * plotH : 0;
        var y = padT + plotH - bh;
        if (b.unmarked) {
          parts.push('<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(b.val ? 2 : 0, bh).toFixed(1) + '" rx="3" fill="url(#hrtDiagMonths)" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3,2" />');
          parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9.5" style="fill:var(--hrt-ink-muted)">不补12薪</text>');
        } else {
          parts.push('<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(b.val ? 2 : 0, bh).toFixed(1) + '" rx="3" fill="var(--accent)" opacity="' + (b.val ? '0.88' : '0.1') + '" />');
        }
        parts.push('<text class="hrt-svg-num" x="' + cx.toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" style="fill:var(--ink-1)">' + b.val + '</text>');
        parts.push('<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 16) + '" text-anchor="middle" font-size="11" font-weight="600">' + esc(b.label) + '</text>');
      });
      parts.push('</svg>');
      return { svg: parts.join(''), hourly: hourly, unmarked: unmarked };
    }

    function buildGeoSVG(rows) {
      var counts = Object.create(null);
      var hiddenSZ = 0, hiddenNoArea = 0;
      rows.forEach(function (r) {
        var cName = cityDict[r[ri.city]] || '';
        if (state.chartHideSZ && cName === '深圳市') { hiddenSZ++; return; }
        if (state.chartGeoMode === 'city') {
          var key = r[ri.city];
          counts[key] = (counts[key] || 0) + 1;
        } else {
          var aName = areaDict[r[ri.area]] || '';
          if (!aName || aName === '页面未显示' || aName === '未显示') { hiddenNoArea++; return; }
          var aKey = r[ri.city] + '|' + r[ri.area];
          counts[aKey] = (counts[aKey] || 0) + 1;
        }
      });

      var items = Object.keys(counts).map(function (k) {
        if (state.chartGeoMode === 'city') {
          var ci = Number(k);
          return { key: k, cityIdx: ci, label: cityDict[ci] || '', val: counts[k], areaName: '' };
        }
        var ps = k.split('|');
        var ci2 = Number(ps[0]), ai2 = Number(ps[1]);
        var cn = (cityDict[ci2] || '').replace(/市$/, '');
        var an = areaDict[ai2] || '';
        return { key: k, cityIdx: ci2, label: cn + '·' + an, val: counts[k], areaName: an };
      }).sort(function (a, b) { return b.val - a.val; }).slice(0, 10);

      if (!items.length) {
        return { svg: '', empty: true, hiddenSZ: hiddenSZ, hiddenNoArea: hiddenNoArea };
      }

      var denom = state.chartGeoMode === 'city'
        ? (rows.length - hiddenSZ)
        : (rows.length - hiddenSZ - hiddenNoArea);
      var maxV = Math.max(items[0].val, 1);
      var padL = state.chartGeoMode === 'city' ? 68 : 112;
      var padR = 86, padT = 8, rowH = 22, padB = 10;
      var plotW = 280;
      var W = padL + plotW + padR;
      var H = padT + items.length * rowH + padB;

      var parts = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="城市或商圈 Top 10 水平条图">'];
      items.forEach(function (it, idx) {
        var y = padT + idx * rowH;
        var bw = (it.val / maxV) * plotW;
        var tip = it.label + '：' + it.val + ' 条（占当前显示口径 ' + fmtPct(it.val, denom) + '）';
        parts.push('<g class="hrt-svg-row-btn" role="button" tabindex="0" data-geo-city="' + it.cityIdx + '" data-geo-area="' + esc(it.areaName) + '" aria-label="' + esc(tip) + '">');
        parts.push('<title>' + esc(tip) + '</title>');
        parts.push('<rect class="hrt-row-bg" x="2" y="' + (y + 1) + '" width="' + (W - 4) + '" height="' + (rowH - 2) + '" rx="3" fill="transparent" />');
        parts.push('<text x="' + (padL - 8) + '" y="' + (y + 14.5) + '" text-anchor="end" font-size="11" font-weight="600" style="fill:var(--ink-1)">' + esc(it.label) + '</text>');
        parts.push('<rect x="' + padL + '" y="' + (y + 5) + '" width="' + plotW + '" height="11" rx="3" fill="var(--bg-subtle)" />');
        parts.push('<rect x="' + padL + '" y="' + (y + 5) + '" width="' + Math.max(2, bw).toFixed(1) + '" height="11" rx="3" fill="var(--accent)" opacity="' + (0.95 - idx * 0.05).toFixed(2) + '" />');
        parts.push('<text class="hrt-svg-num" x="' + (padL + plotW + 8) + '" y="' + (y + 14.5) + '" font-size="10.8" style="fill:var(--ink-2)">' + it.val + ' · ' + fmtPct(it.val, denom, 1) + '</text>');
        parts.push('</g>');
      });
      parts.push('</svg>');
      return { svg: parts.join(''), empty: false, hiddenSZ: hiddenSZ, hiddenNoArea: hiddenNoArea };
    }

    function renderCharts() {
      var rows = state.chartCompany === 'all'
        ? records
        : records.filter(function (r) { return r[ri.company] === state.chartCompany; });
      var st = computeStats(rows);
      var ee = buildExpEduSVG(rows);
      var boxSVG = buildSalaryBoxSVG(state.chartBoxMode === 'company' ? records : rows);
      var mo = buildMonthsSVG(rows);
      var geo = buildGeoSVG(rows);

      var coPills = '<button type="button" class="hrt-pill" data-ch-co="all" aria-pressed="' + (state.chartCompany === 'all' ? 'true' : 'false') + '">全部五家</button>' +
        coDict.map(function (name, ci) {
          return '<button type="button" class="hrt-pill" data-ch-co="' + ci + '" aria-pressed="' + (state.chartCompany === ci ? 'true' : 'false') + '">' + esc(name) + '</button>';
        }).join('');

      var annNote = st.annualN > 0 && st.annMidP50 != null
        ? '估算年薪中位数：<strong>' + fmtNum(st.annMidP50, 2) + ' 万</strong><span>起–顶年化中位 ' + fmtNum(st.annLoP50, 2) + '–' + fmtNum(st.annHiP50, 2) + ' 万（分母 n=' + fmtInt(st.annualN) + ' 明确标薪数月薪，不含奖金与股权）</span>'
        : '<span>当前范围无明确标薪数记录，不估算年薪</span>';

      elCharts.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">04 · REQUIREMENT & PAY DISTRIBUTIONS (INLINE SVG)</span>' +
            '<h3>招聘条件画像分布图</h3>' +
            '<p class="hrt-mod-desc">四图均采用纯内联 SVG 绘制，零第三方图表库。切换顶部公司可联动刷新图 A/C/D 及图 B「按职能」口径。</p>' +
          '</div>' +
          '<div class="hrt-pill-group" role="group" aria-label="分布图公司范围">' + coPills + '</div>' +
        '</div>' +
        '<div class="hrt-charts-grid">' +
          '<article class="hrt-chart-panel">' +
            '<div class="hrt-chart-head"><div><h4>图 A · 经验 × 学历交叉热力矩阵</h4><p class="hrt-chart-sub">同时披露 n=' + fmtInt(ee.disclosed) + ' / ' + fmtInt(rows.length) + ' · 点击任意格跳转 岗位明细并筛选</p></div></div>' +
            '<div class="hrt-svg-wrap">' + ee.svg + '</div>' +
            '<div class="hrt-chart-foot"><span>浅底深字 / 深底白字</span><span>未显示与不限分开统计</span></div>' +
          '</article>' +
          '<article class="hrt-chart-panel">' +
            '<div class="hrt-chart-head">' +
              '<div><h4>图 B · 月薪中点 P25–P75 哑铃箱须</h4><p class="hrt-chart-sub">' + (state.chartBoxMode === 'company' ? '按五家公司对比（总月薪 n=' + fmtInt(totals.monthly) + '）' : '按职能对比（当前公司范围月薪 n=' + fmtInt(st.monthly) + '）') + '</p></div>' +
              '<div class="hrt-seg" role="group" aria-label="箱须图分组方式">' +
                '<button type="button" class="hrt-seg-btn" data-box-mode="company" aria-pressed="' + (state.chartBoxMode === 'company' ? 'true' : 'false') + '">按公司</button>' +
                '<button type="button" class="hrt-seg-btn" data-box-mode="function" aria-pressed="' + (state.chartBoxMode === 'function' ? 'true' : 'false') + '">按职能</button>' +
              '</div>' +
            '</div>' +
            '<div class="hrt-svg-wrap">' + boxSVG + '</div>' +
            '<div class="hrt-chart-foot"><span>分母仅计月薪；' + fmtInt(totals.hourly) + ' 条时薪单列不混入</span><span>点击任一行跳转 06</span></div>' +
          '</article>' +
          '<article class="hrt-chart-panel">' +
            '<div class="hrt-chart-head"><div><h4>图 C · 薪资倍率分布（13–20 薪）</h4><p class="hrt-chart-sub">明确标薪数 ' + fmtInt(st.annualN) + ' 条 · 未标注 ' + fmtInt(mo.unmarked) + ' 条虚框单列</p></div></div>' +
            '<div class="hrt-svg-wrap">' + mo.svg + '</div>' +
            '<div class="hrt-annual-note">' + annNote + '</div>' +
            '<div class="hrt-chart-foot"><span>年薪公式：月薪(K) × 薪数 ÷ 10</span><span>另有时薪 ' + fmtInt(mo.hourly) + ' 条不计入</span></div>' +
          '</article>' +
          '<article class="hrt-chart-panel">' +
            '<div class="hrt-chart-head">' +
              '<div><h4>图 D · ' + (state.chartGeoMode === 'city' ? '城市' : '城市·商圈') + ' Top 10 分布</h4><p class="hrt-chart-sub">' + (state.chartHideSZ ? '已隐藏深圳市（隐藏 ' + fmtInt(geo.hiddenSZ) + ' 条）' : '含全部城市') + (state.chartGeoMode === 'area' && geo.hiddenNoArea ? ' · 商圈未显示 ' + fmtInt(geo.hiddenNoArea) + ' 条' : '') + '</p></div>' +
              '<div class="hrt-controls">' +
                '<div class="hrt-seg" role="group" aria-label="地域粒度切换">' +
                  '<button type="button" class="hrt-seg-btn" data-geo-mode="city" aria-pressed="' + (state.chartGeoMode === 'city' ? 'true' : 'false') + '">城市</button>' +
                  '<button type="button" class="hrt-seg-btn" data-geo-mode="area" aria-pressed="' + (state.chartGeoMode === 'area' ? 'true' : 'false') + '">商圈</button>' +
                '</div>' +
                '<button type="button" class="hrt-pill" data-hide-sz="1" aria-pressed="' + (state.chartHideSZ ? 'true' : 'false') + '">隐藏深圳</button>' +
              '</div>' +
            '</div>' +
            (geo.empty
              ? '<div class="hrt-empty-panel"><strong>当前筛选后无剩余地域记录</strong>请关闭「隐藏深圳」或切换其他公司。</div>'
              : '<div class="hrt-svg-wrap">' + geo.svg + '</div>') +
            '<div class="hrt-chart-foot"><span>点击条目跳转 岗位明细并筛选对应城市' + (state.chartGeoMode === 'area' ? '并带入商圈词' : '') + '</span><span>' + fmtInt(new Set(rows.map(function(r){return r[ri.city];})).size) + ' 个城市共 ' + fmtInt(rows.length) + ' 条</span></div>' +
          '</article>' +
        '</div>';

      // 事件绑定（含键盘 Enter/Space）
      function bindKeyClick(el, fn) {
        el.addEventListener('click', fn);
        el.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            fn();
          }
        });
      }

      elCharts.querySelectorAll('[data-ch-co]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-ch-co');
          state.chartCompany = v === 'all' ? 'all' : Number(v);
          renderCharts();
        });
      });
      elCharts.querySelectorAll('[data-box-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.chartBoxMode = btn.getAttribute('data-box-mode');
          renderCharts();
        });
      });
      elCharts.querySelectorAll('[data-geo-mode]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.chartGeoMode = btn.getAttribute('data-geo-mode');
          renderCharts();
        });
      });
      var szBtn = elCharts.querySelector('[data-hide-sz]');
      if (szBtn) {
        szBtn.addEventListener('click', function () {
          state.chartHideSZ = !state.chartHideSZ;
          renderCharts();
        });
      }
      elCharts.querySelectorAll('[data-ee-exp]').forEach(function (g) {
        bindKeyClick(g, function () {
          jumpToExplorer({
            company: state.chartCompany,
            exp: Number(g.getAttribute('data-ee-exp')),
            edu: Number(g.getAttribute('data-ee-edu'))
          });
        });
      });
      elCharts.querySelectorAll('[data-box-kind]').forEach(function (g) {
        bindKeyClick(g, function () {
          var kind = g.getAttribute('data-box-kind');
          var key = Number(g.getAttribute('data-box-key'));
          if (kind === 'company') jumpToExplorer({ company: key });
          else jumpToExplorer({ company: state.chartCompany, fn: key });
        });
      });
      elCharts.querySelectorAll('[data-geo-city]').forEach(function (g) {
        bindKeyClick(g, function () {
          var ci = Number(g.getAttribute('data-geo-city'));
          var area = g.getAttribute('data-geo-area') || '';
          jumpToExplorer({ company: state.chartCompany, city: ci, q: area });
        });
      });
    }

    // ==================== ⑤ 30 张代表性岗位卡 ====================
    function isTechCard(a) {
      var sc = a.scopeCounts || [0, 0, 0, 0];
      return (sc[1] || 0) + (sc[2] || 0) > 0;
    }

    function renderPersonas() {
      var techCardsCount = archetypes.filter(isTechCard).length;
      var nonTechCardsCount = archetypes.length - techCardsCount;

      var list = archetypes.filter(function (a) {
        if (state.personaCompany !== 'all' && a.company !== state.personaCompany) return false;
        if (state.personaFn === 'techCards' && !isTechCard(a)) return false;
        if (state.personaFn === 'nonTechCards' && isTechCard(a)) return false;
        if (typeof state.personaFn === 'number' && a.function !== state.personaFn) return false;
        return true;
      });

      var coPills = '<button type="button" class="hrt-pill" data-p-co="all" aria-pressed="' + (state.personaCompany === 'all' ? 'true' : 'false') + '">全部五家</button>' +
        coDict.map(function (name, ci) {
          var cnt = archetypes.filter(function (a) { return a.company === ci; }).length;
          return '<button type="button" class="hrt-pill" data-p-co="' + ci + '" aria-pressed="' + (state.personaCompany === ci ? 'true' : 'false') + '">' +
            esc(name) + ' <span class="hrt-pcount">' + cnt + '</span></button>';
        }).join('');

      var fnOpts = '<option value="all">全部职能（' + fmtInt(archetypes.length) + ' 张）</option>' +
        '<option value="techCards"' + (state.personaFn === 'techCards' ? ' selected' : '') + '>仅技术卡（' + techCardsCount + ' 张）</option>' +
        '<option value="nonTechCards"' + (state.personaFn === 'nonTechCards' ? ' selected' : '') + '>仅非技术卡（' + nonTechCardsCount + ' 张）</option>' +
        fnDict.map(function (fn, fi) {
          return '<option value="' + fi + '"' + (state.personaFn === fi ? ' selected' : '') + '>' + esc(fn) + '</option>';
        }).join('');

      var cardsHTML = list.length ? list.map(function (a) {
        var coName = coDict[a.company] || '';
        var fnName = fnDict[a.function] || '';
        var sc = a.scopeCounts || [0, 0, 0, 0];
        var scopeBadges = '';
        if (sc[1] > 0) scopeBadges += '<span class="hrt-badge hrt-badge-official">官方技术 ' + sc[1] + '</span>';
        if (sc[2] > 0) scopeBadges += '<span class="hrt-badge hrt-badge-inferred">标题推断 ' + sc[2] + '</span>';
        if (sc[3] > 0) scopeBadges += '<span class="hrt-badge hrt-badge-cross">跨板块研发 ' + sc[3] + '</span>';
        if (!scopeBadges) scopeBadges = '<span class="hrt-badge">非技术板块</span>';

        var cardCls = a.n < 10 ? ' is-tiny' : (a.n < 30 ? ' is-small' : '');
        var pairText = (a.pairs || []).slice(0, 2).map(function (p) {
          return (expDict[p[0]] || '') + ' / ' + (eduDict[p[1]] || '') + ' (' + p[2] + ')';
        }).join('；') || '未披露';

        var midP50 = a.mid ? a.mid[1] : null;
        var midBand = a.mid ? (fmtNum(a.mid[0], 1) + '–' + fmtNum(a.mid[2], 1) + 'K') : '—';
        var moMode = modeMonths(a.months);
        var moText = moMode ? (moMode[0] + '薪 (' + moMode[1] + ')') : '未标薪数';
        var annText = a.annualN > 0 && a.annualMidWan != null
          ? ('年薪中位 ' + fmtNum(a.annualMidWan, 2) + '万 (n=' + a.annualN + ')')
          : '无可估年薪';

        var cityStr = (a.cityTop || []).slice(0, 3).map(function (c) {
          return (cityDict[c[0]] || '').replace(/市$/, '') + ' ' + c[1];
        }).join(' · ');
        var areaStr = (a.areaTop || []).slice(0, 2).map(function (ar) {
          return (areaDict[ar[1]] || '') + ' ' + ar[2];
        }).join(' · ');

        var kwsHTML = (a.terms || []).slice(0, 6).map(function (t) {
          return '<span class="hrt-kw">' + esc(kwDict[t[0]] || '') + '<b>' + t[1] + '</b></span>';
        }).join('');

        var expanded = !!state.personaExpanded[a.role];
        var sampleHTML = '';
        if (expanded) {
          var sRows = (a.samples || []).map(function (sid) {
            var sr = recById[sid];
            if (!sr) return '';
            var sal = formatSalaryShort(sr);
            return '<div class="hrt-sample-item">' +
              '<strong>#' + sid + ' ' + esc(titleDict[sr[ri.title]] || '') + '</strong>' +
              '<span>' + esc(sal.main) + (sal.sub ? ' · ' + esc(sal.sub) : '') + ' · ' + esc(expDict[sr[ri.exp]] || '') + ' / ' + esc(eduDict[sr[ri.edu]] || '') + ' · ' + esc((cityDict[sr[ri.city]] || '').replace(/市$/, '')) + '</span>' +
            '</div>';
          }).filter(Boolean).join('');
          sampleHTML = '<div class="hrt-pcard-samples">' + (sRows || '<span>暂无可展示样例</span>') + '</div>';
        }

        return '<article class="hrt-pcard' + cardCls + '">' +
          '<div class="hrt-pcard-top">' +
            '<div style="min-width:0">' +
              '<div class="hrt-pcard-kicker"><b>' + esc(coName) + '</b><span>·</span><span>' + esc(fnName) + '</span>' + (a.n < 30 ? sampleBadgeHTML(a.n) : '') + '</div>' +
              '<h4 class="hrt-pcard-title">' + esc(a.name || roleDict[a.role] || '') + '</h4>' +
            '</div>' +
            '<div class="hrt-pcard-n">n=' + a.n + '<small>应届 ' + a.campus + '</small></div>' +
          '</div>' +
          '<p class="hrt-pcard-cap">' + esc(a.caption || '') + '</p>' +
          '<div class="hrt-pcard-kv">' +
            '<div class="hrt-pkv"><span>高频经验/学历 (披露 ' + a.pairN + ')</span><strong>' + esc(pairText) + '</strong></div>' +
            '<div class="hrt-pkv"><span>月薪中点中位 (n=' + a.monthly + ')</span><strong class="hrt-num">' + (midP50 != null ? fmtNum(midP50, 1) + 'K/月' : '—') + '</strong><small>P25–P75: ' + esc(midBand) + '</small></div>' +
            '<div class="hrt-pkv"><span>常见薪数与估算年薪</span><strong>' + esc(moText) + '</strong><small>' + esc(annText) + '</small></div>' +
            '<div class="hrt-pkv"><span>城市与商圈 (已显 ' + a.areaN + ')</span><strong>' + esc(cityStr || '—') + '</strong><small>' + esc(areaStr || '未显示商圈') + '</small></div>' +
          '</div>' +
          (kwsHTML ? '<div class="hrt-kw-list" aria-label="标题高频词">' + kwsHTML + '</div>' : '') +
          sampleHTML +
          '<div class="hrt-pcard-foot">' +
            '<div class="hrt-pcard-bounds">' + scopeBadges + '<span>· 未读职位正文</span></div>' +
            '<div class="hrt-pcard-actions">' +
              '<button type="button" class="hrt-btn" data-p-toggle="' + a.role + '" aria-expanded="' + (expanded ? 'true' : 'false') + '">' + (expanded ? '收起样例 ▴' : '展开样例标题 ▾') + '</button>' +
              '<button type="button" class="hrt-btn hrt-btn-link" data-p-jump="' + a.role + '">探索器查看 ' + a.n + ' 条 →</button>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('') : '<div class="hrt-empty-panel" style="grid-column:1/-1"><strong>当前筛选无匹配岗位卡</strong>请切换公司或职能筛选条件。</div>';

      elPersonas.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">05 · ROLE ARCHETYPES (30 CARDS)</span>' +
            '<h3>' + fmtInt(archetypes.length) + ' 张代表性岗位卡</h3>' +
            '<p class="hrt-mod-desc">涵盖 <b>' + techCardsCount + '</b> 张技术卡 + <b>' + nonTechCardsCount + '</b> 张非技术卡（五家代表样本覆盖 ' + fmtInt(records.filter(function(r){return r[ri.role] > 0;}).length) + ' 条，其余可在岗位明细中检索）。琥珀虚线提示 n&lt;30 小样本，蓝图斜纹提示 n&lt;10 仅看个例。</p>' +
          '</div>' +
        '</div>' +
        '<div class="hrt-persona-filters">' +
          '<div class="hrt-pill-group" role="group" aria-label="岗位卡公司快筛">' + coPills + '</div>' +
          '<div class="hrt-field" style="flex:0 0 185px"><label for="hrtPersonaFn" style="position:absolute;left:-9999px">职能筛选</label><select id="hrtPersonaFn" class="hrt-select">' + fnOpts + '</select></div>' +
          '<span style="font-size:12px;color:var(--hrt-ink-muted);margin-left:auto" class="hrt-num">当前显示 ' + list.length + ' / ' + archetypes.length + ' 张</span>' +
        '</div>' +
        '<div class="hrt-persona-grid">' + cardsHTML + '</div>';

      elPersonas.querySelectorAll('[data-p-co]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var v = btn.getAttribute('data-p-co');
          state.personaCompany = v === 'all' ? 'all' : Number(v);
          renderPersonas();
        });
      });
      var fnSel = elPersonas.querySelector('#hrtPersonaFn');
      if (fnSel) {
        fnSel.addEventListener('change', function () {
          var v = fnSel.value;
          state.personaFn = (v === 'all' || v === 'techCards' || v === 'nonTechCards') ? v : Number(v);
          renderPersonas();
        });
      }
      elPersonas.querySelectorAll('[data-p-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var rid = Number(btn.getAttribute('data-p-toggle'));
          state.personaExpanded[rid] = !state.personaExpanded[rid];
          renderPersonas();
        });
      });
      elPersonas.querySelectorAll('[data-p-jump]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          jumpToExplorer({ role: Number(btn.getAttribute('data-p-jump')) });
        });
      });
    }

    // ==================== ⑥ 1,935 条可交互岗位探索器 ====================
    function getFilteredRecords(withoutTrack) {
      var flt = withoutTrack ? Object.assign({}, state.expFilters, {track:'all'}) : state.expFilters;
      var q = (flt.q || '').trim().toLowerCase();
      var out = [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (flt.company !== 'all' && r[ri.company] !== flt.company) continue;
        if (flt.fn !== 'all' && r[ri.function] !== flt.fn) continue;
        if (flt.tech !== 'all' && r[ri.tech] !== flt.tech) continue;
        if (flt.line !== 'all' && r[ri.line] !== flt.line) continue;
        if (flt.city !== 'all' && r[ri.city] !== flt.city) continue;
        if (flt.exp !== 'all' && r[ri.exp] !== flt.exp) continue;
        if (flt.edu !== 'all' && r[ri.edu] !== flt.edu) continue;
        if (flt.role !== 'all' && r[ri.role] !== flt.role) continue;
        if (flt.scopeMode === 'official' && r[ri.scope] !== 1) continue;
        if (flt.scopeMode === 'main' && r[ri.scope] !== 1 && r[ri.scope] !== 2) continue;
        if (flt.scopeMode === 'cross' && r[ri.scope] !== 3) continue;
        if (flt.campus && r[ri.campus] !== 1) continue;
        if (flt.hasMonths && r[ri.months] == null) continue;
        if (flt.lineClear && r[ri.line] < 3) continue;
        if (flt.excludeUnknownLine && r[ri.line] === 0) continue;
        if (flt.crossOnly && r[ri.scope] !== 3) continue;
        if (q && recSearch[i].indexOf(q) < 0) continue;
        if (focus && !focus.matches(i, flt)) continue;
        out.push(r);
      }
      if (flt.sort === 'mid_desc' || flt.sort === 'mid_asc') {
        var dir = flt.sort === 'mid_desc' ? -1 : 1;
        out.sort(function (a, b) {
          var ma = a[ri.lo] != null && a[ri.hi] != null ? (a[ri.lo] + a[ri.hi]) / 2 : -1;
          var mb = b[ri.lo] != null && b[ri.hi] != null ? (b[ri.lo] + b[ri.hi]) / 2 : -1;
          if (ma < 0 && mb < 0) return a[ri.id] - b[ri.id];
          if (ma < 0) return 1;
          if (mb < 0) return -1;
          return (ma - mb) * dir || a[ri.id] - b[ri.id];
        });
      } else if (flt.sort === 'mo_desc') {
        out.sort(function (a, b) {
          var ma = a[ri.months] || 0;
          var mb = b[ri.months] || 0;
          return (mb - ma) || a[ri.id] - b[ri.id];
        });
      } else {
        out.sort(function (a, b) { return a[ri.id] - b[ri.id]; });
      }
      return out;
    }

    function countActiveFilters() {
      var flt = state.expFilters, n = 0;
      ['company', 'fn', 'tech', 'line', 'city', 'exp', 'edu', 'role', 'track', 'payKind', 'day'].forEach(function (k) {
        if (flt[k] !== 'all') n++;
      });
      if (flt.scopeMode !== 'all') n++;
      if ((flt.q || '').trim()) n++;
      ['campus', 'hasMonths', 'lineClear', 'excludeUnknownLine', 'crossOnly'].forEach(function (k) {
        if (flt[k]) n++;
      });
      return n;
    }

    function makeSelectOptions(arr, selected, skipZeroLabel, orderNames) {
      var indices = arr.map(function (_, i) { return i; });
      if (orderNames) {
        indices.sort(function (a, b) {
          var ia = orderNames.indexOf(arr[a]);
          var ib = orderNames.indexOf(arr[b]);
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
        });
      }
      return '<option value="all">全部</option>' + indices.map(function (idx) {
        var lbl = skipZeroLabel && idx === 0 ? arr[idx] : arr[idx];
        return '<option value="' + idx + '"' + (selected === idx ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('');
    }

    // 探索器静态外壳 + 局部重绘结果区（保证搜索框输入不丢焦点）
    var explorerBuilt = false;
    var qTimer = 0;

    function buildExplorerShell() {
      if (explorerBuilt) return;
      explorerBuilt = true;
      elExplorer.innerHTML =
        '<div class="hrt-mod-head">' +
          '<div class="hrt-mod-titlewrap">' +
            '<span class="hrt-mod-kicker">06 · INTERACTIVE LISTING EXPLORER</span>' +
            '<h3>' + fmtInt(records.length) + ' 条可交互岗位探索器</h3>' +
            '<p class="hrt-mod-desc">所有筛选与统计汇总均基于原始挂牌记录实时重算。仅包含公开标题、条件与分析标签，零外链 URL、零个人联系方式。</p>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="hrt-btn hrt-exp-toggle-btn" id="hrtExpToggle" aria-expanded="false"><span>筛选条件（7 维 + 快捷芯片）</span><span id="hrtExpToggleMeta">展开 ▾</span></button>' +
        '<div class="hrt-exp-filters is-collapsed" id="hrtExpFilters">' +
          '<div class="hrt-select-grid">' +
            '<div class="hrt-field"><label for="hrtFCo">公司</label><select id="hrtFCo" class="hrt-select" data-flt="company"></select></div>' +
            '<div class="hrt-field"><label for="hrtFFn">一级职能</label><select id="hrtFFn" class="hrt-select" data-flt="fn"></select></div>' +
            '<div class="hrt-field"><label for="hrtFTech">技术专业域</label><select id="hrtFTech" class="hrt-select" data-flt="tech"></select></div>' +
            '<div class="hrt-field"><label for="hrtFLine">推断业务线</label><select id="hrtFLine" class="hrt-select" data-flt="line"></select></div>' +
            '<div class="hrt-field"><label for="hrtFCity">城市</label><select id="hrtFCity" class="hrt-select" data-flt="city"></select></div>' +
            '<div class="hrt-field"><label for="hrtFExp">经验要求</label><select id="hrtFExp" class="hrt-select" data-flt="exp"></select></div>' +
            '<div class="hrt-field"><label for="hrtFEdu">学历要求</label><select id="hrtFEdu" class="hrt-select" data-flt="edu"></select></div>' +
            '<div class="hrt-field"><label for="hrtFQ">标题 / 商圈关键词搜索</label><input id="hrtFQ" class="hrt-input" type="search" placeholder="如：嵌入式、服务器、西乡…" autocomplete="off"></div>' +
          '</div>' +
          '<div class="hrt-exp-chips-row">' +
            '<div class="hrt-pill-group" role="group" aria-label="快捷筛选芯片">' +
              '<button type="button" class="hrt-pill" data-chip="campus" aria-pressed="false">校招应届 ' + fmtInt(totals.campus) + '</button>' +
              '<button type="button" class="hrt-pill" data-chip="hasMonths" aria-pressed="false">有薪数 ' + fmtInt(totals.annual) + '</button>' +
              '<button type="button" class="hrt-pill" data-chip="lineClear" aria-pressed="false">业务方向明确</button>' +
              '<button type="button" class="hrt-pill" data-chip="excludeUnknownLine" aria-pressed="false">排除未指明</button>' +
              '<button type="button" class="hrt-pill" data-chip="crossOnly" aria-pressed="false">跨板块线索 ' + fmtInt(totals.cross) + '</button>' +
            '</div>' +
            '<div class="hrt-controls">' +
              '<select id="hrtFSort" class="hrt-select" aria-label="排序方式" style="width:auto;min-width:128px">' +
                '<option value="id_asc">默认：原表序号</option>' +
                '<option value="mid_desc">月薪中点 ↓</option>' +
                '<option value="mid_asc">月薪中点 ↑</option>' +
                '<option value="mo_desc">薪数倍率 ↓</option>' +
              '</select>' +
              '<button type="button" class="hrt-btn" id="hrtClearAll">清空筛选</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div id="hrtActiveTags" class="hrt-active-tags" hidden></div>' +
        '<div id="hrtExpSummary" class="hrt-summary-bar" aria-live="polite"></div>' +
        '<div id="hrtExpBody"></div>' +
        '<div id="hrtExpPager" class="hrt-pager"></div>';

      // 绑定事件
      var toggleBtn = elExplorer.querySelector('#hrtExpToggle');
      toggleBtn.addEventListener('click', function () {
        state.expOpenMobile = !state.expOpenMobile;
        syncExplorerControls();
      });

      elExplorer.querySelectorAll('[data-flt]').forEach(function (sel) {
        sel.addEventListener('change', function () {
          var key = sel.getAttribute('data-flt');
          state.expFilters[key] = sel.value === 'all' ? 'all' : Number(sel.value);
          state.expPage = 1;
          renderExplorerResults();
        });
      });

      var qInput = elExplorer.querySelector('#hrtFQ');
      qInput.addEventListener('input', function () {
        if (qTimer) clearTimeout(qTimer);
        qTimer = setTimeout(function () {
          state.expFilters.q = qInput.value;
          state.expPage = 1;
          renderExplorerResults();
        }, 110);
      });

      elExplorer.querySelectorAll('[data-chip]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var k = btn.getAttribute('data-chip');
          state.expFilters[k] = !state.expFilters[k];
          state.expPage = 1;
          renderExplorer();
        });
      });

      elExplorer.querySelector('#hrtFSort').addEventListener('change', function (ev) {
        state.expFilters.sort = ev.target.value;
        state.expPage = 1;
        renderExplorerResults();
      });

      elExplorer.querySelector('#hrtClearAll').addEventListener('click', function () {
        resetExplorerFiltersSilent();
        renderExplorer();
      });
    }

    function syncExplorerControls() {
      var flt = state.expFilters;
      var activeCount = countActiveFilters();
      var filtersBox = elExplorer.querySelector('#hrtExpFilters');
      var toggleBtn = elExplorer.querySelector('#hrtExpToggle');
      var toggleMeta = elExplorer.querySelector('#hrtExpToggleMeta');
      if (filtersBox && toggleBtn && toggleMeta) {
        filtersBox.classList.toggle('is-collapsed', !state.expOpenMobile);
        toggleBtn.setAttribute('aria-expanded', state.expOpenMobile ? 'true' : 'false');
        toggleMeta.textContent = (state.expOpenMobile ? '收起 ▴' : '展开 ▾') + (activeCount ? ' · 已选 ' + activeCount : '');
      }

      elExplorer.querySelector('#hrtFCo').innerHTML = makeSelectOptions(coDict, flt.company);
      elExplorer.querySelector('#hrtFFn').innerHTML = makeSelectOptions(fnDict, flt.fn);
      elExplorer.querySelector('#hrtFTech').innerHTML = makeSelectOptions(techDict, flt.tech);
      elExplorer.querySelector('#hrtFLine').innerHTML = makeSelectOptions(lineDict, flt.line);
      elExplorer.querySelector('#hrtFCity').innerHTML = makeSelectOptions(cityDict, flt.city);
      elExplorer.querySelector('#hrtFExp').innerHTML = makeSelectOptions(expDict, flt.exp, false, EXP_ORDER);
      elExplorer.querySelector('#hrtFEdu').innerHTML = makeSelectOptions(eduDict, flt.edu, false, EDU_ORDER);

      var qEl = elExplorer.querySelector('#hrtFQ');
      if (document.activeElement !== qEl && qEl.value !== flt.q) qEl.value = flt.q;
      elExplorer.querySelector('#hrtFSort').value = flt.sort;

      elExplorer.querySelectorAll('[data-chip]').forEach(function (btn) {
        var k = btn.getAttribute('data-chip');
        btn.setAttribute('aria-pressed', flt[k] ? 'true' : 'false');
      });
    }

    function jobButton(r, cls) {
      var label = esc(titleDict[r[ri.title]] || '');
      return focus ? '<button type="button" class="bp-job ' + cls + '" data-bp-id="' + r[ri.id] + '">' + label + '</button>'
        : '<span class="' + cls + '">' + label + '</span>';
    }

    function renderExplorerResults() {
      var flt = state.expFilters;
      var activeCount = countActiveFilters();

      // 可移除上下文标签（来自热力图/岗位卡跳转）
      var tagsBox = elExplorer.querySelector('#hrtActiveTags');
      var tags = [];
      if (flt.scopeMode !== 'all') {
        var scLbl = flt.scopeMode === 'official' ? '仅平台官方技术' : (flt.scopeMode === 'main' ? '主表技术（含推断）' : '跨板块研发线索');
        tags.push({ key: 'scopeMode', label: '范围：' + scLbl });
      }
      if (flt.role !== 'all') {
        tags.push({ key: 'role', label: '岗位卡：' + (roleDict[flt.role] || flt.role) });
      }
      if (tags.length) {
        tagsBox.hidden = false;
        tagsBox.innerHTML = tags.map(function (t) {
          return '<button type="button" class="hrt-active-tag" data-rm-tag="' + t.key + '">' + esc(t.label) + ' ×</button>';
        }).join('');
        tagsBox.querySelectorAll('[data-rm-tag]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            state.expFilters[btn.getAttribute('data-rm-tag')] = 'all';
            state.expPage = 1;
            renderExplorer();
          });
        });
      } else {
        tagsBox.hidden = true;
        tagsBox.innerHTML = '';
      }

      var clearBtn = elExplorer.querySelector('#hrtClearAll');
      if (clearBtn) {
        clearBtn.disabled = activeCount === 0;
        clearBtn.textContent = activeCount > 0 ? ('清空筛选 (' + activeCount + ')') : '清空筛选';
      }
      var toggleMeta = elExplorer.querySelector('#hrtExpToggleMeta');
      if (toggleMeta) {
        toggleMeta.textContent = (state.expOpenMobile ? '收起 ▴' : '展开 ▾') + (activeCount ? ' · 已选 ' + activeCount : '');
      }

      var matched = getFilteredRecords();
      var st = computeStats(matched);
      var totalPages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
      if (state.expPage > totalPages) state.expPage = totalPages;
      if (state.expPage < 1) state.expPage = 1;
      var start = (state.expPage - 1) * PAGE_SIZE;
      var pageRows = matched.slice(start, start + PAGE_SIZE);

      // 动态汇总条
      var sumEl = elExplorer.querySelector('#hrtExpSummary');
      var warnBadge = (st.n > 0 && st.n < 30) ? ' ' + sampleBadgeHTML(st.n) : '';
      sumEl.innerHTML =
        '<span class="hrt-sum-item">命中 <strong>' + fmtInt(st.n) + '</strong> 条<small>占 ' + fmtPct(st.n, records.length) + '</small>' + warnBadge + '</span>' +
        '<span class="hrt-sum-item">中位月薪中点 <strong>' + (st.midP50 != null ? fmtNum(st.midP50, 1) + 'K' : '—') + '</strong><small>月薪 n=' + fmtInt(st.monthly) + (st.hourly ? ' · 含时薪 ' + st.hourly : '') + '</small></span>' +
        '<span class="hrt-sum-item">均起–顶薪 <strong>' + (st.loMean != null ? fmtNum(st.loMean, 2) + '–' + fmtNum(st.hiMean, 2) + 'K' : '—') + '</strong></span>' +
        '<span class="hrt-sum-item">估算年薪中位 <strong>' + (st.annMidP50 != null ? fmtNum(st.annMidP50, 2) + '万' : '—') + '</strong><small>' + (st.annualN > 0 ? 'n=' + fmtInt(st.annualN) : '无标薪数') + '</small></span>' +
        '<span class="hrt-sum-item">应届 <strong>' + fmtInt(st.campus) + '</strong></span>';

      if (focus) focus.draw(matched, flt);
      // 结果主体（桌面宽表 + 手机双行卡）
      var bodyEl = elExplorer.querySelector('#hrtExpBody');
      if (!pageRows.length) {
        bodyEl.innerHTML = '<div class="hrt-empty-panel"><strong>没有符合条件的挂牌记录</strong>可放宽关键词或筛选维度后重试。<div style="margin-top:10px"><button type="button" class="hrt-btn hrt-btn-link" id="hrtEmptyReset">清空全部筛选</button></div></div>';
        var er = bodyEl.querySelector('#hrtEmptyReset');
        if (er) er.addEventListener('click', function () { resetExplorerFiltersSilent(); renderExplorer(); });
        elExplorer.querySelector('#hrtExpPager').innerHTML = '';
        return;
      }

      var tableRows = pageRows.map(function (r) {
        var sal = formatSalaryShort(r);
        var sc = r[ri.scope];
        var srcBadge = r[ri.source] === 0
          ? '<span class="hrt-badge hrt-badge-official">官方</span>'
          : '<span class="hrt-badge hrt-badge-inferred">推断</span>';
        var extraBadges = '';
        if (r[ri.campus] === 1) extraBadges += '<span class="hrt-badge">应届</span>';
        if (sc === 3) extraBadges += '<span class="hrt-badge hrt-badge-cross">跨线线索</span>';
        if (r[ri.dup] > 1) extraBadges += '<span class="hrt-badge hrt-badge-dup">同字段×' + r[ri.dup] + '</span>';

        var techStr = r[ri.tech] > 0 ? techDict[r[ri.tech]] : '—';
        var lineIdx = r[ri.line];
        var evInfo = lineEvidence(r[ri.company], lineIdx);
        var cityStr = (cityDict[r[ri.city]] || '').replace(/市$/, '');
        var areaStr = areaDict[r[ri.area]] || '';
        var showArea = areaStr && areaStr !== '页面未显示' && areaStr !== '未显示';

        return '<tr>' +
          '<td class="hrt-mono" style="color:var(--hrt-ink-muted)">#' + r[ri.id] + '</td>' +
          '<td><strong style="color:var(--ink-1)">' + esc(coDict[r[ri.company]] || '') + '</strong></td>' +
          '<td>' + jobButton(r, 'hrt-job-title') + (extraBadges ? '<div class="hrt-job-sub">' + extraBadges + '</div>' : '') + '</td>' +
          '<td><div>' + esc(fnDict[r[ri.function]] || '') + '</div><div style="margin-top:2px">' + srcBadge + ' <span style="font-size:10.8px;color:var(--hrt-ink-muted)">' + esc(boardDict[r[ri.board]] || '') + '</span></div></td>' +
          '<td><div>' + esc(techStr) + '</div><div style="margin-top:2px;display:flex;flex-wrap:wrap;gap:3px;align-items:center"><span style="font-size:11px">' + esc(lineDict[lineIdx] || '') + '</span>' + (lineIdx > 0 ? evBadgeHTML(evInfo.ev, evInfo.pages) : '') + '</div></td>' +
          '<td style="white-space:nowrap">' + esc(expDict[r[ri.exp]] || '') + '<br><span style="color:var(--hrt-ink-muted)">' + esc(eduDict[r[ri.edu]] || '') + '</span></td>' +
          '<td class="hrt-sal-cell"><strong>' + esc(sal.main) + '</strong><small>' + esc(sal.sub) + '</small></td>' +
          '<td>' + esc(cityStr) + (showArea ? '<br><span style="font-size:11px;color:var(--hrt-ink-muted)">' + esc(areaStr) + '</span>' : '') + '</td>' +
        '</tr>';
      }).join('');

      var mobileCards = pageRows.map(function (r) {
        var sal = formatSalaryShort(r);
        var cityStr = (cityDict[r[ri.city]] || '').replace(/市$/, '');
        var areaStr = areaDict[r[ri.area]] || '';
        var showArea = areaStr && areaStr !== '页面未显示' && areaStr !== '未显示';
        var techPart = r[ri.tech] > 0 ? ' · ' + techDict[r[ri.tech]] : '';
        var linePart = r[ri.line] > 0 ? ' · ' + lineDict[r[ri.line]] : '';
        var extra = (r[ri.campus] === 1 ? ' · <span class="hrt-badge">应届</span>' : '') +
          (r[ri.scope] === 3 ? ' <span class="hrt-badge hrt-badge-cross">跨线</span>' : '') +
          (r[ri.dup] > 1 ? ' <span class="hrt-badge hrt-badge-dup">×' + r[ri.dup] + '</span>' : '');
        return '<article class="hrt-mcard">' +
          '<div class="hrt-mcard-l1">' +
            jobButton(r, 'hrt-mcard-title') +
            '<span class="hrt-mcard-sal">' + esc(sal.main) + (sal.sub ? '<small>' + esc(r[ri.hlo] != null ? '时薪' : (r[ri.months] != null ? r[ri.months] + '薪' : '未标薪数')) + '</small>' : '') + '</span>' +
          '</div>' +
          '<div class="hrt-mcard-l2">' +
            '<span><b>' + esc(coDict[r[ri.company]] || '') + '</b></span>' +
            '<span>· ' + esc(fnDict[r[ri.function]] || '') + esc(techPart) + esc(linePart) + '</span>' +
            '<span>· ' + esc(expDict[r[ri.exp]] || '') + '/' + esc(eduDict[r[ri.edu]] || '') + '</span>' +
            '<span>· ' + esc(cityStr + (showArea ? ' ' + areaStr : '')) + '</span>' +
            '<span class="hrt-mono" style="color:var(--hrt-ink-muted)">#' + r[ri.id] + '</span>' +
            extra +
          '</div>' +
        '</article>';
      }).join('');

      bodyEl.innerHTML =
        '<div class="hrt-table-wrap"><table class="hrt-table" aria-label="同业招聘岗位明细">' +
          '<thead><tr><th>序号</th><th>公司</th><th>岗位标题</th><th>职能 / 来源</th><th>专业域 / 推断业务线</th><th>经验 / 学历</th><th>月薪 / 薪数</th><th>城市 / 商圈</th></tr></thead>' +
          '<tbody>' + tableRows + '</tbody>' +
        '</table></div>' +
        '<div class="hrt-mobile-list" aria-label="同业招聘岗位卡片列表">' + mobileCards + '</div>';

      // 分页条（20 条/页）
      var pagerEl = elExplorer.querySelector('#hrtExpPager');
      var endIdx = Math.min(start + PAGE_SIZE, matched.length);
      pagerEl.innerHTML =
        '<span>显示第 <b class="hrt-num">' + fmtInt(start + 1) + '–' + fmtInt(endIdx) + '</b> 条 / 共 <b class="hrt-num">' + fmtInt(matched.length) + '</b> 条（每页 ' + PAGE_SIZE + ' 条）</span>' +
        '<div class="hrt-pager-controls">' +
          '<button type="button" class="hrt-btn" data-pg="1"' + (state.expPage <= 1 ? ' disabled' : '') + '>首页</button>' +
          '<button type="button" class="hrt-btn" data-pg="' + (state.expPage - 1) + '"' + (state.expPage <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
          '<span class="hrt-pager-info">' + state.expPage + ' / ' + totalPages + '</span>' +
          '<button type="button" class="hrt-btn" data-pg="' + (state.expPage + 1) + '"' + (state.expPage >= totalPages ? ' disabled' : '') + '>下一页 →</button>' +
          '<button type="button" class="hrt-btn" data-pg="' + totalPages + '"' + (state.expPage >= totalPages ? ' disabled' : '') + '>末页</button>' +
        '</div>';
      pagerEl.querySelectorAll('[data-pg]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var next = Number(btn.getAttribute('data-pg'));
          if (next >= 1 && next <= totalPages && next !== state.expPage) {
            state.expPage = next;
            renderExplorerResults();
          }
        });
      });
    }

    function renderExplorer() {
      buildExplorerShell();
      syncExplorerControls();
      renderExplorerResults();
    }

    // 保留原探索器、技术矩阵和岗位卡共用的筛选状态，表格与重点岗位按同一组行号重算。
    elExplorer.addEventListener('dns:boss-bind', function (event) {
      if (focus || !window.DNSBossFocus || !event.detail.payload.bossWatch) return;
      focus = window.DNSBossFocus.mount(event.detail, elExplorer, hr, {
        get: function () { return state.expFilters; },
        withoutTrack: function () { return getFilteredRecords(true); },
        apply: function (patch, reset) {
          if (reset) resetExplorerFiltersSilent();
          Object.assign(state.expFilters, patch);
          state.expPage = 1;
          renderExplorer();
        },
        jump: jumpToExplorer
      });
      renderExplorer();
    });
    // 首次渲染全部 6 大模块
    renderOverview();
    renderFunctions();
    renderTechMatrix();
    renderCharts();
    renderPersonas();
    renderExplorer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
