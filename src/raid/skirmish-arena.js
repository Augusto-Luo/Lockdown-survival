// 3v3 对抗: one arena as the world knows it. The numbers that can be written down are in
// src/match/skirmish-config.js; everything that depends on what is standing in the map (where a
// squad of three fits, what the nav mesh joins up) is read off the level here, at match start, so
// a rebuilt interior needs no change in this file.
//
//   arena = {
//     id, name, code,
//     ring          [{ x, z }] the limit as the map draws it (the tower's fence, the gallery's walls)
//     fence         the same ring when a fence stands on it (tower), else null (walls do it)
//     contains(pos) true inside the arena: bots are never sent, routed or left anywhere else
//     allows(from, to) where the arena has one-way curtains (the gallery): `to` is inside and can be walked to
//     centre        a walkable spot in the middle
//     spawns        [{ pos, yaw }, { pos, yaw }, ...] the two squads' starts first; the tower court
//                   and the station go on with every other place somebody can come back at. With `side`
//                   (the gallery) a place belongs to that squad, 0 or 1, and to nobody else
//     points        walkable spots the bots sweep when they have lost the other squad
//     box           where a spectator's free camera may be
//     shut          openings closed for the match: [{ a, b, minY, maxY }] (the station's gates, the gallery's doors)
//     air, curtains, screens, guides   the gallery's: walls of air over a drop, its one-way curtains ({ ..., out,
//                   side }), the same light where nobody passes, and what shows the way out of the rooms (src/raid/gallery-shell.js draws them)
//   }
import { Vector3 } from "../vendor/three-r180.js";
import {
  GALLERY_AIR, GALLERY_CURTAINS, GALLERY_ENDS, GALLERY_FLOOR, GALLERY_GATES, GALLERY_POINTS, GALLERY_RING, GALLERY_SCREENS, galleryEnd, galleryLetsThrough, withinGallery,
} from "../world/gallery-rooms.js";
import { STATION_ARMS, STATION_FLOOR, STATION_GATES, fromFrame, stationRoomAt, toFrame, withinStation } from "../world/station-rooms.js";
import { behindGates } from "../match/gates.js";
import { SKIRMISH, arenaDef } from "../match/skirmish-config.js";
import { isSafeGroundPoint, placeSquad } from "./spawning.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const vec = (node) => new Vector3(node.x, node.y, node.z);

// Even-odd, on { x, z } corners (the same test the play boundary uses).
export function insideRing(ring, x, z) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// Metres from a point inside a convex ring to its nearest edge.
export function edgeDistance(ring, x, z) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    best = Math.min(best, Math.abs((x - a.x) * dz - (z - a.z) * dx) / length);
  }
  return best;
}

// Facing `to` from `from`, as the player's own yaw counts it (0 looks down -z).
const facing = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
// Which way a squad put down at `from` looks: along the first metres of the walk to the other
// end, turned towards open floor when that way is a wall (a spot beside a partition or a pillar).
function outlook(physics, from, to) {
  const path = physics.nav.findPath?.(from, to) || [];
  const want = facing(from, path.find((point) => flat(point, from) >= 6) || to);
  const eye = new Vector3(from.x, from.y + 1.5, from.z), dir = new Vector3();
  let best = want, score = -Infinity;
  for (let i = 0; i < 16; i++) {
    const yaw = want + i * Math.PI / 8;
    dir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const open = Math.min(physics.raycast(eye, dir, 14)?.dist ?? 14, 14);
    const value = open + 5 * Math.cos(yaw - want);
    if (value > score) { score = value; best = yaw; }
  }
  return best;
}

// A squad can be put down here: the formation fits however it is turned, and three spots of the
// insertion ring (src/enemies/hunt-deployment.js: 2-4 m out, 2.4 m apart) are there to stand on.
function squadFits(physics, pos) {
  for (let turn = 0; turn < 6; turn++) {
    let calls = 0;
    const rng = () => (calls++ === 0 ? 0 : turn / 6);
    if (placeSquad([{ pos }], pos, rng, physics, { size: 3, minPlayerDistance: 0 }).length !== 3) return false;
  }
  let ring = 0;
  const taken = [];
  for (let sector = 0; sector < 16 && ring < 3; sector++) {
    const yaw = sector * Math.PI / 8;
    const raw = new Vector3(pos.x + 3 * Math.cos(yaw), pos.y, pos.z + 3 * Math.sin(yaw));
    const spot = physics.nav.nearestPoint(raw, 1.2);
    if (!spot || Math.abs(spot.y - pos.y) > 0.5 || !isSafeGroundPoint(physics, spot) || !physics.nav.canReach(pos, spot)) continue;
    if (taken.some((other) => other.distanceTo(spot) < 2.4)) continue;
    taken.push(spot);
    ring++;
  }
  return ring >= 3;
}

// Two ends for the two squads out of two lists of candidates, each best first: joined on foot, as
// far apart as the arena allows (the walk is never shorter than the straight line, which is what
// is measured: a path search per pair would hold the deployment up), out of each other's sight
// where that can be had.
function pairSpawns(physics, first, second, apart) {
  const eye = (pos) => new Vector3(pos.x, pos.y + 1.6, pos.z);
  let best = null, score = -Infinity;
  for (const a of first.slice(0, 8)) {
    for (const b of second.slice(0, 8)) {
      if (!physics.nav.canReach(a.pos, b.pos)) continue;
      const gap = flat(a.pos, b.pos);
      const hidden = !physics.lineOfSight(eye(a.pos), eye(b.pos));
      const value = Math.min(gap, apart * 2) + (hidden ? apart : 0) - a.cost - b.cost + (gap >= apart ? 1000 : 0);
      if (value > score) { score = value; best = [a.pos, b.pos]; }
    }
  }
  return best;
}

// One candidate per `cell` metres out of `nodes`, cheapest `cost(node)` first, each a place a squad fits.
function candidates(physics, nodes, cost, { cell = 2, limit = 8, anchor = null } = {}) {
  const seen = new Set(), out = [];
  for (const node of [...nodes].sort((a, b) => cost(a) - cost(b))) {
    const key = `${Math.round(node.x / cell)},${Math.round(node.z / cell)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const pos = vec(node);
    if (anchor && !physics.nav.canReach(anchor, pos)) continue;
    if (!isSafeGroundPoint(physics, pos) || !squadFits(physics, pos)) continue;
    out.push({ pos, cost: cost(node) });
    if (out.length >= limit) break;
  }
  return out;
}

// Spots the bots walk to when nobody is in sight: the middle first, then towards each corner.
function sweepPoints(physics, centre, corners, contains) {
  const points = [centre.clone()];
  for (const corner of corners) {
    for (const share of [0.55, 0.3]) {
      const raw = new Vector3(centre.x + (corner.x - centre.x) * share, centre.y, centre.z + (corner.z - centre.z) * share);
      const spot = physics.nav.nearestPoint(raw, 6) || physics.nav.nearestPoint({ x: raw.x, z: raw.z, y: NaN }, 6);
      if (!spot || !contains(spot) || !physics.nav.canReach(centre, spot) || points.some((other) => other.distanceTo(spot) < 8)) continue;
      points.push(spot);
      break;
    }
  }
  return points;
}

// The largest set of joined-up nodes among `nodes` (after the arena's nav fence is up).
function mainComponent(nodes) {
  const count = new Map();
  for (const node of nodes) count.set(node.component, (count.get(node.component) || 0) + 1);
  let best = -1, most = 0;
  for (const [component, size] of count) if (component >= 0 && size > most) { best = component; most = size; }
  return nodes.filter((node) => node.component === best);
}

// The gallery: the corridor between two buildings, a one-way curtain at either mouth, and behind each the
// room a squad starts in and comes back to (src/world/gallery-rooms.js). Which squad has which end is drawn
// from the match's stream.
function galleryArena(def, physics, rng) {
  const nav = physics.nav;
  const contains = (pos) => withinGallery(pos.x, pos.y, pos.z);
  nav.setFence(contains, galleryLetsThrough);
  const floor = mainComponent(nav.nodes.filter((node) => !node.out && Math.abs(node.y - GALLERY_FLOOR) < 0.3));
  if (!floor.length) throw new Error("skirmish: the gallery has no walkable floor");
  const at = ([x, z], nodes) => vec(nodes.reduce((best, node) => (Math.hypot(node.x - x, node.z - z) < Math.hypot(best.x - x, best.z - z) ? node : best)));
  const corridor = floor.filter((node) => galleryEnd(node.x, node.z) < 0);
  const points = GALLERY_POINTS.map((spot) => at(spot, corridor)), [centre] = points;
  const west = rng() < 0.5 ? 0 : 1; // the squad (0 or 1) that has the west end
  const ends = GALLERY_ENDS.map((end, index) => {
    const own = floor.filter((node) => galleryEnd(node.x, node.z) === index), side = index ? 1 - west : west;
    const [a, b] = [GALLERY_CURTAINS[index].a, GALLERY_CURTAINS[index].b], { out } = GALLERY_CURTAINS[index];
    // a step into the corridor, where the walk out of here ends
    const mouth = at([(a[0] + b[0]) / 2 + out[0] * 1.5, (a[1] + b[1]) / 2 + out[1] * 1.5], corridor);
    return end.places.map(([x, z]) => {
      const [site] = candidates(physics, own, (node) => Math.hypot(node.x - x, node.z - z), { cell: 1, limit: 1, anchor: centre });
      if (!site) throw new Error(`skirmish: no room for a squad in the gallery's ${end.id} room`);
      return { pos: site.pos, yaw: outlook(physics, site.pos, mouth), side, way: [site.pos, ...(nav.findPath(site.pos, mouth) || [])] };
    });
  });
  // the two squads' starts first, then each end's other place
  const spawns = [0, 1].flatMap((n) => [ends[west][n], ends[1 - west][n]]);
  const xs = GALLERY_RING.map((corner) => corner.x), zs = GALLERY_RING.map((corner) => corner.z);
  return {
    // the bunker is never on screen; the campus is, through the ribbon windows and off the terrace
    ...def, ring: GALLERY_RING, fence: null, cull: "hall", contains, centre, spawns, points,
    allows: (from, to) => contains(to) && galleryLetsThrough(from, to),
    shut: GALLERY_GATES, air: GALLERY_AIR,
    curtains: GALLERY_CURTAINS.map((curtain, index) => ({ ...curtain, side: index ? 1 - west : west })),
    screens: GALLERY_SCREENS.map((screen) => ({ ...screen, side: screen.end ? 1 - west : west })),
    // what shows the way out of each room: along the floor from every start, and arrows on the wall
    guides: { floor: spawns.map(({ way }) => way), walls: GALLERY_ENDS.flatMap(({ arrows, facing }) => arrows.map(([from, to]) => ({ from, to, facing }))) },
    box: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY: GALLERY_FLOOR + 0.4, maxY: GALLERY_FLOOR + 4 },
  };
}

// Places a squad can be put down on one floor, spread over it: the roomy spots first (a scaffold
// run is too narrow for three), each `apart` metres or more from the others, joined to `anchor`.
// Farthest first, so the same floor gives the same places on every page.
function floorSites(physics, nodes, { limit, apart, anchor, roomy }) {
  const cell = 3, reach = 3.5, bins = new Map(), binOf = (x, z) => `${Math.floor(x / reach)},${Math.floor(z / reach)}`;
  for (const node of nodes) {
    const key = binOf(node.x, node.z);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(node);
  }
  const room = (node) => {
    let count = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const other of bins.get(binOf(node.x + dx * reach, node.z + dz * reach)) || [])
        if (Math.abs(other.y - node.y) < 0.45 && Math.hypot(other.x - node.x, other.z - node.z) <= reach) count++;
    return count;
  };
  // one node a cell, the one with the most floor around it
  const cells = new Map();
  for (const node of nodes) {
    const key = `${Math.round(node.x / cell)},${Math.round(node.z / cell)},${Math.round(node.y)}`;
    const space = room(node);
    if (space < roomy) continue;
    const held = cells.get(key);
    if (!held || space > held.space) cells.set(key, { node, space });
  }
  const open = [...cells.values()].map((entry) => ({ ...entry, far: flat(entry.node, anchor) }));
  const sites = [];
  for (let tries = 0; open.length && sites.length < limit && tries < 48; tries++) {
    let pick = 0;
    for (let i = 1; i < open.length; i++) if (open[i].far > open[pick].far) pick = i;
    const [{ node, far }] = open.splice(pick, 1);
    if (sites.length && far < apart) break;
    const pos = vec(node);
    if (!physics.nav.canReach(anchor, pos) || !isSafeGroundPoint(physics, pos) || !squadFits(physics, pos)) continue;
    sites.push(pos);
    for (const entry of open) entry.far = Math.min(entry.far, flat(entry.node, pos));
  }
  return sites;
}

// The two squads' starts out of the floors' sites: each squad's floor is drawn, then two places
// `apart` metres or more from each other and joined on foot, out of each other's sight where that
// can be had. A floor with nothing to offer (or nothing far enough from the other squad) gives way
// to the best two places the arena has.
function drawStarts(physics, floors, rng, apart) {
  const stocked = floors.filter((floor) => floor.sites.length);
  if (!stocked.length) return null;
  const draw = () => stocked[Math.min(stocked.length - 1, Math.floor(rng() * stocked.length))];
  const first = draw(), second = draw(), eye = (pos) => new Vector3(pos.x, pos.y + 1.6, pos.z);
  const far = [], hidden = [];
  for (const a of first.sites) for (const b of second.sites) {
    if (a === b || flat(a, b) < apart || !physics.nav.canReach(a, b)) continue;
    far.push([a, b]);
    if (!physics.lineOfSight(eye(a), eye(b))) hidden.push([a, b]);
  }
  const from = hidden.length ? hidden : far;
  if (from.length) return from[Math.min(from.length - 1, Math.floor(rng() * from.length))];
  const all = stocked.flatMap((floor) => floor.sites).map((pos) => ({ pos, cost: 0 }));
  return pairSpawns(physics, all, all, apart);
}

function towerArena(def, physics, gates, rng) {
  const tune = SKIRMISH.spawn, nav = physics.nav;
  const ring = def.ring.map(([x, z]) => ({ x, z }));
  const contains = (pos) => insideRing(ring, pos.x, pos.z) && !behindGates(gates, pos);
  nav.setFence(contains);
  const middle = { x: ring.reduce((sum, corner) => sum + corner.x, 0) / ring.length, z: ring.reduce((sum, corner) => sum + corner.z, 0) / ring.length };
  const level = (floor) => (node) => !node.out && node.y > floor.y[0] && node.y < floor.y[1] && edgeDistance(ring, node.x, node.z) >= tune.edge;
  // Street level, clear of the fence: the court's own ground, not a deck or a gangway.
  const [street, ...above] = def.floors;
  const ground = mainComponent(nav.nodes.filter(level(street)));
  if (!ground.length) throw new Error("skirmish: the tower arena has no walkable ground");
  const centre = vec(ground.reduce((best, node) => (flat(node, middle) < flat(best, middle) ? node : best)));
  // Every floor's places: the street's, and whatever of the decks is joined to it by a stair.
  const floors = [{ ...street, nodes: ground }, ...above.map((floor) => ({ ...floor, nodes: nav.nodes.filter(level(floor)) }))]
    .map((floor) => ({ id: floor.id, sites: floorSites(physics, floor.nodes, { limit: floor.sites, apart: floor.apart, anchor: centre, roomy: tune.roomy }) }));
  const pair = drawStarts(physics, floors, rng, tune.apart);
  if (!pair) throw new Error("skirmish: no two squad spawns in the tower arena");
  // The two starts first (a squad's own end), then every other place somebody can come back at.
  const floorOf = (pos) => floors.find((floor) => floor.sites.includes(pos))?.id || street.id;
  const rest = floors.flatMap((floor) => floor.sites).filter((pos) => !pair.includes(pos));
  const xs = ring.map((corner) => corner.x), zs = ring.map((corner) => corner.z);
  return {
    // every gate is shut and the arena is all above them: the hall is never on screen
    ...def, ring, fence: ring, cull: "hall", contains, centre,
    spawns: [
      ...pair.map((pos, index) => ({ pos, yaw: outlook(physics, pos, pair[1 - index]), floor: floorOf(pos) })),
      ...rest.map((pos) => ({ pos, yaw: outlook(physics, pos, centre), floor: floorOf(pos) })),
    ],
    points: sweepPoints(physics, centre, ring, contains),
    box: { minX: Math.min(...xs) - 6, maxX: Math.max(...xs) + 6, minZ: Math.min(...zs) - 6, maxZ: Math.max(...zs) + 6, minY: -2, maxY: 42 },
  };
}

// The research station: all of its inside, down to the shutters at the foot of the three stairs. Each
// squad starts at the far end of an arm, the pair drawn from the match's stream, and the third arm's
// end is one more place to come back at.
function stationArena(def, physics, rng) {
  const tune = SKIRMISH.spawn, nav = physics.nav;
  const contains = (pos) => withinStation(pos.x, pos.y + 0.3, pos.z, 0.15);
  nav.setFence(contains);
  const floor = mainComponent(nav.nodes.filter((node) => !node.out && Math.abs(node.y - STATION_FLOOR) < 0.3));
  if (!floor.length) throw new Error("skirmish: the station has no walkable floor");
  const [axis] = STATION_ARMS.map(({ at }) => ({ x: at[0], z: at[1] }));
  const centre = vec(floor.reduce((best, node) => (flat(node, axis) < flat(best, axis) ? node : best)));
  const ends = STATION_ARMS.map((arm) => {
    const far = (node) => arm.x[1] - toFrame(arm, node.x, node.z)[0];
    const own = floor.filter((node) => stationRoomAt(node.x, node.y + 0.3, node.z)?.room === arm && far(node) > 1.5 && far(node) < tune.band);
    const [site] = candidates(physics, own, (node) => far(node) + Math.abs(toFrame(arm, node.x, node.z)[1]) * 0.35, { anchor: centre, limit: 1 });
    if (!site) throw new Error(`skirmish: no room for a squad at the end of the station's ${arm.zone} arm`);
    return site.pos;
  });
  // one arm's end each, and the one that is left
  const first = Math.min(2, Math.floor(rng() * 3)), second = (first + 1 + Math.min(1, Math.floor(rng() * 2))) % 3;
  const order = [first, second, 3 - first - second].map((index) => ends[index]);
  // Where the bots look for the other squad: the hub, then up and down every arm on either side of its stair.
  const points = [centre.clone()];
  for (const u of [34, 14, 24]) for (const arm of STATION_ARMS) {
    const [x, z] = fromFrame(arm, u, u === 14 ? 3.8 : u === 24 ? -3.6 : 0);
    const spot = nav.nearestPoint(new Vector3(x, STATION_FLOOR, z), 5);
    if (spot && contains(spot) && nav.canReach(centre, spot) && points.every((other) => other.distanceTo(spot) > 5)) points.push(spot);
  }
  const ring = [];
  for (const arm of [...STATION_ARMS].sort((a, b) => Math.atan2(a.along[1], a.along[0]) - Math.atan2(b.along[1], b.along[0])))
    for (const [u, v] of [[8.6, arm.z[0]], [arm.x[1], arm.z[0]], [arm.x[1], arm.z[1]], [8.6, arm.z[1]]]) {
      const [x, z] = fromFrame(arm, u, v);
      ring.push({ x, z });
    }
  const xs = ring.map((corner) => corner.x), zs = ring.map((corner) => corner.z);
  return {
    // nothing of the outside is ever on screen but what the hub's three windows show
    ...def, ring, fence: null, cull: "station", contains, centre, shut: STATION_GATES,
    spawns: order.map((pos, index) => ({ pos, yaw: outlook(physics, pos, index ? order[0] : order[1]) })),
    points,
    box: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), minY: STATION_FLOOR + 0.4, maxY: STATION_FLOOR + 4 },
  };
}

// What closes an arena that stands inside the map: shutters in its doors, air walls where there is a drop,
// curtains that can be left by and not come back through, screens that only hide what is behind them (src/world/campus-physics.js addPane).
const closed = new WeakMap(); // physics -> its panes
function close(physics, { shut = [], air = [], curtains = [], screens = [] }) {
  closed.set(physics, [
    ...shut.map(({ a, b, minY, maxY }) => physics.addPane({ a, b, minY: minY - 0.4, maxY: maxY + 0.2, shots: true })),
    ...air.map((wall) => physics.addPane(wall)),
    ...curtains.map(({ a, b, minY, maxY, out }) => physics.addPane({ a, b, minY, maxY, out, shots: true, surface: "curtain" })),
    ...screens.map(({ a, b, minY, maxY }) => physics.addPane({ a, b, minY, maxY, shots: true, surface: "curtain" })),
  ]);
}

// Reads the arena off the level and closes the world around it: the nav mesh stops at its limit,
// and a fenced arena also stops every moving body there (src/world/campus-physics.js setFence).
// Deterministic: every page of a networked match builds the same arena. `rng` is the match's own
// stream (the tower court draws each squad's floor and start from it, the station its arm, the gallery its end).
export function openArena(id, { physics, gates = [], rng = Math.random }) {
  const def = arenaDef(id);
  physics.nav.build?.();
  try {
    const arena = def.id === "tower" ? towerArena(def, physics, gates, rng)
      : def.id === "station" ? stationArena(def, physics, rng) : galleryArena(def, physics, rng);
    physics.setFence?.(arena.fence);
    close(physics, arena);
    return arena;
  } catch (error) {
    closeArena(physics);
    throw error;
  }
}

// Back to the whole map (a bounty match, the title).
export function closeArena(physics) {
  physics?.nav?.setFence?.(null);
  physics?.setFence?.(null);
  for (const pane of closed.get(physics) || []) physics.removePane(pane);
  closed.delete(physics);
}

// What the rules, the bots and the link are built from in a skirmish. The lair is only the name
// of the arena's middle; there are no strongholds and no ways out.
export function skirmishSites(arena, { gates = [], shafts = [] } = {}) {
  // (a page that has loaded the station and nothing else does not know where the bunker's gates are)
  const bunker = arena.pack ? { gates: [], shafts: [] } : { gates, shafts };
  return {
    lair: { pos: arena.centre.clone(), label: arena.name },
    elites: [], extractions: [], echoes: [], ...bunker, arena,
    teams: null,
  };
}
