# 封锁区 · 无尽生存

基于 Three.js r180 的桌面键鼠第一人称无尽生存 Demo。战斗发生在雨夜回收区，包含低层建筑、9.6 米高架环廊、两部直梯、分层敌人寻路与真实三角挡弹。

![封锁区](docs/screenshots/lockdown-title.jpg)

## 特性

- **无尽波次**：5 秒准备后开战，每波递增，地面与空中敌人混编，清场后进入补给间歇。
- **垂直战场**：原 V41 楼梯、新增短梯和两部直梯连通地面与 9.6 米环廊；敌人可走楼梯上高层。
- **键鼠射击**：腰射散射、开镜、后坐力、换弹、近战、Q/E 探头、冲刺、蹲伏和高跳。
- **真实地图碰撞**：分层支撑、空间筛选、三角 BVH 挡弹；薄楼板、栏杆和楼梯都参与命中判定。
- **雨夜场景**：52 处遮雨体积、桥面湿反射、PBR 材质和运行时合成的雨声。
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

`npm run play` 默认打开 <http://127.0.0.1:3027/>，端口被占用时自动顺延。Windows 使用 `python scripts/serve.py --open`。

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
| 换弹、近战 | R、F |
| 左右探头 | 按住 Q / E |
| 高跳、冲刺 | Space、Shift |
| 蹲伏 | C 或 Ctrl |
| 领取补给 | 靠近医疗箱/弹药箱按 G |
| 使用直梯 | 靠近梯脚或顶端按 G，W/S 上下，Space 松手 |
| 暂停 | Esc 或 P |

高跳设计高度约 5.2 米，无坠落伤害。失足到地图底部会回到最近安全落点。Q/E 为按住探头、松开回正，可在蹲姿和瞄准时使用；双键同时按下抵消。

腰射基础散射为 0.035，移动、连射和腾空会进一步增大；完全瞄准保持原有精度。罗盘用模糊红色光斑提示约 28 米内存活敌人的大致方向，按 18° 扇区合并，不显示距离或轮廓。

## 生存规则

- 第一波 4 个敌人，每波增加 2 个，每波最多 24 个；同时最多 9 个（地面 6、空中 3）。
- 敌人视觉范围 26 米、声音警戒 22 米、呼援 12 米；脱战 1.5 秒后停止追击。
- 地面敌人单发伤害 8、扑击 24；飞行敌人弹丸伤害 11。
- 刷怪优先选择距玩家 14–25.5 米的固定入口，并检查净空、楼层支撑、可达性和活敌间隔。
- 清场后间歇 12 秒。医疗箱补 50 生命，弹药箱补 90 发，备弹上限 210，各自冷却 35 秒。
- 死亡后显示波数、击杀和生存时间，可直接重开。

## 工程结构

| 路径 | 作用 |
| --- | --- |
| `src/app/runtime.js` | 系统装配、唯一主循环、诊断 |
| `src/game/survival.js` | 有预算的无尽波次导演 |
| `src/world/campus-level.js` | 战区边界、出生点、补给点和关卡资源 |
| `src/world/campus-physics.js`、`campus-nav.js` | 分层支撑、楼梯、碰撞空间筛选和导航 |
| `src/world/triangle-bvh.js` | 墙体、楼板与栏杆的真实三角挡弹 |
| `src/world/campus-weather.js`、`src/campus-weather/` | 遮雨、湿材质、雨丝和积水反射 |
| `src/player/player.js`、`ladder.js` | 玩家移动、高跳、生命、视角和直梯 |
| `src/enemies/`、`src/weapons/`、`src/combat/` | 敌人、枪械和交战判定 |
| `src/vendor/` | Three.js r180 与 GLTFLoader |
| `public/campus/` | 地图 GLB、碰撞/导航数据、弹道三角与修订记录 |
| `scripts/` | 地图导出、哈希校验、本地服务和源码检查 |
| `tests/` | 物理、导航、直梯、天气、敌人、武器与波次回归 |
| `docs/` | 验收记录、开发说明和截图 |

## 地图与资产管线

运行资产约 61MB，单文件均低于 GitHub 100MB 限制，因此直接随仓库分发，不需要 Git LFS。

- `public/campus/campus.glb`：由 `campus-lowrise-upperdeck.blend` 导出的运行副本；源 `.blend` 不包含在仓库中。
- `public/campus/map.json`：碰撞盒、楼板/顶板三角形、遮雨体积、直梯端点等关卡数据。
- `public/campus/ballistic.json`：269,908 个挡弹三角的 BVH 数据。
- `public/campus/revision.json`：源文件、上游 GLB 和全部运行文件的 SHA-256；`npm run check` 会验证配套关系。
- `scripts/export-ballistics.py`：GLB 变化后重新烘焙弹道。
- `scripts/adapt-upperdeck.py`：记录 FPS 副本的东直梯局部修正；依赖仓库外的雨景预览资产，不能在干净 clone 中直接运行。

详细来源、哈希和验收边界见 [地图验收](docs/VALIDATION_MAP_UPPERDECK.md) 与 [试玩验收](docs/VALIDATION_SURVIVAL.md)。

## 验证

```sh
npm run check      # 83 个源码模块 + 原件/字体/地图哈希
npm test           # 93 项回归
npm run build      # 生产构建
```

当前构建为 87 个模块，主 JS 约 1,485 kB（gzip 约 464 kB）。Vite 会提示主包超过 500 kB，项目沿用原有单包结构。

`?stats=1` 显示帧时、系统 CPU 耗时、碰撞/导航计数、生命和波次等本地诊断；这些数据不是 GPU 计时。`?bench=1` 使用战区镜头路线做渲染观察。

GitHub Actions 在推送和 PR 时执行 `check`、`test` 和 `build`，配置见 `.github/workflows/ci.yml`。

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
