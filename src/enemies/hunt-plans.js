import { Vector3 } from "../vendor/three-r180.js";
import { groundPoint } from "./tactical-navigation.js";
import { nearestTo } from "./hunt-navigation.js";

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

function combatMove(enemy, objective) {
  const { target, match } = enemy.hunt;
  if (!target) return objective;
  const role = match.config.archetypes[enemy.hunter.archetype], d = enemy.pos.distanceTo(target.pos);
  if (enemy.hunter.archetype === "sentinel") {
    if (d < role.retreatWithin || d < role.engage[0] || d > role.engage[1])
      return holdPost(enemy, objective.plan, target.pos, (role.engage[0] + role.engage[1]) / 2);
    return go(objective.plan, null, 0, { hold: true });
  }
  // The scout returns fire on the move and breaks off only for a close threat.
  if (enemy.hunter.archetype === "vulture" && d >= role.engage[0] &&
      (d > role.engage[1] || target.hunt?.target !== enemy)) return objective;
  if (d > role.engage[1]) return go(objective.plan, post(enemy, target.pos, role.engage[0] + 2), 3.5);
  if (d < role.engage[0]) return go(objective.plan, post(enemy, target.pos, role.engage[0] + 2), 2.8);
  return go(objective.plan, null, 0);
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
  return { plan, down, carrier, key, runner, view, item: items[0], ground };
}

function companionPlan(enemy) {
  const { match, target } = enemy.hunt, { rules, player } = match;
  const role = match.config.archetypes[enemy.hunter.archetype];
  if (rules.statusOf("player") === "downed") {
    if (target && rules.state.time - match.playerDownAt < 2.5) return combatMove(enemy, go("revive", null, 0));
    return go("revive", player.pos, 5.8, { interact: "revive" });
  }
  if (!rules.isUp("player")) return combatMove(enemy, holdPost(enemy, "guard", player.pos, role.follow[0]));
  const escorting = rules.carrying("player").length > 0 || rules.holdsKey("player");
  const band = escorting ? [3, 7] : role.follow;
  return combatMove(enemy, formation(enemy, escorting ? "escort" : "follow", player.pos, band));
}

export function hunterPlan(enemy, team, state) {
  const { match, companion, id } = enemy.hunt;
  if (companion) return companionPlan(enemy);
  const { plan, runner, down, carrier, key, view, item, ground } = state;
  const lead = runner?.id === id, sentinel = enemy.hunter.archetype === "sentinel";
  if (plan === "revive") return go(plan, down.body.pos, 4, { interact: "revive" });
  if (plan === "rally") return go(plan, team.rally.pos, 3);
  if (plan === "extract") return carrier.id === id ? go(plan, view.extraction.pos, 3) : holdPost(enemy, plan, view.extraction.pos, 17);
  if (plan === "gate") {
    const gate = closest((key || runner).body.pos, view.gate.points);
    return key?.id === id && view.gate.state === "sealed" ? go(plan, gate.pos, 0.85, { interact: "gate" }) :
      holdPost(enemy, plan, gate.pos, 15);
  }
  if (plan === "collect") return lead ? go(plan, item.pos, 1.5, { interact: "take" }) : formation(enemy, plan, runner.body.pos, [5, 12]);
  if (plan === "pickup") return lead ? go(plan, ground.pos, 3, { interact: "pickup" }) : holdPost(enemy, plan, ground.pos, 17);
  if (plan === "intercept") return team.report ? combatMove(enemy, go(plan, team.report.pos, 3)) : go(plan, null, 0);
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
