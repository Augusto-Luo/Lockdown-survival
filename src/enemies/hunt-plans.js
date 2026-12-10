import { Vector3 } from "../vendor/three-r180.js";
import { groundPoint } from "./tactical-navigation.js";
import { nearestTo } from "./hunt-navigation.js";
import { behindGates } from "../match/gates.js";
import { offSegment } from "../match/sites.js";

const point = p => new Vector3().copy(p);
const go = (plan, pos, speed, extra) => ({ plan, destination: pos && point(pos), travelSpeed: speed, hold: false, watch: null, interact: null, ...extra });

function exitFor(match, pos) {
  return nearestTo(pos, match.exits)?.pos;
}

// Check a small set of reachable firing positions. Keep the chosen post while its subject
// stays in the same area, so two advancing teammates do not continually repath one another.
function post(enemy, focus, range) {
  const hunt = enemy.hunt, match = hunt.match;
  const cache = hunt.post;
  if (cache && cache.focus.distanceToSquared(focus) < 25 && cache.range === range &&
      match.rules.state.time < cache.until) return cache.pos;
  const bearing = Math.atan2(enemy.pos.z - focus.z, enemy.pos.x - focus.x);
  const raw = [enemy.pos];
  for (const offset of [0, 0.58, -0.58, 1.25, -1.25, Math.PI]) {
    raw.push(new Vector3(focus.x + Math.cos(bearing + offset) * range, focus.y,
      focus.z + Math.sin(bearing + offset) * range));
  }
  const authored = match.field.filter(p => Math.abs(Math.hypot(p.x - focus.x, p.z - focus.z) - range) < range * 0.3)
    .sort((a, b) => (a.distanceTo(enemy.pos) - a.y) - (b.distanceTo(enemy.pos) - b.y));
  raw.push(...authored.slice(0, 4));
  let pos = null, score = Infinity;
  const targetEye = point(focus);
  targetEye.y += 1.35;
  for (const p of raw) {
    const d = Math.hypot(p.x - focus.x, p.z - focus.z);
    if (d < range * 0.7 || d > range * 1.3) continue;
    const station = groundPoint(match.physics, enemy.pos, p, 1.8);
    if (!station) continue;
    const eye = station.clone();
    eye.y += 1.4;
    const cost = enemy.pos.distanceTo(station) * 0.45 + Math.abs(d - range) - Math.min(10, station.y - focus.y) * 1.8 +
      (match.physics.lineOfSight(eye, targetEye) ? 0 : 120);
    if (cost < score) { pos = station; score = cost; }
  }
  if (!pos && enemy.hunter?.archetype === "sentinel" && enemy.pos.distanceToSquared(focus) < range ** 2) {
    const away = point(enemy.pos).sub(focus).setY(0).normalize();
    pos = groundPoint(match.physics, enemy.pos, point(enemy.pos).addScaledVector(away, 6)) || enemy.pos.clone();
  }
  hunt.post = { pos: pos || point(focus), range, focus: point(focus), until: match.rules.state.time + 5 };
  return hunt.post.pos;
}

function holdPost(enemy, plan, subject, distance, speed = 2.2) {
  return go(plan, post(enemy, subject, distance), speed, { hold: true, watch: point(subject) });
}

// A surface garrison body: an elite squad or a patrol, not a hunter and not the Boss's hall.
const surfaceGarrison = body => !!body && !body.hunter && !!body.hunt && body.squadId !== "lair";
const eliteBody = body => surfaceGarrison(body) && typeof body.squadId === "string" && body.squadId.startsWith("elite-");
// Hurt or with broken armour, and still carrying what fixes it.
export function needsCare(body) {
  return body.hp < body.maxHp * 0.75 && body.medical?.length > 0 ||
    body.maxArmor > 0 && body.armorDurability < body.maxArmor * 0.4 && body.repairs > 0;
}
// Losing a fight: low on health, or hurt with nothing left on the vest.
export function losing(body) {
  const health = body.hp / body.maxHp, armour = body.maxArmor > 0 ? body.armorDurability / body.maxArmor : 0;
  return health < 0.4 || health < 0.6 && armour < 0.15;
}
const partnerOf = enemy => enemy.hunt.match.roster.members(enemy.hunter.team)
  .find(member => member.body !== enemy && enemy.hunt.match.rules.isUp(member.id))?.body || null;

// Back away from `threat` to about `distance`, preferring ground it cannot see. Kept a few seconds
// so a retreating bot does not turn on the spot every think.
function fallBack(enemy, threat, distance) {
  const hunt = enemy.hunt, match = hunt.match;
  const cache = hunt.fallback;
  if (cache && cache.threat.distanceToSquared(threat) < 16 && match.rules.state.time < cache.until) return cache.pos;
  const away = Math.atan2(enemy.pos.z - threat.z, enemy.pos.x - threat.x);
  const eye = point(threat);
  eye.y += 1.4;
  let best = null, score = Infinity;
  for (const offset of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {
    for (const reach of [distance, distance * 0.7]) {
      const raw = new Vector3(threat.x + Math.cos(away + offset) * reach, enemy.pos.y, threat.z + Math.sin(away + offset) * reach);
      const station = groundPoint(match.physics, enemy.pos, raw, 2.5);
      if (!station) continue;
      const head = station.clone();
      head.y += 1.4;
      const cost = station.distanceTo(enemy.pos) * 0.3 + Math.abs(offset) * 4 + (match.physics.lineOfSight(eye, head) ? 40 : 0);
      if (cost < score) { best = station; score = cost; }
    }
  }
  hunt.fallback = { pos: best || enemy.pos.clone(), threat: point(threat), until: match.rules.state.time + 4 };
  return hunt.fallback.pos;
}

// A bot losing to the surface garrison breaks contact and falls back out of sight; it heals and
// patches its vest once nothing is shooting (hunter-bots.js) and only then goes back in.
function retreat(enemy) {
  const hunt = enemy.hunt, now = hunt.match.rules.state.time, threat = hunt.target;
  if (surfaceGarrison(threat) && losing(enemy)) hunt.retreat = { from: point(threat.pos), until: now + 7 };
  if (hunt.retreat && (now < hunt.retreat.until || hunt.target && losing(enemy) || needsCare(enemy) && enemy.pos.distanceTo(hunt.retreat.from) < 30))
    return go("retreat", fallBack(enemy, hunt.retreat.from, 34), 3.4);
  hunt.retreat = null;
  return null;
}

function formation(enemy, plan, lead, band) {
  const d = enemy.pos.distanceTo(lead);
  if (d >= band[0] && d <= band[1] && enemy.hunt.match.physics.lineOfSight(enemy.eye, point(lead).add(new Vector3(0, 1.4, 0)))) {
    return go(plan, null, 0, { hold: enemy.hunter.archetype === "sentinel", watch: point(lead) });
  }
  return go(plan, post(enemy, lead, (band[0] + band[1]) / 2), d > band[1] + 5 ? 5.8 : 3);
}

function coverAdvance(enemy, lead, focus, plan) {
  // Cover the point hunter from behind. Only move the overwatch up when the lead
  // has opened a gap; avoid sending a faster marksman through the objective first.
  if (lead && lead.pos.distanceToSquared(focus) > 42 ** 2) {
    const gap = enemy.pos.distanceTo(lead.pos);
    if (gap < 16 || enemy.pos.distanceToSquared(focus) < lead.pos.distanceToSquared(focus))
      return go(plan, null, 0, { hold: true, watch: point(lead.pos) });
    return go(plan, lead.pos, 1.65);
  }
  return holdPost(enemy, plan, focus, 32, 1.25);
}

// Against an elite squad (three guns behind a stronghold) nobody brawls: the point man fights from
// mid range and does not push on while its cover is far behind, the marksman closes to where its
// rounds still land.
const ELITE_ENGAGE = { vanguard: [10, 20], sentinel: [20, 34], vulture: [10, 22] };

function combatMove(enemy, objective) {
  const { target, match } = enemy.hunt;
  if (!target) return objective;
  const role = match.config.archetypes[enemy.hunter.archetype], d = enemy.pos.distanceTo(target.pos);
  const elite = eliteBody(target);
  const engage = elite ? ELITE_ENGAGE[enemy.hunter.archetype] || role.engage : role.engage;
  if (enemy.hunter.archetype === "sentinel") {
    if (d < role.retreatWithin || d < engage[0] || d > engage[1])
      return holdPost(enemy, objective.plan, target.pos, (engage[0] + engage[1]) / 2);
    return go(objective.plan, null, 0, { hold: true });
  }
  // The scout returns fire on the move and breaks off only for a close threat.
  if (enemy.hunter.archetype === "vulture" && !elite && d >= role.engage[0] &&
      (d > role.engage[1] || target.hunt?.target !== enemy)) return objective;
  if (elite && d > engage[0] && !enemy.hunt.companion) {
    const partner = partnerOf(enemy);
    if (partner && partner.pos.distanceTo(enemy.pos) > 20) return go(objective.plan, null, 0, { hold: true });
  }
  if (d > engage[1]) return go(objective.plan, post(enemy, target.pos, engage[0] + 2), 3.5);
  if (d < engage[0]) return go(objective.plan, post(enemy, target.pos, engage[0] + 2), 2.8);
  return go(objective.plan, null, 0);
}

// Behind the gates a body is still inside the bunker (src/match/gates.js); out of there the nav
// mesh leads straight up to the surface.
const inBunker = (match, pos) => behindGates(match.sites?.gates, pos);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Where this team last saw rival hunters, kept a little while (hunter-bots.js writes `seen`).
function threats(team, now) {
  const out = [];
  for (const [id, contact] of team.seen || []) {
    if (now - contact.time > 25) team.seen.delete(id);
    else out.push(contact.pos);
  }
  return out;
}

// The carrier comes up out of the bunker by the way it reckons safest, then runs for home: each
// way is scored by the walk to its landing, the run from its door to our way out, a bias drawn once
// per match (so a team does not always take the same stairs) and every rival seen near its door or
// landing. The pick is kept a few seconds and a little favoured while held. Up out of the bunker,
// or with no shafts to choose from, the way home is the nav mesh's own.
function wayOut(enemy, team, extraction, view) {
  const match = enemy.hunt.match, now = match.rules.state.time;
  const shafts = (match.sites?.shafts || []).filter(shaft => shaft.inside);
  if (!inBunker(match, enemy.pos) || !shafts.length) { team.exit = null; return extraction.pos; }
  if (!team.exit || now >= team.exit.until) {
    team.exitBias ??= new Map(shafts.map(shaft => [shaft.id, match.rng() * 30]));
    const seen = threats(team, now), strongholds = (view?.elites || []).filter(elite => !elite.cleared);
    let best = null, cost = Infinity;
    for (const shaft of shafts) {
      const danger = seen.reduce((sum, pos) => sum + Math.max(0, 45 - pos.distanceTo(shaft.door)) * 2 +
        Math.max(0, 30 - pos.distanceTo(shaft.inside)) * 2, 0) +
        // a stronghold this team has not seen cleared, near the run from this door to home
        strongholds.reduce((sum, elite) => sum + Math.max(0, 40 - offSegment(elite.pos, shaft.door, extraction.pos)) * 3, 0);
      const c = flat(enemy.pos, shaft.inside) + Math.abs(enemy.pos.y - shaft.inside.y) + flat(shaft.door, extraction.pos) +
        (team.exitBias.get(shaft.id) ?? 0) + danger - (team.exit?.shaft === shaft.id ? 15 : 0);
      if (c < cost) { best = shaft; cost = c; }
    }
    team.exit = { shaft: best.id, pos: point(best.inside), until: now + 4 };
  }
  return team.exit.pos;
}

// A rival carrier still in the bunker comes up by one of its doors: a hunter on the surface waits
// at the door nearest where the core was last given away instead of going down after it. Down
// there already, or once the carrier is out, the hunter goes for the last fix itself.
function interceptAt(enemy, report) {
  const match = enemy.hunt.match, shafts = (match.sites?.shafts || []).filter(shaft => shaft.inside);
  const below = inBunker(match, report.pos) && (report.type === "bounty:revealed" || report.type === "bounty:picked");
  if (!below || inBunker(match, enemy.pos) || !shafts.length) return null;
  const shaft = shafts.reduce((best, entry) =>
    !best || entry.inside.distanceToSquared(report.pos) < best.inside.distanceToSquared(report.pos) ? entry : best, null);
  return shaft.door;
}

const closest = (pos, entries) => entries.reduce((best, entry) =>
  !best || point(entry.pos).distanceToSquared(pos) < point(best.pos).distanceToSquared(pos) ? entry : best, null);

export function squadState(team, match) {
  const { rules } = match, view = rules.view(team.id);
  const members = match.roster.members(team.id);
  const standing = members.filter(m => rules.isUp(m.id));
  const down = members.find(m => rules.statusOf(m.id) === "downed");
  const runner = standing.find(m => m.archetype !== "sentinel") || standing[0];
  const carrier = standing.find(m => rules.carrying(m.id).length);
  const key = standing.find(m => view.keys.some(k => k.carrier === m.id));
  const safe = down && standing.every(m => !m.body.hunt?.target || m.body.hunt.target.pos.distanceToSquared(down.body.pos) > 20 ** 2);
  const items = view.items.filter(i => i.kind === "key" || !view.perks.includes(i.perk));
  items.sort((a,b) => (a.kind === "key" ? 0 : 1) - (b.kind === "key" ? 0 : 1));
  const ground = view.bounties.find(b => b.state === "ground");
  if (view.gate.state !== "sealed" && !team.rally && runner)
    team.rally = closest(runner.body.pos, view.gate.points);
  if (team.rally && standing.every(m => point(team.rally.pos).distanceToSquared(m.body.pos) < 18 ** 2)) team.rallied = true;
  let plan = safe ? "revive" : carrier ? "extract" : view.gate.state === "sealed" && key ? "gate" :
    view.gate.state === "opening" ? "gate" : view.gate.state === "sealed" && items.length ? "collect" :
    view.gate.state === "open" && team.report && team.report.team !== team.id && team.report.type === "bounty:revealed" ? "intercept" :
    view.gate.state === "open" && ground ? "pickup" : view.gate.state === "open" && !team.rallied && standing.length > 1 ? "rally" : view.gate.state === "open" && view.boss.alive ? "boss" :
    view.gate.state === "open" ? "intercept" : team.opening === "loot" && rules.state.time < 600 ? "loot" : "elite";
  // Nobody walks into a stronghold hurt or with a broken vest while the kit can still fix it: the
  // duo pulls back from the next elite, heals and patches up, then goes in together.
  let regroup = null;
  if (plan === "elite" && runner) {
    const next = closest(runner.body.pos, view.elites.filter(e => !e.cleared));
    if (next && standing.every(m => !m.body.hunt?.target) && standing.some(m => needsCare(m.body))) {
      plan = "regroup";
      regroup = point(next.pos);
    }
  }
  return { plan, down, carrier, key, runner, view, item: items[0], ground, regroup };
}

function companionPlan(enemy) {
  const { match, target } = enemy.hunt, { rules, player } = match;
  const role = match.config.archetypes[enemy.hunter.archetype];
  if (rules.statusOf("player") === "downed") {
    if (target && rules.state.time - match.playerDownAt < 2.5) return combatMove(enemy, go("revive", null, 0));
    return go("revive", player.pos, 5.8, { interact: "revive" });
  }
  if (!rules.isUp("player")) return combatMove(enemy, holdPost(enemy, "guard", player.pos, role.follow[0]));
  // Losing to the garrison: fall back past the player, out of the shooter's sight.
  const back = retreat(enemy);
  if (back) return back;
  const escorting = rules.carrying("player").length > 0 || rules.holdsKey("player");
  const band = escorting ? [3, 7] : role.follow;
  return combatMove(enemy, formation(enemy, escorting ? "escort" : "follow", player.pos, band));
}

export function hunterPlan(enemy, team, state) {
  const { match, companion, id } = enemy.hunt;
  if (companion) return companionPlan(enemy);
  const { plan, runner, down, carrier, key, view, item, ground, regroup } = state;
  const lead = runner?.id === id, sentinel = enemy.hunter.archetype === "sentinel";
  // Losing to the surface garrison, a bot breaks off. Not the carrier (stopping costs more than
  // the patrol does, in the sims) and not into the Boss's hall.
  if (plan !== "extract" && plan !== "boss") {
    const back = retreat(enemy);
    if (back) return back;
  }
  if (plan === "revive") return go(plan, down.body.pos, 4, { interact: "revive" });
  if (plan === "regroup") {
    if (enemy.pos.distanceToSquared(regroup) < 45 ** 2) return go(plan, fallBack(enemy, regroup, 50), 2.6);
    return lead || !runner ? go(plan, null, 0) : formation(enemy, plan, runner.body.pos, [3, 9]);
  }
  if (plan === "rally") return go(plan, team.rally.pos, 3);
  if (plan === "extract") {
    if (carrier.id === id) return go(plan, wayOut(enemy, team, view.extraction, view), 3);
    // The partner runs with the carrier and only fans out to cover the way out once it is close.
    const home = view.extraction.pos;
    return flat(carrier.body.pos, home) > 30 ? combatMove(enemy, formation(enemy, plan, carrier.body.pos, [3, 9])) :
      holdPost(enemy, plan, home, 14);
  }
  if (plan === "gate") {
    const gate = closest((key || runner).body.pos, view.gate.points);
    // The terminal is down a flight of stairs (east) or at a cliff door on the terrace (west): the carrier keeps a brisk walk.
    return key?.id === id && view.gate.state === "sealed" ? go(plan, gate.pos, 1.3, { interact: "gate" }) :
      holdPost(enemy, plan, gate.pos, 15);
  }
  if (plan === "collect") return lead ? go(plan, item.pos, 1.5, { interact: "take" }) : formation(enemy, plan, runner.body.pos, [5, 12]);
  if (plan === "pickup") return lead ? go(plan, ground.pos, 3, { interact: "pickup" }) : holdPost(enemy, plan, ground.pos, 17);
  if (plan === "intercept") {
    if (!team.report) return go(plan, null, 0);
    const door = interceptAt(enemy, team.report);
    return door ? combatMove(enemy, holdPost(enemy, plan, door, 12, 3)) : combatMove(enemy, go(plan, team.report.pos, 3));
  }
  if (plan === "loot") {
    const hunt = enemy.hunt;
    if (!lead) return formation(enemy, plan, runner.body.pos, [5, 12]);
    if (!hunt.scout || hunt.scoutUntil && match.rules.state.time >= hunt.scoutUntil) {
      const candidates = (match.level.supplyPoints || []).filter(p => Math.abs(p.pos.y - enemy.pos.y) < 2 && p.pos.distanceToSquared(enemy.pos) < 60 ** 2 && p.pos.distanceToSquared(enemy.pos) > 8 ** 2);
      hunt.scout = candidates.length ? candidates[Math.floor(match.rng() * candidates.length)].pos : enemy.pos.clone();
      hunt.scoutUntil = 0;
    }
    if (enemy.pos.distanceToSquared(hunt.scout) < 3 ** 2 && !hunt.scoutUntil) hunt.scoutUntil = match.rules.state.time + 5 + match.rng() * 3;
    return combatMove(enemy, go(plan, hunt.scout, 2));
  }
  const goal = plan === "boss" ? view.boss : closest(runner.body.pos, view.elites.filter(e => !e.cleared)) || closest(runner.body.pos, view.gate.points);
  if (!goal) return go(plan, null, 0);
  const objective = sentinel && !lead ? coverAdvance(enemy, runner.body, point(goal.pos), plan) : go(plan, goal.pos, plan === "elite" ? 0.85 : 2.5);
  return combatMove(enemy, objective);
}

export function guardPlan(enemy) {
  const hunt = enemy.hunt, { target, match, anchor, leash } = hunt;
  hunt.returning = enemy.pos.distanceToSquared(anchor) > (leash - 2) ** 2;
  if (hunt.returning) return go("return", anchor, 3);
  if (target) {
    const flank = enemy.squadOrder === "flank" && enemy.squadGoal;
    const goal = flank || (enemy.pos.distanceToSquared(target.pos) > (enemy.fireRange * 0.85) ** 2 ? target.pos : null);
    return go("guard", goal && goal.distanceToSquared(anchor) < leash ** 2 ? goal : null, 2.2);
  }
  if (hunt.destination && enemy.pos.distanceToSquared(hunt.destination) > 1 && hunt.plan === "patrol") return go("patrol", hunt.destination, 0.95);
  if (match.rules.state.time < (hunt.nextPatrol || 0)) return go("patrol", null, 0);
  hunt.nextPatrol = match.rules.state.time + 6 + match.rng() * 6;
  const yaw = match.rng() * 2 * Math.PI, radius = 3 + match.rng() * (enemy.squadId ? 6 : 15);
  const raw = new Vector3(anchor.x + Math.cos(yaw) * radius, anchor.y, anchor.z + Math.sin(yaw) * radius);
  return go("patrol", groundPoint(match.physics, enemy.pos, raw, 2), 0.95);
}
