import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { addCampusOriginalSolids, attachBakedNav } from "../src/world/campus-level.js";
import { decodeCampusNav, encodeCampusNav, hashText } from "../src/world/campus-nav.js";

function floor(x0, x1, z0, z1, y) {
  return [x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0];
}
// two walkways joined by a ramp, a hole, and a stacked deck: several components and layers
const small = (extra) => ({
  bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
  arenaBounds: { minX: -6, maxX: 6, minZ: -6, maxZ: 6 },
  navRoutes: [],
  floorTriangles: [...floor(-6, -.5, -6, 6, 0), ...floor(.5, 6, -6, 6, 0), ...floor(-6, -.5, -6, 6, 4), ...floor(-.5, .5, -6, -2, .2)],
  colliders: [{ id: "wall", minX: 2, maxX: 2.2, minY: 0, maxY: 3, minZ: -6, maxZ: 3 }],
  ...extra,
});

test("a baked nav graph loads back into the same nodes, edges and components", () => {
  const built = createCampusPhysics({}, small());
  built.build();
  const buffer = encodeCampusNav(built.nav, "map");
  const loaded = createCampusPhysics({}, small({ navData: decodeCampusNav(buffer) }));
  loaded.build();
  const a = built.nav.stats(), b = loaded.nav.stats();
  assert.equal(a.prebuilt, false);
  assert.equal(b.prebuilt, true);
  assert.deepEqual([b.nodes, b.edges, b.components], [a.nodes, a.edges, a.components]);
  assert.ok(a.components > 1 && a.edges > 0);
  built.nav.nodes.forEach((node, i) => {
    const other = loaded.nav.nodes[i];
    assert.deepEqual([other.x, other.y, other.z, other.component, other.edges], [node.x, node.y, node.z, node.component, node.edges]);
  });
});

test("a baked nav graph for other nav parameters is ignored and the graph is built", () => {
  const built = createCampusPhysics({}, small());
  const data = decodeCampusNav(encodeCampusNav(built.nav, "map"));
  const other = createCampusPhysics({}, small({ navCell: .4, navData: data }));
  other.build();
  assert.equal(other.nav.stats().prebuilt, false);
  assert.ok(other.nav.stats().nodes > built.nav.stats().nodes);
  assert.equal(decodeCampusNav(new ArrayBuffer(16)), null);
});

test("the shipped nav.bin belongs to the shipped map.json and the runtime nav parameters", () => {
  const folder = new URL("../public/campus/", import.meta.url);
  const text = fs.readFileSync(new URL("map.json", folder), "utf8");
  const bytes = fs.readFileSync(new URL("nav.bin", folder));
  const map = JSON.parse(text);
  assert.equal(attachBakedNav(map, text, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), true);
  assert.equal(map.navData.header.mapHash, hashText(text));
  addCampusOriginalSolids(map);
  const physics = createCampusPhysics({}, { ...map, bounds: map.bounds });
  assert.equal(map.navData.header.signature, physics.nav.signature, "nav parameters changed: run node scripts/bake-nav.mjs");
  physics.build();
  assert.equal(physics.nav.stats().prebuilt, true);
  assert.equal(physics.nav.stats().nodes, map.navData.header.nodes);
});
