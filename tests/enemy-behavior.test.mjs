import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "../src/vendor/three-r180.js";
import { createEnemies, ENEMY_TUNING } from "../src/enemies/enemies.js";
import { createEventBus } from "../src/core/events.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";

async function setup() {
  const damage = [],
    shots = [],
    alerts = [],
    fires = [];
  const context = {
    params: {},
    events: createEventBus(),
    scene: new Scene(),
    mats: FALLBACKS.mats(),
    fx: FALLBACKS.fx(),
    audio: FALLBACKS.audio(),
    render: {},
    player: {
      pos: new Vector3(0, 0, 20),
      eye: new Vector3(0, 1.68, 20),
      vel: new Vector3(),
      alive: true,
      damage(amount) {
        damage.push(amount);
      },
    },
    level: { coverPoints: [] },
    physics: {
      lineOfSight: () => true,
      groundHeight: () => 0,
      raycast: () => null,
      nav: {
        isWalkable: () => true,
        canReach: () => true,
        findPath: (from, to) => [to.clone()],
        randomPoint: (from) => from.clone(),
      },
    },
    combat: {
      enemyShot(origin, direction, options) {
        shots.push({
          origin: origin.clone(),
          direction: direction.clone(),
          ...options,
        });
        return false;
      },
    },
  };
  context.events.on("enemy:alert", (event) => alerts.push(event));
  context.events.on("enemy:fire", (event) => fires.push(event));
  context.enemies = await createEnemies(context);
  const step = (seconds) => {
    for (let i = 0; i < Math.ceil(seconds * 60); i++)
      context.enemies.update(1 / 60);
  };
  const playerAt = (x, y, z) => {
    context.player.pos.set(x, y, z);
    context.player.eye.set(x, y + 1.68, z);
  };
  return { context, damage, shots, alerts, fires, step, playerAt };
}

for (const type of ["hound", "gull"]) {
  test(`${type} cannot first spot the player beyond 26 m but reacts nearby`, async () => {
    const { context, step, playerAt, alerts } = await setup();
    const enemy = context.enemies.spawn(
      type,
      new Vector3(0, type === "gull" ? 4 : 0, 0),
      { yaw: 0, patrolRadius: 0 },
    );
    playerAt(0, 0, 27);
    step(0.8);
    assert.equal(enemy.mode, "patrol");
    assert.equal(enemy.los, false);
    assert.equal(alerts.length, 0);
    playerAt(0, 0, 20);
    step(0.7);
    assert.equal(enemy.mode, "engage");
    assert.ok(alerts.length > 0);
    context.enemies.clear();
  });
}

test("weapon, explosion, direct alert and damage cannot expand the awareness radius", async () => {
  const { context, playerAt } = await setup();
  playerAt(0, 0, 0);
  const near = context.enemies.spawn("hound", new Vector3(0, 0, 21), {
    patrolRadius: 0,
  });
  const far = context.enemies.spawn("hound", new Vector3(0, 0, 23), {
    patrolRadius: 0,
  });
  const distant = context.enemies.spawn("hound", new Vector3(0, 0, 30), {
    patrolRadius: 0,
  });
  context.events.emit("weapon:fire", { origin: context.player.pos });
  assert.equal(near.mode, "investigate");
  assert.equal(far.mode, "patrol");
  context.events.emit("explosion", { pos: context.player.pos });
  assert.equal(far.mode, "patrol");
  context.enemies.alert(context.player.pos, 90);
  assert.equal(far.mode, "patrol");
  distant.damage(1, distant.pos, new Vector3(0, 0, 1));
  assert.equal(distant.mode, "patrol");
  context.enemies.clear();
});

test("rallies stop at 12 m and cannot recruit an ally outside the player's sight radius", async () => {
  const { context, playerAt } = await setup();
  playerAt(0, 0, 0);
  const source = context.enemies.spawn("hound", new Vector3(0, 0, 20), {
    patrolRadius: 0,
  });
  const nearby = context.enemies.spawn("hound", new Vector3(8, 0, 20), {
    patrolRadius: 0,
  });
  const tooFar = context.enemies.spawn("hound", new Vector3(13, 0, 20), {
    patrolRadius: 0,
  });
  const outside = context.enemies.spawn("hound", new Vector3(0, 0, 28), {
    patrolRadius: 0,
  });
  context.enemies.debug.ctx.rally(source.pos, 100, context.player.pos, source);
  assert.equal(nearby.mode, "investigate");
  assert.equal(tooFar.mode, "patrol");
  assert.equal(outside.mode, "patrol");
  context.enemies.clear();
});

for (const type of ["hound", "gull"]) {
  test(`${type} ignores a distant spawn target and cancels attacks before forgetting a fleeing player`, async () => {
    const { context, playerAt, step, shots, fires } = await setup();
    playerAt(0, 0, 60);
    const enemy = context.enemies.spawn(
      type,
      new Vector3(0, type === "gull" ? 4 : 0, 0),
      { state: "alert", target: context.player.pos, patrolRadius: 0 },
    );
    assert.equal(enemy.mode, "patrol");
    assert.deepEqual(enemy.lastKnown.toArray(), enemy.pos.toArray());
    playerAt(0, 0, 12);
    enemy.mode = "engage";
    enemy.modeSeen = "engage";
    enemy.lastKnown.copy(context.player.pos);
    enemy.hasToken = true;
    context.enemies.debug.ctx.tokens = 1;
    enemy.es = "burst";
    enemy.atk = "burst";
    enemy.esT = enemy.atkT = 0;
    enemy.shots = 3;
    playerAt(0, 0, 60);
    step(1 / 60);
    assert.equal(enemy.hasToken, false);
    assert.equal(
      shots.length + fires.length,
      0,
      "out-of-range burst continued firing",
    );
    step(ENEMY_TUNING.forgetOutsideSeconds + 0.05);
    assert.equal(enemy.mode, "patrol");
    assert.ok(
      enemy.lastKnown.distanceTo(enemy.pos) < 1,
      "remembered the remote player after disengaging",
    );
    assert.ok(
      enemy.home.distanceTo(enemy.pos) < 1,
      "patrol anchor kept the remote chase destination",
    );
    for (const waypoint of enemy.path || [])
      assert.ok(
        waypoint.distanceTo(enemy.pos) < 1,
        "patrol retained a chase waypoint",
      );
    assert.equal(context.enemies.debug.ctx.tokens, 0);
    context.enemies.clear();
  });
}

test("near Hound bursts and lunges apply increased damage with a shorter readable attack cycle", async () => {
  const { context, playerAt, shots, damage, step } = await setup();
  const hound = context.enemies.spawn("hound", new Vector3(), {
    patrolRadius: 0,
    yaw: 0,
  });
  playerAt(0, 0, 12);
  hound.mode = hound.modeSeen = "engage";
  hound.es = "burst";
  hound.shots = 1;
  hound.esT = 0;
  step(1 / 60);
  assert.equal(shots[0]?.damage, 8);
  assert.equal(shots[0]?.range, 26);
  assert.ok(hound.cool >= 1.1 && hound.cool <= 1.8);
  assert.ok(
    ENEMY_TUNING.hound.telegraph >= 0.3 && ENEMY_TUNING.hound.telegraph < 0.5,
  );
  playerAt(0, 0, 1);
  hound.es = "lunge";
  hound.esT = 0.2;
  hound.speed = 0;
  step(1 / 60);
  assert.ok(damage.includes(24));
  assert.equal(hound.lungeCd, 2.6);
  context.enemies.clear();
});

test("losing sight nearby expires the last known target after a short search", async () => {
  const { context, step, playerAt } = await setup();
  playerAt(0, 0, 12);
  const hound = context.enemies.spawn("hound", new Vector3(), {
    patrolRadius: 0,
    yaw: 0,
  });
  step(0.7);
  assert.equal(hound.mode, "engage");
  context.physics.lineOfSight = () => false;
  step(2.3);
  assert.equal(hound.mode, "search");
  step(4.6);
  assert.equal(hound.mode, "patrol");
  assert.ok(hound.lastKnown.distanceTo(hound.pos) < 1);
  context.enemies.clear();
});

test("Gull projectiles deal 11 damage and reset to the shorter burst cooldown", async () => {
  const { context, playerAt, damage, step } = await setup();
  playerAt(0, 0, 12);
  const gull = context.enemies.spawn("gull", new Vector3(0, 4, 0), {
    patrolRadius: 0,
    yaw: 0,
  });
  gull.mode = "engage";
  gull.atk = "burst";
  gull.shots = 1;
  gull.atkT = 0;
  step(1 / 60);
  assert.ok(gull.cool >= 1.2 && gull.cool <= 2);
  assert.ok(
    ENEMY_TUNING.gull.telegraph >= 0.3 && ENEMY_TUNING.gull.telegraph < 0.55,
  );
  context.enemies.debug.ctx.fireBolt(
    new Vector3(0, 1, 11.7),
    new Vector3(0, 0, 1),
  );
  step(1 / 60);
  assert.ok(damage.includes(11));
  context.enemies.clear();
});

test("attack tokens start faster while never allowing more than three concurrent attacks", async () => {
  const { context, playerAt } = await setup();
  playerAt(0, 0, 12);
  const enemies = Array.from({ length: 6 }, (_, i) =>
    context.enemies.spawn("hound", new Vector3(i, 0, 0), { patrolRadius: 0 }),
  );
  const brain = context.enemies.debug.ctx;
  assert.equal(brain.requestToken(enemies[0]), true);
  brain.t += 0.81;
  assert.equal(brain.requestToken(enemies[1]), true);
  brain.t += 0.81;
  assert.equal(brain.requestToken(enemies[2]), true);
  brain.t += 0.81;
  assert.equal(brain.requestToken(enemies[3]), false);
  assert.equal(brain.tokens, 3);
  context.enemies.clear();
});

test("both enemy weapons aim at the exposed eye when the player leans", async () => {
  const { context, playerAt, step, shots } = await setup();
  playerAt(0, 0, 4);
  context.player.lean = 1;
  context.player.eye.x = 0.7;
  const hound = context.enemies.spawn("hound", new Vector3(), {
    patrolRadius: 0,
    yaw: 0,
  });
  hound.mode = hound.modeSeen = "engage";
  hound.es = "burst";
  hound.shots = 1;
  hound.esT = 0;
  hound.exposure = 1;
  step(1 / 60);
  assert.ok(
    shots[0]?.direction.x > 0.1,
    "Hound still aimed at the hidden body column",
  );
  assert.ok(
    shots[0]?.direction.y > 0.08,
    "Hound did not aim up at the exposed head",
  );
  context.enemies.clear();
  playerAt(0, 2.32, 4);
  context.player.lean = 1;
  context.player.eye.x = 0.7;
  const gull = context.enemies.spawn("gull", new Vector3(0, 4, 0), {
    patrolRadius: 0,
    yaw: 0,
  });
  gull.mode = "engage";
  gull.atk = "burst";
  gull.shots = 1;
  gull.atkT = 0;
  gull.exposure = 1;
  gull.lead = 0;
  const fireBolt = context.enemies.debug.ctx.fireBolt;
  let direction;
  context.enemies.debug.ctx.fireBolt = (origin, dir, enemy) => {
    direction = dir.clone();
    fireBolt(origin, dir, enemy);
  };
  step(1 / 60);
  assert.ok(direction?.x > 0.12, "Gull still aimed at the hidden body column");
  assert.ok(direction.y > -0.04, "Gull aimed below the exposed eye");
  context.enemies.clear();
});

test("a swept Gull bolt hits only the displaced exposed head and respects its finite step", async () => {
  const { context, playerAt, damage, step } = await setup();
  playerAt(0, 0, 0);
  context.player.lean = 1;
  context.player.eye.x = 0.48;
  // x=.71 misses the body's x=0 capsule and passes .23 m from the exposed
  // head: outside its .18 m centre-ray sphere, inside head + .08 m bolt.
  context.enemies.debug.ctx.fireBolt(
    new Vector3(0.71, 1.68, 2),
    new Vector3(0, 0, -1),
  );
  step(1 / 60);
  assert.equal(damage.length, 0, "finite sweep must not hit the head early");
  step(1 / 60);
  assert.deepEqual(
    damage,
    [11],
    "grazing the displaced head should deal bolt damage",
  );
  assert.equal(context.enemies.debug.bolts.filter((bolt) => bolt.on).length, 0);

  context.player.lean = 0;
  context.enemies.debug.ctx.fireBolt(
    new Vector3(0.71, 1.68, 2),
    new Vector3(0, 0, -1),
  );
  step(0.1);
  assert.deepEqual(
    damage,
    [11],
    "returning behind cover must remove the displaced head target",
  );
  context.enemies.clear();
});

test("a world wall truncates a Gull bolt before the exposed head while the body remains hittable", async () => {
  const { context, playerAt, damage, step } = await setup();
  playerAt(0, 0, 0);
  context.player.lean = 1;
  context.player.eye.x = 0.48;
  // A real double-sided ballistic wall lies between this bolt and the head.
  context.physics = createCampusPhysics(
    context,
    {},
    {
      triangles: [
        -2, 0, 0.6, 2, 0, 0.6, 2, 3, 0.6, -2, 0, 0.6, 2, 3, 0.6, -2, 3, 0.6,
      ],
    },
  );
  const impacts = [];
  context.events.on("impact", (event) =>
    impacts.push({ ...event, point: event.point.clone() }),
  );
  context.enemies.debug.ctx.fireBolt(
    new Vector3(0.48, 1.68, 1),
    new Vector3(0, 0, -1),
  );
  step(1 / 60);
  assert.equal(
    damage.length,
    0,
    "the wall must stop the bolt before it reaches the exposed head",
  );
  assert.ok(impacts.some((impact) => Math.abs(impact.point.z - 0.6) < 1e-6));
  assert.equal(context.enemies.debug.bolts.filter((bolt) => bolt.on).length, 0);

  // Keep the original physical body target: a low, unobstructed sweep from
  // this side of the wall still hits even though the player is leaning.
  context.enemies.debug.ctx.fireBolt(
    new Vector3(0, 0.7, 0.4),
    new Vector3(0, 0, -1),
  );
  step(1 / 60);
  assert.deepEqual(damage, [11]);
  context.enemies.clear();
});
