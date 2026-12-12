# 018 · 录音转字幕（一）：Parakeet v3 本地识别

- 状态：已并入 main（PR 12，2026-12-10）；Windows 上的组件和真实录音待本机验证
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-vy4via`
- PR：https://github.com/mebiuscola/loop8/pull/12
- 用户批准：2026-12-07（用户在讨论串里选"开始，A→B→C 依次做"；方案见项目文件 `transcription/录音转字幕-方案.md`）

## 目标（用户能感到的变化）

课堂页上传录音后，可以点"识别为字幕"：在本机用 Parakeet TDT 0.6B v3（int8）把录音识别成 SRT 字幕，作为本节字幕，录音自动对齐，然后照常"生成讲稿"。识别在后台进行，可暂停 / 继续 / 取消，已识别的部分不丢；录音不会上传到任何地方。识别所需的组件（识别程序、FFmpeg、静音切分模型、Parakeet 模型）在设置 → 语音识别里由用户点"下载"，下载后核对校验值。

后两张卡：019 Whisper large-v3-turbo（whisper.cpp，显卡）；020 自动区分讲师 / 学生。

## 原因与相关代码

- 现在讲稿只能靠用户自己上传 SRT（`lib/core.mjs` 的 `parseSrt`，`lib/study.mjs`）。录音已能上传（`lib/audio.mjs`），但不能变成文字。
- 后台任务沿用 `project.tasks` 的调度（`server.mjs` 的 `submitTask` / `launchTask` / `controlTask`，`lib/task-resources.mjs`），新任务键 `transcribe:<课堂 id>`，写入 `session:<id>`，所以识别期间不能替换这节的字幕和录音，讲稿任务也会排在它后面。

## 设计

- `lib/asr/`：
  - `catalog.mjs`：组件清单（`runtime` = npm 的 `sherpa-onnx-node` 2.0.3 + 本平台包；`ffmpeg` = gyan.dev 9.0.2 essentials，仅 Windows，其他系统用 PATH 里的 ffmpeg；`vad` = Silero VAD；`parakeet-v3` = sherpa-onnx 导出的 int8 模型，来自 Hugging Face），每个文件写明下载地址、大小、sha256 / sha512 和许可、署名。模型清单里每个模型写明用哪个引擎；以后加模型只加一条。
  - `install.mjs`：读状态；下载到 `.part`、核对校验值、解压（npm 的 .tgz 用自带的 tar 读取，FFmpeg 用 `lib/zip.mjs` 只取 `ffmpeg.exe`），最后改名就位；中途取消或失败不留半个文件。组件放在应用文件夹的 `asr/`（`.gitignore`，不在 `data/`），测试用 `CLASSROOM_ASR_DIR` 另选，下载地址可用 `CLASSROOM_ASR_MIRROR` 换成本地假服务器。
  - `audio.mjs`：录音解码成 16 kHz 单声道（FFmpeg 流式输出；16 位 PCM 的 WAV 不需要 FFmpeg，直接读），一次只在内存里放几秒。
  - `engines/sherpa-onnx.mjs`：Silero VAD 切句（每段 ≤ 20 秒）+ Parakeet 识别（`decodeAsync`，不阻塞服务器）；`engines/fake.mjs` 只在 `CLASSROOM_ASR_FAKE=1` 时出现，供测试。
  - `cues.mjs`：按标点、时长（≤ 7 秒）和字数（≤ 84 字符）把识别结果切成字幕条，用词级时间；写 SRT / VTT / TXT。
  - `transcribe.mjs`：整个流程。每段结果追加到 `Parsed/asr/<录音 id>/<模型 id>/segments.jsonl`，并记下已处理到第几毫秒；继续时跳过已处理的部分。
- 数据：生成的字幕存为新文件 `Sessions/<课堂>/<录音名> · 自动识别.srt`（`role:'srt'`，带 `origin:{kind:'asr',model,engine,audioId,audioSha256,created}`），不改、不覆盖任何原件。本节还没有字幕时直接设为本节字幕并对齐录音（偏移 0）；已有上传的字幕时不替换，课堂页"⋯"里可以在两份字幕之间切换（新接口 `session-srt`）。旧项目没有这些字段照常读取。
- 同一时间全应用只跑一个识别任务（占 CPU），其他排队。

## 范围

- 可以改：`lib/asr/`（新）、`server.mjs`、`lib/task-resources.mjs`、`lib/scheduler.mjs`、`web/src/`（课堂页、设置页、`api.ts`、`status.ts`）、`public/next/`（构建）、`test/`（新测试）、`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`、`.gitignore`、`scripts/test-server.mjs`、本卡。
- 不能改：`skills/`、`data/`、本卡"固定验收测试"、讲稿生成逻辑（`lib/study.mjs`、`lib/class-reconstruction.mjs`）。

## 固定验收测试

- `test/asr-units.test.mjs`：字幕切分与 SRT 写出（时间单调、能被 `parseSrt` 读取、长句按时长和字数切开）；16 位 WAV 读取与重采样；下载校验值不对时不留文件。
- `test/asr-transcribe.test.mjs`：用假引擎跑完整流程（上传 WAV → 识别 → 本节字幕、录音对齐、原录音字节不变、`parseSrt` 能读）；暂停后继续，结果与一次跑完一致；已有上传字幕时不替换、可切换；识别期间不能替换录音。

## 验收标准

1. 上面两个测试通过；全部测试通过；`web/` 的检查和构建通过。
2. 设置 → 语音识别：显示四个组件的大小、状态、许可；点下载有进度，可取消；校验值不对时报错，不留文件。
3. 课堂页：有录音时出现"识别为字幕"；组件没装齐时按钮说明"先到设置下载语音识别组件"并给链接；运行中显示进度（已识别分钟 / 总分钟），可暂停 / 继续 / 取消。
4. 识别结果在字幕下载里能拿到 SRT；"⋯"里可下载 VTT / 纯文本。
5. 不读、不改 `data/`；录音不离开本机。

## 风险与注意

- `sherpa-onnx-node` 是原生插件：Windows 上要在用户电脑实测能否加载（同目录的 DLL）。
- Parakeet 在 CPU 上的速度和准确度要用真实课程录音实测。
- 识别结果是机器转写，不是原件：界面和文件名都写明"自动识别"。

## 待本机验证（云端实现时填写）

- Windows 上下载四个组件、加载 `sherpa-onnx-node`、用 FFmpeg 解码 M4A / MP3。
- 一节真实课程录音的识别耗时、内存、字幕质量；识别时阅读不卡（规则 5）。
- Edge 里设置页和课堂页的显示。

## 实现记录（实现者填写）

## 审查意见（Claude 填写）

- 新增 `lib/asr/`（catalog、install、audio、cues、export、transcribe、service、engines/sherpa-onnx、engines/fake）；`server.mjs` 加 `transcribe` 任务模式、`/api/asr*`、`session-srt`、`subtitle-export`；任务键、资源、名称在 `lib/task-state.mjs`、`lib/task-resources.mjs`、`lib/workflow.mjs`；删除课堂时一并清理 `Parsed/asr/<课堂>`（`lib/session-actions.mjs`）；远程访问时不能下载组件（`lib/remote-access.mjs`）。前端：设置 → 语音识别（`AsrSettings.svelte`），课堂页按钮、进度、字幕切换和下载（`ClassWorkspace.svelte`）。
- 下载文件的大小和校验值：Parakeet 四个文件、Silero VAD、FFmpeg 压缩包都在云端下载后核对过 sha256（Parakeet 与 Hugging Face 上的 LFS 校验值一致）；npm 包用 registry 的 sha512。Hugging Face 在云端被网络策略挡住，Parakeet 是从 sherpa-onnx 的 GitHub 发布包取得同样的文件核对的。
- 真实引擎试跑（云端 Linux）：sherpa-onnx 2.0.3 + Parakeet v3 int8 + Silero，经 FFmpeg 读 MP3，两段英语讲话（含 2 秒静音）得到 3 条字幕，文字正确，约 3 秒；也通过服务器和浏览器完整走了一遍。
- 测试：固定验收测试 `asr-units`（5 项）、`asr-transcribe`（1 项）通过；审查后补 `asr-subtitle-switch`。全部测试 391 项：389 通过、1 跳过（PowerPoint）、1 项 `courses-browser` 在全部测试负载下渲染浏览器启动失败（已知偶发，单独连跑 2 次通过）。`web/` 检查与构建通过；浏览器截图检查了课堂页（识别前、识别中、完成后、菜单）和设置页。

## 审查意见（Claude 填写）
### 第 1 轮
- 审查方式：Claude 自查 + `/code-review`（独立审查，不带实现上下文）
- 必须修改（均已改）：`.gitignore` 的 `asr/` 把 `lib/asr/` 也忽略了，改为 `/asr/`；"全应用一次一个识别"在两门课同时开始时可能被绕过，改为排队检查通过时就占位、启动失败时释放并唤醒等待的课；取消识别后课堂状态一直显示"已取消"，改为只在识别进行中显示识别状态；切换字幕会丢掉用户为上传字幕设的录音偏移，改为按字幕文件分别记住对齐。
- 建议（均已改）：与用户上传的字幕内容相同时不给它打"自动识别"标记；启动失败时唤醒排队的识别；已有字幕时识别失败也显示错误；从菜单继续未完成的识别时不再从头开始；替换录音时清理旧录音的识别进度；更新 `docs/STATUS.md`。
- 结论：通过（待本机验证）

### 本机试用时的修正（2026-12-08）
- 后台任务面板里录音识别的"去看看"改为打开这节课的课堂页（以前回到概览，在概览上点像没反应）。
- 用户在测试界面里点"概览"标签会跳到"课前问题"：标签链接用的是浏览器记住的"上次位置"，而这周概览记住的值指向了课前问题（怎么记错的没能复现）。改为：概览标签总是打开概览；其他标签只用确实属于该工作区、该课程的位置；记位置时也只记属于当前工作区的地址。新增 `test/workspace-tabs-browser.test.mjs`（改前失败、改后通过）。全部测试 393 项：392 通过、1 跳过。
