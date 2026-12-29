// Where a hunt can be searched. Nothing here is a crate put down for the purpose: every entry is a
// lid, a door, a drawer or a shelf box on something the map already has (src/raid/stash-models.js
// draws the part that opens, src/world/loot-cuts.js the hole behind it). Pure data and arithmetic:
// safe to import from Node.
//
//   at      middle of the face that opens: the top of a crate, the front of a locker. It lies on the
//           map's own surface, and the ring that marks it (src/ui/interact-rings.js) sits here.
//   out     from the thing towards whoever is searching it, a unit vector on the ground [x, z]
//   stash   how it opens: "lid" upwards, "door" sideways, "drawer" outwards, "tote" a box on a shelf
//   size    [width, height, depth] of the part that opens, seen from where one stands. A lid's height
//           is how deep the case is under it; for the others depth goes into the thing.
//   indoor  under a roof, the parking decks included
//   paint   colour of the thing it belongs to (PAINTS in src/raid/stash-models.js)
//
// Measured on the export with the game's own rays; tests/loot-spots.test.mjs checks each of them
// against the map as shipped, so a rebuilt room that moves its furniture fails there.
export const LOOT_SPOTS = [
  // S1, the west hall
  { id: "hall-locker", label: "更衣柜", tier: "medical", stash: "door", at: [-71.548, 1.62, 62.594], out: [0.976, -0.217], size: [0.62, 0.8, 0.24], indoor: true, paint: "dark" },
  { id: "hall-crate-acid", label: "04 号货箱", tier: "ammo", stash: "lid", at: [-72.214, 1.58, 39.097], out: [0.216, 0.976], size: [0.96, 0.17, 0.7], indoor: true, paint: "acid" },
  { id: "hall-top-crate", label: "21 号货箱", tier: "military", stash: "lid", at: [-63.818, 9.5, 36.288], out: [0.216, 0.976], size: [0.84, 0.17, 0.62], indoor: true, paint: "acid" },
  // S1, the workshop
  { id: "shop-loft-crate", label: "45 号货箱", tier: "ammo", stash: "lid", at: [-68.84, 5.5, 86.548], out: [0.199, 0.98], size: [0.84, 0.17, 0.62], indoor: true, paint: "acid" },
  { id: "shop-line", label: "流水线周转箱", tier: "salvage", stash: "drawer", at: [-46.709, 1.56, 83.946], out: [0.197, 0.98], size: [0.7, 0.3, 0.36], indoor: true, paint: "acid" },
  // S1, the undercroft below the hub
  { id: "under-shelf", label: "底层货架箱", tier: "supply", stash: "tote", at: [-29.966, 0.91, 58.639], out: [0.977, -0.215], size: [0.62, 0.66, 0.7], indoor: true, paint: "acid" },
  // C1 and E2, the gallery and the dispatch hall at its end
  { id: "gallery-crate", label: "17 号货箱", tier: "ammo", stash: "lid", at: [-0.002, 9.3, 53.631], out: [-0.208, -0.978], size: [0.76, 0.17, 0.56], indoor: true, paint: "acid" },
  { id: "dispatch-line", label: "调度线货箱", tier: "medical", stash: "drawer", at: [22.03, 9.63, 43.78], out: [0.211, 0.977], size: [0.86, 0.34, 0.36], indoor: true, paint: "acid" },
  { id: "dispatch-case", label: "41 号货箱", tier: "military", stash: "lid", at: [29.541, 9.5, 32.468], out: [0.208, 0.978], size: [0.84, 0.17, 0.62], indoor: true, paint: "bone" },
  // E1, the control hall
  { id: "ctrl-rack-west", label: "7 号机柜", tier: "military", stash: "door", at: [38.79, 6.42, -28.911], out: [0.2, 0.98], size: [0.66, 0.8, 0.24], indoor: true, paint: "black" },
  { id: "ctrl-desk-front", label: "前排操作台", tier: "medical", stash: "drawer", at: [36.886, 6.2, -2.513], out: [-0.2, -0.98], size: [0.72, 0.22, 0.36], indoor: true, paint: "black" },
  { id: "ctrl-gallery-rack", label: "廊道机柜", tier: "military", stash: "door", at: [31.33, 10.7, -17.177], out: [0.2, 0.98], size: [0.66, 0.8, 0.24], indoor: true, paint: "black" },
  // N2, the research station: two in each arm, one either side of the wall between its rooms
  { id: "station-optics-case", label: "光学仪器柜", tier: "salvage", stash: "lid", at: [28.281, 7.45, -96.562], out: [-0.978, 0.208], size: [0.84, 0.17, 0.5], indoor: true, paint: "frost" },
  { id: "station-optics-bench", label: "光学工作台", tier: "supply", stash: "drawer", at: [23.153, 7.27, -116.737], out: [-0.978, 0.208], size: [0.62, 0.3, 0.36], indoor: true, paint: "frost" },
  { id: "station-locker", label: "实验室更衣柜", tier: "medical", stash: "door", at: [35.042, 8.05, -65.629], out: [0.309, -0.951], size: [0.55, 0.84, 0.24], indoor: true, paint: "indigo" },
  { id: "station-cold-rack", label: "样本冷柜", tier: "medical", stash: "door", at: [64.339, 7.75, -66.674], out: [-0.309, 0.951], size: [0.66, 0.8, 0.24], indoor: true, paint: "frost" },
  { id: "station-node-rack", label: "31 号机柜", tier: "military", stash: "door", at: [11.911, 7.85, -60.09], out: [-0.669, -0.743], size: [0.66, 0.8, 0.24], indoor: true, paint: "frost" },
  { id: "station-watch-desk", label: "值班台", tier: "salvage", stash: "drawer", at: [1.074, 7.08, -52.593], out: [0.669, 0.743], size: [0.72, 0.22, 0.36], indoor: true, paint: "frost" },
  // E3, the parking decks: service doors in the columns, on both levels
  { id: "deck-column-n", label: "立柱消防柜", tier: "medical", stash: "door", at: [88.641, 1.99, -27.03], out: [0.966, -0.259], size: [0.4, 0.62, 0.2], indoor: true, paint: "concrete" },
  { id: "deck-column-up", label: "上层立柱柜", tier: "ammo", stash: "door", at: [107.176, 5.38, -40.249], out: [-0.966, 0.259], size: [0.4, 0.62, 0.2], indoor: true, paint: "concrete" },
  { id: "deck-column-s", label: "立柱配电柜", tier: "salvage", stash: "door", at: [115.852, 1.99, 23.452], out: [-0.966, 0.259], size: [0.4, 0.62, 0.2], indoor: true, paint: "concrete" },
  { id: "deck-column-e", label: "上层消防柜", tier: "supply", stash: "door", at: [114.205, 5.38, 7.391], out: [-0.966, 0.259], size: [0.4, 0.62, 0.2], indoor: true, paint: "concrete" },
  // Out of doors, for the parts of the map with no rooms: what stands there already, and four access
  // hatches in the open ground where nothing does (W3, E4, S2)
  { id: "north-crate", label: "76 号货箱", tier: "supply", stash: "lid", at: [44.852, 1.76, -129.918], out: [-0.342, -0.94], size: [1, 0.17, 0.7], indoor: false, paint: "acid" },
  { id: "north-container", label: "货场货柜", tier: "military", stash: "door", at: [17.621, 1.7, -147.414], out: [-0.342, -0.94], size: [0.8, 1, 0.24], indoor: false, paint: "bone" },
  { id: "spine-module", label: "步道设备箱", tier: "supply", stash: "lid", at: [-40.138, 1.49, -95.715], out: [0.978, -0.208], size: [0.9, 0.17, 0.48], indoor: false, paint: "white" },
  { id: "scrap-crate", label: "99 号货箱", tier: "salvage", stash: "lid", at: [-66.255, 1.66, -69.534], out: [0.233, 0.972], size: [1, 0.17, 0.72], indoor: false, paint: "lime" },
  { id: "grove-hatch", label: "检修井", tier: "supply", stash: "lid", at: [-62, 0.46, -112], out: [1, 0], size: [0.86, 0.17, 0.62], indoor: false, paint: "iron" },
  { id: "tree-hatch", label: "林带检修井", tier: "medical", stash: "lid", at: [112, 0.46, 84], out: [-1, 0], size: [0.86, 0.17, 0.62], indoor: false, paint: "iron" },
  { id: "garden-hatch", label: "东路检修井", tier: "supply", stash: "lid", at: [96, 0.46, 100], out: [0, 1], size: [0.86, 0.17, 0.62], indoor: false, paint: "iron" },
  { id: "south-hatch", label: "南路检修井", tier: "ammo", stash: "lid", at: [44, 0.46, 103], out: [0, -1], size: [0.86, 0.17, 0.62], indoor: false, paint: "iron" },
  { id: "plinth-door", label: "基座检修门", tier: "ammo", stash: "door", at: [99.249, 1.42, 56.4], out: [0.943, -0.332], size: [0.62, 0.74, 0.24], indoor: false, paint: "frost" },
  { id: "garden-pillar", label: "门柱检修门", tier: "supply", stash: "door", at: [1.3, 1.5, 105.394], out: [0, -1], size: [0.62, 0.8, 0.24], indoor: false, paint: "slate" },
  // UG, the bunker: a room each
  { id: "bunker-ring-crate", label: "环廊货箱", tier: "ammo", stash: "lid", at: [-101.22, -12.68, -50.59], out: [1, 0], size: [0.9, 0.17, 0.66], indoor: true, paint: "grey" },
  { id: "bunker-core-rack", label: "核心库机柜", tier: "military", stash: "door", at: [-95.307, -12.45, -56.314], out: [0.231, 0.973], size: [0.7, 0.84, 0.24], indoor: true, paint: "ink" },
  { id: "bunker-lab", label: "实验室药柜", tier: "medical", stash: "door", at: [-72.234, -12.45, -54.801], out: [-0.231, -0.973], size: [0.7, 0.84, 0.24], indoor: true, paint: "white" },
  { id: "bunker-server", label: "服务器机柜", tier: "military", stash: "door", at: [-85.75, -12.45, -40.282], out: [-0.973, 0.231], size: [0.7, 0.84, 0.24], indoor: true, paint: "black" },
  { id: "bunker-locker", label: "营房储物柜", tier: "medical", stash: "door", at: [-75.139, -12.5, -6.83], out: [0.973, -0.231], size: [0.6, 0.84, 0.24], indoor: true, paint: "ink" },
  { id: "bunker-power", label: "配电室货箱", tier: "ammo", stash: "lid", at: [-52.57, -12.68, -20.29], out: [0, 1], size: [0.9, 0.17, 0.66], indoor: true, paint: "grey" },
  { id: "bunker-control", label: "6 号机柜", tier: "salvage", stash: "door", at: [-57.182, -12.45, -48.094], out: [-0.973, 0.231], size: [0.7, 0.84, 0.24], indoor: true, paint: "black" },
  { id: "bunker-dock", label: "装卸台货箱", tier: "supply", stash: "lid", at: [-59.77, -11.48, 16], out: [1, 0], size: [0.9, 0.17, 0.66], indoor: true, paint: "grey" },
];

export const STAND = { near: 0.7, far: 1.3, step: 0.05, radius: 0.38 };

/**
 * Where the one searching stands: the nearest clear floor in front of the spot, or null.
 * query: createCampusFloorQuery (src/world/campus-level.js).
 */
export function standAt(query, { at, out, stash }) {
  // a lid can be searched over the edge of what it is on; the floor is never above a front
  const maxY = at[1] + (stash === "lid" ? 0.45 : 0.05);
  for (let reach = STAND.near; reach <= STAND.far + 1e-6; reach += STAND.step) {
    const pos = query.supported(at[0] + out[0] * reach, at[2] + out[1] * reach, maxY, STAND.radius);
    if (pos && query.isClear(pos.x, pos.y, pos.z, 0.4, 1.8)) return pos;
  }
  return null;
}

/**
 * The frame everything about a spot is built in (its cover, the hole behind it, what lies inside):
 * the panel that opens, seen square on. x runs to the right, y up the panel, z out of it; a lid lies
 * on its back, so its y runs away from whoever stands there. Axes are unit vectors in the world.
 */
export function panelOf({ at, out, size, stash }) {
  const [ox, oz] = out, [w, h, d] = size, lid = stash === "lid";
  return {
    at,
    x: [oz, 0, -ox],
    y: lid ? [-ox, 0, -oz] : [0, 1, 0],
    z: lid ? [0, 1, 0] : [ox, 0, oz],
    w, h: lid ? d : h, depth: lid ? h : d,
  };
}
