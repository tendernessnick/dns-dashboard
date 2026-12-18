"""来源与数值校验的离线样本。只使用临时目录和已有本地文件。"""
import csv
import datetime as dt
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / '看板数据固化'
sys.path[:0] = [str(ROOT), str(DATA / '采集脚本')]
import _amazon_common as amazon
import _annual_report_customers as annual
import _phone_topics as topics
import _plastic_prices as prices
import common
import collect_M011_P07_电子制造业增加值 as industry
import collect_M033_P49_手机品牌份额 as phones
import collect_M039_P48_平板 as tablets
import collect_M052_P72_价格带结构 as bands
import collect_M068_P96_四家互动易问答 as qa
import run_pipeline as pipeline


class SourceRulesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for patcher in (mock.patch.object(common, 'TODAY', '2026-12-18'),
                        mock.patch('requests.sessions.Session.request', side_effect=AssertionError('禁止联网'))):
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_official_industry_two_month_report_preserves_monthly_gap(self):
        html = ('<title>2026年1—2月份规模以上工业增加值</title><table>'
                '<tr><th>行业</th><th>1—2月</th></tr>'
                '<tr><td>计算机、通信和其他电子设备制造业</td><td>…</td><td>11.1</td></tr></table>')
        item = industry.parse_article(html, (2026, 2), 'https://www.stats.gov.cn/sj/zxfb/fixture.html')
        self.assertIsNone(item['当月同比%'])
        self.assertEqual(item['累计同比%'], 11.1)
        self.assertEqual(item['数据日期'], '2026-02-28')
        with self.assertRaises(ValueError):
            industry.parse_article(html, (2026, 3), '')
        with self.assertRaises(ValueError):
            industry.parse_article(html.replace('<td>…', '<td>7'), (2026, 2), '')
        self.assertEqual(industry.articles('<a href="https://example.org/sj/zxfb/x.html">2026年3月规模以上工业增加值</a>'), {})

    def test_tablets_use_matching_quarters_and_units(self):
        table = ('<table><caption>Worldwide shipments by product, 2025Q3 to 2026Q3 (units)</caption>'
                 '<thead><tr><th>Quarter</th><th>Slate Tablet</th><th>Detachable Tablet</th></tr></thead>'
                 '<tbody><tr><td>2025Q3</td><td>16,338,940</td><td>21,765,681</td></tr>'
                 '<tr><td>2026Q3</td><td>12,955,381</td><td>18,055,012</td></tr></tbody></table>')
        result = tablets.parse_product_table(table)
        self.assertEqual((result['数据日期'], result['出货量(百万台)'], result['同比%']), ('2026-09-30',31.01,-18.6))
        self.assertIn('可拆卸式 18055012', result['备注'])
        for invalid in [table.replace('Worldwide','Regional'), table.replace('(units)','(%)'), table+table,
                        table.replace('2025Q3','2025Q2'), table.replace('18,055,012','18.0%')]:
            with self.assertRaises(ValueError):
                tablets.parse_product_table(invalid)

    def test_market_share_no_cross_period_fill(self):
        rows = ''.join(f'<tr><td>{name}</td><td>{old}%</td><td>{cur}%</td></tr>'
                       for name,old,cur in zip(phones.BRANDS,[20,20,14,9,9,28],[22,21,12,8,10,28]))
        html = ('<h2>Global Smartphone Shipments Market Share</h2><table>'
                '<tr><th>Brand</th><th>Q2 2026</th><th>2026 Q3</th></tr>' + rows + '</table>')
        result = phones.parse_shares(html)
        self.assertEqual(result['数据日期'], '2026-09-30')
        self.assertEqual(sum(v for k,v in result.items() if k.endswith('%')),101)
        for invalid in [html.replace('21%', ''), html.replace('Global', 'China'),
                        html.replace('28%</td></tr>', '75%</td></tr>'), html.replace('2026 Q3', '2027 Q3')]:
            with self.assertRaises(ValueError):
                phones.parse_shares(invalid)

    def test_irm_code_question_id_and_full_reply(self):
        ts = int(dt.datetime(2026,11,12,tzinfo=dt.timezone.utc).timestamp()*1000)
        record = dict(stockCode='300793', pubDate=ts, mainContent='问题内容', indexId='112233',
                      attachedContent='完整答复'*140, attachedPubDate=ts+86400000)
        with mock.patch.object(qa._news_common, 'NEWS_DIR', str(self.root)):
            with mock.patch.object(qa, 'fetch_qa', return_value=[record, record, dict(record, indexId='')]):
                _, payload, _ = qa.prepare_snapshot('佳禾')
                item, = payload['items']
                self.assertIn(record['attachedContent'], item['title'])
                self.assertEqual(item['iso'], '2026-11-12')
                self.assertEqual(item['answer_iso'], '2026-11-13')
                self.assertTrue(item['url'].endswith('questionId=112233'))
            with mock.patch.object(qa, 'fetch_qa', return_value=[dict(record, stockCode='300866')]):
                with self.assertRaisesRegex(ValueError, '其他公司'):
                    qa.prepare_snapshot('佳禾')

    def test_phone_topics(self):
        self.assertTrue(topics.is_phone_launch('努比亚 Z90 手机渲染图曝光'))
        self.assertIn('待确认', topics.launch_label('手机渲染图曝光'))
        self.assertTrue(topics.is_phone_launch('小米 17 新配色开售'))
        for case in ['汽车新品发布','全球智能手机产量发布','手机旗舰店闭店','新品充电宝发布','手机系统更新正式上线']:
            self.assertFalse(topics.is_phone_launch(case))

    def test_amazon_category_currency_price_and_rank(self):
        node = '21209107011'
        html = '<title>Amazon: Best Cell Phone Cables &amp; Adapters</title>"currencyInfo":{"code":"USD"}'
        amazon.validate_market(html,node)
        for invalid in (html.replace('USD','CAD'), html.replace('USD',''), html.replace('Cables','Accessories'),
                        html + html.replace('USD','CNY')):
            with self.assertRaises(ValueError):
                amazon.validate_market(invalid,node)
        self.assertEqual(amazon.price_usd('<span class="a-offscreen">$9.99</span>'),9.99)
        self.assertIsNone(amazon.price_usd('<span class="a-offscreen">$999</span>'))
        self.assertIsNone(amazon.price_usd('推荐价 $4.99'))
        rows = {n:{'ASIN':f'A{n:09d}', '价格USD':(12 if n<=6 else None)} for n in range(1,9)}
        incomplete = {n:dict(row,价格USD=10) for n,row in rows.items() if n!=2}
        duplicate = {**rows, 5:rows[1]}
        response = mock.Mock(status_code=200, text=html)
        with mock.patch.object(amazon.SESSION, 'get', return_value=response), mock.patch.object(amazon.time,'sleep'):
            with mock.patch.object(amazon, 'parse_items', side_effect=[incomplete,duplicate,rows]):
                best, name, _ = amazon.fetch_best([(node,'线材')],top_n=8,tries=3)
                self.assertEqual((best,name),(rows,'线材'))
            for invalid in [incomplete, duplicate, {**incomplete,0:rows[2]}]:
                with mock.patch.object(amazon, 'parse_items', return_value=invalid):
                    self.assertFalse(amazon.fetch_best([(node,'线材')],top_n=8,tries=1)[0])

    def test_same_day_prices_use_priced_items(self):
        def fixture(name,key,day='2026-12-18',currency='USD'):
            path = self.root / name
            with path.open('w',encoding='utf-8-sig',newline='') as f:
                writer = csv.writer(f)
                writer.writerow(['数据日期','排名','ASIN','价格USD','数据来源'])
                for rank, amount in enumerate(['4.99','5','10','20','40','']*5,1):
                    writer.writerow([day,rank, f'A{rank:09d}',amount, f'Amazon US · {currency} · {key}'])
            return path
        cables = fixture('c.csv','21209107011')
        accessories = fixture('a.csv','2407761011')
        row = bands.calculate_row(cables,accessories)
        self.assertEqual(row['线材样本数'],25)
        self.assertEqual(row['充电_5-10美元%'],20)
        self.assertEqual(row['充电_40美元以上%'],20)
        for invalid in [fixture('b.csv','21209107011'),fixture('d.csv','2407761011',currency='CAD'),
                        fixture('e.csv','2407761011','2026-12-17')]:
            with self.assertRaises(ValueError):
                bands.calculate_row(cables,invalid)

    def test_plastic_mismatch_weekend_intraday_and_basis(self):
        history = 'date,pp,pvc\n' + ''.join(f'2026-12-{d},10000,5000\n' for d in (11,12,14,15,16,17,18))
        basis = ('日期,品种,生意社品种基准价,主力合约价,基差(基准价-主力)\n'
                 '2026-12-11,pvc,5010,5100,-90\n2026-12-12,pvc,5000,5100,-100\n'
                 '2026-12-14,pp,10000,9850,150\n2026-12-15,pvc,5000,5100,-90\n'
                 '2026-12-17,pvc,5000,5100,-100\n2026-12-18,pvc,5000,5100,-100\n')
        self.assertEqual(prices.matching_prices(history,basis,'pvc','2026-12-18'),{'2026-12-17':'5000'})
        for invalid in [basis.replace('2026-12-17','2026-12-13'),basis+'2026-12-17,pvc,5000,5100,-100\n']:
            with self.assertRaises(ValueError):
                prices.matching_prices(history,invalid,'pvc','2026-12-18')

    def test_partial_retention_only_for_reproducible_warnings(self):
        target = self.root / 'M026-测试-P32-样本.csv'
        target.write_text('数据日期,数值,期货主力元/吨\n2026-12-16,10116.67,9000\n2026-12-17,10433,9200\n',encoding='utf-8-sig')
        message = '数值=10116.67 超出疑写区间[10130.0,12280.0]'
        ref = {'最近':'2026-12-18 10:45','说明':message}
        def verify(path,record,rows,date,today):
            return [('SUSPECT',message)] if date=='2026-12-16' else []
        with mock.patch.object(common,'verify_row',side_effect=verify):
            self.assertEqual(pipeline._quote_suspects('P32',target,ref),{'数值':['2026-12-16']})
            for bad in [dict(ref,说明=''),dict(ref,说明=message[:-1]),dict(ref,说明='2026-12-17 '+message),
                        dict(ref,最近='2026-12-15'),dict(ref,最近='2026-12-30'),dict(ref,明细=['其他列']),
                        dict(ref,说明='无效'*80),dict(ref,最近='无日期')]:
                self.assertIsNone(pipeline._quote_suspects('P32',target,bad))
            self.assertIsNone(pipeline._quote_suspects('P31',target,ref))
        with mock.patch.object(common,'verify_row',return_value=[('SUSPECT',message)]):
            self.assertIsNone(pipeline._quote_suspects('P32',target,dict(ref,说明=message+'; '+message)))
            details = ['2026-12-16 '+message, '2026-12-17 '+message]
            replay = dict(ref,说明='; '.join(details),明细=details)
            self.assertEqual(pipeline._quote_suspects('P32',target,replay),{'数值':['2026-12-16','2026-12-17']})

    def test_partial_futures_keeps_valid_spot_and_prior_futures_dates(self):
        previous,now = self.root/'old', self.root/'new'
        for p in (previous, now):
            (p/'CSV数据').mkdir(parents=True)
        name = 'M025-测试-P31-样本.csv'
        header = '数据日期,数值,单位,期货主力元/吨,数据来源,备注\n'
        (previous/'CSV数据'/name).write_text(header+'2026-12-15,,元/吨,4950,原期货,收盘\n2026-12-16,4990,元/吨,5100,旧现货,原记录\n', encoding='utf-8-sig')
        target = now/'CSV数据'/name
        target.write_text(header+'2026-12-16,5018,元/吨,5200,新现货,现货。期货主连来自新浪财经。\n'
                          '2026-12-17,5107,元/吨,5300,新现货,现货。期货主连来自新浪财经。\n',encoding='utf-8-sig')
        reasons = [pipeline._reason('verification_deviation','P31',['期货主力元/吨'])]
        plans = pipeline.materialize_retention(previous,now,[{'P号':'P31'}],reasons,'prev','digest')
        items = pipeline._csv(target)[1]
        self.assertEqual([(r['数值'],r['期货主力元/吨']) for r in items],[('','4950'),('5018','5100'),('5107','')])
        self.assertEqual(items[0]['数据来源'],'原期货')
        self.assertEqual(items[-1]['数据来源'],'新现货')
        self.assertNotIn('期货主连来自',items[-1]['备注'])
        self.assertEqual(plans['P31']['retained_fields'],['期货主力元/吨'])
        self.assertTrue(plans['P31']['retained_futures'])

    def test_annual_pdf_replay_preserves_sha_page_amount_and_file(self):
        for pid, short in annual.PEER_CUSTOMER_MAP.items():
            company = annual.COMPANIES[short]['name']
            pdf = next((DATA/'源文件').rglob(company+'2025年报.pdf'))
            target = Path(annual.csv_path_for(pid))
            before = target.read_bytes()
            with target.open(encoding='utf-8-sig',newline='') as f:
                saved, = [item for item in csv.DictReader(f) if item['数据日期']=='2025-12-31']
            result = annual.ingest_pdf_to_csv(pid,pdf,dry_run=True)
            self.assertEqual(saved['原文SHA256'],hashlib.sha256(pdf.read_bytes()).hexdigest())
            self.assertTrue(saved['链接'].endswith('#page='+str(result['page'])))
            self.assertAlmostEqual(float(saved['前五大客户占比%']),result['share'])
            self.assertAlmostEqual(float(saved['金额(亿元)']),result['amount_yi'])
            self.assertEqual(target.read_bytes(),before)
        with self.assertRaisesRegex(ValueError,'发行人不匹配'):
            annual.parse_annual_report_pdf(next((DATA/'源文件').rglob('安克创新2025年报.pdf')),251)
