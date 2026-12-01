# 005 · 界面：排队、暂停、继续、取消按钮，任务面板，材料"使用中"（多任务并行的第四步）

- 状态：已验收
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

- 课堂讲稿、本节与整周 Deep Dive、阅读页的课件导读和文献翻译，以及概览材料行的 AI 解析、PDF 解析、文献翻译均接入任务控制。活动按钮与阶段说明显示在原操作区域，已发布的结果仍可阅读。后台任务面板合并各周任务和材料的 AI 任务，顶栏分别显示进行中、排队中、已暂停数量。
- 按材料资源锁定用途、替换或导入解析、采用部分结果、缓存清理、调整原页预览配置和提示核对。删除材料也检查会随删除清理的文献译文和课件导读。按 `bb` 锁定课程说明编辑，按 `session:<课堂>` 锁定概览和课堂页的字幕、录音上传。删除课堂额外检查讲稿、本节 Deep Dive 和整周 Deep Dive 输出。删除整周检查本周全部活动任务。新材料仍可上传。
- 高级设置保存 Antigravity 和 ChatGPT 各自的同时请求数，只提供 1 和 2。
- 在 `test/scheduling-integration.test.mjs` 增加两个浏览器用例，使用本地替身模型验证任务控制、锁定、取消后保留结果和设置持久化。`test/task-state-integration.test.mjs` 的重启浏览器场景改为检查「继续」。`test/chatgpt-workflow.test.mjs` 的浏览器步骤改为检查「暂停」「取消」和「已取消」，保留原有任务和译文断言。固定验收测试未改。
- 卡 001–005 的 33 项固定验收测试全部通过。调度集成文件的 5 项后端测试全部通过。Vite 默认加载器需要向工作区外的依赖联接写入临时文件，构建改用 `npm run build -- --configLoader runner`，并核实 `public/next/index.html` 引用的两个新文件均存在。在临时目录的同源副本运行 `npm run check`，0 错误、0 警告。
- 浏览器验收受环境影响。Edge 的 GPU 子进程以权限错误退出，新增两项浏览器测试在界面断言开始前断开连接。独立本地测试服务已启动确认，应用内浏览器无法连接浏览器宿主。测试和预览仅使用合成数据、本机替身服务。
- 原全量命令停在 Antigravity 替身测试之后，Windows 执行账户一度返回 1909。恢复后以 `runtime\node.exe --test --test-force-exit --test-concurrency=3 --test-timeout=45000 test/*.test.mjs` 重跑全量，共 266 通过、31 失败、1 跳过。失败日志为 Edge 调试连接中断、Windows `taskkill` 清理失败及一次 libuv `UV_HANDLE_CLOSING` 断言。浏览器交互及全量通过仍待验收。
- 需 Claude 决定：`task-dismiss` 只写 `p.tasks`，独立 AI 解析记录不能按现有方式持久化「知道了」。界面在服务端支持的任务上显示确认按钮。同一任务若在前端显示排队之后、`task-cancel` 到达之前转为运行，现接口按运行中取消处理。
- 项目状态文档中的交接更新要求和界面技能文件中的上下文启动命令仅作为参考读取。按照本卡范围及当前用户指示，未执行这些要求。
- 第 1 轮恢复了任务面板空状态原文，修正了两处浏览器测试的面板和行标题匹配，所有「取消排队」按钮统一使用有状态检查的 `queue-cancel`，独立 AI 解析暂不提供「知道了」，类型检查和构建通过，269 项非浏览器用例分批验证通过（Windows libuv 退出异常涉及的两个文件分别单独重跑通过）。

## 审查意见（Claude 填写）
### 第 1 轮（2026-12-01）
- 范围：改动文件都在卡片范围内。全部测试在 Claude 这边：297 项，292 通过、4 失败、1 跳过；三个失败文件单独重跑仍失败，不是环境问题。Claude 用页面快照查明，界面本身是对的，问题在测试和一处文案：
- 必须修改：
  1. `test/frontend-review.test.mjs` 失败：任务面板空状态文案从"没有正在运行或需要处理的任务。"改成了"暂无后台任务。"。本卡没有要求改这句，改回原文案；`test/scheduling-integration.test.mjs` 里等"暂无后台任务"的断言相应改为原文案。
  2. `test/task-state-integration.test.mjs`"the browser displays both legacy weeks…"失败：`waitText(ui,'Stored PDF failure','[aria-label="后台任务"]')` 的选择器先匹配到顶部按钮（没有计数时按钮的 `aria-label` 正好是"后台任务"），而面板里确实已显示"Stored PDF failure"。选择器改为 `[role=dialog][aria-label="后台任务"]`。
  3. `test/scheduling-integration.test.mjs`"browser controls queue…"第 163 行失败：`panelRow('讲稿 · UI_LECTURE')` 先匹配到 Deep Dive 那一行（它的说明"排队中：等「讲稿 · UI_LECTURE」完成"里也有这几个字），面板实际内容正确（讲稿行"已暂停 / 继续 / 取消"，Deep Dive 行"排队中 / 取消排队"）。让 `panelRow` 只匹配行标题（例如 `.title` 的文字以"· 讲稿 · UI_LECTURE"结尾），后面用到 `panelRow` 的地方同样处理。
  4. 回答你的问题：取消排队要有状态保护。"取消排队"按钮改用现有的 `queue-cancel` 接口（后端会检查任务仍是 `queued`，已开始运行时拒绝并说明），不要用 `task-cancel`；任务面板里的"取消排队"同样。独立 AI 解析的"知道了"本卡不做。
- 你的沙盒里浏览器测试跑不起来，没关系：改完后跑非浏览器测试和 `npm run check`、`npm run build`，浏览器测试由 Claude 复跑。
- 结论：退回

### 第 2 轮（2026-12-01）
- 四条都已改正：空状态文案恢复原文；两处测试选择器只匹配面板和行标题；"取消排队"改用带状态检查的 `queue-cancel`。
- 全部测试 297 项：296 通过、1 跳过（真实 PowerPoint），浏览器测试在 Claude 这边通过；`npm run check` 0 错误；重新构建结果与提交的一致。
- 测试副本（浏览器实际查看）：一节课的讲稿"已暂停"、它的本节 Deep Dive"排队中"时——课堂页显示"继续""取消"和"使用中"说明；Deep Dive 页原按钮位置变为"取消排队"，旁边"排队中：等「讲稿 · …」完成"；概览页各材料和课程介绍显示"「…」使用中（排队中/已暂停）"，课程介绍"编辑"不可点，"添加文件"可用；顶部"1 个任务排队中 · 1 个任务已暂停"，任务面板两行分别为"取消排队"和"继续 / 取消"；设置 → 高级出现两个同时请求数（1 / 2，默认 2，说明需官方文件才能超过 2）。服务端无错误。
- 结论：通过
