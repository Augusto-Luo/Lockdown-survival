// The room changes its mode: the whole lobby is squeezed and sheared out of shape and slabs fall
// over it with the mode's name printed on them, one character a slab. The slabs then draw in to a
// band that keeps the name up while the lobby springs back in its new look behind it, and drop
// away. About a second, for every player in the room. Slab timings and easing as in
// src/ui/shutter.js; transforms and clip-paths only, and nothing here takes the pointer.
// (the type snaps into shape 0.4 s in, on the loudest moment of the cue: src/audio/interface-clips.js)
const T = { in: 150, enter: 125, stagger: 30, swap: 370, type: 300, snap: 400, out: 620, exit: 150, leave: 1010, drop: 110, end: 1200 };
const EASE = "cubic-bezier(.7,0,.2,1)";
const HOLD = 1200; // reduced motion: how long the still band stays
// What a slab shows: nothing yet, all of itself, the band (as high as .lb-face in lobby-rail.css), gone
const ABOVE = "inset(0 0 100% 0)", FULL = "inset(0 0 0 0)";
const BAND = "inset(calc(50% - var(--band) / 2) 0 calc(50% - var(--band) / 2) 0)";
const GONE = "inset(calc(50% + var(--band) / 2) 0 calc(50% - var(--band) / 2) 0)";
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

  // One slab for each character of the name; a Latin word ("3V3") keeps together on a wider one.
  // The code runs across all of them, so every slab holds the whole line and shows its own part.
  function faces({ name, code, facts }) {
    const cells = name.toUpperCase().match(/[A-Z0-9]+|[^\sA-Z0-9]/g);
    const widths = cells.map((cell) => (cell.length > 1 ? 1.7 : 1));
    const all = widths.reduce((sum, width) => sum + width, 0);
    let before = 0;
    return {
      columns: widths.map((width) => `${width}fr`).join(" "),
      html: cells.map((cell, index) => {
        const at = before / widths[index], span = all / widths[index];
        before += widths[index];
        return `<ax-slab><div class="lb-face">
          ${cell.length > 1 ? `<b class="latin"><u>${cell}</u></b>` : `<b>${cell}</b>`}
          <em style="left:${(-100 * at).toFixed(3)}%;width:${(100 * span).toFixed(3)}%"><s style="--n:${code.length}">${code}</s></em>
          <small>${facts[index] || ""}</small></div></ax-slab>`;
      }).join(""),
    };
  }

  // mode: { id, name, code, facts: a few words for each slab }. swap(): change the look; called once, while nothing shows.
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
    layer.setAttribute("aria-label", `模式切换：${mode.name}`);
    const { columns, html } = faces(mode);
    layer.innerHTML = `<div class="lb-shift-slabs" style="grid-template-columns:${columns}">${html}</div>
      ${still ? "" : `<div class="lb-shift-tears" aria-hidden="true">${Array.from({ length: 6 }, () => `<ax-tear style="top:${(4 + Math.random() * 90).toFixed(1)}%;height:${(3 + Math.random() * 26).toFixed(0)}px"></ax-tear>`).join("")}</div>`}`;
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
      const from = clips[index] && clips[index] !== "none" ? clips[index] : ABOVE;
      slab.animate([
        { clipPath: from, offset: 0 },
        { clipPath: from, offset: at(T.in), easing: EASE },
        { clipPath: FULL, offset: at(T.in + T.enter) },
        { clipPath: FULL, offset: at(T.out), easing: EASE },
        { clipPath: BAND, offset: at(T.out + T.exit) },
        { clipPath: BAND, offset: at(T.leave - T.stagger), easing: EASE },
        { clipPath: GONE, offset: at(T.leave - T.stagger + T.drop) },
        { clipPath: GONE, offset: 1 },
      ], { duration: T.end, fill: "both" });
      // the character comes down with its slab, drawn out long, and snaps into shape
      slab.querySelector("b").animate([
        { transform: "translateY(-60%) scaleY(3.4)", offset: 0 },
        { transform: "translateY(-60%) scaleY(3.4)", offset: (T.type - 60) / T.end, easing: "cubic-bezier(.6,0,.9,.4)" },
        { transform: "scaleY(.82)", offset: T.snap / T.end, easing: "ease-out" },
        { transform: "scaleY(1.05)", offset: (T.snap + 50) / T.end, easing: "ease-in-out" },
        { transform: "none", offset: (T.snap + 100) / T.end },
        { transform: "none", offset: 1 },
      ], { duration: T.end, fill: "both" });
    });
    // the code shoots across under it, the same line on every slab
    for (const line of layer.querySelectorAll(".lb-face s")) {
      line.animate([
        { transform: "translateX(104%)", offset: 0 },
        { transform: "translateX(104%)", offset: T.type / T.end, easing: "cubic-bezier(.1,.8,.2,1)" },
        { transform: "none", offset: (T.snap + 110) / T.end },
        { transform: "none", offset: 1 },
      ], { duration: T.end, fill: "both" });
    }
    // torn lines run across while the picture gives way, and again as it comes back
    [...layer.querySelectorAll("ax-tear")].forEach((tear, index) => {
      const way = index % 2 ? -1 : 1;
      const cross = [{ transform: `translateX(${-101 * way}%)` }, { transform: `translateX(${101 * way}%)` }];
      tear.animate(cross, { duration: 210, delay: 20 + index * 24, easing: "steps(7, end)", fill: "both" });
      later(() => tear.animate(cross, { duration: 230, delay: index * 22, easing: "steps(7, end)", fill: "both" }), T.out + 60);
    });
    later(swap, T.swap);
    later(stop, T.end + 20);
  }

  return { play, stop, get playing() { return Boolean(run); } };
}
