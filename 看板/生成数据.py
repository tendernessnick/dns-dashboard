# -*- coding: utf-8 -*-
"""Offline data builder. Importing this module never reads inputs or writes artifacts.

CLI: python 生成数据.py [--build-context JSON_OR_PATH] [--output PATH]
Only build_data(write=True) or main() writes data.js/media. P0 production rebuilding
is owned by the root pipeline; tests supply isolated input/output directories.
"""
import argparse
import csv
import datetime as dt
import glob
import html as _htmlmod
import importlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

SOURCE_BASE = Path(__file__).resolve().parent
SKIP_COLS = {'数据日期', '数据来源', '备注'}


def num(s):
    try:
        x = float(str(s).replace(',', '').replace('%', '').replace('亿元', '').strip())
        return x if math.isfinite(x) else None
    except Exception:
        return None


def _read_json(path, default=None):
    try:
        with open(path, encoding='utf-8-sig') as source:
            return json.load(source)
    except (OSError, ValueError):
        return {} if default is None else default


def _read_csv(path):
    with open(path, encoding='utf-8-sig', newline='') as source:
        reader = csv.DictReader(source)
        columns = reader.fieldnames or []
        if not columns or len(columns) != len(set(columns)) or any(not c for c in columns):
            raise ValueError('invalid_csv_header: ' + str(path))
        rows = list(reader)
        if any(None in r or any(v is None for v in r.values()) for r in rows):
            raise ValueError('csv_row_width_mismatch: ' + str(path))
        return columns, rows


def _require_pillow():
    # Pillow check must precede all other imports/reads for missing-dependency safety.
    try:
        from PIL import Image
    except ImportError as exc:
        raise SystemExit('图片处理依赖 Pillow 不可用：构建已停止，未修改 data.js 或媒体目录。') from exc
    return Image


def _load_helpers():
    Image = _require_pillow()
    scripts = str(SOURCE_BASE.parent / '看板数据固化' / '采集脚本')
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    return (Image, importlib.import_module('_data_contract'), importlib.import_module('_news_translation'))


class _Builder:
    def __init__(self, base_dir, data_dir, context, write, image_module, contract, translation):
        self.BASE, self.FIX = str(base_dir), str(data_dir)
        self.CSV_DIR = os.path.join(self.FIX, 'CSV数据')
        self.NEWS_DIR = os.path.join(self.FIX, '资讯数据')
        self.ctx, self.write, self.image_module, self.contract = context, write, image_module, contract
        self.resolve_cached_title = translation.resolve_cached_title
        self.normalize_title = translation.normalize_title
        self.TITLE_CACHE, self.review_metas, self.feeds = {}, {}, {}
        self.reg_rows = _read_csv(os.path.join(self.FIX, '词条注册表.csv'))[1]
        self.registry = contract.registry_index(self.reg_rows)
        for pid, row in self.registry.items():
            if pid in contract.FROZEN_PIDS and row.get('状态') != '入口/受限':
                raise ValueError('onboarding_not_approved: ' + pid)
        trace = _read_csv(os.path.join(self.FIX, '溯源表.csv'))[1]
        if set(contract.registry_index(trace)) != set(self.registry):
            raise ValueError('registry_traceability_mismatch')
        self.csv_index = contract.index_csv_datasets(glob.glob(os.path.join(self.CSV_DIR, '*.csv')))
        for pid in self.csv_index:
            if pid in contract.FROZEN_PIDS:
                raise ValueError('onboarding_not_approved: ' + pid)
        self.tables = {pid: _read_csv(fp) for pid, fp in self.csv_index.items()}
        for cache_file in ('翻译缓存.json', '标题翻译校验缓存.json'):
            value = _read_json(os.path.join(self.NEWS_DIR, cache_file))
            if cache_file == '标题翻译校验缓存.json':
                self.TITLE_CACHE.setdefault('entries', {}).update(value.get('entries') or {})
            elif isinstance(value, dict):
                self.TITLE_CACHE.update(value)

    def load_data(self):
        data = {}
        for pid, (cols, raw) in self.tables.items():
            if not raw:
                continue
            num_cols = [c for c in cols if c not in SKIP_COLS and any(num(r.get(c)) is not None for r in raw)]
            primary = self.registry.get(pid, {}).get('主数值列')
            if primary in num_cols:
                num_cols.remove(primary)
                num_cols.insert(0, primary)
            rows = []
            for row in raw:
                values = [num(row.get(c)) for c in num_cols]
                if any(v is not None for v in values):
                    date = row.get('数据日期', '')
                    if self.contract.parse_date(date) is None or len(date) != 10:
                        raise ValueError('invalid_csv_date: ' + pid)
                    rows.append([date] + values)
            rows.sort(key=lambda row: row[0])
            src = next((r['数据来源'] for r in reversed(raw) if r.get('数据来源')), '')
            data[pid] = {'cols': num_cols, 'rows': rows, 'src': src, 'file': os.path.basename(self.csv_index[pid])}
        return data

    def metadata(self):
        bind, win, meta = {}, {}, {}
        for pid, row in self.registry.items():
            if row['单位'] or row['小数位']:
                try:
                    bind[pid] = [row['单位'], int(row['小数位'])]
                except ValueError:
                    bind[pid] = [row['单位'], None]
            try:
                window = int(row['显示窗口'] or 0)
            except ValueError:
                window = 0
            if window:
                win[pid] = window
            if row['可靠度'] and not row['可靠度'].startswith('—'):
                meta[pid] = {'r': row['可靠度'], 'k': row['口径说明'], 'f': row['更新频率']}
        return bind, win, meta

    def news(self):
        result = {}
        for pid, row in self.registry.items():
            keys = [k.strip() for k in row.get('资讯key', '').split(';') if k.strip()]
            files = [f.strip() for f in row.get('资讯文件', '').split(';') if f.strip()]
            if files and len(keys) != len(files):
                raise ValueError('news_key_file_mismatch: ' + pid)
            self.feeds[pid] = []
            for key, name in zip(keys, files):
                feed = _read_json(os.path.join(self.NEWS_DIR, name))
                self.feeds[pid].append(feed)
                items = feed.get('items') or []
                if items:
                    result[key] = [self.display_news_item(it) for it in items[:8]]
            if not files:
                for key in keys:
                    items = self._ann_items(pid)
                    if items:
                        result[key] = items
        return result

    def collection_evidence(self):
        """Only structured per-dataset evidence or exact P-id log entries; never mtime."""
        evidence = {}
        path = os.path.join(self.FIX, '采集日志.csv')
        if os.path.exists(path):
            for row in _read_csv(path)[1]:
                try:
                    pid = self.contract.normalize_pid(row.get('P号'))
                except ValueError:
                    continue
                stamp = str(row.get('采集时间') or '').strip()
                if not stamp:
                    continue
                # Historical log time is documented local Beijing time, not inferred file time.
                try:
                    parsed = dt.datetime.fromisoformat(stamp)
                    if parsed.tzinfo is None:
                        parsed = parsed.replace(tzinfo=self.contract.BEIJING)
                    stamp = parsed.isoformat()
                except ValueError:
                    continue
                details = row.get('详情', '')
                aggregate = len(set(re.findall(r'P[0-9]+', details))) > 1
                entry = evidence.setdefault(pid, {})
                if aggregate:
                    entry.setdefault('degraded_reasons', []).append('aggregate_collection_unattributed')
                if stamp >= entry.get('last_attempt_at', ''):
                    entry.update(last_attempt_at=stamp, collect_status='unknown' if aggregate else row.get('状态', 'unknown'))
                if row.get('状态') == '成功':
                    # Multi-company aggregate runs and re-parsing a local annual PDF are not
                    # evidence for each child dataset nor a fresh external collection.
                    if not aggregate and pid != 'P80' and stamp >= entry.get('collected_at', ''):
                        entry['collected_at'] = stamp
        state = _read_json(os.path.join(self.FIX, '_采集状态.json'))
        for pid, row in (state.get('词条') or {}).items():
            try:
                pid = self.contract.normalize_pid(pid)
            except ValueError:
                continue
            # Only explicit per-entry timestamps may augment legacy CSV evidence.
            if row.get('collected_at'):
                entry = evidence.setdefault(pid, {})
                if str(row['collected_at']) >= entry.get('collected_at', ''):
                    entry.update({k: row[k] for k in ('collected_at', 'published_at') if k in row})
                attempt = str(row.get('last_attempt_at') or row['collected_at'])
                if attempt >= entry.get('last_attempt_at', ''):
                    entry.update(last_attempt_at=attempt, collect_status=row.get('collect_status') or row.get('状态', 'unknown'))
            elif pid not in evidence:
                evidence[pid] = {'collect_status': row.get('状态', 'unknown')}
        # Runtime collector IDs (e.g. P90b) are not registered dataset IDs.
        # Keep their audit evidence separate; never merge it into numeric P90.
        supplied = self.contract.partition_collection_evidence(
            self.ctx.get('collection_evidence'), registered_pids=self.registry)
        audit = self.contract.partition_collection_evidence(
            self.ctx.get('collector_evidence'), registered_pids=self.registry)
        if audit['dataset_evidence']:
            raise ValueError('dataset_evidence_in_collector_namespace')
        collectors = supplied['collector_evidence']
        for collector_id, entry in audit['collector_evidence'].items():
            if collector_id in collectors and collectors[collector_id] != entry:
                raise ValueError('conflicting_collection_evidence: ' + collector_id)
            collectors[collector_id] = entry
        self.collector_evidence = collectors  # audit-only; excluded from _freshness
        for pid, entry in supplied['dataset_evidence'].items():
            evidence.setdefault(pid, {}).update(entry)
        return evidence

    def freshness(self, data, news, reviews, calendars, verify_state):
        result, feedfresh, verify = {}, {}, {}
        collected = self.collection_evidence()
        retained = self.ctx.get('retained_plan') or {}
        if not isinstance(retained, dict):
            raise ValueError('retained_plan_must_be_pid_mapping')
        for pid, row in self.registry.items():
            ev = dict(collected.get(pid) or {})
            ev['degraded_reasons'] = list(ev.get('degraded_reasons') or [])
            series = data.get(pid, {})
            valid = [r for r in series.get('rows', []) if len(r) > 1 and r[1] is not None]
            ev['has_payload'] = bool(valid)
            if valid:
                ev['period_date'] = valid[-1][0]
            # Use the configured display source; a retired/secondary feed must not green a missing review card.
            if row.get('图文目录'):
                metas = self.review_metas.get(pid) or []
                ev['has_payload'] = bool(metas)
                newest = max((m.get('发布日期', '') for m in metas), default='')
                if pid in ('P93', 'P94'):
                    ev['period_date'] = newest or None
                else:
                    ev['published_at'] = newest or None
                    ev['period_date'] = newest or None
            elif row.get('资讯文件'):
                feeds = self.feeds.get(pid) or []
                items = [it for feed in feeds for it in (feed.get('items') or [])]
                if not valid:
                    ev['has_payload'] = bool(items)
                # MM-DD remains a legacy display fallback, never an asserted source timestamp.
                dates = [it.get('iso') or it.get('published_at') for it in items]
                full = [x for x in dates if self.contract.parse_date(x)]
                if full:
                    ev['published_at'] = max(full)
                    if not valid:
                        ev['period_date'] = max(full)[:10]
                if items and not full and row.get('新鲜度依据') == 'published_at':
                    ev['degraded_reasons'].append('publication_clock_unknown')
            elif row.get('日历键'):
                ev['has_payload'] = pid in calendars
            pair = (verify_state.get('对照') or {}).get(pid)
            keep = retained.get(pid) or {}
            if keep.get('retained_previous'):
                if keep.get('retained_from_build_id') != self.ctx.get('previous_build_id'):
                    raise ValueError('retained_build_id_mismatch: ' + pid)
                # Pipeline has materialized selected input before invoking the builder.
                if keep.get('input_materialized') is not True:
                    raise ValueError('retained_input_not_materialized: ' + pid)
            status = self.contract.evaluate_freshness(row, ev, self.ctx['as_of'], verification=pair, retained=keep)
            if pid in (verify_state.get('存疑') or {}):
                status['degraded_reasons'].append('value_suspect')
            result[pid] = status
            if row.get('资讯文件') and status['published_at']:
                feedfresh[pid] = {'u': status['published_at'][:10], 'o': status['age_days'] if status['overdue_days'] else 0}
            if pair:
                good = status['verification_status'] == 'pass'
                verify[pid] = {'s': 'ok' if good else 'warn',
                               'd': str(pair.get('checked_at') or pair.get('时间') or '')[5:10],
                               't': ('同观测日核验' if pair.get('对照日期') else '报价对照') if good else '核验异常或过期',
                               'x': str(pair.get('结果') or '') + '；' + status['verification_status']}
            if row.get('资讯文件') or row.get('图文目录'):
                good = status['freshness_status'] == 'fresh' and status['collect_status'] != 'failed'
                verify[pid] = {'s': 'ok' if good else 'warn', 'd': self.ctx['as_of'][5:10],
                               't': '内容新鲜' if good else '资讯时效待核',
                               'x': ';'.join(status['degraded_reasons']) or status['freshness_status']}
            if 'value_suspect' in status['degraded_reasons']:
                verify[pid] = {'s': 'sus', 'd': self.ctx['as_of'][5:10], 't': '数值存疑', 'x': '数值存疑，待独立核验'}
        return result, feedfresh, verify

    def build(self, media_stage):
        data = self.load_data()
        bind, win, meta = self.metadata()
        news = self.news()
        tops, reviews, calendars = {}, {}, {}
        for pid, row in self.registry.items():
            if row.get('榜单标签'):
                value = self._tops(pid, row['榜单标签'])
                if value:
                    tops[pid] = value
            if row.get('图文目录'):
                value = self._scan_reviews(row['图文目录'], row.get('图文占位', ''), pid, media_root=media_stage)
                if value:
                    reviews[pid] = value
            if row.get('日历键'):
                value = _read_json(os.path.join(self.NEWS_DIR, row['日历键'])).get(pid)
                if isinstance(value, dict) and value.get('时间线'):
                    calendars[pid] = dict(value)
                    calendars[pid]['相关新闻'] = [self.display_news_item(it) for it in value.get('相关新闻') or []]
        pending = {}
        path = os.path.join(self.FIX, '待补录.csv')
        if os.path.exists(path):
            for row in _read_csv(path)[1]:
                pending.setdefault(row['P号'], []).append(row['缺失季度'])
        pending = {p: '、'.join(v) for p, v in pending.items()}
        dates = [row[0] for value in data.values() for row in value['rows'] if row[0] <= self.ctx['as_of']]
        asof = max(dates) if dates else None
        freshness, feedfresh, verify = self.freshness(data, news, reviews, calendars, _read_json(os.path.join(self.FIX, '核验状态.json')))
        counts = self.contract.compute_counts(self.reg_rows, self.csv_index.values(), data.keys())
        snapshot = self.contract.build_snapshot(self.ctx, counts, freshness, self.reg_rows, data_as_of=asof)
        data.update(_bind=bind, _win=win, _meta=meta, _pending=pending, _asof=asof,
                    _verify=verify, _feedfresh=feedfresh, _snapshot=snapshot, _freshness=freshness)
        return {'DDATA': data, 'NEWS': news, 'TOPS': tops, 'REVIEWS': reviews, 'CAL': calendars}

    def display_news_item(self, item):
        """原题、链接和采集字段只读保留；译题质量信息是独立的展示元数据。"""
        result = dict(item)
        original = item.get('title') or ''
        checked = self.resolve_cached_title(original, candidate=item.get('title_zh') or '', cache=self.TITLE_CACHE)
        result['title_zh'] = checked['title_zh']
        result['title_display'] = checked['title_zh'] or self.normalize_title(original)
        result['translation_status'] = checked['status']
        result['title_translation'] = checked
        return result

    def _ann_items(self, pid):
        """公告CSV快照 → feed items（近10条去重）"""
        fp = self.csv_index.get(pid)
        if not fp:
            return []
        try:
            with open(fp, encoding='utf-8-sig', newline='') as fh:
                rows = list(csv.DictReader(fh))
        except Exception:
            return []
        hdr = rows[0].keys() if rows else []
        tcol = next((c for c in hdr if '标题' in c), None)
        ncol = next((c for c in hdr if '序号' in c), None)
        if not tcol:
            return []
        items = []
        seen_t = set()
        for r in sorted(rows, key=lambda r: r.get('数据日期', ''), reverse=True):
            if r.get(tcol) in seen_t:      # v18.7：用探测出的标题列名去重（旧版硬取'标题'，列名含"标题"但不同名时全key=None致feed只剩1条）
                continue
            seen_t.add(r.get(tcol))
            if len(items) >= 10:
                break
            url = (r.get('链接') or '').strip()  # v12治理：链接专用列优先
            if not url:
                for c in ('备注', '数据来源'):
                    v = r.get(c) or ''
                    m = re.search(r'https?://[^\s,;，；]+\.pdf', v, re.I)
                    if m:
                        url = m.group(0)
                        break
            url = url or 'http://www.cninfo.com.cn/new/commonUrl?url=disclosure/list/notice'
            no = r.get(ncol, '') if ncol else ''
            items.append({'date': (r.get('数据日期') or '')[5:10],
                          'title': (('[%s] ' % no) if no else '') + (r.get(tcol) or ''),
                          'title_zh': '', 'url': url})
        return items

    def _feed_iso(self, it, _ref):
        """feed条目完整日期：iso直取；旧条目MM-DD按跨年启发式补年。"""
        s = it.get('iso') or ''
        if s:
            return s
        md = it.get('date') or ''
        try:
            y = _ref.year
            if (int(md[:2]), int(md[3:5])) > (_ref.month, _ref.day):
                y -= 1
            return f'{y}-{md}'
        except Exception:
            return ''

    def _tops(self, pid, label):
        fp = self.csv_index.get(pid)
        if not fp:
            return None
        try:
            with open(fp, encoding='utf-8-sig', newline='') as fh:
                rows = list(csv.DictReader(fh))
        except Exception:
            return None
        if not rows:
            return None
        last = max(r.get('数据日期', '') for r in rows)
        if last > self.ctx['as_of']:
            raise ValueError('future_toplist_snapshot: ' + pid)
        snap = [r for r in rows if r.get('数据日期') == last]

        def _rk(r):
            try:
                return int(float(r.get('排名', 99)))
            except Exception:
                return 99
        snap.sort(key=_rk)
        stats = self.contract.toplist_sample_stats(snap)
        items = []
        for r in snap[:5]:
            try:
                price = num(r.get('价格USD'))
                if price is not None and price <= 0:
                    price = None
            except Exception:
                price = None
            raw = _htmlmod.unescape(r.get('标题') or '')
            items.append({'rank': _rk(r), 'title': _htmlmod.escape(raw[:64]),
                          'price': price, 'asin': r.get('ASIN', ''),
                          'img': _htmlmod.escape(r.get('图片URL') or '', quote=True)})
        if not items:
            return None
        return {'date': last, 'total': stats['total'], 'anker': stats['anker_count'],
                'avg': stats['avg_price'], 'items': items, 'label': label, 'sample_stats': stats}

    def _img_media(self, path, pid, width=240, quality=60, max_bytes=18000, media_root=None):
        """照片文件 → <media_root>/<pid>/ 下压缩JPEG，返回相对路径（失败返回空串，卡面以占位块渲染）。
        v18.9照片外置：data.js不再base64内联（照片曾占约47%体积且随图文增长无界）；
        v21原子重建：先写临时暂存目录，确认全部构建与 data.js 序列化无误后再原子替换 看板/媒体/。
        超 max_bytes 逐级降质兜底。"""
        try:
            import io
            im = self.image_module.open(path).convert('RGB')
            if im.width > width:
                im = im.resize((width, round(im.height * width / im.width)), self.image_module.LANCZOS)
            root_dir = media_root or os.path.join(self.BASE, '媒体')
            out_dir = os.path.join(root_dir, pid)
            base = os.path.splitext(os.path.basename(path))[0]
            parent = os.path.basename(os.path.dirname(path))   # 文章/项目夹名——源图都叫照片1.jpg，不带夹名会互相覆盖
            out_fp = os.path.join(out_dir, f'{parent}_{base}.jpg')
            if not self.write:
                return f'{self.media_prefix}/{pid}/{parent}_{base}.jpg'
            os.makedirs(out_dir, exist_ok=True)
            q = quality
            while True:
                buf = io.BytesIO()
                im.save(buf, 'JPEG', quality=q, optimize=True)
                data = buf.getvalue()
                if len(data) <= max_bytes or q <= 30:
                    break
                q -= 10
            with open(out_fp, 'wb') as f:
                f.write(data)
            return f'{self.media_prefix}/{pid}/{parent}_{base}.jpg'
        except Exception:
            return ''

    def _scan_reviews(self, rel, noimg='', pid='', media_root=None):
        """扫描 图文数据/<rel>/*/*/_meta.json → {'items':[最近6篇], 'updated':最大发布日期, 'noimg':占位标签} 或 None
        排序：发布日期 desc，同日按 排序值(如已筹金额) desc（文章无该字段视为0，不影响原序）
        照片经 _img_media 外置到 看板/媒体/<pid>/（v18.9）。"""
        rdir = os.path.join(self.FIX, '图文数据', rel)
        metas = []
        for _fp in glob.glob(os.path.join(rdir, '*', '*', '_meta.json')):
            try:
                _m = json.load(open(_fp, encoding='utf-8'))
            except Exception:
                continue
            if not (_m.get('产品名') and _m.get('原文链接')):
                continue
            _photos = [os.path.normpath(os.path.join(os.path.dirname(_fp), _ph))
                       for _ph in (_m.get('照片') or [])[:2]]
            metas.append({'m': _m, 'photos': [p for p in _photos if os.path.exists(p)]})
        self.review_metas[pid] = [x['m'] for x in metas]
        if not metas:
            return None
        metas.sort(key=lambda x: (x['m'].get('发布日期') or '',
                                  float(x['m'].get('排序值') or 0)), reverse=True)
        items = []
        for _x in metas[:6]:
            _m = _x['m']
            items.append({'name': _m['产品名'], 'tag': _m.get('品类tag', ''),
                          'date': (_m.get('发布日期') or '')[5:10],
                          'chips': [str(c) for c in (_m.get('chips') or [])[:6]],
                          'desc': _m.get('摘要', ''), 'url': _m['原文链接'],
                          'img': self._img_media(_x['photos'][0], pid, media_root=media_root) if _x['photos'] else ''})
        return {'items': items, 'noimg': noimg,
                'updated': max(x['m'].get('发布日期') or '' for x in metas)}


def render_data_js(payload):
    def js(value):
        return json.dumps(value, ensure_ascii=False, allow_nan=False).replace('</', '<\\/')
    return ('// 由 生成数据.py 自动生成，勿手改。\n'
            'var ACCENT={m1:"#0065B0",m2:"#B45309",m3:"#0F766E",m4:"#6D28D9",m5:"#BE123C"};\n'
            'const DDATA=' + js(payload['DDATA']) + ';\n'
            'DDATA._news=' + js(payload['NEWS']) + ';\n'
            'var TOPS=' + js(payload['TOPS']) + ';\n'
            'var REVIEWS=' + js(payload['REVIEWS']) + ';\n'
            'var CAL=' + js(payload['CAL']) + ';\n')


def _write_artifacts(output, media, stage, text):
    backup = media.with_name(media.name + '.__old_' + str(os.getpid()))
    if backup.exists():
        raise RuntimeError('media_backup_exists: ' + str(backup))
    tmp = output.with_name(output.name + '.' + str(os.getpid()) + '.tmp')
    moved, installed, created = False, False, False
    try:
        with tmp.open('x', encoding='utf-8', newline='') as source:
            created = True
            source.write(text)
        if media.exists():
            os.replace(media, backup)
            moved = True
        os.replace(stage, media)
        installed = True
        os.replace(tmp, output)
    except Exception:
        if installed:
            shutil.rmtree(media)
        if moved:
            os.replace(backup, media)
        raise
    finally:
        if created and tmp.exists():
            tmp.unlink()
    if moved:
        shutil.rmtree(backup)


def build_data(*, base_dir=None, data_dir=None, output_path=None, media_dir=None,
               build_context=None, write=True):
    """Return {DDATA, NEWS, TOPS, REVIEWS, CAL}. write=False creates no files.

    build_context accepts a dict, JSON string or JSON file path; otherwise reads
    DNS_BUILD_CONTEXT. Pipeline-supplied retained input must already be materialized.
    output defaults to base_dir/data.js, media defaults to output.parent/媒体.
    """
    image, contract, translation = _load_helpers()
    context = build_context if build_context is not None else os.environ.get('DNS_BUILD_CONTEXT')
    if isinstance(context, (str, os.PathLike)):
        value = str(context)
        context = json.loads(value) if value.lstrip().startswith('{') else json.loads(Path(value).read_text(encoding='utf-8-sig'))
    now = None if context and context.get('generated_at') else dt.datetime.now(contract.BEIJING)
    context = contract.normalize_build_context(context, now=now)
    base = Path(base_dir or SOURCE_BASE)
    fix = Path(data_dir or base.parent / '看板数据固化')
    output = Path(output_path) if output_path else base / 'data.js'
    media = Path(media_dir) if media_dir else output.parent / '媒体'
    builder = _Builder(base, fix, context, write, image, contract, translation)
    prefix = os.path.relpath(media.resolve(), output.parent.resolve()).replace('\\', '/')
    if prefix == '.' or '..' in prefix.split('/'):
        raise ValueError('media_must_be_child_of_output_directory')
    builder.media_prefix = prefix
    stage = None
    try:
        if write:
            if not output.parent.is_dir() or not media.parent.is_dir():
                raise ValueError('output_parent_must_exist')
            stage = Path(tempfile.mkdtemp(prefix='.媒体_stage_', dir=media.parent))
        payload = builder.build(str(stage) if stage else None)
        text = render_data_js(payload)  # Validate full JSON before touching released media.
        if write:
            _write_artifacts(output, media, stage, text)
        return payload
    finally:
        if stage is not None and stage.exists():
            shutil.rmtree(stage)


def main(argv=None):
    _require_pillow()  # Fail safely before argparse, including legacy runpy launchers.
    ap = argparse.ArgumentParser(description='离线生成看板数据，支持隔离输出与统一构建上下文')
    ap.add_argument('--build-context')
    ap.add_argument('--base-dir')
    ap.add_argument('--data-dir')
    ap.add_argument('--output')
    ap.add_argument('--media-dir')
    ap.add_argument('--no-write', action='store_true')
    args = ap.parse_args(argv)
    payload = build_data(base_dir=args.base_dir, data_dir=args.data_dir,
                         output_path=args.output, media_dir=args.media_dir,
                         build_context=args.build_context, write=not args.no_write)
    snapshot = payload['DDATA']['_snapshot']
    print('data.js', '预览未写盘' if args.no_write else '已生成', '|', json.dumps(snapshot, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
