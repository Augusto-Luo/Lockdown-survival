# 贡献指南

## 环境

- Node.js 20.19+ 或 22.12+
- Chrome / Edge 等支持 WebGL 2 的桌面浏览器
- 地图再生成需要 Python 3；修改 Blender 源文件还需要 Blender

## 本地流程

```sh
npm ci
npm run dev        # http://127.0.0.1:5173/
```

提交前至少运行：

```sh
npm run check
npm test
npm run build
```

`npm run check` 会校验 83 个源码模块、Saltline 原件、字体和地图资源哈希；`npm test` 覆盖碰撞、导航、直梯、天气、敌人与武器行为。

## 地图与资产

- 不要手工编辑 `public/campus/campus.glb`、`map.json`、`floor-sources.json` 或 `ballistic.json`。
- 地图 GLB 变化后，运行 `python3 scripts/export-ballistics.py` 重新烘焙挡弹三角。
- 同步更新 `public/campus/revision.json` 中的文件哈希；`npm run check` 会验证配套关系。
- `scripts/adapt-upperdeck.py` 依赖仓库外的 `campus-rain-preview/assets/`，仅用于记录 FPS 副本的东梯修正，不能在干净 clone 中直接运行。
- 源 `.blend` 不进入仓库；修改源文件后需重新导出 GLB 和配套数据。

## 性能约束

- 保持唯一 `requestAnimationFrame` 主循环，不新增并行渲染或物理循环。
- 静态碰撞继续走空间筛选和提前构建的三角 BVH；不要退化为全图线性扫描。
- 避免每帧创建临时向量、材质或几何体；复用现有对象池和批处理。
- AI 感知和寻路可以错峰，移动、攻击与高速弹道不能降频漏判。
- 渲染改动需同时检查透明排序、阴影和 `?stats=1` 下的绘制调用。

## 提交与 PR

- 不提交 `node_modules/`、`dist/`、`backups/`、日志或 `.DS_Store`。
- 一个 PR 聚焦一类改动，说明行为变化、验证命令和实测结果。
- 涉及画面的改动附截图；涉及性能的改动附同场景前后帧时或计数，不把结构统计当作设备帧率。
- 不要声称未测试过的硬件或长时间稳定性结果。
