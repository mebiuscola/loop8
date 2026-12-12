# 卡 032：统一字体与视觉收拾（公共部分）

- 状态：已完成（2026-12-12 随 PR 25 并入 main）

实现路径：B（云端 Claude）

## 目标
用户看过第 1–4 步后说"字体不统一、看着不舒服，要像正规科技公司"。按视觉评估（20 条）和用户决定（2026-12-12）收拾公共样式：
- 全站统一一种宋体：打包思源宋体（Noto Serif SC，OFL 1.1，`@fontsource-variable/noto-serif-sc`），用字重分层级；不从网络加载。
- 近白微暖底、白卡、一种线色；淡紫是唯一强调色，去掉琥珀色倒计时和橙色文字。
- 最小字号 13px；按钮、胶囊、标签、表单控件统一高度和圆角。
- 去装饰：还书章、①②③、等宽 W8、"文芸部室"；"借阅卡"改"最近阅读"；本周页圆环改成横向三段进度条。

## 范围
`web/src/styles/`、`web/src/main.ts`、`web/package.json`、几个组件的样式（Sidebar、TopBar、HomePage、CoursePage、OverviewWorkspace、AskPanel、DeepDiveWorkspace 的"参考我的笔记"）、`test/theme-tokens.test.mjs`。不改页面结构和操作。

## 固定验收测试
`test/theme-tokens.test.mjs`：新配色、`--font-ui/--font-display/--font-reading` 都是同一宋体、字体由 main.ts 打包引入、字号不小于 13px、高亮色不是琥珀。

## 验收标准
- 全部测试通过；前端检查、构建通过。
- 截图：首页、课程页、本周页、课前问题、设置、提问面板（`/mnt/project-files/redesign/serif/`）。
- 待本机验证：Windows/Edge 下宋体渲染效果和首屏字体加载速度。

## 实现记录
- 字体约 6.4MB，按 unicode-range 切成 101 个 woff2，浏览器只下载页面用到的那几片；服务器已按 `font/woff2` 提供。
- "未归类"默认折叠曾试过，影响太多已有操作，撤回，保持展开。
- 全部测试 436 项：435 通过、1 跳过（PowerPoint）。

## 审查意见
- /code-review（low）：没有运行时问题；Sidebar 里一条注释与代码不符（"未归类"默认折叠已撤回），已删。
