// Stereo score for the standalone screening copy. Time is in seconds.
// A three-note call sign reappears backwards when the seventh signal answers.
import { writeFileSync } from "node:fs";
import { Go } from "../../src/audio/library.js";
import { ao, Kb, Qb } from "../../src/audio/synthesis.js";

const rate = 48000,
  frames = rate * 24;
const left = new Float32Array(frames),
  right = new Float32Array(frames);
const random = ao(7707),
  tau = Math.PI * 2,
  tone = (x) => Math.sin(tau * x);
const ramp = (x) => Math.min(1, Math.max(0, x));
function add(at, duration, level, pan, sample) {
  const start = Math.round(at * rate),
    end = Math.min(start + Math.round(duration * rate), frames);
  const l = level * Math.sqrt(1 - pan),
    r = level * Math.sqrt(1 + pan);
  for (let i = start; i < end; i++) {
    const t = (i - start) / rate;
    const v = sample(t) * ramp(t * 1200) * ramp((duration - t) * 120);
    left[i] += l * v;
    right[i] += r * v;
  }
}
function cue(id, at, level, speed = 1, pan = 0, variant = 0) {
  const sound = Go[id],
    data = sound.gen(sound.sr, ao(Kb(id) + variant * 7919), variant);
  const hz = sound.sr * speed;
  add(at, (data.length - 1) / hz, level / Qb(data), pan, (t) => {
    const k = t * hz,
      i = Math.floor(k);
    return data[i] + (data[i + 1] - data[i]) * (k - i);
  });
}
function pulse(at, level = 1, f = 41.2) {
  add(at, 1.65, level, 0, (t) => {
    const cycles =
      f * t + 2.1 * (1 - Math.exp(-51 * t)) + 0.82 * (1 - Math.exp(-8 * t));
    return (
      Math.tanh(1.9 * tone(cycles) + 0.34 * tone(2 * cycles)) *
        Math.exp(-4.8 * t) +
      0.25 * tone(cycles * 3) * Math.exp(-22 * t)
    );
  });
}
function bell(at, f, level, pan = 0.1) {
  for (let j = 0; j < 5; j++)
    add(at + j * 0.307, 2.7, level * 0.42 ** j, pan * (-1) ** j, (t) => {
      const fm = 2.4 * Math.exp(-16 * t) * tone(f * 2.004 * t);
      return (
        (tone(f * t + fm) +
          0.48 * tone(f * 1.003 * t) +
          0.21 * tone(f * 3.02 * t)) *
        Math.exp(-3 * t)
      );
    });
}
function inhale(end, length, level) {
  for (const side of [-1, 1]) {
    let noise = 0;
    add(end - length, length, level, side * 0.75, (t) => {
      const u = t / length;
      noise += (random() * 2 - 1 - noise) * (0.02 + 0.36 * u ** 5);
      return (noise + 0.07 * tone(92 * t + 180 * t * u ** 6)) * u ** 2;
    });
  }
}
function drone(at, length, f, level) {
  for (const sign of [-1, 1]) {
    add(at, length, level, sign * 0.55, (t) => {
      const x = (f + sign * 0.137) * t;
      const curl = 0.52 + 0.4 * tone(0.22 * t);
      const carrier =
        tone(x) +
        0.4 * tone(2 * x) +
        0.24 * tone(x * 3 + curl * tone(0.37 * t));
      return (
        Math.tanh(carrier * (1 + curl)) * ramp(t * 3) * ramp((length - t) * 1.7)
      );
    });
  }
}
// Orbit, then the relay tower starts the reconstruction cycle.
drone(0, 6.4, 41.2, 0.115);
drone(0.4, 5.6, 61.74, 0.051);
pulse(0.03, 0.68);
for (const [i, f] of [329.63, 493.88, 349.23].entries())
  bell(0.28 + i * 0.79, f, 0.17, i * 0.4 - 0.35);
inhale(3.2, 1.46, 0.48);
for (let i = 0; i < 16; i++) {
  const at = 3.2 + i * 0.2;
  if (i % 4 === 0 || i === 11 || i === 14) pulse(at, i % 4 === 0 ? 0.55 : 0.27);
  cue(
    "impact_metal",
    at,
    0.09 + (i % 4 === 0 ? 0.13 : 0),
    0.45 + i * 0.066,
    ((i % 5) - 2) * 0.32,
    i % 2,
  );
  if (i % 3 === 0)
    bell(at, [82.41, 123.47, 164.81, 246.94, 329.63, 349.23][i / 3], 0.13);
}
// Floor plates seat in sequence. The same metal sound tightens into the bolt.
inhale(6.4, 0.85, 0.63);
drone(6.4, 3.4, 36.71, 0.126);
for (const [i, t] of [6.4, 7.0, 7.6, 8.1, 8.5, 8.8, 9.2].entries()) {
  pulse(t, 0.53, 36.71);
  cue("impact_metal", t, 0.41, 0.42 + i * 0.073, i % 2 ? -0.37 : 0.37, i % 2);
  bell(t + 0.02, 82.41 * (1 + (i % 3)), 0.06);
}
inhale(9.8, 0.38, 0.45);
pulse(9.8, 0.78);
drone(9.8, 4.8, 41.2, 0.13);
cue("reload_magout", 9.8, 0.43, 0.68);
cue("reload_magin", 10.52, 0.58, 0.75);
cue("reload_bolt", 11.41, 0.57, 0.86);
inhale(11.8, 0.65, 0.41);
bell(11.8, 493.88, 0.18);
for (let i = 0; i < 6; i++) {
  pulse(11.8 + i * 0.3, 0.36 + i * 0.03, 49);
  cue(
    "impact_metal",
    11.8 + i * 0.3,
    0.11,
    0.69 + i * 0.07,
    0.53 - i * 0.19,
    i % 2,
  );
}
cue("mech_boss_entry", 13.6, 0.39, 0.7);
inhale(14.6, 0.52, 0.38);
cue("mech_command", 14.61, 0.48, 0.99);
cue("mech_boss_shield", 15.46, 0.46);
cue("shot_dmr", 16.19, 0.73, 0.8, -0.41);
cue("impact_shield", 16.288, 0.61, 0.83, 0.32);
cue("impact_armor", 16.55, 0.8, 0.72);
pulse(16.55, 0.95, 36.71);
drone(16.57, 2.67, 48.8, 0.07);
bell(16.59, 1318.51, 0.082, 0.19);
cue("impact_concrete", 17.53, 0.46, 0.41);
pulse(17.53, 0.42);
inhale(19.38, 0.77, 0.35);
// Six transponders, then an unexpected seventh.
for (let i = 0; i < 6; i++)
  bell(19.4 + i * 0.126, 659.25, 0.075, -0.55 + 0.2 * i);
cue("impact_glass", 20.22, 0.44, 0.46);
bell(20.22, 349.23, 0.2);
pulse(20.22, 0.53);
bell(20.61, 493.88, 0.16);
bell(21.4, 329.63, 0.21);
inhale(21.38, 0.41, 0.36);
pulse(21.4, 0.74);
drone(21.4, 2.6, 41.2, 0.138);
drone(21.4, 2.6, 123.47, 0.06);
bell(22.17, 164.81, 0.155, -0.23);

// DC rejection, a short stereo reflection and soft limiting.
for (const bus of [left, right]) {
  let dc = 0;
  const delay = bus === left ? 3431 : 4673;
  for (let i = 0; i < frames; i++) {
    dc += (bus[i] - dc) * 0.002;
    bus[i] =
      Math.tanh(1.36 * (bus[i] - dc) + 0.16 * (bus[i - delay] || 0)) *
      ramp((frames - i) / 19000);
  }
}
const gain = 30000 / Math.max(Qb(left), Qb(right));
const wav = Buffer.alloc(44 + frames * 4);
wav.write("RIFF");
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 4, 28);
wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(frames * 4, 40);
for (let i = 0; i < frames; i++) {
  wav.writeInt16LE(Math.round(left[i] * gain), 44 + i * 4);
  wav.writeInt16LE(Math.round(right[i] * gain), 46 + i * 4);
}
writeFileSync(
  new URL("../../verification/film/score.wav", import.meta.url),
  wav,
);
