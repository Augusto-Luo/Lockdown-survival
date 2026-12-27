import { createEcho } from "./echo.js";
// 第七回声 / SEVENTH ECHO. 720 deterministic frames, 30 fps, no camera input.
import * as T from "../../src/vendor/three-r180.js";
import { createOptics } from "./optics.js";
import { createSubjects } from "./subjects.js";
const canvas = document.querySelector("canvas");
const renderer = new T.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
});
const W = 1600,
  H = 900,
  size = Number(new URLSearchParams(location.search).get("width")) || W;
renderer.setSize(size, (size * 9) / 16, false);
const plate = document.createElement("canvas");
plate.width = canvas.width;
plate.height = canvas.height;
const g = plate.getContext("2d", { alpha: false });
g.scale(size / W, size / W);
const optics = createOptics(renderer, plate);
const echo = createEcho(renderer, g);
const stage = await createSubjects(renderer, g);

const black = "#050307",
  red = "#ff2539",
  pink = "#de0077",
  gold = "#f0eb35",
  white = "#fffaec";
const tau = Math.PI * 2,
  clamp = (n) => Math.max(0, Math.min(1, n)),
  ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const rand = (i) => {
  const k = Math.sin(i * 897.61 + 31) * 11317.925;
  return k - Math.floor(k);
};
const rect = (x, y, w, h, c) => {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
};
function line(x, y, X, Y, c, w = 1) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(X, Y);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function ring(x, y, r, c, w = 1, a = 0, b = tau, scale = 1, rot = 0) {
  g.beginPath();
  g.ellipse(x, y, r, r * scale, rot, a, b);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function glow(x, y, r, c, p = 1, aspect = 1) {
  g.save();
  g.translate(x, y);
  g.scale(1, aspect);
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = p;
  const a = g.createRadialGradient(0, 0, 0, 0, 0, r);
  a.addColorStop(0, c);
  a.addColorStop(0.24, c + "72");
  a.addColorStop(1, c + "00");
  rect(-r, -r, r * 2, r * 2, a);
  g.restore();
}
function cross(x, y, s, c, w = 1) {
  line(x - s, y, x + s, y, c, w);
  line(x, y - s, x, y + s, c, w);
}
function grid(c = "#ff244530", dx = 80, move = 0) {
  for (let x = move % dx; x < W; x += dx)
    for (let y = 50; y < H; y += dx) cross(x, y, 3, c);
}
function dial(x, y, r, t, c) {
  g.save();
  g.translate(x, y);
  g.rotate(t);
  for (let i = 0; i < 140; i++) {
    g.rotate(tau / 140);
    const l = i % 20 === 0 ? 30 : i % 5 === 0 ? 12 : 4;
    rect(r, 0, l, i % 20 === 0 ? 4 : 1, c);
  }
  ring(0, 0, r - 8, c, 1);
  ring(0, 0, r + 18, c, 4, 0.12, 0.48);
  ring(0, 0, r + 18, c, 4, 2.9, 4.1);
  g.restore();
}
function stripe(x, y, w, h, c, d = 18) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  for (let i = 0; i < w + h; i += d)
    line(x + i, y, x + i - h, y + h, c, d * 0.38);
  g.restore();
}
function sparks(x, y, u, c, n = 125) {
  for (let i = 0; i < n; i++) {
    const a = rand(i) * tau,
      v = rand(i + 2) * 540 + 48,
      k = u * (0.65 + rand(i + 9));
    const X = x + Math.cos(a) * k * v,
      Y = y + Math.sin(a) * k * v * 0.72 + k * k * 189;
    line(
      X,
      Y,
      X + Math.cos(a) * (2 + rand(i + 8) ** 4 * 83),
      Y + (Math.sin(a) + k) * 14,
      c,
      0.8 + rand(i + 56) ** 3 * 4,
    );
  }
}
// Registration marks, tracks and machine-readable patterns only.
function scan(x, y, c, t, w = 132) {
  for (let i = 0; i < 17; i++) {
    const k = rand(i + Math.floor(t * 7));
    rect(x, y + i * 4, w * (0.04 + k * 0.96), i % 5 ? 1 : 2, c);
    if (k > 0.62) rect(x + w + 5, y + i * 4, 5, 3, c);
  }
  cross(x - 13, y, 4, c);
  cross(x + w, y + 83, 3, c);
}
function brackets(x, y, r, c) {
  for (const dx of [-1, 1])
    for (const dy of [-1, 1]) {
      const a = x + dx * r,
        b = y + dy * r;
      line(a, b, a - dx * 18, b, c, 1.5);
      line(a, b, a, b - dy * 18, c, 1.5);
    }
}
function orbit(t, u) {
  const x = 948 + 134 * u,
    y = 420 - 43 * u,
    r = 169 - 58 * u;
  const sx = -222 + u * 102,
    sy = 932 - u * 48;
  glow(sx, sy, 828, "#fb1308", 0.64);
  for (let j = 0; j < 16; j++)
    ring(
      sx,
      sy,
      421 + j * 133 - 74 * u,
      "#ffbc6bac",
      1.45,
      0,
      tau,
      0.599 + 0.023 * u,
      -0.237,
    );
  glow(x, y, r * 2.7, pink, 0.45);
  optics.moon(g, x, y, r, t, "#ff7542", "#8f002b");
  ring(x, y, r, "#ff943a", 1.5);
  ring(x, y, r * 1.31, red, 1);
  optics.moon(g, sx, sy, 427, t, "#ff5911", "#fb3600");
  line(sx, sy, x, y, red, 1.3);
  line(x, y, 1612, 618 - u * 61, red, 1);
  for (let i = 0; i < 6; i++) {
    const v = 0.48 + 0.41 * ease((u - 0.051 * i) * 1.44) - 0.021 * i;
    const a = sx + (x - sx) * v,
      b = sy + (y - sy) * v;
    rect(a - 3, b - 3, 5, 5, gold);
    glow(a, b, 35, "#ff6018", 0.76);
  }
  scan(x + r * 1.28, y - r * 0.91, red, t, 68);
  scan(x - r, y + r * 1.17, pink, t, 81);
  for (let i = 0; i < 12; i++)
    cross(rand(i) * 1600, rand(i + 12) * 900, 3, red);
  brackets(x, y, r + 14, "#ff552366");
}
function map(t, u) {
  const a = 0.07 + 0.76 * u;
  grid("#ff244527", 65, 12 * u);
  for (let j = 0; j < 10; j++)
    ring(976, 552, 76 + j * 85, "#ce072464", 1, 0, tau, 0.62, -0.13);
  const proj = stage.survey(
    0,
    u,
    t,
    [51 + Math.sin(a) * 237, 229 - 111 * u, 29 + Math.cos(a) * 239],
    [32, 11, 3],
    50 - 8 * u,
    -0.11,
    1012,
    502,
    "#cc002e",
    gold,
  );
  const [x, y] = proj(51, 82 * ease((u + 0.12) / 0.34), 30);
  line(x, y, x, 10, gold, 1);
  cross(x, y, 10, gold);
  scan(1335, 492, red, t, 85);
  for (let i = 0; i < 85; i++) {
    const a = rand(i) * tau,
      d = rand(i + 17) * 156;
    const k = clamp(1 - Math.abs(d - u * 282) * 0.043);
    if (k > 0) {
      const [x, y] = proj(51 + Math.cos(a) * d, 0, 30 + Math.sin(a) * d);
      line(x, y, x, y - 220 * k, "#ff4426c4");
      rect(x - 2, y - 220 * k, 4, 4, gold);
    }
  }
}
function erect(t, u) {
  rect(0, 0, W, H, "#210010");
  glow(1143, 330, 782, "#d80048", 0.66);
  const a = -1.73 + u * 1.37;
  const top =
    Math.min(82, 2 + 90 * u) * (1 + 0.45 * (1 - ease((u - 0.1) / 0.9)));
  const y = top * 0.88 + 3;
  const proj = stage.survey(
    1,
    u,
    t,
    [
      51 + Math.sin(a) * (57 - 5 * u),
      24 + u * 21,
      30 + Math.cos(a) * (57 - 5 * u),
    ],
    [51, y - 6, 30],
    51,
    0.19 - 0.32 * u,
    1004,
    407,
    "#e2023c",
    gold,
  );
  const p = proj(51, top, 30);
  for (let i = 0; i < 8; i++) {
    g.beginPath();
    for (let j = 0; j <= 96; j++) {
      const q = (tau * j) / 96,
        r = 10 + i * 0.35;
      g.lineTo(
        ...proj(51 + r * Math.cos(q), top - 0.35 * i, 30 + r * Math.sin(q)),
      );
    }
    g.strokeStyle = i % 4 === 0 ? gold : "#ff164a82";
    g.lineWidth = i % 4 === 0 ? 1.8 : 1;
    g.stroke();
  }
  line(0, p[1], 1600, p[1], "#ffa32876");
  glow(...p, 574, "#ff2620", 0.71, 0.056);
  for (let j = 0; j < 9; j++) {
    const [x, y] = proj(
      51 + Math.cos(j * 8) * 14,
      top - 2,
      30 + Math.sin(j * 8) * 14,
    );
    line(x, y, x, 0, "#ff62516a");
    cross(x, y, 6, gold);
  }
  scan(302, 614, gold, t);
}
function mast(t, u) {
  rect(0, 0, 1600, 900, pink);
  stripe(1084, 80, 370, 254, gold, 33);
  for (let i = 0; i < 33; i++)
    ring(766, 448, 389 + i * 9, "#ffd5368a", 1, 0, tau, 0.73, -0.61);
  stripe(145, 320, 212, 196, "#ff9627", 18);
  const a = u * 1.42;
  stage.survey(
    2,
    u,
    t,
    [51 - 31 * Math.cos(a), 64 - 30 * u, 30 + 32 * Math.sin(a)],
    [51, 60 - 29 * u, 30],
    45,
    -0.51 + 0.19 * u,
    972,
    458,
    "#ad0326",
    gold,
  );
  scan(1255, 640, gold, t);
}
function weapon(t, u) {
  const macro = u < 0.36,
    q = macro ? u / 0.36 : (u - 0.36) / 0.64;
  rect(0, 0, W, H, macro ? "#47041e" : pink);
  glow(952, 480, 820, "#ff7952", 0.3);
  g.save();
  g.translate(870, 435);
  g.rotate(-0.29);
  for (let i = -11; i <= 11; i++)
    rect(-1300, i * 61 + q * 61, 2600, 1, white + "80");
  for (let j = -12; j < 12; j++)
    rect(j * 140 - q * 140, -900, 1, 1800, white + "80");
  for (let j = 0; j < 7; j++)
    ring(
      -480,
      60,
      268 + j * 21,
      macro ? "#eb0959" : "#ffb444",
      j === 0 ? 42 : 2,
    );
  stripe(-920, 266, 2000, 93, gold, 38);
  g.restore();
  if (!macro) dial(1036, 438, 300, t * 0.6, black);
  stage.weapon(q, macro);
  const x = 590 + q * 990;
  if (macro) {
    const v = 1342 - 433 * q;
    brackets(v, 357, 98, gold);
    for (let j = 0; j < 27; j++)
      line(v + 127, 264 + 7 * j, v + 128 + rand(j) * 86, 264 + 7 * j, gold);
    line(583, 807, v - 99, 357, white + "9d");
  }
  rect(x, 0, 1.4, H, gold);
  glow(x, 450, 289, gold, 0.36, 0.08);
  if (!macro && q > 0.73) sparks(1025, 427, (q - 0.73) * 3, white, 60);
}
function bridge(t, u) {
  rect(0, 0, 1600, 900, pink);
  stripe(810, 0, 712, 458, gold, 40);
  stage.survey(
    3,
    u,
    t,
    [51, 7 + u * 6, 122 - 72 * u],
    [51, 12 + u * 10, 30],
    67,
    -0.09 + u * 0.18,
    986,
    429,
    "#a70328",
    gold,
  );
  const point = 986;
  for (let i = 0; i < 42; i++) {
    const dx = rand(i) * 1280 - 640;
    const v = (rand(i + 3) + t * 1.1) % 1;
    const lx = point + dx * v,
      ly = 468 + v * 459;
    const l = 0.04 + rand(i + 1) ** 4 * 0.3;
    line(
      lx,
      ly,
      lx + dx * l,
      ly + 459 * l,
      i % 2 ? gold : red,
      i % 4 === 0 ? 4 : 1,
    );
  }
  glow(980, 447, 360, "#ff392a", 0.58, 0.22);
  scan(263, 340, gold, t);
}
function hall(t, u) {
  stage.survey(
    4,
    u,
    t,
    [-73 + 6 * u, -11.7, -36 + 5 * u],
    [-88, -10.8, -39],
    72,
    0.03 - 0.07 * u,
    944,
    420,
    "#bf092a",
    "#ffdb50",
  );
  glow(952, 416, 411, "#ff0021", 0.38, 0.38);
}
function guard(t, u) {
  const shield = ease((u - 0.44) * 4);
  const hit = t - 16.288;
  glow(990, 432, 571, "#7c001f", 0.46);
  const [x, y] = echo(u);
  glow(x, y, 182, red, 0.82, 0.18);
  glow(x, y, 466, red, 0.75, 0.023);
  scan(414, 302, red, t, 88);
  scan(1392, 609, gold, t, 64);
  if (shield <= 0) return;
  // Curving range contours deform in 3D about the point of impact.
  g.save();
  g.translate(1024, 453);
  g.rotate(-0.28);
  g.globalCompositeOperation = "lighter";
  const r = shield * 413,
    k = Math.max(0, hit);
  const fx = -0.6,
    fy = -0.04;
  for (let i = -28; i <= 28; i++) {
    const h = (i + 0.32 * Math.sin(t * 3)) / 29,
      s = Math.sqrt(1 - h * h);
    g.beginPath();
    for (let j = 0; j <= 143; j++) {
      const a = (j / 143) * Math.PI;
      const vx = s * Math.cos(a),
        vy = h + 0.19 * s * Math.sin(a);
      const d = Math.hypot(vx - fx, vy - fy);
      const wave =
        hit < 0
          ? 0
          : 0.12 *
            Math.cos(53 * d - 52 * k) *
            Math.exp(-9 * Math.abs(d - 2.8 * k) - 4 * k);
      const n = r * (1 + wave + 0.006 * Math.sin(a * 9 + i * 0.56 + t * 4));
      g.lineTo(vx * n, vy * n);
    }
    g.strokeStyle = i % 7 ? "#fbd53686" : "#ffff98";
    g.lineWidth = i % 7 ? 1.1 : 2;
    g.stroke();
  }
  ring(0, 0, r, gold, 2);
  ring(0, 0, r + 6, "#ff133aae", 1);
  g.restore();
  const px = 781,
    py = 505;
  if (hit > -0.095 && hit < 0.044) line(0, 696, px, py, white, 5);
  if (hit >= 0) {
    glow(px, py, 438, gold, Math.exp(-9 * k));
    sparks(px, py, k * 2.8, white, 110);
    for (let j = 0; j < 6; j++)
      ring(px, py, 8 + 572 * k + j * 9, white + "aa", 1, 0, tau, 0.45, 1.2);
  }
}
function fall(t, u) {
  const f = clamp((t - 16.55) / 0.98),
    roll = ease(f);
  const y =
    -11.6 - 1.81 * f * f + 0.24 * Math.sin(clamp((t - 17.53) * 3) * Math.PI);
  stage.survey(
    5,
    u,
    t,
    [-67 + 2 * roll, y, -31 + u * 1.7],
    [-88, -10 - 1.36 * f, -39],
    83,
    roll * 1.265,
    985,
    439,
    "#df0229",
    gold,
  );
  if (t < 16.96) {
    sparks(980, 449, (t - 16.55) * 2.1, gold, 209);
    glow(980, 449, 1011, red, Math.exp(-(t - 16.55) * 8));
  }
  const fizzle = ease((t - 16.82) / 0.72);
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.393,
      fade = 1 - fizzle;
    let x = 981,
      y = 435;
    for (let j = 0; j < 6; j++) {
      const len = clamp(u * 42 - j) * rand(i * 13 + j) * 274;
      const X = x + Math.cos(angle + rand(i + j) * 0.62) * len;
      const Y = y + Math.sin(angle + rand(i + j) * 0.62) * len;
      line(x, y, X, Y, i % 4 ? "#fa224996" : "#f8ef7799", 0.25 + fade * 0.91);
      if (j === 1)
        line(
          X,
          Y,
          X + Math.cos(angle - 0.7) * len,
          Y + Math.sin(angle - 0.7) * len,
          red + "9c",
          0.7,
        );
      x = X;
      y = Y;
    }
  }
  for (let i = 0; i < 74; i++) {
    const y = 95 + i * 10,
      x = rand(i + 2) * 1150;
    if (rand(i + 1) < fizzle)
      rect(x, y, rand(i) * 731, 1.2, i % 3 ? red + "93" : gold + "91");
  }
  brackets(988, 407, 170 + fizzle * 131, red + "80");
  scan(1150, 588, red, t);
}
function underground(t, u) {
  const a = 0.58 + u * 0.77;
  const d = 64 + u * 44;
  for (let j = 0; j < 11; j++)
    ring(975, 449, 127 + j * 62, "#d8a32168", 1, 0, tau, 0.46, -0.33);
  const proj = stage.survey(
    8,
    u,
    t,
    [-73 + d * Math.cos(a), 46 + 21 * u, -32 + d * Math.sin(a)],
    [-73, -11 * (1.1 + 1.5 * u), -32],
    52,
    0.32,
    960,
    453,
    "#b68817",
    "#f8fa7a",
  );
  for (let j = 0; j < 42; j++) {
    const dx = rand(j) * 50 - 25,
      dz = rand(j + 1) * 80 - 40;
    const [x, y] = proj(-73 + dx, -13 * (1.1 + 1.5 * u), -32 + dz);
    line(x, y, x, y - (17 + 51 * rand(j + 9)) * (1 + u), red, 1);
    rect(x - 2, y - 2, 5, 5, gold);
  }
  scan(387, 312, red, t, 112);
}
function count(t, u) {
  rect(0, 0, W, H, gold);
  const a = 0.84 + 0.47 * u;
  const proj = stage.survey(
    6,
    u,
    t,
    [14 + 221 * Math.sin(a), 218 + u * 24, 221 * Math.cos(a)],
    [10, 18, 0],
    43,
    0.22,
    986,
    476,
    "#ec202c",
    "#9b0017",
  );
  for (let j = 0; j < 7; j++) {
    if (j === 6 && u < 0.41) continue;
    const [x, y] = proj(
      32 + 78 * Math.cos(j * 1.83),
      32,
      24 + 93 * Math.sin(j * 1.83),
    );
    if (j === 6) {
      glow(x, y, 191, "#ff3811", 0.92);
      ring(x, y, 57 + 96 * (u - 0.41), black, 2);
      ring(x, y, 66 + 96 * (u - 0.41), black, 1);
    }
    brackets(x, y, j === 6 ? 40 : 12, black);
    line(x, y, x, 100, black);
    rect(x - 4, y - 4, 8, 8, black);
  }
  stripe(140, 564, 174, 96, red, 18);
  scan(235, 330, red, t);
}
function after(t, u) {
  const x = 1064,
    y = 343,
    r = 241 - 83 * u;
  glow(x, y, 753, "#002df5", 0.59);
  optics.moon(g, x, y, r, t, "#739dff", "#080465");
  for (let j = 0; j < 7; j++)
    ring(x, y, r + 34 + j * 36, "#3661ee9d", 1, 0, tau, 1, 0);
  stage.survey(
    7,
    u,
    t,
    [52 + u * 92, 93 - 49 * u, 198 + 97 * u],
    [15, 12, 0],
    51,
    -0.05,
    1007,
    677,
    "#083cef",
    "#59ebff",
  );
  for (let j = 0; j < 7; j++) {
    const a = (j * tau) / 7 + t * 0.28,
      xx = x + Math.cos(a) * r * 1.31,
      yy = y + Math.sin(a) * r * 1.31;
    const c = j === 6 ? red : gold;
    rect(xx - 3, yy - 3, 6, 6, c);
    glow(xx, yy, j === 6 ? 75 : 27, c, 0.9);
    if (j === 6) {
      brackets(xx, yy, 19, c);
      line(xx, yy, xx, 911, c, 1);
    }
  }
  scan(723, 192, "#2c61fc", t, 47);
}
const cuts = [
  [0, orbit],
  [3.2, map],
  [6.4, erect],
  [8.5, mast],
  [9.8, weapon],
  [11.8, bridge],
  [13.6, hall],
  [14.6, guard],
  [16.55, fall],
  [17.57, underground],
  [19.4, count],
  [21.4, after],
];
function draw(time) {
  const t = time % 24,
    i = cuts.findLastIndex((c) => c[0] <= t);
  const [start, paint] = cuts[i],
    end = cuts[i + 1]?.[0] ?? 24,
    u = (t - start) / (end - start);
  rect(0, 0, W, H, black);
  g.save();
  paint(t, u);
  g.restore();
  const dist = Math.min(
    t - start,
    end - t,
    Math.abs(t - 10.52),
    Math.abs(t - 20.22),
  );
  const cut = clamp(1 - dist / 0.105);
  if (cut > 0.6) {
    for (let j = 0; j < 41; j++) {
      const k = Math.floor(t * 30) * 33 + j;
      rect(
        rand(k) * 1550,
        rand(k + 332) * 900,
        rand(k + 1) * 410,
        1 + rand(k + 2) ** 6 * 28,
        j % 3 ? pink : black,
      );
    }
  }
  optics.print(t, cut);
}
window.draw = draw;
draw(Number(new URLSearchParams(location.search).get("t")) || 0);
