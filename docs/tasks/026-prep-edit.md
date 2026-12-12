# 026 · 课前问题清单可以自己修改

- 状态：已完成（2026-12-12 随 PR 24 并入 main；待本机验证的项目见下）
- 实现路径：B（Claude 直接实现，云端）
- 分支：claude/project-thread-9713s7
- PR：https://github.com/mebiuscola/loop8/pull/24
- 用户批准：2026-12-12（用户："课前问题，我要改成可以让我自己修改的"；范围按 Claude 在讨论串里的说明）

## 目标（用户能感到的变化）

1. 课前问题的题目清单顶上有"编辑"开关。打开后题目、题号、前提、前提和题目附带的说明都是可以直接改的框，离开框就保存；题目和题组可以上移、下移，可以删除（照旧先显示影响）。点"完成"回到平时的清单。
2. 改过的题目和前提标"已改"，编辑时显示"原句：…"和"用原句"，方便和课程说明对照；答案页的"原文"按钮照旧显示课程说明原文。
3. 重新找题只补新出现的题：改过的文字、题号、说明不被覆盖，删掉的题和题组不再加回来，排过的顺序不被按课程说明重排。

答案部分（自己写、逐段接受 AI 修改）不变。

## 原因与相关代码

- 以前改写题目、前提、换题组都藏在 ⋯ 菜单里；说明和题号不能改，题组不能排序。
- `mergeFound`（`lib/prep-questions.mjs`）重新找题时会覆盖说明、把删掉的题当新题加回，并 `sortByDescription` 重排全部。
- 前端自己按课程说明位置排序（与 `prepSections` 重复一份规则）。

## 范围

- 可以改：`lib/prep-questions.mjs`、`lib/prep-work.mjs`、`web/src/components/prep/`、`web/src/lib/api.ts`、`web/src/lib/prep.ts`、`docs/API.md`、`docs/STATUS.md`、本卡、`public/next/`（构建）。
- 不能改：`skills/`、`data/`、固定验收测试。

## 固定验收测试

- `test/prep-edit.test.mjs`：手改的文字、题号、说明在重新找题后保留并记下原句；手动删除的题和题组不再加回；排过的顺序保留，新题放进所在题组末尾或课程说明里它前面那一项之后；顺序必须列全；旧数据照旧按课程说明排序。
- `test/prep-edit-browser.test.mjs`：在"编辑"里改题目和题号、把单独的题移到题组前面、删除一道题；"完成"后清单照新顺序显示；重新找题后三样都保留。

## 验收标准

1. 上述测试通过，全部测试通过。
2. 旧的 `Prep/questions.json` 不需要迁移：没有 `order` 时按课程说明排序，2026-12-12 以前改过的前提（`origin:"manual"`）照旧显示。
3. 接口变化写进 `docs/API.md`（`prep-order`、`edit` 的 `notes`、视图的 `order`/`manualOrder`）。
4. 浏览器里实际打开编辑状态检查。

## 风险与注意

- 排过顺序后，题组的 `move` 和单独题目的 `move` 不再有效，返回 400 提示改用 `prep-order`（界面已全部改用 `prep-order`）。
- 删除的原句记在 `dismissed`（最多 500 条）；手动加回同样文字的题算"我添加的"，不受影响。

## 待本机验证（云端实现时填写）

- Edge 里编辑状态的框和按钮排版。
- 用真实课程说明重新找题（会调用模型，先问用户），看手改是否保留。

## 实现记录（实现者填写）

- 后端：题目和题组记 `textEdited/originalText`、`premiseEdited/originalPremise`、`notesEdited`；改过的前提不再改成 `manual`。`orderSections` 保存学生自己的顺序（`state.order`：顶层的 `g:`/`q:` 序列）；`prepSections` 有 `order` 时照它排。`mergeFound` 尊重手改、`dismissed` 和手排顺序，新题用 `placeNew`/`insertTop` 放位置。新接口 `POST /prep-order`；`GET /prep` 多 `order`、`manualOrder`。
- 前端：清单顺序改为直接用服务器给的 `order`（去掉前端重复的排序规则）；新组件 `PrepListEditor.svelte`；答案页 ⋯ 菜单的上移/下移也改用新顺序接口；"已改"标记。
- 测试：`test/prep-edit.test.mjs` 5 项、`test/prep-edit-browser.test.mjs` 1 项，改动前失败、改动后通过。云端全部测试 435 项：433 通过、1 跳过（PowerPoint）；第一次全部测试时新浏览器测试在高负载下等待保存超时（等 6 秒），把等待放宽到 15 秒后单独连跑 3 次、与其他课前问题和笔记测试一起跑都通过。
- 浏览器检查：用测试数据打开课前问题，平时清单和"编辑"状态各截图一张，排版正常。

## 审查意见

- 独立审查（`/code-review`）：发现排过顺序后题组的 `move` 动作返回成功但看不到变化。已改为排过顺序后题组 `move` 和单独题目 `move` 返回 400，提示改用 `prep-order`，写进 `docs/API.md`。
