# -*- coding: utf-8 -*-
"""B档调度器与一键发布流水线回归测试（纯离线 mock，不碰真实网络与生产文件）：
1) run_all.evaluate_due 频率感知策略（日/周/月/季/年 + 失败自动补跑 + force）
2) run_all.run_concurrent_jobs 分域互斥（同桶严禁重叠，异桶真并行）
3) run_all.is_transient_failure 瞬时错误 vs 确定性错误分类
4) run_pipeline.gate_check 门禁通过/拦截（postMessage / 序列底线70+5%降幅 / data_as_of 倒退）
5) P0 三态退出码（0/1/2）、健康报告首行降级标注、构建超时阻断（产品级集成见 test_pipeline_runtime）
"""
import contextlib
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
import threading
import time
import unittest

import _compat  # noqa: F401

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化' / '采集脚本'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


run_all = _load('run_all_under_test', SCRIPTS / 'run_all.py')
pipeline = _load('run_pipeline_under_test', ROOT / 'run_pipeline.py')

_pack_spec = importlib.util.spec_from_file_location('scheduler_pack_test', ROOT / '看板' / '打包单文件.py')
pack = importlib.util.module_from_spec(_pack_spec)
_pack_spec.loader.exec_module(pack)


class FrequencyDueTests(unittest.TestCase):
    def test_monthly_fresh_skips_when_latest_month_captured(self):
        ok, reason = run_all.evaluate_due(
            '6', {'更新频率': '每月'}, {'状态': '成功', '上次运行': '2026-12-01'},
            today='2026-12-03', mode='due', data_date='2026-11-30',
        )
        self.assertFalse(ok, reason)
        self.assertIn('月频本期已新鲜', reason)

    def test_monthly_stale_runs_in_release_window(self):
        ok, reason = run_all.evaluate_due(
            '6', {'更新频率': '每月'}, {'状态': '成功', '上次运行': '2026-12-01'},
            today='2026-12-03', mode='due', data_date='2026-10-31',
        )
        self.assertTrue(ok, reason)

    def test_failed_monthly_always_retries_even_when_fresh(self):
        ok, reason = run_all.evaluate_due(
            '6', {'更新频率': '每月'}, {'状态': '失败', '上次运行': '2026-12-02'},
            today='2026-12-03', mode='due', data_date='2026-11-30',
        )
        self.assertTrue(ok)
        self.assertIn('自动补跑', reason)

    def test_weekly_fresh_skips_midweek_and_runs_when_old(self):
        # 2026-12-02 是周三
        ok_skip, _ = run_all.evaluate_due(
            '37', {'更新频率': '每周'}, {'状态': '成功', '上次运行': '2026-12-01'},
            today='2026-12-02', mode='due', data_date='2026-11-30',
        )
        self.assertFalse(ok_skip)
        ok_due, _ = run_all.evaluate_due(
            '37', {'更新频率': '每周'}, {'状态': '成功', '上次运行': '2026-11-25'},
            today='2026-12-02', mode='due', data_date='2026-11-25',
        )
        self.assertTrue(ok_due)

    def test_force_and_all_override_skip(self):
        ok_f, _ = run_all.evaluate_due(
            '80', {'更新频率': '每年'}, {'状态': '成功', '上次运行': '2026-12-02'},
            today='2026-12-03', mode='due', force=True, data_date='2025-12-31',
        )
        self.assertTrue(ok_f)


class DomainConcurrencyTests(unittest.TestCase):
    def test_same_bucket_never_overlaps_and_different_buckets_run_in_parallel(self):
        active_by_bucket = {}
        overlaps_same = []
        max_total_active = [0]
        cur_total = [0]
        lock = threading.Lock()

        orig_cd = dict(run_all.BUCKET_COOLDOWN)
        run_all.BUCKET_COOLDOWN['test_a'] = 0.05
        run_all.BUCKET_COOLDOWN['test_b'] = 0.05
        try:
            jobs = [
                ('1', '1', 'collect_P01_a1.py', ('test_a',)),
                ('2', '2', 'collect_P02_a2.py', ('test_a',)),
                ('3', '3', 'collect_P03_b1.py', ('test_b',)),
                ('4', '4', 'collect_P04_b2.py', ('test_b',)),
            ]
            bucket_of = {j[2]: j[3][0] for j in jobs}

            def fake_runner(fn, pid_raw):
                b = bucket_of[fn]
                with lock:
                    if active_by_bucket.get(b, 0) > 0:
                        overlaps_same.append(b)
                    active_by_bucket[b] = active_by_bucket.get(b, 0) + 1
                    cur_total[0] += 1
                    if cur_total[0] > max_total_active[0]:
                        max_total_active[0] = cur_total[0]
                time.sleep(0.12)
                with lock:
                    active_by_bucket[b] -= 1
                    cur_total[0] -= 1
                return '成功', f'ok-{pid_raw}', 0.12

            res = run_all.run_concurrent_jobs(jobs, workers=4, runner=fake_runner)
        finally:
            run_all.BUCKET_COOLDOWN.clear()
            run_all.BUCKET_COOLDOWN.update(orig_cd)

        self.assertEqual(len(res), 4)
        self.assertEqual(overlaps_same, [], f'同域桶发生并发冲突: {overlaps_same}')
        self.assertGreaterEqual(max_total_active[0], 2, '不同域桶未真正并行')

    def test_transient_vs_deterministic_classifier(self):
        self.assertTrue(run_all.is_transient_failure('超时(>180s)已终止(子进程)'))
        self.assertTrue(run_all.is_transient_failure('双通道均失败: GET失败 https://...'))
        self.assertFalse(run_all.is_transient_failure('[save_row]数值核验拒绝写入: 超出拒写区间'))
        self.assertFalse(run_all.is_transient_failure('全部SKU解析失败: 页面无型号'))


class PipelineGateTests(unittest.TestCase):
    def _make_board(self, folder, series_n=80, asof='2026-12-03', inject_pm=False):
        b = pathlib.Path(folder)
        ddata = {f'P{i}': {'cols': ['数值'], 'rows': [['2026-12-03', 1.0]]} for i in range(1, series_n + 1)}
        ddata['_asof'] = asof
        js = (
            'var ACCENT={};\n'
            'const DDATA=' + json.dumps(ddata, ensure_ascii=False) + ';\n'
            'DDATA._news={};\n'
            'var TOPS={};\n'
            'var REVIEWS={};\n'
            'var CAL={};\n'
        )
        (b / 'data.js').write_text(js, encoding='utf-8')
        _, pages = pipeline._load_registered_pages()
        for pg in pages:
            (b / pg['文件']).write_text('<!DOCTYPE html>' + ('x' * 5000), encoding='utf-8')
        bundle_body = '<!DOCTYPE html>' + ('y' * 120000) + ('window.postMessage(1)' if inject_pm else '')
        (b / '数据看板-单文件版.html').write_text(bundle_body, encoding='utf-8')
        return b

    def test_gate_passes_on_valid_board_and_blocks_postmessage_or_drop(self):
        # P0 夹具升级：序列数满足 ≥70 绝对底线（原 60 条夹具低于新底线）
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        b = self._make_board(tmp, series_n=80, asof='2026-12-03', inject_pm=False)
        ok, checks, stats = pipeline.gate_check(prev_stats={'series_count': 80, 'asof': '2026-12-01'}, board_dir=b)
        self.assertTrue(ok, checks)
        self.assertEqual(stats['series_count'], 80)

        # 注入 postMessage 必须被拦截
        b2 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), inject_pm=True)
        ok2, _, _ = pipeline.gate_check(board_dir=b2)
        self.assertFalse(ok2)

        # 词条骤降必须被拦截（跌破 70 底线且较上版降幅 >5%）
        b3 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), series_n=50)
        ok3, checks3, _ = pipeline.gate_check(prev_stats={'series_count': 80, 'asof': '2026-12-01'}, board_dir=b3)
        self.assertFalse(ok3)
        self.assertTrue(any(c['label'] == '序列数量保护' and not c['ok'] for c in checks3))

    def test_gate_blocks_data_asof_regression(self):
        # data_as_of（观测日）倒退必须拦截：上版 2026-12-10，本轮 2026-12-03
        b = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), asof='2026-12-03')
        ok, checks, _ = pipeline.gate_check(prev_stats={'series_count': 80, 'asof': '2026-12-10'}, board_dir=b)
        self.assertFalse(ok)
        self.assertTrue(any(c['label'] == '观测日未倒退' and not c['ok'] for c in checks))

    def test_gate_series_floor_is_seventy_and_allows_five_percent_loss(self):
        # 绝对底线：69 < 70 拦截（即使没有上一版统计）
        b = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), series_n=69)
        ok, checks, _ = pipeline.gate_check(board_dir=b)
        self.assertFalse(ok)
        self.assertTrue(any(c['label'] == '序列数量保护' and not c['ok'] for c in checks))
        # 5% 降幅边界：上版 80 → 76（=95%）放行、75 拦截
        b76 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), series_n=76)
        ok76, checks76, _ = pipeline.gate_check(prev_stats={'series_count': 80, 'asof': '2026-12-01'}, board_dir=b76)
        self.assertTrue(ok76, checks76)
        b75 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), series_n=75)
        ok75, _, _ = pipeline.gate_check(prev_stats={'series_count': 80, 'asof': '2026-12-01'}, board_dir=b75)
        self.assertFalse(ok75)


class PipelineExitCodeTests(unittest.TestCase):
    """P0 三态退出码（0/1/2）与健康报告首行降级标注。"""

    def test_report_first_line_matches_three_state_exit_codes(self):
        base = dict(command='build', build_id='fixture-build', active_build_id='fixture-build',
                    activation='activated', degraded_reasons=[], warnings=[], steps=[])
        for gate, header, code in (('pass', '[通过]', 0), ('degraded', '[降级发布]', 1),
                                   ('blocked', '[阻断/未发布]', 2)):
            result = dict(base, gate_level=gate, exit_code=code)
            if gate == 'degraded':
                result['degraded_reasons'] = [pipeline._reason('data_stale', 'P1')]
            text = pipeline._report_text(result)
            self.assertTrue(text.startswith(
                '%s gate_level=%s | exit_code=%d' % (header, gate, code)), text.splitlines()[0])
            self.assertIn('activation=activated', text.splitlines()[0])
            self.assertIn('scope=local', text.splitlines()[0])

    def test_stale_failed_and_deviation_drive_degraded_reasons(self):
        payload = {'DDATA': {'_snapshot': {'as_of': '2026-12-05'}, '_freshness': {
            'P1': {'freshness_status': 'stale', 'degraded_reasons': ['data_stale']},
            'P2': {'collect_status': 'failed', 'freshness_status': 'fresh'},
            'P40': {'verification_status': 'deviation', 'freshness_status': 'fresh'}}}}
        rows = [{'P号': p, '状态': '在板'} for p in ('P1', 'P2', 'P40')]
        reasons, warnings = pipeline.quality_reasons(payload, rows)
        self.assertEqual({r['code'] for r in reasons},
                         {'data_stale', 'collection_failed', 'verification_deviation'})
        self.assertEqual(warnings, [])
        # 存在降级原因 → 构建按契约返回退出码 1（降级放行，非阻断）
        self.assertEqual(1 if reasons else 0, 1)


FAKE_PAGES = [{'ID': 'strategy', '名称': '战略部', '文件': 'index.html'},
              {'ID': 'marketing', '名称': '市场部', '文件': 'marketing.html'},
              {'ID': 'design', '名称': '设计部', '文件': 'design.html'},
              {'ID': 'product', '名称': '产品部', '文件': 'product.html'},
              {'ID': 'hr', '名称': '人力资源部', '文件': 'hr.html'}]


def _mini_project(root):
    """隔离迷你项目：可执行假构建（无真实采集/无网络），供 main 级三态与超时测试。"""
    root = pathlib.Path(root)
    board = root / '看板'
    board.mkdir(parents=True, exist_ok=True)
    for name in ('生成数据.py', '生成看板.py', '打包单文件.py'):
        (board / name).write_text('# synthetic, never executed\n', encoding='utf-8')
    (board / '页面配置.py').write_text(
        'import json\nfrom pathlib import Path\ndef load_pages(base=None):\n'
        '    return "strategy", json.loads((Path(base) / "页面.json").read_text(encoding="utf-8"))["页面"]\n',
        encoding='utf-8')
    (board / '页面.json').write_text(json.dumps({'页面': FAKE_PAGES}), encoding='utf-8')
    fix = root / '看板数据固化'
    (fix / 'CSV数据').mkdir(parents=True, exist_ok=True)
    (fix / '词条注册表.csv').write_text(
        'P号,状态\n' + ''.join('P%d,在板\n' % i for i in range(1, 75)), encoding='utf-8-sig')
    (fix / '溯源表.csv').write_bytes((fix / '词条注册表.csv').read_bytes())
    (root / 'tests').mkdir(exist_ok=True)
    recon = root / 'tests' / 'reconcile_stub.py'
    recon.write_text('# offline stub\n', encoding='utf-8')
    return recon


def _fake_data_js(board, context, degraded=False):
    data = {f'P{i}': {'cols': ['数值'], 'rows': [['2026-12-01', float(i)]],
                      'src': '夹具', 'file': 'x.csv'} for i in range(1, 75)}
    freshness = {}
    if degraded:
        freshness['P1'] = {'freshness_status': 'stale', 'degraded_reasons': ['data_stale'],
                           'collect_status': 'success', 'verification_status': 'not_checked'}
    data.update(_asof='2026-12-01',
                _snapshot={'schema_version': 1, 'build_id': context['build_id'],
                           'generated_at': context['generated_at'], 'as_of': context['as_of'],
                           'data_as_of': '2026-12-01',
                           'counts': {'registered_item_count': 74, 'onboard_item_count': 74,
                                      'csv_dataset_count': 74, 'loaded_csv_series_count': 74},
                           'gate_level': 'degraded' if degraded else 'pass',
                           'degraded_summary': {'stale': 1 if degraded else 0, 'failed': 0,
                                                'deviation': 0, 'silent': 0,
                                                'total_degraded_items': 1 if degraded else 0}},
                _freshness=freshness)
    text = ('const DDATA=' + json.dumps(data, ensure_ascii=False) + ';\n'
            'DDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n')
    (pathlib.Path(board) / 'data.js').write_text(text, encoding='utf-8')


def _fake_step(name, cmd, *, cwd=None, timeout=None, env=None, degraded=False):
    board = pathlib.Path(cwd)
    if name == '生成数据':
        ctx = json.loads(pathlib.Path(cmd[cmd.index('--build-context') + 1]).read_text(encoding='utf-8'))
        _fake_data_js(board, ctx, degraded=degraded)
    elif name == '生成看板':
        for page in FAKE_PAGES:
            (board / page['文件']).write_text(
                '<!doctype html><html><body>' + ('x' * 25000)
                + '<script src="data.js"></script></body></html>', encoding='utf-8')
    elif name == '打包单文件':
        pack.build_bundle(base=board, default_id='strategy', pages=FAKE_PAGES)
    elif name == '独立数据对账':
        pathlib.Path(cmd[cmd.index('--report') + 1]).write_text(
            json.dumps({'checked': 74, 'items': [], 'summary': {}}), encoding='utf-8')
    return dict(name=name, ok=True, status='success', returncode=0, elapsed=0.0,
                timed_out=False, children_stopped=True, error_code=None, tail=[])


class PipelineBuildStateTests(unittest.TestCase):
    """main 级最小集成：降级构建返回 1 且报告首行降级标注；构建超时返回 2 且不激活。"""

    def test_degraded_build_returns_one_with_banner(self):
        root = pathlib.Path(self.enterContext(tempfile.TemporaryDirectory()))
        recon = _mini_project(root)
        def runner(name, cmd, **kw):
            return _fake_step(name, cmd, degraded=True, **kw)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)],
                                            project_root=root, step_runner=runner), 1)
        text = (root / '看板数据固化' / '_最新运行报告.md').read_text(encoding='utf-8')
        self.assertTrue(text.startswith('[降级发布] gate_level=degraded | exit_code=1'))
        self.assertIn('data_stale', text)
        self.assertTrue((root / '发布产物' / 'index.html').exists())
        self.assertTrue(list((root / '发布产物' / 'releases').glob('*/manifest.json')))

    def test_build_timeout_blocks_without_activation(self):
        root = pathlib.Path(self.enterContext(tempfile.TemporaryDirectory()))
        recon = _mini_project(root)
        def timeout(name, cmd, **kw):
            return dict(name=name, returncode=-1, ok=False, timed_out=True,
                        children_stopped=True, error_code='step_timeout', elapsed=0.0, tail=[])
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(pipeline.main(['build', '--reconciler', str(recon)],
                                            project_root=root, step_runner=timeout), 2)
        text = (root / '看板数据固化' / '_最新运行报告.md').read_text(encoding='utf-8')
        self.assertTrue(text.startswith('[阻断/未发布]'))
        self.assertIn('step_timeout', text)
        self.assertFalse((root / '发布产物').exists())


if __name__ == '__main__':
    unittest.main()
