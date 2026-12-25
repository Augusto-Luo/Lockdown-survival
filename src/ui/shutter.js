// The print-slab shutter: vertical slabs fall from the top and cover the screen, the caller swaps
// what is behind them, and the slabs keep falling out of the bottom. Timings and the easing are
// those of "Marathon Skin for DeepSeek Harness" (MIT, licenses/marathon-skin-MIT.txt).
//
//   const cover = shutter(host, { cols: 3, faces: [...] });
//   await cover.covered;   // the screen is hidden
//   ...swap...
//   await cover.open();    // slabs leave; resolves when the layer is gone
const TIMING = { 4: [150, 90, 180], 3: [120, 45, 135], 2: [75, 30, 105], 1: [60, 15, 90] }; // enter, hold, exit
const STAGGER = 30;
const EASE = "cubic-bezier(.7,0,.2,1)";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

let running = null;

// faces: one per column, cycled: { color?, kind?: "dither" | "grid", text?, big? }
// `big` prints a large numeral on the slab, `text` a small caption.
export function shutter(host, { cols = 3, faces = [{}], hold = 0 } = {}) {
  running?.finish();
  const quiet = calm();
  if (quiet) cols = 1;
  const scale = quiet ? 0.6 : 1;
  const [enter, rest, exit] = TIMING[cols].map((value) => Math.round(value * scale));
  const stagger = quiet ? 0 : STAGGER;
  const layer = document.createElement("div");
  layer.className = "ax-shutter";
  layer.setAttribute("aria-hidden", "true");
  layer.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  const slabs = Array.from({ length: cols }, (_, index) => {
    const face = faces[index % faces.length] || {};
    const slab = document.createElement("i");
    const colour = face.color || "var(--ax-ink)";
    slab.style.setProperty("--ax-slab", colour);
    slab.style.color = face.ink || "var(--ax-ink)";
    if (face.kind) slab.className = face.kind;
    else slab.style.background = colour;
    if (face.kind === "grid") slab.style.color = face.ink || "var(--ax-paper)";
    if (face.big) slab.insertAdjacentHTML("beforeend", `<b>${face.big}</b>`);
    if (face.text) slab.insertAdjacentHTML("beforeend", `<span>${face.text}</span>`);
    slab.style.clipPath = "inset(0 0 100% 0)";
    layer.append(slab);
    return slab;
  });
  host.append(layer);
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    layer.remove();
    if (running === api) running = null;
  };
  for (const [index, slab] of slabs.entries()) {
    slab.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }], { duration: enter, delay: index * stagger, easing: EASE, fill: "both" });
  }
  const covered = wait(enter + (cols - 1) * stagger + rest + hold);
  const api = {
    covered,
    finish,
    async open() {
      await covered;
      if (done) return;
      for (const [index, slab] of slabs.entries()) {
        slab.animate([{ clipPath: "inset(0)" }, { clipPath: "inset(100% 0 0 0)" }], { duration: exit, delay: index * stagger, easing: EASE, fill: "both" });
      }
      await wait(exit + (cols - 1) * stagger + 32);
      finish();
    },
  };
  running = api;
  return api;
}

// Cover, run `swap` while covered, uncover.
export async function shutterSwap(host, options, swap) {
  const cover = shutter(host, options);
  await cover.covered;
  try {
    await swap();
  } finally {
    await cover.open();
  }
}

// Text locks left to right; the unlocked tail shows random glyphs. For the Latin caption lines
// only: the real text is the element's label throughout.
const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/%+";
export function decode(element, text, ms = 260) {
  if (!element) return;
  element.setAttribute("aria-label", text);
  if (calm()) {
    element.textContent = text;
    return;
  }
  const start = performance.now();
  const step = () => {
    const locked = Math.floor(Math.min(1, (performance.now() - start) / ms) * text.length);
    element.textContent = text.slice(0, locked) + [...text.slice(locked)].map((c) => (c === " " ? " " : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
    if (locked < text.length) setTimeout(step, 33);
  };
  step();
}
