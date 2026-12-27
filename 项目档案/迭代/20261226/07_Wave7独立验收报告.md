# Wave 7 行业刷新候选独立验收报告（免 PDF）

**结论：放行切换本地 active（仅技术验收建议，不执行切换）。** P49/A11 是可接受的保守门禁，不构成 P1/P2 阻断。全量旧测试并未全绿：**通过 315/338（93.20%），失败方法20、错误方法3、跳过0**；unittest 因子用例另计显示43个failure记录+3个error，不能把46条记录当作46个失败方法。23个失败方法均涉及刷新前固定日期/数据/治理夹具或P49展开假定，原测试逐字未改。该测试维护欠账登记为P3 W7-01；不得对外报告338/338。

真实阶段：**独立验收通过（允许受控本地切换），尚未切active、未Git提交、未推送、未部署。** 仅适用于本次内容与门禁边界，数据门禁仍为degraded，不能解释为全源数据已更新。

候选：`20261226T074821Z-e49680f484aa`；清单SHA-256：`5286de6d02f3608e8d00886157ef6f00a488c48f87ccbb66c62ebfdc6164aeba`。执行时间2026-12-26北京时间15:55起，报告生成16:09:18。浏览器为本地Chromium/Playwright，HTTP使用本机静态服务器，真实file单文件使用offline:true并进入about:srcdoc；全部屏幕验收，零PDF。

## 一、四维核查与统计

| 维度/用例组 | 分子/分母与结果 | 结论 |
|---|---|---|
| 代码与留值安全 | 两版完整SHA匹配，diff仅新增future_period_date条件；6/6候选沿用B，6/6活跃CSV保留未来行；3/3质量原因反例 | 通过 |
| 数据与契约 | 独立审计44/44；清单43/43；媒体36/36；双Schema2/2；四基数128/90/82/82 | 通过 |
| 独立静态对账 | 8412/8412项，82序列、8189行、0错0警 | 通过 |
| Python全量原样回归 | 315/338通过；23失败方法；0跳过；运行38.112秒 | 旧夹具漂移，详见逐项原异常 |
| 浏览器原批次 | 163/165通过；2个QA脚本旧日期预期12-25与实际有效收盘12-24不符 | 不算产品缺陷；单独补测复核 |
| P36新收盘与旧值保护补测 | 2/2页通过：候选12-24收盘，12-25盘中点未参与；注入retained后成本lens硬排除 | 通过，原2个失败记录保留 |
| 双皮肤×4宽度×5页×2入口 | 80/80无横向溢出；320导航3+2；另以真实主题按钮补测80/80（actual-theme-80.json），html/dash主题与aria状态逐项一致 | 通过 |
| P49页面定向 | 三页×两入口，本期排行与7季堆叠可切；26项null/blocked/空证据；零误导增幅 | 通过 |
| 真实断网file与about:srcdoc | 5/5页；0HTTP请求、0Amazon请求、0控制台error、0未捕获JS异常 | 通过 |
| 外链 | 静态173/173含noopener+noreferrer；nav window.open保护保留 | 通过 |
| 招聘/Sorftime/专题 | 招聘3表4行与Wave6逐字段一致；P267/P268无数值；11项Sorftime硬拒测试保留；5topic零回退 | 通过 |
| 屏幕证据 | 72张PNG（含联系表），重点图片亲视审查 | 下文逐页结论 |

Python测试在独立副本执行，未复用开发方自检结果。未通过的原测试没有删除、跳过或放宽。额外只读断言用于区分数据刷新与产品缺陷，不替代上表原回归结果。

## 二、run_pipeline.py代码审查与六项未来期留值

旧SHA `09f80aaf0570cbb1f45553ad13b5d764689fc4cba16808829eb28dc9c6697980`，新SHA `79cc33db2c4f94deabe5bc0cc8dbef28740cfe33718f012fff3f1643d065f66e`。与Wave6独立副本比较，差异完整保存`qa_screens_w7/run_pipeline-reviewed.diff`：仅quality_reasons新增注释与`if 'future_period_date' in flags: codes.append('future_period_date')`。既有stale、failed、value_suspect、双源和unknown分支未删改。该标记只增加按表留值理由，不会把异常当成成功。

| P号 | 候选沿用日期 | 活跃CSV最新期（仍原样存在） | 候选整个序列与Wave6 |
|---|---|---|---|
| P1 | 2026-11-30 | 2026-12-31 | 完全一致 |
| P9 | 2026-11-30 | 2026-12-31 | 完全一致 |
| P11 | 2026-11-30 | 2026-12-31 | 完全一致 |
| P13 | 2026-11-30 | 2026-12-31 | 完全一致 |
| P30 | 2026-12-18 | 2026-12-28 | 完全一致 |
| P52 | 2026-12-18 | 2026-12-28 | 完全一致 |

独立构造future单标记、future+failed+suspect、无future三种输入，分别得到新增按表理由、三种理由全部保留、零额外理由，3/3通过。预测序列仍取其原发布时间语义，未发现把2029预测目标当采集异常的全局规则扩散。

## 三、P49/A11减少156的实际影响与判定

P49原始7个季度及所有份额与Wave6逐字段完全相同。采集状态skipped，当前分析层执行既有成功准入规则：A11由182项（7季×26）缩为26项阻断占位，**372=528−156**。其他A01–A27/MOVE分组基数逐组一致。26项全部value=null、quality_flag=blocked、evidence_refs=[]，前端DNSAnalytics.getBrandShares('P49')返回空列表。

页面M033仍从原始DDATA.P49渲染本期排行和多季堆叠，不依赖被拒的衍生展开。战略、市场、产品三页两入口实测：每页7条季度横条、6个品牌系列，2026Q2合计98%、2026Q3合计101%保持原值，不归一化；本期排行有真实份额，环比/同比pp胶囊为0。切换按钮、aria状态、卡片高度正常，无nodata塌陷、无JS异常。M111五强矩阵与Wave6完全一致；总览健康统计来自本候选health_summary，受限为34，未继续宣称62。

**判定：门禁保守拒绝衍生增幅、保留可追溯原始历史展示，可接受。P49/A11无P1/P2产品阻断项，无需为赶切换恢复受阻断旧增幅。** 后续可用明确失败/跳过分类完善采集状态，但不建议仅为恢复528而绕过成功准入。

亲视P49战略浅色与产品暗色截图：七季标签、98%/101%警示、取整差说明清楚。首次取证脚本仅切dataset未重绘周边小图，已纠正并重取三页双皮肤6张截图，全部通过真实#themeToggle按钮切换并触发完整图表重绘；取证脚本错误已排除，不登记产品缺陷。

## 四、数据、门禁与M112固定基准

门禁独立集合：22留值+2未知+11冻结，P95同时属于留值和未知，去重34。Wave6为62，下降28；34项从旧值恢复fresh，另7项新留值，26张候选表的末期推进。fresh73/stale15/unknown2/exempt28/static10合计128。详细P号见artifact-audit.json。候选有效8189行与活跃8283行分属不同口径，不混报。

招聘P83/P266/P269整表与Wave6一致：安克54、奥海164、绿联11-29=30及12-26=635；页面明确两期范围不同禁算增幅，无折线或环比。佳禾主体待核实、海能读取受限待补采，无假0。Sorftime P275–P285精确11项及sorftime通道在原测试中全部继续硬拒onboarding_not_approved。

专题JSON SHA仍为`65d4552c8a08ac8d89b613366f5242a46b0cbf329b95b255b7166ca6e71c8001`；M112 17行中13个非空12-18基准未改变，右侧为2026-12-23～26独立外部参考。百分比仍是这一固定基准比较，未拿本轮铜/汇率更新值重新计算。沪铝、生意社隐藏不可靠百分比，生意社仍unverified，Brent2月/3月分列。页面说明完整、非相对本轮刷新涨跌幅。

## 五、逐页亲视审图

| 页面 | 重点证据 | 亲视结论 |
|---|---|---|
| 战略 | P49-strategy-light-1440、closure-M110-M111双皮肤、M112双皮肤、fresh-CPI/PPI/FX/copper | P49七季无塌陷；M111无桌面留白；M110克制滚动；M112固定基准、来源等级可辨；恢复fresh图表有数据和日期 |
| 市场 | P49-marketing-light-1440与contact-pages | 品牌7季、98/101原值保留；导航、图表与侧栏未溢出 |
| 设计 | M116浅色320与topic联系表 | 热词/主题分层清楚，窄屏换行自然，无水平溢出 |
| 产品 | P49-product-dark-1440、M117暗色320 | P49季度与份额可辨；标准状态与日期清晰；已重取主题正确重绘的P49截图 |
| 人力 | contact-HR-light-1440、contact-HR-dark-320 | 五卡真实数值/待核状态区分清楚，635与30的不可比说明保留，零假0 |

原W5-01/02/03保护未退化，M111当前正文距卡顶与Wave6相同量级，M110桌面列表620px，窄屏自然文档流。截图审查为本地Chromium屏幕，不等同Firefox/WebKit或真实移动设备验收。

## 六、P0–P3与回归失败逐项记录

**P0=0、P1=0、P2=0、P3=1（W7-01测试夹具维护建议，不阻断本次已验证候选切换）。**

### W7-01：刷新后原回归仍耦合12-18/26旧样本与治理状态
- 级别：P3，测试维护，责任对象为独立QA后续维护，不是业务数值错误。
- 复现：在受控副本设置DNS_BOARD_DIR为本候选，原样执行`python -B -m unittest discover -s tests -p test_*.py -v`；完整配置及运行脚本见同目录qa_w7_run.py。
- 期望：历史oracle使用独立锁定的历史原料和治理上下文；当前候选断言按其明确受控基准验null门禁与日期，不由实时文件污染。
- 实际：23个方法失败，43条assert failure记录及3个error，不能报告全绿；详见逐项表与原始异常。
- 环境：本机Windows、Python隔离副本、as_of=2026-12-26、候选372指标/34受限；所有tests源文件字节未改。
- 处置建议：后续经明确授权，把历史夹具完整锁定（含tables、freshness、snapshot），新候选数据另设独立oracle；继续严格保留失效时null/blocked/空证据，禁止跳过检查换绿。当前只读任务未修改任何断言。

| 失败方法 | 原错误记录数 | 原因与独立核查 |
|---|---:|---|
| test_p49_98_and_101_without_normalisation | 1 | 假定brand_shares.P49一定有历史展开，当前被门禁移除；原始7季不变，页面98%/101%均保留。 |
| test_D03_spreads | 1 | 使用最新共同日期并取其上月，遇空值None做Decimal减法；同时self.b固定12-18与当前源表不一致。 |
| test_D11_every_brand_original | 1 | 直接索引被阻断的brand_shares.P49，KeyError；不是原始份额丢失。 |
| test_D28_h_excludes_current_and_midrank_ties | 1 | 虚构P1数列仍继承本次P1 future_period_date/retained门禁，实际null，旧期望50；需隔离治理夹具。 |
| test_candidate_contract_and_all_27_cases | 1 | 固定总数528；候选372。仅A11从182变26，其他分组基数逐组相同。 |
| test_four_counts_and_health_independent_sets | 1 | 固定49留值/62受限；候选22留值、2未知、11冻结，P95重叠去重34。 |
| test_missing_governance_fallback_byte_equal_to_explicit_legacy | 1 | 把刷新后非招聘输入与12-18 B逐字节比较；首差P3新增11-30=3.75，旧B末值3.84。 |
| test_p36_close_alignment_on_controlled_b | 1 | 在当前治理快照中混入旧B，仍期待12-17；候选实际有效收盘为12-24，12-25非收盘点未误用。 |
| test_retained_fresh_never_recomputed_or_ranked | 1 | 把P31/P32/P39全部当作既有留值；P31/P32刷新后已恢复fresh，未重新构造retained前置。 |
| test_D01_pmi | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D02_monthly_history | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D04_direction | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D05_retail | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D06_close_history | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D07_common_window | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D08_fx_product_identity | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D09_sample_volatility | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D13_top30_quantiles | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D14_left_closed_bins | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D22_announcement_window | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D25_price_coverage_and_asin_overlap | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_D26_bp_and_pp | 1 | 算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。 |
| test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence | 24 | 31个固定过期ID中24个已因刷新变为合法值，7个仍阻断；最终还固定restricted_union=62，而新值34。 |

### 原始失败与精确差异（逐项）

### test_p49_98_and_101_without_normalisation

假定brand_shares.P49一定有历史展开，当前被门禁移除；原始7季不变，页面98%/101%均保留。

```text
ERROR: test_p49_98_and_101_without_normalisation (test_wave2_analytics.Wave2AnalyticsTests.test_p49_98_and_101_without_normalisation)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 165, in test_p49_98_and_101_without_normalisation
    panel=next(p for p in self.a['brand_shares']['P49'] if p['period_end']==day)
                          ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
KeyError: 'P49'
```

### test_D03_spreads

使用最新共同日期并取其上月，遇空值None做Decimal减法；同时self.b固定12-18与当前源表不一致。

```text
ERROR: test_D03_spreads (test_wave2_numeric.Wave2NumericTests.test_D03_spreads)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 64, in test_D03_spreads
    now=dec(self.raw[p][day][f])-dec(self.raw[q][day][g]);old=dec(self.raw[p][prior][f])-dec(self.raw[q][prior][g])
                                                              ~~~~~~~~~~~~~~~~~~~~~~~~~~^~~~~~~~~~~~~~~~~~~~~~~~~~~
TypeError: unsupported operand type(s) for -: 'NoneType' and 'decimal.Decimal'
```

### test_D11_every_brand_original

直接索引被阻断的brand_shares.P49，KeyError；不是原始份额丢失。

```text
ERROR: test_D11_every_brand_original (test_wave2_numeric.Wave2NumericTests.test_D11_every_brand_original)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 112, in test_D11_every_brand_original
    for panel in self.a['brand_shares']['P49']:
                 ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
KeyError: 'P49'
```

### test_D28_h_excludes_current_and_midrank_ties

虚构P1数列仍继承本次P1 future_period_date/retained门禁，实际null，旧期望50；需隔离治理夹具。

```text
FAIL: test_D28_h_excludes_current_and_midrank_ties (test_wave2_analytics.Wave2AnalyticsTests.test_D28_h_excludes_current_and_midrank_ties)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 258, in test_D28_h_excludes_current_and_midrank_ties
    m=self.history_fixture([1,2,2,4]*15+[2]);self.assertEqual(m['value'],50);self.assertEqual(m['sample_n'],60)
                                             ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
AssertionError: None != 50
```

### test_candidate_contract_and_all_27_cases

固定总数528；候选372。仅A11从182变26，其他分组基数逐组相同。

```text
FAIL: test_candidate_contract_and_all_27_cases (test_wave2_analytics.Wave2AnalyticsTests.test_candidate_contract_and_all_27_cases)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 81, in test_candidate_contract_and_all_27_cases
    self.assertEqual(len(self.a['metrics']),528)
AssertionError: 372 != 528
```

### test_four_counts_and_health_independent_sets

固定49留值/62受限；候选22留值、2未知、11冻结，P95重叠去重34。

```text
FAIL: test_four_counts_and_health_independent_sets (test_wave2_analytics.Wave2AnalyticsTests.test_four_counts_and_health_independent_sets)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 91, in test_four_counts_and_health_independent_sets
    self.assertEqual(len(retained),49);self.assertEqual(len(unknown),2)
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
AssertionError: 22 != 49
```

### test_missing_governance_fallback_byte_equal_to_explicit_legacy

把刷新后非招聘输入与12-18 B逐字节比较；首差P3新增11-30=3.75，旧B末值3.84。

```text
FAIL: test_missing_governance_fallback_byte_equal_to_explicit_legacy (test_wave2_analytics.Wave2AnalyticsTests.test_missing_governance_fallback_byte_equal_to_explicit_legacy)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 284, in test_missing_governance_fallback_byte_equal_to_explicit_legacy
    self.assertEqual(a['DDATA'][pid], values, pid)
AssertionError: {'col[494 chars]', 3.9], ['2026-11-30', 3.75]], 'src': 'BEA(美国[40 chars]csv'} != {'col[494 chars]', 3.84]], 'src': 'BEA(美国经济分析局)', 'file': 'M00[19 chars]csv'}
Diff is 967 characters long. Set self.maxDiff to None to see it. : P3
```

### test_p36_close_alignment_on_controlled_b

在当前治理快照中混入旧B，仍期待12-17；候选实际有效收盘为12-24，12-25非收盘点未误用。

```text
FAIL: test_p36_close_alignment_on_controlled_b (test_wave2_analytics.Wave2AnalyticsTests.test_p36_close_alignment_on_controlled_b)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 302, in test_p36_close_alignment_on_controlled_b
    self.assertEqual(m['as_of'],'2026-12-17')
AssertionError: None != '2026-12-17'
```

### test_retained_fresh_never_recomputed_or_ranked

把P31/P32/P39全部当作既有留值；P31/P32刷新后已恢复fresh，未重新构造retained前置。

```text
FAIL: test_retained_fresh_never_recomputed_or_ranked (test_wave2_analytics.Wave2AnalyticsTests.test_retained_fresh_never_recomputed_or_ranked)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_analytics.py", line 153, in test_retained_fresh_never_recomputed_or_ranked
    self.assertEqual(gov.assess_inputs([pid],self.reg,d['_freshness'],d['_snapshot'])['state'],'blocked')
AssertionError: 'pass' != 'blocked'
- pass
+ blocked
```

### test_D01_pmi

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D01_pmi (test_wave2_numeric.Wave2NumericTests.test_D01_pmi)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 52, in test_D01_pmi
    self.history('P1','数值',60,self.a,'A01');day,x=self.dated('P1','数值')[-1]
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A01.P1.H60
```

### test_D02_monthly_history

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D02_monthly_history (test_wave2_numeric.Wave2NumericTests.test_D02_monthly_history)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 57, in test_D02_monthly_history
    self.history(pid,field,60,self.b,'A02');day,x=self.dated(pid,field)[-1]
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A02.P5.H60
```

### test_D04_direction

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D04_direction (test_wave2_numeric.Wave2NumericTests.test_D04_direction)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 70, in test_D04_direction
    self.eq('A04.manufacturing',m-dec(self.raw['P7'][prior]['当月同比%']),self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A04.manufacturing
```

### test_D05_retail

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D05_retail (test_wave2_numeric.Wave2NumericTests.test_D05_retail)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 75, in test_D05_retail
    self.eq('A05.P69.yoy',(value(0)/value(-12)-1)*100,self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A05.P69.yoy
```

### test_D06_close_history

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D06_close_history (test_wave2_numeric.Wave2NumericTests.test_D06_close_history)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 79, in test_D06_close_history
    for p in ('P26','P27','P36'):self.history(p,'数值',252,self.b,'A06',close=True)
                                 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A06.P26.H252
```

### test_D07_common_window

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D07_common_window (test_wave2_numeric.Wave2NumericTests.test_D07_common_window)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 88, in test_D07_common_window
    for pid in maps:self.eq(f'A07.{pid}.return20',(maps[pid][end]/maps[pid][start]-1)*100,self.b)
                    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A07.P21.return20
```

### test_D08_fx_product_identity

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D08_fx_product_identity (test_wave2_numeric.Wave2NumericTests.test_D08_fx_product_identity)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 97, in test_D08_fx_product_identity
    for name,value in expected.items():self.eq('A08.'+name+suffix,value,self.b)
                                       ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A08.start20
```

### test_D09_sample_volatility

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D09_sample_volatility (test_wave2_numeric.Wave2NumericTests.test_D09_sample_volatility)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 103, in test_D09_sample_volatility
    for name,value in [('sd20',short),('sd60',long),('ratio',short/long)]:self.eq(f'A09.{pid}.{name}',value,self.b)
                                                                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A09.P26.sd20
```

### test_D13_top30_quantiles

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D13_top30_quantiles (test_wave2_numeric.Wave2NumericTests.test_D13_top30_quantiles)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 138, in test_D13_top30_quantiles
    idx=(len(xs)-1)*q;lo=int(idx);expected=xs[lo]+(xs[min(lo+1,len(xs)-1)]-xs[lo])*(idx-lo);self.eq(f'A13.{pid}.{name}',expected)
                                                                                            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A13.P66.q1
```

### test_D14_left_closed_bins

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D14_left_closed_bins (test_wave2_numeric.Wave2NumericTests.test_D14_left_closed_bins)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 148, in test_D14_left_closed_bins
    self.eq(f'A14.{pid}.band{i}.count',n);self.eq(f'A14.{pid}.band{i}.share',D(n)*100/len(xs))
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A14.P66.band0.count
```

### test_D22_announcement_window

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D22_announcement_window (test_wave2_numeric.Wave2NumericTests.test_D22_announcement_window)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 213, in test_D22_announcement_window
    self.eq('A22.count',len(seen),self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A22.count
```

### test_D25_price_coverage_and_asin_overlap

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D25_price_coverage_and_asin_overlap (test_wave2_numeric.Wave2NumericTests.test_D25_price_coverage_and_asin_overlap)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 229, in test_D25_price_coverage_and_asin_overlap
    self.eq(f'A25.{p}.rows',len(raw));self.eq(f'A25.{p}.priced',priced);self.eq(f'A25.{p}.coverage',D(priced)*100/len(raw))
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A25.P66.rows
```

### test_D26_bp_and_pp

算术oracle/legacy夹具硬编码12-18，或读取刷新后最新表却对比12-18分析；精确日期/数值差异见下方逐条异常摘录，原断言未改。

```text
FAIL: test_D26_bp_and_pp (test_wave2_numeric.Wave2NumericTests.test_D26_bp_and_pp)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 234, in test_D26_bp_and_pp
    values=self.dated('P38','数值');self.eq('A26.P38.pp',values[-1][1]-values[-2][1],self.b)
                                    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A26.P38.pp
```

### test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence

31个固定过期ID中24个已因刷新变为合法值，7个仍阻断；最终还固定restricted_union=62，而新值34。

```text
FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.H60')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 52.5 is not None : A02.P5.H60

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.Z60')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.12052704723841112 is not None : A02.P5.Z60

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.seasonal_delta')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.1 is not None : A02.P5.seasonal_delta

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.seasonal_median')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0.7 is not None : A02.P5.seasonal_median

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.H60')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 85.0 is not None : A02.P6.H60

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.Z60')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 1.2131506037378097 is not None : A02.P6.Z60

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.seasonal_delta')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 7.5 is not None : A02.P6.seasonal_delta

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.seasonal_median')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -2.2 is not None : A02.P6.seasonal_median

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.CN.change')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.3 is not None : A03.CN.change

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.CN.spread')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 4.7 is not None : A03.CN.spread

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.US.change')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 250, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertEqual(metric['quality_flag'], 'blocked', key)
AssertionError: 'insufficient' != 'blocked'
- insufficient
+ blocked
 : A03.US.change

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.US.spread')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.07 is not None : A03.US.spread

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.manufacturing')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 2.5 is not None : A04.manufacturing

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.retail')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -2.8 is not None : A04.retail

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.spread')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 18.2 is not None : A04.spread

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A05.P69.three_month')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 2.067978843319171 is not None : A05.P69.three_month

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A05.P69.yoy')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 8.808147536471235 is not None : A05.P69.yoy

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P231.count')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P231.count

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P232.count')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 10 is not None : A22.P232.count

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P233.count')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P233.count

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P234.count')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 8 is not None : A22.P234.count

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P81.count')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P81.count

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A26.P4.bp')
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 5.0 is not None : A26.P4.bp

FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence)
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 252, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.history('P13','数值',60,self.a,'A02')
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w7\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A02.P13.H60

----------------------------------------------------------------------
Ran 338 tests in 38.112s

FAILED (failures=43, errors=3)
[对账] checked=24 series=3 rows=6 tops=1 freshness=3 errors=0 warn=0 -> exit=0
[对账] checked=26 series=3 rows=6 tops=1 freshness=3 errors=1 warn=1 -> exit=2
  [ERROR] P1 csv_pid_duplicate: expected='唯一活跃CSV' actual=['C:\\Users\\92145\\AppData\\Local\\Temp\\tmppp7zknnu\\CSV数据\\宏观数据-P001-重复.csv', 'C:\\Users\\92145\\AppData\\Local\\Temp\\tmppp7zknnu\\CSV数据\\宏观数据-P01-夹具.csv'] 同 P 号多活跃 CSV
[对账] checked=26 series=3 rows=6 tops=1 freshness=3 errors=2 warn=0 -> exit=2
  [ERROR] P2 freshness_overdue_mismatch: expected=8 actual=0 
  [ERROR] P2 freshness_green_despite_overdue: expected='stale' actual='fresh' 独立重算超期8天仍标新鲜
[对账] checked=25 series=3 rows=5 tops=1 freshness=3 errors=2 warn=0 -> exit=2
  [ERROR] P1 row_count_mismatch: expected=2 actual=1 
  [ERROR] P1 freshness_period_mismatch: expected='2026-10-31' actual='2026-11-30' 
[对账] checked=26 series=3 rows=6 tops=1 freshness=3 errors=2 warn=0 -> exit=2
  [ERROR] P66 tops_stats_mismatch: expected=30.0 actual=99.0 avg_price（sample_stats）
  [ERROR] P66 tops_legacy_mismatch: expected=30.0 actual=99.0 旧字段 avg
[对账] checked=25 series=3 rows=6 tops=1 freshness=3 errors=1 warn=0 -> exit=2
  [ERROR] P2 row_value_mismatch: expected=104.95 actual=999.99 第1行 数值
[成功] collect_P04_b2  ok-4  (0.12s)
[成功] collect_P01_a1  ok-1  (0.12s)
[成功] collect_P03_b1  ok-3  (0.12s)
[成功] collect_P02_a2  ok-2  (0.12s)
```

## 七、发行四态、保护与未执行

| 发行状态 | 版本 | 当前结论 |
|---|---|---|
| 本地active | B 20261218T085513Z-bab092555f31 | 未切换，入口SHA独立复核未变 |
| 已验收历史候选 | Wave6 20261226T063851Z-2b26c3a40f8d | 先前已验收，62受限 |
| 本次候选 | Wave7 20261226T074821Z-e49680f484aa | 独立技术放行，34受限/degraded；建议可切本地active |
| 线上部署/独立线上验收 | 12-18发布自检；本轮未线上核验 | 未部署、未推送、未宣称线上通过 |

受控副本与工作区测试/业务Python/JS共69份逐字节比较，未变69份；active入口摘要未变。清单文件、专题配置、招聘系列亦已再次核对。仅新增本报告、qa_screens_w7证据，以及本QA工作目录的运行副本/脚本。未修改原始CSV或招聘原件，未改测试/业务，未操作Git/CloudBase，未导PDF/ZIP。

未执行：Firefox/WebKit、真机移动端、整机物理断网（本轮为Playwright offline:true）、线上独立验收及主动源端数据事实重采。开发方联网刷新57成功/9失败/2跳过的来源过程为其交接事实；本次独立验证聚焦候选落盘结果、留值逻辑、数据一致性和屏幕行为，未代替情报来源事实审计。

本轮为排除主题取证脚本问题增加补测，执行耗时超出8–12分钟目标。证据目录包含执行脚本、完整Python/浏览器日志、artifact-audit、静态对账、offline-network-proof、P36补测、代码diff及保护摘要；没有大ZIP。
