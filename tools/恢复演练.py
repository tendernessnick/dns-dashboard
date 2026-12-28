"""从本机迁移导出重建一份临时库，按表与同批备份比对。不会写原库和正式目录。"""
from __future__ import annotations

import argparse
from contextlib import closing
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from 数据治理.基础 import STORAGE, canonical, connect, require, atomic, now
from 数据治理.历史 import audit, get_blob, list_versions, put_blob, snapshot


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def choose(base, tag, suffix=''):
    require(re.fullmatch(r'\d{8}T\d{12}', tag), '请使用备份或导出目录的完整时间戳')
    path = base / (tag + suffix)
    require(path.resolve()==path.absolute() and path.exists(), '缺少本机归档，或路径存在跳转')
    return path


def fingerprint(db, table):
    """含所有列的内容摘要，不以压缩后的字节表示决定 JSON 是否等价。"""
    h = hashlib.sha256()
    n = 0
    for row in db.execute('SELECT * FROM '+table+' ORDER BY rowid'):
        obj = dict(row)
        if table == 'payload':
            obj = {'sha':obj['sha'], 'json':get_blob(db,obj['sha'])}
        h.update((canonical(obj)+'\n').encode())
        n += 1
    return {'rows':n, 'sha256':h.hexdigest()}


def restore(copy, folder):
    manifest = folder / '清单.json'
    require(manifest.resolve()==manifest.absolute(), '导出清单路径异常')
    doc = json.loads(manifest.read_bytes())
    require(doc['format']=='dns-rows/v1','无法识别迁移格式')
    names = [r[0] for r in copy.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    require(all(re.fullmatch(r'[a-z_]+',name) for name in names),'表名异常')
    require(set(doc['files'])=={k+'.jsonl'for k in names},'本机结构和迁移清单不同，请核对结构版本')
    with copy:
        copy.execute('BEGIN')
        copy.execute('PRAGMA defer_foreign_keys=ON')
        for name in names:
            filename=name+'.jsonl'
            path=folder/filename
            expected=doc['files'][filename]
            require(path.is_file() and path.resolve()==path.absolute() and digest(path)==expected['sha256'],
                    '导出文件缺失或校验失败 '+filename)
            fields=[v[1]for v in copy.execute('PRAGMA table_info('+name+')')]
            sql='INSERT INTO '+name+' VALUES('+','.join('?'for _ in fields)+')'
            with path.open('r',encoding='utf-8') as stream:
                block=[]
                count=0
                for line in stream:
                    item=json.loads(line)
                    if name=='payload':
                        require(set(item)=={'sha','json'} and put_blob(copy,item['json'])==item['sha'],'对象摘要不一致')
                    else:
                        require(set(item)==set(fields),'导出列与结构不一致 '+name)
                        block.append(tuple(item[k] for k in fields))
                        if len(block)>=1000:
                            copy.executemany(sql,block)
                            block=[]
                    count+=1
                if block:
                    copy.executemany(sql,block)
            require(count==expected['rows'],'导出行数不同 '+name)
    audit(copy,deep=True)
    for name in names:
        require(fingerprint(copy,name)==doc['files'][name+'.jsonl'],'临时恢复与原导出行内容不一致 '+name)
    return doc['files']


def validate(backup,folder):
    side=backup.with_suffix('.sha256')
    require(side.resolve()==side.absolute() and side.is_file(),'缺少备份摘要')
    expected=side.read_text('utf-8-sig').strip().split()
    require(expected==[digest(backup),backup.name],'本地备份与摘要不符')
    out=ROOT/'._pipeline/qa/恢复演练'/now().strftime('%Y%m%dT%H%M%S%f')
    out.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=out,prefix='重放_') as td:
        with closing(connect(Path(td)/'试恢复.sqlite3')) as copy,closing(sqlite3.connect(
                backup.resolve().as_uri()+'?mode=ro&immutable=1',uri=True))as saved:
            saved.row_factory=sqlite3.Row
            counts=audit(saved,deep=True)
            files=restore(copy,folder)
            for filename,record in files.items():
                require(fingerprint(saved,filename[:-6])==record,
                        '备份和迁移导出并非同一份内容，请查看其间是否有新批次 '+filename)
            require(counts==audit(copy),'恢复前后数量不符')
            current=list_versions(copy)[0]['build_id']
            require(snapshot(saved,current,'P22')==snapshot(copy,current,'P22'),'P22 试回读不一致')
            report={'passed':True,'backup':backup.name,'export':folder.name,
                    'tables':len(files),'records':sum(x['rows']for x in files.values()),
                    'counts':counts,'last':current,'p22':True,'data':files}
    require(digest(backup)==expected[0], '原备份内容发生变化')
    atomic(out/'复核.json',json.dumps(report,ensure_ascii=False,indent=2),sealed=True)
    return {'report':(out/'复核.json').relative_to(ROOT).as_posix(),**{k:report[k]for k in ('tables','records','last','passed')}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backup',required=True,help='备份名的时间戳，不含扩展名')
    parser.add_argument('--export',required=True,help='同份导出目录的时间戳')
    args=parser.parse_args()
    try:
        print(json.dumps(validate(choose(STORAGE/'备份',args.backup,'.sqlite3'),
                                  choose(STORAGE/'迁移导出',args.export)),ensure_ascii=False))
    except (ValueError, KeyError, OSError, sqlite3.Error) as exc:
        print('恢复演练中止，未修改正式库。',str(exc)[:200],file=sys.stderr)
        raise SystemExit(2)

