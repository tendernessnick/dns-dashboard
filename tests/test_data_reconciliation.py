# -*- coding: utf-8 -*-
"""独立对账器自测：全部使用虚构夹具与临时目录，不触碰生产数据。

覆盖：正常基线返回 0 且报告结构合规；重复 P 号 CSV、导出行缺失、数值篡改、
TOPS 均价篡改、超期仍标新鲜均被拦截返回 2；报告写入自定义路径。
"""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import _compat  # noqa: F401

RECON_SPEC = importlib.util.spec_from_file_location(
    'verify_data_reconciliation_under_test', Path(__file__).parent / 'verify_data_reconciliation.py')
recon = importlib.util.module_from_spec(RECON_SPEC)
RECON_SPEC.loader.exec_module(recon)

AS_OF = '2026-12-05'
REGISTRY_COLUMNS = ['P号', '词条', '状态', '更新频率', '单位', '小数位', '主数值列',
                    '榜单标签', '新鲜度依据', '新鲜度SLA天', '采集SLA天', '图文目录']
REGISTRY_ROWS = [
    ['P1', 'PMI夹具', '在板', '每月', '点', '1', '数值', '', 'period_date', '55', '', ''],
    ['P2', 'DXY夹具', '在板', '每日', '点', '2', '数值', '', 'period_date', '7', '', ''],
    ['P66', '线材榜夹具', '在板', '每周', '', '', '排名', '线材榜', 'period_date', '16', '', ''],
]


def _freshness(pid, period, sla):
    return {'period_date': period, 'published_at': None, 'collected_at': None,
            'freshness_basis': 'period_date', 'freshness_status': 'fresh', 'age_days': 0,
            'sla_days': sla, 'overdue_days': 0, 'collect_status': 'success',
            'verification_status': 'not_checked', 'degraded_reasons': [],
            'retained_previous': False, 'retained_from_build_id': None}


def _write_csv(folder, name, header, rows):
    import csv
    path = Path(folder) / name
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)
    return path


class ReconcilerFixture:
    """构造一套自洽的迷你项目（3 词条 / 3 CSV / data.js），可施加篡改。"""

    def __init__(self, folder):
        self.root = Path(folder)
        csv_dir = self.root / 'CSV数据'
        csv_dir.mkdir(parents=True)
        self.series = {
            'P1': _write_csv(csv_dir, '宏观数据-P01-夹具.csv',
                             ['数据日期', '数值', '单位', '数据来源', '备注'],
                             [['2026-10-31', '50.3', '点', '夹具源A', ''],
                              ['2026-11-30', '55.5', '点', '夹具源B', '']]),
            'P2': _write_csv(csv_dir, '大宗商品-P02-夹具.csv',
                             ['数据日期', '数值', '单位', '数据来源', '备注'],
                             [['2026-12-01', '104.95', '点', '夹具源C', '']]),
            'P66': _write_csv(csv_dir, '榜单-P66-夹具.csv',
                              ['数据日期', '排名', '标题', '价格USD', '数据来源'],
                              [['2026-11-20', '1', 'Anker 夹具线材', '10', '夹具源D'],
                               ['2026-11-20', '2', 'Other 夹具线材', '20', '夹具源D'],
                               ['2026-11-20', '3', 'Third 夹具线材', '60', '夹具源D']]),
        }
        with (self.root / '词条注册表.csv').open('w', encoding='utf-8-sig', newline='') as stream:
            import csv
            writer = csv.writer(stream)
            writer.writerow(REGISTRY_COLUMNS)
            writer.writerows(REGISTRY_ROWS)
        (self.root / '溯源表.csv').write_bytes((self.root / '词条注册表.csv').read_bytes())
        self.expected = {
            'P1': {'cols': ['数值'], 'rows': [['2026-10-31', 50.3], ['2026-11-30', 55.5]],
                   'src': '夹具源B', 'file': '宏观数据-P01-夹具.csv'},
            'P2': {'cols': ['数值'], 'rows': [['2026-12-01', 104.95]],
                   'src': '夹具源C', 'file': '大宗商品-P02-夹具.csv'},
            'P66': {'cols': ['排名', '价格USD'],
                    'rows': [['2026-11-20', 1.0, 10.0], ['2026-11-20', 2.0, 20.0],
                             ['2026-11-20', 3.0, 60.0]],
                    'src': '夹具源D', 'file': '榜单-P66-夹具.csv'},
        }
        self.tops = {
            'P66': {'date': '2026-11-20', 'total': 3, 'anker': 1, 'avg': 30.0,
                    'items': [{'rank': 1, 'title': 'Anker 夹具线材', 'price': 10.0,
                               'asin': '', 'img': ''}],
                    'label': '线材榜',
                    'sample_stats': {'total': 3, 'anker_count': 1, 'priced_count': 3,
                                     'min_price': 10.0, 'max_price': 60.0,
                                     'median_price': 20.0, 'avg_price': 30.0,
                                     'currency': 'USD'}}
        }

    def data_js(self):
        data = dict(self.expected)
        data.update(
            _snapshot={'schema_version': 1, 'build_id': 'fixture-build', 'generated_at':
                       '2026-12-05T10:00:00+08:00', 'as_of': AS_OF, 'data_as_of': '2026-12-01',
                       'counts': {'registered_item_count': 3, 'onboard_item_count': 3,
                                  'csv_dataset_count': 3, 'loaded_csv_series_count': 3},
                       'gate_level': 'pass',
                       'degraded_summary': {'stale': 0, 'failed': 0, 'deviation': 0,
                                            'silent': 0, 'total_degraded_items': 0}},
            _freshness={'P1': _freshness('P1', '2026-11-30', 55),
                        'P2': _freshness('P2', '2026-12-01', 7),
                        'P66': _freshness('P66', '2026-11-20', 16)})
        text = ('const DDATA=' + json.dumps(data, ensure_ascii=False) + ';\n'
                + 'DDATA._news={};\nvar TOPS=' + json.dumps(self.tops, ensure_ascii=False)
                + ';\nvar REVIEWS={};\nvar CAL={};\n')
        (self.root / 'data.js').write_text(text, encoding='utf-8')

    def run(self, mutate=None):
        if mutate:
            mutate(self)
        self.data_js()
        report = self.root / 'reconciliation_report.json'
        code = recon.main(['--csv-dir', str(self.root / 'CSV数据'),
                           '--registry', str(self.root / '词条注册表.csv'),
                           '--traceability', str(self.root / '溯源表.csv'),
                           '--data-js', str(self.root / 'data.js'),
                           '--report', str(report)])
        payload = json.loads(report.read_text(encoding='utf-8')) if report.exists() else None
        return code, payload


class ReconcilerUnitTests(unittest.TestCase):
    def setUp(self):
        self.temp = self.enterContext(tempfile.TemporaryDirectory())
        self.fixture = ReconcilerFixture(self.temp)

    def _codes(self, payload):
        return {item['check'] for item in (payload or {}).get('items', [])
                if item['level'] == 'error'}

    def test_baseline_passes_with_valid_report_contract(self):
        code, payload = self.fixture.run()
        self.assertEqual(code, 0, payload)
        self.assertIsInstance(payload['checked'], int)
        self.assertGreater(payload['checked'], 0)
        self.assertIsInstance(payload['items'], list)
        self.assertIsInstance(payload['summary'], dict)
        self.assertEqual(payload['summary']['series_checked'], 3)
        self.assertEqual(payload['summary']['rows_checked'], 6)
        self.assertEqual(payload['summary']['tops_checked'], 1)
        self.assertEqual(payload['summary']['freshness_checked'], 3)
        self.assertEqual(payload['summary']['errors'], 0)

    def test_duplicate_pid_csv_is_blocked(self):
        (self.fixture.root / 'CSV数据' / '宏观数据-P001-重复.csv').write_bytes(
            (self.fixture.root / 'CSV数据' / '宏观数据-P01-夹具.csv').read_bytes())
        code, payload = self.fixture.run()
        self.assertEqual(code, 2)
        self.assertIn('csv_pid_duplicate', self._codes(payload))

    def test_missing_exported_row_is_blocked(self):
        self.fixture.expected['P1']['rows'] = [['2026-10-31', 50.3]]
        code, payload = self.fixture.run()
        self.assertEqual(code, 2)
        self.assertIn('row_count_mismatch', self._codes(payload))

    def test_tampered_value_is_blocked(self):
        self.fixture.expected['P2']['rows'][0][1] = 999.99
        code, payload = self.fixture.run()
        self.assertEqual(code, 2)
        self.assertIn('row_value_mismatch', self._codes(payload))

    def test_tampered_tops_average_is_blocked(self):
        self.fixture.tops['P66']['sample_stats']['avg_price'] = 99.0
        self.fixture.tops['P66']['avg'] = 99.0
        code, payload = self.fixture.run()
        self.assertEqual(code, 2)
        self.assertIn('tops_stats_mismatch', self._codes(payload))
        self.assertIn('tops_legacy_mismatch', self._codes(payload))

    def test_green_despite_overdue_is_blocked(self):
        # 将 P2 的 CSV 数据日期改旧（2026-11-20，超出 7 天 SLA）
        import csv as _csv
        path = self.fixture.root / 'CSV数据' / '大宗商品-P02-夹具.csv'
        with path.open('w', encoding='utf-8-sig', newline='') as stream:
            writer = _csv.writer(stream)
            writer.writerow(['数据日期', '数值', '单位', '数据来源', '备注'])
            writer.writerow(['2026-11-20', '104.95', '点', '夹具源C', ''])
        self.fixture.expected['P2']['rows'] = [['2026-11-20', 104.95]]
        self.fixture.data_js()
        data_path = self.fixture.root / 'data.js'
        payload_js = recon.load_data_js(data_path)['DDATA']
        # 篡改：period 与 CSV 对齐，但 overdue 置 0 且仍标 fresh（假绿）
        payload_js['_freshness']['P2'].update(period_date='2026-11-20', age_days=15,
                                              overdue_days=0, freshness_status='fresh')
        payload_js['_snapshot']['data_as_of'] = '2026-11-30'
        text = ('const DDATA=' + json.dumps(payload_js, ensure_ascii=False) + ';\n'
                + 'DDATA._news={};\nvar TOPS=' + json.dumps(self.fixture.tops, ensure_ascii=False)
                + ';\nvar REVIEWS={};\nvar CAL={};\n')
        data_path.write_text(text, encoding='utf-8')
        report = self.fixture.root / 'reconciliation_report.json'
        code = recon.main(['--csv-dir', str(self.fixture.root / 'CSV数据'),
                           '--registry', str(self.fixture.root / '词条注册表.csv'),
                           '--traceability', str(self.fixture.root / '溯源表.csv'),
                           '--data-js', str(data_path),
                           '--report', str(report)])
        payload = json.loads(report.read_text(encoding='utf-8'))
        self.assertEqual(code, 2)
        codes = self._codes(payload)
        self.assertIn('freshness_green_despite_overdue', codes)
        self.assertIn('freshness_overdue_mismatch', codes)


if __name__ == '__main__':
    unittest.main()
