"""Offline engineering tests. Every write uses a system temporary directory."""
import contextlib
import datetime as dt
import importlib.util
import hashlib
import io
import json
import os
import shutil
import subprocess
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import _pipeline_runtime as runtime
import _release_transaction as release
import run_pipeline as pipeline

spec = importlib.util.spec_from_file_location('p0_pack_test', ROOT / '看板' / '打包单文件.py')
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)
PAGES = [dict(ID=pid, 名称=pid, 文件=name) for pid, name in zip(
    ('strategy', 'marketing', 'design', 'product', 'hr'), release.PAGE_FILES)]


def snapshot(build_id='build-a', gate='pass', context=None):
    context = context or {'generated_at': '2026-12-05T10:00:00+08:00', 'as_of': '2026-12-05'}
    return dict(schema_version=1, build_id=build_id, generated_at=context['generated_at'], as_of=context['as_of'],
                data_as_of=context['as_of'], counts=dict(registered_item_count=74, onboard_item_count=74,
                csv_dataset_count=74, loaded_csv_series_count=74), gate_level=gate,
                degraded_summary=dict(stale=0, failed=0, deviation=0, silent=0, total_degraded_items=0))


def data_file(board, build_id='build-a', gate='pass', context=None):
    snap = snapshot(build_id, gate, context)
    data = {f'P{i}': {'cols': ['数值'], 'rows': [[snap['as_of'], float(i)]], 'src': '虚构测试'} for i in range(1, 75)}
    data.update(_asof=snap['data_as_of'], _snapshot=snap, _freshness={})
    value = 'const DDATA=' + json.dumps(data, ensure_ascii=False) + ';\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n'
    (board / 'data.js').write_text(value, encoding='utf-8')
    return snap


def page_files(board):
    for p in PAGES:
        (board / p['文件']).write_text('<!doctype html><html><head></head><body>' + ('x' * 18000)
                                      + '<script src="data.js"></script></body></html>', encoding='utf-8')


def candidate(root, build_id='build-a', gate='pass'):
    board = root / '._pipeline' / 'staging' / build_id
    board.mkdir(parents=True)
    snap = data_file(board, build_id, gate)
    page_files(board)
    pack.build_bundle(base=board, default_id='strategy', pages=PAGES)
    reasons = [pipeline._reason('data_stale', 'P1')] if gate == 'degraded' else []
    release.create_manifest(board, snap, reasons, gate)
    release.validate_release(board)
    return board


def source_fixture(root):
    board = root / '看板'; board.mkdir()
    for name in ('生成数据.py', '生成看板.py', '打包单文件.py'):
        (board / name).write_text('# synthetic, never executed\n', encoding='utf-8')
    (board / '页面配置.py').write_text('import json\nfrom pathlib import Path\ndef load_pages(base=None):\n return "strategy", json.loads((Path(base)/"页面.json").read_text(encoding="utf-8"))["页面"]\n', encoding='utf-8')
    (board / '页面.json').write_text(json.dumps({'页面': PAGES}), encoding='utf-8')
    fix = root / '看板数据固化'; (fix / 'CSV数据').mkdir(parents=True)
    (fix / '词条注册表.csv').write_text('P号,状态\n' + ''.join(f'P{i},在板\n' for i in range(1, 75)), encoding='utf-8-sig')
    (fix / '溯源表.csv').write_bytes((fix / '词条注册表.csv').read_bytes())
    (root / 'tests').mkdir()
    recon = root / 'tests' / 'reconcile_fixture.py'; recon.write_text('# injected offline fixture\n', encoding='utf-8')
    return recon


def runner(name, cmd, *, cwd=None, timeout=None, env=None):
    board = Path(cwd)
    if name == '生成数据':
        ctx = json.loads(Path(cmd[cmd.index('--build-context') + 1]).read_text(encoding='utf-8'))
        data_file(board, ctx['build_id'], ctx.get('gate_level', 'pass'), ctx)
    elif name == '生成看板':
        page_files(board)
    elif name == '打包单文件':
        pack.build_bundle(base=board, default_id='strategy', pages=PAGES)
    elif name == '独立数据对账':
        Path(cmd[cmd.index('--report') + 1]).write_text(json.dumps({'checked': 74, 'items': [], 'summary': {}}), encoding='utf-8')
    return dict(name=name, ok=True, status='success', returncode=0, elapsed=0.0, timed_out=False,
                children_stopped=True, error_code=None, tail=[])


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_stable_lock_conflicts_and_releases_without_unlink(self):
        with runtime.PipelineLock(self.root):
            with self.assertRaises(runtime.PipelineBusy):
                with runtime.PipelineLock(self.root):
                    pass
        path = self.root / '._pipeline' / 'pipeline.lock'
        self.assertTrue(path.exists())
        with runtime.PipelineLock(self.root):
            self.assertTrue(path.exists())

    def test_busy_pipeline_returns_two_without_overwriting_owner_report(self):
        with runtime.PipelineLock(self.root), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(pipeline.main(['build'], project_root=self.root), 2)
        self.assertFalse((self.root / '看板数据固化' / '_最新运行报告.md').exists())

    def test_busy_report_observes_active_release_without_any_file_changes(self):
        release.activate_release(self.root, candidate(self.root, 'active-before-busy'), 'active-before-busy')
        with runtime.PipelineLock(self.root):
            def fingerprint(path):
                if path.name == 'pipeline.lock' and path.parent.name == '._pipeline':
                    # Windows protects byte zero even from a second handle in
                    # the owning process. Audit the unlocked metadata plus size.
                    with path.open('rb') as stream:
                        stream.seek(1)
                        digest = hashlib.sha256(stream.read()).hexdigest()
                else:
                    digest = runtime.sha256_file(path)
                return digest, path.stat().st_size, path.stat().st_mtime_ns
            def inventory():
                return {p.relative_to(self.root).as_posix(): fingerprint(p)
                        for p in self.root.rglob('*') if p.is_file()}
            before = inventory()
            stderr = io.StringIO()
            with mock.patch.object(pipeline, 'write_health_report') as writer, contextlib.redirect_stderr(stderr):
                self.assertEqual(pipeline.main(['build'], project_root=self.root), 2)
            writer.assert_not_called()
            self.assertIn('active_build_id=active-before-busy', stderr.getvalue().splitlines()[0])
            self.assertIn('pipeline_busy', stderr.getvalue())
            self.assertEqual(inventory(), before)
            self.assertEqual(release.read_active(self.root)['build_id'], 'active-before-busy')

    def test_joined_lease_and_expired_lease_rejected(self):
        with runtime.PipelineLock(self.root) as owner:
            env = runtime.lease_environment(owner)
            with runtime.lease_context(self.root) as joined:
                self.assertTrue(joined.joined)
                self.assertEqual(joined.token, owner.token)
        with mock.patch.dict(os.environ, env):
            with self.assertRaises(runtime.PipelineRuntimeError):
                with runtime.lease_context(self.root):
                    pass

    def test_child_can_validate_inherited_live_lease(self):
        code = 'from _pipeline_runtime import validate_lease; import sys; validate_lease(sys.argv[1]); print("joined")'
        with runtime.PipelineLock(self.root) as owner:
            result = runtime.run_step('lease', [sys.executable, '-B', '-c', code, str(self.root)], cwd=ROOT,
                                      env=runtime.lease_environment(owner), timeout=5)
        self.assertTrue(result['ok'], result)
        self.assertIn('joined', '\n'.join(result['tail']))

    def test_supervised_timeout_and_crash_are_structured(self):
        value = runtime.run_step('timeout', [sys.executable, '-B', '-c', 'import time;time.sleep(10)'], timeout=.15)
        self.assertTrue(value['timed_out']); self.assertTrue(value['children_stopped'])
        crashed = runtime.run_step('crash', [sys.executable, '-B', '-c', 'raise RuntimeError("fixture")'])
        self.assertFalse(crashed['ok']); self.assertEqual(crashed['error_code'], 'process_exit_nonzero')

    def test_start_failure_and_secret_redaction(self):
        value = runtime.run_step('bad', [str(self.root / 'absent-executable')], timeout=1)
        self.assertEqual(value['error_code'], 'process_start_failed')
        hidden = 'fixture-secret-value'
        value = runtime.run_step('redact', [sys.executable, '-B', '-c', 'print("' + hidden + '")'], secrets=[hidden])
        self.assertNotIn(hidden, str(value))

    def test_plan_and_ingest_preview_do_not_create_runtime(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['--dry-run'], project_root=self.root), 0)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_cli_aliases_and_option_order(self):
        self.assertEqual(pipeline._arguments(['--build-only']).command, 'build')
        args = pipeline._arguments(['collect', '--mode', 'due', 'P22'])
        self.assertEqual(args.pids, ['P22'])
        self.assertEqual(pipeline._arguments(['run', '--dry-run']).command, 'plan')

    @unittest.skipUnless(os.name == 'nt', 'Windows batch integration')
    def test_windows_wrapper_preserves_parameters_and_blocked_exit(self):
        (self.root / '看板').mkdir()
        batch = self.root / '看板' / '更新看板.bat'
        shutil.copy2(ROOT / '看板' / '更新看板.bat', batch)
        self.assertIn(b'\r\n', batch.read_bytes())
        for name in ('run_pipeline.py', '_pipeline_runtime.py', '_release_transaction.py'):
            shutil.copy2(ROOT / name, self.root / name)
        env = dict(os.environ, DNS_PYTHON=str(self.root / 'invalid-python'))
        for args, expected in [('--dry-run', 0), ('--build-only', 2)]:
            command = f'"{batch}" {args} --python "{sys.executable}"'
            value = subprocess.run(command, shell=True, cwd=self.root, env=env,
                                   capture_output=True, text=True, encoding='utf-8', timeout=15)
            self.assertEqual(value.returncode, expected, value.stdout + value.stderr)
            if expected == 0:
                self.assertIn('"command": "plan"', value.stdout)
                self.assertFalse((self.root / '._pipeline').exists())
            else:
                self.assertIn('exit_code=2', value.stdout)

    def test_supervised_collector_utf8_without_old_lock_path_mock(self):
        sys.path.insert(0, str(ROOT / '看板数据固化' / '采集脚本'))
        import run_all
        script = self.root / 'collect_P999_编码.py'
        script.write_text("print(('成功', '中文详情', 0.1))\n", encoding='utf-8')
        with mock.patch.object(run_all, 'HERE', str(self.root)), mock.patch.object(run_all, 'PROJECT_ROOT', self.root), mock.patch.dict(os.environ, {'PYTHONIOENCODING': 'cp936'}):
            value = run_all._run_one_subprocess(script.name, '999')
        self.assertEqual(value[:2], ('成功', '中文详情'))
        evidence = run_all.SCRIPT_EVIDENCE['P999']
        self.assertEqual(evidence['script_sha256'], runtime.sha256_file(script))
        self.assertEqual(evidence['script_path'], str(script.resolve()))
        self.assertTrue(evidence['children_stopped'])

    def test_single_failure_and_silence_over_three_days_degrade(self):
        payload = {'DDATA': {'_snapshot': {'as_of': '2026-12-05'}, '_freshness': {
            'P59': {'collect_status': 'silent', 'published_at': '2026-12-01', 'freshness_status': 'source_silent'},
            'P1': {'collect_status': 'failed', 'freshness_status': 'fresh'}}}}
        reasons, _ = pipeline.quality_reasons(payload, [{'P号': p, '状态': '在板'} for p in ('P59', 'P1')])
        self.assertEqual({r['code'] for r in reasons}, {'source_silent_over_3_days', 'collection_failed'})

    def test_unknown_is_visible_warning_and_frozen_exempt_not_degraded(self):
        payload = {'DDATA': {'_snapshot': {'as_of': '2026-12-05'}, '_freshness': {
            'P1': {'freshness_status': 'unknown'}, 'P83': {'freshness_status': 'stale'}}}}
        reasons, warnings = pipeline.quality_reasons(payload, [{'P号': 'P1', '状态': '在板'}, {'P号': 'P83', '状态': '入口/受限'}])
        self.assertEqual(reasons, []); self.assertEqual(warnings[0]['code'], 'clock_unknown')

    def test_retained_result_snapshot_is_deep_and_redacted(self):
        context = {'retained_plan': {'P1': {'degraded_reasons': ['collection_failed'],
                                          'detail': 'api_key=synthetic-secret-value'}}}
        result = {}
        pipeline._sync_retained_plan(result, context)
        context['retained_plan']['P1']['degraded_reasons'].append('later_change')
        self.assertEqual(result['retained_plan']['P1']['degraded_reasons'], ['collection_failed'])
        self.assertNotIn('synthetic-secret-value', json.dumps(result))


class ReleaseAndPipelineTests(unittest.TestCase):
    def test_future_close_even_after_rollover_is_a_retention_reason(self):
        raw={'P30':{'freshness_status':'unknown','degraded_reasons':['period_after_collection']}}
        reasons,_=pipeline.quality_reasons({'DDATA':{'_freshness':raw,'_snapshot':{'as_of':'2026-12-28'}}},
                                           [{'P号':'P30','状态':'在板'}])
        self.assertEqual([(x['code'],x['pids']) for x in reasons],[('period_after_collection',['P30'])])

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def staged_fixture(self):
        recon=source_fixture(self.root)
        with contextlib.redirect_stdout(io.StringIO()):
            code=pipeline.main(['build','--candidate-only','--reconciler',str(recon)],
                               project_root=self.root,step_runner=runner)
        self.assertIn(code,(0,1))
        return next((self.root/'._pipeline/staging').iterdir())

    def promote(self,identifier):
        with contextlib.redirect_stdout(io.StringIO()):
            return pipeline.main(['promote','--release',identifier],project_root=self.root,
                                 step_runner=mock.Mock(side_effect=AssertionError('不能重建或采集')))

    def test_promote_validates_exact_candidate_without_rebuild(self):
        folder=self.staged_fixture()
        self.assertIsNone(release.read_active(self.root))
        digest=runtime.sha256_file(folder/'manifest.json')
        self.assertEqual(self.promote(folder.name),0)
        self.assertEqual(release.read_active(self.root)['manifest_sha256'],digest)
        self.assertFalse(folder.exists())
        self.assertEqual(self.promote(folder.name),2)
        self.assertEqual(release.read_active(self.root)['build_id'],folder.name)

    def test_promote_rejects_changed_receipt_or_inputs_or_stale_base(self):
        folder=self.staged_fixture()
        receipt=self.root/'._pipeline/runs'/folder.name/'result.json'
        original=receipt.read_bytes()
        r=json.loads(original);r['candidate_manifest_sha256']='f'*64
        receipt.write_text(json.dumps(r),encoding='utf8')
        self.assertEqual(self.promote(folder.name),2)
        receipt.write_bytes(original)
        extra=self.root/'._pipeline/baselines'/folder.name/'input/unexpected.csv'
        extra.write_text('other data',encoding='utf8')
        self.assertEqual(self.promote(folder.name),2)
        extra.unlink()
        self.assertIsNone(release.read_active(self.root))
        release.activate_release(self.root,candidate(self.root,'different'),'different')
        self.assertEqual(self.promote(folder.name),2)
        self.assertEqual(release.read_active(self.root)['build_id'],'different')
        self.assertEqual(self.promote('../different'),2)
        self.assertTrue(folder.is_dir())

    def test_complete_release_switch_and_explicit_rollback(self):
        one = candidate(self.root, 'one'); release.activate_release(self.root, one, 'one')
        old_hash = runtime.sha256_file(self.root / '发布产物' / 'releases' / 'one' / 'data.js')
        two = candidate(self.root, 'two', 'degraded'); release.activate_release(self.root, two, 'two')
        self.assertEqual(release.read_active(self.root)['build_id'], 'two')
        release.rollback_to(self.root, 'one')
        self.assertEqual(release.read_active(self.root)['build_id'], 'one')
        self.assertEqual(runtime.sha256_file(self.root / '发布产物' / 'releases' / 'one' / 'data.js'), old_hash)

    def test_hash_tampering_and_manifest_file_set_rejected(self):
        board = candidate(self.root)
        (board / 'data.js').write_text('tampered', encoding='utf-8')
        with self.assertRaises(release.ReleaseError):
            release.validate_release(board)

    def test_activation_failure_preserves_old_entry(self):
        release.activate_release(self.root, candidate(self.root, 'one'), 'one')
        entry = self.root / '发布产物' / 'index.html'; before = entry.read_bytes()
        two = candidate(self.root, 'two'); original = release._atomic_bytes
        def fail_new(path, value):
            if Path(path) == entry and value != before:
                raise PermissionError('fixture occupied')
            return original(path, value)
        with mock.patch.object(release, '_atomic_bytes', side_effect=fail_new):
            with self.assertRaises(release.ReleaseError):
                release.activate_release(self.root, two, 'two')
        self.assertEqual(entry.read_bytes(), before)

    def test_restore_failure_is_explicit_and_recoverable(self):
        release.activate_release(self.root, candidate(self.root, 'one'), 'one')
        value = release.activate_release(self.root, candidate(self.root, 'two'), 'two')
        original = release._atomic_bytes
        entry = self.root / '发布产物' / 'index.html'
        def occupied_entry(path, value):
            if Path(path) == entry:
                raise PermissionError('fixture occupied entry')
            return original(path, value)
        with mock.patch.object(release, '_atomic_bytes', side_effect=occupied_entry):
            with self.assertRaises(release.ReleaseError):
                release.restore_activation(self.root, value['journal'])
        journal = json.loads(Path(value['journal']).read_text(encoding='utf-8'))
        self.assertEqual(journal['state'], 'RECOVERY_REQUIRED')
        release.recover_release(self.root)
        self.assertEqual(release.read_active(self.root)['build_id'], 'one')

    def test_missing_reconciler_blocks_and_always_reports(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build'], project_root=self.root), 2)
        text = (self.root / '看板数据固化' / '_最新运行报告.md').read_text(encoding='utf-8')
        self.assertTrue(text.startswith('[阻断/未发布]'))
        self.assertIn('reconciler_missing', text)
        self.assertIsNone(release.read_active(self.root))

    def test_full_fixture_build_calls_reconciler_cli_and_keeps_legacy_artifacts(self):
        recon = source_fixture(self.root)
        sentinel = self.root / '看板' / 'data.js'; sentinel.write_text('legacy untouched', encoding='utf-8')
        calls = []
        def tracked(*a, **kw):
            calls.append((a, kw)); return runner(*a, **kw)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=tracked), 0)
        self.assertEqual(sentinel.read_text(encoding='utf-8'), 'legacy untouched')
        cmd = next(a[1] for a, _ in calls if a[0] == '独立数据对账')
        self.assertTrue({'--csv-dir', '--registry', '--traceability', '--data-js', '--report'} <= set(cmd))
        release.validate_release(release.read_active(self.root)['release_dir'])

    def test_build_timeout_preserves_complete_prior_release_and_reports(self):
        recon = source_fixture(self.root)
        release.activate_release(self.root, candidate(self.root, 'old'), 'old')
        base = self.root / '._pipeline' / 'baselines' / 'old'
        pipeline._copy_input(self.root / '看板数据固化', base / 'input')
        runtime.atomic_write_json(base / 'input.sha256.json', pipeline._tree_hashes(base / 'input'))
        def timeout(*a, **kw):
            return dict(name=a[0], returncode=-1, ok=False, timed_out=True, children_stopped=True, error_code='step_timeout')
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=timeout), 2)
        self.assertEqual(release.read_active(self.root)['build_id'], 'old')
        release.validate_release(self.root / '发布产物' / 'releases' / 'old')

    def test_final_report_failure_restores_previous_entry(self):
        recon = source_fixture(self.root)
        with mock.patch.object(pipeline, 'write_health_report', side_effect=OSError('fixture disk')), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=runner), 2)
        self.assertIsNone(release.read_active(self.root))
        emergency = list((self.root / '._pipeline' / 'runs').glob('*/emergency.json'))
        self.assertEqual(len(emergency), 1)
        self.assertEqual(json.loads(emergency[0].read_text(encoding='utf-8'))['exit_code'], 2)

    def test_reconciler_nonzero_prevents_activation(self):
        recon = source_fixture(self.root)
        def fail_recon(name, *a, **kw):
            if name == '独立数据对账':
                return dict(name=name, returncode=2, timed_out=False, children_stopped=True, error_code='process_exit_nonzero')
            return runner(name, *a, **kw)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=fail_recon), 2)
        self.assertIsNone(release.read_active(self.root))

    def test_isolated_workspace_excludes_keys_and_generated_production_html(self):
        source_fixture(self.root)
        scripts = self.root / '看板数据固化' / '采集脚本'; scripts.mkdir()
        (scripts / '_keys.py').write_text('# fixture, never executed', encoding='utf-8')
        (self.root / '看板' / 'index.html').write_text('legacy', encoding='utf-8')
        work = release.prepare_workspace(self.root, 'fixture')
        self.assertFalse((work / '看板数据固化' / '采集脚本' / '_keys.py').exists())
        self.assertFalse((work / '看板' / 'index.html').exists())

    def test_degraded_build_returns_one_and_binds_manifest_to_snapshot(self):
        recon = source_fixture(self.root)
        def degraded(name, cmd, **kw):
            value = runner(name, cmd, **kw)
            if name == '生成数据':
                path = Path(kw['cwd']) / 'data.js'
                payload = pipeline._data_js(path)
                payload['DDATA']['_freshness']['P1'] = {'freshness_status': 'fresh', 'collect_status': 'failed'}
                text = 'const DDATA=' + json.dumps(payload['DDATA']) + ';\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n'
                path.write_text(text, encoding='utf-8')
            return value
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=degraded), 1)
        manifest = release.validate_release(release.read_active(self.root)['release_dir'])
        self.assertEqual(manifest['gate_level'], 'degraded')
        text = (self.root / '看板数据固化' / '_最新运行报告.md').read_text(encoding='utf-8')
        self.assertTrue(text.startswith('[降级发布]'))

    def test_retention_materializes_only_p40_futures_scope(self):
        previous = self.root / 'previous'; effective = self.root / 'effective'
        for folder in (previous, effective):
            (folder / 'CSV数据').mkdir(parents=True)
        name = '测试-P40-合成.csv'
        (previous / 'CSV数据' / name).write_text('数据日期,数值,期货主力元/吨\n2026-12-04,100,110\n', encoding='utf-8-sig')
        target = effective / 'CSV数据' / name
        target.write_text('数据日期,数值,期货主力元/吨\n2026-12-04,200,999\n', encoding='utf-8-sig')
        plans = pipeline.materialize_retention(previous, effective, [{'P号': 'P40'}],
                    [pipeline._reason('verification_deviation', 'P40', ['期货主力元/吨'])], 'old', 'hash-evidence')
        row = pipeline._csv(target)[1][0]
        self.assertEqual(row['数值'], '200'); self.assertEqual(row['期货主力元/吨'], '110')
        self.assertTrue(plans['P40']['input_materialized'])
        self.assertEqual(plans['P40']['retained_from_build_id'], 'old')

    def test_nonfinite_json_is_blocked(self):
        board = self.root / 'board'; board.mkdir()
        (board / 'data.js').write_text('const DDATA={"P1": NaN};\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n', encoding='utf-8')
        with self.assertRaises(pipeline.PipelineFailure):
            pipeline._data_js(board / 'data.js')

    def test_build_separates_suffixed_collector_audit_from_numeric_dataset(self):
        recon = source_fixture(self.root)
        registry = self.root / '看板数据固化' / '词条注册表.csv'
        registry.write_text(registry.read_text(encoding='utf-8-sig') + 'P90,在板\n', encoding='utf-8-sig')
        (self.root / '看板数据固化' / '溯源表.csv').write_bytes(registry.read_bytes())
        main_evidence = {'collect_status': 'success', 'collected_at': '2026-12-05T10:00:00+08:00', 'detail': 'numeric dataset succeeded'}
        for collector_status in ('silent', 'failed'):
            with self.subTest(collector_status=collector_status):
                audit = {'collect_status': collector_status, 'collected_at': '2026-01-01T00:00:00+08:00',
                         'detail': 'collector audit status', 'token': 'synthetic-private-token'}
                state = {'词条': {'P90': {'execution_evidence': main_evidence},
                                  'P90b': {'execution_evidence': audit}}}
                state_path = self.root / '看板数据固化' / '_采集状态.json'
                state_path.write_text(json.dumps(state), encoding='utf-8')
                seen_contexts = []
                def evidence_runner(name, cmd, **kw):
                    value = runner(name, cmd, **kw)
                    if name == '生成数据':
                        ctx = json.loads(Path(cmd[cmd.index('--build-context') + 1]).read_text(encoding='utf-8'))
                        seen_contexts.append(ctx)
                        self.assertEqual(ctx['collection_evidence'], {'P90': main_evidence})
                        self.assertEqual(ctx['collector_evidence'], {'P90b': audit})
                        path = Path(kw['cwd']) / 'data.js'
                        payload = pipeline._data_js(path)
                        data = payload['DDATA']
                        data['_snapshot']['counts'].update(registered_item_count=75, onboard_item_count=75)
                        data['_freshness']['P90'] = dict(main_evidence, freshness_status='fresh')
                        path.write_text('const DDATA=' + json.dumps(data) + ';\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n', encoding='utf-8')
                    return value
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=evidence_runner), 0)
                self.assertTrue(seen_contexts)
                active = release.read_active(self.root)
                data = pipeline._data_js(Path(active['release_dir']) / 'data.js')['DDATA']
                self.assertEqual(data['_freshness']['P90']['collect_status'], 'success')
                self.assertEqual(data['_freshness']['P90']['collected_at'], main_evidence['collected_at'])
                self.assertNotIn('P90b', data['_freshness'])
                result_path = self.root / '._pipeline' / 'runs' / active['build_id'] / 'result.json'
                result = json.loads(result_path.read_text(encoding='utf-8'))
                self.assertEqual(result['collector_evidence']['P90b']['collect_status'], collector_status)
                self.assertEqual(result['collector_evidence']['P90b']['token'], '[redacted]')
                self.assertNotIn('synthetic-private-token', result_path.read_text(encoding='utf-8'))
                self.assertEqual(json.loads(state_path.read_text(encoding='utf-8')), state)

    def test_materialized_retained_plan_matches_result_context_and_baseline(self):
        recon = source_fixture(self.root)
        original_csv = self.root / '看板数据固化' / 'CSV数据' / '测试-P1-留值.csv'
        original_csv.write_text('数据日期,数值\n2026-12-05,10\n', encoding='utf-8-sig')
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=runner), 0)
        previous_id = release.read_active(self.root)['build_id']
        original_csv.write_text('数据日期,数值\n2026-12-05,20\n', encoding='utf-8-sig')
        def failed_collection(name, cmd, **kw):
            value = runner(name, cmd, **kw)
            if name == '生成数据':
                ctx = json.loads(Path(cmd[cmd.index('--build-context') + 1]).read_text(encoding='utf-8'))
                path = Path(kw['cwd']) / 'data.js'
                data = pipeline._data_js(path)['DDATA']
                data['_freshness']['P1'] = {'freshness_status': 'fresh', 'collect_status': 'failed',
                                            'retained_previous': bool(ctx.get('retained_plan', {}).get('P1'))}
                path.write_text('const DDATA=' + json.dumps(data) + ';\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n', encoding='utf-8')
            return value
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)], project_root=self.root, step_runner=failed_collection), 1)
        bid = release.read_active(self.root)['build_id']
        runtime_root = self.root / '._pipeline'
        result = json.loads((runtime_root / 'runs' / bid / 'result.json').read_text(encoding='utf-8'))
        context = json.loads((runtime_root / 'work' / bid / 'build_context.json').read_text(encoding='utf-8'))
        baseline = json.loads((runtime_root / 'baselines' / bid / 'retained_plan.json').read_text(encoding='utf-8'))
        self.assertEqual(set(result['retained_plan']), {'P1'})
        self.assertEqual(result['retained_plan'], context['retained_plan'])
        self.assertEqual(result['retained_plan'], baseline)
        self.assertEqual(result['retained_plan']['P1']['retained_from_build_id'], previous_id)
        self.assertTrue(result['retained_plan']['P1']['input_materialized'])
        effective_csv = runtime_root / 'work' / bid / '看板数据固化' / 'CSV数据' / original_csv.name
        self.assertEqual(pipeline._csv(effective_csv)[1][0]['数值'], '10')
        self.assertEqual(pipeline._csv(original_csv)[1][0]['数值'], '20')


if __name__ == '__main__':
    unittest.main()
