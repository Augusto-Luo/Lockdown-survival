// 3v3 对抗: the round-based mode as a state machine. Pure logic like bounty-rules.js, and it answers
// to the same names, so the raid (src/raid/raid.js), the bots, the netplay link and the HUD drive it
// the way they drive a bounty match. Safe to import from Node unit tests.
//
// A round, in order:
//   freeze  everyone stands at their squad's spawn for `freezeSeconds`; nobody can be hurt
//   live    the fight. It ends when one squad has nobody standing, or when the round clock runs out
//   result  the result stays up for `resultSeconds`; nobody can be hurt
// then the next round is dealt (`round:start`: every page puts its own player back, the host its
// bots) with the squads on swapped sides. First squad to `roundsToWin` rounds takes the match.
//
// What is left of a bounty match's state is there and inert (no elites, no items, the gate sealed
// for good), so nothing that reads a bounty view needs to know which mode it is in.
import { GARRISON } from "./teams.js";
import { skirmishConfig } from "./skirmish-config.js";

const UP = "up", DOWNED = "downed", DEAD = "dead";
const FREEZE = "freeze", LIVE = "live", RESULT = "result";
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const near = (a, b, range, height = 2.6) => flat(a, b) <= range && Math.abs((a.y || 0) - (b.y || 0)) <= height;
const copy = (pos) => ({ x: pos.x, y: pos.y || 0, z: pos.z });
const short = (value) => Math.round(value * 100) / 100;

// How much fight a combatant has left, for the count at time-out: health plus armour.
const bodyVitals = (combatant) => Math.max(0, combatant.body?.hp ?? combatant.body?.health ?? 0) + Math.max(0, combatant.body?.armorDurability || 0);

// sites: { lair: { pos, label }, gates: [...] }   (the lair is only a name for the arena's middle)
// emit(type, payload): as in bounty-rules.js. `round:start`, `round:live`, `round:over` are new.
// vitals(combatant): health + armour of one combatant; the raid supplies its own player's.
export function createSkirmishRules({ roster, sites, config = skirmishConfig(), emit = () => {}, mirror = false, vitals = bodyVitals }) {
  const rounds = config.skirmish;
  const status = new Map(); // combatant id -> { state, bleed, grace, revived, hold }
  const gone = new Set(); // hunters who left the match: dead in every round from then on
  const order = config.teams.map((team) => team.id);
  const state = {
    time: 0,
    over: null, // { winner: team id | null, reason: "rounds" | "cap" | ..., score }
    round: { n: 1, phase: FREEZE, left: rounds.freezeSeconds, clock: rounds.roundSeconds, winner: null, reason: null },
    score: Object.fromEntries(order.map((team) => [team, 0])),
    history: [], // [{ n, winner, reason }]
    // The bounty fields, inert.
    boss: { pos: copy(sites.lair.pos), label: sites.lair.label, alive: false },
    elites: [],
    items: [],
    gate: { state: "sealed", left: 0 },
    gates: (sites.gates || []).map((gate) => ({ ...gate, pos: copy(gate.pos) })),
    bounties: [],
    perks: new Map(),
    extractions: [],
    extracting: new Map(),
    wiped: new Set(), // squads with nobody left this round
  };

  const of = (id) => {
    if (!status.has(id)) status.set(id, { state: UP, bleed: 0, grace: 0, revived: 0, hold: null });
    return status.get(id);
  };
  const posOf = (combatant) => combatant.body.pos;
  const hunter = (id) => {
    const combatant = roster.get(id);
    return combatant && combatant.kind !== GARRISON ? combatant : null;
  };
  const teamName = (team) => config.teams.find((entry) => entry.id === team)?.name || team;
  const broadcast = (type, payload) => emit(type, { ...payload, broadcast: true });
  const standing = (team) => roster.members(team).filter((member) => of(member.id).state === UP);
  const scoreLine = () => order.map((team) => `${teamName(team)} ${state.score[team] || 0}`).join(" : ");

  // Which end of the arena a squad starts this round on: 0 or 1, swapped every round.
  const sideOf = (team, n = state.round.n) => (Math.max(0, order.indexOf(team)) + n - 1) % 2;

  function finish(winner, reason) {
    if (state.over) return;
    state.over = { winner, reason, score: { ...state.score } };
    emit("match:over", { ...state.over });
  }

  const REASON = { wipe: "全歼对手", timeout: "时间到 · 人数占优", vitals: "时间到 · 状态占优", draw: "平局 · 不计分" };

  // The live round is decided: a point for the winner (none for a drawn round), then either the
  // match is over or the result stays up until the next round is dealt.
  function endRound(winner, reason) {
    const round = state.round;
    if (round.phase !== LIVE || state.over) return;
    Object.assign(round, { phase: RESULT, left: rounds.resultSeconds, winner, reason });
    if (winner) state.score[winner] = (state.score[winner] || 0) + 1;
    state.history.push({ n: round.n, winner, reason });
    for (const entry of status.values()) entry.hold = null;
    broadcast("round:over", {
      round: round.n, winner, reason, score: { ...state.score },
      text: `第 ${round.n} 回合 · ${winner ? `${teamName(winner)}胜` : "平局"} · ${REASON[reason] || reason} · ${scoreLine()}`,
    });
    if (winner && state.score[winner] >= rounds.roundsToWin) return finish(winner, "rounds");
    if (round.n >= rounds.cap) {
      const [first, second] = [...order].sort((a, b) => state.score[b] - state.score[a]);
      finish(state.score[first] > state.score[second] ? first : null, "cap");
    }
  }

  // One squad with nobody standing loses the round; both at once is a drawn round.
  function judge() {
    if (state.round.phase !== LIVE) return;
    const left = order.filter((team) => roster.members(team).some((member) => of(member.id).state !== DEAD));
    if (left.length === order.length) return;
    endRound(left.length === 1 ? left[0] : null, left.length === 1 ? "wipe" : "draw");
  }

  // The round clock ran out: the squad with more members standing takes it, then the one with more
  // health and armour left between them; else nobody does.
  function timeUp() {
    const count = order.map((team) => standing(team).length);
    if (count[0] !== count[1]) return endRound(order[count[0] > count[1] ? 0 : 1], "timeout");
    const total = order.map((team) => standing(team).reduce((sum, member) => sum + vitals(member), 0));
    if (Math.abs(total[0] - total[1]) > rounds.vitalsMargin) return endRound(order[total[0] > total[1] ? 0 : 1], "vitals");
    endRound(null, "draw");
  }

  function kill(id, cause, headshot = false) {
    const entry = of(id);
    if (entry.state === DEAD) return;
    entry.state = DEAD;
    entry.hold = null;
    const combatant = roster.get(id);
    emit("hunter:dead", { id, team: combatant.team, cause, ...(headshot && { headshot }) });
    // Downed mates have nobody left to pick them up.
    const mates = roster.mates(id);
    if (!mates.some((mate) => of(mate.id).state === UP)) {
      for (const mate of mates) if (of(mate.id).state === DOWNED) kill(mate.id, "bleed");
    }
    if (roster.members(combatant.team).every((member) => of(member.id).state === DEAD)) state.wiped.add(combatant.team);
    judge();
  }

  // Everyone back on their feet for the next round, except whoever left the match.
  function deal(n) {
    Object.assign(state.round, { n, phase: FREEZE, left: rounds.freezeSeconds, clock: rounds.roundSeconds, winner: null, reason: null });
    state.wiped.clear();
    for (const combatant of roster.hunters) {
      Object.assign(of(combatant.id), { state: gone.has(combatant.id) ? DEAD : UP, bleed: 0, grace: 0, revived: 0, hold: null });
    }
    for (const team of order) if (roster.members(team).every((member) => of(member.id).state === DEAD)) state.wiped.add(team);
    emit("round:start", { round: n, sides: Object.fromEntries(order.map((team) => [team, sideOf(team, n)])), seconds: rounds.freezeSeconds, score: { ...state.score } });
  }

  const holdLabel = (kind, target) => `救起 ${roster.get(target)?.name || ""}`;

  // The one thing an interact press does here: pick a downed squadmate up.
  function action(combatant) {
    if (state.round.phase !== LIVE) return null;
    const pos = posOf(combatant), { downed } = config;
    for (const mate of roster.mates(combatant.id)) {
      if (of(mate.id).state === DOWNED && near(pos, posOf(mate), downed.reviveRange))
        return { kind: "revive", target: mate.id, seconds: downed.reviveSeconds, label: holdLabel("revive", mate.id) };
    }
    return null;
  }

  function interact(combatant, entry, wants, dt) {
    const next = wants ? action(combatant) : null;
    if (!next) {
      entry.hold = null;
      return;
    }
    if (!entry.hold || entry.hold.kind !== next.kind || entry.hold.target !== next.target) entry.hold = { ...next, t: 0 };
    entry.hold.t += dt;
    if (entry.hold.t < entry.hold.seconds) return;
    const done = entry.hold, target = of(done.target);
    entry.hold = null;
    target.state = UP;
    target.revived++;
    target.bleed = 0;
    emit("hunter:revived", { id: done.target, by: combatant.id, team: combatant.team, health: config.downed.reviveHealth });
  }

  // A mirror between two snapshots: nothing is decided, the clocks on screen just keep running.
  function coast(dt) {
    state.time += dt;
    const round = state.round;
    round.left = Math.max(0, round.left - dt);
    if (round.phase === LIVE) round.clock = round.left;
    for (const entry of status.values()) {
      if (entry.state === DOWNED) {
        entry.grace = Math.max(0, entry.grace - dt);
        entry.bleed = Math.max(0, entry.bleed - dt);
      }
      if (entry.hold) entry.hold.t = Math.min(entry.hold.seconds, entry.hold.t + dt);
    }
  }

  const rules = {
    mode: "skirmish",
    state,
    config,
    mirror,
    statusOf: (id) => of(id).state,
    isUp: (id) => of(id).state === UP,
    carrying: () => [],
    holdsKey: () => false,
    hostile: (a, b) => roster.hostile(a, b),
    perksOf: () => [],
    hasPerk: () => false,
    perkValue: () => 0,
    sideOf,
    scoreLine,
    // This hunter walked out of the match: no later round brings them back.
    left: (id) => gone.has(id),
    // True whenever nobody may be hurt: before a round goes live and after it is decided.
    get truce() { return state.round.phase !== LIVE; },
    get phase() { return state.round.phase; },

    // What `team` knows: everything, there is nothing hidden in a skirmish.
    view() {
      return {
        gate: { state: "sealed", left: 0, points: state.gates },
        elites: [], keys: [], items: [], perks: [],
        boss: { ...state.boss },
        bounties: [],
        extraction: null,
        extracting: [],
        round: state.round,
        score: state.score,
      };
    },

    // A hunter's health just reached zero. Returns "downed" or "dead", as in a bounty match.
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
      entry.state = DOWNED;
      entry.bleed = config.downed.bleedSeconds;
      entry.grace = config.downed.grace;
      entry.hold = null;
      emit("hunter:downed", { id, team: combatant.team, cause, seconds: entry.bleed });
      return DOWNED;
    },

    eliteKilled() {},
    bossKilled() {},

    // intents: { [combatant id]: { interact: boolean } } — a held interact key, or a bot's wish.
    update(dt, intents = {}) {
      if (state.over || !(dt > 0)) return;
      if (mirror) return coast(dt);
      state.time += dt;
      const round = state.round;
      round.left -= dt;
      if (round.phase === FREEZE) {
        if (round.left > 0) return;
        Object.assign(round, { phase: LIVE, left: rounds.roundSeconds, clock: rounds.roundSeconds });
        broadcast("round:live", { round: round.n, seconds: rounds.roundSeconds, text: `第 ${round.n} 回合 · 交战开始` });
        return judge(); // a squad that has all left the match loses at once
      }
      if (round.phase === RESULT) {
        if (round.left <= 0) deal(round.n + 1);
        return;
      }
      round.clock = Math.max(0, round.left);
      for (const combatant of roster.hunters) {
        const entry = of(combatant.id);
        if (entry.state === DOWNED) {
          entry.grace = Math.max(0, entry.grace - dt);
          const helper = roster.mates(combatant.id).some((mate) => of(mate.id).hold?.kind === "revive" && of(mate.id).hold.target === combatant.id);
          if (!helper) entry.bleed -= dt; // the clock stops while a mate is working on them
          if (entry.bleed <= 0) kill(combatant.id, "bleed");
        }
        if (round.phase !== LIVE) return;
        if (entry.state !== UP) continue;
        interact(combatant, entry, Boolean(intents[combatant.id]?.interact), dt);
      }
      if (round.phase === LIVE && round.left <= 0) timeUp();
    },

    // For the HUD prompt: what interact does here, and how far along a hold is.
    prompt(id) {
      const combatant = hunter(id), entry = of(id);
      if (!combatant || entry.state !== UP || state.over || state.round.phase !== LIVE) return null;
      if (entry.hold) return { ...entry.hold, progress: Math.min(1, entry.hold.t / entry.hold.seconds) };
      const next = action(combatant);
      return next ? { ...next, progress: 0 } : null;
    },

    // A hunter is out of the match for good without being shot: dead now and in every later round.
    forfeit(id) {
      if (mirror || state.over || !hunter(id)) return;
      gone.add(id);
      kill(id, "left");
    },

    // The match is called off from outside the rules. Nobody wins.
    stop(reason = "aborted") {
      finish(null, reason);
    },

    snapshot() {
      const round = state.round;
      return {
        mode: "skirmish",
        time: short(state.time),
        over: state.over,
        round: [round.n, round.phase, short(round.left), short(round.clock), round.winner, round.reason],
        score: order.map((team) => state.score[team] || 0),
        history: state.history.map((entry) => [entry.n, entry.winner, entry.reason]),
        wiped: [...state.wiped],
        gone: [...gone],
        status: [...status].map(([id, entry]) => [id, entry.state, short(entry.bleed), short(entry.grace), entry.revived,
          entry.hold ? [entry.hold.kind, entry.hold.target, entry.hold.seconds, short(entry.hold.t)] : null]),
      };
    },

    restore(snap) {
      state.time = snap.time;
      state.over = snap.over || null;
      const [n, phase, left, clock, winner, reason] = snap.round;
      Object.assign(state.round, { n, phase, left, clock, winner, reason });
      order.forEach((team, index) => { state.score[team] = snap.score[index] || 0; });
      state.history = snap.history.map(([round, won, why]) => ({ n: round, winner: won, reason: why }));
      state.wiped.clear();
      for (const team of snap.wiped) state.wiped.add(team);
      gone.clear();
      for (const id of snap.gone) gone.add(id);
      status.clear();
      for (const [id, entryState, bleed, grace, revived, hold] of snap.status) {
        status.set(id, { state: entryState, bleed, grace, revived,
          hold: hold ? { kind: hold[0], target: hold[1], seconds: hold[2], t: hold[3], label: holdLabel(hold[0], hold[1]) } : null });
      }
    },

    // The round clock: full while everyone is frozen, stopped once the round is decided.
    timeLeft: () => (state.round.phase === FREEZE ? rounds.roundSeconds : Math.max(0, state.round.clock)),
    graceLeft: (id) => of(id).grace,
    bleedLeft: (id) => (of(id).state === DOWNED ? Math.max(0, of(id).bleed) : 0),
    revivesLeft: (id) => Math.max(0, config.downed.revives - of(id).revived),
  };
  return rules;
}
