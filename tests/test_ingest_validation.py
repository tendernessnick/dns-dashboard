"""P0 import validator self-tests; fixtures only, no file/network writes."""
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / '看板数据固化/采集脚本'))
from _ingest_validation import validate_records

COLUMNS = ['数据日期', '数量', '占比%', '金额USD', '起薪均值K', '顶薪均值K', '币种', '数据来源', '备注']
SCHEMA = {'columns': COLUMNS, 'required': ['数据日期', '数量', '数据来源'],
          'numeric': ['数量', '占比%', '金额USD', '起薪均值K', '顶薪均值K'],
          'integer': ['数量'], 'nonnegative': ['数量', '金额USD'],
          'percent': ['占比%'], 'percent_scale': '0_100', 'currency': 'USD',
          'key_columns': ['数据日期'], 'missing_markers': [-1, '-1']}


def row(**changes):
    data = {'数据日期': '2026-11-30', '数量': 0, '占比%': 18.5, '金额USD': '$1,000',
            '起薪均值K': 20, '顶薪均值K': 30, '币种': 'USD', '数据来源': 'fictional fixture', '备注': ''}
    data.update(changes)
    return {'pid': 'P900', 'values': data, 'columns': COLUMNS[:],
            'source': {'file': 'fixture.csv', 'sheet': 'data', 'row': 2}}


class IngestValidationTests(unittest.TestCase):
    def setUp(self):
        self.registry = [{'P号': 'P900', '状态': '在板', '合理区间': '[拒]数量=0~100', 'ingest_schema': copy.deepcopy(SCHEMA)}]
        self.existing = {}

    def validate(self, rows, **kw):
        return validate_records(rows, kw.get('kind', 'fixture'), self.registry,
                                self.existing, '2026-12-05', kw.get('range_validator'))

    def codes(self, result):
        return {x['code'] for x in result['issues']}

    def test_accept_zero_and_numeric_currency_without_writes_or_mutation(self):
        records = [row()]; before = copy.deepcopy((records, self.registry, self.existing))
        result = self.validate(records)
        self.assertTrue(result['can_commit'])
        self.assertEqual(result['accepted_rows'][0]['values']['数量'], 0)
        self.assertEqual(result['accepted_rows'][0]['values']['金额USD'], 1000)
        self.assertEqual(result['counts']['committed_rows'], 0)
        self.assertEqual(before, (records, self.registry, self.existing))

    def test_nonfinite_values_booleans_and_invalid_text_rejected(self):
        for value in ['nan', 'inf', '-inf', float('nan'), float('inf'), True, 'oops']:
            with self.subTest(value=str(value)):
                self.assertEqual(self.validate([row(数量=value)])['counts']['rejected_rows'], 1)

    def test_strict_declared_and_existing_headers(self):
        for headers in [None, COLUMNS[:-1], COLUMNS + ['数量'], [''] + COLUMNS]:
            item = row();item['columns'] = headers
            self.assertIn('header_mismatch', self.codes(self.validate([item])))
        self.existing = {'P900': {'columns': ['wrong'], 'rows': []}}
        self.assertIn('existing_header_mismatch', self.codes(self.validate([row()])))

    def test_source_headers_extra_columns_and_unknown_targets(self):
        item = row();item['source_columns'] = COLUMNS + ['数量']
        self.assertIn('source_header_mismatch', self.codes(self.validate([item])))
        item = row();item['values']['extra'] = 1
        self.assertIn('unexpected_column', self.codes(self.validate([item])))
        item = row();item['pid'] = 'P999'
        self.assertIn('unknown_target', self.codes(self.validate([item])))

    def test_period_is_explicit_and_month_is_end_date(self):
        result = self.validate([row(数据日期='2026-11')])
        self.assertEqual(result['accepted_rows'][0]['values']['数据日期'], '2026-11-30')
        for value in ['', '2026-02-30', '2026/11/30', '2027-01-31']:
            with self.subTest(value=value):
                self.assertEqual(self.validate([row(数据日期=value)])['counts']['rejected_rows'], 1)

    def test_missing_marker_not_zero_and_required_missing_rejected(self):
        result = self.validate([row(**{'占比%': -1})])
        self.assertIsNone(result['accepted_rows'][0]['values']['占比%'])
        self.assertIn('missing_marker', self.codes(result))
        self.assertIn('required_value_missing', self.codes(self.validate([row(数量=-1)])))

    def test_percentage_scale_never_guessed(self):
        result = self.validate([row(**{'占比%': '18.5%'})])
        self.assertEqual(result['accepted_rows'][0]['values']['占比%'], 18.5)
        self.assertIn('percent_out_of_range', self.codes(self.validate([row(**{'占比%': 101})])))
        self.registry[0]['ingest_schema']['percent_scale'] = '0_1'
        result = self.validate([row(**{'占比%': 0.185})])
        self.assertEqual(result['accepted_rows'][0]['values']['占比%'], 18.5)
        self.assertIn('percent_scale_mismatch', self.codes(self.validate([row(**{'占比%': '18.5%'})])))

    def test_currency_must_match_and_symbols_cannot_disguise_currency(self):
        for changes in [{'币种': 'EUR'}, {'币种': ''}, {'金额USD': '€100'}, {'金额USD': '¥100'}]:
            result = self.validate([row(**changes)])
            self.assertEqual(result['counts']['rejected_rows'], 1)

    def test_business_bounds_and_integer_counts(self):
        for changes in [{'数量': '1.2'}, {'数量': -2}, {'起薪均值K': 35, '顶薪均值K': 30}]:
            self.assertEqual(self.validate([row(**changes)])['counts']['rejected_rows'], 1)

    def test_existing_and_batch_duplicates_are_accounted(self):
        a, b = row(), row();result = self.validate([a, b, row(数量=2)])
        self.assertEqual(result['counts'], {'input_rows': 3, 'accepted_rows': 1, 'rejected_rows': 1, 'skipped_rows': 1, 'committed_rows': 0})
        self.assertFalse(result['can_commit'])
        normalized = result['accepted_rows'][0]['values']
        self.existing = {'P900': {'columns': COLUMNS, 'rows': [normalized]}}
        self.assertEqual(self.validate([row()])['counts']['skipped_rows'], 1)

    def test_frozen_kind_and_all_frozen_pids_hard_rejected(self):
        for kind in ['sorftime', 'Sorftime电商大盘']:
            item = row();item['force'] = True
            self.assertIn('onboarding_not_approved', self.codes(self.validate([item], kind=kind)))
        for pid in ['P' + str(i) for i in range(275, 286)]:
            item = row();item.update(pid=pid, force=True)
            self.assertIn('onboarding_not_approved', self.codes(self.validate([item])))

    def test_recruitment_approved_schema_keeps_unknown_salary_empty(self):
        columns = ['数据日期', '公司', '在招职位数', '研发技术岗数', '起薪均值K', '顶薪均值K', '高薪岗占比%', '数据来源', '备注']
        item = {'pid': 'P83', 'columns': columns, 'source_columns': columns,
                'values': dict(zip(columns, ['2026-11-30', '安克创新', 17, '', '', '', '', 'fictional fixture', '虚构深圳卡片样本'])),
                'source': {'file': 'fictional.csv', 'row': 2}}
        self.registry.append({'P号': 'P83', '状态': '在板', '合理区间': ''})
        for kind in ('recruitment', '招聘', '同业招聘'):
            result = self.validate([item], kind=kind)
            self.assertTrue(result['can_commit'], result)
            self.assertEqual(result['counts']['accepted_rows'], 1)
            for field in columns[3:7]:
                self.assertIsNone(result['accepted_rows'][0]['values'][field])
        for changes in [{'在招职位数': -1}, {'在招职位数': 1.5}, {'研发技术岗数': 18},
                        {'起薪均值K': 30, '顶薪均值K': 20}, {'高薪岗占比%': 101},
                        {'数据来源': ''}, {'备注': ''}, {'公司': '未知虚构企业'}]:
            bad = copy.deepcopy(item);bad['values'].update(changes)
            with self.subTest(changes=changes):
                result = self.validate([bad], kind='recruitment')
                self.assertFalse(result['can_commit'], result)
                self.assertEqual(result['counts']['rejected_rows'], 1)

    def test_range_validator_is_shared_and_hard_bound_is_checked(self):
        calls = []
        def validator(pid, values, existing, period, as_of):
            calls.append((pid, period, as_of))
            return [('REJECT', 'fixture rejection')]
        result = self.validate([row()], range_validator=validator)
        self.assertEqual(len(calls), 1)
        self.assertIn('range_rejected', self.codes(result))
        self.assertIn('range_rejected', self.codes(self.validate([row(数量=101)])))

    def test_empty_rows_not_in_denominator_malformed_row_is_rejected(self):
        result = self.validate([None, {}, {'values': {'数量': ''}}, 'malformed', row()])
        self.assertEqual(result['counts']['input_rows'], 2)
        self.assertEqual(result['counts']['accepted_rows'], 1)
        self.assertEqual(result['counts']['rejected_rows'], 1)

    def test_callback_exception_rejects_without_leaking_details(self):
        def broken(*args):
            raise RuntimeError('secret fixture must not be exposed')
        result = self.validate([row()], range_validator=broken)
        self.assertIn('range_validator_failed', self.codes(result))
        self.assertFalse(result['can_commit'])
        self.assertNotIn('secret fixture', str(result))

    def test_units_and_source_locator_are_not_silently_discarded(self):
        self.assertIn('unexpected_percent_unit', self.codes(self.validate([row(数量='10%')])))
        self.assertIn('currency_mismatch', self.codes(self.validate([row(数量='$10')])))
        item = row();item['source'] = {}
        self.assertIn('source_locator_required', self.codes(self.validate([item])))

    def test_range_not_configured_is_info_not_claimed_pass(self):
        self.registry[0]['合理区间'] = ''
        result = self.validate([row()])
        self.assertTrue(result['can_commit'])
        self.assertIn('range_not_configured', self.codes(result))


if __name__ == '__main__':
    unittest.main()
