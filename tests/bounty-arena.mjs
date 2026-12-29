// Node runtime harness with the same enemy pool, navigation and event ordering as a raid.
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Scene, Vector3 } from "../src/vendor/three-r180.js";
import { createEnemies } from "../src/enemies/enemies.js";
import { createCombat } from "../src/combat/combat.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";
import { attachBakedNav, addCampusOriginalSolids, createCampusFloorQuery, createCampusGroundField,
  createCampusRaidPoints } from "../src/world/campus-level.js";
import { gloomAt } from "../src/world/station-rooms.js";
import { createEventBus } from "../src/core/events.js";
import { createRandom } from "../src/core/random.js";
import { FALLBACKS } from "../src/core/fallbacks.js";

import { createRoster } from "../src/match/teams.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createBountyRules } from "../src/match/bounty-rules.js";
import { createHunterBots } from "../src/enemies/hunter-bots.js";
import { formationFits, inSight, isSafeGroundPoint } from "../src/raid/spawning.js";
import { chooseMatchSites, clearDisc } from "../src/match/sites.js";
import { zoneAt, locationLabel } from "../src/world/region-query.js";
import { createThrowables } from "../src/weapons/throwables.js";

export const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

export async function arena(points = [], seed = 53, campusBodies = false) {
  const context = {
    campus: campusBodies, params: { eseed: seed }, rng: createRandom(seed), events: createEventBus(), scene: new Scene(),
    mats: FALLBACKS.mats(), fx: FALLBACKS.fx(), audio: FALLBACKS.audio(), render: {},
    level: { enemySpawns: points.map(pos => ({ pos })), coverPoints: [] },
    physics: { groundHeight: () => 0, lineOfSight: () => true, raycast: () => null,
      nav: { isWalkable: () => true, canReach: () => true, findPath: (_a, b) => [b.clone()] } },
    player: { pos: v(), eye: v(0, 1.68), alive: true, damage() {} },
  };
  context.combat = createCombat(context);
  context.enemies = await createEnemies(context);
  return context;
}

// folder: which set of the map's files (src/world/map-packs.js). A pack has no insertions, gates or loot.
export async function campus(seed, folder = 'campus/') {
  const context = await arena([], seed);
  const asset = name => readFileSync(new URL('../public/' + folder + name, import.meta.url));
  const text = asset('map.json').toString();
  const map = JSON.parse(text), nav = asset('nav.bin');
  attachBakedNav(map, text, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength));
  addCampusOriginalSolids(map);
  context.physics = createCampusPhysics(context, map, await decodeBallistic(asset('ballistic.bin')));
  context.physics.build();
  if (map.pack) {
    context.level = { enemySpawns: [], coverPoints: [], supplyPoints: [], boundary: map.boundary, playerStarts: [], gates: [], shafts: [], hall: [], gloomAt };
    return context;
  }
  const floors = createCampusFloorQuery(map, map.bounds);
  const { playerStarts, lootPoints, gates, shafts, hall } = createCampusRaidPoints(floors);
  context.level = { enemySpawns: createCampusGroundField(floors, map.bounds), coverPoints: [],
    supplyPoints: lootPoints, boundary: map.boundary, playerStarts, gates, shafts, hall, gloomAt };
  context.player.pos.copy(playerStarts[0].pos);
  context.player.eye.copy(context.player.pos).y += 1.68;
  context.camera = new PerspectiveCamera(75, 16 / 9, 0.1, 400);
  context.camera.position.copy(context.player.eye);
  context.camera.lookAt(15, 1.7, -20);
  context.camera.updateMatrixWorld();
  return context;
}

export function campusSetup(ctx, config = BOUNTY) {
  const { level, physics, rng } = ctx;
  const sites = chooseMatchSites({
    starts: level.playerStarts.filter(p => isSafeGroundPoint(physics, p.pos)),
    // As in a raid: only ground joined to the insertions (no roof islands for a way out).
    candidates: level.enemySpawns.filter(p => isSafeGroundPoint(physics, p.pos || p) &&
      (!physics.nav?.canReach || physics.nav.canReach(level.playerStarts[0].pos, p.pos || p))),
    hall: level.hall, gates: level.gates, shafts: level.shafts,
    zoneOf: p => zoneAt(p.x, p.z, p.y)?.code,
    labelOf: p => locationLabel(p.x, p.z, p.y), rng, config,
    // As in a raid: room for the squads.
    squadFits: p => clearDisc(q => isSafeGroundPoint(physics, q), p),
    lairFits: p => clearDisc(q => isSafeGroundPoint(physics, q), p, config.lairClear ?? 1.6) &&
      formationFits(physics, p, config.garrison.bossSquad.length),
  });
  const teams = config.teams.map(team => ({ ...team, start: sites.teams.find(t => t.id === team.id).start,
    members: (team.id === "alpha" ? ["sentinel", "vanguard", "vulture"] : team.members).map((slot, i) =>
      ({ id: team.id + "-" + i, slot, name: team.callsign + "-" + (i + 1) })) }));
  return { teams, sites };
}

export function startMatch(context, { teams, sites }, config = BOUNTY) {
  const roster = createRoster(), log = [];
  const downedBy = new Map();
  const localTeam = teams.find(t => t.members.some(m => m.slot === "player"));
  if (localTeam) roster.add({ id: "player", team: localTeam.id, kind: "player", name: "你", body: context.player });
  const watched = (pos) => inSight(context.physics, roster.hunters.filter(({ id }) => rules.isIn(id)).map(({ body }) => body), pos);
  const rules = createBountyRules({ roster, sites, config, rng: context.rng, watched, emit(type, payload) {
    const event = { type, ...payload };
    if (type === "hunter:downed" || type === "hunter:dead") {
      const unit = roster.get(payload.id)?.body;
      const attacker = unit?.hunt?.attacker;
      const killer = attacker?.hunt?.id || (attacker === context.player ? "player" : null);
      if (type === "hunter:downed") downedBy.set(payload.id, killer);
      const attribution = killer || downedBy.get(payload.id) || null;
      const enemy = roster.get(attribution);
      event.killer = attribution;
      event.killerClass = enemy?.kind === "garrison" ? enemy.body.squadId === "lair" ? "boss" :
        enemy.body.squadId?.startsWith("elite-") ? "elite" : "patrol" : enemy ? "hunter" : "unknown";
      event.location = unit?.pos.y < -10 ? "hall" : unit?.pos.y < -2 ? "stairs" : "surface";
      event.plan = unit?.hunt?.plan || null;
      event.pos = unit?.pos.clone();
    }
    log.push({ time: rules.state.time, ...event });
    context.events.emit("bounty:event", event);
  } });
  // As in a raid: a clock the blinding reads, the roster a bot's frag is credited to, and grenades.
  context.time = { t: 0 };
  context.raid = { roster };
  context.throwables ??= createThrowables(context);
  const bots = context.bots ??= createHunterBots(context);
  const counts = bots.begin({ teams, sites, rules, roster, config, rng: context.rng });
  function step(dt = 0.05) {
    context.time.t = rules.state.time;
    const intents = bots.update(dt);
    rules.update(dt, intents);
    context.enemies.update(dt);
    context.throwables.update(dt);
    return intents;
  }
  return { context, rules, roster, teams, sites, log, bots, counts, step };
}

export async function botMatch(seed, withCamera = false) {
  const context = await campus(seed);
  if (!withCamera) context.camera = null;
  return startMatch(context, campusSetup(context));
}

export async function simulate(seed) {
  const match = await botMatch(seed);
  while (!match.rules.state.over) match.step();
  const { rules, log, bots } = match;
  const hunters = bots.status();
  const casualties = Object.fromEntries(match.teams.map(({ id }) => [id, {
    downs: log.filter(e => e.team === id && e.type === "hunter:downed").length,
    revives: log.filter(e => e.team === id && e.type === "hunter:revived").length,
    dead: hunters.filter(m => m.team === id && m.state === "dead").length,
  }]));
  return { seed, over: rules.state.over, time: rules.state.time, log, casualties };
}
