"""BOSS 直聘补充字段、首见口径和历史摘编的独立复核。"""
from __future__ import annotations

import copy
import csv
import io
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from 看板 import hr_talent_contract as hr

BASE = ROOT / '同业招聘信息搜集/标准汇总/2026-12-26'
SOURCE = BASE / '同业招聘_20261226_非实习明细.csv'
BOARD = Path(os.environ.get('DNS_BOARD_DIR', ROOT / '看板'))


class BossChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.profile, _ = hr.load_profile((BASE / '深度分析' / hr.FILE).read_bytes())
        with SOURCE.open(encoding='utf-8-sig', newline='') as fp:
            cls.raw = list(csv.DictReader(fp))
        cls.current = hr.boss_rows(BASE, cls.profile)

    def test_authenticated_list_and_literal_pay(self):
        self.assertEqual(len(self.current), 1935)
        self.assertEqual([r[3] for r in self.current], [r['薪资原文'] for r in self.raw])
        self.assertTrue(all(r[4] is None for r in self.current))
        self.assertEqual(len({r[0] for r in self.current}), 6)
        self.assertEqual(sum('元/时' in r[3] for r in self.current), 4)
        self.assertEqual(sum('·' in r[3] for r in self.current), 1623)
        self.assertEqual(sum(r[0] == '安福县海能实业股份有限公司' for r in self.current), 1)
        self.assertEqual(sum(r[0] == '东莞市海能电子有限公司' for r in self.current), 26)

    def run_mutation(self, **patch):
        with TemporaryDirectory() as dest:
            content = io.StringIO(newline='')
            rows = [dict(self.raw[0], **patch), *self.raw[1:]]
            writer = csv.DictWriter(content, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
            raw = content.getvalue().encode('utf-8-sig')
            (Path(dest) / SOURCE.name).write_bytes(raw)
            manifest = 'manifest_20261226.json'
            (Path(dest) / manifest).write_bytes((BASE / manifest).read_bytes())
            profile = copy.deepcopy(self.profile)
            profile['sourceHashes'][SOURCE.name] = hr.sha(raw)
            return hr.boss_rows(dest, profile)

    def test_reject_platform_or_wrong_identity_even_if_digest_replaced(self):
        for change in ({'来源URL': 'https://www.liepin.com/gongsi/job/xx'},
                       {'来源URL': 'https://www.zhaopin.com/gongsi/job/xx'},
                       {'来源URL': 'https://www.zhipin.com.bad.example/gongsi/job/xx'},
                       {'平台': '猎聘'}, {'薪资原文': '18-30K'}, {'岗位title': '同名误关联'},
                       {'BOSS招聘主体': self.raw[-1]['BOSS招聘主体']}, {'来源URL': self.raw[-1]['来源URL']},
                       {'公司简称': '海能实业'}, {'序号': '2'}, {'采集日期': '2026-12-25'},
                       {'平台发布日期': '2026-12-27'}, {'平台发布日期': '今天'}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.run_mutation(**change)

    def test_accept_only_explicit_posting_date(self):
        rows = self.run_mutation(平台发布日期='2026-12-15')
        self.assertEqual(rows[0][4], '2026-12-15')
        self.assertIsNone(rows[1][4])

    def test_no_previous_batch_is_unknown(self):
        packet = hr.boss_watch(self.current, '2026-12-26')
        self.assertIsNone(packet['previous'])
        self.assertTrue(all(posted is None and group is None for _, _, posted, group in packet['rows']))

    def test_dedupe_combinations_within_scope_without_inventing_dates(self):
        old = [('甲企业', 'USB 研发', '深圳', '12-16K', None), ('乙企业', '项目', '东莞', '10-20K', None)]
        now = [('甲企业', 'ＵＳＢ  研发', '深圳', '10-18K', None), ('乙企业', 'USB 研发', '深圳', '12-16K', None),
               ('乙企业', 'USB 研发', '深圳', '13-17K', None), ('甲企业', 'USB 研发', '东莞', '12-16K', None)]
        out = hr.boss_watch(now, '2026-12-26', old, '2026-12-19')
        self.assertEqual([row[-1] for row in out['rows']], [None, 1, 1, 2])
        self.assertTrue(all(row[-2] is None for row in out['rows']))
        for prev, day in ((old, '2026-12-26'), (old, '2026-12-30'), (old[:1], '2026-12-19'), ([], '2026-12-19')):
            with self.assertRaises(ValueError):
                hr.boss_watch(now, '2026-12-26', prev, day)

    def test_jd_historical_subsets_are_never_current_listings(self):
        raw = (ROOT / '看板/经营分析/资料/BOSS历史岗位.json').read_text('utf-8')
        archive = json.loads(raw)
        hr._safe(archive)
        self.assertEqual(archive['platform'], 'boss')
        self.assertNotRegex(raw, r'智联招聘|猎聘|实习生|职位链接|先生|女士|招聘者|zhipin\.com|job_detail|(?:https?:)?//')
        older, latest = archive['batches']
        self.assertEqual([b['day'] for b in (older, latest)], ['2026-11-26', '2026-11-29'])
        self.assertTrue(all(r['firstInWindow'] is None for r in older['entries']))
        self.assertEqual([len(b['entries']) for b in (older, latest)], [30, 29])
        self.assertEqual([r['row'] for r in latest['entries'] if r['firstInWindow']], [10, 20, 21, 22, 24, 28])
        self.assertEqual([r['row'] for r in latest['entries'] if r['benefits']], [5, 9, 26])
        for batch in (older, latest):
            self.assertEqual(len(set(r['row'] for r in batch['entries'])), len(batch['entries']))
            for r in batch['entries']:
                self.assertEqual(set(r), {'row', 'title', 'pay', 'experience', 'education', 'duties', 'needs', 'benefits', 'firstInWindow'})
                self.assertTrue(r['duties'] and r['needs'])

    def test_only_hr_has_boss_detail_and_separate_platform_packets(self):
        for name in ('index', 'marketing', 'hr', 'design', 'product'):
            html = (BOARD / (name + '.html')).read_text('utf8')
            payload = json.loads(re.search(r'id="da-data">([^<]*)</script>', html)[1])
            for key in ('bossArchive', 'jobs', 'jobAffiliates'):
                self.assertEqual(key in payload, name == 'hr')
            self.assertEqual('bossWatch' in payload, 'id="hr-talent-data"' in html)
            if name != 'hr':
                self.assertNotIn('资深结构工程师-移动电源', html)
                continue
            self.assertEqual([payload[k]['platform'] for k in ['bossArchive', 'jobs', 'jobAffiliates']],
                             ['boss', 'zhaopin', 'zhaopin'])
            if 'bossWatch' not in payload:
                continue
            p = json.loads(re.search(r'id="hr-talent-data">([^<]*)</script>', html)[1])
            w = payload['bossWatch']
            self.assertEqual(w['day'], p['cutoff_date'])
            self.assertEqual(w['platform'], 'boss')
            self.assertEqual(len(w['rows']), p['totals']['n'])
            if p['cutoff_date'] == '2026-12-26':
                self.assertEqual(w, hr.boss_watch(self.current, p['cutoff_date']))
            hr._safe(w)
            self.assertNotIn('zhipin.com', json.dumps(w))


if __name__ == '__main__':
    unittest.main()
