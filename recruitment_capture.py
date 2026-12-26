"""在已经获准的 Cua Driver 会话读取 BOSS 企业职位页。仅使用可见列表，无 Cookie 或站点 API。"""
from __future__ import annotations

import contextlib
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import queue
import random
import re
import shutil
import subprocess
import tempfile
import threading
import time
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit


def check(test, message):
    if not test:
        raise ValueError(message)


class Driver:
    """单一 stdio MCP 连接。只在当次连接内使用新绑定的标签页能力。"""
    def __init__(self, args):
        self.args = args
        self.session = args.session or 'recruit-' + os.urandom(5).hex()
        self.seq = 0

    def rpc(self, method, params, notify=False):
        self.seq += 1
        body = {'jsonrpc': '2.0', 'method': method, 'params': params}
        if not notify:
            body['id'] = self.seq
        self.proc.stdin.write(json.dumps(body, ensure_ascii=False) + '\n')
        self.proc.stdin.flush()
        if notify:
            return
        while True:
            try:
                line = self.q.get(timeout=75)
            except queue.Empty:
                raise RuntimeError('驱动超时，已停止，不重试可能已执行的操作') from None
            check(line, '本地驱动连接中断')
            obj = json.loads(line)
            if obj.get('id') != self.seq:
                continue
            check('result' in obj, '本地驱动拒绝此操作，未继续')
            return obj['result']

    def call(self, name, **payload):
        res = self.rpc('tools/call', {'name': name, 'arguments': dict(payload, session=self.session)})
        value = res.get('structuredContent') or {}
        if not value:
            for part in res.get('content', []):
                if part.get('type') == 'text':
                    with contextlib.suppress(ValueError):
                        value = json.loads(part['text'])
                        break
        if name == 'get_browser_state' and 'window_id' in payload and isinstance(value, dict):
            error = value.get('error') or {}
            code = (error.get('code') if isinstance(error, dict) else error) or value.get('code') or value.get('status')
            if code in ('browser_requires_setup', 'browser_consent_required'):
                return {'setup_needed': True}
        check(isinstance(value, dict) and value and not res.get('isError')
              and value.get('status') not in ('error', 'refused', 'blocked')
              and not value.get('error') and not value.get('refused') and not (value.get('dialog') or {}).get('present'),
              '驱动未授权、操作被拒绝或页面弹窗。请核对已授权的 Edge 会话后再运行')
        return value

    def __enter__(self):
        exe = shutil.which('cua-driver')
        check(exe, '未安装 cua-driver')
        cmd = [exe, 'mcp']
        if self.args.driver_socket:
            cmd += ['--socket', self.args.driver_socket]
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                     text=True, encoding='utf-8', bufsize=1)
        self.q = queue.Queue()
        def reader():
            try:
                for line in self.proc.stdout:
                    self.q.put(line)
            finally:
                self.q.put('')
        threading.Thread(target=reader, daemon=True).start()
        try:
            self.rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {},
                                    'clientInfo': {'name': 'recruitment-reader', 'version': '1.0'}})
            self.rpc('notifications/initialized', {}, True)
            names = {tool['name'] for tool in self.rpc('tools/list', {})['tools']}
            check({'get_browser_state', 'browser_navigate', 'list_windows'} <= names, '驱动缺少网页只读或导航功能')
            wins = self.call('list_windows', app='msedge')
            if not wins.get('windows'):
                wins = self.call('list_windows', app='Edge')
            choices = [w for w in wins.get('windows', []) if w.get('is_on_screen') and not w.get('minimized')
                       and ('BOSS' in w.get('title', '').upper() or '直聘' in w.get('title', ''))
                       and (not self.args.pid or w.get('pid') == self.args.pid)
                       and (not self.args.window_id or w.get('window_id') == self.args.window_id)]
            check(len(choices) == 1, '请在已授权的 Edge 窗口中选中唯一一个 BOSS 招聘标签，或指定 --pid 和 --window-id')
            win = choices[0]
            # 只在用户指定的已授权驱动上请求原生绑定，不自行授予权限。
            reply = self.call('get_browser_state', pid=win['pid'], window_id=win['window_id'])
            if reply.get('setup_needed') and self.args.driver_socket:
                self.call('browser_prepare', pid=win['pid'], window_id=win['window_id'],
                          strategy={'kind': 'existing_profile'})
                reply = self.call('get_browser_state', pid=win['pid'], window_id=win['window_id'])
            check(reply.get('status') == 'ok' and reply.get('binding_quality') == 'exact'
                  and reply.get('mutation_allowed') is True, '当前窗口没有精确授权，已停止')
            tabs = [tab for tab in reply['tabs'] if tab.get('active') is True
                    and urlsplit(tab.get('url', '')).netloc == 'www.zhipin.com']
            check(len(tabs) == 1, '请选中已登录的 BOSS 企业岗位标签，其他标签不会被操作')
            self.target = {'target_id': reply['target_id'], 'tab_id': tabs[0]['tab_id']}
            self.last = self.snapshot()[0]
            check(urlsplit(self.last).path.startswith('/gongsi/job/'), '请在目标标签页打开已登录的企业职位列表')
            return self
        except BaseException:
            self.__exit__()
            raise

    def __exit__(self, *unused):
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.terminate()
            self.proc.wait(timeout=5)

    def snapshot(self):
        refs, token, url = {}, None, None
        for _ in range(40):
            opts = dict(self.target, snapshot_format='semantic_v2')
            if token:
                opts['continuation'] = token
            snap = self.call('get_browser_state', **opts)
            current = snap.get('page', {}).get('url', '')
            location = urlsplit(current)
            check(location.scheme == 'https' and location.netloc == 'www.zhipin.com'
                  and not re.search(r'/(?:login|verify|captcha|security-check|safe/)', location.path, re.I),
                  '出现登录、验证或站外跳转，已停止')
            url = url or current
            check(current == url, '读取期间页面发生变化')
            for item in (snap.get('refs') or []) + (snap.get('content_refs') or []):
                label = item.get('name') or ''
                check(not re.search(r'安全验证|访问过于频繁|请完成验证|拖动滑块|请登录后|登录后查看|验证码登录|异常访问', label),
                      '登录、限流或安全验证，已保留进度并停止')
                if item.get('ref') and re.fullmatch(r'p[0-9]+:[0-9]+', item['ref']):
                    refs.setdefault(item['ref'], item)
            token = snap.get('snapshot', {}).get('continuation') or snap.get('continuation')
            if not token:
                check(snap.get('snapshot', {}).get('complete') is not False and refs, '页面快照不完整')
                return url, list(refs.values())
        raise ValueError('页面过长或分页异常')

    def read(self, url, wait):
        check(self.snapshot()[0] == self.last, '标签页已被用户切换或导航，停止采集')
        self.call('browser_navigate', **self.target, url=url)
        time.sleep(wait)
        actual, refs = self.snapshot()
        a, b = urlsplit(actual), urlsplit(url)
        check(a.path == b.path and parse_qs(a.query) == parse_qs(b.query), '公司、分页或筛选条件跳转，已停止')
        self.last = actual
        return refs


def total(refs):
    candidates = set()
    labels = [x.get('name', '').strip() for x in refs]
    for i, name in enumerate(labels):
        for text in [name, ''.join(labels[i:i+2]) if name in ('在招职位','在招岗位','招聘职位','全部职位') else '']:
            match = re.fullmatch(r'(?:在招职位|在招岗位|招聘职位|全部职位)\s*[（(：:]?\s*([\d,]+)\s*(?:个|条)?[)）]?', text)
            if match:
                candidates.add(int(match[1].replace(',', '')))
            match = re.fullmatch(r'([\d,]+)\s*(?:个)?(?:在招职位|在招岗位|招聘职位)', text)
            if match:
                candidates.add(int(match[1].replace(',', '')))
    check(len(candidates) == 1, '无法唯一确认主体挂牌数。请提供同日独立核验的 --counts，不使用实收行数代替')
    return candidates.pop()


def valid_url(url, allowed):
    u = urlsplit(url)
    match = re.fullmatch(r'/gongsi/job/(?:c\d+/)?(?:\d{6}/)?([A-Za-z0-9_~-]+)\.html', u.path)
    check(u.scheme == 'https' and u.netloc == 'www.zhipin.com' and not u.fragment and match
          and match[1] in allowed and re.fullmatch(r'(?:experience=\d+)?', u.query), '计划包含未核实地址')
    return match[1]


def collect(args, hr, config):
    from boss_full import boss_full_pipeline as boss
    cfg = json.loads(config.read_text('utf-8-sig'))
    selected = args.company or [x['short_name'] for x in cfg['companies']]
    profiles = {e['entity_id']: e for c in cfg['companies'] if c['short_name'] in selected for e in c['entities']}
    check(profiles and len(set(selected)) == len(selected), '公司范围无效')
    day = args.date
    folder = hr / '原始采集' / day
    check(folder.absolute() == folder.resolve(), '采集目录必须位于项目内部')
    complete, countsfile = folder / 'checkpoint.json', folder / 'counts.json'
    check(not complete.exists() and not (hr / '标准汇总' / day).exists(), '当日已有汇总或完整分页数据，禁止覆盖，请用原包重放')
    folder.mkdir(parents=True, exist_ok=True)
    confighash = hashlib.sha256(config.read_bytes()).hexdigest()
    with tempfile.TemporaryDirectory() as tmp:
        planfile = Path(tmp) / 'plan.json'
        # 含在校生分区仅用于全量对账。岗位清洗时强制排除。
        boss.cmd_plan(SimpleNamespace(config=config, date=day, companies=','.join(selected),
                                      include_intern=True, out=str(planfile)))
        plan = json.loads(planfile.read_text('utf-8'))
    jobs = [x for x in plan['batches'] if not x['batch_key'].endswith('_计数核对')]
    check(len(set(x['batch_key'] for x in jobs)) == len(jobs), '重复采集分区')
    for item in jobs:
        valid_url(item['url'], profiles)
    pacing = cfg['default_pacing']
    known = set(cfg['province_map']) | set(cfg['known_cities_extra'])
    checkpoint = {'date': day, 'schema_version': cfg['schema_version'], 'batches': {}}
    expected = {}
    if args.counts:
        checked = json.loads(args.counts.read_text('utf-8-sig'))
        check(checked['date'] == day and checked['scope'] == '完整列表', '主体计数文件日期或范围不符')
        expected = checked['counts']
    calls = 0
    with Driver(args) as browser:
        def read(url):
            nonlocal calls
            check(dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).date().isoformat() == day, '采集跨日，停止混批')
            if calls and calls % 10 == 0:
                time.sleep(max(30, pacing['page_rest_sec']))
            calls += 1
            return browser.read(url, random.uniform(max(6, pacing['delay_min_sec']), max(12, pacing['delay_max_sec'])))
        if not args.counts:
            for eid, e in profiles.items():
                check(valid_url(e['url'], profiles) == eid, '主体地址不匹配')
                expected[eid] = total(read(e['url']))
        check(set(expected) == set(profiles) and all(type(n) is int and n > 0 for n in expected.values()),
              '主体缺失、零值或计数异常，停止入库')
        ledger = {'date': day, 'scope': '完整列表', 'counts': expected}
        if countsfile.exists():
            check(json.loads(countsfile.read_text('utf-8')) == ledger, '当日核验数量已变化，需复核批次')
        else:
            with countsfile.open('x', encoding='utf-8') as f:
                json.dump(ledger, f, ensure_ascii=False, indent=2)
        seen = {eid: 0 for eid in profiles}
        cache = folder / '分页'
        cache.mkdir(exist_ok=True)
        check(cache.resolve() == cache.absolute(), '分页目录不可使用链接')
        for item in jobs:
            name, url = item['batch_key'], item['url']
            eid = valid_url(url, profiles)
            if seen[eid] == expected[eid]:
                continue
            signatures, pages = set(), {}
            for n in range(1, 15):
                link = url if n == 1 else url + ('&' if '?' in url else '?') + 'page=' + str(n)
                pagefile = cache / (hashlib.sha256(link.encode()).hexdigest() + '.json')
                if pagefile.exists():
                    record = json.loads(pagefile.read_text('utf8'))
                    check(record['url'] == link and record['config'] == confighash and record['date'] == day,
                          '已存分页不属于本批次')
                else:
                    refs = read(link)
                    parsed = boss.parse_refs(refs, known, link)
                    check(not parsed.get('error'), '遇到验证或列表解析失败，已停止')
                    rows = parsed['jobs']
                    if not rows:
                        check(any(re.search(r'暂无(?:相关|符合|在招)?职位|没有找到相关职位|暂无岗位|没有符合条件的职位', x.get('name','')) for x in refs),
                              '未识别到挂牌，也未明确显示空列表，停止写入')
                    check(len(rows) <= 15 and not parsed['missing_city'], '分页或城市字段异常')
                    allow = ('title','salary_raw','exp','edu','city','district','area')
                    clean_rows = [{k: row.get(k, '') for k in allow} for row in rows]
                    check(not re.search(r'1[3-9]\d{9}|@|联系人[：:]|女士|先生|微信号', json.dumps(clean_rows,ensure_ascii=False)),
                          '发现疑似个人信息，未保存该页')
                    record = {'date': day, 'config': confighash, 'url': link, 'jobs': clean_rows,
                              'job_count': len(clean_rows), 'missing_city': 0,
                              'missing_exp': parsed['missing_exp'], 'missing_edu': parsed['missing_edu']}
                    with pagefile.open('x', encoding='utf8') as fp:
                        json.dump(record, fp, ensure_ascii=False)
                count = len(record['jobs'])
                check(count == record['job_count'] and count <= 15, '已存分页条数不符')
                if not count:
                    break
                signature = json.dumps(record['jobs'], sort_keys=True, ensure_ascii=False)
                check(signature not in signatures, '重复页面或分页被重定向，未提交')
                signatures.add(signature)
                pages['p'+str(n)] = record
                seen[eid] += count
                check(seen[eid] <= expected[eid], '采集超过核验总数，存在重复分区')
                if count < 15 or seen[eid] == expected[eid]:
                    break
            if pages:
                checkpoint['batches'][name] = pages
            print(name, '累计', seen[eid], '/', expected[eid], flush=True)
    check(seen == expected, '采集未覆盖全部主体，已保留脱敏分页。请核对分页上限、当日分区和新增城市')
    with complete.open('x', encoding='utf8') as fp:
        json.dump(checkpoint, fp, ensure_ascii=False, indent=2)
    return complete, countsfile
