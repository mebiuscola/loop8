# 008 · 课前问题：找题、起草、讨论修改（后端）

- 状态：已验收（PR 3，2026-12-06 并入 main）；用真实模型找题、起草待本机验证
- 实现路径：B（Claude 在云端直接实现）
- 分支：`claude/project-thread-iyjpai`（开 PR，合并由用户决定；合并后在 `D:\classroom-local` 拉取最新 `main`）
- 用户批准：2026-12-06（用户看过方案第 2 版后说"start"；答案语言用户选"英文答案 + 中文对照"；用户同意完全重置、删除旧的预习提示词）
- 方案全文：项目文件 `prep-questions/课前问题研究-方案与任务卡.md`；界面依据是重设计逻辑文档的"课前问题研究流程"一节。前端在卡 009。

## 目标（用户能感到的变化）

后端部分，前端做好后用户才看得到：

1. **找题**：用户点按钮后，模型从本周课程说明（`bbText` 和用途为"课程介绍"的 `.md/.txt`）里找出要完成的问题和任务。每道题记下原句 `quote`，服务器核对它是否逐字出现在课程说明里（忽略空白、引号样式、大小写），对不上的标 `found:false`。可以手动增加、改写、拆分、合并、排序题目。课程说明改动后 `bbChanged:true`；再次找题时，原句还在的题和答案保留，原句已没有的题标 `inBb:false` 但不删除，新题加在末尾。
2. **起草**：英文答案，逐段附中文对照。证据只来自本周已解析的课件页和参考文献段落（带 `E1`… 编号），**不读课堂字幕**，也不读生成的讲稿和 Deep Dive。模型给的编号映射回材料和页码，编造的编号丢弃。
3. **讨论修改**：五种模式：`revise`（按用户意见改）、`concise`（更简洁）、`chinese`（重写标了"对照可能未同步"的中文）、`on-topic`（检查是否切题，只回意见）、`hints`（只给提示）。对话按题保存。
4. **AI 不覆盖答案**：只有在模型结果写回的那一刻答案仍为空时才直接写入（来源 `ai_generated`）；其他情况结果都变成"建议"：服务器按段落对比出替换 / 插入 / 删除，用户逐处接受、拒绝或"改成我的话再接受"。接受后来源 `ai_revised`，改成自己的话后 `manual`。建议生成后被用户改过的段，不能原样接受。
5. **手改**：保存整份答案（带 `rev`，过时返回 409）；改过的段落来源变 `manual`；只改英文时那段中文标 `chineseStale`。
6. **版本**：起草、接受、恢复各留一个版本；连续手改 10 分钟内合成一个版本；最多 50 个。恢复旧版本本身记一个新版本。
7. **定稿**：有答案、没有未处理的建议时才能定稿；之后任何修改回到草稿。状态：未作答 / 草稿 / 讨论中 / 已定稿。
8. **导出**：本周全部问答导出为 Markdown。
9. **摘要**：`project.json` 加 `prep:{total, unanswered, draft, discussing, final, bbChanged}`，给本周页、课程页和首页用。

## 做法

- **存储**：周文件夹 `Prep/questions.json`（`lib/prep-questions.mjs`）。同一周串行"读最新 → 改 → 写回"，模型结果写回时只改自己那道题。旧周没有 `Prep/` 时就是没有题目，不需要迁移。
- **模型请求**：不进周任务队列（它们只写 `Prep/`，不改材料和输出），用和"单页试解析"一样的交互任务：API 和 ChatGPT 用新的 `prepJobs`（网页关掉也继续），Antigravity 用 `acpJobs`。每道题同一时间只有一个请求，每周同一时间只有一次找题。正在运行的请求只记在内存里，服务重启后自然消失（已写回的结果保留）。
- **模型分配**：新功能 `prepQuestions`（课前找题）、`prepAnswer`（课前起草与讨论），没有单独分配时跟随"提问（Ask）"，思考强度同样跟随。`lib/model-routing.mjs` 与 `web/src/lib/settings.svelte.ts` 的 `FOLLOWS` 一致。
- **提示词**：删除 `skills/preparation_questions.md`、`skills/preparation_qa.md`（早已不被调用）；新增 `prep_questions.md`、`prep_answer.md`、`prep_revise.md`。

## 范围

- 可以改：新增 `lib/prep-questions.mjs`；`server.mjs`；`lib/model-routing.mjs`；`web/src/lib/settings.svelte.ts`（只改 `FOLLOWS` 和功能清单）；`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`；`skills/` 中上面列出的五个文件（用户已同意）。
- 不能改：`data/`、固定验收测试、其他无关文件。

## 接口

见 `docs/API.md`"课前问题"一节：`GET prep`、`POST prep-find`、`POST prep-draft`、`POST prep-discuss`、`POST prep-change`、`POST prep-answer`、`POST prep-question`、`POST prep-final`、`POST prep-restore`、`GET prep-delete-plan` / `POST prep-delete`、`GET prep-export`，以及任务状态 `GET /api/prep/jobs/:id`、`POST /api/prep/jobs/:id/cancel`。

## 固定验收测试

`test/prep-questions.test.mjs`（先写，改动前失败；实现时不改）。用假模型覆盖：原句核对；无答案时起草直接写入；有答案时只给建议、逐处接受/拒绝；手改为 `manual`、过时保存 409；建议之后被改过的段不能原样接受、可改成自己的话接受；只给意见的模式不改答案；起草进行中用户手写，结果变成建议；同一题不能同时两个请求；版本恢复；定稿与摘要；课程说明变化后再次找题的合并；导出；两步删除；不读课堂字幕；日志不含课程说明和答案正文。

## 验收标准

1. 固定验收测试和全部测试通过。
2. 起草的证据只来自本周课件和参考文献。
3. 找题、起草、讨论可以停止（取消任务），停止时已写回的题不受影响。
4. `docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md` 同步。
5. 待本机验证（云端测不了）：用用户的模型账号真实找题和起草一次（要先问用户）。

## 实现记录

- 新增 `lib/prep-questions.mjs`（数据规则：原句核对、合并、段落来源、建议比对与逐处决定、版本、定稿、摘要、导出）和 `lib/prep-work.mjs`（证据收集、模型请求、路由）；`server.mjs` 接上路由、`prepJobs`、课程说明保存/上传/删除后刷新摘要、删除整周前停止这一周的请求；错误可以带 `httpStatus`（404/409），其他错误仍是 400。
- 模型请求没有进周任务队列，而是交互任务（理由见"做法"）；停止用 `POST /api/prep/jobs/:id/cancel`（Antigravity 用 `/api/acp/jobs/:id/cancel`）。
- 设置 → 模型分配新增"课前问题"一组（`web/src/lib/settings.svelte.ts`），重新构建了 `public/next/`。
- 测试：固定验收测试 3 项通过（改动前失败：没有接口）；另加 `test/prep-questions-rules.test.mjs` 5 项覆盖审查发现的问题；全部测试 338 通过、1 跳过（PowerPoint），云端 Chromium。
- 没测：真实模型（Antigravity / ChatGPT / API）的回复格式，要用户同意后在本机试。

## 审查意见

### 第 1 轮（`/code-review`，独立审查）
- 必须修改（都已改，并补测试）：
  1. 双击会同时开两个请求：`running` 登记在读取设置之前完成。
  2. 请求进行中删除整周会把文件夹写回来、`project.json` 写成 null：删除前停止请求；写回前确认这一周还在。
  3. 摘要用请求开始时的旧项目对象计算，可能把"课程说明已变化"盖掉：改为每次读最新项目。
  4. 已定稿的答案收到建议后仍显示"已定稿"：建议生成时取消定稿。
- 小问题（都已改）：没找过题的周保存课程说明时不再写空摘要；删除课程说明文件后刷新摘要、上传接口返回最新项目；两道题都有答案时拒绝合并（避免绕过两步删除）；模型编的题只标 `found:false`，不再同时标"介绍里已没有"；错误状态码只认 `httpStatus`，不影响其他错误；导出文件名按 RFC 5987 编码。
- 结论：通过。待本机验证：用户的模型账号真实找题和起草。
