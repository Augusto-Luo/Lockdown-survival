// Game context, original system startup order and frame loop.
import { PlaneGeometry, THREE, Vector3 } from "../vendor/three-r180.js";
import { chooseQuality } from "../core/quality.js";
import { createEventBus } from "../core/events.js";
import { createRandom } from "../core/random.js";
import { resolveRunSeed } from "../core/run-seed.js";
import { FALLBACKS } from "../core/fallbacks.js";
import { createMesh } from "../core/geometry.js";
import { createRenderer } from "../render/renderer.js";
import { createMaterials } from "../render/materials/materials.js";
import { createPhysics } from "../world/physics.js";
import { createProps } from "../world/props/props.js";
import { createLevel } from "../world/level/level.js";
import { createBackdrop } from "../world/backdrop/backdrop.js";
import { createGround } from "../world/ground/ground.js";
import { createEffects } from "../effects/effects.js";
import { createAudio } from "../audio/audio.js";
import { createInput } from "../input/input.js";
import { createPlayer } from "../player/player.js";
import { createCombat } from "../combat/combat.js";
import { createWeapon } from "../weapons/weapon.js";
import { createEnemies } from "../enemies/enemies.js";
import { createHUD } from "../ui/hud.js";
import { createRaidFlow } from "../raid/raid.js";
import { createCampusLevel } from "../world/campus-level.js";
import { createCampusPhysics } from "../world/campus-physics.js";
import { createCampusWeather } from "../world/campus-weather.js";
import { SHOWCASE_MODULES } from "./showcases.js";
import { showFatalError } from "./diagnostics.js";
import { bootElement, setBootProgress } from "./boot-screen.js";
import { enableBenchmark } from "./benchmark.js";
import { createShowcaseInput, createShowcasePlayer } from "./showcase-stubs.js";

async function startGame() {
  let params = Object.fromEntries(new URLSearchParams(location.search)),
    benchmark = !!params.bench || location.hash === "#bench";
  benchmark && ((params.noaudio = "1"), (params.autostart = "1"));
  // One seed per page load. The enemy brains draw from their own stream (src/enemies/enemies.js);
  // without ?eseed it follows the run seed instead of a fixed one, so no two runs play out alike.
  const runSeed = resolveRunSeed(params);
  if (params.eseed === undefined) params.eseed = String(((runSeed ^ 0x9e3779b9) >>> 0) || 1);
  let context = {
    THREE: THREE,
    campus: true,
    params: params,
    events: createEventBus(),
    rng: createRandom(runSeed),
    time: {
      t: 0,
      dt: 0,
      frame: 0,
      real: 0,
    },
    quality: chooseQuality(params.q || (params.shot ? "test" : "")),
  };
  window.__G = context;
  let showcaseName =
    params.show && SHOWCASE_MODULES[params.show] ? params.show : null;
  context.showcase = showcaseName;
  let cameraOverride = null;
  function setShot(h) {
    if (h.cam) {
      let f = String(h.cam).split(",").map(Number);
      cameraOverride = {
        pos: new Vector3(f[0], f[1], f[2]),
        look: new Vector3(f[3] ?? 0, f[4] ?? 1, f[5] ?? 0),
      };
    }
    (h.cam === "" && (cameraOverride = null),
      h.fov &&
        ((context.camera.fov = +h.fov),
        context.camera.updateProjectionMatrix()),
      h.exposure && (context.render.exposure = +h.exposure));
  }
  window.__setShot = setShot;
  async function initializeSystem(h, f, p, d = !1) {
    let v = performance.now();
    try {
      context[h] = await p();
    } catch (x) {
      if (
        (console.error(`[boot] module "${h}" failed: ${(x && x.stack) || x}`),
        d || !FALLBACKS[h])
      )
        throw x;
      context[h] = FALLBACKS[h]();
    }
    let g = performance.now() - v;
    g > 150 && console.log(`[boot] ${h} ${g.toFixed(0)}ms`);
  }
  if (
    (await setBootProgress("唤醒渲染器", 0.04),
    await initializeSystem(
      "render",
      "render",
      () => createRenderer(context),
      !0,
    ),
    (context.renderer = context.render.renderer),
    (context.scene = context.render.scene),
    (context.camera = context.render.camera),
    (context.viewCamera = context.render.viewCamera),
    await setBootProgress("调制光照与材质", 0.12),
    await initializeSystem("mats", "materials", () => createMaterials(context)),
    (context.physics = createPhysics(context)),
    (context.props = createProps(context)),
    (context.input = showcaseName
      ? createShowcaseInput()
      : createInput(context)),
    showcaseName)
  ) {
    let h = createMesh(
      new PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
      context.mats.get("concrete"),
      {
        cast: !1,
      },
    );
    if (
      (context.scene.add(h),
      (context.level = {
        stub: !0,
        playerStart: {
          pos: new Vector3(0, 0, 4),
          yaw: 0,
        },
        objectives: [],
        enemySpawns: [],
        zones: [],
        interiorBoxes: [],
        cinematicPath: [],
        extraction: {
          pos: new Vector3(),
          radius: 2,
        },
        groundSurfaceAt: () => "concrete",
        update() {},
      }),
      (context.backdrop = FALLBACKS.backdrop()),
      (context.ground = FALLBACKS.ground()),
      context.physics.build(),
      showcaseName === "fx")
    )
      await initializeSystem("fx", "fx", () => createEffects(context));
    else
      try {
        context.fx = await createEffects(context);
      } catch {
        context.fx = FALLBACKS.fx();
      }
    ((context.audio = FALLBACKS.audio()),
      (context.hud = FALLBACKS.hud()),
      (context.player = createShowcasePlayer(context)),
      (context.combat = createCombat(context)),
      (context.weapon = FALLBACKS.weapon()),
      (context.enemies = FALLBACKS.enemies()),
      (context.game = {
        state: "showcase",
        update: () => !1,
        start() {},
      }));
    let f = null;
    try {
      f = await SHOWCASE_MODULES[showcaseName].showcase(context);
    } catch (p) {
      showFatalError(
        `showcase "${showcaseName}" threw: ${(p && p.stack) || p}`,
      );
    }
    ((context.showcaseInfo = f || {}),
      f &&
        f.cam &&
        setShot({
          cam: [...f.cam, ...(f.target || [0, 1, 0])].join(","),
        }));
  } else {
    if (
      (await setBootProgress("正在加载战区", 0.25),
      await initializeSystem(
        "level",
        "level",
        () => createCampusLevel(context),
        !0,
      ),
      (context.physics = createCampusPhysics(
        context,
        { ...context.level.mapConfig, bounds: context.level.arenaBounds },
        context.level.ballisticData,
      )),
      (context.backdrop = FALLBACKS.backdrop()),
      await setBootProgress("正在预热雨景与物理", 0.58),
      await initializeSystem(
        "ground",
        "ground",
        () => createCampusWeather(context),
        !0,
      ),
      context.ground.stub)
    ) {
      let h = createMesh(
        new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
        context.mats.get("asphalt"),
        {
          cast: !1,
        },
      );
      context.scene.add(h);
    }
    (context.physics.build(),
      await setBootProgress("装填曳光与烟雾", 0.66),
      await initializeSystem("fx", "fx", () => createEffects(context)),
      await initializeSystem("audio", "audio", () =>
        params.noaudio ? FALLBACKS.audio() : createAudio(context),
      ),
      (context.player = createPlayer(context)),
      (context.combat = createCombat(context)),
      await setBootProgress("校验武器库", 0.74),
      await initializeSystem("weapon", "weapon", () => createWeapon(context)),
      await setBootProgress("部署敌方巡逻", 0.82),
      await initializeSystem("enemies", "enemies", () =>
        createEnemies(context),
      ),
      await initializeSystem("hud", "hud", () => createHUD(context)),
      (context.game = createRaidFlow(context)));
  }
  await setBootProgress("等待首帧画面", 0.92);
  try {
    await context.render.onLevelReady();
  } catch (h) {
    console.error(
      "[boot] render.onLevelReady failed: " + ((h && h.stack) || h),
    );
  }
  let averageFrameSeconds = 0;
  const frameHistory = [],
    systemTiming = {};
  let statsPanel = null,
    statsClock = 0,
    jumpStart = null,
    jumpPeak = 0,
    lastJump = null;
  if (params.stats) {
    statsPanel = document.createElement("pre");
    statsPanel.id = "runtime-stats";
    statsPanel.setAttribute("aria-label", "运行诊断");
    statsPanel.style.cssText =
      "position:absolute;top:12px;right:12px;z-index:100;background:rgba(0,0,0,.78);color:#c9e5cf;padding:10px;max-width:480px;max-height:72vh;overflow:auto;font:11px/1.4 monospace;white-space:pre-wrap;pointer-events:none";
    document.getElementById("app").appendChild(statsPanel);
  }
  const percentiles = () => {
    const a = frameHistory.slice().sort((a, b) => a - b);
    return {
      p50: a[Math.floor(a.length * 0.5)] || 0,
      p95: a[Math.floor(a.length * 0.95)] || 0,
      p99: a[Math.floor(a.length * 0.99)] || 0,
    };
  };
  if (
    ((window.__stats = () => ({
      ...(context.render.stats ? context.render.stats() : {}),
      fps: averageFrameSeconds ? +(1 / averageFrameSeconds).toFixed(1) : 0,
      state: context.game && context.game.state,
      frameMs: percentiles(),
      systems: { ...systemTiming },
      physics: context.physics.stats?.(),
      survival: context.game.snapshot?.() || context.game.run,
      map: {
        source: context.level.mapConfig?.source,
        sourceSHA256: context.level.mapConfig?.build?.sourceSHA256,
        shelters: context.ground.shelterCount,
        ladders: context.level.ladders?.length || 0,
        ladderEndpoints: context.level.ladders,
        materials: context.level.stats?.materials,
      },
      player: {
        pos: context.player.pos.toArray(),
        eye: context.player.eye?.toArray(),
        lean: context.player.lean,
        roll: context.camera.rotation.z,
        health: context.player.health,
        alive: context.player.alive,
        enabled: context.player.enabled,
        onGround: context.player.onGround,
        crouching: context.player.crouching,
        climbing: context.player.climbing || false,
        ladderHint: context.player.ladderHint,
      },
      weapon: {
        spread: context.weapon.spread,
        ads: context.weapon.ads,
        ammo: context.weapon.ammo,
        reserve: context.weapon.reserve,
      },
      lastJump,
    })),
    params.cam && setShot(params),
    params.fov &&
      setShot({
        fov: params.fov,
      }),
    !showcaseName && (params.shot || params.autostart))
  )
    try {
      context.game.start({
        skipIntro: !0,
      });
    } catch (h) {
      console.error("[boot] game.start failed", h);
    }
  (params.noweapon &&
    context.weapon.setVisible &&
    context.weapon.setVisible(!1),
    benchmark && enableBenchmark(context),
    await setBootProgress("终端就绪", 1),
    bootElement.classList.add("done"),
    setTimeout(() => {
      bootElement.hidden = !0;
    }, 900));
  let previousFrameTime = performance.now(),
    weaponWetness = 1,
    updateSystem = (h, f) => {
      let p = context[h];
      const start = performance.now();
      if (p && p.update)
        try {
          p.update(f);
        } catch (d) {
          updateSystem.err[h] ||
            ((updateSystem.err[h] = 1),
            console.error(`[loop] ${h}.update threw: ${(d && d.stack) || d}`));
        }
      systemTiming[h] = performance.now() - start;
    };
  ((updateSystem.err = {}),
    context.renderer.setAnimationLoop(() => {
      let h = performance.now(),
        f = (h - previousFrameTime) / 1e3;
      ((previousFrameTime = h),
        (averageFrameSeconds = averageFrameSeconds
          ? averageFrameSeconds * 0.95 + f * 0.05
          : f));
      if (f > 0 && f < 0.2) {
        frameHistory.push(f * 1000);
        if (frameHistory.length > 600) frameHistory.shift();
      }
      let p = Math.min(f, 0.05);
      (params.dt && (p = +params.dt),
        (context.time.dt = p),
        (context.time.t += p),
        (context.time.real = h / 1e3),
        context.time.frame++,
        updateSystem("input", p));
      let d = !1;
      try {
        d =
          context.game.update(p) !== !1 &&
          context.game.state !== "title" &&
          context.game.state !== "paused";
      } catch (v) {
        updateSystem.err.game ||
          ((updateSystem.err.game = 1),
          console.error("[loop] game.update threw: " + ((v && v.stack) || v)));
      }
      if (showcaseName) {
        if (context.showcaseInfo.update)
          try {
            context.showcaseInfo.update(p);
          } catch (v) {
            updateSystem.err.sc ||
              ((updateSystem.err.sc = 1),
              console.error(
                "[loop] showcase update threw: " + ((v && v.stack) || v),
              ));
          }
      } else
        d &&
          (updateSystem("player", p),
          updateSystem("weapon", p),
          updateSystem("enemies", p));
      if (
        context.weapon &&
        context.weapon.setWetness &&
        context.level &&
        context.level.interiorBoxes &&
        context.level.interiorBoxes[0]
      ) {
        let v = context.level.interiorBoxes[0],
          g = context.camera.position,
          x =
            g.x > v.min.x &&
            g.x < v.max.x &&
            g.z > v.min.z &&
            g.z < v.max.z &&
            g.y < v.max.y;
        weaponWetness +=
          ((x ? 0.3 : 1) - weaponWetness) * Math.min(1, p * (x ? 0.25 : 0.6));
        try {
          context.weapon.setWetness(weaponWetness);
        } catch {}
      }
      (context.game.state !== "paused" &&
        (updateSystem("fx", p),
        updateSystem("ground", p),
        updateSystem("level", p),
        updateSystem("backdrop", p),
        updateSystem("mats", p)),
        updateSystem("audio", p),
        updateSystem("hud", p),
        cameraOverride &&
          (context.camera.position.copy(cameraOverride.pos),
          context.camera.lookAt(cameraOverride.look)),
        context.bench && context.bench.frame(f));
      try {
        // An opaque full-screen menu sets renderHold: the world is not drawn
        // behind it, which leaves the whole frame budget to the interface.
        context.renderHold || context.render.frame(p);
      } catch (v) {
        updateSystem.err.render ||
          ((updateSystem.err.render = 1),
          console.error("[loop] render.frame threw: " + ((v && v.stack) || v)));
      }
      if (statsPanel) {
        const actor = context.player;
        if (d && actor.alive) {
          if (actor.climbing) {
            jumpStart = null;
          } else if (!actor.onGround) {
            if (!jumpStart) {
              jumpStart = { y: actor.pos.y, health: actor.health };
              jumpPeak = actor.pos.y;
            }
            jumpPeak = Math.max(jumpPeak, actor.pos.y);
          } else if (jumpStart) {
            lastJump = {
              rise: +(jumpPeak - jumpStart.y).toFixed(2),
              healthChange: actor.health - jumpStart.health,
            };
            jumpStart = null;
          }
        }
        statsClock -= p;
        if (statsClock <= 0) {
          statsClock = 0.5;
          statsPanel.textContent = JSON.stringify(
            { ...window.__stats(), errors: window.__errors },
            null,
            2,
          );
        }
      }
      (context.input.endFrame && context.input.endFrame(),
        window.__frames++,
        window.__frames === 2 && (window.__ready = !0));
    }));
}

export { startGame };
