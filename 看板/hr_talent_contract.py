"""招聘画像 v1。校验公开包、最终五卡及页面，保留原公共数据契约。"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
import math
from pathlib import Path
import re
import unicodedata

FILE = 'hr_talent_profile.json'
MOUNT = '<section id="hr-talent" class="hr-talent-mount" aria-label="同行人才深度分析"></section>'
DATA_TAG = '<script type="application/json" id="hr-talent-data">'
BIND = '<script>DDATA._hrTalent=JSON.parse(document.getElementById("hr-talent-data").textContent);</script>'
COMPANIES = {'安克创新': 'P83', '奥海科技': 'P266', '佳禾智能': 'P267', '海能实业': 'P268', '绿联科技': 'P269'}
CARD_FIELDS = ('在招职位数', '研发技术岗数', '起薪均值K', '顶薪均值K', '高薪岗占比%')
DIMS = 'company title board rawBoard source function scope tech line evidence city district area exp edu role'.split()
FIELDS = ['id', *DIMS, 'lo', 'hi', 'months', 'campus', 'hlo', 'hhi', 'dup']
STATS = set('n monthly hourly campus campusPct small lo hi mid annualN unmarked annualWan annualMidWan '
            'months exp edu pairs pairN pairCounts cityTop areaN areaTop terms titleTop samples'.split())
COMPANY_FIELDS = STATS | set('company officialTech inferredTech cross boardN source functions '
                             'allUnknownLine unknownLine unknownTech caption'.split())
ARCHETYPE_FIELDS = STATS | set('role name company function caption scopeCounts caution'.split())
AGGREGATES = {
    'companyFunction': ('company', 'function'), 'companyBoard': ('company', 'board'),
    'functionLine': ('company', 'function', 'line'), 'expEdu': ('company', 'exp', 'edu'),
    'city': ('company', 'city'), 'techMatrix': ('company', 'scope', 'line', 'tech'),
}
REFERENCE = dict(n=1935, monthly=1931, hourly=4, campus=49, annual=1623, unmarked=308,
                 officialTech=805, inferredTech=83, mainTech=888, cross=83, raw=2065,
                 groups=97, extra=118)
RISK = re.compile(
    r'(?:https?|ftp|file|javascript|mailto|tel|data)\s*:|//[\w-]+[.:]|www\.|[\w.+-]+@[\w.-]+|'
    r'\b[\w-]+\.(?:cn|com|net|org|io|cc|me|xyz|top|info)\b|先生|女士|招聘联系人|微信号|'
    r'手机号|联系电话|(?:电话|微信|联系(?:人|方式)|QQ|邮箱)\s*[:：]|加微|(?<!\d)1[3-9](?:[-\s]?\d){9}(?!\d)|'
    r'(?<!\d)0\d{2,3}[- ]?\d{7,8}(?!\d)|\d{17}[\dXx]|[\x00-\x1f]', re.I)
PRIVATE_KEYS = re.compile(
    r'招聘者|联系人|联系方式|电话号码|微信|头像|姓名|邮箱|(?:^|_)(?:url|href|phone|email|'
    r'recruiter|contact|mobile|avatar|wechat|openid|token|cookie|address|realname)', re.I)


def require(ok, reason):
    if not ok:
        raise ValueError('hr_talent: ' + reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def _unique(pairs):
    obj = dict(pairs)
    require(len(pairs) == len(obj), '重复 JSON 键')
    return obj


def _reject(_):
    raise ValueError('hr_talent: 非有限数')


def _safe(value):
    if isinstance(value, dict):
        for k, v in value.items():
            require(not PRIVATE_KEYS.search(k) and k not in ('__proto__', 'constructor', 'prototype'), '禁用字段')
            _safe(k)
            _safe(v)
    elif isinstance(value, list):
        for v in value:
            _safe(v)
    elif isinstance(value, str):
        # 摘要按十六进制检查，不把其中恰好连续的数字误作手机号。
        if not re.fullmatch('[0-9a-f]{64}', value):
            require(not RISK.search(unicodedata.normalize('NFKC', value)), '疑似个人信息、链接或控制字符')
    elif isinstance(value, float):
        require(math.isfinite(value), '非有限数')


def inline_json(obj):
    return (json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
            .replace('<', r'\u003c').replace('>', r'\u003e')
            .replace('\u2028', r'\u2028').replace('\u2029', r'\u2029'))


def _day(value):
    require(isinstance(value, str) and date.fromisoformat(value).isoformat() == value, '日期非法')
    return value


def _index(x, seq):
    return type(x) is int and 0 <= x < len(seq)


def _price(v):
    return type(v) in (int, float) and 0 < v < 1000000


def _rounded(n, divisor):
    if not divisor:
        return None
    return (Decimal(n) / divisor).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)


def _figures(rows):
    monthly = [r for r in rows if r['lo'] is not None]
    annual = sum(r['months'] is not None for r in monthly)
    return dict(n=len(rows), monthly=len(monthly), hourly=len(rows) - len(monthly),
                campus=sum(r['campus'] for r in rows), annualN=annual, unmarked=len(monthly) - annual)


def _stats(item, rows):
    expect = _figures(rows)
    require(rows and all(type(item[k]) is int and item[k] == v for k, v in expect.items())
            and item['small'] is (len(rows) < 30), '画像分母或小样本标记不符')
    for k in ('lo', 'hi'):
        values = [Decimal(str(r[k])) for r in rows if r[k] is not None]
        avg = _rounded(sum(values), len(values))
        require(len(item[k]) == 4 and (item[k][3] is None if avg is None else
                _price(item[k][3]) and Decimal(str(item[k][3])) == avg), '月薪均值不符')


def _record_checks(doc):
    d = doc['dicts']
    require(doc['recordFields'] == FIELDS and set(d) == set(DIMS) | {'keywords'}, '明细字段不符')
    for labels in d.values():
        require(isinstance(labels, list) and labels and all(isinstance(t, str) and t for t in labels)
                and len(set(labels)) == len(labels), '字典值非法或重复')
    require(set(d['company']) == set(COMPANIES) and d['function'][0] == '研发技术'
            and d['source'] == ['平台官方板块', '标题规则归类']
            and d['scope'] == ['其余岗位', '平台技术大类', '标题推断技术职能', '跨板块研发线索'], '公司或技术分类变动')
    require(len(doc['titleTerms']) == len(d['title']) and all(
        isinstance(t, list) and len(set(t)) == len(t) and all(_index(i, d['keywords']) for i in t)
        for t in doc['titleTerms']), '关键词索引错误')
    require(not any(re.search(r'实\s*[习習]|(?<![a-z])intern(?:ship)?(?![a-z])', s, re.I)
                    for s in d['title']), '疑似实习标题')
    refs = {}
    for co, line, ev, pages in doc['lines']:
        require(_index(co, d['company']) and _index(line, d['line']) and line >= 3 and
                _index(ev, d['evidence']) and ev in (1, 2, 3) and (co, line) not in refs and
                isinstance(pages, list) and all(type(i) is int and i > 0 for i in pages)
                and bool(pages) == (ev in (1, 2)), '业务方向证据标注错误')
        refs[co, line] = ev
    rows = []
    for i, arr in enumerate(doc['records'], 1):
        require(isinstance(arr, list) and len(arr) == len(FIELDS), '行宽错误')
        r = dict(zip(FIELDS, arr))
        require(type(r['id']) is int and r['id'] == i and all(_index(r[k], d[k]) for k in DIMS),
                '序号或字典索引错误')
        raw = d['rawBoard'][r['rawBoard']]
        source, scope = r['source'], r['scope']
        require(source == int(raw == '全部') and d['board'][r['board']] == raw.split('(')[0]
                and not re.search(r'在校生|exp108', raw, re.I)
                and (scope == 1) == raw.startswith('技术(100000)')
                and (scope in (1, 2)) == (r['function'] == 0)
                and (scope == 0) == (r['tech'] == 0)
                and (scope != 2 or source == 1) and (scope != 3 or source == 0), '技术来源/范围错误')
        expected = {0: 0, 1: 4, 2: 5}.get(r['line'], refs.get((r['company'], r['line'])))
        require(expected == r['evidence'], '业务方向/年报证据不匹配')
        lo, hi, m, hlo, hhi = (r[k] for k in ('lo', 'hi', 'months', 'hlo', 'hhi'))
        require((_price(lo) and _price(hi) and lo <= hi and hlo is hhi is None
                 and (m is None or type(m) is int and 1 <= m <= 99)) or
                (lo is hi is m is None and _price(hlo) and _price(hhi) and hlo <= hhi), '月薪、时薪或薪数混用')
        require(type(r['campus']) is int and r['campus'] in (0, 1)
                and type(r['dup']) is int and 1 <= r['dup'] <= len(doc['records']), '应届或重复标记错误')
        rows.append(r)
    return rows


def _check_groups(doc, rows):
    """从明细复算稀疏单元格，避免交叉线索混入技术主表，或相反方向的错数抵消。"""
    require(set(doc['aggregate']) == set(AGGREGATES), '矩阵集合不符')
    for name, dims in AGGREGATES.items():
        counts = Counter(tuple(r[k] for k in dims) for r in rows if name != 'techMatrix' or r['scope'])
        cells = doc['aggregate'][name]
        require(len(cells) == len(counts) and all(len(cell) == len(dims) + 1 and
                all(type(i) is int for i in cell) for cell in cells)
                and {tuple(cell[:-1]): cell[-1] for cell in cells} == counts, '矩阵不符 ' + name)

    groups, roles = defaultdict(list), defaultdict(list)
    for r in rows:
        if r['role']:
            roles[r['role']].append(r)
        keys = [('function', r['function']), ('line', r['line'])]
        if r['scope'] in (1, 2):
            keys += [('tech', r['tech']), ('techLine', r['line'])]
        elif r['scope'] == 3:
            keys += [('cross', r['tech'])]
        for kind, key in keys:
            for company in (r['company'], None):
                groups[kind, company, key].append(r)
    for profile in doc['profiles']:
        require(set(profile) == STATS | {'kind', 'company', 'key'}, '职能画像字段错误')
        _stats(profile, groups.pop((profile['kind'], profile['company'], profile['key']), []))
    for card in doc['archetypes']:
        require(set(card) == ARCHETYPE_FIELDS, '代表岗位字段错误')
        group = roles.pop(card['role'], [])
        _stats(card, group)
        require(card['name'] == doc['dicts']['role'][card['role']]
                and all((r['company'], r['function']) == (card['company'], card['function']) for r in group)
                and card['scopeCounts'] == [sum(r['scope'] == i for r in group) for i in range(4)]
                and set(card['samples']) <= {r['id'] for r in group}, '代表岗位样本不符')
    require(not groups and not roles, '缺分组或代表岗位')


def _review(doc):
    require(set(doc) == set('schemaVersion ruleVersion cutoff_date sourceHashes totals methodology disclaimers '
                            'pii recordFields dicts records titleTerms aggregate all companies profiles archetypes lines'.split())
            and doc['schemaVersion'] == '1.0.0' and doc['pii'] is False and
            re.fullmatch(r'1\.\d+\.\d+', doc['ruleVersion']), '版本或顶层字段错误')
    day = _day(doc['cutoff_date'])
    require(set(doc['all']) == STATS and set(doc['methodology']) ==
            set('unit timezone coverage scope salary annual shares evidence unknown roles privacy'.split())
            and all(isinstance(v, str) and v for v in doc['methodology'].values())
            and isinstance(doc['disclaimers'], list) and doc['disclaimers']
            and all(isinstance(v, str) and v for v in doc['disclaimers']) and doc['sourceHashes'] and
            all(re.fullmatch('[a-f0-9]{64}', v) for v in doc['sourceHashes'].values()), '缺口径说明或来源摘要')
    _safe(doc)
    rows = _record_checks(doc)
    _stats(doc['all'], rows)
    _check_groups(doc, rows)
    counts = _figures(rows)
    counts['annual'] = counts.pop('annualN')
    scope = Counter(r['scope'] for r in rows)
    counts.update(officialTech=scope[1], inferredTech=scope[2], mainTech=scope[1] + scope[2], cross=scope[3],
                  unknownLine=sum(r['scope'] in (1, 2) and r['line'] == 0 for r in rows),
                  unknownTech=sum(r['scope'] in (1, 2) and r['tech'] == 1 for r in rows),
                  allUnknownLine=sum(r['line'] == 0 for r in rows))
    t = doc['totals']
    require(set(t) == set(counts) | {'raw', 'groups', 'extra', 'unresolvedFunction'}
            and all(type(v) is int and v >= 0 for v in t.values()) and t['raw'] >= len(rows)
            and all(t[k] == v for k, v in counts.items()), '明细与总表不一致')
    if day == '2026-12-26':
        require(all(t[k] == v for k, v in REFERENCE.items()), '参考批次分母不符')

    d = doc['dicts']
    cards = {}
    require(len(doc['companies']) == len(COMPANIES), '缺公司')
    for i, company in enumerate(doc['companies']):
        require(set(company) == COMPANY_FIELDS, '公司画像字段错误')
        group = [r for r in rows if r['company'] == i]
        _stats(company, group)
        scope = Counter(r['scope'] for r in group)
        sources = {r['source'] for r in group}
        platform = sources == {0}
        official = scope[1] if platform else None
        require(company['company'] == i and sources == {company['source']} and company['cross'] == scope[3]
                and company['functions'] == [sum(r['function'] == j for r in group) for j in range(len(d['function']))]
                and company['officialTech'] == official and company['inferredTech'] == (None if platform else scope[2]),
                '公司归属、职能或官方技术口径不符')
        high = sum(r['lo'] is not None and r['lo'] >= 20 for r in group)
        cards[COMPANIES[d['company'][i]]] = (
            company['n'], official, company['lo'][3], company['hi'][3], _rounded(high * 100, company['monthly']))
    return cards


def load_profile(blob):
    """严格读入实际交付的 UTF-8 文件，返回数据及按 P 号复算的五卡数值。"""
    require(0 < len(blob) <= 500000, '包体积越界')
    try:
        doc = json.loads(blob.decode('utf-8'), object_pairs_hook=_unique, parse_constant=_reject)
        return doc, _review(doc)
    except (KeyError, TypeError, IndexError, ArithmeticError, AttributeError, RecursionError) as exc:
        raise ValueError('hr_talent: 数据结构或数值非法') from exc


def batch_day(data):
    """只使用最终有效序列的最新一期，异日、留值或受限时不装配全量分析。"""
    days = set()
    for pid in COMPANIES.values():
        rows = data.get(pid, {}).get('rows', [])
        if not rows:
            return None, 'missing_company'
        last = _day(rows[-1][0])
        require(all(row[0] < last for row in rows[:-1]), '当期重复或排序异常')
        freshness = data.get('_freshness', {}).get(pid, {})
        if freshness.get('retained_previous') or freshness.get('freshness_status') != 'fresh':
            return None, 'retained_or_not_fresh'
        if freshness.get('period_date') != last:
            return None, 'different_period'
        days.add(last)
    if len(days) != 1:
        return None, 'mixed_dates'
    return days.pop(), None


def check_cards(data, day, cards):
    require(batch_day(data) == (day, None) and set(cards) == set(COMPANIES.values()), '五卡与画像日期不一致')
    for pid, expected in cards.items():
        series = data[pid]
        cols, row = series['cols'], series['rows'][-1]
        require(len(cols) == len(set(cols)) == len(row) - 1, pid + ' 列重复或行宽错误')
        values = dict(zip(cols, row[1:]))
        for key, x in zip(CARD_FIELDS, expected, strict=True):
            y = values.get(key)
            require((x is None and y is None) or
                    (x is not None and type(y) in (int, float) and Decimal(str(x)) == Decimal(str(y))),
                    pid + ' 与画像不符 ' + key)


def read_artifact(folder, day, *, output=None):
    """校验分析自检凭证及当日两份原始依据。绝不按包内文件名打开任意路径。"""
    base = Path(folder)
    out = Path(output) if output else base / '深度分析'
    tag = _day(day).replace('-', '')
    checked = {}

    def read(path):
        require(path.is_file() and not path.is_symlink() and path.resolve() == path.absolute(), '依据缺失或路径异常')
        b = path.read_bytes()
        checked[path] = sha(b)
        return b

    body = read(out / FILE)
    doc, cards = load_profile(body)
    proof = json.loads(read(out / '自检结果.json'), object_pairs_hook=_unique, parse_constant=_reject)
    require(doc['cutoff_date'] == day and proof['status'] == 'PASS'
            and all(proof[k] == doc[k] for k in ('cutoff_date', 'schemaVersion', 'ruleVersion', 'sourceHashes', 'totals'))
            and proof['outputs'][FILE] == {'bytes': len(body), 'sha256': sha(body)}, '自检回执或批次不符')
    for path in (base / f'同业招聘_{tag}_非实习明细.csv', base / '数据复核' / f'同业招聘_{tag}_非实习标准汇总.csv',
                 base / f'manifest_{tag}.json'):
        require(sha(read(path)) == doc['sourceHashes'].get(path.name), '批次输入摘要不符')
    return body, doc, cards, checked


def stage(root, board, data):
    """仅在隔离看板目录投放同批文件。没有相应批次时保留普通招聘卡。"""
    day, reason = batch_day(data)
    target = Path(board) / '分析配置' / FILE
    require(target.absolute() == target.resolve() and not target.exists() and not target.is_symlink(),
            '工作区路径异常或已有画像，拒绝覆盖')
    if reason:
        return {'status': 'skipped', 'reason': reason}
    base = Path(root) / '同业招聘信息搜集/标准汇总' / day
    src = base / '深度分析' / FILE
    require(src.absolute() == src.resolve() and not src.is_symlink(), '画像路径异常')
    if not src.exists():
        return {'status': 'skipped', 'reason': 'no_matching_batch', 'cutoff_date': day}
    body, doc, cards, _ = read_artifact(base, day)
    check_cards(data, day, cards)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open('xb') as f:
        f.write(body)
    require(target.read_bytes() == body, '工作区画像回读不符')
    return {'status': 'staged', 'cutoff_date': day, 'sha256': sha(body), 'bytes': len(body),
            'inline_sha256': sha(inline_json(doc).encode()), 'schemaVersion': doc['schemaVersion'],
            'ruleVersion': doc['ruleVersion'], 'totals': doc['totals']}


def verify_page(html, data, expected_sha):
    require(html.count(MOUNT) == html.count(DATA_TAG) == html.count(BIND) == 1
            and html.index('id="deptLens"') < html.index(MOUNT) < html.index('id="hr2"')
            and html.index('var PAGE_INFO=') < html.index(DATA_TAG) < html.index(BIND), '人力区缺失、重复或顺序不符')
    embedded, end, _ = html.split(DATA_TAG, 1)[1].partition('</script>')
    require(end and sha(embedded.encode()) == expected_sha, '内嵌画像摘要不符')
    doc, cards = load_profile(embedded.encode())
    require(inline_json(doc) == embedded, '内嵌 JSON 非安全格式')
    check_cards(data, doc['cutoff_date'], cards)
    return doc
