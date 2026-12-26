// The free camera of a player who is out of a match that goes on (src/raid/spectate.js).
import assert from "node:assert/strict";
import test from "node:test";
import { SPECTATE, flyStep, seatBehind, spectateBox } from "../src/raid/spectate.js";

const box = spectateBox({ minX: -100, maxX: 100, minZ: -100, maxZ: 100 });
const fresh = (over = {}) => ({ pos: [0, 5, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, ...over });
const fly = (state, keys, seconds, look = {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) flyStep(state, keys, look, 1 / 60, box);
  return state;
};

test("the camera flies where it looks and strafes level", () => {
  const ahead = fly(fresh(), { forward: true }, 2);
  assert.ok(ahead.pos[2] < -14, "yaw 0 looks down -z, as the player's camera does");
  assert.ok(Math.abs(ahead.pos[0]) < 1e-6 && Math.abs(ahead.pos[1] - 5) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...ahead.vel) - SPECTATE.speed) < 0.05, "it settles on its cruising speed");

  const up = fly(fresh({ pitch: 0.6 }), { forward: true }, 1);
  assert.ok(up.pos[1] > 5 + 3, "looking up, forward climbs");
  const side = fly(fresh({ pitch: 0.6 }), { right: true }, 1);
  assert.ok(side.pos[0] > 6 && Math.abs(side.pos[1] - 5) < 1e-6, "strafing keeps its height whatever the pitch");
});

test("Space and C lift and lower it, Shift is faster", () => {
  assert.ok(fly(fresh(), { up: true }, 1).pos[1] > 5 + 5);
  assert.ok(fly(fresh(), { down: true }, 1).pos[1] < 5 - 5);
  const slow = fly(fresh(), { forward: true }, 1), fast = fly(fresh(), { forward: true, fast: true }, 1);
  assert.ok(fast.pos[2] < slow.pos[2] * 2.5, "about three times as far");
  const stopped = fly(fly(fresh(), { forward: true }, 1), {}, 1.5);
  assert.ok(Math.hypot(...stopped.vel) < 0.01, "it comes to rest when the keys are let go");
});

test("the mouse turns it and the pitch stops short of straight up", () => {
  const state = flyStep(fresh(), {}, { dx: 0.3, dy: -9 }, 1 / 60, box);
  assert.equal(state.yaw, -0.3);
  assert.equal(state.pitch, SPECTATE.pitch);
  assert.equal(flyStep(fresh(), {}, { dx: 0, dy: 9 }, 1 / 60, box).pitch, -SPECTATE.pitch);
});

test("it stays inside the box around the arena", () => {
  assert.deepEqual([box.minX, box.maxX, box.minY, box.maxY], [-100 - SPECTATE.margin, 100 + SPECTATE.margin, SPECTATE.floor, SPECTATE.ceiling]);
  const far = fly(fresh(), { forward: true, fast: true }, 30);
  assert.equal(far.pos[2], box.minZ);
  assert.ok(far.vel[2] >= 0, "and does not keep pushing into the wall");
  assert.equal(fly(fresh(), { down: true, fast: true }, 10).pos[1], SPECTATE.floor);
  assert.equal(fly(fresh(), { up: true, fast: true }, 20).pos[1], SPECTATE.ceiling);
});

test("F seats the camera behind a unit, looking at it", () => {
  for (const yaw of [0, 1.1, -2.4, Math.PI]) {
    const unit = { pos: { x: 12, y: 3, z: -7 }, yaw };
    const seat = seatBehind(unit);
    const back = Math.hypot(seat.pos[0] - unit.pos.x, seat.pos[2] - unit.pos.z);
    assert.ok(Math.abs(back - SPECTATE.behind) < 1e-9);
    assert.ok(Math.abs(seat.pos[1] - (unit.pos.y + SPECTATE.above)) < 1e-9);
    // one step forward from the seat goes toward the unit
    const state = fly({ pos: [...seat.pos], vel: [0, 0, 0], yaw: seat.yaw, pitch: seat.pitch }, { forward: true }, 0.2);
    const before = Math.hypot(seat.pos[0] - unit.pos.x, seat.pos[2] - unit.pos.z);
    const after = Math.hypot(state.pos[0] - unit.pos.x, state.pos[2] - unit.pos.z);
    assert.ok(after < before - 0.5, `yaw ${yaw}: the camera faces the unit`);
    // and the unit faces away from the camera: the seat is behind it (bodies face +z at yaw 0)
    const facing = [Math.sin(yaw), Math.cos(yaw)], toSeat = [seat.pos[0] - unit.pos.x, seat.pos[2] - unit.pos.z];
    assert.ok(facing[0] * toSeat[0] + facing[1] * toSeat[1] < 0);
  }
  assert.ok(Number.isFinite(seatBehind({ pos: { x: 0, y: 0, z: 0 }, yaw: NaN }).yaw), "a body without a heading still gets a seat");
});
