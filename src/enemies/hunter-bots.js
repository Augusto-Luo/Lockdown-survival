import { Vector3 } from "../vendor/three-r180.js";
import { BOUNTY } from "../match/bounty-config.js";
import { GARRISON } from "../match/teams.js";
import { armHunter, deployHunt, deployHunter, resupplyHunter } from "./hunt-deployment.js";
import { chooseTarget, needsDetail, updateVolley } from "./hunt-perception.js";
import { squadState, hunterPlan, guardPlan } from "./hunt-plans.js";
import { behindGates } from "../match/gates.js";

export function createHunterBots(context) {
  const { enemies, events } = context;
  let match = null;
  const teamsById = new Map(), units = [];

  function reset() {
    for (const { id, body } of units) {
      match.roster.remove(id);
      body.hunter = body.hunt = body.callsign = null;
    }
    units.length = 0;
    teamsById.clear();
    enemies.clear();
    match = null;
  }

  // net: the link of a networked match (src/net/match-link.js), or null. With one, every seat gets
  // an insertion spot (`shared`), the bodies other pages own become puppets as they deploy, and on
  // a page that is not the host no AI runs at all (`remote`): the host's reports move everything.
  function begin({ roster, rules, teams, sites, rng = context.rng || Math.random, config = BOUNTY, net = null }) {
    reset();
    const player = roster.get("player");
    const playerTeam = player?.kind === "player" ? player.team : null;
    // arena: 3v3 对抗 only (src/raid/skirmish-arena.js); the squads then fight each other inside
    // it and nothing else is deployed. A bounty match has none.
    match = { roster, rules, sites, rng, config, physics: context.physics, level: context.level,
      arena: sites.arena || null, teams,
      player: playerTeam ? player.body : null, playerDownAt: -Infinity,
      shared: Boolean(net), remote: Boolean(net && !net.host),
      // the bodies of humans playing from other pages: the host fights in detail around them too
      get humans() { return units.filter(entry => entry.body.remote?.player).map(entry => entry.body); } };
    for (const team of teams) teamsById.set(team.id, { id: team.id,
      opening: team.opening || config.teams.find(t => t.id === team.id)?.opening || "elite", report: null });
    // A body takes its seat: its plan state, and its place on the link.
    const attach = entry => {
      const { body, id, team } = entry;
      // In an arena the player's bots do not trail the player: the squad hunts as one.
      const companion = playerTeam === team && !match.arena;
      const opening = teamsById.get(team)?.opening;
      const plan = entry.kind === GARRISON ? "patrol" : match.arena ? "sweep" : companion ? "follow" : opening === "loot" ? "loot" : "elite";
      body.hunt = { id, match, target: null, plan,
        destination: null, travelSpeed: 0, distant: true, thinkAt: units.length * 0.021,
        companion, shotAt: 0 };
      net?.adopt(entry);
    };
    const register = entry => {
      attach(entry);
      units.push(entry);
    };
    Object.assign(match, { register, attach });
    try {
      deployHunt(context, match, teams, register);
    } catch (error) {
      reset();
      throw error;
    }
    const hunters = units.filter(u => u.kind !== GARRISON).length;
    return { hunters, garrison: units.length - hunters };
  }

  // 3v3 对抗: one seat's body again, at `pos`, in its kit and with the squad's gun. The body that
  // fell stays where it is, a wreck and nobody's; the roster entry keeps its id and its place, so
  // the rules, the link and the HUD go on as they were. Every page does this for the bodies it shows.
  function respawn(id, pos, yaw = 0) {
    const entry = match && units.find(unit => unit.id === id && unit.kind !== GARRISON);
    const team = entry && match.teams.find(candidate => candidate.id === entry.team);
    const member = team?.members.find(candidate => candidate.id === id);
    if (!member) return null;
    const old = entry.body;
    if (old?.alive) return old;
    if (old) old.hunter = old.hunt = old.callsign = old.remote = null;
    if (!entry.human) member.human = null; // a seat the host's AI took over stays the AI's
    entry.body = deployHunter(context, match, team, member, pos, yaw);
    match.attach(entry);
    return entry.body;
  }

  // 3v3 对抗, a squad's step up the ladder: its bodies hold the next gun; the ones this page
  // thinks for get their kit's supplies again and the grenade that came with the step. A human's
  // body shows what their own page reports.
  function arm(teamId, weaponId, gift = null) {
    if (!match) return;
    for (const { team, kind, body } of units) {
      if (team !== teamId || kind === GARRISON || !body?.alive || body.remote?.player) continue;
      armHunter(body, weaponId);
      if (!body.remote) resupplyHunter(body, body.kitId, gift);
    }
  }

  // A hostile frag that will go off near this bot: where. It reads the landing point while the
  // grenade is in the air and the grenade itself once it has come to rest.
  function fragNear(enemy) {
    const live = context.throwables?.grenades, tune = match.config.throwables.dodge;
    if (!live?.length || !tune) return null;
    for (const grenade of live) {
      if (grenade.kind !== "frag" || !match.roster.hostile(grenade.by, enemy.hunt.id)) continue;
      const spot = grenade.resting || !grenade.aim ? grenade.pos : grenade.aim;
      if (enemy.pos.distanceToSquared(spot) < tune.radius ** 2) return spot;
    }
    return null;
  }
  // Whatever the plan was, it runs clear: straight away from the frag, wherever the routes allow.
  function dodge(enemy, spot) {
    const tune = match.config.throwables.dodge;
    const away = enemy.pos.clone().sub(spot).setY(0);
    if (away.lengthSq() < 0.01) away.set(Math.sin(enemy.yaw), 0, Math.cos(enemy.yaw)).negate();
    const destination = spot.clone().setY(enemy.pos.y).addScaledVector(away.normalize(), tune.clear);
    return { plan: "dodge", destination, travelSpeed: tune.speed, hold: false, watch: null, interact: null };
  }

  // The kit's grenades. A frag goes into a garrison squad bunched around its target, a flashbang
  // into any garrison fight at short range (the point man also flashes other hunters), never with
  // a friend near where it lands.
  function throwAt(enemy, target, now) {
    const hunt = enemy.hunt, grenades = enemy.grenades;
    if (now < (hunt.throwAt || 0)) return;
    const distance = enemy.pos.distanceTo(target.pos);
    const friends = match.roster.members(enemy.hunter.team).filter(friend => friend.id !== hunt.id && friend.body.alive);
    const clear = radius => friends.every(friend => friend.body.pos.distanceToSquared(target.pos) >= radius ** 2);
    const garrison = !target.hunter && !!target.hunt && target.squadId !== "lair";
    const bunched = garrison && match.roster.list.filter(entry => entry.kind === GARRISON && entry.body.alive &&
      entry.body.pos.distanceToSquared(target.pos) < 5 ** 2).length >= 2;
    let kind = null;
    if (grenades.frag > 0 && bunched && distance >= 9 && distance <= 24 && clear(7)) kind = "frag";
    else if (grenades.flashbang > 0 && distance >= 15 && distance <= 21 && clear(14) &&
      (garrison || enemy.hunter.archetype === "vanguard")) kind = "flashbang";
    if (!kind) return;
    const from = enemy.pos.clone().add(new Vector3(0, 1.4, 0));
    if (context.throwables.toss({ kind, from, target: target.pos.clone(), by: hunt.id })) {
      grenades[kind]--;
      hunt.throwAt = now + (kind === "frag" ? 10 : 14);
    }
  }

  // The Boss never runs out. Once a fight has gone on a moment it throws at whoever it is on: a
  // frag onto their position to move them, a flashbang when they are close. Ducking out of sight
  // does not stop it: for `memory` seconds it throws at where it last saw them. Never onto its guards.
  function bossThrow(enemy, target, now) {
    const tune = match.config.garrison.bossThrows, hunt = enemy.hunt;
    if (!tune) return;
    // The grenades are for people. A squad of bots cannot read a throw the way a player can, and
    // in the sims a Boss that bombed them wiped both squads in most raids; so it throws only at a
    // human it is fighting (their bot mates standing close still have to run from it).
    const entry = target && match.roster.get(target === match.player ? "player" : target.hunt?.id);
    const human = entry && (entry.kind === "player" || Boolean(entry.human)); // this page's player, or one on another page
    if (human) hunt.seen = { pos: target.pos.clone(), at: now };
    const seen = hunt.seen;
    if (!seen || now - seen.at > tune.memory) return;
    if (!hunt.fightAt || now - hunt.foughtAt > tune.memory + 2) hunt.fightAt = now;
    hunt.foughtAt = now;
    if (now - hunt.fightAt < tune.first || now < (hunt.throwAt || 0)) return;
    const distance = enemy.pos.distanceTo(seen.pos);
    const guards = match.roster.list.filter(entry => entry.kind === GARRISON && entry.body !== enemy && entry.body.alive);
    const clear = radius => guards.every(entry => entry.body.pos.distanceToSquared(seen.pos) >= radius ** 2);
    const ready = kind => now >= (hunt.thrown?.[kind] || 0) && distance >= tune[kind].range[0] &&
      distance <= tune[kind].range[1] && clear(tune[kind].clear);
    const kind = ready("frag") ? "frag" : ready("flashbang") ? "flashbang" : null;
    if (!kind) return;
    const from = enemy.pos.clone().add(new Vector3(0, 1.6, 0));
    if (!context.throwables.toss({ kind, from, target: seen.pos.clone(), by: hunt.id })) return;
    (hunt.thrown ??= {})[kind] = now + tune[kind].every;
    hunt.throwAt = now + tune.gap;
    enemy.throwT = 1; // the arm that throws (src/enemies/drone.js)
  }

  function replan(enemy) {
    const hunt = enemy.hunt, now = match.rules.state.time;
    const team = teamsById.get(enemy.hunter?.team);
    if (team?.report?.until <= now) team.report = null;
    const target = chooseTarget(enemy, context, enemy.squadTarget);
    if (enemy.hunter && target && context.throwables && enemy.grenades) throwAt(enemy, target, now);
    if (enemy.archetype === "boss" && context.throwables) bossThrow(enemy, target, now);
    // Rival hunters the team has seen, for picking a way up out of the bunker (hunt-plans.js).
    if (team && target && (target.hunter || target === context.player)) {
      const rival = target.hunter ? target.hunter.team !== team.id : match.roster.get("player")?.team !== team.id;
      if (rival) (team.seen ??= new Map()).set(target.hunt?.id || "player", { pos: target.pos.clone(), time: now });
    }
    if (target !== hunt.target) {
      enemy.dropTarget();
      hunt.target = target;
      hunt.bound = null;
      hunt.rounds = 0;
      hunt.winding = false;
      hunt.shotAt = Math.max(hunt.shotAt, now + 0.4 + match.rng() * 0.4);
    }
    const distant = !needsDetail(context, enemy);
    // A simulated off-screen volley includes several seconds spent out of
    // sight. Once visible again, finish the reload or reacquire normally.
    if (!distant && hunt.distant && enemy.hunter && hunt.offscreenVolley) {
      hunt.shotAt = Math.min(hunt.shotAt, now + Math.max(0.8, enemy.reloadLeft));
      hunt.offscreenVolley = false;
    }
    hunt.distant = distant;
    if (target) {
      enemy.lastKnown.copy(target.pos);
      enemy.lastEye.copy(target.eye || target.pos);
      enemy.evidenceAt = now;
      if (hunt.distant || enemy.hunter) {
        enemy.mode = "engage";
        enemy.los = true;
        enemy.exposure = Math.min(1, enemy.exposure + 0.18);
      } else if (enemy.mode === "patrol") {
        enemy.mode = "investigate";
        enemy.modeT = enemy.searchTime;
      }
    }
    if (team && team.decidedAt !== now) {
      team.state = squadState(team, match);
      team.decidedAt = now;
    }
    Object.assign(hunt, team ? hunterPlan(enemy, team, team.state) : guardPlan(enemy));
    const frag = enemy.hunter && fragNear(enemy);
    if (frag) Object.assign(hunt, dodge(enemy, frag));
    const gate = match.rules.view(team?.id || match.roster.teams[0]).gate;
    const undergroundForbidden = enemy.squadId === "lair" ? false : gate.state !== "open";
    const gates = match.sites?.gates; // nobody is sent past a shut gate (src/match/gates.js)
    // In an arena the only limit is the arena's own (the bunker arena is all behind the gates).
    if (match.arena) { if (hunt.destination && !match.arena.contains(hunt.destination)) hunt.destination = null; }
    else if (hunt.destination && ((undergroundForbidden && behindGates(gates, hunt.destination) && !(hunt.companion && behindGates(gates, match.player?.pos))) ||
        (enemy.squadId === "lair" && hunt.destination.y > hunt.anchor.y + 1))) hunt.destination = null;
    hunt.thinkAt = now + (target && enemy.hunter && !hunt.distant ? 0.21 + match.rng() * 0.1 : 0.45 + match.rng() * 0.25);
  }

  function update(dt) {
    const intents = {};
    if (!match || match.remote || match.rules.state.over || !(dt > 0)) return intents;
    const { rules } = match, now = rules.state.time;
    // 3v3 对抗, the freeze before the match: nobody moves or fires.
    if (rules.truce) {
      for (const { body } of units) {
        if (!body.alive || body.remote || !body.hunt) continue;
        if (body.hunt.target) body.dropTarget();
        body.hunt.target = body.hunt.destination = null;
        body.hunt.thinkAt = 0;
      }
      return intents;
    }
    const hunters = match.roster.list.filter(entry => entry.kind !== GARRISON && entry.body.alive && rules.isUp(entry.id));
    for (const { id, body } of units) {
      if (!body.alive || body.downed || body.remote) continue; // a puppet has its own brain elsewhere
      const hunt = body.hunt;
      // An arena's limit holds whatever moved the body: one found outside goes back to where it last stood inside.
      if (match.arena) {
        if (match.arena.contains(body.pos)) (hunt.inside ??= body.pos.clone()).copy(body.pos);
        else if (hunt.inside) { body.pos.copy(hunt.inside); body.path = null; hunt.destination = null; hunt.strayed = (hunt.strayed || 0) + 1; }
      }
      if ((context.time?.t ?? now) < (body.blindUntil || 0)) {
        body.dropTarget();
        hunt.target = hunt.destination = null;
        continue;
      }
      hunt.standby = !body.hunter && !hunters.some(entry => entry.body.pos.distanceToSquared(body.pos) < 90 ** 2);
      if (hunt.standby) continue;
      if (now >= hunt.thinkAt) replan(body);
      // Out of the fight: heal, then patch the vest. Pulled back on purpose, a bot tops up sooner.
      const mending = hunt.plan === "regroup" || hunt.plan === "retreat";
      if (body.hunter && body.medical?.length && body.hp < body.maxHp * (mending ? 0.85 : 0.65) && !hunt.target) {
        const medicine = body.medical[0];
        hunt.healUntil ??= now + (medicine === "medkit" ? 3 : 1.6) * (1 + rules.perkValue(id, "handling"));
        if (now >= hunt.healUntil) {
          body.hp = Math.min(body.maxHp, body.hp + (medicine === "medkit" ? 52 : 22));
          body.medical.shift();
          hunt.healUntil = null;
        } else {
          hunt.working = true;
          continue;
        }
      } else hunt.healUntil = null;
      if (body.hunter && body.repairs > 0 && body.maxArmor > 0 && !hunt.target &&
          body.armorDurability < body.maxArmor * (mending ? 0.7 : 0.5)) {
        hunt.repairUntil ??= now + 2.5 * (1 + rules.perkValue(id, "handling"));
        if (now >= hunt.repairUntil) {
          body.armorDurability = Math.min(body.maxArmor, body.armorDurability + 32);
          body.repairs--;
          hunt.repairUntil = null;
        } else {
          hunt.working = true;
          continue;
        }
      } else hunt.repairUntil = null;
      hunt.working = hunt.interact && rules.prompt(id)?.kind === hunt.interact;
      if (hunt.working) intents[id] = { interact: true };
      else updateVolley(body, context, now);
    }
    return intents;
  }

  // The tell precedes the burst. Only react to a visible opponent, with a
  // short delay. Replanning keeps revives, gates and frag avoidance in charge.
  events.on("enemy:telegraph", ({ enemy }) => {
    const bot = enemy?.hunt?.target, hunt = bot?.hunt;
    if (!match || !bot?.hunter || bot.remote || !bot.alive || bot.downed ||
        hunt.match !== match || hunt.target !== enemy || hunt.distant) return;
    const now = match.rules.state.time;
    hunt.threatUntil = now + 0.85;
    hunt.thinkAt = Math.min(hunt.thinkAt, now + 0.12 + match.rng() * 0.09);
  });
  events.on("weapon:fire", shot => {
    if (match?.player && shot?.dir) match.shot = { origin: (shot.origin || match.player.eye).clone(),
      dir: shot.dir.clone(), time: match.rules.state.time };
  });
  // A frag in the air: the squad bots it will land on think again at once instead of on their beat.
  events.on("throwable:thrown", ({ kind, by, aim }) => {
    const tune = match?.config.throwables.dodge;
    if (kind !== "frag" || !aim || !tune || !match.rules || match.rules.state.over) return;
    const now = match.rules.state.time;
    for (const { body } of units) {
      const hunt = body.hunt;
      if (!body.hunter || !body.alive || body.downed || body.remote || !match.roster.hostile(by, hunt.id)) continue;
      if (body.pos.distanceToSquared(aim) >= tune.radius ** 2) continue;
      hunt.thinkAt = Math.min(hunt.thinkAt, now + tune.react[0] + match.rng() * (tune.react[1] - tune.react[0]));
    }
  });
  events.on("enemy:killed", ({ enemy, killerId, pos }) => {
    if (match && enemy.hunt?.match === match && enemy.squadRole === "leader") {
      const killer = match.roster.get(killerId);
      const by = killer && killer.kind !== GARRISON ? killer.id : null;
      if (enemy.squadId === "lair") match.rules.bossKilled({ by, pos });
      else if (match.sites.elites?.some(site => site.id === enemy.squadId))
        match.rules.eliteKilled({ site: enemy.squadId, by, pos });
    }
  });
  events.on("bounty:event", event => {
    if (!match) return;
    const unit = match.roster.get(event.id)?.body;
    if (event.type === "hunter:downed") {
      if (unit?.hunter) unit.setDowned(true);
      if (event.id === "player") match.playerDownAt = match.rules.state.time;
    } else if (event.type === "hunter:revived" && unit?.hunter) {
      unit.setDowned(false);
      unit.hp = event.health;
      unit.hunt.thinkAt = 0;
    } else if (event.type === "hunter:dead" && unit?.hunter) {
      unit.die(event.cause === "bleed" ? "bleed" : event.cause === "player" ? "player" : "bot",
        event.cause === "bleed" ? null : unit.hunt.attacker);
    } else if (event.type === "match:over") {
      for (const { body } of units) {
        body.dropTarget();
        body.hunt.target = body.hunt.destination = null;
        body.loop?.setGain(0);
      }
    }
    if (!(event.broadcast || event.type === "bounty:revealed") || !event.pos) return;
    for (const team of teamsById.values()) {
      if (event.type === "bounty:dropped" && team.id === event.team) team.exit = null;
      if (event.type === "team:wiped")
        team.wipe = { pos: new Vector3().copy(event.pos), until: match.rules.state.time + 8 };
      if (event.team === team.id && event.type !== "boss:killed" && event.type !== "bounty:dropped") continue;
      const temporary = event.type === "team:wiped";
      // A wipe elsewhere does not erase the last reliable fix on a prize.
      if (event.type === "team:wiped" && team.report?.bounty) continue;
      const bounty = event.bounty || (event.type === "boss:killed" ? "boss" : null);
      team.report = { pos: new Vector3().copy(event.pos), bounty, type: event.type, team: event.team, time: match.rules.state.time,
        until: temporary ? match.rules.state.time + 25 : Infinity };
    }
  });

  function status() {
    return units.filter(u => u.kind !== GARRISON).map(({ id, team, archetype, name, body }) => ({
      id, team, archetype, name, pos: body.pos.clone(), health: body.hp, maxHealth: body.maxHp,
      state: match.rules.statusOf(id), plan: body.hunt.plan,
    }));
  }
  return { begin, update, status, reset, respawn, arm };
}
