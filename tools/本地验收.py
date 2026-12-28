"""离线验收候选或已发布目录。不会采集、切换入口、访问模型或推送远端。"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import _release_transaction as release
import _pipeline_runtime as runtime
from 项目管理 import layout, render_nav


def locate(tag):
    if not tag:
        active=release.read_active(ROOT)
        if not active:raise ValueError('未找到本地正式入口。可先 build --candidate-only，再用 --release 指定候选编号。')
        tag=active['build_id']
    if not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}',tag):
        raise ValueError('请传入完整版本编号。')
    options=[base/tag for base in (ROOT/'._pipeline/staging',ROOT/'发布产物/releases')]
    found=[p for p in options if p.is_dir() and p.resolve()==p.absolute()]
    if len(found)!=1:raise ValueError('未找到唯一候选或正式目录。')
    meta=release.validate_release(found[0])
    if meta['build_id']!=tag:raise ValueError('版本号与清单不符。')
    return found[0],meta


def main(argv=None):
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--release',help='指定本地候选或正式版本。省略时使用当前正式入口')
    ap.add_argument('--full',action='store_true',help='增加真实浏览器离线操作、版式、来源与导出检查')
    ap.add_argument('--with-history',action='store_true',help='另用受控旧快照重放历史验收')
    args=ap.parse_args(argv)
    node=shutil.which('node')
    if not node:raise ValueError('本机需要 Node.js 才能运行前端测试。')
    folder,meta=locate(args.release)
    tag=folder.name
    stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    out=ROOT/'._pipeline/qa'/tag/stamp
    out.mkdir(exist_ok=False,parents=True)
    info=layout()
    render_nav(ROOT,folder)
    before=runtime.sha256_file(folder/'manifest.json')
    report={'id':tag,'manifest':before,'gate':meta['gate_level'],'qualityReasonCount':len(meta['degraded_reasons']),
            'full':args.full,'history':args.with_history,'checks':[]}
    def save():
        runtime.atomic_write_json(out/'result.json',report)
    save()
    env={k:v for k,v in os.environ.items() if not k.upper().startswith(('DNS_GLM_', 'DNS_PEER_', 'ZHIPUAI_API_KEY', 'BIGMODEL_API_KEY'))}
    env.update(PYTHONIOENCODING='utf-8',PYTHONDONTWRITEBYTECODE='1',DNS_BOARD_DIR=str(folder),DNS_CHAT_BOARD=str(folder))
    py=[sys.executable,'-B','-X','utf8']
    checks=[
        ('Python当前回归',py+['-m','unittest','discover','-s','tests','-p','test_*.py']),
        ('脚本语法',[node,'tests/check_static_scripts.cjs',str(folder),*[p['file'] for p in info['pages']]]),
        ('计算及AI协议',[node,'--test','tests/local_topics.cjs','tests/ai_board_sources.cjs','tests/ai_chat_service.cjs']),
        ('竞品问答',[node,'tests/竞品/问答兼容.cjs',tag,str(out/'问答')])]
    if args.full:
        checks.extend([
            ('部门专题',[node,'tests/verify_local_topics.cjs',str(folder),str(out/'部门专题')]),
            ('人力分平台与岗位明细',[node,'tests/verify_boss_focus.cjs',str(folder),str(out/'人力岗位')]),
            ('稀疏类目',[node,'tests/竞品/稀疏类目验收.cjs',str(folder),str(out/'稀疏类目')]),
            ('对话模拟',[node,'tests/ai_chat_browser.cjs',str(folder),str(out/'对话模拟')]),
            ('五部门交互',[node,'tests/竞品/五部门验收.cjs',str(folder),str(out/'五部门交互')]),
            ('全局查找与对话体验',[node,'tests/verify_discovery.cjs',str(folder),str(out/'查找与对话')]),
            ('五类市场与问答',[node,'tests/verify_five_markets.cjs',str(folder),str(out/'五类市场')]),
            ('气象历史与履约',py+['-m','unittest','discover','-s','tests/气象','-p','test_*.py']),
            ('物流气象规则',[node,'--test','tests/气象/test_weather.cjs']),
            ('物流气象展示',[node,'tests/气象/verify_weather.cjs',str(folder),str(out/'物流气象')]),
            ('分页面及单文件',[node,'tests/verify_department_dashboards.cjs'])])
        current=release.read_active(ROOT)
        if current and current['build_id']==tag:
            checks.append(('正式入口',[node,'tests/竞品/本地入口验收.cjs',str(ROOT/'发布产物'),str(out/'正式入口'),tag]))
            if (ROOT/'项目导航.html').is_file() and release.parse_data_snapshot(ROOT/'看板')[0]['build_id']==tag:
                checks.append(('项目导航',[node,'tests/verify_project_navigation.cjs',str(out/'项目导航')]))
    if args.with_history:checks.append(('历史回归',py+['tests/run_historical.py']))
    print('验收',tag,'|',len(checks),'组。记录目录',out.relative_to(ROOT),flush=True)
    for label,cmd in checks:
        started=time.monotonic()
        try:
            with (out/(label+'.log')).open('wb') as stream:
                result=subprocess.run(cmd,cwd=ROOT,env=env,stdin=subprocess.DEVNULL,stdout=stream,
                                      stderr=subprocess.STDOUT,timeout=720)
            code=result.returncode
        except subprocess.TimeoutExpired:code=124
        elapsed=round(time.monotonic()-started,2)
        report['checks'].append({'name':label,'returncode':code,'elapsed':elapsed})
        print('通过' if not code else '未通过',label,elapsed,'秒',flush=True)
        save()
    release.validate_release(folder)
    report['unchanged']=runtime.sha256_file(folder/'manifest.json')==before
    report['passed']=report['unchanged'] and all(not x['returncode'] for x in report['checks'])
    save()
    print('功能检查', '通过' if report['passed'] else '存在未通过项','| 数据质量',report['gate'],'| 提示',report['qualityReasonCount'],'条')
    return 0 if report['passed'] else 2


if __name__=='__main__':
    try:sys.exit(main())
    except (OSError,ValueError,KeyError,release.ReleaseError) as e:
        print('验收无法完成。',str(e),file=sys.stderr);sys.exit(2)
