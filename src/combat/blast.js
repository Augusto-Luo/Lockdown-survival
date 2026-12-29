// What a grenade does by distance: how much of its damage arrives, and what it leaves behind in whoever
// it reaches. For a few seconds the body trembles, moves slower, shoots wider and hears less; how badly
// and how long both fall off towards the edge (BOUNTY.throwables). Plain state on the body:
//   body.daze = null | { strength, seconds, until }
// on the same clock as `blindUntil` (context.time.t), so every page of a match works it out for itself.
const unit = (u) => Math.max(0, Math.min(1, u));

// 1 at the grenade, 0 at the edge. `falloff` 1 is a straight line; more of it thins out the outer part.
export const blastShare = (distance, radius, falloff = 1) => unit(1 - distance / radius) ** falloff;

// grenade: { radius, daze: { seconds: [least, most], strength: [least, most] } }
export function dazeFrom(grenade, distance) {
  if (!grenade.daze || distance >= grenade.radius) return null;
  const near = blastShare(distance, grenade.radius);
  const between = ([least, most]) => least + (most - least) * near;
  return { strength: between(grenade.daze.strength), seconds: between(grenade.daze.seconds) };
}

// How dazed a body is right now, 0..1: all of it at first, wearing off over the last part.
export function dazed(body, now) {
  const daze = body?.daze;
  if (!daze || now >= daze.until || body.alive === false) return 0;
  return daze.strength * unit((daze.until - now) / (daze.seconds * 0.6));
}

// A second one on top never makes it better.
export function daze(body, now, dose) {
  if (!dose) return false;
  const left = dazed(body, now), until = Math.max(now + dose.seconds, left ? body.daze.until : 0);
  body.daze = { strength: Math.max(dose.strength, left), seconds: until - now, until };
  return true;
}

// What is left of a dazed body's pace and hearing. tune: BOUNTY.throwables.daze.
export const paceLeft = (level, tune) => 1 - (tune?.slow || 0) * level;
export const hearingLeft = (level, tune) => 1 - (tune?.deaf || 0) * level;
