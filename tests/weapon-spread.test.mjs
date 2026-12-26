import test from "node:test";
import assert from "node:assert/strict";
import {
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from "../src/vendor/three-r180.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createEventBus } from "../src/core/events.js";
import { createWeapon } from "../src/weapons/weapon.js";
import {
  HIP_SPREAD,
  createSpreadState,
  sampleShotDirection,
  updateSpread,
} from "../src/weapons/spread.js";

const near = (actual, expected, tolerance = 1e-10) =>
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `${actual} differs from ${expected}`,
  );
const settled = (player, bloom, ads) => {
  const state = createSpreadState();
  let spread;
  for (let frame = 0; frame < 180; frame++)
    spread = updateSpread(state, player, bloom, ads, 1 / 60);
  return spread;
};

test("hip fire has a 2.8x base cone and larger movement, burst and airborne penalties", () => {
  const standing = { speed: 0, onGround: true, crouching: false };
  near(settled(standing, 0, 0), 0.035);
  near(settled({ ...standing, speed: 6 }, 0, 0), 0.065);
  near(settled(standing, 1, 0), 0.05125);
  near(settled({ ...standing, onGround: false }, 0, 0), 0.09);
  near(settled({ ...standing, crouching: true }, 0, 0), 0.03);
});

test("fully aimed fire keeps the original precision in all movement states", () => {
  near(settled({ speed: 0, onGround: true }, 0, 1), 0.0012);
  near(settled({ speed: 6, onGround: true }, 1, 1), 0.0074);
  near(settled({ speed: 6, onGround: false, crouching: true }, 1, 1), 0.0294);
  const state = createSpreadState();
  // Reaching full ADS removes the added hip cone without waiting for its decay;
  // the remaining cone follows the original 18/s precision recovery.
  const spread = updateSpread(
    state,
    { speed: 0, onGround: true },
    0,
    1,
    1 / 60,
  );
  near(spread, 0.0012 + (0.0125 - 0.0012) * Math.exp(-18 / 60));
});

test("the aiming transition has no jump in spread at either endpoint", () => {
  const player = { speed: 3, onGround: false },
    state = createSpreadState();
  updateSpread(state, player, 0.6, 0, 1);
  let previous = updateSpread(state, player, 0.6, 0, 0);
  for (let step = 1; step <= 1000; step++) {
    const current = updateSpread(state, player, 0.6, step / 1000, 0);
    assert.ok(current <= previous);
    assert.ok(previous - current < 0.0001);
    previous = current;
  }
  near(previous, state.base);
});

test("actual sampled rays fill the enlarged cone and rotate with the leaned camera", () => {
  const rotation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 0, 1),
    0.25,
  );
  const centre = new Vector3(0, 0, -1).applyQuaternion(rotation);
  let call = 0;
  const direction = sampleShotDirection(
    new Vector3(),
    HIP_SPREAD.base,
    () => (++call % 2 ? 0.25 : 1),
    rotation,
  );
  near(direction.length(), 1);
  near(direction.angleTo(centre), HIP_SPREAD.base);
  assert.ok(
    direction.x < 0,
    "camera roll rotates the spread disk with the view",
  );
});

test("the real weapon fires the new cone on its first shot and reset, and uses player eye", async () => {
  const shots = [],
    camera = new PerspectiveCamera(74, 1, 0.1, 300);
  camera.position.set(0.4, 1.67, -0.1);
  camera.rotation.set(0.1, 0.3, 0.2, "YXZ");
  const context = {
    camera,
    viewCamera: new PerspectiveCamera(74, 1, 0.1, 300),
    mats: FALLBACKS.mats(),
    rng: { fork: () => () => 0.5 },
    events: createEventBus(),
    input: { fire: false, ads: false, look: { dx: 0, dy: 0 } },
    player: {
      alive: true,
      eye: camera.position.clone(),
      vel: new Vector3(),
      speed: 0,
      onGround: true,
    },
    combat: {
      playerShot(origin, direction) {
        shots.push({ origin: origin.clone(), direction: direction.clone() });
        return null;
      },
    },
  };
  const weapon = await createWeapon(context);
  weapon.debug.freeze = true;
  const centre = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const expectedAngle = Math.atan(Math.tan(0.035) * Math.SQRT1_2);
  near(weapon.spread, 0.035);
  context.input.fire = true;
  weapon.update(0);
  assert.equal(shots.length, 1);
  near(shots[0].direction.angleTo(centre), expectedAngle);
  assert.deepEqual(shots[0].origin.toArray(), context.player.eye.toArray());

  context.input.fire = false;
  context.player.speed = 6;
  context.player.onGround = false;
  weapon.update(1);
  assert.ok(weapon.spread > 0.1);
  weapon.reset();
  near(weapon.spread, 0.035);
  context.player.speed = 0;
  context.player.onGround = true;
  // The eye may have moved sideways independently of the feet for a lean.
  context.player.eye.add(new Vector3(0.15, 0, 0.02));
  context.input.fire = true;
  weapon.update(0);
  assert.equal(shots.length, 2);
  near(shots[1].direction.angleTo(centre), expectedAngle);
  assert.deepEqual(shots[1].origin.toArray(), context.player.eye.toArray());

  context.input.fire = false;
  context.input.ads = true;
  for (let frame = 0; frame < 180; frame++) weapon.update(1 / 60);
  near(weapon.spread, 0.00126); // M77 aimed cone: 0.0012 x spreadAds 1.05
  context.input.fire = true;
  weapon.update(0);
  near(
    shots.at(-1).direction.angleTo(centre),
    Math.atan(Math.tan(0.00126) * Math.SQRT1_2),
  );

  context.player.climbing = true;
  const shotCount = shots.length;
  const ammo = weapon.ammo;
  for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
  assert.equal(shots.length, shotCount, "climbing cannot fire the rifle");
  assert.equal(weapon.ammo, ammo, "climbing does not consume ammunition");
  assert.ok(weapon.ads < 0.001, "climbing lowers the sight");
  context.player.climbing = false;
  context.input.ads = false;
  weapon.update(1 / 60);
  assert.ok(shots.length > shotCount, "leaving the ladder restores fire");
});


test("landing impulse is applied once and the weapon pose recovers", async () => {
  const camera = new PerspectiveCamera(74, 1, 0.1, 300);
  const context = {
    camera,
    viewCamera: new PerspectiveCamera(54, 1, 0.01, 10),
    mats: FALLBACKS.mats(),
    rng: { fork: () => () => 0.5 },
    events: createEventBus(),
    input: { fire: false, ads: false, look: { dx: 0, dy: 0 } },
    player: {
      alive: true,
      eye: camera.position.clone(),
      vel: new Vector3(0, 12, 0),
      speed: 0,
      onGround: true,
    },
    combat: { playerShot: () => null },
  };
  const weapon = await createWeapon(context);
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  const baseY = weapon.root.position.y;
  const basePitch = weapon.root.rotation.x;
  for (let frame = 0; frame < 120; frame++) {
    context.player.onGround = false;
    context.player.vel.y = 12 - frame * 0.25;
    weapon.update(1 / 60);
  }
  context.player.onGround = true;
  context.player.vel.y = -18;
  weapon.update(1 / 60);
  for (let frame = 0; frame < 240; frame++) {
    context.player.vel.y = 0;
    weapon.update(1 / 60);
  }
  assert.equal(weapon.root.visible, true);
  assert.ok(Math.abs(weapon.root.position.y - baseY) < 0.03, `weapon height did not recover: ${weapon.root.position.y}`);
  assert.ok(Math.abs(weapon.root.rotation.x - basePitch) < 0.03, `weapon pitch did not recover: ${weapon.root.rotation.x}`);
});


test("setPrimary replaces the previous kit with exactly one weapon", async () => {
  const camera = new PerspectiveCamera(74, 1, 0.1, 300);
  const context = {
    camera,
    viewCamera: new PerspectiveCamera(54, 1, 0.01, 10),
    mats: FALLBACKS.mats(),
    rng: { fork: () => () => 0.5 },
    events: createEventBus(),
    input: { fire: false, ads: false, look: { dx: 0, dy: 0 } },
    player: { alive: true, eye: camera.position.clone(), vel: new Vector3(), speed: 0, onGround: true },
    combat: { playerShot: () => null },
  };
  const weapon = await createWeapon(context);
  await weapon.equip("bully");
  assert.equal(weapon.slots.filter(Boolean).length, 2, "field pickup can use the second slot");
  await weapon.setPrimary("wstr");
  assert.deepEqual(weapon.slots, ["wstr", null]);
  assert.equal(weapon.slots.filter(Boolean).length, 1, "a fresh kit has no second weapon");
});


test("holding ADS across quick swaps restores hip projection before the next zoom", async () => {
  const camera = new PerspectiveCamera(74, 1, 0.1, 300);
  const context = {
    camera,
    viewCamera: new PerspectiveCamera(54, 1, 0.01, 10),
    mats: FALLBACKS.mats(),
    rng: { fork: () => () => 0.5 },
    events: createEventBus(),
    input: { fire: false, ads: true, look: { dx: 0, dy: 0 } },
    player: { alive: true, eye: camera.position.clone(), vel: new Vector3(), speed: 0, onGround: true },
    combat: { playerShot: () => null },
  };
  const weapon = await createWeapon(context);
  const hip = camera.projectionMatrix.elements[5];
  await weapon.setLoadout(["longshot", "magnum"]);
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  near(camera.projectionMatrix.elements[5] / hip, 3.2);
  for (const [slot, zoom] of [[1, 1.35], [0, 3.2]]) {
    weapon.select(slot);
    for (let i = 0; i < 60 && weapon.slot !== slot; i++) weapon.update(1 / 60);
    assert.equal(weapon.slot, slot);
    near(camera.fov, 74);
    for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
    near(camera.projectionMatrix.elements[5] / hip, zoom);
  }
  await weapon.setPrimary("zeus");
  near(camera.fov, 74);
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  near(camera.projectionMatrix.elements[5] / hip, 2.6);
  weapon.reset();
  near(camera.fov, 74);
});
