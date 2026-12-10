// Where one match happens: an insertion point per team, the elite strongholds on the surface, the
// Boss lair in the hall and each team's own way out, back up on the surface. Pure selection over
// positions handed in, so the same picker serves the game, the headless arena and the tests.
import { BOUNTY } from "./bounty-config.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Ground distance from `p` to the segment a-b.
export function offSegment(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}
const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// `count` starts, every pair at least `spread` apart. Drawn one after another, each uniformly from
// what is still far enough from the ones already drawn, so every candidate gets about the same share
// whether it sits on the edge of the map or in the middle (picking among all wide sets favoured the
// edges). The first one drawn also keeps `avoidRadius` clear of `avoid`: the positions a squad was
// put down at in its last matches. If the map cannot give the spread, the widest sets there are.
export function spreadStarts(starts, count, spread, rng, { avoid = [], avoidRadius = 40 } = {}) {
  const fresh = starts.filter((start) => avoid.every((pos) => flat(start.pos, pos) >= avoidRadius));
  for (let attempt = 0; attempt < 64 && starts.length >= count; attempt++) {
    const chosen = [pick(attempt < 48 && fresh.length ? fresh : starts, rng)];
    while (chosen.length < count) {
      const open = starts.filter((start) => chosen.every((other) => other !== start && flat(start.pos, other.pos) >= spread));
      if (!open.length) break;
      chosen.push(pick(open, rng));
    }
    if (chosen.length === count) return chosen;
  }
  const sets = [];
  const walk = (from, chosen, closest) => {
    if (chosen.length === count) return void sets.push({ chosen: [...chosen], closest });
    for (let i = from; i < starts.length; i++) {
      let next = closest;
      for (const other of chosen) next = Math.min(next, flat(starts[i].pos, other.pos));
      chosen.push(starts[i]);
      walk(i + 1, chosen, next);
      chosen.pop();
    }
  };
  walk(0, [], Infinity);
  if (!sets.length) return [];
  sets.sort((a, b) => b.closest - a.closest);
  const pool = sets.slice(0, Math.max(1, Math.ceil(sets.length * 0.05)));
  return shuffle(pick(pool, rng).chosen, rng);
}

// True when `pos` and two rings of points around it (half and full `radius`) all pass `safe`: room
// for a squad to stand in any formation, turned any way, not just a single body. One outer ring of
// eight let a pillar or a step inside it through, and a Boss squad then had nowhere to stand.
export function clearDisc(safe, pos, radius = 2.6, samples = 12) {
  if (!safe(pos)) return false;
  for (const ring of [radius * 0.5, radius]) {
    for (let i = 0; i < samples; i++) {
      const angle = ((i + (ring === radius ? 0 : 0.5)) / samples) * Math.PI * 2;
      const point = typeof pos.clone === "function" ? pos.clone() : { ...pos };
      point.x = pos.x + Math.cos(angle) * ring;
      point.z = pos.z + Math.sin(angle) * ring;
      if (!safe(point)) return false;
    }
  }
  return true;
}

// starts: [{ id, label, pos, ... }]. candidates: surface positions a squad can stand on ({ pos } or
// a bare vector). hall: positions on the bunker floor ({ pos, room } or a bare vector). gates: [{ id, label, pos }] and shafts:
// [{ id, door, inside }] (every way out of the bunker), passed through.
// zoneOf(pos) -> zone code, labelOf(pos) -> place name. squadFits(pos) -> room for an elite squad,
// lairFits(pos) -> room for the Boss squad. own: the team whose recent insertions are `recent`
// (positions); it is put down somewhere else this time.
export function chooseMatchSites({ starts, candidates, hall, gates, shafts = [], zoneOf, labelOf = () => "", lairFits = () => true, squadFits = lairFits, rng, config = BOUNTY, own = null, recent = [] }) {
  const surface = starts.filter((start) => zoneOf(start.pos) !== config.lairZone);
  const vector = (entry) => entry.pos || entry;
  const positions = candidates.map(vector);
  const { zones, keys, clearOfStart } = config.elites;
  const strongholds = new Map(zones.map((zone) => [zone, positions.filter((pos) => zoneOf(pos) === zone && squadFits(pos))]));
  const inZone = (zone, clear, chosen) => strongholds.get(zone).filter((pos) => chosen.every((start) => flat(start.pos, pos) >= clear));
  // Insertions that leave every elite zone a stronghold `clearOfStart` away from all squads: a
  // narrow zone (W1) can be crowded out by two squads on its edges, so draw again before settling.
  let chosen = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    chosen = spreadStarts(surface, config.teams.length, config.teamStartDistance, rng, { avoid: own ? recent : [] });
    if (chosen.length < config.teams.length || zones.every((zone) => inZone(zone, clearOfStart, chosen).length)) break;
  }
  if (chosen.length < config.teams.length) throw new Error("sites: not enough insertion points");
  const order = config.teams.map((team) => team.id);
  if (own && order.includes(own)) order.sort((a, b) => (b === own) - (a === own));
  const teams = config.teams.map((team) => ({ id: team.id, start: chosen[order.indexOf(team.id)] }));

  // One stronghold per elite zone, never on top of an insertion.
  const perks = shuffle(Object.keys(config.perks), rng);
  if (perks.length < zones.length) throw new Error("sites: fewer perks than elite strongholds");
  const keyed = new Set(shuffle(zones, rng).slice(0, keys));
  const elites = zones.map((zone, index) => {
    let pool = inZone(zone, clearOfStart, chosen);
    for (let clear = clearOfStart * 0.75; !pool.length && clear >= 15; clear *= 0.75) pool = inZone(zone, clear, chosen);
    if (!pool.length) throw new Error(`sites: no room for an elite squad in ${zone}`);
    const pos = pick(pool, rng);
    return { id: `elite-${zone}`, zone, pos, label: labelOf(pos) || zone, perk: perks[index], key: keyed.has(zone) };
  });

  // The Boss in one of the bunker rooms that can hold it, each room as likely as the next however
  // much floor it has (hall points carry their `room`; bare positions count as one room).
  const roomy = hall.filter((entry) => lairFits(vector(entry)));
  if (!roomy.length) throw new Error("sites: the hall has no room for the Boss squad");
  const rooms = [...new Set(roomy.map((entry) => entry.room ?? null))];
  const room = pick(rooms, rng);
  const lairPos = vector(pick(roomy.filter((entry) => (entry.room ?? null) === room), rng));
  const lair = { pos: lairPos, zone: config.lairZone, label: labelOf(lairPos) || config.lairZone };

  // One way out per team on the surface, between `clearOfShafts` and `nearShafts` from the bunker
  // doors, clear of the strongholds and `apart` from each other. The straight run home from the
  // nearest door also stays `clearRun` off every stronghold: a carrier coming up alone should not
  // have to cross an elite squad nobody cleared. Drawn one after another like the insertions; of a
  // few draws the one whose runs from the nearest door differ least is kept.
  const { clearOfShafts, nearShafts, clearOfElites, clearRun, apart } = config.extraction;
  const doors = shafts.map((shaft) => shaft.door);
  if (!doors.length) throw new Error("sites: no bunker doors to measure the ways out from");
  const nearestDoor = (pos) => doors.reduce((best, door) => !best || flat(door, pos) < flat(best, pos) ? door : best, null);
  const ground = positions.filter((pos) => zoneOf(pos) !== config.lairZone && pos.y > -2 && squadFits(pos)).map((pos) => {
    const door = nearestDoor(pos);
    return { pos, run: flat(door, pos), door };
  }).filter(({ pos, door }) => elites.every((elite) => flat(elite.pos, pos) >= clearOfElites && offSegment(elite.pos, door, pos) >= clearRun));
  let exits = null;
  for (let scale = 1; !exits && scale > 0.5; scale *= 0.85) {
    const pool = ground.filter((entry) => entry.run >= clearOfShafts && entry.run <= nearShafts / scale);
    let best = null, spread = Infinity;
    for (let attempt = 0; attempt < 24 && spread > 25; attempt++) {
      const chosen = [];
      while (chosen.length < teams.length) {
        const open = pool.filter((entry) => chosen.every((other) => flat(other.pos, entry.pos) >= apart * scale));
        if (!open.length) break;
        chosen.push(pick(open, rng));
      }
      if (chosen.length < teams.length) continue;
      const runs = chosen.map((entry) => entry.run), gap = Math.max(...runs) - Math.min(...runs);
      if (gap < spread) { best = chosen; spread = gap; }
    }
    exits = best;
  }
  if (!exits) throw new Error("sites: the surface cannot fit a way out per team");
  const extractions = teams.map((team, index) => {
    const pos = exits[index].pos, place = labelOf(pos);
    return { id: `exit-${team.id}`, team: team.id, label: place ? `本队撤离点 · ${place}` : "本队撤离点", short: "撤", pos };
  });

  return { teams, elites, lair, gates: gates.map((gate) => ({ ...gate })), shafts: shafts.map((shaft) => ({ ...shaft })), extractions };
}
