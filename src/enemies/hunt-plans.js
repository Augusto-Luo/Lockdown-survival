import { Vector3 } from "../vendor/three-r180.js";
import { groundPoint } from "./tactical-navigation.js";
import { combatBound } from "./hunt-evasion.js";
import { nearestTo } from "./hunt-navigation.js";
import { behindGates } from "../match/gates.js";
import { offSegment } from "../match/sites.js";

const point = p => new Vector3().copy(p);
const go = (plan, pos, speed, extra) => ({ plan, destination: pos && point(pos), travelSpeed: speed, hold: false, watch: null, interact: null, ...extra });

function exitFor(match, pos) {
  return nearestTo(pos, match.exits)?.pos;
}

// Squadmates still standing, `enemy` left out: bots and, on its team, the human player.
const standingMates = enemy => enemy.hunt.match.roster.members(enemy.hunter.team)
  .filter(member => member.body !== enemy && enemy.hunt.match.rules.isUp(member.id));

// Three hunters share one lead, one gate, one bounty: nobody picks a spot a squadmate stands on or
// has already claimed. A bot claims the post it is walking to; `SPACING` metres apart is enough.
export const SPACING = 3.5;
function claims(enemy) {
  const now = enemy.hunt.match.rules.state.time, out = [];
  for (const { body } of standingMates(enemy)) {
    const post = body.hunt?.post;
    out.push(post && now < post.until && body.hunt.destination ? post.pos : body.pos);
  }
  return out;
}
const crowding = (pos, taken) => taken.reduce((sum, other) => sum + Math.max(0, SPACING - pos.distanceTo(other)), 0) * 14;
// Standing on a squadmate: the later one in the roster moves, so the two do not both step aside.
function crowded(enemy) {
  const { match, id } = enemy.hunt, order = match.roster.members(enemy.hunter.team).map(member => member.id);
  return standingMates(enemy).some(member => (!member.body.hunt || order.indexOf(member.id) < order.indexOf(id)) &&
    member.body.pos.distanceTo(enemy.pos) < SPACING * 0.6);
}

// Check a small set of reachable firing positions. Keep the chosen post while its subject
// stays in the same area, so advancing teammates do not continually repath one another.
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
  const taken = claims(enemy);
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
      (match.physics.lineOfSight(eye, targetEye) ? 0 : 120) + crowding(station, taken);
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
// The nearest squadmate still standing: with three, one gun close by is cover enough.
const partnerOf = enemy => standingMates(enemy).map(member => member.body).reduce((best, body) =>
  !best || body.pos.distanceToSquared(enemy.pos) < best.pos.distanceToSquared(enemy.pos) ? body : best, null);

// Back away from `threat` to about `distance`, preferring ground it cannot see. Kept a few seconds
// so a retreating bot does not turn on the spot every think.
function fallBack(enemy, threat, distance) {
  const hunt = enemy.hunt, match = hunt.match;
  const cache = hunt.fallback;
  if (cache && cache.threat.distanceToSquared(threat) < 16 && match.rules.state.time < cache.until) return cache.pos;
  const away = Math.atan2(enemy.pos.z - threat.z, enemy.pos.x - threat.x);
  const eye = point(threat);
  eye.y += 1.4;
  const taken = standingMates(enemy).map(({ body }) => body.hunt?.fallback && match.rules.state.time < body.hunt.fallback.until ?
    body.hunt.fallback.pos : body.pos);
  let best = null, score = Infinity;
  for (const offset of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {
    for (const reach of [distance, distance * 0.7]) {
      const raw = new Vector3(threat.x + Math.cos(away + offset) * reach, enemy.pos.y, threat.z + Math.sin(away + offset) * reach);
      const station = groundPoint(match.physics, enemy.pos, raw, 2.5);
      if (!station) continue;
      const head = station.clone();
      head.y += 1.4;
      const cost = station.distanceTo(enemy.pos) * 0.3 + Math.abs(offset) * 4 + (match.physics.lineOfSight(eye, head) ? 40 : 0) + crowding(station, taken);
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
  const d = enemy.pos.distanceTo(lead), tight = crowded(enemy);
  if (tight && enemy.hunt.post?.pos.distanceTo(enemy.pos) < 1) enemy.hunt.post = null;
  if (!tight && d >= band[0] && d <= band[1] && enemy.hunt.match.physics.lineOfSight(enemy.eye, point(lead).add(new Vector3(0, 1.4, 0)))) {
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
  // Keep the muzzle on the threat while stepping across its aim. Under fire the
  // shotgun closes diagonally and the marksman opens the gap instead.
  if (!enemy.hunt.distant && !target.downed && (target.hunt?.target === enemy ||
      match.rules.state.time < enemy.hunt.threatUntil || enemy.reloadLeft > 0)) {
    const bound = combatBound(enemy, target, engage);
    if (bound) return go(objective.plan, bound.pos, bound.speed);
  }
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

const RESCUE_SPEED = 4;
// One goes, the others cover. The pick stays with its hunter while the same body is down, so two do
// not swap the job on the way, unless that one is losing its own fight; a carrier is asked last, a
// human never.
function rescuer(team, match, down, standing) {
  const { rules } = match, picks = team.rescuers ??= new Map();
  const broken = ({ body }) => losing(body) || Boolean(body.hunt.retreat);
  // (a human playing their seat from another page is not ours to send: src/net/match-link.js)
  const bots = standing.filter(member => member.body.hunt && !member.body.remote);
  const kept = bots.find(member => member.id === picks.get(down.id));
  if (kept && !broken(kept)) return kept;
  const cost = member => member.body.pos.distanceTo(down.body.pos) +
    (rules.carrying(member.id).length || rules.holdsKey(member.id) ? 40 : 0) + (broken(member) ? 25 : 0);
  const best = bots.reduce((pick, member) => !pick || cost(member) < cost(pick) ? member : pick, null);
  picks.set(down.id, best?.id);
  return best;
}

// Whether anyone goes for `down` now, and who. With a fight still going on next to the body, one
// goes only if another is left to fight it and nobody is shooting at the one going. Nobody runs for
// someone they cannot reach before the bleed-out.
function rescueFor(team, match, down, standing) {
  const reviver = rescuer(team, match, down, standing), at = down.body.pos;
  if (!reviver) return { down, reviver, rescue: false };
  const safe = standing.every(m => !m.body.hunt?.target || m.body.hunt.target.pos.distanceToSquared(at) > 20 ** 2);
  const covered = () => standing.length > 1 && !losing(reviver.body) &&
    !match.roster.list.some(m => m.body.alive && !m.body.downed && m.body.hunt?.target === reviver.body);
  const inTime = reviver.body.pos.distanceTo(at) / RESCUE_SPEED < match.rules.bleedLeft(down.id);
  return { down, reviver, rescue: inTime && (safe || covered()) };
}

// The point man: a vanguard before a scout before a marksman. A looting team is led by its scout.
const POINT = { vanguard: 0, vulture: 1, sentinel: 2 }, LOOT_POINT = { vulture: 0, vanguard: 1, sentinel: 2 };

export function squadState(team, match) {
  const { rules } = match, view = rules.view(team.id);
  const members = match.roster.members(team.id);
  const standing = members.filter(m => rules.isUp(m.id));
  const rank = team.opening === "loot" ? LOOT_POINT : POINT;
  const runner = standing.reduce((best, m) => !best || (rank[m.archetype] ?? 0) < (rank[best.archetype] ?? 0) ? m : best, null);
  const carrier = standing.find(m => rules.carrying(m.id).length);
  const key = standing.find(m => view.keys.some(k => k.carrier === m.id));
  // The human first, then whoever bleeds out soonest; someone nobody can help now does not hold up
  // the next one.
  const downs = members.filter(m => rules.statusOf(m.id) === "downed")
    .sort((a, b) => (b.kind === "player") - (a.kind === "player") || rules.bleedLeft(a.id) - rules.bleedLeft(b.id))
    .map(m => rescueFor(team, match, m, standing));
  const { down, reviver, rescue } = downs.find(entry => entry.rescue) || downs[0] || { rescue: false };
  const items = view.items.filter(i => i.kind === "key" || !view.perks.includes(i.perk));
  items.sort((a,b) => (a.kind === "key" ? 0 : 1) - (b.kind === "key" ? 0 : 1));
  const ground = view.bounties.find(b => b.state === "ground");
  if (view.gate.state !== "sealed" && !team.rally && runner)
    team.rally = closest(runner.body.pos, view.gate.points);
  if (team.rally && standing.every(m => point(team.rally.pos).distanceToSquared(m.body.pos) < 18 ** 2)) team.rallied = true;
  let plan = rescue ? "revive" : carrier ? "extract" : view.gate.state === "sealed" && key ? "gate" :
    view.gate.state === "opening" ? "gate" : view.gate.state === "sealed" && items.length ? "collect" :
    view.gate.state === "open" && team.report && team.report.team !== team.id && team.report.type === "bounty:revealed" ? "intercept" :
    view.gate.state === "open" && ground ? "pickup" : view.gate.state === "open" && !team.rallied && standing.length > 1 ? "rally" : view.gate.state === "open" && view.boss.alive ? "boss" :
    view.gate.state === "open" ? "intercept" : team.opening === "loot" && rules.state.time < 600 ? "loot" : "elite";
  // Nobody walks into a stronghold hurt or with a broken vest while the kit can still fix it: the
  // squad pulls back from the next elite, heals and patches up, then goes in together.
  let regroup = null;
  if (plan === "elite" && runner) {
    const next = closest(runner.body.pos, view.elites.filter(e => !e.cleared));
    if (next && standing.every(m => !m.body.hunt?.target) && standing.some(m => needsCare(m.body))) {
      plan = "regroup";
      regroup = point(next.pos);
    }
  }
  return { plan, down, reviver, rescue, carrier, key, runner, view, item: items[0], ground, regroup };
}

// Around a squadmate being picked up: a few metres off, facing outward, free to fight.
function cover(enemy, subject) {
  const spot = post(enemy, subject, 7), out = point(spot).sub(subject).setY(0).normalize();
  return combatMove(enemy, go("cover", spot, 3.4, { hold: true, watch: point(spot).addScaledVector(out, 10) }));
}

function companionPlan(enemy, state) {
  const { match, target, id } = enemy.hunt, { rules, player } = match;
  const { down, reviver, rescue } = state;
  const role = match.config.archetypes[enemy.hunter.archetype];
  if (rules.statusOf("player") === "downed") {
    if (reviver && reviver.id !== id) return cover(enemy, player.pos);
    if (target && rules.state.time - match.playerDownAt < 2.5) return combatMove(enemy, go("revive", null, 0));
    return go("revive", player.pos, 5.8, { interact: "revive" });
  }
  if (!rules.isUp("player")) return combatMove(enemy, holdPost(enemy, "guard", player.pos, role.follow[0]));
  // Losing to the garrison: fall back past the player, out of the shooter's sight.
  const back = retreat(enemy);
  if (back) return back;
  // The other bot is down: the one still up goes, unless the player is already picking it up.
  if (rescue && reviver.id === id && !(rules.prompt("player")?.kind === "revive" && rules.prompt("player").progress > 0))
    return go("revive", down.body.pos, RESCUE_SPEED, { interact: "revive" });
  const escorting = rules.carrying("player").length > 0 || rules.holdsKey("player");
  const band = escorting ? [3, 7] : role.follow;
  return combatMove(enemy, formation(enemy, escorting ? "escort" : "follow", player.pos, band));
}

// The scout of a team on its way to a stronghold looks into the containers it passes and catches
// up again; near the stronghold, or with anyone to shoot at, it stays with the point man.
function forage(enemy, lead, goal) {
  const hunt = enemy.hunt, { level, rules } = hunt.match, now = rules.state.time;
  if (enemy.hunter.archetype !== "vulture" || hunt.target || flat(lead.pos, goal) < 55 || enemy.pos.distanceTo(lead.pos) > 26) {
    hunt.crate = null;
    return null;
  }
  const searched = hunt.searched ??= new Set();
  if (!hunt.crate) {
    const near = nearestTo(enemy.pos, (level.supplyPoints || []).filter(entry => !searched.has(entry) &&
      Math.abs(entry.pos.y - enemy.pos.y) < 2 && entry.pos.distanceTo(lead.pos) < 16));
    if (!near) return null;
    hunt.crate = { entry: near, giveUp: now + 12, until: 0 };
  }
  const crate = hunt.crate;
  if (!crate.until && enemy.pos.distanceTo(crate.entry.pos) < 2.2) crate.until = now + 2.5;
  if (crate.until ? now >= crate.until : now >= crate.giveUp) {
    searched.add(crate.entry);
    hunt.crate = null;
    return null;
  }
  return go("loot", crate.until ? null : crate.entry.pos, 3);
}

// 3v3 对抗 (src/match/skirmish-rules.js): nothing to fetch and nobody else to fight, so a squad
// goes looking for the other one inside the arena and fights it where it finds it.
// Where to look: the freshest place a rival still alive was seen, else the arena's sweep points
// in turn (the middle first), each given up once the point man has reached it or after a while.
const SWEEP = { memory: 14, reach: 7, patience: 22, post: 16, hold: 6 };
// The freshest place a rival still alive was seen by anyone in the squad, or null.
function contactOf(team, match, lead) {
  const { rules } = match, now = rules.state.time;
  let fresh = null;
  for (const [id, contact] of team.seen || []) {
    if (now - contact.time > SWEEP.memory || rules.statusOf(id) === "dead") team.seen.delete(id);
    else if (!fresh || contact.time > fresh.time) fresh = contact;
  }
  if (!fresh) return null;
  // Reached the place and nobody there: the lead is cold.
  if (lead && lead.pos.distanceTo(fresh.pos) < 4 && now - fresh.time > 2) {
    team.seen.clear();
    return null;
  }
  return fresh.pos;
}
function sweepPoint(team, match, lead) {
  const { rules, arena } = match, now = rules.state.time;
  const sweep = team.sweep ??= { index: 0, until: now + SWEEP.patience };
  const points = arena.points;
  if (now >= sweep.until || lead && lead.pos.distanceTo(points[sweep.index % points.length]) < SWEEP.reach) {
    // on from the middle: the far points next, starting somewhere different each time
    sweep.index = sweep.index ? sweep.index + 1 : 1 + Math.floor(match.rng() * Math.max(1, points.length - 1));
    sweep.until = now + SWEEP.patience;
  }
  return points[sweep.index % points.length];
}

function skirmishPlan(enemy, team, state) {
  const { match, id } = enemy.hunt, { rules } = match;
  const { down, reviver, rescue } = state;
  if (rules.truce) return go("ready", null, 0);
  if (rescue) return reviver.id === id ? go("revive", down.body.pos, RESCUE_SPEED, { interact: "revive" }) : cover(enemy, down.body.pos);
  // The squad's bots lead themselves: a human in the squad goes where they like.
  const bots = match.roster.members(team.id).filter(m => m.body.hunt && !m.body.remote && rules.isUp(m.id));
  const point = bots.reduce((best, m) => !best || (POINT[m.archetype] ?? 0) < (POINT[best.archetype] ?? 0) ? m : best, null);
  const lead = !point || point.id === id;
  // Hurt and out of the fight for the moment: stay put and let the kit work (hunter-bots.js heals
  // a bot with no target).
  if (!enemy.hunt.target && needsCare(enemy) && losing(enemy)) return go("mend", null, 0);
  const contact = contactOf(team, match, point?.body);
  // how long this bot has had nobody in its own sights
  const now = rules.state.time, hunt = enemy.hunt;
  if (hunt.target) hunt.quietSince = null;
  else hunt.quietSince ??= now;
  if (contact) {
    // Somebody has the other squad in sight: the point man goes at them, the others each take a
    // firing post of their own on that place instead of standing behind the point man. A post
    // that shows nothing for a while is given up: its holder closes in as well.
    const role = match.config.archetypes[enemy.hunter.archetype];
    const closeIn = lead || now - (hunt.quietSince ?? now) > SWEEP.hold;
    return combatMove(enemy, closeIn ? go("sweep", contact, 3.4) :
      holdPost(enemy, "sweep", contact, Math.min((role.engage[0] + role.engage[1]) / 2, SWEEP.post), 3.4));
  }
  const objective = lead ? go("sweep", sweepPoint(team, match, point?.body), 3.4) :
    formation(enemy, "sweep", point.body.pos, enemy.hunter.archetype === "sentinel" ? [6, 14] : [3, 9]);
  return combatMove(enemy, objective);
}

export function hunterPlan(enemy, team, state) {
  const { match, companion, id } = enemy.hunt;
  if (match.arena) return skirmishPlan(enemy, team, state);
  // The player's own bots stay with the player, down or up. Once the player is dead they work the
  // contract like any other team: the match goes on, and the player may be watching it.
  if (companion && match.rules.statusOf("player") !== "dead") return companionPlan(enemy, state);
  const { plan, runner, down, reviver, carrier, key, view, item, ground, regroup } = state;
  const lead = runner?.id === id, sentinel = enemy.hunter.archetype === "sentinel";
  // Losing to the surface garrison, a bot breaks off. Not the carrier (stopping costs more than
  // the patrol does, in the sims) and not into the Boss's hall.
  if (plan !== "extract" && plan !== "boss") {
    const back = retreat(enemy);
    if (back) return back;
  }
  if (plan === "revive") return reviver.id === id ? go(plan, down.body.pos, RESCUE_SPEED, { interact: "revive" }) : cover(enemy, down.body.pos);
  if (plan === "regroup") {
    if (enemy.pos.distanceToSquared(regroup) < 45 ** 2) return go(plan, fallBack(enemy, regroup, 50), 2.6);
    return lead || !runner ? go(plan, null, 0) : formation(enemy, plan, runner.body.pos, [3, 9]);
  }
  if (plan === "rally") return lead ? go(plan, team.rally.pos, 3) : go(plan, post(enemy, point(team.rally.pos), 5), 3);
  if (plan === "extract") {
    if (carrier.id === id) return go(plan, wayOut(enemy, team, view.extraction, view), 3);
    // The others run with the carrier and only fan out to cover the way out once it is close.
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
    if (door) return combatMove(enemy, holdPost(enemy, plan, door, 12, 3));
    return combatMove(enemy, lead || !runner ? go(plan, team.report.pos, 3) : formation(enemy, plan, runner.body.pos, [4, 12]));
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
  // The point man walks in, the marksman covers from behind, anyone else keeps to the point man's side.
  const objective = lead ? go(plan, goal.pos, plan === "elite" ? 0.85 : 2.5) :
    sentinel ? coverAdvance(enemy, runner.body, point(goal.pos), plan) :
      plan === "elite" && forage(enemy, runner.body, goal.pos) || formation(enemy, plan, runner.body.pos, [3, 9]);
  return combatMove(enemy, objective);
}

// The nearest spot within the squad's ground that the shooter cannot see, kept for the whole duck.
function duck(enemy, threat) {
  const hunt = enemy.hunt, { match, anchor, leash } = hunt;
  if (hunt.duck?.until === hunt.duckUntil) return hunt.duck.pos;
  const eye = point(threat.eye || threat.pos);
  if (!threat.eye) eye.y += 1.4;
  const squad = match.roster.list.filter(({ body }) => body !== enemy && body.alive && body.squadId === enemy.squadId)
    .map(({ body }) => body.hunt?.duck?.pos || body.pos);
  let best = null, score = Infinity;
  for (const reach of [3, 5.5, 8]) {
    for (let i = 0; i < 8; i++) {
      const raw = new Vector3(enemy.pos.x + Math.cos(i * Math.PI / 4) * reach, enemy.pos.y, enemy.pos.z + Math.sin(i * Math.PI / 4) * reach);
      const station = groundPoint(match.physics, enemy.pos, raw, 1.5);
      if (!station || station.distanceToSquared(anchor) > leash ** 2) continue;
      const head = station.clone();
      head.y += 1.4;
      if (match.physics.lineOfSight(eye, head)) continue;
      const cost = station.distanceTo(enemy.pos) + crowding(station, squad);
      if (cost < score) { best = station; score = cost; }
    }
    if (best) break;
  }
  hunt.duck = { pos: best, until: hunt.duckUntil };
  return best;
}

export function guardPlan(enemy) {
  const hunt = enemy.hunt, { target, match, anchor, leash } = hunt;
  hunt.returning = enemy.pos.distanceToSquared(anchor) > (leash - 2) ** 2;
  if (hunt.returning) return go("return", anchor, 3);
  if (target) {
    // Shot from beyond its watch (enemies.js `alarm`): out of the shooter's sight first.
    if (match.rules.state.time < (hunt.duckUntil || 0)) {
      const spot = duck(enemy, target);
      if (spot) return go("guard", spot, 3);
    }
    const flank = enemy.squadOrder === "flank" && enemy.squadGoal;
    const goal = flank || (enemy.pos.distanceToSquared(target.pos) > (enemy.fireRange * 0.85) ** 2 ? target.pos : null);
    return go("guard", goal && goal.distanceToSquared(anchor) < leash ** 2 ? goal : null, 2.2);
  }
  // Still on alarm with the shooter out of view: back out to where the shot found it, facing that way.
  const alarm = enemy.alarm;
  if (alarm && match.rules.state.time >= (hunt.duckUntil || 0))
    return go("guard", enemy.pos.distanceToSquared(alarm.post) > 1 ? alarm.post : null, 2.2, { watch: point(alarm.by.pos) });
  if (hunt.destination && enemy.pos.distanceToSquared(hunt.destination) > 1 && hunt.plan === "patrol") return go("patrol", hunt.destination, 0.95);
  if (match.rules.state.time < (hunt.nextPatrol || 0)) return go("patrol", null, 0);
  hunt.nextPatrol = match.rules.state.time + 6 + match.rng() * 6;
  const yaw = match.rng() * 2 * Math.PI, radius = 3 + match.rng() * (enemy.squadId ? 6 : 15);
  const raw = new Vector3(anchor.x + Math.cos(yaw) * radius, anchor.y, anchor.z + Math.sin(yaw) * radius);
  return go("patrol", groundPoint(match.physics, enemy.pos, raw, 2), 0.95);
}
