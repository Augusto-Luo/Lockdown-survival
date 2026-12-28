// The ropes in the bunker entrances. The stairs below each gate room are blocked (tools/map/
// shaft_works.py), so the way on is a rope down the chute: `top` is where a body stands in the gate
// room, `foot` in the chamber at the hall's level, `rope` the line itself (x, z). Taking hold of it
// puts the body at the other end; there is no climbing in between. The player does it with F
// (src/raid/raid.js), bots along their route: the nav graph has one edge from end to end
// (src/world/campus-nav.js), and `ropeStep` says which leg of a route is that edge.
// Pure data and arithmetic, safe to import from Node unit tests.
export const ROPES = [
  { id: "UG01", top: [-28.65, -5.6, 0.57], foot: [-28.9, -13.6, 1.25], rope: [-28.07, 3.01] },
  { id: "UG04", top: [-45.71, -5.6, -71.43], foot: [-45.96, -13.6, -70.75], rope: [-45.13, -68.99] },
  { id: "WG02", top: [-97.84, -2.72, -10.5], foot: [-98.47, -13.6, -11.01], rope: [-98.42, -12.98] },
  { id: "WG03", top: [-104.97, -2.72, -37.59], foot: [-105.6, -13.6, -38.1], rope: [-105.55, -40.07] },
];

// Seconds: the view goes dark, the body is moved, the view comes back. A bot is held as long.
// `range`: how far from the rope line it can be taken hold of.
export const ROPE = { out: 0.2, back: 0.35, range: 2.7 };
export const ROPE_SECONDS = ROPE.out + ROPE.back;

/** The end of a rope a body at `pos` can take hold of: { rope, end, to, yaw, distance } or null. */
export function ropeAt(pos, range = ROPE.range) {
  let best = null;
  for (const rope of ROPES) {
    const distance = Math.hypot(pos.x - rope.rope[0], pos.z - rope.rope[1]);
    if (distance > range || best && distance >= best.distance) continue;
    for (const [end, other] of [["top", "foot"], ["foot", "top"]]) {
      if (Math.abs(pos.y - rope[end][1]) > 1.2) continue;
      const to = rope[other];
      // step off facing away from the rope
      best = { rope, end, to, distance, yaw: Math.atan2(rope.rope[0] - to[0], rope.rope[1] - to[2]) };
    }
  }
  return best;
}

/** Whether the leg of a route from one point to the next goes along a rope: far down, hardly along. */
export function ropeStep(from, to) {
  return Math.abs(to.y - from.y) > 5 && Math.hypot(to.x - from.x, to.z - from.z) < 3;
}
