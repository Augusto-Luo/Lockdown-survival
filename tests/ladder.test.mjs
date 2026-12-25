import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { createEventBus } from "../src/core/events.js";
import { createPlayer } from "../src/player/player.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { createLadderController } from "../src/player/ladder.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";

const floor = (y, x0 = -4, x1 = 4, z0 = -4, z1 = 4) => [
  x0,
  y,
  z0,
  x0,
  y,
  z1,
  x1,
  y,
  z1,
  x0,
  y,
  z0,
  x1,
  y,
  z1,
  x1,
  y,
  z0,
];
const down = (triangles) => {
  const out = [];
  for (let i = 0; i < triangles.length; i += 9)
    out.push(
      ...triangles.slice(i, i + 3),
      ...triangles.slice(i + 6, i + 9),
      ...triangles.slice(i + 3, i + 6),
    );
  return out;
};
const ladder = {
  id: "测试直梯",
  x: 0,
  z: 0,
  bottom: 0,
  top: 4,
  exitX: 0,
  exitZ: -1.5,
  radius: 0.72,
};
function setup(map, ballistic = null) {
  const keys = new Set();
  const context = {
    params: {},
    camera: new PerspectiveCamera(74, 1.7, 0.08, 300),
    events: createEventBus(),
    render: { post: {} },
    level: { ladders: map.ladders, killY: -30 },
    input: {
      move: { x: 0, y: 0 },
      look: { dx: 0, dy: 0 },
      lean: 0,
      pressed: (key) => keys.has(key),
    },
  };
  context.physics = createCampusPhysics(context, map, ballistic);
  context.player = createPlayer(context);
  const start = map.ladders[0];
  context.player.reset({
    pos: new Vector3(
      start.x,
      context.physics.groundHeight(start.x, start.z, start.bottom + 0.42),
      start.z,
    ),
    yaw: 0,
  });
  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      context.player.update(1 / 60);
      keys.clear();
      assert.ok(context.player.pos.toArray().every(Number.isFinite));
    }
  };
  const press = (key) => keys.add(key);
  return { context, step, press };
}
const synthetic = (extra) => ({
  bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 },
  floorTriangles: [...floor(0), ...floor(4, -2, 2, -3, -1)],
  ladders: [ladder],
  ...extra,
});

test("F mounts only a real endpoint; W/S climbs, released keys hold and Space detaches", () => {
  const { context: c, step, press } = setup(synthetic());
  assert.equal(c.player.nearLadder().key, "F");
  c.input.move.y = 1;
  step(10);
  assert.equal(c.player.climbing, false, "W alone cannot mount");
  c.player.reset({ pos: new Vector3(0, 0, 0), yaw: 0 });
  c.input.move.y = 0;
  press("interact");
  step();
  assert.equal(c.player.climbing, true);
  c.input.move.y = 1;
  step(40);
  assert.ok(c.player.pos.y > 1.4 && c.player.pos.y < 1.6);
  const held = c.player.pos.clone();
  c.input.move.y = 0;
  step(120);
  assert.deepEqual(c.player.pos.toArray(), held.toArray());
  c.input.move.y = -1;
  step(10);
  assert.ok(c.player.pos.y < held.y);
  press("jump");
  step();
  assert.equal(c.player.climbing, false);
  assert.equal(c.player.onGround, false);
  const detachedY = c.player.pos.y;
  c.input.move.y = 0;
  step();
  assert.ok(c.player.pos.y < detachedY, "gravity resumes after detaching");
  c.player.pos.set(0, 2, 0);
  c.player.onGround = true;
  assert.equal(
    c.player.nearLadder(),
    null,
    "mid-shaft is not a mount endpoint",
  );
});

test("climbing suppresses lean, sprint and ADS, preserves pause position, and clears on death/reset", () => {
  const { context: c, step, press } = setup(synthetic());
  c.input.lean = 1;
  step(60);
  assert.ok(c.player.lean > 0.9);
  c.input.ads = true;
  c.input.sprint = true;
  c.input.move.y = 1;
  press("interact");
  step();
  assert.equal(c.player.climbing, true);
  assert.equal(c.player.lean, 0);
  assert.equal(c.player.ads, 0);
  assert.equal(c.player.sprinting, false);
  step(20);
  const paused = c.player.pos.clone();
  c.player.enabled = false;
  step(60);
  assert.deepEqual(c.player.pos.toArray(), paused.toArray());
  assert.equal(c.player.climbing, true);
  c.player.enabled = true;
  c.input.move.y = 0;
  step();
  c.player.damage(10);
  assert.equal(c.player.health, 90);
  assert.equal(c.player.climbing, true);
  c.player.damage(1000);
  assert.equal(c.player.climbing, false);
  assert.equal(c.player.ladderHint, null);
  c.player.reset({ pos: new Vector3(0, 0, 0), yaw: 0 });
  assert.equal(c.player.climbing, false);
  assert.equal(c.player.ladderHint, null);
  assert.equal(c.player.health, 100);
  press("interact");
  step();
  assert.equal(c.player.climbing, true, "retry can mount normally");
});

test("a blocked base cannot be mounted and a new ceiling stops ascent before head penetration", () => {
  const {
    context: c,
    step,
    press,
  } = setup(synthetic({ ceilingTriangles: down(floor(3, -1, 1, -0.8, 0.8)) }));
  press("interact");
  step();
  assert.equal(c.player.climbing, true);
  c.input.move.y = 1;
  step(180);
  assert.equal(c.player.climbing, true);
  assert.ok(c.player.pos.y + 1.8 <= 3.0001);
  assert.equal(c.player.ladderHint.blocked, true);
  const map = synthetic({
    colliders: [
      { minX: -0.4, maxX: 0.4, minY: 0.2, maxY: 2.2, minZ: -0.4, maxZ: 0.4 },
    ],
  });
  const blocked = setup(map);
  assert.equal(blocked.context.player.nearLadder(), null);
  blocked.press("interact");
  blocked.step();
  assert.equal(blocked.context.player.climbing, false);
});

test("invalid ladder records cannot create nonfinite positions", () => {
  const physics = createCampusPhysics({}, synthetic());
  const c = createLadderController({
    physics,
    level: {
      ladders: [
        { ...ladder, top: Infinity },
        { ...ladder, x: NaN },
      ],
    },
  });
  const player = {
    alive: true,
    enabled: true,
    onGround: true,
    pos: new Vector3(),
    vel: new Vector3(),
  };
  assert.equal(c.mountAvailability(player), null);
  assert.equal(
    c.update(1 / 60, player, { pressed: () => true }).handled,
    false,
  );
  assert.deepEqual(player.pos.toArray(), [0, 0, 0]);
});

test("thin ballistic ceilings between motion steps also stop the climbing head", () => {
  const { context: c, step, press } = setup(synthetic());
  c.physics = createCampusPhysics(c, synthetic(), {
    triangles: floor(3, -1, 1, -1, 1),
  });
  press("interact");
  step();
  c.input.move.y = 1;
  step(180);
  assert.equal(c.player.climbing, true);
  assert.equal(c.player.ladderHint.blocked, true);
  assert.ok(
    c.player.pos.y + 1.8 <= 3,
    "a ceiling omitted from movement proxies still blocks the head",
  );
});

test("a thin ballistic obstruction inside the standing base rejects mounting", () => {
  const {
    context: c,
    step,
    press,
  } = setup(synthetic(), { triangles: floor(1.4, -1, 1, -1, 1) });
  assert.equal(c.player.nearLadder(), null);
  press("interact");
  step();
  assert.equal(c.player.climbing, false);
});

const realMap = JSON.parse(
  fs.readFileSync(new URL("../public/campus/map.json", import.meta.url)),
);
const realBallistic = await decodeBallistic(
  fs.readFileSync(new URL("../public/campus/ballistic.bin", import.meta.url)),
);
assert.equal(
  realMap.ladders?.length,
  2,
  "the R05 source map must contain both authored ladders",
);
for (const source of realMap.ladders)
  test(`real ${source.id} mounts at both ends and settles on real floors`, () => {
    const {
      context: c,
      step,
      press,
    } = setup({ ...realMap, ladders: [source] }, realBallistic);
    const bottom = c.physics.groundHeight(
      source.x,
      source.z,
      source.bottom + 0.42,
    );
    const top = c.physics.groundHeight(
      source.exitX,
      source.exitZ,
      source.top + 0.42,
    );
    assert.ok(c.player.nearLadder());
    press("interact");
    step();
    assert.equal(c.player.climbing, true);
    c.input.move.y = 1;
    for (let i = 0; i < 400 && c.player.climbing; i++) step();
    assert.equal(c.player.climbing, false);
    assert.equal(c.player.onGround, true);
    assert.ok(Math.abs(c.player.pos.y - top) < 0.02);
    assert.ok(
      Math.hypot(c.player.pos.x - source.exitX, c.player.pos.z - source.exitZ) <
        0.02,
    );
    c.input.move.y = 0;
    step(30);
    assert.ok(
      Math.abs(c.player.pos.y - top) < 0.02,
      "top does not fall through the deck",
    );
    assert.equal(c.player.nearLadder().endpoint, "top");
    press("interact");
    step();
    assert.equal(c.player.climbing, true);
    c.input.move.y = -1;
    for (let i = 0; i < 400 && c.player.climbing; i++) step();
    assert.equal(c.player.climbing, false);
    assert.equal(c.player.onGround, true);
    assert.ok(Math.abs(c.player.pos.y - bottom) < 0.02);
    c.input.move.y = 0;
    step(30);
    assert.ok(Math.abs(c.player.pos.y - bottom) < 0.02);
    assert.ok(
      Math.hypot(c.player.pos.x - source.x, c.player.pos.z - source.z) < 0.02,
    );
  });
