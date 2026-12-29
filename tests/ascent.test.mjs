import test from "node:test";
import assert from "node:assert/strict";
import { CylinderGeometry, Group } from "../src/vendor/three-r180.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { AFTERGLOW, createAscents, liftAt, liftCentre } from "../src/effects/ascent.js";
import { BEAM, createSkyBeam } from "../src/effects/sky-beam.js";

const { lift, radius } = BOUNTY.extraction;

test("whoever stands in the ring is drawn to the beacon, then up, without a jump, and is gone at the end", () => {
  const centre = { x: 10, y: 2, z: -4 }, from = { x: 16, y: 2.2, z: -1 }, out = {}, step = 1 / 60;
  let last = { ...from }, left = 1;
  const flat = (at) => Math.hypot(at.x - centre.x, at.z - centre.z);
  for (let t = 0; t <= lift.seconds; t += step) {
    left = liftAt(t, { from, centre, ...lift }, out);
    assert.ok(Math.hypot(out.x - last.x, out.y - last.y, out.z - last.z) < 0.6, `a jump at ${t.toFixed(2)}`);
    assert.ok(out.y >= last.y - 1e-9 && flat(out) <= flat(last) + 1e-9, "inwards and upwards, never back");
    if (t < lift.seconds - 0.4) assert.equal(left, 1);
    last = { ...out };
  }
  assert.ok(flat(last) < 1 && last.y > from.y + lift.rise * 0.95 && left < 0.02);
});

test("somebody who goes along from elsewhere goes up where they are", () => {
  const beacon = { x: 0, y: 0, z: 0 }, near = { x: radius, y: 0, z: 0 }, far = { x: 80, y: 0, z: 0 };
  assert.equal(liftCentre(near, beacon, radius), beacon);
  assert.equal(liftCentre(far, beacon, radius), far);
  const out = {};
  liftAt(lift.seconds / 2, { from: far, centre: far, ...lift }, out);
  assert.deepEqual([out.x, out.z], [80, 0]);
});

test("the light is there from the start, shows while somebody goes and is dark again after", () => {
  const stage = new Group(), unit = new CylinderGeometry(1, 1, 1, 8, 1, true);
  const ascents = createAscents(stage, { wall: unit, column: unit, pool: unit }, 2);
  const made = stage.children.length;
  assert.equal(ascents.running, 0);
  ascents.start({ x: 1, y: 0, z: 2 }, 0xb4ff33, { radius, ...lift });
  ascents.start({ x: 9, y: 0, z: 2 }, 0xff3b2f, { radius: 1.5, ...lift });
  for (let t = 0; t < lift.seconds; t += 0.05) ascents.update(0.05, { x: 1, y: 5, z: 2 });
  assert.equal(ascents.running, 2);
  for (const group of stage.children) for (const mesh of group.children) {
    assert.ok(Number.isFinite(mesh.material.opacity) && mesh.material.opacity >= 0);
    assert.ok(mesh.scale.x > 0 && mesh.scale.y > 0);
  }
  for (let t = 0; t < AFTERGLOW + 0.1; t += 0.05) ascents.update(0.05);
  assert.equal(ascents.running, 0);
  assert.equal(stage.children.length, made, "nothing is made in the match");
  ascents.dispose();
});

test("the beam over a running beacon reaches the sky, is faint beside it, strong from afar, and goes out when it is through", () => {
  const stage = new Group(), beam = createSkyBeam(stage), { uniforms } = beam.mesh.material, at = { x: 4, y: 1.4, z: -3 };
  const run = (seconds, more) => { for (let t = 0; t < seconds; t += 0.05) beam.update(0.05, { at, colour: 0xb4ff33, running: true, age: 5 + t, away: 200, ...more }); };
  assert.equal(beam.mesh.visible, false);
  run(0.5);
  assert.ok(beam.mesh.visible && uniforms.high.value > BEAM.height * 0.95 && BEAM.height > 300);
  assert.deepEqual(beam.mesh.position.toArray(), [4, 1.4, -3]);
  const afar = uniforms.level.value;
  run(0.1, { away: 4 });
  assert.ok(uniforms.level.value < afar * 0.15, "it must not hide who is behind it");
  const from = uniforms.phase.value;
  beam.update(0.1, { at, colour: 0xb4ff33, running: true, age: 9, period: 1.25 });
  assert.ok(Math.abs((uniforms.phase.value - from + 1) % 1 - 0.08) < 1e-6, "a pulse for every beat");
  run(0.5, { running: false });
  assert.equal(beam.mesh.visible, false);
  beam.dispose();
  assert.equal(stage.children.length, 0);
});
