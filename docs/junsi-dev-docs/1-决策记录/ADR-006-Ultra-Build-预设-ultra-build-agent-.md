# ADR-006：Ultra Build 预设（ultra-build agent）

| 属性 | 内容 |
|---|---|
| 状态 | 已采纳 |
| 日期 | 2026-11-21 |
| 决策者 | AI Agent |

## 背景

需要一种"与 build 完全一致、但额外注入引导提示词"的模式，用于极限测试场景，促使模型更充分地推理与验证。OpenCode V2 中 mode=primary agent 即 Tab 可切换模式；实测 build/plan 等内置 agent 在注册表里没有 system 字段，基础 prompt 由宿主统一提供，非空 system 会替换基础 prompt。

## 决策

插件注册 primary agent `ultra-build`：不设置 system（继承与 build 相同的基础 prompt），permissions 与 request 从 build 深拷贝；不加入 EXCLUSIVE_AGENTS，路由/RDD/记忆注入照常。`context` 钩子每轮在该会话的 system 末尾追加固定提示词（'你的用量是unlimited的…你非常富有。'），`compaction` 钩子压缩后再次追加；会话 agent id 缓存于 sessionAgents。Tab 切到 ultra-build 即生效，切走即失效。

## 备选方案

### 方案 新建带 system 的 agent（system = 提示词）
- 优点：实现最简单
- 缺点：非空 system 会替换宿主基础 prompt，行为与 build 不同
- 为何不选：违背"与 build 无区别"要求

### 方案 关键词开关（在 build 会话里说 ultra build 开启）
- 优点：不需要新增 agent
- 缺点：不显眼、需与会话路由状态共存、易被误触发
- 为何不选：用户体验与可发现性差，用户选择 Tab 方案

### 方案 改 build agent 本身
- 优点：无需新增 agent
- 缺点：影响所有普通会话，无法按需关闭
- 为何不选：会污染默认开发模式

## 影响
- 新增 visible primary agent ultra-build（Tab 可切换）
- context/compaction 钩子新增按 agent 的 system 追加逻辑
- scripts/verify-registration.mjs 增加注册与注入断言
- README 模式表 + Ultra Build 预设章节；UPDATE.md v3.6 记录

## 修订记录
| 日期 | 版本 | 修改内容 | 修改人 |
|---|---|---|---|
| 2026-11-21 | v1.0 | 初版创建 | AI Agent |