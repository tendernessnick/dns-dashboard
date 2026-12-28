# 本地验收

在项目根目录运行。所有默认命令只使用本地快照、合成响应或回环服务。测试浏览器不会向智谱发送请求。云端专门测试脚本的 `--live` 参数会产生真实请求，未并入本地套件。

## 常用命令

```powershell
python -B -X utf8 tools/本地验收.py
python -B -X utf8 tools/本地验收.py --full
python -B -X utf8 tools/本地验收.py --release <候选编号> --full
python -B -X utf8 tools/本地验收.py --full --with-history
```

默认使用本机当前正式版本。指定编号后会核对候选或正式目录与清单。结果放到 `._pipeline/qa/<构建编号>/<运行时间>/result.json` 及同目录日志中。功能检查通过时退出 0，失败退出 2。数据质量另列，程序不会因此修改任何观测值，也不会切换正式版本。

## 测试范围

| 组 | 覆盖内容 |
| --- | --- |
| 当前 Python 回归 | 本地数据契约、登记与来源、构建恢复、模型配置、账目隔离、人力画像和候选切换 |
| 前端语法 | 不执行脚本，逐页解析最终内联 JavaScript、JSON 与共享数据文件 |
| 计算与对话 | 本地数值、同款与标题证据、数据范围、隐私、限额、模型请求参数和失败处理 |
| 竞品问答 | [问答兼容](竞品/问答兼容.cjs)复用[精简基准](竞品/问答基准.json)，不依赖历史验收目录中的缓存 |
| 完整浏览器 | 五部门、文件直开、本地 HTTP、离线单文件、窄屏、深浅色、历史导航、筛选、明细与导出 |
| 全局查找与对话体验 | [浏览器场景](verify_discovery.cjs)覆盖五个部门的首屏和目录、编号与中文名检索、长列表键盘操作、榜单与序列判别、对话切换与草稿、真实成交与第三方样本区分、手机横竖屏和单文件跨页定位。 |
| 人力专项 | [BOSS 交互与平台隔离](verify_boss_focus.cjs)检查分位数、小样本、筛选后问答、导出、历史 JD 和智联切换。[猎聘交接检查](test_liepin_handoff.py)只处理合成数据。 |
| 正式入口 | 版本指针、部门参数、原始商品定位和项目导航。只有目标是当前本地正式版才运行这组 |
| 可选历史重放 | [历史验收工具](run_historical.py)在临时目录使用 Wave 6-B 的 82 条序列与 12 月 18 日对照版，原断言不变 |

## 本机专题与持久化验收

- `node tests/verify_five_markets.cjs 看板` 核对价带、品牌、月份、复合问答及来源回跳。固定读数对应 2026 年 12 月 28 日快照。
- `node tests/verify_board_history.cjs` 遍历本机历史，检查版本、资料缺项、部门原页、月份与市场记录。
- `python -B -X utf8 tests/身份服务/验收.py` 使用临时身份表，测试后验证实际登记表未变。
- [气象测试与更新方法](../数据治理/气象/README.md) · [迁移、备份、试恢复与选品复核](../数据治理/治理方案.md)

## 单独定位故障

```powershell
python -B -X utf8 -m unittest discover -s tests -p "test_*.py"
node --test tests/local_topics.cjs tests/ai_board_sources.cjs tests/ai_chat_service.cjs
node tests/verify_local_topics.cjs 看板
node tests/verify_discovery.cjs 看板 ._pipeline/qa/discovery
node tests/verify_project_navigation.cjs
python -B -X utf8 tests/run_historical.py
```

浏览器验收需要已安装的 Playwright 和 Chromium。可通过 `DNS_PLAYWRIGHT_MODULE`、`DNS_BROWSER_EXECUTABLE` 指向现有本机安装。普通阅读无需这些依赖。

**环境边界**　当前套件有若干检查依赖维护电脑的同批招聘画像和本地交付资料。历史重放另需 `._pipeline/work`、`._pipeline/staging` 和旧版 `发布产物/releases`。纯 Git 检出可阅读看板，不能凭公开文件复造所有私有批次。缺失材料会单独报告。不要拿新数据覆盖旧夹具，也不要为了跑通验收提交原始凭据、浏览器缓存或私人招聘文件。

旧的专项浏览器脚本保留其对应版本的布局和快照断言，按需复核历史问题。日常以本地验收工具列出的套件为准。
