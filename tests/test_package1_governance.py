# -*- coding: utf-8 -*-
"""Package 1 数据治理止血回归测试（离线、无网络、只写临时目录）。"""
from contextlib import closing
import csv
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / '看板数据固化'
SCRIPTS = FIX / '采集脚本'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(SCRIPTS))

import common  # noqa: E402
import _data_contract as dc  # noqa: E402
from 数据治理 import 历史 as history  # noqa: E402


def read_csv(path):
    with Path(path).open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f, strict=True))


class Package1GovernanceTests(unittest.TestCase):
    def test_parse_date_label_clamp_current_month(self):
        self.assertEqual(common.parse_date_label('2026-12'), '2026-12-31')
        self.assertEqual(common.parse_date_label('2026-12', clamp_current_month_to='2026-12-28'), '2026-12-28')
        self.assertEqual(common.parse_date_label('2026-11', clamp_current_month_to='2026-12-28'), '2026-11-30')
        self.assertEqual(common.parse_date_label('2026-12', clamp_current_month_to='2026-12-31'), '2026-12-31')

    def test_http_backoff_and_non_retryable_status(self):
        self.assertTrue(common._is_non_retryable_status(403))
        self.assertTrue(common._is_non_retryable_status(404))
        self.assertFalse(common._is_non_retryable_status(429))
        self.assertFalse(common._is_non_retryable_status(503))
        self.assertEqual(
            [common._http_backoff_seconds(i) for i in range(4)],
            [2.0, 4.0, 8.0, 8.0],
        )

    def test_build_snapshot_counts_retained_and_future_period(self):
        reg = [
            {'P号': 'P1', '状态': '在板'},
            {'P号': 'P2', '状态': '在板'},
        ]
        fresh = {
            'P1': {
                'freshness_status': 'fresh',
                'collect_status': 'success',
                'verification_status': 'not_checked',
                'degraded_reasons': ['future_period_date'],
                'retained_previous': True,
            },
            'P2': {
                'freshness_status': 'fresh',
                'collect_status': 'success',
                'verification_status': 'pass',
                'degraded_reasons': [],
                'retained_previous': False,
            },
        }
        snap = dc.build_snapshot(
            {'generated_at': '2026-12-30T10:00:00+08:00'},
            {'registered_item_count': 2},
            fresh,
            reg,
        )
        self.assertEqual(snap['gate_level'], 'degraded')
        self.assertEqual(snap['degraded_summary']['total_degraded_items'], 1)

    def test_companion_ledger_covers_19_unclosed_modules(self):
        ledger = read_csv(FIX / '专题与规划台账.csv')
        self.assertEqual(len(ledger), 19)
        mids = [r['模块编号'] for r in ledger]
        self.assertEqual(len(mids), len(set(mids)))
        expected = (
            {f'M{i}' for i in range(110, 121)}
            | {'M131', 'M063', 'M071', 'M079', 'M087', 'M095', 'M043', 'M044'}
        )
        self.assertEqual(set(mids), expected)
        reg_pids = {r['P号'] for r in read_csv(FIX / '词条注册表.csv')}
        self.assertEqual(len(reg_pids), 128)
        for p in ('P255', 'P265', 'P270', 'P274'):
            self.assertNotIn(p, reg_pids)
        cmap = read_csv(FIX / '模块编号映射.csv')
        ui_mids = {r['模块编号'] for r in cmap if r['用途'] != '仅数据'}
        self.assertEqual(len(ui_mids), 121)
        self.assertTrue(set(mids) <= ui_mids)

    def test_collection_state_preserves_auto_failure_behind_manual_override(self):
        state = json.loads((FIX / '_采集状态.json').read_text(encoding='utf-8'))
        entries = state['词条']
        for pid in ('P28', 'P33', 'P39', 'P40'):
            row = entries[pid]
            self.assertEqual(row['auto_status'], '失败', pid)
            self.assertGreaterEqual(row['auto_fail_streak'], 2, pid)
            self.assertTrue(row['manual_override_at'], pid)
        self.assertEqual(entries['P38']['auto_status'], '失败')
        self.assertTrue(entries['P38']['manual_override_at'])

    def test_auto_backup_creates_sha_and_prunes(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            db_path = root / '看板数据固化' / '历史库' / '看板历史.sqlite3'
            db_path.parent.mkdir(parents=True)
            with closing(sqlite3.connect(db_path)) as con:
                con.execute('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
                con.execute("INSERT INTO t VALUES (1, 'ok')")
                con.commit()
            bdir = db_path.parent / '备份'
            bdir.mkdir()
            for idx in range(5):
                old = bdir / f'20260101T00000{idx}000000.sqlite3'
                old.write_bytes(b'old')
                old.with_suffix('.sha256').write_text('abc  ' + old.name + '\n', encoding='utf-8')
            res = history.auto_backup(root, keep=3)
            created = bdir / res['board_history']['database']
            self.assertTrue(created.is_file())
            self.assertTrue(created.with_suffix('.sha256').is_file())
            expected_sha = hashlib.sha256(created.read_bytes()).hexdigest()
            self.assertEqual(res['board_history']['sha256'], expected_sha)
            remaining = sorted(p.name for p in bdir.glob('*.sqlite3'))
            self.assertEqual(len(remaining), 3)
            self.assertIn(created.name, remaining)


if __name__ == '__main__':
    unittest.main()
