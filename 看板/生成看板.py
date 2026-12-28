# -*- coding: utf-8 -*-
"""
生成看板（组装器）：看板骨架.html + 布局.csv + 模块/*.json + 渲染器/*.js + 各层CSS（含v30主题与组件）
    → 页面.json登记的各部门HTML（页面壳，不含数据）

v13 模块化改造（2026-10-29），取代 v12 的「看板模板.html + 字符串补丁」机制：
  - 页面 = 骨架（页头/导航/ticker/附录，长期稳定）
        + 布局.csv（板块/分组/行/卡位的唯一顺序表，挪卡改这里）
        + 模块/*.json（一卡一配置，改卡只动对应文件）
  - 卡片外壳由本脚本的 builder 按配置生成；渲染引擎由 渲染器/*.js 按文件名顺序内联；
  - data.js 仍由 生成数据.py 独立重写，日常更新不触碰本壳。
v14 视觉迭代（2026-10-29）：样式切至 _style_v8.css；行内卡输出固定槽位
  （grid-column:span N;grid-row:M）与 data-mid=卡片ID。变更记录见
  docs/看板模块化/00_模块化设计与规范.md §8。
用法：python 生成看板.py
"""
import base64
import csv
import glob
import json
import os
import sys
import re
import hashlib
from pathlib import Path
from html import escape
from urllib.parse import urlsplit
from 页面配置 import load_pages

sys.stdout.reconfigure(encoding='utf-8')
BASE = os.path.dirname(os.path.abspath(__file__))
SKEL = os.path.join(BASE, '看板骨架.html')
MOD_DIR = os.path.join(BASE, '模块')
REN_DIR = os.path.join(BASE, '渲染器')
CSS = os.path.join(BASE, '_style.css')

# ============ 读入 ============
skeleton = re.sub(
    r'target="_blank"\s+rel="noopener"',
    'target="_blank" rel="noopener noreferrer"',
    open(SKEL, encoding='utf-8').read(),
)
# 公司提供的原始透明PNG随页面内嵌，普通版和离线版均不额外请求品牌资源。
with open(os.path.join(BASE, '品牌', 'dns-logo.png'), 'rb') as logo_file:
    BRAND_LOGO = 'data:image/png;base64,' + base64.b64encode(logo_file.read()).decode('ascii')
css = '\n'.join(open(os.path.join(BASE, name), encoding='utf-8').read()
                for name in ('_style.css', '_workspace.css', '_pagination.css', '_navigation.css', '_market.css',
                             '_editorial.css', '_components.css'))
MEDIA_OMISSIONS = []
media_root = os.path.join(BASE, '媒体')
if os.path.isdir(media_root):
    for folder in sorted(os.scandir(media_root), key=lambda entry: entry.name):
        if not folder.is_dir():
            continue
        duplicate_images = {}
        for fp in sorted(glob.glob(os.path.join(folder.path, '*'))):
            if os.path.isfile(fp) and os.path.splitext(fp)[1].lower() in {'.jpg', '.jpeg', '.png', '.webp'}:
                with open(fp, 'rb') as image_file:
                    digest = hashlib.sha256(image_file.read()).hexdigest()
                duplicate_images.setdefault(digest, []).append(os.path.relpath(fp, BASE).replace(os.sep, '/'))
        for paths in duplicate_images.values():
            if len(paths) > 1:
                MEDIA_OMISSIONS.extend(paths)
DEFAULT_PAGE, PAGES = load_pages(BASE)

sys.path.insert(0, os.path.join(os.path.dirname(BASE), '看板数据固化', '采集脚本'))
from _module_catalog import catalog
from _data_contract import PAUSED_PIDS

CATALOG = catalog()
MODULE_NUMBERS = CATALOG.by_pid
CARDS = {}
for fp in sorted(glob.glob(os.path.join(MOD_DIR, '*.json'))):
    try:
        cfg = json.load(open(fp, encoding='utf-8'))
    except Exception as e:
        raise SystemExit(f'模块JSON解析失败: {os.path.basename(fp)}: {e}')   # v18.8：报错带文件名
    cid = cfg.get('ID') or os.path.basename(fp)[:-5]
    if not cid or cid + '.json' != os.path.basename(fp) or cfg.get('ID') != cid:
        raise ValueError(f'模块文件名与 ID 不一致 {fp}')
    if cid in CARDS:
        raise SystemExit(f'卡片ID重复：{cid}（{fp}）')
    CARDS[cid] = cfg

TYPES = {'kpi', 'desc', 'list', 'strip', 'share', 'ring', 'hlines', 'multi', 'cco', 'review', 'planned', 'market', 'topic'}
LOCAL_TOPICS = {'price_watch': 'M113', 'opportunity_check': 'M114', 'design_tradeoffs': 'M115',
                'talent_terms': 'M118', 'salary_requirements': 'M119', 'org_disclosures': 'M120', 'shipping_weather': 'M131'}
TOPIC_MODES = {'events_timeline', 'embed_peer_matrix', 'cost_pressure', 'theme_matrix', 'standards_tracker'} | LOCAL_TOPICS.keys()
TOPIC_CONFIG_PATH = os.path.join(BASE, '分析配置', '专题模块.json')
FROZEN_TOPIC_PIDS = {'P83', 'P266', 'P267', 'P268', 'P269'} | {f'P{i}' for i in range(275, 286)}
_FROZEN_PID_RE = re.compile(r'(?<![A-Za-z0-9])P(?:83|26[6-9]|27[5-9]|28[0-5])(?![0-9])', re.I)
_TOPIC_BINDING_KEYS = {'资讯键', '榜单', '榜单统计', '图表组', '多品类', '份额图', '环形',
                       '横排', '指标条', '指标行', '动态日历', '数值占位'}
_TOPIC_PID_KEYS = {'主数据', '关联数据', 'p_key', 'pid', 'pids', '参考词条', '关联词条', 'source_pids', 'linked_pids'}
_TOPIC_EVENT_STATUSES = ('已确认事实', '预告', '待核实')
_TOPIC_STD_STATUSES = ('正式生效', '已发布标准', '公开征求意见', '厂商宣传')


def safe_http_url(url):
    """仅放行合法 http/https 外链，拒绝 javascript:/data:/file: 等协议及空白注入。"""
    text = str(url or '').strip()
    if not text or re.search(r'[\s<>"\'`\x00-\x1f]', text):
        return ''
    try:
        parsed = urlsplit(text)
    except ValueError:
        return ''
    if parsed.scheme.lower() not in ('http', 'https') or not parsed.netloc:
        return ''
    return text


def _check_topic_forbidden(value, context, check_all_strings=True):
    """硬拒绑定冻结 P 号与伪造 verification_status: pass。"""
    if isinstance(value, dict):
        for k, v in value.items():
            key_str = str(k).strip()
            key_low = key_str.lower()
            if key_low in ('verification_status', '核验状态') and str(v or '').strip().lower() == 'pass':
                raise ValueError(f'{context} 禁止伪造 verification_status: pass')
            if key_str in _TOPIC_PID_KEYS or key_low in _TOPIC_PID_KEYS:
                _check_topic_forbidden(v, f'{context}.{key_str}', check_all_strings=True)
            else:
                _check_topic_forbidden(v, f'{context}.{key_str}', check_all_strings=check_all_strings)
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _check_topic_forbidden(item, f'{context}[{idx}]', check_all_strings=check_all_strings)
    elif isinstance(value, str) and check_all_strings:
        match = _FROZEN_PID_RE.search(value)
        if match:
            raise ValueError(f'{context} 禁止引用冻结词条 {match.group(0).upper()}')


def load_topic_configs(path=None):
    """安全读取 看板/分析配置/专题模块.json；文件缺失或暂无键时优雅降级为空字典。"""
    target = path or TOPIC_CONFIG_PATH
    if not os.path.isfile(target):
        return {}
    try:
        raw = json.load(open(target, encoding='utf-8'))
    except Exception as e:
        raise SystemExit(f'专题模块配置解析失败: {os.path.basename(target)}: {e}')
    if not isinstance(raw, dict):
        raise ValueError('专题模块.json 顶层须为对象')
    topics = raw.get('topics') if isinstance(raw.get('topics'), dict) else raw
    out = {}
    for key, payload in topics.items():
        if key in ('schema_version', 'version', 'updated_at', 'cutoff_date', 'notes'):
            continue
        if isinstance(payload, dict):
            _check_topic_forbidden(payload, f'专题模块.json[{key}]', check_all_strings=False)
            out[str(key)] = payload
    return out


def validate_topic(cfg):
    """校验可扩展专题卡（topic）：必填契约、模式白名单、零 P 号硬绑定、零冻结源与零伪造 pass。"""
    cid = cfg.get('ID', '')
    if not isinstance(cfg.get('卡名'), str) or not cfg['卡名'].strip():
        raise ValueError(f'{cid}专题模块缺少卡名')
    if cfg.get('专题模式') not in TOPIC_MODES:
        raise ValueError(f'{cid}专题模式无效：{cfg.get("专题模式")!r}（允许：{sorted(TOPIC_MODES)}）')
    if (cfg['专题模式'] in LOCAL_TOPICS or cfg.get('模块编号') in LOCAL_TOPICS.values()) and LOCAL_TOPICS.get(cfg['专题模式']) != cfg.get('模块编号'):
        raise ValueError(f'{cid} 本地专题与展示模块不匹配')
    for key in ('状态文案', '来源说明', '使用边界'):
        if not isinstance(cfg.get(key), str) or not cfg[key].strip():
            raise ValueError(f'{cid}专题模块缺少{key}')
    number = cfg.get('预留编号', '')
    if number and (not isinstance(number, str) or not re.fullmatch(r'P[1-9]\d*', number)):
        raise ValueError(f'{cid}预留编号格式无效：{number!r}')
    if number and number in FROZEN_TOPIC_PIDS:
        raise ValueError(f'{cid}禁止占用冻结预留编号：{number}')
    if cid in CATALOG.cards and CATALOG.cards[cid].get('旧预留编号') != number:
        raise ValueError(f'{cid}预留编号与模块登记不一致')
    if cfg.get('主数据') or cfg.get('关联数据'):
        raise ValueError(f'{cid}专题模块不能绑定数据P号（主数据/关联数据须留空）')
    bad_bindings = _TOPIC_BINDING_KEYS.intersection(cfg)
    if bad_bindings:
        raise ValueError(f'{cid}专题模块不能包含传统数据绑定字段：{sorted(bad_bindings)}')
    _check_topic_forbidden(cfg, cid, check_all_strings=True)


def validate_planned(config):
    """预留模块只描述未来能力；不得绑定尚不存在的数据或伪装成已接入。"""
    cid = config.get('ID', '')
    number = config.get('预留编号', '')
    if (not isinstance(number, str) or (number and not re.fullmatch(r'P[1-9]\d*', number))
            or not isinstance(cid, str) or CATALOG.cards.get(cid, {}).get('旧预留编号') != number):
        raise ValueError(f'{cid}预留编号与模块登记不一致')
    if config.get('主数据') or config.get('关联数据'):
        raise ValueError(f'{cid}规划模块不能绑定数据P号')
    bindings = {'资讯键', '榜单', '榜单统计', '图表组', '多品类', '份额图', '环形',
                '横排', '指标条', '指标行', '动态日历', '数值占位', '状态点', '按钮', '链接组'}
    if bindings.intersection(config):
        raise ValueError(f'{cid}规划模块不能包含数据绑定、数值或已接入状态')
    plan = config.get('规划对象')
    if not isinstance(plan, dict):
        raise ValueError(f'{cid}缺少规划对象')
    for key in ('用途', '计划内容', '使用边界'):
        if not isinstance(plan.get(key), str) or not plan[key].strip():
            raise ValueError(f'{cid}规划对象缺少{key}')
    for key in ('展示字段', '候选来源'):
        values = plan.get(key)
        if not isinstance(values, list) or not values or any(not isinstance(v, str) or not v.strip() for v in values):
            raise ValueError(f'{cid}规划对象{key}须为非空文本列表')
    if not isinstance(config.get('卡名'), str) or not config['卡名'].strip():
        raise ValueError(f'{cid}缺少卡名')


def validate_market(config):
    """电商大盘翻页卡（v29）：一卡多词条——每页一个P号，页内按站点×指标分列；配置须自洽，P号不得重复。"""
    cid = config.get('ID', '')
    pages, markets, metrics = config.get('页面'), config.get('市场'), config.get('指标')
    for name, items in (('页面', pages), ('市场', markets), ('指标', metrics)):
        if not isinstance(items, list) or not items or any(not isinstance(item, dict) for item in items):
            raise ValueError(f'{cid}电商大盘卡{name}须为非空对象列表')
    if not isinstance(config.get('页名'), str) or not config['页名'].strip():
        raise ValueError(f'{cid}电商大盘卡缺少页名')
    pids = [p['P'] if isinstance(p.get('P'), str) and re.fullmatch(r'P[1-9]\d*', p['P']) else None for p in pages]
    if None in pids or len(set(pids)) != len(pids) or any(not str(p.get('名称') or '').strip() for p in pages):
        raise ValueError(f'{cid}电商大盘卡页面P号无效、重复或缺名称')
    for name, items in (('市场', markets), ('指标', metrics)):
        if (len({str(m.get('键') or '') for m in items}) != len(items)
                or any(not str(m.get('键') or '').strip() or not str(m.get('名称') or '').strip() for m in items)):
            raise ValueError(f'{cid}电商大盘卡{name}的键须唯一，且键与名称非空')
    if config.get('主数据') != pids[0] or [pids[0]] + list(config.get('关联数据') or []) != pids:
        raise ValueError(f'{cid}电商大盘卡主数据/关联数据须与页面P号逐一对应')


TOPIC_DATA_MAP = load_topic_configs()
planned_numbers = set()
for cid, cfg in CARDS.items():
    if cfg['类型'] not in TYPES:
        raise SystemExit(f'{cid}：未知卡型 {cfg["类型"]}（允许：{sorted(TYPES)}）')
    if cfg['类型'] == 'planned':
        validate_planned(cfg)
        if cfg.get('预留编号') in planned_numbers:
            raise ValueError(f'预留编号重复：{cfg["预留编号"]}')
        if cfg.get('预留编号'):
            planned_numbers.add(cfg['预留编号'])
    elif cfg['类型'] == 'topic':
        validate_topic(cfg)
        if cfg.get('预留编号') in planned_numbers:
            raise ValueError(f'预留编号重复：{cfg["预留编号"]}')
        if cfg.get('预留编号'):
            planned_numbers.add(cfg['预留编号'])
    elif cfg['类型'] == 'market':
        validate_market(cfg)


def Pn(p):
    return p[1:] if p.startswith('P') else p


def atattr(v):
    return (v or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def st(v):
    return f' style="{atattr(v)}"' if v else ''


def ti(v):
    return f' title="{atattr(v)}"' if v else ''

# ============ 卡壳 builders（输出与v12模板逐元素一致） ============


def b_top(c):
    if not (c.get('卡名') or c.get('标题提示') or c.get('状态点')):
        return ''
    dot = ''
    if c.get('状态点'):
        label = f' data-status-label="{atattr(c["状态文案"])}"' if c.get('状态文案') else ''
        dot = f'<span class="dot {c["状态点"]}"{label}{ti(c.get("状态说明"))}></span>'
    return f'<div class="card-top"><span class="t"{ti(c.get("标题提示"))}>{c["卡名"]}</span><div class="card-tools">{dot}</div></div>'


_FOOT_TAGS = {'a', 'span', 'i', 'b', 'em', 'strong'}   # v18.8：脚注标签白名单，防坏配置产出任意标签


def b_foot(c):
    items = c.get('脚注') or []
    if not items:
        return ''
    parts = []
    for pos, it in enumerate(items):
        tag = str(it.get('标签') or 'span').lower()
        if tag not in _FOOT_TAGS:
            raise SystemExit(f'{c.get("ID", "?")}：脚注标签 {tag!r} 不在白名单 {sorted(_FOOT_TAGS)}')
        # 卡片与附录共用同一登记入口，避免模块里的老首页覆盖公司、榜单或序列链接。
        url = it.get('href') or ''
        if pos == 0 and tag == 'a':
            url = PROV_URLS.get(c.get('主数据'), url)
            if not url:
                tag = 'span'
        rel_val = str(it.get('rel') or '').strip()
        if it.get('target') == '_blank':
            rel_tokens = rel_val.split()
            for req in ('noopener', 'noreferrer'):
                if req not in rel_tokens:
                    rel_tokens.append(req)
            rel_val = ' '.join(rel_tokens)
        a = f' href="{atattr(url)}"' if url else ''
        a += f' target="{it["target"]}"' if it.get('target') else ''
        a += f' rel="{atattr(rel_val)}"' if rel_val else ''
        a += st(it.get('style'))
        parts.append(f'<{tag}{a}>{it["文本"]}</{tag}>')
    return f'<div class="foot">{"".join(parts)}</div>'


def b_val(c):
    placeholder = c.get('数值占位')
    return f'<div class="val">{placeholder}</div>' if placeholder else ''


def b_sub(c, after=None):
    """副标题；after=True只输出图后副标题，False只输出图前，None都输出"""
    if '副标题' not in c:
        return ''
    want_after = bool(c.get('副标题在图后'))
    if after is not None and want_after != after:
        return ''
    template = f' data-sub-template="{atattr(c["动态副标题"])}"' if c.get('动态副标题') else ''
    return f'<div class="sub"{template}{st(c.get("副标题样式"))}>{c["副标题"]}</div>'


def b_charts(c):
    if c.get('显示趋势') is False:
        return ''
    chs = c.get('图表组') or []
    out = []
    for ch in chs:
        if ch.get('标题'):
            out.append(f'<div class="chart-cap">{ch["标题"]}</div>')
        col = (f' data-col="{ch["列"]}"'
               if (ch.get('显式列') or len(chs) > 1 or ch["列"] != 1) else '')
        label = f' data-series-label="{atattr(ch["指标"])}"' if ch.get('指标') else ''
        extra = f' data-companion="{atattr(ch["辅助字段"])}"' if ch.get('辅助字段') else ''
        out.append(f'<div class="chart" data-chart="{ch["P"]}"{col}{label}{extra}{st(ch.get("样式"))}></div>')
    return ''.join(out)


def b_multi(c):
    if not c.get('多品类'):
        return ''
    if c.get('形态') == '容器':
        return (f'<div{st(c.get("容器样式"))} data-multi="{c["多品类"]}">'
                f'<span data-multi-note style="display:none"></span></div>')
    return f'<ul class="multi" data-multi="{c["多品类"]}"></ul>'


def b_statlines(c):
    items = c.get('指标行')
    if not items:
        return ''
    parts = []
    for it in items:
        parts.append(f'<div class="statline" data-vk="{it["P"]}" data-k="{Pn(it["P"])}"{st(it.get("样式"))}>'
                     f'<span class="k">{it["标签"]}</span><b>{it.get("占位", "")}</b></div>')
    inner = ''.join(parts)
    if c.get('指标行容器样式'):
        return f'<div{st(c["指标行容器样式"])}>{inner}</div>'
    return inner


def b_chips(c):
    links = c.get('链接组')
    if not links:
        return ''
    parts = [f'<a href="{atattr(l["链接"])}" target="_blank" rel="noopener noreferrer" data-k="{Pn(l["P"])}">{l["文本"]}</a>'
             for l in links]
    return f'<div class="chips">{"".join(parts)}</div>'


def b_desc(c):
    if not c.get('说明'):
        return ''
    anchor = f' data-cal-desc="{atattr(c["主数据"])}"' if c.get('动态日历') else ''   # v18.9：锚点统一存完整P号(P16)，与CAL键同名免拼接
    return f'<p class="desc"{anchor}{st(c.get("说明样式"))}>{c["说明"]}</p>'


def b_btn(c):
    b = c.get('按钮')
    if not b or not b.get('链接'):
        return ''
    url = PROV_URLS.get(c["主数据"]) if c["类型"] == "cco" else b["链接"]
    return f'<a class="btn-ext" href="{atattr(url)}" target="_blank" rel="noopener noreferrer">{b["文本"]}</a>'


def b_feed(c):
    if c.get('榜单'):
        return f'<ul class="feed" data-toplist="{c["榜单"]}"></ul>'
    if c.get('资讯键') is not None and '资讯键' in c:
        return '<ul class="feed"></ul>'
    return ''


def b_topsub(c):
    t = c.get('榜单统计')
    if not t:
        return ''
    label = next((row.get('榜单标签', '') for row in REGISTRY if row['P号'] == t['P']), '')
    label_attr = f' data-top-label="{atattr(label)}"' if label else ''
    return f'<div class="sub" data-topsub="{t["P"]}"{label_attr}{st(t.get("样式"))}>{t.get("占位", "")}</div>'


def b_tllist(c):
    items = c.get('时间线')
    if not items:
        return ''
    parts = []
    for it in items:
        cls = ' class="next"' if it.get('下一个') else ''
        parts.append(f'<li{cls}><b>{it["日期"]}</b>{it["文本"]}</li>')
    anchor = f' data-cal="{atattr(c["主数据"])}"' if c.get('动态日历') else ''   # v18.9：锚点统一存完整P号(P16)
    return f'<ul class="tl-list"{anchor}>{"".join(parts)}</ul>'


def b_share(c):
    return f'<div class="sharechart" data-share="{c["份额图"]}"></div>'


def b_review(c):
    # v18：图文拆解卡（P91我爱音频网）——渲染器70_review.js按REVIEWS数据填充
    return f'<div class="revcards" data-review="{Pn(c["主数据"])}"></div>'


def b_ring(c):
    w = c.get('环形文案', {})
    g = c.get('环形图', {})
    g2 = c.get('环形图2') or {}   # v19.1：可选第二环（对比环，琥珀色，P56 Qi2.2）
    w2 = c.get('环形文案2') or {}

    def _ring(gi, wi, alt):
        altcls = ' ralt' if alt else ''
        cap = f'<span class="rc">{atattr(gi.get("图注", ""))}</span>' if gi.get('图注') else ''
        return (f'<div class="ringu"><div class="ring">'
                f'<svg viewBox="0 0 72 72" role="img" aria-label="{atattr(gi.get("标签", ""))}">'
                f'<circle class="rb" cx="36" cy="36" r="30"/>'
                f'<circle class="rf{altcls}" cx="36" cy="36" r="30" stroke-dasharray="{gi.get("初始占比", "0 188.5")}"/></svg>'
                f'<span class="rt">{atattr(wi.get("占比", ""))}</span></div>{cap}</div>')

    if g2:
        return (f'<div class="ringwrap" data-ring="{c["环形"]}">'
                f'<div class="rings2">{_ring(g, w, False)}{_ring(g2, w2, True)}</div>'
                f'<div class="ringinfo"><div class="rv">{w.get("数值", "")}</div>'
                f'<div class="rs">{w.get("说明", "")}</div></div></div>')
    return (f'<div class="ringwrap" data-ring="{c["环形"]}">'
            f'<div class="ring"><svg viewBox="0 0 72 72" role="img" aria-label="{atattr(g.get("标签", ""))}">'
            f'<circle class="rb" cx="36" cy="36" r="30"/>'
            f'<circle class="rf" cx="36" cy="36" r="30" stroke-dasharray="{g.get("初始占比", "0 188.5")}"/></svg>'
            f'<span class="rt">{w.get("占比", "")}</span></div>'
            f'<div class="ringinfo"><div class="rv">{w.get("数值", "")}</div>'
            f'<div class="rs">{w.get("说明", "")}</div></div></div>')


def b_strip(c):
    parts = []
    for it in c.get('指标条', []):
        cls = 'sc hi' if it.get('高亮') else 'sc'
        parts.append(f'<div class="{cls}" data-k="{Pn(it["P"])}">'
                     f'<span class="k">{it["标签"]}</span><span class="v">{it["值占位"]}</span>'
                     f'<span class="s">{it["说明"]}</span></div>')
    return ''.join(parts)


def b_hlines(c):
    parts = []
    for it in c.get('横排', []):
        cls = 'hln next' if it.get('置顶') else 'hln'
        # v18.7：不再注入内联onclick（URL含单引号会破坏HTML/JS），改data-href属性
        # 由渲染器统一委托监听打开（与65_nav事件委托一致），链接经atattr转义
        parts.append(f'<div class="{cls}" data-k="{Pn(it["P"])}" style="cursor:pointer"'
                     f' data-href="{atattr(it["链接"])}"{ti(it.get("点击提示"))}>'
                     f'<div class="hd">{it["日期"]}</div><div class="hn">{it["名称"]}</div>'
                     f'<div class="hs">{it["说明"]}</div></div>')
    return f'<div class="hlines">{"".join(parts)}</div>'


def b_cco(c):
    dot = ''
    if c.get('状态点'):
        label = f' data-status-label="{atattr(c["状态文案"])}"' if c.get('状态文案') else ''
        dot = (f'<span class="dot {c["状态点"]}"{label}{ti(c.get("状态说明"))}{st(c.get("状态点样式"))}></span>')
    head = (f'<div class="chead"><span class="mono">{c.get("角标字", "")}</span>'
            f'<span><div class="cn">{c["卡名"]}</div><div class="cs">{c.get("代码", "")}</div></span>{dot}</div>')
    cd = f'<div class="cd">{c["说明"]}</div>' if c.get('说明') else ''
    action = '<button type="button" class="detail-open" data-detail-module="' + atattr(c['ID']) + '">查看品牌资料<span aria-hidden="true">↗</span></button>'
    return f'<div class="cco" data-card-kind="cco" data-mid="{atattr(c["ID"])}" data-k="{Pn(c["主数据"])}"{source_attrs(c)}>{head}{cd}{b_btn(c)}{action}</div>'


def b_planned(c):
    plan = c['规划对象']
    fields = ''.join('<span>' + escape(value) + '</span>' for value in plan['展示字段'])
    reserved = c.get('预留编号') or ''
    code_meta = escape(c['模块编号'] + (' · ' + reserved if reserved else ''))
    return ('<div class="card-top"><span class="t">' + escape(c['卡名']) + '</span>'
            '<div class="card-tools"><span class="plan-code-tag">' + code_meta + '</span>'
            '<span class="chip c-planned">规划中</span>'
            '<button type="button" class="plan-toggle-btn" aria-expanded="false">展开说明</button></div></div>'
            '<p class="plan-purpose">' + escape(plan['用途']) + '</p>'
            '<p class="plan-content">' + escape(plan['计划内容']) + '</p>'
            '<div class="plan-fields" aria-label="计划展示字段">' + fields + '</div>'
            '<details class="plan-details"><summary>候选来源与使用边界</summary>'
            '<p><b>候选公开来源</b> ' + escape(' / '.join(plan['候选来源'])) + '</p>'
            '<p><b>使用边界</b> ' + escape(plan['使用边界']) + '</p></details>'
            '<div class="foot plan-foot"><span class="plan-number">' + escape(c['模块编号']) + '</span>'
            '<span>尚未接入数据</span></div>'
            '<div class="card-action-row"><button type="button" class="detail-open" data-detail-module="'
            + atattr(c['ID']) + '">查看建设规划<span aria-hidden="true">↗</span></button></div>')


def b_market(c):
    # v29：电商大盘翻页卡——页签 + 页容器；页内站点列（末值/环比同比/走势/结构指标）由渲染器79_market.js按DDATA填充
    conf = atattr(json.dumps({k: c[k] for k in ('市场', '指标', '页名')}, ensure_ascii=False))
    tabs = ''.join(
        f'<button type="button" class="mtab{" on" if i == 0 else ""}" data-market-tab="{i}" data-market-pid="{atattr(p["P"])}" '
        f'aria-pressed="{"true" if i == 0 else "false"}"><i class="mdot" aria-hidden="true"></i>{atattr(p["名称"])}'
        f'<small>{atattr(p.get("英文", ""))}</small></button>'
        for i, p in enumerate(c['页面']))
    pages = ''.join(
        f'<section class="market-page" data-market-pid="{atattr(p["P"])}" data-market-name="{atattr(p["名称"])}" '
        f'aria-label="{atattr(p["名称"] + " · 电商大盘")}"></section>'
        for p in c['页面'])
    return (b_top(c)
            + f'<div class="market" data-market data-market-config="{conf}">'
              f'<div class="market-tabs" role="group" aria-label="选择{atattr(c["页名"])}">{tabs}</div>'
              f'<div class="market-pages">{pages}</div></div>'
            + b_foot(c))


def _topic_link(url, label, cls='topic-source-link'):
    href = safe_http_url(url)
    if not href:
        return ''
    return (f'<a class="{atattr(cls)}" href="{atattr(href)}" target="_blank" '
            f'rel="noopener noreferrer">{escape(label)} <span aria-hidden="true">↗</span></a>')


def _topic_verify_chip(status):
    st_low = str(status or '').strip().lower()
    if st_low == 'pass':
        raise ValueError('专题条目禁止出现伪造的 verification_status: pass')
    if st_low == 'verified_official':
        return '<span class="topic-verify is-official">官方来源</span>'
    if st_low == 'verified_public':
        return '<span class="topic-verify is-public">公开来源</span>'
    if st_low == 'unverified':
        return '<span class="topic-verify is-unverified">待核实</span>'
    return ''


def _topic_empty_block(cid, message=None):
    msg = message or f'尚未在 看板/分析配置/专题模块.json 中写入本专题（{cid}）的核验条目；当前仅展示模块结构、联动入口与使用边界，不填充示例数据。'
    return (f'<div class="topic-empty" role="status">'
            f'<span class="topic-empty-tag">等待数据写入</span>'
            f'<p>{escape(msg)}</p></div>')


def _topic_fmt_num(value):
    if value is None or value == '' or str(value).lower() == 'not_found':
        return '暂未查得'
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if abs(value) >= 1000:
            return f'{value:,.2f}' if not float(value).is_integer() else f'{int(value):,}'
        if abs(value) >= 10:
            return f'{value:,.2f}'
        return f'{value:,.4f}'.rstrip('0').rstrip('.')
    return str(value)


def _topic_event_status(item, cutoff=''):
    explicit = str(item.get('status') or '').strip()
    if explicit in _TOPIC_EVENT_STATUSES:
        return explicit
    v_low = str(item.get('verification_status') or '').strip().lower()
    if v_low == 'unverified':
        return '待核实'
    eff = str(item.get('effective_date') or '').strip()
    dt = str(item.get('date') or '').strip()
    if cutoff and eff and eff > cutoff:
        return '预告'
    if cutoff and dt and dt > cutoff:
        return '预告'
    if v_low in ('verified_official', 'verified_public'):
        return '已确认事实'
    return '待核实'


def _topic_std_status(item):
    for key in ('status', 'rule_maturity'):
        val = str(item.get(key) or '').strip()
        if val in _TOPIC_STD_STATUSES:
            return val
    return '已发布标准'


def _render_events_timeline(cid, data):
    items = data.get('items') or data.get('events') or []
    if not isinstance(items, list) or not items:
        return _topic_empty_block(cid)
    cutoff = str(data.get('cutoff_date') or '').strip()
    grouped = {st: [] for st in _TOPIC_EVENT_STATUSES}
    for raw in items:
        if not isinstance(raw, dict):
            continue
        _check_topic_forbidden(raw, f'{cid}.events', check_all_strings=False)
        st = _topic_event_status(raw, cutoff)
        grouped[st].append(raw)
    total = sum(len(v) for v in grouped.values())
    if not total:
        return _topic_empty_block(cid)
    chips = [f'<button type="button" class="topic-pill is-active" data-topic-filter="all" data-filter-group="status" aria-pressed="true">全部 <b>{total}</b></button>']
    for st in _TOPIC_EVENT_STATUSES:
        cnt = len(grouped[st])
        if cnt:
            chips.append(
                f'<button type="button" class="topic-pill" data-topic-filter="{atattr(st)}" data-filter-group="status" aria-pressed="false">{escape(st)} <b>{cnt}</b></button>'
            )
    filter_bar = (f'<div class="topic-filter-bar" role="group" aria-label="按确认状态筛选">'
                  f'<div class="topic-pill-group">{"".join(chips)}</div>'
                  f'<span class="topic-filter-count" aria-live="polite">显示 {total} / {total} 项</span></div>')
    status_cls = {'已确认事实': 'is-fact', '预告': 'is-preview', '待核实': 'is-pending'}
    groups_html = []
    for st in _TOPIC_EVENT_STATUSES:
        rows = grouped[st]
        if not rows:
            continue
        item_html = []
        for it in rows:
            dt = str(it.get('date') or it.get('event_date') or '').strip()
            eff = str(it.get('effective_date') or '').strip()
            date_txt = dt or eff or '日期待补'
            if eff and dt and eff != dt:
                date_txt = f'{dt} · 节点 {eff}'
            cat = str(it.get('category') or '').strip()
            title = str(it.get('title') or '未命名事件').strip()
            summary = str(it.get('summary') or '').strip()
            follow = str(it.get('follow_up') or it.get('local_delta_status') or '').strip()
            src_name = str(it.get('source_name') or '查看来源').strip()
            links = ''.join(filter(None, [
                _topic_link(it.get('source_url'), src_name),
                _topic_link(it.get('secondary_url'), '补充出处'),
            ]))
            if not links and src_name and src_name != '查看来源':
                links = f'<span class="topic-source-plain">{escape(src_name)}</span>'
            item_html.append(
                f'<article class="topic-event-item" data-status="{atattr(st)}">'
                f'<div class="topic-event-meta">'
                f'<span class="topic-date">{escape(date_txt)}</span>'
                + (f'<span class="topic-cat-tag">{escape(cat)}</span>' if cat else '')
                + _topic_verify_chip(it.get('verification_status'))
                + '</div>'
                f'<h4 class="topic-item-title">{escape(title)}</h4>'
                + (f'<p class="topic-item-body">{escape(summary)}</p>' if summary else '')
                + (f'<p class="topic-item-follow"><b>跟进/增量：</b>{escape(follow)}</p>' if follow else '')
                + (f'<div class="topic-item-links">{links}</div>' if links else '')
                + '</article>'
            )
        groups_html.append(
            f'<div class="topic-event-group" data-topic-status-group="{atattr(st)}">'
            f'<div class="topic-group-head {status_cls[st]}"><span class="topic-group-dot" aria-hidden="true"></span>'
            f'<strong>{escape(st)}</strong><small>{len(rows)} 条</small></div>'
            f'<div class="topic-event-list">{"".join(item_html)}</div></div>'
        )
    no_match = '<p class="topic-no-match" hidden>当前筛选条件下无匹配事件。</p>'
    return filter_bar + f'<div class="topic-event-groups">{"".join(groups_html)}</div>' + no_match


def _render_embed_peer_matrix(cid, data):
    period_summary = str(data.get('period_summary') or '2026Q3 累计业绩 / 2025 年报周转与 CR5 / 2026H1 主营构成（分栏隔离）').strip()
    entities = data.get('entity_order') or [
        '安克创新 300866', '奥海科技 002993', '佳禾智能 300793', '海能实业 300787', '绿联科技 301606'
    ]
    bases = data.get('time_bases') or [
        {'key': 'ytd', 'label': '累计 ytd', 'desc': '同报告期末累计营收与归母净利，跨零不排增速'},
        {'key': 'quarter', 'label': '单季 quarter', 'desc': '同财年相邻累计差分还原单季规模与同比'},
        {'key': 'ttm', 'label': '近四季 ttm', 'desc': '上年全年 + 本期累计 − 上年同期累计'}
    ]
    highlights = data.get('highlights') or data.get('notes') or []
    ent_chips = ''.join(f'<span class="topic-entity-chip">{escape(str(e))}</span>' for e in entities if str(e).strip())
    basis_cards = ''.join(
        f'<button type="button" class="topic-basis-card" data-topic-jump="peerMatrix" data-peer-tab="income" data-peer-basis="{atattr(str(b.get("key") or "ytd"))}">'
        f'<span class="topic-basis-kicker">{escape(str(b.get("label") or ""))}</span>'
        f'<span class="topic-basis-desc">{escape(str(b.get("desc") or ""))}</span>'
        f'<span class="topic-basis-go">切换并聚焦 ↑</span></button>'
        for b in bases if isinstance(b, dict)
    )
    hl_html = ''
    if isinstance(highlights, list) and highlights:
        rows = []
        for h in highlights:
            if not isinstance(h, dict):
                continue
            _check_topic_forbidden(h, f'{cid}.highlights', check_all_strings=False)
            rows.append(
                f'<li><b>{escape(str(h.get("title") or ""))}</b>'
                f'<span>{escape(str(h.get("detail") or h.get("text") or ""))}</span>'
                + (f'<small>{escape(str(h.get("period") or ""))}</small>' if h.get('period') else '')
                + '</li>'
            )
        if rows:
            hl_html = f'<ul class="topic-highlight-list">{"".join(rows)}</ul>'
    elif not data:
        hl_html = '<p class="topic-sub-note">尚未写入额外摘要评注；本卡直接复用上方五强同口径矩阵，不重复构建双份 DOM 或假数据。</p>'

    return (
        '<div class="topic-peer-shell">'
        f'<div class="topic-peer-summary">'
        f'<div class="topic-peer-period"><span class="topic-meta-k">同报告期口径</span><strong>{escape(period_summary)}</strong></div>'
        f'<div class="topic-entity-strip" aria-label="五强固定顺序">{ent_chips}</div>'
        f'{hl_html}'
        '</div>'
        '<div class="topic-peer-bases" aria-label="三套时间基础快捷联动">'
        f'{basis_cards}'
        '</div>'
        '<div class="topic-link-cta-row">'
        '<button type="button" class="topic-jump-btn" data-topic-jump="peerMatrix">聚焦上方五强同口径矩阵 ↑</button>'
        '<button type="button" class="topic-jump-btn is-secondary" data-topic-jump="peerMatrix" data-peer-tab="annual">跳至 2025 年报周转与 CR5 ↑</button>'
        '<button type="button" class="topic-jump-btn is-secondary" data-topic-jump="peerMatrix" data-peer-tab="segment">跳至 2026H1 主营构成 ↑</button>'
        '</div></div>'
    )


def _render_cost_pressure(cid, data):
    snap_badge = str(data.get('snapshot_label') or '外部最新参考 · 独立于 12-18 受控快照').strip()
    rows = data.get('rows') or []
    notes = data.get('transmission_notes') or data.get('diagnostics') or []
    note_items = []
    if isinstance(notes, list):
        for n in notes:
            if isinstance(n, dict):
                note_items.append(f'<li><b>{escape(str(n.get("title") or "观察"))}</b>：{escape(str(n.get("text") or n.get("detail") or ""))}</li>')
            elif isinstance(n, str) and n.strip():
                note_items.append(f'<li>{escape(n.strip())}</li>')
    if not note_items:
        note_items = [
            '<li><b>联动诊断</b>：外盘伦铜折人民币分解、20d/60d 收益波动比与四张期现表历史覆盖率，请直达上方受控诊断面板核对。</li>',
            '<li><b>边界声明</b>：公开商品/汇率参考值仅用于行业背景对比，不篡改 12-18 CSV 原件，也不等同公司采购成本或毛利测算。</li>'
        ]
    side_html = (
        '<aside class="topic-cost-side">'
        f'<span class="topic-ref-badge">{escape(snap_badge)}</span>'
        '<h4 class="topic-side-title">外盘折算 / 波动比 / 期现覆盖联动</h4>'
        f'<ul class="topic-side-list">{"".join(note_items)}</ul>'
        '<div class="topic-side-actions">'
        '<button type="button" class="topic-jump-btn" data-topic-jump="fxCostPanel">聚焦上方外盘折算与期现诊断 ↑</button>'
        '<button type="button" class="topic-jump-btn is-secondary" data-topic-jump="fxCostPanel" data-fx-horizon="7d">切换 7 日历日对照 ↑</button>'
        '</div></aside>'
    )
    if not isinstance(rows, list) or not rows:
        table_html = f'<div class="topic-cost-table-side">{_topic_empty_block(cid)}</div>'
    else:
        trs = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            _check_topic_forbidden(row, f'{cid}.rows', check_all_strings=False)
            name = str(row.get('name') or '未命名品种').strip()
            qtype = str(row.get('quote_type') or '').strip()
            latest_val = _topic_fmt_num(row.get('latest_value'))
            unit = str(row.get('unit') or '').strip()
            latest_dt = str(row.get('latest_date') or '—').strip()
            base_dt = str(row.get('baseline_1218_date') or '12-18').strip()
            base_val = row.get('baseline_1218_value')
            diff_pct = row.get('diff_pct')
            if isinstance(diff_pct, (int, float)) and not isinstance(diff_pct, bool):
                d_cls = 'is-up' if diff_pct > 0 else ('is-down' if diff_pct < 0 else 'is-flat')
                arrow = '▲ ' if diff_pct > 0 else ('▼ ' if diff_pct < 0 else '— ')
                diff_html = f'<span class="topic-delta {d_cls}">{arrow}{diff_pct:+.2f}%</span>'
                if base_val is not None:
                    diff_html += f'<small class="topic-base-note">基准 {_topic_fmt_num(base_val)}（{escape(base_dt)}）</small>'
            else:
                diff_html = '<span class="topic-delta is-flat">无同口径基准</span>'
            src_name = str(row.get('source_name') or '公开来源').strip()
            src_link = _topic_link(row.get('source_url'), src_name, cls='topic-table-link')
            src_cell = src_link if src_link else f'<span class="topic-source-plain">{escape(src_name)}</span>'
            trs.append(
                '<tr>'
                f'<td><strong>{escape(name)}</strong>' + (f'<small class="topic-cell-sub">{escape(qtype)}</small>' if qtype else '') + '</td>'
                f'<td class="topic-num"><b>{escape(latest_val)}</b>' + (f' <small>{escape(unit)}</small>' if unit and latest_val != '暂未查得' else '') + '</td>'
                f'<td class="topic-date-cell">{escape(latest_dt)}</td>'
                f'<td>{diff_html}</td>'
                f'<td class="topic-src-cell">{_topic_verify_chip(row.get("verification_status"))}{src_cell}</td>'
                '</tr>'
            )
        if not trs:
            table_html = f'<div class="topic-cost-table-side">{_topic_empty_block(cid)}</div>'
        else:
            table_html = (
                '<div class="topic-cost-table-side">'
                '<div class="topic-table-head"><strong>最新公开商品与汇率参考对照表</strong>'
                f'<small>共 {len(trs)} 项 · 与 12-18 受控快照严格隔离</small></div>'
                '<div class="topic-table-wrap" tabindex="0" role="region" aria-label="最新公开商品与汇率参考对照表">'
                '<table class="topic-table"><thead><tr>'
                '<th>品种 / 报价类型</th><th>最新参考值</th><th>报价日</th><th>较 12-18 快照</th><th>核验与公开来源</th>'
                f'</tr></thead><tbody>{"".join(trs)}</tbody></table></div></div>'
            )
    return f'<div class="topic-cost-layout">{side_html}{table_html}</div>'


def _render_theme_matrix(cid, data):
    items = data.get('items') or data.get('themes') or []
    if not isinstance(items, list) or not items:
        return _topic_empty_block(cid)
    clean_items = []
    categories = []
    keyword_counts = {}
    for raw in items:
        if not isinstance(raw, dict):
            continue
        _check_topic_forbidden(raw, f'{cid}.items', check_all_strings=False)
        cat = str(raw.get('category') or '通用').strip()
        if cat not in categories:
            categories.append(cat)
        tags = raw.get('tags') or []
        if isinstance(tags, str):
            tags = [t.strip() for t in re.split(r'[,，/、\s]+', tags) if t.strip()]
        tags = [str(t).strip() for t in tags if str(t).strip()]
        for t in tags:
            keyword_counts[t] = keyword_counts.get(t, 0) + 1
        clean_items.append((raw, cat, tags))
    if not clean_items:
        return _topic_empty_block(cid)

    cloud_raw = data.get('keywords') or data.get('tags') or []
    cloud = []
    if isinstance(cloud_raw, list) and cloud_raw:
        for entry in cloud_raw:
            if isinstance(entry, dict) and str(entry.get('label') or '').strip():
                lbl = str(entry['label']).strip()
                cloud.append((lbl, entry.get('count', keyword_counts.get(lbl, ''))))
            elif isinstance(entry, str) and entry.strip():
                lbl = entry.strip()
                cloud.append((lbl, keyword_counts.get(lbl, '')))
    else:
        cloud = sorted(keyword_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:12]

    total = len(clean_items)
    cat_pills = [f'<button type="button" class="topic-pill is-active" data-topic-filter="all" data-filter-group="category" aria-pressed="true">全部品类 <b>{total}</b></button>']
    for cat in categories:
        cnt = sum(1 for _, c_val, _ in clean_items if c_val == cat)
        cat_pills.append(
            f'<button type="button" class="topic-pill" data-topic-filter="{atattr(cat)}" data-filter-group="category" aria-pressed="false">{escape(cat)} <b>{cnt}</b></button>'
        )
    kw_bar = ''
    if cloud:
        kw_pills = ['<button type="button" class="topic-cloud-pill is-active" data-topic-filter="all" data-filter-group="keyword" aria-pressed="true">全部热词</button>']
        for lbl, cnt in cloud:
            cnt_html = f' <small>{escape(str(cnt))}</small>' if cnt not in ('', None) else ''
            kw_pills.append(
                f'<button type="button" class="topic-cloud-pill" data-topic-filter="{atattr(lbl)}" data-filter-group="keyword" aria-pressed="false">#{escape(lbl)}{cnt_html}</button>'
            )
        kw_bar = f'<div class="topic-cloud-row" role="group" aria-label="按场景热词快筛">{"".join(kw_pills)}</div>'

    filter_bar = (
        '<div class="topic-filter-stack">'
        f'<div class="topic-filter-bar" role="group" aria-label="按品类筛选">'
        f'<div class="topic-pill-group">{"".join(cat_pills)}</div>'
        f'<span class="topic-filter-count" aria-live="polite">显示 {total} / {total} 项</span></div>'
        f'{kw_bar}</div>'
    )
    cards_html = []
    for it, cat, tags in clean_items:
        scenario = str(it.get('scenario') or '').strip()
        title = str(it.get('pain_point') or it.get('title') or '未命名体验问题').strip()
        evidence = str(it.get('evidence') or it.get('summary') or '').strip()
        sample = str(it.get('sample_scope') or '未注明样本范围').strip()
        hypo = str(it.get('hypothesis') or '').strip()
        src_name = str(it.get('source_name') or '查看公开出处').strip()
        src_link = _topic_link(it.get('source_url'), src_name)
        tag_chips = ''.join(f'<span class="topic-mini-tag">{escape(t)}</span>' for t in tags[:5])
        cards_html.append(
            f'<article class="topic-theme-card" data-category="{atattr(cat)}" data-keywords="{atattr("|".join(tags))}">'
            '<div class="topic-theme-top">'
            f'<span class="topic-cat-tag">{escape(cat)}</span>'
            + (f'<span class="topic-scenario-tag">{escape(scenario)}</span>' if scenario else '')
            + _topic_verify_chip(it.get('verification_status'))
            + '</div>'
            f'<h4 class="topic-item-title">{escape(title)}</h4>'
            + (f'<p class="topic-item-body"><b>公开证据：</b>{escape(evidence)}</p>' if evidence else '')
            + f'<p class="topic-item-meta"><b>样本范围：</b>{escape(sample)}</p>'
            + (f'<p class="topic-item-hypo"><b>待验证假设：</b>{escape(hypo)}</p>' if hypo else '')
            + (f'<div class="topic-mini-tags">{tag_chips}</div>' if tag_chips else '')
            + '<div class="topic-theme-foot"><span class="topic-anon-badge">匿名归纳 · 非发生率</span>' + src_link + '</div>'
            '</article>'
        )
    no_match = '<div class="topic-no-match" hidden>当前品类与热词组合无匹配主题。<button type="button" class="topic-reset-btn" data-topic-reset="1">重置筛选</button></div>'
    return filter_bar + f'<div class="topic-theme-grid">{"".join(cards_html)}</div>' + no_match


def _render_standards_tracker(cid, data):
    items = data.get('items') or data.get('standards') or []
    if not isinstance(items, list) or not items:
        return _topic_empty_block(cid)
    clean_items = []
    counts = {st: 0 for st in _TOPIC_STD_STATUSES}
    for raw in items:
        if not isinstance(raw, dict):
            continue
        _check_topic_forbidden(raw, f'{cid}.standards', check_all_strings=False)
        st = _topic_std_status(raw)
        counts[st] = counts.get(st, 0) + 1
        clean_items.append((raw, st))
    total = len(clean_items)
    if not total:
        return _topic_empty_block(cid)

    status_cls = {
        '正式生效': 'is-active',
        '已发布标准': 'is-published',
        '公开征求意见': 'is-draft',
        '厂商宣传': 'is-vendor',
    }
    pills = [f'<button type="button" class="topic-pill is-active" data-topic-filter="all" data-filter-group="status" aria-pressed="true">全部状态 <b>{total}</b></button>']
    for st in _TOPIC_STD_STATUSES:
        if counts.get(st):
            pills.append(
                f'<button type="button" class="topic-pill" data-topic-filter="{atattr(st)}" data-filter-group="status" aria-pressed="false">{escape(st)} <b>{counts[st]}</b></button>'
            )
    filter_bar = (
        f'<div class="topic-filter-bar" role="group" aria-label="按生效状态筛选">'
        f'<div class="topic-pill-group">{"".join(pills)}</div>'
        f'<span class="topic-filter-count" aria-live="polite">显示 {total} / {total} 项</span></div>'
    )
    rows = []
    for it, st in clean_items:
        title = str(it.get('standard') or it.get('title') or '未命名标准').strip()
        domain = str(it.get('domain') or it.get('category') or '').strip()
        issuer = str(it.get('issuer') or it.get('organization') or '').strip()
        rel_dt = str(it.get('release_date') or '').strip()
        eff_dt = str(it.get('effective_date') or '').strip()
        cats = it.get('related_categories') or []
        if isinstance(cats, list):
            cats_txt = ' / '.join(str(x).strip() for x in cats if str(x).strip())
        else:
            cats_txt = str(cats).strip()
        summary = str(it.get('summary') or '').strip()
        links = ''.join(filter(None, [
            _topic_link(it.get('source_url'), str(it.get('source_name') or '标准/公告原文')),
            _topic_link(it.get('secondary_url'), '补充目录/链接'),
        ]))
        date_parts = []
        if rel_dt:
            date_parts.append(f'发布 {rel_dt}')
        if eff_dt:
            date_parts.append(f'节点/生效 {eff_dt}')
        rows.append(
            f'<article class="topic-std-item {status_cls[st]}" data-status="{atattr(st)}">'
            '<div class="topic-std-rail" aria-hidden="true"><span class="topic-std-node"></span></div>'
            '<div class="topic-std-card">'
            '<div class="topic-std-top">'
            f'<span class="topic-std-status {status_cls[st]}">{escape(st)}</span>'
            + (f'<span class="topic-cat-tag">{escape(domain)}</span>' if domain else '')
            + (f'<span class="topic-issuer">{escape(issuer)}</span>' if issuer else '')
            + _topic_verify_chip(it.get('verification_status'))
            + (f'<span class="topic-date">{" · ".join(escape(p) for p in date_parts)}</span>' if date_parts else '')
            + '</div>'
            f'<h4 class="topic-item-title">{escape(title)}</h4>'
            + (f'<p class="topic-item-body">{escape(summary)}</p>' if summary else '')
            + '<div class="topic-std-foot">'
            + (f'<span class="topic-rel-cats">关联品类：{escape(cats_txt)}</span>' if cats_txt else '<span></span>')
            + (f'<div class="topic-item-links">{links}</div>' if links else '')
            + '</div></div></article>'
        )
    no_match = '<p class="topic-no-match" hidden>当前生效状态下无匹配条目。</p>'
    return filter_bar + f'<div class="topic-std-timeline">{"".join(rows)}</div>' + no_match


def b_topic(c, topic_data=None):
    """Wave 5-F 可扩展专题模块服务端静态渲染（断网离线与关 JS 均完整可读）。"""
    cid = c['ID']
    mode = c['专题模式']
    data = topic_data if isinstance(topic_data, dict) else {}
    _check_topic_forbidden(data, f'{cid}.topic_data', check_all_strings=False)

    reserved = c.get('预留编号') or ''
    code_meta = escape(c['模块编号'] + (' · ' + reserved if reserved else ''))
    cutoff = str(data.get('cutoff_date') or data.get('updated_at') or '').strip()
    purpose = str(data.get('summary') or c.get('用途') or c.get('说明') or '').strip()
    source_note = str(data.get('source_note') or c.get('来源说明') or '').strip()
    boundary = str(data.get('usage_boundary') or c.get('使用边界') or '').strip()
    data_gaps = data.get('data_gaps') if isinstance(data.get('data_gaps'), list) else []

    if mode in LOCAL_TOPICS:
        if data:
            raise ValueError(f'{cid} 本地专题只能复用同批快照，不能另填一套数字')
        body_html = ('<div class="da-scope dept-observation" data-local-topic="' + atattr(mode) + '">'
                     '<p class="da-note">交互视图需启用脚本并加载本页资料。可展开下方说明核对统计范围。</p></div>')
    elif mode == 'events_timeline':
        body_html = _render_events_timeline(cid, data)
    elif mode == 'embed_peer_matrix':
        body_html = _render_embed_peer_matrix(cid, data)
    elif mode == 'cost_pressure':
        body_html = _render_cost_pressure(cid, data)
    elif mode == 'theme_matrix':
        body_html = _render_theme_matrix(cid, data)
    elif mode == 'standards_tracker':
        body_html = _render_standards_tracker(cid, data)
    else:
        raise ValueError(f'{cid} 未知专题模式：{mode!r}')

    gap_html = ''
    if data_gaps:
        gap_lis = ''.join(f'<li>{escape(str(g))}</li>' for g in data_gaps if str(g).strip())
        if gap_lis:
            gap_html = f'<div class="topic-gaps"><b>已知缺口：</b><ul>{gap_lis}</ul></div>'

    footer = '随本页资料计算' if mode in LOCAL_TOPICS else '已收录的专题资料'
    return (
        '<div class="card-top topic-card-top">'
        f'<span class="t">{escape(c["卡名"])}</span>'
        '<div class="card-tools">'
        f'<span class="topic-code-tag">{code_meta}</span>'
        + (f'<span class="topic-cutoff-tag">截至 {escape(cutoff)}</span>' if cutoff else '')
        + f'<span class="chip c-topic">{escape(c["状态文案"])}</span>'
        '</div></div>'
        + (f'<p class="topic-purpose desc">{escape(purpose)}</p>' if purpose else '')
        + f'<div class="topic-body">{body_html}</div>'
        + '<details class="topic-boundary"><summary>来源说明与使用边界</summary>'
        + f'<p><b>来源说明：</b>{escape(source_note)}</p>'
        + f'<p><b>使用边界：</b>{escape(boundary)}</p>'
        + gap_html
        + '</details>'
        + '<div class="foot topic-foot">'
        + f'<span class="topic-foot-meta">{escape(c["模块编号"])} · {footer}</span>'
        + '<button type="button" class="detail-open" data-detail-module="'
        + atattr(cid) + '">查看专题详情与边界<span aria-hidden="true">↗</span></button>'
        + '</div>'
    )


def card_html(c, slot=None):
    t = c['类型']
    if t == 'cco':
        return b_cco(c)
    cls = ['card'] + (c.get('类修饰') or []) + ([f'c{c["跨列"]}'] if c.get('跨列') else [])
    if t == 'planned':
        cls.append('planned-card')
    elif t == 'market':
        cls.append('market-card')
    elif t == 'topic':
        cls.extend(['topic-card', 'topic-mode-' + c['专题模式']])
    dk = ' '.join(Pn(p) for p in [c['主数据']] + (c.get('关联数据') or []) if p)
    css = ';'.join(p for p in [(c.get('卡片样式') or '').rstrip(';'), slot or ''] if p)
    attrs = (st(css)
             + ' data-card-kind="' + atattr(t) + '"'
             + (' data-article-navigation="external"' if t == 'review' or c.get('资讯键') else '')
             + (f' data-mid="{atattr(c["ID"])}"' if c.get('ID') else '')
             + source_attrs(c)
             + (f' data-k="{dk}"' if dk else '')
             + (' data-change="none"' if c.get('显示前值变化') is False else '')
             + (' data-trend="none"' if c.get('显示趋势') is False else '')
             + (' data-module-status="planned" data-planned-id="' + atattr(c.get('预留编号', '')) + '"' if t == 'planned' else '')
             + (' data-module-status="built" data-planned-id="' + atattr(c.get('预留编号', '')) + '" data-topic-mode="' + atattr(c['专题模式']) + '"' if t == 'topic' else '')
             + (f' data-news="{atattr(c["资讯键"])}"' if c.get('资讯键') else ''))
    if t == 'planned':
        inner = b_planned(c)
    elif t == 'topic':
        payload = TOPIC_DATA_MAP.get(c['ID']) or TOPIC_DATA_MAP.get(c['模块编号']) or {}
        inner = b_topic(c, payload)
    elif t == 'market':
        inner = b_market(c)
    elif t == 'strip':
        inner = b_strip(c)
    elif t == 'hlines':
        inner = b_hlines(c)
    elif t == 'kpi':
        after = bool(c.get('副标题在图后'))
        inner = (b_top(c) + b_val(c) + b_sub(c, after=False) + b_multi(c)
                 + b_charts(c) + b_sub(c, after=True) + b_statlines(c) + b_foot(c))
    elif t == 'desc':
        inner = b_top(c) + b_val(c) + b_sub(c) + b_chips(c) + b_desc(c) + b_btn(c) + b_foot(c)
    elif t == 'list':
        inner = b_top(c) + b_tllist(c) + b_desc(c) + b_chips(c) + b_feed(c) + b_topsub(c) + b_foot(c)  # v18.5：list卡支持说明/链接组（P16/P20议息日历解读入口）
    elif t == 'multi':
        inner = b_top(c) + b_multi(c) + b_foot(c)
    elif t == 'share':
        inner = b_top(c) + b_share(c) + b_foot(c)
    elif t == 'review':
        inner = b_top(c) + b_review(c) + b_foot(c)
    elif t == 'ring':
        inner = b_top(c) + b_ring(c) + b_foot(c)
    else:
        raise SystemExit(f'{c["ID"]}：无法渲染的卡型 {t}')
    if c.get('使用提示') and t != 'planned' and t != 'topic':
        inner += '<p class="research-note">' + escape(c['使用提示']) + '</p>'
    if t != 'planned' and t != 'review' and t != 'topic' and not c.get('资讯键'):
        label = ('查看产品与拆解' if t == 'review' else '查看榜单样本' if c.get('榜单')
                 else '查看趋势与数据' if (c.get('图表组') or c.get('多品类') or t in {'share', 'ring', 'strip'})
                 else '查看资讯与来源' if c.get('资讯键') else '查看说明与来源')
        # v29：翻页卡一卡多词条，详情只展开当前页词条；按钮文案与P号由79_market.js随翻页更新
        detail_pid = (' data-detail-pid="' + atattr(c['主数据']) + '"') if t == 'market' else ''
        inner += ('<div class="card-action-row"><button type="button" class="detail-open" data-detail-module="'
                  + atattr(c['ID']) + '"' + detail_pid + '>' + label + '<span aria-hidden="true">↗</span></button></div>')
    return f'<div class="{" ".join(cls)}"{attrs}>{inner}</div>'

# ============ 板块拼装 ============


def render_sections(layout, use_layout_columns=False):
    sections = []
    for r in layout:
        if r['类型'] == 'S':
            sections.append({'meta': r, 'body': []})
        elif sections:
            sections[-1]['body'].append(r)
        else:
            # v18.8：首个S板块行之前的布局行旧行为是静默丢弃——直接报错防改表踩坑
            raise SystemExit(f'布局第{r.get("序号")}行（{r["类型"]} {r["引用"]}）位于第一个S板块行之前，无处挂载')

    out = []
    for sec in sections:
        meta, body = dict(sec['meta']), sec['body']
        if not meta['角标']:
            group = [CARDS[item['引用']] for item in body if item['类型'] == 'C']
            planned = sum(card['类型'] == 'planned' for card in group)
            sources = set().union(*(CARD_PIDS[card['ID']] for card in group))
            totals = [f'{len(group) - planned} 个模块', f'{len(sources)} 个来源词条']
            if planned:
                totals.append(f'{planned} 个规划位')
            meta['角标'] = ' · '.join(totals)
        out.append(f'<section class="mod" id="{meta["引用"]}">')
        out.append('  <div class="sec-head"><div class="sec-no">%s</div><div><h2>%s</h2><p>%s</p></div><div class="sec-meta">%s</div></div>'
                   % (meta['编号'], meta['标题'], meta['副标题'], meta['角标']))
        companies = [r for r in body if r['类型'] == 'P']
        row_open = wall_open = panel_open = tabs_done = False
        stack = None        # (堆叠名, span, 容器样式)
        stack_open = False
        slot_line, slot_fill = 1, 0   # v14固定槽位：行内当前网格行 / 已占列数

        def close_row():
            nonlocal row_open, wall_open, stack, stack_open, panel_open, slot_line, slot_fill
            if stack_open:
                out.append('  </div>')
                stack_open = False
            stack = None  # 待用的堆叠容器定义一并失效
            if row_open:
                out.append('  </div>')
                row_open = False
            if wall_open:
                out.append('  </div>')
                wall_open = False
            slot_line, slot_fill = 1, 0

        for r in body:
            t = r['类型']
            if t == 'G':
                close_row()
                if panel_open:
                    out.append('  </div>')
                    panel_open = False
                out.append(f'  <h3 class="grp">{r["引用"]}</h3>')
            elif t == 'P':
                close_row()
                if panel_open:
                    out.append('  </div>')
                    panel_open = False
                if not tabs_done:
                    btns = []
                    for i, co in enumerate(companies):
                        on = ' on' if i == 0 else ''
                        btns.append(f'<button class="cotab{on}" data-cotab="{co["引用"]}">{co["引用"]} <small>{co["代码"]}</small></button>')
                    out.append(f'  <div class="co-tabs" id="coTabs-{meta["引用"]}" role="group" aria-label="选择公司">{"".join(btns)}</div>')
                    tabs_done = True
                hidden = ' hidden' if r.get('隐藏') == '是' else ''
                out.append(f'  <div class="co-panel" data-copanel="{r["引用"]}"{hidden}>')
                panel_open = True
            elif t == 'R':
                close_row()
                if r.get('容器') == '卡墙':
                    out.append('  <div class="crow">')
                    wall_open = True
            elif t == 'K':
                # 行内堆叠容器（如 议息双卡 flex c4）：先确保所在行已打开
                if not row_open:
                    out.append('  <div class="row">')
                    row_open = True
                    slot_line, slot_fill = 1, 0
                stack = (r['堆叠'], r.get('跨列') or '', r.get('容器样式', ''))
            elif t == 'C':
                cfg = CARDS.get(r['引用'])
                if cfg is None:
                    raise SystemExit(f'布局.csv 引用了不存在的卡片：{r["引用"]}')
                if use_layout_columns and r.get('跨列'):
                    cfg = dict(cfg, 跨列=int(r['跨列']))
                if wall_open:
                    out.append('    ' + card_html(cfg))
                elif r.get('堆叠'):
                    if stack is None:
                        stack = (r['堆叠'], str(r.get('跨列') or cfg['跨列']), '')
                    if not stack_open:
                        span_k = int(stack[1]) if str(stack[1]).strip().isdigit() else 0
                        slot_k = None
                        if span_k > 0:
                            if slot_fill + span_k > 12:
                                slot_line += 1
                                slot_fill = 0
                            slot_k = f'grid-column:span {span_k};grid-row:{slot_line}'
                            slot_fill += span_k
                        css_k = ';'.join(p for p in [(stack[2] or '').rstrip(';'), slot_k or ''] if p)
                        out.append(f'  <div class="c{stack[1]}"{st(css_k)}>')
                        stack_open = True
                    out.append('    ' + card_html(cfg))
                else:
                    if not row_open:
                        out.append('  <div class="row">')
                        row_open = True
                        slot_line, slot_fill = 1, 0
                    span = cfg.get('跨列') or 0
                    slot = None
                    if span > 0:
                        if slot_fill + span > 12:
                            slot_line += 1
                            slot_fill = 0
                        slot = f'grid-column:span {span};grid-row:{slot_line}'
                        slot_fill += span
                    out.append('    ' + card_html(cfg, slot))
        close_row()
        if panel_open:
            out.append('</div>')
        out.append('</section>')

    sections_html = '\n'.join(x for x in out if x != '' and not x.startswith('<!--stack:'))

    return sections_html, sections

# ============ 溯源注册表（v17：由 看板数据固化/溯源表.csv 注入骨架，替代内嵌PROV） ============
PROV_CSV = os.path.join(os.path.dirname(BASE), '看板数据固化', '溯源表.csv')
with open(PROV_CSV, encoding='utf-8-sig', newline='') as f:
    _prov_rows = sorted(csv.DictReader(f), key=lambda r: int(r['P号'][1:]))
PROV = [{'id': int(r['P号'][1:]), 'cat': r['板块'], 'sub': r['分组'], 'title': r['词条'],
         'source': r['来源'], 'url': r['来源URL'], 'desc': r['条目说明'], 'freq': r['频率'],
         'status': r['状态'], 'locator': r.get('定位说明', ''), 'method': r['采集方式']}
        for r in _prov_rows]
PROV_URLS = {'P' + str(p['id']): p['url'] for p in PROV}
for pid, url in PROV_URLS.items():
    if url and not re.match(r'^https?://[^\s/]+', url, re.I):
        raise ValueError('溯源网址无效 ' + pid)

# ============ 注册页面组装 ============


def normalize_pid(value):
    m = re.fullmatch(r'P(\d+)', str(value))
    return 'P' + str(int(m.group(1))) if m else None


REG_PATH = os.path.join(os.path.dirname(BASE), '看板数据固化', '词条注册表.csv')
with open(REG_PATH, encoding='utf-8-sig', newline='') as f:
    REGISTRY = list(csv.DictReader(f))
registered_pids = {normalize_pid(record['P号']) for record in REGISTRY}
registered_pids.update('P' + str(source['id']) for source in PROV)
conflicting_plans = planned_numbers & registered_pids
if conflicting_plans:
    raise ValueError('规划预留编号已被正式词条占用：' + '、'.join(sorted(conflicting_plans)))
# 溯源表的“成功”仅记录历史访问结果。入口、停显和暂停状态以当前注册表和数据契约为准。
REG_STATUS = {record['P号']: record['状态'] for record in REGISTRY}
if set(REG_STATUS) != set(PROV_URLS) or len(REG_STATUS) != len(REGISTRY) or len(PROV_URLS) != len(PROV):
    raise ValueError('注册表和溯源表须逐键对应且无重复')
for source in PROV:
    key = 'P' + str(source['id'])
    status = REG_STATUS[key]
    if key in PAUSED_PIDS:
        source['status'] = '暂停采集'
    elif status in ('静态维护', '入口/受限'):
        source['status'] = status
    elif status in ('停显保留采集', '不展示(采集保留)'):
        source['status'] = '停显保留'
NEWS_PIDS = {}
for record in REGISTRY:
    for key in (record.get('资讯key') or '').split(';'):
        if key.strip():
            NEWS_PIDS.setdefault(key.strip(), set()).add(normalize_pid(record['P号']))


def module_pids(config):
    """数据键来自原模块嵌套配置及资讯键映射，不能把模块编号误当数据P号。"""
    if config.get('类型') in ('planned', 'topic'):
        return set()
    found = set()
    def visit(value):
        if isinstance(value, dict):
            for item in value.values():
                visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif isinstance(value, str):
            pid = normalize_pid(value)
            if pid:
                found.add(pid)
    visit(config)
    for key in (config.get('资讯键') or '').split(';'):
        found.update(NEWS_PIDS.get(key.strip(), set()))
    return found - {None}


CARD_PIDS = {cid: module_pids(c) for cid, c in CARDS.items()}
# 专题是可用模块，旧预留号只作追溯，不映射为采集任务。
CATALOG.check_cards(CARDS, CARD_PIDS, registered_pids)


def source_attrs(config):
    pids = sorted(CARD_PIDS.get(config.get('ID'), set()), key=lambda p: int(p[1:]))
    base = (' data-module-number="' + atattr(config['模块编号']) + '"'
            + ' data-legacy-mid="' + atattr(CATALOG.cards[config['ID']]['旧模块ID']) + '"')
    return base + (' data-source-pids="' + ' '.join(pids) + '"' if pids else '')


def read_layout(page):
    with open(os.path.join(BASE, page['布局']), encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f, strict=True)
        if not {'类型', '引用', '跨列', '编号', '标题', '副标题', '角标'}.issubset(reader.fieldnames or []):
            raise ValueError(page['ID'] + '布局表头缺失')
        layout = list(reader)
    seen_cards, seen_sections = set(), set()
    fixed_ids = {'dns-dash', 'appendix', 'dnav', 'provbtn', 'asof', 'toTop', 'themeToggle',
                 'workspaceOverview', 'deptLens', 'slaHealthMatrix', 'fxCostPanel', 'hr-talent', 'hr-talent-data',
                 'moduleSearch', 'moduleSearchResults', 'clearModuleSearch',
                 'readingSize', 'moduleDetail', 'detailTitle',
                 'pfCat', 'pfStatus', 'pfQ', 'provRows', 'provToggle', 'provSum', 'pfCount'}
    for row in layout:
        if None in row or any(value is None for value in row.values()):
            raise ValueError(page['ID'] + '布局列数不符')
        kind, ref = row['类型'], row['引用']
        if kind not in {'S', 'G', 'R', 'K', 'C', 'P'}:
            raise ValueError(f'{page["ID"]}未知布局类型：{kind}')
        if kind == 'S':
            if (not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]*', ref) or ref in fixed_ids
                    or ref.startswith(('coTabs-', 'card-', 'module-', 'prov-')) or ref in seen_sections):
                raise ValueError(f'{page["ID"]}板块ID无效或重复：{ref}')
            seen_sections.add(ref)
        if kind == 'C':
            if ref not in CARDS or ref in seen_cards:
                raise ValueError(f'{page["ID"]}模块不存在或重复：{ref}')
            seen_cards.add(ref)
        if kind in {'C', 'K'} and row['跨列'] and (not row['跨列'].isdigit() or not 1 <= int(row['跨列']) <= 12):
            raise ValueError(f'{page["ID"]}模块/堆叠跨列须为1~12：{ref}')
    if not seen_sections or not seen_cards:
        raise ValueError(page['ID'] + '必须含板块及模块')
    return layout


ENGINE = ''.join(open(fp, encoding='utf-8').read().rstrip() + '\n'
                 for fp in sorted(glob.glob(os.path.join(REN_DIR, '*.js'))))


def _embed_hr_talent(html):
    """只读取隔离工作区的同批画像。公共引擎和公共 data.js 不携带招聘明细。"""
    base = Path(BASE)
    profile = base / '分析配置' / 'hr_talent_profile.json'
    if not profile.exists():
        return html
    import hr_talent_contract as talent
    talent.require(profile.is_file() and profile.resolve() == profile.absolute(), '画像路径异常')
    doc, cards = talent.load_profile(profile.read_bytes())
    # 独立执行组装器时也不能把上一批的画像挂到新五卡上。
    data_js = (base / 'data.js').read_text(encoding='utf-8')
    start = re.search(r'\bconst\s+DDATA\s*=\s*', data_js)
    talent.require(start, '缺少当期 DDATA')
    data, _ = json.JSONDecoder().raw_decode(data_js, start.end())
    talent.check_cards(data, doc['cutoff_date'], cards)

    def asset(filename, tag):
        file = base / filename
        if not file.is_file():
            return ''
        talent.require(file.resolve() == file.absolute(), '人力页资源路径异常')
        source = file.read_text(encoding='utf-8-sig')
        talent.require(not re.search(r'</' + tag + r'\b', source, re.I), '人力页资源含 HTML 结束标签')
        return '<' + tag + '>\n' + source + '\n</' + tag + '>\n'

    # PAGE_INFO 在公共引擎后声明，专属脚本末尾执行，避免前端的部门守卫提前返回。
    head, end, tail = html.rpartition('</body>')
    anchor = '<main class="d-main">'
    talent.require(end and head.count(anchor) == 1 and '</style>' in head, '人力页骨架不完整')
    head = head.replace(anchor, anchor + '\n' + talent.MOUNT, 1)
    head = head.replace('</style>', '</style>' + asset('_hr_talent.css', 'style'), 1)
    return (head + talent.DATA_TAG + talent.inline_json(doc) + '</script>\n' + talent.BIND + '\n'
            + asset('hr_talent.js', 'script') + end + tail)


def build_page(page):
    layout = read_layout(page)
    body, sections = render_sections(layout, page.get('使用布局跨列', False))
    used = [row['引用'] for row in layout if row['类型'] == 'C']
    pids = set().union(*(CARD_PIDS[cid] for cid in used))
    full_provenance = page.get('完整溯源', page['ID'] == DEFAULT_PAGE)
    sources = PROV if full_provenance else [r for r in PROV if 'P' + str(r['id']) in pids]
    planned_count = sum(CARDS[cid]['类型'] == 'planned' for cid in used)
    active_count = len(used) - planned_count
    page_info = {'id': page['ID'], 'label': page['名称'], 'file': page['文件'],
                 'moduleCount': len(used), 'sourceCount': len(sources),
                 'plannedCount': planned_count, 'activeModuleCount': active_count}
    tabs = ''.join('<a class="department-link' + (' on' if other['ID'] == page['ID'] else '')
                   + '" data-dashboard-page="' + escape(other['ID'], quote=True)
                   + '" href="' + escape(other['文件'], quote=True) + '"'
                   + (' aria-current="page"' if other['ID'] == page['ID'] else '')
                   + '>' + escape(other['名称']) + '</a>' for other in PAGES)
    nav = ''.join('<a class="tlink" href="#' + escape(section['meta']['引用'], quote=True)
                  + '"><span class="nav-no">' + escape(section['meta']['编号']) + '</span>'
                  + '<span class="nav-label">' + escape(section['meta']['标题']) + '</span>'
                  + '<span class="nav-count" title="本板块模块数（含规划）">'
                  + str(sum(row['类型'] == 'C' for row in section['body'])) + '</span></a>' for section in sections)
    if (Path(BASE) / '经营工作台.py').is_file():
        entry = {'strategy':'品牌与商品对照','marketing':'竞品销售','product':'竞品量价',
                 'design':'设计取舍','hr':'招聘平台与画像'}.get(page['ID'],'部门工具')
        target = 'dns-hr-channel' if page['ID']=='hr' else 'dns-workbench'
        nav = ('<a class="tlink dept-entry" href="#'+target+'"><span class="nav-no">↑</span>'
               '<span class="nav-label">'+entry+'</span><span class="nav-count"></span></a>')+nav
    metrics = ''.join('<div class="workspace-metric"><span>' + label + '</span><div><b>'
                      + str(value) + '</b><small>' + note + '</small></div></div>'
                      for label, value, note in [('来源词条', len(sources), '本页溯源范围'),
                                                 ('已建模块', active_count, '含原有受限项'),
                                                 ('原规划位置', planned_count, '现有证据与缺口分列')])
    focus_map = {
        'strategy': [('M019_伦铜CFD', 'series', 'P26', '原材料', '伦铜价格', '伦铜 CFD 日线，单位见图'),
                     ('M018_汇率横条', 'series', 'P21', '汇率', '美元兑人民币', '人民币中间价'),
                     ('M049_品类增速3C通讯零售', 'series', 'P71', '消费背景', '通讯器材零售', '同比变化，广义零售口径')],
        'marketing': [('M032_手机厂家新品发布近7天', 'review', 'P42', '新品', '终端新品', '已收录的公开发布与产品信息'),
                      ('M047_Amazon线材榜', 'top', 'P66', '渠道', '线材榜单', 'Amazon美国站商品样本'),
                      ('M101_充电头网拆解报告', 'review', 'P90', '产品', '充电产品拆解', '已有拆解图片与摘要')],
        'design': [('M101_充电头网拆解报告', 'review', 'P90', '结构与工艺', '产品拆解', '从公开拆解了解设计取舍'),
                   ('M102_我爱音频网评测', 'review', 'P91', '公开体验', '音频产品评测', '第三方评测，不代表全部用户'),
                   ('M032_手机厂家新品发布近7天', 'review', 'P42', '形态与交互', '终端新品', '查看已收录的外观与产品信息')],
        'product': [('M032_手机厂家新品发布近7天', 'review', 'P42', '新品', '终端产品动态', '已收录的公开产品信息'),
                    ('M048_Amazon手机充电配件榜', 'top', 'P68', '渠道价格', '手机充电配件榜', '商品排名与价格，不等同销量'),
                    ('M034_全球手机出货量', 'series', 'P44', '需求背景', '全球手机出货', '终端出货不等同配件需求')],
        'hr': [('M062_招聘职位量监测', 'module', '', '公开招聘', '同行招聘职位量', '五家公司按采集日更新，已排除实习及待核记录。'),
               ('M061_产能扩产募投公告', 'module', '', '公司公告', '公开项目动态', '公告不直接代表招聘计划'),
               ('M059_投资者问答与公告线索', 'module', '', '公司问答', '同行业务观察', '用公开信息了解业务背景')],
    }
    focus = []
    for cid, kind, pid, category, title, note in focus_map.get(page['ID'], []):
        if cid not in used:
            continue
        tag = 'a' if kind == 'review' else 'article'
        action = ('<span class="focus-link-label">打开原文 <span aria-hidden="true">↗</span></span>' if kind == 'review'
                  else '<button type="button" class="focus-open" data-detail-module="' + atattr(cid)
                  + '">查看详情<span aria-hidden="true">↗</span></button>')
        focus.append('<' + tag + ' class="focus-item" data-focus-kind="' + kind + '" data-focus-module="'
                     + atattr(cid) + '" data-focus-pid="' + pid + '"><span class="focus-category">'
                     + escape(category) + '</span><h2>' + escape(title) + '</h2><div class="focus-content"></div>'
                     + '<p class="focus-note">' + escape(note) + '</p>' + action + '</' + tag + '>')
    featured = '<section class="focus-section" aria-label="本页精选"><div class="focus-heading"><h2><span class="section-kicker" aria-hidden="true">THE BRIEF</span>研究速览</h2><span>从这几项开始，查看数据与原文 <span aria-hidden="true">↙</span></span></div><div class="focus-grid">' + ''.join(focus) + '</div></section>'
    replacements = {
        '<!--__BRAND_LOGO__-->': BRAND_LOGO,
        '<!--__PAGE_TABS__-->': tabs,
        '<!--__SECTION_NAV__-->': nav,
        '<!--__PAGE_TITLE__-->': escape(page['标题']),
        '<!--__PAGE_SUBTITLE__-->': escape(page['副标题']),
        '<!--__PAGE_EYEBROW__-->': escape(page['眉标']),
        '<!--__PAGE_TAG__-->': escape(page['定位']),
        '<!--__PAGE_SCOPE__-->': str(active_count) + ' 个已建模块 · ' + str(planned_count) + ' 个保留原规划的模块',
        '<!--__PAGE_DESCRIPTION__-->': escape(page['说明']),
        '<!--__PAGE_METRICS__-->': metrics,
        '<!--__FEATURED__-->': featured,
        '<!--__MEDIA_POLICY__-->': '<script>var MEDIA_OMISSIONS=' + json.dumps(MEDIA_OMISSIONS, ensure_ascii=False).replace('</', '<\\/') + ';</script>',
        '<!--__SECTIONS__-->': body,
        '<!--__DATA_JS__-->': '<script src="data.js"></script>',
        '<!--__ENGINE__-->': '<script>\n' + ENGINE + '</script>',
        '<style>/*__CSS__*/</style>': '<style>\n' + css + '\n</style>',
        'var PROV=/*__PROV__*/[];': 'var PROV=' + json.dumps(sources, ensure_ascii=False).replace('</', '<\\/') + ';',
        'var MODULE_ALIASES=/*__MODULE_ALIASES__*/{};': 'var MODULE_ALIASES=' + json.dumps(CATALOG.aliases, ensure_ascii=False).replace('</', '<\\/') + ';',
        'var MODULE_NUMBERS=/*__MODULE_NUMBERS__*/{};': 'var MODULE_NUMBERS=' + json.dumps(MODULE_NUMBERS, ensure_ascii=False).replace('</', '<\\/') + ';',
        'var PAGE_INFO=/*__PAGE_INFO__*/{};': 'var PAGE_INFO=' + json.dumps(page_info, ensure_ascii=False).replace('</', '<\\/') + ';',
    }
    html = skeleton
    if not page.get('速览', True):
        html = re.sub(r'<!--__OVERVIEW_START__-->.*?<!--__OVERVIEW_END__-->', '', html, flags=re.S)
    for old, new in replacements.items():
        if old not in html:
            raise ValueError(f'{page["ID"]}骨架缺少占位符：{old}')
        html = html.replace(old, new, 1)
    html = html.replace('<!--__OVERVIEW_START__-->', '').replace('<!--__OVERVIEW_END__-->', '')
    html = html.replace('<title>DNS 数据看板 · 市场与竞对监测</title>',
                        '<title>DNS · ' + escape(page['名称']) + '</title>', 1)
    if re.search(r'<!--__[A-Z_]+__-->|/\*__[A-Z_]+__\*/', html):
        raise ValueError(page['ID'] + '仍有未替换的骨架占位符')
    if page['ID'] == 'hr':
        html = _embed_hr_talent(html)
    if (Path(BASE) / '经营工作台.py').is_file():
        import 经营工作台 as desk
        html = desk.embed(html, page['ID'])
    return html, page_info


def main():
    # 先完整校验全部视图，再写入，避免坏配置覆盖现有页面。
    outputs = [(page, *build_page(page)) for page in PAGES]
    for page, html, info in outputs:
        output = os.path.join(BASE, page['文件'])
        temp = output + '.tmp'
        # 固定五页的输出换行，与 .gitattributes 及 Windows 正式清单一致。
        with open(temp, 'w', encoding='utf-8', newline='\r\n') as f:
            f.write(html)
        os.replace(temp, output)
        print(f'{page["名称"]}: {page["文件"]} | {info["moduleCount"]}模块 / {info["sourceCount"]}词条')
    print('所有部门页面共用模块、data.js、媒体及同一套样式；分享请运行 打包单文件.py')


if __name__ == '__main__':
    main()
