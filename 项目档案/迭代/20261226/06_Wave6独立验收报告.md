# Wave 6 独立全量验收与缺陷闭环报告（免 PDF）

**通过338 / 失败0 / 跳过0，共338个Python测试，100%；浏览器147/147通过。P0=0、P1=0、P2=0、P3=0。**

**最终结论：候选 `20261226T063851Z-2b26c3a40f8d` 本地独立验收通过；W5-01/W5-02/W5-03全部关闭。当前阶段：独立验收通过，未激活、未上线。数据仍为degraded，62项受限。**

验收开始约2026-12-26 14:43:38，报告落盘2026-12-26T14:59:44+08:00。处理历史字节夹具与独立对账运行环境后，超出10–12分钟目标。没有以跳过断言或降低容差达成100%。全程零PDF、零大ZIP。

## 1. 实跑统计与对象

| 验收项 | 通过/总数 | 说明 |
|---|---:|---|
| 全量Python | 338/338 | 0失败，0跳过，进程退出0 |
| 部门页基线组 | 18/18 | 原卡复用、五topic及招聘状态均通过 |
| O-04 / G0a | 2/2；3/3 | 权限拒绝、中断写、不覆盖及并发防退化 |
| 浏览器断言 | 147/147 | 双入口五页、专题交互、三缺陷及HR |
| 普通/单文件页运行 | 10/10 | deptLens可见，每页workspace-metric精确3个 |
| 双皮肤四宽度矩阵 | 80/80 | 无文档横向溢出，320导航3+2 |
| 静态独立对账 | 8289/8289 | 82序列、8066有效行、0错0警 |
| 产物摘要 / 本地媒体 | 43/43；36/36 | 全部摘要相符，完整解码 |
| 双Schema | 2/2 | Draft2020-12，0校验错误 |
| 数据安全及专题核对 | 37/37 | 含173外链、原专题47条明细与数据边界 |
| 招聘链路核对 | 18/18 | 原件、3表4行、空值、无假表及幂等 |
| 断网单文件专测 | 5/5 | about:srcdoc，0远程请求/0控制台错误/0JS异常 |

固定候选清单SHA-256：`5a8598901aaa6fac42c671397ce4b28f89f9d111659c6760eabf6672941222d0`。四基数 **128/90/82/82**；`DDATA._analytics` **v1、一次注入、528指标/315证据/28事件**。本轮使用Chromium/Playwright；普通版走本地HTTP，单文件走断网file://，子页url明确为about:srcdoc。

## 2. 用例清单

| 编号 | 场景 | 前置 | 步骤 | 预期结果 |
|---|---|---|---|---|
| W6-01 | 同业招聘九列有效输入 | 虚构临时目录 | 三别名入库预检，检查空薪资 | 接受1行，4个未知字段为null |
| W6-02 | 招聘异常字段 | 虚构九列记录 | 负数、非整数、研发大于总数、薪资倒置、占比越界等8反例 | 每个反例拒绝，非跳过 |
| W6-03 | Sorftime冻结 | 11个P号及sorftime渠道 | force=true与批次/通用入口导入 | onboarding_not_approved，零写入 |
| W6-04 | 当前失效指标 | 12-26候选 | 逐一读取31项固定ID | value=null、blocked、evidence_refs=[] |
| W6-05 | 保留有效日算术 | 显式12-18评估夹具 | 独立Decimal/statistics从CSV计算 | 原1e-6容差精确比较 |
| W6-06 | 招聘实际链路 | 标准投递与82表快照 | 逐列比较4记录与候选序列 | 3表4行，P267/P268无假行 |
| W6-07 | 幂等与原件 | 隔离快照及投递副本 | dry-run再次预检 | 4输入/0接受/4跳过/0提交，源文件不变 |
| W6-08 | 外链安全 | 五页HTML及65_nav.js | 逐链接协议与rel检查 | 173/173齐全，window.open两属性 |
| W6-09 | 离线榜单 | offline:true file://单文件 | 依次加载五页，监听全部http(s)请求 | 远程请求0、console.error0、pageerror0 |
| W6-10 | 在线图片正常及回退 | 普通HTTP页 | 本地虚构PNG响应；触发error事件 | 先有img，后变同尺寸无图占位 |
| W6-11 | M111桌面 | 1440×1000双皮肤 | 测正文相对卡顶坐标并亲视 | 112.875px，无大留白 |
| W6-12 | M110滚动 | 桌面及320/390/768 | 滚动列表并测容器几何 | 桌面620px可滚；移动自然流 |
| W6-13 | 招聘五卡 | 普通HR与离线HR | 逐卡读值日期来源边界 | 54/164/635，绿联历史30及不可比，另两家无假0 |

## 3. 三项P2缺陷闭环

| 缺陷 | 本轮复现步骤 | 实际结果 | 结论/证据 |
|---|---|---|---|
| W5-01 外链缺noreferrer | 遍历五页静态http(s)外链，检查rel token；检查65_nav.js窗口参数 | 战略100、市场37、设计9、产品25、人力2，共173/173，同时包含noopener+noreferrer；window.open为noopener,noreferrer | 关闭；artifact-audit.json、recruitment-audit.json |
| W5-02 离线远程缩略图 | offline:true加载file://，依次五页，监听全部http(s)请求、console.error和pageerror | 5/5子页about:srcdoc；远程请求0，Amazon请求0，控制台错误0，未捕获JS异常0；战略10个离线span.lthumb.lnoimg、0个榜单img；占位前后几何一致 | 关闭；offline-network-proof.json、offline-thumbnails-placeholder.png |
| W5-03 M111桌面留白 | 1440×1000双皮肤测topic-body相对卡顶，并截屏亲视；滚动M110 | 两入口双皮肤正文偏移112.875px，卡高819.0625px；M110高620px/内容3241px，scrollTop实际可变；320/390/768为自然流，无内部auto/scroll | 关闭；closure-M110-M111-light/dark-1440.png、browser-results.json |

在线普通HTTP检查使用本地虚构1×1 PNG响应，证明保留正常img；再显式触发error事件，确认回退到span.lthumb.lnoimg。未下载真实外部图片，不将这种测试当真实Amazon服务可用性证明。

已亲视：M110/M111桌面浅暗两图、HR五卡桌面浅暗联系图、320px HR暗色联系图、320px M111浅色图、离线榜单占位图。M111摘要与按钮紧接用途，M110列表滚动边界清楚；HR三家数字和来源可读、两家缺口说明明确，绿联提示不掩盖在错误折线或环比后面。已保存55张PNG（含联系图）。

## 4. 招聘原管道数据独立核验

原投递SHA-256仍为`5d97494ffcf29ddd16e3d7d37aa52cb65c8dba97063ad8577e1a04c8215738de`，未移动/修改。9列、4行，12个应留空薪酬字段全部保持空。逐字段对照正式CSV，3表4行完全一致；候选数据序列分别为：

| P号/原卡 | 原CSV与候选值 | 两入口HR展示 |
|---|---|---|
| P83 / M062 | 2026-12-26=54，1行 | 54个、12-26、BOSS直聘、深圳公司卡、8个已核薪酬抽样岗位备注 |
| P266 / M070 | 2026-12-26=164，1行 | 164个、12-26、来源及抽查8岗边界 |
| P269 / M094 | 2026-11-29=30；2026-12-26=635，2行 | 最新635，说明11-29技术1–2页共30岗；明确“两期口径不同，禁算招聘增幅”；svg/chart/sparkrow/dpill均0 |
| P267 / M078 | CSV不存在、DDATA无序列 | 同名主体待核实、3条异地样本说明，无.val/.vnum |
| P268 / M086 | CSV不存在、DDATA无序列 | 读取受限、待补采，无.val/.vnum，不显示假0 |

幂等复验在完全隔离的受控快照副本内执行相同原管道`import_files(..., kind='recruitment', dry_run=True, as_of='2026-12-26')`：**input4/accepted0/skipped4/committed0**；前后文件摘要不变。真实投递原件仅只读哈希，不再提交生产数据。

招聘公开企业名与岗位薪酬区间不属于个人身份资料；截图和备注没有招聘者姓名、账号、电话或邮箱。用户已批准解冻P83/P266–P269；**Sorftime P275–P285精确11项、sorftime渠道和force绕过均继续硬拒onboarding_not_approved**，原子批次、原件保留及混批零写入保护仍在测试覆盖中。

## 5. 评估日与门禁，保留算术精度

12-26评估，**49留值 + 2未知(P43/P95) + 11冻结 = 62受限**，gate_level=degraded。招聘观测推高data_as_of至12-26，并不表示其他行业数据刷新。

旧7项失败不再沿用旧日期“必须有数值”的预期。六个算术场景仍在显式12-18受控评估夹具上，从CSV用Decimal/statistics独立计算，仍按原`delta=1e-6`精确比较；公告窗口由固定12-19～25改为该受控评估日前7日。新增当前12-26的**31个精确指标ID**断言：value必须null、quality_flag必须blocked、evidence_refs必须[]，有效P13仍校验算术。没有使用skip、容错分支或非空才检查。

招聘新增3序列导致旧“缺治理回退整文件等于历史B”不再成立。现改为同输入的显式旧模式与缺治理回退**逐字节相等**；同时独立锁定：新增序列精确为P83/P266/P269、历史B所有原数值序列及NEWS/TOPS/REVIEWS/CAL逐项完全不变。只对已批准招聘输入基线适配，未删除回退一致性契约。

最初定向运行发现遗漏的溯源成功状态和上述整文件夹具差异，修正的是本次授权的招聘基线。最终完整重跑338项、退出码0，旧7失败以及招聘相关失败全部关闭。验收脚本自身有一次括号错误，修正并完整重跑浏览器147项；未将脚本错误报成产品缺陷。

## 6. 测试最小变更及未放宽确认

修改8份测试：`test_department_pages.py`、`test_drops_and_collectors.py`、`test_import_transaction.py`、`test_ingest_validation.py`、`test_module_catalog.py`、`test_traceability_links.py`、`test_wave2_analytics.py`、`test_wave2_numeric.py`。没有修改任何.cjs既有项目回归脚本或业务文件。新增2个测试（总336→338）：当前31个失效指标门禁；招聘九列表接受与8组坏值拒绝。所有既有非相关断言、阈值、容差保留；旧招聘冻结夹具改为Sorftime但仍验证force、全批拒绝和零写入。

下表为相对Wave5已验收测试副本的**每条变更行原值→新值**，完整可应用差异另见qa_screens_w6/test-baseline.diff。变更原因只分两组：招聘解冻导致登记/来源/3表4行及导入规则变化；受控评估日使原数值失效与历史夹具纳入新3序列。其余契约未放宽。

### test_department_pages.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| — → 205 | `（新增）` → `elif recruit in ('266', '269'):` |
| — → 206 | `（新增）` → `self.assertEqual((card['类型'], card['状态点']), ('kpi', 'g'))` |
| — → 207 | `（新增）` → `self.assertFalse(card['显示趋势'])` |
| — → 208 | `（新增）` → `self.assertFalse(card['显示前值变化'])` |
| — → 209 | `（新增）` → `self.assertEqual(card['图表组'], [])` |
| 223 → 228 | `def test_recruitment_modules_are_registered_without_source_bindings(self):` → `def test_recruitment_three_manual_series_and_two_honest_gaps(self):` |
| 224 → 229 | `"""v28：招聘职位量五卡不接入官方招聘站点——模块无外链，注册表无采集器，溯源表来源与网址留空。"""` → `"""招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。"""` |
| 230 → 235 | `self.assertEqual(registry[pid]['状态'], '入口/受限')` → `onboard = pid in {'P83', 'P266', 'P269'}` |
| 231 → 236 | `self.assertEqual((sources[pid]['source'], sources[pid]['url']), ('', ''))` → `self.assertEqual(registry[pid]['状态'], '在板' if onboard else '入口/受限')` |
| 232 → 237 | `self.assertEqual(sources[pid]['status'], '暂停采集')` → `self.assertEqual((sources[pid]['source'], sources[pid]['url']), ('BOSS直聘' if onboard else '', ''))` |
| — → 238 | `（新增）` → `self.assertEqual(sources[pid]['status'], '成功' if onboard else '入口/受限')` |
| 235 → 241 | `self.assertEqual(card['脚注'][0]['文本'], '')` → `self.assertEqual(card['脚注'][0]['文本'], 'BOSS直聘' if onboard else '')` |
| — → 242 | `（新增）` → `self.assertEqual(card['类型'], 'kpi' if onboard else 'desc')` |
### test_drops_and_collectors.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 5 → 5 | `3) ingest_drops P0 冻结契约：招聘(P83/P266-P269)与Sorftime(P275-P285)整批硬拒` → `3) ingest_drops：招聘坏表整批拒绝；Sorftime(P275-P285)保持冻结整批硬拒` |
| 119 → 119 | `def test_recruitment_drops_hard_rejected_with_originals_kept(self):` → `def test_recruitment_bad_batch_rejected_with_originals_kept(self):` |
| 120 → 120 | `# P0 契约：招聘（P83/P266-P269）硬拒；好表与坏表同批整批拒绝，原件均保留` → `# 招聘已获准；有效九列表与坏表混批仍整体拒绝，原件均保留。` |
| 123 → 123 | `'数据日期,公司,在招职位数,研发技术岗数,起薪均值K,顶薪均值K,高薪岗占比%,备注\n'` → `'数据日期,公司,在招职位数,研发技术岗数,起薪均值K,顶薪均值K,高薪岗占比%,数据来源,备注\n'` |
| 124 → 124 | `'2026-11-30,绿联科技,30,22,21.4,33.9,86.7,技术岗为主\n',` → `'2026-11-30,绿联科技,30,22,21.4,33.9,86.7,fictional,虚构技术样本\n',` |
| 130 → 130 | `self.assertEqual(res['error_code'], 'onboarding_not_approved')` → `self.assertEqual(res['error_code'], 'source_header_mismatch')` |
### test_import_transaction.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 232 → 232 | `for kind in ('recruitment', 'sorftime'):` → `for kind in ('sorftime', 'Sorftime电商大盘'):` |
| 242 → 242 | `for folder in ('同业招聘', '年报PDF'):` → `for folder in ('Sorftime电商大盘', '年报PDF'):` |
| 244 → 244 | `(self.root / '同业招聘' / 'fake.csv').write_text('synthetic', encoding='utf-8')` → `(self.root / 'Sorftime电商大盘' / 'fake.csv').write_text('synthetic', encoding='utf-8')` |
### test_ingest_validation.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 107 → 107 | `for kind in ['recruitment', 'sorftime']:` → `for kind in ['sorftime', 'Sorftime电商大盘']:` |
| 110 → 110 | `for pid in ['P83', 'P266', 'P267', 'P268', 'P269'] + ['P' + str(i) for i in range(275, 286)]:` → `for pid in ['P' + str(i) for i in range(275, 286)]:` |
| — → 113 | `（新增）` → `` |
| — → 114 | `（新增）` → `def test_recruitment_approved_schema_keeps_unknown_salary_empty(self):` |
| — → 115 | `（新增）` → `columns = ['数据日期', '公司', '在招职位数', '研发技术岗数', '起薪均值K', '顶薪均值K', '高薪岗占比%', '数据来源', '备注']` |
| — → 116 | `（新增）` → `item = {'pid': 'P83', 'columns': columns, 'source_columns': columns,` |
| — → 117 | `（新增）` → `'values': dict(zip(columns, ['2026-11-30', '安克创新', 17, '', '', '', '', 'fictional fixture', '虚构深圳卡片样本'])),` |
| — → 118 | `（新增）` → `'source': {'file': 'fictional.csv', 'row': 2}}` |
| — → 119 | `（新增）` → `self.registry.append({'P号': 'P83', '状态': '在板', '合理区间': ''})` |
| — → 120 | `（新增）` → `for kind in ('recruitment', '招聘', '同业招聘'):` |
| — → 121 | `（新增）` → `result = self.validate([item], kind=kind)` |
| — → 122 | `（新增）` → `self.assertTrue(result['can_commit'], result)` |
| — → 123 | `（新增）` → `self.assertEqual(result['counts']['accepted_rows'], 1)` |
| — → 124 | `（新增）` → `for field in columns[3:7]:` |
| — → 125 | `（新增）` → `self.assertIsNone(result['accepted_rows'][0]['values'][field])` |
| — → 126 | `（新增）` → `for changes in [{'在招职位数': -1}, {'在招职位数': 1.5}, {'研发技术岗数': 18},` |
| — → 127 | `（新增）` → `{'起薪均值K': 30, '顶薪均值K': 20}, {'高薪岗占比%': 101},` |
| — → 128 | `（新增）` → `{'数据来源': ''}, {'备注': ''}, {'公司': '未知虚构企业'}]:` |
| — → 129 | `（新增）` → `bad = copy.deepcopy(item);bad['values'].update(changes)` |
| — → 130 | `（新增）` → `with self.subTest(changes=changes):` |
| — → 131 | `（新增）` → `result = self.validate([bad], kind='recruitment')` |
| — → 132 | `（新增）` → `self.assertFalse(result['can_commit'], result)` |
| — → 133 | `（新增）` → `self.assertEqual(result['counts']['rejected_rows'], 1)` |
### test_module_catalog.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 120 → 120 | `self.assertIn(pid, FROZEN_PIDS)` → `self.assertNotIn(pid, FROZEN_PIDS)` |
| 123 → 123 | `self.assertFalse(list((DATA / 'CSV数据').glob('*-' + pid + '-*.csv')))` → `self.assertEqual(len(list((DATA / 'CSV数据').glob('*-' + pid + '-*.csv'))),` |
| — → 124 | `（新增）` → `1 if pid in {'P83', 'P266', 'P269'} else 0)` |
| — → 125 | `（新增）` → `self.assertEqual(set(FROZEN_PIDS), {f'P{i}' for i in range(275, 286)})` |
### test_traceability_links.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 53 → 53 | `self.assertNotEqual(row['状态'], '成功')` → `if n in (83, 266, 269):` |
| 54 → 54 | `if n < 275:` → `self.assertEqual(row['状态'], '成功')` |
| — → 55 | `（新增）` → `self.assertEqual(row['来源'], 'BOSS直聘')` |
| — → 56 | `（新增）` → `elif n < 275:` |
| — → 57 | `（新增）` → `self.assertNotEqual(row['状态'], '成功')` |
| — → 60 | `（新增）` → `self.assertNotEqual(row['状态'], '成功')` |
### test_wave2_analytics.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| 85 → 85 | `self.assertEqual(list(self.d['_snapshot']['counts'].values()),[128,87,79,79])` → `self.assertEqual(self.d['_snapshot']['as_of'], '2026-12-26')` |
| — → 86 | `（新增）` → `self.assertEqual(list(self.d['_snapshot']['counts'].values()),[128,90,82,82])` |
| 89 → 90 | `self.assertEqual(len(frozen),16);self.assertEqual(len(retained),20);self.assertEqual(len(unknown),2)` → `self.assertEqual(frozen, {f'P{i}' for i in range(275, 286)})` |
| — → 91 | `（新增）` → `self.assertEqual(len(retained),49);self.assertEqual(len(unknown),2)` |
| — → 92 | `（新增）` → `self.assertEqual(len(frozen&#124;retained&#124;unknown),62)` |
| — → 93 | `（新增）` → `self.assertEqual(self.d['_snapshot']['gate_level'], 'degraded')` |
| 271 → 275 | `old=Path(os.environ.get('DNS_QA_LEGACY_DATA',ROOT/'legacy'/'data.js')).read_bytes()` → `# 同一批招聘输入的显式旧模式；历史B对照继续逐一锁定其他序列和四类共享对象。` |
| 272 → 276 | `self.assertEqual(text,old)` → `with mock.patch.object(builder,'_analysis_available',return_value=False):` |
| — → 277 | `（新增）` → `explicit=builder.build_data(base_dir=BOARD,data_dir=FIX,build_context=context,write=False,enable_analytics=False)` |
| — → 278 | `（新增）` → `self.assertEqual(text,builder.render_data_js(explicit).encode('utf-8'))` |
| — → 279 | `（新增）` → `old=payload(Path(os.environ.get('DNS_QA_LEGACY_DATA',ROOT/'legacy'/'data.js')))` |
| — → 280 | `（新增）` → `self.assertEqual({p for p in a['DDATA'] if re.fullmatch(r'P\d+',p)} - set(old['DDATA']),` |
| — → 281 | `（新增）` → `{'P83','P266','P269'})` |
| — → 282 | `（新增）` → `for pid, values in old['DDATA'].items():` |
| — → 283 | `（新增）` → `if re.fullmatch(r'P\d+',pid):` |
| — → 284 | `（新增）` → `self.assertEqual(a['DDATA'][pid], values, pid)` |
| — → 285 | `（新增）` → `for key in ('NEWS','TOPS','REVIEWS','CAL'):` |
| — → 286 | `（新增）` → `self.assertEqual(a[key],old[key],key)` |
### test_wave2_numeric.py

| 原行 → 新行 | 原值 → 新值（逐行） |
|---|---|
| — → 31 | `（新增）` → `cls.arithmetic_as_of = ctx['as_of']` |
| — → 32 | `（新增）` → `assert cls.arithmetic_as_of == '2026-12-18', cls.arithmetic_as_of` |
| 55 → 57 | `self.history(pid,field,60,self.a,'A02');day,x=self.dated(pid,field)[-1]` → `self.history(pid,field,60,self.b,'A02');day,x=self.dated(pid,field)[-1]` |
| 57 → 59 | `median=st.median(hist);self.eq(f'A02.{pid}.seasonal_median',median);self.eq(f'A02.{pid}.seasonal_delta',x-median)` → `median=st.median(hist);self.eq(f'A02.{pid}.seasonal_median',median,self.b);self.eq(f'A02.{pid}.seasonal_delta',x-median,self.b)` |
| 63 → 65 | `self.eq(f'A03.{country}.spread',now);self.eq(f'A03.{country}.change',now-old)` → `self.eq(f'A03.{country}.spread',now,self.b);self.eq(f'A03.{country}.change',now-old,self.b)` |
| 68 → 70 | `self.eq('A04.manufacturing',m-dec(self.raw['P7'][prior]['当月同比%']))` → `self.eq('A04.manufacturing',m-dec(self.raw['P7'][prior]['当月同比%']),self.b)` |
| 69 → 71 | `self.eq('A04.retail',r-dec(self.raw['P71'][prior]['通讯器材类同比%']));self.eq('A04.spread',m-r)` → `self.eq('A04.retail',r-dec(self.raw['P71'][prior]['通讯器材类同比%']),self.b);self.eq('A04.spread',m-r,self.b)` |
| 73 → 75 | `self.eq('A05.P69.yoy',(value(0)/value(-12)-1)*100)` → `self.eq('A05.P69.yoy',(value(0)/value(-12)-1)*100,self.b)` |
| 74 → 76 | `self.eq('A05.P69.three_month',(sum(value(-i) for i in range(3))/sum(value(-i) for i in range(3,6))-1)*100)` → `self.eq('A05.P69.three_month',(sum(value(-i) for i in range(3))/sum(value(-i) for i in range(3,6))-1)*100,self.b)` |
| 206 → 208 | `owners={'P78':'anker','P81':'anker','P231':'aohai','P232':'jiahe','P233':'haineng','P234':'ugreen'};seen=set();start='2026-12-19';end='2026-12-25'` → `owners={'P78':'anker','P81':'anker','P231':'aohai','P232':'jiahe','P233':'haineng','P234':'ugreen'};seen=set();end=self.arithmetic_as_of` |
| — → 209 | `（新增）` → `start=(dt.date.fromisoformat(end)-dt.timedelta(days=6)).isoformat()` |
| 210 → 213 | `self.eq('A22.count',len(seen))` → `self.eq('A22.count',len(seen),self.b)` |
| 231 → 234 | `values=self.dated('P38','数值');self.eq('A26.P38.pp',values[-1][1]-values[-2][1])` → `values=self.dated('P38','数值');self.eq('A26.P38.pp',values[-1][1]-values[-2][1],self.b)` |
| — → 237 | `（新增）` → `` |
| — → 238 | `（新增）` → `def test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence(self):` |
| — → 239 | `（新增）` → `self.assertEqual(self.base.d['_snapshot']['as_of'], '2026-12-26')` |
| — → 240 | `（新增）` → `expected = ({f'A02.{p}.{s}' for p in ('P5','P6','P10') for s in ('H60','Z60','seasonal_median','seasonal_delta')}` |
| — → 241 | `（新增）` → `&#124; {f'A03.{c}.{s}' for c in ('US','CN') for s in ('spread','change')}` |
| — → 242 | `（新增）` → `&#124; {'A04.manufacturing','A04.retail','A04.spread','A05.P69.yoy','A05.P69.three_month',` |
| — → 243 | `（新增）` → `'A22.count','A22.invalid','A26.P4.bp','A26.P38.pp'}` |
| — → 244 | `（新增）` → `&#124; {f'A22.{p}.count' for p in ('P78','P81','P231','P232','P233','P234')})` |
| — → 245 | `（新增）` → `self.assertEqual(len(expected), 31)` |
| — → 246 | `（新增）` → `for key in sorted(expected):` |
| — → 247 | `（新增）` → `with self.subTest(metric=key):` |
| — → 248 | `（新增）` → `metric=self.a['metrics'][key]` |
| — → 249 | `（新增）` → `self.assertIsNone(metric['value'], key)` |
| — → 250 | `（新增）` → `self.assertEqual(metric['quality_flag'], 'blocked', key)` |
| — → 251 | `（新增）` → `self.assertEqual(metric['evidence_refs'], [], key)` |
| — → 252 | `（新增）` → `self.history('P13','数值',60,self.a,'A02')` |

## 7. 发行四态及保护范围

| 状态 | 实际版本/结论 |
|---|---|
| 当前本地active | B `20261218T085513Z-bab092555f31`，本轮未切；发布产物/index.html摘要`2ce25e33d67092e1f30fe3693916110ba100dd27967ea5c2b118edb78f0899dc`与交接一致 |
| 最新候选 | Wave6-B `20261226T063851Z-2b26c3a40f8d`，本轮独立验收通过，degraded62；Wave5仍保留打回历史，Wave4仍保留通过历史 |
| 线上部署记录 | 沿用12-18部署者自检记录，本轮没有访问或更新CloudBase，不能声明线上已同步 |
| 独立线上验收 | 沿用既往12-05/06记录，本轮只签本地候选，不签当前现网 |

准备时记录1011份项目输入，本轮1008/1011保持摘要，准备快照之后的3份变化均在上述8份获准测试内；其余5份已在准备隔离副本前完成授权基线修改，完整8份与Wave5逐行差异已列入本报告；候选43份产物再核摘要一致，原投递和active B再核一致。旧候选、Sorftime冻结目录、_keys.py未修改或执行，未运行Git及CloudBase；未清库、重复提交或重采外部数据。

## 8. 复现文件与未执行范围

本轮测试运行在不含密钥/冻结源目录的隔离副本，通过审计钩子拒绝真实项目写入和网络。全量复现：

```powershell
python -B C:/Users/92145/OpenBot/Agents/agent-e4af75f8-04ef-458b-8058-7032e70aaae8/qa_w6_final_run.py
```

浏览器矩阵、独立核查及网络专测的完整脚本、日志、JSON均存qa_screens_w6。普通HTTP临时服务仅服务隔离候选，已关闭。独立对账首个Python环境执行缓慢，停止该只读进程后，用现有另一Python环境执行原独立对账器，8289项零错零警完成；单列为运行环境差异，不混入产品缺陷。

未执行：Firefox/WebKit、真实手机、物理打印、真实断电/强杀/ACL、线上验收、重新联网验证BOSS来源真实性或外部情报。断网是浏览器上下文offline:true，不是关闭用户整机网络。未导出任何PDF。既有含虚构PDF字节的事务单元夹具仍运行，未产生打印版PDF交付。

**签收边界：本地技术独立验收通过；62项数据受限仍须显著展示。激活、提交、推送或上线需要后续明确执行任务，本轮没有执行这些动作。**
