import test from "node:test";
import assert from "node:assert/strict";
import { Vector3, PerspectiveCamera } from "../src/vendor/three-r180.js";
import { createPlayer } from "../src/player/player.js";
import { createEventBus } from "../src/core/events.js";
import {
  createSurvivalFlow,
  SURVIVAL_TUNING as tune,
} from "../src/game/survival.js";

function setup({ reachable = true, spawns = true } = {}) {
  const events = createEventBus();
  const pressed = new Set();
  const menus = {
    screen: "none",
    show(value) {
      this.screen = value;
    },
    setDead(value) {
      this.dead = value;
    },
    closePanel() {
      return false;
    },
  };
  const context = {
    events,
    params: {},
    rng: () => 0.5,
    player: {
      pos: new Vector3(0, 0, 0),
      eye: new Vector3(0, 1.68, 0),
      alive: true,
      health: 100,
      maxHealth: 100,
      heal(amount) {
        this.health = Math.min(this.maxHealth, this.health + amount);
      },
      reset(start) {
        this.pos.copy(start.pos);
        this.alive = true;
        this.invulnerable = false;
      },
    },
    input: {
      pressed: (key) => pressed.has(key),
      setGameplay(value) {
        this.enabled = value;
      },
      requestLock() {},
      exitLock() {},
    },
    level: {
      playerStart: { pos: new Vector3() },
      supplyPoints: [{ id: "a", pos: new Vector3(1, 0, 0), label: "弹药" }],
      enemySpawns: spawns
        ? ["ground", "air"].flatMap((type) =>
            Array.from({ length: 8 }, (_, index) => {
              const angle =
                ((index + (type === "air" ? 0.5 : 0)) * Math.PI) / 4;
              return {
                type,
                floorId: type,
                pos: new Vector3(
                  Math.sin(angle) * 22,
                  type === "air" ? 6 : 0,
                  Math.cos(angle) * 22,
                ),
              };
            }),
          )
        : [],
    },
    physics: {
      nav: { findPath: () => (reachable ? [new Vector3()] : null) },
      lineOfSight: (from, to) => from.distanceTo(to) < 5,
    },
    enemies: {
      list: [],
      clearCount: 0,
      clear() {
        this.list.length = 0;
        this.clearCount++;
      },
      spawn(type, pos) {
        const enemy = { type, pos, alive: true };
        this.list.push(enemy);
        return enemy;
      },
    },
    combat: {
      stats: { shots: 0, hits: 0, kills: 0 },
      reset() {
        Object.assign(this.stats, { shots: 0, hits: 0, kills: 0 });
      },
    },
    weapon: {
      reserve: 150,
      reset() {
        this.reserve = 150;
      },
      addAmmo(amount) {
        this.reserve += amount;
      },
    },
    hud: {
      setSurvival(value) {
        this.status = value;
      },
      setPrompt(value) {
        this.prompt = value;
      },
    },
    audio: {},
    fx: {},
    render: { post: {} },
  };
  events.on("enemy:killed", () => context.combat.stats.kills++);
  const flow = createSurvivalFlow(context, { menus });
  function step(seconds, key) {
    const count = Math.max(1, Math.ceil(seconds / 0.1));
    if (key) pressed.add(key);
    for (let i = 0; i < count; i++) {
      flow.update(seconds / count);
      pressed.clear();
    }
  }
  function killAll() {
    for (const enemy of context.enemies.list)
      if (enemy.alive) {
        enemy.alive = false;
        events.emit("enemy:killed", { enemy });
      }
  }
  return { context, flow, menus, step, killAll };
}

function enableNearbySpawns(context) {
  const queries = { ground: [], nearest: [], clear: [], reach: [] };
  context.level.arenaBounds = { minX: -30, maxX: 30, minZ: -30, maxZ: 30 };
  context.level.isSpawnClear = (...args) => {
    queries.clear.push(args);
    return true;
  };
  context.physics.groundHeight = (...args) => {
    queries.ground.push(args);
    return 0;
  };
  context.physics.nav.nearestPoint = (point, distance) => {
    queries.nearest.push({ point: point.clone(), distance });
    return point.clone();
  };
  context.physics.nav.canReach = (from, to) => {
    queries.reach.push({ from: from.clone(), to: to.clone() });
    return true;
  };
  return queries;
}

test("title → countdown → four enemies → twelve-second supply → larger wave", () => {
  const { context, flow, step, killAll } = setup();
  assert.equal(flow.state, "title");
  assert.equal(context.input.enabled, false);
  flow.start();
  step(4.9);
  assert.equal(flow.run.wave, 0);
  assert.equal(context.player.invulnerable, true);
  step(0.2);
  assert.equal(flow.state, "playing");
  assert.equal(flow.run.wave, 1);
  assert.equal(context.player.invulnerable, false);
  step(5);
  assert.equal(context.enemies.list.filter((e) => e.alive).length, 4);
  assert.equal(flow.run.queue.length, 0);
  killAll();
  step(0.1);
  assert.equal(flow.run.phase, "supply");
  assert.equal(flow.run.completedWaves, 1);
  assert.equal(flow.run.phaseLeft, 12);
  step(11.8);
  assert.equal(flow.run.wave, 1);
  step(0.3);
  assert.equal(flow.run.wave, 2);
  assert.equal(flow.run.remaining + flow.run.queue.length, 6);
});

test("pause freezes countdown, survival time, and supply cooldown", () => {
  const { flow, step } = setup();
  flow.start();
  step(1);
  flow.pause();
  const time = flow.run.time;
  const countdown = flow.run.phaseLeft;
  step(30);
  assert.equal(flow.run.time, time);
  assert.equal(flow.run.phaseLeft, countdown);
  assert.equal(flow.state, "paused");
  flow.resume();
  step(0.2);
  assert.equal(flow.state, "intro");
  assert.ok(flow.run.phaseLeft < countdown);
});

test("G supply has a reserve cap, independent cooldown, and floor-distance check", () => {
  const { context, flow, step } = setup();
  flow.start({ skipIntro: true });
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, tune.reserveCap);
  assert.ok(flow.run.supplyCooldowns.get("a") > flow.run.time);
  context.weapon.reserve = 10;
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, 10);
  flow.run.supplyCooldowns.clear();
  context.player.pos.y = 5;
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, 10);
  context.player.pos.y = 0;
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, 100);
});

test("large waves obey the live and pending budgets", () => {
  const { context, flow, step } = setup();
  flow.start({ skipIntro: true });
  flow.run.wave = 50;
  flow.debug.beginWave();
  assert.equal(flow.run.remaining + flow.run.queue.length, tune.maxWaveSize);
  step(120);
  const alive = context.enemies.list.filter((e) => e.alive);
  assert.equal(alive.length, tune.maxAlive);
  assert.ok(alive.filter((e) => e.type === "hound").length <= tune.maxGround);
  assert.ok(alive.filter((e) => e.type === "gull").length <= tune.maxAir);
  assert.ok(flow.run.queue.length <= tune.queueLimit);
});

test("unreachable ground entries retry as air without unbounded queue growth", () => {
  const { context, flow, step } = setup({ reachable: false });
  flow.start({ skipIntro: true });
  step(24);
  assert.ok(context.enemies.list.some((e) => e.type === "gull"));
  assert.equal(
    context.enemies.list.some((e) => e.type === "hound"),
    false,
  );
  assert.ok(flow.run.queue.length <= tune.queueLimit);
});

test("no valid spawn holds bounded work instead of creating invalid enemies", () => {
  const { context, flow, step } = setup({ spawns: false });
  flow.start({ skipIntro: true });
  step(180);
  assert.equal(context.enemies.list.length, 0);
  assert.equal(flow.run.queue.length, 4);
  assert.ok(flow.run.queue.every((entry) => Number.isFinite(entry.tries)));
});

test("death records statistics and stops simulation; retry resets the existing systems", () => {
  const { context, flow, menus, step } = setup();
  flow.start({ skipIntro: true });
  step(3);
  Object.assign(context.combat.stats, { shots: 10, hits: 4, kills: 2 });
  context.events.emit("player:dead", {});
  assert.equal(flow.state, "dead");
  assert.equal(menus.screen, "dead");
  assert.equal(menus.dead.kills, 2);
  assert.equal(menus.dead.accuracy, 0.4);
  assert.equal(flow.run.queue.length, 0);
  const time = flow.run.time;
  assert.equal(flow.update(1), false);
  assert.equal(flow.run.time, time);
  flow.restart();
  assert.equal(context.enemies.clearCount, 2);
  assert.equal(context.enemies.list.length, 0);
  assert.equal(flow.run.retries, 1);
  assert.equal(flow.run.wave, 0);
  assert.equal(context.weapon.reserve, 150);
  assert.equal(context.input.enabled, true);
});

test("an Escape-triggered pointer unlock cannot immediately resume the same frame", () => {
  const { context, flow, step } = setup();
  flow.start({ skipIntro: true });
  context.events.emit("input:lock", { locked: true });
  context.events.emit("input:lock", { locked: false });
  step(0.1, "pause");
  assert.equal(flow.state, "paused");
  step(0.4);
  step(0.1, "pause");
  assert.equal(flow.state, "playing");
});

test("twenty complete waves keep live and pending work bounded", () => {
  const { context, flow, step, killAll } = setup();
  flow.start({ skipIntro: true });
  for (let wave = 1; wave <= 20; wave++) {
    assert.equal(flow.run.wave, wave);
    let ticks = 0;
    while (flow.run.phase === "combat" && ticks++ < 1000) {
      step(0.5);
      assert.ok(
        context.enemies.list.filter((e) => e.alive).length <= tune.maxAlive,
      );
      assert.ok(flow.run.queue.length <= tune.queueLimit);
      killAll();
    }
    assert.equal(flow.run.phase, "supply");
    assert.equal(flow.run.completedWaves, wave);
    // Mock corpses are pruned here; the actual engine uses fixed reusable enemy pools.
    context.enemies.list = context.enemies.list.filter((e) => e.alive);
    step(tune.supplySeconds + 0.1);
  }
  assert.equal(flow.run.wave, 21);
});

test("medical supplies heal health, preserve ammo, and keep an independent cooldown", () => {
  const { context, flow, step } = setup();
  context.level.supplyPoints.push({
    id: "medical",
    kind: "health",
    label: "医疗补给",
    pos: new Vector3(-2, 0, 0),
  });
  flow.start({ skipIntro: true });
  context.player.pos.set(-2, 0, 0);
  context.player.eye.set(-2, 1.68, 0);
  context.player.health = 60;
  step(0.1, "interact");
  assert.equal(context.player.health, 100);
  assert.equal(context.weapon.reserve, 150);
  assert.ok(flow.run.supplyCooldowns.get("medical") > flow.run.time);
  assert.equal(flow.run.supplyCooldowns.has("a"), false);
  flow.run.supplyCooldowns.clear();
  step(0.1, "interact");
  assert.equal(
    flow.run.supplyCooldowns.has("medical"),
    false,
    "full health does not waste a supply cooldown",
  );
});

test("supply interaction cannot reach through solid cover", () => {
  const { context, flow, step } = setup();
  flow.start({ skipIntro: true });
  context.physics.lineOfSight = () => false;
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, 150);
  assert.equal(flow.run.supplyCooldowns.size, 0);
});

test("G prioritizes ladder mounting over supplies, and a mounted ladder shows climbing controls", () => {
  const { context, flow, step } = setup();
  flow.start({ skipIntro: true });
  context.player.nearLadder = () => ({ label: "攀爬西直梯", key: "G" });
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, 150);
  assert.equal(flow.run.supplyCooldowns.size, 0);
  assert.match(context.hud.prompt, /挂梯后 W \/ S/);
  context.player.climbing = true;
  step(0.1, "interact");
  assert.match(context.hud.prompt, /Space 松手/);
  assert.equal(context.weapon.reserve, 150);
  context.player.climbing = false;
  context.player.nearLadder = () => null;
  step(0.1, "interact");
  assert.equal(context.weapon.reserve, tune.reserveCap);
});

test("spawn checks reuse layered component reachability without a full path search", () => {
  const { context, flow } = setup();
  let pathCalls = 0;
  context.physics.nav.canReach = () => true;
  context.physics.nav.findPath = () => {
    pathCalls++;
    throw Error("spawn candidates do not need A*");
  };
  assert.ok(flow.debug.spawnPosition("hound"));
  assert.equal(pathCalls, 0);
  context.physics.nav.canReach = () => false;
  assert.equal(flow.debug.spawnPosition("hound"), null);
});

test("nearby ground fallback checks support, layer, clearance and reachability within a bounded ring", () => {
  const { context, flow } = setup({ spawns: false });
  const queries = enableNearbySpawns(context);
  context.player.pos.y = 8.5;
  context.physics.groundHeight = (...args) => {
    queries.ground.push(args);
    return 8.5;
  };
  const point = flow.debug.spawnPosition("hound");
  assert.ok(point?.id.startsWith("near-hound-"));
  assert.equal(point.pos.y, 8.5);
  const distance = point.pos.distanceTo(context.player.pos);
  assert.ok(
    distance >= tune.spawnMinDistance && distance <= tune.spawnMaxDistance,
  );
  assert.equal(
    queries.ground.length,
    24,
    "two twelve-point rings bound the support work",
  );
  assert.equal(queries.nearest.length, 24);
  assert.ok(
    queries.nearest.every(
      (query) => query.distance === 1.2 && query.point.y === 8.5,
    ),
  );
  assert.ok(
    queries.clear.every(
      (query) => query[1] === 8.5 && query[3] === 0.38 && query[4] === 1.65,
    ),
  );
  assert.ok(
    queries.reach.every((query) => query.from.y === 8.5 && query.to.y === 8.5),
  );
  context.enemies.list.push({
    alive: true,
    type: "hound",
    pos: point.pos.clone(),
  });
  const next = flow.debug.spawnPosition("hound");
  assert.ok(
    next && next.pos.distanceTo(point.pos) >= 2.5,
    "fallback spawned inside a living enemy",
  );
});

test("nearby ground fallback rejects holes, absent nav points, obstruction and disconnected layers", async (t) => {
  for (const [name, configure] of [
    [
      "missing floor",
      (context) => {
        context.physics.groundHeight = () => -Infinity;
      },
    ],
    [
      "no nearby navigation",
      (context) => {
        context.physics.nav.nearestPoint = () => null;
      },
    ],
    [
      "blocked body",
      (context) => {
        context.level.isSpawnClear = () => false;
      },
    ],
    [
      "disconnected floor",
      (context) => {
        context.physics.nav.canReach = () => false;
      },
    ],
    [
      "nav snapping too close",
      (context) => {
        context.physics.nav.nearestPoint = () => new Vector3(0, 0, 10);
      },
    ],
    [
      "nav snapping too far",
      (context) => {
        context.physics.nav.nearestPoint = () => new Vector3(0, 0, 26);
      },
    ],
  ])
    await t.test(name, () => {
      const { context, flow } = setup({ spawns: false });
      enableNearbySpawns(context);
      configure(context);
      assert.equal(flow.debug.spawnPosition("hound"), null);
    });
});

test("nearby air fallback lifts above ground while respecting body clearance and the 3D distance budget", () => {
  const { context, flow } = setup({ spawns: false });
  const queries = enableNearbySpawns(context);
  context.physics.groundHeight = (...args) => {
    queries.ground.push(args);
    return 5;
  };
  const point = flow.debug.spawnPosition("gull");
  assert.ok(point?.id.startsWith("near-gull-"));
  assert.equal(
    point.pos.y,
    7,
    "air spawn sits at least two metres above local support",
  );
  assert.ok(point.pos.distanceTo(context.player.pos) <= tune.spawnMaxDistance);
  assert.equal(queries.ground.length, 24);
  assert.ok(queries.clear.every((query) => query[3] === 0.8 && query[4] === 2));
  context.physics.canStand = () => false;
  assert.equal(
    flow.debug.spawnPosition("gull"),
    null,
    "a thin overhead slab absent from box proxies still rejects air spawns",
  );
  context.physics.canStand = () => true;
  context.level.isSpawnClear = () => false;
  assert.equal(
    flow.debug.spawnPosition("gull"),
    null,
    "blocked air volume must be rejected",
  );
  context.level.isSpawnClear = () => true;
  context.physics.groundHeight = () => 19;
  assert.equal(
    flow.debug.spawnPosition("gull"),
    null,
    "air candidates above the height budget must be rejected",
  );
});

test("fixed and nearby points both enforce the actual distance and live-enemy separation budgets", () => {
  const { context, flow } = setup({ spawns: false });
  for (const [type, y] of [
    ["ground", 0],
    ["air", 6],
  ]) {
    context.level.enemySpawns = [
      { type, pos: new Vector3(10, y, 0) },
      { type, pos: new Vector3(26, y, 0) },
      { type, pos: new Vector3(18, y, 0) },
    ];
    if (type === "air")
      context.level.enemySpawns.push({ type, pos: new Vector3(24, 10, 0) });
    context.enemies.list = [
      {
        alive: true,
        type: type === "ground" ? "hound" : "gull",
        pos: new Vector3(19, y, 0),
      },
    ];
    assert.equal(
      flow.debug.spawnPosition(type === "ground" ? "hound" : "gull"),
      null,
    );
    context.enemies.list[0].alive = false;
    const point = flow.debug.spawnPosition(
      type === "ground" ? "hound" : "gull",
    );
    assert.ok(point && point.pos.x === 18);
    assert.ok(
      point.pos.distanceTo(context.player.pos) >= tune.spawnMinDistance,
    );
    assert.ok(
      point.pos.distanceTo(context.player.pos) <= tune.spawnMaxDistance,
    );
  }
  context.level.enemySpawns = [];
  context.enemies.list = [];
  const queries = enableNearbySpawns(context);
  context.level.arenaBounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  assert.equal(flow.debug.spawnPosition("hound"), null);
  assert.equal(flow.debug.spawnPosition("gull"), null);
  assert.equal(
    queries.ground.length,
    0,
    "rings outside arena bounds should perform no support query",
  );
});

test("unreachable nearby ground entries recover as nearby air while keeping bounded work", () => {
  const { context, flow, step } = setup({ spawns: false });
  enableNearbySpawns(context);
  context.physics.nav.canReach = () => false;
  flow.start({ skipIntro: true });
  step(24);
  const alive = context.enemies.list.filter((enemy) => enemy.alive);
  assert.equal(alive.length, tune.maxAir);
  assert.ok(alive.every((enemy) => enemy.type === "gull"));
  assert.ok(
    alive.every(
      (enemy) =>
        enemy.pos.distanceTo(context.player.pos) >= tune.spawnMinDistance &&
        enemy.pos.distanceTo(context.player.pos) <= tune.spawnMaxDistance,
    ),
  );
  assert.ok(flow.run.queue.length <= tune.queueLimit);
});

test("title camera frames the lockdown zone and real player.reset restores the gameplay camera", () => {
  const { context, menus } = setup();
  context.camera = new PerspectiveCamera(74, 1.7, 0.1, 500);
  context.level.cinematicPath = [
    { pos: [-92, 6.8, 18], look: [-72, 1.2, -20] },
  ];
  context.level.playerStart = {
    pos: new Vector3(-88, 0.44, -14),
    yaw: -Math.PI / 2,
  };
  context.player = createPlayer(context);
  const flow = createSurvivalFlow(context, { menus });
  assert.deepEqual(context.camera.position.toArray(), [-92, 6.8, 18]);
  assert.equal(context.camera.fov, 60);
  flow.start();
  assert.deepEqual(context.camera.position.toArray(), [-88, 2.12, -14]);
  assert.equal(context.camera.fov, context.player.baseFov);
  const position = context.camera.position.clone();
  flow.update(0.1);
  assert.deepEqual(
    context.camera.position.toArray(),
    position.toArray(),
    "countdown must not keep forcing the cinematic camera",
  );
});
