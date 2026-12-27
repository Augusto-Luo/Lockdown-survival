import test from "node:test";
import assert from "node:assert/strict";
import { WEAPON_SOUND_BY_ID } from "../src/audio/combat-sounds.js";
import { SHOT_SEND, probeShotSpace, shotImpulse, createShotSpace } from "../src/audio/shot-space.js";

test("the firing position and listener axes determine round-trip wall time and stereo side", () => {
  const origin = { x: 1, y: 1.6, z: 2 };
  const physics = {
    raycast(p, dir) {
      assert.equal(p, origin);
      return dir.z < 0 ? { dist: 34.3 } : null;
    },
  };
  const left = probeShotSpace(physics, origin, [0, 0, 1], false);
  assert.equal(left.inside, false);
  assert.equal(left.taps.length, 1);
  assert.ok(left.taps[0].pan < 0 && Math.abs(left.taps[0].delay - .2) < .0001);
  const right = probeShotSpace(physics, origin, [0, 0, -1], false);
  assert.ok(right.taps[0].pan > 0);
});

test("use short returns in enclosed rooms and declared interiors, keep open canopies outdoors", () => {
  const probe = hit => probeShotSpace({ raycast: (_, d) => hit(d) ? { dist: 3 } : null }, {}, null, false);
  assert.equal(probe(d => d.y || d.x).inside, true);
  assert.equal(probe(d => d.y || d.x > 0).inside, false);
  assert.equal(probe(d => !d.y).inside, false);
  assert.deepEqual(probeShotSpace(null, {}, null, true), { inside: true, taps: [] });
});

test("early room diffusion and long stereo outdoor returns survive sample-rate changes", () => {
  const energy = a => a.reduce((sum, v) => sum + v * v, 0);
  const reference = [false, true].map(inside => energy(shotImpulse(32000, inside, 0)));
  for (const sr of [32000, 44100, 48000]) {
    const room = shotImpulse(sr, true, 0), yard = shotImpulse(sr, false, 0);
    assert.ok(energy(room.subarray(0, .1 * sr)) > .1);
    assert.equal(energy(yard.subarray(0, .1 * sr)), 0);
    assert.ok(energy(yard.subarray(sr)) > .001);
    assert.ok(Math.abs(energy(yard) / reference[0] - 1) < .05);
    assert.ok(Math.abs(energy(room) / reference[1] - 1) < .05);
    assert.notDeepEqual(yard, shotImpulse(sr, false, 1));
  }
});

test("all eight reports have sends, bursts are damped and recycled spatial voices lose both sends", () => {
  assert.deepEqual(Object.keys(SHOT_SEND).sort(), Object.keys(WEAPON_SOUND_BY_ID).sort());
  assert.equal(Math.max(...Object.values(SHOT_SEND)), SHOT_SEND.longshot);
  const node = () => ({ connect() {}, gain: { setValueAtTime(v) { this.value = v; } }, frequency: {}, Q: {} });
  const space = createShotSpace({
    sampleRate: 32000, createGain: node, createConvolver: node, createBiquadFilter: node,
    createBuffer: (_, n) => ({ getChannelData: () => new Float32Array(n) }),
  }, node());
  const levels = [], source = { connect: send => levels.push(send.gain.value) };
  for (const t of [0, .08, .17, 1]) space.reflect(source, "bully", 1, { taps: [] }, t);
  assert.ok(levels[0] > levels[1] && levels[2] === levels[1] && levels[3] === levels[0]);
  const voice = { pan: node() };
  space.spatial(voice, "longshot", false, 0);
  assert.ok(voice.echo[0].value > 0 && voice.echo[1].value === 0);
  space.spatial(voice, "wstr", true, 1);
  assert.ok(voice.echo[0].value === 0 && voice.echo[1].value > 0);
  space.spatial(voice, undefined, true, 2);
  assert.deepEqual(voice.echo.map(g => g.value), [0, 0]);
});
