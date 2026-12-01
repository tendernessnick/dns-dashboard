# -*- coding: utf-8 -*-
"""Python 3.9/3.10 兼容补丁：补齐 unittest.TestCase.enterContext（3.11 才引入）。

测试文件顶部 import 本模块即可；解释器已自带该 API 时零影响。
行为对齐 CPython 实现：进入上下文并注册清理。"""
import unittest

if not hasattr(unittest.TestCase, 'enterContext'):
    def _enter_context(self, cm):
        result = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)
        return result

    unittest.TestCase.enterContext = _enter_context
