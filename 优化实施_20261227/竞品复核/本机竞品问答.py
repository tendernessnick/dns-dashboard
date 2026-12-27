"""在本机回环环境加载便携版服务，走浏览器真实问答，结束后关闭测试服务和模型。"""
from pathlib import Path
import sys
import threading
import subprocess
import json

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
BUNDLE=ROOT/'本地交付/DNS经营看板_竞品版_20261227'
sys.path.insert(0,str(BUNDLE/'service'))
sys.path.insert(0,str(BUNDLE/'看板数据固化/专项采集'))
from 看板服务 import web_server, MODEL, check_root

def main():
    config=json.loads((BUNDLE/'service/本地版本.json').read_bytes())
    out=HERE/'验收'/config['build']
    with web_server() as srv:
        srv.paths=check_root(BUNDLE/'dashboard')
        srv.addr='127.0.0.1:'+str(srv.server_port)
        thread=threading.Thread(target=srv.serve_forever,kwargs={'poll_interval':.25},daemon=True)
        thread.start()
        try:
            subprocess.run(['node',str(HERE/'本机竞品问答.cjs'),'http://'+srv.addr,str(out)],timeout=240,cwd=ROOT,check=True)
        finally:
            srv.shutdown()
            thread.join(4)
            MODEL.stop()
            print('已关闭临时服务和模型',not thread.is_alive() and MODEL.proc is None)

if __name__=='__main__':
    main()
