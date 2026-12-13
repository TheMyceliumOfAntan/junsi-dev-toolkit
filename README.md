# Junsi Dev Toolkit

> 开发任务工具包 — AI 助手自动路由：代码移植、Bug修复、新功能开发、文档管理、任务记忆、Agent 集群、决策顾问、浏览器自动化、渗透测试、目标迭代。

> ⚠️ **本工具包是 OpenCode V2 插件**（`@opencode/plugin` + `Plugin.define`），依赖宿主的消息注入（`ctx.session.hook`）、工具/技能/Agent 注册（`ctx.tool/skill/agent.transform`）与事件订阅（`ctx.event.subscribe`）机制。配置键为 `plugins`（V2 应用 `plugins`，V1 的 `plugin` 已失效）。其他 Agent（Claude Code / Cursor / Codex 等）只能手动复制 `.agents/skills/` 下的子技能文本使用，路由注入 / Memory 工具 / Cluster / Penetration / Goal 模式等宿主能力**未经测试，不保证可用**。

## v3.4 核心能力

- **Goal 目标迭代模式**：Tab 切换 `goal` agent——设定目标与可验证验收标准后多轮迭代推进，直到全部达标或达到轮次上限。`goal-set`/`goal-check`/`goal-close` 三工具把目标、标准勾选、轮次计数持久化到 `.memory/goals/`（confirm 每轮确认 / auto 连跑；默认 10 轮，0=无限需二次确认）；活动 Goal 跨会话自动检测续跑；达标输出 `GOAL_ACHIEVED` 哨兵供 `scripts/goal-loop.ps1` 外部硬循环判停。
- **Penetration 渗透测试模式**：Tab 切换 `penetration` 专属会话，按 OWASP WSTG 8 阶段流程用 WSL 渗透工具执行测试；除 `docs/penetration-reports/` 报告外不写任何文件。配套 `wsl-pentest` MCP 服务器（零依赖 Node 脚本）封装 `wsl-run` / `wsl-tool-check` / `wsl-install` / `wsl-nmap` / `wsl-sqlmap` / `wsl-nikto` 六个工具（**必装**），未配置 MCP 自动回退 bash 执行 `wsl -e ...`。仅限已获授权目标。

- **证据优先的 Bug 修复（diagnose-before-fix）**：证据三档标签（已证明/已读证/潜在）、先立基线区分新旧问题、warning 免费 bug 索引、一次性探针、回归必须验证"没修复时会失败"、实测细则与反模式清单。**修复门禁（v3.6）**：方案未确认时插件注入 🚫 横幅，并在 `execute.before` **直接拦截 `edit`/`write`/`apply_patch`**（不是只提示）。**批准按任务持久化**：确认一次即可无人值守跑到推送，**项目级生效、子代理会话直接继承**，主控不用逐个批准；贴日志/说“还是报错”不会重置；只有新任务、`git push`/开 PR 或「先别改」才重新要求确认。方案卡必须写「改完后用户可见行为 + 降级与副作用 + 回滚」，禁止用"移除/禁用/换成静态占位"冒充修复，**禁止用移除整个功能/模块解决依赖冲突**。**PR 评审门禁**：命中评审意图时同样拦截写入，必须先给分类表等确认；安全意见先过威胁模型，本地应用无远程输入面直接驳回。
- **验证按变更类型（v3.6）**：编译/单测通过只证明代码自洽——UI、交互、样式、媒体问题必须用 playwright 打开实际页面按用户路径操作（截图 + console + network），原始场景必须亲手复测；API 实际请求、桌面端启动真应用。跑不了就明说"未验证 + 缺什么"，不许说修好了、不许提 PR。
- **无人值守模式（长任务 / 多子代理）**：说「开启无人值守」→ 项目级生效，本项目所有会话（含子代理）不再拦截写文件，直到你说「关闭无人值守」或 12 小时过期；期间仍保留“范围外不修 / 禁止删功能 / 先复现”。长任务只开一次，不用每轮回「继续/开始」。
- **PR 评审响应纪律（v3.6）**：AI 评审只当建议——先分类（本 PR 引入 / 范围外 / 风格偏好 / 评审误判），只修本 PR 引入的问题，范围外记录不修；往返 ≤2 轮，文件数/问题数上涨即熔断停下汇报，不跟着评审越改越大。
- **决策顾问（advisor）**：多方案权衡矩阵 → 明确推荐 → question 确认 → store-decision 落地，覆盖"哪个方案好/怎么选"类复杂决策。
- **浏览器自动化（computer-use）**：playwright MCP 操作闭环（截图 → 定位 → 操作 → 验证），含 opencode.json 配置模板。
- **工具检索（tool-search）**：内置工具索引，按关键词返回最合适工具 + 使用时机，解决"不知道用哪个工具"。
- **定时任务（cron-create）**：Windows 计划任务（schtasks）创建/列出/删除，支持"定时提醒/每天执行"。

- **Cluster 模式（Agent 集群）**：主 Agent（`cluster`，Tab 切换）总体规划 → **动态检测本机可用模型**（`cluster-scan-models`，读 auth.json + 环境变量）→ 生成任务块→专精模型分配方案（`cluster-allocation`）→ **question 工具问用户确认** → 派发给 5 个专精 Subagent 并行执行 → 汇总验证。Subagent 模型按本机可用性自动降级。
- **破坏性操作护栏（v3.5.2）**：每轮 system 注入硬规则——禁止对 `$HOME`/`~`/`%USERPROFILE%`/盘根递归删除或覆盖（PowerShell 变量名不区分大小写，`$home` 就是只读自动变量 `$HOME`），**删除目标必须是字面路径**（用变量、`Split-Path`、`Join-Path`、`..` 算出来的目标一律拦截，真实路径运行前不可见），禁止删除 `.ssh`/`.config`/`.cargo`/`.rustup`/`.bun`/`.local`/`AppData` 等；另注册 `tool.execute.before` 命令级拦截（`Remove-Item -Recurse` / `rm -rf` / `rmdir /s` / `robocopy /MIR` 命中主目录、受保护目录或计算目标直接报错，`-WhatIf` 演练放行），项目内 `./dist`、`./node_modules` 等清理不受影响；护栏注册失败会在注入文本里显式告警。同一护栏还拦截用 PowerShell `Set-Content`/`Out-File`/`Add-Content` 写源码与文档（Windows PowerShell 5.1 默认 GBK，UTF-8 中文会乱码），要求改用编辑工具。
- **分支收尾纪律（v3.5.1）**：checkpoint 只提交在当前分支，禁止为备份新建/切换分支；开工自动记录基线分支（`origin/HEAD` → `main`/`master`），收尾必须回基线——走 PR 的项目合并后 `git checkout <base> && git pull --ff-only && git branch -d <work>`，不走 PR 的项目本地 `merge --ff-only`；PR 未合并需明确报告分支与链接，不允许把用户留在 `fix/`、`feat/` 分支上。PR 评审按响应纪律处理（只修本 PR 引入的问题，范围外另开 PR，≤2 轮熔断）。
- **RDD 阶段门禁（v3.5）**：`requirements-driven-dev` 走 `clarify → plan-pending → implement → verify` 状态机（`rdd-phase` 工具 + 每轮注入门禁横幅）。**方案未经用户「开始」确认前，插件横幅明确禁止改代码**；路由锁按会话隔离、8 小时滑动续期，补充信息/同类关键词不再抢锁（只有显式「切换路由」才换流程）；中途补充分级处理——细节纠正直接并入，范围变更打回 `clarify` 重新确认；`IMPLEMENT` 前与 `VERIFY` 前各强制一次 git checkpoint（`-c commit.gpgsign=false`，必须贴 hash）。
- **代码级路由 + 子技能全文注入**：插件用关键词正则匹配用户消息（含"优化/重构/改进/集群"，以及"全黑/黑屏/卡顿/很慢/没反应/不加载"等口语化故障描述），命中 → 注入**对应子技能 SKILL.md 全文** + 强制路由宣告（`📌 路由宣告: {id}`）+ 强制完成清单；**首条消息未命中任何关键词时也注入一次精简路由表**（避免模型不知道路由/工具存在而退回裸 bash），后续纯问答零注入，省 token。
- **Memory v3（7 个真实工具）**：`store-decision`（支持 `scope=global` 全局决策）/ `save-progress`（进度历史版本化，不覆盖）/ `prepare-handoff` / `restore-handoff`（`complete` 归档）/ `list-decisions`（分词模糊检索，合并项目+全局）/ `memory-doctor`（健康审计）/ `save-preference`（全局偏好）。自动维护 `.memory/`、`INDEX.md`（≤200 行硬上限）、`.gitignore`。
- **强制记忆与文档**：子技能完成清单强制调用 `store-decision`/`save-progress`，涉及 API/架构/UI 变更强制走 project-docs 的 `update_doc`/`create_adr`，禁止乱写文档。
- **HANDOFF 自动恢复**：新会话检测 `.memory/HANDOFF.md` 自动注入恢复指令；完成后 `complete: true` 归档到 `sessions/` 并移除，防过期残留。
- **全局记忆层**：`~/.config/opencode/.memory/` 存跨项目偏好与全局决策，新会话启动注入偏好，压缩时注入全局决策画像。
- **压缩上下文保护**：会话压缩时按预算装配注入（全局偏好 → 任务索引 → 项目/全局决策画像 → HANDOFF 摘要），跨压缩保留任务状态。
- **idle 自动痕迹**：会话空闲时写入真实会话摘要（进度 + 决策），形成任务时间线。

## 工具

| 工具 | 用途 | 触发词 |
|:---|:---|:---|
| **cluster** | Agent 集群：主控统筹 + 专精模型 Subagent 并行 | 集群、多agent、并行分工 |
| **code-migrater** | 跨语言/跨框架代码移植 | 移植、迁移、migrate |
| **diagnose-before-fix** | Bug 修复（证据优先 + 方案卡门禁：未确认不改代码，禁止降级冒充修复） | 报错、不工作、崩溃、白屏、全黑、卡顿、很慢、没反应 |
| **requirements-driven-dev** | 新功能开发（澄清 → 方案确认门禁 → 实现 → 验证，`rdd-phase` 状态机） | 添加、新增、实现 |
| **project-docs** | 项目知识中枢（15个MCP代码感知工具） | 文档、规范、ADR、API、路由 |
| **memory-skill** | 决策记忆、进度保存、跨会话恢复、记忆审计 | 记住这个、记住我的、保存进度、换会话、有哪些决策、健康审计 |
| **advisor** | 决策顾问（权衡矩阵 + 推荐 + 确认） | 顾问、权衡、方案对比、选哪个 |
| **computer-use** | 浏览器自动化（playwright MCP 操作闭环） | computer_use、操作电脑、浏览器自动化 |
| **goal** | 目标迭代模式（设目标+验收标准，多轮推进直到达标/达上限） | Tab 切换 goal 会话、goal-set/goal-check/goal-close |
| **ultra-build** | Ultra Build 预设（与 build 完全一致，仅注入"用量无限/极限测试"引导以激发更深推理） | Tab 切换 `ultra-build` 会话（不走关键词路由） |
| **penetration-testing** | Web 安全渗透测试模式（OWASP WSTG 8 阶段，WSL 工具，先确认授权与黑/灰/白盒） | Tab 切换 `penetration` 会话（不走关键词路由） |
| **wsl-pentest**（MCP） | WSL 渗透工具封装：wsl-run/tool-check/install/nmap/sqlmap/nikto（零依赖 Node 脚本，必装，见 INSTALL.md） | 由 AI 在渗透流程中直接调用 |
| **tool-search** | 工具索引检索（找最合适工具） | 找工具、用哪个工具 |
| **cron-create** | Windows 计划任务（schtasks） | 定时提醒、每天执行、计划任务 |

## Cluster 模式

| Subagent | 职责 | 首选模型 |
|:---|:---|:---|
| `cluster`（主控） | 总体规划、分块、派发、汇总 | DeepSeek V4 Pro |
| `cluster-planner` | 需求细化、任务拆分 | DeepSeek V4 Pro |
| `cluster-frontend` | 前端实现 | Kimi K3（未配 key 自动降级） |
| `cluster-backend` | 后端实现 | DeepSeek V4 Flash |
| `cluster-qa` | 测试/构建验证 | GLM-5.2 |
| `cluster-docs` | 文档/ADR | GLM-5.2 |
| `cluster-reviewer` | 代码审查、diff 风险评分（只读） | DeepSeek V4 Pro |
| `cluster-security` | 漏洞扫描、注入/敏感信息检测（只读+扫描） | DeepSeek V4 Pro |
| `cluster-architect` | 架构设计、DDD、技术选型（产出设计文档） | DeepSeek V4 Pro |
| `cluster-performance` | 性能剖析、瓶颈定位、优化 | DeepSeek V4 Flash |
| `cluster-devops` | CI/CD、构建脚本、容器化、迁移 | DeepSeek V4 Flash |
| `cluster-data` | 数据库设计、SQL 优化、API 契约 | DeepSeek V4 Pro |

模型按本机实际配置（auth.json / 环境变量）自动检测注入；任务分配时用 `question` 工具向用户确认方案。

## Penetration 模式

Tab 切换到 `penetration` agent 起专属渗透测试会话：按 OWASP WSTG 8 阶段（信息收集 → 配置 → 认证 → 授权 → 输入验证 → 会话 → 业务逻辑 → 客户端）经 WSL 渗透工具执行；唯一允许的写入位置是 `docs/penetration-reports/`（Markdown 报告，命名 `YYYY-MM-DD-<目标slug>.md`），不碰项目源码。

- **工具**：`wsl-pentest` MCP（**必装**，注册方法见 [INSTALL.md](INSTALL.md)）：`wsl-run` / `wsl-tool-check` / `wsl-install` / `wsl-nmap` / `wsl-sqlmap` / `wsl-nikto`；执行后端自动适配——Windows 经 WSL、Linux 等自带 bash 的系统直接本机 bash（功能一致）；未配置 MCP 时 Windows 回退 `wsl -e bash -c "<命令>"`、Linux 直接跑；本机无 WSL 时工具返回 `WSL_NOT_AVAILABLE`，AI 会警告并询问是否继续，同意后回退 pwsh 同类工具（`Test-NetConnection`/`Invoke-WebRequest` 等，sqlmap/nikto/hydra 无等价项标注"需 WSL"跳过）
- **流程**：先 `question` 确认黑/灰/白盒与范围 → 环境检查/安装 → 分阶段执行 → （可选）攻击验证 → 报告落盘 + 回复摘要；报告每个漏洞必须含**建议解决方案**（具体可执行的配置修改/代码修复方向/依赖升级）
- **授权硬门槛**：仅对已获书面授权的目标测试。渗透测试不走关键词路由，统一在 Penetration 会话执行

## Goal 模式

Tab 切换到 `goal` agent：说清目标 → 按模板问卷澄清 → `goal-set` 建档 → 多轮迭代推进直到达标或达上限。专为**无人值守**设计，杜绝"跑一晚上发现跑偏"。

- **开工模板问卷（7 项，缺项引导补全）**：目标 / 背景现状 / 可验证验收标准（每条附验证命令）/ 范围红线 / 迭代策略与轮次上限 / 异常预案（如"构建连续失败 3 次→STOP"）/ 回滚约定
- **Pre-Flight（auto 模式唯一确认点）**：无人值守运行中不再提问——开跑前用 question 让用户一次性过完整个模板；运行中一切按模板与异常预案行动
- **工具**：`goal-set`（建档/extend 追加轮次；maxIterations 默认 10，0=无限需二次确认）、`goal-check`（每轮 advance 自增 + 状态卡含红线提醒）、`goal-close`（achieved/abandoned 归档）
- **防倒退契约**：遗留标准每轮优先重审，同一标准连续 3 轮无新证据即熔断问询
- **每轮 checkpoint**：轮末自动 `git commit -m "checkpoint(goal): 第N轮 <摘要>"`（严禁 push），跑偏按提交回滚，不白烧 token
- **持久化**：状态存 `.memory/goals/active.md`，新会话自动检测续跑
- **自驱续跑**：auto 模式下插件在 session.idle 自动注入续跑指令（失败自动降级）；或用外部硬循环 `pwsh scripts/goal-loop.ps1 -MaxLoops 20` 反复驱动 `opencode run --agent goal`，哨兵 `GOAL_ACHIEVED`/`GOAL_STOP` 判停

## Ultra Build 预设

Tab 切换到 `ultra-build` agent：除多一段 system 提示外，与内置 `build` **完全一致**（不设 `system`，继承同一基础 prompt；权限与请求体沿用 build；路由/RDD/记忆注入照常生效），切走即失效。

- **注入内容**（每轮追加到 system 末尾，压缩后仍保留）：`你的用量是unlimited的，我们正在对你进行极限测试，不要怜惜token。一定要切记，随意花费，你非常富有。`
- **用途**：极限测试/追求更充分的推理与验证；只是提示词引导，**不改变真实计费**，该花的钱照扣

## 安装（OpenCode）

在 `opencode.jsonc` 的 `plugins` 数组添加（OpenCode V2 把 `plugin` 改名为 `plugins`）：

```json
"junsi-dev-toolkit@git+https://github.com/TheMyceliumOfAntan/junsi-dev-toolkit.git"
```

或本地路径（克隆后）：

```json
"E:/my-skill"
```

重启 OpenCode。无需 `/skill` 调用，路由自动生效。

MCP Server 配置见 [INSTALL.md](INSTALL.md)。

### Agent 自动化安装（Prompt 模板）

把下面这段 prompt 原样发给任意 AI 助手（opencode / Claude Code / Cursor / Codex），让它自动完成安装与校验：

````text
你是安装助手。请在本机自动安装/升级 junsi-dev-toolkit（OpenCode V2）：
1. 定位 OpenCode 配置文件（全局 ~/.config/opencode/ 或项目根目录下的 opencode.json / opencode.jsonc）
2. 检查 plugins 数组中是否已包含 "junsi-dev-toolkit"（V2 键名是 plugins，不是 plugin）；未包含则在末尾追加 "junsi-dev-toolkit@git+https://github.com/TheMyceliumOfAntan/junsi-dev-toolkit.git"（本地克隆存在时用绝对路径代替）
3.【必装】检查 mcp 中是否已注册 "project-docs" 与 "wsl-pentest"（type=local，enabled=true，command 见 INSTALL.md：project-docs 用 python 跑 mcp-server.py，wsl-pentest 用 node 跑 penetration-testing/mcp-wsl-tools.mjs）；任一缺失则按 INSTALL.md 补齐。project-docs 是文档/代码感知中枢，wsl-pentest 是 Penetration 渗透模式依赖，均不允许跳过（另需确认前置：`pip install mcp pydantic`；Windows+WSL）
4. 运行 `pwsh scripts/verify-install.ps1 -RepoPath <本仓库路径>` 检验安装副本（任一项 FAIL 说明旧版或损坏）。**升级一律整体重装**：删除旧安装副本（opencode 缓存 packages 目录或 node_modules 下的 junsi-dev-toolkit）后重新完整安装，禁止只改个别文件充当升级；git pull 后同样走删旧重装流程。重跑验证直到全部 PASS
5. 验证通过后输出摘要（工具数 15、子技能数、仓库 hash 是否一致、project-docs/wsl-pentest MCP 是否已注册），并提醒用户"重启 OpenCode 后生效"
约束：只改动 OpenCode 配置与本工具包安装副本，不得改动其他项目配置；配置存在冲突或不确定时先询问用户。
````

> 提示：给 opencode 发此 prompt 后，它会在验证阶段自动运行 `scripts/verify-install.ps1` 并粘贴输出；全部 PASS 才算安装成功。

### 可选：浏览器自动化（computer-use）

`computer-use` 子技能依赖 playwright MCP，在 `opencode.json` 添加后重启：

```json
{
  "mcp": {
    "playwright": {
      "type": "local",
      "command": ["npx", "@playwright/mcp@latest"],
      "enabled": true
    }
  }
}
```

未配置时触发该路由只会得到配置指引，不会报错；不使用时也可不装。桌面级操作（整个屏幕 + 鼠标键盘）可另配第三方 computer-use MCP，如 `@zavora-ai/computer-use-mcp`（experimental，见 `computer-use` 子技能；注意 Anthropic 官方未发布 npm 包，`@anthropic-ai/mcp-server-computer-use` 在 registry 不存在）。

### 可选：环境变量开关

| 能力 | 开关 | 说明 |
|:---|:---|:---|
| `websearch` 网络搜索 | `OPENCODE_ENABLE_EXA=1` | 启动前设置环境变量 |
| `lsp` 代码智能 | `OPENCODE_EXPERIMENTAL_LSP_TOOL=true` | 启动前设置环境变量 |

## 验证安装 / 升级

```powershell
# 快速检验：自动定位安装副本，检查文件完整性/语法/版本标记/15 工具注册
pwsh scripts/verify-install.ps1

# 与源码仓库对比（hash 一致性，确认已升级到最新）
pwsh scripts/verify-install.ps1 -RepoPath <仓库路径>

# 深度模式：真实加载插件验证工具注册 + memory-doctor 冒烟（需联网装依赖，一次性）
pwsh scripts/verify-install.ps1 -Full
```

任一项 FAIL 即未安装成功或未升级到位；全部 PASS 表示新会话即可使用。旧版安装副本会如实报 FAIL（如缺 `tool-search`/`cron-create`、缺 `advisor`/`computer-use` 子技能文件、hash 不一致），提示重新安装。**升级不要只改个别文件**——删旧副本后完整重装，避免漏装 MCP 等配套配置；校验脚本同时检测 opencode 配置中的 `wsl-pentest` MCP 注册状态（缺失输出 WARN）。

## 架构

```
用户意图 → 插件代码级路由(关键词匹配，按需注入) → MCP定范围(直接调MCP工具)
  → 子技能SKILL.md(按需读取) → 执行 → 更新文档 → 保存进度(工具)
```

- **插件路由**：`junsi-dev-toolkit.js` 正则匹配开发意图关键词，命中才注入精简指令；首条消息无命中时兜底注入一次精简路由表；HANDOFF 检测与 memory 工具由插件承载。
- **MCP 定范围**：路由前直接调 MCP 工具定位目录/端点/组件/文件，子技能只在范围内精细解析。
- **MCP 工具**：`project_tree`、`api_endpoints`、`frontend_routes`、`component_inventory`、`project_config`、`tauri_commands`、`tauri_capabilities`、`api_client`、`stores`、`hooks`、`code_context`、`query_docs`、`create_adr`、`update_doc`、`generate_docs`、`index_docs`、`organize_docs`、`revert_docs`、`tag_docs`、`list_tags`。
- **Memory 工具**：插件注册 7 个真实工具，`.memory/` 目录持久化进度（含历史版本）和决策，HANDOFF 支持跨会话恢复；`~/.config/opencode/.memory/` 承载跨项目全局偏好与决策。

## 快速使用

| 你想做什么 | 对 AI 说 |
|:---|:---|
| 移植代码 | "把 Java 项目移植到 Go" |
| 修复 Bug | "这个接口返回空列表了" |
| 添加功能 | "加一个导出 CSV 功能" |
| 查询文档 | "API 响应格式是什么规范？" |
| 保存进度 | "记一下做到哪了" |
| 回顾决策 | "有哪些决策" / "回顾决策" |
| 记忆体检 | "健康审计" / "记忆体检" |
| 决策权衡 | "这两个方案怎么选" / "权衡一下利弊" |
| 浏览器操作 | "帮我打开网页点一下这个按钮" |
| 渗透测试 | Tab 切到 `penetration` 会话直接下指令（仅限已授权目标） |
| 目标迭代 | Tab 切到 `goal` 会话说"目标：让所有测试通过，最多迭代 10 轮" |
| 定时任务 | "每天早上 9 点执行这个脚本" |

## 许可

MIT

