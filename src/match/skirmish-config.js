// 3v3 对抗 (skirmish): the numbers of the weapon-ladder mode, next to BOUNTY's. Pure data and small
// pure functions: safe to import from Node unit tests.
//
// A skirmish is the two squads and nothing else: no garrison, no bounty, no keys, no way out, and
// nobody stays dead. A squad shares one weapon ladder: every kill puts the whole squad on the next
// gun, and the squad that kills with the last gun takes the match. The fight stays inside one
// arena, a closed part of the map.
import { BOUNTY } from "./bounty-config.js";
import { itemDef } from "../raid/items.js";

export const MODES = [
  { id: "bounty", name: "赏金撤离", line: "3V3 · 限时猎杀", code: "BOUNTY EXTRACTION" },
  { id: "skirmish", name: "3v3 对抗", line: "3V3 · 武器升级制 · 无 AI 守军", code: "SQUAD ARMS RACE" },
];

export const SKIRMISH = {
  matchSeconds: 600, // the match's clock; when it runs out the squad further up the ladder has it
  freezeSeconds: 4, // "预备": everyone stands at their spawn, nobody moves or fires
  respawnSeconds: 5, // dead to back at an end of the arena
  shieldSeconds: 2, // cannot be hurt for this long after coming back
  killsPerLevel: 1, // kills a squad needs on a gun before it moves to the next
  killsOptions: [1, 2, 3],

  // The ladder, weakest first, by the guns' tiers (src/raid/items.js) and inside a tier by how
  // forgiving the gun is: the pistol before the SMG; the revolver, then the rifle, then the lever
  // gun that is fired shot by shot, then the two-shell shotgun; the burst rifle before the volley
  // rifle, the DMR before the coil gun that has to be charged. The match is won with a kill from the
  // last one.
  ladder: ["magnum", "bully", "revolver", "m77", "lever", "wstr", "twin_tap", "b33", "longshot", "zeus"],
  // Every step up the ladder also hands each member of the squad one of these, drawn once for the squad.
  gifts: ["frag", "flashbang"],

  // Arenas. `ring`: [x, z] corners, a convex polygon (the fence slides bodies along its edges).
  // The bunker and the station have no ring: walls and shut gates are the limit. Nobody's spawn is
  // written down here: they are read off the level at run time (src/raid/skirmish-arena.js).
  arenas: {
    bunker: { id: "bunker", name: "地下掩体", code: "BUNKER HALL", line: "地下大厅 · 四道闸门全程封闭" },
    tower: {
      id: "tower", name: "中继塔工地", code: "RELAY WORKS", line: "二教围院 · 中继塔 · 脚手架平台",
      // The relay tower (E2, at about x 51, z 30) and the three wings that stand round its court:
      // B08b to the west, B08 to the south, B08c to the east, the street in front of them to the
      // north. Drawn on the campus grid (13 degrees off the compass); the west edge leaves the
      // ground stair and the last metres of the cloud ladder in, the others run 4-6 m outside the
      // wings' far faces.
      ring: [[8.6, 10.3], [88.4, -8.6], [106.1, 66.4], [26.3, 85.2]],
      // The floors a squad is put down on: the street ("1 楼") and the deck level ("2 楼": the
      // tower's deck, the scaffold decks, the cloud ladder), by height above the map's datum.
      floors: [{ id: "ground", y: [-1.5, 1.6], sites: 5, apart: 24 }, { id: "deck", y: [7.5, 10.6], sites: 4, apart: 14 }],
    },
    // The research station (N1), all of it indoors: three arms off a hub, the stairs under them shut
    // off at the foot (src/world/station-rooms.js). It has no power, and that is the point of it: this is
    // the one arena with torches. `dark` says so. It needs little of the map, so it comes with a pack of
    // its own (`pack`, src/world/map-packs.js): a page that has not loaded the campus loads only that.
    station: {
      id: "station", name: "研究站", code: "RESEARCH STATION", line: "全室内 · 断电无照明，按 L 开手电 · 外门全程封闭",
      dark: true, pack: "station",
    },
  },
  arenaDefault: "bunker",

  // Spawns found at run time: a squad's three places, `edge` metres or more inside the arena, the
  // two squads `apart` metres or more from each other in a straight line and joined on foot.
  // shaftReach / shaftMargin: how far from a gate the bunker arena's shafts and corridors are
  // looked for, and the room left around them (the surface batches over them stay drawn).
  // clear: somebody comes back at their squad's own end unless a rival stands this close to it
  // and the other end is clearer; in an arena with more than two places to come back at (the
  // tower court's floors) at any of them that no rival stands this close to.
  // roomy: nav nodes within 3.5 m on the same level before a spot is tried as a squad's place.
  spawn: { edge: 4, apart: 45, band: 16, shaftReach: 30, shaftMargin: 8, clear: 18, roomy: 26 },
};

export const arenaDef = (id) => SKIRMISH.arenas[id] || SKIRMISH.arenas[SKIRMISH.arenaDefault];
export const modeDef = (id) => MODES.find((mode) => mode.id === id) || MODES[0];
export const isSkirmish = (configOrSettings) => configOrSettings?.mode === "skirmish";

// A rung of the ladder as the player reads it: { id, name, tier }.
export const ladderDef = (index, ladder = SKIRMISH.ladder) => {
  const id = ladder[Math.max(0, Math.min(ladder.length - 1, index | 0))], def = itemDef(id);
  return { id, name: def?.name || id, tier: def?.tier || 1 };
};
// Kills a squad needs from an empty ladder to the win.
export const killsToWin = (killsPerLevel = SKIRMISH.killsPerLevel, ladder = SKIRMISH.ladder) => killsPerLevel * ladder.length;

// The rules a skirmish runs on: BOUNTY's squads and kits with the ladder's numbers on top.
export function skirmishConfig(settings = {}, base = BOUNTY) {
  const kills = Number(settings.killsPerLevel);
  const killsPerLevel = SKIRMISH.killsOptions.includes(kills) ? kills : SKIRMISH.killsPerLevel;
  return {
    ...base,
    mode: "skirmish",
    arena: arenaDef(settings.arena).id,
    matchSeconds: SKIRMISH.matchSeconds,
    protectSeconds: 0, // the freeze before the match is the protection
    skirmish: { ...SKIRMISH, killsPerLevel },
  };
}

// True when the corners turn one way all round (the fence needs a convex ring).
export function isConvex(ring) {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], c = ring[(i + 2) % ring.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return sign !== 0;
}
