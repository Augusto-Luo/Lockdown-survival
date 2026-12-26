import test from "node:test";
import assert from "node:assert/strict";
import { IMPACT_SOUNDS } from "../src/audio/impact-sounds.js";
import { Go } from "../src/audio/library.js";
import { Kb, Qb, ao, em, ml, tn } from "../src/audio/synthesis.js";

// Use the mixer's seeds, edge fades and peak normalization. Compare relative
// energy across frequency bands and time windows, independent of output gain.
function take(id, i) {
  const { sr, gen, peak } = IMPACT_SOUNDS[id];
  const samples = gen(sr, ao(Kb(id) + i * 7919), i);
  em(samples, sr, 0.0003, 0.012);
  return ml(samples, peak / Qb(samples));
}

function energy(samples) {
  return samples.reduce((sum, x) => sum + x * x, 0);
}

function profile(id) {
  const { sr, n } = IMPACT_SOUNDS[id];
  return Array.from({ length: n }, (_, i) => {
    const data = take(id, i);
    const total = energy(data);
    return {
      bright: energy(tn(data.slice(), "hp", 1200, 0.707, sr)) / total,
      tail: energy(data.subarray(Math.round(sr * 0.04))) / total,
    };
  });
}

test("impact takes are registered, distinct, short and finite at their real mixer settings", () => {
  const near = ["impact_flesh", "impact_head", "impact_armor", "confirm_down", "confirm_kill", "confirm_headshot"];
  for (const [id, def] of Object.entries(IMPACT_SOUNDS)) {
    assert.equal(Go[id].gen, def.gen);
    assert.equal(Go[id].bus, near.includes(id) ? "near" : "world");
    assert.ok(def.max <= 4 && def.n >= 2 && def.peak < 1);
    const fingerprints = new Set();
    for (let i = 0; i < def.n; i++) {
      const data = take(id, i);
      assert.ok(data.length <= def.sr * 0.5 && data.every(Number.isFinite), id);
      const rms = Math.sqrt(energy(data) / data.length);
      assert.ok(rms > 0.01 && rms < 0.22, id);
      fingerprints.add(Array.from(data.slice(16, 80), x => Math.round(x * 1000)).join());
    }
    assert.equal(fingerprints.size, def.n, id);
  }
});

test("the impact transients separate body, head, plate and resonating shield", () => {
  assert.ok(profile("impact_flesh").every(p => p.bright < 0.25));
  assert.ok(profile("impact_head").every(p => p.bright > 0.25 && p.bright < 0.45));
  assert.ok(profile("impact_armor").every(p => p.bright > 0.45 && p.tail < 0.08));
  assert.ok(profile("impact_shield").every(p => p.tail > 0.08 && p.tail < 0.3));
  assert.ok(profile("shield_break").every(p => p.tail > 0.3));
});

test("a down is short, a kill resolves low, a headshot has a bright second strike", () => {
  assert.ok(profile("confirm_down").every(p => p.tail < 0.08));
  assert.ok(profile("confirm_kill").every(p => p.tail > 0.08 && p.bright < 0.3));
  assert.ok(profile("confirm_headshot").every(p => p.tail > 0.3 && p.bright > 0.45));
});

test("material cues separate the dry crack, sheet ring, shards, grit and muffled rubber", () => {
  assert.ok(profile("impact_concrete").every(p => p.tail < 0.2 && p.bright > 0.45));
  assert.ok(profile("impact_metal").every(p => p.tail > 0.2 && p.bright < 0.65));
  assert.ok(profile("impact_glass").every(p => p.tail > 0.2 && p.bright > 0.8));
  assert.ok(profile("impact_dirt").every(p => p.bright > 0.12 && p.bright < 0.45));
  assert.ok(profile("impact_rubber").every(p => p.bright < 0.12));
});
