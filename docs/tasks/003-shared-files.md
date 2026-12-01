# 003 · 同时运行的任务不会弄坏共享文件（多任务并行的第二步）

- 状态：已验收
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

- `lib/outputs.mjs`、`lib/concurrency.mjs`：发布、恢复、迁移共用按周队列。普通发布只暂存本范围的文件，课堂合并发布保留现有文件，整周发布只写 `Weekly_Deep_Dive.md`。提交日志保留旧格式的恢复路径。
- `lib/pipeline-v2.mjs`、`lib/pipeline.mjs`、`lib/reference-study.mjs`：共用周缓存和写入队列。清理时保护其他运行用过的条目，参考文献进度读取同一缓存。按范围和位置清理失效的回复、草稿和失败记录，失效前已发出的请求不能补写旧缓存。
- `lib/study.mjs`、`lib/material-inputs.mjs`、`server.mjs`：`buildContext` 从用于上下文的同一份文字生成 `materialSnapshot`，生成工作流把快照传到发布入口。课程上下文按周排队写入，写入前比较材料修订号。
- `lib/material-processing.mjs`、`server.mjs`、`lib/study.mjs`：按周与材料登记独立 PDF 解析、生成导读前的 PDF 解析、构建上下文时的自动解析和旧格式转换。独立 PDF 任务在后台结果保存结束后释放，生成遇到冲突时把材料列入未解析说明。
- `lib/ai-material.mjs`、`lib/material-commit.mjs`、`lib/mineru-recovery.mjs`、`server.mjs`：AI 解析及部分结果导入在服务入口登记。普通解析导入、完整 PPT JSON 导入、AI 缓存与页图缓存清理、改用途、解析提示核对在对应路由登记。启动时的 AI 提交和 MinerU 归档恢复也登记，AI 解析启动时只恢复自己已登记的材料。成功写入解析或更改用途时清除该材料的模型回复缓存。
- `docs/API.md`、`docs/ARCHITECTURE.md`：更新冲突错误、提交日志、缓存和指纹说明。按本卡范围保留 `docs/STATUS.md`，其中要求改进度或提交的通用说明留给 Claude。
- `test/shared-files-integration.test.mjs`：验证上下文版本、读时指纹、处理冲突、成功和失败后释放、选择性清缓存、重叠范围缓存和在途回复失效，以及新格式提交日志恢复。已有测试保持原样。
- 请 Claude 核对卡上列的 `ppt-import`。当前分支没有独立路由，完整 PPT JSON 从 `POST /parsed` 进入，已覆盖这个入口。历史上无材料 ID 的“PPT 本页细读”缓存无法可靠定位，新写入的条目会带材料 ID。
- 验证：47 项相关测试通过，含 4 项固定验收和 8 项新增测试。原目录的 `npm run check` 遇到 Vite 临时文件写入权限限制，同一份前端源码和本机依赖的临时副本检查通过（137 个文件，0 错误，0 警告）。
- 全量：默认命令未退出。限制为一个测试文件并发并启用测试退出保护后，串行复跑完成，252 项通过、30 项失败、1 项跳过。失败包括 Edge 渲染连接断开、`taskkill` 权限错误及两次 Node/libuv 退出断言。将修改前的 `HEAD` 导出到临时测试目录，ACP 浏览器用例也报同样的连接断开。有退出断言的两个测试文件去掉退出保护单独复跑，8 项全通过。全量通过需由 Claude 在可正常运行浏览器的环境复核。

## 审查意见（Claude 填写）
### 第 1 轮（2026-12-01）
- 范围：改动文件都在卡片范围内（新增 `lib/material-processing.mjs`、`test/shared-files-integration.test.mjs`）。
- 全部测试 281 项：280 通过、1 跳过（真实 PowerPoint）。Codex 沙盒里全量测试没跑完（浏览器断连、进程退出断言），在 Claude 这边一次通过。
- 逐项核对：结果发布按周依次、只替换本 scope 的文件夹（周 scope 只动 `Weekly_Deep_Dive.md`），旧日志仍按整棵 `Output` 恢复；模型缓存按文件共享一份内存对象和写入队列，`run()` 结束时 `close()` 释放（唯一调用方），`finish()` 不清理其他运行中实例刚用过的条目；`forgetMaterialCache` 在材料重新解析、导入、AI 提交、改用途、MinerU 恢复后调用；`context.json` 按周依次写且不被较低 `materialRevision` 覆盖；材料指纹在 `buildContext` 读取时记下，经 `materialSnapshot` 传到发布；材料处理登记覆盖显式 PDF、生成内自动解析、上下文解析、AI 解析、部分导入、手工导入、清缓存、改用途、提示核对和两种恢复。
- `ppt-import`：确认没有独立路由，`POST /parsed` 已覆盖，不需要兼容入口。
- 行为变化（接受）：生成任务内首次把已有解析包转成正文时，现在会把 `materialRevision` 加一，与显式 PDF 解析完成时一致。
- 结论：通过
