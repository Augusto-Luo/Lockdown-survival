# 第三方组件与来源

本仓库包含第三方代码、字体和衍生地图数据。各组件的权利归原作者所有，以下声明不改变其许可条件。

## Three.js r180

- 文件：`src/vendor/three-r180.js`、`src/vendor/GLTFLoader.js`
- 许可：MIT
- 许可全文：`licenses/three-r180-MIT.txt`
- 来源：<https://threejs.org/>

## meshoptimizer 1.3

- 文件：`src/vendor/meshopt_decoder.js`（解压 `campus.glb` 的解码器，原样取自 npm 包 `meshoptimizer` 的 `meshopt_decoder.mjs`）
- 许可：MIT
- 许可全文：`licenses/meshoptimizer-MIT.txt`
- 来源：<https://github.com/zeux/meshoptimizer>
- 编码器只在 `scripts/diet-map.mjs` 里用（开发依赖），不随游戏分发。

## 字体

本地字体副本位于 `public/fonts/`，仅通过 `src/fonts.css` 引用，运行时不访问 Google Fonts。

| 字体 | 许可 | 许可全文 |
| --- | --- | --- |
| Big Shoulders Display | SIL Open Font License 1.1 | `licenses/bigshouldersdisplay-OFL.txt` |
| Barlow Condensed | SIL Open Font License 1.1 | `licenses/barlowcondensed-OFL.txt` |
| IBM Plex Mono | SIL Open Font License 1.1 | `licenses/ibmplexmono-OFL.txt` |

## Marathon Skin for DeepSeek Harness（界面皮肤参考）

- 用途：大厅、入口和局内界面的配色变量、形状语言、转场与动效时序参考并改写自该项目的 CSS/JS（`src/ui/acid.css`、`src/ui/acid-hud.css`、`src/ui/shutter.js`）；大厅左栏与弹窗改编自该项目的 `sidebar-next.css` / `sidebar-next.js`、`chrome.css` 和 `accepted-motion.css` / `accepted-motion.js`（错位色条、命令盒、SYS 抽屉、亮头弹窗、遮板时序、按钮角标与按压动效；对应 `src/ui/lobby-rail.js`、`src/ui/lobby-rail.css`、`src/ui/flyout.js`、`src/ui/press-fx.js`、`src/ui/mode-shift.js`，配色、图标与文字是本项目自己的）；界面音效的切片时间表取自其 `src/sound.js`（`src/audio/interface-clips.js`）；出击序列 `src/ui/deploy-intro.js` 改编自该项目的 `src/zone-intro.js`（节拍、蛇形碎裂、剥落和辉光的画法；地图、卡片、标记、文字与配色是本项目自己的，没有使用它的徽标、名称和音频）；两款字体原样取自该项目。
- 文件：`public/fonts/industrial-grid.woff2`（Industrial GRID）、`public/fonts/industrial-signal.woff2`（Industrial SIGNAL）、`public/audio/interface.ogg`（界面音效，原文件 `assets/interface.ogg`）、`public/audio/zone-entry.ogg`（精英与 Boss 出场时的机械底音，原文件 `assets/zone-entry.ogg`）。两个文件均原样保存，游戏运行时截取片段并混音。
- 许可：MIT（Copyright (c) 2026 yasneg616）
- 许可全文：`licenses/marathon-skin-MIT.txt`
- 来源：<https://github.com/yasneg616/marathon-like-deepseek-harness-skin>
- 未使用：该项目里的阵营名称与徽记、联络人名称、品牌标识与标语。本项目不含任何 Marathon / Bungie 的标识、名称或素材。

## Saltline

本项目的射击、武器、敌人、音频合成与部分界面系统来自 Saltline 的恢复工程，原始作品发布为 Claude Artifact：

- 原始作品：<https://claude.ai/artifact/BGY1SztrAYcJQHSsnHHGmp>
- 恢复工程说明：`docs/SALTLINE_ORIGIN.md`
- 原始单文件构建：`archive/original.html`（仅用于逐字节校验，运行时不加载）

原始作品与恢复工程未附带独立许可文件。其代码、美术、名称与相关素材的权利归原作者所有；本仓库不因包含恢复代码而授予额外的再许可。公开分发或商业使用前请自行确认授权范围。

## 地图与派生数据

- 源文件：`campus-lowrise-upperdeck.blend`，由项目作者提供，**不包含在本仓库中**。
- 运行副本：`public/campus/campus.glb`（导出模型经 `scripts/diet-map.mjs` 瘦身后的版本，三角形一个不少），以及与它同源的 `map.json`、`floor-sources.json`、`ballistic.bin`、`build-report.json`。
- FPS 运行副本包含东直梯局部通行修正，修正脚本与哈希记录见 `public/campus/revision.json` 和 `scripts/adapt-upperdeck.py`。
- 碰撞、导航、遮雨和挡弹数据均为上述地图的派生数据，随地图一同授权。

## 音频

游戏音乐和大部分音效由 Web Audio 在运行时合成。第三方音频 `public/audio/interface.ogg` 与 `public/audio/zone-entry.ogg` 均来自上面的 Marathon Skin for DeepSeek Harness 仓库。该仓库整体以 MIT 许可发布，但没有为其中的音频单独说明来源；公开分发或商业使用前请自行确认。

## 本仓库的许可状态

本仓库目前没有附统一的开源许可证。除上述第三方组件外，代码、地图导出与美术资产的复制、修改和再分发需获得作者许可。如果希望以开源方式发布，请先确认 Saltline 衍生部分的授权，再添加合适的 `LICENSE`。

## HOUND 第一人称声音

`public/audio/hound.ogg` 为项目方提供的 `44397758087-1-192.mp4` 中 02:53–02:58 和 11:07–11:20 的枪声、装填与机械声切片，经过剪辑、滤波与淡化。来源视频未纳入仓库，公开发行前需确认录音的使用授权。
