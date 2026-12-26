// Bounty extraction: the whole match as a state machine. Pure logic, no rendering and no input
// devices: it reads positions from the roster and one "interact" intent per combatant, so a player,
// a bot or a networked client all drive it the same way. Safe to import from Node unit tests.
//
// A match, in order: elite squads on the surface, some of them carrying a gate key; a key put into
// a bunker terminal opens every door to the hall twenty seconds later; the Boss down there drops
// the one bounty; a team stands its carrier on its own way out and wins.
//
// `state` is the referee's truth, hidden things included. Anything a team shows or acts on comes
// from `view(team)`: the surface phase is silent, and a team only knows what it did or walked up to.
//
// In a networked match one page referees (the host) and the others hold a mirror: the same object
// made with `mirror: true`, which decides nothing. The host's `snapshot()` goes into the mirror's
// `restore()` a few times a second and the host's events are replayed to whoever listens, so the
// HUD, the props and the prompts read a mirror exactly as they read the real thing.
import { BOUNTY, BOUNTY_NAMES } from "./bounty-config.js";
import { GARRISON } from "./teams.js";

const UP = "up", DOWNED = "downed", DEAD = "dead";
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const near = (a, b, range, height = 2.6) => flat(a, b) <= range && Math.abs((a.y || 0) - (b.y || 0)) <= height;
const copy = (pos) => ({ x: pos.x, y: pos.y || 0, z: pos.z });

// sites: {
//   lair: { pos, label },
//   elites: [{ id, zone, pos, label, perk, key }],     key: this squad carries a gate key
//   gates: [{ id, label, pos }],                        the terminals, one per bunker door
//   extractions: [{ id, team, label, pos, radius }],    one per team
// }
// emit(type, payload): every change worth telling someone. Map-wide broadcasts carry
// `broadcast: true` and a ready-made `text`. Everything else that names a `team` is for that team's
// eyes only.
export function createBountyRules({ roster, sites, config = BOUNTY, emit = () => {}, mirror = false }) {
  const status = new Map(); // combatant id -> { state, bleed, grace, revived, hold }
  const intel = new Map(); // team id -> { cleared: Set<elite id>, seen: Map<item id, pos> }
  const state = {
    time: 0,
    over: null, // { winner: team id | null, reason: "extract" | "wipe" | "timeout" }
    boss: { pos: copy(sites.lair.pos), label: sites.lair.label, alive: true },
    elites: sites.elites.map((site) => ({ id: site.id, zone: site.zone, pos: copy(site.pos), label: site.label, perk: site.perk, alive: true })),
    // Keys and perk chips. "held": still on a living elite. "used": spent.
    items: sites.elites.flatMap((site) => [
      ...(site.key ? [{ id: `key-${site.id}`, kind: "key", name: BOUNTY_NAMES.key, site: site.id, state: "held", pos: copy(site.pos), carrier: null, team: null }] : []),
      { id: `chip-${site.id}`, kind: "chip", name: BOUNTY_NAMES.chip, perk: site.perk, site: site.id, state: "held", pos: copy(site.pos), carrier: null, team: null },
    ]),
    gate: { state: "sealed", left: 0 }, // sealed -> opening -> open
    gates: sites.gates.map((gate) => ({ ...gate, pos: copy(gate.pos) })),
    bounties: [
      { id: "boss", name: BOUNTY_NAMES.boss, state: "locked", pos: copy(sites.lair.pos), carrier: null, team: null, reveal: 0 },
    ],
    perks: new Map(), // team id -> Set<perk id>
    extractions: sites.extractions.map((point) => ({ ...point, pos: copy(point.pos), radius: point.radius ?? config.extraction.radius })),
    extracting: new Map(), // team id -> { point, progress }
    wiped: new Set(),
  };

  const of = (id) => {
    if (!status.has(id)) status.set(id, { state: UP, bleed: 0, grace: 0, revived: 0, hold: null });
    return status.get(id);
  };
  const known = (team) => {
    if (!intel.has(team)) intel.set(team, { cleared: new Set(), seen: new Map() });
    return intel.get(team);
  };
  const posOf = (combatant) => combatant.body.pos;
  const hunter = (id) => {
    const combatant = roster.get(id);
    return combatant && combatant.kind !== GARRISON ? combatant : null;
  };
  const teamName = (team) => config.teams.find((entry) => entry.id === team)?.name || team;
  const broadcast = (type, payload) => emit(type, { ...payload, broadcast: true });
  const carried = (id) => state.bounties.filter((bounty) => bounty.state === "carried" && bounty.carrier === id);
  const holding = (id) => state.items.filter((item) => item.state === "carried" && item.carrier === id);
  const perksOf = (team) => {
    if (!state.perks.has(team)) state.perks.set(team, new Set());
    return state.perks.get(team);
  };
  const teamOf = (idOrTeam) => roster.get(idOrTeam)?.team ?? idOrTeam;
  // The sum of one field over a team's perks: "speed", "damageTaken", "handling", "bleedBonus".
  const perkValue = (idOrTeam, field) => {
    let total = 0;
    for (const perk of perksOf(teamOf(idOrTeam))) total += config.perks[perk]?.[field] || 0;
    return total;
  };

  function drop(id) {
    const combatant = roster.get(id);
    for (const bounty of carried(id)) {
      bounty.state = "ground";
      bounty.pos = copy(posOf(combatant));
      bounty.carrier = null;
      const team = bounty.team;
      bounty.team = null;
      broadcast("bounty:dropped", { bounty: bounty.id, pos: bounty.pos, team, text: `${bounty.name}掉落 · ${teamName(team)}的持有者倒下` });
    }
    // Keys fall where their carrier does, and only that team is told.
    for (const item of holding(id)) {
      const team = item.team;
      Object.assign(item, { state: "ground", pos: copy(posOf(combatant)), carrier: null, team: null });
      known(team).seen.set(item.id, copy(item.pos));
      emit("item:dropped", { item: item.id, kind: item.kind, pos: item.pos, team, by: id });
    }
    state.extracting.delete(combatant.team);
  }

  function give(bounty, combatant) {
    bounty.state = "carried";
    bounty.carrier = combatant.id;
    bounty.team = combatant.team;
    bounty.reveal = 0;
    broadcast("bounty:picked", { bounty: bounty.id, by: combatant.id, team: combatant.team, pos: copy(posOf(combatant)), text: `${teamName(combatant.team)}拿到了${bounty.name}` });
  }

  function take(item, combatant) {
    known(combatant.team).seen.delete(item.id);
    if (item.kind === "chip") {
      item.state = "used";
      perksOf(combatant.team).add(item.perk);
      emit("item:picked", { item: item.id, kind: item.kind, perk: item.perk, by: combatant.id, team: combatant.team });
      emit("perk:gained", { perk: item.perk, by: combatant.id, team: combatant.team });
      return;
    }
    Object.assign(item, { state: "carried", carrier: combatant.id, team: combatant.team });
    emit("item:picked", { item: item.id, kind: item.kind, by: combatant.id, team: combatant.team });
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
      broadcast("team:wiped", { team: combatant.team, pos: copy(posOf(combatant)), text: `${teamName(combatant.team)}全灭` });
      if (roster.teams.every((team) => state.wiped.has(team))) finish(null, "wipe");
    }
  }

  function finish(winner, reason) {
    if (state.over) return;
    state.over = { winner, reason };
    emit("match:over", { ...state.over });
  }

  const terminalNear = (pos) => state.gates.find((gate) => near(pos, gate.pos, config.gate.range));

  // What a hold is called on screen. Made from this page's own names, so a hold that came in a
  // snapshot reads right here ("救起 你" is only true on the page of whoever is down).
  function holdLabel(kind, target) {
    if (kind === "revive") return `救起 ${roster.get(target)?.name || ""}`;
    if (kind === "pickup") return `拾取${state.bounties.find((bounty) => bounty.id === target)?.name || ""}`;
    if (kind === "take") {
      const item = state.items.find((entry) => entry.id === target);
      return item?.kind === "key" ? `拾取${item.name}` : `装上特性 · ${config.perks[item?.perk]?.name || item?.perk || ""}`;
    }
    return "插入闸门密钥";
  }

  // What an interact press would do for this combatant right now, most urgent first.
  function action(combatant) {
    const pos = posOf(combatant);
    const { downed, bounty: pick, pickup } = config;
    for (const mate of roster.mates(combatant.id)) {
      if (of(mate.id).state === DOWNED && near(pos, posOf(mate), downed.reviveRange))
        return { kind: "revive", target: mate.id, seconds: downed.reviveSeconds, label: holdLabel("revive", mate.id) };
    }
    for (const bounty of state.bounties) {
      if (bounty.state === "ground" && near(pos, bounty.pos, pick.range))
        return { kind: "pickup", target: bounty.id, seconds: pick.pickupSeconds, label: holdLabel("pickup", bounty.id) };
    }
    for (const kind of ["key", "chip"]) {
      const item = state.items.find((entry) => entry.kind === kind && entry.state === "ground" && near(pos, entry.pos, pickup.range));
      if (!item) continue;
      // A perk the team already has is left for someone else.
      if (kind === "chip" && perksOf(combatant.team).has(item.perk)) continue;
      return { kind: "take", target: item.id, seconds: pickup.seconds, label: holdLabel("take", item.id) };
    }
    if (state.gate.state === "sealed" && holding(combatant.id).some((item) => item.kind === "key")) {
      const gate = terminalNear(pos);
      if (gate) return { kind: "gate", target: gate.id, seconds: config.gate.insertSeconds, label: holdLabel("gate", gate.id) };
    }
    return null;
  }

  function complete(combatant, hold) {
    if (hold.kind === "revive") {
      const entry = of(hold.target);
      entry.state = UP;
      entry.revived++;
      entry.bleed = 0;
      const health = Math.max(config.downed.reviveHealth, perkValue(combatant.team, "reviveHealth"));
      emit("hunter:revived", { id: hold.target, by: combatant.id, team: combatant.team, health });
    } else if (hold.kind === "pickup") {
      give(state.bounties.find((bounty) => bounty.id === hold.target), combatant);
    } else if (hold.kind === "take") {
      const item = state.items.find((entry) => entry.id === hold.target);
      if (item?.state === "ground") take(item, combatant);
    } else if (hold.kind === "gate") {
      const key = holding(combatant.id).find((item) => item.kind === "key");
      if (!key || state.gate.state !== "sealed") return;
      Object.assign(key, { state: "used", carrier: null, team: null });
      state.gate.state = "opening";
      state.gate.left = config.gate.openSeconds;
      emit("gate:inserted", { gate: hold.target, by: combatant.id, team: combatant.team });
      // Who and where stay out of the alarm.
      broadcast("gate:opening", { seconds: config.gate.openSeconds, text: `地下闸门正在开启 · ${config.gate.openSeconds} 秒` });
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

  function updateGate(dt) {
    if (state.gate.state !== "opening") return;
    state.gate.left -= dt;
    if (state.gate.left > 0) return;
    state.gate.left = 0;
    state.gate.state = "open";
    broadcast("gate:open", { text: "地下闸门已开启" });
  }

  // What each team has walked up to: a stronghold already cleared, a key or chip on the ground,
  // or the bare ground where one used to lie.
  function updateIntel() {
    const range = config.elites.noticeRange;
    for (const team of roster.teams) {
      const eyes = roster.members(team).filter((member) => member.kind !== GARRISON && of(member.id).state === UP).map(posOf);
      if (!eyes.length) continue;
      const sees = (pos) => eyes.some((eye) => near(eye, pos, range, 6));
      const info = known(team);
      for (const elite of state.elites) {
        if (elite.alive || info.cleared.has(elite.id) || !sees(elite.pos)) continue;
        info.cleared.add(elite.id);
        emit("elite:found", { site: elite.id, team });
      }
      for (const item of state.items) {
        const remembered = info.seen.get(item.id);
        if (item.state === "ground" && sees(item.pos)) {
          if (!remembered || flat(remembered, item.pos) > 0.5) info.seen.set(item.id, copy(item.pos));
        } else if (remembered && sees(remembered)) {
          info.seen.delete(item.id);
        }
      }
    }
  }

  function reveal(bounty) {
    bounty.reveal = config.bounty.revealEvery;
    bounty.pos = copy(posOf(roster.get(bounty.carrier)));
    emit("bounty:revealed", { bounty: bounty.id, team: bounty.team, pos: bounty.pos });
  }

  function updateExtraction(dt) {
    for (const team of roster.teams) {
      const carrier = roster.members(team).find((member) => of(member.id).state === UP && carried(member.id).length);
      const point = carrier && state.extractions.find((spot) => spot.team === team && near(posOf(carrier), spot.pos, spot.radius));
      const current = state.extracting.get(team);
      if (!point) {
        if (current) {
          state.extracting.delete(team);
          emit("extract:cancelled", { team, point: current.point });
        }
        continue;
      }
      if (!current || current.point !== point.id) {
        state.extracting.set(team, { point: point.id, progress: 0, carrier: carrier.id });
        // The way out is the team's own secret; the carrier's beacon is what gives it away.
        broadcast("extract:started", { team, point: point.id, text: `${teamName(team)}正在撤离` });
        for (const bounty of carried(carrier.id)) reveal(bounty);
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
    holdsKey: (id) => holding(id).some((item) => item.kind === "key"),
    hostile: (a, b) => roster.hostile(a, b),
    perksOf: (idOrTeam) => [...perksOf(teamOf(idOrTeam))],
    hasPerk: (idOrTeam, perk) => perksOf(teamOf(idOrTeam)).has(perk),
    perkValue,

    // What `team` knows. The same shape serves the HUD, the map and the bots.
    view(team) {
      const info = known(team);
      const item = (id) => state.items.find((entry) => entry.id === id);
      return {
        gate: { state: state.gate.state, left: state.gate.left, points: state.gates },
        elites: state.elites.map((elite) => ({ id: elite.id, zone: elite.zone, label: elite.label, pos: elite.pos, perk: elite.perk, cleared: info.cleared.has(elite.id) })),
        keys: state.items.filter((entry) => entry.kind === "key" && entry.state === "carried" && entry.team === team).map((entry) => ({ id: entry.id, carrier: entry.carrier })),
        items: [...info.seen].map(([id, pos]) => ({ id, kind: item(id).kind, perk: item(id).perk || null, pos })),
        perks: [...perksOf(team)],
        boss: { ...state.boss },
        bounties: state.bounties,
        extraction: state.extractions.find((point) => point.team === team) || null,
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
      entry.bleed = config.downed.bleedSeconds + perkValue(combatant.team, "bleedBonus");
      entry.grace = config.downed.grace;
      entry.hold = null;
      emit("hunter:downed", { id, team: combatant.team, cause, seconds: entry.bleed });
      return DOWNED;
    },

    // An elite fell: its chip, and its key if it had one, lie where it died. Nobody is told but
    // the team that did it.
    eliteKilled({ site, by = null, pos }) {
      const elite = state.elites.find((entry) => entry.id === site);
      if (mirror || !elite?.alive) return;
      elite.alive = false;
      const killer = by && hunter(by);
      const drops = state.items.filter((item) => item.site === site && item.state === "held");
      for (const item of drops) Object.assign(item, { state: "ground", pos: copy(pos) });
      if (killer) {
        const info = known(killer.team);
        info.cleared.add(site);
        for (const item of drops) info.seen.set(item.id, copy(item.pos));
      }
      emit("elite:killed", { site, by, team: killer?.team || null, pos: copy(pos), perk: elite.perk, key: drops.some((item) => item.kind === "key") });
    },

    // The Boss fell: its core is on the ground where it died, for anyone.
    bossKilled({ by = null, pos }) {
      if (mirror || !state.boss.alive) return;
      state.boss.alive = false;
      const bounty = state.bounties[0];
      bounty.state = "ground";
      bounty.pos = copy(pos);
      const killer = by && roster.get(by);
      broadcast("boss:killed", { by, team: killer?.team || null, pos: bounty.pos, text: `${killer ? `${teamName(killer.team)}击杀了 Boss` : "Boss 已倒下"} · ${state.boss.label}` });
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
      updateIntel();
      for (const bounty of state.bounties) {
        if (bounty.state !== "carried") continue;
        bounty.reveal -= dt;
        if (bounty.reveal <= 0) reveal(bounty);
      }
      updateExtraction(dt);
      if (!state.over && state.time >= config.matchSeconds) finish(null, "timeout");
    },

    // For the HUD prompt: what interact does here, and how far along a hold is.
    prompt(id) {
      const combatant = hunter(id), entry = of(id);
      if (!combatant || entry.state !== UP || state.over) return null;
      if (entry.hold) return { ...entry.hold, progress: Math.min(1, entry.hold.t / entry.hold.seconds) };
      const extracting = state.extracting.get(combatant.team);
      if (extracting) return { kind: "extract", label: "撤离中 · 守住这里", progress: extracting.progress, passive: true };
      const next = action(combatant);
      if (next) return { ...next, progress: 0 };
      if (state.gate.state !== "open" && terminalNear(posOf(combatant))) {
        const label = state.gate.state === "opening" ? `闸门开启中 · ${Math.ceil(state.gate.left)} 秒` : "闸门已封闭 · 需要闸门密钥";
        return { kind: "locked", label, progress: state.gate.state === "opening" ? 1 - state.gate.left / config.gate.openSeconds : 0, passive: true };
      }
      return null;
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

    // Everything a mirror needs to answer like this object, as plain JSON. Static things (where
    // the gates and the ways out are) are not in it: both sides dealt them from the same seed.
    snapshot() {
      return {
        time: short(state.time),
        over: state.over,
        boss: state.boss.alive ? 1 : 0,
        elites: state.elites.map((elite) => (elite.alive ? 1 : 0)),
        items: state.items.map((item) => [item.state, spot(item.pos), item.carrier, item.team]),
        gate: [state.gate.state, short(state.gate.left)],
        bounties: state.bounties.map((bounty) => [bounty.state, spot(bounty.pos), bounty.carrier, bounty.team, short(bounty.reveal)]),
        perks: [...state.perks].map(([team, set]) => [team, [...set]]),
        extracting: [...state.extracting].map(([team, entry]) => [team, entry.point, short(entry.progress), entry.carrier]),
        wiped: [...state.wiped],
        status: [...status].map(([id, entry]) => [id, entry.state, short(entry.bleed), short(entry.grace), entry.revived,
          entry.hold ? [entry.hold.kind, entry.hold.target, entry.hold.seconds, short(entry.hold.t)] : null]),
        intel: [...intel].map(([team, info]) => [team, [...info.cleared], [...info.seen].map(([id, pos]) => [id, spot(pos)])]),
      };
    },

    // A snapshot from the referee replaces what this object holds. Announces nothing: the events
    // travel on their own.
    restore(snap) {
      state.time = snap.time;
      state.over = snap.over || null;
      state.boss.alive = Boolean(snap.boss);
      state.elites.forEach((elite, index) => { elite.alive = Boolean(snap.elites[index]); });
      state.items.forEach((item, index) => {
        const [itemState, pos, carrier, team] = snap.items[index];
        Object.assign(item, { state: itemState, pos: unspot(pos), carrier, team });
      });
      [state.gate.state, state.gate.left] = snap.gate;
      state.bounties.forEach((bounty, index) => {
        const [bountyState, pos, carrier, team, reveal] = snap.bounties[index];
        Object.assign(bounty, { state: bountyState, pos: unspot(pos), carrier, team, reveal });
      });
      state.perks.clear();
      for (const [team, list] of snap.perks) state.perks.set(team, new Set(list));
      state.extracting.clear();
      for (const [team, point, progress, carrier] of snap.extracting) state.extracting.set(team, { point, progress, carrier });
      state.wiped.clear();
      for (const team of snap.wiped) state.wiped.add(team);
      status.clear();
      for (const [id, entryState, bleed, grace, revived, hold] of snap.status) {
        status.set(id, { state: entryState, bleed, grace, revived,
          hold: hold ? { kind: hold[0], target: hold[1], seconds: hold[2], t: hold[3], label: holdLabel(hold[0], hold[1]) } : null });
      }
      intel.clear();
      for (const [team, cleared, seen] of snap.intel) intel.set(team, { cleared: new Set(cleared), seen: new Map(seen.map(([id, pos]) => [id, unspot(pos)])) });
    },

    timeLeft: () => Math.max(0, config.matchSeconds - state.time),
    graceLeft: (id) => of(id).grace,
    bleedLeft: (id) => (of(id).state === DOWNED ? Math.max(0, of(id).bleed) : 0),
    revivesLeft: (id) => Math.max(0, config.downed.revives - of(id).revived),
  };
  return rules;
}
