# 001 · 同一周的多个任务同时写入时互不覆盖

- 状态：已验收
- 分支：`fix/project-concurrent-writes`
- 用户批准：2026-11-30（用户在对话中要求解决；指定用 gpt-6.2-sol）

## 目标（用户能感到的变化）

后台任务（参考文献翻译、讲稿、Deep Dive、课件导读、课件解析等）运行期间，同一周的其他操作——上传或删除材料、改课程介绍、另一项任务的进度和结果、确认任务、重命名课堂——不再被后台任务稍后的保存悄悄改回去。

## 原因与相关代码

- `server.mjs` 的 `putClass(p)` 把调用者手里的整份项目副本写进 `project.json`（只有 `chat` 和参考文献任务记录例外）。`writeProject(id,change)` 本身是按周串行的"读最新 → 修改 → 写回"，没有问题。
- 长任务（`run()`：preparation / session / analysis / week / reference）在开始时拿到 `p`，之后每次 `stage()` → `updateStage()` → `putClass(p)` 都用这份旧副本整体覆盖，期间别人写的内容就丢了。`lib/ai-material.mjs` 的 `mutate`（getClass → change → putClass）、`lib/outputs.mjs` 的结果提交（`commit` / `finish` / `recoverOutputs`，日志里存的是整份 `next`）、`lib/storage.mjs`、`lib/session-actions.mjs`、`lib/material-delete.mjs`、`lib/week-actions.mjs`、`lib/mineru-recovery.mjs`、`lib/study.mjs`、`lib/reference-study.mjs` 和各个路由也都通过 `putClass` 整体写入。
- 参考文献翻译的 `putClass(p,{referenceKey})` 只合并了 `tasks` 中的一项，其余字段仍整体覆盖（见 `docs/tasks/000-codex-early-branches.md` 的遗留问题）。

## 做法（Claude 规划）

1. **新增 `lib/project-merge.mjs`，导出 `mergeProject(base,mine,latest,{replaceChat=false}={})`**，返回新对象、不修改输入：
   - `base`：写入者读到的副本；`mine`：写入者现在的副本；`latest`：磁盘上现在的项目。
   - 只把 `mine` 相对 `base` 的改动应用到 `latest` 上：某个值在 `mine` 中和 `base` 相同 → 用 `latest` 的；不同 → 用 `mine` 的（两边都改了同一处时写入者优先）；`base` 有而 `mine` 没有的键 → 删除。普通对象逐键递归。
   - **元素都带字符串 `id` 的对象数组**（`files`、`sessions` 等）按 `id` 合并：写入者新增的元素追加在末尾；写入者删除的元素删除；`latest` 里已被删除的元素保持删除（即使写入者改过它）；两边都有的元素逐字段递归合并。顺序以 `latest` 为准。
   - 其他数组（没有 `id` 的）当作整体值。
   - **计数器相加**：顶层 `revision`、`materialRevision` 和 `sessions[].revision`，在 `mine` 改过时结果为 `latest + (mine - base)`。
   - `chat`：`replaceChat` 为真时用 `mine.chat`，否则保留 `latest.chat`（与现在一样）。
   - `latest` 为空时返回 `mine` 的拷贝；`base` 为空、`latest` 也为空同样返回 `mine`。
   - 固定验收测试 `test/project-merge.test.mjs` 是这个函数的规格。
2. **`putClass` 改为合并写入**：在 `writeProject` 的串行回调里 `mergeProject(base,p,latest)` 后保存；保存后把这次写入的 `p` 记为它的新 `base`。
   - `base` 的来源：`getClass` 返回的对象登记它读到时的拷贝（例如 `WeakMap` 对象 → 拷贝）；`putClass(p,{base})` 可以显式传入；`putClass` 写完后更新登记。
   - 克隆出来的对象（`structuredClone(p)` 等，例如 `lib/outputs.mjs` 的 `next`、`lib/storage.mjs` 的 `next`）要把原对象的 `base` 一起带上（显式传 `base`，或提供"沿用某对象的 base"的辅助函数）。
   - **结果提交日志**（`lib/outputs.mjs` 的 `.output-transaction.json`）里除了 `next` 也存 `base`，`finish` / 启动恢复时用它合并写入，而不是整体覆盖。旧日志没有 `base` 时按现在的方式整体写入（兼容）。
   - 合并后如果需要，写入者可以拿到合并结果（例如 `putClass` 返回值），但**不要在长任务运行中途把 `p` 整体换成合并结果**，避免任务逻辑读到意外变化。
   - 删除参考文献专用的 `referenceKey` 特殊处理，统一走合并。
   - 新建课程（磁盘上还没有 `project.json`）照常写入。
   - **测试中发现漏网的写入**：在测试环境（`NODE_TEST_CONTEXT`）里，`putClass` 收到一个找不到 `base` 的已有课程时抛错，让测试暴露漏掉的写入路径；正式运行时退回整体写入并在控制台提示一行（不含课程内容）。
3. **不要改**：`writeProject` 的串行方式、`data/` 的文件格式（`project.json` 结构不变，不需要迁移）、删除流程的两步确认和日志、`skills/`、`lib/project-merge.mjs` 以外的合并规则。

## 范围

- 可以改：`server.mjs`、新文件 `lib/project-merge.mjs`、`lib/outputs.mjs`、`lib/storage.mjs`、`lib/session-actions.mjs`、`lib/material-delete.mjs`、`lib/week-actions.mjs`、`lib/mineru-recovery.mjs`、`lib/study.mjs`、`lib/reference-study.mjs`、`lib/ai-material.mjs`（只为传递 base）、`test/`（新增测试；已有测试只在接口确实变化时调整，并在实现记录里说明）、`docs/ARCHITECTURE.md`、`docs/API.md`（若有变化）、本任务卡的"实现记录"。
- 不能改：`skills/`、`data/`、`web/`、`public/`、`test/project-merge.test.mjs`、其他与本任务无关的文件。不要改 `docs/STATUS.md`（Claude 合并时更新）。

## 固定验收测试

- `test/project-merge.test.mjs`（10 项，`mergeProject` 的规格）。

## 验收标准

1. `test/project-merge.test.mjs` 全部通过，未被修改。
2. 新增集成测试（真实启动服务，像 `test/independent-workflow.test.mjs` 那样用替身模型），至少覆盖：
   - 一项后台任务（例如用替身 API 模型、慢速回复的参考文献翻译或讲稿生成）运行期间，上传一份新材料、修改课程介绍、确认另一个任务；任务结束后这些改动都还在，任务自己的结果也在。
   - 两项写入同一份材料的不同字段（例如课件解析进度和材料详情的另一个字段），都保留。
   - 结果提交在中途中断（模拟启动恢复）后，恢复时合并而不是覆盖其他改动；旧格式的提交日志（没有 base）仍能恢复。
3. 全部测试通过（`runtime\node.exe --test test/*.test.mjs`）。测试环境里不能有"找不到 base"的写入。
4. `docs/ARCHITECTURE.md` 第 1 节"写入"一条改为说明合并写入规则。
5. 实现记录列出：找到并改过的所有整体写入路径、每处 base 从哪里来。

## 风险与注意

- 这是数据安全相关的改动：宁可保守。拿不准某处应该合并还是整体写入时，写进实现记录让 Claude 决定，不要自行扩大范围。
- `migrateWeek` 会在读取时补字段；`base` 应取迁移之后的副本，否则第一次写入会把迁移结果当作写入者的改动（这其实无害，但要确认）。
- 删除课堂、删除材料、删除整周有各自的日志和恢复流程：只把其中的 `putClass` 改为合并，不改流程。

## 实现记录（Codex 填写）

> Codex 在沙盒中遇到 Windows 错误 1909，没能写入本节和 `docs/ARCHITECTURE.md`；以下由 Claude 根据 Codex 的最终报告和改动整理（2026-11-30）。

- 新增 `lib/project-merge.mjs`：`mergeProject`（按卡片规则）、`rememberProject` / `projectBase`（用 `WeakMap` 登记每个项目对象读到或上次写入时的副本）。
- `server.mjs`：`getClass` 和启动时的 `classes()` 登记副本；`putClass(p,{replaceChat,base,alreadyApplied})` 在 `writeProject` 队列里取副本并合并，写完把提交的内容记为新的副本；`base` 为 `null` 只用于旧格式的结果提交日志；去掉参考文献专用的 `referenceKey`；运行中途需要换成最新项目时用 `adoptProject`（替换内容并重新登记）。
- `lib/outputs.mjs`：提交日志存 `base` 和本次发布的标记（`published` 或 `migration`）；`finish` 合并写入，启动恢复时如果发布标记已经在项目里，就只做清理、不重复应用。
- `lib/storage.mjs`：`migrateSourceNames` 的克隆副本显式带上原对象的 `base`。
- 其他 `lib/` 模块通过参数拿到同一个 `putClass`，不需要改。
- 超出卡片的改动（请 Claude 决定）：`editable(id,p)` 在只有参考文献翻译运行时，允许上传字幕以外的材料和修改课程介绍（集成测试要在翻译期间做这些操作）。
- 测试：固定验收 10 项、新增集成测试 2 项（`test/project-concurrent-writes.test.mjs`：翻译发布时保留期间的修改、任务确认和同一材料的其他字段；启动恢复合并、不重复应用、兼容旧日志）、相关回归 9 项通过。全量测试在沙盒里长时间无进展后中止。

## 审查意见（Claude 填写）

### 第 1 轮（2026-11-30）

- 范围：改动的文件都在范围内；固定验收测试未被修改。
- 代码：合并规则与规格一致；`putClass` 在写入队列内取副本，同一任务的连续保存不会互相干扰；提交日志的重复应用保护和旧日志兼容都有测试。
- 测试（Claude 在 Codex 的工作文件夹运行）：全部 252 项中 251 项通过、1 项跳过（真实 PowerPoint），约 34 秒。测试环境里没有"缺少基准快照"的写入，说明写入路径都已覆盖。
- 浏览器：测试副本中概览正常；保存课程介绍后 `revision`、`materialRevision` 各加 1，恢复原文后也正确。
- 超出范围的 `editable` 放宽：接受。只在参考文献翻译运行时放开，只允许上传非字幕材料和修改课程介绍（删除材料、改材料用途、上传字幕仍被拦住）；上传的同名文件另存编号文件名，不影响正在翻译的文献；合并写入保证两边的改动都保留。符合"后台任务不阻塞阅读"。
- Claude 补写：本卡实现记录、`docs/ARCHITECTURE.md` 第 1 节"写入"。
- 结论：通过。
