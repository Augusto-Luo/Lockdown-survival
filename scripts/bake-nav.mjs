// Bake the campus nav graph offline: public/campus/nav.bin holds exactly what
// createCampusNav().build() makes at boot for the shipped map.json, so the game
// loads it instead of spending ~30 s building it. Run after every map export:
//
//   node scripts/bake-nav.mjs
//
// The graph is tied to the map.json text (hash) and to the nav parameters
// (signature); a mismatch at boot falls back to the normal build.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { addCampusOriginalSolids, CAMPUS_ARENA } from "../src/world/campus-level.js";
import { decodeCampusNav, encodeCampusNav, hashText } from "../src/world/campus-nav.js";

// LOCKDOWN_RUNTIME_DIR (absolute, or relative to the working directory) points at a staged export
const folder = process.env.LOCKDOWN_RUNTIME_DIR
  ? pathToFileURL(resolve(process.env.LOCKDOWN_RUNTIME_DIR) + "/")
  : new URL("../public/campus/", import.meta.url);
const text = readFileSync(new URL("map.json", folder), "utf8");
// the same config the runtime hands createCampusPhysics (campus-level.js, runtime.js)
const map = JSON.parse(text);
addCampusOriginalSolids(map);
const config = { ...map, bounds: map.bounds || CAMPUS_ARENA };

const started = performance.now();
const physics = createCampusPhysics({}, config);
physics.build();
const stats = physics.nav.stats();
const buffer = encodeCampusNav(physics.nav, hashText(text));

// round trip: the baked graph must load into the same nodes, edges and components
const check = createCampusPhysics({}, { ...config, navData: decodeCampusNav(buffer) });
check.build();
const loaded = check.nav.stats();
if (!loaded.prebuilt) throw new Error("baked nav graph was rejected by its own signature");
const a = physics.nav.nodes, b = check.nav.nodes;
if (a.length !== b.length || loaded.edges !== stats.edges || loaded.components !== stats.components)
  throw new Error(`round trip changed the graph: ${JSON.stringify(stats)} vs ${JSON.stringify(loaded)}`);
for (let i = 0; i < a.length; i++) {
  const p = a[i], q = b[i];
  if (p.x !== q.x || p.y !== q.y || p.z !== q.z || p.component !== q.component || p.edges.join() !== q.edges.join())
    throw new Error(`round trip changed node ${i}`);
}

writeFileSync(new URL("nav.bin", folder), Buffer.from(buffer));
const revisionUrl = new URL("revision.json", folder);
const revision = JSON.parse(readFileSync(revisionUrl, "utf8"));
revision.files = { ...revision.files, "nav.bin": createHash("sha256").update(Buffer.from(buffer)).digest("hex") };
writeFileSync(revisionUrl, `${JSON.stringify(revision, null, 2)}\n`);
console.log(
  `nav.bin: ${stats.nodes} nodes, ${stats.edges} edges, ${stats.components} components, ` +
    `${(buffer.byteLength / 1048576).toFixed(1)} MB; built in ${(stats.buildMilliseconds / 1000).toFixed(1)} s, ` +
    `loads in ${loaded.buildMilliseconds.toFixed(0)} ms (total ${((performance.now() - started) / 1000).toFixed(1)} s)`,
);
