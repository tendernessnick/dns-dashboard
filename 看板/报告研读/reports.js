/* 看板/报告研读/reports.js
 * DNS 上市公司财报与人员结构研读模块
 * 挂载接口：window.DNSReports.mount(root, { page, reports, initial }) / unmount(root)
 *  - page: 'index' | 'marketing' | 'product' | 'design' | 'hr'（默认 'index'）
 *  - reports: 同业报告.json 的 reports 数组（绝不硬编码单次观察结论或公司名）
 *  - initial: 'finance' | 'staff'（默认 'finance'，用户可在两模式间自由切换）
 * 约束：
 *  - 零自动挂载、幂等、纯 DOM textContent 防 XSS、全 [data-dns-reports] 作用域
 *  - 零外部依赖、零网络请求、兼容 HTML 内联（无闭合脚本标签字面量）
 *  - 仅在浏览器本地保存非敏感视图偏好（tab/期数/单位/选中公司），支持 JSON 存档导入导出
 *  - 绝不把 2025 年报与 2026 半年报直接连线算增长，绝不跨期拼人效
 *  - 绝不读取招聘数据（无 DDATA / _hrTalent / P83 / P266–P269 引用）
 *  - 严禁将分部毛利润当净利润贡献；严禁提供买卖建议
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0-20261227';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var VALID_PAGES = { index: '战略', marketing: '市场', product: '产品', design: '设计', hr: '人力' };
  var VALID_MODES = [
    { key: 'finance', label: '财报研读' },
    { key: 'staff', label: '人员结构' }
  ];
  var VALID_MODE_MAP = { finance: true, staff: true };
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null;

  var FINANCE_METRICS = [
    { key: 'revenue', label: '营业收入', unitKind: 'money', desc: '报告期合并营业收入' },
    { key: 'profit', label: '归母净利润', unitKind: 'money', desc: '归属于上市公司股东的净利润' },
    { key: 'core', label: '扣非净利润', unitKind: 'money', desc: '扣除非经常性损益后的归母净利润' },
    { key: 'cash', label: '经营现金流', unitKind: 'money', desc: '经营活动产生的现金流量净额' },
    { key: 'netMargin', label: '归母净利率', unitKind: 'pct', desc: '归母净利润 ÷ 营业收入 × 100%（仅营收 > 0 计算）' }
  ];

  var STAFF_DIMS = [
    { key: 'roles', label: '专业构成' },
    { key: 'education', label: '学历结构' },
    { key: 'efficiency', label: '期末估算人效' }
  ];

  var ROLE_ORDER = ['生产人员', '销售人员', '技术人员', '财务人员', '行政人员', '采购人员'];
  var ROLE_COLORS = {
    '生产人员': 'var(--rep-c-6)',
    '销售人员': 'var(--rep-c-4)',
    '技术人员': 'var(--rep-c-2)',
    '财务人员': 'var(--rep-c-3)',
    '行政人员': 'var(--rep-c-7)',
    '采购人员': 'var(--rep-c-5)'
  };
  var EXTRA_PALETTE = ['var(--rep-c-1)', 'var(--rep-c-2)', 'var(--rep-c-3)', 'var(--rep-c-4)', 'var(--rep-c-5)', 'var(--rep-c-7)', 'var(--rep-c-6)'];

  var EDU_TIERS = [
    { key: 'masterPlus', label: '硕士及以上', color: 'var(--rep-c-3)' },
    { key: 'bachelor', label: '本科', color: 'var(--rep-c-2)' },
    { key: 'college', label: '大专/专科', color: 'var(--rep-c-4)' },
    { key: 'belowCollege', label: '高中/中专及以下/其他', color: 'var(--rep-c-6)' },
    { key: 'collegeOrBelow', label: '大专及以下（未细分）', color: 'var(--rep-c-5)' }
  ];

  var REGION_COLORS = ['var(--rep-c-2)', 'var(--rep-c-1)', 'var(--rep-c-4)', 'var(--rep-c-3)', 'var(--rep-c-5)', 'var(--rep-c-6)'];

  /* ==================== 纯工具函数 ==================== */
  function hasOwn(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isFiniteNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function safeStr(v) {
    return v === null || v === undefined ? '' : String(v).trim();
  }

  function isSafeHttpUrl(url) {
    var s = safeStr(url);
    return /^https?:\/\/[^\s"'<>]+$/i.test(s);
  }

  function buildPdfHref(source, page) {
    if (!isSafeHttpUrl(source)) return '';
    var base = safeStr(source).split('#')[0];
    var p = parseInt(page, 10);
    if (isFinite(p) && p > 0) return base + '#page=' + p;
    return base;
  }

  function fmtNum(n, digits) {
    if (!isFiniteNum(n)) return '—';
    var d = typeof digits === 'number' ? digits : 2;
    var fixed = n.toFixed(d);
    if (fixed === '-0' || /^-(0\.0+)$/.test(fixed)) fixed = fixed.slice(1);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function fmtSignedNum(n, digits) {
    if (!isFiniteNum(n)) return '—';
    var d = typeof digits === 'number' ? digits : 2;
    if (Math.abs(n) < Math.pow(10, -d) / 2) return fmtNum(0, d);
    return (n > 0 ? '+' : '') + fmtNum(n, d);
  }

  function fmtMoney(n, unit) {
    if (!isFiniteNum(n)) return '—';
    if (unit === 'wan') return fmtNum(n / 1e4, 2) + ' 万元';
    return fmtNum(n / 1e8, 2) + ' 亿元';
  }

  function fmtMoneyShort(n, unit) {
    if (!isFiniteNum(n)) return '—';
    if (unit === 'wan') return fmtNum(n / 1e4, 0) + '万';
    return fmtNum(n / 1e8, 2) + '亿';
  }

  function fmtPct(n, digits) {
    if (!isFiniteNum(n)) return '—';
    return fmtNum(n, typeof digits === 'number' ? digits : 2) + '%';
  }

  function fmtSignedPct(n, digits) {
    if (!isFiniteNum(n)) return '—';
    return fmtSignedNum(n, typeof digits === 'number' ? digits : 2) + '%';
  }

  function fmtSignedPP(n, digits) {
    if (!isFiniteNum(n)) return '—';
    return fmtSignedNum(n, typeof digits === 'number' ? digits : 2) + 'pp';
  }

  function fmtCount(n) {
    if (!isFiniteNum(n)) return '—';
    return fmtNum(Math.round(n), 0);
  }

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return isFinite(v) ? String(v) : '';
    var s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function triggerDownload(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(url);
      }, 250);
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k];
        if (val === null || val === undefined || val === false) return;
        if (k === 'className') node.className = val;
        else if (k === 'style' && typeof val === 'object') {
          Object.keys(val).forEach(function (sk) { node.style[sk] = val[sk]; });
        } else if (k === 'text') node.textContent = val;
        else if (k === 'open' && tag === 'details') { if (val) node.open = true; }
        else if (k.indexOf('on') === 0 && typeof val === 'function') node.addEventListener(k.slice(2).toLowerCase(), val);
        else node.setAttribute(k, val === true ? '' : String(val));
      });
    }
    if (children !== null && children !== undefined) {
      if (Array.isArray(children)) {
        children.forEach(function (c) {
          if (c === null || c === undefined || c === false) return;
          node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
        });
      } else {
        node.appendChild(typeof children === 'string' || typeof children === 'number' ? document.createTextNode(String(children)) : children);
      }
    }
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k];
        if (val !== null && val !== undefined) node.setAttribute(k, String(val));
      });
    }
    return node;
  }

  function makeLink(href, text, title) {
    if (!href) return el('span', { className: 'dns-rep-mono' }, text);
    return el('a', {
      className: 'dns-rep-link',
      href: href,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: title || ''
    }, text);
  }

  /* ==================== 数据校验与动态分析引擎 ==================== */
  function isValidMetricPair(obj) {
    return obj && typeof obj === 'object' && isFiniteNum(obj.current);
  }

  function normalizeDataset(rawReports) {
    if (!Array.isArray(rawReports)) {
      return { ok: false, reason: 'invalid_reports_type', message: '输入 reports 不是数组，无法渲染报告研读模块。', valid: [], rejected: [] };
    }
    if (rawReports.length === 0) {
      return { ok: false, reason: 'empty_reports', message: '未提供任何报告记录（reports 为空）。', valid: [], rejected: [] };
    }
    var valid = [];
    var rejected = [];
    rawReports.forEach(function (r, idx) {
      if (!r || typeof r !== 'object') {
        rejected.push({ index: idx, reason: '记录不是对象' });
        return;
      }
      var company = safeStr(r.company);
      var term = safeStr(r.term);
      if (!company || !term) {
        rejected.push({ index: idx, reason: '缺少 company 或 term' });
        return;
      }
      if (!r.key || typeof r.key !== 'object' || !isValidMetricPair(r.key.revenue) || !isValidMetricPair(r.key.profit)) {
        rejected.push({ index: idx, company: company, term: term, reason: '缺少有效 key.revenue 或 key.profit 数值' });
        return;
      }
      if (r.products !== undefined && r.products !== null && !Array.isArray(r.products)) {
        rejected.push({ index: idx, company: company, term: term, reason: 'products 字段不是数组' });
        return;
      }
      if (r.regions !== undefined && r.regions !== null && !Array.isArray(r.regions)) {
        rejected.push({ index: idx, company: company, term: term, reason: 'regions 字段不是数组' });
        return;
      }
      if (Array.isArray(r.products) && r.products.some(function (p) { return !p || typeof p !== 'object' || Array.isArray(p); })) {
        rejected.push({ index: idx, company: company, term: term, reason: 'products 存在非对象/空元素' });
        return;
      }
      if (Array.isArray(r.regions) && r.regions.some(function (rg) { return !rg || typeof rg !== 'object' || Array.isArray(rg); })) {
        rejected.push({ index: idx, company: company, term: term, reason: 'regions 存在非对象/空元素' });
        return;
      }
      valid.push(r);
    });
    if (valid.length === 0) {
      return { ok: false, reason: 'no_valid_reports', message: '全部 ' + rawReports.length + ' 条记录均未通过结构校验，请检查 company / term / key 字段。', valid: [], rejected: rejected };
    }
    return { ok: true, valid: valid, rejected: rejected };
  }

  function getUniqueTerms(reports) {
    var seen = {};
    var out = [];
    reports.forEach(function (r) {
      var t = safeStr(r.term);
      if (!seen[t]) {
        seen[t] = true;
        out.push(t);
      }
    });
    out.sort(function (a, b) {
      var ya = parseInt((a.match(/(\d{4})/) || [])[1] || '0', 10);
      var yb = parseInt((b.match(/(\d{4})/) || [])[1] || '0', 10);
      if (ya !== yb) return yb - ya;
      return b.localeCompare(a, 'zh-CN');
    });
    return out;
  }

  function classifyYoY(pair, refRevenuePrev) {
    if (!pair || !isFiniteNum(pair.current)) return { yoy: null, flags: [], warnText: '' };
    var prev = isFiniteNum(pair.previous) ? pair.previous : null;
    var yoy = isFiniteNum(pair.yoy) ? pair.yoy : null;
    var flags = [];
    var notes = [];
    if (prev === null) {
      flags.push('无同期');
      return { yoy: yoy, flags: flags, warnText: '缺少上年同期值，无法独立复算同比。' };
    }
    if (prev === 0) {
      flags.push('零基数');
      notes.push('上年同期为零，同比百分比无意义。');
    } else if (prev < 0) {
      flags.push('负基数');
      notes.push('上年同期为负（' + fmtNum(prev / 1e8, 2) + '亿），正百分比可能源自减亏或转正。');
    }
    if (prev !== 0 && pair.current * prev < 0) {
      flags.push(pair.current > 0 ? '负转正' : '正转负');
      notes.push(pair.current > 0 ? '本期由负转正，同比易被基数放大。' : '本期由正转负，需关注亏损或流出原因。');
    }
    if (prev > 0 && isFiniteNum(refRevenuePrev) && refRevenuePrev > 0 && Math.abs(prev) / refRevenuePrev < 0.01) {
      flags.push('小分母');
      notes.push('上年同期占同期营收不足 1%，同比极易大幅波动。');
    } else if (yoy !== null && Math.abs(yoy) >= 300 && flags.indexOf('负基数') === -1) {
      flags.push('极值波动');
      notes.push('同比波动超过 ±300%，建议结合绝对额变化解读。');
    }
    return { yoy: yoy, flags: flags, warnText: notes.join(' ') };
  }

  function analyzeReport(r) {
    var k = r.key || {};
    var rev = k.revenue || {};
    var pro = k.profit || {};
    var core = k.core || null;
    var cash = k.cash || null;

    var revPrev = isFiniteNum(rev.previous) ? rev.previous : null;
    var netMargin = isFiniteNum(rev.current) && rev.current > 0 && isFiniteNum(pro.current)
      ? (pro.current / rev.current) * 100
      : null;
    var prevNetMargin = isFiniteNum(rev.previous) && rev.previous > 0 && isFiniteNum(pro.previous)
      ? (pro.previous / rev.previous) * 100
      : null;
    var netMarginPP = (netMargin !== null && prevNetMargin !== null) ? (netMargin - prevNetMargin) : null;

    var revMeta = classifyYoY(rev, revPrev);
    var proMeta = classifyYoY(pro, revPrev);
    var coreMeta = core ? classifyYoY(core, revPrev) : { yoy: null, flags: ['未披露'], warnText: '' };
    var cashMeta = cash ? classifyYoY(cash, revPrev) : { yoy: null, flags: ['未披露'], warnText: '' };

    // 1. 现金与利润背离
    var cashGap = (cash && isFiniteNum(cash.current) && isFiniteNum(pro.current)) ? (cash.current - pro.current) : null;
    var cashToProfit = (cash && isFiniteNum(cash.current) && isFiniteNum(pro.current) && pro.current > 0)
      ? (cash.current / pro.current)
      : null;
    var cashState = 'neutral';
    var cashTag = '未披露';
    var cashNote = '缺少经营现金流数据。';
    if (cash && isFiniteNum(cash.current) && isFiniteNum(pro.current)) {
      if (pro.current <= 0) {
        cashState = cash.current >= 0 ? 'warn' : 'neg';
        cashTag = cash.current >= 0 ? '亏但现金正' : '双负承压';
        cashNote = '归母净利润 ≤ 0，不计算净现比；需结合绝对差额与营运资金变动看。';
      } else if (cash.current < 0) {
        cashState = 'neg';
        cashTag = '现金背离';
        cashNote = '账面盈利但经营现金流为负，需核查存货备货、应收账款或大额预付。';
      } else if (cashToProfit < 0.6) {
        cashState = 'warn';
        cashTag = '现金偏弱';
        cashNote = '净现比低于 0.60x，盈利转化为现金的比例偏低。';
      } else if (cashToProfit > 1.5) {
        cashState = 'pos';
        cashTag = '现金强于利润';
        cashNote = '净现比高于 1.50x，回款良好或存在应付/预收周期拉长贡献。';
      } else {
        cashState = 'pos';
        cashTag = '现金匹配';
        cashNote = '经营现金流与归母净利润基本匹配（0.60x–1.50x）。';
      }
    }

    // 2. 非经常性损益差额
    var nonCoreGap = (core && isFiniteNum(core.current) && isFiniteNum(pro.current)) ? (pro.current - core.current) : null;
    var nonCoreRatio = (nonCoreGap !== null && isFiniteNum(pro.current) && pro.current > 0)
      ? (nonCoreGap / pro.current) * 100
      : null;
    var nonCoreSmallBase = isFiniteNum(pro.current) && isFiniteNum(rev.current) && rev.current > 0 && Math.abs(pro.current) / rev.current < 0.005;
    var nonCoreState = 'neutral';
    var nonCoreTag = '未披露';
    var nonCoreNote = '缺少扣非净利润数据。';
    if (nonCoreGap !== null) {
      if (nonCoreSmallBase) {
        nonCoreState = 'warn';
        nonCoreTag = '微利慎看占比';
        nonCoreNote = '归母净利润占营收不足 0.5%，小分母会放大非经常占比，优先看绝对差额。';
      } else if (pro.current > 0 && core.current <= 0) {
        nonCoreState = 'neg';
        nonCoreTag = '主业扣非亏';
        nonCoreNote = '归母为正但扣非为负，当期盈利主要依赖非经常性收益。';
      } else if (nonCoreRatio !== null && Math.abs(nonCoreRatio) >= 20) {
        nonCoreState = 'warn';
        nonCoreTag = '非经常差异大';
        nonCoreNote = '非经常性损益占归母达 ' + fmtSignedPct(nonCoreRatio, 1) + '，需区分政府补助、公允价值变动或汇兑等。';
      } else if (pro.current <= 0) {
        nonCoreState = 'neg';
        nonCoreTag = '双亏待查';
        nonCoreNote = '归母与扣非口径均为负或微利，不计算占比，直接比较差额绝对值。';
      } else {
        nonCoreState = 'pos';
        nonCoreTag = '差异可控';
        nonCoreNote = '扣非与归母接近，主业盈利占主导。';
      }
    }

    // 3. 增收与利润匹配
    var scissorPP = (isFiniteNum(rev.yoy) && isFiniteNum(pro.yoy)) ? (pro.yoy - rev.yoy) : null;
    var matchState = 'neutral';
    var matchTag = '不可比';
    var matchNote = '缺少营收或归母同比。';
    if (isFiniteNum(rev.yoy) && isFiniteNum(pro.yoy)) {
      if (rev.yoy > 0 && pro.current <= 0 && isFiniteNum(pro.previous) && pro.previous > 0) {
        matchState = 'neg';
        matchTag = '增收转亏';
        matchNote = '营收增长但归母由盈转亏，须结合毛利率滑坡、费用前置或减值分析。';
      } else if (rev.yoy > 0 && pro.yoy < 0) {
        matchState = 'warn';
        matchTag = '增收不增利';
        matchNote = '营收增长而归母下滑，增速剪刀差 ' + fmtSignedPP(scissorPP, 2) + '。';
      } else if (rev.yoy > 0 && pro.yoy >= 0) {
        if (scissorPP !== null && scissorPP < -10) {
          matchState = 'warn';
          matchTag = '增利弱于增收';
          matchNote = '营收与归母均增，但利润增速显著慢于营收（' + fmtSignedPP(scissorPP, 2) + '）。';
        } else {
          matchState = 'pos';
          matchTag = '增收增利';
          matchNote = '营收与归母同向增长，增速差 ' + fmtSignedPP(scissorPP, 2) + '。';
        }
      } else if (rev.yoy <= 0 && pro.yoy > 0) {
        matchState = 'pos';
        matchTag = '减收增利';
        matchNote = '营收收缩但归母增长，关注结构改善或非经常性影响。';
      } else if (rev.yoy <= 0 && pro.current <= 0 && isFiniteNum(pro.previous) && pro.previous > 0) {
        matchState = 'neg';
        matchTag = '减收转亏';
        matchNote = '营收下滑且归母由盈转亏。';
      } else {
        matchState = 'neg';
        matchTag = '减收减利';
        matchNote = '营收与归母同步下滑，增速差 ' + fmtSignedPP(scissorPP, 2) + '。';
      }
    }

    // 4. 分产品、混合经营与披露完整度
    var products = Array.isArray(r.products) ? r.products.filter(function (p) { return p && typeof p === 'object' && !Array.isArray(p); }) : [];
    var regions = Array.isArray(r.regions) ? r.regions.filter(function (rg) { return rg && typeof rg === 'object' && !Array.isArray(rg); }) : [];
    var sumProdRev = 0;
    var sumProdGross = 0;
    var mixedItems = [];
    var hasHundredGrowthPair = false;
    products.forEach(function (p) {
      var pr = isFiniteNum(p.revenue) ? p.revenue : 0;
      var pg = isFiniteNum(p.gross) ? p.gross : 0;
      sumProdRev += pr;
      sumProdGross += pg;
      var share = (isFiniteNum(rev.current) && rev.current > 0) ? (pr / rev.current) * 100 : null;
      if (share !== null && share >= 35 && isFiniteNum(p.margin) && p.margin <= 5) {
        mixedItems.push({ label: p.label, share: share, margin: p.margin, revenue: pr, gross: pg, growth: p.growth });
      }
      if (p.growth === 100 && p.costGrowth === 100) hasHundredGrowthPair = true;
    });
    var calcDisclosedPct = (isFiniteNum(rev.current) && rev.current > 0 && products.length > 0)
      ? (sumProdRev / rev.current) * 100
      : null;
    var disclosedPct = isFiniteNum(r.disclosedPct) ? r.disclosedPct : calcDisclosedPct;
    var undisclosedAmt = (isFiniteNum(rev.current) && products.length > 0 && calcDisclosedPct !== null && calcDisclosedPct < 99.95)
      ? Math.max(0, rev.current - sumProdRev)
      : 0;
    var undisclosedPct = (disclosedPct !== null && disclosedPct < 99.95) ? Math.max(0, 100 - disclosedPct) : 0;

    // 综合信号徽章（最多精简输出关键项）
    var signals = [];
    if (cashTag === '现金背离' || cashTag === '双负承压') signals.push({ text: cashTag, tone: 'neg' });
    else if (cashTag === '现金偏弱' || cashTag === '亏但现金正') signals.push({ text: cashTag, tone: 'warn' });
    if (nonCoreTag === '主业扣非亏' || nonCoreTag === '非经常差异大' || nonCoreTag === '微利慎看占比') signals.push({ text: nonCoreTag, tone: nonCoreTag === '主业扣非亏' ? 'neg' : 'warn' });
    if (matchTag === '增收不增利' || matchTag === '增收转亏' || matchTag === '减收转亏') signals.push({ text: matchTag, tone: matchTag.indexOf('亏') >= 0 ? 'neg' : 'warn' });
    if (mixedItems.length > 0) signals.push({ text: '混合低毛利', tone: 'warn' });
    if (undisclosedPct > 0) signals.push({ text: '未全量 ' + fmtNum(undisclosedPct, 1) + '%', tone: 'info' });
    if (revMeta.flags.length || proMeta.flags.length || coreMeta.flags.length || cashMeta.flags.length) {
      var distFlags = [];
      ['负基数', '正转负', '负转正', '小分母', '极值波动'].forEach(function (f) {
        if (revMeta.flags.indexOf(f) >= 0 || proMeta.flags.indexOf(f) >= 0 || coreMeta.flags.indexOf(f) >= 0 || cashMeta.flags.indexOf(f) >= 0) {
          distFlags.push(f);
        }
      });
      if (distFlags.length) signals.push({ text: '同比警示:' + distFlags[0], tone: 'info' });
    }

    return {
      report: r,
      netMargin: netMargin,
      prevNetMargin: prevNetMargin,
      netMarginPP: netMarginPP,
      revMeta: revMeta,
      proMeta: proMeta,
      coreMeta: coreMeta,
      cashMeta: cashMeta,
      cashGap: cashGap,
      cashToProfit: cashToProfit,
      cashState: cashState,
      cashTag: cashTag,
      cashNote: cashNote,
      nonCoreGap: nonCoreGap,
      nonCoreRatio: nonCoreRatio,
      nonCoreSmallBase: nonCoreSmallBase,
      nonCoreState: nonCoreState,
      nonCoreTag: nonCoreTag,
      nonCoreNote: nonCoreNote,
      scissorPP: scissorPP,
      matchState: matchState,
      matchTag: matchTag,
      matchNote: matchNote,
      products: products,
      regions: regions,
      sumProdRev: sumProdRev,
      sumProdGross: sumProdGross,
      disclosedPct: disclosedPct,
      calcDisclosedPct: calcDisclosedPct,
      undisclosedAmt: undisclosedAmt,
      undisclosedPct: undisclosedPct,
      mixedItems: mixedItems,
      hasHundredGrowthPair: hasHundredGrowthPair,
      signals: signals
    };
  }

  function normalizeEdu(eduMap) {
    var buckets = { masterPlus: 0, bachelor: 0, college: 0, belowCollege: 0, collegeOrBelow: 0 };
    var sum = 0;
    if (!eduMap || typeof eduMap !== 'object') return { buckets: buckets, sum: 0, hasCoarse: false };
    var hasCoarse = false;
    Object.keys(eduMap).forEach(function (label) {
      var val = isFiniteNum(eduMap[label]) ? eduMap[label] : 0;
      sum += val;
      if (/大专及以下/.test(label)) {
        buckets.collegeOrBelow += val;
        hasCoarse = true;
      } else if (/博士|硕士|研究生/.test(label)) {
        buckets.masterPlus += val;
      } else if (/本科/.test(label)) {
        buckets.bachelor += val;
      } else if (/大专|专科/.test(label)) {
        buckets.college += val;
      } else {
        buckets.belowCollege += val;
      }
    });
    return { buckets: buckets, sum: sum, hasCoarse: hasCoarse };
  }

  function analyzeStaff(r) {
    var st = r.staff;
    if (!st || typeof st !== 'object' || !isFiniteNum(st.total) || st.total <= 0) return null;
    var roles = st.roles && typeof st.roles === 'object' ? st.roles : {};
    var edu = st.education && typeof st.education === 'object' ? st.education : {};
    var roleSum = 0;
    Object.keys(roles).forEach(function (k) { if (isFiniteNum(roles[k])) roleSum += roles[k]; });
    var eduNorm = normalizeEdu(edu);
    var rev = isFiniteNum(r.key && r.key.revenue && r.key.revenue.current) ? r.key.revenue.current : null;
    var pro = isFiniteNum(r.key && r.key.profit && r.key.profit.current) ? r.key.profit.current : null;
    var prodCount = isFiniteNum(roles['生产人员']) ? roles['生产人员'] : 0;
    var techCount = isFiniteNum(roles['技术人员']) ? roles['技术人员'] : 0;
    var salesCount = isFiniteNum(roles['销售人员']) ? roles['销售人员'] : 0;
    var hasProductionKey = Object.prototype.hasOwnProperty.call(roles, '生产人员');
    return {
      report: r,
      staff: st,
      total: st.total,
      roles: roles,
      education: edu,
      roleSum: roleSum,
      roleMismatch: roleSum !== st.total,
      eduSum: eduNorm.sum,
      eduMismatch: eduNorm.sum !== st.total,
      eduBuckets: eduNorm.buckets,
      hasCoarseEdu: eduNorm.hasCoarse,
      revPerHead: rev !== null ? rev / st.total : null,
      proPerHead: pro !== null ? pro / st.total : null,
      prodShare: hasProductionKey ? (prodCount / st.total) * 100 : null,
      techShare: (techCount / st.total) * 100,
      salesShare: (salesCount / st.total) * 100,
      bachelorPlusShare: ((eduNorm.buckets.masterPlus + eduNorm.buckets.bachelor) / st.total) * 100
    };
  }

  /* ==================== 通用图表渲染（零基线 SVG 条形图 / 100% 堆叠图） ==================== */
  function buildZeroBaselineSvg(val, minBound, maxBound, isHighlight) {
    var W = 240, H = 22;
    var span = Math.max(maxBound - minBound, 1e-9);
    var zeroX = ((0 - minBound) / span) * W;
    if (zeroX < 0) zeroX = 0;
    if (zeroX > W) zeroX = W;
    var svg = svgEl('svg', { class: 'dns-rep-svg', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });

    // 背景轨道 + 网格
    svg.appendChild(svgEl('rect', { x: 0, y: 5, width: W, height: 12, rx: 2, fill: 'var(--rep-bg-subtle)' }));
    [0.25, 0.5, 0.75].forEach(function (t) {
      svg.appendChild(svgEl('line', { x1: (W * t).toFixed(1), y1: 3, x2: (W * t).toFixed(1), y2: H - 3, stroke: 'var(--rep-c-grid)', 'stroke-width': 0.8 }));
    });
    if (isFiniteNum(val)) {
      var valX = ((val - minBound) / span) * W;
      var x0 = Math.min(zeroX, valX);
      var bw = Math.max(Math.abs(valX - zeroX), val === 0 ? 0 : 2);
      var fill = val < 0 ? 'var(--rep-c-bar-neg)' : (isHighlight ? 'var(--rep-c-bar-hi)' : 'var(--rep-c-bar-pos)');
      if (bw > 0) {
        svg.appendChild(svgEl('rect', { x: x0.toFixed(1), y: 5, width: bw.toFixed(1), height: 12, rx: 2, fill: fill }));
      }
    }
    svg.appendChild(svgEl('line', { x1: zeroX.toFixed(1), y1: 1, x2: zeroX.toFixed(1), y2: H - 1, stroke: 'var(--rep-c-zero)', 'stroke-width': 1.5 }));
    return svg;
  }

  function buildStackedSvg(segments, total) {
    var W = 240, H = 20;
    var svg = svgEl('svg', { class: 'dns-rep-stack-svg', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--rep-bg-subtle)' }));
    if (!(total > 0)) return svg;
    var x = 0;
    segments.forEach(function (seg) {
      if (!(seg.value > 0)) return;
      var w = (seg.value / total) * W;
      svg.appendChild(svgEl('rect', { x: x.toFixed(2), y: 0, width: Math.max(w, 0.5).toFixed(2), height: H, fill: seg.color }));
      x += w;
    });
    return svg;
  }

  /* ==================== 导出生成器 ==================== */
  // 按已核对的 PDF 摘要匹配，换报告时不沿用旧差异。
  var fileNotes = {
    '59c63e447f81246ebae9aaa74fa8e38e3f9e833fdb0dd95e1d2cea4d2b726578': [26, '奥海新能源与低空经济电源及电控产品的成本同比，第 25 页列 96.18%，第 26 页列 96.12%。按两期成本复算为 96.12%，此处分部表保留第 25 页原值。'],
    '9510f5493721a62ea92a9b860461780d61c3ef289fe0f2ede05140165eaf8d26': [177, '量沃科技于 2026 年 3 月 19 日纳入合并。集成电路分部和电子元器件分销行业行描述同一业务，不能重复相加。上年缺少可比基数，表内 100% 不宜理解为翻倍。'],
    '2dcceab936d76736545b7a5ecb0b7b409171df162f94069f7832e76b0bd1a2db': [126, '佳禾耳机收入、成本采用第 12 页同一张表。与第 126 页合同表相比，收入少 0.01 元，成本多 0.01 元，毛利相差 0.02 元。'],
    'ee7361efcf620a1bafbc00043d6141f83188da668cfed5de7ab9ce2fd99f9664': [51, '海能地区成本分项比合并成本少 252,070.89 元，与产品分项的差异为同一笔。合并毛利按第 51 页计算为 282,416,230.77 元，不用地区小计代替，也不向单一产品分摊。']
  };
  function filingNote(r) {
    return r && Object.prototype.hasOwnProperty.call(fileNotes, r.sha256) ? fileNotes[r.sha256] : null;
  }
  function buildFinanceExport(items, term, unit) {
    var unitLabel = unit === 'wan' ? '万元' : '亿元';
    var div = unit === 'wan' ? 1e4 : 1e8;
    var mdLines = [
      '# 上市公司财报研读简表（' + term + '）',
      '',
      '- **口径说明**：仅限本期间（' + term + '），各项同比均对比本报告独立披露的上年同期，绝不跨期连线算增长。金额单位：' + unitLabel + '；仅供内部战略/财务/人力研读，不构成任何买卖建议。',
      '- **分部红线**：分部毛利润 ≠ 净利润贡献（未分摊期间费用、税费及资产减值）。',
      '',
      '| 公司 | 代码 | 营业收入 | 营收同比 | 归母净利润 | 归母同比 | 扣非净利润 | 扣非同比 | 经营现金流 | 现金同比 | 归母净利率 | 净利率变化 | 信号提示 | 来源页码 |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |'
    ];
    var csvRows = [
      ['观察期', '公司', '股票代码', '金额单位', '营业收入', '营收同比%', '归母净利润', '归母同比%', '扣非净利润', '扣非同比%', '经营现金流', '现金流同比%', '归母净利率%', '净利率变化pp', '现金与利润差额', '净现比', '非经常差额', '披露完整度%', '关键信号', '发布日期', '来源文件', '关键数据页码', '来源URL']
    ];
    items.forEach(function (it) {
      var r = it.report;
      var k = r.key;
      var sigStr = it.signals.map(function (s) { return s.text; }).join('、') || '正常';
      if (filingNote(r)) sigStr += ' / 原文复核 ' + filingNote(r)[1];
      var href = buildPdfHref(r.source, k.page);
      var srcCell = href ? '[P' + (k.page || '?') + '](' + href + ')' : ('P' + (k.page || '?'));
      mdLines.push('| ' + [
        r.company,
        safeStr(r.stock),
        fmtNum(k.revenue.current / div, 2),
        fmtSignedPct(k.revenue.yoy, 2),
        fmtNum(k.profit.current / div, 2),
        fmtSignedPct(k.profit.yoy, 2),
        k.core ? fmtNum(k.core.current / div, 2) : '—',
        k.core ? fmtSignedPct(k.core.yoy, 2) : '—',
        k.cash ? fmtNum(k.cash.current / div, 2) : '—',
        k.cash ? fmtSignedPct(k.cash.yoy, 2) : '—',
        fmtPct(it.netMargin, 2),
        fmtSignedPP(it.netMarginPP, 2),
        sigStr,
        srcCell
      ].join(' | ') + ' |');

      csvRows.push([
        term, r.company, safeStr(r.stock), unitLabel,
        isFiniteNum(k.revenue.current) ? +(k.revenue.current / div).toFixed(4) : '',
        isFiniteNum(k.revenue.yoy) ? k.revenue.yoy : '',
        isFiniteNum(k.profit.current) ? +(k.profit.current / div).toFixed(4) : '',
        isFiniteNum(k.profit.yoy) ? k.profit.yoy : '',
        (k.core && isFiniteNum(k.core.current)) ? +(k.core.current / div).toFixed(4) : '',
        (k.core && isFiniteNum(k.core.yoy)) ? k.core.yoy : '',
        (k.cash && isFiniteNum(k.cash.current)) ? +(k.cash.current / div).toFixed(4) : '',
        (k.cash && isFiniteNum(k.cash.yoy)) ? k.cash.yoy : '',
        it.netMargin !== null ? +it.netMargin.toFixed(2) : '',
        it.netMarginPP !== null ? +it.netMarginPP.toFixed(2) : '',
        it.cashGap !== null ? +(it.cashGap / div).toFixed(4) : '',
        it.cashToProfit !== null ? +it.cashToProfit.toFixed(2) : '',
        it.nonCoreGap !== null ? +(it.nonCoreGap / div).toFixed(4) : '',
        it.disclosedPct !== null ? +it.disclosedPct.toFixed(2) : '',
        sigStr, safeStr(r.published), safeStr(r.file), k.page || '', href
      ]);
    });
    return {
      md: mdLines.join('\n'),
      csv: '\uFEFF' + csvRows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n',
      baseName: 'dns-reports-finance-' + safeStr(term).replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    };
  }

  function buildStaffExport(staffItems, term, perHeadUnit, excludedTerms) {
    var div = perHeadUnit === 'yuan' ? 1 : 1e4;
    var uLabel = perHeadUnit === 'yuan' ? '元/人' : '万元/人';
    var mdLines = [
      '# 上市公司人员结构与期末人效简表（' + term + '）',
      '',
      '- **口径红线**：按**报告期末人数**估算，不能替代报告期平均人数；**人均营收 ≠ 人均产值**；**技术人员 ≠ 研发人员**；无公开招聘数据。' + (excludedTerms.length ? (' 未提供同口径人数的期间已排除：' + excludedTerms.join('、') + '。') : ''),
      '',
      '| 公司 | 代码 | 期末总人数 | 生产占比 | 技术占比 | 销售占比 | 本科及以上占比 | 估算人均营收(' + uLabel + ') | 估算人均归母(' + uLabel + ') | 校验 | 来源页码 |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |'
    ];
    var csvRows = [
      ['观察期', '公司', '股票代码', '期末总人数', '生产人员', '销售人员', '技术人员', '财务人员', '行政人员', '采购人员', '本科及以上占比%', '人效单位', '期末估算人均营收', '期末估算人均归母', '岗位合计校验', '学历合计校验', '原始学历明细', '来源页码', '来源URL', '口径声明']
    ];
    staffItems.forEach(function (it) {
      var r = it.report;
      var st = it.staff;
      var href = buildPdfHref(r.source, st.page);
      var srcCell = href ? '[P' + (st.page || '?') + '](' + href + ')' : ('P' + (st.page || '?'));
      var chk = (!it.roleMismatch && !it.eduMismatch) ? '一致' : '有差异';
      var eduRaw = Object.keys(it.education).map(function (k) { return k + ':' + it.education[k]; }).join('; ');
      mdLines.push('| ' + [
        r.company,
        safeStr(r.stock),
        fmtCount(it.total),
        it.prodShare !== null ? fmtPct(it.prodShare, 1) : '未单列',
        fmtPct(it.techShare, 1),
        fmtPct(it.salesShare, 1),
        fmtPct(it.bachelorPlusShare, 1),
        it.revPerHead !== null ? fmtNum(it.revPerHead / div, perHeadUnit === 'yuan' ? 0 : 2) : '—',
        it.proPerHead !== null ? fmtNum(it.proPerHead / div, perHeadUnit === 'yuan' ? 0 : 2) : '—',
        chk,
        srcCell
      ].join(' | ') + ' |');

      csvRows.push([
        term, r.company, safeStr(r.stock), it.total,
        isFiniteNum(it.roles['生产人员']) ? it.roles['生产人员'] : '',
        isFiniteNum(it.roles['销售人员']) ? it.roles['销售人员'] : '',
        isFiniteNum(it.roles['技术人员']) ? it.roles['技术人员'] : '',
        isFiniteNum(it.roles['财务人员']) ? it.roles['财务人员'] : '',
        isFiniteNum(it.roles['行政人员']) ? it.roles['行政人员'] : '',
        isFiniteNum(it.roles['采购人员']) ? it.roles['采购人员'] : '',
        +it.bachelorPlusShare.toFixed(2),
        uLabel,
        it.revPerHead !== null ? +(it.revPerHead / div).toFixed(perHeadUnit === 'yuan' ? 0 : 2) : '',
        it.proPerHead !== null ? +(it.proPerHead / div).toFixed(perHeadUnit === 'yuan' ? 0 : 2) : '',
        it.roleMismatch ? ('差异:' + it.roleSum + '/' + it.total) : '一致',
        it.eduMismatch ? ('差异:' + it.eduSum + '/' + it.total) : '一致',
        eduRaw, st.page || '', href,
        '期末人数估算，不可替代平均人数；人均营收≠产值；技术人员≠研发人员；不含招聘数据'
      ]);
    });
    return {
      md: mdLines.join('\n'),
      csv: '\uFEFF' + csvRows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n',
      baseName: 'dns-reports-staff-' + safeStr(term).replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    };
  }

  /* ==================== 主挂载与卸载 ==================== */
  function unmount(root) {
    if (!root) return false;
    var rec = INSTANCES ? INSTANCES.get(root) : root.__dnsReportsInst;
    if (rec && Array.isArray(rec.cleanups)) {
      rec.cleanups.forEach(function (fn) { try { fn(); } catch (e) {} });
    }
    if (INSTANCES) INSTANCES.delete(root);
    else delete root.__dnsReportsInst;
    clearNode(root);
    if (root.removeAttribute) root.removeAttribute('data-dns-reports');
    return true;
  }

  function mount(root, options) {
    if (!root || !root.appendChild) {
      return { ok: false, reason: 'invalid_root', message: '挂载目标节点无效。' };
    }
    unmount(root);
    var opts = options && typeof options === 'object' ? options : {};
    var page = opts.page === undefined || opts.page === null ? 'index' : safeStr(opts.page);
    if (!hasOwn(VALID_PAGES, page)) {
      root.setAttribute('data-dns-reports', 'invalid');
      root.appendChild(el('div', { className: 'dns-rep-empty', role: 'alert' }, '无效的页面参数 page="' + page + '"，支持：index / marketing / product / design / hr。'));
      return { ok: false, reason: 'invalid_page' };
    }
    var initial = opts.initial === undefined || opts.initial === null ? 'finance' : safeStr(opts.initial);
    if (!hasOwn(VALID_MODE_MAP, initial)) {
      root.setAttribute('data-dns-reports', page);
      root.appendChild(el('div', { className: 'dns-rep-empty', role: 'alert' }, '无效的模式参数 initial="' + initial + '"，仅支持：finance 或 staff。'));
      return { ok: false, reason: 'invalid_initial' };
    }

    root.setAttribute('data-dns-reports', page);
    var cleanups = [];

    var check = normalizeDataset(opts.reports);
    if (!check.ok) {
      var errShell = el('div', { className: 'dns-rep-shell' }, [
        el('div', { className: 'dns-rep-head' }, [
          el('div', { className: 'dns-rep-title-wrap' }, [
            el('div', { className: 'dns-rep-eyebrow' }, '内部研读 · ' + VALID_PAGES[page] + '视图'),
            el('h2', { className: 'dns-rep-title' }, '上市公司财报与人员研读')
          ])
        ]),
        el('div', { className: 'dns-rep-body' }, [
          el('div', { className: 'dns-rep-empty', role: 'alert' }, check.message)
        ])
      ]);
      root.appendChild(errShell);
      var emptyApi = { ok: false, reason: check.reason, version: VERSION, page: page, unmount: function () { return unmount(root); } };
      var emptyRec = { cleanups: cleanups, api: emptyApi };
      if (INSTANCES) INSTANCES.set(root, emptyRec);
      else root.__dnsReportsInst = emptyRec;
      return emptyApi;
    }

    var allReports = check.valid;
    var allTerms = getUniqueTerms(allReports);
    var staffTerms = getUniqueTerms(allReports.filter(function (r) { return analyzeStaff(r) !== null; }));
    var missingStaffTerms = allTerms.filter(function (t) { return staffTerms.indexOf(t) === -1; });

    var state = {
      mode: initial,
      financeTerm: allTerms[0],
      financeMetric: 'revenue',
      financeUnit: 'yi',
      financeCompany: '',
      staffTerm: staffTerms.length ? staffTerms[0] : '',
      staffDim: 'roles',
      staffMetric: 'revPerHead',
      staffUnit: 'wan',
      staffCompany: '',
      liveMsg: ''
    };

    var REP_STORE_KEY = 'dns.reports.v1:' + page;
    function sanitizeRepPrefs(raw) {
      var out = {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
      if (hasOwn(VALID_MODE_MAP, raw.mode)) out.mode = raw.mode;
      if (typeof raw.financeTerm === 'string' && financeTerms.indexOf(raw.financeTerm) >= 0) out.financeTerm = raw.financeTerm;
      if (raw.financeUnit === 'yi' || raw.financeUnit === 'wan') out.financeUnit = raw.financeUnit;
      if (typeof raw.financeCompany === 'string' && raw.financeCompany.length <= 40) out.financeCompany = raw.financeCompany;
      if (typeof raw.staffTerm === 'string' && staffTerms.indexOf(raw.staffTerm) >= 0) out.staffTerm = raw.staffTerm;
      if (raw.staffDim === 'roles' || raw.staffDim === 'education' || raw.staffDim === 'efficiency') out.staffDim = raw.staffDim;
      if (raw.staffUnit === 'wan' || raw.staffUnit === 'yuan') out.staffUnit = raw.staffUnit;
      if (typeof raw.staffCompany === 'string' && raw.staffCompany.length <= 40) out.staffCompany = raw.staffCompany;
      return out;
    }
    function saveRepPrefs() {
      try {
        if (global.localStorage) {
          global.localStorage.setItem(REP_STORE_KEY, JSON.stringify(sanitizeRepPrefs(state)));
        }
      } catch (_) { /* ignore private/sandbox storage restrictions */ }
    }
    try {
      if (global.localStorage) {
        var savedRepRaw = global.localStorage.getItem(REP_STORE_KEY);
        if (savedRepRaw) {
          var savedRep = sanitizeRepPrefs(JSON.parse(savedRepRaw));
          Object.keys(savedRep).forEach(function (k) { state[k] = savedRep[k]; });
        }
      }
    } catch (_) { /* ignore */ }
    function exportRepJson() {
      var payload = {
        schema: 'dns-reports-prefs.v1',
        page: page,
        exported_at: new Date().toISOString(),
        prefs: sanitizeRepPrefs(state)
      };
      var fname = 'DNS报告研读配置_' + page + '.json';
      setLive(triggerDownload(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8') ? ('已导出 ' + fname) : '当前环境不支持文件下载');
    }
    function makeRepImportBtn() {
      var inp = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        if (!file) return;
        if (file.size > 262144) { setLive('配置文件超过 256 KB，已拒绝'); return; }
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(String(reader.result || ''));
            if (!parsed || parsed.schema !== 'dns-reports-prefs.v1') throw new Error('schema');
            var prefs = sanitizeRepPrefs(parsed.prefs);
            Object.keys(prefs).forEach(function (k) { state[k] = prefs[k]; });
            ensureSelectedCompany();
            saveRepPrefs();
            updateTabAttrs(null);
            render();
            setLive('已导入报告研读视图配置');
          } catch (_) {
            setLive('导入失败：非有效的报告研读 JSON 配置');
          }
        };
        reader.readAsText(file, 'utf-8');
      });
      var btn = el('button', {
        type: 'button',
        className: 'dns-rep-btn',
        'data-rep-action': 'import-json',
        onClick: function () { inp.value = ''; inp.click(); }
      }, '导入 JSON');
      var wrap = el('span', { style: { display: 'inline-flex', alignItems: 'center' } }, [btn, inp]);
      return wrap;
    }

    function getFinanceItems() {
      return allReports.filter(function (r) { return safeStr(r.term) === state.financeTerm; }).map(analyzeReport);
    }

    function getStaffItems() {
      if (!state.staffTerm) return [];
      return allReports.filter(function (r) { return safeStr(r.term) === state.staffTerm; })
        .map(analyzeStaff).filter(function (x) { return x !== null; });
    }

    function ensureSelectedCompany() {
      var fin = getFinanceItems();
      if (fin.length && !fin.some(function (x) { return x.report.company === state.financeCompany; })) {
        state.financeCompany = fin[0].report.company;
      }
      var st = getStaffItems();
      if (st.length && !st.some(function (x) { return x.report.company === state.staffCompany; })) {
        state.staffCompany = st[0].report.company;
      }
    }
    ensureSelectedCompany();

    var shell = el('section', { className: 'dns-rep-shell', 'aria-label': '上市公司财报与人员研读' });
    var tabButtons = {};
    var tablist = el('div', { className: 'dns-rep-tabs', role: 'tablist', 'aria-label': '研读模式切换' });
    var modePanel = el('div', { role: 'tabpanel', className: 'dns-rep-panel' });
    var liveNode = el('span', { className: 'dns-rep-status-live', role: 'status', 'aria-live': 'polite' });
    var barNode = el('div', { className: 'dns-rep-bar' });
    var bodyNode = el('div', { className: 'dns-rep-body' });

    function setLive(msg) {
      state.liveMsg = msg;
      liveNode.textContent = msg;
    }

    function updateTabAttrs(focusKey) {
      VALID_MODES.forEach(function (m) {
        var btn = tabButtons[m.key];
        var active = state.mode === m.key;
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        if (focusKey === m.key) btn.focus();
      });
      modePanel.setAttribute('aria-labelledby', 'dns-rep-tab-' + page + '-' + state.mode);
    }

    function switchMode(newMode, shouldFocus) {
      if (!hasOwn(VALID_MODE_MAP, newMode)) return;
      state.mode = newMode;
      setLive('');
      updateTabAttrs(shouldFocus ? newMode : null);
      render();
    }

    VALID_MODES.forEach(function (m, idx) {
      var btn = el('button', {
        type: 'button',
        role: 'tab',
        id: 'dns-rep-tab-' + page + '-' + m.key,
        className: 'dns-rep-tab',
        'data-rep-mode': m.key,
        'aria-selected': state.mode === m.key ? 'true' : 'false',
        tabindex: state.mode === m.key ? '0' : '-1',
        onClick: function () { switchMode(m.key, false); },
        onKeydown: function (ev) {
          var targetIdx = -1;
          if (ev.key === 'ArrowRight') targetIdx = (idx + 1) % VALID_MODES.length;
          else if (ev.key === 'ArrowLeft') targetIdx = (idx - 1 + VALID_MODES.length) % VALID_MODES.length;
          else if (ev.key === 'Home') targetIdx = 0;
          else if (ev.key === 'End') targetIdx = VALID_MODES.length - 1;
          if (targetIdx >= 0) {
            ev.preventDefault();
            switchMode(VALID_MODES[targetIdx].key, true);
          }
        }
      }, m.label);
      tabButtons[m.key] = btn;
      tablist.appendChild(btn);
    });

    shell.appendChild(el('div', { className: 'dns-rep-head' }, [
      el('div', { className: 'dns-rep-title-wrap' }, [
        el('div', { className: 'dns-rep-eyebrow' }, '内部战略 / 财务 / 人力研读 · 不构成买卖建议'),
        el('h2', { className: 'dns-rep-title' }, '上市公司财报与人员研读')
      ]),
      tablist
    ]));

    modePanel.appendChild(barNode);
    modePanel.appendChild(bodyNode);
    shell.appendChild(modePanel);

    shell.appendChild(el('div', { className: 'dns-rep-foot' }, [
      el('span', null, '输入样本：' + allReports.length + ' 份报告（' + allTerms.length + ' 个独立观察期），不跨期连线算增长，不含公开招聘数据。'),
      el('span', { className: 'dns-rep-mono' }, 'DNSReports v' + VERSION + (check.rejected.length ? (' · 已跳过无效 ' + check.rejected.length + ' 条') : ''))
    ]));

    root.appendChild(shell);

    /* ---------- 渲染财报模式 ---------- */
    function renderFinanceView() {
      var items = getFinanceItems();
      ensureSelectedCompany();
      var term = state.financeTerm;
      var unit = state.financeUnit;
      var unitDiv = unit === 'wan' ? 1e4 : 1e8;
      var unitText = unit === 'wan' ? '万元' : '亿元';

      // 工具栏
      var left = el('div', { className: 'dns-rep-bar-left' }, [
        el('span', { className: 'dns-rep-bar-label' }, '观察期：')
      ]);
      allTerms.forEach(function (t) {
        var cnt = allReports.filter(function (r) { return safeStr(r.term) === t; }).length;
        left.appendChild(el('button', {
          type: 'button',
          className: 'dns-rep-pill',
          'data-rep-term': t,
          'aria-pressed': t === term ? 'true' : 'false',
          onClick: function () {
            state.financeTerm = t;
            ensureSelectedCompany();
            setLive('已切换至 ' + t + '（独立同期同比）');
            render();
          }
        }, t + ' (' + cnt + ')'));
      });

      var right = el('div', { className: 'dns-rep-bar-right' }, [
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'toggle-unit',
          onClick: function () {
            state.financeUnit = state.financeUnit === 'yi' ? 'wan' : 'yi';
            render();
          }
        }, '单位：' + unitText),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'export-csv',
          onClick: function () {
            var exp = buildFinanceExport(items, term, unit);
            var ok = triggerDownload(exp.baseName + '.csv', exp.csv, 'text/csv;charset=utf-8');
            setLive(ok ? ('已导出 ' + exp.baseName + '.csv') : '当前环境不支持文件下载');
          }
        }, '导出 CSV'),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn is-primary',
          'data-rep-action': 'export-md',
          onClick: function () {
            var exp = buildFinanceExport(items, term, unit);
            var ok = triggerDownload(exp.baseName + '.md', exp.md, 'text/markdown;charset=utf-8');
            setLive(ok ? ('已导出 ' + exp.baseName + '.md') : '当前环境不支持文件下载');
          }
        }, '导出 MD'),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'export-json',
          onClick: exportRepJson
        }, '导出 JSON'),
        makeRepImportBtn(),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'copy-md',
          onClick: function () {
            var exp = buildFinanceExport(items, term, unit);
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(exp.md).then(
                function () { setLive('已复制 Markdown 简表'); },
                function () { setLive('复制受限，请改用导出 MD'); }
              );
            } else {
              setLive('当前环境不支持剪贴板，请改用导出 MD');
            }
          }
        }, '复制'),
        liveNode
      ]);
      barNode.appendChild(left);
      barNode.appendChild(right);

      if (check.rejected.length > 0) {
        bodyNode.appendChild(el('div', { className: 'dns-rep-note is-warn' }, [
          el('span', { className: 'dns-rep-note-tag' }, '数据校验'),
          el('span', null, '输入中有 ' + check.rejected.length + ' 条记录缺少必要字段已跳过，其余 ' + allReports.length + ' 条正常展示。')
        ]));
      }

      // 独立期间说明
      bodyNode.appendChild(el('div', { className: 'dns-rep-note' }, [
        el('span', { className: 'dns-rep-note-tag' }, '独立期间'),
        el('span', null, '当前展示「' + term + '」共 ' + items.length + ' 家公司，同比均对比各自报告披露的上年同期。不同期间口径独立，绝不跨期连线算增长；本模块仅供内部研读，不提供买卖建议。')
      ]));

      // 1. 真实量纲条形图
      var metricDef = FINANCE_METRICS.filter(function (m) { return m.key === state.financeMetric; })[0] || FINANCE_METRICS[0];
      var metricTabs = el('div', { className: 'dns-rep-subtabs', role: 'group', 'aria-label': '对比指标切换' });
      FINANCE_METRICS.forEach(function (m) {
        metricTabs.appendChild(el('button', {
          type: 'button',
          className: 'dns-rep-subtab',
          'data-rep-metric': m.key,
          'aria-pressed': m.key === state.financeMetric ? 'true' : 'false',
          onClick: function () {
            state.financeMetric = m.key;
            render();
          }
        }, m.label));
      });

      var chartVals = items.map(function (it) {
        var v = null, yoy = null, flags = [], subStr = '—';
        var k = it.report.key;
        if (metricDef.key === 'netMargin') {
          v = it.netMargin;
          subStr = it.netMarginPP !== null ? fmtSignedPP(it.netMarginPP, 2) : '—';
          if (it.netMargin === null) flags = ['营收≤0'];
        } else {
          var pair = k[metricDef.key];
          if (pair && isFiniteNum(pair.current)) {
            v = pair.current / unitDiv;
            var meta = metricDef.key === 'revenue' ? it.revMeta : (metricDef.key === 'profit' ? it.proMeta : (metricDef.key === 'core' ? it.coreMeta : it.cashMeta));
            yoy = meta.yoy;
            flags = meta.flags;
            subStr = yoy !== null ? fmtSignedPct(yoy, 2) : '无同比';
          }
        }
        return { item: it, val: v, yoy: yoy, flags: flags, subStr: subStr };
      });
      var validNums = chartVals.map(function (c) { return c.val; }).filter(isFiniteNum);
      var minBound = Math.min(0, validNums.length ? Math.min.apply(null, validNums) : 0);
      var maxBound = Math.max(0, validNums.length ? Math.max.apply(null, validNums) : 0);
      if (minBound === maxBound) { maxBound = 1; }

      // 排序：按当前指标降序（null 在后）
      chartVals.sort(function (a, b) {
        if (!isFiniteNum(a.val) && !isFiniteNum(b.val)) return 0;
        if (!isFiniteNum(a.val)) return 1;
        if (!isFiniteNum(b.val)) return -1;
        return b.val - a.val;
      });

      var chartBox = el('div', { className: 'dns-rep-chart-box' });
      var axisUnit = metricDef.unitKind === 'pct' ? '%' : unitText;
      var fSpan = Math.max(maxBound - minBound, 1e-9);
      var fZeroPct = Math.max(0, Math.min(100, ((0 - minBound) / fSpan) * 100));
      var fAxisChildren = [
        el('span', { className: 'dns-rep-axis-min' }, fmtNum(minBound, 1) + axisUnit),
        el('span', { className: 'dns-rep-axis-max' }, fmtNum(maxBound, 1) + axisUnit)
      ];
      if (fZeroPct > 12 && fZeroPct < 88) {
        fAxisChildren.push(el('span', { className: 'dns-rep-axis-zero', style: { left: fZeroPct.toFixed(1) + '%' } }, '0 线'));
      }
      chartBox.appendChild(el('div', { className: 'dns-rep-chart-axis' }, [
        el('span', null, '公司（点击下钻）'),
        el('div', { className: 'dns-rep-axis-labels' }, fAxisChildren),
        el('span', { style: { textAlign: 'right' } }, '本期值 / 同比或变化')
      ]));

      chartVals.forEach(function (cv) {
        var r = cv.item.report;
        var selected = r.company === state.financeCompany;
        var valText = !isFiniteNum(cv.val) ? '—' : (metricDef.unitKind === 'pct' ? fmtPct(cv.val, 2) : (fmtNum(cv.val, 2) + (unit === 'wan' ? '万' : '亿')));
        var toneCls = 'is-info';
        if (metricDef.key === 'netMargin') toneCls = cv.item.netMarginPP !== null ? (cv.item.netMarginPP >= 0 ? 'is-pos' : 'is-neg') : 'is-info';
        else if (cv.yoy !== null) toneCls = cv.flags.length ? 'is-warn' : (cv.yoy >= 0 ? 'is-pos' : 'is-neg');
        var chipText = cv.subStr + (cv.flags.length ? (' · ' + cv.flags[0]) : '');

        chartBox.appendChild(el('button', {
          type: 'button',
          className: 'dns-rep-bar-row',
          'data-rep-select-co': r.company,
          'aria-pressed': selected ? 'true' : 'false',
          onClick: function () {
            state.financeCompany = r.company;
            render();
          }
        }, [
          el('span', { className: 'dns-rep-bar-label' }, [
            el('span', { className: 'dns-rep-bar-name' }, r.company),
            el('span', { className: 'dns-rep-bar-code' }, safeStr(r.stock))
          ]),
          el('span', { className: 'dns-rep-bar-track' }, [
            buildZeroBaselineSvg(cv.val, minBound, maxBound, selected)
          ]),
          el('span', { className: 'dns-rep-bar-metrics' }, [
            el('span', { className: 'dns-rep-bar-val' + (isFiniteNum(cv.val) && cv.val < 0 ? ' is-neg' : '') }, valText),
            el('span', { className: 'dns-rep-chip ' + toneCls }, chipText)
          ])
        ]));
      });

      bodyNode.appendChild(el('div', { className: 'dns-rep-section' }, [
        el('div', { className: 'dns-rep-sec-head' }, [
          el('div', null, [
            el('h3', { className: 'dns-rep-sec-title' }, '同业横向对比 · ' + metricDef.label),
            el('div', { className: 'dns-rep-sec-sub' }, metricDef.desc + '；负值向左延伸，按真实零基线比例绘制。')
          ]),
          metricTabs
        ]),
        chartBox
      ]));

      // 2. 五家核心财务对比表
      var thead = el('thead', null, [
        el('tr', null, [
          el('th', null, '公司 / 代码'),
          el('th', { className: 'is-num' }, '营业收入 (' + unitText + ')'),
          el('th', { className: 'is-num' }, '归母净利润 (' + unitText + ')'),
          el('th', { className: 'is-num' }, '扣非净利润 (' + unitText + ')'),
          el('th', { className: 'is-num' }, '经营现金流 (' + unitText + ')'),
          el('th', { className: 'is-num' }, '归母净利率'),
          el('th', null, '风险与异常信号'),
          el('th', null, '原文')
        ])
      ]);
      var tbody = el('tbody');
      items.forEach(function (it) {
        var r = it.report;
        var k = r.key;
        var selected = r.company === state.financeCompany;

        function moneyCell(pair, meta) {
          if (!pair || !isFiniteNum(pair.current)) return el('td', { className: 'is-num' }, '—');
          var subCls = 'dns-rep-subnum' + (meta.flags.length ? ' is-warn' : (isFiniteNum(pair.yoy) ? (pair.yoy >= 0 ? ' is-pos' : ' is-neg') : ''));
          var subTxt = isFiniteNum(pair.yoy) ? fmtSignedPct(pair.yoy, 2) : '无同比';
          if (meta.flags.length) subTxt += ' (' + meta.flags[0] + ')';
          return el('td', { className: 'is-num' }, [
            fmtNum(pair.current / unitDiv, 2),
            el('span', { className: subCls, title: meta.warnText || '' }, subTxt)
          ]);
        }

        var marginSub = it.netMarginPP !== null ? fmtSignedPP(it.netMarginPP, 2) : (it.prevNetMargin === null ? '无同期' : '—');
        var marginSubCls = 'dns-rep-subnum' + (it.netMarginPP !== null ? (it.netMarginPP >= 0 ? ' is-pos' : ' is-neg') : '');
        var sigBox = el('div', { className: 'dns-rep-signals' });
        if (it.signals.length === 0) sigBox.appendChild(el('span', { className: 'dns-rep-chip is-pos' }, '未触发异常'));
        else it.signals.forEach(function (s) { sigBox.appendChild(el('span', { className: 'dns-rep-chip is-' + s.tone }, s.text)); });

        var href = buildPdfHref(r.source, k.page);
        tbody.appendChild(el('tr', { className: selected ? 'is-selected' : '' }, [
          el('td', null, [
            el('button', {
              type: 'button',
              className: 'dns-rep-co-btn',
              onClick: function () { state.financeCompany = r.company; render(); }
            }, r.company),
            el('span', { className: 'dns-rep-subnum dns-rep-mono' }, safeStr(r.stock))
          ]),
          moneyCell(k.revenue, it.revMeta),
          moneyCell(k.profit, it.proMeta),
          moneyCell(k.core, it.coreMeta),
          moneyCell(k.cash, it.cashMeta),
          el('td', { className: 'is-num' }, [
            fmtPct(it.netMargin, 2),
            el('span', { className: marginSubCls }, marginSub)
          ]),
          el('td', null, sigBox),
          el('td', null, makeLink(href, 'P' + (k.page || '?'), safeStr(r.file)))
        ]));
      });

      bodyNode.appendChild(el('div', { className: 'dns-rep-table-wrap' }, [
        el('table', { className: 'dns-rep-table' }, [thead, tbody])
      ]));

      // 3. 单家公司深度下钻（背离解释 / 分产品 / 分地区 / 混合经营提示）
      var cur = items.filter(function (x) { return x.report.company === state.financeCompany; })[0] || items[0];
      if (cur) {
        var r = cur.report;
        var k = r.key;
        var coPills = el('div', { className: 'dns-rep-subtabs', role: 'group', 'aria-label': '选择下钻公司' });
        items.forEach(function (it) {
          coPills.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-subtab',
            'data-rep-dive-co': it.report.company,
            'aria-pressed': it.report.company === r.company ? 'true' : 'false',
            onClick: function () { state.financeCompany = it.report.company; render(); }
          }, it.report.company));
        });

        var diveBody = el('div', { className: 'dns-rep-section', 'data-rep-dive': r.company });
        diveBody.appendChild(el('div', { className: 'dns-rep-sec-head' }, [
          el('div', null, [
            el('h3', { className: 'dns-rep-sec-title' }, r.company + '（' + safeStr(r.stock) + '）· ' + term + ' 解释与结构下钻'),
            el('div', { className: 'dns-rep-sec-sub' }, '可解释背离、产品收入/毛利来源、地区结构与披露口径')
          ]),
          coPills
        ]));

        // 来源元数据行
        var keyHref = buildPdfHref(r.source, k.page);
        diveBody.appendChild(el('div', { className: 'dns-rep-source-bar' }, [
          el('span', null, '发布：' + (safeStr(r.published) || '—')),
          el('span', null, '总页数：' + (r.pages || '—')),
          el('span', { className: 'dns-rep-mono' }, '文件：' + (safeStr(r.file) || '—')),
          safeStr(r.sha256) ? el('span', { className: 'dns-rep-mono', title: r.sha256 }, 'SHA256:' + safeStr(r.sha256).slice(0, 8)) : null,
          makeLink(keyHref, '打开财报主要指标 P' + (k.page || '?'), '新标签页打开 PDF 原文并定位页码')
        ]));

        var sourceNote = filingNote(r);
        if (sourceNote) {
          diveBody.appendChild(el('div', { className: 'dns-rep-note is-warn' }, [
            el('span', {className:'dns-rep-note-tag'}, '原文复核'),
            el('span', null, sourceNote[1]),
            makeLink(buildPdfHref(r.source, sourceNote[0]), '核对第 ' + sourceNote[0] + ' 页', safeStr(r.file))
          ]));
        }
        var whole = r.consolidated;
        if (whole && isFiniteNum(whole.gross) && isFiniteNum(whole.margin) && isFiniteNum(whole.previousMargin) &&
            whole.expenses && typeof whole.expenses === 'object' && whole.page > 0) {
          var expenseDetails=el('details', { className:'dns-rep-details', 'data-rep-consolidated':'1' });
          expenseDetails.appendChild(el('summary',null,'合并毛利率 '+fmtPct(whole.margin,2)+' · 同比 '+fmtSignedPP(whole.margin-whole.previousMargin,2)+' · 费用拆分'));
          var expenseBody=el('div',{ className:'dns-rep-details-body' });
          var expenseRows=el('tbody');
          function expenseRow(name,value,prior,rate,oldRate) {
            if (![value,prior,rate,oldRate].every(isFiniteNum)) return;
            expenseRows.appendChild(el('tr',null,[el('td',null,name),
              el('td',{className:'is-num'},fmtNum(value/unitDiv,2)),
              el('td',{className:'is-num'},fmtNum(prior/unitDiv,2)),
              el('td',{className:'is-num'},fmtPct(rate,2)),
              el('td',{className:'is-num'},fmtPct(oldRate,2)),
              el('td',{className:'is-num'},fmtSignedPP(rate-oldRate,2))]));
          }
          expenseRow('合并毛利',whole.gross,whole.previousGross,whole.margin,whole.previousMargin);
          ['销售费用','管理费用','研发费用','财务费用'].forEach(function(name){
            var entry=whole.expenses[name];if(entry)expenseRow(name,entry.current,entry.previous,entry.ratio,entry.previousRatio);
          });
          var expenseHead=el('thead',null,el('tr',null,['合并利润表','本期（'+unitText+'）','同期（'+unitText+'）','本期占营收','同期占营收','占比变动'].map(function(label){return el('th',null,label)})));
          expenseBody.appendChild(el('div',{className:'dns-rep-table-wrap'},el('table',{className:'dns-rep-table'},[expenseHead,expenseRows])));
          expenseBody.appendChild(el('div',{className:'dns-rep-source-bar'},[
            el('span',null,'合并毛利按营业收入减营业成本计算。费用率以同期营业收入为分母，负财务费用按原值保留。'),
            makeLink(buildPdfHref(r.source,whole.page),'合并利润表 P'+whole.page,safeStr(r.file))]));
          expenseDetails.appendChild(expenseBody);diveBody.appendChild(expenseDetails);
        }
        // 三栏解释性诊断
        var cashValText = cur.cashGap !== null ? fmtSignedNum(cur.cashGap / unitDiv, 2) + ' ' + unitText : '—';
        if (cur.cashToProfit !== null) cashValText += '（净现比 ' + fmtNum(cur.cashToProfit, 2) + 'x）';
        var ncValText = cur.nonCoreGap !== null ? fmtSignedNum(cur.nonCoreGap / unitDiv, 2) + ' ' + unitText : '—';
        if (cur.nonCoreRatio !== null && !cur.nonCoreSmallBase) ncValText += '（' + fmtSignedPct(cur.nonCoreRatio, 1) + '）';
        var matchValText = (isFiniteNum(k.revenue.yoy) && isFiniteNum(k.profit.yoy))
          ? ('营收 ' + fmtSignedPct(k.revenue.yoy, 1) + ' vs 归母 ' + fmtSignedPct(k.profit.yoy, 1))
          : '—';

        diveBody.appendChild(el('div', { className: 'dns-rep-diag-grid' }, [
          el('div', { className: 'dns-rep-diag is-' + cur.cashState }, [
            el('div', { className: 'dns-rep-diag-k' }, '① 现金与利润背离 · ' + cur.cashTag),
            el('div', { className: 'dns-rep-diag-v' }, cashValText),
            el('div', { className: 'dns-rep-diag-d' }, cur.cashNote)
          ]),
          el('div', { className: 'dns-rep-diag is-' + cur.nonCoreState }, [
            el('div', { className: 'dns-rep-diag-k' }, '② 非经常性差额（归母−扣非）· ' + cur.nonCoreTag),
            el('div', { className: 'dns-rep-diag-v' }, ncValText),
            el('div', { className: 'dns-rep-diag-d' }, cur.nonCoreNote)
          ]),
          el('div', { className: 'dns-rep-diag is-' + cur.matchState }, [
            el('div', { className: 'dns-rep-diag-k' }, '③ 收入与利润匹配 · ' + cur.matchTag),
            el('div', { className: 'dns-rep-diag-v' }, matchValText),
            el('div', { className: 'dns-rep-diag-d' }, cur.matchNote + (k.core && isFiniteNum(k.core.yoy) ? (' 扣非同比：' + fmtSignedPct(k.core.yoy, 2) + '。') : ''))
          ])
        ]));

        // 动态混合经营警告
        if (cur.mixedItems.length > 0) {
          var mixText = cur.mixedItems.map(function (m) {
            return '「' + m.label + '」占总营收 ' + fmtPct(m.share, 2) + '（' + fmtNum(m.revenue / unitDiv, 2) + ' ' + unitText + '），但毛利率仅 ' + fmtPct(m.margin, 2) + '，贡献毛利 ' + fmtNum(m.gross / unitDiv, 2) + ' ' + unitText;
          }).join('；');
          var newBizHint = cur.hasHundredGrowthPair ? ' 另注：若新增分部上年基数为空，原报 100.00% 增速不宜解读为翻倍。' : '';
          diveBody.appendChild(el('div', { className: 'dns-rep-note is-warn' }, [
            el('span', { className: 'dns-rep-note-tag' }, '混合经营提示'),
            el('span', null, mixText + '。低毛利/贸易属性业务会显著放大合并收入规模并拉低综合毛利率，横向比规模时须剥离或分层看。' + newBizHint)
          ]));
        }

        // 动态负基数 / 小分母警示
        var distMsgs = [];
        [['营业收入', cur.revMeta], ['归母净利润', cur.proMeta], ['扣非净利润', cur.coreMeta], ['经营现金流', cur.cashMeta]].forEach(function (pair) {
          if (pair[1].warnText) distMsgs.push(pair[0] + '：' + pair[1].warnText);
        });
        if (distMsgs.length > 0) {
          diveBody.appendChild(el('div', { className: 'dns-rep-note is-warn', style: { marginTop: cur.mixedItems.length ? '8px' : '0' } }, [
            el('span', { className: 'dns-rep-note-tag' }, '同比基数警示'),
            el('span', null, distMsgs.join(' '))
          ]));
        }

        // 分产品折叠面板（默认展开）
        var prodDet = el('details', { className: 'dns-rep-details', open: true });
        var discLabel = cur.disclosedPct !== null ? ('已披露占营收 ' + fmtPct(cur.disclosedPct, 2)) : '未标披露占比';
        prodDet.appendChild(el('summary', null, '分产品收入与毛利结构（' + discLabel + '）'));
        var prodBody = el('div', { className: 'dns-rep-details-body' });

        prodBody.appendChild(el('div', { className: 'dns-rep-note is-neg' }, [
          el('span', { className: 'dns-rep-note-tag' }, '严禁误读'),
          el('span', null, '严禁把分部毛利润当净利润贡献（未分摊销售、管理、研发费用、财务汇兑、税费与资产减值）。')
        ]));

        if (cur.undisclosedPct > 0) {
          prodBody.appendChild(el('div', { className: 'dns-rep-note is-warn' }, [
            el('span', { className: 'dns-rep-note-tag' }, '本表未全量披露'),
            el('span', null, '当前分产品毛利表覆盖营收 ' + fmtPct(cur.disclosedPct, 2) + '，本表未单列收入约 ' + fmtNum(cur.undisclosedAmt / unitDiv, 2) + ' ' + unitText + '（' + fmtPct(cur.undisclosedPct, 2) + '）。请结合报告附注核对余项。')
          ]));
        }

        if (cur.products.length === 0) {
          prodBody.appendChild(el('div', { className: 'dns-rep-empty' }, '该份报告未提供分产品明细。'));
        } else {
          var pHead = el('thead', null, [
            el('tr', null, [
              el('th', null, '产品分部'),
              el('th', { className: 'is-num' }, '收入 (' + unitText + ')'),
              el('th', { className: 'is-num' }, '占总营收'),
              el('th', { className: 'is-num' }, '收入同比'),
              el('th', { className: 'is-num' }, '毛利额 (' + unitText + ')'),
              el('th', { className: 'is-num' }, '毛利率 / 变化'),
              el('th', { className: 'is-num' }, '成本同比'),
              el('th', null, '页码')
            ])
          ]);
          var pRows = el('tbody');
          cur.products.forEach(function (p) {
            var share = (isFiniteNum(k.revenue.current) && k.revenue.current > 0 && isFiniteNum(p.revenue)) ? (p.revenue / k.revenue.current) * 100 : null;
            var pHref = buildPdfHref(r.source, p.page);
            pRows.appendChild(el('tr', null, [
              el('td', null, [
                safeStr(p.label),
                share !== null ? el('span', { className: 'dns-rep-mini-bar' }, [
                  el('span', { className: 'dns-rep-mini-fill', style: { width: Math.min(100, Math.max(1, share)).toFixed(1) + '%', background: (isFiniteNum(p.margin) && p.margin <= 5) ? 'var(--rep-c-4)' : 'var(--rep-c-2)' } })
                ]) : null
              ]),
              el('td', { className: 'is-num' }, isFiniteNum(p.revenue) ? fmtNum(p.revenue / unitDiv, 2) : '—'),
              el('td', { className: 'is-num' }, fmtPct(share, 2)),
              el('td', { className: 'is-num' }, el('span', { className: isFiniteNum(p.growth) ? (p.growth >= 0 ? 'dns-rep-subnum is-pos' : 'dns-rep-subnum is-neg') : '' }, fmtSignedPct(p.growth, 2))),
              el('td', { className: 'is-num' }, isFiniteNum(p.gross) ? fmtNum(p.gross / unitDiv, 2) : '—'),
              el('td', { className: 'is-num' }, [
                fmtPct(p.margin, 2),
                el('span', { className: 'dns-rep-subnum' + (isFiniteNum(p.changePP) ? (p.changePP >= 0 ? ' is-pos' : ' is-neg') : '') }, fmtSignedPP(p.changePP, 2))
              ]),
              el('td', { className: 'is-num' }, fmtSignedPct(p.costGrowth, 2)),
              el('td', null, makeLink(pHref, 'P' + (p.page || '?'), safeStr(r.file)))
            ]));
          });
          if (cur.undisclosedPct > 0) {
            pRows.appendChild(el('tr', { className: 'is-undisclosed' }, [
              el('td', null, '本表未单列部分（差额估算）'),
              el('td', { className: 'is-num' }, fmtNum(cur.undisclosedAmt / unitDiv, 2)),
              el('td', { className: 'is-num' }, fmtPct(cur.undisclosedPct, 2)),
              el('td', { className: 'is-num' }, '—'),
              el('td', { className: 'is-num' }, '—'),
              el('td', { className: 'is-num' }, '—'),
              el('td', { className: 'is-num' }, '—'),
              el('td', null, '—')
            ]));
          }
          prodBody.appendChild(el('div', { className: 'dns-rep-table-wrap' }, [
            el('table', { className: 'dns-rep-table' }, [pHead, pRows])
          ]));
        }
        prodDet.appendChild(prodBody);
        diveBody.appendChild(prodDet);

        // 分地区折叠面板
        var regDet = el('details', { className: 'dns-rep-details' });
        regDet.appendChild(el('summary', null, '分地区收入与毛利结构（' + cur.regions.length + ' 项）'));
        var regBody = el('div', { className: 'dns-rep-details-body' });
        if (cur.regions.length === 0) {
          regBody.appendChild(el('div', { className: 'dns-rep-empty' }, '该份报告未提供分地区明细。'));
        } else {
          var regSum = cur.regions.reduce(function (acc, x) { return acc + (isFiniteNum(x.revenue) ? x.revenue : 0); }, 0);
          var regLegend = el('div', { className: 'dns-rep-legend' });
          var regSegs = cur.regions.map(function (rg, i) {
            var color = REGION_COLORS[i % REGION_COLORS.length];
            var pct = regSum > 0 && isFiniteNum(rg.revenue) ? (rg.revenue / regSum) * 100 : 0;
            regLegend.appendChild(el('span', { className: 'dns-rep-legend-item' }, [
              el('span', { className: 'dns-rep-swatch', style: { background: color } }),
              safeStr(rg.label) + ' ' + fmtPct(pct, 1)
            ]));
            return { value: isFiniteNum(rg.revenue) ? rg.revenue : 0, color: color };
          });
          regBody.appendChild(el('div', { className: 'dns-rep-region-strip' }, [
            regLegend,
            buildStackedSvg(regSegs, regSum)
          ]));

          var rHead = el('thead', null, [
            el('tr', null, [
              el('th', null, '地区'),
              el('th', { className: 'is-num' }, '收入 (' + unitText + ')'),
              el('th', { className: 'is-num' }, '占比'),
              el('th', { className: 'is-num' }, '收入同比'),
              el('th', { className: 'is-num' }, '毛利额 (' + unitText + ')'),
              el('th', { className: 'is-num' }, '毛利率 / 变化'),
              el('th', null, '页码')
            ])
          ]);
          var rRows = el('tbody');
          cur.regions.forEach(function (rg) {
            var share = (isFiniteNum(k.revenue.current) && k.revenue.current > 0 && isFiniteNum(rg.revenue)) ? (rg.revenue / k.revenue.current) * 100 : null;
            var rgHref = buildPdfHref(r.source, rg.page);
            rRows.appendChild(el('tr', null, [
              el('td', null, safeStr(rg.label)),
              el('td', { className: 'is-num' }, isFiniteNum(rg.revenue) ? fmtNum(rg.revenue / unitDiv, 2) : '—'),
              el('td', { className: 'is-num' }, fmtPct(share, 2)),
              el('td', { className: 'is-num' }, el('span', { className: isFiniteNum(rg.growth) ? (rg.growth >= 0 ? 'dns-rep-subnum is-pos' : 'dns-rep-subnum is-neg') : '' }, fmtSignedPct(rg.growth, 2))),
              el('td', { className: 'is-num' }, isFiniteNum(rg.gross) ? fmtNum(rg.gross / unitDiv, 2) : '—'),
              el('td', { className: 'is-num' }, [
                fmtPct(rg.margin, 2),
                el('span', { className: 'dns-rep-subnum' + (isFiniteNum(rg.changePP) ? (rg.changePP >= 0 ? ' is-pos' : ' is-neg') : '') }, fmtSignedPP(rg.changePP, 2))
              ]),
              el('td', null, makeLink(rgHref, 'P' + (rg.page || '?'), safeStr(r.file)))
            ]));
          });
          regBody.appendChild(el('div', { className: 'dns-rep-table-wrap' }, [
            el('table', { className: 'dns-rep-table' }, [rHead, rRows])
          ]));
        }
        regDet.appendChild(regBody);
        diveBody.appendChild(regDet);

        bodyNode.appendChild(diveBody);
      }

      // 4. 口径与全部原文清单（折叠）
      var srcDet = el('details', { className: 'dns-rep-details' });
      srcDet.appendChild(el('summary', null, '计算口径与本期报告原文清单（' + items.length + ' 份）'));
      var srcBody = el('div', { className: 'dns-rep-details-body' });
      srcBody.appendChild(el('div', { className: 'dns-rep-sec-sub' }, '归母净利率 = 归母净利润 ÷ 营业收入 × 100%；净现比 = 经营现金流 ÷ 归母净利润（仅归母 > 0）；非经常差额 = 归母净利润 − 扣非净利润；小分母标记：上年同期占同期营收 < 1%；混合经营提醒：单一产品占比 ≥ 35% 且毛利率 ≤ 5%。所有跳转链接均附带 PDF 页码及 noopener noreferrer 安全属性。'));
      var sList = el('tbody');
      items.forEach(function (it) {
        var rr = it.report;
        sList.appendChild(el('tr', null, [
          el('td', null, rr.company + ' (' + safeStr(rr.stock) + ')'),
          el('td', null, safeStr(rr.published) || '—'),
          el('td', { className: 'dns-rep-mono' }, safeStr(rr.file) || '—'),
          el('td', null, makeLink(buildPdfHref(rr.source, rr.key.page), '打开 PDF P' + (rr.key.page || '?'), safeStr(rr.file)))
        ]));
      });
      srcBody.appendChild(el('div', { className: 'dns-rep-table-wrap' }, [
        el('table', { className: 'dns-rep-table' }, [
          el('thead', null, [el('tr', null, [el('th', null, '公司'), el('th', null, '发布日期'), el('th', null, '本地原件名'), el('th', null, '在线链接')])]),
          sList
        ])
      ]));
      srcDet.appendChild(srcBody);
      bodyNode.appendChild(srcDet);
    }

    /* ---------- 渲染人员结构模式 ---------- */
    function renderStaffView() {
      if (staffTerms.length === 0) {
        barNode.appendChild(el('div', { className: 'dns-rep-bar-left' }, [el('span', { className: 'dns-rep-bar-label' }, '无同口径人员数据')]));
        bodyNode.appendChild(el('div', { className: 'dns-rep-empty' }, '当前输入的报告均未提供人员专业结构与人数（staff 为空），不做跨期或外部招聘拼接。'));
        return;
      }

      var staffItems = getStaffItems();
      ensureSelectedCompany();
      var term = state.staffTerm;

      // 工具栏
      var left = el('div', { className: 'dns-rep-bar-left' }, [
        el('span', { className: 'dns-rep-bar-label' }, '年报期间：')
      ]);
      staffTerms.forEach(function (t) {
        left.appendChild(el('button', {
          type: 'button',
          className: 'dns-rep-pill',
          'data-rep-staff-term': t,
          'aria-pressed': t === term ? 'true' : 'false',
          onClick: function () {
            state.staffTerm = t;
            ensureSelectedCompany();
            render();
          }
        }, t));
      });

      var right = el('div', { className: 'dns-rep-bar-right' }, [
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'toggle-staff-unit',
          onClick: function () {
            state.staffUnit = state.staffUnit === 'wan' ? 'yuan' : 'wan';
            render();
          }
        }, '人效单位：' + (state.staffUnit === 'yuan' ? '元/人' : '万元/人')),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'export-staff-csv',
          onClick: function () {
            var exp = buildStaffExport(staffItems, term, state.staffUnit, missingStaffTerms);
            var ok = triggerDownload(exp.baseName + '.csv', exp.csv, 'text/csv;charset=utf-8');
            setLive(ok ? ('已导出 ' + exp.baseName + '.csv') : '当前环境不支持文件下载');
          }
        }, '导出 CSV'),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn is-primary',
          'data-rep-action': 'export-staff-md',
          onClick: function () {
            var exp = buildStaffExport(staffItems, term, state.staffUnit, missingStaffTerms);
            var ok = triggerDownload(exp.baseName + '.md', exp.md, 'text/markdown;charset=utf-8');
            setLive(ok ? ('已导出 ' + exp.baseName + '.md') : '当前环境不支持文件下载');
          }
        }, '导出 MD'),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'export-staff-json',
          onClick: exportRepJson
        }, '导出 JSON'),
        makeRepImportBtn(),
        el('button', {
          type: 'button',
          className: 'dns-rep-btn',
          'data-rep-action': 'copy-staff-md',
          onClick: function () {
            var exp = buildStaffExport(staffItems, term, state.staffUnit, missingStaffTerms);
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(exp.md).then(
                function () { setLive('已复制人员 Markdown 简表'); },
                function () { setLive('复制受限，请改用导出 MD'); }
              );
            } else {
              setLive('当前环境不支持剪贴板，请改用导出 MD');
            }
          }
        }, '复制'),
        liveNode
      ]);
      barNode.appendChild(left);
      barNode.appendChild(right);

      // 硬性口径红线栏
      bodyNode.appendChild(el('div', { className: 'dns-rep-guard-row' }, [
        el('span', { className: 'dns-rep-guard' }, '按报告期末人数估算（不能替代平均人数）'),
        el('span', { className: 'dns-rep-guard' }, '人均营收 ≠ 产值'),
        el('span', { className: 'dns-rep-guard' }, '技术人员 ≠ 研发人员'),
        el('span', { className: 'dns-rep-guard' }, '无公开招聘数据')
      ]));

      if (missingStaffTerms.length > 0) {
        bodyNode.appendChild(el('div', { className: 'dns-rep-note' }, [
          el('span', { className: 'dns-rep-note-tag' }, '期间边界'),
          el('span', null, '以下期间未提供同口径人员结构与人数，已自动排除且不做跨期拼人效：' + missingStaffTerms.join('、') + '。')
        ]));
      }

      // 维度切换
      var dimTabs = el('div', { className: 'dns-rep-subtabs', role: 'group', 'aria-label': '人员比较维度切换' });
      STAFF_DIMS.forEach(function (d) {
        dimTabs.appendChild(el('button', {
          type: 'button',
          className: 'dns-rep-subtab',
          'data-rep-staff-dim': d.key,
          'aria-pressed': state.staffDim === d.key ? 'true' : 'false',
          onClick: function () {
            state.staffDim = d.key;
            render();
          }
        }, d.label));
      });

      var mainSec = el('div', { className: 'dns-rep-section' });
      var dimSub = state.staffDim === 'roles'
        ? '100% 堆叠对比各公司专业岗位占比；委外/轻制造与自产重制造结构差异显著，请勿单看总人数。'
        : (state.staffDim === 'education'
          ? '按通用层级归一化可视化（未细分“大专及以下”单独着色，避免静默混淆）；精确原分类见下方明细。'
          : '仅用报告期末在册人数做粗略估算（非期初期末平均人数），不构成劳动生产率定论。');
      mainSec.appendChild(el('div', { className: 'dns-rep-sec-head' }, [
        el('div', null, [
          el('h3', { className: 'dns-rep-sec-title' }, term + ' · ' + STAFF_DIMS.filter(function (x) { return x.key === state.staffDim; })[0].label),
          el('div', { className: 'dns-rep-sec-sub' }, dimSub)
        ]),
        dimTabs
      ]));

      if (state.staffDim === 'roles') {
        // 动态收集所有出现的岗位名称，按标准顺序排前
        var roleKeySet = {};
        staffItems.forEach(function (it) {
          Object.keys(it.roles).forEach(function (k) { roleKeySet[k] = true; });
        });
        var roleKeys = ROLE_ORDER.filter(function (k) { return roleKeySet[k]; });
        Object.keys(roleKeySet).forEach(function (k) {
          if (roleKeys.indexOf(k) === -1) roleKeys.push(k);
        });
        var roleColorMap = {};
        roleKeys.forEach(function (k, i) { roleColorMap[k] = hasOwn(ROLE_COLORS, k) ? ROLE_COLORS[k] : EXTRA_PALETTE[i % EXTRA_PALETTE.length]; });

        var legend = el('div', { className: 'dns-rep-legend' });
        roleKeys.forEach(function (k) {
          legend.appendChild(el('span', { className: 'dns-rep-legend-item' }, [
            el('span', { className: 'dns-rep-swatch', style: { background: roleColorMap[k] } }),
            k
          ]));
        });
        mainSec.appendChild(legend);

        var sBox = el('div', { className: 'dns-rep-chart-box' });
        var lightMfg = [];
        staffItems.forEach(function (it) {
          var r = it.report;
          if (it.prodShare !== null && it.prodShare < 5) lightMfg.push(r.company);
          var segs = roleKeys.map(function (k) {
            return { value: isFiniteNum(it.roles[k]) ? it.roles[k] : 0, color: roleColorMap[k] };
          });
          sBox.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-stack-row',
            'data-rep-staff-co': r.company,
            'aria-pressed': r.company === state.staffCompany ? 'true' : 'false',
            onClick: function () { state.staffCompany = r.company; render(); }
          }, [
            el('span', { className: 'dns-rep-bar-label' }, [
              el('span', { className: 'dns-rep-bar-name' }, r.company),
              el('span', { className: 'dns-rep-bar-code' }, fmtCount(it.total) + ' 人')
            ]),
            buildStackedSvg(segs, it.roleSum || it.total),
            el('span', { className: 'dns-rep-stack-summary' }, '技术 ' + fmtPct(it.techShare, 1) + '\n生产 ' + (it.prodShare !== null ? fmtPct(it.prodShare, 1) : '—'))
          ]));
        });
        mainSec.appendChild(sBox);

        if (lightMfg.length > 0) {
          mainSec.appendChild(el('div', { className: 'dns-rep-note is-warn', style: { marginTop: '8px' } }, [
            el('span', { className: 'dns-rep-note-tag' }, '模式差异'),
            el('span', null, lightMfg.join('、') + ' 生产人员占比极低（<5%），反映委外/轻制造模式；与其他重制造自产公司直接比较人均营收或学历占比时须留意口径差异。')
          ]));
        }

        // 岗位占比表
        var rTh = [el('th', null, '公司'), el('th', { className: 'is-num' }, '期末总人数')];
        roleKeys.forEach(function (k) { rTh.push(el('th', { className: 'is-num' }, k)); });
        rTh.push(el('th', null, '页码'));
        var rTb = el('tbody');
        staffItems.forEach(function (it) {
          var r = it.report;
          var cells = [
            el('td', null, el('button', { type: 'button', className: 'dns-rep-co-btn', onClick: function () { state.staffCompany = r.company; render(); } }, r.company)),
            el('td', { className: 'is-num' }, fmtCount(it.total))
          ];
          roleKeys.forEach(function (k) {
            var v = it.roles[k];
            if (!isFiniteNum(v)) cells.push(el('td', { className: 'is-num' }, '未单列'));
            else cells.push(el('td', { className: 'is-num' }, [
              fmtCount(v),
              el('span', { className: 'dns-rep-subnum' }, fmtPct((v / it.total) * 100, 1))
            ]));
          });
          cells.push(el('td', null, makeLink(buildPdfHref(r.source, it.staff.page), 'P' + (it.staff.page || '?'), safeStr(r.file))));
          rTb.appendChild(el('tr', { className: r.company === state.staffCompany ? 'is-selected' : '' }, cells));
        });
        mainSec.appendChild(el('div', { className: 'dns-rep-table-wrap', style: { marginTop: '10px' } }, [
          el('table', { className: 'dns-rep-table' }, [el('thead', null, [el('tr', null, rTh)]), rTb])
        ]));

      } else if (state.staffDim === 'education') {
        var eLegend = el('div', { className: 'dns-rep-legend' });
        var usedTiers = EDU_TIERS.filter(function (tier) {
          return staffItems.some(function (it) { return it.eduBuckets[tier.key] > 0; });
        });
        usedTiers.forEach(function (tier) {
          eLegend.appendChild(el('span', { className: 'dns-rep-legend-item' }, [
            el('span', { className: 'dns-rep-swatch', style: { background: tier.color } }),
            tier.label
          ]));
        });
        mainSec.appendChild(eLegend);

        var eBox = el('div', { className: 'dns-rep-chart-box' });
        staffItems.forEach(function (it) {
          var r = it.report;
          var segs = usedTiers.map(function (tier) {
            return { value: it.eduBuckets[tier.key], color: tier.color };
          });
          eBox.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-stack-row',
            'data-rep-staff-co': r.company,
            'aria-pressed': r.company === state.staffCompany ? 'true' : 'false',
            onClick: function () { state.staffCompany = r.company; render(); }
          }, [
            el('span', { className: 'dns-rep-bar-label' }, [
              el('span', { className: 'dns-rep-bar-name' }, r.company),
              el('span', { className: 'dns-rep-bar-code' }, fmtCount(it.total) + ' 人')
            ]),
            buildStackedSvg(segs, it.eduSum || it.total),
            el('span', { className: 'dns-rep-stack-summary' }, '本科+ ' + fmtPct(it.bachelorPlusShare, 1))
          ]));
        });
        mainSec.appendChild(eBox);

        var eTh = el('thead', null, [
          el('tr', null, [
            el('th', null, '公司'),
            el('th', { className: 'is-num' }, '总人数'),
            el('th', { className: 'is-num' }, '硕士及以上'),
            el('th', { className: 'is-num' }, '本科'),
            el('th', { className: 'is-num' }, '本科及以上占比'),
            el('th', null, '原报披露学历项（未强行合并）'),
            el('th', null, '页码')
          ])
        ]);
        var eTb = el('tbody');
        staffItems.forEach(function (it) {
          var r = it.report;
          var rawText = Object.keys(it.education).map(function (k) { return k + ' ' + fmtCount(it.education[k]); }).join(' / ');
          eTb.appendChild(el('tr', { className: r.company === state.staffCompany ? 'is-selected' : '' }, [
            el('td', null, el('button', { type: 'button', className: 'dns-rep-co-btn', onClick: function () { state.staffCompany = r.company; render(); } }, r.company)),
            el('td', { className: 'is-num' }, fmtCount(it.total)),
            el('td', { className: 'is-num' }, [fmtCount(it.eduBuckets.masterPlus), el('span', { className: 'dns-rep-subnum' }, fmtPct((it.eduBuckets.masterPlus / it.total) * 100, 1))]),
            el('td', { className: 'is-num' }, [fmtCount(it.eduBuckets.bachelor), el('span', { className: 'dns-rep-subnum' }, fmtPct((it.eduBuckets.bachelor / it.total) * 100, 1))]),
            el('td', { className: 'is-num' }, fmtPct(it.bachelorPlusShare, 1)),
            el('td', null, rawText),
            el('td', null, makeLink(buildPdfHref(r.source, it.staff.page), 'P' + (it.staff.page || '?'), safeStr(r.file)))
          ]));
        });
        mainSec.appendChild(el('div', { className: 'dns-rep-table-wrap', style: { marginTop: '10px' } }, [
          el('table', { className: 'dns-rep-table' }, [eTh, eTb])
        ]));

      } else {
        // 期末估算人效
        var sDiv = state.staffUnit === 'yuan' ? 1 : 1e4;
        var sULabel = state.staffUnit === 'yuan' ? '元/人' : '万元/人';
        var metricChoices = [
          { key: 'revPerHead', label: '期末估算人均营收', unit: sULabel },
          { key: 'proPerHead', label: '期末估算人均归母', unit: sULabel },
          { key: 'total', label: '报告期末总人数', unit: '人' }
        ];
        var mBar = el('div', { className: 'dns-rep-subtabs', style: { marginBottom: '8px' } });
        metricChoices.forEach(function (mc) {
          mBar.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-subtab',
            'data-rep-eff-metric': mc.key,
            'aria-pressed': state.staffMetric === mc.key ? 'true' : 'false',
            onClick: function () { state.staffMetric = mc.key; render(); }
          }, mc.label));
        });
        mainSec.appendChild(mBar);

        var curM = metricChoices.filter(function (x) { return x.key === state.staffMetric; })[0] || metricChoices[0];
        var effRows = staffItems.map(function (it) {
          var v = curM.key === 'total' ? it.total : (it[curM.key] !== null ? it[curM.key] / sDiv : null);
          return { item: it, val: v };
        });
        var effNums = effRows.map(function (x) { return x.val; }).filter(isFiniteNum);
        var eMin = Math.min(0, effNums.length ? Math.min.apply(null, effNums) : 0);
        var eMax = Math.max(0, effNums.length ? Math.max.apply(null, effNums) : 0);
        if (eMin === eMax) eMax = 1;
        effRows.sort(function (a, b) {
          if (!isFiniteNum(a.val)) return 1;
          if (!isFiniteNum(b.val)) return -1;
          return b.val - a.val;
        });

        var effChart = el('div', { className: 'dns-rep-chart-box' });
        var eSpan = Math.max(eMax - eMin, 1e-9);
        var eZeroPct = Math.max(0, Math.min(100, ((0 - eMin) / eSpan) * 100));
        var eAxisChildren = [
          el('span', { className: 'dns-rep-axis-min' }, fmtNum(eMin, curM.key === 'total' ? 0 : 1)),
          el('span', { className: 'dns-rep-axis-max' }, fmtNum(eMax, curM.key === 'total' ? 0 : 1) + ' ' + curM.unit)
        ];
        if (eZeroPct > 12 && eZeroPct < 88) {
          eAxisChildren.push(el('span', { className: 'dns-rep-axis-zero', style: { left: eZeroPct.toFixed(1) + '%' } }, '0 线'));
        }
        effChart.appendChild(el('div', { className: 'dns-rep-chart-axis' }, [
          el('span', null, '公司'),
          el('div', { className: 'dns-rep-axis-labels' }, eAxisChildren),
          el('span', { style: { textAlign: 'right' } }, curM.label)
        ]));
        effRows.forEach(function (er) {
          var r = er.item.report;
          var txt = !isFiniteNum(er.val) ? '—' : (curM.key === 'total' ? (fmtCount(er.val) + ' 人') : (fmtNum(er.val, state.staffUnit === 'yuan' ? 0 : 2) + ' ' + sULabel));
          effChart.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-bar-row',
            'aria-pressed': r.company === state.staffCompany ? 'true' : 'false',
            onClick: function () { state.staffCompany = r.company; render(); }
          }, [
            el('span', { className: 'dns-rep-bar-label' }, [
              el('span', { className: 'dns-rep-bar-name' }, r.company),
              el('span', { className: 'dns-rep-bar-code' }, fmtCount(er.item.total) + ' 人')
            ]),
            el('span', { className: 'dns-rep-bar-track' }, [
              buildZeroBaselineSvg(er.val, eMin, eMax, r.company === state.staffCompany)
            ]),
            el('span', { className: 'dns-rep-bar-metrics' }, [
              el('span', { className: 'dns-rep-bar-val' + (isFiniteNum(er.val) && er.val < 0 ? ' is-neg' : '') }, txt)
            ])
          ]));
        });
        mainSec.appendChild(effChart);

        var effTb = el('tbody');
        staffItems.forEach(function (it) {
          var r = it.report;
          effTb.appendChild(el('tr', { className: r.company === state.staffCompany ? 'is-selected' : '' }, [
            el('td', null, el('button', { type: 'button', className: 'dns-rep-co-btn', onClick: function () { state.staffCompany = r.company; render(); } }, r.company)),
            el('td', { className: 'is-num' }, fmtCount(it.total)),
            el('td', { className: 'is-num' }, fmtMoneyShort(r.key.revenue.current, 'yi')),
            el('td', { className: 'is-num' }, it.revPerHead !== null ? fmtNum(it.revPerHead / sDiv, state.staffUnit === 'yuan' ? 0 : 2) : '—'),
            el('td', { className: 'is-num' }, fmtMoneyShort(r.key.profit.current, 'yi')),
            el('td', { className: 'is-num' }, el('span', { className: (it.proPerHead !== null && it.proPerHead < 0) ? 'dns-rep-subnum is-neg' : '' }, it.proPerHead !== null ? fmtNum(it.proPerHead / sDiv, state.staffUnit === 'yuan' ? 0 : 2) : '—')),
            el('td', { className: 'is-num' }, fmtPct(it.techShare, 1)),
            el('td', { className: 'is-num' }, it.prodShare !== null ? fmtPct(it.prodShare, 1) : '未单列'),
            el('td', null, makeLink(buildPdfHref(r.source, it.staff.page), 'P' + (it.staff.page || '?'), safeStr(r.file)))
          ]));
        });
        mainSec.appendChild(el('div', { className: 'dns-rep-table-wrap', style: { marginTop: '10px' } }, [
          el('table', { className: 'dns-rep-table' }, [
            el('thead', null, [
              el('tr', null, [
                el('th', null, '公司'),
                el('th', { className: 'is-num' }, '期末人数'),
                el('th', { className: 'is-num' }, '营业收入'),
                el('th', { className: 'is-num' }, '估算人均营收(' + sULabel + ')'),
                el('th', { className: 'is-num' }, '归母净利润'),
                el('th', { className: 'is-num' }, '估算人均归母(' + sULabel + ')'),
                el('th', { className: 'is-num' }, '技术占比'),
                el('th', { className: 'is-num' }, '生产占比'),
                el('th', null, '页码')
              ])
            ]),
            effTb
          ])
        ]));
      }
      bodyNode.appendChild(mainSec);

      // 单家公司人员明细（保留原始全部类别与合计校验）
      var curS = staffItems.filter(function (x) { return x.report.company === state.staffCompany; })[0] || staffItems[0];
      if (curS) {
        var sr = curS.report;
        var sPills = el('div', { className: 'dns-rep-subtabs' });
        staffItems.forEach(function (it) {
          sPills.appendChild(el('button', {
            type: 'button',
            className: 'dns-rep-subtab',
            'aria-pressed': it.report.company === sr.company ? 'true' : 'false',
            onClick: function () { state.staffCompany = it.report.company; render(); }
          }, it.report.company));
        });

        var detSec = el('div', { className: 'dns-rep-section' });
        detSec.appendChild(el('div', { className: 'dns-rep-sec-head' }, [
          el('div', null, [
            el('h3', { className: 'dns-rep-sec-title' }, sr.company + '（' + safeStr(sr.stock) + '）· 原始人员明细与勾稽校验'),
            el('div', { className: 'dns-rep-sec-sub' }, '期末在册总数 ' + fmtCount(curS.total) + ' 人 · 不含公开招聘数据')
          ]),
          sPills
        ]));
        detSec.appendChild(el('div', { className: 'dns-rep-source-bar' }, [
          el('span', { className: 'dns-rep-chip ' + (curS.roleMismatch ? 'is-neg' : 'is-pos') }, '岗位合计 ' + fmtCount(curS.roleSum) + ' / ' + fmtCount(curS.total) + (curS.roleMismatch ? ' (不一致)' : ' ✓')),
          el('span', { className: 'dns-rep-chip ' + (curS.eduMismatch ? 'is-neg' : 'is-pos') }, '学历合计 ' + fmtCount(curS.eduSum) + ' / ' + fmtCount(curS.total) + (curS.eduMismatch ? ' (不一致)' : ' ✓')),
          makeLink(buildPdfHref(sr.source, curS.staff.page), '打开年报人员页 P' + (curS.staff.page || '?'), safeStr(sr.file)),
          sr.sha256 === 'a2f3a04dae465fe5ff2f71cec6c63563a3d415055ab2157c5da82afe91d54841' ? makeLink(buildPdfHref(sr.source, 62), '另核对在职总人数 P62', safeStr(sr.file)) : null
        ]));

        var roleRows = el('tbody');
        Object.keys(curS.roles).forEach(function (k, i) {
          var v = curS.roles[k];
          var pct = isFiniteNum(v) ? (v / curS.total) * 100 : 0;
          roleRows.appendChild(el('tr', null, [
            el('td', null, [
              k,
              el('span', { className: 'dns-rep-mini-bar' }, [el('span', { className: 'dns-rep-mini-fill', style: { width: Math.max(0, Math.min(100, pct)).toFixed(1) + '%', background: hasOwn(ROLE_COLORS, k) ? ROLE_COLORS[k] : EXTRA_PALETTE[i % EXTRA_PALETTE.length] } })])
            ]),
            el('td', { className: 'is-num' }, fmtCount(v)),
            el('td', { className: 'is-num' }, fmtPct(pct, 2))
          ]));
        });

        var eduRows = el('tbody');
        Object.keys(curS.education).forEach(function (k, i) {
          var v = curS.education[k];
          var pct = isFiniteNum(v) ? (v / curS.total) * 100 : 0;
          eduRows.appendChild(el('tr', null, [
            el('td', null, [
              k,
              el('span', { className: 'dns-rep-mini-bar' }, [el('span', { className: 'dns-rep-mini-fill', style: { width: Math.max(0, Math.min(100, pct)).toFixed(1) + '%', background: EXTRA_PALETTE[i % EXTRA_PALETTE.length] } })])
            ]),
            el('td', { className: 'is-num' }, fmtCount(v)),
            el('td', { className: 'is-num' }, fmtPct(pct, 2))
          ]));
        });

        detSec.appendChild(el('div', { className: 'dns-rep-split' }, [
          el('div', { className: 'dns-rep-table-wrap' }, [
            el('table', { className: 'dns-rep-table' }, [
              el('thead', null, [el('tr', null, [el('th', null, '专业岗位（原报分类）'), el('th', { className: 'is-num' }, '人数'), el('th', { className: 'is-num' }, '占比')])]),
              roleRows
            ])
          ]),
          el('div', { className: 'dns-rep-table-wrap' }, [
            el('table', { className: 'dns-rep-table' }, [
              el('thead', null, [el('tr', null, [el('th', null, '学历构成（原报分类）'), el('th', { className: 'is-num' }, '人数'), el('th', { className: 'is-num' }, '占比')])]),
              eduRows
            ])
          ])
        ]));
        bodyNode.appendChild(detSec);
      }
    }

    function render() {
      saveRepPrefs();
      clearNode(barNode);
      clearNode(bodyNode);
      if (state.mode === 'finance') renderFinanceView();
      else renderStaffView();
    }

    render();

    var api = {
      ok: true,
      version: VERSION,
      page: page,
      getMode: function () { return state.mode; },
      switchMode: function (m) { switchMode(m, false); },
      getTerms: function () { return allTerms.slice(); },
      unmount: function () { return unmount(root); }
    };

    var rec = { cleanups: cleanups, state: state, api: api };
    if (INSTANCES) INSTANCES.set(root, rec);
    else root.__dnsReportsInst = rec;

    return api;
  }

  global.DNSReports = {
    version: VERSION,
    mount: mount,
    unmount: unmount
  };
})(typeof window !== 'undefined' ? window : globalThis);
