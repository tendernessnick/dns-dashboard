/* 看板/运营工具/ops.js
 * DNS 五部门日常运营测算工具模块（订单与物流 / 财务汇率 / 人均产值与利润）
 * 挂载接口：window.DNSOps.mount(root, { page, data, initial }) / unmount(root)
 * page 支持：'index' | 'marketing' | 'product' | 'design' | 'hr'
 * initial 支持：'orders' | 'fx' | 'people'（默认 'orders'）
 * 约束：
 *  - 零自动挂载、幂等、独立作用域（[data-dns-ops]）、纯 DOM textContent 防 XSS
 *  - 输入的公司业务数据仅存闭包内存，绝不写入 URL、localStorage、sessionStorage、cookie、console 或全局变量
 *  - 零第三方依赖、零网络请求、兼容 HTML 内联与离线单文件版（不含闭合脚本标签字面量）
 *  - 公开招聘画像及职位挂牌量不得用于在岗人数的计算
 *  - 严禁将 USD 离岸价（P23 USDCNH）与官方中间价（P21）混用或互相替代
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0-20261227';
  var VALID_PAGES = { index: '战略', marketing: '市场', product: '产品', design: '设计', hr: '人力' };
  var VALID_TOOLS = [
    { key: 'orders', label: '订单与物流' },
    { key: 'fx', label: '财务汇率' },
    { key: 'people', label: '人均产值利润' }
  ];
  var VALID_TOOL_MAP = { orders: true, fx: true, people: true };
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null;

  var STAGE_META = {
    submit: { key: 'submit', label: '提交', def: '客户或渠道发起采购/销售意向单，尚未完成库存或信用锁定。' },
    lock: { key: 'lock', label: '锁单', def: '完成价格、交付条款、信用或物料预留确认，进入不可随意变更状态。' },
    order: { key: 'order', label: '下单', def: '正式下达 ERP/工厂排产或采购订单，产生正式交期承诺。' },
    ship: { key: 'ship', label: '发货', def: '货品离仓/装船发运，形成实际发货日与在途状态。' },
    arrive: { key: 'arrive', label: '到港', def: '海运/跨境干线抵达目的港或清关口岸（国内履约可跳过）。' },
    receive: { key: 'receive', label: '签收', def: '客户/目的地仓确认收货，计入已完成履约集合。' }
  };

  var FLOW_PRESETS = {
    std_export: {
      key: 'std_export',
      label: '标准跨境：提交 → 锁单 → 下单 → 发货 → 到港 → 签收',
      stages: ['submit', 'lock', 'order', 'ship', 'arrive', 'receive']
    },
    order_first: {
      key: 'order_first',
      label: '先下单后锁单：提交 → 下单 → 锁单 → 发货 → 到港 → 签收',
      stages: ['submit', 'order', 'lock', 'ship', 'arrive', 'receive']
    },
    domestic: {
      key: 'domestic',
      label: '国内履约（无到港）：提交 → 锁单 → 下单 → 发货 → 签收',
      stages: ['submit', 'lock', 'order', 'ship', 'receive']
    }
  };

  var CSV_TEMPLATE_HEADERS = [
    '订单ID',
    '数量',
    '金额',
    '币种',
    '运输方式',
    '提交日期',
    '锁单日期',
    '下单日期',
    '计划发货日期',
    '实际发货日期',
    '计划到港日期',
    '承诺抵达日期',
    '预计抵达ETA',
    '实际到港日期',
    '签收日期',
    '备注'
  ];

  var FX_SERIES_DEFS = [
    { key: 'P21', code: 'USD', pair: 'USD → CNY', label: '美元兑人民币中间价', unitNote: '1 美元 = x 人民币（官方中间价）', kind: 'official', fallbackSrc: '中国货币网' },
    { key: 'P24', code: 'EUR', pair: 'EUR → CNY', label: '欧元兑人民币', unitNote: '1 欧元 = x 人民币（参考价）', kind: 'ref', fallbackSrc: '新浪财经' },
    { key: 'P25', code: 'GBP', pair: 'GBP → CNY', label: '英镑兑人民币', unitNote: '1 英镑 = x 人民币（参考价）', kind: 'ref', fallbackSrc: '新浪财经' }
  ];

  /* ==================== 纯工具函数（零副作用、零 DOM 污染） ==================== */
  function isNumStr(s) {
    if (s === null || s === undefined) return false;
    var t = String(s).trim().replace(/,/g, '');
    if (t === '') return false;
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t);
  }

  function parseNum(s) {
    if (typeof s === 'number') return isFinite(s) ? s : null;
    if (!isNumStr(s)) return null;
    var n = Number(String(s).trim().replace(/,/g, ''));
    return isFinite(n) ? n : null;
  }

  function parseNonEmptyText(s) {
    return s === null || s === undefined ? '' : String(s).trim();
  }

  function fmtNum(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var d = typeof digits === 'number' ? digits : 2;
    var fixed = n.toFixed(d);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function exportNumber(n, digits) {
    return typeof n === 'number' && isFinite(n) ? Number(n.toFixed(digits)) : '';
  }

  function fmtPct(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return fmtNum(n, typeof digits === 'number' ? digits : 2) + '%';
  }

  function fmtSignedNum(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var s = fmtNum(n, digits);
    return n > 0 ? '+' + s : s;
  }

  function parseStrictDate(raw) {
    var s = parseNonEmptyText(raw);
    if (!s) return { state: 'empty', iso: '', ms: null };
    var m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
    if (!m) return { state: 'invalid', iso: s, ms: null, reason: '格式须为 YYYY-MM-DD' };
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) {
      return { state: 'invalid', iso: s, ms: null, reason: '日期越界（不可能日期）' };
    }
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      return { state: 'invalid', iso: s, ms: null, reason: '不存在的日历日期' };
    }
    var iso = String(y).padStart(4, '0') + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    return { state: 'valid', iso: iso, ms: dt.getTime() };
  }

  function diffDays(startMs, endMs) {
    if (startMs === null || endMs === null) return null;
    return Math.round((endMs - startMs) / 86400000);
  }

  function addDaysIso(ms, days) {
    if (ms === null || !isFinite(days)) return '—';
    var dt = new Date(ms + Math.round(days) * 86400000);
    return (
      String(dt.getUTCFullYear()).padStart(4, '0') +
      '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }

  function todayLocalIso() {
    var now = new Date();
    return (
      String(now.getFullYear()).padStart(4, '0') +
      '-' +
      String(now.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(now.getDate()).padStart(2, '0')
    );
  }

  function calcMedian(arr) {
    if (!arr.length) return null;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function csvSafeCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return isFinite(value) ? String(value) : '';
    var s = String(value);
    // 防 CSV 公式注入：文本以 =、+、-、@、制表符、回车开头时前置单引号（保留纯数字仅在传入 number 类型时免转义）
    if (/^[\s]*[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildCsvText(headers, rows) {
    var lines = [headers.map(csvSafeCell).join(',')];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(csvSafeCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  function parseCsvText(text) {
    var raw = String(text || '').replace(/^\uFEFF/, '');
    var rows = [];
    var row = [];
    var cell = '';
    var inQuote = false;
    for (var i = 0; i < raw.length; i++) {
      var ch = raw.charAt(i);
      if (inQuote) {
        if (ch === '"') {
          if (i + 1 < raw.length && raw.charAt(i + 1) === '"') {
            cell += '"';
            i++;
          } else {
            inQuote = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuote = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r') {
        if (i + 1 < raw.length && raw.charAt(i + 1) === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(function (r) {
      return r.some(function (c) { return parseNonEmptyText(c) !== ''; });
    });
  }

  function triggerDownload(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(url);
      }, 200);
      return true;
    } catch (e) {
      return false;
    }
  }

  function copyText(text, onDone) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        onDone(true, '已复制测算摘要到剪贴板（仅本地操作）');
      }, function () {
        onDone(false, '剪贴板权限受限，请改用「导出 MD / CSV」或手动复制');
      });
    } else {
      onDone(false, '当前离线环境不支持自动剪贴板，请使用「导出 MD / CSV」保存');
    }
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'className') node.className = v;
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  /* ==================== DDATA 汇率读取与资格闸门 ==================== */
  function readFxSeries(data, pKey, fallbackSrc) {
    if (!data || typeof data !== 'object') {
      return { key: pKey, eligible: false, status: 'missing', statusLabel: '未传 DDATA', reason: '页面未传入 DDATA 数据对象', value: null, date: '', src: fallbackSrc || '', fresh: null, verification: 'unknown', ageDays: null, slaDays: null };
    }
    var s = data[pKey];
    var f = (data._freshness && typeof data._freshness === 'object') ? data._freshness[pKey] : null;
    if (!s || typeof s !== 'object' || !Array.isArray(s.rows) || s.rows.length === 0) {
      return { key: pKey, eligible: false, status: 'missing', statusLabel: '缺序列', reason: 'DDATA.' + pKey + ' 缺失或无观测行', value: null, date: '', src: (s && s.src) || fallbackSrc || '', fresh: f, verification: (f && f.verification_status) || 'unknown', ageDays: f ? f.age_days : null, slaDays: f ? f.sla_days : null };
    }
    var latestRow = null;
    for (var i = s.rows.length - 1; i >= 0; i--) {
      var r = s.rows[i];
      if (Array.isArray(r) && r.length >= 2) {
        latestRow = r;
        break;
      }
    }
    if (!latestRow) {
      return { key: pKey, eligible: false, status: 'missing', statusLabel: '无有效行', reason: 'DDATA.' + pKey + ' 未找到有效数值行', value: null, date: '', src: s.src || fallbackSrc || '', fresh: f, verification: (f && f.verification_status) || 'unknown', ageDays: f ? f.age_days : null, slaDays: f ? f.sla_days : null };
    }
    var dateParsed = parseStrictDate(latestRow[0]);
    var val = parseNum(latestRow[1]);
    var src = s.src || fallbackSrc || '未知来源';
    var fStatus = f && f.freshness_status ? String(f.freshness_status) : 'unknown';
    var cStatus = f && f.collect_status ? String(f.collect_status) : 'unknown';
    var verStatus = f && f.verification_status ? String(f.verification_status) : 'unknown';
    var retained = Boolean(f && (f.retained_previous || f.retained_futures));
    var overdue = f && typeof f.overdue_days === 'number' ? f.overdue_days : 0;

    if (dateParsed.state !== 'valid') {
      return { key: pKey, eligible: false, status: 'invalid', statusLabel: '日期无效', reason: pKey + ' 最新观测日期无效：' + (dateParsed.iso || '空'), value: val, date: String(latestRow[0] || ''), src: src, fresh: f, verification: verStatus, ageDays: f ? f.age_days : null, slaDays: f ? f.sla_days : null };
    }
    if (val === null || val <= 0) {
      return { key: pKey, eligible: false, status: 'invalid', statusLabel: '报价无效', reason: pKey + ' 最新值缺失或非正数', value: null, date: dateParsed.iso, src: src, fresh: f, verification: verStatus, ageDays: f ? f.age_days : null, slaDays: f ? f.sla_days : null };
    }
    if (!f) {
      return { key: pKey, eligible: false, status: 'unknown', statusLabel: '缺新鲜度元数据', reason: '缺少 _freshness.' + pKey + '，拒绝自动填充正式结果', value: val, date: dateParsed.iso, src: src, fresh: null, verification: 'unknown', ageDays: null, slaDays: null };
    }
    if (cStatus !== 'success') {
      return { key: pKey, eligible: false, status: 'failed', statusLabel: '采集失败', reason: 'collect_status=' + cStatus + '，不可自动填充正式结果', value: val, date: dateParsed.iso, src: src, fresh: f, verification: verStatus, ageDays: f.age_days, slaDays: f.sla_days };
    }
    if (retained) {
      return { key: pKey, eligible: false, status: 'retained', statusLabel: '旧值留存', reason: '存在留值标记（retained_previous/futures），禁止自动填入正式结果', value: val, date: dateParsed.iso, src: src, fresh: f, verification: verStatus, ageDays: f.age_days, slaDays: f.sla_days };
    }
    if (fStatus !== 'fresh' || overdue > 0) {
      return { key: pKey, eligible: false, status: 'stale', statusLabel: '已过期/非鲜', reason: 'freshness_status=' + fStatus + (overdue > 0 ? '，超期 ' + overdue + ' 天' : '') + '，不可自动填充', value: val, date: dateParsed.iso, src: src, fresh: f, verification: verStatus, ageDays: f.age_days, slaDays: f.sla_days };
    }
    return {
      key: pKey,
      eligible: true,
      status: 'fresh',
      statusLabel: '合格可用',
      reason: '观测新鲜且采集成功（' + (verStatus === 'pass' ? '已核验' : '未双源核验·参考') + '）',
      value: val,
      date: dateParsed.iso,
      src: src,
      fresh: f,
      verification: verStatus,
      ageDays: typeof f.age_days === 'number' ? f.age_days : null,
      slaDays: typeof f.sla_days === 'number' ? f.sla_days : null
    };
  }

  /* ==================== 核心纯计算引擎 ==================== */
  function createEmptyOrderRow(seq) {
    return {
      _uid: 'r' + seq,
      orderId: '',
      qty: '',
      amount: '',
      currency: 'USD',
      mode: '海运',
      submit: '',
      lock: '',
      order: '',
      planShip: '',
      ship: '',
      planArrive: '',
      promiseArrive: '',
      eta: '',
      arrive: '',
      receive: '',
      note: ''
    };
  }

  function createEmptyDeptRow(seq) {
    return {
      _uid: 'd' + seq,
      name: '',
      startHead: '',
      endHead: '',
      avgHead: '',
      output: '',
      revenue: '',
      profit: ''
    };
  }

  function evaluateFunnel(presetKey, stageInputs) {
    var preset = FLOW_PRESETS[presetKey] || FLOW_PRESETS.std_export;
    var stages = preset.stages;
    var parsed = [];
    var errors = [];
    var inversions = [];
    var anyValue = false;

    for (var i = 0; i < stages.length; i++) {
      var sk = stages[i];
      var raw = stageInputs[sk] || { orders: '', qty: '', amount: '' };
      var ord = raw.orders === '' ? null : parseNum(raw.orders);
      var qty = raw.qty === '' ? null : parseNum(raw.qty);
      var amt = raw.amount === '' ? null : parseNum(raw.amount);

      if (raw.orders !== '' && (ord === null || ord < 0 || Math.floor(ord) !== ord)) {
        errors.push(STAGE_META[sk].label + '「订单数」须为非负整数');
      }
      if (raw.qty !== '' && (qty === null || qty < 0)) {
        errors.push(STAGE_META[sk].label + '「数量」须为非负数');
      }
      if (raw.amount !== '' && (amt === null || amt < 0)) {
        errors.push(STAGE_META[sk].label + '「金额」须为非负数');
      }
      if (raw.orders !== '' || raw.qty !== '' || raw.amount !== '') anyValue = true;
      parsed.push({ key: sk, label: STAGE_META[sk].label, orders: ord, qty: qty, amount: amt });
    }

    if (errors.length > 0) {
      return { ok: false, empty: false, errors: errors, inversions: [], rows: [], summary: null };
    }
    if (!anyValue) {
      return { ok: true, empty: true, errors: [], inversions: [], rows: parsed.map(function(r){ r.convOrders = null; r.gapOrders = null; return r; }), summary: null };
    }

    var rowsOut = [];
    for (var j = 0; j < parsed.length; j++) {
      var cur = parsed[j];
      var prev = j > 0 ? parsed[j - 1] : null;
      var convOrders = null;
      var convQty = null;
      var convAmt = null;
      var gapOrders = null;
      var gapQty = null;
      var gapAmt = null;
      var flag = null;

      if (prev) {
        if (prev.orders !== null && cur.orders !== null) {
          gapOrders = prev.orders - cur.orders;
          if (prev.orders > 0) convOrders = (cur.orders / prev.orders) * 100;
          if (cur.orders > prev.orders) {
            inversions.push(cur.label + '订单数(' + cur.orders + ') > ' + prev.label + '订单数(' + prev.orders + ')');
            flag = 'stop';
          }
        }
        if (prev.qty !== null && cur.qty !== null) {
          gapQty = prev.qty - cur.qty;
          if (prev.qty > 0) convQty = (cur.qty / prev.qty) * 100;
          if (cur.qty > prev.qty) {
            inversions.push(cur.label + '数量(' + cur.qty + ') > ' + prev.label + '数量(' + prev.qty + ')');
            flag = 'stop';
          }
        }
        if (prev.amount !== null && cur.amount !== null) {
          gapAmt = prev.amount - cur.amount;
          if (prev.amount > 0) convAmt = (cur.amount / prev.amount) * 100;
          if (cur.amount > prev.amount) {
            inversions.push(cur.label + '金额(' + cur.amount + ') > ' + prev.label + '金额(' + prev.amount + ')');
            flag = 'stop';
          }
        }
      }
      rowsOut.push({
        key: cur.key,
        label: cur.label,
        orders: cur.orders,
        qty: cur.qty,
        amount: cur.amount,
        convOrders: convOrders,
        convQty: convQty,
        convAmt: convAmt,
        gapOrders: gapOrders,
        gapQty: gapQty,
        gapAmt: gapAmt,
        flag: flag
      });
    }

    function findStage(key) {
      for (var k = 0; k < parsed.length; k++) if (parsed[k].key === key) return parsed[k];
      return null;
    }
    var first = parsed[0];
    var sLock = findStage('lock');
    var sOrder = findStage('order');
    var sShip = findStage('ship');
    var sReceive = findStage('receive');

    function rate(numObj, denObj) {
      if (!numObj || !denObj || numObj.orders === null || denObj.orders === null || denObj.orders <= 0) return null;
      return (numObj.orders / denObj.orders) * 100;
    }

    var lockRateDen = (presetKey === 'order_first' && sOrder) ? sOrder : first;
    var orderRateDen = (presetKey === 'order_first') ? first : (sLock || first);
    var backlogOrd = (sOrder && sShip && sOrder.orders !== null && sShip.orders !== null) ? (sOrder.orders - sShip.orders) : null;
    var backlogQty = (sOrder && sShip && sOrder.qty !== null && sShip.qty !== null) ? (sOrder.qty - sShip.qty) : null;
    var backlogAmt = (sOrder && sShip && sOrder.amount !== null && sShip.amount !== null) ? (sOrder.amount - sShip.amount) : null;

    return {
      ok: true,
      empty: false,
      errors: [],
      inversions: inversions,
      rows: rowsOut,
      summary: {
        lockRate: rate(sLock, lockRateDen),
        lockDenLabel: lockRateDen ? lockRateDen.label : '',
        orderRate: rate(sOrder, orderRateDen),
        orderDenLabel: orderRateDen ? orderRateDen.label : '',
        e2eRate: rate(sReceive, first),
        firstLabel: first ? first.label : '',
        backlogOrders: backlogOrd,
        backlogQty: backlogQty,
        backlogAmount: backlogAmt
      }
    };
  }

  function evaluateOrders(rawRows, presetKey, asOfRaw, delayDaysRaw) {
    var preset = FLOW_PRESETS[presetKey] || FLOW_PRESETS.std_export;
    var stageSeq = preset.stages;
    var asOfParsed = parseStrictDate(asOfRaw);
    var delayDays = delayDaysRaw === '' ? 0 : parseNum(delayDaysRaw);
    var globalErrors = [];

    if (asOfRaw !== '' && asOfParsed.state === 'invalid') {
      globalErrors.push('统计基准日期无效：' + asOfParsed.reason + '（' + asOfRaw + '）');
    }
    if (delayDays === null || delayDays < 0 || delayDays > 365 || Math.floor(delayDays) !== delayDays) {
      globalErrors.push('延误压力测试天数须为 0–365 之间的整数');
      delayDays = 0;
    }

    var activeRows = rawRows.filter(function (r) {
      return (
        parseNonEmptyText(r.orderId) ||
        parseNonEmptyText(r.qty) ||
        parseNonEmptyText(r.amount) ||
        parseNonEmptyText(r.submit) ||
        parseNonEmptyText(r.lock) ||
        parseNonEmptyText(r.order) ||
        parseNonEmptyText(r.planShip) ||
        parseNonEmptyText(r.ship) ||
        parseNonEmptyText(r.planArrive) ||
        parseNonEmptyText(r.promiseArrive) ||
        parseNonEmptyText(r.eta) ||
        parseNonEmptyText(r.arrive) ||
        parseNonEmptyText(r.receive)
      );
    });

    if (activeRows.length === 0) {
      return { ok: globalErrors.length === 0, empty: true, globalErrors: globalErrors, asOf: asOfParsed, delayDays: delayDays, rawCount: 0, uniqueCount: 0, dupGroups: 0, orders: [], currencies: [], mixedCurrency: false, stats: null };
    }

    // 按订单标识分组防重复（无 ID 的行独立按行键处理并标记缺 ID）
    var groups = Object.create(null);
    var groupOrder = [];
    var dupGroups = 0;
    var currenciesSet = Object.create(null);

    for (var i = 0; i < activeRows.length; i++) {
      var r = activeRows[i];
      var oid = parseNonEmptyText(r.orderId);
      var gk = oid ? 'ID:' + oid : 'MISSING:' + r._uid;
      if (!groups[gk]) {
        groups[gk] = { key: gk, orderId: oid || '（未填ID-' + (i + 1) + '）', missingId: !oid, rows: [] };
        groupOrder.push(gk);
      }
      groups[gk].rows.push({ row: r, rowIndex: i + 1 });
    }

    var evaluated = [];
    for (var g = 0; g < groupOrder.length; g++) {
      var grp = groups[groupOrder[g]];
      if (!grp.missingId && grp.rows.length > 1) dupGroups++;

      var issues = [];
      var severity = 0; // 0=normal, 1=warn, 2=stop
      var qtySum = 0;
      var hasQty = false;
      var amtSum = 0;
      var hasAmt = false;
      var rowCurSet = Object.create(null);
      var modes = Object.create(null);
      var dateAgg = {
        submit: null, lock: null, order: null, planShip: null, ship: null,
        planArrive: null, promiseArrive: null, eta: null, arrive: null, receive: null
      };
      var dateConflicts = [];

      var dateFields = ['submit', 'lock', 'order', 'planShip', 'ship', 'planArrive', 'promiseArrive', 'eta', 'arrive', 'receive'];
      var dateLabels = {
        submit: '提交', lock: '锁单', order: '下单', planShip: '计划发货', ship: '实际发货',
        planArrive: '计划到港', promiseArrive: '承诺抵达', eta: '预计ETA', arrive: '实际到港', receive: '签收'
      };

      for (var ri = 0; ri < grp.rows.length; ri++) {
        var rr = grp.rows[ri].row;
        var rowIdx = grp.rows[ri].rowIndex;
        var cur = (parseNonEmptyText(rr.currency) || '未填').toUpperCase();
        rowCurSet[cur] = true;
        currenciesSet[cur] = true;
        var mode = parseNonEmptyText(rr.mode) || '海运';
        modes[mode] = true;

        if (parseNonEmptyText(rr.qty) !== '') {
          var qv = parseNum(rr.qty);
          if (qv === null || qv < 0) {
            issues.push('第' + rowIdx + '行数量无效');
            severity = 2;
          } else {
            qtySum += qv;
            hasQty = true;
          }
        }
        if (parseNonEmptyText(rr.amount) !== '') {
          var av = parseNum(rr.amount);
          if (av === null || av < 0) {
            issues.push('第' + rowIdx + '行金额无效');
            severity = 2;
          } else {
            amtSum += av;
            hasAmt = true;
          }
        }

        for (var df = 0; df < dateFields.length; df++) {
          var fk = dateFields[df];
          var dp = parseStrictDate(rr[fk]);
          if (dp.state === 'invalid') {
            issues.push('第' + rowIdx + '行「' + dateLabels[fk] + '」' + dp.reason + '(' + dp.iso + ')');
            severity = 2;
          } else if (dp.state === 'valid') {
            if (!dateAgg[fk]) {
              dateAgg[fk] = dp;
            } else if (dateAgg[fk].iso !== dp.iso) {
              dateConflicts.push(dateLabels[fk] + ':' + dateAgg[fk].iso + ' vs ' + dp.iso);
            }
          }
        }
      }

      if (grp.missingId) {
        issues.push('缺订单ID（未参与跨行去重）');
        severity = Math.max(severity, 1);
      }
      if (!grp.missingId && grp.rows.length > 1) {
        issues.push('同ID重复 ' + grp.rows.length + ' 行，已按订单合并计 1 单（数量/金额已汇总）');
        severity = Math.max(severity, 1);
      }
      if (dateConflicts.length > 0) {
        issues.push('同ID日期冲突：' + dateConflicts.join('；'));
        severity = 2;
      }
      var rowCurList = Object.keys(rowCurSet);
      if (rowCurList.length > 1) {
        issues.push('同ID混用币种(' + rowCurList.join('/') + ')，金额禁止硬加总');
        severity = 2;
        hasAmt = false;
        amtSum = null;
      }

      // 阶段顺序与日期倒挂检查（严格不静默调整！）
      var prevSeen = null;
      for (var sIdx = 0; sIdx < stageSeq.length; sIdx++) {
        var sk = stageSeq[sIdx];
        var sd = dateAgg[sk];
        if (!sd) continue;
        if (prevSeen && sd.ms < prevSeen.ms) {
          issues.push('阶段倒挂：' + STAGE_META[sk].label + '(' + sd.iso + ') 早于 ' + STAGE_META[prevSeen.key].label + '(' + prevSeen.iso + ')');
          severity = 2;
        }
        prevSeen = { key: sk, ms: sd.ms, iso: sd.iso };
      }

      // 履约集合判定（已完成 vs 在途未完成 vs 未发货待履约）
      var isCompleted = Boolean(dateAgg.receive);
      var isInTransit = !isCompleted && Boolean(dateAgg.ship);
      var isPendingShip = !isCompleted && !isInTransit;
      var statusLabel = isCompleted ? '已完成' : (isInTransit ? '在途未完成' : '未发货/欠交');

      // 自然日计算（绝不混用已完成与未完成！）
      var orderToShipDays = (dateAgg.order && dateAgg.ship) ? diffDays(dateAgg.order.ms, dateAgg.ship.ms) : null;
      var transitCompletedDays = (isCompleted && dateAgg.ship && dateAgg.receive) ? diffDays(dateAgg.ship.ms, dateAgg.receive.ms) : null;
      var transitActiveDays = (isInTransit && dateAgg.ship && asOfParsed.state === 'valid') ? diffDays(dateAgg.ship.ms, asOfParsed.ms) : null;
      if (transitActiveDays !== null && transitActiveDays < 0) {
        issues.push('基准日(' + asOfParsed.iso + ')早于发货日(' + dateAgg.ship.iso + ')');
        severity = Math.max(severity, 1);
      }

      // 海运计划 / 实际 / 承诺 / ETA 偏差
      var refArrive = dateAgg.arrive || dateAgg.eta || null;
      var planArriveDiff = (refArrive && dateAgg.planArrive) ? diffDays(dateAgg.planArrive.ms, refArrive.ms) : null;
      var promiseDiff = (refArrive && dateAgg.promiseArrive) ? diffDays(dateAgg.promiseArrive.ms, refArrive.ms) : null;
      var shipPlanDiff = (dateAgg.ship && dateAgg.planShip) ? diffDays(dateAgg.planShip.ms, dateAgg.ship.ms) : null;

      // 超期（基于用户提供的基准日期或承诺抵达日）
      var isOverdue = false;
      var overdueDays = 0;
      if (!isCompleted) {
        if (dateAgg.promiseArrive && asOfParsed.state === 'valid' && asOfParsed.ms > dateAgg.promiseArrive.ms) {
          isOverdue = true;
          overdueDays = diffDays(dateAgg.promiseArrive.ms, asOfParsed.ms);
        } else if (isPendingShip && dateAgg.planShip && asOfParsed.state === 'valid' && asOfParsed.ms > dateAgg.planShip.ms) {
          isOverdue = true;
          overdueDays = diffDays(dateAgg.planShip.ms, asOfParsed.ms);
        }
      }

      // 延误压力测试（仅作用于未完成且已填 ETA / 承诺 / 计划到港的在途或待到港单）
      var stressEtaIso = null;
      var stressOverdueDays = null;
      var stressFlag = false;
      var stressNew = false;
      if (!isCompleted && !dateAgg.arrive && delayDays > 0) {
        var baseEta = dateAgg.eta || dateAgg.planArrive || null;
        if (baseEta) {
          var stressedMs = baseEta.ms + Math.round(delayDays) * 86400000;
          stressEtaIso = addDaysIso(baseEta.ms, delayDays);
          if (dateAgg.promiseArrive && stressedMs > dateAgg.promiseArrive.ms) {
            stressOverdueDays = diffDays(dateAgg.promiseArrive.ms, stressedMs);
            stressFlag = true;
            // 原来已超期、或原 ETA 就晚于承诺的订单，只保留压力后总超期，不再次计入新增。
            stressNew = !isOverdue && baseEta.ms <= dateAgg.promiseArrive.ms;
          }
        }
      }

      if (isOverdue) severity = Math.max(severity, 2);
      else if (stressFlag) severity = Math.max(severity, 1);

      evaluated.push({
        orderId: grp.orderId,
        rawRows: grp.rows.length,
        qty: hasQty ? qtySum : null,
        amount: hasAmt ? amtSum : null,
        currency: rowCurList.length === 1 ? rowCurList[0] : '混合',
        mode: Object.keys(modes).join('/'),
        dates: dateAgg,
        statusLabel: statusLabel,
        isCompleted: isCompleted,
        isInTransit: isInTransit,
        isPendingShip: isPendingShip,
        orderToShipDays: orderToShipDays,
        transitCompletedDays: transitCompletedDays,
        transitActiveDays: transitActiveDays,
        shipPlanDiff: shipPlanDiff,
        planArriveDiff: planArriveDiff,
        promiseDiff: promiseDiff,
        isOverdue: isOverdue,
        overdueDays: overdueDays,
        stressEtaIso: stressEtaIso,
        stressOverdueDays: stressOverdueDays,
        stressFlag: stressFlag,
        stressNew: stressNew,
        issues: issues,
        severity: severity
      });
    }

    var currencies = Object.keys(currenciesSet);
    var mixedCurrency = currencies.length > 1;
    var sumQty = 0;
    var qtySeen = false;
    var sumAmt = 0;
    var amtSeen = false;
    var backlogAmt = 0;
    var backlogQty = 0;
    var backlogOrders = 0;
    var inTransitOrders = 0;
    var completedOrders = 0;
    var overdueOrders = 0;
    var issueOrders = 0;
    var stressHitOrders = 0;
    var stressLateOrders = 0;
    var o2sArr = [];
    var tDoneArr = [];
    var tActiveArr = [];

    for (var m = 0; m < evaluated.length; m++) {
      var o = evaluated[m];
      if (o.qty !== null) { sumQty += o.qty; qtySeen = true; }
      if (!mixedCurrency && o.amount !== null) { sumAmt += o.amount; amtSeen = true; }
      if (o.isCompleted) {
        completedOrders++;
        if (o.transitCompletedDays !== null && o.transitCompletedDays >= 0) tDoneArr.push(o.transitCompletedDays);
      } else if (o.isInTransit) {
        inTransitOrders++;
        if (o.transitActiveDays !== null && o.transitActiveDays >= 0) tActiveArr.push(o.transitActiveDays);
      } else {
        backlogOrders++;
        if (o.qty !== null) backlogQty += o.qty;
        if (!mixedCurrency && o.amount !== null) backlogAmt += o.amount;
      }
      if (o.orderToShipDays !== null && o.orderToShipDays >= 0) o2sArr.push(o.orderToShipDays);
      if (o.isOverdue) overdueOrders++;
      if (o.issues.length > 0) issueOrders++;
      if (o.stressNew) stressHitOrders++;
      if (o.stressFlag) stressLateOrders++;
    }

    // 优先跟进排序：严重度高 → 超期天数多 → 压力超期天数多 → 订单ID
    var priorityList = evaluated.slice().sort(function (a, b) {
      if (b.severity !== a.severity) return b.severity - a.severity;
      if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
      var sa = a.stressOverdueDays || 0;
      var sb = b.stressOverdueDays || 0;
      if (sb !== sa) return sb - sa;
      return String(a.orderId).localeCompare(String(b.orderId));
    });

    function avg(arr) {
      if (!arr.length) return null;
      var t = 0;
      for (var x = 0; x < arr.length; x++) t += arr[x];
      return t / arr.length;
    }

    return {
      ok: globalErrors.length === 0,
      empty: false,
      globalErrors: globalErrors,
      asOf: asOfParsed,
      delayDays: delayDays,
      rawCount: activeRows.length,
      uniqueCount: evaluated.length,
      dupGroups: dupGroups,
      orders: priorityList,
      currencies: currencies,
      mixedCurrency: mixedCurrency,
      stats: {
        totalQty: qtySeen ? sumQty : null,
        totalAmt: (!mixedCurrency && amtSeen) ? sumAmt : null,
        completedOrders: completedOrders,
        inTransitOrders: inTransitOrders,
        backlogOrders: backlogOrders,
        backlogQty: backlogQty,
        backlogAmt: mixedCurrency ? null : backlogAmt,
        overdueOrders: overdueOrders,
        issueOrders: issueOrders,
        stressHitOrders: stressHitOrders,
        stressLateOrders: stressLateOrders,
        o2sAvg: avg(o2sArr),
        o2sMedian: calcMedian(o2sArr),
        o2sN: o2sArr.length,
        tDoneAvg: avg(tDoneArr),
        tDoneMedian: calcMedian(tDoneArr),
        tDoneN: tDoneArr.length,
        tActiveAvg: avg(tActiveArr),
        tActiveMedian: calcMedian(tActiveArr),
        tActiveN: tActiveArr.length
      }
    };
  }

  function evaluateFx(state, seriesMap) {
    var def = FX_SERIES_DEFS[0];
    for (var i = 0; i < FX_SERIES_DEFS.length; i++) {
      if (FX_SERIES_DEFS[i].key === state.seriesKey) { def = FX_SERIES_DEFS[i]; break; }
    }
    var srcInfo = seriesMap[def.key];
    var errors = [];
    var warnings = [];

    var activeRate = null;
    var rateSourceTag = '';
    var isAssumptionRate = false;

    if (state.rateMode === 'manual') {
      if (parseNonEmptyText(state.manualRate) === '') {
        errors.push('请输入人工锁汇汇率（大于 0）');
      } else {
        var mr = parseNum(state.manualRate);
        if (mr === null || mr <= 0) errors.push('人工锁汇汇率须为大于 0 的数字');
        else {
          activeRate = mr;
          rateSourceTag = '人工锁汇' + (parseNonEmptyText(state.lockDate) ? ' · ' + parseNonEmptyText(state.lockDate) : '');
          isAssumptionRate = true;
        }
      }
    } else {
      if (srcInfo && srcInfo.eligible) {
        activeRate = srcInfo.value;
        rateSourceTag = srcInfo.key + ' · ' + srcInfo.src + ' · ' + srcInfo.date;
        if (srcInfo.verification !== 'pass') {
          warnings.push(srcInfo.key + ' 当前核验状态为「' + srcInfo.verification + '」（未双源核验），仅供描述与测算参考。');
        }
      } else {
        errors.push((srcInfo ? srcInfo.key + ' 不可自动填入正式结果：' + srcInfo.reason : '无可用汇率源') + '。请切换「人工锁汇」显式输入合同/假设汇率。');
      }
    }

    var amount = null;
    if (parseNonEmptyText(state.amount) !== '') {
      var amt = parseNum(state.amount);
      if (amt === null || amt < 0) errors.push('换算金额须为非负数');
      else amount = amt;
    }

    var scenarioRate = null;
    if (state.scenarioMode === 'direct') {
      if (parseNonEmptyText(state.scenarioRate) !== '') {
        var sr = parseNum(state.scenarioRate);
        if (sr === null || sr <= 0) errors.push('情景汇率须为大于 0 的数字');
        else scenarioRate = sr;
      }
    } else {
      var shockPct = parseNonEmptyText(state.shockPct) === '' ? 0 : parseNum(state.shockPct);
      if (shockPct === null || shockPct <= -100 || shockPct > 500) {
        errors.push('波动假设须在 (-100%, +500%] 范围内');
      } else if (activeRate !== null) {
        scenarioRate = activeRate * (1 + shockPct / 100);
      }
    }

    var feeRate = parseNonEmptyText(state.feeRatePct) === '' ? 0 : parseNum(state.feeRatePct);
    if (feeRate === null || feeRate < 0 || feeRate >= 100) errors.push('手续费率须在 [0%, 100%) 范围内');

    var fixedFeeCny = parseNonEmptyText(state.fixedFeeCny) === '' ? 0 : parseNum(state.fixedFeeCny);
    if (fixedFeeCny === null || fixedFeeCny < 0) errors.push('固定人民币费用须为非负数');

    var costCny = parseNonEmptyText(state.costCny) === '' ? null : parseNum(state.costCny);
    if (parseNonEmptyText(state.costCny) !== '' && (costCny === null || costCny < 0)) {
      errors.push('人民币成本须为非负数');
    }

    if (errors.length > 0 || activeRate === null) {
      return { ok: false, def: def, srcInfo: srcInfo, errors: errors, warnings: warnings, base: null, scenario: null, isAssumptionRate: isAssumptionRate, rateSourceTag: rateSourceTag };
    }

    function computeAtRate(rate) {
      if (amount === null) return null;
      var fxAmt = state.direction === 'fx2cny' ? amount : (amount / rate);
      var cnyGross = state.direction === 'fx2cny' ? (amount * rate) : amount;
      var pctFeeCny = cnyGross * (feeRate / 100);
      var totalFeeCny = pctFeeCny + fixedFeeCny;
      var cnyNet = cnyGross - totalFeeCny;
      var grossProfit = costCny !== null ? (cnyNet - costCny) : null;
      var grossMargin = (grossProfit !== null && cnyGross > 0) ? (grossProfit / cnyGross) * 100 : null;
      var netMargin = (grossProfit !== null && cnyNet > 0) ? (grossProfit / cnyNet) * 100 : null;
      var breakevenRate = null;
      if (costCny !== null && state.direction === 'fx2cny' && fxAmt > 0 && (1 - feeRate / 100) > 0) {
        breakevenRate = (costCny + fixedFeeCny) / (fxAmt * (1 - feeRate / 100));
      }
      return {
        rate: rate,
        fxAmt: fxAmt,
        cnyGross: cnyGross,
        totalFeeCny: totalFeeCny,
        cnyNet: cnyNet,
        grossProfit: grossProfit,
        grossMargin: grossMargin,
        netMargin: netMargin,
        breakevenRate: breakevenRate
      };
    }

    var base = computeAtRate(activeRate);
    var scenario = scenarioRate !== null ? computeAtRate(scenarioRate) : null;
    var delta = null;
    if (base && scenario) {
      delta = {
        rateDiff: scenario.rate - base.rate,
        ratePct: ((scenario.rate - base.rate) / base.rate) * 100,
        cnyGrossDiff: scenario.cnyGross - base.cnyGross,
        cnyNetDiff: scenario.cnyNet - base.cnyNet,
        fxDiff: scenario.fxAmt - base.fxAmt,
        profitDiff: (base.grossProfit !== null && scenario.grossProfit !== null) ? (scenario.grossProfit - base.grossProfit) : null,
        marginPpDiff: (base.grossMargin !== null && scenario.grossMargin !== null) ? (scenario.grossMargin - base.grossMargin) : null
      };
    }

    return {
      ok: true,
      def: def,
      srcInfo: srcInfo,
      errors: [],
      warnings: warnings,
      activeRate: activeRate,
      scenarioRate: scenarioRate,
      isAssumptionRate: isAssumptionRate,
      rateSourceTag: rateSourceTag,
      base: base,
      scenario: scenario,
      delta: delta
    };
  }

  function evaluatePeopleEntity(entity, headMode) {
    function emptyResult(){
      return {empty:true,ok:true,head:null,headFormula:'',output:null,revenue:null,profit:null,
              outPerHead:null,revPerHead:null,proPerHead:null,profitMargin:null,errors:[],warnings:[]};
    }
    var errors = [];
    var warnings = [];
    var head = null;
    var headFormula = '';

    if (headMode === 'avg2') {
      var sRaw = parseNonEmptyText(entity.startHead);
      var eRaw = parseNonEmptyText(entity.endHead);
      if (sRaw === '' && eRaw === '') {
        return emptyResult();
      }
      var sh = parseNum(sRaw);
      var eh = parseNum(eRaw);
      if (sRaw === '' || eRaw === '') {
        errors.push('请同时填写期初人数与期末人数');
      } else if (sh === null || eh === null || sh < 0 || eh < 0) {
        errors.push('期初/期末人数须为非负数');
      } else {
        head = (sh + eh) / 2;
        headFormula = '(' + fmtNum(sh, 1) + ' + ' + fmtNum(eh, 1) + ') / 2';
        if (head <= 0) errors.push('期初期末平均人数须大于 0，无法计算人均指标');
      }
    } else {
      var aRaw = parseNonEmptyText(entity.avgHead);
      if (aRaw === '') {
        var anyMoney = parseNonEmptyText(entity.output) !== '' || parseNonEmptyText(entity.revenue) !== '' || parseNonEmptyText(entity.profit) !== '';
        if (!anyMoney) return emptyResult();
        errors.push('请填写期间平均在岗人数（大于 0）');
      } else {
        var ah = parseNum(aRaw);
        if (ah === null || ah <= 0) errors.push('期间平均在岗人数须大于 0（不支持 0/负数/无效值）');
        else {
          head = ah;
          headFormula = '直接录入 ' + fmtNum(ah, 2);
        }
      }
    }

    var outRaw = parseNonEmptyText(entity.output);
    var revRaw = parseNonEmptyText(entity.revenue);
    var proRaw = parseNonEmptyText(entity.profit);

    var output = outRaw === '' ? null : parseNum(outRaw);
    var revenue = revRaw === '' ? null : parseNum(revRaw);
    var profit = proRaw === '' ? null : parseNum(proRaw);

    if (outRaw !== '' && output === null) errors.push('产值不是有效数字');
    if (revRaw !== '' && revenue === null) errors.push('营业收入不是有效数字');
    if (proRaw !== '' && profit === null) errors.push('利润不是有效数字');

    if (output !== null && output < 0) warnings.push('产值为负数，请核对冲红或录入口径。');
    if (revenue !== null && revenue < 0) warnings.push('营业收入为负数（可能系退货冲减），利润率已暂停计算以避免误导。');
    if (profit !== null && revenue !== null && revenue > 0 && profit > revenue) {
      warnings.push('利润高于营收（异常提示：可能含营业外收入/补贴或单位不一致），请复核口径。');
    }
    if (profit !== null && profit < 0) {
      warnings.push('当前期间处于亏损状态（负利润），人均利润按真实负值展示。');
    }

    if (errors.length > 0 || head === null || head <= 0) {
      return { empty: false, ok: false, head: null, headFormula: headFormula, output: output, revenue: revenue, profit: profit, errors: errors, warnings: warnings };
    }

    return {
      empty: false,
      ok: true,
      head: head,
      headFormula: headFormula,
      output: output,
      revenue: revenue,
      profit: profit,
      outPerHead: output !== null ? (output / head) : null,
      revPerHead: revenue !== null ? (revenue / head) : null,
      proPerHead: profit !== null ? (profit / head) : null,
      profitMargin: (profit !== null && revenue !== null && revenue > 0) ? (profit / revenue) * 100 : null,
      outputRevGap: (output !== null && revenue !== null) ? (output - revenue) : null,
      errors: [],
      warnings: warnings
    };
  }

  /* ==================== 主挂载与交互实例 ==================== */
  function createDefaultState(initialTool) {
    return {
      activeTool: initialTool || 'orders',
      rowSeq: 1,
      deptSeq: 1,
      orderSubtab: 'funnel',
      orderPreset: 'std_export',
      orderCurrencyNote: 'USD',
      orderPeriod: '',
      funnel: {
        submit: { orders: '', qty: '', amount: '' },
        lock: { orders: '', qty: '', amount: '' },
        order: { orders: '', qty: '', amount: '' },
        ship: { orders: '', qty: '', amount: '' },
        arrive: { orders: '', qty: '', amount: '' },
        receive: { orders: '', qty: '', amount: '' }
      },
      orderRows: [],
      orderCsvDraft: '',
      orderAsOf: '',
      orderDelayDays: '0',
      orderFilter: 'all',
      fx: {
        seriesKey: 'P21',
        rateMode: 'board', // 'board' | 'manual'
        manualRate: '',
        lockDate: '',
        direction: 'fx2cny', // 'fx2cny' | 'cny2fx'
        amount: '',
        scenarioMode: 'shock', // 'shock' | 'direct'
        shockPct: '0',
        scenarioRate: '',
        feeRatePct: '0',
        fixedFeeCny: '0',
        costCny: ''
      },
      people: {
        period: '',
        periodType: 'quarter', // month | quarter | half | year | custom
        customDays: '',
        unit: '万元', // 元 | 万元
        headMode: 'avg2', // avg2 | direct
        startHead: '',
        endHead: '',
        avgHead: '',
        output: '',
        revenue: '',
        profit: '',
        depts: []
      }
    };
  }

  function unmount(root) {
    if (!root) return false;
    var inst = INSTANCES ? INSTANCES.get(root) : root.__dnsOpsInst;
    if (inst) {
      if (inst.cleanups) {
        for (var i = 0; i < inst.cleanups.length; i++) {
          try { inst.cleanups[i](); } catch (e) {}
        }
      }
      // 隐私保护：卸载时立即清空闭包内公司业务数据引用
      inst.state = null;
      if (INSTANCES) INSTANCES.delete(root);
      else delete root.__dnsOpsInst;
    }
    root.removeAttribute('data-dns-ops');
    root.removeAttribute('data-dns-ops-page');
    clearNode(root);
    return true;
  }

  function mount(root, options) {
    if (!root || typeof root.appendChild !== 'function') {
      return { ok: false, reason: 'invalid_root' };
    }
    unmount(root);

    var opts = options && typeof options === 'object' ? options : {};
    var page = opts.page === undefined || opts.page === null ? 'index' : String(opts.page);
    if (!VALID_PAGES[page]) {
      root.setAttribute('data-dns-ops', '');
      clearNode(root);
      root.appendChild(el('div', { className: 'dns-ops-shell' }, null));
      root.firstChild.appendChild(el('div', { className: 'dns-ops-body' }, null));
      root.firstChild.firstChild.appendChild(el('div', { className: 'dns-ops-banner is-stop', role: 'alert' }, '无效的页面参数 page="' + page + '"，仅支持 index / marketing / product / design / hr。'));
      return { ok: false, reason: 'invalid_page' };
    }

    var initial = opts.initial === undefined || opts.initial === null || opts.initial === '' ? 'orders' : String(opts.initial);
    if (!VALID_TOOL_MAP[initial]) {
      root.setAttribute('data-dns-ops', '');
      clearNode(root);
      root.appendChild(el('div', { className: 'dns-ops-shell' }, null));
      root.firstChild.appendChild(el('div', { className: 'dns-ops-body' }, null));
      root.firstChild.firstChild.appendChild(el('div', { className: 'dns-ops-banner is-stop', role: 'alert' }, '无效的工具参数 initial="' + initial + '"，仅支持 orders / fx / people。'));
      return { ok: false, reason: 'invalid_initial' };
    }

    var data = opts.data && typeof opts.data === 'object' ? opts.data : null;
    var state = createDefaultState(initial);
    var quotePanel = null;
    var cleanups = [];

    // 预读取合格汇率（绝不将 P23 离岸价放入 FX_SERIES_DEFS 可选列表！）
    var fxSeriesMap = {};
    for (var fi = 0; fi < FX_SERIES_DEFS.length; fi++) {
      fxSeriesMap[FX_SERIES_DEFS[fi].key] = readFxSeries(data, FX_SERIES_DEFS[fi].key, FX_SERIES_DEFS[fi].fallbackSrc);
    }
    var p23Ref = readFxSeries(data, 'P23', '新浪财经');

    function listen(target, type, fn, opt) {
      target.addEventListener(type, fn, opt);
      cleanups.push(function () { target.removeEventListener(type, fn, opt); });
    }

    root.setAttribute('data-dns-ops', '');
    root.setAttribute('data-dns-ops-page', page);

    var shell = el('div', { className: 'dns-ops-shell', role: 'region', 'aria-label': '日常运营测算工具' });
    root.appendChild(shell);

    /* ---------- 顶栏（仅 3 个工具切换 tab） ---------- */
    var head = el('div', { className: 'dns-ops-head' });
    var brand = el('div', { className: 'dns-ops-brand' });
    brand.appendChild(el('h2', { className: 'dns-ops-title' }, '日常运营测算工具'));
    brand.appendChild(el('span', { className: 'dns-ops-sub' }, VALID_PAGES[page] + '工作台 · 本地内存试算'));
    head.appendChild(brand);

    var tabList = el('div', { className: 'dns-ops-tabs', role: 'tablist', 'aria-label': '运营工具切换' });
    var tabButtons = {};
    for (var ti = 0; ti < VALID_TOOLS.length; ti++) {
      (function (tool, idx) {
        var btn = el('button', {
          type: 'button',
          className: 'dns-ops-tab',
          role: 'tab',
          id: 'dns-ops-tab-' + tool.key,
          'aria-selected': state.activeTool === tool.key ? 'true' : 'false',
          tabindex: state.activeTool === tool.key ? '0' : '-1',
          'data-ops-tab': tool.key
        }, tool.label);
        tabButtons[tool.key] = btn;
        listen(btn, 'click', function () { switchTool(tool.key, false); });
        listen(btn, 'keydown', function (ev) {
          var nextIdx = -1;
          if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % VALID_TOOLS.length;
          else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + VALID_TOOLS.length) % VALID_TOOLS.length;
          else if (ev.key === 'Home') nextIdx = 0;
          else if (ev.key === 'End') nextIdx = VALID_TOOLS.length - 1;
          if (nextIdx >= 0) {
            ev.preventDefault();
            switchTool(VALID_TOOLS[nextIdx].key, true);
          }
        });
        tabList.appendChild(btn);
      })(VALID_TOOLS[ti], ti);
    }
    head.appendChild(tabList);
    shell.appendChild(head);

    /* ---------- 隐私条与全局动作 ---------- */
    var metaBar = el('div', { className: 'dns-ops-meta-bar' });
    var privacy = el('div', { className: 'dns-ops-privacy' });
    privacy.appendChild(el('span', { className: 'dns-ops-dot', 'aria-hidden': 'true' }));
    privacy.appendChild(el('span', null, '输入仅存内存，刷新即清；不写缓存/URL/日志，不联网上传。'));
    metaBar.appendChild(privacy);

    var globalActs = el('div', { className: 'dns-ops-actions' });
    var btnCopy = el('button', { type: 'button', className: 'dns-ops-btn is-sm', 'data-ops-act': 'copy' }, '复制摘要');
    var btnExportMd = el('button', { type: 'button', className: 'dns-ops-btn is-sm', 'data-ops-act': 'export-md' }, '导出 MD');
    var btnExportCsv = el('button', { type: 'button', className: 'dns-ops-btn is-sm', 'data-ops-act': 'export-csv' }, '导出 CSV');
    var btnClear = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-danger', 'data-ops-act': 'clear' }, '清空当前输入');
    globalActs.appendChild(btnCopy);
    globalActs.appendChild(btnExportMd);
    globalActs.appendChild(btnExportCsv);
    globalActs.appendChild(btnClear);
    metaBar.appendChild(globalActs);
    shell.appendChild(metaBar);

    /* ---------- aria-live 反馈条 ---------- */
    var liveBar = el('div', { className: 'dns-ops-live', role: 'status', 'aria-live': 'polite', hidden: true });
    shell.appendChild(liveBar);

    function announce(msg) {
      liveBar.textContent = msg;
      liveBar.hidden = !msg;
    }

    /* ---------- 主体 ---------- */
    var body = el('div', { className: 'dns-ops-body' });
    shell.appendChild(body);

    /* ---------- 页脚 ---------- */
    var foot = el('div', { className: 'dns-ops-foot' });
    var snapInfo = data && data._snapshot ? data._snapshot.as_of : '日期待核';
    foot.appendChild(el('span', null, '看板快照基准日 ' + snapInfo));
    foot.appendChild(el('span', null, '试算只使用本页输入。公开指标和假设值不能作为公司实绩。'));
    shell.appendChild(foot);

    function switchTool(key, moveFocus) {
      if (!VALID_TOOL_MAP[key]) return;
      state.activeTool = key;
      for (var i = 0; i < VALID_TOOLS.length; i++) {
        var tk = VALID_TOOLS[i].key;
        var b = tabButtons[tk];
        var sel = tk === key;
        b.setAttribute('aria-selected', sel ? 'true' : 'false');
        b.setAttribute('tabindex', sel ? '0' : '-1');
      }
      renderActiveTool();
      if (moveFocus && tabButtons[key]) tabButtons[key].focus();
      announce('已切换至「' + (key === 'orders' ? '订单与物流' : key === 'fx' ? '财务汇率' : '人均产值利润') + '」工具');
    }

    /* ==================== 导出与摘要生成 ==================== */
    function buildSummaryExport() {
      var snap = data && data._snapshot ? (data._snapshot.build_id + ' / ' + data._snapshot.as_of) : '无 DDATA';
      if (state.activeTool === 'orders') {
        var preset = FLOW_PRESETS[state.orderPreset] || FLOW_PRESETS.std_export;
        if (state.orderSubtab === 'funnel') {
          var fres = evaluateFunnel(state.orderPreset, state.funnel);
          var md = [
            '# 订单阶段漏斗测算（本地内存输入）',
            '- 看板快照：' + snap,
            '- 统计期别：' + (parseNonEmptyText(state.orderPeriod) || '未填写'),
            '- 金额币种：' + (parseNonEmptyText(state.orderCurrencyNote) || '未填写'),
            '- 流程顺序：' + preset.stages.map(function (k) { return STAGE_META[k].label; }).join(' → '),
            '',
            '| 阶段 | 订单数 | 较前段转化(%) | 数量 | 金额 | 较前段差额(单) |',
            '| --- | ---: | ---: | ---: | ---: | ---: |'
          ];
          var csvRows = [];
          for (var i = 0; i < fres.rows.length; i++) {
            var r = fres.rows[i];
            md.push('| ' + r.label + ' | ' + (r.orders === null ? '—' : r.orders) + ' | ' + fmtPct(r.convOrders) + ' | ' + (r.qty === null ? '—' : r.qty) + ' | ' + (r.amount === null ? '—' : r.amount) + ' | ' + (r.gapOrders === null ? '—' : r.gapOrders) + ' |');
            csvRows.push([state.orderPeriod || '', preset.label, r.label, r.orders === null ? '' : r.orders, r.convOrders === null ? '' : exportNumber(r.convOrders, 2), r.qty === null ? '' : r.qty, r.amount === null ? '' : r.amount, state.orderCurrencyNote || '', r.gapOrders === null ? '' : r.gapOrders]);
          }
          if (fres.inversions.length) {
            md.push('', '## 阶段倒挂警示');
            for (var v = 0; v < fres.inversions.length; v++) md.push('- ' + fres.inversions[v]);
          }
          return {
            filename: 'dns-ops-orders-funnel',
            md: md.join('\n'),
            csv: buildCsvText(['期别', '流程', '阶段', '订单数', '订单转化率(%)', '数量', '金额', '币种', '较前段差额(单)'], csvRows)
          };
        } else {
          var ores = evaluateOrders(state.orderRows, state.orderPreset, state.orderAsOf, state.orderDelayDays);
          var md2 = [
            '# 订单明细与物流测算（本地内存输入）',
            '- 看板快照：' + snap,
            '- 统计基准日：' + (ores.asOf.state === 'valid' ? ores.asOf.iso : '未填写'),
            '- 延误压力假设 +' + ores.delayDays + ' 天，仅作用于尚未到港且未签收的订单',
            '- 压力新增超期 ' + (ores.stats ? ores.stats.stressHitOrders : 0) + ' 单。原已超期或原预计到港晚于承诺的订单不重复计入。',
            '- 原始行数 / 去重订单数：' + ores.rawCount + ' / ' + ores.uniqueCount + '（重复ID组：' + ores.dupGroups + '）',
            '',
            '| 订单ID | 状态 | 运输方式 | 数量 | 金额 | 币种 | 下单→发货(天) | 在途(天) | 承诺偏差(天) | 压力后ETA | 问题/提示 |',
            '| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | --- | --- |'
          ];
          var csvRows2 = [];
          for (var j = 0; j < ores.orders.length; j++) {
            var o = ores.orders[j];
            var transitVal = o.isCompleted ? o.transitCompletedDays : o.transitActiveDays;
            md2.push('| ' + o.orderId + ' | ' + o.statusLabel + ' | ' + o.mode + ' | ' + (o.qty === null ? '—' : o.qty) + ' | ' + (o.amount === null ? '—' : o.amount) + ' | ' + o.currency + ' | ' + (o.orderToShipDays === null ? '—' : o.orderToShipDays) + ' | ' + (transitVal === null ? '—' : transitVal) + ' | ' + (o.promiseDiff === null ? '—' : o.promiseDiff) + ' | ' + (o.stressEtaIso || '—') + ' | ' + (o.issues.join('；') || '正常') + ' |');
            csvRows2.push([o.orderId, o.statusLabel, o.mode, o.qty === null ? '' : o.qty, o.amount === null ? '' : o.amount, o.currency, o.orderToShipDays === null ? '' : o.orderToShipDays, o.isCompleted ? (o.transitCompletedDays === null ? '' : o.transitCompletedDays) : '', o.isInTransit ? (o.transitActiveDays === null ? '' : o.transitActiveDays) : '', o.planArriveDiff === null ? '' : o.planArriveDiff, o.promiseDiff === null ? '' : o.promiseDiff, o.isOverdue ? o.overdueDays : 0, o.stressEtaIso || '', o.stressFlag ? o.stressOverdueDays : '', o.issues.join('；')]);
          }
          return {
            filename: 'dns-ops-orders-logistics',
            md: md2.join('\n'),
            csv: buildCsvText(['订单ID', '状态', '运输方式', '数量', '金额', '币种', '下单到发货(天)', '已完成在途(天)', '未完成在途(天)', '计划到港偏差(天)', '承诺偏差(天)', '当前超期(天)', '压力测试ETA', '压力超期(天)', '异常提示', '压力新增超期'], csvRows2.map(function(row,i){return row.concat([ores.orders[i].stressNew ? '是' : '否']);}))
          };
        }
      }

      if (state.activeTool === 'fx') {
        var fxRes = evaluateFx(state.fx, fxSeriesMap);
        var mdFx = [
          '# 财务汇率与毛利敏感度测算（本地内存输入）',
          '- 看板快照：' + snap,
          '- 币种方向：' + fxRes.def.pair + '（' + (state.fx.direction === 'fx2cny' ? '外币→人民币' : '人民币→外币') + '）',
          '- 汇率来源：' + (fxRes.rateSourceTag || '未通过资格校验 / 未填写'),
          '- 基准汇率：' + (fxRes.ok ? fmtNum(fxRes.activeRate, 4) : '—') + (fxRes.isAssumptionRate ? '（人工假设/锁汇）' : '（看板数据）'),
          '- 情景汇率：' + (fxRes.ok && fxRes.scenarioRate !== null ? fmtNum(fxRes.scenarioRate, 4) : '—') + '（假设情景）',
          '- 换算结果（基准）：' + (fxRes.base ? (fxRes.def.code + ' ' + fmtNum(fxRes.base.fxAmt, 2) + ' ↔ CNY ' + fmtNum(fxRes.base.cnyGross, 2) + '，扣费净额 CNY ' + fmtNum(fxRes.base.cnyNet, 2)) : '—'),
          '- 盈亏平衡汇率：' + (fxRes.base && fxRes.base.breakevenRate !== null ? fmtNum(fxRes.base.breakevenRate, 4) : '—'),
          '- 口径隔离声明：USD 离岸价（P23 USDCNH）与官方中间价（P21）严格隔离，未混用。'
        ];
        var csvFx = [
          ['基准', fxRes.def.pair, fxRes.rateSourceTag || '', fxRes.ok ? exportNumber(fxRes.activeRate, 6) : '', fxRes.base ? exportNumber(fxRes.base.fxAmt, 2) : '', fxRes.base ? exportNumber(fxRes.base.cnyGross, 2) : '', fxRes.base ? exportNumber(fxRes.base.totalFeeCny, 2) : '', fxRes.base ? exportNumber(fxRes.base.cnyNet, 2) : '', fxRes.base && fxRes.base.grossProfit !== null ? exportNumber(fxRes.base.grossProfit, 2) : '', fxRes.base && fxRes.base.grossMargin !== null ? exportNumber(fxRes.base.grossMargin, 2) : '', fxRes.base && fxRes.base.breakevenRate !== null ? exportNumber(fxRes.base.breakevenRate, 6) : '']
        ];
        if (fxRes.scenario) {
          csvFx.push(['情景假设', fxRes.def.pair, state.fx.scenarioMode === 'direct' ? '指定情景汇率' : ('波动 ' + state.fx.shockPct + '%'), exportNumber(fxRes.scenario.rate, 6), exportNumber(fxRes.scenario.fxAmt, 2), exportNumber(fxRes.scenario.cnyGross, 2), exportNumber(fxRes.scenario.totalFeeCny, 2), exportNumber(fxRes.scenario.cnyNet, 2), fxRes.scenario.grossProfit !== null ? exportNumber(fxRes.scenario.grossProfit, 2) : '', fxRes.scenario.grossMargin !== null ? exportNumber(fxRes.scenario.grossMargin, 2) : '', fxRes.scenario.breakevenRate !== null ? exportNumber(fxRes.scenario.breakevenRate, 6) : '']);
        }
        return {
          filename: 'dns-ops-fx',
          md: mdFx.join('\n'),
          csv: buildCsvText(['口径', '货币对', '来源', '汇率', '外币金额', '折合人民币(毛)', '总费用(CNY)', '净额(CNY)', '毛利(CNY)', '毛利率(%)', '盈亏平衡汇率'], csvFx)
        };
      }

      // people
      var pr = evaluatePeopleEntity(state.people, state.people.headMode);
      var mdP = [
        '# 人均产值、营收与利润测算（本地内存输入）',
        '- 看板快照：' + snap,
        '- 期别：' + (parseNonEmptyText(state.people.period) || '未填写'),
        '- 单位：' + state.people.unit + ' / 人',
        '- 平均人数：' + (pr.ok && pr.head !== null ? fmtNum(pr.head, 2) + '（' + pr.headFormula + '）' : '—'),
        '- 人均产值：' + (pr.ok && pr.outPerHead !== null ? fmtNum(pr.outPerHead, 2) : '—'),
        '- 人均营收：' + (pr.ok && pr.revPerHead !== null ? fmtNum(pr.revPerHead, 2) : '—'),
        '- 人均利润：' + (pr.ok && pr.proPerHead !== null ? fmtNum(pr.proPerHead, 2) : '—'),
        '- 利润率：' + (pr.ok && pr.profitMargin !== null ? fmtPct(pr.profitMargin) : '—'),
        '- 声明：产值不等于营收；未读取公开招聘数据，严禁将招聘人数等同于在岗人数。'
      ];
      var csvP = [[state.people.period || '', '总计/主体', state.people.unit, pr.ok && pr.head !== null ? exportNumber(pr.head, 2) : '', pr.output !== null ? pr.output : '', pr.revenue !== null ? pr.revenue : '', pr.profit !== null ? pr.profit : '', pr.ok && pr.outPerHead !== null ? exportNumber(pr.outPerHead, 2) : '', pr.ok && pr.revPerHead !== null ? exportNumber(pr.revPerHead, 2) : '', pr.ok && pr.proPerHead !== null ? exportNumber(pr.proPerHead, 2) : '', pr.ok && pr.profitMargin !== null ? exportNumber(pr.profitMargin, 2) : '']];
      for (var d = 0; d < state.people.depts.length; d++) {
        var dept = state.people.depts[d];
        var dr = evaluatePeopleEntity(dept, state.people.headMode);
        if (dr.empty) continue;
        csvP.push([state.people.period || '', dept.name || ('未命名部门' + (d + 1)), state.people.unit, dr.ok && dr.head !== null ? exportNumber(dr.head, 2) : '', dr.output !== null ? dr.output : '', dr.revenue !== null ? dr.revenue : '', dr.profit !== null ? dr.profit : '', dr.ok && dr.outPerHead !== null ? exportNumber(dr.outPerHead, 2) : '', dr.ok && dr.revPerHead !== null ? exportNumber(dr.revPerHead, 2) : '', dr.ok && dr.proPerHead !== null ? exportNumber(dr.proPerHead, 2) : '', dr.ok && dr.profitMargin !== null ? exportNumber(dr.profitMargin, 2) : '']);
      }
      return {
        filename: 'dns-ops-people',
        md: mdP.join('\n'),
        csv: buildCsvText(['期别', '主体/部门', '单位', '平均人数', '产值', '营收', '利润', '人均产值', '人均营收', '人均利润', '利润率(%)'], csvP)
      };
    }

    listen(btnCopy, 'click', function () {
      var exp = buildSummaryExport();
      copyText(exp.md, function (_ok, msg) { announce(msg); });
    });
    listen(btnExportMd, 'click', function () {
      var exp = buildSummaryExport();
      var ok = triggerDownload(exp.filename + '.md', exp.md, 'text/markdown;charset=utf-8');
      announce(ok ? '已导出 Markdown：' + exp.filename + '.md' : '导出失败，当前环境限制下载');
    });
    listen(btnExportCsv, 'click', function () {
      var exp = buildSummaryExport();
      var ok = triggerDownload(exp.filename + '.csv', exp.csv, 'text/csv;charset=utf-8');
      announce(ok ? '已导出 CSV（含 UTF-8 BOM 与公式注入防护）：' + exp.filename + '.csv' : '导出失败，当前环境限制下载');
    });
    listen(btnClear, 'click', function () {
      if (state.activeTool === 'orders') {
        state.orderPeriod = '';
        state.orderCsvDraft = '';
        state.orderAsOf = '';
        state.orderDelayDays = '0';
        state.orderFilter = 'all';
        state.orderRows = [];
        var fKeys = Object.keys(state.funnel);
        for (var i = 0; i < fKeys.length; i++) state.funnel[fKeys[i]] = { orders: '', qty: '', amount: '' };
      } else if (state.activeTool === 'fx') {
        state.fx.manualRate = '';
        state.fx.lockDate = '';
        state.fx.amount = '';
        state.fx.shockPct = '0';
        state.fx.scenarioRate = '';
        state.fx.feeRatePct = '0';
        state.fx.fixedFeeCny = '0';
        state.fx.costCny = '';
        quotePanel = null;
      } else {
        state.people.period = '';
        state.people.customDays = '';
        state.people.startHead = '';
        state.people.endHead = '';
        state.people.avgHead = '';
        state.people.output = '';
        state.people.revenue = '';
        state.people.profit = '';
        state.people.depts = [];
      }
      renderActiveTool();
      announce('已清空当前工具全部内存输入');
    });

    /* ==================== 视图 1：订单与物流 ==================== */
    function renderOrdersTool() {
      var wrap = el('div', { className: 'dns-ops-panel', role: 'tabpanel', 'aria-labelledby': 'dns-ops-tab-orders' });

      // 阶段定义折叠说明（默认收起，界面简洁）
      var defs = el('details', { className: 'dns-ops-details' });
      defs.appendChild(el('summary', null, '阶段定义、状态集合与流程顺序说明'));
      var defsBody = el('div', { className: 'dns-ops-details-body' });
      var preset = FLOW_PRESETS[state.orderPreset] || FLOW_PRESETS.std_export;
      var flowRow = el('div', { className: 'dns-ops-flow' });
      for (var s = 0; s < preset.stages.length; s++) {
        if (s > 0) flowRow.appendChild(el('span', null, '→'));
        flowRow.appendChild(el('span', { className: 'dns-ops-flow-step' }, STAGE_META[preset.stages[s]].label));
      }
      defsBody.appendChild(el('div', null, '当前生效流程（企业 ERP/OMS 口径不同，可在下方切换）：'));
      defsBody.appendChild(flowRow);
      var ul = el('ul', { className: 'dns-ops-list', style: 'margin-top:8px' });
      for (var sd = 0; sd < preset.stages.length; sd++) {
        var meta = STAGE_META[preset.stages[sd]];
        ul.appendChild(el('li', null, meta.label + '：' + meta.def));
      }
      ul.appendChild(el('li', null, '状态集合：已完成（有签收日）、在途未完成（有发货日无签收日）、未发货/欠交（均无）。异常/倒挂独立标红，不静默修改输入。'));
      defsBody.appendChild(ul);
      defs.appendChild(defsBody);
      wrap.appendChild(defs);

      // 子模式切换 + 流程选择
      var topBar = el('div', { className: 'dns-ops-row-inline', style: 'justify-content:space-between;margin-bottom:10px' });
      var subtabs = el('div', { className: 'dns-ops-subtabs', style: 'margin-bottom:0' });
      var btnFunnel = el('button', { type: 'button', className: 'dns-ops-subtab', 'aria-pressed': state.orderSubtab === 'funnel' ? 'true' : 'false' }, '同口径阶段汇总');
      var btnRows = el('button', { type: 'button', className: 'dns-ops-subtab', 'aria-pressed': state.orderSubtab === 'rows' ? 'true' : 'false' }, '订单明细 / CSV 与物流');
      listen(btnFunnel, 'click', function () { state.orderSubtab = 'funnel'; renderActiveTool(); });
      listen(btnRows, 'click', function () { state.orderSubtab = 'rows'; renderActiveTool(); });
      subtabs.appendChild(btnFunnel);
      subtabs.appendChild(btnRows);
      topBar.appendChild(subtabs);

      var presetWrap = el('div', { className: 'dns-ops-preset-wrap' });
      presetWrap.appendChild(el('label', { for: 'ops-order-preset', className: 'dns-ops-hint', style: 'font-weight:600;flex:none' }, '流程顺序'));
      var selPreset = el('select', { id: 'ops-order-preset', className: 'dns-ops-select' });
      Object.keys(FLOW_PRESETS).forEach(function (pk) {
        var opt = el('option', { value: pk, selected: state.orderPreset === pk }, FLOW_PRESETS[pk].label);
        selPreset.appendChild(opt);
      });
      listen(selPreset, 'change', function () {
        state.orderPreset = selPreset.value;
        renderActiveTool();
        announce('已切换流程顺序：' + FLOW_PRESETS[state.orderPreset].label);
      });
      presetWrap.appendChild(selPreset);
      topBar.appendChild(presetWrap);
      wrap.appendChild(topBar);

      if (state.orderSubtab === 'funnel') {
        renderOrdersFunnel(wrap);
      } else {
        renderOrdersDetail(wrap);
      }

      body.appendChild(wrap);
    }

    function renderOrdersFunnel(parent) {
      var preset = FLOW_PRESETS[state.orderPreset] || FLOW_PRESETS.std_export;
      var formSec = el('div', { className: 'dns-ops-section' });
      var fHead = el('div', { className: 'dns-ops-sec-head' });
      fHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '同口径阶段汇总录入'));
      fHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '区分订单数 / 数量 / 金额，空值即空值'));
      formSec.appendChild(fHead);

      var metaGrid = el('div', { className: 'dns-ops-form-grid', style: 'margin-bottom:10px' });
      var fPer = el('div', { className: 'dns-ops-field' });
      fPer.appendChild(el('label', { for: 'ops-fn-period' }, '统计期别（可选）'));
      var iPer = el('input', { id: 'ops-fn-period', className: 'dns-ops-input', type: 'text', placeholder: '例如 2026-W52 / 2026-12', value: state.orderPeriod });
      listen(iPer, 'input', function () { state.orderPeriod = iPer.value; });
      fPer.appendChild(iPer);
      metaGrid.appendChild(fPer);

      var fCur = el('div', { className: 'dns-ops-field' });
      fCur.appendChild(el('label', { for: 'ops-fn-cur' }, '金额币种口径'));
      var iCur = el('select', { id: 'ops-fn-cur', className: 'dns-ops-select' });
      ['USD', 'CNY', 'EUR', 'GBP', '其他'].forEach(function (c) {
        iCur.appendChild(el('option', { value: c, selected: state.orderCurrencyNote === c }, c));
      });
      listen(iCur, 'change', function () { state.orderCurrencyNote = iCur.value; updateFunnelResults(); });
      fCur.appendChild(iCur);
      metaGrid.appendChild(fCur);
      formSec.appendChild(metaGrid);

      var tblWrap = el('div', { className: 'dns-ops-table-wrap' });
      var tbl = el('table', { className: 'dns-ops-table' });
      var thead = el('thead');
      var htr = el('tr');
      ['阶段', '订单数（单，整数）', '数量（件/套）', '金额（同币种）'].forEach(function (h) { htr.appendChild(el('th', null, h)); });
      thead.appendChild(htr);
      tbl.appendChild(thead);
      var tbody = el('tbody');
      preset.stages.forEach(function (sk) {
        var tr = el('tr');
        tr.appendChild(el('td', null, STAGE_META[sk].label));
        ['orders', 'qty', 'amount'].forEach(function (field) {
          var td = el('td');
          var inp = el('input', {
            type: 'text',
            inputmode: field === 'orders' ? 'numeric' : 'decimal',
            className: 'dns-ops-cell-input is-num',
            'aria-label': STAGE_META[sk].label + ' ' + (field === 'orders' ? '订单数' : field === 'qty' ? '数量' : '金额'),
            placeholder: '留空',
            value: state.funnel[sk][field],
            'data-fn-stage': sk,
            'data-fn-field': field
          });
          listen(inp, 'input', function () {
            state.funnel[sk][field] = inp.value;
            updateFunnelResults();
          });
          td.appendChild(inp);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      tblWrap.appendChild(tbl);
      formSec.appendChild(tblWrap);
      parent.appendChild(formSec);

      var resBox = el('div', { 'data-ops-results': 'funnel' });
      parent.appendChild(resBox);

      function updateFunnelResults() {
        clearNode(resBox);
        var res = evaluateFunnel(state.orderPreset, state.funnel);
        if (!res.ok) {
          var errBox = el('div', { className: 'dns-ops-banner is-stop', role: 'alert' });
          errBox.appendChild(el('div', { style: 'font-weight:700' }, '输入存在异常，已清空旧有效结果：'));
          var ul = el('ul', { className: 'dns-ops-list' });
          res.errors.forEach(function (e) { ul.appendChild(el('li', null, e)); });
          errBox.appendChild(ul);
          resBox.appendChild(errBox);
          return;
        }
        if (res.empty) {
          resBox.appendChild(el('div', { className: 'dns-ops-empty' }, '尚未录入任何阶段数据（空值即空值，无预设模拟订单）。填写至少一格后自动计算。'));
          return;
        }
        if (res.inversions.length > 0) {
          var invBox = el('div', { className: 'dns-ops-banner is-stop', role: 'alert' });
          invBox.appendChild(el('div', { style: 'font-weight:700' }, '检测到阶段倒挂（已原样保留，未静默下调）：'));
          var invUl = el('ul', { className: 'dns-ops-list' });
          res.inversions.forEach(function (x) { invUl.appendChild(el('li', null, x)); });
          invBox.appendChild(invUl);
          resBox.appendChild(invBox);
        }

        var sum = res.summary;
        var kpis = el('div', { className: 'dns-ops-kpis' });
        function addKpi(label, val, meta, cls) {
          var k = el('div', { className: 'dns-ops-kpi ' + (cls || 'is-actual') });
          k.appendChild(el('div', { className: 'dns-ops-kpi-label' }, label));
          k.appendChild(el('div', { className: 'dns-ops-kpi-val' }, val));
          k.appendChild(el('div', { className: 'dns-ops-kpi-meta' }, meta));
          kpis.appendChild(k);
        }
        addKpi('锁单率（按订单数）', fmtPct(sum.lockRate), '分母：' + (sum.lockDenLabel || '—'), sum.lockRate !== null && sum.lockRate > 100 ? 'is-stop' : 'is-actual');
        addKpi('转单率（按订单数）', fmtPct(sum.orderRate), '分母：' + (sum.orderDenLabel || '—'), sum.orderRate !== null && sum.orderRate > 100 ? 'is-stop' : 'is-actual');
        addKpi('端到端签收率', fmtPct(sum.e2eRate), '签收 / ' + sum.firstLabel, sum.e2eRate !== null && sum.e2eRate > 100 ? 'is-stop' : 'is-actual');
        addKpi(
          '下单未发（欠交）',
          sum.backlogOrders === null ? '—' : fmtNum(sum.backlogOrders, 0) + ' 单',
          '数量 ' + (sum.backlogQty === null ? '—' : fmtNum(sum.backlogQty, 0)) + ' · 金额 ' + (sum.backlogAmount === null ? '—' : fmtNum(sum.backlogAmount, 2) + ' ' + state.orderCurrencyNote),
          sum.backlogOrders !== null && sum.backlogOrders < 0 ? 'is-stop' : (sum.backlogOrders > 0 ? 'is-assume' : 'is-actual')
        );
        resBox.appendChild(kpis);

        var rWrap = el('div', { className: 'dns-ops-table-wrap' });
        var rTbl = el('table', { className: 'dns-ops-table' });
        var rTh = el('thead');
        var rHtr = el('tr');
        ['阶段', '订单数', '订单转化%', '差额(单)', '数量', '数量转化%', '金额(' + state.orderCurrencyNote + ')', '金额转化%'].forEach(function (h, i) {
          rHtr.appendChild(el('th', { className: i > 0 ? 'is-num' : '' }, h));
        });
        rTh.appendChild(rHtr);
        rTbl.appendChild(rTh);
        var rTb = el('tbody');
        res.rows.forEach(function (r) {
          var tr = el('tr', { className: r.flag === 'stop' ? 'is-flag-stop' : '' });
          tr.appendChild(el('td', null, r.label));
          tr.appendChild(el('td', { className: 'is-num' }, r.orders === null ? '—' : fmtNum(r.orders, 0)));
          tr.appendChild(el('td', { className: 'is-num' }, fmtPct(r.convOrders)));
          tr.appendChild(el('td', { className: 'is-num' }, r.gapOrders === null ? '—' : fmtNum(r.gapOrders, 0)));
          tr.appendChild(el('td', { className: 'is-num' }, r.qty === null ? '—' : fmtNum(r.qty, 2)));
          tr.appendChild(el('td', { className: 'is-num' }, fmtPct(r.convQty)));
          tr.appendChild(el('td', { className: 'is-num' }, r.amount === null ? '—' : fmtNum(r.amount, 2)));
          tr.appendChild(el('td', { className: 'is-num' }, fmtPct(r.convAmt)));
          rTb.appendChild(tr);
        });
        rTbl.appendChild(rTb);
        rWrap.appendChild(rTbl);
        resBox.appendChild(rWrap);
        resBox.appendChild(el('div', { className: 'dns-ops-formula' }, '公式：阶段转化率 = 本阶段值 ÷ 上一阶段值 × 100%（分母为空或 0 时显示 —）；欠交 = 下单 − 发货（负值视为倒挂并标红，不自动归零）。'));
      }

      updateFunnelResults();
    }

    function renderOrdersDetail(parent) {
      var ctrlSec = el('div', { className: 'dns-ops-section' });
      var cHead = el('div', { className: 'dns-ops-sec-head' });
      cHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '基准时间、海运压力测试与本地导入'));
      cHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '不读取系统时钟作隐式假设；时间完全由输入控制'));
      ctrlSec.appendChild(cHead);

      var cg = el('div', { className: 'dns-ops-form-grid' });

      // 基准日期
      var fAsOf = el('div', { className: 'dns-ops-field' });
      fAsOf.appendChild(el('label', { for: 'ops-ord-asof' }, '统计基准日期（超期/在途判定）'));
      var asOfInline = el('div', { className: 'dns-ops-row-inline', style: 'flex-wrap:nowrap' });
      var iAsOf = el('input', { id: 'ops-ord-asof', className: 'dns-ops-input is-num', type: 'text', placeholder: 'YYYY-MM-DD', value: state.orderAsOf });
      var bToday = el('button', { type: 'button', className: 'dns-ops-btn is-sm' }, '填今日');
      listen(iAsOf, 'input', function () { state.orderAsOf = iAsOf.value; updateOrderResults(); });
      listen(bToday, 'click', function () { state.orderAsOf = todayLocalIso(); iAsOf.value = state.orderAsOf; updateOrderResults(); announce('已填入今日基准日期 ' + state.orderAsOf); });
      asOfInline.appendChild(iAsOf);
      asOfInline.appendChild(bToday);
      fAsOf.appendChild(asOfInline);
      cg.appendChild(fAsOf);

      // 延误压力测试
      var fDelay = el('div', { className: 'dns-ops-field' });
      var lDelay = el('label', { for: 'ops-ord-delay' }, '海运/在途延误压力测试（假设天数）');
      var delayInline = el('div', { className: 'dns-ops-row-inline', style: 'flex-wrap:nowrap' });
      var iDelay = el('input', { id: 'ops-ord-delay', className: 'dns-ops-input is-num', type: 'number', min: '0', max: '365', step: '1', value: state.orderDelayDays, style: 'width:80px;flex:none' });
      var rDelay = el('input', { className: 'dns-ops-range', type: 'range', min: '0', max: '60', step: '1', 'aria-label': '延误天数滑块', value: String(Math.min(60, Math.max(0, Number(state.orderDelayDays) || 0))) });
      listen(iDelay, 'input', function () {
        state.orderDelayDays = iDelay.value;
        var v = parseNum(iDelay.value);
        if (v !== null && v >= 0 && v <= 60) rDelay.value = String(v);
        updateOrderResults();
      });
      listen(rDelay, 'input', function () {
        state.orderDelayDays = rDelay.value;
        iDelay.value = rDelay.value;
        updateOrderResults();
      });
      delayInline.appendChild(iDelay);
      delayInline.appendChild(rDelay);
      fDelay.appendChild(lDelay);
      fDelay.appendChild(delayInline);
      cg.appendChild(fDelay);
      ctrlSec.appendChild(cg);

      // 模板/导入操作按钮
      var toolsRow = el('div', { className: 'dns-ops-row-inline', style: 'margin-top:10px' });
      var bTpl = el('button', { type: 'button', className: 'dns-ops-btn is-sm' }, '下载空 CSV 模板');
      var bAddRow = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-primary' }, '新增空白订单行');
      var fileLbl = el('label', { className: 'dns-ops-file-label' }, '导入本地 CSV');
      var fileInp = el('input', { type: 'file', accept: '.csv,text/csv', className: 'dns-ops-file-input', 'aria-label': '选择本地 CSV 文件导入' });
      fileLbl.appendChild(fileInp);
      listen(bTpl, 'click', function () {
        var csv = buildCsvText(CSV_TEMPLATE_HEADERS, []);
        var ok = triggerDownload('dns-ops-orders-template.csv', csv, 'text/csv;charset=utf-8');
        announce(ok ? '已下载空白 CSV 模板（无模拟公司数据）' : '下载受限');
      });
      listen(bAddRow, 'click', function () {
        state.orderRows.push(createEmptyOrderRow(state.rowSeq++));
        renderActiveTool();
        announce('已新增 1 行空白订单，共 ' + state.orderRows.length + ' 行');
      });
      listen(fileInp, 'change', function () {
        var f = fileInp.files && fileInp.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () {
          importCsvIntoRows(String(reader.result || ''));
        };
        reader.onerror = function () {
          announce('读取本地文件失败');
        };
        reader.readAsText(f, 'utf-8');
      });
      toolsRow.appendChild(bTpl);
      toolsRow.appendChild(bAddRow);
      toolsRow.appendChild(fileLbl);
      ctrlSec.appendChild(toolsRow);

      // 粘贴 CSV 折叠区
      var csvDet = el('details', { className: 'dns-ops-details', style: 'margin-top:10px;margin-bottom:0' });
      csvDet.appendChild(el('summary', null, '粘贴本地 CSV 文本（表头匹配模板列名）'));
      var csvBody = el('div', { className: 'dns-ops-details-body' });
      var ta = el('textarea', { className: 'dns-ops-textarea', 'aria-label': '粘贴 CSV 文本', placeholder: CSV_TEMPLATE_HEADERS.join(',') + '\n（首行须含表头，仅在浏览器内存解析）', value: state.orderCsvDraft });
      listen(ta, 'input', function () { state.orderCsvDraft = ta.value; });
      var bParse = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-primary', style: 'margin-top:6px' }, '解析并追加到明细表');
      var bReplace = el('button', { type: 'button', className: 'dns-ops-btn is-sm', style: 'margin-top:6px;margin-left:6px' }, '解析并替换明细表');
      listen(bParse, 'click', function () { importCsvIntoRows(state.orderCsvDraft, false); });
      listen(bReplace, 'click', function () { importCsvIntoRows(state.orderCsvDraft, true); });
      csvBody.appendChild(ta);
      csvBody.appendChild(bParse);
      csvBody.appendChild(bReplace);
      csvDet.appendChild(csvBody);
      ctrlSec.appendChild(csvDet);
      parent.appendChild(ctrlSec);

      function importCsvIntoRows(text, replace) {
        var parsed = parseCsvText(text);
        if (parsed.length < 2) {
          announce('CSV 内容不足 2 行（需包含表头与至少 1 行记录）');
          return;
        }
        var header = parsed[0].map(function (h) { return parseNonEmptyText(h).replace(/\s+/g, ''); });
        var alias = {
          '订单ID': 'orderId', '订单号': 'orderId', 'order_id': 'orderId', 'orderId': 'orderId',
          '数量': 'qty', 'qty': 'qty',
          '金额': 'amount', 'amount': 'amount',
          '币种': 'currency', 'currency': 'currency',
          '运输方式': 'mode', 'mode': 'mode',
          '提交日期': 'submit', '提交': 'submit',
          '锁单日期': 'lock', '锁单': 'lock',
          '下单日期': 'order', '下单': 'order',
          '计划发货日期': 'planShip', '计划发货': 'planShip',
          '实际发货日期': 'ship', '发货日期': 'ship', '发货': 'ship',
          '计划到港日期': 'planArrive', '计划到港': 'planArrive',
          '承诺抵达日期': 'promiseArrive', '承诺日期': 'promiseArrive', '承诺抵达': 'promiseArrive',
          '预计抵达ETA': 'eta', '预计抵达': 'eta', 'ETA': 'eta', 'eta': 'eta',
          '实际到港日期': 'arrive', '到港日期': 'arrive', '到港': 'arrive',
          '签收日期': 'receive', '签收': 'receive',
          '备注': 'note', 'note': 'note'
        };
        var colMap = [];
        var matched = 0;
        for (var c = 0; c < header.length; c++) {
          var field = alias[header[c]] || null;
          colMap.push(field);
          if (field) matched++;
        }
        if (matched === 0) {
          announce('未能识别 CSV 表头，请下载空模板核对列名');
          return;
        }
        var imported = [];
        for (var r = 1; r < parsed.length; r++) {
          var rowObj = createEmptyOrderRow(state.rowSeq++);
          var rawArr = parsed[r];
          for (var cc = 0; cc < colMap.length; cc++) {
            var fk = colMap[cc];
            if (fk && cc < rawArr.length) rowObj[fk] = parseNonEmptyText(rawArr[cc]);
          }
          imported.push(rowObj);
        }
        if (replace) state.orderRows = imported;
        else state.orderRows = state.orderRows.concat(imported);
        renderActiveTool();
        announce('已从 CSV 导入 ' + imported.length + ' 行（当前共 ' + state.orderRows.length + ' 行，仅存内存）');
      }

      // 明细行编辑表
      if (state.orderRows.length > 0) {
        var edSec = el('div', { className: 'dns-ops-section' });
        var edHead = el('div', { className: 'dns-ops-sec-head' });
        edHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '订单明细编辑（' + state.orderRows.length + ' 行）'));
        edHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '同订单 ID 自动分组防重复；横向滚动查看全部日期列'));
        edSec.appendChild(edHead);

        var edWrap = el('div', { className: 'dns-ops-table-wrap' });
        var edTbl = el('table', { className: 'dns-ops-table' });
        var edTh = el('thead');
        var edHtr = el('tr');
        ['订单ID', '数量', '金额', '币种', '运输', '提交', '锁单', '下单', '计划发', '实际发', '计划到', '承诺到', '预计ETA', '实际到', '签收', '操作'].forEach(function (h) {
          edHtr.appendChild(el('th', null, h));
        });
        edTh.appendChild(edHtr);
        edTbl.appendChild(edTh);
        var edTb = el('tbody');
        var editCols = [
          { f: 'orderId', cls: 'is-id' }, { f: 'qty', cls: 'is-num' }, { f: 'amount', cls: 'is-num' },
          { f: 'currency', cls: 'is-cur' }, { f: 'mode', cls: '' },
          { f: 'submit', cls: 'is-date' }, { f: 'lock', cls: 'is-date' }, { f: 'order', cls: 'is-date' },
          { f: 'planShip', cls: 'is-date' }, { f: 'ship', cls: 'is-date' },
          { f: 'planArrive', cls: 'is-date' }, { f: 'promiseArrive', cls: 'is-date' },
          { f: 'eta', cls: 'is-date' }, { f: 'arrive', cls: 'is-date' }, { f: 'receive', cls: 'is-date' }
        ];
        state.orderRows.forEach(function (rowObj, idx) {
          var tr = el('tr');
          editCols.forEach(function (col) {
            var td = el('td');
            if (col.f === 'mode') {
              var sel = el('select', { className: 'dns-ops-cell-input', 'aria-label': '第' + (idx + 1) + '行运输方式' });
              ['海运', '空运', '陆运'].forEach(function (m) {
                sel.appendChild(el('option', { value: m, selected: rowObj.mode === m }, m));
              });
              listen(sel, 'change', function () { rowObj.mode = sel.value; updateOrderResults(); });
              td.appendChild(sel);
            } else {
              var inp = el('input', {
                type: 'text',
                className: 'dns-ops-cell-input ' + col.cls,
                value: rowObj[col.f],
                'aria-label': '第' + (idx + 1) + '行 ' + col.f,
                placeholder: col.cls === 'is-date' ? 'YYYY-MM-DD' : ''
              });
              listen(inp, 'input', function () { rowObj[col.f] = inp.value; updateOrderResults(); });
              td.appendChild(inp);
            }
            tr.appendChild(td);
          });
          var opTd = el('td');
          var bDel = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-danger', 'aria-label': '删除第' + (idx + 1) + '行' }, '删');
          listen(bDel, 'click', function () {
            state.orderRows.splice(idx, 1);
            renderActiveTool();
            announce('已删除第 ' + (idx + 1) + ' 行');
          });
          opTd.appendChild(bDel);
          tr.appendChild(opTd);
          edTb.appendChild(tr);
        });
        edTbl.appendChild(edTb);
        edWrap.appendChild(edTbl);
        edSec.appendChild(edWrap);
        parent.appendChild(edSec);
      }

      var resBox = el('div', { 'data-ops-results': 'orders' });
      parent.appendChild(resBox);

      function updateOrderResults() {
        clearNode(resBox);
        var res = evaluateOrders(state.orderRows, state.orderPreset, state.orderAsOf, state.orderDelayDays);
        if (res.globalErrors.length > 0) {
          var ge = el('div', { className: 'dns-ops-banner is-stop', role: 'alert' });
          ge.textContent = '全局参数异常（旧结果已清空）：' + res.globalErrors.join('；');
          resBox.appendChild(ge);
          return;
        }
        if (res.empty) {
          resBox.appendChild(el('div', { className: 'dns-ops-empty' }, '暂无订单明细。可下载空 CSV 模板填写后导入，或点击「新增空白订单行」手动录入（无虚构本公司订单）。'));
          return;
        }

        if (res.mixedCurrency) {
          resBox.appendChild(el('div', { className: 'dns-ops-banner is-warn', role: 'alert' }, '检测到多币种混用（' + res.currencies.join(' / ') + '）：系统已阻止跨币种金额硬加总，请先按币种筛选或统一换算后再汇总。'));
        }
        if (res.asOf.state !== 'valid') {
          resBox.appendChild(el('div', { className: 'dns-ops-banner is-warn' }, '未填写统计基准日期：未完成在途天数与当前超期状态暂标「—」，不会静默使用系统时钟。'));
        }

        var st = res.stats;
        var kpis = el('div', { className: 'dns-ops-kpis' });
        function addK(label, val, meta, cls) {
          var k = el('div', { className: 'dns-ops-kpi ' + (cls || 'is-actual') });
          k.appendChild(el('div', { className: 'dns-ops-kpi-label' }, label));
          k.appendChild(el('div', { className: 'dns-ops-kpi-val' }, val));
          k.appendChild(el('div', { className: 'dns-ops-kpi-meta' }, meta));
          kpis.appendChild(k);
        }
        addK('去重订单数 / 原行', st ? (res.uniqueCount + ' / ' + res.rawCount) : '—', '重复ID组：' + res.dupGroups + ' · 数量 ' + (st.totalQty === null ? '—' : fmtNum(st.totalQty, 2)), res.dupGroups > 0 ? 'is-assume' : 'is-actual');
        addK('已完成 / 在途 / 欠交', st.completedOrders + ' / ' + st.inTransitOrders + ' / ' + st.backlogOrders, '欠交金额：' + (st.backlogAmt === null ? (res.mixedCurrency ? '多币种禁加' : '—') : fmtNum(st.backlogAmt, 2) + ' ' + res.currencies[0]), st.backlogOrders > 0 ? 'is-assume' : 'is-actual');
        addK('下单→发货自然日', st.o2sAvg === null ? '—' : fmtNum(st.o2sAvg, 1) + ' 天', '中位 ' + (st.o2sMedian === null ? '—' : fmtNum(st.o2sMedian, 1) + ' 天') + '（n=' + st.o2sN + '）', 'is-actual');
        addK('已完成在途（发货→签收）', st.tDoneAvg === null ? '—' : fmtNum(st.tDoneAvg, 1) + ' 天', '中位 ' + (st.tDoneMedian === null ? '—' : fmtNum(st.tDoneMedian, 1) + ' 天') + '（仅已完成 n=' + st.tDoneN + '）', 'is-actual');
        addK('未完成在途（发货→基准）', st.tActiveAvg === null ? '—' : fmtNum(st.tActiveAvg, 1) + ' 天', '中位 ' + (st.tActiveMedian === null ? '—' : fmtNum(st.tActiveMedian, 1) + ' 天') + '（仅在途 n=' + st.tActiveN + '）', 'is-assume');
        addK('异常 / 超期 / 压力新增', st.issueOrders + ' / ' + st.overdueOrders + ' / ' + st.stressHitOrders, '假设延误 ' + res.delayDays + ' 天。原已超期或原预计到港已晚于承诺的单不重复计入。', (st.issueOrders > 0 || st.overdueOrders > 0) ? 'is-stop' : (st.stressHitOrders > 0 ? 'is-assume' : 'is-actual'));
        resBox.appendChild(kpis);

        // 筛选条
        var filters = [
          { key: 'all', label: '全部(' + res.orders.length + ')' },
          { key: 'priority', label: '异常/超期(' + res.orders.filter(function (o) { return o.severity >= 2; }).length + ')' },
          { key: 'backlog', label: '欠交未发(' + st.backlogOrders + ')' },
          { key: 'stress', label: '压力新增(' + st.stressHitOrders + ')' },
          { key: 'allStress', label: '压力后超期(' + st.stressLateOrders + ')' },
          { key: 'done', label: '已完成(' + st.completedOrders + ')' }
        ];
        var fBar = el('div', { className: 'dns-ops-subtabs' });
        filters.forEach(function (fl) {
          var b = el('button', { type: 'button', className: 'dns-ops-subtab', 'aria-pressed': state.orderFilter === fl.key ? 'true' : 'false' }, fl.label);
          listen(b, 'click', function () { state.orderFilter = fl.key; updateOrderResults(); });
          fBar.appendChild(b);
        });
        resBox.appendChild(fBar);

        var shown = res.orders.filter(function (o) {
          if (state.orderFilter === 'priority') return o.severity >= 2;
          if (state.orderFilter === 'backlog') return o.isPendingShip;
          if (state.orderFilter === 'stress') return o.stressNew;
          if (state.orderFilter === 'allStress') return o.stressFlag;
          if (state.orderFilter === 'done') return o.isCompleted;
          return true;
        });

        var rWrap = el('div', { className: 'dns-ops-table-wrap' });
        var rTbl = el('table', { className: 'dns-ops-table' });
        var rTh = el('thead');
        var rHtr = el('tr');
        ['订单ID', '状态', '方式', '数量/金额', '下单→发', '在途自然日', '计划偏差', '承诺偏差', '压力ETA(+' + res.delayDays + 'd)', '优先跟进与异常'].forEach(function (h) {
          rHtr.appendChild(el('th', null, h));
        });
        rTh.appendChild(rHtr);
        rTbl.appendChild(rTh);
        var rTb = el('tbody');
        shown.forEach(function (o) {
          var tr = el('tr', { className: o.severity >= 2 ? 'is-flag-stop' : (o.severity === 1 ? 'is-flag-warn' : '') });
          tr.appendChild(el('td', null, o.orderId));
          var stBadgeCls = o.isCompleted ? 'is-ok' : (o.isOverdue ? 'is-stop' : 'is-warn');
          var tdSt = el('td');
          tdSt.appendChild(el('span', { className: 'dns-ops-badge ' + stBadgeCls }, o.statusLabel + (o.isOverdue ? '·超' + o.overdueDays + 'd' : '')));
          tr.appendChild(tdSt);
          tr.appendChild(el('td', null, o.mode));
          tr.appendChild(el('td', { className: 'is-num' }, (o.qty === null ? '—' : fmtNum(o.qty, 0)) + ' / ' + (o.amount === null ? '—' : fmtNum(o.amount, 2) + ' ' + o.currency)));
          tr.appendChild(el('td', { className: 'is-num' }, o.orderToShipDays === null ? '—' : o.orderToShipDays + 'd'));
          var transitTxt = o.isCompleted ? (o.transitCompletedDays === null ? '—' : '完 ' + o.transitCompletedDays + 'd') : (o.isInTransit ? (o.transitActiveDays === null ? '—' : '途 ' + o.transitActiveDays + 'd') : '—');
          tr.appendChild(el('td', { className: 'is-num' }, transitTxt));
          tr.appendChild(el('td', { className: 'is-num' }, o.planArriveDiff === null ? '—' : fmtSignedNum(o.planArriveDiff, 0) + 'd'));
          tr.appendChild(el('td', { className: 'is-num' }, o.promiseDiff === null ? '—' : fmtSignedNum(o.promiseDiff, 0) + 'd'));
          tr.appendChild(el('td', { className: 'is-num' }, o.stressEtaIso ? (o.stressEtaIso + (o.stressFlag ? ' (超' + o.stressOverdueDays + 'd)' : '')) : '—'));
          tr.appendChild(el('td', null, [o.issues.join('；'),o.stressNew?'压力下新增超期':o.stressFlag?'原有超期风险，未计入新增':''].filter(Boolean).join('；')||'无异常'));
          rTb.appendChild(tr);
        });
        if (shown.length === 0) {
          var trEmpty = el('tr');
          var tdE = el('td', { colspan: '10', style: 'text-align:center;color:var(--ops-ink-3)' }, '当前筛选下无记录');
          trEmpty.appendChild(tdE);
          rTb.appendChild(trEmpty);
        }
        rTbl.appendChild(rTb);
        rWrap.appendChild(rTbl);
        resBox.appendChild(rWrap);
        resBox.appendChild(el('div', { className: 'dns-ops-formula' }, '口径：自然日差 = 结束日期 − 开始日期；已完成在途 = 签收 − 发货，未完成在途 = 基准日 − 发货（两者绝不合并）；偏差 = (实际到港 或 预计ETA) − (计划/承诺日)，正数为延误。'));
      }

      updateOrderResults();
    }

    /* ==================== 视图 2：财务汇率工具 ==================== */
    function renderFxTool() {
      var wrap = el('div', { className: 'dns-ops-panel', role: 'tabpanel', 'aria-labelledby': 'dns-ops-tab-fx' });

      // 汇率源卡片（P21/P24/P25 可选；P23 离岸价独立只读对比，禁止混用！）
      var srcSec = el('div', { className: 'dns-ops-section' });
      var sHead = el('div', { className: 'dns-ops-sec-head' });
      sHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '看板汇率源与资格状态'));
      sHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '过期 / 留值 / 采集失败一律阻止自动填充正式结果'));
      srcSec.appendChild(sHead);

      var fxGrid = el('div', { className: 'dns-ops-fx-grid' });
      FX_SERIES_DEFS.forEach(function (def) {
        var info = fxSeriesMap[def.key];
        var card = el('button', {
          type: 'button',
          className: 'dns-ops-fx-card',
          'aria-pressed': state.fx.seriesKey === def.key ? 'true' : 'false',
          'data-fx-select': def.key
        });
        var top = el('div', { className: 'dns-ops-fx-top' });
        top.appendChild(el('span', { className: 'dns-ops-fx-pair' }, def.pair + '（' + def.key + '）'));
        top.appendChild(el('span', { className: 'dns-ops-badge ' + (info.eligible ? 'is-ok' : 'is-stop') }, info.statusLabel));
        card.appendChild(top);
        card.appendChild(el('div', { className: 'dns-ops-fx-rate' }, info.value !== null ? fmtNum(info.value, 4) : '—'));
        card.appendChild(el('div', { className: 'dns-ops-fx-meta' }, def.unitNote));
        card.appendChild(el('div', { className: 'dns-ops-fx-meta' }, '来源：' + (info.src || def.fallbackSrc) + ' · 日期：' + (info.date || '—') + (info.ageDays !== null ? ' · 账龄 ' + info.ageDays + 'd/' + info.slaDays + 'd' : '')));
        if (info.verification && info.verification !== 'unknown') {
          card.appendChild(el('div', { className: 'dns-ops-fx-meta' }, '核验状态：' + (info.verification === 'pass' ? '已核验' : '未双源核验（参考）')));
        }
        listen(card, 'click', function () {
          state.fx.seriesKey = def.key;
          renderActiveTool();
          announce('已选择 ' + def.pair + '（' + def.key + '）');
        });
        fxGrid.appendChild(card);
      });

      // 只读隔离卡：P23 离岸 USDCNH（严禁混用进 P21 官方中间价）
      var p21Info = fxSeriesMap.P21;
      var spreadText = (p23Ref.value !== null && p21Info && p21Info.value !== null)
        ? ('较 P21 官方价差 ' + fmtSignedNum(p23Ref.value - p21Info.value, 4) + '（' + fmtSignedNum((p23Ref.value - p21Info.value) * 10000, 0) + ' bps）')
        : '无法计算与 P21 价差';
      var offCard = el('div', { className: 'dns-ops-fx-card is-readonly', 'data-fx-readonly': 'P23' });
      var offTop = el('div', { className: 'dns-ops-fx-top' });
      offTop.appendChild(el('span', { className: 'dns-ops-fx-pair' }, 'USD/CNH 离岸参考（P23）'));
      offTop.appendChild(el('span', { className: 'dns-ops-badge is-warn' }, '只读隔离'));
      offCard.appendChild(offTop);
      offCard.appendChild(el('div', { className: 'dns-ops-fx-rate' }, p23Ref.value !== null ? fmtNum(p23Ref.value, 4) : '—'));
      offCard.appendChild(el('div', { className: 'dns-ops-fx-meta' }, spreadText + ' · ' + (p23Ref.date || '—')));
      offCard.appendChild(el('div', { className: 'dns-ops-fx-meta', style: 'font-weight:600;color:var(--ops-warn-ink)' }, '严禁与官方中间价（P21）混用或替代'));
      fxGrid.appendChild(offCard);

      srcSec.appendChild(fxGrid);
      wrap.appendChild(srcSec);
      if (global.DNSQuoteRisk && data) {
        if (!quotePanel) quotePanel = global.DNSQuoteRisk.panel(data);
        wrap.appendChild(quotePanel);
      }

      // 表单区
      var formSec = el('div', { className: 'dns-ops-section' });
      var fHead = el('div', { className: 'dns-ops-sec-head' });
      fHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '换算、锁汇与费用/毛利敏感度'));
      fHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '区分实际/看板值与假设情景；输入仅存内存'));
      formSec.appendChild(fHead);

      var fg = el('div', { className: 'dns-ops-form-grid' });

      function addSelect(id, label, val, options, onChange) {
        var f = el('div', { className: 'dns-ops-field' });
        f.appendChild(el('label', { for: id }, label));
        var s = el('select', { id: id, className: 'dns-ops-select' });
        options.forEach(function (o) { s.appendChild(el('option', { value: o.v, selected: val === o.v }, o.t)); });
        listen(s, 'change', function () { onChange(s.value); });
        f.appendChild(s);
        fg.appendChild(f);
        return s;
      }
      function addInput(id, label, val, placeholder, onInput, extra) {
        var f = el('div', { className: 'dns-ops-field' });
        f.appendChild(el('label', { for: id }, label));
        var inp = el('input', Object.assign({ id: id, className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: placeholder || '', value: val }, extra || {}));
        listen(inp, 'input', function () { onInput(inp.value); });
        f.appendChild(inp);
        fg.appendChild(f);
        return inp;
      }

      addSelect('ops-fx-mode', '采用汇率口径', state.fx.rateMode, [
        { v: 'board', t: '看板合格价（自动校验资格）' },
        { v: 'manual', t: '人工锁汇 / 合同汇率' }
      ], function (v) { state.fx.rateMode = v; renderActiveTool(); });

      if (state.fx.rateMode === 'manual') {
        addInput('ops-fx-manual', '人工锁汇汇率（1外币=x人民币）', state.fx.manualRate, '例如填写合同锁汇价', function (v) { state.fx.manualRate = v; updateFxResults(); });
        addInput('ops-fx-lockdate', '锁汇日期/备注（可选）', state.fx.lockDate, 'YYYY-MM-DD', function (v) { state.fx.lockDate = v; updateFxResults(); }, { inputmode: 'text', className: 'dns-ops-input' });
      }

      addSelect('ops-fx-dir', '换算方向', state.fx.direction, [
        { v: 'fx2cny', t: '外币 → 人民币（收汇/报价）' },
        { v: 'cny2fx', t: '人民币 → 外币（预算/反算）' }
      ], function (v) { state.fx.direction = v; updateFxResults(); });

      addInput('ops-fx-amt', '待换算金额', state.fx.amount, '留空（不预填模拟金额）', function (v) { state.fx.amount = v; updateFxResults(); });

      addSelect('ops-fx-scmode', '压力情景方式', state.fx.scenarioMode, [
        { v: 'shock', t: '按相对波动率(%)测算' },
        { v: 'direct', t: '直接指定情景汇率' }
      ], function (v) { state.fx.scenarioMode = v; renderActiveTool(); });

      if (state.fx.scenarioMode === 'shock') {
        addInput('ops-fx-shock', '汇率波动假设(%)', state.fx.shockPct, '如 -3 或 +2.5', function (v) { state.fx.shockPct = v; updateFxResults(); });
      } else {
        addInput('ops-fx-scrate', '情景目标汇率', state.fx.scenarioRate, '1外币=x人民币', function (v) { state.fx.scenarioRate = v; updateFxResults(); });
      }

      addInput('ops-fx-fee', '结汇/平台手续费率(%)', state.fx.feeRatePct, '默认 0', function (v) { state.fx.feeRatePct = v; updateFxResults(); });
      addInput('ops-fx-fixed', '固定费用(CNY)', state.fx.fixedFeeCny, '默认 0', function (v) { state.fx.fixedFeeCny = v; updateFxResults(); });
      addInput('ops-fx-cost', '对应人民币成本(CNY·可选)', state.fx.costCny, '填后自动算毛利与盈亏平衡汇率', function (v) { state.fx.costCny = v; updateFxResults(); });

      formSec.appendChild(fg);
      wrap.appendChild(formSec);

      var resBox = el('div', { 'data-ops-results': 'fx' });
      wrap.appendChild(resBox);

      function updateFxResults() {
        clearNode(resBox);
        var res = evaluateFx(state.fx, fxSeriesMap);
        if (!res.ok) {
          var err = el('div', { className: 'dns-ops-banner is-stop', role: 'alert' });
          err.appendChild(el('div', { style: 'font-weight:700' }, '无法输出有效汇率测算（旧结果已清空）：'));
          var ul = el('ul', { className: 'dns-ops-list' });
          res.errors.forEach(function (e) { ul.appendChild(el('li', null, e)); });
          err.appendChild(ul);
          resBox.appendChild(err);
          return;
        }
        res.warnings.forEach(function (w) {
          resBox.appendChild(el('div', { className: 'dns-ops-banner is-warn' }, w));
        });

        var kpis = el('div', { className: 'dns-ops-kpis' });
        function addK(label, val, meta, cls) {
          var k = el('div', { className: 'dns-ops-kpi ' + cls });
          k.appendChild(el('div', { className: 'dns-ops-kpi-label' }, label));
          k.appendChild(el('div', { className: 'dns-ops-kpi-val' }, val));
          k.appendChild(el('div', { className: 'dns-ops-kpi-meta' }, meta));
          kpis.appendChild(k);
        }

        var b = res.base;
        var sc = res.scenario;
        var dl = res.delta;

        addK(
          '当前基准汇率（' + (res.isAssumptionRate ? '人工' : '看板') + '）',
          fmtNum(res.activeRate, 4),
          res.rateSourceTag,
          res.isAssumptionRate ? 'is-assume' : 'is-actual'
        );
        addK(
          state.fx.direction === 'fx2cny' ? '折合人民币（毛额）' : '反算外币金额',
          b ? (state.fx.direction === 'fx2cny' ? 'CNY ' + fmtNum(b.cnyGross, 2) : res.def.code + ' ' + fmtNum(b.fxAmt, 2)) : '—',
          b ? (res.def.code + ' ' + fmtNum(b.fxAmt, 2) + ' · 净额 CNY ' + fmtNum(b.cnyNet, 2)) : '请输入待换算金额',
          res.isAssumptionRate ? 'is-assume' : 'is-actual'
        );
        addK(
          '基准 vs 情景差额（假设）',
          dl ? ('CNY ' + fmtSignedNum(dl.cnyNetDiff, 2)) : '—',
          dl ? ('情景汇率 ' + fmtNum(sc.rate, 4) + '（' + fmtSignedNum(dl.ratePct, 2) + '%）· 外币差 ' + fmtSignedNum(dl.fxDiff, 2)) : '填入金额与情景波动后显示',
          'is-assume'
        );
        addK(
          '毛利 / 毛利率（基准）',
          b && b.grossProfit !== null ? 'CNY ' + fmtNum(b.grossProfit, 2) : '—',
          b && b.grossProfit !== null ? ('毛利率 ' + fmtPct(b.grossMargin) + (dl && dl.marginPpDiff !== null ? ' · 情景变化 ' + fmtSignedNum(dl.marginPpDiff, 2) + 'pp' : '')) : '填写人民币成本后计算',
          b && b.grossProfit !== null && b.grossProfit < 0 ? 'is-stop' : 'is-actual'
        );
        addK(
          '盈亏平衡汇率（收汇）',
          b && b.breakevenRate !== null ? fmtNum(b.breakevenRate, 4) : '—',
          state.fx.direction === 'fx2cny' ? '低于该汇率则本单转亏' : '仅外币→人民币方向计算',
          'is-assume'
        );
        resBox.appendChild(kpis);
        resBox.appendChild(el('div', { className: 'dns-ops-formula' }, '公式：毛额(CNY) = 外币 × 汇率；净额(CNY) = 毛额 × (1 − 手续费率) − 固定费用；毛利率 = (净额 − 成本) ÷ 毛额；盈亏平衡汇率 = (成本 + 固定费用) ÷ (外币金额 × (1 − 手续费率))。'));
      }

      updateFxResults();
      body.appendChild(wrap);
    }

    /* ==================== 视图 3：人均产值、营收与利润 ==================== */
    function renderPeopleTool() {
      var wrap = el('div', { className: 'dns-ops-panel', role: 'tabpanel', 'aria-labelledby': 'dns-ops-tab-people' });

      wrap.appendChild(el('div', { className: 'dns-ops-banner is-warn' }, '产值反映生产或交付价值，营收按收入确认口径填写。本工具绝不读取外部公开招聘数据。请使用同一期间的在岗人数，招聘岗位数不能代替员工数。'));

      var formSec = el('div', { className: 'dns-ops-section' });
      var fHead = el('div', { className: 'dns-ops-sec-head' });
      fHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '期别、人数口径与核心财务录入'));
      fHead.appendChild(el('span', { className: 'dns-ops-sec-note' }, '支持亏损（负数）、零值与异常校验；仅存内存'));
      formSec.appendChild(fHead);

      var fg = el('div', { className: 'dns-ops-form-grid' });
      function pField(id, label, elNode) {
        var f = el('div', { className: 'dns-ops-field' });
        f.appendChild(el('label', { for: id }, label));
        f.appendChild(elNode);
        fg.appendChild(f);
      }

      var iPeriod = el('input', { id: 'ops-pp-period', className: 'dns-ops-input', type: 'text', placeholder: '如 2026-Q3 / 2026-11', value: state.people.period });
      listen(iPeriod, 'input', function () { state.people.period = iPeriod.value; });
      pField('ops-pp-period', '统计期别（必填便于留档）', iPeriod);

      var sPType = el('select', { id: 'ops-pp-ptype', className: 'dns-ops-select' });
      [
        { v: 'month', t: '月度（1个月）' }, { v: 'quarter', t: '季度（3个月）' },
        { v: 'half', t: '半年度（6个月）' }, { v: 'year', t: '年度（12个月）' },
        { v: 'custom', t: '自定义自然日天数' }
      ].forEach(function (o) { sPType.appendChild(el('option', { value: o.v, selected: state.people.periodType === o.v }, o.t)); });
      listen(sPType, 'change', function () { state.people.periodType = sPType.value; renderActiveTool(); });
      pField('ops-pp-ptype', '期别跨度', sPType);

      if (state.people.periodType === 'custom') {
        var iDays = el('input', { id: 'ops-pp-days', className: 'dns-ops-input is-num', type: 'text', inputmode: 'numeric', placeholder: '如 90', value: state.people.customDays });
        listen(iDays, 'input', function () { state.people.customDays = iDays.value; updatePeopleResults(); });
        pField('ops-pp-days', '自定义天数', iDays);
      }

      var sUnit = el('select', { id: 'ops-pp-unit', className: 'dns-ops-select' });
      [{ v: '万元', t: '万元（人民币）' }, { v: '元', t: '元（人民币）' }].forEach(function (o) {
        sUnit.appendChild(el('option', { value: o.v, selected: state.people.unit === o.v }, o.t));
      });
      listen(sUnit, 'change', function () { state.people.unit = sUnit.value; updatePeopleResults(); });
      pField('ops-pp-unit', '统一金额单位', sUnit);

      var sHeadMode = el('select', { id: 'ops-pp-hmode', className: 'dns-ops-select' });
      [{ v: 'avg2', t: '期初期末平均：(期初+期末)/2' }, { v: 'direct', t: '直接填期间平均在岗人数' }].forEach(function (o) {
        sHeadMode.appendChild(el('option', { value: o.v, selected: state.people.headMode === o.v }, o.t));
      });
      listen(sHeadMode, 'change', function () { state.people.headMode = sHeadMode.value; renderActiveTool(); });
      pField('ops-pp-hmode', '平均人数口径', sHeadMode);

      if (state.people.headMode === 'avg2') {
        var iStart = el('input', { id: 'ops-pp-start', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '期初在岗人数', value: state.people.startHead });
        var iEnd = el('input', { id: 'ops-pp-end', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '期末在岗人数', value: state.people.endHead });
        listen(iStart, 'input', function () { state.people.startHead = iStart.value; updatePeopleResults(); });
        listen(iEnd, 'input', function () { state.people.endHead = iEnd.value; updatePeopleResults(); });
        pField('ops-pp-start', '期初在岗人数（人）', iStart);
        pField('ops-pp-end', '期末在岗人数（人）', iEnd);
      } else {
        var iAvg = el('input', { id: 'ops-pp-avg', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '期间平均在岗人数', value: state.people.avgHead });
        listen(iAvg, 'input', function () { state.people.avgHead = iAvg.value; updatePeopleResults(); });
        pField('ops-pp-avg', '期间平均在岗人数（人）', iAvg);
      }

      var iOut = el('input', { id: 'ops-pp-out', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '可选，空值即空值', value: state.people.output });
      var iRev = el('input', { id: 'ops-pp-rev', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '可选，空值即空值', value: state.people.revenue });
      var iPro = el('input', { id: 'ops-pp-pro', className: 'dns-ops-input is-num', type: 'text', inputmode: 'decimal', placeholder: '可填负数表示亏损', value: state.people.profit });
      listen(iOut, 'input', function () { state.people.output = iOut.value; updatePeopleResults(); });
      listen(iRev, 'input', function () { state.people.revenue = iRev.value; updatePeopleResults(); });
      listen(iPro, 'input', function () { state.people.profit = iPro.value; updatePeopleResults(); });
      pField('ops-pp-out', '总产值（≠营收）', iOut);
      pField('ops-pp-rev', '营业收入', iRev);
      pField('ops-pp-pro', '利润（允许负值亏损）', iPro);

      formSec.appendChild(fg);
      wrap.appendChild(formSec);

      var resBox = el('div', { 'data-ops-results': 'people' });
      wrap.appendChild(resBox);

      // 可选部门对照表
      var deptSec = el('div', { className: 'dns-ops-section' });
      var dHead = el('div', { className: 'dns-ops-sec-head' });
      dHead.appendChild(el('h3', { className: 'dns-ops-sec-title' }, '部门对照（可选，仅内存）'));
      var bAddDept = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-primary' }, '新增对比部门');
      listen(bAddDept, 'click', function () {
        state.people.depts.push(createEmptyDeptRow(state.deptSeq++));
        renderActiveTool();
        announce('已新增部门对比行，共 ' + state.people.depts.length + ' 行');
      });
      dHead.appendChild(bAddDept);
      deptSec.appendChild(dHead);

      if (state.people.depts.length === 0) {
        deptSec.appendChild(el('div', { className: 'dns-ops-empty' }, '未添加部门对照行。如需横向对比各部门人均产出与利润，点击右上「新增对比部门」。'));
      } else {
        var dWrap = el('div', { className: 'dns-ops-table-wrap' });
        var dTbl = el('table', { className: 'dns-ops-table' });
        var dTh = el('thead');
        var dHtr = el('tr');
        var headCols = ['部门名称'];
        if (state.people.headMode === 'avg2') { headCols.push('期初人', '期末人'); }
        else headCols.push('平均人');
        headCols.push('产值', '营收', '利润', '操作');
        headCols.forEach(function (h) { dHtr.appendChild(el('th', null, h)); });
        dTh.appendChild(dHtr);
        dTbl.appendChild(dTh);
        var dTb = el('tbody');
        state.people.depts.forEach(function (dept, idx) {
          var tr = el('tr');
          function addCell(field, isNum, ph, extraCls) {
            var td = el('td');
            var inp = el('input', { type: 'text', className: 'dns-ops-cell-input' + (isNum ? ' is-num' : '') + (extraCls ? ' ' + extraCls : ''), placeholder: ph || '', value: dept[field], 'aria-label': '部门' + (idx + 1) + ' ' + field });
            listen(inp, 'input', function () { dept[field] = inp.value; updatePeopleResults(); });
            td.appendChild(inp);
            tr.appendChild(td);
          }
          addCell('name', false, '部门名', 'is-name');
          if (state.people.headMode === 'avg2') { addCell('startHead', true, '人'); addCell('endHead', true, '人'); }
          else addCell('avgHead', true, '人');
          addCell('output', true, state.people.unit);
          addCell('revenue', true, state.people.unit);
          addCell('profit', true, '可负');
          var tdOp = el('td');
          var bDel = el('button', { type: 'button', className: 'dns-ops-btn is-sm is-danger', 'aria-label': '删除部门' + (idx + 1) }, '删');
          listen(bDel, 'click', function () { state.people.depts.splice(idx, 1); renderActiveTool(); });
          tdOp.appendChild(bDel);
          tr.appendChild(tdOp);
          dTb.appendChild(tr);
        });
        dTbl.appendChild(dTb);
        dWrap.appendChild(dTbl);
        deptSec.appendChild(dWrap);
      }

      var deptResBox = el('div', { style: 'margin-top:10px', 'data-ops-results': 'depts' });
      deptSec.appendChild(deptResBox);
      wrap.appendChild(deptSec);

      function updatePeopleResults() {
        clearNode(resBox);
        clearNode(deptResBox);
        var pr = evaluatePeopleEntity(state.people, state.people.headMode);
        if (!pr.ok) {
          var err = el('div', { className: 'dns-ops-banner is-stop', role: 'alert' });
          err.appendChild(el('div', { style: 'font-weight:700' }, '人数或金额输入异常，已清空旧有效结果：'));
          var ul = el('ul', { className: 'dns-ops-list' });
          pr.errors.forEach(function (e) { ul.appendChild(el('li', null, e)); });
          err.appendChild(ul);
          resBox.appendChild(err);
        } else if (pr.empty) {
          resBox.appendChild(el('div', { className: 'dns-ops-empty' }, '尚未录入人数与产值/营收/利润（空值即空值，不读取公开招聘数据）。'));
        } else {
          pr.warnings.forEach(function (w) {
            resBox.appendChild(el('div', { className: 'dns-ops-banner is-warn' }, w));
          });
          var u = state.people.unit;
          var kpis = el('div', { className: 'dns-ops-kpis' });
          function addK(label, val, meta, cls, isNeg) {
            var k = el('div', { className: 'dns-ops-kpi ' + cls });
            k.appendChild(el('div', { className: 'dns-ops-kpi-label' }, label));
            k.appendChild(el('div', { className: 'dns-ops-kpi-val' + (isNeg ? ' is-neg' : '') }, val));
            k.appendChild(el('div', { className: 'dns-ops-kpi-meta' }, meta));
            kpis.appendChild(k);
          }
          addK('平均在岗人数', fmtNum(pr.head, 2) + ' 人', pr.headFormula + (state.people.period ? ' · ' + state.people.period : ''), 'is-actual', false);
          addK('人均产值（≠营收）', pr.outPerHead === null ? '—' : fmtNum(pr.outPerHead, 2) + ' ' + u + '/人', pr.output === null ? '未填产值' : '总产值 ' + fmtNum(pr.output, 2) + ' ' + u, 'is-actual', pr.outPerHead !== null && pr.outPerHead < 0);
          addK('人均营收', pr.revPerHead === null ? '—' : fmtNum(pr.revPerHead, 2) + ' ' + u + '/人', pr.revenue === null ? '未填营收' : '总营收 ' + fmtNum(pr.revenue, 2) + ' ' + u, 'is-actual', pr.revPerHead !== null && pr.revPerHead < 0);
          addK('人均利润', pr.proPerHead === null ? '—' : fmtNum(pr.proPerHead, 2) + ' ' + u + '/人', pr.profitMargin === null ? (pr.revenue === 0 ? '营收为0，不计算利润率' : '利润率 —') : '利润率 ' + fmtPct(pr.profitMargin), pr.proPerHead !== null && pr.proPerHead < 0 ? 'is-stop' : 'is-actual', pr.proPerHead !== null && pr.proPerHead < 0);
          if (pr.outputRevGap !== null) {
            addK('产值 − 营收口径差', fmtSignedNum(pr.outputRevGap, 2) + ' ' + u, '确认产值≠营收，勿混用对比', 'is-assume', false);
          }
          resBox.appendChild(kpis);
          resBox.appendChild(el('div', { className: 'dns-ops-formula' }, '公式：人均指标 = 期间金额 ÷ 平均在岗人数；期初期末平均 = (期初 + 期末) ÷ 2；利润率 = 利润 ÷ 营业收入 × 100%（仅营收 > 0 时计算）。'));
        }

        // 部门对照结果表
        if (state.people.depts.length > 0) {
          var dw = el('div', { className: 'dns-ops-table-wrap' });
          var dt = el('table', { className: 'dns-ops-table' });
          var dth = el('thead');
          var dhtr = el('tr');
          ['部门', '平均人数', '人均产值(' + state.people.unit + ')', '人均营收(' + state.people.unit + ')', '人均利润(' + state.people.unit + ')', '利润率', '状态/提示'].forEach(function (h, i) {
            dhtr.appendChild(el('th', { className: i >= 1 && i <= 5 ? 'is-num' : '' }, h));
          });
          dth.appendChild(dhtr);
          dt.appendChild(dth);
          var dtb = el('tbody');
          state.people.depts.forEach(function (dept, idx) {
            var dr = evaluatePeopleEntity(dept, state.people.headMode);
            var tr = el('tr', { className: (!dr.ok && !dr.empty) ? 'is-flag-stop' : (dr.warnings.length ? 'is-flag-warn' : '') });
            tr.appendChild(el('td', null, dept.name || ('部门' + (idx + 1))));
            tr.appendChild(el('td', { className: 'is-num' }, dr.ok && dr.head !== null ? fmtNum(dr.head, 2) : '—'));
            tr.appendChild(el('td', { className: 'is-num' }, dr.ok && dr.outPerHead !== null ? fmtNum(dr.outPerHead, 2) : '—'));
            tr.appendChild(el('td', { className: 'is-num' }, dr.ok && dr.revPerHead !== null ? fmtNum(dr.revPerHead, 2) : '—'));
            tr.appendChild(el('td', { className: 'is-num' }, dr.ok && dr.proPerHead !== null ? fmtNum(dr.proPerHead, 2) : '—'));
            tr.appendChild(el('td', { className: 'is-num' }, dr.ok && dr.profitMargin !== null ? fmtPct(dr.profitMargin) : '—'));
            var msg = dr.empty ? '空行' : (!dr.ok ? dr.errors.join('；') : (dr.warnings.length ? dr.warnings.join('；') : '正常'));
            tr.appendChild(el('td', null, msg));
            dtb.appendChild(tr);
          });
          dt.appendChild(dtb);
          dw.appendChild(dt);
          deptResBox.appendChild(dw);
        }
      }

      updatePeopleResults();
      body.appendChild(wrap);
    }

    function renderActiveTool() {
      clearNode(body);
      if (state.activeTool === 'orders') renderOrdersTool();
      else if (state.activeTool === 'fx') renderFxTool();
      else renderPeopleTool();
    }

    renderActiveTool();

    var api = {
      ok: true,
      version: VERSION,
      page: page,
      getActiveTool: function () { return state.activeTool; },
      switchTool: function (k) { switchTool(k, false); },
      unmount: function () { return unmount(root); }
    };

    var instRecord = { cleanups: cleanups, state: state, api: api };
    if (INSTANCES) INSTANCES.set(root, instRecord);
    else root.__dnsOpsInst = instRecord;

    return api;
  }

  global.DNSOps = {
    version: VERSION,
    mount: mount,
    unmount: unmount
  };
})(typeof window !== 'undefined' ? window : globalThis);
