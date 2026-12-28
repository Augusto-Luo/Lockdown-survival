// The insides of the buildings, as far as a hunt puts something there: rooms a Mini-Boss squad hangs
// in and walls an echo post is bolted to. Both lists were measured on the baked collision and nav
// mesh and are fixed; a match draws from them (src/match/sites.js). Every room has a roof over it,
// ground for a squad to stand well apart on and little of it in view from the streets. Every wall
// is flat and bare for a metre above the box, with free floor in front of it.
// tests/indoor-spots.test.mjs checks all of that against the map as it is now.
import { Vector3 } from "../vendor/three-r180.js";

// [where, x, y, z] of the middle of the floor the squad hangs over.
const ROOMS = [
  ["W1", -60, 0.46, -37.5],
  ["C1", 5.25, 8.5, 42.75],
  ["C1", -7.5, 8.5, 42.75],
  ["S1", -92.25, 0.46, 48],
  ["S1", -79.5, 0.46, 80.25],
  ["S1", -39.75, 0.48, 82.5],
  ["S1", -60, 0.48, 50.25],
  ["S1", -60, 0.48, 87.75],
  ["S1", -17.25, 8.5, 48],
  ["S1", -30, 8.5, 67.5],
  ["S1", -37.5, 8.5, 40.5],
  ["E1", 27.75, 0.46, -24.75],
  ["E1", 63, 0.46, -30],
  ["E1", 52.5, 0.46, -12],
  ["E1", 45, 5.32, -24.75],
  ["E1", 40.5, 5.8, -2.25],
  ["E2", 63, 0.46, 50.25],
  ["E2", 40.5, 0.46, 27.75],
  ["E2", 27.75, 8.5, 37.5],
  ["E3", 108, 3.8, 12.75],
  ["E3", 105, 3.8, -42],
];

// The paint those walls have on, read off the drawn map: a box has been painted over with its wall.
const COATS = {
  ink: [0.02, 0.022, 0.028],
  dark: [0.027, 0.033, 0.042],
  white: [0.4, 0.41, 0.4], // only ever in the shade: half of what it is in the light
  grey: [0.218, 0.237, 0.262],
  slate: [0.033, 0.041, 0.053],
  acid: [0.635, 0.804, 0.009],
  maroon: [0.171, 0.007, 0.018],
  red: [0.527, 0.009, 0.028],
  pitch: [0.013, 0.016, 0.021],
  bright: [0.853, 0.87, 0.887],
  orange: [0.958, 0.178, 0.013],
};

// [where, x, y, z, nx, nz, floor, coat]: the middle of the box on the wall, the way the wall faces,
// the height of the floor in front of it and the paint of the wall.
const WALLS = [
  ["N1", -27.871, 1.91, -168.758, 0.249, 0.969, 0.46, "ink"],
  ["W1", -52.736, 1.91, -41.38, 0, 1, 0.46, "orange"],
  ["W1", -56.22, 1.91, -30, -1, 0, 0.46, "dark"],
  ["C1", 2.649, 9.95, 37.5, -0.977, 0.211, 8.5, "white"],
  ["C1", -10.343, 9.95, 53.32, -0.211, -0.977, 8.5, "pitch"],
  ["S1", -31.539, 1.91, 35.652, -0.215, -0.977, 0.46, "grey"],
  ["S1", -92.25, 1.91, 58.689, -0.196, -0.981, 0.46, "slate"],
  ["S1", -77.25, 1.91, 89.034, 0.196, 0.981, 0.46, "acid"],
  ["S1", -44.671, 1.93, 90.57, -0.197, -0.98, 0.48, "white"],
  ["S1", -65.079, 1.93, 35.25, -0.976, 0.217, 0.48, "ink"],
  ["S1", -68.962, 5.95, 62.942, -0.217, -0.976, 4.5, "white"],
  ["S1", -22.662, 9.95, 67.5, -0.977, 0.215, 8.5, "white"],
  ["S1", -50.747, 9.95, 76.389, 0.197, 0.98, 8.5, "white"],
  ["S1", -44.749, 9.95, 42.087, 0.977, -0.215, 8.5, "ink"],
  ["E1", 50.704, 1.91, -37.213, 0.98, -0.201, 0.46, "dark"],
  ["E1", 13.843, 1.91, -19.253, 0.2, 0.98, 0.46, "maroon"],
  ["E1", 50.47, 10.66, -11.176, -0.98, 0.201, 9.21, "red"],
  ["E1", 49.253, 11.05, -22.58, -0.2, -0.98, 9.6, "red"],
  ["E2", 86.807, 1.91, 65.264, -0.219, -0.976, 0.46, "acid"],
  ["E2", 10.596, 9.95, 45.377, 0.978, -0.207, 8.5, "ink"],
  ["E2", 52.224, 10.66, 33.271, 0.28, 0.96, 9.21, "slate"],
  ["E2", 80.66, 1.91, 51.161, 0.23, 0.973, 0.46, "acid"],
  ["E2", 18.368, 9.95, 47.123, -0.211, -0.977, 8.5, "slate"],
  ["E2", 98.35, 1.91, 55.5, -0.943, 0.332, 0.46, "bright"],
  ["E2", 34.948, 9.95, 42.75, -0.978, 0.208, 8.5, "slate"],
  ["E2", 34.173, 9.95, 50.564, -0.868, -0.496, 8.5, "acid"],
  ["E2", 24.75, 9.95, 34.185, 0.211, 0.977, 8.5, "pitch"],
];
const REACH = 0.95; // metres off the wall: where whoever works the box stands

export const INDOOR_ROOMS = ROOMS.map(([zone, x, y, z]) => ({ zone, pos: new Vector3(x, y, z) }));
export const ECHO_WALLS = WALLS.map(([zone, x, y, z, nx, nz, floor, coat]) => {
  const length = Math.hypot(nx, nz), out = [nx / length, nz / length];
  return { zone, at: [x, y, z], out, coat: COATS[coat], pos: new Vector3(x + out[0] * REACH, floor, z + out[1] * REACH) };
});
