# -*- coding: utf-8 -*-
"""后端A档止血与基础工具回归测试：
1) common.verify_row 突变检测（月度/日度基线取早于date_str的近24点，历史回填不误报）
2) common.collect_series(primary='sina') 失败/空数据时自动降级东财 em_kline
3) cross_check._save_state 清理顶层遗留计数键，只保留 对照汇总
4) common.get_secret 环境变量优先 + _keys.py 兜底
5) common.rotate_logs 按月归档轮转 + 原子写盘
6) 3个自建 requests.Session 采集器必须显式关闭 trust_env
"""
import csv
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import types
import unittest
from unittest import mock

import _compat  # noqa: F401

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化' / '采集脚本'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import common  # noqa: E402


def _load_mod(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class MutationDetectionTests(unittest.TestCase):
    def setUp(self):
        self.range_cache = {
            'P1': ('每月', [('拒', '*', 0.0, 100.0)]),
            'P22': ('每日', [('拒', '*', 50.0, 200.0)]),
        }
        self.enterContext(mock.patch.object(common, '_RANGE_CACHE', self.range_cache))

    def test_monthly_series_triggers_mutation_against_24_point_baseline(self):
        # 12个月历史在 50 左右，近期新值跳到 95（相对偏离90% > 每月阈值80%），必须报 SUSPECT
        history = [{'数据日期': f'2025-{m:02d}-28', '数值': str(50.0 + (m % 3) * 0.5)}
                   for m in range(1, 13)]
        res = common.verify_row(
            'M002-宏观数据-P01-美国制造业PMI.csv',
            {'数值': 95.0},
            history,
            '2026-11-30',
            today='2026-12-03',
        )
        self.assertTrue(any(lvl == 'SUSPECT' and '突变' in msg for lvl, msg in res),
                        f'月度序列突变未被检出: {res}')

    def test_historical_backfill_row_skips_mutation_detection(self):
        # 早于近7日的历史回填行，即使与前序差异巨大也不得触发突变告警
        history = [{'数据日期': f'2024-{m:02d}-28', '数值': '50.0'} for m in range(1, 10)]
        res = common.verify_row(
            'M002-宏观数据-P01-美国制造业PMI.csv',
            {'数值': 95.0},
            history,
            '2025-01-31',
            today='2026-12-03',
        )
        self.assertEqual(res, [])

    def test_daily_series_uses_more_than_7_day_window_for_baseline(self):
        # 周一场景：近7天内只有3个交易日，但总历史有15天，仍应正常触发突变检测
        history = [{'数据日期': f'2026-11-{d:02d}', '数值': str(100.0 + (d % 2) * 0.5)}
                   for d in range(10, 25)]
        res = common.verify_row(
            'M018-大宗商品-P22-美元指数DXY.csv',
            {'数值': 140.0},
            history,
            '2026-12-01',
            today='2026-12-03',
        )
        self.assertTrue(any(lvl == 'SUSPECT' and '突变' in msg for lvl, msg in res),
                        f'日度序列突变未被检出: {res}')


class CollectSeriesFallbackTests(unittest.TestCase):
    def test_primary_sina_falls_back_to_eastmoney_on_error(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        csv_fp = os.path.join(tmp, 'M018-大宗商品-P22-美元指数DXY.csv')
        common.write_csv_atomic(csv_fp, ['数据日期', '数值', '单位', '数据来源', '备注'], [])
        em_rows = [('2026-12-01', 102.5), ('2026-12-02', 102.8)]
        with mock.patch.object(common, 'time') as mtime, \
             mock.patch.object(common, 'sina_forex_kline', side_effect=RuntimeError('sina 502')), \
             mock.patch.object(common, 'em_kline', return_value=em_rows) as mem, \
             mock.patch.object(common, 'sina_hq', side_effect=RuntimeError('hq timeout')), \
             mock.patch.object(common, '_RANGE_CACHE', {}):
            mtime.sleep = mock.Mock()
            status, detail = common.collect_series(
                csv_fp, primary='sina', kind='fx', sina_sym='DINIW', em_secid='100.UDI',
                unit='点', note='美元指数收盘',
            )
        self.assertEqual(status, '成功')
        self.assertIn('东方财富·降级', detail)
        mem.assert_called_once_with('100.UDI', lmt=120)
        with open(csv_fp, encoding='utf-8-sig', newline='') as f:
            saved = list(csv.DictReader(f))
        self.assertEqual(len(saved), 2)
        self.assertEqual(saved[-1]['数据来源'], '东方财富')

    def test_primary_sina_falls_back_when_sina_returns_empty(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        csv_fp = os.path.join(tmp, 'M018-大宗商品-P23-离岸USDCNH.csv')
        common.write_csv_atomic(csv_fp, ['数据日期', '数值', '单位', '数据来源', '备注'], [])
        em_rows = [('2026-12-02', 7.12)]
        with mock.patch.object(common, 'time') as mtime, \
             mock.patch.object(common, 'sina_forex_kline', return_value=[]), \
             mock.patch.object(common, 'em_kline', return_value=em_rows), \
             mock.patch.object(common, 'sina_hq', side_effect=RuntimeError('skip')), \
             mock.patch.object(common, '_RANGE_CACHE', {}):
            mtime.sleep = mock.Mock()
            status, detail = common.collect_series(
                csv_fp, primary='sina', kind='fx', sina_sym='fx_susdcnh', em_secid='133.USDCNH',
                unit='元', note='USDCNH',
            )
        self.assertEqual(status, '成功')
        self.assertIn('东方财富·降级', detail)


class CrossCheckLegacyCleanupTests(unittest.TestCase):
    def test_save_state_removes_stale_top_level_counters(self):
        cc = _load_mod('cross_check_cleanup_test', SCRIPTS / 'cross_check.py')
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        state_fp = pathlib.Path(tmp) / '核验状态.json'
        state_fp.write_text(json.dumps({
            '通过': 12, '偏差': 0, '取数失败': 0, '待对齐': 0,
            '存疑': {'P30': {'说明': '保留'}},
        }, ensure_ascii=False), encoding='utf-8')
        # P0 契约夹具：11 条通过 + 1 条偏差的真实明细（原空明细+手写11/1汇总与新契约冲突）
        pairs = {}
        for i in range(1, 12):
            pairs['P%d' % i] = {'词条': '夹具行情%d' % i, '结果': '通过', '时间': '2026-12-05'}
        pairs['P40'] = {'词条': '铝期货主连', '结果': '偏差>1.5%', '时间': '2026-12-05'}
        with mock.patch.object(cc, 'STATE', str(state_fp)):
            cc._save_state({'对照': pairs})
        saved = json.loads(state_fp.read_text(encoding='utf-8'))
        for legacy in ('通过', '偏差', '取数失败', '待对齐'):
            self.assertNotIn(legacy, saved)
        # 汇总严格由明细派生：四项相加等于明细数
        summary = saved['对照汇总']
        self.assertEqual(summary, {'通过': 11, '偏差': 1, '取数失败': 0, '待对齐': 0})
        self.assertEqual(sum(summary.values()), len(saved['对照']))
        self.assertEqual(summary['偏差'], 1)
        self.assertEqual(len(saved['对照']), 12)
        self.assertEqual(saved['存疑']['P30']['说明'], '保留')


class SecretAndLogRotationTests(unittest.TestCase):
    def test_get_secret_prefers_env_then_falls_back_to_keys_module(self):
        fake_keys = types.SimpleNamespace(FRED_API_KEY='file-key', BEA_API_KEY='bea-file')
        with mock.patch.dict(sys.modules, {'_keys': fake_keys}):
            with mock.patch.dict(os.environ, {'FRED_API_KEY': 'env-key'}, clear=False):
                self.assertEqual(common.get_secret('FRED_API_KEY', required=True), 'env-key')
            with mock.patch.dict(os.environ, {'FRED_API_KEY': ''}, clear=False):
                self.assertEqual(common.get_secret('FRED_API_KEY', required=True), 'file-key')

    def test_rotate_logs_archives_older_months_atomically(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        log_fp = os.path.join(tmp, '采集日志.csv')
        arch_dir = os.path.join(tmp, '日志归档')
        rows = [
            {'run_id': 'r1', '采集时间': '2026-08-10 00:01:00', 'P号': 'P1', '词条': 'PMI',
             '状态': '成功', '耗时秒': '1.0', '回填策略': 'latest', '详情': 'old1'},
            {'run_id': 'r2', '采集时间': '2026-09-15 00:01:00', 'P号': 'P1', '词条': 'PMI',
             '状态': '成功', '耗时秒': '1.0', '回填策略': 'latest', '详情': 'old2'},
            {'run_id': 'r3', '采集时间': '2026-11-28 00:01:00', 'P号': 'P1', '词条': 'PMI',
             '状态': '成功', '耗时秒': '1.0', '回填策略': 'latest', '详情': 'recent'},
        ]
        common.write_csv_atomic(log_fp, common._LOG_HEADER, rows)
        res = common.rotate_logs(keep_days=60, min_rows=2, today='2026-12-03',
                                 log_file=log_fp, archive_dir=arch_dir)
        self.assertEqual(res['rotated'], 2)
        self.assertEqual(res['kept'], 1)
        self.assertEqual(res['archives'], ['采集日志_2026-08.csv', '采集日志_2026-09.csv'])
        with open(log_fp, encoding='utf-8-sig', newline='') as f:
            kept = list(csv.DictReader(f))
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]['run_id'], 'r3')


class CollectorSessionHygieneTests(unittest.TestCase):
    def test_custom_session_collectors_disable_trust_env(self):
        for fname in ('collect_M029_P37_SCFI.py', 'collect_M049_P71_品类增速.py', 'collect_M127_P92_Amazon月销代理.py'):
            txt = (SCRIPTS / fname).read_text(encoding='utf-8')
            self.assertIn('trust_env = False', txt, f'{fname} 未显式关闭 trust_env')


if __name__ == '__main__':
    unittest.main()
