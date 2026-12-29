// A grenade throw as a timeline: wind-up (the ring, then the arm), release, stagger, recovery. Pure: the raid
// flow advances it every frame, tosses the grenade on the release frame and keeps the gun down
// until it ends; the arm that does it is drawn by throw-view.js. The legs are left alone: a throw
// costs no speed and can be made at a sprint or in the air. Numbers in BOUNTY.throwables.motion.
import { BOUNTY } from "../match/bounty-config.js";

export const THROW_PHASES = ["windup", "stagger", "recovery"];
export const THROW_PHASE_NAMES = { windup: "拉环", stagger: "出手硬直", recovery: "收手" };

export function throwTimeline(kind, motion = BOUNTY.throwables.motion) {
  const windup = motion.windup[kind] ?? motion.windup.flashbang;
  return { windup, stagger: motion.stagger, recovery: motion.recovery, total: windup + motion.stagger + motion.recovery };
}

export function createThrowAction(motion = BOUNTY.throwables.motion) {
  let current = null;

  function phaseAt(t, timeline) {
    if (t < timeline.windup) return "windup";
    if (t < timeline.windup + timeline.stagger) return "stagger";
    if (t < timeline.total) return "recovery";
    return null;
  }

  return {
    get current() { return current; },
    get active() { return Boolean(current); },
    get phase() { return current?.phase || null; },
    // 0..1 through the whole throw.
    get progress() { return current ? Math.min(1, current.t / current.timeline.total) : 0; },
    begin(kind) {
      if (current || !kind) return null;
      const timeline = throwTimeline(kind, motion);
      current = { kind, t: 0, timeline, phase: "windup", pulled: false, released: false };
      return current;
    },
    // Returns { pin: kind } on the one frame the ring comes out, { release: kind } on the one the
    // grenade leaves the hand, { done: true } when the gun is back up, otherwise {}. A long frame can
    // do them all.
    update(dt) {
      if (!current) return {};
      const out = {};
      current.t += Math.max(0, dt);
      if (!current.pulled && current.t >= current.timeline.windup * motion.pin) {
        current.pulled = true;
        out.pin = current.kind;
      }
      if (!current.released && current.t >= current.timeline.windup) {
        current.released = true;
        out.release = current.kind;
      }
      const phase = phaseAt(current.t, current.timeline);
      if (!phase) {
        out.done = true;
        out.kind = current.kind;
        current = null;
      } else current.phase = phase;
      return out;
    },
    // Only a throw still in its wind-up can be called off; the grenade stays in the pack.
    cancel() {
      if (!current) return null;
      const cancelled = current.released ? null : current.kind;
      current = null;
      return cancelled;
    },
  };
}
