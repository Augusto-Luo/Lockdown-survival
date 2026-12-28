// Bounty extraction rules in one place. Pure data: safe to import from Node unit tests.
// The shape of BOUNTY is a contract between the rules (bounty-rules.js), the match flow
// (src/raid/raid.js), the bot director (src/enemies/hunter-bots.js) and the UI. Tune the numbers,
// keep the keys.

export const BOUNTY = {
  // One clock for the whole map. It starts short; every time core brought to an injection post gives
  // everybody `injectSeconds` more, whoever did it. There are three cores a match, so it cannot run
  // past `maxSeconds`. Out of time, both squads lose.
  clock: { startSeconds: 270, injectSeconds: 150, maxSeconds: 720 },
  protectSeconds: 6, // no damage right after insertion

  // Two teams of three (3v3): the room's two squads (src/net/room.js). A slot's archetype is a key
  // of `archetypes`; "player" and "mate" are the seats a first human and its bot mate default to
  // (a sentinel and a vanguard when no human sits there), so both squads field one of each bot by
  // default. Any human may sit in either squad, so no squad is "yours" by name.
  teams: [
    { id: "alpha", name: "苍狼", callsign: "WOLF", members: ["player", "mate", "vulture"] },
    // Opens on the nearest Mini-Boss: the vanguard goes in, the sentinel covers, the vulture reads the
    // echo posts it passes.
    { id: "hounds", name: "猎犬", callsign: "HOUND", members: ["vanguard", "sentinel", "vulture"], opening: "elite" },
  ],
  mateDefault: "vanguard",
  teamStartDistance: 110, // metres between two teams' insertion points, at least

  // Hard-wired bot characters. `kit` is a KITS id (src/raid/kits.js): the gear is fixed too.
  // `profile` is the ENEMY_DIFFICULTY row that supplies health, armour and marksmanship.
  archetypes: {
    vanguard: {
      name: "先锋", kit: "breacher", profile: "heavy",
      trait: "直奔最近的目标，第一个冲进去",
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
      trait: "贴着先锋侧翼打，不先招惹成群的敌人",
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
  // The whole garrison waits hanging in the air (src/enemies/hanging.js). A hit wakes one; so does a
  // hunter within `near` metres (`lair`: of the Boss's squad) that has a clear line to it, or within
  // `touch` whatever stands between. It takes along its squad and everyone within `spread` metres and
  // `level` metres of height, `stagger` seconds later (least, most). `height`: metres of air under
  // its feet (least, most), less where a ceiling comes sooner (`headroom` below it). `jolt`: seconds
  // it stays up, rigid and shrieking, before it drops at `gravity`; `ready`: seconds after it lands before it can fire.
  hanging: { height: [1.5, 4.6], headroom: 0.25, near: 14, lair: 20, touch: 4, level: 5, spread: 18,
    stagger: [0.12, 0.75], jolt: 0.34, gravity: 17, ready: 0.45 },

  // Surface: one Mini-Boss and its two guards per zone (art book codes). Each carries a time core.
  // `titles`: who leads a stronghold, dealt anew every match. `beats` and `colour` are the one
  // language everything about it speaks: its lamps, its guards' dots, the pulse it gives off, its
  // core, and what an echo post plays about it. The name is only ever on the body and in the line
  // that says what killed you.
  elites: {
    zones: ["N1", "W1", "E2"], clearOfStart: 60, noticeRange: 25,
    titles: [
      { id: "matin", name: "晨钟", colour: 0xffb03a, beats: 1 },
      { id: "nightjar", name: "夜枭", colour: 0xff4fd0, beats: 2 },
      { id: "tide", name: "潮汐", colour: 0x35e0ff, beats: 3 },
    ],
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
    // `leader`: a Mini-Boss next to its grade's plain row (src/enemies/difficulty.js).
    leader: { health: 1.25, shield: 1.15 },
    watch: 0.65,
    reply: { time: 10, hold: 30, margin: 8, duck: 1.8, rest: 6, spread: 1.5 },
    upper: { minY: 2.5, areas: [{ slot: "W1", zones: ["W1", "C1"] }, { slot: "E2", zones: ["E3"] }] },
  },
  // A time core lies where its Mini-Boss fell. One hunter carries `carry` at most, drops it going
  // down, and picking it up does nothing for the clock: it has to be held into an injection post
  // outside a bunker entrance. The squad that does it is also shown which way the next hunt lies.
  pickup: { seconds: 1, range: 2.4 },
  timeCore: { carry: 1, injectSeconds: 4, range: 2.6 },
  // Echo posts: `count` of them on the surface, dealt by the seed, on no map. Read (a hold), one
  // sweeps a band of light over the `sectors`-th of the compass its answer lies in and beats out who
  // it is: the nearest Mini-Boss still up, else the nearest gate. `bands`: metres that count as near
  // and as middling. Once per squad and post. Metres: `apart` from each other, `clearOfStart`,
  // `clearOfElites`, `clearOfExits`.
  echo: { count: 6, readSeconds: 2.5, range: 2.4, showSeconds: 4, sectors: 8, bands: [70, 150],
    apart: 48, clearOfStart: 28, clearOfElites: 34, clearOfExits: 24 },
  // A living Mini-Boss gives itself away every `every` seconds (least, most): a low pulse heard
  // `range` metres off, from a point up to `jitter` metres beside it.
  pulse: { every: [17, 23], range: 120, jitter: 15 },
  // A squad's right to leave, in halves: three diamonds of two. A part in a Mini-Boss's death (at
  // least `share` of the damage it took from the squads in its last `window` seconds) is worth `kill`,
  // an echo post read `echo`. Both squads can have had a part in the same one.
  permit: { halves: 6, kill: 2, echo: 1, share: 0.15, window: 30 },
  // Once it may leave, a squad hears its way out: a tick every `far[1]` seconds from `far[0]` metres
  // on, closing up to `near[1]` at `near[0]`. The ring on the ground only shows within `ring` metres.
  beacon: { far: [200, 3], near: [5, 0.25], ring: 12 },
  // Anyone can work the terminal at any bunker door; every door opens `openSeconds` later, for
  // everyone and for good. It cannot be stopped.
  // Four gates: the east ones stand on the -1 landing of each street shaft (y -3.6), with
  // the street door and the first flight open, and ground lower than `belowY` is behind them. The
  // west ones shut the cliff doors on the sunken terrace at terrace level, and say themselves which
  // passage is behind them (src/match/gates.js). Past a gate the way on is a rope (src/world/ropes.js).
  gate: { operateSeconds: 1.5, openSeconds: 20, range: 2.8, belowY: -3.8 },

  // Underground: the Boss squad and the one bounty. The lair is dealt in the cold store, the core
  // vault or the dock, on a spot with `lairClear` metres of open floor around it: the rooms are full
  // of cover, and the squad's formation bends round what is left (src/raid/spawning.js).
  lairZone: "UG",
  lairClear: 1.6,
  // The Boss dies twice. Emptied the first time it cannot be hurt and drops nothing: it draws its
  // light in for `chargeSeconds`, then stands somewhere else in the same room, `shiftMin` metres or
  // more away, and the bunker's power is gone for good. The second time it has `health` of its hit
  // points, no shield, moves `speed` times as fast, changes ground every `reposition` seconds and
  // roars every `roar` (least, most); that death gives up the core.
  boss: { chargeSeconds: 3, shiftMin: 12, health: 0.6, speed: 1.25, reposition: [6, 9], roar: [12, 16], roarNear: 25, roarFar: 70 },
  bounty: { pickupSeconds: 1.5, range: 2.4 },
  // The bunker without power: `embers` of its light is left. In it everybody but the Boss is noticed
  // at `sight` of the usual distance, unless their torch is lit or they fired in the last `loud` seconds.
  blackout: { embers: 0.06, fadeSeconds: 0.35, sight: 0.6, loud: 2 },
  // The torch (L): off until switched on, never runs out. Chances are per event, except `sprint`
  // (per second). A disturbance is one of strobe, swing (degrees off, and seconds back) or dim; it
  // never takes the light below `floor`, always ends by itself, and leaves `immune` seconds of peace.
  torch: {
    floor: 0.15, immune: 2.5,
    fire: { chance: 0.03, does: ["strobe"] },
    hurt: { chance: 0.35, does: ["strobe", "swing"] },
    jump: { chance: 0.1, does: ["dim"] },
    sprint: { chance: 0.06, does: ["swing"] },
    land: { chance: 0.2, hard: 0.45, hardSpeed: 9, does: ["swing+dim"] },
    roar: { chance: 1, far: 0.6, does: ["strobe+dim"] },
    strobe: [0.4, 0.9], dim: 1.2, swing: { degrees: [12, 25], back: 0.6 },
  },
  // One way out per team, on the surface. Only a squad that has earned its leave can use it; for the
  // other nothing happens there, and nothing says why. The carrier comes up out of the
  // bunker by any of its doors and runs for it. Kept `clearOfShafts` from every door, so one squad
  // cannot hold a door and the way out at once, and within `nearShafts` of the nearest, so every
  // team has a fair run; `clearOfElites` from the strongholds, the straight run from the nearest
  // door `clearRun` off them, and `apart` from each other. Metres.
  extraction: { seconds: 10, radius: 3.6, clearOfShafts: 75, nearShafts: 135, clearOfElites: 40, clearRun: 30, apart: 70 },
  // crawlSpeed: metres a second a downed hunter drags itself along, whatever it carries
  downed: { bleedSeconds: 30, reviveSeconds: 4, reviveRange: 2.4, reviveHealth: 40, revives: 1, grace: 1.5, crawlSpeed: 1.0 },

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

export const BOUNTY_NAMES = { boss: "核心", core: "时核" };
// The only words the game itself says about what to do.
export const HUNT_LINE = "猎杀封锁区里的东西。";

export const titleDef = (id, config = BOUNTY) => config.elites.titles.find((title) => title.id === id) || null;

