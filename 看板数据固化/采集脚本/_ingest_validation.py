"""Read-only import validation. No commit, file moves, registry updates or force bypass."""
import calendar
from decimal import Decimal, InvalidOperation
import re

from _data_contract import FROZEN_PIDS, normalize_pid, parse_date, registry_index

ANNUAL_CORE = ['数据日期', '前五大客户占比%', '金额(亿元)', '单位', '数据来源', '备注']
ANNUAL_COLUMNS = ANNUAL_CORE + ['链接', '原文SHA256', '采集时间']
FROZEN_KINDS = frozenset(('sorftime', 'sorftime电商大盘'))
RECRUITMENT_KINDS = frozenset(('recruitment', '招聘', '同业招聘'))
RECRUITMENT_TARGETS = {
    '安克创新': ('P83', 'M062'), '奥海科技': ('P266', 'M070'),
    '佳禾智能': ('P267', 'M078'), '海能实业': ('P268', 'M086'), '绿联科技': ('P269', 'M094'),
}
RECRUITMENT_COLUMNS = ['数据日期', '公司', '在招职位数', '研发技术岗数', '起薪均值K', '顶薪均值K', '高薪岗占比%', '数据来源', '备注']
RECRUITMENT_PIDS = frozenset(pid for pid, _ in RECRUITMENT_TARGETS.values())
EMPTY = (None, '', '-', '—', 'N/A', 'None', 'null')


def _period(value):
    text = str(value or '').strip()
    if re.fullmatch(r'\d{4}-\d{2}', text):
        year, month = map(int, text.split('-'))
        result = '%04d-%02d-%02d' % (year, month, calendar.monthrange(year, month)[1])
        if parse_date(result) is None:
            raise ValueError('invalid_period_date')
        return result
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', text) or parse_date(text) is None:
        raise ValueError('invalid_period_date')
    return text


def _schema(row, kind):
    if kind == 'mixed':
        kind = 'recruitment' if row.get('P号') in RECRUITMENT_PIDS else 'pdf'
    if kind in RECRUITMENT_KINDS:
        return {'columns': RECRUITMENT_COLUMNS, 'required': ['数据日期', '公司', '在招职位数', '数据来源', '备注'],
                'numeric': RECRUITMENT_COLUMNS[2:7], 'integer': RECRUITMENT_COLUMNS[2:4],
                'percent': ['高薪岗占比%'], 'percent_scale': '0_100',
                'nonnegative': RECRUITMENT_COLUMNS[2:7], 'missing_markers': [], 'key_columns': ['数据日期']}
    if row.get('ingest_schema'):
        return dict(row['ingest_schema'])
    if kind in ('pdf', 'annual_pdf', 'annual'):
        return {'columns': ANNUAL_COLUMNS, 'required': ['数据日期', '前五大客户占比%', '数据来源'],
                'numeric': ['前五大客户占比%', '金额(亿元)'], 'percent': ['前五大客户占比%'],
                'percent_scale': '0_100', 'nonnegative': ['前五大客户占比%', '金额(亿元)'],
                'key_columns': ['数据日期'], 'missing_markers': [-1, '-1']}
    raise ValueError('schema_not_configured')


def _number(value, *, currency=None):
    if isinstance(value, bool):
        raise ValueError('boolean_not_number')
    text = str(value).strip()
    symbols = {'$': 'USD', '€': 'EUR', '£': 'GBP', '￥': 'CNY'}
    for symbol, unit in symbols.items():
        if symbol in text:
            if currency != unit:
                raise ValueError('currency_mismatch')
            text = text.replace(symbol, '')
    if '¥' in text:
        raise ValueError('ambiguous_currency_symbol')
    if ',' in text and not re.fullmatch(r'[+-]?\d{1,3}(,\d{3})+(\.\d+)?%?', text):
        raise ValueError('invalid_number_grouping')
    if not re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?%?', text.replace(',', '')):
        if text.lower() in ('nan', '+nan', '-nan', 'inf', '+inf', '-inf', 'infinity', '+infinity', '-infinity'):
            raise ValueError('nonfinite_number')
        raise ValueError('invalid_numeric')
    try:
        result = Decimal(text.replace(',', '').removesuffix('%'))
    except InvalidOperation:
        raise ValueError('invalid_numeric') from None
    if not result.is_finite():
        raise ValueError('nonfinite_number')
    return result


def _range_issues(spec, values):
    result = []
    for part in (spec or '').split(';'):
        if not part.strip():
            continue
        match = re.fullmatch(r'\s*\[(拒|疑)\](?:(.*?)=)?([^~]*)~(.*)\s*', part)
        if not match:
            raise ValueError('invalid_range_config')
        mode, field, lo, hi = match.groups()
        low = _number(lo.strip()) if lo.strip() else None
        high = _number(hi.strip()) if hi.strip() else None
        if low is not None and high is not None and low > high:
            raise ValueError('invalid_range_config')
        keys = [field] if field and field != '*' else values.keys()
        for key in keys:
            if key not in values or values[key] is None or not isinstance(values[key], (int, float)):
                continue
            number = Decimal(str(values[key]))
            if (low is not None and number < low) or (high is not None and number > high):
                result.append({'level': 'error' if mode == '拒' else 'warning',
                               'code': 'range_rejected' if mode == '拒' else 'range_suspect', 'field': key})
    return result


def validate_records(records, kind, registry, existing_tables, as_of, range_validator):
    """Validate envelopes; nonempty input = accepted + rejected + skipped.

    record = {pid, values, columns, source, date?}; columns is the declared *target*
    schema, source is {file, sheet, row}. Raw source headers are checked when supplied
    as source_columns against schema.source_columns (or columns by default).
    registry: rows or {P: row}; trusted row.ingest_schema defines generic imports.
    existing_tables: {P: {columns: [...], rows: [...]}}.
    range_validator(pid, values, existing_rows, period_date, as_of) -> issues;
    issues are {level: error|warning|info, code, field?, message?} or REJECT/SUSPECT tuples.
    Frozen kinds/PIDs always reject before schema evaluation. Caller cannot force them.
    """
    kind = str(kind).strip().lower()
    ref = parse_date(as_of)
    if ref is None:
        raise ValueError('invalid_as_of')
    rows = list(registry.values()) if isinstance(registry, dict) else list(registry)
    reg = registry_index(rows)
    accepted, rejected, skipped, issues = [], [], [], []
    seen = {}
    input_rows = 0
    for number, record in enumerate(records, 1):
        if record is None or record == {}:
            continue
        if isinstance(record, dict):
            raw = record.get('values', record.get('data', {}))
            if isinstance(raw, dict) and raw and all(v is None or v == '' for v in raw.values()):
                continue
        else:
            raw = None
        input_rows += 1
        source = dict(record.get('source') or {}) if isinstance(record, dict) and isinstance(record.get('source'), dict) else {}
        row_issues = []
        def add(code, field=None, level='error', message=None):
            item = {'code': code, 'level': level, 'source': source}
            if field is not None:
                item['field'] = field
            if message:
                item['message'] = str(message)
            row_issues.append(item)
        pid, values, keys, existing = None, {}, [], {}
        try:
            if not isinstance(record, dict) or not isinstance(raw, dict):
                raise ValueError('invalid_record_envelope')
            if kind in FROZEN_KINDS:
                raise ValueError('onboarding_not_approved')
            pid = normalize_pid(record.get('pid') or record.get('P号'))
            if kind in FROZEN_KINDS or pid in FROZEN_PIDS:
                raise ValueError('onboarding_not_approved')
            if pid not in reg:
                raise ValueError('unknown_target')
            if not source.get('file') or not isinstance(source.get('row'), int) or isinstance(source.get('row'), bool) or source['row'] <= 0:
                raise ValueError('source_locator_required')
            if kind in RECRUITMENT_KINDS or (kind == 'mixed' and pid in RECRUITMENT_PIDS):
                if RECRUITMENT_TARGETS.get(raw.get('公司'), (None,))[0] != pid:
                    raise ValueError('recruitment_company_mismatch')
                if reg[pid].get('状态') != '在板':
                    raise ValueError('recruitment_pending_verification')
                if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', str(raw.get('数据日期') or '')):
                    raise ValueError('invalid_period_date')
                if (reg[pid].get('采集通道') == '人工投递箱/同业招聘' and '非实习挂牌' in reg[pid].get('备注', '')
                        and raw.get('数据来源') != 'BOSS直聘企业主页列表（非实习）'):
                    raise ValueError('recruitment_scope_mismatch')
                if not str(raw.get('备注') or '').strip():
                    raise ValueError('sample_scope_required')
                for field in RECRUITMENT_COLUMNS[2:7]:
                    value = raw.get(field)
                    if value not in (None, '') and not re.fullmatch(r'[0-9]+(?:[.][0-9]+)?', str(value)):
                        raise ValueError('invalid_recruitment_number')
            elif pid in RECRUITMENT_PIDS:
                raise ValueError('recruitment_kind_required')
            schema = _schema(reg[pid], kind)
            columns = list(schema.get('columns') or [])
            if not columns or columns[0] != '数据日期' or len(columns) != len(set(columns)) or any(not c for c in columns):
                raise ValueError('invalid_schema_columns')
            declared = record.get('columns')
            if declared != columns:
                raise ValueError('header_mismatch')
            if 'source_columns' in record:
                source_columns = record['source_columns']
                if not isinstance(source_columns, list) or len(source_columns) != len(set(source_columns)) or source_columns != schema.get('source_columns', columns):
                    raise ValueError('source_header_mismatch')
            if any(k not in columns for k in raw):
                raise ValueError('unexpected_column')
            existing = existing_tables.get(pid, {}) or {}
            if existing and existing.get('columns') != columns:
                raise ValueError('existing_header_mismatch')
            values = {c: raw.get(c) for c in columns}
            values['数据日期'] = _period(raw.get('数据日期') or record.get('date'))
            if values['数据日期'] > ref.isoformat() and not schema.get('allow_forecast'):
                raise ValueError('future_period_date')
            expected_currency = schema.get('currency')
            actual_currency = raw.get('币种') or record.get('currency')
            if expected_currency and actual_currency != expected_currency:
                raise ValueError('currency_missing_or_mismatch')
            numeric = set(schema.get('numeric', []))
            if not numeric <= set(columns):
                raise ValueError('invalid_numeric_schema')
            for field in numeric:
                value = values.get(field)
                markers = schema.get('missing_markers', [-1, '-1'])
                if value in EMPTY or (not isinstance(value, bool) and value in markers):
                    values[field] = None
                    if value not in EMPTY:
                        add('missing_marker', field, level='info')
                    continue
                try:
                    if str(value).strip().endswith('%') and field not in schema.get('percent', []):
                        raise ValueError('unexpected_percent_unit')
                    money_field = field in schema.get('money', []) or 'USD' in field or '金额' in field or '销售额' in field
                    dec = _number(value, currency=expected_currency if money_field else None)
                    if field in schema.get('percent', []):
                        scale = schema.get('percent_scale')
                        if scale not in ('0_1', '0_100'):
                            raise ValueError('percent_scale_required')
                        if str(value).strip().endswith('%') and scale == '0_1':
                            raise ValueError('percent_scale_mismatch')
                        if scale == '0_1':
                            dec *= 100
                        if not 0 <= dec <= 100:
                            raise ValueError('percent_out_of_range')
                    if field in schema.get('nonnegative', []) and dec < 0:
                        raise ValueError('negative_number')
                    if field in schema.get('integer', []) and dec != dec.to_integral_value():
                        raise ValueError('integer_required')
                    values[field] = int(dec) if field in schema.get('integer', []) else float(dec)
                    if not Decimal(str(values[field])).is_finite():
                        raise ValueError('nonfinite_number')
                except (ValueError, OverflowError) as exc:
                    add(str(exc), field)
            for field in schema.get('required', []):
                if values.get(field) is None or values.get(field) == '':
                    add('required_value_missing', field)
            source_field = schema.get('source_field', '数据来源')
            if source_field not in columns or not str(values.get(source_field) or '').strip():
                add('source_required', source_field)
            if '单位' in columns and values.get('单位') not in (None, '') and reg[pid].get('单位') and values['单位'] != reg[pid]['单位']:
                add('unit_mismatch', '单位')
            for low, high in schema.get('less_equal', []):
                if isinstance(values.get(low), (int, float)) and isinstance(values.get(high), (int, float)) and values[low] > values[high]:
                    add('business_order_violation', low)
            for low, high in [('研发技术岗数', '在招职位数'), ('起薪均值K', '顶薪均值K')]:
                if isinstance(values.get(low), (int, float)) and isinstance(values.get(high), (int, float)) and values[low] > values[high]:
                    add('business_order_violation', low)
            if not any(x['level'] == 'error' for x in row_issues):
                spec = reg[pid].get('合理区间') or ''
                flags = _range_issues(spec, values)
                if not spec and range_validator is None:
                    flags.append({'level': 'info', 'code': 'range_not_configured'})
                if range_validator is not None:
                    try:
                        flags.extend(range_validator(pid, dict(values), list(existing.get('rows', [])), values['数据日期'], ref.isoformat()) or [])
                    except Exception as exc:
                        flags.append({'level': 'error', 'code': 'range_validator_failed', 'message': type(exc).__name__})
                for flag in flags:
                    if isinstance(flag, tuple):
                        level, msg = flag
                        add('range_rejected' if level == 'REJECT' else 'range_suspect', level='error' if level == 'REJECT' else 'warning', message=msg)
                    else:
                        add(flag.get('code', 'range_validation'), flag.get('field'), flag.get('level', 'error'), flag.get('message'))
            keys = schema.get('key_columns', ['数据日期'])
            if not keys or len(keys) != len(set(keys)):
                add('invalid_primary_key_schema')
            if any(k not in columns or values.get(k) in (None, '') for k in keys):
                add('primary_key_missing')
            # Text numeric representations in existing CSV normalize for equality only.
            def comparable(row):
                out = dict(row)
                for key in numeric:
                    if out.get(key) in EMPTY or out.get(key) in schema.get('missing_markers', [-1, '-1']):
                        out[key] = None
                    else:
                        try: out[key] = float(_number(out[key], currency=expected_currency))
                        except ValueError: pass
                return {c: out.get(c) if out.get(c) != '' else None for c in columns}
            key = (pid,) + tuple(str(values.get(k)) for k in keys)
            prior = seen.get(key)
            matched = [x for x in existing.get('rows', []) if tuple(str(x.get(k)) for k in keys) == key[1:]]
            if len(matched) > 1:
                add('existing_duplicate_primary_key')
            if prior is None and matched:
                prior = comparable(matched[0])
            if not any(x['level'] == 'error' for x in row_issues):
                normalized = comparable(values)
                if prior is not None:
                    if normalized == prior:
                        skipped.append({'pid': pid, 'values': values, 'source': source, 'reason': 'duplicate_unchanged'})
                        issues.extend(row_issues)
                        continue
                    add('duplicate_key_conflict')
                else:
                    seen[key] = normalized
        except (ValueError, TypeError, OverflowError) as exc:
            add(str(exc))
        entry = {'pid': pid, 'values': values, 'source': source}
        if any(x['level'] == 'error' for x in row_issues):
            rejected.append(dict(entry, issues=row_issues))
        else:
            accepted.append(entry)
        issues.extend(row_issues)
    counts = {'input_rows': input_rows, 'accepted_rows': len(accepted),
              'rejected_rows': len(rejected), 'skipped_rows': len(skipped), 'committed_rows': 0}
    assert counts['input_rows'] == counts['accepted_rows'] + counts['rejected_rows'] + counts['skipped_rows']
    return {'accepted_rows': accepted, 'rejected_rows': rejected, 'skipped_rows': skipped,
            'issues': issues, 'counts': counts, 'can_commit': not rejected}
