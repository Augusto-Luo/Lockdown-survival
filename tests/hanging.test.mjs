// The garrison of a hunt waits hanging in the air until somebody hits one or comes close
// (src/enemies/hanging.js, BOUNTY.hanging). How the other pages of a networked match follow is in
// match-link.test.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { BOUNTY } from "../src/match/bounty-config.js";
import { hangHeight, hangSeed } from "../src/enemies/hanging.js";
import { chooseTarget } from "../src/enemies/hunt-perception.js";
import { arena, startMatch, v } from "./bounty-arena.mjs";

const tune = BOUNTY.hanging;
const sites = { lair: { pos: v(160), zone: "UG", label: "巢穴" },
  elites: [{ id: "elite-N1", zone: "N1", pos: v(-120), label: "据点" }],
  gates: [{ id: "UG01", pos: v(100), label: "闸门" }],
  extractions: ["alpha", "hounds"].map((team, i) => ({ id: "exit-" + team, team, pos: v(100 + i * 20), label: "撤离" })) };
const lineup = [
  { id: "alpha", start: { pos: v(), yaw: 0 }, members: [{ id: "player", slot: "player", name: "你" }, { id: "alpha1", slot: "sentinel", name: "a1" }] },
  { id: "hounds", start: { pos: v(120), yaw: 0 }, members: [{ id: "hounds0", slot: "sentinel", name: "h0" }, { id: "hounds1", slot: "vulture", name: "h1" }] },
];

// Compared by id: a failed assertion on the bodies themselves prints the whole game.
const name = (unit) => unit?.hunt?.id ?? null;

// Everybody far from everybody; a test then puts who it needs where it needs them.
async function hunt({ human = false, garrison = {} } = {}) {
  const context = await arena([v(70), v(-90), v(240), v(300), v(380), v(460)], 53, human);
  const config = { ...BOUNTY, protectSeconds: 0, garrison: { ...BOUNTY.garrison, bossSquad: [], eliteSquad: [], patrols: 0, ...garrison } };
  const events = [];
  for (const name of ["enemy:wake", "enemy:drop"]) context.events.on(name, ({ enemy, dead }) => events.push(`${name.slice(6)}${dead ? " dead" : ""} ${enemy.hunt.id}`));
  const match = startMatch(context, { teams: lineup, sites }, config);
  const body = (id) => match.roster.get(id).body;
  const move = (id, x, z = 0, y = 0) => {
    const unit = body(id);
    unit.pos.set(x, y, z);
    unit.eye.copy(unit.pos).y += 1.4;
  };
  ["player", "alpha1", "hounds0", "hounds1"].forEach((id, i) => move(id, 1000 + i * 200, 1000));
  const guards = match.roster.members("garrison").map((entry) => entry.body);
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds * 20); i++) match.step(); };
  const asleep = () => guards.filter((unit) => unit.hang?.asleep).map((unit) => unit.hunt.id);
  return { ...match, context, body, move, guards, run, asleep, events };
}

test("the whole garrison is hung up when it is placed; the hunters are not, and nothing moves by itself", async () => {
  const make = () => hunt({ human: true, garrison: { bossSquad: BOUNTY.garrison.bossSquad, eliteSquad: BOUNTY.garrison.eliteSquad, patrols: 3 } });
  const one = await make(), two = await make();
  assert.equal(one.guards.length, 10);
  assert.equal(one.asleep().length, 10);
  for (const id of ["alpha1", "hounds0", "hounds1"]) assert.ok(!one.body(id).hang);
  for (const unit of one.guards) {
    assert.ok(unit.hover >= tune.height[0] && unit.hover <= tune.height[1], `${unit.hunt.id} hangs at ${unit.hover}`);
    assert.equal(unit.pos.y, 0, "the place it belongs to stays on the ground");
    assert.ok(unit.headPos.y > unit.hover + 1, "its head is up there");
  }
  assert.ok(new Set(one.guards.map((unit) => unit.hover.toFixed(2))).size > 6, "at all sorts of heights");
  assert.deepEqual(one.guards.map((unit) => unit.hover), two.guards.map((unit) => unit.hover), "the same ones on every page");
  const before = one.guards.map((unit) => [unit.pos.x, unit.pos.z, unit.yaw, unit.hover, unit.headPos.x, unit.headPos.y, unit.headPos.z]);
  one.run(5);
  assert.deepEqual(one.guards.map((unit) => [unit.pos.x, unit.pos.z, unit.yaw, unit.hover, unit.headPos.x, unit.headPos.y, unit.headPos.z]), before);
  assert.deepEqual(one.events, []);
});

test("a ceiling keeps them under it", () => {
  const under = (dist) => ({ raycast: (_from, _dir, far) => dist < far ? { dist } : null });
  assert.equal(hangHeight(under(Infinity), v(), 4, tune), 4);
  // probed from a metre up: a ceiling at 5 m leaves 5 - 2.05 (its height) - headroom
  assert.ok(Math.abs(hangHeight(under(4), v(), 4, tune) - (5 - 2.05 - tune.headroom)) < 1e-9);
  assert.equal(hangHeight(under(1.2), v(), 4, tune), 0.12, "no room at all: just off the floor");
  assert.ok(hangSeed("patrol-0") !== hangSeed("patrol-1") && hangSeed("patrol-0") < 1);
});

test("a hit wakes one, its squad and whoever hangs around it, once; the woken do not wake others", async () => {
  const { body, move, run, asleep, events } = await hunt({ human: true, garrison: { eliteSquad: ["elite", "guard"], patrols: 4 } });
  move("elite-N1-0", 0); move("elite-N1-1", 40); // its own squad, however far
  move("patrol-0", tune.spread - 2); // near it
  move("patrol-1", tune.spread * 1.8); // near the last one only
  move("patrol-2", 3, 0, tune.level + 2); // right above, on another floor
  move("patrol-3", 300);
  move("hounds0", 0, 60);
  const hit = body("elite-N1-0"), health = hit.hp + (hit.armorDurability || 0) + (hit.shield?.hp || 0);
  const from = hit.hover;
  hit.damage(20, hit.pos.clone(), v(0, 0, -1), "body", body("hounds0"));
  assert.ok(hit.hp + (hit.armorDurability || 0) + (hit.shield?.hp || 0) < health, "it hurts, asleep or not");
  assert.deepEqual(asleep(), ["patrol-1", "patrol-2", "patrol-3"]);
  run(0.1);
  assert.deepEqual(events, ["wake elite-N1-0"], "the one that was hit first; the others follow in a moment");
  assert.equal(hit.hover, from, "rigid in the air for a beat");
  run(2.4);
  assert.deepEqual(asleep(), ["patrol-1", "patrol-2", "patrol-3"]);
  for (const id of ["elite-N1-0", "elite-N1-1", "patrol-0"]) {
    assert.ok(!body(id).hang, id + " is down");
    assert.equal(body(id).hover, 0);
    assert.deepEqual(events.filter((line) => line.endsWith(id)), ["wake " + id, "drop " + id]);
  }
  assert.equal(name(hit.hunt.target), "hounds0", "and it goes for whoever shot it");
});

test("a hunter of either squad who comes close wakes them; not one behind a wall, on another floor or downed", async () => {
  for (const id of ["player", "alpha1", "hounds0"]) {
    const { move, run, asleep, body } = await hunt({ garrison: { patrols: 1 } });
    move("patrol-0", 0);
    // Bots are held where they are put: this is about distance, not about where they walk.
    const hold = (x, y = 0) => { for (let i = 0; i < 12; i++) { move(id, x, 0, y); run(0.05); } };
    if (id !== "hounds0") hold(tune.near + 2); // (a rival bot at that range would simply open fire)
    assert.deepEqual(asleep(), ["patrol-0"], id + " is not close enough yet");
    hold(5, tune.level + 1);
    if (id !== "hounds0") assert.deepEqual(asleep(), ["patrol-0"], id + " is on another floor");
    hold(tune.near - 2);
    assert.deepEqual(asleep(), [], id + " woke it");
    assert.ok(body("patrol-0").alive);
  }
  const { move, run, asleep, context, rules } = await hunt({ garrison: { patrols: 1 } });
  move("patrol-0", 0);
  context.physics.lineOfSight = () => false;
  move("player", 6);
  run(0.6);
  assert.deepEqual(asleep(), ["patrol-0"], "a wall in between");
  context.physics.lineOfSight = () => true;
  rules.lethal("player");
  run(0.6);
  assert.deepEqual(asleep(), ["patrol-0"], "somebody lying down");
});

test("within arm's reach a wall is no help, and the Boss notices from farther off", async () => {
  const { move, run, asleep, context } = await hunt({ garrison: { bossSquad: ["boss"], patrols: 1 } });
  assert.ok(tune.lair > tune.near);
  move("patrol-0", 0); move("lair-0", 200);
  move("player", 200 - (tune.near + tune.lair) / 2);
  run(0.6);
  assert.deepEqual(asleep(), ["patrol-0"]);
  context.physics.lineOfSight = () => false;
  move("player", tune.touch - 1);
  run(0.6);
  assert.deepEqual(asleep(), []);
});

test("killed asleep it drops dead, wakes the rest and leaves its place where it was", async () => {
  const { body, move, run, asleep, events } = await hunt({ human: true, garrison: { patrols: 2 } });
  move("patrol-0", 0); move("patrol-1", 8);
  const unit = body("patrol-0");
  unit.damage(9999, unit.headPos.clone(), v(0, 0, -1), "weak", body("player"));
  assert.equal(unit.alive, false);
  assert.ok(unit.hover > 1, "still up there");
  assert.deepEqual(asleep(), []);
  run(2.5);
  assert.equal(unit.hover, 0);
  assert.deepEqual([unit.pos.x, unit.pos.y, unit.pos.z], [0, 0, 0]);
  assert.ok(events.includes("drop dead patrol-0"));
  assert.ok(!events.includes("wake patrol-0"), "the dead do not shriek");
  assert.ok(events.includes("wake patrol-1"));
});

test("bullets find it where it hangs, not on the ground under it", async () => {
  const { context, body, move } = await hunt({ human: true, garrison: { patrols: 1 } });
  move("patrol-0", 0);
  const unit = body("patrol-0");
  unit.poseHanging();
  const at = (y) => context.enemies.raycast(v(10, y, 0), v(-1, 0, 0), 40)?.enemy === unit;
  assert.ok(at(unit.hover + 0.8), "its body");
  assert.equal(at(unit.hover - 0.6), false, "nothing under its feet");
});

test("a human's squadmates leave the sleeping alone; rival bots do not", async () => {
  const { context, body, move } = await hunt({ garrison: { patrols: 1 } });
  move("patrol-0", 0); move("alpha1", 25); move("player", 28);
  for (const [id, toward] of [["alpha1", -Math.PI / 2], ["hounds0", Math.PI / 2]]) body(id).yaw = toward;
  body("alpha1").hunt.leader ??= body("player");
  body("hounds0").hunt.leader = null;
  assert.equal(name(chooseTarget(body("alpha1"), context)), null);
  body("patrol-0").hang = null;
  assert.equal(name(chooseTarget(body("alpha1"), context)), "patrol-0", "awake it is fair game");

  body("patrol-0").hang = { asleep: true };
  move("alpha1", 1000); move("player", 1100); move("hounds0", -25);
  assert.equal(name(chooseTarget(body("hounds0"), context)), "patrol-0");
});
