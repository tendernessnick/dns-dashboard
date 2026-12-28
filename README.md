# DNS 市场与竞对监测看板

[项目导航](项目导航.html)　[战略看板](看板/index.html)　[市场竞品](看板/marketing.html#work-rivals)　[离线单文件](看板/数据看板-单文件版.html)　[版本记录](CHANGELOG.md)

**2026 年 12 月 28 日 · 人力岗位与薪酬版**　[打开线上看板](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/) · [人力部岗位与薪酬](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/?department=hr) · [市场部竞品](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/?department=marketing) · [AI 对话](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html) · [招聘数据口径和猎聘交接](docs/项目维护/人力岗位与平台隔离_20261228.md)

五个部门共用 120 个独立模块。115 个已建模块中有 3 个缺少观测数据，另有 5 个正式新品发布模块待核。按部门计有 224 个展示位置。同一模块被复用时只维护一份配置。

## 快速使用

- 在线访问时，腾讯云测试域名首次打开可能显示「页面访问提示」。确认域名后点击「确定访问」即可进入。已打开旧版的访客可重新打开上方看板首页。
- 打开根目录的 **项目导航.html**。可按部门、模块名、公司或 M / P 编号筛选。按 `/` 聚焦搜索，回车定位首个匹配模块。点部门名称进入指定页面，点 JSON 查看模块配置。
- 只想离线阅读时，打开 [数据看板-单文件版.html](看板/数据看板-单文件版.html)。离线版的本地查数不消耗模型额度。文件较大，请使用桌面浏览器。
- 本机正式入口为 `发布产物/index.html`，会转入当前已启用版本。新检出的仓库直接使用[仓库阅读副本](看板/index.html)或单文件。线上站点和已发出的便携包需单独发布。

| 部门 | 本版建议先看 | 能做什么 |
| --- | --- | --- |
| 战略 | [安克上架线索](看板/index.html#module-M063) · [绿联上架线索](看板/index.html#module-M095) | 按美国站细类查看近期上架商品、估算销量和已知金额，区分渠道信息与品牌正式发布 |
| 市场 | [M113 同款比价](看板/marketing.html#module-M113) · [M114 价格带](看板/marketing.html#module-M114) | 按站点和品牌筛选涨价、降价与上架款，导出命中商品，比较销量与款数分布 |
| 产品 | [M113 价格观察](看板/product.html#module-M113) · [M114 需求线索](看板/product.html#module-M114) | 从同一细类进入标题证据、价位与预测回测 |
| 设计 | [M115 设计取舍](看板/design.html#module-M115) | 选择设计特征，回到商品原题与样机验证事项 |
| 人力 | [岗位与薪酬](看板/hr.html#hr-explorer) · [上新跟踪](看板/hr.html#hr-watch) · [历史 JD](看板/hr.html#hr-jd) · [M120 人事披露](看板/hr.html#module-M120) | BOSS 直聘按公司、重点方向和工作地查薪酬及岗位原题。智联单列，猎聘待采集。历史 JD 只在原采集窗口内查阅 |

**数据边界**　基础指标最新观测日为 2026 年 12 月 28 日，各卡分别标注实际日期。Sorftime 竞品库保留 12 月 27 日批次，美国 Amazon 两张公开榜单另按 12 月 28 日样本统计。航空货运、IDC 腕戴设备单季序列和 Kickstarter 仍有超期提示，详见[本次复核](docs/项目维护/数据更新_20261228.md)。销量和销售额是第三方样本估计，不可跨细类、站点或币种直接相加。

## 开发与版本

| 工作 | 入口 |
| --- | --- |
| 了解整体结构与变更影响 | [架构与迭代](docs/项目维护/架构与迭代.md) · [文档导航](docs/README.md) |
| 修改页面或模块 | [页面登记](看板/页面.json) · [模块配置](看板/模块/) · [渲染器](看板/渲染器/) · [工作台资源清单](看板/工作台资源.json) |
| 核对数据口径 | [模块编号映射](看板数据固化/模块编号映射.csv) · [词条注册表](看板数据固化/词条注册表.csv) · [溯源表](看板数据固化/溯源表.csv) |
| 管理发布和回退 | [统一流水线](run_pipeline.py) · [项目管理工具](tools/项目管理.py) · [测试与验收](tests/README.md) |
| 管理 AI 与便携版 | [云端问答](云端问答/README.md) · [预算试算](云端问答/预算试算.html) · [本地分析服务](本地分析服务/使用说明.md) |
| 查过去的方案、交付和复核 | [项目档案与路径对照](项目档案/README.md) · [原首页存档](docs/档案/项目说明_20261227.md) |

在项目根目录使用 Python 3.12 及[依赖清单](requirements.txt)。浏览器验收另需本机 Node.js、Playwright 与 Chromium。以下命令不会采集或部署到云端。

```powershell
python -B -X utf8 tools/项目管理.py status
python -B -X utf8 tools/项目管理.py check
python -B -X utf8 tools/项目管理.py export-check
python -B -X utf8 run_pipeline.py build --candidate-only
python -B -X utf8 tools/本地验收.py --release <候选编号> --full
```

`export-check` 需要本机正式目录与已提交的阅读副本，适合在交付前核对 Git 导出文件。构建退出码 0 表示通过，1 表示已完成但有数据质量提示，2 表示阻断。核对结果后再启用准确的候选编号。[完整步骤](docs/项目维护/架构与迭代.md)包括本地启用、阅读副本同步、历史版本和回退。

正式版本与数据来源分开管理。不要手改 `看板/data.js`、五个生成页面、单文件或 `项目导航.html`。目录源模板在 [tools/导航模板.html](tools/导航模板.html)，构建、收集和发布各自独立。公开静态文件没有部门级权限控制，密钥、个人输入、未脱敏文件与本地模型均留在公开包之外。
