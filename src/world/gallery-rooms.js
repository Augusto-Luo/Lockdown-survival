// The transit gallery (C1, tools/map/link_works.py) as the ground of a match (3v3 对抗): the corridor on
// the second floor that joins B09 in the west to B08b in the east, with a bay on either side, and at each
// end the room a squad starts in. The east room goes on through its slanted opening onto the terrace.
// Pure data and maths, safe in Node unit tests.
//
// Three frames as in station-rooms.js: a point on the map and a bearing, x along it, z to its right.
import { fromFrame, toFrame } from "./station-rooms.js";

export const GALLERY_FLOOR = 8.5;
const LANE = { at: [-25.77, 50.87], along: [0.9775, -0.211] }; // x 0 at the west mouth, 53.9 at the east one
const WEST = { at: [-42.61, 38.5], along: [0.9766, -0.2149] };
const EAST = { at: [24.47, 27.82], along: [0.978, -0.2076] };
const TOP = 15.2;

// The floor, corner by corner: the west room, the corridor's north side with its bay, the east room, its
// terrace, and back along the south side.
const OUTLINE = [
  [WEST, [[0.7, 36.9], [0.7, 0.3], [13.3, 0.3]]],
  [LANE, [[0, -5.7], [12.2, -5.7], [12.2, -9.2], [30.8, -9.2], [30.8, -5.7], [53.9, -5.7]]],
  [EAST, [[0.3, 4.6], [7.2, 4.6], [7.2, 17.2], [7.9, 17.9], [7.9, 21.4], [0.55, 28.95], [-1.9, 29.6], [-1.9, 24.1], [0.3, 24.1]]],
  [LANE, [[53.9, 5.7], [33.8, 5.7], [33.8, 9.2], [15.2, 9.2], [15.2, 5.7], [0, 5.7]]],
  [WEST, [[13.3, 36.9]]],
];
const point = (frame, [x, z]) => fromFrame(frame, x, z);
export const GALLERY_RING = OUTLINE.flatMap(([frame, corners]) => corners.map((corner) => {
  const [x, z] = point(frame, corner);
  return { x, z };
}));

// Doors that stay shut for the match: the west room's two onto the walkways outside, the corridor's north
// and south ones.
const door = (id, frame, a, b, maxY) => ({ id, a: point(frame, a), b: point(frame, b), minY: GALLERY_FLOOR, maxY });
export const GALLERY_GATES = [
  door("west-walk", WEST, [0.6, 0.45], [0.6, 3.25], 11.15),
  door("west-bridge", WEST, [0.6, 28.15], [0.6, 30.8], 11.15),
  door("north-door", LANE, [0.18, -5.85], [2.15, -5.85], 11.3),
  door("south-door", LANE, [38, 5.8], [42, 5.8], 11.4),
];

// Where somebody could step or jump off the terrace: all along its rail, at the scaffold that leaves
// it and at the walkway to the stairs. Nothing to see there; bodies stop, shots do not.
const RAIL = [[7.1, 16.8], [7.9, 17.7], [7.9, 21.4], [0.55, 28.95], [-1.9, 29.6], [-1.9, 24.3], [0.7, 24.3]].map((corner) => point(EAST, corner));
export const GALLERY_AIR = RAIL.slice(1).map((b, i) => ({ a: RAIL[i], b, minY: GALLERY_FLOOR - 1, maxY: GALLERY_FLOOR + 9 }));

// The two mouths of the corridor. Whoever starts behind one walks out through it and does not come back in;
// nothing is seen or shot through it from either side. `out`: the way into the corridor.
const MOUTHS = [0.25, 53.65];
const curtain = (id, x, way) => ({
  id, a: point(LANE, [x, -5.45]), b: point(LANE, [x, 5.45]), minY: GALLERY_FLOOR - 0.1, maxY: 12.95, out: [LANE.along[0] * way, LANE.along[1] * way],
});
export const GALLERY_CURTAINS = [curtain("west", MOUTHS[0], 1), curtain("east", MOUTHS[1], -1)];

// The terrace lies in view of the corridor's south windows: its two sides that face them are screened the
// same way. Nobody walks through these. `out`: the way they look, `end`: whose room they belong to.
const screen = (id, a, b, out) => ({ id, end: 1, a: point(EAST, a), b: point(EAST, b), minY: GALLERY_FLOOR - 0.1, maxY: 12.95, out });
export const GALLERY_SCREENS = [
  screen("terrace-west", [-1.9, 29.6], [-1.9, 24.3], [-EAST.along[0], -EAST.along[1]]),
  screen("terrace-north", [-1.9, 24.3], [0.7, 24.3], [EAST.along[1], -EAST.along[0]]),
];

// What each end is made of: two places to start at or come back to (the nearest spot to each that takes a
// squad), and the bare pieces of wall beside the mouth that carry arrows: from, to, both on the wall.
export const GALLERY_ENDS = [
  { id: "west", places: [[5.2, 8], [8.4, 26.5]].map((spot) => point(WEST, spot)),
    arrows: [[[13.25, 7], [13.25, 9.2]], [[13.25, 25.4], [13.25, 22.4]]].map((pair) => pair.map((spot) => point(WEST, spot))), facing: [-WEST.along[0], -WEST.along[1]] },
  { id: "east", places: [[4.6, 21.8], [4.9, 8.2]].map((spot) => point(EAST, spot)),
    arrows: [[[0.36, 21.6], [0.36, 18.6]]].map((pair) => pair.map((spot) => point(EAST, spot))), facing: [EAST.along[0], EAST.along[1]] },
];

// Places in the corridor worth a look: the middle, both halves, both bays.
export const GALLERY_POINTS = [[27, 0], [44, -1.5], [10, 1.5], [21.5, -6.8], [24.5, 7], [35.5, 2]].map((spot) => point(LANE, spot));

// A place in the corridor's own frame: metres from the west mouth, metres to the right of its middle.
export const galleryFrame = (x, z) => toFrame(LANE, x, z);
// Whether a place lies behind the west (0) or the east (1) curtain, else -1: the corridor. The terrace
// reaches back beside the corridor's end, past its south wall.
export function galleryEnd(x, z) {
  const [along, across] = galleryFrame(x, z);
  return along < MOUTHS[0] ? 0 : along > MOUTHS[1] || across > 9.6 ? 1 : -1;
}

export function withinGallery(x, y, z) {
  if (y < GALLERY_FLOOR - 0.6 || y > TOP) return false;
  let inside = false;
  for (let i = 0, j = GALLERY_RING.length - 1; i < GALLERY_RING.length; j = i++) {
    const a = GALLERY_RING[i], b = GALLERY_RING[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
// On foot from one place to another: never back in through a curtain.
export function galleryLetsThrough(from, to) {
  const end = galleryEnd(to.x, to.z);
  return end < 0 || end === galleryEnd(from.x, from.z);
}
