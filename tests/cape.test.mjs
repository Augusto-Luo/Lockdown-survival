// The Hound suits' cloth (src/enemies/cape.js) and the walk, jog and run it trails behind.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry, Vector3 } from "../src/vendor/three-r180.js";
import { rigCape } from "../src/enemies/cape.js";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";

const step = 1 / 60;
function runner() {
  const human = createOperator({ id: "cape", style: "vanguard", team: "hounds" });
  const enemy = { pos: new Vector3(), alive: true, mode: "patrol", yaw: 0, hp: 100, anim: {} };
  const go = (seconds, speed = 0, each) => {
    for (let t = 0; t < seconds; t += step) {
      enemy.pos.z += speed * step;
      each?.(t);
      updateHumanShell(human, step, enemy);
      human.group.updateMatrixWorld(true);
    }
  };
  go(1);
  // Where the lowest edge of the cloth is, from the hips, in the body's own space: x forward, y up.
  const edge = (tail = 1) => {
    const tip = human.bones.cape[tail].localToWorld(new Vector3(-0.06, -0.32, 0));
    return human.body.worldToLocal(tip).sub(human.bones.pelvis.position);
  };
  return { human, enemy, go, edge };
}

test("every suit's weights still add up once the cloth has its own joints", () => {
  for (const role of ["vanguard", "sentinel", "vulture"]) {
    const file = readFileSync(new URL(`../public/hounds/${role}.glb`, import.meta.url));
    const end = 20 + file.readUInt32LE(12), gltf = JSON.parse(file.subarray(20, end)), at = gltf.meshes[0].primitives[0].attributes;
    const read = (id, Type, width) => {
      const accessor = gltf.accessors[id], from = file.byteOffset + end + 8 + (gltf.bufferViews[accessor.bufferView].byteOffset || 0);
      return new Type(file.buffer.slice(from, from + accessor.count * width * Type.BYTES_PER_ELEMENT));
    };
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(read(at.POSITION, Float32Array, 3), 3));
    geometry.setAttribute("skinIndex", new BufferAttribute(read(at.JOINTS_0, Uint8Array, 4), 4));
    geometry.setAttribute("skinWeight", new BufferAttribute(read(at.WEIGHTS_0, Uint8Array, 4), 4, true));
    assert.ok(rigCape(geometry) > 3000, role);
    const joints = geometry.attributes.skinIndex.array, weights = geometry.attributes.skinWeight.array, used = new Set();
    for (let i = 0; i < weights.length; i += 4) {
      assert.equal(weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3], 255);
      for (let k = i; k < i + 4; k++) if (weights[k]) used.add(joints[k]);
    }
    for (const joint of [18, 19, 20, 21]) assert.ok(used.has(joint), `${role} uses joint ${joint}`);
  }
});

test("the cape hangs at rest, trails a walk, streams behind a run and swings on after a stop", () => {
  const { go, edge } = runner();
  const rest = edge();
  assert.ok(rest.y < -0.66 && rest.x > -0.55, `down the back of the legs: ${rest.toArray()}`);
  go(1.5, 1.5);
  const walk = edge();
  go(1.5, 3.2);
  const jog = edge();
  go(1.5, 5.8);
  const run = edge();
  assert.ok(walk.y < jog.y - 0.08 && jog.y < run.y - 0.08, `each faster, each higher: ${[walk.y, jog.y, run.y].map(y => y.toFixed(2))}`);
  assert.ok(run.x < -0.7, "well behind the body");
  let low = Infinity, front = -Infinity;
  go(0.9, 0, () => { const now = edge(); low = Math.min(low, now.y); front = Math.max(front, now.x); });
  assert.ok(low < rest.y + 0.12, "it comes down again");
  assert.ok(front < 0.12, "and never through the legs");
});

test("falling lifts it, kneeling keeps it off the floor, lying down lays it flat", () => {
  const { human, enemy, go, edge } = runner();
  enemy.pos.y = 5;
  go(0.2);
  let high = -Infinity;
  go(0.6, 0, (t) => { enemy.pos.y = 5 - 10 * t * t; enemy.anim.air = true; high = Math.max(high, edge().y); });
  assert.ok(high > -0.1, `up to the belt or over it: ${high.toFixed(2)}`);
  enemy.anim.air = false;
  go(1.5);
  enemy.anim.crouch = 1;
  go(1.2);
  for (const tail of [1, 2]) assert.ok(edge(tail).y + human.bones.pelvis.position.y > -0.06, "crouched");
  enemy.anim.crouch = 0;
  enemy.downed = true;
  go(1.2);
  for (const bone of [human.bones.hem, ...human.bones.cape]) assert.ok(Math.abs(bone.quaternion.w) > 0.999);
});

test("a squad bot's usual pace is a run, and nobody mistakes it for a walk", () => {
  const { human, enemy, go } = runner();
  const gait = (speed) => {
    let air = 0, frames = 0, lift = 0;
    go(1, speed);
    go(1.5, speed, () => {
      const { L, R } = human.bones.legs;
      frames++;
      if (L.ankle.y > 0.13 && R.ankle.y > 0.13) air++;
      lift = Math.max(lift, L.ankle.y, R.ankle.y);
    });
    return { air: air / frames, lift, run: human.run, full: human.full };
  };
  const walk = gait(1.5);
  enemy.anim.sprint = true;
  const pace = gait(3), flat = gait(5.8);
  assert.ok(walk.run < 0.1 && walk.air < 0.02, "walking keeps a boot on the ground");
  assert.ok(pace.run > 0.85 && pace.air > 0.12, `both boots leave the ground: ${JSON.stringify(pace)}`);
  assert.ok(flat.full > 0.85 && flat.air > pace.air && flat.lift > pace.lift + 0.06 && pace.lift > walk.lift + 0.06);
});
