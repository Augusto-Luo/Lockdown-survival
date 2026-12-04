// Distinct procedural ballistic and human-operator sound layers. Every sound is
// generated locally; no recordings, autoplay or remote audio assets are needed.
import { KR, Se, Wo, at, dn, ei } from "./synthesis.js";

const buffer = (sr, seconds) => new Float32Array(Math.ceil(sr * seconds));
const mix = (target, source, time, gain, sr) => Se(target, source, time, gain, sr);

function ballistic(kind) {
  return (sr, random, variant) => {
    const seconds = { shotgun: 0.64, energy: 0.5, volley: 0.48, burst: 0.3, smg: 0.3, pistol: 0.34 }[kind] || 0.44;
    const out = buffer(sr, seconds);
    if (kind === "energy") {
      mix(out, ei(sr, 0.26, 1750 + variant * 90, 130, 0.035, 0.17, 0.001), 0, 0.75, sr);
      mix(out, dn(sr, 0.32, [[940, 0.045, 0.5], [1880, 0.07, 0.3], [3760, 0.04, 0.24]], random), 0.018, 0.55, sr);
      mix(out, at(sr, random, 0.22, 0.022, { bp: 4300, q: 1.4 }), 0.012, 0.7, sr);
    } else {
      const crack = { smg: 0.42, pistol: 0.7, burst: 0.58, volley: 0.82 }[kind] || 0.88;
      mix(out, KR(sr, random, variant), 0, crack, sr);
      const bass = {
        shotgun: [105, 32, 0.28], dmr: [145, 43, 0.19], pistol: [280, 95, 0.07],
        smg: [280, 95, 0.055], burst: [320, 120, 0.045], volley: [165, 48, 0.14], ar: [180, 52, 0.11],
      }[kind];
      const bassGain = { shotgun: 1.5, dmr: 0.72, smg: 0.24, burst: 0.22, volley: 0.65 }[kind] || 0.38;
      mix(out, ei(sr, 0.3, bass[0], bass[1], 0.025, bass[2], 0.001), 0, bassGain, sr);
      if (kind === "smg") mix(out, at(sr, random, 0.07, 0.004, { hp: 3300, lp: 10500 }), 0.014, 0.5, sr);
      if (kind === "pistol") mix(out, at(sr, random, 0.09, 0.003, { hp: 1800, lp: 9000 }), 0.006, 0.5, sr);
      if (kind === "burst") {
        mix(out, at(sr, random, 0.065, 0.003, { hp: 2600, lp: 11000 }), 0.004, 0.62, sr);
        mix(out, dn(sr, 0.05, [[2100, 0.018, 0.4], [3400, 0.012, 0.2]], random), 0.009, 0.32, sr);
      }
      if (kind === "volley") {
        mix(out, dn(sr, 0.2, [[880, 0.08, 0.45], [1760, 0.11, 0.28], [2640, 0.06, 0.18]], random), 0.025, 0.55, sr);
        mix(out, at(sr, random, 0.24, 0.025, { hp: 160, lp: 2600, att: 0.004 }), 0.035, 0.4, sr);
      }
      if (kind === "shotgun") {
        mix(out, at(sr, random, 0.42, 0.04, { lp: 1700, hp: 90, att: 0.001 }), 0.008, 1.1, sr);
        mix(out, dn(sr, 0.13, [[720, 0.04, 0.5], [1530, 0.025, 0.32]], random), 0.055, 0.55, sr);
      }
      if (kind === "dmr") mix(out, at(sr, random, 0.31, 0.055, { hp: 180, lp: 2400, att: 0.005 }), 0.045, 0.48, sr);
    }
    return Wo(out, kind === "shotgun" ? 1.8 : 1.35);
  };
}

function humanStep(sr, random, variant) {
  const out = buffer(sr, 0.34);
  mix(out, ei(sr, 0.1, 125 + variant * 9, 49, 0.018, 0.035), 0, 0.9, sr);
  mix(out, at(sr, random, 0.11, 0.018, { lp: 900, att: 0.004 }), 0, 0.85, sr);
  mix(out, dn(sr, 0.08, [[1450, 0.012, 0.28], [2670, 0.008, 0.18]], random), 0.025, 0.32, sr);
  return out;
}

function gear(sr, random, variant) {
  const out = buffer(sr, 0.25);
  for (let index = 0; index < 4; index++) {
    mix(out, dn(sr, 0.05, [[1250 + variant * 90, 0.009, 0.45], [2700, 0.007, 0.28], [3900, 0.005, 0.16]], random), 0.012 + index * 0.032, 0.34 - index * 0.04, sr);
  }
  return out;
}

function radio(sr, random, variant) {
  const out = buffer(sr, 0.42);
  mix(out, at(sr, random, 0.3, 0.045, { bp: 1800, q: 1.8, att: 0.012 }), 0, 0.3, sr);
  for (let index = 0; index < 3; index++) {
    mix(out, ei(sr, 0.085, 760 + variant * 70 + index * 170, 620 + index * 90, 0.014, 0.032, 0.003), index * 0.095, 0.42, sr);
  }
  return out;
}

function humanDown(sr, random, variant) {
  const out = buffer(sr, 0.85);
  mix(out, at(sr, random, 0.28, 0.045, { lp: 1200, att: 0.012 }), 0, 0.52, sr);
  mix(out, ei(sr, 0.4, 150 + variant * 10, 54, 0.07, 0.12, 0.008), 0.03, 0.7, sr);
  mix(out, ei(sr, 0.2, 95, 37, 0.025, 0.075), 0.32, 1.1, sr);
  mix(out, gear(sr, random, variant), 0.34, 1.3, sr);
  return Wo(out, 1.1);
}

export const COMBAT_SOUND_GENERATORS = {
  shot_ar: ballistic("ar"),
  shot_smg: ballistic("smg"),
  shot_burst: ballistic("burst"),
  shot_volley: ballistic("volley"),
  shot_dmr: ballistic("dmr"),
  shot_shotgun: ballistic("shotgun"),
  shot_pistol: ballistic("pistol"),
  shot_energy: ballistic("energy"),
  human_step: humanStep,
  human_gear: gear,
  human_radio: radio,
  human_down: humanDown,
};

export const WEAPON_SOUND_BY_ID = {
  m77: "shot_ar",
  twin_tap: "shot_burst",
  b33: "shot_volley",
  longshot: "shot_dmr",
  bully: "shot_smg",
  magnum: "shot_pistol",
  wstr: "shot_shotgun",
  zeus: "shot_energy",
};

export const COMBAT_SOUND_LIBRARY = {
  shot_ar: { bus: "near", peak: 0.95, max: 5, pri: 9, n: 4 },
  shot_smg: { bus: "near", peak: 0.8, max: 6, pri: 9, n: 4 },
  shot_burst: { bus: "near", peak: 0.86, max: 5, pri: 9, n: 4 },
  shot_volley: { bus: "near", peak: 0.96, max: 4, pri: 10, n: 3 },
  shot_dmr: { bus: "near", peak: 0.98, max: 4, pri: 10, n: 3 },
  shot_shotgun: { bus: "near", peak: 0.98, max: 3, pri: 10, n: 3 },
  shot_pistol: { bus: "near", peak: 0.92, max: 3, pri: 9, n: 3 },
  shot_energy: { bus: "near", peak: 0.88, max: 4, pri: 9, n: 3 },
  human_step: { bus: "world", peak: 0.62, max: 5, pri: 3, n: 4, ref: 5, roll: 0.75 },
  human_gear: { bus: "world", peak: 0.28, max: 4, pri: 2, n: 4, ref: 4, roll: 0.8 },
  human_radio: { bus: "world", peak: 0.48, max: 3, pri: 6, n: 3, ref: 8, roll: 0.55 },
  human_down: { bus: "world", peak: 0.82, max: 3, pri: 7, n: 3, ref: 7, roll: 0.55 },
};

for (const definition of Object.values(COMBAT_SOUND_LIBRARY)) definition.sr = 32000;
