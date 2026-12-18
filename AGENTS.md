# PolyAsk · AI 众答

PolyAsk 是 Electron 桌面应用：同一问题群发九站并排比较。**切档可报错，群发不能断。** 仅发五个未签名 Desktop 包；Chrome 扩展已停维并删除（tag `archive/extension-v0.25.1`）。

<!-- 核对：2026-12-18 · desktop/package.json v1.38.1；发版前重核。上限 11 KiB，新增先精简或外迁 docs/。 -->

## 按任务读取专题文档

| 你要做的事 | 先读 |
| --- | --- |
| 动 `desktop/src/site-runtime/`：注入/提交/切档/汇总、站点、图片、改版 | `docs/adapters.md`（契约、站点卡、图片限额、改版剧本） |
| 动 `desktop/src/{main,preload,renderer}/`：视图、IPC、预算、错误码、数据同步、安全、布局 | `docs/desktop.md`（进程边界、预算表、错误码全表、数据边界） |
| 升级 Electron、原生生命周期、跨层 UI 与多 `WebContentsView` 同步/性能 | `.agents/skills/polyask-electron/SKILL.md`（含按需 `*.check.ts` 映射） |
| 写回归测试、Desktop 开发态真机复现、负向对拍 | `desktop/AGENTS.md` + `docs/verify.md` |
| 发版/tag、改用户文案或三语词条、Release 正文 | `docs/release.md`（含 i18n 落点表） |
| 动 Drive OAuth 客户端、凭据注入 | `docs/desktop-oauth-security.md` |

**冲突以本文硬约束为准**，同步修正文档。站点 DOM/时序写 `docs/adapters.md`，工具与环境写 `docs/verify.md`。

## 硬约束

- **提交不确定 ≠ 可以重发**：超时、无回包、`submit_unconfirmed` 一律交给用户手动 retry。**仅**实现了只读 `adapter.submitted(text)` 的站（现仅 Kimi）且 `wasSubmitted` 回 `supported:true, ok:false` 确认「末条用户消息非本次内容」时才允许自动重发一次；由 `broadcast.ts` 的 `POLYASK_KIMI_RESUBMIT` 门控（**默认 `false`，F067 两条真机硬用例通过前禁开**）。回包形状异常按不支持处理（`normalizeSubmitted` fail-closed）；无 `submitted()` 的站严禁自动重发。
- **删除一律 tombstone**：写 `deletedAt` + 入 outbox，禁物理删（含清空历史/结果库）。草稿墓碑仅在超 30 天且全部已知 fragment 均无该活草稿后回收（`draft-retention.ts`，见 `docs/desktop.md`），其余实体禁照搬。**唯一例外「重置全部本机数据」**：先断 Drive，再物理清库并保留 `deviceId`（防重连后新墓碑覆盖云端）；不删 Drive 数据，要改先改承诺文案。
- **实测阈值留 ≥20% 余量**：`findComposer` 高度用 `>=16` 不用 `>=20`（标称 20px 缩放实测 19.999998px）。
- **`deadline` 绝对时间戳全链路透传**：`shell-ipc.ts` 群发入口 → `run-broadcast.ts`（含准备，44s / 带图 90s）→ `broadcast.ts` → `site-command-channel.ts` → `preload/site.ts` → site-runtime `submitPrompt` → `adapter.submit`/`attach` → `confirmSubmitted`。**循环与 ≥1s 固定等待一律夹取** `Math.min(x, Math.max(0, deadline - Date.now()))`；仅豁免 ≤500ms 渲染跟进（禁叠成秒级）与提交后 1.5s 只读确认窗。切档 `think`/`fast` 同收绝对 deadline（群发取总截止与 10s 较早者），超时仅收菜单。
- **群发预算单真源**：`main/broadcast.ts` 纯文字 44s / 带图 90s 常量；普通群发按请求选，`window-data-services.ts` 辅助综合固定取纯文字预算。改值同步 `docs/desktop.md` 预算表。
- **只产 `code`，不产用户文案**：site-runtime / preload / 主进程返错误码，渲染层翻译；轮询只认 `r.code`，**绝不正则匹配文案**。新增可见码落三处：`shared/protocol.ts`（`SITE_CODES`）、`shared/status-copy.ts`（`STATUS_COPY_KEY`，漏映射 typecheck 红）、`shared/copy.ts` 三语，由 `desktop/test/status-copy-coverage.test.ts` 双向对账；IPC 裸码经 `shared/ipc-error.ts` 剥 Electron 前缀。
- **`diagnose()` 检查必带 `kind`**（`reach`/`control`/`tier`/`probe`/`capture`）：仅 **`tier`、`capture` 之外**红项影响可用性（`shared/site-health.ts` `isAdvisoryCheck`）；漏标按 `control` 误报。`state()` 为偏函数，合法非预设档位返 null 非故障；`capture` 仅在会话路由查第 ① 级定位，红了仍可群发。示例见 `docs/adapters.md`，回归在 `diag-runtime.test.js`。
- **适配器协议**：每站必含 `{think, fast, state, diagnose}`，其余钩子可选（缺省静默降级）。`state`/`selection`/`diagnose`/`answer`/`submitted` **只读同步、禁开菜单**。`return false` 落回 core 通用链；`throw` 表通用链不安全，core 直接失败**不回退**。映射见 `docs/adapters.md`。
- **切档控件缺失一律 `throw`，禁静默 `return`**（防 `runMode` 误报已切到）。仅 4 处写死例外（DeepSeek 首屏 radio、Gemini 两处、千问已确认日常页无模型入口）；加例外先读 `docs/adapters.md` 清单。
- **站点 UI 三规则**（反例见 `docs/adapters.md`）：① 控件常沉二级菜单，按「顶层 → 展子菜单 → 再找」；② 同 role 列表须验语义，防最高档误点末位；③ **每个菜单动作自行 `escMenus()` 收尾**。
- **群发取消（epoch）**：新长流程每个 `await` 后须核对 `broadcast.ts` 的 `epoch`（防取消后仍打字）；`AbortSignal` 不替代。
- **站点视图内禁产可见反馈**：site-runtime `toast` 为 no-op；切档结果走外壳状态通道与 `feedback-provider.tsx` / `bootstrap-state.tsx` 两处 sr-only `aria-live`（读屏唯一进度通道，禁删）。
- **脱敏报障红线**：`Alt+H`「复制诊断报告」（`shared/site-report.ts`）与单站「导出脱敏快照」（双重隐私门禁，见 `docs/desktop.md`）是仅有的对外报障出口；**严禁含对话、完整网址、账号、主机端口、路径、Cookie、token 或消息 key**。
- **界面验收三关**（详 `docs/verify.md`）：① 动工前两句话向用户确认入口位置与视觉风格；② 禁用浏览器裸控件，沿用设计令牌与验证夹具，原生自查明暗、150%/200% 缩放、`960×680` 最小窗及空态/报错实拍；③ 交付附关键实拍图并刷新隔离【Windows 试玩版】。
- **新增持久化键四处同登**：SQLite（`main/*-repository.ts`）、同步投影（`sync-repository.ts`）、本机重置（`database.ts` `resetLocalData`）、线格式 fixture（`desktop/test/fixtures/` 只增不改），漏登会静默失效。
- **改图片限额**：落点以 `scripts/test-image-limits.js` 与 `docs/adapters.md`「图片载荷」为准，禁凭记忆。
- **加站点 / 新开分卷**：按 `docs/adapters.md` 同改 `main/sites.ts`、分卷键、`preload/site.ts` require 顺序与 issue 模板站点下拉（`scripts/test-site-selection.js`、`desktop/scripts/desktop-shared-runtime.test.js` 守卫）。
- **行数门禁**：`.js` ≤300 行；`docs/verify.md` ≤300 行；`desktop/src` 的 `.ts/.tsx` ≤400 行（由 `scripts/verify.sh` 统一检查，仅豁免 `shared/copy.ts`）。超限按职责拆分，禁压行或删注释续命。
- **真机只读巡检铁律（本机全绿 ≠ 用户可用）**：适配器/切档/发送改动须重启 `cd desktop && npm start` 用生产 `__AMS` 验证；**日常仅跑零打扰只读与菜单恢复巡检，未经当轮明确授权严禁向真实站点发问或传图**。不复现先按 `docs/verify.md` 四问定层。
- **已发 tag 禁覆盖**（改内容必升版）：推 `v*` tag 前先跑 Release workflow `dry_run`。版本真源为 `desktop/package.json`；Release 注入 `POLYASK_GOOGLE_DESKTOP_CLIENT_ID`，缺 `resources/oauth.json` 拒发；五包未签名、无自动更新。
- **`desktop/` 构建与测试自包含**（preload 仅 require `desktop/` 内文件，干净 clone `npm ci && npm test` 全绿）；tag、CHANGELOG、发版与跨端测试留根，已**否决**扁平到根。

## 命令

```bash
bash scripts/verify.sh               # 仓库卫生、行数、版本/锚点、OAuth 与跨端测试
cd desktop && npm test               # 受限入口：断言检查、tsc、串行测试；verify.sh 不跑它
cd desktop && npm run typecheck      # 独立快速类型检查（npm test 首步已含 tsc）
cd desktop && npm run package && xvfb-run -a npm run smoke -- --skip-package --offline # preload 与九站视图
bash scripts/prepare-release.sh auto # 晋升 CHANGELOG、同步 package/lock；不 commit
bash scripts/release.sh --publish    # 推 tag 发布五包；--build-only 仅校验与提取正文
```

## 架构入口

- **主进程**：`desktop/src/main/index.ts` → `view-manager.ts`（视图）、`run-broadcast.ts`（群发准备及回执）→ `broadcast.ts`（逐站派发）、`shell-ipc.ts` + `sync-ipc.ts` / `site-health-ipc.ts` / `data-admin-ipc.ts` / `proxy-ipc.ts` / `auto-backup-ipc.ts`（IPC，全部过 `trustedShell`）。
- **站点适配**：`desktop/src/site-runtime/`（core/tier、selection-match、send/upload；单站按站名分卷，adapters-cn 为 DeepSeek/豆包，adapters-cn2 为 Kimi/智谱）；按 `preload/site.ts` 顺序注入 classic script/`__AMS`，`shared/locale.ts` 解析语言后 `setLang`。
- **数据与同步**：`main/database.ts`（SQLite）、`*-repository.ts`、`sync-engine.ts` / `sync-pull.ts` / `drive-client.ts`（Drive appdata）；schema 1–7（提问4/原图5/观测及多依据6/星标7；草稿1/2）见 `docs/desktop.md` 与 `desktop/test/fixtures/`；管理/备份v6在 `data-admin-service.ts` / `backup-service.ts`；代理在 `proxy-runtime.ts`（唯一写入口 `proxy-preference-store.ts`，边界见 `docs/desktop.md` §13）。
- **渲染层**：`desktop/src/renderer/`，所有 IPC 只经 `shell-api.ts` 的 `shell`（测试用 `setShellApi` 注入桩）。
- **共享契约**：`desktop/src/shared/`（protocol、copy、locale、site-report、ipc-error）。

## Git

- 提交用 `git-commit` skill（Conventional Commits，可带 AI 署名 trailer）；统一用内联身份 `pine2D <569091+pine2D@users.noreply.github.com>`，禁用个人邮箱。
- 持续维护 `CHANGELOG.md` 的「未发布」段，所有用户可感知变更都要记。发版流程见 `docs/release.md`。
- `docs/` 默认忽略，公开契约须登记 `.gitignore` 白名单及 `docs/README.md`；设计/实施记录仅本地保存。入库文档不得引用未入库文件；`verify.sh` 按 `git ls-files` 检查。
