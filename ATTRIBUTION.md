# 来源与改编声明 / Attribution

## 上游项目

| 项目 | 信息 |
|---|---|
| 名称 | Cosmo Media Player Pro – App Edition |
| 仓库 | https://github.com/cosmolabs-kr/Wallpaper |
| 作者 | CosmoLoop (cosmolabs-kr) |
| 本改版基线 | v1.4.1 |
| 基线获取时间 | 2026-12-07 |

## 本仓库性质

本仓库是上述项目的**第三方修改版（unofficial derivative work / mod）**：

- **不是**官方版本，与原作者无隶属关系，**未获原作者背书**。
- 保留了上游的全部文件名与目录结构，以便对照与后续合并。
- 修改集中在 `web/js/`（歌词、设置）、`web/css/style.css`、`src/MediaBridge.cs`（进度条跳转）。
- 上游原版的著作权归原作者所有；本仓库仅对修改部分主张相应权利。

## 修改清单（相对上游 v1.4.1）

### 新增功能

| 功能 | 涉及文件 |
|---|---|
| QQ 音乐 QRC 逐字歌词同步 | `qrc-tools/*`、`web/js/lyrics.js` |
| QQ 音乐官方翻译（`_qmts.qrc`） | `qrc-tools/lyric-sync.mjs`、`web/js/lyrics.js` |
| 歌词色相定制与预设色板 | `web/js/settings.js`、`web/js/app.js` |
| 粒子角色效果（char-procedural） | `web/js/char-procedural.js`、`web/index.html` |
| 进度条点击/拖动跳转 | `src/MediaBridge.cs`、`web/js/app.js` |
| 本地 LRC 导入 | `import-lrc.ps1`、`web/js/local-lyrics.js` |

### 行为修改

| 修改 | 原因 |
|---|---|
| 禁用「检查更新」（默认关闭） | 上游 1.4.2 的自动更新会原地覆盖 `web/`，会冲掉本改版 |
| 末字扫描改为按平均间隔推断时长 | 上游在最后一个字直接跳到 100%，视觉上有跳变 |
| 未唱字透明度降低、第二行可读性提高 | 原版歌词在深色背景上偏淡 |
| 歌词重载改为排队 + 加载成功才消费版本号 | 原版存在竞态：新版本数据可能被永久丢弃 |

## 版权归属

- **源代码**：归原作者 CosmoLoop。上游仓库未附带 LICENSE 文件；本改版按上游 README 的
  非商业约定使用。
- **角色插画**（`web/img/character*.webp`、`character_eye.png`、`motion.png`）：
  基于 FireDextro 的 AI 生成图像，由 CosmoLoop 二次加工。
  角色为 hololive 的 Mori Calliope，版权归 **COVER Corp.**。
  系非官方同人作品，**不得商用**。
- **第三方库**：NAudio（MIT）、Microsoft Edge WebView2（Microsoft Software License）。

## 使用约定

本改版**仅供个人、非商业用途**。若你要基于它再分发或修改：

1. 保留本文件与 `README.md` 中的来源声明。
2. 不得移除或替换原作者署名。
3. 不得将角色插画用于商业用途。
4. 不得暗示本改版是官方版本或获得官方认可。
