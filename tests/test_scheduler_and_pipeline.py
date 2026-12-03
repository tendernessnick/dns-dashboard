# -*- coding: utf-8 -*-
"""B档调度器与一键发布流水线回归测试（纯离线 mock，不碰真实网络与生产文件）：
1) run_all.evaluate_due 频率感知策略（日/周/月/季/年 + 失败自动补跑 + force）
2) run_all.run_concurrent_jobs 分域互斥（同桶严禁重叠，异桶真并行）
3) run_all.is_transient_failure 瞬时错误 vs 确定性错误分类
4) run_pipeline.gate_check 门禁通过/拦截（postMessage / 词条骤降 / ASOF倒退）
"""
import importlib.util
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
    def _make_board(self, folder, series_n=60, asof='2026-12-03', inject_pm=False):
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
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        b = self._make_board(tmp, series_n=60, asof='2026-12-03', inject_pm=False)
        ok, checks, stats = pipeline.gate_check(prev_stats={'series_count': 60, 'asof': '2026-12-01'}, board_dir=b)
        self.assertTrue(ok, checks)
        self.assertEqual(stats['series_count'], 60)

        # 注入 postMessage 必须被拦截
        b2 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), inject_pm=True)
        ok2, _, _ = pipeline.gate_check(board_dir=b2)
        self.assertFalse(ok2)

        # 词条骤降必须被拦截
        b3 = self._make_board(self.enterContext(tempfile.TemporaryDirectory()), series_n=50)
        ok3, _, _ = pipeline.gate_check(prev_stats={'series_count': 60, 'asof': '2026-12-01'}, board_dir=b3)
        self.assertFalse(ok3)


if __name__ == '__main__':
    unittest.main()
