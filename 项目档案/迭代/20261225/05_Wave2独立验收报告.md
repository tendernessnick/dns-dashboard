# Wave 2 独立验收报告

**Python 通过333 / 失败0 / 错误0 / 跳过0；既有浏览器脚本通过9/9；含新增脚本总通过9/10。新增CJS检查通过73 / 失败4 / 跳过0，共77项。产品缺陷：P0=0、P1=1、P2=2、P3=0。结论：打回，不放行。**

真实阶段：本轮本地独立验收已出结论，**未通过独立验收，尚未上线**。失败的4项检查去重后是3项产品缺陷；两种皮肤下的320px失败属于同一缺陷。既有用例全绿不抵消新增失败。

## 1. 对象、边界及三轮记录

- 唯一候选：`20261225T094040Z-b7f8a3daa39d`，输入评估日2026-12-25，最新观测2026-12-18。
- 候选入口：`._pipeline/staging/20261225T094040Z-b7f8a3daa39d/`；有效输入：`._pipeline/baselines/20261225T094040Z-b7f8a3daa39d/input/`。
- 对照B：`20261218T085513Z-bab092555f31`。回退测试采用**新UI+旧B data.js**，B分析上下文用于验证合格时四成本格与31格锁定，未切换真实入口。
- 全部执行在不含密钥、冻结目录、真实抽查归档的隔离副本；Python主/子进程设审计守卫，拒绝真实项目写入和网络连接。新浏览器上下文`offline=true`并拦截HTTP(S)。既有浏览器脚本含本机HTTP夹具。
- 初轮979份保护文件仅出现1项授权测试更新，其余978/978未变；最终1004/1004份摘要一致。保护清单仅覆盖已复制允许范围，不宣称扫描了冻结目录或密钥。
- 仅落盘测试、QA报告、截图和证据；未改业务代码、真实归档、CSV、候选包、Git或CloudBase。

| 轮次 | 已执行内容 | 结果与纠正 |
| --- | --- | --- |
| 第一轮：基线与负例 | 271既有Python+首批30新增，9既有CJS | Python301/301；浏览器8/9。一个旧定位器因新增导读与旧横幅都有入口而严格匹配失败，属于测试维护问题 |
| 第二轮：独立数值及视觉 | 新增扩至62；双皮肤×四宽×五页断网截图；成本、原件、快筛、旧包；打印 | 发现P36阻断后回退原点、320px导航；周度主流程虚构CSV少“状态”列的夹具错误已修，未计产品缺陷；打印发现暗色低对比 |
| 第三轮：最终回归与证据复核 | 从最终tests重新准备干净副本；333 Python、9既有CJS全跑；新增77检查；双Schema/清单/媒体/保护摘要；打印负例 | Python333/333，既有CJS9/9；新增73/77，4失败稳定复现。没有放宽既有断言或改业务代码凑通过 |

第三轮完整运行器Python真实退出码为0，见[日志](qa_evidence/python/run.log)。个别PowerShell重定向会把stderr显示为命令错误，因此最终计数依据结构化进程退出码和unittest结果，不依据外层shell猜测。

## 2. 新增断言与既有契约保护

新增Python **62方法=35治理/安全/兼容方法+27独立数值方法**。独立期望仅以原CSV、标准库Decimal/statistics和签发口径运算；不复用衍生引擎业务函数生成期望。引擎/生成器只提供被测输出。

| 编号 | 场景 | 前置 | 步骤 | 预期结果 |
| --- | --- | --- | --- | --- |
| W2-P01 | 证据反例 | 候选深拷贝 | 依次置空/重复/失效引用及缺依赖 | 治理拒绝且返回非空错误 |
| W2-P02 | 版本与元数据 | 候选深拷贝 | 改版/血缘/ID/日期/非有限值 | 拒绝错版、未来信息、NaN及错ID |
| W2-P03 | 冻结伪装 | 16冻结键虚构状态 | 逐项伪装fresh+pass后判断 | 16/16仍onboarding_not_approved |
| W2-P04 | 留值重算 | P31/P32/P39 retained=true | 保留fresh并重放引擎 | 当前派生null，不入异动榜 |
| W2-P05 | 独立数值 | 受控CSV与B上下文 | Decimal/statistics独立复算A01~A27 | 27主场景与签发值一致；误差≤1e-6 |
| W2-P06 | 三项重点口径 | P49/P36/P205 | 核原行、日期、列和公式 | 98/101不归一化；87.52/+1.26%同日；两个16.97%独立 |
| W2-P07 | 四家缺口 | 删一家公司内存表 | 重算同期间矩阵 | comparable=false，缺值不补五家 |
| W2-P08 | 短证据 | E.n构建内引用 | 用索引解析并制造未解析编号 | 只经evidence_index解析，不拆编号猜来源 |
| W2-P09 | 周度安全 | 虚构临时≥13旧件 | main/同日3次/并发16次 | 旧文件不删不覆盖，独占唯一命名 |
| W2-P10 | 零导入副作用与回退 | mock mkdir与缺治理目录 | 导入cross_check；write=False生成 | 0 mkdir/makedirs；旧483695 B一致 |
| W2-U01 | 榜单与空态 | 候选五页 | 查P39/P37/P31/P32、移除证据 | 非法输入不入榜；无证据有空态 |
| W2-U02 | 原件与暂停 | 五页全景 | 搜索展开18规划与5暂停卡 | 16唯一身份保持，隐藏面板先展开 |
| W2-U03 | 成本模态 | B四成本格 | Tab/Shift+Tab/Esc及焦点检查 | 原生modal、焦点陷阱、归触发点、PSEL不变 |
| W2-U04 | 主题与统计 | 同视口同字号 | 快筛再点击清空，量槽高 | 漂移≤1px，原NEWS不变；五页精确3指标 |
| W2-U05 | 矩阵和离线 | B/候选、file://断网 | 128格逐状态计数；40组合截图 | B31锁定、候选38锁定；核心入口可用 |
| W2-U06 | 打印和对比度 | 双皮肤print媒体 | 10PDF、文本框、30页亲视、亮度计算 | 左右不裁；普通字≥4.5:1，大字≥3:1 |

修改清单：

- `tests/test_wave2_analytics.py`（新增，35方法）。
- `tests/test_wave2_numeric.py`（新增，27方法）。
- `tests/verify_wave2_acceptance.cjs`（新增，77项实际检查，循环展开后计数）。
- `tests/prepare_wave2_qa.py`、`tests/wave2_audit_guard.py`（新增，复跑隔离准备与守卫）。
- `tests/verify_p0_frontend_governance.cjs:149`（仅1行选择器）：从`[data-open-degraded]`限定到`.snapshot-degraded-banner [data-open-degraded]`。仍点击原页头横幅并保留所有原断言；不使用`.first()`掩盖重复命中。

既有12条契约维持原强度：三项P0对象、P49绑定与份额原值、季度125天SLA、P40双源1.5%阈值、冻结门禁、真实样本/条数、原生模态与PSEL、同窗/单位、规划身份、三类工作台统计、1px分页几何等均未放宽。32个其余既有测试文件未改。前后摘要见[test-changes.json](qa_evidence/test-changes.json)。

**31与38的时间边界**：B评估日12-18为13留值+2未知+16冻结=31；候选12-25为20留值+2未知+16冻结=38。两者各有独立精确断言；不能把候选新增7项超期改为健康来满足旧日期的31。四计数仍128/87/79/79。

**四成本格的时间边界**：B合格上下文四格均通过原生模态键盘检查；当前候选因时效与证据资格不同，实际3格为1按钮+2明确战略页链接，其中P36本不应出现在当前成本简报，已作为P1失败，未把“能点击”当成“资格正确”。

## 3. 最终执行统计

| 层级 | 通过/总数 | 失败 | 跳过 | 说明 |
| --- | ---: | ---: | ---: | --- |
| Python既有 | 271/271 | 0 | 0 | 原24文件完整discover |
| Python新增 | 62/62 | 0 | 0 | 35+27，独立数值与反例 |
| Python合计 | 333/333（100%） | 0 | 0 | 第三轮真实退出码0 |
| 既有浏览器脚本 | 9/9（100%） | 0 | 0 | 旧P0定位维护后重跑 |
| 新增浏览器检查 | 73/77（94.81%） | 4 | 0 | 3个产品缺陷，其中导航双皮肤重复失败 |
| 全部浏览器脚本 | 9/10（90%） | 1 | 0 | 新增CJS正确以非零退出暴露缺陷 |
| 单文件断网入口组合 | 40/40 | 0 | 0 | 五页×双皮肤×320/390/768/1440；入口/导读/宽度检查，非完整视觉签收 |
| 外部Schema | 2/2 | 0 | 0 | dashboard-analytics.v1、release-manifest.v1，Draft2020-12 |
| 候选清单摘要 | 43/43 | 0 | 0 | 独立SHA-256 |
| 本地媒体解码 | 36/36 | 0 | 0 | Pillow实际解码 |

浏览器9脚本明细：

| 脚本 | 第三轮结果 |
| --- | --- |
| `verify_dashboard.cjs` | 通过；25.78秒；[日志](qa_evidence/verify_dashboard/run.log) |
| `verify_department_dashboards.cjs` | 通过；202.48秒；[日志](qa_evidence/verify_department_dashboards/run.log) |
| `verify_interaction_navigation.cjs` | 通过；302.56秒；[日志](qa_evidence/verify_interaction_navigation/run.log) |
| `verify_media_fallback.cjs` | 通过；3.09秒；[日志](qa_evidence/verify_media_fallback/run.log) |
| `verify_module_layout.cjs` | 通过；53.31秒；[日志](qa_evidence/verify_module_layout/run.log) |
| `verify_p0_frontend_governance.cjs` | 通过；30.14秒；[日志](qa_evidence/verify_p0_frontend_governance/run.log) |
| `verify_reading_details.cjs` | 通过；180.08秒；[日志](qa_evidence/verify_reading_details/run.log) |
| `verify_stable_pagination.cjs` | 通过；197.50秒；[日志](qa_evidence/verify_stable_pagination/run.log) |
| `verify_workspace_design.cjs` | 通过；159.14秒；[日志](qa_evidence/verify_workspace_design/run.log) |

528条指标、353条证据的候选治理与配置绑定通过。独立解码离线包，媒体以内容摘要规范化后，`DDATA/NEWS/TOPS/REVIEWS/CAL`五对象逐值等价，五部门共享数据仅定义一次。两份外部Schema与43个清单摘要通过不代表前端消费资格无误，P1正发生于消费层回退。

## 4. 产品缺陷

### BUG-W2-01：已阻断P36收盘指标被当前成本简报回退为实时点

- **级别：P1；归属：AI前端设计工程师；状态：已复现，前端确认，未修复。**
- **复现步骤**：file://打开候选`product.html`或`index.html`，进入高管简报。比较`DDATA._analytics.metrics['MOVE.P36.close']`与`DNSStudio.computeCostLens()`中的P36。
- **期望结果**：新分析包已声明该指标且值被阻断时，当前成本简报不回退原始行自行计算涨跌；如保留历史诊断，独立说明原因。只有整个旧扩展缺失或指标未配置，才按契约决定兼容回退。
- **实际结果**：签发指标`quality_flag=blocked/value=null/evidence_refs=[]`，缺口为“P36 最后合格报价超期”；UI仍返回`87.47 / 2026-12-18 / -0.0548446069%`，并提示“原油报价回落”。
- **精确定位**：`看板/渲染器/82_briefing.js:714`至728的`else moveM=null`与原始行回退。`88_present.js:307`复用该函数，影响面延伸至演示封面（调用关系已核，未将该页面另计一次独立复现）。
- **环境**：候选build `20261225T094040Z-b7f8a3daa39d`，Chromium，Windows，file://断网，1440×1000。
- **证据**：[状态JSON](qa_screens/P36-blocked-close.json)、[产品简报截图](qa_screens/P36-blocked-close.png)、新增失败`P36-blocked-close-no-raw-fallback`。
- **建议**：区分指标未配置与指标已声明但blocked/insufficient/null；后者停止当前输出。勿删除旧数据或放宽Python资格。B的12-17收盘87.52/+1.26%断言继续保留。

### BUG-W2-02：320px五部门导航标签互相重叠

- **级别：P2；归属：AI前端设计工程师；状态：已复现，前端确认，未修复。**
- **复现步骤**：file://打开候选单文件战略页，将视口设为320×1000，分别选择Warm Stone/Obsidian，观察顶部五部门链接。
- **期望结果**：完整标签在其点击区域内可读，文字不覆盖相邻部门，触控高度维持44px要求。
- **实际结果**：每格宽50.796875px，文字宽59.40625px；首格文字左溢4.296875px、右溢4.3125px，相邻文字区域交叠约6.6px。390/768/1440未复现该标签溢出。整页scrollWidth未超限，不能因此误判视觉通过。
- **精确定位**：`看板/_editorial.css:1611`五列网格及1618的窄格，叠加`1775`的12px/word-break:keep-all。
- **环境**：同候选、file://断网、320×1000、双皮肤；五部门共用顶部导航。
- **证据**：[亮色320](qa_screens/light-320-strategy.png)、[暗色320](qa_screens/dark-320-strategy.png)，失败`nav-label-fit-light-320`与`nav-label-fit-dark-320`。
- **建议**：≤360px改为可横滑完整标签或3+2网格，保留完整文案与触控高度，不压小字号/截断掩盖问题。

### BUG-W2-03：暗色打印保留深底，文字切深色后对比度不合格

- **级别：P2；归属：AI前端设计工程师；状态：已独立复现，未修复；本报告直接交接归属，尚无该项实现方确认。**
- **复现步骤**：打开候选战略页，切Obsidian；进入打印预览或print媒体，启用打印背景。导读锚点与研究速览仍为深底。五页双皮肤各输出A4 PDF对照。
- **期望结果**：打印配色一致且可读，普通文本≥4.5:1；深色屏幕主题不产生近黑字/近黑底。
- **实际结果**：打印普通字变成`rgb(18,19,21)`，`.lens-anchor-item`保留`rgb(22,24,30)`底色；“美国制造业景气”等文字对比仅**1.04764:1**。战略导读26项文本中12项低于其要求；另有暗色强调字在白底上仅3.58739:1。亮色打印同样26项最低5.41850:1通过。五页暗色PDF亲视均见深底低可读区域。
- **精确定位**：`看板/_editorial.css:1799`打印变量覆盖未重置`--bg-inset`（暗色定义149行为#16181e）及相关强调色；`看板/_components.css:2127`锚点继续使用该底色，2161正文使用打印后的深色字。3224打印规则只把外层dept-lens置白，未覆盖内部锚点。
- **环境**：同候选，Chromium print媒体/A4/printBackground=true，Obsidian。
- **证据**：[暗色打印对比JSON](qa_screens/contrast-print-dark.json)、[打印截图](qa_screens/print-dark-contrast.png)、[双皮肤战略PDF对照](qa_screens/print-contact-strategy.jpg)、[市场页对照](qa_screens/print-contact-marketing.jpg)，失败`print-lens-text-contrast-dark`。
- **建议**：打印时完整覆盖背景/前景/强调色变量或为全部打印卡片规定一致纸面配色；保留对比度实算，修后回归五页双皮肤。

## 5. 截图、打印与兼容性实测范围

- 截图位于`优化实施_20261225/qa_screens/`，文件规则`light|dark-320|390|768|1440-strategy|marketing|design|product|hr.png`，共40张入口图；8张contact图已逐张亲视。截图是1000px高首屏，长页面功能另由滚动/详情/分页脚本回归，不宣称每个长页面像素均亲视。
- 320px存在BUG-W2-02；390/768/1440在本轮所视首屏未见同类标签重叠。个别入口截图含正常切页提示，不将提示遮挡区域当成已检查完整文字。
- 屏幕导读26项文本，Warm Stone最低5.31784:1、Obsidian最低4.94614:1；仅该抽样区域，不代表全站控件/hover/焦点全通过。暗色打印另有确定失败。
- 10份双皮肤五页A4 PDF存[qa_evidence/print](qa_evidence/print/)。战略60、市场35、设计24、产品30、人力14页，每皮肤共163页，合计326页。所有文本框左右边界自动检查未发现超出纸张；每份首/中/末30页已亲视，非326页逐页人工签收。
- `print-contact-{strategy,marketing,design,product,hr}.jpg`为30页抽样对照。原生打印预览首屏另已亲视，见[native-print-preview.png](qa_screens/native-print-preview.png)；默认WPS虚拟打印机67页与无页眉A4导出的60页设置不同，不比较页数判缺陷。没有点击真实打印。
- file://断网仍能进入五部门并使用核心功能。历史Amazon远程缩略图有残余外图请求，已拦截并显示诚实回退；不把外图不可用记作新增数据缺陷，也不声称所有外部图片已内嵌。
- 本轮使用Chromium。未执行Firefox/WebKit/真实手机浏览器；不能用四种桌面宽度代替真实跨浏览器验收。



| 打印范围 | Warm Stone PDF | Obsidian PDF |
| --- | --- | --- |
| 战略 | [亮色](qa_evidence/print/light-strategy.pdf) | [暗色](qa_evidence/print/dark-strategy.pdf) |
| 市场 | [亮色](qa_evidence/print/light-marketing.pdf) | [暗色](qa_evidence/print/dark-marketing.pdf) |
| 设计 | [亮色](qa_evidence/print/light-design.pdf) | [暗色](qa_evidence/print/dark-design.pdf) |
| 产品 | [亮色](qa_evidence/print/light-product.pdf) | [暗色](qa_evidence/print/dark-product.pdf) |
| 人力 | [亮色](qa_evidence/print/light-hr.pdf) | [暗色](qa_evidence/print/dark-hr.pdf) |

## 6. 78项矩阵逐项状态

矩阵状态按原编号保留，不把“执行了某个主场景”扩写成全部负例已覆盖。数值主场景27/27已完成；边界组合、文字攻击面等的剩余范围如下。状态统计：失败6项、未执行1项、通过59项、部分覆盖12项。矩阵不是77项CJS检查的分母，也不能和333方法相加算通过率。

| 编号 | 本轮状态 | 证据/覆盖边界 |
| --- | --- | --- |
| S-01 | 通过 | 缺治理时483,695 B逐字节回退；同B上下文数据字段保持；新构建时钟差异单列 |
| S-02 | 通过 | 旧data.js + 新五页均DNSAnalytics不可用、导读可见、异动空态、零异常 |
| S-03 | 通过 | 空数组/null/空串/未解析/重复/缺依赖均拒绝；浏览器空证据显示空态 |
| S-04 | 部分覆盖 | 全部留值当前异动被排除；未对所有预警/演示动作逐一做依赖枚举 |
| S-05 | 通过 | fresh+retained的P31/P32/P39仍阻断，重算值为空且不入榜 |
| S-06 | 通过 | P43/P95 unknown在资格与集合摘要中被阻断；不计健康输入 |
| S-07 | 通过 | 16冻结键fresh+pass伪装参数化拒绝；冻结真实目录和密钥不进入复制范围 |
| S-08 | 失败 | BUG-W2-01：P36指标已blocked，成本简报仍回退实时原点自算 |
| S-09 | 通过 | A24/A27保持诊断；诊断不进入movers；空值必须有data_gaps |
| S-10 | 通过 | 既有P0受限/健康分层及not_checked标签回归；不改核验枚举 |
| S-11 | 通过 | 128/87/16固定集合；候选20留值+2未知+16冻结去重=38 |
| S-12 | 通过 | 独立集合并集与health_summary相等；不以页面分类函数作唯一oracle |
| S-13 | 通过 | P0脚本离线包+90天仍锚定2026-12-25，未改写快照 |
| S-14 | 通过 | 新验收上下文offline=true且HTTP(S)拦截；残余外图单列；无浏览器实时数据采集 |
| S-15 | 通过 | 初始979文件仅1项授权测试更新，其余978未变；最终1004/1004摘要一致 |
| S-16 | 通过 | P46/P48/P49=125天，P40 1.5%既有契约未改，全量回归通过 |
| S-17 | 部分覆盖 | 既有恶意标题/非法URL/转义回归通过；未对所有新增事件与导读逐字段注入 |
| S-18 | 通过 | 528指标治理校验和外部Draft2020-12 Schema均零错误；错版/NaN/错ID反例拒绝 |
| D-01 | 通过 | test_wave2_numeric.py 对应D01独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-02 | 通过 | test_wave2_numeric.py 对应D02独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-03 | 通过 | test_wave2_numeric.py 对应D03独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-04 | 通过 | test_wave2_numeric.py 对应D04独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-05 | 通过 | test_wave2_numeric.py 对应D05独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-06 | 通过 | test_wave2_numeric.py 对应D06独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-07 | 通过 | test_wave2_numeric.py 对应D07独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-08 | 通过 | test_wave2_numeric.py 对应D08独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-09 | 通过 | test_wave2_numeric.py 对应D09独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-10 | 通过 | test_wave2_numeric.py 对应D10独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-11 | 通过 | test_wave2_numeric.py 对应D11独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-12 | 通过 | test_wave2_numeric.py 对应D12独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-13 | 通过 | test_wave2_numeric.py 对应D13独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-14 | 部分覆盖 | 真实两榜全部分箱与分母独立复算通过；六个精确阈值的全套人工边界组合未逐一注入 |
| D-15 | 通过 | test_wave2_numeric.py 对应D15独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-16 | 通过 | test_wave2_numeric.py 对应D16独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-17 | 通过 | test_wave2_numeric.py 对应D17独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-18 | 通过 | test_wave2_numeric.py 对应D18独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-19 | 通过 | test_wave2_numeric.py 对应D19独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-20 | 通过 | test_wave2_numeric.py 对应D20独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-21 | 通过 | test_wave2_numeric.py 对应D21独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-22 | 通过 | test_wave2_numeric.py 对应D22独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-23 | 通过 | test_wave2_numeric.py 对应D23独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-24 | 通过 | test_wave2_numeric.py 对应D24独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-25 | 通过 | test_wave2_numeric.py 对应D25独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-26 | 通过 | test_wave2_numeric.py 对应D26独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-27 | 通过 | test_wave2_numeric.py 对应D27独立CSV主场景；受资格限制的历史计算在B上下文验证 |
| D-28 | 通过 | 60历史+1当期虚构样本，中秩H=50且sample_n=60 |
| D-29 | 通过 | 零方差和少一条历史窗均返回null及缺口，不回填0 |
| D-30 | 部分覆盖 | 未来观测阻断通过；乱序/冲突重复/所有缺期组合未完整参数化 |
| U-01 | 部分覆盖 | 既有P37零变化中性、正负及图形回归通过；未逐一测新阈值SVG坐标 |
| U-02 | 部分覆盖 | 签发分位与短引用可读；未做所有筛选窗口改变后的反重算注入 |
| U-03 | 部分覆盖 | 留值标识/旧值详情既有回归通过；新端点三类夹具未逐一视觉对照 |
| U-04 | 部分覆盖 | Python六列98/101及差值通过；未逐季核完新增SVG tooltip/缺季间断 |
| U-05 | 通过 | 两榜各30样本统计、全样本价格带、缺sample_stats单榜回退，P0与数值对账通过 |
| U-06 | 通过 | 五页deptLens可见、每页workspace-metric精确3个；旧扩展回退通过 |
| U-07 | 通过 | 主题再次点击清空，原NEWS不变；同槽漂移0px；既有分页异步/空态回归通过 |
| U-08 | 通过 | 五张暂停卡按原身份搜索展开，无数值/外链，公告身份未替换 |
| U-09 | 部分覆盖 | 事件日期及证据由治理和原口径校验；未逐一注入预告/未核/伪因果文案 |
| U-10 | 失败 | BUG-W2-01：成本简报绕过被阻断的P36收盘口径 |
| U-11 | 部分覆盖 | 四家缺口关闭象限通过；单季/TTM独立数值通过；亏损/跨零UI排序组合未全做 |
| U-12 | 通过 | 候选128/38和B128/31分别锁定；冻结不改分母 |
| U-13 | 通过 | reading_details/department/module_layout手机与桌面几何回归通过 |
| U-14 | 通过 | B四格均原生dialog:modal，Tab/Shift+Tab陷阱、Esc归焦点，PSEL不变 |
| U-15 | 失败 | BUG-W2-03：暗色打印26文本中12项低于要求；最低1.048:1。屏幕导读抽样通过 |
| U-16 | 失败 | BUG-W2-02：320px双皮肤部门标签重叠；外层不横溢仍不能签收 |
| U-17 | 通过 | 单文件file://断网五页×双皮肤×四宽40组合，旧导航/刷新/详情脚本回归通过 |
| U-18 | 通过 | 独立解码后DDATA/NEWS/TOPS/REVIEWS/CAL五对象等价，媒体按内容摘要规范化 |
| U-19 | 失败 | BUG-W2-03打印可读性失败；10份326页PDF已生成，首/中/末共30页亲视 |
| U-20 | 通过 | 18规划原件、16身份；每实例搜索展开且无伪数值节点 |
| U-21 | 通过 | 18实例含隐藏公司页签均能定位原件；暂停卡搜索也展开 |
| U-22 | 通过 | stable_pagination与reading_details覆盖字号、迟到成功/失败图片、隐藏公司重排 |
| U-23 | 部分覆盖 | 键盘/原生模态/减动效操作已测；辅助阅读器及全部新控件焦点/hover对比未实测 |
| U-24 | 失败 | 271既有+62新增Python全过、9既有CJS全过；新增CJS仍4失败，整体门禁不通过 |
| O-01 | 通过 | 临时13旧归档执行main，旧字节全保留，仅告警 |
| O-02 | 通过 | 同日已有人工填写文件不变，另建_01/_02/_03，17文件保留 |
| O-03 | 通过 | 16次并发独占创建，16唯一名称及16内容均保留 |
| O-04 | 未执行 | 未补写入中断/权限失败的专门周度夹具；未在真实归档做危险操作 |
| O-05 | 部分覆盖 | 实际双Schema、43清单hash、离线血缘通过；未再对真实候选做篡改/激活，失败保旧用临时发布夹具 |
| O-06 | 通过 | 全量隔离流水线/发布事务故障回归通过，真实入口仍B且未触发采集/部署 |

## 7. 未执行及不能宣称的结果

1. 修复后复测未执行：本轮锁定候选，业务代码与构建均未修改；3项缺陷仍开放。实现方修复后须重建新build_id，再复测失败项与相关全量回归。
2. O-04周度写入中断/权限失败专门夹具未执行；只在虚构临时目录实测正常主流程、同日冲突与并发，不触碰真实归档。
3. 矩阵“部分覆盖”列出的新增文案攻击面、全量焦点/hover对比度、部分SVG/负利润/缺季UI组合未完整穷举，均未计完整通过。
4. 真实纸张、辅助阅读器、全326打印页逐页人工走查、Firefox/WebKit及真实设备未执行。
5. 打印预览专用窗口仍最小化保留，关闭受控制权限限制，未强行终止；所有自动化测试命令均已结束。
6. 未执行12-25现网独验、CloudBase部署、真实采集/外部API、真实入口激活或回滚；本地结果不能替代上线签收。

## 8. 发行四态与结论

| 状态 | 构建/事实 | 本轮证据范围 |
| --- | --- | --- |
| 本轮本地候选 | 20261225T094040Z-b7f8a3daa39d，degraded | 独立验收打回，P1开放 |
| 本地active | 20261218T085513Z-bab092555f31 | 已只读核对发布产物/index.html指针，未切换 |
| 已有线上发布者自检 | B的12-18发布自检 | 继承后端交接，QA本轮未重新联网核实 |
| 历史线上独验 | 12-05旧版；本轮未做12-25现网独验 | 历史上下文，不作为本候选签收证据 |

**放行决定：打回。** P1成本资格绕过必须先关闭；P2导航与暗色打印一并修复。修复由前端主责，后端受控重建；测试保持当前失败断言，收到新候选后复测，不由测试修改业务实现。当前技术Schema/打包门禁通过与数据门禁degraded必须继续分开报告。

## 9. 完整复跑命令

在项目根目录执行下列准备步骤；`--work`必须是项目外的空目录。准备过程只复制明确允许的文件，不触发采集、生成正式文件、切入口或部署。

```powershell
python tests/prepare_wave2_qa.py `
  --candidate 20261225T094040Z-b7f8a3daa39d `
  --legacy 20261218T085513Z-bab092555f31 `
  --work 'C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_wave2_repro_empty' `
  --playwright 'C:\Users\92145\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\playwright' `
  --browser 'C:\Users\92145\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe'

& 'C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_wave2_repro_empty\run_python.ps1'
& 'C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_wave2_repro_empty\run_browser.ps1'
```

浏览器新增脚本应保持非零退出，直到缺陷被修复，不允许删失败断言来获得绿色。Python标准库回归环境为F:/miniforge3/python.exe；独立外部Schema使用已有C:/Python314/python.exe及其jsonschema，未安装新依赖。隔离准备脚本已实际运行成功，最终测试由其生成的干净副本执行。

## 附录：62个新增Python方法精确位置

| 文件 | 方法 | 行号 |
| --- | --- | ---: |
| tests/test_wave2_analytics.py | `test_candidate_contract_and_all_27_cases` | 78 |
| tests/test_wave2_analytics.py | `test_four_counts_and_health_independent_sets` | 84 |
| tests/test_wave2_analytics.py | `test_short_evidence_ids_only_resolve_index` | 92 |
| tests/test_wave2_analytics.py | `test_empty_evidence_array_rejected` | 107 |
| tests/test_wave2_analytics.py | `test_null_evidence_rejected` | 108 |
| tests/test_wave2_analytics.py | `test_empty_string_evidence_rejected` | 109 |
| tests/test_wave2_analytics.py | `test_unresolved_short_evidence_rejected` | 110 |
| tests/test_wave2_analytics.py | `test_duplicate_evidence_rejected` | 111 |
| tests/test_wave2_analytics.py | `test_missing_dependency_rejected` | 114 |
| tests/test_wave2_analytics.py | `test_nonfinite_metric_rejected` | 115 |
| tests/test_wave2_analytics.py | `test_metric_id_alias_rejected` | 116 |
| tests/test_wave2_analytics.py | `test_future_metric_date_rejected` | 117 |
| tests/test_wave2_analytics.py | `test_diagnostic_relabel_rejected` | 118 |
| tests/test_wave2_analytics.py | `test_wrong_version_and_lineage_rejected` | 120 |
| tests/test_wave2_analytics.py | `test_duplicate_metric_config_rejected` | 125 |
| tests/test_wave2_analytics.py | `test_missing_dependency_config_rejected` | 129 |
| tests/test_wave2_analytics.py | `test_wrong_formula_config_rejected` | 133 |
| tests/test_wave2_analytics.py | `test_frozen_spoof_rejected_before_rows` | 137 |
| tests/test_wave2_analytics.py | `test_retained_fresh_never_recomputed_or_ranked` | 145 |
| tests/test_wave2_analytics.py | `test_engine_replay_matches_candidate` | 155 |
| tests/test_wave2_analytics.py | `test_p49_98_and_101_without_normalisation` | 158 |
| tests/test_wave2_analytics.py | `test_p205_two_1697_independent_metrics` | 168 |
| tests/test_wave2_analytics.py | `test_four_peer_group_is_not_comparable` | 180 |
| tests/test_wave2_analytics.py | `test_all_nulls_have_reasons_and_no_diagnostic_action` | 190 |
| tests/test_wave2_analytics.py | `test_p0_metadata_sla_threshold_and_source_bindings` | 197 |
| tests/test_wave2_analytics.py | `test_cross_check_import_zero_mkdir` | 202 |
| tests/test_wave2_analytics.py | `test_g0a_exclusive_create_preserves_all_old_bytes` | 207 |
| tests/test_wave2_analytics.py | `test_g0a_full_main_warns_and_preserves_old_answers` | 219 |
| tests/test_wave2_analytics.py | `test_g0a_concurrent_unique_creation` | 231 |
| tests/test_wave2_analytics.py | `test_D28_h_excludes_current_and_midrank_ties` | 253 |
| tests/test_wave2_analytics.py | `test_D29_zero_variance_and_one_short` | 256 |
| tests/test_wave2_analytics.py | `test_D30_future_observation_is_blocked` | 260 |
| tests/test_wave2_analytics.py | `test_missing_governance_fallback_byte_equal_to_explicit_legacy` | 264 |
| tests/test_wave2_analytics.py | `test_missing_governance_explicit_v1_blocks` | 274 |
| tests/test_wave2_analytics.py | `test_p36_close_alignment_on_controlled_b` | 279 |
| tests/test_wave2_numeric.py | `test_D01_pmi` | 49 |
| tests/test_wave2_numeric.py | `test_D02_monthly_history` | 53 |
| tests/test_wave2_numeric.py | `test_D03_spreads` | 59 |
| tests/test_wave2_numeric.py | `test_D04_direction` | 65 |
| tests/test_wave2_numeric.py | `test_D05_retail` | 71 |
| tests/test_wave2_numeric.py | `test_D06_close_history` | 76 |
| tests/test_wave2_numeric.py | `test_D07_common_window` | 84 |
| tests/test_wave2_numeric.py | `test_D08_fx_product_identity` | 90 |
| tests/test_wave2_numeric.py | `test_D09_sample_volatility` | 97 |
| tests/test_wave2_numeric.py | `test_D10_shipment_breadth` | 103 |
| tests/test_wave2_numeric.py | `test_D11_every_brand_original` | 109 |
| tests/test_wave2_numeric.py | `test_D12_qi_subset` | 121 |
| tests/test_wave2_numeric.py | `test_D13_top30_quantiles` | 132 |
| tests/test_wave2_numeric.py | `test_D14_left_closed_bins` | 138 |
| tests/test_wave2_numeric.py | `test_D15_parent_share_not_margin` | 149 |
| tests/test_wave2_numeric.py | `test_D16_ytd_growth` | 157 |
| tests/test_wave2_numeric.py | `test_D17_exact_quarter_difference` | 166 |
| tests/test_wave2_numeric.py | `test_D18_ttm` | 174 |
| tests/test_wave2_numeric.py | `test_D19_turn_days_columns` | 179 |
| tests/test_wave2_numeric.py | `test_D20_cr5_same_year` | 187 |
| tests/test_wave2_numeric.py | `test_D21_segment_scope` | 195 |
| tests/test_wave2_numeric.py | `test_D22_announcement_window` | 205 |
| tests/test_wave2_numeric.py | `test_D23_reported_growth_gap` | 212 |
| tests/test_wave2_numeric.py | `test_D24_historical_dual_column_coverage` | 217 |
| tests/test_wave2_numeric.py | `test_D25_price_coverage_and_asin_overlap` | 223 |
| tests/test_wave2_numeric.py | `test_D26_bp_and_pp` | 230 |
| tests/test_wave2_numeric.py | `test_D27_projects_are_historical` | 235 |

交付证据以本目录文件及内容摘要为准；没有运行的范围已明确列出，不以实现方自检冒充独立通过。
