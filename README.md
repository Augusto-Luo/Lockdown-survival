# 封锁区 · 搜打撤

基于 Three.js r180 的桌面键鼠第一人称「搜打撤」（Extraction Shooter）Demo。带装备进入雨夜校园战区，搜刮容器、与巡逻敌军交战，再抵达撤离点把战利品带回仓库——阵亡则失去随身背包。战斗地图采用官方仓库的原版校园，包含低层建筑、9.6 米高架环廊与两部直梯，使用分层敌人寻路和全图真实三角挡弹。

![封锁区](docs/screenshots/lockdown-title.jpg)

## 特性

- **搜打撤循环**：仓库配装 → 选择出生点部署 → 搜刮战利品 → 交战 → 开局 2 分钟后解锁撤离，在撤离点坚守 8 秒。撤离后贵重品自动折算信用点，装备与消耗品进入仓库；阵亡丢失背包内所有物品。
- **持久仓库经济**：信用点、仓库、配装保存在浏览器 localStorage（`lockdown.extraction.v1`），可在仓库界面买卖物品。初始 1500 信用点。
- **套装与干员**：5 套装备预设（突袭 / 侦察 / 突破 / 神射手 / 能量）决定主武器、护甲与起始补给；3 名干员各有主动技能（X 键）与被动加成——守望者（治疗针 / 生命上限 +25）、幽灵（扫描脉冲 / 移速 +8%）、军需官（快速补给 / 搜刮速度 +50%）。
- **原版大战区**：官方校园原图，4 个出生点、4 个分散撤离点、11 个可搜刮补给点；第二把武器只能战场拾取，不再生成扩展街区。
- **敌军编制**：掠袭者、步枪兵、重甲兵按巡逻队分布式布防，另有 Boss 队长 + 3 名护卫的精锐小队；敌人有视觉 / 听觉 / 呼援感知与脱战搜索。
- **键鼠射击**：腰射散射、开镜、后坐力、换弹、近战、Q/E 探头、冲刺、蹲伏和高跳。
- **真实地图碰撞**：分层支撑、空间筛选、三角 BVH 挡弹；薄楼板、栏杆和楼梯都参与命中判定。
- **雨夜场景**：遮雨体积、桥面湿反射、PBR 材质和运行时合成的雨声（战局内默认停雨）。
- **无外部服务**：Three.js、字体和地图全部本地加载，运行时不访问 CDN 或 API。

## 快速开始

需要 Node.js 20.19+ 或 22.12+。

```sh
git clone <本仓库地址>
cd lockdown-survival
npm ci
npm run build
npm run play
```

`npm run play` 默认打开 <http://127.0.0.1:3027/>，端口被占用时自动顺延。Windows 推荐双击 `start.bat`，自动检查 Node、安装缺失依赖并选择空闲端口。

macOS 也可以直接双击 `start.command`：首次运行会自动执行 `npm ci` 和 `npm run build`，之后直接启动本地服务。

开发模式：

```sh
npm run dev        # http://127.0.0.1:5173/
```

## 操作

| 动作 | 键鼠 |
| --- | --- |
| 移动、视角 | WASD、鼠标 |
| 射击、瞄准 | 左键、右键 |
| 换弹、近战 | R、V |
| 切换武器 | 滚轮 |
| 干员技能 | X |
| 背包 / 仓库 | Tab |
| 绷带 / 医疗包 / 修甲包 | 4 / 5 / 6 |
| 交互（搜刮容器、撤离、直梯） | F |
| 左右探头 | 按住 Q / E |
| 高跳、冲刺 | Space、Shift |
| 蹲伏 | C 或 Ctrl |
| 使用直梯 | 靠近梯脚或顶端按 F，W/S 上下，Space 松手 |
| 暂停 | Esc 或 P |

高跳设计高度约 5.2 米，无坠落伤害。失足到地图底部会回到最近安全落点。Q/E 为按住探头、松开回正，可在蹲姿和瞄准时使用；双键同时按下抵消。

腰射基础散射为 0.035，移动、连射和腾空会进一步增大；完全瞄准保持原有精度。罗盘用模糊红色光斑提示附近存活敌人的大致方向，不显示距离或轮廓。

## 搜打撤规则

- **部署**：在仓库选择套装、干员与出生点（A 西侧装卸场 / B 北门岗哨 / C 北侧林荫道 / D B12 连廊）。落地后有 6 秒出生保护。
- **搜刮**：靠近容器按 F 搜索约 1.8 秒（军需官更快），获得武器、护甲、消耗品或贵重品。背包共 12 格。
- **交战**：全场同时最多 14 名敌人，按 3 人巡逻队分布，优先偏向东部区域；Boss 小队为 1 名队长带 3 名护卫。敌人视觉、听觉警戒与呼援半径各不相同，脱战后会搜索最后目击点。
- **撤离**：开局 2 分钟后解锁。进入任一撤离点（A 回收分选区 / B 北部林区 / C B12 连廊 / D 东部道路）半径内按 F 开始 8 秒倒计时，离开超过 5 米即中断。
- **结算**：撤离成功时贵重品（零件 / 电路板 / 情报 / 金条）按价值折算信用点，其余物品进入仓库；阵亡则丢失背包与随身装备，仓库不受影响。
- **物品稀有度**：制式 / 军规 / 特种 / 试验四档；8 种枪械、3 档护甲（减伤 30% / 45% / 60%，有耐久）、4 种消耗品与 4 种贵重品。

## 工程结构

| 路径 | 作用 |
| --- | --- |
| `src/app/runtime.js` | 系统装配、唯一主循环、诊断 |
| `src/raid/` | 搜打撤导演：战局流程、背包与仓库、物品表、撤离、装备套装、干员、护甲与刷怪 |
| `src/world/campus-level.js` | 战区边界、出生/撤离点、补给点和关卡资源 |
| `src/world/campus-level.js` | 官方原图加载、原图支撑查询、出生/撤离/补给点与敌人候选位置 |
| `src/world/campus-physics.js`、`campus-nav.js` | 分层支撑、楼梯、碰撞空间筛选和导航 |
| `src/world/triangle-bvh.js` | 墙体、楼板与栏杆的真实三角挡弹 |
| `src/world/campus-weather.js`、`src/campus-weather/` | 遮雨、湿材质、雨丝和积水反射 |
| `src/player/player.js`、`ladder.js` | 玩家移动、高跳、生命、视角和直梯 |
| `src/enemies/`、`src/weapons/`、`src/combat/` | 敌人、枪械和交战判定 |
| `src/vendor/` | Three.js r180 与 GLTFLoader |
| `public/campus/` | 地图 GLB、碰撞/导航数据、弹道三角与修订记录 |
| `scripts/` | 地图导出、哈希校验、本地服务和源码检查 |
| `tests/` | 物理、导航、直梯、天气、敌人、武器与战局回归 |
| `docs/` | 地图设定集、验收记录、开发说明和截图 |

## 地图与资产管线

运行资产随仓库直接分发，单文件均低于 GitHub 100MB 限制，不需要 Git LFS。原版地图基线为 `c5707b7`，后续仅适配战局点位与碰撞检测，不叠加扩展街区。

- `public/campus/campus.glb`：由 `campus-lowrise-upperdeck.blend` 导出的运行副本；源 `.blend` 不包含在仓库中。
- `public/campus/map.json`：战区边界（约 -115…155 × -173…133）、碰撞盒、楼板/顶板三角形、遮雨体积、直梯端点与地标等关卡数据。
- `public/campus/ballistic.json`：覆盖完整地图范围的原图挡弹三角（扩展街区在加载时追加自身的挡弹盒体），供视线与子弹共享 BVH 检测。
- `public/campus/revision.json`：源文件、上游 GLB 和全部运行文件的 SHA-256；`npm run check` 会验证配套关系。
- `scripts/export-ballistics.py`：GLB 或地图边界变化后，重新烘焙全图弹道并更新其派生哈希。
- `scripts/adapt-upperdeck.py`：记录 FPS 副本的东直梯局部修正；依赖仓库外的雨景预览资产，不能在干净 clone 中直接运行。

原图地标、详细来源、哈希和验收边界见 [地图验收](docs/VALIDATION_MAP_UPPERDECK.md)。

## 验证

```sh
npm run check      # 源码模块检查 + 原件/字体/地图哈希
npm test           # 完整回归：物理、导航、敌人、武器与战局
npm run build      # 生产构建
```

Vite 会提示主包超过 500 kB，项目沿用原有单包结构。

`?stats=1` 显示帧时、系统 CPU 耗时、碰撞/导航计数等本地诊断；这些数据不是 GPU 计时。`?bench=1` 使用战区镜头路线做渲染观察。

GitHub Actions 在推送和 PR 时执行 `check`、`test` 和 `build`，配置见 `.github/workflows/ci.yml`。

## 制作上传包

```sh
npm ci
npm run check
npm test
npm run build
py -3 scripts/package-release.py  # Windows；其他平台使用 python3
```

`release/` 中生成源码 ZIP、可部署网页 ZIP 和 `manifest.json`（文件大小与 SHA-256）。源码包不包含 `node_modules/`、`dist/`、调试文件或 Git 凭据；网页包可解压到静态网站托管目录。

## 部署到 GitHub Pages

仓库包含 `.github/workflows/pages.yml`。推送到 `main` 后：

1. 打开仓库 **Settings → Pages**，把 **Source** 设为 **GitHub Actions**。
2. 工作流会执行 `npm ci`、`npm run check`、`npm run build`，并发布 `dist/`。
3. 部署完成后地址形如 `https://<用户名>.github.io/lockdown-survival/`。

Vite 的 `base` 已设为 `./`，可直接用于项目级 Pages 路径。

## 来源与许可

- 射击、武器、敌人和音频系统来自 Saltline 恢复工程，原始作品为 [Saltline Claude Artifact](https://claude.ai/artifact/BGY1SztrAYcJQHSsnHHGmp)。恢复说明见 `docs/SALTLINE_ORIGIN.md`。
- Three.js 为 MIT；Big Shoulders Display、Barlow Condensed、IBM Plex Mono 为 SIL OFL 1.1。许可全文在 `licenses/`。
- 地图源文件由项目作者提供；仓库只包含导出的运行副本与派生数据。
- 本仓库未附统一开源许可证。第三方组件遵循各自许可；Saltline 衍生部分和地图资产的再分发需自行确认授权。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。