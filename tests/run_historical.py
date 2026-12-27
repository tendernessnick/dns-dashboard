"""在临时目录复现 Wave 6-B 的受控验收。保持历史断言原样，不拿当前资料套旧日期。"""
from pathlib import Path
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[1]
ARCHIVED=ROOT/'tests/历史回归/Wave6'
SNAPSHOT='20261226T063851Z-2b26c3a40f8d'
LEGACY='20261218T085513Z-bab092555f31'
EXCLUDED={'__pycache__','_keys.py','_keys.txt','.git','node_modules','抽查归档','同业招聘信息搜集','人工投递箱'}

def copy_tree(src,dest):
    if src.is_symlink() or src.name in EXCLUDED or src.suffix in ('.log','.pyc'):return
    if src.is_dir():
        dest.mkdir(exist_ok=True,parents=True)
        for f in src.iterdir():copy_tree(f,dest/f.name)
    elif src.is_file():
        dest.parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(src,dest)

def locations(root):
    return (root/'._pipeline/work'/SNAPSHOT,root/'._pipeline/staging'/SNAPSHOT,
            root/'._pipeline/work'/LEGACY/'build_context.json',root/'发布产物/releases'/LEGACY/'data.js')

def run(root):
    work,candidate,context,legacy=locations(root)
    for p in (work/'看板/分析治理.py',work/'看板数据固化/词条注册表.csv',candidate/'data.js',context,legacy):
        if not p.is_file():
            raise FileNotFoundError(f'缺少历史快照，不能用本次构建代替。请恢复 {p.relative_to(root)}')
    if json.loads((candidate/'manifest.json').read_text('utf-8-sig'))['build_id']!=SNAPSHOT:
        raise ValueError('历史快照编号不符')
    with tempfile.TemporaryDirectory(prefix='dns-qa-wave6-') as name:
        sandbox=Path(name)
        for folder in ['看板','看板数据固化']:
            copy_tree(work/folder,sandbox/folder)
        copy_tree(candidate/'data.js',sandbox/'candidate/data.js')
        copy_tree(context,sandbox/'legacy/build_context.json')
        copy_tree(legacy,sandbox/'legacy/data.js')
        copy_tree(root/'schemas',sandbox/'schemas')
        for name in ['test_wave2_analytics.py','test_wave2_numeric.py']:
            src=ARCHIVED/name
            if not src.is_file():raise FileNotFoundError(src)
            copy_tree(src,sandbox/'tests'/name)
        guard=(ROOT/'tests/wave2_audit_guard.py').read_text(encoding='utf-8')
        (sandbox/'sitecustomize.py').write_text('QA_REAL_ROOT='+repr(str(root))+'\n'+guard,encoding='utf-8')
        env={k:v for k,v in os.environ.items() if not k.upper().startswith(('DNS_', 'PYTHONPATH'))}
        env.update(PYTHONPATH=str(sandbox),PYTHONDONTWRITEBYTECODE='1',PYTHONIOENCODING='utf-8',
                   DNS_BOARD_DIR=str(sandbox/'candidate'))
        print('历史验收',SNAPSHOT,'对照',LEGACY,flush=True)
        return subprocess.run([sys.executable,'-B','-X','utf8','-m','unittest','discover','-s','tests',
                               '-p','test_wave2_*.py'],cwd=sandbox,env=env,timeout=240).returncode

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT,help='含历史受控快照的项目根目录')
    try:sys.exit(run(parser.parse_args().root.resolve()))
    except (FileNotFoundError,ValueError) as error:
        print(error,file=sys.stderr)
        sys.exit(2)
