import test from "node:test";
import assert from "node:assert/strict";
import { createInput } from "../src/input/input.js";

// Separate lock requests from the browser's asynchronous success and exit notifications.
function controls(t) {
  const canvas = new EventTarget(), win = new EventTarget(), doc = new EventTarget();
  const hints = [], events = [];
  let requests = 0, releases = 0;
  canvas.focus = () => {};
  canvas.requestPointerLock = () => { requests++; };
  doc.hasFocus = () => true;
  doc.getElementById = () => ({ appendChild: (el) => hints.push(el) });
  doc.createElement = () => ({});
  doc.exitPointerLock = () => { releases++; };
  for (const [key, value] of Object.entries({
    document: doc,
    navigator: { userActivation: { isActive: false } },
    addEventListener: win.addEventListener.bind(win),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const input = createInput({
    renderer: { domElement: canvas },
    events: { emit(type) {
      events.push(type);
      if (type === "input:interrupt") input.setGameplay(false);
    } },
  });
  return {
    input, canvas, events, hint: hints[0],
    get requests() { return requests; },
    get releases() { return releases; },
    lock(value) {
      doc.pointerLockElement = value ? canvas : null;
      doc.dispatchEvent(new Event("pointerlockchange"));
    },
    mouse(button) { canvas.dispatchEvent(Object.assign(new Event("mousedown"), { button })); },
    key(code) { win.dispatchEvent(Object.assign(new Event("keydown"), { code })); },
    blur() { win.dispatchEvent(new Event("blur")); },
  };
}

test("a panel immediately drops held inputs, then restores capture without firing", (t) => {
  const c = controls(t), { input } = c;
  input.requestLock(); // deployment gesture, before play
  c.lock(true);
  input.setGameplay(true);
  c.mouse(0);
  c.mouse(2);
  c.key("KeyW");
  input.update(0.016);
  assert.ok(input.fire && input.ads && input.move.y);
  input.setGameplay(false);
  assert.equal(c.releases, 1);
  assert.ok(!input.fire && !input.ads && !input.move.y && !input.pressed("fire"));
  c.lock(false);
  c.key("KeyW");
  c.key("KeyM");
  assert.ok(input.pressed("map"));
  input.setGameplay(true);
  assert.equal(c.requests, 2);
  c.lock(true);
  input.update(0.016);
  assert.ok(!input.fire && !input.ads && !input.move.y && !input.pressed("map"));
  assert.ok(!c.events.includes("input:interrupt"));
});

test("browser denial displays a hint and consumes the first click for recapture", async (t) => {
  const c = controls(t), { input } = c;
  input.setGameplay(true);
  assert.equal(c.hint.hidden, false);
  c.mouse(0);
  c.lock(true);
  input.setGameplay(false);
  c.lock(false);
  c.canvas.requestPointerLock = () => Promise.reject(new Error("user gesture required"));
  input.setGameplay(true);
  await Promise.resolve();
  assert.equal(c.hint.hidden, false);
  assert.equal(input.mode, "lock");
  c.canvas.requestPointerLock = () => {};
  c.mouse(0);
  c.lock(true);
  input.update(0.016);
  assert.ok(!input.fire && c.hint.hidden);
});

test("late capture cannot steal the cursor from UI, quick reopen waits for exit", (t) => {
  const c = controls(t), { input } = c;
  input.setGameplay(true);
  c.mouse(0);
  input.setGameplay(false);
  c.lock(true);
  assert.equal(c.releases, 1);
  c.lock(false);
  input.setGameplay(true);
  c.mouse(0);
  c.lock(true);
  input.setGameplay(false);
  input.setGameplay(true);
  c.mouse(0);
  input.update(0.016);
  assert.ok(!input.fire);
  assert.equal(c.requests, 2);
  c.lock(false);
  assert.equal(c.requests, 3);
  c.lock(true);
  assert.ok(input.locked && input.gameplay);
  assert.ok(!c.events.includes("input:interrupt"));
});

test("browser unlock and window blur interrupt once per session, including a held wheel", (t) => {
  const c = controls(t), { input } = c;
  input.setGameplay(true);
  c.mouse(0);
  c.lock(true);
  c.key("Digit4");
  c.lock(false);
  assert.ok(!input.gameplay && !input.down("use_item"));
  input.setGameplay(true);
  c.lock(true);
  c.blur();
  c.lock(false);
  assert.equal(c.releases, 1);
  assert.ok(!input.gameplay && c.hint.hidden);
  assert.equal(c.events.filter((name) => name === "input:interrupt").length, 2);
});
