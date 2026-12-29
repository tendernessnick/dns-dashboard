"""治理和历史库的离线契约。不联网，不更改生产数据库。"""
import copy,json,sqlite3,tempfile,unittest
from contextlib import closing
from pathlib import Path
from 数据治理.基础 import DB,ROOT,PACK,SCHEME,atomic,canonical,period,read_policy,connect,sha
from 数据治理.历史 import get_blob,put_blob,snapshot,valid_date
from 数据治理.电商.清洗 import classify,classify_batch,evidence_tags,brand_id,name
from 数据治理.电商.规范 import canonical_brand,classify_subform,weighted_price_stats
from 数据治理.电商.分析 import by_price,dist,peer_score,recent_change
from 数据治理.电商.归集 import currency,series
from 看板.品类契约 import validate_market
from 看板.美站聚焦契约 import load_us_focus,validate_us_focus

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
    def test_v140_red_team_edge_cases(self):
        # [BLOCKING-1] 欧语发热服电池严格排除，同时放行真 MagSafe 充电宝与兼容列表提发热服的普通充电宝
        for title in [
            'GAROERFAR 12000mAh Akkupack für Beheizbare Weste - 5V Power Bank für Heizweste und Heizjacke',
            '10000mAh Powerbank für Heizwesten, Heizjacken mit Ladezubehör 5V / 3A Ersatz-Akku für Heizstühle',
            'GAROERFAR 12000mAh Batterie Externe pour Gilet Chauffant - 5V Power Bank pour Veste Chauffante',
            'Dr.Prepare Power Bank 16000 mAh 7,4 V per Gilet Riscaldato',
            'GAROERFAR 12000mAh Bateria Chaleco Calefactable - 5V Power Bank para Chaqueta Calefactable',
        ]:
            with self.subTest(bank_exclude=title[:40]):self.assertTrue(classify('bank','bank',title))
        for title in [
            'Intenso MW5000 Magnetische Powerbank 5000 mAh - MagSafe kompatibel Ersatzakku',
            'decqle Air Batterie Externe pour MagSafe 5000mAh Ultra Mince Coque Rechargeable',
            'Amazon Basics Cargador Portátil de Alta Capacidad con 3 Puertos, 20 000mAh',
            'VEGER Batterie Externe 10000mAh Power Bank USB C Compatible avec iPhone 17, Samsung S25, Veste Chauffante',
        ]:
            with self.subTest(bank_keep=title[:40]):self.assertFalse(classify('bank','bank',title))
        # [BLOCKING-2] 工业护耳严格排除，放行消费级 AirPods Pro 3、欧语 cuffie/cascos 与纯无线旗舰
        for title in [
            'Plugfones Basic Pro Bluetooth Earplug Headphones for Work, OSHA Compliant 25dB NRR Hearing Protection',
            'Klein Tools AESEB2 Elite Bluetooth Jobsite Earbuds True Wireless Earplugs 25dB NRR Hearing Protection',
            'ISOtunes Sport Advance Bluetooth Shooting Ear Protection for Gun Range',
        ]:
            with self.subTest(audio_exclude=title[:40]):self.assertTrue(classify('audio','in_ear',title))
        for leaf,title,expected_sf in [
            ('in_ear','Apple AirPods Pro 3 Wireless Earbuds with Active Noise Cancellation, Hearing Aid Feature','tws_in_ear'),
            ('open_ear','Soundcore Anker AeroClip 2 Open-Ear Clip-On Earbuds','ows_open_ear'),
            ('open_ear','SHOKZ OpenRun Pro 2 Bone Conduction Sports Headphones','bone_conduction'),
            ('over_ear','Soundcore di Anker Q20i, Cuffie Bluetooth Over-Ear con ANC','over_on_ear'),
            ('over_ear','soundcore Q20i de Anker Cascos Bluetooth con ANC Híbrida','over_on_ear'),
            ('in_ear','JBL Wave 200 TWS In-Ear Kopfhörer Bluetooth','tws_in_ear'),
            ('in_ear','Beats Flex Wireless Earbuds - Magnetic Earphones','other_audio'),
            ('in_ear','LC-dolida Bandeau Bluetooth Écouteurs Casque de Sommeil','other_audio'),
            ('anc','Belkin SoundForm Play Kopfhörer Kinder Kabellos 85dB Gehörschutz','over_on_ear'),
            ('in_ear','Belkin SoundForm Nano 2 Bluetooth Earbuds for Kids 85dB','tws_in_ear'),
        ]:
            with self.subTest(audio_keep=title[:40]):
                self.assertFalse(classify('audio',leaf,title))
                self.assertEqual(classify_subform('audio',leaf,title),expected_sf)
        # [CHALLENGE-1] 线材/扩展坞/充电器欧语与中日文复合词修复
        for g,leaf,title in [
            ('cable','usb','Amazon Basics USB-A Auf USB-C Schnellladekabel, USB 2.0, 480Mbps'),
            ('cable','usb','AmazonBasic USB-C - Micro USB 2.0 Type B 电缆 15 厘米 黑色'),
            ('cable','usb','deleyCON 0,30m USB-C auf Micro USB Kabel Adapter - Ladekabel & Datenkabel'),
            ('cable','usb','Car Carplay Cable for iPhone 18 17, USB A to USB C USB Cord, Car Charger for iPhone'),
            ('hub','usb_hub','Anker 4-Port USB 3.0 Flacher Datenhub, 5Gbps für MacBook'),
            ('charger','wall','Caricatore USB C, 2 Pack Cavi USB-C a USB-C da 2M, Caricabatterie Rapido'),
        ]:
            with self.subTest(keep=title[:40]):self.assertFalse(classify(g,leaf,title))
        for g,leaf,title in [
            ('cable','lightning','USB C Type C to Lightning Adapter MFi Certified 4 Pack 27W Fast Charging Cable Adapter'),
            ('cable','lightning','Apple MFi Certified iPhone Car Charger 4.8A Car Phone Charger Cigarette Lighter Adapter + 2Pack Cord'),
            ('cable','thunderbolt','KALEA-INFORMATIQUE Cavo adattatore di rete USB 4 Thunderbolt 3 da 10G a 10 GIGABIT ETHERNET'),
            ('cable','lightning','Caricatore per iPhone 12W 2Port USB Caricabatterie con Cavo'),
            ('cable','lightning','Chargeur Apple MFi Certifié et Câble iPhone 2M Adaptateur Secteur USB avec Câble Lightning'),
            ('charger','tablet','HP 305XL Original Druckerpatrone Schwarz'),
            ('charger','laptop','AKYGA AK-NB-01A Netzkabel für Laptop Notebook Netzteile'),
            ('hub','dock','Legion Go USB-C Hub Dock for Legion Go – 6-in-1 Dock'),
        ]:
            with self.subTest(block=title[:40]):self.assertTrue(classify(g,leaf,title))
        # [CHALLENGE-5] 品牌规范化且严格维持 Anker / Soundcore / eufy 三者独立
        self.assertEqual(canonical_brand('See more Spotminders. products'),('spotminders','Spotminders'))
        self.assertEqual(canonical_brand('See more INIU products'),('iniu','INIU'))
        self.assertEqual(canonical_brand('Anker Soundcore'),('soundcore','Soundcore'))
        self.assertEqual(canonical_brand('Anker'),('anker','Anker'))
        self.assertEqual(canonical_brand('Eufy (ユーフィ)'),('eufy','eufy'))
        self.assertEqual(canonical_brand('エレコム(ELECOM)'),('elecom','ELECOM'))
        self.assertEqual(canonical_brand('Apple(アップル)'),('apple','Apple'))
        self.assertEqual(canonical_brand('Kinglucky'),('king lucky','King Lucky'))
        self.assertEqual(canonical_brand('Pebble Bee'),('pebblebee','Pebblebee'))
        # 防丢卡细分形态识别（含德/法/日文，排除 AirTag 圆形主品与保护套）
        self.assertEqual(classify_subform('tag','tag','UGREEN FineTrack Slim Tracker Karte für Geldbeutel'),'tracker_card')
        self.assertEqual(classify_subform('tag','tag','UGREEN FineTrack Slim Smart Traceur Carte Rechargeable'),'tracker_card')
        self.assertEqual(classify_subform('tag','tag','Anker Eufy SmartTrack Card 紛失防止カード'),'tracker_card')
        self.assertEqual(classify_subform('tag','tag','Apple AirTag (2nd Generation): Tracker for Keychain, Wallet'),'round_key_tag')
        self.assertEqual(classify_subform('tag','tag','ColorCoral Silicone Case Compatible for Apple AirTag'),'tag_noise')
        self.assertEqual(classify_subform('tag','tag','CountureMode 7-in-1 Hidden Camera Detector Bug Detector'),'tag_noise')
        # 量权均价与量权中位价守恒
        self.assertEqual(weighted_price_stats([(1000,100),(10000,10)]),(18.18,10.0))
        # 线上快照 v1.4.1 治理契约核验
        self.assertEqual(self.z['revision'],'1.4.1')
        self.assertTrue(all(v['verified'] for v in self.z['currencyVerification'].values()))
        es_audio=next(r for r in self.z['observations'] if r['site']=='ES' and r['group']=='audio')
        self.assertTrue(es_audio['focusSlice']['incomplete'])
        self.assertIn('in_ear',es_audio['focusSlice']['missingLeaves'])
        self.assertEqual(self.z['focusGaps']['tag']['status'],'track_a_only_gap_in_five_markets')
    def test_v141_round2_regressions(self):
        # [R2-BLOCKING-1] Unicode 连字符归一 + DE/GB anc/bluetooth 混合节点隔离 + 保真 TWS
        for leaf,title,expected_sf in [
            ('anc','JBL Live 780NC Kabellose Over\u2010Ear\u2010Kopfhörer mit Noise Cancelling','over_on_ear'),
            ('anc','JBL Live 680NC Wireless On\u2010Ear Noise Cancelling Headphones','over_on_ear'),
            ('anc','JBL Live 680NC Kabellose On\u2010Ear\u2010Kopfhörer mit Noise Cancelling','over_on_ear'),
            ('anc','JBL Live 770 NC \u2013 Bluetooth Over-Ear-Kopfhörer \u2013 Kabellose Ohrhörer','over_on_ear'),
            ('on_ear','JLab Go Lux ANC on Ear Headphones Foldable Bluetooth Earphones','over_on_ear'),
            ('bluetooth','Sonos Ace - Kabelloser Bluetooth-Kopfhörer mit Geräuschunterdrückung','over_on_ear'),
            ('anc','Sennheiser Momentum 5 Noise Cancelling Bluetooth Kopfhörer mit 57h Akku','over_on_ear'),
            ('anc','Bowers & Wilkins Px8 S2 Kabellose Noise-Cancelling Kopfhörer mit Bluetooth Audio','over_on_ear'),
            ('anc','Nothing Headphone (1) Pro Noise Cancelling Kopfhörer','over_on_ear'),
            ('anc','Active Noise Cancelling Headphones, 100H ANC Headphones Wireless Over- Ear','over_on_ear'),
            ('anc','FOFUN NC95 Kopfhörer Kabellos Bluetooth 6.0, Hybrid Noise Cancelling Kopfhörer','over_on_ear'),
            ('bluetooth','Acer Bluetooth Kopfhörer Kinder, 85/94 dB Faltbare Kopfhörer Kinder','over_on_ear'),
            ('anc','iClever BTH20 Active Noise Cancelling Headphones for Kids Airplane Travel','over_on_ear'),
            ('bluetooth','POGS The Gecko 2 Kinderkopfhörer Bluetooth','over_on_ear'),
            ('bluetooth','Logitech G G321 LIGHTSPEED kabelloses Bluetooth-Gaming-Headset','other_audio'),
            ('bluetooth','JBL Quantum 650, Kabelloses Bluetooth-Gaming-Headset','other_audio'),
            ('bluetooth','beyerdynamic MMX 150 Wireless Gaming-Headset','other_audio'),
            ('bluetooth','Jabra Evolve3 65 kabelloses Bluetooth-Headset mit Mikrofon, MS Teams, USB-C','other_audio'),
            ('anc','Schnurloses Poly Voyager 4320 UC-Headset und Ladestation','other_audio'),
            # 保真 TWS（含无 in-ear 字样的主力型号与 Jabra Evolve2 Buds）
            ('anc','Soundcore Anker Liberty 5 Pro Noise Cancelling Kopfhörer, ANC 4.0','tws_in_ear'),
            ('in_ear','Jabra Evolve2 Buds True Wireless In-Ear Bluetooth','tws_in_ear'),
            ('bluetooth','Sennheiser Momentum True Wireless 5 Bluetooth-Kopfhörer','tws_in_ear'),
            ('anc','JBL Wave Beam 2 Kabellose Bluetooth Kopfhörer ANC','tws_in_ear'),
            ('anc','Xiaomi Redmi Buds 8 Active Noise Cancelling Bluetooth','tws_in_ear'),
            ('anc','Google Pixel Buds 2a Wireless Bluetooth ANC','tws_in_ear'),
        ]:
            with self.subTest(audio_r2=title[:45]):
                self.assertEqual(classify_subform('audio',leaf,title),expected_sf)
        # [R2-BLOCKING-3] Charger 无线支架（含 Qi2.2 25W Wireless 2 in 1）与传统 OEM 笔电砖隔离
        for leaf,title,expected_sf in [
            ('station','Belkin Qi2.2 25W Wireless 2 in 1 Foldable Fast Charging Station + USB C Fast Charging, MagSafe Compatible','wireless_stand'),
            ('station','Charging Station for Apple Devices: Magnetic Wireless Charger for iPhone Watch AirPods','wireless_stand'),
            ('station','Belkin Qi2.2 25W Wireless 2 in 1 iPhone Charger, Fast Charging for Travel, MagSafe Compatible','wireless_stand'),
            ('station','UGREEN MagFlow Qi2 25W MagSafe Compatible 2-in-1 Foldable Charging Station','wireless_stand'),
            ('laptop','65W Charger Compatible with Microsoft Surface Pro 11, 10, 9, 8, Power Adapter','oem_laptop_brick'),
            ('laptop','SKOTSLYE 45W Laptop Charger with 4.0 * 1.35mm tip for ASUS VivoBook 15 14','oem_laptop_brick'),
            ('laptop','65W Lenovo Laptop Ladekabel 20V 3.25A Ladegerät für Lenovo IdeaPad 3 5','oem_laptop_brick'),
            ('laptop','65W Dell ladekabel Laptop Ladegerät Inspiron Netzteil Kompatible für Dell Inspiron 15','oem_laptop_brick'),
            ('laptop','Surface Ladekabel 65W 15V 4A Ladegerät Kompatibel mit Microsoft Surface Pro','oem_laptop_brick'),
            ('tablet','UGREEN Nexode 65W USB C Charger Block, 3-Port Wall Charger Fast Charging GaN II Chip, 3 in 1','wall_gan'),
            ('laptop','Dell Laptop Charger 65W Watt USB Type C AC Power Adapter for Dell Latitude','wall_gan'),
        ]:
            with self.subTest(charger_r2=title[:45]):
                self.assertEqual(classify_subform('charger',leaf,title),expected_sf)
        # [R2-BLOCKING-4] 防丢卡多语连字符与主流卡片款召回，严防 AirTag 圆形与卡包误判
        for title,expected_sf in [
            ('Apple MFi Zertifiziert Dünne Geldbörsen-Tracker-Karte (nur iOS)','tracker_card'),
            ('Chipolo Card - Wiederaufladbare Wallet-Tracker-Karte mit Bluetooth','tracker_card'),
            ('Reyke Wallet-Tracker-Karte, kompatibel mit Apple Find My, 2er-Pack','tracker_card'),
            ('【4役を1枚に】SwitchBot スマートトラッカー カード Appleの「探す」に対応','tracker_card'),
            ('ATUVOS Air-Tag Card Smart Tracker compatibile con Apple Dov‘è','tracker_card'),
            ('Belkin SureFind Carte, Tracker, Apple Find My & Google Find Hub','tracker_card'),
            ('Chipolo CARD - Localizzatore Bluetooth ricaricabile per portafogli','tracker_card'),
            ('2026[Apple MFi Certified] Bluetooth Tracker Smart Card for Apple Find My','tracker_card'),
            ('Pebblebee Rechargeable Item Trackers - Clip 5 & Card 5 12-18 Month Battery','tracker_card'),
            ('NOVOO Apple Find My Tracker-Karte (2 Stück) – Ultra Slim 1,6 mm','tracker_card'),
            ('Stouchi Trackable Wallet for Men Carbon Fiber Slim Wallet Holds 15 Cards','round_key_tag'),
            ('CARD GUARD 1.0 Kartenhalter zum Umhängen für AirTag','tag_noise'),
        ]:
            with self.subTest(tag_r2=title[:45]):
                self.assertEqual(classify_subform('tag','tag',title),expected_sf)
        # 线上 1.4.1 快照定量防回归门槛
        de_audio=next(r for r in self.z['observations'] if r['site']=='DE' and r['group']=='audio')
        de_charger=next(r for r in self.z['observations'] if r['site']=='DE' and r['group']=='charger')
        us_charger=next(r for r in self.z['observations'] if r['site']=='US' and r['group']=='charger')
        self.assertLess(de_audio['focusSlice']['weightedAsp'],66.0)
        self.assertLess(de_charger['qualityScorecard']['purityFocusPctUnits'],97.0)
        self.assertLess(us_charger['qualityScorecard']['purityFocusPctUnits'],84.0)
        self.assertGreaterEqual(self.z['focusGaps']['tag']['totals']['cardRows'],510)
    def test_us_focus_decision_contract(self):
        # [BLOCKING-1] 防丢器上下文噪声修复：不误杀 Find My/Find Hub 真防丢卡与蓝牙防丢器，仍拦截反偷拍与保护套
        self.assertEqual(classify_subform('tag','tag','Wallet Tracker Card 0.06in Slim Tracking Card,Work with Apple Find My & Google Find Hub,IP68 GPS Tracker for Vehicles,Wallet,Keys'),'tracker_card')
        self.assertEqual(classify_subform('tag','tag','ZLQZCKJ Bluetooth Air Tracker -4 Pack with Hybrid Armor Case, Compatible with Apple Find My (iOS Only), Item Finder for Keys Luggage Backpack Dog Collar'),'round_key_tag')
        self.assertEqual(classify_subform('tag','tag','7-in-1 Hidden Camera Detectors,Bug Detector, Hero Privacy Pen, rf Detector,GPS Tracker Detector'),'tag_noise')
        self.assertEqual(classify_subform('tag','tag','ColorCoral Case for Apple Air Tag/AirTag 2 Holder Keychain, Pink'),'tag_noise')
        self.assertEqual(canonical_brand('Spotminders.'),('spotminders','Spotminders'))
        # 加载并校验美站聚焦决策包强契约
        uf=load_us_focus(ROOT/'看板')
        self.assertIs(validate_us_focus(uf),uf)
        self.assertEqual(uf['creditLedger']['sitesCalled'],['US'])
        self.assertEqual(uf['creditLedger']['euCreditsSpent'],0)
        self.assertEqual(uf['creditLedger']['totalCreditsSpent'],295)
        us=uf['regions']['US']
        # [BLOCKING-1] tag 三层分母 & sub_title 完整提取双生态/可充电计数（严防 Tukio/Esky 误判卡片）
        tag_c=us['categories']['tag']
        self.assertEqual(tag_c['denominators']['rawRows'],100)
        self.assertEqual(tag_c['denominators']['eligibleRows'],95)
        self.assertEqual(tag_c['denominators']['pureFocusRows'],34)
        self.assertEqual(tag_c['environment']['newEntrantWindow']['excludedSentinelDateRows'],1)
        tag_node=tag_c['environment']['nodes'][0]
        self.assertGreaterEqual(tag_node['dualOsSkus'],10)
        self.assertGreaterEqual(tag_node['rechargeableSkus'],19)
        self.assertEqual(us['ownBrandMatrix']['oosCasualties']['tagCardOosCount'],4)
        self.assertEqual(us['ownBrandMatrix']['oosCasualties']['tagRoundOosCount'],1)
        # [R2-US-BLOCKING-4] bank 与 charger 实时精确值插值（无模糊约数或 1/10 口语误差）
        self.assertIn('46.8%',us['categories']['bank']['layoutDecision']['marketInference'])
        self.assertNotIn('约 40%+',us['categories']['bank']['layoutDecision']['marketInference'])
        self.assertNotIn('1/10',us['categories']['charger']['layoutDecision']['marketInference'])
        # [R2-US-BLOCKING-2] 欧洲预留命令不含虚构 --category 参数；采集清单不含卖家 ID
        self.assertTrue(all('--category' not in v['activationSpec']['commandTemplate'] for v in uf['regions']['EU']['sites'].values()))
        spec_raw=(ROOT/'数据治理/采集清单_防丢卡与缺口补采.json').read_text('utf-8')
        self.assertNotIn('A5U8HA910EU42',spec_raw)
        # [BLOCKING-2] 包装价与单件折算价分列
        self.assertGreater(tag_c['pricing']['packageWeightedAsp'],30.0)
        self.assertLess(tag_c['pricing']['perUnitWeightedAsp'],25.0)
        self.assertLess(us['categories']['cable']['pricing']['perUnitWeightedAsp'],us['categories']['cable']['pricing']['packageWeightedAsp'])
        # [BLOCKING-1B] charger/station 11m YoY 实为 -13.7%
        st_node=next(n for n in us['categories']['charger']['environment']['nodes'] if n['leaf']=='station')
        self.assertAlmostEqual(st_node['yoy11mPct'],-13.7,places=1)
        # [BLOCKING-4] audio/open_ear 0.0% 退货率占位必须转为 None；thunderbolt 退货率 6.05%
        oe_node=next(n for n in us['categories']['audio']['environment']['nodes'] if n['leaf']=='open_ear')
        self.assertIsNone(oe_node['returnRatePct'])
        self.assertEqual(oe_node['returnRateStatus'],'not_disclosed')
        tb_node=next(n for n in us['categories']['cable']['environment']['nodes'] if n['leaf']=='thunderbolt')
        self.assertAlmostEqual(tb_node['returnRatePct'],6.05,places=2)
        # [BLOCKING-3] MBEST 为店铺 Mbest-US，YISGEN 与 Mbest-US 严格隔离
        own=us['ownBrandMatrix']
        self.assertFalse(own['mbestIdentityFinding']['isConsumerBrand'])
        self.assertEqual(own['confirmedOwnStore']['sellerName'],'Mbest-US')
        self.assertEqual(own['confirmedOwnStore']['skuCount'],11)
        self.assertEqual(own['pendingVerifyStore']['sellerName'],'YISGEN')
        self.assertEqual(own['pendingVerifyStore']['skuCount'],2)
        # [BLOCKING-5] EU 五站预留（不含 JP，0 伪造数据）
        eu=uf['regions']['EU']
        self.assertEqual(eu['status'],'reserved')
        self.assertEqual(set(eu['sites'].keys()),{'DE','GB','FR','IT','ES'})
        self.assertTrue(all(v['status']=='reserved' and v['data'] is None for v in eu['sites'].values()))
        # 篡改防线：剪枝销量 > 完整分母 或 EU 注入假数据 必报错
        bad1=copy.deepcopy(uf)
        bad1['regions']['US']['categories']['tag']['denominators']['prunedCoreUnits']+=999999
        with self.assertRaises(ValueError):validate_us_focus(bad1)
        bad2=copy.deepcopy(uf)
        bad2['regions']['EU']['sites']['DE']['data']={'fake':1}
        with self.assertRaises(ValueError):validate_us_focus(bad2)
        bad3=copy.deepcopy(uf)
        bad3['regions']['US']['categories']['audio']['environment']['nodes'][1]['returnRatePct']=0.0
        with self.assertRaises(ValueError):validate_us_focus(bad3)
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

