# 004 · 任务调度：排队、材料锁定、同时请求上限、暂停/继续/取消（多任务并行的第三步）

- 状态：待实现
- 分支：`feature/task-scheduling`
- 用户批准：2026-12-01（"多任务并行"成组批准的第三张卡；总方案见 `docs/tasks/002-task-state.md`）

## 目标（用户能感到的变化）

- 不冲突的任务同时运行：例如同一周两节课的讲稿、讲稿和参考文献翻译、不同周的任务。
- 冲突的任务**排队**，前面的结束后自动开始，而不是被拒绝。冲突指：要读的东西正被另一项任务生成或解析，或两项要写同一个结果（同一项任务不会同时跑两次）。
- 任务在排队、运行或暂停时，它用到的材料、课程介绍、本节字幕/录音**不能修改**，提示是哪项任务在用；上传新材料不受影响。
- Antigravity、ChatGPT 各自**最多同时 2 个请求**（所有任务、提问、测试合计），超出的请求等待空位，不再报"ACP 正在处理另一项交互"。设置里可以设 1 或 2，默认 2。
- 后端支持：取消排队、暂停（已发出的请求做完并保存，不再发新请求）、继续（从缓存接着做）、取消（停止，已显示的结果不变，已收到的回复留在缓存）。按钮在卡 005 加；本卡只做接口。
- 服务重启：排队的任务仍在队列里并自动开始；运行中的变为已暂停（卡 002 已做），可以继续。

## 原因与相关代码

- 现在一周只能跑一项生成：`server.mjs` 的 `active`、`editable`、`courseBusy`、`readingJobs` 检查；只有参考文献翻译会排队（`translationQueue`）。
- Antigravity 全局一次一个：`startAcpWorkflow` 和各入口检查 `acpJobs.busy || acpRuntime.busy`；每个工作流自建一个 `createAcpPool`，第一槽都用同一个 `acpRuntime`，所以多个池会互撞（`lib/acp-client.mjs` 的 `occupied/current`，盘点第 2 节）。ChatGPT 交互类全局一次一个（`chatgptJobs.busy`），批量生成和 AI 解析没有统一上限。
- 卡 002 已让每项任务有自己的记录（`p.tasks[key]`）、重启后运行中的任务变为 `paused`；卡 003 已让共享文件（结果发布、模型缓存、课程上下文、材料处理登记）在并发下安全。

## 做法（Claude 规划）

1. **新文件 `lib/task-resources.mjs`**（规格见固定验收测试）：
   - `taskResources(p, key, request={})` → `{reads, writes}`（排好序的字符串数组）。资源名：`bb`（课程介绍文字）、`material:<文件>`（课件 `ppt`、参考文献 `reading`、PDF 格式的 `bb` 文件）、`session:<课堂>`（这节课的字幕和录音）、`output:<结果>`（`output:script:<课堂>`、`output:analysis:<课堂>`、`output:week`、`output:preparation`、`output:reference:<文件>`）。
     - `script:<s>`：读 `bb`、本周全部材料、`session:<s>`；写 `output:script:<s>`。
     - `analysis:<s>`：读 `bb`、全部材料、`session:<s>`、`output:script:<s>`；写 `output:analysis:<s>`。
     - `week`：读 `bb`、全部材料、纳入的各节 `output:script:<x>`（`request.sessionIds`，没有时为所有已有讲稿的课堂）；写 `output:week`。
     - `preparation`：读 `bb` 和已解析的材料；写未解析的材料（它会顺带解析）和 `output:preparation`。
     - `reference:<r>`：读 `material:<r>`；写 `output:reference:<r>`。
     - `reading:<f>`（PDF 解析）和 `ai:<f>`（AI 解析，不是 `p.tasks` 的键）：写 `material:<f>`。
   - `conflicts(a, b)`：一方写的东西被另一方读或写 → 冲突。
   - `ACTIVE_STATUSES`：`queued`、`running`、`paused`。
   - `blockingTasks(p, changed)`：返回状态在 `ACTIVE_STATUSES` 中、且读或写了 `changed` 中任一资源的任务键（排序）。用任务记录里保存的 `task.resources`；旧记录没有时按任务键和 `task.request` 现算。
2. **新文件 `lib/provider-limits.mjs`**（规格见固定验收测试）：`PROVIDER_LIMIT=2`；`normalizeConcurrency(value)`（未设置为 2，只接受整数 1 或 2，否则抛出含"1"和"2"的错误）；`providerLimiter(limits)` 返回 `run(provider, fn, {signal})`：按提供方各自计数，`antigravity-acp`、`chatgpt-plan` 受限，其他提供方不限；排队中的请求在 `signal` 中止时立即以中止原因拒绝、不占位。
3. **设置**：新增 `acpConcurrency`、`chatgptConcurrency`（默认 2，`validateSettings` 用 `normalizeConcurrency` 校验）。`docs/API.md` 写明它们的含义，并注明"要超过 2，必须先找到 Google / OpenAI 官方说明并写进文档"。设置页面的输入框在卡 005 加。
4. **全应用共用一个限流器**：所有发往 Antigravity 和 ChatGPT 的模型请求（生成、参考文献翻译、AI 解析、提问、单页试解析、模型测试）都经过同一个 `providerLimiter`。Antigravity 改为全应用**一个**连接池（容量 = `acpConcurrency`），不再每个工作流各建一个，避免第一槽互撞；`parseConcurrency` 等现有设置只继续约束普通 API 连接。去掉生成、提问、试解析入口上"ACP/ChatGPT 正在处理另一项交互"的拒绝（改为等待空位）；登录、退出登录、重新连接这类会重启 Antigravity 进程的操作，在有请求进行时仍然拒绝。
5. **调度器**（建议新文件 `lib/scheduler.mjs`，`server.mjs` 接线）：
   - 启动一项任务（`POST /process` 各模式、AI 解析、PDF 解析）时：计算资源并写入 `task.resources`，请求参数写入 `task.request`；和本周所有活动任务（`queued`/`running`/`paused`，以及正在进行的 AI 解析 `ai:<f>`）比较；不冲突就开始，冲突就记为 `queued`（`stage` 写"排队中：等「…」完成"），返回 202。
   - 同一任务键已是 `queued`/`running`/`paused` 时再次启动：拒绝并说明当前状态（取消排队用下面的接口）。
   - 任何任务结束、暂停、取消、取消排队，以及 AI 解析结束时，按排队先后检查本周的队列，启动不再冲突的任务。暂停的任务仍占着资源，冲突的排队任务继续等。
   - 重启后把各周 `queued` 的任务放回队列并按上面的规则启动（取代 `translationQueue`；参考文献的排队行为保持，已有测试继续通过）。
   - 去掉 `active`、`courseBusy` 和 process 路由里"本周正在处理…"的拒绝；"不能同时跑"的判断全部由资源冲突决定。
6. **修改材料的检查**（取代 `editable`/`editableSource` 中的整周忙判断）：每个修改入口算出它要改的资源，调用 `blockingTasks`，非空就拒绝，错误说明用任务的中文名称和状态，例如"「讲稿 · 课堂名」正在使用（已暂停）；取消该任务后才能修改。"
   - 改 `material:<f>`：替换、删除、改用途、导入解析结果、部分导入、清理缓存、重新解析、提示核对。
   - 改 `bb`：保存课程介绍。
   - 改 `session:<s>`：上传或更换字幕、录音，删除课堂（删除课堂同时检查该课堂的 `output:*`）。
   - 删除整周：本周有任何活动任务时拒绝。
   - 上传新材料、新建课堂、重命名：不检查（不影响已有任务）。
7. **控制接口**（`docs/API.md` 先写）：
   - `POST /api/projects/:id/task-cancel` `{key}`：`queued` → 取消排队，恢复排队前的那条任务记录（没有就删除这条记录）；`running` → 停止，状态 `cancelled`、`endReason:'user_cancelled'`；`paused` → `cancelled`。已发布的结果不变，已收到的模型回复留在缓存。
   - `POST /api/projects/:id/task-pause` `{key}`：只对 `running`。不再发新的模型请求（等待空位的请求立即撤回），已发出的请求完成并写入缓存后，状态 `paused`、`endReason:'user_paused'`、`paused` 时间。PDF 解析（`reading:<f>`）不能暂停，返回 400"PDF 解析不能暂停，可以取消"。
   - `POST /api/projects/:id/task-resume` `{key}`：只对 `paused`。用 `task.request` 重新启动（`fresh:false`，从缓存接着做）；旧记录没有 `request` 时由任务键推出（整周 Deep Dive 默认纳入所有已有讲稿的课堂）；冲突时进入排队。
   - 现有 `queue-cancel`、`reference-cancel` 保留并改为调用上面的逻辑（旧前端还在用）。
   - 暂停的实现：`lib/pipeline-v2.mjs` 增加暂停信号（发请求前检查，暂停时抛出可识别的暂停错误）和"等待进行中的请求结束"的方法，`run()` 在标记 `paused` 前等它；AI 解析（`lib/ai-material.mjs` 的逐页请求）同样在发请求前检查。
8. **前端**：本卡不改 `web/`。现有前端把 `queued` 显示为运行中，可以接受到卡 005。

## 范围

- 可以改：`server.mjs`；新文件 `lib/task-resources.mjs`、`lib/provider-limits.mjs`、`lib/scheduler.mjs`（或你认为合适的新文件）；`lib/task-state.mjs`、`lib/pipeline-v2.mjs`、`lib/study.mjs`、`lib/reference-study.mjs`、`lib/reference-task.mjs`、`lib/ai-material.mjs`、`lib/acp-client.mjs`、`lib/acp-interaction.mjs`、`lib/acp-jobs.mjs`、`lib/adapters.mjs`、`lib/chatgpt-plan.mjs`、`lib/chatgpt-responses.mjs`、`lib/concurrency.mjs`、`lib/material-processing.mjs`、`lib/mineru-cloud.mjs`、`lib/materials.mjs`（PDF 解析的取消）、`lib/session-actions.mjs`、`lib/week-actions.mjs`、`lib/material-delete.mjs`、`lib/storage.mjs`（只为修改检查）、`test/`（新增测试；已有测试只在行为按本卡有意改变时调整，并在实现记录里逐条说明）、`docs/API.md`、`docs/ARCHITECTURE.md`、本任务卡的"实现记录"。
- 不能改：`skills/`、`data/`、`web/`、`public/`、`test/task-scheduling.test.mjs`、`test/shared-files.test.mjs`、`test/task-state.test.mjs`、`test/project-merge.test.mjs`、`docs/STATUS.md`、其他与本任务无关的文件。

## 固定验收测试

- `test/task-scheduling.test.mjs`（5 项：各任务读写什么；哪些任务互相等待；修改被哪些任务挡住；并发上限默认 2、最多 2；限流器按提供方计数、撤回等待中的请求）。

## 验收标准

1. 固定验收测试全部通过，未被修改；卡 001–003 的固定验收测试仍然通过。
2. 新增集成测试（真实启动服务，替身模型，不调用真实服务）至少覆盖：
   - 同一周两节课的讲稿同时运行，都完成且各自结果正确；讲稿和同一节的本节 Deep Dive：Deep Dive 排队，讲稿完成后自动开始。
   - 冲突任务排队后 `task-cancel` 取消排队，记录恢复为排队前的样子。
   - 运行中的任务：`task-pause` 后已发出的替身请求完成并进缓存、不再发新请求、状态 `paused`；`task-resume` 后不重复已缓存的请求、最终完成；`task-cancel` 后状态 `cancelled`，之前发布的结果仍在。
   - 修改被挡住：任务运行或暂停时，替换/删除/改用途它用到的材料、改课程介绍、换本节字幕都被拒绝并说出任务名称；上传新材料成功；取消任务后可以修改。
   - 替身 Antigravity 和替身 ChatGPT：多项任务同时请求时，每种同时进行的请求不超过 2；超过的等待而不是报错。
   - 重启：排队的任务重启后自动开始；暂停的保持暂停，可以继续。
3. 全部测试通过（`runtime\node.exe --test test/*.test.mjs`）。
4. `docs/API.md` 写明三个控制接口、新设置、排队和修改被拒绝的说明；`docs/ARCHITECTURE.md` 写明资源冲突规则、调度器、全应用限流器。
5. 实现记录列出：去掉了哪些"正在处理"拒绝、每个修改入口检查哪些资源、限流器接到了哪些请求路径、调整过的已有测试及原因。

## 风险与注意

- 这是并发的核心改动：宁可保守。不确定某个入口该排队还是拒绝、该锁什么资源时，按"更严格"处理并写进实现记录让 Claude 决定。
- 不能让任何情况下同一份结果被两项任务同时写；不能因为暂停或取消丢掉已收到的模型回复。
- 兼容已有数据（规则 8）：没有 `resources`、`request` 的旧任务记录要能正常处理。
- 测试中不要启动真实的 Antigravity、ChatGPT、MinerU 或 PowerPoint。

## 实现记录（Codex 填写）

## 审查意见（Claude 填写）
