import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "../src/vendor/three-r180.js";
import { createEnemies } from "../src/enemies/enemies.js";
import { createCombat } from "../src/combat/combat.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { createEventBus } from "../src/core/events.js";
import { createRandom } from "../src/core/random.js";
import { FALLBACKS } from "../src/core/fallbacks.js";

function floor(y) {
  return [
    -55,
    y,
    -48,
    -55,
    y,
    -39,
    -45,
    y,
    -39,
    -55,
    y,
    -48,
    -45,
    y,
    -39,
    -45,
    y,
    -48,
  ];
}

async function setup(extra = {}) {
  const events = createEventBus();
  const on = events.on.bind(events);
  let subscriptions = 0;
  events.on = (name, handler) => {
    subscriptions++;
    const off = on(name, handler);
    return () => {
      subscriptions--;
      off();
    };
  };
  const audioLoops = new Set();
  const context = {
    params: {},
    rng: createRandom(53),
    events,
    scene: new Scene(),
    mats: FALLBACKS.mats(),
    fx: FALLBACKS.fx(),
    render: {},
    audio: {
      loop() {
        const loop = {
          setPos() {},
          setGain() {},
          setPitch() {},
          stop() {
            audioLoops.delete(loop);
          },
        };
        audioLoops.add(loop);
        return loop;
      },
    },
    combat: { enemyShot: () => false },
    player: {
      pos: new Vector3(-49.5, 0.4, -44),
      eye: new Vector3(-49.5, 2.08, -44),
      vel: new Vector3(),
      alive: true,
      damage() {},
    },
    level: { coverPoints: [] },
  };
  context.physics = createCampusPhysics(context, {
    bounds: { minX: -55, maxX: -45, minZ: -48, maxZ: -39 },
    arenaBounds: { minX: -55, maxX: -45, minZ: -48, maxZ: -39 },
    navRoutes: [],
    floorTriangles: [...floor(0.4), ...floor(8.5)],
    ...extra,
  });
  context.enemies = await createEnemies(context);
  return { context, audioLoops, subscriptions: () => subscriptions };
}

function resources(scene) {
  const objects = new Set(),
    geometries = new Set(),
    materials = new Set();
  scene.traverse((object) => {
    objects.add(object);
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    for (const material of list) materials.add(material);
  });
  return { objects, geometries, materials };
}

test("a stationary upper-floor Hound keeps its feet and body on its spawn layer", async () => {
  const { context } = await setup();
  const hound = context.enemies.spawn("hound", new Vector3(-49.5, 8.525, -44), {
    passive: true,
    patrolRadius: 0,
  });
  assert.equal(hound.pos.y, 8.5);
  for (const foot of hound.feet)
    assert.ok(
      Math.abs(foot.p.y - 8.5) < 0.05,
      `initial foot fell to ${foot.p.y}`,
    );
  const initialBodyHeight = hound.rig.bones.body.position.y;
  let lowestBodyHeight = initialBodyHeight;
  for (let frame = 0; frame < 120; frame++) {
    context.enemies.update(1 / 60);
    lowestBodyHeight = Math.min(
      lowestBodyHeight,
      hound.rig.bones.body.position.y,
    );
    for (const foot of hound.feet)
      assert.ok(
        Math.abs(foot.p.y - 8.5) < 0.1,
        `foot left upper layer at frame ${frame}`,
      );
  }
  assert.ok(
    lowestBodyHeight > initialBodyHeight - 0.2,
    `body sank ${initialBodyHeight - lowestBodyHeight} m through the upper slab`,
  );
  assert.ok(hound.headPos.y > 8.5, "sensor/head ended below the upper floor");
  context.enemies.clear();
});

test("a Hound with no authored support retains finite spawn and foot positions", async () => {
  const { context } = await setup();
  const spawn = new Vector3(-40, 6, -44);
  assert.equal(context.physics.groundHeight(spawn.x, spawn.z, 7), -Infinity);
  const hound = context.enemies.spawn("hound", spawn, {
    passive: true,
    patrolRadius: 0,
  });
  assert.equal(hound.pos.y, spawn.y);
  for (const foot of hound.feet)
    assert.ok(Number.isFinite(foot.p.y), "unsupported foot received -Infinity");
  context.enemies.update(1 / 60);
  assert.ok(Number.isFinite(hound.pos.x + hound.pos.y + hound.pos.z));
  assert.ok(Number.isFinite(hound.headPos.y));
  context.enemies.clear();
});

test("ground pursuit cannot cross a wall missed by the chest-height feeler", async () => {
  const { context } = await setup({
    colliders: [{
      minX: -52, maxX: -47, minY: 1.1, maxY: 3.2, minZ: -44.1, maxZ: -44,
      walkable: false, surface: "concrete",
    }],
  });
  context.physics.nav = {
    isWalkable: () => true,
    canReach: () => true,
    findPath: (from, to) => [to.clone()],
    randomPoint: (from) => from.clone(),
  };
  context.player.pos.set(-49.5, 0.4, -42);
  context.player.eye.set(-49.5, 2.08, -42);
  const hound = context.enemies.spawn("hound", new Vector3(-49.5, 0.4, -46), { patrolRadius: 0 });
  hound.mode = hound.modeSeen = "engage";
  hound.lastKnown.copy(context.player.pos);
  hound.issueMoveOrder(context.player.pos, context.player.pos);
  for (let frame = 0; frame < 120; frame++) context.enemies.update(1 / 60);
  assert.ok(hound.pos.z < -44.25, `enemy crossed the solid wall to z=${hound.pos.z}`);
  context.enemies.clear();
});

test("25 enemy wave resets retain the same objects, geometry, materials and listeners", async () => {
  const { context, audioLoops, subscriptions } = await setup();
  const before = resources(context.scene),
    initialSubscriptions = subscriptions();
  for (let retry = 0; retry < 25; retry++) {
    assert.ok(
      context.enemies.spawn("gull", new Vector3(-50, 12, -44), {
        passive: true,
        patrolRadius: 0,
      }),
    );
    assert.ok(
      context.enemies.spawn("hound", new Vector3(-49.5, 8.525, -44), {
        passive: true,
        patrolRadius: 0,
      }),
    );
    context.enemies.update(1 / 60);
    context.enemies.clear();
    assert.equal(context.enemies.list.length, 0);
    assert.equal(audioLoops.size, 0, `audio loop leaked on retry ${retry}`);
    assert.equal(
      context.enemies.debug.bolts.filter((bolt) => bolt.on).length,
      0,
    );
    assert.equal(context.enemies.debug.wrecks.length, 0);
    assert.equal(context.enemies.debug.ctx.tokens, 0);
  }
  const after = resources(context.scene);
  for (const kind of ["objects", "geometries", "materials"]) {
    assert.equal(after[kind].size, before[kind].size, `${kind} count grew`);
    for (const resource of after[kind])
      assert.ok(
        before[kind].has(resource),
        `${kind} were recreated during retry`,
      );
  }
  assert.equal(subscriptions(), initialSubscriptions);
  assert.ok(context.enemies.debug.gulls.every((enemy) => !enemy.active));
  assert.ok(context.enemies.debug.hounds.every((enemy) => !enemy.active));
});

test("player shots from an upper-floor eye hit the actual Hound head and body", async () => {
  const { context } = await setup();
  context.combat = createCombat(context);
  const hound = context.enemies.spawn("hound", new Vector3(-49.5, 8.525, -44), {
    passive: true,
    patrolRadius: 0,
    yaw: 0,
  });
  const health = hound.hp;
  context.player.pos.set(-49.5, 8.5, -40);
  context.player.eye.copy(context.player.pos).add(new Vector3(0, 1.68, 0));
  let direction = hound.headPos.clone().sub(context.player.eye).normalize();
  let hit = context.combat.playerShot(context.player.eye, direction, {
    damage: 10,
  });
  assert.equal(hit?.enemy, hound);
  assert.equal(hit.part, "weak");
  assert.equal(
    hound.hp,
    health - 22,
    "head shot applies the weak-point multiplier",
  );

  context.player.pos.set(-53, 8.5, -44);
  context.player.eye.copy(context.player.pos).add(new Vector3(0, 1.68, 0));
  const body = hound.rig.bones.body.getWorldPosition(new Vector3());
  direction = body.sub(context.player.eye).normalize();
  hit = context.combat.playerShot(context.player.eye, direction, {
    damage: 10,
  });
  assert.equal(hit?.enemy, hound);
  assert.equal(hit.part, "body");
  assert.equal(hound.hp, health - 32);
  assert.deepEqual(context.combat.stats, { shots: 2, hits: 2, kills: 0 });
  context.enemies.clear();
});

test("the upper floor blocks a player shot before it reaches a Hound on that floor", async () => {
  const { context } = await setup();
  context.combat = createCombat(context);
  const hound = context.enemies.spawn("hound", new Vector3(-49.5, 8.525, -44), {
    passive: true,
    patrolRadius: 0,
    yaw: 0,
  });
  const health = hound.hp;
  context.player.pos.set(-49.5, 0.4, -44);
  context.player.eye.copy(context.player.pos).add(new Vector3(0, 1.68, 0));
  const direction = hound.headPos.clone().sub(context.player.eye).normalize();
  // The real enemy hitbox exists on the ray; the world hit must take priority.
  assert.equal(
    context.enemies.raycast(context.player.eye, direction, 30)?.enemy,
    hound,
  );
  const hit = context.combat.playerShot(context.player.eye, direction, {
    damage: 100,
  });
  assert.ok(hit);
  assert.equal(hit.enemy, null);
  assert.ok(Math.abs(hit.point.y - 8.5) < 1e-6);
  assert.equal(
    hound.hp,
    health,
    "a shot stopped by the slab cannot damage the enemy",
  );
  assert.deepEqual(context.combat.stats, { shots: 1, hits: 0, kills: 0 });
  context.enemies.clear();
});
