import { Vector3 } from "../vendor/three-r180.js";
import { groundPoint } from "./tactical-navigation.js";
import { combatBound } from "./hunt-evasion.js";
import { nearestTo } from "./hunt-navigation.js";
import { behindGates } from "../match/gates.js";
import { offSegment } from "../match/sites.js";

const point = p => new Vector3().copy(p);
// The clock, as a squad of bots reads it (seconds left): under `low` it uses its free chance at a post
// when it passes one; under `short` it goes out of its way to; and with `leave` to go and nothing better
// to do with them a squad that may leaves.
export const CLOCK = { short: 90, low: 230, leave: 75 };
const LEAD = 60; // seconds a post's word on where a core is stays good for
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
const eliteBody = body => surfaceGarrison(body) && /^(elite|drop)-/.test(body.squadId || "");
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
// With nothing left to heal with, breaking off buys a moment and no more: once, then not for a while.
function retreat(enemy) {
  const hunt = enemy.hunt, now = hunt.match.rules.state.time, threat = hunt.target;
  const mend = needsCare(enemy);
  if (surfaceGarrison(threat) && losing(enemy) && (mend || now >= (hunt.retreatRest || 0))) {
    if (!hunt.retreat && !mend) hunt.retreatRest = now + 30;
    if (!hunt.retreat || mend) hunt.retreat = { from: point(threat.pos), until: now + (mend ? 7 : 4) };
  }
  if (hunt.retreat && (now < hunt.retreat.until || mend && (hunt.target && losing(enemy) || enemy.pos.distanceTo(hunt.retreat.from) < 30)))
    return go("retreat", fallBack(enemy, hunt.retreat.from, 34), 3.4);
  hunt.retreat = null;
  return null;
}

// On different floors (the squad is on its way down a rope, or up one) distances across mean nothing.
const apart = (enemy, pos) => Math.abs(enemy.pos.y - pos.y) > 4;

function formation(enemy, plan, lead, band) {
  if (apart(enemy, lead)) return go(plan, lead, 4.6);
  const d = enemy.pos.distanceTo(lead), tight = crowded(enemy);
  if (tight && enemy.hunt.post?.pos.distanceTo(enemy.pos) < 1) enemy.hunt.post = null;
  if (!tight && d >= band[0] && d <= band[1] && enemy.hunt.match.physics.lineOfSight(enemy.eye, point(lead).add(new Vector3(0, 1.4, 0)))) {
    return go(plan, null, 0, { hold: enemy.hunter.archetype === "sentinel", watch: point(lead) });
  }
  return go(plan, post(enemy, lead, (band[0] + band[1]) / 2), d > band[1] + 5 ? 5.8 : 3);
}

// Walking up to a stronghold: a run until it is near, then the pace of somebody expecting to be shot at.
const APPROACH = { near: 48, far: 4.4, close: 1.9 };
const approach = (pos, goal) => flat(pos, goal) > APPROACH.near ? APPROACH.far : APPROACH.close;

function coverAdvance(enemy, lead, focus, plan) {
  // Cover the point hunter from behind. Only move the overwatch up when the lead
  // has opened a gap; avoid sending a faster marksman through the objective first.
  if (apart(enemy, lead ? lead.pos : focus)) return go(plan, lead ? lead.pos : focus, 4.6);
  if (lead && lead.pos.distanceToSquared(focus) > 42 ** 2) {
    const gap = enemy.pos.distanceTo(lead.pos);
    if (gap < 16 || enemy.pos.distanceToSquared(focus) < lead.pos.distanceToSquared(focus))
      return go(plan, null, 0, { hold: true, watch: point(lead.pos) });
    return go(plan, lead.pos, 4.4);
  }
  return holdPost(enemy, plan, focus, 32, 2);
}

// Against an elite squad (three guns behind a stronghold) nobody brawls: the point man fights from
// mid range and does not push on while its cover is far behind, the marksman closes to where its
// rounds still land.
const ELITE_ENGAGE = { vanguard: [10, 20], sentinel: [20, 34], vulture: [10, 22] };

// Indoors the distance that suits a gun can have a parapet in the middle of it. A squad on its own
// that has shot at the same one for `patience` seconds and got nowhere goes in closer, and closer
// again after as long.
const SIEGE = { patience: 8, dent: 0.12, step: 0.55 };
function siege(enemy, target) {
  const { hunt } = enemy, now = hunt.match.rules.state.time, left = target.hp + (target.shield?.hp || 0);
  if (hunt.siege?.target !== target || left < hunt.siege.left - target.maxHp * SIEGE.dent) hunt.siege = { target, left, since: now };
  return SIEGE.step ** Math.min(3, Math.floor((now - hunt.siege.since) / SIEGE.patience));
}

function combatMove(enemy, objective) {
  const { target, match } = enemy.hunt;
  if (!target) return objective;
  const role = match.config.archetypes[enemy.hunter.archetype], d = enemy.pos.distanceTo(target.pos);
  const elite = eliteBody(target);
  let engage = elite ? ELITE_ENGAGE[enemy.hunter.archetype] || role.engage : role.engage;
  if (elite && !enemy.hunt.leader) {
    const closer = siege(enemy, target);
    if (closer < 1) engage = engage.map(metres => metres * closer);
  }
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
  if (elite && d > engage[0] && !enemy.hunt.leader) {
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

// A body comes up out of the bunker by the way it reckons safest, then runs for `home`: each
// way is scored by the walk to its landing, the run from its door to there, a bias drawn once
// per match (so a team does not always take the same stairs) and every rival seen near its door or
// landing. The pick is kept a few seconds and a little favoured while held. Up out of the bunker,
// or with no shafts to choose from, the way home is the nav mesh's own.
function wayOut(enemy, team, home, view) {
  const match = enemy.hunt.match, now = match.rules.state.time;
  const shafts = (match.sites?.shafts || []).filter(shaft => shaft.inside);
  if (!inBunker(match, enemy.pos) || !shafts.length) { team.exit = null; return home; }
  if (!team.exit || now >= team.exit.until) {
    team.exitBias ??= new Map(shafts.map(shaft => [shaft.id, match.rng() * 30]));
    const seen = threats(team, now), strongholds = (view?.elites || []).filter(elite => !elite.cleared);
    let best = null, cost = Infinity;
    for (const shaft of shafts) {
      const danger = seen.reduce((sum, pos) => sum + Math.max(0, 45 - pos.distanceTo(shaft.door)) * 2 +
        Math.max(0, 30 - pos.distanceTo(shaft.inside)) * 2, 0) +
        // a stronghold this team has not seen cleared, near the run from this door to home
        strongholds.reduce((sum, elite) => sum + Math.max(0, 40 - offSegment(elite.pos, shaft.door, home)) * 3, 0);
      const c = flat(enemy.pos, shaft.inside) + Math.abs(enemy.pos.y - shaft.inside.y) + flat(shaft.door, home) +
        (team.exitBias.get(shaft.id) ?? 0) + danger - (team.exit?.shaft === shaft.id ? 15 : 0);
      if (c < cost) { best = shaft; cost = c; }
    }
    team.exit = { shaft: best.id, pos: point(best.inside), until: now + 4 };
  }
  return team.exit.pos;
}

// Where to look for the squad that has the Boss's core. Nothing gives a carrier away, so a squad has
// what its own eyes last had on them (hunter-bots.js writes `team.report`): a rival still in the
// bunker comes up by one of its doors, so a hunter on the surface waits at the door nearest to where
// they were seen; once they are out, or from below, it goes for the last fix itself. With nothing
// fresh to go on it watches one door after another, the ones nearest the lair first.
const TRAIL = { fresh: 40, watch: 35 };
function trail(enemy, team) {
  const match = enemy.hunt.match, now = match.rules.state.time;
  const shafts = (match.sites?.shafts || []).filter(shaft => shaft.inside);
  const report = team.report && now - team.report.time < TRAIL.fresh ? team.report : null;
  if (report && (!inBunker(match, report.pos) || inBunker(match, enemy.pos) || !shafts.length)) return { pos: report.pos, door: false };
  if (!shafts.length) return null;
  if (report) {
    const shaft = shafts.reduce((best, entry) =>
      !best || entry.inside.distanceToSquared(report.pos) < best.inside.distanceToSquared(report.pos) ? entry : best, null);
    return { pos: shaft.door, door: true };
  }
  if (!team.watch || now >= team.watch.until) {
    const lair = match.rules.state.boss.pos;
    const order = [...shafts].sort((a, b) => flat(a.door, lair) - flat(b.door, lair));
    const turn = team.watch ? team.watch.turn + 1 : 0;
    team.watch = { turn, pos: point(order[turn % order.length].door), until: now + TRAIL.watch };
  }
  return { pos: team.watch.pos, door: true };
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
    (rules.carrying(member.id).length || rules.coreOf(member.id) ? 40 : 0) + (broken(member) ? 25 : 0);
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

// The point man: a vanguard before a scout before a marksman.
const POINT = { vanguard: 0, vulture: 1, sentinel: 2 };

// What the squad as a whole is after right now. Its beacon runs: it stands by it. Otherwise getting a
// mate back on their feet comes first; then what is already in hand (the Boss's core out, a post to be
// woken with a time core), then what is lying about, then the time cores: to the bunker once it is
// nearer than the next Mini-Boss, or there is none, or they are all it still wants; else on to the next
// Mini-Boss with them. Then the Boss. With the clock about to run out and nothing in hand that would
// help, or a bunker nobody can open any more, a squad that knows its way out takes it.
export function squadState(team, match) {
  const { rules, config } = match, view = rules.view(team.id);
  const members = match.roster.members(team.id);
  const standing = members.filter(m => rules.isUp(m.id));
  const runner = standing.reduce((best, m) => !best || (POINT[m.archetype] ?? 0) < (POINT[best.archetype] ?? 0) ? m : best, null);
  const carrier = standing.find(m => rules.carrying(m.id).length);
  // Who has time cores on them (the most of them), and who can wake a post with one.
  const courier = standing.reduce((best, m) => rules.coresOf(m.id).length > (best ? rules.coresOf(best.id).length : 0) ? m : best, null);
  const fresh = view.cores.filter(core => core.fresh).map(core => standing.find(m => m.id === core.carrier)).find(Boolean);
  // The human first, then whoever bleeds out soonest; someone nobody can help now does not hold up
  // the next one.
  const downs = members.filter(m => rules.statusOf(m.id) === "downed")
    .sort((a, b) => (b.kind === "player") - (a.kind === "player") || rules.bleedLeft(a.id) - rules.bleedLeft(b.id))
    .map(m => rescueFor(team, match, m, standing));
  const { down, reviver, rescue } = downs.find(entry => entry.rescue) || downs[0] || { rescue: false };
  if (view.gate.state !== "sealed" && !team.rally && runner)
    team.rally = closest(runner.body.pos, view.gate.points);
  if (team.rally && standing.every(m => point(team.rally.pos).distanceToSquared(m.body.pos) < 18 ** 2)) team.rallied = true;

  const now = rules.state.time, left = rules.timeLeft(), out = view.extraction, beacon = view.beacon;
  const at = runner?.body.pos, below = Boolean(at && inBunker(match, at));
  const living = view.elites.filter(e => !e.cleared);
  const item = at && (!below || left < CLOCK.short + 30) ? closest(at, view.items) : null;
  // The core on the ground, as far as this squad knows of it. Been there and it is gone: forgotten.
  const lying = view.bounties.find(b => b.state === "ground");
  if (team.prize && !lying && standing.some(m => point(team.prize).distanceToSquared(m.body.pos) < 12 ** 2)) team.prize = null;
  const prize = team.prize ? { pos: team.prize } : null;
  const { missing, reachable } = view.gate, sealed = view.gate.state === "sealed";
  if (!view.boss.alive) team.lost ??= now;
  // The bunker wants more cores, nobody is left to take one from and none is in sight: a post tells
  // where one is, if the squad still has a chance at one. Without, it waits for the others at an
  // entrance, and after a while goes through the places again and finds what lies about.
  const dry = sealed && !living.length && !courier && !item;
  team.dry = dry ? team.dry ?? now : null;
  const lead = dry && team.lead && now - team.lead.time < LEAD ? team.lead : null;
  const stray = dry && at && now - team.dry > 25 ? closest(at, rules.state.cores.filter(core => core.state === "ground")) : null;
  // Who goes to wake a post now: with a core at once; with the free chance when it is needed, or before
  // it goes down to the Boss: there are no posts down there.
  const spare = view.free > 0 && !below && (!sealed && view.boss.alive || left < CLOCK.short || dry && !lead) ? runner : null;
  const waker = view.echoes.length ? fresh || spare : null;
  // Out of time: what a post would add comes too late once nobody can reach one any more.
  // The Boss's core at their feet is worth those few seconds: a beacon outlasts the clock.
  const near = prize && at && flat(at, prize.pos) < 25 && !apart({ pos: at }, prize.pos) && left > 12;
  const leaving = out && !beacon && !near && (carrier || !reachable || left < CLOCK.leave && (!waker || left < 30));
  // It has been dropped by the beacon: whoever is nearest runs for it, the others stand by.
  const fetcher = prize && beacon?.left > 6 && flat(prize.pos, beacon.pos) < 25 ? closest(point(prize.pos), standing.map(m => ({ id: m.id, pos: m.body.pos }))) : null;
  const aside = beacon && rescue && (beacon.left < 8 || flat(down.body.pos, beacon.pos) > RING.near); // no time to fetch them
  const away = (list) => Math.min(...list.map(entry => flat(at, entry.pos)));
  const give = courier && sealed && (!living.length || rules.coresOf(courier.id).length >= missing || away(view.gate.points) < away(living));
  let plan = beacon && (!rescue || aside) ? "guard" : rescue ? "revive" :
    leaving ? "extract" : waker ? "wake" :
    prize ? "pickup" : item || stray ? "collect" : give ? "give" :
    !view.boss.alive ? (out && now - team.lost > 60 ? "extract" : "intercept") :
    living.length && sealed ? "elite" : lead ? "chase" :
    view.gate.state !== "open" ? "gate" : !team.rallied && standing.length > 1 && !below ? "rally" : "boss";
  // Nobody walks into a stronghold hurt or with a broken vest while the kit can still fix it: the
  // squad pulls back from the next Mini-Boss, heals and patches up, then goes in together. Not when
  // the clock is nearly out.
  let regroup = null;
  if (plan === "elite" && runner && left > CLOCK.short) {
    const next = closest(at, living);
    if (next && standing.every(m => !m.body.hunt?.target) && standing.some(m => needsCare(m.body))) {
      plan = "regroup";
      regroup = point(next.pos);
    }
  }
  return { plan, down, reviver, rescue, carrier, courier, waker, runner, view, item: item || stray, prize, living, lead,
    posts: view.free > 0 && left < CLOCK.low ? view.echoes : [], regroup, fetcher };
}

// Around a squadmate being picked up: a few metres off, facing outward, free to fight.
function cover(enemy, subject) {
  const spot = post(enemy, subject, 7), out = point(spot).sub(subject).setY(0).normalize();
  return combatMove(enemy, go("cover", spot, 3.4, { hold: true, watch: point(spot).addScaledVector(out, 10) }));
}

// The human a squad's bots look after for as long as there is one: up before down, then the nearest.
// Null with none left (or none to begin with): then the bots play the match themselves.
export function leaderOf(enemy) {
  const { match } = enemy.hunt;
  if (match.arena) return null; // 3v3 对抗: the squad hunts as one
  let best = null, cost = Infinity;
  for (const member of match.roster.members(enemy.hunter.team)) {
    if (member.kind !== "player" && !member.human) continue;
    const state = match.rules.statusOf(member.id);
    if (state === "dead" || state === "gone") continue;
    const c = (state === "up" ? 0 : 1e6) + member.body.pos.distanceTo(enemy.pos);
    if (c < cost) { best = member; cost = c; }
  }
  return best;
}

// With a human in the squad its bots follow, fight and pick people up, and touch nothing else: no
// time core, no post, no terminal, no core. What there is to find out is the human's to find out.
function companionPlan(enemy, state, leader) {
  const { match, target, id } = enemy.hunt, { rules } = match, at = leader.body.pos;
  const { down, reviver, rescue } = state;
  const role = match.config.archetypes[enemy.hunter.archetype];
  if (rules.statusOf(leader.id) === "downed") {
    if (reviver && reviver.id !== id) return cover(enemy, at);
    if (target && rules.state.time - (match.downAt?.get(leader.id) ?? -Infinity) < 2.5) return combatMove(enemy, go("revive", null, 0));
    return go("revive", at, 5.8, { interact: "revive" });
  }
  // The leader has the beacon running and stands by it: spread out inside its ring, not round them.
  const ring = state.view.beacon;
  if (ring && flat(at, ring.pos) < RING.near && !(rescue && reviver.id === id)) return standBy(enemy, ring.pos);
  // Losing to the garrison: fall back past the leader, out of the shooter's sight.
  const back = retreat(enemy);
  if (back) return back;
  // Another squadmate is down: the bot nearest goes, unless the leader is already picking them up.
  const helping = rules.prompt(leader.id);
  if (rescue && reviver.id === id && !(helping?.kind === "revive" && helping.progress > 0))
    return go("revive", down.body.pos, RESCUE_SPEED, { interact: "revive" });
  const escorting = rules.carrying(leader.id).length > 0 || Boolean(rules.coreOf(leader.id));
  const band = escorting ? [3, 7] : role.follow;
  return combatMove(enemy, formation(enemy, escorting ? "escort" : "follow", at, band));
}

// Our beacon is running: inside its ring, off the middle, facing out, whatever there is to shoot at.
const RING = { near: 22, stand: 4, slack: 5.6 };
function standBy(enemy, center) {
  if (flat(enemy.pos, center) > RING.slack) return go("guard", post(enemy, center, RING.stand), 5.4);
  const target = enemy.hunt.target, out = point(enemy.pos).sub(center).setY(0);
  return go("guard", null, 0, { hold: true, watch: target ? null : point(enemy.pos).addScaledVector(out.lengthSq() > 0.01 ? out.normalize() : new Vector3(1, 0, 0), 10) });
}

// The scout of a squad on its way somewhere uses its free chance on an echo post it passes and catches up
// again; near the stronghold, or with anyone to shoot at, it stays with the point man.
function forage(enemy, lead, goal, posts) {
  const hunt = enemy.hunt;
  if (enemy.hunter.archetype !== "vulture" || hunt.target || flat(lead.pos, goal) < 50 || enemy.pos.distanceTo(lead.pos) > 45) return null;
  const post = closest(enemy.pos, posts.filter(entry => flat(entry.pos, lead.pos) < 34 && flat(entry.pos, enemy.pos) < 34));
  return post ? go("echo", post.pos, 4.6, { interact: "echo" }) : null;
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
  if (rules.truce) return go("ready", null, 0);
  // (nobody goes down in this mode: the dead are put back by the rules, there is no one to pick up)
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
  const { match, id, leader } = enemy.hunt;
  if (match.arena) return skirmishPlan(enemy, team, state);
  // Once the last human of the squad is dead its bots work the hunt like any other squad: the match
  // goes on, and the dead may be watching it.
  if (leader) return companionPlan(enemy, state, leader);
  const { plan, runner, down, reviver, carrier, courier, waker, view, item, prize, living, posts, regroup } = state;
  const lead = runner?.id === id, sentinel = enemy.hunter.archetype === "sentinel";
  // Losing to the surface garrison, a bot breaks off. Not the carrier (stopping costs more than
  // the patrol does, in the sims), not on the way to a post or a gate with a time core and not into the
  // Boss's hall.
  if (plan === "guard") return state.fetcher?.id === id ? go("pickup", prize.pos, 4.6, { interact: "pickup" }) : standBy(enemy, view.beacon.pos);
  if (plan !== "extract" && plan !== "boss" && (plan !== "wake" || waker.id !== id) && (plan !== "give" || courier.id !== id) && carrier?.id !== id) {
    const back = retreat(enemy);
    if (back) return back;
  }
  if (plan === "revive") return reviver.id === id ? go(plan, down.body.pos, RESCUE_SPEED, { interact: "revive" }) : cover(enemy, down.body.pos);
  if (plan === "regroup") {
    if (enemy.pos.distanceToSquared(regroup) < 45 ** 2) return go(plan, fallBack(enemy, regroup, 50), 2.6);
    return lead || !runner ? go(plan, null, 0) : formation(enemy, plan, runner.body.pos, [3, 9]);
  }
  if (plan === "rally") return lead ? go(plan, team.rally.pos, 3.4) : go(plan, post(enemy, point(team.rally.pos), 5), 3.4);
  // One of the squad has something to carry somewhere: it goes, the others run along and fan out to
  // cover the place once it is close.
  const deliver = (who, to, speed, interact) => who.id === id ? go(plan, to, speed, { interact }) :
    flat(who.body.pos, to) > 30 ? combatMove(enemy, formation(enemy, plan, who.body.pos, [3, 9])) : holdPost(enemy, plan, to, 14, 3);
  if (plan === "extract") {
    const who = carrier || runner;
    return deliver(who, who.id === id ? wayOut(enemy, team, view.extraction.pos, view) : view.extraction.pos, carrier ? 3.4 : 4.6, "beacon");
  }
  if (plan === "wake") {
    const target = closest(waker.body.pos, view.echoes).pos;
    return deliver(waker, waker.id === id ? wayOut(enemy, team, target, view) : target, 4.4, "echo");
  }
  if (plan === "give") return deliver(courier, closest(courier.body.pos, view.gate.points).pos, 4, "gate");
  if (plan === "chase") return combatMove(enemy, lead || !runner ? go(plan, state.lead.pos, 4) : formation(enemy, plan, runner.body.pos, [4, 12]));
  if (plan === "gate") {
    return holdPost(enemy, plan, closest(runner.body.pos, view.gate.points).pos, 12, 3);
  }
  if (plan === "collect") return lead ? go(plan, item.pos, 4, { interact: "take" }) : formation(enemy, plan, runner.body.pos, [4, 10]);
  if (plan === "pickup") return lead ? go(plan, prize.pos, 3.4, { interact: "pickup" }) : holdPost(enemy, plan, prize.pos, 15, 3);
  if (plan === "intercept") {
    const lost = trail(enemy, team);
    if (!lost) return go(plan, null, 0);
    if (lost.door) return combatMove(enemy, holdPost(enemy, plan, lost.pos, 12, 3.6));
    return combatMove(enemy, lead || !runner ? go(plan, lost.pos, 3.6) : formation(enemy, plan, runner.body.pos, [4, 12]));
  }
  const goal = plan === "boss" ? view.boss : closest(runner.body.pos, living) || closest(runner.body.pos, view.gate.points);
  if (!goal) return go(plan, null, 0);
  // The point man has somebody in sight and this one does not: it finds a place that sees them too.
  const fight = !lead && !enemy.hunt.target && runner.body.hunt?.target;
  if (fight && !fight.hunter && !apart(enemy, fight.pos)) {
    const [least, most] = match.config.archetypes[enemy.hunter.archetype].engage;
    return go(plan, post(enemy, fight.pos, Math.min(24, (least + most) / 2)), 3.6);
  }
  // The point man walks in, the marksman covers from behind, anyone else keeps to the point man's side.
  const objective = lead ? go(plan, goal.pos, plan === "elite" ? approach(enemy.pos, goal.pos) : 2.6) :
    sentinel ? coverAdvance(enemy, runner.body, point(goal.pos), plan) :
      plan === "elite" && forage(enemy, runner.body, goal.pos, posts) || formation(enemy, plan, runner.body.pos, [3, 9]);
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
  // The Boss in the dark changes ground whether or not it has somebody in sight (hunter-bots.js).
  if (hunt.shiftTo) {
    if (enemy.pos.distanceToSquared(hunt.shiftTo) > 4) return go("guard", hunt.shiftTo, 4.6);
    hunt.shiftTo = null;
  }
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
