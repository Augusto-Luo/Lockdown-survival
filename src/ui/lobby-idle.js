// What the lobby does while nobody touches it: a few lines of data tick by at the edges, a frame
// line flickers, now and then a slice of the picture slips. One of them at a time, seconds apart
// and never evenly, on decoration only, and not at all while a popover is open, the pointer or
// the keyboard is in use, the page is hidden or the system asks for less motion. Every effect is
// an animation of transform, opacity or clip-path that ends by itself: between them nothing runs.
const REST = [2600, 6800]; // ms between two effects
const QUIET = 3000; // ms without input before the first
const HEX = "0123456789ABCDEF";
const pick = (list) => list[(Math.random() * list.length) | 0];
const between = (from, to) => from + Math.random() * (to - from);
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// root: the lobby. idle(): may something move now? glitch(): slip a slice of the portrait.
export function createLobbyIdle(root, { idle, glitch }) {
  const lanes = [...root.querySelectorAll(".lb-lane")], edges = [...root.querySelectorAll(".lb-edge")];
  const words = [...root.querySelectorAll(".lb-word")];
  let timer = 0, touched = 0;
  const touch = () => { touched = performance.now(); };
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) window.addEventListener(type, touch, { capture: true, passive: true });

  const EFFECTS = {
    // a column of figures steps upward through its lane and is gone
    data() {
      const lane = pick(lanes), rows = 5 + ((Math.random() * 6) | 0);
      lane.textContent = Array.from({ length: rows }, () => Array.from({ length: 6 }, () => HEX[(Math.random() * 16) | 0]).join("")).join("\n");
      lane.animate([
        { opacity: 0, transform: "translateY(0)" },
        { opacity: 0.7, offset: 0.12 },
        { opacity: 0.7, offset: 0.8 },
        { opacity: 0, transform: `translateY(${-rows * 14}px)` },
      ], { duration: between(900, 1500), easing: `steps(${rows * 2}, end)` });
    },
    // a stretch of a frame line lights up, stutters and goes out
    edge() {
      const edge = pick(edges);
      edge.style.setProperty("--from", `${between(0, 70).toFixed(0)}%`);
      edge.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 0.15, offset: 0.22 }, { opacity: 0.9, offset: 0.34 }, { opacity: 0, offset: 0.5 }, { opacity: 0.6, offset: 0.62 }, { opacity: 0 }], { duration: between(280, 460), easing: "steps(1, end)" });
    },
    slip() {
      const top = between(10, 60), slice = `inset(${top.toFixed(0)}% 0 ${(100 - top - between(10, 22)).toFixed(0)}% 0)`;
      const word = pick(words), shift = between(6, 14) * pick([-1, 1]);
      word.animate([{ clipPath: slice, translate: `${shift}px 0` }, { clipPath: "inset(0)", translate: `${-shift / 2}px 0`, offset: 0.45 }, { clipPath: "inset(0)", translate: "0 0" }], { duration: 170, easing: "steps(1, end)" });
      glitch();
    },
  };

  function next() {
    timer = setTimeout(() => {
      if (!document.hidden && !calm() && idle() && performance.now() - touched > QUIET) EFFECTS[pick(["data", "data", "data", "edge", "edge", "slip"])]();
      next();
    }, between(...REST));
  }
  return {
    start() {
      if (timer) return;
      touch();
      next();
    },
    stop() {
      clearTimeout(timer);
      timer = 0;
    },
    play: (name) => EFFECTS[name]?.(), // for a look at one of them
  };
}
