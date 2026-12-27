# Wave 8 非实习招聘候选独立验收报告（免PDF）

**最终判定：打回排查，暂不切换active，暂不发布CloudBase。** 五家1,935条非实习数据与薪资复算通过，未发现招聘数值/口径阻断错误；但本轮第4项明确要求普通HTTP和离线单文件双入口均零远程/Amazon请求，普通HTTP仍产生**12次Amazon缩略图请求尝试（6个不同URL）**。因此 **P0=0、P1=0、P2=1、P3=1**，不满足P0/P1/P2均为0的发布前提。

这是此前保留在线取图的既有行为，**不是本轮招聘数据引入的新回归**。Wave6曾允许普通HTTP保留img+onerror，Wave7也仅对断网单文件承诺零外部请求；本轮清单没有该例外，不能默认为豁免。若仍要保留在线远程图，应由统筹取得本轮门禁范围的明确裁定；本报告不自行改写验收要求，也不改实现。

真实阶段：**独立验收完成，候选打回，未上线**。候选`20261226T105315Z-03f9992df93e`；manifest SHA-256 `f8a28e6d7db49c65b7fdccea1d9b46671a6d8b02b7f9278381fa8e953d159d83`。执行开始北京时间2026-12-26 19:09:40，报告生成2026-12-26 19:23:05。

## 一、四维核查及分子/分母

| 维度/检查组 | 实跑结果 | 判定 |
|---|---|---|
| 原始→清洗→标准汇总→DDATA | 独立数据与契约断言 **52/52**，全量2,065行分流、1,931条月薪原文解析匹配 | 通过 |
| HR五卡与交互 | 主浏览器批次 **165/167**；2条为QA合计提取正则错误；修正取证后HR定向 **27/27**，涵盖原2条及HR五卡 | 产品通过，原失败记录保留 |
| 双皮肤×4宽度×5页×2入口 | **80/80**无文档横向溢出，320导航3+2；主题使用真实按钮 | 通过 |
| 真实file离线/about:srcdoc | **5/5**页，0远程请求、0Amazon、0console error、0未捕获JS异常 | 通过 |
| 普通HTTP零远程请求门禁 | **0/1**；实际12次Amazon请求尝试，要求0 | **P2阻断** |
| 清单/媒体/Schema | **43/43、36/36、2/2**，分析v1单次注入，四基数128/92/84/84 | 通过 |
| 独立静态对账 | **8,415项，0错0警**；84序列、8,190候选有效行 | 通过 |
| 同日只读预检 | **5/5同值跳过**，0accepted、0committed、0rejected；正式路径写入0 | 通过 |
| 旧表/旧投递保护 | **3/3归档SHA一致**、旧投递原件SHA一致；全保护快照 **716/716** 不变 | 通过 |
| Sorftime冻结 | 原测试方法 **1/1**，含2个渠道+11个P号硬拒；冻结集合精确11项 | 通过 |
| Python原样全量回归 | **311/338（92.01%）**，24个失败方法、3个错误方法，0跳过 | 27个旧基线/夹具方法未过，不报全绿 |

unittest运行338个方法、35.415秒；因subTest分开记数，输出55条failure记录+3条error，不能当作58个失败方法。23个方法沿用Wave7的刷新日期/历史治理耦合；另4个方法仍假定招聘3家有值、2家暂停或来源为空。本次未修改tests、未跳过任何用例。

## 二、1,935条独立复算与五家公司精确结果

从原件`同业招聘信息搜集/_20261226全量采集/同业招聘_20261226_五家汇总明细.csv`读取2,065行，QA脚本不导入采集/清洗业务实现，按原岗位标题、采集板块、薪资原文独立分类：

1. 标题包含“实习”或intern：119条，含2条月薪实习，全部排除。
2. 其余在校生筛选切片（exp108，对应采集板块“在校生”）：4条，排除。
3. 其余只见日薪：7条，隔离待核，不把日薪直接等同实习身份。
4. 保留1,935条，其中49条在校/应届经验标记保留、4条时薪兼职保留挂牌计数。**月薪分母仅1,931**。
5. 对每一条有效月薪重新用薪资原文的K区间解析低/高值，与数值列逐条一致；采用Decimal算术平均、最终ROUND_HALF_UP两位。薪数不加权，时薪不折算、不年化。技术岗只统计平台100000技术大类，未拆分三家不按岗位标题估算。

| 公司 | 非实习挂牌 | 技术岗 | 月薪分母 | 平均月起薪–顶薪K | 月起薪≥20K |
|---|---:|---:|---:|---|---:|
| 安克创新 | 1124 | 554 | 1122 | 26.63–46.02 | 76.11% |
| 绿联科技 | 616 | 251 | 614 | 27.01–40.53 | 74.92% |
| 奥海科技 | 164 | — | 164 | 23.79–38.95 | 52.44% |
| 海能实业 | 27 | — | 27 | 13.52–21.26 | 14.81% |
| 佳禾智能 | 4 | — | 4 | 9.25–12.50 | 25.00% |

汇总5行公司+日期唯一，日期均2026-12-26。QA逐字段核对九列标准汇总及候选P83/P266/P267/P268/P269，五表都只有本期一行，旧深圳54/635与11-29绿联30没有混入新口径时间序列。三家“研发技术岗数”在正式CSV留空，生成数据中全空列被省略，页面明确显示“技术岗 —”，没有假0或估数；其余四个数值列逐一精确一致。

页面五卡在HTTP与离线HR均显示1,124/164/4/27/616、正确技术岗/均薪/日期/来源。零折线、零同比/环比或增幅胶囊；安克与绿联继续注明不与旧深圳检索卡/技术抽样算增幅。原表为允许字段的岗位信息，无招聘者姓名/账号/电话字段；HR五卡文本未出现招聘者资料，数据未把挂牌数解释为招聘人数。

## 三、幂等、归档与冻结

实际运行原入口`更新同业招聘.py --date 2026-12-26`，**不带--apply、不带--collect**。外层审计保护拒绝联网、拒绝_keys.py打开及正式业务/CSV/HR原件写入。结果PREVIEW：input5、accepted0、rejected0、skipped5、committed0；记录到的正式路径/流水线路径写入均0。回执见`idempotency-readonly.log`。最初隔离副本因包内绝对溯源路径被边界校验拒绝，属于复制环境路径不符；未改业务校验，随后以原入口受只读保护完成预检。

三份归档表分别逐字节匹配迁移前固定SHA（P83/P266/P269），旧投递原件摘要仍为`5d97494ffcf29ddd16e3d7d37aa52cb65c8dba97063ad8577e1a04c8215738de`。未移动或覆盖历史原件。

Sorftime精确集合P275–P285（11项）；原测试`IngestValidationTests.test_frozen_kind_and_all_frozen_pids_hard_rejected`额外定向执行通过，2种渠道（含sorftime）及11个P号均要求onboarding_not_approved，force=True不绕过。

## 四、行业/专题/P49、清单与门禁

Wave7所有非招聘P号的DDATA逐表完全相同，分析metrics亦完全相同：372项，A11仍26个null/blocked占位，P49七个季度的原始份额未丢失，三页×双入口实测本期排行与7季堆叠可切，98%/101%原值及不归一化说明保留。5个topic全部built、topic、绑定生效，零“等待数据写入”/可见空态；M110/M111/M112/M116/M117内容和交互通过。

分析层相对Wave7的合法差异为source_build_id及234个证据条目的build_id随新候选变化、health_summary适配新增两项在板、dept_lens仅hr说明更新。**去掉证据build_id后，234个证据正文逐条一致**；非HR导读与其他分析结果不变。

四基数128/92/84/84；招聘5项全部fresh且无retained。全板仍degraded，22留值+2未知+11冻结−P95重叠1=34受限，未宣称全板数据恢复。清单43项SHA、本地36图解码、两份Draft2020-12 Schema独立通过；8,415项独立对账零错零警。173个静态HTTP(S)外链全部具备noopener+noreferrer。

## 五、浏览器、屏幕审查与P2证据

普通HTTP使用本机静态服务器；离线单文件用真实file路径并设置offline:true，子文档为about:srcdoc。浏览器异常和控制台error均为0；HTTP外链图片请求被路由拦截，并用本地1×1测试图响应，因此**没有实际抓取Amazon**，但浏览器已经发起12次远程资源请求，不能据“拦截成功”虚报零请求。离线独立重放五页的request事件列表则确实为空。

主批165/167中两条失败来自QA合计选择器/数字正则：页面使用千分位1,124，且合计不位于deptLens。独立五卡数值已通过；纠正QA取证为读取五卡值相加后，以同候选定向重放HR **27/27通过**。这是QA脚本改正，没有改项目tests或产品逻辑；原主批失败记录保留在browser-main.log/browser-results.json。

| 亲视范围 | 截图与结论 |
|---|---|
| HR浅色/暗色1440 | 五卡值、日期、技术岗与均薪清晰，未知技术岗为—，无误导历史增幅 |
| HR暗色320/390 | 五卡自然换行、技术岗—可读，无横向溢出；非实习与挂牌边界说明保留 |
| 单文件离线HR | 同一组截图来自真实file/about:srcdoc，内容与HTTP一致 |
| 战略M110/M111 | 暗色1440并排高度正常；M110620px滚动、M111正文未被拉成大块留白 |
| 产品P49暗色1440 | 7季堆叠、98%/101%取整差完整，周边图表主题颜色正确 |

已保存79张PNG（含联系表）。主题均通过实际#themeToggle按钮点击，320/390/768/1440全页文档宽度逐项检查；手机导航320为3+2、按钮44px。未用PDF或打印模式。

### W8-01：普通HTTP入口仍尝试Amazon外部缩略图，不满足本轮双入口零请求

- **级别：P2，发布前验收门禁未达标。** 既有在线行为，非招聘数据新增回归；涉及前端资源呈现策略/验收范围，交统筹协调主责处理。
- **复现步骤：** 以本机HTTP服务打开候选index/marketing/product等五页；保持浏览器在线；监听request并拦截非本机HTTP(S)资源；依次执行页内交互、滚动及主题切换。可运行证据目录qa_w8_run.py/qa_w8_browser.cjs，所需环境配置写在脚本开头；所有外部图片均被本地响应替代，不重采BOSS。
- **期望结果：** 按本轮清单第4项，普通HTTP和真实file离线两入口均0远程请求、0Amazon请求。
- **实际结果：** HTTP产生12次`images-na.ssl-images-amazon.com`请求尝试，6个不同URL；offline file为0。`60_toplist.js`的isOfflineMode在file/about:srcdoc/断网时返回true，在正常HTTP在线时返回false并设置image.src=远程地址。
- **环境：** Windows本地Chromium/Playwright，1440×1000为初始视口，同一候选，普通HTTP online context与offline:true file context；请求证据见`http-remote-request-gate.json`。
- **建议：** 若本轮坚持双入口零请求，构建中使用已有本地资源或占位并复测；不要测试时拦截后将其当产品已修复。若统筹确认普通HTTP仍保留在线图，需明确裁定本轮门禁范围，再由独立验收据此复核，本轮不自行放行。

### W8-02：原样回归继续耦合旧日期/旧招聘准入（沿用W7-01）

- 级别：P3，测试夹具维护债，不作为本轮招聘数据错误。
- 复现：受控副本原样运行`python -B -m unittest discover -s tests -p test_*.py -v`。
- 期望：历史算术夹具锁定源表和治理上下文，新候选分别验证真实字段及null门禁。
- 实际：311/338通过，27方法未过；55条failure+3条error，0跳过。
- 环境：as_of2026-12-26，本期84表/372分析指标/34受限；完整原始异常见以下逐项表及日志。
- 建议：后续取得测试修改授权后分离历史夹具与当前候选，不用跳过或放宽null断言换绿。本轮tests字节未改。

## 六、Python原样回归逐项差异

| 方法 | 原错误记录数 | 真实原因/分类 |
|---|---:|---|
| test_p49_98_and_101_without_normalisation | 1 | 假定brand_shares.P49一定有历史展开，当前被门禁移除；原始7季不变，页面98%/101%均保留。 |
| test_D03_spreads | 1 | 使用最新共同日期并取其上月，遇空值None做Decimal减法；同时self.b固定12-18与当前源表不一致。 |
| test_D11_every_brand_original | 1 | 直接索引被阻断的brand_shares.P49，KeyError；不是原始份额丢失。 |
| test_merged_cards_are_split_into_customer_and_recruitment_modules | 1 | 旧断言要求佳禾/海能招聘卡为desc/y暂停说明；本轮已获得可靠非实习全量读数并启用原P号，两卡为kpi/g，4/27真实值正确。 |
| test_recruitment_three_manual_series_and_two_honest_gaps | 5 | 旧断言只准3家入库、2家缺口且来源URL为空；本轮5家已核验企业主页，P267/P268启用并写入官方企业链接。不是假值或绑定越权。 |
| test_paused_inputs_are_unbound | 1 | 原测试将5家招聘仍视为无来源链接的暂停输入；本轮应显示真实BOSS企业主页来源，Sorftime11项冻结未变。 |
| test_manual_and_unbound_sources | 5 | 词条/溯源旧断言仍要求部分招聘P号入口受限或来源为空；本轮5项在板且fresh，确切字段差异见原异常。 |
| test_D28_h_excludes_current_and_midrank_ties | 1 | 虚构P1数列仍继承本次P1 future_period_date/retained门禁，实际null，旧期望50；需隔离治理夹具。 |
| test_candidate_contract_and_all_27_cases | 1 | 固定总数528；候选372。仅A11从182变26，其他分组基数逐组相同。 |
| test_four_counts_and_health_independent_sets | 1 | 旧四基数128/90/82/82；本轮P267/P268已启用，实际128/92/84/84；受限集合仍34，不是数据丢失。 |
| test_missing_governance_fallback_byte_equal_to_explicit_legacy | 1 | 旧夹具只允许新增P83/P266/P269，实际还新增可靠P267/P268；同一测试另耦合12-18行业表与当前刷新表。 |
| test_p36_close_alignment_on_controlled_b | 1 | 在当前治理快照中混入旧B，仍期待12-17；候选实际有效收盘为12-24，12-25非收盘点未误用。 |
| test_retained_fresh_never_recomputed_or_ranked | 1 | 把P31/P32/P39全部当作既有留值；P31/P32刷新后已恢复fresh，未重新构造retained前置。 |
| test_D01_pmi | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D02_monthly_history | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D04_direction | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D05_retail | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D06_close_history | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D07_common_window | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D08_fx_product_identity | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D09_sample_volatility | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D13_top30_quantiles | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D14_left_closed_bins | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D22_announcement_window | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D25_price_coverage_and_asin_overlap | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_D26_bp_and_pp | 1 | 历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。 |
| test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence | 24 | 31个固定过期ID中24个已因刷新变为合法值，7个仍阻断；最终还固定restricted_union=62，而新值34。 |

以下完整保留每个方法的原异常、源行号、期望/实际值。均为旧基线或测试夹具前置漂移；HTTP外部资源问题由独立浏览器请求事件发现，不被Python全量结果覆盖。

### test_p49_98_and_101_without_normalisation

假定brand_shares.P49一定有历史展开，当前被门禁移除；原始7季不变，页面98%/101%均保留。

```text
ERROR: test_p49_98_and_101_without_normalisation (test_wave2_analytics.Wave2AnalyticsTests.test_p49_98_and_101_without_normalisation)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 165, in test_p49_98_and_101_without_normalisation
    panel=next(p for p in self.a['brand_shares']['P49'] if p['period_end']==day)
                          ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
KeyError: 'P49'

```

### test_D03_spreads

使用最新共同日期并取其上月，遇空值None做Decimal减法；同时self.b固定12-18与当前源表不一致。

```text
ERROR: test_D03_spreads (test_wave2_numeric.Wave2NumericTests.test_D03_spreads)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 64, in test_D03_spreads
    now=dec(self.raw[p][day][f])-dec(self.raw[q][day][g]);old=dec(self.raw[p][prior][f])-dec(self.raw[q][prior][g])
                                                              ~~~~~~~~~~~~~~~~~~~~~~~~~~^~~~~~~~~~~~~~~~~~~~~~~~~~~
TypeError: unsupported operand type(s) for -: 'NoneType' and 'decimal.Decimal'

```

### test_D11_every_brand_original

直接索引被阻断的brand_shares.P49，KeyError；不是原始份额丢失。

```text
ERROR: test_D11_every_brand_original (test_wave2_numeric.Wave2NumericTests.test_D11_every_brand_original)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 112, in test_D11_every_brand_original
    for panel in self.a['brand_shares']['P49']:
                 ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^
KeyError: 'P49'

```

### test_merged_cards_are_split_into_customer_and_recruitment_modules

旧断言要求佳禾/海能招聘卡为desc/y暂停说明；本轮已获得可靠非实习全量读数并启用原P号，两卡为kpi/g，4/27真实值正确。

```text
FAIL: test_merged_cards_are_split_into_customer_and_recruitment_modules (test_department_pages.PageConfigurationTests.test_merged_cards_are_split_into_customer_and_recruitment_modules)
v28：四家公司合并卡拆为独立的大客户集中度与招聘职位量卡，每家公司页签各一张。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 211, in test_merged_cards_are_split_into_customer_and_recruitment_modules
    self.assertEqual((card['类型'], card['状态点']), ('desc', 'y'))
AssertionError: Tuples differ: ('kpi', 'g') != ('desc', 'y')

First differing element 0:
'kpi'
'desc'

- ('kpi', 'g')
+ ('desc', 'y')

```

### test_recruitment_three_manual_series_and_two_honest_gaps

旧断言只准3家入库、2家缺口且来源URL为空；本轮5家已核验企业主页，P267/P268启用并写入官方企业链接。不是假值或绑定越权。

```text
FAIL: test_recruitment_three_manual_series_and_two_honest_gaps (test_department_pages.PageConfigurationTests.test_recruitment_three_manual_series_and_two_honest_gaps) (pid='P83')
招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 237, in test_recruitment_three_manual_series_and_two_honest_gaps
    self.assertEqual((sources[pid]['source'], sources[pid]['url']), ('BOSS直聘' if onboard else '', ''))
AssertionError: Tuples differ: ('BOSS直聘企业主页', 'https://www.zhipin.com/gongsi/job[27 chars]tml') != ('BOSS直聘', '')

First differing element 0:
'BOSS直聘企业主页'
'BOSS直聘'

+ ('BOSS直聘', '')
- ('BOSS直聘企业主页',
-  'https://www.zhipin.com/gongsi/job/57325b9cf168bd441XB72d61.html')


FAIL: test_recruitment_three_manual_series_and_two_honest_gaps (test_department_pages.PageConfigurationTests.test_recruitment_three_manual_series_and_two_honest_gaps) (pid='P266')
招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 237, in test_recruitment_three_manual_series_and_two_honest_gaps
    self.assertEqual((sources[pid]['source'], sources[pid]['url']), ('BOSS直聘' if onboard else '', ''))
AssertionError: Tuples differ: ('BOSS直聘企业主页', 'https://www.zhipin.com/gongsi/job[31 chars]tml') != ('BOSS直聘', '')

First differing element 0:
'BOSS直聘企业主页'
'BOSS直聘'

+ ('BOSS直聘', '')
- ('BOSS直聘企业主页',
-  'https://www.zhipin.com/gongsi/job/34da6104c55e0a5e1nZ_2t28EFM~.html')


FAIL: test_recruitment_three_manual_series_and_two_honest_gaps (test_department_pages.PageConfigurationTests.test_recruitment_three_manual_series_and_two_honest_gaps) (pid='P267')
招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 236, in test_recruitment_three_manual_series_and_two_honest_gaps
    self.assertEqual(registry[pid]['状态'], '在板' if onboard else '入口/受限')
AssertionError: '在板' != '入口/受限'
- 在板
+ 入口/受限



FAIL: test_recruitment_three_manual_series_and_two_honest_gaps (test_department_pages.PageConfigurationTests.test_recruitment_three_manual_series_and_two_honest_gaps) (pid='P268')
招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 236, in test_recruitment_three_manual_series_and_two_honest_gaps
    self.assertEqual(registry[pid]['状态'], '在板' if onboard else '入口/受限')
AssertionError: '在板' != '入口/受限'
- 在板
+ 入口/受限



FAIL: test_recruitment_three_manual_series_and_two_honest_gaps (test_department_pages.PageConfigurationTests.test_recruitment_three_manual_series_and_two_honest_gaps) (pid='P269')
招聘经用户批准按原管道接入，保留无自动采集器、无卡片外链及两家无假数值。
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_department_pages.py", line 237, in test_recruitment_three_manual_series_and_two_honest_gaps
    self.assertEqual((sources[pid]['source'], sources[pid]['url']), ('BOSS直聘' if onboard else '', ''))
AssertionError: Tuples differ: ('BOSS直聘企业主页', 'https://www.zhipin.com/gongsi/job[31 chars]tml') != ('BOSS直聘', '')

First differing element 0:
'BOSS直聘企业主页'
'BOSS直聘'

+ ('BOSS直聘', '')
- ('BOSS直聘企业主页',
-  'https://www.zhipin.com/gongsi/job/83f87bf548c55a9e1n143ti-EFs~.html')

```

### test_paused_inputs_are_unbound

原测试将5家招聘仍视为无来源链接的暂停输入；本轮应显示真实BOSS企业主页来源，Sorftime11项冻结未变。

```text
FAIL: test_paused_inputs_are_unbound (test_module_catalog.ModuleCatalogTests.test_paused_inputs_are_unbound)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_module_catalog.py", line 121, in test_paused_inputs_are_unbound
    self.assertFalse(sources[pid]['来源URL'])
AssertionError: 'https://www.zhipin.com/gongsi/job/57325b9cf168bd441XB72d61.html' is not false

```

### test_manual_and_unbound_sources

词条/溯源旧断言仍要求部分招聘P号入口受限或来源为空；本轮5项在板且fresh，确切字段差异见原异常。

```text
FAIL: test_manual_and_unbound_sources (test_traceability_links.TraceabilityLinksTests.test_manual_and_unbound_sources) (pid=83)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_traceability_links.py", line 52, in test_manual_and_unbound_sources
    self.assertEqual(row['来源URL'], '')
AssertionError: 'https://www.zhipin.com/gongsi/job/57325b9cf168bd441XB72d61.html' != ''
- https://www.zhipin.com/gongsi/job/57325b9cf168bd441XB72d61.html



FAIL: test_manual_and_unbound_sources (test_traceability_links.TraceabilityLinksTests.test_manual_and_unbound_sources) (pid=266)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_traceability_links.py", line 52, in test_manual_and_unbound_sources
    self.assertEqual(row['来源URL'], '')
AssertionError: 'https://www.zhipin.com/gongsi/job/34da6104c55e0a5e1nZ_2t28EFM~.html' != ''
- https://www.zhipin.com/gongsi/job/34da6104c55e0a5e1nZ_2t28EFM~.html



FAIL: test_manual_and_unbound_sources (test_traceability_links.TraceabilityLinksTests.test_manual_and_unbound_sources) (pid=267)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_traceability_links.py", line 52, in test_manual_and_unbound_sources
    self.assertEqual(row['来源URL'], '')
AssertionError: 'https://www.zhipin.com/gongsi/job/f40b09065ed656f803Rz2NS7GQ~~.html' != ''
- https://www.zhipin.com/gongsi/job/f40b09065ed656f803Rz2NS7GQ~~.html



FAIL: test_manual_and_unbound_sources (test_traceability_links.TraceabilityLinksTests.test_manual_and_unbound_sources) (pid=268)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_traceability_links.py", line 52, in test_manual_and_unbound_sources
    self.assertEqual(row['来源URL'], '')
AssertionError: 'https://www.zhipin.com/gongsi/job/977b7d832716189d1nJ62Nm8GVM~.html' != ''
- https://www.zhipin.com/gongsi/job/977b7d832716189d1nJ62Nm8GVM~.html



FAIL: test_manual_and_unbound_sources (test_traceability_links.TraceabilityLinksTests.test_manual_and_unbound_sources) (pid=269)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_traceability_links.py", line 52, in test_manual_and_unbound_sources
    self.assertEqual(row['来源URL'], '')
AssertionError: 'https://www.zhipin.com/gongsi/job/83f87bf548c55a9e1n143ti-EFs~.html' != ''
- https://www.zhipin.com/gongsi/job/83f87bf548c55a9e1n143ti-EFs~.html


```

### test_D28_h_excludes_current_and_midrank_ties

虚构P1数列仍继承本次P1 future_period_date/retained门禁，实际null，旧期望50；需隔离治理夹具。

```text
FAIL: test_D28_h_excludes_current_and_midrank_ties (test_wave2_analytics.Wave2AnalyticsTests.test_D28_h_excludes_current_and_midrank_ties)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 258, in test_D28_h_excludes_current_and_midrank_ties
    m=self.history_fixture([1,2,2,4]*15+[2]);self.assertEqual(m['value'],50);self.assertEqual(m['sample_n'],60)
                                             ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
AssertionError: None != 50

```

### test_candidate_contract_and_all_27_cases

固定总数528；候选372。仅A11从182变26，其他分组基数逐组相同。

```text
FAIL: test_candidate_contract_and_all_27_cases (test_wave2_analytics.Wave2AnalyticsTests.test_candidate_contract_and_all_27_cases)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 81, in test_candidate_contract_and_all_27_cases
    self.assertEqual(len(self.a['metrics']),528)
AssertionError: 372 != 528

```

### test_four_counts_and_health_independent_sets

旧四基数128/90/82/82；本轮P267/P268已启用，实际128/92/84/84；受限集合仍34，不是数据丢失。

```text
FAIL: test_four_counts_and_health_independent_sets (test_wave2_analytics.Wave2AnalyticsTests.test_four_counts_and_health_independent_sets)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 86, in test_four_counts_and_health_independent_sets
    self.assertEqual(list(self.d['_snapshot']['counts'].values()),[128,90,82,82])
AssertionError: Lists differ: [128, 92, 84, 84] != [128, 90, 82, 82]

First differing element 1:
92
90

- [128, 92, 84, 84]
+ [128, 90, 82, 82]

```

### test_missing_governance_fallback_byte_equal_to_explicit_legacy

旧夹具只允许新增P83/P266/P269，实际还新增可靠P267/P268；同一测试另耦合12-18行业表与当前刷新表。

```text
FAIL: test_missing_governance_fallback_byte_equal_to_explicit_legacy (test_wave2_analytics.Wave2AnalyticsTests.test_missing_governance_fallback_byte_equal_to_explicit_legacy)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 280, in test_missing_governance_fallback_byte_equal_to_explicit_legacy
    self.assertEqual({p for p in a['DDATA'] if re.fullmatch(r'P\d+',p)} - set(old['DDATA']),
AssertionError: Items in the first set but not the second:
'P267'
'P268'

```

### test_p36_close_alignment_on_controlled_b

在当前治理快照中混入旧B，仍期待12-17；候选实际有效收盘为12-24，12-25非收盘点未误用。

```text
FAIL: test_p36_close_alignment_on_controlled_b (test_wave2_analytics.Wave2AnalyticsTests.test_p36_close_alignment_on_controlled_b)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 302, in test_p36_close_alignment_on_controlled_b
    self.assertEqual(m['as_of'],'2026-12-17')
AssertionError: None != '2026-12-17'

```

### test_retained_fresh_never_recomputed_or_ranked

把P31/P32/P39全部当作既有留值；P31/P32刷新后已恢复fresh，未重新构造retained前置。

```text
FAIL: test_retained_fresh_never_recomputed_or_ranked (test_wave2_analytics.Wave2AnalyticsTests.test_retained_fresh_never_recomputed_or_ranked)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_analytics.py", line 153, in test_retained_fresh_never_recomputed_or_ranked
    self.assertEqual(gov.assess_inputs([pid],self.reg,d['_freshness'],d['_snapshot'])['state'],'blocked')
AssertionError: 'pass' != 'blocked'
- pass
+ blocked


```

### test_D01_pmi

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D01_pmi (test_wave2_numeric.Wave2NumericTests.test_D01_pmi)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 52, in test_D01_pmi
    self.history('P1','数值',60,self.a,'A01');day,x=self.dated('P1','数值')[-1]
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A01.P1.H60

```

### test_D02_monthly_history

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D02_monthly_history (test_wave2_numeric.Wave2NumericTests.test_D02_monthly_history)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 57, in test_D02_monthly_history
    self.history(pid,field,60,self.b,'A02');day,x=self.dated(pid,field)[-1]
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A02.P5.H60

```

### test_D04_direction

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D04_direction (test_wave2_numeric.Wave2NumericTests.test_D04_direction)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 70, in test_D04_direction
    self.eq('A04.manufacturing',m-dec(self.raw['P7'][prior]['当月同比%']),self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A04.manufacturing

```

### test_D05_retail

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D05_retail (test_wave2_numeric.Wave2NumericTests.test_D05_retail)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 75, in test_D05_retail
    self.eq('A05.P69.yoy',(value(0)/value(-12)-1)*100,self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A05.P69.yoy

```

### test_D06_close_history

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D06_close_history (test_wave2_numeric.Wave2NumericTests.test_D06_close_history)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 79, in test_D06_close_history
    for p in ('P26','P27','P36'):self.history(p,'数值',252,self.b,'A06',close=True)
                                 ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A06.P26.H252

```

### test_D07_common_window

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D07_common_window (test_wave2_numeric.Wave2NumericTests.test_D07_common_window)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 88, in test_D07_common_window
    for pid in maps:self.eq(f'A07.{pid}.return20',(maps[pid][end]/maps[pid][start]-1)*100,self.b)
                    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A07.P21.return20

```

### test_D08_fx_product_identity

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D08_fx_product_identity (test_wave2_numeric.Wave2NumericTests.test_D08_fx_product_identity)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 97, in test_D08_fx_product_identity
    for name,value in expected.items():self.eq('A08.'+name+suffix,value,self.b)
                                       ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A08.start20

```

### test_D09_sample_volatility

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D09_sample_volatility (test_wave2_numeric.Wave2NumericTests.test_D09_sample_volatility)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 103, in test_D09_sample_volatility
    for name,value in [('sd20',short),('sd60',long),('ratio',short/long)]:self.eq(f'A09.{pid}.{name}',value,self.b)
                                                                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A09.P26.sd20

```

### test_D13_top30_quantiles

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D13_top30_quantiles (test_wave2_numeric.Wave2NumericTests.test_D13_top30_quantiles)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 138, in test_D13_top30_quantiles
    idx=(len(xs)-1)*q;lo=int(idx);expected=xs[lo]+(xs[min(lo+1,len(xs)-1)]-xs[lo])*(idx-lo);self.eq(f'A13.{pid}.{name}',expected)
                                                                                            ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A13.P66.q1

```

### test_D14_left_closed_bins

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D14_left_closed_bins (test_wave2_numeric.Wave2NumericTests.test_D14_left_closed_bins)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 148, in test_D14_left_closed_bins
    self.eq(f'A14.{pid}.band{i}.count',n);self.eq(f'A14.{pid}.band{i}.share',D(n)*100/len(xs))
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A14.P66.band0.count

```

### test_D22_announcement_window

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D22_announcement_window (test_wave2_numeric.Wave2NumericTests.test_D22_announcement_window)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 213, in test_D22_announcement_window
    self.eq('A22.count',len(seen),self.b)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A22.count

```

### test_D25_price_coverage_and_asin_overlap

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D25_price_coverage_and_asin_overlap (test_wave2_numeric.Wave2NumericTests.test_D25_price_coverage_and_asin_overlap)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 229, in test_D25_price_coverage_and_asin_overlap
    self.eq(f'A25.{p}.rows',len(raw));self.eq(f'A25.{p}.priced',priced);self.eq(f'A25.{p}.coverage',D(priced)*100/len(raw))
    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A25.P66.rows

```

### test_D26_bp_and_pp

历史算术oracle使用固定12-18日期/样本，却读取已刷新的源表及治理上下文，出现null或日期/样本差异；以下原异常逐项保留，原断言未改。

```text
FAIL: test_D26_bp_and_pp (test_wave2_numeric.Wave2NumericTests.test_D26_bp_and_pp)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 234, in test_D26_bp_and_pp
    values=self.dated('P38','数值');self.eq('A26.P38.pp',values[-1][1]-values[-2][1],self.b)
                                    ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A26.P38.pp

```

### test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence

31个固定过期ID中24个已因刷新变为合法值，7个仍阻断；最终还固定restricted_union=62，而新值34。

```text
FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.H60')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 52.5 is not None : A02.P5.H60


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.Z60')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.12052704723841112 is not None : A02.P5.Z60


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.seasonal_delta')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.1 is not None : A02.P5.seasonal_delta


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P5.seasonal_median')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0.7 is not None : A02.P5.seasonal_median


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.H60')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 85.0 is not None : A02.P6.H60


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.Z60')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 1.2131506037378097 is not None : A02.P6.Z60


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.seasonal_delta')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 7.5 is not None : A02.P6.seasonal_delta


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A02.P6.seasonal_median')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -2.2 is not None : A02.P6.seasonal_median


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.CN.change')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.3 is not None : A03.CN.change


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.CN.spread')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 4.7 is not None : A03.CN.spread


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.US.change')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 250, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertEqual(metric['quality_flag'], 'blocked', key)
AssertionError: 'insufficient' != 'blocked'
- insufficient
+ blocked
 : A03.US.change


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A03.US.spread')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -0.07 is not None : A03.US.spread


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.manufacturing')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 2.5 is not None : A04.manufacturing


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.retail')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: -2.8 is not None : A04.retail


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A04.spread')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 18.2 is not None : A04.spread


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A05.P69.three_month')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 2.067978843319171 is not None : A05.P69.three_month


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A05.P69.yoy')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 8.808147536471235 is not None : A05.P69.yoy


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P231.count')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P231.count


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P232.count')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 10 is not None : A22.P232.count


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P233.count')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P233.count


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P234.count')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 8 is not None : A22.P234.count


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A22.P81.count')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 0 is not None : A22.P81.count


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence) (metric='A26.P4.bp')
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 249, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.assertIsNone(metric['value'], key)
AssertionError: 5.0 is not None : A26.P4.bp


FAIL: test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence (test_wave2_numeric.Wave2NumericTests.test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence)
----------------------------------------------------------------------
Traceback (most recent call last):
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 252, in test_expired_20261226_metrics_are_null_blocked_and_have_no_evidence
    self.history('P13','数值',60,self.a,'A02')
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 47, in history
    self.eq(f'{case}.{pid}.H{n}',100*(sum(v<x for v in hist)+D('.5')*sum(v==x for v in hist))/n,a)
  File "C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w8\work\tests\test_wave2_numeric.py", line 39, in eq
    self.assertIsNotNone(m['value'],key)
AssertionError: unexpectedly None : A02.P13.H60

----------------------------------------------------------------------
Ran 338 tests in 35.415s

FAILED (failures=55, errors=3)
[对账] checked=24 series=3 rows=6 tops=1 freshness=3 errors=0 warn=0 -> exit=0
[对账] checked=26 series=3 rows=6 tops=1 freshness=3 errors=1 warn=1 -> exit=2
  [ERROR] P1 csv_pid_duplicate: expected='唯一活跃CSV' actual=['C:\\Users\\92145\\AppData\\Local\\Temp\\tmpbk_fvrkj\\CSV数据\\宏观数据-P001-重复.csv', 'C:\\Users\\92145\\AppData\\Local\\Temp\\tmpbk_fvrkj\\CSV数据\\宏观数据-P01-夹具.csv'] 同 P 号多活跃 CSV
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
[成功] collect_P02_a2  ok-2  (0.12s)
[成功] collect_P03_b1  ok-3  (0.12s)

```

## 七、保护、发行四态与交接

| 状态 | 本轮事实 |
|---|---|
| 本地active | 仍为Wave7 `20261226T074821Z-e49680f484aa`；入口SHA与执行前一致 |
| 本次候选 | Wave8 `20261226T105315Z-03f9992df93e`；数据验收通过，HTTP零请求门禁打回 |
| CloudBase发布 | 本轮未执行，因P2未清零禁止据本报告发布 |
| 线上独立验收 | 未执行，不能把本机测试写成线上通过 |

执行前后保护快照**716/716**文件SHA一致（包括业务源码、测试、HR原件、正式CSV及归档、投递原件、active入口），变更0。QA只新增本报告与qa_screens_w8证据，自己的执行副本/脚本留在QA工作目录；未执行Git、部署、在线BOSS抓取或_keys.py读取，未解冻Sorftime，零PDF/大ZIP。

未执行项：Firefox/WebKit、真实手机、整机断网、真实BOSS重采、源端事实重新核验、CloudBase发布和线上冒烟。平台挂牌重复项仍按原受控口径保留，不等同净招聘人数。

**交接结论：招聘与离线包可签收，整候选按本轮双入口零远程请求要求打回；先处理W8-01并复核，当前不要切换/发布。**


## 七、口径澄清与最终复核裁定

本节为后续正式裁定，优先于正文中澄清前的“打回/暂不发布”结论；原有实测、异常及分级记录全部保留，不作删除或覆盖。

**口径澄清：** 统筹确认，Wave 8-T 派单把“零远程请求”同时写到普通在线HTTP入口，是派单压缩措辞造成的口径笔误，并非用户seq3317新增要求，也不是产品回归。沿用已签收的Wave 6/7契约：`file://`、`about:srcdoc`、`offline:true`必须零远程/Amazon请求；普通在线HTTP允许既有Amazon缩略图，须惰性加载并具备失败占位回退。本次按澄清后的既有契约修正缺陷归类，不修改任何业务断言。

**现有证据复核：**

- `browser-results.json`记录普通HTTP共12次远程资源尝试、6个不同URL，全部属于`images-na.ssl-images-amazon.com`；逐URL与候选TOPS已有图片地址（HTML解码后）比对，额外URL为0。现有记录未见其他外部域名或额外跟踪请求。
- `60_toplist.js`在线分支为既有`img`，设`loading="lazy"`，`error`处理调用`thumbPlaceholder('无图')`替换图片。现有`false-offline-thumbnails-online-fallback`用例通过：模拟触发图片error后出现`.lthumb.lnoimg`占位；整批未捕获JS异常及控制台error均为0。该证明来自受控错误事件，不代表重新联网测试远端图片可用性。
- `offline-network-proof.json`真实file/`about:srcdoc`五页均为0远程请求、0Amazon请求、0控制台错误、0未捕获JS异常，离线契约完全满足。

**W8-01按既有契约关闭，不计入P2产品阻断，无需为本项修改产品代码。** 此前12次尝试仍按原事实保留；差异源于验收描述笔误，不是数据或产品错误。

**最终分级：P0=0、P1=0、P2=0、P3=1。** P3仍为W8-02旧测试夹具债（沿用W7-01），未关闭。原样Python回归仍为311/338，27个方法未通过且已逐项解释，0跳过；不得据本节改报为全量全绿。招聘1,935/月薪1,931、119+4+7分流、幂等5/5、四基数128/92/84/84、34受限/degraded及其他实测结论不变。

**最终正式签收：候选`20261226T105315Z-03f9992df93e`独立验收通过，放行由统筹按用户seq3317授权切换本地active，并进入受控CloudBase发布及发布后线上冒烟。** 本裁定仅完成本地独立签收，不代表已切换、已发布或线上验收通过；线上可访问性、五部门页、HR五卡及零未捕获JS报错仍须发布后实测。

本次只读取现有代码与证据并追加本节，未重跑338项Python、未重拍79张截图，未修改业务、CSV、tests或原件，未操作Git/active/CloudBase，未读取_keys.py、未重采BOSS、未导出PDF。
