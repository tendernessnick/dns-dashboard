/* 看板/预测复盘/ledger.js
 * DNS「预测复盘」独立组件（纯内存、离线安全、零自动挂载、零第三方依赖）
 * 挂载接口：window.DNSLedger.mount(root, { seed }) -> api | { ok: false, error, reason }
 * 卸载接口：window.DNSLedger.unmount(root)
 * 返回 api：{ ok: true, addSeed(seed), getSummary(), getRecordCount(), destroy() }
 * 安全边界：纯内存运行，严禁浏览器本地存储、网络请求、动态代码执行、改写地址栏或输出业务日志
 */
(function (global) {
  'use strict';

  var SCHEMA_NAME = 'dns-forecast-ledger';
  var SCHEMA_VERSION = 1;
  var MAX_FILE_BYTES = 1048576; // 1 MB
  var MAX_RECORDS = 500;
  var MAX_NUM = 1e13;
  var MAX_WAPE = 10000;
  var EPS = 1e-6;
  var MONTH_RE = /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/;
  var SERIES_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  var FORBIDDEN_KEYS = Object.create(null);
  FORBIDDEN_KEYS['__proto__'] = true;
  FORBIDDEN_KEYS['constructor'] = true;
  FORBIDDEN_KEYS['prototype'] = true;
  var DANGEROUS_TEXT_RE = /(<\s*\/?\s*(?:script|iframe|object|embed|svg|img|style|link|meta|form|input|button|a|div|span)\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=|[\x00-\x08\x0B\x0C\x0E-\x1F\x7F])/i;
  var FORMULA_PREFIX_RE = /^[=+@\t\r]/;
  var PURE_NUM_RE = /^-?\d+(?:\.\d+)?$/;
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null;
  var INSTANCE_FALLBACK = [];

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isPlainObject(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    if (Object.prototype.toString.call(v) !== '[object Object]') return false;
    var proto = Object.getPrototypeOf(v);
    return proto === null || Object.getPrototypeOf(proto) === null;
  }

  function isSafeKey(k) {
    return typeof k === 'string' && !FORBIDDEN_KEYS[k];
  }

  function hasDangerousKeyDeep(obj, depth) {
    if (depth > 8) return true;
    if (!obj || typeof obj !== 'object') return false;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!isSafeKey(k)) return true;
      var v = obj[k];
      if (v && typeof v === 'object' && hasDangerousKeyDeep(v, depth + 1)) return true;
    }
    return false;
  }

  function validMonth(s) {
    return typeof s === 'string' && MONTH_RE.test(s);
  }

  function incMonth(ym, step) {
    var parts = ym.split('-');
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var total = y * 12 + (m - 1) + step;
    var ny = Math.floor(total / 12);
    var nm = (total % 12) + 1;
    return String(ny) + '-' + (nm < 10 ? '0' + nm : String(nm));
  }

  function validateText(value, fieldName, maxLen, required) {
    if (value === null || value === undefined || value === '') {
      if (required) return { ok: false, reason: fieldName + ' 不能为空。' };
      return { ok: true, value: '' };
    }
    if (typeof value !== 'string') return { ok: false, reason: fieldName + ' 必须为文本。' };
    var trimmed = value.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ').trim();
    if (required && !trimmed) return { ok: false, reason: fieldName + ' 不能为空。' };
    if (trimmed.length > maxLen) return { ok: false, reason: fieldName + ' 超过长度上限（' + maxLen + ' 字）。' };
    if (DANGEROUS_TEXT_RE.test(trimmed)) return { ok: false, reason: fieldName + ' 包含不安全的标记或控制字符，已拒绝。' };
    if (FORMULA_PREFIX_RE.test(trimmed)) return { ok: false, reason: fieldName + ' 不能以公式符号（=、+、@ 或制表符）开头。' };
    if (trimmed.charAt(0) === '-' && !PURE_NUM_RE.test(trimmed) && fieldName !== '调整理由' && fieldName !== '实绩说明') {
      return { ok: false, reason: fieldName + ' 不能以减号公式前缀开头。' };
    }
    return { ok: true, value: trimmed };
  }

  function normalizeNum(n) {
    return (Object.is ? Object.is(n, -0) : (n === 0 && 1 / n === -Infinity)) ? 0 : n;
  }

  function numToPlainString(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '';
    var v = normalizeNum(n);
    var s = String(v);
    if (!/[eE]/.test(s)) return s;
    var neg = s.charAt(0) === '-';
    var body = neg ? s.slice(1) : s;
    var parts = body.split(/[eE]/);
    var mant = parts[0];
    var exp = parseInt(parts[1], 10);
    var dotIdx = mant.indexOf('.');
    var digits = dotIdx === -1 ? mant : mant.replace('.', '');
    var decPos = (dotIdx === -1 ? mant.length : dotIdx) + exp;
    var out;
    if (decPos <= 0) {
      out = '0.' + new Array(-decPos + 1).join('0') + digits;
    } else if (decPos >= digits.length) {
      out = digits + new Array(decPos - digits.length + 1).join('0');
    } else {
      out = digits.slice(0, decPos) + '.' + digits.slice(decPos);
    }
    return (neg ? '-' : '') + out;
  }

  function validateNonNegNum(v, fieldName, maxVal) {
    var cap = typeof maxVal === 'number' ? maxVal : MAX_NUM;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > cap) {
      return { ok: false, reason: fieldName + ' 须为 0 至 ' + cap + ' 之间的有限非负数。' };
    }
    return { ok: true, value: normalizeNum(v) };
  }

  function validateAdjustment(v, point) {
    if (v === null || v === undefined) return { ok: true, value: null };
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > MAX_NUM) {
      return { ok: false, reason: '人工调整量 adjustment 须为 null 或绝对值不超过 ' + MAX_NUM + ' 的有效有限数。' };
    }
    if (point + v < -EPS) {
      return { ok: false, reason: '调整后预测值（模型原值 + 人工调整）不得为负数。' };
    }
    return { ok: true, value: normalizeNum(v) };
  }

  function validateSeed(seed) {
    if (!isPlainObject(seed)) {
      return { ok: false, error: 'invalid_seed', reason: '预测种子须为普通对象或 null。' };
    }
    if (hasDangerousKeyDeep(seed, 0)) {
      return { ok: false, error: 'invalid_seed', reason: '预测种子包含非法键名。' };
    }
    var source = seed.source;
    if (source !== 'sorftime' && source !== 'private') {
      return { ok: false, error: 'invalid_seed', reason: 'source 仅允许 "sorftime" 或 "private"。' };
    }
    var seriesId = seed.seriesId;
    if (typeof seriesId !== 'string' || !SERIES_ID_RE.test(seriesId) || !isSafeKey(seriesId)) {
      return { ok: false, error: 'invalid_seed', reason: 'seriesId 须为 1–64 位英文、数字、连字符或下划线短键。' };
    }
    var lblRes = validateText(seed.label, '显示名称 label', 120, true);
    if (!lblRes.ok) return { ok: false, error: 'invalid_seed', reason: lblRes.reason };
    if (seed.unit !== '件') {
      return { ok: false, error: 'invalid_seed', reason: 'unit 固定为 "件"。' };
    }
    if (!validMonth(seed.cutoff)) {
      return { ok: false, error: 'invalid_seed', reason: 'cutoff 须为有效 YYYY-MM 月份。' };
    }
    if (!validMonth(seed.target)) {
      return { ok: false, error: 'invalid_seed', reason: 'target 须为有效 YYYY-MM 月份。' };
    }
    var h = seed.h;
    if (!Number.isInteger(h) || h < 1 || h > 3) {
      return { ok: false, error: 'invalid_seed', reason: 'h（提前月数）须为整数 1、2 或 3。' };
    }
    if (incMonth(seed.cutoff, h) !== seed.target) {
      return { ok: false, error: 'invalid_seed', reason: '截止月 ' + seed.cutoff + ' 加 ' + h + ' 个月应为 ' + incMonth(seed.cutoff, h) + '，与目标月 ' + seed.target + ' 不一致。' };
    }
    var modelRes = validateText(seed.model, '模型名称 model', 60, true);
    if (!modelRes.ok) return { ok: false, error: 'invalid_seed', reason: modelRes.reason };

    var pRes = validateNonNegNum(seed.point, '点预测 point');
    if (!pRes.ok) return { ok: false, error: 'invalid_seed', reason: pRes.reason };
    var bRes = validateNonNegNum(seed.basePoint, '持平基线 basePoint');
    if (!bRes.ok) return { ok: false, error: 'invalid_seed', reason: bRes.reason };
    var lRes = validateNonNegNum(seed.low, '参考下界 low');
    if (!lRes.ok) return { ok: false, error: 'invalid_seed', reason: lRes.reason };
    var hiRes = validateNonNegNum(seed.high, '参考上界 high');
    if (!hiRes.ok) return { ok: false, error: 'invalid_seed', reason: hiRes.reason };

    if (lRes.value > hiRes.value + EPS) {
      return { ok: false, error: 'invalid_seed', reason: '参考下界 low 不得大于上界 high。' };
    }
    if (pRes.value < lRes.value - EPS || pRes.value > hiRes.value + EPS) {
      return { ok: false, error: 'invalid_seed', reason: '点预测 point 须位于参考区间 [low, high] 内。' };
    }

    var wape = null;
    if (seed.wape === null) {
      wape = null;
    } else if (typeof seed.wape === 'number' && Number.isFinite(seed.wape) && seed.wape >= 0 && seed.wape <= MAX_WAPE) {
      wape = seed.wape;
    } else {
      return { ok: false, error: 'invalid_seed', reason: 'wape 须为 null 或 0 至 ' + MAX_WAPE + ' 之间的有限非负数。' };
    }

    return {
      ok: true,
      seed: {
        source: source,
        seriesId: seriesId,
        label: lblRes.value,
        unit: '件',
        cutoff: seed.cutoff,
        target: seed.target,
        h: h,
        model: modelRes.value,
        point: pRes.value,
        basePoint: bRes.value,
        low: lRes.value,
        high: hiRes.value,
        wape: wape
      }
    };
  }

  function recordKey(r) {
    return r.source + '::' + r.seriesId + '::' + r.target + '::h' + r.h;
  }

  function bucketKey(r) {
    return r.source + '::' + r.seriesId + '::h' + r.h;
  }

  function nowStamp() {
    var d = new Date();
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function makeRecordFromSeed(s, origin, extra) {
    var rec = {
      id: recordKey(s),
      source: s.source,
      seriesId: s.seriesId,
      label: s.label,
      unit: '件',
      cutoff: s.cutoff,
      target: s.target,
      h: s.h,
      model: s.model,
      point: normalizeNum(s.point),
      basePoint: normalizeNum(s.basePoint),
      low: normalizeNum(s.low),
      high: normalizeNum(s.high),
      wape: s.wape === null ? null : normalizeNum(s.wape),
      savedAt: (extra && typeof extra.savedAt === 'string') ? extra.savedAt : nowStamp(),
      origin: origin || 'seed',
      adjustment: (extra && typeof extra.adjustment === 'number') ? normalizeNum(extra.adjustment) : null,
      adjustReason: (extra && typeof extra.adjustReason === 'string') ? extra.adjustReason : '',
      actual: (extra && typeof extra.actual === 'number') ? normalizeNum(extra.actual) : null,
      actualNote: (extra && typeof extra.actualNote === 'string') ? extra.actualNote : '',
      actualAt: (extra && typeof extra.actualAt === 'string') ? extra.actualAt : ''
    };
    return rec;
  }

  function canonicalRecordForHash(r) {
    return {
      source: r.source,
      seriesId: r.seriesId,
      label: r.label,
      unit: r.unit,
      cutoff: r.cutoff,
      target: r.target,
      h: r.h,
      model: r.model,
      point: normalizeNum(r.point),
      basePoint: normalizeNum(r.basePoint),
      low: normalizeNum(r.low),
      high: normalizeNum(r.high),
      wape: r.wape === null ? null : normalizeNum(r.wape),
      savedAt: r.savedAt,
      origin: r.origin,
      adjustment: r.adjustment === null ? null : normalizeNum(r.adjustment),
      adjustReason: r.adjustReason,
      actual: r.actual === null ? null : normalizeNum(r.actual),
      actualNote: r.actualNote,
      actualAt: r.actualAt
    };
  }

  function csvNum(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '';
    return numToPlainString(normalizeNum(v));
  }

  function csvDerivedNum(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '';
    var n = normalizeNum(v);
    if (n !== 0 && Math.abs(n) < 1e12) {
      n = normalizeNum(Number(n.toPrecision(14)));
    }
    return numToPlainString(n);
  }

  // 纯 JS 双路 FNV-1a 64-bit 风格校验摘要（离线 file:// 与 about:srcdoc 均可稳定运行，不冒充密码学签批）
  function fnvHex(str) {
    var h1 = 0x811c9dc5 >>> 0;
    var h2 = 0x01000193 >>> 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + i) & 0xffff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }

  function computeArchiveChecksum(source, records) {
    var canon = JSON.stringify({
      schema: SCHEMA_NAME,
      version: SCHEMA_VERSION,
      source: source,
      records: records.map(canonicalRecordForHash)
    });
    return 'fnv64-' + fnvHex(canon);
  }

  function validateRecordFull(raw, idx) {
    var prefix = '第 ' + (idx + 1) + ' 条记录：';
    if (!isPlainObject(raw)) return { ok: false, reason: prefix + '不是有效对象。' };
    if (hasDangerousKeyDeep(raw, 0)) return { ok: false, reason: prefix + '包含非法键名。' };
    var sr = validateSeed({
      source: raw.source,
      seriesId: raw.seriesId,
      label: raw.label,
      unit: raw.unit,
      cutoff: raw.cutoff,
      target: raw.target,
      h: raw.h,
      model: raw.model,
      point: raw.point,
      basePoint: raw.basePoint,
      low: raw.low,
      high: raw.high,
      wape: hasOwn(raw, 'wape') ? raw.wape : null
    });
    if (!sr.ok) return { ok: false, reason: prefix + sr.reason };

    var adjustment = null;
    if (hasOwn(raw, 'adjustment') && raw.adjustment !== null && raw.adjustment !== undefined) {
      var adjRes = validateAdjustment(raw.adjustment, sr.seed.point);
      if (!adjRes.ok) {
        return { ok: false, reason: prefix + adjRes.reason };
      }
      adjustment = adjRes.value;
    }

    var reasonRes = validateText(hasOwn(raw, 'adjustReason') ? raw.adjustReason : '', '调整理由', 200, false);
    if (!reasonRes.ok) return { ok: false, reason: prefix + reasonRes.reason };

    var actual = null;
    if (hasOwn(raw, 'actual') && raw.actual !== null && raw.actual !== undefined) {
      var aRes = validateNonNegNum(raw.actual, '实际销量 actual');
      if (!aRes.ok) return { ok: false, reason: prefix + aRes.reason };
      actual = aRes.value;
    }

    var noteRes = validateText(hasOwn(raw, 'actualNote') ? raw.actualNote : '', '实绩说明', 160, false);
    if (!noteRes.ok) return { ok: false, reason: prefix + noteRes.reason };

    var savedRes = validateText(hasOwn(raw, 'savedAt') ? raw.savedAt : '', '留存时间', 40, false);
    if (!savedRes.ok) return { ok: false, reason: prefix + savedRes.reason };

    var actualAtRes = validateText(hasOwn(raw, 'actualAt') ? raw.actualAt : '', '实绩录入时间', 40, false);
    if (!actualAtRes.ok) return { ok: false, reason: prefix + actualAtRes.reason };

    var origin = (raw.origin === 'seed' || raw.origin === 'manual' || raw.origin === 'import') ? raw.origin : 'import';

    return {
      ok: true,
      record: makeRecordFromSeed(sr.seed, origin, {
        savedAt: savedRes.value || nowStamp(),
        adjustment: adjustment,
        adjustReason: reasonRes.value,
        actual: actual,
        actualNote: noteRes.value,
        actualAt: actualAtRes.value
      })
    };
  }

  function parseOptionalNumberInput(raw) {
    if (raw === null || raw === undefined) return { ok: true, value: null };
    var s = String(raw).trim();
    if (!s) return { ok: true, value: null };
    if (!PURE_NUM_RE.test(s)) return { ok: false, reason: '请输入有效的数字（不支持科学计数法、逗号或单位文字）。' };
    var n = Number(s);
    if (!Number.isFinite(n)) return { ok: false, reason: '数值超出有效范围。' };
    return { ok: true, value: normalizeNum(n) };
  }

  function rowMetrics(r) {
    var hasActual = typeof r.actual === 'number' && Number.isFinite(r.actual);
    var hasAdj = typeof r.adjustment === 'number' && Number.isFinite(r.adjustment);
    var adjustedPoint = hasAdj ? Math.max(0, r.point + r.adjustment) : null;
    if (!hasActual) {
      return {
        hasActual: false,
        hasAdj: hasAdj,
        adjustedPoint: adjustedPoint,
        baseErr: null, baseAbs: null, basePct: null,
        modelErr: null, modelAbs: null, modelPct: null,
        adjErr: null, adjAbs: null, adjPct: null,
        inBand: null,
        modelVsBase: null,
        adjVsModel: null,
        adjVsBase: null
      };
    }
    var baseErr = r.basePoint - r.actual;
    var modelErr = r.point - r.actual;
    var baseAbs = Math.abs(baseErr);
    var modelAbs = Math.abs(modelErr);
    var adjErr = hasAdj ? adjustedPoint - r.actual : null;
    var adjAbs = hasAdj ? Math.abs(adjErr) : null;
    var pct = function (absErr) { return r.actual > 0 ? (absErr / r.actual) * 100 : null; };
    var cmp = function (a, b) {
      if (a + EPS < b) return 'better';
      if (a > b + EPS) return 'worse';
      return 'tie';
    };
    var inBand = r.actual >= r.low - EPS && r.actual <= r.high + EPS ? 'in' : (r.actual < r.low - EPS ? 'low' : 'high');
    return {
      hasActual: true,
      hasAdj: hasAdj,
      adjustedPoint: adjustedPoint,
      baseErr: baseErr, baseAbs: baseAbs, basePct: pct(baseAbs),
      modelErr: modelErr, modelAbs: modelAbs, modelPct: pct(modelAbs),
      adjErr: adjErr, adjAbs: adjAbs, adjPct: pct(adjAbs),
      inBand: inBand,
      modelVsBase: cmp(modelAbs, baseAbs),
      adjVsModel: hasAdj ? cmp(adjAbs, modelAbs) : null,
      adjVsBase: hasAdj ? cmp(adjAbs, baseAbs) : null
    };
  }

  function aggregateMetrics(rows, getPred) {
    if (!rows.length) return { n: 0, mae: null, wape: null, bias: null, actualSum: 0 };
    var absSum = 0;
    var errSum = 0;
    var actualSum = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var pred = getPred(r);
      var err = pred - r.actual;
      absSum += Math.abs(err);
      errSum += err;
      actualSum += Math.abs(r.actual);
    }
    return {
      n: rows.length,
      mae: absSum / rows.length,
      wape: actualSum > 0 ? (absSum / actualSum) * 100 : null,
      bias: errSum / rows.length,
      actualSum: actualSum
    };
  }

  function computeBucketSummary(rows) {
    var withActual = [];
    var commonThree = [];
    var inBandCount = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var m = rowMetrics(r);
      if (m.hasActual) {
        withActual.push(r);
        if (m.inBand === 'in') inBandCount++;
        if (m.hasAdj) commonThree.push(r);
      }
    }
    return {
      totalRows: rows.length,
      actualRows: withActual.length,
      commonRows: commonThree.length,
      missingAdjInActual: withActual.length - commonThree.length,
      inBandCount: inBandCount,
      allActual: {
        base: aggregateMetrics(withActual, function (r) { return r.basePoint; }),
        model: aggregateMetrics(withActual, function (r) { return r.point; })
      },
      commonThree: {
        base: aggregateMetrics(commonThree, function (r) { return r.basePoint; }),
        model: aggregateMetrics(commonThree, function (r) { return r.point; }),
        adj: aggregateMetrics(commonThree, function (r) { return Math.max(0, r.point + r.adjustment); })
      }
    };
  }

  function fmtNum(v, maxFrac) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    var n = normalizeNum(v);
    if (n !== 0 && Math.abs(n) < 0.01) {
      return numToPlainString(normalizeNum(Number(n.toPrecision(6))));
    }
    var digits = typeof maxFrac === 'number' ? maxFrac : (Math.abs(n - Math.round(n)) < 1e-4 ? 0 : 2);
    return n.toLocaleString('zh-CN', { minimumFractionDigits: digits === 0 ? 0 : Math.min(2, digits), maximumFractionDigits: digits });
  }

  function fmtSigned(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    var n = normalizeNum(v);
    if (n === 0) return '0';
    var s = fmtNum(Math.abs(n), 2);
    return (n > 0 ? '+' : '−') + s;
  }

  function fmtPct(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '不适用（实际为 0）';
    return v.toFixed(2) + '%';
  }

  function csvCell(v) {
    if (v === null || v === undefined) return '""';
    var s = String(v).replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
    if (FORMULA_PREFIX_RE.test(s) || (s.charAt(0) === '-' && !PURE_NUM_RE.test(s))) {
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function buildCsv(records) {
    var headers = [
      '来源', '序列代号', '名称', '单位', '截止月', '提前月数', '目标月', '方法',
      '持平基线', '模型原值', '参考下界', '参考上界', '当次留出WAPE(%)',
      '人工调整量', '调整后预测', '调整理由',
      '实际销量', '实绩说明',
      '基线误差', '基线绝对误差', '模型误差', '模型绝对误差', '调整误差', '调整绝对误差',
      '区间命中', '模型vs基线', '调整vs模型', '调整vs基线', '留存时间', '录入方式'
    ];
    var cmpLabel = function (c) { return c === 'better' ? '改善' : c === 'worse' ? '更差' : c === 'tie' ? '持平' : ''; };
    var bandLabel = function (b) { return b === 'in' ? '区间内' : b === 'low' ? '低于下界' : b === 'high' ? '高于上界' : ''; };
    var lines = [headers.map(csvCell).join(',')];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      var m = rowMetrics(r);
      var row = [
        r.source === 'sorftime' ? '外部榜单(sorftime)' : '本机自有(private)',
        r.seriesId, r.label, r.unit, r.cutoff, r.h, r.target, r.model,
        csvNum(r.basePoint), csvNum(r.point), csvNum(r.low), csvNum(r.high), csvNum(r.wape),
        csvNum(r.adjustment), csvDerivedNum(m.adjustedPoint), r.adjustReason,
        csvNum(r.actual), r.actualNote,
        csvDerivedNum(m.baseErr), csvDerivedNum(m.baseAbs),
        csvDerivedNum(m.modelErr), csvDerivedNum(m.modelAbs),
        csvDerivedNum(m.adjErr), csvDerivedNum(m.adjAbs),
        bandLabel(m.inBand), cmpLabel(m.modelVsBase), cmpLabel(m.adjVsModel), cmpLabel(m.adjVsBase),
        r.savedAt, r.origin
      ];
      lines.push(row.map(csvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  function buildArchiveJson(source, records) {
    var payload = {
      schema: SCHEMA_NAME,
      version: SCHEMA_VERSION,
      source: source,
      exportedAt: nowStamp(),
      disclaimer: '本机预测复盘档案（仅用于回顾对比，不构成不可篡改审计或企业正式签批）。',
      records: records.map(canonicalRecordForHash)
    };
    payload.checksum = computeArchiveChecksum(source, payload.records);
    return JSON.stringify(payload, null, 2);
  }

  function parseArchiveJson(text, byteSize) {
    if (typeof text !== 'string') return { ok: false, error: 'invalid_file', reason: '无法读取文件内容。' };
    if ((typeof byteSize === 'number' && byteSize > MAX_FILE_BYTES) || text.length > MAX_FILE_BYTES) {
      return { ok: false, error: 'file_too_large', reason: '文件超过 1 MB 上限，已拒绝导入。' };
    }
    var clean = text.replace(/^\uFEFF/, '');
    var rawObj;
    try {
      rawObj = JSON.parse(clean);
    } catch (e) {
      return { ok: false, error: 'invalid_json', reason: 'JSON 格式损坏，无法解析。' };
    }
    if (!isPlainObject(rawObj)) {
      return { ok: false, error: 'invalid_schema', reason: '档案顶层必须是 JSON 对象。' };
    }
    // 检查原型链污染键（使用 regex 双保险，因 JSON.parse 不触发 __proto__ setter 仍会产生 own property）
    if (hasDangerousKeyDeep(rawObj, 0)) {
      return { ok: false, error: 'dangerous_key', reason: '档案包含非法键名（如 __proto__ / constructor / prototype），已拒绝。' };
    }
    if (rawObj.schema !== SCHEMA_NAME) {
      return { ok: false, error: 'invalid_schema', reason: '档案标识不匹配，需为 "' + SCHEMA_NAME + '"。' };
    }
    if (rawObj.version !== SCHEMA_VERSION) {
      return { ok: false, error: 'unsupported_version', reason: '不支持的档案版本（仅支持 version: ' + SCHEMA_VERSION + '）。' };
    }
    if (rawObj.source !== 'sorftime' && rawObj.source !== 'private') {
      return { ok: false, error: 'invalid_source', reason: '档案 source 须为 "sorftime" 或 "private"。' };
    }
    if (!Array.isArray(rawObj.records)) {
      return { ok: false, error: 'invalid_records', reason: '档案缺少 records 数组。' };
    }
    if (rawObj.records.length > MAX_RECORDS) {
      return { ok: false, error: 'too_many_records', reason: '记录条数超过 ' + MAX_RECORDS + ' 条上限，已拒绝。' };
    }
    var validated = [];
    var seenIds = Object.create(null);
    for (var i = 0; i < rawObj.records.length; i++) {
      var res = validateRecordFull(rawObj.records[i], i);
      if (!res.ok) return { ok: false, error: 'invalid_record', reason: res.reason };
      if (res.record.source !== rawObj.source) {
        return { ok: false, error: 'source_mismatch', reason: '第 ' + (i + 1) + ' 条记录来源与档案顶层 source 不一致，已整包拒绝。' };
      }
      if (seenIds[res.record.id]) {
        return { ok: false, error: 'duplicate_in_file', reason: '文件内存在重复记录（' + res.record.seriesId + ' · ' + res.record.target + ' · h=' + res.record.h + '），已整包拒绝。' };
      }
      seenIds[res.record.id] = true;
      validated.push(res.record);
    }
    var checksumVerified = false;
    if (hasOwn(rawObj, 'checksum') && rawObj.checksum !== null && rawObj.checksum !== undefined) {
      if (typeof rawObj.checksum !== 'string') {
        return { ok: false, error: 'invalid_checksum', reason: '档案校验码格式无效，已拒绝。' };
      }
      var expected = computeArchiveChecksum(rawObj.source, validated);
      if (rawObj.checksum !== expected) {
        return { ok: false, error: 'checksum_mismatch', reason: '档案内容校验码不匹配，文件可能被改动或损坏，已拒绝导入。' };
      }
      checksumVerified = true;
    }
    return {
      ok: true,
      source: rawObj.source,
      records: validated,
      checksumVerified: checksumVerified
    };
  }

  function triggerDownload(content, filename, mime) {
    try {
      var blob = new Blob([content], { type: mime });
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

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function makeSvgBarChart(items, maxVal) {
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 360 ' + String(Math.max(1, items.length) * 34 + 10));
    svg.setAttribute('class', 'dlg-bar-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'MAE 绝对误差对照柱图');
    var safeMax = maxVal > 0 ? maxVal : 1;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var y = i * 34 + 6;
      var lbl = document.createElementNS(SVG_NS, 'text');
      lbl.setAttribute('x', '0');
      lbl.setAttribute('y', String(y + 15));
      lbl.setAttribute('class', 'dlg-svg-label');
      lbl.textContent = it.label;
      svg.appendChild(lbl);

      var track = document.createElementNS(SVG_NS, 'rect');
      track.setAttribute('x', '88');
      track.setAttribute('y', String(y + 4));
      track.setAttribute('width', '186');
      track.setAttribute('height', '14');
      track.setAttribute('rx', '3');
      track.setAttribute('class', 'dlg-svg-track');
      svg.appendChild(track);

      var bw = Math.max(it.val > 0 ? 2 : 0, Math.min(186, (it.val / safeMax) * 186));
      var bar = document.createElementNS(SVG_NS, 'rect');
      bar.setAttribute('x', '88');
      bar.setAttribute('y', String(y + 4));
      bar.setAttribute('width', String(bw.toFixed(1)));
      bar.setAttribute('height', '14');
      bar.setAttribute('rx', '3');
      bar.setAttribute('class', 'dlg-svg-bar ' + it.cls);
      svg.appendChild(bar);

      var valTxt = document.createElementNS(SVG_NS, 'text');
      valTxt.setAttribute('x', '358');
      valTxt.setAttribute('y', String(y + 15));
      valTxt.setAttribute('text-anchor', 'end');
      valTxt.setAttribute('class', 'dlg-svg-val');
      valTxt.textContent = fmtNum(it.val, 1) + ' 件';
      svg.appendChild(valTxt);
    }
    return svg;
  }

  function getInstance(root) {
    if (INSTANCES) return INSTANCES.get(root) || null;
    for (var i = 0; i < INSTANCE_FALLBACK.length; i++) {
      if (INSTANCE_FALLBACK[i].root === root) return INSTANCE_FALLBACK[i].inst;
    }
    return null;
  }

  function setInstance(root, inst) {
    if (INSTANCES) {
      if (inst) INSTANCES.set(root, inst);
      else INSTANCES.delete(root);
      return;
    }
    for (var i = 0; i < INSTANCE_FALLBACK.length; i++) {
      if (INSTANCE_FALLBACK[i].root === root) {
        if (inst) INSTANCE_FALLBACK[i].inst = inst;
        else INSTANCE_FALLBACK.splice(i, 1);
        return;
      }
    }
    if (inst) INSTANCE_FALLBACK.push({ root: root, inst: inst });
  }

  function unmount(root) {
    if (!root || root.nodeType !== 1) return false;
    var existing = getInstance(root);
    if (existing && typeof existing.destroy === 'function') {
      existing.destroy();
    }
    setInstance(root, null);
    root.removeAttribute('data-dns-ledger');
    while (root.firstChild) root.removeChild(root.firstChild);
    return true;
  }

  function mount(root, options) {
    if (!root || root.nodeType !== 1) {
      return { ok: false, error: 'invalid_root', reason: '挂载容器必须是有效 DOM 元素。' };
    }
    unmount(root);

    var opts = options;
    if (opts === undefined || opts === null) opts = {};
    if (!isPlainObject(opts)) {
      root.setAttribute('data-dns-ledger', 'error');
      root.appendChild(el('div', 'dlg-alert dlg-alert-err', '无效的挂载参数，需为普通对象。'));
      return { ok: false, error: 'invalid_options', reason: '挂载参数需为普通对象。' };
    }

    var state = {
      source: null, // null | 'sorftime' | 'private'
      records: [],
      dirty: false,
      activeBucket: '',
      openPanel: null, // null | 'manual' | 'import' | 'clear'
      editingId: null,
      deletingId: null,
      notice: null, // { kind: 'ok'|'warn'|'err'|'info', text: '' }
      destroyed: false
    };

    root.setAttribute('data-dns-ledger', '1');

    if (hasOwn(opts, 'seed') && opts.seed !== null && opts.seed !== undefined) {
      var sr = validateSeed(opts.seed);
      if (!sr.ok) {
        var errBox = el('div', 'dlg-wrap');
        errBox.appendChild(el('div', 'dlg-alert dlg-alert-err', '无法载入预测种子：' + sr.reason));
        root.appendChild(errBox);
        return { ok: false, error: sr.error, reason: sr.reason };
      }
      state.source = sr.seed.source;
      state.records.push(makeRecordFromSeed(sr.seed, 'seed'));
      state.activeBucket = bucketKey(sr.seed);
      state.dirty = true;
      state.notice = { kind: 'info', text: '已载入当次预测基线并锁定（仅保存在本页内存，关闭前请导出档案）。' };
    }

    function findRecActionBtn(recId, act) {
      if (!recId || typeof root.querySelectorAll !== 'function') return null;
      var cards = root.querySelectorAll('[data-dlg-rec]');
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].getAttribute('data-dlg-rec') === recId) {
          return cards[i].querySelector('[data-dlg-act="' + act + '"]');
        }
      }
      return null;
    }

    var onKeyDown = function (e) {
      if (e.key !== 'Escape') return;
      if (state.openPanel || state.editingId || state.deletingId) {
        e.preventDefault();
        e.stopPropagation();
        var restoreTarget = state.openPanel === 'manual' ? '[data-dlg-act="toggle-manual"]'
          : state.openPanel === 'import' ? '[data-dlg-act="toggle-import"]'
          : state.openPanel === 'clear' ? '[data-dlg-act="toggle-clear"]'
          : null;
        var restoreEditId = state.editingId;
        var restoreDeleteId = state.deletingId;
        state.openPanel = null;
        state.editingId = null;
        state.deletingId = null;
        render();
        var focusNode = null;
        if (restoreTarget) {
          focusNode = root.querySelector(restoreTarget);
        } else if (restoreEditId) {
          focusNode = findRecActionBtn(restoreEditId, 'edit');
        } else if (restoreDeleteId) {
          focusNode = findRecActionBtn(restoreDeleteId, 'ask-delete');
        }
        if (focusNode && typeof focusNode.focus === 'function') focusNode.focus();
      }
    };
    root.addEventListener('keydown', onKeyDown);

    function setNotice(kind, text) {
      state.notice = { kind: kind, text: text };
    }

    function listBuckets() {
      var map = Object.create(null);
      var out = [];
      for (var i = 0; i < state.records.length; i++) {
        var r = state.records[i];
        var bk = bucketKey(r);
        if (!map[bk]) {
          map[bk] = {
            key: bk,
            source: r.source,
            seriesId: r.seriesId,
            label: r.label,
            h: r.h,
            rows: []
          };
          out.push(map[bk]);
        }
        map[bk].rows.push(r);
      }
      return out;
    }

    function ensureActiveBucket(buckets) {
      if (!buckets.length) { state.activeBucket = ''; return null; }
      for (var i = 0; i < buckets.length; i++) {
        if (buckets[i].key === state.activeBucket) return buckets[i];
      }
      state.activeBucket = buckets[0].key;
      return buckets[0];
    }

    function addSeedInternal(seed, origin, extra) {
      if (state.destroyed) return { ok: false, error: 'destroyed', reason: '组件已卸载。' };
      if (seed === null || seed === undefined) {
        return { ok: false, error: 'invalid_seed', reason: '新增预测种子不能为空。' };
      }
      var sr = validateSeed(seed);
      if (!sr.ok) {
        setNotice('err', '未追加：' + sr.reason);
        render();
        return { ok: false, error: sr.error, reason: sr.reason };
      }
      var s = sr.seed;
      var recOrigin = (origin === 'manual' || origin === 'import') ? origin : 'seed';
      var recExtra = null;
      if (extra) {
        var adjVal = hasOwn(extra, 'adjustment') ? extra.adjustment : null;
        var adjCheck = validateAdjustment(adjVal, s.point);
        if (!adjCheck.ok) {
          setNotice('err', '未追加：' + adjCheck.reason);
          render();
          return { ok: false, error: 'invalid_adjustment', reason: adjCheck.reason };
        }
        var reasonCheck = validateText(hasOwn(extra, 'adjustReason') ? extra.adjustReason : '', '调整理由', 200, false);
        if (!reasonCheck.ok) {
          setNotice('err', '未追加：' + reasonCheck.reason);
          render();
          return { ok: false, error: 'invalid_reason', reason: reasonCheck.reason };
        }
        recExtra = { adjustment: adjCheck.value, adjustReason: reasonCheck.value };
      }
      if (state.records.length >= MAX_RECORDS) {
        var capMsg = '已达到 ' + MAX_RECORDS + ' 条记录上限，请先导出并清空部分记录。';
        setNotice('err', capMsg);
        render();
        return { ok: false, error: 'too_many_records', reason: capMsg };
      }
      if (state.source && state.source !== s.source) {
        var mixMsg = '当前档案来源为「' + sourceName(state.source) + '」，拒绝混入「' + sourceName(s.source) + '」预测。请先导出并清空后再切换来源。';
        setNotice('err', mixMsg);
        render();
        return { ok: false, error: 'source_mismatch', reason: mixMsg };
      }
      var id = recordKey(s);
      for (var i = 0; i < state.records.length; i++) {
        if (state.records[i].id === id) {
          var dupMsg = '已存在相同序列、目标月与步长的记录（' + s.seriesId + ' · ' + s.target + ' · h=' + s.h + '），已保留原锁定基线。';
          setNotice('warn', dupMsg);
          render();
          return { ok: false, error: 'duplicate_record', reason: dupMsg };
        }
      }
      state.source = s.source;
      state.records.push(makeRecordFromSeed(s, recOrigin, recExtra));
      state.activeBucket = bucketKey(s);
      state.dirty = true;
      setNotice('ok', (recOrigin === 'manual' ? '已手动留存预测：' : '已追加新预测：') + s.label + '（目标 ' + s.target + '，h=' + s.h + '），原有记录未丢失。');
      render();
      return { ok: true, id: id };
    }

    function sourceName(src) {
      return src === 'sorftime' ? '外部榜单 · Sorftime' : src === 'private' ? '本机自有销量' : '未选来源';
    }

    function handleExportJson() {
      if (!state.records.length || !state.source) {
        setNotice('warn', '当前没有可导出的复盘记录。');
        render();
        return;
      }
      var content = buildArchiveJson(state.source, state.records);
      var fname = 'dns-forecast-ledger-' + state.source + '-' + state.records.length + 'rows.json';
      var ok = triggerDownload(content, fname, 'application/json;charset=utf-8');
      if (ok) {
        state.dirty = false;
        setNotice('ok', '已导出档案 ' + fname + '（共 ' + state.records.length + ' 条，含校验码）。');
      } else {
        setNotice('err', '浏览器未能触发文件下载。');
      }
      render();
    }

    function handleExportCsv() {
      if (!state.records.length || !state.source) {
        setNotice('warn', '当前没有可导出的复盘记录。');
        render();
        return;
      }
      var content = buildCsv(state.records);
      var fname = 'dns-forecast-ledger-' + state.source + '-summary.csv';
      var ok = triggerDownload(content, fname, 'text/csv;charset=utf-8');
      setNotice(ok ? 'ok' : 'err', ok ? '已导出 CSV 摘要 ' + fname + '（UTF-8 BOM，已防公式注入）。' : '浏览器未能触发 CSV 下载。');
      render();
    }

    function handleImportPayload(text, byteSize) {
      var parsed = parseArchiveJson(text, byteSize);
      if (!parsed.ok) {
        setNotice('err', '导入已拒绝：' + parsed.reason);
        render();
        return { ok: false, error: parsed.error, reason: parsed.reason };
      }
      if (state.source && state.source !== parsed.source) {
        var msg = '来源冲突：当前为「' + sourceName(state.source) + '」，导入文件为「' + sourceName(parsed.source) + '」。禁止混算，请先导出并清空。';
        setNotice('err', msg);
        render();
        return { ok: false, error: 'source_mismatch', reason: msg };
      }
      if (state.records.length + parsed.records.length > MAX_RECORDS) {
        var cap = '合并后超过 ' + MAX_RECORDS + ' 条上限，已整包拒绝。';
        setNotice('err', cap);
        render();
        return { ok: false, error: 'too_many_records', reason: cap };
      }
      var existingIds = Object.create(null);
      for (var i = 0; i < state.records.length; i++) existingIds[state.records[i].id] = true;
      for (var j = 0; j < parsed.records.length; j++) {
        var rec = parsed.records[j];
        if (existingIds[rec.id]) {
          var dup = '导入文件与现有记录重复（' + rec.seriesId + ' · ' + rec.target + ' · h=' + rec.h + '），已整包拒绝且原记录不变。';
          setNotice('err', dup);
          render();
          return { ok: false, error: 'duplicate_record', reason: dup };
        }
      }
      state.source = parsed.source;
      for (var k = 0; k < parsed.records.length; k++) {
        state.records.push(parsed.records[k]);
      }
      if (parsed.records.length) state.activeBucket = bucketKey(parsed.records[0]);
      state.openPanel = null;
      state.dirty = parsed.checksumVerified ? false : true;
      var tip = parsed.checksumVerified
        ? '已导入 ' + parsed.records.length + ' 条记录（校验码核对一致）。'
        : '已导入 ' + parsed.records.length + ' 条记录（原文件未附校验码，已按字段规则逐条校验）。';
      setNotice(parsed.checksumVerified ? 'ok' : 'warn', tip);
      render();
      return { ok: true, count: parsed.records.length };
    }

    function renderManualPanel() {
      var panel = el('section', 'dlg-panel');
      panel.setAttribute('aria-label', '手动录入预测记录');
      panel.appendChild(el('h3', 'dlg-panel-title', '手动录入预测记录'));
      var grid = el('div', 'dlg-form-grid');

      function field(labelTxt, inputEl, hintTxt) {
        var wrap = el('label', 'dlg-field');
        wrap.appendChild(el('span', 'dlg-field-label', labelTxt));
        wrap.appendChild(inputEl);
        if (hintTxt) wrap.appendChild(el('span', 'dlg-field-hint', hintTxt));
        return wrap;
      }

      var fSource = el('select', 'dlg-input');
      fSource.setAttribute('data-dlg-in', 'source');
      var optS = el('option', '', '外部榜单 · sorftime'); optS.value = 'sorftime';
      var optP = el('option', '', '本机自有 · private'); optP.value = 'private';
      fSource.appendChild(optS);
      fSource.appendChild(optP);
      if (state.source) {
        fSource.value = state.source;
        fSource.disabled = true;
      }

      var fSeries = el('input', 'dlg-input');
      fSeries.type = 'text';
      fSeries.setAttribute('data-dlg-in', 'seriesId');
      fSeries.placeholder = fSource.value === 'private' ? '如 local_hub_a' : '如 US_778660';

      var fLabel = el('input', 'dlg-input');
      fLabel.type = 'text';
      fLabel.setAttribute('data-dlg-in', 'label');
      fLabel.placeholder = fSource.value === 'private' ? '如 某型扩展坞（聚合月量）' : '如 美国 · USB 集线器';

      var fCutoff = el('input', 'dlg-input');
      fCutoff.type = 'text';
      fCutoff.setAttribute('data-dlg-in', 'cutoff');
      fCutoff.placeholder = 'YYYY-MM（如 2026-11）';

      var fH = el('select', 'dlg-input');
      fH.setAttribute('data-dlg-in', 'h');
      [1, 2, 3].forEach(function (step) {
        var o = el('option', '', '提前 ' + step + ' 个月（h=' + step + '）');
        o.value = String(step);
        fH.appendChild(o);
      });
      fH.value = '2';

      var fTarget = el('input', 'dlg-input');
      fTarget.type = 'text';
      fTarget.setAttribute('data-dlg-in', 'target');
      fTarget.placeholder = '自动按截止月+步长推算';

      var syncTarget = function () {
        if (validMonth(fCutoff.value.trim())) {
          fTarget.value = incMonth(fCutoff.value.trim(), Number(fH.value));
        }
      };
      fCutoff.addEventListener('input', syncTarget);
      fH.addEventListener('change', syncTarget);

      var fModel = el('input', 'dlg-input');
      fModel.type = 'text';
      fModel.setAttribute('data-dlg-in', 'model');
      fModel.placeholder = '如 三月移动平均';

      var fBase = el('input', 'dlg-input');
      fBase.type = 'text'; fBase.inputMode = 'decimal';
      fBase.setAttribute('data-dlg-in', 'basePoint');
      fBase.placeholder = '持平基线（件）';

      var fPoint = el('input', 'dlg-input');
      fPoint.type = 'text'; fPoint.inputMode = 'decimal';
      fPoint.setAttribute('data-dlg-in', 'point');
      fPoint.placeholder = '模型点预测（件）';

      var fLow = el('input', 'dlg-input');
      fLow.type = 'text'; fLow.inputMode = 'decimal';
      fLow.setAttribute('data-dlg-in', 'low');
      fLow.placeholder = '参考下界（件）';

      var fHigh = el('input', 'dlg-input');
      fHigh.type = 'text'; fHigh.inputMode = 'decimal';
      fHigh.setAttribute('data-dlg-in', 'high');
      fHigh.placeholder = '参考上界（件）';

      var fWape = el('input', 'dlg-input');
      fWape.type = 'text'; fWape.inputMode = 'decimal';
      fWape.setAttribute('data-dlg-in', 'wape');
      fWape.placeholder = '选填，如 6.78';

      var fAdj = el('input', 'dlg-input');
      fAdj.type = 'text'; fAdj.inputMode = 'decimal';
      fAdj.setAttribute('data-dlg-in', 'adjustment');
      fAdj.placeholder = '选填，如 -1500 或 800';

      var fReason = el('input', 'dlg-input');
      fReason.type = 'text';
      fReason.setAttribute('data-dlg-in', 'adjustReason');
      fReason.placeholder = '选填，调整依据';

      grid.appendChild(field('数据来源', fSource, state.source ? '已锁定为当前档案来源' : '二选一，建档后不混源'));
      grid.appendChild(field('序列代号 seriesId', fSeries, '仅英文/数字/-/_'));
      grid.appendChild(field('显示名称 label', fLabel, '勿填入订单号或联系人'));
      grid.appendChild(field('观察截止月 cutoff', fCutoff));
      grid.appendChild(field('提前月数 h', fH));
      grid.appendChild(field('目标月 target', fTarget));
      grid.appendChild(field('方法中文名 model', fModel));
      grid.appendChild(field('持平基线（件）', fBase));
      grid.appendChild(field('模型点预测（件）', fPoint));
      grid.appendChild(field('参考下界（件）', fLow));
      grid.appendChild(field('参考上界（件）', fHigh));
      grid.appendChild(field('当次留出 WAPE（%）', fWape, '可留空'));
      grid.appendChild(field('人工调整量（件）', fAdj, '选填，加在模型原值上'));
      grid.appendChild(field('调整理由', fReason, '选填，最多 200 字'));

      var errMsg = el('div', 'dlg-inline-err');
      errMsg.setAttribute('role', 'alert');
      errMsg.hidden = true;

      var actions = el('div', 'dlg-panel-actions');
      var submit = el('button', 'dlg-btn dlg-btn-primary', '锁定并保存');
      submit.type = 'button';
      submit.setAttribute('data-dlg-act', 'submit-manual');
      var cancel = el('button', 'dlg-btn', '取消');
      cancel.type = 'button';
      cancel.addEventListener('click', function () {
        state.openPanel = null;
        render();
      });

      submit.addEventListener('click', function () {
        errMsg.hidden = true;
        var pNum = parseOptionalNumberInput(fPoint.value);
        var bNum = parseOptionalNumberInput(fBase.value);
        var lNum = parseOptionalNumberInput(fLow.value);
        var hNum = parseOptionalNumberInput(fHigh.value);
        var wNum = parseOptionalNumberInput(fWape.value);
        var adjNum = parseOptionalNumberInput(fAdj.value);
        if (!pNum.ok || pNum.value === null) { errMsg.textContent = pNum.ok ? '模型点预测不能为空。' : '模型点预测：' + pNum.reason; errMsg.hidden = false; return; }
        if (!bNum.ok || bNum.value === null) { errMsg.textContent = bNum.ok ? '持平基线不能为空。' : '持平基线：' + bNum.reason; errMsg.hidden = false; return; }
        if (!lNum.ok || lNum.value === null) { errMsg.textContent = lNum.ok ? '参考下界不能为空。' : '参考下界：' + lNum.reason; errMsg.hidden = false; return; }
        if (!hNum.ok || hNum.value === null) { errMsg.textContent = hNum.ok ? '参考上界不能为空。' : '参考上界：' + hNum.reason; errMsg.hidden = false; return; }
        if (!wNum.ok) { errMsg.textContent = '当次 WAPE：' + wNum.reason; errMsg.hidden = false; return; }
        if (!adjNum.ok) { errMsg.textContent = '人工调整量：' + adjNum.reason; errMsg.hidden = false; return; }
        var adjCheck = validateAdjustment(adjNum.value, pNum.value);
        if (!adjCheck.ok) { errMsg.textContent = adjCheck.reason; errMsg.hidden = false; return; }
        var reasonCheck = validateText(fReason.value, '调整理由', 200, false);
        if (!reasonCheck.ok) { errMsg.textContent = reasonCheck.reason; errMsg.hidden = false; return; }
        var res = addSeedInternal({
          source: fSource.value,
          seriesId: fSeries.value.trim(),
          label: fLabel.value.trim(),
          unit: '件',
          cutoff: fCutoff.value.trim(),
          target: fTarget.value.trim(),
          h: Number(fH.value),
          model: fModel.value.trim(),
          point: pNum.value,
          basePoint: bNum.value,
          low: lNum.value,
          high: hNum.value,
          wape: wNum.value
        }, 'manual', {
          adjustment: adjCheck.value,
          adjustReason: reasonCheck.value
        });
        if (!res.ok) {
          errMsg.textContent = res.reason;
          errMsg.hidden = false;
          return;
        }
        state.openPanel = null;
        render();
      });

      actions.appendChild(submit);
      actions.appendChild(cancel);
      panel.appendChild(grid);
      panel.appendChild(errMsg);
      panel.appendChild(actions);
      return panel;
    }

    function renderImportPanel() {
      var panel = el('section', 'dlg-panel');
      panel.setAttribute('aria-label', '导入本地复盘档案');
      panel.appendChild(el('h3', 'dlg-panel-title', '导入本地 JSON 档案'));
      panel.appendChild(el('p', 'dlg-muted', '仅接受本组件导出的 dns-forecast-ledger v1 文件（上限 1 MB / 500 条）。拒绝混源、重复、越界与篡改校验码。'));

      var fileIn = el('input', 'dlg-file-in');
      fileIn.type = 'file';
      fileIn.accept = '.json,application/json';
      fileIn.setAttribute('data-dlg-in', 'import-file');
      fileIn.addEventListener('change', function () {
        var file = fileIn.files && fileIn.files[0];
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          setNotice('err', '导入已拒绝：文件大小超过 1 MB 上限。');
          render();
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          handleImportPayload(String(reader.result || ''), file.size);
        };
        reader.onerror = function () {
          setNotice('err', '读取本地文件失败。');
          render();
        };
        reader.readAsText(file, 'utf-8');
      });

      var cancel = el('button', 'dlg-btn', '取消');
      cancel.type = 'button';
      cancel.addEventListener('click', function () { state.openPanel = null; render(); });

      var row = el('div', 'dlg-panel-actions');
      row.appendChild(fileIn);
      row.appendChild(cancel);
      panel.appendChild(row);
      return panel;
    }

    function renderClearPanel() {
      var panel = el('section', 'dlg-panel dlg-panel-warn');
      panel.setAttribute('aria-label', '确认清空本页内存记录');
      panel.appendChild(el('h3', 'dlg-panel-title', '确认清空当前全部 ' + state.records.length + ' 条记录？'));
      panel.appendChild(el('p', 'dlg-muted', '记录仅存于本页内存，清空后无法撤销。如仍需回顾，请先点「导出档案」。'));
      var row = el('div', 'dlg-panel-actions');
      var yes = el('button', 'dlg-btn dlg-btn-danger', '确认清空');
      yes.type = 'button';
      yes.setAttribute('data-dlg-act', 'confirm-clear');
      yes.addEventListener('click', function () {
        state.records = [];
        state.source = null;
        state.activeBucket = '';
        state.openPanel = null;
        state.editingId = null;
        state.deletingId = null;
        state.dirty = false;
        setNotice('info', '已清空本页内存记录，可重新载入新来源档案或预测种子。');
        render();
      });
      var no = el('button', 'dlg-btn', '取消');
      no.type = 'button';
      no.addEventListener('click', function () { state.openPanel = null; render(); });
      row.appendChild(yes);
      row.appendChild(no);
      panel.appendChild(row);
      return panel;
    }

    function renderSummary(buckets, activeBucket) {
      var box = el('section', 'dlg-summary');
      box.setAttribute('aria-label', '同序列同步长误差汇总');
      if (!activeBucket) {
        box.appendChild(el('p', 'dlg-empty-tip', '暂无记录。可由预测页带入、点「手动录入」，或「导入档案」恢复历史记录。'));
        return box;
      }

      var top = el('div', 'dlg-sum-head');
      var titleBox = el('div', 'dlg-sum-title-wrap');
      titleBox.appendChild(el('h3', 'dlg-sum-title', '误差对比 · ' + activeBucket.label));
      titleBox.appendChild(el('span', 'dlg-tag', activeBucket.seriesId + ' · h=' + activeBucket.h + ' 月'));
      top.appendChild(titleBox);

      if (buckets.length > 1) {
        var selWrap = el('label', 'dlg-bucket-pick');
        selWrap.appendChild(el('span', '', '分组：'));
        var sel = el('select', 'dlg-select');
        sel.setAttribute('data-dlg-act', 'select-bucket');
        sel.setAttribute('aria-label', '选择汇总序列与提前月数');
        for (var i = 0; i < buckets.length; i++) {
          var b = buckets[i];
          var opt = el('option', '', b.label + '（' + b.seriesId + ' · h=' + b.h + '，' + b.rows.length + '条）');
          opt.value = b.key;
          if (b.key === activeBucket.key) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener('change', function () {
          state.activeBucket = sel.value;
          render();
        });
        selWrap.appendChild(sel);
        top.appendChild(selWrap);
      }
      box.appendChild(top);

      if (buckets.length > 1) {
        box.appendChild(el('div', 'dlg-note-line', '当前档案包含 ' + buckets.length + ' 组不同序列或步长，已自动分开汇总，不做跨序列、跨步长混算。'));
      }

      var sum = computeBucketSummary(activeBucket.rows);
      if (sum.actualRows === 0) {
        box.appendChild(el('p', 'dlg-empty-tip', '该组已有 ' + sum.totalRows + ' 条锁定预测，尚无实际销量。到期后点击对应记录的「录入/修改」填入同口径实绩即可对照误差。'));
        return box;
      }

      var kpiGrid = el('div', 'dlg-kpi-grid');
      function kpiCard(title, sub, metricsObj, toneCls) {
        var c = el('div', 'dlg-kpi-card ' + (toneCls || ''));
        c.appendChild(el('div', 'dlg-kpi-name', title));
        c.appendChild(el('div', 'dlg-kpi-sub', sub));
        if (metricsObj.n === 0) {
          c.appendChild(el('div', 'dlg-kpi-main', '暂无共同样本'));
          c.appendChild(el('div', 'dlg-kpi-meta', '缺调整项不填零'));
          return c;
        }
        c.appendChild(el('div', 'dlg-kpi-main', 'MAE ' + fmtNum(metricsObj.mae, 2) + ' 件'));
        c.appendChild(el('div', 'dlg-kpi-meta', 'WAPE ' + (metricsObj.wape === null ? '不适用（实际合计 0）' : metricsObj.wape.toFixed(2) + '%') + ' · 偏差 ' + fmtSigned(metricsObj.bias) + ' 件'));
        return c;
      }

      // 全已录实绩口径（基线 vs 模型）
      kpiGrid.appendChild(kpiCard('持平基线', '已录实绩 ' + sum.actualRows + ' 期', sum.allActual.base, ''));
      kpiGrid.appendChild(kpiCard('模型原值', '已录实绩 ' + sum.actualRows + ' 期 · 区间内 ' + sum.inBandCount + '/' + sum.actualRows, sum.allActual.model, 'dlg-kpi-model'));

      if (sum.commonRows > 0) {
        var adjSub = '三者共同覆盖 ' + sum.commonRows + '/' + sum.actualRows + ' 期' + (sum.missingAdjInActual > 0 ? '（缺调整 ' + sum.missingAdjInActual + ' 期未填零）' : '');
        kpiGrid.appendChild(kpiCard('人工调整（同池对照）', adjSub, sum.commonThree.adj, 'dlg-kpi-adj'));
      } else {
        kpiGrid.appendChild(kpiCard('人工调整（同池对照）', '缺调整 ' + sum.actualRows + ' 期未填零', { n: 0 }, ''));
      }
      box.appendChild(kpiGrid);

      if (sum.commonRows > 0 && sum.missingAdjInActual > 0) {
        box.appendChild(el('div', 'dlg-note-line', '三者同池比较（共同覆盖 ' + sum.commonRows + ' 期）：基线 MAE ' + fmtNum(sum.commonThree.base.mae, 2) + ' / 模型 MAE ' + fmtNum(sum.commonThree.model.mae, 2) + ' / 调整 MAE ' + fmtNum(sum.commonThree.adj.mae, 2) + ' 件。'));
      }

      var chartItems = [];
      if (sum.commonRows > 0) {
        chartItems.push({ label: '基线(' + sum.commonRows + '期)', val: sum.commonThree.base.mae, cls: 'dlg-bar-base' });
        chartItems.push({ label: '模型(' + sum.commonRows + '期)', val: sum.commonThree.model.mae, cls: 'dlg-bar-model' });
        chartItems.push({ label: '调整(' + sum.commonRows + '期)', val: sum.commonThree.adj.mae, cls: 'dlg-bar-adj' });
      } else {
        chartItems.push({ label: '基线(' + sum.actualRows + '期)', val: sum.allActual.base.mae, cls: 'dlg-bar-base' });
        chartItems.push({ label: '模型(' + sum.actualRows + '期)', val: sum.allActual.model.mae, cls: 'dlg-bar-model' });
      }
      var maxMae = 0;
      for (var ci = 0; ci < chartItems.length; ci++) {
        if (chartItems[ci].val > maxMae) maxMae = chartItems[ci].val;
      }
      var chartWrap = el('div', 'dlg-chart-wrap');
      chartWrap.appendChild(makeSvgBarChart(chartItems, maxMae));
      box.appendChild(chartWrap);

      box.appendChild(el('div', 'dlg-caveat', '仅反映当前已录入样本的事后误差；有限个案不足以证明模型长期有效、指导备货或代表盈利改善。'));
      return box;
    }

    function cmpBadge(kind, prefix) {
      if (!kind) return el('span', 'dlg-pill dlg-pill-muted', prefix + ' 待定');
      var txt = kind === 'better' ? '改善' : kind === 'worse' ? '更差' : '持平';
      var cls = kind === 'better' ? 'dlg-pill-pos' : kind === 'worse' ? 'dlg-pill-neg' : 'dlg-pill-muted';
      return el('span', 'dlg-pill ' + cls, prefix + ' ' + txt);
    }

    function renderRecordEditor(r) {
      var ed = el('div', 'dlg-editor');
      ed.setAttribute('aria-label', '编辑人工调整与实际销量');
      var grid = el('div', 'dlg-editor-grid');

      var fAdj = el('input', 'dlg-input');
      fAdj.type = 'text'; fAdj.inputMode = 'decimal';
      fAdj.setAttribute('data-dlg-ed', 'adjustment');
      fAdj.value = r.adjustment === null ? '' : numToPlainString(r.adjustment);
      fAdj.placeholder = '留空表示未调整（不填 0）';

      var fReason = el('input', 'dlg-input');
      fReason.type = 'text';
      fReason.setAttribute('data-dlg-ed', 'adjustReason');
      fReason.value = r.adjustReason || '';
      fReason.placeholder = '如 促销活动 / 渠道缺货';

      var fAct = el('input', 'dlg-input');
      fAct.type = 'text'; fAct.inputMode = 'decimal';
      fAct.setAttribute('data-dlg-ed', 'actual');
      fAct.value = r.actual === null ? '' : numToPlainString(r.actual);
      fAct.placeholder = '到期后填同口径实绩（0 合法）';

      var fNote = el('input', 'dlg-input');
      fNote.type = 'text';
      fNote.setAttribute('data-dlg-ed', 'actualNote');
      fNote.value = r.actualNote || '';
      fNote.placeholder = r.source === 'sorftime' ? '如 完整月榜单前 100 实测' : '如 内部聚合月出货';

      function fWrap(t, inp) {
        var w = el('label', 'dlg-field');
        w.appendChild(el('span', 'dlg-field-label', t));
        w.appendChild(inp);
        return w;
      }
      grid.appendChild(fWrap('人工调整量（件，可为负）', fAdj));
      grid.appendChild(fWrap('调整理由（选填）', fReason));
      grid.appendChild(fWrap('实际销量（件，同口径）', fAct));
      grid.appendChild(fWrap('实绩说明（选填）', fNote));

      var err = el('div', 'dlg-inline-err');
      err.setAttribute('role', 'alert');
      err.hidden = true;

      var acts = el('div', 'dlg-panel-actions');
      var save = el('button', 'dlg-btn dlg-btn-primary', '保存修改');
      save.type = 'button';
      save.setAttribute('data-dlg-act', 'save-edit');
      var cancel = el('button', 'dlg-btn', '取消');
      cancel.type = 'button';

      save.addEventListener('click', function () {
        err.hidden = true;
        var aRes = parseOptionalNumberInput(fAdj.value);
        if (!aRes.ok) { err.textContent = '人工调整量：' + aRes.reason; err.hidden = false; return; }
        var aCheck = validateAdjustment(aRes.value, r.point);
        if (!aCheck.ok) { err.textContent = aCheck.reason; err.hidden = false; return; }
        var reasonRes = validateText(fReason.value, '调整理由', 200, false);
        if (!reasonRes.ok) { err.textContent = reasonRes.reason; err.hidden = false; return; }

        var actRes = parseOptionalNumberInput(fAct.value);
        if (!actRes.ok) { err.textContent = '实际销量：' + actRes.reason; err.hidden = false; return; }
        if (actRes.value !== null && (actRes.value < 0 || actRes.value > MAX_NUM)) {
          err.textContent = '实际销量须为 0 至 ' + MAX_NUM + ' 之间的非负数。'; err.hidden = false; return;
        }
        var noteRes = validateText(fNote.value, '实绩说明', 160, false);
        if (!noteRes.ok) { err.textContent = noteRes.reason; err.hidden = false; return; }

        r.adjustment = aCheck.value;
        r.adjustReason = reasonRes.value;
        var actualChanged = r.actual !== actRes.value;
        r.actual = actRes.value;
        r.actualNote = noteRes.value;
        if (actRes.value === null) r.actualAt = '';
        else if (actualChanged || !r.actualAt) r.actualAt = nowStamp();

        state.editingId = null;
        state.dirty = true;
        setNotice('ok', '已更新 ' + r.label + '（目标 ' + r.target + '）的复盘字段，锁定基线未改动。');
        render();
      });
      cancel.addEventListener('click', function () { state.editingId = null; render(); });

      acts.appendChild(save);
      acts.appendChild(cancel);
      ed.appendChild(grid);
      ed.appendChild(err);
      ed.appendChild(acts);
      return ed;
    }

    function renderRecords() {
      var list = el('section', 'dlg-records');
      list.setAttribute('aria-label', '预测留底记录列表');
      if (!state.records.length) return list;

      var sorted = state.records.slice().sort(function (a, b) {
        return a.seriesId.localeCompare(b.seriesId) || a.target.localeCompare(b.target) || (a.h - b.h);
      });

      for (var i = 0; i < sorted.length; i++) {
        (function (r) {
          var m = rowMetrics(r);
          var card = el('article', 'dlg-rec-card');
          card.setAttribute('data-dlg-rec', r.id);

          var head = el('div', 'dlg-rec-head');
          var left = el('div', 'dlg-rec-title-wrap');
          left.appendChild(el('span', 'dlg-rec-title', r.label));
          left.appendChild(el('span', 'dlg-tag', r.seriesId));
          left.appendChild(el('span', 'dlg-tag dlg-tag-lock', '已锁定基线 · ' + r.cutoff + ' → ' + r.target + '（h=' + r.h + '）'));
          head.appendChild(left);

          var btns = el('div', 'dlg-rec-actions');
          var editBtn = el('button', 'dlg-btn dlg-btn-sm', state.editingId === r.id ? '收起编辑' : '录入/修改');
          editBtn.type = 'button';
          editBtn.setAttribute('data-dlg-act', 'edit');
          editBtn.addEventListener('click', function () {
            state.deletingId = null;
            state.editingId = state.editingId === r.id ? null : r.id;
            render();
          });
          var delBtn = el('button', 'dlg-btn dlg-btn-sm dlg-btn-ghost', '删除');
          delBtn.type = 'button';
          delBtn.setAttribute('data-dlg-act', 'ask-delete');
          delBtn.addEventListener('click', function () {
            state.editingId = null;
            state.deletingId = state.deletingId === r.id ? null : r.id;
            render();
          });
          btns.appendChild(editBtn);
          btns.appendChild(delBtn);
          head.appendChild(btns);
          card.appendChild(head);

          var body = el('div', 'dlg-rec-grid');
          function cell(k, v, sub) {
            var d = el('div', 'dlg-cell');
            d.appendChild(el('div', 'dlg-cell-k', k));
            d.appendChild(el('div', 'dlg-cell-v', v));
            if (sub) d.appendChild(el('div', 'dlg-cell-s', sub));
            return d;
          }
          body.appendChild(cell('持平基线（锁定）', fmtNum(r.basePoint) + ' 件', '起报月 ' + r.cutoff));
          body.appendChild(cell('模型原值（锁定）', fmtNum(r.point) + ' 件', r.model));
          body.appendChild(cell('参考区间（锁定）', fmtNum(r.low) + ' – ' + fmtNum(r.high), '当次 WAPE：' + (r.wape === null ? '无' : r.wape.toFixed(2) + '%')));
          body.appendChild(cell(
            '人工调整',
            r.adjustment === null ? '未填写' : fmtNum(m.adjustedPoint) + ' 件（' + fmtSigned(r.adjustment) + '）',
            r.adjustReason || (r.adjustment === null ? '缺项不填零' : '无理由说明')
          ));
          body.appendChild(cell(
            '实际销量（同口径）',
            r.actual === null ? '待到期录入' : fmtNum(r.actual) + ' 件',
            r.actual === null ? '' : (r.actualNote || (r.actualAt ? '录于 ' + r.actualAt : ''))
          ));
          card.appendChild(body);

          if (m.hasActual) {
            var evalRow = el('div', 'dlg-eval-row');
            evalRow.appendChild(el('span', 'dlg-eval-item', '基线误差 ' + fmtSigned(m.baseErr) + '（' + fmtPct(m.basePct) + '）'));
            evalRow.appendChild(el('span', 'dlg-eval-item', '模型误差 ' + fmtSigned(m.modelErr) + '（' + fmtPct(m.modelPct) + '）'));
            if (m.hasAdj) {
              evalRow.appendChild(el('span', 'dlg-eval-item', '调整误差 ' + fmtSigned(m.adjErr) + '（' + fmtPct(m.adjPct) + '）'));
            }
            var pills = el('div', 'dlg-pill-row');
            var bandTxt = m.inBand === 'in' ? '落在参考区间内' : m.inBand === 'low' ? '低于下界' : '高于上界';
            pills.appendChild(el('span', 'dlg-pill ' + (m.inBand === 'in' ? 'dlg-pill-pos' : 'dlg-pill-warn'), bandTxt));
            pills.appendChild(cmpBadge(m.modelVsBase, '模型比基线'));
            if (m.hasAdj) {
              pills.appendChild(cmpBadge(m.adjVsModel, '调整比模型'));
              pills.appendChild(cmpBadge(m.adjVsBase, '调整比基线'));
            }
            evalRow.appendChild(pills);
            card.appendChild(evalRow);
          }

          if (state.deletingId === r.id) {
            var delBar = el('div', 'dlg-del-bar');
            delBar.appendChild(el('span', '', '确认删除此条记录？（仅删内存副本）'));
            var dYes = el('button', 'dlg-btn dlg-btn-sm dlg-btn-danger', '确认删除');
            dYes.type = 'button';
            dYes.setAttribute('data-dlg-act', 'confirm-delete');
            dYes.addEventListener('click', function () {
              state.records = state.records.filter(function (x) { return x.id !== r.id; });
              if (!state.records.length) state.source = null;
              state.deletingId = null;
              state.dirty = true;
              setNotice('info', '已删除记录：' + r.label + '（' + r.target + '）。');
              render();
            });
            var dNo = el('button', 'dlg-btn dlg-btn-sm', '取消');
            dNo.type = 'button';
            dNo.addEventListener('click', function () { state.deletingId = null; render(); });
            delBar.appendChild(dYes);
            delBar.appendChild(dNo);
            card.appendChild(delBar);
          }

          if (state.editingId === r.id) {
            card.appendChild(renderRecordEditor(r));
          }

          list.appendChild(card);
        })(sorted[i]);
      }
      return list;
    }

    function render() {
      if (state.destroyed) return;
      while (root.firstChild) root.removeChild(root.firstChild);

      var wrap = el('div', 'dlg-wrap');
      var header = el('header', 'dlg-header');
      var hLeft = el('div', 'dlg-header-left');
      hLeft.appendChild(el('h2', 'dlg-title', '预测复盘'));
      var srcBadge = el('span', 'dlg-src-badge ' + (state.source === 'sorftime' ? 'dlg-src-ext' : state.source === 'private' ? 'dlg-src-prv' : ''), sourceName(state.source));
      hLeft.appendChild(srcBadge);
      if (state.records.length) {
        hLeft.appendChild(el('span', 'dlg-meta-count', state.records.length + ' 条记录' + (state.dirty ? ' · 未导出改动' : '')));
      }
      header.appendChild(hLeft);

      var bar = el('div', 'dlg-toolbar');
      function tBtn(text, act, cls, onClick, disabled) {
        var b = el('button', 'dlg-btn ' + (cls || ''), text);
        b.type = 'button';
        b.setAttribute('data-dlg-act', act);
        b.disabled = !!disabled;
        b.addEventListener('click', onClick);
        return b;
      }
      bar.appendChild(tBtn('手动录入', 'toggle-manual', state.openPanel === 'manual' ? 'dlg-btn-active' : '', function () {
        state.openPanel = state.openPanel === 'manual' ? null : 'manual'; render();
      }));
      bar.appendChild(tBtn('导入档案', 'toggle-import', state.openPanel === 'import' ? 'dlg-btn-active' : '', function () {
        state.openPanel = state.openPanel === 'import' ? null : 'import'; render();
      }));
      bar.appendChild(tBtn('导出档案', 'export-json', 'dlg-btn-primary', handleExportJson, !state.records.length));
      bar.appendChild(tBtn('导出 CSV', 'export-csv', '', handleExportCsv, !state.records.length));
      bar.appendChild(tBtn('清空', 'toggle-clear', 'dlg-btn-ghost', function () {
        state.openPanel = state.openPanel === 'clear' ? null : 'clear'; render();
      }, !state.records.length));
      header.appendChild(bar);
      wrap.appendChild(header);

      var boundaryText = state.source === 'sorftime'
        ? '仅存本页内存，关闭前请导出。外部榜单销量不得当作内部实际出货；本地 JSON 不构成企业正式签批。'
        : state.source === 'private'
          ? '仅存本页内存，关闭前请导出。请仅用聚合月销量与自设代号，勿填入订单明细或联系人。'
          : '仅存本页内存（零本地存储、零联网）。外部榜单与本机自有销量分开建档、禁止混算。';
      wrap.appendChild(el('p', 'dlg-boundary', boundaryText));

      if (state.notice) {
        var nCls = state.notice.kind === 'err' ? 'dlg-alert-err'
          : state.notice.kind === 'warn' ? 'dlg-alert-warn'
          : state.notice.kind === 'ok' ? 'dlg-alert-ok' : 'dlg-alert-info';
        var alertBox = el('div', 'dlg-alert ' + nCls, state.notice.text);
        alertBox.setAttribute('role', state.notice.kind === 'err' ? 'alert' : 'status');
        alertBox.setAttribute('aria-live', 'polite');
        wrap.appendChild(alertBox);
      }

      if (state.openPanel === 'manual') wrap.appendChild(renderManualPanel());
      if (state.openPanel === 'import') wrap.appendChild(renderImportPanel());
      if (state.openPanel === 'clear') wrap.appendChild(renderClearPanel());

      var buckets = listBuckets();
      var activeBucket = ensureActiveBucket(buckets);
      wrap.appendChild(renderSummary(buckets, activeBucket));
      wrap.appendChild(renderRecords());

      root.appendChild(wrap);
    }

    function getSummary() {
      var buckets = listBuckets();
      var bucketSummaries = buckets.map(function (b) {
        return {
          key: b.key,
          source: b.source,
          seriesId: b.seriesId,
          label: b.label,
          h: b.h,
          summary: computeBucketSummary(b.rows)
        };
      });
      return {
        source: state.source,
        recordCount: state.records.length,
        dirty: state.dirty,
        buckets: bucketSummaries,
        records: state.records.map(function (r) {
          var copy = canonicalRecordForHash(r);
          copy.id = r.id;
          return copy;
        })
      };
    }

    function destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      root.removeEventListener('keydown', onKeyDown);
      state.records = [];
    }

    render();

    var api = {
      ok: true,
      addSeed: function (seed) { return addSeedInternal(seed, 'seed'); },
      getSummary: getSummary,
      getRecordCount: function () { return state.records.length; },
      destroy: destroy
    };
    setInstance(root, api);
    return api;
  }

  global.DNSLedger = Object.freeze({
    mount: mount,
    unmount: unmount
  });
})(typeof window === 'undefined' ? {} : window);
