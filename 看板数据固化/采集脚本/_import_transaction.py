"""Recoverable, whole-batch file import transactions (standard library only).

Preparation is read-only.  Commit/recovery require the shared pipeline lease.
The journal is the durable decision record; source files are never removed.
"""
import contextlib
import copy
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import uuid

from _data_contract import FROZEN_PIDS, normalize_pid, registry_index
from _ingest_validation import FROZEN_KINDS, validate_records


class ImportTransactionError(RuntimeError):
    def __init__(self, code):
        self.code = str(code)
        super().__init__(self.code)


def _digest_bytes(value):
    return hashlib.sha256(value).hexdigest()


def _json_bytes(value):
    def safe(item):
        if isinstance(item, float) and not math.isfinite(item):
            return '[invalid_nonfinite]'
        if isinstance(item, dict):
            return {str(k): safe(v) for k, v in item.items()}
        if isinstance(item, (list, tuple)):
            return [safe(v) for v in item]
        if item is None or isinstance(item, (str, bool, int, float)):
            return item
        return str(item)
    return json.dumps(safe(value), ensure_ascii=False, sort_keys=True,
                      separators=(',', ':'), allow_nan=False).encode('utf-8')


def _fingerprint(path):
    path = Path(path)
    if path.is_symlink():
        raise ImportTransactionError('symlink_not_allowed')
    if not path.exists():
        return None
    if not path.is_file():
        raise ImportTransactionError('regular_file_required')
    return _digest_bytes(path.read_bytes())


def _path(path):
    value = Path(path)
    if value.is_symlink():
        raise ImportTransactionError('symlink_not_allowed')
    return value.resolve()


def _assert_batch_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,95}', value):
        raise ImportTransactionError('invalid_batch_id')
    return value


def _csv_text(columns, rows):
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=columns, extrasaction='raise')
    writer.writeheader()
    writer.writerows({c: '' if r.get(c) is None else r.get(c, '') for c in columns} for r in rows)
    return '\ufeff' + stream.getvalue()


def prepare_batch(*, records, kind, registry, existing_tables, targets,
                  sources=(), config_paths=(), as_of, range_validator=None,
                  batch_id=None, project_root=None):
    """Read-only validation and complete candidate-file plan; never creates files.

    targets is a trusted {P-ID: absolute CSV path} mapping.  sources/config_paths
    are existing files whose byte hashes must remain unchanged until commit.
    """
    kind = str(kind).strip().lower()
    records = copy.deepcopy(list(records))
    registry_rows = list(registry.values()) if isinstance(registry, dict) else list(registry)
    reg = registry_index(registry_rows)
    clean_targets = {normalize_pid(pid): _path(path) for pid, path in targets.items()}
    if any(path.suffix.lower() != '.csv' for path in clean_targets.values()):
        raise ImportTransactionError('csv_target_required')
    if len({str(path).casefold() for path in clean_targets.values()}) != len(clean_targets):
        raise ImportTransactionError('duplicate_target_path')
    validation = validate_records(records, kind, reg, existing_tables, as_of, range_validator)
    source_state = [{'path': str(_path(path)), 'sha256': _fingerprint(_path(path))}
                    for path in sources]
    config_state = [{'path': str(_path(path)), 'sha256': _fingerprint(_path(path))}
                    for path in config_paths]
    if any(item['sha256'] is None for item in source_state + config_state):
        raise ImportTransactionError('input_file_missing')
    grouped = {}
    for row in validation['accepted_rows']:
        grouped.setdefault(row['pid'], []).append(row['values'])
    changes = []
    for pid, incoming in sorted(grouped.items()):
        if pid not in clean_targets:
            raise ImportTransactionError('target_not_configured')
        target = clean_targets[pid]
        prior = existing_tables.get(pid, {}) or {}
        before_hash = None
        if target.exists():
            actual_bytes = target.read_bytes()
            before_hash = _digest_bytes(actual_bytes)
            try:
                reader = csv.DictReader(io.StringIO(actual_bytes.decode('utf-8-sig'), newline=''), strict=True)
                actual_rows = list(reader)
                if (reader.fieldnames != prior.get('columns') or
                        actual_rows != prior.get('rows')):
                    raise ImportTransactionError('existing_table_snapshot_mismatch')
            except (UnicodeError, csv.Error):
                raise ImportTransactionError('existing_table_unreadable') from None
        if prior.get('sha256') is not None and prior['sha256'] != before_hash:
            raise ImportTransactionError('target_changed_during_preflight')
        # Schema is a trusted registry setting, never taken from source content.
        schema = reg[pid].get('ingest_schema') or {}
        columns = list(schema.get('columns') or [])
        from _ingest_validation import RECRUITMENT_KINDS, _schema
        if kind in RECRUITMENT_KINDS or kind == 'mixed' or (not columns and kind in ('pdf', 'annual_pdf', 'annual')):
            columns = list(_schema(reg[pid], kind)['columns'])
        if not columns:
            raise ImportTransactionError('schema_not_configured')
        previous_rows = copy.deepcopy(prior.get('rows') or [])
        candidate_rows = previous_rows + incoming
        candidate_rows.sort(key=lambda row: str(row.get(columns[0], '')))
        text = _csv_text(columns, candidate_rows)
        changes.append({'pid': pid, 'path': str(target), 'parent': str(target.parent),
                        'before_sha256': before_hash,
                        'after_sha256': _digest_bytes(text.encode('utf-8')),
                        'candidate_text': text, 'accepted_rows': len(incoming),
                        'columns': columns})
    identity = {'kind': kind, 'records': records,
                'source_hashes': sorted(item['sha256'] for item in source_state),
                'registry': registry_rows,
                'target_paths': sorted(str(path) for path in clean_targets.values())}
    root = _path(project_root) if project_root is not None else (
        next(iter(clean_targets.values())).parent.parent if clean_targets else Path.cwd().resolve())
    plan = {'schema_version': 1,
            'batch_id': _assert_batch_id(batch_id or dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ-') + uuid.uuid4().hex[:12]),
            'kind': kind, 'project_root': str(root), 'as_of': str(as_of),
            'idempotency_key': _digest_bytes(_json_bytes(identity)),
            'sources': source_state, 'config_files': config_state,
            'changes': changes, 'validation': validation,
            'can_commit': bool(validation['can_commit'])}
    plan['plan_sha256'] = _digest_bytes(_json_bytes(plan))
    return plan


def _runtime():
    root = str(Path(__file__).resolve().parents[2])
    if root not in sys.path:
        sys.path.insert(0, root)
    import _pipeline_runtime
    return _pipeline_runtime


def _lease(plan, lease):
    if lease is not None:
        if not hasattr(lease, 'assert_valid'):
            raise ImportTransactionError('valid_lease_required')
        lease.assert_valid()
        if Path(lease.root).resolve() != Path(plan['project_root']).resolve():
            raise ImportTransactionError('lease_root_mismatch')
        return contextlib.nullcontext(lease)
    return _runtime().lease_context(Path(plan['project_root']), allow_join=True)


def _write_bytes(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    try:
        with temp.open('wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        if temp.exists():
            temp.unlink()


def _save_journal(path, journal):
    _write_bytes(path, _json_bytes(journal))


def _replace_target(candidate, target):
    """Separate fault-injection seam; metadata writes are not target commits."""
    os.replace(candidate, target)


def _restore_target(backup, target):
    _write_bytes(target, Path(backup).read_bytes())


def _check_plan(plan):
    expected = plan.get('plan_sha256')
    body = {k: v for k, v in plan.items() if k != 'plan_sha256'}
    if expected != _digest_bytes(_json_bytes(body)):
        raise ImportTransactionError('plan_hash_mismatch')
    _assert_batch_id(plan.get('batch_id'))
    if plan.get('kind') in FROZEN_KINDS or any(
            change.get('pid') in FROZEN_PIDS for change in plan.get('changes', [])):
        raise ImportTransactionError('onboarding_not_approved')
    for change in plan.get('changes', []):
        target = _path(change['path'])
        if (target.parent != _path(change['parent']) or target.suffix.lower() != '.csv'
                or not target.is_relative_to(_path(plan['project_root']))):
            raise ImportTransactionError('target_path_mismatch')
        if _digest_bytes(change['candidate_text'].encode('utf-8')) != change['after_sha256']:
            raise ImportTransactionError('candidate_hash_mismatch')


def _result(journal, *, duplicate=False):
    state = journal['state']
    counts = dict(journal.get('counts') or {})
    counts['committed_rows'] = 0 if duplicate or state != 'COMMITTED' else journal.get('accepted_rows', 0)
    return {'batch_id': journal['batch_id'], 'state': state, 'counts': counts,
            'can_commit': state == 'COMMITTED', 'duplicate': duplicate,
            'exit_code': 0 if state == 'COMMITTED' else 2,
            'error_code': journal.get('error_code'), 'issues': journal.get('issues', [])}


def commit_batch(plan, *, journal_root, lease=None):
    """Commit all validated targets or restore every target from verified preimages."""
    _check_plan(plan)
    if not plan['can_commit']:
        return {'batch_id': plan['batch_id'], 'state': 'REJECTED', 'can_commit': False,
                'counts': dict(plan['validation']['counts']), 'duplicate': False,
                'exit_code': 2, 'error_code': 'batch_validation_failed',
                'issues': plan['validation']['issues']}
    journal_root = _path(journal_root)
    journal_path = journal_root / plan['batch_id'] / 'journal.json'
    with _lease(plan, lease) as acquired_lease:
        if journal_path.exists():
            prior = json.loads(journal_path.read_text(encoding='utf-8'))
            if prior.get('idempotency_key') != plan['idempotency_key']:
                raise ImportTransactionError('batch_id_conflict')
            if prior.get('state') == 'COMMITTED':
                return _result(prior, duplicate=True)
            if prior.get('state') not in ('ROLLED_BACK', 'REJECTED'):
                recovered = recover_batch(journal_path, lease=acquired_lease)
                if recovered['state'] != 'ROLLED_BACK':
                    return recovered
            raise ImportTransactionError('batch_id_already_used')
        if journal_root.exists():
            for old_path in journal_root.glob('*/journal.json'):
                prior = json.loads(old_path.read_text(encoding='utf-8'))
                if prior.get('state') == 'RECOVERY_REQUIRED':
                    raise ImportTransactionError('prior_recovery_required')
                if (prior.get('idempotency_key') == plan['idempotency_key'] and
                        prior.get('state') == 'COMMITTED'):
                    return _result(prior, duplicate=True)
                if prior.get('state') in ('PREPARED', 'COMMITTING', 'ROLLING_BACK'):
                    recovered = recover_batch(old_path, lease=acquired_lease)
                    if recovered['state'] != 'ROLLED_BACK':
                        return recovered
        for item in plan['sources'] + plan['config_files']:
            if _fingerprint(item['path']) != item['sha256']:
                raise ImportTransactionError('input_changed_since_preflight')
        for change in plan['changes']:
            if _fingerprint(change['path']) != change['before_sha256']:
                raise ImportTransactionError('target_changed_since_preflight')
        folder = journal_path.parent
        folder.mkdir(parents=True, exist_ok=False)
        archived_sources = []
        for idx, item in enumerate(plan['sources']):
            archived = folder / 'sources' / ('%04d.source' % idx)
            _write_bytes(archived, Path(item['path']).read_bytes())
            if _fingerprint(archived) != item['sha256']:
                raise ImportTransactionError('source_archive_hash_mismatch')
            archived_sources.append({'path': str(archived), 'sha256': item['sha256'],
                                     'source_name': Path(item['path']).name})
        entries = []
        for idx, change in enumerate(plan['changes']):
            target = Path(change['path'])
            backup = folder / ('%04d.before' % idx)
            candidate = folder / ('%04d.candidate' % idx)
            if change['before_sha256'] is not None:
                _write_bytes(backup, target.read_bytes())
                if _fingerprint(backup) != change['before_sha256']:
                    raise ImportTransactionError('preimage_hash_mismatch')
            _write_bytes(candidate, change['candidate_text'].encode('utf-8'))
            entries.append({k: change[k] for k in ('pid', 'path', 'parent', 'before_sha256', 'after_sha256')}
                           | {'backup': str(backup), 'candidate': str(candidate)})
        journal = {'schema_version': 1, 'batch_id': plan['batch_id'],
                   'project_root': plan['project_root'], 'state': 'PREPARED',
                   'idempotency_key': plan['idempotency_key'], 'plan_sha256': plan['plan_sha256'],
                   'sources': plan['sources'], 'archived_sources': archived_sources,
                   'config_files': plan['config_files'],
                   'targets': entries, 'counts': dict(plan['validation']['counts']),
                   'accepted_rows': len(plan['validation']['accepted_rows']),
                   'issues': plan['validation']['issues']}
        _save_journal(journal_path, journal)
        try:
            journal['state'] = 'COMMITTING'
            _save_journal(journal_path, journal)
            for entry in entries:
                Path(entry['path']).parent.mkdir(parents=True, exist_ok=True)
                _replace_target(entry['candidate'], entry['path'])
                if _fingerprint(entry['path']) != entry['after_sha256']:
                    raise ImportTransactionError('committed_target_hash_mismatch')
            journal['state'] = 'COMMITTED'
            journal['committed_at'] = dt.datetime.now(dt.timezone.utc).isoformat()
            _save_journal(journal_path, journal)
            return _result(journal)
        except BaseException as exc:
            journal['error_code'] = getattr(exc, 'code', 'commit_' + type(exc).__name__)
            # On-disk COMMITTING plus all preimages permits recovery even when this
            # extra diagnostic write fails.  Do not lose the original decision.
            try:
                _save_journal(journal_path, journal | {'state': 'COMMITTING'})
            except OSError:
                pass
            return recover_batch(journal_path, lease=acquired_lease)


def recover_batch(journal_path, *, lease=None):
    """Roll back an unfinished batch; refuse to overwrite out-of-band changes."""
    journal_path = _path(journal_path)
    journal = json.loads(journal_path.read_text(encoding='utf-8'))
    _assert_batch_id(journal.get('batch_id'))
    if journal_path.parent.name != journal['batch_id']:
        raise ImportTransactionError('journal_path_mismatch')
    with _lease(journal, lease):
        if journal['state'] == 'COMMITTED':
            return _result(journal, duplicate=True)
        if journal['state'] == 'ROLLED_BACK':
            return _result(journal)
        failures = []
        journal['state'] = 'ROLLING_BACK'
        try:
            _save_journal(journal_path, journal)
        except OSError:
            failures.append('journal_write_failed')
        for entry in reversed(journal.get('targets', [])):
            try:
                target = _path(entry['path'])
                if (target.parent != _path(entry['parent']) or target.suffix.lower() != '.csv'
                        or not target.is_relative_to(_path(journal['project_root']))):
                    raise ImportTransactionError('target_path_mismatch')
                actual = _fingerprint(target)
                if actual == entry['before_sha256']:
                    continue
                if actual != entry['after_sha256']:
                    raise ImportTransactionError('recovery_target_drift')
                if entry['before_sha256'] is None:
                    target.unlink()  # only our newly created, hash-matched file
                else:
                    backup = _path(entry['backup'])
                    if backup.parent != journal_path.parent or _fingerprint(backup) != entry['before_sha256']:
                        raise ImportTransactionError('preimage_hash_mismatch')
                    _restore_target(backup, target)
                if _fingerprint(target) != entry['before_sha256']:
                    raise ImportTransactionError('restore_hash_mismatch')
            except (OSError, ValueError, ImportTransactionError) as exc:
                failures.append(getattr(exc, 'code', 'restore_' + type(exc).__name__))
        journal['state'] = 'RECOVERY_REQUIRED' if failures else 'ROLLED_BACK'
        if failures:
            journal['recovery_errors'] = failures
            journal['error_code'] = 'recovery_required'
        try:
            _save_journal(journal_path, journal)
        except OSError:
            journal['state'] = 'RECOVERY_REQUIRED'
            journal['error_code'] = 'journal_write_failed'
        return _result(journal)
