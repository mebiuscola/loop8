# 019 · 录音识别加 Whisper large-v3-turbo（显卡）

- 状态：已并入 main（PR 14，2026-12-11）；真实显卡上的速度和质量待本机验证
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/whisper-turbo`
- PR：https://github.com/mebiuscola/loop8/pull/14
- 用户批准：2026-12-07（"开始，A→B→C 依次做"，本卡是 B）；2026-12-10 用户说"添加Whisper"

## 目标（用户能感到的变化）

- 设置 → 语音识别里多了 Whisper：一个识别程序（whisper.cpp，支持 NVIDIA 显卡）和 Whisper large-v3-turbo 模型，可单独下载。
- 课堂页"识别为字幕"可以在 Parakeet 和 Whisper 之间选，记住上次选的。
- 识别进度写明"显卡"还是"处理器"。其余（后台运行、暂停继续、新字幕文件、下载格式）和卡 018 相同。

## 方案要点

- 用 whisper.cpp 官方发布的 Windows 版 `whisper-bin-win-cuda-12.4.0-x64.zip`（b5454，2026-10-06）。官方没有 CUDA 12.8 或 Vulkan 的 Windows 版；这个版本的 CUDA 代码带 PTX（已在压缩包里核对到 `.target sm_90` 等），RTX 50 系列由显卡驱动第一次使用时即时编译，所以第一次可能要多等几分钟。
- 只解出 `whisper-server.exe`、`whisper.dll`、`ggml*.dll` 和 CUDA 运行库（cudart、cuBLAS、cuBLASLt），约 1.1 GB。
- 模型用 `ggml-large-v3-turbo-q8_0.bin`（874 MB，固定到 Hugging Face 的提交 0b364b5），质量接近原始 f16，体积约一半。
- 语音段用和 Parakeet 相同的 Silero VAD 切分（最长 20 秒），每段发给本机 `whisper-server`。服务器只监听 127.0.0.1 的空闲端口，识别期间常驻（模型只加载一次），结束就关掉。
- 只在 Windows x64 提供：其他系统的设置页显示"这台电脑不支持"，不出现这个模型。

## 范围
- 可以改：`lib/asr/`、`lib/zip.mjs`（逐个解出大压缩包里的文件）、`server.mjs`（进度文字）、`web/src/components/settings/AsrSettings.svelte`、`web/src/components/class/ClassWorkspace.svelte`、`web/src/lib/api.ts`、`public/next/`、`docs/`、新测试
- 不能改：`skills/`、`data/`、本卡固定验收测试

## 固定验收测试
- `test/asr-whisper.test.mjs`：
  - 组件和模型写死了地址、大小、校验值，只在 Windows 提供，模型需要四个组件。
  - 非 Windows 不提供 Whisper。
  - 压缩包只解出列出的文件，少一个就判下载失败。
  - Whisper 的回答能转成带时间的字幕，有没有逐词时间都可以。
  - 引擎能在本机端口启动服务、按 WAV 发送并关闭；缺 VC++ 运行库时提示清楚。

## 验收标准
1. 固定验收测试和全部测试都通过。
2. 用真实的 whisper.cpp 压缩包（685 MB）走一遍下载和解压，得到 17 个文件。
3. 用 Linux 版 whisper-server 加 whisper.cpp 的测试小模型，跑一遍真实录音的切分、发送、关闭流程。

## 风险与注意
- 解压时服务进程内存短时到约 2 GB（压缩包整个读入）。电脑有 16 GB，可以接受。
- 需要系统装有 Microsoft Visual C++ 运行库；缺的话启动时会提示去安装。
- 每段单独识别，段与段之间不共享上下文。Whisper 偶尔会在很短或很安静的段落里"补"出文字，VAD 先切掉静音能减轻这个问题。

## 待本机验证
- 在设置里下载两个 Whisper 组件（约 1.56 GB）。
- 用一节真实课堂录音选 Whisper 识别：第一次启动要多久，进度里是否写"显卡"，速度多少，英语识别质量和 Parakeet 比怎么样。
- 识别期间阅读是否流畅，显卡内存是否够用。

## 实现记录
- `lib/asr/catalog.mjs`：新增组件 `whisper-cpp`（`zip-files` 解压，去掉 `Release/` 前缀）和 `whisper-turbo`，新增模型 `whisper-turbo`（引擎 `whisper-cpp`）。
- `lib/asr/install.mjs`、`lib/zip.mjs`：`zip-files` 用新的 `zipEach` 在后台线程逐个解压、逐个写出，不卡住应用，也不把全部内容同时放在内存里；并核对每个列出的文件都在。
- `lib/asr/engines/sherpa-onnx.mjs`：VAD 抽成 `createDetector`，两个引擎共用。
- `lib/asr/engines/whisper-cpp.mjs`：启动和关闭 `whisper-server`，把每段转成 WAV 发送，把回答转成字幕时间，判断用的是显卡还是处理器，启动失败时给出能照着做的提示。
- `lib/asr/service.mjs`：选引擎；只提供能装全组件的模型；状态多了 `missingIds`；进度带上设备。
- 界面：设置页每个模型可以单独下载所缺组件，许可说明里加了 Whisper；课堂页记住上次选的模型。
- 测试：全部测试 406 项，405 通过、1 项跳过（PowerPoint）。云端用真实压缩包验证了下载和解压（17 个文件，1.1 GB，12 秒，峰值内存 1.9 GB）。用 Linux 版 whisper-server 加测试小模型跑通了真实 MP3 的切分、识别和关闭。

## 审查意见
### 第 1 轮
- 审查方式：Claude 自查 + 独立审查（`/code-review`）
- 必须修改（已改）：
  - Whisper 的 `words` 可能是词的片段，原来每片都加了空格，会把词拆开：改成原样保留，只有每段第一片另起一个词，并去掉特殊标记（补了测试）。
  - 服务器启动中点暂停要等最多 3 分钟：启动阶段也响应暂停，并立即关掉服务器（补了测试）。
  - 第一次在 RTX 50 上识别可能因为显卡驱动现编译 GPU 代码超过 fetch 的 5 分钟等待：改用 node:http 发请求，不设回应超时；启动时先发一小段静音"预热"，让现编译发生在启动阶段。
  - 解压 1.1 GB 的同步代码会让应用卡住十几秒：改成后台线程解压、异步写文件。
  - 应用被关掉时 whisper-server 可能留在后台占显存：应用退出时一并结束它。
  - whisper-server 有时用 HTTP 200 加 `{error}` 报错，原来会被当成"这段没说话"：现在当错误处理，不存成空段（补了测试）。
- 建议（已改）：停止时的 5 秒计时器不再拖住退出。
- 未改：随机空闲端口在启动前被别的程序抢走的极小概率（端口由系统分配，只在本机）。
- 另：whisper-server 的"listening"一行在管道里可能被缓冲，就绪判断同时问一下端口。
- 结论：通过。
