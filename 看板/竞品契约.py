"""竞品销售静态数据的离线构建门禁。商品的金额和价格均用百分之一原始单位记录。"""
import datetime as dt
import json
import re
from pathlib import Path

ASIN = re.compile(r'[A-Z0-9]{10}')
OWN = {'novoo', 'wie'}


def require(ok, reason):
    if not ok:
        raise ValueError('竞品销售 / ' + reason)


def positive(x):
    return type(x) is int and 0 < x < 2**53


def brand_key(name):
    return ' '.join(name.split()).casefold()


def validate_rivals(d, market):
    require(set(d) == {'schema', 'asOf', 'source', 'nodes', 'books'} and d['schema'] == 1
            and d['asOf'] == market['asOf'] and d['source'] == 'Sorftime', '版本或批次无效')
    current = {(r['site'], r['sub']): r for r in market['nodes']}
    books = {r['file']: r for r in d['books']}
    require(len(books) == len(d['books']) == 5, '缺少品类清洗表')
    for name, book in books.items():
        require(set(book) == {'file', 'date', 'sha256', 'sheet', 'rows', 'nodes'}
                and re.fullmatch(r'[^\\/:<>?*"|]+\.xlsx', name) and re.fullmatch('[a-f0-9]{64}', book['sha256'])
                and book['sheet'] == '去除无关品类后数据' and positive(book['rows'])
                and dt.date.fromisoformat(book['date']) < dt.date.fromisoformat(d['asOf']), '历史表索引无效')
    seen, ids, chapters = set(), set(), set()
    for n in d['nodes']:
        key = n['site'], n['sub']
        reference = current.get(key)
        archive = n.get('archived', False)
        label = '/'.join(key)
        require(set(n) <= {'site', 'id', 'sub', 'group', 'label', 'date', 'rows', 'ext', 'audit', 'pages',
                           'archived', 'previous', 'book', 'ranked'} and re.fullmatch('[0-9]+', n['id'])
                and key not in seen and (n['site'], n['id']) not in ids and n['group'] in market['groups'],
                label + ' 类目重复或不符')
        seen.add(key)
        ids.add((n['site'], n['id']))
        book = books.get(n.get('book'))
        if archive or n.get('previous'):
            require(n['site'] == 'US' and book and n['id'] in book['nodes'].values()
                    and book['date'] == (n['date'] if archive else n['previous']), label + ' 历史定位不符')
            chapters.add(n['id'])
        a = n['audit']
        if archive:
            require(not reference and n['date'] < d['asOf'] and not n['ext'] and not n['ranked'] and 'previous' not in n, label + ' 跨批覆盖')
        else:
            require(reference and all(n[k] == reference[k] for k in ('id', 'label', 'group'))
                    and n['date'] == d['asOf'] and n['pages'] == reference['pages']['readPages'], label + ' 快照错位')
            ranked = n['ranked']
            require(len({brand_key(b) for b,_,_ in ranked})==len(ranked)
                    and all(b and positive(v) and positive(k) for b,v,k in ranked)
                    and [r[1] for r in ranked]==sorted((r[1] for r in ranked), reverse=True)
                    and sum(r[1] for r in ranked)<=reference['top']['volume'], label+' 品牌榜单不符')
            for row in reference['top']['top']:
                if row['volume'] and brand_key(row['name']) not in ('generic','ノーブランド品'):
                    require(any(brand_key(b)==brand_key(row['name']) and v==row['volume'] for b,v,_ in ranked),label+' 榜单头部不一致')
            require(all(a.get(k, 0) == (reference['sample'].get(k) or 0) for k in ('eligible', 'volume', 'parents', 'missing', 'held'))
                    and a['asin'] == reference['pages']['uniqueAsin']
                    and a['raw'] == a['asin'] + reference['pages']['duplicateAsin'], label + ' 分页汇总不符')
        parents, asins, brands = set(), set(), set()
        for r in n['rows']:
            require(type(r) is list and len(r) == 11, label + ' 商品格式异常')
            asin, parent, brand, title, units, amount, price, date, pos, prev, why = r
            require(ASIN.fullmatch(asin) and (not parent or ASIN.fullmatch(parent)) and asin not in asins
                    and (parent or asin) not in parents, label + ' 商品或父体重复')
            asins.add(asin)
            parents.add(parent or asin)
            require(isinstance(brand, str) and brand.strip() and len(brand) <= 200 and isinstance(title, str)
                    and len(title) <= 360 and positive(units) and (price is None or positive(price))
                    and (positive(amount) and why == '' or amount is None and why in ('缺额', '负码', '金额存疑', '版本冲突')),
                    label + ' 商品数值或字段错误 ' + asin)
            brands.add(brand_key(brand))
            require(not date or '1995-01-01' <= dt.date.fromisoformat(date).isoformat() <= n['date'], label + ' 上架日期无效')
            require(positive(pos) and (2 <= pos <= book['rows'] + 1 if archive else pos <= n['pages']), label + ' 来源位置不符')
            if prev is not None:
                require('previous' in n and len(prev) == 4 and positive(prev[0])
                        and all(v is None or positive(v) for v in prev[1:3])
                        and positive(prev[3]) and 2 <= prev[3] <= book['rows'] + 1, label + ' 同款快照错位')
        require(len(asins) == a['shown'] == a.get('eligible', 0) - a.get('unattributed', 0)
                and a['parents'] == sum(a.get(j, 0) for j in ('eligible', 'missing', 'held'))
                and a.get('volume', 0) == sum(r[4] for r in n['rows']) + a.get('unattributedVolume', 0)
                and len(brands) == a['brands'] and len(brands - OWN) == a['rivalBrands']
                and sum(bool(r[9]) for r in n['rows']) == a.get('matched', 0)
                and sum(bool(r[5]) for r in n['rows']) == a['withAmount']
                and all(sum(r[10] == reason for r in n['rows']) == a.get(reason, 0)
                        for reason in ('缺额', '负码', '金额存疑', '版本冲突')), label + ' 汇总不闭合')
        for b, v, money, count in n['ext']:
            require(reference and reference['extended'] and b and positive(v) and (money is None or positive(money))
                    and positive(count) and v <= reference['extended']['volume'], label + ' 扩展品牌报告错位')
    require(set(current) <= seen and chapters == {k for book in books.values() for k in book['nodes'].values()}
            and len(chapters) == 24, '遗漏站点或历史节点')
    return d


def load_rivals(base):
    folder = Path(base) / '经营分析/资料'
    src = folder / '竞品销售.json'
    require(src.is_file() and src.resolve() == src.absolute() and 0 < src.stat().st_size <= 24_000_000, '文件缺失或大小异常')
    raw = src.read_text(encoding='utf8')
    require(not re.search(r'(?i)api[_-]?key\s*["=:]|bearer\s+[a-z0-9]{12}|[?&](?:key|token)=|file://|[a-z]:\\(?:users|personal|个人资料)', raw), '载荷含本机路径或凭据')
    return validate_rivals(json.loads(raw), json.loads((folder / '海外渠道.json').read_bytes()))
