import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { decodeCampusNav, hashText } from "../src/world/campus-nav.js";
import { sunReach } from "../src/world/sun-reach.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";

// LOCKDOWN_RUNTIME_DIR (relative to the repo) checks a map exported elsewhere
const folder = new URL(
  `../${(process.env.LOCKDOWN_RUNTIME_DIR || "public/campus").replace(/\/?$/, "/")}`,
  import.meta.url,
);
const json = async (name) =>
  JSON.parse(await readFile(new URL(name, folder), "utf8"));
const revision = await json("revision.json");
for (const [name, expected] of Object.entries(revision.files)) {
  const bytes = await readFile(new URL(name, folder));
  const content = name.endsWith(".json")
    ? bytes.toString("utf8").replaceAll("\r\n", "\n")
    : bytes;
  const digest = createHash("sha256").update(content).digest("hex");
  assert.equal(
    digest,
    expected,
    `${name} does not match the accepted map revision`,
  );
}
const [map, report, ballistic, diet] = await Promise.all([
  json("map.json"),
  json("build-report.json"),
  readFile(new URL("ballistic.bin", folder)).then(decodeBallistic),
  json("diet-report.json"),
]);
assert.equal(map.source, revision.source);
assert.equal(map.build.sourceSHA256, revision.sourceSHA256);
assert.equal(report.sourceSHA256, revision.sourceSHA256);
assert.equal(map.build.runtimeAdaptation.id, revision.runtimeAdaptation);
assert.equal(
  map.build.runtimeAdaptation.upstreamGLBSHA256,
  revision.upstreamGLBSHA256,
);
// The export writes the full model (campus.full.glb, kept beside the blends). Bullets are baked from
// it and scripts/diet-map.mjs slims it into the campus.glb that ships: all three must be one model.
assert.equal(
  map.build.runtimeAdaptation.modelSHA256,
  revision.modelSourceSHA256,
);
assert.equal(
  diet.source.sha256,
  revision.modelSourceSHA256,
  "campus.glb was slimmed from another export: run node scripts/diet-map.mjs",
);
assert.equal(diet.output.sha256, revision.files["campus.glb"]);
assert.deepEqual(
  diet.sunReach,
  sunReach(map.undergroundStadium),
  "the shadow reach changed since campus.glb was slimmed: run node scripts/diet-map.mjs",
);
assert.equal(
  diet.output.triangles,
  diet.source.triangles,
  "the diet must keep every triangle",
);
assert.deepEqual(report.runtimeAdaptation, map.build.runtimeAdaptation);
assert.equal(
  ballistic.sourceSHA256,
  revision.modelSourceSHA256,
  "bullet geometry must match the visible map",
);
assert.equal(ballistic.triangles.length, ballistic.surfaces.length * 9);
for (const name of ["floorTriangles", "ceilingTriangles"]) {
  assert.equal(map[name].length % 9, 0);
  assert.ok(map[name].every(Number.isFinite));
}
assert.ok(ballistic.triangles.every(Number.isFinite));
assert.equal(map.ladders.length, 2);
assert.equal(map.shelters.length, report.shelters);
assert.ok(map.shelters.length <= 64, "rain shader holds at most 64 shelters");
// the baked nav graph (scripts/bake-nav.mjs) must come from this exact map.json
let navNote = "no baked nav graph";
if (revision.files["nav.bin"]) {
  const bytes = await readFile(new URL("nav.bin", folder));
  const nav = decodeCampusNav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.ok(nav, "nav.bin is not a baked nav graph");
  assert.equal(
    nav.header.mapHash,
    hashText(await readFile(new URL("map.json", folder), "utf8")),
    "nav.bin was baked for another map.json: run node scripts/bake-nav.mjs",
  );
  navNote = `nav graph ${nav.header.nodes.toLocaleString()} nodes`;
}
// the station's own set (scripts/cut-map.mjs) must be cut out of these very files
let packNote = "no station pack";
const pack = await json("station/revision.json").catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
if (pack) {
  for (const [name, expected] of Object.entries(pack.cutFrom))
    assert.equal(revision.files[name], expected, `station/ was cut from another ${name}: run node scripts/cut-map.mjs`);
  let bytes = 0;
  for (const [name, expected] of Object.entries(pack.files)) {
    const file = await readFile(new URL(`station/${name}`, folder));
    assert.equal(createHash("sha256").update(file).digest("hex"), expected, `station/${name} is not what scripts/cut-map.mjs wrote`);
    bytes += file.length;
  }
  packNote = `station pack ${(bytes / 1e6).toFixed(1)} MB`;
} else assert.ok(process.env.LOCKDOWN_RUNTIME_DIR, "station/ is missing: run node scripts/cut-map.mjs");
console.log(
  `Verified map ${revision.revision}: ${(diet.output.bytes / 1e6).toFixed(1)} MB model of ${diet.output.triangles.toLocaleString()} triangles, ${ballistic.surfaces.length.toLocaleString()} bullet triangles, ${map.shelters.length} shelters, ${map.ladders.length} ladders, ${navNote}, ${packNote}`,
);
