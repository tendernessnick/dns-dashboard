"""编号、旧引用、新注册流程和采集调度的离线回归。"""
import csv
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
BOARD = ROOT / '看板'
DATA = ROOT / '看板数据固化'
SCRIPTS = DATA / '采集脚本'
sys.path.insert(0, str(SCRIPTS))
from _module_catalog import Catalog, catalog, COLLECTOR_RE  # noqa: E402
from _data_contract import FROZEN_PIDS  # noqa: E402


def rows(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f, strict=True))


class ModuleCatalogTests(unittest.TestCase):
    def test_all_layouts_have_consistent_ids_and_declarations(self):
        idx = catalog()
        cards = {p.stem: json.loads(p.read_text(encoding='utf-8-sig')) for p in (BOARD / '模块').glob('*.json')}
        pages = json.loads((BOARD / '页面.json').read_text(encoding='utf-8-sig'))['页面']
        used = set()
        for page in pages:
            refs = [x['引用'] for x in rows(BOARD / page['布局']) if x['类型'] == 'C']
            self.assertEqual(len(refs), len(set(refs)), page['ID'])
            self.assertTrue(refs)
            used.update(refs)
        self.assertEqual(set(cards), used)
        self.assertEqual(set(cards), set(idx.cards))
        self.assertEqual(set(idx.by_pid), {r['P号'] for r in rows(DATA / '词条注册表.csv')})
        for mid, card in cards.items():
            self.assertEqual(card['ID'], mid)
            self.assertEqual(card['模块编号'], mid.split('_', 1)[0])
            self.assertEqual(idx.cards[mid]['所属公司'], card.get('面板', ''))
            if idx.cards[mid]['旧模块ID']:
                self.assertEqual(idx.aliases[idx.cards[mid]['旧模块ID']], mid)
        self.assertEqual(idx.aliases['82_存货应收周转'], 'M056_存货应收周转')
        self.assertEqual(idx.aliases['32_PP拉丝T30S'], 'M026_PP拉丝级')

    def test_files_use_canonical_owner_and_registry_points_to_real_scripts(self):
        idx = catalog()
        tables = list((DATA / 'CSV数据').glob('*.csv'))
        scripts = list(SCRIPTS.glob('collect_*.py'))
        self.assertTrue(scripts and tables)
        keys = set()
        for p in tables:
            self.assertEqual(p.name, idx.dataset_name(p.name[5:]))
            key = int(re.search(r'-P(\d+)-', p.name)[1])
            self.assertNotIn(key, keys)
            keys.add(key)
        for p in scripts:
            match = COLLECTOR_RE.fullmatch(p.name)
            self.assertIsNotNone(match, p.name)
            pid = 'P' + str(int(re.match(r'\d+', match[2])[0]))
            self.assertEqual(idx.by_pid[pid][0], match[1])
            self.assertNotIn(pid, FROZEN_PIDS)
        for row in rows(DATA / '词条注册表.csv'):
            if row['采集器'].startswith('collect_'):
                name = row['采集器'].split('.py', 1)[0] + '.py'
                self.assertTrue((SCRIPTS / name).is_file(), row['P号'] + name)
        for bad in ['../目录-P31-表.csv', 'M025-目录-P31-表.csv', '目录-P99999-表.csv']:
            with self.assertRaises(ValueError):
                idx.dataset_name(bad)

    def test_aliases_plans_and_new_cards(self):
        idx = catalog()
        self.assertEqual(idx.targets('M001'), ('P2', 'P3', 'P4'))
        self.assertEqual(idx.targets('m25'), ('P31',))
        self.assertEqual(idx.by_pid['P96'], ['M068', 'M076', 'M084', 'M092'])
        self.assertEqual(idx.targets('M076'), ('P96',))
        for bad in ('P25', 'M000', 'M063', 'M9999', 'M+1', None):
            with self.assertRaises(ValueError):
                idx.targets(bad)
        new = dict(模块编号='M131', 模块ID='M131_新指标', 旧模块ID='', 模块名称='新指标',
                   所属公司='', 数据键='P300', 用途='看板', 旧预留编号='')
        plan = dict(new, 模块编号='M132', 模块ID='M132_新规划', 模块名称='新规划', 数据键='', 用途='规划')
        self.assertEqual(Catalog([new, plan]).aliases, {})
        for broken in ([new, new], [dict(plan, 数据键='P300')], [dict(new, 旧模块ID='M131_新指标')],
                       [dict(new, 模块ID='M130_旧指标')], [dict(new, 数据键='P300 P300')]):
            with self.assertRaises(ValueError):
                Catalog(broken)

    def test_dry_run_only_expands_real_targets(self):
        def plan(*args):
            return subprocess.run([sys.executable, '-B', '-X', 'utf8', str(SCRIPTS / 'run_all.py'),
                                   '--dry-run', '--mode', 'all', *args], cwd=ROOT, timeout=30,
                                  capture_output=True, encoding='utf-8')
        result = plan('m25', 'M056', 'M057', 'M069', 'M076', 'M015')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertCountEqual(re.findall(r'\[RUN\s*\]\s+(P\d+)', result.stdout),
                              ['P31', 'P82', 'P79', 'P251', 'P96', 'P16'])
        for args in [('--force', 'M062'), ('M063',), ('--force', 'M043'), ('--force', 'P269')]:
            frozen = plan(*args)
            self.assertEqual(frozen.returncode, 2, frozen.stdout)
            self.assertNotIn('[RUN', frozen.stdout)

    def test_root_plan_shows_precise_module_and_group(self):
        for key, expected in [('M069',['P251']), ('P251',['P251','P252','P253','P254']),
                              ('M015',['P16']), ('M001',['P2','P3','P4'])]:
            output = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / 'run_pipeline.py'), 'plan', key],
                                    cwd=ROOT, capture_output=True, encoding='utf-8', timeout=30, check=True)
            plan = json.loads(output.stdout)
            self.assertFalse(plan['files_written'] or plan['network_executed'])
            self.assertCountEqual([entry['pid'] for entry in plan['collectors']], expected)
            if key.startswith('M'):
                self.assertEqual(plan['modules'][key], list(catalog().targets(key)))

    def test_manual_hr_and_paused_market_are_distinct(self):
        reg = {r['P号']: r for r in rows(DATA / '词条注册表.csv')}
        sources = {r['P号']: r for r in rows(DATA / '溯源表.csv')}
        for no in ['M062','M070','M078','M086','M094']:
            pid, = catalog().targets(no)
            self.assertNotIn(pid, FROZEN_PIDS)
            self.assertTrue(sources[pid]['来源URL'].startswith('https://www.zhipin.com/gongsi/job/'))
            self.assertFalse(reg[pid]['采集器'])
            self.assertEqual(len(list((DATA / 'CSV数据').glob('*-' + pid + '-*.csv'))),
                             1)
        self.assertEqual(set(FROZEN_PIDS), {f'P{i}' for i in range(275, 286)})
