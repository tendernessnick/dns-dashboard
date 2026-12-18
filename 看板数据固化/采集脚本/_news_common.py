# -*- coding: utf-8 -*-
"""
资讯采集公共库：RSS拉取 → 近7天过滤 → 写JSON供生成看板.py注入
JSON格式：{"updated": ISO时间, "source": 名称, "items": [{"date":"MM-DD","title":..,"url":..}]}
"""
import json
import os
import re
import datetime
from pathlib import Path
from urllib.parse import urldefrag, urlsplit
from email.utils import parsedate_to_datetime

import common
import _news_translation as _translation
from _data_contract import news_day

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NEWS_DIR = os.path.join(BASE, '资讯数据')
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36')
DAYS = 7          # 只保留最近7天
MAX_ITEMS = 8


def _clean(s):
    import html as _h
    s = re.sub(r'<!\[CDATA\[|\]\]>', '', s or '')
    s = re.sub(r'<[^>]+>', '', s)
    return re.sub(r'\s+', ' ', _h.unescape(s)).strip()


def fetch_rss(url, referer=None):
    # v18.8：统一走common.http_get（trust_env=False防代理劫持+重试+超时元组），裸requests退役
    return common.http_get(url, referer=referer, encoding='utf-8-sig')


def parse_items(xml, keywords=None, exclude=None, _drop=None):
    """解析RSS的<item>，返回[(datetime_utc, title, url)]，已按keywords/exclude过滤。
    _drop: 传入list时，被关键词/排除词筛掉的(title,url)追加进去（B3弃用标题留痕用）。"""
    out = []
    for m in re.finditer(r'<item>(.*?)</item>', xml, re.S):
        blk = m.group(1)
        tm = re.search(r'<title>(.*?)</title>', blk, re.S)
        lm = re.search(r'<link>\s*(.*?)\s*</link>', blk, re.S)
        dm = re.search(r'<pubDate>(.*?)</pubDate>', blk, re.S)
        if not tm or not lm:
            continue
        title = _clean(tm.group(1))
        url = _clean(lm.group(1))
        if not title or not url.startswith('http'):
            continue
        if keywords and not any(k.lower() in title.lower() for k in keywords):
            if _drop is not None:
                _drop.append((title, url))
            continue
        if exclude and any(k.lower() in title.lower() for k in exclude):
            if _drop is not None:
                _drop.append((title, url))
            continue
        dt = None
        if dm:
            try:
                dt = parsedate_to_datetime(_clean(dm.group(1)))
            except Exception:
                dt = None
        if dt is not None and dt.tzinfo is None:
            # pubDate无时区时parsedate返回naive，与aware now相减会TypeError打死整次采集（v18.8）——按UTC补齐
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        out.append((dt, title, url))
    return out


def recent_unique(items, now=None):
    """按发布时间倒排，再按去掉片段的链接或规范化标题去重。"""
    now = now or datetime.datetime.now(datetime.timezone.utc)
    valid = []
    for dt, title, url in items:
        if dt is None or dt.tzinfo is None or not _translation.normalize_title(title):
            continue
        if (now - dt).total_seconds() > DAYS * 86400 or dt > now + datetime.timedelta(hours=2):
            continue
        try:
            parts = urlsplit(url or '')
            if parts.scheme not in ('http', 'https') or not parts.hostname:
                continue
        except ValueError:
            continue
        valid.append((dt, title, url))
    kept, urls, titles = [], set(), set()
    for dt, title, url in sorted(valid, key=lambda x: x[0], reverse=True):
        key = _translation.normalize_title(title).casefold()
        link = urldefrag(url).url
        if key in titles or link in urls:
            continue
        titles.add(key)
        urls.add(link)
        kept.append((dt.astimezone(datetime.timezone(datetime.timedelta(hours=8))), title, url))
    return kept


def save_news(filename, source, items):
    """items: [(dt|None,title,url)] → 过滤7天 → 翻译英文标题 → 写JSON。返回保留条数。
    翻译：术语与数量保护+响应/质量检查；只缓存通过项，失败明确保留英文原题。"""
    now = datetime.datetime.now(datetime.timezone.utc)
    kept = recent_unique(items, now)[:MAX_ITEMS]
    if not kept:
        raise ValueError('近7天无有效资讯，保留原快照')
    cache = _load_tcache()
    os.makedirs(NEWS_DIR, exist_ok=True)
    path = Path(NEWS_DIR, filename)
    previous = json.loads(path.read_text(encoding='utf-8-sig')) if path.exists() else {}
    titles = {(it.get('url'), it.get('title')): it.get('title_zh') or ''
              for it in previous.get('items') or []}
    data = {'updated': now.isoformat(timespec='seconds'), 'source': source,
            # date 保持看板旧字段兼容，iso 保存 RSS 的完整本地日期证据。
            # 生成器优先使用 iso，不再从 MM-DD 猜年份。
            'items': [{'date': d.strftime('%m-%d'), 'iso': d.date().isoformat(),
                       **_translated_item(t, cache, titles.get((u, t), '')), 'url': u}
                      for d, t, u in kept]}
    tmp = path.with_suffix(f'.{os.getpid()}.tmp')
    try:
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    _save_tcache(cache)
    return len(kept)


def merge_rolling(filename, source, picked, keep_days=DAYS, max_items=60):
    """滚动7天feed（v20资讯治理B1）：新见条目按URL并入既有items，再按文章日期裁7天窗口。
    背景：充电头网列表页/page/N为伪分页（实测三页同内容），单次抓取有效深度仅~2天；
    覆盖深度改为随每次运行自然累积——条目首见入库后，在文章日期7天窗口内持续保留。
    库容量 max_items=60 与看板展示（生成数据注入时裁前8条）解耦，防截断-重见假阳性。
    picked: [(datetime_aware, title, url)]；items 增加 iso 完整日期（跨年裁窗与新鲜度计算用）。
    返回 (保留条数, 新增条数)。"""
    fp = os.path.join(NEWS_DIR, filename)
    cache = _load_tcache()
    now = datetime.datetime.now(datetime.timezone.utc)
    cst = datetime.timezone(datetime.timedelta(hours=8))
    by_url = {}
    try:
        for it in (json.load(open(fp, encoding='utf-8')).get('items') or []):
            u = it.get('url') or ''
            if u:
                by_url[u] = {'iso': news_day(it),
                             'title': it.get('title', ''), 'title_zh': it.get('title_zh', '')}
    except Exception:
        pass
    n_new = 0
    new_urls = set()
    for dt, title, url in picked or []:
        if dt is None or not str(url).startswith('http'):
            continue
        if dt > now + datetime.timedelta(hours=2):
            continue                       # 未来时间戳（站方预发）不入库
        iso = dt.astimezone(cst).strftime('%Y-%m-%d')
        cur = by_url.get(url)
        if cur is None:
            new_urls.add(url)
            by_url[url] = {'iso': iso, 'title': title, 'title_zh': ''}
        elif iso > cur['iso']:
            cur['iso'] = iso               # 站方改期以新见为准
    cutoff = (now.astimezone(cst) - datetime.timedelta(days=keep_days)).strftime('%Y-%m-%d')
    items = sorted(({'date': e['iso'][5:], 'iso': e['iso'],
                     **_translated_item(e['title'], cache, e['title_zh']), 'url': u}
                    for u, e in by_url.items() if e['iso'] >= cutoff),
                   key=lambda x: x['iso'], reverse=True)[:max_items]
    # 新见=新入库且留在窗口内的条数（窗外旧文每跑都会重见，不计避免假阳性刷屏）
    n_new_in = sum(1 for it in items if it['url'] in new_urls)
    data = {'updated': now.isoformat(timespec='seconds'), 'source': source, 'items': items}
    os.makedirs(NEWS_DIR, exist_ok=True)
    with open(fp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    _save_tcache(cache)
    return len(items), n_new_in


# ---------------- 关键词外置（v20资讯治理B2）：词表= 看板数据固化/关键词表.csv ----------------
KEYWORDS_FILE = os.path.join(os.path.dirname(NEWS_DIR), '关键词表.csv')


def _keyword_pid(pid):
    """P号统一为 P数字+小写后缀，兼容 59/P59/p59 和 90b/P90B。"""
    m = re.fullmatch(r'P?(\d+)([a-z]?)', str(pid).strip(), re.I)
    if not m:
        raise ValueError('P号格式无效')
    return 'P' + str(int(m.group(1))) + m.group(2).lower()


def load_keys(pid, fallback=None):
    """读取核心/排除词，P号兼容有无前缀与大小写；保留关键词有意设置的尾空格。
    文件缺失/格式异常/无该P号配置时打印原因；提供 fallback 则返回带原因的内置词表，
    未提供则返回 None。消费者须用 keys_detail 把回退原因带入采集日志，避免静默降级。
    核心为空+排除非空 = 全保留仅排除，不改变既有匹配规则。"""
    try:
        import csv as _csv
        wanted = _keyword_pid(pid)
        with open(KEYWORDS_FILE, encoding='utf-8-sig', newline='') as f:
            reader = _csv.DictReader(f, strict=True)
            fields = reader.fieldnames or []
            if not {'P号', '层级', '词'}.issubset(fields) or len(set(fields)) != len(fields):
                raise ValueError('词表表头须含不重复的 P号/层级/词')
            core, excl = [], []
            for r in reader:
                if None in r or any(v is None for v in r.values()):
                    raise ValueError(f'词表第{reader.line_num}行列数不符')
                if _keyword_pid(r.get('P号') or '') != wanted:
                    continue
                level = (r.get('层级') or '').strip()
                if level not in {'核心', '排除'}:
                    raise ValueError(f'词表第{reader.line_num}行层级须为核心或排除')
                w = (r.get('词') or '').lstrip()  # mac /ios 等尾空格有意保留，勿strip
                if not w.strip():
                    raise ValueError(f'词表第{reader.line_num}行关键词为空')
                (excl if level == '排除' else core).append(w)
        if not core and not excl:
            raise ValueError('词表无该P号有效配置')
        return {'core': core, 'exclude': excl}
    except FileNotFoundError:
        reason = '词表文件缺失'
    except (OSError, UnicodeError, ValueError, _csv.Error) as e:
        reason = str(e)
    notice = f'关键词回退[{pid}]: {reason}'
    print('[warn] ' + notice)
    if fallback is None:
        return None
    return {'core': list(fallback), 'exclude': [], '_fallback': notice}


def keys_detail(keys, detail):
    """回退原因置于详情开头，run_all截取日志时仍可见；正常外置词表不加提示。"""
    notice = keys.get('_fallback')
    return f'{notice} | {detail}' if notice else detail


def keymatch(title, keys):
    """核心/排除双层标题匹配（大小写不敏感）：核心空=全保留仅排除生效。"""
    core = keys.get('core') or []
    excl = keys.get('exclude') or []
    t = str(title).lower()
    if core and not any(k.lower() in t for k in core):
        return False
    return not any(e.lower() in t for e in excl)


# ---------------- 弃用标题留痕（v20资讯治理B3）：被过滤标题滚动7天，供周度召回审计 ----------------
DISCARDS_FILE = os.path.join(NEWS_DIR, '_弃用标题.json')


def audit_discards(pid, items, kept_urls, keep_days=7):
    """资讯侧的"cross check"：数值数据对答案，资讯数据对"漏没漏"。
    items: [(dt, title, url)] 全量候选；kept_urls: 本轮命中集合。差集按URL留痕（首见日期起滚7天）。
    写 资讯数据/_弃用标题.json（gitignore运行态），返回留痕条数。"""
    import datetime as _dt
    today = _dt.date.today().isoformat()
    try:
        with open(DISCARDS_FILE, encoding='utf-8') as f:
            store = json.load(f)
    except Exception:
        store = {}
    bucket = store.get(str(pid), {})
    for _d, title, url in items or []:
        u = str(url or '')
        if not u or u in kept_urls:
            continue
        if u not in bucket:
            bucket[u] = {'t': title, 'd': today}
    cutoff = (_dt.date.today() - _dt.timedelta(days=keep_days)).isoformat()
    bucket = {u: v for u, v in bucket.items() if v.get('d', '') >= cutoff}
    store[str(pid)] = bucket
    try:
        payload = json.dumps(store, ensure_ascii=False, indent=1)
        with open(DISCARDS_FILE, 'w', encoding='utf-8') as f:
            f.write(payload)
    except Exception:
        pass
    return len(bucket)


# ---------------- 英文标题翻译（v11：看板展示中文，悬停见英文原题） ----------------
_TCACHE_FILE = os.path.join(NEWS_DIR, '翻译缓存.json')


def _load_tcache():
    try:
        with open(_TCACHE_FILE, encoding='utf-8') as f:
            cache = json.load(f)
            return cache if isinstance(cache, dict) else {}
    except Exception:
        return {}


def _save_tcache(cache):
    if not cache or os.environ.get('DNS_NEWS_OFFLINE_TRANSLATION') == '1':
        return
    try:
        tmp = _TCACHE_FILE + f'.{os.getpid()}.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(cache, f, ensure_ascii=False)
        os.replace(tmp, _TCACHE_FILE)
    except Exception:
        pass


def _is_cjk(s):
    return len(re.findall(r'[\u4e00-\u9fff]', s or '')) * 2 > len(s or '')


def _provider_response(provider, text):
    """有限额的公开翻译端点；HTTP/结构/业务状态均须通过，不把错误页当译题。"""
    if provider == 'mymemory':
        if len(text) > 450:
            raise ValueError('request_too_long_for_mymemory')
        response = common._SESSION.get('https://api.mymemory.translated.net/get',
                                       params={'q': text, 'langpair': 'en|zh-CN'},
                                       headers={'User-Agent': UA}, timeout=(6, 15))
    else:
        response = common._SESSION.get('https://translate.googleapis.com/translate_a/single',
                                       params={'client': 'gtx', 'sl': 'en', 'tl': 'zh-CN', 'dt': 't', 'q': text},
                                       headers={'User-Agent': UA}, timeout=(6, 15))
    if response.status_code != 200:
        raise ValueError(f'http_{response.status_code}')
    content_type = (response.headers.get('Content-Type') or '').lower()
    if content_type and 'json' not in content_type:
        raise ValueError('non_json_response')
    data = response.json()
    if provider == 'mymemory':
        if not isinstance(data, dict) or str(data.get('responseStatus')) != '200':
            raise ValueError('mymemory_business_error')
        body = data.get('responseData')
        if not isinstance(body, dict) or not isinstance(body.get('translatedText'), str):
            raise ValueError('invalid_response_shape')
        return body['translatedText']
    if not isinstance(data, list) or not data or not isinstance(data[0], list):
        raise ValueError('invalid_response_shape')
    segments = data[0]
    if not segments or any(not isinstance(x, list) or not x or not isinstance(x[0], str) for x in segments):
        raise ValueError('invalid_response_segments')
    return ''.join(x[0] for x in segments)


def translate_title_result(title, cache=None, *, allow_network=False, existing_title_zh=''):
    """结构化接口：默认离线；网络只由采集器或显式候选工具开启，不用于生成器。"""
    if cache is None:
        cache = {}
    current = _translation.resolve_cached_title(title, existing_title_zh, cache)
    if (current['status'] == 'original' or current['cache_state'] == 'current' or not allow_network
            or os.environ.get('DNS_NEWS_OFFLINE_TRANSLATION') == '1'):
        return current
    protected = _translation.protect_title(title)
    attempts = []
    if len(protected.request_text) > 2000:
        return {**_translation.review_translation(title, ''), 'issues': ['source_too_long'], 'attempts': []}
    for provider in ('mymemory', 'google_gtx'):
        try:
            raw = _provider_response(provider, protected.request_text)
            restored, errors = _translation.restore_tokens(raw, protected)
            result = _translation.review_translation(title, restored, provider=provider)
            if errors:
                result = {**result, 'title_zh': '', 'status': 'needs_review', 'quality_passed': False,
                          'fallback': 'original', 'issues': errors}
            attempts.append({'provider': provider, 'issues': result['issues']})
            if result['status'] == 'translated':
                result.update({'cache_state': 'current', 'needs_refresh': False, 'attempts': attempts})
                _translation.store_cache_result(cache, title, result)
                return result
        except Exception as exc:  # 网络、业务错误不缓存，下一轮可重试。
            attempts.append({'provider': provider, 'issues': [str(exc)[:160]]})
    if current['status'] == 'translated' and current.get('quality_passed'):
        retained = {**current, 'provider': 'existing_reviewed', 'cache_state': 'reviewed_existing',
                    'needs_refresh': False, 'attempts': attempts, 'retained_existing': True}
        _translation.store_cache_result(cache, title, retained)
        return retained
    return {**_translation.review_translation(title, ''), 'issues': ['translation_unavailable_or_rejected'],
            'attempts': attempts, 'cache_state': 'missing', 'needs_refresh': True}


def translate_title(title, cache):
    """兼容既有调用：英文译题或空串；仅质量通过的新版本结果可命中正缓存。"""
    return translate_title_result(title, cache, allow_network=True)['title_zh']


def _translated_item(title, cache, existing_title_zh=''):
    result = translate_title_result(title, cache, allow_network=True,
                                    existing_title_zh=existing_title_zh)
    return {'title': title, 'title_zh': result['title_zh'], 'title_translation': result}


# ---------------- 充电头网（公开分类及文章页面） ----------------
def fetch_ctw(path='/'):
    """读取充电头网公开栏目和文章。无法取得正文则保留原有快照。"""
    if not path.startswith('/') or path.startswith('//'):
        raise ValueError('充电头网路径无效')
    return common.http_get('https://www.chongdiantou.com' + path,
                           encoding='utf-8', timeout=25, retries=1)


def extract_ctw_article(html, maincats=('拆解', '评测', '新闻', '方案', '专题')):
    """充电头网文章页结构化提取（v19从P90上收公共，P90拆解/P61资讯共用）：
    → (标题, 发布日期YYYY-MM-DD, 子分类tag, 段落列表, 内容图URL列表[≤6])
    分类只认 post-meta 块（全页扫会撞侧栏"城市"链接）；图片只留近400天图床图（更早是站方固定素材）。"""
    import html as _h
    import datetime as _dt

    def _cl(s):
        plain = re.sub(r'<[^>]+>', '', _h.unescape(s or ''))
        plain = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b\ufeff]', '', plain)
        return re.sub(r'\s+', ' ', plain).strip()

    t = re.search(r'class="post-title[^"]*">([^<]+)</h1>', html)
    title = _h.unescape(t.group(1)).strip() if t else ''
    dm = (re.search(r'text-xs text-muted"><div>(20\d\d-\d\d-\d\d)</div>', html)
          or re.search(r'(20\d\d-\d\d-\d\d)', html[:2500]))   # 兜底限定页头区，正文首个日期不冒充发布日
    date = dm.group(1) if dm else ''
    tag = ''
    mm = re.search(r'text-xs text-muted">(.*?)</div></div>', html, re.S)
    if mm:
        for c in re.findall(r'category/[a-z_0-9]+"[^>]*>([^<]{1,12})</a>', mm.group(1)):
            c = c.strip()
            if c and c not in maincats:
                tag = c
                break
    seg = re.search(r'class="content-wrapper[^"]*"(.*)', html, re.S)
    body = seg.group(1) if seg else html
    paras = [_cl(p) for p in re.findall(r'<p[^>]*>(.*?)</p>', body, re.S)]
    paras = [p for p in paras if len(p) > 4]
    for i, p in enumerate(paras):                     # 截掉文末版权/推广噪声
        if i > len(paras) * 0.5 and re.search(r'转载|版权声明|免责声明|广告', p):
            paras = paras[:i]
            break
    imgs = []
    floor = (_dt.date.today() - _dt.timedelta(days=400)).strftime('%Y/%m')
    for u in re.findall(r'<img[^>]+src="(https?://[^"]+/(?:uploads|images)/[^"]+)"', body):
        mu = re.search(r'/uploads/(\d{4}/\d{2})/', u)
        if mu and mu.group(1) < floor:
            continue
        if u not in imgs:
            imgs.append(u)
    return title, date, tag, paras, imgs[:6]


# ---------------- IT之家（文章页提取，v19图文卡用） ----------------
def fetch_ithome_article(url):
    """IT之家文章页 → (标题[剥站名后缀], 首图URL[''=无图], 段落列表[纯文本≥12字])。
    实测2026-11-10：文章页均有图（img.ithome.com），段落9~21段。"""
    html = common.http_get(url, referer='https://www.ithome.com/')
    t = re.search(r'<title>([^<]+)</title>', html)
    title = _clean(t.group(1)) if t else ''
    title = re.sub(r'\s*[-–—]\s*IT之家.*$', '', title).strip()
    img = ''
    m = re.search(r'<img[^>]+(?:data-original|src)="(https?://img\.ithome\.com[^"]+)"', html)
    if m:
        img = m.group(1)
    paras = []
    for p in re.findall(r'<p[^>]*>(.*?)</p>', html, re.S):
        p = _clean(p)
        if len(p) > 12 and p not in paras:
            paras.append(p)
    return title, img, paras


def chips_from_title(title, brands=()):
    """从标题机械提取chips（免AI）：价格（X元/X美元）+首个命中品牌。"""
    chips = []
    m = re.search(r'(\d+(?:\.\d+)?)\s*(?:元|美元|块钱)', title)
    if m:
        chips.append(re.sub(r'\s+', '', m.group(0)))
    for b in brands:
        if b.lower() in title.lower():
            chips.append(b)
            break
    return chips[:2]


def parse_ctw(html):
    """解析列表页文章块 → [(datetime, title, url)]，按日期降序去重。"""
    import datetime
    out, seen = [], set()
    for chunk in html.split('list-item block')[1:]:
        tm = re.search(r'href="(https://www\.chongdiantou\.com/archives/\d+\.html)"[^>]*class="h-2x">([^<]{4,80})<', chunk)
        dm = re.search(r'(20\d\d-\d\d-\d\d)', chunk)
        if not tm or not dm:
            continue
        url, title = tm.group(1), _clean(tm.group(2))
        if url in seen:
            continue
        seen.add(url)
        out.append((datetime.datetime.strptime(dm.group(1), '%Y-%m-%d').replace(
            tzinfo=datetime.timezone(datetime.timedelta(hours=8))), title, url))
    out.sort(key=lambda x: x[0], reverse=True)
    return out
