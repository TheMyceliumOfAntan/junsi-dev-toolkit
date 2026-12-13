---
name: junsi-dev-toolkit
description: 开发任务工具包。根据用户意图自动路由到专用子工具：移植代码 (code-migrater)、修复Bug (diagnose-before-fix)、添加新功能 (requirements-driven-dev)、文档管理 (project-docs)、上下文记忆 (memory-skill)。路由由 OpenCode Plugin 代码级匹配并注入精简指令，本文件为兜底路由表。
---

# 开发任务路由（junsi-dev-toolkit Plugin）

所有开发任务先按路由表匹配，**无需 `/skill` 调用**。路由后读对应的子技能文件获取详细步骤。

> **v2.1 机制**：插件 `junsi-dev-toolkit.js` 用关键词正则对用户消息做代码级路由，命中 → 注入**对应子技能 SKILL.md 全文** + 强制路由宣告（`📌 路由宣告: {id}`）+ 强制完成清单；纯问答零注入。若注入缺失或意图复杂，按下表自行路由（LLM 兜底），并同样输出路由宣告。

## 路由表

| 优先级 | 用户意图 | 路由到 |
|--------|---------|--------|
| 最高 | 集群/多agent/并行分工/多模型 | `cluster` |
| 次高 | 移植/迁移/migrate/port/跨语言/跨框架 | `code-migrater` |
| 中高 | 报错/不对/不工作/返回错误/空列表/崩溃/白屏 | `diagnose-before-fix` |
| 中上 | advisor/顾问/权衡/利弊/方案对比/选哪个/优缺点 | `advisor` |
| 中 | 记住/记录/记一下/决策/保存进度/换会话/降智 | `memory-skill` |
| 中下 | computer_use/操作电脑/桌面自动化/浏览器自动化 | `computer-use` |
| 中低 | 文档/规范/ADR/架构/设计/API/组件/决策记录 | `project-docs` |
| 最低 | 添加/新增/实现/优化/重构/改进/加个新功能/页面/接口/组件 | `requirements-driven-dev` |

纯知识问答不触发路由。同时匹配多项取优先级最高。

## Cluster 模式

多 Agent 集群：主 Agent（`cluster`，primary 模式，Tab 切换）总体规划 → 动态检测本机可用模型（`cluster-scan-models`）→ 生成分配方案（`cluster-allocation`）→ **question 工具问用户确认（仅首次；任务已批准或无人值守时直接派发，不逐个/逐轮确认）** → 派发给 5 个专精 subagent（`cluster-planner`/`cluster-frontend`/`cluster-backend`/`cluster-qa`/`cluster-docs`）→ 汇总验证。

- subagent 模型按本机可用性动态注入（无 key 自动降级回退），详见 `./cluster/SKILL.md`

## Goal 模式

Tab 切换到 `goal` agent：按 **GOAL_LIST.MD 标准格式**建立目标清单（核心使命 / 全局约束 GC-XX / 修复类 FIX-XX + 优化类 ENH-XX 子目标（含目标描述·触发条件·成功标准·执行步骤·降级策略·优先级）/ 执行策略（优先级+并行规则）/ 验证规则 VR-XX / 终止条件 / 状态追踪），多轮迭代推进直到**总体验收通过**或达到轮次上限（默认 10，0=无限需二次确认）。

- **清单来源**：用户提供清单文件（如 `GOAL_LIST.MD`）→ `goal-set(fromFile:"路径")` 直接导入解析建档，不再逐项问卷；无文件才按 7 区块模板澄清。**文件不标准 → 自动补全**：能推断的（mission/优先级）自动补齐，无法推断的（缺成功标准/轮次上限/异常预案）用 question 询问用户补齐，解析失败则提示按标准格式补全或改用问卷。
- **todo 进度可视化**：每轮用 `todowrite` 维护进度清单（当前子目标 in_progress 并拆步骤、其余 pending、已完成 completed），每完成一步即更新，让用户实时看到跑到哪一步。
- **给完 goal 必须先问节奏**：用 question 确认"要不要循环、怎么循环"——auto 自动连跑（无人值守，空闲自驱续跑）/ confirm 每轮确认 / 手动驱动（配合 `scripts/goal-loop.ps1`）；用户不明确时推荐 auto，但必须经确认。中途可用 `goal-set(mode:"auto"/"confirm")` 随时切换节奏。
- **分步注入防污染**：`goal-check` 只返回精简状态卡（子目标进度表/红线/下一步），完整清单存 `.memory/goals/active.md`，按需读取当前子目标详情，不整篇回显。
- **每轮 checkpoint**：轮前记录基线（git commit/stash + hash），轮末证据写回 `.memory/goals/active.md` 并提交 `git -c commit.gpgsign=false commit -m "checkpoint(goal): 第N轮 <摘要>"` 可回滚（禁用 GPG 签名防弹窗卡死）；严禁 push。
- **防卡纪律**：禁止启动长驻/不结束的进程（`npm run dev`/`node server`/`docker compose up` 等，bash 不结束就不返回会把整轮卡死）；验证只跑会自然结束的命令，确需服务则后台启动+用完即杀；`scripts/goal-loop.ps1` 已内置单轮超时（默认 15 分钟）兜底。
- **总体验收**：全部标准勾选后不得直接 close——先逐条重跑全部验证规则（通用 VR + 各子目标专属）核对真实命令输出；不合格 → `git reset --hard` 回滚到最近 checkpoint，失败子目标标记回 `- [ ]`，打回重做。
- 防倒退契约（遗留标准优先、3 轮无进展熔断）；confirm 每轮 question 请示，auto 连跑且 idle 自驱续跑；哨兵 `GOAL_ACHIEVED`/`GOAL_STOP` 供 `scripts/goal-loop.ps1` 外部硬循环判停；活动 Goal 跨会话自动检测续跑。

| 工具 | 触发时机 |
|------|---------|
| `goal-set` | 创建目标 / extend 追加轮次 |
| `goal-check` | 每轮开始(advance)或查看进度 |
| `goal-close` | 达标(achieved)/叫停(abandoned)归档 |

## 工作流

```
HANDOFF恢复(自动) → 路由宣告 → 【远程更新预检】 → 【前置知识加载(强制)】
  → 读子技能SKILL.md → 执行 → 强制写回 → 保存进度
```

- **远程更新预检（各子技能必备前置）**：动手前先 `git fetch` + 查远程分支 `git log`/近期提交/`CHANGELOG`/`Release Notes`（可 `web_search` 查上游 issue/PR/发布说明），确认用户提出的问题/需求是否已被上游最新版实现或修复。**若已实现/已修复** → 提示用户"上游已提供（版本/提交 X），建议升级/改用/拉新"，给出依据，不重复实现/修复；仅当升级不适用时再自研。加功能（`requirements-driven-dev`）、修 Bug（`diagnose-before-fix`）、移植（`code-migrater`）三个子技能都把此项列为前置 Gate 0。
- **HANDOFF 恢复**：新会话插件检测 `.memory/HANDOFF.md`，自动注入恢复指令，先调 `restore-handoff` 工具。
- 降智/上下文将满 → 生成 HANDOFF（调 `prepare-handoff` 工具）→ 提示开新会话。
- 上下文压缩时插件自动注入 `.memory` 摘要。

## 前置知识加载（强制，先于一切调查）

**时序硬约束**：路由宣告之后、任何项目调查之前，必须先用 project-docs 工具加载前置知识。**在完成本节加载之前，禁止用 glob/grep/read/bash 等方式扫描或阅读项目文件**——一次前置加载的开销远小于重新调查（省几倍到几十倍 token），调查需求绝大多数已被文档与代码感知工具覆盖。

**第一步：`query_docs` 按任务类型查文档知识（强制，`memory-skill`/`project-docs`/纯问答除外）：**

| 任务类型 | query_docs 关键词 |
|---------|------------------|
| 移植 | 架构设计,编码规范,技术选型 |
| 修复 Bug | API规范,调用规范,错误码 |
| 新功能/重构 | 模块划分,API规范,UI/组件设计 |
| 渗透测试 | 调用规范,部署运维 |
| 集群/Goal | 免查，按各自流程 |

**第二步：代码感知定范围（按路由选用）：**

| 路由 | project-docs 工具 |
|------|------------------|
| `code-migrater` | `project_tree` + `project_config` + `code_context`(关键文件) |
| `diagnose-before-fix` | `project_tree` + 按报错位置选 `api_endpoints`/`frontend_routes`/`tauri_commands`/`hooks`/`stores` |
| `requirements-driven-dev` | `project_tree` + `project_config` + `api_endpoints` + `frontend_routes` + `component_inventory` |

加载后输出范围定义：
```
📌 前置知识
- 文档：{query_docs 命中的文档与关键约束摘要}
- 目录：{path1}, {path2}
- 端点/组件/文件：{定范围结果}
```

**注入合同**：查询结果作为本任务的上下文约束，后续调查与实现只在范围内精细解析、遵守文档约束，不再重复调查。

MCP/project-docs 工具不可用时：提示用户后继续（此时才允许退回直接调查），不阻塞任务。

## 强制写回（任务完成后）

涉及以下变更时，**必须**用 project-docs 写回文档，缺一项不得宣称完成：

| 任务类型 | 调用 | 写什么 |
|---------|------|--------|
| 架构/技术选型决策 | `create_adr` | 新增 ADR |
| API/模块/UI 变更 | `update_doc` | 更新对应规范文档 |
| 构建命令/依赖变更 | 手工更新 `AGENTS.md` | 命令与依赖清单 |

禁止自己另起炉灶乱写文档；写回完成才算任务闭环。

## Memory 工具（插件注册，直接调用）

| 工具 | 触发时机 |
|------|---------|
| `store-decision` | **必须**：阶段确认后 / 用户说"记住、记录、方案确认" |
| `save-progress` | **必须**：VERIFY 通过后 / 用户说"保存进度" |
| `prepare-handoff` | 降智/上下文将满/用户说"换会话" |
| `restore-handoff` | 新会话检测到 HANDOFF / 用户说"恢复进度" |

工具不可用（依赖未装）时按 `memory-skill/SKILL.md` 约定格式手工写 `.memory/` 文件。

## 实用工具（插件注册，直接调用）

| 工具 | 触发时机 |
|------|---------|
| `tool-search` | 不知道用哪个工具完成任务时 / 用户说"找工具、用哪个" |
| `goal-set/goal-check/goal-close` | Goal 模式迭代（用户说"设个目标/迭代到达成为止"） |
| `cron-create` | 用户说"定时提醒/每天执行/计划任务"（Windows schtasks） |

## 文档强制规则

前置加载与写回的完整合同见上文「前置知识加载（强制）」与「强制写回」两节。要点：动手前必查（query_docs + 定范围），完成后必写（update_doc/create_adr），缺任一项不得宣称完成。

## 子技能文件（路由后读取详细步骤）

| 子工具 | 文件 |
|--------|------|
| `cluster` | `./cluster/SKILL.md` |
| `code-migrater` | `./code-migrater/SKILL.md` |
| `diagnose-before-fix` | `./diagnose-before-fix/SKILL.md` |
| `advisor` | `./advisor/SKILL.md` |
| `requirements-driven-dev` | `./requirements-driven-dev/SKILL.md` |
| `computer-use` | `./computer-use/SKILL.md` |
| `penetration-testing` | `./penetration-testing/SKILL.md`（不走路由，专用于 Penetration 模式） |
| `project-docs` | `./project-docs/SKILL.md` |
| `memory-skill` | `./memory-skill/SKILL.md` |

## 任务完成清单

- [ ] 新增/修改 API、模块、UI、架构决策 → 更新 docs/
- [ ] 新增/修改 构建命令/依赖 → 更新 AGENTS.md

## 违规范例

- 不澄清/不枚举原因直接写代码 / 用户提意见不等确认直接改
- 方案只说"做什么"，不说改完后用户可见行为、降级与副作用（Bug 修复方案卡见 `diagnose-before-fix`「修复门禁」）
- 用"移除/禁用/换成静态占位"冒充修复
- 跟着 AI 评审扩大范围（本 PR 只修 A，顺手改 B/C），或第 3 轮还在改
- 验证时说"通过"但不粘贴命令输出
- 跑单测/编译通过就说"修好了"（UI/交互/媒体必须用 playwright 实际打开页面操作，见 `shared/ai-compliance.md` 验证表）
- 原始场景没复测就提 PR
- 改代码前不做 checkpoint / 编译通过就当完事 / 改完不更新文档
- 用 PowerShell `Set-Content`/`-replace` 改源码（破坏 UTF-8 编码，见 `shared/ai-compliance.md` 文件编辑禁忌）
