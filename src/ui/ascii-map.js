// The pictures behind the entrance, as ASCII: one canvas of small glyph cells (about 4 px wide,
// 320 and more to a row, 400 on a dense screen) stamped from a glyph atlas. The sources are
// plates in public/ui, each a short silent film of the game itself and a still of it: the
// garrison's Boss squad taking up its guard, the relay tower, the bunker hall. A frame becomes
// cells in `createScene`, twelve times a second while a film runs.
//
// What a cell shows is a function of the cell and the elapsed time alone (`createReveal`): the
// picture prints in four slabs from the top, each cell coming out of grey static, flashing as it
// locks and settling from a coarse ramp to the full one, with a few glitches on the way (rows
// tearing sideways, a slab splitting into violet and lime copies, a block of wrong glyphs that is
// corrected last). Only cells whose glyph changed are stamped, so a frame costs what moved in
// it. A plate is up for seven seconds: its film starts as it begins to print over the plate
// before it (`before`: what a cell shows until the head reaches it), a short glitch burst comes
// part-way, and then the next one prints over it in turn. Under reduced motion there is the
// first plate's still and nothing moves.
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
// The burst at rest: so long, so many seconds into a plate's turn.
export const BURST = Object.freeze({ end: 0.4, at: 4.4 });
// A plate's turn, in seconds, and how much of it the plate spends printing over the last one.
export const CAROUSEL = Object.freeze({ every: 7, print: 1.5 });
// Cells across the screen, about: on an ordinary screen and on a dense one.
const CELLS = { across: 340, dense: 400 };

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

// A glyph, a little heavier than the face draws it: at this size a hairline is a grey smear.
function print(g, char, x, y, cw) {
  g.lineWidth = cw * 0.09; g.lineJoin = "round";
  g.strokeText(char, x, y);
  g.fillText(char, x, y);
}

// Which of the candidate glyphs to use for a density 0..1, by how much ink each one really lays
// down in this font at this size.
function ramp(font, cw, ch) {
  const chars = [...new Set(RAMP)], canvas = document.createElement("canvas");
  canvas.width = cw * chars.length; canvas.height = ch;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, canvas.width, ch);
  g.fillStyle = g.strokeStyle = "#fff"; g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
  chars.forEach((char, k) => print(g, char, k * cw + cw / 2, ch / 2, cw));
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
    g.fillStyle = g.strokeStyle = colour;
    for (let k = 1; k < GLYPHS; k++) {
      g.save(); g.beginPath(); g.rect(k * cw, row * ch, cw, ch); g.clip();
      print(g, String.fromCharCode(FIRST + k), k * cw + cw / 2, row * ch + ch / 2, cw);
      g.restore();
    }
  });
  return atlas;
}

// A frame of the game on a grid of cells. Below `black` a cell is nothing; `edge` is the step in
// light that is drawn as a stroke; the brightest `white` of the cells are full white; `gamma`
// lifts the middle. A plate may give its own `edge`, `white`, `gamma`, and `fill`, `anchor`, `zoom`.
const SCENE = { black: 0.03, edge: 0.3, gamma: 0.7, white: 0.15 };

// The picture of one plate for a grid, and how to read a frame into it. A frame covers the
// screen, cropped about `anchor` (0..1 each way). The plates are cut out on black, so black is
// nothing; everything else is a fill whose weight follows the light, the frame's own colours
// sorted into lime, acid, violet and paper, a stroke along every edge, and one along the
// silhouette. `final` and `coarse` are rewritten in place by `read`, so a reveal that holds them
// shows a clip as it plays. The white point is taken from the first frame read and kept: the
// light must not pump as a clip moves.
function createScene(plate, cols, rows, cw, ch, glyphFor) {
  const aw = cols * 2, ah = rows * 2, canvas = document.createElement("canvas");
  canvas.width = aw; canvas.height = ah;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  // (a frame is about as wide as the samples taken from it: nothing finer is worth its cost)
  g.imageSmoothingQuality = "low";
  const cells = cols * rows, aspect = ch / cw;
  const lum = new Float32Array(cells), tint = new Float32Array(cells * 3), weight = new Float32Array(cells), grain = new Float32Array(cells);
  const kind = new Uint8Array(cells), inks = new Uint8Array(cells), levels = new Uint32Array(256);
  const final = new Uint16Array(cells), coarse = new Uint16Array(cells);
  // (a little grain, so a flat field is two neighbouring glyphs and not one)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) grain[j * cols + i] = (hash(i, j) - 0.5) * 0.07;
  const gamma = plate.gamma || SCENE.gamma, fill = plate.fill || 1, edge = plate.edge || SCENE.edge, share = plate.white || SCENE.white;
  const [ax, ay] = plate.anchor || [0.5, 0.5];
  const RANK = [0, 1, 3, 5, 4, 2]; // which of two neighbouring kinds an outline belongs to
  const LIFT = new Uint8Array(16);
  for (let ink = 0; ink < 16; ink++) LIFT[ink] = ink;
  LIFT[INK.deep] = LIFT[INK.ground] = INK.lime; LIFT[INK.muted] = INK.paper; LIFT[INK.dusk] = INK.violet;
  const V = glyphOf("|"), H = glyphOf("-"), UP = glyphOf("/"), DOWN = glyphOf("\\"), CROSS = code(INK.deep, glyphOf("+"));
  const stroke = (gx, gy) => {
    const angle = ((Math.atan2(gy, gx) * 180) / Math.PI + 360) % 180; // of the gradient; the edge is square to it
    return angle < 22.5 || angle >= 157.5 ? V : angle < 67.5 ? UP : angle < 112.5 ? H : DOWN;
  };
  let white = 0;

  // `source` is an image or a video, `iw` by `ih`.
  function read(source, iw, ih) {
    if (!iw || !ih) return;
    const scale = Math.max((cols * cw) / iw, (rows * ch) / ih) * (plate.zoom || 1);
    const pw = (iw * scale) / cw, ph = (ih * scale) / ch;
    g.fillStyle = "#000"; g.fillRect(0, 0, aw, ah);
    g.drawImage(source, (cols - pw) * ax * 2, (rows - ph) * ay * 2, pw * 2, ph * 2);
    const data = g.getImageData(0, 0, aw, ah).data;
    let solid = 0;
    if (!white) levels.fill(0);
    // two samples a cell each way
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = (j * 2 * aw + i * 2) * 4, b = a + aw * 4, at = j * cols + i;
        const r = (data[a] + data[a + 4] + data[b] + data[b + 4]) / 1020;
        const gr = (data[a + 1] + data[a + 5] + data[b + 1] + data[b + 5]) / 1020;
        const bl = (data[a + 2] + data[a + 6] + data[b + 2] + data[b + 6]) / 1020;
        tint[at * 3] = r; tint[at * 3 + 1] = gr; tint[at * 3 + 2] = bl;
        const l = (lum[at] = 0.2126 * r + 0.7152 * gr + 0.0722 * bl);
        if (l < SCENE.black) { kind[at] = 0; continue; }
        kind[at] = 1;
        if (!white) { levels[Math.round(l * 255)]++; solid++; }
      }
    if (!white) {
      // the brightest part of what is there becomes full white: lamps and glowing visors are
      // far above everything else in a frame, and must not set the scale alone
      white = 255;
      for (let seen = 0; white > 1 && seen + levels[white] < solid * share; white--) seen += levels[white];
    }
    // 1 without colour, 2 green and teal, 3 yellow, 4 blue to magenta, 5 red and orange
    for (let at = 0; at < cells; at++) {
      if (!kind[at]) { lum[at] = 0; continue; }
      const r = tint[at * 3], gr = tint[at * 3 + 1], bl = tint[at * 3 + 2];
      // (a frame of the game is dim next to the page: `gamma` under 1 lifts its middle)
      const v = (lum[at] = Math.pow(clamp((lum[at] * 255) / white), gamma)), max = Math.max(r, gr, bl), chroma = max - Math.min(r, gr, bl);
      if (chroma / max > 0.22 && chroma > 0.05) {
        let hue = max === r ? ((gr - bl) / chroma) % 6 : max === gr ? (bl - r) / chroma + 2 : (r - gr) / chroma + 4;
        hue = (hue * 60 + 360) % 360;
        if (hue >= 40 && hue < 75) { kind[at] = 3; inks[at] = INK.acid; weight[at] = 0.5 + 0.4 * v; }
        else if (hue >= 75 && hue < 195) { kind[at] = 2; inks[at] = v > 0.3 ? INK.lime : INK.ground; weight[at] = 0.3 + 0.5 * v; }
        else if (hue >= 195 && hue < 345) { kind[at] = 4; inks[at] = v > 0.26 ? INK.violet : INK.dusk; weight[at] = 0.32 + 0.5 * v; }
        else { kind[at] = 5; inks[at] = v > 0.4 ? INK.paper : INK.muted; weight[at] = 0.38 + 0.5 * v; }
      } else {
        inks[at] = v < 0.12 ? INK.deep : v < 0.26 ? INK.ground : v < 0.5 ? INK.muted : INK.paper;
        // (`fill` under 1 thins what has no colour, lamps aside: a pale room becomes its outlines)
        weight[at] = (0.05 + 0.62 * Math.pow(v, 1.15)) * (v > 0.985 ? 1 : fill);
      }
    }
    for (let j = 0; j < rows; j++) {
      const up = j > 0 ? -cols : 0, down = j < rows - 1 ? cols : 0;
      for (let i = 0; i < cols; i++) {
        const at = j * cols + i, k = kind[at];
        if (!k) {
          // nothing there: the skin's ground grid, a cross every few cells
          final[at] = coarse[at] = i % 16 === 8 && j % 8 === 4 ? CROSS : 0;
          continue;
        }
        const left = i > 0 ? -1 : 0, right = i < cols - 1 ? 1 : 0, v = lum[at], w = weight[at];
        const nw = at + up + left, n = at + up, ne = at + up + right, west = at + left, east = at + right, sw = at + down + left, s = at + down, se = at + down + right;
        let glyph = glyphFor(w < 0.06 ? 0 : w + grain[at]), ink = inks[at];
        // the silhouette first, then an edge inside it (an empty neighbour counts as more of the same)
        const sx = ((kind[ne] ? 1 : 0) + (kind[east] ? 2 : 0) + (kind[se] ? 1 : 0) - (kind[nw] ? 1 : 0) - (kind[west] ? 2 : 0) - (kind[sw] ? 1 : 0)) / 4;
        const sy = ((kind[sw] ? 1 : 0) + (kind[s] ? 2 : 0) + (kind[se] ? 1 : 0) - (kind[nw] ? 1 : 0) - (kind[n] ? 2 : 0) - (kind[ne] ? 1 : 0)) / (4 * aspect);
        if (sx * sx + sy * sy > 0.04) {
          glyph = stroke(sx, sy);
          ink = k === 1 ? (v > 0.7 ? INK.acid : INK.lime) : LIFT[ink];
        } else {
          const a = kind[nw] ? lum[nw] : v, b = kind[n] ? lum[n] : v, c = kind[ne] ? lum[ne] : v, d = kind[west] ? lum[west] : v;
          const e = kind[east] ? lum[east] : v, f = kind[sw] ? lum[sw] : v, h = kind[s] ? lum[s] : v, m = kind[se] ? lum[se] : v;
          const gx = (c + 2 * e + m - a - 2 * d - f) / 4, gy = (f + 2 * h + m - a - 2 * b - c) / (4 * aspect);
          if (gx * gx + gy * gy > edge * edge) {
            glyph = stroke(gx, gy);
            let best = at;
            for (const near of [west, east, n, s])
              if (kind[near] && (RANK[kind[near]] > RANK[kind[best]] || (kind[near] === kind[best] && lum[near] > lum[best]))) best = near;
            // what has no colour is outlined in the accent where it is pale, in lime where it is not
            ink = kind[best] === 1 ? (lum[best] > 0.7 ? INK.acid : INK.lime) : LIFT[inks[best]];
          }
        }
        final[at] = code(ink, glyph);
        coarse[at] = code(ink, glyphFor(w < 0.13 ? 0 : w < 0.5 ? 0.3 : 0.85));
      }
    }
  }
  return { final, coarse, read, frame: -1 };
}

// ---------------------------------------------------------------- the canvas

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// `plates`: [{ src, clip?, fps?, anchor?, zoom?, gamma?, edge?, white?, fill?, ... }], shown in
// this order; the first is the one the entrance resolves. `src` is a still of the plate and
// `clip` a short film of it without sound (`fps` frames a second, 12 unless given): the film is
// what is shown, and the still stands in where there is none, where it cannot be played, and
// under reduced motion. `onPlate(index, plate)` is called as a plate starts to print over the one
// before it.
export function createAsciiMap({ plates = [], seed = 7, onPlate = null } = {}) {
  const canvas = document.createElement("canvas");
  canvas.className = "ax-ascii";
  canvas.setAttribute("aria-hidden", "true");
  const g = canvas.getContext("2d", { alpha: false });
  const sources = plates.map((plate) => ({ plate, image: null, video: null, state: "idle", clip: "idle", loading: null, rolling: null }));
  let failed = !g || !sources.length;
  let grid = null; // { cols, rows, cw, ch, atlas, glyphFor, pictures, model, shown, key }
  let current = 0, target = -1; // the plate that is there, and the one printing over it
  let visible = false, mode = "still"; // still | primed | reveal | burst | swap
  let frameId = 0, frameTimer = 0, idleTimer = 0, releaseTimer = 0, bursts = 0, turns = 0;
  let turnAt = 0, burstDue = false; // when the plate that is up began its turn, and whether its burst is still to come
  let clock = null; // the reveal's: { t0, skipAt, skipE, onUi, done, begun }
  const cost = { read: 0, paint: 0, cells: 0 }; // the last frame read and the last picture painted, in ms, and the cells it stamped

  // A plate's still is fetched once; the ones after the first only when the first has settled.
  function load(n) {
    const source = sources[n];
    if (source.state !== "idle") return source.loading;
    source.state = "loading";
    return (source.loading = new Promise((done) => {
      const picture = new Image();
      picture.onload = () => { source.image = picture; source.state = "ready"; done(true); };
      picture.onerror = () => {
        console.warn(`[ascii-map] the plate ${source.plate.src} did not load`);
        source.state = "failed";
        done(false);
      };
      picture.src = source.plate.src;
    }));
  }
  // And its film: resolves once the first frame can be drawn (false when it never will be).
  function roll(n) {
    const source = sources[n];
    if (source.rolling) return source.rolling;
    if (!source.plate.clip || calm() || typeof document.createElement("video").play !== "function") return (source.rolling = Promise.resolve(false));
    source.clip = "loading";
    return (source.rolling = new Promise((done) => {
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.preload = "auto";
      video.addEventListener("loadeddata", () => {
        source.video = video; source.clip = "ready";
        done(true);
        // it came late: the plate is already up as its still
        if (n === current && visible && mode === "still" && !calm()) { start(n); pump(); }
      }, { once: true });
      video.addEventListener("error", () => { source.clip = "failed"; done(false); }, { once: true });
      video.src = source.plate.clip;
      video.load();
    }));
  }
  const available = (n) => sources[n].state === "ready" || sources[n].clip === "ready";
  const clipOf = (n) => (sources[n].clip === "ready" ? sources[n].video : null);
  // The film of plate `n` from its first frame; and back to it, stopped, when the plate leaves.
  function start(n) {
    const video = clipOf(n);
    if (!video || calm()) return;
    if (video.currentTime) video.currentTime = 0;
    video.play().catch(() => {});
  }
  function rewind(n) {
    const video = clipOf(n);
    if (!video) return;
    video.pause();
    if (video.currentTime) video.currentTime = 0;
  }
  // A plate's turn starts: seven seconds, its film running from the start.
  function begin(n) {
    turnAt = performance.now();
    burstDue = true;
    start(n);
  }

  const ready = (async () => {
    if (failed) return false;
    // (the glyphs are drawn in the skin's mono face; without it, in the next one of the stack)
    const pause = (ms) => new Promise((go) => setTimeout(go, ms));
    const [ok] = await Promise.all([
      load(0),
      Promise.race([document.fonts?.load?.(`12px ${MONO}`, "#=A0"), pause(1500)]),
      Promise.race([roll(0), pause(2000)]),
    ]);
    if (!ok && !available(0)) {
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
    // (a dense screen can carry smaller glyphs and still show them as glyphs)
    const cw = Math.round(clamp((W * dpr) / (dpr >= 1.5 ? CELLS.dense : CELLS.across), 3.5 * dpr, 6 * dpr)), ch = Math.round(cw * 1.72);
    return { W, H, dpr, cw, ch, cols: Math.ceil((W * dpr) / cw), rows: Math.ceil((H * dpr) / ch), key: `${W}x${H}@${dpr}` };
  }

  // The picture of plate `n` on the current grid, or null while nothing of it is here.
  function picture(n) {
    if (!available(n)) return null;
    let scene = grid.pictures[n];
    if (!scene) {
      const source = sources[n];
      scene = grid.pictures[n] = createScene(source.plate, grid.cols, grid.rows, grid.cw, grid.ch, grid.glyphFor);
      if (!fresh(n) && source.image) scene.read(source.image, source.image.naturalWidth, source.image.naturalHeight);
    }
    return scene;
  }
  // The film's frame becomes the picture, if it has moved on since it was last read. True when it did.
  function fresh(n) {
    const scene = grid?.pictures[n], video = clipOf(n);
    if (!scene || !video) return false;
    const frame = Math.floor(video.currentTime * (sources[n].plate.fps || 12) + 0.5);
    if (frame === scene.frame) return false;
    scene.frame = frame;
    const t0 = performance.now();
    scene.read(video, video.videoWidth, video.videoHeight);
    cost.read = performance.now() - t0;
    return true;
  }

  // (Re)build the grid for the current size. Returns false when there is nothing to draw with.
  function build() {
    if (failed || !available(current)) return false;
    const next = size();
    if (grid?.key === next.key && canvas.width) return true;
    const { cw, ch, cols, rows, dpr } = next;
    const font = `${Math.round(ch * 0.82)}px ${MONO}`;
    canvas.width = cols * cw; canvas.height = rows * ch;
    canvas.style.width = `${(cols * cw) / dpr}px`; canvas.style.height = `${(rows * ch) / dpr}px`;
    grid = { ...next, atlas: buildAtlas(font, cw, ch), glyphFor: ramp(font, cw, ch), pictures: [], model: null, shown: new Uint16Array(cols * rows) };
    const { final, coarse } = picture(current);
    grid.model = createReveal({ cols, rows, final, coarse, seed });
    g.fillStyle = GROUND; g.fillRect(0, 0, canvas.width, canvas.height);
    return true;
  }

  function stamp(i, j, value) {
    const { cw, ch, cols, atlas, shown } = grid;
    shown[j * cols + i] = value;
    g.drawImage(atlas, (value & 127) * cw, (value >> 7) * ch, cw, ch, i * cw, j * ch, cw, ch);
  }
  function paint(e) {
    const { cols, rows, model, shown } = grid, t0 = performance.now();
    let stamped = 0;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const value = model.at(i, j, e);
        if (value !== shown[j * cols + i]) { stamp(i, j, value); stamped++; }
      }
    cost.paint = performance.now() - t0; cost.cells = stamped;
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
    cancelAnimationFrame(frameId); clearTimeout(frameTimer);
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

  // ---- at rest: the film's frames as they come, one short burst part-way through the turn, and
  // at the end of it the next plate. Without a film, and between those, nothing runs.
  function rest() {
    clearTimeout(idleTimer);
    if (!visible || mode !== "still" || calm()) return;
    for (let n = 1; n < sources.length; n++) { load(n); roll(n); }
    const since = (performance.now() - turnAt) / 1000, burstNext = burstDue && since < BURST.at;
    idleTimer = setTimeout(burstNext ? burst : swap, Math.max(0, (burstNext ? BURST.at : CAROUSEL.every) - since) * 1000);
    pump();
  }
  function pump() {
    const step = () => {
      if (!visible || mode !== "still" || !grid) return;
      const video = clipOf(current);
      if (!video) return;
      if (fresh(current)) paint(Infinity);
      if (!video.paused && !video.ended) next(step);
    };
    step();
  }
  function burst() {
    burstDue = false;
    if (!visible || mode !== "still" || !grid || document.hidden || calm()) return rest();
    mode = "burst";
    const event = grid.model.burst(bursts++), t0 = performance.now(), { cols, rows, shown } = grid;
    const step = () => {
      if (mode !== "burst") return;
      const b = (performance.now() - t0) / 1000;
      // (the film goes on under it: every cell is looked at, not only the ones the burst touches)
      fresh(current);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const value = event.at(i, j, b);
          if (value !== shown[j * cols + i]) stamp(i, j, value);
        }
      if (b < BURST.end) return next(step);
      mode = "still";
      rest();
    };
    step();
  }
  // The next plate that has arrived prints over this one, by the reveal at the carousel's pace.
  function swap() {
    let pick = -1;
    if (visible && mode === "still" && grid && !document.hidden && !calm())
      for (let k = 1; k < sources.length && pick < 0; k++) {
        const n = (current + k) % sources.length;
        if (available(n)) pick = n;
      }
    if (pick < 0) {
      // nothing to change to (or nobody looking): this plate has another turn
      begin(current);
      burstDue = false;
      return rest();
    }
    const { cols, rows } = grid, t0 = performance.now(), { final, coarse } = picture(pick);
    grid.model = createReveal({ cols, rows, final, coarse, before: grid.shown.slice(), seed: seed + ++turns * 13 });
    rewind(current);
    target = pick;
    mode = "swap";
    begin(pick);
    onPlate?.(pick, sources[pick].plate);
    const step = () => {
      if (mode !== "swap") return;
      const e = ((performance.now() - t0) / 1000) * (REVEAL.end / CAROUSEL.print);
      fresh(pick);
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
    if (run && !run.begun) begin(current);
    if (grid && canvas.width) { fresh(current); paint(Infinity); }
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
    get cost() { return { ...cost }; },
    // the film of that plate: null where it has none that plays, else where it is
    get clip() {
      const video = clipOf(target >= 0 ? target : current);
      return video && { time: video.currentTime, playing: !video.paused && !video.ended };
    },
    // The entrance is on screen: the picture, its turn starting over, unless a reveal is waiting or running.
    show() {
      visible = true;
      clearTimeout(releaseTimer);
      const settled = !canvas.width || mode === "still" || mode === "swap";
      settleSwap();
      if (settled) begin(current);
      fit(settled);
    },
    // Another screen is up: nothing runs, and after a while the bitmap is given back.
    hide() {
      visible = false;
      if (clock) finish();
      settleSwap();
      halt();
      mode = "still";
      for (let n = 0; n < sources.length; n++) rewind(n);
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => { if (!visible) { canvas.width = canvas.height = 0; } }, 6000);
    },
    // Empty, waiting for `play`.
    prime() {
      settleSwap();
      halt();
      rewind(current);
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
        begin(current);
        rest();
        return Promise.resolve();
      }
      halt();
      blank();
      rewind(current);
      const { final, coarse } = picture(current);
      fresh(current);
      grid.model = createReveal({ cols: grid.cols, rows: grid.rows, final, coarse, seed });
      mode = "reveal";
      return new Promise((done) => {
        clock = { t0: performance.now(), skipAt: null, skipE: 0, onUi, done, begun: false };
        const step = () => {
          if (!clock) return;
          const e = elapsed();
          if (e >= REVEAL.end) return finish();
          // the film starts so that it is under way as the last of the picture locks
          if (!clock.begun && e >= REVEAL.end - CAROUSEL.print) { clock.begun = true; begin(current); }
          fresh(current);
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
