// The map pipeline from the styled blend to the files the game loads, in one command.
//
//   npm run map:region -- tower                 a look at one place, in about two minutes
//   npm run map:region -- tower --pass relay_works.py   the same with an art pass applied first
//   npm run map:region -- tower --look          looks only, about a minute: no collision audit, no nav mesh
//   npm run map:region -- walls --look          the folded walls: fold_works.py on the last folded blend
//   npm run map:full                            the whole map, into public/campus
//   npm run map:full -- --pass relay_works.py   run the pass and save it to the styled blend first
//
// A region export runs the same exporter, ballistics, audit, nav bake and diet as the whole map, on what
// reaches into one rectangle, and writes to lockdown-source/region-<name>/. The styled blend is only read:
// passes named with --pass run on it in memory. Look at it with
//
//   LOCKDOWN_RUNTIME_DIR=../lockdown-source/region-tower npx vite --port 5182
//
// The whole map is still what ships: a region knows nothing of what lies outside it (sight lines, routes
// that leave it, buried ground), so the last step of any map change is map:full and the tests.
// --out <folder> sends either of them elsewhere; --from <step> of map:full picks up a chain that stopped.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// game metres: x0, z0, x1, z1. The arena or building itself plus what stands round it.
const REGIONS = {
  tower: [-6, -40, 124, 112], // E2 relay works: the 3v3 arena's fence and about 20 m of street round it
  west: [-110, -40, 24, 112], // B09, B11 and the array yard's south half
  yard: [-126, -100, -14, 34], // the loading yard, its four bunker entrances and the hall below
  station: [-20, -130, 86, -30], // the research station and the north yard
  walls: [-140, -222, 5, 120], // the folded campus (fold_works.py on the last lockdown-fold.blend) and the ground before it
};
const BLENDER = process.env.BLENDER || "/Applications/Blender.app/Contents/MacOS/Blender";
const PYTHON = process.env.BLENDER_PYTHON || "/Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13";
const repo = fileURLToPath(new URL("..", import.meta.url));
const source = resolve(repo, "../lockdown-source");
const styled = resolve(source, "lockdown-marathon.blend"), folded = resolve(source, "lockdown-fold.blend");

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const passes = [];
for (let pass = option("--pass"); pass; pass = option("--pass")) passes.push(resolve(repo, "tools/map", pass));
const lookOnly = args.includes("--look") && args.splice(args.indexOf("--look"), 1).length > 0;
const outFolder = option("--out"), from = option("--from");
const mode = args.shift(), region = args.shift();
if (!["region", "full"].includes(mode) || (mode === "region" && !REGIONS[region] && !/^-?[\d.]+(,-?[\d.]+){3}$/.test(region || ""))) {
  console.error(`map-chain.mjs region <${Object.keys(REGIONS).join("|")}|x0,z0,x1,z1> | full  [--pass <script>]... [--out <folder>] [--from <step>]`);
  process.exit(2);
}
const box = mode === "region" ? REGIONS[region] || region.split(",").map(Number) : null;
const folder = outFolder ? resolve(outFolder) : box ? resolve(source, `region-${REGIONS[region] ? region : "custom"}`) : null;
const env = { ...process.env };
delete env.LOCKDOWN_REGION;
delete env.LOCKDOWN_RUNTIME_DIR;
if (folder) { mkdirSync(folder, { recursive: true }); env.LOCKDOWN_RUNTIME_DIR = folder; }
if (box) env.LOCKDOWN_REGION = box.join(",");

const onWalls = region === "walls"; // the only region that exists after folding, so it starts from that blend
if (onWalls && !passes.length) passes.push(resolve(repo, "tools/map/fold_works.py"));

const T0 = Date.now();
const clock = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
const log = [];
function run(name, command, list) {
  const started = Date.now();
  return new Promise((done, fail) => {
    const child = spawn(command, list, { cwd: repo, env });
    const lines = [];
    child.stdout.on("data", (data) => lines.push(data));
    child.stderr.on("data", (data) => lines.push(data));
    child.on("error", fail);
    child.on("close", (code) => {
      const text = Buffer.concat(lines).toString();
      log.push(`== ${name}\n${text}`);
      console.log(`${name.padEnd(12)} ${clock(started).padStart(8)}${code ? `  FAILED (${code})` : ""}`);
      if (code) { console.error(text.split("\n").slice(-30).join("\n")); fail(new Error(`${name} failed`)); } else done();
    });
  });
}
const blender = (name, file, scripts) =>
  run(name, BLENDER, ["-b", file, "--python-exit-code", "1", ...scripts.flatMap((script) => ["--python", script])]);
const tool = (name) => resolve(repo, "tools/map", name);
const node = (name, script, ...more) => run(name, process.execPath, [resolve(repo, "scripts", script), ...more]);

const after = [
  ["ballistics", () => run("ballistics", PYTHON, [resolve(repo, "scripts/export-ballistics.py")])],
  ["audit", () => node("audit", "audit-collision.mjs", "--apply", "--defer-check")],
  // the audit's last walk only confirms the map it wrote: the nav bake need not wait for it
  // (a region is not pruned, so it has nothing to confirm)
  ["nav", () => Promise.all([box ? null : node("walk check", "audit-collision.mjs", "--check-walk"),
    node("nav", "bake-nav.mjs").then(() => node("diet", "diet-map.mjs"))])],
];
const steps = box
  ? [["export", () => blender("export", onWalls ? folded : styled, [...(passes.length ? [tool("in_memory.py")] : []), ...passes, tool("export_runtime.py")])],
    ...(lookOnly ? [after[0], ["diet", () => node("diet", "diet-map.mjs")]] : after)]
  : [
    ["pass", async () => { for (const pass of passes) await blender(pass.split("/").pop(), styled, [pass]); }],
    ["fold", () => blender("fold", styled, [tool("fold.py")])],
    ["export", () => blender("export", folded, [tool("export_runtime.py")])],
    ...after,
    ["cut", () => node("cut", "cut-map.mjs")], // the station's own set of files, out of the finished map
    ["check", async () => { if (!folder) for (const script of ["check-source.mjs", "verify-archive.mjs", "verify-map.mjs"]) await node(script, script); }],
  ];
const first = from ? steps.findIndex(([name]) => name === from) : 0;
if (first < 0) throw new Error(`no step ${from}: ${steps.map(([name]) => name).join(", ")}`);
const logFile = resolve(folder || source, "map-chain.log");
if (box) rmSync(resolve(folder, "revision.json"), { force: true });
try {
  for (const [, step] of steps.slice(first)) await step();
  console.log(`${mode === "region" ? `region ${region}` : "whole map"} done in ${clock(T0)}${folder ? ` -> ${folder}` : ""}`);
} catch (error) {
  console.error(String(error.message || error));
  process.exitCode = 1;
} finally {
  writeFileSync(logFile, log.join("\n"));
  console.log(`log: ${logFile}`);
}
