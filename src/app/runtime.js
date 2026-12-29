// Game context, original system startup order and frame loop.
import { PlaneGeometry, THREE, Vector3 } from "../vendor/three-r180.js";
import { chooseQuality } from "../core/quality.js";
import { createEventBus } from "../core/events.js";
import { createRandom } from "../core/random.js";
import { resolveRunSeed } from "../core/run-seed.js";
import { FALLBACKS } from "../core/fallbacks.js";
import { createMesh } from "../core/geometry.js";
import { createRenderer } from "../render/renderer.js";
import { createDusk } from "../render/dusk.js";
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
import { preloadSquadBodies } from "../enemies/bodies/squad-models.js";
import { createEnemies } from "../enemies/enemies.js";
import { createHUD } from "../ui/hud.js";
import { createRaidFlow } from "../raid/raid.js";
import { createDropWarmup, preloadGroundGuns } from "../raid/drop-models.js";
import { mountCoords } from "../ui/coords.js";
import { createFront } from "../raid/front.js";
import { ARSENAL, hasWeaponSource, weaponUrl } from "../weapons/arsenal.js";
import { hold, holdInTurn, onProgress, progressOf } from "./preload.js";
import { campusFiles, createCampusLevel } from "../world/campus-level.js";
import { createCampusPhysics } from "../world/campus-physics.js";
import { createCampusWeather } from "../world/campus-weather.js";
import { packFor, packHolds } from "../world/map-packs.js";
import { SHOWCASE_MODULES } from "./showcases.js";
import { showFatalError } from "./diagnostics.js";
import { leaveBoot, setBootProgress } from "./boot-screen.js";
import { enableBenchmark } from "./benchmark.js";
import { createShowcaseInput, createShowcasePlayer } from "./showcase-stubs.js";

const SHARED_WORLD_SEED = 20261225;

async function startGame() {
  let params = Object.fromEntries(new URLSearchParams(location.search)),
    benchmark = !!params.bench || location.hash === "#bench";
  benchmark && ((params.noaudio = "1"), (params.autostart = "1"));
  // One seed per page load. The enemy brains draw from their own stream (src/enemies/enemies.js);
  // without ?eseed it follows the run seed instead of a fixed one, so no two runs play out alike.
  const runSeed = resolveRunSeed(params);
  if (params.eseed === undefined) params.eseed = String(((runSeed ^ 0x9e3779b9) >>> 0) || 1);
  // A page that plays through a relay must build the very world every other page builds: the
  // streams the world's builders fork from then start at one fixed number instead of the run's own
  // (a networked match deals from the room's seed, never from this stream: src/raid/raid.js).
  const sharedWorld = Boolean(params.relay || import.meta.env?.VITE_RELAY_URL) && (params.seed === undefined || params.seed === "");
  let context = {
    THREE: THREE,
    campus: true,
    params: params,
    events: createEventBus(),
    rng: createRandom(sharedWorld ? SHARED_WORLD_SEED : runSeed),
    time: {
      t: 0,
      dt: 0,
      frame: 0,
      real: 0,
      hold: 0, // seconds of hit-stop left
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
  // ---------------------------------------------------------------- the world, on demand
  // Everything a match needs and the entrance does not: the map, its physics and weather, effects,
  // the player, weapons, enemies, the HUD and the match itself. Built once, the first time a match
  // deploys (src/raid/front.js). The lobby may already have loaded the suits and guns.
  // report(label, 0..1) is awaited between the pieces, so whoever shows it can draw a frame.
  // settings: the match's. They say how much of the map it needs (src/world/map-packs.js); the rest is
  // not fetched until a match is played there.
  let front = null,
    world = null;
  async function loadWorld(report = () => {}, settings = null) {
    const pack = packFor(settings);
    world ||= buildWorld(report, pack).catch((error) => {
      world = null; // the next deployment tries again
      throw error;
    });
    const flow = await world;
    if (!packHolds(context.level.pack, pack)) await changeMap(report, pack);
    return flow;
  }
  // The map's files, and whatever else `more` lists, with the download on the screen as its first `share`.
  async function fetchMap(report, pack, share, more = []) {
    const files = [...campusFiles(pack), ...more];
    const stop = onProgress(() => report("接收战区数据", share * progressOf(files)));
    try {
      await report("接收战区数据", share * progressOf(files));
      // nav.bin is optional and a gun has a stand-in: the level reports what it cannot do without
      await Promise.all([preloadSquadBodies(), Promise.allSettled(files.map((url) => hold(url)))]);
    } finally {
      stop();
    }
  }
  const physicsOf = (level) => createCampusPhysics(context, { ...level.mapConfig, bounds: level.arenaBounds }, level.ballisticData);
  async function raiseWeather() {
    await initializeSystem("ground", "ground", () => createCampusWeather(context), !0);
    if (!context.ground.stub) context.dusk = createDusk(context);
    context.physics.build();
  }
  // Another map under the same match system. The level and the physics are held on to by whoever was made
  // with them (the match, the enemies' senses), so the two objects stay and take on what is in the new ones;
  // everybody asks the context for the weather and the hour. Up to where the old map is taken down
  // nothing has been touched: files that do not arrive leave the page as it was.
  async function changeMap(report, pack) {
    const become = (one, other) => {
      for (const key of Object.keys(one)) delete one[key];
      Object.defineProperties(one, Object.getOwnPropertyDescriptors(other));
    };
    await fetchMap(report, pack, 0.6);
    await report("展开战区", 0.62);
    const level = await createCampusLevel(context, { pack });
    context.dusk?.dispose();
    context.ground.dispose?.();
    context.dusk = null;
    context.ground = FALLBACKS.ground();
    context.level.dispose();
    become(context.level, level);
    become(context.physics, physicsOf(context.level));
    await report("预热雨景与物理", 0.8);
    await raiseWeather();
    await report("等待首帧画面", 0.94);
    await context.render.onLevelReady();
    await report("战区就绪", 1);
  }
  async function buildWorld(report, pack) {
    const ui = document.getElementById("ui"),
      before = new Set(ui.children);
    // The network first. The gun is the one the weapon system starts with (context.loadout).
    const gun = ARSENAL.find((entry) => entry.id === context.loadout?.primary) || ARSENAL[0];
    await fetchMap(report, pack, 0.45, hasWeaponSource(gun) ? [] : [weaponUrl(gun)]);
    await report("展开战区", 0.46);
    if (!context.level) {
      await initializeSystem("level", "level", () => createCampusLevel(context, { pack }), !0);
      context.physics = physicsOf(context.level);
      context.backdrop = FALLBACKS.backdrop();
    }
    await report("预热雨景与物理", 0.68);
    if (!context.ground) {
      await raiseWeather();
    }
    await report("装填曳光与烟雾", 0.76);
    await initializeSystem("fx", "fx", () => createEffects(context));
    context.player = createPlayer(context);
    context.combat = createCombat(context);
    await report("校验武器库", 0.84);
    await initializeSystem("weapon", "weapon", () => createWeapon(context));
    await report("部署敌方巡逻", 0.89);
    await initializeSystem("enemies", "enemies", () => createEnemies(context));
    await initializeSystem("hud", "hud", () => createHUD(context));
    const flow = createRaidFlow(context, front);
    mountCoords(context); // X / Y / Z and heading under the minimap, F4 (the one line this feature costs)
    // The saved field of view was applied when the menus were made, before there was a player.
    front.menus.applySettings?.("fov");
    // The HUD belongs under the menus and the lobby, as when everything was made at boot.
    ui.prepend(...[...ui.children].filter((node) => !before.has(node)));
    params.noweapon && context.weapon.setVisible && context.weapon.setVisible(!1);
    await report("等待首帧画面", 0.94);
    // what the dead leave and what is put down, so the first of it does not wait for a shader
    const drops = createDropWarmup();
    context.scene.add(drops.group);
    await drops.ready;
    try {
      await context.render.onLevelReady();
    } catch (h) {
      console.error(
        "[boot] render.onLevelReady failed: " + ((h && h.stack) || h),
      );
    }
    drops.dispose();
    front.attach(flow);
    context.game = flow;
    await report("战区就绪", 1);
    // The other guns, one at a time and quietly: one picked up in the field is then there at once.
    // And every gun as it lies on the floor (small files of their own).
    preloadGroundGuns(ARSENAL.map((entry) => entry.id));
    holdInTurn(ARSENAL.filter((entry) => entry !== gun && !hasWeaponSource(entry)).map(weaponUrl));
    return flow;
  }

  if (
    (await setBootProgress("唤醒渲染器", 0.08),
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
    await setBootProgress("调制光照与材质", 0.24),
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
    // The entrance and the lobby need none of the world: sound for the screens, then the front.
    await setBootProgress("接通音频", 0.5);
    await initializeSystem("audio", "audio", () =>
      params.noaudio ? FALLBACKS.audio() : createAudio(context),
    );
    // the entrance opens with the score: its stems are synthesised first
    context.audio.scoreReady?.();
    await setBootProgress("整备大厅", 0.72);
    front = createFront(context, { loadWorld });
    context.game = front;
    // A run that starts in a match (?autostart=1, ?shot=1, the benchmark) needs the world now.
    if (params.shot || params.autostart)
      await loadWorld((label, fraction) => setBootProgress(label, 0.72 + 0.26 * fraction), front.soloSettings());
  }
  if (showcaseName) {
    await setBootProgress("等待首帧画面", 0.92);
    try {
      await context.render.onLevelReady();
    } catch (h) {
      console.error(
        "[boot] render.onLevelReady failed: " + ((h && h.stack) || h),
      );
    }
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
    ((window.__stats = () => !context.level ? {
      // before the first match: the entrance and the lobby, no world yet
      fps: averageFrameSeconds ? +(1 / averageFrameSeconds).toFixed(1) : 0,
      state: context.game && context.game.state,
      frameMs: percentiles(),
      world: false,
      survival: context.game.snapshot?.(),
    } : ({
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
  (benchmark && enableBenchmark(context),
    // The loader's last act runs beside the frame loop: the gate if sound is locked, the music,
    // the opening orbit, the title (src/app/boot-screen.js). Anything that does not open on the
    // title gets the plain wipe.
    leaveBoot({
      audio: context.audio,
      entrance: front && !benchmark && !params.lobby && !params.shot && !params.autostart ? front.menus.entrance : null,
      gate: !!params.gate,
    }));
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
  updateSystem.err = {};
  // Hit-stop: the player's takedown (src/raid/raid.js) holds the simulation for a few frames.
  // Seconds of real time per kind, never more than `cap` in a row; `scale` is how slowly time runs.
  const HIT_STOP = { down: 0.05, kill: 0.075, major: 0.12, cap: 0.14, scale: 0.04 };
  context.events.on("player:takedown", ({ kind, major } = {}) => {
    const seconds = major ? HIT_STOP.major : HIT_STOP[kind] || 0;
    context.time.hold = Math.min(HIT_STOP.cap, Math.max(context.time.hold, seconds));
  });
  const frame = () => {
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
      params.dt && (p = +params.dt);
      // hit-stop: the world all but stands still; the mouse still turns the view
      if (context.time.hold > 0) {
        context.time.hold = Math.max(0, context.time.hold - f);
        p *= HIT_STOP.scale;
      }
      (
        (context.time.dt = p),
        (context.time.t += p),
        (context.time.real = h / 1e3),
        context.time.frame++,
        updateSystem("input", p));
      let d = !1;
      try {
        d =
          context.game.update(p) !== !1 &&
          // a networked match goes on behind a pause menu, a debrief or the host's lobby
          (context.game.simulating ||
            (context.game.state !== "title" &&
              context.game.state !== "paused"));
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
      ((context.game.state !== "paused" || context.game.simulating) &&
        (updateSystem("fx", p),
        updateSystem("ground", p),
        updateSystem("level", p),
        updateSystem("backdrop", p),
        updateSystem("mats", p)),
        updateSystem("audio", p),
        updateSystem("hud", p),
        updateSystem("rings", p),
        cameraOverride &&
          (context.camera.position.copy(cameraOverride.pos),
          context.camera.lookAt(cameraOverride.look)),
        context.bench && context.bench.frame(f));
      try {
        // The world is drawn while a match is set up in it (and in a showcase). The entrance and
        // the lobby are opaque and need none of it: the whole frame budget is the interface's.
        const idle = !showcaseName && (!context.level || (context.game.state === "title" && !context.game.staged));
        // (a frame the stand-in timer below asked for while the tab is hidden draws nothing)
        context.renderHold || idle || (document.hidden && context.game.simulating) || context.render.frame(p);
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
  };
  let lastAnimationFrame = performance.now();
  context.renderer.setAnimationLoop(() => {
    lastAnimationFrame = performance.now();
    frame();
  });
  // A tab in the background gets no animation frames, but a networked match must go on through
  // it: the host's AI and rules for everybody, a guest's own reports. While one runs, a worker's
  // timer (not slowed down like the page's own) steps the game for as long as the browser sends
  // no animation frames, at 30 steps a second so the match clock keeps real time (a step is
  // capped at 50 ms); nothing is drawn for those steps.
  let standIn = null;
  const watchFrames = () => {
    if (!context.game.simulating) {
      standIn?.terminate();
      standIn = null;
      return;
    }
    if (standIn || typeof Worker === "undefined") return;
    try {
      standIn = new Worker(URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 33)"], { type: "text/javascript" })));
      standIn.onmessage = () => {
        if (!context.game.simulating) watchFrames();
        else if (performance.now() - lastAnimationFrame > 120) frame();
      };
    } catch (error) {
      console.warn("[loop] 后台计时器不可用，标签页隐藏时联机对局会停住", error);
    }
  };
  context.events.on("game:state", watchFrames);
  document.addEventListener("visibilitychange", watchFrames);
}

export { startGame };
