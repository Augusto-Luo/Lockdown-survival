// The deployment sequence, from "everyone is ready" to the first frame of the match:
//
//   count     the squad's card decodes in on black, the theatre grows in cells under nested frames,
//             a clock shows the room's countdown. A ready taken back calls it off.
//   zero      the camera cuts in on the bunker in three hard jumps
//   solid     the squad's colour fills the screen and holds while the level deploys under it;
//             the first time, that is the whole world being built, and a readout under the card
//             says how far it is
//   break     the colour breaks up in a snake of dot-matrix chunks, crumbles from the bottom, and
//             a wipe uncovers the match, leaving a few crosses behind for a second
//
// Every frame is drawn from `t` alone, so a frame can be asked for by time (a test, a contact
// sheet). The controller at the bottom keeps the clock: it stops at `zero` until the room
// launches and at `hold` until the level is ready.
//
// Adapted from src/zone-intro.js of marathon-like-deepseek-harness-skin, MIT, Copyright (c) 2026
// yasneg616 (licenses/marathon-skin-MIT.txt): the beats, the snake, the crumble and the glow are
// that file's. The map (this game's zones), the card, the marks, the words and the colours are
// this game's own.
import { REGIONS } from "../world/regions.js";
import { ROOM } from "../net/room.js";
import { squadColour, squadInk } from "./squad-colours.js";

const Z = ROOM.countdownSeconds;
export const DEPLOY = Object.freeze({
  card: 0, map: 0.4, push: 0.85, marks: 1.05,
  zero: Z, solid: Z + 0.35, hold: Z + 0.6, hide: Z + 0.75,
  breakAt: Z + 0.8, dissolve: Z + 1.53, wipe: Z + 1.73, reveal: Z + 1.77, clear: Z + 3.1, end: Z + 3.25,
});
const D = DEPLOY;
// The snake covers the screen in 0.63 s; the wipe runs its path in half a second with the match
// a couple of chunks behind it.
const SNAKE = 0.63, WIPE = 0.5, SWEEP = 0.6;
// A slow creep under the frames, then three hard cuts to solid colour.
const JUMPS = [[0, 1.9], [0.18, 2.65], [0.28, 3.8]];
const DISPLAY = '"Industrial GRID", "Arial Black", "PingFang SC", "Microsoft YaHei", sans-serif';
const MONO = '"Industrial SIGNAL", "IBM Plex Mono", Consolas, "PingFang SC", "Microsoft YaHei", monospace';
const SCRAMBLE = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const INK = "#0B0C0D", PAPER = "#ECECE8", ACCENT = "#C1FE04", DANGER = "#FF3B3B";

function hash(a, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
function noise(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const s = (v) => v * v * (3 - 2 * v), n = (i, j) => hash(seed + Math.imul(i, 374761393), Math.imul(j, 668265263));
  const a = n(xi, yi), b = n(xi + 1, yi), c = n(xi, yi + 1), d = n(xi + 1, yi + 1), u = s(xf), v = s(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
function mix(a, b, k) {
  const x = rgb(a), y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(",")})`;
}

// ---------------------------------------------------------------- the theatre

const POLYS = REGIONS.zones.map((zone) => zone.poly);
const THEATRE = (() => {
  const xs = POLYS.flat().map((p) => p[0]), zs = POLYS.flat().map((p) => p[1]);
  const bunker = REGIONS.underground.corners;
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
    bunker: [bunker.reduce((sum, p) => sum + p[0], 0) / bunker.length, bunker.reduce((sum, p) => sum + p[1], 0) / bunker.length],
  };
})();
function inside(poly, x, z) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

// What one sequence shows. `squad`: { callsign, name, colour "#RRGGBB" }; `lines`: the two typed
// lines; `notes`: the two small ones; `gates`: [[x, z]] in world metres.
export function deploySet({ squad = {}, lines = [], notes = [], gates = [], dpr = 1 } = {}) {
  const callsign = String(squad.callsign || "SQUAD").toUpperCase();
  const hound = squad.id ? squad.id === "hounds" : callsign === "HOUND";
  const field = /^#[0-9a-f]{6}$/i.test(squad.colour || "") ? squad.colour : squadColour(hound ? "hounds" : "alpha");
  return {
    callsign, name: squad.name || "", seed: seedOf(callsign), dpr,
    lines: [lines[0] || "", lines[1] || ""], notes: [notes[0] || "", notes[1] || ""], gates, load: null,
    colors: hound
      ? { field, ink: "#FFFFFF", line: "#E82940", time: "#ECECEF", hot: "#F2F3F4", white: "#FFFFFF", onField: squadInk("hounds") }
      : { field, ink: PAPER, line: ACCENT, time: DANGER, hot: ACCENT, white: "#F2F2EE", onField: INK },
    cache: {},
  };
}

// The theatre as cells: the zones of the map (1), the lines between two zones (3), and loose
// blocks of the campus around it (2). North is up. The middle of the theatre sits in the middle
// of the screen.
function theatre(S, W, H) {
  const key = `${W}x${H}`;
  if (S.cache.map?.key === key) return S.cache.map;
  const cols = 46, cell = W / cols, rows = Math.ceil(H / cell) + 1;
  const kind = new Uint8Array(cols * rows), order = new Float32Array(cols * rows);
  const scale = Math.min((W * 0.62) / (THEATRE.maxX - THEATRE.minX), (H * 0.94) / (THEATRE.maxZ - THEATRE.minZ));
  const cx = (THEATRE.minX + THEATRE.maxX) / 2, cz = (THEATRE.minZ + THEATRE.maxZ) / 2;
  const at = (x, z) => [W / 2 + (x - cx) * scale, H / 2 + (z - cz) * scale];
  const zone = new Int8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = cx + ((i + 0.5) * cell - W / 2) / scale, z = cz + ((j + 0.5) * cell - H / 2) / scale;
    zone[j * cols + i] = POLYS.findIndex((poly) => inside(poly, x, z));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, own = zone[k];
    if (own >= 0) {
      // a line where the zone to the east or to the south is another one
      const east = i + 1 < cols ? zone[k + 1] : own, south = j + 1 < rows ? zone[k + cols] : own;
      kind[k] = (east >= 0 && east !== own) || (south >= 0 && south !== own) ? 3 : 1;
    } else {
      const nx = (i + 0.5 - cols / 2) / (cols * 0.5), ny = (j + 0.5 - rows / 2) / (rows * 0.5);
      const v = 0.62 * noise(S.seed, i / 6, j / 6) + 0.38 * noise(S.seed ^ 0x5bd1e995, i / 2.6, j / 2.6) + 0.36 - Math.hypot(nx / 0.9, ny / 1.05) * 0.5;
      if (v > 0.44) kind[k] = 2;
    }
    order[k] = hash(S.seed + (i >> 2) * 31, (j >> 2) * 17) * 0.7 + hash(i, j + S.seed) * 0.3;
  }
  const [bx, by] = at(...THEATRE.bunker);
  return (S.cache.map = { key, cols, rows, cell, kind, order, fx: W / 2, fy: H / 2, bx, by, gates: S.gates.map(([x, z]) => at(x, z)) });
}
function theatreCanvas(S, map) {
  if (S.cache.mapCanvas?.key === map.key) return S.cache.mapCanvas.canvas;
  const px = 12, canvas = document.createElement("canvas");
  canvas.width = map.cols * px;
  canvas.height = map.rows * px;
  const g = canvas.getContext("2d"), { field } = S.colors;
  // Deeper than the colour itself: the card is read over the map, and the full colour is kept
  // for the moment it fills the screen.
  const tone = (k) => mix(field, "#000000", k);
  const fill = { 1: tone(0.46), 2: tone(0.8), 3: tone(0.7) }, dot = { 1: tone(0.62), 2: tone(0.88), 3: tone(0.8) };
  for (let j = 0; j < map.rows; j++) for (let i = 0; i < map.cols; i++) {
    const k = map.kind[j * map.cols + i];
    if (!k) continue;
    g.fillStyle = fill[k];
    g.fillRect(i * px, j * px, px, px);
    g.fillStyle = dot[k];
    for (let y = 1; y < px; y += 4) for (let x = 1; x < px; x += 4) g.fillRect(i * px + x, j * px + y, 2, 2);
  }
  S.cache.mapCanvas = { key: map.key, canvas };
  return canvas;
}
function zoomAt(t) {
  if (t < D.push) return 1;
  if (t < D.zero) return 1 + 0.32 * Math.pow(prog(t, D.push, D.zero), 1.4);
  let z = 1.32;
  for (const [at, v] of JUMPS) if (t >= D.zero + at) z = v * (1 + 0.35 * (t - D.zero - at));
  return z;
}

// ---------------------------------------------------------------- the break

// A snake: three rows, the first filled left to right, the second back from the right, the third
// left to right again, a chunk at a time. The image then crumbles from the bottom, and the same
// path carries the wipe with the match right behind it, leaving clumps of crosses.
function breakUp(S, W, H) {
  const key = `${W}x${H}`;
  if (S.cache.brk?.key === key) return S.cache.brk;
  const seed = S.seed ^ 0x27d4eb2f, unit = H / 6, units = W / unit, path = [];
  for (let r = 0; r < 3; r++) {
    const y = Math.round((r * H) / 3), h = Math.round(((r + 1) * H) / 3) - y;
    let a = 0, n = 0;
    while (units - a > 1e-6) {
      const pick = hash(seed + r * 31, n * 7 + 1), size = pick < 0.35 ? 1 : pick < 0.65 ? 2 : pick < 0.9 ? 3 : 5;
      const left = units - a, len = n >= 3 || left < size + 1 ? left : size;
      const x0 = Math.round(a * unit), x1 = a + len >= units - 1e-6 ? W : Math.round((a + len) * unit);
      path.push({ x: r % 2 ? W - x1 : x0, y, w: x1 - x0, h, row: r });
      a += len;
      n++;
    }
  }
  const N = path.length, step = SNAKE / N;
  // each chunk lands bright and settles a little before the next one lands
  path.forEach((c, k) => {
    const on = D.breakAt + k * step;
    Object.assign(c, { k, on, white: on + step * (k === N - 1 ? 1.1 : 0.75), wipe: D.wipe + (k / N) * WIPE, reveal: D.reveal + (k / N) * SWEEP });
  });
  const owner = (x, y) => path.find((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) ?? path[N - 1];
  // the crumble: small runs of the image, the bottom going first
  const bits = [], bit = H / 12, cols = Math.ceil(W / bit);
  for (let j = 0; j < 12; j++) {
    const y = Math.round(j * bit), h = Math.round((j + 1) * bit) - y;
    for (let i = 0; i < cols;) {
      const run = 1 + Math.floor(hash(seed + j * 53, i) * 4), x = Math.round(i * bit), x1 = Math.min(W, Math.round((i + run) * bit));
      bits.push({ x, y, w: x1 - x, h, clear: D.dissolve + (1 - (y + h / 2) / H) * 0.13 + hash(seed + i, j * 11) * 0.06 });
      i += run;
    }
  }
  // what the wipe leaves behind: clumps of crosses, some on black, nearly all gone at once
  const marks = [];
  for (let j = 0; j < 12; j++) for (let i = 0; i < cols; i++) {
    if (noise(seed ^ 0x51ed, i / 2.2, j / 2.2) * 0.75 + hash(seed + i * 131, j * 17 + 5) * 0.25 < 0.6) continue;
    const x = Math.round(i * bit), y = Math.round(j * bit), w = Math.min(W, Math.round((i + 1) * bit)) - x, h = Math.round((j + 1) * bit) - y;
    const from = Math.max(owner(x, y + h / 2).reveal, owner(x + w - 1, y + h / 2).reveal), q = hash(seed + j * 7, i * 29);
    marks.push({ x, y, w, h, kind: hash(seed + i, j * 3 + 1) < 0.22 ? "black" : "cross", from, until: q < 0.3 ? Math.min(D.clear, from + 0.2 + q * 2) : D.clear - 0.06 + hash(seed + i * 3, j) * 0.12 });
  }
  return (S.cache.brk = { key, path, bits, marks });
}
// The squad's colour as a dot-matrix image, drawn once per size: round dots, irregular panels of
// crosses on a deep tone, a few near-black panels with sparse dots, soft blotches. The flash is
// the same image lit up.
function mosaic(S, W, H) {
  const dpr = S.dpr || 1, key = `${W}x${H}@${dpr}`;
  if (S.cache.mosaic?.key === key) return S.cache.mosaic;
  const p = Math.max(5, H / 80), cols = Math.ceil(W / p), rows = Math.ceil(H / p);
  const kind = new Uint8Array(cols * rows), seed = S.seed ^ 0x6a09e667, { field } = S.colors;
  for (let n = 0; n < Math.round((cols * rows) / 200); n++) {
    const w = 4 + Math.floor(hash(seed + n, 1) * 11), h = 3 + Math.floor(hash(seed + n, 2) * 9);
    const x0 = Math.floor(hash(seed + n, 3) * cols) - 2, y0 = Math.floor(hash(seed + n, 4) * rows) - 2, k = hash(seed + n, 5) < 0.74 ? 1 : 2;
    for (let j = Math.max(0, y0); j < Math.min(rows, y0 + h); j++) for (let i = Math.max(0, x0); i < Math.min(cols, x0 + w); i++) kind[j * cols + i] = k;
  }
  const shade = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) shade[j * cols + i] = Math.min(3, Math.floor(Math.max(0, noise(seed, i / 7, j / 7) * 0.75 + hash(i + seed, j) * 0.25 - 0.3) * 7));
  const draw = (pal) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const g = canvas.getContext("2d");
    g.scale(dpr, dpr);
    g.fillStyle = pal.base;
    g.fillRect(0, 0, W, H);
    const dots = pal.dots.map(() => new Path2D()), xs = new Path2D(), sparse = new Path2D(), r = p * 0.4, a = p * 0.23;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = i * p, y = j * p, cx = x + p / 2, cy = y + p / 2, k = kind[j * cols + i];
      if (k) {
        g.fillStyle = k === 1 ? pal.deep : pal.void;
        g.fillRect(x, y, p + 0.5, p + 0.5);
        if (k === 1) { xs.moveTo(cx - a, cy - a); xs.lineTo(cx + a, cy + a); xs.moveTo(cx + a, cy - a); xs.lineTo(cx - a, cy + a); }
        else if (i % 3 === 1 && j % 3 === 1) { sparse.moveTo(cx + p * 0.15, cy); sparse.arc(cx, cy, p * 0.15, 0, Math.PI * 2); }
        continue;
      }
      const d = dots[shade[j * cols + i]];
      d.moveTo(cx + r, cy);
      d.arc(cx, cy, r, 0, Math.PI * 2);
    }
    dots.forEach((d, k) => { g.fillStyle = pal.dots[k]; g.fill(d); });
    g.strokeStyle = pal.cross;
    g.lineWidth = Math.max(1, p * 0.13);
    g.stroke(xs);
    g.fillStyle = pal.cross;
    g.fill(sparse);
    for (let n = 0; n < 9; n++) {
      const x = hash(seed + n, 11) * W, y = hash(seed + n, 12) * H, rad = p * (4 + hash(seed + n, 13) * 8), grad = g.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, pal.blot);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    return canvas;
  };
  const dark = draw({ base: mix(field, "#000000", 0.32), deep: mix(field, "#000000", 0.68), void: mix(field, "#000000", 0.9), cross: mix(field, "#000000", 0.04), blot: "rgba(0,0,0,.3)",
    dots: [0, 0.14, 0.28, 0.44].map((k) => mix(field, "#000000", k)) });
  const flash = draw({ base: mix(field, "#FFFFFF", 0.42), deep: mix(field, "#FFFFFF", 0.16), void: mix(field, "#000000", 0.35), cross: mix(field, "#FFFFFF", 0.7), blot: "rgba(0,0,0,.18)",
    dots: [0.9, 0.8, 0.68, 0.55].map((k) => mix(field, "#FFFFFF", k)) });
  return (S.cache.mosaic = { key, dark, flash });
}
// The screen between the crumble and the wipe, and the leftovers, as repeating tiles: a cross in
// the squad's colour around the edge (where the HUD is), a grey hollow square over the view.
function tile(g, S, kind, H) {
  const dpr = S.dpr || 1, key = `${kind}@${dpr}@${H}`;
  S.cache.tiles ??= {};
  if (S.cache.tiles[key]) return S.cache.tiles[key];
  const q = Math.max(6, Math.round((H / (kind === "cross" ? 49 : 69)) * dpr)), canvas = document.createElement("canvas");
  canvas.width = canvas.height = q;
  const x = canvas.getContext("2d"), m = q / 2, { field } = S.colors;
  if (kind === "edge") {
    x.fillStyle = mix("#000000", field, 0.1); x.fillRect(0, 0, q, q);
    x.fillStyle = mix("#000000", field, 0.8);
    const a = Math.round(q * 0.3), w = Math.max(1, Math.round(q * 0.13));
    x.fillRect(m - a, m - w / 2, a * 2, w); x.fillRect(m - w / 2, m - a, w, a * 2);
  }
  if (kind === "view") {
    x.fillStyle = "#08090B"; x.fillRect(0, 0, q, q);
    const s = Math.round(q * 0.56), w = Math.max(1, Math.round(q * 0.1));
    x.strokeStyle = "#767983"; x.lineWidth = w; x.strokeRect(m - s / 2 + w / 2, m - s / 2 + w / 2, s - w, s - w);
  }
  if (kind === "cross") {
    const a = Math.round(q * 0.33), w = Math.max(1.5, q * 0.19);
    x.fillStyle = field; x.globalAlpha = 0.28;
    x.fillRect(m - a - 1, m - w / 2 - 1, a * 2 + 2, w + 2); x.fillRect(m - w / 2 - 1, m - a - 1, w + 2, a * 2 + 2);
    x.globalAlpha = 1;
    x.fillRect(m - a, m - w / 2, a * 2, w); x.fillRect(m - w / 2, m - a, w, a * 2);
  }
  const pattern = g.createPattern(canvas, "repeat");
  pattern.setTransform?.(new DOMMatrix().scale(1 / dpr));
  return (S.cache.tiles[key] = pattern);
}

// ---------------------------------------------------------------- the card and the marks

function text(g, str, x, y, { font, size, color, align = "center", spacing = 0, weight = "" }) {
  g.font = `${weight} ${size}px ${font}`.trim();
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  if ("letterSpacing" in g) g.letterSpacing = `${spacing}px`;
  g.fillText(str, x, y);
  if ("letterSpacing" in g) g.letterSpacing = "0px";
}
// The squad's mark: a plate with one cut corner and the callsign's initial cut out of it, shown a
// row at a time.
function mark(g, S, cx, cy, size, color, under, reveal) {
  const rows = 8, shown = Math.floor(reveal * rows + 1e-6);
  if (shown <= 0) return;
  const x0 = cx - size / 2, y0 = cy - size / 2, cut = size * 0.28;
  g.save();
  g.beginPath();
  for (let r = 0; r < Math.min(rows, shown); r++) g.rect(x0 - 2, y0 + (r * size) / rows, size + 4, size / rows + 0.5);
  g.clip();
  g.beginPath();
  g.moveTo(x0, y0); g.lineTo(x0 + size - cut, y0); g.lineTo(x0 + size, y0 + cut); g.lineTo(x0 + size, y0 + size); g.lineTo(x0, y0 + size);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  text(g, S.callsign[0], cx - size * 0.02, cy + size * 0.3, { font: DISPLAY, size: size * 0.8, color: under, weight: "900" });
  g.restore();
}
// The card: the mark, the callsign decoding in, two typed lines, two small ones.
function card(g, S, W, H, t, color, under) {
  const u = Math.min(W / 1280, H / 720), cx = W / 2;
  const jitter = t < D.card + 0.4 && Math.floor(t * 30) % 5 === 0 ? Math.round((hash(Math.floor(t * 30), S.seed) - 0.5) * 14 * u) : 0;
  mark(g, S, cx + jitter, H * 0.392, 46 * u, color, under, easeOut(prog(t, D.card, D.card + 0.35)));
  if (t < D.card + 0.12) return;
  const chars = [...S.callsign], tick = Math.floor(t / 0.045);
  const title = chars.map((ch, i) => (t >= D.card + 0.25 + i * 0.045 || ch === " " ? ch : SCRAMBLE[Math.floor(hash(tick, i + S.seed) * SCRAMBLE.length)])).join("");
  text(g, title, cx, H * 0.512, { font: DISPLAY, size: Math.round(Math.min(58 * u, ((W * 0.8) / Math.max(6, chars.length)) * 1.25)), color, spacing: 3 * u, weight: "900" });
  const typed = Math.max(0, Math.floor((t - D.card - 0.3) * 95)), mono = Math.max(10, Math.round(13.5 * u));
  text(g, S.lines[0].slice(0, typed), cx, H * 0.553, { font: MONO, size: mono, color, spacing: 1.2 * u });
  text(g, S.lines[1].slice(0, Math.max(0, typed - S.lines[0].length)), cx, H * 0.58, { font: MONO, size: mono, color, spacing: 1.2 * u });
  if (t > D.card + 0.9) {
    const tiny = Math.max(9, Math.round(9 * u));
    text(g, S.notes[0], cx, H * 0.61, { font: MONO, size: tiny, color, spacing: 0.6 * u });
    text(g, S.notes[1], cx, H * 0.61 + tiny * 1.4, { font: MONO, size: tiny, color, spacing: 0.6 * u });
  }
}
// How far the world is, under the card while the colour holds: a row of cells that fill one at a
// time, the step in words and the figure. Drawn only once a load has reported, so a match whose
// world is already there holds on the plain card.
const LOAD_CELLS = 28;
function loadout(g, S, W, H, color) {
  if (!S.load) return;
  const u = Math.min(W / 1280, H / 720), cx = W / 2, k = clamp(S.load.k);
  const cell = Math.round(9 * u), gap = Math.max(2, Math.round(3 * u)), w = LOAD_CELLS * cell + (LOAD_CELLS - 1) * gap;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(H * 0.69), lit = Math.round(k * LOAD_CELLS), lw = Math.max(1, Math.round(u));
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = lw;
  for (let i = 0; i < LOAD_CELLS; i++) {
    const x = x0 + i * (cell + gap);
    if (i < lit) g.fillRect(x, y0, cell, cell);
    else g.strokeRect(x + lw / 2, y0 + lw / 2, cell - lw, cell - lw);
  }
  const mono = Math.max(10, Math.round(12 * u)), y = y0 + cell + mono * 1.7;
  text(g, S.load.label, x0, y, { font: MONO, size: mono, color, align: "left", spacing: 1.2 * u });
  text(g, `${String(Math.round(k * 100)).padStart(2, "0")}%`, x0 + w, y, { font: MONO, size: mono, color, align: "right", spacing: 1.2 * u, weight: "700" });
}
// What sits on the map: nested frames, the bunker and its gates, stickers, and the clock (which
// reads `clock`, so a still frame can show every mark and any second).
function marks(g, S, W, H, t, z, map, clock = t) {
  const cut = t >= D.zero + JUMPS[1][0];
  const u = Math.min(W / 1280, H / 720), { line, ink, time, white } = S.colors, lw = Math.max(1, 1.6 * u) / z, { fx, fy } = map;
  g.lineWidth = lw;
  g.strokeStyle = line;
  [[0.82, 0.67], [0.6, 0.49], [0.48, 0.38], [0.39, 0.31], [0.34, 0.28]].forEach(([w, h], k) => {
    const p = easeOut(prog(t, D.push + k * 0.07, D.push + 0.35 + k * 0.07));
    if (!p || cut) return;
    const x0 = fx - (W * w) / 2, y0 = fy - (H * h) / 2, x1 = fx + (W * w) / 2, y1 = fy + (H * h) / 2;
    g.beginPath();
    g.moveTo(fx - (fx - x0) * p, y0); g.lineTo(fx + (x1 - fx) * p, y0); g.moveTo(fx - (fx - x0) * p, y1); g.lineTo(fx + (x1 - fx) * p, y1);
    g.moveTo(x0, fy - (fy - y0) * p); g.lineTo(x0, fy + (y1 - fy) * p); g.moveTo(x1, fy - (fy - y0) * p); g.lineTo(x1, fy + (y1 - fy) * p);
    g.stroke();
  });
  const at = (dx, dy) => [fx + dx * W, fy + dy * H];
  const show = (k) => t >= D.marks + k * 0.11 && !(t < D.marks + k * 0.11 + 0.12 && Math.floor(t * 40) % 2);
  const s = (15 * u) / Math.sqrt(z);
  // the bunker: a crossed square, two pennants, a sideways label (gone once the camera sits on it)
  if (show(0) && !cut) {
    const x = map.bx, y = map.by;
    g.fillStyle = ink; g.fillRect(x - s / 2, y - s / 2, s, s);
    g.strokeStyle = "#000000"; g.lineWidth = Math.max(1, 1.5 * u) / Math.sqrt(z);
    g.beginPath(); g.moveTo(x - s * 0.3, y - s * 0.3); g.lineTo(x + s * 0.3, y + s * 0.3); g.moveTo(x + s * 0.3, y - s * 0.3); g.lineTo(x - s * 0.3, y + s * 0.3); g.stroke();
    g.fillStyle = ink;
    for (const o of [0.95, 1.6]) { g.beginPath(); g.moveTo(x + s * 0.5, y + s * o - s * 0.32); g.lineTo(x - s * 0.25, y + s * o); g.lineTo(x + s * 0.5, y + s * o + s * 0.32); g.fill(); }
    g.save(); g.translate(x - s * 0.95, y + s * 2.1); g.rotate(-Math.PI / 2);
    text(g, "BUNKER // BOUNTY", 0, 0, { font: MONO, size: Math.max(6, (7 * u) / Math.sqrt(z)), color: ink, align: "left", spacing: 0.6 * u });
    g.restore();
  }
  // its eight gates: a white square, black inside, a white core
  map.gates.forEach(([x, y], k) => {
    if (!show(1 + (k % 4))) return;
    const r = (5 * u) / Math.sqrt(z);
    g.fillStyle = white; g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = "#000000"; g.fillRect(x - r * 0.55, y - r * 0.55, r * 1.1, r * 1.1);
    g.fillStyle = white; g.fillRect(x - r * 0.22, y - r * 0.22, r * 0.44, r * 0.44);
  });
  const dots = (dx, dy, cols, rows, k) => {
    if (!show(k)) return;
    const [x, y] = at(dx, dy), d = 3.2 * u, gap = 9 * u;
    g.fillStyle = white;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) g.fillRect(x + i * gap, y + j * gap, d, d);
  };
  dots(-0.075, -0.235, 4, 3, 5);
  dots(0.215, 0.115, 4, 4, 6);
  if (show(4)) {
    const [x, y] = at(0.255, -0.29), bw = 34 * u, bh = 3.4 * u;
    g.fillStyle = white;
    for (let i = 0; i < 5; i++) g.fillRect(x + (i % 2 ? 5 * u : 0), y + i * bh * 1.75, bw - (i % 2 ? 5 * u : 0), bh);
  }
  if (show(7)) {
    g.fillStyle = time;
    for (let i = 0; i < 6; i++) { const [x, y] = at(0.27 + i * 0.009, 0.2 - i * 0.016); g.fillRect(x, y, 4 * u, 3 * u); }
    for (const [dx, dy] of [[-0.43, -0.12], [0.36, -0.07], [-0.3, 0.27]]) { const [x, y] = at(dx, dy); g.fillRect(x, y, 6 * u, 2.5 * u); }
  }
  // the clock: the seconds left, lit for a moment each time one goes
  if (clock >= D.card + 0.15 && !cut) {
    const left = Math.max(0, Math.ceil(D.zero - clock - 1e-6)), since = clock - Math.floor(clock), lit = clock > 0.3 && since < 0.09;
    const [x, y] = at(-0.24, -0.27), size = 58 * u, color = lit || left === 0 ? white : time;
    text(g, "DEPLOY IN", x, y, { font: MONO, size: Math.max(9, 12 * u), color, spacing: 2.4 * u });
    text(g, `00:${String(left).padStart(2, "0")}`, x, y + size * 0.98, { font: DISPLAY, size, color, weight: "900", spacing: 2 * u });
  }
}

// ---------------------------------------------------------------- one frame

function paint(g, W, H, t, S) {
  const dpr = S.dpr || 1;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.imageSmoothingEnabled = false;
  if (t >= D.end) return;
  const { field, ink } = S.colors;
  if (t < D.breakAt) {
    if (t < D.solid) {
      g.fillStyle = "#000000";
      g.fillRect(0, 0, W, H);
      if (t >= D.map) {
        const map = theatre(S, W, H), src = theatreCanvas(S, map), px = src.width / map.cols, z = zoomAt(t);
        // the first cut closes on the theatre, the next two on the bunker
        const onBunker = t >= D.zero + JUMPS[1][0];
        g.save();
        g.translate(W / 2, H / 2);
        g.scale(z, z);
        g.translate(-(onBunker ? map.bx : map.fx), -(onBunker ? map.by : map.fy));
        const grown = prog(t, D.map, D.map + 1);
        if (grown >= 1) g.drawImage(src, 0, 0, map.cols * map.cell, map.rows * map.cell);
        else for (let j = 0; j < map.rows; j++) for (let i = 0; i < map.cols; i++) {
          const k = j * map.cols + i;
          if (map.kind[k] && map.order[k] < grown) g.drawImage(src, i * px, j * px, px, px, i * map.cell, j * map.cell, map.cell + 0.5, map.cell + 0.5);
        }
        marks(g, S, W, H, t, z, map);
        g.restore();
      }
      card(g, S, W, H, t, ink, "#000000");
    } else {
      g.fillStyle = field;
      g.fillRect(0, 0, W, H);
      // the card comes back in ink on the colour, and goes before the snake
      g.globalAlpha = 1 - prog(t, D.hold, D.hide);
      card(g, S, W, H, 99, S.colors.onField, field);
      loadout(g, S, W, H, S.colors.onField);
      g.globalAlpha = 1;
    }
    return;
  }
  const B = breakUp(S, W, H), M = mosaic(S, W, H);
  const piece = (src, x, y, w, h) => {
    const sw = Math.min(w * dpr, src.width - x * dpr), sh = Math.min(h * dpr, src.height - y * dpr);
    if (sw > 0 && sh > 0) g.drawImage(src, x * dpr, y * dpr, sw, sh, x, y, sw / dpr, sh / dpr);
  };
  if (t < D.dissolve) {
    g.fillStyle = field;
    g.fillRect(0, 0, W, H);
    for (const c of B.path) if (t >= c.on) piece(t < c.white ? M.flash : M.dark, c.x, c.y, c.w, c.h);
    return;
  }
  const under = B.path.filter((c) => t < c.wipe);
  if (under.length) {
    g.save();
    g.beginPath();
    for (const c of under) g.rect(c.x, c.y, c.w, c.h);
    g.clip();
    g.fillStyle = tile(g, S, "edge", H);
    g.fillRect(0, 0, W, H);
    g.fillStyle = tile(g, S, "view", H);
    const q = H / 69, snap = (v) => Math.round(v / q) * q;
    g.fillRect(snap(W * 0.1), snap(H * 0.13), snap(W * 0.8), snap(H * 0.68));
    g.restore();
  }
  for (const b of B.bits) if (t < b.clear) piece(M.dark, b.x, b.y, b.w, b.h);
  g.fillStyle = S.colors.hot;
  for (const c of B.path) if (t >= c.wipe && t < c.reveal) g.fillRect(c.x, c.y, c.w, c.h);
  const cross = tile(g, S, "cross", H);
  for (const m of B.marks) {
    if (t < m.from || t >= m.until) continue;
    if (m.kind === "black") { g.fillStyle = "rgba(0,0,0,.82)"; g.fillRect(m.x, m.y, m.w, m.h); }
    g.fillStyle = cross;
    g.fillRect(m.x, m.y, m.w, m.h);
  }
}
// Everything glows like a lit panel. Only the halo is added: a small blurred copy of the frame,
// less the frame itself, so flat colour keeps its colour and light spills around dots, crosses
// and the edges of blocks.
function glow(g, S, strength) {
  const src = g.canvas;
  if (!src?.width) return;
  const w = Math.max(1, Math.round(src.width / 8)), h = Math.max(1, Math.round(src.height / 8));
  let small = S.cache.glow, halo = S.cache.halo;
  if (!small || small.width !== w || small.height !== h) { small = document.createElement("canvas"); small.width = w; small.height = h; S.cache.glow = small; }
  if (!halo || halo.width !== src.width || halo.height !== src.height) { halo = document.createElement("canvas"); halo.width = src.width; halo.height = src.height; S.cache.halo = halo; }
  const x = small.getContext("2d");
  x.clearRect(0, 0, w, h); x.imageSmoothingEnabled = true; x.filter = "blur(1.6px)"; x.drawImage(src, 0, 0, w, h); x.filter = "none";
  const y = halo.getContext("2d");
  y.globalCompositeOperation = "source-over"; y.clearRect(0, 0, halo.width, halo.height); y.imageSmoothingEnabled = true; y.drawImage(small, 0, 0, halo.width, halo.height);
  y.globalCompositeOperation = "difference"; y.drawImage(src, 0, 0); y.globalCompositeOperation = "source-over";
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "lighter"; g.globalAlpha = strength; g.drawImage(halo, 0, 0); g.restore();
}
// The frame at time `t` (seconds). No glow on the flat colour (a halo would wash out the ink on
// it), and none once the match starts to show (the canvas is mostly clear there).
export function deployFrame(g, W, H, t, S) {
  paint(g, W, H, t, S);
  if (t < D.solid || (t >= D.breakAt && t < D.dissolve)) glow(g, S, 0.8);
}
// Without motion: the card and the whole map stand still, the clock counts, the colour comes and
// goes at once.
function stillFrame(g, W, H, t, S) {
  if (t >= D.breakAt) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); return; }
  if (t >= D.zero) return paint(g, W, H, Math.max(t, D.solid), S);
  const dpr = S.dpr || 1, map = theatre(S, W, H), src = theatreCanvas(S, map);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#000000";
  g.fillRect(0, 0, W, H);
  g.drawImage(src, 0, 0, map.cols * map.cell, map.rows * map.cell);
  // every mark in place, and the second that is running
  marks(g, S, W, H, D.zero - 0.5, 1, map, Math.floor(t) + 0.5);
  card(g, S, W, H, 99, S.colors.ink, "#000000");
}

// ---------------------------------------------------------------- the controller

// host: the element the sequence covers (the UI root). onTick(secondsLeft) at every second of the
// count; onAbort() when the player calls it off (Esc or the button). onCharge(true) when a sequence
// starts and onCharge(false) when it goes before the level was ready (called off, or the deployment
// failed): the launch music, which ends by itself once the level is released.
export function createDeployIntro({ host, onTick = () => {}, onAbort = () => {}, onCharge = () => {}, still = () => false } = {}) {
  let run = null;

  function dispose() {
    if (!run) return;
    const { root, frame, timers, onKey, fit } = run;
    if (!run.state.released) onCharge(false);
    cancelAnimationFrame(frame.id);
    for (const id of timers) clearTimeout(id);
    removeEventListener("keydown", onKey, true);
    removeEventListener("resize", fit);
    root.remove();
    run = null;
  }

  // Start the sequence. `from`: where on the clock (DEPLOY.zero for a launch nobody counted in).
  function arm(info, { from = 0 } = {}) {
    dispose();
    const root = document.createElement("div");
    root.className = "dp-intro";
    root.innerHTML = `<canvas aria-hidden="true"></canvas>
      <p class="dp-say" role="status" aria-live="polite"></p>
      <button class="ax-btn dp-abort" type="button"><b>取消出击</b><span>ESC</span></button>`;
    const canvas = root.querySelector("canvas"), g = canvas.getContext("2d"), say = root.querySelector(".dp-say"), button = root.querySelector(".dp-abort");
    const quiet = Boolean(still());
    const S = deploySet({ ...info, dpr: 1 });
    const state = { t: from, committed: false, released: false, live: false, last: 0, shown: -1, solid: null, solidSeen: false, done: null, onLive: null, onClock: null, anchor: null, since: 0, releasedAt: 0 };
    const waitSolid = new Promise((ok) => { state.solid = ok; }), waitDone = new Promise((ok) => { state.done = ok; });
    const fit = () => {
      S.dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(innerWidth * S.dpr);
      canvas.height = Math.round(innerHeight * S.dpr);
      S.cache.tiles = {};
    };
    const abort = () => { if (!state.committed) onAbort(); };
    // Until the match shows, keys stop here: nothing under the sequence should hear them.
    const onKey = (event) => {
      if (state.live) return;
      event.stopImmediatePropagation();
      if (["Escape", "Enter", "NumpadEnter", "Space", "Tab"].includes(event.code)) event.preventDefault();
      if (event.code === "Escape" && !event.repeat) abort();
    };
    const goLive = () => {
      if (state.live) return;
      state.live = true;
      root.classList.add("live"); // lets the pointer through
      state.onLive?.();
    };
    const frame = { id: 0 };
    const step = (stamp) => {
      // a long frame (the level deploying) does not skip the picture ahead
      const raw = state.last ? (stamp - state.last) / 1000 : 0, dt = Math.min(0.1, raw);
      state.last = stamp;
      const limit = !state.committed ? D.zero - 0.001 : !state.anchor ? D.hold : Infinity; // held until the clock is pinned
      state.t = Math.min(limit, state.t + dt);
      // Released: the level is there. Its first frames are the costly ones, so the clock is pinned
      // to wall time only once a frame has come through at an ordinary pace (or 0.6 s have gone);
      // onClock gets the time left until the controls go live, and the start-up phrase is laid
      // against that. From there the picture keeps wall time, so the two land together.
      if (state.released && !state.anchor && (++state.since > 1 && raw < 0.1 || stamp - state.releasedAt > 600)) {
        state.anchor = { t: state.t, stamp };
        state.onClock?.(Math.max(0, (quiet ? D.breakAt : D.dissolve) - state.t));
      }
      if (state.anchor) state.t = Math.max(state.t, state.anchor.t + (stamp - state.anchor.stamp) / 1000);
      const t = state.t, left = Math.max(0, Math.ceil(D.zero - t - 1e-6));
      if (!state.committed && left !== state.shown) {
        state.shown = left;
        say.textContent = `${left} 秒后出击，按 Esc 取消`;
        onTick(left);
      }
      (quiet ? stillFrame : deployFrame)(g, innerWidth, innerHeight, t, S);
      if (t >= D.solid) {
        // The first frame of flat colour has to reach the screen before the level starts
        // deploying under it; the break's image is built in that frame too.
        if (!state.solidSeen) {
          state.solidSeen = true;
          mosaic(S, innerWidth, innerHeight);
        } else {
          state.solid?.();
          state.solid = null;
        }
      }
      if (state.released && t >= (quiet ? D.breakAt : D.dissolve)) goLive();
      if (t >= (quiet ? D.breakAt : D.end)) { const done = state.done; dispose(); done(); return; }
      frame.id = requestAnimationFrame(step);
    };
    run = { root, frame, timers: [], onKey, fit, state, waitSolid, waitDone, button, set: S, say, quiet };
    button.addEventListener("click", abort);
    addEventListener("keydown", onKey, true);
    addEventListener("resize", fit);
    host.append(root);
    fit();
    document.activeElement?.blur?.(); // no button under the sequence keeps the keyboard
    if (from >= D.zero) button.hidden = true;
    frame.id = requestAnimationFrame(step);
    onCharge(true);
    return api;
  }

  const api = {
    arm,
    get active() { return Boolean(run); },
    get committed() { return Boolean(run?.state.committed); },
    // The count was called off: back to what is underneath.
    abort() { if (run && !run.state.committed) dispose(); },
    // Gone at once, wherever it was (the deployment failed).
    drop() { dispose(); },
    // The room launched. Resolves once the screen is one colour (or, with the page in the
    // background where no frame is drawn, shortly after).
    commit() {
      if (!run) return Promise.resolve();
      const { state, button, timers, waitSolid } = run;
      if (!state.committed) {
        state.committed = true;
        state.t = Math.max(state.t, D.zero);
        button.hidden = true;
        timers.push(setTimeout(() => { state.solid?.(); state.solid = null; }, 1200));
      }
      return waitSolid;
    },
    // The world is being built under the colour: `label` is the step, `fraction` how far (0..1).
    // It only ever moves forward. The next frame draws it; the words are also spoken once a step.
    progress(label, fraction) {
      if (!run || run.state.released) return;
      const k = Math.max(run.set.load?.k || 0, Math.min(1, Math.max(0, fraction || 0)));
      if (run.set.load?.label !== label) run.say.textContent = `正在载入战区：${label}`;
      run.set.load = { label, k };
    },
    // The level is ready under the colour. onClock(seconds) runs once, when the time left until
    // the controls go live is known; onLive runs when the break starts to uncover it;
    // resolves when the sequence is gone.
    release(onLive, onClock) {
      if (!run) { onLive?.(); return Promise.resolve(); }
      const { state, timers, waitDone } = run;
      state.onLive = onLive;
      state.onClock = onClock;
      state.released = true;
      state.releasedAt = performance.now();
      // with no frames (a hidden page) the match still starts, and the sequence still ends
      timers.push(setTimeout(() => {
        if (!run || run.state !== state) return;
        if (!state.live) { state.live = true; run.root.classList.add("live"); onLive?.(); }
      }, 2500));
      timers.push(setTimeout(() => { if (run && run.state === state) { const done = state.done; dispose(); done(); } }, 6000));
      return waitDone;
    },
    // One frame by time, on any canvas (a contact sheet, a test).
    preview(canvas, t, info, { quiet = false } = {}) {
      const S = deploySet({ ...info, dpr: 1 });
      (quiet ? stillFrame : deployFrame)(canvas.getContext("2d"), canvas.width, canvas.height, t, S);
    },
  };
  return api;
}
