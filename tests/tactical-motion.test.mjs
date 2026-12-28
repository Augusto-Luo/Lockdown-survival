import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createOperator, landHuman, updateHumanShell } from "../src/enemies/human-shells.js";
import { reloadStyle, sampleKeys, springTo } from "../src/enemies/tactical-motion.js";

const DT = 1 / 60;
const GUNS = ["m77", "bully", "wstr", "magnum", "lever", "revolver"];

function actor(weapon = "m77", style = "vanguard", mode = "engage") {
  const human = createOperator({ id: "tactics", style, team: "alpha" });
  human.setWeapon(weapon);
  human.weaponId = weapon; // the loaded guns have no mesh here; their motion does not need one
  const enemy = { pos: new Vector3(), alive: true, mode, yaw: 0, hp: 100, anim: {} };
  const tick = (frames = 1, each) => {
    for (let i = 0; i < frames; i++) {
      each?.(i * DT);
      updateHumanShell(human, DT, enemy);
    }
  };
  tick(180);
  const at = (bone) => human.body.worldToLocal(bone.getWorldPosition(new Vector3()));
  const joints = () => {
    human.group.updateMatrixWorld(true);
    return [human.bones.head, human.bones.chest, human.bones.arms.L.hand, human.bones.arms.R.hand, human.bones.pelvis, human.bones.legs.L.foot].map(at);
  };
  return { human, enemy, tick, joints };
}
// Runs an action and returns the fastest any tracked joint moved (m/s) and how far one strayed.
function trace(body, seconds, each) {
  const start = body.joints();
  let last = start, speed = 0, reach = 0;
  body.tick(Math.round(seconds / DT), (t) => {
    each(t);
    const now = body.joints();
    now.forEach((p, i) => {
      speed = Math.max(speed, p.distanceTo(last[i]) / DT);
      reach = Math.max(reach, p.distanceTo(start[i]));
    });
    last = now;
  });
  return { speed, reach, start, end: body.joints() };
}

test("a spring ends in the same place whatever the frame rate, and never blows up", () => {
  for (const z of [0.5, 1]) {
    const fine = { x: 0, v: 3 }, coarse = { x: 0, v: 3 };
    for (let i = 0; i < 60; i++) springTo(fine, 1, 12, z, 1 / 120);
    for (let i = 0; i < 5; i++) springTo(coarse, 1, 12, z, 1 / 10);
    assert.ok(Math.abs(fine.x - coarse.x) < 1e-9);
    springTo(coarse, 1, 30, z, 5);
    assert.ok(Math.abs(coarse.x - 1) < 1e-6);
  }
});

test("a key curve passes its keys and never swings past a peak", () => {
  const keys = [0, 0, 0.2, 1, 0.5, 1, 1, 0];
  for (let i = 0; i < keys.length; i += 2) assert.ok(Math.abs(sampleKeys(keys, keys[i]) - keys[i + 1]) < 1e-9);
  for (let t = 0; t <= 1; t += 0.01) assert.ok(sampleKeys(keys, t) <= 1 + 1e-9 && sampleKeys(keys, t) >= -1e-9);
});

test("each kind of gun reloads its own way, in one unbroken motion, and ends where it began", () => {
  assert.equal(new Set(["m77", "wstr", "lever", "revolver"].map(reloadStyle)).size, 4);
  for (const gun of GUNS) {
    const body = actor(gun);
    const { speed, reach, start, end } = trace(body, 2.6, (t) => { body.enemy.anim.reload = t < 1.65 ? Math.max(1e-3, t / 1.65) : 0; });
    assert.ok(reach > 0.25, `${gun}: a hand leaves the gun (${reach.toFixed(2)} m)`);
    assert.ok(speed < 8, `${gun}: no joint jumps (${speed.toFixed(1)} m/s)`);
    end.forEach((p, i) => assert.ok(p.distanceTo(start[i]) < 0.03, `${gun}: joint ${i} came home`));
  }
});

test("a remote body that only says it is reloading still goes through the whole reload", () => {
  const body = actor();
  const seen = new Set();
  body.tick(150, (t) => {
    body.enemy.anim.reload = t < 2.2 ? 0.5 : 0;
    seen.add(Math.round(body.human.tactics.reload * 10));
  });
  assert.ok(seen.size >= 10, `${seen.size} stages`);
});

test("strike, throw, hit, jump and cover move the body without a jump and let it settle", () => {
  const actions = {
    strike: (e, t) => { e.es = t < 0.24 ? "wind" : t < 0.5 ? "lunge" : t < 1 ? "recover" : null; },
    throw: (e, t) => { e.throwT = Math.max(0, 1 - t * 2.2); },
    hit: (e, t) => { if (t === 0) { e.hp -= 40; e.hitYaw = Math.PI; } e.anim.stagger = Math.max(0, 1 - t * 3); },
    jump: (e, t) => { e.anim.air = t < 0.6; },
    cover: (e, t) => { e.anim.crouch = t < 1.2 ? 1 : 0; },
    work: (e, t) => { e.anim.interact = t < 1.2 ? 1 : 0; },
  };
  for (const [name, drive] of Object.entries(actions)) {
    const body = actor();
    const { speed, reach, start, end } = trace(body, 4, (t) => drive(body.enemy, t));
    assert.ok(reach > 0.1, `${name}: ${reach.toFixed(2)} m`);
    assert.ok(speed < (name === "throw" ? 16 : 11), `${name}: ${speed.toFixed(1)} m/s`);
    end.forEach((p, i) => assert.ok(p.distanceTo(start[i]) < 0.04, `${name}: joint ${i} came home`));
  }
});

test("a hit throws the chest the way the shot was going", () => {
  const lean = (hitYaw) => {
    const body = actor();
    const rest = body.joints()[0];
    body.enemy.hp -= 40;
    body.enemy.hitYaw = hitYaw;
    let far = new Vector3();
    body.tick(12, () => { const d = body.joints()[0].sub(rest); if (Math.abs(d.x) > Math.abs(far.x)) far = d; });
    return far.x;
  };
  assert.ok(lean(Math.PI) < -0.03, "from the front: back");
  assert.ok(lean(0) > 0.03, "from behind: forward");
});

test("a gun changed in the field is put away before the new one is seen; a fresh body is just dressed", () => {
  const fresh = createOperator({ id: "fresh", style: "vanguard", team: "alpha" });
  fresh.setWeapon("bully");
  assert.equal(fresh.stowed, null);
  const { human, tick } = actor("m77");
  const old = human.rifle;
  human.setWeapon("bully");
  tick(4);
  assert.ok(human.stowed === old && old.visible && !human.rifle.visible);
  tick(20);
  assert.ok(human.stowed === null && human.rifle.visible && old.parent === null);
});

test("a guard dropped out of the air takes it in both knees and stands up by itself", () => {
  const { human, enemy, tick, joints } = actor("m77", "raider");
  const standing = joints()[4].y;
  enemy.hang = { asleep: false, seed: 0.3, kind: 0, limp: 0, jolt: 1, weight: 0, t: 1 };
  enemy.anim.crouch = 1;
  tick(30);
  assert.ok(human.tactics.knee.x < 0.01, "not on one knee");
  enemy.hang = null;
  enemy.anim.crouch = 0;
  landHuman(human);
  tick(1);
  assert.ok(joints()[4].y < standing - 0.25);
  tick(90);
  assert.ok(Math.abs(joints()[4].y - standing) < 0.02 && human.tactics.knee.x < 0.02);
});
