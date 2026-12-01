# 005 · 界面：排队、暂停、继续、取消按钮，任务面板，材料"使用中"（多任务并行的第四步）

- 状态：待实现
- 分支：`feature/task-controls-ui`
- 用户批准：2026-12-01（"多任务并行"成组批准的第四张卡；总方案见 `docs/tasks/002-task-state.md`，后端见 `docs/tasks/004-task-scheduling.md`）

## 目标（用户能感到的变化）

- 每个能生成或解析的地方，按钮跟随任务状态（用户原话："可以再次点击同一个按键取消排队"；"一个任务可以排队，运行，暂停和取消"）：

  | 任务状态 | 按钮 |
  |---|---|
  | 没有任务 / 已完成 / 失败 / 已取消 / 已停止 | 原来的开始按钮（生成、更新、继续生成……） |
  | 排队中 | **同一个位置**的按钮变成"取消排队"，旁边写"排队中：等「…」完成" |
  | 运行中 | "暂停"、"取消"（PDF 解析只有"取消"） |
  | 已暂停 | "继续"、"取消" |

- 任务面板列出所有排队、运行、暂停的任务（以及最近结束的），每行显示状态词（排队中 / 进行中 / 已暂停 / 已取消 / 已完成 / 失败）和上面对应的按钮；顶部计数分开显示进行中、排队、已暂停的数量。
- 材料、课程介绍、课堂字幕/录音被任务使用时：相关的修改操作（替换、删除、改用途、导入解析结果、清理缓存、编辑课程介绍、上传本节字幕/录音、删除课堂）不可点，并显示"「讲稿 · 课堂名」使用中（已暂停）"这样的说明；上传新材料始终可以。不再因为"本周有任务在运行"就锁住整个概览页。
- 设置 → 高级：新增"Antigravity 同时请求数""ChatGPT 同时请求数"，只能选 1 或 2（默认 2），说明"要超过 2，需先有 Google / OpenAI 官方说明"。
- 删除整周：本周有排队、运行或暂停的任务时不可点，并说明原因。

## 原因与相关代码

- 卡 004 已提供后端：`POST /api/projects/:id/task-cancel|task-pause|task-resume` `{key}`；任务记录（`p.tasks[key]`，AI 解析在 `files[].aiTask`，键为 `ai:<文件>`）带 `status`、`stage`、`resources`（`{reads,writes}`）、`request`；修改被挡住时后端返回 400 和说明；设置 `acpConcurrency`、`chatgptConcurrency`。见 `docs/API.md`。
- 现在的前端：`web/src/lib/status.ts` 把 `queued` 当作运行中；任务面板（`web/src/components/TaskPanel.svelte`）只有参考文献有停止；概览（`web/src/components/overview/OverviewWorkspace.svelte`）按 `project.status==='running'` 锁整页；材料行（`MaterialRow.svelte`）、课堂页（`class/ClassWorkspace.svelte`）、Deep Dive（`deepdive/DeepDiveWorkspace.svelte`）、阅读页（`read/ReadWorkspace.svelte`）各自有开始按钮和部分停止入口；`web/src/lib/api.ts` 是唯一调用后端的地方。

## 做法（Claude 规划）

1. **新文件 `web/src/lib/task-controls.ts`**（规格见固定验收测试）：
   - `taskActions(task, {pausable=true}={})` → `['start']` / `['cancel-queue']` / `['pause','cancel']`（不可暂停时 `['cancel']`）/ `['resume','cancel']`。
   - `taskWord(task)` → `排队中` / `进行中` / `已暂停` / `已取消`，其他状态为空字符串。
   - `blockers(project, resources)` → 读或写了这些资源的排队/运行/暂停任务 `{key,status}`（按键排序），包括 `files[].aiTask`（键 `ai:<文件>`）；只看任务记录里的 `resources`，没有的交给后端判断。
   - `lockText(project, resources)` → `「动作 · 对象」使用中（状态词）` 用"、"连接，没有时 `null`；动作和对象用 `status.ts` 的 `taskLabel`（新增 `ai: 'AI 解析'`）。
2. **`web/src/lib/api.ts`**：新增 `taskCancel`、`taskPause`、`taskResume`；旧的 `queueCancel`、`cancelReference` 改用新接口或删除。
3. **各页面按钮**按目标里的表格改造，任务键：讲稿 `script:<课堂>`、本节 Deep Dive `analysis:<课堂>`、整周 `week`、课件导读 `preparation`、参考文献翻译 `reference:<文件>`、PDF 解析 `reading:<文件>`（不可暂停）、AI 解析 `ai:<文件>`。按钮位置和状态词遵守 `docs/IA-PROPOSAL.md` 第 2 节；"取消排队"出现在原开始按钮的位置。排队时显示任务的 `stage`（"排队中：等「…」完成"），暂停时显示 `stage`。
4. **`status.ts`**：`queued` 不再显示为"进行中"，而是"排队中"（`taskStatus` 的六个状态词保持不变的前提下，可以给排队单独的显示文字；不要新增颜色变量以外的裸色值）。`courseStatus` 侧栏圆点：有运行或排队的任务都算运行中。
5. **任务面板和顶部计数**：列出 `p.tasks` 和 `files[].aiTask` 中的任务；每行用 `taskActions` 的按钮；"知道了"规则不变（`cancelled` 也可以"知道了"）。
6. **修改入口的锁定**：每个修改入口用 `lockText` 判断要改的资源（`material:<文件>`、`bb`、`session:<课堂>`），锁定时禁用并显示说明；后端仍会兜底拒绝，前端收到 400 时用 `ErrorNote` 显示后端的说明。去掉概览按 `project.status` 锁整页的逻辑。
7. **设置 → 高级**：两个下拉框（1 / 2），保存走现有 `advanced` 分类。
8. 改完 `npm run check`、`npm run build`，提交 `public/next/`（先构建，再跑全部测试）。

## 范围

- 可以改：`web/src/`、`public/next/`（构建产物）、`test/`（新增浏览器测试；已有测试只在界面按本卡有意改变时调整，并在实现记录里逐条说明）、`docs/IA-PROPOSAL.md`（只补充按钮规则）、`docs/API.md`（只在前端调用的说明需要更新时）、本任务卡的"实现记录"。
- 不能改：`server.mjs`、`lib/`、`skills/`、`data/`、`test/task-controls.test.mjs` 和卡 001–004 的固定验收测试、`docs/STATUS.md`、其他与本任务无关的文件。如果发现必须改后端才能做到，停下来写进实现记录，由 Claude 决定。

## 固定验收测试

- `test/task-controls.test.mjs`（4 项：各状态的按钮、状态词、谁占着资源、锁定说明的文字）。

## 验收标准

1. 固定验收测试全部通过，未被修改；卡 001–004 的固定验收测试仍然通过。
2. 新增浏览器测试（`test/helpers/app.mjs`，替身模型，按看得见的文字和标签找元素）至少覆盖：
   - 讲稿运行时启动同一节的本节 Deep Dive → 显示"排队中"和"取消排队"；点"取消排队"→ 回到原来的开始按钮。
   - 运行中的任务点"暂停"→ 显示"已暂停"和"继续""取消"；点"继续"→ 最终完成。点"取消"→ 显示已取消，之前的结果仍可阅读。
   - 任务面板列出排队和暂停的任务，按钮可用。
   - 被暂停任务使用的材料：替换/删除/改用途不可点并显示"使用中"说明；上传新材料可用；课程介绍编辑被锁时显示说明。
   - 设置 → 高级出现两个同时请求数，只能选 1 或 2，保存后重新打开仍是所选值。
3. 全部测试通过（`runtime\node.exe --test test/*.test.mjs`），`npm run check` 0 错误。
4. 实现记录列出：每个页面改了哪些按钮、每个修改入口锁定哪些资源、调整过的已有测试及原因。

## 风险与注意

- 颜色、字号、间距只用 `web/src/styles/tokens.css` 的变量；状态词和按钮位置遵守 `docs/IA-PROPOSAL.md` 第 2 节。
- 不改后端；不调用真实模型或外部服务。
- 构建会删除旧构建文件：先构建，再跑全部测试。

## 实现记录（Codex 填写）

## 审查意见（Claude 填写）
