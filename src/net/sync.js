// The parts of match networking that are plain arithmetic: where a remote body is drawn between
// two reports of it, how ids are rewritten at the edge of a page, the numbers a match's seed
// turns into. No DOM, no scene: the link itself is src/net/match-link.js, these run in Node tests.

const TAU = Math.PI * 2;
export const round2 = (value) => Math.round(value * 100) / 100;
export const round3 = (value) => Math.round(value * 1000) / 1000;
// The short way round from one heading to another.
export const turnTo = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

// What a player's own state report carries besides where they are (one small integer).
export const FLAG = { crouch: 1, sprint: 2, downed: 4, dead: 8, interact: 16, reload: 32, aim: 64, shield: 128, armored: 256 };
export const packFlags = (state) => Object.keys(FLAG).reduce((bits, key) => (state[key] ? bits | FLAG[key] : bits), 0);

// A remote body's recent past, and where to draw it now.
//
// Reports arrive late and unevenly. Each one says when it was made on the sender's clock; the
// track learns how far that clock is from ours (the smallest gap it has seen is the truest: a
// report can be held up, never hurried) and lays the reports out on our time by that. The body is
// then drawn `delay` seconds in the past, between the two reports on either side of that moment,
// so it moves smoothly at the sender's pace however the network bunched the packets. When the
// reports run out it stays at the last one: a guess at where it went would have to be taken back.
//
//   track.push(sentAt, receivedAt, { x, y, z, yaw, pitch?, flags? })     times in seconds
//   track.sample(now, out) -> out | null      out: { x, y, z, yaw, pitch, flags, age }
//
// `snap`: two reports further apart than this many metres are a teleport (a respawn, a ladder top),
// not a sprint, and are not blended.
export function createTrack({ delay = 0.1, keep = 16, snap = 8, drift = 0.02 } = {}) {
  const samples = [];
  let offset = Infinity; // ours minus theirs, for the report that travelled fastest
  let lastPush = -Infinity;
  return {
    delay,
    get size() { return samples.length; },
    get latest() { return samples.at(-1) || null; },
    clear() {
      samples.length = 0;
      offset = Infinity;
    },
    push(sentAt, receivedAt, state) {
      // The estimate may creep up (their clock runs a little slow, or the fast path is gone) but
      // any quicker report pulls it straight back down.
      const creep = Number.isFinite(lastPush) ? drift * Math.max(0, receivedAt - lastPush) : 0;
      offset = Math.min(offset + creep, receivedAt - sentAt);
      lastPush = receivedAt;
      const t = sentAt + offset;
      if (samples.length && t <= samples.at(-1).t) return; // out of order or repeated: the newer one stands
      samples.push({ t, x: state.x, y: state.y, z: state.z, yaw: state.yaw || 0, pitch: state.pitch || 0, flags: state.flags || 0 });
      if (samples.length > keep) samples.shift();
    },
    sample(now, out = {}) {
      if (!samples.length) return null;
      const at = now - delay;
      let next = samples.length - 1;
      while (next > 0 && samples[next - 1].t > at) next--;
      const b = samples[next], a = next > 0 ? samples[next - 1] : b;
      const span = b.t - a.t;
      const far = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > snap;
      const k = span > 1e-6 && !far ? Math.max(0, Math.min(1, (at - a.t) / span)) : at >= b.t || far ? 1 : 0;
      out.x = a.x + (b.x - a.x) * k;
      out.y = a.y + (b.y - a.y) * k;
      out.z = a.z + (b.z - a.z) * k;
      out.yaw = turnTo(a.yaw, b.yaw, k);
      out.pitch = a.pitch + (b.pitch - a.pitch) * k;
      out.flags = (k < 0.5 ? a : b).flags;
      out.age = Math.max(0, at - samples.at(-1).t); // how long since the newest report's moment
      return out;
    },
  };
}

// Every page calls its own human "player"; on the wire a seat has one name for everybody
// ("alpha-2"). Ids are rewritten on the way out and on the way in, wherever they sit in a message:
// as a value, in a list, in a nested payload.
export function swapIds(value, from, to) {
  if (value === from) return to;
  if (Array.isArray(value)) return value.map((entry) => swapIds(entry, from, to));
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) out[key] = swapIds(value[key], from, to);
    return out;
  }
  return value;
}

// FNV-1a over a string: small, stable, the same in every browser.
export function hashText(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
// A seed of its own for one thing in a match (a crate, a body's pockets), so every page that
// opens it finds the same contents whatever else it has opened before.
export const subSeed = (seed, key) => (hashText(`${seed >>> 0}:${key}`) || 1) >>> 0;
// 3v3 对抗: the seed a round's insertions are drawn from, the same on every page whatever each
// has drawn from its own streams since the match began.
export const roundSeed = (seed, round) => subSeed(seed ?? 0, `round:${round}`);

// What two pages must have dealt alike from one seed, in a few characters: the sites and who is
// standing where. A host puts it in its hello; a guest that dealt something else says so loudly.
export function matchDigest(sites, ids) {
  const at = (pos) => `${Math.round(pos.x)},${Math.round(pos.z)}`;
  const text = [
    ...sites.elites.map((site) => `${site.id}@${at(site.pos)}:${site.perk}:${site.key ? 1 : 0}`),
    `lair@${at(sites.lair.pos)}`,
    ...sites.extractions.map((point) => `${point.id}@${at(point.pos)}`),
    ...ids,
  ].join("|");
  return hashText(text).toString(36);
}

// A seat's one name for every page, and the note a page that drops out of a match sends its host
// (also from the front, which has no link of its own when the world never arrived).
export const seatId = (team, index) => `${team}-${index + 1}`;
export const quitNote = (match) => [match, "x"];
