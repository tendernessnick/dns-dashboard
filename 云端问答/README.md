# 看板对话

线上看板有两个入口。点击「AI 问看板」后选「AI 对话」，或直接打开[市场部对话](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html)。快捷键为 Alt + Q。

复制直达链接时使用 `chat.html`。首次访问腾讯云测试域名可能出现「确定访问」，确认后直达页会进入指定部门并打开对话。支持 [战略](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html?department=strategy)、[市场](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html?department=marketing)、[产品](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html?department=product)、[设计](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html?department=design)、[人力](https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com/chat.html?department=hr)。未知的部门参数回到市场部，不接收任意跳转地址。

## 使用方式

| 方式 | 发送范围 | 适合的问题 |
| --- | --- | --- |
| 看板查数 | 浏览器本页计算，不请求模型 | 美国 Anker 扩展坞哪款销售额最高？ |
| AI 对话 | 当前问题、必要上文节选、最多 4 条公开摘要，发往云函数和所选标准模型 | 美国扩展坞 Anker 和 UGREEN 差距主要在哪？我该关注哪一款？ |
| 联网补充 | 由云函数从公开来源取回最多 4 条带出处的记录。在模型未启用时只发送当前问题给云函数 | 安克和绿联官网的扩展坞有哪些规格？ |

不需要注册或登录。查看「看板依据」或点击 [K1] 可以定位看板记录。外部来源用 [W1] 标注。市场部和战略页能直接按正在查看的站点、品类和品牌提问。首次连接时会检查模型状态。没有模型时可继续查数和查原文，页面会说明当前状态。

按 Enter 发送，Shift + Enter 换行。可导出当前问答 CSV，勾选「联网补充」后也会导出相关原文。仅本页内存保留最近 25 轮。切换部门会重新加载，切换取数范围会丢弃可继续追问的上下文，切换招聘平台还会清空当前记录。关闭侧栏会中止等待，已经抵达服务器的请求可能继续执行并计入次数。

## 接入智谱

智谱的[官方说明](https://docs.bigmodel.cn/cn/coding-plan/faq)明确区分编程套餐与自建网站。这里仅调用[模型标准 API](https://docs.bigmodel.cn/cn/guide/start/quick-start)，不使用 GLM Coding Plan 的接口或订阅额度。云开发自带模型不参与。模型费用由智谱另计。

1. 在[智谱控制台](https://bigmodel.cn/usercenter/proj-mgmt/apikeys)为该应用单独创建「模型标准 API」密钥，并核对该项目的余额和消费限制。
2. 在维护看板的电脑双击 [配置看板AI.cmd](配置看板AI.cmd)。默认选 GLM-5.3-Flash，思考强度为最高档 `max`。还可选择 GLM-5.4、GLM-5.3 或 GLM-5.3-FlashX。电脑需有 Python、Tk、Node 和已登录的 CloudBase CLI。根据[智谱用户协议](https://docs.bigmodel.cn/cn/terms/user-agreement)，免费功能限定个人非商业研究学习使用，业务看板不自动降级到免费模型。
3. 把密钥粘贴到本机窗口，点击「验证并启用」。验证会用一条不含业务资料的短问题调用标准 API。验证成功后，配置器只更新专用函数 dns-board-chat。访问凭据通过进程环境注入，临时配置只有占位符。不会写入前端、命令行参数、聊天记录或仓库。
4. 重新打开侧栏，查看模型名。发送「美国扩展坞 Anker 和 UGREEN 的销量与销售额？」并点击回答末尾的引用。再试「结合上面的结果，下一步该核对什么？」。页面显示模型名只说明后台已配置，实际回答和用量记录才是调用成功的依据。
5. 暂停时用同一窗口「停用并移除密钥」。如有泄露风险，还需立即在智谱控制台撤销旧密钥。云函数管理员能查看环境变量，应限制管理权限。

对于 GLM-5.3-Flash，连通测试和访客提问都按[智谱模型说明](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash)显式发送 `reasoning_effort=max`、`thinking.type=enabled` 和 `thinking.clear_thinking=false`。强度固定在服务端。模型启用后，在本机点击「检查状态」即可核对型号与强度。访客不会收到模型的内部思考内容，计费用量仍包含思考消耗。全站 100 轮限制保持不变。

### 已保存但未启用

点击「检查状态」可以区分未配置、已配置待启用和已启用。待启用时访客仍能查数和联网查原文，网页拿不到密钥，打开看板不会向智谱发请求。待启用状态不会自动改为开启。

如果补充了标准 API 余额且密钥仍然有效，点击「重验云端密钥」。程序读取该看板专用函数的待启用设置，在本机内存中验证原定模型，成功后才开放给访客。若已更换密钥，直接在输入框填入新密钥并点击「验证并启用」。两种方式都无需重新发布网页。切勿在聊天、Git、截图或命令行参数中传递密钥。

依据[智谱错误码](https://docs.bigmodel.cn/cn/api/api-code)，HTTP 429 可能有不同原因。1113 表示标准 API 账户需要充值，1305 表示所选模型访问量过大，1302 表示账户达到速率限制。后两种不需要因该错误充值。重验不通过时保持原有设置，不会反复调用模型。

管理脚本支持 `--status`、`--retry` 和 `--off`。仅在已有安全进程环境的情况下使用 `--from-env` 读取 DNS_GLM_STANDARD_KEY 与可选的 DNS_GLM_MODEL。首次安装时，显式使用 `--stage-from-env` 可在指定模型返回 1113 时保留停用配置，验证通过会启用。该操作拒绝覆盖正在运行的模型。维护程序仅在授权电脑运行，不会上传到静态网站。

## 成本与用量

在维护电脑上双击 [查看看板AI用量.cmd](查看看板AI用量.cmd) 可读取最近七天的汇总。它不查询提问内容，也不触发模型。可核对每日剩余轮数、外部证据数、输入和输出 token、待核请求、已计时的函数计算点数。此读数不包含所有通信和外部费用。

打开 [预算试算.html](预算试算.html) 可离线调整。使用 2026 年 12 月 27 日的[智谱定价](https://docs.bigmodel.cn/cn/guide/start/pricing)、[云函数价格](https://docs.cloudbase.net/cloud-function/v2)、[网关价格](https://docs.cloudbase.net/changelog/announcement/http-gateway-traffic-billing)和[云开发资源点标准](https://buy.cloud.tencent.com/price/tcb)估算。

| 场景 | 每天轮数 | 每轮输入 / 输出 token | 云函数时长 | 新增资源点 / 天 | GLM-5.4 / 天 | GLM-5.3-Flash / 天 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 轻量 | 30 | 1,000 / 300 | 6 秒 | 7.5 | ¥0.49 | ¥0.05 |
| 常规 | 100 | 2,000 / 500 | 12 秒 | 41.3 | ¥3.00 | ¥0.30 |
| 较长 | 100 | 4,000 / 1,500 | 30 秒 | 94.1 | ¥7.40 | ¥0.74 |
| 高负载假设 | 100 | 6,000 / 2,200 | 60 秒 | 179.8 | ¥10.96 | ¥1.10 |

表中假设每轮都使用模型，未命中缓存，输出包含思考消耗。使用自有密钥时，CloudBase 不再按内置模型 token 计费，仍有函数、网关、外网流量、数据库、日志等支出。只统计对话新增用量，排除了原站下载和共享环境其他程序。频繁打开或拒绝的请求仍可能产生网关、函数等费用。模型限流、平台计价变化及超时也会影响账单。

云端是五部门共用的每日 100 轮，按北京时间零点重置。独立联网查证与模型解读都计入，每轮至多一次模型调用。纯本地提问和状态检查不计轮数。全站每分钟最多受理 20 轮，每个来源每分钟 8 轮。入口路由限制单 IP 每秒 3 次。匿名访问没有按人的身份鉴别，共享网络下可能互相影响。上限控制已受理轮数，不能保证账单金额。建议另在智谱侧设置费用提醒。

只保存日期、随机请求编号、按日变化的来源摘要、状态、输入输出 token、耗时和命中外部记录数。只保留最近 31 个自然日的运行记录，在新一天首次受理时清理。业务代码不主动记录问题、回答和 IP 原文。云服务及模型方的运行日志与保留期限遵循各自政策。云端不可用时不绕开额度直接请求模型。

## 数据范围与扩展

标准栏目继续沿用词条注册表、模块编号映射和既有构建流程。注册后通过 NEWS、DDATA._news、REVIEWS、TOPS 或 CAL 输出的公开资讯按查询时的目录读取。资讯键可以用分号分组。公司共用同一个 P 号时，M 编号和公司名称共同限制范围。检索只读标题、公开摘要、日期和来源等已知字段。普通数值指标仍走既有核算与时效规则。改变存储结构或新增新的核算口径时，需提供对应适配与验证。

特殊资讯模块可以在其数据准备好后执行下列注册。此示例只说明字段格式，不是线上数据。

```js
const unregister = window.DNSChatSources.register({
  visibility: 'public',
  id: 'M940',
  title: '行业公报',
  pages: ['marketing', 'product'],
  items: publishedItems.map(row => ({
    title: row.title,
    date: row.iso,
    source: row.publisher,
    summary: row.publicSummary,
    url: row.httpsUrl
  }))
});
// 当模块卸载时调用 unregister()。同编号重新注册会替换上一批。
```

可以按编号、公司名、标题词和产品名查询。每个特殊模块最多索引前 500 条，建议由模块先按发布时间排序。不要把私人输入、隐藏表单、完整客户资料或内部文件注册为公开数据。对话不扫描任意网页正文。部门范围控制的是本次取数，公开静态页面本身没有部门访问控制。

联网补充目前使用深交所与巨潮的五家上市公司公告、欧洲央行参考汇率及 Frankfurter 备源、Anker 与 UGREEN 美国官网产品，以及美通社消费科技快讯。服务器只向固定来源发送证券代码、日期、产品类别等必要查询参数。公告摘要只到标题层级，不读取整份 PDF。品牌官网不作为成交、月销和上新排名依据。选择当前部门、自选指标、招聘或在智联模式时不开放外部搜索。联网记录仅用于本轮，不会覆盖固化数据。

## 部署和复查

前端沿用原有五个页面和单文件构建方式。只在已登记的两个看板在线域名接入后端。离线文件没有云端出站通道，原本的 127.0.0.1 本机解读可单独使用。

后端为 Node.js 20.19 云函数，256 MB、超时 60 秒。模型请求超时 42 秒，最多输出 2,200 token。公开请求不能指定供应商、模型、密钥、取数网址或输出上限。输入输出均有长度限制。证据编号、部分数值、日期和 ASIN 会复查，无法保证所有推断正确，重要结论仍应回到原文。

- 初装前先检查环境和重名资源，再在独立事务中运行 [额度.sql](额度.sql)。表置于独立 schema 中，调用函数只授予服务端角色。[额度验收.sql](额度验收.sql) 只适用于空表，模拟 100 轮并回滚。
- 在 dns-board-chat 目录按锁文件安装依赖。首次在本目录用 cloudbaserc.json 创建指定函数，通过 HTTP 服务绑定 /dns-board-chat-v1，再按 [route.json](route.json) 单独更新此路径的限流。常规维护只更新函数代码，以免用默认关闭配置覆盖已设置的环境变量。不要上传本机的管理程序到静态网站。
- 停用模型不影响基础查数。回退前端时只切换 dns-dashboard/index.html 的旧版本指针。要完全停止对话的云端开销，另停用这一路由。不要动同一环境的其他站点或业务数据。
- 在项目根目录执行 `node --test tests/ai_board_sources.cjs tests/ai_chat_service.cjs`。浏览器回归为 `node tests/ai_chat_browser.cjs 看板`，默认使用受控接口样例。只有加 `--live` 才访问线上并消耗验收轮数。
- [入口/chat.html](入口/chat.html) 单独发布到静态托管的 dns-dashboard/chat.html，不改看板发布指针。运行 `node tests/ai_direct_entry.cjs` 会在全新浏览器会话中检查两个域名的首次访问、部门定位和默认不发送对话。

交互方案参考 [assistant-ui](https://github.com/assistant-ui/assistant-ui) 的会话与来源展示，以及 [Vercel Chatbot](https://github.com/vercel/chatbot) 的服务端模型接入。实现复用了看板的原生对话框，没有嵌入第三方网站、复制其组件或引入新的前端框架。
