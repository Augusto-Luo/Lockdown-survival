import test from "node:test";
import assert from "node:assert/strict";
import { COMBAT_SOUND_GENERATORS, COMBAT_SOUND_LIBRARY, WEAPON_SOUND_BY_ID } from "../src/audio/combat-sounds.js";
import { ao } from "../src/audio/synthesis.js";

function samples(id, variant = 0) {
  const gen = COMBAT_SOUND_GENERATORS[id];
  const sr = 8000;
  let result = gen(sr, ao(4207 + variant), variant);
  if (result && typeof result.next === "function") {
    let step;
    do step = result.next(); while (!step.done);
    result = step.value;
  }
  return Array.isArray(result) ? result[0] : result;
}

test("every ballistic class has finite, non-silent and distinct synthesis", () => {
  const hashes = new Set();
  for (const id of ["shot_ar", "shot_smg", "shot_burst", "shot_volley", "shot_dmr", "shot_shotgun", "shot_pistol", "shot_energy"]) {
    const data = samples(id);
    let peak = 0;
    for (const value of data) {
      assert.ok(Number.isFinite(value), `${id} contains invalid samples`);
      peak = Math.max(peak, Math.abs(value));
    }
    assert.ok(peak > 0.01, `${id} is silent`);
    assert.ok(data.length > 1000);
    const fingerprint = Array.from(data.filter((_, i) => i % 97), (v) => Math.round(v * 1000)).join(",");
    hashes.add(fingerprint);
  }
  assert.equal(hashes.size, 8);
});

test("all eight unique arsenal weapons have an explicit firing family", () => {
  assert.equal(Object.keys(WEAPON_SOUND_BY_ID).length, 8);
  assert.equal(new Set(Object.values(WEAPON_SOUND_BY_ID)).size, 8);
  for (const [id, sound] of Object.entries(WEAPON_SOUND_BY_ID)) {
    assert.ok(COMBAT_SOUND_GENERATORS[sound], `${id} has no generator`);
    assert.ok(COMBAT_SOUND_LIBRARY[sound], `${id} has no mixer entry`);
  }
});

test("human boots, cloth gear, radio and falls replace mechanical feedback", () => {
  for (const id of ["human_step", "human_gear", "human_radio", "human_down"]) {
    const first = samples(id, 0), second = samples(id, 1);
    assert.ok(first.every(Number.isFinite));
    assert.ok(first.some((value) => Math.abs(value) > 0.001));
    assert.notDeepEqual(Array.from(first.slice(0, 300)), Array.from(second.slice(0, 300)));
  }
});
