# -*- coding: utf-8 -*-
"""独立数据对账器（P0，测试主责）。

铁律：不 import 项目任何产品/数据代码（生成数据.py、common.py、_data_contract.py、
run_pipeline.py、_release_transaction.py 等）；CSV/JSON/data.js 的读取、解析、聚合
全部由本文件独立实现，确保「CSV → data.js」不靠同一段计算代码自证。

CLI 契约（与 run_pipeline.py 的「独立数据对账」阶段兼容）：
    python -B -X utf8 verify_data_reconciliation.py
        --csv-dir <dir> --registry <path> --traceability <path>
        --data-js <path> --report <json_path>
退出码：0 = 无阻断级差异；2 = 存在阻断级差异或执行异常（并尽力写出报告）。
报告 JSON 必填结构：{"checked": <正整数>, "items": [...], "summary": {...}}；
item = {"pid", "check", "expected", "actual", "level", "detail"}，level ∈
info / warn / error，error 为阻断级（run_pipeline 据此判 2）。

对账输入为本次构建物化后的有效输入快照（--csv-dir/--registry/--traceability 均指
该快照）；有意保留的旧值已在快照内，不与被拒新原始数据比较。
"""
import argparse
import csv
import datetime as dt
import json
import math
import re
import sys
import tempfile
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

SKIP_COLS = {'数据日期', '数据来源', '备注'}
DEFAULT_SLA = {'每日': 7, '每周': 16, '每月': 55, '每季': 125, '半年度': 220, '每年': 420}
DECLARATIONS = (('DDATA', r'\bconst\s+DDATA\s*='), ('TOPS', r'\bvar\s+TOPS\s*='))
LEVELS = ('info', 'warn', 'error')


# ---------------- 独立基础解析（不依赖产品代码） ----------------

def num(value):
    """独立数值解析：与导出规范语义一致（去千分位/%/亿元后 float；非有限数为 None）。"""
    try:
        x = float(str(value).replace(',', '').replace('%', '').replace('亿元', '').strip())
        return x if math.isfinite(x) else None
    except Exception:
        return None


def parse_date(value):
    text = str(value or '').strip()
    if not text or not re.match(r'^\d{4}-\d{2}-\d{2}(?:$|[T ])', text):
        return None
    try:
        if len(text) == 10:
            return dt.date.fromisoformat(text)
        stamp = dt.datetime.fromisoformat(text.replace('Z', '+00:00'))
        return stamp.date() if stamp.tzinfo is None else stamp.date()
    except ValueError:
        return None


def normalize_pid(value):
    m = re.fullmatch(r'P0*(\d+)', str(value or '').strip(), re.I)
    if not m or int(m[1]) <= 0:
        raise ValueError('invalid_pid: %r' % (value,))
    return 'P' + str(int(m[1]))


def read_csv_rows(path):
    with open(path, encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        fieldnames = reader.fieldnames or []
        rows = list(reader)
    return fieldnames, [{k: (v if v is not None else '') for k, v in r.items()} for r in rows]


def load_data_js(path):
    """独立解析 data.js 的 DDATA 与 TOPS 声明（标准 JSON 逐段 raw_decode）。"""
    text = Path(path).read_text(encoding='utf-8')
    decoder = json.JSONDecoder(parse_constant=lambda _c: (_ for _ in ()).throw(ValueError('nonfinite_json_constant')))
    result = {}
    for key, pattern in DECLARATIONS:
        m = re.search(pattern, text)
        if not m:
            raise ValueError('data_js_declaration_missing: %s' % key)
        tail = text[m.end():].lstrip()
        value, end = decoder.raw_decode(tail)
        if not isinstance(value, dict) or not tail[end:].lstrip().startswith(';'):
            raise ValueError('invalid_data_js_json: %s' % key)
        result[key] = value
    return result


def index_csv_files(csv_dir):
    """独立索引活跃 CSV：文件名 -P数字-；路径含 _归档/验证 视为非活跃；重复 P 号记录冲突。"""
    index, conflicts = {}, []
    for path in sorted(Path(csv_dir).glob('*.csv')):
        parts = path.as_posix().replace('\\', '/').split('/')
        if '_归档' in parts or '验证' in parts:
            continue
        m = re.search(r'-P(\d+)-.*\.csv$', path.name, re.I)
        if not m:
            continue
        pid = 'P' + str(int(m[1]))
        if pid in index:
            conflicts.append((pid, index[pid], str(path)))
        else:
            index[pid] = path
    return index, conflicts


def read_registry(path):
    rows = read_csv_rows(path)[1]
    index = {}
    for row in rows:
        pid = normalize_pid(row.get('P号'))
        if pid in index:
            raise ValueError('duplicate_registry_pid: %s' % pid)
        index[pid] = row
    return index


# ---------------- 对账主体 ----------------

class Reconciler:
    def __init__(self, csv_dir, registry_path, traceability_path, data_js_path):
        self.csv_dir = Path(csv_dir)
        self.registry = read_registry(registry_path)
        self.traceability = read_registry(traceability_path)
        self.js = load_data_js(data_js_path)
        self.ddata = self.js['DDATA']
        self.tops = self.js['TOPS']
        self.series_pid_re = re.compile(r'^P\d+$')
        self.items = []
        self.counts = dict(series=0, rows=0, tops=0, freshness=0, structural=0)

    def item(self, level, check, pid, expected, actual, detail=''):
        self.items.append({'pid': pid or '-', 'check': check, 'expected': expected,
                           'actual': actual, 'level': level, 'detail': str(detail)})

    def error(self, check, pid, expected, actual, detail=''):
        self.item('error', check, pid, expected, actual, detail)

    def warn(self, check, pid, expected, actual, detail=''):
        self.item('warn', check, pid, expected, actual, detail)

    def tolerance(self, row):
        try:
            digits = int((row or {}).get('小数位') or 2)
        except (TypeError, ValueError):
            digits = 2
        if digits < 0:
            digits = 0
        return 0.5 * (10.0 ** -digits)

    def expected_series(self, registry_row, fieldnames, raw):
        num_cols = [c for c in fieldnames
                    if c not in SKIP_COLS and any(num(r.get(c)) is not None for r in raw)]
        primary = (registry_row or {}).get('主数值列')
        if primary in num_cols:
            num_cols.remove(primary)
            num_cols.insert(0, primary)
        rows, invalid_dates = [], []
        for r in raw:
            values = [num(r.get(c)) for c in num_cols]
            if any(v is not None for v in values):
                date = str(r.get('数据日期') or '')
                if parse_date(date) is None or len(date) != 10:
                    invalid_dates.append(date)
                rows.append([date] + values)
        rows.sort(key=lambda row: row[0])
        return num_cols, rows, invalid_dates

    def check_structural(self, csv_index, csv_conflicts):
        self.counts['structural'] += 5
        for pid, first, second in csv_conflicts:
            self.error('csv_pid_duplicate', pid, '唯一活跃CSV', [str(first), str(second)], '同 P 号多活跃 CSV')
        reg_only = sorted(set(self.registry) - set(self.traceability))
        tr_only = sorted(set(self.traceability) - set(self.registry))
        if reg_only or tr_only:
            self.error('registry_traceability_drift', None, '集合一致', {'仅注册表': reg_only, '仅溯源表': tr_only})
        unregistered = sorted(set(csv_index) - set(self.registry))
        if unregistered:
            self.error('csv_pid_unregistered', None, 'CSV⊆注册表', unregistered)
        exported = {k for k in self.ddata if self.series_pid_re.match(k)}
        without_csv = sorted(exported - set(csv_index))
        if without_csv:
            self.error('exported_series_without_csv', None, '导出序列均来自CSV', without_csv)
        freshness = self.ddata.get('_freshness') or {}
        missing_freshness = sorted(set(self.registry) - set(freshness))
        if missing_freshness:
            self.error('freshness_entry_missing', None, '每注册词条一项', missing_freshness)

    def check_series(self, csv_index):
        for pid in sorted(csv_index):
            self.counts['series'] += 1
            row = self.registry.get(pid)
            fieldnames, raw = read_csv_rows(csv_index[pid])
            entry = self.ddata.get(pid)
            if entry is None and not raw:
                continue  # 空数据集不导出，符合契约
            if entry is None:
                self.error('series_missing', pid, 'DDATA 序列存在', '缺失', '有CSV有效行但未导出')
                continue
            num_cols, rows, invalid_dates = self.expected_series(row, fieldnames, raw)
            if invalid_dates:
                self.error('csv_date_invalid', pid, 'YYYY-MM-DD 有效日期', invalid_dates[:5])
            if list(entry.get('cols') or []) != num_cols:
                self.error('cols_mismatch', pid, num_cols, list(entry.get('cols') or []))
            actual_rows = list(entry.get('rows') or [])
            if len(actual_rows) != len(rows):
                self.error('row_count_mismatch', pid, len(rows), len(actual_rows))
            tol = self.tolerance(row)
            limit = min(len(rows), len(actual_rows))
            for i in range(limit):
                expected_row, actual_row = rows[i], actual_rows[i]
                self.counts['rows'] += 1
                if str(expected_row[0]) != str(actual_row[0]):
                    self.error('row_date_mismatch', pid, expected_row[0], actual_row[0], '第%d行' % (i + 1))
                    continue
                for j in range(1, len(expected_row)):
                    e, a = expected_row[j], actual_row[j] if j < len(actual_row) else None
                    if e is None and a is None:
                        continue
                    if (e is None) != (a is None):
                        self.error('row_value_missing', pid, e, a, '第%d行 %s' % (i + 1, num_cols[j - 1]))
                    elif e != a and abs(e - a) > max(1e-9, tol):
                        self.error('row_value_mismatch', pid, e, a, '第%d行 %s' % (i + 1, num_cols[j - 1]))
            src = next((str(r.get('数据来源') or '') for r in reversed(raw) if r.get('数据来源')), '')
            if str(entry.get('src') or '') != src:
                self.warn('src_mismatch', pid, src, entry.get('src'))
            if str(entry.get('file') or '') != csv_index[pid].name:
                self.warn('file_name_mismatch', pid, csv_index[pid].name, entry.get('file'))

    def check_tops(self, csv_index):
        labeled = {pid: row for pid, row in self.registry.items() if str(row.get('榜单标签') or '').strip()}
        for pid in sorted(set(self.tops) - set(labeled)):
            self.counts['tops'] += 1
            self.error('tops_unlabeled', pid, '无榜单标签', '存在 TOPS 导出')
        for pid, row in sorted(labeled.items()):
            self.counts['tops'] += 1
            entry = self.tops.get(pid)
            if pid not in csv_index:
                continue
            if entry is None:
                self.error('tops_missing', pid, 'TOPS 导出存在', '缺失', '注册表有榜单标签且有CSV')
                continue
            fieldnames, raw = read_csv_rows(csv_index[pid])
            if not raw:
                continue
            last = max(str(r.get('数据日期') or '') for r in raw)
            if str(entry.get('date') or '') != last:
                self.error('tops_date_mismatch', pid, last, entry.get('date'))
            snap = [r for r in raw if str(r.get('数据日期') or '') == last]
            stats = self._tops_stats(pid, snap)
            if stats is None:
                continue
            actual = entry.get('sample_stats') or {}
            field_map = [('total', 'total'), ('anker_count', 'anker_count'), ('priced_count', 'priced_count'),
                         ('min_price', 'min_price'), ('max_price', 'max_price'),
                         ('median_price', 'median_price'), ('avg_price', 'avg_price')]
            for mine, theirs in field_map:
                e, a = stats[mine], actual.get(theirs)
                if isinstance(e, float) and isinstance(a, (int, float)) and not isinstance(a, bool):
                    if abs(e - float(a)) > 1e-9:
                        self.error('tops_stats_mismatch', pid, e, a, '%s（sample_stats）' % theirs)
                elif e != a:
                    self.error('tops_stats_mismatch', pid, e, a, '%s（sample_stats）' % theirs)
            for legacy, mine in (('total', 'total'), ('anker', 'anker_count'), ('avg', 'avg_price')):
                e, a = stats[mine], entry.get(legacy)
                if isinstance(e, float) and isinstance(a, (int, float)) and not isinstance(a, bool):
                    if abs(e - float(a)) > 1e-9:
                        self.error('tops_legacy_mismatch', pid, e, a, '旧字段 %s' % legacy)
                elif e != a:
                    self.error('tops_legacy_mismatch', pid, e, a, '旧字段 %s' % legacy)
            items = entry.get('items') or []
            if len(items) > 5:
                self.warn('tops_items_over_five', pid, '≤5条', len(items))

    def _tops_stats(self, pid, snap):
        prices, ranks, anker = [], set(), 0
        for row in snap:
            rank = str(row.get('排名') or '').strip()
            try:
                number = Decimal(rank)
                if not number.is_finite() or number <= 0 or number != number.to_integral_value():
                    raise ValueError()
            except (InvalidOperation, ValueError):
                self.error('toplist_rank_invalid', pid, '正整数排名', rank)
                return None
            if number in ranks:
                self.error('toplist_rank_duplicate', pid, '日期+排名唯一', rank)
                return None
            ranks.add(number)
            anker += int('anker' in str(row.get('标题') or '').lower())
            try:
                value = Decimal(str(row.get('价格USD') or ''))
            except InvalidOperation:
                continue
            if value.is_finite() and value > 0:
                prices.append(value)
        prices.sort()

        def money(value):
            return float(value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))

        n = len(prices)
        return {'total': len(snap), 'anker_count': int(anker), 'priced_count': n,
                'min_price': money(prices[0]) if n else None,
                'max_price': money(prices[-1]) if n else None,
                'median_price': money((prices[(n - 1) // 2] + prices[n // 2]) / 2) if n else None,
                'avg_price': money(sum(prices) / n) if n else None}

    def check_snapshot_and_freshness(self, csv_index):
        snapshot = self.ddata.get('_snapshot') or {}
        self.counts['structural'] += 1
        if not snapshot:
            self.error('snapshot_missing', None, 'DDATA._snapshot', '缺失')
            return
        as_of = parse_date(snapshot.get('as_of'))
        if as_of is None:
            self.error('snapshot_as_of_invalid', None, 'YYYY-MM-DD', snapshot.get('as_of'))
            return
        counts = snapshot.get('counts') or {}
        expected_counts = {
            'registered_item_count': len(self.registry),
            'onboard_item_count': sum(1 for r in self.registry.values() if str(r.get('状态') or '').strip() == '在板'),
            'csv_dataset_count': len(csv_index),
            'loaded_csv_series_count': len([k for k in self.ddata if self.series_pid_re.match(k)]),
        }
        for key, value in expected_counts.items():
            self.counts['structural'] += 1
            if counts.get(key) != value:
                self.error('snapshot_count_mismatch', None, value, counts.get(key), key)
        dates = []
        for pid in csv_index:
            for row in self.ddata.get(pid, {}).get('rows') or []:
                if str(row[0]) <= snapshot['as_of'] and parse_date(row[0]):
                    dates.append(str(row[0]))
        expected_asof = max(dates) if dates else None
        self.counts['structural'] += 1
        if snapshot.get('data_as_of') != expected_asof:
            self.error('data_as_of_mismatch', None, expected_asof, snapshot.get('data_as_of'))
        freshness = self.ddata.get('_freshness') or {}
        for pid, row in sorted(self.registry.items()):
            self.counts['freshness'] += 1
            entry = freshness.get(pid)
            if entry is None:
                continue  # 缺失已由 structural 检查报 error
            basis = str(row.get('新鲜度依据') or '').strip() or 'period_date'
            sla_raw = str(row.get('新鲜度SLA天') or '').strip()
            try:
                sla = int(sla_raw) if sla_raw else DEFAULT_SLA.get(str(row.get('更新频率') or '').strip())
                if sla is not None and sla <= 0:
                    sla = None
            except ValueError:
                sla = None
            if sla is not None and entry.get('sla_days') != sla:
                self.error('freshness_sla_mismatch', pid, sla, entry.get('sla_days'))
            series = self.ddata.get(pid, {})
            has_review_dir = str(row.get('图文目录') or '').strip()
            if pid in csv_index and not has_review_dir:
                valid = [r for r in (series.get('rows') or []) if len(r) > 1 and r[1] is not None]
                mine = valid[-1][0] if valid else None
                if mine is not None and entry.get('period_date') != mine:
                    self.error('freshness_period_mismatch', pid, mine, entry.get('period_date'))
                if basis == 'period_date' and mine is not None and sla is not None:
                    age = (as_of - parse_date(mine)).days
                    overdue = max(0, age - sla)
                    if entry.get('overdue_days') != overdue:
                        self.error('freshness_overdue_mismatch', pid, overdue, entry.get('overdue_days'))
                    if overdue > 0 and entry.get('freshness_status') == 'fresh':
                        self.error('freshness_green_despite_overdue', pid, 'stale', 'fresh',
                                   '独立重算超期%d天仍标新鲜' % overdue)
                    if overdue == 0 and entry.get('freshness_status') == 'stale':
                        self.warn('freshness_stale_unexplained', pid, 'fresh(数据所属期)', 'stale',
                                  '可能为采集钟超期，独立侧无法复核')

    def run(self):
        csv_index, conflicts = index_csv_files(self.csv_dir)
        self.check_structural(csv_index, conflicts)
        self.check_series(csv_index)
        self.check_tops(csv_index)
        self.check_snapshot_and_freshness(csv_index)
        return {
            'checked': sum(self.counts.values()) + len(self.items),
            'items': self.items,
            'summary': {
                'series_checked': self.counts['series'],
                'rows_checked': self.counts['rows'],
                'tops_checked': self.counts['tops'],
                'freshness_checked': self.counts['freshness'],
                'structural_checked': self.counts['structural'],
                'errors': sum(1 for i in self.items if i['level'] == 'error'),
                'warnings': sum(1 for i in self.items if i['level'] == 'warn'),
                'critical': sorted({(i['pid'], i['check']) for i in self.items if i['level'] == 'error'}),
            },
        }


def _write_report(report_path, payload):
    path = Path(report_path)
    if path.parent and not path.parent.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
    handle, tmp = tempfile.mkstemp(dir=str(path.parent or '.'), suffix='.tmp')
    try:
        with open(handle, 'w', encoding='utf-8') as stream:
            json.dump(payload, stream, ensure_ascii=False, indent=1)
        import os
        os.replace(tmp, path)
    finally:
        if Path(tmp).exists():
            Path(tmp).unlink()


def main(argv=None):
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description='P0 独立数据对账器（不导入产品计算路径）')
    parser.add_argument('--csv-dir', default=str(root / '看板数据固化' / 'CSV数据'))
    parser.add_argument('--registry', default=str(root / '看板数据固化' / '词条注册表.csv'))
    parser.add_argument('--traceability', default=str(root / '看板数据固化' / '溯源表.csv'))
    parser.add_argument('--data-js', default=str(root / '看板' / 'data.js'))
    parser.add_argument('--report')
    args = parser.parse_args(argv)
    payload, code = None, 2
    try:
        reconciler = Reconciler(args.csv_dir, args.registry, args.traceability, args.data_js)
        payload = reconciler.run()
        code = 2 if payload['summary']['errors'] else 0
    except Exception as exc:  # noqa: BLE001
        payload = {'checked': 1, 'items': [{'pid': '-', 'check': 'reconciler_execution_error',
                                            'expected': '正常执行', 'actual': type(exc).__name__,
                                            'level': 'error', 'detail': str(exc)[:500]}],
                   'summary': {'series_checked': 0, 'rows_checked': 0, 'tops_checked': 0,
                               'freshness_checked': 0, 'structural_checked': 0, 'errors': 1,
                               'warnings': 0, 'critical': [('-', 'reconciler_execution_error')]}}
    try:
        if args.report:
            _write_report(args.report, payload)
    except Exception as exc:  # noqa: BLE001
        print('[对账] 报告写入失败: %s: %s' % (type(exc).__name__, exc), file=sys.stderr)
        return 2
    summary = payload['summary']
    print('[对账] checked=%d series=%d rows=%d tops=%d freshness=%d errors=%d warn=%d -> exit=%d'
          % (payload['checked'], summary['series_checked'], summary['rows_checked'],
             summary['tops_checked'], summary['freshness_checked'], summary['errors'],
             summary['warnings'], code))
    for item in payload['items']:
        if item['level'] == 'error':
            print('  [ERROR] %s %s: expected=%r actual=%r %s'
                  % (item['pid'], item['check'], item['expected'], item['actual'], item['detail']))
    return code


if __name__ == '__main__':
    raise SystemExit(main())
