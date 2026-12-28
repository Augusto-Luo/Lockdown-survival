// What a hunt has to say, it says with these (src/raid/hunt-signs.js plays them). One language for all of it:
// a timbre is a Mini-Boss, the number of strokes is which one, and closer together means nearer.
// Everything is rendered from oscillators and noise, like the rest of the library.
import { Qn as noiseBed, Se as mix, St as buffer, Wo as saturate, at as noise, di as movingFilter, dn as plate, ei as sweep, tn as filter } from "./synthesis.js";

const TAU = Math.PI * 2;
// 晨钟 a struck bell, 夜枭 a reed that flutters, 潮汐 a swell from below; last, a gate: plain iron.
const VOICES = [
  { f: 196, partials: [[1, 1.5, 0.5], [2.01, 0.9, 0.3], [2.76, 0.6, 0.22], [5.4, 0.25, 0.1]], flutter: 0, attack: 0.002 },
  { f: 247, partials: [[1, 0.5, 0.5], [1.5, 0.42, 0.3], [2.99, 0.3, 0.2], [4.02, 0.2, 0.12]], flutter: 23, attack: 0.012 },
  { f: 131, partials: [[1, 1.1, 0.6], [1.99, 0.7, 0.26], [3.02, 0.4, 0.12]], flutter: 0, attack: 0.07 },
  { f: 165, partials: [[1, 0.22, 0.4], [1.61, 0.2, 0.36], [2.76, 0.16, 0.3], [4.1, 0.1, 0.2]], flutter: 0, attack: 0.001 },
];

function voice(sr, seconds, { f, partials, flutter, attack }, scale = 1, length = 1) {
  const out = buffer(sr, seconds);
  for (const [ratio, decay, gain] of partials) {
    const step = (TAU * f * scale * ratio) / sr;
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      phase += step;
      const wobble = flutter ? 0.55 + 0.45 * Math.sin(TAU * flutter * t) : 1;
      out[i] += Math.sin(phase) * gain * wobble * Math.exp(-t / (decay * length)) * Math.min(1, t / attack);
    }
  }
  return out;
}

const fadeOut = (out, sr, seconds) => {
  const n = Math.min(out.length, Math.floor(seconds * sr));
  for (let i = 0; i < n; i++) out[out.length - 1 - i] *= i / n;
  return out;
};

// A Mini-Boss far off: one, two or three low strokes with a floor under each.
function pulse(sr, random, take) {
  const beats = take + 1, gap = 0.46, out = buffer(sr, 1.9 + gap * beats);
  for (let beat = 0; beat < beats; beat++) {
    mix(out, voice(sr, 1.8, VOICES[take], 0.5, 1.2), beat * gap, 0.8, sr);
    mix(out, sweep(sr, 0.7, 78, 41, 0.08, 0.22, 0.01), beat * gap, 0.7, sr);
  }
  const air = noise(sr, random, 1.6, 0.4, { lp: 240, att: 0.05 });
  mix(out, air, 0, 0.3, sr);
  return fadeOut(saturate(out, 1.2), sr, 0.3);
}
// One stroke of an echo: the same voice, small and close.
function tap(sr, random, take) {
  const out = voice(sr, 0.5, VOICES[take], 2, 0.24);
  mix(out, noise(sr, random, 0.03, 0.006, { hp: 2400 }), 0, 0.3, sr);
  return fadeOut(out, sr, 0.05);
}
// A post takes a time core: a great bell the whole map hears, and the same in both squads' ears.
function* bell(sr, random) {
  const out = buffer(sr, 5.2);
  mix(out, plate(sr, 5, [[98, 1.9, 0.5], [196.6, 1.5, 0.42], [233, 1.2, 0.3], [294, 1.0, 0.26], [392, 0.8, 0.22], [588, 0.4, 0.14], [823, 0.22, 0.1]], random), 0, 1, sr);
  yield;
  mix(out, sweep(sr, 1.4, 92, 46, 0.1, 0.4, 0.003), 0, 0.7, sr);
  mix(out, noise(sr, random, 0.12, 0.02, { hp: 900, lp: 5200 }), 0, 0.32, sr);
  yield;
  mix(out, voice(sr, 3.4, VOICES[0], 1.5, 1.3), 0.5, 0.28, sr); // and something winds on
  return fadeOut(saturate(out, 1.15), sr, 0.6);
}
// Half a diamond, whole diamonds (three takes, rising).
function facet(sr, random, take) {
  const out = buffer(sr, 1.1);
  mix(out, voice(sr, 0.9, VOICES[0], 3 * [1, 1.122, 1.335][take], 0.35), 0, 0.6, sr);
  mix(out, voice(sr, 0.9, VOICES[0], 4.5 * [1, 1.122, 1.335][take], 0.3), 0.09, 0.45, sr);
  return fadeOut(out, sr, 0.1);
}
// All three: the same notes together, opening.
function* unlock(sr, random) {
  const out = buffer(sr, 3.4);
  for (const [ratio, at, gain] of [[1.5, 0, 0.5], [2.25, 0.1, 0.45], [3, 0.2, 0.42], [3.367, 0.3, 0.38], [4.5, 0.42, 0.34], [6, 0.54, 0.26]]) {
    mix(out, voice(sr, 2.6, VOICES[0], ratio, 0.8), at, gain, sr);
    yield;
  }
  mix(out, sweep(sr, 1, 60, 120, 0.4, 0.4, 0.05), 0, 0.5, sr);
  return fadeOut(out, sr, 0.4);
}
// The way out, ticking. Pitch and rate are the player's (hunt-signs.js).
function beacon(sr, random) {
  const out = buffer(sr, 0.34);
  mix(out, voice(sr, 0.3, { f: 988, partials: [[1, 0.06, 0.6], [2, 0.03, 0.25]], flutter: 0, attack: 0.002 }), 0, 1, sr);
  mix(out, noise(sr, random, 0.02, 0.004, { hp: 3000 }), 0, 0.2, sr);
  return fadeOut(out, sr, 0.04);
}
// The Boss will not die: everything it has is drawn in, then the hall's power goes with it.
function* charge(sr, random) {
  const seconds = 3.1, out = buffer(sr, seconds), bed = noiseBed(sr, seconds, random);
  yield;
  filter(bed, "bp", 520, 1.1, sr);
  yield;
  let phase = 0, second = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, k = t / seconds, f = 46 * Math.pow(9, k * k);
    phase += (TAU * f) / sr;
    second += (TAU * f * 1.503) / sr;
    const beat = 0.6 + 0.4 * Math.sin(TAU * (3 + 15 * k) * t);
    out[i] = (Math.sin(phase + 0.8 * Math.sin(second)) * 0.7 + bed[i] * (0.15 + 0.6 * k)) * beat * (0.12 + 0.88 * k * k) * Math.min(1, (seconds - t) * 60);
  }
  return saturate(out, 1.8);
}
function* dark(sr, random) {
  const out = buffer(sr, 3.6);
  mix(out, noise(sr, random, 0.05, 0.008, { hp: 1200 }), 0, 0.9, sr); // the breaker
  mix(out, plate(sr, 0.5, [[310, 0.06, 0.5], [517, 0.04, 0.4], [1240, 0.02, 0.3]], random), 0, 0.7, sr);
  yield;
  let phase = 0;
  const down = buffer(sr, 3.2);
  for (let i = 0; i < down.length; i++) {
    const t = i / sr, f = 18 + 102 * Math.exp(-t / 0.7);
    phase += (TAU * f) / sr;
    down[i] = (Math.sin(phase) + 0.4 * Math.sin(phase * 2.01) + 0.2 * Math.sin(phase * 3)) * Math.exp(-t / 1.1);
  }
  mix(out, down, 0.02, 0.8, sr);
  yield;
  mix(out, sweep(sr, 1.2, 60, 26, 0.1, 0.5, 0.002), 0, 1, sr);
  return fadeOut(saturate(out, 1.4), sr, 0.5);
}
function* roar(sr, random, take) {
  const seconds = 2.3, out = buffer(sr, seconds), breath = noiseBed(sr, seconds, random);
  filter(breath, "bp", 380 + 70 * take, 0.8, sr);
  yield;
  let phase = 0, growl = 0;
  const base = [58, 51][take];
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, k = t / seconds, shape = Math.min(1, t / 0.13) * Math.pow(1 - k, 0.8);
    const f = base * (1 + 0.55 * Math.exp(-((t - 0.32) ** 2) / 0.05) - 0.25 * k);
    phase += (TAU * f) / sr;
    growl += (TAU * (27 + 6 * Math.sin(5 * t))) / sr;
    const saw = 2 * ((phase / TAU) % 1) - 1;
    out[i] = (saw * 0.7 + Math.sin(phase * 2.02) * 0.4 + breath[i] * 1.1) * (0.6 + 0.4 * Math.sin(growl)) * shape;
  }
  yield;
  filter(out, "lp", 1500, 0.8, sr);
  return fadeOut(saturate(out, 2.6), sr, 0.2);
}
// One that hung asleep comes awake: a shriek torn out of a machine. One syllable, or a bark and then
// the long one; it climbs all the way and stretches as it climbs, breaking up under its own
// loudness (a second voice slips in and out of step below it, the wave folds over, the converter
// drops samples) and is cut off at the top. Takes: long, bark + long, long and higher, bark + higher.
const SHRIEKS = [
  { calls: [[0, 1.55, 430, 2050]] },
  { calls: [[0, 0.17, 690, 930], [0.25, 1.5, 470, 2300]] },
  { calls: [[0, 1.35, 540, 2650]] },
  { calls: [[0, 0.13, 880, 1180], [0.2, 1.3, 600, 2850]] },
];
function* shriek(sr, random, take) {
  const { calls } = SHRIEKS[take], end = calls.at(-1)[0] + calls.at(-1)[1];
  const out = buffer(sr, end + 0.5);
  for (const [at, length, low, high] of calls) {
    const long = length > 0.5, wave = buffer(sr, length), breath = noiseBed(sr, length, random);
    const pitch = (k) => low * Math.pow(high / low, long ? 0.1 * k + 0.9 * Math.pow(k, 1.55) : k);
    let phase = 0, under = 0, slip = 0.5, slipLeft = 0, drift = 0, held = 0, hold = 0;
    for (let i = 0; i < wave.length; i++) {
      const t = i / sr, k = t / length;
      // the throat is not steady: a slow wander, and a shake that quickens on the way up
      drift += (random() * 2 - 1 - drift) * 0.004;
      const f = pitch(k) * (1 + 0.5 * drift + (0.012 + 0.03 * k) * Math.sin(TAU * (15 + 16 * k) * t));
      phase += (TAU * f) / sr;
      if (--slipLeft < 0) {
        slip = [0.5, 0.5, 1 / 3, 0.667][Math.floor(random() * 4)];
        slipLeft = Math.floor((0.03 + 0.09 * random()) * sr);
      }
      under += (TAU * f * slip) / sr;
      const voiceNow = Math.sin(phase + 1.5 * Math.sin(phase * 1.414 + 0.6 * Math.sin(under))) +
        0.55 * Math.sin(2 * phase + 0.9 * Math.sin(under)) + 0.4 * Math.sin(3.01 * phase);
      const rough = 0.62 + 0.38 * Math.sin(under);
      // folded, not clipped: the louder it gets the more edges it grows
      let x = Math.sin((1.1 + 1.5 * k) * voiceNow * rough);
      // dropped samples, in patches
      if (hold > 0) { hold--; x = held; }
      else if (random() < 0.05 + 0.2 * k) { held = x; hold = 1 + Math.floor(random() * 4); }
      const rise = Math.min(1, t / 0.004), body = long ? 0.62 + 0.38 * k : 1 - 0.4 * k;
      const torn = long && k > 0.8 ? 1 - 0.5 * ((k - 0.8) / 0.2) * (Math.sin(TAU * 37 * t) > 0 ? 1 : 0) : 1;
      wave[i] = x * rise * body * torn * Math.min(1, (length - t) / 0.03);
      if (i % 9000 === 8999) yield; // rendered between frames
    }
    yield;
    // air driven through the same throat, and the two hollows of it moving up with the note
    movingFilter(breath, "bp", (k) => Math.min(pitch(k) * 2.4, 7600), 1.6, sr);
    yield;
    const mouth = wave.slice(), nose = wave.slice();
    movingFilter(mouth, "bp", (k) => 1150 + 1500 * k, 1.8, sr);
    yield;
    movingFilter(nose, "bp", (k) => 2900 + 1700 * k, 2.4, sr);
    yield;
    for (let i = 0; i < wave.length; i++) {
      const k = i / wave.length;
      wave[i] = wave[i] * 0.34 + mouth[i] * 1.15 + nose[i] * 0.9 + breath[i] * (0.5 + 0.8 * k) * Math.min(1, (wave.length - i) / (0.03 * sr));
    }
    saturate(wave, 2.4);
    mix(out, wave, at, 0.8, sr);
    // it comes back off whatever is around
    for (const [late, much] of [[0.071, 0.2], [0.133, 0.14], [0.241, 0.08]]) mix(out, wave, at + late, much, sr);
    yield;
  }
  filter(out, "hp", 240, 0.8, sr);
  // the start of it hits like something giving way
  mix(out, noise(sr, random, 0.05, 0.009, { hp: 1500 }), 0, 0.75, sr);
  mix(out, sweep(sr, 0.4, 210, 58, 0.03, 0.1, 0.002), 0, 0.8, sr);
  return fadeOut(saturate(out, 1.25), sr, 0.25);
}
// ...and its weight comes down.
function drop(sr, random, take) {
  const out = buffer(sr, 0.9), k = [1, 0.92, 1.08][take];
  mix(out, sweep(sr, 0.6, 150 * k, 41 * k, 0.03, 0.13, 0.002), 0, 1, sr);
  mix(out, noise(sr, random, 0.3, 0.05, { lp: 900, hp: 60, att: 0.002 }), 0, 0.9, sr);
  mix(out, plate(sr, 0.5, [[232 * k, 0.09, 0.5], [377 * k, 0.07, 0.4], [905 * k, 0.035, 0.26], [1660, 0.018, 0.14]], random), 0.004, 0.55, sr);
  mix(out, noise(sr, random, 0.5, 0.12, { bp: 1500, q: 0.7, att: 0.03 }), 0.05, 0.16, sr);
  return fadeOut(saturate(out, 1.6), sr, 0.1);
}
// Iron things: a lamp of the gate coming on, a core changing hands, the torch.
const lamp = (sr, random) => {
  const out = plate(sr, 0.5, [[640, 0.05, 0.5], [1010, 0.03, 0.4], [2230, 0.015, 0.25]], random);
  mix(out, sweep(sr, 0.4, 140, 90, 0.02, 0.09, 0.002), 0, 0.8, sr);
  return out;
};
const take = (sr, random) => {
  const out = buffer(sr, 0.7);
  mix(out, voice(sr, 0.6, VOICES[0], 2, 0.3), 0, 0.5, sr);
  mix(out, voice(sr, 0.6, VOICES[0], 3, 0.25), 0.07, 0.5, sr);
  mix(out, noise(sr, random, 0.05, 0.01, { bp: 1900 }), 0, 0.4, sr);
  return fadeOut(out, sr, 0.08);
};
const click = (sr, random, on) => {
  const out = buffer(sr, 0.12);
  mix(out, noise(sr, random, 0.02, 0.003, { hp: 1800 }), 0, 0.8, sr);
  mix(out, plate(sr, 0.1, [[on ? 2300 : 1700, 0.008, 0.6], [on ? 3900 : 2900, 0.005, 0.4]], random), 0.012, 0.8, sr);
  return out;
};
// A lamp losing its grip: a few dry crackles, no two gaps alike.
function buzz(sr, random) {
  const out = buffer(sr, 0.7);
  for (let t = 0.01; t < 0.6; t += 0.03 + random() * 0.1) mix(out, noise(sr, random, 0.03, 0.004 + random() * 0.006, { bp: 1500 + random() * 2600 }), t, 0.3 + random() * 0.6, sr);
  return out;
}

const SR = 32000;
export const HUNT_SOUNDS = {
  hunt_pulse: { gen: pulse, n: 3, sr: SR, peak: 0.8, bus: "world", max: 3, pri: 6, ref: 26, roll: 0.9 },
  hunt_tap: { gen: tap, n: 4, sr: SR, peak: 0.55, bus: "world", max: 5, pri: 6, ref: 5, roll: 1 },
  hunt_bell: { gen: bell, n: 1, sr: SR, peak: 0.75, bus: "music", max: 1, pri: 9 },
  hunt_facet: { gen: facet, n: 3, sr: SR, peak: 0.45, bus: "music", max: 2, pri: 8 },
  hunt_unlock: { gen: unlock, n: 1, sr: SR, peak: 0.6, bus: "music", max: 1, pri: 9 },
  hunt_beacon: { gen: beacon, n: 1, sr: SR, peak: 0.5, bus: "world", max: 2, pri: 5, ref: 10, roll: 0.6 },
  hunt_charge: { gen: charge, n: 1, sr: SR, peak: 0.8, bus: "world", max: 1, pri: 8, ref: 12, roll: 0.7 },
  hunt_dark: { gen: dark, n: 1, sr: SR, peak: 0.85, bus: "near", max: 1, pri: 10 },
  hunt_roar: { gen: roar, n: 2, sr: SR, peak: 0.95, bus: "world", max: 1, pri: 9, ref: 16, roll: 0.7 },
  // the one thing here that has to cut through a firefight: `over` goes round the compressor (audio.js)
  hunt_wake: { gen: shriek, n: 4, sr: SR, peak: 0.95, bus: "world", max: 4, pri: 10, ref: 24, roll: 0.7, over: 0.55 },
  hunt_drop: { gen: drop, n: 3, sr: SR, peak: 0.85, bus: "world", max: 4, pri: 6, ref: 8, roll: 1 },
  hunt_lamp: { gen: lamp, n: 1, sr: SR, peak: 0.5, bus: "world", max: 3, pri: 4, ref: 6, roll: 0.8 },
  hunt_take: { gen: take, n: 1, sr: SR, peak: 0.5, bus: "world", max: 2, pri: 6, ref: 4, roll: 1 },
  torch_on: { gen: (sr, random) => click(sr, random, true), n: 1, sr: SR, peak: 0.4, bus: "near", max: 1, pri: 5 },
  torch_off: { gen: (sr, random) => click(sr, random, false), n: 1, sr: SR, peak: 0.34, bus: "near", max: 1, pri: 5 },
  torch_buzz: { gen: buzz, n: 1, sr: SR, peak: 0.3, bus: "near", max: 1, pri: 4 },
};
