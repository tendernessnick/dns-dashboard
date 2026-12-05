"""Windows系统编码不可影响采集成功/失败的机器可读状态。

P0 更新：run_all 已改用 _pipeline_runtime 系统租约（原非原子 _lock_acquire 已移除）；
本测试将 HERE 与 PROJECT_ROOT 指向临时项目，让采集子流程在临时根上获取真实租约
（._pipeline/pipeline.lock 落在临时目录，不触碰真实仓库）。
"""
import contextlib
import importlib.util
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / '看板数据固化/采集脚本'
sys.path.insert(0, str(SCRIPTS))
import run_all


class CollectorEncodingTests(unittest.TestCase):
    def test_child_status_is_utf8_even_if_parent_environment_requests_gbk(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            script = root / 'collect_P999_编码.py'
            script.write_text("print(('成功', '中文详情', 0.1))\n", encoding='utf-8')
            with patch.object(run_all, 'HERE', str(root)), \
                    patch.object(run_all, 'PROJECT_ROOT', root), \
                    patch.object(run_all.common, 'begin_run', return_value='encoding_test'), \
                    patch.object(run_all, 'write_state') as state, \
                    patch.object(run_all, 'write_news_health'), \
                    patch.object(run_all.time, 'sleep'), \
                    patch.object(sys, 'argv', ['run_all.py', 'P999']), \
                    patch.dict(os.environ, {'PYTHONIOENCODING': 'cp936'}), \
                    contextlib.redirect_stdout(io.StringIO()):
                run_all.main()
            self.assertEqual(state.call_args.args[2:5], (1, 0, 0))
            result = state.call_args.args[5][0]
            self.assertEqual(result[2:4], ('成功', '中文详情'))
            # 真实系统租约落在临时项目根（P0 契约：锁文件保留不删除），真实仓库不受影响
            self.assertTrue((root / '._pipeline' / 'pipeline.lock').exists())


if __name__ == '__main__':
    unittest.main()
