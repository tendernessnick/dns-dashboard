# -*- coding: utf-8 -*-
"""资讯译题与完整日期证据的离线回归测试。"""
import datetime as dt
import importlib.util
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT_DIR = Path(__file__).resolve().parents[1] / '看板数据固化' / '采集脚本'
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import _news_common as news_common  # noqa: E402
import _news_translation as translation  # noqa: E402
import _data_contract as data_contract  # noqa: E402
import collect_M013_P15_地缘政治 as geopolitics  # noqa: E402
import collect_M014_P16_议息日历 as calendar  # noqa: E402
import collect_M102_P91_我爱音频网评测 as headphones  # noqa: E402
import collect_M068_P96_四家互动易问答 as investor_qa  # noqa: E402


BUILDER_MODULE = Path(__file__).resolve().parents[1] / '看板' / '生成数据.py'
_spec = importlib.util.spec_from_file_location('dashboard_data_builder_for_news_test', BUILDER_MODULE)
dashboard_builder = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dashboard_builder)


class NewsTranslationQualityTests(unittest.TestCase):
    def test_fed_xml_bom_decodes_before_parsing(self):
        raw = '<?xml version="1.0" encoding="utf-8" ?><rss><channel>美联储</channel></rss>'.encode('utf-8-sig')
        with patch.object(calendar.common, 'http_get', side_effect=lambda url, **kw: raw.decode(kw['encoding'])):
            decoded = calendar._get(calendar.NEWS_FEEDS['P16'][1])
            self.assertTrue(decoded.startswith('<?xml'))
            self.assertEqual(calendar.ET.fromstring(decoded).findtext('channel'), '美联储')

    def test_world_feed_requires_geopolitical_topic(self):
        for title in ('Modi’s mega trade deals could turn India into an export powerhouse',
                      'Congress passes bill banning Chinese vehicles in U.S.',
                      'TikTok fined by EU over app design', 'Blockade in the Strait of Hormuz'):
            self.assertTrue(geopolitics.is_geopolitics(title))
        for title in ('Japan raises rates', 'Micron beats on earnings', 'Stocks making the biggest moves',
                      'World Cup to air on Netflix in the U.S.', 'Military oversight chairman sold SpaceX stake'):
            self.assertFalse(geopolitics.is_geopolitics(title))

    def test_qa_keeps_complete_reply_and_beijing_day(self):
        stamp = dt.datetime(2025, 12, 31, 22, tzinfo=dt.timezone.utc)
        row = {'pubDate': int(stamp.timestamp() * 1000), 'indexId': '123', 'stockCode': '300866',
               'mainContent': '请问经营情况如何？', 'attachedContent': '测试回答' * 40 + '详见年报。'}
        with tempfile.TemporaryDirectory() as tmp, patch.object(news_common, 'NEWS_DIR', tmp), \
                patch.object(investor_qa, 'fetch_qa', return_value=[dict(row, pubDate='坏日期'), row, row]):
            investor_qa.run_one('安克')
            items = json.loads(next(Path(tmp).glob('irm-*.json')).read_text(encoding='utf-8'))['items']
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['iso'], '2026-01-01')
        self.assertTrue(items[0]['title'].endswith('详见年报。'))

    def test_calendar_requires_evidence_across_new_year(self):
        entries = [{'date': '12-31'}, {'date': '12-31', 'iso': '2025-12-31'}, {'date': '2026-12-31'}]
        with patch.object(calendar, 'TODAY', dt.date(2026, 1, 2)):
            self.assertEqual(calendar._recent(entries), [entries[1]])

    def test_feed_date_requires_complete_iso_evidence(self):
        builder = object.__new__(dashboard_builder._Builder)
        builder.contract = data_contract
        builder.TITLE_CACHE = {}
        builder.resolve_cached_title = translation.resolve_cached_title
        builder.normalize_title = translation.normalize_title
        old = {'title': '中文标题', 'date': '12-04'}
        self.assertNotIn('iso', builder.display_news_item(old))
        self.assertNotIn('iso', builder.display_news_item(dict(old, iso='not-a-date')))
        full = builder.display_news_item(dict(old, iso='2026-12-04', published_at='2026-12-03'), '示例来源')
        self.assertEqual(full['iso'], '2026-12-04')
        self.assertEqual(full['source'], '示例来源')
        stamp = builder.display_news_item(dict(old, published_at='2026-12-03T23:50:00Z'))
        self.assertEqual(stamp['iso'], '2026-12-04')
        self.assertEqual(old, {'title': '中文标题', 'date': '12-04'})

    def test_preserve_old_snapshot_on_invalid_or_stale_response(self):
        now = dt.datetime.now(dt.timezone.utc)
        with tempfile.TemporaryDirectory() as tmp, patch.object(news_common, 'NEWS_DIR', tmp):
            path = Path(tmp, 'test.json')
            path.write_bytes(b'{}')
            for items in ([], [(now, '中文原题', 'bad')], [(now - dt.timedelta(days=10), '旧题', 'https://example.test/')]):
                with self.assertRaises(ValueError):
                    news_common.save_news('test.json', 'test', items)
                self.assertEqual(path.read_bytes(), b'{}')

    def test_reject_changed_rate_meaning_and_corrupt_tokens(self):
        source = 'Central bank hikes rates by a sharper-than-expected 50 basis points'
        for zh in ('央行加息幅度高于预期50个基点', '央行加息50 basis points', '央行加息50个基点�', '央行加息50个基点ZXQAAZXQ'):
            result = translation.review_translation(source, zh)
            self.assertEqual(result['status'], 'needs_review')
            self.assertEqual(result['title_zh'], '')
        self.assertEqual(translation.review_translation('Hearing Dec. 10', '听证会定于12月10日')['status'], 'translated')
        self.assertEqual(translation.review_translation('UK holds rates', '英国维持利率不变')['status'], 'translated')
        self.assertEqual(translation.review_translation('UK holds rates', '美国维持利率不变')['status'], 'needs_review')

    def test_protected_quantities_restore_chinese_units_and_boundaries(self):
        for title, expected in [('89 million jobs', '8900万'), ('50 basis points', '50个基点'),
                                ('0.5 percentage points', '0.5个百分点'), ('2.2 percent', '2.2%')]:
            protected = translation.protect_title(title)
            token, display = protected.tokens[0]
            self.assertEqual(display, expected)
            self.assertEqual(translation.restore_tokens(token + token, protected)[0], '')
        self.assertTrue(translation.protect_title('89 million jobs').request_text.endswith(' jobs'))

    def test_cache_hash_mismatch_cannot_leak_into_legacy_result(self):
        entry = translation.review_translation('Other company', '其他公司')
        result = translation.resolve_cached_title('My company', cache={'entries': {'My company': entry}})
        self.assertEqual(result['title_zh'], '')

    def test_article_text_removes_control_characters(self):
        source = '<div class="content-wrapper"><p>移动电源\x05充电测试\u200b。</p></div>'
        self.assertEqual(news_common.extract_ctw_article(source)[3], ['移动电源充电测试。'])

    def test_source_date_excludes_body_and_collection_day(self):
        html = '<title>评测｜耳机 - 我爱音频网</title><article><p>上市时间 2026-10-30</p></article>'
        self.assertEqual(headphones._extract_article(html)[1], '')
        dated = html + '{"time":"2026-11-16 18:57:30","title":"评测｜耳机"}'
        self.assertEqual(headphones._extract_article(dated)[:2], ('评测｜耳机', '2026-11-16'))
        self.assertEqual(headphones._extract_article(dated.replace('11-16', '02-31'))[1], '')

    def test_quality_rejects_untranslated_quantity_words(self):
        source = 'Global economy to add 89 million net new jobs by 2032 — but worker skills gap looms'
        result = translation.review_translation(
            source, '全球经济将在2032前新增89 million个工作岗位——但技能缺口问题迫在眉睫'
        )
        self.assertEqual(result['status'], 'needs_review')
        self.assertIn('untranslated_common_word', result['issues'])

    def test_curated_quantity_translation_preserves_facts(self):
        cases = {
            'Global economy to add 89 million net new jobs by 2032 — but worker skills gap looms':
                '到2032年，全球预计净增8900万个就业岗位，劳动者技能缺口日益凸显',
            'India’s central bank hikes rates by a sharper-than-expected 50 basis points as inflation risks rise':
                '通胀风险上升，印度央行加息50个基点，幅度超出预期',
        }
        for source, candidate in cases.items():
            result = translation.review_translation(source, candidate, provider='manual_curated')
            self.assertEqual(result['status'], 'translated', result)
            self.assertEqual(result['issues'], [])


    def test_offline_save_news_deduplicates_and_retains_existing_translation(self):
        now = dt.datetime.now(dt.timezone.utc)
        item_dt = now - dt.timedelta(hours=1)
        previous = {'title': 'Example title', 'title_zh': '示例标题', 'url': 'https://example.test/a'}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, '测试资讯.json')
            path.write_text(json.dumps({'items': [previous]}), encoding='utf-8')
            with patch.object(news_common, 'NEWS_DIR', tmp), \
                 patch.object(news_common, '_TCACHE_FILE', str(Path(tmp) / '翻译缓存.json')), \
                 patch.dict(os.environ, DNS_NEWS_OFFLINE_TRANSLATION='1'), \
                 patch.object(news_common, '_provider_response') as provider:
                count = news_common.save_news('测试资讯.json', 'test', [
                    (item_dt, 'Example title', previous['url']),
                    (item_dt, 'EXAMPLE title', 'https://example.test/b'),
                    (item_dt, 'Another title', previous['url'] + '#test')])
                self.assertEqual(news_common.translate_title('Unseen title', {}), '')
                provider.assert_not_called()
                self.assertFalse((Path(tmp) / '翻译缓存.json').exists())
            self.assertEqual(count, 1)
            data = json.loads((Path(tmp) / '测试资讯.json').read_text(encoding='utf-8'))
        item = data['items'][0]
        self.assertEqual(item['title_zh'], '示例标题')
        self.assertEqual(item['date'], item['iso'][5:])
        self.assertEqual(len(item['iso']), 10)
        self.assertTrue(item['iso'].startswith(str(item_dt.astimezone(dt.timezone(dt.timedelta(hours=8))).year)))
