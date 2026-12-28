"""到期调度、收盘边界和不同现货表的日期回归。只使用离线样例。"""
import datetime as dt
import importlib
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / '看板数据固化' / '采集脚本'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
import common
import run_all
import _data_contract as dates

chips = importlib.import_module('collect_M042_P58_存储芯片价格')


def table(day, rows):
    cells = ''.join(f'<tr><td><span>{name}</span></td><td class="lcd-num-l">{price}</td></tr>'
                    for name, price in rows)
    return f'<p>Last Update {day} 13:00 (GMT+8)</p><table>{cells}</table>'


class QuoteDates(unittest.TestCase):
    def setUp(self):
        self.dram = table('2026-12-24', [('DDR4 8Gb (1Gx8) 3200', 38.1),
                                          ('DDR4 16Gb (2Gx8) 3200', 64.875),
                                          ('DDR5 16Gb (2Gx8) 4800/5600', 49.167)])
        self.nand = table('2026-12-14', [('256Gb TLC', 11.571), ('512Gb TLC', 9.375)])

    def test_per_table_clocks_not_collection_day(self):
        groups = chips.parse_quotes(table('2026-12-28', [('Other', 100)]) + self.dram,
                                    self.nand, '2026-12-28')
        rows = chips.quote_rows(groups, {})
        self.assertEqual([r['数据日期'] for r in rows], ['2026-12-14', '2026-12-24'])
        self.assertEqual(rows[0]['NAND_512Gb均价USD'], 9.375)
        self.assertEqual(rows[1]['DDR4_16Gb均价USD'], 64.875)
        self.assertEqual(rows[0]['DDR4_16Gb均价USD'], '')
        self.assertEqual(rows[1]['NAND_512Gb均价USD'], '')

    def test_same_day_merges_both_families(self):
        groups = chips.parse_quotes(self.dram, self.nand.replace('12-14', '12-24'), '2026-12-28')
        self.assertEqual(len(groups), 1)
        self.assertEqual(len(groups['2026-12-24']), 5)

    def test_partial_rerun_preserves_other_family_on_same_day(self):
        groups = chips.parse_quotes(self.dram, self.nand, '2026-12-28')
        rows = chips.quote_rows(groups, {'2026-12-24': {'NAND_512Gb均价USD': 6.57}})
        self.assertEqual(rows[-1]['NAND_512Gb均价USD'], 6.57)
        self.assertEqual(rows[-1]['DDR4_8Gb均价USD'], 38.1)

    def test_missing_or_future_clock_fails_closed(self):
        for fragment in (self.dram.replace('Last Update', 'No clock'), self.dram.replace('12-24', '12-29'),
                         self.dram.replace('12-24', '02-30')):
            with self.subTest(fragment=fragment[:40]), self.assertRaises(ValueError):
                chips.parse_quotes(fragment, self.nand, '2026-12-28')

    def test_futures_rollover_is_not_a_close(self):
        bars = [('2026-12-25', 1), ('2026-12-28', 2), ('2026-12-29', 3)]
        def closes(now, kind='fut'):
            return common.completed_closes(bars, kind, dt.datetime.fromisoformat(now))
        self.assertEqual(closes('2026-12-25T21:15:00+08:00'), bars[:1])
        self.assertEqual(closes('2026-12-28T14:59:59+08:00'), bars[:1])
        self.assertEqual(closes('2026-12-28T07:01:00+00:00'), bars[:2])
        self.assertEqual(closes('2026-12-28T23:59:00+08:00', 'fx'), bars[:1])


class ScheduleDates(unittest.TestCase):
    def setUp(self):
        self.row = {'P号': 'P10', '状态': '在板', '更新频率': '每月', '新鲜度依据': 'period_date',
                    '新鲜度SLA天': '55'}
        self.ev = {'period_date': '2026-10-31', 'has_payload': True, 'waiting_source': True,
                   'collect_status': 'success', 'collected_at': '2026-12-28T10:30:00+08:00',
                   'waiting_period': '2026-10-31', 'waiting_until': '2027-01-08',
                   'waiting_evidence': 'https://ec.europa.eu/eurostat/web/products-euro-indicators/w/4-04122026-ap'}

    def test_wait_ends_on_publication_day(self):
        for day, expected in [('2026-12-28', 'pending'), ('2027-01-07', 'pending'), ('2027-01-08', 'stale')]:
            item = dates.evaluate_freshness(self.row, self.ev, day)
            self.assertEqual(item['freshness_status'], expected)
            self.assertEqual(item['period_date'], '2026-10-31')
        new = dates.evaluate_freshness(self.row, dict(self.ev, period_date='2026-11-30'), '2027-01-06')
        self.assertEqual(new['freshness_status'], 'fresh')

    def test_failure_missing_evidence_or_bad_date_cannot_mask_stale(self):
        for patch in ({'waiting_evidence': ''}, {'collect_status': 'failed'}, {'waiting_until': 'invalid'},
                      {'waiting_period': '2026-09-30'}, {'collected_at': ''}):
            with self.subTest(patch=patch):
                item = dates.evaluate_freshness(self.row, dict(self.ev, **patch), '2026-12-28')
                self.assertEqual(item['freshness_status'], 'stale')

    def test_low_frequency_sla_and_publication_window(self):
        prev = {'状态': '成功', '上次运行': '2026-12-26'}
        self.assertTrue(run_all.evaluate_due('10', self.row, prev, '2026-12-28',
                                             'due', data_date='2026-10-31')[0])
        waiting = dict(prev, execution_evidence=self.ev, 上次运行='2026-12-28')
        self.assertFalse(run_all.evaluate_due('10', self.row, waiting, '2027-01-07',
                                              'due', data_date='2026-10-31')[0])
        self.assertTrue(run_all.evaluate_due('10', self.row, waiting, '2027-01-08',
                                             'due', data_date='2026-10-31')[0])

    def test_report_recheck_is_separate_from_its_quarter(self):
        row = dict(self.row, P号='P78', 更新频率='每季', 新鲜度依据='collected_at', 采集SLA天='7')
        prev = {'状态': '成功', '上次运行': '2026-12-20',
                'execution_evidence': {'collected_at': '2026-12-20T16:00:00+08:00'}}
        self.assertTrue(run_all.evaluate_due('78', row, prev, '2026-12-28',
                                             'due', data_date='2026-10-30')[0])
        prev['上次运行'] = '2026-12-28'
        prev['execution_evidence']['collected_at'] = '2026-12-28T10:00:00+08:00'
        self.assertFalse(run_all.evaluate_due('78', row, prev, '2026-12-29',
                                              'due', data_date='2026-10-30')[0])
