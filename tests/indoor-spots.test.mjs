// The rooms a Mini-Boss squad can hang in and the walls, desks and cabinets an echo post can be part of,
// checked against the map as it is: indoors, reachable, room for the squad, a flat place for the post
// and its socket in plain reach.
import test from "node:test";
import assert from "node:assert/strict";
import { campus, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRandom } from "../src/core/random.js";
import { isSafeGroundPoint, spreadSquad } from "../src/raid/spawning.js";
import { bodyOf, onPost } from "../src/raid/echo-models.js";
import { reachOf } from "../src/raid/reach.js";
import { ECHO_SPOTS, INDOOR_ROOMS } from "../src/world/indoor-spots.js";
import { LOOT_SPOTS } from "../src/world/loot-spots.js";
import { zoneAt } from "../src/world/region-query.js";

const { physics, level } = await campus(7), start = level.playerStarts[0].pos;

// Share of 64 directions over the upper half from which the sky looks in.
function sky(pos) {
  const eye = pos.clone().add(v(0, 1.6, 0));
  let open = 0;
  for (let i = 0; i < 64; i++) {
    const y = (i + 0.5) / 64, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    if (!physics.raycast(eye, v(r * Math.cos(a), y, r * Math.sin(a)), 90)) open++;
  }
  return open / 64;
}

test("every room and every post is indoors, in the zone it says and on the way from an insertion", () => {
  for (const { zone, pos, name: place = "room" } of [...INDOOR_ROOMS, ...ECHO_SPOTS]) {
    const name = `${place} ${zone} ${pos.toArray().map((n) => n.toFixed(1))}`;
    assert.ok(pos.y > -2 && zoneAt(pos.x, pos.z, pos.y)?.code === zone, name);
    assert.ok(isSafeGroundPoint(physics, pos), `${name}: ground to stand on`);
    assert.ok(physics.nav.canReach(start, pos), `${name}: a way there`);
    assert.ok(physics.raycast(pos.clone().add(v(0, 1.6, 0)), v(0, 1, 0), 30), `${name}: a roof`);
    // a crane has its girders and walks over it and is open all round
    assert.ok(sky(pos) <= (place.includes("吊机") ? 0.36 : 0.28), `${name}: ${sky(pos).toFixed(2)} of it is sky`);
  }
});

test("a squad hangs well apart in every room, on its own floor and within sight of its middle", () => {
  const { eliteApart, eliteSquad } = BOUNTY.garrison;
  for (const { zone, pos } of INDOOR_ROOMS) for (let seed = 1; seed <= 3; seed++) {
    const placed = spreadSquad(pos, eliteSquad.length, createRandom(seed), physics, { apart: eliteApart, level: 0.8 });
    const name = `${zone} ${pos.toArray()} seed ${seed}`;
    assert.equal(placed.length, eliteSquad.length, name);
    for (let i = 0; i < placed.length; i++) {
      assert.ok(Math.abs(placed[i].y - pos.y) < 1.5 && physics.nav.canReach(start, placed[i]), name);
      for (let j = 0; j < i; j++) assert.ok(placed[i].distanceTo(placed[j]) >= eliteApart[0] - 0.01, `${name}: ${placed[i].distanceTo(placed[j]).toFixed(1)} m`);
    }
  }
});

test("there are posts of all three kinds all over the site, each with a name of its own", () => {
  const count = (key) => ECHO_SPOTS.reduce((sum, spot) => sum.set(spot[key], (sum.get(spot[key]) || 0) + 1), new Map());
  const bodies = count("body"), zones = count("zone");
  assert.ok(bodies.get("desk") + bodies.get("panel") >= 12 && bodies.get("wall") >= 12, JSON.stringify([...bodies]));
  assert.deepEqual([...zones.keys()].sort(), ["C1", "E1", "E2", "E3", "N1", "S1", "W1"]);
  for (const [zone, n] of zones) assert.ok(n <= ECHO_SPOTS.length * 0.3, `${zone} has ${n}`); // or it is dealt every time
  assert.equal(count("name").size, ECHO_SPOTS.length);
  assert.ok(ECHO_SPOTS.some(({ zone, name }) => zone === "W1" && name.includes("吊机")));
});

// Half the width and height of each kind, and how far the thing behind it may be out of true.
const FOOT = { wall: [0.18, 0.26, 0.05], panel: [0.2, 0.155, 0.02], desk: [0.17, 0.115, 0.045] };

test("a post sits flat on what it is part of", () => {
  for (const { body, at, out, name } of ECHO_SPOTS) {
    const [w, h, off] = FOOT[body], side = v(out[1], 0, -out[0]), front = v(out[0], 0, out[1]);
    const into = body === "desk" ? v(0, -1, 0) : front.clone().negate(), along = body === "desk" ? front : v(0, 1, 0);
    const points = [[0, 0], [-w, -h], [w, -h], [-w, h], [w, h]];
    if (body === "wall") points.push([-0.09, 0.9]); // its conduit
    for (const [a, b] of points) {
      const hit = physics.raycast(v(...at).addScaledVector(into, -0.5).addScaledVector(side, a).addScaledVector(along, b), into, 2);
      assert.ok(hit && Math.abs(hit.dist - 0.5) <= off, `${name}: ${hit ? hit.dist.toFixed(3) : "nothing"} at ${a}, ${b}`);
    }
  }
});

test("whoever stands at a post sees its socket and has it in reach, and no loot is beside it", () => {
  for (const spot of ECHO_SPOTS) {
    const { at, out, pos, name } = spot, [x, y, z] = onPost(spot, bodyOf(spot).slot), eye = pos.clone().add(v(0, 1.62, 0));
    assert.ok(Math.abs(physics.groundHeight(pos.x, pos.z, pos.y + 0.4) - pos.y) < 0.05, `${name}: the floor is where it says`);
    assert.ok(reachOf({ mark: { x, y, z }, out }, pos) < 1.2 && Math.hypot(at[0] - pos.x, at[2] - pos.z) < BOUNTY.echo.range, name);
    assert.ok(y - pos.y > 0.7 && y - pos.y < 1.75, `${name}: ${(y - pos.y).toFixed(2)} m up`);
    assert.ok(physics.lineOfSight(eye, v(x + out[0] * 0.18, y, z + out[1] * 0.18)), `${name}: in sight`);
    for (const loot of LOOT_SPOTS) assert.ok(v(...loot.at).distanceTo(v(...at)) >= 1.2, `${name}: ${loot.id}`);
  }
});
