# OpenBot 使用手册（面向数据看板构建）

> 适用版本：桌面版 OpenBot 0.78 → 0.79（本机已装，安装包 0.78.0，程序已自动升级到 0.79.0）
> 手册编写日期：2026-11-28。OpenBot 迭代很快，UI 若与手册不符，以官方文档为准（见文末参考资料）。

---

## 1. OpenBot 是什么

OpenBot 是 CopilotKit 团队开源（MIT 协议）的 **自托管 AI 同事（Bot）工作台**。一句话理解：

> 你在里面创建若干个"AI 员工"（Bot），每个 Bot 有自己的**浏览器**、**命令行**、**持久文件目录**和**被授权的工具**，可以定时或按指令替你干活；你能在旁边实时看它操作、随时接管、每一步操作留审计记录。

它和你现有工具的关系：

| 工具 | 定位 | 与 OpenBot 的关系 |
|---|---|---|
| ZCode（本 CLI） | 写代码、改看板工程的主开发 agent | OpenBot 不替代它，可做**跑腿型重复任务**（定时采集、盯网页、整理文件） |
| AutoGLM 浏览器代理 | 手动驱动浏览器采集（如 BOSS 直聘截图） | OpenBot 的 Bot 自带隔离浏览器，可把类似采集做成**定时 Routine**；但强反爬站点仍建议走你现有 AutoGLM + RapidOCR SOP |
| CloudBase 定时任务 | 云端 cron | OpenBot Routine 在你本机跑，适合需要"本机浏览器/本机文件"的任务 |

**对你数据看板的价值**：把"每天/每周要重复做的采集、核对、搬运"做成几个专职 Bot + 定时 Routine，形成本机 agent 集群；审批和审计机制天然契合你对"数据可问责性"的要求（见第 10 节）。

---

## 2. 本机安装现状（2026-11-28 盘点）

| 项目 | 路径 / 值 |
|---|---|
| 主程序 | `G:\openbot\OpenBot\OpenBot.exe`（FileVersion 0.79.0） |
| 桌面快捷方式 | `C:\Users\92145\Desktop\OpenBot.lnk` → 指向上面的 exe |
| 数据/部署目录 | `C:\Users\92145\OpenBot\`（即 `~/OpenBot`） |
| 自动更新器 | `C:\Users\92145\AppData\Local\openbot-updater\`（内含 installer.exe，更新在后台静默完成） |
| 原始安装包 | `C:\Users\92145\Downloads\OpenBot-0.78.0-x64.exe`（可删） |

数据目录目前只有 `Agents\`、`Downloads\`、`Shared\Transfers\` 三个空文件夹，**还没有 `.env` 等部署文件——说明首次设置向导尚未完整走完**（或刚走到一半）。见下一节。

数据目录三个文件夹的用途（后续 Bot 跑起来后会用到）：

- `Agents\` — 各 Bot 的专属空间
- `Downloads\` — Bot 下载文件的落点
- `Shared\Transfers\` — 你和 Bot 之间、Bot 和 Bot 之间传文件的中转站

---

## 3. 首次启动：设置向导怎么走

双击桌面 **OpenBot** 图标。首次运行会依次经过 **Welcome → Account → Install → AI → Start** 五个阶段。这是整个软件最麻烦的一步，走完之后日常使用很轻。

### 3.1 Welcome（欢迎页）
- 打开即自动开始下载：引擎镜像、Podman 安装器、Compose、部署文件、OpenBot 镜像（并行 4 个，带进度条），全部按摘要校验（pin）后缓存。
- **什么都不用点，等下载即可。**

### 3.2 Account（账号）
- 弹浏览器做本地账号登录（桌面版走 CopilotKit Intelligence CLI 的本地登录）；个人版（personal edition）无需团队管理员。
- 需接受一次"本地评估协议"。
- Windows 上此时会装 **Podman（容器引擎）**，按当前用户安装、不要管理员密码；如果系统缺 **WSL2**，OpenBot 会自己触发 Windows 的 WSL 安装——**唯一需要你动手的是 WSL 装完后的重启确认**（OpenBot 不会擅自重启电脑）。

### 3.3 Install（容器引擎）
- 引擎选择顺序：已在运行的 Docker → 曾运行过的 Docker Desktop（会拉起）→ 否则装 Podman 并以 rootful 模式跑。
- 版本底线：Compose ≥ 2.27.2、Docker Engine ≥ 20.10、Podman ≥ 6.1，太旧会自动升级。
- **磁盘要求：预留约 40 GB**（Podman 的 WSL 虚拟磁盘 `ext4.vhdx` 约 40 GB）。G 盘或 C 盘都要有这个余量；装不下时会落到 `%USERPROFILE%\.local\share\containers\`。

### 3.4 AI（模型配置）★关键步骤
- 选一个模型提供商，**填 API Key 或用提供商账号登录**。
- 官方支持 OpenAI / Anthropic / Google（Gemini），官网另宣传可用 Kimi、DeepSeek、Qwen 等——桌面版 UI 里以实际可选项为准。
- 自定义模型端点可用 base URL 覆盖（`OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` / `GOOGLE_GENERATIVE_AI_BASE_URL`），意味着**可以指向国内中转或兼容 OpenAI 协议的任意网关**。
- 密钥安全：Windows 上存 **DPAPI 加密**（不是明文 .env），进程只在环境变量里拿到值，不出现在命令行。

### 3.5 Start（启动）
- 点 Continue 后按顺序：连接本地 Intelligence → 启动 Intelligence → 启动 OpenBot。
- 首次进入前有一项"使用数据上报"勾选（默认勾选，介意可去掉）。
- 之后每次打开直接进主界面；应用自我更新后，第一次 Start 会顺带把部署升到对应版本。

> 卡住了怎么办：绝大多数首次失败是 WSL2 未启用、磁盘不足、或模型 Key 无效。AI 步骤配错了不用重装——回到该步骤换 Key 即可；Start 阶段模型连不上也会引导你回到 AI 步骤。

---

## 4. 核心概念：一个 Bot 由什么组成

OpenBot 把 Bot 拆成 8 个原语、4 组问题（记住这张表，UI 里所有页面都按这个顺序排列）：

| 原语 | 回答的问题 | 在哪里设（全局） | 在哪里设（单个 Bot） |
|---|---|---|---|
| Conversations（会话） | 怎么给它派活 | 侧边栏 | Bot 页面 |
| Routines（例行事务） | 它什么时候自己干活 | 主菜单 Routines | Routines |
| Memory（记忆） | 它知道我什么 | 主菜单 Memory | Memory |
| Skills（技能） | 它会做什么 | 主菜单 Skills | Skills |
| Apps（应用连接） | 它能碰哪些服务 | 主菜单 Connections | Apps |
| Computer（电脑） | 它在哪浏览/跑命令/存文件 | Settings → Computer | Computer |
| Approvals（审批） | 它什么时候必须先问我 | Settings → Approvals | Approvals |
| Activity（活动审计） | 它干过什么 | Settings → Activity | Bot 页面 |

**Setup（设置）= 名字 + 角色描述（role description）**。角色描述是每次运行都会携带的常驻提示词，改完下一次运行生效。

默认你会得到一个 **Personal Assistant**（通用助手）。官方建议：**当一项工作有独立的来源、节奏或规则时，才另建专职 Bot**——这就是"agent 集群"的建队原则。

---

## 5. 创建你的第一个 Bot

1. 打开主界面，进入 **/bots** 页（侧边栏 Bots/Agents 入口）。
2. 点新建 Bot，填写：
   - **name**：英文短名（如 `collector`）
   - **title**：显示名（如 `数据采集员`）
   - **role description**：角色描述——这是最重要的字段，写清楚职责、边界、输出格式
   - **visibility**：private（仅自己）/ public（部署内所有人）
   - **endpoint**（可选）：留空 = 用内置 Bot（按角色描述在服务端运行）；填 AG-UI 地址 = 接外部 agent（见第 8 节）
3. 建好后进入该 Bot 页面，从 **Setup** 里继续编辑完善。
4. 在会话里发一条消息测试它是否正常响应（能回复说明模型、引擎都通了）。

**给数据看板建队的角色描述示例**（可直接改用）：

```text
你是"数据采集员"。职责：按既定 SOP 从指定网页/接口采集数据，
输出为结构化 CSV + _meta.json（记录来源URL、采集时间、原始快照路径）。
铁律：不修改历史数据文件；采集结果一律写入新文件；
对拿不准的字段填"待核对"而不是猜；每次采集结束输出本次清单摘要。
```

---

## 6. Bot 的"电脑"：浏览器、命令行、文件

在 **Settings → Computer**（或单 Bot 的 Computer）里配置：

- **浏览器**：每个 Bot 一个容器化 Chromium + 独立浏览器 profile。隔离环境意味着登录态、Cookie 互不污染；标记 **Isolated** 的 Bot 获得专属容器。
- **命令行**：Bot 可在容器里跑 shell 命令（适合跑你的 Python 脚本——注意容器内不是 miniforge，需自带依赖或走挂载方案）。
- **持久文件**：Bot 有自己的 `/workspace`；你也可以**授权它访问本机的指定文件夹**（比如把 `E:\...\数据看板构建\` 下某个数据目录挂给它，只挂需要的、只读优先）。
- **人机接力**：页面需要 passkey / 手机验证码时，界面上**你接管操作那一步，再交还给它**，全程被录制为事件（`computer.control_taken`）。

---

## 7. Apps 与 MCP 工具

**Connections**（主菜单）里统一连接外部服务，连接一次、各 Bot 复用；基于 Key 的服务从 **Vault**（凭据库）取密钥——**Bot 本身永远看不到密钥明文**，OpenBot 替它填入页面或登录。

- **受治理 MCP 目录**：Google Drive、Notion、网页研究（Parallel / Exa / Firecrawl）等；通过 **Composio** 可代理数百个应用（Arcade 为替代选项）。
- **自建 MCP 服务器**：支持按 URL 添加（MCP by URL）。目录内工具分读/写两类；**未知来源或自定义服务器的工具一律按"写"对待**——即默认需要审批。
- **授权粒度**：按 Bot 授予（per-Bot grants），最小化原则。

对你的场景，最有用的可能是：网页研究类工具 + MCP by URL 接你自己的数据服务；Sorftime 等 API 类数据源也可作为"读"工具接入候选。

---

## 8. Agent 集群：多 Bot 协作与外部 agent 接入

这是你说的"用 openbot 构建 agent 集群"的两条路：

### 8.1 站内多 Bot（低门槛，先用这条）
- 一个**会话里可以同时放多个 Bot**，各自认领职责内的工作（"每个 Bot 做属于它那份活"）。
- Bot 的 Setup 页里可配置**它把工作转交给谁**（"who it hands work to"），形成流水线：如 采集员 → 核对员 → 看板维护员。
- Bot 之间通过 `Shared\Transfers\` 传文件。
- 记忆与技能按 Bot 独立积累：专职 Bot 干得越久越熟，你"只需教一次"。

**建议编队（数据看板场景）**：

| Bot | 职责 | Routine 建议 |
|---|---|---|
| 采集员 | 按 SOP 采集外部数据源 → CSV + _meta.json | 每日/每周定时 |
| 核对员 | 比对新数据与溯源表，标出"待核对"项，产出差异报告 | 跟在采集后 |
| 看板维护员 | 把已核对数据按注册表契约更新进看板工程（改动须经你审批） | 手动触发为主 |

### 8.2 接入外部 agent（AG-UI 协议）
任何暴露 **AG-UI endpoint** 的 agent 都能注册成一个 Bot。官方有现成适配：LangGraph、CrewAI、Mastra、Pydantic AI、LlamaIndex、Agno、Claude Agent SDK、Google ADK、AWS Strands、OpenAI Agents 等。

两种注册方式：

- **UI**：/bots 建 Bot 时填 endpoint + 可选的 write-only 授权 header。
- **YAML**（agents.yaml，放租户包的 `agents/` 目录后重启生效）：

```yaml
agents:
- id: collector
  name: Collector
  title: 数据采集员
  role_description: 按SOP采集数据并产出CSV与_meta.json。
  type: remote-agui
  endpoint: http://collector.local/ag-ui
```

注意：内网/私有地址需在环境变量 `AGENT_ENDPOINT_ALLOWED_HOSTS` 中放行（如 `AGENT_ENDPOINT_ALLOWED_HOSTS=collector.local,10.0.0.42:9000`）；云厂商元数据地址无条件拒绝。保存前可先测连通性（test-connection 接口）。

### 8.3 Routines：定时任务
Routine 四要素：**What**（指令）、**Starts**（定时/事件/立即一次，可多触发器）、**Does**（在审批约束内行动，或只报告不动手）、**Until**（你叫停，或达成结果自动结束）。
- 有明确结果态的 Routine = **goal（目标）**；只汇报不执行的 = **check-in（签到汇报）**。
- 报告会回到你发起它的那个会话里。
- **调度底线：最短间隔 15 分钟，最多同时启用 20 个**——设计看板采集频率时按这个约束来（这正好匹配你现在"双自动化 paused、人工采集为主"的节奏，可先从每日一次的 check-in 型 Routine 起步）。

---

## 9. Skills 与 Memory

- **Skills（技能）**：用 `/` 调用。三种来源——你手写；**你演示一遍**（"Teach a Bot"页会录下你的操作步骤，之后 Bot 照做）；OpenBot 从对话中提议。技能在 Skills 页审核后发布。**适合把你的采集 SOP 固化成可复用技能**。
- **Memory（记忆）**：你添加的事实（fact）共享给所有 Bot；Bot 自己学到的事实只属于它。（个人版 UI 暂未开放 Memory 管理，后续版本会补。）
- **Vault（凭据库）**：你保存的登录/Key 集中管理，Bot 永远只见代填不见明文。

---

## 10. 审批、审计与数据可问责性（重点）

你一直担心"AI 静默出错被当真讲出去"。OpenBot 的机制恰好是为此设计的，建议全部用满：

1. **Approvals（审批规则）**：发送、分享、发布、删除**永远先问你**；支付类操作**永远移交人工**；其余操作可选"放行常规改动"或"每次都问"。**建议初期把写文件/跑命令都设成"每次都问"，跑顺一批后再放宽到只审关键动作。**
2. **Activity（活动审计）**：每次浏览器/文件/命令动作经过网关：解析目标 → CEL 策略评估（**默认拒绝、失败即关闭**）→ 写审计行 → 才执行。Bot 干过的每一步都有据可查，可直接作为你溯源证据链的补充。
3. **实时观看与接管**：Bot 操作浏览器时可全程旁观，随时接管。
4. **组合建议（与看板 SOP 衔接）**：采集员 Routine 设为 check-in 型（只产出文件与报告，不碰看板工程）→ 核对员产出差异清单 → 你人工确认后，才让看板维护员动工程文件。这样"进看板的数据必经人工确认"这条红线由产品机制而非自觉来保证。

---

## 11. 安全与注意事项清单

- [ ] 模型 Key 只在 AI 步骤填写，不要写进任何 .env 或聊天里（`.env` 里唯一会覆盖加密存储的是 `COMPOSIO_API_KEY`）。
- [ ] 给 Bot 挂载本机文件夹时**最小化授权**，数据源目录优先只读。
- [ ] 敏感站点（如带登录态的招聘站）不要让 Bot 长期持有会话；用"人机接力"处理验证码步骤。
- [ ] 卸载/重置方法：卸载用 `G:\openbot\OpenBot\Uninstall OpenBot.exe`；彻底重来 = 删 `~/OpenBot` + 清理 `openbot-desktop` 容器/卷 + `copilotkit local delete` + `copilotkit logout`。
- [ ] OpenBot 会自我更新（`openbot-updater`），大版本升级后第一次启动稍慢属正常。

---

## 12. 进阶部署形态（了解即可，现阶段用不上）

| 形态 | 适用 | 要点 |
|---|---|---|
| 桌面版（你现在用的） | 单人本机 | 自带 Podman/Docker 编排，零运维 |
| 源码运行 | 二次开发 | 需 WSL2 + Bun 1.4+ + Docker + CopilotKit 账号；`bash scripts/start.sh` 后开 `localhost:3010` |
| Docker 单容器 | 小服务器 | `docker run -p 3001:3001 --env-file .env -e EMBEDDED_POSTGRES=on -v openbot-data:/var/lib/postgresql ghcr.io/copilotkit/openbot:latest` |
| Kubernetes | 团队 | Helm chart `openbot-bundle` / `openbot` |

许可注意：应用模板 MIT；CopilotKit Intelligence（持久记忆/线程）单独授权，本地/试用许可免费。

---

## 13. 常见问题

**Q：打开后卡在下载/安装？**
多半是 WSL2 未启用或磁盘不足（需 ~40GB）。按 3.2/3.3 节处理；WSL 装完需手动重启一次电脑。

**Q：Bot 不回复/报模型错误？**
回到 AI 设置换 Key 或换 base URL。国内网络直连 OpenAI/Anthropic 不通时，配兼容 OpenAI 协议的中转网关（`OPENAI_BASE_URL`）。

**Q：Bot 能用我 miniforge 里的 Python 吗？**
Bot 的命令行在 Linux 容器里，不是 Windows 宿主机。要么把脚本连同依赖打进容器方案，要么让 Bot 只做"浏览器 + 文件"层的工作，重计算仍由你本机 `F:/miniforge3/envs/myenv1/python.exe` 执行（例如让 Bot 产出采集文件，你用本机脚本加工）。

**Q：删除 Bot 会丢数据吗？**
软删除：Bot 停止运行，既有会话保留可读。隐藏（hide）只是从你的列表移除。

**Q：和 CloudBase 上的看板定时任务冲突吗？**
不冲突。OpenBot Routine 在本机跑，适合需要本机浏览器/文件环境的采集；云端 cron 继续负责部署侧任务。两者可通过文件（git 仓库）汇合。

---

## 14. 参考资料

- 官网与下载：https://open.bot （浏览器版入口 https://my.open.bot/）
- 源码仓库：https://github.com/CopilotKit/OpenBot
- 文档索引（仓库内 docs/README.md）：架构、配置、coworkers、routines、agent-frameworks、MCP by URL、approvals 等
- AG-UI 协议与各框架集成：https://docs.ag-ui.com/introduction#supported-integrations
- 商用治理视角（审批与管控设计意图）：https://www.copilotkit.ai/blog/openbot-for-business-the-controls-it-asks-for-before-an-ai-agent-goes-live
- AWS 上的模块化部署架构参考：https://builder.aws.com/content/3Ly0pjreiHkWK7pFkvuosyG2qf2/building-a-modular-ai-agent-platform-on-aws-openbot-architecture-mcp-and-cloud-native-infrastructure

---

## 附：建议的上手路径（两周节奏）

1. **第 1 天**：走完首次设置向导（第 3 节），确认 Personal Assistant 能对话。
2. **第 2–3 天**：建"采集员"Bot（第 5 节），挂载一个测试文件夹，让它抓一个简单公开页面存 CSV，全程开审批。
3. **第 1 周内**：把一条你现成的采集 SOP 用 "Teach a Bot" 演示成 Skill；配一个每日 check-in 型 Routine（第 8.3 节）。
4. **第 2 周**：加"核对员"，配置 采集员→核对员 的转交；验证 Shared\Transfers 文件流转与 Activity 审计记录。
5. 之后再考虑：MCP 工具接入、AG-UI 外挂 agent、发布到团队。
