# ADR-010：什么不算验证通过：过滤子集、flaky、构建失败与跨层顶替

| 属性 | 内容 |
|---|---|
| 状态 | 已采纳 |
| 日期 | 2026-12-05 |
| 决策者 | AI Agent |

## 背景

修复 UI/桌面问题时，实际验证是 cargo test 只跑 translation（17 passed / 814 filtered out）、第一次全量 FAILED 后重跑 PASS、clippy exit=101 构建失败，却被当成验证通过。这类绿灯只覆盖代码逻辑，既没启动应用也没触发视频背景路径。

## 决策

明确写入 shared/ai-compliance.md「什么不算验证通过」：被过滤的测试（filtered out）不算跑过；第一次 FAILED 重跑 PASS 是 flaky 必须报告；clippy/build 报错 = 未通过；只读代码推断不算证据；后端单测不能顶替 UI/桌面/媒体路径。桌面端 UI/WebView 必须启动真实应用并用 CDP/playwright 驱动或手动截图。验证报告必须写覆盖/未覆盖，环境相关 bug 写清本机缺什么环境。同步到 diagnose 5.1、RDD 3.1、插件横幅与每轮注入、Cluster 合规层。

## 备选方案

### 方案 只要求粘贴命令输出
- 优点：简单
- 缺点：输出里 814 filtered out 与 FAILED 都被忽略，等于没要求
- 为何不选：放弃，改为明确列出无效验证形态

### 方案 强制全量测试 + 固定 clippy 通过
- 优点：机械可查
- 缺点：老项目可能有既存失败，一刀切会卡死；且仍不覆盖 UI
- 为何不选：保留全量要求，但允许如实报告既存失败，逐条说明

## 影响
- shared/ai-compliance.md 新增「什么不算验证通过」表
- diagnose-before-fix 5.1、反模式、完成清单
- requirements-driven-dev 3.1、完成清单
- 插件修复放行横幅 / VERIFY 横幅 / 每轮注入 / Cluster 合规层
- 回归测试第 8、12 组新增断言

## 修订记录
| 日期 | 版本 | 修改内容 | 修改人 |
|---|---|---|---|
| 2026-12-05 | v1.0 | 初版创建 | AI Agent |