// Bounty extraction: the whole match as a state machine. Pure logic, no rendering and no input
// devices: it reads positions from the roster and one "interact" intent per combatant, so a player,
// a bot or a networked client all drive it the same way. Safe to import from Node unit tests.
//
// A match, in order: one short clock for everybody; two Mini-Bosses with a time core each, and a third
// somewhere far from the players once both have been found, every one of which puts time on the clock
// as it falls; echo posts that show where a core is, each of them once to a squad, the first for nothing
// and any more for the cores it gets hold of; terminals at the bunker that take the three of them, and
// then open every door to the hall below; and a Boss that has to be killed twice, the second time in
// the dark.
//
// A squad that has had a core in its hands may leave whenever it likes: a beacon takes fifty seconds,
// brings a Mini-Boss squad down on it (not once the Boss is dead) and takes along whoever of the squad
// is by it at the end. Every squad knows of one beacon, its own, and may use either. With
// the Boss's core that is the hunt won; without, the squad is out alive and that is all. The match
// goes on for whoever is left in it: time cores that went with a squad come back on new Mini-Bosses, as
// long as a human is there. Out of time, everybody without a beacon running loses.
//
// The game explains none of this to anybody. So nothing here is a message: `emit` announces what
// happened, and the props, the sound and the bots make of it what they do.
//
// `state` is the referee's truth, hidden things included. Anything a team shows or acts on comes
// from `view(team)`.
//
// In a networked match one page referees (the host) and the others hold a mirror: the same object
// made with `mirror: true`, which decides nothing. The host's `snapshot()` goes into the mirror's
// `restore()` a few times a second and the host's events are replayed to whoever listens, so the
// HUD, the props and the prompts read a mirror exactly as they read the real thing.
import { BOUNTY, BOUNTY_NAMES } from "./bounty-config.js";
import { GARRISON } from "./teams.js";
import { pickWeighted, roomWeight } from "./sites.js";

const UP = "up", DOWNED = "downed", DEAD = "dead", GONE = "gone";
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const near = (a, b, range, height = 2.6) => flat(a, b) <= range && Math.abs((a.y || 0) - (b.y || 0)) <= height;
const copy = (pos) => ({ x: pos.x, y: pos.y || 0, z: pos.z });
// What the interact key is called on screen, whatever it does: these three words and no others. A
// hold is a mate to help up or anything else; boxes are searched (src/raid/raid.js).
export const PROMPT = { use: "互动", search: "搜索", help: "施救" };
const holdLabel = (kind) => (kind === "revive" ? PROMPT.help : PROMPT.use);

// sites: {
//   lair: { pos, label, spots },
//   elites: [{ id, zone, pos, label, title }],         the Mini-Boss squads there from the start
//   late: { title, spots: [the same] },                 the one still to come, and where any that comes may be
//   gates: [{ id, label, pos }],                        the terminals, one per bunker door
//   echoes: [{ id, pos }],                              where whoever works the post stands
//   extractions: [{ id, team, pos, radius }],           one per team, its beacon in the middle
//   strays: { spots: [{ pos }], opening: [{ index, squad }] },   rooms for them; who is there at first
// }
// emit(type, payload): every change something reacts to. What names a `team` and nothing else says
// so is for that team's eyes and ears only (`private: true`).
// rng: draws where later Mini-Bosses and strays turn up and when the Boss moves and roars (the
// referee's page draws; mirrors are told).
// watched(pos): whether a hunter could see somebody turn up there (src/raid/spawning.js `inSight`).
// bonus: seconds on top of the opening clock, from hunts left early (BOUNTY.carryover).
// opensBoxes(id): this hunter takes a time core out of the box it lies in, by hand (`takeCore`); for
// everybody else it is a hold like any other.
export function createBountyRules({ roster, sites, config = BOUNTY, emit = () => {}, mirror = false, rng = Math.random, bonus = 0, opensBoxes = () => false, watched = () => false }) {
  // combatant id -> { state, bleed, grace, revived, hold, release }. release: the key has to come up before it
  // does anything more (one chance at a post does not run on into the next).
  const status = new Map();
  const seen = new Map(); // team id -> Map<core id, pos>: time cores this team has walked up to
  // spot: which of sites.late.spots it turned up at, null for those there from the start.
  const stronghold = (site) => ({ id: site.id, zone: site.zone, pos: copy(site.pos), label: site.label, title: site.title, spot: site.spot ?? null, alive: true });
  // woke: the squads that have had their chance at an echo post out of it.
  const heldCore = (site) => ({ id: `core-${site.id}`, title: site.title, site: site.id, state: "held", pos: copy(site.pos), carrier: null, team: null, got: false, woke: new Set() });
  const rooms = sites.strays?.spots || [];
  const stray = ({ index, squad }, n) => ({ id: `stray-${n + 1}`, index, squad, pos: copy(rooms[index].pos), gone: false });
  const extra = Math.max(0, Math.min(config.carryover?.max ?? 0, Number(bonus) || 0));
  const state = {
    time: 0,
    deadline: config.clock.startSeconds + extra, // the match's time at which everybody loses
    added: 0, // how often something that fell has put time on it
    found: 0, // time cores somebody has had in their hands (`got` on the core), wherever they are now
    given: [], // the ids of the time cores the bunker has been given, in order
    // winner: the squad that got the Boss's core out, if any did.
    over: null, // { winner: team id | null, reason: "extract" | "partial" | "wipe" | "timeout" }
    // stage: "whole" -> "charging" (cannot be hurt) -> "dark" -> dead. goal: where it is going next.
    boss: { pos: copy(sites.lair.pos), label: sites.lair.label, alive: true, stage: "whole", left: 0, goal: null },
    blackout: false,
    elites: sites.elites.map(stronghold),
    late: [], // { spot, title }: the Mini-Bosses that turned up later, in order
    awaited: false, // whether the last of the three there are to begin with has turned up
    // Time cores. "held": still on a living Mini-Boss. "given": to the bunker. "out": left with somebody.
    cores: sites.elites.map(heldCore),
    // asked: the squads that have woken it; it answers each of them once.
    echoes: (sites.echoes || []).map((post) => ({ id: post.id, pos: copy(post.pos), asked: new Set() })),
    gate: { state: "sealed", left: 0 }, // sealed -> opening -> open
    gates: sites.gates.map((gate) => ({ ...gate, pos: copy(gate.pos) })),
    bounties: [
      { id: "boss", name: BOUNTY_NAMES.boss, state: "locked", pos: copy(sites.lair.pos), carrier: null, team: null },
    ],
    // team id -> { earned, prize, free, shown: Set<elite id> }. earned: it has had a core in its hands;
    // prize: the Boss's, that is. free: chances at a post it still has without a core. shown: the
    // Mini-Bosses the posts have shown it.
    intel: new Map(),
    extractions: sites.extractions.map((point) => ({ ...point, pos: copy(point.pos), radius: point.radius ?? config.extraction.radius })),
    beacons: new Map(), // team id -> { point, pos, left, seconds }: the ones running
    drops: [], // { id, team, pos }: the squads that came down on a beacon, in order
    // { id, index, squad, pos, gone }: the strays so far, in order. index: which of sites.strays.spots;
    // squad: which of config.strays.squads; gone: none of them is left.
    strays: (sites.strays?.opening || []).map(stray),
    left: new Map(), // team id -> { full, cores, who: [hunter id] }: who got out, and with what
    wiped: new Set(), // squads with nobody left in the match, dead or gone
  };
  let moveAt = 0, roarAt = 0, countAt = 0;
  // When the next squads of strays are to turn up. Those the deal found no room for come first.
  const due = rooms.length ? Array.from({ length: config.strays.opening - state.strays.length }, (_, n) => config.strays.again[0] + n * 10) : [];

  const of = (id) => {
    if (!status.has(id)) status.set(id, { state: UP, bleed: 0, grace: 0, revived: 0, hold: null, release: false });
    return status.get(id);
  };
  const known = (team) => {
    if (!seen.has(team)) seen.set(team, new Map());
    return seen.get(team);
  };
  const intelOf = (team) => {
    if (!state.intel.has(team)) state.intel.set(team, { earned: false, prize: false, free: config.echo.free, shown: new Set() });
    return state.intel.get(team);
  };
  const posOf = (combatant) => combatant.body.pos;
  const hunter = (id) => {
    const combatant = roster.get(id);
    return combatant && combatant.kind !== GARRISON ? combatant : null;
  };
  const active = (id) => of(id).state === UP || of(id).state === DOWNED;
  const human = (combatant) => combatant.kind === "player" || Boolean(combatant.human);
  const squadOf = (team) => roster.members(team).filter((member) => member.kind !== GARRISON);
  const between = ([least, most]) => least + rng() * (most - least);
  const carried = (id) => state.bounties.filter((bounty) => bounty.state === "carried" && bounty.carrier === id);
  const holding = (id) => state.cores.filter((core) => core.state === "carried" && core.carrier === id);
  // The core this hunter could still wake a post with; null with none like that on them.
  const freshCore = ({ id, team }) => holding(id).find((core) => !core.woke.has(team)) || null;
  const canWake = (combatant) => Boolean(freshCore(combatant)) || intelOf(combatant.team).free > 0;

  function drop(id) {
    const combatant = roster.get(id);
    for (const bounty of carried(id)) {
      const team = bounty.team;
      Object.assign(bounty, { state: "ground", pos: copy(posOf(combatant)), carrier: null, team: null });
      emit("bounty:dropped", { bounty: bounty.id, pos: bounty.pos, team });
    }
    for (const core of holding(id)) {
      const team = core.team;
      Object.assign(core, { state: "ground", pos: copy(posOf(combatant)), carrier: null, team: null });
      known(team).set(core.id, copy(core.pos));
      emit("core:dropped", { core: core.id, title: core.title, pos: core.pos, team, by: id });
    }
  }

  function kill(id, cause, headshot = false) {
    const entry = of(id);
    if (!active(id)) return;
    drop(id);
    entry.state = DEAD;
    entry.hold = null;
    const combatant = roster.get(id);
    emit("hunter:dead", { id, team: combatant.team, cause, ...(headshot && { headshot }) });
    settle(combatant.team, posOf(combatant));
  }

  // Somebody of `team` is out of the match, one way or the other. Downed mates with nobody left to
  // pick them up die; a squad with nobody left in it is through, and with it, perhaps, the match.
  function settle(team, pos) {
    const members = squadOf(team);
    if (!members.some((member) => of(member.id).state === UP)) {
      for (const member of members) if (of(member.id).state === DOWNED) kill(member.id, "bleed");
    }
    if (state.wiped.has(team) || members.some((member) => active(member.id))) return;
    state.wiped.add(team);
    state.beacons.delete(team);
    emit(state.left.has(team) ? "team:left" : "team:wiped", { team, pos: copy(pos) });
    if (roster.teams.every((other) => state.wiped.has(other))) finish(state.left.size ? "partial" : "wipe");
  }

  function finish(reason) {
    if (state.over) return;
    const winner = [...state.left].find(([, left]) => left.full)?.[0] ?? null;
    state.over = { winner, reason: winner && reason === "partial" ? "extract" : reason };
    emit("match:over", { ...state.over });
  }

  // ---------------------------------------------------------------- what a squad learns

  // It has a core in its hands: from now on it knows its way out, whatever becomes of the core.
  function earn(team) {
    const intel = intelOf(team);
    if (intel.earned) return;
    intel.earned = true;
    emit("leave:earned", { team, private: true });
  }

  // What a post at `from` has to show `team`: one place where a time core is that it has not got, and
  // whose. The nearest living Mini-Boss, one it has not been shown yet first; then the nearest core on
  // the ground or on somebody else, where it is right now; null with none of those.
  function reveal(team, from) {
    const { shown } = intelOf(team), nearest = (list) => list.reduce((best, entry) => (!best || flat(entry.pos, from) < flat(best.pos, from) ? entry : best), null);
    const alive = state.elites.filter((elite) => elite.alive);
    const elite = nearest(alive.filter((entry) => !shown.has(entry.id))) || nearest(alive);
    if (elite) {
      shown.add(elite.id);
      return { kind: "elite", id: elite.id, title: elite.title, pos: copy(elite.pos) };
    }
    const loose = state.cores.filter((core) => core.state === "ground" || (core.state === "carried" && core.team !== team));
    const core = nearest(loose.map(({ id, title, pos, carrier }) => ({ id, title, pos: carrier ? posOf(roster.get(carrier)) : pos })));
    return core && { kind: "core", id: core.id, title: core.title, pos: copy(core.pos) };
  }

  // Time on the clock, for everybody. by, team: whose kill it was, or null; title: the Mini-Boss that
  // fell, null for the Boss; pos: where.
  function addTime(seconds, what) {
    state.deadline += seconds;
    state.added++;
    emit("clock:added", { ...what, seconds, count: state.added });
  }

  // One more Mini-Boss, at one of the places dealt for that. The mirror comes here with the referee's pick.
  function arrive(spot, title) {
    const site = { ...sites.late.spots[spot], id: `elite-${sites.elites.length + state.late.length + 1}`, title, spot };
    state.late.push({ spot, title });
    state.elites.push(stronghold(site));
    state.cores.push(heldCore(site));
    return site;
  }

  // It turns up in a room far from every human, wherever their bot mates are, and never within sight of
  // anybody. With no humans in the match, far from everybody. Never where another one still lives, nor
  // in a room that had one. Of the rooms that will do it takes one without strays; with none like that
  // left (one time in nine) it joins them. The research station's come up more often than others.
  function reinforce(title) {
    if (!sites.late) return;
    const { clear, unseen, apart } = config.elites.later;
    const people = roster.hunters.filter((entry) => active(entry.id)), humans = people.filter(human);
    const from = (list, pos) => list.reduce((least, entry) => Math.min(least, flat(posOf(entry), pos)), 999);
    const every = sites.late.spots.map((site, index) => ({ index, far: from(humans.length ? humans : people, site.pos), near: from(people, site.pos) }));
    const vacant = every.filter(({ index }) => state.late.every((other) => other.spot !== index) &&
      state.elites.every((elite) => !elite.alive || flat(elite.pos, sites.late.spots[index].pos) >= apart));
    const all = vacant.length ? vacant : every;
    const quiet = all.filter((entry) => entry.near >= unseen && !watched(sites.late.spots[entry.index].pos)), open = quiet.length ? quiet : all;
    const far = open.filter((entry) => entry.far >= clear);
    const alone = far.filter(({ index }) => state.strays.every((squad) => squad.gone || flat(squad.pos, sites.late.spots[index].pos) >= config.strays.clearOfElites));
    const { index } = far.length ? pickWeighted(alone.length ? alone : far, rng, (entry) => roomWeight(sites.late.spots[entry.index], config)) : open.reduce((best, entry) => (entry.far > best.far ? entry : best));
    const site = arrive(index, title);
    emit("elite:arrived", { site: site.id, title: site.title, pos: copy(site.pos) });
  }

  // ---------------------------------------------------------------- strays

  const draw = (list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

  // A room no squad of them has been in, far from every hunter and out of their sight; -1 if there is
  // none. A later Mini-Boss may still turn up in the same one: then there are more of them there.
  function vacancy() {
    const { clear, apart, clearOfElites } = config.strays;
    const people = roster.hunters.filter((entry) => active(entry.id)).map(posOf), taken = new Set(state.strays.map((squad) => squad.index));
    const open = rooms.map(({ pos }, index) => ({ pos, index })).filter(({ pos, index }) => !taken.has(index) &&
      state.strays.every((squad) => squad.gone || flat(squad.pos, pos) >= apart) &&
      people.every((other) => flat(other, pos) >= clear) && state.elites.every((elite) => flat(elite.pos, pos) >= clearOfElites));
    while (open.length) {
      const room = draw(open);
      if (!watched(room.pos)) return room.index;
      open.splice(open.indexOf(room), 1);
    }
    return -1;
  }

  // Once a second: a squad with nobody left on their feet is gone, and some time later there is another
  // somewhere else. When no room will do, it waits for one.
  function updateStrays() {
    if (!rooms.length || state.time < countAt) return;
    countAt = state.time + 1;
    for (const squad of state.strays) {
      if (squad.gone || roster.list.some((entry) => entry.body.alive && entry.id.startsWith(`${squad.id}-`))) continue;
      squad.gone = true;
      due.push(state.time + between(config.strays.again));
      due.sort((a, b) => a - b);
    }
    if (!state.boss.alive || !(due[0] <= state.time)) return;
    const index = vacancy();
    if (index < 0) return;
    due.shift();
    const squad = stray({ index, squad: Math.floor(rng() * config.strays.squads.length) }, state.strays.length);
    state.strays.push(squad);
    emit("strays:arrived", { squad: squad.id, pos: copy(squad.pos) });
  }

  // ---------------------------------------------------------------- holds

  const terminalNear = (pos) => state.gates.find((gate) => near(pos, gate.pos, config.gate.range));

  // What an interact press would do for this combatant right now, most urgent first.
  function action(combatant) {
    const pos = posOf(combatant);
    const { downed, bounty: pick, pickup, echo, extraction } = config;
    const hold = (kind, target, seconds) => ({ kind, target, seconds, label: holdLabel(kind) });
    for (const mate of roster.mates(combatant.id)) {
      if (of(mate.id).state === DOWNED && near(pos, posOf(mate), downed.reviveRange)) return hold("revive", mate.id, downed.reviveSeconds);
    }
    for (const bounty of state.bounties) {
      if (bounty.state === "ground" && near(pos, bounty.pos, pick.range)) return hold("pickup", bounty.id, pick.pickupSeconds);
    }
    if (!opensBoxes(combatant.id)) {
      const core = state.cores.find((entry) => entry.state === "ground" && near(pos, entry.pos, pickup.range));
      if (core) return hold("take", core.id, pickup.seconds);
    }
    const post = state.echoes.find((entry) => near(pos, entry.pos, echo.range) && !entry.asked.has(combatant.team));
    if (post && canWake(combatant)) return hold("echo", post.id, echo.wakeSeconds);
    if (state.gate.state === "sealed" && holding(combatant.id).length) {
      const gate = terminalNear(pos);
      if (gate) return hold("gate", gate.id, config.gate.giveSeconds);
    }
    if (canLeave(combatant.team)) {
      const point = state.extractions.find((entry) => !busy(entry.id) && near(pos, entry.pos, extraction.range));
      if (point) return hold("beacon", point.id, extraction.operateSeconds);
    }
    return null;
  }
  // A squad's own way out, once it knows of it.
  const exitOf = (team) => (intelOf(team).earned && state.extractions.find((point) => point.team === team)) || null;
  // Whether it could start a beacon now, its own or one it has come across; and whether one is running.
  const canLeave = (team) => intelOf(team).earned && !state.beacons.has(team) && state.time < state.deadline;
  const busy = (point) => [...state.beacons.values()].some((beacon) => beacon.point === point);

  function pickCore(combatant, core) {
    if (core?.state !== "ground") return false;
    const { id: by, team } = combatant;
    Object.assign(core, { state: "carried", carrier: by, team });
    known(team).delete(core.id);
    earn(team);
    const first = !core.got;
    if (first) {
      core.got = true;
      state.found++;
    }
    emit("core:picked", { core: core.id, title: core.title, by, team, pos: copy(posOf(combatant)), first, count: state.found });
    // enough of them found: the last of the three there are to begin with turns up
    if (first && !state.awaited && state.found >= config.elites.later.after) {
      state.awaited = true;
      if (sites.late) reinforce(sites.late.title);
    }
    return true;
  }

  function complete(combatant, hold) {
    const { id: by, team } = combatant;
    if (hold.kind === "revive") {
      const entry = of(hold.target);
      entry.state = UP;
      entry.revived++;
      entry.bleed = 0;
      emit("hunter:revived", { id: hold.target, by, team, health: config.downed.reviveHealth });
    } else if (hold.kind === "pickup") {
      const bounty = state.bounties.find((entry) => entry.id === hold.target);
      Object.assign(bounty, { state: "carried", carrier: by, team });
      earn(team);
      intelOf(team).prize = true;
      emit("bounty:picked", { bounty: bounty.id, by, team, pos: copy(posOf(combatant)) });
    } else if (hold.kind === "take") {
      pickCore(combatant, state.cores.find((entry) => entry.id === hold.target));
    } else if (hold.kind === "gate") {
      const core = holding(by)[0];
      if (state.gate.state !== "sealed" || !core) return;
      const pos = copy(posOf(combatant)), { id, title } = core;
      Object.assign(core, { state: "given", carrier: null, team: null });
      state.given.push(id);
      emit("core:given", { by, team, gate: hold.target, core: id, title, pos, count: state.given.length });
      if (state.given.length < config.gate.needs) return;
      Object.assign(state.gate, { state: "opening", left: config.gate.openSeconds });
      emit("gate:opening", { gate: hold.target, by, team, seconds: config.gate.openSeconds, pos });
    } else if (hold.kind === "echo") {
      const post = state.echoes.find((entry) => entry.id === hold.target), core = freshCore(combatant), intel = intelOf(team);
      if (!post || post.asked.has(team) || !(core || intel.free > 0)) return;
      post.asked.add(team);
      if (core) core.woke.add(team);
      else intel.free--;
      of(by).release = true;
      emit("echo:woken", { team, by, post: post.id, pos: post.pos, core: core?.id ?? null, title: core?.title ?? null, target: reveal(team, post.pos) });
    } else if (hold.kind === "beacon") {
      const point = state.extractions.find((entry) => entry.id === hold.target);
      if (point && canLeave(team) && !busy(point.id)) light(point, team, by);
    }
  }

  function interact(combatant, entry, wants, dt) {
    if (!wants) entry.release = false;
    const next = wants && !entry.release ? action(combatant) : null;
    if (!next) {
      entry.hold = null;
      return;
    }
    if (!entry.hold || entry.hold.kind !== next.kind || entry.hold.target !== next.target) entry.hold = { ...next, t: 0 };
    entry.hold.t += dt;
    if (entry.hold.t >= entry.hold.seconds) {
      const done = entry.hold;
      entry.hold = null;
      complete(combatant, done);
    }
  }

  // ---------------------------------------------------------------- the world's own clocks

  function updateGate(dt) {
    if (state.gate.state !== "opening") return;
    state.gate.left -= dt;
    if (state.gate.left > 0) return;
    Object.assign(state.gate, { state: "open", left: 0 });
    emit("gate:open", {});
  }

  const underground = (pos) => pos.y < (config.gate.belowY ?? -3.8);
  const one = (list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

  // Where the Boss is once the lights are out: any place in the bunker `shiftMin` metres or more from
  // where it first stood and from where it fell, and clear of whoever is down there. With none that
  // far, the furthest there is.
  function elsewhere(from) {
    const home = sites.lair.pos, spots = sites.lair.spots?.length ? sites.lair.spots : [home];
    const eyes = roster.hunters.filter((entry) => of(entry.id).state === UP).map(posOf).filter(underground);
    const gap = (spot) => Math.min(flat(spot, from), flat(spot, home));
    const room = (spot) => Math.min(999, ...eyes.map((eye) => flat(eye, spot)));
    const far = spots.filter((spot) => gap(spot) >= config.boss.shiftMin);
    if (!far.length) return copy(spots.reduce((best, spot) => (gap(spot) > gap(best) ? spot : best)));
    const clear = far.filter((spot) => room(spot) >= config.boss.shiftMin * 0.7);
    return copy(clear.length ? one(clear) : far.reduce((best, spot) => (room(spot) > room(best) ? spot : best)));
  }

  // Its next ground: some place `near by`; with the nearest hunter further off than that, the one of
  // three that brings it closest to them. In the dark it comes looking.
  function nextGround(boss) {
    const spots = (sites.lair.spots || []).filter((spot) => flat(spot, boss.pos) >= 6 && flat(spot, boss.pos) <= 22);
    if (!spots.length) return null;
    const eyes = roster.hunters.filter((entry) => of(entry.id).state === UP).map(posOf).filter(underground);
    const prey = eyes.reduce((best, eye) => (!best || flat(eye, boss.pos) < flat(best, boss.pos) ? eye : best), null);
    if (!prey || flat(prey, boss.pos) < 22) return copy(one(spots));
    return copy([one(spots), one(spots), one(spots)].reduce((best, spot) => (flat(spot, prey) < flat(best, prey) ? spot : best)));
  }

  function updateBoss(dt) {
    const { boss } = state, tune = config.boss;
    if (!boss.alive || boss.stage === "whole") return;
    const body = roster.get("lair-0")?.body;
    if (body) boss.pos = copy(body.pos);
    if (boss.stage === "charging") {
      boss.left -= dt;
      if (boss.left > 0) return;
      const from = boss.pos;
      // `left` runs on in the dark: how long it still keeps quiet.
      Object.assign(boss, { stage: "dark", left: tune.settle, pos: elsewhere(from), goal: null });
      state.blackout = true;
      moveAt = roarAt = state.time + tune.settle; // it is heard as it sets out, and then comes
      emit("boss:shifted", { from, pos: boss.pos });
      return;
    }
    boss.left = Math.max(0, boss.left - dt);
    if (state.time >= moveAt) {
      moveAt = state.time + between(tune.reposition);
      boss.goal = nextGround(boss) || boss.goal;
    }
    if (state.time >= roarAt) {
      roarAt = state.time + between(tune.roar);
      emit("boss:roar", { pos: copy(boss.pos) });
    }
  }

  // Time cores on the ground each team has walked up to, or the bare ground where one used to lie.
  function updateIntel() {
    const range = config.elites.noticeRange;
    for (const team of roster.teams) {
      const eyes = roster.members(team).filter((member) => member.kind !== GARRISON && of(member.id).state === UP).map(posOf);
      if (!eyes.length) continue;
      const sees = (pos) => eyes.some((eye) => near(eye, pos, range, 6));
      const memory = known(team);
      for (const core of state.cores) {
        const remembered = memory.get(core.id);
        if (core.state === "ground" && sees(core.pos)) {
          if (!remembered || flat(remembered, core.pos) > 0.5) memory.set(core.id, copy(core.pos));
        } else if (remembered && sees(remembered)) memory.delete(core.id);
      }
    }
  }

  // ---------------------------------------------------------------- leaving

  // A squad starts a beacon: from here on it runs by itself, and what comes down on it is on its way.
  // With the Boss dead nothing does.
  function light({ id: point, pos }, team, by) {
    const { seconds } = config.extraction;
    const drop = state.boss.alive ? { id: `drop-${state.drops.length + 1}`, team, pos: copy(pos) } : null;
    state.beacons.set(team, { point, pos: copy(pos), left: seconds, seconds });
    if (drop) state.drops.push(drop);
    emit("beacon:started", { team, by, point, pos: copy(pos), seconds, drop: drop?.id ?? null });
  }

  function updateBeacons(dt) {
    for (const [team, beacon] of [...state.beacons]) {
      beacon.left -= dt;
      if (beacon.left > 0) continue;
      state.beacons.delete(team);
      depart(team, beacon);
    }
  }

  // The beacon is through: whoever of the squad is by it goes, on their feet or down. A squad's bots
  // stay behind for a human of theirs who is still in the match, and for nobody else.
  function depart(team, { point, pos }) {
    const { radius } = state.extractions.find((entry) => entry.id === point);
    const members = squadOf(team).filter((member) => active(member.id));
    let going = members.filter((member) => near(posOf(member), pos, radius, 5));
    if (going.length && !members.some((member) => human(member) && !going.includes(member)))
      going = members.filter((member) => going.includes(member) || of(member.id).state === UP);
    let full = false;
    const gone = []; // the time cores that go along, by title
    for (const { id } of going) {
      for (const core of holding(id)) {
        Object.assign(core, { state: "out", carrier: null });
        gone.push(core.title);
      }
      for (const bounty of carried(id)) {
        Object.assign(bounty, { state: "extracted", carrier: null });
        full = true;
      }
      Object.assign(of(id), { state: GONE, hold: null });
    }
    const cores = gone.length;
    if (going.length) {
      const left = state.left.get(team) || { full: false, cores: 0, who: [] };
      state.left.set(team, { full: left.full || full, cores: left.cores + cores, who: [...left.who, ...going.map((member) => member.id)] });
    }
    emit("beacon:closed", { team, point, pos: copy(pos), who: going.map((member) => member.id), cores, full });
    for (const { id } of going) emit("hunter:left", { id, team, pos: copy(pos) });
    if (!going.length) return;
    settle(team, pos);
    if (state.over) return;
    // What they took is missing here: with a human left to look for it, there is another of each.
    if (roster.hunters.some((entry) => human(entry) && active(entry.id))) for (const title of gone) reinforce(title);
    if (stranded()) finish("partial");
  }
  // Time cores still to be had: in the match and not given, or on the Mini-Boss that is yet to come.
  const inPlay = () => state.cores.filter((core) => core.state !== "given" && core.state !== "out").length + (sites.late && !state.awaited ? 1 : 0);
  // Whether the bunker can still be opened, or is.
  const reachable = () => state.gate.state !== "sealed" || state.given.length + inPlay() >= config.gate.needs;
  // Whoever is still in has nothing to leave with, and there is nothing left to earn it by.
  const stranded = () => (!reachable() || state.bounties.every((bounty) => bounty.state === "extracted")) &&
    !inPlay() && roster.teams.every((team) => state.wiped.has(team) || !intelOf(team).earned);

  // Numbers on the wire are short: a centimetre and a hundredth of a second are plenty.
  const short = (value) => Math.round(value * 100) / 100;
  const spot = (pos) => [short(pos.x), short(pos.y), short(pos.z)];
  const unspot = ([x, y, z]) => ({ x, y, z });

  // A mirror between two snapshots: nothing is decided, the clocks on screen just keep running.
  function coast(dt) {
    state.time += dt;
    if (state.gate.state === "opening") state.gate.left = Math.max(0, state.gate.left - dt);
    state.boss.left = Math.max(0, state.boss.left - dt);
    for (const entry of status.values()) {
      if (entry.state === DOWNED) {
        entry.grace = Math.max(0, entry.grace - dt);
        entry.bleed = Math.max(0, entry.bleed - dt);
      }
      if (entry.hold) entry.hold.t = Math.min(entry.hold.seconds, entry.hold.t + dt);
    }
    for (const beacon of state.beacons.values()) beacon.left = Math.max(0.05, beacon.left - dt);
  }

  const rules = {
    state,
    config,
    mirror,
    statusOf: (id) => of(id).state,
    isUp: (id) => of(id).state === UP,
    carrying: (id) => carried(id).map((bounty) => bounty.id),
    // The time cores this hunter has on them, and the one that would go into a terminal next, or null.
    coresOf: holding,
    coreOf: (id) => holding(id)[0] || null,
    // Whether this hunter has a chance at an echo post: a core's of their own, or the squad's free one.
    // With a post named, at that one: a squad gets one answer out of each.
    canWake(id, post = null) {
      const combatant = hunter(id);
      return Boolean(combatant) && canWake(combatant) && !(post && state.echoes.find((entry) => entry.id === post)?.asked.has(combatant.team));
    },
    // How far `team` is with what it came for: the time cores the bunker has been given, by whomever (as
    // many as there are lamps on at the terminals), and the Boss's core once it has had that in its own
    // hands.
    task: (team) => ({
      done: Math.min(state.given.length, config.gate.needs) + (state.intel.get(team)?.prize ? 1 : 0),
      of: config.gate.needs + 1,
    }),
    // Whether `team` knows its way out.
    earned: (team) => state.intel.get(team)?.earned ?? false,
    // Still in the match, on their feet or down.
    isIn: active,
    // How the match went, or stands, for one squad. result: "full" with the Boss's core out, "partial"
    // with somebody out, else "lost". through: nobody of it is left in the match.
    outcome(team) {
      const left = state.left.get(team);
      return { result: left?.full ? "full" : left ? "partial" : "lost", cores: left?.cores || 0, who: left?.who || [], through: state.wiped.has(team) };
    },
    hostile: (a, b) => roster.hostile(a, b),

    // What `team` knows. The same shape serves the props and the bots.
    view(team) {
      const core = (id) => state.cores.find((entry) => entry.id === id);
      const intel = intelOf(team), beacon = state.beacons.get(team);
      return {
        // missing: how many cores it still wants; reachable: whether it can still get them
        gate: { state: state.gate.state, left: short(state.gate.left), points: state.gates, missing: config.gate.needs - state.given.length, reachable: reachable() },
        elites: state.elites.map((elite) => ({ id: elite.id, zone: elite.zone, label: elite.label, pos: elite.pos, title: elite.title, cleared: !elite.alive })),
        cores: state.cores.filter((entry) => entry.state === "carried" && entry.team === team).map((entry) => ({ id: entry.id, title: entry.title, carrier: entry.carrier, fresh: !entry.woke.has(team) })),
        items: [...known(team)].map(([id, pos]) => ({ id, title: core(id).title, pos })),
        echoes: state.echoes.map((post) => ({ id: post.id, pos: post.pos, asked: post.asked.has(team) })), // asked: by this squad
        free: intel.free,
        boss: { ...state.boss, left: short(state.boss.left) },
        bounties: state.bounties,
        // Its way out, once it knows of it, and how its beacon stands: running, or null.
        extraction: exitOf(team),
        beacon: beacon ? { ...beacon, left: short(beacon.left) } : null,
      };
    },

    // A hunter's health just reached zero. Returns "downed" (keep the body, start the bleed-out)
    // or "dead". Someone already down, out of revives, or with no mate standing dies outright.
    lethal(id, { cause = "combat", headshot = false } = {}) {
      const combatant = hunter(id);
      if (mirror) return of(id).state; // the host decides; its event says what happened
      if (!combatant || state.over) return DEAD;
      const entry = of(id);
      if (!active(id)) return DEAD;
      const mateStanding = roster.mates(id).some((mate) => of(mate.id).state === UP);
      if (entry.state === DOWNED) {
        if (entry.grace > 0) return DOWNED;
        kill(id, cause, headshot);
        return DEAD;
      }
      if (entry.revived >= config.downed.revives || !mateStanding) {
        kill(id, cause, headshot);
        return DEAD;
      }
      drop(id);
      entry.state = DOWNED;
      entry.bleed = config.downed.bleedSeconds;
      entry.grace = config.downed.grace;
      entry.hold = null;
      emit("hunter:downed", { id, team: combatant.team, cause, seconds: entry.bleed });
      return DOWNED;
    },

    // A hunter takes a time core out of the box it lies in, first come first served. Whether there is
    // room for it is the page's own affair (src/raid/inventory.js); a mirror decides nothing
    // (src/net/match-link.js asks the host).
    takeCore(id, coreId) {
      const combatant = hunter(id), { pickup } = config;
      if (mirror || state.over || !combatant || of(id).state !== UP) return false;
      const core = state.cores.find((entry) => entry.id === coreId);
      return Boolean(core) && near(posOf(combatant), core.pos, pickup.range + pickup.reach) && pickCore(combatant, core);
    },

    // ...and puts one down again where they stand.
    leaveCore(id, coreId) {
      const combatant = hunter(id), core = holding(id).find((entry) => entry.id === coreId);
      if (mirror || state.over || !combatant || !core) return false;
      Object.assign(core, { state: "ground", pos: copy(posOf(combatant)), carrier: null, team: null });
      known(combatant.team).set(core.id, copy(core.pos));
      emit("core:dropped", { core: core.id, title: core.title, pos: core.pos, team: combatant.team, by: id });
      return true;
    },

    // A Mini-Boss fell: its time core lies where it died, for anyone, and everybody has more time.
    eliteKilled({ site, by = null, pos }) {
      const elite = state.elites.find((entry) => entry.id === site);
      if (mirror || !elite?.alive) return;
      elite.alive = false;
      const killer = by && hunter(by);
      const core = state.cores.find((entry) => entry.site === site);
      Object.assign(core, { state: "ground", pos: copy(pos) });
      if (killer) known(killer.team).set(core.id, copy(core.pos));
      emit("elite:killed", { site, by, team: killer?.team || null, title: elite.title, pos: copy(pos), core: core.id });
      addTime(config.clock.eliteSeconds, { by, team: killer?.team || null, title: elite.title, pos: copy(pos) });
    },

    // The Boss is out of hit points. The first time it is not dead: it takes a moment, then the
    // lights go. Returns true when this was that first time (the body must live on).
    bossBroken({ pos }) {
      const { boss } = state;
      if (mirror || !boss.alive || boss.stage === "dark") return false;
      if (boss.stage === "charging") return true;
      Object.assign(boss, { stage: "charging", left: config.boss.chargeSeconds, pos: copy(pos) });
      emit("boss:charging", { pos: boss.pos, seconds: boss.left });
      return true;
    },

    // Somebody has hit the Boss, or walked into it, while it was still keeping quiet: it has kept
    // quiet long enough.
    bossFound() {
      const { boss } = state;
      if (mirror || !boss.alive || boss.stage !== "dark" || boss.left <= 0) return;
      boss.left = 0;
      moveAt = roarAt = state.time;
    },

    // The Boss fell for good: its core is on the ground where it died, for anyone, and there is a
    // little more time to get it out.
    bossKilled({ by = null, pos }) {
      if (mirror || !state.boss.alive || state.boss.stage !== "dark") return;
      state.boss.alive = false;
      const bounty = state.bounties[0];
      Object.assign(bounty, { state: "ground", pos: copy(pos) });
      const team = (by && roster.get(by)?.team) || null;
      emit("boss:killed", { by, team, pos: bounty.pos });
      addTime(config.clock.bossSeconds, { by, team, title: null, pos: copy(pos) });
    },

    // intents: { [combatant id]: { interact: boolean } } — a held interact key, or a bot's wish.
    update(dt, intents = {}) {
      if (state.over || !(dt > 0)) return;
      if (mirror) return coast(dt);
      state.time += dt;
      for (const combatant of roster.hunters) {
        const entry = of(combatant.id);
        if (entry.state === DOWNED) {
          entry.grace = Math.max(0, entry.grace - dt);
          const helper = roster.mates(combatant.id).some((mate) => of(mate.id).hold?.kind === "revive" && of(mate.id).hold.target === combatant.id);
          if (!helper) entry.bleed -= dt; // the clock stops while a mate is working on them
          if (entry.bleed <= 0) kill(combatant.id, "bleed");
        }
        if (entry.state !== UP) continue;
        interact(combatant, entry, Boolean(intents[combatant.id]?.interact), dt);
        if (state.over) return;
      }
      updateGate(dt);
      updateBoss(dt);
      updateIntel();
      updateBeacons(dt);
      if (!state.over) updateStrays();
      // Out of time. A beacon that is running runs on, and everybody else has until then.
      if (!state.over && state.time >= state.deadline && !state.beacons.size) finish("timeout");
    },

    // For the HUD prompt: what interact does here, and how far along a hold is.
    prompt(id) {
      const combatant = hunter(id), entry = of(id);
      if (!combatant || entry.state !== UP || state.over) return null;
      if (entry.release) return null;
      if (entry.hold) return { ...entry.hold, progress: Math.min(1, entry.hold.t / entry.hold.seconds) };
      const next = action(combatant);
      return next ? { ...next, progress: 0 } : null;
    },

    // A hunter is out of the match for good without being shot: the host's own player walked
    // away from a match its page goes on refereeing.
    forfeit(id) {
      if (!mirror && !state.over && hunter(id)) kill(id, "left");
    },

    // The match is called off from outside the rules: the host of a networked match is gone, or
    // nobody is left to play it. Nobody wins.
    stop(reason = "aborted") {
      finish(reason);
    },

    // Everything a mirror needs to answer like this object, as plain JSON: a page that comes in late
    // is in the dark, in the second half, with the clock as it stands. Static things (where the
    // gates, the posts and the ways out are) are not in it: both sides dealt them from the same seed.
    snapshot() {
      const { boss } = state;
      return {
        time: short(state.time),
        clock: [state.deadline, state.added, state.found, state.awaited ? 1 : 0],
        over: state.over,
        boss: [boss.alive ? 1 : 0, boss.stage, short(boss.left), spot(boss.pos)],
        dark: state.blackout ? 1 : 0,
        late: state.late.map(({ spot: index, title }) => [index, title]),
        elites: state.elites.map((elite) => (elite.alive ? 1 : 0)),
        cores: state.cores.map((core) => [core.state, spot(core.pos), core.carrier, core.team, core.got ? 1 : 0, [...core.woke]]),
        given: state.given,
        echoes: state.echoes.map((post) => [...post.asked]),
        gate: [state.gate.state, short(state.gate.left)],
        bounties: state.bounties.map((bounty) => [bounty.state, spot(bounty.pos), bounty.carrier, bounty.team]),
        intel: [...state.intel].map(([team, intel]) => [team, intel.earned ? 1 : 0, intel.prize ? 1 : 0, intel.free, [...intel.shown]]),
        beacons: [...state.beacons].map(([team, beacon]) => [team, beacon.point, spot(beacon.pos), short(beacon.left), beacon.seconds]),
        drops: state.drops.map((drop) => [drop.id, drop.team, spot(drop.pos)]),
        strays: state.strays.map((squad) => [squad.index, squad.squad, squad.gone ? 1 : 0]),
        left: [...state.left].map(([team, left]) => [team, left.full ? 1 : 0, left.cores, left.who]),
        wiped: [...state.wiped],
        status: [...status].map(([id, entry]) => [id, entry.state, short(entry.bleed), short(entry.grace), entry.revived,
          entry.hold ? [entry.hold.kind, entry.hold.target, entry.hold.seconds, short(entry.hold.t)] : null, entry.release ? 1 : 0]),
        seen: [...seen].map(([team, memory]) => [team, [...memory].map(([id, pos]) => [id, spot(pos)])]),
      };
    },

    // A snapshot from the referee replaces what this object holds. Announces nothing: the events
    // travel on their own.
    restore(snap) {
      state.time = snap.time;
      let awaited;
      [state.deadline, state.added, state.found, awaited] = snap.clock;
      state.awaited = Boolean(awaited);
      state.given = [...snap.given];
      state.echoes.forEach((post, index) => { post.asked = new Set(snap.echoes[index]); });
      state.over = snap.over || null;
      const [alive, stage, left, pos] = snap.boss;
      Object.assign(state.boss, { alive: Boolean(alive), stage, left, pos: unspot(pos) });
      state.blackout = Boolean(snap.dark);
      for (const [index, title] of snap.late.slice(state.late.length)) if (sites.late?.spots[index]) arrive(index, title);
      state.elites.forEach((elite, index) => { elite.alive = Boolean(snap.elites[index]); });
      state.cores.forEach((core, index) => {
        const [coreState, at, carrier, team, got, woke] = snap.cores[index];
        Object.assign(core, { state: coreState, pos: unspot(at), carrier, team, got: Boolean(got), woke: new Set(woke) });
      });
      [state.gate.state, state.gate.left] = snap.gate;
      state.bounties.forEach((bounty, index) => {
        const [bountyState, at, carrier, team] = snap.bounties[index];
        Object.assign(bounty, { state: bountyState, pos: unspot(at), carrier, team });
      });
      state.intel.clear();
      for (const [team, earned, prize, free, shown] of snap.intel) state.intel.set(team, { earned: Boolean(earned), prize: Boolean(prize), free, shown: new Set(shown) });
      state.beacons.clear();
      for (const [team, point, at, left, seconds] of snap.beacons) state.beacons.set(team, { point, pos: unspot(at), left, seconds });
      state.drops = snap.drops.map(([id, team, at]) => ({ id, team, pos: unspot(at) }));
      state.strays = snap.strays.map(([index, squad, gone], n) => ({ ...stray({ index, squad }, n), gone: Boolean(gone) }));
      state.left.clear();
      for (const [team, full, cores, who] of snap.left) state.left.set(team, { full: Boolean(full), cores, who });
      state.wiped.clear();
      for (const team of snap.wiped) state.wiped.add(team);
      status.clear();
      for (const [id, entryState, bleed, grace, revived, hold, waits] of snap.status) {
        status.set(id, { state: entryState, bleed, grace, revived, release: Boolean(waits),
          hold: hold ? { kind: hold[0], target: hold[1], seconds: hold[2], t: hold[3], label: holdLabel(hold[0]) } : null });
      }
      seen.clear();
      for (const [team, list] of snap.seen) seen.set(team, new Map(list.map(([id, at]) => [id, unspot(at)])));
    },

    timeLeft: () => Math.max(0, state.deadline - state.time),
    graceLeft: (id) => of(id).grace,
    bleedLeft: (id) => (of(id).state === DOWNED ? Math.max(0, of(id).bleed) : 0),
    revivesLeft: (id) => Math.max(0, config.downed.revives - of(id).revived),
  };
  return rules;
}
