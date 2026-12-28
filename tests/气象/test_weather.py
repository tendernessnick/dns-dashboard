"""物流气象专项复核。只读取本机静态资料和合成样例。"""
import csv,gzip,io,json,sqlite3,sys,tempfile,unittest
from contextlib import closing
from pathlib import Path
from datetime import datetime,timezone
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'看板数据固化/专项采集/物流气象'))
from 采集 import config,checked,source
from 汇总 import (air_details,aviation,compute,aggregate,buoy_rows,parse_buoy,parse_land,
                  hindcast,db_open,latest_buoy,moment,parse_bulletin)
import 履约回溯 as fulfil
T=config()['thresholds']
def table(lines):
    return ('#YY MM DD hh mm WDIR WSPD GST WVHT\n#yr mo dy hr mn degT m/s m/s m\n'+'\n'.join(lines)+'\n').encode()
class WeatherTest(unittest.TestCase):
    def test_wmo_timezone(self):
        a=b'FQJP63 RJTD 272100\nSYNOPSIS AND FCST FOR YOKOHAMA NAVTEX AREA\nSYNOPSIS 272100UTC\nTEST\nREMARKS\nWARNING'
        b=b'FQNT21 EGRR 280800\nMETAREA 1\nUNTIL 0800 UTC ON TUESDAY 29 DECEMBER 2026\n\nGENERAL SYNOPSIS\nTEST'
        t=moment('2026-12-28T16:00:49+08:00')
        for k,raw,stamp in [('RJTD',a,'2026-12-28T05:00:00+08:00'),('EGRR',b,'2026-12-28T16:00:00+08:00')]:
            item=parse_bulletin(k,raw,t)
            self.assertEqual(item['issued'],stamp)
            self.assertEqual(item,parse_bulletin(k,raw,t.astimezone(timezone.utc)))
        with self.assertRaises(ValueError):parse_bulletin('EGRR',b,moment('2026-12-28T15:20:00+08:00'))
    def test_utc_slices(self):
        raw=table(['2015 12 31 23 50 0 5 3 1.2','2016 01 01 00 00 0 6 7 99.00','2016 01 01 01 00 0 99 5 2.5'])
        b=gzip.compress(raw)
        self.assertEqual(len(list(buoy_rows(b,2016))),2)
        r=list(parse_buoy(b,dict(year=2016,code='46025',sha256='x')))
        self.assertEqual([r[0][4],r[0][8],r[0][9],r[0][10]],[6,2.5,1,1])
        self.assertEqual(list(compute(r,'46025',2016,T,True))[1][3:5],(0,0))
    def test_conflicting_stamp(self):
        b=table(['2024 01 01 00 50 0 3 5 1.0','2024 01 01 00 50 0 4 6 1.2'])
        with self.assertRaises(ValueError):list(buoy_rows(b))
    def test_wave_at_least_18_distinct_hours(self):
        lines=[f'2024 02 14 {h:02} 20 10 11.2 12 2.5'for h in range(18)]
        lines.extend([f'2024 02 15 00 {h:02} 10 11.2 12 2.5' for h in range(21)])
        b=gzip.compress(table(lines))
        days=list(parse_buoy(b,dict(year=2024,code='46025',sha256='x')))
        rows=list(compute(days,'46025',2024,T,True))
        self.assertEqual(next(r[3:]for r in rows if r[1:] and r[1]=='2024-02' and r[2]=='wave'),(1,1,29,0))
    def test_latest_float_separate(self):
        data=table(['2026 02 01 00 00 0 4 5 2.2','2026 02 01 00 10 0 6 8 MM','2026 02 01 00 20 0 8 9 MM'])
        pair=latest_buoy(data,moment('2026-02-01T00:12Z'))
        self.assertEqual(pair['wave']['value'],2.2);self.assertEqual(pair['wind']['value'],6)
    def test_flags_and_precip(self):
        cols=['DATE','max_wind_speed','mean_wind_speed_Measurement_Code','mean_visibility','mean_visibility_Measurement_Code','total_precipitation','total_precipitation_Measurement_Code','observed_pres_wx']
        b=(','.join(cols)+'\n2026-01-03,9.3,14,4.8,24,8,H,000000\n2026-01-04,-9999.9,1,-9999.9,0,33,G,000000\n').encode()
        r=list(parse_land(b,dict(code='WAGL',sha256='x')))
        self.assertIsNone(r[0][6]);self.assertIsNone(r[1][4]);self.assertIsNone(r[1][5]);self.assertEqual(r[1][6],33)
        z={v[2]:v for v in compute(r,'WAGL',2026,T)if v[1]=='2026-01'}
        self.assertEqual(z['fog'][4],0);self.assertEqual(z['visibility'][3:5],(1,1))
    def test_coverage_and_holdout(self):
        rows=[('ZZZZ',f'{y}-01','wind',2,28,31,1)for y in range(2016,2020)]
        r=aggregate(rows+[('ZZZZ','2020-01','wind',0,20,31,0)],T,2016,2025)['ZZZZ']['wind'][0]
        self.assertEqual(r[:5],[8,112,4,None,132])
        r=aggregate(rows+[('ZZZZ','2021-01','wind',1,28,31,1)],T,2016,2025)['ZZZZ']['wind'][0]
        self.assertEqual(r[:4],[9,140,5,6.4])
        a=[('AA',f'{y}-{m:02}','wind',0 if m<7 else 26,26,30,1)for y in range(2016,2026)for m in range(1,13)]
        h=hindcast(a,T,2016,2025)['AA']['wind'];self.assertEqual(h['season'],0);self.assertEqual(h['flat'],50)
        a[-1]=('AA','2025-12','wind',0,26,30,1)
        self.assertEqual(hindcast(a,T,2016,2025)['AA']['wind']['records'][-1][3],100)
    def test_airport_conversion(self):
        self.assertEqual(air_details({'visib':'6+'})['floor'],True)
        self.assertEqual(air_details({'visib':0})['vis'],0)
        self.assertIsNone(air_details({'visib':'NA'})['vis'])
        self.assertEqual(air_details({'clouds':[{'cover':'FEW','base':200},{'cover':'BKN','base':1200}]})['cloud'],1200)
        with self.assertRaises(ValueError):aviation('metar',dict(icaoId='KJFK',obsTime=1798440600,rawOb='METAR KLAX'),moment('2026-12-28T07:30:00Z'))
    def test_station_dictionary(self):
        p=config()
        self.assertEqual(len(p['airports']),10);self.assertIn('CHI0000ZGSZ',source('ssod','ZGSZ',2025,p))
        self.assertEqual(len({v[2]for v in p['airports'].values()}),10)
        with self.assertRaises(ValueError):source('buoy','11111',2020,p)
    def test_packet(self):
        data=json.loads((ROOT/'看板/经营分析/资料/物流气象.json').read_bytes())
        self.assertEqual(set(data['airports']),set(config()['airports']))
        self.assertTrue(all(len(a)==12 for v in data['climate'].values()for a in v.values()))
        for station,mats in data['climate'].items():
            for k,v in mats.items():
                for hits,count,yrs,n,real,poss,bits in v:
                    self.assertTrue(0<=hits<=count<=real<=poss)
                    self.assertEqual(bits.bit_count(),yrs)
                    self.assertEqual(n,round(100*hits/count,1) if count and yrs>=T['minYears'] else None)
        self.assertFalse(any(z[3]!=None for z in data['climate']['WAGL']['fog']))
    def test_private_events(self):
        with tempfile.TemporaryDirectory()as tmp,closing(db_open(Path(tmp)/'test.db'))as db:
            prior=fulfil.DATA
            try:
                fulfil.DATA=Path(tmp);file=Path(tmp)/'x.csv'
                def add(event,at,actual,cause='气象',money='58.11',cur='CNY'):
                    s=[event,at,'空运','ZGSZ','2026-02-01T03:00Z',actual,cause,money,cur,'DOC1']
                    with file.open('w',encoding='utf-8-sig',newline='')as f:csv.writer(f).writerows([fulfil.FIELDS,s])
                    return fulfil.import_events(db,file,moment('2026-03-01T00:00Z'))
                self.assertEqual(fulfil.summary(db,moment('2026-01-01T00:00Z'))['actuals'],[])
                self.assertEqual(add('WX-99998888','2026-02-01T17:00Z','2026-02-01T13:00Z')['inserted'],1)
                self.assertEqual(add('WX-99998888','2026-02-01T17:00Z','2026-02-01T13:00Z')['repeated'],1)
                with self.assertRaises(ValueError):add('WX-99998888','2026-02-01T17:00Z','2026-02-01T12:00Z')
                add('WX-99998888','2026-02-02T17:00Z','2026-02-01T13:00Z','承运人')
                old=fulfil.summary(db,moment('2026-02-02T00:00Z'))['actuals'][0]
                new=fulfil.summary(db,moment('2026-02-03T00:00Z'))['actuals'][0]
                self.assertEqual(old['costByCurrency'],{'CNY':'58.11'});self.assertEqual(new['costByCurrency'],{})
                self.assertIsNone(new['lateSharePct'])
                with self.assertRaises(ValueError):add('13812345678','2026-02-01T17:00Z','2026-02-01T13:00Z')
            finally:fulfil.DATA=prior
if __name__=='__main__':unittest.main()
