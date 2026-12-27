"""Wave 2 独立验收。只读候选；所有反例和写入只发生于虚构临时目录。

python -B -m unittest discover -s tests -p test_wave2_analytics.py -v
DNS_BOARD_DIR 指向候选，DNS_QA_LEGACY_DATA/CONTEXT 指向旧受控 B。
"""
import copy
import csv
import datetime as dt
from decimal import Decimal as D
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import statistics
import sys
import tempfile
import unittest
from unittest import mock
from concurrent.futures import ThreadPoolExecutor
import contextlib
import io

ROOT=Path(__file__).resolve().parents[1]
BOARD=ROOT/'看板'
FIX=ROOT/'看板数据固化'
CANDIDATE=Path(os.environ.get('DNS_BOARD_DIR',BOARD))
sys.path.insert(0,str(BOARD))
sys.path.insert(0,str(FIX/'采集脚本'))

def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod

gov=load('qa_wave2_governance',BOARD/'分析治理.py')
engine=load('qa_wave2_engine',BOARD/'衍生分析.py')
builder=load('qa_wave2_builder',BOARD/'生成数据.py')

def payload(path):
    text=path.read_text(encoding='utf-8')
    names={'DDATA':'const DDATA','NEWS':'DDATA._news','TOPS':'var TOPS','REVIEWS':'var REVIEWS','CAL':'var CAL'}
    return {k:json.loads(re.search('^'+re.escape(prefix)+r'=(.*);$',text,re.M)[1].replace('<\\/','</')) for k,prefix in names.items()}

def rows(pid):
    for path in (FIX/'CSV数据').glob('*.csv'):
        match=re.search(r'-P0*(\d+)-',path.name)
        if match and 'P'+match[1]==pid:
            with path.open(encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
    raise AssertionError('missing CSV '+pid)

class Wave2AnalyticsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p=payload(CANDIDATE/'data.js');cls.d=cls.p['DDATA'];cls.a=cls.d['_analytics']
        with (FIX/'词条注册表.csv').open(encoding='utf-8-sig',newline='') as f:cls.reg={r['P号']:r for r in csv.DictReader(f)}
        cls.cfg=gov.load_analytics_config(BOARD/'分析配置')
        cls.inputs=builder._analysis_inputs(BOARD,gov)
        cls.tables={}
        for path in (FIX/'CSV数据').glob('*.csv'):
            match=re.search(r'-P0*(\d+)-',path.name)
            if match:
                with path.open(encoding='utf-8-sig',newline='') as f:
                    reader=csv.DictReader(f);cls.tables['P'+match[1]]=(reader.fieldnames,list(reader))

    def validate(self,a=None,d=None):
        d=self.d if d is None else d
        return gov.validate_analytics(self.a if a is None else a,ddata=d,registry=self.reg,freshness=d['_freshness'],snapshot=d['_snapshot'])

    def run_engine(self,config=None,d=None,tables=None):
        d=self.d if d is None else d
        inputs=dict(self.inputs,config=self.cfg if config is None else config)
        return engine.build_analytics(tables=self.tables if tables is None else tables,
            series={k:v for k,v in d.items() if re.fullmatch(r'P\d+',k)},registry=self.reg,
            freshness=d['_freshness'],snapshot=d['_snapshot'],tops=self.p['TOPS'],governance=gov,**inputs)

    def test_candidate_contract_and_all_27_cases(self):
        self.assertEqual(self.validate(),{'ok':True,'errors':[]})
        self.assertEqual({m.split('.')[0] for m in self.a['metrics']},{f'A{i:02}' for i in range(1,28)}|{'MOVE'})
        self.assertEqual(len(self.a['metrics']),528)
        gov.validate_config_bindings(self.a,self.cfg)

    def test_four_counts_and_health_independent_sets(self):
        self.assertEqual(self.d['_snapshot']['as_of'], '2026-12-26')
        self.assertEqual(list(self.d['_snapshot']['counts'].values()),[128,90,82,82])
        f=self.d['_freshness'];frozen=set(gov.FROZEN_PIDS)
        retained={p for p,x in f.items() if x.get('retained_previous')}
        unknown={p for p,x in f.items() if x.get('freshness_status')=='unknown'}
        self.assertEqual(frozen, {f'P{i}' for i in range(275, 286)})
        self.assertEqual(len(retained),49);self.assertEqual(len(unknown),2)
        self.assertEqual(len(frozen|retained|unknown),62)
        self.assertEqual(self.d['_snapshot']['gate_level'], 'degraded')
        self.assertEqual(self.a['health_summary']['blocked_union'],len(frozen|retained|unknown))

    def test_short_evidence_ids_only_resolve_index(self):
        refs=[r for m in self.a['metrics'].values() for r in m['evidence_refs']]
        self.assertGreater(len(refs),300)
        self.assertTrue(all(re.fullmatch(r'E\.\d+',r) for r in refs))
        for m in self.a['metrics'].values():
            for ref in m['evidence_refs']:
                self.assertIn(ref,self.a['evidence_index'])
                self.assertEqual(gov.validate_evidence_ref(ref,self.a['evidence_index'],m,self.d['_snapshot']),[])

    def corrupt_metric(self,field,value):
        a=copy.deepcopy(self.a);key=next(k for k,m in a['metrics'].items() if m['value'] is not None and not m['is_diagnostic_only'])
        a['metrics'][key][field]=value
        result=self.validate(a);self.assertFalse(result['ok'],(field,result))
        self.assertTrue(result['errors']);return result

    def test_empty_evidence_array_rejected(self):self.corrupt_metric('evidence_refs',[])
    def test_null_evidence_rejected(self):self.corrupt_metric('evidence_refs',None)
    def test_empty_string_evidence_rejected(self):self.corrupt_metric('evidence_refs',[''])
    def test_unresolved_short_evidence_rejected(self):self.corrupt_metric('evidence_refs',['E.999999'])
    def test_duplicate_evidence_rejected(self):
        m=next(x for x in self.a['metrics'].values() if x['value'] is not None)
        self.corrupt_metric('evidence_refs',[m['evidence_refs'][0]]*2)
    def test_missing_dependency_rejected(self):self.corrupt_metric('pids',['P9999'])
    def test_nonfinite_metric_rejected(self):self.corrupt_metric('value',float('nan'))
    def test_metric_id_alias_rejected(self):self.corrupt_metric('id','A99.fake')
    def test_future_metric_date_rejected(self):self.corrupt_metric('as_of','2027-01-01')
    def test_diagnostic_relabel_rejected(self):self.corrupt_metric('is_diagnostic_only',True)

    def test_wrong_version_and_lineage_rejected(self):
        for key,value in [('version',2),('version',True),('source_build_id','old-build'),('generated_from_as_of','2026-12-18')]:
            with self.subTest(key=key,value=value):
                a=copy.deepcopy(self.a);a[key]=value;self.assertFalse(self.validate(a)['ok'])

    def test_duplicate_metric_config_rejected(self):
        cfg=copy.deepcopy(self.cfg);cfg['metrics'].append(cfg['metrics'][0])
        with self.assertRaisesRegex(ValueError,'duplicate_metric'):self.run_engine(cfg)

    def test_missing_dependency_config_rejected(self):
        cfg=copy.deepcopy(self.cfg);cfg['metrics'][0]['pids']=['P9999']
        with self.assertRaises(ValueError):self.run_engine(cfg)

    def test_wrong_formula_config_rejected(self):
        cfg=copy.deepcopy(self.cfg);cfg['metrics'][0]['formula_version']='midrank.v2'
        with self.assertRaisesRegex(ValueError,'invalid_metric'):self.run_engine(cfg)

    def test_frozen_spoof_rejected_before_rows(self):
        for pid in sorted(gov.FROZEN_PIDS):
            with self.subTest(pid=pid):
                reg=copy.deepcopy(self.reg);f=copy.deepcopy(self.d['_freshness'])
                reg[pid].update({'状态':'在板'});f[pid].update(freshness_status='fresh',retained_previous=False,collect_status='success',degraded_reasons=[],verification_status='pass')
                result=gov.assess_inputs([pid],reg,f,self.d['_snapshot'])
                self.assertEqual(result['state'],'blocked');self.assertIn('onboarding_not_approved',result['reason_codes'])

    def test_retained_fresh_never_recomputed_or_ranked(self):
        d=copy.deepcopy(self.d)
        for pid in ('P31','P32','P39'):
            d['_freshness'][pid]['freshness_status']='fresh'
            self.assertEqual(gov.assess_inputs([pid],self.reg,d['_freshness'],d['_snapshot'])['state'],'blocked')
        a=self.run_engine(d=d)
        for m in a['metrics'].values():
            if set(m['pids'])&{'P31','P32','P39'} and not m['is_diagnostic_only']:self.assertIsNone(m['value'],m['id'])
        self.assertFalse(any(set(a['metrics'][k]['pids'])&{'P31','P32','P39'} for ids in a['movers'].values() for k in ids))

    def test_engine_replay_matches_candidate(self):
        self.assertEqual(self.run_engine(),self.a)

    def test_p49_98_and_101_without_normalisation(self):
        raw={r['数据日期']:r for r in rows('P49')}
        for day,expected in [('2026-06-30',98),('2026-09-30',101)]:
            panel=next(p for p in self.a['brand_shares']['P49'] if p['period_end']==day)
            metrics=[self.a['metrics'][x['share_id']] for x in panel['series']]
            columns=[self.a['evidence_index'][m['evidence_refs'][0]]['fields'][1] for m in metrics]
            values=[D(raw[day][c]) for c in columns]
            self.assertEqual(sum(values),D(expected));self.assertEqual([D(str(m['value'])) for m in metrics],values)
            self.assertEqual(self.a['metrics'][panel['total_id']]['value'],expected)

    def test_p205_two_1697_independent_metrics(self):
        raw={r['数据日期']:r for r in rows('P205')}
        q=self.a['metrics']['A17.P205.revenue_yoy'];y=self.a['metrics']['A16.P205.profit_yoy']
        self.assertNotEqual(q['id'],y['id']);self.assertNotEqual(q['formula_version'],y['formula_version'])
        self.assertEqual(round(q['value'],2),16.97);self.assertEqual(y['value'],16.97)
        rev=next(c for c in raw['2026-09-30'] if '营收' in c and '同比' not in c)
        now=D(raw['2026-09-30'][rev])-D(raw['2026-06-30'][rev]);before=D(raw['2025-09-30'][rev])-D(raw['2025-06-30'][rev])
        self.assertAlmostEqual(q['value'],float((now/before-1)*100),places=9)
        pct='净利同比%'
        self.assertEqual(D(str(y['value'])),D(raw['2026-09-30'][pct]))
        self.assertNotEqual(q['evidence_refs'],y['evidence_refs'])

    def test_four_peer_group_is_not_comparable(self):
        tables=copy.deepcopy(self.tables);tables['P201']=(tables['P201'][0],[])
        d=copy.deepcopy(self.d);d.pop('P201')
        # 五强固定分母，一家公司缺数时保留身份与缺口，不得按四家重算。
        a=self.run_engine(d=d,tables=tables)
        income=[g for g in a['peer_matrix'] if g['basis']=='ytd']
        self.assertTrue(income)
        for group in income:self.assertFalse(group['comparable'])
        self.assertIsNone(a['metrics']['A15.P201.revenue']['value'])

    def test_all_nulls_have_reasons_and_no_diagnostic_action(self):
        for key,m in self.a['metrics'].items():
            if m['value'] is None:self.assertTrue(m['data_gaps'],key)
            if m['is_diagnostic_only']:self.assertTrue(key.startswith(('A24.','A27.')))
        for ids in self.a['movers'].values():
            for key in ids:self.assertFalse(self.a['metrics'][key]['is_diagnostic_only'])

    def test_p0_metadata_sla_threshold_and_source_bindings(self):
        for pid in ('P46','P48','P49'):self.assertEqual(int(self.reg[pid]['新鲜度SLA天']),125)
        module=next(m for p in (BOARD/'模块').glob('*.json') if (m:=json.loads(p.read_text(encoding='utf-8'))).get('ID','').startswith('M033_'))
        self.assertEqual(module['主数据'],'P49')

    def test_cross_check_import_zero_mkdir(self):
        with mock.patch('os.mkdir',side_effect=AssertionError('import mkdir')),mock.patch('os.makedirs',side_effect=AssertionError('import makedirs')):
            cross=load('qa_wave2_cross_import',FIX/'采集脚本'/'cross_check.py')
        self.assertTrue(callable(cross.run))

    def test_g0a_exclusive_create_preserves_all_old_bytes(self):
        with mock.patch.object(sys,'argv',['weekly']):weekly=load('qa_wave2_weekly',FIX/'采集脚本'/'生成_周度抽查.py')
        with tempfile.TemporaryDirectory() as folder,mock.patch.object(weekly,'ARCHIVE',folder):
            base=Path(folder)
            for i in range(13):(base/f'周度抽查核对单_202501{i+1:02}.md').write_bytes(('人工结论'+str(i)).encode())
            today=dt.date(2026,12,25);p=base/'周度抽查核对单_20261225.md';p.write_bytes(b'old filled answer')
            original={p.name:p.read_bytes() for p in base.iterdir()}
            for i in range(1,4):
                with weekly.create_checklist(today) as f:f.write('fictional QA '+str(i));self.assertEqual(Path(f.name).name,f'周度抽查核对单_20261225_{i:02}.md')
            self.assertEqual({k:(base/k).read_bytes() for k in original},original)
            self.assertEqual(len(list(base.iterdir())),17)

    def test_g0a_full_main_warns_and_preserves_old_answers(self):
        with mock.patch.object(sys,'argv',['weekly']):weekly=load('qa_wave2_weekly_main',FIX/'采集脚本'/'生成_周度抽查.py')
        with tempfile.TemporaryDirectory() as folder:
            base=Path(folder);archive=base/'fictional_archive';archive.mkdir()
            for i in range(13):(archive/f'周度抽查核对单_202501{i+1:02}.md').write_bytes(('fictional human answer '+str(i)).encode())
            (base/'reg.csv').write_text('P号,词条,可靠度,状态,采集器\nP1,fictional,C,在板,fixture\n',encoding='utf-8-sig')
            (base/'prov.csv').write_text('P号,来源链接\nP1,https://example.com/fixture\n',encoding='utf-8-sig')
            before={p.name:p.read_bytes() for p in archive.iterdir()};stdout=io.StringIO()
            with mock.patch.multiple(weekly,ARCHIVE=str(archive),FIX=str(base),REG=str(base/'reg.csv'),PROV=str(base/'prov.csv'),STATE=str(base/'state.json'),N=1),mock.patch.object(weekly,'last_value',return_value=('2026-12-01','数值',1,'fictional')),contextlib.redirect_stdout(stdout):weekly.main()
            self.assertEqual({name:(archive/name).read_bytes() for name in before},before)
            self.assertEqual(len(list(archive.iterdir())),14);self.assertIn('所有原件均保留',stdout.getvalue())

    def test_g0a_concurrent_unique_creation(self):
        with mock.patch.object(sys,'argv',['weekly']):weekly=load('qa_wave2_weekly_concurrent',FIX/'采集脚本'/'生成_周度抽查.py')
        with tempfile.TemporaryDirectory() as folder,mock.patch.object(weekly,'ARCHIVE',folder):
            def create(n):
                with weekly.create_checklist(dt.date(2026,12,25)) as f:f.write(str(n));return f.name
            with ThreadPoolExecutor(max_workers=8) as pool:names=list(pool.map(create,range(16)))
            self.assertEqual(len(set(names)),16);self.assertEqual({Path(p).read_text(encoding='utf-8') for p in names},{str(i) for i in range(16)})

    def history_fixture(self,values,op='midrank',future=False):
        spec=copy.deepcopy(next(s for s in self.cfg['metrics'] if s['id']=='A01.P1.'+('H60' if op=='midrank' else 'Z60')))
        rs=[]
        for i,v in enumerate(values):
            year,month=divmod(2021*12+10+i,12);month+=1
            day=dt.date(year,month,1)
            import calendar
            day=day.replace(day=calendar.monthrange(year,month)[1])
            rs.append({'数据日期':day.isoformat(),'数值':str(v),'单位':'点'})
        if future:rs.append({'数据日期':'2027-01-31','数值':'999999','单位':'点'})
        d=copy.deepcopy(self.d);d['P1']={'cols':['数值'],'rows':[[r['数据日期'],float(r['数值'])] for r in rs]}
        a=self.run_engine(config={'version':1,'metrics':[spec]},d=d,tables={'P1':(['数据日期','数值','单位'],rs)})
        return a['metrics'][spec['id']]

    def test_D28_h_excludes_current_and_midrank_ties(self):
        m=self.history_fixture([1,2,2,4]*15+[2]);self.assertEqual(m['value'],50);self.assertEqual(m['sample_n'],60)

    def test_D29_zero_variance_and_one_short(self):
        for m in [self.history_fixture([2]*61,'zscore'),self.history_fixture([1,2,3]*20)]:
            self.assertIsNone(m['value']);self.assertTrue(m['data_gaps'])

    def test_D30_future_observation_is_blocked(self):
        m=self.history_fixture([1,2,2,4]*15+[2],future=True)
        self.assertIsNone(m['value']);self.assertTrue(m['data_gaps'])

    def test_missing_governance_fallback_byte_equal_to_explicit_legacy(self):
        context=json.loads(Path(os.environ.get('DNS_QA_LEGACY_CONTEXT',ROOT/'legacy'/'build_context.json')).read_text(encoding='utf-8'))
        # 将模块可用性指向空目录，不删/重命名任何生产或隔离源码。
        with tempfile.TemporaryDirectory() as folder,mock.patch.object(builder,'SOURCE_BASE',Path(folder)):
            a=builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=context,write=False)
        self.assertNotIn('_analytics',a['DDATA'])
        text=builder.render_data_js(a).encode('utf-8')
        # 同一批招聘输入的显式旧模式；历史B对照继续逐一锁定其他序列和四类共享对象。
        with mock.patch.object(builder,'_analysis_available',return_value=False):
            explicit=builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=context,write=False,enable_analytics=False)
        self.assertEqual(text,builder.render_data_js(explicit).encode('utf-8'))
        old=payload(Path(os.environ.get('DNS_QA_LEGACY_DATA',ROOT/'legacy'/'data.js')))
        self.assertEqual({p for p in a['DDATA'] if re.fullmatch(r'P\d+',p)} - set(old['DDATA']),
                         {'P83','P266','P269'})
        for pid, values in old['DDATA'].items():
            if re.fullmatch(r'P\d+',pid):
                self.assertEqual(a['DDATA'][pid], values, pid)
        for key in ('NEWS','TOPS','REVIEWS','CAL'):
            self.assertEqual(a[key],old[key],key)

    def test_missing_governance_explicit_v1_blocks(self):
        with tempfile.TemporaryDirectory() as folder,mock.patch.object(builder,'SOURCE_BASE',Path(folder)):
            with self.assertRaises((FileNotFoundError,ValueError)):
                builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=self.d['_snapshot'],write=False,enable_analytics=True)

    def test_p36_close_alignment_on_controlled_b(self):
        context=json.loads(Path(os.environ.get('DNS_QA_LEGACY_CONTEXT',ROOT/'legacy'/'build_context.json')).read_text(encoding='utf-8'))
        p=builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=context,write=False)
        m=p['DDATA']['_analytics']['metrics']['A06.P36.H252']
        raw=rows('P36');valid=[r for r in raw if '收盘' in r.get('备注','') and r['数据日期']<='2026-12-18']
        valid.sort(key=lambda r:r['数据日期']);last=valid[-1]
        self.assertEqual(last['数据日期'],'2026-12-17')
        col='数值';self.assertEqual(D(last[col]),D('87.52'))
        prior=valid[-2];self.assertEqual(round(float((D(last[col])/D(prior[col])-1)*100),2),1.26)
        self.assertEqual(m['as_of'],'2026-12-17')
        hist=[D(r[col]) for r in valid[-253:-1]];x=D(last[col]);self.assertEqual(len(hist),252)
        expected=D(100)*(sum(h<x for h in hist)+D('.5')*sum(h==x for h in hist))/len(hist)
        self.assertAlmostEqual(m['value'],float(expected),places=9)

if __name__=='__main__':unittest.main(verbosity=2)
