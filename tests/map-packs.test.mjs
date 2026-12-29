// The station's own set of files (scripts/cut-map.mjs): cut out of the map that ships, asked for by the
// matches fought there and by no other, and the same place to play in as the whole map.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { MAP_FILES, MAP_PACKS, packFor, packHolds } from "../src/world/map-packs.js";
import { SKIRMISH } from "../src/match/skirmish-config.js";
import { ROOM } from "../src/net/room.js";
import { STATION_ARMS, fromFrame } from "../src/world/station-rooms.js";
import { Vector3 } from "../src/vendor/three-r180.js";
import { skirmishWorld, closeArena } from "./skirmish-arena.mjs";
import { openArena } from "../src/raid/skirmish-arena.js";
import { createRandom } from "../src/core/random.js";

const file = (name) => new URL(`../public/${name}`, import.meta.url);

test("a match asks for the smallest set of files that holds it", () => {
  assert.equal(packFor(null), "campus");
  assert.equal(packFor({ mode: "bounty", arena: "station" }), "campus", "the arena means nothing in a hunt");
  for (const arena of ROOM.arenas) assert.equal(packFor({ mode: "skirmish", arena }), arena === "station" ? "station" : "campus");
  assert.ok(packHolds("campus", "station") && packHolds("station", "station") && !packHolds("station", "campus") && !packHolds(null, "campus"));
  assert.ok(Object.values(SKIRMISH.arenas).every(({ pack }) => !pack || MAP_PACKS[pack]));
});

test("the station's set is cut out of the map that ships, and is a small part of it", () => {
  const whole = JSON.parse(readFileSync(file("campus/revision.json"), "utf8")), part = JSON.parse(readFileSync(file("campus/station/revision.json"), "utf8"));
  const bytes = (folder) => MAP_FILES.reduce((sum, name) => sum + statSync(file(folder + name)).size, 0);
  for (const name of MAP_FILES) assert.equal(part.cutFrom[name], whole.files[name], `${name}: run node scripts/cut-map.mjs`);
  assert.ok(bytes(MAP_PACKS.station) < bytes(MAP_PACKS.campus) * 0.3);
});

test("the arena is the same on the station's set and on the whole map: starts, ways, walls and what a shot meets", async () => {
  const [whole, part] = [await skirmishWorld(1, "station"), await skirmishWorld(1, "station", MAP_PACKS.station)];
  const at = (pos) => [pos.x, pos.y, pos.z].map((value) => +value.toFixed(4));
  for (let seed = 1; seed <= 6; seed++) {
    const [a, b] = [whole, part].map(({ context }) => {
      closeArena(context.physics);
      const arena = openArena("station", { physics: context.physics, gates: [], rng: createRandom(seed) });
      const [one, two] = arena.spawns;
      return { spawns: arena.spawns.map((spawn) => [...at(spawn.pos), +spawn.yaw.toFixed(4)]), points: arena.points.map(at), way: context.physics.nav.findPath(one.pos, two.pos).map(at) };
    });
    assert.deepEqual(b, a, `seed ${seed}`);
  }
  const random = createRandom(9);
  let met = 0;
  for (let i = 0; i < 600; i++) {
    const arm = STATION_ARMS[i % 3], [x, z] = fromFrame(arm, random() * 45, (random() - 0.5) * 9);
    const from = new Vector3(x, 7.2 + random() * 2, z), way = new Vector3(random() - 0.5, (random() - 0.5) * 0.6, random() - 0.5).normalize();
    const [a, b] = [whole, part].map(({ context }) => context.physics.raycast(from, way, 40)?.dist ?? 40);
    // (a shot out of a window flies on over a yard the small set has not got)
    if (a > 3 && Math.abs(a - b) > 1e-3) { assert.ok(b > a, "nothing stands in the small set that is not on the map"); continue; }
    assert.ok(Math.abs(a - b) < 1e-3, `a shot from ${at(from)}: ${a.toFixed(3)} m, ${b.toFixed(3)} m`);
    met++;
  }
  assert.ok(met > 570, `${met} of 600 shots meet the same wall`);
});
