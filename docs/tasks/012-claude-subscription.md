# 012 · 用 Claude 订阅驱动 loop8（Claude Agent ACP）

- 状态：已验收（用户 2026-12-06 在本机测试副本中登录 Claude、读取模型并试用正常；PR 6 并入 main）
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-8sthps`
- 用户批准：2026-12-06（用户：用的是 Pro，想使用订阅额度，这是普通个人使用）

## 目标（用户能感到的变化）

设置 → 服务与账号多一张"Claude 订阅"卡片：填 `claude-agent-acp.exe` 的路径，点"登录并读取模型"，用 Claude Code 自己的登录窗口登录后，就能在"模型分配"里给任何功能选 Claude 的模型和思考强度，消耗的是 Claude 订阅额度，不需要 API 密钥。

## 原因与相关代码

Anthropic 没有给第三方应用的订阅授权接口（不像 ChatGPT 订阅）；官方允许用户用未修改的 Claude Code 登录自己的订阅。Claude Agent ACP 适配器（`@agentclientprotocol/claude-agent-acp`，有 Windows 独立版：`claude-agent-acp.exe` + `claude.exe`）把 Claude Code 包成 ACP 智能体，所以复用现有的 ACP 通道（`lib/acp-client.mjs`），不另起一套。

## 范围

- 可以改：`lib/acp-client.mjs`、`lib/model-routing.mjs`、`lib/provider-limits.mjs`、`lib/adapters.mjs`、`lib/ai-material.mjs`、`lib/reference-study.mjs`、`lib/page-rounds.mjs`、`lib/pipeline-v2.mjs`、`lib/diagnostics.mjs`、`server.mjs`、`web/src/`（设置页）、`public/next/`（构建）、`docs/`、`ACP.md`、新测试和替身。
- 不能改：`skills/`、`data/`、已有测试的断言。

## 固定验收测试

`test/claude-acp.test.mjs`（替身 `test/fixtures/mock-claude-acp.mjs`）。

## 验收标准

1. 新连接方式 `provider:'claude-acp'`、`acpEntry:'claude'`，只接受名为 `claude-agent-acp.exe` 的绝对路径，同目录必须有 `claude.exe`。
2. 启动时去掉 `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_BASE_URL`、Bedrock/Vertex/Foundry 等变量，保证走订阅。
3. 不走 ACP 内登录；"登录"打开 Claude Code 自己的登录窗口（`--cli auth login --claudeai`），本应用不经手令牌。未登录时提示去 Claude 订阅卡片登录。
4. 会话只开放 WebSearch、WebFetch；其他工具的权限请求自动拒绝。
5. 订阅额度用完（适配器 `errorKind:'rate_limit'` 或"hit your limit"）只暂停 Claude，不影响 Antigravity。
6. 模型和思考强度从适配器读取（和 Antigravity 一样逐个模型读取）；模型标识包含思考强度，与 Antigravity 区分。
7. 已有设置和结果照常读取（新增字段，无迁移）。
8. 全部测试通过；前端检查、构建通过；测试副本里设置页显示 Claude 卡片。

## 随包自带（用户 2026-12-06 要求）

`claude-agent-acp\`（v0.115.0 Windows x64：`claude-agent-acp.exe` 113 MB、`claude.exe` 397 MB）放在用户的项目文件夹，不进 git（超过 GitHub 100 MB 上限，和 `agy-acp-server/` 一样只留在本机）。设置接口返回 `claudeBundled`，设置页默认使用它。

## 待本机验证（云端做不到）

- 下载真实的 Windows `claude-agent-acp.exe`，在设置里登录、读取模型列表、测试文字 / JSON / 图片。
- 用 Claude 跑一次讲稿或 Deep Dive，确认消耗的是订阅额度（claude.ai → 设置 → 用量）。
- 额度用完时的提示和暂停。

## 风险与注意

- Claude Code 自带较长的系统提示，每个请求会多消耗一些额度。
- Pro 额度较低；大批量翻译可能很快用完，建议先用于讲稿、Deep Dive 等量小的任务。
- Antigravity 和 Claude 在连接池里各有自己的槽位（各自上限 `acpConcurrency`），同时使用两者不会互相重启程序；登录、读取模型、退出登录要等两者都空闲。

## 实现记录

（见下方提交说明与 PR。）

## 审查意见

### 第 1 轮（/code-review，medium）
- 账号操作会关闭两个提供方共用的连接池，却只锁住自己的提供方 → 改为等 Antigravity 和 Claude 都空闲（`allAcpIdle`）。
- 还没选 Claude 模型时保存，输入的程序路径会丢 → 新增 `acp-paths` 保存分区，服务页保存时单独保存 Claude 程序路径。
- 取消或超时时登录窗口和 claude.exe 不会关闭 → 改用结束整个进程树。
- 两个提供方共用槽位会来回重启程序 → 连接池按程序分开槽位（`acpFamily`），新增测试。
- 小问题：Claude 思考强度名称、退出登录提示、握手超时提示仍写 Antigravity / Google → 已改。
- 结论：已全部处理。
