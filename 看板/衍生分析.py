"""同一构建的有效输入 -> DDATA._analytics v1。配置与数据的 I/O 只归生成器。"""
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal as D, DecimalException, ROUND_HALF_UP
from importlib.machinery import PathFinder, SourceFileLoader
from importlib.util import module_from_spec
from ipaddress import ip_address
from math import isfinite
from os.path import dirname
import re
from statistics import mean, median, stdev
from urllib.parse import urlsplit


# 与 _data_contract.FROZEN_PIDS 对齐；直接加载本模块的纯计算测试不依赖采集脚本目录。
FROZEN_PIDS = frozenset(f'P{i}' for i in range(275, 286))
DIAGNOSTICS = {'A24': ('paired_coverage', {'P31', 'P32', 'P39', 'P40'}),
               'A27': ('project_coverage', {'P93', 'P94'})}
STATUSES = ('fresh', 'stale', 'static', 'pending', 'source_silent', 'exempt', 'unknown')
PRICE_UNITS = {'P21': '元', 'P26': '美元/吨', 'P27': '元/吨', 'P36': '美元/桶',
               'P30': '元/克', 'P52': '元/千克'}
PEER_OPS = {'parent_share', 'peer_growth', 'single_quarter', 'ttm', 'turn_days',
            'cr5', 'segment_yoy', 'segment_mix'}
BUSINESS_DATE = '数据日期'
CLOSE = '数值'
REVENUE, PROFIT = '营收亿元', '净利亿元'
QUARTERS = ('03-31', '06-30', '09-30', '12-31')
SAFE_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.-]*')
PID = re.compile(r'P[1-9][0-9]*')


def _check(condition, reason):
    if not condition:
        raise ValueError('analytics: ' + reason)


def _date(text):
    if isinstance(text, str) and len(text) == 10:
        try:
            day = date.fromisoformat(text)
            if day.isoformat() == text:
                return day
        except ValueError:
            pass
    return None


def _clock(text):
    if not isinstance(text, str):
        return None
    if len(text) == 10:
        return _date(text)
    try:
        stamp = datetime.fromisoformat(text.replace('Z', '+00:00'))
        if stamp.tzinfo is not None:
            return stamp.astimezone(timezone(timedelta(hours=8))).date()
    except (ValueError, OverflowError):
        pass
    return None


def _month(day, offset):
    year, m = divmod(day.year * 12 + day.month - 1 + offset, 12)
    return date(year, m + 1, monthrange(year, m + 1)[1])


def _number(raw):
    if isinstance(raw, bool) or raw is None:
        return None
    text = str(raw).strip().removesuffix('%')
    if not re.fullmatch(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?', text):
        return None
    try:
        x = D(text)
        if x.is_finite() and isfinite(float(x)) and (not x or float(x) != 0):
            return x
    except (DecimalException, ValueError, OverflowError):
        pass
    return None


def _positive(x):
    return x is not None and x > 0


def _public_url(text):
    if not isinstance(text, str) or re.search(r'[\s<>\\\x00-\x1f]', text):
        return False
    try:
        parts = urlsplit(text)
        host = (parts.hostname or '').rstrip('.')
        if (parts.scheme not in ('http', 'https') or parts.username is not None or
                parts.password is not None or parts.port not in (None, 80, 443) or
                re.search(r'(?i)(?:^|[&?])(token|key|password|signature|secret)=', parts.query)):
            return False
    except ValueError:
        return False
    try:
        return ip_address(host).is_global
    except ValueError:
        return bool(re.fullmatch(r'(?:[a-z0-9-]+\.)+[a-z]{2,}', host)
                    and not host.endswith(('.internal', '.local', '.localhost', '.lan')))


def _frozen(pid, registry, freshness):
    if pid in FROZEN_PIDS:
        return True
    for source in (registry.get(pid), freshness.get(pid)):
        if isinstance(source, dict) and (source.get('onboarding_not_approved') or
                'onboarding_not_approved' in (source.get('degraded_reasons') or [])):
            return True
    return False


class _LocalGate:
    """仅在同目录治理模块缺席时启用。未知状态、无时钟或缺留值标记均不放行。"""
    @staticmethod
    def assess_inputs(pids, registry, freshness, snapshot):
        blocked, unchecked = [], False
        today = _date(snapshot['as_of'])
        for pid in pids:
            r, f = registry.get(pid) or {}, freshness.get(pid) or {}
            basis, sla = f.get('freshness_basis'), f.get('sla_days')
            anchor = _clock(f.get(basis)) if basis in ('period_date', 'published_at', 'collected_at') else None
            collected = _clock(f.get('collected_at'))
            collect_sla = str(r.get('采集SLA天') or '').strip()
            verify = f.get('verification_status')
            valid = (not _frozen(pid, registry, freshness) and r.get('状态') == '在板' and
                     f.get('freshness_status') == 'fresh' and f.get('retained_previous') is False and
                     not any(f.get(k) for k in ('retained_fields', 'retained_dates', 'retained_futures',
                                                'retained_from_build_id', 'value_suspect')) and
                     f.get('collect_status') == 'success' and f.get('degraded_reasons') == [] and
                     verify in ('pass', 'not_checked') and anchor and type(sla) is int and sla > 0 and
                     0 <= (today - anchor).days <= sla and f.get('age_days') == (today - anchor).days and
                     f.get('overdue_days') == 0 and collected and collected <= today and
                     len(f['collected_at']) > 10 and (not collect_sla or collect_sla.isdigit() and
                     int(collect_sla) > 0 and (today - collected).days <= int(collect_sla)) and
                     all(not f.get(k) or (_clock(f[k]) and _clock(f[k]) <= today)
                         for k in ('published_at', 'period_date')))
            if not valid:
                blocked.append(pid)
            unchecked |= verify == 'not_checked'
        return dict(state='blocked' if blocked else 'not_checked' if unchecked else 'pass',
                    reason_codes=['ineligible_input'] if blocked else [], blocked_pids=blocked)

    @staticmethod
    def build_health_summary(registry, freshness, snapshot):
        items = {}
        for pid, row in registry.items():
            f = freshness.get(pid) or {}
            status = f.get('freshness_status')
            items[pid] = dict(onboard=row.get('状态') == '在板', frozen=_frozen(pid, registry, freshness),
                              retained=f.get('retained_previous') is True,
                              status=status if status in STATUSES else 'unknown')
        values = items.values()
        by_status = Counter(item['status'] for item in values)
        return dict(registered=len(items), onboard=sum(x['onboard'] for x in values),
                    by_status={k: by_status[k] for k in STATUSES}, retained=sum(x['retained'] for x in values),
                    unknown=by_status['unknown'], frozen=sum(x['frozen'] for x in values),
                    blocked_union=sum(x['retained'] or x['frozen'] or x['status'] == 'unknown' for x in values),
                    items=items)


class _ReadOnlySource(SourceFileLoader):
    def get_code(self, fullname):
        return self.source_to_code(self.get_data(self.path), self.path)


def _governance():
    # 不能把治理模块内部异常当作模块缺席，也不从其他工作区复用同名代码。
    spec = PathFinder.find_spec('分析治理', [dirname(__file__)])
    if spec is None:
        return _LocalGate
    module = module_from_spec(spec)
    # 只从同目录源代码装载，不由导入器生成字节码文件。
    _ReadOnlySource(spec.name, spec.origin).exec_module(module)
    return module


class _Gap(Exception):
    """单个指标可解释的资料缺口；配置、代码或契约损坏不走这条分支。"""


class _Blocked(_Gap):
    pass


def _need(condition, reason):
    if not condition:
        raise _Gap(reason)


def _ratio(x, base):
    _need(x is not None and _positive(base), '缺有效值或正分母')
    return D(100) * x / base


def _growth(x, base):
    return _ratio(x, base) - 100


def _period(start, end, basis, kind='change'):
    return dict(kind=kind, start=start.isoformat(), end=end.isoformat(), basis=basis)


class _Run:
    """所有缓存只在一次调用中存在。治理判定发生在读取原行、日期和样本之前。"""
    def __init__(self, tables, series, registry, freshness, snapshot, tops, gate):
        self.tables, self.series, self.tops = tables, series, tops
        self.registry, self.freshness, self.snapshot = registry, freshness, snapshot
        self.today, self.build_id = _date(snapshot.get('as_of')), snapshot.get('build_id')
        _check(self.today and isinstance(self.build_id, str) and SAFE_ID.fullmatch(self.build_id), 'invalid_snapshot')
        if isinstance(series, dict) and '_snapshot' in series:
            _check(series['_snapshot'].get('build_id') == self.build_id and
                   series['_snapshot'].get('as_of') == snapshot['as_of'], 'series_snapshot_mismatch')
        _check(snapshot.get('schema_version', 1) == 1 and type(snapshot.get('schema_version', 1)) is int,
               'invalid_snapshot_version')
        if snapshot.get('data_as_of') is not None:
            data_day = _date(snapshot['data_as_of'])
            _check(data_day and data_day <= self.today, 'invalid_data_clock')
        self.gate = gate
        self.observations, self.periods, self.pending = {}, {}, {}
        self.prices, self.strips, self.index, self.evidence_keys = {}, {}, {}, {}

    def allowed(self, pid):
        _check(isinstance(pid, str) and PID.fullmatch(pid), 'invalid_pid')
        _check(not _frozen(pid, self.registry, self.freshness), 'onboarding_not_approved: ' + pid)

    def assess(self, pids):
        for pid in pids:
            self.allowed(pid)
        result = self.gate.assess_inputs(list(pids), self.registry, self.freshness, self.snapshot)
        _check(isinstance(result, dict) and result.get('state') in ('pass', 'not_checked', 'blocked'),
               'invalid_input_assessment')
        state = 'blocked' if result.get('blocked_pids') else result['state']
        # 治理实现决定资格上限；拒绝矛盾状态和带有异常标志的伪通过输入。
        for pid in pids:
            f = self.freshness.get(pid) or {}
            if (self.registry.get(pid, {}).get('状态') != '在板' or f.get('freshness_status') != 'fresh'
                    or f.get('retained_previous') is not False or f.get('collect_status') != 'success'
                    or f.get('degraded_reasons') != [] or f.get('verification_status') not in ('pass', 'not_checked')
                    or any(f.get(k) for k in ('retained_fields', 'retained_dates', 'retained_futures',
                                              'retained_from_build_id', 'value_suspect'))):
                return 'blocked'
            if any(f.get(k) and (not _clock(f[k]) or _clock(f[k]) > self.today)
                   for k in ('published_at', 'collected_at', 'period_date')):
                return 'blocked'
            if state == 'pass' and f['verification_status'] == 'not_checked':
                state = 'not_checked'
        return state

    def rows(self, pid):
        if pid not in self.observations:
            headers, raw = self.tables.get(pid, ([], []))
            _check(len(set(headers)) == len(headers), 'duplicate_columns: ' + pid)
            pairs = [(_date(row.get(BUSINESS_DATE)), row) for row in raw]
            if any(d and d > self.today for d, _ in pairs):
                raise _Blocked(pid + ' 含评估日以后的观测')
            # 同表的数值投影必须属于本轮；两列均空的记录日仍归原表分母。
            projected = self.series.get(pid)
            if projected and raw and 'cols' in projected and 'rows' in projected:
                cols = projected['cols']
                if set(cols) <= set(headers) and all(all(c in r for c in cols) for _, r in pairs):
                    values = []
                    for d, row in pairs:
                        nums = [_number(row.get(k)) for k in cols]
                        if any(v is not None for v in nums):
                            values.append([row[BUSINESS_DATE]] + [None if v is None else float(v) for v in nums])
                    values.sort(key=lambda xs: xs[0])
                    _check(values == projected['rows'], 'table_series_mismatch: ' + pid)
            self.observations[pid] = (set(headers), sorted(pairs, key=lambda x: x[0] or date.min))
        return self.observations[pid]


class _Sample:
    """一项标量的本地工作区。成功时同时交付窗口、样本量和每个依赖的取证范围。"""
    def __init__(self, run, spec, period=None):
        self.run, self.spec, self.period = run, spec, period
        self.params, self.pids = spec['params'], spec['pids']
        self.m, self.pid = self.params['measure'], self.pids[0]
        self.kind, self.size = spec['window']['kind'], spec['window']['size']
        self.n, self.as_of, self.compare = 0, None, None
        self.notes, self.ranges, self.urls = [], {}, {}
        self.selector = spec['formula_version']

    def rows(self, pid):
        headers, rows = self.run.rows(pid)
        missing = set(self.spec['fields'][pid]) - headers
        _need(not missing, pid + ' 缺列：' + '、'.join(sorted(missing)))
        _need(rows, pid + ' 无原始样本')
        return rows

    def dated(self, pid=None, *, quarterly=False, monthly=False):
        pid = pid or self.pid
        result = {}
        duplicates = 0
        for d, row in self.rows(pid):
            _need(d, pid + ' 日期无效')
            if quarterly and d.isoformat()[5:] not in QUARTERS:
                continue
            if monthly:
                _need(d == _month(d, 0), pid + ' 月频日期不是月末')
            if d in result:
                _need(row == result[d], pid + ' 同期存在冲突记录')
                duplicates += 1
            result[d] = row
        if duplicates:
            self.notes.append(f'{pid} 相同记录去重 {duplicates} 条')
        _need(result, pid + ' 无对应期末记录')
        return result

    def sample(self, days, *, n=None, compare=True, kind='change', basis=None):
        days = sorted(set(days))
        self.n = len(days) if n is None else n
        _need(days, '缺少合格观测')
        self.as_of = days[-1]
        self.ranges = {pid: (days[0], days[-1]) for pid in self.pids}
        if compare and len(days) > 1:
            self.compare = _period(days[0], days[-1], basis or self.kind, kind)

    def require_n(self):
        required = self.spec['min_n']
        _need(self.n >= required, f'样本不足：{self.n}/{required}')

    def evidence(self, key):
        refs = []
        for pid in self.pids:
            start, end = self.ranges[pid]
            _check(start <= end <= self.run.today, 'invalid_evidence_period')
            records = self.urls.get(pid) or [(start, end, None)]
            for left, right, url in records:
                fingerprint = (pid, tuple(self.spec['fields'][pid]), left, right, self.selector, url)
                if fingerprint in self.run.evidence_keys:
                    ref = self.run.evidence_keys[fingerprint]
                    if ref not in refs:
                        refs.append(ref)
                    continue
                # 证据只在本次构建的索引内编号；相同指纹复用同一引用，规则仍用 E.ref.*。
                ref = f'E.{len(self.run.evidence_keys) + 1}'
                self.run.evidence_keys[fingerprint] = ref
                _check(ref not in self.run.index and (url is None or _public_url(url)), 'invalid_evidence')
                self.run.index[ref] = {'pid': pid, 'fields': list(self.spec['fields'][pid]),
                                       'from': left.isoformat(), 'to': right.isoformat(), 'source_id': pid,
                                       'build_id': self.run.build_id, 'selector': self.selector, 'source_url': url}
                refs.append(ref)
        _check(refs and len(refs) == len(set(refs)) and
               {self.run.index[k]['pid'] for k in refs} == set(self.pids), 'uncovered_dependency: ' + key)
        return refs


def _quotes(s, pid):
    """中间价与收盘两套口径。同日先分报价类型再去重，不默选冲突记录。"""
    if pid not in s.run.prices:
        values, rejected, duplicates, breaks, invalid = {}, 0, 0, [], set()
        currency = pid == 'P21'
        field = '中间价' if currency else CLOSE
        for day, row in s.rows(pid):
            _need(day, pid + ' 报价日期无效')
            note = str(row.get('备注') or '')
            if re.search('复牌|口径变更|不可比|口径断点|换合约', note):
                breaks.append(day)
            if re.search('实时|盘中|停牌|停市|休市|暂停报价|无成交|未收盘|非收盘|预测', note):
                rejected += 1
                continue
            if not currency and '收盘' not in note:
                invalid.add(day)
                rejected += 1
                continue
            if currency and note and '中间价' not in note:
                invalid.add(day)
                rejected += 1
                continue
            _need(row.get('单位') == PRICE_UNITS[pid], pid + ' 报价单位不符')
            value = _number(row.get(field))
            if not _positive(value):
                invalid.add(day)
                rejected += 1
                continue
            if day in values:
                _need(value == values[day], pid + ' 同日报价冲突')
                duplicates += 1
            values[day] = value
        _need(values, pid + ' 无合格报价')
        _need(not invalid or max(invalid) < max(values), pid + ' 末次报价无效或口径不明')
        if breaks:
            values = {d: x for d, x in values.items() if d >= max(breaks)}
            _need(values, pid + ' 口径断点后无报价')
        sla = s.run.freshness.get(pid, {}).get('sla_days')
        if type(sla) is int and (s.run.today - max(values)).days > sla:
            raise _Blocked(pid + ' 最后合格报价超期')
        s.run.prices[pid] = values, rejected, duplicates
    values, rejected, duplicates = s.run.prices[pid]
    if rejected or duplicates:
        s.notes.append(f'{pid} 全表剔除非合格报价 {rejected} 条，同值去重 {duplicates} 条')
    if pid == 'P27':
        s.notes.append('主连合约含换月拼接与供应通道变化，保留原报价。')
    return values


def _history(s):
    if s.kind == 'closes':
        values = _quotes(s, s.pid)
        s.notes.append('供应商标记的收盘价，排除实时点；收盘次数不等于自然年。')
    else:
        rows = s.dated(monthly=True)
        field = s.params['field']
        units = {'点', '指数', ''} if field == CLOSE else {'%', ''}
        values = {d: _number(row.get(field)) if row.get('单位', '') in units else None for d, row in rows.items()}
    end = max(values)
    if s.kind == 'calendar_months':
        days = [_month(end, -i) for i in range(s.size, 0, -1)]
        days = [d for d in days if values.get(d) is not None]
    else:
        days = [d for d in values if d < end and values[d] is not None][-s.size:]
        if s.kind == 'observations' and days:
            gaps = (end.year - days[0].year) * 12 + end.month - days[0].month - len(days)
            s.notes.append(f'前 {len(days)} 次月度观测，期间缺 {gaps} 个月，不作插值。')
    s.sample(days + [end], n=len(days), compare=False)
    s.notes.append('排除当期，历史位置不代表涨跌概率。')
    if days:
        s.compare = _period(days[0], days[-1], s.kind, 'history')
    _need(values[end] is not None, '当期缺值')
    _need(len(days) == s.size and s.size >= 2, f'历史不足：{len(days)}/{s.size}')
    s.selector = f'last_{s.size + 1}_' + ('positive_closes' if s.kind == 'closes' else s.kind) + '.v1'
    current, history = values[end], [values[d] for d in days]
    if s.m == 'H':
        return D(sum(100 if x < current else 50 if x == current else 0 for x in history)) / len(history)
    sd = stdev(history)
    _need(sd, 'zero_variance：历史标准差为零')
    return (current - mean(history)) / sd


def _monthly(s):
    op = s.spec['op']
    rows = s.dated(monthly=True)
    end = max(rows)
    field = s.spec['fields'][s.pid][1]
    if op == 'seasonal':
        offsets = [12 * j for j in range(1, s.size + 1)]
    elif s.m == 'three_month':
        offsets = list(range(1, 6))
    else:
        offsets = [] if s.m == 'gap' else [12]
    days = [_month(end, -i) for i in [0] + offsets]
    xs = [_number(rows.get(d, {}).get(field)) for d in days]
    n = sum(x is not None for x in xs[1 if op == 'seasonal' else 0:])
    s.sample(days, n=n)
    _need(None not in xs, '缺当期、连续月份或上年同月')
    if op == 'pmi_gap':
        return xs[0] - (s.params['threshold'] if s.m == 'gap' else xs[1])
    if op == 'seasonal':
        s.compare = _period(days[-1], days[1], 'same_month', 'history')
        base = median(xs[1:])
        return base if s.m == 'median' else xs[0] - base
    _need(all(rows[d].get('单位') == '百万美元' and x >= 0 for d, x in zip(days, xs)), '名义零售额单位或金额异常')
    s.notes.append('美国电子及家电门店季调名义零售额，不能拆为单一渠道或配件。')
    return _growth(xs[0], xs[1]) if s.m == 'yoy' else _growth(sum(xs[:3]), sum(xs[3:]))


def _spread(s):
    sources = []
    for pid in s.pids:
        field = s.spec['fields'][pid][1]
        vals = {d: _number(r.get(field)) for d, r in s.dated(pid, monthly=True).items()
                if '合并发布口径' not in (r.get('备注') or '')}
        sources.append({d: x for d, x in vals.items() if x is not None})
    a, b = sources
    common = a.keys() & b.keys()
    _need(common, '无共同月份')
    end = max(common)
    start = _month(end, -1)
    s.sample([end] + ([start] if s.size == 2 and start in common else []))
    s.notes.append('按最后共同有效月对照，不能据此推断企业毛利。')
    s.require_n()
    if s.m == 'spread':
        return a[end] - b[end]
    if s.m == 'change':
        return (a[end] - b[end]) - (a[start] - b[start])
    seq = a if s.m == 'manufacturing' else b
    return seq[end] - seq[start]


def _common(s):
    quotes = {pid: _quotes(s, pid) for pid in s.pids}
    common = sorted(set.intersection(*(set(xs) for xs in quotes.values())))
    _need(common, '无共同报价日')
    end = common[-1]
    if s.kind == 'calendar_days':
        start = end - timedelta(days=s.size)
        days = [start, end] if start in common else [end]
    else:
        days = common[-s.size - 1:]
    s.sample(days)
    s.require_n()
    start = days[0]
    _need(all((s.run.today - end).days <= s.run.freshness[p].get('sla_days', 0) for p in s.pids),
          '最新共同报价超过对应时限')
    s.notes.append('外盘折算参考；同日不代表同步成交，未计运费、税费、合同与实际用量。')
    if s.m == 'return' and s.spec['op'] == 'common_return':
        seq = quotes[s.params['target']]
        return _growth(seq[end], seq[start])
    price, fx = quotes['P26'], quotes['P21']
    r, f = price[end] / price[start] - 1, fx[end] / fx[start] - 1
    return {'start': price[start] * fx[start], 'end': price[end] * fx[end],
            'price': 100 * r, 'fx': 100 * f, 'interaction': 100 * r * f,
            'return': 100 * (r + f + r * f), 'difference': 100 * (f + r * f)}[s.m]


def _volatility(s):
    quotes = _quotes(s, s.pid)
    days = sorted(quotes)[-s.size - 1:]
    s.sample(days, n=len(days) - 1, basis='closes')
    s.require_n()
    returns = [quotes[b] / quotes[a] - 1 for a, b in zip(days, days[1:])]
    s.notes.append('简单收益率的样本标准差，未年化，各品种按各自收盘日截止。')
    if s.m != 'ratio':
        return 100 * stdev(returns)
    long = stdev(returns[-s.params['long']:])
    _need(long, '长窗收益标准差为零')
    return stdev(returns[-s.params['short']:]) / long


def _move(s):
    quotes = _quotes(s, s.pid)
    days = sorted(quotes)[-2:]
    s.sample(days, basis=s.params['frequency'])
    s.require_n()
    s.notes.append('相邻有效收盘的变化，非跨版本新增信号。')
    return _growth(quotes[days[-1]], quotes[days[0]])


def _shipment(s):
    rows = {p: s.dated(p, quarterly=True) for p in s.pids}
    end = max(max(r) for r in rows.values())
    if s.spec['op'] == 'base_check':
        start = _month(end, -12)
        source = rows[s.pid]
        days = [d for d in (start, end) if d in source and source[d].get('单位') == '百万台'
                and '推算' not in (source[d].get('备注') or '')
                and _positive(_number(source[d].get('出货量(百万台)')))]
        s.sample(days)
        s.require_n()
        original = _number(source[end].get('同比%'))
        _need(original is not None, '原报同比缺失')
        s.notes.append('按本地量值重算的核对差；基数版本与取整可能有差异，不改原报同比。')
        return original - _growth(*(_number(source[d]['出货量(百万台)']) for d in (end, start)))
    days = [end] if s.size == 1 else [_month(end, -3), end]
    vals = {(p, d): _number(seq.get(d, {}).get('同比%')) for p, seq in rows.items() for d in days
            if seq.get(d, {}).get('单位') == '百万台' and '推算' not in (seq[d].get('备注') or '')}
    s.sample(days, n=sum(x is not None for x in vals.values()))
    s.require_n()
    s.notes.append('手机、传统 PC、平板三类原报同比，仅列方向，不相加。')
    if 'target' in s.params:
        pid = s.params['target']
        return vals[pid, end] if s.m == 'yoy' else vals[pid, end] - vals[pid, days[0]]
    negative = sum(v < 0 for v in vals.values())
    return {'negative': negative, 'total': len(vals), 'share': _ratio(negative, len(vals))}[s.m]


def _brands(s):
    rows = s.dated(quarterly=True)
    end = s.period
    _need(end, '缺少自然季度')
    cols = [c for c in s.spec['fields'][s.pid] if c.endswith('%')]
    days = [end] if s.m in ('share', 'total', 'residual') else [_month(end, -3 * s.size), end]
    def share(day):
        xs = [_number(rows.get(day, {}).get(col)) for col in cols]
        if all(x is not None and 0 <= x <= 100 for x in xs):
            return sum(xs)
        return None
    xs = [share(d) for d in days]
    s.sample(days, n=sum(x is not None for x in xs))
    _need(None not in xs, '缺品牌原列、相邻季或上年同季')
    s.notes.append('保留原始份额和取整差，不归一化；其他为集合。')
    return xs[-1] - (xs[0] if len(xs) == 2 else 100 if s.m == 'residual' else 0)


def _qi(s):
    rows = s.dated()
    days = sorted(rows)[-s.size:]
    part, whole = s.params['part'], s.params['whole']
    pairs = [(_number(rows[d].get(part)), _number(rows[d].get(whole))) for d in days]
    s.sample(days, n=sum(_positive(b) and a is not None and 0 <= a <= b and a % 1 == b % 1 == 0
                         for a, b in pairs))
    s.require_n()
    s.notes.append('按认证库 MPP 或版本代理，认证净变化不代表新品数、销量或实测功率。')
    if s.m == 'change':
        _need(not any('口径变更' in (rows[d].get('备注') or '') for d in days), '认证定义有变')
        return pairs[-1][0] - pairs[0][0]
    x, y = pairs[-1]
    return {'count': x, 'base': y, 'share': _ratio(x, y)}[s.m]


def _batch(rows):
    points = []
    for r in rows:
        rank, asin = _number(r.get('排名')), str(r.get('ASIN') or '').strip().upper()
        _need(_positive(rank) and rank % 1 == 0 and re.fullmatch(r'[A-Z0-9]{10}', asin), '排名或 ASIN 无效')
        x = _number(r.get('价格USD'))
        points.append(dict(rank=int(rank), asin=asin, price=float(x) if _positive(x) else None, brand=None))
    _need(len(points) == len({p['asin'] for p in points}) == len({p['rank'] for p in points}),
          '同批次 ASIN 或排名重复')
    return sorted(points, key=lambda x: x['rank'])


def _strip(s):
    if s.pid in s.run.strips:
        cached = s.run.strips[s.pid]
        _check(all(cached[1][k] == s.params[k] for k in ('node', 'site', 'currency')), 'inconsistent_top_slice')
        return cached
    pairs = s.rows(s.pid)
    day = pairs[-1][0]
    _need(day and all(d for d, r in pairs), '榜单日期无效')
    rows = [r for d, r in pairs if d == day]
    top = s.run.tops.get(s.pid) or {}
    stats = top.get('sample_stats')
    _need(stats, '缺原榜 sample_stats')
    _check(day.isoformat() == top.get('date'), 'top_date_mismatch: ' + s.pid)
    node, currency, site = (s.params[k] for k in ('node', 'currency', 'site'))
    prefix = rf'^Amazon {re.escape(site)}\s*·\s*{re.escape(currency)}\s*·\s*{re.escape(node)}(?!\d)'
    _need(all(re.search(prefix, r.get('数据来源') or '') for r in rows), '榜单站点、币种或节点不一致')
    points = _batch(rows)
    _need([x['rank'] for x in points] == list(range(1, 31)), '榜单未覆盖 1 至 30 名')
    xs = sorted(x for r in rows if _positive(x := _number(r.get('价格USD'))))
    expected = dict(total=len(rows), priced_count=len(xs), currency=currency,
                    anker_count=sum('anker' in str(r.get('标题') or '').lower() for r in rows))
    for k, fn in [('min_price', min), ('max_price', max), ('median_price', median), ('avg_price', mean)]:
        expected[k] = float(fn(xs).quantize(D('0.01'), rounding=ROUND_HALF_UP)) if xs else None
    _check(all(k in stats and not isinstance(stats[k], bool) and stats[k] == v for k, v in expected.items()),
           'top_stats_mismatch: ' + s.pid)
    strip = dict(date=day.isoformat(), site=site, node=node, currency=currency, points=points, metric_ids=[])
    s.run.strips[s.pid] = day, strip, xs
    return day, strip, xs


def _distribution(s):
    day, strip, prices = _strip(s)
    s.sample([day], n=len(prices))
    s.notes.append('单日原榜席位，缺价不补；不能代表销量或市场份额。')
    s.require_n()
    if s.spec['op'] == 'top_quantile':
        pos = (len(prices) - 1) * D(str(s.params['quantile']))
        lo = int(pos)
        return prices[lo] + (prices[min(lo + 1, len(prices) - 1)] - prices[lo]) * (pos - lo)
    low, high = s.params['low'], s.params['high']
    count = sum(x >= low and (high is None or x < high) for x in prices)
    return count if s.m == 'count' else _ratio(count, len(prices))


def _overlap(s):
    batches = defaultdict(list)
    pairs = s.rows(s.pid)
    for d, row in pairs:
        _need(d, '榜单日期无效')
        batches[d].append(row)
    s.notes.append('历史仅核对标识与正价覆盖；不推断周留存、调价或新品。')
    if s.kind == 'history':
        s.sample(batches, n=len(pairs), kind='coverage')
        for rows in batches.values():
            _batch(rows)
        covered = sum(_positive(_number(row.get('价格USD'))) for _, row in pairs)
        return {'rows': len(pairs), 'priced': covered, 'coverage': _ratio(covered, len(pairs))}[s.m]
    days = sorted(batches)[-2:]
    s.sample(days)
    s.require_n()
    sets = []
    for d in days:
        points = _batch(batches[d])
        _need([p['rank'] for p in points] == list(range(1, 31)), '相邻批次席位不完整')
        sets.append({p['asin'] for p in points})
    common, prior = len(sets[0] & sets[1]), len(sets[0])
    return {'interval': (days[1] - days[0]).days, 'previous': prior, 'intersection': common,
            'overlap': _ratio(common, prior)}[s.m]


def _scope_periods(run, specs, selected):
    """先定分组的共同目标期。已指定的期或同一快照声明的共同期即使缺行也不回退。"""
    groups = defaultdict(dict)
    for spec in specs:
        if spec['op'] in PEER_OPS:
            params = spec['params']
            groups[params['scope']].update(dict.fromkeys(spec['pids']))
    for scope, pids in groups.items():
        available, declared = [], set()
        ends = {'turnover': ('12-31',), 'clients': ('12-31',), 'charging_annual': ('12-31',),
                'reported_h1': ('06-30',)}.get(scope, QUARTERS)
        for pid in pids:
            if run.assess([pid]) == 'blocked':
                continue
            try:
                rows = run.rows(pid)[1]
            except _Blocked:
                continue
            available.append({d for d, _ in rows if d and d.isoformat()[5:] in ends})
            declared.add(_date(run.freshness.get(pid, {}).get('period_date')))
        common = set.intersection(*available) if available else set()
        latest = max(set().union(*available), default=None)
        chosen = max(common, default=latest)
        if len(declared) == 1 and latest and latest in declared:
            chosen = latest
        if scope in selected:
            chosen = _date(selected[scope])
            _check(chosen and chosen <= run.today and chosen.isoformat()[5:] in ends, 'invalid_peer_period')
        run.periods[scope] = chosen
        if latest and chosen and latest > chosen:
            run.pending[scope] = latest.isoformat()


def _financial_row(s, pid, rows, day):
    row = rows.get(day)
    _need(row, f'{pid} 缺报告期 {day}')
    _need(not re.search('待核重述|重述待核|口径变更|范围变更|不可比|版本冲突|未经确认重述', str(row.get('备注') or '')),
          '会计口径或修订版本待核')
    _need(row.get('财年', str(day.year)) in (day.year, str(day.year)) and
          row.get('币种', 'CNY') in ('CNY', '人民币') and row.get('会计范围', '合并') in ('合并', '合并报表')
          and row.get('版本状态', '有效') in ('有效', '已核定'), '财年、币种、会计范围或修订状态不可比')
    if s.params['scope'] == 'income':
        _need(row.get('单位') in (None, '', '亿元', '人民币亿元'), '财务金额单位不可比')
    if s.spec['op'] == 'cr5':
        url = row.get('链接')
        _need(_public_url(url) and url.startswith('https://') and re.search(r'#page=[1-9]\d*$', url)
              and re.fullmatch('[0-9a-fA-F]{64}', row.get('原文SHA256') or '')
              and re.search('汇总|合计', row.get('备注') or ''), pid + ' 缺年报汇总行、页码或摘要')
        s.urls.setdefault(pid, []).append((day, day, url))
    return row


def _account(s, row, field):
    x = _number(row.get(field))
    _need(x is not None, '财报缺值：' + field)
    if field in (REVENUE, '充电储能收入(亿元)'):
        _need(x > 0, '营收须为正')
    if field == '金额(亿元)':
        _need(x >= 0, '客户销售金额无效')
    if field in ('前五大客户占比%', '营收占比%') or s.spec['op'] == 'segment_mix':
        _need(0 <= x <= 100, '占比超出范围')
    return x


def _peer_value(s, row):
    op = s.spec['op']
    if op == 'parent_share' and s.m not in ('revenue', 'profit'):
        return _ratio(_account(s, row, PROFIT), _account(s, row, REVENUE))
    if op == 'segment_mix' and s.m == 'total':
        return sum(_account(s, row, c) for c in s.spec['fields'][s.pid] if c.endswith('%'))
    field = s.params.get('field', s.spec['fields'][s.pid][1])
    value = _account(s, row, field)
    if op == 'turn_days':
        _need(value > 0 and row.get('单位', '次/年') == '次/年', '周转率非正或单位不符')
        return s.params['year_days'] / value
    return value


def _peer(s):
    end, scope, op = s.period, s.params['scope'], s.spec['op']
    _need(end, '缺少整组报告期')
    s.as_of = end
    if scope in s.run.pending:
        s.notes.append(s.run.pending[scope] + ' 报告待齐，列示最近共同期。')
    if len(s.pids) > 1:
        sample = {}
        errors = []
        for pid in s.pids:
            try:
                rows = s.dated(pid, quarterly=True)
                sample[pid] = _peer_value(s, _financial_row(s, pid, rows, end))
            except _Blocked:
                raise
            except _Gap as gap:
                errors.append(str(gap))
        s.sample([end], n=len(sample))
        _need(len(sample) == 5, f'同口径仅 {s.n}/5 家；' + '；'.join(errors))
        mid = median(sample.values())
        return mid if s.m == 'median' else sample[s.params['pid']] - mid
    rows = s.dated(quarterly=True)
    prev = _month(end, -12)
    days = [end]
    if op == 'single_quarter':
        targets = [prev, end] if s.m == 'revenue_yoy' else [prev] if s.m.startswith('prior_') else [end]
        days = [d for t in targets for d in ([t] if t.month == 3 else [_month(t, -3), t])]
    elif op == 'ttm' and end.month != 12:
        days = [prev, date(end.year - 1, 12, 31), end]
    elif s.m == 'prior_profit':
        days = [prev]
    elif s.spec['min_n'] == 2 or s.m == 'profit_yoy':
        days = [prev, end]
    s.sample(days, n=sum(d in rows for d in days))
    if end not in rows and not s.m.startswith('prior_'):
        s.as_of = None
    records = [_financial_row(s, s.pid, rows, d) for d in days]
    for key in ('会计准则', '合并范围', '修订版本'):
        _need(len({r.get(key) for r in records}) == 1, '历史财报版本或范围不一致')
    if op == 'single_quarter':
        s.notes.append('按同财年相邻累计金额差分，金额取整可能产生尾差。')
        xs = [_peer_value(s, row) for row in records]
        values = xs if end.month == 3 else [b - a for a, b in zip(xs[::2], xs[1::2])]
        if s.params['field'] == REVENUE:
            _need(all(x > 0 for x in values), '单季收入或比较基数非正')
        s.compare = _period(_month(targets[0], -3) + timedelta(days=1), targets[-1], 'quarter',
                            'yoy' if len(targets) > 1 else 'period')
        return _growth(values[1], values[0]) if s.m == 'revenue_yoy' else values[0]
    if op == 'ttm':
        xs = [_peer_value(s, row) for row in records]
        s.compare = _period(prev + timedelta(days=1), end, 'ttm', 'period')
        return xs[0] if len(xs) == 1 else xs[1] + xs[2] - xs[0]
    if op == 'segment_yoy' and len(days) > 1:
        names = [re.search(r'科目名\[([^\]]+)\]', row.get('备注') or '') for row in records]
        _need(all(names) and names[0][1] == names[1][1], '分部名称不一致或待核')
    if op == 'segment_mix':
        s.notes.append('该公司半年报原分类，合计保留取整差；不同分部定义不作横向排名。')
    if s.m == 'profit_yoy':
        base, now = [_account(s, row, PROFIT) for row in records]
        if base <= 0 or now <= 0:
            status = '转亏' if base > 0 > now else '扭亏' if now > 0 > base else '基数非正或涉及零值'
            s.notes.append(status + '，原报增速仅供核对，按金额差说明。')
        return _account(s, records[-1], '净利同比%')
    xs = [_peer_value(s, row) for row in records]
    if len(xs) == 1:
        return xs[0]
    if s.m == 'revenue_yoy' and op == 'segment_yoy':
        return _growth(xs[1], xs[0])
    return xs[1] - xs[0]


def _announcements(s):
    start, end = s.run.today - timedelta(days=s.size - 1), s.run.today
    hits, invalid, valid = set(), 0, 0
    s.compare = _period(start, end, s.kind, 'coverage')
    for pid in s.pids:
        days = []
        for day, row in s.rows(pid):
            url = str(row.get('链接') or '').strip()
            if not day or not str(row.get('标题') or '').strip() or not _public_url(url):
                invalid += 1
                continue
            days.append(day)
            if start <= day <= end:
                hits.add((s.params['owners'][pid], url))
                s.urls.setdefault(pid, []).append((day, day, url))
        _need(days, pid + ' 缺可追溯公告')
        valid += len(days)
        s.ranges[pid] = min(days), max(days)
    s.n, s.as_of = valid, max(d for _, d in s.ranges.values())
    s.notes.append('按公司和原文链接去重；仅为窗口内收录线索，零命中不代表没有事件。')
    if invalid:
        s.notes.append(f'全表另隔离 {invalid} 条日期、标题或原链接无效的记录。')
    return invalid if s.m == 'invalid' else len(hits)


def _coverage(s):
    rows = s.dated()
    s.sample(rows, kind='coverage')
    spot = {d for d, row in rows.items() if _positive(_number(row.get(CLOSE)))}
    futures = {d for d, row in rows.items() if _positive(_number(row.get('期货主力元/吨')))}
    both = spot & futures
    for name, days in [('现货', spot), ('期货', futures), ('共同', both)]:
        s.notes.append(name + '末日：' + (max(days).isoformat() if days else '无合格记录'))
    if s.m in ('spot', 'futures', 'both'):
        dates = {'spot': spot, 'futures': futures, 'both': both}[s.m]
        if dates:
            s.as_of = max(dates)
    return {'spot': len(spot), 'futures': len(futures), 'both': len(both), 'days': len(rows),
            'union': len(spot | futures), 'empty': len(rows.keys() - (spot | futures)),
            'coverage': _ratio(len(both), len(rows))}[s.m]


def _projects(s):
    valid, empty = [], 0
    for day, row in s.rows(s.pid):
        _need(day, '众筹观测日期无效')
        url = str(row.get('URL') or '').strip()
        if not url:
            empty += 1
            continue
        rank = _number(row.get('排名'))
        _need(_positive(rank) and rank % 1 == 0, '缺合法排名')
        valid.append((day, url, rank))
    dates = {d for d, _, _ in valid}
    s.sample(dates, n=len(valid), kind='coverage')
    urls = {u for _, u, _ in valid}
    s.notes.append('按平台和原链接统计，链接变体未合并；跨日重复观测不代表新品。')
    return {'dates': len(dates), 'rows': len(valid), 'urls': len(urls),
            'day_urls': len({(d, u) for d, u, _ in valid}), 'day_ranks': len({(d, r) for d, _, r in valid}),
            'repeats': len(valid) - len(urls), 'empty': empty}[s.m]


def _unit_delta(s):
    rows = s.dated(monthly=s.kind == 'calendar_months')
    end = max(rows)
    start = end - timedelta(days=s.size) if s.kind == 'calendar_days' else _month(end, -s.size)
    days = [d for d in (start, end) if d in rows and rows[d].get('单位') == '%'
            and _number(rows[d].get(CLOSE)) is not None]
    s.sample(days)
    s.require_n()
    return (_number(rows[end][CLOSE]) - _number(rows[start][CLOSE])) * (100 if s.m == 'bp' else 1)


OPERATORS = {
    'midrank': _history, 'zscore': _history, 'pmi_gap': _monthly, 'seasonal': _monthly,
    'paired_spread': _spread, 'monthly_direction': _spread, 'retail_momentum': _monthly,
    'common_return': _common, 'fx_identity': _common, 'vol_ratio': _volatility,
    'shipment_breadth': _shipment, 'brand_delta': _brands, 'qi_snapshot': _qi,
    'top_quantile': _distribution, 'price_bucket': _distribution, 'asin_overlap': _overlap,
    **{op: _peer for op in PEER_OPS}, 'ann_7d': _announcements, 'base_check': _shipment,
    'paired_coverage': _coverage, 'unit_delta': _unit_delta, 'project_coverage': _projects,
    'close_change': _move,
}


def _safe(value):
    if isinstance(value, dict):
        for k, v in value.items():
            _check(isinstance(k, str) and k not in ('constructor', 'prototype', '__proto__', 'local_path',
                                                    'excluded_or_pending'), 'unsafe_key')
            _safe(k)
            _safe(v)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _safe(item)
    elif isinstance(value, str):
        _check(not re.search(r'(?i)[<>\\\x00-\x1f]|\b(?:file|javascript|data|vbscript):|\b[a-z]:/|^/|\.\./|\._pipeline|_keys\.py', value),
               'unsafe_text')
        if '://' in value:
            _check(_public_url(value) and not re.search(r'(?i)\.(?:m?js|cjs)(?:[?#]|$)', value), 'unsafe_url')
    elif isinstance(value, float):
        _check(isfinite(value), 'nonfinite_config')


def _unique(values):
    return (isinstance(values, (tuple, list)) and values and
            all(isinstance(x, str) and x.strip() for x in values) and len(values) == len(set(values)))


def _validate_spec(run, spec, hosts):
    key, pids, mids, op = (spec[k] for k in ('id', 'pids', 'mids', 'op'))
    _check(_unique(pids) and _unique(mids) and all(re.fullmatch(r'M\d{3,}', m) for m in mids), 'bad_dependencies')
    for p in pids:
        run.allowed(p)
    _check(SAFE_ID.fullmatch(key.replace('{period}', 'period')) and op in OPERATORS and
           spec['formula_version'] == op + '.v1' and spec['label'].strip() and spec['unit'].strip(),
           'invalid_metric: ' + key)
    if hosts is not None:
        _check(set(mids) <= hosts.keys() and set(pids) <= set().union(*(hosts[m] for m in mids)),
               'invalid_host: ' + key)
    _check(set(spec['fields']) == set(pids) and all(_unique(cols) and cols[0] == BUSINESS_DATE
           and len(cols) >= 2 for cols in spec['fields'].values()), 'invalid_fields: ' + key)
    _check(all(type(n) is int and n > 0 for n in (spec['min_n'], spec['window']['size'])) and
           spec['slot'] == spec['params']['measure'], 'invalid_window: ' + key)
    case = key.split('.')[0]
    required_policy = 'diagnostic' if case in DIAGNOSTICS else 'audit' if case in ('A23', 'A25') else 'standard'
    _check(spec['quality_policy'] == required_policy, 'invalid_policy: ' + key)
    if required_policy != 'standard':
        _check(spec['view'] == 'coverage_audit', 'invalid_audit_view')
    if case in DIAGNOSTICS:
        expected, permitted = DIAGNOSTICS[case]
        _check(op == expected and len(pids) == 1 and pids[0] in permitted, 'diagnostic_not_allowed')
    else:
        _check(op not in ('paired_coverage', 'project_coverage'), 'diagnostic_relabelled')
    if op in ('paired_coverage', 'project_coverage'):
        required = {BUSINESS_DATE, CLOSE, '期货主力元/吨'} if op == 'paired_coverage' else {BUSINESS_DATE, '排名', 'URL'}
        _check(set(spec['fields'][pids[0]]) == required, 'invalid_diagnostic_fields')
    if op in ('base_check', 'asin_overlap'):
        _check(case == ('A23' if op == 'base_check' else 'A25'), 'audit_relabelled')
    if op in ('midrank', 'zscore', 'vol_ratio', 'common_return', 'fx_identity', 'close_change'):
        for pid in pids:
            if pid in PRICE_UNITS:
                required = {BUSINESS_DATE, '中间价' if pid == 'P21' else CLOSE, '备注', '单位'}
                _check(required <= set(spec['fields'][pid]), 'incomplete_quote_evidence')
    if op in ('parent_share', 'peer_growth', 'single_quarter', 'ttm', 'turn_days', 'cr5', 'segment_mix', 'segment_yoy'):
        basis, scope = {'parent_share': ('ytd', 'income'), 'peer_growth': ('ytd', 'income'),
                        'single_quarter': ('quarter', 'income'), 'ttm': ('ttm', 'income'),
                        'turn_days': ('annual', 'turnover'), 'cr5': ('annual', 'clients'),
                        'segment_mix': ('segment', 'reported_h1'), 'segment_yoy': ('segment', 'charging_annual')}[op]
        _check(spec['window']['kind'] == basis and spec['params']['scope'] == scope, 'invalid_peer_basis')
        _check(len(pids) in (1, 5) and (len(pids) < 5 or spec['min_n'] == 5), 'invalid_peer_scope')
        if op == 'turn_days':
            _check(spec['params']['year_days'] == 365 and spec['unit'] == '天', 'invalid_turnover_basis')
        field = spec['params'].get('field')
        if field:
            _check(all(field in spec['fields'][p] for p in pids), 'unregistered_peer_field')
    _check(set(spec) == {'id', 'pids', 'mids', 'fields', 'op', 'params', 'window', 'min_n', 'unit',
                         'formula_version', 'quality_policy', 'label', 'view', 'slot'}, 'invalid_spec_fields')
    _check(spec['view'] in ('detail', 'percentiles', 'brand_shares', 'peer_matrix', 'coverage_audit',
                            'decomposition', 'volatility', 'top30_strips', 'movers'), 'unknown_view')
    if spec['view'] in ('decomposition', 'volatility', 'top30_strips', 'percentiles', 'brand_shares'):
        permitted_ops = {'decomposition': ('common_return', 'fx_identity'), 'volatility': ('vol_ratio',),
                         'top30_strips': ('price_bucket', 'top_quantile'), 'percentiles': ('midrank', 'zscore'),
                         'brand_shares': ('brand_delta',)}
        _check(op in permitted_ops[spec['view']], 'invalid_panel_operator')
    if op == 'pmi_gap' and spec['slot'] == 'gap':
        _check(spec['params']['threshold'] == 50 and spec['unit'] == '点', 'invalid_pmi_reference')
    if op == 'seasonal':
        _check(spec['window'] == {'kind': 'same_month', 'size': 5} and spec['min_n'] == 5
               and spec['params']['field'] == spec['fields'][pids[0]][1], 'invalid_seasonal_window')
    if op in ('fx_identity', 'common_return'):
        _check((spec['window']['kind'], spec['window']['size'], spec['min_n']) in
               (('calendar_days', 7, 2), ('common_intervals', 20, 21)), 'invalid_common_window')
        _check(set(pids) == {'P21', 'P26', 'P27', 'P36'}, 'missing_alignment_dependency')
    if op == 'vol_ratio':
        n = 20 if spec['slot'] == 'sd20' else 60
        _check(spec['window'] == {'kind': 'returns', 'size': n} and spec['min_n'] == n
               and spec['params']['long'] == 60 and spec['params']['short'] == 20, 'invalid_volatility_window')
    if op == 'ann_7d':
        _check(spec['window'] == {'kind': 'calendar_days', 'size': 7} and
               set(spec['params']['owners']) == set(pids), 'invalid_announcement_window')
    if op in ('price_bucket', 'top_quantile'):
        _check(spec['min_n'] == 30 and spec['window'] == {'kind': 'snapshot', 'size': 30}
               and spec['params']['currency'] == 'USD' and spec['params']['site'] == 'US', 'invalid_top_window')
    if op in ('midrank', 'zscore'):
        col = spec['params']['field']
        _check(col == ('同比%' if pids[0] in ('P5', 'P6', 'P10') else CLOSE) and
               spec['window']['kind'] == ('closes' if pids[0] in PRICE_UNITS else
                                          'observations' if pids[0] == 'P1' else 'calendar_months') and
               pids[0] != 'P21', 'invalid_history_field')
        kind = spec['window']['kind']
        _check(len(pids) == 1 and kind in ('observations', 'calendar_months', 'closes') and
               spec['params']['field'] in spec['fields'][pids[0]] and
               spec['min_n'] == spec['window']['size'] == (252 if kind == 'closes' else 60) and
               (spec['unit'], spec['slot']) == (('%', 'H') if op == 'midrank' else ('标准差', 'Z')),
               'invalid_history_contract')
    if spec['view'] == 'movers' or op == 'close_change':
        _check(spec['view'] == 'movers' and op == 'close_change' and spec['unit'] == '%' and
               len(pids) == len(mids) == 1 and spec['params']['frequency'] == 'daily' and
               spec['params']['unit'] == PRICE_UNITS.get(pids[0]) and pids[0] != 'P21' and
               spec['window'] == {'kind': 'closes', 'size': 2} and spec['min_n'] == 2,
               'invalid_mover')
    if spec['view'] == 'peer_matrix':
        _check(op in PEER_OPS and spec['params']['pid'] in pids, 'invalid_peer')
    if op == 'brand_delta':
        _check(spec['unit'] == ('%' if spec['slot'] in ('share', 'total') else 'pp'), 'invalid_share_unit')
        _check(pids == ['P49'] and mids == ['M033'] and key.count('{period}') == 1, 'invalid_share_binding')


def _page_index(pages, layouts, modules):
    if isinstance(pages, dict):
        pages = pages.get('页面', [])
    catalog = {m['ID']: m for m in (modules.values() if isinstance(modules, dict) else modules or [])}
    hosts = {m['模块编号']: {m.get('主数据'), *(m.get('关联数据') or [])}
             for m in catalog.values() if m.get('类型') != 'planned'} if modules is not None else None
    mounted, plans = {}, {}
    for page in pages or []:
        name = page['ID']
        _check(name not in mounted and re.fullmatch('[a-z][a-z0-9_-]*', name), 'invalid_page_id')
        mounted[name], plans[name], group = {}, [], ''
        rows = (layouts or {}).get(name, (layouts or {}).get(page.get('布局'), []))
        for row in rows:
            kind, ref = row['类型'], row['引用']
            if kind == 'S':
                group = row.get('标题') or ref
            if kind != 'C' or str(row.get('隐藏') or '').strip().lower() in ('是', '1', 'true', 'yes'):
                continue
            _check(ref in catalog and ref not in mounted[name], 'invalid_mount: ' + ref)
            module = catalog[ref]
            mounted[name][ref] = module
            if module.get('类型') == 'planned':
                reserved = module['预留编号']
                _check(PID.fullmatch(reserved) and reserved not in FROZEN_PIDS, 'invalid_reserved_pid')
                plans[name].append(dict(mid=ref, module_number=module['模块编号'], reserved_pid=reserved,
                                        group=module.get('面板') or group or page.get('名称') or name))
    return hosts, mounted, plans


def _metric(run, spec, state, period):
    sample = _Sample(run, spec, period)
    key = spec['id'].replace('{period}', period.isoformat() if period else 'missing')
    diagnostic = spec['quality_policy'] == 'diagnostic'
    value, refs, gaps = None, [], []
    if diagnostic:
        sample.notes.append('仅限历史覆盖诊断，不能作为当前报价、排名或业务预警。')
        f = run.freshness.get(sample.pid) or {}
        if f.get('retained_previous') is True:
            sample.notes.append('留值，主列日期 ' + str(f.get('period_date') or '未知') + '；以各列有效日为准。')
            if f.get('retained_fields'):
                sample.notes.append('留值列：' + '、'.join(f['retained_fields']))
            for field, dates in (f.get('retained_dates') or {}).items():
                sample.notes.append(field + ' 留值涉及日期：' + '、'.join(dates))
    if 'P13' in sample.pids:
        sample.notes.append('欧元区季调平衡值，可能含 EA21/EA20 拼接。')
    try:
        if state == 'blocked' and not diagnostic:
            raise _Blocked('依赖未通过时效、留值、采集或核验检查')
        if diagnostic and (sample.pid not in run.registry or run.registry[sample.pid].get('状态') != '在板'):
            raise _Blocked('无在板登记，禁止诊断')
        for pid in sample.pids:
            sample.rows(pid)
        raw = OPERATORS[spec['op']](sample)
        sample.require_n()
        _need(type(raw) in (D, int, float) and isfinite(float(raw)), '运算结果无效')
        _check(sample.as_of and sample.as_of <= run.today, 'invalid_metric_date')
        refs = sample.evidence(key)
        value = int(raw) if type(raw) is int else float(raw)
        flag = 'diagnostic' if diagnostic else state
    except _Gap as gap:
        flag = 'blocked' if isinstance(gap, _Blocked) else 'insufficient'
        gaps.append(str(gap))
    if flag == 'not_checked':
        sample.notes.append('未核验，仅供描述和固定顺序对照。')
    return dict(id=key, pids=list(sample.pids), mids=list(spec['mids']), label=spec['label'], value=value,
                unit=spec['unit'], as_of=sample.as_of.isoformat() if sample.as_of else None,
                compare_period=sample.compare, formula_version=spec['formula_version'], sample_n=sample.n,
                quality_flag=flag, is_diagnostic_only=diagnostic, evidence_refs=refs,
                limitations=sample.notes, data_gaps=gaps)


def _peer_groups(rows, metrics, entities):
    groups = []
    for (period, basis, scope), companies in rows.items():
        ordered = [companies[e] for e in entities if e in companies]
        complete = (basis != 'segment' and len(ordered) == 5 and
                    all(row['cells'] and all(metrics[key]['value'] is not None for key in row['cells'].values())
                        for row in ordered))
        # 跨零增速不进入对照；原报列单留在 metrics 供核对，矩阵呈现金额与差额。
        for row in ordered:
            cells = row['cells']
            if 'profit_yoy' in cells and not all(k in cells and _positive(metrics[cells[k]]['value'])
                                               for k in ('profit', 'prior_profit')):
                cells.pop('profit_yoy')
        groups.append(dict(period_end=period, basis=basis, scope_id=scope + '.CNY.v1',
                           comparable=complete, rows=ordered))
    return groups


def _views(run, specs, entities, out):
    metrics, peers, brands = out['metrics'], {}, {}
    for spec in specs:
        op, params, pids = spec['op'], spec['params'], spec['pids']
        case, view, pid = spec['id'].split('.')[0], spec['view'], pids[0]
        state = run.assess(pids)
        periods = [run.periods.get(params.get('scope'))]
        if op == 'brand_delta' and state != 'blocked':
            try:
                periods = sorted({d for d, _ in run.rows(pid)[1] if d and d.isoformat()[5:] in QUARTERS}) or [None]
            except _Blocked:
                state = 'blocked'
        for period in periods:
            metric = _metric(run, spec, state, period)
            key = metric['id']
            _check(key not in metrics, 'duplicate_metric: ' + key)
            metrics[key] = metric
            if view == 'percentiles':
                slot = out[view].setdefault(pid, dict(window=spec['window']['size'], window_kind=spec['window']['kind']))
                reference = spec['slot'].lower() + '_id'
                _check(reference not in slot, 'duplicate_percentile')
                slot[reference] = key
            elif view == 'brand_shares' and period:
                row = brands.setdefault(period, dict(period_end=period.isoformat(), series={}))
                if 'brand' in params:
                    name = params['brand']
                    row['series'].setdefault(name, dict(brand=name))[spec['slot'] + '_id'] = key
                else:
                    row[spec['slot'] + '_id'] = key
            elif view == 'peer_matrix' and period:
                group = (period.isoformat(), spec['window']['kind'], params['scope'])
                entity = params['entity_id']
                _check(entity in entities, 'unknown_entity')
                row = peers.setdefault(group, {}).setdefault(entity, dict(entity_id=entity, pid=params['pid'], cells={}))
                _check(row['pid'] == params['pid'] and spec['slot'] not in row['cells'], 'duplicate_peer_cell')
                row['cells'][spec['slot']] = key
            elif view in ('decomposition', 'volatility'):
                out['fx_cost'][view + '_ids'].append(key)
            elif view == 'coverage_audit':
                out[view].setdefault(case, []).append(key)
                if case == 'A24':
                    out['fx_cost']['coverage_ids'].append(key)
            elif view == 'top30_strips' and pid in run.strips and metric['value'] is not None:
                run.strips[pid][1]['metric_ids'].append(key)
    ratios = {m['id'] for m in specs if 'numerator_id' in m['params']}
    for spec in specs:
        params = spec['params']
        if 'numerator_id' not in params:
            continue
        metric = metrics[spec['id']]
        num, den = params['numerator_id'], params['denominator_id']
        _check(num != den and all(k in metrics and metrics[k]['pids'] == metric['pids'] and
               k not in ratios and
               k.split('.')[0] == spec['id'].split('.')[0] and k != spec['id'] for k in (num, den)),
               'bad_coverage_references')
        if metric['value'] is not None:
            x, y = metrics[num]['value'], metrics[den]['value']
            _check(x is not None and _positive(y) and abs(metric['value'] - 100 * x / y) < 1e-9,
                   'coverage_reconciliation_failed')
        metric.update(numerator_id=num, denominator_id=den)
    for row in brands.values():
        row['series'] = list(row['series'].values())
    if brands:
        out['brand_shares']['P49'] = [brands[k] for k in sorted(brands)]
    out['peer_matrix'] = _peer_groups(peers, metrics, entities)
    out['top30_strips'] = {pid: strip for pid, (_, strip, _) in run.strips.items()}


def _movers(specs, mounted, metrics):
    result = {}
    for page, modules in mounted.items():
        eligible = {(m['模块编号'], m.get('主数据')) for m in modules.values()
                    if m.get('类型') == 'kpi' and m.get('显示前值变化') is not False and m.get('图表组')}
        groups = defaultdict(list)
        for spec in specs:
            if spec['view'] != 'movers':
                continue
            m = metrics[spec['id']]
            if (m['quality_flag'] != 'pass' or m['is_diagnostic_only'] or m['value'] is None or
                    (m['mids'][0], m['pids'][0]) not in eligible):
                continue
            w = m['compare_period']
            groups[w['end'], w['start'], w['basis']].append(m)
        # 只取最近的同起止组，绝不从前一组补位。
        pool = groups[max(groups)] if groups else []
        pool.sort(key=lambda m: (-abs(m['value']), int(m['pids'][0][1:])))
        result[page] = [m['id'] for m in pool]
    return result


def _events(run, config, out):
    sources, seen, events = config.get('event_sources', {}), set(), []
    for key, source in sources.items():
        _check(SAFE_ID.fullmatch(key) and set(source) == {'label', 'as_of'} and source['label'].strip()
               and _date(source['as_of']), 'invalid_event_source')
    categories = {'policy', 'rate', 'tariff', 'regulation', 'earnings', 'industry', 'tech', 'exhibition'}
    statuses = ('verified_local', 'verified_02_external', 'planned_calendar', 'unverified')
    fields = {'event_id', 'date', 'category', 'label_short', 'summary', 'target_pids', 'source_id',
              'source_url', 'verification_status'}
    for event in config.get('events', []):
        _check(set(event) - {'end_date'} == fields, 'invalid_event_fields')
        key, targets, source = event['event_id'], event['target_pids'], event['source_id']
        status, url = event['verification_status'], event['source_url']
        _check(SAFE_ID.fullmatch(key) and key not in seen and source in sources and _unique(targets)
               and status in statuses and event['category'] in categories and 0 < len(event['label_short']) <= 12
               and 0 < len(event['summary']) <= 48 and (url is None or _public_url(url)), 'invalid_event: ' + key)
        seen.add(key)
        for pid in targets:
            run.allowed(pid)
        if status == 'unverified' or not event.get('date'):
            continue
        start = _date(event['date'])
        end = _date(event['end_date']) if event.get('end_date') else start
        _check(start and end and start <= end, 'invalid_event_date')
        if _date(sources[source]['as_of']) > run.today:
            continue
        # 仅用当时已知的事件；预告永不自动转成已执行事实。
        active = []
        for p in targets:
            f = run.freshness.get(p) or {}
            # 静态政策入口只展示独立来源的事件文本，不生成指标或行情点。
            static = (run.registry.get(p, {}).get('状态') == '静态维护' and f.get('freshness_status') == 'static'
                      and f.get('retained_previous') is False and f.get('degraded_reasons') == [])
            if static or (p in run.registry and run.assess([p]) != 'blocked'):
                active.append(p)
        if active:
            events.append(dict(event, target_pids=active,
                               verification_status='planned_calendar' if start > run.today else status))
    counts = Counter()
    for event in sorted(events, key=lambda e: (statuses.index(e['verification_status']), e['date'], e['event_id'])):
        targets = [p for p in event['target_pids'] if counts[p] < 5]
        if targets:
            counts.update(targets)
            out['events'].append(dict(event, target_pids=targets))
            source = event['source_id']
            out['event_sources'][source] = dict(sources[source])
    seen = set()
    for theme in config.get('news_themes', []):
        tid = theme['theme_id']
        _check(set(theme) == {'theme_id', 'label', 'match_mode', 'keywords_zh', 'keywords_en'} and
               SAFE_ID.fullmatch(tid) and tid not in seen and theme['label'].strip() and
               theme['match_mode'] in ('all', 'any_keyword_word_boundary') and
               all(isinstance(theme[k], list) and all(isinstance(x, str) and x.strip() for x in theme[k])
                   for k in ('keywords_zh', 'keywords_en')), 'invalid_news_theme')
        seen.add(tid)
        out['news_themes'].append(dict(theme, keywords_zh=list(theme['keywords_zh']), keywords_en=list(theme['keywords_en'])))


def _rules(run, config, out):
    seen = set()
    for rule in config.get('rules', []):
        key, pid, field = (rule[k] for k in ('rule_id', 'target', 'field'))
        run.allowed(pid)
        _check(set(rule) == {'rule_id', 'revision', 'kind', 'target', 'field', 'unit', 'op', 'threshold',
                             'label', 'evidence_refs', 'enabled'} and SAFE_ID.fullmatch(key) and key not in seen
               and rule['kind'] == 'reference_line' and rule['op'] == 'reference' and type(rule['enabled']) is bool
               and type(rule['revision']) is int and rule['revision'] > 0 and type(rule['threshold']) in (int, float)
               and isfinite(rule['threshold']) and rule['evidence_refs'] == ['E.' + key]
               and rule['label'].strip() and not re.search('采购|买入|卖出|下单|加仓|减仓|套保|指令|建议', rule['label']),
               'invalid_reference: ' + key)
        seen.add(key)
        if rule['kind'] == 'reference_line' and (field.endswith('%') or pid == 'P1'):
            _check(rule['threshold'] == (50 if pid == 'P1' else 0), 'invalid_reference_value')
        if not rule['enabled'] or run.assess([pid]) == 'blocked':
            continue
        unit = '%' if field.endswith('%') else run.registry[pid].get('单位')
        _check(unit == rule['unit'], 'reference_unit_mismatch')
        try:
            headers, pairs = run.rows(pid)
        except _Blocked:
            continue
        if field not in headers or not pairs or field not in run.series.get(pid, {}).get('cols', []):
            continue
        d, row = pairs[-1]
        if not d or _number(row.get(field)) is None:
            continue
        ref = rule['evidence_refs'][0]
        _check(ref not in run.index, 'duplicate_rule_reference')
        run.index[ref] = {'pid': pid, 'fields': [BUSINESS_DATE, field], 'from': d.isoformat(), 'to': d.isoformat(),
                          'source_id': pid, 'build_id': run.build_id, 'selector': 'reference_line.v1', 'source_url': None}
        out['rules'].append(dict(rule, evidence_refs=[ref]))


def _lens(config, mounted, metrics):
    lens, seen = {}, set()
    for page, slots in config.get('dept_lens', {}).items():
        if not mounted:
            break
        _check(page in mounted, 'unknown_lens_page')
        result = lens[page] = []
        for slot in sorted(slots, key=lambda x: (x['priority'], x['slot_id'])):
            target, key = slot['target_mid'], slot['slot_id']
            _check(SAFE_ID.fullmatch(key) and key not in seen and type(slot['priority']) is int
                   and type(slot['max_items']) is int and slot['max_items'] > 0 and slot['fallback'] == 'empty_text'
                   and slot['label'].strip() and slot['empty_text'].strip(), 'invalid_lens_slot')
            seen.add(key)
            module = mounted[page].get(target)
            _check(target is None or module and module.get('类型') != 'planned'
                   and module.get('主数据') not in FROZEN_PIDS, 'invalid_lens_target')
            ids = []
            for k in slot['metric_ids']:
                _check(k in metrics and not metrics[k]['is_diagnostic_only'] and
                       k.split('.')[0] not in ('A23', 'A25'), 'invalid_lens_metric')
                metric = metrics[k]
                _check(module and module['模块编号'] in metric['mids'], 'unmounted_lens_metric')
                if (metric['quality_flag'] in ('pass', 'not_checked') and metric['value'] is not None
                        and not (k.startswith('A22.') and metric['value'] == 0)):
                    ids.append(k)
            result.append(dict(slot_id=key, label=slot['label'], metric_ids=ids[:slot['max_items']],
                               target_mid=target, empty_text=slot['empty_text']))
    return lens


def _verify_evidence(run, out):
    # 对最终对象闭合校验：无引用、掉了对齐来源、错版或悬挂引用均不允许交给序列化器。
    used = set()
    for key, metric in out['metrics'].items():
        refs, value = metric['evidence_refs'], metric['value']
        if value is None:
            _check(metric['data_gaps'] and metric['quality_flag'] in ('blocked', 'insufficient'),
                   'unexplained_null: ' + key)
            continue
        _check(type(value) in (float, int) and isfinite(value) and _unique(refs) and
               all(ref in run.index for ref in refs), 'unresolved_evidence: ' + key)
        _check({run.index[ref]['pid'] for ref in refs} == set(metric['pids']), 'missing_evidence_pid: ' + key)
        used.update(refs)
    for rule in out['rules']:
        used.update(rule['evidence_refs'])
    _check(used == run.index.keys(), 'orphan_evidence')
    for ev in run.index.values():
        left, right, pid = _date(ev['from']), _date(ev['to']), ev['pid']
        _check(left and right and left <= right <= run.today and ev['build_id'] == run.build_id
               and ev['source_id'] == pid and _unique(ev['fields']) and set(ev['fields']) <= run.rows(pid)[0]
               and SAFE_ID.fullmatch(ev['selector']) and (ev['source_url'] is None or _public_url(ev['source_url'])),
               'invalid_evidence: ' + pid)


def build_analytics(*, tables, series, registry, freshness, snapshot, tops, config=None,
                    governance=None, pages=None, layouts=None, modules=None) -> dict:
    """传入原始 (headers, rows)、同版投影和已解析配置；无配置时仅投影治理与布局。"""
    cfg = {} if config is None else config
    _safe(cfg)
    _check(isinstance(cfg, dict) and set(cfg) <= {'version', 'metrics', 'periods', 'entities', 'rules', 'events',
                                                 'event_sources', 'news_themes', 'dept_lens'}
           and type(cfg.get('version', 1)) is int and cfg.get('version', 1) == 1,
           'unsupported_config_version')
    gate = _governance() if governance is None else governance
    run = _Run(tables, series, registry, freshness, snapshot, tops, gate)
    hosts, mounted, plans = _page_index(pages, layouts, modules)
    specs = cfg.get('metrics', [])
    _check(isinstance(specs, list) and len({s['id'] for s in specs}) == len(specs), 'duplicate_metric_config')
    for spec in specs:
        _validate_spec(run, spec, hosts)
    _scope_periods(run, specs, cfg.get('periods', {}))
    health = getattr(gate, 'build_health_summary', _LocalGate.build_health_summary)(registry, freshness, snapshot)
    counts = snapshot.get('counts') or {}
    for field, name in [('registered', 'registered_item_count'), ('onboard', 'onboard_item_count')]:
        _check(name not in counts or health[field] == counts[name], 'health_count_mismatch')
    out = dict(version=1, generated_from_as_of=snapshot['as_of'], source_build_id=run.build_id,
               metrics={}, evidence_index=run.index, percentiles={}, brand_shares={}, peer_matrix=[],
               fx_cost=dict(decomposition_ids=[], volatility_ids=[], coverage_ids=[]), coverage_audit={},
               top30_strips={}, events=[], event_sources={}, news_themes=[], health_summary=health,
               dept_lens={}, roadmap=plans, rules=[], movers={})
    _views(run, specs, cfg.get('entities', {}), out)
    _rules(run, cfg, out)
    _events(run, cfg, out)
    _verify_evidence(run, out)
    out['dept_lens'] = _lens(cfg, mounted, out['metrics'])
    out['movers'] = _movers(specs, mounted, out['metrics'])
    _safe(out)
    return out
