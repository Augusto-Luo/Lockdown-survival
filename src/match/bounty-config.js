// Bounty extraction rules in one place. Pure data: safe to import from Node unit tests.
// The shape of BOUNTY is a contract between the rules (bounty-rules.js), the match flow
// (src/raid/raid.js), the bot director (src/enemies/hunter-bots.js) and the UI. Tune the numbers,
// keep the keys.

export const BOUNTY = {
  matchSeconds: 1200, // nobody out with the bounty by then: a draw, nobody wins
  protectSeconds: 6, // no damage right after insertion

  // Two teams of three (3v3): the room's two squads (src/net/room.js). A slot's archetype is a key
  // of `archetypes`; "player" and "mate" are the seats a first human and its bot mate default to
  // (a sentinel and a vanguard when no human sits there), so both squads field one of each bot by
  // default. Any human may sit in either squad, so no squad is "yours" by name.
  teams: [
    { id: "alpha", name: "苍狼", callsign: "WOLF", members: ["player", "mate", "vulture"] },
    // Opens on the nearest elite: the vanguard goes in, the sentinel covers, the vulture loots on the
    // way. Opens the gate as soon as it holds a key.
    { id: "hounds", name: "猎犬", callsign: "HOUND", members: ["vanguard", "sentinel", "vulture"], opening: "elite" },
  ],
  mateDefault: "vanguard",
  teamStartDistance: 110, // metres between two teams' insertion points, at least

  // Hard-wired bot characters. `kit` is a KITS id (src/raid/kits.js): the gear is fixed too.
  // `profile` is the ENEMY_DIFFICULTY row that supplies health, armour and marksmanship.
  archetypes: {
    vanguard: {
      name: "先锋", kit: "breacher", profile: "heavy",
      trait: "直奔最近的目标，第一个冲进去，听到播报就追",
      follow: [4, 9], // metres kept from the player when it is the player's mate
      engage: [3, 14], // preferred fighting distance
    },
    sentinel: {
      name: "哨兵", kit: "assault", profile: "raider",
      trait: "隔着 25–45 米架枪，被贴近就后撤换位",
      follow: [14, 26],
      engage: [25, 45],
      retreatWithin: 12,
    },
    vulture: {
      name: "秃鹫", kit: "recon", profile: "scav",
      trait: "贴着先锋侧翼打，路上顺手搜容器，不先惹 Boss 小队",
      follow: [6, 12],
      engage: [6, 20],
    },
  },

  // The garrison is hostile to every team. An elite squad holds each surface stronghold, the Boss
  // squad holds the hall underground, patrols roam the surface.
  garrison: {
    bossSquad: ["boss", "guard", "guard", "guard"],
    eliteSquad: ["elite", "guard", "guard"],
    patrols: 6,
    patrolMix: [["scav", 0.6], ["raider", 0.4]],
    patrolClearOfStart: 40, // metres from any team's insertion point
    // The Boss throws to push whoever it is fighting out of cover (src/enemies/hunter-bots.js): a
    // frag where they stand, a flashbang ahead of a push. `first`: seconds into a fight before the
    // first one. `every`: seconds between two of the same kind. `gap`: seconds between any two.
    // `range`: metres to the target. `clear`: no guard of its own this near the landing point.
    // `memory`: seconds it keeps throwing at where it last saw a target that has ducked away.
    bossThrows: {
      first: 2.5, gap: 4, memory: 5,
      frag: { every: 9, range: [7, 30], clear: 6.5 },
      flashbang: { every: 13, range: [5, 22], clear: 4 },
    },
  },

  // Surface: one elite squad per zone (art book codes). `keys` of them carry a gate key; which ones
  // is never announced. A team learns a stronghold is already cleared only from `noticeRange`.
  elites: {
    zones: ["N1", "W1", "E2"], keys: 2, clearOfStart: 60, noticeRange: 25,
    // One stronghold a match stands on a raised floor (`minY` metres up or more) instead of the
    // street: in the array yard that is its gantries, roof ring and the relay tower beside it; on
    // the east side the squad leaves E2 for the upper deck of the car park next door. `slot` is the
    // stronghold that moves, `zones` where its raised floors are.
    // An elite squad keeps a short watch: it notices at this share of its profile's sight range.
    // Hit from beyond that, the whole squad learns where the shot came from. For `time` seconds
    // after the last such hit (longer while it still has the shooter in view, `hold` at most) it
    // sees and shoots that far (`margin` metres past the shooter, up to its pursuit range), goes
    // to cover for `duck` seconds first (at most once every `rest`), and past its watch its
    // rounds scatter `spread` times wider.
    watch: 0.65,
    reply: { time: 10, hold: 30, margin: 8, duck: 1.8, rest: 6, spread: 1.5 },
    upper: { minY: 2.5, areas: [{ slot: "W1", zones: ["W1", "C1"] }, { slot: "E2", zones: ["E3"] }] },
  },
  // Keys and perk chips lie where the elite fell. Nothing about them is broadcast.
  pickup: { seconds: 1, range: 2.4 },
  // A key goes into the terminal at any bunker door; every door opens `openSeconds` later, for
  // everyone and for good. The countdown cannot be stopped and is announced without a place.
  // Four gates, one key: the east ones stand on the -1 landing of each street shaft (y -3.6), with
  // the street door and the first flight open, and ground lower than `belowY` is behind them. The
  // west ones shut the cliff doors on the sunken terrace at terrace level, and say themselves which
  // passage is behind them (src/match/gates.js). Past a gate the way on is a rope (src/world/ropes.js).
  gate: { insertSeconds: 1.5, openSeconds: 20, range: 2.8, belowY: -3.8 },

  // Underground: the Boss squad and the one bounty. The lair is dealt in the cold store, the core
  // vault or the dock, on a spot with `lairClear` metres of open floor around it: the rooms are full
  // of cover, and the squad's formation bends round what is left (src/raid/spawning.js).
  lairZone: "UG",
  lairClear: 1.6,
  bounty: { pickupSeconds: 1.5, range: 2.4, revealEvery: 5 },
  // One way out per team, on the surface, shown to that team only: the carrier comes up out of the
  // bunker by any of its doors and runs for it. Kept `clearOfShafts` from every door, so one squad
  // cannot hold a door and the way out at once, and within `nearShafts` of the nearest, so every
  // team has a fair run; `clearOfElites` from the strongholds, the straight run from the nearest
  // door `clearRun` off them, and `apart` from each other. Metres.
  extraction: { seconds: 10, radius: 3.6, clearOfShafts: 75, nearShafts: 135, clearOfElites: 40, clearRun: 30, apart: 70 },
  // crawlSpeed: metres a second a downed hunter drags itself along, whatever it carries
  downed: { bleedSeconds: 30, reviveSeconds: 4, reviveRange: 2.4, reviveHealth: 40, revives: 1, grace: 1.5, crawlSpeed: 1.0 },

  // Dropped by an elite as a chip; picking it up gives the perk to the whole team for the match.
  // Different perks stack, the same one does not. Each stronghold shows its perk on the map.
  perks: {
    swift: { name: "疾行", line: "移动速度 +8%", speed: 0.08 },
    plating: { name: "硬化", line: "受到的伤害 −12%", damageTaken: -0.12 },
    hands: { name: "快手", line: "换弹、治疗、修甲用时 −20%", handling: -0.2 },
    heart: { name: "强心", line: "倒地多撑 15 秒，被救起回 70 生命", bleedBonus: 15, reviveHealth: 70 },
  },

  // Thrown with G. Numbers for src/weapons/throwables.js; the items are in src/raid/items.js.
  throwables: {
    flashbang: { fuse: 1.6, radius: 14, blindMax: 3.5, blindMin: 0.6, facingAway: 0.5, botBlind: [2, 3] },
    frag: { fuse: 2.2, radius: 6, damage: 110 },
    speed: 17, lob: 0.22, gravity: 14, bounce: 0.38, cooldown: 0.9,
    // A squad bot runs from a hostile frag about to land within `radius` metres of it, to `clear`
    // metres away at `speed`; it notices `react` seconds (least, most) after the throw.
    dodge: { radius: 7.5, clear: 10, speed: 4.4, react: [0.15, 0.4] },
    // The player's throw (src/weapons/throw-action.js): wind-up (pin and arm back, the grenade
    // leaves at its end), stagger (the follow-through: nothing can be done), then recovery (the
    // gun comes back up). The gun cannot fire, aim, reload or switch at any point; the legs are
    // free: full speed, sprint and jump throughout.
    motion: {
      windup: { flashbang: 0.38, frag: 0.5 },
      stagger: 0.2,
      recovery: 0.36,
    },
  },

  // Container loot tier (0 outskirts, 1 contested, 2 hot) per art book zone; "UG" is the stadium.
  zoneTiers: { N1: 2, N2: 1, C1: 1, W1: 2, W2: 0, W3: 0, E1: 1, E2: 2, E3: 1, E4: 0, S1: 1, S2: 0, UG: 2 },
};

export const BOUNTY_NAMES = { boss: "赏金核心", key: "闸门密钥", chip: "特性芯片" };
