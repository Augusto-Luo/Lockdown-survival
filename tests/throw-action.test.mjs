import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { THROW_PHASE_NAMES, createThrowAction, throwTimeline } from "../src/weapons/throw-action.js";
import { COCK_SHARE, PIN_SHARE, throwPhaseTime, throwPose } from "../src/weapons/throw-view.js";

const motion = BOUNTY.throwables.motion;

test("a throw has a wind-up, a stagger after release and a recovery before the gun is back", () => {
  const flash = throwTimeline("flashbang");
  const frag = throwTimeline("frag");
  assert.ok(flash.windup >= 0.3 && flash.windup < frag.windup, "a frag takes longer to wind up than a flashbang");
  assert.ok(motion.stagger >= 0.15 && motion.recovery >= 0.3);
  assert.ok(Math.abs(flash.total - (flash.windup + flash.stagger + flash.recovery)) < 1e-9);
  assert.ok(frag.total >= 1 && frag.total <= 1.3, `frag throw lasts ${frag.total} s`);
  // a throw costs the legs nothing: no speed scale, no sprint or jump lock
  assert.equal(motion.move, undefined);
  assert.equal(createThrowAction().motion, undefined);
  for (const phase of ["windup", "stagger", "recovery"]) assert.ok(THROW_PHASE_NAMES[phase]);
});

test("the grenade leaves the hand exactly once, at the end of the wind-up, and phases follow in order", () => {
  const action = createThrowAction();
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

test("the throwing arm comes up, whips forward to its furthest reach at release and drops away", () => {
  const rest = throwPose("windup", 0), cocked = throwPose("windup", COCK_SHARE), release = throwPose("windup", 1);
  const follow = throwPose("stagger", 1), away = throwPose("recovery", 1);
  assert.ok(cocked.hand[1] > rest.hand[1] + 0.4, "the hand rises beside the head");
  assert.ok(release.hand[2] < cocked.hand[2] - 0.2, "then travels forward");
  assert.ok(follow.hand[1] < release.hand[1] - 0.2, "and follows through downwards");
  assert.deepEqual(away.hand, rest.hand, "it ends where it started, out of view");
  assert.deepEqual(away.view, [0, 0, 0], "the view is level again");
  assert.ok(cocked.view[0] > 0 && release.view[0] < -0.03, "the view leans back, then snaps down with the throw");
  // the whip accelerates into the release: its last tenth covers far more ground than its first
  const travel = (from, to) => {
    const a = throwPose("windup", from), b = throwPose("windup", to);
    return Math.hypot(...a.hand.map((v, i) => v - b.hand[i]));
  };
  const tenth = (1 - COCK_SHARE) / 10;
  assert.ok(travel(1 - tenth, 1) > travel(COCK_SHARE, COCK_SHARE + tenth) * 20);
  assert.equal(throwPose("windup", 0.5).held, true, "the grenade is in the hand until release");
  assert.equal(throwPose("stagger", 0).held, false);

  const action = createThrowAction();
  action.begin("frag");
  action.update(throwTimeline("frag").windup / 2);
  assert.ok(Math.abs(throwPhaseTime(action.current) - 0.5) < 1e-9);
  action.update(throwTimeline("frag").windup / 2 + motion.stagger / 2);
  assert.equal(action.phase, "stagger");
  assert.ok(Math.abs(throwPhaseTime(action.current) - 0.5) < 1e-6);
});

test("the ring comes out once, before the arm goes back: a hand comes over for it and leaves with it", () => {
  for (const kind of ["frag", "flashbang"]) {
    const action = createThrowAction(), { windup } = throwTimeline(kind), dt = 1 / 120;
    let t = 0, pinned = null, released = null;
    action.begin(kind);
    while (action.active) {
      t += dt;
      const out = action.update(dt);
      if (out.pin) {
        assert.equal(pinned, null, "once");
        assert.equal(out.pin, kind);
        pinned = t;
      }
      if (out.release) released = t;
    }
    assert.ok(Math.abs(pinned - windup * motion.pin) <= dt + 1e-9, `the ring at ${pinned}`);
    assert.ok(released - pinned > 0.25, "time to hear it before it flies");
  }
  // cancelled before that, nothing was pulled
  const action = createThrowAction();
  action.begin("frag");
  assert.equal(action.update(0.05).pin, undefined);
  assert.equal(action.cancel(), "frag");

  assert.equal(PIN_SHARE, motion.pin);
  assert.ok(PIN_SHARE < COCK_SHARE);
  const at = (u) => { const { reach, pull } = throwPose("windup", u); return [reach, pull]; };
  assert.deepEqual(at(0), [0, 0]);
  assert.deepEqual(at(PIN_SHARE), [1, 0], "a finger in the ring, the ring still in");
  assert.equal(at(COCK_SHARE)[1], 1);
  assert.equal(at(1)[0], 0, "and out of the picture before the grenade goes");
  assert.equal(throwPose("stagger", 0.5).reach, 0);
});
