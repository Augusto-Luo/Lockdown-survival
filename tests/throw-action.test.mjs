import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { THROW_PHASE_NAMES, createThrowAction, throwTimeline } from "../src/weapons/throw-action.js";

const motion = BOUNTY.throwables.motion;

test("a throw has a wind-up, a stagger after release and a recovery before the gun is back", () => {
  const flash = throwTimeline("flashbang");
  const frag = throwTimeline("frag");
  assert.ok(flash.windup >= 0.3 && flash.windup < frag.windup, "a frag takes longer to wind up than a flashbang");
  assert.ok(motion.stagger >= 0.15 && motion.recovery >= 0.3);
  assert.ok(Math.abs(flash.total - (flash.windup + flash.stagger + flash.recovery)) < 1e-9);
  assert.ok(frag.total >= 1 && frag.total <= 1.3, `frag throw lasts ${frag.total} s`);
  // the legs slow the most in the stagger right after release
  assert.ok(motion.move.stagger < motion.move.windup && motion.move.windup < motion.move.recovery && motion.move.recovery < 1);
  for (const phase of ["windup", "stagger", "recovery"]) assert.ok(THROW_PHASE_NAMES[phase]);
});

test("the grenade leaves the hand exactly once, at the end of the wind-up, and phases follow in order", () => {
  const action = createThrowAction();
  assert.equal(action.motion, null);
  assert.ok(action.begin("frag"));
  assert.equal(action.begin("flashbang"), null, "one throw at a time");
  const timeline = throwTimeline("frag");
  const seen = [];
  let releasedAt = null;
  let doneAt = null;
  const dt = 1 / 120;
  for (let t = dt, i = 0; i < 400 && action.active; i++, t += dt) {
    const out = action.update(dt);
    if (out.release) {
      assert.equal(releasedAt, null, "released once");
      assert.equal(out.release, "frag");
      releasedAt = t;
    }
    if (action.active) {
      if (seen.at(-1) !== action.phase) seen.push(action.phase);
      assert.equal(action.motion.sprint, false);
      assert.equal(action.motion.jump, false);
      assert.equal(action.motion.speed, motion.move[action.phase]);
    }
    if (out.done) doneAt = t;
  }
  assert.deepEqual(seen, ["windup", "stagger", "recovery"]);
  assert.ok(Math.abs(releasedAt - timeline.windup) <= dt + 1e-9, `released at ${releasedAt}`);
  assert.ok(Math.abs(doneAt - timeline.total) <= dt + 1e-9, `done at ${doneAt}`);
  assert.equal(action.active, false);
  assert.equal(action.progress, 0);
});

test("a long frame can release and finish together; cancelling keeps an unthrown grenade", () => {
  const action = createThrowAction();
  action.begin("flashbang");
  const out = action.update(5);
  assert.equal(out.release, "flashbang");
  assert.equal(out.done, true);

  action.begin("frag");
  action.update(0.1);
  assert.equal(action.phase, "windup");
  assert.equal(action.cancel(), "frag", "cancelled in the wind-up: the grenade stays in the pack");
  assert.equal(action.active, false);

  action.begin("frag");
  action.update(throwTimeline("frag").windup + 0.01);
  assert.equal(action.phase, "stagger");
  assert.equal(action.cancel(), null, "already thrown: nothing to give back");
});
