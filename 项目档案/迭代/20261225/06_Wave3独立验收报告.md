# Wave 3 独立验收报告

**统计：Python 通过 334 / 335，失败 1，跳过 0；浏览器脚本执行 10 / 10，通过 9 / 10，失败 1；扩展浏览器断言通过 121 / 131，失败 10。结论：打回，暂不放行。**

剩余缺陷：P0=0、P1=0、P2=2、P3=0。原 BUG-W2-01、BUG-W2-02 复测关闭；BUG-W2-03 的卡片配色已修复，但暗色 SVG 图表打印仍失败，保持未关闭。新增 BUG-W3-01 为 O-04 周度核对单写入中断后的残缺文件。

- 真实阶段：**新候选三轮独立验收完成，打回整改，尚未上线。**
- 验收人：AI测试工程师 / 质检匠。报告时间：2026-12-25T22:50:59+08:00。
- 验收对象：`20261225T140022Z-1b2adb1b1982`，原件位于 `._pipeline/staging/20261225T140022Z-1b2adb1b1982/`。
- 对照 B：`20261218T085513Z-bab092555f31`；上一候选：`20261225T094040Z-b7f8a3daa39d`。两者均保留原状。
- 本地 active 仍为 B，未切换。未部署、未操作 Git、未采集或放宽时效规则。

## 1. 范围、方法与计数口径

在仓库外新建独立工作区 `qa_w3/work`，复制候选、570 份有效输入、测试与必要源码；排除 `_keys.py`、冻结目录、真实抽查归档和 Git。Python 主/子进程加载只读审计保护，真实项目写入、敏感读取及真实外网访问被拒绝。浏览器按现有 CJS 工作流运行；新增与离线用例均使用 `offline=true`，HTTP(S) 外部资源另行拦截。

所有负例数据均在虚构临时目录或浏览器内存内构造；O-04 仅对隔离副本调用 `main()`，未触达真实归档。测试执行后的临时目录由 `TemporaryDirectory` 清理。

| 指标 | 通过 / 总数 | 失败 / 跳过 | 说明 |
| --- | ---: | --- | --- |
| 既有 Python + Wave 2 新增 | 333 / 333，100% | 0 / 0 | 原 271 + 原新增 62，零放宽 |
| 新增 O-04 Python | 1 / 2，50% | 1 / 0 | 权限失败通过；中途写失败残缺文件失败 |
| Python 全量 | 334 / 335，99.70% | 1 / 0 | 第一轮与第三轮结果相同 |
| 既有 9 个浏览器脚本 | 9 / 9，100% | 0 / 0 | 全部已执行，见逐脚本日志 |
| 原 Wave 2 浏览器断言 | 77 / 77，100% | 0 / 0 | 包括原失败断言，未删除或放宽 |
| Wave 3 新增浏览器断言 | 44 / 54，81.48% | 10 / 0 | 4 成本/封面 + 40 导航 + 10 打印组合；含真实透明度合成 |
| 扩展后第 10 脚本 | 121 / 131，92.37% | 10 / 0 | 暗色 SVG 与双皮肤 SLA 禁用胶囊/图中文字合成对比度失败 |
| 全部浏览器脚本 | 9 / 10，90% | 1 / 0 | 执行覆盖 10 / 10；脚本通过率与断言通过率分列 |
| 额外高管简报打印审计 | 10 / 10，100% | 0 / 0 | 672 文本节点；最低 4.9297:1，不混入主 131 分母 |
| 单文件断网矩阵 | 40 / 40，100% | 0 / 0 | 五页 × 双皮肤 × 320/390/768/1440 |

“通过 9/10 脚本”不表示原 77 项仍失败。原 77 项本轮已全过，失败由新增的全站 SVG 打印检查检出。

## 2. 三轮校验记录

| 轮次 | 实际执行 | 结果与证据 |
| --- | --- | --- |
| 第一轮：全量功能与反例 | 335 Python、10 CJS；双 Schema、清单、媒体、离线对象与保护摘要 | Python 334/335；脚本 9/10；原 77/77、新增 50/54（此时尚未补齐祖先 opacity 合成）；`logs/round1/` |
| 第二轮：交互、视觉与打印独验 | 独立新上下文复验产品/战略成本及封面、40 导航组合、10 组 print；10 PDF 共 326 页，首/中/末共 30 页抽样亲视；PDF 局部对照及矢量色值独立取证 | 独立专项 51/55（其中 1 项为零脚本异常检查，尚未补齐 opacity）；4 个暗色页面 SVG 打印失败在 PDF 重现 |
| 第三轮：稳定复现与保护复查 | 再跑 335 Python 与完整 131 浏览器项；补齐 SVG 实际底色和祖先透明度合成、严格无浮点阈值豁免后，最终再次跑全 131；另审高管简报打印 10 组 | Python 334/335；原 77 项仍全过；最终 121/131，十个打印组合均未达本轮纸面阈值；原 4 组 SVG 失败持续存在，另补获透明度问题；保护文件无非授权变化 |

初写新增测量器时，曾将透明 SVG 的 CSS 背景误当作徽标底色，另有仅改主题属性而未触发完整重绘的探测结果。这两组属于测量器调试，未当作产品缺陷统计或放行依据。最终版本通过实际主题切换按钮完成整站重绘，等待字体、有限动画、两帧与 250ms resize 防抖稳定；SVG 数值徽标读取其实际 sibling rect / pattern 底色。第三轮又补齐每层祖先 opacity 对文字与背景的合成，原有通过项没有删除、阈值没有放宽；最终普通文字严格 ≥4.5:1、大字 ≥3:1，不使用临界值容差。首次只核直接颜色的 127/131 结果保留在日志，不能当作最终签收数；最终为 121/131。原 SVG 缺陷在所有正式复验中均出现，且有实际 PDF 证据。

## 3. 原三项缺陷复测

### BUG-W2-01：P36 资格绕过，P1，复测关闭

- 新候选 `MOVE.P36.close` 为 `blocked`、`value=null`，证据为空。战略、产品的 `computeCostLens()` 均仅返回 P26、P21，P36 被剔除。
- 战略、产品的真实演示模态封面均为两项成本，不包含 P36、87.47 或“原油报价回落”。独立只读阻断说明保留“P36 最后合格报价超期”。
- 受控 B 采用真实 B 构建上下文及固化有效输入，以 `write=False` 回放分析扩展，未通过手填 pass 指标代替。结果仍为 **87.52 / 2026-12-17 / +1.26%**。
- B 产品页 4 个成本格逐一验证原生 `DIALOG`、`:modal`、Tab 与 Shift+Tab 焦点约束、Esc 关闭与焦点归还；每次前后 `PSEL` 完全一致。
- 证据：`logs/round3_opacity/verify_wave2_acceptance/result.json` 中 `P36-blocked-close-no-raw-fallback`、`B-product-four-cost-modal-keyboard-psel` 与 4 项 `w3-cost/cover-*`；`focused/w3-cost-product.png`、`focused/w3-cover-product.png`。

### BUG-W2-02：320px 导航重叠，P2，复测关闭

- 五页 × 双皮肤 × 320/390/768/1440 共 **40/40** 通过。
- 320px 为 3+2 排列，5 个五字标签完整显示、文字边界留在按钮内、相邻文字不重叠、全部触控高度 ≥44px，整页 `scrollWidth≤viewport+1px`。
- 390/768/1440 均未发生横向溢出或标签退化。1440 保持原桌面 34px 按钮高度，本条 44px 要求针对 320px 触控场景，不通过压低阈值豁免移动端。
- 已亲视五页 320px 双皮肤对照；品牌副标题未出现原暗色孤字问题。
- 证据：`visual/nav-320-*-comparison.png`、`focused/w3-nav-*-*.png`，以及 40 项 `w3-nav-*` 的逐元素几何记录。

### BUG-W2-03：暗色打印低对比度，P2，未关闭，归前端

**标题：CSS 纸面令牌已复位，但暗色 SVG 硬编码前景及双皮肤透明度仍导致打印低对比度。**

**复现步骤：**
1. `file://` 打开新候选 `product.html` 或 `index.html`，点击右上主题按钮切换暗色。
2. 等待主题重绘完成，进入全景模式；切换 print 媒体并导出 A4、保留背景的 PDF。
3. 产品 PDF 第 1 页查看“全球手机出货”的图表末值 `255.3`；战略 PDF 第 40 页查看五强散点图“安克 / 绿联”等标注；设计 PDF 第 16 页查看留值 `14,783`。

**期望结果：** 普通文本 ≥4.5:1、大字 ≥3:1；暗/亮主题均可清晰阅读，不出现深底黑字或浅字白底。

**实际结果：** 最终十个组合合计 **179 个可见文本节点** 不满足本轮阈值。暗色战略、市场、设计、产品存在 SVG 配色失败：最低 1.0462:1（五强名字）；产品黑色徽标字与深底约 1.2848:1；留值标记金色字与白底约 2.0910:1。此外两种皮肤的 SLA 禁用筛选胶囊有 `opacity:.5`，图中中位线也有 opacity，按最终真实合成颜色检查出现低于 4.5:1 的文本，故亮色和暗色人力也未通过本轮严格纸面检查。节点重复展示分别计数，不把节点数写成独立缺陷数。

本轮按任务对普通文本及 SLA 的纸面要求执行，没有自行豁免禁用胶囊。WCAG 对 inactive 控件可另有例外，因此此处不是宣称其必然违反所有 WCAG 条款；即使将禁用控件单独豁免，上述五强/徽标等有效内容仍失败，BUG-W2-03 依然无法关闭。

**精确定位：**
- `看板/渲染器/15_chart.js:9` 以 `data-theme==='dark'` 作为绘图分支，未识别纸面模式；`:17` 暗色 `warn` 硬编码 `#E3A94B`；`:19` 事件色硬编码 `#93A8C8`；`:242` 中性徽标文字选 `#08090B`，打印底色已变成 `--chart-neutral:#232428`；`:274–275`、`:363`、`:368` 写入 SVG inline fill。
- `看板/渲染器/82_briefing.js:303–309` 五强图 hardcoded 暗色调色板，`:307` `inkCol='#F0F2F5'`，与打印 `#f8f7f3` 背景接近，CSS 变量重置无法改掉 SVG 内联前景。
- `看板/_editorial.css:1826` 和 `看板/_components.css:3290` 的卡片/变量修复已进入产物，但尚未覆盖上述 SVG 输出路径。
- `看板/_components.css:2367` 的 `.sla-pill:disabled { opacity: .5; }` 在 print 仍生效；纸面严格阈值审计须合成真实透明度，而不能仅依据 `color` 属性的原色计算。

**环境：** Windows，隔离 Chromium，`file://` 断网，实际主题按钮切换，1440×1000，A4 print/PDF。跨浏览器未执行。

**修复建议：** 前端统一在纸面模式下生成/覆盖所有 SVG 前景与真实底色，包含 chart 的 warn/event/chiptext 与五强坐标/名字；保留正常屏幕双皮肤效果。若加打印前后重绘，应验证渲染完成再输出且打印后恢复原主题；不只调整 CSS 表面色，也不降低对比度断言。

**证据：** `evidence/w3-contrast-*.json`（含 opacity、effectiveForeground、inactiveControl）、`visual/pdf-product-detail-comparison.png`、`visual/pdf-design-detail-comparison.png`、`visual/pdf-strategy-detail-comparison.png`、十份 `print/w3-print-*.pdf`；最终第三轮完整结果为十项打印组合失败。

## 4. O-04 新增隔离验证

| 新增用例 | 注入点与断言 | 结果 |
| --- | --- | --- |
| `test_O04_permission_denied_is_explicit_and_preserves_old_files` | 在真实 `create_checklist()` 的 exclusive-open 边界注入 PermissionError，确认确有一次 `x` 创建尝试、异常向外抛出、无成功提示、旧文件字节不变、没有新文件 | 通过 |
| `test_O04_interrupted_write_never_publishes_partial_final_markdown` | 第一次真实写入后、第二次 write 注入 OSError；确认异常抛出、无成功提示、已有人工证据完全不变，且正式 `.md` 不残留未完成文件 | 失败 |

### BUG-W3-01：周度写入中断后遗留正式命名残缺核对单，P2，归数据工程师

**级别：** P2。原件未损坏，无覆盖/删旧，已有 G0a 修复仍通过；问题是新建输出缺少失败回滚，会在证据链目录中留下看似正式的半成品。

**定稿依据：** `02_既有测试基线与断言契约盘点.md` 第 8.4 节 O-04 明确要求“检查旧文件/半成品”“无旧文件清除或残破文件冒充完成”，并非本轮临时增加业务验收条件。

**复现步骤：**
1. 在 `TemporaryDirectory` 创建虚构注册表、虚构来源表和 `fictional_archive`，预置一份内容为 `fictional filled human evidence` 的旧核对单。
2. 载入隔离副本 `生成_周度抽查.py`，将 REG/PROV/FIX/ARCHIVE/STATE 全部指向上述虚构目录，`last_value` 返回虚构样本。
3. 用 file wrapper 保持第一次 write 写入真实新文件，在第二次 write 抛出 `OSError('fictional disk interrupted after first header')`。
4. 运行新增 O-04 用例。第一轮、第三轮及独立初测均可复现。

**期望结果：** 显式失败、原有文件无损；失败的新建输出不能以正式核对单名称残留，也不能成为后续完整证据。

**实际结果：** OSError 正常抛出，没有“已生成”提示，旧原件完全不变；但新建 `周度抽查核对单_20261225.md` 遗留，内容只有 `# 周度抽查核对单 · 2026-12-25（第52周）` 与空行。失败断言精确位于 `tests/test_wave3_weekly_failure.py` 的 `remaining == {}` 检查。临时目录随后已由测试框架清理，真实归档从未读写。

**定位：** `看板数据固化/采集脚本/生成_周度抽查.py:50–60` exclusive create 直接创建正式名称（第 58 行）；`:101–147` 对正式文件逐段写入，异常会关闭句柄但没有清除未完成输出或最终提交标记。第 103、104 行分别为首行和第二次 write。失败断言位于 `tests/test_wave3_weekly_failure.py:52`。

**环境：** Python 本机环境；原件为隔离副本；I/O 异常由测试 wrapper 注入，未操作系统 ACL，未模拟真实断电。

**修复建议：** 数据侧为本次新建输出增加完整写入后才提交的方式，失败时仅处理本次未完成输出，保留独占创建、防同日覆盖和不删旧文件规则；不得清理或覆盖既有人工作业。

**证据：** `logs/round1/python/run.log`、`logs/round3/python/run.log`；可运行用例 `tests/test_wave3_weekly_failure.py`。本轮保留失败用例，未修改产品/管道实现。

## 5. 打印实算、PDF 与亲视记录

采用相对亮度公式 `(L亮+0.05)/(L暗+0.05)`，RGB 先按 sRGB 转线性；透明 CSS 背景与每层祖先 opacity 对文字及表面的影响逐层合成，SVG 数值徽标读取实际底色。普通文字 4.5、大字 3.0 阈值严格保留；大字口径为 ≥24px，或 ≥18.66px 且字体权重 ≥700。有限动画及字体未稳定前不取样，最终判定取最终完整合成审计。

五页双皮肤共 **9,850 个可见文本节点**（每皮肤 4,925）；同一 DOM 的重复原卡/速览分别计数。可见性按真实布局矩形和 display/visibility/opacity 判断，不将隐藏页签内容充作已验。图中纯图片内容没有当作机器可识别文本。

| 页面 | 亮色文本数 | 亮色最低 / 失败数 | 暗色文本数 | 暗色最低 / 失败数 | 暗色 deptLens 最低 |
| --- | ---: | --- | ---: | --- | --- |
| strategy | 2080 | 2.5086:1 / 5 | 2080 | 1.0462:1 / 57 | 5.4185:1 |
| marketing | 1074 | 2.0635:1 / 7 | 1074 | 1.0462:1 / 31 | 5.4185:1 |
| design | 554 | 2.0635:1 / 9 | 554 | 2.0635:1 / 12 | 5.4185:1 |
| product | 893 | 2.0635:1 / 9 | 893 | 1.2848:1 / 19 | 5.4185:1 |
| hr | 324 | 2.0635:1 / 15 | 324 | 2.0635:1 / 15 | 5.0546:1 |

`#deptLens` / `.lens-anchor-item` 已恢复高对比纸面色；SLA 启用态字段最低 5.4185:1，但禁用胶囊透明度合成后仍未满足严格纸面阈值；战略外盘成本分解最低 5.0546:1；产品研究速览中 SVG 徽标仍失败。高管简报另审 10/10 通过、672 节点，最低 4.9297:1，未把简报合格误用为全景图表合格。

以下从**导出 PDF 本身**独立提取文字颜色与其实际底部图形颜色，不复用浏览器业务计算结果：

| PDF 位置 | 文字 RGB | 底色 RGB | 实算对比度 |
| --- | --- | --- | --- |
| product / light / 第 1 页 | #FFFFFF | #232428 | 15.5029:1 |
| product / dark / 第 1 页 | #08090B | #232428 | 1.2849:1 |
| strategy / light / 第 40 页 | #16171A | #F8F7F3 | 16.7195:1 |
| strategy / dark / 第 40 页 | #F0F2F5 | #F8F7F3 | 1.0461:1 |

PDF 取色使用浮点绘图颜色，转回整数 RGB 展示，因此与 DOM 实算最后小数可能有约 0.0001 的差异，不影响判定。SVG 斜纹底色的设计页不使用简单 bbox 取色做 PDF 数值结论，避免把斜线当作整块底色；该项以 print 媒体的实际 pattern 底色和 PDF 放大图共同确认。

十份 PDF 共 326 页，逐份抽样首/中/末，合计 30 页亲视；另放大核对产品徽标、设计留值标记、战略五强标注。全 326 页文本边界扫描未检出超出纸张左右边界的文字。页数与抽样如下：

| PDF | 页数 | 亲视样本页 | 横向越纸文本数 |
| --- | ---: | --- | ---: |
| `w3-print-dark-design.pdf` | 24 | 1, 13, 24 | 0 |
| `w3-print-dark-hr.pdf` | 14 | 1, 8, 14 | 0 |
| `w3-print-dark-marketing.pdf` | 35 | 1, 18, 35 | 0 |
| `w3-print-dark-product.pdf` | 30 | 1, 16, 30 | 0 |
| `w3-print-dark-strategy.pdf` | 60 | 1, 31, 60 | 0 |
| `w3-print-light-design.pdf` | 24 | 1, 13, 24 | 0 |
| `w3-print-light-hr.pdf` | 14 | 1, 8, 14 | 0 |
| `w3-print-light-marketing.pdf` | 35 | 1, 18, 35 | 0 |
| `w3-print-light-product.pdf` | 30 | 1, 16, 30 | 0 |
| `w3-print-light-strategy.pdf` | 60 | 1, 31, 60 | 0 |

亲视结论：导读、SLA、资讯与大多数内容已是浅纸深字；PDF 产品 `255.3` 黑字深底、战略五强名字浅字浅底、设计留值金色过浅仍清晰复现，因此打印项不能签收。没有把“抽样 PDF 首/中/末无明显大面积错色”当作全页所有图表通过。

截图目录：`优化实施_20261225/qa_screens_w3/`。`offline/` 为单文件 40 截图；`focused/` 为成本、封面、320px 导航和 print 视图；`visual/` 为五部门 320px 双皮肤对照、10 份 PDF 的首中末拼图及 30 张原分辨率样本、低对比度局部对照；`print/` 保留全部 10 份 PDF；`evidence/` 为实算逐节点 JSON。

## 6. 产物、保护输入与旧包回退

| 检查 | 独立实测 |
| --- | --- |
| 外部分析 Schema | Draft 2020-12，0 错误 |
| 外部发布清单 Schema | Draft 2020-12，0 错误 |
| 四计数 | 128 / 87 / 79 / 79，未互换分母 |
| 指标与证据 | 528 指标 / 353 证据，和新候选一致 |
| 清单摘要 | 43 / 43 全部匹配 |
| 本地媒体 | 36 / 36，逐张完整解码，非只校验文件头 |
| 离线数据 | DDATA / NEWS / TOPS / REVIEWS / CAL 五对象，按媒体实际 SHA 归一引用后全部深等；五页面共享数据，`_analytics` 仅定义一次 |
| 有效输入 | 570 / 570 原件摘要未变，且与本次测试输入逐文件一致 |
| 原件总保护 | 去重 1,092 项，除授权增加测试调用行 1 项外，其余 1,091 / 1,091 字节不变；非授权变化 0 |
| 测试保护 | 既有 40 个测试资产中 39 个字节不变；第 40 个删除本轮新增的一行调用后，与原 77 项源码逐字节一致 |
| 旧包与回退 | 旧 B 无 `_analytics` 五页优雅回退通过；异动榜为空、不擅自重算；B 为 128 格/31 锁定，新候选为 128 格/38 锁定 |
| active 与上一候选 | B 指针未变；上一候选及 B 的全部产物摘要不变；未执行实际切换回滚 |

数据质量仍为 **degraded**：评估日 2026-12-25，最新观测 2026-12-18；20 留值 + 2 未知 + 16 冻结 = 去重并集 38。该状态属于已显式披露的数据质量约束，与本报告两项应用/归档缺陷分列。技术 Schema、清单或对账通过，不等于允许把留值重新标绿。独立报告不替代数据新鲜度的业务决策。

浏览器记录到 10 个唯一 Amazon 远程缩略图 URL 的加载尝试，但所有新增场景均在离线/拦截环境中，没有对外请求成功；退化占位与原文标题/价格仍可用。未捕获脚本异常为 0。仅有资源加载失败不混算为应用异常或取消离线验收。

## 7. 测试修改、12 条契约与逐脚本结果

本轮只修改以下测试交付物，业务源码、正式候选、入口及真实归档均未修改：

1. 新增 `tests/test_wave3_weekly_failure.py`：O-04 两条隔离断言。
2. 新增 `tests/wave3_additional.cjs`：54 条断言（4 成本/封面、40 导航、10 全站打印）；打印测量包含 SVG 实际前景与底色。
3. `tests/verify_wave2_acceptance.cjs`：只增加 1 行必需的 Wave 3 调用，原 77 项源码保留。依赖缺失直接失败，不静默跳过新增检查。

LOCK-01～LOCK-12 的语义与阈值未改：快照/时效/样本字段、留值/未知/冻结资格、共享离线数据、模块身份/规划无值、三类分母、分页 ≤1px、原生模态/归焦、预测与销量口径、财务标签/P49 98%/101%、构建事务/门禁均保持。原 333 Python、既有 9 CJS 与原新增 77 项均通过，不能通过删除失败项取得放行。

| 浏览器脚本 | 结果 | 证据 |
| --- | --- | --- |
| `verify_dashboard.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_dashboard/run.log` |
| `verify_department_dashboards.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_department_dashboards/run.log` |
| `verify_interaction_navigation.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_interaction_navigation/run.log` |
| `verify_media_fallback.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_media_fallback/run.log` |
| `verify_module_layout.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_module_layout/run.log` |
| `verify_p0_frontend_governance.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_p0_frontend_governance/run.log` |
| `verify_reading_details.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_reading_details/run.log` |
| `verify_stable_pagination.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_stable_pagination/run.log` |
| `verify_wave2_acceptance.cjs` | 失败：首轮 4 项暗色 SVG，最终含透明度审计共 10 项打印组合 | `qa_screens_w3/logs/round1/verify_wave2_acceptance/run.log` |
| `verify_workspace_design.cjs` | 通过 | `qa_screens_w3/logs/round1/verify_workspace_design/run.log` |

## 8. 可复跑命令

必须从仓库根执行准备步骤，工作区使用**仓库外新空目录**；禁止直接在真实仓库运行会写入的老测试。以下为同等复跑路径示例，实际本轮使用 `qa_w3/work`：

```powershell
$qa = 'C:\Users\92145\OpenBot\Agents\agent-e4af75f8-04ef-458b-8058-7032e70aaae8\qa_w3_repro'
python -B tests/prepare_wave2_qa.py --candidate 20261225T140022Z-1b2adb1b1982 --work $qa --playwright 'C:\Users\92145\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules\playwright' --browser 'C:\Users\92145\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe'
powershell -NoProfile -File "$qa\run_python.ps1"
powershell -NoProfile -File "$qa\run_browser.ps1"
```

只复跑 O-04 时，在已准备好的隔离工作区设置其 `PYTHONPATH` 与 `DNS_BOARD_DIR`，执行：

```powershell
python -B -m unittest discover -s tests -p test_wave3_weekly_failure.py -v
```

预期当前版本 Python 退出 1（一个 O-04 失败），第 10 个 CJS 退出 1（十个严格纸面对比度组合失败）。失败退出码是保留缺陷的证据，不应改断言让其返回 0。

## 9. 未执行项、边界及放行条件

- 未进行真实系统权限撤销、断电或磁盘拔出；O-04 用可复现的 I/O 故障注入替代，执行权限失败及写入中断两个分支，已有文件无损已验证。
- 未逐页人工精读 326 页 PDF。机器扫描覆盖全部页，人工亲视 30 页及缺陷局部；未实物打印、未测试其他打印驱动。
- 未新增 Firefox/WebKit/真实移动设备或屏幕阅读器验收；本轮复验覆盖本机 Chromium 与规定视口，不外推为全平台兼容。
- 隐藏页签内容的语义展开/键盘/规划回跳按原浏览器脚本覆盖；打印对比度只计实际可见文本，不把所有隐藏面板称作已做逐字打印审计。
- 未执行真实归档写入、清理、入口切换、线上刷新、Git、CloudBase，亦未读取密钥或进入冻结目录。

**最终结论：打回新候选，不得据本报告切换 active 或上线。**

- 前端修复 BUG-W2-03 的 SVG 纸面前景/底色，须保留 P36 与 320px 两项已关闭行为。
- 数据工程师修复 BUG-W3-01 的失败输出提交/清理边界，须继续保留 G0a 的独占新建与不删旧证据。
- 修复后交新的受控候选复验，维持全部既有失败断言和本轮新增断言，P0/P1/P2 全为 0 方可签收。
