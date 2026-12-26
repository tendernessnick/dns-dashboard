# -*- coding: utf-8 -*-
"""P0 whole-batch import. Sorftime is frozen, including --force.

Preview and commit share a pure validator. Original files are never moved/deleted.
Importing this module does not read business files, create directories or connect.
"""
import argparse
import csv
import hashlib
import datetime as dt
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
PROJECT_ROOT = BASE.parent
DROP_ROOT = BASE / '人工投递箱'
for _folder in (HERE, PROJECT_ROOT):
    if str(_folder) not in sys.path:
        sys.path.insert(0, str(_folder))
from _data_contract import index_csv_datasets, normalize_pid
from _ingest_validation import (ANNUAL_COLUMNS, FROZEN_KINDS, RECRUITMENT_KINDS,
                                RECRUITMENT_COLUMNS, RECRUITMENT_TARGETS)
from _import_transaction import prepare_batch, commit_batch, ImportTransactionError


def _clock(as_of=None):
    return as_of or dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat()


def _frozen(kind):
    if str(kind).strip().lower() in FROZEN_KINDS:
        raise ImportTransactionError('onboarding_not_approved')


def _read_tabular_rows(path):
    """Strict read-only compatibility helper. No date or currency inference."""
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ImportTransactionError('regular_source_file_required')
    if path.suffix.lower() == '.csv':
        for encoding in ('utf-8-sig', 'utf-8', 'gb18030'):
            try:
                with path.open(encoding=encoding, newline='') as stream:
                    reader = csv.DictReader(stream, strict=True)
                    fields = reader.fieldnames or []
                    if not fields or any(not x.strip() for x in fields) or len(fields) != len(set(fields)):
                        raise ImportTransactionError('source_header_mismatch')
                    rows = list(reader)
                    if any(None in row or any(v is None for v in row.values()) for row in rows):
                        raise ImportTransactionError('source_row_width_mismatch')
                    return rows
            except UnicodeDecodeError:
                continue
        raise ImportTransactionError('source_encoding_unknown')
    if path.suffix.lower() in ('.xlsx', '.xlsm'):
        import openpyxl
        workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
        try:
            iterator = workbook[workbook.sheetnames[0]].iter_rows(values_only=True)
            fields = [str(v or '').strip() for v in next(iterator, ())]
            if not fields or any(not v for v in fields) or len(fields) != len(set(fields)):
                raise ImportTransactionError('source_header_mismatch')
            result = []
            for row in iterator:
                if not any(v not in (None, '') for v in row):
                    continue
                if len(row) != len(fields):
                    raise ImportTransactionError('source_row_width_mismatch')
                result.append(dict(zip(fields, row)))
            return result
        finally:
            workbook.close()
    raise ImportTransactionError('unsupported_source_format')


def _parse_recruitment(path, date_override=None):
    path = Path(path)
    if path.suffix.lower() != '.csv' or date_override is not None:
        raise ImportTransactionError('recruitment_requires_dated_csv')
    rows = _read_tabular_rows(path)
    if not rows or list(rows[0]) != RECRUITMENT_COLUMNS:
        raise ImportTransactionError('source_header_mismatch')
    records = []
    for index, values in enumerate(rows, 2):
        target = RECRUITMENT_TARGETS.get(values['公司'])
        if not target:
            raise ImportTransactionError('recruitment_company_unknown')
        records.append({'pid': target[0], 'values': values, 'columns': list(RECRUITMENT_COLUMNS),
                        'source_columns': list(values), 'source': {'file': str(path.resolve()), 'row': index}})
    return records


def _parse_annual(path, date_override=None):
    import _annual_report_customers as arc
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ImportTransactionError('regular_source_file_required')
    hit = arc.detect_peer_from_filename(path.name)
    if not hit:
        raise ImportTransactionError('annual_company_unknown')
    pid, short, full_name = hit
    result = arc.parse_annual_report_pdf(str(path), expected_pid=pid)
    if date_override and str(date_override) != result['date']:
        raise ImportTransactionError('annual_period_override_conflict')
    values = {'数据日期': result['date'], '前五大客户占比%': result['share'],
              '金额(亿元)': result['amount_yi'], '单位': '%',
              '数据来源': '%s%s年年度报告PDF(前五名客户合计)' % (full_name, result['year']),
              '备注': '前五名客户合计销售金额及占年度销售总额比例（%s）' % result['method'],
              '链接': '', '原文SHA256': hashlib.sha256(path.read_bytes()).hexdigest(), '采集时间': ''}
    return [{'pid': 'P%d' % pid, 'values': values, 'columns': list(ANNUAL_COLUMNS),
             'source': {'file': str(path.resolve()), 'row': 1}}]


def _load_registry(root):
    path = Path(root) / '看板数据固化' / '词条注册表.csv'
    with path.open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream)), path


def _existing_and_targets(root, records):
    import _annual_report_customers as arc
    csv_dir = Path(root) / '看板数据固化' / 'CSV数据'
    indexed = index_csv_datasets(csv_dir.glob('*.csv')) if csv_dir.exists() else {}
    tables, targets = {}, {}
    jobs = {pid: (mid, name) for name, (pid, mid) in RECRUITMENT_TARGETS.items()}
    for pid in {normalize_pid(row['pid']) for row in records}:
        if pid in indexed:
            path = Path(indexed[pid])
            if path.is_symlink():
                raise ImportTransactionError('symlink_not_allowed')
            raw = path.read_bytes()
            import hashlib, io
            reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig'), newline=''), strict=True)
            rows = list(reader)
            columns = reader.fieldnames or []
            if not columns or any(None in row or any(v is None for v in row.values()) for row in rows):
                raise ImportTransactionError('existing_header_mismatch')
            tables[pid] = {'columns': columns, 'rows': rows, 'sha256': hashlib.sha256(raw).hexdigest()}
        elif pid in jobs:
            mid, company = jobs[pid]
            path = csv_dir / f'{mid}-竞对同业-{pid}-{company}非实习招聘职位量监测.csv'
        else:
            number = int(pid[1:])
            if number not in arc.PEER_CUSTOMER_MAP:
                raise ImportTransactionError('target_not_configured')
            path = csv_dir / Path(arc.csv_path_for(number)).name
        targets[pid] = path
    return tables, targets


def _preflight(files, kind, *, as_of, project_root, date_override=None):
    kind = str(kind).strip().lower()
    _frozen(kind)
    if kind in RECRUITMENT_KINDS:
        kind = 'recruitment'
    if kind not in ('pdf', 'annual', 'annual_pdf', 'recruitment', 'mixed'):
        raise ImportTransactionError('unsupported_import_kind')
    records = []
    for path in files:
        if kind == 'mixed' and path.parent.name not in ('同业招聘', '年报PDF'):
            raise ImportTransactionError('unknown_import_lane')
        recruitment = kind == 'recruitment' or (kind == 'mixed' and path.parent.name == '同业招聘')
        records.extend((_parse_recruitment if recruitment else _parse_annual)(path, date_override))
    registry, registry_path = _load_registry(project_root)
    tables, targets = _existing_and_targets(project_root, records)
    for record in records:
        # 同份年报重复预检时保留已查验的原文链接和采集时钟。不同版本按重复键冲突处理。
        values = record['values']
        for previous in tables.get(record['pid'], {}).get('rows', []):
            if (values.get('原文SHA256') and previous.get('原文SHA256') == values['原文SHA256']
                    and previous.get('数据日期') == values['数据日期']):
                for field in ('链接', '采集时间', '数据来源', '备注'):
                    values[field] = previous.get(field, '')
    import common
    return prepare_batch(records=records, kind=kind, registry=registry,
                         existing_tables=tables, targets=targets, sources=files,
                         config_paths=[registry_path], as_of=as_of,
                         range_validator=common.range_validator, project_root=project_root)


def _blocked(code, *, processed=0):
    return {'processed': processed, 'ok': 0, 'failed': processed or 1, 'items': [],
            'counts': {'input_rows': 0, 'accepted_rows': 0, 'rejected_rows': 0,
                       'skipped_rows': 0, 'committed_rows': 0},
            'can_commit': False, 'state': 'REJECTED', 'exit_code': 2, 'error_code': str(code)}


def import_files(files, kind, *, dry_run=False, date_override=None, as_of=None,
                 project_root=None, force=False):
    """One explicit file set; --force cannot enable frozen onboarding."""
    files = [Path(value).absolute() for value in files]
    root = Path(project_root or PROJECT_ROOT).resolve()
    if not files:
        return {'processed': 0, 'ok': 0, 'failed': 0, 'items': [], 'state': 'EMPTY',
                'counts': {'input_rows': 0, 'accepted_rows': 0, 'rejected_rows': 0,
                           'skipped_rows': 0, 'committed_rows': 0}, 'can_commit': True, 'exit_code': 0}
    try:
        _frozen(kind)
        if dry_run:
            plan = _preflight(files, kind, as_of=_clock(as_of), project_root=root,
                              date_override=date_override)
            result = {'state': 'PREVIEW', 'counts': dict(plan['validation']['counts']),
                      'can_commit': plan['can_commit'], 'exit_code': 0 if plan['can_commit'] else 2,
                      'issues': plan['validation']['issues'], 'batch_id': plan['batch_id']}
        else:
            from _pipeline_runtime import lease_context
            with lease_context(root, allow_join=True) as lease:
                plan = _preflight(files, kind, as_of=_clock(as_of), project_root=root,
                                  date_override=date_override)
                result = commit_batch(plan, journal_root=root / '._pipeline' / 'imports', lease=lease)
        success = result['exit_code'] == 0
        return result | {'processed': len(files), 'ok': len(files) if success else 0,
                         'failed': 0 if success else len(files),
                         'items': [{'file': path.name, 'ok': success} for path in files]}
    except Exception as exc:
        return _blocked(getattr(exc, 'code', 'import_' + type(exc).__name__), processed=len(files))


def ingest_recruitment_file(path, date_override=None, dry_run=False, *, as_of=None, project_root=None):
    return import_files([path], 'recruitment', date_override=date_override, dry_run=dry_run,
                        as_of=as_of, project_root=project_root)


def ingest_sorftime_file(path, date_override=None, dry_run=False):
    raise ImportTransactionError('onboarding_not_approved')


def ingest_annual_pdf_file(path, dry_run=False, *, as_of=None, project_root=None):
    return import_files([path], 'pdf', dry_run=dry_run, as_of=as_of, project_root=project_root)


def scan_and_ingest(drop_root=None, dry_run=False, *, as_of=None, project_root=None, force=False):
    """One scan is one batch; a frozen file rejects the entire batch unchanged."""
    root = Path(drop_root or (Path(project_root or PROJECT_ROOT) / '看板数据固化' / '人工投递箱'))
    lanes = [('同业招聘', ('.csv',), 'recruitment'),
             ('Sorftime电商大盘', ('.xlsx', '.xlsm', '.csv'), 'sorftime'),
             ('年报PDF', ('.pdf',), 'pdf')]
    selected = []
    for lane, extensions, kind in lanes:
        directory = root / lane
        if not directory.is_dir():
            continue
        for path in sorted(directory.iterdir()):
            if (path.is_file() and path.suffix.lower() in extensions and
                    not path.name.startswith(('~', '.', '_')) and '模板' not in path.name):
                # 旧深圳检索卡和技术样本保留在原投递位置，仅精确匹配已归档版本时跳过。
                if (kind == 'recruitment' and path.name == '同业招聘_20261226_标准汇总.csv'
                        and not path.is_symlink() and (root.parent / 'CSV数据' / '_归档' / '同业招聘_旧口径_20261226').is_dir()
                        and hashlib.sha256(path.read_bytes()).hexdigest() == '5d97494ffcf29ddd16e3d7d37aa52cb65c8dba97063ad8577e1a04c8215738de'):
                    continue
                selected.append((path, kind))
    if any(kind in FROZEN_KINDS for _, kind in selected):
        return _blocked('onboarding_not_approved', processed=len(selected))
    kinds = {kind for _, kind in selected}
    kind = 'mixed' if len(kinds) > 1 else next(iter(kinds), 'pdf')
    return import_files([path for path, _ in selected], kind, dry_run=dry_run,
                        as_of=as_of, project_root=project_root, force=force)


def main(argv=None):
    parser = argparse.ArgumentParser(description='受控批次导入；招聘仅接收标准CSV，Sorftime保持冻结')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--commit', action='store_true')
    parser.add_argument('--import-file', action='append')
    parser.add_argument('--kind', choices=('recruitment', '招聘', '同业招聘', 'sorftime', 'pdf'))
    parser.add_argument('--date')
    parser.add_argument('--as-of')
    parser.add_argument('--project-root')
    parser.add_argument('--force', action='store_true', help='不绕过冻结、校验或事务')
    args = parser.parse_args(argv)
    if args.dry_run and args.commit:
        parser.error('--dry-run与--commit不可同时使用')
    if args.import_file and not args.kind:
        parser.error('--import-file必须同时指定--kind')
    if args.import_file:
        result = import_files(args.import_file, args.kind, dry_run=args.dry_run,
                              date_override=args.date, as_of=args.as_of,
                              project_root=args.project_root, force=args.force)
    else:
        result = scan_and_ingest(dry_run=args.dry_run, as_of=args.as_of,
                                 project_root=args.project_root, force=args.force)
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))
    return result['exit_code']


if __name__ == '__main__':
    raise SystemExit(main())