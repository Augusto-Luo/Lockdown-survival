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

// Independent stereo scattering with a few distinct groups of reflections.
// The late field models distant buildings beyond the immediate ray hits.
// Scale the noise by sample rate to keep impulse energy stable across devices.
export function shotImpulse(sr, inside, channel) {
  const random = ao(871 + channel);
  const out = new Float32Array(Math.ceil(sr * (inside ? .94 : 2.1)));
  const groups = inside
    ? [[.026, .61, .046], [.064, .44, .088], [.114, .32, .154]]
    : [[.129, .39, .081], [.248, .51, .113], [.437, .32, .158], [.69, .21, .28]];
  for (const [time, level, decay] of groups) {
    const start = Math.floor(sr * (time + random() * (inside ? .009 : .034)));
    const falloff = Math.exp(-1 / (sr * decay));
    let gain = level * Math.sqrt(6 / (sr * decay));
    for (let i = start; i < out.length; i++) {
      out[i] += (random() - .5) * gain;
      gain *= falloff;
    }
  }
  return out;
}

function field(ctx, output, inside) {
  const sr = ctx.sampleRate;
  const left = shotImpulse(sr, inside, 0);
  const ir = ctx.createBuffer(2, left.length, sr);
  ir.getChannelData(0).set(left);
  ir.getChannelData(1).set(shotImpulse(sr, inside, 1));
  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = ir;
  const air = ctx.createBiquadFilter();
  air.type = "lowpass";
  air.frequency.value = inside ? 3250 : 1860;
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
  // Share both reverbs across shots. An outdoor tail can finish naturally
  // after crossing a threshold, without retuning a live delay line.
  const room = field(ctx, bassCut, true);
  const yard = field(ctx, bassCut, false);
  const wall = ctx.createBiquadFilter();
  wall.type = "lowpass";
  wall.frequency.value = 2220;
  wall.Q.value = -3;
  wall.connect(bassCut);
  let previous = -Infinity;
  function reflect(source, weapon, gain, space, start) {
    const send = ctx.createGain();
    const amount = SHOT_SEND[weapon] ?? .45;
    const burst = start - previous < .18;
    previous = start;
    send.gain.value = gain * amount * (burst ? .55 : 1) * (space.inside ? .72 : 1);
    source.connect(send);
    send.connect(space.inside ? room : yard);
    for (const tap of space.taps) {
      const delay = ctx.createDelay(.5);
      delay.delayTime.value = tap.delay;
      const level = ctx.createGain();
      level.gain.value = tap.gain;
      const pan = ctx.createStereoPanner();
      pan.pan.value = tap.pan;
      send.connect(delay);
      delay.connect(level);
      level.connect(pan);
      pan.connect(wall);
    }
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
  return { reflect, spatial };
}
