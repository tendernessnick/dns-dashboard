# -*- coding: utf-8 -*-
"""C档新增能力回归测试（全离线，只写临时目录，不碰真实生产CSV）：
1) collect_M123_P34_LDR6028 JSON-LD / __NEXT_DATA__ / 正则兜底解析与空壳礼貌重试
2) _annual_report_customers 多版式年报前五大客户提取（元/万元/表格合计）
3) ingest_drops P0 冻结契约：招聘(P83/P266-P269)与Sorftime(P275-P285)整批硬拒
   onboarding_not_approved（force 不可绕过、零目标写入、原件保留、全批拒绝事务）
"""
import csv
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

import _compat  # noqa: F401

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化' / '采集脚本'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import common  # noqa: E402


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


p34 = _load('p34_under_test', SCRIPTS / 'collect_M123_P34_LDR6028.py')
arc = _load('arc_under_test', SCRIPTS / '_annual_report_customers.py')
ing = _load('ing_under_test', SCRIPTS / 'ingest_drops.py')


class SzlcscParserTests(unittest.TestCase):
    def test_parses_json_ld_product_offers(self):
        html = (
            '<html><head><script type="application/ld+json">'
            '{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"LDR6028",'
            '"offers":{"@type":"Offer","price":4.6368,"inventoryLevel":{"@type":"QuantitativeValue","value":2751}}}]}'
            '</script></head><body>LDR6028</body></html>'
        )
        self.assertEqual(p34._parse(html), ('4.6368', '2751'))

    def test_parses_next_data_fallback(self):
        html = (
            '<html><script id="__NEXT_DATA__" type="application/json">'
            '{"props":{"pageProps":{"price":{"productPriceList":[{"productPrice":0.864}],"stockNumber":871}}}}'
            '</script><body>HUSB332A</body></html>'
        )
        self.assertEqual(p34._parse(html), ('0.864', '871'))

    def test_empty_shell_retries_once_politely(self):
        pages = [
            '<html><title>loading</title></html>',
            '<html><body>LDR6028 price ok</body></html>',
        ]
        with mock.patch.object(p34.common, 'http_get', side_effect=pages) as mget, \
             mock.patch.object(p34.time, 'sleep'):
            out = p34._fetch_sku_html(3222591, 'LDR6028')
        self.assertEqual(mget.call_count, 2)
        self.assertIn('LDR6028', out)


class AnnualReportCustomerParserTests(unittest.TestCase):
    def test_extracts_standard_yuan_and_wanyuan_and_table_layouts(self):
        t_yuan = '前五名客户合计销售金额（元） 2,619,845,123.45\n前五名客户合计销售金额占年度销售总额比例 8.59%'
        self.assertEqual(arc.extract_top5_customers(t_yuan)[:2], (8.59, 26.2))

        t_wan = '前五名客户合计销售金额（万元） 315,200.00\n前五名客户合计销售金额占年度销售总额比例 52.34%'
        self.assertEqual(arc.extract_top5_customers(t_wan)[:2], (52.34, 31.52))

        t_tbl = '公司主要销售客户情况\n单位：万元\n1 客户A 100,000.00 20.00%\n合计 210,500.00 41.25%'
        self.assertEqual(arc.extract_top5_customers(t_tbl)[:2], (41.25, 21.05))

    def test_missing_section_raises_instead_of_fabricating(self):
        with self.assertRaises(RuntimeError):
            arc.extract_top5_customers('本报告无客户销售数据')


class DropBoxIngestionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.csv_dir = self.tmp / 'CSV数据'
        self.csv_dir.mkdir()
        self.drop_dir = self.tmp / '人工投递箱'
        for sub in ('同业招聘', 'Sorftime电商大盘', '年报PDF'):
            (self.drop_dir / sub).mkdir(parents=True)
        self.enterContext(mock.patch.object(common, 'CSV_DIR', str(self.csv_dir)))
        self.enterContext(mock.patch.object(common, '_RANGE_CACHE', {}))
        self.enterContext(mock.patch.object(ing, 'DROP_ROOT', self.drop_dir))

    def test_sorftime_drops_are_hard_rejected_without_writes(self):
        # P0 契约：Sorftime（P275-P285）未经用户验证整批硬拒，force 不可绕过
        f_us = self.drop_dir / 'Sorftime电商大盘' / '线材_US_2026-11.csv'
        f_us.write_text(
            '数据日期,对象,市场,月销量,月销额USD,均价USD,Top3产品份额%,自营销量份额%,退货率%,品牌数\n'
            '2026-11,线材,US,100000,1200000,12.0,18.5,11.0,4.2,40\n',
            encoding='utf-8-sig',
        )
        res = ing.scan_and_ingest(drop_root=self.drop_dir, force=True)
        self.assertEqual(res['error_code'], 'onboarding_not_approved')
        self.assertEqual(res['state'], 'REJECTED')
        self.assertEqual(res['exit_code'], 2)
        self.assertEqual((res['ok'], res['failed']), (0, 1))
        self.assertFalse(res['can_commit'])
        # 零目标写入：目标 CSV 目录不得出现任何业务文件
        self.assertEqual(list(self.csv_dir.glob('*.csv')), [])
        # 原件保留：未移动、未归档（无 已入库/处理失败 目录）
        self.assertTrue(f_us.exists())
        self.assertFalse((self.drop_dir / '已入库').exists())
        self.assertFalse((self.drop_dir / '处理失败').exists())

    def test_recruitment_drops_hard_rejected_with_originals_kept(self):
        # P0 契约：招聘（P83/P266-P269）硬拒；好表与坏表同批整批拒绝，原件均保留
        good = self.drop_dir / '同业招聘' / '2026-11-30_同业招聘汇总.csv'
        good.write_text(
            '数据日期,公司,在招职位数,研发技术岗数,起薪均值K,顶薪均值K,高薪岗占比%,备注\n'
            '2026-11-30,绿联科技,30,22,21.4,33.9,86.7,技术岗为主\n',
            encoding='utf-8-sig',
        )
        bad = self.drop_dir / '同业招聘' / '未知公司_坏表.csv'
        bad.write_text('列A,列B\n1,2\n', encoding='utf-8-sig')
        res = ing.scan_and_ingest(drop_root=self.drop_dir, force=True)
        self.assertEqual(res['error_code'], 'onboarding_not_approved')
        self.assertEqual((res['ok'], res['failed']), (0, 2))
        self.assertEqual(res['exit_code'], 2)
        self.assertEqual(res['counts']['committed_rows'], 0)
        self.assertEqual(list(self.csv_dir.glob('*.csv')), [])
        self.assertTrue(good.exists() and bad.exists())
        self.assertFalse((self.drop_dir / '已入库').exists())
        self.assertFalse((self.drop_dir / '处理失败').exists())

    def test_one_frozen_file_rejects_entire_batch_including_pdf(self):
        # 全批拒绝事务：任一冻结文件存在时，同批未冻结的年报 PDF 也不得入库
        f_us = self.drop_dir / 'Sorftime电商大盘' / '线材_US_2026-11.csv'
        f_us.write_text('数据日期,对象,市场\n2026-11,线材,US\n', encoding='utf-8-sig')
        pdf = self.drop_dir / '年报PDF' / 'fixture.pdf'
        pdf.write_bytes(b'%PDF-1.4 fixture')
        res = ing.scan_and_ingest(drop_root=self.drop_dir)
        self.assertEqual(res['error_code'], 'onboarding_not_approved')
        self.assertEqual((res['ok'], res['failed']), (0, 2))
        self.assertEqual(list(self.csv_dir.glob('*.csv')), [])
        self.assertTrue(f_us.exists() and pdf.exists())


if __name__ == '__main__':
    unittest.main()
