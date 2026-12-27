"""DATA-A01~A27 独立原始 CSV 算术 oracle。仅标准库 Decimal/statistics 计算期望。"""
import calendar
import datetime as dt
from decimal import Decimal as D
import json
import math
import statistics as st
import unittest
from urllib.parse import urlsplit
import test_wave2_analytics as contract
from test_wave2_analytics import rows, builder, BOARD, FIX, ROOT

def dec(x):
    try:
        value=D(str(x).replace(',','').replace('%',''))
        return value if value.is_finite() else None
    except Exception:return None

def shift(day,n):
    y,m,d=map(int,day.split('-'));v=y*12+m-1+n;y,m=divmod(v,12);m+=1
    original=dt.date.fromisoformat(day)
    target=calendar.monthrange(y,m)[1]
    return f'{y:04}-{m:02}-{(target if original.day==calendar.monthrange(original.year,original.month)[1] else min(d,target)):02}'

class Wave2NumericTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 生成函数只提供被测输出；下列期望全部直接读取 CSV 并独立运算。
        contract.Wave2AnalyticsTests.setUpClass();cls.base=contract.Wave2AnalyticsTests
        ctx=json.loads((ROOT/'legacy/build_context.json').read_text(encoding='utf-8'))
        cls.arithmetic_as_of = ctx['as_of']
        assert cls.arithmetic_as_of == '2026-12-18', cls.arithmetic_as_of
        cls.b=builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=ctx,write=False)['DDATA']['_analytics']
        cls.a=cls.base.a
        cls.raw={p:{r['数据日期']:r for r in rows(p)} for p in cls.base.tables}

    def eq(self,key,value,a=None):
        m=(self.a if a is None else a)['metrics'][key]
        self.assertIsNotNone(m['value'],key)
        self.assertAlmostEqual(m['value'],float(value),delta=1e-6,msg=key)

    def dated(self,pid,field,close=False):
        return sorted((day,dec(r.get(field))) for day,r in self.raw[pid].items() if day<='2026-12-18' and dec(r.get(field)) is not None and (not close or '收盘' in r.get('备注','')))

    def history(self,pid,field,n,a,case,close=False):
        values=self.dated(pid,field,close);day,x=values[-1];hist=[v for _,v in values[-n-1:-1]];self.assertEqual(len(hist),n)
        self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
        self.eq(f'{case}.{pid}.Z{n}',(x-st.mean(hist))/st.stdev(hist),a)
        self.assertEqual(a['metrics'][f'{case}.{pid}.H{n}']['as_of'],day)

    def test_D01_pmi(self):
        self.history('P1','数值',60,self.a,'A01');day,x=self.dated('P1','数值')[-1]
        self.eq('A01.P1.gap',x-50);self.eq('A01.P1.yoy_delta',x-dec(self.raw['P1'][shift(day,-12)]['数值']))

    def test_D02_monthly_history(self):
        for pid,field in [('P5','同比%'),('P6','同比%'),('P10','同比%'),('P13','数值')]:
            self.history(pid,field,60,self.b,'A02');day,x=self.dated(pid,field)[-1]
            hist=[dec(self.raw[pid][shift(day,-12*y)][field]) for y in range(1,6)]
            median=st.median(hist);self.eq(f'A02.{pid}.seasonal_median',median,self.b);self.eq(f'A02.{pid}.seasonal_delta',x-median,self.b)

    def test_D03_spreads(self):
        for country,p,q,f,g in [('US','P2','P3','同比%','数值'),('CN','P6','P5','同比%','同比%')]:
            days=sorted(day for day in set(self.raw[p])&set(self.raw[q]) if dec(self.raw[p][day][f]) is not None and dec(self.raw[q][day][g]) is not None);day=days[-1];prior=shift(day,-1)
            now=dec(self.raw[p][day][f])-dec(self.raw[q][day][g]);old=dec(self.raw[p][prior][f])-dec(self.raw[q][prior][g])
            self.eq(f'A03.{country}.spread',now,self.b);self.eq(f'A03.{country}.change',now-old,self.b)

    def test_D04_direction(self):
        end=max(set(self.raw['P7'])&set(self.raw['P71']));prior=shift(end,-1)
        m=dec(self.raw['P7'][end]['当月同比%']);r=dec(self.raw['P71'][end]['通讯器材类同比%'])
        self.eq('A04.manufacturing',m-dec(self.raw['P7'][prior]['当月同比%']),self.b)
        self.eq('A04.retail',r-dec(self.raw['P71'][prior]['通讯器材类同比%']),self.b);self.eq('A04.spread',m-r,self.b)

    def test_D05_retail(self):
        end=max(self.raw['P69']);value=lambda n:dec(self.raw['P69'][shift(end,n)]['数值'])
        self.eq('A05.P69.yoy',(value(0)/value(-12)-1)*100,self.b)
        self.eq('A05.P69.three_month',(sum(value(-i) for i in range(3))/sum(value(-i) for i in range(3,6))-1)*100,self.b)

    def test_D06_close_history(self):
        for p in ('P26','P27','P36'):self.history(p,'数值',252,self.b,'A06',close=True)

    def common(self):
        maps={p:dict(self.dated(p,'中间价' if p=='P21' else '数值',p!='P21')) for p in ('P21','P26','P27','P36')}
        days=sorted(set.intersection(*(set(m) for m in maps.values())))
        return maps,days

    def test_D07_common_window(self):
        maps,days=self.common();end=days[-1];start=days[-21]
        for pid in maps:self.eq(f'A07.{pid}.return20',(maps[pid][end]/maps[pid][start]-1)*100,self.b)
        prior=(dt.date.fromisoformat(end)-dt.timedelta(days=7)).isoformat();self.assertIn(prior,days)
        for pid in maps:self.eq(f'A07.{pid}.return7d',(maps[pid][end]/maps[pid][prior]-1)*100,self.b)

    def test_D08_fx_product_identity(self):
        maps,days=self.common()
        for suffix,start in [('20',days[-21]),('7d',(dt.date.fromisoformat(days[-1])-dt.timedelta(days=7)).isoformat())]:
            end=days[-1];p=maps['P26'];f=maps['P21'];r=p[end]/p[start]-1;fx=f[end]/f[start]-1
            expected={'start':p[start]*f[start],'end':p[end]*f[end],'price':100*r,'fx':100*fx,'interaction':100*r*fx,'return':100*((p[end]*f[end])/(p[start]*f[start])-1),'difference':100*(fx+r*fx)}
            for name,value in expected.items():self.eq('A08.'+name+suffix,value,self.b)

    def test_D09_sample_volatility(self):
        for pid in ('P26','P27','P36'):
            values=[v for _,v in self.dated(pid,'数值',True)][-61:];returns=[100*(b/a-1) for a,b in zip(values,values[1:])]
            short=st.stdev(returns[-20:]);long=st.stdev(returns[-60:])
            for name,value in [('sd20',short),('sd60',long),('ratio',short/long)]:self.eq(f'A09.{pid}.{name}',value,self.b)

    def test_D10_shipment_breadth(self):
        days=set.intersection(*(set(self.raw[p]) for p in ('P44','P47','P48')));end=max(days);negative=0
        for pid in ('P44','P47','P48'):
            r=self.raw[pid];x=dec(r[end]['同比%']);negative+=x<0;self.eq(f'A10.{pid}.yoy',x);self.eq(f'A10.{pid}.delta',x-dec(r[shift(end,-3)]['同比%']))
        self.eq('A10.negative',negative);self.eq('A10.total',3);self.eq('A10.share',D(negative)*100/3)

    def test_D11_every_brand_original(self):
        for panel in self.a['brand_shares']['P49']:
            day=panel['period_end'];total=D(0)
            for brand in panel['series']:
                m=self.a['metrics'][brand['share_id']];col=self.a['evidence_index'][m['evidence_refs'][0]]['fields'][1]
                x=dec(self.raw['P49'][day][col]);self.eq(m['id'],x);total+=x
                for label,offset in [('qoq_pp_id',-3),('yoy_pp_id',-12)]:
                    key=brand[label];prior=shift(day,offset)
                    if prior in self.raw['P49']:self.eq(key,x-dec(self.raw['P49'][prior][col]))
                    else:self.assertIsNone(self.a['metrics'][key]['value'])
            self.eq(panel['total_id'],total);self.eq(panel['residual_id'],total-100)

    def test_D12_qi_subset(self):
        data=self.raw['P56'];end=max(data);prior=sorted(data)[-2]
        for prefix,part,whole in [('qi2','Qi2认证数','全库总数'),('qi22','Qi2.2认证数(25W)','Qi2认证数')]:
            n=dec(data[end][part]);base=dec(data[end][whole]);self.assertGreater(base,0);self.assertLessEqual(n,base)
            for name,value in [('count',n),('base',base),('share',n/base*100),('change',n-dec(data[prior][part]))]:self.eq(f'A12.{prefix}.{name}',value)

    def prices(self,pid):
        raw=rows(pid);end=max(r['数据日期'] for r in raw);batch=[r for r in raw if r['数据日期']==end]
        self.assertEqual(len(batch),30);self.assertEqual(len({r['ASIN'] for r in batch}),30);self.assertEqual(len({r['排名'] for r in batch}),30)
        return sorted(dec(r['价格USD']) for r in batch if dec(r['价格USD']) is not None and dec(r['价格USD'])>0)

    def test_D13_top30_quantiles(self):
        for pid in ('P66','P68'):
            xs=self.prices(pid)
            for name,q in [('q1',D('.25')),('q3',D('.75'))]:
                idx=(len(xs)-1)*q;lo=int(idx);expected=xs[lo]+(xs[min(lo+1,len(xs)-1)]-xs[lo])*(idx-lo);self.eq(f'A13.{pid}.{name}',expected)

    def test_D14_left_closed_bins(self):
        for pid in ('P66','P68'):
            xs=self.prices(pid);counts=[]
            specs=[s for s in self.base.cfg['metrics'] if s['id'].startswith(f'A14.{pid}.') and s['slot']=='count']
            self.assertEqual(len(specs),{'P66':6,'P68':5}[pid])
            for i,spec in enumerate(specs):
                lo,hi=spec['params']['low'],spec['params']['high']
                n=sum(x>=lo and (hi is None or x<hi) for x in xs);counts.append(n)
                self.eq(f'A14.{pid}.band{i}.count',n);self.eq(f'A14.{pid}.band{i}.share',D(n)*100/len(xs))
            self.assertEqual(sum(counts),len(xs))

    def test_D15_parent_share_not_margin(self):
        ratios=[]
        for pid in ('P205','P201','P202','P203','P204'):
            data=self.raw[pid];end='2026-09-30';r=data[end];x=100*dec(r['净利亿元'])/dec(r['营收亿元']);ratios.append(x)
            self.eq(f'A15.{pid}.share',x);old=data['2025-09-30'];self.eq(f'A15.{pid}.share_yoy_pp',x-100*dec(old['净利亿元'])/dec(old['营收亿元']))
        median=st.median(ratios);self.eq('A15.median',median)
        for pid,x in zip(('P205','P201','P202','P203','P204'),ratios):self.eq(f'A15.{pid}.share_vs_median',x-median)

    def test_D16_ytd_growth(self):
        pids=('P205','P201','P202','P203','P204');median=st.median(dec(self.raw[p]['2026-09-30']['营收同比%']) for p in pids)
        self.eq('A16.median',median)
        for p in pids:
            now=self.raw[p]['2026-09-30'];old=self.raw[p]['2025-09-30']
            for name,col in [('revenue_yoy','营收同比%'),('profit_yoy','净利同比%')]:
                if self.a['metrics'][f'A16.{p}.{name}']['value'] is not None:self.eq(f'A16.{p}.{name}',dec(now[col]))
            self.eq(f'A16.{p}.revenue_change',dec(now['营收亿元'])-dec(old['营收亿元']));self.eq(f'A16.{p}.profit_change',dec(now['净利亿元'])-dec(old['净利亿元']))

    def test_D17_exact_quarter_difference(self):
        for p in ('P205','P201','P202','P203','P204'):
            r=self.raw[p]
            for name,col in [('revenue','营收亿元'),('profit','净利亿元')]:
                current=dec(r['2026-09-30'][col])-dec(r['2026-06-30'][col]);prior=dec(r['2025-09-30'][col])-dec(r['2025-06-30'][col])
                self.eq(f'A17.{p}.{name}',current);self.eq(f'A17.{p}.prior_{name}',prior)
                if name=='revenue':self.eq(f'A17.{p}.revenue_yoy',(current/prior-1)*100)

    def test_D18_ttm(self):
        for p in ('P205','P201','P202','P203','P204'):
            r=self.raw[p]
            for name,col in [('revenue','营收亿元'),('profit','净利亿元')]:self.eq(f'A18.{p}.{name}',dec(r['2025-12-31'][col])+dec(r['2026-09-30'][col])-dec(r['2025-09-30'][col]))

    def test_D19_turn_days_columns(self):
        for s in self.base.cfg['metrics']:
            if not s['id'].startswith('A19.'):continue
            p=s['pids'][0];col=s['params']['field'];r=self.raw[p];now=dec(r['2025-12-31'][col]);old=dec(r['2024-12-31'][col]);self.assertGreater(now,0)
            value=D(365)/now
            if s['params']['measure'].endswith('change'):value-=D(365)/old
            self.eq(s['id'],value)

    def test_D20_cr5_same_year(self):
        values=[]
        for p in ('P80','P251','P252','P253','P254'):
            r=self.raw[p];now=r['2025-12-31'];old=r['2024-12-31'];col='前五大客户占比%';value=dec(now[col]);values.append(value)
            self.eq(f'A20.{p}.share',value);self.eq(f'A20.{p}.delta_pp',value-dec(old[col]))
            self.assertTrue(now['链接']);self.assertRegex(now['原文SHA256'],r'^[0-9a-f]{64}$')
        self.eq('A20.median',st.median(values))

    def test_D21_segment_scope(self):
        for s in self.base.cfg['metrics']:
            if not s['id'].startswith('A21.'):continue
            p=s['pids'][0];r=self.raw[p];field=s['params'].get('field');m=self.a['metrics'][s['id']]
            if field and m['value'] is not None:
                day=m['as_of'];x=dec(r[day][field]);measure=s['params']['measure']
                if measure.endswith('yoy') or measure.endswith('yoy_pp'):x-=dec(r[shift(day,-12)][field])
                if measure=='revenue_yoy':x=(dec(r[day][field])/dec(r[shift(day,-12)][field])-1)*100
                self.eq(s['id'],x)

    def test_D22_announcement_window(self):
        owners={'P78':'anker','P81':'anker','P231':'aohai','P232':'jiahe','P233':'haineng','P234':'ugreen'};seen=set();end=self.arithmetic_as_of
        start=(dt.date.fromisoformat(end)-dt.timedelta(days=6)).isoformat()
        for p,owner in owners.items():
            for r in rows(p):
                if start<=r['数据日期']<=end and r.get('链接','').startswith(('https://','http://')):seen.add((owner,r['链接'].strip()))
        self.eq('A22.count',len(seen),self.b)

    def test_D23_reported_growth_gap(self):
        for p in ('P44','P47','P48'):
            m=self.a['metrics'][f'A23.{p}.gap'];r=self.raw[p];end=m['as_of'];prior=shift(end,-12);col='出货量(百万台)'
            self.eq(m['id'],dec(r[end]['同比%'])-(dec(r[end][col])/dec(r[prior][col])-1)*100)

    def test_D24_historical_dual_column_coverage(self):
        for p in ('P31','P32','P39','P40'):
            raw=rows(p);spot={r['数据日期'] for r in raw if dec(r.get('数值')) is not None};futures={r['数据日期'] for r in raw if dec(r.get('期货主力元/吨')) is not None};days={r['数据日期'] for r in raw}
            values={'spot':len(spot),'futures':len(futures),'both':len(spot&futures),'days':len(days),'coverage':D(len(spot&futures))*100/len(days),'union':len(spot|futures),'empty':len(days-(spot|futures))}
            for name,val in values.items():self.eq(f'A24.{p}.{name}',val)

    def test_D25_price_coverage_and_asin_overlap(self):
        for p in ('P66','P68'):
            raw=rows(p);priced=sum(dec(r.get('价格USD')) is not None and dec(r['价格USD'])>0 for r in raw)
            self.eq(f'A25.{p}.rows',len(raw));self.eq(f'A25.{p}.priced',priced);self.eq(f'A25.{p}.coverage',D(priced)*100/len(raw))
            dates=sorted({r['数据日期'] for r in raw});now,old=dates[-1],dates[-2];n={r['ASIN'] for r in raw if r['数据日期']==now};o={r['ASIN'] for r in raw if r['数据日期']==old}
            self.eq(f'A25.{p}.overlap',D(len(n&o))*100/len(o));self.eq(f'A25.{p}.interval',(dt.date.fromisoformat(now)-dt.date.fromisoformat(old)).days)

    def test_D26_bp_and_pp(self):
        values=self.dated('P38','数值');self.eq('A26.P38.pp',values[-1][1]-values[-2][1],self.b)
        m=self.b['metrics']['A26.P4.bp'];end=m['as_of'];prior=(dt.date.fromisoformat(end)-dt.timedelta(days=7)).isoformat()
        self.eq('A26.P4.bp',(dec(self.raw['P4'][end]['数值'])-dec(self.raw['P4'][prior]['数值']))*100,self.b)

    def test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence(self):
        self.assertEqual(self.base.d['_snapshot']['as_of'], '2026-12-26')
        expected = ({f'A02.{p}.{s}' for p in ('P5','P6','P10') for s in ('H60','Z60','seasonal_median','seasonal_delta')}
                    | {f'A03.{c}.{s}' for c in ('US','CN') for s in ('spread','change')}
                    | {'A04.manufacturing','A04.retail','A04.spread','A05.P69.yoy','A05.P69.three_month',
                       'A22.count','A22.invalid','A26.P4.bp','A26.P38.pp'}
                    | {f'A22.{p}.count' for p in ('P78','P81','P231','P232','P233','P234')})
        self.assertEqual(len(expected), 31)
        for key in sorted(expected):
            with self.subTest(metric=key):
                metric=self.a['metrics'][key]
                self.assertIsNone(metric['value'], key)
                self.assertEqual(metric['quality_flag'], 'blocked', key)
                self.assertEqual(metric['evidence_refs'], [], key)
        self.history('P13','数值',60,self.a,'A02')

    def test_D27_projects_are_historical(self):
        for p in ('P93','P94'):
            raw=rows(p);urls={r['URL'] for r in raw if r.get('URL')};dayurls={(r['数据日期'],r['URL']) for r in raw if r.get('URL')};dayranks={(r['数据日期'],r['排名']) for r in raw}
            for name,value in [('dates',len({r['数据日期'] for r in raw})),('rows',len(raw)),('urls',len(urls)),('day_urls',len(dayurls)),('day_ranks',len(dayranks)),('repeats',len(dayurls)-len(urls))]:self.eq(f'A27.{p}.{name}',value)
            self.assertTrue(self.a['metrics'][f'A27.{p}.rows']['is_diagnostic_only'])

if __name__=='__main__':unittest.main(verbosity=2)
