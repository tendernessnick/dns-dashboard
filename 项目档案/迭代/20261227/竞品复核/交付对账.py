"""读取正式入口、便携目录、底表、压缩包和上一版证据。仅写本次验收结果。"""
from pathlib import Path
from decimal import Decimal
from collections import defaultdict,Counter
import re
import sys
import hashlib
import json
import csv

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
HOME=ROOT/'本地交付/DNS经营看板_竞品版_20261227'
ORIGINAL='20261227T004220Z-d0b32d6d6253'
sys.path.insert(0,str(ROOT))
import _release_transaction as release


def data(p):
    return json.loads(p.read_bytes())


def hashfile(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def snapshot(p):
    s=(p/'data.js').read_text(encoding='utf8')
    return json.JSONDecoder().raw_decode(s.split('const DDATA=',1)[1])[0]


def quality(d):
    return Counter((x['code'],tuple(x.get('pids',[]))) for x in d['degraded_reasons'])


def verify():
    current=release.read_active(ROOT)
    live=Path(current['release_dir'])
    out=HERE/'验收'/current['build_id']
    old=ROOT/'发布产物/releases'/ORIGINAL
    m=release.validate_release(live)
    assert release.validate_release(HOME/'dashboard')==m
    before,after=snapshot(old),snapshot(live)
    ids={k for k in before if re.fullmatch(r'P\d+',k)}
    assert ids=={k for k in after if re.fullmatch(r'P\d+',k)} and all(before[k]==after[k] for k in ids)
    assert quality(m)==quality(data(old/'manifest.json'))
    assert after['_rivals']==data(ROOT/'看板/经营分析/资料/竞品销售.json')
    qa=HERE.parent/'测试/实测'
    orig,now=(data(qa/id/'原有回归.json') for id in [ORIGINAL,current['build_id']])
    assert orig['failed']==now['failed']
    p=HOME/'核对底表'
    files=data(p/'底表清单.json')['files']
    for name,desc in files.items():
        path=p/name
        assert hashfile(path)==desc['sha256']
        with path.open(encoding='utf-8-sig',newline='') as f:
            rows=csv.reader(f)
            header=next(rows)
            count=0
            for row in rows:
                assert len(row)==len(header)
                count+=1
        assert count==desc['records']
    def read(i):
        with next(p.glob(f'{i:02d}_*.csv')).open(encoding='utf-8-sig',newline='') as f:
            rows=csv.reader(f)
            next(rows)
            yield from rows
    def key(r):
        return (r[0],r[2],r[4],' '.join(r[6].split()).casefold(),r[7])
    sums=defaultdict(lambda:[0,0,0,Decimal('0')])
    seen=set()
    for r in read(13):
        k=key(r)
        item=k[:3]+(r[9] or r[8],)
        assert item not in seen
        seen.add(item)
        s=sums[k]
        s[0]+=1
        s[1]+=int(r[10])
        s[2]+=bool(r[11])
        s[3]+=Decimal(r[11] or '0')
    assert len(sums)==len(list(read(12)))
    for row in read(12):
        assert sums[key(row)]==[int(row[8]),int(row[9]),int(row[10]),Decimal(row[11] or '0')]
    for row in read(14):
        assert int(row[10])-int(row[9])==int(row[11])
        assert not row[14] or Decimal(row[13])-Decimal(row[12])==Decimal(row[14])
    assert len(list(read(15)))==99
    receipt=data(HOME/'交付校验清单.json')
    assert receipt['build']==current['build_id']==m['build_id']
    assert all(hashfile(HOME/r['file'])==r['sha256'] for r in receipt['files'])
    zipfiles={}
    for name in ('DNS经营看板_竞品版_20261227_Windows便携版.zip','DNS竞品看板_轻量版_20261227.zip'):
        dest=HOME.parent/name
        expected=dest.with_suffix('.zip.sha256').read_text(encoding='utf8').split('  ')[0]
        assert hashfile(dest)==expected
        zipfiles[name]=[dest.stat().st_size,expected]
    result=dict(build=m['build_id'],tables=len(files),rows=len(seen),brandGroups=len(sums),matched=len(list(read(14))),nodes=99,
                amountAndQuantityMismatch=0,duplicateParents=0,originalSeriesUnchanged=len(ids),
                legacyRegression=dict(prior=orig['executed'],current=now['executed'],unchanged=dict(Counter(t for t,_ in now['failed']))),
                sameGateReasons=dict(Counter(r['code'] for r in m['degraded_reasons'])),files=zipfiles)
    (out/'底表逐组验算.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':verify()
