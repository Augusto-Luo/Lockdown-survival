import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createEventBus } from "../src/core/events.js";
import { createRandom } from "../src/core/random.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { createAimReticle } from "../src/weapons/reticle.js";
import { createWeapon } from "../src/weapons/weapon.js";

function setup() {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.05, 300);
  const shots = [];
  const recoil = [];
  const context = {
    camera,
    viewCamera: new PerspectiveCamera(54, 16 / 9, 0.01, 10),
    mats: FALLBACKS.mats(),
    rng: createRandom(4207),
    events: createEventBus(),
    input: { fire: false, ads: false, look: { dx: 0, dy: 0 } },
    player: {
      alive: true,
      eye: camera.position.clone(),
      vel: new Vector3(),
      speed: 0,
      onGround: true,
      addRecoil(pitch, yaw) { recoil.push([pitch, yaw]); },
      addShake() {},
    },
    combat: {
      playerShot(origin, direction) {
        shots.push({ origin: origin.clone(), direction: direction.clone() });
        return null;
      },
    },
  };
  return { context, shots, recoil };
}

test("SMG, B33 and ZEUS use green holo dots and Longshot keeps its etched cross", () => {
  const camera = new PerspectiveCamera();
  const reticle = createAimReticle({ camera });
  const dot = reticle.group.getObjectByName("reticle-dot");
  const cross = reticle.group.getObjectByName("reticle-cross");
  assert.deepEqual(ARSENAL.filter((def) => def.reticle === "holo").map((def) => def.id), ["bully", "zeus", "b33"]);
  for (const def of ARSENAL) {
    reticle.setMode(def.reticle);
    assert.equal(dot.visible, def.reticle === "holo", `${def.id} holo dot`);
    assert.equal(cross.visible, def.reticle === "cross", `${def.id} scope cross`);
  }
});

test("B33 and ZEUS reveal the holo dot through the real ADS state", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  const reticle = context.camera.getObjectByName("aim-reticle");
  for (const id of ["b33", "zeus"]) {
    await weapon.setPrimary(id);
    weapon.reset();
    context.input.ads = false;
    weapon.update(1 / 60);
    assert.equal(reticle.visible, false);
    context.input.ads = true;
    for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
    assert.equal(reticle.visible, true, id);
    assert.equal(reticle.getObjectByName("reticle-dot").visible, true, id);
    assert.equal(reticle.getObjectByName("reticle-cross").visible, false, id);
    context.input.ads = false;
    weapon.update(1 / 60);
  }
});

test("ZEUS is smaller only in the hip pose and returns to full size for ADS", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  await weapon.setPrimary("zeus");
  context.input.ads = false;
  weapon.update(1 / 60);
  const root = weapon.root.children.find((child) => child.visible);
  assert.ok(Math.abs(root.scale.x - 0.88) < 1e-6);
  context.input.ads = true;
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  assert.ok(Math.abs(root.scale.x - 1) < 1e-6);
  context.input.ads = false;
  await weapon.setPrimary("m77");
  weapon.update(1 / 60);
  const rifle = weapon.root.children.find((child) => child.visible);
  assert.equal(rifle.scale.x, 1);
});

test("consumable use lowers the weapon, blocks ADS and restores the hip pose", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
  const baseY = weapon.root.position.y;
  const baseMuzzleY = new Vector3(0, 0, -1).applyQuaternion(weapon.root.quaternion).y;
  weapon.setUsing(true);
  context.input.ads = true;
  for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
  assert.equal(weapon.state, "using");
  assert.ok(weapon.root.position.y < baseY - 0.2, "the weapon body must move down");
  const loweredMuzzleY = new Vector3(0, 0, -1).applyQuaternion(weapon.root.quaternion).y;
  assert.ok(loweredMuzzleY < baseMuzzleY - 0.3, "the muzzle must point down");
  assert.ok(weapon.ads < 0.001);
  weapon.setUsing(false);
  context.input.ads = false;
  for (let frame = 0; frame < 90; frame++) weapon.update(1 / 60);
  assert.ok(Math.abs(weapon.root.position.y - baseY) < 0.03);
  const restoredMuzzleY = new Vector3(0, 0, -1).applyQuaternion(weapon.root.quaternion).y;
  assert.ok(Math.abs(restoredMuzzleY - baseMuzzleY) < 0.03, "the hip-fire muzzle direction must recover");
  assert.notEqual(weapon.state, "using");
});

test("the runtime loadout accepts a duplicate weapon model in the second slot", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  assert.equal(await weapon.setLoadout(["bully", "bully"], 1), true);
  assert.deepEqual(weapon.slots, ["bully", "bully"]);
  assert.equal(weapon.slot, 1);
});

test("Magnum hip pose sits farther right and lower without changing ADS anchoring", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  context.input.ads = false;
  weapon.update(1 / 60);
  const riflePose = weapon.root.position.clone();
  await weapon.setPrimary("magnum");
  weapon.update(1 / 60);
  assert.ok(weapon.root.position.x > riflePose.x + 0.05);
  assert.ok(weapon.root.position.y < riflePose.y - 0.06);
  context.input.ads = true;
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  assert.ok(Math.abs(weapon.root.position.x) < 0.002);
});

test("real trigger updates produce clearly different automatic fire rates", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  const counts = {};
  for (const id of ["bully", "m77", "zeus"]) {
    await weapon.setPrimary(id);
    weapon.reset();
    context.input.fire = false;
    weapon.update(0);
    const start = shots.length;
    context.input.fire = true;
    weapon.update(0);
    for (let frame = 0; frame < 120; frame++) weapon.update(1 / 120);
    counts[id] = shots.length - start;
  }
  assert.ok(counts.bully > counts.m77 + 4, JSON.stringify(counts));
  assert.ok(counts.m77 > counts.zeus + 2, JSON.stringify(counts));
});

test("automatic weapons build substantially more recoil through sustained fire", async () => {
  const { context, recoil } = setup();
  const weapon = await createWeapon(context);
  for (const id of ["m77", "bully", "zeus"]) {
    await weapon.setPrimary(id);
    weapon.reset();
    context.input.fire = false;
    weapon.update(0);
    recoil.length = 0;
    context.input.fire = true;
    weapon.update(0);
    for (let frame = 0; frame < 120; frame++) weapon.update(1 / 120);
    const early = recoil.slice(0, 3).reduce((sum, shot) => sum + shot[0], 0) / 3;
    const late = recoil.slice(-3).reduce((sum, shot) => sum + shot[0], 0) / 3;
    assert.ok(late > early * 1.05, `${id} recoil did not ramp: ${early} -> ${late}`);
  }
});

test("actual recoil impulses separate heavy single shots from rifles and the SMG", async () => {
  const { context, recoil } = setup();
  const weapon = await createWeapon(context);
  const vertical = {};
  for (const id of ["longshot", "magnum", "m77", "zeus", "bully"]) {
    await weapon.setPrimary(id);
    weapon.reset();
    context.input.fire = false;
    weapon.update(0);
    recoil.length = 0;
    context.input.fire = true;
    weapon.update(0);
    vertical[id] = recoil.at(-1)[0];
  }
  assert.ok(vertical.longshot > vertical.magnum);
  assert.ok(vertical.magnum > vertical.m77);
  assert.ok(vertical.m77 > vertical.zeus);
  assert.ok(vertical.zeus > vertical.bully);
  const smg = ARSENAL.find((def) => def.id === "bully");
  const rifle = ARSENAL.find((def) => def.id === "m77");
  assert.ok(smg.recoilYaw > rifle.recoilYaw);
});
