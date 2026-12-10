import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Vector3 } from "../src/vendor/three-r180.js";
import { PLAYER_DIMENSIONS } from "../src/core/config.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { addCampusOriginalSolids, attachBakedNav } from "../src/world/campus-level.js";

// W1 skybridge junctions (tools/map/w1_paths.py): the V39 / V40 / V41 walkway layers fenced each
// other off, so most of these decks were islands. Each route is walked both ways with the player
// capsule, and every deck must sit in the yard's nav component.
const folder = new URL("../public/campus/", import.meta.url);
const text = fs.readFileSync(new URL("map.json", folder), "utf8");
const map = JSON.parse(text);
const nav = fs.readFileSync(new URL("nav.bin", folder));
attachBakedNav(map, text, nav.buffer.slice(nav.byteOffset, nav.byteOffset + nav.byteLength));
addCampusOriginalSolids(map);
const campus = createCampusPhysics({}, { ...map, bounds: map.bounds });

const routes = {
  "east stair -> 5m bridge -> P03 door": [
    [-53, 0.41, -32.15],
    [-53, 5, -44.34],
    [-55, 5, -44.0],
    [-56.0, 5, -44.0],
    [-57.55, 5, -44.0],
    [-58.6, 5, -44.0], // as close as a body gets: P03's wall is solid since the collision audit
  ],
  "P03-P04 bridge -> 5m platform -> 4.05 -> P01 roof": [
    [-57.55, 5, -44.0],
    [-57.55, 5, -42.0],
    [-57.55, 5, -40.5],
    [-57.55, 5, -39.4],
    [-57.55, 4.05, -32.6],
    [-57.55, 4.05, -30.5],
    [-57.55, 4.05, -29.0],
    [-59.0, 4.05, -29.0],
    [-59.9, 3.96, -29.3],
    [-60.0, 3.96, -30.6],
    [-61.5, 3.96, -31.0],
  ],
  "P01-P02 bridge to P02 door": [
    [-58.0, 4.05, -29.0],
    [-56.4, 4.05, -29.0],
  ],
  "7.2 platform -> V41 roof bridge -> V41 west stair": [
    [-66.1, 7.2, -40.1],
    [-66.1, 7.36, -41.7],
    [-68.3, 7.36, -41.7],
    [-68.3, 3.885, -32.2],
    [-66.3, 3.885, -32.2],
    [-66.3, 0.41, -42.1],
  ],
  "V41 roof bridge -> P03 roof": [
    [-66.5, 7.36, -41.7],
    [-64.3, 7.36, -41.7],
    [-63.4, 7.36, -41.7],
    [-63.2, 7.36, -43.6],
  ],
  "7.2 platform -> high diagonal -> P02-P03 bridge -> P02 roof": [
    [-65.8, 7.2, -40.4],
    [-61.5, 7.2, -38.35],
    [-57.8, 7.2, -36.55],
    [-56.6, 7.15, -35.6],
    [-53.0, 6.9, -31.9],
    [-53.0, 6.76, -29.5],
  ],
  "P02-P03 bridge -> P03 roof": [
    [-56.6, 7.15, -35.6],
    [-61.8, 7.5, -41.0],
    [-63.2, 7.36, -43.6],
  ],
  "R05 short stair (upperdeck test)": [
    [-64.25, 7.36, -41.55],
    [-68.3, 7.36, -41.75],
    [-70.05, 7.36, -41.75],
    [-75.1, 9.6, -41.75],
    [-75.1, 9.6, -45.5],
  ],
  "5m bridge -> 转接 -> P04 roof stair landing": [
    [-56.0, 5, -43.9],
    [-56.0, 5, -45.2],
    [-55.0, 4.6, -45.5],
    [-54.5, 4.36, -45.6],
  ],
};
const decks = {
  "5m platform": [-57.55, 5, -40.5],
  "4.05 low link": [-57.55, 4.05, -30.5],
  "P01 roof": [-60.5, 3.96, -30.8],
  "P02 roof": [-53, 6.76, -29.5],
  "P02-P03 bridge": [-56.6, 7.15, -35.6],
  "7.2 hub": [-66.1, 7.2, -40.1],
  "diagonal mid": [-61.5, 7.2, -38.35],
  "V41 roof bridge": [-64.7, 7.36, -41.6],
  "P03 roof": [-63, 7.36, -43.5],
  "转接": [-56, 5, -45],
  "屋顶接驳 landing": [-54.5, 4.36, -45.5],
  "P04 roof": [-53, 4.43, -42.3],
  "V41 east platform": [-53.4, 5, -45],
  "R05 deck": [-75.1, 9.6, -45.5],
  "P03-P04 bridge": [-57.55, 5, -44.3],
  "V41 west top": [-68.3, 7.36, -41.7],
};

function walk(points) {
  const pos = new Vector3(...points[0]), velocity = new Vector3();
  let grounded = true;
  for (let i = 0; i < 30; i++) {
    velocity.set(0, -5, 0);
    grounded = campus.moveCapsule(pos, velocity, 1 / 60, PLAYER_DIMENSIONS.radius, PLAYER_DIMENSIONS.height, true).onGround;
  }
  for (const target of points.slice(1)) {
    let frames = 0, best = Infinity, stalled = 0;
    while (Math.hypot(target[0] - pos.x, target[2] - pos.z) > 0.05 && frames++ < 1500) {
      const dx = target[0] - pos.x, dz = target[2] - pos.z, length = Math.hypot(dx, dz), speed = Math.min(3.5, length * 60);
      velocity.set((dx / length) * speed, velocity.y - 21 / 120, (dz / length) * speed);
      grounded = campus.moveCapsule(pos, velocity, 1 / 60, PLAYER_DIMENSIONS.radius, PLAYER_DIMENSIONS.height, grounded).onGround;
      if (!grounded) velocity.y -= 21 / 120;
      if (length < best - 0.005) { best = length; stalled = 0; } else if (++stalled > 90) break;
    }
    assert.ok(Math.hypot(target[0] - pos.x, target[2] - pos.z) <= 0.06, `stuck before ${target}, at ${pos.toArray()}`);
    assert.ok(Math.abs(pos.y - target[1]) < 0.3, `wrong floor near ${target}: ${pos.y}`);
  }
}

for (const [name, points] of Object.entries(routes))
  test(`W1 walkway: ${name} (both ways)`, () => {
    walk(points);
    walk([...points].reverse());
  });

test("every W1 deck joins the yard's nav component", () => {
  campus.build();
  const yard = new Vector3(-88, 0.4, -14);
  for (const [name, point] of Object.entries(decks))
    assert.ok(campus.nav.canReach(yard, new Vector3(...point)), `${name} is cut off from the yard`);
});

test("the 5 m platform keeps a rail where the removed stair bridge was", () => {
  assert.throws(() => walk([[-57.55, 5, -40.1], [-59.5, 5, -40.1]]), /stuck/);
});
