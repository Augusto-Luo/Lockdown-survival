// A ring of white light on whatever can be worked by hand: a drawer, a dead man's radio, a rope, a
// terminal, a gun on the floor. It comes up as the player gets near, stands on the spot the hand
// goes to, brightens on the one F means, and fills while the key is held. It says that something
// can be done there, never what comes of it. It is the size of a tennis ball lying at that spot:
// it grows and shrinks with distance, the field of view and a scope like the thing it is on.
// Drawn over the picture, not in it: bloom, rain and exposure leave it alone and it stays crisp.
// The match feeds it once a frame (src/raid/raid.js); it is placed after the camera has moved
// (src/app/runtime.js), so it does not swim when the view turns.
import { Vector3 } from "../vendor/three-r180.js";
import { REACH } from "../raid/reach.js";

const POOL = 14; // rings on screen at once
const FADE = 9; // how fast one comes and goes, per second
const ACROSS = 40; // the ring's width in the drawing below, before it is scaled
const LEAST = 8, MOST = 48; // pixels: still a ring at the edge of its range, no wall of light up close
const HAIR = 1.4; // pixels: its line gets no thinner than this
const LINE = 2.8; // that line in the drawing
const MARKUP = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <circle class="ir-glow" cx="32" cy="32" r="20"/><circle class="ir-halo" cx="32" cy="32" r="20"/>
  <circle class="ir-line" cx="32" cy="32" r="20"/><circle class="ir-arc" cx="32" cy="32" r="26" pathLength="1"/>
  <circle class="ir-dot" cx="32" cy="32" r="2.6"/></svg>`;

/** How strongly a ring shows at `distance` metres. 0..1 */
export function ringLevel(distance, focused = false) {
  if (focused) return 1;
  const k = Math.max(0, Math.min(1, (REACH.shown - distance) / (REACH.shown - REACH.full)));
  return k * 0.82;
}

/** Metres across: a tennis ball. */
export const RING_SIZE = 0.067;

/** Pixels across on a picture `height` pixels high. lens: 1 / tan(half the vertical field of view). */
export const ringPixels = (depth, height, lens) =>
  Math.max(LEAST, Math.min(MOST, (RING_SIZE * height * 0.5 * lens) / Math.max(0.05, depth)));

export function createInteractRings(context, host) {
  const layer = document.createElement("div");
  layer.className = "ir-layer";
  host.appendChild(layer);
  const slots = [];
  for (let i = 0; i < POOL; i++) {
    const el = document.createElement("div");
    el.className = "ir";
    el.innerHTML = MARKUP;
    el.style.display = "none";
    layer.appendChild(el);
    slots.push({ el, arc: el.querySelector(".ir-arc"), key: null, mark: { x: 0, y: 0, z: 0 }, level: 0, want: 0, focus: false, grown: 0, progress: 0, shown: false, drawn: -1, line: 0 });
  }
  const at = new Vector3();

  function slotFor(key) {
    let free = null;
    for (const slot of slots) {
      if (slot.key === key) return slot;
      if (!slot.key && !free) free = slot;
    }
    if (free) Object.assign(free, { key, level: 0, grown: 0, progress: 0 });
    return free;
  }

  // targets: src/raid/reach.js. focus: the one F means, or null. progress: 0..1 of its hold.
  // visible(target): whether nothing stands between the eye and it.
  function feed(targets, { eye, focus = null, progress = 0, visible = () => true }) {
    for (const slot of slots) slot.want = 0;
    for (const target of targets) {
      const { mark } = target, focused = target === focus;
      const distance = Math.hypot(mark.x - eye.x, mark.y - eye.y, mark.z - eye.z);
      const level = ringLevel(distance, focused);
      if (level <= 0 || (!focused && !visible(target))) continue;
      const slot = slotFor(target.key);
      if (!slot) continue;
      slot.want = level;
      slot.focus = focused;
      slot.progress = focused ? progress : 0;
      slot.mark.x = mark.x;
      slot.mark.y = mark.y;
      slot.mark.z = mark.z;
    }
  }

  function hide(slot) {
    if (slot.shown) slot.el.style.display = "none";
    slot.shown = false;
  }

  function update(dt) {
    const camera = context.camera;
    let ready = false, width = 0, height = 0;
    for (const slot of slots) {
      if (!slot.key) continue;
      const step = Math.min(1, dt * FADE);
      slot.level += (slot.want - slot.level) * step;
      slot.grown += ((slot.focus && slot.want ? 1 : 0) - slot.grown) * step;
      if (slot.want === 0 && slot.level < 0.02) {
        slot.key = null;
        hide(slot);
        continue;
      }
      if (!ready) {
        camera.updateMatrixWorld();
        width = layer.clientWidth;
        height = layer.clientHeight;
        ready = true;
      }
      at.set(slot.mark.x, slot.mark.y, slot.mark.z);
      const depth = -at.applyMatrix4(camera.matrixWorldInverse).z;
      at.applyMatrix4(camera.projectionMatrix);
      if (depth <= 0 || at.z > 1 || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1) {
        hide(slot);
        continue;
      }
      if (!slot.shown) {
        slot.shown = true;
        slot.el.style.display = "";
      }
      const scale = (ringPixels(depth, height, camera.projectionMatrix.elements[5]) * (0.86 + 0.14 * slot.grown)) / ACROSS;
      const line = Math.round(Math.max(LINE, HAIR / scale) * 5) / 5;
      if (line !== slot.line) {
        slot.line = line;
        slot.el.style.setProperty("--line", line);
      }
      slot.el.style.transform = `translate3d(${((at.x * 0.5 + 0.5) * width).toFixed(1)}px,${((-at.y * 0.5 + 0.5) * height).toFixed(1)}px,0) scale(${scale.toFixed(3)})`;
      slot.el.style.opacity = slot.level.toFixed(2);
      slot.el.classList.toggle("on", slot.focus);
      const drawn = Math.round(slot.progress * 200) / 200;
      if (drawn !== slot.drawn) {
        slot.drawn = drawn;
        slot.arc.style.strokeDashoffset = String(1 - drawn);
        slot.arc.style.opacity = drawn > 0 ? "1" : "0";
      }
    }
  }

  return {
    feed, update,
    // Nothing can be worked just now: whatever is up goes out.
    clear() { for (const slot of slots) slot.want = 0; },
    get shown() { return slots.filter((slot) => slot.shown).map((slot) => ({ key: slot.key, level: +slot.level.toFixed(2), focus: slot.focus, progress: slot.progress })); },
    dispose() { layer.remove(); },
  };
}
