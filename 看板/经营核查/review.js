/* 看板/经营核查/review.js
 * DNS 五部门「经营核查」模块（独立作用域、纯离线、零联网、零假数据、不自动挂载）
 * 挂载契约：window.DNSReview.mount(root, { page, data })
 *   - root: 当前部门导读下方插入的空容器元素
 *   - page: 'index' | 'marketing' | 'product' | 'design' | 'hr'
 *   - data: 真实 DDATA（支持含或不含 _analytics / _hrTalent / TOPS）
 * 设计来源：吸收小红书高门槛调研有效结论（HQ-01~04、SEC-01~02、XHS-01/05/06）与 M1~M8 反伪因果标准：
 *   - 聚焦：变化 / 依据明细（含直跳证据卡）/ 反证条件(stop_if) / 责任角色 / 下一步核查
 *   - 严守：冲突、过期、留值、冻结或无证据时停止给出方向建议；无内部订单/库存/利润时绝不输出补货量或收益
 *   - 安全：纯 DOM API（textContent）防 XSS；无 fetch/XMLHttpRequest/外链；无字面关闭脚本标签
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var VALID_PAGES = { index: 1, marketing: 1, product: 1, design: 1, hr: 1 };
  var PAGE_META = {
    index: { label: '战略主看板', file: 'index.html', roleFocus: '战略 / 采购 / 关务 / 经营分析' },
    marketing: { label: '市场部看板', file: 'marketing.html', roleFocus: '市场情报 / 销售运营 / 渠道研究' },
    product: { label: '产品部看板', file: 'product.html', roleFocus: '产品经理 / 品类企划 / 质量工程' },
    design: { label: '设计部看板', file: 'design.html', roleFocus: '工业设计 / 结构热设计 / 体验研究' },
    hr: { label: '人力部看板', file: 'hr.html', roleFocus: '招聘分析 / 组织研究 / 薪酬对标' }
  };
  var FROZEN_PIDS = {
    P275: 1, P276: 1, P277: 1, P278: 1, P279: 1, P280: 1,
    P281: 1, P282: 1, P283: 1, P284: 1, P285: 1
  };
  var STATUS_LABEL = {
    todo: '待核查',
    done: '已核查',
    hold: '暂缓阻塞'
  };
  var TONE_META = {
    stop: { label: '停给方向', cls: 'tone-stop', seg: 'seg-stop' },
    caution: { label: '审慎核查', cls: 'tone-caution', seg: 'seg-caution' },
    audit: { label: '口径核对', cls: 'tone-audit', seg: 'seg-audit' },
    ready: { label: '可作核查基线', cls: 'tone-ready', seg: 'seg-ready' }
  };
  var STORAGE_PREFIX = 'dns.review.state.v1:';
  var MEM_STORE = Object.create(null);
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null;

  /* ==================== 基础工具（零外部依赖、防 XSS） ==================== */
  function isObj(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function isArr(v) {
    return Array.isArray(v);
  }
  function isFiniteNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }
  function normPage(page) {
    var p = String(page || '').trim().toLowerCase();
    if (p === 'strategy') return 'index';
    return VALID_PAGES[p] ? p : '';
  }
  function fmtNum(v, dec) {
    if (!isFiniteNum(v)) return '—';
    var d = typeof dec === 'number' ? dec : (Math.abs(v) >= 1000 ? 0 : 2);
    return v.toFixed(d);
  }
  function fmtPct(v, dec) {
    if (!isFiniteNum(v)) return '—';
    var d = typeof dec === 'number' ? dec : 2;
    return (v > 0 ? '+' : '') + v.toFixed(d) + '%';
  }
  function fmtPlainPct(v, dec) {
    if (!isFiniteNum(v)) return '—';
    var d = typeof dec === 'number' ? dec : 1;
    return v.toFixed(d) + '%';
  }
  function daysBetween(startIso, endIso) {
    var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startIso || ''));
    var b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(endIso || ''));
    if (!a || !b) return null;
    var t1 = Date.UTC(+a[1], +a[2] - 1, +a[3]);
    var t2 = Date.UTC(+b[1], +b[2] - 1, +b[3]);
    return Math.round((t2 - t1) / 86400000);
  }

  /* ==================== 本地持久化（sandbox/file:// 安全降级内存，跨发版稳定键） ==================== */
  var FORBIDDEN_STORE_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  function isSafeKey(k) {
    return typeof k === 'string' && k.length > 0 && k.length <= 120 && !FORBIDDEN_STORE_KEYS[k];
  }
  function cleanReviewItems(raw) {
    var out = {};
    if (!isObj(raw)) return out;
    Object.keys(raw).forEach(function (k) {
      if (k === '_meta' || !isSafeKey(k)) return;
      var rec = raw[k];
      if (!isObj(rec)) return;
      var status = STATUS_LABEL[rec.status] ? rec.status : 'todo';
      var note = typeof rec.note === 'string' ? rec.note.slice(0, 2000) : '';
      out[k] = { status: status, note: note };
    });
    return out;
  }
  function readStore(key) {
    try {
      if (global.localStorage) {
        var raw = global.localStorage.getItem(STORAGE_PREFIX + key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (isObj(parsed)) return parsed;
        }
      }
    } catch (_) { /* ignore storage errors in private/sandbox contexts */ }
    return isObj(MEM_STORE[key]) ? MEM_STORE[key] : {};
  }
  function writeStore(key, obj) {
    MEM_STORE[key] = obj;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(obj));
      }
    } catch (_) { /* ignore quota/security errors */ }
  }
  function loadStableReviewStore(page, snap) {
    var stableKey = 'stable:' + page;
    var cur = readStore(stableKey);
    var items = cleanReviewItems(cur);
    var meta = isObj(cur._meta) ? cur._meta : null;
    var migratedFrom = '';
    if (!Object.keys(items).length) {
      var legacyKey = (snap.build_id || snap.as_of || 'default') + ':' + page;
      var candKeys = [];
      try {
        if (global.localStorage) {
          for (var i = 0; i < global.localStorage.length; i++) {
            var lk = global.localStorage.key(i);
            if (lk && lk.indexOf(STORAGE_PREFIX) === 0 && lk.slice(-(':' + page).length) === ':' + page) {
              var shortK = lk.slice(STORAGE_PREFIX.length);
              if (shortK !== stableKey && shortK.indexOf('stable:') !== 0) candKeys.push(shortK);
            }
          }
        }
      } catch (_) { /* ignore */ }
      if (candKeys.indexOf(legacyKey) < 0) candKeys.push(legacyKey);
      candKeys.sort().reverse();
      for (var j = 0; j < candKeys.length; j++) {
        var leg = readStore(candKeys[j]);
        var legItems = cleanReviewItems(leg);
        if (Object.keys(legItems).length) {
          items = legItems;
          migratedFrom = candKeys[j].split(':')[0];
          meta = { last_build_id: migratedFrom, last_as_of: '', updated_at: new Date().toISOString() };
          var merged = Object.assign({ _meta: meta }, items);
          writeStore(stableKey, merged);
          break;
        }
      }
    }
    var prevBuild = meta && typeof meta.last_build_id === 'string' ? meta.last_build_id : '';
    var baselineChanged = !!(prevBuild && snap.build_id && prevBuild !== snap.build_id);
    return {
      key: stableKey,
      items: items,
      meta: meta || { last_build_id: snap.build_id || '', last_as_of: snap.as_of || '', updated_at: '' },
      prevBuild: prevBuild,
      baselineChanged: baselineChanged,
      migratedFrom: migratedFrom
    };
  }

  /* ==================== 真实 DDATA 与 _analytics 资格解析 ==================== */
  function getSnapshot(data) {
    var snap = isObj(data) && isObj(data._snapshot) ? data._snapshot : {};
    return {
      build_id: typeof snap.build_id === 'string' ? snap.build_id : '',
      as_of: typeof snap.as_of === 'string' ? snap.as_of : '',
      gate_level: typeof snap.gate_level === 'string' ? snap.gate_level : '',
      counts: isObj(snap.counts) ? snap.counts : {},
      degraded: isObj(snap.degraded_summary) ? snap.degraded_summary : {}
    };
  }
  function getFresh(data, pid) {
    if (!isObj(data) || !isObj(data._freshness)) return null;
    return isObj(data._freshness[pid]) ? data._freshness[pid] : null;
  }
  function getMetric(data, id) {
    if (!isObj(data) || !isObj(data._analytics) || !isObj(data._analytics.metrics)) return null;
    return isObj(data._analytics.metrics[id]) ? data._analytics.metrics[id] : null;
  }
  function getEvents(data) {
    if (!isObj(data) || !isObj(data._analytics) || !isArr(data._analytics.events)) return [];
    return data._analytics.events;
  }
  function getHealth(data) {
    if (!isObj(data) || !isObj(data._analytics) || !isObj(data._analytics.health_summary)) return null;
    return data._analytics.health_summary;
  }
  function getTops(pid) {
    if (typeof TOPS !== 'undefined' && isObj(TOPS) && isObj(TOPS[pid])) return TOPS[pid];
    if (isObj(global.TOPS) && isObj(global.TOPS[pid])) return global.TOPS[pid];
    return null;
  }
  function getHrTalent(data) {
    if (isObj(data) && isObj(data._hrTalent)) return data._hrTalent;
    return null;
  }

  function isFrozenPid(data, pid) {
    if (FROZEN_PIDS[pid]) return true;
    var f = getFresh(data, pid);
    if (!f) return false;
    if (f.frozen === true || f.onboarding_not_approved === true) return true;
    if (isArr(f.degraded_reasons) && f.degraded_reasons.indexOf('onboarding_not_approved') >= 0) return true;
    return false;
  }

  function pidStatus(data, pid) {
    var f = getFresh(data, pid);
    var frozen = isFrozenPid(data, pid);
    if (frozen) {
      return {
        pid: pid, status: 'frozen', label: '硬冻结', bad: true, stop: true,
        retained: false, collect: 'frozen', verify: 'not_checked',
        ageText: '未批准接入', period: '—', reasons: ['onboarding_not_approved']
      };
    }
    if (!f) {
      return {
        pid: pid, status: 'missing', label: '缺状态记录', bad: true, stop: true,
        retained: false, collect: 'unknown', verify: 'not_checked',
        ageText: '—', period: '—', reasons: ['freshness_missing']
      };
    }
    var st = String(f.freshness_status || 'unknown');
    var reasons = isArr(f.degraded_reasons) ? f.degraded_reasons.slice() : [];
    var retained = f.retained_previous === true;
    var failed = f.collect_status === 'failed';
    var bad = st !== 'fresh' || retained || failed || reasons.length > 0;
    var stop = st === 'stale' || st === 'unknown' || failed ||
      reasons.indexOf('future_period_date') >= 0 ||
      reasons.indexOf('period_after_collection') >= 0 ||
      reasons.indexOf('value_suspect') >= 0 ||
      reasons.indexOf('clock_unknown') >= 0;
    var parts = [];
    if (st === 'stale') parts.push('过期');
    else if (st === 'unknown') parts.push('状态未知');
    else if (st === 'static') parts.push('静态');
    else if (st === 'exempt') parts.push('豁免/未上板');
    else parts.push('鲜活');
    if (retained) parts.push('留旧值');
    if (failed) parts.push('采集失败');
    if (reasons.indexOf('future_period_date') >= 0) parts.push('未来日期');
    if (reasons.indexOf('period_after_collection') >= 0) parts.push('期末晚于采集日');
    if (reasons.indexOf('value_suspect') >= 0) parts.push('数值存疑');
    if (reasons.indexOf('collection_stale') >= 0) parts.push('采集超期');
    var ageText = (isFiniteNum(f.age_days) ? f.age_days + '天' : '—') +
      (isFiniteNum(f.sla_days) ? '/' + f.sla_days + '天' : '');
    return {
      pid: pid,
      status: st,
      label: parts.join('·'),
      bad: bad,
      stop: stop,
      retained: retained,
      failed: failed,
      collect: String(f.collect_status || 'unknown'),
      verify: String(f.verification_status || 'not_checked'),
      ageText: ageText,
      period: String(f.period_date || '—'),
      reasons: reasons
    };
  }

  function evFromMetric(data, id, fallbackLabel, targetMid, targetPage) {
    var m = getMetric(data, id);
    if (!m) {
      return {
        id: id,
        label: fallbackLabel || id,
        valueText: '缺失（当前包无此指标）',
        meta: '质量：missing · 无法核验',
        bad: true,
        mid: targetMid || '',
        page: targetPage || '',
        pid: ''
      };
    }
    var valText = isFiniteNum(m.value) ? fmtNum(m.value, Math.abs(m.value) >= 1000 ? 0 : 2) + (m.unit ? ' ' + m.unit : '') : '—（阻断/缺值）';
    var qf = m.quality_flag || 'unknown';
    var metaParts = ['质量:' + qf];
    if (m.is_diagnostic_only) metaParts.push('仅诊断');
    if (m.as_of) metaParts.push('观测:' + m.as_of);
    if (isFiniteNum(m.sample_n)) metaParts.push('n=' + m.sample_n);
    if (isArr(m.data_gaps) && m.data_gaps.length) metaParts.push('缺口:' + m.data_gaps.slice(0, 2).join(';'));
    var bad = qf === 'blocked' || qf === 'insufficient' || !isFiniteNum(m.value);
    return {
      id: id,
      label: m.label || fallbackLabel || id,
      valueText: valText,
      meta: metaParts.join(' · '),
      limitations: isArr(m.limitations) ? m.limitations : [],
      bad: bad,
      mid: (isArr(m.mids) && m.mids[0]) || targetMid || '',
      pid: (isArr(m.pids) && m.pids[0]) || '',
      page: targetPage || ''
    };
  }

  function evFromPid(data, pid, label, targetMid, targetPage) {
    var ps = pidStatus(data, pid);
    var series = isObj(data) && isObj(data[pid]) ? data[pid] : null;
    var valText = '无序列';
    if (series && isArr(series.rows) && series.rows.length) {
      var last = series.rows[series.rows.length - 1];
      if (isArr(last)) {
        valText = last[0] + ' · ' + (isFiniteNum(last[1]) ? fmtNum(last[1], Math.abs(last[1]) >= 1000 ? 0 : 2) : String(last[1] == null ? '—' : last[1]));
      } else {
        valText = '记录 ' + series.rows.length + ' 条';
      }
    } else if (ps.status === 'frozen') {
      valText = '已冻结（未批准接入）';
    }
    var metaParts = [ps.label, '龄期:' + ps.ageText, '核验:' + ps.verify];
    if (ps.reasons.length) metaParts.push('原因:' + ps.reasons.join('/'));
    return {
      id: pid + (targetMid ? ' / ' + targetMid : ''),
      label: label,
      valueText: valText,
      meta: metaParts.join(' · '),
      bad: ps.bad,
      mid: targetMid || '',
      pid: pid,
      page: targetPage || ''
    };
  }

  function reasonBadges(list) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t && !seen[t]) { seen[t] = 1; out.push(t); }
    }
    return out;
  }

  function hasLiveData(data) {
    if (!isObj(data)) return false;
    var keys = Object.keys(data);
    return keys.length > 0 && (isObj(data._snapshot) || isObj(data._freshness) || isObj(data._analytics) || keys.some(function (k) { return /^P\d+$/.test(k); }));
  }

  function seriesStats(data, pid) {
    var s = isObj(data) && isObj(data[pid]) ? data[pid] : null;
    if (!s || !isArr(s.rows) || !s.rows.length) return null;
    var cols = isArr(s.cols) ? s.cols : [];
    var last = s.rows[s.rows.length - 1];
    return { cols: cols, rows: s.rows, last: last, count: s.rows.length };
  }

  /* ==================== 五部门经营核查规则构建器（全部基于真实数据动态计算） ==================== */
  function buildStrategyItems(data, snap) {
    var items = [];

    // 1) 美国制造业 PMI 与宏观剪刀差：若阻断/留值则硬停给方向
    var p1 = pidStatus(data, 'P1');
    var a01 = getMetric(data, 'A01.P1.H60');
    var a03cn = getMetric(data, 'A03.CN.spread');
    var a04sp = getMetric(data, 'A04.spread');
    var p1Blocked = !a01 || a01.quality_flag === 'blocked' || p1.stop;
    items.push({
      id: 'str-macro-pmi',
      tone: p1Blocked ? 'stop' : 'audit',
      tags: reasonBadges([p1Blocked ? '阻断/留值' : '待核验', '禁跨频加总']),
      owner: '战略研究 / 经营分析',
      title: p1Blocked ? '美国制造业 PMI 存在时钟/留值阻断：停止景气方向判定' : '核查宏观景气与制造—零售增速差口径',
      summary: (p1Blocked ? 'P1 状态为「' + p1.label + '」，A01 分位已阻断；仅列中国 PPI-CPI 差 ' + (a03cn && isFiniteNum(a03cn.value) ? fmtNum(a03cn.value, 1) + ' pp' : '—') + ' 与制造—零售差 ' + (a04sp && isFiniteNum(a04sp.value) ? fmtNum(a04sp.value, 1) + ' pp' : '—') + ' 作背景核对。' : '核对美国制造业 PMI 与中美价格差是否同口径、同期可比。'),
      change: [
        '美国制造业 PMI（P1 / M002）：' + p1.label + '，A01.P1.H60 质量=' + (a01 ? a01.quality_flag : 'missing') + '。',
        '中国 PPI-CPI 同比差（A03.CN.spread）：' + (a03cn && isFiniteNum(a03cn.value) ? fmtNum(a03cn.value, 1) + ' pp（' + (a03cn.as_of || '—') + '，' + a03cn.quality_flag + '）' : '缺失') + '。',
        '电子制造与通讯零售同比差（A04.spread）：' + (a04sp && isFiniteNum(a04sp.value) ? fmtNum(a04sp.value, 1) + ' pp（' + (a04sp.as_of || '—') + '，' + a04sp.quality_flag + '）' : '缺失') + '。'
      ].join(' '),
      evidence: [
        evFromPid(data, 'P1', '美国制造业 PMI (ISM)', 'M002', 'index'),
        evFromMetric(data, 'A01.P1.H60', '美国制造业 PMI 历史百分位', 'M002', 'index'),
        evFromMetric(data, 'A03.CN.spread', '中国 PPI-CPI 同比差', 'M004', 'index'),
        evFromMetric(data, 'A04.spread', '电子制造与通讯零售增速差', 'M011', 'index')
      ],
      stopIf: 'P1 未解除留值或未核实真实发布日（非未来日期）前，停止引用 PMI 作需求扩张/收缩结论；不同统计口径与月/季频率不得强行加总。',
      nextAction: '先核查 ISM 原文发布日与采集时间戳；确认中国制造与零售增速差的分母口径后，再决定是否纳入月度经营会背景页。',
      jumps: [
        { label: 'M002 · PMI', mid: 'M002', pid: 'P1', page: 'index' },
        { label: 'M004 · 中国PPI', mid: 'M004', pid: 'P6', page: 'index' },
        { label: 'M011 · 电子制造', mid: 'M011', pid: 'P7', page: 'index' }
      ]
    });

    // 2) 铜价低分位 vs 汇率折算与短期反弹（反直觉核查）
    var p26 = pidStatus(data, 'P26');
    var p27 = pidStatus(data, 'P27');
    var a06lme = getMetric(data, 'A06.P26.H252');
    var a06sh = getMetric(data, 'A06.P27.H252');
    var a08 = getMetric(data, 'A08.return20');
    var a08p = getMetric(data, 'A08.price20');
    var a08fx = getMetric(data, 'A08.fx20');
    var mLme = getMetric(data, 'MOVE.P26.close');
    var mSh = getMetric(data, 'MOVE.P27.close');
    var copperReady = a06lme && a06lme.quality_flag === 'pass' && !p26.stop && !p27.stop;
    items.push({
      id: 'str-copper-fx',
      tone: copperReady ? 'caution' : 'stop',
      tags: reasonBadges([copperReady ? '分位已核' : '源受阻', a08 && a08.quality_flag !== 'pass' ? '折算未核验' : '折算已核', '无内部采购价']),
      owner: '供应链采购 / 财务成本',
      title: '铜价 252 日低位分位 vs 20 日人民币折算上行：勿用单点涨跌定锁价',
      summary: (a06lme && isFiniteNum(a06lme.value) ? '伦铜 252 日分位 ' + fmtPlainPct(a06lme.value) : '伦铜分位缺失') + ' / ' + (a06sh && isFiniteNum(a06sh.value) ? '沪铜分位 ' + fmtPlainPct(a06sh.value) : '沪铜分位缺失') + '，但 20 共同间隔折人民币 ' + (a08 && isFiniteNum(a08.value) ? fmtPct(a08.value) : '—') + '；未接入锁价敞口与合同量，不输出锁价数量。',
      change: [
        '伦铜 P26：252日分位 ' + (a06lme ? fmtPlainPct(a06lme.value) : '—') + '，相邻收盘 ' + (mLme ? fmtPct(mLme.value) : '—') + '；',
        '沪铜 P27：252日分位 ' + (a06sh ? fmtPlainPct(a06sh.value) : '—') + '，相邻收盘 ' + (mSh ? fmtPct(mSh.value) : '—') + '；',
        '外盘折人民币 20 间隔（A08.return20）：' + (a08 ? fmtPct(a08.value) : '—') + '（价格贡献 ' + (a08p && isFiniteNum(a08p.value) ? fmtNum(a08p.value, 2) + ' pp' : '—') + '，汇率贡献 ' + (a08fx && isFiniteNum(a08fx.value) ? fmtNum(a08fx.value, 2) + ' pp' : '—') + '）。'
      ].join(' '),
      evidence: [
        evFromMetric(data, 'A06.P26.H252', '伦铜 252 日历史百分位', 'M019', 'index'),
        evFromMetric(data, 'A06.P27.H252', '沪铜主连 252 日历史百分位', 'M020', 'index'),
        evFromMetric(data, 'A08.return20', '20 共同间隔人民币折算变化', 'M018', 'index'),
        evFromMetric(data, 'MOVE.P27.close', '沪铜主连相邻收盘变化', 'M020', 'index')
      ],
      stopIf: '主连含换月拼接且未核内部用铜库存、供应商报价公式与税费/运费前，禁止把期货分位直接折算为毛利弹性或锁价指令；若 P26/P27 转为留值/超期即停用。',
      nextAction: '由采购将外部铜价折算变化与内部现行供应商结算周期、加工费及在手订单敞口逐笔核对（特别核查 A08 剔除的非合格报价日）。',
      jumps: [
        { label: 'M018 · 汇率', mid: 'M018', pid: 'P21', page: 'index' },
        { label: 'M019 · 伦铜', mid: 'M019', pid: 'P26', page: 'index' },
        { label: 'M020 · 沪铜', mid: 'M020', pid: 'P27', page: 'index' }
      ]
    });

    // 3) 过期/采集失败成本序列拦截（金银、SCFI、塑化）
    var costPids = ['P30', 'P52', 'P37', 'P38', 'P39', 'P40', 'P28'];
    var badCost = costPids.map(function (p) { return pidStatus(data, p); }).filter(function (s) { return s.bad; });
    var costEv = [
      evFromPid(data, 'P37', 'SCFI 集装箱运价', 'M029', 'index'),
      evFromPid(data, 'P39', 'PP 拉丝级价格', 'M026', 'index'),
      evFromPid(data, 'P40', 'PA/PC 工程塑料', 'M027', 'index'),
      evFromPid(data, 'P30', '沪金期货主连', 'M023', 'index'),
      evFromPid(data, 'P52', '沪银期货主连', 'M024', 'index')
    ];
    items.push({
      id: 'str-cost-stale',
      tone: badCost.length ? 'stop' : 'ready',
      tags: reasonBadges([badCost.length ? badCost.length + ' 项降级/留值' : '全部鲜活', '禁出趋势建议']),
      owner: '数据运维 / 供应链物流',
      title: badCost.length ? '运价/塑化/贵金属存在 ' + badCost.length + ' 项超期或失败留值：冻结成本趋势解读' : '运价/塑化/贵金属新鲜度正常',
      summary: badCost.length ? '受影响 P 号：' + badCost.map(function (x) { return x.pid; }).join('、') + '；留值仅作历史存档显示，不可参与环比预警或运费预算测算。' : '核心物流与物料序列均在有效 SLA 内，可继续核对同口径变化。',
      change: badCost.length ? '当前共 ' + badCost.length + '/' + costPids.length + ' 项处于过期、采集失败或数值存疑状态（详见依据明细中的龄期与原因码）。' : '7 项成本/物流监控序列均无留值或超期标记。',
      evidence: costEv,
      stopIf: '任一序列处于 stale / failed / value_suspect / retained_previous 时，停止输出“成本上涨/下降”结论或将其拼入综合成本指数。',
      nextAction: '优先排查采集失败（P28/P39/P40）及长期超期（P37 SCFI、P38 航空货运）的源站可用性；未恢复前在周会仅列“数据缺口待补”。',
      jumps: [
        { label: 'M029 · SCFI', mid: 'M029', pid: 'P37', page: 'index' },
        { label: 'M026 · PP', mid: 'M026', pid: 'P39', page: 'index' },
        { label: 'M027 · PA/PC', mid: 'M027', pid: 'P40', page: 'index' },
        { label: 'M023 · 沪金', mid: 'M023', pid: 'P30', page: 'index' }
      ]
    });

    // 4) 即将到期政策节点：301 豁免（动态从 events 计算距今倒计时）
    var events = getEvents(data);
    var tariffEv = null;
    for (var i = 0; i < events.length; i++) {
      if (events[i] && (events[i].event_id === 'EVT-TARIFF-USTR-20270109' || events[i].category === 'tariff')) {
        if (!snap.as_of || String(events[i].date || '') >= snap.as_of) {
          tariffEv = events[i];
          break;
        }
      }
    }
    var diffDays = tariffEv && snap.as_of ? daysBetween(snap.as_of, tariffEv.date) : null;
    var p17 = pidStatus(data, 'P17');
    items.push({
      id: 'str-tariff-node',
      tone: tariffEv && isFiniteNum(diffDays) && diffDays <= 30 ? 'caution' : 'audit',
      tags: reasonBadges([tariffEv ? '计划节点' : '待补事件', isFiniteNum(diffDays) ? '距观测日 ' + diffDays + ' 天' : '日期未知', '禁预判续期结果']),
      owner: '关务合规 / 北美销售 / 战略',
      title: tariffEv ? (tariffEv.label_short + '（' + tariffEv.date + '）核查：勿提前押注续期结果') : '301 关税与法规节点待核对',
      summary: tariffEv ? tariffEv.summary + '（仅计划日历参考，实际续期或到期须查官方公报，不做概率猜测。）' : '当前数据包未检索到未来关税节点记录，需人工复核 Federal Register。',
      change: tariffEv ? '观测日 ' + (snap.as_of || '—') + ' 距既定节点 ' + tariffEv.date + (isFiniteNum(diffDays) ? ' 为 ' + diffDays + ' 天' : '') + '；关联 M016（P17 当前状态：' + p17.label + '）。' : '未命中未来 tariff 类事件。',
      evidence: [
        {
          id: tariffEv ? tariffEv.event_id : 'EVT-TARIFF-MISSING',
          label: tariffEv ? tariffEv.label_short : '未来关税事件记录',
          valueText: tariffEv ? tariffEv.date + (isFiniteNum(diffDays) ? '（' + diffDays + '天后）' : '') : '无记录',
          meta: tariffEv ? '核验:' + (tariffEv.verification_status || '—') + ' · 来源:' + (tariffEv.source_id || '—') : '待人工补核',
          bad: !tariffEv,
          mid: 'M016', pid: 'P17', page: 'index'
        },
        evFromPid(data, 'P17', '美国 301 关税动态', 'M016', 'index')
      ],
      stopIf: '官方公报未正式发布前，禁止把媒体猜测写成“必然延期”或“必然加税”；禁止对未映射 HS 编码的 SKU 估算税负金额。',
      nextAction: '由关务核对本司在售北美 SKU 的 HS 编码是否在豁免清单内，并在节点当日复查官方 Federal Register 更新，结果回填留档。',
      jumps: [
        { label: 'M016 · 301关税', mid: 'M016', pid: 'P17', page: 'index' }
      ]
    });

    // 5) 同行财务口径核查（防低基数同比错觉 & 禁单季/累计混算）
    var a15m = getMetric(data, 'A15.median');
    var a16m = getMetric(data, 'A16.median');
    var a16p201 = getMetric(data, 'A16.P201.revenue_yoy');
    var a19inv = getMetric(data, 'A19.P211.inventory_days');
    items.push({
      id: 'str-peer-basis',
      tone: 'audit',
      tags: reasonBadges(['口径治理', '防基数错觉', 'DIO分母规范']),
      owner: '经营分析 / 财务 BP',
      title: '同行累计营收与周转天数核查：严防低基数同比与跨期混算',
      summary: '五家同行累计净利率中位数 ' + (a15m && isFiniteNum(a15m.value) ? fmtPlainPct(a15m.value, 2) : '—') + '、营收同比中位数 ' + (a16m && isFiniteNum(a16m.value) ? fmtPct(a16m.value, 2) : '—') + '；单家异常高增速（如奥海 ' + (a16p201 && isFiniteNum(a16p201.value) ? fmtPct(a16p201.value, 1) : '—') + '）须先查同期基数与并表变更。',
      change: '累计业绩期与年报周转天数（如奥海 2025 存货周转 ' + (a19inv && isFiniteNum(a19inv.value) ? fmtNum(a19inv.value, 1) + ' 天' : '—') + '）属于不同报告周期，借鉴小红书 HQ-02 结论必须统一期间天数分母。',
      evidence: [
        evFromMetric(data, 'A15.median', '同行累计净利率中位数', 'M055', 'index'),
        evFromMetric(data, 'A16.median', '同行累计营收同比中位数', 'M055', 'index'),
        evFromMetric(data, 'A16.P201.revenue_yoy', '奥海累计营收同比（离群核查）', 'M064', 'index'),
        evFromMetric(data, 'A19.P211.inventory_days', '奥海年报存货周转天数', 'M065', 'index')
      ],
      stopIf: '禁止拿年初累计期（Q3 YTD）与全年年报周转天数（365 天分母）混比；未接入本司存货与营业成本前，不计算本司 DIO 或资金占用建议。',
      nextAction: '核查奥海等高波动同行上期基数、并表/会计政策变化；若内部未来拟做 DIO 气泡诊断，先与财务统一“平均存货÷营业成本×实际期间天数”口径。',
      jumps: [
        { label: 'M055 · 安克累计', mid: 'M055', pid: 'P205', page: 'index' },
        { label: 'M064 · 奥海累计', mid: 'M064', pid: 'P201', page: 'index' }
      ]
    });

    return items;
  }

  function buildMarketingItems(data) {
    var items = [];

    // 1) Amazon 线材/充电配件榜单留值阻断
    var p66 = pidStatus(data, 'P66');
    var p68 = pidStatus(data, 'P68');
    var a25c = getMetric(data, 'A25.P66.coverage');
    var a25p = getMetric(data, 'A25.P68.coverage');
    var t66 = getTops('P66');
    var t68 = getTops('P68');
    var mktBlocked = p66.bad || p68.bad || !a25c || a25c.quality_flag === 'blocked' || !a25p || a25p.quality_flag === 'blocked';
    var topLine = [];
    if (t66 && isObj(t66.sample_stats)) {
      topLine.push('线材样本 n=' + t66.sample_stats.total + '，中位$' + fmtNum(t66.sample_stats.median_price, 2) + '（安克' + t66.sample_stats.anker_count + '席）');
    }
    if (t68 && isObj(t68.sample_stats)) {
      topLine.push('充电配件样本 n=' + t68.sample_stats.total + '，中位$' + fmtNum(t68.sample_stats.median_price, 2) + '（安克' + t68.sample_stats.anker_count + '席）');
    }
    items.push({
      id: 'mkt-amazon-retained',
      tone: mktBlocked ? 'stop' : 'caution',
      tags: reasonBadges([mktBlocked ? '采集失败·留旧值' : '已鲜活', '排名≠销量', '禁作调价预测']),
      owner: '渠道运营 / 市场定价',
      title: mktBlocked ? 'Amazon 双榜（P66/P68）处于留值或覆盖阻断：停止价格趋势与调价建议' : '核查 Amazon 双榜固定样本与换榜干扰',
      summary: (topLine.length ? '当前仅留存历史样本（' + topLine.join('；') + '）；' : '当前无可用 TOP30 样本统计；') + 'A25 覆盖对比阻断期间，绝不把榜内均价变化当价格战信号。',
      change: 'P66 状态：' + p66.label + '（' + p66.ageText + '）；P68 状态：' + p68.label + '（' + p68.ageText + '）；A25 覆盖率指标处于 ' + (a25c ? a25c.quality_flag : 'missing') + ' / ' + (a25p ? a25p.quality_flag : 'missing') + '。',
      evidence: [
        evFromPid(data, 'P66', 'Amazon 线材榜 TOP30', 'M047', 'marketing'),
        evFromPid(data, 'P68', 'Amazon 手机充电配件榜 TOP30', 'M048', 'marketing'),
        evFromMetric(data, 'A25.P66.coverage', '线材榜价格覆盖审计', 'M052', 'marketing'),
        evFromMetric(data, 'A25.P68.coverage', '充电配件榜价格覆盖审计', 'M052', 'marketing')
      ],
      stopIf: 'P66/P68 任一处于 failed / retained_previous 或 A25 blocked 时，禁止输出“均价下跌/品牌抢席位”结论；严禁将多件装换榜混同为同款降价。',
      nextAction: '先排查 Amazon 采集失败原因并补回新快照；恢复后仅用「同 ASIN、同规格、同包装数」计算周度价格变化中位数（促销期单列）。',
      jumps: [
        { label: 'M047 · 线材榜', mid: 'M047', pid: 'P66', page: 'marketing' },
        { label: 'M048 · 充电榜', mid: 'M048', pid: 'P68', page: 'marketing' },
        { label: 'M052 · 价格带', mid: 'M052', pid: 'P66', page: 'marketing' }
      ]
    });

    // 2) 同行公告汇总阻断与“0 条≠无事件”
    var a22 = getMetric(data, 'A22.count');
    var p78 = pidStatus(data, 'P78');
    var a22jh = getMetric(data, 'A22.P232.count');
    var a22oh = getMetric(data, 'A22.P231.count');
    var annBlocked = !a22 || a22.quality_flag === 'blocked' || p78.bad;
    items.push({
      id: 'mkt-peer-notices',
      tone: annBlocked ? 'stop' : 'audit',
      tags: reasonBadges([annBlocked ? '汇总阻断' : '已对齐', '0条≠无事件']),
      owner: '市场情报 / 竞品跟踪',
      title: annBlocked ? '同行近 7 日公告汇总受安克 P78 过期阻断：禁做同行声量排名' : '核对五家同行公告观测窗一致性',
      summary: 'A22.count 质量=' + (a22 ? a22.quality_flag : 'missing') + '；安克 P78 状态「' + p78.label + '」，佳禾最近 7 日 ' + (a22jh && isFiniteNum(a22jh.value) ? a22jh.value + ' 条' : '—') + '（' + (a22jh ? a22jh.as_of : '—') + '），奥海最近窗 ' + (a22oh && isFiniteNum(a22oh.value) ? a22oh.value + ' 条' : '—') + '（' + (a22oh ? a22oh.as_of : '—') + '）。',
      change: '各公司公告截止日不一致，且收录为 0 条仅代表该窗未抓到记录，不可推断同行没有重大动作或停发公告。',
      evidence: [
        evFromMetric(data, 'A22.count', '近七日可核查公告总计', 'M058', 'marketing'),
        evFromPid(data, 'P78', '安克巨潮公告', 'M058', 'marketing'),
        evFromMetric(data, 'A22.P232.count', '佳禾近七日公告数', 'M075', 'marketing'),
        evFromMetric(data, 'A22.P231.count', '奥海近七日公告数', 'M067', 'marketing')
      ],
      stopIf: '五家观测截止日未对齐或汇总状态为 blocked 时，禁止跨公司对比公告频次或做竞品活跃度结论。',
      nextAction: '补拉安克 P78 与奥海 P231 最新公告；对已收录条目标注主题（回购/财报/产能/合规），回到巨潮原 PDF 核对后再同步市场周报。',
      jumps: [
        { label: 'M058 · 安克公告', mid: 'M058', pid: 'P78', page: 'marketing' },
        { label: 'M067 · 奥海公告', mid: 'M067', pid: 'P231', page: 'marketing' },
        { label: 'M075 · 佳禾公告', mid: 'M075', pid: 'P232', page: 'marketing' }
      ]
    });

    // 3) 外部口碑与 Sorftime 冻结边界（诚实留空、禁填假数）
    var frozenSample = ['P275', 'P276', 'P277'].map(function (p) { return pidStatus(data, p); });
    items.push({
      id: 'mkt-frozen-boundaries',
      tone: 'audit',
      tags: reasonBadges(['旧汇总项冻结', '无公司净订单', '禁出补货量']),
      owner: '市场负责人 / 数据治理',
      title: '海外市场已有分站样本，评论与旧汇总项仍待补齐',
      summary: '在“海外市场”按站点和细分类目核对 Sorftime 榜单、分页样本及品牌历史。原汇总项 P275–P285 仍冻结。差评与评论增速（M053/M054）受账号限制。',
      change: '旧汇总项 P275–P277 状态为「' + frozenSample[0].label + '」。非上市品牌目录（M105–M109）仅提供官网线索，不能据此估算实际销量或毛利。',
      evidence: [
        evFromPid(data, 'P275', 'Sorftime 冻结位示例（P275）', '', 'marketing'),
        evFromPid(data, 'P67', '受限/未上板口碑位示例（P67）', 'M053', 'marketing')
      ],
      stopIf: '榜单、分页和品牌历史各有分母。没有同口径订单、退货及广告成本时，不能据此计算企业利润、广告回报或补货量。',
      nextAction: '先选一个站点和细分类目，在“海外市场”核对前五品牌与 NOVOO，再用同款相邻月变化确定需要向销售核实的商品。',
      jumps: [
        { label: 'M053 · 差评词', mid: 'M053', pid: 'P67', page: 'marketing' },
        { label: 'M054 · 评论增速', mid: 'M054', pid: '', page: 'marketing' }
      ]
    });

    return items;
  }

  function buildProductItems(data, snap) {
    var items = [];

    // 1) 终端出货同比全负 vs 配件外推禁忌 + P46 TWS 预测过期拦截
    var a10sh = getMetric(data, 'A10.share');
    var a10p44 = getMetric(data, 'A10.P44.yoy');
    var a10p47 = getMetric(data, 'A10.P47.yoy');
    var a10p48 = getMetric(data, 'A10.P48.yoy');
    var a23p44 = getMetric(data, 'A23.P44.gap');
    var p46 = pidStatus(data, 'P46');
    items.push({
      id: 'prd-terminal-gap',
      tone: p46.bad ? 'stop' : 'caution',
      tags: reasonBadges([p46.bad ? 'TWS预测超期' : '含预测值', '出货≠配件需求', '缺季/未核验']),
      owner: '产品经理 / 品类企划',
      title: '三大终端出货同比转负，且 TWS 预测（P46）已超期：禁止线性外推配件需求',
      summary: 'A10 显示 ' + (a10sh && isFiniteNum(a10sh.value) ? fmtPlainPct(a10sh.value, 0) : '—') + ' 覆盖品类为负（手机 ' + (a10p44 ? fmtPct(a10p44.value, 1) : '—') + ' / 腕戴 ' + (a10p47 ? fmtPct(a10p47.value, 1) : '—') + ' / 平板 ' + (a10p48 ? fmtPct(a10p48.value, 1) : '—') + '）；但 P46 状态「' + p46.label + '」（' + p46.ageText + '），停用其趋势预测。',
      change: 'A10 观测期停留在 ' + (a10p44 ? a10p44.as_of : '—') + '（' + (a10p44 ? a10p44.quality_flag : 'missing') + '），且 A23 披露存在同比/缺季口径差（手机 ' + (a23p44 && isFiniteNum(a23p44.value) ? fmtNum(a23p44.value, 2) + ' pp' : '—') + '）。',
      evidence: [
        evFromMetric(data, 'A10.P44.yoy', '全球手机出货同比', 'M034', 'product'),
        evFromMetric(data, 'A10.P47.yoy', '腕戴设备出货同比', 'M037', 'product'),
        evFromMetric(data, 'A10.P48.yoy', '平板出货同比', 'M039', 'product'),
        evFromPid(data, 'P46', 'TWS 销量同比预测', 'M036', 'product')
      ],
      stopIf: '禁止将整机出货跌幅直接等比例折算为数据线/充电器/耳机配件销量；P46 超期留值期间禁止纳入新品季度量级预测。',
      nextAction: '区分“换机期存量拉长（利于快充/换线刚需）”与“新机出货放缓”两条逻辑，分别用后续拆解新品与零售数据独立交叉核验，同时刷新 P46。',
      jumps: [
        { label: 'M034 · 手机出货', mid: 'M034', pid: 'P44', page: 'product' },
        { label: 'M036 · TWS预测', mid: 'M036', pid: 'P46', page: 'product' },
        { label: 'M037 · 腕戴', mid: 'M037', pid: 'P47', page: 'product' },
        { label: 'M039 · 平板', mid: 'M039', pid: 'P48', page: 'product' }
      ]
    });

    // 2) Qi2 / Qi2.2 无线充认证结构核查（认证数量 ≠ 市场渗透率）
    var q2c = getMetric(data, 'A12.qi2.count');
    var q2b = getMetric(data, 'A12.qi2.base');
    var q2s = getMetric(data, 'A12.qi2.share');
    var q22s = getMetric(data, 'A12.qi22.share');
    var q22chg = getMetric(data, 'A12.qi22.change');
    var cesEv = getEvents(data).find(function (e) { return e && e.event_id === 'EVT-EXH-CES-2027'; });
    var cesDays = cesEv && snap.as_of ? daysBetween(snap.as_of, cesEv.date) : null;
    items.push({
      id: 'prd-qi2-cert',
      tone: 'audit',
      tags: reasonBadges(['子集口径核查', '认证≠渗透率', cesEv && isFiniteNum(cesDays) ? 'CES ' + cesDays + '天后' : '展会节点']),
      owner: '产品规划 / 无线充研发',
      title: 'Qi2 / Qi2.2 认证占比核查：先看分母子集，再看新品规格机会',
      summary: 'Qi2 占全量认证 ' + (q2s ? fmtPlainPct(q2s.value, 1) : '—') + '（' + (q2c ? q2c.value : '—') + '/' + (q2b ? q2b.value : '—') + '），Qi2.2 占 Qi2 子集 ' + (q22s ? fmtPlainPct(q22s.value, 1) : '—') + '（本期 +' + (q22chg && isFiniteNum(q22chg.value) ? q22chg.value : '—') + ' 条）；两占比分母不同，禁止直接相加。',
      change: 'A12 最新快照 ' + (q2s ? q2s.as_of : '—') + '（' + (q2s ? q2s.quality_flag : 'missing') + '），净增绝对值较小（+4 条）；可结合近期 CES 2027（' + (cesEv ? cesEv.date : '待查') + '）观察新协议立项动态。',
      evidence: [
        evFromMetric(data, 'A12.qi2.share', 'Qi2 认证占比（分母=全量）', 'M041', 'product'),
        evFromMetric(data, 'A12.qi22.share', 'Qi2.2 占比（分母=Qi2 子集）', 'M041', 'product'),
        evFromMetric(data, 'A12.qi22.change', 'Qi2.2 认证净增条数', 'M041', 'product'),
        evFromPid(data, 'P56', 'Qi2 磁吸认证原表', 'M041', 'product')
      ],
      stopIf: '认证库占比受旧型号留存及厂商扎堆送测影响，禁止等同终端出货渗透率；无成本/散热实测前不下立项排期定论。',
      nextAction: '核对 +4 条 Qi2.2 新增认证所属品牌与功率档位，同步跟踪 CES 2027 磁吸充新品发布，整理“协议×散热×价格带”候选矩阵。',
      jumps: [
        { label: 'M041 · Qi2认证', mid: 'M041', pid: 'P56', page: 'product' },
        { label: 'M032 · 手机新品', mid: 'M032', pid: '', page: 'product' }
      ]
    });

    // 3) 差评关键词与评论增速（M053/M054）及品类出货缺口（M051）
    items.push({
      id: 'prd-voc-gap',
      tone: 'stop',
      tags: reasonBadges(['缺原始评论', '禁编痛点占比', '均衡抽样前置']),
      owner: '产品经理 / 质量与客服',
      title: '差评与评论增速（M053/M054）尚缺原始语料：禁止臆测产品缺陷并推动改模',
      summary: '借鉴小红书 SEC-01 与高门槛调研：须先按「硬件故障 / 发热充电 / 断连兼容 / 包装物流 / 说明误用 / 售后」分桶并人工回查原文（均衡样本禁直推总体占比）。',
      change: '当前 M053/M054 处于账号受限/待接入态，M051 细分类出货缺口未补；Amazon 双榜 P66/P68 留值（' + pidStatus(data, 'P66').label + ' / ' + pidStatus(data, 'P68').label + '），不可作机会定论。',
      evidence: [
        evFromPid(data, 'P66', 'Amazon 线材榜（样本受限）', 'M047', 'product'),
        evFromPid(data, 'P68', 'Amazon 充电配件榜（样本受限）', 'M048', 'product'),
        evFromPid(data, 'P275', 'Sorftime 细分数据（冻结位）', '', 'product')
      ],
      stopIf: '无 1–3 星原始评论 ID、未排除合并变体制造的假增速、未区分“物流摔坏”与“设计缺陷”前，严禁提交改模或砍 SKU 决议。',
      nextAction: '先准备人工抽检表头（评论 ID / 变体 / 原因桶 / 可复现性 / 人工复核标签），待语料解冻获批后先在 1 个重点品类试跑 10% 人工抽检。',
      jumps: [
        { label: 'M053 · 差评词', mid: 'M053', pid: '', page: 'product' },
        { label: 'M054 · 评论增速', mid: 'M054', pid: '', page: 'product' },
        { label: 'M051 · 出货缺口', mid: 'M051', pid: '', page: 'product' }
      ]
    });

    // 4) 零售背景跨源口径对照（M049 / M050）
    var a05yoy = getMetric(data, 'A05.P69.yoy');
    var a05t3 = getMetric(data, 'A05.P69.three_month');
    var a04ret = getMetric(data, 'A04.retail');
    items.push({
      id: 'prd-retail-bg',
      tone: 'audit',
      tags: reasonBadges(['广义口径', '不可互加', '未核验']),
      owner: '产品企划 / 市场研究',
      title: '中美零售背景数据（M049/M050）属广义口径：仅作需求温差对照',
      summary: '美国电子及家电零售额同比 ' + (a05yoy ? fmtPct(a05yoy.value, 1) : '—') + '（近三月较前三月 ' + (a05t3 ? fmtPct(a05t3.value, 1) : '—') + '），中国通讯器材零售同比变化 ' + (a04ret && isFiniteNum(a04ret.value) ? fmtNum(a04ret.value, 1) + ' pp' : '—') + '；口径与汇率均不同，禁加总。',
      change: '两项均标记 not_checked，涵盖整机与广义家电消费，不直接映射细分 3C 配件动销。',
      evidence: [
        evFromMetric(data, 'A05.P69.yoy', '美国电子家电零售同比', 'M050', 'product'),
        evFromMetric(data, 'A05.P69.three_month', '美国电子家电近3月环比变化', 'M050', 'product'),
        evFromMetric(data, 'A04.retail', '中国通讯零售同比变化', 'M049', 'product')
      ],
      stopIf: '禁止把美国整体家电零售额变动等同为北美亚马逊充电/线材需求增速；不同月季窗口不拼装。',
      nextAction: '产品立项评审仅将此项作为宏观背景一栏，并明确标注“缺内部渠道真实动销与退货率”。',
      jumps: [
        { label: 'M049 · 3C零售', mid: 'M049', pid: 'P71', page: 'product' },
        { label: 'M050 · 美国零售', mid: 'M050', pid: 'P69', page: 'product' }
      ]
    });

    return items;
  }

  function buildDesignItems(data) {
    var items = [];

    // 1) 众筹热榜重复观测与过期阻断（P93/P94，A27 诊断）
    var p93 = pidStatus(data, 'P93');
    var a27d = getMetric(data, 'A27.P93.dates');
    var a27r = getMetric(data, 'A27.P93.rows');
    var a27u = getMetric(data, 'A27.P93.urls');
    var a27rep = getMetric(data, 'A27.P93.repeats');
    items.push({
      id: 'des-crowdfund-diag',
      tone: p93.bad ? 'stop' : 'caution',
      tags: reasonBadges([p93.bad ? '采集失败·留旧值' : '仅诊断', '重复观测高', '众筹≠交付销量']),
      owner: '工业设计 / 前沿形态研究',
      title: 'Kickstarter 众筹榜（P93）已超期且重复观测偏高：禁作形态趋势定量依据',
      summary: 'A27 诊断显示历史 ' + (a27r ? a27r.value : '—') + ' 条有效记录仅含 ' + (a27u ? a27u.value : '—') + ' 个不同项目，其中 ' + (a27rep ? a27rep.value : '—') + ' 条为重复观测；当前状态「' + p93.label + '」（' + p93.ageText + '）。',
      change: '观测仅覆盖 ' + (a27d ? a27d.value : '—') + ' 个日期，且受重复上榜和采样断档影响，不能统计“新形态增长率”。',
      evidence: [
        evFromPid(data, 'P93', 'Kickstarter 科技众筹热门', 'M103', 'design'),
        evFromMetric(data, 'A27.P93.urls', '不同项目链接数（诊断）', 'M103', 'design'),
        evFromMetric(data, 'A27.P93.repeats', '重复观测条数（诊断）', 'M103', 'design')
      ],
      stopIf: '禁止以众筹榜条数直接衡量新形态市场热度，更禁止当作最终量产交付销量或退货表现依据。',
      nextAction: '仅按单项目原文提炼结构/交互亮点并留存拆解截图；待采集恢复后先按“唯一项目 URL”去重再建观察库。',
      jumps: [
        { label: 'M103 · Kickstarter', mid: 'M103', pid: 'P93', page: 'design' },
        { label: 'M104 · 摩点众筹', mid: 'M104', pid: 'P94', page: 'design' }
      ]
    });

    // 2) 材料价格双源覆盖率过低与工程塑料失败（A24 诊断）
    var p31 = pidStatus(data, 'P31');
    var p39 = pidStatus(data, 'P39');
    var p40 = pidStatus(data, 'P40');
    var a24cov = getMetric(data, 'A24.P31.coverage');
    var a24both = getMetric(data, 'A24.P31.both');
    var a24days = getMetric(data, 'A24.P31.days');
    items.push({
      id: 'des-material-coverage',
      tone: (p39.bad || p40.bad) ? 'stop' : 'caution',
      tags: reasonBadges(['双源低覆盖', '无内部BOM', '禁算降本额']),
      owner: '结构工程 / 材料研发',
      title: '工程塑料（PP/PA/PC）失败留值且 PVC 双源同日覆盖极低：禁用现货做降本测算',
      summary: 'PVC（P31）双源同日覆盖率仅 ' + (a24cov && isFiniteNum(a24cov.value) ? fmtPlainPct(a24cov.value, 1) : '—') + '（' + (a24both ? a24both.value : '—') + '/' + (a24days ? a24days.value : '—') + ' 天）；PP（P39）与 PA/PC（P40）均处于「' + p39.label + ' / ' + p40.label + '」。',
      change: '公开原料现货波动与实际牌号、阻燃等级、改性粒子采购价差距大，当前且有采集失败/数值存疑告警。',
      evidence: [
        evFromMetric(data, 'A24.P31.coverage', 'PVC 历史双源同日覆盖率', 'M025', 'design'),
        evFromPid(data, 'P39', 'PP 拉丝级价格', 'M026', 'design'),
        evFromPid(data, 'P40', 'PA/PC 工程塑料', 'M027', 'design')
      ],
      stopIf: '在恢复双源采集并获得内部实际牌号 BOM 与模具摊销前，禁止输出材料替代降本金额或利润弹性。',
      nextAction: '仅保留工程塑料选型与防火/耐温规格对比；如需评估外壳改材成本，向采购索取同等级粒子真实报价区间。',
      jumps: [
        { label: 'M027 · PA/PC', mid: 'M027', pid: 'P40', page: 'design' },
        { label: 'M042 · 存储芯片', mid: 'M042', pid: '', page: 'design' }
      ]
    });

    // 3) 拆解与评测样本偏差核查（M101/M102/M116）
    var q22s = getMetric(data, 'A12.qi22.share');
    items.push({
      id: 'des-teardown-bias',
      tone: 'audit',
      tags: reasonBadges(['媒体评测≠大众口碑', '缺差评原文']),
      owner: '工业设计 / 体验研究',
      title: '拆解与公开评测核查：严防媒体好感样本冒充用户真实满意度',
      summary: 'M101/M102 覆盖头部新品拆解与音频评测，易偏重首发卖点；Qi2.2 在 Qi2 子集中占 ' + (q22s ? fmtPlainPct(q22s.value, 1) : '—') + '，仅说明认证结构而非实际磁吸温控口碑。',
      change: '公开体验专题（M116）与设计特征与取舍库（M115）当前均无大规模匿名用户差评加权数据（M053/M054 受限）。',
      evidence: [
        evFromMetric(data, 'A12.qi22.share', 'Qi2.2 子集占比', 'M041', 'design'),
        evFromPid(data, 'P56', 'Qi2 磁吸认证原表', 'M041', 'design')
      ],
      stopIf: '禁止将单篇媒体拆解夸赞写成“市场已验证”，禁止以媒体体验贴替代 1–3 星长期耐用性反馈。',
      nextAction: '把拆解发现（如散热石墨片/温控 NTC/磁铁阵列/线材护套）录入设计取舍核对表，并单列“待真实用户长测验证项”。',
      jumps: [
        { label: 'M101 · 充电头网', mid: 'M101', pid: '', page: 'design' },
        { label: 'M102 · 我爱音频网', mid: 'M102', pid: '', page: 'design' },
        { label: 'M116 · 体验专题', mid: 'M116', pid: '', page: 'design' }
      ]
    });

    return items;
  }

  function buildHrItems(data) {
    var items = [];
    var peers = [
      { pid: 'P83', name: '安克创新' },
      { pid: 'P269', name: '绿联科技' },
      { pid: 'P266', name: '奥海科技' },
      { pid: 'P268', name: '海能实业' },
      { pid: 'P267', name: '佳禾智能' }
    ];
    var smallSamples = [];
    var countsText = [];
    var evPeers = [];
    var anyBad = false;
    for (var i = 0; i < peers.length; i++) {
      var pe = peers[i];
      var st = seriesStats(data, pe.pid);
      var ps = pidStatus(data, pe.pid);
      if (ps.bad) anyBad = true;
      var cnt = st && isArr(st.last) && isFiniteNum(st.last[1]) ? st.last[1] : null;
      countsText.push(pe.name + (cnt != null ? ' ' + cnt : ' —'));
      if (cnt != null && cnt < 30) smallSamples.push(pe.name + '（n=' + cnt + (cnt < 10 ? ' 极小样本' : ' 小样本') + '）');
      evPeers.push(evFromPid(data, pe.pid, pe.name + ' 招聘挂牌', '', 'hr'));
    }

    // 1) 小样本薪酬防误导核查
    items.push({
      id: 'hr-small-sample',
      tone: anyBad ? 'stop' : (smallSamples.length ? 'caution' : 'audit'),
      tags: reasonBadges([smallSamples.length ? smallSamples.length + ' 家小样本' : '样本充足', '挂牌≠净增编', '未读JD正文']),
      owner: '招聘分析 / 薪酬绩效',
      title: '同业公开招聘小样本防误导：严禁将极小样本均值当作行业薪酬基准',
      summary: '在招非实习挂牌：' + countsText.join(' · ') + '；' + (smallSamples.length ? '其中 ' + smallSamples.join('、') + ' 样本极少，波动极大。' : '当前样本数均达 30+。'),
      change: '公开挂牌受重复发帖、社招常年开放与薪资区间写法影响，不等同实际入职人数、离职率或成交年包。',
      evidence: evPeers,
      stopIf: '禁止拿 n<30 的公司薪酬均值/高薪占比做行业对标；未核对岗位 JD 正文前，禁止推断具体职级或用工急迫度。',
      nextAction: 'HR 对标会议仅引用样本充足公司（n≥30）同职能同城市区间，小样本公司仅作个例线索单列核查。',
      jumps: [
        { label: 'P83 · 安克', mid: '', pid: 'P83', page: 'hr' },
        { label: 'P269 · 绿联', mid: '', pid: 'P269', page: 'hr' },
        { label: 'P268 · 海能', mid: '', pid: 'P268', page: 'hr' },
        { label: 'P267 · 佳禾', mid: '', pid: 'P267', page: 'hr' }
      ]
    });

    // 2) 若内嵌 Wave 9 _hrTalent 则实时核查覆盖率与推断边界，否则诚实披露仅读主序列
    var ht = getHrTalent(data);
    if (ht) {
      var totals = isObj(ht.totals) ? ht.totals : {};
      var totalRec = isFiniteNum(totals.n) ? totals.n : (isArr(ht.records) ? ht.records.length : null);
      var offTech = isFiniteNum(totals.officialTech) ? totals.officialTech : null;
      var infTech = isFiniteNum(totals.inferredTech) ? totals.inferredTech : null;
      var crossTech = isFiniteNum(totals.cross) ? totals.cross : null;
      var personaList = isArr(ht.archetypes) ? ht.archetypes : (isArr(ht.personas) ? ht.personas : []);
      var smallCards = 0;
      for (var k = 0; k < personaList.length; k++) {
        var pc = personaList[k];
        if (pc && (pc.small === true || (isFiniteNum(pc.n) && pc.n < 30))) smallCards++;
      }
      var techBreak = (offTech != null || infTech != null)
        ? '；平台官方技术岗 ' + (offTech != null ? offTech : '—') + ' + 标题推断 ' + (infTech != null ? infTech : '—') + (crossTech != null ? '（另跨板块线索 ' + crossTech + '）' : '')
        : '';
      items.push({
        id: 'hr-talent-infer',
        tone: 'audit',
        tags: reasonBadges(['规则推断非官方架构', smallCards ? smallCards + ' 张卡 n<30' : '画像核查']),
        owner: '组织发展 / 人才情报',
        title: 'BOSS 直聘人才画像 · 核对平台板块与标题推断',
        summary: '已读取内嵌分析包' + (totalRec != null ? '（非实习 ' + totalRec + ' 条' : '') + (personaList.length ? '、画像卡 ' + personaList.length + ' 张' : '') + (smallCards ? '，其中 ' + smallCards + ' 张不足 30 条' : '') + (totalRec != null ? '）' : '') + techBreak + '；奥海/海能/佳禾原卡官方技术岗仍为空值「—」。',
        change: '业务方向标签基于标题关键词与 2025 年报锚定推断，未指明方向保持留空不硬凑；未读 JD 正文。',
        evidence: [
          {
            id: 'BOSS-HR',
            label: '内嵌同行人才深度画像包',
            valueText: (totalRec != null ? totalRec + ' 条明细' : '结构已载入') + (personaList.length ? ' / ' + personaList.length + ' 张卡' : ''),
            meta: '版本:' + (ht.schemaVersion || '—') + ' · 规则:' + (ht.ruleVersion || '—') + ' · 截止:' + (ht.cutoff_date || '—') + ' · 未读JD正文',
            bad: false, mid: '', pid: 'P83', page: 'hr'
          }
        ],
        stopIf: '禁止将标题推断的业务方向人数直接汇报为竞对官方部门编制，禁止跨规则版本硬拼趋势。',
        nextAction: '在人才盘点引用具体岗位卡前，先核查卡片是否带小样本提醒及来源标记（官方板块 vs 标题归类），必要时下钻探索器核对原始标题。',
        jumps: [
          { label: '#hr-talent · 深度画像', anchor: 'hr-talent', page: 'hr' }
        ]
      });
    } else {
      items.push({
        id: 'hr-talent-absent',
        tone: 'audit',
        tags: reasonBadges(['仅主序列', '无明细包']),
        owner: '招聘分析',
        title: 'BOSS 直聘 · 本批只能核查五家汇总',
        summary: '本批缺少可复核的岗位明细，暂不拆分职能或业务方向。',
        change: '取得与汇总同批的明细后，可继续核对画像覆盖率和小样本。',
        evidence: [
          { id: 'BOSS-HR', label: '人才明细分析包', valueText: '未提供', meta: '当前仅有汇总', bad: true, mid: '', pid: '', page: 'hr' }
        ],
        stopIf: '缺少原始明细包时，不引用历史记忆中的画像百分比或细分工种人数。',
        nextAction: '确认企业、采集日期和非实习挂牌分母与明细一致。',
        jumps: [
          { label: 'P83 · 安克招聘', mid: '', pid: 'P83', page: 'hr' }
        ]
      });
    }

    // 3) 公告空缺与招聘推断脱钩
    var p78 = pidStatus(data, 'P78');
    var a22p81 = getMetric(data, 'A22.P81.count');
    items.push({
      id: 'hr-notice-decouple',
      tone: p78.bad ? 'stop' : 'audit',
      tags: reasonBadges([p78.bad ? '安克公告过期' : '待复核', '0条≠无扩产']),
      owner: 'HRBP / 业务伙伴',
      title: '公开公告（M059/M061）与用工规模严格解耦：不可因 0 条公告推断停招或扩产',
      summary: '安克 P78 状态「' + p78.label + '」，扩产/募投公告窗（A22.P81.count）=' + (a22p81 && isFiniteNum(a22p81.value) ? a22p81.value + ' 条' : '—') + '（' + (a22p81 ? a22p81.as_of : '—') + '）。',
      change: '法定公告披露门槛高且滞后于招聘启动，短期未收录对应公告不能推导组织收缩或扩张。',
      evidence: [
        evFromPid(data, 'P78', '安克巨潮公告', 'M058', 'hr'),
        evFromMetric(data, 'A22.P81.count', '安克产能扩产募投线索', 'M061', 'hr')
      ],
      stopIf: '禁止仅凭近 7 日公告条数或投关只言片语反推竞对人头增减目标。',
      nextAction: '将公开业务线索仅作面试背景/业务脉络参考；真正的人才需求预测须结合内部编制审批与业务订单计划。',
      jumps: [
        { label: 'M061 · 扩产线索', mid: 'M061', pid: 'P81', page: 'hr' },
        { label: 'M059 · 投关问答', mid: 'M059', pid: '', page: 'hr' }
      ]
    });

    return items;
  }

  function buildItems(page, data, snap) {
    if (!hasLiveData(data)) return [];
    if (page === 'index') return buildStrategyItems(data, snap);
    if (page === 'marketing') return buildMarketingItems(data, snap);
    if (page === 'product') return buildProductItems(data, snap);
    if (page === 'design') return buildDesignItems(data, snap);
    if (page === 'hr') return buildHrItems(data, snap);
    return [];
  }

  /* ==================== 回跳页面证据卡（兼容隐藏 tab / 折叠区 / 离线单文件） ==================== */
  function safeIdent(v) {
    var s = String(v || '');
    return /^[A-Za-z0-9_-]+$/.test(s) ? s : '';
  }
  function jumpToEvidence(j, currentPage, notify) {
    if (!j) return false;
    var target = null;
    var anchor = safeIdent(j.anchor);
    var mid = safeIdent(j.mid);
    var pid = safeIdent(j.pid);
    if (anchor) {
      target = document.getElementById(anchor);
    }
    if (!target && mid) {
      target = document.querySelector('.card[data-module-number="' + mid + '"], .cco[data-module-number="' + mid + '"]');
    }
    if (!target && pid) {
      target = document.querySelector('.card[data-source-pids~="' + pid + '"], .cco[data-source-pids~="' + pid + '"]');
      if (!target) {
        target = document.getElementById('card-' + pid);
      }
    }
    if (target) {
      if (typeof global.DNSRevealCard === 'function') {
        try { global.DNSRevealCard(target); } catch (_) { /* ignore host errors */ }
      }
      var panel = target.closest ? target.closest('[data-copanel]') : null;
      if (panel && panel.hidden) {
        var mod = panel.closest('.mod');
        if (mod) {
          var key = panel.getAttribute('data-copanel');
          var btns = mod.querySelectorAll('[data-cotab]');
          for (var i = 0; i < btns.length; i++) {
            if (btns[i].getAttribute('data-cotab') === key) { btns[i].click(); break; }
          }
        }
      }
      var det = target.closest ? target.closest('details') : null;
      if (det && !det.open) det.open = true;
      var reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (target.scrollIntoView) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      var prevShadow = target.style.boxShadow;
      var prevTrans = target.style.transition;
      target.style.transition = 'box-shadow .25s ease';
      target.style.boxShadow = '0 0 0 3px var(--accent-border, rgba(163,29,36,.35))';
      setTimeout(function () {
        target.style.boxShadow = prevShadow || '';
        target.style.transition = prevTrans || '';
      }, 1500);
      notify('已定位证据卡：' + (j.label || j.mid || j.pid || j.anchor));
      return true;
    }
    var refName = j.label || j.mid || j.pid || j.anchor || '对应卡片';
    notify('当前页面未找到「' + refName + '」证据卡 DOM（可能位于其他部门页或当前为独立预览）。');
    return false;
  }

  /* ==================== 导出与复制交接记录 ==================== */
  function buildHandoffText(page, snap, items, stateMap) {
    var meta = PAGE_META[page] || { label: page, roleFocus: '—' };
    var lines = [];
    lines.push('# DNS 经营核查交接记录 · ' + meta.label);
    lines.push('- 生成基准：build_id=' + (snap.build_id || '未知') + ' ｜ as_of=' + (snap.as_of || '未知') + ' ｜ 门禁=' + (snap.gate_level || '未知'));
    lines.push('- 责任范围：' + meta.roleFocus);
    lines.push('- 硬性声明：本记录仅汇总公开外部信号与核查动作，不含内部订单/库存/利润，不构成补货量、锁价或收益承诺；冲突/过期/留值项已停止输出方向建议。');
    lines.push('');
    var counts = { todo: 0, done: 0, hold: 0 };
    for (var i = 0; i < items.length; i++) {
      var st = (stateMap[items[i].id] && stateMap[items[i].id].status) || 'todo';
      if (!STATUS_LABEL[st]) st = 'todo';
      counts[st]++;
    }
    lines.push('## 核查进度');
    lines.push('- 共 ' + items.length + ' 项：待核查 ' + counts.todo + ' ｜ 已核查 ' + counts.done + ' ｜ 暂缓阻塞 ' + counts.hold);
    lines.push('');
    lines.push('## 逐项明细');
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var rec = stateMap[it.id] || {};
      var cur = STATUS_LABEL[rec.status] || '待核查';
      var tone = (TONE_META[it.tone] || TONE_META.audit).label;
      lines.push((j + 1) + '. [' + cur + '][' + tone + '] ' + it.title);
      lines.push('   - 责任角色：' + it.owner);
      lines.push('   - 变化/依据：' + it.change);
      lines.push('   - 反证条件(stop_if)：' + it.stopIf);
      lines.push('   - 下一步核查：' + it.nextAction);
      if (rec.note && String(rec.note).trim()) {
        lines.push('   - 核查备注：' + String(rec.note).trim());
      }
    }
    return lines.join('\n');
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
    if (/[",]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function buildHandoffCsv(page, snap, items, stateMap) {
    var rows = [['页面', '构建ID', '观测日', '编号', '判定级别', '状态', '标题', '责任角色', '变化摘要', '反证条件', '下一步核查', '核查备注']];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var rec = stateMap[it.id] || {};
      rows.push([
        page, snap.build_id || '', snap.as_of || '', it.id,
        (TONE_META[it.tone] || TONE_META.audit).label,
        STATUS_LABEL[rec.status] || '待核查',
        it.title, it.owner, it.change, it.stopIf, it.nextAction, rec.note || ''
      ]);
    }
    return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  function downloadFile(filename, content, mime) {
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
    } catch (_) {
      return false;
    }
  }

  function copyText(text, fallbackTextarea, done) {
    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
      global.navigator.clipboard.writeText(text).then(function () {
        done(true);
      }).catch(function () {
        done(legacyCopy(fallbackTextarea));
      });
      return;
    }
    done(legacyCopy(fallbackTextarea));
  }
  function legacyCopy(textarea) {
    try {
      if (!textarea) return false;
      textarea.focus();
      textarea.select();
      return !!document.execCommand('copy');
    } catch (_) {
      return false;
    }
  }

  /* ==================== 主挂载逻辑（幂等、独立作用域、无自动执行） ==================== */
  function unmount(root) {
    if (!root) return;
    if (INSTANCES && INSTANCES.has(root)) {
      var prev = INSTANCES.get(root);
      if (prev && typeof prev.cleanup === 'function') prev.cleanup();
      INSTANCES.delete(root);
    }
    clearNode(root);
    if (root.removeAttribute) root.removeAttribute('data-dns-review-mounted');
  }

  function mount(root, opts) {
    if (!root || typeof root.appendChild !== 'function') {
      return { ok: false, reason: 'invalid_root' };
    }
    unmount(root);
    opts = isObj(opts) ? opts : {};
    var rawPage = opts.page;
    var page = normPage(rawPage);
    var data = opts.data;

    root.setAttribute('data-dns-review', '1');
    root.setAttribute('data-dns-review-mounted', page || 'invalid');

    var cleanups = [];
    function listen(target, type, fn) {
      target.addEventListener(type, fn);
      cleanups.push(function () { target.removeEventListener(type, fn); });
    }

    var shell = el('section', 'dns-rev-shell');
    shell.setAttribute('aria-label', '经营核查工作区');
    root.appendChild(shell);

    // 非法 page 或空 DDATA → 诚实空态，零报错零假数据
    if (!page || !hasLiveData(data)) {
      var emptyBar = el('div', 'dns-rev-bar');
      var emMain = el('div', 'dns-rev-bar-main');
      emMain.appendChild(el('span', 'dns-rev-kicker', '经营核查'));
      emMain.appendChild(el('h2', 'dns-rev-title', !page ? '未识别的部门页面参数' : '暂无可核查的真实数据包'));
      emptyBar.appendChild(emMain);
      shell.appendChild(emptyBar);
      var emptyBox = el('div', 'dns-rev-body');
      emptyBox.appendChild(el(
        'div',
        'dns-rev-empty',
        !page
          ? '传入的 page 参数「' + String(rawPage == null ? '' : rawPage) + '」不在允许范围（index / marketing / product / design / hr）内，已停止渲染，未补充占位数据。'
          : '当前未传入有效 DDATA 数据（或缺少快照与指标记录），经营核查模块保持诚实空态，不生成模拟数值或方向建议。'
      ));
      shell.appendChild(emptyBox);
      var badApi = { ok: false, reason: !page ? 'invalid_page' : 'empty_data', itemCount: 0, cleanup: function () { cleanups.forEach(function (fn) { fn(); }); } };
      if (INSTANCES) INSTANCES.set(root, badApi);
      return badApi;
    }

    var meta = PAGE_META[page];
    var snap = getSnapshot(data);
    var health = getHealth(data);
    var items = buildItems(page, data, snap);
    var storeInfo = loadStableReviewStore(page, snap);
    var storeKey = storeInfo.key;
    var stateMap = storeInfo.items;
    var storeMeta = storeInfo.meta;

    var ui = {
      expanded: false,
      filter: 'all',
      handoffOpen: false,
      openIds: Object.create(null)
    };
    var panelId = 'dns-rev-body-' + page;
    var handoffId = 'dns-rev-handoff-' + page;

    // 顶部紧凑栏
    var bar = el('div', 'dns-rev-bar');
    var barMain = el('div', 'dns-rev-bar-main');
    barMain.appendChild(el('span', 'dns-rev-kicker', '经营核查 · 角色动作'));
    barMain.appendChild(el('h2', 'dns-rev-title', meta.label + '核查清单'));
    barMain.appendChild(el('span', 'dns-rev-meta', '观测 ' + (snap.as_of || '—') + (snap.gate_level ? ' · ' + snap.gate_level : '') + (health && isFiniteNum(health.blocked_union) ? ' · 全库阻断 ' + health.blocked_union : '')));
    bar.appendChild(barMain);

    var counters = el('div', 'dns-rev-counters');
    bar.appendChild(counters);

    var barActions = el('div', 'dns-rev-bar-actions');
    var toggleBtn = el('button', 'dns-rev-btn is-primary', '展开核查 (' + items.length + ')');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', panelId);
    barActions.appendChild(toggleBtn);
    bar.appendChild(barActions);
    shell.appendChild(bar);

    // 细进度条
    var prog = el('div', 'dns-rev-progress');
    prog.setAttribute('aria-hidden', 'true');
    var progFill = el('div', 'dns-rev-progress-fill');
    prog.appendChild(progFill);
    shell.appendChild(prog);

    // 紧凑异常预览条（首屏即见核心停给方向信号，不挤占下方内容）
    var strip = el('div', 'dns-rev-strip');
    var stripPills = el('div', 'dns-rev-strip-pills');
    for (var qi = 0; qi < items.length && qi < 3; qi++) {
      (function (item) {
        var shortTag = (TONE_META[item.tone] || TONE_META.audit).label;
        var qbtn = el('button', 'dns-rev-quick ' + (item.tone === 'stop' ? 'is-stop' : (item.tone === 'caution' ? 'is-warn' : '')), shortTag + '：' + item.title.split('：')[0]);
        qbtn.type = 'button';
        listen(qbtn, 'click', function () {
          ui.expanded = true;
          ui.filter = 'all';
          ui.openIds[item.id] = true;
          render();
          var targetRow = shell.querySelector('[data-rev-item="' + item.id + '"]');
          if (targetRow && targetRow.scrollIntoView) targetRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          if (targetRow) {
            targetRow.classList.add('is-highlight');
            setTimeout(function () { targetRow.classList.remove('is-highlight'); }, 1200);
          }
        });
        stripPills.appendChild(qbtn);
      })(items[qi]);
    }
    strip.appendChild(stripPills);
    strip.appendChild(el('span', 'dns-rev-strip-guard', '无内部订单/库存/利润，不出补货量与收益'));
    shell.appendChild(strip);

    // 展开工作区
    var body = el('div', 'dns-rev-body');
    body.id = panelId;
    body.hidden = true;
    shell.appendChild(body);

    var guard = el('div', 'dns-rev-guard');
    guard.appendChild(el('b', '', '核查纪律：'));
    guard.appendChild(el('span', '', '不用简单涨跌凑预测，不跨频率硬加总；遇冲突、过期、留值、冻结或无证据立即停给方向。以下全部数字实时取自当前 DDATA（责任：' + meta.roleFocus + '）。'));
    body.appendChild(guard);

    // 分布微条
    var distBar = el('div', 'dns-rev-dist');
    distBar.setAttribute('aria-hidden', 'true');
    body.appendChild(distBar);

    // 筛选与批量操作栏
    var controls = el('div', 'dns-rev-controls');
    var filters = el('div', 'dns-rev-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', '按核查状态筛选');
    controls.appendChild(filters);

    var subActions = el('div', 'dns-rev-subactions');
    var expandAllBtn = el('button', 'dns-rev-btn', '展开明细');
    expandAllBtn.type = 'button';
    var handoffBtn = el('button', 'dns-rev-btn', '交接记录 / 导出');
    handoffBtn.type = 'button';
    handoffBtn.setAttribute('aria-expanded', 'false');
    handoffBtn.setAttribute('aria-controls', handoffId);
    var resetBtn = el('button', 'dns-rev-btn', '重置本页');
    resetBtn.type = 'button';
    subActions.appendChild(expandAllBtn);
    subActions.appendChild(handoffBtn);
    subActions.appendChild(resetBtn);
    controls.appendChild(subActions);
    body.appendChild(controls);

    // 清单容器
    var listEl = el('div', 'dns-rev-list');
    body.appendChild(listEl);

    // 提示条
    var toast = el('div', 'dns-rev-toast');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.hidden = true;
    body.appendChild(toast);

    // 交接记录抽屉
    var handoff = el('div', 'dns-rev-handoff');
    handoff.id = handoffId;
    handoff.hidden = true;
    var hoHead = el('div', 'dns-rev-handoff-head');
    hoHead.appendChild(el('h3', 'dns-rev-handoff-title', '可复制 / 导出的核查交接记录'));
    var hoBtns = el('div', 'dns-rev-subactions');
    var copyBtn = el('button', 'dns-rev-btn is-primary', '复制文本');
    copyBtn.type = 'button';
    var dlMdBtn = el('button', 'dns-rev-btn', '导出 Markdown');
    dlMdBtn.type = 'button';
    var dlCsvBtn = el('button', 'dns-rev-btn', '导出 CSV');
    dlCsvBtn.type = 'button';
    var dlJsonBtn = el('button', 'dns-rev-btn', '导出 JSON');
    dlJsonBtn.type = 'button';
    var importJsonInput = el('input', '');
    importJsonInput.type = 'file';
    importJsonInput.accept = '.json,application/json';
    importJsonInput.hidden = true;
    var importJsonBtn = el('button', 'dns-rev-btn', '导入 JSON');
    importJsonBtn.type = 'button';
    var closeHoBtn = el('button', 'dns-rev-btn', '关闭');
    closeHoBtn.type = 'button';
    hoBtns.appendChild(copyBtn);
    hoBtns.appendChild(dlMdBtn);
    hoBtns.appendChild(dlCsvBtn);
    hoBtns.appendChild(dlJsonBtn);
    hoBtns.appendChild(importJsonBtn);
    hoBtns.appendChild(importJsonInput);
    hoBtns.appendChild(closeHoBtn);
    hoHead.appendChild(hoBtns);
    handoff.appendChild(hoHead);
    var hoText = el('textarea', 'dns-rev-handoff-pre');
    hoText.readOnly = true;
    hoText.setAttribute('aria-label', '经营核查交接记录文本');
    handoff.appendChild(hoText);
    body.appendChild(handoff);

    if (storeInfo.baselineChanged) {
      body.appendChild(el('div', 'dns-rev-guard', '已自动沿用上版核查记录（旧基线 ' + storeInfo.prevBuild + ' → 当前 ' + (snap.build_id || '未知') + '），请复核变动项。保存时将更新至当前基线。'));
    }

    var foot = el('div', 'dns-rev-foot', '核查状态与备注保存在当前浏览器本地（跨发版自动沿用，支持 JSON 存档导入导出；无联网上传）。来源启发：HQ-01~04 / SEC-01~02 与 M1–M8 反伪因果标准。');
    body.appendChild(foot);

    var toastTimer = null;
    function notify(msg) {
      toast.textContent = msg;
      toast.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.hidden = true; }, 3500);
    }

    function persistState() {
      storeMeta = { last_build_id: snap.build_id || '', last_as_of: snap.as_of || '', updated_at: new Date().toISOString() };
      writeStore(storeKey, Object.assign({ _meta: storeMeta }, stateMap));
    }

    function getState(id) {
      if (id === '_meta') return { status: 'todo', note: '' };
      var rec = stateMap[id];
      return {
        status: (rec && STATUS_LABEL[rec.status]) ? rec.status : 'todo',
        note: (rec && typeof rec.note === 'string') ? rec.note : ''
      };
    }
    function setState(id, patch) {
      if (!isSafeKey(id) || id === '_meta') return;
      var cur = getState(id);
      stateMap[id] = {
        status: patch.status !== undefined ? patch.status : cur.status,
        note: patch.note !== undefined ? patch.note : cur.note
      };
      persistState();
    }

    function matchesFilter(item, filter) {
      var st = getState(item.id).status;
      if (filter === 'all') return true;
      if (filter === 'stop') return item.tone === 'stop';
      if (filter === 'todo') return st === 'todo';
      if (filter === 'done') return st === 'done';
      if (filter === 'hold') return st === 'hold';
      return true;
    }

    function renderCounters() {
      clearNode(counters);
      var stopN = 0, todoN = 0, doneN = 0, holdN = 0;
      for (var i = 0; i < items.length; i++) {
        if (items[i].tone === 'stop') stopN++;
        var st = getState(items[i].id).status;
        if (st === 'done') doneN++;
        else if (st === 'hold') holdN++;
        else todoN++;
      }
      var s1 = el('span', 'dns-rev-stat is-stop', '停给方向 ');
      s1.appendChild(el('b', '', String(stopN)));
      var s2 = el('span', 'dns-rev-stat is-warn', '待核 ');
      s2.appendChild(el('b', '', String(todoN)));
      var s3 = el('span', 'dns-rev-stat is-ok', '已核 ');
      s3.appendChild(el('b', '', String(doneN)));
      var s4 = el('span', 'dns-rev-stat', '暂缓 ');
      s4.appendChild(el('b', '', String(holdN)));
      counters.appendChild(s1);
      counters.appendChild(s2);
      counters.appendChild(s3);
      if (holdN > 0) counters.appendChild(s4);
      var pct = items.length ? Math.round((doneN / items.length) * 100) : 0;
      progFill.style.width = pct + '%';
    }

    function renderDistribution() {
      clearNode(distBar);
      var counts = { stop: 0, caution: 0, audit: 0, ready: 0 };
      for (var i = 0; i < items.length; i++) {
        var t = items[i].tone;
        if (counts[t] !== undefined) counts[t]++;
      }
      ['stop', 'caution', 'audit', 'ready'].forEach(function (k) {
        if (counts[k] > 0) {
          var seg = el('span', TONE_META[k].seg);
          seg.style.flex = String(counts[k]) + ' 1 0%';
          distBar.appendChild(seg);
        }
      });
    }

    function renderFilters() {
      clearNode(filters);
      var defs = [
        { k: 'all', label: '全部' },
        { k: 'stop', label: '停给方向' },
        { k: 'todo', label: '待核查' },
        { k: 'done', label: '已核查' },
        { k: 'hold', label: '暂缓阻塞' }
      ];
      defs.forEach(function (d) {
        var cnt = items.filter(function (it) { return matchesFilter(it, d.k); }).length;
        var b = el('button', 'dns-rev-tab', d.label + ' ');
        b.type = 'button';
        b.setAttribute('data-rev-focus', 'filter:' + d.k);
        b.appendChild(el('span', 'dns-rev-tn', String(cnt)));
        b.setAttribute('aria-pressed', ui.filter === d.k ? 'true' : 'false');
        b.addEventListener('click', function () {
          ui.filter = d.k;
          render();
        });
        filters.appendChild(b);
      });
    }

    function renderList() {
      clearNode(listEl);
      var shown = items.filter(function (it) { return matchesFilter(it, ui.filter); });
      if (!shown.length) {
        listEl.appendChild(el('div', 'dns-rev-empty', '当前筛选条件下暂无核查项，可切回「全部」查看本页完整清单。'));
        return;
      }
      shown.forEach(function (item) {
        var rec = getState(item.id);
        var tm = TONE_META[item.tone] || TONE_META.audit;
        var isOpen = !!ui.openIds[item.id];
        var detailId = 'dns-rev-det-' + page + '-' + item.id;

        var card = el('article', 'dns-rev-item ' + tm.cls + (rec.status === 'done' ? ' is-done' : ''));
        card.setAttribute('data-rev-item', item.id);

        var row = el('div', 'dns-rev-row');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'dns-rev-check';
        cb.checked = rec.status === 'done';
        cb.setAttribute('data-rev-focus', 'cb:' + item.id);
        cb.setAttribute('aria-label', '标记为已核查：' + item.title);
        cb.addEventListener('change', function () {
          setState(item.id, { status: cb.checked ? 'done' : 'todo' });
          render();
        });
        row.appendChild(cb);

        var rBody = el('div', 'dns-rev-row-body');
        var badges = el('div', 'dns-rev-badges');
        badges.appendChild(el('span', 'dns-rev-badge ' + tm.cls, tm.label));
        badges.appendChild(el('span', 'dns-rev-badge tone-neutral', item.owner));
        (item.tags || []).forEach(function (tg) {
          badges.appendChild(el('span', 'dns-rev-badge tone-neutral', tg));
        });
        rBody.appendChild(badges);

        var tBtn = el('button', 'dns-rev-item-toggle', item.title);
        tBtn.type = 'button';
        tBtn.setAttribute('data-rev-focus', 'title:' + item.id);
        tBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        tBtn.setAttribute('aria-controls', detailId);
        tBtn.addEventListener('click', function () {
          ui.openIds[item.id] = !ui.openIds[item.id];
          render();
        });
        rBody.appendChild(tBtn);
        rBody.appendChild(el('p', 'dns-rev-summary', item.summary));
        row.appendChild(rBody);

        var rSide = el('div', 'dns-rev-row-side');
        var sel = document.createElement('select');
        sel.className = 'dns-rev-status-sel';
        sel.setAttribute('data-rev-focus', 'sel:' + item.id);
        sel.setAttribute('aria-label', '设置核查状态：' + item.title);
        ['todo', 'done', 'hold'].forEach(function (k) {
          var opt = document.createElement('option');
          opt.value = k;
          opt.textContent = STATUS_LABEL[k];
          if (rec.status === k) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.addEventListener('change', function () {
          setState(item.id, { status: sel.value });
          render();
        });
        rSide.appendChild(sel);

        var eBtn = el('button', 'dns-rev-exp-btn', isOpen ? '收起依据' : '展开依据');
        eBtn.type = 'button';
        eBtn.setAttribute('data-rev-focus', 'exp:' + item.id);
        eBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        eBtn.setAttribute('aria-controls', detailId);
        eBtn.addEventListener('click', function () {
          ui.openIds[item.id] = !ui.openIds[item.id];
          render();
        });
        rSide.appendChild(eBtn);
        row.appendChild(rSide);
        card.appendChild(row);

        // 详情区
        var det = el('div', 'dns-rev-detail');
        det.id = detailId;
        det.hidden = !isOpen;
        var grid = el('div', 'dns-rev-grid');

        var cChange = el('div', 'dns-rev-cell');
        cChange.appendChild(el('div', 'dns-rev-ck', '变化与当前实况'));
        cChange.appendChild(el('div', 'dns-rev-cv', item.change));
        grid.appendChild(cChange);

        var cStop = el('div', 'dns-rev-cell');
        cStop.appendChild(el('div', 'dns-rev-ck', '反证条件（stop_if · 何时停手）'));
        cStop.appendChild(el('div', 'dns-rev-cv', item.stopIf));
        grid.appendChild(cStop);

        var cNext = el('div', 'dns-rev-cell is-full');
        cNext.appendChild(el('div', 'dns-rev-ck', '下一步核查动作（责任角色：' + item.owner + '）'));
        cNext.appendChild(el('div', 'dns-rev-cv', item.nextAction));
        grid.appendChild(cNext);

        var cEv = el('div', 'dns-rev-cell is-full');
        cEv.appendChild(el('div', 'dns-rev-ck', '依据明细与证据回跳'));
        var evList = el('div', 'dns-rev-ev-list');
        (item.evidence || []).forEach(function (ev) {
          var er = el('div', 'dns-rev-ev-row');
          var left = el('span', '', '');
          left.appendChild(el('span', 'dns-rev-ev-id', ev.id));
          left.appendChild(document.createTextNode(' · ' + ev.label));
          er.appendChild(left);
          er.appendChild(el('span', 'dns-rev-ev-val', ev.valueText));
          er.appendChild(el('div', 'dns-rev-ev-meta' + (ev.bad ? ' is-bad' : ''), ev.meta));
          evList.appendChild(er);
        });
        cEv.appendChild(evList);

        if (isArr(item.jumps) && item.jumps.length) {
          var jumps = el('div', 'dns-rev-jumps');
          item.jumps.forEach(function (jb) {
            var btn = el('button', 'dns-rev-jump', '↩ ' + jb.label);
            btn.type = 'button';
            btn.addEventListener('click', function () {
              jumpToEvidence(jb, page, notify);
            });
            jumps.appendChild(btn);
          });
          cEv.appendChild(jumps);
        }
        grid.appendChild(cEv);
        det.appendChild(grid);

        var nw = el('div', 'dns-rev-note-wrap');
        var nid = 'dns-rev-note-' + page + '-' + item.id;
        var nlbl = el('label', 'dns-rev-note-label', '核查备注：');
        nlbl.setAttribute('for', nid);
        var nInput = document.createElement('input');
        nInput.type = 'text';
        nInput.id = nid;
        nInput.className = 'dns-rev-note-input';
        nInput.placeholder = '记录核实结论、责任人或阻碍原因（自动暂存本地）…';
        nInput.value = rec.note;
        nInput.addEventListener('input', function () {
          setState(item.id, { note: nInput.value });
          if (ui.handoffOpen) hoText.value = buildHandoffText(page, snap, items, stateMap);
        });
        nw.appendChild(nlbl);
        nw.appendChild(nInput);
        det.appendChild(nw);

        card.appendChild(det);
        listEl.appendChild(card);
      });
    }

    function allDetailsOpen() {
      if (!items.length) return false;
      for (var i = 0; i < items.length; i++) {
        if (!ui.openIds[items[i].id]) return false;
      }
      return true;
    }

    function render() {
      var activeEl = document.activeElement;
      var focusKey = (activeEl && shell.contains(activeEl) && activeEl.getAttribute) ? activeEl.getAttribute('data-rev-focus') : '';
      var focusPrefix = '';
      var focusPrevIdx = -1;
      if (focusKey && focusKey.indexOf(':') !== -1) {
        var parts = focusKey.split(':');
        focusPrefix = parts[0];
        var focusId = parts.slice(1).join(':');
        if (focusPrefix === 'cb' || focusPrefix === 'sel' || focusPrefix === 'title' || focusPrefix === 'exp') {
          var prevShown = items.filter(function (it) { return matchesFilter(it, ui.filter); });
          var curIdx = Array.prototype.findIndex.call(listEl.querySelectorAll('[data-rev-item]'), function (n) {
            return n.getAttribute('data-rev-item') === focusId;
          });
          focusPrevIdx = curIdx >= 0 ? curIdx : prevShown.length;
        }
      }
      body.hidden = !ui.expanded;
      toggleBtn.setAttribute('aria-expanded', ui.expanded ? 'true' : 'false');
      toggleBtn.textContent = ui.expanded ? '收起核查' : '展开核查 (' + items.length + ')';
      expandAllBtn.textContent = allDetailsOpen() ? '收起明细' : '展开明细';
      handoff.hidden = !ui.handoffOpen;
      handoffBtn.setAttribute('aria-expanded', ui.handoffOpen ? 'true' : 'false');
      if (ui.handoffOpen) {
        hoText.value = buildHandoffText(page, snap, items, stateMap);
      }
      renderCounters();
      renderDistribution();
      renderFilters();
      renderList();
      if (focusKey) {
        var restore = shell.querySelector('[data-rev-focus="' + focusKey + '"]');
        if (restore && restore.focus) {
          restore.focus();
        } else if (focusPrefix && (focusPrefix === 'cb' || focusPrefix === 'sel' || focusPrefix === 'title' || focusPrefix === 'exp')) {
          var sibs = listEl.querySelectorAll('[data-rev-focus^="' + focusPrefix + ':"]');
          if (sibs.length) {
            var nextEl = sibs[Math.min(Math.max(focusPrevIdx, 0), sibs.length - 1)];
            if (nextEl && nextEl.focus) nextEl.focus();
          } else {
            var tabEl = shell.querySelector('[data-rev-focus="filter:' + ui.filter + '"]');
            if (tabEl && tabEl.focus) tabEl.focus();
            else if (toggleBtn && toggleBtn.focus) toggleBtn.focus();
          }
          notify('该核查项状态已更新并移出当前筛选视图，焦点已自动定位到相邻控件。');
        }
      }
    }

    // 事件绑定
    listen(toggleBtn, 'click', function () {
      ui.expanded = !ui.expanded;
      render();
    });
    listen(expandAllBtn, 'click', function () {
      var openNow = !allDetailsOpen();
      for (var i = 0; i < items.length; i++) ui.openIds[items[i].id] = openNow;
      render();
    });
    listen(handoffBtn, 'click', function () {
      ui.handoffOpen = !ui.handoffOpen;
      render();
      if (ui.handoffOpen && hoText.focus) hoText.focus();
    });
    listen(closeHoBtn, 'click', function () {
      ui.handoffOpen = false;
      render();
      handoffBtn.focus();
    });
    listen(copyBtn, 'click', function () {
      hoText.value = buildHandoffText(page, snap, items, stateMap);
      copyText(hoText.value, hoText, function (ok) {
        notify(ok ? '已复制核查交接记录到剪贴板。' : '浏览器限制自动复制，已为你选中文本框，请按 Ctrl+C 复制。');
      });
    });
    listen(dlMdBtn, 'click', function () {
      var txt = buildHandoffText(page, snap, items, stateMap);
      var fname = 'DNS经营核查_' + page + '_' + (snap.as_of || 'snapshot') + '.md';
      notify(downloadFile(fname, txt, 'text/markdown;charset=utf-8') ? '已触发下载：' + fname : '当前环境不支持直接下载，请使用「复制文本」。');
    });
    listen(dlCsvBtn, 'click', function () {
      var csv = buildHandoffCsv(page, snap, items, stateMap);
      var fname = 'DNS经营核查_' + page + '_' + (snap.as_of || 'snapshot') + '.csv';
      notify(downloadFile(fname, csv, 'text/csv;charset=utf-8') ? '已触发下载：' + fname : '当前环境不支持直接下载，请使用「复制文本」。');
    });
    listen(dlJsonBtn, 'click', function () {
      var payload = {
        schema: 'dns-review-archive.v1',
        page: page,
        build_id: snap.build_id || '',
        as_of: snap.as_of || '',
        exported_at: new Date().toISOString(),
        items: cleanReviewItems(stateMap)
      };
      var fname = 'DNS经营核查_' + page + '_' + (snap.as_of || 'snapshot') + '.json';
      notify(downloadFile(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8') ? '已导出存档：' + fname : '当前环境不支持直接下载。');
    });
    listen(importJsonBtn, 'click', function () {
      importJsonInput.value = '';
      importJsonInput.click();
    });
    listen(importJsonInput, 'change', function () {
      var file = importJsonInput.files && importJsonInput.files[0];
      if (!file) return;
      if (file.size > 1048576) { notify('存档超过 1 MB，已拒绝导入。'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result || ''));
          if (!isObj(parsed) || parsed.schema !== 'dns-review-archive.v1' || !isObj(parsed.items)) {
            throw new Error('schema');
          }
          var cleaned = cleanReviewItems(parsed.items);
          var count = Object.keys(cleaned).length;
          stateMap = cleaned;
          persistState();
          render();
          notify('已导入 ' + count + ' 条核查记录' + (parsed.build_id && parsed.build_id !== snap.build_id ? '（来源基线 ' + parsed.build_id + '）' : '') + '。');
        } catch (_) {
          notify('导入失败：文件不是有效的 DNS 经营核查 JSON 存档。');
        }
      };
      reader.readAsText(file, 'utf-8');
    });
    listen(resetBtn, 'click', function () {
      stateMap = {};
      persistState();
      notify('已重置本页核查勾选与备注。');
      render();
    });
    listen(shell, 'keydown', function (e) {
      if (e.key === 'Escape') {
        if (ui.handoffOpen) {
          e.preventDefault();
          e.stopPropagation();
          ui.handoffOpen = false;
          render();
          handoffBtn.focus();
        }
      }
    });

    render();

    var api = {
      ok: true,
      page: page,
      itemCount: items.length,
      buildId: snap.build_id,
      asOf: snap.as_of,
      cleanup: function () {
        if (toastTimer) clearTimeout(toastTimer);
        cleanups.forEach(function (fn) { fn(); });
      }
    };
    if (INSTANCES) INSTANCES.set(root, api);
    return api;
  }

  // 只定义挂载接口，绝不自动执行挂载
  global.DNSReview = {
    version: VERSION,
    pages: ['index', 'marketing', 'product', 'design', 'hr'],
    mount: mount,
    unmount: unmount
  };
})(typeof window !== 'undefined' ? window : this);
