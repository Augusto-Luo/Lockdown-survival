import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { MeshoptDecoder } from "../vendor/meshopt_decoder.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";
import { castsNoShadowName, isGroundName } from "../campus-weather/material-kinds.js";
import { sunReach } from "./sun-reach.js";
import { carveGeometry } from "./map-cuts.js";
import { decodeBallistic } from "./ballistic-data.js";
import { decodeCampusNav, hashText } from "./campus-nav.js";
import { BUNKER_ROOMS, HALL, bunkerRoomAt, hallPoint } from "./bunker-rooms.js";
import { loadBuffer } from "../app/preload.js";


export const CAMPUS_ARENA = Object.freeze({
  minX: -103,
  maxX: -28,
  minZ: -54,
  maxZ: 24,
});

// This index is for choosing supported, unobstructed spawn points at load time.
// Runtime movement and projectiles use the dedicated campus physics service.
export function createCampusFloorQuery(map, bounds = CAMPUS_ARENA) {
  const cellSize = 8,
    floorCells = new Map(),
    obstacleCells = new Map();
  const triangles = map.floorTriangles || [];
  const key = (x, z) => `${x},${z}`;
  function insert(table, item, x0, x1, z0, z1) {
    if (
      x1 < bounds.minX - 3 ||
      x0 > bounds.maxX + 3 ||
      z1 < bounds.minZ - 3 ||
      z0 > bounds.maxZ + 3
    )
      return;
    for (
      let z = Math.floor(Math.max(z0, bounds.minZ - 3) / cellSize);
      z <= Math.floor(Math.min(z1, bounds.maxZ + 3) / cellSize);
      z++
    )
      for (
        let x = Math.floor(Math.max(x0, bounds.minX - 3) / cellSize);
        x <= Math.floor(Math.min(x1, bounds.maxX + 3) / cellSize);
        x++
      ) {
        const id = key(x, z);
        if (!table.has(id)) table.set(id, []);
        table.get(id).push(item);
      }
  }
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const ax = triangles[i],
      az = triangles[i + 2],
      bx = triangles[i + 3],
      bz = triangles[i + 5],
      cx = triangles[i + 6],
      cz = triangles[i + 8];
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(denominator) < 1e-8) continue;
    insert(
      floorCells,
      { i, denominator },
      Math.min(ax, bx, cx),
      Math.max(ax, bx, cx),
      Math.min(az, bz, cz),
      Math.max(az, bz, cz),
    );
  }
  for (const box of map.colliders || [])
    insert(obstacleCells, box, box.minX, box.maxX, box.minZ, box.maxZ);
  function sampleFloor(x, z, maxY = Infinity) {
    let height = -Infinity;
    for (const { i, denominator } of floorCells.get(
      key(Math.floor(x / cellSize), Math.floor(z / cellSize)),
    ) || []) {
      const u =
        ((triangles[i + 5] - triangles[i + 8]) * (x - triangles[i + 6]) +
          (triangles[i + 6] - triangles[i + 3]) * (z - triangles[i + 8])) /
        denominator;
      const v =
        ((triangles[i + 8] - triangles[i + 2]) * (x - triangles[i + 6]) +
          (triangles[i] - triangles[i + 6]) * (z - triangles[i + 8])) /
        denominator;
      if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue;
      const y =
        u * triangles[i + 1] +
        v * triangles[i + 4] +
        (1 - u - v) * triangles[i + 7];
      if (y <= maxY + 0.025 && y > height) height = y;
    }
    return height;
  }
  function isClear(x, y, z, radius = 0.36, height = 1.65) {
    const touched = new Set();
    for (
      let iz = Math.floor((z - radius) / cellSize);
      iz <= Math.floor((z + radius) / cellSize);
      iz++
    )
      for (
        let ix = Math.floor((x - radius) / cellSize);
        ix <= Math.floor((x + radius) / cellSize);
        ix++
      )
        for (const b of obstacleCells.get(key(ix, iz)) || []) {
          if (touched.has(b)) continue;
          touched.add(b);
          if (
            b.maxY <= y + 0.1 ||
            b.minY >= y + height ||
            x + radius <= b.minX ||
            x - radius >= b.maxX ||
            z + radius <= b.minZ ||
            z - radius >= b.maxZ
          )
            continue;
          return false;
        }
    return true;
  }
  function supported(x, z, maxY = 1, radius = 0.38) {
    const y = sampleFloor(x, z, maxY);
    if (!Number.isFinite(y) || !isClear(x, y, z, radius)) return null;
    for (const [dx, dz] of [
      [radius, 0],
      [-radius, 0],
      [0, radius],
      [0, -radius],
    ]) {
      const edge = sampleFloor(x + dx, z + dz, y + 0.12);
      if (!Number.isFinite(edge) || y - edge > 0.28 || edge - y > 0.14)
        return null;
    }
    return new Vector3(x, y + 0.025, z);
  }
  function findSupport(x, z, maxY = 1, radius = 0.38, search = 3) {
    let point = supported(x, z, maxY, radius);
    if (point) return point;
    for (let ring = 0.5; ring <= search; ring += 0.5)
      for (let step = 0; step < 12; step++) {
        const a = (step * Math.PI) / 6;
        point = supported(
          x + Math.cos(a) * ring,
          z + Math.sin(a) * ring,
          maxY,
          radius,
        );
        if (point) return point;
      }
    return null;
  }
  return {
    sampleFloor,
    isClear,
    supported,
    findSupport,
    cellCount: floorCells.size,
  };
}

const YARD_LANES = [[-59, -72], [-41, -67], [-47, -54], [-84, -51], [-44, -42]];

export function createCampusGroundField(query, bounds, colliders = []) {
  const clearOfExpansion = (pos) => colliders.every((box) =>
    box.maxY <= pos.y + 0.1 || box.minY >= pos.y + 1.75 ||
    pos.x + 0.42 <= box.minX || pos.x - 0.42 >= box.maxX ||
    pos.z + 0.42 <= box.minZ || pos.z - 0.42 >= box.maxZ);
  const points = [];
  const fieldStep = 18;
  let row = 0;
  for (let z = bounds.minZ + 9; z <= bounds.maxZ - 6; z += fieldStep, row++) {
    for (let x = bounds.minX + 9 + (row % 2) * 4; x <= bounds.maxX - 6; x += fieldStep) {
      const pos = query.findSupport(x, z, 1, 0.45, 1.2);
      if (!pos || !clearOfExpansion(pos)) continue;
      const sectorX = Math.floor((pos.x - bounds.minX) / 44);
      const sectorZ = Math.floor((pos.z - bounds.minZ) / 44);
      points.push({
        id: `field-${sectorX}-${sectorZ}-${points.length}`,
        type: "ground",
        zone: `field-${sectorX}-${sectorZ}`,
        pos,
        spawnRadius: 0,
      });
    }
  }
  // The freight in W1's loading yard stands on most of the field's points there; these are on its
  // lanes, with room for an elite squad.
  for (const [x, z] of YARD_LANES) {
    const pos = query.findSupport(x, z, 1, 0.45, 1.2);
    if (pos && clearOfExpansion(pos)) points.push({ id: `yard-${points.length}`, type: "ground", zone: "yard", pos, spawnRadius: 0 });
  }
  return points;
}

const GATE_STEP = [-5.688, -24]; // from one bunker door to the next (x, z)
// The bunker once had eight entrances, numbered from the south on either side; the ids and the
// arithmetic still count them. Open now: UG01 and UG04, WG02 and WG03 (tools/map/shaft_works.py
// closed the others for good and blocked the stairs below the gates: src/world/ropes.js goes down).
const EAST_OPEN = [0, 3], WEST_OPEN = [1, 2];
// Each of the east shafts (copies of one another) runs along GATE_STEP: a first flight from the
// street door down to the -1 landing (y -3.6), a turn, then a second flight back under the first,
// behind a centre wall, toward the hall. The gate shuts the head of that second flight, 0.45 m down
// from the landing, jamb to jamb (centre wall to outer wall) and full height up to the underside of
// the street slab, so the first flight and the landing stay open to everyone. The terminal stands
// on the landing in front of it. Measured on UG01 (tests/bunker-shafts.test.mjs checks both).
const SHAFT_AXIS = GATE_STEP.map((n) => n / Math.hypot(...GATE_STEP)); // down the first flight
const SHAFT_ACROSS = [-SHAFT_AXIS[1], SHAFT_AXIS[0]]; // from the first flight to the second
const LANDING_GATE = { centre: [-29.126, -3.892], toCentreWall: 2.4, toOuterWall: 1.27, minY: -3.95, maxY: -0.45, terminal: 1.6, landingY: -3.6 };
// The top of each east shaft's first flight: the street door (UG01; the others are GATE_STEP on).
const STREET_DOOR = [-30.5, 11.8];
// The injection post of each entrance (赏金撤离, src/match/bounty-rules.js), on open ground five
// metres or so off its door and out of everyone's way: UG01's (the east ones are GATE_STEP apart)
// and the two west ones, out on the terrace.
const STREET_POST = [-25.2, 13.2];
const TERRACE_POSTS = { WG02: [-106.4, -3.2], WG03: [-115.6, -39.9] };
// The four west doors (WG01-04), side by side in the cliff of the sunken terrace (W2), facing west
// at terrace level: the gate is not sunk, it shuts the opening itself, in the middle of the cliff
// wall, and the terminal stands on the paving in front. `centre` is the middle of the opening on the
// wall's mid-plane, `out` the first standing point on the terrace (scripts/collision-fixes.json walks
// from there down each shaft). Measured on the export: the openings run s -1.30..1.25 (WG03
// -1.25..1.30) along the cliff and y -2.8..-0.14, so a leaf 1.45 m to each side covers the jambs.
// Behind each door a flat passage runs up to 7.2 m into the cliff, to the head of a four-flight
// stair that turns north (s -) down to the hall. The passage is no lower than the terrace, so it is
// not behind the gates by BOUNTY.gate.belowY: each west gate carries its own `behind` box instead,
// s -5.1..1.6 from the door, 8 m deep, lower than -1.5 (src/match/gates.js). That box stops short of
// the straight stairs and the plant rooms beside the doors (s +4 and on).
const WEST_GATE = {
  along: [0.2309, 0.973], // along the cliff, north to south (the hall's s)
  inward: [0.973, -0.2309], // through the door, into the cliff (the hall's r)
  half: 1.45, minY: -2.8, maxY: -0.14, terminal: 1.3,
  passage: { from: -5.1, to: 1.6, depth: 8, below: -1.5 },
};
const WEST_DOORS = [
  { centre: [-95.57, 18.05], out: [-98, 18.5] },
  { centre: [-102.67, -9.04], out: [-105, -8.5] },
  { centre: [-109.8, -36.13], out: [-112.25, -35.5] },
  { centre: [-116.94, -63.21], out: [-119.25, -62.5] },
];

export function createCampusRaidPoints(query) {
  function chooseOpen(x, z, maxY = 1, occupied = [], clearance = 0) {
    for (let ring = 0; ring <= 6; ring += 0.75) {
      const steps = ring === 0 ? 1 : 16;
      for (let step = 0; step < steps; step++) {
        const angle = step * Math.PI / 8;
        const pos = query.supported(x + Math.cos(angle) * ring, z + Math.sin(angle) * ring, maxY, 0.45);
        // Spacing counts on one level only: a gate terminal on a -1 landing does not crowd the
        // street above it.
        if (pos && occupied.every((other) => Math.abs(other.y - pos.y) > 2.5 || other.distanceToSquared(pos) >= clearance ** 2)) return pos;
      }
    }
    return null;
  }
  const playerStarts = [
    // W1's own insertion, at its south end: the west doors put its old one (西侧装卸场, -90 -3)
    // 22 m from WG01. W2, the sunken terrace, has none any more: it is the forecourt of the four
    // west doors, which stand 28 m apart along it, and nowhere on it is 30 m clear of them.
    { id: "dock", label: "装卸区南侧", short: "A", x: -76, z: 4 },
    { id: "boulevard", label: "北侧林荫道", short: "C", x: -10.2, z: -84.5 },
    { id: "link", label: "B12 连廊", short: "D", x: 4, z: 73 },
    { id: "grove", label: "西北林地", short: "F", x: -58, z: -121 },
    { id: "planetarium", label: "三教东翼", short: "G", x: 75, z: 1 },
    { id: "works", label: "二教南路", short: "H", x: 25, z: 76 },
    { id: "parking", label: "停车楼南侧", short: "I", x: 99, z: 16 },
    { id: "treeline", label: "东缘林带", short: "J", x: 129, z: 76 },
    { id: "first-block", label: "一教西路", short: "K", x: -97, z: 88 },
    { id: "gardens", label: "南门花园", short: "L", x: 60, z: 112 },
    // Picked off the 18 m ground field by farthest-point sampling over the twelve above: every one
    // is walkable nav joined to the main graph, has room for a squad (3 m disc), stays 30 m from
    // all the bunker doors and outside the elite zones (N1, W1, E2). The old research-station start sat in
    // the middle of N1, where no stronghold could keep 60 m from it, so it moved to N1's east tip. tests/match-sites.test.mjs holds
    // them to that.
    { id: "antenna-east", label: "天线场东端", short: "M", x: 97, z: -70 },
    { id: "west-garden", label: "南门西侧花园", short: "N", x: -34.5, z: 124 },
    { id: "west-terrace", label: "三教西端退台", short: "O", x: 21.5, z: -19 },
    { id: "north-wing", label: "一教北翼", short: "P", x: -48.5, z: 70 },
    { id: "courts", label: "北侧硬地球场", short: "Q", x: 37.5, z: -92 },
    { id: "grove-south", label: "林地广场南缘", short: "R", x: -88.5, z: -92 },
    { id: "antenna", label: "天线场", short: "S", x: 55.5, z: -56 },
    { id: "deck-east", label: "停车楼东侧", short: "T", x: 113.5, z: -38 },
    { id: "southeast-garden", label: "东南花园", short: "U", x: 91.5, z: 88 },
    { id: "boundary", label: "东南边界林地", short: "V", x: 131.5, z: 34 },
    { id: "complex-north", label: "综合楼北侧", short: "W", x: -80, z: 47 }, // 34 m from WG01
    { id: "walkway", label: "教学区东西步道", short: "Y", x: 19, z: -55.3 },
    { id: "south-gate", label: "南门", short: "1", x: 25.5, z: 95 },
    { id: "avenue-north", label: "中央大道北段", short: "2", x: -30.5, z: -110 },
    { id: "first-main", label: "一教主楼东侧", short: "3", x: -18, z: 64 },
    { id: "east-wing", label: "三教东翼", short: "4", x: 51.5, z: -23 },
    { id: "third-north", label: "三教东北角", short: "5", x: 77.5, z: -38 },
    { id: "treeline-mid", label: "东缘林带中段", short: "6", x: 109.5, z: 52 },
    { id: "garden-west", label: "南门花园西段", short: "7", x: -66.5, z: 106 },
    { id: "treeline-south", label: "东缘林带南端", short: "8", x: 113.5, z: 106 },
    // N1's own insertion, on the freight yard's east side: ten of its eleven stronghold spots stay 60 m away.
    { id: "station-tip", label: "北场东角", short: "9", x: 70, z: -108 },
  ].map((point) => {
    const pos = chooseOpen(point.x, point.z, point.maxY);
    if (!pos) return null;
    return { ...point, pos, yaw: Math.atan2(pos.x + 45, pos.z + 15) };
  }).filter(Boolean).filter((point, index, list) =>
    list.findIndex((other) => other.pos.distanceToSquared(point.pos) < 64) === index);
  // The four bunker gates down to the hall, one key opens them all. East (UG01, UG04): on the -1
  // landing of each shaft. West (WG02, WG03): in the cliff door on the terrace, with the passage behind
  // as their `behind` box. `pos` is where a body stands to work the terminal; `door` is the opening
  // the gate leaf closes, jamb to jamb, from minY to maxY; `stow` is the jamb the leaf slides into.
  const east = EAST_OPEN.map((n, index) => {
    const { centre, toCentreWall, toOuterWall, minY, maxY, terminal, landingY } = LANDING_GATE;
    const cx = centre[0] + n * GATE_STEP[0], cz = centre[1] + n * GATE_STEP[1];
    const pos = chooseOpen(cx + SHAFT_AXIS[0] * terminal, cz + SHAFT_AXIS[1] * terminal, landingY + 0.6);
    return pos && {
      id: `UG0${n + 1}`, side: "east", label: `地堡闸门 UG0${n + 1} · 东侧入口 -1 层`, short: `东${index + 1}`, pos,
      door: {
        a: [cx - SHAFT_ACROSS[0] * toCentreWall, cz - SHAFT_ACROSS[1] * toCentreWall],
        b: [cx + SHAFT_ACROSS[0] * toOuterWall, cz + SHAFT_ACROSS[1] * toOuterWall],
        minY, maxY, stow: "b",
      },
    };
  }).filter(Boolean);
  const west = WEST_OPEN.map((n, index) => {
    const [cx, cz] = WEST_DOORS[n].centre;
    const { along, inward, half, minY, maxY, terminal, passage } = WEST_GATE;
    const pos = chooseOpen(cx - inward[0] * terminal, cz - inward[1] * terminal, minY + 0.6);
    const middle = (passage.from + passage.to) / 2;
    return pos && {
      id: `WG0${n + 1}`, side: "west", label: `地堡闸门 WG0${n + 1} · 西缘台地`, short: `西${index + 1}`, pos,
      door: {
        a: [cx - along[0] * half, cz - along[1] * half],
        b: [cx + along[0] * half, cz + along[1] * half],
        minY, maxY, stow: "b",
      },
      behind: {
        centre: [cx + along[0] * middle, cz + along[1] * middle], inward,
        depth: passage.depth, halfWidth: (passage.to - passage.from) / 2, below: passage.below,
      },
    };
  }).filter(Boolean);
  const gates = [...east, ...west];
  // Every way up out of the bunker. `door` is the ground just outside (the street at the top of an
  // east shaft, the terrace in front of a west door); `inside` is where a carrier coming up from the
  // hall has left the hall behind: the gate terminal, on the -1 landing in the east and on the
  // terrace paving in the west, in front of the gate either way. `post`: where its injection post stands.
  const shafts = [
    ...east.map((gate) => {
      const n = Number(gate.id.slice(-1)) - 1;
      return {
        id: gate.id, side: "east", gate: gate.id, inside: gate.pos,
        door: chooseOpen(STREET_DOOR[0] + n * GATE_STEP[0], STREET_DOOR[1] + n * GATE_STEP[1], 1.5) ||
          new Vector3(STREET_DOOR[0] + n * GATE_STEP[0], 0.4, STREET_DOOR[1] + n * GATE_STEP[1]),
        post: chooseOpen(STREET_POST[0] + n * GATE_STEP[0], STREET_POST[1] + n * GATE_STEP[1], 1.5) ||
          new Vector3(STREET_POST[0] + n * GATE_STEP[0], 0.46, STREET_POST[1] + n * GATE_STEP[1]),
      };
    }),
    ...west.map((gate) => {
      const [x, z] = WEST_DOORS[Number(gate.id.slice(-1)) - 1].out;
      const post = TERRACE_POSTS[gate.id];
      return { id: gate.id, side: "west", gate: gate.id, inside: gate.pos, door: chooseOpen(x, z, -1.5) || new Vector3(x, -2.7, z),
        post: chooseOpen(post[0], post[1], -1.5) || new Vector3(post[0], -3, post[1]) };
    }),
  ];
  // Where the Boss squad can be placed: the floor of the rooms big enough to hold it (the cold store,
  // the core vault, the loading dock and its deck), 2 m in from their partitions, on a 2.5 m grid in
  // the hall's own frame. The match picks a room first, then a spot (src/match/sites.js).
  const hall = [];
  for (const room of BUNKER_ROOMS.filter((entry) => entry.lair)) {
    for (let s = room.s[0] + 2; s <= room.s[1] - 2; s += 2.5) {
      for (let r = room.r[0] + 2; r <= room.r[1] - 2; r += 2.5) {
        const [x, z] = hallPoint(s, r);
        const pos = query.supported(x, z, -7, 0.45);
        // on the floor (or a low plinth), or on the dock's deck: not on top of a crate, which can
        // stand as high as the deck does
        const level = pos && (pos.y < HALL.floor + 0.6 || (room.code === "UG-S" && pos.y < -12));
        if (level && bunkerRoomAt(pos.x, pos.z, pos.y) === room && query.isClear(pos.x, pos.y, pos.z, 0.4, 1.8))
          hall.push({ id: `hall-${hall.length}`, room: room.code, pos });
      }
    }
  }
  const lootPoints = [];
  const containerModel = { supply: "military", military: "military", salvage: "recycling", medical: "health", ammo: "ammo" };
  const occupied = [...playerStarts, ...gates].map((point) => point.pos);
  for (const [id, label, tier, x, z, maxY = 1] of [
    // N1 freight yard, on the research station's old site.
    ["north-medical", "北场医疗箱", "medical", 10, -138],
    ["station-ammo", "北场弹药箱", "ammo", 34, -127],
    ["station-yard", "南广场回收箱", "salvage", -8, -116],
    ["station-east", "北场东侧军规箱", "military", 51, -109],
    // N2 research station and courts, C1 central spine.
    ["court-supply", "研究站补给箱", "supply", 23, -88],
    ["pine-medical", "松林医疗箱", "medical", 59, -74],
    ["boulevard-ammo", "教学步道弹药箱", "ammo", 35, -55],
    ["ctrl-military", "CTRL 地标军规箱", "military", -33, -99],
    ["relay-supply", "中继塔补给箱", "supply", -20, -43],
    ["link-salvage", "连廊回收箱", "salvage", 2, 54],
    // W1 array yard and the elevated ring. W2 and W3 supply their outer approaches.
    ["upper-military", "R05 环廊军规箱", "military", -82, -33.5, 10],
    ["yard-salvage", "回收分选箱", "salvage", -74, -67],
    ["yard-medical", "阵列场医疗箱", "medical", -62, -4],
    ["gate-military", "主控舱军规箱", "military", -45, -77],
    ["terrace-ammo", "台地弹药箱", "ammo", -104, -40],
    ["terrace-supply", "机房补给箱", "supply", -104, 13],
    ["grove-supply", "林地方庭补给箱", "supply", -70, -114],
    // E1 planetarium, E2 relay works, E3 deck and E4 tree line.
    ["west-wing-ammo", "三教西翼弹药箱", "ammo", 7, -43],
    ["dome-medical", "天文馆医疗箱", "medical", 28, -3],
    ["east-wing-military", "三教东翼军规箱", "military", 68, -13],
    ["works-military", "塔基军规箱", "military", 59, 32],
    ["works-salvage", "工地回收箱", "salvage", 14, 18],
    ["south-block-ammo", "二教南楼弹药箱", "ammo", 41, 72],
    ["east-supply", "二教东翼补给箱", "supply", 79, 31],
    ["deck-ammo", "停车楼弹药箱", "ammo", 105, -43],
    ["deck-salvage", "停车楼回收箱", "salvage", 91, -20],
    ["deck-supply", "停车楼出口补给箱", "supply", 107, 3],
    ["east-road", "东部道路补给箱", "supply", 124, 44],
    ["east-medical", "林带医疗箱", "medical", 115, 95],
    // S1 hall complex and S2 gardens.
    ["hall-supply", "综合楼西路补给箱", "supply", -92, 72],
    ["hall-ammo", "一教北翼弹药箱", "ammo", -42, 70],
    ["hall-medical", "一教南路医疗箱", "medical", -22, 92],
    ["garden-salvage", "西花园回收箱", "salvage", -41, 114],
    ["garden-supply", "东花园补给箱", "supply", 73, 95],
    // UG, the bunker: one crate in each of six rooms, spread from the cold store to the dock deck
    // (src/world/bunker-rooms.js). Spots checked against the game's physics by the map side. Cap the
    // floor search below street level so the roof cannot capture a bunker crate.
    ["bunker-military", "核心库军规箱", "military", -76.39, -20.31, -7],
    ["bunker-medical", "实验室医疗箱", "medical", -61.17, -63.59, -7],
    ["bunker-ammo", "配电室弹药箱", "ammo", -61.67, -5.1, -7],
    ["bunker-supply", "北库补给箱", "supply", -65.98, -83.01, -7],
    ["dock-military", "装卸平台军规箱", "military", -58.95, 14.2, -7],
    ["barracks-medical", "营房医疗箱", "medical", -79.07, -15.15, -7],
  ]) {
    const pos = chooseOpen(x, z, maxY, occupied, 8);
    if (!pos) continue;
    lootPoints.push({ id, label, tier, x, z, maxY, container: containerModel[tier], pos, radius: 1.4 });
    occupied.push(pos);
  }
  return { playerStarts, gates, shafts, hall, lootPoints };
}

// The four files of the map, by address. A download started ahead of time (src/app/preload.js)
// is picked up here; without one they are fetched now.
const campusAsset = (name) =>
  new URL(`${import.meta.env?.BASE_URL || "./"}campus/${name}`, document.baseURI).href;
export const campusFiles = () => ["campus.glb", "map.json", "ballistic.bin", "nav.bin"].map(campusAsset);

// nav.bin (scripts/bake-nav.mjs) is optional: without it the graph is built at boot.
async function loadOptionalBuffer(url) {
  try {
    return await loadBuffer(url);
  } catch {
    return null;
  }
}

// Where the bunker gates are on a map of the theatre: the middle of each door, from the
// constants alone. The deployment card draws them before the level is there (the level's own
// `gates` stand a body's reach away from these).
export function gateDoorCentres() {
  const east = EAST_OPEN.map((n) => [LANDING_GATE.centre[0] + n * GATE_STEP[0], LANDING_GATE.centre[1] + n * GATE_STEP[1]]);
  return [...east, ...WEST_OPEN.map((n) => [...WEST_DOORS[n].centre])];
}

/** Attach the baked nav graph when it was made from exactly this map.json text. */
export function attachBakedNav(mapConfig, mapText, buffer) {
  const navData = decodeCampusNav(buffer);
  if (!navData) return false;
  if (navData.header.mapHash !== hashText(mapText)) {
    console.warn("[campus] nav.bin was baked for another map.json; building the nav graph at boot");
    return false;
  }
  mapConfig.navData = navData;
  return true;
}

// campus.glb is Meshopt-compressed (scripts/diet-map.mjs). Positions, UVs and indices decode to what
// the export wrote; normals come back as 16-bit triples interleaved with padding. The cuts, the tree
// baking and the shadow proxies below all work on plain float attributes, so unpack them once here.
export function plainNormals(scene) {
  const done = new Set();
  scene.traverse((object) => {
    const geometry = object.geometry,
      normal = geometry?.attributes?.normal;
    if (!normal || done.has(geometry)) return;
    done.add(geometry);
    if (!normal.isInterleavedBufferAttribute && !normal.normalized) return;
    const array = new Float32Array(normal.count * 3);
    for (let i = 0; i < normal.count; i++) {
      const x = normal.getX(i),
        y = normal.getY(i),
        z = normal.getZ(i),
        length = Math.hypot(x, y, z) || 1;
      array[i * 3] = x / length;
      array[i * 3 + 1] = y / length;
      array[i * 3 + 2] = z / length;
    }
    geometry.setAttribute("normal", new BufferAttribute(array, 3));
  });
  return done.size;
}

// Trees arrive as GPU instances, but nearly every tree is its own mesh (130 meshes of two or three
// materials for 388 trees), so instancing saves nothing and each part is a draw call in the main,
// shadow and reflection passes. They never move: their triangles are baked into one geometry per
// material and TREE_CELL square, about twenty draws in all. Done at load rather than in the export,
// where it would add 30 MB of repeated vertices to campus.glb.
const TREE_CELL = 128;
export function bakeInstancedScenery(scene) {
  const instanced = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (object.isInstancedMesh && !Array.isArray(object.material)) instanced.push(object);
  });
  const buckets = new Map();
  const local = new Matrix4(),
    world = new Matrix4();
  for (const mesh of instanced) {
    const source = mesh.geometry;
    const kept = ["position", "normal", "uv"].filter((name) => source.attributes[name]);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, local);
      world.multiplyMatrices(mesh.matrixWorld, local);
      const cx = Math.floor(world.elements[12] / TREE_CELL),
        cz = Math.floor(world.elements[14] / TREE_CELL);
      const key = `${mesh.material.uuid}|${kept.join()}|${source.index ? "i" : "n"}|${cx}|${cz}`;
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = { material: mesh.material, cx, cz, parts: [] }));
      const part = new BufferGeometry();
      for (const name of kept) part.setAttribute(name, source.attributes[name].clone());
      if (source.index) {
        part.setIndex(source.index.clone());
        if (world.determinant() < 0) {
          // a mirrored tree: keep its faces outward
          const index = part.index.array;
          for (let k = 0; k < index.length; k += 3) [index[k], index[k + 2]] = [index[k + 2], index[k]];
        }
      }
      part.applyMatrix4(world);
      bucket.parts.push(part);
    }
  }
  let baked = 0;
  for (const bucket of buckets.values()) {
    const geometry = mergeGeometries(bucket.parts);
    for (const part of bucket.parts) part.dispose();
    if (!geometry) continue;
    const mesh = new Mesh(geometry, bucket.material);
    mesh.name = `tree${TREE_CELL}_${bucket.cx}_${bucket.cz}_${bucket.material.name}`;
    scene.add(mesh);
    baked += bucket.parts.length;
  }
  for (const mesh of instanced) {
    mesh.parent?.remove(mesh);
    mesh.geometry.dispose();
    mesh.dispose();
  }
  return { trees: baked, meshes: buckets.size };
}

// The sun's shadow map is redrawn every other frame, and the light's frustum is long enough that
// nearly every static caster's cell reaches into it: some two hundred draw calls for a depth-only
// pass. The casters are merged into one geometry per face side, and that mesh casts in their place.
// It is drawn in the shadow pass alone: its draw range is empty (three.js skips the draw) except
// between onBeforeShadow and onAfterShadow. Casters whose depth depends on more than their side
// (alpha-tested, displaced, material arrays) keep their own draw.
export function buildShadowProxies(root) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh || object.isSkinnedMesh || !object.castShadow) return;
    const material = object.material,
      position = object.geometry.attributes.position;
    if (!position || Array.isArray(material) || object.customDepthMaterial) return;
    if (!material.visible || material.alphaTest > 0 || material.alphaMap || material.displacementMap)
      return;
    const key = `${material.side}|${material.shadowSide}`;
    let group = groups.get(key);
    if (!group)
      groups.set(
        key,
        (group = { side: material.side, shadowSide: material.shadowSide, meshes: [], vertices: 0, indices: 0 }),
      );
    group.meshes.push(object);
    group.vertices += position.count;
    group.indices += object.geometry.index ? object.geometry.index.count : position.count;
  });
  const proxies = new Group();
  proxies.name = "campus-shadow";
  for (const group of groups.values()) {
    const positions = new Float32Array(group.vertices * 3),
      index = new Uint32Array(group.indices);
    let v = 0,
      k = 0;
    for (const mesh of group.meshes) {
      const source = mesh.geometry.attributes.position,
        e = mesh.matrixWorld.elements,
        flip = mesh.matrixWorld.determinant() < 0; // a mirrored mesh: keep its faces outward
      for (let i = 0, o = v * 3; i < source.count; i++, o += 3) {
        const x = source.getX(i),
          y = source.getY(i),
          z = source.getZ(i);
        positions[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
        positions[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        positions[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      const own = mesh.geometry.index,
        count = own ? own.count : source.count;
      for (let i = 0; i + 2 < count; i += 3) {
        const a = own ? own.getX(i) : i,
          b = own ? own.getX(i + 1) : i + 1,
          c = own ? own.getX(i + 2) : i + 2;
        index[k++] = v + a;
        index[k++] = v + (flip ? c : b);
        index[k++] = v + (flip ? b : c);
      }
      v += source.count;
      mesh.castShadow = false;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(k === index.length ? index : index.subarray(0, k), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.drawRange.start = Infinity;
    const material = new MeshBasicMaterial({ side: group.side });
    material.shadowSide = group.shadowSide;
    const proxy = new Mesh(geometry, material);
    proxy.name = `shadow_${group.side}_${group.meshes.length}`;
    proxy.userData.casters = group.meshes; // the meshes it casts for
    proxy.castShadow = true;
    proxy.matrixAutoUpdate = false;
    proxy.raycast = () => {};
    proxy.onBeforeShadow = () => {
      geometry.drawRange.start = 0;
    };
    proxy.onAfterShadow = () => {
      geometry.drawRange.start = Infinity;
    };
    proxies.add(proxy);
  }
  return proxies;
}

// The bunker and its shafts were built from the plain kit paints, and nothing told the renderer they
// are indoors. Two things set them apart from the buildings above ground:
//  - every building went through the material recipe (tools/map/recipe.py) and carries its panel
//    detail map, 2 m panels with seams and rivets at 4 m a tile; the underground was flat colour.
//    The same map goes on here, projected in the hall's own frame since these batches have no UVs
//    for it, with the recipe's weather profile; the floor is also sealed (less rough).
//  - the sealed hall was lit by the sky: its ambient light and its reflections came from the scene's
//    environment. Its materials are marked `interior`, so the renderer gives them the probe it
//    captures in the hall: the strip lights colour the room and show in the floor, the way the wet
//    street shows the sky (the weather shader reads `hallLight`).
// Batches share materials with the surface (the diet merged them), so the underground gets copies,
// one set for the hall and one for the shafts, which stay under the sky. Lights are left alone.
function finishBunker(root, textures, hallFrame, hallAcross) {
  const detail = [...textures].find((texture) => texture.name === "panel_detail.png");
  if (!hallFrame || !detail) return 0;
  const copies = { hall: new Map(), shaft: new Map() };
  const finish = (material, hall) => {
    if (!material.isMeshStandardMaterial) return material;
    if (material.emissiveIntensity > 1 && material.emissive.getHex() !== 0) return material;
    const plain = !material.map;
    const ground = isGroundName(material.name);
    if (!plain && !hall) return material;
    const set = hall ? copies.hall : copies.shaft;
    let copy = set.get(material);
    if (!copy) {
      copy = material.clone();
      copy.name = material.name; // the weather pass sorts materials by name
      copy.userData = { ...material.userData };
      if (plain) {
        copy.userData.weatherProfile = "recipe";
        copy.userData.panelDetail = {
          map: detail,
          axis: hallFrame.axis,
          across: hallAcross,
          tile: 4,
          // the sealed floor takes only a broad sheen from the probe: one probe has no parallax,
          // and a sharp reflection of it would put the lights in the wrong place. The sharp picture
          // of the room comes from the planar mirror (hallMirror below).
          gloss: ground ? 0.8 : 1,
          rough: ground ? 0.5 : 0,
        };
      }
      if (hall) {
        copy.userData.interior = true;
        copy.userData.keepEnvIntensity = true;
        // [how much of the probe's colour the ambient light keeps, ambient gain, reflection gain,
        // how much colour the reflection keeps]: one probe stands for the whole hall, so its
        // ambient is mostly neutral, or a room far from the acid strips would still be lit acid.
        copy.userData.hallLight = ground ? [0.35, 1, 0.2, 0.4] : [0.35, 1.5, 1, 1];
        // The polished resin floor: how much of the planar mirror it shows
        // (src/campus-weather/puddle-reflection.js, drawn at the hall floor while the camera is inside).
        if (ground) copy.userData.hallMirror = 0.9;
      }
      set.set(material, copy);
    }
    return copy;
  };
  root.traverse((object) => {
    if (!object.isMesh || !/^play[hu]/.test(object.name)) return;
    const hall = object.name.startsWith("playh");
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => finish(material, hall))
      : finish(object.material, hall);
  });
  return copies.hall.size + copies.shaft.size;
}

export function addCampusOriginalSolids(mapConfig) {
  // Solids the export cannot know about. None today: the one that stood here (a 35 x 31 m block
  // from the original campus, north of the N1 research station) covered open ground once the
  // station was rebuilt, and walled off the walk around its north side.
  const solids = [];
  for (const box of solids) {
    if (mapConfig.colliders.some((entry) => entry.id === box.id)) continue;
    mapConfig.colliders.push(box);
  }
}

export async function createCampusLevel(context) {
  const started = performance.now();
  const [glb, map, ballistic, nav] = campusFiles();
  const [gltf, mapText, ballisticData, navBuffer] = await Promise.all([
    loadBuffer(glb).then((buffer) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, "")),
    loadBuffer(map).then((buffer) => new TextDecoder().decode(buffer)),
    loadBuffer(ballistic).then(decodeBallistic),
    loadOptionalBuffer(nav),
  ]);
  const mapConfig = JSON.parse(mapText);
  const bakedNav = attachBakedNav(mapConfig, mapText, navBuffer);
  addCampusOriginalSolids(mapConfig);
  plainNormals(gltf.scene);
  // Cells are static and exported in world space, so the cut boxes apply to them directly.
  gltf.scene.traverse((object) => {
    if (object.isMesh && !object.isInstancedMesh) carveGeometry(object.geometry);
  });
  const bakedScenery = bakeInstancedScenery(gltf.scene);
  const root = new Group();
  root.name = "campus-level";
  root.add(gltf.scene);
  context.scene.add(root);
  root.updateMatrixWorld(true);
  const worldBounds = mapConfig.bounds || CAMPUS_ARENA;
  const query = createCampusFloorQuery(mapConfig, worldBounds);
  const stats = {
    meshes: 0,
    instanceGroups: 0,
    instances: 0,
    triangles: 0,
    shadowCasters: 0,
    materials: 0,
    floorCells: query.cellCount,
  };
  const materials = new Set(),
    textures = new Set(),
    geometries = new Set();
  // The underground stadium (V10) sits below the yard: its roof must shadow the
  // hall, and the hall must receive, or the low sun lights it through the slab.
  const stadium = mapConfig.undergroundStadium
    ? new Box3(
        new Vector3(...mapConfig.undergroundStadium.min),
        new Vector3(...mapConfig.undergroundStadium.max),
      )
    : null;
  if (stadium && mapConfig.undergroundStadium.probe)
    stadium.probe = mapConfig.undergroundStadium.probe; // where the renderer captures the hall's ambient light
  const reach = sunReach(mapConfig.undergroundStadium);
  const shadowBounds = new Box3(
    new Vector3(...reach.cast.min),
    new Vector3(...reach.cast.max),
  );
  const receiverBounds = new Box3(
    new Vector3(...reach.receive.min),
    new Vector3(...reach.receive.max),
  );
  const meshBounds = new Box3();
  const maxAnisotropy = Math.min(
    4,
    context.render.renderer.capabilities.getMaxAnisotropy(),
  );
  root.traverse((object) => {
    if (object.isMesh) {
      stats.meshes++;
      geometries.add(object.geometry);
      object.geometry.computeBoundingBox();
      object.geometry.computeBoundingSphere();
      if (object.isInstancedMesh) {
        object.computeBoundingBox();
        object.computeBoundingSphere();
        stats.instanceGroups++;
        stats.instances += object.count;
      }
      meshBounds
        .copy(
          object.isInstancedMesh
            ? object.boundingBox
            : object.geometry.boundingBox,
        )
        .applyMatrix4(object.matrixWorld);
      object.userData.campusBounds = meshBounds.clone();
      const mats = Array.isArray(object.material)
        ? object.material
        : [object.material];
      // Preserve the export's cells and tree instances; shadowing far foliage
      // would redraw most of the campus without affecting the arena's light.
      // A batch merged by scripts/diet-map.mjs carries the answer of the batches it was made from.
      const told = object.userData.sunReach;
      object.castShadow =
        (told ? told.cast : meshBounds.intersectsBox(shadowBounds)) &&
        mats.some((m) => !castsNoShadowName(m.name));
      object.receiveShadow = told
        ? told.receive
        : meshBounds.intersectsBox(receiverBounds);
      if (object.castShadow) stats.shadowCasters++;
      const copies = object.isInstancedMesh ? object.count : 1;
      stats.triangles +=
        ((object.geometry.index?.count ||
          object.geometry.attributes.position.count) /
          3) *
        copies;
      for (const material of mats) {
        materials.add(material);
        for (const texture of Object.values(material))
          if (texture?.isTexture && !textures.has(texture)) {
            textures.add(texture);
            texture.anisotropy = maxAnisotropy;
          }
        if (material.transmission > 0) material.transmission = 0;
      }
    }
    // Every object is static. Enemies, particles and supply indicators live in
    // their own dynamic groups and are not frozen here.
    object.matrixAutoUpdate = false;
  });
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    object.matrixWorldAutoUpdate = false;
  });
  stats.materials = materials.size;
  stats.bakedTrees = bakedScenery.trees;

  // Underground visibility sets. The export names the batches inside the hall shell "playh..." and the
  // shafts and corridors around it "playu...". The hall is sealed under the yard: from inside it no
  // surface batch can be on screen, and from above ground no hall batch can, so each set is switched
  // off as a whole by where the camera is. The shafts are seen from both sides and always drawn.
  const hallFrame = mapConfig.undergroundStadium?.hall || null;
  // the hall's short axis, east-positive; older exports give the long axis only
  const hallAcross =
    hallFrame &&
    (hallFrame.across ||
      (hallFrame.axis[1] >= 0
        ? [hallFrame.axis[1], -hallFrame.axis[0]]
        : [-hallFrame.axis[1], hallFrame.axis[0]]));
  const hallMeshes = [],
    surfaceMeshes = [];
  if (hallFrame)
    root.traverse((object) => {
      if (!object.isMesh) return;
      if (object.name.startsWith("playh")) {
        hallMeshes.push(object);
        if (object.castShadow) stats.shadowCasters--;
        object.castShadow = false; // the roof slab above shadows all of it
      } else if (!object.name.startsWith("playu")) surfaceMeshes.push(object);
    });
  stats.hallMeshes = hallMeshes.length;
  stats.bunkerFinishes = finishBunker(root, textures, hallFrame, hallAcross);
  // Outside `root`: nothing that walks the level's meshes (weather materials, visibility) sees them.
  const shadowProxies = buildShadowProxies(root);
  context.scene.add(shadowProxies);
  stats.shadowProxies = shadowProxies.children.length;
  // The hall without power (a hunt after the Boss's first death, src/raid/raid.js): its probe, its
  // walls' share of it and its lamps go down to `power`, and the lamps turn to embers. The lamps'
  // materials are shared with the surface, so this holds only while the camera is down there.
  let power = 1, applied = 1, poweredOf = null;
  const EMBER = new Color(0xff2412), LAMP_LEFT = 0.13;
  function applyPower(level) {
    if (level === applied) return;
    applied = level;
    if (!poweredOf) {
      // first use: by now the weather pass and the probe have set their strengths
      poweredOf = new Map();
      root.traverse((mesh) => {
        if (!mesh.isMesh || !/^play[hu]/.test(mesh.name)) return;
        for (const material of [mesh.material].flat()) {
          if (poweredOf.has(material)) continue;
          const lamp = Boolean(material.emissive) && material.emissiveIntensity > 0 && material.emissive.getHex() !== 0;
          poweredOf.set(material, {
            lamp, env: material.envMapIntensity, glow: material.emissiveIntensity,
            emissive: lamp ? material.emissive.clone() : null, colour: material.isMeshBasicMaterial ? material.color.clone() : null,
          });
        }
      });
    }
    for (const [material, was] of poweredOf) {
      if (was.env !== undefined) material.envMapIntensity = was.env * level;
      if (was.colour) material.color.copy(was.colour).multiplyScalar(level);
      if (!was.lamp) continue;
      const out = 1 - level;
      material.emissive.copy(was.emissive).lerp(EMBER, out);
      material.emissiveIntensity = was.glow * level ** 2 + Math.min(LAMP_LEFT, was.glow) * out;
    }
    if (context.render?.power) context.render.power.hall = level;
  }
  const FOOT_EYE = -8.4; // between the eye of a body in a gate room (-4) and at a rope's foot (-12)
  const visibility = { inHall: false, hall: true, surface: true };
  // 3v3 对抗 closes the world around an arena for a whole match (src/raid/skirmish-arena.js), with
  // every bunker gate shut. `sealed` says which side of the gates no eye can then be on:
  //   "surface"  the arena is the bunker (hall, shafts and corridors up to the gates). The frame
  //              is treated as inside the hall wherever the camera is down there (no sun shadow
  //              map, the hall's probe, the floor's mirror), and from a shaft only the surface
  //              batches that close the shafts in are drawn (`shaftCover`): the corridors behind
  //              the west doors are roofed by the terrace above them, which is a surface batch.
  //   "hall"     the arena is on the surface: the hall is never on screen
  // null: a match that opens the gates, where the camera's position decides (below).
  let sealed = null,
    shaftCover = null, // Set of surface meshes, while sealed === "surface"
    surfaceSet = 2; // which surface batches are switched on: 0 none, 1 shaftCover, 2 all
  // arena: { cull: "surface" | "hall", shafts?: [{ minX, maxX, minZ, maxZ }] } or null.
  // shafts: where the arena reaches outside the hall's shell, as boxes on the map.
  function cullArena(arena) {
    sealed = arena?.cull === "surface" || arena?.cull === "hall" ? arena.cull : null;
    shaftCover = null;
    surfaceSet = -1; // whatever comes next is applied afresh
    if (sealed !== "surface") return;
    shaftCover = new Set();
    const box = new Box3();
    for (const mesh of surfaceMeshes) {
      // an instanced batch (the trees) is as wide as its instances
      const local = mesh.isInstancedMesh
        ? (mesh.boundingBox || (mesh.computeBoundingBox(), mesh.boundingBox))
        : (mesh.geometry.boundingBox || (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox));
      box.copy(local).applyMatrix4(mesh.matrixWorld);
      if ((arena.shafts || []).some((shaft) => box.max.x > shaft.minX && box.min.x < shaft.maxX && box.max.z > shaft.minZ && box.min.z < shaft.maxZ))
        shaftCover.add(mesh);
    }
    stats.shaftCover = shaftCover.size;
  }
  function updateVisibility(camera, showAll = false) {
    if (!hallFrame) return;
    const p = camera.position;
    const dx = p.x - hallFrame.centre[0],
      dz = p.z - hallFrame.centre[1];
    const s = dx * hallFrame.axis[0] + dz * hallFrame.axis[1],
      r = dx * hallAcross[0] + dz * hallAcross[1];
    const within = (margin) =>
      s > hallFrame.s[0] - margin &&
      s < hallFrame.s[1] + margin &&
      r > hallFrame.r[0] - margin &&
      r < hallFrame.r[1] + margin;
    // inside the shell and under the roof: the surface is out of sight
    const inShell = !showAll && p.y < hallFrame.top - 0.6 && within(0.5);
    // The entrances (tools/map/shaft_works.py) come in two rooms one over the other, joined by the
    // rope's chute alone. No line of sight leads from the gate room into the hall, nor from the
    // chamber at the foot out to the surface: above FOOT_EYE the hall is off, below it the surface.
    const atFoot = !showAll && p.y < FOOT_EYE && within(16);
    const inHall = inShell || atFoot || (!showAll && sealed === "surface");
    const hall = showAll || sealed === "surface" || inShell || (sealed !== "hall" && atFoot);
    visibility.inHall = inHall;
    applyPower(inHall ? power : 1);
    if (hall !== visibility.hall) {
      visibility.hall = hall;
      for (const mesh of hallMeshes) mesh.visible = hall;
    }
    // The surface: none of it from inside the shell, all of it from outside the hall; from the
    // shafts of a sealed bunker only what closes them in.
    const surface = inShell || atFoot ? 0 : inHall ? 1 : 2;
    if (surface !== surfaceSet) {
      surfaceSet = surface;
      visibility.surface = surface === 2;
      for (const mesh of surfaceMeshes) mesh.visible = surface === 2 || (surface === 1 && shaftCover.has(mesh));
    }
  }

  const choose = (x, z, maxY = 1, search = 3) =>
    query.findSupport(x, z, maxY, 0.38, search);
  const playerPos = choose(-88, -14, 1, 5) || choose(-98, -48, 1, 3);
  if (!playerPos) throw new Error("Campus arena has no supported player spawn");
  const enemySpawns = [];
  const groundCandidates = [
    [-98, -48],
    [-100, -12],
    [-88, 20],
    [-61, 20],
    [-39, 12],
    [-58, -49],
    [-96, 3],
    [-74, -15],
    [-59, -22],
    [-36, -30],
    [-80, -50],
    [-54, 14],
    [-53, -44.34, 5.08],
    [-64.25, -41.55, 7.45],
    [-49.5, -44, 8.58],
    [-33.5, -40, 8.58],
    [-90.1, -45.5, 9.7],
    [-55.9, -45.5, 9.7],
    [-90.1, -21.4, 9.7],
    [-55.9, -21.4, 9.7],
    [-82, -33.5, 9.7],
  ];
  for (let i = 0; i < groundCandidates.length; i++) {
    const [x, z, maxY = 1] = groundCandidates[i];
    const pos = choose(x, z, maxY, i >= 12 ? 0.5 : 2.5);
    if (pos && (i < 12 || pos.y > 3))
      enemySpawns.push({
        type: "ground",
        pos,
        zone: pos.y > 3 ? "upper" : "yard",
        spawnRadius: 0,
      });
  }
  for (const [x, z, y] of [
    [-96, -42, 8],
    [-94, 15, 9],
    [-59, 17, 10],
    [-32, -24, 12],
    [-49, -49, 14],
    [-76, -14, 9],
  ]) {
    if (query.isClear(x, y, z, 0.8, 2))
      enemySpawns.push({
        type: "air",
        pos: new Vector3(x, y, z),
        zone: "yard",
        spawnRadius: 0,
      });
  }
  // Cover samples sit beside the already exported sorting stations, rather
  // than adding another collection of collision boxes to the map.
  const coverPoints = [];
  for (const [x, z] of [
    [-91, -16],
    [-93.2, -28],
    [-83, -31],
    [-79.8, -39],
    [-76.5, -20],
    [-67, -25],
    [-84, 9],
    [-77, 7],
    [-88, -4],
    [-68, 12],
    [-59, 6],
    [-72, -7],
    [-51, 10],
    [-43, -4],
    [-56, -13],
  ]) {
    const pos = choose(x, z, 1, 2);
    if (pos) coverPoints.push(pos);
  }
  const supplyRoot = new Group();
  supplyRoot.name = "campus-supplies";
  context.scene.add(supplyRoot);
  const supplyGeometry = new BoxGeometry(0.86, 0.48, 0.58);
  const markGeometry = new BoxGeometry(0.12, 0.018, 0.42);
  const supplyMaterials = [],
    supplyPoints = [];
  for (const [i, x, z, kind, label, color] of [
    [0, -89, -14, "health", "医疗补给", 0x79dbc1],
    [1, -56, 15, "ammo", "弹药补给", 0xffbc60],
  ]) {
    const pos = choose(x, z, 1, 3);
    if (!pos) continue;
    const object = new Group();
    object.name = `supply-${kind}`;
    object.position.copy(pos);
    const material = new MeshStandardMaterial({
      color: 0x283d3b,
      metalness: 0.35,
      roughness: 0.34,
    });
    const markMaterial = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.6,
      roughness: 0.4,
    });
    supplyMaterials.push(material, markMaterial);
    const crate = new Mesh(supplyGeometry, material);
    crate.position.y = 0.24;
    crate.castShadow = crate.receiveShadow = true;
    object.add(crate);
    for (const angle of kind === "health" ? [0, Math.PI / 2] : [Math.PI / 2]) {
      const mark = new Mesh(markGeometry, markMaterial);
      mark.position.y = 0.49;
      mark.rotation.y = angle;
      object.add(mark);
    }
    object.userData.supply = kind;
    supplyRoot.add(object);
    // Supply cases are pickup markers, not movement obstacles.
    supplyPoints.push({
      id: `campus-${kind}-${i}`,
      label,
      kind,
      pos: pos.clone(),
      radius: 2.1,
      object,
    });
  }
  const groundField = createCampusGroundField(query, worldBounds);
  enemySpawns.push(...groundField);
  const { playerStarts, gates, shafts, hall, lootPoints } = createCampusRaidPoints(query);
  supplyPoints.push(...lootPoints);
  stats.loadedMs = performance.now() - started;
  stats.enemySpawns = enemySpawns.length;
  stats.groundField = groundField.length;
  stats.originalMap = true;
  stats.bakedNav = bakedNav;
  stats.lootFixtures = supplyPoints.length;
  console.info("[campus] level", stats);
  return {
    root,
    // 0..1: how much of its light the bunker hall has. 1 is as built.
    setHallPower(level) { power = Math.max(0.01, Math.min(1, level)); },
    mapConfig,
    ballisticData,
    arena: worldBounds,
    arenaBounds: worldBounds,
    playerStart: playerStarts[0] || { pos: playerPos, yaw: -Math.PI / 2 },
    playerStarts,
    gates,
    shafts,
    hall,
    enemySpawns,
    coverPoints,
    supplyPoints,
    ladders: (mapConfig.ladders || []).filter(
      (ladder) =>
        [ladder.x, ladder.exitX].every(
          (x) => x > worldBounds.minX && x < worldBounds.maxX,
        ) &&
        [ladder.z, ladder.exitZ].every(
          (z) => z > worldBounds.minZ && z < worldBounds.maxZ,
        ),
    ),
    objectives: [],
    zones: [
      { name: "yard", min: [-103, -54], max: [-28, 24] },
      { name: "upper", min: [-93, -53], max: [-28, -19] },
      { name: "b12", min: [-28, 24], max: [120, 126] },
      { name: "north", min: [-60, -150], max: [100, -54] },
    ],
    // Rain, reverb, interior reflections and volumetric dust key off box 0.
    interiorBoxes: stadium
      ? [new Box3(stadium.min.clone(), stadium.max.clone().setY(-0.45))]
      : [],
    skylights: [],
    shedLights: [],
    placed: [],
    vantage: {
      stairsFoot: new Vector3(-53, 0.45, -32.3),
      roof: new Vector3(-53, 8.5, -44),
    },
    cinematicPath: [
      { pos: [-92, 6.8, 18], look: [-72, 1.2, -20] },
      { pos: [-62, 10, -18], look: [-52, 3, -42] },
      { pos: [-32, 13, -44], look: [-70, 3, -28] },
    ],
    sampleFloor: query.sampleFloor,
    isSpawnClear: query.isClear,
    groundSurfaceAt: () => "concrete",
    stats,
    visibility,
    hallFloor: hallFrame ? HALL.floor : null,
    updateVisibility,
    cullArena,
    update() {},
    dispose() {
      context.scene.remove(root, supplyRoot, shadowProxies);
      for (const proxy of shadowProxies.children) {
        proxy.geometry.dispose();
        proxy.material.dispose();
      }
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      supplyGeometry.dispose();
      markGeometry.dispose();
      for (const material of supplyMaterials) material.dispose();
    },
  };
}
