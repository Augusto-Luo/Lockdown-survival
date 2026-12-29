import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createEventBus } from "../src/core/events.js";
import { createRandom } from "../src/core/random.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { createAimReticle } from "../src/weapons/reticle.js";
import { armKit } from "../src/weapons/linearms.js";
import { createThrowView } from "../src/weapons/throw-view.js";
import { createWeapon } from "../src/weapons/weapon.js";
import { createPlayer } from "../src/player/player.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { createInventory } from "../src/raid/inventory.js";
import { CHARACTERS } from "../src/raid/characters.js";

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

test("SMG, B33, ZEUS and the Hound revolver use green holo dots and Longshot keeps its etched cross", () => {
  const camera = new PerspectiveCamera();
  const reticle = createAimReticle({ camera });
  const dot = reticle.group.getObjectByName("reticle-dot");
  const cross = reticle.group.getObjectByName("reticle-cross");
  assert.deepEqual(ARSENAL.filter((def) => def.reticle === "holo").map((def) => def.id), ["bully", "zeus", "b33", "revolver"]);
  for (const def of ARSENAL) {
    reticle.setMode(def.reticle);
    assert.equal(dot.visible, def.reticle === "holo", `${def.id} holo dot`);
    assert.equal(cross.visible, def.reticle === "cross", `${def.id} scope cross`);
  }
});

test("Holo weapons reveal the holo dot through the real ADS state", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  const reticle = context.camera.getObjectByName("aim-reticle");
  for (const id of ["b33", "zeus", "revolver"]) {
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

test("a raid uses the live backpack for both slots, at insertion rather than on reload start", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  const inventory = createInventory();
  inventory.startMatch();
  context.raid = { ammo: inventory.ammo };
  weapon.reset();
  const tick = (frames) => { for (let i = 0; i < frames; i++) weapon.update(1 / 60); };
  assert.equal(weapon.reserve, 84);
  context.input.fire = true;
  tick(10);
  context.input.fire = false;
  tick(30);
  const spent = 30 - weapon.ammo;
  assert.ok(spent > 0);
  weapon.reloadNow();
  tick(4);
  weapon.interrupt();
  assert.equal(weapon.reserve, 84);
  weapon.reloadNow();
  tick(200);
  assert.deepEqual([weapon.ammo, weapon.reserve], [30, 84 - spent]);
  await weapon.setLoadout(["m77", "bully"], 1);
  assert.equal(weapon.reserve, 84 - spent);
  await weapon.setLoadout(["m77", "longshot"], 1);
  assert.deepEqual([weapon.ammo, weapon.reserve], [5, 0]);
  inventory.loot("ammo_heavy", 8);
  assert.equal(weapon.reserve, 8);
  CHARACTERS.quartermaster.activate({ ...context, weapon });
  assert.equal(weapon.reserve, 10);
  await weapon.setLoadout(["m77", null]);
  assert.equal(weapon.reserve, 84 - spent);
  await weapon.issue("magnum", 12, false);
  assert.equal(weapon.reserve, 12);
  assert.equal(inventory.ammo.count("m77"), 0);
  await weapon.issue("bully", 64, false);
  assert.equal(weapon.reserve, 64);
  assert.equal(inventory.ammo.count("magnum"), 0);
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
  for (const id of ["bully", "m77", "b33"]) {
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
  assert.ok(counts.m77 > counts.b33 + 2, JSON.stringify(counts));
});

test("automatic weapons build substantially more recoil through sustained fire", async () => {
  const { context, recoil } = setup();
  const weapon = await createWeapon(context);
  for (const id of ["m77", "bully"]) {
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
    if (id === "zeus") {
      // a charge weapon: hold until the coil is full, then let go
      for (let frame = 0; frame < 120; frame++) weapon.update(1 / 120);
      context.input.fire = false;
      weapon.update(1 / 120);
    }
    vertical[id] = recoil.at(-1)[0];
  }
  assert.ok(vertical.longshot > vertical.zeus);
  assert.ok(vertical.zeus > vertical.magnum);
  assert.ok(vertical.magnum > vertical.m77);
  assert.ok(vertical.m77 > vertical.bully);
  const smg = ARSENAL.find((def) => def.id === "bully");
  const rifle = ARSENAL.find((def) => def.id === "m77");
  assert.ok(smg.recoilYaw > rifle.recoilYaw);
});

test("short trigger taps finish one burst and switching cancels a queued burst", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  await weapon.setLoadout(["b33", "magnum"]);
  context.input.fire = true;
  weapon.update(0);
  context.input.fire = false;
  for (let i = 0; i < 30; i++) weapon.update(1 / 60);
  assert.equal(shots.length, 3);
  context.input.fire = true;
  weapon.update(0);
  weapon.select(1);
  context.input.fire = false;
  for (let i = 0; i < 15; i++) weapon.update(1 / 60);
  weapon.update(0.001);
  assert.equal(weapon.slot, 1);
  assert.notEqual(weapon.state, "switching");
  assert.equal(shots.length, 4);
});

test("automatic fire retains its timing at 30, 60 and 144 FPS across a full magazine", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  for (const gun of ARSENAL.filter((def) => def.auto)) {
    await weapon.setPrimary(gun.id);
    for (const fps of [30, 60, 144]) {
      weapon.reset();
      context.input.fire = true;
      const start = shots.length;
      weapon.update(0);
      const seconds = (gun.magSize - 1) * 60 / gun.rpm;
      for (let frame = 0; frame < Math.ceil(seconds * fps); frame++) weapon.update(1 / fps);
      assert.ok(Math.abs(shots.length - start - gun.magSize) <= 1, gun.id);
    }
  }
});

async function setupPlayer() {
  const { context } = setup();
  context.params = {};
  context.render = { post: {} };
  context.input.move = { x: 0, y: 0 };
  context.input.pressed = () => false;
  context.raid = { character: CHARACTERS.ghost };
  context.physics = createCampusPhysics(context, { groundY: 0, colliders: [] });
  context.player = createPlayer(context);
  context.weapon = await createWeapon(context);
  // Same order as the game loop, so the camera sees the current ADS frame.
  const tick = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      context.player.update(1 / 60);
      context.weapon.update(1 / 60);
    }
  };
  return { context, tick };
}

test("lever ADS keeps the sight steady without an overlay while tracking", async () => {
  const { context, tick } = await setupPlayer();
  const { camera, input, weapon } = context;
  await weapon.setPrimary("lever");
  weapon.reset();
  input.ads = true;
  tick(50);
  const restingY = weapon.root.position.y;
  input.look.dx = .009;
  input.look.dy = .005;
  input.move.x = 1;
  tick(50);
  const reticle = camera.getObjectByName("aim-reticle");
  assert.equal(reticle.visible, false);
  assert.equal(reticle.getObjectByName("reticle-dot").visible, false);
  assert.equal(weapon.root.position.y, restingY);
  assert.equal(weapon.root.position.x, 0);
  assert.equal(weapon.root.quaternion.w, 1);
});

test("lever sight fills about 7.5% of screen height and resets on swap or hide", async () => {
  const { context, tick } = await setupPlayer();
  const { input, viewCamera, weapon } = context;
  await weapon.setPrimary("lever", "revolver", true);
  weapon.reset();
  input.ads = true;
  tick(40);
  // Vertical span of the front guard in the Meshy model, at the muzzle.
  const span = () => {
    const screen = y => new Vector3(0, y * .92, -.742 * .92)
      .applyMatrix4(weapon.root.matrix).applyMatrix4(viewCamera.projectionMatrix).y;
    return (screen(.143) - screen(.1179)) / 2;
  };
  assert.ok(span() > .068 && span() < .08);
  input.fire = true;
  tick();
  input.fire = false;
  tick(28);
  assert.ok(span() > .068 && span() < .08);
  assert.equal(weapon.root.quaternion.w, 1);
  weapon.select(1);
  tick(30);
  assert.equal(weapon.id, "revolver");
  assert.equal(viewCamera.zoom, 1);
  weapon.select(0);
  tick(50);
  assert.ok(viewCamera.zoom > 1);
  weapon.setVisible(false);
  assert.equal(viewCamera.zoom, 1);
});

test("Hound recoil kicks the camera then releases exactly, preserving mouse input at 30/60/144 Hz", async () => {
  const { context } = await setupPlayer();
  const { camera, input, player, weapon } = context;
  for (const id of ["lever", "revolver"]) {
    await weapon.setPrimary(id);
    for (const fps of [30, 60, 144]) for (const ads of [false, true]) {
      const tick = () => { player.update(1 / fps); weapon.update(1 / fps); };
      player.reset();
      weapon.reset();
      input.ads = ads;
      for (let frame = 0; frame < fps; frame++) tick();
      const scale = player.lookScale;
      input.fire = true;
      tick();
      input.fire = false;
      let peak = 0;
      for (let frame = 0; frame < Math.ceil(.38 * fps); frame++) {
        input.look.dy = frame === 2 ? .014 : 0;
        input.look.dx = frame === 2 ? .021 : 0;
        tick();
        peak = Math.max(peak, camera.rotation.x - player.pitch);
      }
      const expected = (id === "lever" ? .048 : .059) * (ads ? .55 : 1);
      assert.ok(Math.abs(peak - expected) < 1e-6, id + " at " + fps + " Hz");
      assert.ok(Math.abs(camera.rotation.x + .014 * scale) < 1e-6);
      assert.ok(Math.abs(camera.rotation.y + .021 * scale) < 1e-6);
    }
  }
});

test("the real player moves at the held gun and operator speed, including during ADS", async () => {
  const { context, tick } = await setupPlayer();
  context.input.move.y = 1;
  for (const id of ["bully", "zeus"]) {
    const gun = ARSENAL.find((def) => def.id === id);
    await context.weapon.setPrimary(id);
    for (const ads of [false, true]) {
      context.player.reset();
      context.weapon.reset();
      context.input.ads = ads;
      tick(60);
      const expected = (ads ? 2.4 * gun.adsMoveScale : 3.8 * gun.moveScale) * 1.06;
      assert.ok(Math.abs(context.player.speed - expected) < 0.001, id);
    }
  }
});

test("ADS magnifies the world independently of the lever's sight close-up", async () => {
  const { context, tick } = await setupPlayer();
  const { player, weapon } = context;
  const projection = () => context.camera.projectionMatrix.elements[5];
  const expected = { lever: 1.8, revolver: 1.35, wstr: 1.15, bully: 1.25, magnum: 1.35, m77: 1.55, b33: 1.75, twin_tap: 2, zeus: 2.6, longshot: 3.2 };
  for (const gun of ARSENAL) {
    await weapon.setPrimary(gun.id);
    for (const base of [60, 74, 95]) {
      player.setFov(base);
      player.reset();
      const hip = projection();
      context.input.ads = true;
      for (let i = 0; i < Math.ceil(gun.adsTime * 60) + 1; i++) {
        const previous = projection();
        tick();
        assert.ok(projection() >= previous - 1e-10, gun.id);
      }
      const zoom = expected[gun.id];
      assert.ok(Math.abs(projection() / hip - zoom) < 1e-10, gun.id);
      assert.ok(Math.abs(player.lookScale * zoom - 1) < 1e-10, gun.id);
      assert.equal(context.viewCamera.fov, 54);
      assert.equal(context.viewCamera.zoom, gun.id === "lever" ? 2.8 : 1);
      context.input.ads = false;
      tick(30);
      assert.equal(context.camera.fov, base);
      assert.equal(context.viewCamera.zoom, 1);
      assert.equal(projection(), hip);
    }
  }
});

test("sprint FOV never becomes the zoom baseline and lowering the gun clears ADS", async () => {
  const { context, tick } = await setupPlayer();
  const { camera, input, weapon, player } = context;
  await weapon.setPrimary("longshot");
  player.reset();
  const hip = camera.projectionMatrix.elements[5];
  input.move.y = 1;
  input.sprint = true;
  tick(100);
  assert.ok(camera.fov > player.baseFov);
  input.ads = true;
  tick(40);
  assert.ok(Math.abs(camera.projectionMatrix.elements[5] / hip - 3.2) < 1e-10);
  input.sprint = false;
  weapon.setVisible(false);
  tick(60);
  assert.equal(weapon.ads, 0);
  assert.equal(camera.fov, player.baseFov);
  weapon.setVisible(true);
  tick(30);
  assert.equal(weapon.ads, 1);
  player.alive = false;
  tick();
  assert.equal(camera.fov, player.baseFov);
});

test("ZEUS charges while the trigger is held, keeps the charge, and fires one slug on release", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  const zeus = ARSENAL.find((def) => def.id === "zeus");
  const phases = [];
  context.events.on("weapon:charge", (event) => { if (phases.at(-1) !== event.phase) phases.push(event.phase); });
  await weapon.setPrimary("zeus");
  weapon.reset();
  context.input.fire = false;
  weapon.update(0);
  assert.equal(weapon.charge, 0);
  assert.equal(weapon.ammo, zeus.magSize);

  // let go halfway: nothing leaves the barrel, no round is spent, and the coil runs down
  context.input.fire = true;
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  assert.ok(weapon.charge > 0.5 && weapon.charge < 0.65, String(weapon.charge));
  context.input.fire = false;
  weapon.update(1 / 60);
  assert.equal(shots.length, 0);
  assert.ok(weapon.charge < 0.6);
  for (let frame = 0; frame < 30; frame++) weapon.update(1 / 60);
  assert.equal(weapon.charge, 0);
  assert.equal(weapon.ammo, zeus.magSize);

  // charge to the top and keep holding: still no shot, however long
  context.input.fire = true;
  for (let frame = 0; frame < 240; frame++) weapon.update(1 / 60);
  assert.equal(weapon.charge, 1);
  assert.equal(shots.length, 0);
  // let go: exactly one slug, one round, the coil empty
  context.input.fire = false;
  weapon.update(1 / 60);
  assert.equal(shots.length, 1);
  assert.equal(weapon.ammo, zeus.magSize - 1);
  assert.equal(weapon.charge, 0);
  assert.deepEqual(phases, ["start", "hold", "bleed", "end", "start", "hold", "full", "hold", "fire"]);

  // the coil has to recover before it takes a new charge
  context.input.fire = true;
  weapon.update(1 / 60);
  assert.equal(weapon.charge, 0);
  for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
  assert.ok(weapon.charge > 0.5);

  // a reload takes the charge with it and fires nothing
  weapon.reloadNow();
  weapon.update(1 / 60);
  context.input.fire = false;
  for (let frame = 0; frame < 40; frame++) weapon.update(1 / 60);
  assert.equal(shots.length, 1);
  assert.equal(weapon.charge, 0);

  // other guns report no coil at all
  await weapon.setPrimary("m77");
  assert.equal(weapon.charge, null);
});

test("squad arms follow redeployment, cached guns, new pickups and throws without extra meshes", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  const throwing = createThrowView(context);
  const wolf = armKit("alpha", "warden");
  const hound = armKit("hounds", "warden");
  assert.notDeepEqual(wolf.limb.attributes.position.array, hound.limb.attributes.position.array);
  assert.notDeepEqual(wolf.limb.attributes.color.array, armKit("alpha", "ghost").limb.attributes.color.array);
  assert.equal(armKit("alpha", "warden"), wolf);

  function checkArms(kit) {
    const arms = [throwing.root.getObjectByName("line-arm-left")];
    for (const slot of weapon.root.children) {
      for (const side of ["left", "right"]) {
        const arm = slot.getObjectByName("line-arm-" + side);
        assert.equal(arm.children.length, 2);
        arms.push(arm);
      }
    }
    for (const { userData: { hand, limb } } of arms) {
      assert.equal(hand.geometry, kit.hand);
      assert.equal(limb.geometry, kit.limb);
      assert.equal(hand.material, limb.material);
      assert.equal(hand.scale.z, 1, "the glove and its wrist detail never stretch");
      assert.ok(limb.position.z < hand.geometry.boundingBox.max.z, "the sleeve meets the cuff");
    }
  }
  checkArms(wolf);
  weapon.setArmKit(hound);
  throwing.setArmKit(hound);
  await weapon.setLoadout(["m77", "bully"], 1);
  weapon.update(1 / 60);
  throwing.update(1 / 60, { kind: "frag", phase: "windup", t: 0.3, timeline: { windup: 0.5 } });
  checkArms(hound);
  weapon.reset();
  throwing.reset();
  weapon.setArmKit(wolf);
  throwing.setArmKit(wolf);
  checkArms(wolf);
});

test("Hound triggers carry sub-frame cadence at 30, 60 and 144 FPS, with no held auto-fire", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  for (const [id, rpm, size] of [["lever",120,12], ["revolver",140,7]]) {
    await weapon.setPrimary(id, null, true);
    for (const fps of [30,60,144]) {
      weapon.reset();
      shots.length = 0;
      const due = n => n * 60 / rpm;
      for (let frame = 0; frame <= fps * (due(size-1) + .1); frame++) {
        const before = shots.length;
        context.input.fire = !frame || frame === Math.round((due(before) - .05) * fps);
        weapon.update(1/fps);
        if (shots.length > before) {
          assert.ok(Math.abs(frame/fps - due(before)) < 1/fps + 1e-6, id+" "+fps+"fps shot "+shots.length);
        }
      }
      assert.equal(shots.length, size);
      assert.equal(weapon.ammo, 0);
      weapon.reset();
      context.input.fire = true;
      for (let frame=0; frame<fps; frame++) weapon.update(1/fps);
      assert.equal(weapon.ammo, size-1);
    }
  }
});

test("Hound dual carry seats cartridges once and shares a single heavy reserve across swaps", async () => {
  const { context, shots } = setup();
  const { kitDef } = await import("../src/raid/kits.js");
  const inventory = createInventory();
  const kit = kitDef("assault", "hounds");
  inventory.startMatch(kit);
  context.raid = { ammo: inventory.ammo };
  const w = await createWeapon(context);
  await w.setPrimary(kit.primary, kit.secondary, true);
  w.reset();
  const tick = n => { for (let i=0; i<n; i++) w.update(1/60); };
  const fire = () => { context.input.fire = true; tick(1); context.input.fire = false; tick(36); };
  assert.deepEqual(w.slots, ["lever", "revolver"]);
  fire(); fire(); fire();
  assert.equal(w.reloadNow(), true);
  tick(43);
  assert.deepEqual([w.ammo, w.reserve], [9,32]);
  tick(2);
  assert.deepEqual([w.ammo, w.reserve], [10,31]);
  w.select(1); tick(30);
  assert.deepEqual([w.id,w.ammo,w.reserve], ["revolver",7,31]);
  let shells = 0;
  context.fx = { shell: () => shells++ };
  fire(); fire();
  w.reloadNow(); tick(108);
  assert.equal(w.interrupt(), true);
  assert.deepEqual([w.ammo, w.reserve], [5,31]);
  w.reloadNow(); tick(118); w.interrupt();
  assert.deepEqual([w.ammo,w.reserve], [7,29]);
  assert.equal(shells, 0, "the revolver never ejects loose cases");
  w.select(0); tick(40);
  assert.deepEqual([w.ammo,w.reserve], [10,29]);
  w.reloadNow(); tick(45); fire();
  assert.equal(shots.length,6);
  assert.deepEqual([w.ammo,w.reserve], [10,28]);
  assert.equal(shells, 1, "the lever still ejects its case");
  w.select(1); tick(40);
  await w.setPrimary("m77");
  w.reset();
  assert.deepEqual(w.slots, ["m77",null]);
  assert.equal(w.id,"m77");
});

test("a replacement Hound drum retains live rounds and takes a short reserve only on seating", async () => {
  const { context } = setup();
  const inventory = createInventory();
  inventory.ammo.add("revolver", 1);
  context.raid = { ammo: inventory.ammo };
  const w = await createWeapon(context);
  await w.setPrimary("revolver", null, true);
  w.reset();
  const tick = n => { for (let i = 0; i < n; i++) w.update(1 / 60); };
  for (let i = 0; i < 3; i++) {
    context.input.fire = true; tick(1);
    context.input.fire = false; tick(32);
  }
  assert.equal(w.reloadNow(), true);
  tick(115);
  assert.deepEqual([w.ammo, w.reserve], [4, 1]);
  tick(1);
  assert.deepEqual([w.ammo, w.reserve], [5, 0]);
  tick(60);
  assert.deepEqual([w.ammo, w.reserve], [5, 0]);
});

test("The revolver's dot is thrown up with the gun and is back on the shot ray before the next round", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  await weapon.setPrimary("revolver");
  weapon.reset();
  const dot = context.camera.getObjectByName("aim-reticle").position;
  context.input.ads = true;
  for (let frame = 0; frame < 60; frame++) weapon.update(1 / 60);
  assert.ok(Math.hypot(dot.x, dot.y) < 1e-4, "at rest it is on the shot ray");
  Object.assign(context.input, { fire: true, firePressed: true });
  weapon.update(1 / 120);
  Object.assign(context.input, { fire: false, firePressed: false });
  let top = 0, seconds = 1 / 120;
  for (; seconds < 60 / 140 - 0.02; seconds += 1 / 120) {
    weapon.update(1 / 120);
    top = Math.max(top, dot.y);
  }
  assert.ok(top > 0.01, `it rides the kick: ${top}`);
  assert.ok(Math.hypot(dot.x, dot.y) < 4e-4, `settled before the next round: ${dot.x} ${dot.y}`);
});

test("Running with the revolver lifts the muzzle instead of laying the gun over", async () => {
  const { context } = setup();
  const weapon = await createWeapon(context);
  await weapon.setPrimary("revolver");
  weapon.reset();
  context.player.sprinting = true;
  for (let frame = 0; frame < 90; frame++) weapon.update(1 / 60);
  const { x: pitch, z: roll } = weapon.root.rotation;
  assert.ok(pitch > 0.7, `muzzle up: ${pitch}`);
  assert.ok(Math.abs(roll) < 0.2, `upright: ${roll}`);
});

test("LONGSHOT shakes, lifts the cross and recovers without undoing mouse aim", async () => {
  const { context } = await setupPlayer();
  const { camera, input, player, weapon } = context;
  const cross = camera.getObjectByName("aim-reticle");
  await weapon.setPrimary("longshot");
  for (const fps of [30, 60, 144]) {
    const step = () => { player.update(1 / fps); weapon.update(1 / fps); };
    player.reset();
    weapon.reset();
    input.ads = true;
    for (let i = 0; i < fps; i++) step();
    const scale = player.lookScale;
    input.fire = true;
    step();
    input.fire = false;
    let roll = 0, lift = 0, pitch = 0;
    for (let i = 0; i < fps; i++) {
      input.look.dy = i === 3 ? .014 : 0;
      input.look.dx = i === 3 ? .021 : 0;
      step();
      roll = Math.max(roll, Math.abs(camera.rotation.z));
      if (cross.visible) lift = Math.max(lift, cross.position.y);
      pitch = Math.max(pitch, Math.asin(player.forward.y) - player.pitch);
      if (i === Math.floor(fps / 2)) {
        assert.ok(camera.rotation.x - player.pitch > .012, "still recovering after half a second");
        assert.ok(cross.position.y > 0);
      }
    }
    assert.ok(roll > .005 && lift > .003 && pitch > .045, [fps, roll, lift, pitch].join(", "));
    assert.equal(cross.position.y, 0);
    assert.ok(Math.abs(camera.rotation.x + .014 * scale) < 1e-6);
    assert.ok(Math.abs(camera.rotation.y + .021 * scale) < 1e-6);
  }
});

test("M77 fires at 360 RPM from rest through a full magazine at 30/60/144 Hz", async () => {
  const { context, shots } = setup();
  const weapon = await createWeapon(context);
  await weapon.setPrimary("m77");
  assert.equal(weapon.rpm, 360);
  for (const fps of [30, 60, 144]) {
    weapon.reset();
    shots.length = 0;
    context.input.fire = false;
    for (let i = 0; i < fps; i++) weapon.update(1 / fps);
    context.input.fire = true;
    for (let i = 0; i < 5 * fps; i++) {
      weapon.update(1 / fps);
      assert.equal(shots.length, 1 + Math.floor(i * 6 / fps), fps + " Hz, frame " + i);
    }
  }
});
