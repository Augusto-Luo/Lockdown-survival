// 3v3 对抗 (skirmish): the numbers of the round-based mode, next to BOUNTY's. Pure data and small
// pure functions: safe to import from Node unit tests.
//
// A skirmish is the two squads and nothing else: no garrison, no bounty, no keys, no way out. A
// round is won by leaving nobody of the other squad standing; the first squad to `roundsToWin`
// rounds takes the match. The fight stays inside one arena, a closed part of the map.
import { BOUNTY } from "./bounty-config.js";

export const MODES = [
  { id: "bounty", name: "赏金撤离", line: "3V3 · 精英 → 密钥 → Boss → 撤离", code: "BOUNTY EXTRACTION" },
  { id: "skirmish", name: "3v3 对抗", line: "3V3 · 回合制歼灭 · 无 AI 守军", code: "SQUAD SKIRMISH" },
];

export const SKIRMISH = {
  roundSeconds: 150, // a round's clock; when it runs out the squads are counted (see timeUp below)
  freezeSeconds: 4, // "预备": everyone stands at their spawn, nobody moves or fires
  resultSeconds: 4, // the round's result stays up this long before the next round is dealt
  roundsToWin: 3,
  roundsOptions: [2, 3, 4],
  capExtra: 2, // a match is at most 2N + capExtra rounds: then most rounds wins, else a draw
  vitalsMargin: 0.5, // health + armour closer than this at time-out is a drawn round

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
      // Where a squad is put down: the yard's north-west and south-east corners, swapped each round.
      spawnHints: [[-88, -62], [-22, -8]],
    },
  },
  arenaDefault: "bunker",

  // Spawns found at run time: a squad's three places, `edge` metres or more inside the arena, the
  // two squads `apart` metres or more from each other in a straight line and joined on foot.
  // shaftReach / shaftMargin: how far from a gate the bunker arena's shafts and corridors are
  // looked for, and the room left around them (the surface batches over them stay drawn).
  spawn: { edge: 4, apart: 45, band: 16, shaftReach: 30, shaftMargin: 8 },
};

export const arenaDef = (id) => SKIRMISH.arenas[id] || SKIRMISH.arenas[SKIRMISH.arenaDefault];
export const modeDef = (id) => MODES.find((mode) => mode.id === id) || MODES[0];
export const isSkirmish = (configOrSettings) => configOrSettings?.mode === "skirmish";

// At most this many rounds are played, drawn ones included.
export const roundCap = (roundsToWin, extra = SKIRMISH.capExtra) => roundsToWin * 2 + extra;

// The rules a skirmish runs on: BOUNTY's squads, kits and down/revive numbers with the round
// numbers on top. `matchSeconds` is a round's clock, for anything that reads a clock length.
export function skirmishConfig(settings = {}, base = BOUNTY) {
  const rounds = Number(settings.roundsToWin);
  const roundsToWin = SKIRMISH.roundsOptions.includes(rounds) ? rounds : SKIRMISH.roundsToWin;
  return {
    ...base,
    mode: "skirmish",
    arena: arenaDef(settings.arena).id,
    matchSeconds: SKIRMISH.roundSeconds,
    protectSeconds: 0, // the freeze before each round is the protection
    skirmish: { ...SKIRMISH, roundsToWin, cap: roundCap(roundsToWin) },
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
