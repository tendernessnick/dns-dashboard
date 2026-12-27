"""创建不含密钥/冻结目录/真实抽查归档的 Wave2 隔离验收工作区。

python tests/prepare_wave2_qa.py --candidate <build_id> --legacy <build_id> --work <empty-own-folder>
随后使用输出的 run_python.ps1 / run_browser.ps1。只准备测试夹具，不构建/切入口/采集。
"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1])
    p.add_argument('--candidate',default='20261225T094040Z-b7f8a3daa39d')
    p.add_argument('--legacy',default='20261218T085513Z-bab092555f31')
    p.add_argument('--work',type=Path,required=True)
    p.add_argument('--playwright',required=True)
    p.add_argument('--browser',required=True)
    args=p.parse_args();root=args.root.resolve();work=args.work.resolve()
    if work==root or root in work.parents:raise ValueError('work must be outside project')
    if work.exists() and any(work.iterdir()):raise ValueError('work must be empty')
    banned={'_keys.py','__pycache__','.git','sorftime亚马逊','同业招聘信息搜集','抽查归档'}
    hashes={}
    def copy(src,dst):
        if src.name in banned or src.is_symlink():return
        if src.is_dir():
            dst.mkdir(parents=True,exist_ok=True)
            for item in src.iterdir():copy(item,dst/item.name)
        elif src.is_file():
            dst.parent.mkdir(parents=True,exist_ok=True)
            hashes[str(src)]=hashlib.sha256(src.read_bytes()).hexdigest();shutil.copyfile(src,dst)
    work.mkdir(parents=True,exist_ok=True)
    for name in ['tests','看板','schemas']:copy(root/name,work/name)
    for script in ('test_wave2_analytics.py','test_wave2_numeric.py'):
        copy(root/'tests'/'历史回归'/'Wave6'/script,work/'tests'/script)
    for file in root.glob('*.py'):copy(file,work/file.name)
    for name in ['合理区间推导.py','迁移_TWS口径_20261111.py']:copy(root/'docs'/'数据治理'/'工具'/name,work/'docs'/'数据治理'/'工具'/name)
    for name in ['采集脚本','源文件']:copy(root/'看板数据固化'/name,work/'看板数据固化'/name)
    for file in (root/'看板数据固化').iterdir():
        if file.is_file():copy(file,work/'看板数据固化'/file.name)
    copy(root/'._pipeline'/'baselines'/args.candidate/'input',work/'看板数据固化')
    copy(root/'._pipeline'/'staging'/args.candidate,work/'candidate')
    # 既有结构测试仍读取 看板/data.js；仅在隔离副本中映射到同一候选。
    for file in (work/'candidate').iterdir():
        if file.is_file() and file.suffix in ('.html','.js','.json'):shutil.copyfile(file,work/'看板'/file.name)
    copy(root/'._pipeline'/'work'/args.legacy/'build_context.json',work/'legacy'/'build_context.json')
    copy(root/'发布产物'/'releases'/args.legacy/'data.js',work/'legacy'/'data.js')
    (work/'before-hashes.json').write_text(json.dumps(hashes,ensure_ascii=False,indent=2),encoding='utf-8')
    # Python 主/子进程拒绝真实网络、真实项目写入和敏感输入读取。
    guard=(Path(__file__).parent/'wave2_audit_guard.py').read_text(encoding='utf-8')
    (work/'sitecustomize.py').write_text('QA_REAL_ROOT='+repr(str(root))+'\n'+guard,encoding='utf-8')
    env=dict(os.environ,PYTHONIOENCODING='utf-8',PYTHONDONTWRITEBYTECODE='1',PYTHONPATH=str(work),DNS_BOARD_DIR=str(work/'candidate'))
    fixture="import sys,json;from pathlib import Path;sys.path.insert(0,'tests');import test_wave2_analytics as t;p=t.builder.build_data(base_dir=t.BOARD,data_dir=t.FIX,build_context=json.loads((t.ROOT/'legacy/build_context.json').read_text(encoding='utf-8')),write=False);(t.ROOT/'legacy/data_analytics.js').write_text(t.builder.render_data_js(p),encoding='utf-8')"
    subprocess.run([sys.executable,'-B','-c',fixture],cwd=work,env=env,check=True)
    quote=lambda s:"'"+str(s).replace("'","''")+"'"
    common="\n".join(['$env:PYTHONIOENCODING=\'utf-8\'','$env:PYTHONDONTWRITEBYTECODE=\'1\'',f'$env:PYTHONPATH={quote(work)}',f'$env:DNS_BOARD_DIR={quote(work/"candidate")}',f'Set-Location -LiteralPath {quote(work)}'])+'\n'
    (work/'run_python.ps1').write_text(common+f'& {quote(sys.executable)} -B -m unittest discover -s tests -p "test_*.py" -v\nexit $LASTEXITCODE\n',encoding='utf-8-sig')
    browser=common+'\n'.join([f'$env:DNS_PLAYWRIGHT_MODULE={quote(args.playwright)}',f'$env:DNS_BROWSER_EXECUTABLE={quote(args.browser)}',f'$env:DNS_QA_LEGACY_DIR={quote(root/"发布产物"/"releases"/args.legacy)}',f'$env:DNS_WAVE2_OUTPUT={quote(work/"screens")}',f'$env:DNS_STABLE_OUTPUT={quote(work/"stable")}',f'$env:DNS_INTERACTION_OUTPUT={quote(work/"interaction")}'])+'\n$failed=0\nGet-ChildItem tests/verify_*.cjs | ForEach-Object { & node $_.FullName; if($LASTEXITCODE -ne 0){$failed++} }\nif($failed){exit 1}\n'
    (work/'run_browser.ps1').write_text(browser,encoding='utf-8-sig')
    print(json.dumps({'work':str(work),'files':len(hashes),'next':['run_python.ps1','run_browser.ps1']},ensure_ascii=False))

if __name__=='__main__':main()
