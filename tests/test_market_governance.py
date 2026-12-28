"""治理和历史库的离线契约。不联网，不更改生产数据库。"""
import copy,json,sqlite3,tempfile,unittest
from contextlib import closing
from pathlib import Path
from 数据治理.基础 import DB,ROOT,PACK,SCHEME,atomic,canonical,period,read_policy,connect,sha
from 数据治理.历史 import get_blob,put_blob,snapshot,valid_date
from 数据治理.电商.清洗 import classify,classify_batch,evidence_tags
from 数据治理.电商.分析 import by_price,dist,peer_score,recent_change
from 数据治理.电商.归集 import currency,series
from 看板.品类契约 import validate_market

class ProcessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p=read_policy()
        cls.z=json.loads(PACK.read_bytes())
    def test_complete_months(self):
        self.assertEqual(period('2026-12-28')[0],'2025-12')
        self.assertEqual(period('2027-01-01')[-1],'2026-12')
        self.assertEqual(period('2028-03-01')[-1],'2028-02')
        self.assertEqual(list(series([202611,5,202612,11],period('2026-12-28'))),[('2026-11',5)])
        with self.assertRaises(ValueError):list(series([202601,5,202601,4],period('2026-12-28')))
        self.assertIsNone(recent_change([1,1,1,None,1,1]))
    def test_immutable_version(self):
        with tempfile.TemporaryDirectory()as tmp:
            f=Path(tmp)/'test.json'
            self.assertTrue(atomic(f,'abc',sealed=True))
            self.assertFalse(atomic(f,'abc',sealed=True))
            with self.assertRaises(ValueError):atomic(f,'changed',sealed=True)
            self.assertEqual(f.read_text(),'abc')
    def test_source_types_and_currencies(self):
        self.assertIsNone(valid_date('2026-02-31'))
        self.assertEqual(currency('Current amount (USD)','EUR'),'待核')
        self.assertEqual(currency('price (EUR)','EUR'),'EUR')
        self.assertEqual(currency('unknown','GBP'),'待核')
    def test_taxonomy(self):
        for group,leaf,product in [('audio','in_ear','Apple EarPods Wired Headphones'),('charger','tablet','USB C Magnetic Adapter PD 240W'),
          ('charger','tablet','90 Degree Adapter USB C Power'),('charger','tablet','Apple Pencil Charging Adapter'),
          ('bank','bank','Hard Travel Case for Portable Charger'),('bank','bank','Starlink Mini Portable Charger 35000 mAh'),
          ('cable','usb','USB-C to HDMI cable 4K'),('cable','usb','USB C auf DisplayPort Kabel'),
          ('cable','usb','USB-C to USB-C cable charging only'),('hub','dock','Nintendo Switch 2 Dock HDMI')]:
            with self.subTest(product=product):self.assertTrue(classify(group,leaf,product))
        for group,leaf,t in [('audio','open_ear','Wireless Open Ear Headphones Bluetooth 5.3'),('audio','in_ear','ワイヤレスイヤホン Bluetooth'),
          ('bank','bank','10000mAh External Battery for iPhone Power Bank'),('charger','wall','Anker 140W 4-Port GaN Charging Blocks (Not a Power Bank)'),
          ('cable','usb','USB-C to USB-C cable 10Gbps'),('hub','dock','USB C Docking Station HDMI')]:
            with self.subTest(t=t):self.assertFalse(classify(group,leaf,t))
        self.assertNotIn('0 合 1',evidence_tags('hub','USB 3.0 port hub'))
    def test_parent_dedup(self):
        def fixture(code='B012345678',units=40):
            return dict(site='US',node='778660',as_of='2026-12-28',period='2026-12-28',pool='榜单快照',
                        parent='B000001ABC',asin=code,title='USB C Docking Station',brand='A',price=12.5,currency='USD',
                        units=units,merchant='shop',line=1,category_label='Laptop Docking Stations',source_id='test')
        self.assertEqual([r['state']for r in classify_batch([fixture(),fixture()],self.p)],['纳入','去重'])
        for a in [fixture('B000000002'),fixture(units=7)]:
            self.assertEqual([r['state']for r in classify_batch([fixture(),a],self.p)],['待核','待核'])
        self.assertEqual(classify_batch([fixture(units=0)],self.p)[0]['state'],'缺销量')
        self.assertEqual(classify_batch([fixture(units=-1)],self.p)[0]['state'],'缺销量')
    def test_boundaries(self):
        fields=[dict(money=n,units=m,asin=str(i)) for i,(n,m) in enumerate(((499,10),(500,20),(999,30),(1000,60),(None,590)))]
        b=by_price(fields,[5,10],3)
        self.assertEqual([x['n']for x in b],[1,2,1])
        self.assertEqual([x['units']for x in b],[10,50,60])
        self.assertEqual(b[1]['range'],[20,22.5,25,27.5,30]);self.assertEqual(b[2]['share'],50)
        self.assertFalse(any(x['qualified']for x in b))
    def test_comparison_without_price(self):
        a={'n':2,'units':90,'price':10,'priceN':2,'third':100,'merchantN':2,'lane':{'dock':2}}
        b={**a,'price':None,'priceN':0}
        value,w,parts=peer_score(a,b,self.p['peers']['weights'])
        self.assertEqual(w,80);self.assertIsNone(parts['price']);self.assertEqual(value,100)
    def test_market_contract(self):
        self.assertIs(validate_market(self.z),self.z)
        self.assertEqual(len(self.z['observations']),5*len(self.p['sites']))
        self.assertEqual(self.z['ruleSha'],sha(canonical(self.p).encode()))
        for r in self.z['observations']:
            self.assertEqual(sum(b['n'] for b in r['bands']),r['priceN'])
            self.assertEqual(sum(b['units'] for b in r['bands']),r['pricedUnits'])
            for b in r['bands']:
                points=[v for price,v in r['samples'] if price>=b['lo']*100 and (b['hi']is None or price<b['hi']*100)]
                self.assertEqual(dist(points),b['range'])
        for key in ('n','raw','pricedUnits'):
            new=copy.deepcopy(self.z);new['observations'][0][key]+=1
            with self.assertRaises(ValueError):validate_market(new)
    def test_revision_and_immutable_rows(self):
        with tempfile.TemporaryDirectory()as d,closing(connect(Path(d)/'test.db'))as c:
            src={'rows':[['2026-09-30',70]],'cols':['item']}
            key=put_blob(c,src);self.assertEqual(key,put_blob(c,src))
            changed=put_blob(c,{**src,'rows':[['2026-09-30',71]]})
            self.assertNotEqual(changed,key)
            self.assertEqual(get_blob(c,key),src)
            with self.assertRaises(sqlite3.IntegrityError):c.execute("INSERT INTO coverage VALUES('not_a_release','not_a_source')")
    def test_registered_datasets(self):
        if not DB.is_file():self.skipTest('当前工作站没有私有历史库')
        with closing(sqlite3.connect(DB.as_uri()+'?mode=ro',uri=True))as db:
            run=db.execute('SELECT run_id FROM market_run WHERE summary_sha=?',(sha(canonical(self.z).encode()),)).fetchone()
            self.assertIsNotNone(run)
            records=dict(((r[0],r[1]),(r[2],r[3],r[4])) for r in db.execute("""SELECT site,segment,COUNT(*),SUM(units),COUNT(DISTINCT asin) FROM selected_products
             WHERE run_id=? AND pool='榜单快照' AND state='纳入' GROUP BY site,segment""",run))
            for r in self.z['observations']:
                self.assertEqual(records[r['site'],r['group']],(r['n'],r['units'],r['n']))
            self.assertEqual(db.execute("""SELECT count(*) FROM selected_products WHERE run_id=? AND state='纳入' AND site='US' AND
            asin IN ('B0GVF9GXZY','B0GHYFT3CT','B0DJY5HDJQ','B0H5P84S2F','B07925J6GY','B0C4DB8MLL','B0CRKTM937','B0CLH5NTDM')""",run).fetchone()[0],0)
if __name__=='__main__':unittest.main()

