# 当前能力验收表与入口

核对日期：2026-12-18。八站档位巡检、ChatGPT 中英文切档、拖拽修复与 Electron 44.12.1 升级实测见 [H18]，此前 ChatGPT 两套菜单见 [H16]、Gemini/元宝/千问见 [H17]。当前源码版本 **1.38.1**。本版实测见[1.38.1 验收](#2026-12-18-chatgpt-与-gemini-档位验收)。此前八站档位与 Electron 升级见[1.38.0 验收](#2026-12-04-八站档位更新与-electron-44121-验收)。提问框、深色字段和底栏的实测见[1.37.2 界面验收](#2026-11-24-提问框和底栏验收)。Gemini Chat/Task 切档与三语文案精修见[1.37.1 验收](#2026-11-22-gemini-切档与三语文案验收)；主题切换与阅读布局见[七款内置主题验收](#2026-11-21-七款内置主题验收)。Mac OS 9 Platinum 工作台界面改版、跨视图立体菜单、提问框同帧收展、多图层像素「Ask」图标及代码简化见[1.36.0 验收](#2026-11-19-platinum-工作台界面改版与代码简化验收)；维护体系收口、隔离试玩版、升级前自动保护快照与单站脱敏快照导出见[1.35.0 验收](#2026-11-15-维护体系试玩隔离与自动保护快照验收)；九站自定义模型档位及冷启动修复见[档位验收](verify-history.md#2026-11-10-九站自定义模型档位)；Gemini 新版单选菜单与 Carbon 预设修复见 [H15]；四阶段界面升级、双站对决布局与同屏证据槽见[1.34.0 验收](#2026-11-13-界面升级与双站对决验收)；独立“模型与档位”设置、“准备任务”及同类表单改进见[1.33.1 验收](#2026-11-11-表单收口与-windows-验收)、[设置交互验收](#2026-11-10-模型与档位设置交互)与[任务准备验收](#2026-11-10-准备任务界面)；此前修复及历史验收按各段注明的提交判读。本文是证据索引，发布状态以 [GitHub Releases](https://github.com/pine2D/polyask/releases) 为准；它不代表九站实时服务状态，站点代码和菜单可随时变化。九站名单以 `desktop/src/main/sites.ts` 为准，适配行为见[适配器契约](adapters.md)。

## 判读方式

2026-11-12 补验：Gemini 新菜单修复（`51a3d41`）已纳入 1.34.0；内置 Argon 两档、Carbon 自定义强度及设置 IPC 的真实证据见 [H15]。其余能力与平台仍按原日期判读。

| 标记 | 可以证明什么 | 不能据此推导什么 |
| --- | --- | --- |
| 历史实测 | 指定日期、构建和目标站点的实际开发态/平台结果 | 本轮、现版其它菜单、其它账号或全平台通过 |
| 离线回放 | 生产模块在合成状态机、脱敏 DOM 或模拟网络下的行为 | 真实点击/按键、服务端路由、真实 Drive 或账号可用 |
| 原生合成 | Electron 生产组件在隔离档案、合成页面/数据下的行为 | 真实站点、物理输入法/读屏、其它操作系统或安装体验 |
| 本轮真实验证 | 本轮实际执行且注明版本、平台、站点、用例的结果 | 未执行的能力与环境 |
| 待验证 / 受阻 | 缺少目标环境，或该轮未通过、未确认、页面未就绪 | 产品必然故障；也不能用更早的通过覆盖此状态 |

页面可用指页面、输入框及必要 control 的现场证据；不要求 `tier`、`capture` 全绿。切档指生产 `__AMS` 的当次确认，不等于关闭菜单后一定有可读 `state()`。文字/图片列指实际提交，生成列另核对生成信号和完成判定；提交、生成完成与回答归属/采集是三项独立结果。网页上的模型名称仅为观测，不是服务端模型路由证明。

## 九站六类能力

以下为**已记录证据索引**，Work Default 按菜单版本标明真机或离线回放，本轮没有重新发送或上传。日期均为 2026 年；证据编号链接到下一节的仓库记录。表中较新的失败/未就绪保留，旧成功仅作历史。当前源码为 1.38.1，各项实测的日期和构建见对应记录。

| 站点 / 页面形态 | 页面可用 | 快速 / 思考切档 | 文字提交 | 图片提交 | 生成与完成 | 归属 / 采集 |
| --- | --- | --- | --- | --- | --- | --- |
| Claude | 11-10 就绪 [H13] | 11-10 Fable 5.2 Extra/Max、Opus 5.5 Max 精确组合及恢复 [H13]；默认档位同日另验 | 10-22 同会话追问 submitted [H5] | 10-22 带图首问 submitted [H5] | 10-22 两轮 complete [H5] | 10-22 两轮记录为 complete，未记录独立正文对拍 [H5]；10-06 Windows 三轮独立正文对拍 [H8] |
| ChatGPT · 普通 Chat | 12-04 就绪 [H18] | 12-04 6.2 Instant↔6 Pro（含 GPT-5.6 项，Linux `zh-CN` + Windows 试玩版）[H18]；11-18 英文见 [H16] | 10-22 文字→图片→文字均 submitted [H5] | 10-22 单图 submitted [H5]；10-21 四图仅上传/同批复用 [H6] | 10-22 三轮 complete [H5] | 10-22 临时气泡修复后完整副本 [H5]；10-06 Windows 三轮对拍 [H8] |
| ChatGPT · Work Default 六格 | 12-17 就绪 | 12-17 [新六格读取与恢复](#2026-12-18-chatgpt-与-gemini-档位验收)。12-04 中文「默认」GPT-6.2 Sol 轻度↔GPT-6.2 Astra 极高（Linux `zh-CN` + Windows 试玩版）[H18]；11-18 英文见 [H16]；早期目录 11-03 离线回放 [H3] | 待该形态真实验证 | 待该形态真实验证 | 待该形态真实验证 | 待该形态真实验证 |
| Gemini | 12-17 菜单巡检就绪 | 12-17 [同一菜单切页与恢复](#2026-12-18-chatgpt-与-gemini-档位验收)。12-04 菜单恢复巡检通过 [H18]；11-21 Chat Neon Low / Carbon High 与 Task 切档见[1.37.1 验收](#2026-11-22-gemini-切档与三语文案验收) | 10-22 同会话追问 submitted [H5] | 10-22 带图首问 submitted [H5]；10-27 新媒体入口仅上传就绪并移除 [H7] | 10-22 两轮 complete [H5]，不是新 Neon/Carbon 发送验证 | 10-22 两轮记录为 complete，未记录独立正文对拍 [H5] |
| DeepSeek | 12-04 菜单巡检就绪 [H18] | 12-04 只读巡检通过 [H18]；11-03 顶部两档及重复确认 [H2] | 10-06 Windows 三轮 submitted [H8]；10-22 登录受阻，后续切档未补发送 [H5]/[H2] | 09-22 四图成功 [H9]；10-22 登录受阻 [H5] | 10-06 Windows 三轮 complete [H8]；未补当前登录后生成 | 10-06 Windows 三轮 sealed、独立正文对拍 [H8]；更长虚拟列表仍有边界 |
| 豆包 | 12-04 菜单巡检就绪 [H18] | 12-04 只读与闭合态巡检通过 [H18]；11-02/03 确认见 [H1]/[H2] | 10-22 最终 B7 submitted [H5] | 10-22 最终 B6 submitted [H5] | 10-22 B6/B7 complete [H5] | 10-22 B6/B7 记录为 complete，未记录独立正文对拍 [H5]；10-06 Windows 三轮对拍 [H8] |
| 千问 | 12-04 菜单巡检就绪 [H18] | 12-04 只读与开关巡检通过 [H18]；11-18 Qwen-快速往返见 [H17]；无模型入口布局见 [H10] | 10-22 同会话追问 submitted [H5] | 10-22 带图首问 submitted [H5] | 10-22 两轮 complete [H5] | 10-22 两轮记录为 complete，未记录独立正文对拍 [H5]；无入口模式不当作模型选择证据 |
| Kimi | 12-04 菜单巡检就绪 [H18]；不证明上传认证恢复 | 12-04 K3.1 Pro 菜单恢复通过 [H18]；10-24/11-03 切档见 [H11]/[H2] | 09-21 历史成功 [H12]；10-22 纯文字未确认，不重发 [H5] | 09-22 四图成功 [H9]；10-22 上传明确失败 attachment_failed、未点击发送 [H5] | 09-21 历史正文已生成，完成状态未知 [H12]；10-22 未验通过 | 09-21 首屏/思考/图片副本历史成功 [H12]；10-22 不计成功 [H5] |
| 元宝 | 12-04 菜单巡检就绪 [H18] | 12-04 菜单恢复巡检通过 [H18]；11-18 Hy4/Hy3 往返见 [H17] | 10-22 同会话追问 submitted [H5] | 10-22 带图首问 submitted [H5] | 10-22 两轮 complete [H5] | 10-22 两轮记录为 complete，未记录独立正文对拍 [H5]；不扩展到 A/B 多回答选择的所有形态 |
| 智谱 | 12-04 菜单巡检就绪 [H18] | 12-04 新版弹层巡检与恢复通过 [H18]；11-02 往返见 [H1] | 10-22 同会话追问 submitted [H5] | 10-22 带图首问 submitted [H5] | 10-22 两轮 complete [H5] | 10-22 两轮记录为 complete，未记录独立正文对拍 [H5] |

11-10 九站新增的精确自定义档位与限制统一见 [H14]，只更新菜单选择能力，不替代上述提交、生成和采集证据。

图片当前产品上限为 4 张 PNG/JPEG、单批 ≤10 MiB，见[图片载荷与限制对账](adapters.md#图片载荷desktopsrcsite-runtimeuploadjs)；历史单图成功不代表四图或所有大小都通过。提交未确认一律交用户 retry；Kimi 自动重发开关保持关闭，不能为补表而自动重发。

## 历史证据目录

版本列只写仓库明确记录的版本；日期段未标版本时保留“未标”，不由当前版本倒填。以下是已经入库的汇总记录，不依赖本地实施计划、临时截图、真实会话或账号日志。

| 编号 | 日期 / 构建范围 | 环境与证据类型 | 仓库入口与范围 |
| --- | --- | --- | --- |
| H1 | 11-02 / 1.28.3 验收 | Linux/WSL、Electron 44.9.3、真实站点 | [九站档位排查与修复](verify-history.md#2026-11-02-九站档位排查与修复验收)：27 次切档，保留原档位/输入；未发文字或图片 |
| H2 | 11-03 / 1.29.0 验收 | Linux/WSL、真实站点 | [顶部档位立即切换](verify-history.md#2026-11-03-顶部档位立即切换验收)：8 站 24 次确认，智谱未就绪，未发送 |
| H3 | 11-03 / 1.31.0 所含修复 | Default 为脱敏结构离线回放；旧菜单为 Linux/WSL 真实切档 | [Default 六档兼容](verify-history.md#2026-11-03-chatgpt-default-六档兼容)：新旧形态分开，真实 Default 待验 |
| H4 | 11-03 / 1.29.0 验收 | Linux/WSL、真实 Gemini | [Argon Low/High 映射](verify-history.md#2026-11-03-gemini-argon-lowhigh-映射验收)：四轮切档，未发送/上传 |
| H5 | 10-22 / 日期段未标版本 | Linux/WSL、真实站点、重启最终构建 | [图片、消息归属与跨站发送复查](verify-history.md#2026-10-22-图片消息归属与跨站发送复查)：七站图文成功；Kimi 受阻、DeepSeek 未登录 |
| H6 | 10-21 / Linux 修复构建未标版本；报障为 Windows 1.23.1 | Linux/WSL、真实 ChatGPT | [图片入口修复](verify-history.md#2026-10-21-chatgpt-图片入口修复)：四图上传与复用；未提交，Windows 中文待复核 |
| H7 | 10-27 / 日期段未标版本 | Linux/WSL、真实 Gemini 英文页面 | [图片与切档复验](verify-history.md#2026-10-27-gemini-图片与切档复验)：媒体入口上传就绪、仅移除测试附件；不含完整带图提交 |
| H8 | 10-06 / 1.12.0 最终修复构建 | Windows 独立 TestLab、Electron 44.5.0、真实四站 | [四站同会话连续追问](verify-history.md#2026-10-06-历史采集修复四站同会话连续追问)：Claude/ChatGPT/豆包/DeepSeek 各三轮独立正文对拍；非当前 Windows 版本验收 |
| H9 | 09-22 / 日期段未标版本 | Linux 开发态、真实九站 | [带图发送与历史回归](verify-history.md#带图发送与历史回归2026-09-22)：九站四张 128×128 合成图，完成状态未知；模拟 Drive 不算真实双设备 |
| H10 | 09-29 / 日期段未标版本 | Linux 开发态、真实千问/ChatGPT | [自适应切档验收](verify-history.md#2026-09-29-自适应切档验收)：千问 467px/267px；不等于另一台 Windows 原因已定位 |
| H11 | 10-24 / 升级前 Electron 44.8.0 | Linux 开发态、真实 Kimi | [K3.1 Pro 复核](verify-history.md#2026-10-24-kimi-k31-pro-与发布提醒复核)：仅切档，无发送或认证/回答链路验收 |
| H12 | 09-21 / 日期段未标版本 | Linux 开发态、真实站点合成问题 | [登录站点验收](verify-history.md#2026-09-21-登录站点合成验收)、[追加验收](verify-history.md#2026-09-21-追加自动验收)：历史副本与否定边界；当时复制登录分区的方法不作为当前操作授权，现按[档案保护规则](verify.md#真机环境desktop-开发态)执行 |
| H13 | 11-10 / 1.32.0 上的未发布功能 | Linux/WSL、重启开发态、真实 Claude | [自定义模型档位](verify-history.md#2026-11-10-claude-自定义模型档位)：生产 IPC 发现、三组合精确验证与切档、恢复原状态；未发送或写入测试预设。[默认档位](verify-history.md#2026-11-10-claude-fable-52-思考档)另验 |
| H14 | 11-10 / 1.32.0 上的未发布功能 | Linux/WSL、重启开发态、真实九站；原生设置为隔离合成 | [九站自定义档位](verify-history.md#2026-11-10-九站自定义模型档位)：按站独立预设、网页选项读取、有效组合验证/切换/恢复；Kimi 跨模型与千问不支持组合明确拒绝。Default 未遇到，未发送或上传 |
| H15 | 11-12 / 1.34.0 所含修复 | Linux/WSL、重启开发态、真实 Gemini | [新菜单与 Carbon 预设](verify-history.md#2026-11-12-gemini-新菜单与-carbon-预设)：Argon 默认两档四轮、Carbon 自定义四轮、验证恢复及设置 IPC；18 项预设不变，未写测试预设、未发送/上传，不代表设置 UI 点击或 Windows/macOS 验收 |
| H16 | 11-18 / 1.35.1 所含修复 | Linux/WSL、重启开发态、真实 Chat 与 Work | 两种菜单的切档、设置读取与原档位恢复均通过。[ChatGPT Work 6.2 与普通 Chat](verify-history.md#2026-11-18-chatgpt-work-62-与普通-chat) |
| H17 | 11-18 / 1.35.1 所含修复 | Linux/WSL、重启开发态、真实日常网页 | [模型菜单与切档恢复][H17] |
| H18 | 12-03~04 / 1.38.0 验收 | Linux/WSL Electron 44.12.1 登录态与核心原生专项 + 真机 Windows 11（150% DPI）自动化及试玩版实机 | [八站档位更新、拖拽修复与 Electron 44.12.1 升级][H18] |

## 2026-12-18 ChatGPT 与 Gemini 档位验收

- 12 月 17 日在 Linux/WSL 开发版（Electron 44.12.1，中文界面）使用生产适配器巡检。ChatGPT 读到 7 个模型选项和默认菜单的 6 格强度，巡检后恢复「默认 / 即时」。GPT-6.3 Astra 为独立选项。
- Gemini 读到 4 个模型选项和 Low、Medium、High 三档，巡检后仍为 Carbon Low。预先打开等级页时，同步读取不把 Low 当成模型，主动读取能回到模型列表并核对等级。两站均核对了菜单关闭、页面地址及草稿不变，18 项已保存预设未变化。
- 新旧菜单的内置切档和错误组合由离线回放验证。此次未在真实网站发送问题或上传图片，未复测 Windows 与 macOS 上的实际切档。既往平台实测见下方各版本记录。

## 2026-12-04 八站档位更新与 Electron 44.12.1 验收

- 离线门禁与双安全审计全绿：`bash scripts/verify.sh`、完整 `cd desktop && npm test`（2,861 项应用/UI + 636 项运行时 = 3,497 项，0 失败/跳过）、`npm audit --omit=dev`（0 漏洞）及 `node scripts/audit-runtime.mjs`（0 漏洞公告）；首屏包体 `main_window/index.js` 较上一版缩减 43.84%（Mermaid 按需拆包、移除生产内联 CSS map）。
- Linux/WSL Electron 44.12.1（`Chrome/152.0.7977.169` / `Node 24.23.0`）验收：打包版离线冒烟通过（`fresh: shell=1, sites=0`；`existing: shell=1, sites=9, attached=9`）；4 GiB / 512 MiB cgroup 内通过 `electron-lifecycle.check.ts`（2 轮 18 个视图销毁）、`markdown-reading-interaction.check.ts`（三语 + Mermaid 12.4.1 + DOMPurify 3.5.0）、`proxy-native.check.ts`（11 阶段全过）与 `report-export.check.ts`（0 网络请求，3 图 6 公式，25 窗口销毁）；登录态 `zh-CN` 复验全部 9 站 `dragCount=0`、ChatGPT Chat（6.2 Instant ↔ 6 Pro，含 GPT-5.6）与 Work 中文「默认」（GPT-6.2 Sol 轻度 ↔ GPT-6.2 Astra 极高），以及非 Claude 八站只读菜单恢复巡检（详录见 [H18]）。
- 真机 Windows 11（150% DPI / 144 DPI，隔离 `%TEMP%` 临时目录，零触碰正式版与试玩版数据）自动化验收通过：① 打包版 `polyask-desktop.exe`（44.12.1）离线双态冒烟通过；② 打包版实网加载后经 Per-Monitor V2 Win32 `WM_NCHITTEST` 验证标题栏 `HTCAPTION (2)`、`claude`/`chatgpt`/`gemini` 顶栏 15/15 点全为 `HTCLIENT (1)`；③ 受控 A/B 对照实证前景站点 `app-region: drag` 护城河在注入 `SITE_NO_DRAG_CSS`（`cssOrigin: "user"`）后由 `2 → 1`（叠层背景 drag 穿透已在 44.12.1 上游 `#55819` 消除）；④ 生产 `report_render/preload.js`（`mermaid@12.4.1` + `dompurify@3.5.0`）在自定义协议与严格 CSP 下产出 3/3 有效 PNG（含 XSS 载荷，`xssFlag=false`，0 外网请求）并经 Windows 原生 `printToPDF` 生成 2 页有效 PDF（72,194 字节）。此前用户亦已在 Windows 隔离试玩版人工确认 ChatGPT/Kimi 侧栏交互及 ChatGPT Chat/中文 Work 切档正常。
- 本轮未在 Windows 实机运行正式 `.exe` 安装包或便携 ZIP，也未在 Linux `.deb` 与 macOS 两种架构实机安装；读屏、真实站点提问发送/图片上传与 Google Drive 双设备同步沿用各自历史验收记录。

## 2026-11-24 提问框和底栏验收

- Windows 隔离试玩版在「校样室」主题、150% 设备缩放下输入 42 行草稿，用滚轮从首行滚到末行。输入区边框与展开按钮之间实测相距 5 个物理像素。
- Linux/WSL 的隔离 Electron 外壳通过 96 组布局、32 组字段检查及 126 组结果库布局。提问框专项用原生指针点击收起字段底边、拖动滑块并滚到底。在 960 × 680 窗口叠加 150% 设备缩放和 200% 应用缩放时，英文、繁中底栏均能完整显示首项计数，旁边的按钮互不遮挡。
- 两个原生检查入口均验证了提前退出时会报错。外壳须在最后一项断言后写出完成标记，结果库须写出最终报告。
- 以上 Windows 实测使用隔离试玩包。正式安装、已有版本升级和 macOS 首启放行仍需在相应系统上验证。

## 2026-11-22 Gemini 切档与三语文案验收

- 在 Linux/WSL 登录开发版（`764px` 窄屏与 `1511px` 宽屏各 11 组用例）验证 Gemini Chat（Neon Low / Carbon High）与 Task（Neon / Carbon）切档、草稿保持、残留菜单归零，以及设置 IPC 对旧版 Carbon 用途标签（`Most complex work`）的兼容读取；周期表浮层切回 `List view` 由离线回归覆盖。
- 中英繁三语界面文案与配套文档精修后，通过 2,833 项应用/UI 测试、630 项运行时测试、609 文件 DOM 断言检查、`tsc --noEmit`、依赖安全审计、`bash scripts/verify.sh` 及 `bash scripts/release.sh --build-only`；隔离 Electron 原生环境通过 `test:shell-ui`（96 组布局，含 960px 最小窗宽 ≥320px 提问框保底与 150%/200% 缩放）和 `test:library-ui`（126 组布局，含七款主题、空态/报错态、对比度与色觉模拟）。
- Linux 打包应用通过离线九站视图冒烟，Windows 隔离试玩版已刷新。本轮未在 Windows 实机运行正式安装版或便携版，也未实机安装 Linux DEB 或两种架构的 macOS 包；读屏、真实站点发送与上传、Drive 双设备同步沿用此前的验收记录。

## 2026-11-21 七款内置主题验收

- 在 `1ad1989` 的 Linux/WSL Electron 外壳中，从「设置 → 外观与阅读」切换七款主题。84 组设置视图覆盖明暗、两档密度和 100% / 150% / 200% 缩放。实拍覆盖工作台、菜单、历史、结果库，以及历史的空态和报错。
- 结果库核对 126 组布局。七款主题均检查了明暗两种模式下的阅读详情和选中态对比度。以 `ec0c43a` 为基准，用相同数据重拍 Platinum 与简约的明暗外观，四张图逐像素比较均无差异。
- Linux 打包应用通过离线九站视图冒烟，Windows 隔离试玩版已刷新。本轮未在 Windows 实机运行正式安装版或便携版，也未实机安装 Linux DEB 或两种架构的 macOS 包。读屏、真实站点发送或上传、Drive 双设备同步按各自的历史记录判读。

## 2026-11-19 Platinum 工作台界面改版与代码简化验收

本段记录 v1.36.0 发布前的本地、原生合成与 Windows 试玩版实机验收。包含两部分交付：① 历史包袱清理与接手认知简化：清理退役扩展消息形态、无生产调用的旧 JSON 写出器与旧列表辅助函数，统一群发编排与最近提问职责边界，将结果库搜索改为防抖期保留旧结果并冻结滞后操作，将“采集并比较”统一收敛为仅采集同轮已完成的参与站点（至少两站），并修复模型发布监测的百炼多地域解析及同周关闭周报重开；② 全界面 Mac OS 9 Platinum 机械工作台改版：采用无边框 22px 自绘横纹标题栏与 13×13 立体窗口控件、带 3px 立体画框的独立 AI 站点小窗、收敛至四处原版语义点的 Lavender 强调色、跨视图顶置透明 `WebContentsView` Platinum 立体弹出菜单（替代原四处系统 `Menu.popup()`）、`:is(#root, body)` 覆盖全部 Portal 弹窗的立体金属部件、顶部提问框收展与原生 AI 视口零帧差同帧同步（含点击外部自动收起并保留草稿选区），以及针对 `16×16`、`24×24` 与 `32×32` 整数倍率分别手绘的像素气泡「Ask」多平台图标（`.ico` / `.icns` / `.png`）；没有修改站点适配器协议、同步 schema 版本或持久化字段。

Linux/WSL 下完整离线与原生门禁通过：2,824 项应用/UI 测试、623 项运行时测试、606 文件 DOM 断言静态扫描、`tsc --noEmit`、根目录 `bash scripts/verify.sh`、`bash scripts/release.sh --build-only`、`npm audit --omit=dev` 及 `node desktop/scripts/audit-runtime.mjs` 均退出 0；`test:shell-ui`、`test:library-ui` 及 `workspace-motion-native.check.ts`、`composer-session-native.check.ts`、`composer-activation-native.check.ts`、`site-find-native.check.ts` 原生视觉与跨层交互专项通过。Linux 生产打包（`npm run package`）与离线包内九站冒烟（`xvfb-run -a npm run smoke -- --skip-package --offline`）通过，`shell=1`、`sites=9`、`attached=9`。Windows `win32-x64` 打包产物经 Fuse 核验、PE `RT_GROUP_ICON` 与 Windows WIC/GDI+ 七档图层解码校验后同步至隔离试玩版目录，并在 Windows 实机多轮核对界面细节。

本轮未运行 Windows 正式 `.exe` 安装程序，未在 macOS 实机验证，未执行读屏、真实九站提问发送/图片上传或 Google Drive 双设备同步验收；既有站点与环境限制继续有效。

## 2026-11-18 网页模型切档维护验收

在 Linux/WSL 开发版的登录会话验证了 ChatGPT 普通 Chat 与 Work Default 的切档及设置菜单，Work 读回 GPT-6.2 Sol Light 和 GPT-6.2 Astra Extra High。Gemini 读回 Argon 两档与 Hydrogen 的三个自定义等级，元宝读回 Hy4 专家和 Hy3 即时，千问日常页读回 Qwen-快速的快速和思考研究模式。各站恢复原档位、草稿与网址，18 项已保存预设与开始时一致。实测过程见 [H16]、[H17]。

本轮网页实测覆盖选模型、切档和恢复。真实提问发送、图片上传以及 Windows、macOS 和 Linux 正式安装包的人工安装体验仍待验证。

## 2026-11-15 维护体系、试玩隔离与自动保护快照验收

本段记录 v1.35.0 发布前的本地与 Windows 试玩版实机验收。完成四阶段长期维护升级：① 界面三关验收与真机只读巡检制度化、`docs/verify.md` 与 `docs/verify-history.md` 拆分、跨平台打包离线 `smoke` 与 `ui-regression.yml` 工作流接入，修复结果库来源导航胶囊宽度跳动及双列代码块外边距；② 新增独立 `Preview Data` 本地试玩模式与 Windows 试玩版同步脚本，修复便携版与试玩版首次空目录启动时 Chromium 缓存目录被误拦的问题，并在“设置 → 备份与恢复”新增跨版本/跨 schema 升级前本地 `.polyask` 自动保护快照（滚动保留 5 份，仅存本机，“重置全部本机数据”一并物理清空，不修改同步 schema）；③ `Alt+H` 单站详情新增“导出脱敏快照”（隔离 preload 与主进程双重隐私门禁，支持 `capture-dom-fixture.mjs --from-snapshot` 转入回归夹具），补充开发态只读巡检脚本与每周 Electron 补丁及运行时安全哨兵；④ 按职责拆分 `main/index.ts`、`renderer/index.tsx` 与 `main/view-manager.ts` 至 ≤400 行，清零 `scripts/verify.sh` 历史 `TS_RATCHET` 欠账，并保持结果库与设置页直接切换时舞台容器节点复用。

Linux/WSL 下完整离线与原生门禁通过：2,816 项应用/UI 测试、619 项运行时测试、603 文件 DOM 断言静态扫描、`tsc --noEmit`、根目录 `bash scripts/verify.sh`、`npm audit --omit=dev` 及 `node scripts/audit-runtime.mjs` 均退出 0；`test:shell-ui`、`test:library-ui` 及 `workspace-motion-native.check.ts`、`site-surface-interaction.check.ts`、`library-motion.check.ts` 原生视觉与交互专项全部通过，关键明暗/缩放实拍图已核对。Linux 生产打包（`npm run package`）与离线包内九站冒烟（`xvfb-run -a npm run smoke -- --skip-package --offline`）通过，`shell=1`、`sites=9`、`attached=9`。Windows `win32-x64` 打包产物经 Fuse 核验后同步至隔离试玩目录，并在 Windows 实机确认首次空目录正常启动、独立 `Preview Data` 与试玩标识生效。

本轮未运行 Windows 正式 `.exe` 安装程序，未在 macOS 实机验证，未执行读屏、真实九站提问发送/图片上传或 Google Drive 双设备同步验收；既有站点与环境限制继续有效。

## 2026-11-13 界面升级与双站对决验收

本段记录 v1.34.0 发布前的本地验收。完成双主题视觉令牌与九站几何微标、单行顶栏三区分组、画框已确认模型/档位徽章与提交未确认核对提示、底部九站运行流转微矩阵、历史与采集库长提问默认两行折叠、左侧 2.5px 差异对照色轨、宽屏同屏右侧证据槽（划选回答原文自动开槽）及“对决”（`duel`）满高 50:50 双站并排布局，并合入 `51a3d41` Gemini 新版单选菜单及模型副标题兼容修复。对决模式复用既有 `defaultLayoutMode` 共享偏好、本机覆盖与备份通道，半宽不足 360 CSS px 或单页仅 1 站时自动回退 Focus；没有新增持久化键或修改同步 schema 版本。

Linux/WSL 下完整离线门禁通过：2,783 项应用/UI 测试、610 项运行时测试、17 项断言安全检查、独立 `npm run typecheck`、根目录 `bash scripts/verify.sh`、`npm audit --omit=dev` 及 `node scripts/audit-runtime.mjs` 均退出 0。Linux 生产打包（`npm run package`）与离线包内九站冒烟（`xvfb-run -a npm run smoke -- --skip-package`）通过，`shell=1`、`sites=9`、`attached=9`，结束后归属进程全部退出。Gemini 新菜单修复另于 11-12 在 Linux/WSL 开发态真实页面完成 Argon 两档四轮、Carbon 自定义四轮切档与设置 IPC 读取恢复验证（见 [H15]）。

本轮未在物理 Windows 或 macOS 机器上安装运行本版五包或人工巡检新界面，未执行读屏、真实九站消息发送/图片上传或 Drive 双设备与旧客户端真实云端往返（未知布局枚举回退仅由本地单测覆盖）；既有站点与环境限制继续有效。

## 2026-11-11 表单收口与 Windows 验收

本段记录 v1.33.1 补丁发布前的本地验收。修复模板保存错误串入变量页、填写与应用区域在放大后不可见、发送组新提示在视口之外，以及展开提问框后极矮工作台被固定标题遮挡；人工对照的摘录、笔记和原文框完成检查，保留现有产品样式。没有修改站点适配器或新增持久化键。

完整 `npm test` 通过 2,775 项应用/UI 与 607 项运行时测试；29 组表单原生专项覆盖三语、双主题、两种密度、最小窗口与 200% 缩放、提问框展开后的约 90px 工作台、强制颜色和减弱动态。另通过六组多摘录原生流程、类型检查、依赖审计、仓库门禁与生产打包。最终打包曾触发 4GiB 构建作用域上限；保持原上限，给构建子进程限制 1GiB 堆、两个 CPU 后成功，不以旧包替代新包。

Windows 使用官方 Electron 44.9.3 及当前生产 ASAR 中的无平台原生模块代码，运行在全新 TEMP 测试副本和档案中。系统缩放 150%，另验 1280×900/100%、960×680/125%、960×680/200% 与双主题，共六组；通过模型分类导航（含窄窗原生下拉）、读取失败后控件恢复、任务弹窗字段与完整底部说明、Tab 圈定、取消、模板填入草稿，以及任务切档失败后保留原草稿。最终包另在提问框展开、工作台约 90px 的原失败条件下复验，发送组保存与重复提示均可操作。输入法通过 Win32 SendInput 驱动已安装的中文输入法，观察到可信 compositionstart/update/input 与候选提交；组合中 Esc 取消候选并保留正文，再次普通 Esc 关闭弹窗。它是 Windows 原生输入法自动验收，不是人工物理键盘操作。

上述界面与输入法验证使用合成资料并阻断全部 HTTP(S) 请求，没有发送问题、上传附件、连接 Drive 或操作正式档案；已核对本轮进程及调试端口退出，删除自建 Windows TEMP 副本和测试档案，原 TestLab 保留。本轮不作为正式安装包安装、macOS、读屏、九站真实菜单/发送或双设备同步的新验收；既有站点限制继续有效。

## 2026-11-10 准备任务界面

在 `cc841f6` 基线上完善任务准备的内容/发送分组、只读预览、输入内距、禁用状态与三语说明，固定标题和应用区，正文独立滚动。新增回归先复现默认约 2px 内距；独立审查再指出生产最小 960×680px 窗口叠加200%缩放的遗漏，实图确认英文失败提示挤压正文，补充短窗布局与回归后通过。

完整门禁通过 2,774 项应用/UI 与 607 项运行时测试、类型检查和仓库校验；任务准备 21 项专项通过，包含 6 组原生流程、38 组布局组合，覆盖三语、双主题、双密度、窄宽、200%缩放、最小高度、高对比/减弱动态及长变量、失败/禁用状态。人工检查修改前后实图，独立审查无阻塞问题。截图、报告、日志及源文件校验值留在本地 `test-artifacts/task-setup-ui-20261110/`；临时profile已清理，观测进程退出。

本轮为 Linux/WSL 隔离原生合成验收，未改站点适配器或发送流程；Windows/macOS、物理IME和读屏未覆盖。未推送、未发布，不把原生合成结果作为新的真实站点或Drive验收。

## 2026-11-10 模型与档位设置交互

本轮为 v1.33.0 之后的未发布界面改进：独立分类、逐档编辑状态与操作反馈、未修改不重复保存、保存后的焦点及生效/推荐/同步说明。验证方式见[设置交互记录](verify-history.md#2026-11-10-模型与档位设置交互)。只调整渲染层、三语文案与分类映射，没有新增偏好或修改站点协议。完整 `npm test` 通过 2,774 项应用/UI 与 607 项运行时测试，独立 typecheck 和仓库 verify 通过。原生界面通过 13 组档位检查、九站能力形态、12 组设置交互与 72 组分类布局（576 次分类切换）；各原生专项的观测进程均退出，临时 profile 已清理。使用隔离合成档案，不作为新的真实站点、跨平台安装或 Drive 同步验收。

## 2026-11-10 发布前补验

[1.33.0 补验](verify-history.md#2026-11-10-1330-发布前补验)覆盖修复后的完整 2,769 + 607 项测试、审计、Linux 打包与九站 smoke，以及 Windows 独立 TestLab 的 ChatGPT 设置保存、正常退出、重启回读、快速/思考精确应用与恢复。Windows 其余八站、实际安装包、Default 新菜单、macOS、真实 Drive 与物理输入法/读屏未由本轮补验覆盖。

## 2026-11-10 九站档位扩展验收

Claude 首期已按授权合入 main `23b922b`。全站扩展的 `f1214ea` 登记 18 个独立偏好及通用 IPC，`e382789` 接入其余八站、通用设置与菜单时序/导航保护；`e86f190` 修正 ChatGPT 冷启动等待并补充回归。上述提交已快进合入 main，版本已准备为 1.33.0。下述九站与界面证据来自 `e382789`，冷启动修复后的完整门禁另通过 2,769 项应用/UI 测试和 607 项运行时测试。

完整 `npm test` 的 2,769 项应用/UI 测试与 605 项运行时测试通过，无失败、取消或跳过；独立 typecheck、仓库 verify 通过。Linux package 和离线包内 smoke 退出 0，shell=1/sites=9/attached=9；结束后本任务开发/包内原生进程为 0，调试端口关闭。原生设置通过 13 组语言/主题/宽度/缩放及九站独立保存/重置，0 外部请求与 renderer error。

[真实菜单验收](verify-history.md#2026-11-10-九站自定义模型档位)记录各站有效组合的发现、验证、实际切换及恢复。未向真实站点发送问题、上传文件或写测试预设；18 个预设及版本未变。Kimi 跨模型探测需用户先在网页切换；Qwen3.7-Max 的思考研究被网页明确拒绝，扩展不保存该组合。ChatGPT 启动时一轮初始快照不一致不计成功，另一次稳定基线下确认输入与选择均恢复。后续冷启动复现为空占位框替换及模型入口延迟可用，已修正就绪等待并通过重启后的生产首读；导航期间仍终止操作。Default 六格、千问模式单维形态本轮只做回放，不用旧菜单结果替代；Windows/macOS、真实 Drive、物理输入法和读屏未验。

最终日志、必要失败对照、代表截图和进程清理记录保留于本机忽略的测试材料目录，附源码提交与文件哈希清单；不将临时路径或真实账号内容写入公开契约。

## 2026-11-09 历史与采集库星标验收

本段随星标功能提交入库，源码版本仍为 1.31.0，未推送或发布。历史提问、采集回答和决策卡的列表与详情提供一致的星标，支持组合筛选及采集库混合批量操作；取消当前记录的星标保留阅读位置。持久化沿用既有表，新增 schema 7 提问/决策和 v6 备份，旧格式继续读取；详情与旧查询回包不能覆盖较新的星标选择。

- 完整 `npm test`：2,738 项应用/UI、546 项运行时测试全部通过，0 fail/cancelled/skipped；独立 typecheck、仓库门禁通过。最后将历史详情星标并入操作栏后，相关 68 项检查（含下述原生专项）及 typecheck 另行通过。
- [星标交互专项](verify.md#星标交互专项)：Linux/WSL 隔离 Electron、生产组件与合成数据，三语、明暗、640/1400px 及 200% 缩放共 26 组通过；原生鼠标/Space、错误重试、重复点击、完整回答的实际滚动保持、决策卡及混合批量通过。0 HTTP/HTTPS 请求、0 renderer error，观察到的测试进程均退出，临时 profile 已清理。
- 最终源码 Linux package 与离线包内 smoke 通过：shell=1、sites=9、attached=9，27 个归属进程退出；临时 cgroup 为 4 GiB 内存/512 MiB swap。
- SQLite 重启、分页前星标过滤、同步上传/导入、旧客户端只读保护、v6 原图容器恢复及 reset 有回归。旧文字历史兼容条目不新增星标；历史与独立采集副本的星标各自保存。

原有 `test:library-ui` 在本轮改动前已失败于 `scripts/library-source-location-visual.cjs` 的来源导航宽度相等断言；本轮未修改该断言，不计为完整结果库视觉门禁通过（注：该结果库视觉门禁已于 2026-11-14 修复并通过现版复验）。真实 Drive 双设备、Windows/macOS 实机、物理输入法及读屏未验，不能以本轮合成数据结果替代。

## 2026-11-08 验收记录

最新代码门禁见[缺陷排查与修复验收](#2026-11-08-多维度缺陷排查与修复验收)，此前七项优化的结果仍按 `cce47a4` 保留。以下均未验证真实九站发送、Drive 双设备或 Windows/macOS 实机；后续复验按提交追加记录，不覆盖历史失败与未验边界。

| 日期 | 源码版本 / 提交 | 平台 / 环境 / 页面形态 | 站点 / 能力 / 具体用例 | 类型 | 结果与证据 |
| --- | --- | --- | --- | --- | --- |
| 2026-11-08 | 1.31.0 / 6941197 | Linux/WSL，仓库只读核对 | 九站名单、六能力证据分类与索引 | 本轮文档核对 | 历史范围已登记；真实站点未验 |
| 2026-11-08 | 1.31.0 / cce47a4 | Linux/WSL，合成测试档案、离线smoke、4 GiB/512 MiB cgroup | 七项优化及最终 I1/M1–M3 修复 | 完整离线门禁、Linux package/offline smoke | 2,708 应用/UI + 546 运行时全通过；类型/仓库门禁通过；shell=1/sites=9/attached=9，详见[最终集成验收](#2026-11-08-最终集成验收) |
| 2026-11-08 | 1.31.0 / 8e5fe69 | Linux/WSL、隔离合成档案、4 GiB/512 MiB cgroup | 草稿格式、完整安全导出、任务取消 | 完整离线门禁、原生合成、Linux package/offline smoke | 四类缺陷修复通过；详见[最新验收](#2026-11-08-多维度缺陷排查与修复验收) |

## 2026-11-08 最终集成验收

以下门禁统一冻结在 **`cce47a47e64fae44897eac958946dc15709397cb`（`cce47a4`，版本1.31.0）**。紧随其后的 `a6dfd4a` 仅修改文档；后续代码修复另见最新验收，不回写本段结果。运行结果及最终退出码均已核对；原始日志保留在本次本地证据目录，不将临时日志作为入库文档依赖。

| 命令（默认在 `desktop/`） | 结果 | 证据范围 |
| --- | --- | --- |
| `npm test` | 退出0；应用/UI 2,708/2,708，运行时546/546；两阶段均0 fail/cancelled/skipped | test-safe；两阶段分别336,766.102ms和48,625.033ms |
| `npm run typecheck` | 独立执行退出0 | TypeScript无错误 |
| 根目录 `bash scripts/verify.sh` | 退出0，末行“全部通过” | 语法、行数、凭据卫生、文档引用、发布/跨端契约 |
| `node scripts/test-safe.mjs command npm run package` | 退出0，Linux x64 Forge package成功 | 当前源码实际打包；共同4 GiB内存/512 MiB swap cgroup |
| `node scripts/test-safe.mjs command xvfb-run -a npm run smoke -- --skip-package --offline` | 退出0；shell=1、sites=9、attached=9 | 当前包离线加载；相同资源边界，不访问真实站点 |

最初 `c6c9cf0` 的完整应用/UI门禁为2,707项、2,703通过、4失败，运行时阶段未启动；四项失败均为新会话测试在菜单抽取后使用旧源码终点而误带入 App 剩余代码。现已恢复有界提取并断言标记存在/有序，四个原业务用例均在上述完整门禁通过，没有删除或跳过用例。日期日历回查、摘录稳定ID焦点及基准动作口径也已收口；新增生产hook回归使应用/UI总数增为2,708。

必要的原生焦点补验复用[多依据专项](verify.md#多段依据与判断事项的隔离原生验收)的隔离合成入口，仅简中640px核对首段/同源第二段按稳定ID聚焦、重复拒绝/删除无残留意图、删前段再添的焦点，1/1通过。7个观察PID均处于4 GiB/512 MiB同scope，已全部退出，临时profile已删除；这不是实际账号或物理输入设备验收。静态报告的真实ASAR专用preload及长/高公式PDF完整性证据沿用本批 `c6c9cf0` 专项；`cce47a4`没有修改报告、preload或构建代码，本次没有重跑该原生专项或性能基准。

有限已知日志类别按[日志分类](#2026-11-08-隔离测试日志的有限分类)保留，不能将全部ERROR视为环境噪声。真实九站交互/发送上传、Drive双设备与旧端云端往返、Windows/macOS实机、实际最小化/恢复、物理IME、读屏及OS保存对话框仍未验；Linux离线包、合成ACK及本地同步/备份回归不能替代这些范围，补验条件见[明确补验条件](#明确补验条件)。

## 选择验收入口

1. 先按改动执行[离线门禁](verify.md#离线回归)及[资源防护](verify.md#断言与测试内存防护)：根目录 `bash scripts/verify.sh`；代码改动在 `desktop/` 经 `npm test` 与 `npm run typecheck`。只改文档不用重跑全部 Electron 测试。
2. 需要原生 UI 时，从[外壳与设置](verify.md#外壳与设置页视觉回归)、[结果库交互](verify.md#结果库视觉与交互回归)、[原图历史与包内主链](verify.md#提问历史原图的隔离原生验收)或[阅读网格](verify-history.md#2026-11-04-阅读网格与对齐)选择对应专项。Linux 原生入口必须走 `test-safe` 临时 cgroup、隔离合成档案、禁网；合成桥接与包内完整 IPC 分开报告。
3. 适配器/切档/发送变动先满足[开发态真实环境规则](verify.md#真机环境desktop-开发态)，再重启当前源码 `npm start`，在目标视图调用生产 `__AMS`。只读状态同步不打开菜单；切档单独验证点击、复读、收尾和恢复。需要真实发送/上传时，先明确非敏感用例、站点、轮数、图片及账号使用范围，由任务负责人安排；本表不授予发送权限。
4. 完整集成另跑 Linux `npm run package` 与离线包内 smoke，核对最终退出码、共同资源边界、shell=1/sites=9/attached=9 和清理；构建/离线加载不替代真实站点。现版历史门禁见 [1.31.0 发布记录](../CHANGELOG.md#1310---2026-11-04)，2,626 应用项及 546 运行时项是 11-04 的结果，不能写成本轮新增能力通过。

真实文字补验最小记录：目标站点/菜单形态、语言/缩放/视口、唯一合成标记与轮数、页面消息数、submitted 或未确认、生成正向证据、完成/未知、归属/副本对拍和旧副本保持。图片再记批次/张数/格式、就绪、提交后清空及后续纯文字零图；不要将仅上传就绪填作图文端到端通过。取消、迟到确认、同文旧会话等负向分支逐项写实际覆盖，不以离线覆盖替代真机。

## 明确补验条件

| 待验证范围 | 必需环境 / 条件 | 验收观察与边界 |
| --- | --- | --- |
| ChatGPT 早期 Default 六格 [H3] | 仍提供 GPT-6.1 Sol Light 和 GPT-6 Astra Extra High 默认组合的测试会话 | 复读 1/5 与 5/5，验证往返与恢复。6.2 目录的同项真机结果见 [H16] |
| Kimi / DeepSeek / 智谱当前受阻项 | Kimi 上传认证恢复、DeepSeek 登录就绪、智谱 composer 就绪；按档案保护规则复用授权测试档案 | 重新逐项验证文字、图片、生成和副本；先前成功与本次失败并存。Kimi 不开启自动重发；不绕过验证页或站点限制 |
| Windows 原生交互 | 物理 Windows 测试机、独立测试档案、本轮源码/包；不得使用正式档案 | 三语/明暗、100/150/200%及宽窄、可信键鼠与物理 IME、取消/焦点/读屏、关窗重开、站点交互；10-06 四站旧版本记录不能替代本轮 |
| macOS 原生交互 | x64 与 arm64 对应物理机器及独立测试档案；本轮源码/包 | Command 键位、权限提示、输入法/焦点/读屏、窗口生命周期、站点交互；Linux 平台参数或 CI 通过不算实机 |
| Drive 双设备与旧客户端 | 同一授权测试 Drive 账号、两个独立设备/档案、当前与受支持旧客户端；可辨认的合成数据和可恢复备份；不得修改 OAuth scope | 真实连接、双向同步、冲突、tombstone 删除传播、断线重连、关闭同步、草稿/原图选项与恢复；旧端遇新格式 fail-closed、本机重置不删云端。SQLite/fake Drive 回归仅作前置条件 |
| 五包安装与升级交互 | 本轮五个包和 SHA-256；Windows 安装版及便携 ZIP、Linux DEB、macOS x64/arm64 的目标系统 | 按[发版人工项](release.md#脚本查不出的人工项)检查安装/首次启动、未签名提示、升级后数据保留、卸载与便携路径；构建/解包/smoke/校验和不等于实际安装 |
| OAuth 公众授权与控制台 | 有权访问的 Google Cloud 控制台及明确授权的公众测试账号；不读取凭据值、不扩 scope | 按[OAuth 安全契约](desktop-oauth-security.md)核对发布对象、公众授权与异常指标；包内客户端配置存在不能证明授权成功 |

未取得上述环境时，交付说明保留“未验 + 条件”，继续完成离线及可用的隔离专项；不得将待验复写成通过，也不得把当前无法验证写成确定产品缺陷。

[H1]: verify-history.md#2026-11-02-九站档位排查与修复验收
[H2]: verify-history.md#2026-11-03-顶部档位立即切换验收
[H3]: verify-history.md#2026-11-03-chatgpt-default-六档兼容
[H4]: verify-history.md#2026-11-03-gemini-argon-lowhigh-映射验收
[H5]: verify-history.md#2026-10-22-图片消息归属与跨站发送复查
[H6]: verify-history.md#2026-10-21-chatgpt-图片入口修复
[H7]: verify-history.md#2026-10-27-gemini-图片与切档复验
[H8]: verify-history.md#2026-10-06-历史采集修复四站同会话连续追问
[H9]: verify-history.md#带图发送与历史回归2026-09-22
[H10]: verify-history.md#2026-09-29-自适应切档验收
[H11]: verify-history.md#2026-10-24-kimi-k31-pro-与发布提醒复核
[H12]: verify-history.md#2026-09-21-登录站点合成验收
[H13]: verify-history.md#2026-11-10-claude-自定义模型档位
[H14]: verify-history.md#2026-11-10-九站自定义模型档位
[H15]: verify-history.md#2026-11-12-gemini-新菜单与-carbon-预设
[H16]: verify-history.md#2026-11-18-chatgpt-work-62-与普通-chat
[H17]: verify-history.md#2026-11-18-gemini元宝与千问的模型菜单
[H18]: verify-history.md#2026-12-04-八站档位更新与-electron-44121-验收

## 2026-11-08 真实数据库/IPC与多页资源基线

使用 `desktop/scripts/resource-baseline.mjs`，在共同4GiB内存/512MiB swap cgroup内对新建磁盘SQLite、生产folder-query注册/服务/仓库及真实隔离IPC测量。每档1,000/5,000/20,000条，各半结果与schema6决策；仅12条结果含九份约32KiB长回答，其余有界，源JSON分别4.11/6.10/13.61MB。不是内存UI桩，也不代表20,000条最大正文。消费端为至多100条摘要的vanilla DOM更新，不含React或绘制。查询类型和指标口径见[验证入口](verify-history.md#2026-11-08-真实-sqliteipc-与原生多页资源基线)。

旧实现1k/5k标题定位查询校准n=3，SQLite P50/P95为331.91/347.54ms、7,339.90/7,441.71ms；旧20k首次library query完成86,576.82ms，随后预热在95秒整档进程截止被删失，0正式样本，不能填P95。据此仅优化标题分支：复用Intl.Collator完整标题排序后的IDs定位选中项，SQL只回连当前页至多100项；instr/Unicode、目录、kind/id并列、selected/locateSelected/selectedTargets与摘要语义保留。等价回归旧实现明确因全量345个rank绑定失败，修正后相关11项通过，另扩展多页与跨kind同ID边界通过。

最终完整后测每场景首次查询单列、两次预热、10正式样本，nearest-rank P50/P95。标题查询1k/5k/20k SQLite为30.49/37.07、60.33/64.90、156.43/178.71ms；20k主进程总192.65/220.34ms、同请求非SQL31.85/44.89ms、IPC194.80/222.30ms、DOM消费0.30/0.50ms，摘要16,703字节。20k同口径首次SQLite为147.16ms。当前基准title请求的locale token解析为en；en/zh-CN/zh-TW排序语义另有回归，未声称测过中文排序性能。重开连接不等于磁盘冷缓存；n=3/10的P95均是样本最大值，前后主机负载不同，不宣称严格配对收益比例。

生产ViewManager/绘制恢复/销毁的合成1/3/9页面均实际挂载，节流始终false；前台、隐藏生成模拟、重新显示分别记录每PID CPU/工作集及操作延迟，不求和宣称独占内存。隐藏时各页约1.5秒增加30–31个合成tick。操作为生产 setPage 后固定首个 WebContents 的 JavaScript DOM ACK，不是新可见页面绘制。1/3 页面每状态5次均为页码不变的 no-op；9 页面前台1次 no-op + 4次实际切页，其余状态各5次实际切页，不能跨页数直接比较真实翻页成本。最终Xvfb前台操作P50/P95为0.71/0.92、0.80/0.82、2.04/2.22ms；9页隐藏模拟为1.74/2.00ms。模拟为20Hz有界文本更新、空站点preload，不代表真实AI生成或生产适配器验收。现有DISPLAY与独立Xvfb均调用minimize后等1.2秒，但isMinimized一直false；最小化/恢复仍未确认，根因未隔离，隐藏后重新显示单列，不能充当最小化结果。

完整默认入口51.654秒退出0，1k/5k/20k/多页四档分别观测13/11/15/52个归属PID，全部退出；13个原生view全部销毁，临时profile/合成数据库均清理。数据库部分0外部HTTP请求，原生初始13次AI URL在发出前取消；未使用真实profile、账号正文或发送上传。typecheck与仓库verify通过；完整测试/打包/离线smoke已在后续冻结的 `cce47a4` 完成，见[最终集成验收](#2026-11-08-最终集成验收)。本次不能外推至Windows/macOS物理平台、真实站点与Drive、磁盘冷缓存、功耗、长期泄漏或实际最小化。原始样本/进程边界/清理和源码manifest留在系统临时目录，不入库。

## 2026-11-08 隔离测试日志的有限分类

保留原始日志，不关闭警告或过滤全部 ERROR：Node 内置 SQLite 的 `ExperimentalWarning` 是实验性 API 提示；隔离 Linux 原生会话中的 D-Bus 连接失败、显示后端消息及 Dropped Escape 已在本批 Task4/5/7 原始日志中单独核对。Task4 的 `decision_source_changed` IPC 拒绝是有意触发来源版本冲突的断言路径，不能计作未处理 renderer 异常。上述类别不等于日志完全无噪声，也不证明物理输入法正常。

未匹配的应用异常、renderer 未处理错误、`render-process-gone`、preload 加载错误、资源清理失败与断言失败仍须独立调查，不得套用以上分类。没有为此安装系统总线、修改持久系统配置或屏蔽未知错误；本轮保留真实站点、跨设备、Windows/macOS、物理 IME 和读屏未验边界。

## 2026-11-08 多维度缺陷排查与修复验收

在 `a6dfd4a` 基础上检查群发/历史归属、同步与备份边界、草稿和决策校验、查询、任务准备异步流程及导出。确认并修复四类问题：只有来源版本而无摘录的决策草稿误用旧格式；旧 Markdown 复制入口遗漏安全转换及网页观测；报告用摘要覆盖完整提问；取消或编辑后的 open/save/tier 迟到失败仍通知后续页面。代码分别提交为 `1d79229`（草稿）、`98b88f4`（导出）和 `8e5fe69`（取消），最终验证的产品源码与这三项提交一致；之后仅更新日志和验收文档，未升版、推送或发布。

回归覆盖旧 reader 正对照、零摘录草稿兼容、渲染后的来源编号与逐字正文，以及取消后的静默恢复和新版工作区采纳；独立复审无剩余阻塞项。[专项入口](verify-history.md#2026-11-08--草稿版本旧导出与取消错误回归)保留复现命令。

最终 `npm test` 在临时共同 4GiB 内存/512MiB swap cgroup 中退出0：2,723项应用测试、546项运行时测试全部通过，无取消或跳过。独立 `npm run typecheck`、根目录 `bash scripts/verify.sh`、Linux `npm run package` 均退出0。离线包内 smoke 核对 shell=1/sites=9/attached=9，结束后无本任务包内进程存活。最初受限沙箱中的本机回环/IPC测试失败已在允许本机连接且受上述cgroup限制的环境复验通过，不将其报告为产品缺陷。

隔离原生专项另通过两个入口：任务准备覆盖三语×480/1280px六组，包含取消后保存/切档失败不通知、正常失败保留草稿与附件、迟到ACK、焦点和Tab；PDF覆盖三语，分别11/9/9页，完整提问标记、90行表格、公式和末尾正文均保留，网络请求与实际投递均为0，25个报告窗口实际销毁。检查了PDF第一页和窄窗截图；已观察进程退出、临时profile删除。日志中的隔离D-Bus消息按前述有限类别处理，没有未处理renderer错误。必要的最终日志、失败对照、报告、截图和进程记录已收拢到本机忽略的测试材料目录，附文件清单和哈希；重复日志、中间 bundle 与本轮构建目录已清理。

本轮未修改适配器、未使用真实账号资料、未发送问题或上传附件。真实九站交互与生成、Drive双设备及旧端云端往返、Windows/macOS实机、物理IME和读屏仍未验；本轮不重复声称先前性能、真实ASAR专用preload或实际最小化专项已重新执行，条件仍见[明确补验条件](#明确补验条件)。

## 2026-11-09 提交邮箱修正与验收标识对应

按用户授权，将本次尚未推送的 21 个提交的作者与提交者邮箱改为 GitHub noreply。逐提交核对 tree、提交消息与时间均未改变，已发布的 v1.31.0 及更早历史保持原样。本文此前验收记录保留当时的提交标识，发布历史中的对应标识如下；原验收结果和限制不变。

| 原标识 | 发布历史标识 | 内容 |
| --- | --- | --- |
| `af6c966` | `7e8a814` | docs(acceptance): index site capabilities and verification gaps |
| `3d8d4b3` | `f998530` | docs(acceptance): narrow historical capture evidence claims |
| `5eeed20` | `019262e` | fix(release-watch): classify signals and aggregate weekly updates |
| `798fca8` | `cde1bc3` | feat(history): persist per-attempt webpage model observations |
| `e124197` | `2957645` | fix(broadcast): separate dispatch receipts from history capture |
| `a5e41f4` | `2a45080` | feat(decisions): organize multiple evidence excerpts by topic |
| `6ebeb9c` | `3743a43` | fix(decisions): validate and recover source version conflicts |
| `93143a8` | `7d50397` | feat(desktop): prepare session tasks before applying to drafts |
| `41a6ae1` | `d1f6cbf` | fix(desktop): stop stale task setup before participation save |
| `0ef1e3f` | `6cf697c` | perf(desktop): bound title joins and measure native baselines |
| `bfa56e6` | `c0ca4d5` | feat(desktop): export safe static formulas and report diagrams |
| `c6c9cf0` | `dab3803` | fix(desktop): validate report math layout and package preload |
| `cce47a4` | `8099028` | fix: close final integration review findings |
| `a6dfd4a` | `1f67c3d` | docs: record final seven-optimization acceptance |
| `1d79229` | `0c8b8be` | fix(drafts): protect reviewed drafts from legacy readers |
| `98b88f4` | `b99f450` | fix(exports): preserve full context and sanitize copied markdown |
| `8e5fe69` | `779af65` | fix(desktop): suppress stale task preparation failures |
| `988eaf1` | `676bf60` | docs: record bug audit fixes and verification |
| `591e1a9` | `a981220` | docs: refresh acceptance indexes and artifact retention |
| `a980ce9` | `a2bf60f` | feat(desktop): add stars to history and library |
| `a09825f` | `c57943b` | chore(release): prepare v1.32.0 |
