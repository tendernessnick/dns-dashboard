"""PVC、PP 现货与期货分列。对转引价核对同站两张原表，不把它算作独立双源。"""
import csv
import datetime as dt
import io
from decimal import Decimal
from pathlib import Path

import common


HISTORY = 'https://pla365.com/data/history.csv'
BASIS = 'https://www.pla365.com/data/sf_basis.csv'
FUTURE = '期货主力元/吨'


def _read(text, columns):
    reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')), strict=True)
    if not columns <= set(reader.fieldnames or []) or len(set(reader.fieldnames)) != len(reader.fieldnames):
        raise ValueError('转引数据缺列或表头重复')
    for row in reader:
        if None in row or None in row.values():
            raise ValueError('转引数据行宽异常')
        yield row


def matching_prices(history, basis, product, as_of):
    """只接受近两周有完整报价的交易日。两表冲突、无对应值、周末和当日盘中记录不入库。"""
    if product not in ('pp', 'pvc'):
        raise ValueError('未登记的品种')
    ref = dt.date.fromisoformat(as_of)
    rates, matched, seen = {}, {}, set()
    for row in _read(history, {'date', 'pp', 'pvc'}):
        day = dt.date.fromisoformat(row['date'])
        if day in rates:
            raise ValueError('同日重复报价')
        rates[day] = row[product]
    for row in _read(basis, {'日期', '品种', '生意社品种基准价', '主力合约价', '基差(基准价-主力)'}):
        if row['品种'] != product:
            continue
        day = dt.date.fromisoformat(row['日期'])
        if day in seen:
            raise ValueError('期现对照重复')
        seen.add(day)
        if not 0 < (ref - day).days <= 14 or day.weekday() > 4 or not rates.get(day):
            continue
        spot, future, spread = [Decimal(row[key]) for key in ('生意社品种基准价', '主力合约价', '基差(基准价-主力)')]
        if not all(value.is_finite() for value in (spot, future, spread)) or min(spot, future) <= 0:
            raise ValueError('转引数据不是有效报价')
        if spot == Decimal(rates[day]) and abs(spot - future - spread) <= Decimal('0.51'):
            matched[day.isoformat()] = str(spot)
    if not matched or (ref - dt.date.fromisoformat(max(matched))).days > 7:
        raise ValueError('近七天无可核对的同日生意社转引价')
    return matched


def _public_table(url):
    # 两个站点入口提供同一份 CSV。即使请求成功，也必须在下游核对表头、日期和品种。
    alternate = url.replace('://www.', '://') if '://www.' in url else url.replace('://', '://www.')
    for address in (url, alternate):
        try:
            return common.http_get(address, encoding='utf-8-sig', timeout=(5, 10), retries=0)
        except (RuntimeError, OSError):
            if address == alternate:
                raise


def refresh(module, product):
    path = Path(module['CSV_PATH'])
    existing, previous = {}, None
    if path.is_file():
        with path.open(encoding='utf-8-sig', newline='') as stream:
            reader = csv.DictReader(stream, strict=True)
            previous = reader.fieldnames
            if previous not in (module['COLUMNS'], module['OLD_COLUMNS']):
                raise ValueError('现货表头发生变化')
            for row in reader:
                if row['数据日期'] in existing or None in row or None in row.values():
                    raise ValueError('历史报价重复或列数错误')
                existing[row['数据日期']] = row
    latest = max((day for day, row in existing.items() if row.get('数值')), default='')
    prices, source = {}, '生意社'
    try:
        html = common.http_get(module['URL'], timeout=(5, 10), retries=0)
        day, rate = module['_spot'](html)
        if day and rate and latest <= day <= common.TODAY and (
                dt.date.fromisoformat(common.TODAY) - dt.date.fromisoformat(day)).days <= 7:
            prices[day] = rate
    except (RuntimeError, ValueError, OSError):
        pass
    if not prices:
        source = '塑价365 转引生意社'
        prices = matching_prices(_public_table(HISTORY), _public_table(BASIS), product, common.TODAY)
    if max(prices) < latest:
        raise ValueError('现货数据早于上次观测')
    series, future_source, _ = module['_futures_kline']()
    if not series:
        raise ValueError('期货日线为空')
    incoming = {}

    def get_row(day):
        if day not in incoming:
            incoming[day] = {col: existing.get(day, {}).get(col, '') for col in module['COLUMNS']}
            incoming[day].update(数据日期=day, 单位='元/吨')
        return incoming[day]

    for day, value in series:
        if day > common.TODAY or existing.get(day, {}).get(FUTURE):
            continue
        row = get_row(day)
        row[FUTURE] = value
        if not row.get('数值'):
            row.update(数据来源=future_source, 备注=module['FUT_NAME'] + '收盘')
    for day, value in sorted(prices.items()):
        if not module['SPOT_RANGE'][0] <= float(value) <= module['SPOT_RANGE'][1]:
            raise ValueError('现货基准价量级异常')
        prior = existing.get(day, {}).get('数值')
        if prior:
            if day == max(prices) and Decimal(prior) != Decimal(value):
                raise ValueError('最新转引价与已保存现货不同，需核查')
            continue
        row = get_row(day)
        futures = existing.get(day, {}).get('数据来源') or future_source
        note = module['SPOT_NOTE'] + ('。历史表与期现表同日价格一致。' if source.startswith('塑价') else '。')
        if row.get(FUTURE):
            note += '期货主连来自' + futures + '。'
        row.update(数值=value, 数据来源=source, 备注=note)
    if incoming:
        common.save_batch(str(path), list(incoming.values()), module['COLUMNS'], previous_columns=previous)
    return '成功', f'{max(prices)} {source} {prices[max(prices)]} 元/吨。期货主连 {future_source}，独立核验。'
