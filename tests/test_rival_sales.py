"""竞品视图的数字、来源边界和离线数据门禁。仅使用固化输入。"""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

BASE = Path(__file__).resolve().parents[1] / '看板'
SPEC = importlib.util.spec_from_file_location('rival_contract', BASE / '竞品契约.py')
RULES = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RULES)


class RivalSalesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = RULES.load_rivals(BASE)
        cls.market = json.loads((BASE / '经营分析/资料/海外渠道.json').read_bytes())
        cls.index = {(n['site'],n['sub']):n for n in cls.data['nodes']}
        cls.dock = cls.index['US','dock']

    def broken(self, mutation):
        d = self.data.copy()
        d['nodes'] = self.data['nodes'][:]
        ix = d['nodes'].index(self.dock)
        n = copy.deepcopy(self.dock)
        d['nodes'][ix] = n
        mutation(n)
        with self.assertRaisesRegex(ValueError, '竞品销售'):
            RULES.validate_rivals(d, self.market)

    def test_main_scope_reconciles_with_all_nodes(self):
        main = [n for n in self.data['nodes'] if not n.get('archived')]
        self.assertEqual(len(main),len(self.market['nodes']))
        self.assertEqual(sum(n['pages'] for n in main),2148)
        self.assertEqual(sum(n['audit']['raw'] for n in main),42245)
        self.assertEqual(sum(n['audit']['shown'] for n in main),32582)
        self.assertEqual(sum(n['audit']['withAmount'] for n in main),26754)
        self.assertEqual(len({(n['site'],r[0]) for n in main for r in n['rows']}),31856)

    def test_us_dock_amount_coverage_and_distinct_winners(self):
        rows = [r for r in self.dock['rows'] if r[2].casefold()=='anker']
        self.assertEqual((len(rows),sum(r[4] for r in rows),sum(bool(r[5]) for r in rows),sum(r[5] or 0 for r in rows)),
                         (23,68346,22,368656040))
        self.assertEqual(max(rows,key=lambda r:r[4])[0],'B0DXJQT19B')
        self.assertEqual(max(rows,key=lambda r:r[5] or 0)[0],'B0FCLC1RMM')
        ugreen = [r for r in self.dock['rows'] if r[2].casefold()=='ugreen']
        self.assertEqual((len(ugreen),sum(r[4] for r in ugreen),sum(r[5] for r in ugreen)),(26,26540,117663647))

    def test_parent_and_asin_conflicts_are_excluded(self):
        self.assertNotIn('B0HR8F2RXW',{r[0] for r in self.index['DE','bluetooth']['rows']})
        self.broken(lambda n:n['rows'].append(n['rows'][0]))
        self.broken(lambda n:n['rows'][1].__setitem__(1,n['rows'][0][1] or n['rows'][0][0]))

    def test_incomplete_amount_never_becomes_zero(self):
        self.assertFalse(self.index['ES','bank']['rows'])
        self.assertEqual(sum(r[10]=='负码' for n in self.data['nodes'] for r in n['rows']),60)
        self.assertEqual(sum(r[10]=='金额存疑' for n in self.data['nodes'] for r in n['rows']),47)
        self.broken(lambda n:n['rows'][0].__setitem__(5,0))
        self.broken(lambda n:n['rows'][0].__setitem__(4,-1))
        self.broken(lambda n:n['rows'][0].__setitem__(5,False))

    def test_sheet_dates_do_not_fill_current_nodes(self):
        extra = [n for n in self.data['nodes'] if n.get('archived')]
        self.assertEqual(len(extra),10)
        self.assertEqual(sum(len(n['rows']) for n in extra),2449)
        self.assertEqual(sum(bool(r[9]) for n in self.data['nodes'] for r in n['rows']),4613)
        self.assertTrue(all(n['date'][:7]=='2026-11' and n['site']=='US' and not n['ext'] for n in extra))
        self.assertEqual(self.index['US','ethernet']['id'],'464398')
        self.broken(lambda n:n.update(previous=n['date']))
        self.broken(lambda n:n.update(date='2026-12-26'))

    def test_reference_and_page_bounds(self):
        self.broken(lambda n:n['rows'][0].__setitem__(8,n['pages']+1))
        self.broken(lambda n:n['rows'][0].__setitem__(7,'1970-01-01'))
        self.broken(lambda n:n['rows'][0].__setitem__(0,'<script>'))
        self.broken(lambda n:n['rows'][0].__setitem__(9,[11,123,11,999999]))

    def test_role_separation(self):
        self.assertEqual(RULES.OWN,{'novoo','wie'})
        self.assertEqual(sum(r[4] for r in self.dock['rows'] if r[2].casefold()=='novoo'),520)
        self.assertNotEqual(self.dock['audit']['brands'],self.dock['audit']['rivalBrands'])
        self.assertTrue(all(RULES.brand_key(r[2]) not in {'generic','n/a','unknown',''} for n in self.data['nodes'] for r in n['rows']))

    def test_leaderboard_stays_independent_of_sparse_item_search(self):
        sample = self.index['ES','bank']
        self.assertFalse(sample['rows'])
        self.assertEqual(sample['ranked'][0],['INIU',13818,9])
        self.assertEqual(sample['ranked'][1],['Anker',12049,10])
        self.assertEqual(sum(len(n['ranked']) for n in self.data['nodes']),4332)
        self.broken(lambda n:n['ranked'][0].__setitem__(1,999999999))

    def test_gate_rejects_missing_or_additional_records(self):
        d = self.data.copy()
        d['nodes'] = self.data['nodes'][1:]
        with self.assertRaises(ValueError):
            RULES.validate_rivals(d,self.market)
        self.broken(lambda n:n.update(unauthorized='unexpected'))
        self.broken(lambda n:n['audit'].update(withAmount=99999))


if __name__=='__main__':
    unittest.main()
