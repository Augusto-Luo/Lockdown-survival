// The low register identifies the chassis, with
// enough uneven harmonics to keep larger units audible on small speakers.
import { Se as mix, Wo as saturate, at as noise, dn as plate, ei as sweep, tn as filter, di as movingFilter, Qb as peak, ml as scale } from "./synthesis.js";

export const MACHINES = {
  // Boot and motor frequencies (Hz), drive, pressure decay (s), hearing range (m).
  scav:   { rank: 0, boot: 119, alarm: 147, drive: .8,  decay: .105, range: 14 },
  raider: { rank: 1, boot:  98, alarm: 121, drive: 1.2, decay: .132, range: 17 },
  guard:  { rank: 2, boot:  82, alarm:  99, drive: 1.7, decay: .16,  range: 21 },
  heavy:  { rank: 2, boot:  70, alarm:  81, drive: 2.2, decay: .19,  range: 21 },
  elite:  { rank: 3, boot:  58, alarm:  66, drive: 2.9, decay: .23,  range: 28 },
  boss:   { rank: 4, boot:  43, alarm:  49, drive: 4.2, decay: .29,  range: 34 },
};

const buffer = (sr, seconds) => new Float32Array(Math.ceil(seconds * sr));
const tau = 2 * Math.PI;

function latch(out, sr, rng, p, t, gain, variation) {
  const f = (p.alarm * 2 + 150) * variation;
  const tail = .021 + .005 * p.rank;
  mix(out, noise(sr, rng, .055, .007, { hp: 420, lp: 2300 }), t, gain * .68, sr);
  mix(out, plate(sr, tail * 5, [[f, tail, .48], [f * 1.61, tail * .8, .33], [f * 2.76, .015, .16]], rng), t, gain, sr);
  mix(out, noise(sr, rng, .14, .03, { bp: f * 1.5 }), t + .009, gain * .64, sr);
}

function foot(sr, rng, p, take) {
  const out = buffer(sr, .14 + 1.25 * p.decay);
  const f = p.boot * [1, .94, 1.06, .97][take];
  const heel = .012 + .012 * rng();
  mix(out, noise(sr, rng, .09, .024, { bp: 810, att: .01 }), 0, .17, sr);
  mix(out, noise(sr, rng, .22, .043, { lp: 440, hp: 58, att: .004 }), heel, .62, sr);
  mix(out, sweep(sr, .35, f * 1.66, f, .009, .29 * p.decay, .002), heel, .8, sr);
  mix(out, plate(sr, .26, [[f * 3.1, .04, .32], [f * 5.7, .023, .19]], rng), heel + .008, .74, sr);
  latch(out, sr, rng, p, heel + .013 + .006 * p.rank, .48, f / p.boot);
  if (p.rank >= 2) {
    mix(out, noise(sr, rng, .29, .064, { hp: 87, lp: 580, att: .017 }), heel + .029, .54, sr);
  }
  return saturate(out, .7 + p.drive * .34);
}

// Two detuned rotors driving a saturated casing. Keep the envelope outside
// the distortion so even the heaviest unit recedes after the initial slam.
function motor(sr, p, seconds, hz, decay) {
  const out = buffer(sr, seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, phase = tau * hz * t;
    const wave = Math.sin(phase + .31 * Math.sin(phase * 1.53)) +
      .47 * Math.sin(phase * 1.073) + .34 * Math.sin(phase * 2.16);
    out[i] = Math.tanh(wave * p.drive) * Math.min(1, t / .022) * Math.exp(-t / decay);
  }
  filter(out, "lp", 580 - p.rank * 48, .72, sr);
  return out;
}

function impact(sr, rng, p, seconds, decay) {
  const out = buffer(sr, seconds);
  const f = p.alarm;
  // Air blast, piston and casing start together. No lead-in or repeated beep.
  mix(out, noise(sr, rng, .085, .012, { hp: 180, lp: 1650 }), 0, .92, sr);
  mix(out, sweep(sr, seconds, f * 1.4 + 106, f * .83, .013, decay * .48), 0, .96, sr);
  mix(out, noise(sr, rng, seconds, decay * .82, { hp: 43, lp: f + 165, att: .002 }), 0, 1.25, sr);
  mix(out, noise(sr, rng, seconds, decay * .52, { bp: f * 2.3 + 150, att: .003 }), 0, .64, sr);
  latch(out, sr, rng, p, .002, .52, .88);
  mix(out, motor(sr, p, seconds, f, decay), 0, .35 + .04 * p.rank, sr);
  return saturate(out, 1.17 + p.rank * .11);
}

function signal(sr, rng, p, action) {
  const elite = p === MACHINES.elite, boss = p === MACHINES.boss;
  if (action === "lock") {
    // Both tells hit before the first round, even on a chained burst.
    const seconds = elite ? .152 : boss ? .25 : p.decay * .966;
    const out = buffer(sr, seconds);
    const decay = elite ? .019 : boss ? .07 : p.decay * .21;
    latch(out, sr, rng, p, 0, 1, boss ? .84 : 1.18);
    mix(out, noise(sr, rng, seconds, decay * .69, { hp: 110, lp: 670, att: .009 }), 0, .56, sr);
    mix(out, motor(sr, p, seconds, p.alarm * 1.42, decay), 0, .25, sr);
    if (elite) latch(out, sr, rng, p, .073, 1.18, 1.04);
    if (boss) mix(out, sweep(sr, seconds, 184, 69, .036, .086), 0, .75, sr);
    return out;
  }
  if (elite) {
    // A fast piston pair with a real gap. Keep the same low fundamental
    // and independent pressure noise across the two strokes.
    const out = buffer(sr, .64);
    const first = impact(sr, rng, p, .128, .108);
    for (let i = 0; i < first.length; i++) first[i] *= Math.min(1, (first.length - i) / (.045 * sr));
    mix(out, first, 0, 1, sr);
    mix(out, impact(sr, rng, p, .48, .097), .16, .91, sr);
    return out;
  }
  if (boss) {
    // One uninterrupted blast with a slow grinding flywheel coasting down.
    const out = impact(sr, rng, p, 1.86, p.decay);
    mix(out, motor(sr, p, 1.86, p.alarm * 1.52, .55), 0, .31, sr);
    mix(out, noise(sr, rng, 1.86, .48, { hp: 48, lp: 217, att: .14 }), 0, .58, sr);
    // Preserve the initial shock after peak-normalizing the layered take.
    for (let i = 0; i < out.length; i++) out[i] *= 1 + .4 * Math.exp(-i / (.03 * sr));
    return saturate(out, 1.23);
  }
  return impact(sr, rng, p, p.decay * 4.6, p.decay);
}

function gear(sr, rng, p, action) {
  const shield = action === "shield", off = action === "down", eject = action === "throw";
  const seconds = shield ? .54 : off ? .79 : eject ? .33 : .52;
  const out = buffer(sr, seconds);
  latch(out, sr, rng, p, 0, .85, eject ? 1.3 : .92);
  mix(out, noise(sr, rng, seconds, eject ? .046 : .093,
    { hp: 78, lp: eject ? 1390 : 540, att: shield ? .04 : .003 }), 0, .81, sr);
  if (shield) {
    mix(out, motor(sr, p, seconds, p.alarm * 1.75, .21), .021, .48, sr);
    mix(out, plate(sr, .34, [[p.alarm * 3, .08, .31], [p.alarm * 6.1, .049, .19]], rng), 0, 1, sr);
  } else if (off || eject) {
    mix(out, sweep(sr, seconds, p.boot * 2.35, p.boot, off ? .084 : .012, off ? .15 : .06), 0, .85, sr);
  } else {
    latch(out, sr, rng, p, .24, .68, .72);
  }
  return out;
}

// A single shared command voice. Drive rough vocal folds through two
// moving resonances for a bark that opens into a metallic, rising scream.
function commandHowl(sr, rng) {
  const seconds = 1.25, out = buffer(sr, seconds), throat = buffer(sr, seconds);
  const air = noise(sr, rng, seconds, 1.4, { hp: 180, lp: 3800 });
  const rise = t => {
    const x = Math.max(0, Math.min(1, (t - .34) / .74));
    return x * x * (3 - 2 * x);
  };
  let phase = 0, edge = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, lift = rise(t);
    const flutter = Math.sin(tau * 31 * t + 1.8 * Math.sin(tau * 6 * t));
    const pitch = 62 + 78 * Math.exp(-t / .035) + 38 * t + 97 * lift;
    phase += tau * pitch * (1 + .12 * flutter + .2 * air[i] + .049 * Math.sin(tau * t * 8)) / sr;
    const fold = Math.sin(phase + .67 * Math.sin(phase * .502)) + .44 * Math.sin(phase * 1.47);
    throat[i] = Math.tanh(5 * fold + 4 * air[i]) * (.83 + .17 * flutter);
    // A pair of slightly detuned edges pulls clear of the voice at the end.
    edge += tau * (580 + 1270 * lift) * (1 + .047 * flutter + .18 * air[i] + .03 * Math.sin(tau * 14 * t)) / sr;
    out[i] = lift * (.33 * Math.sin(edge + (.98 - .62 * lift) * Math.sin(phase)) + .21 * Math.sin(edge * 1.068)) * (.82 + .18 * flutter);
  }
  const mouth = movingFilter(throat.slice(), "bp", x => 410 + 290 * Math.sin(x * Math.PI * 2.5) + 550 * x, 3, sr);
  const rasp = movingFilter(throat.slice(), "bp", x => 1180 + 1210 * x * x, 4, sr);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr, lift = rise(t);
    const bark = (.6 + .4 * Math.exp(-t / .11)) * (1 - .53 * Math.exp(-(((t - .26) / .045) ** 2)));
    out[i] += bark * (1 - .55 * lift ** 3) * ((1 - .72 * lift) * .39 * throat[i] + 2.7 * mouth[i] + 1.31 * rasp[i]);
  }
  // Sudden pressure and clipped static, with no pre-roll or high-level
  // sustained whistle. The rising edge gets thinner as it gets higher.
  mix(out, sweep(sr, .35, 223, 62, .014, .062), 0, 1.07, sr);
  mix(out, noise(sr, rng, .19, .038, { hp: 65, lp: 1400 }), 0, 1.8, sr);
  saturate(out, 2.7);
  filter(out, "hp", 48, .71, sr);
  filter(out, "lp", 3620, .74, sr);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    out[i] *= (.72 + .28 * Math.exp(-t / .09) - .28 * rise(t)) * Math.min(1, (seconds - t) / .113);
  }
  return out;
}

export const ENEMY_SOUNDS = {
  mech_command: { sr: 32000, bus: "world", n: 1, max: 1, pri: 6, peak: .68, roll: .92, ref: 11, gen: commandHowl },
};
for (const [role, p] of Object.entries(MACHINES)) {
  for (const [action, priority, level, variants] of [
    ["step", 3, .43, 4], ["entry", 7, .67, 1],
    ["lock", 8, p.rank >= 3 ? .52 : .39, 2], ["reload", 4, .36, 2], ["down", 5, .48, 2],
    ...(role === "elite" || role === "boss" ? [["shield", 6, .48, 1]] : []),
    ...(role === "boss" ? [["throw", 8, .68, 1]] : []),
  ]) {
    ENEMY_SOUNDS[`mech_${role}_${action}`] = {
      sr: 32000, bus: "world", n: variants, max: action === "step" ? 4 : 2, pri: priority,
      peak: level + p.rank * .038, roll: .92, ref: (action === "step" ? 4 : 7) + p.rank,
      gen: (sr, rng, take) => action === "step" ? foot(sr, rng, p, take)
        : ["entry", "lock"].includes(action) ? signal(sr, rng, p, action) : gear(sr, rng, p, action),
    };
  }
}

// Short swells from zone-entry.ogg sit underneath the two leader signatures.
// Fold to mono BEFORE panning. Keep identical peak headroom with or without the recording.
export function addEntryTexture(clip, sr, zone, role) {
  const [offset, speed] = role === "boss" ? [.08, .52] : [4.58, .72];
  const target = peak(clip), layer = new Float32Array(clip.length);
  for (let ch = 0; ch < zone.numberOfChannels; ch++) {
    const data = zone.getChannelData(ch);
    for (let i = 0; i < layer.length; i++) {
      const at = (offset + speed * i / sr) * zone.sampleRate;
      const j = Math.floor(at);
      if (j + 1 >= data.length) break;
      layer[i] += (data[j] + (data[j + 1] - data[j]) * (at - j)) / zone.numberOfChannels;
    }
  }
  filter(layer, "hp", 55, .7, sr);
  filter(layer, "lp", 490, .7, sr);
  const gain = target * .23 / (peak(layer) || 1);
  for (let i = 0; i < clip.length; i++) {
    const gap = role === "elite" ? Math.min(1, Math.max(0, (Math.abs(i / sr - .144) - .016) / .025)) : 1;
    clip[i] += layer[i] * gain * Math.exp(-i / (.41 * sr)) * gap * Math.min(1, i / (.045 * sr), (clip.length - 1 - i) / (.19 * sr));
  }
  return scale(clip, target / (peak(clip) || 1));
}
