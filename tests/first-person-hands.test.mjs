import test from "node:test";
import assert from "node:assert/strict";
import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "../src/vendor/three-r180.js";
import { HANDLING_CUTS } from "../src/audio/handling-cuts.js";
import { probeShotDepth } from "../src/audio/shot-space.js";
import { SHAPES, blendHand, fitGrip, reachThumb, surfacePoints } from "../src/weapons/hand-pose.js";
import { aimLineArm, createLineArm } from "../src/weapons/linearms.js";
import { createMuzzleSmoke } from "../src/weapons/muzzle-smoke.js";
import { USE_KINDS, chestPoint, createUseView, plateCells, useCues, usePose } from "../src/weapons/use-view.js";

const across = { point: [0, 0, -1], back: [0, 1, 0] };
const bar = (radius) => {
  const root = new Group(), mesh = new Mesh(new CylinderGeometry(radius, radius, 0.24, 16), new MeshBasicMaterial());
  mesh.rotation.z = Math.PI / 2; // along the hand's X, as a grip is
  root.add(mesh);
  return surfacePoints(root, root, [[0, 0, 0]]);
};

test("fingers close on what is there: the thicker it is the less they bend, and nothing gives a fist", () => {
  const bend = ({ curl }) => curl[5] + curl[6] + curl[7]; // the index finger
  const thin = fitGrip(bar(0.012), [0, 0, 0], across), thick = fitGrip(bar(0.034), [0, 0, 0], across);
  const empty = fitGrip([], [0, 0, 0], across);
  assert.ok(bend(thick) < bend(thin) - 0.3, `${bend(thick)} against ${bend(thin)}`);
  assert.ok(bend(thin) < bend(empty) - 0.2);
  assert.ok(thick.offset.y > thin.offset.y + 0.015, "the palm rests on it, not in it");
});

test("a hand opens and closes finger by finger, and every bone stays finite at any wrist", () => {
  const arm = createLineArm("left"), { pose, bones } = arm.userData;
  const open = { turn: null, offset: new Vector3(), curl: SHAPES.open }, fist = { ...open, curl: SHAPES.fist };
  blendHand(arm, open, fist, 0.5);
  const done = (f) => (pose.curl[f * 4 + 2] - SHAPES.open[f * 4 + 2]) / (SHAPES.fist[f * 4 + 2] - SHAPES.open[f * 4 + 2]);
  assert.ok(done(4) > done(2) && done(2) > done(1), "closing, the little finger leads and the index is last");
  blendHand(arm, open, fist, 1);
  for (let k = 0; k < 20; k++) assert.ok(Math.abs(pose.curl[k] - SHAPES.fist[k]) < 1e-6);
  for (const elbow of [[0, 0, 1], [0, 0, -1], [0.4, -0.5, 0.1]]) {
    aimLineArm(arm, new Vector3(...elbow));
    for (const { position, quaternion } of bones) assert.ok([...position.toArray(), ...quaternion.toArray()].every(Number.isFinite));
  }
});

test("a supply is used on the body: contacts and needle on the chest, the charge into the plates", () => {
  const near = (hand) => {
    let least = Infinity;
    for (let u = -1; u <= 1; u += 0.05) for (let v = 0; v <= 1; v += 0.05) least = Math.min(least, Math.hypot(...chestPoint(u, v).map((x, k) => x - hand[k])));
    return least;
  };
  for (const id of Object.keys(USE_KINDS)) {
    let filled = 0;
    for (let p = 0; p <= 1; p += 0.01) {
      const { fill, charge, hand } = usePose(id, p);
      assert.ok(fill >= filled - 1e-9 && Math.abs(fill + charge - 1) < 1e-9);
      if (fill > filled + 1e-6) assert.ok(near(hand) < 0.03, `${id} at ${p.toFixed(2)}: it gives only while it touches`);
      filled = fill;
    }
    assert.equal(filled, 1);
    for (const [, gun, cue] of useCues(id, -1, 1)) assert.ok(HANDLING_CUTS[gun]?.[cue], `${gun}.${cue} is a sound there is`);
  }
  const thumb = reachThumb(new Vector3(0.09, -0.02, 0));
  assert.ok(thumb.every(Number.isFinite));
});

test("the view shows the supply only while it is used, whole or broken off", () => {
  const camera = new Group(), player = { viewKick: { pitch: 0, yaw: 0, roll: 0 } }, heard = [];
  const view = createUseView({ camera, player, events: { emit: (name, { cue }) => heard.push(cue) } });
  view.update(1 / 60, null);
  assert.equal(view.root.visible, false);
  const use = { id: "armor_kit", t: 0, duration: 2.5 };
  for (; use.t < 1.8; use.t += 1 / 60) view.update(1 / 60, use);
  assert.equal(view.root.visible, true);
  assert.ok(heard.length >= 3 && new Set(heard).size === heard.length, "each sound once");
  assert.ok(plateCells().length > 40);
  for (let i = 0; i < 15; i++) view.update(1 / 60, null);
  assert.equal(view.root.visible, false);
});

test("smoke thickens while the trigger is held and clears after", () => {
  const smoke = createMuzzleSmoke(() => 0.5);
  const alphas = [];
  for (let i = 0; i < 12; i++) {
    for (const { alpha } of smoke.shot("m77")) alphas.push(alpha);
    for (let k = 0; k < 10; k++) smoke.update(1 / 60);
  }
  assert.ok(alphas.at(-1) > alphas[0] * 1.8, `${alphas[0]} to ${alphas.at(-1)}`);
  const thick = smoke.density;
  for (let k = 0; k < 180; k++) smoke.update(1 / 60);
  assert.ok(smoke.density < thick * 0.2);
});

test("a shot's echo is as deep as the place: closet, hall, street, open yard", () => {
  // Walls at `side` to the right and left and `along` ahead and behind, a lid at `roof`.
  const place = (side, along, roof) => ({
    raycast: (_, dir, limit) => {
      const dist = dir.y ? roof : Math.min(side / Math.max(1e-6, Math.abs(dir.x)), along / Math.max(1e-6, Math.abs(dir.z)));
      return dist < limit ? { dist } : null;
    },
  });
  const from = { x: 0, y: 1.6, z: 0 }, matrix = [1, 0, 0];
  const [closet, hall, street, yard] = [[2, 2, 3], [18, 24, 12], [9, 400, 400], [400, 400, 400]].map((walls, i) => probeShotDepth(place(...walls), from, matrix, { inside: i < 2 }));
  const loudest = ({ mix }) => Object.entries(mix).sort((a, b) => b[1] - a[1])[0][0];
  assert.deepEqual([closet, hall, street, yard].map(loudest), ["room", "hall", "street", "yard"]);
  assert.ok(closet.size < hall.size && hall.size < yard.size);
  assert.ok(Math.max(...hall.taps.map((tap) => tap.delay)) > 0.06 && closet.taps.every((tap) => tap.delay < 0.03));
  assert.equal(yard.taps.length, 0);
});
