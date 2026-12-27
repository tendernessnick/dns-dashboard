"""从已验收的本地交付中选出纯静态页面、底表和离线数据。逐文件校验后封装。"""
from pathlib import Path
import hashlib
import json
import re
import sys
import tempfile
import zipfile
import os
from html.parser import HTMLParser
from urllib.parse import unquote, urlsplit

ROOT=Path(__file__).resolve().parents[2]
DEST=ROOT/'本地交付'
HOME=DEST/'DNS经营看板_竞品版_20261227'
NAME='DNS竞品看板_轻量版_20261227'
INTRO="""# DNS 竞品看板 · 离线阅读

请将整个压缩包解压，然后双击“经营晨读.html”。也可从“打开离线看板.html”进入战略页。供内部研究使用，未设置部门访问权限。

战略页先比较同一细类中的两个品牌。市场页查看走量款与已知销售额最高的款。产品页默认选中美国站手机墙充。设计与人力页保留各自的任务入口。

在“竞品与渠道”选择站点、品类和细类，点击左侧品牌，再从“同类对照”加入第二家。点开商品可查 ASIN、原始标题、页面价、来源及两次同款快照。“同品牌其他细类”可直接换类目，不合并重叠商品。

Sorftime 主批为 2026 年 12 月 27 日取得的第三方近月估计，另有美国站 11 月的 10 个旧细类。销售额仅累计有值款，美国站为美元，其他站商品金额按币种待核的原值展示。不同站点和类目不可直接相加。数据异常保留在页面和附录。

核对底表目录含 15 张 CSV。12 是品牌汇总，13 是商品明细，14 是美国同款两次快照，15 是细类覆盖与缺口。查看 ASIN 和节点时用文本列导入。

此包不含本地推理模型。离线查询、排序、导出、回测和测算可以直接使用。若只需一个文件，可单独复制 dashboard 目录下的“数据看板-单文件版.html”。外部商品和证据链接需要网络。
"""


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='a' and a.get('href'):
            self.links.append(a['href'])


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    receipt=json.loads((HOME/'交付校验清单.json').read_bytes())
    files={r['file']:r for r in receipt['files'] if r['file'].startswith(('dashboard/','核对底表/')) or r['file'] in {'经营晨读.html','打开离线看板.html'}}
    dest=DEST/(NAME+'.zip')
    if dest.resolve()!=dest.absolute():raise ValueError('目标不可为链接')
    temp=dest.with_suffix('.zip.partial')
    if temp.exists():raise FileExistsError(temp)
    manifest={'build':receipt['build'],'files':{},'kind':'offline-static'}
    with zipfile.ZipFile(temp,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for rel,rec in sorted(files.items()):
            p=HOME/rel
            assert p.absolute()==p.resolve() and p.is_relative_to(HOME)
            data=p.read_bytes()
            assert sha(data)==rec['sha256'] and len(data)==rec['bytes']
            z.writestr(NAME+'/'+rel,data)
            manifest['files'][rel]=rec['sha256']
        text=INTRO.encode('utf-8-sig')
        z.writestr(NAME+'/使用说明.txt',text)
        manifest['files']['使用说明.txt']=sha(text)
        z.writestr(NAME+'/文件校验.json',json.dumps(manifest,ensure_ascii=False,indent=2).encode('utf8'))
    with tempfile.TemporaryDirectory(prefix='DNS 纯离线查阅 ') as folder:
        home=Path(folder)/NAME
        with zipfile.ZipFile(temp) as z:
            assert z.testzip() is None and len(z.namelist())==len(manifest['files'])+1
            for item in z.infolist():
                target=(Path(folder)/item.filename).resolve()
                assert target.is_relative_to(home)
                content=z.read(item)
                if target.name!='文件校验.json':
                    assert sha(content)==manifest['files'][target.relative_to(home).as_posix()]
                else:
                    assert json.loads(content)==manifest
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(content)
        links=0
        for page in [home/'经营晨读.html',home/'核对底表/打开底表索引.html',home/'打开离线看板.html']:
            parser=Links()
            parser.feed(page.read_text(encoding='utf8'))
            for url in parser.links:
                t=urlsplit(url)
                if t.scheme or not t.path:continue
                p=(page.parent/unquote(t.path)).resolve()
                assert p.is_relative_to(home) and p.is_file(),url
                links+=1
    os.replace(temp,dest)
    digest=sha(dest.read_bytes())
    dest.with_suffix('.zip.sha256').write_text(digest+'  '+dest.name+'\n',encoding='utf8')
    outcome=dict(build=receipt['build'],bytes=dest.stat().st_size,sha256=digest,files=len(manifest['files'])+1,localLinks=links,checked=True)
    (Path(__file__).parent/'验收'/receipt['build']/'轻量包验收.json').write_text(json.dumps(outcome,ensure_ascii=False,indent=2),encoding='utf8')
    print(outcome)


if __name__=='__main__':main()
