// Distinct procedural ballistic and human-operator sound layers. Every sound is
// generated locally; no recordings, autoplay or remote audio assets are needed.
import { KR, Se, Wo, at, dn, ei, tn } from "./synthesis.js";

const buffer = (sr, seconds) => new Float32Array(Math.ceil(sr * seconds));
const mix = (target, source, time, gain, sr) => Se(target, source, time, gain, sr);

function ballistic(kind) {
  return (sr, random, variant) => {
    const seconds = { shotgun: 0.64, energy: 1.05, volley: 0.48, burst: 0.3, smg: 0.3, pistol: 0.34 }[kind] || 0.44;
    const out = buffer(sr, seconds);
    if (kind === "energy") {
      // A coil letting go of a full charge: a crack, a zap falling four octaves, a chest thump
      // and a ringing rail behind it.
      mix(out, at(sr, random, 0.02, 0.003, { hp: 3800 }), 0, 1.2, sr);
      mix(out, ei(sr, 0.4, 2900 + variant * 120, 95, 0.05, 0.2, 0.0008), 0, 0.85, sr);
      mix(out, ei(sr, 0.55, 120, 34, 0.06, 0.24, 0.002), 0.004, 1.25, sr);
      mix(out, dn(sr, 0.7, [[620, 0.22, 0.42], [1240, 0.16, 0.3], [1860, 0.12, 0.2], [3720, 0.06, 0.16]], random), 0.02, 0.5, sr);
      mix(out, at(sr, random, 0.6, 0.13, { hp: 240, lp: 3200, att: 0.006 }), 0.03, 0.55, sr);
      mix(out, at(sr, random, 0.3, 0.03, { bp: 5200, q: 1.6 }), 0.012, 0.5, sr);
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

// The same eight weapons, heard from three kinds of shooter. The player's own gun keeps the dry
// report above. A mate's is tight and muffled with a soft tick; a rival hunter's has a crack ahead
// of it, a chest thump and a long tail and carries across the map; the garrison's is boxy with a
// metallic ring. The class of weapon stays recognisable in all three.
export const SHOOTER_VOICES = ["ally", "rival", "garrison"];

function voiced(kind, voice) {
  const base = ballistic(kind);
  return (sr, random, variant) => {
    const dry = base(sr, random, variant);
    if (voice === "ally") {
      const out = Float32Array.from(dry);
      tn(out, "hp", 700, 0.707, sr);
      tn(out, "lp", 3000, 0.707, sr);
      mix(out, ei(sr, 0.05, 2500, 1700, 0.012, 0.014, 0.0008), 0, 0.3, sr);
      return out;
    }
    if (voice === "rival") {
      const out = buffer(sr, dry.length / sr + 0.34);
      mix(out, at(sr, random, 0.014, 0.003, { hp: 4800 }), 0, 1.3, sr);
      mix(out, dry, 0.004, 1, sr);
      mix(out, ei(sr, 0.34, 100, 33, 0.03, 0.15, 0.001), 0.004, 0.5, sr);
      mix(out, at(sr, random, 0.5, 0.12, { hp: 220, lp: 2600, att: 0.01 }), 0.03, 0.55, sr);
      return Wo(out, 2.2);
    }
    const out = buffer(sr, dry.length / sr + 0.14);
    mix(out, dry, 0, 1, sr);
    tn(out, "hp", 130, 0.707, sr);
    tn(out, "lp", 1700, 1.1, sr);
    mix(out, dn(sr, 0.24, [[1180, 0.06, 0.5], [1770, 0.04, 0.32], [2950, 0.022, 0.2]], random), 0.006, 0.4, sr);
    return Wo(out, 1.5);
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

export const COMBAT_SOUND_GENERATORS = {
  coil_hum: coilHum,
  coil_full: coilFull,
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

const SHOT_KINDS = { shot_ar: "ar", shot_smg: "smg", shot_burst: "burst", shot_volley: "volley", shot_dmr: "dmr", shot_shotgun: "shotgun", shot_pistol: "pistol", shot_energy: "energy" };
for (const voice of SHOOTER_VOICES) {
  for (const [id, kind] of Object.entries(SHOT_KINDS)) COMBAT_SOUND_GENERATORS[`${voice}_${id}`] = voiced(kind, voice);
}
COMBAT_SOUND_GENERATORS.ally_step = allyStep;
COMBAT_SOUND_GENERATORS.garrison_step = garrisonStep;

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
  coil_hum: { peak: 0.5, n: 1, loop: 1 },
  coil_full: { bus: "near", peak: 0.5, max: 1, pri: 8, n: 1 },
  shot_ar: { bus: "near", peak: 0.95, max: 5, pri: 9, n: 4 },
  shot_smg: { bus: "near", peak: 0.8, max: 6, pri: 9, n: 4 },
  shot_burst: { bus: "near", peak: 0.86, max: 5, pri: 9, n: 4 },
  shot_volley: { bus: "near", peak: 0.96, max: 4, pri: 10, n: 3 },
  shot_dmr: { bus: "near", peak: 0.98, max: 4, pri: 10, n: 3 },
  shot_shotgun: { bus: "near", peak: 0.98, max: 3, pri: 10, n: 3 },
  shot_pistol: { bus: "near", peak: 0.92, max: 3, pri: 9, n: 3 },
  shot_energy: { bus: "near", peak: 1, max: 3, pri: 10, n: 3 },
  human_step: { bus: "world", peak: 0.62, max: 5, pri: 3, n: 4, ref: 5, roll: 0.75 },
  human_gear: { bus: "world", peak: 0.28, max: 4, pri: 2, n: 4, ref: 4, roll: 0.8 },
  human_radio: { bus: "world", peak: 0.48, max: 3, pri: 6, n: 3, ref: 8, roll: 0.55 },
  human_down: { bus: "world", peak: 0.82, max: 3, pri: 7, n: 3, ref: 7, roll: 0.55 },
};

// Positional and scaled by who is shooting: a rival's shot is the loudest thing on the map, a
// mate's stays in the background.
const VOICE_MIX = {
  ally: { bus: "world", peak: 0.5, max: 4, pri: 5, n: 2, ref: 6, roll: 0.9 },
  rival: { bus: "world", peak: 0.98, max: 6, pri: 8, n: 3, ref: 12, roll: 0.42 },
  garrison: { bus: "world", peak: 0.82, max: 6, pri: 7, n: 2, ref: 8, roll: 0.55 },
};
for (const voice of SHOOTER_VOICES) {
  for (const id of Object.keys(SHOT_KINDS)) COMBAT_SOUND_LIBRARY[`${voice}_${id}`] = { ...VOICE_MIX[voice] };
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
