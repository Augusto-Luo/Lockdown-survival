// 3v3 对抗: the weapon-ladder mode as a state machine. Pure logic like bounty-rules.js, and it
// answers to the same names, so the raid (src/raid/raid.js), the bots, the netplay link and the HUD
// drive it the way they drive a bounty match. Safe to import from Node unit tests.
//
// The match, in order:
//   freeze  everyone stands at their squad's end for `freezeSeconds`; nobody can be hurt
//   live    the fight, until a squad kills with the last gun of the ladder or the clock runs out
//
// The ladder is the squad's, not the player's: every `killsPerLevel` kills by anyone in a squad
// put the whole squad on the next gun (`ladder:up`: every page re-arms the bodies it owns, tops
// their supplies up and hands each one the grenade the rules drew). There is no going down: a
// hunter out of health is dead at once and is put back `respawnSeconds` later at an end of the
// arena (`hunter:respawn`), unhurtable for `shieldSeconds`. A death always counts for the other
// squad, whatever caused it; only walking out of the match (forfeit) does not.
//
// What is left of a bounty match's state is there and inert (no elites, no items, the gate sealed
// for good), so nothing that reads a bounty view needs to know which mode it is in.
import { GARRISON } from "./teams.js";
import { ladderDef, skirmishConfig } from "./skirmish-config.js";

const UP = "up", DEAD = "dead";
const FREEZE = "freeze", LIVE = "live";
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const copy = (pos) => ({ x: pos.x, y: pos.y || 0, z: pos.z });
const short = (value) => Math.round(value * 100) / 100;

// sites: { lair: { pos, label }, gates: [...], arena?: { spawns: [{ pos }, { pos }] } }
//        (the lair is only a name for the arena's middle; the spawns are the arena's two ends)
// emit(type, payload): as in bounty-rules.js. `ladder:live`, `ladder:up`, `hunter:respawn` are this mode's.
// rng: draws the grenade a step up the ladder hands out (the referee's page draws; mirrors are told).
export function createSkirmishRules({ roster, sites, config = skirmishConfig(), emit = () => {}, mirror = false, rng = Math.random }) {
  const tune = config.skirmish, ladder = tune.ladder, top = ladder.length - 1;
  const status = new Map(); // combatant id -> { state, respawn, shield }
  const gone = new Set(); // hunters who left the match: dead from then on, never put back
  const order = config.teams.map((team) => team.id);
  const state = {
    time: 0,
    over: null, // { winner: team id | null, reason: "ladder" | "timeout" | "forfeit" | ..., score }
    phase: FREEZE,
    left: tune.freezeSeconds, // of the freeze, then of the match's clock
    ladder: Object.fromEntries(order.map((team) => [team, { level: 0, kills: 0 }])), // kills: on this rung
    score: Object.fromEntries(order.map((team) => [team, 0])), // kills in all
    // The bounty fields, inert.
    boss: { pos: copy(sites.lair.pos), label: sites.lair.label, alive: false },
    elites: [],
    cores: [],
    echoes: [],
    blackout: false,
    gate: { state: "sealed", left: 0 },
    gates: (sites.gates || []).map((gate) => ({ ...gate, pos: copy(gate.pos) })),
    bounties: [],
    extractions: [],
    beacons: new Map(),
    drops: [],
    wiped: new Set(),
  };

  const of = (id) => {
    if (!status.has(id)) status.set(id, { state: UP, respawn: 0, shield: 0 });
    return status.get(id);
  };
  const hunter = (id) => {
    const combatant = roster.get(id);
    return combatant && combatant.kind !== GARRISON ? combatant : null;
  };
  const teamName = (team) => config.teams.find((entry) => entry.id === team)?.name || team;
  const broadcast = (type, payload) => emit(type, { ...payload, broadcast: true });
  const rival = (team) => order.find((id) => id !== team) || null;
  const scoreLine = () => order.map((team) => `${teamName(team)} ${state.ladder[team].level + 1}`).join(" : ");
  const totals = () => ({ ...state.score });

  // The end of the arena a squad starts at: 0 or 1, the same all match.
  const sideOf = (team) => Math.max(0, order.indexOf(team)) % 2;

  // Where somebody comes back. An arena whose places belong to the squads (the gallery's rooms, which no
  // rival can get into): one of their own. Else their squad's own end, unless rivals are standing on it and the
  // other end is clearer. An arena with more than two ends (the tower court: places on the street
  // and on the decks) puts them back at any one of them that is clear, drawn by the referee.
  function endFor(combatant) {
    const home = sideOf(combatant.team), ends = sites.arena?.spawns;
    if (!ends || ends.length < 2) return home;
    const own = ends.map((end, index) => index).filter((index) => ends[index].side === home);
    if (own.length) return own[Math.min(own.length - 1, Math.floor(rng() * own.length))];
    const rivals = roster.hunters.filter((other) => other.team !== combatant.team && of(other.id).state === UP);
    if (!rivals.length) return ends.length > 2 ? Math.min(ends.length - 1, Math.floor(rng() * ends.length)) : home;
    const clear = ends.map((end) => Math.min(...rivals.map((other) => flat(end.pos, other.body.pos))));
    if (ends.length > 2) {
      // an arena of several floors: any place no rival stands near, else the one they are furthest from
      const open = ends.map((end, index) => index).filter((index) => clear[index] >= tune.spawn.clear);
      return open.length ? open[Math.min(open.length - 1, Math.floor(rng() * open.length))] : clear.indexOf(Math.max(...clear));
    }
    const away = 1 - home;
    return clear[home] >= tune.spawn.clear || clear[home] >= clear[away] ? home : away;
  }

  function finish(winner, reason) {
    if (state.over) return;
    state.over = { winner, reason, score: totals(), levels: Object.fromEntries(order.map((team) => [team, state.ladder[team].level])) };
    emit("match:over", { ...state.over });
  }

  // A kill for `team`: a step up the ladder once the rung has its kills, the match on the last rung.
  function credit(team) {
    const rung = state.ladder[team];
    if (!rung || state.over) return;
    state.score[team]++;
    if (++rung.kills < tune.killsPerLevel) return;
    if (rung.level >= top) return finish(team, "ladder");
    rung.level++;
    rung.kills = 0;
    const gift = tune.gifts[Math.min(tune.gifts.length - 1, Math.floor(rng() * tune.gifts.length))];
    const gun = ladderDef(rung.level, ladder);
    broadcast("ladder:up", {
      team, level: rung.level, weapon: gun.id, gift,
      text: `${teamName(team)}升级 · ${gun.name} · ${rung.level + 1}/${ladder.length}${rung.level === top ? " · 最后一把" : ""}`,
    });
  }

  function kill(id, cause, headshot = false) {
    const entry = of(id);
    if (entry.state === DEAD) return;
    const combatant = roster.get(id);
    entry.state = DEAD;
    entry.shield = 0;
    entry.respawn = gone.has(id) ? 0 : tune.respawnSeconds;
    emit("hunter:dead", { id, team: combatant.team, cause, seconds: entry.respawn, ...(headshot && { headshot }) });
    if (cause !== "left") credit(rival(combatant.team));
  }

  // The clock ran out: the squad further up the ladder has it, then the one with more kills on
  // its rung; else nobody does.
  function timeUp() {
    const [a, b] = order, one = state.ladder[a], two = state.ladder[b];
    const lead = one.level !== two.level ? one.level - two.level : one.kills - two.kills;
    finish(lead > 0 ? a : lead < 0 ? b : null, "timeout");
  }

  // A squad whose every member has walked out hands the match to the other one.
  function deserted() {
    if (state.phase !== LIVE || state.over) return;
    const left = order.filter((team) => roster.members(team).some((member) => !gone.has(member.id)));
    if (left.length === 1) finish(left[0], "forfeit");
    else if (!left.length) finish(null, "forfeit");
  }

  // A mirror between two snapshots: nothing is decided, the clocks on screen just keep running.
  function coast(dt) {
    state.time += dt;
    state.left = Math.max(0, state.left - dt);
    for (const entry of status.values()) {
      entry.respawn = Math.max(0, entry.respawn - dt);
      entry.shield = Math.max(0, entry.shield - dt);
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
    coreOf: () => null,
    coresOf: () => [],
    earned: () => false,
    isIn: (id) => !gone.has(id),
    hostile: (a, b) => roster.hostile(a, b),
    sideOf,
    scoreLine,
    // The squad's rung and the gun that goes with it.
    levelOf: (team) => state.ladder[team]?.level || 0,
    weaponOf: (team) => ladder[state.ladder[team]?.level || 0],
    // This hunter walked out of the match: nothing brings them back.
    left: (id) => gone.has(id),
    // Seconds until a dead hunter is put back (0: up, or gone for good), and of protection after it.
    respawnLeft: (id) => (of(id).state === DEAD ? Math.max(0, of(id).respawn) : 0),
    shielded: (id) => of(id).state === UP && of(id).shield > 0,
    // True while nobody at all may be hurt: before the match goes live.
    get truce() { return state.phase !== LIVE; },
    get phase() { return state.phase; },

    // What `team` knows: everything, there is nothing hidden in a skirmish.
    view() {
      return {
        gate: { state: "sealed", left: 0, points: state.gates },
        elites: [], cores: [], items: [], echoes: [],
        boss: { ...state.boss },
        bounties: [],
        extraction: null,
        beacon: null,
        ladder: state.ladder,
        score: state.score,
      };
    },

    // A hunter's health just reached zero: "dead", always (there is no going down here).
    lethal(id, { cause = "combat", headshot = false } = {}) {
      const combatant = hunter(id);
      if (mirror) return of(id).state; // the host decides; its event says what happened
      if (!combatant || state.over) return DEAD;
      if (state.phase === LIVE) kill(id, cause, headshot);
      return of(id).state;
    },

    eliteKilled() {},
    bossBroken: () => false,
    bossKilled() {},

    update(dt) {
      if (state.over || !(dt > 0)) return;
      if (mirror) return coast(dt);
      state.time += dt;
      state.left -= dt;
      if (state.phase === FREEZE) {
        if (state.left > 0) return;
        Object.assign(state, { phase: LIVE, left: tune.matchSeconds });
        broadcast("ladder:live", { seconds: tune.matchSeconds, text: `交战开始 · 每击杀 ${tune.killsPerLevel} 人全队换下一把武器` });
        return deserted(); // a squad that has all left the match loses at once
      }
      for (const combatant of roster.hunters) {
        const entry = of(combatant.id);
        if (entry.state === DEAD) {
          if (gone.has(combatant.id)) continue;
          entry.respawn -= dt;
          if (entry.respawn > 0) continue;
          Object.assign(entry, { state: UP, respawn: 0, shield: tune.shieldSeconds });
          emit("hunter:respawn", { id: combatant.id, team: combatant.team, side: endFor(combatant), seconds: tune.shieldSeconds });
        } else if (entry.shield > 0) entry.shield = Math.max(0, entry.shield - dt);
      }
      if (state.left <= 0) timeUp();
    },

    // Nothing to hold a key on in a skirmish.
    prompt: () => null,

    // A hunter is out of the match for good without being shot: dead now, and not put back.
    forfeit(id) {
      if (mirror || state.over || !hunter(id)) return;
      gone.add(id);
      const entry = of(id);
      if (entry.state === DEAD) entry.respawn = 0;
      else kill(id, "left");
      deserted();
    },

    // The match is called off from outside the rules. Nobody wins.
    stop(reason = "aborted") {
      finish(null, reason);
    },

    snapshot() {
      return {
        mode: "skirmish",
        time: short(state.time),
        over: state.over,
        phase: [state.phase, short(state.left)],
        ladder: order.map((team) => [state.ladder[team].level, state.ladder[team].kills]),
        score: order.map((team) => state.score[team] || 0),
        gone: [...gone],
        status: [...status].map(([id, entry]) => [id, entry.state, short(entry.respawn), short(entry.shield)]),
      };
    },

    restore(snap) {
      state.time = snap.time;
      state.over = snap.over || null;
      [state.phase, state.left] = snap.phase;
      order.forEach((team, index) => {
        const [level, kills] = snap.ladder[index] || [0, 0];
        Object.assign(state.ladder[team], { level, kills });
        state.score[team] = snap.score[index] || 0;
      });
      gone.clear();
      for (const id of snap.gone) gone.add(id);
      status.clear();
      for (const [id, entryState, respawn, shield] of snap.status) status.set(id, { state: entryState, respawn, shield });
    },

    // The match's clock: full while everyone is frozen.
    timeLeft: () => (state.phase === FREEZE ? tune.matchSeconds : Math.max(0, state.left)),
    graceLeft: () => 0,
    bleedLeft: () => 0,
    revivesLeft: () => 0,
  };
  return rules;
}
