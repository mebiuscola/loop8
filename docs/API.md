# Classroom Local · 前后端接口清单

> 整理自 `server.mjs`（v2.25.17）。新前端只通过这里列出的接口与后端交互。
> 修改接口时，请同步更新本文件；未在此列出的行为不应被前端依赖。

## 通用约定

- 卡 035 的独立界面在 `/yuki/`，`/yuki` 跳转到该地址。原版仍在 `/`。两者使用相同接口与数据，保留原有井号后的页面路径。

- 服务只接受本机地址：Host 须为 `127.0.0.1:<端口>` 或 `localhost:<端口>`（2026-11-24 起接受 localhost），否则返回 `403`；带 `Origin` 且与 Host 不符时也返回 `403`。
- **手机和平板（2026-12-06，卡 014）：** 服务仍只监听 `127.0.0.1`。用户在电脑上运行 `tailscale serve --bg <端口>` 后，Tailscale 把 `https://<名称>.<tailnet>.ts.net` 转发到本机，并加上请求头 `Tailscale-User-Login`（客户端自己发的同名头会被 Tailscale 删掉）。远程访问打开时（`/api/remote-access`），Host 为已允许的 ts.net 地址（可带 `:443`）、`Tailscale-User-Login` 为已允许的账号的请求被接受，`Origin` 须为 `https://<该地址>`；其余仍为 `403`。带 `Tailscale-User-*`、`X-Forwarded-*` 或 `Forwarded` 头的请求即使 Host 是本机也不当作本机请求。远程请求在服务端被拒绝（`403`，体带 `remote:true`）的操作：`/api/settings…` 和 `/api/remote-access` 的非 GET 请求、`/api/chatgpt/login|disconnect`、`/api/acp/` 下除 `jobs`、`timings` 外的全部接口（含请求日志），以及路径中任一段含 `delete` 或 `clear` 的接口（含各 `*-delete-plan`）和 `DELETE` 方法。规则在 `lib/remote-access.mjs`。
- 请求体为 JSON（`Content-Type: application/json`），上传类接口例外（见下文）。
- 错误统一返回 `{ "error": "中文说明" }`，HTTP 状态非 2xx。前端直接把 `error` 显示给用户。
- `409`：材料或结果正在提交（存在 `.output-transaction.json` 或材料提交日志）。提示用户稍后重试或重启。
- 同一份材料正在解析、导入或清理时，冲突的操作会返回 `400`，错误会说明“这份材料正在由「…」处理”。
- 长任务返回 `202` 和一个任务对象，之后用对应的 `jobs` 接口轮询或取消。
- 进度与变化通知：`GET /api/events` 是服务器推送的事件流（SSE，`text/event-stream`）。每次课程数据保存后推送 `{type:"course", id, revision}`；任何修改 `/api/projects…` 的请求结束后推送 `{type:"list"}`（新建、改名、删除课程）。前端收到后重新读取 `GET /api/projects` 与当前课程，读取 `status`、`stage`、`files[].progress`、`tasks`。连接断开时浏览器自动重连（`retry: 3000`），前端在重连后补读一次，并在断开期间改回轮询。每 25 秒有一行注释保持连接。将来部署到服务器时，这个接口和其他接口一样需要登录保护；经过反向代理时要关闭缓冲（已发送 `X-Accel-Buffering: no`）。
- 凭据永不返回：设置接口会去掉 `apiKey`、`mineruToken` 等，只返回 `hasXxx` 布尔值。

记号：`:id` 是每周课程的 id（如 `Week_DebateW4_95c62a5a`），需要 `encodeURIComponent`。

---

## 0. 前端页面

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 新前端页面（`public/next/index.html`） |
| GET | `/next`、`/next/`、`/next/index.html` | `302` 跳到 `/`（地址栏中的 `#/…` 保留） |
| GET | `/legacy`、`/legacy/` | `302` 跳到 `/`（旧前端已在 v2.26.0 删除） |
| GET | `/parse-render.*`、`/render-audit.js`、`/pptx-frame.*` | 独立页面：原页渲染、实时 PPTX 预览 |
| GET | `/next/…` | 新前端构建产物，来自 `public/next/`。`index.html` 不缓存，其余带哈希的资源长期缓存；CSP 不允许内联脚本。未构建时返回 `404 {error:"新界面尚未构建。"}`；越出目录的路径返回 `400` |

## 0. 课程（把不同周的同一门课归在一起，2026-12-06）

课程清单存在 `data/courses.json`（`{schema:1, courses:[{id, name, created}]}`，文件不存在时为空）。每一周用项目对象的 `courseId` 和 `week`（1–30）记录归属，旧数据没有这两个字段时显示在"未归类"。课程的增删改结束后推送 `{type:"list"}`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/courses` | `{courses:[{id, name, created}]}` |
| POST | `/api/courses` | 新建课程。体：`{name}`（1–60 字符，不与其他课程同名，大小写不敏感）。返回 `201` 和课程 |
| POST | `/api/courses/:id/rename` | 体：`{name}` |
| GET | `/api/courses/:id/delete-plan` | `{id, name, weeks, deletable}`：删除前的影响 |
| POST | `/api/courses/:id/delete` | 体：`{confirm:true}`。只删除没有周的课程，不删除任何一周的资料 |

## 0a. 全局搜索（2026-12-12，卡 026）

一次搜所有课程、所有周的参考文献原文和译文、讲稿（还没生成讲稿或讲稿与字幕不再对应的课堂搜字幕原文）和我的笔记。只读本机已有的文字，不调用模型，不改动任何资料、译文、讲稿或笔记（和打开阅读页一样，可能刷新阅读索引缓存），不返回文件路径。每周的文字按文件大小和修改时间缓存，材料、译文、讲稿、笔记变了下次搜索就是新的。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/search?q=&group=&limit=` | `q`：1–200 字符，空格隔开的词都要出现在同一条里（可分别在原文和译文里），英文双引号包住的按整个词组；不分大小写和重音（é = e），全角字母按半角。`group`：只搜一组（`reading`/`transcript`/`notes`）；`limit`：每组最多返回几条（默认 20，最多 500）。返回 `{query, terms, groups:[{id, total, hits}], skipped:[{projectId, name, reason}]}`，组的顺序为 `reading`、`transcript`、`notes`，`total` 是全部命中数。每条命中都有 `projectId, weekName, courseId, course, week, field, matched, snippet:{text, marks:[[起,止]]}`（`marks` 是 `snippet.text` 里命中词的位置；`matched` 是原文中第一处命中的原样文字）。`reading`：`sourceId, source, key, pageIndex, printedPage`，`key` 与 `reference-reader` 段落的 `key` 相同，`field` 为 `original`/`translation`。`transcript`：`sessionId, session, sessionType, atMs, endMs, speaker`，`field` 为 `original`（讲稿英文）/`translation`（讲稿中文）/`subtitle`（字幕原文，`speaker`、`endMs` 为 null）。`notes`：`noteId, anchor, where, kind, gone, sourceRole`（`gone`：笔记所在的材料或课堂已删除；`sourceRole`：笔记所在材料的类型，不在材料上时为 null），`field` 为 `note`（笔记内容）/`quote`（划线的原话）。空查询或范围无效时 `400`。暂时读不到的周（整周正在删除、材料结果正在提交）列在 `skipped` |

## 0b. 概念索引（跨周、跨课程关联，2026-12-06，卡 011）

条目存在 `data/concepts.json`（`{schema:1, entries, relations, manualHits, hidden, dismissedTerms}`，文件不存在时为空）。条目类型 `type`：`person` 人物 / `concept` 概念 / `text` 文本 / `theme` 主题。`origin`：`term`（由术语表自动建）/ `manual`。

**出现处**不存盘，每次按当前原文找：条目名称或别名在课件原文（`kind:"ppt"`，带 `page`）、参考文献原文（`kind:"reading"`，带 `pageIndex`、`printedPage`）、课堂讲稿（`kind:"session"`，带 `sessionId`、`session`、`atMs`、`endMs`、`speaker`：`Lecturer` / `Student` / `Unclear speaker`）里逐字出现。AI 导读、Deep Dive、译文、图片说明不算。中日韩文字按子串匹配，其他按词边界、不区分大小写；人物和文本的名称含大写字母时区分大小写。主题不自动匹配。同一页或同一段算一处，带 `count`、`matched`、`excerpt`。每处出现都带所在周：`projectId`、`weekName`、`courseId`、`course`、`week`。

**归到条目**（`manual`）：用户选的一段原文，按原话找回，`status`：`found`（原处）/ `moved`（原文重新解析后在别处找到，位置字段为新位置）/ `lost`（`reason`："原文已变化"或"这一周已删除"，`anchor.quote` 保留原话）/ `unavailable`（这一周暂时读不到）。

正在删除或正在提交材料结果的周暂时跳过，列在 `skippedWeeks:[{projectId, name, reason}]`。错误：条目、周、课程不存在时 `404`，其余 `400`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/concepts` | `{entries, relations, skippedWeeks}`。每个条目带 `hits`（出现处数）、`weeks`、`courses`、`courseIds`（出现过的课程）、`crossCourse`，按周数从多到少排。读取时先按术语表补建条目：课件整课检查和参考文献术语表（只用已核对、与原件一致的）里**在 2 周以上出现**的术语，若还不是任何条目的名称或别名、也没被用户删过，就建为 `concept` 条目 |
| POST | `/api/concepts` | 新建。体：`{type, name, aliases?, chinese?, note?}`（名称、别名 1–120 字符不换行，别名最多 30 个；`note` 最多 5000 字符）。名称和别名（不区分大小写）只能属于一个条目。返回带统计的条目 |
| GET | `/api/concepts/:id` | `{entry, hits, hidden, manual, relations, mergedFrom, skippedWeeks}`。`hits` 是自动找到且没隐藏的出现处（每处有 `key`），`hidden` 是已隐藏的；`relations` 每条带 `direction`（`out`/`in`）和 `other` |
| POST | `/api/concepts/:id/update` | 体：`type`、`name`、`aliases`、`chinese`、`note` 中要改的字段 |
| POST | `/api/concepts/:id/merge` | 体：`{from}`。把条目 `from` 并入本条目：名称和别名成为本条目的别名，关系、归到条目的位置、隐藏记录都转过来 |
| POST | `/api/concepts/:id/split` | 体：`{from}`。拆回之前并入的条目。返回 `{restored}` |
| POST | `/api/concepts/:id/hide` | 体：`{hit, hidden}`。`hit` 为出现处的 `key`；`hidden:false` 恢复 |
| POST | `/api/concepts/:id/hits` | 把一段原文归到条目。体：`{projectId, anchor:{kind, sourceId, quote, page?, pageIndex?, atMs?}}`（讲稿的 `sourceId` 是课堂 id）。原话必须在这份材料的当前原文里找得到，否则 `400` |
| POST | `/api/concepts/:id/hits/:hitId/delete` | 体：`{confirm:true}` |
| GET | `/api/concepts/:id/delete-plan` | `{id, name, relations, manualHits, mergedFrom, keeps}` |
| POST | `/api/concepts/:id/delete` | 体：`{confirm:true}`。一并删除它的关系和归到条目的位置；之后不会再由术语表自动建回 |
| POST | `/api/concepts/relations` | 体：`{from, to, kind, note?}`。`kind`：`related` 相关 / `author` 提出者或作者 / `contrast` 对照或反驳 / `influence` 影响或继承 / `theme` 属于主题 |
| POST | `/api/concepts/relations/:id/delete` | 体：`{confirm:true}` |
| GET | `/api/concepts/week/:projectId` | 本周页"和以前的联系"：`{projectId, entries:[{entry, here, elsewhere:[{projectId, weekName, courseId, course, week, count}]}]}`，只列本周出现、别的周也出现的条目 |
| GET | `/api/concepts/course/:courseId` | 课程页"本课程的核心概念"：`{course, weeks:[{id, name, week}], rows:[{entry, cells:{周 id: 出现处数}}]}`，只列在本课程 2 周以上出现的条目 |

## 1. 每周课程（项目）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects` | 课程列表 |
| POST | `/api/projects` | 新建一周。体：`{name, courseId?, week?}`（`courseId`、`week` 可选，2026-12-06）；给了 `week` 而 `name` 为空时名称为 `Week N`；同一课程周次不能重复。返回 `201` 和新项目对象 |
| GET | `/api/projects/:id` | 完整项目对象（轮询进度也用它）。若有未完成的材料删除，会附带 `materialDeletionPending` |
| POST | `/api/projects/:id/week-rename` | 体：`{name}` |
| POST | `/api/projects/:id/week-place` | 改所属课程和周次。体：`{courseId, week}`，`null` 表示未归类 / 不写周次；同一课程周次不能重复。返回项目对象（2026-12-06） |
| GET | `/api/projects/:id/week-delete-plan` | 删除前的影响摘要 |
| POST | `/api/projects/:id/week-delete` | 体：`{confirm:true}`。永久删除整周 |

项目对象的主要字段：`id, name, courseId?, week?, created, status, stage, files[], bbText, revision, materialRevision, materialInputs, sessions[], chat[], tasks{}, preparation, generation, prep?`。`prep`（2026-12-06）：课前问题摘要 `{total, unanswered, draft, discussing, final, bbChanged}`，没有找过题的周没有这个字段，详见第 6A 节。`materialInputs`（2026-11-24）：`{revision, version, sources:{<材料 id 或 BB_Info>:{name, role, hash, pending?}}}`，本周各材料被"课程上下文"读取部分的指纹，`revision` 等于计算时的 `materialRevision`；`pending:true`（2026-12-11，`version` 2）表示这份材料还没解析或解析失败，Deep Dive 现在不读它，所以结果里没有它不算"新增"，解析后才算；讲稿（session）、`analysis` 和 `weekly` 生成时记下当时的 `sources`（字段名同为 `materialInputs`），用来判断 Deep Dive 是否过时（规则见 `lib/workflow.mjs`）。讲稿只在本节字幕更换时过时。

课程列表也返回各周的项目对象。顶栏和后台任务面板直接读取其中的 `tasks` 和 `files[].aiTask`，以及材料名和课堂名。

材料的 AI 解析状态 `files[].aiParse` 中：`incomplete` 是未能识别、需要重试的页数；`hints` 是还有未核对提示的页数；`notes` 是整份材料的附注（如缺少字体）。提示不影响页面状态（2026-11-23 起；旧结果在启动时按已保存的结果重新计数，不重新解析）。

## 2. 材料

任务排队、运行或暂停期间，修改它正在使用的材料、课程介绍或课堂字幕和录音会返回 400，说明任务名称和状态。上传新材料、新建课堂和重命名仍可进行。删除整周前须结束或取消该周的活动任务。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/projects/:id/bb` | 保存 Blackboard 介绍文字。体：`{text}` |
| POST | `/api/projects/:id/upload` | **原始字节上传**。头：`X-File-Name`（URL 编码）、`X-File-Role`（`bb`/`ppt`/`reading`/`srt`）。允许扩展名：bb `.md .txt .pdf`；ppt `.ppt .pptx .pdf`；reading `.pdf`；srt `.srt`。同名不同内容会自动编号另存 |
| POST | `/api/projects/:id/material-role` | 改材料用途。体：`{sourceId, role}`，role ∈ `ppt/reading/bb` |
| GET | `/api/projects/:id/source?id=` | 下载原件（录音走音频流） |
| GET | `/api/projects/:id/material-delete-plan?source=` | 删除影响摘要 |
| POST | `/api/projects/:id/material-delete` | 体：`{sourceId, confirm:true}` |
| POST | `/api/projects/:id/parsed?source=` | 导入外部解析 JSON（请求体为文本，≤30MB） |
| GET | `/api/projects/:id/analysis?source=` | 读取已导入的完整 PPT 分析 JSON |
| GET | `/api/ppt-skill` | 下载外部解析用的 `course-ppt-parser.zip` |

### AI 解析（单份材料）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/projects/:id/ai-parse` | 体：`{sourceId, fresh?, retryIssues?, retryFailed?, teachingPart?, pages?, part?}`。PPT 走 pptRecognition/Translation/Explanation，PDF 走 pdfRecognition。与其他任务有资源冲突时排队。返回 202，响应带项目对象和 `started:true`。**单页重做（2026-11-24）：** `pages`（页码数组，只用于已完成的课件页，不能与 fresh、retryIssues、retryFailed、teachingPart 同用）加 `part`：`all` 重新识别、翻译和解读，`translation` 只重新翻译，`explanation` 只重新解读。只重做这些页，其他页不变；沿用这份课件已保存的规则（本周其他材料变化不会让其他页重做）；不复用旧回复。原结果在新结果保存前保留，失败或停止时放回原结果（任务显示"重做未完成 / 已停止重做 · 保留原来的结果"）。完成后整课检查只重新检查该页所在的一组 |
| POST | `/api/projects/:id/ai-parse-cancel` | 体：`{sourceId}` |
| GET | `/api/projects/:id/ai-partial?source=` | 查看部分结果 |
| POST | `/api/projects/:id/task-dismiss` | 确认（"知道了"）一个失败或停止的任务。体：`{key}`。记在任务上：`tasks[key].dismissed` = 被确认的那次运行（`finished||paused||started` + `|` + `error`）；同一任务再次运行后失败会重新显示 |
| POST | `/api/projects/:id/hint-check` | 把某页的一条提示标为已核对（或撤销）。体：`{sourceId, page, hint, checked?}`；hint 必须是该页现有提示的原文；解析进行中时拒绝。返回 `{page, checked[], hints}` |
| POST | `/api/projects/:id/ai-partial-import` | 体：`{sourceId, confirm:true}`，采用部分结果 |
| POST | `/api/projects/:id/ai-cache-clear` | 体：`{sourceId}`，清除 AI 缓存 |
| POST | `/api/projects/:id/page-cache-clear` | 体：`{sourceId}`，清除 PPT 页面截图缓存（旧前端未使用） |

## 3. 课堂（Session）、字幕与录音

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/projects/:id/sessions` | 新建一节课。返回 `201 {project, session}` |
| POST | `/api/projects/:id/session-rename` | 体：`{sessionId, title}` |
| GET | `/api/projects/:id/session-delete-plan?session=` | 删除影响摘要 |
| POST | `/api/projects/:id/session-delete` | 体：`{sessionId, confirm:true}` |
| POST | `/api/projects/:id/audio-upload` | **原始字节上传**。头：`X-Session-Id`、`X-File-Name` |
| GET/HEAD | `/api/projects/:id/audio?id=` | 录音流（支持 Range） |
| POST | `/api/projects/:id/audio-binding` | 体：`{sessionId, offsetMs?…}`，录音与字幕对齐 |
| GET | `/api/projects/:id/transcript?session=&version=` | 双语讲稿时间线 |
| GET | `/api/projects/:id/reading-mentions?session=` | 讲稿里提到的参考文献（卡 031），本地匹配，不调用模型。`{mentions:[{paragraphId, start, end, kind, projectId, sourceId, source, pageIndex, key, excerpt}]}`。`kind`：`title`（文献标题）、`author`（作者）、`quote`（念出文献原文，连续 8 个词以上）。`start`/`end`：讲稿段落 `english` 里的字符位置。`projectId`：文献所在的周（同一门课的其他周也会匹配标题和作者）。`quote` 才有 `key`（与 `reference-reader` 段落的 `key` 相同）、`excerpt`（文献原文里对应的文字）和 `pageIndex`；其余为 null。拿不准的（太短或常见的标题、讲稿里也作普通词用的姓、同时对得上两份文献）不返回。课堂不存在时 `400` |

SRT 字幕通过 `upload` 上传，`X-File-Role: srt`。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/projects/:id/session-srt` | 体：`{sessionId, fileId}`，本节改用这节的另一份字幕（上传的或自动识别的）。改成录音识别出的字幕时，录音对齐也指向它（偏移 0）。任务使用这节时返回 400 |
| GET | `/api/projects/:id/subtitle-delete-plan?file=` | 卡 024：删除一份字幕前的影响 `{fileId, name, model, recognised, inUse, scriptBasis, deletable, reason}`。只有识别出来的版本、而且本节没在用、当前讲稿也不是按它生成的，才 `deletable:true`；否则 `reason` 写明原因 |
| POST | `/api/projects/:id/subtitle-delete` | 体：`{fileId, confirm:true}`，删除一份识别出来的字幕（清单和文件）。若保留的旧版本指向这份字幕，同时清除其 `origin.replacedBy` 标记。上传的字幕是原件，不能在这里删 |
| GET | `/api/projects/:id/subtitle-export?id=&format=srt\|vtt\|txt` | 下载字幕的另一种格式（WebVTT、每条一行的纯文本） |

### 3b. 本机语音识别（2026-12-07，卡 018）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/asr` | `{components:[{id,name,license,credit,supported,size,installed,job}], models:[{id,name,languages,summary,missing:[组件名]}], defaultModel}`（`summary` 是给用户看的模型区别，卡 024）。`job` 是本次运行中的下载：`{status:running\|done\|error\|cancelled, received, total, error}` |
| POST | `/api/asr/install` | 体：`{id}`，开始下载一个组件（立即返回 202 和新状态；同一组件正在下载时不重复开始）。手机、平板远程访问时拒绝 |
| POST | `/api/asr/install-cancel` | 体：`{id}`，取消下载，不留半个文件 |
| POST | `/api/asr/default` | 卡 024：体 `{model}`，把这台电脑能用的一个模型设为默认（存在识别组件文件夹的 `preferences.json`），返回新状态；`/api/asr` 的 `defaultModel` 随之改变，识别请求没给 `model` 时用它 |

组件：`runtime`（sherpa-onnx 2.0.3 的 Node 插件，来自 npm）、`ffmpeg`（仅 Windows，gyan.dev 9.0.2 essentials；其他系统用 PATH 里的 ffmpeg）、`vad`（Silero VAD）、`parakeet-v3`（Parakeet TDT 0.6B v3 int8，来自 Hugging Face）。每个文件都核对大小和 sha256 / sha512，装在应用文件夹的 `asr/`（不在 `data/`）。识别本身是 `process` 的 `transcribe` 任务（第 4 节）。

卡 019（2026-12-10）加 Whisper large-v3-turbo（模型 id `whisper-turbo`，只在 Windows x64 提供）：组件 `whisper-cpp`（whisper.cpp b5454 的 CUDA 12.4 版压缩包，只解出 `whisper-server.exe` 和它用的库，约 1.1 GB）和 `whisper-turbo`（`ggml-large-v3-turbo-q8_0.bin`，874 MB）。`models[]` 每项多了 `missingIds`（缺的组件 id）。识别中的 `stage` 写明用的是"显卡"还是"处理器"。

卡 020（2026-12-10）：可选组件 `speakers`（pyannote 分段 + TitaNet small 声纹，约 46 MB）。装了以后，每次识别结束都自动区分说话人，字幕行前加 `Lecturer: ` / `Student: `，拿不准的不加。`GET /api/asr` 多了 `speakers:{installed}`。识别出的字幕文件 `origin.speakers` 和任务的 `result.speakers` 记录 `{speakers, lecturer, lecturerShare, labelled, students}`，失败时是 `{error}`。已识别的录音再跑 `transcribe`（`fresh:false`）时直接用已保存的识别结果，只补做说话人区分。

## 4. 生成任务

`POST /api/projects/:id/process`，体：`{mode, sessionId?, sessionIds?, sourceId?, referenceProfileId?, engine?, pageIndex?, fresh?, useNotes?, model?, refreshStale?}`（`useNotes` 见第 6b 节；`refreshStale` 见下方"用旧设置生成的结果"）

生成、PDF 解析和单独启动的 AI 解析都在后台运行。两个任务用到相同资源且至少一项要写入时，后到的任务返回 202 并排队。排队记录包含 `status:"queued"`、`stage`、`queued`、`request`、`resources`。依赖任务结束后会自动尝试启动，服务重启会恢复队列。已排队、运行或暂停的任务键再次提交时返回 400。

| mode | 内容 | 用到的模型任务 |
|---|---|---|
| `preparation` | 课件识别、翻译、导读 | context, pptRecognition, pptTranslation, pptExplanation, deckReview（整课检查；未单独指定时跟随 pptRecognition。思考强度见 `modelThinking`（第 8 节），可为整课检查单设较低强度） |
| `session` | 本节课讲稿 | context, classroom, transcriptTranslation |
| `analysis` | 本节课 Deep Dive | context, deepDive |
| `week` | 整周 Deep Dive | context, weeklyDeepDive |
| `reference` | 参考文献翻译（2026-11-24 起）：先从这篇文献本身整理术语表（每约 3 万字一次请求，模型给出的词必须在原文中出现才保留，最多 120 条，存于 `Parsed/<id>/reference-terms.json`，原文解析不变时复用；失败时照常翻译并给出提示），再按约 4000 字符 / 12 段一批翻译（可跨页），按"材料解析并发数"同时进行；每批只带上批内出现的术语 `referenceTerminology`，不带课件的本周术语表 | referenceTranslation, referenceTerms（参考文献术语整理；未单独指定时跟随 referenceTranslation） |
| `transcribe` | 把本节录音在本机识别成字幕（需 `sessionId`；`model` 默认 `parakeet-v3`；`fresh:true` 从头识别，否则接着上次已识别的部分）。任务键 `transcribe:<sessionId>`，写入 `session:<id>`；全应用同一时间只运行一个识别。任务记录有 `recognized:{doneMs,totalMs}`，完成后有 `result:{fileId,cues,durationMs,model,adopted}`。结果存为本节的新 SRT 文件（带 `origin:{kind:'asr',…}`）；本节没有字幕或当前字幕也是自动识别的时设为本节字幕（`adopted:true`），否则保留用户上传的字幕 | —（本机模型，不用模型连接）。卡 024：`speakers:false` 这次不区分讲师和学生；`labelOnly:true` 只给某个识别版本补标说话人，这份不是本节正在用的就不改用。同一节课、同一份录音、同一个模型只留一份识别结果：新结果存好后，旧的那份记上 `origin.replacedBy`，本节没在用、当前讲稿也不是按它生成的就删除；否则等讲稿重新生成或换字幕时再删。改用规则：本节原来没有字幕、用的是被替换的那份或别的识别版本时改用新结果；用的是上传的字幕时不换 |
| `reading` | Reading / BB PDF 解析（需 `sourceId`）。先读 PDF 自带文字层，扫描件或文字损坏时交给 MinerU；`engine:"mineru"` 始终用 MinerU。完成后文件带 `parseSource`：`text-layer` 或 `mineru`（旧数据和导入的解析没有此字段） | — |

使用 ACP 或 ChatGPT 订阅并立即启动时，返回值带 `acpJobId` 或 `chatgptJobId`，可用第 7 节的 jobs 接口查询和停止。排队和自动启动后的状态通过项目任务记录与事件流查询。切换或关闭网页不会结束后台生成。单次模型请求仍按连接各自的超时处理。

已解析的参考文献和 BB PDF 在项目详情的 `files[].pdfRepairSource` 返回 `text-layer` 或 `mineru`，包括来自 MinerU 结果包的旧解析。其他材料省略该字段。`mode:"reading"` 支持以下操作，共用 `reading:<sourceId>` 任务和材料锁。

- `engine:"text-layer"` 在本机重读文字层，或补全已有 MinerU 解析的缺字页。`files[].progress` 报告完成情况。
- `engine:"page-ocr"` 与从 0 起的 `pageIndex` 只提交所选的 1 页到 MinerU。相同原件已有补识别结果时直接启用。
- `engine:"restore-page"` 与 `pageIndex` 停用该页补识别结果。两种单页操作都保留其他页，译文按原有段落匹配规则复用。

任务键为 `preparation`、`script:<sessionId>`、`analysis:<sessionId>`、`week`、`reference:<sourceId>`、`reading:<sourceId>`。旧数据中的 `reading` 键仍可读。每项任务可记录 `stage`（当前阶段或结束说明）、`error`、`warnings`、`failedStage`（失败时所在阶段）、`started`、`finished`、`paused`（暂停时间）、`endReason`，以及 `parallel`、`parallelTasks`（并行进度与正在处理的项目）、`parallelSummary`（上下文构建的进度汇总）。

任务状态包括 `queued`、`running`、`paused`、`cancelled`、`complete`、`partial`、`error`，以及旧数据的 `interrupted`。服务启动时，原本仍在运行的任务标为 `paused`，保留已保存的进度，以便用户手动继续。单独启动的 AI 解析用控制键 `ai:<sourceId>`，调度记录保存在材料的 `aiTask` 字段，逐页进度仍在 `aiParse`。

前端根据排队、运行或暂停任务的 `resources: {reads, writes}` 显示资源锁定说明。旧记录可能缺少 `resources`，服务端仍会判断。暂停或取消运行中的任务返回 202 后，前端等待项目记录确认状态变化。

参考文献翻译的 `tasks["reference:<sourceId>"]` 还可包含 `runId`、`phase`（`starting/glossary/translation/publishing`）、`waitingSince`（当前最早发出、尚在处理的模型请求）、`progress: {total,completed,blocked,reused}`（已保存段数、过滤段数及本次复用段数）、`models`（按 `referenceTerms/referenceTranslation` 分开记录已发请求的 `{model,provider}`）、`previous`（上一轮结果摘要）。`endReason` 区分已完成、内容过滤、手动停止、服务中断、排队取消和超时、限流、登录等失败原因。旧任务可能没有这些字段。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/output?name=&scope=` | 下载生成结果（Markdown）。`scope` 为 session id 或 `week` |
| POST | `/api/projects/:id/task-cancel` | 体：`{key}`。排队时恢复先前的任务记录，没有先前记录时移除队列条目。运行中返回 202 并请求停止，清理后标记 `cancelled`、`endReason:"user_cancelled"`。暂停的任务可直接取消。已发布结果和缓存保留 |
| POST | `/api/projects/:id/task-pause` | 体：`{key}`。运行中返回 202，撤回等待发送的请求，已发出的请求完成并缓存后标记 `paused`、`endReason:"user_paused"` 并记录暂停时间。PDF 解析返回 400，可用取消 |
| POST | `/api/projects/:id/task-resume` | 体：`{key}`。从已暂停的任务保存的参数和缓存继续，返回 202 和项目对象。资源冲突时排队 |
| POST | `/api/projects/:id/queue-cancel` | 「取消排队」按钮使用。体：`{key}`，仅在任务仍排队时恢复先前记录或移除队列条目。任务已开始时返回 400 |
| POST | `/api/projects/:id/reference-cancel` | 旧版参考文献停止入口。体：`{sourceId,runId}`，只停止对应的这一次运行。返回 202 |

### 用旧设置生成的结果（2026-12-09，卡 021）

保存的模型结果只在**换了模型**（种类、名称、API 地址）或**请求带图片而"看图"开关变了**时才不再使用。思考强度、最大输出长度、上下文长度、密钥、程序路径变了，已有结果照常使用，并记为"用旧设置生成"。

- `GET /api/projects/:id/stale-results` → `{context, items:[{mode:'session'|'analysis'|'week', sessionId?, label, count}]}`。`count` 是这一项里用旧设置生成、按现在设置仍会复用的结果数；`context` 是本周共用的课程上下文里这样的结果数（只报告，不单独重做）。参考文献按段保存译文，不在这里列出。
- `POST /api/projects/:id/process` 带 `refreshStale:true`（只对 `session`、`analysis`、`week`，且不与 `fresh` 同用）：这次运行里，本项自己的、用旧设置生成的结果用现在的设置重做，其他结果照常复用；课程上下文不重做。重做失败时旧结果保留。
- 任务完成时，`tasks[key].staleUsed` 记这次用了多少条旧设置的结果（没有时不出现）。

## 5. 阅读

### 课件

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/reader?version=` | 课件阅读数据（逐页原文、译文、细读）。有 AI 解析时，每页带 `hints:[{text, checked}]`（解析疑点，不影响页面状态），并带整份课件的 `notes`（例如本机缺少课件字体）。`renderKey`：当前原页图片的版本；`drawnBy`：原页由谁绘制 `{kind:"powerpoint"|"pdf"|"converting"|"approximate", engine?, generated?, reason?}`（approximate 为内置近似绘制，reason 说明为什么没有用 PowerPoint）。打开 PPT/PPTX 时若还没有 PowerPoint 绘制的原页，会在后台开始绘制 |
| GET | `/api/projects/:id/page-image?source=&page=` | 缓存的页面截图。带 `ETag`；请求带相同的 `If-None-Match` 时返回 304（不重新发送图片） |
| POST | `/api/projects/:id/preview?source=` | 生成预览。体：`{force?}`，返回 `202`。**PowerPoint 绘制原页（2026-11-24）：** 用本机 PowerPoint 时，打开课件副本（只读、无窗口、不运行宏），把每页（含隐藏页）导出为 1920 像素宽的 PNG，同时另存 PDF；这些 PNG 就是阅读页和发给模型的原页图片。PPT/PPTX 上传、打开阅读页、生成导读前会自动开始（导读会等它完成；失败时用内置近似绘制，只在用户点"用 PowerPoint 重新生成原页"时重试）。`force:true` 重新绘制。脚本以 `-ExecutionPolicy Bypass` 只对本次运行放行（Windows 默认禁止运行脚本）。测试中不自动启动 PowerPoint，除非设置 `CLASSROOM_POWERPOINT=1` |
| GET | `/api/projects/:id/preview-status?source=` | 预览状态。`slides:true` 表示原页图片由 PowerPoint 导出；`generated` 为生成时间 |
| GET | `/api/projects/:id/preview-file?source=` | 预览 PDF |
| POST | `/api/projects/:id/preview-pdf?source=` | 关联用户导出的 PDF（原始字节，≤150MB） |
| POST | `/api/projects/:id/preview-clear?source=` | 清理预览 |
| POST | `/api/projects/:id/ppt-page-preview` | 单页 PPT 试解析（用"单页 PPT 试解析"分配的模型，需图片输入）。体：`{sourceId, pageIndex}`（0 起）。返回 `202 {id, transport}`，`transport` 为 `acp` / `chatgpt` / `preview`，用第 7 节对应的 jobs 接口跟踪；结果 `result` 为 `{page:{paragraphs[{english,chinese}],closeReading}, warnings[]}`，只用于查看，不写入课程 |
| GET | `/api/projects/:id/preview-source?source=` | PPTX 原件字节（浏览器内渲染用） |
| GET | `/api/projects/:id/preview-fonts?source=` | PPTX 所需字体的本地匹配情况 |
| GET | `/api/preview-font/:name` | 字体文件 |
| GET | `/api/parse-resource/:rid/(file\|native)` | 网页内解析时的临时渲染资源 |

### 参考文献

阅读数据的 `pageOrigins` 按从 0 起的页号标记当前文字来源，`mineru` 表示单页补识别，`pdf-text-layer` 表示 MinerU 缺字页由文字层补全。`reusableOcrPages` 列出同一原件可直接重新启用的停用页号。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/reference-reader?source=` | 段落、译文和进度。段落是阅读用的整段：被换页、脚注或图隔开的同一句已接上，超过约 2500 字符的段只在句末分开；跨页的段落在开始页返回，带 `endPageIndex`（结束页，从 0 起）。`pageBreakChecks`：还要请模型判断的换页处数量（上一页的长段没有说完、下一页以大写或数字开始，规则判断不了）；下次翻译开始时先判断，答案存在 `Parsed/<id>/page-breaks.json`。`stale`：已发布译文对应的原件或解析与当前不同。`sourceChanged`：已发布译文记录了原件哈希，且与当前原件哈希不同。`terminology`：本文术语表 `{terms:[{english,chinese,scope,pages,alternatives?,alternativeSenses?}],status:"complete"|"partial",error,current}` 或 null（current 为 false 表示原文解析已更新，下次翻译时重新整理；`alternativeSenses` 是 `[{chinese,scope}]`，本文其他部分给出的其他译法和适用范围，与 `alternatives` 一一对应）。AI 整理，界面与原文、译文分开显示。`filtered`（卡 041、042，只有数字）：`{notice, invisible, cover, repeated, readmitted, restored, furniture}`，前四项是阅读正文里没有收入的块数：`notice` JSTOR 下载声明、`invisible` 只有控制字符的行、`cover` JSTOR 封面页的块、`repeated` 判定为页眉页脚的重复短行；`restored` 是旧规则（卡 041 之前）会去掉、现在恢复显示的块数；`readmitted`（卡 042）是 PDF 文字层当作页眉、页脚或小字印记、但其实是正文首行或脚注而重新收入的块数（只用于文字层解析的文献）；`furniture` 是解析器标为页眉、页脚、页码或 discarded、且仍不进阅读正文的块数。原件和解析结果里这些内容都还在 |
| GET/HEAD | `/api/projects/:id/reference-file?source=` | 参考文献 PDF 原件 |
| GET | `/api/projects/:id/reading-reference?ref=` | 旧的引文地址（Deep Dive、提问回答、导出的 Markdown 里的 Reading 引文链接）。`302` 转到应用内 `/#/w/<id>/read/cite/<ref>`，由阅读页定位（卡 025；原来的独立页面已删除） |
| GET | `/api/projects/:id/reading-reference-locate?ref=` | 引文在双语阅读页里的位置，供跳转和悬停小卡使用，不调用模型。总是 `200`：`{status, message, sourceId, source, role, pageIndex, printedPage, excerpt, evidenceKind, paragraph}`。`status`：`found`（找到段落）、`page`（引文有效但双语正文里没有这段，只能到页）、`visual`（引的是 AI 图像描述，不在双语正文里）、`stale`（原件或解析在生成后更新过，无法精确定位；只给 `sourceId`/`source`）、`courseware`（这份材料已改为课件，`pageIndex` 指课件页）、`removed`（材料已移除或改作 BB 材料）、`invalid`（本地引用记录不存在）。`excerpt` 与双语阅读页一样将简单的行内公式转为普通字符（如脚注号 ¹），仍用原始摘录校验引用。`paragraph`：`{key, english, chinese, status, earlierChinese?}`（与阅读页显示的同一份译文；`earlierChinese` 是分段时的旧译文），`key` 与 `reference-reader` 段落的 `key` 相同；没有时为 null。`message`：给用户看的一句说明（`found` 时为空） |
| GET | `/api/projects/:id/reading-reference-data?ref=` | 引用数据（兼容旧用法；原件或解析变化时 `400`） |

复用课件解析的参考文献只在正文段落里返回原文，旧译文按原段落匹配。`needsReparse` 为真表示旧课件解析没有可读的文献原文，可重新解析 PDF。原件和解析报告仍保留。

## 6. Ask 问答

`POST /api/projects/:id/ask`，体：`{question, scope, focus, useNotes?}`（`useNotes` 见第 6b 节）

- `question`：1–10000 字符。
- `scope`：默认 `week`；可指向某节课、某份课件或参考文献。`focus` 可指定页码等，由后端 `validFocus` 校验。
- 同一 `[scope, focus]` 不能同时问两次。
- 普通 API 模型直接返回结果；ChatGPT 订阅返回 `202 {chatgptJobId}`，ACP 返回对应 job。

## 6b. 我的笔记（2026-12-06，任务卡 015）

用户自己的划线和批注，每周一个文件 `Notes/notes.json`（`{schema:1, notes:[…]}`），不在 `project.json` 里；没有这个文件的旧周等于没有笔记。笔记只由用户写，模型只读不写。

笔记：`{id, kind:"highlight"|"note", text, color:"yellow"|"green"|"blue"|"pink", anchor, created, updated}`。`text` 为空就是划线（`kind:"highlight"`），有文字就是批注。`anchor` 记住笔记在哪：

- 课件：`{type:"ppt", sourceId, sourceHash?, pageIndex, paragraph, side:"original"|"translation", quote?, prefix?, suffix?}`（`paragraph` 是阅读数据里本页 `paragraphs` 的序号）
- 参考文献：`{type:"reading", sourceId, sourceHash?, key, pageIndex, side, quote?, prefix?, suffix?}`（`key` 是 `reference-reader` 段落的 `key`）
- 讲稿：`{type:"session", sessionId, srtId?, atMs, side?, quote?, prefix?, suffix?}`（`atMs` 是字幕时间，重新生成讲稿后不变）
- 整份材料 `{type:"source", sourceId}`；本周 `{type:"week"}`

`quote` 是划下的原话（≤2000 字），`prefix`、`suffix` 是前后各至多 60 字，用来在原文变化后重新找到位置：阅读页先在原段落找，找不到就在同一材料的其他段落找（"已移到别处"），还找不到就显示"原文已变化"，笔记和原话保留。讲稿笔记找不到原话时留在它的时间点。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/notes` | `{notes:[…]}`，按材料、页、时间排序 |
| POST | `/api/projects/:id/notes` | 体：`{anchor, text?, color?}`。划线必须有 `quote`，批注必须有 `text`（≤5000 字）。返回 `201` 和笔记 |
| POST | `/api/projects/:id/notes/:noteId` | 体：`{text?, color?}`，只改给出的字段 |
| POST | `/api/projects/:id/notes/:noteId/delete` | 体：`{confirm:true}`（界面先确认） |
| GET | `/api/projects/:id/notes-export` | Markdown 下载：按位置分组，每条带位置、原话和笔记 |

删除计划：`week-delete-plan` 返回 `notes`（整周删除时一并删除的笔记数）；`material-delete-plan`、`session-delete-plan` 返回 `notes`（这份材料或这节课上的笔记数，删除后笔记保留，显示"原处已删除"）。

提问和 Deep Dive：`ask` 体可带 `useNotes:false`（默认带上）；`process` 的 `analysis`、`week` 可带 `useNotes:false`（默认带上，保存在任务的 `request` 里）。带上时，模型输入多一个 `userNotes` 字段（`[{where, marked?, note? | kind:"highlight only"}]`）和 `userNotesRule`，与原文段落、课堂证据分开；按范围挑选：整周提问用全部，"本周教学材料"用材料和本周笔记，某节课只用这节课的，某份材料或某页只用那份或那页的；本节 Deep Dive 用本节课、材料和本周的笔记（不含别的课），整周 Deep Dive 用全部。Deep Dive 的 `analysis` 记下 `notesUsed`（实际交给模型的条数）。笔记变化不会让 Deep Dive 显示"过时"。
## 6A. 课前问题（2026-12-06，任务 008）

从本周课程说明里找出要完成的题目，起草英文答案（逐段附中文对照），和 AI 讨论修改，也可以手改。数据存在周文件夹 `Prep/questions.json`；旧周没有这个文件时就是没有题目。

**题目对象：** `{id, text, origin:"extracted"|"manual", quote, found, inBb, final, status, words, running, answer:{rev, paragraphs:[{id, english, chinese, source, chineseStale, rev}]}, evidence:[{cite, sourceId, source, kind:"courseware"|"reference", pageIndex, printedPage, use}], uncertainty, suggestion, versions:[{rev, at, why:"draft"|"accept"|"manual"|"restore", paragraphs}], chat:[{role:"user"|"ai", text, at, mode?}]}`。
- **题组（卡 010，2026-12-06）：** `groups[]` 每项 `{id, premise, quote, found, inBb, origin, readings:[{text, sourceId}], readingsEdited, summary}`：`premise` 是前提（如 "Read X and answer the following questions"），和题目一样逐字核对；`readings` 是前提点名的文献，`sourceId` 为本周参考文献的 id，对不上时为 null（界面显示"本周没有上传这篇"）；`summary` 是这组题的状态计数。题目多 `groupId`（null 表示"其他问题"）和 `number`（原编号，如 `1`、`a`）。`Prep/questions.json` 为 `schema: 2`；更早的数据读出来是空的（用户决定清掉，不迁移）；下次写入时旧文件改名为 `Prep/questions.v1.json` 留着，不覆盖。
- `quote` 是题目在课程说明里的原句；`found` 为假表示原句在课程说明里找不到（模型可能编了题），界面要提示核对。`inBb` 为假表示课程说明改过之后原句已经没有了（题目不删除）。
- `status`：`unanswered` 未作答 / `draft` 草稿 / `discussing` 讨论中（有未处理的建议）/ `final` 已定稿。`words` 是英文字数。`running`：正在进行的 AI 请求 `{kind:"draft"|"discuss", jobId, transport, started}`，没有时为 null。
- 段落 `source`：`ai_generated` AI 生成、`ai_revised` AI 修改、`manual` 我改过。`chineseStale` 为真表示只改了英文、中文可能没跟上。
- `suggestion`：AI 的修改建议 `{id, baseRev, at, mode, instruction, note, changes:[{id, kind:"replace"|"insert"|"delete", paragraphId?, after?, english?, chinese?, chineseOnly?, state:"open"|"accepted"|"edited"|"rejected"}]}`；没有时为 null，所有条目处理完后变回 null。
- **AI 不覆盖答案：** 只有答案为空时，起草结果直接成为答案；其他情况都进 `suggestion`。
- **题目清单由学生自己改（卡 026，2026-12-12）：** 题目多 `textEdited`（改过题目文字）、`originalText`（第一次改之前的原句，只有找到的题有）、`notesEdited`；题组多 `premiseEdited`、`originalPremise`、`notesEdited`。改过的前提仍是 `origin:"extracted"`（2026-12-12 以前改过的前提是 `manual`，照旧读取）。把文字改回原句就不算改过。重新找题时：改过的题目文字、题号、前提、说明不被覆盖；手动删除的题目或题组不再加回（`Prep/questions.json` 的 `dismissed` 记下原句）；排过顺序的清单不再按课程说明重排，新找到的题放在所在题组末尾，新的题组或单独的题放在课程说明里它前面那一项之后。
- `GET /prep` 多 `order:[{groupId|null, questions:[id…]}]`（清单的显示顺序，界面照它显示）和 `manualOrder`（是否排过顺序；没排过时按课程说明的先后）。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/:id/prep` | `{courseInfo, found, bbChanged, summary, finding, groups[], questions[], readings[]}`。`groups`：题组（见上）；`readings`：本周参考文献 `[{sourceId, name}]`，供指定文献用；`courseInfo`：找题用的课程说明全文（`bbText` 加课程介绍 `.md/.txt`），界面用它高亮原句；`found`：上次找题时间，没找过为 null；`bbChanged`：课程说明在上次找题之后改过；`finding`：正在进行的找题请求或 null |
| POST | `/api/projects/:id/prep-find` | 从课程说明（`bbText` 和用途为课程介绍的 `.md/.txt`）找题；同一题组（一个部分，如 lecture、seminar）里的几道题合成一道（卡 040）。返回 `202 {id, transport}`。同一周同时只能找一次 |
| POST | `/api/projects/:id/prep-draft` | 体：`{questionId}`。起草，返回 `202 {id, transport}`。证据只来自本周已解析的课件和参考文献，不读课堂字幕和生成结果；题目在题组里时，前提点名的文献排在最前，并把前提和同组其他题目一起交给模型 |
| POST | `/api/projects/:id/prep-discuss` | 体：`{questionId, mode, message?}`。mode ∈ `revise`（按 message 修改，必填）、`concise` 更简洁、`chinese` 重写 `chineseStale` 段的中文、`on-topic` 检查是否切题（只回意见）、`hints` 只给提示（只回意见）。返回 `202 {id, transport}`。每道题同时只能有一个 AI 请求 |
| POST | `/api/projects/:id/prep-change` | 体：`{questionId, changeId, action:"accept"|"reject"|"accept-edited", english?, chinese?}`。段落在建议之后被改过时 `accept` 返回 409，只能拒绝或 `accept-edited`（用给的文字，来源 `manual`） |
| POST | `/api/projects/:id/prep-answer` | 体：`{questionId, rev, paragraphs:[{id?, english, chinese}]}`。整份保存，`rev` 不是最新返回 409。文字变了的段落来源变 `manual`，任何修改都取消定稿 |
| POST | `/api/projects/:id/prep-question` | 体：`{action:"add", text, after?, groupId?, number?}` / `{action:"edit", questionId, text?, number?, notes?:[…]}`（至少给一项；`notes` 最多 6 条，给了就记为手改） / `{action:"group", questionId, groupId}`（移到别的题组，null 为"其他问题"）/ `{action:"split", questionId, parts:[…]}` / `{action:"merge", questionId, otherId, text?}`（不给 `text` 时两题各占一行、题号放在行首，题号清空，合成一块；卡 040）/ `{action:"move", questionId, to}` |
| GET | `/api/projects/:id/prep-group-delete-plan?group=` | 删除题组前的影响 `{groupId, premise, questions, answered}` |
| POST | `/api/projects/:id/prep-order` | 体：`{sections:[{groupId|null, questions:[id…]}]}`，必须列出全部题目和题组各一次（缺了或重复返回 400）。按这个顺序保存，之后重新找题不再重排；题目换了题组同 `group` 动作。排过顺序后，题组的 `move` 和单独题目的 `move` 返回 400（改用本接口） |
| POST | `/api/projects/:id/prep-group` | 体：`{action:"add", premise}` / `{action:"edit", groupId, premise?, notes?:[…]}` / `{action:"readings", groupId, readings:[{text, sourceId}]}` / `{action:"move", groupId, to}` / `{action:"delete", groupId, confirm:true}`。删除题组不删题：题目移到"其他问题"，答案不动 |
| POST | `/api/projects/:id/prep-final` | 体：`{questionId, final}`。没有答案或有未处理的建议时不能定稿 |
| POST | `/api/projects/:id/prep-restore` | 体：`{questionId, rev}`。退回某个版本，本身记一个新版本 |
| GET | `/api/projects/:id/prep-delete-plan?question=` | 删除一道题前的影响 `{questionId, text, status, paragraphs, versions, chat}` |
| POST | `/api/projects/:id/prep-delete` | 体：`{questionId, confirm:true}` |
| GET | `/api/projects/:id/prep-export` | 本周全部问答，Markdown 文件 |
| GET | `/api/prep/jobs/:jobId` | `transport` 为 `api` 或 `chatgpt` 的请求状态（同第 7 节的 jobs）；`acp` 的用 `/api/acp/jobs/:jobId`。关掉网页也继续 |
| POST | `/api/prep/jobs/:jobId/cancel` | 停止；已经写回的结果保留 |

模型分配：`prepQuestions` 课前找题、`prepAnswer` 课前问题起草与讨论，没有单独分配时跟随 `qa`（模型和思考强度都跟随）。

## 7. 后台任务（jobs）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/acp/jobs/:jobId` | ACP 任务状态 |
| POST | `/api/acp/jobs/:jobId/cancel` | 停止 |
| POST | `/api/acp/jobs/:jobId/permission` | 体：`{permissionId, optionId}` |
| GET | `/api/chatgpt/jobs/:jobId` | ChatGPT 订阅任务状态 |
| POST | `/api/chatgpt/jobs/:jobId/cancel` | 停止 |
| GET | `/api/preview/jobs/:jobId` | 预览任务状态 |
| POST | `/api/preview/jobs/:jobId/cancel` | 停止 |

## 8. 设置与模型连接

`acpConcurrency` 和 `chatgptConcurrency` 可通过 `/api/settings/editor` 的 `advanced` 分类保存，分别限制全应用同时进行的 Antigravity 和 ChatGPT 模型请求数，默认都是 2；`acpConcurrency` 只接受整数 1 或 2，`chatgptConcurrency` 接受整数 1 到 5（用户 2026-12-11 要求放宽；OpenAI 只写了用量上限，额度用完时全应用暂停 ChatGPT 请求）。生成、AI 解析、提问、单页试解析和模型测试共用这两个上限。超额请求等待空位。Antigravity 要超过 2，必须先找到 Google 官方说明并写进文档。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/settings` | 旧版设置读取（脱敏）。当前前端未调用 |
| POST | `/api/settings` | 旧版整体保存。当前前端未调用 |
| GET | `/api/settings/editor` | 新设置编辑器数据（脱敏，含 `acpPaths`、`modelProfiles`）。`testCopy`：是否为测试副本（`scripts/test-server.mjs` 启动，`CLASSROOM_TEST_COPY=1`）；为真时设置页不自动读取 Antigravity 模型列表。`acpBundled`：随包分发的 `agy-acp-server\agy_acp_server.exe` 的绝对路径，文件不存在时为空字符串；只读，不写入设置 |
| GET | `/api/acp/traces` | Antigravity 完整日志列表（设置 `acpTrace` 为 true 时每次请求写一个文件到 `<data>/diagnostics/acp/`）：`{enabled, files:[{name,size,at}], totalBytes}`。日志含课程内容（发送的全文、思考、工具调用与结果、回复），只存在本机，从不打印 |
| GET | `/api/acp/traces/:name` | 下载一个日志文件（JSON Lines：request、每条消息、permission、result 或 error） |
| POST | `/api/acp/traces-clear` | 体：`{confirm:true}`，删除全部日志文件 |
| GET | `/api/acp/timings` | 最近 50 次 Antigravity 请求各阶段耗时（秒）：`{timings:[{at,total,phases:{starting,initialize,authenticate,session,config,prompt,responding,thinking,tools,generating},reusedProcess,reusedSession,images,model,thoughtUpdates,toolCalls,toolKinds,toolTimeout?,noTools,promptChars,imageKB}]}`（promptChars：本次发送的文字字符数；imageKB：图片大小）（prompt：请求发出到 Antigravity 有任何动静；responding：有动静但还没开始思考；thinking：从第一段思考起；tools：智能体自己的工具调用；generating：从回答的第一个字起；思考内容只计数、不保存；toolKinds 只记工具类别的次数，例如 {search:2}，不记查询内容。工具调用累计超过 120 秒的请求会停止（toolTimeout），并以不使用工具的方式重新请求一次。Antigravity 可用的工具由 `skills/agent_tools.md` 规定（只用网页搜索辨认图片，外部信息标明来源）。课件每页各用一个新会话（2026-11-23 起不再共用：共用后上下文变长，并没有更快））；不含请求或回复内容。Antigravity 的"测试"结果也附上这次的耗时 |
| POST | `/api/settings/editor` | 分区保存。体：`{section, …}`。section ∈ `model`（体含 `profile`、`acpPaths?`）、`delete-model`（`profileId`，删除一个模型）、`delete-connection`（`connectionId`，删除一个 API 连接下的全部模型）、`models`、`routes`（`modelRoutes`、`modelThinking`、`fallbackProfileId`、`fallbackEnabled`）、`mineru`、`preview`、`advanced`（advanced 含 `acpTrace`：保存 Antigravity 完整过程，默认关闭）。一个 API 连接可有多个模型：每个模型仍是一个 `profile`，同一连接的模型带相同的 `connectionId`（没有时等于自身 `id`，即单模型连接）；`baseUrl`、`outputTokenField`、`name`（连接名称）属于连接，保存其中一个模型时同步到同连接的其他模型，带新密钥或清除密钥时密钥也同步；新加的模型不带密钥时使用该连接已保存的密钥。**思考强度（2026-11-24）：** `modelThinking` 为每项功能单独设置思考强度 `{<功能>:<级别>, _default:<默认模型的级别>}`，与所选模型分开保存；没有设置的功能跟随所跟随的功能（单页试解析、整课检查跟随课件识别，参考文献术语整理跟随参考文献翻译）或默认模型，都没有时用模型自身的设置（Antigravity 连接的 `acpThinking`）。发送方式：Antigravity 切换会话的思考选项（级别来自读取模型列表）；API 连接加 OpenAI 兼容参数 `reasoning_effort`（low/medium/high）；ChatGPT 订阅加 `reasoning:{effort}`（级别来自该模型列出的级别，没有时为 low/medium/high）。API 与 ChatGPT 设置了思考强度时计入模型标识（`routeHash`），未设置时与以前相同 |
| POST | `/api/settings/model-test` | 测试某个模型连接。体：`{kind, profile}`，kind ∈ `ai/text/json/vision/inspect/login`。返回 `202` 任务。Antigravity 的 `inspect`（读取模型列表）结果中，`models[]` 每项带 `thinkingLevels:[{value,name}]`：该模型可选的思考强度，`[]` 表示此模型没有（2026-11-24 起逐个模型读取，只切换会话设置、不发送请求） |
| POST | `/api/settings/test` | 测试 MinerU、视觉模型等。体：`{kind, settings?, task?}` |
| GET | `/api/settings/test/:jobId` | 测试结果 |
| POST | `/api/settings/test/:jobId/cancel` | 停止测试 |
| GET | `/api/remote-access` | 手机和平板访问的设置与状态：`{enabled, hosts[], logins[], port, remote, login, lastRejected}`。`port` 是本服务的端口（设置页据此显示 `tailscale serve --bg <端口>`）；`remote` 为真表示这次请求来自手机或平板（`login` 是它的 Tailscale 账号），此时 `lastRejected` 总是 `null`；本机请求时 `lastRejected` 是最近一次因账号未被允许而拒绝的 `{host, login, at}`（只在内存中，重启清空） |
| POST | `/api/remote-access` | 只限本机。体：`{enabled, hosts[], logins[]}`。地址须以 `.ts.net` 结尾（会去掉 `https://`、路径和 `:443`，统一小写），账号统一小写；各最多 8 个；打开时两者都不能为空。保存在 `settings.json` 的 `remoteAccess`，立即生效。返回同 GET |
| POST | `/api/settings/acp-logout` | 体：`{profileId, profile?, confirm:true}`（Antigravity 或 Claude 的模型连接；还没有选用这个账号的模型时，`profile` 传登录用的同一个账号探测连接，2026-12-11） |
| POST | `/api/acp/connect` | 体：`{action, profileId, settings?}`，action ∈ `inspect/login/text/vision` |

**Claude 订阅（2026-12-06，卡 012）：** 模型连接的 `provider` 多了 `claude-acp`：通过用户电脑上的 Claude Agent ACP 程序（`claude-agent-acp.exe`，同目录要有同一压缩包里的 `claude.exe`）使用用户自己登录的 Claude Code 订阅。字段同 Antigravity：`acpEntry` 固定为 `claude`，`acpExecutable` 是 `claude-agent-acp.exe` 的绝对路径，`acpThinking` 是思考强度；随包自带时（项目文件夹的 `claude-agent-acp\claude-agent-acp.exe` 与同目录 `claude.exe` 都在），`/api/settings/editor` 返回其绝对路径 `claudeBundled`（否则为空字符串），设置页默认使用它。程序路径保存在 `acpPaths.claude`（`model` 分区的 `acpPaths:{claude:…}`；还没有 Claude 模型时用 `acp-paths` 分区：`{section:'acp-paths', acpPaths:{claude:…}}`）。`model-test` 的 `login` 对 Claude 是打开 Claude Code 自己的登录窗口（`claude-agent-acp.exe --cli auth login --claudeai`），等它结束；本应用不经手账号和令牌。`inspect`、`text/json/vision`、`acp-logout`、`/api/acp/connect` 与 Antigravity 相同。Claude 与 Antigravity 各按 `acpConcurrency` 限制同时请求数，各有自己的排队、连接和额度暂停；登录、读取模型列表、退出登录要等两者都空闲。
| GET | `/api/chatgpt/status` | ChatGPT 订阅登录状态与用量 |
| POST | `/api/chatgpt/login` | 体：`{reconsent?}` |
| POST | `/api/chatgpt/disconnect` | 断开 |
| GET | `/api/chatgpt/models` | 可用模型列表 `{models:[{modelId,name,thinking?,defaultThinking?}]}`（thinking：模型列出的思考强度级别） |

---

## 重做前端时需要留意

1. **进度靠轮询整个项目对象。** 项目 JSON 可能有几十 KB；新前端可以继续这样做，但要集中在一处轮询，不要每个组件各自请求。
2. **任务状态有三套来源：** 项目对象里的 `tasks` / `status`、ACP jobs、ChatGPT jobs。新前端最好统一成一个"后台任务"数据层。
3. **删除操作都分两步：** 先 `*-plan` 看影响，再带 `confirm:true` 执行。界面上应保留这个确认步骤。
4. **`/api/settings` 和 `/api/settings/editor` 并存。** 新前端只用 `editor`；确认没有其他调用后，旧接口可以删除。

## 本机模型用量（卡 036、038）

仅电脑本机，远程拒绝。读取和记录百分比均不调用模型。

- `GET /api/usage?period=week` 返回 `{period,summary,groups,days,translations,meter,weekly,warning,chatgpt}`。period 可选 week（默认，含今天的最近七个本地自然日）、today 或 measurement（最近一次手动测量的起止间隔，进行中统计到现在）。按请求结束时间归入区间。days 逐日，groups 按功能、服务、模型和推理选项分组，translations 最近 20 次文献翻译按运行分组。计数项为 requests、failed、retries、known、input、output、cached、reasoning、total。缺失数字为 null，汇总只加已知值，known 是有总量的请求数，cached 和 reasoning 属于明细。warning 表示部分记录无法写入或读取。
- `POST /api/usage/reading` 传 `{action:"start"|"end",remaining:0..100}`，使用服务器时间。开始可另起基线，结束需同一周期、无回升且有未结束读数。返回 meter。meter 为 null 或 `{start:{at,remaining},end:{at,remaining}|null,points:number|null}`。超过七日或发生重置需重新开始。weekly 只在 ChatGPT 响应明确标出周窗口和使用百分比时提供最近的 `{at,remaining}`，否则为 null。手动测量独立于自动读数。账户百分比受其他应用、显示精度和更新时间影响。

### ChatGPT 用量诊断

`GET /api/usage` 的 `chatgpt` 在相同时段只汇总 `chatgpt-plan`。原有多服务统计保持不变。主要字段如下。

- `requests/known/total/input/output/cached/reasoning` 分别为请求数、已知总量的请求数和各项已知 Token。总量沿用服务返回值，缺失时用完整输入与输出之和补算。`mismatch` 按请求计数，检查总量不符、读取缓存超过输入或推理超过输出。
- `retries/failures/repeated/flagged` 分别按自动重试或补译、失败、相同请求重发和三者并集统计 `requests/known/total`。并集里每次发送只算一次。`checked/references` 说明文献请求中有重发检测的次数和文献请求总数。
- `stages` 按功能的已知总量降序，含单次最高 `peak`。长度字段 `instructionChars/payloadChars/sourceChars/termChars` 依次是模型指令、主文本输入、可辨认原文、正文中附加的术语列表内容的 UTF-16 长度。后两项包含在文本输入里。只统计文本，不含传输封装或图片。`blocks` 是正文发送段数。`measured` 是有输入长度的请求数。`sized` 是原文长度及总量有效且计数无冲突的请求数，`perThousand` 用这些请求的总 Token 除以发送的原文字符总数再乘一千。分母会计入重新发送的原文。
- `runs` 按本时段的结束时间倒序返回最近 20 次文献运行，含正文、术语、跨页小计。一次续译算一次运行。`baseline` 对比最近一次运行的正文与之前至少三次同模型同推理选项的正文每千字符用量中位数。仅含长度和计数齐全、无失败重发或补译的正文。条件不足为 null。若本次和所有这些可比运行的某一项数据齐全，`drivers` 还会分别比较每千原文字符的输入、输出、推理 Token 以及指令和术语字符数。各项中位数不要求加和相等。该比较不能排除文体、时段截断、批量大小等影响。
- `advice` 给出优先核查项。`text` 是设置页剪贴板与本机命令共用的纯文本摘要，最多带最近五次运行，不含文件名、正文、用户命名的模型、账号、时间戳或运行 ID。未返回的数字不补零。

### ChatGPT 文献批量指标（卡 039）

`GET /api/usage` 现有 `chatgpt`、各 `stages[]` 和文献运行的 `body` 增加 `batch`。统计限所选时段的订阅参考文献正文请求。字段均为脱敏汇总，缺测为 null，计数 0 只用于已覆盖且没有发生的情况。

- `measured` 是覆盖新指标的请求数，`truncated` 是明确输出超限数，`salvaged` 是超限时可交付分段校验的完整有效条目数，不代表已发布。
- `resentBlocks` 统计同次运行再次实际发送的段数，按段 ID 在内存中判断，单段和批量都计入。
- `stops` 为每次发送按分批结束原因汇总的次数（items、chars、end、retry）。`retries` 为重试按原因汇总的次数（truncated、missing、blocked、transport、rate_limit、format 等）。
- `queueMs` 是请求在全局调度器中等待的累计毫秒，`dispatchToEndMs` 是派发至结束的累计毫秒，并发请求会重叠，均不能当整篇耗时。
- `coverage` 是 input、output、total、cached、reasoning 的逐字段已知次数。`reportedTotals`、`derivedTotals` 只计新记录中服务直接返回与完整输入输出补算的总量次数。
- `chatgpt.localReuse` 单列正文起始检查点核对的运行次数和已完成段数，含无需发送的运行，按检查时间归入时段，不生成零用量请求。旧日志缺少该信息时为 null。脚本沿用现有摘要入口，无需调用模型。
