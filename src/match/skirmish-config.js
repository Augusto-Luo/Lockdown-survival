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
  { id: "bounty", name: "赏金撤离", line: "3V3 · 精英 → 密钥 → Boss → 撤离", code: "BOUNTY EXTRACTION" },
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
  // forgiving the gun is: the pistol before the SMG, the rifle before the two-shell shotgun, the
  // burst rifle before the volley rifle, the DMR before the coil gun that has to be charged. The
  // match is won with a kill from the last one.
  ladder: ["magnum", "bully", "m77", "wstr", "twin_tap", "b33", "longshot", "zeus"],
  // Every step up the ladder also hands each member of the squad one of these, drawn once for the squad.
  gifts: ["frag", "flashbang"],

  // Arenas. `ring`: [x, z] corners, a convex polygon (the fence slides bodies along its edges).
  // The bunker has no ring: its walls and the eight shut gates are the limit, and its spawns are
  // read off the hall at run time (src/raid/skirmish-arena.js), never written down here.
  arenas: {
    bunker: { id: "bunker", name: "地下掩体", code: "BUNKER HALL", line: "地下大厅 · 八道闸门全程封闭" },
    tower: {
      id: "tower", name: "信号塔区", code: "RELAY YARD", line: "信号阵列场 · 中继塔 · 环廊高台",
      // The array yard (W1) out to the far kerb of the central avenue, so the relay tower and the
      // avenue's cover are in: the west edge is the cliff the map ends on, the north and south
      // edges are the yard's own, the east edge is the avenue's east kerb.
      ring: [[-109.8, -76.1], [-21.3, -97.0], [-1.7, 2.9], [-86.2, 23.1]],
      // Where a squad is put down: the yard's north-west and south-east corners.
      spawnHints: [[-88, -62], [-22, -8]],
    },
  },
  arenaDefault: "bunker",

  // Spawns found at run time: a squad's three places, `edge` metres or more inside the arena, the
  // two squads `apart` metres or more from each other in a straight line and joined on foot.
  // shaftReach / shaftMargin: how far from a gate the bunker arena's shafts and corridors are
  // looked for, and the room left around them (the surface batches over them stay drawn).
  // clear: somebody comes back at their squad's own end unless a rival stands this close to it
  // and the other end is clearer.
  spawn: { edge: 4, apart: 45, band: 16, shaftReach: 30, shaftMargin: 8, clear: 18 },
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
