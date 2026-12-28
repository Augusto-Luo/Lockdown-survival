// The four bunker entrances on the real map (UG01 and UG04 from the streets in the east, WG02 and WG03
// from the cliff doors on the west terrace): each one has to lead from its door to the hall floor, down
// the rope in its chute (src/world/ropes.js), with nothing drawn across the way that a body walks
// through, and a shut gate has to stop sight as well as feet. Which side of a gate a point is on is src/match/gates.js's to say.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";
import { addCampusOriginalSolids, attachBakedNav, createCampusFloorQuery, createCampusRaidPoints } from "../src/world/campus-level.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { behindGates } from "../src/match/gates.js";
import { zoneAt } from "../src/world/region-query.js";
import { hallPoint } from "../src/world/bunker-rooms.js";
import { ROPES, ROPE, ropeAt, ropeStep } from "../src/world/ropes.js";

const asset = (name) => readFileSync(new URL("../public/campus/" + name, import.meta.url));
const text = asset("map.json").toString();
const map = JSON.parse(text), nav = asset("nav.bin");
attachBakedNav(map, text, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength));
addCampusOriginalSolids(map);
const physics = createCampusPhysics({}, map, await decodeBallistic(asset("ballistic.bin")));
physics.build();
const { gates, hall, playerStarts } = createCampusRaidPoints(createCampusFloorQuery(map, map.bounds));

const length = (path) => path.reduce((sum, point, index) => sum + (index ? point.distanceTo(path[index - 1]) : 0), 0);
// The route as points half a metre apart, at chest height; null where it goes along a rope.
function chestLine(path) {
  const out = [];
  for (let index = 1; index < path.length; index++) {
    const a = path[index - 1], b = path[index];
    if (ropeStep(a, b)) { out.push(null); continue; }
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.5));
    for (let step = index === 1 ? 0 : 1; step <= steps; step++) out.push(new Vector3().lerpVectors(a, b, step / steps).setY(a.y + (b.y - a.y) * (step / steps) + 1.2));
  }
  return out;
}
// Where each shaft comes into the hall: just inside its door in the hall wall, on the gallery
// (east wall r 26.47, west wall r -25.4, at the middle of each door in s; the map side's room plan:
// the west doors are 5.4 m wide, straight across from the foot of each shaft).
const HALL_DOORS = { UG01: [40.9, 24.5], UG04: [-33.09, 24.5], WG02: [14.4, -23], WG03: [-13.6, -23] };
const hallEntry = (gate) => {
  const [x, z] = hallPoint(...HALL_DOORS[gate.id]);
  return physics.nav.nearestPoint(new Vector3(x, -13.6, z), 2);
};

test("the raid points give four bunker doors, a lair floor and surface-only insertions", () => {
  assert.deepEqual(gates.map((gate) => gate.id), ["UG01", "UG04", "WG02", "WG03"]);
  for (const gate of gates) assert.ok(hallEntry(gate)?.y < -12, `${gate.id}: the hall side of the shaft`);
  assert.ok(hall.length > 150, `hall points ${hall.length}`);
  assert.ok(hall.every((point) => point.pos.y < -12));
  assert.ok(playerStarts.every((start) => start.pos.y > -1), "no insertion below ground");
});

const STEP = [-5.688, -24];
const streetDoor = (gate) => { const n = Number(gate.id.slice(-1)) - 1; return new Vector3(-30.5 + n * STEP[0], 0.42, 10.6 + n * STEP[1] + 1.2); };
const sideOf = (door, p) => (door.b[0] - door.a[0]) * (p.z - door.a[1]) - (door.b[1] - door.a[1]) * (p.x - door.a[0]);
// Signed distance from the gate line (positive on the terminal's side) and where along the leaf
// (0 at one jamb, 1 at the other) a point falls.
function gateFrame(gate, p) {
  const { a, b } = gate.door, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const front = Math.sign(sideOf(gate.door, gate.pos));
  return { d: front * sideOf(gate.door, p) / length, t: ((p.x - a[0]) * (b[0] - a[0]) + (p.z - a[1]) * (b[1] - a[1])) / length ** 2 };
}
const behindLeaf = (gate, p) => { const { d, t } = gateFrame(gate, p); return d < -0.3 && t > -0.05 && t < 1.05; };
const behind = (p) => behindGates(gates, p);
const sealAll = () => gates.map(({ door: { a, b, minY, maxY } }) => {
  const boxes = [];
  for (let slice = 0; slice < 8; slice++) {
    const t0 = slice / 8, t1 = (slice + 1) / 8, half = 0.09;
    const x0 = a[0] + (b[0] - a[0]) * t0, x1 = a[0] + (b[0] - a[0]) * t1, z0 = a[1] + (b[1] - a[1]) * t0, z1 = a[1] + (b[1] - a[1]) * t1;
    boxes.push(physics.addBox([Math.min(x0, x1) - half, minY - 0.4, Math.min(z0, z1) - half], [Math.max(x0, x1) + half, maxY + 0.3, Math.max(z0, z1) + half], { ballistic: true }));
  }
  return boxes;
}).flat();

// a body walks `path` from `from` with every gate shut; where it stops
function walk(from, path) {
  const boxes = sealAll();
  const pos = from.clone(), velocity = new Vector3();
  let grounded = true, wp = 0;
  for (let frame = 0; frame < 60 * 20 && wp < path.length; frame++) {
    const to = path[wp].clone().sub(pos).setY(0);
    if (to.length() < 0.35) { wp++; continue; }
    to.normalize().multiplyScalar(3.5);
    velocity.set(to.x, velocity.y - 21 / 60, to.z);
    grounded = physics.moveCapsule(pos, velocity, 1 / 60, 0.32, 1.8, grounded).onGround;
  }
  for (const box of boxes) physics.removeBox(box);
  return pos;
}

for (const gate of gates.filter((entry) => entry.side === "west")) {
  test(`${gate.id}: the gate shuts the cliff door at terrace level, and the terminal is on the paving in front`, () => {
    assert.ok(gate.pos.y > -3.2 && gate.pos.y < -2, `terminal at y ${gate.pos.y.toFixed(2)}, not on the terrace`);
    assert.ok(!behind(gate.pos), "the terminal is in front of the gate");
    assert.ok(gate.behind && gate.door.minY < -2.6 && gate.door.maxY > -0.3, "the leaf fills the door, floor to lintel");
    // from the terrace, 4.5 m out from the door (the terrace is no wider in front of WG04)
    const { a, b } = gate.door, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const terrace = physics.nav.nearestPoint(new Vector3(mid[0] - gate.behind.inward[0] * 4.5, -2.8, mid[1] - gate.behind.inward[1] * 4.5), 2);
    assert.ok(terrace && terrace.y > -3.4 && !behind(terrace), "the terrace in front of the door");
    const path = physics.nav.findPath(terrace, gate.pos);
    assert.ok(path?.length && length([terrace, ...path]) < 15, "the terminal is a few steps from the terrace");
    assert.ok(path.every((point) => !behind(point) && !behindLeaf(gate, point)), "the way to the terminal never passes the gate");
    const stop = walk(terrace, path);
    assert.ok(stop.distanceTo(gate.pos) <= BOUNTY.gate.range, `a body walking up stopped at ${stop.toArray().map((n) => n.toFixed(1))}`);
  });
}

for (const gate of gates.filter((entry) => entry.side === "east")) {
  test(`${gate.id}: the gate stands on the -1 landing, and the street door and first flight are open down to it`, () => {
    assert.ok(gate.pos.y < -3.2 && gate.pos.y > BOUNTY.gate.belowY, `terminal at y ${gate.pos.y.toFixed(2)}, not on the -1 landing`);
    assert.notEqual(zoneAt(gate.pos.x, gate.pos.z, gate.pos.y)?.code, "UG", "the landing is not the stadium");
    const door = streetDoor(gate);
    assert.ok(physics.groundHeight(door.x, door.z, 1.2) > 0, "the street door is at street level");
    const path = physics.nav.findPath(door, gate.pos);
    assert.ok(path?.length, "no way from the street door down to the gate");
    assert.ok(length([door, ...path]) < 30, `the walk down is ${length([door, ...path]).toFixed(1)} m`);
    assert.ok(path.every((point) => point.y >= BOUNTY.gate.belowY), "the way to the gate never goes behind it");
    assert.ok(path.every((point) => !behindLeaf(gate, point)), "the way to the gate does not pass the gate");
    // a body walks the whole way with every gate shut
    const pos = walk(door, path);
    assert.ok(pos.distanceTo(gate.pos) < 1.5, `a body walking down stopped at ${pos.toArray().map((n) => n.toFixed(1))}`);
    assert.ok(pos.distanceTo(gate.pos) <= BOUNTY.gate.range, "and reaches the terminal");
  });
}

for (const gate of gates) {

  test(`${gate.id}: past the gate line is behind the gate, and the shut leaf leaves no gap`, () => {
    const path = physics.nav.findPath(gate.pos, hallEntry(gate));
    let crossed = false;
    for (const point of [gate.pos, ...path]) {
      const { d } = gateFrame(gate, point);
      crossed ||= behindLeaf(gate, point);
      if (d > 0.3 && !crossed) assert.ok(!behind(point), `in front of the gate at ${point.toArray().map((n) => n.toFixed(1))} counts as behind it`);
      if (crossed) assert.ok(behind(point), `behind the gate at ${point.toArray().map((n) => n.toFixed(1))} counts as in front`);
    }
    assert.ok(crossed, "the way to the hall goes through the gate");
    const { a, b, minY } = gate.door;
    const front = Math.sign(sideOf(gate.door, gate.pos));
    const normal = new Vector3(-(b[1] - a[1]), 0, b[0] - a[0]).normalize().multiplyScalar(front);
    const boxes = sealAll();
    // east: the second flight drops away behind the leaf; west: the passage runs on level
    const drop = gate.side === "east" ? 0.3 : 0, heights = gate.side === "east" ? [0.25, 1.0, 1.8, 2.8] : [0.25, 1.0, 1.8, 2.4];
    for (const t of [0.04, 0.25, 0.5, 0.75, 0.96]) {
      const on = new Vector3(a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t);
      for (const h of heights) {
        const near = on.clone().addScaledVector(normal, 1.2).setY(minY + 0.35 + h);
        const far = on.clone().addScaledVector(normal, -1.4).setY(minY + h - drop);
        assert.equal(physics.lineOfSight(near, far), false, `a gap in the shut gate at ${t} / ${h} m`);
      }
    }
    for (const box of boxes) physics.removeBox(box);
  });

  test(`${gate.id}: the door leads down to the hall, and nothing drawn blocks the way`, () => {
    const path = physics.nav.findPath(gate.pos, hallEntry(gate));
    assert.ok(path?.length, "no path from the door to the hall");
    const walked = length([gate.pos, ...path]);
    assert.ok(walked < 90, `the way down is ${walked.toFixed(1)} m: the shaft is closed off and the path goes around`);
    assert.ok(path.at(-1).y < -12, "the path ends on the hall floor");
    const line = chestLine([gate.pos, ...path]);
    assert.equal(line.filter((point) => !point).length, 1, "one way down: the rope");
    for (let index = 1; index < line.length; index++) {
      if (!line[index] || !line[index - 1]) continue;
      assert.ok(physics.lineOfSight(line[index - 1], line[index]),
        `a surface crosses the walkable route near ${line[index].toArray().map((n) => n.toFixed(1))}`);
    }
  });

  test(`${gate.id}: a shut gate stops sight and feet, and gives both back when it opens`, () => {
    const { a, b, minY, maxY } = gate.door;
    const path = physics.nav.findPath(gate.pos, hallEntry(gate));
    const line = chestLine([gate.pos, ...path]);
    // the first point of the route that is past the door line
    const side = (p) => (b[0] - a[0]) * (p.z - a[1]) - (b[1] - a[1]) * (p.x - a[0]);
    const outside = line[0], inside = line.find((point) => point && Math.sign(side(point)) !== Math.sign(side(outside)) && Math.abs(side(point)) > 1.2);
    assert.ok(inside, "the route crosses the door line");
    assert.ok(physics.lineOfSight(outside, inside) || inside.distanceTo(outside) > 6, "the open doorway is clear");
    const box = physics.addBox([Math.min(a[0], b[0]) - 0.1, minY - 0.4, Math.min(a[1], b[1]) - 0.1], [Math.max(a[0], b[0]) + 0.1, maxY + 0.3, Math.max(a[1], b[1]) + 0.1], { ballistic: true });
    const mid = new Vector3((a[0] + b[0]) / 2, minY + 1.2, (a[1] + b[1]) / 2);
    const normal = new Vector3(-(b[1] - a[1]), 0, b[0] - a[0]).normalize();
    const front = mid.clone().addScaledVector(normal, 1.5), back = mid.clone().addScaledVector(normal, -1.5);
    assert.equal(physics.lineOfSight(front, back), false, "the shut gate blocks sight");
    const pos = front.clone().setY(minY), velocity = new Vector3();
    let grounded = true;
    for (let frame = 0; frame < 90; frame++) {
      velocity.set(-normal.x * 3.5, velocity.y - 21 / 60, -normal.z * 3.5);
      grounded = physics.moveCapsule(pos, velocity, 1 / 60, 0.32, 1.8, grounded).onGround;
    }
    assert.ok(side(pos) * side(front) > 0, "the shut gate stops a body walking at it");
    physics.removeBox(box);
    assert.equal(physics.lineOfSight(front, back), true, "the open gate gives the doorway back");
  });
}

for (const rope of ROPES) {
  test(`${rope.id}: the rope can be taken at either end, and sets a body down where it can stand and walk on`, () => {
    const gate = gates.find((entry) => entry.id === rope.id);
    assert.ok(gate, "a rope belongs to an open entrance");
    for (const [end, other] of [["top", "foot"], ["foot", "top"]]) {
      const pos = new Vector3(...rope[end]);
      assert.ok(Math.abs(physics.supportHeight(pos.x, pos.z, pos.y + 0.3) - pos.y) < 0.05, `floor under the ${end}`);
      assert.ok(physics.canStand(pos, 0.32, 1.8), `room to stand at the ${end}`);
      const hold = ropeAt(pos);
      assert.equal(hold?.rope.id, rope.id);
      assert.deepEqual([hold.end, hold.to], [end, rope[other]], `F at the ${end} leads to the ${other}`);
      assert.ok(hold.distance < ROPE.range);
    }
    assert.ok(behind(new Vector3(...rope.top)) && behind(new Vector3(...rope.foot)), "both ends are behind the gate");
    assert.equal(ropeAt(gate.pos), null, "no rope from the terminal's side");
    // nobody walks down: between the two ends there is no other way than the rope's own edge
    const down = physics.nav.findPath(new Vector3(...rope.top), new Vector3(...rope.foot));
    assert.ok(down?.length && [new Vector3(...rope.top), ...down].some((point, index, all) => index && ropeStep(all[index - 1], point)), "the way down is the rope");
    const up = physics.nav.findPath(new Vector3(...rope.foot), gate.pos);
    assert.ok(up?.length && length([new Vector3(...rope.foot), ...up]) < 40, "and the way up as well");
  });
}
