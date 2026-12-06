# 007 · 把不同周的同一门课归到一起

- 状态：已验收（2026-12-06 用户本机测试后合并，PR 1）
- 分支：`claude/project-thread-7u3p0z`（本次在云端会话里由 Claude 直接实现，没有经过 Codex；合并前由用户在本机跑全部测试并在自己的应用里查看）
- 用户批准：2026-12-06（用户在对话中确认顺序"课程归类 → 课前问题 → 重新设计"，并说"开始"）

## 目标（用户能感到的变化）

- 左栏不再是一长串平铺的周，而是按**课程**分组（例如 Debate、Encounters），每门课下面按周次排列（W4、W8……），每组可以折叠，折叠状态会被记住。
- 先**新建课程**，再在课程下面**添加一周**：选第几周（1–30，已经有的周不能重复选），可以给这一周起名字（不填就叫"Week N"）。
- 已有的周可以在概览的 ⋯ 里**"本周名称和课程…"**一次改名字、所属课程和第几周。
- 课程可以改名；删除课程只在它下面没有周时允许（两步：先看影响，再确认），不会连带删掉任何一周的资料。
- **旧数据不用重新上传**：还没归类的周放在"未归类"组。组头有"按名称自动归类…"：按周的名字猜课程和周次（DebateW4 → Debate 第 4 周，"EncW7"、"Week 05 · Topic"、"第3周" 也能认），先列出打算怎么归，确认后才执行；猜不出的留在"未归类"，可以手动改。

## 原因与相关代码

- 每一周是 `data/classes/Week_…/project.json` 一个独立项目，没有"课程"这一层；左栏 `web/src/components/Sidebar.svelte` 平铺 `GET /api/projects` 的结果。
- 新建在 `server.mjs` 的 `POST /api/projects`；改名在 `lib/week-actions.mjs` 的 `renameWeek`。

## 做法

1. **课程清单** `data/courses.json`：`{schema:1, courses:[{id:"c_xxxxxxxx", name, created}]}`。新文件 `lib/courses.mjs` 负责读写（串行、原子写入）、名称检查（1–60 字符、不换行、不与其他课程同名，大小写不敏感）。文件不存在时视为空清单（兼容已有数据，不需要迁移）。
2. **每一周加两个可选字段**：`courseId`（所属课程，没有就是未归类）、`week`（第几周，1–30 的整数，可以没有）。`name` 仍是这一周自己的名字。旧的 `project.json` 没有这两个字段，照常读取。同一门课里周次不能重复。
3. **接口**（同步写进 `docs/API.md`）：
   - `GET /api/courses`、`POST /api/courses {name}`、`POST /api/courses/:id/rename {name}`、`GET /api/courses/:id/delete-plan`、`POST /api/courses/:id/delete {confirm:true}`（有周时拒绝）。
   - `POST /api/projects` 增加可选的 `courseId`、`week`；给了 `week` 而没给名字时名字为 `Week N`。
   - `POST /api/projects/:id/week-place {courseId, week}`：改所属课程和周次（`null` 表示未归类 / 不写周次）。
   - 课程的增删改和 `week-place` 结束后推送 `{type:"list"}`，界面自动刷新。
4. **界面**：左栏分组、组内"＋ 添加一周"、底部"＋ 新建课程"、组头 ⋯（重命名课程 / 删除课程）；"未归类"组的"按名称自动归类…"；概览标题上方显示"课程 · 第 N 周"；概览 ⋯ 的"重命名本周"改为"本周名称和课程…"（名字、课程、第几周一个对话框）。收起的左栏仍是一列缩写，按课程顺序排列。

## 范围

- 可以改：`server.mjs`、新文件 `lib/courses.mjs`、`web/src/`（左栏、概览、`api.ts`、`store`、新文件 `web/src/lib/courses.ts`）、`public/next/`（构建产物）、`test/`（新增测试）、`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`、本卡。
- 不能改：`skills/`、`data/`、已有周的文件夹结构和 `id`、删除整周的流程。

## 固定验收测试

无（本次由 Claude 直接实现，测试一起写在 `test/courses.test.mjs` 和 `test/courses-browser.test.mjs`）。

## 验收标准

1. 新建课程、在课程下添加第 N 周（重复周次被拒绝）、改名、移动到别的课程或未归类、删除空课程（有周时拒绝、`confirm` 不为真时拒绝）都有接口测试。
2. 没有 `courses.json`、`project.json` 没有新字段时，课程列表照常显示，所有旧周在"未归类"里。
3. 按名称猜课程和周次的规则有单元测试（含猜不出的情况）。
4. 浏览器测试：在左栏新建课程、添加一周、看到分组；自动归类先列出计划，确认后旧周出现在对应课程下。
5. 全部测试通过；前端类型检查和构建通过。

## 风险与注意

- 不改周的 `id` 和文件夹，所以链接、记住的位置、任务都不受影响。
- 删除课程只删 `courses.json` 里的一条，而且只在课程为空时允许。

## 实现记录（Claude 填写）

- 新文件 `lib/courses.mjs`（课程清单读写和检查）、`web/src/lib/courses.ts`（分组、周的显示文字、按名称猜课程和周次、自动归类计划）。
- `server.mjs`：`/api/courses` 各接口、`POST /api/projects` 的 `courseId`/`week`、`week-place`；课程接口结束后也推送 `{type:"list"}`。
- 前端：`Sidebar.svelte` 改为按课程分组；`OverviewWorkspace.svelte` 标题上方显示"课程 · 第 N 周"，⋯ 里的"重命名本周"改为"本周名称和课程…"；`api.ts`、`store.svelte.ts` 读取课程清单；`Icon.svelte` 加向下箭头。
- 新测试：`test/courses.test.mjs`（猜测规则、分组和计划、接口与旧数据兼容）、`test/courses-browser.test.mjs`（浏览器里自动归类、新建课程、添加一周）。
- 调整了一个已有测试：`test/material-delete.test.mjs` 检查"课程列表独立滚动"时改为找新的滚动容器 `.list`、按 `ul.courses>li` 数行；检查的内容不变（列表自己滚动、设置留在窗口内、页面本身不滚动）。
- 测试结果（云端 Linux，Node 22，用 Chromium 代替 Edge）：全部测试 331 项，329 通过、1 项跳过（真实 PowerPoint）、1 项失败即上面这项，改选择器后单独跑通过；之后只改了左栏 CSS（去掉重复的一段），重跑了相关的 3 个测试文件，全部通过。前端类型检查 0 错误，已重新构建 `public/next/`。
- 用户需要在本机做：`runtime\node.exe --test test/*.test.mjs`；在自己的应用里点"未归类 → 按名称自动归类…"看计划是否合理（只改归属，不动资料）。
