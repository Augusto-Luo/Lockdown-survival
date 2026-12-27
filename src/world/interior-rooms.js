// The west district's rooms, for the sun (src/campus-weather/room-sun.js).
//
// The sun's live shadow map covers the yard around the arena (src/render/renderer.js); the workshops
// and the transport gallery stand outside it, so without help the low sun lights their walls straight
// through roof and facade. Each entry is a turned box: `at` its origin on the map (x, z), `along` its
// local x axis, x / z the extent in that frame, y the height. The frames are those of
// tools/map/west_works.py and link_works.py. A box may reach into the walls and a little beyond:
// whatever lies in it gets the true shadow, so its edges need not be exact.
const B09 = { at: [-42.61, 38.5], along: [0.9766, -0.2149] },
  B09B = { at: [-74, 83.2], along: [0.981, -0.197] },
  B08B = { at: [24.47, 27.82], along: [0.978, -0.2076] },
  HALL = { at: [-78.27, 37.66], along: [0.976, -0.217] },
  GALLERY = { at: [-25.77, 50.87], along: [0.9775, -0.211] };

export const INTERIOR_ROOMS = [
  { id: "hall", ...HALL, x: [0.15, 20.45], z: [0.15, 27.35], y: [0.3, 13.4] },
  { id: "b09b", ...B09B, x: [-0.4, 38.5], z: [0.15, 13.3], y: [0.3, 13.3] },
  { id: "b09b-front", ...B09B, x: [-0.4, 38.5], z: [-2.35, 0.15], y: [5, 13.3] },
  { id: "b09", ...B09, x: [0.1, 14.1], z: [0.1, 37.3], y: [8.2, 13.7] },
  { id: "b09-pods", ...B09, x: [-3, 16.6], z: [-3.1, 0.1], y: [8.2, 13.4] },
  { id: "gallery", ...GALLERY, x: [-0.6, 54.4], z: [-5.85, 5.85], y: [8.2, 15] },
  { id: "gallery-bays", ...GALLERY, x: [12.2, 33.8], z: [-9.2, 9.2], y: [8.2, 13.6] },
  { id: "b08b", ...B08B, x: [0, 7.6], z: [4, 25], y: [8.2, 13.3] },
];
