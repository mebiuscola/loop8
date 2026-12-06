# 011 · 概念索引（跨周、跨课程关联）后端

- 状态：实现中
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-c6ojk5`
- PR：（开 PR 后填写）
- 用户批准：2026-12-06（用户看过方案后说"start"；4 个待定点按推荐：字面出现不逐条确认、AI 可用背景知识但单独标出、术语至少 2 周出现才自动建条目、卡 013 可新增 `skills/concept_links.md`；并决定**不和课前问题研究衔接**）
- 总方案：项目文件 `cross-links/跨周关联-方案与任务卡.md`（卡 011 后端、012 前端、013 AI 提示）

## 目标（用户能感到的变化）

本卡只做后端和接口（界面在卡 012），不调用任何模型：

1. 一个横跨全部课程的"概念索引"：条目分人物、概念、文本、主题四类，有名称、别名、中文译法和"我的说明"。
2. 应用自动找出每个条目在哪几周、哪几门课的**原文**里出现：课件原文、参考文献原文、课堂讲稿（带说话人和时间）。AI 导读、Deep Dive、译文、图片说明都不算。
3. 已有术语表（课件整课检查、参考文献术语表）里**至少在 2 周出现**的术语，自动成为"概念"条目；你删掉的不会再自动建回来。
4. 你可以手动建条目、改名、加别名、合并两个条目（之后能拆回）、把某处"不是这个意思"隐藏（可恢复）、把一段不含这个词的原文"归到条目"、建条目之间的关系、删除（两步）。
5. "归到条目"的位置在原文重新解析后按原话找回；找不到标"原文已变化"，连同当时的原话保留，不丢。
6. 给本周页、课程页用的接口：本周出现、别的周也出现的条目；一门课里出现 2 周以上的条目 × 周的表。

## 原因与相关代码

- 课件术语：`lib/terminology.mjs` 的 `weeklyTerminology`（已逐页核对原文和译法）；课件原文在 `Parsed/<externalAnalysis>` 报告的 `pages[].originalText`。
- 参考文献：`lib/reading-index.mjs`（`readingIndex`、`hydrateReading`）；术语表 `lib/reference-terms.mjs` 的 `readReferenceTerms`。
- 讲稿：`lib/transcript.mjs` 的 `loadTranscript`，段落有 `speaker`、`startMs`。
- 课程：`lib/courses.mjs`（`data/courses.json`）。

## 做法

- 新文件 `lib/concepts.mjs`。数据在 `data/concepts.json`：`{schema:1, entries, relations, manualHits, hidden, dismissedTerms}`，写入串行、原子写。文件不存在就是空索引。
- 自动找到的出现处不存盘，每次按当前原文算；每周的原文按材料文件的修改时间和项目材料信息缓存在内存里。
- 匹配：别名含中日韩文字时按子串；否则按词边界、不区分大小写；人物和文本的名称含大写字母时区分大小写（避免 Said 匹配到动词 said）。主题不自动匹配，只靠"归到条目"和关系。
- 每处出现记一次（同一页或同一段多次出现算一处，带次数和一段原文摘录）。
- 正在提交材料结果、正在删除的周暂时跳过，并在结果里列出。

### 接口（写进 `docs/API.md`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/concepts` | 全部条目（带出现处数、周数、课程数、是否跨课程）、关系、暂时跳过的周；顺便按术语表补建条目 |
| POST | `/api/concepts` | 新建条目 `{type,name,aliases?,chinese?,note?}` |
| GET | `/api/concepts/:id` | 条目详情：自动出现处、归到条目的位置及状态、已隐藏的、关系、合并来的条目 |
| POST | `/api/concepts/:id/update` | 改 `type/name/aliases/chinese/note` |
| POST | `/api/concepts/:id/merge` | `{from}`：把另一条目并入本条目 |
| POST | `/api/concepts/:id/split` | `{from}`：拆回之前并入的条目 |
| POST | `/api/concepts/:id/hide` | `{hit, hidden}`：隐藏或恢复一处 |
| POST | `/api/concepts/:id/hits` | `{projectId, anchor}`：把一段原文归到条目 |
| POST | `/api/concepts/:id/hits/:hitId/delete` | `{confirm:true}` |
| GET / POST | `/api/concepts/:id/delete-plan`、`/api/concepts/:id/delete` | 两步删除 |
| POST | `/api/concepts/relations` | `{from,to,kind,note?}` |
| POST | `/api/concepts/relations/:id/delete` | `{confirm:true}` |
| GET | `/api/concepts/week/:projectId` | 本周出现、别的周也出现的条目 |
| GET | `/api/concepts/course/:courseId` | 一门课里出现 2 周以上的条目 × 周 |

## 范围

- 可以改：新文件 `lib/concepts.mjs`、`server.mjs`（路由）、`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/STATUS.md`、本卡、新测试 `test/concepts.test.mjs`。
- 不能改：`skills/`、`data/`、`web/`（卡 012）、`public/next/`、已有的解析和翻译流程、固定验收测试。

## 固定验收测试

`test/concepts.test.mjs`（实现前写好，确认失败；实现时不改）：

1. 没有 `concepts.json` 的旧数据读取为空索引；两周的术语表都有的术语自动建条目，只出现一周的不建。
2. 条目在第 3 周课件、第 7 周文献、另一门课第 5 周讲稿里逐字出现时，三处都列出，带周、课程、页码或时间、来源类型；讲稿带说话人。
3. AI 导读和讲稿译文里出现的词不算出现处；人物名称区分大小写。
4. 隐藏一处后不再列出、出现在"已隐藏"里，可恢复。
5. 归到条目的位置在原文重新解析后按原话找回（`moved`）；原话没了标 `lost`，原话保留。
6. 合并后别名能查到被并入条目的出现处，拆分后回到合并前。
7. 删除不带 `confirm` 被拒；删除计划写出关系和归到条目的位置数量；删掉的术语条目不会被自动建回。
8. 同时新建两个条目不互相覆盖；别名不能和别的条目重复。
9. 本周接口列出"另见"的周；课程接口给出条目 × 周。

## 验收标准

1. 固定验收测试和全部测试通过（云端 Linux）。
2. 旧数据不需要迁移；没有 `concepts.json` 时一切照旧。
3. 不调用任何模型；不改原件、解析结果和输出。
4. `docs/API.md` 写明全部新接口。

## 风险与注意

- 每次读取要扫全部周的原文：按材料修改时间缓存；首次打开可能要几秒（待本机用真实资料看耗时）。
- 读参考文献用现有的 `readingIndex`，它本来就会在 `Parsed/reading_index.json` 写缓存（提问和 Deep Dive 也这样），不改原件。

## 待本机验证（云端实现时填写）

- 用真实课程资料打开 `GET /api/concepts`：自动建了多少条目、耗时多少（只看数字）。

## 实现记录（实现者填写）

## 审查意见（Claude 填写）
