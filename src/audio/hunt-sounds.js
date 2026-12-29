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

// The light a squad leaves in (src/effects/ascent.js): it draws breath for a second, lifts for two, each
// partial a little higher than it was, and lets go with a crack and a long way up.
const LIFT = { pull: 1, seconds: 2.8 };
function* ascend(sr, random) {
  const out = buffer(sr, 5.4), length = Math.floor(LIFT.seconds * sr), bed = new Float32Array(length);
  const notes = [98, 147, 196, 294, 392, 588, 880].map((f, i) => ({ f, phase: random() * TAU, gain: 0.34 / (1 + 0.45 * i), wobble: 3.1 + 1.7 * i }));
  for (let i = 0; i < length; i++) {
    const t = i / sr, k = t / LIFT.seconds, climb = Math.max(0, (t - LIFT.pull * 0.7) / (LIFT.seconds - LIFT.pull * 0.7));
    const rise = 0.5 + 0.5 * Math.min(1, t / LIFT.pull) ** 2 + 1 * climb ** 2.3; // it goes up as they do
    let x = 0;
    for (const note of notes) {
      note.phase += (TAU * note.f * rise) / sr;
      x += Math.sin(note.phase) * note.gain * (0.75 + 0.25 * Math.sin(TAU * note.wobble * (1 + k) * t));
    }
    bed[i] = x * Math.min(1, t / 0.5) * (0.35 + 0.65 * k) * Math.min(1, (LIFT.seconds - t) / 0.012);
    if (i % 12000 === 11999) yield;
  }
  mix(out, bed, 0, 0.8, sr);
  yield;
  const wind = noise(sr, random, LIFT.seconds, 9, { hp: 200, att: 1.6 });
  movingFilter(wind, "bp", (k) => 260 + 4200 * k * k, 1.1, sr);
  yield;
  mix(out, wind, 0, 1.1, sr);
  mix(out, sweep(sr, 1.1, 210, 46, 0.12, 0.5, 0.004), 0, 0.9, sr); // the ring goes up
  mix(out, plate(sr, 0.6, [[310, 0.12, 0.4], [745, 0.08, 0.3], [1490, 0.05, 0.2]], random), 0, 0.4, sr);
  yield;
  // gone
  mix(out, noise(sr, random, 0.3, 0.05, { hp: 700 }), LIFT.seconds, 0.7, sr);
  mix(out, sweep(sr, 0.9, 130, 34, 0.06, 0.32, 0.002), LIFT.seconds, 1.2, sr);
  mix(out, noise(sr, random, 2.2, 0.7, { bp: 2600, q: 0.6, att: 0.01 }), LIFT.seconds, 0.3, sr);
  return fadeOut(saturate(out, 1.3), sr, 0.8);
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
// A squad comes to know its way out, and starts it (three takes, rising).
function facet(sr, random, take) {
  const out = buffer(sr, 1.1);
  mix(out, voice(sr, 0.9, VOICES[0], 3 * [1, 1.122, 1.335][take], 0.35), 0, 0.6, sr);
  mix(out, voice(sr, 0.9, VOICES[0], 4.5 * [1, 1.122, 1.335][take], 0.3), 0.09, 0.45, sr);
  return fadeOut(out, sr, 0.1);
}
// Out: the same notes together, opening.
function* unlock(sr, random) {
  const out = buffer(sr, 3.4);
  for (const [ratio, at, gain] of [[1.5, 0, 0.5], [2.25, 0.1, 0.45], [3, 0.2, 0.42], [3.367, 0.3, 0.38], [4.5, 0.42, 0.34], [6, 0.54, 0.26]]) {
    mix(out, voice(sr, 2.6, VOICES[0], ratio, 0.8), at, gain, sr);
    yield;
  }
  mix(out, sweep(sr, 1, 60, 120, 0.4, 0.4, 0.05), 0, 0.5, sr);
  return fadeOut(out, sr, 0.4);
}
// A beacon calling down whatever listens: two reeds a fifth apart that bend up into the note, through a
// horn, and the slap of it coming back off the buildings.
function* alarm(sr, random) {
  const length = 1.15, blast = buffer(sr, length), out = buffer(sr, 2.1);
  let low = 0, high = 0;
  for (let i = 0; i < blast.length; i++) {
    const t = i / sr, bend = 1 - 0.22 * Math.exp(-t / 0.07), f = 311 * bend * (1 + 0.004 * Math.sin(TAU * 6 * t));
    low += f / sr;
    high += (f * 1.498) / sr;
    const reed = (phase) => 2 * (phase % 1) - 1;
    blast[i] = (reed(low) * 0.6 + reed(high) * 0.45 + Math.sin(TAU * low * 0.5) * 0.5) * Math.min(1, t / 0.012) * Math.min(1, (length - t) / 0.16);
  }
  yield;
  filter(blast, "bp", 900, 0.6, sr);
  saturate(blast, 2.2);
  yield;
  for (const [late, much] of [[0, 1], [0.19, 0.24], [0.37, 0.14], [0.61, 0.07]]) mix(out, blast, late, much, sr);
  mix(out, noise(sr, random, 0.06, 0.01, { hp: 1400 }), 0, 0.3, sr);
  return fadeOut(out, sr, 0.3);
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
// One that hung asleep comes awake: a machine torn loose, brakes locked and belts slipping. One syllable,
// or a bark and hard on its heels the long one. All of the climb is in the first quarter of a second;
// what follows is the long part, a wheel dragged to a stop: the note sags, judders slower and slower
// and grinds out over a floor of its own weight. It breaks up under its own loudness all the way (a
// second voice slips in and out of step below it, the wave folds over, the converter drops samples).
// Takes: long, bark + long, long and higher, bark + higher; the higher two jam at the top like a tape,
// the same piece three times on a beat of 240 a minute, and run on at the fourth. This is the stand-in: the takes in
// public/audio/wake.ogg are cut from real tyres and belts along the same lines (scripts/build-wake.py).
const SHRIEKS = [
  { calls: [[0, 1.9, 235, 1120]] },
  { calls: [[0, 0.11, 330, 480], [0.14, 1.85, 250, 1240]] },
  { calls: [[0, 1.4, 290, 1400]], jam: 3 },
  { calls: [[0, 0.09, 420, 600], [0.115, 1.35, 310, 1520]], jam: 3 },
];
const CLIMB = 0.24, BEAT = 60 / 240; // seconds
// `x` stuck for `beats`: what follows `start` again and again, each time cut off hard with `gap` of it left
// until the next; then all of it, from there.
function jammed(x, sr, start, beats, gap) {
  const a = Math.floor(start * sr), n = Math.floor(BEAT * sr), stop = 0.62 * n, edge = 0.0015 * sr;
  const out = new Float32Array(x.length + beats * n);
  out.set(x.subarray(0, a));
  for (let beat = 0; beat < beats; beat++) {
    for (let i = 0; i < n; i++) out[a + beat * n + i] = x[a + i] * (gap + (1 - gap) * Math.max(0, Math.min(1, i / edge, (stop - i) / edge)));
  }
  out.set(x.subarray(a), a + beats * n);
  return out;
}
function* shriek(sr, random, take) {
  const { calls, jam = 0 } = SHRIEKS[take], end = calls.at(-1)[0] + calls.at(-1)[1] + jam * BEAT;
  const out = buffer(sr, end + 0.35);
  for (const [at, length, low, high] of calls) {
    const long = length > 0.5, climb = long ? CLIMB / length : 1;
    let wave = buffer(sr, length), floor = buffer(sr, length);
    const breath = noiseBed(sr, length, random);
    const pitch = (k) => (k < climb ? low * Math.pow(high / low, Math.pow(k / climb, 0.8)) : high * (1 - 0.42 * Math.pow((k - climb) / (1 - climb), 1.3)));
    let phase = 0, under = 0, slip = 0.5, slipLeft = 0, drift = 0, held = 0, hold = 0, judder = 0;
    for (let i = 0; i < wave.length; i++) {
      const t = i / sr, k = t / length, drag = k < climb ? 0 : (k - climb) / (1 - climb);
      // rubber does not slide, it lets go and catches: quick at first, slower as it is dragged to a stop
      drift += (random() * 2 - 1 - drift) * 0.006;
      judder += (long ? 46 - 31 * drag : 46) / sr;
      const grab = judder % 1, f = pitch(k) * (1 + 0.7 * drift + (0.03 + 0.05 * drag) * (0.5 - grab));
      phase += (TAU * f) / sr;
      if (--slipLeft < 0) {
        slip = [0.5, 0.25, 1 / 3, 0.667][Math.floor(random() * 4)];
        slipLeft = Math.floor((0.03 + 0.09 * random()) * sr);
      }
      under += (TAU * f * slip) / sr;
      const voiceNow = Math.sin(phase + 1.5 * Math.sin(phase * 1.414 + 0.6 * Math.sin(under))) +
        0.55 * Math.sin(2 * phase + 0.9 * Math.sin(under)) + 0.6 * Math.sin(under);
      const rough = 0.55 + 0.45 * Math.sin(under);
      // folded, not clipped: the louder it gets the more edges it grows
      let x = Math.sin((1.7 + 1.3 * Math.min(1, k / climb)) * voiceNow * rough);
      // dropped samples, in patches
      if (hold > 0) { hold--; x = held; }
      else if (random() < 0.12 + 0.12 * drag) { held = x; hold = 1 + Math.floor(random() * 5); }
      const body = (long ? Math.min(1, 0.7 + k / climb) * Math.pow(1 - drag, 0.9) : 1 - 0.4 * k) * (1 - (0.25 + 0.45 * drag) * grab);
      const edge = Math.min(1, t / 0.003, (length - t) / 0.03);
      wave[i] = x * body * edge;
      floor[i] = Math.tanh(3 * (Math.sin(under * 0.25) + 0.7 * Math.sin(TAU * (58 - 14 * drag) * t) + 0.8 * breath[i])) * body * edge;
      if (i % 9000 === 8999) yield; // rendered between frames
    }
    yield;
    // air driven through the same throat, and the two hollows of it moving with the note
    movingFilter(breath, "bp", (k) => Math.min(pitch(k) * 2.2, 5200), 1.3, sr);
    yield;
    const mouth = wave.slice(), nose = wave.slice();
    movingFilter(mouth, "bp", (k) => 420 + 0.55 * pitch(k), 1.5, sr);
    yield;
    movingFilter(nose, "bp", (k) => 900 + 1.2 * pitch(k), 2.2, sr);
    yield;
    filter(floor, "lp", 210, 0.8, sr);
    for (let i = 0; i < wave.length; i++) {
      const k = i / wave.length;
      wave[i] = wave[i] * 0.4 + mouth[i] * 1.3 + nose[i] * 0.8 + breath[i] * 0.9 * (1 - k);
    }
    saturate(wave, 4.5);
    filter(wave, "lp", 5200, 0.7, sr);
    if (long && jam) {
      wave = jammed(wave, sr, CLIMB * 0.6, jam, 0);
      floor = jammed(floor, sr, CLIMB * 0.6, jam, 0.3);
    }
    mix(wave, floor, 0, 0.95, sr);
    mix(out, wave, at, 0.8, sr);
    // it comes back off whatever is around
    for (const [late, much] of [[0.083, 0.2], [0.161, 0.13], [0.29, 0.08]]) mix(out, wave, at + late, jam ? much / 2 : much, sr);
    yield;
  }
  filter(out, "hp", 42, 0.7, sr);
  // the start of it hits like something giving way
  mix(out, noise(sr, random, 0.09, 0.016, { hp: 700, lp: 5000 }), 0, 0.8, sr);
  mix(out, sweep(sr, 0.6, 170, 41, 0.035, 0.2, 0.002), 0, 1.25, sr);
  return fadeOut(saturate(out, 2), sr, 0.25);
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
  hunt_ascend: { gen: ascend, n: 1, sr: SR, peak: 0.9, bus: "world", max: 2, pri: 9, ref: 24, roll: 0.7 },
  hunt_alarm: { gen: alarm, n: 1, sr: SR, peak: 0.8, bus: "world", max: 3, pri: 8, ref: 26, roll: 0.75 },
  hunt_charge: { gen: charge, n: 1, sr: SR, peak: 0.8, bus: "world", max: 1, pri: 8, ref: 12, roll: 0.7 },
  hunt_dark: { gen: dark, n: 1, sr: SR, peak: 0.85, bus: "near", max: 1, pri: 10 },
  hunt_roar: { gen: roar, n: 2, sr: SR, peak: 0.95, bus: "world", max: 1, pri: 9, ref: 16, roll: 0.7 },
  // the one thing here that has to cut through a firefight: `over` goes round the compressor (audio.js)
  hunt_wake: { gen: shriek, n: 4, sr: SR, peak: 0.95, bus: "world", max: 4, pri: 10, ref: 24, roll: 0.7, over: 0.7 },
  hunt_drop: { gen: drop, n: 3, sr: SR, peak: 0.85, bus: "world", max: 4, pri: 6, ref: 8, roll: 1 },
  hunt_lamp: { gen: lamp, n: 1, sr: SR, peak: 0.5, bus: "world", max: 3, pri: 4, ref: 6, roll: 0.8 },
  hunt_take: { gen: take, n: 1, sr: SR, peak: 0.5, bus: "world", max: 2, pri: 6, ref: 4, roll: 1 },
  torch_on: { gen: (sr, random) => click(sr, random, true), n: 1, sr: SR, peak: 0.4, bus: "near", max: 1, pri: 5 },
  torch_off: { gen: (sr, random) => click(sr, random, false), n: 1, sr: SR, peak: 0.34, bus: "near", max: 1, pri: 5 },
  torch_buzz: { gen: buzz, n: 1, sr: SR, peak: 0.3, bus: "near", max: 1, pri: 4 },
};
