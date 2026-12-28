"""当前阅读副本或 DNS_BOARD_DIR 指定的候选。与历史日期固定的集成验收分开。"""
import copy
import csv
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
BOARD=ROOT/'看板'
for path in (ROOT,ROOT/'tools',BOARD,ROOT/'看板数据固化/采集脚本'):
    sys.path.insert(0,str(path))
import _release_transaction as releases
import _data_contract as contract
import 分析治理 as governance
import 项目管理 as project

class CurrentBoardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.target=Path(os.environ.get('DNS_BOARD_DIR',BOARD)).resolve()
        cls.snap,cls.data=releases.parse_data_snapshot(cls.target)
        cls.a=cls.data['_analytics']
        cls.f=cls.data['_freshness']
        with (ROOT/'看板数据固化/词条注册表.csv').open(encoding='utf-8-sig',newline='') as stream:
            cls.reg=contract.registry_index(list(csv.DictReader(stream)))

    def validate(self,a):
        return governance.validate_analytics(a,ddata=self.data,registry=self.reg,freshness=self.f,snapshot=self.snap)

    def test_current_contract_and_metric_families(self):
        self.assertEqual(self.validate(self.a),{'ok':True,'errors':[]})
        self.assertEqual({k.split('.')[0] for k in self.a['metrics']},{f'A{i:02}' for i in range(1,28)}|{'MOVE'})
        self.assertEqual(self.a['source_build_id'],self.snap['build_id'])
        self.assertEqual(self.a['generated_from_as_of'],self.snap['as_of'])
        governance.validate_config_bindings(self.a,governance.load_analytics_config(BOARD/'分析配置'))

    def test_provenance_of_all_calculations_is_resolvable(self):
        for k,m in self.a['metrics'].items():
            refs=m['evidence_refs']
            if m['value'] is not None:self.assertTrue(refs,k)
            self.assertEqual(len(set(refs)),len(refs),k)
            for ref in refs:
                self.assertIn(ref,self.a['evidence_index'])
                self.assertEqual(governance.validate_evidence_ref(ref,self.a['evidence_index'],m,self.snap),[],k)

    def test_current_snapshot_rejects_false_lineage_and_unusable_values(self):
        key=next(k for k,m in self.a['metrics'].items() if m.get('value') is not None and not m.get('is_diagnostic_only'))
        for field,value in [('evidence_refs',[]),('evidence_refs',['E.9999999']),('pids',['P999999']),
                            ('as_of','2099-12-31'),('value',float('inf')),('id','A99.invalid')]:
            with self.subTest(field=field):
                obj=copy.deepcopy(self.a)
                obj['metrics'][key][field]=value
                self.assertFalse(self.validate(obj)['ok'])
        self.assertFalse(self.validate(dict(self.a,source_build_id='previous'))['ok'])

    def test_health_rollup_uses_distinct_sets(self):
        h=self.a['health_summary']
        retained={k for k,v in self.f.items() if v['retained_previous']}
        unknown={k for k,v in self.f.items() if v['freshness_status']=='unknown'}
        self.assertEqual(h['retained'],len(retained))
        self.assertEqual(h['unknown'],len(unknown))
        self.assertEqual(h['blocked_union'],len(retained|unknown|set(contract.FROZEN_PIDS)))
        self.assertEqual(self.snap['counts']['registered_item_count'],len(self.reg))
        self.assertEqual(self.snap['counts']['loaded_csv_series_count'],sum(bool(re.fullmatch(r'P\d+',k)) for k in self.data))

    def test_roadmap_matches_actual_layout_and_no_fake_data(self):
        info=project.layout()
        for page in info['pages']:
            expected={m['id'] for m in info['modules'] if m['kind']=='planned' and page['id'] in m['pages']}
            self.assertEqual(expected,{r['module_number'] for r in self.a['roadmap'].get(page['id'],[])})
        for m in info['modules']:
            if m['kind'] in ('topic','planned'):
                self.assertFalse(m['keys'])
                if m['old']:
                    self.assertNotIn(m['old'],self.data)
                    self.assertNotIn(m['old'],self.reg)

    def test_catalog_and_department_assets(self):
        nav=project.render_nav(ROOT,self.target)
        packet=json.loads(re.search(r'id="catalog">([^<]+)</script>',nav)[1])
        self.assertEqual(len(packet['modules']),121)
        self.assertEqual(len({m['id'] for m in packet['modules']}),121)
        self.assertEqual(packet['status']['本地专题'],7)
        self.assertEqual(packet['status']['发布待核'],5)
        self.assertEqual(packet['status']['缺资料'],3)
        self.assertEqual(packet['build'],self.snap['build_id'])
        for page in packet['pages']:
            html=(self.target/page['file']).read_text(encoding='utf8')
            data=json.loads(re.search(r'id="da-data">([^<]+)</script>',html)[1])
            self.assertEqual('jobAffiliates' in data,page['id']=='hr')
            self.assertEqual('jobs' in data,page['id']=='hr')
            self.assertEqual('id="hr-talent-data"' in html,page['id']=='hr')
            self.assertEqual('window.DNSProduct =' in html or 'global.DNSProduct =' in html or 'id="dnsProductMount"' in html,
                             page['id'] in ('design','product'))

    def test_mirror_requires_active_matching_release(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):project.mirror(Path(d),'absent')
            self.assertFalse((Path(d)/'看板').exists())

    def test_workspace_does_not_copy_arbitrary_javascript_or_private_inputs(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);board=root/'看板';source=board/'经营分析'
            (source/'资料').mkdir(parents=True)
            (root/'看板数据固化').mkdir()
            (board/'经营工作台.py').write_text('raise AssertionError("must not execute")',encoding='utf8')
            (source/'allowed.js').write_text('void 0;',encoding='utf8')
            (source/'personal.js').write_text('not an asset',encoding='utf8')
            (source/'资料/unreviewed.json').write_text('{}',encoding='utf8')
            spec={'版本':1,'分组':[{'范围':['*'],'脚本':['经营分析/allowed.js'],'样式':[]}]}
            config=board/'工作台资源.json'
            config.write_text(json.dumps(spec),encoding='utf8')
            copied=releases.prepare_workspace(root,'safe')/'看板/经营分析'
            self.assertTrue((copied/'allowed.js').exists())
            self.assertFalse((copied/'personal.js').exists())
            self.assertFalse((copied/'资料/unreviewed.json').exists())
            for i,invalid in enumerate(['经营分析/../personal.js','经营分析/personal.json','经营分析/allowed.js','经营分析/missing.js']):
                altered=copy.deepcopy(spec);altered['分组'][0]['脚本'].append(invalid)
                config.write_text(json.dumps(altered),encoding='utf8')
                with self.assertRaises(ValueError):releases.prepare_workspace(root,'unsafe'+str(i))

if __name__=='__main__':unittest.main()
