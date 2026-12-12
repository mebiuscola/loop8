# 015 · 我的笔记（个人笔记层）

- 状态：已并入 main（PR 5，2026-12-06）；真实课程资料和模型待本机验证
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-3rft8x`
- PR：（开 PR 后填写）
- 用户批准：2026-12-06（在决策卡上选"按方案开工"，同意改 `skills/qa.md`、`deep_dive.md`、`weekly_synthesis.md` 中关于笔记的几句）
- 编号说明：原定 010，合并 main 时 010–014 已被其他功能占用或预留，改为 015。

## 目标（用户能感到的变化）

现在应用里的内容都是原件或 AI 生成的，没有"我自己的"东西。加一层只属于我的笔记：

1. **划线：** 在课件、参考文献、讲稿里选中一段文字，弹出小工具条，点"划线"就留下底色。原文和译文都能划，各自记住划在哪一边。
2. **批注：** 同一个工具条点"批注"，在选中的文字旁写几句话。也可以不选文字，直接点段落旁的"＋笔记"，给整段写笔记。
3. **时间点笔记：** 在讲稿里，笔记记住它对应的录音时间（例如 23:14）。听录音时点"在此刻记一笔"，就以当前播放时间记下。点笔记上的时间可以跳回去播放。
4. **"我的笔记"面板：** 和"提问"一样从顶栏打开，列出本周全部笔记，按材料、课堂分组，可筛选"只看批注 / 只看划线"，点一条跳回原处。可以导出为 Markdown。
5. **来源分明：** 笔记在界面上有自己的颜色和"我的笔记"标签，不会和原文、译文、AI 导读、Deep Dive 混在一起；AI 生成的内容永远不会写进笔记，笔记也永远不会被 AI 改动。
6. **提问能用到笔记：** 提问时，同一范围里的笔记会作为"我的笔记"一起交给模型。回答引用笔记时写明"（我的笔记）"，并且不会把笔记当成讲师说的话或文献原文。提问框旁有"带上我的笔记"开关，默认打开。
7. **Deep Dive 能用到笔记：** 生成本节或整周 Deep Dive 前有"参考我的笔记"勾选（默认勾上）。用到的地方同样标"（我的笔记）"。勾不勾都只在你点生成时起作用，不会因为你加了笔记就自动重新生成。

## 原因与相关代码

- 课件阅读：`web/src/components/read/CoursewareReader.svelte`，每页 `paragraphs[{english,chinese}]`（`GET /reader`）。
- 参考文献阅读：`ReferenceReader.svelte`，段落有 `key`、`pageIndex`（`GET /reference-reader`）。
- 讲稿：`class/ClassReader.svelte`，段落有 `startMs/endMs/cueIds`（`GET /transcript`），时间来自字幕，重新生成讲稿后不变。
- 提问：`server.mjs` 的 `ask()`；Deep Dive：`lib/deep-dive.mjs`（`base` 输入对象）。

## 做法

### 数据

- 每周一个文件 `data/classes/<周>/Notes/notes.json`，不放进 `project.json`：笔记是你自己的东西，单独存最安全，也不和后台任务的写入抢同一个文件。写入走同一周的写入队列，读改写串行。
- 一条笔记：`{id, kind:"highlight"|"note", text?, color?, created, updated, anchor}`。
- 锚点（记住笔记在哪）：
  - 课件：`{type:"ppt", sourceId, sourceHash, pageIndex, paragraph, side:"original"|"translation", quote, prefix, suffix}`
  - 参考文献：`{type:"reading", sourceId, sourceHash, key, pageIndex, side, quote, prefix, suffix}`
  - 讲稿：`{type:"session", sessionId, srtId, atMs, side, quote?, prefix?, suffix?}`（整段笔记或"此刻记一笔"只有 `atMs`）
  - 整份材料或本周的笔记：`{type:"source", sourceId}` / `{type:"week"}`
- **找回位置：** 先按段落定位，再用 `quote`（加前后各 30 字）在段落里找原话。原件重新解析、文献重新翻译、讲稿重新生成后，段落编号可能变：按原话在同一页（讲稿按时间附近）重新找；找不到就把笔记标为"原文已变化"，仍显示在面板里、连同当时的原话，绝不丢掉。
- 删除材料、删除一节课、删除整周时，删除计划里显示"会一并删除 N 条笔记"；只删材料或课堂时，笔记默认保留为"原处已删除"，你可以在面板里自己删。（整周删除会删掉整个周文件夹，笔记一起删除，计划里写明。）

### 接口（先写进 `docs/API.md`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/notes` | 本周全部笔记。定位状态（找到 / 移到别处 / 原文已变化）由阅读页按当前原文算出：服务器不为列笔记去读每份材料 |
| POST | `/api/projects/:id/notes` | 新建，返回笔记 |
| POST | `/api/projects/:id/notes/:noteId` | 修改文字或颜色 |
| POST | `/api/projects/:id/notes/:noteId/delete` | 体 `{confirm:true}`；界面上先确认再删 |
| GET | `/api/projects/:id/notes-export` | 导出 Markdown（按材料和时间排序，每条带出处） |

### 提问和 Deep Dive

- 提问：按提问范围挑笔记（整周问时用全部，问某份材料或某页时只用那份 / 那页的），作为单独的 `userNotes` 字段交给模型，每条带出处和原话，受上下文长度限制。
- Deep Dive：同样以 `userNotes` 单独传入，按本节 / 整周范围挑选。
- **需要改提示词：** `skills/qa.md`、`skills/deep_dive.md`、`skills/weekly_synthesis.md` 各加两三句：`userNotes` 是学生自己的笔记，不是课堂或文献证据；引用时标"（我的笔记）"；不能据此声称讲师或文献这么说。按规则改 `skills/` 要你同意，这次批准方案就算同意这三处。
- Deep Dive 结果记下当时用了几条笔记；笔记变化不会让 Deep Dive 显示"过时"，只在 Deep Dive 页提示"上次生成后笔记有变化"。

### 界面（先用现有配色）

- 另外两个讨论串在做课前问题和整体重设计，为了不冲突，本卡只做：阅读页和讲稿里的选中工具条、段落旁"＋笔记"、笔记底色和批注气泡、顶栏一个"我的笔记"按钮、右侧"我的笔记"面板（跟提问面板同一种侧栏）、提问框的开关、Deep Dive 生成前的勾选。颜色全用 `tokens.css` 变量，新增一组 `--note-*` 变量，重设计时换值即可。
- 不改：概览页、左栏、本周页结构。概览页只在删除课堂、材料、整周的确认文字里加一句笔记数。

## 范围

- 可以改：`server.mjs`、新文件 `lib/notes.mjs`、`lib/deep-dive.mjs`、`lib/study.mjs`（只把笔记传给 Deep Dive）、`lib/week-actions.mjs`（删除计划）、`web/src/`（上面列的组件和新组件 `NotesPanel.svelte`、`NoteToolbar.svelte`、`web/src/lib/notes.ts`、`web/src/lib/notes.svelte.ts`；概览页 `OverviewWorkspace.svelte`、`MaterialRow.svelte` 只改删除确认文字）、`web/src/styles/tokens.css`（只加 `--note-*`）、`skills/qa.md`、`skills/deep_dive.md`、`skills/weekly_synthesis.md`（只加关于笔记的几句）、`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`、`test/`、`public/next/`（构建）。
- 不能改：`data/`、其他 `skills/`、原件处理、课前问题和重设计讨论串正在改的概览 / 左栏 / 本周页。

## 固定验收测试

开始实现前先写好并确认它们失败：

1. `test/notes.test.mjs`（后端和定位规则）：新建、修改、删除（不带 `confirm` 被拒）、导出；同一周同时写两条不互相覆盖；段落编号变了按原话找回；原话找不到标"原文已变化"但不丢；没有 `Notes/` 的旧周正常读取（空列表）；整周删除计划写出笔记数；提问和 Deep Dive 的模型输入里笔记在单独的 `userNotes` 字段、按范围挑选，关掉开关时不带。
2. `test/notes-browser.test.mjs`（浏览器）：在参考文献里选一段原文 → 划线 → 刷新后还在；在课件译文上写批注；在讲稿"此刻记一笔"后点笔记上的时间能跳回；"我的笔记"面板列出三条并能跳回原处。

## 验收标准

1. 上面 7 条目标在测试副本里逐一能操作（截图检查）。
2. 全部测试通过；`npm run check`、`npm run build` 正常。
3. 旧数据不需要迁移；没有笔记的周和以前完全一样。
4. 笔记、原文、译文、AI 内容在界面上一眼能分开。
5. 提问和 Deep Dive 的回答不会把笔记说成讲师或文献的话（用替身模型检查输入；真实模型的效果待本机验证）。

## 风险与注意

- 选中文字的位置在重新解析、重新翻译后会变：用原话找回，找不到就提示，不静默挪位置。
- 笔记文字是你的私人内容：不写进日志、错误信息和测试快照。
- 和重设计冲突：只加独立组件和小入口，不重排页面；重设计合并后再把入口挪到新位置。

## 待本机验证

- 用真实课程资料：在一份已翻译的文献和一节讲稿上划线、批注、时间点笔记，确认位置准确。
- 用真实模型各问一次、生成一次 Deep Dive，看回答如何标注"（我的笔记）"（调用模型前先问你）。
- Edge 里选中文字的工具条位置。
- 笔记小窗在 Edge 里拖动、改大小、收起是否顺手。

## 实现记录（Claude 填写）

- 后端：`lib/notes.mjs`（存储、校验、按范围挑选、导出、指纹）；`server.mjs` 加 `notes` / `notes-export` 路由，提问和 Deep Dive 带 `userNotes`，三个删除计划带 `notes` 数；`lib/study.mjs`、`lib/deep-dive.mjs` 把笔记作为单独字段传给 Deep Dive 并记下 `notesUsed`、`notesKey`。
- 提示词：`skills/qa.md`、`deep_dive.md`、`weekly_synthesis.md` 各加一段：笔记是学生自己的，不是证据，用到时标"（我的笔记）"。
- 前端：`web/src/lib/notes.ts`（找回位置的规则，纯函数）、`notes.svelte.ts`（本周笔记、编辑状态、读取选区）；`components/notes/` 下的选中工具条、编辑框、笔记卡、找不到原处的列表、"＋笔记"、笔记面板；课件、文献、讲稿三个阅读组件接入；顶栏加"我的笔记"（和提问共用右侧栏，800px 以下按钮只留图标，否则 650px 时顶栏溢出）；提问框"带上我的笔记"、Deep Dive"参考我的笔记"；概览的删除确认写笔记数。
- 和方案的差别：GET `/notes` 不返回定位状态，状态在阅读页按当前原文算（服务器不必为列笔记读每份材料）。
- 固定验收测试里有一处我自己算错的期望值（第二处 "the scale of reading" 在第 41 个字符，不是 40），改正了数字，没有放宽断言。
- 测试：云端 `node --test test/*.test.mjs`：339 项，338 通过、1 跳过（PowerPoint）；`npm run check` 0 错误 0 警告；`npm run build` 正常。用测试副本截图检查了选中工具条、编辑框、课件批注、讲稿时间点笔记、笔记面板、提问和 Deep Dive 的开关。

### 第 2 次修改：编辑框改成浮动小窗（用户 2026-12-06 选定）

用户希望边看边写：编辑框不要遮住、不要让后面变黑。做法：
- `NoteEditor.svelte` 不再用模态框：固定定位的小窗（`role=dialog`、`aria-modal=false`），没有遮罩，后面的页面能滚动、能选字、能点。
- 拖标题栏移动（标题栏有焦点时方向键也能移动），右下角拖动改大小，可收起成标题栏；位置和大小记在本浏览器（`classroom.next.noteWindow`），窗口变小时自动挪回可见范围。宽度 ≤760px 时改成贴在底部的面板，不能拖。
- Esc 只有焦点在小窗里才关闭。
- 没保存的字自动存在本浏览器（`classroom.next.noteDrafts`，最多 50 条，只在本机），重新打开同一处时恢复并提示"已恢复上次没保存的内容"；保存、放弃或删除后清掉。
- 同一时间只开一个小窗。有没保存的字时去选别处：小窗里问"保存并切换 / 放弃 / 取消"；没写字直接切换。所有打开编辑框的地方改用 `notes.request()`。
- 删除仍在小窗里再确认一次；别的确认框（例如删除课程）照旧有遮罩。
- 新测试 `test/notes-window.test.mjs`：无遮罩、后面能选字、拖动后刷新位置不变、草稿恢复、切换时三个选项、Esc、收起、窄屏底部面板。
- 合并 main 时：任务卡从 010 改为 015（010–014 已被别的功能占用或预留）；main 多了"课前问题"工作区，顶栏在 800px 以下让工作区标签可横向滑动，避免窄窗口横向溢出。

## 审查意见（Claude 填写）

### 第 1 轮

- 审查方式：Claude 自查 + 独立审查（`/code-review`，不带实现上下文）。
- 必须修改（已改，并补了 `test/notes-review.test.mjs`）：
  1. 笔记文件损坏时三个删除计划会报错，挡住删除：改为计数时当作没有笔记（`notesOrNone`），面板仍报错。
  2. 有一条笔记就能让提问绕过"请先解析材料"：恢复原来的检查，只有笔记不够回答。
  3. 导出按"Lecture"一个标题把不同课堂混在一起：改按材料名、课堂"类型 · 标题"分组，面板同规则。
  4. 面板分组 key 可能重复导致渲染报错：改用序号。
  5. 材料或课堂删除后点笔记会打开不存在的页面：改为打开编辑框。
  6. "之后笔记有变化"的判断会漏（删一条加一条）：改为比较笔记指纹 `notesKey`。
  7. 导出文件名里的撇号等字符没转义：已转义。
  8. `lib/study.mjs` 不在范围清单里：已补进范围；`docs/STATUS.md`、`ARCHITECTURE.md` 已更新。
- 未改：周删除未完成时写笔记（已被原有的 `weekDeletionPending` 检查挡住）。
- 结论：通过，待本机验证。

### 第 2 轮（浮动小窗，`/code-review`）

8 条，全部处理：
- 收起时有没保存的字再去选别处，提示在收起的部分里看不到 → 有新请求时自动展开（`notes.reveal`）。
- 新笔记（此刻记一笔、选中的字）的位置下次几乎对不上，关掉后草稿找不回 → 新笔记有字时关闭先问"保存 / 放弃 / 取消"；已有笔记照旧留草稿。
- 保存中继续打字会丢 → 保存时输入框只读。
- 中文输入法按 Esc 取消候选词会关窗 → 输入法组字时的 Esc 不处理。
- 标题栏上的按钮按方向键会挪窗 → 只在标题栏本身有焦点时挪。
- 浏览器临时变小会把记住的大小也改小 → 记住的大小和当前显示的大小分开，只存用户自己选的。
- 已有笔记被别处改过后，旧草稿会盖住新内容 → 草稿记下笔记的修改时间，对不上就丢掉。
- 关窗后焦点回到页面顶部 → 回到打开前的位置。
新增断言在 `test/notes-window.test.mjs` 第 6 节。
