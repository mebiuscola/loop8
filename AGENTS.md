# Classroom Local · 给 AI 开发助手的项目规则

本文件同时供 Codex（读 `AGENTS.md`）和 Claude Code（`CLAUDE.md` 引用本文件）使用。
开始任何修改前先读完本文件，再读 `docs/STATUS.md`（当前进度与待办）、`docs/ARCHITECTURE.md`（系统结构与关键机制）、`PRODUCT.md` 和 `docs/API.md`。

## 项目是什么

Windows 上运行的本地课程工作台：一个 Node.js 服务（`server.mjs` + `lib/`）加浏览器前端（`public/`）。
单一用户（比较文学学生），按"每周课程"组织课件、参考文献、课堂字幕/录音，生成双语阅读、课堂讲稿和 Deep Dive，并支持按范围提问。

## 目录

| 路径 | 内容 | 能否随意修改 |
|---|---|---|
| `server.mjs` | HTTP 服务与全部路由 | 可以，但接口变化要同步 `docs/API.md` |
| `lib/` | 业务逻辑（解析、模型路由、ACP、缓存、讲稿、Deep Dive 等） | 谨慎；改动必须有测试 |
| `skills/` | **本应用调用 AI 时使用的提示词**（不是开发助手的 skills） | 只在明确要求时修改 |
| `public/` | 新前端构建产物（`public/next/`）和几个独立页面（原页渲染、引文原文对照）与第三方库 | `public/next/` 只由构建生成，不手改 |
| `test/` | `node --test` 测试 | 新功能和修复都要补测试 |
| `docs/` | 开发文档：进度（`STATUS.md`）、系统结构与关键机制（`ARCHITECTURE.md`）、接口清单（`API.md`）、问题清单（`UI-ISSUES.md`）、信息架构（`IA-PROPOSAL.md`） | 随改随更新 |
| `data/` | **用户的私人课程资料与设置（含凭据）** | **禁止读取内容、修改、删除或提交** |
| `runtime/`, `agy-acp-server/`, `node_modules/` | 随包分发的可执行文件与依赖 | 不要修改 |
| `vendor/`, `public/vendor/` | 第三方库（pdf-lib、pdf.js、pptx 渲染） | 不要手改 |

## 不可违反的规则

1. **原件即证据。** 永不修改、覆盖或重命名 `Source/` 中的原始文件；同名不同内容的上传另存编号文件名。
2. **来源分明。** 原页、译文、课堂发言和 AI 分析在数据和界面上都要能区分，不能混成一种"内容"。
3. **不编造。** 不根据课件或文献编造讲师发言；保留课堂顺序；区分 Lecturer / Student / Unclear。
4. **保护用户数据。** 不读取、打印、提交 `data/` 和 `.env`；不在日志、诊断或错误信息中输出密钥、令牌或课程正文。
5. **后台任务不阻塞阅读。** 生成和解析在后台运行；停止任务时保留已完成的部分。
6. **只在用户要求时生成。** 讲稿、本节 Deep Dive、整周 Deep Dive 是三个独立操作，不自动触发。
7. **删除两步走。** 先 `*-plan` 展示影响，用户确认后再带 `confirm:true` 执行。
8. **兼容已有数据。** 任何改动都要能直接读取现有 `data/classes/*/project.json`；需要迁移时写迁移代码并测试，不要求用户重新上传或重新生成。

## 隐私文件（只留在本机，不得上传）

以下文件含用户的课程资料、设置和登录凭据，**不提交进 git、不推送、不贴进对话、不发送给任何模型或外部服务**（包括开发助手自己的云端）：

- `data/`：课程资料、设置（`settings.json` 含密钥和登录信息）、诊断日志（含 `data/diagnostics/acp/` 的 Antigravity 完整请求日志）。
- `.env`。
- 开发助手的本机私有设置，例如 `.claude/settings.local.json`。
- 从上述文件复制出来的任何临时副本（用完即删，不放进项目文件夹）。

做法：

- `.gitignore` 已排除这些文件；不要删改这些排除项，不要用 `git add -f` 加入它们。
- 提交前看 `git status` 和 `git diff --cached --stat`，确认没有这些文件；发现已暂存时取消暂存并告诉用户。
- 开发助手可能会自动读取或索引工作区：不要主动打开、搜索或引用这些文件的内容；需要了解真实数据时按下方"查看真实数据"的规定做，只输出数字和结构。
- 报错、日志、测试输出和提交信息里不写入这些文件中的内容、密钥或令牌。
- **课程资料测试副本（用户 2026-11-30 同意）：** Claude 用 `scripts/copy-test-data.ps1` 把 `data/classes`（各周的原件、解析结果、输出和缓存）复制到 `D:\classroom-testdata`；**不复制** `settings.json`、`.chatgpt-*`、`diagnostics/`、`.env`。Codex 可以读取和改动这份副本来测试（例如 `runtime\node.exe scripts/test-server.mjs --data D:\classroom-testdata`；运行时 `scripts/codex-run.ps1 -TestData D:\classroom-testdata` 让沙盒能写入它），用户知道这会让 Codex 读到课程内容。仍然：只用副本、绝不碰 `data/`；副本里没有模型设置，不调用任何模型；不把课程正文写进代码、测试、提交信息、任务卡或报告（只写页数、数量、结构）；副本坏了由 Claude 重新复制。
- **Codex 沙盒能读不能写（2026-11-30 实测）：** Codex 的沙盒只限制写入，不限制读取，它能读到本文件夹（包括 `data/`）；用户同意读取。**写入**本文件夹（包括 `data/` 和其中的原件）会被沙盒拒绝，Codex 只能写自己的工作文件夹 `D:\classroom-codex`、测试副本 `D:\classroom-testdata` 和系统临时文件夹。所以：Codex 运行时只用 `workspace-write` 或 `read-only` 沙盒，**绝不**用关闭沙盒的方式（`danger-full-access` / `--dangerously-bypass-approvals-and-sandbox`），也不把本文件夹加进可写目录。

## 工作方式

- **分支：** 不直接在 `main` 上改。缺陷用 `fix/…`，功能用 `feature/…`，文档用 `docs/…`。例外：发版或推送之后，只改 `docs/STATUS.md` 的进度记录可以直接提交在 `main` 上。
- **提交：** 一个提交只做一件事，提交信息用一句话说明"改了什么、为什么"。
- **测试：** 修改后运行全部测试（见下方"命令"）。浏览器测试需要本机有 Edge 或 Chrome。
- **版本号：** 以 `package.json` 的 `version` 为唯一来源。页面上的版本号和静态资源的 `?v=` 不要另外手写。
- **接口：** 前端只依赖 `docs/API.md` 中列出的接口。新增或修改接口时先改文档。
- **界面验证：** 改完界面要在浏览器里实际打开检查（截图或逐步操作），不能只看代码就宣布完成。
- **问题记录：** 用户反馈的界面问题记在 `docs/UI-ISSUES.md`，修复后在对应条目标注。
- **沟通：** 用户用中文交流；用通俗的话说明做了什么、为什么，技术细节从简；发现问题直接说。用户说"先给方案"时只给方案、不改文件；说"检查日志"时只统计时间、数量和结构。

## 命令（Windows，本机）

| 做什么 | 命令 | 在哪里运行 |
|---|---|---|
| 全部测试 | `runtime\node.exe --test test/*.test.mjs`（约 1 分钟，应全部通过） | 项目根目录 |
| 单个测试 | `runtime\node.exe --test test/<名称>.test.mjs` | 项目根目录 |
| 用真实 PowerPoint 测原页绘制 | 先设环境变量 `CLASSROOM_POWERPOINT=1`，再跑 `test/powerpoint-slides.test.mjs`（会在后台打开 PowerPoint；平时的全部测试不会启动 PowerPoint） | 项目根目录 |
| 前端类型检查 | `npm run check` | `web/` |
| 构建前端 | `npm run build`（输出到 `public/next/`） | `web/` |
| 前端开发服务器 | `npm run dev`（把 `/api` 转发到 `CLASSROOM_PORT`，默认 4317） | `web/` |
| 启动测试副本（看界面、试接口） | `runtime\node.exe scripts/test-server.mjs`（默认端口 4318；数据放在系统临时文件夹的 `classroom-test-data`，`--fresh` 清空，`--data <文件夹>` 另选，不能放在项目文件夹里）。测试副本打开设置时不会自动连接 Antigravity，也不会自动启动 PowerPoint | 项目根目录 |

用 `runtime\node.exe`（随包 Node）跑测试，与用户实际运行的版本一致。`web/` 的命令需要系统安装的 Node 与 npm；Git Bash 里找不到 `npm` 时先加 `PATH="/c/Program Files/nodejs:$PATH"`。

## 协作约定（多个开发助手轮流工作）

本项目由 Claude Code 和 Codex 等助手在**同一个文件夹**里轮流开发。进度靠 git 和 `docs/STATUS.md` 传递，不靠对话记录。

- **开始时：** 读本文件 → `docs/STATUS.md` → `docs/ARCHITECTURE.md`（改到相关部分时）→ `git status`、`git log --oneline -15`、`git branch`，弄清当前分支和未完成的事。
- **结束或换手前：** 提交全部改动（不留未提交的半成品；在下一节的工作流里由 Claude 审查后提交，Codex 不提交）；更新 `docs/STATUS.md` 的"当前状态"和"下一步"，与改动一起提交。
- **不要同时运行两个助手改这个文件夹。** 需要同时进行时，给另一个助手单独的分支和单独的文件夹（`git worktree`），完成后再合并。
- **先问用户，再做：** 调用任何模型或外部服务（包括用用户的账号测试）、推送（`git push`）、删除分支或数据、修改 `skills/`。用户的一次同意只对那一次操作有效。例外（用户 2026-11-30 同意）：下一节的工作流里，用户批准一个任务后，Claude 为这个任务运行 Codex 的各轮（实现、按审查意见修改）不再逐次询问；任务验收通过并入 `main` 后，Claude 推送 `main` 到 GitHub 不再询问（推送前确认没有隐私文件，推送后在报告里说明）。其他分支、发版、删除仍要先问。
- **查看真实数据：** 只能通过正在运行的应用接口（默认 `http://127.0.0.1:4317`），或复制到临时目录（不复制 `settings.json`）用完删除；只输出数字和结构（页数、耗时、字段名），不输出课程正文、提示词、模型回复、密钥或令牌。
- **换行符：** 由 `.gitattributes` 统一（2026-11-24）：文本文件一律 LF，只有 `.cmd`、`.bat`、`.ps1` 用 CRLF；`vendor/`、`public/vendor/` 原样保存。不要手动改换行符；工具写出 CRLF 时 git 会在提交时改回 LF。
- **发版：** 每个功能分支用一个合并提交并入 `main`（`git merge --no-ff`）；然后一个"Release x.y.z"提交：改 `package.json` 版本、在 `CHANGELOG.md` 的"新版本记录"最上面加一条（中文，写用户能感到的变化）、重新构建前端（用 `git add -A public/next` 提交，旧的构建文件才会一起删除），并跑全部测试。推送前先问用户。
- **Antigravity 请求日志：** 设置 → 高级可打开"保存 Antigravity 完整请求日志"，文件在 `data/diagnostics/acp/`；分析时只统计时间、数量、结构，不输出内容。

## Claude 规划审查、Codex 实现（2026-11-30 起）

用户只和 Claude Code 对话。Claude 写任务卡、运行 Codex、审查和验收；Codex 只在自己的工作文件夹里实现。任务卡模板和给 Codex 的固定开头见 `docs/tasks/README.md`。

- **两个文件夹：** 用户的文件夹（本文件夹，双击 `Start.cmd` 运行）始终停在 `main`，只合并审查通过的代码。Codex 在 `D:\classroom-codex`（同一仓库的 `git worktree`，没有 `data/`；需要用真实课程资料测试时用 `D:\classroom-testdata` 的副本，见"隐私文件"；`runtime/`、`node_modules/`、`agy-acp-server/`、`web/node_modules/` 是指向本文件夹的链接）里工作。
- **一个任务的流程：**
  1. 用户提出要求；Claude 写任务卡（目标、范围、固定验收测试、验收标准），向用户说明，用户批准后提交卡片和固定验收测试。
     **成组批准（用户 2026-12-01 同意）：** 用户可以在开头和 Claude 把一组任务的总方案谈定（例如"多任务并行"的卡 002–005）；之后组内各卡由 Claude 按总方案写好、直接提交并交给 Codex，不再逐卡请用户批准，每张卡并入 `main` 后简短报告。以下情况仍先停下问用户：要改变已谈定的方案或用户能看到的行为；需要用户的账号、调用模型或外部服务；提高 Antigravity/ChatGPT 的并发上限；删除数据或分支；发版；修改 `skills/`；3 轮审查仍不通过。
  2. Claude 在 Codex 的工作文件夹里从 `main` 新建 `fix/…` 或 `feature/…` 分支，用 `scripts/codex-run.ps1` 运行 Codex（沙盒 `workspace-write`；只出方案时 `-ReadOnly`）。每次运行的日志、Codex 的最后报告和会话编号保存在系统临时文件夹的 `codex-jobs` 里。
  3. Codex 改代码、补测试、跑测试，在任务卡末尾写"实现记录"。**Codex 不提交、不合并、不推送、不切换分支**，不改"固定验收测试"，不改范围以外的文件。
  4. Claude 审查：先核对改动的文件都在范围内，再读全部改动、对照验收标准和本文件的规则，跑全部测试，用测试副本在浏览器里检查。意见写进任务卡"审查意见"。
  5. 需要修改时，Claude 用同一个会话（`-Resume <会话编号>`）把审查意见交给 Codex，**最多 3 轮**；仍不通过就停下来告诉用户。
  6. 通过后由 Claude 提交（提交信息说明改了什么、为什么）、用 `git merge --no-ff` 并入 `main`、更新 `docs/STATUS.md`，推送 `main` 到 GitHub，再告诉用户改了什么、在自己的应用里查什么。发版仍要用户同意；未验收的分支不推送。
- **小改动**（一句措辞、文档、一两行）由 Claude 直接改，不交给 Codex；**大或有风险的任务**先让 Codex 以只读方式出方案，Claude 审查、用户决定后再实现。
- **同一时间只跑一个 Codex 任务**；Codex 运行时 Claude 不改它的工作文件夹。

## 注意事项（之前踩过的坑）

- **打开"设置"会连接 Antigravity。** 正式运行的应用打开"服务与账号"时会自动读取模型列表，这算调用外部服务；看设置界面请用测试副本（`scripts/test-server.mjs`），在用户的应用里操作前先问用户。
- **跑全部测试时不要构建前端。** 测试使用 `public/next/` 里的文件，构建会删除旧文件，正在运行的浏览器测试会因此失败。先构建，再跑测试。
- **用 PowerPoint 的测试默认不跑。** 只有设了 `CLASSROOM_POWERPOINT=1` 才会在后台打开 PowerPoint；测试副本同样不会自动启动 PowerPoint。
- **Git Bash 里的转义。** 在 heredoc 或 `node -e` 里写含反斜杠、引号的代码很容易被改坏；需要用脚本改文件时，先把脚本写成临时文件再运行。
- **读不到 `data/` 是正常的。** 开发助手的权限会拦截读取 `data/`（连列文件也不行）；要了解真实数据，用正在运行的应用接口（`http://127.0.0.1:4317`），只输出数字和结构。
- **应用只接受本机地址。** `127.0.0.1` 和 `localhost` 都可以；其他名称和跨站请求会被拒绝（403）。

## 前端结构

- 2026-11-22（v2.26.0）起，`/` 是用 Vite + Svelte 5 + TypeScript 写的新前端，旧前端已删除。后端（`server.mjs`、`lib/`、`skills/`、`test/`）沿用。
- 视觉方向：深青（#213B3A / #28665F）与浅砂（#EEEEE7），不使用装饰性插图。设计以 `web/src/styles/tokens.css` 和 `docs/IA-PROPOSAL.md` 为准。
- **信息架构**（`docs/IA-PROPOSAL.md`）：四个工作区：概览 / 阅读（课件、参考文献分开）/ 课堂 / Deep Dive；全局：课程列表、后台任务面板、提问（默认收起）；设置为独立页面；打开课程回到上次位置。
- **目录：**
  - `web/`：前端源码。`web/src/lib/api.ts` 是唯一调用后端的地方；阅读数据缓存在 `web/src/lib/reader-cache.svelte.ts`（阅读页与概览共用）。
  - `public/next/`：构建产物，**提交进仓库**（用户不运行 npm）。改了 `web/` 必须重新构建并一起提交。
  - 页面在 `/` 提供，构建资源在 `/next/…`（`/next`、`/legacy` 跳回 `/`）。
  - `public/` 根目录只剩服务端需要的独立页面：`parse-render.*`、`render-audit.js`、`pptx-frame.*`（原页渲染与实时预览）、`reading-reference.*`（引文原文对照）和 `vendor/`。新鲜度规则在 `lib/workflow.mjs`，`web/src/lib/classroom.ts`、`deepdive.ts` 与之保持一致。
  - 浏览器测试通过 `test/helpers/app.mjs` 驱动界面（按看得见的文字和标签找元素）。
- **用户运行方式：** 双击 `Start.cmd`，不需要 npm、不需要构建。构建工具只是开发依赖，写在 `web/package.json`，装在 `web/node_modules/`（不碰根目录随包分发的 `node_modules/`）。用户运行的是这个文件夹当前检出的分支。
- **样式：** 颜色、字号、间距、状态色全部用 `web/src/styles/tokens.css` 中的变量，组件里不写裸色值；状态词和按钮位置遵守 `docs/IA-PROPOSAL.md` 第 2 节。
