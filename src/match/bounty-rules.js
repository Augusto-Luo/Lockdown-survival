// Bounty extraction: the whole match as a state machine. Pure logic, no rendering and no input
// devices: it reads positions from the roster and one "interact" intent per combatant, so a player,
// a bot or a networked client all drive it the same way. Safe to import from Node unit tests.
//
// A match, in order: one short clock for everybody; three Mini-Bosses on the surface, each dropping
// a time core that buys the whole map more of it once it is held into an injection post; a terminal
// that opens every door to the hall below; a Boss that has to be killed twice, the second time in
// the dark; and its core, carried onto the way out of a squad that has earned its leave. Out of
// time, both squads lose.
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
import { BOUNTY, BOUNTY_NAMES, titleDef } from "./bounty-config.js";
import { GARRISON } from "./teams.js";

const UP = "up", DOWNED = "downed", DEAD = "dead";
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const near = (a, b, range, height = 2.6) => flat(a, b) <= range && Math.abs((a.y || 0) - (b.y || 0)) <= height;
const copy = (pos) => ({ x: pos.x, y: pos.y || 0, z: pos.z });
// What a hold is called on screen: what the hand does, never what comes of it.
const HOLD_LABEL = { revive: "救起", pickup: "拾取", take: "拾取", inject: "操作", gate: "操作", echo: "读取" };

// sites: {
//   lair: { pos, label, spots },
//   elites: [{ id, zone, pos, label, title }],         the Mini-Boss squads
//   gates: [{ id, label, pos }],                        the terminals, one per bunker door
//   injectors: [{ id, pos }],                           one outside each bunker entrance
//   echoes: [{ id, pos }],
//   extractions: [{ id, team, pos, radius }],           one per team
// }
// emit(type, payload): every change something reacts to. What names a `team` and nothing else says
// so is for that team's eyes and ears only (`private: true`).
// rng: draws when the Boss moves and roars (the referee's page draws; mirrors are told).
export function createBountyRules({ roster, sites, config = BOUNTY, emit = () => {}, mirror = false, rng = Math.random }) {
  const status = new Map(); // combatant id -> { state, bleed, grace, revived, hold }
  const seen = new Map(); // team id -> Map<core id, pos>: time cores this team has walked up to
  const tally = new Map(); // elite id -> [{ team, amount, at }]: damage the squads did to it lately
  const state = {
    time: 0,
    deadline: config.clock.startSeconds, // the match's time at which everybody loses
    injected: 0,
    over: null, // { winner: team id | null, reason: "extract" | "wipe" | "timeout" }
    // stage: "whole" -> "charging" (cannot be hurt) -> "dark" -> dead. goal: where it is going next.
    boss: { pos: copy(sites.lair.pos), label: sites.lair.label, alive: true, stage: "whole", left: 0, goal: null },
    blackout: false,
    elites: sites.elites.map((site) => ({ id: site.id, zone: site.zone, pos: copy(site.pos), label: site.label, title: site.title, alive: true })),
    // Time cores. "held": still on a living Mini-Boss. "used": injected.
    cores: sites.elites.map((site) => ({ id: `core-${site.id}`, title: site.title, site: site.id, state: "held", pos: copy(site.pos), carrier: null, team: null })),
    injectors: (sites.injectors || []).map((post) => ({ id: post.id, pos: copy(post.pos), used: 0 })),
    echoes: (sites.echoes || []).map((post) => ({ id: post.id, pos: copy(post.pos) })),
    gate: { state: "sealed", left: 0 }, // sealed -> opening -> open
    gates: sites.gates.map((gate) => ({ ...gate, pos: copy(gate.pos) })),
    bounties: [
      { id: "boss", name: BOUNTY_NAMES.boss, state: "locked", pos: copy(sites.lair.pos), carrier: null, team: null },
    ],
    permits: new Map(), // team id -> { kills: Set<elite id>, read: Set<echo id>, unlocked }
    extractions: sites.extractions.map((point) => ({ ...point, pos: copy(point.pos), radius: point.radius ?? config.extraction.radius })),
    extracting: new Map(), // team id -> { point, progress }
    wiped: new Set(),
  };
  let moveAt = 0, roarAt = 0;

  const of = (id) => {
    if (!status.has(id)) status.set(id, { state: UP, bleed: 0, grace: 0, revived: 0, hold: null });
    return status.get(id);
  };
  const known = (team) => {
    if (!seen.has(team)) seen.set(team, new Map());
    return seen.get(team);
  };
  const permitOf = (team) => {
    if (!state.permits.has(team)) state.permits.set(team, { kills: new Set(), read: new Set(), unlocked: false });
    return state.permits.get(team);
  };
  const halvesOf = (team) => {
    const permit = permitOf(team), tune = config.permit;
    return permit.unlocked ? tune.halves : Math.min(tune.halves, permit.kills.size * tune.kill + permit.read.size * tune.echo);
  };
  const posOf = (combatant) => combatant.body.pos;
  const hunter = (id) => {
    const combatant = roster.get(id);
    return combatant && combatant.kind !== GARRISON ? combatant : null;
  };
  const between = ([least, most]) => least + rng() * (most - least);
  const carried = (id) => state.bounties.filter((bounty) => bounty.state === "carried" && bounty.carrier === id);
  const holding = (id) => state.cores.filter((core) => core.state === "carried" && core.carrier === id);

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
    state.extracting.delete(combatant.team);
  }

  function kill(id, cause, headshot = false) {
    const entry = of(id);
    if (entry.state === DEAD) return;
    drop(id);
    entry.state = DEAD;
    entry.hold = null;
    const combatant = roster.get(id);
    emit("hunter:dead", { id, team: combatant.team, cause, ...(headshot && { headshot }) });
    // Downed mates have nobody left to pick them up.
    const mates = roster.mates(id);
    if (!mates.some((mate) => of(mate.id).state === UP)) {
      for (const mate of mates) if (of(mate.id).state === DOWNED) kill(mate.id, "bleed");
    }
    if (roster.members(combatant.team).every((member) => of(member.id).state === DEAD) && !state.wiped.has(combatant.team)) {
      state.wiped.add(combatant.team);
      emit("team:wiped", { team: combatant.team, pos: copy(posOf(combatant)) });
      if (roster.teams.every((team) => state.wiped.has(team))) finish(null, "wipe");
    }
  }

  function finish(winner, reason) {
    if (state.over) return;
    state.over = { winner, reason };
    emit("match:over", { ...state.over });
  }

  // ---------------------------------------------------------------- a squad's leave

  // One more part of a team's three diamonds; the last one opens its way out.
  function credit(team, source) {
    const permit = permitOf(team), halves = halvesOf(team);
    if (permit.unlocked) return;
    emit("permit:gained", { team, halves, source, private: true });
    if (halves < config.permit.halves) return;
    permit.unlocked = true;
    emit("permit:unlocked", { team, private: true });
  }

  // Which squads had a part in a Mini-Boss's death: of the damage they did it in its last seconds,
  // everyone with a share worth the name.
  function partIn(site) {
    const { share, window } = config.permit, sums = new Map();
    let total = 0;
    for (const hit of tally.get(site) || []) {
      if (state.time - hit.at > window) continue;
      sums.set(hit.team, (sums.get(hit.team) || 0) + hit.amount);
      total += hit.amount;
    }
    return [...sums].filter(([, sum]) => total > 0 && sum / total >= share).map(([team]) => team);
  }

  // What an echo answers from `from`: who, which eighth of the compass, how far (0 near, 1, 2 far).
  // The nearest Mini-Boss still up, else the nearest gate.
  function answer(from) {
    const alive = state.elites.filter((elite) => elite.alive);
    const pool = alive.length ? alive : state.gates;
    const target = pool.reduce((best, entry) => (!best || flat(entry.pos, from) < flat(best.pos, from) ? entry : best), null);
    if (!target) return null;
    const step = (Math.PI * 2) / config.echo.sectors, far = flat(target.pos, from), [close, middling] = config.echo.bands;
    const title = titleDef(target.title, config);
    return {
      title: title?.id || null, beats: title?.beats || 1,
      bearing: Math.round(Math.atan2(target.pos.x - from.x, target.pos.z - from.z) / step) * step,
      band: far <= close ? 0 : far <= middling ? 1 : 2,
    };
  }

  // ---------------------------------------------------------------- holds

  const terminalNear = (pos) => state.gates.find((gate) => near(pos, gate.pos, config.gate.range));

  // What an interact press would do for this combatant right now, most urgent first.
  function action(combatant) {
    const pos = posOf(combatant);
    const { downed, bounty: pick, pickup, timeCore, echo } = config;
    const hold = (kind, target, seconds) => ({ kind, target, seconds, label: HOLD_LABEL[kind] });
    for (const mate of roster.mates(combatant.id)) {
      if (of(mate.id).state === DOWNED && near(pos, posOf(mate), downed.reviveRange)) return hold("revive", mate.id, downed.reviveSeconds);
    }
    for (const bounty of state.bounties) {
      if (bounty.state === "ground" && near(pos, bounty.pos, pick.range)) return hold("pickup", bounty.id, pick.pickupSeconds);
    }
    const mine = holding(combatant.id).length;
    if (mine < timeCore.carry) {
      const core = state.cores.find((entry) => entry.state === "ground" && near(pos, entry.pos, pickup.range));
      if (core) return hold("take", core.id, pickup.seconds);
    }
    if (mine) {
      const post = state.injectors.find((entry) => near(pos, entry.pos, timeCore.range));
      if (post) return hold("inject", post.id, timeCore.injectSeconds);
    }
    if (state.gate.state === "sealed") {
      const gate = terminalNear(pos);
      if (gate) return hold("gate", gate.id, config.gate.operateSeconds);
    }
    const post = state.echoes.find((entry) => near(pos, entry.pos, echo.range) && !permitOf(combatant.team).read.has(entry.id));
    return post ? hold("echo", post.id, echo.readSeconds) : null;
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
      emit("bounty:picked", { bounty: bounty.id, by, team, pos: copy(posOf(combatant)) });
    } else if (hold.kind === "take") {
      const core = state.cores.find((entry) => entry.id === hold.target);
      if (core?.state !== "ground") return;
      Object.assign(core, { state: "carried", carrier: by, team });
      known(team).delete(core.id);
      emit("core:picked", { core: core.id, title: core.title, by, team, pos: copy(posOf(combatant)) });
    } else if (hold.kind === "inject") {
      const core = holding(by)[0], post = state.injectors.find((entry) => entry.id === hold.target);
      if (!core || !post) return;
      Object.assign(core, { state: "used", carrier: null, team: null });
      post.used++;
      state.injected++;
      state.deadline = Math.min(config.clock.maxSeconds, state.deadline + config.clock.injectSeconds);
      emit("clock:added", { by, team, post: post.id, title: core.title, pos: post.pos, seconds: config.clock.injectSeconds, count: state.injected });
      const echo = answer(post.pos);
      if (echo) emit("echo:sent", { team, post: post.id, pos: post.pos, ...echo, private: true });
    } else if (hold.kind === "gate") {
      if (state.gate.state !== "sealed") return;
      Object.assign(state.gate, { state: "opening", left: config.gate.openSeconds });
      emit("gate:opening", { gate: hold.target, by, team, seconds: config.gate.openSeconds, pos: copy(posOf(combatant)) });
    } else if (hold.kind === "echo") {
      const post = state.echoes.find((entry) => entry.id === hold.target);
      if (!post || permitOf(team).read.has(post.id)) return;
      permitOf(team).read.add(post.id);
      const echo = answer(post.pos);
      if (echo) emit("echo:read", { team, by, post: post.id, pos: post.pos, ...echo });
      credit(team, "echo");
    }
  }

  function interact(combatant, entry, wants, dt) {
    const next = wants ? action(combatant) : null;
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

  // Somewhere else in the lair, away from where it is: of the far spots, the one the hunters are
  // furthest from. With none far enough, the furthest there is.
  function elsewhere(from, least) {
    const spots = sites.lair.spots?.length ? sites.lair.spots : [sites.lair.pos];
    const eyes = roster.hunters.filter((entry) => of(entry.id).state === UP).map(posOf);
    const room = (spot) => Math.min(30, ...eyes.map((eye) => flat(eye, spot)));
    const far = spots.filter((spot) => flat(spot, from) >= least);
    if (!far.length) return copy(spots.reduce((best, spot) => (flat(spot, from) > flat(best, from) ? spot : best)));
    return copy(far.reduce((best, spot) => (room(spot) > room(best) ? spot : best)));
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
      Object.assign(boss, { stage: "dark", left: 0, pos: elsewhere(from, tune.shiftMin), goal: null });
      state.blackout = true;
      moveAt = state.time + between(tune.reposition);
      roarAt = state.time + between(tune.roar) * 0.5; // the first comes early, out of the dark
      emit("boss:shifted", { from, pos: boss.pos });
      return;
    }
    if (state.time >= moveAt) {
      moveAt = state.time + between(tune.reposition);
      const spots = (sites.lair.spots || []).filter((spot) => flat(spot, boss.pos) >= 6 && flat(spot, boss.pos) <= 22);
      if (spots.length) boss.goal = copy(spots[Math.min(spots.length - 1, Math.floor(rng() * spots.length))]);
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

  function updateExtraction(dt) {
    for (const team of roster.teams) {
      const carrier = roster.members(team).find((member) => of(member.id).state === UP && carried(member.id).length);
      // A squad that has not earned its leave stands on its own ground for nothing.
      const point = carrier && permitOf(team).unlocked &&
        state.extractions.find((spot) => spot.team === team && near(posOf(carrier), spot.pos, spot.radius));
      const current = state.extracting.get(team);
      if (!point) {
        if (current) {
          state.extracting.delete(team);
          emit("extract:cancelled", { team, point: current.point, private: true });
        }
        continue;
      }
      if (!current || current.point !== point.id) {
        state.extracting.set(team, { point: point.id, progress: 0, carrier: carrier.id });
        emit("extract:started", { team, point: point.id, private: true });
        continue;
      }
      current.progress += dt / config.extraction.seconds;
      if (current.progress >= 1) {
        for (const bounty of carried(carrier.id)) bounty.state = "extracted";
        finish(team, "extract");
        return;
      }
    }
  }

  // Numbers on the wire are short: a centimetre and a hundredth of a second are plenty.
  const short = (value) => Math.round(value * 100) / 100;
  const spot = (pos) => [short(pos.x), short(pos.y), short(pos.z)];
  const unspot = ([x, y, z]) => ({ x, y, z });

  // A mirror between two snapshots: nothing is decided, the clocks on screen just keep running.
  function coast(dt) {
    state.time += dt;
    if (state.gate.state === "opening") state.gate.left = Math.max(0, state.gate.left - dt);
    if (state.boss.stage === "charging") state.boss.left = Math.max(0, state.boss.left - dt);
    for (const entry of status.values()) {
      if (entry.state === DOWNED) {
        entry.grace = Math.max(0, entry.grace - dt);
        entry.bleed = Math.max(0, entry.bleed - dt);
      }
      if (entry.hold) entry.hold.t = Math.min(entry.hold.seconds, entry.hold.t + dt);
    }
    for (const entry of state.extracting.values()) entry.progress = Math.min(0.999, entry.progress + dt / config.extraction.seconds);
  }

  const rules = {
    state,
    config,
    mirror,
    statusOf: (id) => of(id).state,
    isUp: (id) => of(id).state === UP,
    carrying: (id) => carried(id).map((bounty) => bounty.id),
    // The time core this hunter has on them, or null.
    coreOf: (id) => holding(id)[0] || null,
    halvesOf,
    unlocked: (team) => permitOf(team).unlocked,
    hostile: (a, b) => roster.hostile(a, b),

    // What `team` knows. The same shape serves the props and the bots.
    view(team) {
      const core = (id) => state.cores.find((entry) => entry.id === id);
      const permit = permitOf(team);
      return {
        gate: { state: state.gate.state, left: short(state.gate.left), points: state.gates },
        // A Mini-Boss that is gone has gone quiet: everybody can tell (config.pulse).
        elites: state.elites.map((elite) => ({ id: elite.id, zone: elite.zone, label: elite.label, pos: elite.pos, title: elite.title, cleared: !elite.alive })),
        cores: state.cores.filter((entry) => entry.state === "carried" && entry.team === team).map((entry) => ({ id: entry.id, title: entry.title, carrier: entry.carrier })),
        items: [...known(team)].map(([id, pos]) => ({ id, title: core(id).title, pos })),
        injectors: state.injectors,
        echoes: state.echoes.map((post) => ({ id: post.id, pos: post.pos, read: permit.read.has(post.id) })),
        permit: { halves: halvesOf(team), unlocked: permit.unlocked },
        boss: { ...state.boss },
        bounties: state.bounties,
        // Its way out, once it may use it.
        extraction: permit.unlocked ? state.extractions.find((point) => point.team === team) || null : null,
        extracting: [...state.extracting.keys()],
      };
    },

    // A hunter's health just reached zero. Returns "downed" (keep the body, start the bleed-out)
    // or "dead". Someone already down, out of revives, or with no mate standing dies outright.
    lethal(id, { cause = "combat", headshot = false } = {}) {
      const combatant = hunter(id);
      if (mirror) return of(id).state; // the host decides; its event says what happened
      if (!combatant || state.over) return DEAD;
      const entry = of(id);
      if (entry.state === DEAD) return DEAD;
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

    // A squad's hit on a Mini-Boss: remembered, for who had a part in it when it falls.
    eliteHit({ site, team, amount }) {
      if (mirror || !(amount > 0) || !state.elites.some((elite) => elite.id === site && elite.alive)) return;
      if (!tally.has(site)) tally.set(site, []);
      const list = tally.get(site), last = list.at(-1);
      if (last && last.team === team && state.time - last.at < 0.5) last.amount += amount;
      else list.push({ team, amount, at: state.time });
      while (list.length && state.time - list[0].at > config.permit.window) list.shift();
    },

    // A Mini-Boss fell: its time core lies where it died, for anyone.
    eliteKilled({ site, by = null, pos }) {
      const elite = state.elites.find((entry) => entry.id === site);
      if (mirror || !elite?.alive) return;
      elite.alive = false;
      const killer = by && hunter(by);
      const core = state.cores.find((entry) => entry.site === site);
      Object.assign(core, { state: "ground", pos: copy(pos) });
      const parts = partIn(site);
      if (killer) known(killer.team).set(core.id, copy(core.pos));
      emit("elite:killed", { site, by, team: killer?.team || null, title: elite.title, pos: copy(pos), core: core.id, parts });
      for (const team of parts) {
        permitOf(team).kills.add(site);
        credit(team, "kill");
      }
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

    // The Boss fell for good: its core is on the ground where it died, for anyone.
    bossKilled({ by = null, pos }) {
      if (mirror || !state.boss.alive || state.boss.stage !== "dark") return;
      state.boss.alive = false;
      const bounty = state.bounties[0];
      Object.assign(bounty, { state: "ground", pos: copy(pos) });
      emit("boss:killed", { by, team: (by && roster.get(by)?.team) || null, pos: bounty.pos });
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
      updateExtraction(dt);
      if (!state.over && state.time >= state.deadline) finish(null, "timeout");
    },

    // For the HUD prompt: what interact does here, and how far along a hold is.
    prompt(id) {
      const combatant = hunter(id), entry = of(id);
      if (!combatant || entry.state !== UP || state.over) return null;
      if (entry.hold) return { ...entry.hold, progress: Math.min(1, entry.hold.t / entry.hold.seconds) };
      const extracting = state.extracting.get(combatant.team);
      if (extracting) return { kind: "extract", label: "", seconds: config.extraction.seconds, progress: extracting.progress, passive: true };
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
      finish(null, reason);
    },

    // Everything a mirror needs to answer like this object, as plain JSON: a page that comes in late
    // is in the dark, in the second half, with the clock as it stands. Static things (where the
    // gates, the posts and the ways out are) are not in it: both sides dealt them from the same seed.
    snapshot() {
      const { boss } = state;
      return {
        time: short(state.time),
        clock: [state.deadline, state.injected],
        over: state.over,
        boss: [boss.alive ? 1 : 0, boss.stage, short(boss.left), spot(boss.pos)],
        dark: state.blackout ? 1 : 0,
        elites: state.elites.map((elite) => (elite.alive ? 1 : 0)),
        cores: state.cores.map((core) => [core.state, spot(core.pos), core.carrier, core.team]),
        posts: state.injectors.map((post) => post.used),
        gate: [state.gate.state, short(state.gate.left)],
        bounties: state.bounties.map((bounty) => [bounty.state, spot(bounty.pos), bounty.carrier, bounty.team]),
        permits: [...state.permits].map(([team, permit]) => [team, [...permit.kills], [...permit.read], permit.unlocked ? 1 : 0]),
        extracting: [...state.extracting].map(([team, entry]) => [team, entry.point, short(entry.progress), entry.carrier]),
        wiped: [...state.wiped],
        status: [...status].map(([id, entry]) => [id, entry.state, short(entry.bleed), short(entry.grace), entry.revived,
          entry.hold ? [entry.hold.kind, entry.hold.target, entry.hold.seconds, short(entry.hold.t)] : null]),
        seen: [...seen].map(([team, memory]) => [team, [...memory].map(([id, pos]) => [id, spot(pos)])]),
      };
    },

    // A snapshot from the referee replaces what this object holds. Announces nothing: the events
    // travel on their own.
    restore(snap) {
      state.time = snap.time;
      [state.deadline, state.injected] = snap.clock;
      state.over = snap.over || null;
      const [alive, stage, left, pos] = snap.boss;
      Object.assign(state.boss, { alive: Boolean(alive), stage, left, pos: unspot(pos) });
      state.blackout = Boolean(snap.dark);
      state.elites.forEach((elite, index) => { elite.alive = Boolean(snap.elites[index]); });
      state.cores.forEach((core, index) => {
        const [coreState, at, carrier, team] = snap.cores[index];
        Object.assign(core, { state: coreState, pos: unspot(at), carrier, team });
      });
      state.injectors.forEach((post, index) => { post.used = snap.posts[index] || 0; });
      [state.gate.state, state.gate.left] = snap.gate;
      state.bounties.forEach((bounty, index) => {
        const [bountyState, at, carrier, team] = snap.bounties[index];
        Object.assign(bounty, { state: bountyState, pos: unspot(at), carrier, team });
      });
      state.permits.clear();
      for (const [team, kills, read, unlocked] of snap.permits) state.permits.set(team, { kills: new Set(kills), read: new Set(read), unlocked: Boolean(unlocked) });
      state.extracting.clear();
      for (const [team, point, progress, carrier] of snap.extracting) state.extracting.set(team, { point, progress, carrier });
      state.wiped.clear();
      for (const team of snap.wiped) state.wiped.add(team);
      status.clear();
      for (const [id, entryState, bleed, grace, revived, hold] of snap.status) {
        status.set(id, { state: entryState, bleed, grace, revived,
          hold: hold ? { kind: hold[0], target: hold[1], seconds: hold[2], t: hold[3], label: HOLD_LABEL[hold[0]] } : null });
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
