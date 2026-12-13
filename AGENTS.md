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
| `public/` | 新前端构建产物（`public/next/`）和几个独立页面（原页渲染）与第三方库 | `public/next/` 只由构建生成，不手改 |
| `test/` | `node --test` 测试 | 新功能和修复都要补测试 |
| `docs/` | 开发文档：进度（`STATUS.md`）、系统结构与关键机制（`ARCHITECTURE.md`）、接口清单（`API.md`）、问题清单（`UI-ISSUES.md`）、信息架构（`IA-PROPOSAL.md`） | 随改随更新 |
| `data/` | **用户的私人课程资料与设置（含凭据）** | **禁止读取内容、修改、删除或提交** |
| `runtime/`, `agy-acp-server/`, `claude-agent-acp/`, `node_modules/` | 随包分发的可执行文件与依赖（`claude-agent-acp/` 是 Claude Agent ACP 的 Windows 独立版，不进 git） | 不要修改 |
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

- **分支：** 不直接在 `main` 上改。缺陷用 `fix/…`，功能用 `feature/…`，文档用 `docs/…`；云端的 Claude 用平台指定的 `claude/…` 分支。例外：发版或推送之后，只改 `docs/STATUS.md` 的进度记录可以直接提交在 `main` 上。
- **提交：** 一个提交只做一件事，提交信息用一句话说明"改了什么、为什么"。
- **测试：** 修改后运行全部测试（见下方"命令"）。浏览器测试需要本机有 Edge 或 Chrome（云端用 Chromium，见"命令（云端 Linux 容器）"）。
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

## 命令（云端 Linux 容器）

云端容器里没有 `runtime/`、`node_modules/`，用系统的 Node（22 以上）。2026-12-12 实测（PR 23–28 并入后）：全部测试 456 项，455 通过、1 项跳过（PowerPoint），约 100 秒；前端检查和构建正常。

| 做什么 | 命令 |
|---|---|
| 装依赖 | 项目根目录和 `web/` 各运行一次 `npm ci` |
| 浏览器测试用的浏览器 | 云端以 root 运行，Chromium 必须加 `--no-sandbox`：在项目外写一个包装脚本（例如 `/tmp/chrome`），内容 `exec /opt/pw-browsers/chromium-<版本>/chrome-linux64/chrome --no-sandbox "$@"`，再 `export CLASSROOM_BROWSER_PATH=/tmp/chrome` |
| 全部测试 | `node --test test/*.test.mjs` |
| 前端检查、构建 | 在 `web/` 里 `npm run check`、`npm run build` |
| 启动测试副本 | `node scripts/test-server.mjs --fresh` |

测不了的：真实 PowerPoint、Edge 下的绘制效果、`Start.cmd`、Antigravity / ChatGPT、用户的真实课程资料。

## 协作约定（多个开发助手轮流工作）

本项目由 Claude Code 和 Codex 等助手在**同一个文件夹**里轮流开发。进度靠 git 和 `docs/STATUS.md` 传递，不靠对话记录。

- **开始时：** 读本文件 → `docs/STATUS.md` → `docs/ARCHITECTURE.md`（改到相关部分时）→ `git status`、`git log --oneline -15`、`git branch`，弄清当前分支和未完成的事。
- **结束或换手前：** 提交全部改动（不留未提交的半成品；路径 A 由 Claude 审查后提交，Codex 不提交；云端容器会被回收，未推送的改动会丢失）；更新 `docs/STATUS.md` 的"当前状态"和"下一步"，与改动一起提交。
- **不要同时运行两个助手改这个文件夹。** 需要同时进行时，给另一个助手单独的分支和单独的文件夹（`git worktree`），完成后再合并。
- **先问用户，再做：** 调用任何模型或外部服务（包括用用户的账号测试）、推送（`git push`）、删除分支或数据、修改 `skills/`。用户的一次同意只对那一次操作有效。例外（用户 2026-11-30 同意）："开发路径"一节的路径 A 里，用户批准一个任务后，Claude 为这个任务运行 Codex 的各轮（实现、按审查意见修改）不再逐次询问；任务验收通过并入 `main` 后，Claude 推送 `main` 到 GitHub 不再询问（推送前确认没有隐私文件，推送后在报告里说明）。路径 B 在云端（用户 2026-12-06 同意）：用户批准一个任务后，Claude 推送这个任务的 `claude/…` 分支并开 PR 不再询问（推送前同样确认没有隐私文件）；把 PR 合并进 `main` 仍由用户决定。其他分支、发版、删除仍要先问。
- **查看真实数据：** 只能通过正在运行的应用接口（默认 `http://127.0.0.1:4317`），或复制到临时目录（不复制 `settings.json`）用完删除；只输出数字和结构（页数、耗时、字段名），不输出课程正文、提示词、模型回复、密钥或令牌。
- **换行符：** 由 `.gitattributes` 统一（2026-11-24）：文本文件一律 LF，只有 `.cmd`、`.bat`、`.ps1` 用 CRLF；`vendor/`、`public/vendor/` 原样保存。不要手动改换行符；工具写出 CRLF 时 git 会在提交时改回 LF。
- **发版：** 每个功能分支用一个合并提交并入 `main`（`git merge --no-ff`）；然后一个"Release x.y.z"提交：改 `package.json` 版本、在 `CHANGELOG.md` 的"新版本记录"最上面加一条（中文，写用户能感到的变化）、重新构建前端（用 `git add -A public/next` 提交，旧的构建文件才会一起删除），并跑全部测试。推送前先问用户。
- **Antigravity 请求日志：** 设置 → 高级可打开"保存 Antigravity 完整请求日志"，文件在 `data/diagnostics/acp/`；分析时只统计时间、数量、结构，不输出内容。

## 开发路径：Claude 直接实现（默认）或 Codex 实现（2026-12-06 起）

**2026-12-12 起：用户自己用 Codex 在 `D:\classroom-codex` 继续开发。** 这时用户直接给 Codex 布置任务，Codex 按本文件全部规则工作：开始前读本文件、`docs/STATUS.md` 和相关任务卡；在 `D:\classroom-codex` 里从最新 `main` 新建 `fix/…` 或 `feature/…` 分支；先写或更新测试，改完跑全部测试，改了 `web/` 就重新构建并在浏览器里检查；新任务卡编号先看 `docs/tasks` 里已有的（2026-12-12 时下一个空号是 035）；在这个分支上提交（用户要求时），**并入 `main`、推送、发版、删除分支或数据、调用模型都先问用户**；结束前更新 `docs/STATUS.md`。界面改动遵守 `docs/tasks/033-saas-redesign.md` 和 `docs/tasks/034-workspace-internals.md` 的设计规范。沙盒限制见"隐私文件"一节，仍然绝不关闭沙盒。

下面两条路径是 Claude 参与时的做法，仍然有效（用户找 Claude 时照此执行）。用户只和 Claude Code 对话时，Claude 负责规划和验收。代码由谁来写有两条路径（用户 2026-12-06 选定 Claude 参与时默认走路径 B）：

| | 路径 A：Codex 实现 | 路径 B：Claude 直接实现（**默认**） |
|---|---|---|
| 什么时候用 | 用户点名 Codex；或 Claude 建议、用户同意（例如大块、边界清楚的后端任务，想要另一个模型的视角） | 用户没指定时都走这条 |
| 谁写代码 | Codex，在 `D:\classroom-codex` | Claude，在本机单独的 worktree 或云端容器 |
| 谁审查 | Claude（最多 3 轮退回给 Codex） | Claude 自查，再做一次独立审查（见下） |
| 能否并行 | 同一时间只跑一个 Codex 任务 | 云端的多个讨论串可以各开一个分支并行 |

两条路径共用：任务卡（`docs/tasks/`，模板和给 Codex 的固定开头见 `docs/tasks/README.md`；卡上写"实现路径：A / B"）、固定验收测试、验收标准、本文件全部规则。

- **用户的文件夹**（本文件夹，双击 `Start.cmd` 运行）始终停在 `main`，只合并验收通过的代码；任何路径都不在这个文件夹里直接改代码。
- **小改动**（一句措辞、文档、一两行）由 Claude 直接改，不写任务卡。
- **大或有风险的任务**先出方案（路径 A 让 Codex 以只读方式出，路径 B 由 Claude 出），用户决定后再实现。

### 一个任务的流程

1. 用户提出要求；Claude 写任务卡（目标、范围、实现路径、固定验收测试、验收标准），向用户说明，用户批准后提交卡片和固定验收测试。
   **成组批准（用户 2026-12-01 同意）：** 用户可以在开头和 Claude 把一组任务的总方案谈定（例如"多任务并行"的卡 002–005）；之后组内各卡由 Claude 按总方案写好、直接提交并开始实现，不再逐卡请用户批准，每张卡并入 `main` 后简短报告。以下情况仍先停下问用户：要改变已谈定的方案或用户能看到的行为；需要用户的账号、调用模型或外部服务；提高 Antigravity/ChatGPT 的并发上限；删除数据或分支；发版；修改 `skills/`；3 轮审查仍不通过。
2. 从最新的 `main` 新建分支，按路径实现（下面两小节）。
3. 实现者在任务卡末尾写"实现记录"；Claude 审查，意见写进"审查意见"。审查都要：核对改动的文件都在范围内；读全部改动，对照验收标准和本文件的规则；跑全部测试；改了界面就用测试副本在浏览器里检查。
4. 通过后提交（提交信息说明改了什么、为什么），用 `git merge --no-ff` 并入 `main`（云端的 PR 用 GitHub 的合并提交方式），更新 `docs/STATUS.md`，推送 `main`，再告诉用户改了什么、在自己的应用里查什么。发版仍要用户同意。

### 路径 A：Codex 实现

- **工作文件夹：** `D:\classroom-codex`（同一仓库的 `git worktree`，没有 `data/`；需要用真实课程资料测试时用 `D:\classroom-testdata` 的副本，见"隐私文件"；`runtime/`、`node_modules/`、`agy-acp-server/`、`web/node_modules/` 是指向本文件夹的链接）。
- Claude 在这个文件夹里从 `main` 新建 `fix/…` 或 `feature/…` 分支，用 `scripts/codex-run.ps1` 运行 Codex（沙盒 `workspace-write`；只出方案或只审查时 `-ReadOnly`）。每次运行的日志、Codex 的最后报告和会话编号保存在系统临时文件夹的 `codex-jobs` 里。
- Codex 改代码、补测试、跑测试，写"实现记录"。**Codex 不提交、不合并、不推送、不切换分支**，不改"固定验收测试"，不改范围以外的文件。
- 需要修改时，Claude 用同一个会话（`-Resume <会话编号>`）把审查意见交给 Codex，**最多 3 轮**；仍不通过就停下来告诉用户。
- **同一时间只跑一个 Codex 任务**；Codex 运行时 Claude 不改它的工作文件夹。

### 路径 B：Claude 直接实现

- **在用户电脑上：** 用单独的 worktree（例如 `D:\classroom-claude`，建法同 `D:\classroom-codex`），分支用 `fix/…` 或 `feature/…`；测试和测试副本照"命令（Windows，本机）"。
- **在云端（Claude Code 网页版或项目讨论串）：** 在平台指定的 `claude/…` 分支上改；按"命令（云端 Linux 容器）"装依赖、跑全部测试、构建；推送这个分支并开 PR（推送规则见"协作约定"的"先问用户，再做"），PR 说明写：改了什么、测试结果、**需要用户在本机检查的项目**。云端没有 `data/`、没有测试副本、没有 PowerPoint、Edge 和用户的模型账号，涉及这些的验收标准在 PR 里列为"待本机验证"，由本机的 Claude 或用户确认后再合并。合并进 `main` 由用户决定（在 GitHub 上合并，或让 Claude 合并）；合并后用户在自己的文件夹里 `git pull` 才会用上。
- **先测试后代码：** 先写固定验收测试并确认它在改动前失败，再写实现；实现时不改它。
- **独立审查：** 自己写的代码自己审容易漏，所以实现完成后再从头审一遍：用代码审查工具（Claude Code 的 `/code-review`）或另开一个不带实现上下文的审查；高风险任务（数据迁移、删除、原件处理、并发）可让 Codex 用 `scripts/codex-run.ps1 -ReadOnly` 只读审查。审查结论和处理写进任务卡"审查意见"。
- 同样 **最多 3 轮** 自查修改；仍有没解决的问题就停下来告诉用户。

### 多个分支同时进行时

- **前端构建产物：** `public/next/` 由构建生成，不手工解决冲突。合并前先把最新 `main` 并入分支，冲突的 `public/next/` 直接用 `npm run build` 重建再提交（`git add -A public/next`）；没改 `web/` 的分支不提交构建产物。
- **`docs/STATUS.md`：** 分支里只在"已完成"顶部加自己的一条、改自己相关的"下一步"条目，不改写别人的条目；冲突时两边都保留。
- **合并顺序：** 先合并的不用动；后合并的分支并入最新 `main`、重跑全部测试再合并。

## 注意事项（之前踩过的坑）

- **打开"设置"会连接 Antigravity。** 正式运行的应用打开"服务与账号"时会自动读取模型列表，这算调用外部服务；看设置界面请用测试副本（`scripts/test-server.mjs`），在用户的应用里操作前先问用户。
- **跑全部测试时不要构建前端。** 测试使用 `public/next/` 里的文件，构建会删除旧文件，正在运行的浏览器测试会因此失败。先构建，再跑测试。
- **用 PowerPoint 的测试默认不跑。** 只有设了 `CLASSROOM_POWERPOINT=1` 才会在后台打开 PowerPoint；测试副本同样不会自动启动 PowerPoint。
- **Git Bash 里的转义。** 在 heredoc 或 `node -e` 里写含反斜杠、引号的代码很容易被改坏；需要用脚本改文件时，先把脚本写成临时文件再运行。
- **读不到 `data/` 是正常的。** 开发助手的权限会拦截读取 `data/`（连列文件也不行）；要了解真实数据，用正在运行的应用接口（`http://127.0.0.1:4317`），只输出数字和结构。
- **应用只接受本机地址。** `127.0.0.1` 和 `localhost` 都可以；其他名称和跨站请求会被拒绝（403）。

## 前端结构

- 2026-11-22（v2.26.0）起，`/` 是用 Vite + Svelte 5 + TypeScript 写的新前端，旧前端已删除。后端（`server.mjs`、`lib/`、`skills/`、`test/`）沿用。
- 视觉方向（2026-12-12 起，卡 033，取代早先的深青/浅砂）：米色底（#F5F1E8，卡片 #FFFDF8）、淡紫 #5B5793 是唯一强调色、字体（2026-12-13 用户决定）：按钮、列表、标签、表格等控件用打包的黑体（Inter + 思源黑体，正文 15/400，最小 13px），页面和卡片标题、整个左栏、顶栏面包屑、阅读正文（原文、译文、讲稿、引文）用打包的衬线（Source Serif 4 + 思源宋体，阅读正文 16/500，字重 400/500/600，只有 h1 用 700）；工作区工具栏标题用黑体 15/600；字号只用 13/14/15/16/17/20/28 七级，次要文字 #56505E；列表行统一网格，每页最多一个主按钮，开关用滑动开关；不使用装饰性插图，不用原作角色画和标志。设计规范以 `docs/tasks/033-saas-redesign.md`、`docs/tasks/034-workspace-internals.md`（工作区工具栏、提示条、空状态卡、滚动条、字号、补充二的设计评审规范）和 `web/src/styles/tokens.css` 为准；页面结构（首页 → 课程页 → 本周页，工作区：本周 / 课前问题 / 阅读 / 课堂 / Deep Dive）见 `docs/tasks/026-redesign-plan.md`，`docs/IA-PROPOSAL.md` 的视觉部分已过时。
- **信息架构**（2026-12-12 新界面，见 `docs/tasks/026-redesign-plan.md` 与卡 028–030、033）：首页 → 课程页 → 本周页；左栏回答"去哪儿"（首页 / 概念索引 / 课程→周 / 设置），顶栏是本周的工作区胶囊（本周 / 课前问题 / 阅读（课件、参考文献分开）/ 课堂 / Deep Dive）和工具（后台任务、我的笔记、提问（默认收起）、全局搜索 Ctrl+K）；设置为独立页面；打开课程回到上次位置。
- **目录：**
  - `web/`：前端源码。`web/src/lib/api.ts` 是唯一调用后端的地方；阅读数据缓存在 `web/src/lib/reader-cache.svelte.ts`（阅读页与概览共用）。
  - `public/next/`：构建产物，**提交进仓库**（用户不运行 npm）。改了 `web/` 必须重新构建并一起提交。
  - 页面在 `/` 提供，构建资源在 `/next/…`（`/next`、`/legacy` 跳回 `/`）。
  - `public/` 根目录只剩服务端需要的独立页面：`parse-render.*`、`render-audit.js`、`pptx-frame.*`（原页渲染与实时预览）和 `vendor/`。新鲜度规则在 `lib/workflow.mjs`，`web/src/lib/classroom.ts`、`deepdive.ts` 与之保持一致。
  - 浏览器测试通过 `test/helpers/app.mjs` 驱动界面（按看得见的文字和标签找元素）。
- **用户运行方式：** 双击 `Start.cmd`，不需要 npm、不需要构建。构建工具只是开发依赖，写在 `web/package.json`，装在 `web/node_modules/`（不碰根目录随包分发的 `node_modules/`）。用户运行的是这个文件夹当前检出的分支。
- **样式：** 颜色、字号、间距、状态色全部用 `web/src/styles/tokens.css` 中的变量，组件里不写裸色值；状态词和按钮位置遵守 `docs/IA-PROPOSAL.md` 第 2 节。
