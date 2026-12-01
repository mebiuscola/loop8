# 003 · 同时运行的任务不会弄坏共享文件（多任务并行的第二步）

- 状态：待实现
- 分支：`feature/shared-files`
- 用户批准：2026-12-01（"多任务并行"成组批准的第二张卡；总方案见 `docs/tasks/002-task-state.md`）

## 目标（用户能感到的变化）

本卡仍是基础改造，界面几乎不变。完成后，即使同一周有几项任务同时结束或同时写文件：
- 每项任务发布的结果（讲稿、Deep Dive、导读、译文）都在，不会被另一项带回旧版或删掉。
- 已经付过费的模型回复缓存不会被另一项任务的保存冲掉，下次运行能继续复用。
- 同一份材料不会同时被两个解析入口处理。
- 材料被改动（重新解析、导入解析结果、改用途）后，与这份材料有关的模型回复缓存立即清除。

本卡**不**放开现有的并发限制（卡 004）。

## 原因与相关代码（Codex 只读盘点，2026-12-01）

- **结果发布**（`lib/outputs.mjs` `publishCurrent → commit → finish`）：每次把整个 `Output/` 复制到暂存目录、改自己的文件夹、再逐文件替换并按暂存树清理；全周只有一份 `.output-transaction.json`。两项同时发布会带回对方的旧内容、删掉对方的新文件，或覆盖对方的提交日志。
- **模型回复缓存**（`lib/pipeline-v2.mjs`）：每个 `pipeline()` 启动时读整份 `Parsed/.pipeline.json`，之后每次保存写回自己的整份快照；`finish()` 清理本实例触及的范围里没用到的条目。两项同时运行会互相覆盖，丢掉对方的回复，或把已清理的旧条目写回来。`lib/reference-study.mjs` 也直接读这个文件。
- **课程上下文**（`lib/study.mjs` `buildContext` 写 `Parsed/context.json`）：多种生成都重建它，后结束的旧上下文能覆盖新的。
- **材料输入指纹**（`lib/material-inputs.mjs`、`publishCurrent` 里的 `refreshMaterialInputs`）：在发布时才读取材料指纹，任务运行期间材料变了，会把发布时的指纹记成"读过的内容"，过时判断就会漏报。
- **同一材料多个解析入口**：显式 PDF 解析（`runReading`/`mineruJobs`）、生成任务内部的自动 PDF 解析（`run()` 的 preparation 分支、`buildContext`）、AI 解析（`lib/ai-material.mjs` 的 `materialParser`）、手工导入（`parsed`、`ppt-import`、`ai-partial-import` 路由）、启动恢复都写 `Parsed/<材料>/` 的同一批文件；其中只有部分入口互相检查。

## 做法（Claude 规划）

1. **结果发布按周依次进行，只动自己的文件夹**：
   - 同一周的 `publishCurrent`（以及 `migrateOutputs`、`recoverOutputs` 中会改 `Output/` 的部分）在一把按周的锁里依次执行（锁按课程文件夹区分；进程内即可）。
   - 发布只暂存并替换本次 scope 的文件夹（周 scope 只动自己的文件），不再复制或清理整个 `Output/`；提交日志仍是一份 `.output-transaction.json`（因为依次执行），重启恢复和旧日志兼容保持不变（任务 001 的测试要继续通过）。
2. **模型回复缓存在同一周内共享一份**：
   - 同一个周文件夹的所有 `pipeline()` 实例共用同一个内存中的缓存对象和同一个写入队列（例如按 `Parsed/.pipeline.json` 路径登记，所有实例结束后释放），保存时写出的是共享对象，不是各自的快照。
   - `finish()` 只清理**本实例的范围**里、本实例没用到的条目；不能删除别的实例正在使用或刚写入的条目。
   - 新增并导出 `forgetMaterialCache(dir, sourceId)`（`lib/pipeline-v2.mjs`，由 `lib/pipeline.mjs` 转出）：删除 `entries`、`drafts`、`failures` 中位置（slot）里 `sourceId` 等于该材料、或范围为 `reference:<sourceId>` 的条目；没有缓存文件时什么也不做（不创建文件）；与正在运行的 `pipeline()` 实例共用同一份内存缓存和写入队列。
   - `lib/reference-study.mjs` 读取缓存的地方要与之兼容（读共享对象或文件，结果一致）。
   - `.pipeline.json` 的文件格式不变（不需要迁移）。`.last_model_failure.json` 仍只保存最后一条，可以接受。
3. **课程上下文不被旧版本覆盖**：写 `Parsed/context.json` 按周依次进行，并且不用较低的 `materialRevision` 覆盖较高的。
4. **材料指纹在读材料时记录**：任务读取材料（构建上下文、读取解析结果）时记下当时的材料指纹，发布时写入这份，而不是发布时重新读取。没有读材料的任务（参考文献、导读）不变。具体放在哪里由你决定，写进实现记录。
5. **同一材料同一时间只由一个入口处理**：
   - `server.mjs` 增加按"周 + 材料"的处理登记（取代或包住 `mineruJobs` 的同文件检查），所有写 `Parsed/<材料>/` 的入口都先登记：显式 PDF 解析、生成任务内部的自动 PDF 解析、AI 解析、手工导入（`parsed`、`ppt-import`、`ai-partial-import`）、AI 缓存/页图缓存清理。
   - 已被登记时，后来的入口拒绝并说明"这份材料正在由「…」处理"（卡 004 会改成排队）；生成任务内部遇到正在被处理的材料时，按"材料未解析"处理（与现有的缺失材料警告一致），不要等待也不要重复解析。
   - 结束（成功、失败、停止）都要释放登记。
6. **材料改动时清除相关缓存**：材料重新解析得到新结果、导入解析结果（`parsed`、`ppt-import`、`ai-partial-import`、AI 解析提交）、改用途（`role`）之后，调用 `forgetMaterialCache(dir, sourceId)`。删除材料现有的清理不变。

## 范围

- 可以改：`server.mjs`、`lib/outputs.mjs`、`lib/pipeline-v2.mjs`、`lib/pipeline.mjs`、`lib/study.mjs`、`lib/material-inputs.mjs`、`lib/reference-study.mjs`、`lib/ai-material.mjs`、`lib/material-commit.mjs`、`lib/mineru-recovery.mjs`、`lib/concurrency.mjs`（如需新的锁工具）、新的 `lib/` 文件（如需）、`test/`（新增测试；已有测试只在行为按本卡有意改变时调整，并在实现记录里逐条说明）、`docs/ARCHITECTURE.md`、`docs/API.md`（若接口或错误说明有变化）、本任务卡的"实现记录"。
- 不能改：`skills/`、`data/`、`web/`、`public/`、`test/shared-files.test.mjs`、`test/task-state.test.mjs`、`test/project-merge.test.mjs`、`docs/STATUS.md`、其他与本任务无关的文件。不改并发限制本身（`active`、`editable`、`courseBusy`、ACP/ChatGPT 忙标志）。

## 固定验收测试

- `test/shared-files.test.mjs`（4 项：两项任务同时运行时缓存都保留；结束的任务只清理自己的旧条目；`forgetMaterialCache` 只删该材料的条目；同时发布的三个结果都在且没有临时文件残留）。

## 验收标准

1. `test/shared-files.test.mjs` 全部通过，未被修改；`test/task-state.test.mjs`、`test/project-merge.test.mjs` 仍然通过。
2. 新增测试至少覆盖：
   - 课程上下文：较新的 `materialRevision` 不会被较旧的覆盖。
   - 材料指纹：任务读材料后、发布前材料变了，发布结果记的是读时的指纹，之后显示为需要更新。
   - 材料处理登记：同一材料正在显式 PDF 解析时，AI 解析、手工导入、清理缓存被拒绝并说明原因；解析结束（包括失败）后可以再做。
   - 材料改动清缓存：导入解析结果、改用途之后，该材料的缓存条目不在了，其他材料的还在。
   - 结果发布中途中断后重启恢复仍然正确（已有测试继续通过即可）。
3. 全部测试通过（`runtime\node.exe --test test/*.test.mjs`）。
4. `docs/ARCHITECTURE.md` 写明：结果按周依次发布、只动自己的文件夹；模型缓存一周共享一份；材料处理登记；材料改动清缓存。
5. 实现记录列出每一处改动、每个解析入口如何登记，以及调整过的已有测试及原因。

## 风险与注意

- 结果发布和缓存涉及用户已付费的结果：宁可保守。任何情况下都不能删除另一项任务的结果或缓存；拿不准时写进实现记录让 Claude 决定。
- 兼容已有数据（AGENTS.md 规则 8）：现有 `Output/`、`.pipeline.json`、`context.json`、旧提交日志都要能直接读取。
- 原件即证据（规则 1）：不碰 `Source/`。

## 实现记录（Codex 填写）

## 审查意见（Claude 填写）
