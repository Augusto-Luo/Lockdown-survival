import { Vector3 } from "../vendor/three-r180.js";
import { BOUNTY } from "../match/bounty-config.js";
import { GARRISON } from "../match/teams.js";
import { armHunter, deployHunt, deployHunter, resupplyHunter } from "./hunt-deployment.js";
import { chooseTarget, eyesClear, inTheDark, needsDetail, updateVolley } from "./hunt-perception.js";
import { squadState, hunterPlan, guardPlan, leaderOf } from "./hunt-plans.js";
import { fitShield } from "./shield.js";
import { intruder } from "./hanging.js";
import { behindGates } from "../match/gates.js";
import { liftCentre } from "../effects/ascent.js";
import { dazed, hearingLeft } from "../combat/blast.js";
import { throwTimeline } from "../weapons/throw-action.js";

// How quickly a squad bot notices and answers. The garrison is not in this: its own brain runs
// every frame (src/enemies/drone.js) and only its target choice waits on the beat below.
export const BOT_PACE = Object.freeze({
  engaged: [0.21, 0.1],  // think again this often with a target in a detailed fight (seconds: base, spread)
  idle: [0.24, 0.12],    // …and with none, near a human (was 0.45–0.7: most of a second to notice anybody)
  coarse: [0.45, 0.25],  // far from every human, and the garrison's target choice
  // Looking is cheap and planning is not (a route, cover, the squad's state: up to milliseconds).
  // Near a human a squad bot looks on the beats above and plans on these, or at once when its
  // target changes, a frag lands by it or something wakes it. That is what holds the frame budget.
  plan: [0.34, 0.16], planIdle: [0.45, 0.25],
  acquire: [0.25, 0.3],  // a new target: this long before the first tell (was 0.4–0.8)
  regain: 1.2,           // a target lost for less than this and found again is not a new one: the aim is kept
  regainShot: 0.12,
  wake: [0.06, 0.1],     // hit, or a squadmate hit beside it: think this soon…
  hear: [0.15, 0.2],     // …and this soon after gunfire within earshot with nobody in sight
  hearRange: 70,
  wakeEvery: 0.8,        // one wake by gunfire per bot in this long (the P95 budget: tests/bounty-match.test.mjs)
  nearby: 30,            // squadmates this close to one that is hit are told
  threat: 3,             // hit in the last this many seconds: no medicine, no patching
  aimedRange: 70, aimedCos: Math.cos(7 * Math.PI / 180), // a human's sight this close to it counts too
});
const WITNESS = 45; // metres: this close to the Boss's core changing hands, a squad of bots knows of it
const beat = ([base, spread], rng) => base + rng() * spread;
const sightLine = new Vector3(), toBot = new Vector3();
// An arena of 3v3 对抗: may somebody who stands at `from` be at `to`?
const within = (arena, from, to) => (arena.allows ? arena.allows(from, to) : arena.contains(to));

export function createHunterBots(context) {
  const { enemies, events } = context;
  let match = null;
  const teamsById = new Map(), units = [];
  const bossUnit = () => units.find(({ id }) => id === "lair-0")?.body;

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
      arena: sites.arena || null, teams, net,
      player: playerTeam ? player.body : null, downAt: new Map(), // combatant id -> when they last went down
      shared: Boolean(net), remote: Boolean(net && !net.host),
      // the bodies of humans playing from other pages: the host fights in detail around them too
      get humans() { return units.filter(entry => entry.body.remote?.player).map(entry => entry.body); } };
    for (const team of teams) teamsById.set(team.id, { id: team.id, report: null, prize: null, lead: null });
    // A body takes its seat: its plan state, and its place on the link.
    const attach = entry => {
      const { body, id, team } = entry;
      const plan = entry.kind === GARRISON ? "patrol" : match.arena ? "sweep" : playerTeam === team ? "follow" : "elite";
      // leader: the human it looks after, looked up at every think (hunt-plans.js leaderOf)
      body.hunt = { id, match, target: null, plan,
        destination: null, travelSpeed: 0, distant: true, thinkAt: units.length * 0.021,
        leader: null, shotAt: 0 };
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
    for (const { kind, body } of units) if (kind !== GARRISON) body.hunt.leader = leaderOf(body);
    const hunters = units.filter(u => u.kind !== GARRISON).length;
    return { hunters, garrison: units.length - hunters };
  }

  // 3v3 对抗: one seat's body again, at `pos`, in its kit and with the squad's gun. The body that
  // fell comes apart where it is and is nobody's; the roster entry keeps its id and its place, so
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

  // A throw takes a bot the time it takes a player (src/weapons/throw-action.js): the ring is heard
  // coming out, and the grenade leaves a moment later. It is spent then; down or blinded meanwhile,
  // the bot keeps it.
  const windUpOf = kind => throwTimeline(kind, match.config.throwables.motion).windup;
  function windUp(enemy, kind, target, now, thrown) {
    const seconds = windUpOf(kind);
    enemy.hunt.toss = { kind, target: target.clone(), pinAt: now + seconds * match.config.throwables.motion.pin, at: now + seconds, thrown };
  }
  function pullPin(enemy) {
    const { toss, id } = enemy.hunt;
    toss.pinAt = Infinity;
    events.emit("throwable:pin", { kind: toss.kind, by: id, pos: enemy.pos.clone().setY(enemy.pos.y + 1.3) });
  }
  function letFly(enemy, now) {
    const hunt = enemy.hunt, { kind, target, thrown } = hunt.toss;
    hunt.toss = null;
    const from = enemy.pos.clone().add(new Vector3(0, enemy.archetype === "boss" ? 1.6 : 1.4, 0));
    if (!context.throwables.toss({ kind, from, target, by: hunt.id })) return;
    enemy.throwT = 1; // the arm that throws (src/enemies/drone.js)
    thrown(now);
  }
  function callOff(enemy, now) {
    enemy.hunt.toss = null;
    enemy.hunt.throwAt = Math.max(enemy.hunt.throwAt || 0, now + 1.5);
  }

  // The kit's grenades. A frag goes into a garrison squad bunched around its target, a flashbang
  // into any garrison fight at short range (the point man also flashes other hunters), never with
  // a friend near where it lands.
  function throwAt(enemy, target, now) {
    const hunt = enemy.hunt, grenades = enemy.grenades;
    if (hunt.toss || now < (hunt.throwAt || 0)) return;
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
    if (kind) windUp(enemy, kind, target.pos, now, (at) => {
      grenades[kind]--;
      hunt.throwAt = at + (kind === "frag" ? 10 : 14);
    });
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
    if (hunt.toss) return;
    if (enemy.es === "tele" || enemy.es === "burst") return; // both hands are on the gun: after this burst
    const distance = enemy.pos.distanceTo(seen.pos);
    const guards = match.roster.list.filter(entry => entry.kind === GARRISON && entry.body !== enemy && entry.body.alive);
    const clear = radius => guards.every(entry => entry.body.pos.distanceToSquared(seen.pos) >= radius ** 2);
    // The pauses are between grenades in the air, so the ring is pulled that much ahead.
    const open = Math.max(hunt.fightAt + tune.first, hunt.throwAt || 0);
    const ready = kind => now + windUpOf(kind) >= Math.max(open, hunt.thrown?.[kind] || 0) && distance >= tune[kind].range[0] &&
      distance <= tune[kind].range[1] && clear(tune[kind].clear);
    const kind = ready("frag") ? "frag" : ready("flashbang") ? "flashbang" : null;
    if (kind) windUp(enemy, kind, seen.pos, now, (at) => {
      (hunt.thrown ??= {})[kind] = at + tune[kind].every;
      hunt.throwAt = at + tune.gap;
    });
  }

  function replan(enemy) {
    const hunt = enemy.hunt, now = match.rules.state.time;
    const team = teamsById.get(enemy.hunter?.team);
    hunt.leader = team ? leaderOf(enemy) : null;
    if (enemy.hunter) enemy.torch = inTheDark(match, enemy.pos);
    const early = hunt.thinkAt < (hunt.beatAt ?? 0) - 1e-6; // something pulled this think forward
    const target = chooseTarget(enemy, context, enemy.squadTarget);
    const changed = target !== hunt.target;
    if (enemy.hunter && target && context.throwables && enemy.grenades) throwAt(enemy, target, now);
    if (enemy.archetype === "boss" && context.throwables) bossThrow(enemy, target, now);
    // Rival hunters the team has seen, for picking a way up out of the bunker (hunt-plans.js).
    if (team && target && (target.hunter || target === context.player)) {
      const rival = target.hunter ? target.hunter.team !== team.id : match.roster.get("player")?.team !== team.id;
      const rivalId = target.hunt?.id || "player";
      if (rival) (team.seen ??= new Map()).set(rivalId, { pos: target.pos.clone(), time: now });
      // One of them has the Boss's core on them: the last anybody knows of it.
      if (rival && match.rules.carrying(rivalId).length) team.report = { pos: target.pos.clone(), time: now };
    }
    if (target !== hunt.target) {
      // A target that slipped out of sight for a moment (a pillar, a doorway, one bad ray) and is
      // back is the same fight: the gun stays up and the cadence carries on. Only somebody new
      // costs the time it takes to bring the gun onto them.
      const lost = hunt.lost;
      const again = Boolean(target && enemy.hunter && lost?.body === target && now - lost.at < BOT_PACE.regain);
      if (hunt.target && !target) hunt.lost = { body: hunt.target, at: now, shotAt: hunt.shotAt };
      enemy.dropTarget();
      hunt.target = target;
      if (!enemy.hunter && target && (target === context.player || target.remote?.player)) {
        events.emit("enemy:spotted", { enemy });
      }
      hunt.bound = null;
      hunt.rounds = 0;
      hunt.winding = false;
      if (again) hunt.shotAt = Math.max(lost.shotAt, now + BOT_PACE.regainShot);
      else hunt.shotAt = Math.max(hunt.shotAt, now + (enemy.hunter ? beat(BOT_PACE.acquire, match.rng) : 0.4 + match.rng() * 0.4));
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
    const near = Boolean(enemy.hunter) && !hunt.distant;
    const frag = enemy.hunter && fragNear(enemy);
    if (near && !changed && !early && !frag && now < (hunt.planAt ?? 0)) {
      hunt.thinkAt = hunt.beatAt = now + beat(target ? BOT_PACE.engaged : BOT_PACE.idle, match.rng);
      return; // it looked; the plan it has stands
    }
    // (the look after a new target plans as well: the first plan of a fight is made before the
    // other side has answered, the second is the one that steps out of its fire)
    hunt.planAt = near && !changed ? now + beat(target ? BOT_PACE.plan : BOT_PACE.planIdle, match.rng) : 0;
    if (team && team.decidedAt !== now) {
      team.state = squadState(team, match);
      team.decidedAt = now;
    }
    Object.assign(hunt, team ? hunterPlan(enemy, team, team.state) : guardPlan(enemy));
    // While its squad waits at a gate, a bot that has used everything up finds what a player would
    // have looked for in the crates on the way: its kit's supplies, once a match.
    if (team && !hunt.leader && !hunt.restocked && !target && (hunt.plan === "gate" || hunt.plan === "rally") &&
        match.rules.state.gate.state !== "sealed" && !enemy.medical?.length && !enemy.repairs) {
      hunt.restocked = true;
      resupplyHunter(enemy, enemy.kitId);
    }
    if (frag) Object.assign(hunt, dodge(enemy, frag));
    const gate = match.rules.view(team?.id || match.roster.teams[0]).gate;
    const undergroundForbidden = enemy.squadId === "lair" ? false : gate.state !== "open";
    const gates = match.sites?.gates; // nobody is sent past a shut gate (src/match/gates.js)
    // In an arena the only limit is the arena's own.
    if (match.arena) { if (hunt.destination && !within(match.arena, enemy.pos, hunt.destination)) hunt.destination = null; }
    else if (hunt.destination && ((undergroundForbidden && behindGates(gates, hunt.destination) && !(hunt.leader && behindGates(gates, hunt.leader.body.pos))) ||
        (enemy.squadId === "lair" && hunt.destination.y > hunt.anchor.y + 1))) hunt.destination = null;
    hunt.thinkAt = hunt.beatAt = now + beat(!near ? BOT_PACE.coarse : target ? BOT_PACE.engaged : BOT_PACE.idle, match.rng);
  }

  // Something happened to a squad bot: it thinks again `pace` from now instead of on its beat.
  function wake(body, now, pace) {
    const hunt = body.hunt;
    if (!body.hunter || !body.alive || body.downed || body.remote || hunt.match !== match) return false;
    hunt.thinkAt = Math.min(hunt.thinkAt, now + beat(pace, match.rng));
    hunt.planAt = 0; // and plans, whatever its plan beat says
    return true;
  }

  // Shots near a squad bot that has nobody in sight: it looks up (chooseTarget then counts whoever
  // fired as noticed, wherever the bot was facing). At most once in `wakeEvery` per bot.
  function heard(shooterId, origin, now) {
    for (const { body } of units) {
      const hunt = body.hunt;
      if (!body.hunter || hunt.target || now - (hunt.heardAt ?? -9) < BOT_PACE.wakeEvery) continue;
      const range = BOT_PACE.hearRange * hearingLeft(dazed(body, context.time?.t ?? now), match.config.throwables.daze);
      if (body.pos.distanceToSquared(origin) > range ** 2 || !match.roster.hostile(shooterId, hunt.id)) continue;
      if (wake(body, now, BOT_PACE.hear)) hunt.heardAt = now;
    }
  }

  // Is somebody on this bot right now? Then it does not stand still with a syringe: it was hit a
  // moment ago, a burst at it has been called, a rival still up has it as its target, or a human's
  // sight is on it with nothing in between.
  function threatened(body, now) {
    const hunt = body.hunt;
    if (now - (hunt.hurtAt ?? -9) < BOT_PACE.threat || now < (hunt.threatUntil || 0)) return true;
    for (const other of match.roster.list) {
      const rival = other.body;
      if (rival === body || !rival?.alive || rival.downed || rival.hunt?.target !== body) continue;
      if (match.roster.hostile(other.id, hunt.id) && rival.pos.distanceToSquared(body.pos) < BOT_PACE.aimedRange ** 2) return true;
    }
    const player = match.player;
    if (!player?.alive || !match.roster.hostile("player", hunt.id)) return false;
    toBot.copy(body.pos).setY(body.pos.y + 1.2).sub(player.eye || player.pos);
    const far = toBot.length();
    if (far > BOT_PACE.aimedRange || far < 0.01) return false;
    const pitch = player.pitch || 0, yaw = player.yaw || 0;
    sightLine.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    return toBot.dot(sightLine) > far * BOT_PACE.aimedCos && eyesClear(match.physics, body, player);
  }

  function update(dt) {
    const intents = {};
    if (!match || match.remote || match.rules.state.over || !(dt > 0)) return intents;
    const { rules } = match, now = rules.state.time;
    bossMoves();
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
      if (body.hunt?.toss && (!body.alive || body.downed || body.remote)) callOff(body, now);
      if (!body.alive || body.downed || body.remote) continue; // a puppet has its own brain elsewhere
      const hunt = body.hunt;
      // An arena's limit holds whatever moved the body: one found outside goes back to where it last stood inside.
      if (match.arena) {
        if (within(match.arena, hunt.inside || body.pos, body.pos)) (hunt.inside ??= body.pos.clone()).copy(body.pos);
        else if (hunt.inside) { body.pos.copy(hunt.inside); body.path = null; hunt.destination = null; hunt.strayed = (hunt.strayed || 0) + 1; }
      }
      if ((context.time?.t ?? now) < (body.blindUntil || 0)) {
        if (hunt.toss) callOff(body, now);
        body.dropTarget();
        hunt.target = hunt.destination = null;
        continue;
      }
      if (hunt.toss && now >= hunt.toss.pinAt) pullPin(body);
      if (hunt.toss && now >= hunt.toss.at) letFly(body, now);
      hunt.standby = !body.hunter && !hunters.some(entry => entry.body.pos.distanceToSquared(body.pos) < 90 ** 2);
      if (hunt.standby) continue;
      // Still hanging (or on its way down): no plans and no target. All it does is notice who comes close.
      if (body.hang) {
        if (body.hang.asleep && now >= (hunt.watchAt || 0)) {
          hunt.watchAt = now + 0.15 + match.rng() * 0.1;
          const near = intruder(body, hunters.map(entry => entry.body), match.physics, match.config.hanging);
          if (near) enemies.rouse(body, near);
        }
        continue;
      }
      if (now >= hunt.thinkAt) replan(body);
      // Out of the fight: heal, then patch the vest. Pulled back on purpose, a bot tops up sooner.
      const mending = hunt.plan === "regroup" || hunt.plan === "retreat";
      // (somebody on it: no medicine and no patching, and what was started is dropped)
      const wantsCare = body.hunter && !hunt.target && (
        body.medical?.length && body.hp < body.maxHp * (mending ? 0.85 : 0.65) ||
        body.repairs > 0 && body.maxArmor > 0 && body.armorDurability < body.maxArmor * (mending ? 0.7 : 0.5));
      const exposed = wantsCare && threatened(body, now);
      if (exposed && (hunt.healUntil || hunt.repairUntil)) wake(body, now, BOT_PACE.wake);
      if (!exposed && body.hunter && body.medical?.length && body.hp < body.maxHp * (mending ? 0.85 : 0.65) && !hunt.target) {
        const medicine = body.medical[0];
        hunt.healUntil ??= now + (medicine === "medkit" ? 3 : 1.6);
        if (now >= hunt.healUntil) {
          body.hp = Math.min(body.maxHp, body.hp + (medicine === "medkit" ? 52 : 22));
          body.medical.shift();
          hunt.healUntil = null;
        } else {
          hunt.working = true;
          continue;
        }
      } else hunt.healUntil = null;
      if (!exposed && body.hunter && body.repairs > 0 && body.maxArmor > 0 && !hunt.target &&
          body.armorDurability < body.maxArmor * (mending ? 0.7 : 0.5)) {
        hunt.repairUntil ??= now + 2.5;
        if (now >= hunt.repairUntil) {
          body.armorDurability = Math.min(body.maxArmor, body.armorDurability + 32);
          body.repairs--;
          hunt.repairUntil = null;
        } else {
          hunt.working = true;
          continue;
        }
      } else hunt.repairUntil = null;
      const kind = hunt.interact && rules.prompt(id)?.kind;
      hunt.working = Boolean(kind) && kind === hunt.interact;
      if (hunt.working) intents[id] = { interact: true };
      else if (!hunt.toss) updateVolley(body, context, now);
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
    hunt.planAt = 0; // the step out of the burst is a plan (hunt-evasion.js): not on the next look only
    hunt.thinkAt = Math.min(hunt.thinkAt, now + 0.12 + match.rng() * 0.09);
  });
  events.on("weapon:fire", shot => {
    if (!match?.player || !shot?.dir || match.remote) return;
    match.shot = { origin: (shot.origin || match.player.eye).clone(), dir: shot.dir.clone(), time: match.rules.state.time };
    if (!match.rules.state.over) heard("player", match.shot.origin, match.shot.time);
  });
  // Another body's shot: whoever fired is heard for a moment (chooseTarget), and bots in earshot look up.
  events.on("enemy:fire", ({ enemy, pos }) => {
    const hunt = enemy?.hunt;
    if (!match || match.remote || hunt?.match !== match || match.rules.state.over) return;
    const now = match.rules.state.time;
    hunt.firedAt = now;
    heard(hunt.id, pos || enemy.pos, now);
  });
  // A squad bot is hit: it thinks at once and remembers who did it; squadmates beside it are told.
  events.on("enemy:hit", ({ enemy, by, remote }) => {
    const hunt = enemy?.hunt;
    if (!match || match.remote || remote || !enemy.hunter || hunt?.match !== match || match.rules.state.over) return;
    const now = match.rules.state.time;
    hunt.hurtAt = now;
    if (by && by !== enemy) hunt.hurtBy = by;
    wake(enemy, now, BOT_PACE.wake);
    for (const member of match.roster.members(enemy.hunter.team)) {
      const mate = member.body;
      if (mate === enemy || !mate?.hunter || mate.hunt.target || mate.pos.distanceToSquared(enemy.pos) > BOT_PACE.nearby ** 2) continue;
      if (by && by !== mate) Object.assign(mate.hunt, { toldBy: by, toldAt: now }); // told who; not itself under fire
      wake(mate, now, BOT_PACE.hear);
    }
  });
  // The Boss, hit while it was still keeping quiet in the dark.
  events.on("enemy:hit", ({ enemy, remote }) => {
    if (match && !match.remote && !remote && enemy === bossUnit()) match.rules.bossFound?.();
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
      hunt.planAt = 0;
      hunt.thinkAt = Math.min(hunt.thinkAt, now + tune.react[0] + match.rng() * (tune.react[1] - tune.react[0]));
    }
  });
  events.on("enemy:killed", ({ enemy, killerId, pos }) => {
    if (match && enemy.hunt?.match === match && enemy.squadRole === "leader") {
      const killer = match.roster.get(killerId);
      const by = killer && killer.kind !== GARRISON ? killer.id : null;
      if (enemy.squadId === "lair") match.rules.bossKilled({ by, pos });
      else if (match.rules.state.elites?.some(site => site.id === enemy.squadId))
        match.rules.eliteKilled({ site: enemy.squadId, by, pos });
    }
  });
  events.on("bounty:event", event => {
    if (!match) return;
    const unit = match.roster.get(event.id)?.body;
    if ((event.type === "hunter:downed" || event.type === "hunter:dead") && !match.remote) {
      // one of the squad is out of the fight, or the one a bot was shooting at is: no waiting for the beat
      const victim = match.roster.get(event.id), now = match.rules.state.time;
      for (const { body, team } of units) {
        if (body !== victim?.body && (team === victim?.team || body.hunt?.target === victim?.body)) wake(body, now, BOT_PACE.hear);
      }
    }
    // A post has shown a squad where a core is that is not on a Mini-Boss.
    const shown = event.type === "echo:woken" && event.target?.kind === "core" && teamsById.get(event.team);
    if (shown) shown.lead = { pos: new Vector3().copy(event.target.pos), time: match.rules.state.time };
    if (["elite:arrived", "beacon:started", "strays:arrived"].includes(event.type)) muster();
    // Out by its squad's beacon. (This page's own player: raid.js.)
    if (event.type === "hunter:left" && unit?.hunter) {
      const { lift, radius } = match.config.extraction;
      enemies.depart?.(unit, liftCentre(unit.pos, event.pos, radius), lift);
    }
    if (event.type === "hunter:downed") {
      if (unit?.hunter) unit.setDowned(true);
      match.downAt.set(event.id, match.rules.state.time);
    } else if (event.type === "hunter:revived" && unit?.hunter) {
      unit.setDowned(false);
      unit.hp = event.health;
      unit.hunt.thinkAt = unit.hunt.planAt = 0;
    } else if (event.type === "hunter:dead" && unit?.hunter) {
      unit.die(event.cause === "bleed" ? "bleed" : event.cause === "player" ? "player" : "bot",
        event.cause === "bleed" ? null : unit.hunt.attacker);
    } else if (event.type === "match:over") {
      for (const { body } of units) {
        if (!body.hunt) continue; // long dead, its body somebody else's by now (hunt-deployment.js)
        body.dropTarget();
        body.hunt.target = body.hunt.destination = null;
        body.loop?.setGain(0);
      }
    }
    if (match.remote) return;
    if (event.type === "boss:shifted") bossShifted(event.pos);
    // What each squad of bots knows of the Boss's core: only what its own people had a hand in or
    // were near enough to see.
    const near = (team, pos) => match.roster.members(team.id).some(member => match.rules.isUp(member.id) &&
      member.body.pos.distanceToSquared(pos) < WITNESS ** 2);
    for (const team of teamsById.values()) {
      if (event.type === "boss:killed" || event.type === "bounty:dropped") {
        if (team.id === event.team || near(team, event.pos)) team.prize = new Vector3().copy(event.pos);
        if (team.id === event.team) team.exit = null;
      } else if (event.type === "bounty:picked") {
        if (team.id === event.team || near(team, event.pos)) team.prize = null;
        if (team.id !== event.team && near(team, event.pos)) team.report = { pos: new Vector3().copy(event.pos), time: match.rules.state.time };
      }
    }
  });

  // The Boss is somewhere else now: whoever was fighting it has lost it, and it starts over with
  // less health, no shield and quicker feet.
  function bossShifted(pos) {
    const body = bossUnit(), tune = match.config.boss;
    if (!body?.alive) return;
    for (const { body: unit } of units) {
      if (unit.hunt?.target !== body || unit.remote) continue;
      unit.dropTarget();
      unit.hunt.target = null;
      unit.hunt.thinkAt = match.rules.state.time + 0.6 + match.rng() * 0.8;
    }
    body.dropTarget();
    body.pos.copy(pos);
    body.path = null;
    body.hasGoal = false;
    fitShield(body, 0);
    body.hp = Math.round(body.maxHp * tune.health);
    body.speedMultiplier *= tune.speed;
    body.pursuitMultiplier *= tune.speed;
    body.hurtUntil = body.casualtyUntil = -Infinity;
    Object.assign(body.hunt, { target: null, destination: null, moving: false, motion: null, seen: null,
      anchor: new Vector3().copy(pos), shiftTo: null, goal: null, thinkAt: 0 });
  }
  // In the dark it does not stay put: the referee names the next spot, the Boss goes there, shooting.
  function bossMoves() {
    const { boss } = match.rules.state;
    if (boss?.stage === "dark" && boss.left > 0) return quietBoss(boss);
    const goal = boss?.goal, body = goal && bossUnit();
    if (!body?.alive || body.remote || body.hunt.goal === goal) return;
    const to = new Vector3().copy(goal);
    Object.assign(body.hunt, { goal, anchor: to, shiftTo: to.clone(), thinkAt: 0 });
    body.issueMoveOrder(to, body.lastKnown);
  }

  // Fresh into the dark it lets everybody be (hunt-perception.js), until somebody is right beside it.
  function quietBoss(boss) {
    const body = bossUnit(), { touch } = match.config.boss;
    if (body?.alive && match.roster.list.some(entry => entry.kind !== GARRISON && match.rules.isUp(entry.id) &&
      entry.body.pos.distanceToSquared(body.pos) < touch ** 2)) match.rules.bossFound();
  }

  // The squads the rules have by now and the ground has not. Every page puts them there: the body of
  // a late one is a puppet on all but the host's, like the rest of the garrison.
  function muster() {
    const count = units.length;
    match?.muster?.();
    if (match && units.length > count) match.net?.reinforced();
  }

  function status() {
    return units.filter(u => u.kind !== GARRISON).map(({ id, team, archetype, name, body }) => ({
      id, team, archetype, name, pos: body.pos.clone(), health: body.hp, maxHealth: body.maxHp,
      state: match.rules.statusOf(id), plan: body.hunt?.plan ?? null,
    }));
  }
  return { begin, update, status, reset, respawn, arm, muster };
}
