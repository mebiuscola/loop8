# 系统结构与关键机制（给开发助手）

> 规则见 `AGENTS.md`，进度见 `docs/STATUS.md`，接口见 `docs/API.md`，界面结构见 `docs/IA-PROPOSAL.md`。
> 本文写的是"代码里有、但不读代码看不出来"的机制和不变量。改到这些地方时先读这里，改完同步更新。
> 最后更新：2026-12-06（Claude，加课前问题）。

## 1. 数据怎么存

每一周是 `data/classes/<id>/`（`data/` 是用户私人数据，开发时只能通过运行中的接口或测试副本查看，见 `AGENTS.md`）：

**课程（2026-12-06，`lib/courses.mjs`）：** 不同周的同一门课用 `data/courses.json` 的课程清单加每周 `project.json` 里的 `courseId`、`week` 归在一起。归属只是标签：不改周的 `id` 和文件夹，链接、记住的位置和任务都不受影响。`week-place` 直接用 `writeProject` 改这两个字段，不加修订号。没有这两个字段的旧周显示在"未归类"；左栏的"按名称自动归类"在前端按名字猜课程和周次（`web/src/lib/courses.ts`），先列出计划，用户确认后才调用接口。

**我的笔记（2026-12-06，`lib/notes.mjs`，卡 015）：** 用户自己的划线和批注存在每周的 `Notes/notes.json`，不进 `project.json`，也不参与 `writeProject` 的合并：同一周的笔记写入在 `updateNotes` 里排队（读最新 → 改 → 写回）。笔记只由用户写，模型只读。位置记两样：结构位置（课件页和段落序号、文献段落 `key`、讲稿的字幕时间 `atMs`）和划下的原话 `quote` 及前后各 30 字。阅读页用 `web/src/lib/notes.ts` 的 `placeNotes` 按原话重新找位置（先原段落，再按距离找同一材料的其他段落），找不到就列在"原文已变化"，从不丢弃；讲稿笔记总留在它的时间点。坏掉的笔记文件不挡删除、提问和 Deep Dive（`notesOrNone` 当作没有笔记），只在笔记面板报错。提问和 Deep Dive 把范围内的笔记作为单独的 `userNotes` 字段交给模型（`notesForAsk` / `notesForDeepDive`），提示词要求标"（我的笔记）"、不当证据；只有笔记没有材料时提问仍要求先解析材料。Deep Dive 记下 `notesUsed` 和 `notesKey`（读到的笔记 id 与修改时间的指纹，前后端同一算法），笔记变化只提示、不算过时。
**概念索引（2026-12-06，卡 011，`lib/concepts.mjs`）：** 跨周的条目、关系、"归到条目"的位置、隐藏记录和"删过不再自动建"的术语存在全局 `data/concepts.json`，写入串行（同 `courses.json`）。**出现处不存盘**：每次读取时把每周的原文（课件报告 `pages[].originalText`，或没有报告时解析块里 `evidenceKind` 为原文的块；参考文献 `readingIndex` 里的原文单元，去掉页眉页脚；讲稿 `Transcript_Reader.json` 的英文段落）拼成一段文字，用条目名称和别名逐字查找。每周的拼接文字按"材料、解析结果、术语表、讲稿文件的大小和修改时间"做键缓存在内存，每个名称的查找结果也缓存；材料一变整周重算。AI 导读、Deep Dive、译文、图片说明从不参与查找，这是"AI 不能自证"的保证，改动时不要把它们加进来。"归到条目"的位置保存原话，读取时在同一材料里重新找（原处 → `found`，别处 → `moved`，找不到 → `lost`）。术语表自动建条目只用 `weeklyTerminology` 和当前有效的参考文献术语表，且要求 2 周以上出现。

| 位置 | 内容 | 能否重建 |
|---|---|---|
| `project.json` | 这一周的状态：材料列表（`files`）、各材料解析进度（`aiParse`）、任务（`tasks`）、课堂、修订号（`revision` / `materialRevision`） | 否 |
| `Source/` | 原件。**永不修改、覆盖、重命名**；同名不同内容另存编号文件名 | 否 |
| `Parsed/<材料 id>/` | 解析结果与检查点：课件 `ppt_task.json`，文献 `ai_task.json`，已核对的提示 `hint-checks.json` 等 | 否（模型生成，重做要花钱和时间） |
| `.Cache/PPT/` | PowerPoint 导出：`<原件哈希>.pdf`、`<原件哈希>.json`、`<原件哈希>-slides/slide-N.png` + `slides.json` | 能 |
| `.Cache/Pages/<材料 id>/` | 每页图片与文字：`page-N.png`、`page-N.json`、`manifest.json` | 能 |

- **兼容旧数据：** 启动时会自动迁移（文件名、输出、解析计数等，见 `server.mjs` 启动段和 `lib/doubts.mjs` 的 `migrateDoubtCounts`）。新格式必须能读旧数据；需要迁移就在启动时迁移并写测试，不能要求用户重新上传或重新生成。
- **写入（2026-11-30 起合并写入）：** 同一周的 `project.json` 通过 `writeProject` 串行"读最新 → 修改 → 写回"，读取也排进同一队列，避开 Windows 替换文件的瞬间。`putClass(p)` 不再整体覆盖：`getClass` 登记读到时的副本（`lib/project-merge.mjs` 的 `rememberProject`），保存时 `mergeProject(读到时, 现在的 p, 磁盘上最新)` 只应用这个写入者改过的字段——有 `id` 的数组（材料、课堂）按 `id` 逐字段合并，别人删掉的元素不会被带回来；`revision`、`materialRevision`、课堂 `revision` 两边的增量相加；聊天记录保留最新的。克隆出来的副本要显式传 `base`（例如 `lib/outputs.mjs`、`lib/storage.mjs`）。结果提交日志同时保存 `base`，启动恢复时合并写入且不重复应用；旧日志没有 `base` 时整体写入。测试环境里找不到 `base` 的写入会直接报错，正式运行时退回整体写入并在控制台提示。

- **周级状态由任务推出（任务 002）：** 生成和独立 PDF 解析各自写入 `tasks[key]`。PDF 使用 `reading:<材料 id>`，旧 `reading` 键仍可读。`writeProject` 合并最新内容后调用 `lib/task-state.mjs` 的 `syncWeekState`，保存周级 `status/stage/error/warnings/job`。有任务在运行时，以最近开始的运行中任务为准，并清空周级错误。否则显示最后结束的任务（按 `finished || paused || started`）。只有排队任务或无任务时保留周级字段，待完成的课堂或整周删除也保留自己的状态。
- **重启恢复：** 逐项检查任务，将 `running` 标为 `paused`，记录 `service_interrupted`，保留进度和运行编号。独立 PDF 解析的材料恢复到已解析或待解析，参考文献翻译从已保存的译文核对进度。服务监听后重建各周队列并启动已解除冲突的任务。暂停任务保留资源，等待用户继续或取消。独立 AI 解析在材料的 `aiTask` 里记录调度状态，`aiParse` 记录逐页解析进度。
- **结果发布（任务 003）：** 同一周依次发布、迁移和恢复。每次发布只替换本次导读、课堂或文献目录中的文件。整周 Deep Dive 只写 `Output/Weekly_Deep_Dive.md`。`.output-transaction.json` 保存提交进度。新日志标明范围，旧日志仍按原格式恢复。
- **模型回复缓存（任务 003）：** 同一周的任务共用内存缓存和写入队列，仍保存到 `Parsed/.pipeline.json`。任务完成时只清理本次用到的范围里无人使用的旧条目。重新解析、导入或改用途时，按材料清除相关条目和草稿、失败记录。清除前已经发出的请求不能再补写该材料的旧回复。
- **缓存什么时候作废（卡 021，2026-12-09）：** 缓存键只含请求本身（步骤名、提示词、输入、图片）和"结果身份"`resultIdentity`（模型种类、名称、API 地址；请求带图片时加"看图"开关），见 `lib/model-routing.mjs`。思考强度、输出长度、上下文长度、密钥、ACP 程序路径不进键，而是作为 `resultSettings` 存在条目的 `tag` 上，同时存 `route`（模型功能）和 `model`。条目的 `tag` 和该功能现在的设置不同即"用旧设置生成"：照常复用，`staleResults` 按范围计数供概览显示，`refreshStale` 运行只重做本范围内的这些条目。卡 021 之前的条目用旧公式算出的键找到后移到新键（`adopt`），不重做。课件导读的部件规则里的"已指定模型"也改用 `resultIdentity`，旧规则值和旧公式相同的直接换成新值，页面不重做。`modelIdentity` 仍用于判断两个功能是否同一模型（例如是否分开请求）。
- **材料处理登记（任务 003）：** 同一周、同一材料由一个解析、导入或缓存清理操作处理。登记持续到相关文件写入结束，成功、失败或停止后释放。生成任务遇到正在处理的材料时按未解析处理，并在任务里列出材料。

### 任务调度（任务 004）

- `lib/task-resources.mjs` 定义课程介绍、材料、课堂输入和各类输出的读写资源。两项任务只读同一资源时可以并行，至少一方要写时须等待。课件导读会顺带解析尚未解析的材料。服务器还锁定需要升级的旧解析格式和课件 AI 解析使用的课程旁证。任务保存参数、资源和材料清单，后续上传的材料留待下次任务使用。
- `lib/scheduler.mjs` 管理周内登记锁、队列顺序和冲突判断。启动、任务控制和编辑共用登记锁，后台执行在锁外进行。后到的冲突任务等待较早的队列任务，独立任务可以先开始。暂停任务继续持有资源，继续时可以先于原本等待它的任务。取消排队恢复原记录。
- 暂停撤回等待发送的请求，等已发出的请求写入缓存后才改变状态。继续以 `fresh:false` 复用缓存。取消中止在途操作，缓存和已提交结果保留。

### 本机语音识别（卡 018）

- `lib/asr/`：`catalog.mjs` 列出可下载的组件和模型（每个文件写死地址、大小、校验值、许可）；`install.mjs` 下载到 `.part`、核对、解压到 `*.staging` 再改名就位；`audio.mjs` 用 FFmpeg（或直接读 16 位 WAV）流式解码成 16 kHz 单声道；`engines/` 下每种引擎一个文件，提供 `detector(base)`（切出说话段）和 `recognize(samples)`；`transcribe.mjs` 把每段结果追加到 `Parsed/asr/<课堂>/<录音>/<模型>/segments.jsonl`，继续时从最后一段的结束时间重新解码；`cues.mjs` 用词级时间把段落切成字幕条（≤ 7 秒、≤ 84 字符、句末断开）。
- 加模型：同一引擎的新模型只在 `catalog.mjs` 加组件和 `MODELS` 条目；新格式才加引擎文件（卡 019 的 whisper.cpp）。`CLASSROOM_ASR_FAKE=1` 加一个测试用假模型；`CLASSROOM_ASR_DIR`、`CLASSROOM_ASR_MIRROR` 供测试换组件目录和下载地址。
- 识别结果是机器转写：存为新的 SRT 文件并标 `origin.kind:'asr'`，从不覆盖上传的字幕；讲稿流程照常读 `session.srtId`。识别用 sherpa-onnx 的 `decodeAsync`（在它自己的线程里），一半 CPU 核，全应用一次一个（`server.mjs` 的 `transcribing`），不阻塞阅读。

- **Whisper（卡 019）：** `engines/whisper-cpp.mjs` 同样用 sherpa-onnx 的 Silero VAD 切出语音段（`createDetector`），每段转成 16 kHz WAV 发给本机的 `whisper-server`（`--host 127.0.0.1`、空闲端口、`-l en`、模型只加载一次），启动后先发 1 秒静音预热，请求用 node:http 不设回应超时（第一次在新显卡上可能要现编译），应用退出时一并结束它，识别完关掉。whisper.cpp 的 CUDA 12.4 版带 PTX，RTX 50 第一次用时由显卡驱动即时编译；没有可用显卡时 ggml 自动用处理器。需要系统装有 Microsoft Visual C++ 运行库。
- **讲师 / 学生（卡 020）：** 识别完成后，如果装了 `speakers` 组件，就在单独的 Node 子进程（`lib/asr/diarize-child.mjs`）里跑 sherpa-onnx 的离线说话人区分（这一步要整段录音一次算完，会占住进程），结果存在 `speakers.json`。再用 `labelCues` 按用户定的规则给字幕加标签：讲师要占一半以上且至少是第二名的两倍，每条字幕要有一个人占 70% 以上，不到 3 秒的人不算。标签是机器判断，记在字幕文件的 `origin.speakers`。
- **字幕版本（卡 024）：** `lib/asr/versions.mjs` 决定哪些识别版本被新结果替换（同一节、同一份录音、同一个模型）、哪些可以删。本节正在用的（`srtId`）和当前讲稿依据的（`sourceSrtId`，旧讲稿读 `Transcript_Reader.json` 的 `srtId`）一律保留，否则旧讲稿打不开。识别完成、换字幕、讲稿生成完成后，`server.mjs` 的 `tidyVersions` / `dropVersions` 清掉不再被用到的旧版本，先保存清单再删文件。界面上，课堂工作区顶部的 `RecordingStrip`（录音和字幕）和 `RecognizeDialog`（识别录音小窗）是独立组件，重设计后放进本周页的课堂工作区；默认模型存在识别组件文件夹的 `preferences.json`。

### 课前问题（任务 008、010）

- **题组（010）：** `schema: 2` 的 `groups[]` 存前提和点名文献，题目用 `groupId`、`number` 挂在组下。找题时把本周参考文献编成 `R1…` 交给模型，模型只能用这些编号点名文献，服务器映射回 `sourceId`（`checkFoundGroups`）；重新找题按前提原句合并，手动指定过的文献不被覆盖。起草和讨论把前提、同组其他题目交给模型，证据先取点名文献（`gatherEvidence` 的 `focus`），再取其他文献和课件。旧的 `schema: 1` 文件读作空的（用户决定不迁移），下次写入时改名为 `questions.v1.json` 留着；打开课前问题页时刷新 `prep` 摘要，概览不会显示旧数字。

- 存在周文件夹 `Prep/questions.json`（`lib/prep-questions.mjs` 管数据规则，`lib/prep-work.mjs` 管模型请求和路由）。`project.json` 只存小摘要 `prep`，每次写 `Prep/` 后和保存课程说明后刷新。
- **AI 不覆盖答案**：模型结果写回时（不是开始时）答案为空才直接写入；否则按段落比对成建议（`diffParagraphs`，按英文对齐，未对上的连续段落成对替换，多出的插入或删除），用户逐处决定。每段记 `rev`（最后修改时的答案修订号），建议记 `baseRev`；段落 `rev > baseRev` 说明建议之后被改过，不能原样接受。
- 找题的原句核对用 `normalizeText`（忽略空白、引号样式、破折号、大小写）。再次找题按原句或题目文字去重；原句不在了只标 `inBb:false`。
- 模型请求不进周任务队列：它们只写 `Prep/`，不碰材料、课程说明和其他输出，用交互任务（`prepJobs`、Antigravity 用 `acpJobs`）跑，网页关掉也继续。正在运行的请求只记在内存（`prepService` 的 `running`），每道题一个、每周找题一个；重启后消失，已写回的保留。
- 证据：只取本周已解析课件页（`pptPages`）和参考文献段落（`searchReading`），编号 `E1`…；不读字幕和生成结果。模型返回的编号映射回材料，编造的丢弃。

## 2. 课件（PPT/PPTX/PDF 课件）

流程：上传 → 原页绘制 → 页面缓存 → AI 识别、翻译、解读（逐页）→ 整课检查 → 阅读接口。

1. **原页绘制（`lib/preview.mjs`，`resources/export-preview.ps1`）**
   - PPT/PPTX 由本机 PowerPoint 在后台打开只读副本（不显示窗口、不运行宏），逐页导出 1920 宽的 PNG，再"另存为 PDF"（保留隐藏页）。脚本用 `-ExecutionPolicy Bypass` 运行，只对这一次有效。
   - 上传、打开阅读页、生成导读前自动开始（`server.mjs` 的 `startSlides` / `autoPowerPoint`）；测试中（`NODE_TEST_CONTEXT`）和测试副本（`CLASSROOM_TEST_COPY=1`）不自动启动，除非设 `CLASSROOM_POWERPOINT=1`。
   - 失败不会自动重试，只在用户点"用 PowerPoint 重新生成原页"时重试。不能用 PowerPoint 时用内置的近似绘制（浏览器里画 PPTX），阅读页会说明。
   - **PDF 只用来核对页数和读取每页文字，不用于显示。** 不要给 PPT/PPTX 加回"PDF 预览"显示方式。
2. **页面缓存（`lib/page-cache.mjs`）**
   - 每页一张图（`page-N.png`）和一份文字与检查结果（`page-N.json`）。有 PowerPoint 图片时直接用它，不再用 PDF 画一遍。
   - **两个键，别混用：**
     - `renderKey`：缓存能否复用。包含原件、绘制方式、绘制代码（`public/parse-render.js` 等）、字体、浏览器版本。Edge 更新或改绘制代码都会让缓存重建。
     - `imageKey`：导读等结果是否还对应同一批图。精确绘制（PowerPoint 图片或 PDF）只看原件和绘制方式；近似绘制等于 `renderKey`。
     - 判断结果是否过时一律用 `sameImages`（`lib/ppt-quality.mjs`）：先比 `imageKey`；没有 `imageKey` 的旧结果比 `renderKey`，精确绘制再比记录的绘制方式（`renderBasis`）和原件哈希。**不要再直接比较 `renderKey` 来判断导读是否过时**，否则 Edge 一更新所有导读都会被标成"按旧图生成"，生成导读时还会丢弃已完成的页。
3. **AI 解析（`lib/ai-material.mjs`，检查点 `Parsed/<id>/ppt_task.json`）**
   - 逐页识别、翻译、解读，可拆成几步（`lib/ppt-split.mjs`）；每页结果经 `inspectRecognition` 检查（原生文字覆盖、渲染检查）后保存，记录 `quality.renderKey` / `quality.imageKey`。
   - 规则（提示词）变化只让受影响的部分重做（`lib/ppt-cache.mjs` 的 `updatePptRules`）；图片变了时，图片和文字完全相同的页按指纹复用（`reusablePptPages`）。
   - **单页重做**（`preparePageRedo` / `restorePageRedo`）：旧结果先存进 `task.redo`，失败或停止时放回；重做时保留本周已有的规则，不会让其他页重来。
   - 整课检查（`lib/ppt-deck-review.mjs`）按批进行；未通过核对的修改建议不采用、不算待处理。
4. **阅读接口**（`GET /api/projects/:id/reader`）：合并导读、每页提示、`learningStale`（按旧图生成）、`drawnBy`（谁画的原页）。

## 3. 参考文献

- 先读 PDF 文字层（`lib/pdf-text.mjs`），读不出的用 MinerU 或 AI 补救。
- 扫描件的 OCR 文字层每行字号、左边距都略有不同。`pageBlocks` 判断出这种页（长行的字号有 5 种以上，且没有一种超过六成）后，改用宽松的分段规则：
  - 字号按上下相邻行取中位数再比较，差 30% 以上才分段；
  - 缩进按本栏通常的左边距衡量；
  - 句子没结束、下一行小写开头时一直接上，包括跨栏和跨图；
  - "短行加句末标点"按前后行长度判断。
  原生 PDF 页的规则不变。
- 不属于正文的内容在阅读索引里排除（`lib/reading-noise.mjs`，索引 `classroom.reading-index.v5`）。翻译、提问和 Deep Dive 都基于这个索引，所以都看不到；原件和原页图片照常保留。排除的内容：
  - JSTOR 的下载声明（"This content downloaded from … / All use subject to …"）；
  - 只有控制字符的行；
  - JSTOR 封面页（第一页带 JSTOR 封面标记时整页）；
  - 页眉页脚式的重复短行（卡 041 起收紧，原则是拿不准就保留）：12–160 字符，至少 3 页且六成以上页面上**每页恰好一次**，每次都在本页同一边缘（本页文字的第一块或最后一块，跳过已排除的块、页码、页眉页脚和不到 12 字符的碎片；或解析器自己标为 header/footer）。脚注、参考书目条目、列表、旁注从不按重复排除；解析器读作正文的行还要像页眉：大写或数字开头、结尾没有标点（诗句、副歌、句子会留下），每页相同的行还须全大写（标题式大小写可能是副歌，保留），且不能像注释那样以编号开头。只有数字不同的一组行，变化的数字必须正好是该页印刷页码（"124 Journal …"），没有印刷页码时保留。卡 041 之前只看"数字归一后相同、六成页面出现"，把只差编号、页码、年份的正文整组删掉了。
  - 统计：索引来源记 `hiddenReasons`（notice / invisible / cover / repeated 块数）、`restoredBlocks`（旧规则会删、现在恢复的块数）、`furnitureBlocks`（解析器标为页眉、页脚、页码、discarded 的块数，这些一直不进阅读正文），阅读接口以 `filtered` 返回，只有数字。
  这一步在显示时生效，已有解析不用重新解析，剩下的段落保留原有译文。下载声明在解析时也直接归为 `discarded`。
  - **文字层误归类的行（卡 042，`textLayerReadmit`，只用于 `pdf-text-layer` 解析）：** 卡 042 之前文字层只按单页位置把"页顶以数字开头的行""页底带数字的短行"归为 header/footer，正文首行和短脚注因此丢失，数字还被当成印刷页码。现在新解析要求页眉短于正文整行的八成，页底"编号+文字+句末标点"的行按脚注处理。旧解析读取时，header/footer/discarded 块同形（数字不计）出现不到 3 页的重新读入（header→正文，编号开头的 footer→脚注，其他 footer→正文，discarded→旁注），本页印刷页码恰好落在行首尾数字上的短行除外；读入的 footer、discarded 排到本页文字之后；页码取自这些行的页不显示印刷页码。读入块标 `restored`+`readmitted`，旧译文兼容规则同卡 041，但在 v4 下按普通正文拼段。索引 `classroom.reading-index.v5`。
  - **旧数据（卡 041）：** 索引版本升到 v4，打开时在本机重建，不调用模型。旧规则删掉、新规则保留的块在索引单元上标 `restored`。在卡 041 之前已有译文的文献（检查点、已发布译文或模型缓存里有这份文献的段落）按 `paragraphRule:'v3'` 拼段：恢复的行自成一段，并像脚注一样被跨过（`lib/reading-paragraphs.mjs`），所以其他段落的文字、`key` 和已有译文、跨页判断的答案都和以前一样，恢复的行显示为"待翻译"，用户点"补译剩余"才翻译。没有旧译文的文献按 `'v4'`：只有像页眉的恢复行（大写或数字开头、结尾无标点）被跨过，其他恢复的行和普通正文一样参与拼段。v3 下恢复的行不计入首行缩进统计，术语表也只用原来的正文，所以跨页判断和术语表分段都不变。规则在第一次翻译请求前写进译文检查点，也写进已发布译文（`paragraphRule`），一份文献从此一直用同一个规则（`lib/reference-study.mjs` `paragraphRule`）。原件、解析结果、术语表（按原件和解析哈希判断，没有变化）都不动，不触发重建或补译。
- 阅读和翻译用的段落（`lib/reading-paragraphs.mjs`）由索引单元拼成，索引本身和引用位置不变。
  - 拼接：同一块被索引按 1500 字符切开的部分接回；前一段没以句末标点结束、下一段正文小写开头时接上，可跨到下一页，或跨过脚注、图表（中间的脚注留在原位）。
  - 换页时下一页以大写、引号或数字开始（人名、"I"、引文）：`breakDecision` 判断。上一段不到 150 字符（标题、图注、列表）不接；以逗号、破折号或 of / the / by 等不能结句的词结束就接；文字层记录每段首行是否缩进（`indent`），在段首缩进的文本里，首行缩进不接、顶格就接。仍判断不了的换页处在翻译开始时一次性问模型（`lib/page-break-check.mjs`，提示词 `skills/page_break_check.md`，只发换页两侧各 300 字符，每批 30 处），答案按两侧文字的哈希存在 `Parsed/<id>/page-breaks.json`，不再重问；没有答案前不接。阅读接口返回待判断数 `pageBreakChecks`，已译完的文献因此显示"已翻译 · N 处跨页段落待检查"和"补译剩余"。段落在页面上的位置（块的上下边）不用：脚注、图和页眉会挪动它，实测判断不准。
  - 页脚处被解析成正文的注释（作者简介、出处说明，自己以句末标点结束）不挡住接续：150 字符以上没说完的段落可越过同一页上至多 3 条这样的注释接到下一页，注释留在原位；只在规则确定要接时越过（下一页小写开头，或以不能结句的词结束），不为此问模型。
  - 分开：超过 2500 字符的段只在句末分开。
  - 跨页的段落在开始页显示，带 `endPageIndex`；下一页注明"本页开头的文字接在第 N 页的段落里"。
  - 译文：接上的段落按整段重新翻译。在那之前，如果每一部分都有旧译文，用 `earlierChinese` 显示拼起来的旧译文，并标明待整段重译。
- 新的 MinerU 结果和整份结果包恢复都会核对本地文字层。文字层可读、正文至少 200 个字母数字，且 MinerU 正文少于 50 个或不到文字层的 20% 时，用文字层补全这一页，保留图片、表格和公式。已解析材料可从高级菜单手动更新。
- `lib/reading-parse.mjs` 把基础解析存入 `base-blocks.json`。单页补识别的结果包保存在材料的 `page-ocr/` 下。`page-ocr.json` 保存按原件哈希和页号区分的补丁，停用后可在本机再次启用。`blocks.json` 是阅读和引用共用的当前版本。旧材料首次更新时以已有解析作为基础。
- 重读、补识别和恢复共用同一份材料的 PDF 任务。变更前保存旧缓存中按位置记录的译文，再按页号、类型、原文和同文出现次数复用。阅读接口随当前块返回页来源，翻译由用户另行启动。
- 翻译（`lib/reference-study.mjs`）：先整理本文自己的术语表（`lib/reference-terms.mjs`：每部分约 3 万字符，最多 120 条，并核对确实出现在原文中），再按约 4000 字符 / 12 段一批、几批同时翻译。回复被截断时用 `salvageTranslations`（`lib/translation-batch.mjs`）保留完整的段，只补缺的。
  - `lib/reference-batches.mjs` 沿用原分批边界和相关术语序列化。更大短段批次只在离线脚本中评估。`lib/reference-prompts.mjs` 按输入形状替换技能中的输出格式。ChatGPT 订阅批量可以先用旧指令精确回查完整批次，其余服务保持原指令。
  - ChatGPT 订阅文献批量遇到明确的 `response.incomplete / max_output_tokens` 时，`lib/reference-recovery.mjs` 只读取已闭合的合法条目，用异常对象作弱引用键在内存中一次性交给分段保存逻辑。冲突的停止状态直接报错。原请求保留失败与用量记录，不缓存整份残缺回复。
  - 批次统计在实际派发时按本次运行的段号判重，段号不落用量日志。起始本地复用独立记录，不能累加为请求。字段覆盖范围见 `docs/API.md` 卡 039。
- PDF 改作参考文献时可以复用课件解析。阅读索引使用原文块的 `originalText`，检查记录、讲者备注和 AI 分析留在解析报告。保留原段落位置以核对旧引用和匹配已有译文。按带标签的正文生成的旧术语表停止展示，下一次有段落待翻译时按正文整理。没有原文时，界面提示重新解析 PDF。
- 文献翻译持有自己的原文和译文资源。重新解析同一份文献时，翻译等待解析结束。翻译不同文献和生成讲稿可以并行。
- 后台生成由本机服务管理。`server.mjs` 的 ChatGPT 后台任务关闭网页观察超时，通过课程事件和项目状态报告进度。提问、连接测试等交互任务仍有观察超时。ChatGPT 请求自身保留 10 分钟上限，覆盖发送及读取回复。
- 文献任务记录保存在 `project.json` 的 `tasks`，按运行编号区分启动、停止和续译。实际请求提交时才记录对应模型及等待起点，保存检查点后更新段数。停止保留译文，服务重启时按检查点恢复进度并标记为已暂停。每份文献保留上一轮的摘要。材料详情分别显示翻译记录和解析记录。
- 状态文字：已发布译文记录的原件哈希与当前有效原件不同时，显示"原件已变更"（`sourceChanged`）。只有解析变化，或旧译文缺少原件哈希时，沿用原有的过期判定（`stale`），显示"材料有变化"。其他文件的变化不影响这份文献的译文。

- 逐句联动（卡 037，`web/src/lib/sentence-align.ts`）：阅读页点或选中参考文献的一句，原文和译文对应的句子一起标出。句子对应在浏览器里按句末标点切分、按长度比例和两边共有的数字/拉丁字母词对齐（允许 1 对 2 等），不调用模型、不保存；用 CSS Custom Highlight 标出，不改正文。
- 全局搜索（卡 026，`lib/search.mjs`，`GET /api/search`）：每周的可搜文字取自和页面同一份数据：文献段落和译文用 `referenceProgress`（段落 `key` 与阅读页一致），讲稿用 `loadTranscript`（讲稿不可用时搜当前字幕原文），笔记用 `readNotes`。按周缓存，键是 `project.json` 内容加上相关文件（原件、解析、译文检查点、发布的译文、`.pipeline.json`、讲稿、笔记）的大小和修改时间。匹配时大小写、重音、全角按"不改变长度"的方式折叠（折叠后长度会变的字符保持原样），所以命中位置可直接用在原文上做高亮。前端点文献结果时用卡 025 的 `citations.focus`（`showFound`）滚到段落；命中译文时高亮中文。等目标周加载后再设定位（`SearchLauncher.svelte`），因为换周时旧阅读页卸载会清掉定位。

## 4. 模型分配与思考强度

- 功能清单和跟随关系：`lib/model-routing.mjs` 的 `MODEL_TASKS`、`FOLLOWS`（单页试解析、整课检查跟随课件识别；参考文献术语整理跟随参考文献翻译）。**前端 `web/src/lib/settings.svelte.ts` 有一份同样的 `FOLLOWS`，两处必须一致。**
- 思考强度：每项功能单独设置（`modelThinking`，`_default` 是默认模型的）；没设的跟随所跟随的功能或默认模型，都没有时用模型自身的设置（`thinkingFor`，前端 `thinkingOf` 同规则）。
- 发送方式：Antigravity 切换会话的思考选项；API 加 `reasoning_effort`；ChatGPT 订阅加 `reasoning.effort`。设置了思考强度时才计入模型标识（`routeHash`）——改这条规则会让已有结果被判为过时。
- Antigravity 每个模型可选的思考强度在刷新模型列表时逐个读取，存在**浏览器本地缓存**（`accountModels`），不在服务器设置里。

## 5. Antigravity（ACP，`lib/acp-client.mjs`）

- `lib/model-usage.mjs` 在 `lib/adapters.mjs` 的 `complete` 统一记录实际发出的模型请求。传输层在发送时通知，响应和流式事件有用量才记数字。按结束时的本机日期串行追加到 `data/model-usage/YYYY-MM-DD.jsonl`，只写功能、随机运行标识、服务和模型选项、时间、状态与用量数字，不写正文、文件名、账户或原始响应。写入失败不触发模型重试。手动的周剩余读数也在这里，独立于请求计数。统计接口仅本机可用，时段与单位见 `docs/API.md`。
- 卡 038 在 ChatGPT 发送时按白名单补充文本长度、段数和本次文献内的重发标记。由 `lib/chatgpt-usage.mjs` 对相同阶段和完整请求体做内存比对，摘要散列随运行结束释放，不落盘。统计异常不会阻止生成。读取时从现有按日记录生成诊断，无二次存储。旧记录可按环节汇总，缺失长度和重发标记不追溯。助手脚本 `scripts/chatgpt-usage.mjs` 只请求回环地址，拒绝重定向。
- 全应用共享 `lib/provider-limits.mjs` 的限流器。Antigravity 和 ChatGPT 各有独立队列，默认各 2 个同时进行的请求；Antigravity（与 Claude 订阅）可设 1–2，ChatGPT 可设 1–5（`PROVIDER_MAX`）。生成、AI 解析、问答、试解析和模型测试通过 `lib/adapters.mjs` 共用限流器。普通 API 沿用自己的并发设置。
- 额度用完即全应用暂停（2026-12-01）：某个请求返回额度用完（`quota_exhausted`：ChatGPT 的 `subscription_sharing_usage_limit_exceeded`，Antigravity 的额度错误）时，限流器暂停这个提供方：排队中的和之后的请求立即以同一原因失败、不再发出，已发出的请求照常完成并保存。暂停一直持续到用户再次开始或继续任务、提问、单页试解析或测试连接（`providerRequests.resume()`），这时只再发一个请求试探。依据 OpenAI 官方说明：收到这个错误应暂停新请求、不反复重试、不猜测恢复时间。Antigravity 还在限流时暂停（429 / `RESOURCE_EXHAUSTED`，识别规则在 `lib/acp-client.mjs` 的 `acpLimitError`）：Google 没有公布请求上限，其人员提醒重复或并发请求可能触发滥用保护，所以对 Antigravity 不自动重试；ChatGPT 的普通 429 仍按 OpenAI 说明有限次退避重试。Antigravity 要求验证账号时（2026-12-02）会正常结束这一轮（`end_turn`），回复只有一行 `⚠ Verification Required`；`acpServiceNotice` 把这种简短回复识别为同类暂停（`quota_exhausted`，`code:'verification_required'`），而不是格式错误，提示用户在 Antigravity 里完成验证后再继续。暂停失败的页不算作用掉的尝试，继续时会重新发送。
- Antigravity 共用一个连接池，每个请求槽使用独立进程。读取模型列表、登录、退出登录需要独占连接。启动、认证、会话、设置和请求分别有超时。
- 会话：同一组、同样指令的请求共用会话（指令只发一次）；`sessionGroup:null` 单独开会话。课件每页现在各用一个新会话。
- 工具：智能体可用的工具由 `skills/agent_tools.md` 规定；工具调用累计超过 120 秒会停止，并以不用工具的方式重新请求一次。
- 读取模型列表（inspect）只切换会话设置，不发请求、不耗额度；但会启动 Antigravity，属于调用外部服务。
- 完整请求日志（设置 → 高级）在 `data/diagnostics/acp/`，只能统计时间、数量、结构。
- **Claude 订阅（2026-12-06，卡 012）** 走同一套 ACP 代码：`provider:'claude-acp'`、`acpEntry:'claude'`，启动用户下载的 `claude-agent-acp.exe`（Zed / ACP 官方组织发布的适配器，内部运行同目录的 `claude.exe`，即用户自己登录的 Claude Code）。和 Antigravity 的不同：没有 ACP 内的登录，登录是打开 Claude Code 自己的登录窗口；启动时去掉会改用 API 密钥或云服务计费的环境变量（`ANTHROPIC_API_KEY` 等）；会话只开放网页搜索和读取网页两个工具（`session/new` 的 `_meta.claudeCode.options.tools`），其余工具请求一律拒绝；订阅额度用完时适配器返回 `errorKind:'rate_limit'`，按 `quota_exhausted` 暂停 Claude（不影响 Antigravity）。`isAcpProvider()`（`lib/acp-client.mjs`）判断两者，凡是原来写死 `antigravity-acp` 的地方都改用它。

## 6. 疑点与提示（`lib/doubts.mjs`）

- 只有"未能识别"的页算未完成并会重试；其他疑点是该页的"解析提示"，可标记已核对（`hint-checks.json`，不改解析结果）。
- "缺少课件字体"按文件只记一次（`deckNotes`）。
- "文字可能超出页面""缺少字体"是近似绘制对自己画法的检查，原页精确绘制时不显示（`exactPages`）。
- 计数规则改了要提高 `DOUBT_VERSION`，旧结果在启动时重算；找不到保存结果的旧计数只计从未完成的页。

## 7. 什么时候算"过时"

- 规则在 `lib/workflow.mjs`，前端 `web/src/lib/classroom.ts`、`deepdive.ts` 必须一致。
- 课件区分"原件已变更"（`sourceChanged`）和"材料有变化"（`stale`）。
- **讲稿只跟随自己的字幕**（2026-11-24）：字幕是讲课内容的唯一来源，课件和文献只用来校对术语（`skills/class_script.md`）。只有本节字幕被更换（`outputRevision!==revision`）才算过时；材料变化不算。
- **Deep Dive 跟随它读过的材料内容**：课件原文、画面描述、讲者备注、疑点、课程大纲、文献识别文字和课程介绍由 `lib/material-inputs.mjs` 算成指纹。打开本周时，如果 `materialRevision` 变过，就更新 `project.json` 的当前指纹。生成讲稿、本节 Deep Dive 或整周 Deep Dive 时，`buildContext` 根据实际读到的文字计算指纹，发布时保存该快照。界面用 `materialChanges` 比较指纹并标出变化的材料。只重新翻译或解读课件不改变指纹。共享的 `Parsed/context.json` 按周依次写入，保留较高的 `materialRevision`。
- 还没解析或解析失败的材料在当前指纹里标 `pending`（2026-12-11）：Deep Dive 跳过它，所以结果里缺它不算"新增 · 建议更新"，解析后才算。没有 `version` 2 的旧指纹打开时重算一次。
- 没有记下指纹的旧结果仍按材料计数判断；课件导读的上下文文字由 `learningNote` 生成，`lib/study.mjs` 与指纹共用，改上下文内容时两边自然一致。
- 导读是否"按旧图生成"见第 2 节的 `sameImages`。

## 8. 前端约定

- 只有 `web/src/lib/api.ts` 调用后端；接口以 `docs/API.md` 为准。
- 阅读数据走 `web/src/lib/reader-cache.svelte.ts`（阅读页与概览共用），只在结果签名变化时重新读取；服务器通过 `/api/events` 推送变化。
- 自定义的模型下拉（`ModelPicker`）总在下方展开。
- 颜色、字号、间距只用 `web/src/styles/tokens.css` 的变量；状态词和按钮位置遵守 `docs/IA-PROPOSAL.md` 第 2 节。
- 原版仍从 `/` 启动，源码在 `web/src/`，产物在 `public/next/`。Yuki 从 `/yuki/` 启动，独立界面和主题在 `web/yuki/`，产物在 `public/yuki/`。两者共用本机服务、课程数据、部分浏览位置和井号路由。切换入口时保留 `#` 及后面的路径即可打开同一页。请先保存内容，避免两个标签页同时编辑同一项。
- Yuki 复用原版的数据层、阅读正文、课前编辑器、录音与字幕管理、设置等控件。改动共享组件后需要同步两个构建目录。在 `web/` 执行 `npm run check` 和 `npm run build` 已包含两个前端，提交有变化的构建产物。只调试 Yuki 时也可单跑 `npm run check:yuki` 和 `npm run build:yuki`。

## 9. 测试

- 浏览器测试通过 `test/helpers/app.mjs` **按看得见的文字和标签**找元素：改按钮或标签文字会让测试失败，要一起改 `test/`。
- Antigravity 替身：`test/fixtures/mock-acp.mjs`。可用环境变量让它卡在某个阶段（`MOCK_ACP_HANG`）、忽略设置切换（`MOCK_ACP_IGNORE_CONFIG`）、输出登录地址（`MOCK_ACP_AUTH_URL`）等；其中 Mock Plain 模型没有思考强度。
- PowerPoint：平时用替身（`test/powerpoint-slides.test.mjs`）；设 `CLASSROOM_POWERPOINT=1` 时用真实 PowerPoint 逐字节核对。
- 测试副本：`runtime\node.exe scripts/test-server.mjs`（见 `AGENTS.md`）。

## 10. 和用户合作的经验

- 用户用中文交流，希望用通俗的话说明"做了什么、为什么"，发现问题直接说。
- 用户说"先给方案"时只给方案、不改文件；说"检查日志"时只统计时间、数量和结构。
- 用户双击 `Start.cmd` 运行的是当前检出的分支：切换分支就等于换了用户在用的版本，改完要提醒重启。
- 调用模型或外部服务、推送、删除分支或数据、修改 `skills/` 前都要先问，每次同意只对那一次有效。
