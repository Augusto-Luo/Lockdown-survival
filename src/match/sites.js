// Where one match happens: an insertion point per team, the Mini-Boss strongholds, the strays and the
// echo posts inside the buildings, the Boss lair in the hall and each team's own way out, back up on the
// surface. Pure selection over positions handed in, so the same
// picker serves the game, the headless arena and the tests.
import { ECHO_SPOTS, INDOOR_ROOMS, STATION } from "../world/indoor-spots.js";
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

// One of `list`, each as likely as its `weight` is to theirs. One draw from `rng`, as pick() takes.
export function pickWeighted(list, rng, weight) {
  let at = rng() * list.reduce((sum, entry) => sum + weight(entry), 0);
  return list.find((entry) => (at -= weight(entry)) < 0) || list[list.length - 1];
}
// How often a room gets a Mini-Boss next to the others: the research station's more.
export const roomWeight = (room, config = BOUNTY) => (room.building === STATION ? config.elites.station : 1);

// `count` of `pool` ({ pos }), every pair `apart` metres or more from each other, drawn one after
// another; fewer when there is no room for more.
function drawApart(pool, count, apart, rng, weight = () => 1) {
  const chosen = [];
  while (chosen.length < count) {
    const open = pool.filter((entry) => chosen.every((other) => other !== entry && flat(other.pos, entry.pos) >= apart));
    if (!open.length) break;
    chosen.push(pickWeighted(open, rng, weight));
  }
  return chosen;
}

// starts: [{ id, label, pos, ... }]. candidates: surface positions a squad can stand on ({ pos } or
// a bare vector). rooms, spots: what the insides of the buildings offer a Mini-Boss squad and an echo
// post ([{ pos }], a post's with `building`, `body`, `at` and `out`: src/world/indoor-spots.js). hall: positions on the bunker floor ({ pos, room } or
// a bare vector). gates: [{ id, label, pos }] and shafts: [{ id, door, inside }] (every way out of the
// bunker), passed through.
// zoneOf(pos) -> zone code, labelOf(pos) -> place name. squadFits(pos) -> room for an elite squad,
// lairFits(pos) -> room for the Boss squad. own: the team whose recent insertions are `recent`
// (positions); it is put down somewhere else this time.
export function chooseMatchSites({ starts, candidates, rooms = INDOOR_ROOMS, spots = ECHO_SPOTS, hall, gates, shafts = [], zoneOf, labelOf = () => "", lairFits = () => true, squadFits = lairFits, rng, config = BOUNTY, own = null, recent = [] }) {
  const surface = starts.filter((start) => zoneOf(start.pos) !== config.lairZone);
  const vector = (entry) => entry.pos || entry;
  const positions = candidates.map(vector);
  const { zones, streets, opening, clearOfStart, apart: between } = config.elites;
  const clearOf = (list, pos, metres) => list.every((other) => flat(other.pos, pos) >= metres);
  const ground = new Map(zones.map((zone) => [zone, positions.filter((pos) => zoneOf(pos) === zone && squadFits(pos)).map((pos) => ({ pos }))]));
  // Insertions that leave the opening squads rooms `clearOfStart` away from both teams and `between`
  // from each other: draw again before settling for less.
  let chosen = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    chosen = spreadStarts(surface, config.teams.length, config.teamStartDistance, rng, { avoid: own ? recent : [] });
    const free = rooms.filter((room) => clearOf(chosen, room.pos, clearOfStart));
    if (chosen.length < config.teams.length || free.some((room) => free.some((other) => flat(room.pos, other.pos) >= between))) break;
  }
  if (chosen.length < config.teams.length) throw new Error("sites: not enough insertion points");
  const order = config.teams.map((team) => team.id);
  if (own && order.includes(own)) order.sort((a, b) => (b === own) - (a === own));
  const teams = config.teams.map((team) => ({ id: team.id, start: chosen[order.indexOf(team.id)] }));

  // The Mini-Bosses that are there from the start, one of them now and then out in the open.
  const titles = shuffle(config.elites.titles, rng);
  if (titles.length < opening) throw new Error("sites: fewer Mini-Boss titles than strongholds");
  const street = rng() < streets ? pick(zones, rng) : null;
  let held = [];
  for (let scale = 1; held.length < opening && scale > 0.2; scale *= 0.8) {
    const clear = (list) => list.filter((entry) => clearOf(chosen, entry.pos, clearOfStart * scale));
    const outside = street ? clear(ground.get(street)) : [];
    const first = outside.length ? [pick(outside, rng)] : [];
    const inside = clear(rooms).filter((room) => clearOf(first, room.pos, between * scale));
    held = [...first, ...drawApart(inside, opening - first.length, between * scale, rng, (room) => roomWeight(room, config))];
  }
  if (held.length < opening) throw new Error("sites: no room for the elite squads");
  const site = (pos, index) => ({ id: `elite-${index + 1}`, zone: zoneOf(pos), pos, label: labelOf(pos) || zoneOf(pos) || "", title: titles[index].id });
  const elites = shuffle(held, rng).map(({ pos }, index) => site(pos, index));

  // The Boss in one of the bunker rooms that can hold it, each room as likely as the next however
  // much floor it has (hall points carry their `room`; bare positions count as one room).
  const roomy = hall.filter((entry) => lairFits(vector(entry)));
  if (!roomy.length) throw new Error("sites: the hall has no room for the Boss squad");
  const lairs = [...new Set(roomy.map((entry) => entry.room ?? null))], lairRoom = pick(lairs, rng);
  const lairPos = pick(roomy.filter((entry) => (entry.room ?? null) === lairRoom).map(vector), rng);
  // `spots`: everywhere in the bunker the Boss can stand, for when it moves (bounty-rules.js).
  const lair = { pos: lairPos, zone: config.lairZone, label: labelOf(lairPos) || config.lairZone, spots: roomy.map(vector) };

  // One way out per team on the surface, between `clearOfShafts` and `nearShafts` from the bunker
  // doors, clear of the strongholds and `apart` from each other. The straight run home from the
  // nearest door also stays `clearRun` off every stronghold: a carrier coming up alone should not
  // have to cross an elite squad nobody cleared. Drawn one after another like the insertions; of a
  // few draws the one whose runs from the nearest door differ least is kept.
  const { clearOfShafts, nearShafts, clearOfElites, clearRun, apart } = config.extraction;
  const doors = shafts.map((shaft) => shaft.door);
  if (!doors.length) throw new Error("sites: no bunker doors to measure the ways out from");
  const nearestDoor = (pos) => doors.reduce((best, door) => !best || flat(door, pos) < flat(best, pos) ? door : best, null);
  const open = positions.filter((pos) => zoneOf(pos) !== config.lairZone && pos.y > -2);
  const landings = open.filter(squadFits).map((pos) => {
    const door = nearestDoor(pos);
    return { pos, run: flat(door, pos), door };
  });
  let exits = null;
  for (let scale = 1; !exits && scale > 0.4; scale *= 0.85) {
    const pool = landings.filter(({ pos, door, run }) => run >= clearOfShafts && run <= nearShafts / scale &&
      elites.every((elite) => flat(elite.pos, pos) >= clearOfElites * scale && offSegment(elite.pos, door, pos) >= clearRun * scale));
    let best = null, spread = Infinity;
    for (let attempt = 0; attempt < 24 && spread > 25; attempt++) {
      const chosen = drawApart(pool, teams.length, apart * scale, rng);
      if (chosen.length < teams.length) continue;
      const runs = chosen.map((entry) => entry.run), gap = Math.max(...runs) - Math.min(...runs);
      if (gap < spread) { best = chosen; spread = gap; }
    }
    exits = best;
  }
  if (!exits) throw new Error("sites: the surface cannot fit a way out per team");
  const extractions = teams.map((team, index) => {
    return { id: `exit-${team.id}`, team: team.id, pos: exits[index].pos };
  });

  // The echo posts: one in every building, whatever else is in it, on one of its places off the
  // insertions, the strongholds and the ways out if it has one (the furthest off them otherwise). Of a
  // few draws the first with all of them `apart` is kept, or the one that comes closest to it. The
  // research station often has a second one, `apart` from its first.
  const { apart: posted, clearOfStart: offStart, clearOfElites: offElites, clearOfExits: offExits } = config.echo;
  const buildings = new Map();
  for (const spot of spots) buildings.set(spot.building, [...(buildings.get(spot.building) || []), spot]);
  const pools = [...buildings.values()].map((all) => {
    let free = [];
    for (let scale = 1; !free.length && scale > 0.1; scale *= 0.85) {
      free = all.filter(({ pos }) => clearOf(chosen, pos, offStart * scale) && clearOf(elites, pos, offElites * scale) &&
        clearOf(extractions, pos, offExits * scale));
    }
    return free.length ? free : all;
  });
  let posts = [], widest = -1;
  for (let draw = 0; draw < 24 && widest < posted; draw++) {
    const set = pools.map((pool) => pick(pool, rng));
    const gap = Math.min(...set.flatMap((post, index) => set.slice(index + 1).map((other) => flat(post.pos, other.pos))));
    if (gap > widest) { posts = set; widest = gap; }
  }
  const second = rng() < config.echo.station && spots.filter((spot) => spot.building === STATION && posts.every((post) => flat(post.pos, spot.pos) >= posted));
  if (second?.length) posts = [...posts, pick(second, rng)];
  const echoes = posts.map(({ zone, building, ...spot }, index) => ({ id: `echo-${index + 1}`, ...spot }));

  // Where a Mini-Boss may turn up later, and the title of the one that is sure to: every room clear of
  // the posts, the ways out, the run home and the strongholds held from the start. The rules pick one
  // when it is time.
  let late = null;
  for (let scale = 1; titles.length > opening && !late && scale > 0.2; scale *= 0.85) {
    const spots = rooms.filter(({ pos }) => clearOf(echoes, pos, offElites * scale) && clearOf(elites, pos, clearOfElites * scale) &&
      extractions.every((exit) => flat(exit.pos, pos) >= clearOfElites * scale && offSegment(pos, nearestDoor(exit.pos), exit.pos) >= clearRun * scale))
      .map(({ pos, building }) => ({ ...site(pos, opening), building }));
    if (spots.length >= 6) late = { title: titles[opening].id, spots };
  }

  // The strays: every room off the strongholds held from the start is a place for them. The squads
  // there from the start are `apart` from each other and well off both insertions. The last
  // Mini-Boss may turn up where one of them is.
  const { opening: squads, squads: kinds, apart: strewn, clearOfStart: offInsertion, clearOfElites: offHeld } = config.strays;
  const vacant = rooms.filter(({ pos }) => clearOf(elites, pos, offHeld)).map(({ pos }, index) => ({ index, pos }));
  const free = vacant.filter(({ pos }) => clearOf(chosen, pos, offInsertion));
  let first = [];
  for (let attempt = 0; attempt < 12 && first.length < squads; attempt++) {
    const set = drawApart(free, squads, strewn, rng);
    if (set.length > first.length) first = set;
  }
  const strays = {
    spots: vacant.map(({ pos }) => ({ pos })),
    opening: first.map(({ index }) => ({ index, squad: Math.floor(rng() * kinds.length) })),
  };

  return { teams, elites, late, lair, gates: gates.map((gate) => ({ ...gate })), shafts: shafts.map((shaft) => ({ ...shaft })), extractions,
    echoes, strays };
}
