"""Windows 作业对象只管理当前进程创建的本机推理子进程，服务退出后由系统一并释放。"""
import os
_JOB=None
def attach(child):
 global _JOB
 if os.name!='nt':return
 import ctypes as c
 from ctypes import wintypes as w
 kernel=c.WinDLL('kernel32',use_last_error=True)
 kernel.CreateJobObjectW.argtypes=[c.c_void_p,w.LPCWSTR];kernel.CreateJobObjectW.restype=w.HANDLE
 kernel.SetInformationJobObject.argtypes=[w.HANDLE,c.c_int,c.c_void_p,w.DWORD];kernel.SetInformationJobObject.restype=w.BOOL
 kernel.AssignProcessToJobObject.argtypes=[w.HANDLE,w.HANDLE];kernel.AssignProcessToJobObject.restype=w.BOOL
 kernel.CloseHandle.argtypes=[w.HANDLE];kernel.CloseHandle.restype=w.BOOL
 class Limits(c.Structure):
  _fields_=[('process',c.c_int64),('job',c.c_int64),('flags',w.DWORD),('min',c.c_size_t),('max',c.c_size_t),('active',w.DWORD),('affinity',c.c_size_t),('priority',w.DWORD),('schedule',w.DWORD)]
 class Job(c.Structure):
  _fields_=[('basic',Limits),('io',c.c_uint64*6),('processMem',c.c_size_t),('jobMem',c.c_size_t),('peakProcess',c.c_size_t),('peakJob',c.c_size_t)]
 if not _JOB:
  handle=kernel.CreateJobObjectW(None,None)
  if not handle:raise OSError('不能创建本机模型进程组')
  limits=Job();limits.basic.flags=0x2000
  if not kernel.SetInformationJobObject(handle,9,c.byref(limits),c.sizeof(limits)):
   kernel.CloseHandle(handle);raise OSError('无法设置进程自动回收')
  _JOB=handle
 if not kernel.AssignProcessToJobObject(_JOB,int(child._handle)):raise OSError('无法将模型加入回收组')

