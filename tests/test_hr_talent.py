"""Wave 9 HR v1 专项。冻结交接批次，组装和负例都在临时目录，绝不构建 staging。"""
import base64
import csv
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_pipeline as pipeline
from 看板 import hr_talent_contract as hr

DAY = '2026-12-26'
REL = Path('同业招聘信息搜集/标准汇总') / DAY
BATCH = ROOT / REL
NINE = Path('数据复核/同业招聘_20261226_非实习标准汇总.csv')
SOURCE = BATCH / '深度分析' / hr.FILE
DIGEST = '71d2fb1eb2fad41664ae8fb0c03c8eb556c706d5e0b4270c3ba2944eaccedf13'


def cards_fixture():
    """从复核表单独构造，模拟生成器省略全空技术列的行为，不依赖当前 active。"""
    data = {'_freshness': {}, '_analytics': {'version': 1}}
    with (BATCH / NINE).open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            pid = hr.COMPANIES[row['公司']]
            cols = [k for k in hr.CARD_FIELDS if row[k]]
            data[pid] = {'cols': cols, 'rows': [[row['数据日期'], *(float(row[k]) for k in cols)]]}
            data['_freshness'][pid] = {'period_date': DAY, 'freshness_status': 'fresh', 'retained_previous': False}
    return data


def isolated_board(root):
    # 明确列出输入。没有复制整个采集目录、前端在写的文件、发布目录或历史缓存。
    board, fixed = root / '看板', root / '看板数据固化'
    board.mkdir()
    (fixed / '采集脚本').mkdir(parents=True)
    pages = json.loads((ROOT / '看板/页面.json').read_text('utf-8-sig'))['页面']
    names = ['页面.json', '页面配置.py', '看板骨架.html', '生成看板.py', '打包单文件.py',
             'hr_talent_contract.py', '_style.css', '_workspace.css', '_pagination.css',
             '_navigation.css', '_market.css', '_editorial.css', '_components.css',
             '分析配置/专题模块.json', '品牌/dns-logo.png', *(p['布局'] for p in pages)]
    for name in names:
        (board / name).parent.mkdir(exist_ok=True)
        shutil.copyfile(ROOT / '看板' / name, board / name)
    for name in ('模块', '渲染器'):
        shutil.copytree(ROOT / '看板' / name, board / name)
    for name in ('模块编号映射.csv', '词条注册表.csv', '溯源表.csv',
                 '采集脚本/_module_catalog.py', '采集脚本/_data_contract.py'):
        shutil.copyfile(ROOT / '看板数据固化' / name, fixed / name)
    return board, pages


def execute(board, name):
    result = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(board / name)], cwd=board,
                            capture_output=True, encoding='utf8', timeout=45)
    if result.returncode:
        raise AssertionError(result.stderr[-1200:])


class TalentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.blob = SOURCE.read_bytes()
        cls.doc, cls.cards = hr.load_profile(cls.blob)

    def test_reference_and_detailed_reconciliation(self):
        self.assertEqual(hr.sha(self.blob), DIGEST)
        self.assertEqual(hr.inline_json(self.doc).encode(), self.blob)
        self.assertEqual(self.doc['ruleVersion'], '1.0.1')
        self.assertEqual([self.doc['totals'][k] for k in ('n', 'monthly', 'hourly', 'campus', 'annual', 'unmarked')],
                         [1935, 1931, 4, 49, 1623, 308])
        self.assertEqual([len(self.doc[k]) for k in ('companies', 'profiles', 'archetypes')], [5, 239, 30])
        matrix = self.doc['aggregate']['techMatrix']
        self.assertEqual([sum(x[-1] for x in matrix if x[1] == i) for i in (1, 2, 3)], [805, 83, 83])
        self.assertEqual(len(matrix), 140)
        self.assertTrue(any('WiFi//OTA' in x for x in self.doc['dicts']['title']))

    def test_json_strictness_and_script_escape(self):
        sample = {'raw': '</ScRiPt><img onerror=alert(1)>\u2028\u2029'}
        encoded = hr.inline_json(sample)
        self.assertNotRegex(encoded, '[<>\u2028\u2029]')
        self.assertEqual(json.loads(encoded), sample)
        for val in (b'NaN', b'Infinity', b'-Infinity', b'1e999', b'true'):
            with self.subTest(val=val), self.assertRaises(ValueError):
                hr.load_profile(self.blob.replace(b'"n":1935', b'"n":' + val, 1))
        for bad in [b'{"pii":false,' + self.blob[1:], b' ' * 500001, b'not json', b'[]']:
            with self.assertRaises(ValueError):
                hr.load_profile(bad)

    def test_rejects_private_fields_links_and_interns(self):
        for unsafe in ('https://invalid.example/path', 'www.invalid.com', '//host.example/x',
                       'mailto:hr@example.org', '联系人 13900000000', '实习生', 'Firmware Intern'):
            doc = json.loads(self.blob)
            doc['dicts']['title'][0] = unsafe
            with self.subTest(unsafe=unsafe), self.assertRaises(ValueError):
                hr.load_profile(hr.inline_json(doc).encode())
        doc = json.loads(self.blob)
        doc['companies'][0]['recruiterName'] = 'test'
        with self.assertRaises(ValueError):
            hr.load_profile(hr.inline_json(doc).encode())

    def test_rejects_mutations(self):
        cases = [
            ('schemaVersion', '2.0.0'), ('totals.annual', 1935), ('all.monthly', 1935),
            ('records.0.0', 2), ('records.0.2', -1), ('records.0.10', 3),
            ('records.0.20', 7), ('records.0.17', 300), ('records.0.7', 1),
            ('companies.0.officialTech', 805), ('companies.2.officialTech', 80),
            ('profiles.1.n', 0), ('archetypes.0.n', 1), ('titleTerms.0.0', 9999),
            ('aggregate.techMatrix.0.4', 123), ('aggregate.city.0.2', 1000), ('pii', True)]
        for path, value in cases:
            doc = json.loads(self.blob)
            obj = doc
            *keys, last = path.split('.')
            for k in keys:
                obj = obj[int(k) if k.isdigit() else k]
            obj[int(last) if last.isdigit() else last] = value
            with self.subTest(path=path), self.assertRaises(ValueError):
                hr.load_profile(hr.inline_json(doc).encode())

    def test_exact_cells_not_just_total(self):
        doc = json.loads(self.blob)
        cells = doc['aggregate']['techMatrix']
        cells[0][-1] -= 1
        cells[1][-1] += 1
        with self.assertRaisesRegex(ValueError, 'techMatrix'):
            hr.load_profile(hr.inline_json(doc).encode())

    def test_card_join_by_column_name(self):
        data = cards_fixture()
        for pid in ('P266', 'P267', 'P268'):
            self.assertNotIn('研发技术岗数', data[pid]['cols'])
            self.assertIsNone(self.cards[pid][1])
            row = data[pid]['rows'][0]
            data[pid]['cols'][1:] = data[pid]['cols'][:0:-1]
            row[2:] = row[:1:-1]
        hr.check_cards(data, DAY, self.cards)
        for pid, field, value in [('P266', '研发技术岗数', 0), ('P267', '研发技术岗数', 1),
                                  ('P268', '起薪均值K', 123), ('P83', '研发技术岗数', 553),
                                  ('P269', '高薪岗占比%', 70), ('P269', '在招职位数', 635)]:
            sample = cards_fixture()
            series = sample[pid]
            if field not in series['cols']:
                series['cols'].append(field)
                series['rows'][0].append(None)
            series['rows'][0][1 + series['cols'].index(field)] = value
            with self.subTest(pid=pid, field=field), self.assertRaises(ValueError):
                hr.check_cards(sample, DAY, self.cards)

    def test_partial_mixed_retained_missing_and_previous_batches(self):
        with tempfile.TemporaryDirectory() as t:
            board = Path(t)
            data = cards_fixture()
            self.assertEqual(hr.stage(board, board, data)['reason'], 'no_matching_batch')
            data['_freshness']['P83']['retained_previous'] = True
            self.assertEqual(hr.stage(ROOT, board, data)['reason'], 'retained_or_not_fresh')
            data = cards_fixture()
            data['_freshness']['P83']['period_date'] = data['P83']['rows'][0][0] = '2026-12-25'
            self.assertEqual(hr.stage(ROOT, board, data)['reason'], 'mixed_dates')
            with self.assertRaises(ValueError):
                hr.check_cards(data, DAY, self.cards)
            del data['P83']
            self.assertEqual(hr.stage(ROOT, board, data)['reason'], 'missing_company')
            self.assertFalse((board / '分析配置' / hr.FILE).exists())

    def test_fail_closed_on_changed_sources_and_duplicate_staging(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            for file in (Path('深度分析') / hr.FILE, Path('深度分析/自检结果.json'), NINE,
                         Path('manifest_20261226.json'), Path('同业招聘_20261226_非实习明细.csv')):
                dest = root / REL / file
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(BATCH / file, dest)
            target = root / 'work'
            source = root / REL / NINE
            original = source.read_bytes()
            source.write_bytes(original + b' ')
            with self.assertRaises(ValueError):
                hr.stage(root, target, cards_fixture())
            self.assertFalse((target / '分析配置' / hr.FILE).exists())
            source.write_bytes(original)
            hr.stage(root, target, cards_fixture())
            with self.assertRaises(ValueError):
                hr.stage(root, target, cards_fixture())
            self.assertEqual((target / '分析配置' / hr.FILE).read_bytes(), self.blob)

    def test_isolated_assembly_and_offline_bundle(self):
        with tempfile.TemporaryDirectory(prefix='hr-pages-') as temp:
            board, pages = isolated_board(Path(temp))
            data = cards_fixture()
            js = ('const DDATA=' + json.dumps(data, ensure_ascii=False) +
                  ';\nDDATA._news={};\nvar TOPS={};\nvar REVIEWS={};\nvar CAL={};\n').encode()
            (board / 'data.js').write_bytes(js)
            execute(board, '生成看板.py')
            before = {p['ID']: (board / p['文件']).read_bytes() for p in pages}
            self.assertNotIn(hr.MOUNT.encode(), before['hr'])
            contract, receipt = pipeline._stage_hr_talent(ROOT, board, data)
            self.assertEqual(receipt['sha256'], DIGEST)
            execute(board, '生成看板.py')  # 无可选前端文件
            pipeline._check_hr_pages(board, pages, data, contract, receipt)
            self.assertEqual(receipt['status'], 'embedded')
            plain = (board / 'hr.html').read_text('utf8')
            self.assertEqual(plain.count('DDATA._hrTalent='), 1)
            self.assertEqual(plain.count('<script src="data.js">'), 1)
            with self.assertRaises(ValueError):
                hr.verify_page(plain.replace('"n":1935', '"n":1934', 1), data, DIGEST)
            # 仅隔离副本内的哨兵，避免读取并行编辑中的前端资源。
            (board / 'hr_talent.js').write_text('/*unit-hr-only-js*/', 'utf8')
            (board / '_hr_talent.css').write_text('/*unit-hr-only-css*/', 'utf8')
            execute(board, '生成看板.py')
            after = {p['ID']: (board / p['文件']).read_bytes() for p in pages}
            self.assertEqual([k for k in before if before[k] != after[k]], ['hr'])
            html = after['hr'].decode()
            self.assertLess(html.index('var PAGE_INFO='), html.index('unit-hr-only-js'))
            self.assertLess(html.index('DDATA._hrTalent='), html.index('unit-hr-only-js'))
            self.assertEqual(html.count('unit-hr-only-css'), 1)
            self.assertEqual((board / 'data.js').read_bytes(), js)
            execute(board, '打包单文件.py')
            offline = (board / '数据看板-单文件版.html').read_text('utf8')
            bundle = json.loads(re.search(r'id="dashboard-bundle">(.*?)</script>', offline, re.S)[1])
            self.assertEqual(base64.b64decode(bundle['data']), js)
            # 打包器和发行校验均按 UTF-8 文本读取页面，Windows 的 CRLF 被统一为 LF。
            embedded = {p['id']: hr.sha(base64.b64decode(p['html'], validate=True)) for p in bundle['pages']}
            self.assertEqual(embedded, {k: hr.sha(raw.replace(b'\r\n', b'\n')) for k, raw in after.items()})
            self.assertEqual(len(after), 5)


if __name__ == '__main__':
    unittest.main()
