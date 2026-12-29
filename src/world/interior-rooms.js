// The west district's rooms, for the sun (src/campus-weather/room-sun.js).
//
// The sun's live shadow map covers the yard around the arena (src/render/renderer.js); the workshops
// and the transport gallery stand outside it, so without help the low sun lights their walls straight
// through roof and facade. Each entry is a turned box: `at` its origin on the map (x, z), `along` its
// local x axis, x / z the extent in that frame, y the height. The frames are those of
// tools/map/west_works.py, link_works.py, ctrl_works.py and station_works.py. A box may reach into the walls and a little beyond:
// whatever lies in it gets the true shadow, so its edges need not be exact.
//
// `daylight` lights a room that has no lamps: `fill` lifts the soft light all through it, `openings` are
// its windows, doors and skylight in the room's own frame (`face` the side it is in, `at` where that side
// lies; u, v the extents along the other two axes in x, y, z order), `soft` fades an open-sided room out
// toward its edges. Tuned by eye; the shader is in src/campus-weather/room-sun.js.
const B09 = { at: [-42.61, 38.5], along: [0.9766, -0.2149] },
  B09B = { at: [-74, 83.2], along: [0.981, -0.197] },
  B08B = { at: [24.47, 27.82], along: [0.978, -0.2076] },
  HALL = { at: [-78.27, 37.66], along: [0.976, -0.217] },
  GALLERY = { at: [-25.77, 50.87], along: [0.9775, -0.211] },
  CTRL = { at: [30.09, -17.74], along: [0.9797, -0.2005] },
  WING = { at: [67.956, -10.995], along: [0.4959, -0.8684] },
  STATION = { at: [28, -73.5], along: [0.7431, -0.6691] };

// The research station's arms: x runs out from the hub. Under each lies the bay its stair comes up in.
const arm = (id, degrees) => {
  const a = (degrees * Math.PI) / 180,
    frame = { at: STATION.at, along: [Math.cos(a), Math.sin(a)] };
  return [
    { id: `station-${id}`, ...frame, x: [13.9, 46.4], z: [-4.8, 4.8], y: [10.75, 15.4],
      daylight: { fill: 4.8, openings: [
        { face: "north", at: -4.4, u: [20, 24.4], v: [12.15, 13.75], gain: 6 },
        { face: "south", at: 4.4, u: [37, 41.4], v: [12.15, 13.75], gain: 6 },
        { face: "west", at: 13.9, u: [11, 14.9], v: [-4.4, 4.4], gain: 2.5 },
      ] } },
    { id: `station-${id}-bay`, ...frame, x: [13.9, 20.5], z: [-4.2, 4.2], y: [6.4, 10.3],
      daylight: { fill: 3.8, openings: [{ face: "west", at: 13.9, u: [7, 10.2], v: [-3.9, 3.9], gain: 3 }] } },
    { id: `station-${id}-stair`, ...frame, x: [8.8, 20.7], z: [-1.75, 1.75], y: [0.3, 6.4],
      daylight: { fill: 3, openings: [{ face: "east", at: 20.7, u: [0.5, 4.3], v: [-1.7, 1.7], gain: 5 }] } },
  ];
};

export const INTERIOR_ROOMS = [
  { id: "hall", ...HALL, x: [0.15, 20.45], z: [0.15, 27.35], y: [0.3, 13.4] },
  { id: "b09b", ...B09B, x: [-0.4, 38.5], z: [0.15, 13.3], y: [0.3, 13.3] },
  { id: "b09b-front", ...B09B, x: [-0.4, 38.5], z: [-2.35, 0.15], y: [5, 13.3] },
  { id: "b09", ...B09, x: [0.1, 14.1], z: [0.1, 37.3], y: [8.2, 13.7] },
  { id: "b09-pods", ...B09, x: [-3, 16.6], z: [-3.1, 0.1], y: [8.2, 13.4] },
  { id: "gallery", ...GALLERY, x: [-0.6, 54.4], z: [-5.85, 5.85], y: [8.2, 15] },
  { id: "gallery-bays", ...GALLERY, x: [12.2, 33.8], z: [-9.2, 9.2], y: [8.2, 13.6] },
  { id: "ctrl-hall", ...CTRL, x: [-0.6, 18.8], z: [-0.4, 19.6], y: [5.6, 14.6],
    daylight: { fill: 2.6, openings: [
      { face: "south", at: 19.6, u: [-0.4, 13.6], v: [6.9, 11], gain: 5 },
      { face: "south", at: 19.6, u: [14.3, 16.9], v: [9.21, 11.6], gain: 5 },
      { face: "west", at: -0.6, u: [6.9, 11], v: [11.6, 19.4], gain: 5 },
      { face: "east", at: 18.8, u: [6.9, 11], v: [11.6, 19.2], gain: 5 },
      { face: "top", at: 14.6, u: [2.2, 10.4], v: [5.5, 8.3], gain: 6 },
    ] } },
  { id: "ctrl-gate", ...CTRL, x: [2.6, 22.4], z: [-15.3, -0.4], y: [5.2, 16.9],
    daylight: { fill: 2.1, openings: [
      { face: "north", at: -15.3, u: [2.6, 22.4], v: [5.3, 16.9], gain: 5 },
    ] } },
  { id: "ctrl-under", ...CTRL, x: [-25.5, 44], z: [-15.6, 19], y: [0.3, 5.52],
    daylight: { fill: 4, soft: 4 } },
  { id: "ctrl-wing", ...WING, x: [-6, 13.4], z: [-1.27, 1.27], y: [8.45, 11.15],
    daylight: { fill: 3, openings: [
      { face: "west", at: -6, u: [8.5, 11.1], v: [-1.2, 1.2], gain: 5 },
      { face: "east", at: 12, u: [8.5, 11.1], v: [-1.2, 1.2], gain: 5 },
    ] } },
  ...arm("north", 258),
  ...arm("east", 18),
  ...arm("south-west", 138),
  { id: "station-hall", ...STATION, x: [-14, 13.4], z: [-13.6, 13.6], y: [6.4, 16.9],
    daylight: { fill: 4, openings: [
      { face: "east", at: 12.9, u: [8.1, 15], v: [-3.2, 3.2], gain: 6 },
      { face: "north", at: -12.2, u: [-9.5, -3.6], v: [8.1, 15], gain: 6 },
      { face: "south", at: 12.2, u: [-9.5, -3.6], v: [8.1, 15], gain: 6 },
    ] } },
  { id: "b08b", ...B08B, x: [0, 7.6], z: [4, 25], y: [8.2, 13.3] },
];
