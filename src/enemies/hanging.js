// How the garrison waits in a hunt: hanging in the air, limp and perfectly still, whatever goes on
// below. A hit wakes one, and so does a hunter of either squad coming close; whoever wakes takes the
// ones around it along (BOUNTY.hanging has the numbers). It shrieks, jerks rigid, drops, and is an
// ordinary guard from the moment it lands.
//
// `body.pos` stays on the ground under it the whole time: that is where it will fight, where its
// loot falls and what the navigation knows. Only `body.hover` (metres) says how high it hangs; the
// rig (human-shells.js poseHanging), the hit volumes and whoever aims at it (drone.js, targeting.js)
// add it. All of this is plain state over a body, so it runs in Node; the host of a networked match
// decides who wakes and the other pages are told (match-link.js).
//
//   body.hang = null | { asleep, wait, t, v, by, seed, kind, limp, jolt, weight }
import { Vector3 } from "../vendor/three-r180.js";

const UP = new Vector3(0, 1, 0);
const probe = new Vector3(), eye = new Vector3();
const HEAD = 2.05; // metres from the soles to the top of the tallest of them, mast and all
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The same number on every page of a match for the same unit, without touching the match's dice.
export function hangSeed(id) {
  let hash = 0x811c9dc5;
  for (const char of String(id)) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

// How high it can hang here: what it would like, or as much as the ceiling (a deck, a pipe) leaves.
export function hangHeight(physics, pos, wanted, tune) {
  let top = Infinity;
  for (const [x, z] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
    probe.set(pos.x + x, pos.y + 1, pos.z + z);
    const hit = physics.raycast?.(probe, UP, wanted + HEAD + tune.headroom);
    if (hit) top = Math.min(top, hit.dist + 1);
  }
  return clamp(Math.min(wanted, top - HEAD - tune.headroom), 0.12, wanted);
}

export function hangUp(body, id, physics, tune) {
  const seed = hangSeed(id);
  const [least, most] = tune.height;
  // A Mini-Boss or the Boss hangs opened up, head thrown back; the others any way they were left.
  const kind = body.squadRole === "leader" ? 1 : [0, 2, 3][Math.floor(seed * 2999) % 3];
  body.hang = { asleep: true, wait: 0, t: 0, v: 0, by: null, seed, kind, limp: 1, jolt: 0, weight: 1, from: 0 };
  body.hover = body.human ? hangHeight(physics, body.pos, least + (most - least) * seed, tune) : 0;
  body.hang.from = body.hover;
  body.poseHanging?.();
}

export const asleep = (body) => Boolean(body?.alive && body.hang?.asleep);

// One of them, `wait` seconds from now. `by`: who it turns to (null on a page that is only told).
export function startle(body, by = null, wait = 0) {
  if (!asleep(body)) return false;
  Object.assign(body.hang, { asleep: false, by, wait, t: 0 });
  return true;
}

// ...and everyone still hanging around it, once: those woken this way do not wake others.
export function rouse(body, by, units, tune, rng) {
  if (!startle(body, by)) return 0;
  let count = 1;
  const [least, most] = tune.stagger;
  for (const unit of units) {
    if (!asleep(unit)) continue;
    const squad = body.squadId && unit.squadId === body.squadId;
    if (!squad && (Math.abs(unit.pos.y - body.pos.y) > tune.level || unit.pos.distanceToSquared(body.pos) > tune.spread ** 2)) continue;
    if (startle(unit, by, least + (most - least) * rng())) count++;
  }
  return count;
}

// The hunter that is close enough to wake it, or null. Behind a wall nobody is, short of arm's reach.
export function intruder(body, hunters, physics, tune) {
  const reach = body.squadId === "lair" ? tune.lair : tune.near;
  let found = null, best = reach ** 2;
  for (const other of hunters) {
    if (!other?.alive || other.absent || Math.abs(other.pos.y - body.pos.y) > tune.level) continue;
    const distance = other.pos.distanceToSquared(body.pos);
    if (distance >= best) continue;
    if (distance > tune.touch ** 2 || Math.abs(other.pos.y - body.pos.y) > 2) {
      eye.copy(other.eye || other.headPos || other.pos);
      if (!physics.lineOfSight(eye, body.eye || body.pos)) continue;
    }
    best = distance;
    found = other;
  }
  return found;
}

// Move a waking one on by `dt`. Returns what just happened: "wake" (it shrieks and goes rigid),
// "land" (its feet are down, it is a guard like any other; body.hang is gone), or null.
export function stepHanging(body, dt, tune) {
  const hang = body.hang;
  if (!hang || hang.asleep) return null;
  if (hang.wait > 0) {
    hang.wait -= dt;
    if (hang.wait > 0) return null;
  }
  const woke = hang.t === 0;
  hang.t += dt;
  hang.limp = 1 - smooth(0, 0.07, hang.t);
  hang.jolt = 1 - hang.limp;
  if (hang.t > tune.jolt) {
    hang.v += tune.gravity * dt;
    body.hover = Math.max(0, body.hover - hang.v * dt);
    // out of the spasm and into a crouch it can land in, over the last part of the drop
    hang.weight = hang.from > 0 ? smooth(0, 0.75, body.hover / hang.from) : 0;
    if (body.hover <= 0) {
      body.hang = null;
      return "land";
    }
  }
  return woke ? "wake" : null;
}
