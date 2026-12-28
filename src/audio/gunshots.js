// Procedural one-shots baked by the mixer. One trigger event is one cartridge,
// including on burst weapons. The actual gun clock supplies the burst rhythm.
import { Se as mix, Wo as saturate, at as noise, dn as modes, ei as sweep, tn as filter } from "./synthesis.js";

// Times in the recipes are milliseconds. Gas is a band of turbulent air,
// pressure a very short pitch drop, and metal a cluster of decaying resonances.
// Bounce only the early report. The room reverb is already on the mixer bus.
function layers(sr, random, variant, ms) {
  const out = new Float32Array(Math.round(ms * sr / 1000));
  const tune = [1, 0.975, 1.018, 0.99][variant & 3];
  const timing = 0.96 + random() * 0.08;
  const add = (start, sound, level) => mix(out, sound, start * timing / 1000, level, sr);
  function gas(start, gain, decay, low, high, attack = 0.2) {
    const length = Math.min(ms - start, decay * 6);
    add(start, noise(sr, random, length / 1000, decay / 1000,
      { hp: low * tune, lp: high * tune, att: attack / 1000 }), gain);
  }
  function drop(start, gain, from, to, glide, decay) {
    add(start, sweep(sr, Math.min(ms - start, decay * 6) / 1000,
      from * tune, to * tune, glide / 1000, decay / 1000), gain);
  }
  function metal(start, gain, hz, decay) {
    const f = hz * tune, t = decay / 1000;
    add(start, modes(sr, t * 6, [[f, t, 0.7], [f * 1.62, t * 0.6, 0.46], [f * 2.71, t * 0.3, 0.25]], random), gain);
    gas(start, gain * 1.3, 1.8, 1550, 8600);
  }
  function bounce(delay, gain, cutoff) {
    const early = out.slice(0, Math.round(sr * Math.min(0.05, delay * 0.0009)));
    filter(early, "lp", cutoff, 0.7, sr);
    for (let i = 0; i < early.length; i++) early[i] *= 1 - i / early.length;
    add(delay, early, gain);
  }
  return { out, gas, drop, metal, bounce };
}

function m77({ gas, drop, metal, bounce }) {
  // Open bore bark, gas port hiss, then the carrier going back into battery.
  gas(0, 1.25, 3, 2100, 10900);
  gas(0.6, 1.35, 23, 220, 2650);
  drop(0.4, 0.63, 235, 83, 9, 30);
  gas(9, 0.36, 14, 3100, 5500, 1.4);
  metal(29, 0.25, 1370, 9);
  metal(63, 0.31, 720, 6);
  bounce(46, 0.22, 2300);
  gas(47, 0.21, 58, 160, 1650, 5);
}

function bully({ gas, drop, metal }) {
  // A hollow pop and a short, bright spring. Clear the way for the next
  // round at 55 ms, even when the player holds down the trigger.
  gas(0, 0.9, 1.5, 3200, 9500);
  gas(0.3, 1.18, 10, 600, 3150);
  drop(0, 0.75, 460, 147, 4, 14);
  metal(9, 0.26, 1930, 5);
  gas(16, 0.38, 6, 1200, 7400);
  metal(34, 0.34, 1080, 4);
  gas(28, 0.12, 31, 350, 1950, 4);
}

function magnum({ gas, drop, metal, bounce }) {
  // A short barrel with a very hard edge. The slide stops twice, with
  // a small gap in the sound before the return.
  gas(0, 1.45, 4, 1750, 8700);
  drop(0, 0.8, 330, 96, 5, 36);
  gas(0.8, 1.2, 17, 105, 1470);
  metal(12, 0.36, 2470, 23);
  metal(26, 0.38, 660, 9);
  bounce(54, 0.27, 3300);
  gas(40, 0.17, 65, 165, 2200, 8);
  metal(99, 0.34, 925, 8);
}

function twinTap({ gas, drop, metal, bounce }) {
  // Narrow, high-pressure jet with a singing compensator. A distinct
  // pitched edge remains audible over the second half of the doublet.
  gas(0, 1.18, 2.6, 2900, 13200);
  gas(0.5, 1.1, 14, 470, 4700);
  drop(0, 0.72, 295, 122, 11, 18);
  metal(3, 0.46, 1510, 34);
  gas(11, 0.45, 10, 2600, 7400, 1);
  metal(41, 0.22, 2790, 8);
  bounce(34, 0.17, 3400);
  gas(42, 0.15, 54, 350, 2950, 5);
}

function volley({ gas, drop, metal, bounce }) {
  // A deep pulse through staggered ports, with a hollow casing knock.
  gas(0, 1, 4, 1050, 6800);
  drop(0, 0.72, 175, 58, 7, 37);
  gas(0.8, 1.35, 19, 135, 1180);
  gas(6, 0.7, 8, 930, 2650, 1.1);
  gas(13, 0.49, 6, 2400, 5050, 1.2);
  metal(23, 0.43, 485, 18);
  metal(46, 0.18, 825, 12);
  bounce(53, 0.24, 1640);
  gas(43, 0.22, 70, 115, 1270, 8);
}

function wstr({ gas, drop, metal, bounce }) {
  // Wide, ragged blast from a break-action barrel. No slide or pump.
  gas(0, 1.15, 7, 850, 6700);
  gas(0, 1.45, 43, 78, 920, 0.7);
  drop(1.1, 0.82, 137, 42, 17, 74);
  for (const t of [2, 4, 9, 15, 23]) gas(t, 0.6, 7, 1200, 4600);
  metal(18, 0.24, 570, 25);
  bounce(62, 0.32, 1200);
  gas(46, 0.35, 108, 94, 1300, 9);
  gas(111, 0.1, 89, 1150, 3150, 14);
}

function longshot({ gas, drop, metal, bounce }) {
  // Keep the supersonic crack above a sustained pressure wave. Only the
  // close reflection lives here. Distant returns follow the firing position.
  gas(0, 1.48, 1.4, 3550, 14200);
  gas(1.2, 1.32, 5, 1850, 7300);
  gas(4, 1.24, 35, 166, 2460);
  drop(3.1, 0.94, 235, 60, 14, 77);
  metal(9, 0.25, 2160, 47);
  bounce(63, 0.39, 2800);
  gas(8, .76, 88, 58, 330, 3);
  gas(82, 0.34, 148, 110, 1870, 9);
  gas(180, 0.17, 153, 80, 790, 22);
}

function zeus({ gas, drop, metal, bounce }) {
  // The charged relay shorts, two rails discharge at different rates
  // and the coil rings down through a low electrical hum.
  metal(0, 0.86, 2440, 10);
  gas(0, 1.1, 11, 2650, 12700);
  drop(1, 0.48, 3300, 112, 34, 90);
  drop(6, 0.34, 1910, 220, 66, 125);
  drop(2, 0.67, 135, 44, 34, 122);
  gas(12, 0.75, 78, 105, 3500, 8);
  metal(28, 0.28, 660, 158);
  bounce(121, 0.33, 3000);
  gas(132, 0.21, 169, 300, 4900, 32);
}

function lever({ gas, drop, metal, bounce }) {
  gas(0, 1.36, 3, 1960, 10900);
  gas(1, 1.26, 29, 210, 2590);
  drop(1, .88, 195, 52, 13, 62);
  metal(14, .32, 1290, 32);
  bounce(55, .34, 2380);
  gas(73, .28, 112, 110, 1340, 9);
}

function revolver({ gas, drop, metal, bounce }) {
  gas(0, 1.48, 5, 1150, 7900);
  gas(2, 1.32, 18, 180, 1640);
  drop(0, .83, 274, 82, 8, 45);
  metal(4, .36, 2130, 24);
  bounce(32, .27, 2720);
  gas(36, .22, 73, 260, 1950, 5);
}

const reports = {
  shot_lever: [660, lever],
  shot_revolver: [420, revolver],
  shot_ar: [360, m77],
  shot_smg: [180, bully],
  shot_burst: [310, twinTap],
  shot_volley: [380, volley],
  shot_dmr: [910, longshot],
  shot_shotgun: [630, wstr],
  shot_pistol: [390, magnum],
  shot_energy: [1020, zeus],
};

export const gunshots = Object.fromEntries(Object.entries(reports).map(([id, [ms, render]]) =>
  [id, (sr, random, variant) => {
    const shot = layers(sr, random, variant, ms);
    render(shot);
    filter(shot.out, "hp", 38, 0.7, sr);
    return saturate(shot.out, 1.05);
  }]));
