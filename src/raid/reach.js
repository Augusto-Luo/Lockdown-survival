// What the hand can get at from here, and which of it F means: the thing being looked at, among
// what is close enough, on this side of it and in plain sight. Pure arithmetic apart from the ray
// it is handed; safe to import from Node unit tests.
//
// A target is anything with a place to lay a hand on:
//   { key, mark: { x, y, z }, out: [x, z] | null, reach: metres | undefined }
// `mark` is that place, `out` the side it is worked from (a drawer is not opened through the wall
// behind it), `reach` its own arm's length instead of REACH.range.
export const REACH = { range: 2.2, below: 0.7, above: 2.4, shown: 7.5, full: 5.5, recheck: 0.15 };

/** Metres over the ground from `pos` to the mark, or Infinity when it is behind, above or below. */
export function reachOf(target, pos) {
  const { mark, out } = target, dx = pos.x - mark.x, dz = pos.z - mark.z;
  if (mark.y < pos.y - REACH.below || mark.y > pos.y + REACH.above) return Infinity;
  if (out && dx * out[0] + dz * out[1] < -0.15) return Infinity;
  return Math.hypot(dx, dz);
}

/** How little a target is what the eye rests on: the angle off the view plus a little for distance. */
export function aimScore(target, eye, dir) {
  const x = target.mark.x - eye.x, y = target.mark.y - eye.y, z = target.mark.z - eye.z;
  const length = Math.hypot(x, y, z) || 1e-6;
  const cos = Math.max(-1, Math.min(1, (x * dir.x + y * dir.y + z * dir.z) / length));
  return Math.acos(cos) + length * 0.2;
}

/** The one of `targets` F means, or null. visible(target): whether nothing stands in between. */
export function pickTarget(targets, { pos, eye, dir, visible = () => true }) {
  let best = null, bestScore = Infinity;
  for (const target of targets) {
    if (reachOf(target, pos) > (target.reach ?? REACH.range)) continue;
    const score = aimScore(target, eye, dir);
    if (score < bestScore && visible(target)) {
      best = target;
      bestScore = score;
    }
  }
  return best;
}

/** Remembers for a moment whether each target is in plain sight, so a ray is cast now and then only. */
export function createSight(clear, now) {
  const seen = new Map(), at = { x: 0, y: 0, z: 0 };
  return {
    visible(target, eye) {
      let entry = seen.get(target.key);
      if (!entry) seen.set(target.key, (entry = { until: -1, yes: false }));
      if (now() < entry.until) return entry.yes;
      const { mark, out } = target;
      // just off the surface, towards whoever is to work it
      at.x = mark.x + (out ? out[0] * 0.18 : 0);
      at.y = mark.y + (out ? 0 : 0.12);
      at.z = mark.z + (out ? out[1] * 0.18 : 0);
      entry.yes = clear(eye, at);
      entry.until = now() + REACH.recheck;
      return entry.yes;
    },
    clear: () => seen.clear(),
  };
}
