// What hangs at the muzzle. Every shot leaves a little; held down, a gun shoots into its own smoke
// and it thickens: two sheets thrown out of the sides of the brake, wider, slower to clear and denser
// with each round, and a thread off the hot barrel once the trigger is let go.
// State and arithmetic only: weapon.js gives the muzzle and the axes, effects.js draws the puffs.

// How much one shot adds, 1 being as thick as it gets. The rest is the time it takes: about a second
// and a half of holding the trigger down, whatever the rate of fire.
const PER_SHOT = { bully: 0.042, m77: 0.115, twin_tap: 0.1, b33: 0.12, magnum: 0.13, longshot: 0.42, wstr: 0.5, zeus: 0.36, lever: 0.16, revolver: 0.12 };
const TICK = 0.062;      // the fastest it puffs, s: eighteen shots a second need no more than this
const THREAD = 0.075;    // between puffs of the thread
const HOLD = 0.2;        // this long after a shot it still counts as firing

export function createMuzzleSmoke(random = Math.random) {
  let density = 0, since = Infinity, wait = 0, thread = 0, side = 1;
  const puff = (out, forward, up, size, life, alpha, rise) => ({ out, forward, up, size, life, alpha, rise });
  return {
    get density() { return density; },
    reset() { density = 0; since = Infinity; wait = thread = 0; },
    // One round leaves. Returns the puffs to draw: `out` to the side, `forward` and `up`, m/s.
    // ads: 0…1; over the sights it is thinner and goes wider, so that it never hides what is aimed at.
    shot(id, ads = 0) {
      density = Math.min(1, density + (PER_SHOT[id] ?? 0.1));
      since = 0;
      if (wait > 0) return [];
      wait = TICK;
      const d = density, thin = 1 - 0.55 * ads, wide = 1 + 0.5 * ads;
      const size = 0.2 + 0.72 * d, life = 0.6 + 1.5 * d, alpha = Math.min(1, 0.2 + 0.8 * d) * thin;
      side = -side;
      const puffs = [side, -side].map((s, i) => puff(
        s * wide * (0.5 + 0.75 * d) * (0.6 + random() * 0.8), 0.6 + random() * 1.3, 0.05 + 0.35 * random(),
        size * (i ? 0.85 : 1), life, alpha, 0.1 + 0.18 * d,
      ));
      // past the middle it also rolls up over the barrel
      if (d > 0.45) puffs.push(puff((random() - 0.5) * 0.7, 1.4 + random(), 0.45, size * 0.9, life * 0.8, alpha * 0.6 * (1 - ads), 0.55));
      return puffs;
    },
    update(dt, ads = 0) {
      since += dt;
      wait -= dt;
      const firing = since < HOLD;
      density = Math.max(0, density - dt * (firing ? 0.12 : 0.46));
      if (firing || density < 0.16) return [];
      thread -= dt;
      if (thread > 0) return [];
      thread = THREAD;
      return [puff((random() - 0.5) * 0.12, 0.25, 0.15, 0.16 + 0.24 * density, 1 + 0.9 * density, (0.3 + 0.5 * density) * (1 - 0.5 * ads), 0.6)];
    },
  };
}
