// The tactical layer over the gait and aim in human-shells.js: what a body does with its weight
// when it reloads, strikes, throws, takes a hit, drops behind cover, lands or changes guns.
//
// Everything is an offset that is zero at rest, summed once a frame into one flat layer (`L`):
//   px py pz        pelvis, metres (forward, up, anatomical right)
//   hp hy hr        pelvis, radians       pitch + leans back, yaw + turns left, roll + leans right
//   sp sy sr / cp cy cr / np ny nr        spine, chest, neck
//   gx gy gz gr gw gp                     the gun: metres, then roll, yaw (w), pitch
//   fx fy           the firing hand off the grip (a lever being thrown)
// Timed actions are key tables read through one curve; anything that answers a force is a spring,
// so a second hit, or a stop in mid-swing, carries on from where the body is.
import { Vector3 } from "../vendor/three-r180.js";

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// --- springs ------------------------------------------------------------------
// The exact answer for a damped spring over `dt`: it cannot blow up at a low frame rate, and two
// short steps end where one long step does. `w` radians per second, `z` 1 = no overshoot.
const spring = (x = 0) => ({ x, v: 0 });
export function springTo(s, target, w, z, dt) {
  if (dt <= 0) return s.x;
  const x = s.x - target, v = s.v;
  if (z >= 1) {
    const e = Math.exp(-w * dt), j = v + w * x;
    s.x = target + (x + j * dt) * e;
    s.v = (v - w * j * dt) * e;
  } else {
    const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt);
    const c = Math.cos(wd * dt), n = Math.sin(wd * dt), b = (v + z * w * x) / wd;
    s.x = target + e * (x * c + b * n);
    s.v = e * (wd * (b * c - x * n) - z * w * (x * c + b * n));
  }
  return s.x;
}

// --- key tables ----------------------------------------------------------------
// [time, value, time, value, ...] through a cubic that passes every key and stands still at both
// ends.
export function sampleKeys(keys, t) {
  const last = keys.length - 2;
  if (t <= keys[0]) return keys[1];
  if (t >= keys[last]) return keys[last + 1];
  let i = 0;
  while (t >= keys[i + 2]) i += 2;
  const t0 = keys[i], v0 = keys[i + 1], t1 = keys[i + 2], v1 = keys[i + 3], d = t1 - t0;
  const m0 = i === 0 ? 0 : slope(keys[i - 2], keys[i - 1], t0, v0, t1, v1);
  const m1 = i + 2 === last ? 0 : slope(t0, v0, t1, v1, keys[i + 4], keys[i + 5]);
  return hermite((t - t0) / d, v0, v1, m0 * d, m1 * d);
}
// A key that is a peak or a hold is arrived at with no speed left, so nothing swings past it.
function slope(ta, a, tb, b, tc, c) {
  if ((b - a) * (c - b) <= 0) return 0;
  const left = (b - a) / (tb - ta), right = (c - b) / (tc - tb);
  return 2 * left * right / (left + right);
}
function hermite(u, v0, v1, m0, m1) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * v1 + (u3 - u2) * m1;
}

const CHANNELS = ["px", "py", "pz", "hp", "hy", "hr", "sp", "sy", "sr", "cp", "cy", "cr", "np", "ny", "nr",
  "gx", "gy", "gz", "gr", "gw", "gp", "fx", "fy"];
const emptyLayer = () => Object.fromEntries(CHANNELS.map((name) => [name, 0]));
const addClip = (layer, clip, t, weight) => {
  for (const name in clip) layer[name] += sampleKeys(clip[name], t) * weight;
};

// --- reloads -------------------------------------------------------------------
// Time runs 0..1 over whatever the reload lasts. `hand` is the support hand's road: a place at a
// time. Places are on the gun (fore, mag, low, bolt, back, drum, breech) or on the belt (pouch).
const RELOADS = {
  // Box magazine: roll the well up to the eye, strip, fetch, seat with the palm, rack, back on target.
  mag: {
    seconds: 2.1, prop: [0.4, 0.665],
    hand: [0, "fore", 0.09, "mag", 0.14, "mag", 0.21, "low", 0.35, "pouch", 0.42, "pouch", 0.57, "low", 0.64, "mag", 0.665, "seat", 0.71, "mag", 0.79, "bolt", 0.835, "back", 0.87, "bolt", 1, "fore"],
    layer: {
      gr: [0, 0, 0.11, 0.42, 0.34, 0.62, 0.55, 0.52, 0.72, 0.34, 0.8, -0.2, 0.88, -0.14, 1, 0],
      gp: [0, 0, 0.11, 0.3, 0.18, 0.2, 0.36, 0.4, 0.58, 0.46, 0.64, 0.4, 0.675, 0.58, 0.74, 0.34, 0.83, 0.1, 0.87, 0.2, 0.95, -0.03, 1, 0],
      gw: [0, 0, 0.14, 0.14, 0.5, 0.2, 0.72, 0.12, 0.84, -0.08, 1, 0],
      gx: [0, 0, 0.12, -0.05, 0.6, -0.07, 0.83, -0.05, 0.87, -0.015, 1, 0],
      gy: [0, 0, 0.12, 0.02, 0.2, -0.01, 0.6, 0.02, 0.675, 0.06, 0.74, 0.01, 1, 0],
      cy: [0, 0, 0.12, -0.08, 0.35, 0.2, 0.45, 0.22, 0.64, -0.06, 0.8, -0.05, 0.84, 0.1, 1, 0],
      cr: [0, 0, 0.14, 0.03, 0.36, -0.16, 0.45, -0.15, 0.62, 0.02, 0.8, 0.05, 1, 0],
      cp: [0, 0, 0.15, -0.09, 0.38, -0.13, 0.64, -0.12, 0.68, -0.03, 0.76, -0.08, 1, 0],
      np: [0, 0, 0.1, -0.26, 0.24, -0.22, 0.34, 0.04, 0.46, 0.05, 0.56, -0.28, 0.7, -0.24, 0.82, 0, 1, 0],
      ny: [0, 0, 0.12, 0.12, 0.26, 0.1, 0.4, -0.18, 0.56, 0.1, 0.72, 0.08, 0.86, 0, 1, 0],
      py: [0, 0, 0.2, -0.03, 0.6, -0.045, 0.675, -0.02, 0.76, -0.04, 1, 0],
      hy: [0, 0, 0.36, 0.09, 0.66, -0.04, 1, 0],
    },
  },
  // Revolver: muzzle up and slap the empties out, muzzle down to load, flick it shut.
  drum: {
    seconds: 2, prop: [0.44, 0.67],
    hand: [0, "fore", 0.08, "drum", 0.15, "drum", 0.2, "over", 0.235, "drum", 0.38, "pouch", 0.45, "pouch", 0.58, "over", 0.64, "drum", 0.7, "drum", 0.8, "drum", 1, "fore"],
    layer: {
      gp: [0, 0, 0.14, 0.95, 0.2, 1.02, 0.235, 0.86, 0.29, 0.98, 0.46, -0.42, 0.68, -0.5, 0.79, 0.24, 0.87, 0.06, 1, 0],
      gr: [0, 0, 0.1, -0.5, 0.3, -0.62, 0.68, -0.55, 0.775, 0.28, 0.86, 0.05, 1, 0],
      gx: [0, 0, 0.14, -0.13, 0.7, -0.15, 0.8, -0.08, 1, 0],
      gy: [0, 0, 0.14, -0.05, 0.235, -0.09, 0.3, -0.05, 0.66, -0.08, 0.79, -0.02, 1, 0],
      gz: [0, 0, 0.14, -0.09, 0.7, -0.1, 1, 0],
      cr: [0, 0, 0.2, 0.05, 0.4, -0.16, 0.6, 0.02, 0.78, -0.05, 1, 0],
      cy: [0, 0, 0.15, -0.1, 0.4, 0.2, 0.6, -0.06, 0.78, 0.12, 0.88, -0.02, 1, 0],
      cp: [0, 0, 0.2, -0.08, 0.66, -0.15, 0.8, -0.02, 1, 0],
      np: [0, 0, 0.12, -0.2, 0.28, -0.16, 0.38, 0.04, 0.5, -0.32, 0.68, -0.34, 0.8, 0, 1, 0],
      py: [0, 0, 0.235, -0.035, 0.66, -0.05, 0.8, -0.02, 1, 0],
      hy: [0, 0, 0.4, 0.08, 0.7, -0.04, 1, 0],
    },
  },
  // Break-action: thumb it open so the barrels fall, two shells, snap it shut with the whole body.
  shells: {
    seconds: 2.4, prop: [0.33, 0.57],
    hand: [0, "fore", 0.18, "fore", 0.3, "pouch", 0.34, "pouch", 0.46, "breech", 0.495, "breech", 0.53, "over", 0.57, "breech", 0.67, "fore", 1, "fore"],
    layer: {
      gp: [0, 0, 0.08, 0.16, 0.16, -0.72, 0.2, -0.62, 0.25, -0.66, 0.6, -0.62, 0.67, -0.74, 0.775, 0.42, 0.83, 0.02, 0.89, 0.08, 1, 0],
      gr: [0, 0, 0.1, 0.12, 0.3, 0.3, 0.62, 0.26, 0.75, -0.1, 1, 0],
      gx: [0, 0, 0.16, -0.05, 0.62, -0.09, 0.775, 0.03, 1, 0],
      gy: [0, 0, 0.08, 0.03, 0.17, -0.07, 0.6, -0.05, 0.68, -0.09, 0.775, 0.07, 0.85, -0.01, 1, 0],
      cr: [0, 0, 0.32, -0.17, 0.46, 0, 0.68, 0.06, 1, 0],
      cy: [0, 0, 0.32, 0.22, 0.46, -0.05, 0.68, -0.14, 0.76, 0.1, 1, 0],
      cp: [0, 0, 0.17, -0.12, 0.6, -0.17, 0.68, -0.2, 0.76, 0.07, 0.86, -0.02, 1, 0],
      np: [0, 0, 0.14, -0.3, 0.26, -0.08, 0.38, -0.26, 0.62, -0.3, 0.74, 0, 1, 0],
      py: [0, 0, 0.17, -0.04, 0.68, -0.075, 0.775, 0.005, 0.84, -0.03, 1, 0],
      hy: [0, 0, 0.32, 0.1, 0.68, -0.08, 0.78, 0.05, 1, 0],
    },
  },
  // Lever rifle: cradled on its side, two rounds thumbed through the gate, then the lever.
  lever: {
    seconds: 2.4, prop: null,
    hand: [0, "fore", 0.15, "pouch", 0.19, "pouch", 0.32, "gate", 0.37, "gate", 0.49, "pouch", 0.53, "pouch", 0.66, "gate", 0.71, "gate", 0.82, "fore", 1, "fore"],
    layer: {
      gr: [0, 0, 0.14, 0.66, 0.7, 0.72, 0.82, 0.1, 1, 0],
      gp: [0, 0, 0.14, 0.26, 0.32, 0.2, 0.365, 0.29, 0.5, 0.2, 0.66, 0.2, 0.705, 0.3, 0.8, 0.12, 0.88, 0.32, 0.95, -0.04, 1, 0],
      gx: [0, 0, 0.14, -0.05, 0.7, -0.07, 0.88, -0.03, 1, 0],
      gy: [0, 0, 0.14, -0.04, 0.7, -0.05, 0.88, 0.02, 1, 0],
      cr: [0, 0, 0.16, -0.15, 0.33, 0, 0.5, -0.14, 0.67, 0, 1, 0],
      cy: [0, 0, 0.16, 0.18, 0.33, -0.04, 0.5, 0.16, 0.67, -0.04, 1, 0],
      cp: [0, 0, 0.2, -0.12, 0.7, -0.13, 1, 0],
      np: [0, 0, 0.17, -0.06, 0.3, -0.27, 0.38, -0.22, 0.5, 0.03, 0.65, -0.24, 0.72, -0.22, 0.82, 0, 1, 0],
      py: [0, 0, 0.2, -0.04, 0.72, -0.05, 1, 0],
      fx: [0, 0, 0.8, 0, 0.86, 0.085, 0.93, 0, 1, 0],
      fy: [0, 0, 0.8, 0, 0.86, -0.075, 0.93, 0, 1, 0],
    },
  },
};
const RELOAD_OF = { revolver: "drum", wstr: "shells", lever: "lever" };
export const reloadStyle = (weaponId) => RELOADS[RELOAD_OF[weaponId] || "mag"];

// --- strikes, throws, swaps (seconds) ---------------------------------------------
// Coil on the rear leg, then drive the butt of the gun through from the hip.
const WINDUP = { cy: -0.42, hy: -0.24, sy: -0.12, cp: 0.05, px: -0.07, py: -0.075, gw: -0.2, gp: 0.28, gx: -0.11, gy: 0.03, gr: -0.35 };
const STRIKE = {
  cy: [0, -0.42, 0.1, 0.5, 0.2, 0.56, 0.62, 0],
  sy: [0, -0.12, 0.1, 0.16, 0.22, 0.15, 0.6, 0],
  hy: [0, -0.24, 0.07, 0.24, 0.22, 0.26, 0.6, 0],
  cp: [0, 0.05, 0.1, -0.24, 0.24, -0.2, 0.62, 0],
  hp: [0, 0, 0.1, -0.12, 0.24, -0.1, 0.62, 0],
  px: [0, -0.07, 0.1, 0.13, 0.24, 0.11, 0.6, 0],
  py: [0, -0.075, 0.06, -0.03, 0.13, -0.11, 0.3, -0.08, 0.62, 0],
  gw: [0, -0.2, 0.1, 2, 0.19, 2.25, 0.52, 0.2, 0.64, 0],
  gp: [0, 0.28, 0.1, 0.1, 0.22, -0.08, 0.5, -0.24, 0.66, 0],
  gr: [0, -0.35, 0.1, 0.5, 0.24, 0.45, 0.6, 0],
  gx: [0, -0.11, 0.1, 0.27, 0.2, 0.24, 0.42, -0.02, 0.62, 0],
  gy: [0, 0.03, 0.1, 0.1, 0.22, 0.06, 0.44, -0.05, 0.62, 0],
  gz: [0, 0, 0.1, -0.12, 0.22, -0.15, 0.6, 0],
};
// The grenade is already in the air when the body hears of it, so the arm is quick to cock and the
// weight is in the release and the follow-through.
const THROW = {
  cy: [0, 0, 0.12, 0.46, 0.29, -0.5, 0.42, -0.44, 0.82, 0],
  sy: [0, 0, 0.12, 0.14, 0.29, -0.14, 0.7, 0],
  hy: [0, 0, 0.11, 0.2, 0.27, -0.18, 0.7, 0],
  cp: [0, 0, 0.12, 0.16, 0.3, -0.3, 0.42, -0.16, 0.85, 0],
  cr: [0, 0, 0.12, 0.14, 0.3, -0.08, 0.7, 0],
  px: [0, 0, 0.12, -0.06, 0.3, 0.1, 0.8, 0],
  py: [0, 0, 0.12, -0.02, 0.31, -0.085, 0.45, -0.04, 0.85, 0],
  gp: [0, 0, 0.09, -0.5, 0.5, -0.55, 0.85, 0],
  gr: [0, 0, 0.1, 0.35, 0.5, 0.3, 0.85, 0],
  gx: [0, 0, 0.1, -0.08, 0.5, -0.06, 0.85, 0],
  gy: [0, 0, 0.1, -0.1, 0.5, -0.1, 0.85, 0],
};
// The throwing (support) hand, from the chest: up behind the ear, over the top, down across.
const THROW_HAND = [
  [0.11, -0.16, 0.12, -0.42], [0.17, -0.12, 0.33, -0.4], [0.265, 0.36, 0.34, -0.24], [0.38, 0.45, -0.06, -0.04], [0.53, 0.27, -0.3, 0.02], [0.68, 0.2, -0.2, -0.16],
].map(([t, ...p]) => [t, new Vector3(...p)]);
export const THROW_SECONDS = 0.85;
export const SWAP_SECONDS = 0.62;
export const SWAP_HIDE = 0.17; // the old gun goes down for this long, then the new one comes up
const SWAP = {
  gp: [0, 0, 0.17, -1.15, 0.2, -1.2, 0.42, 0.14, 0.52, -0.03, 0.62, 0],
  gy: [0, 0, 0.17, -0.2, 0.22, -0.2, 0.42, 0.025, 0.62, 0],
  gx: [0, 0, 0.17, -0.18, 0.22, -0.18, 0.44, 0.01, 0.62, 0],
  gr: [0, 0, 0.17, 0.75, 0.22, 0.7, 0.45, -0.08, 0.62, 0],
  cr: [0, 0, 0.18, 0.13, 0.42, -0.04, 0.62, 0],
  cy: [0, 0, 0.18, -0.2, 0.42, 0.06, 0.62, 0],
  cp: [0, 0, 0.18, -0.1, 0.42, 0.02, 0.62, 0],
  np: [0, 0, 0.14, -0.2, 0.24, -0.16, 0.4, 0, 0.62, 0],
  py: [0, 0, 0.18, -0.035, 0.42, 0.005, 0.62, 0],
};
const LEVER_THROW = { // the lever after a shot
  fx: [0, 0, 0.16, 0, 0.27, 0.09, 0.41, 0], fy: [0, 0, 0.16, 0, 0.27, -0.08, 0.41, 0],
  gp: [0, 0, 0.16, 0, 0.27, 0.14, 0.36, -0.03, 0.46, 0], gr: [0, 0, 0.16, 0, 0.27, -0.16, 0.45, 0],
  cy: [0, 0, 0.27, -0.05, 0.46, 0],
};
const KICK = { m77: 0.62, bully: 0.42, wstr: 1.6, magnum: 1.25, lever: 1.25, revolver: 1.35 };

export function createTactics(seed = 0) {
  return {
    seed, L: emptyLayer(),
    lean: spring(), side: spring(), lagW: spring(), lagP: spring(), kick: spring(), shove: spring(),
    flinchF: spring(), flinchS: spring(), dip: spring(), tuck: spring(), knee: spring(), work: spring(), coil: spring(),
    last: { velF: 0, velR: 0, hp: null, stagger: 0, recoil: 0, reload: 0, throwT: 0, y: null, step: 0, es: null },
    accF: 0, accR: 0, fallV: 0, air: false,
    reload: 0, reloadOwn: false, reloadW: 0,
    strike: Infinity, toss: Infinity, swap: Infinity, cycle: Infinity,
    prop: 0,
  };
}
export function resetTactics(tac) {
  Object.assign(tac, createTactics(tac.seed));
}

// One step. `ctx`: { speed, run, full, moveW, crouch, crouchV, aim, engaged, sprint, yawRate, rest, phase, up }
// (up: 1 on its feet, 0 on the ground). Returns the layer; hands and feet are asked for below.
export function stepTactics(tac, human, enemy, dt, ctx) {
  const { L, last } = tac;
  for (const name of CHANNELS) L[name] = 0;
  const anim = enemy.anim || {};
  if (anim.portrait) return L;
  if (dt > 0) advance(tac, human, enemy, anim, dt, ctx);

  const { up } = ctx;
  if (up <= 0) return L;
  const steady = 1 - 0.72 * clamp(ctx.aim, 0, 1); // on target the gun is held against the body's motion

  // Weight: into a start, back on the heels in a stop, over the inside foot in a turn.
  const lean = tac.lean.x, side = tac.side.x;
  L.hp -= lean * 0.62;
  L.cp -= lean * 0.38;
  L.px += lean * 0.1;
  L.py -= Math.max(0, -lean) * 0.22 + Math.abs(side) * 0.06;
  L.hr += side * 0.6;
  L.cr += side * 0.4;
  L.pz += side * 0.08;

  if (enemy.shaken > 0.01) tremble(L, human.clock, tac.seed, enemy.shaken);

  // The gun trails the shoulders when the body turns and nods with every footfall.
  L.gw += tac.lagW.x * steady;
  L.gp += tac.lagP.x * steady;
  L.gy += tac.lagP.x * 0.12 * steady;

  // A shot: the shoulder goes back with the butt, the hips a moment later.
  const kick = tac.kick.x, shove = tac.shove.x;
  L.gx -= kick * 0.05;
  L.gp += kick * 0.085;
  L.gr += kick * 0.05 * (tac.seed % 2 ? 1 : -1);
  L.cp += kick * 0.055 + shove * 0.07;
  L.cy -= kick * 0.05 + shove * 0.05;
  L.px -= shove * 0.03;
  L.np -= kick * 0.05;

  // A hit: the torso is thrown, the head whips after it, the gun is knocked off line.
  const ff = tac.flinchF.x, fs = tac.flinchS.x;
  L.cp += ff * 0.3;
  L.sp += ff * 0.14;
  L.cr += fs * 0.26;
  L.cy += fs * 0.24;
  L.px -= ff * 0.07;
  L.pz += fs * 0.05;
  L.py -= (Math.abs(ff) + Math.abs(fs)) * 0.035;
  L.gp += ff * 0.2 - Math.abs(fs) * 0.16;
  L.gw += fs * 0.32;
  L.gr -= fs * 0.3;
  L.gy -= (Math.abs(ff) + Math.abs(fs)) * 0.045;
  const whip = tac.flinchF.v * 0.011;
  L.np -= clamp(whip, -0.3, 0.3);
  L.nr -= clamp(tac.flinchS.v * 0.01, -0.25, 0.25);

  // Dropping behind cover folds the chest over the gun first; standing drives up from the legs.
  const fall = clamp(ctx.crouchV * 0.1, -0.7, 0.7);
  L.cp -= 0.16 * Math.max(0, fall) - 0.1 * Math.min(0, fall);
  L.gp -= 0.2 * fall * steady;
  L.np -= 0.1 * fall;
  // On one knee the back straightens.
  const knee = tac.knee.x;
  L.hp += 0.1 * knee;
  L.py -= 0.035 * knee;
  L.hy += 0.16 * knee;
  L.cy -= 0.16 * knee;
  // Hidden and not aiming: the muzzle comes up past the shoulder, clear of the wall.
  const port = knee * (1 - smooth(0.3, 0.75, ctx.aim)) * (1 - tac.work.x);
  L.gp += 1.2 * port;
  L.gx -= 0.06 * port;
  L.gy -= 0.02 * port;
  L.gw += 0.2 * port;
  L.cp -= 0.08 * port;

  // Off the ground and back onto it.
  const tuck = clamp(tac.tuck.x, 0, 1.15), dip = tac.dip.x;
  L.cp -= 0.12 * tuck;
  L.gy += 0.05 * tuck;
  L.gp += 0.12 * tuck;
  L.gr -= 0.12 * tuck;
  L.py -= dip;
  L.hp -= dip * 1.05;
  L.cp -= dip * 0.5;
  L.np += dip * 0.7;
  L.gy -= dip * 0.3;
  L.gp -= dip * 1.1 * steady;

  // Sprinting, the gun is slung across the chest and rides the shoulders.
  const sprint = ctx.run * (1 - smooth(0.2, 0.42, ctx.aim));
  const beat = Math.sin(TAU * ctx.phase), pump = 1 + 0.8 * (ctx.full || 0);
  L.gw += sprint * (0.72 + 0.16 * pump * beat);
  L.gr += sprint * (0.2 + 0.1 * pump * beat);
  L.gp += sprint * (0.2 - 0.07 * pump * Math.cos(2 * TAU * ctx.phase));
  L.gz -= sprint * (0.07 - 0.018 * pump * beat);
  L.gx += sprint * 0.03;
  L.cy -= sprint * 0.13 * pump * beat;
  L.cr += sprint * 0.05 * pump * beat;
  L.hp -= sprint * 0.06;

  // Working on something: gun down along the leg, eyes on the job.
  const work = tac.work.x;
  if (work > 0.001) {
    const nod = Math.sin(human.clock * 5.3) * 0.02 + Math.sin(human.clock * 2.1) * 0.02;
    L.gp -= 0.55 * work;
    L.gy -= 0.13 * work;
    L.gx -= 0.06 * work;
    L.gr += 0.45 * work;
    L.cp -= (0.1 + 0.2 * knee + nod) * work;
    L.cy -= 0.18 * work;
    L.np -= (0.14 + 0.24 * knee) * work;
  }

  // Standing about: every so often a look round, a look at the gun, or a roll of the shoulders.
  if (ctx.rest > 0.05) idle(L, human.clock, tac.seed, ctx.rest);

  // --- timed actions
  if (tac.reloadW > 0.001) addClip(L, reloadStyle(human.weaponId).layer, tac.reload, tac.reloadW);
  const coil = tac.coil.x;
  if (tac.strike < 0.7) addClip(L, STRIKE, tac.strike, 1);
  else if (coil > 0.001) for (const name in WINDUP) L[name] += WINDUP[name] * coil;
  if (tac.toss < THROW_SECONDS) addClip(L, THROW, tac.toss, 1);
  if (tac.swap < SWAP_SECONDS) addClip(L, SWAP, tac.swap, 1);
  if (tac.cycle < 0.46 && human.weaponId === "lever") addClip(L, LEVER_THROW, tac.cycle, 1);

  // Eyes stay on what they were on: the neck takes back most of what the torso just did.
  L.ny -= (L.hy + L.sy + L.cy) * 0.85;
  L.np -= (L.hp + L.sp + L.cp) * 0.7;
  L.nr -= (L.hr + L.sr + L.cr) * 0.65;
  if (up < 1) for (const name of CHANNELS) L[name] *= up;
  return L;
}

// A grenade went off by it (src/combat/blast.js): bent over the gun, unsteady on its feet, the hands
// and the head shaking.
function tremble(L, clock, seed, w) {
  const at = clock + seed * 3.7;
  const quick = 0.6 * Math.sin(at * 57) + 0.4 * Math.sin(at * 83 + 1.7);
  const other = 0.6 * Math.sin(at * 67 + 0.6) + 0.4 * Math.sin(at * 47 + 2.9);
  const sway = Math.sin(at * 4.7), roll = Math.sin(at * 3.3 + 1.1);
  L.cp += (-0.2 + 0.042 * quick) * w;
  L.cr += (0.08 * roll + 0.048 * other) * w;
  L.cy += (0.06 * sway + 0.038 * quick) * w;
  L.hr += 0.05 * sway * w;
  L.pz += 0.022 * sway * w;
  L.py -= (0.035 + 0.007 * other) * w;
  L.np -= (0.1 - 0.08 * other) * w;
  L.nr += (0.09 * roll + 0.07 * quick) * w;
  L.gp += (-0.2 + 0.09 * other) * w;
  L.gr += (0.12 * roll + 0.08 * quick) * w;
  L.gy += (-0.035 + 0.011 * quick) * w;
}

function idle(L, clock, seed, weight) {
  const span = 7.5, at = clock + seed * 2.7;
  const turn = Math.floor(at / span), t = at - turn * span - 1;
  if (t < 0 || t > 3) return;
  const w = smooth(0, 0.55, t) * (1 - smooth(2.3, 3, t)) * weight;
  const kind = (turn * 7 + seed * 3) % 3;
  if (kind === 0) { // a long look over one shoulder, the gun drifting after the eyes
    const way = (turn + seed) % 2 ? 1 : -1;
    L.ny += 0.5 * way * w;
    L.cy += 0.14 * way * w;
    L.gw += 0.12 * way * smooth(0.3, 1, t) * w;
  } else if (kind === 1) { // tips the receiver up to look at it
    L.gr += 0.55 * w;
    L.gp += 0.34 * w;
    L.gy += 0.03 * w;
    L.np -= 0.28 * w;
    L.ny += 0.1 * w;
  } else { // settles the harness
    const roll = Math.sin(smooth(0.3, 2.4, t) * TAU);
    L.cr += 0.09 * roll * w;
    L.cp += 0.06 * w;
    L.gy += 0.03 * roll * w;
    L.nr += 0.12 * roll * w;
  }
}

function advance(tac, human, enemy, anim, dt, ctx) {
  const { last } = tac;
  // --- what the feet are doing to the weight
  const settle = 1 - Math.exp(-14 * dt);
  tac.accF += (clamp((human.velF - last.velF) / dt, -16, 16) - tac.accF) * settle;
  tac.accR += (clamp((human.velR - last.velR) / dt, -16, 16) - tac.accR) * settle;
  last.velF = human.velF;
  last.velR = human.velR;
  const hold = 1 - 0.45 * clamp(ctx.aim, 0, 1);
  springTo(tac.lean, clamp(tac.accF * 0.021, -0.3, 0.3) * hold, 9.5, 0.55, dt);
  springTo(tac.side, clamp(tac.accR * 0.014 - ctx.yawRate * ctx.speed * 0.012, -0.24, 0.24) * hold, 9, 0.6, dt);
  springTo(tac.lagW, clamp(-ctx.yawRate * 0.075, -0.4, 0.4), 13, 0.5, dt);
  const beat = Math.floor(human.phase * 2); // a boot lands every half cycle
  if (beat !== last.step) {
    last.step = beat;
    if (ctx.moveW > 0.3) tac.lagP.v -= (0.35 + 0.75 * ctx.run) * ctx.moveW;
  }
  springTo(tac.lagP, 0, 15, 0.42, dt);

  // --- shots
  if (human.recoil > last.recoil + 0.3) {
    const force = KICK[human.weaponId] ?? 0.7;
    tac.kick.v += 26 * force;
    tac.shove.v += 9 * force;
    tac.cycle = 0;
  } else tac.cycle += dt;
  last.recoil = human.recoil;
  springTo(tac.kick, 0, 27, 0.52, dt);
  springTo(tac.shove, 0, 11, 0.55, dt);

  // --- hits: from where they came if anybody said so, else from the front and one side
  const stagger = anim.stagger || 0;
  const lost = last.hp != null && enemy.hp < last.hp - 0.5 ? last.hp - enemy.hp : 0;
  if (lost || stagger > last.stagger + 0.4) {
    const force = clamp(lost ? lost / 32 : 0.7, 0.35, 1.15);
    const from = enemy.hitYaw;
    const f = Number.isFinite(from) ? -Math.cos(from - (enemy.yaw || 0)) : 0.9;
    const s = Number.isFinite(from) ? -Math.sin(from - (enemy.yaw || 0)) : 0.55 * human.staggerSide;
    tac.flinchF.v += 20 * force * f;
    tac.flinchS.v += 20 * force * (s + 0.25 * human.staggerSide);
  }
  last.hp = enemy.hp ?? null;
  last.stagger = stagger;
  springTo(tac.flinchF, 0, 13, 0.5, dt);
  springTo(tac.flinchS, 0, 12, 0.5, dt);

  // --- jumps
  const y = enemy.pos?.y ?? 0;
  const vy = last.y == null ? 0 : clamp((y - last.y) / dt, -12, 12);
  last.y = y;
  const air = Boolean(anim.air);
  if (air) tac.fallV = Math.min(tac.fallV, vy);
  if (air && !tac.air) tac.dip.v -= 0.5; // legs drive out long
  if (!air && tac.air) {
    tac.dip.v += clamp(1 + Math.abs(tac.fallV) * 0.42, 1.3, 4.2);
    tac.fallV = 0;
  }
  tac.air = air;
  springTo(tac.tuck, air ? 1 : 0, air ? 11 : 20, 0.8, dt);
  springTo(tac.dip, 0, 12.5, 0.62, dt);

  // --- postures
  const interact = anim.interact || 0; // 1: on something on the ground, 2: on something at hand height
  const still = ctx.speed < 0.35 && !enemy.downed && !enemy.hang; // out of the air it lands on both feet
  const kneel = still && (interact === 1 || anim.crouch > 0.6) ? 1 : 0;
  springTo(tac.knee, kneel, kneel ? 9 : 13, 1, dt);
  springTo(tac.work, interact ? 1 : 0, 9, 1, dt);

  // --- reload. A remote body only says that it is reloading, not how far along it is: it keeps
  // its own clock from the moment it hears.
  const said = clamp(anim.reload || 0, 0, 1);
  if (said > 0) {
    if (last.reload <= 0) tac.reloadOwn = said > 0.3;
    tac.reload = !tac.reloadOwn ? said : last.reload <= 0 ? 0 :
      Math.min(1, tac.reload + dt / reloadStyle(human.weaponId).seconds);
  }
  last.reload = said;
  tac.reloadW += ((said > 0 && !enemy.downed ? 1 : 0) - tac.reloadW) * (1 - Math.exp(-(said > 0 ? 22 : 10) * dt));

  // --- strike
  const winding = enemy.es === "wind";
  if (enemy.es === "lunge" && last.es !== "lunge") tac.strike = 0;
  else tac.strike += dt;
  if (winding) tac.strike = Infinity;
  last.es = enemy.es;
  springTo(tac.coil, winding ? 1 : 0, winding ? 20 : 12, 1, dt);

  // --- throw and swap
  const thrown = enemy.throwT || 0;
  if (thrown > last.throwT + 0.3) tac.toss = 0;
  else tac.toss += dt;
  last.throwT = thrown;
  tac.swap += dt;
}

// --- hands ------------------------------------------------------------------------
// Where the support hand's wrist stops short of the part it holds, in the gun's frame (metres,
// barrel along +X, up +Y, right +Z).
const PLACES = {
  fore: ["foreLocal", 0, 0, 0],
  mag: ["magLocal", -0.05, -0.05, -0.05],
  seat: ["magLocal", -0.04, -0.02, -0.03],
  low: ["magLocal", -0.03, -0.23, -0.1],
  bolt: ["boltLocal", 0.02, 0.05, -0.07],
  back: ["boltLocal", -0.13, 0.05, -0.08],
  drum: ["drumLocal", 0.03, -0.02, -0.09],
  over: ["drumLocal", -0.02, 0.05, -0.17],
  breech: ["drumLocal", -0.02, 0.08, -0.06],
  gate: ["drumLocal", 0.02, -0.05, -0.08],
};
const POUCH = new Vector3(0.05, -0.5, -0.24);
const DRUM = new Vector3(0.11, 0.08, 0);
const pa = new Vector3(), pb = new Vector3(), pc = new Vector3(), pd = new Vector3();
const localOf = { drumLocal: DRUM };

function place(out, name, data, frame) {
  if (name === "fore") return out.copy(frame.fore);
  if (name === "pouch") return out.copy(POUCH).applyQuaternion(frame.chestQ).add(frame.chest);
  const [key, x, y, z] = PLACES[name];
  const at = data[key]?.lengthSq() > 1e-6 ? data[key] : localOf[key] || DRUM;
  return out.copy(at).add(pd.set(x, y, z)).applyQuaternion(frame.mountQ).add(frame.mount);
}

// frame: { fore, chest, chestQ, mount, mountQ }, all in operator space. Moves `hand` to where the
// action has it; returns how much of that was asked for (0: the hand is on the gun).
export function supportHand(tac, human, hand, frame) {
  const data = human.rifle.userData;
  let weight = 0;
  if (tac.reloadW > 0.01) {
    const { hand: road } = reloadStyle(human.weaponId);
    const t = tac.reload;
    let i = 0;
    while (i < road.length - 4 && t >= road[i + 2]) i += 2;
    const u = clamp((t - road[i]) / (road[i + 2] - road[i]), 0, 1);
    place(pa, road[i + 1], data, frame);
    place(pb, road[i + 3], data, frame);
    const eased = u * u * u * (u * (6 * u - 15) + 10); // a reach: quick in the middle, soft at both ends
    pc.copy(pa).lerp(pb, eased);
    // Long reaches bow out and down round the elbow instead of cutting through the body.
    const span = pa.distanceTo(pb), bow = Math.sin(Math.PI * u) * Math.min(0.09, span * 0.22);
    pc.z -= bow;
    pc.y -= bow * 0.35;
    hand.lerp(pc, tac.reloadW);
    weight = tac.reloadW;
  }
  if (tac.toss < THROW_SECONDS) {
    const t = tac.toss, list = THROW_HAND;
    const at = (index, out) => out.copy(list[index][1]).applyQuaternion(frame.chestQ).add(frame.chest);
    let from = 0, to = THROW_SECONDS;
    let i = -1;
    while (i + 1 < list.length && t >= list[i + 1][0]) i++;
    if (i < 0) pa.copy(hand); else { at(i, pa); from = list[i][0]; }
    if (i + 1 < list.length) { at(i + 1, pb); to = list[i + 1][0]; } else pb.copy(hand);
    // through the places, not stopping at them: Catmull-Rom on the neighbours
    if (i > 0) at(i - 1, pc); else pc.copy(i === 0 ? hand : pa);
    if (i + 2 < list.length) at(i + 2, pd); else pd.copy(i + 2 === list.length ? hand : pb);
    const u = clamp((t - from) / (to - from), 0, 1);
    for (const axis of ["x", "y", "z"]) {
      hand[axis] = hermite(u, pa[axis], pb[axis], i < 0 ? 0 : (pb[axis] - pc[axis]) * 0.5, i + 1 >= list.length ? 0 : (pd[axis] - pa[axis]) * 0.5);
    }
    weight = Math.max(weight, smooth(0, 0.06, t) * (1 - smooth(0.7, THROW_SECONDS, t)));
  }
  const work = tac.work.x;
  if (work > 0.001) {
    const low = tac.knee.x, clock = human.clock;
    pa.set(
      0.44 - 0.03 * low + 0.05 * Math.sin(clock * 3.1),
      -0.12 - 0.36 * low + 0.045 * Math.sin(clock * 5.3) * (0.4 + low),
      -0.08 + 0.06 * Math.sin(clock * 2.3),
    ).applyQuaternion(frame.chestQ).add(frame.chest);
    hand.lerp(pa, work);
    weight = Math.max(weight, work);
  }
  if (tac.swap < SWAP_SECONDS) {
    // The off hand lets go as the old gun drops and meets the new one on its way up.
    const w = smooth(0.02, 0.14, tac.swap) * (1 - smooth(0.3, 0.46, tac.swap));
    pa.set(0.2, -0.3, -0.18).applyQuaternion(frame.chestQ).add(frame.chest);
    hand.lerp(pa, w);
    weight = Math.max(weight, w);
  }
  return weight;
}

// The fresh magazine (or loader) is in the hand from the pouch to the gun.
export function propInHand(tac, human) {
  const window = tac.reloadW > 0.5 && reloadStyle(human.weaponId).prop;
  return Boolean(window && tac.reload >= window[0] && tac.reload < window[1]);
}

// --- feet -------------------------------------------------------------------------
// Moves one ankle target for the postures that are not a stride. `side` 1 is the firing side.
// foot: { x, y, z, pitch, turnout }.
export function placeFoot(tac, foot, side, peek) {
  const knee = clamp(tac.knee.x, 0, 1);
  if (knee > 0.001) {
    // Firing knee on the ground beside the support heel, support shin upright in front.
    const x = side > 0 ? -0.33 : 0.27, y = side > 0 ? 0.115 : 0.09;
    const lift = 0.05 * 4 * knee * (1 - knee);
    foot.x += (x - foot.x) * knee;
    foot.y += (y - foot.y) * knee + lift;
    foot.z += (side * (side > 0 ? 0.16 : 0.17) - foot.z) * knee;
    foot.pitch += ((side > 0 ? -0.95 : 0) - foot.pitch) * knee;
    foot.turnout += ((side > 0 ? 0.12 : 0.16) - foot.turnout) * knee;
  }
  // Leaning out loads the outside leg: that boot steps out, the other rolls onto its edge.
  const out = Math.max(0, peek * side) * (1 - knee);
  if (out > 0.001) foot.z += side * 0.13 * out;
  const tuck = clamp(tac.tuck.x, 0, 1.1);
  if (tuck > 0.001) {
    const reach = side > 0 ? -0.14 : 0.2;
    foot.x += (reach - foot.x) * 0.8 * tuck;
    foot.y += (side > 0 ? 0.2 : 0.27) * tuck;
    foot.pitch += ((side > 0 ? -0.75 : -0.2) - foot.pitch) * tuck;
  }
  const brace = clamp(tac.dip.x * 5, 0, 1);
  if (brace > 0.001) foot.z += side * 0.05 * brace;
  return foot;
}

