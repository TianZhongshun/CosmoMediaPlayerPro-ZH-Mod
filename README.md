# Cosmo Media Player Pro — 中文歌词同步改版

> **⚠️ 这是一个改版（非官方修改版）**
>
> 本仓库是 **[cosmolabs-kr/Wallpaper](https://github.com/cosmolabs-kr/Wallpaper)** 中
> *Cosmo Media Player Pro – App Edition* 的**第三方修改版本（unofficial derivative / mod）**。
>
> - **不是**上游官方项目，与原作者 **CosmoLoop** 无关，未获其背书。
> - 基于上游 **v1.4.1** 修改。
> - 上游原版请访问：<https://github.com/cosmolabs-kr/Wallpaper>
> - 原版发布页：<https://github.com/cosmolabs-kr/Wallpaper/releases>

---

## 这个改版做了什么

原版是一个音乐播放器桌面壁纸，但不读取 QQ 音乐的逐字歌词，也不支持拖动进度条跳转。
这个改版补上了这些能力，并调整了歌词的视觉表现。

### 1. QQ 音乐逐字歌词同步

读取 QQ 音乐客户端本地缓存的 QRC 歌词文件（`_qm.qrc`），实时同步到壁纸上。

- **逐字卡拉 OK 扫描**：按每个字的真实起止时间推进，不是按整行估算。
- **只加载当前这一首**：同步服务把正在播放的歌写入 `web/js/live-lyrics.js`，文件只有几 KB，不会把整个歌词库塞进页面。
- **新歌立即生效**：监听媒体会话获取当前曲目，歌词文件晚到也会自动补上，无需切歌重试。
- **支持热更新**：歌词更新后页面自动重载，不用重启壁纸。

> 前提：QQ 音乐客户端本身要先下载过这首歌的歌词（打开一次歌词页即可）。

### 2. QQ 音乐官方翻译

读取 QQ 音乐自己的翻译文件（`_qmts.qrc`），与主歌词同一时间轴。

- 显示为**第二行**，字号约为原文的 64%，仍然只显示两行。
- 开关在设置面板里，**默认关闭**；关闭时第二行回退为下一句歌词预览（与原版一致）。
- 用的是 QQ 音乐官方译文，不是机器翻译。

### 3. 歌词配色

- 未唱到的字更暗，已唱过的部分有明确的扫描光带。
- 自动配色会从专辑封面取色，并保证感知亮度下限，避免在深色背景上"糊成一片"。
- 设置面板里可以手动指定**色相**或从预设色板里选固定颜色。

### 4. 进度条跳转

点击/拖动播放器进度条可直接跳转播放位置。

- 通过 Windows 媒体会话（SMTC）的 `TryChangePlaybackPositionAsync` 实现。
- 需要播放器本身支持跳转（QQ 音乐支持）。

### 5. 已禁用上游的自动更新

上游 1.4.2 起加入了自动更新，会**原地覆盖程序目录里的文件**（含 `web/` 下的前端代码）。
本改版关闭了这个行为，避免上游更新覆盖本仓库的修改。

- 设置面板里「检查更新」默认关闭。
- **请不要**通过任何方式让上游安装器覆盖本目录，否则改版功能会被冲掉。
- 想跟进上游新版本，请手动合并（见下文「合并上游更新」）。

---

## 安装与运行

### 环境要求

- Windows 10 / 11（x64）
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)（Win11 通常已自带）
- **Node.js 22 或更新**（仅歌词同步服务需要；不装也能跑壁纸，只是没有歌词）

### 步骤

1. 下载本仓库到任意目录。
2. 双击 `CosmoPlayer.exe` —— 它会成为桌面壁纸，位于桌面图标下方，并在通知区域显示图标。
3. 想启用歌词同步，双击 `start-lyrics.vbs`（无窗口）或 `start-lyrics-silent.bat`。
4. 停止歌词同步：双击 `stop-lyrics.bat`。

开机自启：把 `CosmoPlayer.exe` 的快捷方式放进
`shell:startup`（`Win+R` 输入即可打开该文件夹）。

### 设置面板

右键通知区域的图标可以暂停/恢复、选择显示器。
播放器卡片上的齿轮按钮打开设置面板，包含歌词、配色、粒子、角色、更新等所有选项。

---

## 目录结构

```
CosmoPlayer.exe            主程序（1.4.1 + 本改版补丁）
*.dll                      WebView2 / NAudio 运行时依赖
web/                       前端（HTML / CSS / JS）
  js/lyrics.js             歌词渲染：扫描、翻译、热重载
  js/settings.js           设置面板（含改版新增项）
  js/char-procedural.js    粒子角色效果
qrc-tools/                 歌词同步服务（Node.js + PowerShell）
  lyric-sync.mjs           读取 QQ 缓存 → 写入 live-lyrics.js
  watch-title.ps1          读取媒体会话当前曲目
  decrypt-local.mjs        QRC 解密（QMC1 XOR + 3DES + zlib）
src/                       后端 C# 源码（1.4.1 + seek 补丁）
scripts / *.bat / *.vbs    启动与停止脚本
```

---

## 合并上游更新

本改版与上游有冲突（都改过 `lyrics.js`、`app.js`、`settings.js`、`style.css`）。
直接覆盖会丢失本改版的功能，**务必按三方合并处理**：

1. 以上游 v1.4.1 作为共同祖先，比对上游新版本与本仓库的差异。
2. 逐文件合并，保留本仓库的：歌词同步、翻译、配色、进度条跳转、禁用自动更新。
3. `src/MediaBridge.cs` 里的 `seek:` 分支需要手动移植到上游新源码（上游至今没有这个功能）。
4. 用 `dotnet build -c Release` 重新编译后端。

---

## 版权与许可

### 本改版的代码

本改版对上游代码的修改部分，遵循与上游相同的使用约定：**仅供非商业用途**。

### 上游项目

- 原项目：<https://github.com/cosmolabs-kr/Wallpaper>（作者 CosmoLoop）
- 上游仓库**未附带 LICENSE 文件**。请在使用前自行阅读上游 README 的条款并遵守。

### 角色插画（重要）

角色插画**不属于源码许可范围**，其权利另有约定：

- 基于 **FireDextro** 在 [Civitai](https://civitai.com) 发布的 AI 生成图像，由 CosmoLoop 扩图、抠图、修图并制作动画。
- 角色为 hololive 的 **Mori Calliope**；hololive 及其角色版权归 **COVER Corp.** 所有。
- 这是**非官方同人作品**，与 COVER Corp. 无关联、未获其认可。
- **不得将该插画用于商业用途。**

### 第三方组件

- [NAudio](https://github.com/naudio/NAudio) — MIT License
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) — Microsoft Software License
- 在线歌词回退：[LRCLIB](https://lrclib.net)
- 曲目信息：iTunes Search API、Deezer API

---

## 免责声明

本改版按"现状"提供，不提供任何担保。使用本改版造成的任何问题（包括但不限于歌词服务异常、
第三方播放器不兼容、上游更新覆盖文件）由使用者自行承担。遇到问题请优先尝试上游原版。
