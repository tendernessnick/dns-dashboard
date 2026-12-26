# Wave 4 独立验收报告

**结论：签收放行本地候选 `20261225T151932Z-2309c6593eb8`。三轮独立校验完成，剩余 P0=0、P1=0、P2=0、P3=0。**

Python **335 / 335（100%）**；全部浏览器脚本 **10 / 10（100%）**；第 10 脚本 **131 / 131（100%）**，其中 Wave 2 原 77 项及 Wave 3 新增 54 项全部通过。原有 42 个测试资产逐字节未变，12 条 LOCK 契约零放宽，O-04 两条原断言零修改。

本结论签收新候选的本地技术质量。候选数据门禁仍为 `degraded`，本地 active 保持 B `20261218T085513Z-bab092555f31`；本轮未切换入口或部署。评估日 12-25 与最新观测 12-18 的差距继续明确展示，验收通过不代表数据已刷新。

- 复验生成时间：`2026-12-25T23:44:26+08:00`；时区 Asia/Shanghai。
- 候选：`._pipeline/staging/20261225T151932Z-2309c6593eb8/`；有效输入：`._pipeline/baselines/20261225T151932Z-2309c6593eb8/input/`。
- 截图、PDF、实算 JSON、日志全部保存于本报告同级 `qa_screens_w4/`；独立重放目录 `C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w4\work`，未在真实归档运行周度脚本。
- `w3-` 检查 ID 和部分截图/JSON 文件名来自未修改的 Wave 3 测试，实测输入均为本轮 Wave 4 候选；交付 PDF 另命名为 `w4-print-*`。PDF 和截图由本轮重新生成，未用旧结果替代。

## 1. 三轮执行记录与通过率

| 轮次 | 实际范围 | 实测结果 | 主证据 |
| --- | --- | --- | --- |
| 第一轮 | 新隔离副本，全量 Python；全部 10 个 CJS；双 Schema、清单、媒体、离线对象审计 | Python 335/335；CJS 10/10；第 10 脚本 131/131；0 跳过、0 未捕获页面异常 | `logs/round1/`、`evidence/artifacts.json` |
| 第二轮 | 独立浏览器上下文重跑成本/封面 4 项、导航 40 项、全量打印 10 项及页面异常 1 项；另做 CSS 兜底/主题还原 20 组、高管简报打印 10 组、10 份 PDF 独立提色与视觉 | 专项 55/55；补充 20/20 与 10/10；9850 个全景打印文本 0 失败；6 个关键 PDF 点位与 30 个首中末文字样本全部过阈值 | `evidence/round2/`、`evidence/screen-restore/`、`evidence/pdf-independent-colors.json`、`visual/` |
| 第三轮 | 新进程重新全量 Python 与完整 131 浏览器项；重新检查原件、测试指纹、570 有效输入和入口 | Python 335/335；131/131；保护 1138/1138 未变；42/42 测试资产未变 | `logs/round3/`、`evidence/final-protection.json` |

各轮重跑结果分别报告，不把重复执行累计为更多独立用例。335 = 原有 271 + Wave 2 新增 62 + O-04 新增 2；131 = 原 77 + Wave 3 新增 54。第二轮补充审计不并入 131 分母。

| 验收层 | 通过 / 总数 | 失败 / 未执行 |
| --- | ---: | --- |
| Python 全量 | 335 / 335 | 0 / 0 |
| O-04 两条原断言 | 2 / 2 | 0 / 0 |
| G0a 原用例（含 16 次并发） | 3 / 3 | 0 / 0 |
| 浏览器脚本 | 10 / 10 | 0 / 0 |
| 原 Wave 2 浏览器断言 | 77 / 77 | 0 / 0 |
| Wave 3 浏览器断言 | 54 / 54 | 0 / 0 |
| 第 10 脚本总断言 | 131 / 131 | 0 / 0 |
| 单文件断网矩阵 | 40 / 40 | 0 / 0 |
| 导航几何矩阵 | 40 / 40 | 0 / 0 |
| 双皮肤全景打印组合 | 10 / 10 | 0 / 0 |
| CSS 单独兜底 / 打印后主题恢复 | 10 / 10、10 / 10 | 0 / 0 |
| 高管简报打印补充组合 | 10 / 10 | 0 / 0 |
| 外部 Draft 2020-12 Schema | 2 / 2 | 0 错误 |
| 清单对象摘要 / 本地媒体完整解码 | 43 / 43、36 / 36 | 0 / 0 |
| 普通版与离线版数据对象深等 | 5 / 5 | 0 / 0 |

逐浏览器脚本记录如下，耗时来自第一轮独立日志：

| 脚本 | 结果 | 秒 | 日志（相对报告目录） |
| --- | --- | ---: | --- |
| `verify_dashboard.cjs` | 通过，退出 0 | 17.55 | `qa_screens_w4/logs/round1/verify_dashboard/run.log` |
| `verify_department_dashboards.cjs` | 通过，退出 0 | 158.72 | `qa_screens_w4/logs/round1/verify_department_dashboards/run.log` |
| `verify_interaction_navigation.cjs` | 通过，退出 0 | 240.20 | `qa_screens_w4/logs/round1/verify_interaction_navigation/run.log` |
| `verify_media_fallback.cjs` | 通过，退出 0 | 3.70 | `qa_screens_w4/logs/round1/verify_media_fallback/run.log` |
| `verify_module_layout.cjs` | 通过，退出 0 | 50.89 | `qa_screens_w4/logs/round1/verify_module_layout/run.log` |
| `verify_p0_frontend_governance.cjs` | 通过，退出 0 | 21.05 | `qa_screens_w4/logs/round1/verify_p0_frontend_governance/run.log` |
| `verify_reading_details.cjs` | 通过，退出 0 | 107.98 | `qa_screens_w4/logs/round1/verify_reading_details/run.log` |
| `verify_stable_pagination.cjs` | 通过，退出 0 | 130.28 | `qa_screens_w4/logs/round1/verify_stable_pagination/run.log` |
| `verify_wave2_acceptance.cjs` | 通过，退出 0 | 216.14 | `qa_screens_w4/logs/round1/verify_wave2_acceptance/run.log` |
| `verify_workspace_design.cjs` | 通过，退出 0 | 137.05 | `qa_screens_w4/logs/round1/verify_workspace_design/run.log` |

## 2. BUG-W2-03：打印 SVG 与透明度问题关闭

**级别 P2，归前端，本轮关闭。** 保持 Wave 3 的严格算法与全部失败断言，普通文本最低 4.5:1、大字最低 3:1；不增加阈值容差，不剔除禁用控件，不忽略原失败图形。

算法读取实际计算样式，逐层合成文字、SVG `fill-opacity`、全部祖先 `opacity` 与纸面背景。SVG 末值徽标读取文字后的 sibling `rect.chiprect` 实际填色；留值徽标解析 `url(#pattern)` 后读取 pattern 的底层 rect；未把透明 SVG 一律当作白底。可见直接文本节点全扫，包含 `#deptLens`、`.lens-anchor-item`、研究速览、五强散点、成本分解、路线图、主题胶囊和 SLA。

| 页面 | 亮色文本数 | 暗色文本数 | 两皮肤最低对比度 | 亮 / 暗失败数 |
| --- | ---: | ---: | ---: | ---: |
| strategy | 2080 | 2080 | 4.9297:1 | 0 / 0 |
| marketing | 1074 | 1074 | 4.9297:1 | 0 / 0 |
| design | 554 | 554 | 4.9297:1 | 0 / 0 |
| product | 893 | 893 | 4.9297:1 | 0 / 0 |
| hr | 324 | 324 | 4.9297:1 | 0 / 0 |

十组共 **9850 个文本节点**（含 1094 个 SVG text），严格失败 **0**，最低 **4.9297:1**。禁用态节点仍纳入，最低 **7.4279:1**。本统计来自同一未改动的 `wave3_additional.cjs`；与前端自检节点数不同属于实测渲染上下文差异，未借用其分母。

纯 CSS 兜底另用 `addInitScript` 在测试上下文屏蔽 `matchMedia('print')` 的匹配及监听，不发送 beforeprint、afterprint 或业务打印事件，再启用浏览器 print 媒体；断言 `window.__dnsPrintPaper === false`、`data-print-paper` 未建立。十组 9784 个文本全部过阈值，证明无需 JS 重绘也有纸面配色。常规打印十组则确认 `data-theme` 保持原皮肤、`data-print-paper=true`，退出后背景、六项语义变量、SVG fill 颜色直方图与进入前深等。

高管简报另外五页×双皮肤重算 **672 个文本节点，10/10 通过，最低 4.9297:1**，补充覆盖全景模式未显示的成本说明区。没有把隐藏内容当作已扫描可见内容。

关闭定位（源码未在本轮修改）：`看板/渲染器/00_core.js:365–378`（纸面识别）、`08_appearance.js:80–121`（打印事件/还原）、`15_chart.js`（纸面色板、数值徽标/留值钩子）、`82_briefing.js:309–318、372`（五强纸面色板及透明度）、`看板/_components.css:3339–3358、3467–3504`（禁用 SLA、SVG 文本与纸面覆盖）。

### 2.1 PDF 独立提色与放大取证

导出五页×双皮肤 **10 份 A4 PDF，共 326 页**，每份首、中、末各抽一页，合计 **30 页亲视**；326 页全部提取文字检查水平边界，越界 0。PDF 是浏览器实际导出，取色不读取业务配色常量。

独立路径 A：PyMuPDF 从 PDF 矢量文本和填充路径提色，产品 255.3 徽标为白字 / `#232428`，**15.5029:1**；五强“安克”为 `#16171A` / `#F8F7F3`，**16.7195:1**，亮暗一致。

独立路径 B：读取 PDF text trace 的实际颜色和 opacity；复制 PDF 到内存，仅移除目标处文字，完整保留所有图形与 pattern；以 5 倍渲染后统计目标区域实际背景主色，重新合成前景并计算。留值斜纹使用此路径，避免把斜线的包围框误当成整块徽标底色。

| 页面 / 皮肤 / 页码 | PDF 文字色 | PDF 背景主色 | 独立栅格背景实算 | 文字 opacity |
| --- | --- | --- | ---: | ---: |
| product / light / 第 1 页 | #FFFFFF | #232428 | 15.5044:1 | 1 |
| strategy / light / 第 40 页 | #16171A | #F7F6F2 | 16.5747:1 | 1 |
| design / light / 第 16 页 | #8C4D08 | #FDF5E8 | 6.1008:1 | 1 |
| product / dark / 第 1 页 | #FFFFFF | #232428 | 15.5044:1 | 1 |
| strategy / dark / 第 40 页 | #16171A | #F7F6F2 | 16.5747:1 | 1 |
| design / dark / 第 16 页 | #8C4D08 | #FDF5E8 | 6.1008:1 | 1 |

第二路径背景读数受抗锯齿及色彩量化影响，五强背景主色为 `#F7F6F2`，因此约 16.5747:1；这与矢量填色路径 16.7195:1 分开记录。设计暗色第 16 页留值标记实测 **6.1008:1**，未使用会命中斜线的“最小 bbox 填色”判据。另从所有十份 PDF 的首中末各选一个普通文本样本，**30/30 达 4.5:1，最低 5.4184:1**。PDF 数值审计为上述 36 个点位，未宣称全 326 页所有像素对比度逐个验证；全景可见文本的全量阈值审计来自浏览器 print 媒体。

直接亲视的关键证据：

- `visual/pdf-product-detail-comparison.png`：产品两皮肤第 1 页末值徽标。
- `visual/pdf-strategy-detail-comparison.png`：战略两皮肤第 40 页五强标签与中位线文字。
- `visual/pdf-design-detail-comparison.png`：设计两皮肤第 16 页留值斜纹、末值与日期。
- `visual/pdf-sla-opacity-comparison.png`：两皮肤第 60 页禁用 SLA“源静默”胶囊。
- `visual/pdf-product-w3-vs-w4.png`、`pdf-strategy-w3-vs-w4.png`、`pdf-design-w3-vs-w4.png`：暗色旧缺陷与新候选的 PDF 局部并列。
- `visual/pdf-dark-product-p1-zoom.png`、`pdf-dark-strategy-p40-zoom.png`、`pdf-dark-design-p16-zoom.png`：额外 4 倍局部截图。

| PDF | 总页数 | 亲视样本页 | 全文水平越界 |
| --- | ---: | --- | ---: |
| `w4-print-dark-design.pdf` | 24 | 1, 13, 24 | 0 |
| `w4-print-dark-hr.pdf` | 14 | 1, 8, 14 | 0 |
| `w4-print-dark-marketing.pdf` | 35 | 1, 18, 35 | 0 |
| `w4-print-dark-product.pdf` | 30 | 1, 16, 30 | 0 |
| `w4-print-dark-strategy.pdf` | 60 | 1, 31, 60 | 0 |
| `w4-print-light-design.pdf` | 24 | 1, 13, 24 | 0 |
| `w4-print-light-hr.pdf` | 14 | 1, 8, 14 | 0 |
| `w4-print-light-marketing.pdf` | 35 | 1, 18, 35 | 0 |
| `w4-print-light-product.pdf` | 30 | 1, 16, 30 | 0 |
| `w4-print-light-strategy.pdf` | 60 | 1, 31, 60 | 0 |

## 3. BUG-W3-01：O-04 写入中断问题关闭

**级别 P2，归数据，本轮关闭。** 直接运行原 `tests/test_wave3_weekly_failure.py`，两条用例未改。首轮和第三轮全量各执行一次，均 2/2 通过。

| 故障场景 | 核验要求 | 实测 |
| --- | --- | --- |
| 权限拒绝 | 必须确实尝试一次 `open(...,'x')`，抛出 PermissionError，旧文件字节不变，无新文件，无“已生成”提示 | 通过 |
| 首次 write 完成后第二次 write 抛 OSError | 原异常显式传播，旧文件字节不变，无成功提示，正式命名半成品 `.md` 残留为 0 | 通过 |
| G0a 独占创建与同日后缀 | 同日冲突生成新后缀，不覆盖原核对单 | 通过 |
| G0a 超 12 份及 16 次并发 | 超额仅警告、无旧文件删除；16 个唯一文件名、内容完整、旧件不变 | 通过 |

测试源：`tests/test_wave3_weekly_failure.py:23、35`；G0a 位于 `tests/test_wave2_analytics.py` 的三个周度文件保护用例。关闭实现定位：`看板数据固化/采集脚本/生成_周度抽查.py:51–61、64–100、141–192`。本轮在隔离副本加载当前脚本，以 `TemporaryDirectory/fictional_archive` 为目标，使用虚构注册、溯源和旧人工证据；真实归档未读取、未写入。O-04 为可捕获写入异常/权限拒绝的故障注入结果，不包含强杀进程或真实断电。

## 4. 原关闭缺陷与全部断言防退化

**BUG-W2-01 保持关闭。** 战略、产品 `MOVE.P36.close` 仍为 blocked/null，`computeCostLens()` 仅 P26/P21，成本简报有独立 P36 超期说明，封面仅两项，不出现原始 `87.47 / 12-18 / -0.05%` 或“原油报价回落”。受控 B 由 B 输入及评估上下文生成的分析夹具回放，并非手写“通过”指标：`87.52 / 2026-12-17 / +1.26%`、四个 BUTTON 成本格的 DIALOG/:modal、Tab/Shift+Tab/Esc、归焦点与 PSEL 不变均过。

**BUG-W2-02 保持关闭。** 五页×双皮肤×320/390/768/1440 导航 **40/40**，320px 保持 3+2，五字标签完整、文字边界不交叠、控件高≥44px、整页不横溢。390/768/1440 零退化；桌面原高度保留，44px 门槛按原断言应用于 320px。已亲视五份 `visual/nav-320-*-comparison.png`，覆盖全部十张 320px 普通页截图；单文件 40 组独立执行，未以普通页结果代替。

原 77 项还覆盖：P39/P37/P31/P32 禁入异动榜；P31/P32 分列；无证据时空态；短引用仅 evidence_index 解析；四家缺口关闭象限；18 个规划原件/16 个唯一身份及隐藏页签展开；5 张暂停卡；快筛再点清空、NEWS 载荷不变；同视口槽高变化≤1px；五页 #deptLens 可见且 `.workspace-metric` 为 3；旧包缺扩展优雅回退。主题快筛实测高度：初始 654px、过滤 654px、清空 654px。

矩阵仍为全库 **128 格，B 锁定 31，新候选锁定 38**。Python 中 P49 98%/101% 不归一化、P205 双 16.97% 独立、留值重算、错版/空证据/冻结伪装/重复/缺依赖等反例、cross_check 导入零 mkdir、缺治理模块旧载荷字节一致均继续通过。

原 12 条契约原文保留如下；本轮没有修改测试资产或迁移其验收门槛：

| 编号 | 不可削弱的结果语义 | 原允许变化 | 原必须验证 |
| --- | --- | --- | --- |
| LOCK-01 | `DDATA._snapshot`、`DDATA._freshness[P]`、`TOPS[P].sample_stats` 的字段/类型/含义及原数据可复现 | 仅增加版本化 `_analytics`；没有扩展的旧包可读 | 旧字段逐值深比较；解析器、普通页与单文件三处一致 |
| LOCK-02 | 留值不伪造fresh、不假绿、不入当前排名/预警/合成评分 | 增加端点样式、健康条、解释抽屉 | 13留值全覆盖，单列fresh+retained的P31/P32；原留值状态字节语义保持 |
| LOCK-03 | unknown不冒充健康；冻结16键不接入、不访问 | 中性灰格、折叠/路线图说明 | 当前排名/预警对unknown fail closed；冻结请求/读取/导入/按钮/来源/rows均为零 |
| LOCK-04 | `const DDATA` 与现有解析/单文件注入兼容，五页共享一次数据、唯一iframe、无postMessage | 新扩展内嵌、声明式注册 | 无扩展包回退、刷新/前后退/未知路由、无外置脚本、离线媒体及数据等价 |
| LOCK-05 | 104已建+16规划定义不丢失；各页原模块身份和来源范围完整 | planned大卡可改成折叠行/路线图面板；非业务wrapper不新增data-mid | 每页原refs逐一匹配、展开标题可读、搜索/附录回跳先展开；不重复DOM/编号 |
| LOCK-06 | 规划仍为规划：预留P不进入注册/PROV/DDATA或数值图表 | 压缩布局/文字层级，不要求保留旧大框高度 | no-data/no-source/no-green及用途/候选字段/使用边界继续严格检验 |
| LOCK-07 | 三类覆盖统计分母真实，搜索不改业务载荷和全量身份 | 导读带可单独增加，不强行占用`.workspace-metric`旧三类对象 | 新增三节点/标签唯一性；旧三类统计与PAGE_INFO相符，业务导读另行对账 |
| LOCK-08 | 分页不造条目、不用内部纵滚掩盖，翻页/过滤不挤动上下游 | 页容量随设备与字号调整，CSS保留槽可换实现 | 0/1/N/末页、空筛、重挂、晚到图片、公司隐藏恢复；同场景误差<=1px |
| LOCK-09 | 详情可用、原值/完整日期/单位准确、关闭可达并归焦点 | 可收窄右抽屉、改动效；非模态须另签契约 | 会签前保留DIALOG/:modal/Tab陷阱/Esc与三种关闭路径；宽表内部横滚 |
| LOCK-10 | 预测/百分数/累计量不可伪装可比涨跌；榜单不是销量 | 分位、原值散点、同期间视图 | 原沙盘口径锁继续在；新视图独立校验报告期/单位/有效样本/资格 |
| LOCK-11 | 财务归母净利占营收比不冒充毛利率/合并净利润率；P49不归一化 | 增加清晰标签、按期切换、并列诊断 | 亏损/跨零/缺季不补；P49两季98%/101%及原列原值保持 |
| LOCK-12 | 构建/对账失败不覆盖旧完整包，门禁0/1/2、70序列及5%丢失、观测日不倒退 | 新派生注册、周度脚本只报警/防覆写 | 原有事务/回滚与独立对账回归；不运行真实清理/采集验证失败路径 |

## 5. 离线、构建产物与保护边界

断网矩阵通过 Chromium `offline:true` 加 HTTP(S) 路由 abort，真实 `file://` 打开候选单文件并切换五页，两皮肤四宽度 **40/40**，40 张截图在 `offline/`。旧 Amazon 缩略图仍会尝试加载 10 个唯一 URL，但被离线/拦截阻止，未发出外部请求；本地 36 张媒体完整解码，标题与价格仍可读。这是保留的远程缩略图限制，不作为本轮新增缺陷，也未绕过断网。

| 检查 | 独立实测 |
| --- | --- |
| dashboard-analytics.v1 + release-manifest.v1 外部 Draft 2020-12 | 各 0 错误 |
| 四计数 | 128 / 87 / 79 / 79 |
| 分析对象 | 528 指标 / 353 证据；当前版本及构建绑定通过 |
| 清单摘要 | 43/43 一致 |
| 本地媒体 | 36/36 JPEG 实际完整解码 |
| 单文件 | 五部门、数据仅嵌一次 `_analytics`；按实际媒体字节摘要统一引用后 DDATA、NEWS、TOPS、REVIEWS、CAL 5/5 深等 |
| 有效输入 | 570/570 与隔离副本一致 |
| 自建保护范围 | 1138/1138 原文件摘要保持；包含业务源码、输入、42 测试资产、B、两个旧候选、新候选及入口 |
| 入口 | 仍 B `20261218T085513Z-bab092555f31` |

数据质量按候选评估日保持 degraded：20 留值、2 未知、16 冻结，并集 38。P43/P95 数据告警继续保留，不与对账错误/警告混为一谈。后端本轮两轮构建及各 8282 项对账、5984 项构建保护摘要见后端自检交付；这些构建期统计未并入本轮独立1138分母。本轮未重建、未采集或放宽时效规则。

## 6. 剩余缺陷、未执行项与放行边界

| 等级 | 剩余数量 | 结论 |
| --- | ---: | --- |
| P0 | 0 | 无阻断缺陷 |
| P1 | 0 | BUG-W2-01 保持关闭 |
| P2 | 0 | BUG-W2-02 保持关闭；BUG-W2-03 与 BUG-W3-01 本轮关闭 |
| P3 | 0 | 未发现新增缺陷 |

未执行且不计通过：Firefox/WebKit/实机移动端；实物打印和打印机驱动色彩差异；真实 ACL 变更、强杀进程及断电；线上独立验收、入口切换、Git 与 CloudBase 操作。326 页 PDF 全页文字水平边界已自动检查，视觉为30页首中末与重点局部，未宣称逐页人工通读全部326页。所有规定的本地验收项目均已执行。

**最终签收：允许团队把本轮候选作为后续本地入口处理的已验收候选。** 当前没有执行切换，本结论不改变数据降级状态，也不构成线上部署结果。若改动业务源码、测试门槛、数据快照或重新构建，应按新 build_id 重新验收。

## 7. 交付与复跑

本轮共享区仅新增本报告、`qa_screens_w4/` 证据及三个 Wave4_QA ZIP；业务代码、全部既有测试、旧报告和候选未改。自身工作目录内新增审计辅助脚本，用于跑现有断言、PDF独立提色、汇总和保护校验。

- `Wave4_QA_tests.zip`：全部 42 个原测试资产及本轮独立辅助脚本/执行摘要。
- `Wave4_QA_evidence_excerpt.zip`：本报告、截图、JSON 与日志，不含 PDF。
- `Wave4_QA_print_PDF.zip`：十份 A4 PDF。
- 证据摘要索引：`qa_screens_w4/SHA256.json`；每一项可与实际字节复核。

在已建立隔离副本后复跑（PowerShell，不能把 WORK 改成真实项目）：

```powershell
$qa = 'C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w4'
$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONPATH = "$qa\work"
$env:DNS_BOARD_DIR = "$qa\work\candidate"
$env:DNS_QA_LEGACY_DIR = 'E:\个人资料\工作实习相关\2026-2027深圳和宏\数据看板构建\发布产物\releases\20261218T085513Z-bab092555f31'
$env:DNS_PLAYWRIGHT_MODULE = 'C:\Users\92145\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\playwright'
$env:DNS_BROWSER_EXECUTABLE = 'C:\Users\92145\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe'
$env:DNS_WAVE2_OUTPUT = "$qa\manual-browser"
Set-Location "$qa\work"
python -B -m unittest discover -s tests -p 'test_*.py' -v
node tests/verify_wave2_acceptance.cjs
```

Python 3.12.12/unittest、Node v24.19.0、Playwright 1.62.1 和显式 Chromium 156.0.8078.4 为本轮执行组合；外部 Schema 用已有 `C:/Python314/python.exe` 的 jsonschema，PDF 用已有 PyMuPDF，无安装或升级依赖。逐方法及逐检查结果保存在日志和 JSON，不把语法通过当成行为通过。
