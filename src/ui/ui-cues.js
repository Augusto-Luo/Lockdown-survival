// Which sound an interface action makes: exactly one. Screens say what happened (`cue`, `state`,
// `enter`); this decides, and emits a single `ui:cue` for the audio module to play
// (src/audio/interface-clips.js).
//
// Three faults this is built against, all of them "one action, wrong number of sounds":
//   1. A setter or an observer writes the value that is already there. `state` compares: only a
//      real change makes a sound, and the first value it hears of is where it starts from.
//   2. The click's own sound swallows the one that should follow it. Nothing is throttled against
//      anything: what one action asks for is collected until the action's task is over, and the
//      most telling cue wins (a click that opens a panel is an opening, not a click and an opening).
//   3. A re-render under a still pointer makes the browser report a new element under it. A hover
//      counts only when the pointer itself has moved, and only onto something else than before.

// What a cue tells, least to most.
export const CUE_RANK = { hover: 0, click: 1, pick: 2, close: 3, unready: 3, ready: 4, open: 5, mode: 6 };
const HOVER_GAP = 60; // ms between two hover ticks
const HOVER_HOLD = 90; // a tick this soon after an action belongs to it
const STILL = 0.75; // px: less than this is not the pointer moving

export function createCueDispatcher({ play, now = () => performance.now(), defer = (run) => setTimeout(run, 0) }) {
  const values = new Map();
  let waiting = null, actionAt = -Infinity, hoverAt = -Infinity;
  let point = null, over = null;

  function flush() {
    const cue = waiting, at = now();
    waiting = null;
    if (cue === "hover") {
      if (at - hoverAt < HOVER_GAP || at - actionAt < HOVER_HOLD) return;
      hoverAt = at;
    } else actionAt = at;
    play(cue);
  }

  const api = {
    cue(name) {
      if (!Object.hasOwn(CUE_RANK, name)) return false;
      if (waiting === null) defer(flush);
      if (waiting === null || CUE_RANK[name] > CUE_RANK[waiting]) waiting = name;
      return true;
    },
    // `key` now reads `value`. cue: a name, or (value, before) => name. True when it changed.
    state(key, value, cue) {
      const known = values.has(key), before = values.get(key);
      values.set(key, value);
      if (!known || Object.is(before, value)) return false;
      const name = typeof cue === "function" ? cue(value, before) : cue;
      if (name) api.cue(name);
      return true;
    },
    // The next value of these keys is a starting point again (a screen opened, another player).
    forget(prefix) {
      for (const key of [...values.keys()]) if (key.startsWith(prefix)) values.delete(key);
    },
    // The pointer is at x, y.
    pointer(x, y) {
      point = { x, y };
    },
    // The browser says the pointer is over `target` (a name for the control, or null for none).
    enter(target, x, y) {
      const moved = point !== null && Math.hypot(x - point.x, y - point.y) >= STILL;
      const fresh = target !== over;
      point = { x, y };
      over = target;
      return Boolean(target) && fresh && moved && api.cue("hover");
    },
  };
  return api;
}

// The page's one dispatcher. Cues other modules ask for by event (the countdown's ticks, the
// inventory) go through it too, so they cannot double an action's sound either.
export function uiCues(context) {
  if (context.uiCues) return context.uiCues;
  const cues = createCueDispatcher({ play: (cue) => context.events.emit("ui:cue", { cue }) });
  context.uiCues = cues;
  context.events.on("ui:click", () => cues.cue("click"));
  context.events.on("ui:hover", () => cues.cue("hover"));
  // capture: the position has to be known whatever a screen does with the event
  window.addEventListener("pointermove", (event) => cues.pointer(event.clientX, event.clientY), { capture: true, passive: true });
  return cues;
}

// A control's name: the same button drawn again keeps it.
export function controlName(button) {
  if (!button) return null;
  const data = Object.entries(button.dataset).filter(([key]) => key !== "state" && key !== "me").map(([key, value]) => `${key}=${value}`);
  return `${button.id}|${data.join("&") || button.textContent.trim()}`;
}

// Hover ticks for every button under `root`. On pointerover, which comes before the pointermove
// that carried it there: that is how a real entry is told from a re-render.
export function wireHover(root, cues) {
  root.addEventListener("pointerover", (event) => {
    const button = event.target.closest?.("button");
    cues.enter(button && root.contains(button) && !button.disabled ? controlName(button) : null, event.clientX, event.clientY);
  });
}
