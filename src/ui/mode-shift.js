// The room changes its mode: the whole lobby is squeezed and sheared out of shape, slabs in the
// new mode's colour close over it, the mode's name is stamped on them, and the lobby springs back
// in its new look. About a second, for every player in the room. Slab timings and easing as in
// src/ui/shutter.js; transforms and clip-paths only, and nothing here takes the pointer.
// (the stamp lands 0.4 s in, on the loudest moment of the cue: src/audio/interface-clips.js)
const T = { in: 150, enter: 125, stagger: 30, swap: 370, stamp: 340, out: 620, exit: 180, leave: 1100, end: 1200 };
const EASE = "cubic-bezier(.7,0,.2,1)";
const COLS = 4;
const HOLD = 1200; // reduced motion: how long the still stamp stays
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The lobby under the slabs: [ms, transform, easing to the next]
const WARP = [
  [0, "none", "ease-out"],
  [50, "scale(1.02, .97) skewX(-1.5deg)", "cubic-bezier(.4,0,.7,.5)"],
  [250, "translateX(-3%) scale(.93, .3) skewX(-18deg)", "linear"],
  [620, "translateX(3%) scale(1.08, .42) skewX(14deg)", "cubic-bezier(.1,.7,.3,1)"],
  [830, "scale(.975, 1.05) skewX(-4.5deg)", "ease-in-out"],
  [970, "scale(1.008, .985) skewX(1.6deg)", "ease-in-out"],
  [1130, "none", "linear"],
];

// root: the lobby. warp: the element inside it that holds everything drawn.
export function createModeShift(root, warp) {
  let run = null;

  function stop() {
    if (!run) return;
    run.timers.forEach(clearTimeout);
    run.animation?.cancel();
    run.layer.remove();
    root.classList.remove("lb-shifting");
    run = null;
  }

  // mode: { id, name, code, line }. swap(): change the look; called once, while nothing shows.
  function play(mode, swap) {
    // A second change while the first is still playing goes on from the shape the lobby is in.
    const bent = run?.animation ? getComputedStyle(warp).transform : "none";
    const clips = run ? [...run.layer.querySelectorAll("ax-slab")].map((slab) => getComputedStyle(slab).clipPath) : [];
    stop();
    const still = calm();
    const layer = document.createElement("div");
    layer.className = `lb-shift${still ? " still" : ""}`;
    layer.dataset.look = mode.id;
    layer.setAttribute("role", "status");
    layer.innerHTML = `
      ${still ? "" : `<div class="lb-shift-slabs" aria-hidden="true">${"<ax-slab></ax-slab>".repeat(COLS)}</div>
      <div class="lb-shift-tears" aria-hidden="true">${Array.from({ length: 6 }, () => `<ax-tear style="top:${(4 + Math.random() * 90).toFixed(1)}%;height:${(3 + Math.random() * 26).toFixed(0)}px"></ax-tear>`).join("")}</div>`}
      <div class="lb-stamp"><span>模式切换 // MODE SHIFT</span><b>${mode.name}</b><em>${mode.code}</em><small>${mode.line}</small></div>`;
    root.append(layer);
    const timers = [], later = (run, ms) => timers.push(setTimeout(run, ms));
    run = { layer, timers, animation: null };
    if (still) {
      swap();
      later(stop, HOLD);
      return;
    }
    root.classList.add("lb-shifting");
    run.animation = warp.animate(WARP.map(([ms, transform, easing], index) => ({ transform: index ? transform : bent, easing, offset: ms / T.end })).concat({ transform: "none", offset: 1 }), { duration: T.end });
    [...layer.querySelectorAll("ax-slab")].forEach((slab, index) => {
      const at = (ms) => (ms + index * T.stagger) / T.end;
      const from = clips[index] && clips[index] !== "none" ? clips[index] : "inset(0 0 100% 0)";
      slab.animate([
        { clipPath: from, offset: 0 },
        { clipPath: from, offset: at(T.in), easing: EASE },
        { clipPath: "inset(0 0 0 0)", offset: at(T.in + T.enter) },
        { clipPath: "inset(0 0 0 0)", offset: at(T.out), easing: EASE },
        { clipPath: "inset(100% 0 0 0)", offset: at(T.out + T.exit) },
        { clipPath: "inset(100% 0 0 0)", offset: 1 },
      ], { duration: T.end, fill: "both" });
    });
    // torn lines run across while the picture gives way, and again as it comes back
    [...layer.querySelectorAll("ax-tear")].forEach((tear, index) => {
      const way = index % 2 ? -1 : 1;
      const cross = [{ transform: `translateX(${-101 * way}%)` }, { transform: `translateX(${101 * way}%)` }];
      tear.animate(cross, { duration: 210, delay: 20 + index * 24, easing: "steps(7, end)", fill: "both" });
      later(() => tear.animate(cross, { duration: 230, delay: index * 22, easing: "steps(7, end)", fill: "both" }), T.out + 60);
    });
    const stamp = layer.querySelector(".lb-stamp");
    stamp.animate([
      { opacity: 0, transform: "rotate(-3deg) scale(1.7)", offset: 0 },
      { opacity: 0, transform: "rotate(-3deg) scale(1.7)", offset: T.stamp / T.end, easing: "cubic-bezier(.6,0,1,.6)" },
      { opacity: 1, transform: "rotate(-3deg)", offset: (T.stamp + 65) / T.end },
      { opacity: 1, transform: "rotate(-3deg) translateY(4px)", offset: (T.stamp + 95) / T.end },
      { opacity: 1, transform: "rotate(-3deg)", clipPath: "inset(-20px)", offset: (T.stamp + 130) / T.end },
      { opacity: 1, transform: "rotate(-3deg)", clipPath: "inset(-20px)", offset: T.leave / T.end, easing: EASE },
      { opacity: 1, transform: "rotate(-3deg)", clipPath: "inset(-20px -20px -20px 102%)", offset: 1 },
    ], { duration: T.end, fill: "both" });
    later(swap, T.swap);
    later(stop, T.end + 20);
  }

  return { play, stop, get playing() { return Boolean(run); } };
}
