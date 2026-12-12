# 026 · 讲稿里提到的文献自动链到阅读页

- 状态：实现中
- 实现路径：B（Claude 直接实现，云端）
- 分支：claude/project-thread-h0r1go
- PR：
- 用户批准：2026-12-12（用户在项目对话里选了这一项："讲稿里提到的文献自动链到阅读页"；要求本地匹配、不调模型、拿不准就不链、入口和样式尽量小，之后会整体重构 UI）

## 目标（用户能感到的变化）

- 打开一节课的讲稿，英文发言里提到本周参考文献的**标题**、**作者**，或老师**念出文献原文**时，这几个词下面出现一条淡色虚线。鼠标停上去显示"参考文献：<文件名>"。
- 点一下：切到「阅读 › 参考文献」，打开那份文献。念原文的，滚到那一段，段落闪一下、留左边线、被念的英文加淡色底（和卡 025 Deep Dive 引文一样）；提到标题或作者的，打开文献开头。阅读页顶上出现"← 回到 讲稿"，回到讲稿原来的位置。
- 同一门课其他周的参考文献，提到标题或作者时也链接，点了打开那一周的阅读页。
- 拿不准就不链：太短或太常见的标题、作者姓本身是常用词（例如讲稿里另有小写的 said）、一句话同时对得上两份文献，都不加链接。
- 讲稿图例那行有个小开关"文献链接"，关掉后不显示，设置记在本浏览器。
- 全程不调用模型，不改讲稿和文献的任何内容。

## 原因与相关代码

- 讲稿：`lib/transcript.mjs`（段落 `id`、`english`、`chinese`），界面 `web/src/components/class/ClassReader.svelte`，段内文字由 `web/src/components/notes/NoteText.svelte` 拼出（已有笔记划线和概念索引下划线）。
- 参考文献：阅读索引 `lib/reading-index.mjs`（`sources[].headings`、原始内容块）；双语段落 `lib/reference-study.mjs` 的 `referenceProgress`（段落 `key` 与阅读页相同）。
- 跳转与高亮：卡 025 的 `web/src/lib/citations.svelte.ts`（`focus`、`back`）和 `ReadWorkspace` / `ReferenceReader` 的段落高亮。
- 课程：周的 `courseId`（`lib/courses.mjs`）。

## 范围

- 可以改：新建 `lib/reading-mentions.mjs`、`server.mjs`、`docs/API.md`、`docs/ARCHITECTURE.md`（如需要）、`web/src/**`、`public/next/`（构建）、`docs/STATUS.md`、本卡。
- 不能改：`skills/`、`data/`、本卡"固定验收测试"、讲稿和文献的存储格式（只读，不写任何新文件到周文件夹之外的位置；阅读索引缓存照常由 `readingIndex` 写）。

## 固定验收测试

- `test/reading-mentions.test.mjs`（改动前失败）：
  - 纯函数 `readingProfile` / `findMentions`：标题（含去掉冠词、冒号前主标题）、作者全名、作者姓（讲稿里没有小写同词时）、念原文（≥ 8 个词、给出段落 `key` 和摘录）都能找到；常用词姓（讲稿里有小写 said）、短的常见说法、通用标题（Introduction）、同时对得上两份文献的标题都不链接。
  - 接口 `GET /api/projects/:id/reading-mentions?session=`：返回本周文献的念原文链接（段落 `key` 与 `reference-reader` 一致）和同一门课另一周文献的标题链接；不调用模型。
  - 浏览器：讲稿里出现链接；点念原文的链接跳到对应文献对应页并只高亮那一段；"← 回到 讲稿"回到讲稿；关掉"文献链接"后链接消失。

## 验收标准

1. 新接口先写进 `docs/API.md`：`GET /api/projects/:id/reading-mentions?session=` → `{mentions:[{paragraphId, start, end, kind, projectId, sourceId, source, pageIndex, key, excerpt}]}`；`kind` ∈ `title`/`author`/`quote`；`start`/`end` 是段落 `english` 里的字符位置；不返回文件路径，不调用模型。
2. 来源分明：链接只加在讲稿英文（课堂发言）上，不改文字；中文译文不加；阅读页的高亮只标位置。
3. 拿不准就不链（见"目标"）；同一段里同一个标题、同一位作者只链第一次。
4. 讲稿先显示，链接随后出现；接口失败时讲稿照常可读，不报错打扰。
5. 全部测试通过；前端检查、构建通过；浏览器里实际检查（截图）。

## 风险与注意

- 段落 `key` 必须来自和阅读页同一份 `referenceProgress`，不能另拼。
- 识别出来的字幕有错字，念原文只要求连续 8 个词一致；相邻的几段命中（中间隔 ≤ 3 个词）合成一个链接。
- 作者名从文件名和文献前两页里互相印证得到（JSTOR 封面的 "Author(s):" 行可单独作数）；只出现在一处的不当作者。
- 链接和笔记划线、概念索引下划线重叠时：划线优先，其次文献链接，概念下划线让位。

## 待本机验证（云端实现时填写）

- 用真实课程的讲稿看链接是否准确（有没有错链、漏链明显的地方），Edge 里虚线和"← 回到 讲稿"的样子。

## 实现记录（实现者填写）

## 审查意见（Claude 填写）
