// Short, seeded one-shots. The mixer caches each take, fades its edges and
// normalizes to the listed peak. Times below are in seconds.
import {
  St as buffer, Se as mix, at as noise, dn as modes, ei as sweep, Wo as saturate,
} from "./synthesis.js";

function flesh(sr, rng, variant) {
  const out = buffer(sr, 0.105);
  // A fabric tear over a low, quickly damped thump and a softer second slap.
  mix(out, noise(sr, rng, 0.04, 0.004, { hp: 1200, lp: 5400 }), 0, 0.85, sr);
  mix(out, sweep(sr, 0.095, 350 + variant * 20, 87, 0.007, 0.018), 0.001, 0.85, sr);
  mix(out, noise(sr, rng, 0.09, 0.016, { hp: 180, lp: 1200 }), 0.002, 0.75, sr);
  mix(out, noise(sr, rng, 0.045, 0.006, { bp: 1680 }), 0.013 + rng() * 0.008, 0.62, sr);
  mix(out, noise(sr, rng, 0.073, 0.014, { bp: 720, att: 0.002 }), 0.018, 0.48, sr);
  return saturate(out, 1.3);
}

function head(sr, rng, variant) {
  const out = buffer(sr, 0.12);
  // Short, hollow double crack. Keep the sustained high ring for a lethal hit.
  mix(out, noise(sr, rng, 0.03, 0.003, { hp: 3200, lp: 9800 }), 0, 1.1, sr);
  mix(out, modes(sr, 0.07, [[1050 + 55 * variant, 0.009, 0.68], [2420, 0.007, 0.38], [3850, 0.004, 0.3]], rng), 0, 1, sr);
  mix(out, sweep(sr, 0.095, 550, 158, 0.009, 0.019), 0.002, 0.8, sr);
  mix(out, noise(sr, rng, 0.06, 0.008, { hp: 900, lp: 4800 }), 0.009 + rng() * 0.003, 0.85, sr);
  mix(out, modes(sr, 0.082, [[1850, 0.011, 0.51], [3900, 0.009, 0.26]], rng), 0.012, 1, sr);
  return saturate(out, 1.3);
}

function armor(sr, rng, variant) {
  const out = buffer(sr, 0.17);
  // Plate flex, inharmonic metal ping, then a small loose fastener rattles.
  mix(out, noise(sr, rng, 0.042, 0.006, { hp: 700, lp: 7600 }), 0, 1, sr);
  mix(out, sweep(sr, 0.09, 470, 157, 0.005, 0.013), 0.001, 0.65, sr);
  mix(out, modes(sr, 0.16, [
    [805 + variant * 18, 0.018, 0.43], [1560, 0.024, 0.4],
    [2790 - variant * 52, 0.023, 0.35], [4730, 0.012, 0.24],
  ], rng), 0.002, 1, sr);
  mix(out, noise(sr, rng, 0.052, 0.008, { bp: 3450, q: 2.1 }), 0.022 + rng() * 0.008, 0.45, sr);
  return saturate(out, 1.15);
}

function shield(sr, rng, variant) {
  const out = buffer(sr, 0.22);
  // A taut field springs back up to pitch. A detuned partial beats on the tail.
  const pitch = 975 + 30 * variant;
  mix(out, noise(sr, rng, 0.07, 0.009, { hp: 2300, lp: 8500 }), 0, 0.86, sr);
  mix(out, sweep(sr, 0.12, 290, 83, 0.009, 0.026), 0, 0.7, sr);
  mix(out, sweep(sr, 0.2, 725, pitch, 0.014, 0.046), 0.002, 0.66, sr);
  mix(out, sweep(sr, 0.2, 1450, pitch * 2 + 23, 0.014, 0.038), 0.002, 0.35, sr);
  mix(out, noise(sr, rng, 0.18, 0.032, { bp: 2510, q: 2, att: 0.016 }), 0.008, 0.44, sr);
  return out;
}

function shieldBreak(sr, rng) {
  const out = buffer(sr, 0.46);
  // Invert the shield chirp into a brownout. Fragments scatter and decay
  // while the low end of the field collapses.
  mix(out, noise(sr, rng, 0.14, 0.02, { hp: 1200, lp: 9500 }), 0, 1, sr);
  mix(out, sweep(sr, 0.4, 985, 68, 0.036, 0.062), 0.002, 0.7, sr);
  mix(out, sweep(sr, 0.33, 1993, 125, 0.034, 0.046), 0.002, 0.32, sr);
  mix(out, sweep(sr, 0.4, 164, 49, 0.035, 0.068), 0.006, 0.74, sr);
  mix(out, noise(sr, rng, 0.42, 0.065, { hp: 330, lp: 3300, att: 0.015 }), 0.008, 0.65, sr);
  for (let i = 0; i < 11; i++) {
    const pitch = 1740 + rng() * 2650;
    const shard = modes(sr, 0.18, [[pitch, 0.032, 1], [pitch * 1.62, 0.018, 0.52]], rng);
    mix(out, shard, 0.012 + i * i * 0.002 + rng() * 0.012, 0.3 * (1 - i / 13), sr);
  }
  return saturate(out, 1.1);
}

function concrete(sr, rng, variant) {
  const out = buffer(sr, 0.25);
  // Sharp spall over a dusty bloom, followed by loose grains of aggregate.
  mix(out, noise(sr, rng, 0.05, 0.005, { hp: 1400, lp: 9700 }), 0, 1, sr);
  mix(out, noise(sr, rng, 0.15, 0.021, { bp: 470 + variant * 76, q: 1.2 }), 0.001, 0.94, sr);
  mix(out, noise(sr, rng, 0.21, 0.037, { hp: 320, lp: 3400, att: 0.006 }), 0.004, 0.59, sr);
  for (let i = 0; i < 11; i++) {
    const grain = noise(sr, rng, 0.022, 0.003, { bp: 1200 + rng() * 3500, q: 2.8 });
    mix(out, grain, 0.009 + i * i * 0.0018 + rng() * 0.01, 0.42 - i * 0.031, sr);
  }
  return out;
}

function metal(sr, rng, variant) {
  const out = buffer(sr, 0.43);
  // A sheet of steel has a long low flexural mode and a brief sliding screech.
  const base = 356 + variant * 29;
  mix(out, noise(sr, rng, 0.06, 0.005, { hp: 2100, lp: 10500 }), 0, 1.1, sr);
  mix(out, modes(sr, 0.42, [
    [base, 0.085, 0.42], [base * 1.57, 0.061, 0.29], [base * 2.39, 0.068, 0.23],
    [base * 4.77, 0.052, 0.27], [base * 7.6, 0.044, 0.22], [base * 11.3, 0.035, 0.17],
  ], rng), 0, 1, sr);
  mix(out, sweep(sr, 0.19, 3870, 2570, 0.021, 0.031, 0.003), 0.002, 0.27, sr);
  mix(out, noise(sr, rng, 0.16, 0.026, { bp: 920, q: 1.7 }), 0.008, 0.4, sr);
  return out;
}

function glass(sr, rng) {
  const out = buffer(sr, 0.49);
  // A brittle leading fracture, then irregular groups of small falling shards.
  mix(out, noise(sr, rng, 0.13, 0.015, { hp: 2500, lp: 11800 }), 0, 1.2, sr);
  mix(out, noise(sr, rng, 0.09, 0.012, { bp: 980 }), 0, 0.54, sr);
  mix(out, noise(sr, rng, 0.32, 0.052, { hp: 4700, att: 0.016 }), 0.006, 0.52, sr);
  for (let i = 0; i < 24; i++) {
    const pitch = 1730 + rng() * 3240;
    const ring = modes(sr, 0.14, [[pitch, 0.024, 1], [pitch * 1.73, 0.013, 0.5]], rng);
    mix(out, ring, 0.003 + i * i * 0.0006 + rng() * 0.014, 0.33 - i * 0.011, sr);
  }
  return out;
}

function dirt(sr, rng) {
  const out = buffer(sr, 0.19);
  mix(out, noise(sr, rng, 0.16, 0.026, { lp: 660, hp: 85 }), 0, 1, sr);
  mix(out, noise(sr, rng, 0.135, 0.02, { bp: 1850, att: 0.004 }), 0.002, 0.55, sr);
  for (let i = 0; i < 10; i++) {
    const grit = noise(sr, rng, 0.018, 0.002, { bp: 1700 + rng() * 3600 });
    mix(out, grit, 0.013 * (i + rng()), 0.46 - i * 0.036, sr);
  }
  return out;
}

function rubber(sr, rng, variant) {
  const out = buffer(sr, 0.14);
  mix(out, noise(sr, rng, 0.065, 0.009, { lp: 1200 }), 0, 0.84, sr);
  mix(out, sweep(sr, 0.13, 196 + variant * 16, 74, 0.018, 0.025), 0.001, 0.95, sr);
  mix(out, sweep(sr, 0.09, 490, 850, 0.017, 0.013, 0.004), 0.012, 0.28, sr);
  return out;
}

// The target is still alive. Use one muted, descending electronic blip.
function down(sr, rng) {
  const out = buffer(sr, 0.115);
  mix(out, noise(sr, rng, 0.042, 0.005, { bp: 1470 }), 0, 0.58, sr);
  mix(out, sweep(sr, 0.11, 1240, 940, 0.012, 0.022), 0, 0.68, sr);
  mix(out, sweep(sr, 0.098, 2480, 1880, 0.012, 0.016), 0, 0.32, sr);
  return out;
}

// Kill confirmations share a latch sound with a stable pitch across takes. A
// single low closure for a kill, a higher double tap with a glassy overtone
// for a headshot. The second tap is part of the same buffer and voice.
function confirmation(headshot) {
  return (sr, rng) => {
    const out = buffer(sr, headshot ? 0.32 : 0.23);
    mix(out, noise(sr, rng, 0.045, 0.006, { hp: 1450, lp: 7000 }), 0, 0.85, sr);
    mix(out, sweep(sr, 0.17, 320, 91, 0.013, 0.031), 0.001, 0.68, sr);
    if (headshot) {
      mix(out, modes(sr, 0.14, [[1568, 0.023, 0.74], [3136, 0.017, 0.33]]), 0, 1, sr);
      mix(out, noise(sr, rng, 0.04, 0.004, { hp: 3100 }), 0.044, 0.62, sr);
      mix(out, modes(sr, 0.27, [[2093, 0.052, 0.55], [4186, 0.022, 0.28], [1046, 0.048, 0.29]]), 0.045, 1, sr);
    } else {
      mix(out, sweep(sr, 0.085, 1310, 660, 0.006, 0.016), 0, 0.66, sr);
      mix(out, modes(sr, 0.21, [[523, 0.042, 0.57], [1046, 0.03, 0.4], [2093, 0.014, 0.2]]), 0.016, 1, sr);
    }
    return out;
  };
}

export const IMPACT_SOUNDS = {
  impact_flesh: { gen: flesh, sr: 32000, bus: "near", peak: 0.56, n: 4, max: 3, pri: 7 },
  impact_head: { gen: head, sr: 32000, bus: "near", peak: 0.58, n: 3, max: 3, pri: 8 },
  impact_armor: { gen: armor, sr: 32000, bus: "near", peak: 0.53, n: 3, max: 3, pri: 7 },
  impact_shield: { gen: shield, sr: 32000, bus: "world", peak: 0.65, n: 3, max: 4, pri: 7, ref: 8, roll: 0.52 },
  shield_break: { gen: shieldBreak, sr: 32000, bus: "world", peak: 0.7, n: 2, max: 2, pri: 9, ref: 10, roll: 0.45 },
  impact_concrete: { gen: concrete, sr: 32000, bus: "world", peak: 0.68, n: 3, max: 4, pri: 4, ref: 4, roll: 0.7 },
  impact_metal: { gen: metal, sr: 32000, bus: "world", peak: 0.55, n: 3, max: 4, pri: 4, ref: 4, roll: 0.7 },
  impact_glass: { gen: glass, sr: 32000, bus: "world", peak: 0.57, n: 3, max: 3, pri: 4, ref: 4, roll: 0.7 },
  impact_dirt: { gen: dirt, sr: 32000, bus: "world", peak: 0.67, n: 3, max: 3, pri: 4, ref: 4, roll: 0.7 },
  impact_rubber: { gen: rubber, sr: 32000, bus: "world", peak: 0.62, n: 3, max: 3, pri: 4, ref: 4, roll: 0.7 },
  confirm_down: { gen: down, sr: 32000, bus: "near", peak: 0.59, n: 2, max: 2, pri: 9 },
  confirm_kill: { gen: confirmation(false), sr: 32000, bus: "near", peak: 0.6, n: 2, max: 2, pri: 10 },
  confirm_headshot: { gen: confirmation(true), sr: 32000, bus: "near", peak: 0.65, n: 2, max: 2, pri: 10 },
};
