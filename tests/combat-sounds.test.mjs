import test from "node:test";
import assert from "node:assert/strict";
import { COMBAT_SOUND_GENERATORS, COMBAT_SOUND_LIBRARY, SHOOTER_VOICES, WEAPON_SOUND_BY_ID, relationOf, shotSound } from "../src/audio/combat-sounds.js";
import { ao, Kb, Qb, em, ml } from "../src/audio/synthesis.js";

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
  for (const id of ["shot_lever", "shot_revolver", "shot_ar", "shot_smg", "shot_burst", "shot_volley", "shot_dmr", "shot_shotgun", "shot_pistol", "shot_energy"]) {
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
  assert.equal(hashes.size, 10);
});

test("all ten unique arsenal weapons have an explicit firing family", () => {
  assert.equal(Object.keys(WEAPON_SOUND_BY_ID).length, 10);
  assert.equal(new Set(Object.values(WEAPON_SOUND_BY_ID)).size, 10);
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

// Share of a sound's energy below `cutoff` Hz (one-pole split): enough to tell a thin report from a full one.
function lowShare(data, sr, cutoff) {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sr);
  let y = 0, low = 0, total = 0;
  for (const value of data) {
    y += a * (value - y);
    low += y * y;
    total += value * value;
  }
  return low / total;
}

// Use the mixer's actual seeds, envelopes and sample rate. A unique waveform
// hash alone would also pass for identical guns with different noise seeds.
function measures(id) {
  const { sr, n, peak } = COMBAT_SOUND_LIBRARY[id];
  return Array.from({ length: n }, (_, take) => {
    const clip = COMBAT_SOUND_GENERATORS[id](sr, ao(Kb(id) + take * 7919), take);
    em(clip, sr, 0.0003, 0.012);
    ml(clip, peak / Qb(clip));
    const energy = clip.reduce((sum, v) => sum + v * v, 0);
    assert.ok(Number.isFinite(energy) && energy > 0, id);
    let remaining = energy * 0.9, end = 0;
    while (remaining > 0) remaining -= clip[end++] ** 2;
    return { ms: end * 1000 / sr, bass: lowShare(clip, sr, 200), db: 10 * Math.log10(energy / sr) };
  });
}

test("weapon transients, bass and tails stay distinct across production takes", () => {
  const guns = Object.fromEntries(Object.entries(WEAPON_SOUND_BY_ID).map(([weapon, id]) => [weapon, measures(id)]));
  function separated(left, right, key) {
    assert.ok(Math.max(...guns[left].map(m => m[key])) < Math.min(...guns[right].map(m => m[key])), left + " vs " + right);
  }
  separated("bully", "twin_tap", "ms");
  separated("twin_tap", "m77", "ms");
  separated("m77", "magnum", "bass");
  separated("twin_tap", "b33", "bass");
  separated("b33", "wstr", "ms");
  separated("wstr", "longshot", "ms");
  separated("wstr", "zeus", "ms");
  for (const [weapon, takes] of Object.entries(guns)) {
    const levels = takes.map(m => m.db);
    assert.ok(Math.max(...levels) - Math.min(...levels) < 2, weapon + " varies too much in level");
  }
});

test("each positional voice keeps the weapon's short or long report", () => {
  for (const voice of SHOOTER_VOICES) {
    const time = weapon => measures(shotSound(weapon, voice)).map(m => m.ms);
    assert.ok(Math.max(...time("bully")) < Math.min(...time("longshot")));
    assert.ok(Math.max(...time("twin_tap")) < Math.min(...time("wstr")));
  }
});

test("each weapon sounds different from a mate, a rival hunter and the garrison", () => {
  assert.deepEqual(SHOOTER_VOICES, ["ally", "rival", "garrison"]);
  for (const [weapon, base] of Object.entries(WEAPON_SOUND_BY_ID)) {
    const own = samples(base);
    const heard = Object.fromEntries(SHOOTER_VOICES.map((voice) => {
      const id = shotSound(weapon, voice);
      assert.ok(COMBAT_SOUND_GENERATORS[id], `${id} has no generator`);
      // every voice is positional: the player's own report is the only one on the near bus
      assert.equal(COMBAT_SOUND_LIBRARY[id].bus, "world", `${id} must be positional`);
      const data = samples(id);
      assert.ok(data.every(Number.isFinite), `${id} contains invalid samples`);
      return [voice, data];
    }));
    // a mate's shot is thin, a rival's is full and rings on, the garrison's sits between
    const ally = lowShare(heard.ally, 8000, 200), rival = lowShare(heard.rival, 8000, 200), garrison = lowShare(heard.garrison, 8000, 200);
    assert.ok(ally < garrison && garrison < rival, `${weapon}: low-end order ally ${ally.toFixed(2)} garrison ${garrison.toFixed(2)} rival ${rival.toFixed(2)}`);
    assert.ok(heard.rival.length > own.length && heard.rival.length > heard.garrison.length, `${weapon}: a rival's report has the longest tail`);
  }
  // a rival's fire carries furthest, a mate's least
  assert.ok(COMBAT_SOUND_LIBRARY.rival_shot_ar.ref > COMBAT_SOUND_LIBRARY.garrison_shot_ar.ref);
  assert.ok(COMBAT_SOUND_LIBRARY.garrison_shot_ar.ref > COMBAT_SOUND_LIBRARY.ally_shot_ar.ref);
  assert.ok(COMBAT_SOUND_LIBRARY.ally_shot_ar.peak < COMBAT_SOUND_LIBRARY.garrison_shot_ar.peak);
  assert.equal(shotSound("no-such-gun", "rival"), null);
});

test("an operator's relation to the player comes from the match roster", () => {
  const roster = { hostile: (a, b) => b !== "alpha-2" };
  const match = { roster };
  assert.equal(relationOf({ hunter: { archetype: "vanguard" }, hunt: { id: "alpha-2", match } }), "ally");
  assert.equal(relationOf({ hunter: { archetype: "sentinel" }, hunt: { id: "hounds-1", match } }), "rival");
  assert.equal(relationOf({ hunter: null, hunt: { id: "lair-0", match } }), "garrison");
  assert.equal(relationOf({ archetype: "scav" }), "garrison");
  assert.equal(relationOf(null), "garrison");
});

test("mates and the garrison have their own footsteps", () => {
  for (const id of ["ally_step", "garrison_step"]) {
    const data = samples(id);
    assert.ok(data.every(Number.isFinite));
    assert.ok(data.some((value) => Math.abs(value) > 0.001));
  }
  assert.ok(samples("ally_step").length < samples("human_step").length, "a mate's step is the shortest");
  assert.ok(COMBAT_SOUND_LIBRARY.ally_step.peak < COMBAT_SOUND_LIBRARY.human_step.peak);
});
