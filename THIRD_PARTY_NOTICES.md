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

## 第一人称枪声

`public/audio/gunfire.ogg` 由 `scripts/build-gunfire.py` 从下列录音剪出，逐层叠加后变调、滤波、饱和并限幅，再配合成的低频冲击和电弧声。各条目自己的页面均标明 CC0（公有领域贡献）；原始下载不在仓库中。

| 素材 | 作者 | 用在哪里 |
| --- | --- | --- |
| [Freesound 677395](https://freesound.org/s/677395/)（Lever Action Winchester） | GrayEpic | 八把枪的枪声主体和尾声 |
| [Freesound 76885](https://freesound.org/s/76885/)（Marlin.wav） | Jon285 | 八把枪的枪声主体 |
| [Freesound 842989](https://freesound.org/s/842989/)（Airsoft MP5 Empty fire） | Sadiquecat | 连发枪的枪机声 |
| Freesound 689395、689396、701049、52202，BigSoundBank 3442 | 见下表 | 各枪的机件声 |

## 第一人称枪械操作声

`public/audio/handling.ogg` 由 `scripts/build-handling-sounds.py` 从下列录音剪出并叠加合成。各条目自己的页面均标明 CC0（公有领域贡献），允许使用、修改和再分发，不要求署名；这里仍列出来源备查。所有素材都经过剪辑、变调、滤波、叠层与饱和处理，原始下载不在仓库中。Freesound 的条目使用站点公开的高质量预览文件。

| 素材 | 作者 | 用途（均已改动） |
| --- | --- | --- |
| [AR15 Various Sounds](https://freesound.org/s/263513/) | wadaltmon | M77、B33 的弹匣与拉机柄，ZEUS 卸电池 |
| [AR15 M4 Gun Hardware Magazine Movement Sounds](https://freesound.org/s/393732/) | jackthemurray | M77 全套，B33 弹匣磕碰 |
| [Assault Rifle AR15 - Airsoft Lancer Tactical LT-15 - Foley and Firing](https://freesound.org/s/689395/) | Joblez | Twin Tap 入匣与拉机柄，M77、B33 的手掌拍击 |
| [M1911 Pistol .45 - KWC M1911A1 Airsoft Pistol Foley](https://freesound.org/s/689396/) | Joblez | Magnum 套筒与空击 |
| [.40 Pistol Various Foley](https://freesound.org/s/567612/) | e9118586020 | Bully、Magnum 的弹匣、套筒与晃动 |
| [Single Action Army (SAA) Various Foley](https://freesound.org/s/567611/) | e9118586020 | 猎犬左轮的手部动作与空击 |
| [Freesound 842989](https://freesound.org/s/842989/)、[842991](https://freesound.org/s/842991/)（Airsoft MP5 Empty fire、Mag charging） | Sadiquecat | 近处的入匣、拍底和拉机柄 |
| [Desert Eagle .50AE slide release](https://freesound.org/s/151070/) | vabadus | Magnum 套筒复位的尾音 |
| [GUNMech_M1 GARAND HANDLING_MP](https://freesound.org/s/460850/) | MPierluissi | Twin Tap 全套，B33 的松动声 |
| [GUNRif_M1 GARAND DRY FIRE_MP](https://freesound.org/s/460852/) | MPierluissi | Twin Tap、B33 空击 |
| [AK47 chambering](https://freesound.org/s/142892/) | ceremonialchapstick | Twin Tap、B33、ZEUS 拉机柄 |
| [Winchester 1873, cock and dry fire](https://freesound.org/s/218319/) | SpliceSound | 猎犬杠杆枪抬枪与空击 |
| [Realoding a 30-30 Rifle. OWI](https://freesound.org/s/706980/) | JesterWhoo | 猎犬杠杆枪逐发取弹 |
| [Mosin Nagant Bolt Action Cycle](https://freesound.org/s/370345/) | Zott820 | Longshot 栓动，B33 拉机柄 |
| [Hunting Rifle](https://freesound.org/s/701049/) | Kohnn | Longshot 全套 |
| [Single Barreled Shotgun Loading](https://freesound.org/s/52202/) | sentryx86 | WSTR 开锁、折开、装弹、合膛、空击，ZEUS 入仓 |
| [EQUIPTact_Leather Revolver Holster Equip_HvD_OwSFX](https://freesound.org/s/767308/) | Hano_van_Dalen | 猎犬左轮、Magnum 枪套 |
| [Shotgun Reload Sound Effects（5 Shell Reload）](https://opengameart.org/content/shotgun-reload-sound-effects) | zer0_sol | WSTR 弹壳入膛与合膛 |
| Pistol Cocking 1–3（[1984](https://bigsoundbank.com/pistol-cocking-1-s1984.html)、[1985](https://bigsoundbank.com/pistol-cocking-2-s1985.html)、[1986](https://bigsoundbank.com/pistol-cocking-3-s1986.html)） | Joseph Sardin / BigSoundBank | Bully 枪机 |
| Gun Loading 1–4（[1988](https://bigsoundbank.com/gun-loading-1-s1988.html)、[1989](https://bigsoundbank.com/gun-loading-2-s1989.html)、[1990](https://bigsoundbank.com/gun-loading-3-s1990.html)、[1991](https://bigsoundbank.com/gun-loading-4-s1991.html)） | Joseph Sardin / BigSoundBank | Bully、Magnum 弹匣 |
| Pistol Cocking Hammer 1、Disarming Hammer 2（[1992](https://bigsoundbank.com/pistol-cocking-hammer-1-s1992.html)、[1995](https://bigsoundbank.com/pistol-disarming-hammer-2-s1995.html)） | Joseph Sardin / BigSoundBank | 空击、WSTR 开锁 |
| Empty Firecracker Gun 1–2（[2003](https://bigsoundbank.com/empty-firecracker-gun-1-s2003.html)、[2004](https://bigsoundbank.com/empty-firecracker-gun-2-s2004.html)） | Joseph Sardin / BigSoundBank | Bully 空击 |
| Bullet Case 7.62mm on Concrete 1、4（[1367](https://bigsoundbank.com/bullet-case-7-62mm-on-concrete-1-s1367.html)、[1370](https://bigsoundbank.com/bullet-case-7-62mm-on-concrete-4-s1370.html)） | Joseph Sardin / BigSoundBank | WSTR 弹壳、左轮弹鼓落地 |
| Seat Belt In（[1506](https://bigsoundbank.com/seat-belt-in-s1506.html)） | Joseph Sardin / BigSoundBank | ZEUS 卡扣 |
| Barn Lock (Unlocking / Locking)（[1539](https://bigsoundbank.com/barn-lock-unlocking-s1539.html)、[1540](https://bigsoundbank.com/barn-lock-locking-s1540.html)） | Joseph Sardin / BigSoundBank | ZEUS 全套，B33 金属撞击 |
| Stapler on Wood（[1580](https://bigsoundbank.com/stapler-on-wood-s1580.html)） | Joseph Sardin / BigSoundBank | Bully 入匣 |
| Cutter（[0443](https://bigsoundbank.com/cutter-s0443.html)） | Joseph Sardin / BigSoundBank | Bully 薄钢片滑动 |
| Synthetic Coat Rubbed（[1104](https://bigsoundbank.com/synthetic-coat-rubbed-s1104.html)） | Joseph Sardin / BigSoundBank | 各枪的衣料摩擦 |
| Wooden Drawer 1 / Opening / Closing（[1267](https://bigsoundbank.com/wooden-drawer-1-s1267.html)、[1499](https://bigsoundbank.com/wooden-drawer-opening-s1499.html)、[1500](https://bigsoundbank.com/wooden-drawer-closing-s1500.html)） | Joseph Sardin / BigSoundBank | WSTR、杠杆枪的木质声 |
| Flag 1–2（[1787](https://bigsoundbank.com/flag-1-s1787.html)、[1788](https://bigsoundbank.com/flag-2-s1788.html)） | Joseph Sardin / BigSoundBank | 抬枪、收枪的带动声 |
| Industrial Switch 1–3（[3061](https://bigsoundbank.com/industrial-switch-1-s3061.html)、[3062](https://bigsoundbank.com/industrial-switch-2-s3062.html)、[3063](https://bigsoundbank.com/industrial-switch-3-s3063.html)） | Joseph Sardin / BigSoundBank | ZEUS 入仓、合栓、空击 |
| Electric Strike 1（[3442](https://bigsoundbank.com/electric-strike-1-s3442.html)） | Joseph Sardin / BigSoundBank | ZEUS 电磁声 |
