// The four bunker stair shafts on the real map: each one has to lead from its door to the hall
// floor, with nothing drawn across the way that a body walks through, and a shut gate has to stop
// sight as well as feet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { addCampusOriginalSolids, attachBakedNav, createCampusFloorQuery, createCampusRaidPoints } from "../src/world/campus-level.js";

const asset = (name) => readFileSync(new URL("../public/campus/" + name, import.meta.url));
const text = asset("map.json").toString();
const map = JSON.parse(text), nav = asset("nav.bin");
attachBakedNav(map, text, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength));
addCampusOriginalSolids(map);
const physics = createCampusPhysics({}, map, JSON.parse(asset("ballistic.json")));
physics.build();
const { gates, hall, playerStarts } = createCampusRaidPoints(createCampusFloorQuery(map, map.bounds));

const length = (path) => path.reduce((sum, point, index) => sum + (index ? point.distanceTo(path[index - 1]) : 0), 0);
// The route as points half a metre apart, at chest height.
function chestLine(path) {
  const out = [];
  for (let index = 1; index < path.length; index++) {
    const a = path[index - 1], b = path[index], steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.5));
    for (let step = index === 1 ? 0 : 1; step <= steps; step++) out.push(new Vector3().lerpVectors(a, b, step / steps).setY(a.y + (b.y - a.y) * (step / steps) + 1.2));
  }
  return out;
}
const hallEntry = (gate) => hall.map((point) => point.pos).reduce((best, pos) => (!best || pos.distanceTo(gate.pos) < best.distanceTo(gate.pos) ? pos : best), null);

test("the raid points give four bunker doors, a hall floor and surface-only insertions", () => {
  assert.equal(gates.length, 4);
  assert.ok(hall.length > 150, `hall points ${hall.length}`);
  assert.ok(hall.every((point) => point.pos.y < -12));
  assert.ok(playerStarts.every((start) => start.pos.y > -1), "no insertion below ground");
});

for (const gate of gates) {
  test(`${gate.id}: the door leads down to the hall, and nothing drawn blocks the way`, () => {
    const path = physics.nav.findPath(gate.pos, hallEntry(gate));
    assert.ok(path?.length, "no path from the door to the hall");
    const walked = length([gate.pos, ...path]);
    assert.ok(walked < 90, `the way down is ${walked.toFixed(1)} m: the shaft is closed off and the path goes around`);
    assert.ok(path.at(-1).y < -12, "the path ends on the hall floor");
    const line = chestLine([gate.pos, ...path]);
    for (let index = 1; index < line.length; index++) {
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
    const outside = line[0], inside = line.find((point) => Math.sign(side(point)) !== Math.sign(side(outside)) && Math.abs(side(point)) > 1.2);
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
