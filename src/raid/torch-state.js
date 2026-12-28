// The torch in a hunter's hand as numbers: on or off, how bright, how far it points off. Pure
// arithmetic, no lights and no input, so it runs in Node unit tests; torches.js draws it.
// It never runs out. What happens to its owner can shake it (BOUNTY.torch): it strobes, swings off
// or goes dim, one disturbance at a time, never below `floor`, always by itself, and then it has
// `immune` seconds of peace.
import { BOUNTY } from "../match/bounty-config.js";

const DEG = Math.PI / 180;

export function createTorchState({ tune = BOUNTY.torch, rng = Math.random } = {}) {
  const between = ([least, most]) => least + rng() * (most - least);
  const state = { on: false, level: 0, yaw: 0, pitch: 0, disturbed: false };
  let strobe = null, swing = null, dim = null, peace = 0;

  function disturb(what, share = 1) {
    for (const kind of what.split("+")) {
      if (kind === "strobe") strobe = { left: between(tune.strobe), flip: 0, low: false };
      else if (kind === "dim") dim = { t: 0 };
      else if (kind === "swing") {
        const angle = rng() * Math.PI * 2, off = between(tune.swing.degrees) * DEG * share;
        swing = { t: 0, yaw: Math.cos(angle) * off, pitch: Math.sin(angle) * off * 0.6 };
      }
    }
    state.disturbed = true;
  }

  return {
    state,
    toggle(on = !state.on) {
      state.on = on;
      return on;
    },
    // Something happened to whoever holds it: "fire", "hurt", "jump", "land" ({ speed }), "roar" ({ near }).
    // True when it shook the light.
    event(kind, { speed = 0, near = 1 } = {}) {
      const rule = tune[kind];
      if (!rule || !state.on || state.disturbed || peace > 0) return false;
      const chance = kind === "land" && speed >= rule.hardSpeed ? rule.hard : kind === "roar" ? rule.far + (rule.chance - rule.far) * near : rule.chance;
      if (rng() >= chance) return false;
      disturb(rule.does[Math.floor(rng() * rule.does.length)]);
      return true;
    },
    // True when running shook it this frame.
    update(dt, { sprinting = false } = {}) {
      let shook = false;
      peace = Math.max(0, peace - dt);
      if (sprinting && state.on && !state.disturbed && !peace && rng() < 1 - (1 - tune.sprint.chance) ** dt) {
        disturb(tune.sprint.does[0]);
        shook = true;
      }
      let level = 1;
      state.yaw = state.pitch = 0;
      if (strobe) {
        strobe.left -= dt;
        if ((strobe.flip -= dt) <= 0) {
          strobe.low = !strobe.low;
          strobe.flip = 0.03 + rng() * 0.07;
        }
        if (strobe.low) level = tune.floor;
        if (strobe.left <= 0) strobe = null;
      }
      if (dim) {
        dim.t += dt;
        const k = dim.t / tune.dim;
        if (k >= 1) dim = null;
        else level = Math.min(level, 1 - 0.7 * Math.min(1, k / 0.12, (1 - k) / 0.45));
      }
      if (swing) {
        swing.t += dt;
        // out in a tenth of a second, back on a soft spring
        const out = Math.min(1, swing.t / 0.1), k = Math.max(0, swing.t - 0.1) / tune.swing.back;
        if (k >= 1) swing = null;
        else {
          const off = k ? (1 - k) ** 2 * Math.cos(k * 5) : out;
          state.yaw = swing.yaw * off;
          state.pitch = swing.pitch * off;
        }
      }
      if (state.disturbed && !strobe && !dim && !swing) {
        state.disturbed = false;
        peace = tune.immune;
      }
      state.level = state.on ? Math.max(tune.floor, Math.min(1, level)) : 0;
      return shook;
    },
    reset() {
      strobe = swing = dim = null;
      peace = 0;
      Object.assign(state, { on: false, level: 0, yaw: 0, pitch: 0, disturbed: false });
    },
  };
}
