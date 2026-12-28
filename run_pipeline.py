# -*- coding: utf-8 -*-
"""Static pipeline: immutable local releases; 0=pass, 1=degraded, 2=blocked.
Importing this module performs no collection, data reads or filesystem writes.
CloudBase deployment requires separate authorization and is not performed here.
"""
import argparse
import csv
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys
import uuid
from copy import deepcopy

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import _pipeline_runtime as runtime
import _release_transaction as release
FIX, BOARD = ROOT / '看板数据固化', ROOT / '看板'
SCRIPTS, REPORT_PATH = FIX / '采集脚本', FIX / '_最新运行报告.md'
DUAL_PRICE_PIDS = frozenset({'P31', 'P32', 'P39', 'P40'})
COMMANDS = ('run', 'build', 'plan', 'check', 'status', 'collect', 'ingest', 'promote', 'rollback')
BEIJING = dt.timezone(dt.timedelta(hours=8))


class PipelineFailure(RuntimeError):
    def __init__(self, code, message=None):
        self.code = code
        super().__init__(message or code)


def _json(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig')) if Path(path).exists() else {}


def _csv(path):
    with Path(path).open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f, strict=True)
        return reader.fieldnames or [], list(reader)


def _load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _data_js(path):
    text = Path(path).read_text(encoding='utf-8')
    def reject_constant(_):
        raise PipelineFailure('analytics_contract_failed' if '"_analytics"' in text else 'nonfinite_json_constant')
    def unique_object(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise PipelineFailure('analytics_contract_failed' if '"_analytics"' in text else 'duplicate_json_key')
        return obj
    decoder = json.JSONDecoder(parse_constant=reject_constant, object_pairs_hook=unique_object)
    result, cursor = {}, 0
    for key, pattern in [('DDATA', r'\bconst\s+DDATA\s*='), ('NEWS', r'\bDDATA\._news\s*='),
                         ('TOPS', r'\bvar\s+TOPS\s*='), ('REVIEWS', r'\bvar\s+REVIEWS\s*='), ('CAL', r'\bvar\s+CAL\s*=')]:
        m = re.compile(pattern).search(text, cursor)
        if not m:
            raise PipelineFailure('data_js_declaration_missing', key)
        # 只检查声明之间的代码，避免正文里同名示例被误当作赋值或新声明。
        gap = text[cursor:m.start()]
        if ('_analytics' in gap or ('_analytics' in result.get('DDATA', {}) and gap.strip())):
            raise PipelineFailure('analytics_contract_failed')
        start = re.compile(r'\s*').match(text, m.end()).end()
        try:
            value, end = decoder.raw_decode(text, start)
        except (ValueError, RecursionError):
            raise PipelineFailure('analytics_contract_failed' if '"_analytics"' in text
                                  else 'invalid_data_js_json') from None
        terminator = re.compile(r'\s*;').match(text, end)
        if not isinstance(value, dict) or not terminator:
            raise PipelineFailure('invalid_data_js_json', key)
        result[key], cursor = value, terminator.end()
    if '_analytics' in text[cursor:] or ('_analytics' in result['DDATA'] and text[cursor:].strip()):
        raise PipelineFailure('analytics_contract_failed')
    return result


def parse_data_js_stats(data_js_path):
    p = Path(data_js_path)
    if not p.is_file():
        return None
    value = _data_js(p)
    data, snapshot = value['DDATA'], value['DDATA'].get('_snapshot') or {}
    count = len([k for k in data if re.fullmatch(r'P\d+', k)])
    return {'size_kb': round(p.stat().st_size / 1024, 1), 'series_count': count,
            'loaded_csv_series_count': count, 'asof': snapshot.get('data_as_of') or data.get('_asof') or '',
            'as_of': snapshot.get('as_of'), 'snapshot': snapshot,
            'news_count': len(value['NEWS']), 'review_count': len(value['REVIEWS'])}


def _load_registered_pages(board=None):
    board = Path(board or BOARD)
    return _load(board / '页面配置.py', '_pages_' + uuid.uuid4().hex).load_pages(base=board)


def gate_check(prev_stats=None, board_dir=None, *, pages=None, min_series=70):
    """Compatible return tuple, explicit new floor and five-percent loss policy."""
    b, checks, stats = Path(board_dir or BOARD), [], {}
    def add(ok, label, detail):
        checks.append({'ok': bool(ok), 'label': label, 'detail': str(detail)})
    try:
        stats = parse_data_js_stats(b / 'data.js') or {}
        if not stats:
            raise PipelineFailure('missing_data_js')
        old, n = (prev_stats or {}).get('series_count', 0), stats['series_count']
        add(n >= min_series and (not old or n >= old * .95), '序列数量保护', n)
        previous_date = (prev_stats or {}).get('asof') or ''
        add(bool(stats['asof']) and (not previous_date or stats['asof'] >= previous_date), '观测日未倒退', stats['asof'])
        if stats['size_kb'] > 500:
            checks.append({'ok': True, 'level': 'info', 'label': '数据体积警戒', 'detail': str(stats['size_kb'])})
    except Exception as exc:
        add(False, '数据结构', type(exc).__name__)
    try:
        for page in (pages if pages is not None else _load_registered_pages()[1]):
            p = b / page['文件']
            add(p.is_file() and p.stat().st_size >= 4096, '页面完整性', page['文件'])
        bundle = b / '数据看板-单文件版.html'
        raw = bundle.read_text(encoding='utf-8')
        add(bundle.stat().st_size >= 102400 and '<!doctype html>' in raw[:300].lower() and 'postMessage' not in raw,
            '离线包完整性', bundle.name)
        stats['bundle_kb'] = round(bundle.stat().st_size / 1024, 1)
    except Exception as exc:
        add(False, '页面或离线包读取', type(exc).__name__)
    return all(c['ok'] for c in checks), checks, stats


def _reason(code, pid=None, scopes=None, **extra):
    return dict(code=code, message=code, pids=[pid] if pid else [], scopes=scopes or ['dataset'],
                retained_from_build_id=None, **extra)


def _redact_audit(value):
    """Keep audit JSON structured while redacting credential fields and strings."""
    if isinstance(value, dict):
        return {key: ('[redacted]' if re.search(r'(?i)(api.?key|token|secret|password|credential|authorization)', str(key))
                      else _redact_audit(item)) for key, item in value.items()}
    if isinstance(value, list):
        return [_redact_audit(item) for item in value]
    return runtime.redact(value) if isinstance(value, str) else value


def _sync_retained_plan(result, context):
    """Snapshot the materialized plan, never the initializer's shared empty dict."""
    result['retained_plan'] = _redact_audit(deepcopy(context.get('retained_plan') or {}))


def quality_reasons(payload, registry_rows, *, collection_state=None):
    d, reasons, warnings = payload['DDATA'], [], []
    onboard = {r['P号'] for r in registry_rows if r.get('状态') == '在板'}
    content_pids = {r['P号'] for r in registry_rows if r.get('资讯文件') or r.get('图文目录')} | {'P59'}
    for pid, item in (d.get('_freshness') or {}).items():
        if pid not in onboard:
            continue
        codes, flags = [], item.get('degraded_reasons') or []
        if item.get('freshness_status') == 'stale' or 'collection_stale' in flags:
            codes.append('data_stale')
        # 观测期尚未结束时，沿用上次受控输入。以发布日期计时的预测序列不适用。
        if 'future_period_date' in flags:
            codes.append('future_period_date')
        if 'period_after_collection' in flags:
            codes.append('period_after_collection')
        if item.get('collect_status') == 'failed':
            codes.append('collection_failed')
        if item.get('verification_status') in ('deviation', 'fetch_failed', 'pending_alignment', 'expired'):
            codes.append('verification_' + item['verification_status'])
        if 'value_suspect' in flags:
            codes.append('value_suspect')
        if item.get('collect_status') == 'silent' and pid in content_pids:
            anchor = item.get('published_at') or item.get('period_date')
            if anchor and (dt.date.fromisoformat(d['_snapshot']['as_of']) - dt.date.fromisoformat(anchor[:10])).days > 3:
                codes.append('source_silent_over_3_days')
        for code in dict.fromkeys(codes):
            reasons.append(_reason(code, pid, ['期货主力元/吨'] if pid in DUAL_PRICE_PIDS and code.startswith('verification_') else None))
        if item.get('freshness_status') == 'unknown':
            warnings.append(_reason('clock_unknown', pid))
    ended = str((collection_state or {}).get('结束时间') or '')[:10]
    as_of = (d.get('_snapshot') or {}).get('as_of')
    if ended and as_of and (dt.date.fromisoformat(as_of) - dt.date.fromisoformat(ended)).days > 3:
        reasons.append(_reason('collection_snapshot_stale', scopes=['collection']))
    if d.get('_snapshot', {}).get('gate_level') == 'degraded' and not reasons:
        reasons.append(_reason('data_contract_degraded'))
    return reasons, warnings


def compute_freshness_sla(today=None, *, data_dir=None):
    """Use the data owner's evaluator; no duplicated SLA implementation."""
    fix = Path(data_dir or FIX)
    if str(fix / '采集脚本') not in sys.path:
        sys.path.insert(0, str(fix / '采集脚本'))
    c = __import__('_data_contract')
    ref = today or dt.datetime.now(BEIJING).date()
    if isinstance(ref, str):
        ref = dt.date.fromisoformat(ref)
    index, out = c.index_csv_datasets((fix / 'CSV数据').glob('*.csv')), []
    for row in _csv(fix / '词条注册表.csv')[1]:
        pid = c.normalize_pid(row['P号'])
        if row.get('状态') != '在板' or pid not in index:
            continue
        primary = row.get('主数值列')
        dates = [r['数据日期'] for r in _csv(index[pid])[1] if c.parse_date(r.get('数据日期'))
                 and r['数据日期'] <= ref.isoformat() and (not primary or r.get(primary) not in ('', None))]
        item = c.evaluate_freshness(row, {'has_payload': bool(dates), 'period_date': max(dates) if dates else None}, ref.isoformat())
        if item['overdue_days']:
            out.append((pid, row.get('词条', ''), row.get('更新频率', ''), item['period_date'], item['age_days'], item['sla_days']))
    return sorted(out, key=lambda x: -(x[4] - x[5]))


def _run_step(name, cmd, cwd=None, timeout=1800, *, env=None):
    return runtime.run_step(name, cmd, cwd=cwd or ROOT, timeout=timeout, env=env)


def resolve_python(explicit=None, *, root=None):
    root = Path(root or ROOT)
    selected = explicit or os.environ.get('DNS_PYTHON')
    if selected:
        path = shutil.which(str(selected)) or str(selected)
        if not Path(path).is_file():
            raise PipelineFailure('python_not_found')
        return str(Path(path).resolve())
    for rel in ('.venv/Scripts/python.exe', '.venv/bin/python'):
        if (root / rel).is_file():
            return str(root / rel)
    return sys.executable


def _arguments(argv):
    args = list(argv)
    for old, new in [('--build-only', 'build')]:
        if old in args:
            args.remove(old)
            if args and args[0] in COMMANDS:
                args[0] = new
            else:
                args.insert(0, new)
    if '--dry-run' in args and 'ingest' not in args:
        args.remove('--dry-run')
        if args and args[0] in COMMANDS:
            args[0] = 'plan'
        else:
            args.insert(0, 'plan')
    if not args or args[0] not in COMMANDS:
        args.insert(0, 'run')
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('command', choices=COMMANDS); p.add_argument('pids', nargs='*')
    p.add_argument('--mode', choices=('due', 'all', 'daily', 'weekly', 'monthly'), default='due')
    p.add_argument('--workers', type=int, choices=range(1, 13), default=4)
    p.add_argument('--retry', type=int, choices=range(4), default=1)
    p.add_argument('--force', action='store_true'); p.add_argument('--python')
    p.add_argument('--no-ingest', action='store_true', help='兼容参数；默认已关闭业务导入')
    p.add_argument('--reconciler', help='独立对账器路径；缺失阻断正式构建')
    p.add_argument('--release'); p.add_argument('--to'); p.add_argument('--date')
    p.add_argument('--dry-run', action='store_true'); p.add_argument('--commit', action='store_true')
    p.add_argument('--import-file'); p.add_argument('--kind', choices=('recruitment', 'sorftime', 'pdf', 'annual_pdf'))
    p.add_argument('--candidate-only', action='store_true',
                   help='仅用于 build。完成对账、暂存及清单校验，保留当前入口，不激活候选')
    parsed = p.parse_intermixed_args(args)
    if parsed.candidate_only and parsed.command not in ('build', 'plan'):
        p.error('--candidate-only requires build')
    if parsed.command == 'promote' and (not parsed.release or parsed.pids or parsed.to):
        p.error('promote 只接受 --release 指定本地候选编号')
    return parsed


def _copy_input(source, target):
    source, target = Path(source), Path(target)
    target.mkdir(parents=True, exist_ok=True)
    for rel in ('CSV数据', '资讯数据', '图文数据', '源文件', '词条注册表.csv', '模块编号映射.csv', '溯源表.csv', '待补录.csv', '采集日志.csv', '_采集状态.json', '核验状态.json'):
        path = source / rel
        if not path.exists():
            continue
        if path.is_symlink() or (path.is_dir() and any(c.is_symlink() for c in path.rglob('*'))):
            raise PipelineFailure('input_symlink_forbidden')
        if path.is_dir():
            shutil.copytree(path, target / rel, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns('_keys.*', '.env*', '__pycache__', '*.tmp', '*.lock'))
        else:
            shutil.copy2(path, target / rel)
    return target


def _tree_hashes(folder):
    return {p.relative_to(folder).as_posix(): runtime.sha256_file(p) for p in sorted(Path(folder).rglob('*')) if p.is_file()}


def _baseline(root, active):
    if not active:
        return None
    base = root / '._pipeline' / 'baselines' / active['build_id']
    records, source = _json(base / 'input.sha256.json'), base / 'input'
    if not records or not source.is_dir() or _tree_hashes(source) != records:
        raise PipelineFailure('previous_input_evidence_missing_or_changed')
    return source


def _quote_suspects(pid, path, ref):
    """逐一重放本批字段告警。旧日志缺日期时只接受唯一匹配，截断或不符则整表留值。"""
    from common import verify_row
    if pid not in DUAL_PRICE_PIDS or not isinstance(ref, dict):
        return None
    match = re.search(r'-P0*(\d+)-', Path(path).name)
    if not match or 'P' + match[1] != pid:
        return None
    as_of = str(ref.get('最近') or '')[:10]
    summary = str(ref.get('说明') or '').strip()
    details = ref.get('明细')
    if not summary or (details is None and len(summary) >= 160):
        return None
    if details is None:
        details = summary.split('; ')
    if (not isinstance(details, list) or not all(isinstance(t, str) and t for t in details)
            or '; '.join(details)[:160].strip() != summary):
        return None
    fields, rows = _csv(path)
    if not {'数据日期', '数值', '期货主力元/吨'} <= set(fields):
        return None
    warnings, messages = {}, []
    try:
        today = dt.date.fromisoformat(as_of)
        for row in rows:
            date = row['数据日期']
            lag = (today - dt.date.fromisoformat(date)).days
            if lag < 0:
                return None
            if lag > 7:
                continue
            for level, text in verify_row(str(path), row, rows, date, today=as_of):
                field = text.split('=', 1)[0]
                if level != 'SUSPECT' or field not in ('数值', '期货主力元/吨'):
                    return None
                warnings.setdefault(field, set()).add(date)
                messages.append((date, text))
    except (TypeError, ValueError):
        return None
    if len(messages) != len(details):
        return None
    for note in details:
        found = [pair for pair in messages if note in (pair[1], ' '.join(pair))]
        if len(found) != 1:
            return None
        messages.remove(found[0])
    return {field: sorted(dates) for field, dates in warnings.items()} or None


def materialize_retention(previous, effective, rows, reasons, previous_id, evidence_ref):
    if not previous or not previous_id:
        return {}
    previous, effective = Path(previous), Path(effective)
    sys.path.insert(0, str(ROOT / '看板数据固化' / '采集脚本'))
    c = __import__('_data_contract')
    old, current = c.index_csv_datasets((previous / 'CSV数据').glob('*.csv')), c.index_csv_datasets((effective / 'CSV数据').glob('*.csv'))
    by_pid, plans = {}, {}
    for reason in reasons:
        for pid in reason['pids']:
            by_pid.setdefault(pid, []).append(reason)
    for row in rows:
        pid = c.normalize_pid(row['P号'])
        if pid not in by_pid:
            continue
        copied, why = False, by_pid[pid]
        partial, full_futures, warned = False, False, {}
        if pid in DUAL_PRICE_PIDS and pid in current and pid in old:
            codes = {r['code'] for r in why}
            full_futures = any(code.startswith('verification_') for code in codes)
            partial = all(code.startswith('verification_') or code == 'value_suspect' for code in codes)
            if partial and 'value_suspect' in codes:
                ref = _json(effective / '核验状态.json').get('存疑', {}).get(pid, {})
                warned = _quote_suspects(pid, current[pid], ref)
                partial = bool(warned)
        if pid in old:
            # 旧深圳卡、技术抽样含实习，不可作为非实习挂牌的降级输入。
            if (row.get('采集通道') == '人工投递箱/同业招聘' and '非实习挂牌' in row.get('备注', '')
                    and any(x.get('数据来源') != 'BOSS直聘企业主页列表（非实习）' for x in _csv(old[pid])[1])):
                continue
            dest = current.get(pid) or effective / 'CSV数据' / Path(old[pid]).name
            if partial:
                fields, values = _csv(dest); oldfields, prior = _csv(old[pid])
                columns = sorted(set(warned) | ({'期货主力元/吨'} if full_futures else set()))
                if not set(columns) <= set(oldfields).intersection(fields):
                    raise PipelineFailure('retained_scope_unavailable')
                lookup = {r['数据日期']: r for r in prior}
                if len(lookup) != len(prior) or any(not any(r.get(col) for r in prior) for col in columns):
                    raise PipelineFailure('retained_scope_unavailable')
                # 保留已核验现货，只替换未通过对照的期货。历史单独存在的期货日期也要保留。
                dates = {r['数据日期'] for r in values}
                if len(dates) != len(values):
                    raise PipelineFailure('retained_scope_duplicate_date')
                for date, prior_row in lookup.items():
                    if date not in dates and any(prior_row.get(col) for col in columns):
                        values.append({name: prior_row.get(name, '') if name in ('数据日期', '单位') else ''
                                       for name in fields})
                for record in values:
                    date = record['数据日期']
                    prior_row = lookup.get(date, {})
                    for col in columns:
                        if ((col == '期货主力元/吨' and full_futures) or date in warned.get(col, ())
                                or date not in dates):
                            record[col] = prior_row.get(col, '')
                    spot_replaced = date in warned.get('数值', ())
                    future_replaced = full_futures or date in warned.get('期货主力元/吨', ())
                    if (date not in dates or (spot_replaced and record.get('数值'))
                            or (future_replaced and not record.get('数值'))):
                        for name in ('数据来源', '备注'):
                            if name in fields:
                                record[name] = prior_row.get(name, '')
                    if future_replaced and record.get('数值') and '备注' in fields:
                        # 回退的期货列不能沿用本次期货来源。原值缺失时不生成虚构的期货说明。
                        note = re.sub(r'期货主连来自[^。]*。|期货沿用上期同日记录。', '', record['备注'])
                        record['备注'] = note + ('期货沿用上期同日记录。' if record.get('期货主力元/吨') else '')
                    elif spot_replaced and not record.get('数值') and record.get('期货主力元/吨'):
                        if '数据来源' in fields:
                            record['数据来源'] = '期货主力连续行情'
                        if '备注' in fields:
                            record['备注'] = '本日现货值未通过核验，仅展示期货。'
                values = sorted((row for row in values if row.get('数值') or row.get('期货主力元/吨')),
                                key=lambda row: row['数据日期'])
                for issue in why:
                    if issue['code'] == 'value_suspect':
                        issue['scopes'] = sorted(warned)
                with Path(dest).open('w', encoding='utf-8-sig', newline='') as f:
                    w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(values)
            else:
                shutil.copy2(old[pid], dest)
            copied = True
        for name in str(row.get('资讯文件') or row.get('日历键') or '').split(';'):
            if not name.strip():
                continue
            rel = Path('资讯数据') / name.strip(); source = (previous / rel).resolve()
            if not source.is_relative_to(previous.resolve()):
                raise PipelineFailure('retained_path_escape')
            if source.is_file():
                (effective / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, effective / rel); copied = True
        if row.get('图文目录'):
            rel = Path('图文数据') / row['图文目录']; source = (previous / rel).resolve()
            if not source.is_relative_to(previous.resolve()):
                raise PipelineFailure('retained_path_escape')
            if source.is_dir():
                dest = effective / rel
                if dest.exists():
                    shutil.rmtree(dest)
                shutil.copytree(source, dest); copied = True
        if copied:
            plans[pid] = {'retained_previous': True, 'retained_from_build_id': previous_id,
                          'input_materialized': True, 'evidence_ref': evidence_ref,
                          'retained_fields': columns if partial else [],
                          'retained_dates': warned if partial else {},
                          'retained_futures': bool(partial and full_futures),
                          'degraded_reasons': [r['code'] for r in why]}
            for r in why:
                r['retained_from_build_id'] = previous_id
    return plans


def _collect_command(args, root, py):
    cmd = [py, '-B', '-X', 'utf8', str(root / '看板数据固化' / '采集脚本' / 'run_all.py'), '--mode', args.mode,
           '--workers', str(args.workers), '--retry', str(args.retry)]
    return cmd + (['--force'] if args.force else []) + args.pids


def _step_or_fail(step, allow_degraded=False):
    allowed = (0, 1) if allow_degraded else (0,)
    if step.get('timed_out') or step.get('children_stopped') is False:
        raise PipelineFailure(step.get('error_code') or 'child_process_not_stopped')
    if step.get('error_code') not in (None, 'process_exit_nonzero') or step.get('returncode') not in allowed:
        raise PipelineFailure(step.get('error_code') or 'step_nonzero')


def _report_text(r):
    label = {'pass': '通过', 'degraded': '降级发布', 'blocked': '阻断/未发布'}[r['gate_level']]
    if r.get('candidate_only'):
        label = {'pass': '本地候选', 'degraded': '本地候选·降级', 'blocked': '候选阻断'}[r['gate_level']]
    first = (f'[{label}] gate_level={r["gate_level"]} | exit_code={r["exit_code"]} | build_id={r["build_id"]}'
             f' | active_build_id={r.get("active_build_id") or "none"} | reason_count={len(r["degraded_reasons"])}'
             f' | activation={r["activation"]} | scope=local')
    return first + '\n\n切换范围：整版data.js、五部门HTML、媒体、单文件包。原始采集证据和已完成导入事务另记。\n未知时钟不代表全部健康；本报告不证明已部署CloudBase。\n\n```json\n' + runtime.redact(json.dumps(r, ensure_ascii=False, indent=2)) + '\n```\n'


def write_health_report(result, *, root=None, report_path=None):
    root, text = Path(root or ROOT), _report_text(result)
    folder = root / '._pipeline' / 'runs' / result['build_id']
    runtime.atomic_write_json(folder / 'result.json', result)
    runtime.atomic_write_text(folder / 'report.md', text)
    if report_path or not result.get('candidate_only'):
        runtime.atomic_write_text(report_path or root / '看板数据固化' / '_最新运行报告.md', text)
    return text.splitlines()[0]


def _validate_candidate_analytics(board, data, registry, context, *, required=False):
    """仅校验本轮最终有效输入。历史发行包的 check / rollback 不依赖当前源码配置。"""
    config_dir = board / '分析配置'
    if not required and '_analytics' not in data and not config_dir.exists():
        return
    try:
        governance = _load(board / '分析治理.py', '_candidate_governance')
        analytics = data.get('_analytics')
        fresh, snap = data.get('_freshness'), data.get('_snapshot')
        verdict = governance.validate_analytics(analytics, ddata=data, registry=registry,
                                                freshness=fresh, snapshot=snap)
        if not verdict['ok']:
            raise PipelineFailure('analytics_contract_failed')
        if config_dir.exists():
            config = governance.load_analytics_config(config_dir)
            governance.validate_config_bindings(analytics, config)
        retained = {pid for pid, row in fresh.items() if row.get('retained_previous') is True}
        plan = context.get('retained_plan') or {}
        if retained != set(plan) or any(fresh[p].get('retained_from_build_id') != plan[p].get('retained_from_build_id')
                                        for p in retained):
            raise PipelineFailure('analytics_contract_failed')
    except (OSError, ImportError, SyntaxError, AttributeError, KeyError, TypeError, ValueError, RecursionError):
        raise PipelineFailure('analytics_contract_failed') from None


def _stage_hr_talent(root, board, data):
    # 历史或最小化隔离项目没有招聘输入，沿用普通组装流程。
    if not (board / 'hr_talent_contract.py').is_file():
        if (root / '同业招聘信息搜集/标准汇总').is_dir():
            raise PipelineFailure('hr_talent_contract_missing')
        return None, {'status': 'skipped', 'reason': 'no_hr_contract'}
    contract = _load(board / 'hr_talent_contract.py', '_candidate_hr_talent')
    try:
        return contract, contract.stage(root, board, data)
    except (OSError, KeyError, ValueError, TypeError, RecursionError) as exc:
        raise PipelineFailure('hr_talent_contract_failed', str(exc)) from exc


def _check_hr_pages(board, pages, data, contract, receipt):
    if not contract:
        return
    found = False
    for page in pages:
        html = (board / page['文件']).read_text(encoding='utf-8')
        if page['ID'] == 'hr' and receipt['status'] == 'staged':
            contract.verify_page(html, data, receipt['inline_sha256'])
            if (board / '经营工作台.py').is_file():
                packet = json.loads(html.split('id="da-data">', 1)[1].split('</script>', 1)[0])
                if (contract.sha(contract.inline_json(packet.get('bossWatch')).encode()) != receipt['watch_sha256']
                        or packet.get('bossArchive', {}).get('platform') != 'boss'):
                    raise PipelineFailure('boss_watch_mismatch')
            found = True
        elif ('id="hr-talent' in html or 'DDATA._hrTalent' in html
              or (page['ID'] != 'hr' and ('"bossWatch":' in html or '"bossArchive":' in html))):
            raise PipelineFailure('hr_talent_unexpected_payload')
    if receipt['status'] == 'staged':
        if not found:
            raise PipelineFailure('hr_talent_page_missing')
        receipt['status'] = 'embedded'


def _execute_build(args, root, py, lease, context, result, runner):
    reconciler = Path(args.reconciler or root / 'tests' / 'verify_data_reconciliation.py').resolve()
    if not reconciler.is_file():
        raise PipelineFailure('reconciler_missing')
    work = release.prepare_workspace(root, context['build_id'])
    board, effective = work / '看板', work / '看板数据固化'
    active = release.read_active(root)
    previous = _baseline(root, active)
    context['previous_build_id'] = active['build_id'] if active else None
    collection_partial = False
    if args.command == 'run':
        fallback = _copy_input(effective, work / 'pre_collection')
        step = runner('采集与核验', _collect_command(args, root, py), cwd=root, timeout=1800, env=runtime.lease_environment(lease))
        result['steps'].append(step); _step_or_fail(step, True)
        collection_partial = step['returncode'] == 1
        _copy_input(root / '看板数据固化', effective)
        if previous is None:
            context['previous_build_id'] = 'legacy-baseline-' + context['build_id']
            legacy = root / '._pipeline' / 'baselines' / context['previous_build_id']
            previous = _copy_input(fallback, legacy / 'input')
            runtime.atomic_write_json(legacy / 'input.sha256.json', _tree_hashes(previous))
            runtime.atomic_write_json(legacy / 'origin.json', {'trust': 'baseline_only', 'independently_verified': False})
            result['warnings'].append(_reason('legacy_baseline_not_independently_verified'))
    state = _json(effective / '_采集状态.json')
    scripts = str(ROOT / '看板数据固化' / '采集脚本')
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    contract = __import__('_data_contract')
    registered_pids = contract.registry_index(_csv(effective / '词条注册表.csv')[1])
    raw_evidence = {p: e['execution_evidence'] for p, e in (state.get('词条') or {}).items() if e.get('execution_evidence')}
    parts = contract.partition_collection_evidence(raw_evidence, registered_pids=registered_pids)
    context['collection_evidence'] = parts['dataset_evidence']
    context['collector_evidence'] = parts['collector_evidence']
    result['collector_evidence'] = _redact_audit(parts['collector_evidence'])
    ctx_path = work / 'build_context.json'
    def data_step():
        runtime.atomic_write_json(ctx_path, context)
        cmd = [py, '-B', '-X', 'utf8', str(board / '生成数据.py'), '--build-context', str(ctx_path), '--base-dir', str(board),
               '--data-dir', str(effective), '--output', str(board / 'data.js'), '--media-dir', str(board / '媒体')]
        step = runner('生成数据', cmd, cwd=board, timeout=300)
        result['steps'].append(step); _step_or_fail(step)
        # 每次子进程完成都重读本轮结果，禁止复用留值前的分析对象。
        return _data_js(board / 'data.js')
    rows, payload = _csv(effective / '词条注册表.csv')[1], data_step()
    analytics_required = (board / '分析配置').exists() or '_analytics' in payload['DDATA']
    reasons, warnings = quality_reasons(payload, rows, collection_state=state)
    if collection_partial:
        reasons.append(_reason('collection_stage_partial', scopes=['collection']))
    result['degraded_reasons'], result['warnings'] = reasons, result['warnings'] + warnings
    if previous is not None:
        context['retained_plan'] = materialize_retention(previous, effective, rows, reasons, context['previous_build_id'],
                                                       '._pipeline/baselines/' + context['previous_build_id'] + '/input.sha256.json')
    _sync_retained_plan(result, context)
    if reasons or context.get('retained_plan'):
        context['gate_level'] = 'degraded'
        payload = data_step()
        final_reasons, final_warnings = quality_reasons(payload, rows, collection_state=state)
        unique = {}
        for item in reasons + final_reasons:
            if item['code'] == 'value_suspect' and len(item['pids']) == 1:
                coords = context['retained_plan'].get(item['pids'][0], {}).get('retained_dates', {})
                if coords:
                    item['scopes'] = sorted(coords)
            key = (item['code'], tuple(item['pids']), tuple(item['scopes']))
            if key not in unique:
                unique[key] = item
            for pid in item['pids']:
                if pid in context.get('retained_plan', {}):
                    unique[key]['retained_from_build_id'] = context['previous_build_id']
        reasons = list(unique.values())
        result['degraded_reasons'] = reasons
        result['warnings'] = result['warnings'] + [w for w in final_warnings if w not in result['warnings']]
    _validate_candidate_analytics(board, payload['DDATA'], registered_pids, context, required=analytics_required)
    talent, result['hr_talent'] = _stage_hr_talent(root, board, payload['DDATA'])
    data_digest = runtime.sha256_file(board / 'data.js')
    for label, cmd in [('生成看板', [py, '-B', '-X', 'utf8', str(board / '生成看板.py')]),
                       ('打包单文件', [py, '-B', '-X', 'utf8', str(board / '打包单文件.py'), '--base-dir', str(board), '--build-context', str(ctx_path)])]:
        step = runner(label, cmd, cwd=board, timeout=300)
        result['steps'].append(step); _step_or_fail(step)
    pages = _load_registered_pages(board)[1]
    _check_hr_pages(board, pages, payload['DDATA'], talent, result['hr_talent'])
    # 对最终拼接后的脚本做语法检查。纯 Python 交接机仍能构建，运行报告显式记录未检查。
    if (board / '工作台资源.json').is_file():
        checker = root / 'tests' / 'check_static_scripts.cjs'
        node = shutil.which('node')
        if not checker.is_file():
            raise PipelineFailure('script_checker_missing')
        if node:
            cmd = [node, str(checker), str(board), *(page['文件'] for page in pages)]
            step = runner('页面脚本语法检查', cmd, cwd=work, timeout=90)
            result['steps'].append(step)
            _step_or_fail(step)
        else:
            result['warnings'].append(_reason('script_check_skipped_no_node'))
    previous_stats = parse_data_js_stats(Path(active['release_dir']) / 'data.js') if active else None
    passed, checks, stats = gate_check(previous_stats, board, pages=pages)
    result.update(checks=checks, stats=stats)
    if not passed:
        raise PipelineFailure('artifact_gate_failed')
    report_path = work / 'reconciliation_report.json'
    cmd = [py, '-B', '-X', 'utf8', str(reconciler), '--csv-dir', str(effective / 'CSV数据'), '--registry', str(effective / '词条注册表.csv'),
           '--traceability', str(effective / '溯源表.csv'), '--data-js', str(board / 'data.js'), '--report', str(report_path)]
    step = runner('独立数据对账', cmd, cwd=work, timeout=300)
    result['steps'].append(step); _step_or_fail(step)
    report = _json(report_path)
    if not isinstance(report, dict) or not {'checked', 'items', 'summary'} <= report.keys():
        raise PipelineFailure('reconciliation_report_missing_or_invalid')
    if type(report['checked']) is not int or report['checked'] <= 0 or not isinstance(report['items'], list) or not isinstance(report['summary'], dict):
        raise PipelineFailure('reconciliation_report_missing_or_invalid')
    if any(str(i.get('level', '')).lower() in ('error', 'critical', 'p0', 'blocked') for i in report.get('items', [])):
        raise PipelineFailure('reconciliation_critical_difference')
    snapshot = payload['DDATA'].get('_snapshot') or {}
    if _json(ctx_path) != context or any(snapshot.get(k) != context[k] for k in ('build_id', 'generated_at', 'as_of')):
        raise PipelineFailure('snapshot_context_mismatch')
    gate = 'degraded' if reasons or snapshot.get('gate_level') == 'degraded' else 'pass'
    staging = root / '._pipeline' / 'staging' / context['build_id']
    release.stage_release(board, staging, pages)
    if runtime.sha256_file(staging / 'data.js') != data_digest:
        raise PipelineFailure('analytics_contract_failed' if analytics_required else 'candidate_data_changed')
    release.create_manifest(staging, snapshot, reasons, gate); release.validate_release(staging, pages)
    baseline = root / '._pipeline' / 'baselines' / context['build_id']
    _copy_input(effective, baseline / 'input')
    runtime.atomic_write_json(baseline / 'input.sha256.json', _tree_hashes(baseline / 'input'))
    runtime.atomic_write_json(baseline / 'retained_plan.json', context.get('retained_plan') or {})
    if args.candidate_only:
        # 正式对账与发布校验已经完成。外部验收前不移动候选、不写入口或激活日志。
        result.update(gate_level=gate, exit_code=1 if gate == 'degraded' else 0,
                      activation='staged_only', candidate_dir=str(staging),
                      candidate_manifest_sha256=runtime.sha256_file(staging / 'manifest.json'),
                      baseline_sha256=runtime.sha256_file(baseline / 'input.sha256.json'))
        return
    activated = release.activate_release(root, staging, context['build_id'])
    result.update(gate_level=gate, exit_code=1 if gate == 'degraded' else 0, activation=activated['activation'],
                  active_build_id=context['build_id'], activation_journal=activated['journal'])


def _promote_candidate(root, target, active):
    """复用已核对的整版文件。在已有发布锁内执行，绝不重新采集、渲染或部署到云端。"""
    if not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}',target or ''):
        raise PipelineFailure('invalid_candidate_id')
    private=root/'._pipeline'
    folder=private/'staging'/target
    receipt=private/'runs'/target/'result.json'
    baseline=private/'baselines'/target/'input.sha256.json'
    for path in (folder,receipt,baseline):
        if not path.exists() or path.resolve()!=path.absolute():
            raise PipelineFailure('candidate_evidence_unavailable')
    saved=_json(receipt)
    if (saved.get('build_id')!=target or saved.get('command')!='build' or
            saved.get('activation')!='staged_only' or saved.get('candidate_only') is not True or
            saved.get('exit_code') not in (0,1) or not saved.get('checks') or
            not all(item.get('ok') for item in saved['checks']) or
            not any(s.get('name')=='独立数据对账' and s.get('returncode')==0 for s in saved.get('steps',[]))):
        raise PipelineFailure('candidate_receipt_invalid')
    if saved.get('active_build_id')!=(active['build_id'] if active else None):
        raise PipelineFailure('candidate_base_changed')
    manifest=release.validate_release(folder)
    if (manifest['build_id']!=target or manifest['gate_level']!=saved.get('gate_level') or
            manifest['gate_level'] not in ('pass','degraded') or
            runtime.sha256_file(folder/'manifest.json')!=saved.get('candidate_manifest_sha256') or
            runtime.sha256_file(baseline)!=saved.get('baseline_sha256')):
        raise PipelineFailure('candidate_integrity_failed')
    _baseline(root,{'build_id':target})
    switched=release.activate_release(root,folder,target)
    return switched,manifest,saved


def _ingest(args, root, context, dry_run):
    sys.path.insert(0, str(root / '看板数据固化' / '采集脚本'))
    m = __import__('ingest_drops')
    kwargs = dict(dry_run=dry_run, as_of=context['as_of'], project_root=root, force=args.force)
    if args.import_file:
        if not args.kind:
            raise PipelineFailure('import_kind_required')
        return m.import_files([args.import_file], args.kind, date_override=args.date, **kwargs)
    return m.scan_and_ingest(drop_root=root / '看板数据固化' / '人工投递箱', **kwargs)


def main(argv=None, *, project_root=None, step_runner=None):
    root = Path(project_root or ROOT).resolve()
    args = _arguments(sys.argv[1:] if argv is None else argv)
    if args.command == 'plan':
        plan = {'command': 'plan', 'mode': args.mode, 'pids': args.pids, 'business_ingest': 'disabled',
                'stages': ['collect', 'snapshot', 'build', 'reconcile', 'gate', 'activate'],
                'network_executed': False, 'files_written': False}
        if args.candidate_only:
            plan.update(candidate_only=True, stages=['snapshot', 'build', 'reconcile', 'gate', 'stage'])
        if args.pids:
            scripts = root / '看板数据固化' / '采集脚本'
            try:
                scheduler = _load(scripts / 'run_all.py', '_preview_scheduler')
                files = sorted(p.name for p in scripts.glob('collect_*.py'))
                requested = scheduler.parse_args(args.pids)['only']
                targets = scheduler.resolve_targets(files, scheduler.load_registry_meta(), requested)
                plan['collectors'] = [{'pid': 'P' + key, 'script': name} for _, key, name, _ in targets]
                plan['modules'] = {key: list(scheduler.catalog().targets(key))
                                   for key in sorted(requested) if key.startswith('M')}
            except (ValueError, OSError) as exc:
                plan['error'] = runtime.redact(str(exc))
                print(json.dumps(plan, ensure_ascii=False))
                return 2
        print(json.dumps(plan, ensure_ascii=False))
        return 0
    if args.command in ('status', 'check'):
        try:
            active = release.read_active(root)
            if args.command == 'status':
                print(json.dumps(active, ensure_ascii=False)); return 0
            path = Path(args.release) if args.release else Path(active['release_dir']) if active else None
            if path is None:
                raise PipelineFailure('no_active_release')
            if not path.is_absolute():
                path = next((p for p in (root / path, root / '发布产物' / path,
                                         root / '发布产物' / 'releases' / path,
                                         root / '._pipeline' / 'staging' / path) if p.is_dir()),
                            root / '发布产物' / 'releases' / path)
            m = release.validate_release(path); print(json.dumps(m, ensure_ascii=False))
            return {'pass': 0, 'degraded': 1, 'blocked': 2}[m['gate_level']]
        except Exception as exc:
            print(runtime.redact('[阻断] ' + str(exc))); return 2
    now = dt.datetime.now(dt.timezone.utc)
    bid = now.strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:12]
    context = {'build_id': bid, 'generated_at': now.isoformat(), 'as_of': now.astimezone(BEIJING).date().isoformat(), 'retained_plan': {}}
    result = dict(deepcopy(context), command=args.command, gate_level='blocked', exit_code=2, active_build_id=None,
                  activation='not_started', degraded_reasons=[], warnings=[], steps=[])
    if args.candidate_only:
        result['candidate_only'] = True
    lease_cm, locked = None, False
    try:
        py = resolve_python(args.python, root=root)
        if args.command == 'ingest' and (args.dry_run or not args.commit):
            value = _ingest(args, root, context, True)
            print(runtime.redact(json.dumps(value, ensure_ascii=False)))
            return value.get('exit_code', 0 if value.get('can_commit') else 2)
        lease_cm = runtime.lease_context(root, allow_join=False); lease = lease_cm.__enter__(); locked = True
        release.recover_release(root)
        imports = root / '._pipeline' / 'imports'
        if imports.exists():
            sys.path.insert(0, str(root / '看板数据固化' / '采集脚本'))
            from _import_transaction import recover_batch
            for journal in sorted(imports.glob('*/journal.json')):
                if recover_batch(journal, lease=lease).get('state') == 'RECOVERY_REQUIRED':
                    raise PipelineFailure('import_recovery_required')
        active = release.read_active(root)
        result.update(active_build_id=active['build_id'] if active else None, activation='kept_previous' if active else 'not_started')
        runner = step_runner or _run_step
        if args.command in ('run', 'build'):
            _execute_build(args, root, py, lease, context, result, runner)
        elif args.command == 'collect':
            step = runner('仅采集，未重建看板', _collect_command(args, root, py), cwd=root, timeout=1800, env=runtime.lease_environment(lease))
            result['steps'].append(step); _step_or_fail(step, True)
            result.update(gate_level='degraded' if step['returncode'] else 'pass', exit_code=step['returncode'])
            if step['returncode']:
                result['degraded_reasons'].append(_reason('collection_stage_partial', scopes=['collection']))
        elif args.command == 'ingest':
            value = _ingest(args, root, context, False); result['import_result'] = value
            code = value.get('exit_code', 0 if value.get('can_commit') else 2)
            result.update(gate_level={0: 'pass', 1: 'degraded', 2: 'blocked'}[code], exit_code=code)
        elif args.command == 'promote':
            value, manifest, saved = _promote_candidate(root,args.release,active)
            result.update(gate_level=manifest['gate_level'],exit_code=1 if manifest['gate_level']=='degraded' else 0,
                          degraded_reasons=manifest['degraded_reasons'],warnings=saved.get('warnings',[]),
                          active_build_id=args.release,previous_build_id=value['previous_build_id'],
                          activation=value['activation'],activation_journal=value['journal'],
                          promoted_manifest_sha256=saved['candidate_manifest_sha256'],
                          promoted_as_of=manifest['as_of'])
            context['retained_plan']=saved.get('retained_plan') or {}
        elif args.command == 'rollback':
            if not args.to:
                raise PipelineFailure('rollback_target_required')
            value = release.rollback_to(root, args.to)
            manifest = release.validate_release(value['release_dir'])
            gate = manifest['gate_level']
            result.update(gate_level=gate, exit_code=1 if gate == 'degraded' else 0,
                          degraded_reasons=manifest['degraded_reasons'], activation=value['activation'], active_build_id=args.to,
                          activation_journal=value.get('journal'))
    except KeyboardInterrupt:
        result['degraded_reasons'].append(_reason('interrupted'))
    except Exception as exc:
        code = getattr(exc, 'code', None) or ('pipeline_busy' if isinstance(exc, runtime.PipelineBusy) else type(exc).__name__)
        result['degraded_reasons'].append(_reason(code, detail=runtime.redact(str(exc))))
        if code == 'pipeline_busy' and not locked:
            try:
                observed_active = release.read_active(root)
                result['active_build_id'] = observed_active['build_id'] if observed_active else None
                result['activation'] = 'kept_previous' if observed_active else 'not_started'
            except Exception:
                result['active_build_id'] = 'unknown'
                result['warnings'].append(_reason('active_release_unreadable'))
        if code == 'release_recovery_required':
            result['activation'] = 'rollback_failed'
        elif code == 'activation_failed':
            result['activation'] = 'restored_previous'
    finally:
        _sync_retained_plan(result, context)
        if locked:
            try:
                if result['exit_code'] == 2:
                    recovery = release.recover_release(root)
                    active = release.read_active(root)
                    result['active_build_id'] = active['build_id'] if active else None
                    if recovery.get('recovered'):
                        result['activation'] = 'restored_previous'
                    elif result['activation'] not in ('restored_previous', 'rollback_failed'):
                        result['activation'] = 'kept_previous' if active else 'not_started'
                print(write_health_report(result, root=root))
                # 正式切换回执成功后登记历史。SQLite 为可重建的本地查询副本，
                # 登记失败要可见且能补录，不能反向改变已提交的发布事务。
                if (result.get('exit_code') in (0, 1) and result.get('activation') in ('activated','rolled_back','rollback')
                        and (Path(root)/'数据治理/历史.py').is_file()):
                    try:
                        from 数据治理.历史 import active_receipt
                        active_receipt(root,result)
                    except Exception as archive_error:
                        print('本地历史登记失败，可用 tools/数据治理.py 历史补录 恢复。'+type(archive_error).__name__,file=sys.stderr)
                        try:
                            runtime.atomic_write_json(Path(root)/'._pipeline'/'runs'/bid/'history_pending.json',
                                {'build_id':result.get('active_build_id'),'error':type(archive_error).__name__})
                        except OSError:
                            pass
            except Exception as exc:
                result.update(gate_level='blocked', exit_code=2)
                result['degraded_reasons'].append(_reason('report_or_recovery_failed', detail=runtime.redact(str(exc))))
                try:
                    if result.get('activation_journal'):
                        result.update(release.restore_activation(root, result['activation_journal']))
                except Exception as restore_exc:
                    result['activation'] = 'rollback_failed'
                    result['degraded_reasons'].append(_reason('rollback_failed', detail=runtime.redact(str(restore_exc))))
                print(_report_text(result), file=sys.stderr)
                try:
                    runtime.atomic_write_json(root / '._pipeline' / 'runs' / bid / 'result.json', result)
                    runtime.atomic_write_json(root / '._pipeline' / 'runs' / bid / 'emergency.json', result)
                except Exception:
                    pass
            finally:
                lease_cm.__exit__(None, None, None)
        elif args.command != 'ingest' or args.commit:
            print(_report_text(result), file=sys.stderr)
    return result['exit_code']


if __name__ == '__main__':
    raise SystemExit(main())
