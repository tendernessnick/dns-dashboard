"""Offline whole-batch import checks; all writes stay in system temporary roots."""
import copy
import csv
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化' / '采集脚本'
for folder in (ROOT, SCRIPTS):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))

import _import_transaction as txn
import ingest_drops as drops
from _ingest_validation import ANNUAL_COLUMNS


class ImportTransactionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.csv_dir = self.root / '看板数据固化' / 'CSV数据'
        self.csv_dir.mkdir(parents=True)
        self.source = self.root / 'fixture.csv'
        self.source.write_text('synthetic input only', encoding='utf-8')
        self.config = self.root / 'schema.json'
        self.config.write_text('{}', encoding='utf-8')
        self.columns = ['数据日期', '数值', '数据来源', '备注']
        self.schema = {'columns': self.columns, 'required': ['数据日期', '数值', '数据来源'],
                       'numeric': ['数值'], 'nonnegative': ['数值'], 'key_columns': ['数据日期']}
        self.registry = [{'P号': pid, '单位': '', '合理区间': '', 'ingest_schema': self.schema}
                         for pid in ('P900', 'P901')]
        self.targets = {pid: self.csv_dir / ('fixture-%s-value.csv' % pid) for pid in ('P900', 'P901')}
        self.journals = self.root / '._pipeline' / 'imports'

    def record(self, pid='P900', value=10, row=1):
        return {'pid': pid, 'values': {'数据日期': '2026-12-01', '数值': value,
                                      '数据来源': 'synthetic', '备注': ''},
                'columns': list(self.columns), 'source': {'file': str(self.source), 'row': row}}

    def plan(self, records=None, **kwargs):
        tables = {}
        for pid, path in self.targets.items():
            if path.exists():
                with path.open(encoding='utf-8-sig', newline='') as stream:
                    reader = csv.DictReader(stream)
                    rows = list(reader)
                    tables[pid] = {'columns': reader.fieldnames, 'rows': rows,
                                   'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
        return txn.prepare_batch(records=[self.record()] if records is None else records,
                                 kind='synthetic', registry=self.registry, existing_tables=tables,
                                 targets=self.targets, sources=[self.source],
                                 config_paths=[self.config], as_of='2026-12-05',
                                 project_root=self.root, **kwargs)

    def tree(self):
        return {str(path.relative_to(self.root)): path.read_bytes()
                for path in self.root.rglob('*') if path.is_file()}

    def test_prepare_is_zero_write_and_accounts_rows(self):
        before = self.tree()
        plan = self.plan()
        self.assertEqual(self.tree(), before)
        self.assertTrue(plan['can_commit'])
        self.assertEqual(plan['validation']['counts']['accepted_rows'], 1)
        self.assertEqual(plan['validation']['counts']['committed_rows'], 0)

    def test_commit_records_journal_and_preserves_original_source(self):
        plan = self.plan()
        result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual((result['state'], result['exit_code']), ('COMMITTED', 0))
        self.assertEqual(result['counts']['committed_rows'], 1)
        self.assertTrue(self.source.is_file())
        journal = json.loads((self.journals / plan['batch_id'] / 'journal.json').read_text(encoding='utf-8'))
        self.assertEqual(journal['state'], 'COMMITTED')
        archived = journal['archived_sources'][0]
        self.assertEqual(Path(archived['path']).read_bytes(), self.source.read_bytes())
        self.assertEqual(hashlib.sha256(self.targets['P900'].read_bytes()).hexdigest(),
                         plan['changes'][0]['after_sha256'])

    def test_same_plan_replay_is_idempotent(self):
        plan = self.plan()
        txn.commit_batch(plan, journal_root=self.journals)
        before = self.targets['P900'].read_bytes()
        result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertTrue(result['duplicate'])
        self.assertEqual(result['counts']['committed_rows'], 0)
        self.assertEqual(self.targets['P900'].read_bytes(), before)

    def test_content_replay_with_new_batch_id_is_idempotent(self):
        first = self.plan()
        txn.commit_batch(first, journal_root=self.journals)
        second = self.plan()
        result = txn.commit_batch(second, journal_root=self.journals)
        self.assertTrue(result['duplicate'])
        self.assertEqual(len(list(self.journals.glob('*/journal.json'))), 1)

    def test_any_rejected_row_means_no_target_commit(self):
        plan = self.plan([self.record(), self.record('P901', value=float('nan'), row=2)])
        self.assertFalse(plan['can_commit'])
        result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual((result['state'], result['counts']['committed_rows']), ('REJECTED', 0))
        self.assertFalse(self.targets['P900'].exists())
        self.assertFalse(self.targets['P901'].exists())
        self.assertFalse(self.journals.exists())

    def test_target_drift_is_rejected_before_commit(self):
        plan = self.plan()
        self.targets['P900'].write_text('changed externally', encoding='utf-8')
        with self.assertRaisesRegex(txn.ImportTransactionError, 'target_changed_since_preflight'):
            txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual(self.targets['P900'].read_text(encoding='utf-8'), 'changed externally')

    def test_source_and_configuration_drift_reject(self):
        for path in (self.source, self.config):
            with self.subTest(path=path.name):
                plan = self.plan()
                path.write_text(path.read_text(encoding='utf-8') + 'x', encoding='utf-8')
                with self.assertRaisesRegex(txn.ImportTransactionError, 'input_changed_since_preflight'):
                    txn.commit_batch(plan, journal_root=self.journals)
                self.assertFalse(self.targets['P900'].exists())

    def test_partial_replace_restores_all_existing_and_new_targets(self):
        original = ('\ufeff数据日期,数值,数据来源,备注\r\n2025-12-01,9,synthetic,old\r\n').encode('utf-8')
        self.targets['P900'].write_bytes(original)
        plan = self.plan([self.record(), self.record('P901', row=2)])
        real = txn._replace_target
        count = 0
        def fail_second(candidate, target):
            nonlocal count
            count += 1
            if count == 2:
                raise OSError('simulated target failure')
            real(candidate, target)
        with mock.patch.object(txn, '_replace_target', side_effect=fail_second):
            result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual((result['state'], result['exit_code']), ('ROLLED_BACK', 2))
        self.assertEqual(self.targets['P900'].read_bytes(), original)
        self.assertFalse(self.targets['P901'].exists())
        self.assertEqual(result['counts']['committed_rows'], 0)

    def test_restore_failure_is_recovery_required_and_blocks_next_batch(self):
        self.targets['P900'].write_text('数据日期,数值,数据来源,备注\n2025-12-01,9,synthetic,old\n', encoding='utf-8-sig')
        plan = self.plan([self.record(), self.record('P901', row=2)])
        real = txn._replace_target
        def fail_second(candidate, target):
            if Path(target) == self.targets['P901']:
                raise OSError('simulated target failure')
            real(candidate, target)
        with mock.patch.object(txn, '_replace_target', side_effect=fail_second), \
             mock.patch.object(txn, '_restore_target', side_effect=OSError('restore denied')):
            result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual(result['state'], 'RECOVERY_REQUIRED')
        with self.assertRaisesRegex(txn.ImportTransactionError, 'prior_recovery_required'):
            txn.commit_batch(self.plan(), journal_root=self.journals)

    def test_startup_recovers_committing_journal_without_applied_flag(self):
        plan = self.plan()
        txn.commit_batch(plan, journal_root=self.journals)
        path = self.journals / plan['batch_id'] / 'journal.json'
        journal = json.loads(path.read_text(encoding='utf-8'))
        journal['state'] = 'COMMITTING'
        txn._save_journal(path, journal)
        result = txn.recover_batch(path)
        self.assertEqual(result['state'], 'ROLLED_BACK')
        self.assertFalse(self.targets['P900'].exists())
        self.assertEqual(txn.recover_batch(path)['state'], 'ROLLED_BACK')

    def test_recovery_does_not_overwrite_out_of_band_changes(self):
        plan = self.plan()
        txn.commit_batch(plan, journal_root=self.journals)
        path = self.journals / plan['batch_id'] / 'journal.json'
        journal = json.loads(path.read_text(encoding='utf-8'))
        journal['state'] = 'COMMITTING'
        txn._save_journal(path, journal)
        self.targets['P900'].write_text('outside write', encoding='utf-8')
        result = txn.recover_batch(path)
        self.assertEqual(result['state'], 'RECOVERY_REQUIRED')
        self.assertEqual(self.targets['P900'].read_text(encoding='utf-8'), 'outside write')

    def test_plan_tampering_and_fake_lease_rejected(self):
        plan = self.plan()
        bad = copy.deepcopy(plan)
        bad['changes'][0]['path'] = str(self.root / 'different.csv')
        with self.assertRaisesRegex(txn.ImportTransactionError, 'plan_hash_mismatch'):
            txn.commit_batch(bad, journal_root=self.journals)
        with self.assertRaisesRegex(txn.ImportTransactionError, 'valid_lease_required'):
            txn.commit_batch(plan, journal_root=self.journals, lease=True)

    def test_missing_existing_snapshot_cannot_overwrite_an_existing_file(self):
        self.targets['P900'].write_text('数据日期,数值,数据来源,备注\n2025-12-01,9,synthetic,old\n', encoding='utf-8-sig')
        before = self.targets['P900'].read_bytes()
        with self.assertRaisesRegex(txn.ImportTransactionError, 'existing_table_snapshot_mismatch'):
            txn.prepare_batch(records=[self.record()], kind='synthetic', registry=self.registry,
                              existing_tables={}, targets=self.targets,
                              as_of='2026-12-05', project_root=self.root)
        self.assertEqual(self.targets['P900'].read_bytes(), before)

    def test_frozen_pid_is_rejected_even_for_generic_kind(self):
        record = self.record('P275')
        registry = self.registry + [{'P号': 'P275', 'ingest_schema': self.schema}]
        plan = txn.prepare_batch(records=[record], kind='synthetic', registry=registry,
                                 existing_tables={}, targets={'P275': self.csv_dir / 'frozen.csv'},
                                 as_of='2026-12-05', project_root=self.root)
        self.assertFalse(plan['can_commit'])
        self.assertIn('onboarding_not_approved', [x['code'] for x in plan['validation']['issues']])
        result = txn.commit_batch(plan, journal_root=self.journals)
        self.assertEqual(result['counts']['committed_rows'], 0)


class DropImportPolicyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def tree(self):
        return {str(path.relative_to(self.root)): path.read_bytes()
                for path in self.root.rglob('*') if path.is_file()}

    def test_force_cannot_bypass_frozen_kind_and_dryrun_has_zero_writes(self):
        path = self.root / 'synthetic.csv'
        path.write_text('fake only', encoding='utf-8')
        before = self.tree()
        for kind in ('sorftime', 'Sorftime电商大盘'):
            for dry in (True, False):
                result = drops.import_files([path], kind, dry_run=dry, force=True,
                                            project_root=self.root, as_of='2026-12-05')
                self.assertEqual(result['exit_code'], 2)
                self.assertEqual(result['error_code'], 'onboarding_not_approved')
        self.assertEqual(self.tree(), before)
        self.assertFalse((self.root / '._pipeline').exists())

    def test_frozen_scan_aborts_allowed_files_before_parsing(self):
        for folder in ('Sorftime电商大盘', '年报PDF'):
            (self.root / folder).mkdir()
        (self.root / 'Sorftime电商大盘' / 'fake.csv').write_text('synthetic', encoding='utf-8')
        (self.root / '年报PDF' / 'fake.pdf').write_bytes(b'fake')
        before = self.tree()
        with mock.patch.object(drops, '_parse_annual') as parse:
            result = drops.scan_and_ingest(self.root, project_root=self.root, dry_run=False, force=True)
        parse.assert_not_called()
        self.assertEqual((result['processed'], result['failed']), (2, 2))
        self.assertEqual(self.tree(), before)

    def test_real_preview_runs_same_preflight_without_ledger_or_lock(self):
        file = self.root / 'fixture.pdf'
        file.write_bytes(b'fictional PDF fixture')
        data = self.root / '看板数据固化'
        data.mkdir()
        (data / '词条注册表.csv').write_text('P号,单位,合理区间\nP80,%,\n', encoding='utf-8-sig')
        record = {'pid': 'P80', 'columns': list(ANNUAL_COLUMNS),
                  'values': {'数据日期': '2025-12-31', '前五大客户占比%': 10,
                             '金额(亿元)': 1, '单位': '%', '数据来源': 'synthetic', '备注': ''},
                  'source': {'file': str(file), 'row': 1}}
        import common
        before = self.tree()
        with mock.patch.object(drops, '_parse_annual', return_value=[record]), \
             mock.patch.object(common, 'range_validator', return_value=[]):
            result = drops.import_files([file], 'pdf', dry_run=True, project_root=self.root,
                                        as_of='2026-12-05')
        self.assertEqual(result['state'], 'PREVIEW')
        self.assertEqual(result['counts']['accepted_rows'], 1)
        self.assertEqual(result['counts']['committed_rows'], 0)
        self.assertEqual(self.tree(), before)
        self.assertFalse((self.root / '._pipeline').exists())

    def test_empty_scan_is_zero_write(self):
        result = drops.scan_and_ingest(self.root, project_root=self.root)
        self.assertEqual((result['state'], result['exit_code']), ('EMPTY', 0))
        self.assertEqual(list(self.root.iterdir()), [])

    def test_cli_force_has_no_frozen_bypass(self):
        path = self.root / 'synthetic.csv'
        path.write_text('fictional', encoding='utf-8')
        before = self.tree()
        with mock.patch('sys.stdout', new_callable=io.StringIO) as output:
            code = drops.main(['--import-file', str(path), '--kind', 'sorftime',
                               '--force', '--project-root', str(self.root)])
        result = json.loads(output.getvalue())
        self.assertEqual(code, 2)
        self.assertEqual(result['error_code'], 'onboarding_not_approved')
        self.assertEqual(self.tree(), before)

    def test_preview_checks_existing_target_header_without_writing(self):
        file = self.root / 'fixture.pdf'
        file.write_bytes(b'fictional')
        data = self.root / '看板数据固化'
        (data / 'CSV数据').mkdir(parents=True)
        (data / '词条注册表.csv').write_text('P号,单位,合理区间\nP80,%,\n', encoding='utf-8-sig')
        (data / 'CSV数据' / 'fake-P80-value.csv').write_text('错误表头\n1\n', encoding='utf-8-sig')
        record = {'pid': 'P80', 'columns': list(ANNUAL_COLUMNS),
                  'values': {'数据日期': '2025-12-31', '前五大客户占比%': 10,
                             '金额(亿元)': 1, '单位': '%', '数据来源': 'synthetic', '备注': ''},
                  'source': {'file': str(file), 'row': 1}}
        import common
        before = self.tree()
        with mock.patch.object(drops, '_parse_annual', return_value=[record]), \
             mock.patch.object(common, 'range_validator', return_value=[]):
            result = drops.import_files([file], 'pdf', dry_run=True, project_root=self.root,
                                        as_of='2026-12-05')
        self.assertEqual(result['exit_code'], 2)
        self.assertFalse(result['can_commit'])
        self.assertEqual(self.tree(), before)


if __name__ == '__main__':
    unittest.main()
