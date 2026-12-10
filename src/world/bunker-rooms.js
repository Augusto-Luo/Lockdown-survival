// The rooms of the underground bunker (地下掩体), the hall under the array yard. Pure data and maths:
// safe to import from Node unit tests.
//
// Everything is in the hall's own frame, because the hall sits ~13.7 deg off the game axes (the same
// frame as map.json's undergroundStadium.hall and tools/map/ug_layout.py):
//   s  along the long axis, north (-) to south (+)
//   r  across it, west wall (-) to east wall (+)
// Partitions are 4.2 m high with 3 m doors. Between the west and the east gallery lie, north to
// south, the cold store, the workshop and the lab either side of the north spine, the core vault with
// the pump room and the control room on its flanks, the barracks and the power room either side of
// the south spine, and the loading dock with its 1.2 m deck.
export const HALL = {
  centre: [-72.698, -32.491],
  axis: [0.2309, 0.973], // s
  across: [0.973, -0.2309], // r
  s: [-49.47, 51.73], // inner wall faces
  r: [-25.4, 26.47],
  floor: -13.6,
  top: -1.0, // underside of the roof
};

const RA = -19.5, RB = 20.5; // inner edges of the west and east galleries
const RC = 13; // half width of the core vault
const SP = 2.5; // half width of the spine corridors
const SN = -30, SCN = -13, SCS = 13, SS = 31; // cold store | workshop, lab | vault | barracks, power | dock
const [S0, S1] = HALL.s, [R0, R1] = HALL.r;

// lair: a Boss squad can hold the room (src/world/campus-level.js samples its floor for the lair).
export const BUNKER_ROOMS = [
  { code: "UG-N", name: "北库", s: [S0, SN], r: [RA, RB], lair: true },
  { code: "UG-1", name: "机修间", s: [SN, SCN], r: [RA, -SP] },
  { code: "UG-2", name: "实验室", s: [SN, SCN], r: [SP, RB] },
  { code: "UG-5", name: "泵房", s: [SCN, SCS], r: [RA, -RC] },
  { code: "UG-C", name: "核心库", s: [SCN, SCS], r: [-RC, RC], lair: true },
  { code: "UG-6", name: "中控室", s: [SCN, SCS], r: [RC, RB] },
  { code: "UG-3", name: "营房", s: [SCS, SS], r: [RA, -SP] },
  { code: "UG-4", name: "配电室", s: [SCS, SS], r: [SP, RB] },
  { code: "UG-S", name: "装卸坞", s: [SS, S1], r: [RA, RB], lair: true },
  { code: "UG-W", name: "西廊", s: [S0, S1], r: [R0, RA] },
  { code: "UG-E", name: "东廊", s: [S0, S1], r: [RB, R1] },
  { code: "UG-A", name: "北中轴", s: [SN, SCN], r: [-SP, SP] },
  { code: "UG-B", name: "南中轴", s: [SCS, SS], r: [-SP, SP] },
];

export function hallFrame(x, z) {
  const dx = x - HALL.centre[0], dz = z - HALL.centre[1];
  return { s: dx * HALL.axis[0] + dz * HALL.axis[1], r: dx * HALL.across[0] + dz * HALL.across[1] };
}

export function hallPoint(s, r) {
  return [HALL.centre[0] + HALL.axis[0] * s + HALL.across[0] * r, HALL.centre[1] + HALL.axis[1] * s + HALL.across[1] * r];
}

// The room a point on the hall floor (or the dock deck) is in; null outside the hall shell or above it.
export function bunkerRoomAt(x, z, y = HALL.floor) {
  if (y > HALL.top - 4) return null;
  const { s, r } = hallFrame(x, z);
  if (s < S0 || s > S1 || r < R0 || r > R1) return null;
  return BUNKER_ROOMS.find((room) => s >= room.s[0] && s < room.s[1] && r >= room.r[0] && r < room.r[1]) || null;
}
