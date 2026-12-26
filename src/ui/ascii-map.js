// The pictures behind the entrance, as ASCII: one canvas of small glyph cells (about 5.5 px wide,
// 260 and more to a row) stamped from a glyph atlas. The sources are plates in public/ui: frames
// of the game itself (the garrison's Boss squad, the relay tower, the bunker hall) and the
// top-down plate of the campus. What a plate becomes is decided once per size, in `analyseScene`
// for a rendered frame and in `analysePlan` for the map.
//
// What a cell shows is a function of the cell and the elapsed time alone (`createReveal`): the
// picture prints in four slabs from the top, each cell coming out of grey static, flashing as it
// locks and settling from a coarse ramp to the full one, with a few glitches on the way (rows
// tearing sideways, a slab splitting into violet and lime copies, a block of wrong glyphs that is
// corrected last). Only cells whose glyph changed are stamped, so a frame costs what moved in
// it, and once a picture has settled nothing runs at all. At rest two things happen, each on a
// timer: a short glitch burst, and some seconds after it the next plate prints over the one that
// is there, by the same reveal (`before`: what a cell shows until the head reaches it).
//
// The integer hash, the clumped ordering and the scramble alphabet are those of
// src/zone-intro.js of marathon-like-deepseek-harness-skin; the tear is its `acid-term-tear`
// keyframe in cells. MIT, Copyright (c) 2026 yasneg616 (licenses/marathon-skin-MIT.txt).

// Atlas rows. Names say where a colour is used in the settled picture.
export const INK = Object.freeze({ deep: 0, ground: 1, lime: 2, acid: 3, paper: 4, muted: 5, violet: 6, dusk: 7, noise: 8 });
const COLOURS = ["#2c3b02", "#4f6a02", "#86b203", "#c1fe04", "#ececE8", "#8c8f8d", "#7957ff", "#4a36ad", "#565a5b"];
const GROUND = "#0b0c0d";
const MONO = '"Industrial SIGNAL", "IBM Plex Mono", Consolas, monospace';
const FIRST = 32, GLYPHS = 95; // printable ASCII; a glyph's index is its code minus 32
const glyphOf = (char) => char.charCodeAt(0) - FIRST;
const code = (ink, glyph) => (glyph ? (ink << 7) | glyph : 0);
const SCRAMBLE = [..."ABCDEFGHJKLMNPRSTUVWXYZ0123456789#/%+"].map(glyphOf);
const WRONG = [..."0123456789ABCDEF#/%+=?"].map(glyphOf);
// From sparse to dense; the order actually used is measured from the atlas (`ramp`).
const RAMP = " .`',:;-~\"^_=+*%#&$@XKNBWM08";
const HEAD = glyphOf("=");

export const REVEAL = Object.freeze({
  slabs: 4, stagger: 0.1, // the print-slab shutter's four columns and a stagger of its kind
  head: 1.15, // one slab's head, top to bottom, on cubic-bezier(.7,0,.2,1)
  headGlow: 0.05, lagMin: 0.05, lag: 0.36, // static behind the head before a cell locks
  flash: 0.06, settle: 0.22, // a locked cell: hot, then coarse, then the full ramp
  ui: 2.0, // the title may print in over it from here
  fix: 2.62, fixSweep: 0.3, fixFlash: 0.08, // the wrong block is corrected left to right
  end: 3.05,
});
export const BURST = Object.freeze({ end: 0.4, every: [6, 10] });
// The next plate prints over this one so many seconds after the burst.
export const CAROUSEL = Object.freeze({ after: [5, 8] });

function hash(a, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// cubic-bezier(.7,0,.2,1), both ways: progress at a time fraction, and the time fraction at
// which a progress is reached.
const SHUTTER = (() => {
  const N = 512, forward = new Float32Array(N + 1), inverse = new Float32Array(N + 1);
  const at = (t, p1, p2) => 3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  let fx = 0, fy = 0;
  for (let step = 0, t = 0; step <= 8192; step++, t = step / 8192) {
    const x = at(t, 0.7, 0.2), y = at(t, 0, 1);
    while (fx <= N && fx / N <= x) forward[fx++] = y;
    while (fy <= N && fy / N <= y) inverse[fy++] = x;
  }
  for (; fx <= N; fx++) forward[fx] = 1;
  for (; fy <= N; fy++) inverse[fy] = 1;
  const read = (table, v) => table[Math.round(clamp(v) * N)];
  return { at: (time) => read(forward, time), when: (progress) => read(inverse, progress) };
})();

// The timing of the picture. `final` and `coarse` are a code per cell (ink << 7 | glyph, 0 for
// an empty cell): the settled picture and its three-level version. `before`, when given, is the
// picture already on the screen: a cell keeps it until the head gets there.
export function createReveal({ cols, rows, final, coarse, before = null, seed = 7 }) {
  const R = REVEAL, cells = cols * rows;
  const rowTime = new Float32Array(rows), lag = new Float32Array(cells);
  for (let j = 0; j < rows; j++) rowTime[j] = R.head * SHUTTER.when((j + 0.5) / rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      // clumps of 4 x 2 cells come out of the static together, with some stragglers
      lag[j * cols + i] = R.lagMin + R.lag * (0.6 * hash(seed + (i >> 2) * 31, (j >> 1) * 17) + 0.4 * hash(i, j + seed));
  const slabOf = (i) => Math.min(R.slabs - 1, Math.floor((i * R.slabs) / cols));
  const headAt = (i, j) => slabOf(i) * R.stagger + rowTime[j];
  // Rows printed so far in the slowest slab: glitches land on what is already there.
  const printed = (e) => Math.floor(rows * SHUTTER.at((e - (R.slabs - 1) * R.stagger) / R.head));
  const span = (n, from, to) => from + (to - from) * hash(seed, n);

  // The block that prints wrong and is corrected last: on the open side of the screen.
  const wrong = {
    x: Math.round(cols * span(1, 0.56, 0.7)), y: Math.round(rows * span(2, 0.34, 0.56)),
    w: Math.round(clamp(cols * 0.12, 18, 40)), h: Math.round(clamp(rows * 0.1, 5, 10)),
  };
  const inRect = (r, i, j) => i >= r.x && i < r.x + r.w && j >= r.y && j < r.y + r.h;
  const fixAt = (i, j) => R.fix + ((i - wrong.x) / wrong.w) * R.fixSweep + 0.04 * hash(i * 7 + seed, j);

  // Rows sliding sideways for a moment, in three hard steps: dx, back past zero, nearly home.
  const tears = [0.55, 1.05, 1.5, R.fix].map((t, n) => {
    const h = 2 + Math.floor(hash(seed + n, 31) * 4), reach = Math.max(4, printed(t) - h);
    return { t, d: 0.12, y: Math.floor(span(10 + n, 0.12, 0.92) * reach), h, dx: (n % 2 ? -1 : 1) * (5 + Math.floor(hash(seed + n, 37) * 8)) };
  });
  const tearShift = (tear, e) => {
    const p = (e - tear.t) / tear.d;
    if (p < 0 || p >= 1) return 0;
    return p < 0.4 ? tear.dx : p < 0.7 ? -Math.round(tear.dx * 0.6) : Math.round(tear.dx * 0.3);
  };
  // A slab whose bright cells split into a violet copy and a lime one.
  const splits = [0.92, 1.86].map((t, n) => ({
    t, d: 0.16, dx: 2 + n,
    x: Math.round(cols * span(20 + n, 0.3, 0.6)), y: Math.round(Math.max(0, printed(t) - rows * 0.32) * span(24 + n, 0.3, 1)),
    w: Math.round(cols * span(28 + n, 0.16, 0.3)), h: Math.round(clamp(rows * 0.16, 6, 16)),
  }));

  const bright = (value) => {
    const ink = value >> 7;
    return value !== 0 && ink !== INK.deep && ink !== INK.ground && ink !== INK.noise;
  };
  const recolour = (value, ink) => (ink << 7) | (value & 127);

  function base(i, j, e) {
    const head = headAt(i, j);
    if (e < head) return before ? before[j * cols + i] : 0;
    if (e < head + R.headGlow) return code(INK.acid, HEAD);
    const at = j * cols + i, lock = head + lag[at];
    if (e < lock) {
      const r = hash(at, Math.floor(e * 14 + hash(at, 3) * 4));
      return r < 0.38 ? 0 : code(INK.noise, SCRAMBLE[Math.floor(((r - 0.38) / 0.62) * SCRAMBLE.length)]);
    }
    if (inRect(wrong, i, j)) {
      const fix = fixAt(i, j);
      if (e < fix) {
        const r = hash(at + seed, Math.floor(e * 7 + hash(at, 5) * 3));
        return code(r < 0.16 ? INK.paper : r < 0.6 ? INK.violet : INK.dusk, WRONG[Math.floor(hash(at, r * 4096) * WRONG.length)]);
      }
      if (e < fix + R.fixFlash) return final[at] ? recolour(final[at], INK.paper) : code(INK.paper, HEAD);
      return final[at];
    }
    if (e < lock + R.flash) return coarse[at] ? recolour(coarse[at], INK.acid) : 0;
    if (e < lock + R.settle) return coarse[at];
    return final[at];
  }

  // The picture at `e` seconds, cell by cell.
  function at(i, j, e) {
    if (e >= R.end) return final[j * cols + i];
    for (const tear of tears) {
      if (j < tear.y || j >= tear.y + tear.h) continue;
      const shift = tearShift(tear, e);
      if (!shift) continue;
      const from = i - shift;
      return from < 0 || from >= cols ? 0 : base(from, j, e);
    }
    const own = base(i, j, e);
    for (const split of splits) {
      if (e < split.t || e >= split.t + split.d || !inRect(split, i, j) || bright(own)) continue;
      const left = i - split.dx >= 0 ? base(i - split.dx, j, e) : 0;
      if (bright(left)) return recolour(left, INK.violet);
      const right = i + split.dx < cols ? base(i + split.dx, j, e) : 0;
      if (bright(right)) return recolour(right, INK.acid);
    }
    return own;
  }

  // The burst at rest, number `n`: two bands tear, a small block goes wrong and is corrected.
  // `rects` is everything it touches; outside them, and after BURST.end, the picture is `final`.
  function burst(n) {
    const pick = (k, from, to) => from + (to - from) * hash(seed + n * 101, k);
    const bands = [0, 1].map((k) => ({
      t: k * 0.11, d: 0.13, y: Math.floor(pick(k, 0.06, 0.9) * rows), h: 1 + Math.floor(pick(4 + k, 0, 4)),
      dx: (pick(8 + k, 0, 1) < 0.5 ? -1 : 1) * (3 + Math.floor(pick(12 + k, 0, 9))),
    }));
    const block = {
      x: Math.round(cols * pick(20, 0.42, 0.86)), y: Math.round(rows * pick(21, 0.12, 0.8)),
      w: Math.round(clamp(cols * pick(22, 0.04, 0.1), 8, 30)), h: 2 + Math.floor(pick(23, 0, 5)),
    };
    block.w = Math.min(block.w, cols - block.x);
    const rects = [...bands.map((band) => ({ x: 0, y: band.y, w: cols, h: Math.min(band.h, rows - band.y) })), block];
    function state(i, j, b) {
      const here = j * cols + i;
      if (b >= BURST.end) return final[here];
      for (const band of bands) {
        if (j < band.y || j >= band.y + band.h) continue;
        const shift = tearShift(band, b);
        if (!shift) continue;
        const from = i - shift;
        if (from < 0 || from >= cols) return 0;
        const value = final[j * cols + from];
        return bright(value) && hash(from, j + n) < 0.5 ? recolour(value, shift > 0 ? INK.violet : INK.acid) : value;
      }
      if (inRect(block, i, j) && b >= 0.03) {
        const fix = 0.2 + ((i - block.x) / block.w) * 0.12;
        if (b < fix) return code(hash(here, n) < 0.25 ? INK.paper : INK.violet, WRONG[Math.floor(hash(here + n, Math.floor(b * 16)) * WRONG.length)]);
        if (b < fix + 0.06) return final[here] ? recolour(final[here], INK.paper) : 0;
      }
      return final[here];
    }
    return { rects, at: state };
  }

  return { cols, rows, at, burst, wrong, end: R.end };
}

// ---------------------------------------------------------------- the picture

// Which of the candidate glyphs to use for a density 0..1, by how much ink each one really lays
// down in this font at this size.
function ramp(font, cw, ch) {
  const chars = [...new Set(RAMP)], canvas = document.createElement("canvas");
  canvas.width = cw * chars.length; canvas.height = ch;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, canvas.width, ch);
  g.fillStyle = "#fff"; g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
  chars.forEach((char, k) => g.fillText(char, k * cw + cw / 2, ch / 2));
  const data = g.getImageData(0, 0, canvas.width, ch).data;
  const ink = chars.map((char, k) => {
    let sum = 0;
    for (let y = 0; y < ch; y++) for (let x = k * cw; x < (k + 1) * cw; x++) sum += data[(y * canvas.width + x) * 4];
    return { glyph: glyphOf(char), ink: sum };
  }).sort((a, b) => a.ink - b.ink);
  const most = ink[ink.length - 1].ink || 1, levels = new Uint8Array(64);
  for (let level = 0; level < 64; level++) {
    const want = (level / 63) * most;
    let best = ink[0];
    for (const entry of ink) if (Math.abs(entry.ink - want) < Math.abs(best.ink - want)) best = entry;
    levels[level] = level ? best.glyph || ink[1].glyph : 0;
  }
  return (density) => levels[Math.round(clamp(density) * 63)];
}

// Every glyph in every ink, on the ground colour: a cell is drawn by copying one tile.
function buildAtlas(font, cw, ch) {
  const atlas = document.createElement("canvas");
  atlas.width = cw * GLYPHS; atlas.height = ch * COLOURS.length;
  const g = atlas.getContext("2d");
  g.fillStyle = GROUND; g.fillRect(0, 0, atlas.width, atlas.height);
  g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
  COLOURS.forEach((colour, row) => {
    g.fillStyle = colour;
    for (let k = 1; k < GLYPHS; k++) {
      g.save(); g.beginPath(); g.rect(k * cw, row * ch, cw, ch); g.clip();
      g.fillText(String.fromCharCode(FIRST + k), k * cw + cw / 2, row * ch + ch / 2);
      g.restore();
    }
  });
  return atlas;
}

// The ground outside the campus is one flat grey on the plan: everything connected to a corner of
// the plate in that grey is outside, and is left empty.
function outsideMask(image) {
  const w = 160, h = Math.round((w * image.naturalHeight) / image.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(image, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  const ref = [data[(h * w - 1) * 4], data[(h * w - 1) * 4 + 1], data[(h * w - 1) * 4 + 2]];
  const like = (at) => Math.abs(data[at * 4] - ref[0]) < 14 && Math.abs(data[at * 4 + 1] - ref[1]) < 14 && Math.abs(data[at * 4 + 2] - ref[2]) < 14;
  const stack = [h * w - 1, w - 1, (h - 1) * w].filter(like);
  for (const at of stack) mask[at] = 1;
  while (stack.length) {
    const at = stack.pop(), x = at % w;
    for (const next of [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at - w, at + w]) {
      if (next < 0 || next >= w * h || mask[next] || !like(next)) continue;
      mask[next] = 1; stack.push(next);
    }
  }
  return { w, h, mask };
}

// A rendered frame: below `black` a cell is nothing; `edge` is the step in light that is drawn as
// a stroke; the brightest `white` of the cells are full white; `gamma` lifts the middle.
const SCENE = { black: 0.03, edge: 0.3, gamma: 0.7, white: 0.15 };

// Where the plan sits on the screen: four fifths of its height show, from the signal tower in
// the north to the south block, and it is pushed against the right edge, clear of the title. On a
// narrow window it is enlarged until it still spans most of the width.
const VIEW = { tall: 1.26, wide: 0.74, top: 0.075, right: 0.94, fray: 0.2 };

// The settled picture of the plan for a grid: a code per cell, and its coarse version.
function analysePlan(image, outside, cols, rows, cw, ch, glyphFor) {
  const iw = image.naturalWidth, ih = image.naturalHeight, W = cols * cw, H = rows * ch;
  const scale = Math.max((H * VIEW.tall) / ih, (W * VIEW.wide) / iw);
  // the plate's box on the screen, in cells
  const pw = (iw * scale) / cw, ph = (ih * scale) / ch;
  const px = cols - pw * VIEW.right, py = -Math.min(ph * VIEW.top, Math.max(0, ph - rows));
  // two samples a cell each way
  const aw = cols * 2, ah = rows * 2, canvas = document.createElement("canvas");
  canvas.width = aw; canvas.height = ah;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingQuality = "high";
  g.drawImage(image, px * 2, py * 2, pw * 2, ph * 2);
  const data = g.getImageData(0, 0, aw, ah).data;

  const cells = cols * rows, lum = new Float32Array(cells), kind = new Uint8Array(cells);
  const final = new Uint16Array(cells), coarse = new Uint16Array(cells), tint = new Float32Array(cells * 3);
  const levels = new Uint32Array(256);
  let inside = 0;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      let r = 0, gr = 0, b = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const at = ((j * 2 + dy) * aw + i * 2 + dx) * 4;
          r += data[at]; gr += data[at + 1]; b += data[at + 2];
        }
      const at = j * cols + i;
      tint[at * 3] = r /= 1020; tint[at * 3 + 1] = gr /= 1020; tint[at * 3 + 2] = b /= 1020;
      lum[at] = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      const u = (i + 0.5 - px) / pw, v = (j + 0.5 - py) / ph;
      // The plate stops at the campus's west edge, short of the screen's: there the picture runs
      // out in a scatter of cells, not on a straight line.
      const frayed = u < VIEW.fray && hash(i * 3 + 1, j * 5 + 2) > Math.pow(Math.max(0, u) / VIEW.fray, 1.4);
      if (u < 0 || u >= 1 || v < 0 || v >= 1 || frayed || outside.mask[Math.floor(v * outside.h) * outside.w + Math.floor(u * outside.w)]) { kind[at] = frayed ? 8 : 9; continue; }
      levels[Math.round(lum[at] * 255)]++;
      inside++;
    }
  // the plate is a dim render: its brightest tenth becomes full white
  let white = 255;
  for (let seen = 0; white > 1 && seen + levels[white] < inside * 0.1; white--) seen += levels[white];
  for (let at = 0; at < cells; at++) {
    if (kind[at] >= 8) { lum[at] = 0; continue; }
    const r = tint[at * 3], gr = tint[at * 3 + 1], b = tint[at * 3 + 2];
    const v = (lum[at] = clamp((lum[at] * 255) / white)), max = Math.max(r, gr, b), chroma = max - Math.min(r, gr, b);
    let hue = 0;
    if (chroma > 0.001) {
      hue = max === r ? ((gr - b) / chroma) % 6 : max === gr ? (b - r) / chroma + 2 : (r - gr) / chroma + 4;
      hue = (hue * 60 + 360) % 360;
    }
    const sat = max ? chroma / max : 0;
    // 1 road and yard, 2 open ground, 3 planting, 4 marked in yellow, 5 pale roofs, 6 grey roofs
    // and structures, 7 blue and teal. Open ground and pale roofs are equally bright on the plate;
    // the ground is the warmer of the two.
    kind[at] = sat > 0.2 && chroma > 0.07
      ? hue >= 150 && hue < 300 ? 7 : hue >= 75 && hue < 150 ? 3 : hue >= 42 && hue < 75 ? 4 : 6
      : sat > 0.09 && hue >= 70 && hue < 160 && v < 0.9 ? 3
      : v > 0.8 ? (b - (r + gr) / 2 > -0.0095 ? 5 : 2)
      : v > 0.4 ? 6 : 1;
  }

  const INKS = [0, INK.deep, INK.ground, INK.lime, INK.acid, INK.paper, INK.muted, INK.violet];
  const RANK = [0, 1, 2, 3, 6, 7, 4, 5]; // which of two neighbouring kinds an outline belongs to
  const aspect = ch / cw;
  const at2 = (i, j) => clamp(j, 0, rows - 1) * cols + clamp(i, 0, cols - 1);
  const EDGE = { v: glyphOf("|"), h: glyphOf("-"), up: glyphOf("/"), down: glyphOf("\\") };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const at = j * cols + i, k = kind[at];
      if (k >= 8) {
        // outside the plate: the skin's ground grid, a cross every few cells
        if (i % 12 === 6 && j % 6 === 3) final[at] = coarse[at] = code(INK.deep, glyphOf("+"));
        continue;
      }
      const v = lum[at];
      // how much ink a kind lays down: roads empty, roofs solid
      const density = k === 1 ? clamp((v - 0.3) * 0.6, 0, 0.12)
        : k === 2 ? 0.14 + (v - 0.8) * 0.5
        : k === 3 ? 0.26 + v * 0.5
        : k === 4 ? 0.8
        : k === 5 ? 0.6 + (v - 0.8) * 1.9
        : k === 6 ? 0.26 + (v - 0.4) * 0.8
        : 0.45 + v * 0.45;
      // (a little grain, so a flat field is two neighbouring glyphs and not one)
      let glyph = glyphFor(density <= 0 ? 0 : density + (hash(i, j) - 0.5) * 0.07), ink = INKS[k];
      // an outline where the plate has one: the stroke that runs along the edge, in the ink of
      // the more important side
      // (a cell frayed away is no edge: it counts as more of the same)
      const L = (di, dj) => { const near = at2(i + di, j + dj); return kind[near] === 8 ? v : lum[near]; };
      const gx = (L(1, -1) + 2 * L(1, 0) + L(1, 1) - L(-1, -1) - 2 * L(-1, 0) - L(-1, 1)) / 4;
      const gy = (L(-1, 1) + 2 * L(0, 1) + L(1, 1) - L(-1, -1) - 2 * L(0, -1) - L(1, -1)) / (4 * aspect);
      if (Math.hypot(gx, gy) > 0.2) {
        const angle = ((Math.atan2(gy, gx) * 180) / Math.PI + 360) % 180; // of the gradient; the edge is square to it
        glyph = angle < 22.5 || angle >= 157.5 ? EDGE.v : angle < 67.5 ? EDGE.up : angle < 112.5 ? EDGE.h : EDGE.down;
        let best = k;
        for (const near of [at2(i - 1, j), at2(i + 1, j), at2(i, j - 1), at2(i, j + 1)]) if (kind[near] < 8 && RANK[kind[near]] > RANK[best]) best = kind[near];
        // roofs are drawn in white and outlined in the accent
        ink = best === 1 ? INK.ground : best === 5 ? INK.acid : INKS[best];
      }
      final[at] = code(ink, glyph);
      coarse[at] = code(ink, glyphFor(density < 0.13 ? 0 : density < 0.5 ? 0.3 : 0.85));
    }
  return { final, coarse };
}

// A frame of the game: it covers the screen, cropped about `anchor` (0..1 each way). The plates
// are cut out on black, so black is nothing; everything else is drawn the way the plan is and in
// the same inks: a fill whose weight follows the light, the frame's own colours sorted into
// lime, acid, violet and paper, a stroke along every edge, and one along the silhouette.
function analyseScene(image, plate, cols, rows, cw, ch, glyphFor) {
  const iw = image.naturalWidth, ih = image.naturalHeight, W = cols * cw, H = rows * ch;
  const scale = Math.max(W / iw, H / ih) * (plate.zoom || 1), gamma = plate.gamma || SCENE.gamma, fill = plate.fill || 1;
  const pw = (iw * scale) / cw, ph = (ih * scale) / ch, [ax, ay] = plate.anchor || [0.5, 0.5];
  const px = (cols - pw) * ax, py = (rows - ph) * ay;
  const aw = cols * 2, ah = rows * 2, canvas = document.createElement("canvas");
  canvas.width = aw; canvas.height = ah;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, aw, ah);
  g.imageSmoothingQuality = "high";
  g.drawImage(image, px * 2, py * 2, pw * 2, ph * 2);
  const data = g.getImageData(0, 0, aw, ah).data;

  const cells = cols * rows, lum = new Float32Array(cells), tint = new Float32Array(cells * 3);
  const kind = new Uint8Array(cells), inks = new Uint8Array(cells), weight = new Float32Array(cells);
  const final = new Uint16Array(cells), coarse = new Uint16Array(cells), levels = new Uint32Array(256);
  let solid = 0;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      let r = 0, gr = 0, b = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const at = ((j * 2 + dy) * aw + i * 2 + dx) * 4;
          r += data[at]; gr += data[at + 1]; b += data[at + 2];
        }
      const at = j * cols + i;
      tint[at * 3] = r /= 1020; tint[at * 3 + 1] = gr /= 1020; tint[at * 3 + 2] = b /= 1020;
      lum[at] = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      if (lum[at] < SCENE.black) continue;
      kind[at] = 1;
      levels[Math.round(lum[at] * 255)]++;
      solid++;
    }
  // the brightest part of what is there becomes full white: lamps and glowing visors are far
  // above everything else in a frame, and must not set the scale alone
  let white = 255;
  for (let seen = 0; white > 1 && seen + levels[white] < solid * (plate.white || SCENE.white); white--) seen += levels[white];
  // 1 without colour, 2 green and teal, 3 yellow, 4 blue to magenta, 5 red and orange
  for (let at = 0; at < cells; at++) {
    if (!kind[at]) { lum[at] = 0; continue; }
    const r = tint[at * 3], gr = tint[at * 3 + 1], b = tint[at * 3 + 2];
    // (a frame of the game is dim next to the plan: `gamma` under 1 lifts its middle)
    const v = (lum[at] = Math.pow(clamp((lum[at] * 255) / white), gamma)), max = Math.max(r, gr, b), chroma = max - Math.min(r, gr, b);
    let hue = 0;
    if (chroma > 0.001) {
      hue = max === r ? ((gr - b) / chroma) % 6 : max === gr ? (b - r) / chroma + 2 : (r - gr) / chroma + 4;
      hue = (hue * 60 + 360) % 360;
    }
    if (chroma / max > 0.22 && chroma > 0.05) {
      if (hue >= 40 && hue < 75) { kind[at] = 3; inks[at] = INK.acid; weight[at] = 0.5 + 0.4 * v; }
      else if (hue >= 75 && hue < 195) { kind[at] = 2; inks[at] = v > 0.3 ? INK.lime : INK.ground; weight[at] = 0.3 + 0.5 * v; }
      else if (hue >= 195 && hue < 345) { kind[at] = 4; inks[at] = v > 0.26 ? INK.violet : INK.dusk; weight[at] = 0.32 + 0.5 * v; }
      else { kind[at] = 5; inks[at] = v > 0.4 ? INK.paper : INK.muted; weight[at] = 0.38 + 0.5 * v; }
    } else {
      inks[at] = v < 0.12 ? INK.deep : v < 0.26 ? INK.ground : v < 0.5 ? INK.muted : INK.paper;
      // (`fill` under 1 thins what has no colour, lamps aside: a pale room becomes its outlines)
      weight[at] = (0.05 + 0.62 * Math.pow(v, 1.15)) * (v > 0.9 ? 1 : fill);
    }
  }

  const RANK = [0, 1, 3, 5, 4, 2]; // which of two neighbouring kinds an outline belongs to
  const LIFT = { [INK.deep]: INK.lime, [INK.ground]: INK.lime, [INK.muted]: INK.paper, [INK.dusk]: INK.violet };
  const aspect = ch / cw;
  const at2 = (i, j) => clamp(j, 0, rows - 1) * cols + clamp(i, 0, cols - 1);
  const EDGE = { v: glyphOf("|"), h: glyphOf("-"), up: glyphOf("/"), down: glyphOf("\\") };
  const stroke = (gx, gy) => {
    const angle = ((Math.atan2(gy, gx) * 180) / Math.PI + 360) % 180; // of the gradient; the edge is square to it
    return angle < 22.5 || angle >= 157.5 ? EDGE.v : angle < 67.5 ? EDGE.up : angle < 112.5 ? EDGE.h : EDGE.down;
  };
  const sobel = (f, i, j) => [
    (f(i + 1, j - 1) + 2 * f(i + 1, j) + f(i + 1, j + 1) - f(i - 1, j - 1) - 2 * f(i - 1, j) - f(i - 1, j + 1)) / 4,
    (f(i - 1, j + 1) + 2 * f(i, j + 1) + f(i + 1, j + 1) - f(i - 1, j - 1) - 2 * f(i, j - 1) - f(i + 1, j - 1)) / (4 * aspect),
  ];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const at = j * cols + i, k = kind[at];
      if (!k) {
        // nothing there: the skin's ground grid, a cross every few cells
        if (i % 12 === 6 && j % 6 === 3) final[at] = coarse[at] = code(INK.deep, glyphOf("+"));
        continue;
      }
      const v = lum[at], w = weight[at];
      // (a little grain, so a flat field is two neighbouring glyphs and not one)
      let glyph = glyphFor(w < 0.06 ? 0 : w + (hash(i, j) - 0.5) * 0.07), ink = inks[at];
      // the silhouette first, then an edge inside it (an empty neighbour counts as more of the same)
      const [sx, sy] = sobel((x, y) => (kind[at2(x, y)] ? 1 : 0), i, j);
      const [gx, gy] = sobel((x, y) => { const near = at2(x, y); return kind[near] ? lum[near] : v; }, i, j);
      if (Math.hypot(sx, sy) > 0.2) {
        glyph = stroke(sx, sy);
        ink = k === 1 ? (v > 0.7 ? INK.acid : INK.lime) : LIFT[ink] ?? ink;
      } else if (Math.hypot(gx, gy) > (plate.edge || SCENE.edge)) {
        glyph = stroke(gx, gy);
        let best = at;
        for (const near of [at2(i - 1, j), at2(i + 1, j), at2(i, j - 1), at2(i, j + 1)])
          if (kind[near] && (RANK[kind[near]] > RANK[kind[best]] || (kind[near] === kind[best] && lum[near] > lum[best]))) best = near;
        // what has no colour is outlined in the accent where it is pale, in lime where it is not
        ink = kind[best] === 1 ? (lum[best] > 0.7 ? INK.acid : INK.lime) : LIFT[inks[best]] ?? inks[best];
      }
      final[at] = code(ink, glyph);
      coarse[at] = code(ink, glyphFor(w < 0.13 ? 0 : w < 0.5 ? 0.3 : 0.85));
    }
  return { final, coarse };
}

// ---------------------------------------------------------------- the canvas

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// `plates`: [{ src, kind: "scene" | "plan", anchor?, zoom?, gamma?, edge?, white?, fill?, ... }], shown in this order; the first
// is the one the entrance resolves. `onPlate(index, plate)` is called as a plate starts to print
// over the one before it.
export function createAsciiMap({ plates = [], seed = 7, onPlate = null } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "ax-ascii";
  canvas.setAttribute("aria-hidden", "true");
  const g = canvas.getContext("2d", { alpha: false });
  const sources = plates.map((plate) => ({ plate, image: null, outside: null, state: "idle", loading: null }));
  let failed = !g || !sources.length;
  let grid = null; // { cols, rows, cw, ch, atlas, glyphFor, pictures, model, shown, key }
  let current = 0, target = -1; // the plate that is there, and the one printing over it
  let visible = false, mode = "still"; // still | primed | reveal | burst | swap
  let frameId = 0, frameTimer = 0, idleTimer = 0, releaseTimer = 0, bursts = 0, turns = 0, beat = 0;
  let clock = null; // the reveal's: { t0, skipAt, skipE, onUi, done }

  // A plate's picture is fetched once; the ones after the first only when the first has settled.
  function load(n) {
    const source = sources[n];
    if (source.state !== "idle") return source.loading;
    source.state = "loading";
    return (source.loading = new Promise((done) => {
      const picture = new Image();
      picture.onload = () => {
        source.image = picture;
        if (source.plate.kind === "plan") source.outside = outsideMask(picture);
        source.state = "ready";
        done(true);
      };
      picture.onerror = () => {
        console.warn(`[ascii-map] the plate ${source.plate.src} did not load`);
        source.state = "failed";
        done(false);
      };
      picture.src = source.plate.src;
    }));
  }

  const ready = (async () => {
    if (failed) return false;
    // (the glyphs are drawn in the skin's mono face; without it, in the next one of the stack)
    const [ok] = await Promise.all([load(0), Promise.race([document.fonts?.load?.(`12px ${MONO}`, "#=A0"), new Promise((go) => setTimeout(go, 1500))])]);
    if (!ok) {
      console.warn("[ascii-map] the entrance keeps a plain ground");
      failed = true;
      return false;
    }
    if (visible && mode !== "reveal") fit(true);
    return true;
  })();

  function size() {
    const host = canvas.parentElement;
    const W = host?.clientWidth || window.innerWidth, H = host?.clientHeight || window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(clamp((W * dpr) / 270, 5 * dpr, 7.5 * dpr)), ch = Math.round(cw * 1.72);
    return { W, H, dpr, cw, ch, cols: Math.ceil((W * dpr) / cw), rows: Math.ceil((H * dpr) / ch), key: `${W}x${H}@${dpr}` };
  }

  // The settled picture of plate `n` on the current grid, or null while its source is not here.
  function picture(n) {
    const source = sources[n];
    if (source.state !== "ready") return null;
    const { cols, rows, cw, ch, glyphFor } = grid;
    return (grid.pictures[n] ||= source.plate.kind === "plan"
      ? analysePlan(source.image, source.outside, cols, rows, cw, ch, glyphFor)
      : analyseScene(source.image, source.plate, cols, rows, cw, ch, glyphFor));
  }

  // (Re)build the grid for the current size. Returns false when there is nothing to draw with.
  function build() {
    if (failed || sources[current].state !== "ready") return false;
    const next = size();
    if (grid?.key === next.key && canvas.width) return true;
    const { cw, ch, cols, rows, dpr } = next;
    const font = `${Math.round(ch * 0.82)}px ${MONO}`;
    canvas.width = cols * cw; canvas.height = rows * ch;
    canvas.style.width = `${(cols * cw) / dpr}px`; canvas.style.height = `${(rows * ch) / dpr}px`;
    grid = { ...next, atlas: buildAtlas(font, cw, ch), glyphFor: ramp(font, cw, ch), pictures: [], model: null, shown: new Uint16Array(cols * rows) };
    grid.model = createReveal({ cols, rows, ...picture(current), seed });
    g.fillStyle = GROUND; g.fillRect(0, 0, canvas.width, canvas.height);
    return true;
  }

  function stamp(i, j, value) {
    const { cw, ch, cols, atlas, shown } = grid;
    shown[j * cols + i] = value;
    g.drawImage(atlas, (value & 127) * cw, (value >> 7) * ch, cw, ch, i * cw, j * ch, cw, ch);
  }
  function paint(e) {
    const { cols, rows, model, shown } = grid;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const value = model.at(i, j, e);
        if (value !== shown[j * cols + i]) stamp(i, j, value);
      }
  }
  function blank() {
    if (!grid || !canvas.width) return;
    grid.shown.fill(0);
    g.fillStyle = GROUND; g.fillRect(0, 0, canvas.width, canvas.height);
  }

  // The next frame, or 80 ms from now when no frame comes (the page is not being shown).
  function next(step) {
    let went = false;
    const go = () => {
      if (went) return;
      went = true; cancelAnimationFrame(frameId); clearTimeout(frameTimer);
      step();
    };
    frameId = requestAnimationFrame(go); frameTimer = setTimeout(go, 80);
  }
  function halt() {
    cancelAnimationFrame(frameId); clearTimeout(frameTimer); clearTimeout(idleTimer);
  }
  // A plate that is printing over becomes the picture at once (its model already ends on it).
  function settleSwap() {
    if (mode !== "swap") return false;
    halt();
    current = target; target = -1; mode = "still";
    return true;
  }

  // Make the canvas match the window. `settle` draws the finished picture when nothing is playing.
  function fit(settle) {
    const had = grid?.key, swapping = settleSwap();
    if (!build()) return;
    if (mode === "reveal" || mode === "primed") { if (grid.key !== had) blank(); return; }
    if (settle || swapping || grid.key !== had) { halt(); mode = "still"; paint(Infinity); rest(); }
  }

  // ---- at rest: a short burst, some seconds later the next plate, and nothing in between
  function rest() {
    clearTimeout(idleTimer);
    if (!visible || mode !== "still" || calm()) return;
    for (let n = 1; n < sources.length; n++) load(n);
    const [from, to] = beat ? CAROUSEL.after : BURST.every;
    idleTimer = setTimeout(beat ? swap : burst, (from + (to - from) * hash(seed, bursts * 2 + beat)) * 1000);
  }
  function burst() {
    if (!visible || mode !== "still" || !grid || document.hidden || calm()) return rest();
    mode = "burst";
    const event = grid.model.burst(bursts++), t0 = performance.now(), { cols, rows, shown } = grid;
    const step = () => {
      if (mode !== "burst") return;
      const b = (performance.now() - t0) / 1000;
      for (const rect of event.rects)
        for (let j = Math.max(0, rect.y); j < Math.min(rows, rect.y + rect.h); j++)
          for (let i = Math.max(0, rect.x); i < Math.min(cols, rect.x + rect.w); i++) {
            const value = event.at(i, j, b);
            if (value !== shown[j * cols + i]) stamp(i, j, value);
          }
      if (b < BURST.end) return next(step);
      mode = "still";
      beat = 1;
      rest();
    };
    step();
  }
  // The next plate that has arrived prints over this one, by the reveal.
  function swap() {
    if (!visible || mode !== "still" || !grid || document.hidden || calm()) return rest();
    beat = 0;
    let pick = -1;
    for (let k = 1; k < sources.length && pick < 0; k++) {
      const n = (current + k) % sources.length;
      if (sources[n].state === "ready") pick = n;
    }
    if (pick < 0) return rest();
    const { cols, rows } = grid, t0 = performance.now();
    grid.model = createReveal({ cols, rows, ...picture(pick), before: grid.shown.slice(), seed: seed + ++turns * 13 });
    target = pick;
    mode = "swap";
    onPlate?.(pick, sources[pick].plate);
    const step = () => {
      if (mode !== "swap") return;
      const e = (performance.now() - t0) / 1000;
      if (e >= REVEAL.end) {
        paint(Infinity);
        settleSwap();
        return rest();
      }
      paint(e);
      next(step);
    };
    step();
  }

  function elapsed() {
    const now = performance.now();
    return clock.skipAt == null ? (now - clock.t0) / 1000 : clock.skipE + ((now - clock.skipAt) / 1000) * 10;
  }
  function finish() {
    const run = clock;
    clock = null;
    halt();
    mode = "still";
    if (grid && canvas.width) paint(Infinity);
    if (run) { run.onUi?.(); run.onUi = null; run.done(); }
    rest();
  }

  const onResize = () => { clearTimeout(onResize.timer); onResize.timer = setTimeout(() => visible && fit(false), 140); };
  window.addEventListener("resize", onResize);

  return {
    canvas,
    ready,
    get mode() { return mode; },
    // the plate on the screen (the one printing over, while one is)
    get plate() { return target >= 0 ? target : current; },
    get grid() { return grid && { cols: grid.cols, rows: grid.rows, cw: grid.cw / grid.dpr, ch: grid.ch / grid.dpr }; },
    // The entrance is on screen: the settled picture, unless a reveal is waiting or running.
    show() {
      visible = true;
      clearTimeout(releaseTimer);
      fit(!canvas.width || mode === "still" || mode === "swap");
    },
    // Another screen is up: nothing runs, and after a while the bitmap is given back.
    hide() {
      visible = false;
      if (clock) finish();
      settleSwap();
      halt();
      mode = "still";
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => { if (!visible) { canvas.width = canvas.height = 0; } }, 6000);
    },
    // Empty, waiting for `play`.
    prime() {
      settleSwap();
      halt();
      mode = "primed";
      if (build()) blank();
    },
    // The reveal. `onUi` is called once, when the title may print in over the picture; the promise
    // resolves when it has settled. Reduced motion, a hidden page or a missing plate: at once.
    play(onUi) {
      settleSwap();
      if (!build() || calm() || document.hidden) {
        mode = "still";
        if (grid && canvas.width) paint(Infinity);
        onUi?.();
        rest();
        return Promise.resolve();
      }
      halt();
      blank();
      grid.model = createReveal({ cols: grid.cols, rows: grid.rows, ...picture(current), seed });
      mode = "reveal";
      return new Promise((done) => {
        clock = { t0: performance.now(), skipAt: null, skipE: 0, onUi, done };
        const step = () => {
          if (!clock) return;
          const e = elapsed();
          if (e >= REVEAL.end) return finish();
          paint(e);
          if (e >= REVEAL.ui && clock.onUi) { clock.onUi(); clock.onUi = null; }
          next(step);
        };
        step();
      });
    },
    // Run the rest of the reveal at ten times the speed.
    skip() {
      if (!clock || clock.skipAt != null) return;
      clock.skipE = elapsed();
      clock.skipAt = performance.now();
    },
    // Bring the next plate on now instead of when its turn comes (a test, or a contact sheet).
    advance() {
      if (mode !== "still") return false;
      clearTimeout(idleTimer);
      swap();
      return mode === "swap";
    },
    // A frame by time, for a test or a contact sheet: of the reveal (or of the plate printing
    // over), or `b` seconds into burst `n`.
    frame(e) {
      if (build()) paint(e);
    },
    burstFrame(n, b) {
      if (!build()) return;
      const event = grid.model.burst(n), { cols, rows, shown } = grid;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const value = event.at(i, j, b);
          if (value !== shown[j * cols + i]) stamp(i, j, value);
        }
    },
  };
}
