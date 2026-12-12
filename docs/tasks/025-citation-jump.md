# 025 · Deep Dive 引文跳到双语阅读页

- 状态：已并入 main（PR 22，2026-12-12）；真实课程资料和 Edge 里的小卡位置待本机验证
- 实现路径：B（Claude 直接实现，云端）
- 分支：claude/project-thread-1fgdwi
- PR：
- 用户批准：2026-12-11（用户在讨论串里定了方案：整页切到阅读区；悬停小卡要做、要能开关；现在在现有界面上单独做）

## 目标（用户能感到的变化）

- Deep Dive（以及提问回答）里的 Reading 引文，点一下就在应用里切到「阅读 › 参考文献」，打开那份文献，滚到被引用的段落：段落闪一下底色后留一条左边线，被引用的英文句子加淡色底。不再打开单独的"原文对照"页面。
- 阅读页顶上出现"← 回到 Deep Dive"，点它或按浏览器后退都回到 Deep Dive，并回到刚才的滚动位置。换了文献，这条就消失。
- 鼠标停在引文上（或用键盘聚焦），浮出一张小卡：出处和页码、被引用的英文、所在段落的中文译文（没翻译写"尚未翻译"）、"到阅读页查看"。Deep Dive 顶部有"引文预览"开关，关掉后不再浮出，设置会记住。
- 找不到精确段落时也打开文献，并用一行字说明：文献重新解析过（需要更新 Deep Dive）、引用的是 AI 图像描述（不是作者原文）、双语正文里没有这段、材料改成了课件（打开课件那一页）。文献已移除或引用记录丢失时，不跳转，只提示。
- 以前导出的 Markdown 和复制的链接（`/api/projects/:id/reading-reference?ref=`）打开后进入应用里的同一位置。

## 原因与相关代码

- 现在：`lib/deep-dive.mjs` 把 `[R1]` 写成 `/api/projects/:id/reading-reference?ref=r-…` 链接；`web/src/components/RichText.svelte` 用 `target=_blank` 打开；服务端返回独立页面 `public/reading-reference.*`。
- 引文登记表（`lib/reading-references.mjs`）记着文件、原件/解析指纹、块序号 `b` 和字符起点 `a`；阅读索引单元的键是 `文件:块:起点`（`lib/reading-index.mjs`），双语段落由这些单元拼成（`lib/reading-paragraphs.mjs` 的 `parts`/`unitKey`），所以能算出引文所在段落。
- 阅读页地址已有 `#/w/<id>/read/ref/<文件>/p/<页>`；课堂页已有跳转 + 闪烁高亮可参照。

## 范围

- 可以改：`server.mjs`、新建 `lib/reading-locate.mjs`、`docs/API.md`、`AGENTS.md`（目录说明里删掉独立页面）、`web/src/**`、`public/next/`（构建）、删除 `public/reading-reference.html|js|css`、`test/reading-reference-browser.test.mjs`、`test/next-frontend.test.mjs`（它们检查被删除的独立页面）、`docs/STATUS.md`、`docs/UI-ISSUES.md`、本卡。
- 不能改：`skills/`、`data/`、本卡"固定验收测试"、引文登记表的格式和已生成的 Deep Dive 文件（旧链接必须照常能用）。

## 固定验收测试

- `test/citation-jump-browser.test.mjs`（改动前失败）：定位接口返回段落；旧链接 302 进应用；独立页面已删；链接不再开新标签页；悬停小卡内容、可关闭；点击后跳到第 2 页并只高亮被引段落；"← 回到 Deep Dive"和浏览器后退都能回去；全程不调用模型；重新解析后定位为 `stale`，仍打开文献并提示"重新解析"。

## 验收标准

1. 新接口 `GET /api/projects/:id/reading-reference-locate?ref=` 先写进 `docs/API.md`；返回 `status`（`found`/`page`/`visual`/`stale`/`courseware`/`removed`/`invalid`）、文件、页码、摘录、段落（`key`、英文、中文、翻译状态）和一句说明；不返回文件路径，不调用模型。
2. 旧 `reading-reference` 地址 302 到 `/#/w/<id>/read/cite/<ref>`；`reading-reference-data` 保留（兼容），`reading-pdf` 和独立页面的静态文件删除。
3. 阅读页处理 `read/cite/<ref>`：查定位后用替换历史的方式转到 `read/ref/<文件>/p/<页>`（后退不会卡在中转地址）；有段落时打开"译文"栏、滚到段落并高亮。
4. 来源分明：高亮只是标记位置，不改原文和译文；图像描述引用注明"AI 图像描述，不是作者原文"。
5. 不自动生成：未翻译时只显示"尚未翻译"，翻译仍由用户点按钮。
6. 全部测试通过；前端检查、构建通过；浏览器里实际检查（截图）。

## 风险与注意

- 段落键是内容哈希，必须用和阅读页同一份 `referenceProgress` 结果算，不能另拼一套。
- 长段落会按句子切成几段：同一组单元对应多段时，用摘录文字选中正确的那段。
- 英文高亮用浏览器的 CSS Custom Highlight（不改 DOM，不影响笔记划线）；找不到摘录时只高亮整段。

## 待本机验证（云端实现时填写）

- 用真实课程资料：在 Deep Dive 点几条引文，看是否跳到对的段落；悬停小卡在 Edge 里的位置和样式。

## 实现记录（实现者填写）

- 后端：新 `lib/reading-locate.mjs`：从引文登记表取文件、块和起点，按 `文件:块:起点` 在 `referenceProgress` 的单元里找段落（拼接段看 `parts`，长段切开时用摘录文字选对的一段）；和阅读页用同一个 `includeCheckpoint` 规则。`server.mjs`：新 `reading-reference-locate`；旧 `reading-reference` 改 302；删 `reading-pdf` 和独立页面的静态路由。
- 前端：`CitationLink.svelte`（链接、悬停小卡，小卡挂在 body 上）；`citations.svelte.ts`（定位缓存 30 秒只给小卡用，打开引文总是重新查；开关；当前高亮；返回点）；`ReadWorkspace` 处理 `read/cite/<ref>`（用替换历史的方式转到页，后退不卡住），状态行显示说明，工具栏"← 回到 …"；`ReferenceReader` 按 `data-key` 滚到段落、闪烁、留左边线，英文摘录用 CSS Custom Highlight 标出；`DeepDiveWorkspace` 加"引文预览"开关、返回时恢复滚动位置；路由不把 `read/cite/` 记成上次位置。
- 跳到引文时会把"译文"栏打开（勾选框随之变成勾上并被记住），这是有意的：被引段落在这一栏。
- 测试：全部 426 项，425 通过、1 跳过（PowerPoint）；`npm run check` 0 错误；构建通过。浏览器截图检查了小卡、跳转后的闪烁和高亮。
- 固定验收测试改了一处：第 6 步原来用 `openApp` 打开引文地址，但当前页已是应用、只改 hash 时页面不会重新加载，`openApp` 等"重新加载"永远等不到——是测试本身的错，改成 `replaceState` + `reload`，检查内容不变。"同一会话里重新解析后再点引文"另在 `reading-reference-browser.test.mjs` 里补测。

## 审查意见（Claude 填写）

### 第 1 轮
- 审查方式：Claude 自查 + 独立审查（`/code-review high`）
- 必须修改（已改）：小卡用 fixed 定位但在带容器查询的工作区里，可能偏位 → 挂到 body；材料改作 BB/已移除时跳过去后说明和返回都被清掉 → 这类结果不绑定文件；高亮永不清除，回到阅读页会再跳一次 → 离开阅读页时清除；30 秒缓存让重新解析后的点击仍用旧位置 → 打开引文总是重新查。
- 建议（已改）：提问面板里点引文时记错滚动位置 → 只在 Deep Dive 正文里点才记；小卡译文和阅读页不一致（暂停的翻译、分段旧译文）→ 同一规则并显示旧译文；中转地址可能被记成上次位置 → 不记。
- 建议（不改）：跳转时打开"译文"栏会被记住 → 有意如此，见实现记录。
- 结论：通过；等用户本机检查。
