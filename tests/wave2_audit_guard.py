"""仅由 prepare_wave2_qa.py 写为隔离目录 sitecustomize；不导入产品模块。"""
import os
import sys
_real=QA_REAL_ROOT.casefold()
def _guard(event,args):
    if event=='open' and isinstance(args[0],(str,bytes,os.PathLike)):
        path=os.path.abspath(os.fsdecode(args[0])).casefold()
        if path.startswith(_real):
            if os.path.basename(path)=='_keys.py' or any(x in path for x in ('sorftime亚马逊','同业招聘信息搜集')):raise PermissionError('QA forbidden input')
            mode,flags=args[1:3]
            if isinstance(mode,str) and any(x in mode for x in 'wax+') or isinstance(flags,int) and flags&(os.O_WRONLY|os.O_RDWR|os.O_CREAT|os.O_TRUNC):raise PermissionError('QA production write blocked')
    if event in ('os.mkdir','os.remove','os.rmdir','os.rename','os.replace'):
        for path in args[:2] if event in ('os.rename','os.replace') else args[:1]:
            if isinstance(path,(str,bytes,os.PathLike)) and os.path.abspath(os.fsdecode(path)).casefold().startswith(_real):raise PermissionError('QA production mutation blocked')
    if event in ('socket.connect','socket.getaddrinfo'):raise PermissionError('QA network blocked')
sys.addaudithook(_guard)
