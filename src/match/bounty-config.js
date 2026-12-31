// Bounty extraction rules in one place. Pure data: safe to import from Node unit tests.
// The shape of BOUNTY is a contract between the rules (bounty-rules.js), the match flow
// (src/raid/raid.js), the bot director (src/enemies/hunter-bots.js) and the UI. Tune the numbers,
// keep the keys.

export const BOUNTY = {
  // One clock for the whole map. It starts short; every Mini-Boss with a time core that falls gives
  // everybody `eliteSeconds` more, whoever killed it, and the Boss `bossSeconds` when it falls for good.
  // Nothing else does: not a core picked up or given, not an echo post, not the squad that comes down
  // on a beacon. Out of time, whoever is still there and has no beacon running loses.
  clock: { startSeconds: 270, eliteSeconds: 150, bossSeconds: 60 },
  // A squad that leaves without the Boss's core takes its time cores along into the next hunt:
  // `perCore` seconds each, added up over hunts left that way in a row, `max` at most. A hunt lost or
  // won outright empties it. The room keeps it (src/net/room.js); the better of the two squads'
  // goes onto the shared clock of the next hunt. Whoever got out that way also goes in again with what
  // they came out with (src/match/kept-gear.js).
  carryover: { perCore: 60, max: 150 },
  // The weather of a hunt: as it is now up to `from` seconds in, blue hour from `to` on.
  dusk: { from: 75, to: 450 },
  protectSeconds: 6, // no damage right after insertion

  // Two teams of three (3v3): the room's two squads (src/net/room.js). A slot's archetype is a key
  // of `archetypes`; "player" and "mate" are the seats a first human and its bot mate default to
  // (a sentinel and a vanguard when no human sits there), so both squads field one of each bot by
  // default. Any human may sit in either squad, so no squad is "yours" by name.
  teams: [
    { id: "alpha", name: "苍狼", callsign: "WOLF", members: ["player", "mate", "vulture"] },
    // Opens on the nearest Mini-Boss: the vanguard goes in, the sentinel covers, the vulture keeps to its side.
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

  // The garrison is hostile to every team. An elite squad holds each stronghold, the Boss squad holds
  // the hall underground, patrols roam the surface. `eliteApart`: metres (least, most) an elite squad's
  // guards hang from their leader, and at least the least from each other.
  garrison: {
    bossSquad: ["boss", "guard", "guard", "guard"],
    eliteSquad: ["elite", "guard", "guard"],
    eliteApart: [5.5, 9],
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

  // The Mini-Bosses, each with two guards and a time core. `opening` of them are there from the
  // start, in rooms drawn from all over the site (src/world/indoor-spots.js), `apart` metres from
  // each other and `clearOfStart` from both insertions; with a chance of `streets` one of them holds
  // the open ground of one of `zones` (art book codes) instead. A room of the research station is drawn
  // as often as `station` rooms elsewhere, whenever a Mini-Boss gets one. The last one is not there until
  // `later.after` cores have been found (taken off the ground by somebody): then it hangs in some room
  // `later.clear` metres or more from every human (their bot mates do not count), from nobody's side
  // less than `later.unseen`, and `later.apart` from the Mini-Bosses still alive. A core that somebody leaves the match with comes back the same way,
  // on a new Mini-Boss of its colour, as long as there is a human left to look for it.
  // `titles`: who leads a stronghold, dealt anew every match. `beats` and `colour` are the one
  // language everything about it speaks: its lamps, its guards' dots, its core, and what an echo post
  // plays about it. The name is only ever on the body and in the line that says what killed you.
  elites: {
    opening: 2, apart: 60, clearOfStart: 60, noticeRange: 25,
    zones: ["N1", "W1", "E2"], streets: 0.35, station: 4,
    later: { after: 2, clear: 90, unseen: 25, apart: 40 },
    titles: [
      { id: "matin", name: "晨钟", colour: 0xffb03a, beats: 1 },
      { id: "nightjar", name: "夜枭", colour: 0xff4fd0, beats: 2 },
      { id: "tide", name: "潮汐", colour: 0x35e0ff, beats: 3 },
    ],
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
  },
  // Strays: something to shoot at on the way. Small squads of the lowest grades hang in rooms a
  // Mini-Boss could have had and has not, and leave nothing behind when they fall. `opening` squads
  // are there from the start, `clearOfStart` metres from both insertions; `again` seconds (least,
  // most) after the last of a squad fell another turns up in a room none has been in yet, as long as
  // the Boss lives. Never on anybody: `clear` metres or more from every hunter of either squad, and
  // where none of them could see it come. `squads`: what they are made of, one as likely as the next.
  // `spread`: metres they hang apart (least, most). Metres: `apart` from each other, `clearOfElites`
  // (those there by then: the last one may turn up in a room they already have).
  strays: {
    opening: 5, again: [40, 70],
    squads: [["scav", "scav"], ["scav", "scav", "scav"], ["scav", "scav", "raider"]],
    spread: [3, 6], apart: 35, clearOfStart: 50, clear: 60, clearOfElites: 30,
  },
  // A time core lies where its Mini-Boss fell, in the box that is left of it: a player takes it out
  // of there (`reach`: how much further off than `range` the core may be from who opens the box), a
  // bot holds for `seconds`. It takes up a cell of a player's pack like anything else, and whoever
  // has room may carry several; going down drops them all. It does nothing for the clock any more: the
  // time came with the kill.
  // What it is for: it wakes one echo post for each squad that has it in its hands, and three of them
  // open the bunker.
  pickup: { seconds: 1, range: 2.4, reach: 2.2 },
  // Echo posts: one in every building (src/world/indoor-spots.js), on a wall, a console or a control
  // panel in there, dealt by the seed; with a chance of `station` a second one in the research station.
  // Within `marked` metres of one a player has it on the HUD, through walls and all. Woken (a hold of
  // `wakeSeconds`) it throws up a hologram for `showSeconds`: the site in miniature and one exact place on it,
  // where a time core is that this squad has not got. That is the nearest living Mini-Boss, first one
  // the squad has not been shown yet; with none alive the nearest core that lies about or is on
  // somebody of the other squad, where it is at that moment; and with none of those, no place at all.
  // A squad wakes each post once and no more. It takes a chance to do it: `free` of them for each
  // squad to begin with, whoever of it uses them, and one more from every time core, for each squad
  // once, in the hands of whoever has it on them. A core's is used before a free one.
  // In the world a post is given away by a glint, `glint.lasts` seconds long, every `glint.every` (least,
  // most), seen from `glint.range` metres.
  // Metres, as far as the building has a place for it: `apart` from each other, `clearOfStart`,
  // `clearOfElites`, `clearOfExits`.
  echo: { wakeSeconds: 2.5, free: 1, range: 2.4, showSeconds: 7, marked: 45, unmarked: 47, station: 0.7,
    glint: { every: [4.5, 8], lasts: 0.55, range: 34 },
    apart: 40, clearOfStart: 24, clearOfElites: 30, clearOfExits: 24 },
  // The terminals at the bunker doors take time cores, and nothing else does: one at a time, a hold of
  // `giveSeconds` each, at any of them, from either squad. All of them count together and show the same
  // lamps, one in the colour of every core given. What is given is gone. With the last of the `needs`
  // in, every door opens `openSeconds` later, for everyone and for good. It cannot be stopped.
  // Four gates: the east ones stand on the -1 landing of each street shaft (y -3.6), with
  // the street door and the first flight open, and ground lower than `belowY` is behind them. The
  // west ones shut the cliff doors on the sunken terrace at terrace level, and say themselves which
  // passage is behind them (src/match/gates.js). Past a gate the way on is a rope (src/world/ropes.js).
  gate: { needs: 3, giveSeconds: 2.5, openSeconds: 20, range: 2.8, belowY: -3.8 },

  // Underground: the Boss squad and the one bounty. The lair is dealt in the cold store, the core
  // vault or the dock, on a spot with `lairClear` metres of open floor around it: the rooms are full
  // of cover, and the squad's formation bends round what is left (src/raid/spawning.js).
  lairZone: "UG",
  lairClear: 1.6,
  // The Boss dies twice. Emptied the first time it cannot be hurt and drops nothing: it draws its
  // light in for `chargeSeconds`, then stands in some other part of the bunker, `shiftMin` metres or
  // more from where it first stood and from where it fell, and the bunker's power is gone for good.
  // For `settle` seconds it keeps still and quiet there and starts nothing, unless it is hit or
  // somebody comes within `touch` metres: time to get used to the dark. Then it roars and comes
  // looking. The second time it has `health` of its hit points, no shield, moves `speed` times as
  // fast, changes ground every `reposition` seconds and roars every `roar` (least, most); that death
  // gives up the core.
  boss: { chargeSeconds: 3, shiftMin: 35, settle: 14, touch: 7, health: 0.6, speed: 1.25, reposition: [6, 9], roar: [12, 16], roarNear: 25, roarFar: 70 },
  bounty: { pickupSeconds: 1.5, range: 2.4 },
  // The bunker without power: none of its light is left, lamps and all. Whoever has no torch on makes
  // out what is within `glow` metres of them and nothing else (src/raid/torches.js). In it, and in the
  // research station, which never had any, squad bots notice others at `sight` of the usual distance,
  // unless their torch is lit or they fired in the last `loud` seconds. The garrison sees as ever.
  blackout: { fadeSeconds: 0.35, glow: 1, sight: 0.35, loud: 2 },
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
  // One way out per team, on the surface: a beacon. A squad that has had a time core in its hands (or
  // the Boss's) sees its own on its maps from then on and can start it, a hold of `operateSeconds`
  // within `range`. Nobody is told where the other squad's is; who comes across it may start that one
  // just as well. It then runs for `seconds` whatever happens, the match's clock included; whoever of
  // the squad that started it is within `radius` metres of it when it is through leaves, on their feet
  // or down, with all they carry. The rest stay in the match and may start one again. Starting it
  // brings `drop` down around it as long as the Boss is alive: a Mini-Boss without a time core and its
  // guards, `ring` metres from it (least, most), awake, from `height` metres up.
  // `lift`: how they leave (src/raid/ascent.js). For `pull` seconds the light draws them in, then it
  // takes them up `rise` metres, and after `seconds` in all they are gone.
  // Kept `clearOfShafts` from every bunker door, so one squad cannot hold a door and the way out at
  // once, and within `nearShafts` of the nearest, so every team has a fair run; `clearOfElites` from
  // the strongholds, the straight run from the nearest door `clearRun` off them, and `apart` from
  // each other. Metres.
  extraction: { seconds: 50, operateSeconds: 1.5, range: 2.6, radius: 7,
    lift: { seconds: 2.8, pull: 1, rise: 24 },
    drop: { squad: ["elite", "guard", "guard"], name: "拾荒主教", colour: 0xff3b2f, ring: [9, 17], height: 30, after: [0.6, 2.2] },
    clearOfShafts: 75, nearShafts: 135, clearOfElites: 40, clearRun: 30, apart: 70 },
  // crawlSpeed: metres a second a downed hunter drags itself along, whatever it carries
  downed: { bleedSeconds: 30, reviveSeconds: 4, reviveRange: 2.4, reviveHealth: 40, revives: 1, grace: 1.5, crawlSpeed: 1.0 },

  // Thrown with G. Numbers for src/weapons/throwables.js; the items are in src/raid/items.js.
  throwables: {
    // `daze` (src/combat/blast.js): [least, most], at the edge and at the grenade.
    flashbang: { fuse: 1.6, radius: 14, blindMax: 3.5, blindMin: 0.6, facingAway: 0.5, botBlind: [2, 3],
      daze: { seconds: [2.6, 5], strength: [0.25, 0.85] } },
    // `falloff`: the outer part of its reach is thin (36 at four metres, 12 at six, 4 at seven).
    frag: { fuse: 3, radius: 8, damage: 110, falloff: 1.6,
      daze: { seconds: [1.2, 4], strength: [0.25, 1] } },
    // What a daze of 1 takes away: of the pace, of the hearing; and what it adds to a gun's spread.
    daze: { slow: 0.5, deaf: 0.8, sway: 1.2 },
    speed: 17, lob: 0.22, gravity: 14, bounce: 0.38, cooldown: 0.9,
    // A squad bot runs from a hostile frag about to land within `radius` metres of it, to `clear`
    // metres away at `speed`; it notices `react` seconds (least, most) after the throw.
    dodge: { radius: 8, clear: 10.5, speed: 4.4, react: [0.15, 0.4] },
    // A throw (src/weapons/throw-action.js; a bot takes the same wind-up): wind-up (the ring is pulled
    // `pin` of the way through, then the arm goes back; the grenade leaves at its end), stagger (the follow-through: nothing can be done), then recovery (the
    // gun comes back up). The gun cannot fire, aim, reload or switch at any point; the legs are
    // free: full speed, sprint and jump throughout.
    motion: {
      windup: { flashbang: 0.6, frag: 0.74 },
      pin: 0.44,
      stagger: 0.2,
      recovery: 0.36,
    },
  },

  // Container loot tier (0 outskirts, 1 contested, 2 hot) per art book zone; "UG" is the stadium.
  zoneTiers: { N1: 2, N2: 1, C1: 1, W1: 2, W2: 0, W3: 0, E1: 1, E2: 2, E3: 1, E4: 0, S1: 1, S2: 0, UG: 2 },
};

export const BOUNTY_NAMES = { boss: "核心", core: "时核" };
// What a hunt is for, the same wherever it is said: to find out. The entrance, the lobby and the way in
// say this; in the match it is taskLine, on the end screens leaveReport (squad-view.js).
export const HUNT_LINE = "揭示封锁区的真相。";

export const titleDef = (id, config = BOUNTY) => config.elites.titles.find((title) => title.id === id) || null;

