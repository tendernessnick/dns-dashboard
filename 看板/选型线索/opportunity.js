/* 看板/选型线索/opportunity.js
 * DNS「产品线索联动」独立组件（纯内存、离线安全、零自动挂载、零第三方依赖）
 * 挂载接口：window.DNSOpportunity.mount(root, { page, record, market, asOf }) -> { ok, ... }
 * 卸载接口：window.DNSOpportunity.unmount(root)
 * 安全边界：严禁外部图片/抓取/网络请求/动态执行/改写地址栏/业务日志；仅本地保存非敏感勾选清单，支持 JSON 导入导出
 */
(function (global) {
  'use strict';

  var VALID_PAGES = {
    index: '总览选型',
    marketing: '市场与销售',
    product: '产品选型',
    design: '设计与结构',
    hr: '人力参考（只读）'
  };

  var SITE_NAMES = {
    US: '美国',
    GB: '英国',
    DE: '德国',
    FR: '法国',
    IT: '意大利',
    ES: '西班牙',
    JP: '日本'
  };

  // 严格白名单：仅允许向本区域 Amazon 官方商品页构造安全跳转链接，绝不加载外图或发请求
  var AMAZON_DOMAINS = {
    US: 'www.amazon.com',
    GB: 'www.amazon.co.uk',
    DE: 'www.amazon.de',
    FR: 'www.amazon.fr',
    IT: 'www.amazon.it',
    ES: 'www.amazon.es',
    JP: 'www.amazon.co.jp'
  };

  var ASIN_RE = /^[A-Z0-9]{10}$/;
  var DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  var SAFE_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
  var FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
  var FORBIDDEN_KEYS = Object.create(null);
  FORBIDDEN_KEYS['__proto__'] = true;
  FORBIDDEN_KEYS['constructor'] = true;
  FORBIDDEN_KEYS['prototype'] = true;

  var BAND_ORDER = ['低于 75', '75 至不足 100', '100 至不足 150', '150 及以上'];
  var BAND_SHORT = ['<75', '75–<100', '100–<150', '≥150'];
  var BAND_TIPS = ['低价引流带（低于中位数 75%）', '中低价带（中位数 75% 至不足 100%）', '中高价带（中位数 100% 至不足 150%）', '高价带（中位数 150% 及以上）'];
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

  function isValidDate(s) {
    if (typeof s !== 'string') return false;
    var m = DATE_RE.exec(s);
    if (!m) return false;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  function isFiniteNonNeg(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  }

  function isFinitePos(v) {
    return typeof v === 'number' && Number.isFinite(v) && v > 0;
  }

  function safeStr(v, maxLen) {
    if (v === null || v === undefined) return '';
    var s = String(v).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ').trim();
    if (maxLen && s.length > maxLen) return s.slice(0, maxLen);
    return s;
  }

  function mdSafeText(v) {
    var s = safeStr(v, 300);
    // 防止导出 Markdown 被公式前缀或 HTML 标签污染
    s = s.replace(/[<>]/g, function (c) { return c === '<' ? '&lt;' : '&gt;'; });
    if (FORMULA_PREFIX_RE.test(s)) s = "'" + s;
    return s;
  }

  function fmtInt(v) {
    if (!isFiniteNonNeg(v)) return '—';
    return Math.round(v).toLocaleString('zh-CN');
  }

  function fmtPct(v, digits) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
    if (typeof digits === 'number') return v.toFixed(digits) + '%';
    if (v > 0 && v < 0.05) return v.toFixed(3) + '%';
    return v.toFixed(1) + '%';
  }

  function fmtUSD(v) {
    if (!isFinitePos(v)) return '—';
    var rounded3 = Math.round(v * 1000) / 1000;
    var has3rd = Math.round(rounded3 * 100) * 10 !== Math.round(rounded3 * 1000);
    var d = has3rd ? 3 : 2;
    return '$' + rounded3.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function buildAmazonUrl(site, asin) {
    var host = hasOwn(AMAZON_DOMAINS, site) ? AMAZON_DOMAINS[site] : null;
    if (!host || typeof asin !== 'string' || !ASIN_RE.test(asin)) return null;
    return 'https://' + host + '/dp/' + asin;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function hasDangerousKey(obj, depth) {
    if (depth > 6 || !obj || typeof obj !== 'object') return false;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      if (FORBIDDEN_KEYS[keys[i]]) return true;
      var val = obj[keys[i]];
      if (val && typeof val === 'object' && hasDangerousKey(val, depth + 1)) return true;
    }
    return false;
  }

  // 检测词例匹配是否存在明显的语义误报、否定冲突、组合标签或截断风险（仅基于可见摘要，不硬编码 ASIN）
  function inspectProofMatch(signalLabel, proof) {
    if (!proof || !isPlainObject(proof)) {
      return { foundInTitle: false, warning: '缺少匹配片段记录，请人工核对原页。', warningKind: 'missing' };
    }
    var title = safeStr(proof.title, 400);
    var match = safeStr(proof.match, 60);
    var lowerTitle = title.toLowerCase();
    var lowerMatch = match.toLowerCase();

    // 1. 组合标签（非原页逐字引文）
    if (lowerMatch === 'apple / android') {
      var hasNegEco = /(not\s+supported|unsupported|nicht\s+unterst[üu]tzt|non\s+compatib(?:le|ile)|without\s+find\s+my|android\s+not|ios\s+only|\bnur\s+ios\b|iosのみ)/i.test(title);
      if (hasNegEco) {
        return {
          foundInTitle: false,
          warning: '疑似错配提示：组合标签「Apple / Android」非逐字引文，且可见摘要含排除/不支持表述，请核对原页是否真兼容双系统。',
          warningKind: 'suspect'
        };
      }
      return {
        foundInTitle: false,
        warning: '「Apple / Android」为程序生成的双生态组合标签，并非原页逐字引文；请点开原页核实是否同时兼容双生态且无排除说明。',
        warningKind: 'composite'
      };
    }

    // 2. usb 4 误命中 480Mbps / 4口 / 4合1 / 4.x / 4针
    if (signalLabel === '高速标示' && lowerMatch === 'usb 4' && /usb\s*4(?:\s*80\s*m(?:bps|b\/s)|\s*(?:-|\s)?in(?:-|\s)?1|\s*ports?|\s*\.\d|\s*pin)/i.test(title)) {
      return {
        foundInTitle: lowerTitle.indexOf(lowerMatch) !== -1,
        warning: '疑似词例误报：摘要中「usb 4」疑似截取自速率（如 480Mbps）、口数或长度等表述，并非 USB4 高速规格，请打开原页核实。',
        warningKind: 'suspect'
      };
    }

    // 3. 多屏 dual/triple 误命中 individual/individuale/DualSense
    if (signalLabel === '多屏输出' && (lowerMatch === 'dual' || lowerMatch === 'triple') &&
      (/\bindividuale?\b|\bdualsense\b/i.test(title)) &&
      !/(dual|triple|2x|3x)\s*(monitor|display|screen|hdmi|dp)/i.test(title)) {
      return {
        foundInTitle: lowerTitle.indexOf(lowerMatch) !== -1,
        warning: '疑似词例误报：可见摘要含 individual/individuale 或 DualSense，缺乏独立多屏输出词证，请打开原页核实。',
        warningKind: 'suspect'
      };
    }

    // 4. 自带线误命中一体式插头/连接头/支架等（未见线缆词）
    if (signalLabel === '自带线' &&
      /built[\s-]?in\s+[^,.;)]{0,24}\b(connector|plug|prong|stand|light|led)\b/i.test(title) &&
      !/\b(cable|cord|wire|kabel|c[âa]ble|cavo)s?\b|ケーブル|线|線/i.test(title)) {
      return {
        foundInTitle: lowerTitle.indexOf(lowerMatch) !== -1,
        warning: '疑似词例错配：摘要写的是内置连接头/插头等部件，未明确说明自带线缆，请打开原页核实。',
        warningKind: 'suspect'
      };
    }

    // 5. 开放或夹耳误命中猫耳装饰/耳机夹扣/收纳盒/麦克风
    if (signalLabel === '开放或夹耳' && /\bclip[\s-]?on\b/i.test(title) &&
      /\b(kitty\s*ears?|ears\s+v\d|f[üu]r\s+headsets?|for\s+headsets?|case|mic|microphone)\b/i.test(title)) {
      return {
        foundInTitle: lowerTitle.indexOf(lowerMatch) !== -1,
        warning: '疑似词例错配：摘要中的 clip-on 疑似指向装饰配件、便携盒或麦克风，并非夹耳佩戴形态，请打开原页核实。',
        warningKind: 'suspect'
      };
    }

    // 6. 可充电否定语义冲突
    if (signalLabel === '可充电' && /\b(nicht\s+wiederaufladbar|non\s+ricaricabile|not\s+rechargeable|non[\s-]?rechargeable)\b/i.test(title)) {
      return {
        foundInTitle: lowerTitle.indexOf(lowerMatch) !== -1,
        warning: '疑似词例错配：摘要含不可充电表述，与“可充电”标签冲突，请核对原页。',
        warningKind: 'suspect'
      };
    }

    // 7. 匹配词在 155 字摘要中不可见（可能位于副标题或截断区域）
    if (!lowerMatch || lowerTitle.indexOf(lowerMatch) === -1) {
      return {
        foundInTitle: false,
        warning: '标题摘要（155 字）内未见完整匹配词「' + (match || '—') + '」，可能位于副标题或被截断；组件不拼接缺失文本，请点开原页核对。',
        warningKind: 'truncated'
      };
    }

    // 8. 证据不足提醒：卡片形态仅命中钱包词、高速标示仅命中 Thunderbolt
    if (signalLabel === '卡片形态' && (lowerMatch === 'wallet' || lowerMatch === 'portafogli' || lowerMatch === 'portefeuille')) {
      return {
        foundInTitle: true,
        warning: '证据待核：仅凭钱包用途词（' + match + '）无法确认产品为卡片形态，请点开原页核对尺寸与外观。',
        warningKind: 'caution'
      };
    }
    if (signalLabel === '高速标示' && lowerMatch === 'thunderbolt' && !/(gbps|usb\s*4|usb\s*3)/i.test(title)) {
      return {
        foundInTitle: true,
        warning: '证据待核：仅见 Thunderbolt 字样，可能指兼容接口而非线材本身高速规格，请点开原页核对。',
        warningKind: 'caution'
      };
    }

    return { foundInTitle: true, warning: '', warningKind: '' };
  }

  // 纯 DOM 高亮（零 innerHTML），把 title 中的匹配片段安全包裹在 <mark>
  function appendHighlightedTitle(parent, title, match) {
    var cleanTitle = safeStr(title, 400);
    var cleanMatch = safeStr(match, 60);
    if (!cleanTitle) {
      parent.appendChild(document.createTextNode('（无标题摘要）'));
      return;
    }
    if (!cleanMatch || cleanMatch.toLowerCase() === 'apple / android') {
      parent.appendChild(document.createTextNode(cleanTitle));
      return;
    }
    var idx = cleanTitle.toLowerCase().indexOf(cleanMatch.toLowerCase());
    if (idx === -1) {
      parent.appendChild(document.createTextNode(cleanTitle));
      return;
    }
    if (idx > 0) parent.appendChild(document.createTextNode(cleanTitle.slice(0, idx)));
    var mk = el('mark', 'dop-mark', cleanTitle.slice(idx, idx + cleanMatch.length));
    parent.appendChild(mk);
    if (idx + cleanMatch.length < cleanTitle.length) {
      parent.appendChild(document.createTextNode(cleanTitle.slice(idx + cleanMatch.length)));
    }
  }

  // 严格校验并归一化当前节点，避免脏字段/跨站串数/伪造 USD
  function validateContext(opts) {
    if (!isPlainObject(opts)) {
      return { ok: false, error: 'invalid_options', reason: '挂载参数须为普通对象。' };
    }
    if (hasDangerousKey(opts, 0)) {
      return { ok: false, error: 'dangerous_key', reason: '参数包含非法键名，已拒绝挂载。' };
    }
    var page = opts.page;
    if (typeof page !== 'string' || !hasOwn(VALID_PAGES, page)) {
      return { ok: false, error: 'invalid_page', reason: 'page 须为 index / marketing / product / design / hr 之一。' };
    }
    var asOf = opts.asOf;
    if (asOf !== null && asOf !== undefined && asOf !== '') {
      if (!isValidDate(asOf)) {
        return { ok: false, error: 'invalid_as_of', reason: 'asOf 须为有效 YYYY-MM-DD 日期。' };
      }
    } else {
      asOf = '';
    }

    if (opts.record === null || opts.record === undefined) {
      return { ok: true, empty: true, page: page, asOf: asOf, record: null, market: null };
    }
    if (!isPlainObject(opts.record)) {
      return { ok: false, error: 'invalid_record', reason: 'record 须为普通对象或 null。' };
    }
    var rec = opts.record;
    if (typeof rec.site !== 'string' || !hasOwn(SITE_NAMES, rec.site)) {
      return { ok: false, error: 'invalid_site', reason: 'record.site 不在支持的七个站点范围内。' };
    }
    var nodeId = safeStr(rec.id, 48);
    if (!nodeId || !SAFE_ID_RE.test(nodeId)) {
      return { ok: false, error: 'invalid_node_id', reason: 'record.id 非法或为空。' };
    }
    var market = null;
    if (opts.market !== null && opts.market !== undefined) {
      if (!isPlainObject(opts.market)) {
        return { ok: false, error: 'invalid_market', reason: 'market 须为普通对象或 null。' };
      }
      var mk = opts.market;
      var mkId = safeStr(mk.id, 48);
      if (mk.site !== rec.site || mkId !== nodeId) {
        return {
          ok: false,
          error: 'node_mismatch',
          reason: '节点不匹配：record 为 ' + rec.site + '/' + nodeId + '，而 market 为 ' + safeStr(mk.site, 16) + '/' + mkId + '，已拒绝混用。'
        };
      }
      var recSub = safeStr(rec.sub, 32);
      var mkSub = safeStr(mk.sub, 32);
      if ((recSub || mkSub) && recSub !== mkSub) {
        return {
          ok: false,
          error: 'node_mismatch',
          reason: '子类目不一致：record.sub=' + (recSub || '空') + '，market.sub=' + (mkSub || '空') + '，已拒绝混用。'
        };
      }
      var recGroup = safeStr(rec.group, 32);
      var mkGroup = safeStr(mk.group, 32);
      if ((recGroup || mkGroup) && recGroup !== mkGroup) {
        return {
          ok: false,
          error: 'node_mismatch',
          reason: '品类组不一致：record.group=' + (recGroup || '空') + '，market.group=' + (mkGroup || '空') + '，已拒绝混用。'
        };
      }
      market = mk;
    }

    return { ok: true, empty: false, page: page, asOf: asOf, record: rec, market: market, nodeId: nodeId };
  }

  function evaluateBands(rec) {
    var base = isFiniteNonNeg(rec.base) ? rec.base : 0;
    var priceN = isFiniteNonNeg(rec.priceN) ? rec.priceN : 0;
    var priceCoverage = (base > 0 && isFiniteNonNeg(rec.priceCoverage)) ? rec.priceCoverage : (base > 0 ? (priceN * 100 / base) : 0);
    var rawBands = Array.isArray(rec.bands) ? rec.bands : [];

    if (priceN < 20 || (base > 0 && priceN / base < 0.8) || base === 0) {
      return {
        publish: false,
        reason: priceN < 20
          ? '有效价格且正销量父体不足 20 个（当前 ' + fmtInt(priceN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(priceCoverage) + '）。'
          : '价格有效覆盖率低于 80%（当前 ' + fmtInt(priceN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(priceCoverage) + '）。',
        priceN: priceN,
        base: base,
        priceCoverage: priceCoverage
      };
    }
    if (!rawBands.length) {
      return {
        publish: false,
        reason: '数据源未公布价格带分档（有效样本 ' + fmtInt(priceN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(priceCoverage) + '）。',
        priceN: priceN,
        base: base,
        priceCoverage: priceCoverage
      };
    }
    var priceVolume = isFinitePos(rec.priceVolume) ? rec.priceVolume : 0;
    var sumN = 0, sumUnits = 0;
    var normalized = [];
    for (var i = 0; i < rawBands.length; i++) {
      var b = rawBands[i];
      if (!isPlainObject(b)) continue;
      var n = isFiniteNonNeg(b.n) ? b.n : 0;
      var units = isFiniteNonNeg(b.units) ? b.units : 0;
      var ownN = isFiniteNonNeg(b.ownN) ? b.ownN : 0;
      var ownUnits = isFiniteNonNeg(b.ownUnits) ? b.ownUnits : 0;
      sumN += n;
      sumUnits += units;
      normalized.push({
        label: safeStr(b.label, 32) || (BAND_ORDER[i] || ('档位 ' + (i + 1))),
        short: BAND_SHORT[i] || safeStr(b.label, 12),
        tip: BAND_TIPS[i] || '',
        n: n,
        units: units,
        nPct: isFiniteNonNeg(b.nPct) ? b.nPct : (priceN > 0 ? n * 100 / priceN : 0),
        unitsPct: isFiniteNonNeg(b.unitsPct) ? b.unitsPct : (priceVolume > 0 ? units * 100 / priceVolume : 0),
        ownN: ownN,
        ownUnits: ownUnits
      });
    }
    if (!normalized.length || priceVolume <= 0 || sumN !== priceN || sumUnits !== priceVolume) {
      return {
        publish: false,
        reason: '价格带分档未通过闭合核验（分档条数 ' + fmtInt(sumN) + ' vs priceN ' + fmtInt(priceN) + '；销量 ' + fmtInt(sumUnits) + ' vs priceVolume ' + fmtInt(priceVolume) + '）。',
        priceN: priceN,
        base: base,
        priceCoverage: priceCoverage
      };
    }
    // 严格只对 US 站点且存在正有限 medianUSD 展示美元参考价，绝不跨站换算
    var confirmedUSD = (rec.site === 'US' && isFinitePos(rec.medianUSD)) ? rec.medianUSD : null;
    var hasOwnAny = normalized.some(function (x) { return x.ownN > 0 || x.ownUnits > 0; });
    return {
      publish: true,
      priceN: priceN,
      priceVolume: priceVolume,
      base: base,
      priceCoverage: priceCoverage,
      medianUSD: confirmedUSD,
      hasOwnAny: hasOwnAny,
      bands: normalized
    };
  }

  function evaluateSignals(rec) {
    var base = isFiniteNonNeg(rec.base) ? rec.base : 0;
    var unitsN = isFiniteNonNeg(rec.unitsN) ? rec.unitsN : 0;
    var volumeCoverage = (base > 0 && isFiniteNonNeg(rec.volumeCoverage)) ? rec.volumeCoverage : (base > 0 ? (unitsN * 100 / base) : 0);
    var positiveVolume = isFiniteNonNeg(rec.positiveVolume) ? rec.positiveVolume : 0;
    var rawSignals = Array.isArray(rec.signals) ? rec.signals : [];

    if (unitsN < 20 || (base > 0 && unitsN / base < 0.8) || base === 0) {
      return {
        publish: false,
        reason: unitsN < 20
          ? '正销量有效父体不足 20 个（当前 ' + fmtInt(unitsN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(volumeCoverage) + '）。'
          : '正销量有效覆盖率低于 80%（当前 ' + fmtInt(unitsN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(volumeCoverage) + '）。',
        unitsN: unitsN,
        base: base,
        volumeCoverage: volumeCoverage
      };
    }
    if (!rawSignals.length) {
      return {
        publish: false,
        emptyHit: true,
        reason: '有效正销量样本已达标（' + fmtInt(unitsN) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(volumeCoverage) + '），但当前公开词库未命中任何功能词例。',
        unitsN: unitsN,
        base: base,
        volumeCoverage: volumeCoverage
      };
    }
    var list = [];
    var suspectCount = 0;
    var smallSampleCount = 0;
    var reviewCount = 0;
    for (var i = 0; i < rawSignals.length; i++) {
      var s = rawSignals[i];
      if (!isPlainObject(s)) continue;
      var label = typeof s.label === 'string' ? safeStr(s.label, 48) : '';
      if (!label) continue;
      var proof = isPlainObject(s.proof) ? s.proof : null;
      var proofCheck = inspectProofMatch(label, proof);
      if (proofCheck.warningKind === 'suspect') suspectCount++;
      else if (proofCheck.warningKind) reviewCount++;
      var n = isFiniteNonNeg(s.n) ? s.n : 0;
      var units = isFiniteNonNeg(s.units) ? s.units : 0;
      var smallSample = n < 5;
      if (smallSample) smallSampleCount++;
      list.push({
        idx: i,
        label: label,
        n: n,
        units: units,
        smallSample: smallSample,
        nPct: isFiniteNonNeg(s.nPct) ? s.nPct : (unitsN > 0 ? n * 100 / unitsN : 0),
        unitsPct: isFiniteNonNeg(s.unitsPct) ? s.unitsPct : (positiveVolume > 0 ? units * 100 / positiveVolume : 0),
        proof: proof ? {
          asin: safeStr(proof.asin, 20).toUpperCase(),
          brand: safeStr(proof.brand, 80),
          title: safeStr(proof.title, 400),
          match: safeStr(proof.match, 60)
        } : null,
        proofCheck: proofCheck
      });
    }
    if (!list.length) {
      return {
        publish: false,
        invalidSignals: true,
        reason: '功能线索列表不含有效条目（已过滤非法项），已安全降级暂不展示。',
        unitsN: unitsN,
        base: base,
        volumeCoverage: volumeCoverage
      };
    }
    return {
      publish: true,
      unitsN: unitsN,
      base: base,
      positiveVolume: positiveVolume,
      volumeCoverage: volumeCoverage,
      suspectCount: suspectCount,
      reviewCount: reviewCount,
      smallSampleCount: smallSampleCount,
      signals: list
    };
  }

  function dateBasis(rec) {
    if (rec && rec.dateMethod === 'excluded-sentinel-v2' && isFiniteNonNeg(rec.excludedEpoch) && isFiniteNonNeg(rec.unknownDate)) {
      return '计算排除了 ' + fmtInt(rec.unknownDate) + ' 个没有可信上架日的正销量父体，其中 ' + fmtInt(rec.excludedEpoch) + ' 个为 1970-01-01 占位。仅使用有效上架日子样本。';
    }
    return '首次上架日期按来源原样记录（不改写分母）；原件可能含疑似占位日期（如 1970-01-01），若纳入待核可能影响覆盖率与上新占比。';
  }
  function evaluateRecent(rec) {
    var base = isFiniteNonNeg(rec.base) ? rec.base : 0;
    if (!isPlainObject(rec.recent)) {
      return {
        publish: false,
        reason: '当前节点未提供足够的有效上架日样本（不足 20 个或覆盖率低于 80%），不作上新判断；缺日期不视为零新品。',
        base: base
      };
    }
    var r = rec.recent;
    var known = isFiniteNonNeg(r.known) ? r.known : 0;
    var knownUnits = isFiniteNonNeg(r.knownUnits) ? r.knownUnits : 0;
    var n = isFiniteNonNeg(r.n) ? r.n : 0;
    var units = isFiniteNonNeg(r.units) ? r.units : 0;
    var cov = base > 0 ? (known * 100 / base) : 0;
    if (known < 20 || (base > 0 && known / base < 0.8) || base === 0) {
      return {
        publish: false,
        reason: '有效上架日样本不足（known=' + fmtInt(known) + ' / ' + fmtInt(base) + '，覆盖 ' + fmtPct(cov) + '），需 ≥20 款且覆盖 ≥80%。',
        known: known,
        base: base
      };
    }
    if (known > base || n > known || units > knownUnits) {
      return {
        publish: false,
        reason: '上新计数异常（known 超过 base 或新品数/销量超过 known 分母），已拒绝展示。',
        known: known,
        base: base
      };
    }
    return {
      publish: true,
      label: safeStr(r.label, 48) || '上架不足 180 天',
      n: n,
      units: units,
      known: known,
      knownUnits: knownUnits,
      coverage: cov,
      nPct: isFiniteNonNeg(r.nPct) ? r.nPct : (known > 0 ? n * 100 / known : 0),
      unitsPct: knownUnits > 0 ? (isFiniteNonNeg(r.unitsPct) ? r.unitsPct : (units * 100 / knownUnits)) : null
    };
  }

  // 构建区分【线索】与【待实测】的可执行验证清单（根据 page 排布优先级）
  function buildChecklist(ctx, bandsInfo, signalsInfo, recentInfo) {
    var rec = ctx.record;
    var mk = ctx.market;
    var siteZh = SITE_NAMES[rec.site] || rec.site;
    var nodeName = safeStr(rec.name, 60) || safeStr(rec.sub, 32);
    var items = [];

    // 1. 价格与定位（销售/运营 + 产品）
    if (bandsInfo.publish && bandsInfo.bands.length > 0) {
      var topVolBand = bandsInfo.bands.slice().sort(function (a, b) { return b.unitsPct - a.unitsPct; })[0];
      var ownBands = bandsInfo.bands.filter(function (b) { return b.ownN > 0; });
      items.push({
        id: 'price-focus',
        dept: 'marketing',
        deptZh: '销售/定价',
        tag: '线索',
        text: '【线索】当前有效样本中「' + topVolBand.label + '」销量占比最高（' + fmtPct(topVolBand.unitsPct) + '，条目占比 ' + fmtPct(topVolBand.nPct) + '）；' +
          (ownBands.length
            ? 'NOVOO 仅见于 ' + ownBands.map(function (b) { return '「' + b.label + '」(' + b.ownN + '款/' + fmtInt(b.ownUnits) + '件)'; }).join('、') + '。'
            : 'NOVOO 在四档有效样本中均「未见于本带有效样本」。')
      });
      items.push({
        id: 'price-verify',
        dept: 'marketing',
        deptZh: '销售/定价',
        tag: '待实测',
        text: '【待实测】对照内部成本、物流与退货率' +
          (mk && mk.top && isFiniteNonNeg(mk.top.returnRate) ? '（榜单前100退货率参考 ' + fmtPct(mk.top.returnRate, 2) + '）' : '') +
          '，人工核对「未见于有效样本」究竟是未布局、缺价被过滤还是未进可检索池；' +
          (bandsInfo.medianUSD ? '确认目标挂牌区间与 ' + fmtUSD(bandsInfo.medianUSD) + ' 中位数的毛利测算。' : '在独立后台核实当地真实币种与含税售价，勿把本表指数直接当美元。')
      });
    } else {
      items.push({
        id: 'price-degraded',
        dept: 'marketing',
        deptZh: '销售/补证',
        tag: '补证',
        text: '【补证】' + siteZh + ' · ' + nodeName + ' 价格带暂不达标（' + bandsInfo.reason + '）。建议切换至价格覆盖 ≥80% 的同品类站点或补查缺失价格来源，切勿臆测定价区间。'
      });
    }

    // 2. 功能与规格验证（产品）
    if (signalsInfo.publish && signalsInfo.signals.length > 0) {
      var topSig = signalsInfo.signals.slice().sort(function (a, b) { return b.unitsPct - a.unitsPct; })[0];
      items.push({
        id: 'prod-signal',
        dept: 'product',
        deptZh: '产品选型',
        tag: '线索',
        text: '【线索】公开标题/副标题词例中「' + topSig.label + '」销量占比相对更高（' + fmtPct(topSig.unitsPct) + '，条目占比 ' + fmtPct(topSig.nPct) + '）；注意多信号可重叠且不可求和。'
      });
      if (signalsInfo.suspectCount > 0) {
        items.push({
          id: 'prod-suspect',
          dept: 'product',
          deptZh: '产品核对',
          tag: '待实测',
          text: '【待实测】当前可见摘要检测到 ' + signalsInfo.suspectCount + ' 条疑似词例错配告警，务必点开 Amazon 原页核查真实规格后再引用；同时注意配件功率（如线材 100W）勿当整机输出。'
        });
      }
      if (signalsInfo.smallSampleCount > 0 || signalsInfo.reviewCount > 0) {
        items.push({
          id: 'prod-review',
          dept: 'product',
          deptZh: '产品核对',
          tag: '待实测',
          text: '【待实测】本节点另有 ' + signalsInfo.smallSampleCount + ' 组小样本（n<5）信号、' + signalsInfo.reviewCount + ' 条需原页复核的摘要（含截断、组合标签或仅用途词），勿直接作为立项依据。'
        });
      }
      items.push({
        id: 'prod-verify',
        dept: 'product',
        deptZh: '产品选型',
        tag: '待实测',
        text: '【待实测】针对拟对标的 2–3 个高销量示例 ASIN，实测核验协议/功率/散热/兼容性及安规认证，区分“标题宣称”与“实测达标”。'
      });
    } else {
      items.push({
        id: 'prod-degraded',
        dept: 'product',
        deptZh: '产品补证',
        tag: '补证',
        text: '【补证】当前节点功能线索暂不可用（' + signalsInfo.reason + '）。先扩充可核验正销量父体覆盖率或参考榜单原页人工抽样，不得假设零需求。'
      });
    }

    // 3. 设计与形态验证（设计）
    items.push({
      id: 'design-verify',
      dept: 'design',
      deptZh: '设计定义',
      tag: '待实测',
      text: recentInfo.publish
        ? '【待实测】近 180 天新品占已知上架日样本 ' + fmtPct(recentInfo.nPct) + '（' + fmtInt(recentInfo.n) + '/' + fmtInt(recentInfo.known) + ' 款，销量占比 ' + (recentInfo.unitsPct === null ? '不适用' : fmtPct(recentInfo.unitsPct)) + '）。' + dateBasis(rec) + '请抽查新品与竞品原页的上架日期、结构、接口布局与售后反馈。'
        : '【补证】有效上架日样本不足，无法判断上新节奏；建议在原页记录代表新品上架日期与买家反馈，再评估外观/结构差异化优先级。'
    });

    // 4. 根据 page 调整部门排序优先级（当前部门置顶）
    var pref = ctx.page === 'design' ? 'design' : ctx.page === 'product' ? 'product' : 'marketing';
    items.sort(function (a, b) {
      var pa = a.dept === pref ? 0 : 1;
      var pb = b.dept === pref ? 0 : 1;
      return pa - pb;
    });
    return items;
  }

  function buildExportMarkdown(ctx, bandsInfo, signalsInfo, recentInfo, checklist, checkedMap) {
    var rec = ctx.record;
    var mk = ctx.market;
    var siteZh = SITE_NAMES[rec.site] || rec.site;
    var lines = [];
    lines.push('# 选型线索与验证建议：' + siteZh + ' · ' + mdSafeText(rec.name) + '（' + rec.site + ' / ' + rec.id + '）');
    lines.push('');
    lines.push('- 批次日期：' + (ctx.asOf || '未指定'));
    lines.push('- 入口视角：' + (VALID_PAGES[ctx.page] || ctx.page));
    lines.push('- 样本基数：去重有效父体 ' + fmtInt(rec.base) + ' 个；价格有效 ' + fmtInt(rec.priceN) + '（' + fmtPct(rec.priceCoverage) + '）；正销量有效 ' + fmtInt(rec.unitsN) + '（' + fmtPct(rec.volumeCoverage) + '）');
    lines.push('- 覆盖边界：仅代表本节点分页检索去重父体，非全站所有在售商品；所有结论区分【线索】与【待实测】。');
    lines.push('');

    lines.push('## 一、价格分布（相对中位数指数，左闭右开）');
    if (bandsInfo.publish) {
      lines.push('- 分母：priceN = ' + fmtInt(bandsInfo.priceN) + ' 款，priceVolume = ' + fmtInt(bandsInfo.priceVolume) + ' 件月销量。');
      lines.push('- 币种口径：' + (bandsInfo.medianUSD ? '美国站已确认中位数 ' + fmtUSD(bandsInfo.medianUSD) + '（USD）' : '非美国站存在币制疑点，仅公布相对中位数指数，不标注美元、不跨站换算。'));
      lines.push('');
      lines.push('| 档位 | 条目数(占比) | 销量(占比) | NOVOO 分布 |');
      lines.push('| --- | ---: | ---: | --- |');
      bandsInfo.bands.forEach(function (b) {
        var ownTxt = (b.ownN > 0 || b.ownUnits > 0)
          ? (b.ownN + ' 款 / ' + fmtInt(b.ownUnits) + ' 件')
          : '未见于本带有效样本';
        lines.push('| ' + mdSafeText(b.label) + ' | ' + b.n + ' (' + fmtPct(b.nPct) + ') | ' + fmtInt(b.units) + ' (' + fmtPct(b.unitsPct) + ') | ' + ownTxt + ' |');
      });
      lines.push('');
      lines.push('> 不做价格弹性或因果外推；“未见于本带有效样本”不等于没有销售；占比四舍五入展示，四档合计可能存在轻微尾差。');
    } else {
      lines.push('- 暂不公布价格带：' + mdSafeText(bandsInfo.reason));
    }
    lines.push('');

    lines.push('## 二、功能与设计线索（公开标题/副标题词例）');
    if (signalsInfo.publish) {
      lines.push('- 分母：unitsN = ' + fmtInt(signalsInfo.unitsN) + ' 款，positiveVolume = ' + fmtInt(signalsInfo.positiveVolume) + ' 件。');
      lines.push('- 重要提醒：不同信号可重叠、不可求和；关键词不是已验证规格、用户需求或转化率，可能含词内误触、否定表述、配件功率或截断丢片段。');
      lines.push('');
      lines.push('| 信号线索 | 命中条数(占比) | 销量(占比) | 示例品牌 / ASIN | 匹配词 / 核验提示 |');
      lines.push('| --- | ---: | ---: | --- | --- |');
      signalsInfo.signals.forEach(function (s) {
        var p = s.proof || {};
        var url = buildAmazonUrl(rec.site, p.asin);
        var asinTxt = url ? ('[' + p.asin + '](' + url + ')') : mdSafeText(p.asin || '—');
        var tags = [];
        if (s.smallSample) tags.push('小样本 n<5');
        if (s.proofCheck.warning) tags.push('⚠ ' + mdSafeText(s.proofCheck.warning));
        var noteTxt = mdSafeText(p.match || '—') + (tags.length ? ('；' + tags.join('；')) : '');
        lines.push('| ' + mdSafeText(s.label) + ' | ' + s.n + ' (' + fmtPct(s.nPct) + ') | ' + fmtInt(s.units) + ' (' + fmtPct(s.unitsPct) + ') | ' + mdSafeText(p.brand || '—') + ' / ' + asinTxt + ' | ' + noteTxt + ' |');
      });
    } else {
      lines.push('- 暂不公布功能线索：' + mdSafeText(signalsInfo.reason));
    }
    lines.push('');

    lines.push('## 三、上新时效（相对 ' + (ctx.asOf || '批次日') + ' 不足 180 天）');
    if (recentInfo.publish) {
      lines.push('- 分母：known = ' + fmtInt(recentInfo.known) + ' 款，knownUnits = ' + fmtInt(recentInfo.knownUnits) + ' 件（覆盖 ' + fmtPct(recentInfo.coverage) + '）。');
      lines.push('- 不足 180 天新品：' + fmtInt(recentInfo.n) + ' 款（' + fmtPct(recentInfo.nPct) + '），月销量 ' + fmtInt(recentInfo.units) + ' 件（' + (recentInfo.unitsPct === null ? '不适用' : fmtPct(recentInfo.unitsPct)) + '）。');
      lines.push('- 日期质量提示　' + dateBasis(rec));
    } else {
      lines.push('- 降级：' + mdSafeText(recentInfo.reason));
    }
    lines.push('');

    if (mk && (mk.top || mk.extended || mk.sample)) {
      lines.push('## 四、同节点榜单与分页交叉参考（各自独立分母，禁止混算）');
      if (mk.top) {
        lines.push('- 榜单前 100 快照（top）：月量 ' + fmtInt(mk.top.volume) + ' 件，CR3 ' + fmtPct(mk.top.cr3, 2) + (isFiniteNonNeg(mk.top.returnRate) ? '，退货率 ' + fmtPct(mk.top.returnRate, 2) : '') + (mk.top.own ? '，NOVOO ' + fmtInt(mk.top.own.volume) + ' 件（#' + mk.top.own.rank + '）' : '，NOVOO 未进榜单前 100/零标') + '。');
      }
      if (mk.extended) {
        lines.push('- 扩展报告（extended）：月量 ' + fmtInt(mk.extended.volume) + ' 件，近 3 月新品占比 ' + fmtPct(mk.extended.fresh3, 2) + '，近 6 月新品占比 ' + fmtPct(mk.extended.fresh6, 2) + '。');
      }
      if (mk.sample) {
        lines.push('- 分页有效样本（sample）：' + fmtInt(mk.sample.eligible) + ' / ' + fmtInt(mk.sample.parents) + ' 父体（覆盖 ' + fmtPct(mk.sample.coverage, 2) + '），月量 ' + fmtInt(mk.sample.volume) + ' 件。');
      }
      lines.push('');
    }

    lines.push('## 五、可执行验证清单（勾选状态仅本页内存保留）');
    checklist.forEach(function (it) {
      var mark = checkedMap[it.id] ? '[x]' : '[ ]';
      lines.push('- ' + mark + ' **' + it.deptZh + '** ' + mdSafeText(it.text));
    });
    return lines.join('\n');
  }

  function buildExportJson(ctx, bandsInfo, signalsInfo, recentInfo, checklist, checkedMap) {
    return JSON.stringify({
      schema: 'dns-opportunity-export',
      version: 1,
      asOf: ctx.asOf,
      page: ctx.page,
      node: {
        site: ctx.record.site,
        sub: ctx.record.sub,
        group: ctx.record.group,
        name: ctx.record.name,
        id: ctx.nodeId,
        base: ctx.record.base,
        priceN: ctx.record.priceN,
        priceCoverage: ctx.record.priceCoverage,
        unitsN: ctx.record.unitsN,
        volumeCoverage: ctx.record.volumeCoverage
      },
      denominatorsNote: '价格带(priceN/priceVolume)、功能线索(unitsN/positiveVolume)、上新时效(known/knownUnits)与榜单/扩展报告各用独立分母，不可混算或跨站换算。',
      bandsRoundingNote: '展示百分比四舍五入，四档合计可能存在轻微尾差；分档基于未舍入中位数与精确左闭右开阈值。',
      dateQualityNote: dateBasis(ctx.record),
      bands: bandsInfo,
      signals: signalsInfo,
      recent: recentInfo,
      checklist: checklist.map(function (it) {
        return { id: it.id, dept: it.dept, tag: it.tag, checked: !!checkedMap[it.id], text: it.text };
      })
    }, null, 2);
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

  function makeDualBarRow(label, subText, nPct, unitsPct, extraBadge) {
    var row = el('div', 'dop-bar-row');
    var top = el('div', 'dop-bar-top');
    var nameWrap = el('div', 'dop-bar-name-wrap');
    nameWrap.appendChild(el('span', 'dop-bar-name', label));
    if (extraBadge) nameWrap.appendChild(extraBadge);
    top.appendChild(nameWrap);
    top.appendChild(el('span', 'dop-bar-meta', subText));
    row.appendChild(top);

    // 简洁双条比例（无悬停依赖，260px 窄槽清晰可读）
    var tracks = el('div', 'dop-tracks');
    function oneTrack(kindCls, txtLabel, pctVal) {
      var line = el('div', 'dop-track-line');
      line.appendChild(el('span', 'dop-track-k', txtLabel));
      var rail = el('div', 'dop-rail');
      var fill = el('div', 'dop-fill ' + kindCls);
      var w = Math.max(0, Math.min(100, (typeof pctVal === 'number' && Number.isFinite(pctVal)) ? pctVal : 0));
      fill.style.width = w.toFixed(2) + '%';
      rail.appendChild(fill);
      line.appendChild(rail);
      line.appendChild(el('span', 'dop-track-v', fmtPct(pctVal)));
      return line;
    }
    tracks.appendChild(oneTrack('dop-fill-n', '条目', nPct));
    tracks.appendChild(oneTrack('dop-fill-u', '销量', unitsPct));
    row.appendChild(tracks);
    return row;
  }

  function makeSvgRecentBar(pctVal, barCls, ariaLabel) {
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 240 14');
    svg.setAttribute('class', 'dop-recent-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', ariaLabel);

    var bg = document.createElementNS(SVG_NS, 'rect');
    bg.setAttribute('x', '0'); bg.setAttribute('y', '2');
    bg.setAttribute('width', '240'); bg.setAttribute('height', '10');
    bg.setAttribute('rx', '5'); bg.setAttribute('class', 'dop-svg-track');
    svg.appendChild(bg);

    var w = Math.max(0, Math.min(240, ((typeof pctVal === 'number' && Number.isFinite(pctVal)) ? pctVal : 0) * 2.4));
    if (w > 0) {
      var fg = document.createElementNS(SVG_NS, 'rect');
      fg.setAttribute('x', '0'); fg.setAttribute('y', '2');
      fg.setAttribute('width', w.toFixed(1)); fg.setAttribute('height', '10');
      fg.setAttribute('rx', '5'); fg.setAttribute('class', barCls);
      svg.appendChild(fg);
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
    if (existing && typeof existing.destroy === 'function') existing.destroy();
    setInstance(root, null);
    root.removeAttribute('data-dns-opportunity');
    while (root.firstChild) root.removeChild(root.firstChild);
    return true;
  }

  function mount(root, options) {
    if (!root || root.nodeType !== 1) {
      return { ok: false, error: 'invalid_root', reason: '挂载容器必须是有效 DOM 元素。' };
    }
    // 严格隔离：每次挂载先彻底卸载旧实例，零残留上一节点状态
    unmount(root);
    root.setAttribute('data-dns-opportunity', '1');

    var ctx = validateContext(options);
    if (!ctx.ok) {
      var errWrap = el('div', 'dop-wrap');
      errWrap.appendChild(el('div', 'dop-alert dop-alert-err', '无法展示选型线索：' + ctx.reason));
      root.appendChild(errWrap);
      return { ok: false, error: ctx.error, reason: ctx.reason };
    }

    if (ctx.empty) {
      var emptyWrap = el('div', 'dop-wrap');
      var eHead = el('div', 'dop-head');
      eHead.appendChild(el('h2', 'dop-title', '选型线索联动'));
      eHead.appendChild(el('span', 'dop-badge', VALID_PAGES[ctx.page]));
      emptyWrap.appendChild(eHead);
      emptyWrap.appendChild(el('div', 'dop-empty', '尚未选中具体站点与细分类目节点。请在上方筛选站点、品类与子类目后查看价格分布、标题功能线索与验证清单。'));
      root.appendChild(emptyWrap);
      var emptyApi = {
        ok: true,
        empty: true,
        destroy: function () {}
      };
      setInstance(root, emptyApi);
      return emptyApi;
    }

    var bandsInfo = evaluateBands(ctx.record);
    var signalsInfo = evaluateSignals(ctx.record);
    var recentInfo = evaluateRecent(ctx.record);
    var checklist = buildChecklist(ctx, bandsInfo, signalsInfo, recentInfo);

    var oppStoreKey = 'dns.opportunity.v1:' + ctx.page + ':' + ctx.record.site + ':' + ctx.nodeId;
    var loadedChecked = Object.create(null);
    try {
      if (global.localStorage) {
        var oppRaw = global.localStorage.getItem(oppStoreKey);
        if (oppRaw) {
          var oppObj = JSON.parse(oppRaw);
          if (isPlainObject(oppObj)) {
            checklist.forEach(function (it) {
              if (oppObj[it.id] === true) loadedChecked[it.id] = true;
            });
          }
        }
      }
    } catch (_) { /* ignore */ }
    function saveOppChecked() {
      try {
        if (global.localStorage) {
          var out = {};
          Object.keys(state.checkedMap).forEach(function (k) {
            if (!FORBIDDEN_KEYS[k] && state.checkedMap[k] === true) out[k] = true;
          });
          global.localStorage.setItem(oppStoreKey, JSON.stringify(out));
        }
      } catch (_) { /* ignore */ }
    }

    var state = {
      openProofIdx: null,
      checklistOpen: false,
      marketOpen: false,
      checkedMap: loadedChecked,
      notice: null, // { kind, text }
      destroyed: false
    };

    function findToggleBtn(act, idx) {
      if (typeof root.querySelectorAll !== 'function') return null;
      var btns = root.querySelectorAll('[data-dop-act]');
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].getAttribute('data-dop-act') === act) {
          if (idx === undefined || btns[i].getAttribute('data-dop-idx') === String(idx)) {
            return btns[i];
          }
        }
      }
      return null;
    }

    function rerenderAndFocus(act, idx) {
      render();
      if (!act) return;
      var btn = findToggleBtn(act, idx);
      if (btn && typeof btn.focus === 'function') btn.focus();
    }

    function findPanelOwner(node) {
      var cur = node;
      while (cur && cur !== root) {
        if (typeof cur.getAttribute === 'function') {
          var panel = cur.getAttribute('data-dop-panel');
          if (panel === 'market' || panel === 'checklist' || panel === 'proof') {
            return { panel: panel, idx: cur.getAttribute('data-dop-idx') };
          }
          var act = cur.getAttribute('data-dop-act');
          if (act === 'toggle-market') return { panel: 'market', idx: null };
          if (act === 'toggle-checklist') return { panel: 'checklist', idx: null };
          if (act === 'toggle-proof') return { panel: 'proof', idx: cur.getAttribute('data-dop-idx') };
        }
        cur = cur.parentNode;
      }
      return null;
    }

    var onKeyDown = function (e) {
      if (e.key !== 'Escape') return;
      if (state.openProofIdx !== null || state.checklistOpen || state.marketOpen) {
        e.preventDefault();
        e.stopPropagation();
        var owner = findPanelOwner(e.target);
        var restoreAct = null;
        var restoreIdx;
        if (owner && owner.panel === 'market' && state.marketOpen) {
          state.marketOpen = false;
          restoreAct = 'toggle-market';
        } else if (owner && owner.panel === 'checklist' && state.checklistOpen) {
          state.checklistOpen = false;
          restoreAct = 'toggle-checklist';
        } else if (owner && owner.panel === 'proof' && state.openProofIdx !== null && (owner.idx === null || owner.idx === String(state.openProofIdx))) {
          restoreIdx = state.openProofIdx;
          state.openProofIdx = null;
          restoreAct = 'toggle-proof';
        } else if (state.openProofIdx !== null) {
          restoreIdx = state.openProofIdx;
          state.openProofIdx = null;
          restoreAct = 'toggle-proof';
        } else if (state.checklistOpen) {
          state.checklistOpen = false;
          restoreAct = 'toggle-checklist';
        } else if (state.marketOpen) {
          state.marketOpen = false;
          restoreAct = 'toggle-market';
        }
        rerenderAndFocus(restoreAct, restoreIdx);
      }
    };
    root.addEventListener('keydown', onKeyDown);

    function renderHeader(rec, mk) {
      var head = el('header', 'dop-head');
      var left = el('div', 'dop-head-left');
      var siteZh = SITE_NAMES[rec.site] || rec.site;
      left.appendChild(el('h2', 'dop-title', siteZh + ' · ' + safeStr(rec.name, 60)));
      left.appendChild(el('span', 'dop-badge dop-badge-key', rec.site + ' / ' + ctx.nodeId));
      left.appendChild(el('span', 'dop-badge', VALID_PAGES[ctx.page]));
      if (ctx.asOf) left.appendChild(el('span', 'dop-meta', '快照 ' + ctx.asOf));
      head.appendChild(left);

      var acts = el('div', 'dop-actions');
      var btnMd = el('button', 'dop-btn dop-btn-primary', '导出建议 MD');
      btnMd.type = 'button';
      btnMd.setAttribute('data-dop-act', 'export-md');
      btnMd.addEventListener('click', function () {
        var md = buildExportMarkdown(ctx, bandsInfo, signalsInfo, recentInfo, checklist, state.checkedMap);
        var fname = 'dns-opportunity-' + rec.site + '-' + ctx.nodeId + '.md';
        var ok = triggerDownload(md, fname, 'text/markdown;charset=utf-8');
        state.notice = { kind: ok ? 'ok' : 'err', text: ok ? ('已导出 ' + fname + '（区分线索与待实测）。') : '浏览器未能触发文件下载。' };
        rerenderAndFocus('export-md');
      });
      var btnJson = el('button', 'dop-btn', '导出证据 JSON');
      btnJson.type = 'button';
      btnJson.setAttribute('data-dop-act', 'export-json');
      btnJson.addEventListener('click', function () {
        var jsTxt = buildExportJson(ctx, bandsInfo, signalsInfo, recentInfo, checklist, state.checkedMap);
        var fname = 'dns-opportunity-' + rec.site + '-' + ctx.nodeId + '.json';
        var ok = triggerDownload(jsTxt, fname, 'application/json;charset=utf-8');
        state.notice = { kind: ok ? 'ok' : 'err', text: ok ? ('已导出 ' + fname + '（保留三套独立分母）。') : '浏览器未能触发文件下载。' };
        rerenderAndFocus('export-json');
      });
      acts.appendChild(btnMd);
      acts.appendChild(btnJson);
      var inpImport = el('input', '');
      inpImport.type = 'file';
      inpImport.accept = '.json,application/json';
      inpImport.hidden = true;
      inpImport.addEventListener('change', function () {
        var file = inpImport.files && inpImport.files[0];
        if (!file) return;
        if (file.size > 1048576) {
          state.notice = { kind: 'err', text: '导入失败：文件超过 1 MB。' };
          rerenderAndFocus('import-json');
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(String(reader.result || ''));
            if (!isPlainObject(parsed) || parsed.schema !== 'dns-opportunity-export' || !Array.isArray(parsed.checklist)) {
              throw new Error('schema');
            }
            var byId = Object.create(null);
            var byText = Object.create(null);
            parsed.checklist.forEach(function (row) {
              if (!isPlainObject(row)) return;
              if (typeof row.id === 'string' && !FORBIDDEN_KEYS[row.id]) byId[row.id] = !!row.checked;
              if (typeof row.text === 'string') byText[row.text] = !!row.checked;
            });
            var nextMap = Object.create(null);
            var restored = 0;
            checklist.forEach(function (it) {
              var val = hasOwn(byId, it.id) ? byId[it.id] : (hasOwn(byText, it.text) ? byText[it.text] : false);
              if (val) { nextMap[it.id] = true; restored++; }
            });
            state.checkedMap = nextMap;
            saveOppChecked();
            state.notice = { kind: 'ok', text: '已导入核查勾选 ' + restored + ' 项（未匹配项已跳过）。' };
            rerenderAndFocus('import-json');
          } catch (_) {
            state.notice = { kind: 'err', text: '导入失败：非有效的 DNS 选型线索 JSON 导出。' };
            rerenderAndFocus('import-json');
          }
        };
        reader.readAsText(file, 'utf-8');
      });
      var btnImport = el('button', 'dop-btn', '导入 JSON');
      btnImport.type = 'button';
      btnImport.setAttribute('data-dop-act', 'import-json');
      btnImport.addEventListener('click', function () {
        inpImport.value = '';
        inpImport.click();
      });
      acts.appendChild(btnImport);
      acts.appendChild(inpImport);
      head.appendChild(acts);
      return head;
    }

    function renderMetaStrip(rec, mk) {
      var strip = el('div', 'dop-strip');
      function chip(k, v, warn) {
        var c = el('span', 'dop-chip' + (warn ? ' dop-chip-warn' : ''));
        c.appendChild(el('span', 'dop-chip-k', k + ' '));
        c.appendChild(el('strong', 'dop-chip-v', v));
        return c;
      }
      strip.appendChild(chip('去重父体', fmtInt(rec.base) + ' 款', rec.base < 20));
      strip.appendChild(chip('有效价格覆盖', fmtInt(rec.priceN) + '（' + fmtPct(rec.priceCoverage) + '）', !bandsInfo.publish));
      strip.appendChild(chip('正销量覆盖', fmtInt(rec.unitsN) + '（' + fmtPct(rec.volumeCoverage) + '）', !signalsInfo.publish));
      if (mk) {
        var mkBtn = el('button', 'dop-link-btn', state.marketOpen ? '收起同节点榜单参考' : '核对同节点榜单/扩展参考');
        mkBtn.type = 'button';
        mkBtn.setAttribute('data-dop-act', 'toggle-market');
        mkBtn.setAttribute('aria-expanded', state.marketOpen ? 'true' : 'false');
        mkBtn.addEventListener('click', function () {
          state.marketOpen = !state.marketOpen;
          rerenderAndFocus('toggle-market');
        });
        strip.appendChild(mkBtn);
      }
      return strip;
    }

    function renderMarketDrawer(mk) {
      var box = el('div', 'dop-subpanel');
      box.setAttribute('data-dop-panel', 'market');
      box.setAttribute('aria-label', '同节点榜单与扩展报告参考');
      box.appendChild(el('div', 'dop-subnote', '下列数据来自同站点同节点（' + mk.site + '/' + safeStr(mk.id, 32) + '）的不同来源，各自独立分母，禁止相加或混算：'));
      var grid = el('div', 'dop-mk-grid');
      if (mk.top) {
        var c1 = el('div', 'dop-mk-card');
        c1.appendChild(el('div', 'dop-mk-t', '榜单前 100（top）'));
        c1.appendChild(el('div', 'dop-mk-v', fmtInt(mk.top.volume) + ' 件 · CR3 ' + fmtPct(mk.top.cr3, 2)));
        c1.appendChild(el('div', 'dop-mk-s',
          (isFiniteNonNeg(mk.top.returnRate) ? '退货率 ' + fmtPct(mk.top.returnRate, 2) + ' · ' : '') +
          (mk.top.own ? ('NOVOO ' + fmtInt(mk.top.own.volume) + ' 件 / #' + mk.top.own.rank) : 'NOVOO 未进榜/零标')
        ));
        grid.appendChild(c1);
      }
      if (mk.extended) {
        var c2 = el('div', 'dop-mk-card');
        c2.appendChild(el('div', 'dop-mk-t', '扩展报告（extended）'));
        c2.appendChild(el('div', 'dop-mk-v', fmtInt(mk.extended.volume) + ' 件'));
        c2.appendChild(el('div', 'dop-mk-s', '近 3 月新品 ' + fmtPct(mk.extended.fresh3, 2) + ' · 近 6 月新品 ' + fmtPct(mk.extended.fresh6, 2)));
        grid.appendChild(c2);
      }
      if (mk.sample) {
        var c3 = el('div', 'dop-mk-card');
        c3.appendChild(el('div', 'dop-mk-t', '分页有效父体（sample）'));
        c3.appendChild(el('div', 'dop-mk-v', fmtInt(mk.sample.eligible) + ' / ' + fmtInt(mk.sample.parents) + '（' + fmtPct(mk.sample.coverage, 2) + '）'));
        var ownSampleTxt = (mk.sample.own && isFiniteNonNeg(mk.sample.own.count))
          ? (' · NOVOO ' + fmtInt(mk.sample.own.count) + '款/' + fmtInt(mk.sample.own.volume) + '件（含可能零价）')
          : '';
        c3.appendChild(el('div', 'dop-mk-s', '月量 ' + fmtInt(mk.sample.volume) + ' 件 · 份额' + (mk.sample.publishShare ? '达标可公布' : '覆盖不足已抑制') + ownSampleTxt));
        grid.appendChild(c3);
      }
      box.appendChild(grid);
      box.appendChild(el('div', 'dop-subnote', '注：海外渠道 sample.own 包含正销量池内可能零价的父体，因此条数可能高于价格带内 NOVOO；priceQuartiles 中位口径亦与价格带中位数独立。'));
      return box;
    }

    function renderBandsSection(rec) {
      var sec = el('section', 'dop-sec');
      sec.setAttribute('aria-label', '价格分布');
      var sh = el('div', 'dop-sec-head');
      sh.appendChild(el('h3', 'dop-sec-title', '价格分布（相对中位数指数 = 100）'));
      if (bandsInfo.publish) {
        sh.appendChild(el('span', 'dop-denom', '可比价格样本 ' + fmtInt(bandsInfo.priceN) + ' 款 / ' + fmtInt(bandsInfo.priceVolume) + ' 件'));
      }
      sec.appendChild(sh);

      if (!bandsInfo.publish) {
        sec.appendChild(el('div', 'dop-degraded', '暂不公布价格带：' + bandsInfo.reason + ' 须至少 20 个有效价格且正销量父体，并覆盖节点 ≥80%。'));
        return sec;
      }

      // 币种严格声明
      var ccyLine = el('div', 'dop-note-line' + (bandsInfo.medianUSD ? ' dop-note-info' : ' dop-note-warn'));
      if (bandsInfo.medianUSD) {
        ccyLine.textContent = '美国站已确认中位数 ' + fmtUSD(bandsInfo.medianUSD) + '（USD）；阈值 75 / 100 / 150（左闭右开）近似参考 <' +
          fmtUSD(bandsInfo.medianUSD * 0.75) + ' / ' + fmtUSD(bandsInfo.medianUSD * 0.75) + '–<' + fmtUSD(bandsInfo.medianUSD) +
          ' / ' + fmtUSD(bandsInfo.medianUSD) + '–<' + fmtUSD(bandsInfo.medianUSD * 1.5) + ' / ≥' + fmtUSD(bandsInfo.medianUSD * 1.5) +
          '（实际分档按未舍入中位数精确比较）。';
      } else {
        ccyLine.textContent = '非美国站 product_search 价格字段存在币制疑点，仅展示相对中位数指数，不标美元、不跨站换算。';
      }
      sec.appendChild(ccyLine);

      // 图例
      var legend = el('div', 'dop-legend');
      var l1 = el('span', 'dop-leg-item'); l1.appendChild(el('span', 'dop-swatch dop-fill-n')); l1.appendChild(document.createTextNode('条目数占比'));
      var l2 = el('span', 'dop-leg-item'); l2.appendChild(el('span', 'dop-swatch dop-fill-u')); l2.appendChild(document.createTextNode('销量占比'));
      var l3 = el('span', 'dop-leg-item'); l3.appendChild(el('span', 'dop-swatch dop-swatch-own')); l3.appendChild(document.createTextNode('含 NOVOO 有效样本'));
      legend.appendChild(l1); legend.appendChild(l2); legend.appendChild(l3);
      sec.appendChild(legend);

      var list = el('div', 'dop-bar-list');
      bandsInfo.bands.forEach(function (b) {
        var hasOwn = b.ownN > 0 || b.ownUnits > 0;
        var ownBadge = el('span', 'dop-own-tag ' + (hasOwn ? 'dop-own-hit' : 'dop-own-miss'),
          hasOwn ? ('NOVOO ' + b.ownN + '款 / ' + fmtInt(b.ownUnits) + '件') : '未见于本带有效样本'
        );
        var row = makeDualBarRow(
          b.label,
          fmtInt(b.n) + '款 · ' + fmtInt(b.units) + '件',
          b.nPct,
          b.unitsPct,
          ownBadge
        );
        if (hasOwn) row.className += ' dop-bar-row-own';
        list.appendChild(row);
      });
      sec.appendChild(list);
      sec.appendChild(el('p', 'dop-caveat', '仅反映当前有效样本挂牌价与月销量分布，不做价格弹性或因果外推；“未见于本带有效样本”不等于没有销售。占比四舍五入展示，四档合计可能存在轻微尾差。'));
      return sec;
    }

    function renderSignalsSection(rec) {
      var sec = el('section', 'dop-sec');
      sec.setAttribute('aria-label', '功能与设计线索');
      var sh = el('div', 'dop-sec-head');
      sh.appendChild(el('h3', 'dop-sec-title', '功能与设计线索（词例）'));
      if (signalsInfo.publish) {
        sh.appendChild(el('span', 'dop-denom', '正销量样本 ' + fmtInt(signalsInfo.unitsN) + ' 款 / ' + fmtInt(signalsInfo.positiveVolume) + ' 件'));
      }
      sec.appendChild(sh);

      if (!signalsInfo.publish) {
        sec.appendChild(el('div', 'dop-degraded', '暂不公布功能线索：' + signalsInfo.reason));
        return sec;
      }

      sec.appendChild(el('div', 'dop-note-line dop-note-warn', '来自公开标题或副标题词例，不同信号可重叠（不可求和），非已验证规格、用户需求或转化率；可能含词内误触、否定表述、配件功率或截断丢片段，请核对原页后再用于选型。'));

      var list = el('div', 'dop-bar-list');
      signalsInfo.signals.forEach(function (s) {
        var card = el('div', 'dop-sig-card');
        var badgeWrap = null;
        if (s.proofCheck.warningKind || s.smallSample) {
          badgeWrap = el('span', 'dop-badge-group');
          if (s.proofCheck.warningKind === 'suspect') badgeWrap.appendChild(el('span', 'dop-own-tag dop-tag-suspect', '疑似错配'));
          else if (s.proofCheck.warningKind === 'composite') badgeWrap.appendChild(el('span', 'dop-own-tag dop-tag-caution', '组合标签'));
          else if (s.proofCheck.warningKind === 'caution') badgeWrap.appendChild(el('span', 'dop-own-tag dop-tag-small', '证据待核'));
          else if (s.proofCheck.warningKind === 'truncated' || s.proofCheck.warningKind === 'missing') badgeWrap.appendChild(el('span', 'dop-own-tag dop-own-miss', '请核对原页'));
          if (s.smallSample) badgeWrap.appendChild(el('span', 'dop-own-tag dop-tag-small', '小样本'));
        }
        var row = makeDualBarRow(
          s.label,
          fmtInt(s.n) + '款 · ' + fmtInt(s.units) + '件',
          s.nPct,
          s.unitsPct,
          badgeWrap
        );
        card.appendChild(row);

        var isOpen = state.openProofIdx === s.idx;
        var toggle = el('button', 'dop-proof-btn', isOpen ? '收起示例证据' : '核对示例：' + (s.proof ? (s.proof.brand || '未列品牌') + ' / ' + s.proof.asin : '无'));
        toggle.type = 'button';
        toggle.setAttribute('data-dop-act', 'toggle-proof');
        toggle.setAttribute('data-dop-idx', String(s.idx));
        toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        toggle.addEventListener('click', function () {
          state.openProofIdx = state.openProofIdx === s.idx ? null : s.idx;
          rerenderAndFocus('toggle-proof', s.idx);
        });
        card.appendChild(toggle);

        if (isOpen && s.proof) {
          var box = el('div', 'dop-proof-box');
          box.setAttribute('data-dop-panel', 'proof');
          box.setAttribute('data-dop-idx', String(s.idx));
          var metaLine = el('div', 'dop-proof-meta');
          metaLine.appendChild(el('span', '', '品牌：' + (s.proof.brand || '未列')));
          metaLine.appendChild(el('span', '', 'ASIN：' + (s.proof.asin || '—')));
          metaLine.appendChild(el('span', '', '匹配词：' + (s.proof.match || '—')));
          box.appendChild(metaLine);

          var titleP = el('p', 'dop-proof-title');
          appendHighlightedTitle(titleP, s.proof.title, s.proof.match);
          box.appendChild(titleP);

          if (s.proofCheck.warning) {
            box.appendChild(el('div', 'dop-proof-warn ' + (s.proofCheck.warningKind === 'suspect' ? 'dop-proof-warn-strong' : ''), s.proofCheck.warning));
          }

          var safeUrl = buildAmazonUrl(rec.site, s.proof.asin);
          if (safeUrl) {
            var a = el('a', 'dop-ext-link', '在 Amazon ' + (SITE_NAMES[rec.site] || rec.site) + ' 核对原页 ↗');
            a.href = safeUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            box.appendChild(a);
          }
          card.appendChild(box);
        }
        list.appendChild(card);
      });
      sec.appendChild(list);
      return sec;
    }

    function renderRecentSection() {
      var sec = el('section', 'dop-sec');
      sec.setAttribute('aria-label', '上新时效');
      var sh = el('div', 'dop-sec-head');
      sh.appendChild(el('h3', 'dop-sec-title', '上新时效（<180 天）'));
      if (recentInfo.publish) {
        sh.appendChild(el('span', 'dop-denom', '有效上架日样本 ' + fmtInt(recentInfo.known) + ' 款 / ' + fmtInt(recentInfo.knownUnits) + ' 件'));
      }
      sec.appendChild(sh);

      if (!recentInfo.publish) {
        sec.appendChild(el('div', 'dop-degraded', recentInfo.reason));
        return sec;
      }

      var wrap = el('div', 'dop-recent-grid');
      function recBlock(k, main, sub, pctVal, cls) {
        var d = el('div', 'dop-recent-card');
        d.appendChild(el('div', 'dop-recent-k', k));
        d.appendChild(el('div', 'dop-recent-v', main));
        d.appendChild(makeSvgRecentBar(pctVal, cls, k + ' ' + main));
        d.appendChild(el('div', 'dop-recent-s', sub));
        return d;
      }
      wrap.appendChild(recBlock(
        '新品款数占比',
        fmtPct(recentInfo.nPct),
        fmtInt(recentInfo.n) + ' / ' + fmtInt(recentInfo.known) + ' 款（覆盖 ' + fmtPct(recentInfo.coverage) + '）',
        recentInfo.nPct,
        'dop-svg-fill-n'
      ));
      wrap.appendChild(recBlock(
        '新品销量占比',
        recentInfo.unitsPct === null ? '不适用' : fmtPct(recentInfo.unitsPct),
        fmtInt(recentInfo.units) + ' / ' + fmtInt(recentInfo.knownUnits) + ' 件（相对 ' + (ctx.asOf || '批次日') + '）',
        recentInfo.unitsPct === null ? 0 : recentInfo.unitsPct,
        'dop-svg-fill-u'
      ));
      sec.appendChild(wrap);
      if (recentInfo.n === 0) {
        sec.appendChild(el('p', 'dop-caveat', '当前有效上架日样本内未见不足 180 天新品；不代表市场没有新品或存在空白机会。'));
      }
      sec.appendChild(el('p', 'dop-caveat', dateBasis(ctx.record) + '选型前请抽样核对原页。'));
      return sec;
    }

    function renderChecklistSection() {
      var sec = el('section', 'dop-sec');
      sec.setAttribute('aria-label', '可执行验证清单');
      var sh = el('div', 'dop-sec-head');
      sh.appendChild(el('h3', 'dop-sec-title', '可执行验证清单（' + checklist.length + ' 项）'));
      var btn = el('button', 'dop-btn dop-btn-sm', state.checklistOpen ? '收起验证清单' : '展开验证清单');
      btn.type = 'button';
      btn.setAttribute('data-dop-act', 'toggle-checklist');
      btn.setAttribute('aria-expanded', state.checklistOpen ? 'true' : 'false');
      btn.addEventListener('click', function () {
        state.checklistOpen = !state.checklistOpen;
        rerenderAndFocus('toggle-checklist');
      });
      sh.appendChild(btn);
      sec.appendChild(sh);

      if (!state.checklistOpen) {
        sec.appendChild(el('p', 'dop-caveat', '按需展开：已区分【线索】【补证】与【待实测】，勾选项仅存本页内存并随「导出建议 MD」带出。'));
        return sec;
      }

      var ul = el('div', 'dop-check-list');
      ul.setAttribute('data-dop-panel', 'checklist');
      checklist.forEach(function (it) {
        var row = el('label', 'dop-check-item');
        var cb = el('input', 'dop-cb');
        cb.type = 'checkbox';
        cb.checked = !!state.checkedMap[it.id];
        cb.setAttribute('data-dop-check', it.id);
        cb.addEventListener('change', function () {
          state.checkedMap[it.id] = cb.checked;
          saveOppChecked();
        });
        row.appendChild(cb);

        var body = el('span', 'dop-check-body');
        var tagCls = it.tag === '待实测' ? 'dop-pill-verify' : it.tag === '补证' ? 'dop-pill-warn' : 'dop-pill-clue';
        body.appendChild(el('span', 'dop-pill ' + tagCls, it.deptZh));
        body.appendChild(document.createTextNode(' ' + it.text));
        row.appendChild(body);
        ul.appendChild(row);
      });
      sec.appendChild(ul);
      return sec;
    }

    function render() {
      if (state.destroyed) return;
      while (root.firstChild) root.removeChild(root.firstChild);

      var wrap = el('div', 'dop-wrap');
      wrap.appendChild(renderHeader(ctx.record, ctx.market));
      wrap.appendChild(renderMetaStrip(ctx.record, ctx.market));
      wrap.appendChild(el('div', 'dop-scope-line', '本节点仅代表分页检索去重后的有效父体样本，并非全站所有在售商品；不同模块分母各自独立。'));

      if (state.notice) {
        var alertEl = el('div', 'dop-alert ' + (state.notice.kind === 'ok' ? 'dop-alert-ok' : 'dop-alert-err'), state.notice.text);
        alertEl.setAttribute('role', state.notice.kind === 'err' ? 'alert' : 'status');
        alertEl.setAttribute('aria-live', 'polite');
        wrap.appendChild(alertEl);
      }

      if (state.marketOpen && ctx.market) {
        wrap.appendChild(renderMarketDrawer(ctx.market));
      }

      var grid = el('div', 'dop-main-grid');
      grid.appendChild(renderBandsSection(ctx.record));
      grid.appendChild(renderSignalsSection(ctx.record));
      wrap.appendChild(grid);
      wrap.appendChild(renderRecentSection());
      wrap.appendChild(renderChecklistSection());

      root.appendChild(wrap);
    }

    function destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      root.removeEventListener('keydown', onKeyDown);
      state.checkedMap = Object.create(null);
    }

    render();

    var api = {
      ok: true,
      empty: false,
      site: ctx.record.site,
      id: ctx.nodeId,
      getState: function () {
        return {
          page: ctx.page,
          site: ctx.record.site,
          id: ctx.nodeId,
          bandsPublished: bandsInfo.publish,
          signalsPublished: signalsInfo.publish,
          recentPublished: recentInfo.publish,
          medianUSD: bandsInfo.publish ? bandsInfo.medianUSD : null,
          checkedIds: Object.keys(state.checkedMap).filter(function (k) { return state.checkedMap[k]; })
        };
      },
      destroy: destroy
    };
    setInstance(root, api);
    return api;
  }

  global.DNSOpportunity = Object.freeze({
    mount: mount,
    unmount: unmount
  });
})(typeof window === 'undefined' ? {} : window);
