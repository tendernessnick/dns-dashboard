"""离线检查溯源表中可点击的入口、证券归属和仍未绑定的数据源。"""
import csv
from pathlib import Path
import unittest
from urllib.parse import parse_qs, urlsplit


FIX = Path(__file__).resolve().parents[1] / '看板数据固化'


def read_sources():
    with (FIX / '溯源表.csv').open(encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream, strict=True))


class TraceabilityLinksTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rows = read_sources()
        cls.sources = {int(row['P号'][1:]): row for row in rows}
        if len(rows) != len(cls.sources):
            raise AssertionError('溯源表存在重复编号')

    def test_readable_sources_and_single_public_urls(self):
        for n, row in self.sources.items():
            with self.subTest(pid=n):
                self.assertNotIn(None, row)
                self.assertNotIn(None, row.values())
                self.assertTrue(row['定位说明'].strip())
                self.assertNotEqual(row['条目说明'].strip(), '同上')
                self.assertNotIn('://', row['来源'])
                url = row['来源URL']
                if not url:
                    self.assertIn(n, set(range(275, 286)))
                    continue
                self.assertTrue(row['来源'].strip())
                self.assertTrue(row['采集方式'].strip())
                self.assertNotRegex(url, r'[\s（）“”<>]')
                parts = urlsplit(url)
                self.assertIn(parts.scheme, ('https', 'http'))
                self.assertTrue(parts.hostname)
                self.assertIsNone(parts.username)
                self.assertFalse({'token', 'api_key', 'apikey', 'password'} &
                                 {k.lower() for k in parse_qs(parts.query)})
                if not parts.path.strip('/') and not parts.query and not parts.fragment:
                    self.assertIn(n, (70, 77), '可直接定位的指标不要回退到主页')

    def test_manual_and_unbound_sources(self):
        for n in (83, *range(266, 270), *range(275, 286)):
            with self.subTest(pid=n):
                row = self.sources[n]
                if n < 275:
                    self.assertEqual(row['状态'], '成功')
                    self.assertEqual(row['来源'], 'BOSS直聘企业主页')
                    self.assertRegex(row['来源URL'], r'^https://www[.]zhipin[.]com/gongsi/job/[A-Za-z0-9_~-]+[.]html$')
                else:
                    self.assertEqual(row['来源URL'], '')
                    self.assertNotEqual(row['状态'], '成功')
                    self.assertIn('人工', row['定位说明'])
        self.assertEqual(len({self.sources[n]['来源URL'] for n in (83, *range(266,270))}), 5)

    def test_annual_reports_link_to_the_matching_issuer_and_page(self):
        companies = {80: '安克创新', 251: '奥海科技', 252: '佳禾智能', 253: '海能实业', 254: '绿联科技'}
        seen = set()
        for n, issuer in companies.items():
            with self.subTest(pid=n):
                src = self.sources[n]
                self.assertEqual(src['状态'], '成功')
                self.assertIn(issuer, src['来源'])
                self.assertIn('前五名客户', src['定位说明'])
                files = list((FIX / 'CSV数据').glob(f'*-P{n}-*.csv'))
                self.assertEqual(len(files), 1)
                with files[0].open(encoding='utf-8-sig', newline='') as stream:
                    rows = list(csv.DictReader(stream, strict=True))
                self.assertGreaterEqual(len(rows), 2)
                self.assertEqual([x['数据日期'] for x in rows], sorted({x['数据日期'] for x in rows}))
                for row in rows:
                    self.assertIn(issuer, row['数据来源'])
                    self.assertRegex(row['数据日期'], r'^20\d\d-12-31$')
                    self.assertRegex(row['原文SHA256'], r'^[0-9a-f]{64}$')
                    self.assertNotIn(row['原文SHA256'], seen)
                    seen.add(row['原文SHA256'])
                    self.assertRegex(row['链接'], r'^https://static\.cninfo\.com\.cn/finalpage/20\d\d-\d\d-\d\d/\d+\.[Pp][Dd][Ff]#page=[1-9]\d*$')
                    self.assertTrue(0 < float(row['前五大客户占比%']) <= 100)
                    self.assertGreater(float(row['金额(亿元)']), 0)
                self.assertIn(src['来源URL'], {row['链接'] for row in rows})

    def test_financial_links_filter_the_intended_company(self):
        # 证券代码与巨潮 orgId 必须同时匹配，避免共用入口导致串股。
        companies = [
            ('002993', '9900038941', 85), ('300793', '9900037230', 86),
            ('300787', '9900030659', 87), ('301606', '9900055793', 89),
            ('300866', 'gfbj0839473', 88),
        ]
        for i, (code, org_id, bulletin) in enumerate(companies):
            annual, business = (82, 79) if i == 4 else (211 + i, 221 + i)
            for n in (201 + i, annual, business):
                with self.subTest(pid=n):
                    parts = urlsplit(self.sources[n]['来源URL'])
                    self.assertEqual(parse_qs(parts.query)['code'], ['SZ' + code])
                    self.assertIn('/BusinessAnalysis/' if n == business else '/NewFinanceAnalysis/', parts.path)
            for n in (bulletin, *((78, 81) if i == 4 else (231 + i,))):
                with self.subTest(pid=n):
                    parts = urlsplit(self.sources[n]['来源URL'])
                    self.assertEqual(parts.hostname, 'www.cninfo.com.cn')
                    self.assertEqual(parse_qs(parts.query)['stockCode'], [code])
                    self.assertEqual(parse_qs(parts.query)['orgId'], [org_id])

    def test_resolved_indicators_and_qualifications(self):
        for n, identifier in {
            2: 'USA.M.N.CPI.IX._T.N.', 8: 'prc_hicp_minr', 10: 'sts_trtu_m',
            12: 'irt_lt_mcby_m', 13: 'ei_bssi_m_r2', 28: 'detail-524.html',
            37: 'indexType=scfi', 56: '/products/qi', 66: '/21209107011',
            68: '/2407761011', 69: '/RSEAS', 94: '/technology/top_money/going',
        }.items():
            with self.subTest(pid=n):
                self.assertIn(identifier, self.sources[n]['来源URL'])
        for n in (66, 68, 72):
            self.assertEqual(self.sources[n]['频率'], '每周')
        for n, term in {
            10: 'PCH_SM', 28: '铜基准价', 37: 'SCFIS', 68: '手机壳',
            72: '2407761011', 95: '2021 年 9 月 30 日',
        }.items():
            with self.subTest(pid=n):
                self.assertIn(term, self.sources[n]['定位说明'])


if __name__ == '__main__':
    unittest.main()
