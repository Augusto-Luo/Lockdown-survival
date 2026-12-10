// Where one match happens: an insertion point per team, the elite strongholds on the surface, the
// Boss lair in the hall and each team's own way out down there. Pure selection over positions
// handed in, so the same picker serves the game, the headless arena and the tests.
import { BOUNTY } from "./bounty-config.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// `count` starts as far from each other as the map allows: any set whose closest pair is at least
// `spread` apart is fair game, otherwise the widest sets there are.
export function spreadStarts(starts, count, spread, rng) {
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
  const wide = sets.filter((set) => set.closest >= spread);
  const pool = wide.length ? wide : sets.slice(0, Math.max(1, Math.ceil(sets.length * 0.05)));
  return shuffle(pick(pool, rng).chosen, rng);
}

// True when `pos` and a ring of points around it all pass `safe`: room for a squad to stand in any
// formation, not just a single body.
export function clearDisc(safe, pos, radius = 2.6, samples = 8) {
  if (!safe(pos)) return false;
  for (let i = 0; i < samples; i++) {
    const angle = (i / samples) * Math.PI * 2;
    const point = typeof pos.clone === "function" ? pos.clone() : { ...pos };
    point.x = pos.x + Math.cos(angle) * radius;
    point.z = pos.z + Math.sin(angle) * radius;
    if (!safe(point)) return false;
  }
  return true;
}

// starts: [{ id, label, pos, ... }]. candidates: surface positions a squad can stand on ({ pos } or
// a bare vector). hall: positions on the stadium floor. gates: [{ id, label, pos }], passed through.
// zoneOf(pos) -> zone code, labelOf(pos) -> place name. squadFits(pos) -> room for an elite squad,
// lairFits(pos) -> room for the Boss squad.
export function chooseMatchSites({ starts, candidates, hall, gates, zoneOf, labelOf = () => "", lairFits = () => true, squadFits = lairFits, rng, config = BOUNTY }) {
  const surface = starts.filter((start) => zoneOf(start.pos) !== config.lairZone);
  const chosen = spreadStarts(surface, config.teams.length, config.teamStartDistance, rng);
  if (chosen.length < config.teams.length) throw new Error("sites: not enough insertion points");
  const teams = config.teams.map((team, index) => ({ id: team.id, start: chosen[index] }));
  const vector = (entry) => entry.pos || entry;

  // One stronghold per elite zone, never on top of an insertion.
  const positions = candidates.map(vector);
  const { zones, keys, clearOfStart } = config.elites;
  const inZone = (zone, clear) => positions.filter((pos) => zoneOf(pos) === zone && squadFits(pos) &&
    chosen.every((start) => flat(start.pos, pos) >= clear));
  const perks = shuffle(Object.keys(config.perks), rng);
  if (perks.length < zones.length) throw new Error("sites: fewer perks than elite strongholds");
  const keyed = new Set(shuffle(zones, rng).slice(0, keys));
  const elites = zones.map((zone, index) => {
    let pool = inZone(zone, clearOfStart);
    for (let clear = clearOfStart * 0.75; !pool.length && clear >= 15; clear *= 0.75) pool = inZone(zone, clear);
    if (!pool.length) throw new Error(`sites: no room for an elite squad in ${zone}`);
    const pos = pick(pool, rng);
    return { id: `elite-${zone}`, zone, pos, label: labelOf(pos) || zone, perk: perks[index], key: keyed.has(zone) };
  });

  // The hall: the Boss, then one way out per team, apart from the Boss and from each other.
  const floor = hall.map(vector);
  const roomy = floor.filter(lairFits);
  if (!roomy.length) throw new Error("sites: the hall has no room for the Boss squad");
  const lairPos = pick(roomy, rng);
  const lair = { pos: lairPos, zone: config.lairZone, label: labelOf(lairPos) || config.lairZone };
  const { clearOfLair, apart } = config.extraction;
  let exits = [];
  for (let scale = 1; exits.length < teams.length && scale > 0.3; scale *= 0.8) {
    exits = [];
    for (const pos of shuffle(floor, rng)) {
      if (flat(pos, lairPos) < clearOfLair * scale || exits.some((other) => flat(other, pos) < apart * scale)) continue;
      exits.push(pos);
      if (exits.length === teams.length) break;
    }
  }
  if (exits.length < teams.length) throw new Error("sites: the hall cannot fit a way out per team");
  const extractions = teams.map((team, index) => ({ id: `exit-${team.id}`, team: team.id, label: "本队撤离点", short: "撤", pos: exits[index] }));

  return { teams, elites, lair, gates: gates.map((gate) => ({ ...gate })), extractions };
}
