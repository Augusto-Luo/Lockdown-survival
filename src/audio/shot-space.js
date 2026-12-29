import { ao } from "./synthesis.js";

// The local muzzle is much louder than the positional world mix. Send only
// its report, never hits, UI, reloads or the charging loop, into this return.
export const SHOT_SEND = {
  bully: .30, twin_tap: .42, m77: .48, b33: .54,
  lever: .82, revolver: .61, magnum: .58, zeus: .62, wstr: .78, longshot: 1,
};

const up = { x: 0, y: 1, z: 0 };
export function probeShotSpace(physics, origin, matrix, interior) {
  // Project camera-right onto the horizontal plane, even while aiming up.
  let x = matrix?.[0] ?? 1, z = matrix?.[2] ?? 0;
  const length = Math.hypot(x, z) || 1;
  x /= length;
  z /= length;
  const distance = (dir, limit) => physics?.raycast?.(origin, dir, limit)?.dist ?? Infinity;
  const left = distance({ x: -x, y: 0, z: -z }, 72);
  const right = distance({ x, y: 0, z }, 72);
  const roof = distance(up, 14);
  // A canopy in an open yard is not a bunker. Require two nearby walls.
  const inside = !!interior || (roof < 14 && [left, right,
    distance({ x: z, y: 0, z: -x }, 18),
    distance({ x: -z, y: 0, z: x }, 18),
  ].filter(d => d < 18).length >= 2);
  const taps = [];
  for (const [dist, pan] of [[left, -.73], [right, .73]]) {
    if (!Number.isFinite(dist)) continue;
    taps.push({
      delay: Math.max(.012, 2 * dist / 343),
      pan, gain: .43 / (1 + dist / 48),
    });
  }
  return { inside, taps };
}

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (low, high, v) => {
  const t = clamp01((v - low) / (high - low));
  return t * t * (3 - 2 * t);
};

// How deep the place is, all the way round: the same shot in a stairwell, a hall, a street and a
// square. Eight looks along the ground and one up give a size (metres, by ear: near walls count for
// more), how much of the horizon is open, and what is overhead. From those, how much of each of the
// four fields answers, and up to five separate returns, each as late, as dull and as faint as its
// wall is far. Nothing here switches over: walking out of a door passes through every mix between.
export const REACH = 96, ROOF = 30, RETURNS = 5;
export function probeShotDepth(physics, origin, matrix, space = {}) {
  let x = matrix?.[0] ?? 1, z = matrix?.[2] ?? 0;
  const length = Math.hypot(x, z) || 1;
  x /= length;
  z /= length;
  const look = (dir, limit) => physics?.raycast?.(origin, dir, limit)?.dist ?? Infinity;
  const walls = [];
  let sum = 0, away = 0, close = 0;
  for (let k = 0; k < 8; k++) {
    // k = 0 is to the right, 2 behind, 4 to the left, 6 ahead
    const c = Math.cos(k * Math.PI / 4), s = Math.sin(k * Math.PI / 4);
    const dist = look({ x: x * c - z * s, y: 0, z: z * c + x * s }, REACH);
    if (Number.isFinite(dist)) walls.push({ dist, pan: c * .82, ahead: -s });
    else away++;
    sum += Math.log(Math.min(REACH, Math.max(.8, dist)));
    close += 1 - smooth(8, 20, dist);
  }
  const size = Math.exp(sum / 8), open = away / 8, roof = look(up, ROOF);
  if (Number.isFinite(roof)) walls.push({ dist: roof, pan: 0, ahead: .3 });

  const covered = 1 - smooth(9, ROOF, roof);
  // A room is a lid and walls round it. A canopy, a gateway or a street under a bridge is part of one.
  const indoors = Math.max(space.inside ? .8 : 0, covered * smooth(2, 6, close));
  const big = smooth(5, 15, size * .7 + Math.min(roof, ROOF) * .3);
  const street = (1 - smooth(.1, .75, open)) * (1 - smooth(20, 52, size));
  const mix = {
    room: indoors * (1 - big), hall: indoors * big,
    street: (1 - indoors) * street, yard: (1 - indoors) * (1 - street),
  };

  walls.sort((a, b) => a.dist - b.dist);
  const taps = [];
  for (const { dist, pan, ahead } of walls) {
    const delay = Math.max(.011, 2 * dist / 343);
    // Two walls at one distance are heard as one, louder and between them.
    const twin = taps.find(tap => Math.abs(tap.delay - delay) < .007);
    const gain = .62 / (1 + dist / 26) * (.86 + .14 * ahead) * smooth(.4, 3.5, dist);
    if (twin) {
      twin.pan = (twin.pan * twin.gain + pan * gain) / (twin.gain + gain || 1);
      twin.gain = Math.min(.7, Math.hypot(twin.gain, gain));
    } else taps.push({ delay, pan, gain, tone: 900 + 6200 * Math.exp(-dist / 30) });
  }
  // The strongest few, and always the furthest: that one is the depth.
  const last = taps.at(-1);
  const kept = taps.slice(0, -1).sort((a, b) => b.gain - a.gain).slice(0, RETURNS - 1);
  if (last) kept.push(last);
  return { size, open, roof, mix, taps: kept.sort((a, b) => a.delay - b.delay) };
}

// [seconds, level, decay] of each group of returns. The late field models distant buildings beyond
// the immediate ray hits.
const FIELDS = {
  room: { seconds: .94, jitter: .009, groups: [[.026, .61, .046], [.064, .44, .088], [.114, .32, .154]] },
  hall: { seconds: 1.9, jitter: .016, groups: [[.034, .3, .07], [.082, .42, .16], [.17, .4, .3], [.31, .22, .42]] },
  street: { seconds: 1.5, jitter: .02, groups: [[.052, .52, .05], [.118, .46, .075], [.205, .36, .11], [.33, .24, .19], [.52, .12, .26]] },
  yard: { seconds: 2.1, jitter: .034, groups: [[.129, .39, .081], [.248, .51, .113], [.437, .32, .158], [.69, .21, .28]] },
};

// Independent stereo scattering with a few distinct groups of reflections.
// Scale the noise by sample rate to keep impulse energy stable across devices.
// `kind`: a name in FIELDS, or whether it is inside (room or yard).
export function shotImpulse(sr, kind, channel) {
  const { seconds, jitter, groups } = FIELDS[kind === true ? "room" : kind || "yard"];
  const random = ao(871 + channel);
  const out = new Float32Array(Math.ceil(sr * seconds));
  for (const [time, level, decay] of groups) {
    const start = Math.floor(sr * (time + random() * jitter));
    const falloff = Math.exp(-1 / (sr * decay));
    let gain = level * Math.sqrt(6 / (sr * decay));
    for (let i = start; i < out.length; i++) {
      out[i] += (random() - .5) * gain;
      gain *= falloff;
    }
  }
  return out;
}

const TONE = { room: 3250, hall: 2650, street: 2900, yard: 1860 };
function field(ctx, output, kind) {
  const sr = ctx.sampleRate;
  const left = shotImpulse(sr, kind, 0);
  const ir = ctx.createBuffer(2, left.length, sr);
  ir.getChannelData(0).set(left);
  ir.getChannelData(1).set(shotImpulse(sr, kind, 1));
  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = ir;
  const air = ctx.createBiquadFilter();
  air.type = "lowpass";
  air.frequency.value = TONE[kind];
  air.Q.value = -3;
  air.connect(convolver);
  convolver.connect(output);
  return air;
}

export function createShotSpace(ctx, output) {
  const bassCut = ctx.createBiquadFilter();
  bassCut.type = "highpass";
  bassCut.frequency.value = 86;
  bassCut.Q.value = -3;
  bassCut.connect(output);
  // Share the reverbs across shots. An outdoor tail can finish naturally
  // after crossing a threshold, without retuning a live delay line.
  const fields = Object.fromEntries(Object.keys(FIELDS).map(kind => [kind, field(ctx, bassCut, kind)]));
  const { room, yard } = fields;
  // Separate returns, on lines that stay: a set of RETURNS of them for one spot and heading. A shot
  // from somewhere else takes the next set, so that what is still on its way back is left alone.
  const sets = [];
  let current = null, turn = 0;
  function newSet() {
    const input = ctx.createGain();
    const lines = Array.from({ length: RETURNS }, () => {
      const delay = ctx.createDelay(.7), tone = ctx.createBiquadFilter(), level = ctx.createGain(), pan = ctx.createStereoPanner();
      tone.type = "lowpass";
      tone.Q.value = -3;
      level.gain.value = 0;
      input.connect(delay);
      delay.connect(tone);
      tone.connect(level);
      level.connect(pan);
      pan.connect(bassCut);
      return { delay, tone, level, pan };
    });
    return { input, lines, taps: [], until: -1 };
  }
  const same = (a, b) => a.length === b.length && a.every((tap, i) =>
    Math.abs(tap.delay - b[i].delay) < .006 && Math.abs(tap.pan - b[i].pan) < .16);
  function returns(taps, start) {
    if (current && same(current.taps, taps)) return current;
    if (sets.length < 4) sets.push(current = newSet());
    else current = sets[turn = (turn + 1) % sets.length];
    current.taps = taps;
    current.lines.forEach(({ delay, tone, level, pan }, i) => {
      const tap = taps[i];
      level.gain.setValueAtTime(tap ? tap.gain : 0, start);
      if (!tap) return;
      delay.delayTime.setValueAtTime(tap.delay, start);
      tone.frequency.setValueAtTime(tap.tone ?? 2220, start);
      pan.pan.setValueAtTime(tap.pan, start);
    });
    return current;
  }

  let previous = -Infinity;
  // `space`: what probeShotSpace found, with `depth` from probeShotDepth when there is one.
  function reflect(source, weapon, gain, space, start) {
    const send = ctx.createGain();
    const amount = SHOT_SEND[weapon] ?? .45;
    const burst = start - previous < .18;
    previous = start;
    send.gain.value = gain * amount * (burst ? .55 : 1) * (space.inside ? .72 : 1);
    source.connect(send);
    const { depth } = space, taps = (depth || space).taps;
    if (depth) {
      for (const [kind, share] of Object.entries(depth.mix)) {
        if (share < .03) continue;
        const part = ctx.createGain();
        part.gain.value = Math.sqrt(share);
        send.connect(part);
        part.connect(fields[kind]);
      }
    } else send.connect(space.inside ? room : yard);
    if (taps.length) send.connect(returns(taps, start).input);
  }

  // Other shooters already pass through distance attenuation and the world
  // reverb. Tap their panner quietly. Gate both sends on every voice reuse.
  function spatial(voice, weapon, inside, start) {
    if (weapon && !voice.echo) {
      voice.echo = [yard, room].map(field => {
        const send = ctx.createGain();
        send.gain.value = 0;
        voice.pan.connect(send);
        send.connect(field);
        return send.gain;
      });
    }
    if (!voice.echo) return;
    const level = (SHOT_SEND[weapon] ?? 0) * .39;
    voice.echo[0].setValueAtTime(inside ? 0 : level, start);
    voice.echo[1].setValueAtTime(inside ? level : 0, start);
  }
  return { reflect, spatial, fields };
}
