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
import importlib.util
from importlib.machinery import SourceFileLoader
import json
import math
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

SOURCE_BASE = Path(__file__).resolve().parent
SKIP_COLS = {'数据日期', '数据来源', '备注', '链接', '原文SHA256', '采集时间'}
ANNUAL_PIDS = {'P80', 'P251', 'P252', 'P253', 'P254'}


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
        reader = csv.DictReader(source, strict=True)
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


def _analysis_available(base):
    # 仅兼容确实缺少扩展的旧工作区。链接、权限错误和残缺配置由加载器报错。
    try:
        (Path(base) / '分析配置').lstat()
        (SOURCE_BASE / '分析治理.py').lstat()
    except FileNotFoundError:
        return False
    return True


def _analysis_inputs(base, governance=None):
    """治理模块统一加载四份配置；生成器仅解析本工作区的页面、布局与模块。"""
    base = Path(base).resolve()
    if governance is None:
        governance = _analysis_module('分析治理')
    # 保留末级路径，供统一加载器识别符号链接和目录联接。
    config = governance.load_analytics_config(base / '分析配置')

    def local(parent, name):
        path = (parent / name).resolve()
        if path.parent != parent or not path.is_relative_to(base):
            raise ValueError('analytics_path_outside_workspace')
        return path

    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError('duplicate_analytics_key')
        return obj

    def read(path):
        with path.open(encoding='utf-8-sig') as source:
            return json.load(source, object_pairs_hook=unique)

    pages = read(local(base, '页面.json'))['页面']
    layouts, modules = {}, {}
    folder = local(base, '模块')
    for page in pages:
        layout = local(base, page['布局'])
        if layout.suffix != '.csv':
            raise ValueError('invalid_analytics_layout')
        rows = layouts[page['ID']] = _read_csv(layout)[1]
        for row in rows:
            ref = row['引用']
            if row['类型'] == 'C' and ref not in modules:
                module = read(local(folder, ref + '.json'))
                if module.get('ID') != ref:
                    raise ValueError('analytics_module_mismatch: ' + ref)
                modules[ref] = module
    cases = {m['id'].split('.')[0] for m in config['metrics']}
    if not {f'A{i:02}' for i in range(1, 28)} <= cases or not pages:
        raise ValueError('incomplete_analytics_config')
    return dict(config=config, pages=pages, layouts=layouts, modules=modules)


class _ReadOnlySource(SourceFileLoader):
    def get_code(self, fullname):
        return self.source_to_code(self.get_data(self.path), self.path)


def _analysis_module(name):
    # 只从生成器的源码目录装载，不执行输入目录或其他工作区中的同名代码。
    path = SOURCE_BASE / (name + '.py')
    if path.is_symlink() or path.resolve().parent != SOURCE_BASE:
        raise ValueError('analytics_module_outside_workspace')
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    _ReadOnlySource(spec.name, spec.origin).exec_module(module)
    return module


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
            if primary and primary not in cols:
                raise ValueError('missing_primary_column: ' + pid + ' ' + primary)
            if primary:
                # 主列整列缺测时也保持列位，不能把第二列挪到主数值上。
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
            # 同一日期的多条公告并非同一资料，不按日期强行关联。仅为唯一观测提供逐期原文。
            if '链接' in cols and len({r.get('数据日期') for r in raw}) == len(raw):
                links = {r['数据日期']: r['链接'] for r in raw if str(r.get('链接') or '').startswith('https://')}
                if links:
                    data[pid]['links'] = links
        return data

    def source_records(self, data):
        """定位本版有效记录。对多条资讯只给一篇原文示例，整批入口仍由溯源表管理。"""
        result = {}
        for pid, (cols, raw) in self.tables.items():
            names = data.get(pid, {}).get('cols', [])
            primary = names[0] if names else ''
            valid = (r for r in raw if not primary or num(r.get(primary)) is not None)
            record = max(valid, key=lambda r: r.get('数据日期', ''), default=None)
            if not record:
                continue
            item = {'date': record.get('数据日期', ''), 'source': record.get('数据来源', '')}
            if record.get('链接'):
                label = ('年报原文' if pid in ANNUAL_PIDS else '当期统计公报' if pid == 'P7'
                         else '同日公告原件')
                item.update(url=record['链接'], label=label)
            if pid in ('P31', 'P32') and '塑价365' in item['source']:
                item.update(url='https://www.pla365.com/data/sf_basis.csv', label='期现对照原表',
                            note='同步核对历史行情表。期货列单独校验，保留旧值时以图中日期为准。')
            if pid in ('P2', 'P8', 'P10', 'P37', 'P46', 'P48', 'P49', 'P72', 'P84', 'P95'):
                item['note'] = record.get('备注', '')
            if pid == 'P37':
                route_date = re.search(r'SCFIS.*?(\d{4}-\d{2}-\d{2})', item.get('note', ''))
                if route_date and self.contract.parse_date(route_date[1]):
                    item['route_date'] = route_date[1]
            result[pid] = item
        for pid, reg in self.registry.items():
            if reg.get('图文目录'):
                items = [(str(m.get('发布日期') or ''), m.get('原文链接'))
                         for m in self.review_metas.get(pid, []) if m.get('原文链接')]
            elif reg.get('资讯文件'):
                items = [(self.contract.news_day(it), it.get('url')) for feed in self.feeds.get(pid, [])
                         for it in feed.get('items', []) if it.get('url')]
            else:
                continue
            if items:
                date, url = max(items, key=lambda x: x[0])
                result[pid] = {'date': date, 'url': url, 'label': '本版原文示例'}
                # 一项资讯来源可能分属多家公司。保存各自的原文，不用全组最新记录替代某家公司。
                feeds = self.feeds.get(pid, [])
                if len(feeds) > 1:
                    by_feed = {}
                    keys = [k.strip() for k in reg.get('资讯key', '').split(';') if k.strip()]
                    for key, feed in zip(keys, feeds):
                        latest = max((it for it in feed.get('items', []) if it.get('url')),
                                     key=self.contract.news_day, default=None)
                        if latest:
                            by_feed[key] = {'date': self.contract.news_day(latest), 'url': latest['url'],
                                            'label': key + ' · 原文示例'}
                    result[pid] = {'date': date, 'by_feed': by_feed}
        return result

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
                entry = {'r': row['可靠度'], 'k': row['口径说明'], 'f': row['更新频率'],
                         'keyType': row.get('主键类型', '')}
                if pid == 'P43':
                    entry['sem'] = 'forecast'
                elif pid == 'P1':
                    entry['sem'] = 'source_break'
                elif '年初至报告期累计' in (row.get('口径说明') or ''):
                    entry['sem'] = 'ytd'
                meta[pid] = entry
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
                    limit = 50 if pid in ('P84', 'P96') else 8
                    result[key] = [self.display_news_item(it, feed.get('source')) for it in items[:limit]]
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
                if stamp >= entry.get('last_attempt_at', ''):
                    entry['degraded_reasons'] = ['aggregate_collection_unattributed'] if aggregate else []
                    entry.update(last_attempt_at=stamp, collect_status='unknown' if aggregate else row.get('状态', 'unknown'))
                if row.get('状态') == '成功':
                    # Multi-company aggregate runs and re-parsing a local annual PDF are not
                    # evidence for each child dataset nor a fresh external collection.
                    if not aggregate and pid not in ANNUAL_PIDS and pid != 'P72' and stamp >= entry.get('collected_at', ''):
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
            local = evidence.setdefault(pid, {})
            attempt = entry.get('last_attempt_at') or entry.get('executed_at') or entry.get('collected_at')
            # 旧调度快照不能覆盖之后的逐项人工核查或单独采集记录。
            prior = local.get('last_attempt_at')
            if attempt and prior:
                try:
                    left, right = (dt.datetime.fromisoformat(str(x).replace('Z', '+00:00')) for x in (attempt, prior))
                    if left.tzinfo and right.tzinfo and left < right:
                        continue
                except ValueError:
                    pass
            local.update(entry)
        # 年报只信任最新财年记录中与原文一起写入的核查时间。离线解析、历史回填均不续期。
        for pid in ANNUAL_PIDS.intersection(self.tables):
            records = self.tables[pid][1]
            if not records:
                continue
            row = max(records, key=lambda item: item['数据日期'])
            entry = evidence.setdefault(pid, {})
            entry.pop('collected_at', None)
            stamp = row.get('采集时间', '')
            if (not re.fullmatch(r'[0-9a-f]{64}', row.get('原文SHA256', ''))
                    or not row.get('链接', '').startswith('https://static.cninfo.com.cn/finalpage/')
                    or not stamp):
                continue
            parsed = dt.datetime.fromisoformat(stamp)
            if parsed.tzinfo is None:
                raise ValueError('年报核查时间缺少时区 ' + pid)
            entry['collected_at'] = parsed.isoformat()
            if stamp >= entry.get('last_attempt_at', ''):
                entry.update(last_attempt_at=stamp, collect_status='success', degraded_reasons=[])
        # 实验和历史日志照常留存，暂停中的词条不得据此显示已采集时间。
        return {pid: item for pid, item in evidence.items() if pid not in self.contract.FROZEN_PIDS}

    def freshness(self, data, news, reviews, calendars, verify_state):
        result, feedfresh, verify = {}, {}, {}
        suspects = {self.contract.normalize_pid(p) for p in (verify_state.get('存疑') or {})
                    if re.fullmatch(r'P\d+', str(p), re.I)}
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
                full = [day for it in items if (day := self.contract.news_day(it))]
                if full:
                    ev['published_at'] = max(full)
                    if not valid:
                        ev['period_date'] = max(full)[:10]
                if items and not full and row.get('新鲜度依据') == 'published_at':
                    ev['degraded_reasons'].append('publication_clock_unknown')
            elif row.get('日历键'):
                ev['has_payload'] = pid in calendars
                # P16/P20 共用一个脚本，各自使用成功解析时写入的时间，不复用另一央行的时钟。
                stamp = calendars.get(pid, {}).get('日历采集时间')
                if stamp and self.contract.parse_date(stamp):
                    when = dt.datetime.fromisoformat(stamp.replace('Z', '+00:00'))
                    if when.tzinfo is not None:
                        ev['collected_at'] = when.isoformat()
                        if not ev.get('last_attempt_at') or ev.get('collect_status') in ('unknown', 'success', '成功'):
                            ev['collect_status'] = 'success'
                            ev['degraded_reasons'] = [reason for reason in ev['degraded_reasons']
                                                      if reason != 'aggregate_collection_unattributed']
            pair = (verify_state.get('对照') or {}).get(pid)
            keep = retained.get(pid) or {}
            if keep.get('retained_previous'):
                if keep.get('retained_from_build_id') != self.ctx.get('previous_build_id'):
                    raise ValueError('retained_build_id_mismatch: ' + pid)
                # Pipeline has materialized selected input before invoking the builder.
                if keep.get('input_materialized') is not True:
                    raise ValueError('retained_input_not_materialized: ' + pid)
            status = self.contract.evaluate_freshness(row, ev, self.ctx['as_of'], verification=pair, retained=keep)
            if ('waiting_source_publication' in status['degraded_reasons']
                    and self.contract.parse_date(ev.get('waiting_until'))):
                status['next_release'] = self.contract.parse_date(ev['waiting_until']).isoformat()
            if pid in suspects and 'value_suspect' not in status['degraded_reasons']:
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

    def build(self, media_stage, *, enable_analytics=None):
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
        data.update(_bind=bind, _win=win, _meta=meta, _records=self.source_records(data), _pending=pending, _asof=asof,
                    _verify=verify, _feedfresh=feedfresh, _snapshot=snapshot, _freshness=freshness)
        if enable_analytics or _analysis_available(self.BASE):
            governance = _analysis_module('分析治理')
            inputs = _analysis_inputs(self.BASE, governance)
            data['_analytics'] = _analysis_module('衍生分析').build_analytics(
                tables=self.tables, series={p: data[p] for p in self.tables if p in data},
                registry=self.registry, freshness=freshness, snapshot=snapshot, tops=tops,
                governance=governance, **inputs)
        return {'DDATA': data, 'NEWS': news, 'TOPS': tops, 'REVIEWS': reviews, 'CAL': calendars}

    def display_news_item(self, item, source=None):
        """原题、链接和采集字段只读保留；译题质量信息是独立的展示元数据。"""
        result = dict(item)
        day = self.contract.news_day(item)
        if day:
            result['iso'] = day
        else:
            result.pop('iso', None)
        if source and not result.get('source'):
            result['source'] = source
        original = item.get('title') or ''
        checked = self.resolve_cached_title(original, candidate=item.get('title_zh') or '', cache=self.TITLE_CACHE)
        result['title_zh'] = checked['title_zh']
        result['title_display'] = checked['title_zh'] or self.normalize_title(original)
        result['translation_status'] = checked['status']
        result['title_translation'] = checked
        return result

    def _ann_items(self, pid):
        """公告CSV快照 → feed items（近10条去重）"""
        _, rows = self.tables.get(pid, ([], []))
        seen, items = set(), []
        for row in sorted(rows, key=lambda r: r.get('数据日期', ''), reverse=True):
            date = row.get('数据日期') or ''
            title = (row.get('标题') or row.get('公告标题') or '').strip()
            if not title:
                continue
            url = (row.get('链接') or '').strip()
            if not url:
                match = re.search(r'https?://[^\s,;，；]+\.pdf', (row.get('备注') or '') + ' ' + (row.get('数据来源') or ''), re.I)
                url = match.group() if match else ''
            identity = url or (date, title)
            if identity in seen:
                continue
            seen.add(identity)
            items.append({'date': date[5:10], 'iso': date, 'title': title,
                          'title_zh': '', 'url': url, 'source': row.get('类型', '')})
            if len(items) == 10:
                break
        return items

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

    def _img_media(self, path, pid, digest, media_root):
        """卡片、精选和灯箱共享一份离线图。限制两边及总字节，缩放不裁剪、不放大。"""
        import io
        from PIL import ImageOps

        # 内容指纹避免文章夹同名覆盖、标题含 URL 特殊字符以及变更后沿用旧缓存。
        name = digest[:24] + '.jpg'
        relative = f'{self.media_prefix}/{pid}/{name}'
        if not self.write:
            return relative
        with self.image_module.open(path) as source:
            im = ImageOps.exif_transpose(source)
        if 'A' in im.getbands() or 'transparency' in im.info:
            rgba = im.convert('RGBA')
            im = self.image_module.new('RGB', rgba.size, 'white')
            im.paste(rgba, mask=rgba.getchannel('A'))
        else:
            im = im.convert('RGB')
        im.thumbnail((1024, 1536), self.image_module.LANCZOS)
        # 为复杂照片保留质量下限，仍超限时降低分辨率，避免低质量文字和色块。
        budget = 192 * 1024
        quality = 86
        while True:
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=quality, optimize=True)
            if buf.tell() <= budget:
                break
            if quality > 78:
                quality -= 4
            else:
                ratio = min(0.9, math.sqrt(budget / buf.tell()))
                im.thumbnail((max(1, int(im.width * ratio)), max(1, int(im.height * ratio))),
                             self.image_module.LANCZOS)
        target = Path(media_root) / pid / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(buf.getvalue())  # 写盘失败交给原子构建回滚，不能悄悄发布缺图版
        return relative

    def _scan_reviews(self, rel, noimg='', pid='', media_root=None):
        """按发布日期、同日排序值取最近六篇，只解码本次入板条目的同篇候选图。"""
        from _review_media import review_candidates
        from _phone_topics import is_phone_launch, launch_label

        rdir = Path(self.FIX) / '图文数据' / rel
        metas = []
        for fp in rdir.glob('*/*/_meta.json'):
            m = _read_json(fp)
            if isinstance(m, dict) and m.get('产品名') and m.get('原文链接'):
                if pid == 'P42':
                    if not is_phone_launch(m['产品名']):
                        continue
                    m['品类tag'] = launch_label(m['产品名'])
                metas.append((m, fp.parent))
        self.review_metas[pid] = [m for m, _ in metas]
        if not metas:
            return None
        metas.sort(key=lambda x: (x[0].get('发布日期') or '', float(x[0].get('排序值') or 0)), reverse=True)
        # 同一模块不同文章共用的头像、站点素材先排除，以便有后备图时仍能选到。
        owners = {}
        selected = []
        for m, folder in metas[:6]:
            photos, reason = review_candidates(folder, m.get('照片'))
            selected.append((m, photos, reason))
            for _, digest in photos:
                owners.setdefault(digest, set()).add(m['原文链接'])
        items = []
        for m, photos, reason in selected:
            src = ''
            for path, digest in photos:
                if len(owners[digest]) > 1:
                    reason = 'pending-review'
                    continue
                src = self._img_media(path, pid, digest, media_root)
                break
            item = {'name': m['产品名'], 'tag': m.get('品类tag', ''),
                    'date': (m.get('发布日期') or '')[5:10], 'iso': m.get('发布日期') or '',
                    'chips': [str(c) for c in (m.get('chips') or [])[:6]],
                    'desc': m.get('摘要', ''), 'url': m['原文链接'], 'img': src}
            if not src:
                item['imgState'] = reason
            items.append(item)
        return {'items': items, 'noimg': noimg,
                'updated': max(m.get('发布日期') or '' for m, _ in metas)}


def render_data_js(payload):
    # v1 的五段 JSON 一并压紧；去掉扩展后仍用原分隔符，旧包可逐字节复现。
    separators = (',', ':') if '_analytics' in payload['DDATA'] else None

    def js(value):
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=separators).replace('</', '<\\/')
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
               build_context=None, write=True, enable_analytics=None):
    """Return {DDATA, NEWS, TOPS, REVIEWS, CAL}. write=False creates no files.

    build_context accepts a dict, JSON string or JSON file path; otherwise reads
    DNS_BUILD_CONTEXT. Pipeline-supplied retained input must already be materialized.
    output defaults to base_dir/data.js, media defaults to output.parent/媒体.
    Auto-detect v1 from base_dir/分析配置 and the local 分析治理.py. Missing either
    preserves the legacy payload; enable_analytics=True explicitly requires both.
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
        payload = builder.build(str(stage) if stage else None, enable_analytics=enable_analytics)
        # 逐款明细只随共享 data.js 保存一份。部门页不各自重复嵌入，历史无工作台版本不受影响。
        contract_path = base / '竞品契约.py'
        if '_analytics' in payload['DDATA'] and (contract_path.is_file() or (base / '经营分析/资料/竞品销售.json').exists()):
            spec = importlib.util.spec_from_file_location('_rival_contract', contract_path)
            rival_contract = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(rival_contract)
            payload['DDATA']['_rivals'] = rival_contract.load_rivals(base)
        research = base / '品类契约.py'
        if '_analytics' in payload['DDATA'] and (research.is_file() or (base / '经营分析/资料/五类市场.json').exists()):
            spec = importlib.util.spec_from_file_location('_five_market_contract', research)
            market_contract = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(market_contract)
            payload['DDATA']['_fiveMarkets'] = market_contract.load_market(base)
        us_focus_contract = base / '美站聚焦契约.py'
        if '_analytics' in payload['DDATA'] and (us_focus_contract.is_file() or (base / '经营分析/资料/美站聚焦决策.json').exists()):
            spec = importlib.util.spec_from_file_location('_us_focus_contract', us_focus_contract)
            focus_contract = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(focus_contract)
            payload['DDATA']['_usFocus'] = focus_contract.load_us_focus(base)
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
