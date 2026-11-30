# 000 · Codex 早期三个分支的审查（新工作流之前完成）

- 状态：已验收
- 分支：`fix/reference-stale-copy` → `fix/background-reference-translation` → `fix/reference-original-text`（依次叠加，2026-11-25，Codex 在建立新工作流之前独立完成并提交）
- 审查：Claude Code，2026-11-30

## 内容

1. **`fix/reference-stale-copy`（3c3876a）** 参考文献状态区分"原件已变更"（已发布译文记录的原件哈希与当前不同，`sourceChanged`）和"材料有变化"（只有解析变化，或旧译文没有原件哈希，`stale`）。测试：`test/feature-models.test.mjs`。
2. **`fix/background-reference-translation`（41b9fc0）** 参考文献翻译和 ChatGPT 生成在后台持续运行（不再因网页断开约 50 秒后停止）；ChatGPT 的 10 分钟超时移到单次请求；翻译可手动停止（`reference-cancel`）；每次运行记录 `runId`、阶段、等待时间、实际请求的模型、已保存段数和结束原因（`lib/reference-task.mjs`），服务重启时把运行中的翻译记为"服务中断"并保留进度；读项目时避开写入中的文件；保存翻译任务时只合并该任务的记录。测试：`test/chatgpt-workflow.test.mjs`。
3. **`fix/reference-original-text`（ff65412）** 课件 PDF 改作参考文献时，阅读正文、翻译输入和导出不再带"[Original text | native]"标签、逐页检查、讲者备注和 AI 分析；阅读索引升级为 v2（重建一次，不调用模型）；能匹配到原文段落的旧译文继续沿用（去掉误译进中文的标签），旧的 Deep Dive 引用仍能解析；缺原文时提示重新解析 PDF。测试：`test/reference-courseware.test.mjs`。

## 审查意见（Claude 填写）

### 第 1 轮

- 必须修改：无。
- 已核对：
  - 改动集中在参考文献、后台任务和阅读索引，没有碰 `skills/`、`data/`；接口变化已写进 `docs/API.md`，界面问题记进 `docs/UI-ISSUES.md`。
  - 兼容旧数据：旧译文缺少原件哈希时按原规则判断；旧记录缺少结束原因时显示"未知"；旧引用和旧译文键都有回退路径。
  - 全部测试：239 项通过、1 项跳过（在 Codex 的工作文件夹里运行）。合并到当前 `main` 时只有 `docs/STATUS.md` 文字冲突，已按 `main` 为准整理。
- 遗留（不是本次引入的问题，记入待办）：
  - 翻译任务保存时只合并任务记录，但其余项目字段仍按任务开始时的副本整体写回；同一周同时有其他任务写入时可能互相覆盖。这属于待办"多个任务同时写同一课程数据时的保护"。
  - ChatGPT 后台任务不再因网页关闭而停止，只能手动停止或关闭服务；这是有意的（规则 5：后台任务不阻塞阅读），但长时间卡住的请求会一直占用，直到单次请求 10 分钟超时。
  - 提交没有附带说明作者的 `Co-Authored-By` 行，以后按新工作流由 Claude 提交。
- 结论：通过，并入 `main`。
