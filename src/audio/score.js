// The score: five synchronous synth stems that the mixer fades by scene, plus the one-shot cues
// that go with a broadcast or a result. Everything is rendered locally from oscillators and
// noise; there are no recordings. All stems are exactly SCORE.loopBars long so they stay in phase.
import { Qn, Se, St, Us, Wo, ao, at, ei, tn } from "./synthesis.js";

export const SCORE = { bpm: 120, bar: 2, loopBars: 8, sr: 32000 };
// Stem order is the mixer's layer order (see SCENE_MIX).
export const SCORE_STEMS = ["music_pad", "music_arp", "music_bass", "music_drums", "music_pulse"];

// Layer gains per scene: pad, arp, bass, drums, pulse. "search" is silent on purpose: looting is
// played by ear. A firefight brings bass and drums in on top of any in-match scene (combatMix).
export const SCENE_MIX = {
  title: [0.85, 0.7, 0, 0, 0],
  prep: [0.5, 0.25, 0.62, 0, 0],
  // the room has launched: the lobby's music is out and the charge loop (chargeStem) has the floor
  launch: [0, 0, 0, 0, 0],
  search: [0, 0, 0, 0, 0],
  hunt: [0.3, 0.42, 0.72, 0.3, 0.7],
  hunted: [0.26, 0.6, 0.9, 0.85, 0.85],
  extract: [0.3, 0.85, 1, 1, 1],
  // 3v3 对抗, and its end (a last gun, the last minute): the chase without its pulse layer, whose siren
  // would wail through the whole match
  arena: [0.3, 0.42, 0.72, 0.3, 0],
  arenaEnd: [0.26, 0.6, 0.9, 0.85, 0],
  downed: [0.6, 0, 0, 0, 0.45],
  won: [0.7, 0.85, 0.45, 0, 0],
  lost: [0.8, 0, 0, 0, 0],
};
export const MATCH_SCENES = new Set(["search", "hunt", "hunted", "extract", "arena", "arenaEnd"]);

const ramp = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// scene: a SCENE_MIX key. intensity: 0..1 from recent gunfire. Returns the five layer gains.
export function sceneMix(scene, intensity = 0) {
  const base = SCENE_MIX[scene] || SCENE_MIX.search;
  if (!MATCH_SCENES.has(scene)) return base;
  return [
    base[0], base[1],
    Math.min(1, base[2] + 0.55 * ramp(0.3, 0.7, intensity)),
    Math.min(1, base[3] + 0.6 * ramp(0.5, 0.95, intensity)),
    base[4],
  ];
}

const TAU = Math.PI * 2;
const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const STEP = SCORE.bar / 16; // one sixteenth
const LOOP = SCORE.bar * SCORE.loopBars;
// D minor, two bars a chord: i, VI, iv, V. `third` is the chord's own third above the root.
const CHORDS = [
  { root: 38, third: 3, colour: 14 },
  { root: 34, third: 4, colour: 14 },
  { root: 31, third: 3, colour: 14 },
  { root: 33, third: 4, colour: 13 },
];
const chordAt = (bar) => CHORDS[(bar >> 1) % CHORDS.length];

// Band-limited step correction: keeps saws and squares from aliasing at 32 kHz.
function blep(phase, dt) {
  if (phase < dt) {
    const t = phase / dt;
    return t + t - t * t - 1;
  }
  if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

// One synth note: detuned saws (plus an optional square an octave down) through a resonant
// low-pass whose cutoff follows its own decay envelope.
// o: { seconds, attack, decay, sustain, release, detune, voices, square, cutoff, sweep, sweepTime, q }
function note(sr, freq, random, o) {
  const length = Math.round((o.seconds + o.release) * sr), out = new Float32Array(length);
  const voices = o.voices || 2, phases = [], rates = [];
  for (let v = 0; v < voices; v++) {
    phases.push(random());
    rates.push((freq * (1 + (v - (voices - 1) / 2) * (o.detune || 0))) / sr);
  }
  let square = random(), low = 0, band = 0;
  const squareRate = freq / 2 / sr, damp = 1 / (o.q || 1.2);
  for (let i = 0; i < length; i++) {
    const t = i / sr;
    let sample = 0;
    for (let v = 0; v < voices; v++) {
      phases[v] += rates[v];
      if (phases[v] >= 1) phases[v] -= 1;
      sample += 2 * phases[v] - 1 - blep(phases[v], rates[v]);
    }
    sample /= voices;
    if (o.square) {
      square += squareRate;
      if (square >= 1) square -= 1;
      sample += o.square * ((square < 0.5 ? 1 : -1) + blep(square, squareRate) - blep((square + 0.5) % 1, squareRate));
    }
    const cutoff = Math.min(sr * 0.16, o.cutoff + (o.sweep || 0) * Math.exp(-t / (o.sweepTime || 0.1)));
    const f = 2 * Math.sin((Math.PI * cutoff) / sr);
    low += f * band;
    band += f * (sample - low - damp * band);
    const held = t < o.seconds
      ? (t < o.attack ? t / o.attack : o.sustain + (1 - o.sustain) * Math.exp(-(t - o.attack) / o.decay))
      : (o.sustain + (1 - o.sustain) * Math.exp(-(o.seconds - o.attack) / o.decay)) * Math.exp(-(t - o.seconds) / (o.release * 0.3));
    out[i] = low * held;
  }
  // close the last few milliseconds so a short release never ends on a step
  const fade = Math.min(length, Math.round(0.006 * sr));
  for (let i = 0; i < fade; i++) out[length - 1 - i] *= i / fade;
  return out;
}

const seeded = (random) => ao(Math.floor(random() * 1e9));

// 1. Pad: slow detuned chords, a different spread in each ear.
export function* padStem(sr, random) {
  const side = function* (rng) {
    const out = new Float32Array(Math.round(LOOP * sr));
    for (let chord = 0; chord < 4; chord++) {
      const { root, third, colour } = CHORDS[chord];
      for (const [interval, gain] of [[12, 1], [19, 0.7], [24 + third, 0.55], [24 + colour, 0.3], [0, 0.6]]) {
        Us(out, note(sr, hz(root + interval), rng, {
          seconds: 3.6, attack: 1.3, decay: 4, sustain: 0.8, release: 2.2, detune: 0.006, voices: 3,
          cutoff: 420, sweep: 520, sweepTime: 2.4, q: 0.9,
        }), chord * 4 - 0.6, gain * 0.3, sr);
        yield;
      }
    }
    return out;
  };
  return [yield* side(seeded(random)), yield* side(seeded(random))];
}

// 2. Arp: sixteenth-note plucks over the chord, echoed across the stereo field.
export function* arpStem(sr, random) {
  const left = new Float32Array(Math.round(LOOP * sr)), right = new Float32Array(left.length);
  const shape = [0, 12, 7, 12, 15, 12, 7, 19, 0, 12, 7, 12, 15, 19, 24, 19];
  const accent = [1, 0.5, 0.7, 0.5, 0.85, 0.5, 0.7, 0.55, 1, 0.5, 0.7, 0.5, 0.85, 0.6, 0.9, 0.6];
  for (let step = 0; step < 16 * SCORE.loopBars; step++) {
    const { root, third } = chordAt(step >> 4), index = step & 15;
    const interval = shape[index] === 15 ? 12 + third : shape[index];
    const pluck = note(sr, hz(root + 24 + interval), random, {
      seconds: 0.09, attack: 0.002, decay: 0.07, sustain: 0.15, release: 0.16, detune: 0.004, voices: 2, square: 0.3,
      cutoff: 500, sweep: 3200 * accent[index], sweepTime: 0.045, q: 2.2,
    });
    const when = step * STEP, gain = 0.34 * (0.5 + 0.5 * accent[index]);
    Us(left, pluck, when, gain, sr);
    Us(right, pluck, when, gain * 0.75, sr);
    // dotted-eighth echoes, alternating sides
    Us(right, pluck, when + STEP * 3, gain * 0.42, sr);
    Us(left, pluck, when + STEP * 6, gain * 0.24, sr);
    Us(right, pluck, when + STEP * 9, gain * 0.12, sr);
    if ((step & 7) === 7) yield;
  }
  return [left, right];
}

// 3. Bass: a rolling sixteenth line that ducks under each kick.
export function* bassStem(sr, random) {
  const out = new Float32Array(Math.round(LOOP * sr));
  const line = [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 0, 12, 0, 10];
  const weight = [0.55, 0.8, 1, 0.8, 0.55, 1, 0.8, 0.85, 0.55, 0.8, 1, 0.8, 0.55, 1, 0.85, 0.9];
  for (let step = 0; step < 16 * SCORE.loopBars; step++) {
    const { root } = chordAt(step >> 4), index = step & 15;
    const freq = hz(root + line[index]);
    const pulse = note(sr, freq, random, {
      seconds: 0.1, attack: 0.003, decay: 0.08, sustain: 0.35, release: 0.05, detune: 0.007, voices: 2, square: 0.5,
      cutoff: 170, sweep: 1500 * weight[index], sweepTime: 0.05, q: 1.9,
    });
    Us(out, pulse, step * STEP, 0.6 * weight[index], sr);
    Us(out, ei(sr, 0.12, freq, freq, 0.05, 0.07, 0.004), step * STEP, 0.36 * weight[index], sr);
    if ((step & 7) === 7) yield;
  }
  return Wo(out, 1.5);
}

// 4. Drums: kick on every beat, clap on two and four, sixteenth hats, a fill into the loop point.
export function* drumStem(sr, random) {
  const out = new Float32Array(Math.round(LOOP * sr));
  const kick = () => {
    const hit = St(sr, 0.42);
    Se(hit, ei(sr, 0.42, 165, 44, 0.035, 0.16, 0.001), 0, 1, sr);
    Se(hit, at(sr, random, 0.02, 0.004, { hp: 2200, lp: 9000 }), 0, 0.3, sr);
    return hit;
  };
  const clap = () => {
    const hit = St(sr, 0.3);
    for (const [offset, gain] of [[0, 0.6], [0.011, 0.75], [0.023, 1]]) {
      Se(hit, at(sr, random, 0.16, offset === 0.023 ? 0.07 : 0.012, { bp: 1500, q: 1.1 }), offset, gain, sr);
    }
    Se(hit, at(sr, random, 0.12, 0.03, { hp: 3800 }), 0.02, 0.35, sr);
    return hit;
  };
  const hat = (open) => at(sr, random, open ? 0.24 : 0.05, open ? 0.07 : 0.011, { hp: 7200 });
  const tom = (pitch) => ei(sr, 0.22, pitch, pitch * 0.55, 0.05, 0.1, 0.002);
  for (let bar = 0; bar < SCORE.loopBars; bar++) {
    const start = bar * SCORE.bar, last = bar === SCORE.loopBars - 1;
    for (let step = 0; step < 16; step++) {
      const time = start + step * STEP;
      if (step % 4 === 0) Us(out, kick(), time, 1, sr);
      if (step === 14 && bar % 2 === 1 && !last) Us(out, kick(), time, 0.6, sr);
      if (step === 4 || step === 12) Us(out, clap(), time, 0.6, sr);
      if (last && step >= 12) {
        Us(out, clap(), time, 0.3 + 0.1 * (step - 12), sr);
        Us(out, tom(150 - (step - 12) * 16), time, 0.5, sr);
      } else {
        const off = step % 4 === 2;
        Us(out, hat(off && bar % 4 === 3 && step === 14), time, off ? 0.36 : step % 2 ? 0.1 : 0.18, sr);
      }
    }
    yield;
  }
  return Wo(out, 1.25);
}

// 5. Pulse: the chase. A ticking high ostinato on the tonic with the flat second leaning on it,
// a growling low stab at each chord change and a siren that climbs into the next one.
export function* pulseStem(sr, random) {
  const left = new Float32Array(Math.round(LOOP * sr)), right = new Float32Array(left.length);
  const ticks = [0, null, 0, 1, 0, null, 0, 0, 1, null, 0, 0, 0, 1, 0, 1];
  for (let step = 0; step < 16 * SCORE.loopBars; step++) {
    const tone = ticks[step & 15];
    if (tone === null) continue;
    const tick = note(sr, hz(74 + tone), random, {
      seconds: 0.04, attack: 0.001, decay: 0.03, sustain: 0.1, release: 0.07, voices: 1, square: 0.8,
      cutoff: 1400, sweep: 2600, sweepTime: 0.02, q: 2.6,
    });
    const side = step & 1 ? left : right, other = step & 1 ? right : left;
    Us(side, tick, step * STEP, tone ? 0.62 : 0.46, sr);
    Us(other, tick, step * STEP + STEP * 1.5, tone ? 0.24 : 0.17, sr);
    if ((step & 15) === 15) yield;
  }
  for (let chord = 0; chord < 4; chord++) {
    const { root } = CHORDS[chord], time = chord * 4;
    const growl = Wo(note(sr, hz(root - 12), random, {
      seconds: 0.85, attack: 0.008, decay: 0.5, sustain: 0.45, release: 0.5, detune: 0.018, voices: 3, square: 0.35,
      cutoff: 150, sweep: 900, sweepTime: 0.4, q: 2.4,
    }), 3.2);
    Us(left, growl, time, 0.3, sr);
    Us(right, growl, time, 0.3, sr);
    Us(left, growl, time + 2, 0.16, sr);
    Us(right, growl, time + 2, 0.16, sr);
    // siren: a tritone glide over the last bar of the chord
    const seconds = 1.9, siren = new Float32Array(Math.round(seconds * sr));
    let phase = 0, low = 0, band = 0;
    const from = hz(root + 36), to = hz(root + 42);
    for (let i = 0; i < siren.length; i++) {
      const t = i / siren.length, rate = (from * Math.pow(to / from, t * t)) / sr;
      phase += rate;
      if (phase >= 1) phase -= 1;
      const f = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, 700 + 2200 * t)) / sr);
      low += f * band;
      band += f * (2 * phase - 1 - blep(phase, rate) - low - 0.5 * band);
      siren[i] = low * t * t * Math.min(1, (1 - t) * 30);
    }
    Us(chord & 1 ? left : right, siren, time + 4 - seconds, 0.4, sr);
    Us(chord & 1 ? right : left, siren, time + 4 - seconds, 0.22, sr);
    yield;
  }
  // tame the resonant peaks so the layer keeps its level after normalising
  return [Wo(left, 1.8), Wo(right, 1.8)];
}

// ---------------------------------------------------------------- the launch

// Not a mixer layer: the loop that takes over from the lobby's music when the room launches and
// runs under the count and the loading screen until the start-up phrase (bootCue) cuts in. Four
// bars that wind up and never let go: a muted pedal on D in sixteenths whose filter opens bar by
// bar (the flat second leaning on it), a heartbeat that doubles and then crowds the last bar, a
// minor second held high, a figure that climbs and quickens, and a noise riser that stops dead a
// breath before the bar line, where the loop falls back onto its first beat and starts again.
export const CHARGE = Object.freeze({ bars: 4 });
export function* chargeStem(sr, random) {
  const seconds = SCORE.bar * CHARGE.bars, length = Math.round(seconds * sr);
  const left = new Float32Array(length), right = new Float32Array(length);
  // pan: -1 left .. 1 right
  const lay = (src, time, gain, pan = 0) => {
    Us(left, src, time, gain * Math.min(1, 1 - pan), sr);
    Us(right, src, time, gain * Math.min(1, 1 + pan), sr);
  };
  const steps = 16 * CHARGE.bars;
  for (let step = 0; step < steps; step++) {
    if ((step & 15) === 15) { yield; continue; } // the breath before each bar
    const k = step / (steps - 1), accent = step % 4 === 0 ? 1 : step % 4 === 2 ? 0.62 : 0.4;
    const pedal = note(sr, hz(step % 8 === 6 ? 39 : 38), random, {
      seconds: 0.07, attack: 0.002, decay: 0.07, sustain: 0.2, release: 0.09, detune: 0.01, voices: 2, square: 0.4,
      cutoff: 140 + 520 * k * k, sweep: 420 + 2000 * k, sweepTime: 0.05, q: 2.2,
    });
    lay(pedal, step * STEP, 0.5 * accent * (0.65 + 0.35 * k), step & 1 ? 0.25 : -0.25);
  }
  // the heart: once a second, twice a second in the third bar, then crowding up to the bar line
  const thump = (gain) => Se(Se(St(sr, 0.6), ei(sr, 0.36, 74, 38, 0.05, 0.15, 0.003), 0, gain, sr), ei(sr, 0.3, 62, 36, 0.05, 0.12, 0.003), 0.2, gain * 0.7, sr);
  for (const [time, gain] of [[1, 0.5], [2, 0.55], [3, 0.6], [4, 0.66], [4.5, 0.5], [5, 0.7], [5.5, 0.55]]) lay(thump(gain), time, 1);
  for (const [time, gain] of [[6, 0.6], [6.5, 0.64], [7, 0.68], [7.25, 0.7], [7.5, 0.74], [7.625, 0.76], [7.75, 0.8]])
    lay(ei(sr, 0.22, 82, 40, 0.04, 0.09, 0.002), time, gain);
  // where every pass lands: a low hit on the first beat
  lay(ei(sr, 0.9, 128, 34, 0.08, 0.3, 0.002), 0, 0.95);
  lay(Wo(note(sr, hz(26), random, {
    seconds: 0.5, attack: 0.004, decay: 0.5, sustain: 0.4, release: 0.9, detune: 0.02, voices: 3, square: 0.5,
    cutoff: 120, sweep: 700, sweepTime: 0.35, q: 2,
  }), 2.6), 0, 0.42);
  yield;
  // a minor second held high, one note to each ear, and the octave under them for the second half
  lay(swell(sr, random, 81, 3.4, 1500), 0.3, 0.12, -0.7);
  lay(swell(sr, random, 82, 3.4, 1700), 4.2, 0.13, 0.7);
  lay(swell(sr, random, 74, 3.2, 2200), 4.4, 0.12, 0);
  yield;
  // the climb: quarters, then eighths, then sixteenths that run out of room
  const climb = [
    ...[62, 65, 69, 65].map((n, i) => [2 + i * 0.5, n, 0.16]),
    ...[62, 65, 69, 74, 69, 74, 77, 81].map((n, i) => [4 + i * 0.25, n, 0.19 + 0.012 * i]),
    ...[62, 65, 69, 74, 77, 81, 86, 89, 86, 89, 93, 98, 93, 98].map((n, i) => [6 + i * 0.125, n, 0.2 + 0.014 * i]),
  ];
  climb.forEach(([time, n, gain], index) => lay(pluck(sr, random, n, 0.18, 2200 + 2600 * (time / seconds)), time, gain, index & 1 ? 0.5 : -0.5));
  yield;
  // the riser over the last two bars; it stops a breath short of the bar line
  const from = Math.round(4 * sr), to = Math.round((seconds - 0.11) * sr);
  let low = 0, band = 0, phase = 0;
  for (let i = from; i < to; i++) {
    const t = (i - from) / (to - from), f = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, 260 + 5600 * t * t)) / sr);
    low += f * band;
    band += f * (random() * 2 - 1 - low - 0.35 * band);
    phase += (40 + 70 * t * t) / sr;
    const sample = (band * 0.5 + Math.sin(TAU * phase) * 0.55) * Math.pow(t, 1.7) * Math.min(1, (1 - t) * 60) * 0.34;
    left[i] += sample;
    right[i] += sample;
  }
  // under all of it, a drone on D with a whole number of turns in the loop, so the seam is silent
  const drone = Math.round(hz(26) * seconds) / seconds;
  for (let i = 0; i < length; i++) {
    const t = i / sr, sample = Math.sin(TAU * drone * t) * (0.1 + 0.05 * Math.sin(TAU * t / SCORE.bar));
    left[i] += sample;
    right[i] += sample;
  }
  return [Wo(left, 1.5), Wo(right, 1.5)];
}

// The click that launches: the lobby's music is cut off by a falling tone and a low hit with a
// dark fifth ringing under it. The charge loop comes up out of its tail.
export function* launchCue(sr, random) {
  const out = St(sr, 2.4);
  const fall = St(sr, 0.7);
  let phase = 0, low = 0, band = 0;
  for (let i = 0; i < fall.length; i++) {
    const t = i / sr, rate = (hz(74) * Math.pow(2, -t / 0.16)) / sr;
    phase += rate;
    if (phase >= 1) phase -= 1;
    const f = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, 300 + 3200 * Math.exp(-t / 0.2))) / sr);
    low += f * band;
    band += f * (2 * phase - 1 - blep(phase, rate) - low - 0.5 * band);
    fall[i] = low * Math.exp(-t / 0.22) * Math.min(1, t * 400);
  }
  Se(out, fall, 0, 0.55, sr);
  yield;
  for (const n of [26, 38, 45, 50]) {
    Se(out, note(sr, hz(n), random, {
      seconds: 0.3, attack: 0.003, decay: 0.5, sustain: 0.5, release: 1.6, detune: 0.009, voices: 3, square: n < 40 ? 0.5 : 0.2,
      cutoff: 220, sweep: 2600, sweepTime: 0.3, q: 1.5,
    }), 0.05, n < 40 ? 0.5 : 0.3, sr);
    yield;
  }
  Se(out, ei(sr, 1.1, 110, 32, 0.1, 0.42, 0.002), 0.05, 1, sr);
  Se(out, at(sr, random, 0.06, 0.012, { hp: Math.min(4200, sr * 0.3) }), 0.05, 0.35, sr);
  Se(out, at(sr, random, 0.04, 0.008, { hp: Math.min(5200, sr * 0.3) }), 0.17, 0.2, sr);
  return Wo(out, 1.5);
}

// ---------------------------------------------------------------- one-shot cues

const pluck = (sr, random, noteNumber, seconds = 0.5, bright = 3600) => note(sr, hz(noteNumber), random, {
  seconds: 0.08, attack: 0.002, decay: 0.09, sustain: 0.2, release: seconds, detune: 0.005, voices: 2, square: 0.25,
  cutoff: 600, sweep: bright, sweepTime: 0.07, q: 2,
});
const swell = (sr, random, noteNumber, seconds, gainCutoff = 900) => note(sr, hz(noteNumber), random, {
  seconds, attack: seconds * 0.5, decay: 3, sustain: 0.85, release: 1.2, detune: 0.007, voices: 3,
  cutoff: 380, sweep: gainCutoff, sweepTime: seconds, q: 1,
});

// A neutral map-wide notice: two short blips.
export function infoCue(sr, random) {
  const out = St(sr, 0.9);
  Se(out, pluck(sr, random, 74, 0.25, 2600), 0, 0.6, sr);
  Se(out, pluck(sr, random, 69, 0.4, 2600), 0.13, 0.5, sr);
  return out;
}

// Good news for the player's squad: three rising plucks and a short bright swell.
export function ownCue(sr, random) {
  const out = St(sr, 1.9);
  [62, 69, 74, 81].forEach((n, index) => Se(out, pluck(sr, random, n, 0.5, 4200), index * 0.085, 0.5 + index * 0.06, sr));
  for (const n of [62, 69, 74]) Se(out, swell(sr, random, n, 0.5, 1800), 0.26, 0.2, sr);
  return out;
}

// Bad news: a rival has a bounty or is leaving. Two falling tritone alarms over a low hit.
export function hotCue(sr, random) {
  const out = St(sr, 1.7);
  const alarm = (n) => Wo(note(sr, hz(n), random, {
    seconds: 0.2, attack: 0.004, decay: 0.2, sustain: 0.6, release: 0.25, detune: 0.012, voices: 3, square: 0.5,
    cutoff: 900, sweep: 2400, sweepTime: 0.12, q: 2.4,
  }), 2.4);
  Se(out, alarm(68), 0, 0.5, sr);
  Se(out, alarm(62), 0.24, 0.55, sr);
  Se(out, alarm(68), 0.52, 0.34, sr);
  Se(out, alarm(62), 0.76, 0.38, sr);
  Se(out, ei(sr, 0.9, 82, 33, 0.09, 0.3, 0.002), 0, 0.9, sr);
  return out;
}

// The bunker gates are opening: a klaxon, four slow two-tone wails over a low rumble. Everyone on
// the map hears the same thing and nobody is told where it started.
export function* alarmCue(sr, random) {
  const out = St(sr, 4.4);
  const wail = (n, seconds) => Wo(note(sr, hz(n), random, {
    seconds, attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.18, detune: 0.014, voices: 3, square: 0.6,
    cutoff: 700, sweep: 2100, sweepTime: seconds * 0.8, q: 2.8,
  }), 2.2);
  for (let turn = 0; turn < 4; turn++) {
    Se(out, wail(57, 0.42), turn * 0.96, 0.5, sr);
    Se(out, wail(63, 0.42), turn * 0.96 + 0.46, 0.55, sr);
    yield;
  }
  Se(out, ei(sr, 1.8, 70, 28, 0.12, 0.5, 0.002), 0, 0.8, sr);
  return Wo(out, 1.3);
}

// The Boss is down and a bounty is loose: a low impact, a detuned minor-second swell and a
// noise riser. This is the cue that starts the chase.
export function* huntCue(sr, random) {
  const out = St(sr, 3.9);
  Se(out, ei(sr, 1.6, 96, 30, 0.14, 0.5, 0.002), 0, 1, sr);
  Se(out, at(sr, random, 0.5, 0.09, { lp: 420 }), 0, 0.7, sr);
  yield;
  for (const [n, gain] of [[38, 1], [39, 0.55], [50, 0.7], [57, 0.45], [62, 0.4]]) {
    Se(out, Wo(note(sr, hz(n), random, {
      seconds: 1.5, attack: 0.03, decay: 1.4, sustain: 0.5, release: 1.6, detune: 0.02, voices: 3, square: 0.3,
      cutoff: 180, sweep: 1700, sweepTime: 0.9, q: 2,
    }), 2.6), 0.02, 0.3 * gain, sr);
    yield;
  }
  const riser = Qn(sr, 1.5, random);
  tn(riser, "bp", 2400, 1.4, sr);
  for (let i = 0; i < riser.length; i++) {
    const t = i / riser.length;
    riser[i] *= t * t * Math.min(1, (1 - t) * 40);
  }
  Se(out, riser, 1.5, 0.3, sr);
  Se(out, pluck(sr, random, 75, 0.5, 4200), 3.0, 0.45, sr);
  return Wo(out, 1.4);
}

// Out with the bounty: a climbing D major figure over a swell.
export function* wonCue(sr, random) {
  const out = St(sr, 5.4);
  Se(out, ei(sr, 1.2, 74, 37, 0.12, 0.35, 0.003), 0, 0.8, sr);
  for (const [n, gain] of [[38, 1], [50, 0.8], [57, 0.7], [62, 0.7], [66, 0.7], [69, 0.5]]) {
    Se(out, swell(sr, random, n, 3.2, 2200), 0, 0.16 * gain, sr);
    yield;
  }
  [62, 66, 69, 74, 78, 81, 86].forEach((n, index) => {
    Se(out, pluck(sr, random, n, 0.9, 4600), 0.25 + index * 0.17, 0.42, sr);
    Se(out, pluck(sr, random, n, 0.9, 4600), 0.25 + index * 0.17 + 0.375, 0.14, sr);
  });
  return out;
}

// Lost: the chord sags a whole octave while the filter closes over it.
export function lostCue(sr, random) {
  const seconds = 3.8, out = St(sr, seconds), phases = [random(), random(), random()];
  let low = 0, band = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, fall = Math.pow(2, -1.1 * Math.pow(t / seconds, 0.7));
    let sample = 0;
    [73.42, 110, 146.83].forEach((freq, voice) => {
      const rate = (freq * fall * (1 + voice * 0.003)) / sr;
      phases[voice] += rate;
      if (phases[voice] >= 1) phases[voice] -= 1;
      sample += (2 * phases[voice] - 1 - blep(phases[voice], rate)) * (voice === 1 ? 0.6 : 1);
    });
    const f = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, 1500 * Math.pow(110 / 1500, t / seconds))) / sr);
    low += f * band;
    band += f * (sample - low - 0.7 * band);
    out[i] = low * 0.3 * Math.pow(1 - t / seconds, 1.3) * (1 - Math.exp(-t / 0.01));
  }
  Se(out, ei(sr, 1.2, 82, 30, 0.12, 0.35, 0.002), 0, 1, sr);
  Se(out, at(sr, random, 0.3, 0.06, { lp: 300 }), 0, 0.8, sr);
  return out;
}

// Your mate just went down: three short falling beeps, dry, so it reads as your own radio.
export function mateDownCue(sr, random) {
  const out = St(sr, 0.8);
  [81, 77, 72].forEach((n, index) => Se(out, pluck(sr, random, n, 0.12, 3000), index * 0.14, 0.6, sr));
  return out;
}

// The match is about to be handed over: a start-up phrase for the second between the level being
// ready and the controls going live. It comes in broken (crushed to a few bits, stuttering, one
// note a semitone out, a hole in the middle) and gets louder and cleaner as it climbs D minor,
// until a stab lands with the first frame of the match and repeats twice as a corrupted echo.
// BOOT_CUE.hit is when the stab falls, in seconds from the start of the sound.
export const BOOT_CUE = Object.freeze({ hit: 0.93, seconds: 2.4 });
export function* bootCue(sr, random) {
  const out = St(sr, BOOT_CUE.seconds), build = St(sr, BOOT_CUE.hit), length = build.length;
  // the climb: each step shorter, brighter and louder than the one before
  let when = 0.015, gap = 0.19;
  [50, 57, 62, 65, 69, 72, 74, 77, 81, 86].forEach((n, index, steps) => {
    const k = index / (steps.length - 1), slip = index === 3 ? -1 : 0;
    Se(build, pluck(sr, random, n + slip, 0.14, 1400 + 3800 * k), when, 0.2 + 0.62 * Math.pow(k, 1.25), sr);
    if (slip) Se(build, pluck(sr, random, n, 0.1, 2400), when + gap * 0.5, 0.3, sr); // put right
    when += gap;
    gap = Math.max(0.045, gap * 0.8);
  });
  yield;
  // a noise riser sweeping up under it, chopped into thirty-seconds with cells missing
  const riser = new Float32Array(length);
  let low = 0, band = 0, phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length, swell = Math.pow(t, 1.4), f = 2 * Math.sin((Math.PI * Math.min(sr * 0.16, 300 + 5200 * t * t)) / sr);
    low += f * band;
    band += f * (random() * 2 - 1 - low - 0.4 * band);
    phase += (38 + 44 * t) / sr;
    riser[i] = band * swell * 0.6 + Math.sin(TAU * phase) * swell * 0.9;
  }
  const cell = Math.round(sr * 0.031);
  for (let from = 0; from < length * 0.86; from += cell) if (random() < 0.3) riser.fill(0, from, Math.min(length, from + cell));
  Se(build, riser, 0, 0.55, sr);
  // sample-and-hold and a coarse quantiser that both let go as the phrase climbs
  let held = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length, every = Math.max(1, Math.round(9 * Math.pow(1 - t, 1.5))), levels = 9 + 300 * t * t;
    if (i % every === 0) held = Math.round(build[i] * levels) / levels;
    build[i] = held;
  }
  // three buffer stutters, tighter each time, and one hole
  for (const [start, slice, repeats] of [[0.2, 0.036, 3], [0.46, 0.027, 4], [0.72, 0.018, 5]]) {
    const from = Math.round(start * sr), size = Math.round(slice * sr);
    for (let r = 1; r <= repeats; r++) for (let i = 0; i < size && from + r * size + i < length; i++) build[from + r * size + i] = build[from + i];
  }
  build.fill(0, Math.round(0.615 * sr), Math.round(0.645 * sr));
  Se(out, build, 0, 0.85, sr);
  yield;
  // the stab: D minor over a low thump, with a tick on top
  const hit = BOOT_CUE.hit;
  for (const n of [38, 50, 57, 62, 65, 69]) {
    Se(out, note(sr, hz(n), random, {
      seconds: 0.16, attack: 0.002, decay: 0.3, sustain: 0.5, release: 1, detune: 0.008, voices: 3, square: n < 50 ? 0.5 : 0.15,
      cutoff: 500, sweep: 5200, sweepTime: 0.25, q: 1.6,
    }), hit, n < 50 ? 0.5 : 0.3, sr);
    yield;
  }
  Se(out, ei(sr, 0.7, 120, 36, 0.07, 0.26, 0.002), hit, 1, sr);
  Se(out, at(sr, random, 0.05, 0.008, { hp: Math.min(5000, sr * 0.3) }), hit, 0.4, sr);
  // its first 70 ms come back twice, each copy held longer between samples
  const head = out.slice(Math.round(hit * sr), Math.round((hit + 0.07) * sr));
  for (const [delay, gain, every] of [[0.21, 0.42, 5], [0.39, 0.26, 10]]) {
    const echo = Float32Array.from(head);
    for (let i = 0; i < echo.length; i++) echo[i] = echo[i - (i % every)];
    Se(out, echo, hit + delay, gain, sr);
  }
  return Wo(out, 1.5);
}
