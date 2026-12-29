// The research station's inside (tools/map/station_works.py) as boxes and openings. It has no power:
// no lamp burns in it, and the arms have no windows. Pure data and maths, safe in Node unit tests.
//
// A frame is a point on the map and a bearing: x runs out from the station's axis, z to its right.
// Three arms, the hub between them (three more frames, half way), and under each arm's root a stair
// that comes up from a gate in the open.
const AXIS = [28, -73.5];
const ARMS = [["north", 258], ["east", 18], ["south-west", 138]];
export const STATION_FLOOR = 6.7;
const CEILING = 11.1;

function frame(degrees) {
  const a = (degrees * Math.PI) / 180;
  return { at: AXIS, along: [Math.cos(a), Math.sin(a)] };
}

// Boxes in those frames. They reach a hand's breadth into the walls, never through them; together they
// are all of the inside. `open`: metres over which a stair gives way to the daylight at its gate.
export const STATION_ROOMS = ARMS.flatMap(([name, degrees]) => [
  { id: `${name}-arm`, zone: name, kind: "arm", ...frame(degrees), x: [0, 46.5], z: [-5.75, 5.75], y: [STATION_FLOOR - 0.32, CEILING + 0.32] },
  { id: `${name}-window`, zone: "hub", kind: "hub", ...frame(degrees + 60), x: [0, 8.5], z: [-3.7, 3.7], y: [STATION_FLOOR - 0.32, CEILING + 0.32] },
  { id: `${name}-stair`, zone: name, kind: "stair", ...frame(degrees), x: [7.4, 19.7], z: [-1.85, 1.85], y: [0.1, STATION_FLOOR], open: 4 },
]);
const GATE = 18.4; // the plane of the gates; what stands before it is the yard's
const MOUTH = 7.05; // from here out an arm is an arm, and before it the hub
// The rooms with the gates shut: no stair gives way to anything.
export const STATION_SHUT_ROOMS = STATION_ROOMS.map((room) => (room.kind === "stair" ? { ...room, open: 0.25 } : room));
// Beyond the hub and above the stairs no opening faces the sky.
export const STATION_WINDOWLESS = { at: AXIS, from: 8.4, above: STATION_FLOOR - 0.4 };

export function toFrame({ at, along }, x, z) {
  const dx = x - at[0], dz = z - at[1];
  return [dx * along[0] + dz * along[1], dz * along[0] - dx * along[1]];
}

export function fromFrame({ at, along }, u, v) {
  return [at[0] + along[0] * u - along[1] * v, at[1] + along[1] * u + along[0] * v];
}

// { room, zone, kind, u, v } of the place, or null outside the station. slack: metres past the walls.
export function stationRoomAt(x, y, z, slack = 0) {
  if (y < -1 || y > CEILING + 2 || Math.hypot(x - AXIS[0], z - AXIS[1]) > 49) return null;
  for (const room of STATION_ROOMS) {
    if (y < room.y[0] - slack || y > room.y[1] + slack) continue;
    const [u, v] = toFrame(room, x, z);
    if (u < room.x[0] - slack || u > room.x[1] + slack || v < room.z[0] - slack || v > room.z[1] + slack) continue;
    const hub = room.kind === "arm" && u < MOUTH;
    return { room, zone: hub ? "hub" : room.zone, kind: hub ? "hub" : room.kind, u, v };
  }
  return null;
}

// The part of the station a surface belongs to by where its middle lies, or null.
export function stationZoneAt(x, y, z) {
  const place = stationRoomAt(x, y, z);
  return place && !(place.kind === "stair" && place.u > GATE) ? place.zone : null;
}

// The arms as frames of their own, and the three gates at the foot of their stairs: where a shutter stands
// when a match is fought inside and nowhere else (3v3 对抗, src/raid/skirmish-arena.js). `a` / `b`: the
// opening's two sides on the map, `inside` a place on the stair just behind it.
export const STATION_ARMS = STATION_ROOMS.filter(({ kind }) => kind === "arm");
export const STATION_GATES = ARMS.map(([name, degrees]) => {
  const arm = frame(degrees);
  return { id: `${name}-gate`, a: fromFrame(arm, GATE, -1.72), b: fromFrame(arm, GATE, 1.72), minY: 0.2, maxY: 3.25, inside: fromFrame(arm, GATE - 1.4, 0) };
});
// Inside with the gates shut: every room, and the stairs down to the shutters.
export function withinStation(x, y, z, slack = 0) {
  const place = stationRoomAt(x, y, z, slack);
  return Boolean(place) && !(place.kind === "stair" && place.u > GATE - 0.2);
}

// How far the light of day is gone where an eye is, 0..1: all of it in the station, coming on up a stair.
export function gloomAt(x, y, z) {
  const place = stationRoomAt(x, y, z);
  if (!place) return 0;
  return place.kind === "stair" ? Math.max(0, Math.min(1, (place.room.x[1] - 1.5 - place.u) / 5)) : 1;
}

// The ways a line of sight has between inside and outside: the hub's windows and the stairs' gates. Four
// corners each, in the middle of the wall; `out` points away from the station. `through`: from above the
// floor a gate is seen only by way of its stairwell, a hole in the floor. `foot`: where the ground of the
// yard begins, a little inside the gate; it is drawn with the yard.
const wall = (space, u, [v0, v1], [y0, y1]) =>
  [[v0, y0], [v1, y0], [v1, y1], [v0, y1]].map(([v, y]) => {
    const [x, z] = fromFrame(space, u, v);
    return [x, y, z];
  });
export const STATION_PORTALS = ARMS.flatMap(([name, degrees]) => {
  const side = frame(degrees + 60), arm = frame(degrees);
  return [
    { id: `${name}-window`, corners: wall(side, 8.55, [-2.3, 2.3], [7.6, 10.4]), out: [side.along[0], 0, side.along[1]] },
    { id: `${name}-gate`, corners: wall(arm, GATE, [-1.65, 1.65], [0.2, 3.1]), out: [arm.along[0], 0, arm.along[1]],
      foot: wall(arm, 16.8, [-1.65, 1.65], [0.2, 0.6]),
      through: { frame: arm, x: [7.5, 13], z: [-1.7, 1.7], y: STATION_FLOOR } },
  ];
});

// The mast stands in the middle of the hub, from floor to ceiling: does it hide all of an opening? True
// when every corner's line passes through it (it is convex, so then the whole of the opening is behind).
const MAST = { frame: frame(ARMS[0][1]), x: 2.6, z: 2.6 };
export function behindMast(eye, corners) {
  const [eu, ev] = toFrame(MAST.frame, eye.x, eye.z);
  return corners.every(([x, , z]) => {
    const [cu, cv] = toFrame(MAST.frame, x, z);
    let from = 0, to = 1;
    for (const [e, d, half] of [[eu, cu - eu, MAST.x], [ev, cv - ev, MAST.z]]) {
      if (Math.abs(d) < 1e-9) {
        if (Math.abs(e) > half) return false;
        continue;
      }
      const a = (-half - e) / d, b = (half - e) / d;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    return from < to;
  });
}

// Black sheets inside the walls, for the hair's breadth where the plates of floor, wall and ceiling do not
// quite meet: there is next to no light in there, and the sky behind would draw the seam. Four corners each;
// they run on below the floor and above the ceiling, and leave the hub's windows free.
export const STATION_SHEETS = ARMS.flatMap(([, degrees]) => {
  const arm = frame(degrees), side = frame(degrees + 60), y = [5.86, 12.1];
  const along = (v) => [[MOUTH, y[0]], [46.4, y[0]], [46.4, y[1]], [MOUTH, y[1]]].map(([u, h]) => {
    const [x, z] = fromFrame(arm, u, v);
    return [x, h, z];
  });
  return [along(-5.46), along(5.46), wall(arm, 46.26, [-5.6, 5.6], y), wall(side, 8.4, [-3.6, 3.6], [y[0], 7.3]), wall(side, 8.4, [-3.6, 3.6], [10.7, y[1]])];
});

// And behind the foot of every wall a black ledge that is seen from below only: by the mirror in the floor,
// whose picture ends at the foot of a wall and is read a pixel further.
const flat = (space, [u0, u1], [v0, v1]) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => {
  const [x, z] = fromFrame(space, u, v);
  return [x, STATION_FLOOR + 0.006, z];
});
export const STATION_LEDGES = [flat(MAST.frame, [-MAST.x, MAST.x], [-MAST.z, MAST.z]), ...ARMS.flatMap(([, degrees]) => {
  const arm = frame(degrees), side = frame(degrees + 60);
  return [flat(arm, [7.5, 49], [-8.4, -5.42]), flat(arm, [7.5, 49], [5.42, 8.4]), flat(arm, [46.22, 49], [-5.42, 5.42]), flat(side, [8.42, 11.4], [-3.7, 3.7])];
})];

// A gate's corners seen from an eye above the floor: does any line between them come through the well?
export function throughWell({ frame: space, x, z, y }, eye, corners) {
  if (eye.y <= y) return true;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  const [eu, ev] = toFrame(space, eye.x, eye.z);
  for (const [cx, cy, cz] of corners) {
    const t = (eye.y - y) / (eye.y - cy), [cu, cv] = toFrame(space, cx, cz), u = eu + (cu - eu) * t, v = ev + (cv - ev) * t;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  return u1 > x[0] && u0 < x[1] && v1 > z[0] && v0 < z[1];
}
