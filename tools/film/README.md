# 第七回声 / Seventh Echo

24 秒，30 fps，720 帧。整段无对白、无字幕，也不绘制片名、编号或读数。运行时登录表单和播放按钮由游戏单独提供。画面由程序生成，重新渲染无需参考视频。

| 时间（秒） | 镜头 |
| --- | --- |
| 0–3.2 | 六个信号沿轨道接近封锁区 |
| 3.2–9.8 | 地表测绘、楼群生长、E2 中继塔分层装配和塔身特写 |
| 9.8–11.8 | Longshot 瞄具与枪械分解重组 |
| 11.8–14.6 | 飞越楼间通道，切入地下大厅 |
| 14.6–17.57 | Boss 点云扫描、单发击中护盾，第一视角受击倒下 |
| 17.57–24 | 地下剖切、地表反色测绘，轨道上出现第七个信号 |

- `film.js` 驱动相机、分镜和无字图形。登录表单位于画面左侧，关键动作偏右。
- `subjects.js` 读取校区与 Longshot。重新渲染会反映当前地图和枪械模型。
- `survey.js` 处理高度展开、扫描、剖切、深度轮廓与建筑表面细节。镜头路线和剖切范围按现有校区坐标编排，大改地图后需检查遮挡。
- `echo.js` 用程序生成的空间采样点表现守卫头盔与肩颈，不加载游戏人物或骨架。
- `optics.js` 生成星体、故障切换和印刷颗粒。
- `score.mjs` 合成立体声配乐，塔体锁合、枪响、盾击和啸叫复用项目的音效发生器。

## 重新制作

从工程根目录启动 Vite。安装游戏依赖后，制作视频另需本机 Chrome、Playwright Core（支持 routeWebSocket）和带 libx264、AAC 编码器的 FFmpeg。游戏运行和打包无需这些工具。

```sh
npm run dev
# 在另一个终端运行
node tools/film/capture.mjs http://127.0.0.1:5173
node tools/film/finish.mjs
```

亦可设置 `PLAYWRIGHT` 为外部 playwright-core/index.mjs 的 file URL，`FFMPEG` 为可执行文件路径。访问 `/tools/film/?width=1280&t=12.9` 可查看指定时间的画面。控制台调用 `window.draw(20.8)` 可跳到另一帧。

第一步将 720 帧和封面写入 `verification/film/`。第二步更新 `public/ui/seventh-echo.mp4`（1440 × 810）和同名 JPG，并把独立的 1080p 成片写入 `verification/film/Seventh-Echo.mp4`。仅更新网页素材时给第二步加 `--web-only`。登录页只读取已编码的素材，进入大厅后停止播放。
