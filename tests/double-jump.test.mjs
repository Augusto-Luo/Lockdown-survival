// The plain jump and the second, air jump with its cooldown, on the real player controller.
import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { createEventBus } from "../src/core/events.js";
import { createPlayer, PLAYER_MOVEMENT } from "../src/player/player.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";

function floor(y, s) {
  return [-s, y, -s, -s, y, s, s, y, s, -s, y, -s, s, y, s, s, y, -s];
}
function setup(motion = null) {
  const pressed = new Set(), jumps = [];
  const context = {
    params: {},
    camera: new PerspectiveCamera(74, 1.7, 0.08, 300),
    events: createEventBus(),
    render: { post: {} },
    level: { ladders: [], killY: -30 },
    raid: { motion },
    input: { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, lean: 0, sprint: false, pressed: (name) => pressed.has(name) },
  };
  context.events.on("player:jump", (event) => jumps.push(Boolean(event.air)));
  context.physics = createCampusPhysics(context, { bounds: { minX: -60, maxX: 60, minZ: -60, maxZ: 60 }, floorTriangles: floor(0, 60), ladders: [] });
  const player = (context.player = createPlayer(context));
  const ground = context.physics.groundHeight(0, 0, 0.42);
  player.reset({ pos: new Vector3(0, ground, 0), yaw: 0 });
  const step = (frames = 1) => { for (let i = 0; i < frames; i++) player.update(1 / 120); };
  const press = () => { pressed.add("jump"); step(); pressed.delete("jump"); };
  // Height gained from here until the player stops rising.
  const rise = () => {
    const from = player.pos.y;
    let top = from;
    for (let i = 0; i < 600 && player.vel.y > 0; i++) { step(); top = Math.max(top, player.pos.y); }
    return top - from;
  };
  const land = () => { for (let i = 0; i < 1200 && !player.onGround; i++) step(); };
  step(30);
  return { context, player, ground, step, press, rise, land, jumps };
}

test("a plain jump is an ordinary one, not the old high jump", () => {
  const { player, ground, press, rise } = setup();
  press();
  rise();
  const height = player.pos.y - ground;
  assert.ok(Math.abs(height - PLAYER_MOVEMENT.jumpApex) < 0.08, `rose ${height.toFixed(2)} m`);
  assert.ok(height < 1.5);
});

test("a second press in the air jumps again, once, and starts a ten second cooldown", () => {
  const { player, ground, step, press, rise, land, jumps } = setup();
  assert.equal(player.airJumpLeft, 0);
  press();
  rise();
  const first = player.pos.y - ground;
  press();
  assert.equal(player.airJumpLeft, PLAYER_MOVEMENT.airJumpCooldown);
  assert.equal(PLAYER_MOVEMENT.airJumpCooldown, 10);
  const second = rise();
  assert.ok(Math.abs(second - PLAYER_MOVEMENT.airJumpApex) < 0.1, `second jump rose ${second.toFixed(2)} m`);
  assert.ok(player.pos.y - ground > first + 1.2);
  // a third press does nothing
  const speed = player.vel.y;
  press();
  assert.ok(player.vel.y < speed + 1e-6);
  assert.deepEqual(jumps, [false, true]);
  land();

  // still cooling down: jumping again gives the plain jump only
  step(120 * 4);
  assert.ok(player.airJumpLeft > 4.5 && player.airJumpLeft < 6.5, String(player.airJumpLeft));
  press();
  step(20);
  press();
  assert.deepEqual(jumps, [false, true, false]);
  land();

  // ten seconds after it was used it is back
  step(120 * 6);
  assert.equal(player.airJumpLeft, 0);
  press();
  step(20);
  press();
  assert.deepEqual(jumps, [false, true, false, false, true]);
});

test("the air jump saves a fall and works after walking off without jumping", () => {
  const { player, step, press, jumps } = setup();
  player.pos.y += 6; // dropped from a ledge
  player.onGround = false;
  step(60);
  assert.ok(player.vel.y < -6, "falling");
  press();
  assert.ok(player.vel.y > 5, "the fall is replaced, not just slowed");
  assert.deepEqual(jumps, [true]);
});

test("a throw that forbids jumping forbids the second jump too, and a reset clears the cooldown", () => {
  const { player, step, press, land, jumps } = setup({ speed: 1, jump: false });
  press();
  assert.equal(player.onGround, true);
  player.pos.y += 3;
  player.onGround = false;
  step(10);
  press();
  assert.deepEqual(jumps, []);
  land();

  const free = setup();
  free.press();
  free.step(20);
  free.press();
  assert.equal(free.player.airJumpLeft, 10);
  free.player.reset({ pos: new Vector3(0, free.ground, 0), yaw: 0 });
  assert.equal(free.player.airJumpLeft, 0);
});
