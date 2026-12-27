"""O-04: only fictional TemporaryDirectory archives; no live archive reads/writes."""
import contextlib
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock
import importlib.util

FIX=Path(__file__).resolve().parents[1]/'看板数据固化'
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,file)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

class WeeklyFailureTests(unittest.TestCase):
    def fixture(self, folder):
        root=Path(folder);archive=root/'fictional_archive';archive.mkdir()
        (archive/'周度抽查核对单_20000101.md').write_bytes(b'fictional filled human evidence')
        (root/'reg.csv').write_text('P号,词条,可靠度,状态,采集器\nP1,fictional,C,在板,fixture\n',encoding='utf-8-sig')
        (root/'prov.csv').write_text('P号,来源URL\nP1,https://example.invalid/fixture\n',encoding='utf-8-sig')
        with mock.patch.object(sys,'argv',['weekly']):weekly=load('qa_w3_weekly_'+root.name,FIX/'采集脚本'/'生成_周度抽查.py')
        before={p.name:p.read_bytes() for p in archive.iterdir()}
        patch=mock.patch.multiple(weekly,ARCHIVE=str(archive),FIX=str(root),REG=str(root/'reg.csv'),PROV=str(root/'prov.csv'),STATE=str(root/'missing.json'),N=1)
        return weekly,archive,before,patch

    def test_O04_permission_denied_is_explicit_and_preserves_old_files(self):
        with tempfile.TemporaryDirectory() as folder:
            weekly,archive,before,patch=self.fixture(folder);stdout=io.StringIO();real_open=open;attempts=[]
            def deny_new_file(path,mode='r',*args,**kwargs):
                if mode=='x':attempts.append(Path(path).name);raise PermissionError('fictional write permission denied')
                return real_open(path,mode,*args,**kwargs)
            with patch,mock.patch.object(weekly,'last_value',return_value=('2026-12-01','数值',1,'fictional')),mock.patch.object(weekly,'open',side_effect=deny_new_file,create=True),contextlib.redirect_stdout(stdout):
                with self.assertRaisesRegex(PermissionError,'fictional write permission denied'):weekly.main()
            self.assertEqual(len(attempts),1,'exclusive-create boundary was not exercised')
            self.assertEqual({p.name:p.read_bytes() for p in archive.iterdir()},before)
            self.assertNotIn('已生成',stdout.getvalue())

    def test_O04_interrupted_write_never_publishes_partial_final_markdown(self):
        with tempfile.TemporaryDirectory() as folder:
            weekly,archive,before,patch=self.fixture(folder);stdout=io.StringIO();create=weekly.create_checklist
            class InterruptedWriter:
                def __init__(self, real):self.real=real;self.name=real.name;self.calls=0
                def __enter__(self):return self
                def __exit__(self,*args):self.real.close();return False
                def write(self,text):
                    self.calls+=1
                    if self.calls==2:raise OSError('fictional disk interrupted after first header')
                    return self.real.write(text)
            def failing(day):return InterruptedWriter(create(day))
            with patch,mock.patch.object(weekly,'last_value',return_value=('2026-12-01','数值',1,'fictional')),mock.patch.object(weekly,'create_checklist',side_effect=failing),contextlib.redirect_stdout(stdout):
                with self.assertRaisesRegex(OSError,'fictional disk interrupted'):weekly.main()
            self.assertEqual({k:(archive/k).read_bytes() for k in before},before)
            self.assertNotIn('已生成',stdout.getvalue())
            remaining={p.name:p.read_text(encoding='utf-8') for p in archive.glob('*.md') if p.name not in before}
            self.assertEqual(remaining,{},'failed creation left a final-name partial checklist: '+repr(remaining))

if __name__=='__main__':unittest.main(verbosity=2)
