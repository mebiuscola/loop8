# 030 · 检查并改进生成提示词（翻译、讲稿、Deep Dive）

- 状态：已完成（2026-12-12 随 PR 27 并入 main；待本机验证的项目见下）
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-dp262o`
- PR：https://github.com/mebiuscola/loop8/pull/27
- 用户批准：2026-12-12（用户在项目对话里选了"检查并改进生成提示词质量"，同意修改 `skills/`；没有调用真实模型）

## 目标（用户能感到的变化）

1. 讲稿的中文里，同一个人名、书名、概念在整节课里用同一个译法，不再前后几段各译各的。
2. 参考文献的译文里，同一个术语不再因为术语表分几部分同时整理而出现两个互相竞争的译法。
3. Deep Dive 里写在正文中、带引号的英文引文（不只是单独一行的引文块）也会和原文逐字核对，对不上的标"〔引文待核对〕"；引文中间用省略号略去一段时不再被误判。
4. 讲稿重建更守规矩：照字幕里的 `Lecturer:` / `Student:` 标签分段、不把标签写进正文、跨批次沿用同一个章节名、讲师朗读的原文照录。

## 检查方法与发现的问题

云端没有真实课程资料和模型账号，按"先问再调用模型"的规定，这次只用静态阅读提示词、对照代码的数据流和模拟模型检查：

| 问题 | 原因 | 处理 |
|---|---|---|
| 讲稿译名前后不一致 | `lib/study.mjs` 每段讲稿单独翻译，只带 `{english,speaker}`；课件术语表只有已发布的课件导读才有，常常为空 | 新增 `lib/script-translation.mjs`：每段翻译顺带返回本段选定的人名、书名、术语译法（`returnTerms`），后面出现同一词的段落带上这些译法（`establishedTerms`，只带本段出现的词、先到先得）；不多花请求 |
| 参考文献同一术语两个译法 | `lib/reference-terms.mjs` 合并各部分术语时按"英文 + 适用范围说明"分组；各部分是同时整理的，说明的措辞几乎总不同，于是同一英文变成两条不同译法一起发给翻译 | 改为按英文分组：阅读顺序第一条为默认译法，其他译法放进 `alternatives`（界面照旧）和新字段 `alternativeSenses`（带适用范围，发给翻译）；`reference_translation.md` 说明默认用 `chinese`，只有本段明显是另一含义才用 `alternativeSenses` |
| Deep Dive 正文里的英文引文不核对 | `lib/deep-dive.mjs` 只核对单独一行的 `> 引文 [R1]` | 正文里紧跟 `[Rn]` 的引号内英文（至少 3 个英文词）也核对；省略号 `…`/`...` 两边各段须按顺序出现；弯引号与直引号视为相同。中文引号里的中文转述不算原文引文 |
| 讲稿提示词没说明自动区分说话人后的标签 | 卡 020 起字幕带 `Lecturer:`/`Student:`，`class_script.md` 只泛泛说 "explicit labels" | 写明标签是依据、不同标签的字幕不进同一段、标签不写进正文；跨批次沿用上一段章节名；朗读的原文和书名、人名、数字照录 |
| 翻译提示词过于简单 | `translation.md` 只有一句，且写成"课堂段落"，课件补译也在用 | 重写：完整不漏句、保留 `[unclear: …]` 标记、引文与书名的写法、口语语气、`establishedTerms`/`weeklyTerminology` 的使用和 `returnTerms` 的返回格式 |
| Deep Dive / 整周分析没说正文引文也会被核对 | — | 两个提示词加一句：正文里带引号的原文也会被逐字核对，不是逐字的不要加引号 |

问答（`qa.md`）共用同一套引文核对，加了一句同样的说明。没有改：课件导读和整课检查的提示词（`ppt_*`）、课前问题。

## 范围
- 可以改：`skills/qa.md`、`skills/translation.md`、`skills/reference_translation.md`、`skills/class_script.md`、`skills/deep_dive.md`、`skills/weekly_synthesis.md`、`lib/study.mjs`、新文件 `lib/script-translation.mjs`、`lib/reference-terms.mjs`、`lib/deep-dive.mjs`、`docs/`
- 不能改：`data/`、本卡"固定验收测试"、其他提示词

## 固定验收测试
`test/prompt-quality.test.mjs`（改动前失败：`lib/script-translation.mjs` 不存在）。

## 验收标准
1. 固定验收测试和全部测试通过。
2. 已有课程数据不需要迁移：讲稿 JSON 不新增字段（选定的译法不存进讲稿）；旧的参考文献术语表照常读取，下次整理时才按新规则合并。
3. 已生成的讲稿、译文、Deep Dive 不会因此被标为过时或自动重做（只影响之后生成的）。

## 风险与注意
- 改了提示词和输入，之后生成的讲稿翻译、参考文献译文、Deep Dive 不会复用以前的模型缓存（只在用户点生成时）。
- `returnTerms` 让模型多返回几个词条，输出略长；模型不返回 `terms` 也照常通过。

## 待本机验证（云端实现时填写）
- 用真实模型生成一节讲稿（会用额度，先问用户），看人名、书名在全篇是否统一、有没有漏句。
- 对一篇已有术语表的参考文献点"重新翻译"，看同一术语是否统一。
- 生成一次 Deep Dive，看正文引文的核对标记是否合理（有没有误标）。

## 实现记录（实现者填写）
- 新增 `lib/script-translation.mjs`（讲稿逐段翻译、积累本节选定译法），`lib/study.mjs` 改为调用它；带大写的人名、书名只在同样大写处沿用（避免书名《摹仿论》套到概念 mimesis 上），每次回复最多收 12 条、每条不超过 80 字符。
- `lib/reference-terms.mjs`：术语按英文合并，新字段 `alternativeSenses`；`docs/API.md` 同步。
- `lib/deep-dive.mjs`：`quoteFound` 核对引文（省略号 `…`/`...`/`[...]`、弯直引号、换行断词、每段首字母大小写）；正文内带引号的英文（≥3 个英文词、无中文、不像标题）也核对。问答回答用同一函数，所以也会核对。
- 提示词：`translation.md` 重写；`reference_translation.md`、`class_script.md`、`deep_dive.md`、`weekly_synthesis.md`、`qa.md` 补规则。
- 测试：固定验收测试 4 项；`test/reading-analysis.test.mjs`、`test/reference-terms.test.mjs` 各补 1 项。云端全部测试见审查意见。

## 审查意见（Claude 填写）
### 第 1 轮
- 审查方式：Claude 自查 + `/code-review`（medium，`origin/main...HEAD`）
- 已改：问答也会核对正文引文 → 接受并在 `qa.md` 说明；带引号的作品标题被误判 → 多数长词大写时不当引文，`deep_dive.md` 要求标题用《》；`[...]` 省略、PDF 换行断词误判 → 支持；核对改回区分大小写（只放宽每段首字母）；讲稿译法按英文不分义项 → 带大写的词只在同样大写处沿用，提示词说明可能是另一义项；每次回复的词条数和长度加上限；`docs/API.md` 补 `alternativeSenses`；补实现记录和 STATUS。
- 不改：审查说 `ppt-split` 与 `translation.md` 返回格式冲突，核对后 `ppt-split`/`ppt-response` 用的是 `ppt_block_translation.md`（`lib/ai-material.mjs` 的 `splitPrompts`），不是 `translation.md`；把 `translation.md` 开头改为只写讲稿用途。
- 结论：通过（云端全部测试 435 项：434 通过、1 跳过）
