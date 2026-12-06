# 014 · 手机和平板通过 Tailscale 访问（后端与设置页）

- 状态：已验收（2026-12-06 用户在本机用测试副本和真实 tailscale serve 测试通过）
- 实现路径：B（Claude 直接实现，云端）
- 分支：`claude/project-thread-wds667`
- PR：见分支
- 用户批准：2026-12-06（用户在讨论串里选定"先准备 Tailscale 的方案"；方案见项目文件 `remote-access/手机平板远程访问-方案.md`）

## 目标（用户能感到的变化）

在手机和平板上（在家或在外）打开 `https://<电脑名>.<tailnet>.ts.net` 就能用 loop8；资料不公开到互联网。设置里多一页"手机和平板"：步骤说明、一键复制 `tailscale serve` 命令、开关、地址和账号。远程时不能改设置、登录退出账号、删除或清除，这些只能在电脑上做。

## 原因与相关代码

`server.mjs` 只认 Host 为 `127.0.0.1` / `localhost`，Origin 写死 `http://`。Tailscale Serve 把 ts.net 地址的 HTTPS 请求转发到本机端口，并加上 `Tailscale-User-Login`（会删掉客户端伪造的同名头）。

## 范围
- 可以改：`server.mjs`（请求入口、`/api/remote-access`）、新增 `lib/remote-access.mjs`、`web/src/lib/api.ts`、`web/src/components/settings/`（新增 `RemoteAccess.svelte`、`SettingsPage.svelte` 加一页）、`public/next/`（构建）、`docs/API.md`、`docs/STATUS.md`、本卡、新增测试。
- 不能改：`skills/`、`data/`、本卡固定验收测试、与本任务无关的文件。
- 不在本卡：手机界面适配（R3，等方案 A 重设计框架合入后）、外出模式/开机自启（R2）、设备配对（大陆中转用，暂不做）。

## 固定验收测试

`test/remote-access.test.mjs`。（本卡在云端实现时先写了 `lib/remote-access.mjs` 的骨架再写测试，没有在改动前单独运行一次确认失败；测试依赖的模块和接口在 `main` 上不存在，必然失败。）

## 验收标准
1. 远程访问关闭（默认，旧的 `settings.json` 没有 `remoteAccess`）时，行为与以前完全相同：`test/local-access.test.mjs` 不改仍通过。
2. 打开后，只有 Host 为已填地址、`Tailscale-User-Login` 为已填账号的请求被接受；Origin 须为 `https://` 该地址。
3. 带转发头的请求不能冒充本机请求。
4. 远程请求在服务端被拒绝：设置的修改、`/api/remote-access` 的修改、ChatGPT 登录退出、ACP 连接与请求日志、所有删除和清除（含删除计划）。
5. 被拒绝的账号显示在电脑的设置页，可一键允许。
6. 设置保存在 `settings.json` 的 `remoteAccess`，不影响其他设置，重启后仍有效，修改立即生效。
7. 全部测试通过；设置页在浏览器里检查过。

## 风险与注意
- 依赖 Tailscale Serve 转发时保留 ts.net 的 Host 并加 `Tailscale-User-Login`（官方文档写明会加身份头；Host 的保留要在本机实测）。
- 只用 serve，不用 funnel：funnel 的请求不带身份头，会被拒绝。
- 远程时删除课前问题、以后的笔记等也会被拒绝（路径含 `delete`）；R3 做手机界面时再决定哪些小删除可以放开。

## 待本机验证（云端实现时填写）
1. 电脑装 Tailscale，运行 `tailscale serve --bg 4317`，手机用 Tailscale 打开 `https://…ts.net`：设置关闭时显示"只允许本机访问"；填写地址和账号、打开后能正常浏览课程、阅读、课堂；"设置 → 手机和平板"显示"你正在用手机或平板通过 Tailscale 访问"。
2. 在手机上点删除或改设置，显示"…只能在电脑上操作"。
3. 账号先不填时，用手机访问一次，电脑设置页出现"允许这个账号"。
4. 手机上的界面尚未适配（R3），只检查能不能用，不检查好不好看。

## 实现记录
- `lib/remote-access.mjs`：`classifyRequest`（本机 / 允许的远程 / 拒绝）、`remoteRefusal`（远程禁止的操作）、`normalizeRemote`、`validateRemote`。
- `server.mjs`：请求入口改用 `classifyRequest`；远程请求先过 `remoteRefusal`；新增 `GET/POST /api/remote-access`；启动时读一次 `remoteAccess`，保存时更新内存。
- 前端：设置新增"手机和平板"页（`RemoteAccess.svelte`），独立保存，不用底部保存栏；远程打开时只显示说明。
- 测试：`test/remote-access.test.mjs`（6 项，含启动真实服务、重启后保持）。云端全部测试 355 项：354 通过、1 跳过（PowerPoint）。`npm run check` 0 错误，已构建。
- 浏览器检查：测试副本里打开设置页，空地址时打开开关提示"至少填写一个地址和一个账号"，填写后保存成功；用拦截接口的方式看了远程视图。

## 审查意见
### 第 1 轮
- 审查方式：Claude 自查 + 独立审查（`/code-review`，medium）
- 必须修改（已改）：
  1. 删除检查用的是未解码的路径，`/api/concepts/x/%64elete` 能绕过 → 先按路由的方式逐段解码再检查，解码失败直接拒绝。
  2. 任何路径段只要含 `delete`/`clear` 字样就拒绝，会误伤名字里带这些字母的周（如 `Week_Nuclear_…`）→ 只匹配由小写单词和 `-` 组成、其中一个单词是 `delete`/`clear`/`merge` 的动作段。
  3. 帮助文字说"不确定账号时先只填地址、打开开关、用手机访问一次"，但保存要求账号不能为空 → 打开时只要求地址；账号为空时所有手机都被拒绝，被拒绝的账号显示在电脑上。
- 建议（已改）：设置页每 5 秒刷新一次（没有未保存修改时），被拒绝的账号不用重新打开页面就能看到；保存改走 `saveSettings`（与其他设置同一条路径，会校验整份设置）；只把 `Tailscale-User-*` 当作转发标记，`X-Forwarded-For` 不再让本机被拒（有的浏览器扩展会加这个头）；概念的 `merge`（合并会使另一条消失）远程也拒绝。
- 建议（不改，记录）：其他能覆盖内容的操作（恢复旧版本、改材料角色、改名、隐藏概念）远程仍允许，它们可撤销或不丢内容，R3 做手机界面时再统一检查。设置文件的读改写本来就没有加锁（设置编辑器同样如此），两处同时保存极少见，不在本卡处理。
- 先测试后代码：本卡没有在实现前运行固定验收测试确认失败（偏离路径 B 的规定，记录在此）；测试依赖的 `lib/remote-access.mjs` 和 `/api/remote-access` 在 `main` 上不存在，在 `main` 上必然失败。
- 复测：`test/remote-access.test.mjs` 与 `test/local-access.test.mjs` 通过；全部测试 355 项：354 通过、1 跳过；浏览器里走了一遍"只填地址→手机被拒→电脑上出现允许按钮→允许后手机可访问"。
- 结论：通过，开 PR 等用户本机验证。
