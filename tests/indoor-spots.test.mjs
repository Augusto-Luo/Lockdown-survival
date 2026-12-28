// The rooms a Mini-Boss squad can hang in and the walls an echo post can be on, checked against the
// map as it is: indoors, reachable, room for the squad, a flat wall with the box in plain reach.
import test from "node:test";
import assert from "node:assert/strict";
import { campus, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRandom } from "../src/core/random.js";
import { isSafeGroundPoint, spreadSquad } from "../src/raid/spawning.js";
import { ECHO_WALLS, INDOOR_ROOMS } from "../src/world/indoor-spots.js";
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

test("every room and every wall is indoors, in the zone it says and on the way from an insertion", () => {
  for (const [kind, list] of [["room", INDOOR_ROOMS], ["wall", ECHO_WALLS]]) for (const { zone, pos } of list) {
    const name = `${kind} ${zone} ${pos.toArray().map((n) => n.toFixed(1))}`;
    assert.ok(pos.y > -2 && zoneAt(pos.x, pos.z, pos.y)?.code === zone, name);
    assert.ok(isSafeGroundPoint(physics, pos), `${name}: ground to stand on`);
    assert.ok(physics.nav.canReach(start, pos), `${name}: a way there`);
    assert.ok(physics.raycast(pos.clone().add(v(0, 1.6, 0)), v(0, 1, 0), 30), `${name}: a roof`);
    assert.ok(sky(pos) <= 0.28, `${name}: ${sky(pos).toFixed(2)} of it is sky`);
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

test("a box hangs flat on its wall, its conduit too, and is worked from the free floor in front of it", () => {
  for (const { zone, at, out, pos } of ECHO_WALLS) {
    const name = `${zone} ${at}`, wall = v(-out[0], 0, -out[1]), side = v(out[1], 0, -out[0]);
    for (const [across, up] of [[0, 0], [-0.18, -0.26], [0.18, -0.26], [-0.18, 0.26], [0.18, 0.26], [-0.09, 0.9]]) {
      const from = v(...at).addScaledVector(wall, -0.6).addScaledVector(side, across);
      from.y += up;
      const hit = physics.raycast(from, wall, 2);
      assert.ok(hit && Math.abs(hit.dist - 0.6) < 0.05, `${name}: ${hit ? hit.dist.toFixed(2) : "no wall"} at ${across}, ${up}`);
    }
    assert.ok(at[1] - pos.y > 1.2 && at[1] - pos.y < 1.7, `${name}: at eye height`);
    assert.ok(Math.hypot(at[0] - pos.x, at[2] - pos.z) < BOUNTY.echo.range, name);
  }
});
