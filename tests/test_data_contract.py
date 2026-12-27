"""P0 self-tests: fake records and isolated directories, no production build/network."""
import csv
import datetime as dt
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化' / '采集脚本'
sys.path.insert(0, str(SCRIPTS))
import _data_contract as dc


def registry_row(pid='P1', **overrides):
    row = {'P号': pid, '状态': '在板', '单位': '元', '小数位': '2', '显示窗口': '60',
           '更新频率': '每日', '可靠度': 'B', '口径说明': 'fixture', '主数值列': '',
           '资讯key': '', '资讯文件': '', '榜单标签': '', '图文目录': '', '图文占位': '',
           '日历键': '', '新鲜度依据': 'period_date', '新鲜度SLA天': '7', '采集SLA天': '', '日期语义': '期末'}
    row.update(overrides)
    return row


class DataContractTests(unittest.TestCase):
    def test_daily_close_cannot_turn_fresh_just_because_build_date_changed(self):
        row=registry_row('P30',主键类型='时序',日期语义='数据所属期期末')
        ev={'period_date':'2026-12-28','collected_at':'2026-12-26T16:01:00+08:00',
            'collect_status':'success','has_payload':True}
        prior=dc.evaluate_freshness(row,ev,'2026-12-27')
        self.assertIn('future_period_date',prior['degraded_reasons'])
        for date in ('2026-12-28','2026-12-29','2027-01-21'):
            state=dc.evaluate_freshness(row,ev,date)
            self.assertIn('period_after_collection',state['degraded_reasons'])
            self.assertNotEqual(state['freshness_status'],'fresh')
            self.assertIsNone(state['age_days'])
        # 以东八区而非 UTC 判定采集日，保留以发布日期计时的预测期及月度口径。
        confirmed=dc.evaluate_freshness(row,dict(ev,collected_at='2026-12-27T16:04:00Z'),'2026-12-28')
        self.assertEqual(confirmed['freshness_status'],'fresh')
        forecast=dc.evaluate_freshness(dict(row,新鲜度依据='published_at'),dict(ev,published_at='2026-12-25'),'2026-12-28')
        self.assertEqual(forecast['freshness_status'],'fresh')
        self.assertNotIn('period_after_collection',forecast['degraded_reasons'])
        monthly=dc.evaluate_freshness(dict(row,更新频率='每月'),ev,'2026-12-28')
        self.assertNotIn('period_after_collection',monthly['degraded_reasons'])

    def test_normalize_pid_still_rejects_suffixed_collector_ids(self):
        self.assertEqual(dc.normalize_pid('P090'), 'P90')
        with self.assertRaisesRegex(ValueError, r'^invalid_pid: P90b$'):
            dc.normalize_pid('P90b')

    def test_partition_collection_evidence_separates_dataset_and_collector(self):
        import copy
        raw = {'P090': {'collect_status': 'success', 'collected_at': '2026-12-04T08:00:00+08:00'},
               'P90b': {'collect_status': 'failed', 'collected_at': '2026-12-05T08:00:00+08:00',
                        'execution_evidence': {'script': 'collector-fixture'}}}
        before = copy.deepcopy(raw)
        result = dc.partition_collection_evidence(raw, registered_pids={'P90'})
        self.assertEqual(result['dataset_evidence'], {'P90': before['P090']})
        self.assertEqual(result['collector_evidence'], {'P90b': before['P90b']})
        self.assertEqual(raw, before)
        result['collector_evidence']['P90b']['execution_evidence']['script'] = 'changed result'
        self.assertEqual(raw, before, 'Returned audit payload must not alias the input')

    def test_partition_preserves_suffix_spelling_without_requiring_parent_registration(self):
        keys = ['P90b', 'P090b', 'P90B2_test-1']
        result = dc.partition_collection_evidence({key: {} for key in keys}, registered_pids=[])
        self.assertEqual(result['dataset_evidence'], {})
        self.assertEqual(set(result['collector_evidence']), set(keys))

    def test_partition_malformed_ids_fail_closed(self):
        for key in ['bad', 'P0', '', 'P90_', 'P90-b', 'P90b!', 'P0b', None, 90]:
            with self.subTest(key=key):
                with self.assertRaisesRegex(ValueError, r'^invalid_pid: '):
                    dc.partition_collection_evidence({key: {}})

    def test_partition_registration_check_and_numeric_alias_conflicts(self):
        with self.assertRaisesRegex(ValueError, r'^unregistered_pid: P91$'):
            dc.partition_collection_evidence({'P091': {}}, registered_pids={'P90'})
        self.assertEqual(dc.partition_collection_evidence({'P091': {}})['dataset_evidence'], {'P91': {}})
        with self.assertRaisesRegex(ValueError, r'^conflicting_collection_evidence: P90$'):
            dc.partition_collection_evidence({'P090': {'state': 'one'}, 'P90': {'state': 'two'}})

    def test_partition_missing_and_invalid_mapping_payloads(self):
        self.assertEqual(dc.partition_collection_evidence(None), {'dataset_evidence': {}, 'collector_evidence': {}})
        for value in [[], 'P90b']:
            with self.assertRaisesRegex(ValueError, r'^invalid_collection_evidence: '):
                dc.partition_collection_evidence(value)
        with self.assertRaisesRegex(ValueError, r'^invalid_collection_evidence: P90b$'):
            dc.partition_collection_evidence({'P90b': None})

    def test_four_counts_are_distinct_and_dynamic(self):
        counts = dc.compute_counts([registry_row(), registry_row('P2', 状态='入口/受限')],
                                   ['X-P01-a.csv'], ['P1'])
        self.assertEqual(counts, {'registered_item_count': 2, 'onboard_item_count': 1,
                                 'csv_dataset_count': 1, 'loaded_csv_series_count': 1})

    def test_duplicate_normalized_ids_and_active_csv_rejected(self):
        with self.assertRaisesRegex(ValueError, 'duplicate_registry_pid'):
            dc.registry_index([registry_row('P01'), registry_row('P1')])
        with self.assertRaisesRegex(ValueError, 'duplicate_active_csv'):
            dc.index_csv_datasets(['x-P01-a.csv', 'y-P1-b.csv'])
        self.assertEqual(dc.index_csv_datasets(['_归档/x-P1-a.csv']), {})

    def test_context_timezone_and_asof(self):
        c = dc.normalize_build_context({'build_id': 'fixture', 'generated_at': '2026-12-04T17:00:00+00:00'})
        self.assertEqual(c['as_of'], '2026-12-05')
        for ctx in [{'generated_at': '2026-12-05T01:00:00'},
                    {'generated_at': '2026-12-04T17:00:00Z', 'as_of': '2026-12-04'}]:
            with self.assertRaises(ValueError): dc.normalize_build_context(ctx)

    def test_seven_freshness_states(self):
        cases = [({}, {'has_payload': True, 'period_date': '2026-12-05'}, 'fresh'),
                 ({}, {'has_payload': True, 'period_date': '2026-11-01'}, 'stale'),
                 ({'状态': '静态维护'}, {}, 'static'),
                 ({}, {}, 'pending'),
                 ({}, {'has_payload': True, 'period_date': '2026-12-05', 'collect_status': '静默'}, 'source_silent'),
                 ({'状态': '入口/受限'}, {}, 'exempt'),
                 ({'新鲜度依据': 'published_at'}, {'has_payload': True, 'period_date': '2029-12-31'}, 'unknown')]
        for overrides, ev, expected in cases:
            with self.subTest(expected=expected):
                self.assertEqual(dc.evaluate_freshness(registry_row(**overrides), ev, '2026-12-05')['freshness_status'], expected)

    def test_failure_and_verification_not_hidden_by_fresh_period(self):
        row = dc.evaluate_freshness(registry_row(), {'has_payload': True, 'period_date': '2026-12-05', 'collect_status': '失败'},
                                    '2026-12-05', verification={'结果': '偏差>1.5%', '时间': '2026-11-11'})
        self.assertEqual(row['collect_status'], 'failed')
        self.assertEqual(row['verification_status'], 'deviation')
        snapshot = dc.build_snapshot({'generated_at': '2026-12-05T10:00:00+08:00', 'gate_level': 'pass'}, {}, {'P1': row}, [registry_row()])
        self.assertEqual(snapshot['gate_level'], 'degraded')
        self.assertEqual(snapshot['degraded_summary']['total_degraded_items'], 1)

    def test_verification_expiry_boundary_and_contradiction(self):
        pair = {'结果': '通过', 'checked_at': '2026-11-28T10:00:00+08:00'}
        self.assertEqual(dc.verification_status(pair, '2026-12-05'), 'pass')
        self.assertEqual(dc.verification_status(pair, '2026-12-06'), 'expired')
        self.assertEqual(dc.verification_result({'结果': '偏差>1.5%', 'status': 'pass'}), 'deviation')
        self.assertEqual(dc.summarize_verification({'a': pair, 'b': {'结果': '偏差>1.5%'}}),
                         {'通过': 1, '偏差': 1, '取数失败': 0, '待对齐': 0})

    def test_collected_clock_not_inferred_or_future(self):
        r = registry_row(采集SLA天='7')
        item = dc.evaluate_freshness(r, {'has_payload': True, 'period_date': '2026-12-05'}, '2026-12-05')
        self.assertEqual(item['freshness_status'], 'unknown')
        self.assertIsNone(item['collected_at'])
        item = dc.evaluate_freshness(r, {'has_payload': True, 'period_date': '2026-12-05', 'collected_at': '2027-01-01T00:00:00+08:00'}, '2026-12-05')
        self.assertIsNone(item['collected_at'])

    def test_retention_requires_verifiable_reference(self):
        with self.assertRaisesRegex(ValueError, 'retained_previous_requires'):
            dc.evaluate_freshness(registry_row(), {}, '2026-12-05', retained={'retained_previous': True})
        item = dc.evaluate_freshness(registry_row(), {}, '2026-12-05', retained={
            'retained_previous': True, 'retained_from_build_id': 'old', 'evidence_ref': 'sha256:fixture'})
        self.assertTrue(item['retained_previous'])

    def test_toplist_uses_all_rows_and_even_median_rounding(self):
        rows = [{'排名': str(i), '价格USD': str(i), '标题': 'Anker' if i in (7, 30) else 'other'} for i in range(1, 31)]
        stats = dc.toplist_sample_stats(rows)
        self.assertEqual((stats['total'], stats['anker_count'], stats['median_price']), (30, 2, 15.5))
        self.assertEqual(dc.toplist_sample_stats([{'排名': '1', '价格USD': '15.13'}, {'排名': '2', '价格USD': '15.14'}])['median_price'], 15.14)

    def test_toplist_missing_prices_and_rank_collision(self):
        stats = dc.toplist_sample_stats([{'排名': str(i), '价格USD': v} for i, v in enumerate(['nan', 'inf', '0', '-1', ''], 1)])
        self.assertEqual(stats['priced_count'], 0)
        self.assertIsNone(stats['avg_price'])
        with self.assertRaisesRegex(ValueError, 'duplicate_toplist_rank'):
            dc.toplist_sample_stats([{'排名': '1'}, {'排名': '1.0'}])

    def test_summary_counts_union_not_sum(self):
        x = {'freshness_status': 'stale', 'collect_status': 'failed', 'verification_status': 'deviation'}
        ss = dc.build_snapshot({'generated_at': '2026-12-05T10:00:00+08:00'}, {}, {'P1': x}, [registry_row()])['degraded_summary']
        self.assertEqual((ss['stale'], ss['failed'], ss['deviation'], ss['total_degraded_items']), (1, 1, 1, 1))


class BuilderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.fix = self.base / 'inputs'
        (self.fix / 'CSV数据').mkdir(parents=True)
        (self.fix / '资讯数据').mkdir()
        self.board = self.base / 'board'; self.board.mkdir()
        self.reg = [registry_row()]
        self.write_csv(self.fix / '词条注册表.csv', self.reg)
        self.write_csv(self.fix / '溯源表.csv', [{'P号': 'P1'}])
        self.write_csv(self.fix / 'CSV数据/x-P01-test.csv', [{'数据日期': '2026-12-04', '数值': '1000.25', '单位': '元', '数据来源': 'fixture', '备注': ''}])
        spec = importlib.util.spec_from_file_location('p0_builder_fixture', ROOT / '看板/生成数据.py')
        self.builder = importlib.util.module_from_spec(spec); spec.loader.exec_module(self.builder)
        self.ctx = {'build_id': 'test', 'generated_at': '2026-12-05T10:00:00+08:00'}
        self.block = mock.patch('socket.socket.connect', side_effect=AssertionError('network forbidden'))
        self.block.start(); self.addCleanup(self.block.stop)

    def write_csv(self, path, rows):
        with path.open('w', encoding='utf-8-sig', newline='') as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)

    def build(self, **kw):
        return self.builder.build_data(base_dir=self.board, data_dir=self.fix, build_context=self.ctx, **kw)

    def prepare_p90_fixture(self):
        self.reg.append(registry_row('P90'))
        self.write_csv(self.fix / '词条注册表.csv', self.reg)
        self.write_csv(self.fix / '溯源表.csv', [{'P号': row['P号']} for row in self.reg])
        self.write_csv(self.fix / 'CSV数据/x-P90-fixture.csv', [
            {'数据日期': '2026-12-04', '数值': '12.5', '单位': '元', '数据来源': 'fixture', '备注': ''}])

    def test_builder_mixed_context_keeps_p90b_out_of_dataset_freshness(self):
        self.prepare_p90_fixture()
        self.ctx['collection_evidence'] = {
            'P90': {'collect_status': 'success', 'collected_at': '2026-12-04T08:00:00+08:00'}}
        baseline = self.build(write=False)
        self.ctx['collection_evidence']['P90b'] = {
            'collect_status': 'failed', 'collected_at': '2026-12-05T09:00:00+08:00',
            'degraded_reasons': ['collector_only_failure']}
        before = {str(p): p.read_bytes() for p in self.base.rglob('*') if p.is_file()}
        payload = self.build(write=False)
        self.assertEqual(payload['DDATA']['_freshness'], baseline['DDATA']['_freshness'])
        self.assertEqual(payload['DDATA']['_snapshot'], baseline['DDATA']['_snapshot'])
        self.assertNotIn('P90b', payload['DDATA']['_freshness'])
        self.assertEqual(payload['DDATA']['_freshness']['P90']['collect_status'], 'success')
        self.assertEqual(payload['DDATA']['_freshness']['P90']['collected_at'], '2026-12-04T08:00:00+08:00')
        self.assertEqual(before, {str(p): p.read_bytes() for p in self.base.rglob('*') if p.is_file()})

    def test_builder_accepts_split_collector_context_without_numeric_parent(self):
        self.prepare_p90_fixture()
        baseline = self.build(write=False)
        self.ctx['collector_evidence'] = {'P90b': {
            'collect_status': 'failed', 'collected_at': '2026-12-05T09:00:00+08:00'}}
        payload = self.build(write=False)
        self.assertEqual(payload['DDATA']['_freshness'], baseline['DDATA']['_freshness'])
        self.assertIsNone(payload['DDATA']['_freshness']['P90']['collected_at'])

    def test_builder_preserves_both_audit_inputs_on_collection_instance(self):
        self.prepare_p90_fixture()
        entry = {'execution_evidence': {'script': 'fixture'}, 'collect_status': 'silent'}
        self.ctx['collection_evidence'] = {'P90b': entry}
        self.ctx['collector_evidence'] = {'P90b': entry, 'P90c': {'collect_status': 'failed'}}
        image, contract, translation = self.builder._load_helpers()
        instance = self.builder._Builder(self.board, self.fix, self.ctx, False, image, contract, translation)
        self.assertEqual(instance.collection_evidence(), {})
        self.assertEqual(instance.collector_evidence, {'P90b': entry, 'P90c': {'collect_status': 'failed'}})
        self.assertEqual(self.ctx['collector_evidence']['P90b'], entry)

    def test_builder_bad_ids_in_either_context_remain_blocking(self):
        for namespace in ['collection_evidence', 'collector_evidence']:
            for key in ['bad', 'P0', '']:
                self.ctx.pop('collection_evidence', None)
                self.ctx.pop('collector_evidence', None)
                self.ctx[namespace] = {key: {'collect_status': 'success'}}
                with self.subTest(namespace=namespace, key=key):
                    with self.assertRaisesRegex(ValueError, r'^invalid_pid: '):
                        self.build(write=False)

    def test_builder_rejects_wrong_namespace_and_conflicting_audit(self):
        self.ctx['collector_evidence'] = {'P1': {'collect_status': 'failed'}}
        with self.assertRaisesRegex(ValueError, r'^dataset_evidence_in_collector_namespace$'):
            self.build(write=False)
        self.ctx['collection_evidence'] = {'P90b': {'collect_status': 'silent'}}
        self.ctx['collector_evidence'] = {'P90b': {'collect_status': 'failed'}}
        with self.assertRaisesRegex(ValueError, r'^conflicting_collection_evidence: P90b$'):
            self.build(write=False)

    def test_cli_accepts_p90b_without_publishing_it_as_a_dataset(self):
        import subprocess
        self.ctx['collection_evidence'] = {'P90b': {'collect_status': 'silent'}}
        target = self.base / 'p90b-cli-data.js'
        done = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / '看板/生成数据.py'),
                               '--base-dir', str(self.board), '--data-dir', str(self.fix),
                               '--output', str(target), '--build-context', json.dumps(self.ctx)],
                              capture_output=True, text=True, encoding='utf-8', timeout=15)
        self.assertEqual(done.returncode, 0, done.stderr)
        text = target.read_text(encoding='utf-8')
        self.assertIn('"_freshness"', text)
        self.assertNotIn('P90b', text)
        self.assertFalse((self.board / 'data.js').exists())

    def test_import_has_no_filesystem_side_effect_or_pillow_import(self):
        spec = importlib.util.spec_from_file_location('builder_import_pure', ROOT / '看板/生成数据.py')
        mod = importlib.util.module_from_spec(spec)
        with mock.patch('builtins.open', side_effect=AssertionError('import must not read inputs')), \
             mock.patch('tempfile.mkdtemp', side_effect=AssertionError('import must not stage output')):
            spec.loader.exec_module(mod)
        self.assertTrue(callable(mod.build_data))

    def test_memory_build_and_context_preserve_legacy_fields(self):
        before = {str(p): p.read_bytes() for p in self.base.rglob('*') if p.is_file()}
        value = self.build(write=False)
        self.assertEqual(value['DDATA']['P1']['rows'], [['2026-12-04', 1000.25]])
        for key in ('_bind', '_win', '_meta', '_pending', '_asof', '_verify', '_feedfresh', '_snapshot', '_freshness'):
            self.assertIn(key, value['DDATA'])
        self.assertEqual(value['DDATA']['_snapshot']['as_of'], '2026-12-05')
        after = {str(p): p.read_bytes() for p in self.base.rglob('*') if p.is_file()}
        self.assertEqual(before, after)

    def test_isolated_write_and_javascript_format(self):
        value = self.build(write=True)
        text = (self.board / 'data.js').read_text(encoding='utf-8')
        self.assertIn('const DDATA=', text)
        self.assertIn(';\nDDATA._news=', text)
        self.assertEqual(value['DDATA']['_asof'], '2026-12-04')

    def test_duplicate_csv_does_not_touch_previous_output(self):
        target = self.board / 'data.js';target.write_text('old', encoding='utf-8')
        self.write_csv(self.fix / 'CSV数据/y-P1-other.csv', [{'数据日期': '2026-12-04', '数值': '2'}])
        with self.assertRaisesRegex(ValueError, 'duplicate_active_csv'):
            self.build(write=True)
        self.assertEqual(target.read_text(encoding='utf-8'), 'old')
        self.assertFalse(list(self.board.glob('.媒体_stage_*')))

    def test_primary_last_valid_row_not_file_latest_date(self):
        self.reg[0]['主数值列'] = '同比%'
        self.write_csv(self.fix / '词条注册表.csv', self.reg)
        self.write_csv(self.fix / 'CSV数据/x-P01-test.csv', [
            {'数据日期': '2026-10-31', '同比%': '3.7', '指数': '100'},
            {'数据日期': '2026-11-30', '同比%': '', '指数': '101'}])
        value = self.build(write=False)
        self.assertEqual(value['DDATA']['_freshness']['P1']['period_date'], '2026-10-31')

    def test_frozen_csv_rejected_and_context_not_permitted_to_override(self):
        self.write_csv(self.fix / 'CSV数据/x-P275-frozen.csv', [{'数据日期': '2026-11-30', '数值': '1'}])
        with self.assertRaisesRegex(ValueError, 'onboarding_not_approved'):
            self.build(write=False)

    def test_forged_retention_is_rejected(self):
        self.ctx.update(previous_build_id='old', retained_plan={'P1': {
            'retained_previous': True, 'retained_from_build_id': 'old', 'evidence_ref': 'fixture'}})
        with self.assertRaisesRegex(ValueError, 'retained_input_not_materialized'):
            self.build(write=False)

    def test_toplist_full_sample_in_builder(self):
        self.reg[0]['榜单标签'] = 'test'
        self.write_csv(self.fix / '词条注册表.csv', self.reg)
        self.write_csv(self.fix / 'CSV数据/x-P01-test.csv', [
            {'数据日期': '2026-12-04', '排名': str(i), '价格USD': str(i), '标题': 'Anker' if i == 30 else 'other'} for i in range(1, 31)])
        top = self.build(write=False)['TOPS']['P1']
        self.assertEqual(len(top['items']), 5)
        self.assertEqual(top['sample_stats']['anker_count'], 1)
        self.assertEqual(top['avg'], top['sample_stats']['avg_price'])

    def test_media_install_failure_restores_prior_directory(self):
        media = self.board / '媒体';media.mkdir()
        (media / 'old.txt').write_text('old', encoding='utf-8')
        target = self.board / 'data.js';target.write_text('old data', encoding='utf-8')
        original = self.builder.os.replace
        def failure(src, dst):
            if Path(src).name.startswith('.媒体_stage_'):
                raise OSError('fixture failure')
            return original(src, dst)
        with mock.patch.object(self.builder.os, 'replace', side_effect=failure):
            with self.assertRaises(OSError): self.build(write=True)
        self.assertEqual((media / 'old.txt').read_text(encoding='utf-8'), 'old')
        self.assertEqual(target.read_text(encoding='utf-8'), 'old data')
        self.assertFalse(list(self.board.glob('.媒体_stage_*')))

    def test_full_context_retention_and_collection_evidence(self):
        self.ctx.update(previous_build_id='old', retained_plan={'P1': {
            'retained_previous': True, 'retained_from_build_id': 'old',
            'evidence_ref': 'private/baselines/old/input.sha256', 'input_materialized': True,
            'degraded_reasons': ['collection_failed']}},
            collection_evidence={'P1': {'collect_status': 'failed', 'collected_at': '2026-12-04T08:00:00+08:00'}})
        status = self.build(write=False)['DDATA']['_freshness']['P1']
        self.assertTrue(status['retained_previous'])
        self.assertEqual(status['retained_from_build_id'], 'old')
        self.assertEqual(status['collected_at'], '2026-12-04T08:00:00+08:00')

    def test_cross_check_nonfinite_pair_returns_degraded(self):
        spec = importlib.util.spec_from_file_location('cross_check_nonfinite_fixture', SCRIPTS / 'cross_check.py')
        cc = importlib.util.module_from_spec(spec);spec.loader.exec_module(cc)
        with mock.patch.object(cc, 'CHECKS', [('P1', 'P1 fake', 1.0, lambda: (float('inf'), 'A'), lambda: (1.0, 'B'))]), \
             mock.patch.object(cc, 'SPECIAL_CHECKS', []), mock.patch.object(cc.time, 'sleep'), \
             mock.patch.object(cc, 'CSV', str(self.base / 'check.csv')), \
             mock.patch.object(cc, 'STATE', str(self.base / 'check.json')), \
             mock.patch('builtins.print'):
            result = cc.run_checks()
        self.assertEqual(result[0], 'degraded')
        self.assertEqual(result[2]['取数失败'], 1)
        self.assertEqual(result[2]['对照']['P1']['status'], 'fetch_failed')
        self.assertIsNotNone(result[2]['对照']['P1']['checked_at'])

    def test_context_environment_and_explicit_output_paths(self):
        target = self.base / 'isolated.js'; media = self.base / 'isolated-media'
        with mock.patch.dict('os.environ', {'DNS_BUILD_CONTEXT': json.dumps(self.ctx)}):
            value = self.builder.build_data(base_dir=self.board, data_dir=self.fix,
                                            output_path=target, media_dir=media)
        self.assertEqual(value['DDATA']['_snapshot']['build_id'], 'test')
        self.assertTrue(target.is_file())
        self.assertTrue(media.is_dir())
        self.assertFalse((self.board / 'data.js').exists())

    def test_cli_uses_isolated_input_and_output(self):
        import subprocess
        target = self.base / 'cli-data.js'
        done = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / '看板/生成数据.py'),
                               '--base-dir', str(self.board), '--data-dir', str(self.fix),
                               '--output', str(target), '--build-context', json.dumps(self.ctx)],
                              capture_output=True, text=True, encoding='utf-8', timeout=15)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertTrue(target.is_file())
        self.assertFalse((self.board / 'data.js').exists())

    def test_cross_check_summary_overrides_caller_counts(self):
        spec = importlib.util.spec_from_file_location('cross_check_p0_fixture', SCRIPTS / 'cross_check.py')
        cc = importlib.util.module_from_spec(spec);spec.loader.exec_module(cc)
        state = self.base / 'state.json'
        with mock.patch.object(cc, 'STATE', str(state)):
            cc._save_state({'对照': {'P1': {'结果': '通过'}, 'P2': {'结果': '偏差>1.5%'}},
                            '通过': 12, '偏差': 0, '对照汇总': {'通过': 12, '偏差': 0}})
        data = json.loads(state.read_text(encoding='utf-8'))
        self.assertNotIn('通过', data)
        self.assertEqual(data['对照汇总'], {'通过': 1, '偏差': 1, '取数失败': 0, '待对齐': 0})


if __name__ == '__main__':
    unittest.main()
