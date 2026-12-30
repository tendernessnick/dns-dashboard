"""P0 data contract. Standard library only; pure functions, no disk/network effects."""
import datetime as dt
from collections.abc import Mapping
from copy import deepcopy
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re

BEIJING = dt.timezone(dt.timedelta(hours=8))
DEFAULT_SLA = {'每日': 7, '每周': 16, '每月': 55, '每季': 125, '半年度': 220, '每年': 420}
PAUSED_PIDS = frozenset()
FROZEN_PIDS = frozenset('P' + str(i) for i in range(275, 286))
FRESHNESS_STATUSES = frozenset(('fresh', 'stale', 'static', 'pending', 'source_silent', 'exempt', 'unknown'))


def normalize_pid(value):
    m = re.fullmatch(r'P0*(\d+)', str(value or '').strip(), re.I)
    if not m or int(m[1]) <= 0:
        raise ValueError('invalid_pid: ' + str(value))
    return 'P' + str(int(m[1]))


def partition_collection_evidence(raw_evidence, registered_pids=None):
    """Return {dataset_evidence, collector_evidence} without mutating the input.

    Numeric dataset IDs normalize via normalize_pid; optionally require registration.
    Suffixed collector IDs retain their original spelling and audit payload, never
    inheriting/overwriting the numeric parent's clocks or health. Invalid keys and
    conflicting numeric aliases fail closed instead of discarding evidence.
    """
    if raw_evidence is None:
        raw_evidence = {}
    if not isinstance(raw_evidence, Mapping):
        raise ValueError('invalid_collection_evidence: expected mapping')
    registered = ({normalize_pid(pid) for pid in registered_pids}
                  if registered_pids is not None else None)
    datasets, collectors = {}, {}
    for key, entry in raw_evidence.items():
        if not isinstance(key, str):
            raise ValueError('invalid_pid: ' + str(key))
        if re.fullmatch(r'P0*[0-9]+[A-Za-z][A-Za-z0-9_-]*', key):
            # Match the collector form, but P0 is not a valid numeric parent.
            parent = re.match(r'P([0-9]+)', key)[1]
            normalize_pid('P' + parent)
            target, name = collectors, key
        else:
            name = normalize_pid(key)
            if registered is not None and name not in registered:
                raise ValueError('unregistered_pid: ' + name)
            target = datasets
        if not isinstance(entry, Mapping):
            raise ValueError('invalid_collection_evidence: ' + key)
        copied = deepcopy(dict(entry))
        if name in target and target[name] != copied:
            raise ValueError('conflicting_collection_evidence: ' + name)
        target[name] = copied
    return {'dataset_evidence': datasets, 'collector_evidence': collectors}


def registry_index(rows):
    result = {}
    for row in rows:
        pid = normalize_pid(row.get('P号'))
        if pid in result:
            raise ValueError('duplicate_registry_pid: ' + pid)
        result[pid] = dict(row, P号=pid)
    return result


def index_csv_datasets(paths):
    """Index active paths supplied by caller; archives are never active datasets."""
    result = {}
    for path in sorted(str(p) for p in paths):
        parts = path.replace('\\', '/').split('/')
        if '_归档' in parts or '验证' in parts:
            continue
        match = re.search(r'-P(\d+)-.*\.csv$', parts[-1], re.I)
        if not match:
            continue
        pid = normalize_pid('P' + match[1])
        if pid in result:
            raise ValueError('duplicate_active_csv: %s (%s, %s)' % (pid, result[pid], path))
        result[pid] = path
    return result


def compute_counts(registry_rows, csv_paths, loaded_pids):
    reg = registry_index(registry_rows)
    csvs = index_csv_datasets(csv_paths)
    loaded = [normalize_pid(p) for p in loaded_pids]
    if len(loaded) != len(set(loaded)) or not set(loaded) <= set(csvs):
        raise ValueError('invalid_loaded_csv_series')
    if not set(csvs) <= set(reg):
        raise ValueError('unregistered_csv: ' + ','.join(sorted(set(csvs) - set(reg))))
    return {'registered_item_count': len(reg),
            'onboard_item_count': sum(r.get('状态', '').strip() == '在板' for r in reg.values()),
            'csv_dataset_count': len(csvs), 'loaded_csv_series_count': len(loaded)}


def parse_date(value):
    if isinstance(value, dt.datetime):
        return value.astimezone(BEIJING).date() if value.tzinfo else value.date()
    if isinstance(value, dt.date):
        return value
    text = str(value or '').strip()
    if not text or not re.match(r'^\d{4}-\d{2}-\d{2}(?:$|[T ])', text):
        return None
    try:
        if len(text) == 10:
            return dt.date.fromisoformat(text)
        stamp = dt.datetime.fromisoformat(text.replace('Z', '+00:00'))
        return stamp.astimezone(BEIJING).date() if stamp.tzinfo else stamp.date()
    except ValueError:
        return None


def news_day(item):
    """仅使用有年份的原始发布日期，时间戳按北京时间换日。"""
    for key in ('iso', 'published_at', 'date'):
        day = parse_date(item.get(key))
        if day:
            return day.isoformat()
    return ''


def normalize_build_context(build_context=None, *, now=None):
    ctx = dict(build_context or {})
    value = ctx.get('generated_at') or now
    if value is None:
        raise ValueError('generated_at_required: caller must supply its single build clock')
    stamp = value if isinstance(value, dt.datetime) else dt.datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    if stamp.tzinfo is None or stamp.utcoffset() is None:
        raise ValueError('generated_at_requires_timezone')
    day = stamp.astimezone(BEIJING).date().isoformat()
    if ctx.get('as_of') and ctx['as_of'] != day:
        raise ValueError('as_of_must_match_generated_at_in_Beijing')
    ctx.update(generated_at=stamp.isoformat(), as_of=day)
    ctx.setdefault('build_id', stamp.astimezone(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    if not isinstance(ctx['build_id'], str) or not re.fullmatch(r'[A-Za-z0-9_.-]+', ctx['build_id']):
        raise ValueError('invalid_build_id')
    if ctx.get('gate_level') not in (None, 'pass', 'degraded', 'blocked'):
        raise ValueError('invalid_gate_level')
    return ctx


def verification_result(pair):
    """Old Chinese results and new machine status share one authoritative category."""
    text = str(pair.get('结果') or '')
    if text.startswith('偏差'):
        return 'deviation'
    if text.startswith('取数失败'):
        return 'fetch_failed'
    if text.startswith('待对齐'):
        return 'pending_alignment'
    machine = pair.get('status')
    if text in ('通过', '一致') or text.startswith('一致（'):
        return machine if machine in ('deviation', 'fetch_failed', 'pending_alignment') else 'pass'
    return machine if machine in ('pass', 'deviation', 'fetch_failed', 'pending_alignment') else 'pending_alignment'


def summarize_verification(pairs):
    names = {'pass': '通过', 'deviation': '偏差', 'fetch_failed': '取数失败', 'pending_alignment': '待对齐'}
    result = dict.fromkeys(names.values(), 0)
    for pair in pairs.values():
        result[names[verification_result(pair)]] += 1
    return result


def verification_status(pair, as_of, max_age_days=7):
    if not pair:
        return 'not_checked'
    result = verification_result(pair)
    day = parse_date(pair.get('checked_at') or pair.get('时间'))
    ref = parse_date(as_of)
    if result != 'pass':
        return result
    if not day or not ref or day > ref:
        return 'not_checked'
    return 'expired' if (ref - day).days > max_age_days else 'pass'


def _positive_days(value, default=None):
    if value in (None, ''):
        return default
    n = int(value)
    if n <= 0:
        raise ValueError('sla_days_must_be_positive')
    return n


def evaluate_freshness(registry_row, evidence, as_of, *, verification=None, retained=None):
    """Evidence clocks describe selected display payload; no mtime/build-date inference."""
    day = parse_date(as_of)
    if day is None:
        raise ValueError('invalid_as_of')
    ev = dict(evidence or {})
    reasons = list(ev.get('degraded_reasons') or [])
    clocks = {}
    for key in ('period_date', 'published_at', 'collected_at'):
        raw = ev.get(key)
        parsed = parse_date(raw)
        if raw and parsed is None:
            reasons.append('invalid_' + key)
        clocks[key] = (parsed.isoformat() if key == 'period_date' else str(raw)) if raw and parsed else None
    if clocks['collected_at']:
        try:
            stamp = dt.datetime.fromisoformat(clocks['collected_at'].replace('Z', '+00:00'))
            if stamp.tzinfo is None:
                raise ValueError()
        except ValueError:
            clocks['collected_at'] = None
            reasons.append('collection_clock_unknown')
    basis = registry_row.get('新鲜度依据') or 'period_date'
    if basis not in ('period_date', 'published_at', 'collected_at'):
        raise ValueError('invalid_freshness_basis: ' + str(basis))
    sla = _positive_days(registry_row.get('新鲜度SLA天'), DEFAULT_SLA.get(registry_row.get('更新频率')))
    collect_sla = _positive_days(registry_row.get('采集SLA天'))
    anchor = parse_date(clocks.get(basis))
    age = (day - anchor).days if anchor else None
    if age is not None and age < 0:
        reasons.append('future_' + basis)
        age = None  # Forecast targets are not publication evidence.
    # 期末日行情不因重新构建跨过零点而成为已核实收盘值。使用证据时钟，绝不使用文件修改日期。
    # 预测/公告按发布日期判断，盘中、月度等不同语义也不套用日收盘规则。
    observed = parse_date(clocks['collected_at'])
    if (age is not None and basis == 'period_date' and observed and anchor > observed
            and registry_row.get('状态') == '在板' and registry_row.get('更新频率') == '每日'
            and registry_row.get('主键类型') == '时序' and registry_row.get('日期语义') == '数据所属期期末'
            and ev.get('has_payload')):
        reasons.append('period_after_collection')
        age = None
    overdue = max(0, age - sla) if age is not None and sla is not None else None
    raw_collect = ev.get('collect_status', 'unknown')
    aliases = {'成功': 'success', '失败': 'failed', '静默': 'silent', '跳过': 'skipped'}
    collect = aliases.get(raw_collect, raw_collect)
    if collect not in ('success', 'failed', 'silent', 'skipped', 'unknown'):
        collect = 'unknown'
    if collect == 'failed':
        reasons.append('collection_failed')
    verify = verification_status(verification, as_of)
    if verify in ('deviation', 'fetch_failed', 'pending_alignment', 'expired'):
        reasons.append('verification_' + verify)
    cday = parse_date(clocks['collected_at'])
    if cday and cday > day:
        reasons.append('future_collected_at')
        clocks['collected_at'], cday = None, None
    collection_stale = bool(collect_sla and cday and (day - cday).days > collect_sla)
    if collection_stale:
        reasons.append('collection_stale')
    if collect_sla and not cday:
        reasons.append('collection_clock_unknown')
    state = (registry_row.get('状态') or '').strip()
    if state == '静态维护':
        status = 'static'
    elif state != '在板':
        status = 'exempt'
        reasons.append('onboarding_not_approved' if registry_row.get('P号') in FROZEN_PIDS else 'not_onboard')
    elif not ev.get('has_payload'):
        status = 'pending'
        reasons.append('no_payload')
    elif (ev.get('waiting_source') is True and ev.get('waiting_evidence')
          and (not ('waiting_until' in ev or 'waiting_period' in ev)
               or (ev.get('waiting_period') == clocks['period_date']
                   and (parse_date(ev.get('waiting_until')) or day) > day
                   and cday and cday <= day and collect == 'success'
                   and not collection_stale and anchor and anchor <= day))):
        status = 'pending'
        reasons.append('waiting_source_publication')
    elif overdue or collection_stale:
        status = 'stale'
        if overdue:
            reasons.append('data_stale')
    elif collect == 'silent':
        status = 'source_silent'
    elif anchor is None or age is None or sla is None or (collect_sla and not cday):
        status = 'unknown'
        reasons.append('clock_unknown')
    else:
        status = 'fresh'
    keep = dict(retained or {})
    if keep.get('retained_previous'):
        if not keep.get('retained_from_build_id') or not keep.get('evidence_ref'):
            raise ValueError('retained_previous_requires_build_id_and_evidence_ref')
        reasons.extend(keep.get('degraded_reasons') or [])
    return dict(clocks, freshness_basis=basis, freshness_status=status, age_days=age,
                sla_days=sla, overdue_days=overdue, collect_status=collect,
                verification_status=verify, degraded_reasons=list(dict.fromkeys(reasons)),
                retained_previous=bool(keep.get('retained_previous')),
                retained_fields=list(keep.get('retained_fields') or []),
                retained_dates=dict(keep.get('retained_dates') or {}),
                retained_futures=bool(keep.get('retained_futures')),
                retained_from_build_id=keep.get('retained_from_build_id') if keep.get('retained_previous') else None)


def toplist_sample_stats(rows, *, price_column='价格USD', title_column='标题', currency='USD'):
    if currency != 'USD':
        raise ValueError('toplist_currency_mismatch')
    prices, ranks, anker = [], set(), 0
    for row in rows:
        rank = str(row.get('排名') or '').strip()
        try:
            number = Decimal(rank)
            if not number.is_finite() or number <= 0 or number != number.to_integral_value():
                raise ValueError()
        except (InvalidOperation, ValueError):
            raise ValueError('invalid_toplist_rank: ' + rank) from None
        if number in ranks:
            raise ValueError('duplicate_toplist_rank: ' + rank)
        ranks.add(number)
        anker += 'anker' in str(row.get(title_column) or '').lower()
        try:
            value = Decimal(str(row.get(price_column) or ''))
        except InvalidOperation:
            continue
        if value.is_finite() and value > 0:
            prices.append(value)
    prices.sort()
    n = len(prices)
    def money(value):
        return float(value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))
    return {'total': len(rows), 'anker_count': int(anker), 'priced_count': n,
            'min_price': money(prices[0]) if n else None,
            'max_price': money(prices[-1]) if n else None,
            'median_price': money((prices[(n - 1) // 2] + prices[n // 2]) / 2) if n else None,
            'avg_price': money(sum(prices) / n) if n else None, 'currency': currency}


def build_snapshot(build_context, counts, freshness, registry_rows, *, data_as_of=None):
    ctx = normalize_build_context(build_context)
    onboard = {p for p, row in registry_index(registry_rows).items() if row.get('状态') == '在板'}
    summary = dict.fromkeys(('stale', 'failed', 'deviation', 'silent', 'total_degraded_items'), 0)
    degraded = set()
    for pid in onboard:
        item = freshness.get(pid, {})
        flags = {'stale': item.get('freshness_status') == 'stale' or 'collection_stale' in item.get('degraded_reasons', []),
                 'failed': item.get('collect_status') == 'failed',
                 'deviation': item.get('verification_status') == 'deviation',
                 'silent': item.get('collect_status') == 'silent'}
        for k, value in flags.items():
            summary[k] += int(value)
        if (flags['stale'] or flags['failed'] or bool(item.get('retained_previous'))
                or 'future_period_date' in (item.get('degraded_reasons') or [])
                or 'period_after_collection' in (item.get('degraded_reasons') or [])
                or 'value_suspect' in item.get('degraded_reasons', [])
                or item.get('verification_status') in ('deviation', 'fetch_failed', 'pending_alignment', 'expired')):
            degraded.add(pid)
    summary['total_degraded_items'] = len(degraded)
    inferred = 'degraded' if degraded else 'pass'
    requested = ctx.get('gate_level')
    # Context can escalate, never suppress known on-board degradation.
    gate = 'blocked' if requested == 'blocked' else 'degraded' if requested == 'degraded' or inferred == 'degraded' else 'pass'
    return {'schema_version': 1, 'build_id': ctx['build_id'], 'generated_at': ctx['generated_at'],
            'as_of': ctx['as_of'], 'data_as_of': data_as_of, 'counts': dict(counts),
            'gate_level': gate, 'degraded_summary': summary}
