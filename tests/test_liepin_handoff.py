"""仅使用合成的猎聘交接样例。测试不会写入任何看板目录。"""
from pathlib import Path
import csv
from tempfile import TemporaryDirectory
import unittest

from tools.核对猎聘交接 import FIELDS, TEMPLATE, check_file


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.src = Path(self.tmp.name) / 'sample.csv'
        self.case = {'平台':'猎聘', '采集日期':'2026-11-12', '公司简称':'样例',
                     '实际招聘主体':'样例主体', '平台职位ID':'DEMO-1', '职位标题':'演示职位',
                     '城市':'深圳', '薪资原文':'10-12K·14薪', '计薪单位':'月',
                     '起薪元':'10000', '顶薪元':'12000', '明确薪数':'14', '是否实习':'否'}

    def validate(self, *rows):
        with self.src.open('w', encoding='utf-8-sig', newline='') as f:
            w = csv.DictWriter(f, fieldnames=FIELDS)
            w.writeheader()
            w.writerows(rows)
        return check_file(self.src)

    def test_empty_template_is_not_an_ingested_platform(self):
        with TEMPLATE.open(encoding='utf-8-sig', newline='') as f:
            self.assertEqual(list(csv.reader(f)), [FIELDS])
        with self.assertRaisesRegex(ValueError, '没有数据'):
            check_file(TEMPLATE)

    def test_valid_and_withheld(self):
        z = self.validate(self.case, dict(self.case, 平台职位ID='TEST-2', 是否实习='待核',
                          计薪单位='面议', 起薪元='', 顶薪元='', 明确薪数='', 薪资原文='面议'))
        self.assertEqual(z, dict(day='2026-11-12', rows=2, interns=0, held=1, non_intern=1, posted=0))

    def test_rejects_other_source_private_values_wrong_pay_or_time(self):
        for patch in [{'平台':'智联招聘'}, {'平台':'BOSS直聘'}, {'来源链接':'https://www.zhipin.com/job_detail/x'},
                      {'来源链接':'https://www.liepin.com.example/job/1'}, {'实际招聘主体':'张先生'},
                      {'平台发布日期':'2026-11-13'}, {'明确薪数':'12'}, {'顶薪元':'5'},
                      {'顶薪元':'NaN'}, {'职位标题':'测试实习生'}, {'任职要求摘编':'=1+1'}]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                self.validate(dict(self.case, **patch))

    def test_dedup_and_single_day(self):
        for patch in [{}, {'平台职位ID':'DEMO-2','采集日期':'2026-11-14'}]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                self.validate(self.case, dict(self.case, **patch))
