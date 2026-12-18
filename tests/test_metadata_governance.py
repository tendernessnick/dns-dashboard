# -*- coding: utf-8 -*-
"""D档数据治理与元数据一致性回归单测：
1) 词条注册表.csv 与 溯源表.csv 的 P号集合严格一致（防双表静默漂移）
2) 词条注册表.csv 状态/更新频率枚举合法 + 全部「合理区间」语法可解析且 lo <= hi
3) 全部 collect_M*_P*.py 语法合法、无绕过 trust_env=False 的裸 requests.Session()
4) calibrate_ranges 体检工具可无错运行并返回结构化结果
"""
import ast
import csv
import importlib.util
import pathlib
import re
import sys
import unittest

import _compat  # noqa: F401

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX = ROOT / '看板数据固化'
SCRIPTS = FIX / '采集脚本'

VALID_STATUSES = {'在板', '入口/受限', '静态维护', '不展示(采集保留)', '停显保留采集'}
VALID_FREQS = {'', '每日', '每周', '每月', '每季', '半年度', '每年', '事件驱动'}


class MetadataGovernanceTests(unittest.TestCase):
    def _read_csv(self, path):
        with path.open(encoding='utf-8-sig', newline='') as f:
            return list(csv.DictReader(f))

    def test_registry_and_traceability_pid_parity(self):
        reg = self._read_csv(FIX / '词条注册表.csv')
        tr = self._read_csv(FIX / '溯源表.csv')
        reg_ids = {r['P号'].strip() for r in reg if r.get('P号')}
        tr_ids = {r['P号'].strip() for r in tr if r.get('P号')}
        self.assertEqual(len(reg), len(reg_ids), '词条注册表.csv 存在重复 P号')
        self.assertEqual(reg_ids, tr_ids,
                         f'注册表与溯源表 P号漂移: 仅注册表={reg_ids - tr_ids}, 仅溯源表={tr_ids - reg_ids}')

    def test_registry_enums_and_range_expressions_are_valid(self):
        reg = self._read_csv(FIX / '词条注册表.csv')
        for r in reg:
            pid = r['P号']
            st = (r.get('状态') or '').strip()
            freq = (r.get('更新频率') or '').strip()
            self.assertIn(st, VALID_STATUSES, f'{pid} 非法状态: {st!r}')
            self.assertIn(freq, VALID_FREQS, f'{pid} 非法更新频率: {freq!r}')
            spec = (r.get('合理区间') or '').strip()
            if not spec:
                continue
            for part in spec.split(';'):
                part = part.strip()
                if not part:
                    continue
                m = re.match(r'^\[(拒|疑)\](.*)$', part)
                if m:
                    part = m.group(2).strip()
                if '=' in part:
                    _, part = part.split('=', 1)
                    part = part.strip()
                self.assertIn('~', part, f'{pid} 合理区间缺少 ~ 分隔符: {spec!r}')
                lo_s, hi_s = part.split('~', 1)
                lo = float(lo_s.strip()) if lo_s.strip() else None
                hi = float(hi_s.strip()) if hi_s.strip() else None
                if lo is not None and hi is not None:
                    self.assertLessEqual(lo, hi, f'{pid} 合理区间下界大于上界: {spec!r}')

    def test_all_collectors_valid_ast_and_no_unprotected_requests_session(self):
        collectors = sorted(SCRIPTS.glob('collect_M*_P*.py'))
        self.assertTrue(collectors, '没有找到编号采集器')
        for fp in collectors:
            txt = fp.read_text(encoding='utf-8')
            try:
                ast.parse(txt, filename=str(fp))
            except SyntaxError as e:
                self.fail(f'{fp.name} 存在语法错误: {e}')
            if re.search(r'\brequests\.Session\s*\(', txt):
                self.assertIn('trust_env = False', txt,
                              f'{fp.name} 自建 requests.Session() 但未关闭 trust_env（代理开关会导致偶发失败）')

    def test_range_calibration_tool_runs_cleanly(self):
        spec = importlib.util.spec_from_file_location('calibrate_under_test', SCRIPTS / 'calibrate_ranges.py')
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        res = mod.audit_ranges()
        self.assertGreater(res['checked_series'], 30)
        self.assertIsInstance(res['violations'], list)
        md = mod.render_markdown(res)
        self.assertIn('合理区间校准体检报告', md)


if __name__ == '__main__':
    unittest.main()
