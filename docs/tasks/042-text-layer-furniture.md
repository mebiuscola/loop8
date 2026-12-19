# 042 · 文字层不再把正文首行和短脚注当成页眉页脚

- 状态：审查中
- 实现者：云端 Claude
- 分支：`claude/project-thread-ib63x6-042`（建在卡 041 的分支 `claude/project-thread-ib63x6` 之上，用到卡 041 的拼段规则；PR 39 合并后再并入最新 main）
- PR：见实现记录
- 本机验收（D:\classroom-test）：待验收
- 用户批准：2026-12-19（卡 041 报告此问题后，用户回复"修"）

## 目标（用户能感到的变化）

PDF 自带文字层解析的参考文献里，有两类内容以前不会出现在阅读、翻译、提问和 Deep Dive 里：页面最上沿以数字开头的正文第一行（例如 "1984 was the year …"），以及页面最下沿的短脚注（例如 "12 Ibid., 45."）。这两类内容的数字还被误当成了印刷页码。现在新解析会把它们当正文或脚注读；已经解析过的文献不用重新解析，打开时就会找回，误认的页码不再显示。

## 原因与相关代码

`lib/pdf-text.mjs` `pageBlocks`：页面最上 9% 里以数字开头、不超过 14 个词的行被归为 `header`，页面最下 7% 里不超过 6 个词、带数字的行被归为 `footer`。判断只看这一页的位置和词数，`pageNumber ??=` 又把这些行里的数字当成印刷页码。`header`、`footer`、`discarded` 都不进阅读正文。卡 041 排查时用合成页面证实过。

## 修复

1. **新解析**（`pageBlocks`）：页面顶端的行如果长度达到正文整行的八成，就是正文第一行，不当页眉。页面底端"编号 + 文字 + 句末标点"的短行是脚注，不当页脚，交给正文和脚注的判断处理。真页眉（例如 "124 COMPARATIVE LITERATURE"）和真页脚（例如 "Journal of Motif Studies 12"）照旧分出去。
2. **已有解析**（读取时，`lib/reading-noise.mjs` `textLayerReadmit`，只用于 `pdf-text-layer` 解析的文献）：页眉页脚会在多页重复。文字层存成 header、footer、discarded 的块，如果同形（数字不计）出现在不到 3 页上，就重新读入正文。例外是本页的印刷页码确实落在这一行的首尾数字上、且不超过 8 个词的行，这种仍当页眉页脚。读入后的类型：header 当正文；footer 以注释编号开头的当脚注，其他当正文；discarded 当旁注。下载声明、控制字符行照旧排除。重新读入的 footer 和 discarded 排到本页文字之后，因为旧解析把它们存在本页正文之前。
3. **印刷页码**：一页的页码如果取自重新读入的行，就不再显示这个页码（宁可不显示，不显示错的）。
4. 阅读接口 `filtered` 多一个 `readmitted` 计数。
5. 不调用模型；MinerU 解析的文献不受影响（它的分类没有用真实资料验证过，不动）。

## 旧数据兼容

- 阅读索引 v4 → v5，本机重建。原件和解析结果都不改。
- 重新读入的块和卡 041 恢复的块一样标 `restored`，另外加标 `readmitted`。卡 041 之前已有译文的文献（`paragraphRule:'v3'`）里，这些块自成一段，其他段落和旧译文都不变，新读入的块显示为"待翻译"。没有旧译文的文献，重新读入的正文首行会和本页后面的正文接成一段。和卡 041 的恢复行不同，这些块不按"像页眉"被跨过。
- 术语表不重建，也不自动补译。

## 固定验收测试

`test/text-layer-furniture.test.mjs`（7 项。改动前 6 项失败，第 3 项"真页眉页脚照旧分出去"本来就通过）：新解析的正文首行、短脚注、真页眉页脚；旧解析读取时找回首行（并与本页正文接段）和脚注（排在本页正文后），去掉误认的页码 1984 和 12，真页眉仍排除，索引 v5；有旧译文时 5 段旧译文全部保留，2 段待翻译，不改写检查点；MinerU 解析不受影响；重复的小字印记和下载声明仍排除，只出现一次的小字行读入为旁注。

## 仍然存在的风险

- 合并补全的页面（`lib/pdf-pages.mjs` 用文字层补 MinerU 缺字页）只保存正文类块，当时被归为页眉页脚的行没有存下来，读取时找不回，只能对这些页重新"用 PDF 自带文字补全缺字页"。
- 只出现一两次的真页眉页脚（例如章首页的特殊页眉、只有一两页的文献）会作为短段留在正文里。
- 页面最上沿、长度不到正文整行八成、以数字开头的正文首行（例如段落最后一行恰好在页顶），新解析仍会当成页眉。读取时如果它不在 3 页以上重复，会被找回。
- MinerU 的 `discarded` 是否藏有正文，仍未用真实资料验证。可以用 `filtered.furniture` 核对。

## 待本机验证

- `D:\classroom-test` 全部测试，以及 `test/text-layer-furniture.test.mjs`、`test/reading-layout.test.mjs`、`test/reading-noise*.test.mjs`。
- 测试副本（4318）里用文字层解析的参考文献：读阅读接口的 `filtered.readmitted`（只输出数字），打开几份有读入块的文献，看新出现的待翻译段落是不是正文首行或脚注，再看页码显示。不点"补译剩余"，除非用户同意。

## 实现记录

- `lib/pdf-text.mjs`：页眉需短于正文整行，底部的编号脚注不当页脚。
- `lib/reading-noise.mjs`：`textLayerReadmit()`；`readingNoise()` 返回 `readmit`、`wrongPrinted` 和 `readmitted` 计数。
- `lib/reading-index.mjs`：索引 v5；读入块改类型、排到本页最后、标 `restored` / `readmitted`；误认的印刷页码置空；`hydrateReading` 用索引单元的类型。
- `lib/reading-paragraphs.mjs`、`lib/reference-study.mjs`：`readmitted` 的块在 v4 下按普通正文拼段。
- `docs/API.md`：`filtered.readmitted`。
