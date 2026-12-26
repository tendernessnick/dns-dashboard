"""DDATA._analytics v1 的共享门禁。除显式加载配置外，不读文件、网络或墙钟。"""
import datetime as dt
import ipaddress
import json
import math
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit

# 按绝对路径单独加载时没有采集脚本搜索路径。仍须先拒绝已知冻结身份。
FROZEN_PIDS = frozenset(f'P{i}' for i in range(275, 286))
STATUSES = ('fresh', 'stale', 'unknown', 'exempt', 'static', 'pending', 'source_silent')
_CLOCKS = ('period_date', 'published_at', 'collected_at')
_BEIJING = dt.timezone(dt.timedelta(hours=8))
_PID = re.compile(r'P[1-9][0-9]*')
_MID = re.compile(r'M[0-9]{3,}')
_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]*')
_DIAGNOSTICS = {'A24': {'P31', 'P32', 'P39', 'P40'}, 'A27': {'P93', 'P94'}}
_METRIC = set('id pids mids label value unit as_of compare_period formula_version sample_n '
              'quality_flag is_diagnostic_only evidence_refs limitations data_gaps'.split())
_EVIDENCE = set('pid fields from to source_id build_id selector source_url'.split())
_MAPS = ('metrics', 'evidence_index', 'percentiles', 'brand_shares', 'fx_cost', 'coverage_audit',
         'top30_strips', 'event_sources', 'health_summary', 'dept_lens', 'roadmap', 'movers')
_LISTS = ('peer_matrix', 'events', 'news_themes', 'rules')


def _check(condition, code):
    if not condition:
        raise ValueError(code)


def _text(x):
    return isinstance(x, str) and bool(x.strip())


def _id(x):
    return _text(x) and bool(_ID.fullmatch(x)) and x not in ('constructor', 'prototype', '__proto__')


def _pid(x):
    return _text(x) and bool(_PID.fullmatch(x))


def _number(x):
    return type(x) in (float, int) and math.isfinite(x)


def _strings(xs, *, required=False, unique=False):
    return (isinstance(xs, list) and (not required or bool(xs)) and all(map(_text, xs))
            and (not unique or len(xs) == len(set(xs))))


def _ids(xs, required=False):
    return _strings(xs, required=required, unique=True) and all(map(_id, xs))


def _day(text):
    if isinstance(text, str) and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', text):
        try:
            return dt.date.fromisoformat(text)
        except ValueError:
            pass
    return None


def _clock(text, key):
    if not isinstance(text, str):
        return None
    if key == 'period_date' or (key == 'published_at' and len(text) == 10):
        return _day(text)
    try:
        stamp = dt.datetime.fromisoformat(text.replace('Z', '+00:00'))
        return stamp.astimezone(_BEIJING).date() if stamp.tzinfo else None
    except (ValueError, OverflowError):
        return None


def _frozen(pid, *records):
    # 运行时沿用本轮已加载的 P0 契约，不改 sys.path，不触发采集模块导入。
    if pid in FROZEN_PIDS or pid in getattr(sys.modules.get('_data_contract'), 'FROZEN_PIDS', ()):
        return True
    for row in records:
        if isinstance(row, dict):
            reasons = row.get('degraded_reasons')
            if (row.get('onboarding_not_approved') or row.get('reason') == 'onboarding_not_approved'
                    or isinstance(reasons, (list, tuple, str)) and 'onboarding_not_approved' in reasons):
                return True
    return False


def _registry(rows):
    if isinstance(rows, dict):
        return rows
    result = {}
    for row in rows:
        pid = row['P号']
        _check(_pid(pid) and pid not in result, 'invalid_registry')
        result[pid] = row
    return result


def _onboard(row):
    return isinstance(row, dict) and row.get('状态') == '在板'


def _clock_errors(row, item, today):
    basis = item.get('freshness_basis')
    if not today or basis not in _CLOCKS or basis != (row.get('新鲜度依据') or 'period_date'):
        return ['clock_unknown']
    clocks = {k: _clock(item.get(k), k) for k in _CLOCKS}
    if any(v and v > today for v in clocks.values()):
        return ['future_observation']
    if (not clocks[basis] or not clocks['collected_at']
            or any(item.get(k) is not None and not v for k, v in clocks.items())):
        return ['clock_unknown']
    age = (today - clocks[basis]).days
    sla, limit = item.get('sla_days'), str(row.get('采集SLA天') or '').strip()
    if (type(sla) is not int or sla <= 0 or type(item.get('age_days')) is not int
            or item['age_days'] != age or type(item.get('overdue_days')) is not int):
        return ['clock_unknown']
    expected = str(row.get('新鲜度SLA天') or '').strip()
    if expected and expected != str(sla):
        return ['sla_mismatch']
    if age > sla or item['overdue_days'] != 0:
        return ['data_stale']
    if limit and (not re.fullmatch(r'[1-9][0-9]{0,8}', limit)
                  or (today - clocks['collected_at']).days > int(limit)):
        return ['collection_stale']
    return []


def assess_inputs(pids, registry, freshness, snapshot) -> dict:
    """按依赖并集判定。任何硬拒优先于未核验，已冻结身份不必读取其记录。"""
    if isinstance(pids, (set, frozenset)):
        pids = sorted(pids, key=str)
    if not isinstance(pids, (list, tuple)) or not pids:
        return dict(state='blocked', reason_codes=['invalid_pids'], blocked_pids=[])
    # 坏键不能掩盖同批中的冻结、留值或时钟异常。不回显无效键的原文。
    valid = [p for p in pids if _pid(p)]
    try:
        reg = _registry(registry)
    except (TypeError, KeyError, ValueError):
        reg = {}
    fresh = freshness if isinstance(freshness, dict) else {}
    today = _day(snapshot.get('as_of')) if isinstance(snapshot, dict) else None
    blocked, reasons, unchecked = [], [], False
    for pid in dict.fromkeys(valid):
        if _frozen(pid) or _frozen(pid, reg.get(pid), fresh.get(pid)):
            blocked.append(pid)
            reasons.append('onboarding_not_approved')
            continue
        row, item = reg.get(pid), fresh.get(pid)
        if not isinstance(row, dict) or not isinstance(item, dict):
            blocked.append(pid)
            reasons.append('missing_input')
            continue
        failures = []
        if not _onboard(row) or row.get('P号', pid) != pid:
            failures.append('not_onboard')
        if item.get('freshness_status') != 'fresh':
            failures.append('not_fresh')
        if item.get('retained_previous') is not False or any(item.get(k) for k in
                ('retained_fields', 'retained_dates', 'retained_futures', 'retained_from_build_id')):
            failures.append('retained_previous')
        if item.get('collect_status') != 'success':
            failures.append('collection_not_success')
        for k in ('clock_unknown', 'value_suspect'):
            if item.get(k):
                failures.append(k)
        flags = item.get('degraded_reasons')
        if flags != []:
            failures.extend(flags if _strings(flags, required=True) and all(map(_id, flags)) else ['degraded'])
        verify = item.get('verification_status')
        if verify not in ('pass', 'not_checked'):
            failures.append('verification_' + verify if verify in
                            ('deviation', 'fetch_failed', 'pending_alignment', 'expired') else 'verification_unknown')
        failures.extend(_clock_errors(row, item, today))
        if failures:
            blocked.append(pid)
            reasons.extend(failures)
        elif verify == 'not_checked':
            unchecked = True
    if len(valid) != len(pids):
        reasons.append('invalid_pids')
    if reasons:
        if 'onboarding_not_approved' in reasons:
            reasons.insert(0, 'onboarding_not_approved')
        return dict(state='blocked', reason_codes=list(dict.fromkeys(reasons)), blocked_pids=blocked)
    return dict(state='not_checked' if unchecked else 'pass',
                reason_codes=['not_checked'] if unchecked else [], blocked_pids=[])


def build_health_summary(registry, freshness, snapshot) -> dict:
    """只投影注册表与时效。分母和七态独立于是否有资格进入排名。"""
    items, counts = {}, dict.fromkeys(STATUSES, 0)
    for pid, row in _registry(registry).items():
        _check(_pid(pid) and isinstance(row, dict) and row.get('P号', pid) == pid, 'invalid_registry')
        item = freshness.get(pid)
        item = item if isinstance(item, dict) else {}
        status = item.get('freshness_status')
        if status not in STATUSES:
            status = 'unknown'
        counts[status] += 1
        items[pid] = dict(onboard=_onboard(row), frozen=_frozen(pid, row, item),
                          retained=item.get('retained_previous') is True, status=status)
    values = items.values()
    return dict(registered=len(items), onboard=sum(x['onboard'] for x in values), by_status=counts,
                retained=sum(x['retained'] for x in values), unknown=counts['unknown'],
                frozen=sum(x['frozen'] for x in values),
                blocked_union=sum(x['retained'] or x['frozen'] or x['status'] == 'unknown' for x in values),
                items=items)


# 错误仅包含固定原因和已验证的业务 ID，不回显不可信文本、地址或字段内容。
_PRIVATE_KEY = re.compile(
    r'(?i)^(?:__proto__|constructor|prototype|_snapshot|_freshness|excluded_or_pending|'
    r'(?:.*[_-])?(?:keys?|api[_-]?key|secret(?:[_-]?key|[_-]?id)?|token|password|passwd|pwd|'
    r'credentials?|authorization|cookie|private[_-]?key|access[_-]?key(?:[_-]?id)?|path|filepath|'
    r'connection[_-]?string|dsn)|.*(?:密钥|密码|凭据|令牌|本机路径))$')
_LOCAL = re.compile(r'(?i)[\\<>\x00-\x1f]|\b(?:file|javascript|vbscript|data):|\b[a-z]:/|'
                    r'(?:^|[\s"（(])(?:/|~[/]|\.{1,2}/)|\._pipeline|_keys\.py|'
                    r'(?:^|[?&\s])(?:api[_-]?key|token|access[_-]?token|password|secret|signature|authorization)=')


def _public_url(url):
    if url is None:
        return True
    if not _text(url) or any(c.isspace() for c in url) or '\\' in url:
        return False
    try:
        parts = urlsplit(url)
        host = (parts.hostname or '').rstrip('.').lower()
        if (parts.scheme not in ('http', 'https') or parts.username is not None or not host
                or parts.port == 0 or host.endswith(('.local', '.internal', '.localhost'))
                or re.search(r'(?i)\.(?:m?js|cjs)$', unquote(parts.path))):
            return False
        try:
            return ipaddress.ip_address(host).is_global
        except ValueError:
            return bool(re.fullmatch(r'(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*', host))
    except ValueError:
        return False


def _safe(value, frozen=(), *, allow_health=False):
    """遍历可选字段及字典键，防污染、路径泄漏及 JSON 无法表示的数值。"""
    def visit(x, path):
        if isinstance(x, dict):
            for k, v in x.items():
                _check(_text(k), 'unsafe_key')
                normalized = re.sub(r'([a-z0-9])([A-Z])', r'\1_\2', k.strip())
                _check(not _PRIVATE_KEY.fullmatch(normalized), 'unsafe_key')
                if not (allow_health and path == ('health_summary', 'items')):
                    visit(k, path)
                visit(v, path + (k,))
        elif isinstance(x, list):
            for v in x:
                visit(v, path)
        elif isinstance(x, str):
            plain = unquote(x)
            _check(not _LOCAL.search(plain) and not re.search(r'[\ud800-\udfff]', x)
                   and not re.fullmatch(r'(?i)[+-]?(?:NaN|Inf(?:inity)?)', plain.strip()), 'unsafe_text')
            if '://' in plain:
                _check(_public_url(x), 'unsafe_url')
            for pid in re.findall(r'(?i)(?<![a-z0-9])p0*([1-9][0-9]*)(?![0-9])', plain):
                _check(not _frozen('P' + pid) and 'P' + pid not in frozen, 'onboarding_not_approved')
        else:
            _check(x is None or type(x) is bool or _number(x), 'invalid_json_number')
    visit(value, ())


def _evidence(ref, ev, pids, snapshot):
    _check(_id(ref) and isinstance(ev, dict) and _EVIDENCE <= ev.keys(), 'unresolved_evidence')
    pid = ev['pid']
    _check(_pid(pid) and pid in pids and not _frozen(pid) and ev['source_id'] == pid, 'evidence_pid')
    _check(_strings(ev['fields'], required=True, unique=True) and _id(ev['selector'])
           and all(c.strip() == c for c in ev['fields']), 'evidence_fields')
    _check(_id(ev['build_id']) and ev['build_id'] == snapshot['build_id'], 'evidence_build')
    start, end, today = _day(ev['from']), _day(ev['to']), _day(snapshot['as_of'])
    _check(start and end and today and start <= end <= today, 'evidence_period')
    _check(_public_url(ev['source_url']), 'evidence_url')


def validate_evidence_ref(ref, evidence, metric, snapshot) -> list:
    """接受单条 Evidence 或整个 evidence_index。只解析显式成员。"""
    try:
        _check(_id(ref) and isinstance(evidence, dict) and isinstance(metric, dict), 'unresolved_evidence')
        if 'evidence_refs' in metric:
            _check(_ids(metric['evidence_refs'], True) and ref in metric['evidence_refs'], 'unresolved_evidence')
        ev = evidence if 'pid' in evidence else evidence.get(ref)
        _check(_ids(metric.get('pids'), True) and all(map(_pid, metric['pids'])), 'invalid_pids')
        _safe(ev)
        _evidence(ref, ev, metric['pids'], snapshot)
    except ValueError as exc:
        return [str(exc)]
    except (TypeError, KeyError, OverflowError, RecursionError):
        return ['invalid_evidence']
    return []


def _metric(key, m, evidence, reg, fresh, snap):
    _check(_id(key) and isinstance(m, dict) and _METRIC <= m.keys() and key == m['id'], 'metric_fields')
    pids, refs, flag, value = m['pids'], m['evidence_refs'], m['quality_flag'], m['value']
    _check(_ids(pids, True) and all(_pid(p) and p in reg for p in pids), 'invalid_pids')
    _check(_ids(m['mids'], True) and all(_MID.fullmatch(x) for x in m['mids']), 'invalid_mids')
    _check(all(_text(m[k]) for k in ('label', 'unit', 'formula_version')), 'metric_text')
    _check(type(m['sample_n']) is int and m['sample_n'] >= 0, 'sample_n')
    _check(_strings(m['limitations']) and _strings(m['data_gaps']), 'metric_notes')
    _check(type(m['is_diagnostic_only']) is bool and flag in
           ('pass', 'not_checked', 'diagnostic', 'insufficient', 'blocked'), 'quality_flag')
    case = key.split('.')[0]
    diagnostic = case in _DIAGNOSTICS
    _check(m['is_diagnostic_only'] is diagnostic, 'diagnostic_only')
    if diagnostic:
        _check(len(pids) == 1 and pids[0] in _DIAGNOSTICS[case], 'diagnostic_scope')
    day = m['as_of']
    _check(day is None or _day(day) and day <= snap['as_of'], 'metric_as_of')
    window = m['compare_period']
    if window is not None:
        _check(isinstance(window, dict) and _text(window.get('kind')) and _text(window.get('basis'))
               and _day(window.get('start')) and _day(window.get('end'))
               and window['start'] <= window['end'] <= snap['as_of'], 'compare_period')
    _check(_ids(refs, required=value is not None), 'evidence_refs')
    if refs:
        _check(all(r in evidence for r in refs) and {evidence[r]['pid'] for r in refs} == set(pids),
               'evidence_coverage')
    if value is None:
        _check(flag in ('blocked', 'insufficient') and m['data_gaps'], 'unexplained_null')
        return
    _check(_number(value) and day and m['sample_n'] > 0, 'metric_value')
    _check(any(evidence[r]['from'] <= day <= evidence[r]['to'] for r in refs), 'uncovered_as_of')
    if diagnostic:
        _check(flag == 'diagnostic' and _onboard(reg[pids[0]]), 'diagnostic_flag')
    else:
        state = assess_inputs(pids, reg, fresh, snap)['state']
        _check(state != 'blocked' and state == flag, 'ineligible_input')


def _ratios(metrics):
    for key, m in metrics.items():
        if 'numerator_id' not in m and 'denominator_id' not in m:
            continue
        pair = [m.get('numerator_id'), m.get('denominator_id')]
        _check(_ids(pair, True) and all(k in metrics and 'numerator_id' not in metrics[k]
               and 'denominator_id' not in metrics[k] and metrics[k]['pids'] == m['pids']
               and k.split('.')[0] == key.split('.')[0] for k in pair), 'invalid_ratio_reference')
        if m['value'] is not None:
            num, den = (metrics[k]['value'] for k in pair)
            _check(_number(num) and _number(den) and den > 0 and abs(100 * num / den - m['value']) < 1e-9,
                   'invalid_ratio')


def _unique_rows(rows, field, seen=None):
    if seen is None:
        seen = set()
    _check(isinstance(rows, list), 'expected_list')
    for row in rows:
        _check(isinstance(row, dict) and _id(row.get(field)) and row[field] not in seen,
               'invalid_or_duplicate_' + field)
        seen.add(row[field])
        yield row


def _events(data, today=None, reg=None, fresh=None):
    sources = data['event_sources']
    _check(isinstance(sources, dict), 'event_sources')
    for key, source in sources.items():
        _check(_id(key) and isinstance(source, dict) and set(source) == {'label', 'as_of'}
               and _text(source['label']) and _day(source['as_of'])
               and (not today or source['as_of'] <= today), 'invalid_event_source')
    counts = {}
    for e in _unique_rows(data['events'], 'event_id'):
        start, end = e['date'], e.get('end_date')
        status, targets = e['verification_status'], e['target_pids']
        _check(_day(start) and (end is None or _day(end) and start <= end)
               and e['source_id'] in sources and _public_url(e['source_url'])
               and _text(e['label_short']) and len(e['label_short']) <= 12
               and _text(e['summary']) and len(e['summary']) <= 48
               and e['category'] in ('policy', 'rate', 'tariff', 'regulation', 'earnings', 'industry',
                                     'tech', 'exhibition')
               and status in ('verified_local', 'verified_02_external', 'planned_calendar', 'unverified')
               and _ids(targets, True) and all(map(_pid, targets)), 'invalid_event')
        if today:
            _check(status != 'unverified' and (start <= today or status == 'planned_calendar'), 'event_clock')
            for pid in targets:
                counts[pid] = counts.get(pid, 0) + 1
                item = fresh.get(pid, {})
                static = (reg.get(pid, {}).get('状态') == '静态维护' and item.get('freshness_status') == 'static'
                          and item.get('retained_previous') is False and item.get('degraded_reasons') == [])
                allowed = static or assess_inputs([pid], reg, fresh, {'as_of': today})['state'] != 'blocked'
                _check(counts[pid] <= 5 and allowed, 'event_target')
    for theme in _unique_rows(data['news_themes'], 'theme_id'):
        _check(_text(theme['label']) and theme['match_mode'] in ('all', 'any_keyword_word_boundary')
               and _strings(theme['keywords_zh']) and _strings(theme['keywords_en']), 'invalid_theme')


def _rules(rows, evidence=None, reg=None, fresh=None, snap=None):
    used = set()
    for r in _unique_rows(rows, 'rule_id'):
        pid, field, refs = r['target'], r['field'], r['evidence_refs']
        _check(_pid(pid) and _text(field) and _text(r['unit']) and _text(r['label'])
               and not re.search('采购|买入|卖出|下单|加仓|减仓|套保|指令|建议', r['label'])
               and r['kind'] == 'reference_line' and r['op'] == 'reference' and _number(r['threshold'])
               and type(r['revision']) is int and r['revision'] > 0 and type(r['enabled']) is bool
               and refs == ['E.' + r['rule_id']], 'invalid_rule')
        if pid == 'P1' or field.endswith('%'):
            _check(r['threshold'] == (50 if pid == 'P1' else 0), 'rule_threshold')
        if evidence is not None:
            ev = evidence.get(refs[0], {})
            _check(r['enabled'] and assess_inputs([pid], reg, fresh, snap)['state'] != 'blocked'
                   and ev.get('pid') == pid and field in ev['fields']
                   and r['unit'] == ('%' if field.endswith('%') else reg[pid].get('单位')), 'rule_evidence')
            used.update(refs)
    return used


def _slots(lens, metrics, *, config=False):
    seen = set()
    _check(isinstance(lens, dict), 'invalid_lens')
    for page, slots in lens.items():
        _check(_id(page), 'invalid_page')
        for s in _unique_rows(slots, 'slot_id', seen):
            target = s['target_mid']
            _check(_text(s['label']) and _text(s['empty_text']) and _ids(s['metric_ids'])
                   and (target is None or _text(target) and re.fullmatch(r'M[0-9]{3,}_.+', target)),
                   'invalid_slot')
            if config:
                _check(type(s['priority']) is int and type(s['max_items']) is int
                       and s['max_items'] > 0 and s['fallback'] == 'empty_text', 'slot_options')
            for key in s['metric_ids']:
                _check(key in metrics and key.split('.')[0] not in ('A23', 'A24', 'A25', 'A27')
                       and target and target.split('_')[0] in metrics[key]['mids']
                       and (config or metrics[key]['value'] is not None), 'slot_reference')


def _views(data, reg, fresh, snap):
    metrics, today = data['metrics'], snap['as_of']

    def refs(ids, pid=None, *, diagnostics=False):
        _check(_ids(ids), 'invalid_metric_ids')
        for key in ids:
            _check(key in metrics and (not pid or pid in metrics[key]['pids']), 'invalid_metric_reference')
            _check(diagnostics or not metrics[key]['is_diagnostic_only'], 'diagnostic_reference')

    for pid, row in data['percentiles'].items():
        _check(_pid(pid) and type(row['window']) is int and row['window'] > 0
               and row['window_kind'] in ('observations', 'calendar_months', 'closes'), 'invalid_percentile')
        refs([row['h_id'], row['z_id']], pid)
    for pid, periods in data['brand_shares'].items():
        _check(_pid(pid) and isinstance(periods, list), 'brand_shares')
        for row in periods:
            _check(_day(row['period_end']) and row['period_end'] <= today
                   and isinstance(row['series'], list), 'brand_period')
            refs([row['total_id'], row['residual_id']], pid)
            for item in row['series']:
                _check(_text(item['brand']), 'brand')
                refs([item['share_id'], item['qoq_pp_id'], item['yoy_pp_id']], pid)
    for group in data['peer_matrix']:
        _check(_day(group['period_end']) and group['period_end'] <= today and _id(group['scope_id'])
               and group['basis'] in ('ytd', 'quarter', 'ttm', 'annual', 'segment')
               and type(group['comparable']) is bool, 'peer_group')
        for row in _unique_rows(group['rows'], 'entity_id'):
            _check(_pid(row['pid']) and isinstance(row['cells'], dict), 'peer_cells')
            refs(list(row['cells'].values()), row['pid'])
            for column, key in row['cells'].items():
                m = metrics[key]
                if m['value'] is None:
                    _check(not group['comparable'], 'incomplete_peer_group')
                    continue
                # 同比基期列须精确落到上年同一报告期，其余列一律匹配本组期末。
                end = group['period_end']
                if column in ('prior_profit', 'prior_revenue'):
                    end = f'{int(end[:4]) - 1:04d}' + end[4:]
                _check(m['as_of'] == end, 'peer_period')
    fx = data['fx_cost']
    refs(fx['decomposition_ids'])
    refs(fx['volatility_ids'])
    refs(fx['coverage_ids'], diagnostics=True)
    _check(all(k.startswith('A24.') for k in fx['coverage_ids']), 'fx_coverage')
    for case, ids in data['coverage_audit'].items():
        refs(ids, diagnostics=True)
        _check(_id(case) and all(k.split('.')[0] == case for k in ids), 'coverage_reference')
    for pid, strip in data['top30_strips'].items():
        _check(_pid(pid) and assess_inputs([pid], reg, fresh, snap)['state'] != 'blocked'
               and _day(strip['date']) and strip['date'] <= today and 'sample_stats' not in strip
               and all(_text(strip[k]) for k in ('site', 'node', 'currency')), 'invalid_strip')
        refs(strip['metric_ids'], pid)
        ranks, asins = set(), set()
        _check(isinstance(strip['points'], list), 'invalid_points')
        for point in strip['points']:
            rank, asin, price = point['rank'], point['asin'], point['price']
            _check(type(rank) is int and 1 <= rank <= 30 and rank not in ranks
                   and _text(asin) and asin not in asins and (price is None or _number(price) and price > 0)
                   and (point['brand'] is None or _text(point['brand'])), 'invalid_price_point')
            ranks.add(rank)
            asins.add(asin)
    _slots(data['dept_lens'], metrics)
    for page, plans in data['roadmap'].items():
        _check(_id(page) and isinstance(plans, list), 'roadmap')
        for plan in plans:
            _check(_pid(plan['reserved_pid']) and _text(plan['mid']) and _text(plan['group'])
                   and _MID.fullmatch(plan['module_number']) and plan['mid'].startswith(plan['module_number'] + '_'),
                   'invalid_plan')
    for page, ids in data['movers'].items():
        _check(_id(page), 'invalid_page')
        refs(ids)
        window, order = None, []
        for key in ids:
            m = metrics[key]
            w = m['compare_period']
            _check(m['quality_flag'] == 'pass' and m['value'] is not None and m['unit'] == '%'
                   and m['formula_version'] == 'close_change.v1' and m['sample_n'] >= 2
                   and assess_inputs(m['pids'], reg, fresh, snap)['state'] == 'pass'
                   and w and w['kind'] == 'change' and w['start'] < w['end'] == m['as_of']
                   and (window is None or window == w), 'ineligible_mover')
            window = w
            order.append((-abs(m['value']), int(m['pids'][0][1:])))
        _check(order == sorted(order), 'mover_order')


def _same_json(left, right):
    # Python 的 True == 1；契约中的布尔值和整数不得互换。
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(_same_json(v, right[k]) for k, v in left.items())
    if isinstance(left, list):
        return len(left) == len(right) and all(_same_json(x, y) for x, y in zip(left, right))
    return left == right


def validate_analytics(analytics, *, ddata, registry, freshness, snapshot, require_version=1) -> dict:
    """候选校验只读取传入的同一轮对象。缺陷返回稳定原因，绝不回填或修正输入。"""
    errors = []
    try:
        a, snap, reg = analytics, snapshot, _registry(registry)
        _check(isinstance(a, dict) and type(require_version) is int and type(a.get('version')) is int
               and a['version'] == require_version == 1, 'unsupported_version')
        _check(isinstance(snap, dict) and _day(snap.get('as_of')) and _id(snap.get('build_id'))
               and a.get('generated_from_as_of') == snap['as_of']
               and a.get('source_build_id') == snap['build_id'], 'snapshot_lineage')
        _check(isinstance(ddata, dict) and _same_json(ddata.get('_snapshot'), snap)
               and isinstance(freshness, dict) and _same_json(ddata.get('_freshness'), freshness), 'p0_mismatch')
        _check(all(isinstance(a.get(k), dict) for k in _MAPS)
               and all(isinstance(a.get(k), list) for k in _LISTS), 'root_fields')
        _check(reg.keys() == freshness.keys() and all(isinstance(x, dict)
               and x.get('freshness_status') in STATUSES for x in freshness.values()), 'freshness_coverage')
        summary = build_health_summary(reg, freshness, snap)
        _check(_same_json(summary, a['health_summary']), 'health_summary_mismatch')
        counts = snap.get('counts', {})
        for k in ('registered', 'onboard'):
            name = k + '_item_count'
            _check(name not in counts or _same_json(counts[name], summary[k]), 'health_count_mismatch')
        frozen = {pid for pid, item in summary['items'].items() if item['frozen']}
        _safe(a, frozen, allow_health=True)
        evidence, metrics = a['evidence_index'], a['metrics']
        for ref, ev in evidence.items():
            _evidence(ref, ev, reg, snap)
        used = _rules(a['rules'], evidence, reg, freshness, snap)
        for key, m in metrics.items():
            try:
                _metric(key, m, evidence, reg, freshness, snap)
                used.update(m['evidence_refs'])
            except ValueError as exc:
                errors.append(str(exc) + (':' + key if _id(key) else ''))
        if not errors:
            _check(used == evidence.keys(), 'orphan_evidence')
            _ratios(metrics)
            _events(a, snap['as_of'], reg, freshness)
            _views(a, reg, freshness, snap)
    except ValueError as exc:
        errors.append(str(exc))
    except (AttributeError, KeyError, TypeError, ArithmeticError, RecursionError, IndexError):
        errors.append('malformed_analytics')
    return {'ok': not errors, 'errors': errors}


_CONFIG = {'指标.json': ('metrics', 'entities', 'periods'), '规则.json': ('rules',),
           '事件与主题.json': ('events', 'event_sources', 'news_themes'), '部门导读.json': ('dept_lens',)}
_SPEC = set('id pids mids fields op params window min_n unit formula_version quality_policy label view slot'.split())


def _object(pairs):
    obj = dict(pairs)
    _check(len(obj) == len(pairs), 'duplicate_config_key')
    return obj


def _config_specs(cfg):
    entities, periods = cfg['entities'], cfg['periods']
    _check(isinstance(entities, dict) and all(_id(k) and _text(v) for k, v in entities.items())
           and isinstance(periods, dict) and all(_id(k) and _day(v) for k, v in periods.items()), 'invalid_scope')
    specs = {}
    _check(isinstance(cfg['metrics'], list) and cfg['metrics'], 'empty_metrics')
    for m in cfg['metrics']:
        _check(isinstance(m, dict) and _SPEC <= m.keys(), 'missing_metric_config')
        key, pids, mids, fields = m['id'], m['pids'], m['mids'], m['fields']
        _check(_text(key) and _id(key.replace('{period}', 'period')) and key not in specs,
               'invalid_or_duplicate_metric_id')
        _check(_ids(pids, True) and all(map(_pid, pids)) and _ids(mids, True)
               and all(_MID.fullmatch(x) for x in mids), 'metric_dependencies')
        _check(isinstance(fields, dict) and set(fields) == set(pids)
               and all(_strings(v, required=True, unique=True) and len(v) >= 2 and v[0] == '数据日期'
                       for v in fields.values()), 'metric_fields')
        # 运算符、真实列及挂载点的登记由引擎按 OPERATORS 和本轮模块表复核。
        _check(_id(m['op']) and m['formula_version'] == m['op'] + '.v1'
               and isinstance(m['params'], dict) and isinstance(m['window'], dict)
               and _id(m['window'].get('kind')) and type(m['window'].get('size')) is int
               and m['window']['size'] > 0 and type(m['min_n']) is int and m['min_n'] > 0
               and all(_text(m[k]) for k in ('label', 'unit', 'view', 'slot'))
               and m['quality_policy'] in ('standard', 'diagnostic', 'audit')
               and (m['quality_policy'] == 'diagnostic') == (key.split('.')[0] in _DIAGNOSTICS), 'metric_config')
        specs[key] = m
    for spec in specs.values():
        params = spec['params']
        if 'numerator_id' in params or 'denominator_id' in params:
            pair = [params.get('numerator_id'), params.get('denominator_id')]
            _check(_ids(pair, True) and all(k in specs and 'numerator_id' not in specs[k]['params']
                   and spec['pids'] == specs[k]['pids'] for k in pair), 'config_ratio_reference')
    return specs


def validate_config_bindings(analytics, config):
    """核对展开后的配置血缘。空值也要保留登记身份，不能靠删项绕过候选门禁。"""
    specs = {m['id']: m for m in config['metrics']}
    seen = set()
    for key, metric in analytics['metrics'].items():
        template = key if key in specs else re.sub(r'\.(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|missing)\.',
                                                   '.{period}.', key)
        _check(template in specs, 'unregistered_metric')
        spec = specs[template]
        seen.add(template)
        _check(all(metric[k] == spec[k] for k in ('pids', 'mids', 'unit', 'formula_version')), 'metric_binding')
        if metric['value'] is not None:
            _check(metric['sample_n'] >= spec['min_n'], 'sample_below_minimum')
        for ref in metric['evidence_refs']:
            ev = analytics['evidence_index'][ref]
            _check(ev['fields'] == spec['fields'][ev['pid']], 'evidence_columns')
        for field in ('numerator_id', 'denominator_id'):
            _check(metric.get(field) == spec['params'].get(field), 'ratio_binding')
    _check(seen == specs.keys(), 'missing_metric')


def load_analytics_config(config_dir) -> dict:
    """白名单读取 UTF-8 无 BOM 配置，拒绝链接、重键、污染键、无效结构和悬挂引用。"""
    folder = Path(config_dir)
    _check(folder.is_dir() and not folder.is_symlink() and not getattr(folder, 'is_junction', lambda: False)(),
           'invalid_config_dir')
    cfg = {'version': 1}
    try:
        for name, keys in _CONFIG.items():
            path = folder / name
            _check(not path.is_symlink() and path.is_file() and path.resolve().parent == folder.resolve(),
                   'invalid_config_path')
            obj = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=_object)
            _safe(obj)
            _check(isinstance(obj, dict) and set(obj) == {'version', *keys}
                   and type(obj['version']) is int and obj['version'] == 1, 'invalid_config_root')
            cfg.update({k: obj[k] for k in keys})
        specs = _config_specs(cfg)
        _rules(cfg['rules'])
        _events(cfg)
        _slots(cfg['dept_lens'], specs, config=True)
    except (TypeError, KeyError, IndexError, AttributeError, ArithmeticError, RecursionError):
        raise ValueError('malformed_analytics_config') from None
    return cfg
