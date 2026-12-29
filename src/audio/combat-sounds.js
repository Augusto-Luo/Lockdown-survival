// Distinct procedural ballistic and human-operator sound layers. Every sound is
// generated locally; no recordings, autoplay or remote audio assets are needed.
import { gunshots } from "./gunshots.js";
import { Se, Wo, at, dn, ei, tn } from "./synthesis.js";

const buffer = (sr, seconds) => new Float32Array(Math.ceil(sr * seconds));
const mix = (target, source, time, gain, sr) => Se(target, source, time, gain, sr);

// A mate sounds tight and muffled. Rivals carry further, with a leading
// crack and a darker, longer reflection. The garrison has a metallic ring.
export const SHOOTER_VOICES = ["ally", "rival", "garrison"];

function voiced(base, voice) {
  return (sr, random, variant) => {
    const dry = base(sr, random, variant);
    if (voice === "ally") {
      tn(dry, "hp", 470, 0.707, sr);
      tn(dry, "lp", 3950, 0.707, sr);
      mix(dry, ei(sr, 0.05, 2500, 1700, 0.012, 0.014, 0.0008), 0, 0.18, sr);
      return dry;
    }
    if (voice === "rival") {
      // Reflect this gun's own report. A common long bass tail masks the
      // signature of short weapons in rapid bursts.
      const out = buffer(sr, dry.length / sr + 0.16);
      mix(out, at(sr, random, 0.012, 0.002, { hp: 4800 }), 0, 0.73, sr);
      mix(out, dry, 0.003, 1, sr);
      tn(dry, "lp", 1460, 0.7, sr);
      mix(out, dry, 0.055, 0.32, sr);
      mix(out, dry, 0.125, 0.15, sr);
      return out;
    }
    tn(dry, "hp", 185, 0.707, sr);
    tn(dry, "lp", 2550, 1.1, sr);
    mix(dry, dn(sr, 0.24, [[1180, 0.06, 0.5], [1770, 0.04, 0.32], [2950, 0.022, 0.2]], random), 0.006, 0.3, sr);
    return dry;
  };
}

// A mate's footfall: soft and low, no kit rattle, so it never passes for someone closing in.
function allyStep(sr, random, variant) {
  const out = buffer(sr, 0.2);
  mix(out, ei(sr, 0.08, 150 + variant * 8, 70, 0.02, 0.03), 0, 0.5, sr);
  mix(out, at(sr, random, 0.09, 0.02, { lp: 520, att: 0.006 }), 0, 0.7, sr);
  return out;
}

// The garrison wears plate: a heavy boot with a clank behind it.
function garrisonStep(sr, random, variant) {
  const out = buffer(sr, 0.36);
  mix(out, ei(sr, 0.14, 96 + variant * 6, 38, 0.02, 0.05), 0, 1, sr);
  mix(out, at(sr, random, 0.12, 0.02, { lp: 700, att: 0.004 }), 0, 0.8, sr);
  mix(out, dn(sr, 0.12, [[620 + variant * 40, 0.03, 0.5], [1240, 0.02, 0.3], [2100, 0.012, 0.2]], random), 0.03, 0.5, sr);
  return out;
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

// The coil's hum while it charges, a seamless half-second loop: every partial runs a whole
// number of cycles, so the mixer can bend its pitch and level with the charge.
function coilHum(sr) {
  const seconds = 0.5, out = buffer(sr, seconds), n = Math.round(sr * seconds);
  const partials = [[110, 0.5], [220, 0.34], [330, 0.2], [440, 0.26], [880, 0.2], [1760, 0.1], [2640, 0.06]];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let value = 0;
    for (const [freq, gain] of partials) value += Math.sin(Math.PI * 2 * freq * t) * gain;
    // a 24 Hz flutter and a slower 6 Hz swell, both periodic over the loop
    out[i] = value * (0.72 + 0.2 * Math.sin(Math.PI * 2 * 24 * t) + 0.08 * Math.sin(Math.PI * 2 * 6 * t));
  }
  return Wo(out, 1.6);
}

// The coil is full: a relay snaps shut and a high pip confirms it.
function coilFull(sr, random) {
  const out = buffer(sr, 0.3);
  mix(out, at(sr, random, 0.012, 0.002, { hp: 3000 }), 0, 0.8, sr);
  mix(out, ei(sr, 0.22, 2640, 2640, 0.01, 0.07, 0.001), 0.004, 0.5, sr);
  mix(out, ei(sr, 0.22, 3960, 3960, 0.01, 0.05, 0.001), 0.03, 0.3, sr);
  return out;
}

// The ring of a grenade: the wire drags through its hole, lets go with a snap, and the ring sings.
function grenadePin(sr, random, variant) {
  const out = buffer(sr, 0.5), up = 1 + (variant - 1) * 0.05;
  for (let i = 0; i < 4; i++) mix(out, at(sr, random, 0.02, 0.005, { bp: (3100 + i * 420) * up, q: 3 }), i * 0.011, 0.22 + i * 0.07, sr);
  mix(out, at(sr, random, 0.03, 0.004, { hp: 2400 }), 0.056, 0.95, sr);
  mix(out, ei(sr, 0.04, 760 * up, 420, 0.008, 0.01, 0.0005), 0.056, 0.5, sr);
  mix(out, dn(sr, 0.4, [[2960 * up, 0.075, 0.42], [4420 * up, 0.1, 0.5], [6870 * up, 0.06, 0.3], [9150 * up, 0.03, 0.16]], random), 0.058, 0.62, sr);
  // it swings back against the knuckle
  mix(out, dn(sr, 0.12, [[4420 * up, 0.03, 0.5], [6870 * up, 0.02, 0.35]], random), 0.158 + variant * 0.013, 0.3, sr);
  return out;
}

export const COMBAT_SOUND_GENERATORS = {
  coil_hum: coilHum,
  coil_full: coilFull,
  ...gunshots,
  human_step: humanStep,
  human_gear: gear,
  human_radio: radio,
  human_down: humanDown,
  grenade_pin: grenadePin,
};

for (const voice of SHOOTER_VOICES) {
  for (const [id, base] of Object.entries(gunshots)) COMBAT_SOUND_GENERATORS[`${voice}_${id}`] = voiced(base, voice);
}
COMBAT_SOUND_GENERATORS.ally_step = allyStep;
COMBAT_SOUND_GENERATORS.garrison_step = garrisonStep;

export const WEAPON_SOUND_BY_ID = {
  lever: "shot_lever", revolver: "shot_revolver",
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
  coil_hum: { peak: 0.5, n: 1, loop: 1 },
  coil_full: { bus: "near", peak: 0.5, max: 1, pri: 8, n: 1 },
  shot_lever: { bus: "gun", peak: .88, max: 4, pri: 10, n: 3 },
  shot_revolver: { bus: "gun", peak: .84, max: 4, pri: 9, n: 3 },
  shot_ar: { bus: "gun", peak: 0.78, max: 5, pri: 9, n: 4 },
  shot_smg: { bus: "gun", peak: 0.7, max: 6, pri: 9, n: 4 },
  shot_burst: { bus: "gun", peak: 0.75, max: 5, pri: 9, n: 4 },
  shot_volley: { bus: "gun", peak: 0.77, max: 4, pri: 10, n: 3 },
  shot_dmr: { bus: "gun", peak: 0.87, max: 4, pri: 10, n: 3 },
  shot_shotgun: { bus: "gun", peak: 0.84, max: 3, pri: 10, n: 3 },
  shot_pistol: { bus: "gun", peak: 0.81, max: 3, pri: 9, n: 3 },
  shot_energy: { bus: "gun", peak: 0.84, max: 3, pri: 10, n: 3 },
  human_step: { bus: "world", peak: 0.62, max: 5, pri: 3, n: 4, ref: 5, roll: 0.75 },
  human_gear: { bus: "world", peak: 0.28, max: 4, pri: 2, n: 4, ref: 4, roll: 0.8 },
  human_radio: { bus: "world", peak: 0.48, max: 3, pri: 6, n: 3, ref: 8, roll: 0.55 },
  human_down: { bus: "world", peak: 0.82, max: 3, pri: 7, n: 3, ref: 7, roll: 0.55 },
  grenade_pin: { bus: "world", peak: 0.5, max: 4, pri: 6, n: 3, ref: 4, roll: 0.9 },
};

// The same events play without the optional recording (e.g. no Vorbis decoder).
const mechanisms = {
  lever_open: 520, lever_close: 750, lever_insert: 1130,
  revolver_open: 920, revolver_eject: 1840, revolver_insert: 1270, revolver_close: 655,
};
for (const [id, hz] of Object.entries(mechanisms)) {
  COMBAT_SOUND_LIBRARY[id] = { bus: "near", peak: .43, max: 2, pri: 7, n: 2 };
  COMBAT_SOUND_GENERATORS[id] = (sr, random, variant) => {
    const out = buffer(sr, .26);
    mix(out, at(sr, random, .075, .014, { hp: 550, lp: 5400 }), 0, .62, sr);
    mix(out, dn(sr, .16, [[hz, .024, .65], [hz * 2.13, .015, .45]], random), .003, .6, sr);
    mix(out, at(sr, random, .06, .009, { hp: 1000 }), .04 + .007 * variant, .53, sr);
    return out;
  };
}

// Positional and scaled by who is shooting: a rival's shot is the loudest thing on the map, a
// mate's stays in the background.
const VOICE_MIX = {
  ally: { bus: "world", peak: 0.5, max: 4, pri: 5, n: 2, ref: 6, roll: 0.9 },
  rival: { bus: "world", peak: 0.86, max: 6, pri: 8, n: 3, ref: 12, roll: 0.42 },
  garrison: { bus: "world", peak: 0.74, max: 6, pri: 7, n: 2, ref: 8, roll: 0.55 },
};
for (const voice of SHOOTER_VOICES) {
  for (const id of Object.keys(gunshots)) COMBAT_SOUND_LIBRARY[`${voice}_${id}`] = { ...VOICE_MIX[voice] };
}
COMBAT_SOUND_LIBRARY.ally_step = { bus: "world", peak: 0.3, max: 3, pri: 2, n: 3, ref: 4, roll: 1 };
COMBAT_SOUND_LIBRARY.garrison_step = { bus: "world", peak: 0.7, max: 5, pri: 3, n: 3, ref: 6, roll: 0.7 };

for (const definition of Object.values(COMBAT_SOUND_LIBRARY)) definition.sr = 32000;

// Who an operator is to the listening player: "ally" (their mate), "rival" (a hunter on another
// team) or "garrison" (the Boss squad, patrols, and anything outside a match).
export function relationOf(enemy) {
  const hunt = enemy?.hunt;
  if (!hunt?.match || !enemy.hunter) return "garrison";
  return hunt.match.roster.hostile("player", hunt.id) ? "rival" : "ally";
}

// The sound id for `weaponId` fired by a shooter of that relation, or null for an unknown weapon.
export function shotSound(weaponId, relation) {
  const base = WEAPON_SOUND_BY_ID[weaponId];
  return base ? `${relation}_${base}` : null;
}
