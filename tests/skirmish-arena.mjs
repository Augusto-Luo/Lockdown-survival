// 3v3 对抗 in the Node harness: the real map, physics, nav mesh, enemy pool and bot director, with
// the skirmish rules in place of the bounty's. No renderer, no player: six bots.
import { campus } from "./bounty-arena.mjs";
import { createRoster } from "../src/match/teams.js";
import { createRandom } from "../src/core/random.js";
import { createSkirmishRules } from "../src/match/skirmish-rules.js";
import { skirmishConfig } from "../src/match/skirmish-config.js";
import { openArena, closeArena, skirmishSites } from "../src/raid/skirmish-arena.js";
import { createHunterBots } from "../src/enemies/hunter-bots.js";
import { createThrowables } from "../src/weapons/throwables.js";
import { roundSeed } from "../src/net/sync.js";

export { closeArena };

// A context with the map loaded and `arena` opened in it.
export async function skirmishWorld(seed, arenaId) {
  const context = await campus(seed);
  context.camera = null;
  const arena = openArena(arenaId, { physics: context.physics, gates: context.level.gates });
  return { context, arena };
}

export async function skirmishMatch(seed, arenaId, settings = {}) {
  const { context, arena } = await skirmishWorld(seed, arenaId);
  const { level, physics } = context;
  const config = skirmishConfig({ arena: arenaId, ...settings });
  const sites = skirmishSites(arena, { gates: level.gates, shafts: level.shafts });
  const roster = createRoster(), log = [], rounds = [];
  const slots = { alpha: ["sentinel", "vanguard", "vulture"], hounds: ["vanguard", "sentinel", "vulture"] };
  const teams = config.teams.map((team, index) => ({
    ...team, start: { ...arena.spawns[index], pos: arena.spawns[index].pos.clone() },
    members: slots[team.id].map((slot, i) => ({ id: `${team.id}-${i}`, slot, name: `${team.callsign}-${i + 1}` })),
  }));
  let bots = null, liveAt = 0;
  const rules = createSkirmishRules({ roster, sites, config, emit(type, payload) {
    const event = { type, ...payload };
    log.push({ time: rules.state.time, ...event });
    if (type === "round:start") {
      for (const team of teams) {
        const spawn = arena.spawns[payload.sides[team.id]];
        team.start = { ...spawn, pos: spawn.pos.clone() };
      }
      context.throwables.reset();
      bots.redeal(createRandom(roundSeed(seed, payload.round)));
    }
    if (type === "round:live") liveAt = rules.state.time;
    if (type === "round:over") rounds.push({ n: payload.round, winner: payload.winner, reason: payload.reason, seconds: rules.state.time - liveAt });
    context.events.emit("bounty:event", event);
  } });
  context.time = { t: 0 };
  context.raid = { roster };
  context.throwables ??= createThrowables(context);
  bots = context.bots ??= createHunterBots(context);
  const counts = bots.begin({ teams, sites, rules, roster, config, rng: context.rng });

  // What the check is about: nobody outside the arena, nobody standing around doing nothing.
  const watch = { outside: 0, strayed: 0, idle: new Map(), longestIdle: 0, idleWho: null };
  function observe(dt) {
    if (rules.phase !== "live") { watch.idle.clear(); return; }
    for (const entry of roster.hunters) {
      const body = entry.body;
      if (!body.alive || body.downed) { watch.idle.delete(entry.id); continue; }
      if (!arena.contains(body.pos)) watch.outside++;
      const seen = watch.idle.get(entry.id);
      const busy = Boolean(body.hunt?.target) || body.hunt?.working || body.hunt?.plan === "mend" || body.hunt?.plan === "revive" || body.hunt?.plan === "cover";
      if (!seen || busy || Math.hypot(seen.x - body.pos.x, seen.z - body.pos.z) > 1.5) watch.idle.set(entry.id, { x: body.pos.x, z: body.pos.z, t: 0 });
      else {
        seen.t += dt;
        if (seen.t > watch.longestIdle) { watch.longestIdle = seen.t; watch.idleWho = `${entry.id} ${body.hunt?.plan} r${rules.state.round.n}`; }
      }
    }
  }
  function step(dt = 0.05) {
    context.time.t = rules.state.time;
    const intents = bots.update(dt);
    rules.update(dt, intents);
    context.enemies.update(dt);
    context.throwables.update(dt);
    observe(dt);
    return intents;
  }
  const finish = () => {
    watch.strayed = roster.hunters.reduce((sum, entry) => sum + (entry.body.hunt?.strayed || 0), 0);
    closeArena(physics);
  };
  return { context, arena, rules, roster, teams, sites, config, log, rounds, bots, counts, step, watch, finish };
}

// One whole match, six bots. Returns what tests/skirmish-match.test.mjs and tests/skirmish-pace.mjs read.
export async function simulateSkirmish(seed, arenaId, settings = {}, { dt = 0.05, limit = 60 * 40 } = {}) {
  const match = await skirmishMatch(seed, arenaId, settings);
  while (!match.rules.state.over && match.rules.state.time < limit) match.step(dt);
  match.finish();
  const { rules, rounds, watch, arena } = match;
  return { seed, arena: arena.id, over: rules.state.over, time: rules.state.time, rounds, watch, score: { ...rules.state.score }, counts: match.counts };
}
