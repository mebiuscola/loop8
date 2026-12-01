# 002 · 每项任务自己记录状态（多任务并行的第一步）

- 状态：已验收
- 分支：`feature/task-state`
- 用户批准：2026-12-01（用户同意"多任务并行"四张卡的总方案：002 任务状态 → 003 共享文件安全 → 004 调度与排队/暂停/取消 → 005 前端；本卡是第一张；按 AGENTS.md"成组批准"，组内各卡不再逐卡询问）

## 总方案（用户 2026-12-01 确定，后续三张卡沿用）

- 一项任务的状态：排队 `queued` → 运行 `running` → 暂停 `paused` / 取消 `cancelled` / 完成 `complete` / 部分完成 `partial` / 失败 `error`。旧数据里的 `interrupted` 仍可读。
- 冲突的任务进入队列，再点同一个按钮取消排队；运行中可暂停、取消；暂停后可继续或取消。暂停时已发出的请求做完并保存，不再发新请求；继续从检查点接着做。
- 服务重启后：运行中的任务变为"已暂停"，不自动继续；排队的仍在队列里。
- Antigravity、ChatGPT 默认同时 2 个请求，设置里最多 2；要更高必须先找到 Google / OpenAI 官方说明并写进文档。
- 任务排队、运行、暂停期间，它用到的材料不能修改（可以上传新材料）；取消后才能改。改动或替换材料时清除与该材料相关的模型缓存（卡 003）。

## 目标（本卡）

本卡是基础改造，用户几乎看不到变化，除了：
- 同一周两份 PDF 同时解析时，各自的开始、完成、失败记录不再互相覆盖（现有缺陷）。
- 一项任务结束时，不再把仍在运行的另一项任务所在的周显示成"已完成"，也不会因为另一项任务的错误被判成失败。
- 服务重启后，运行中的任务显示为"已暂停 · 可继续"，而不是只有周状态为运行中时才处理。

本卡**不**放开现有的并发限制（`active`、`editable`、ACP/ChatGPT 全局忙标志等保持不变，卡 004 再改）。

## 原因与相关代码

Codex 只读盘点（2026-12-01，`gpt-6.2-sol`）确认：
- 周级字段 `p.status`、`p.stage`、`p.error`、`p.warnings`、`p.failedStage`、`p.job`、`p.parallel`、`p.parallelTasks` 只有一份，所有任务都写它们（`server.mjs` 的 `run()`、`updateStage`、`runReading`，`lib/study.mjs` 的 `studyPool`/`buildContext`，`lib/mineru-recovery.mjs` 等）。
- `taskKey('reading', fileId)` 返回 `'reading'`（`lib/workflow.mjs`），同周两份 PDF 共用一条记录；`lib/material-delete.mjs` 却按 `reading:<材料>` 删除。
- 非翻译生成在 `work` 结束后用 `latest.status==='error'` 判断成败（`server.mjs` process 路由），会读到别的任务的错误。
- 启动恢复只在 `p.status==='running'` 时处理运行中的任务；参考文献翻译恢复为 `interrupted`。

## 做法（Claude 规划）

1. **新文件 `lib/task-state.mjs`**，导出（规格见固定验收测试）：
   - `taskJob(key)`：从任务键得出 `{mode, sessionId?/sourceId?}`（`script:`→`session`，`analysis:`，`reference:`，`reading:`，`preparation`，`week`，旧键 `reading`）。
   - `syncWeekState(p)`：按 `p.tasks` 推出周级 `status/stage/error/warnings/job` 并写回 `p`，返回 `p`。规则：有删除待完成（`deletionPending`/`weekDeletionPending`）时不动；有运行中的任务时 `status='running'`，阶段和 `job` 取最近开始的运行中任务，`error=''`；否则取最后结束的任务（时间取 `finished || paused || started`），状态映射 `complete→done`、`partial→partial`、`error→error`、`paused/cancelled/interrupted→interrupted`，`stage/error/warnings` 取该任务的值（没有则空）；只有排队任务或没有任务时保持原值。
   - `pauseInterruptedTasks(p, now)`：所有 `running` 的任务改为 `paused`，`endReason:'service_interrupted'`，`paused: now`，`stage` 写一句"服务重启时已暂停，可继续"之类的说明；保留进度、`runId` 等其余字段；返回改了几项。
2. **`lib/workflow.mjs`**：`taskKey('reading', id)` 返回 `'reading:'+id`。旧数据里的 `reading` 键照常可读（`taskJob('reading')`），不需要迁移。
3. **任务只写自己的记录**：
   - `run()`、`updateStage`、`stage()`：阶段、错误、警告、失败阶段写到 `p.tasks[key]`（`stage`、`error`、`warnings`、`failedStage`），不再直接写周级字段。
   - 并行进度 `p.parallel`/`p.parallelTasks`（`lib/study.mjs`）放进当前任务的记录（例如 `p.tasks[key].parallel`），结束时只清自己的。
   - `runReading`：写 `p.tasks['reading:'+id]`，不再写周级 `status/job/stage/error`。
   - 其他直接写周级字段的地方（盘点里列出的 `lib/mineru-recovery.mjs`、`lib/session-actions.mjs`、`lib/week-actions.mjs`、创建课程等）：删除流程仍可写自己的删除状态；其余改为写任务记录或交给 `syncWeekState`。
4. **周级字段由任务推出**：`server.mjs` 的 `writeProject` 在保存前对结果调用 `syncWeekState`，所以磁盘上的周级字段总是与任务一致，前端不用改读取方式。
5. **成败按自己的任务判断**：process 路由 `work` 结束后看 `latest.tasks[key]`，不看 `latest.status`。
6. **启动恢复按任务处理**：不再要求 `p.status==='running'`；对每周调用 `pauseInterruptedTasks`。参考文献翻译重启后也是 `paused`（`endReason` 仍为 `service_interrupted`，已保存的段数照常显示）。运行中 PDF 解析的文件状态按各自的 `reading:<id>` 任务复原。`aiParse` 的现有中断处理不变。
7. **前端只做最小适配**：`web/src/lib/status.ts` 等把 `paused`、`cancelled` 当作"已停止"（与现在的 `interrupted` 一样，显示"继续生成"等按钮）；文案"服务重启时已暂停"可直接显示任务的 `stage`。改了 `web/` 就要 `npm run check`、`npm run build` 并提交 `public/next/`。暂停/继续/取消按钮属于卡 005，本卡不加。

## 范围

- 可以改：`server.mjs`、新文件 `lib/task-state.mjs`、`lib/workflow.mjs`、`lib/study.mjs`、`lib/mineru-recovery.mjs`、`lib/session-actions.mjs`、`lib/week-actions.mjs`、`lib/reference-task.mjs`、`lib/outputs.mjs`（只在确有周级字段写入时）、`web/src/lib/`（只做第 7 条）、`public/next/`（构建产物）、`test/`（新增测试；已有测试只在行为按本卡有意改变时调整，并在实现记录里逐条说明）、`docs/ARCHITECTURE.md`、`docs/API.md`（任务记录新增字段和状态）、本任务卡的"实现记录"。
- 不能改：`skills/`、`data/`、`test/task-state.test.mjs`、`docs/STATUS.md`、其他与本任务无关的文件。不改并发限制本身（`active`、`editable`、`courseBusy`、ACP/ChatGPT 忙标志）。

## 固定验收测试

- `test/task-state.test.mjs`（10 项：任务键、`taskJob`、`syncWeekState`、`pauseInterruptedTasks` 的规格）。

## 验收标准

1. `test/task-state.test.mjs` 全部通过，未被修改。
2. 新增集成测试（真实启动服务，替身模型/替身 MinerU）：
   - 同一周两份 PDF 同时解析：各有 `reading:<id>` 记录；第一份完成时周状态仍为 `running`；两份都结束后各自记录正确。
   - 一项生成任务完成时，另一条任务记录里的错误不会让它被报告为失败（可用预置的失败任务记录模拟）。
   - 服务重启：预置周状态不是 `running`、但有运行中的讲稿任务和参考文献翻译任务，重启后都变成 `paused`，参考文献已保存段数仍在。
   - 旧数据：只有 `reading` 旧键、只有周级字段的 `project.json` 能正常读取和显示。
3. 全部测试通过（`runtime\node.exe --test test/*.test.mjs`），`web/` 的 `npm run check` 通过。
4. `docs/API.md` 写明任务记录的状态（含 `paused`、`cancelled`）和新字段；`docs/ARCHITECTURE.md` 写明"周级状态由任务推出"。
5. 实现记录列出：所有原来写周级字段的位置、各改成了什么；调整过的已有测试及原因。

## 风险与注意

- 兼容已有数据（AGENTS.md 规则 8）：旧 `project.json` 不需要迁移就能读；不要删除旧字段。
- 拿不准某处周级字段该怎样处理时，写进实现记录让 Claude 决定，不要自行扩大范围。

## 实现记录（Codex 填写）

> Codex 两轮都在写任务卡前遇到 Windows 沙盒错误 1909，本记录由 Claude 按改动和 Codex 的最终报告整理。

- 新文件 `lib/task-state.mjs`：`taskJob`、`syncWeekState`、`pauseTask`、`pauseInterruptedTasks`。
- `lib/workflow.mjs`：`taskKey('reading',id)` 返回 `reading:<id>`。
- `server.mjs`：
  - `writeProject` 保存前调用 `syncWeekState`，周级 `status/stage/error/warnings/job` 由任务推出。
  - `run()`、`updateStage` 只写 `p.tasks[key]`（阶段、警告、失败阶段、并行进度）；成功时非翻译任务为 `complete`（警告记在任务上），参考文献按 `endReason`；停止原因为 `service_interrupted` 时任务改为 `paused`。原 `run()` 末尾的 `active.delete` 移到调用方（普通 API 路径用 `finally`，初次保存失败也会释放）。
  - `runReading`：写 `reading:<id>` 任务（缺少时补建），不再写周级字段。
  - process 路由按 `latest.tasks[key]` 判断成败；202 响应返回合并、推导后的项目。
  - 启动恢复：每周调用 `pauseInterruptedTasks`（不再要求周状态为 running）；参考文献重启后为 `paused` 并保留已存段数；运行中 PDF 的文件状态按各自任务复原；只有周级状态的旧数据仍按原方式标为 `interrupted`。
  - `taskRun`（"知道了"的标记）计入 `paused` 时间。
- `lib/study.mjs`：`studyPool`、`buildContext` 的并行进度写到传入的 `taskState`（当前任务记录）。
- `lib/reference-task.mjs`：`clearReferenceRequest`；`finishReferenceTask` 不再产生 `interrupted`；`previousReferenceRun` 认可暂停的上一轮。
- `lib/session-actions.mjs`：删除课堂后一并清除周级 `warnings`，返回合并后的项目。
- `lib/mineru-recovery.mjs`：周级"材料等待解析"错误的修复只用于没有任务记录的旧数据。
- 前端 `web/src/lib/`（`status.ts` 的 `taskIssue`，`classroom.ts`、`deepdive.ts`、`reading.ts`、`store.svelte.ts`、`api.ts`）：`paused`、`cancelled` 视为"已停止"，暂停时显示任务的阶段说明；重新构建 `public/next/`。
- 文档：`docs/API.md`（任务状态与字段）、`docs/ARCHITECTURE.md`（周级状态由任务推出）。
- 测试：新增 `test/task-state-integration.test.mjs`（两份 PDF 并行、他任务错误不影响成败、重启暂停、旧数据、PDF 任务记录缺失）与 `test/fixtures/task-state-services.mjs`。调整已有测试两处：`test/integration.test.mjs` 并行汇总改从讲稿任务读取，带警告完成的周状态为 `done`、警告在讲稿任务上；`test/chatgpt-workflow.test.mjs` 重启后参考文献任务为 `paused`。
- 需要 Claude 决定：本地 MinerU 结果包恢复后，有任务记录的周不再把周级错误改回 idle（失败的那次任务记录照实保留）。Claude 意见：保持这样，任务记录说的是实情。

## 审查意见（Claude 填写）
### 第 1 轮（2026-12-01）
- 必须修改：
  1. `run()` 成功分支末尾 `p.tasks[key].status=warnings.length?'partial':'complete'` 改变了原有行为：讲稿等非翻译任务带警告（如"部分材料未解析"）完成后变成 `partial`，前端显示"上次生成已停止"；参考文献带术语表警告时也从 `complete` 变成 `partial`（`test/translation-queue.test.mjs` 因此失败）。改为：非翻译任务完成即 `complete`，警告只记在 `task.warnings`；参考文献保持 `finishReferenceTask` 按 `endReason` 给出的状态，不再覆盖。`test/integration.test.mjs` 第一轮的 `state.status==='partial'` 断言相应改为周状态 `done`、讲稿任务 `warnings` 非空，并在实现记录说明。
  2. `runReading` 写结果时，如果 `project.tasks['reading:'+id]` 不存在（例如旧数据或记录被清理），现在 `Object.assign(undefined)` 会抛错，解析结果的状态就提交不上。改为缺少时新建记录。
  3. 上一轮沙盒报错 1909，任务卡"实现记录"没有写入，请补上（按验收标准第 5 条）。
- 建议：无。
- 结论：退回

### 第 2 轮（2026-12-01）
- 三条都已改正：非翻译任务完成为 `complete`、参考文献按 `endReason`；PDF 任务记录缺少时补建；实现记录由 Claude 代写（沙盒 1909）。
- 全部测试 269 项：268 通过、1 跳过（真实 PowerPoint）；`npm run check` 0 错误；重新构建结果与提交的一致。
- 测试副本（真实课程资料副本）：15 周旧数据全部正常读取，周状态与任务一致，服务端无错误；把一节课的讲稿任务设为运行中再重启，任务变为"已暂停"，课堂页显示"服务重启时已暂停，可继续 · 仍显示之前的讲稿"和"继续生成讲稿"按钮。
- 结论：通过
