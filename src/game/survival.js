// Bounded wave director. Systems and their pools are retained across retries.
import { Vector3 } from "../vendor/three-r180.js";
import { createMenus } from "../ui/menus.js";

const SURVIVAL_TUNING = Object.freeze({
  countdown: 5,
  supplySeconds: 12,
  firstWave: 4,
  waveGrowth: 2,
  maxWaveSize: 24,
  maxAlive: 9,
  maxGround: 6,
  maxAir: 3,
  queueLimit: 8,
  spawnEvery: 1.25,
  spawnMinDistance: 14,
  spawnMaxDistance: 25.5,
  supplyRange: 2.4,
  supplyCooldown: 35,
  supplyAmmo: 90,
  supplyHealth: 50,
  reserveCap: 210,
});

function createSurvivalFlow(context, { menus: suppliedMenus } = {}) {
  const { player, input, enemies, hud, level, events } = context;
  const tune = SURVIVAL_TUNING;
  const run = {
    time: 0,
    wave: 0,
    completedWaves: 0,
    kills: 0,
    phase: "title",
    phaseLeft: 0,
    queue: [],
    remaining: 0,
    spawned: 0,
    spawnClock: 0,
    retries: 0,
    supplyCooldowns: new Map(),
    usedSpawns: new Map(),
  };
  const call = (object, method, ...args) => object?.[method]?.(...args);
  const live = () => (enemies.list || []).filter((enemy) => enemy.alive);
  const random = () => context.rng?.() ?? Math.random();
  let lockWasAcquired = false;
  let pausedState = "playing";
  let pauseGuard = 0;
  let hudStamp = "";
  let flow;
  const menus =
    suppliedMenus ||
    createMenus(context, {
      deploy: () => startFromGesture(),
      resume: () => resume(),
      restart: () => startFromGesture(true),
      retry: () => startFromGesture(true),
      redeploy: () => startFromGesture(),
    });

  function setState(state) {
    if (flow.state === state) return;
    const previous = flow.state;
    flow.state = state;
    events.emit("game:state", { state, prev: previous });
  }

  function showStatus() {
    const alive = live().length;
    const stats = context.combat?.stats || {};
    const snapshot = {
      wave: run.wave,
      kills: stats.kills ?? run.kills,
      alive,
      phase: run.phase,
      seconds: Math.ceil(run.phaseLeft),
      time: run.time,
      remaining: run.remaining + run.queue.length,
    };
    const stamp = `${run.wave}:${snapshot.kills}:${alive}:${run.phase}:${snapshot.seconds}:${Math.floor(run.time)}:${snapshot.remaining}`;
    if (stamp !== hudStamp) {
      hudStamp = stamp;
      call(hud, "setSurvival", snapshot);
    }
  }

  function setPhase(phase, seconds = 0) {
    run.phase = phase;
    run.phaseLeft = seconds;
    call(hud, "setPrompt", null);
    if (phase === "countdown") {
      call(hud, "setObjective", "熟悉地形，准备迎战");
      player.invulnerable = true;
      call(context.audio, "setIntensity", 0.15);
    } else if (phase === "combat") {
      player.invulnerable = false;
      call(hud, "setObjective", "消灭本波全部敌人");
      call(context.audio, "setIntensity", 1);
    } else if (phase === "supply") {
      call(hud, "setObjective", "靠近补给箱，按 G 领取补给");
      call(hud, "warn", `第 ${run.wave} 波已清除`, 2.5);
      call(context.audio, "setIntensity", 0.15);
    }
    events.emit("survival:phase", { phase, wave: run.wave, seconds });
    showStatus();
  }

  function reset() {
    call(enemies, "clear");
    call(context.fx, "clear");
    call(context.combat, "reset");
    call(context.weapon, "reset");
    player.reset(level.playerStart);
    Object.assign(run, {
      time: 0,
      wave: 0,
      completedWaves: 0,
      kills: 0,
      phaseLeft: 0,
      remaining: 0,
      spawned: 0,
      spawnClock: 0,
    });
    run.queue.length = 0;
    run.supplyCooldowns.clear();
    run.usedSpawns.clear();
    lockWasAcquired = !!input.locked;
    hudStamp = "";
    call(hud, "reset");
    call(
      hud,
      "setMarkers",
      (level.supplyPoints || []).map((point, index) => ({
        id: point.id || `supply-${index}`,
        short: point.kind === "health" ? "医" : "弹",
        label: point.label || "弹药补给",
        pos: point.pos,
        kind: point.kind === "health" ? "health" : "supply",
      })),
    );
    if (context.render?.post) {
      context.render.post.fade = 0;
      context.render.post.saturation = 1;
      context.render.post.flash = 0;
    }
  }

  function start({ skipIntro = false, retry = false } = {}) {
    run.retries = retry ? run.retries + 1 : 0;
    reset();
    call(menus, "show", "none");
    call(menus, "locationCard", false);
    call(context.audio, "setPaused", false);
    call(context.weapon, "setVisible", true);
    call(hud, "show", true);
    call(input, "setGameplay", true);
    player.enabled = true;
    setState("intro");
    setPhase("countdown", skipIntro ? 0 : tune.countdown);
    if (skipIntro) beginWave();
  }

  function startFromGesture(retry = false) {
    call(context.audio, "resume");
    call(input, "requestLock");
    start({ retry });
  }

  function fillQueue() {
    while (run.remaining > 0 && run.queue.length < tune.queueLimit) {
      const ordinal = run.spawned + run.queue.length;
      run.queue.push({
        type: ordinal % 4 === 3 ? "gull" : "hound",
        tries: 0,
        retryAt: 0,
      });
      run.remaining--;
    }
  }

  function beginWave() {
    run.queue.length = 0;
    run.wave++;
    run.spawned = 0;
    run.remaining = Math.min(
      tune.maxWaveSize,
      tune.firstWave + (run.wave - 1) * tune.waveGrowth,
    );
    run.spawnClock = 0.35;
    fillQueue();
    setState("playing");
    setPhase("combat");
    call(
      hud,
      "warn",
      `第 ${run.wave} 波 · ${run.remaining + run.queue.length} 个目标`,
      3,
    );
    events.emit("survival:wave", {
      wave: run.wave,
      total: run.remaining + run.queue.length,
    });
  }

  function spawnPosition(type) {
    const nav = context.physics?.nav;
    const choices = (level.enemySpawns || []).filter(
      (point) => point.type === (type === "gull" ? "air" : "ground"),
    );
    const eye = player.eye || player.pos;
    let best = null;
    let bestScore = -Infinity;
    const active = live();
    // Fixed entry anchors are preferred. Bounded nearby candidates keep a wave
    // moving when the player leaves their coverage, without restoring far aggro.
    function consider(point) {
      const distance = point.pos.distanceTo(player.pos);
      if (distance < tune.spawnMinDistance || distance > tune.spawnMaxDistance)
        return;
      if (type === "gull" && context.physics?.canStand &&
          !context.physics.canStand(point.pos, .8, 2)) return;
      if (active.some((enemy) => enemy.pos.distanceToSquared(point.pos) < 6.25))
        return;
      if (type === "hound") {
        // Component reachability is enough for spawn selection. Avoid running
        // a complete A* search for every candidate on each spawn attempt.
        if (nav?.canReach) {
          if (!nav.canReach(point.pos, player.pos)) return;
        } else if (
          nav?.findPath &&
          !nav.findPath(point.pos, player.pos)?.length
        ) {
          return;
        }
      }
      const sensor = point.pos
        .clone()
        .add(new Vector3(0, type === "gull" ? 0 : 1, 0));
      const visible = context.physics?.lineOfSight?.(sensor, eye) ?? false;
      const recent = run.usedSpawns.get(point.id || point);
      const score =
        (visible ? 0 : 4) +
        Math.min(distance, 40) * 0.03 +
        random() -
        (recent !== undefined && run.time - recent < 8 ? 4 : 0);
      if (score > bestScore) {
        best = point;
        bestScore = score;
      }
    }
    for (const point of choices) consider(point);
    if (!best && level.isSpawnClear && level.arenaBounds) {
      const bounds = level.arenaBounds,
        phase = random() * Math.PI * 2;
      for (const radius of [18, 22])
        for (let i = 0; i < 12; i++) {
          const angle = phase + (i * Math.PI) / 6,
            x = player.pos.x + Math.sin(angle) * radius,
            z = player.pos.z + Math.cos(angle) * radius;
          if (
            x < bounds.minX + 1 ||
            x > bounds.maxX - 1 ||
            z < bounds.minZ + 1 ||
            z > bounds.maxZ - 1
          )
            continue;
          let pos;
          if (type === "hound") {
            if (!nav?.nearestPoint || !context.physics?.groundHeight) continue;
            const y = context.physics.groundHeight(x, z, player.pos.y + 0.65);
            if (!Number.isFinite(y)) continue;
            pos = nav.nearestPoint(new Vector3(x, y, z), 1.2);
            if (!pos || !level.isSpawnClear(pos.x, pos.y, pos.z, 0.38, 1.65))
              continue;
          } else {
            let y = Math.max(4, Math.min(18, player.pos.y + 6));
            const floor = context.physics?.groundHeight?.(x, z, y + 0.5);
            if (Number.isFinite(floor)) y = Math.max(y, floor + 2);
            if (y > 20 || !level.isSpawnClear(x, y, z, 0.8, 2)) continue;
            pos = new Vector3(x, y, z);
          }
          consider({
            id: `near-${type}-${Math.round(pos.x * 2)}-${Math.round(pos.y * 2)}-${Math.round(pos.z * 2)}`,
            pos,
            type: type === "hound" ? "ground" : "air",
          });
        }
    }
    return best;
  }

  function updateSpawns(dt) {
    fillQueue();
    run.spawnClock -= dt;
    if (run.spawnClock > 0 || live().length >= tune.maxAlive) return;
    const alive = live();
    let index = run.queue.findIndex(
      (entry) =>
        run.time >= entry.retryAt &&
        alive.filter((enemy) => enemy.type === entry.type).length <
          (entry.type === "gull" ? tune.maxAir : tune.maxGround),
    );
    if (index < 0) return;
    const entry = run.queue[index];
    let point = spawnPosition(entry.type);
    // A player can occupy a disconnected high perch. Air replacements keep a wave finite.
    if (
      !point &&
      entry.tries >= 3 &&
      alive.filter((enemy) => enemy.type === "gull").length < tune.maxAir
    ) {
      point = spawnPosition("gull");
      if (point) entry.type = "gull";
    }
    const enemy =
      point &&
      enemies.spawn(entry.type, point.pos.clone(), {
        state: "alert",
        target: player.pos,
        floorId: point.floorId,
      });
    run.spawnClock = tune.spawnEvery;
    if (enemy) {
      run.queue.splice(index, 1);
      run.spawned++;
      const key = point.id || point;
      run.usedSpawns.delete(key);
      run.usedSpawns.set(key, run.time);
      if (run.usedSpawns.size > 64)
        run.usedSpawns.delete(run.usedSpawns.keys().next().value);
    } else {
      entry.tries++;
      entry.retryAt = run.time + 1.5;
      if (entry.tries === 6) call(hud, "message", "敌人正在重新寻找入口", 2.5);
    }
  }

  function updateSupply() {
    // Ladder use takes priority over a nearby supply case. The player's own
    // update consumes the same G press after the wave director updates the HUD.
    if (player.climbing) {
      call(hud, "setPrompt", "上下 · Space 松手", 0, "W/S");
      return;
    }
    const ladder = player.nearLadder?.();
    if (ladder) {
      call(
        hud,
        "setPrompt",
        `${ladder.label || ladder.id || "直梯"} · 挂梯后 W / S 上下`,
        0,
        "G",
      );
      return;
    }
    let closest = null;
    let distance = tune.supplyRange;
    (level.supplyPoints || []).forEach((point, index) => {
      if (Math.abs(point.pos.y - player.pos.y) > 1.8) return;
      const current = point.pos.distanceTo(player.pos);
      if (current >= Math.min(distance, point.radius || tune.supplyRange))
        return;
      const target = point.pos.clone().add(new Vector3(0, 0.6, 0));
      if (
        context.physics?.lineOfSight &&
        !context.physics.lineOfSight(player.eye || player.pos, target)
      )
        return;
      closest = { ...point, key: point.id || `supply-${index}` };
      distance = current;
    });
    if (!closest) {
      call(hud, "setPrompt", null);
      return;
    }
    const left = Math.max(
      0,
      (run.supplyCooldowns.get(closest.key) || 0) - run.time,
    );
    const medical = closest.kind === "health";
    const amount = medical
      ? Math.min(
          tune.supplyHealth,
          Math.max(0, player.maxHealth - player.health),
        )
      : Math.min(
          tune.supplyAmmo,
          Math.max(0, tune.reserveCap - (context.weapon?.reserve || 0)),
        );
    const amountLabel = Math.ceil(amount);
    const label =
      left > 0
        ? `补给冷却 ${Math.ceil(left)} 秒`
        : amount <= 0
          ? medical
            ? "生命已满"
            : "备弹已满"
          : `${closest.label || (medical ? "医疗补给" : "弹药补给")} +${amountLabel}`;
    call(
      hud,
      "setPrompt",
      label,
      left > 0 ? 1 - left / tune.supplyCooldown : 0,
    );
    if (left > 0 || amount <= 0 || !input.pressed("interact")) return;
    if (medical) call(player, "heal", amount);
    else call(context.weapon, "addAmmo", amount);
    run.supplyCooldowns.set(closest.key, run.time + tune.supplyCooldown);
    call(hud, "message", `${medical ? "生命" : "弹药"} +${amountLabel}`, 2);
    events.emit("survival:supply", {
      id: closest.key,
      kind: medical ? "health" : "ammo",
      amount,
    });
  }

  function pause() {
    if (flow.state !== "playing" && flow.state !== "intro") return;
    pausedState = flow.state;
    pauseGuard = 0.3;
    setState("paused");
    call(input, "setGameplay", false);
    call(input, "exitLock");
    call(context.audio, "setPaused", true);
    call(hud, "show", false);
    call(menus, "setLookMode", "继续后点击画面，重新锁定鼠标");
    call(menus, "show", "paused");
  }

  function resume() {
    if (flow.state !== "paused") return;
    call(menus, "show", "none");
    call(context.audio, "setPaused", false);
    call(hud, "show", true);
    call(input, "setGameplay", true);
    call(input, "requestLock");
    lockWasAcquired = false;
    setState(pausedState);
  }

  function die() {
    if (!["playing", "intro", "paused"].includes(flow.state)) return;
    run.queue.length = 0;
    run.phaseLeft = 0;
    run.remaining = 0;
    run.phase = "dead";
    player.enabled = false;
    call(input, "setGameplay", false);
    setState("dead");
    call(input, "exitLock");
    call(hud, "setPrompt", null);
    call(hud, "clearRadio");
    call(hud, "show", false);
    call(context.audio, "setIntensity", 0.15);
    const stats = context.combat?.stats || {};
    call(menus, "setDead", {
      time: run.time,
      wave: run.wave,
      completedWaves: run.completedWaves,
      kills: stats.kills ?? run.kills,
      accuracy: stats.shots ? stats.hits / stats.shots : null,
    });
    call(menus, "show", "dead");
  }

  function showTitleCamera() {
    const shot = level.cinematicPath?.[0];
    const camera = context.camera;
    if (!shot?.pos || !shot?.look || !camera?.position || !camera.lookAt)
      return;
    const position = Array.isArray(shot.pos) ? shot.pos : shot.pos.toArray();
    const look = Array.isArray(shot.look) ? shot.look : shot.look.toArray();
    camera.position.set(...position);
    camera.lookAt(...look);
    if (
      typeof camera.fov === "number" &&
      !context.params?.fov &&
      camera.fov !== 60
    ) {
      camera.fov = 60;
      call(camera, "updateProjectionMatrix");
    }
  }

  function update(dt) {
    if (flow.state === "title") {
      showTitleCamera();
      return false;
    }
    if (flow.state === "dead") {
      if (context.render?.post) context.render.post.saturation = 0.2;
      return false;
    }
    if (flow.state === "paused") {
      pauseGuard = Math.max(0, pauseGuard - dt);
      if (!pauseGuard && input.pressed("pause"))
        call(menus, "closePanel") || resume();
      return false;
    }
    if (input.pressed("pause")) {
      pause();
      return false;
    }
    run.time += dt;
    if (run.phase === "countdown") {
      run.phaseLeft = Math.max(0, run.phaseLeft - dt);
      if (run.phaseLeft === 0) beginWave();
    } else if (run.phase === "combat") {
      updateSpawns(dt);
      if (!run.remaining && !run.queue.length && !live().length) {
        run.completedWaves = run.wave;
        setPhase("supply", tune.supplySeconds);
      }
    } else if (run.phase === "supply") {
      run.phaseLeft = Math.max(0, run.phaseLeft - dt);
      if (run.phaseLeft === 0) beginWave();
    }
    updateSupply();
    showStatus();
    return true;
  }

  flow = {
    state: "title",
    run,
    flow: tune,
    menus,
    start,
    restart: () => start({ retry: true }),
    pause,
    resume,
    update,
    snapshot() {
      const active = live();
      return {
        state: flow.state,
        phase: run.phase,
        wave: run.wave,
        completedWaves: run.completedWaves,
        time: +run.time.toFixed(2),
        seconds: Math.ceil(run.phaseLeft),
        alive: active.length,
        ground: active.filter((enemy) => enemy.type === "hound").length,
        air: active.filter((enemy) => enemy.type === "gull").length,
        pending: run.queue.length,
        remaining: run.remaining,
        kills: context.combat?.stats?.kills ?? run.kills,
      };
    },
    debug: { beginWave, spawnPosition, live },
  };
  events.on("player:dead", die);
  events.on("enemy:killed", () => {
    if (flow.state === "playing") run.kills++;
  });
  events.on("input:lock", ({ locked }) => {
    if (locked) lockWasAcquired = true;
    else if (
      lockWasAcquired &&
      (flow.state === "playing" || flow.state === "intro")
    )
      pause();
  });
  if (typeof document !== "undefined")
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pause();
    });
  if (typeof window !== "undefined")
    window.addEventListener("keydown", (event) => {
      if (
        (event.code === "Enter" || event.code === "NumpadEnter") &&
        flow.state === "title" &&
        !menus.panelOpen &&
        event.target?.tagName !== "BUTTON"
      ) {
        event.preventDefault();
        startFromGesture();
      }
    });
  call(menus, "applySettings");
  player.enabled = false;
  call(input, "setGameplay", false);
  call(context.weapon, "setVisible", false);
  call(hud, "show", false);
  call(menus, "show", "title");
  showTitleCamera();
  return flow;
}

export { createSurvivalFlow, SURVIVAL_TUNING };
