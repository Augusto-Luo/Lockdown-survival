// The insides of the buildings, as far as a hunt puts something there: rooms a Mini-Boss squad hangs
// in, and the walls, desks and cabinets an echo post is part of. Both lists were measured on the baked
// collision and nav mesh and are fixed; a match draws from them (src/match/sites.js). Every room has a
// roof over it, ground for a squad to stand well apart on and little of it in view from the streets.
// Every post is in a room or a hall with walls round it, never out of doors, has free floor in front of
// it and is in plain sight and reach of whoever stands there.
// tests/indoor-spots.test.mjs checks all of that against the map as it is now.
import { Vector3 } from "../vendor/three-r180.js";

// [where, x, y, z, building?] of the middle of the floor the squad hangs over. Only the research station's
// name their building: a match prefers them (BOUNTY.elites.station).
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
  // the research station: both rooms of each arm
  ["N2", 20.69, 6.7, -94.44, "station"],
  ["N1", 20.31, 6.7, -109.69, "station"],
  ["N2", 49.79, 6.7, -69.36, "station"],
  ["N2", 63.75, 6.7, -58.94, "station"],
  ["N2", 13.52, 6.7, -56.7, "station"],
  ["N2", 0.5, 6.7, -48.74, "station"],
];

// The paint of what each post is in, read off the drawn map: it has been painted over with it.
const COATS = {
  crimson: [0.527, 0.009, 0.028],
  white: [0.4, 0.41, 0.4], // only ever in the shade: half of what it is in the light
  chalk: [0.923, 0.94, 1],
  slate: [0.033, 0.041, 0.053],
  pitch: [0.013, 0.016, 0.021],
  black: [0.009, 0.011, 0.015],
  iron: [0.192, 0.218, 0.25],
  mist: [0.284, 0.34, 0.403],
  concrete: [0.258, 0.266, 0.25],
};

// The buildings with an inside: walls round it and a roof over it. A match has one post in each of them,
// and now and then a second one in the research station.
// The rest of the map has none: the auditorium (N1), the teaching block and the relay tower (E2) and the
// ring walk (W1) are shells one passes under or alongside. The parking decks have a roof and no walls and
// count all the same: their posts are on the columns with the least open sky round them, facing in.
export const ECHO_BUILDINGS = [
  { id: "station", name: "研究站" },
  { id: "gallery", name: "长廊" },
  { id: "dispatch", name: "调度厅" },
  { id: "hall", name: "一教" },
  { id: "shop", name: "工坊" },
  { id: "control", name: "控制中枢" },
  { id: "parking", name: "停车楼" },
];

// [building, where, x, y, z, nx, nz, floor, coat, name]: a point on the thing itself, the way whoever
// works it stands from there, the height of the floor there and the paint of the thing. Those of one
// building are as far from each other as it goes. The name is for plans of the map; the game never shows it.
// A call box on a bare wall: the middle of the box.
const WALLS = [
  ["station", "N2", 50.116, 8.15, -71.992, -0.309, 0.951, 6.7, "chalk", "研究站样本室墙"],
  ["gallery", "C1", 2.649, 9.95, 37.5, -0.977, 0.211, 8.5, "white", "长廊北舱东墙"],
  ["gallery", "C1", -10.343, 9.95, 53.32, -0.211, -0.977, 8.5, "pitch", "长廊南墙"],
  ["dispatch", "E2", 31, 9.95, 31.239, 0.208, 0.978, 8.5, "white", "调度厅北墙"],
  ["dispatch", "E2", 29.47, 9.95, 49.642, 0.978, -0.208, 8.5, "white", "调度厅南角墙"],
  ["hall", "S1", -68.962, 5.95, 62.942, -0.217, -0.976, 4.5, "white", "大厅夹层南墙"],
  ["shop", "S1", -69.797, 5.95, 95.615, -0.197, -0.98, 4.5, "white", "工坊夹层南墙"],
  ["control", "E1", 30.041, 6.77, -31.446, 0.98, -0.2, 5.32, "crimson", "控制中枢机房西墙"],
];
// A module set into a desk or lying on a bench: the middle of its foot on the top.
const DESKS = [
  ["station", "N1", 15.975, 7.65, -107.851, 0.978, -0.208, 6.7, "chalk", "研究站光学室工作台"],
  ["hall", "S1", -70.259, 9.45, 37.293, 0.217, 0.976, 8.5, "slate", "大厅顶层操作台"],
  ["control", "E1", 45.159, 6.606, -3.961, -0.2, -0.98, 5.8, "mist", "控制厅前排操作台"],
];
// A unit in the face of a cabinet, a rack or a column: the middle of it.
const PANELS = [
  ["station", "E1", 0.041, 8.12, -41.933, -0.669, -0.743, 6.7, "chalk", "研究站计算室机柜"],
  ["hall", "S1", -29.857, 9.9, 38.151, -0.977, 0.215, 8.5, "iron", "枢纽层北端机柜"],
  ["shop", "S1", -36.85, 1.88, 77.984, -0.98, 0.197, 0.48, "iron", "工坊东端机柜"],
  ["control", "E1", 48.743, 6.72, -34.827, -0.98, 0.2, 5.32, "black", "控制中枢机房东墙机柜"],
  ["parking", "E3", 89.948, 5.2, -19.13, 0.966, -0.259, 3.8, "concrete", "停车楼上层中立柱配电箱"],
  ["parking", "E3", 86.027, 5.2, -42.836, 0.966, -0.259, 3.8, "concrete", "停车楼上层北立柱配电箱"],
];
// Metres from there to where whoever works it stands.
const STAND = { wall: 0.95, desk: 0.8, panel: 0.9 };

export const STATION = "station";
export const INDOOR_ROOMS = ROOMS.map(([zone, x, y, z, building = null]) => ({ zone, building, pos: new Vector3(x, y, z) }));
export const ECHO_SPOTS = Object.entries({ wall: WALLS, desk: DESKS, panel: PANELS }).flatMap(([body, list]) =>
  list.map(([building, zone, x, y, z, nx, nz, floor, coat, name]) => {
    const length = Math.hypot(nx, nz), out = [nx / length, nz / length], off = STAND[body];
    return { building, zone, body, at: [x, y, z], out, coat: COATS[coat], name, pos: new Vector3(x + out[0] * off, floor, z + out[1] * off) };
  }));
