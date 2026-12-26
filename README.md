# <img src="desktop/resources/icon.png" width="24" height="24" alt=""> PolyAsk·AI众答

**问一次，并排比较多家 AI 的回答。**<br>
摘录原文，写下自己的判断。

支持 9 家 AI，无需 API Key。

**[下载桌面版](https://github.com/pine2D/polyask/releases)** · [安装说明](#下载与安装) · [隐私说明](#数据与隐私)

Windows · macOS · Linux

![PolyAsk 双栏对照读书笔记的整理方法，左边建议按书名，右边建议按主题。](assets/polyask-overview.png)

*图中站点页面和回答为示例，实际使用时显示原网页。*

## 从提问到结论

1. **选站提问**　勾选要问的 AI，登录后输入问题并发送。最多附 4 张 PNG 或 JPEG 图片，合计不超过 10 MiB。
2. **并排比较**　用「对决」细读两份回答。至少两站答完后，点「采集并比较」存入结果库。
3. **留下依据**　摘录原文，写下取舍理由，保存为决策卡。可导出 Markdown、HTML 或 PDF。

<p align="center">
  <img src="assets/polyask-decision.png" width="408" alt="我决定每本书留一份笔记，用主题标签串联不同书里的段落。">
  <img src="assets/polyask-evidence.png" width="408" alt="Gemini 建议按章节记录摘抄和页码，Kimi 建议把不同书里谈同一件事的段落放在一起。">
</p>

*同一张决策卡的两个局部。点「回看原文位置」可核对上下文。*

**支持的站点**　Claude、ChatGPT、Gemini、DeepSeek、豆包、千问、Kimi、元宝、智谱清言。

<details>
<summary>常用分组、提问模板和阅读工具</summary>

- 在「站点与分组」排序、保存常用组合。取消勾选仍保留网页。
- 顶栏统一切换「深度思考」或「快速」。可逐站设置[模型与思考强度](docs/adapters.md#九站自定义快速与思考档)，可用模型和额度取决于各站账号。
- 用内置或自建的填空模板起草问题。「准备任务」可搭配分组、档位和评估维度，预览后填入提问框。
- 「总览」每页最多显示 4 站，9 站分 3 页。「聚焦」可放大主站，也可单独缩放各站。七款主题随系统切换明暗，只影响 PolyAsk 界面。
- 结果库支持搜索、星标、标签和任务文件夹。可请指定的 AI 归纳回答异同，或划选原文追问。

</details>

## 下载与安装

在[发布页](https://github.com/pine2D/polyask/releases)按文件名末尾选择安装包。

- **Windows x64**　安装版选 `windows-x64.exe`，便携版选 `windows-x64-portable.zip`。
- **macOS 13 及以上**　Apple 芯片选 `macos-arm64.zip`，Intel 芯片选 `macos-x64.zip`。
- **Ubuntu / Debian x64**　选 `linux-x64.deb`。

**安装包均未签名，macOS 版未公证。** 可用同名 `.sha256` 文件校验。无自动更新，请到「设置 → 查看最新版本」下载。

<details>
<summary>安装、启动受阻与便携版升级</summary>

- **Windows**　运行安装程序。便携版需完整解压，运行 `PolyAsk Portable/App/polyask-desktop.exe`。
- **macOS**　解压后将 `PolyAsk.app` 拖入「应用程序」再打开。
- **Ubuntu / Debian**　在下载目录运行 `sudo apt install ./文件名.deb`，将 `文件名.deb` 换成实际文件名。

若被拦截，先核对安装包来源。Windows 可在 SmartScreen 选择「更多信息 → 仍要运行」。macOS 可在「系统设置 → 隐私与安全性」底部选择「仍要打开」。

升级便携版时先完全退出 PolyAsk，只替换整个 `App` 文件夹。**保留 `PolyAsk Data`**，里面有登录状态、设置和本机记录。

</details>

## 数据与隐私

- **直连原站**　提问不经 PolyAsk 服务器。登录状态仅保存在本机，不读取系统浏览器 Cookie。
- **提问历史**　自动在本机保存问题、附图和从网页读到的回答。回答可转存到结果库。
- **可选同步**　仅访问 Google Drive 应用专属隐藏目录（`drive.appdata`）。云端记录为明文 JSON，没有端到端加密。
- **清空与重置**　按分类清空会同步删除其他设备的对应记录。「重置全部本机数据」先断开 Drive 再清空本机（含自动快照），保留云端数据。

<details>
<summary>哪些数据会同步或保留？</summary>

每次最多附 4 张 PNG 或 JPEG 图片，合计不超过 10 MiB。提问历史保留原图、文件名和 EXIF，开启原图同步后会一并上传到 Drive。请先把所有同步设备升至最新版，旧版遇到新图片格式会暂停全部上传。

草稿同步需单独开启，关闭后保留云端已有草稿。断开 Drive 连接不会删除数据。

移出或删除任务文件夹只解除归类。删除结果会保留决策卡里的摘录，要清除摘录还需删除相应决策卡或在设置中单独清空。

</details>

<details>
<summary>本地备份、恢复快照与报告导出</summary>

`.polyask` 备份包含提问原图，不含站点登录状态、凭据和本机专属设置。导入时可逐条核对冲突。升级改写数据库前会自动创建恢复快照，仅在本机保留最近 5 份。

HTML 和 PDF 报告只使用本机已保存的文字及静态渲染的公式、Mermaid 图表，不含提问原图，也不自动加载远程图片。

</details>

<details>
<summary>网络代理与账号安全</summary>

AI 网页和 Drive 共用网络设置，可跟随系统、直连或自定义 HTTP、HTTPS、SOCKS4、SOCKS5 代理。代理未生效时暂停联网。同步来的新地址须在本机确认。macOS 代理尚未经真机验证。

HTTP 代理以明文传输账号密码。SOCKS 不支持账号密码，SOCKS4 在本机解析域名且不支持 IPv6。Windows 遇到 NTLM 或 Negotiate 认证时使用当前系统登录身份。代理密码在本机加密保存，不同步、不备份。无系统密钥环时仅当次运行有效。

</details>

## 常见问题与反馈

**显示「发送未确认」，要重试吗？**<br>
先回原站核实，确认没发出再重试。PolyAsk 不会自动补发。「已发送，档位未确认」表示问题已提交。部分站点失败或取消时，仍可采集本轮已收到的回答。

**某个站点用不了，怎样反馈？**<br>
按 `Alt+H` 打开「站点状态」，复制诊断报告并提交到 [GitHub Issues](https://github.com/pine2D/polyask/issues/new/choose)。网页改版时可从单站详情导出脱敏快照。两者均剔除对话、完整网址、账号、Cookie 和本机路径。

<details>
<summary>回答不完整或 Kimi 返回了文件</summary>

遇到「部分内容」或截断提示，请回原对话核对。网页显示的模型名不保证与实际调用一致。补充分析和已定稿的决策卡仍需人工核实。

群发后，若 Kimi 以单份 Word 文档（DOCX）回答，PolyAsk 会在生成结束后尝试打开预览，读全后保存正文。手动采集请先打开预览。PDF、Excel、PowerPoint 和同一回答中的多份 Word 文档只保存聊天说明，原文件请到 Kimi 查看或下载。

</details>

<details>
<summary>常用快捷键</summary>

- `Alt+Q` 展开提问框，再按一次收起并回到当前 AI 页面。
- `Ctrl+F` 跨站查找已加载的网页文字，不含未加载的旧对话和图片内文字。
- `Alt+C` 保存回答到结果库，并复制 Markdown 到剪贴板。
- `Ctrl+Shift+P` 打开命令面板，搜「快捷键速查」查看完整列表。可改用 `Ctrl+P`。

macOS 将 `Ctrl` 换为 `Cmd`。可在「设置 → 操作与快捷键」开启全局提问快捷键。

</details>

<details>
<summary>本地开发</summary>

需要 Node.js 24 及以上版本。

```bash
cd desktop
npm ci
npm test
npm start
```

本文对应当前源码。Chrome 扩展已停止维护，最后一版保留在 `archive/extension-v0.25.1` 标签。

</details>

[更新日志](CHANGELOG.md) · [文档目录](docs/README.md) · [MIT 许可证](LICENSE)
