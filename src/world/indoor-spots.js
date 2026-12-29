// The insides of the buildings, as far as a hunt puts something there: rooms a Mini-Boss squad hangs
// in, and the walls, desks and cabinets an echo post is part of. Both lists were measured on the baked
// collision and nav mesh and are fixed; a match draws from them (src/match/sites.js). Every room has a
// roof over it, ground for a squad to stand well apart on and little of it in view from the streets.
// Every post has free floor in front of it and is in plain sight and reach of whoever stands there.
// tests/indoor-spots.test.mjs checks all of that against the map as it is now.
// Nothing is in the research station (N2) for now: the building is still being changed.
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

// The paint of what each post is in, read off the drawn map: it has been painted over with it.
const COATS = {
  ink: [0.02, 0.022, 0.028],
  dark: [0.027, 0.033, 0.042],
  white: [0.4, 0.41, 0.4], // only ever in the shade: half of what it is in the light
  cream: [0.5, 0.476, 0.416], // the same
  grey: [0.218, 0.237, 0.262],
  slate: [0.033, 0.041, 0.053],
  acid: [0.635, 0.804, 0.009],
  maroon: [0.171, 0.007, 0.018],
  pitch: [0.013, 0.016, 0.021],
  bright: [0.853, 0.87, 0.887],
  orange: [0.958, 0.178, 0.013],
  bone: [0.812, 0.879, 0.932],
  green: [0.013, 0.366, 0.073],
  black: [0.009, 0.011, 0.015],
  iron: [0.192, 0.218, 0.25],
  mist: [0.284, 0.34, 0.403],
  concrete: [0.258, 0.266, 0.25],
};

// [where, x, y, z, nx, nz, floor, coat, name]: a point on the thing itself, the way whoever works it
// stands from there, the height of the floor there and the paint of the thing. The name is for plans of
// the map; the game never shows it.
// A call box on a bare wall: the middle of the box.
const WALLS = [
  ["N1", -27.871, 1.91, -168.758, 0.249, 0.969, 0.46, "ink", "报告厅后墙"],
  ["N1", -12, 1.91, -159.886, -0.375, -0.927, 0.46, "cream", "报告厅前厅墙"],
  ["W1", -52.736, 1.91, -41.38, 0, 1, 0.46, "orange", "环廊四号塔底层墙"],
  ["W1", -56.22, 1.91, -30, -1, 0, 0.46, "dark", "环廊二号塔西墙"],
  ["C1", 2.649, 9.95, 37.5, -0.977, 0.211, 8.5, "white", "长廊北舱东墙"],
  ["C1", -10.343, 9.95, 53.32, -0.211, -0.977, 8.5, "pitch", "长廊南墙"],
  ["S1", -31.539, 1.91, 35.652, -0.215, -0.977, 0.46, "grey", "一教北门洞墙"],
  ["S1", -92.25, 1.91, 58.689, -0.196, -0.981, 0.46, "slate", "综合楼北廊墙"],
  ["S1", -77.25, 1.91, 89.034, 0.196, 0.981, 0.46, "acid", "工坊西门外墙"],
  ["S1", -68.962, 5.95, 62.942, -0.217, -0.976, 4.5, "white", "大厅夹层南墙"],
  ["S1", -22.662, 9.95, 67.5, -0.977, 0.215, 8.5, "white", "枢纽层东墙"],
  ["E1", 50.704, 1.91, -37.213, 0.98, -0.201, 0.46, "dark", "控制中枢东侧墙"],
  ["E1", 13.843, 1.91, -19.253, 0.2, 0.98, 0.46, "maroon", "三教底层墙"],
  ["E2", 86.807, 1.91, 65.264, -0.219, -0.976, 0.46, "acid", "二教南楼底层墙"],
  ["E2", 10.596, 9.95, 45.377, 0.978, -0.207, 8.5, "ink", "长廊东端墙"],
  ["E2", 80.66, 1.91, 51.161, 0.23, 0.973, 0.46, "acid", "二教庭院廊墙"],
  ["E2", 98.35, 1.91, 55.5, -0.943, 0.332, 0.46, "bright", "二教东墙"],
];
// A module set into a desk or lying on a bench: the middle of its foot on the top.
const DESKS = [
  ["S1", -70.259, 9.45, 37.293, 0.217, 0.976, 8.5, "slate", "大厅顶层操作台"],
  ["S1", -51.412, 9.45, 77.083, 0.197, 0.98, 8.5, "slate", "工坊上层操作台"],
  ["E1", 45.159, 6.606, -3.961, -0.2, -0.98, 5.8, "mist", "控制厅前排操作台"],
  ["E1", 38.483, 8.506, -9.148, -0.2, -0.98, 7.7, "mist", "控制厅二级操作台"],
  ["E1", 44.743, 10.406, -16.962, -0.2, -0.98, 9.6, "mist", "控制厅顶排操作台"],
];
// A unit in the face of a cabinet, a rack, a column or a crane's leg: the middle of it. The cranes have
// no more over them than their own girders and walks.
const PANELS = [
  ["W1", -81.9, 11.1, -47.6, 0, 1, 9.6, "orange", "环廊吊机北腿配电箱"],
  ["W1", -78, 1.96, -23.336, 0, 1, 0.46, "bone", "吊机轨道立柱配电箱"],
  ["S1", -75.411, 1.95, 45.22, 0.976, -0.217, 0.48, "iron", "大厅西墙机柜"],
  ["S1", -36.85, 1.88, 77.984, -0.98, 0.197, 0.48, "iron", "工坊东端机柜"],
  ["S1", -29.857, 9.9, 38.151, -0.977, 0.215, 8.5, "iron", "枢纽层北端机柜"],
  ["E1", 36.234, 6.72, -29.613, -0.2, -0.98, 5.32, "black", "控制中枢机房机柜"],
  ["E1", 48.743, 6.72, -34.827, -0.98, 0.2, 5.32, "black", "控制中枢机房东墙机柜"],
  ["E2", 56.695, 10.86, 45.508, -0.28, -0.96, 9.21, "green", "中继塔南绞车房面板"],
  ["E2", 50.749, 10.86, 25.159, 0.28, 0.96, 9.21, "green", "中继塔北绞车房面板"],
  ["E3", 86.027, 5.2, -42.836, 0.966, -0.259, 3.8, "concrete", "停车楼上层北立柱配电箱"],
  ["E3", 91.814, 1.91, -8.149, 0.966, -0.259, 0.46, "concrete", "停车楼底层立柱配电箱"],
  ["E3", 99.365, 5.2, 19.618, 0.966, -0.259, 3.8, "concrete", "停车楼上层南立柱配电箱"],
];
// Metres from there to where whoever works it stands.
const STAND = { wall: 0.95, desk: 0.8, panel: 0.9 };

export const INDOOR_ROOMS = ROOMS.map(([zone, x, y, z]) => ({ zone, pos: new Vector3(x, y, z) }));
export const ECHO_SPOTS = Object.entries({ wall: WALLS, desk: DESKS, panel: PANELS }).flatMap(([body, list]) =>
  list.map(([zone, x, y, z, nx, nz, floor, coat, name]) => {
    const length = Math.hypot(nx, nz), out = [nx / length, nz / length], off = STAND[body];
    return { zone, body, at: [x, y, z], out, coat: COATS[coat], name, pos: new Vector3(x + out[0] * off, floor, z + out[1] * off) };
  }));
