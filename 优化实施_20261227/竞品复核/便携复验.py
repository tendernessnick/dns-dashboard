"""复用原来的解压、目录隔离和本机模型实启检查，只换待测发行包。"""
from pathlib import Path
import importlib.util

tool=Path(__file__).resolve().parents[1]/'测试/便携异目录.py'
spec=importlib.util.spec_from_file_location('isolated_portable_check',tool)
check=importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)
check.NAME='DNS经营看板_竞品版_20261227'
check.ARCHIVE=check.DEST/(check.NAME+'_Windows便携版.zip')
if __name__=='__main__':
    check.run()
