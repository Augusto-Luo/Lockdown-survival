// The parts of the place that open: a lid let into the top of a crate, a door in a locker, a drawer
// in the side of a desk, a box on a shelf (src/world/loot-spots.js says where). Shut, each is one
// more panel of the thing it is on, in that thing's own paint, with nothing about it that shines or
// calls out. Opened, the map's surface behind it goes away (src/world/loot-cuts.js) and there is a
// lined well with things in it.
//
// What is drawn: all that are shut are one mesh together, one draw call for the whole map. One that
// has been opened leaves it and has three meshes of its own: the frame with its lining, the part
// that moves, and what lies inside. Everything is painted by a single material, colour and finish
// both coming from the vertices.
import { BufferAttribute, BufferGeometry, Color, Euler, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from "../vendor/three-r180.js";
import { panelOf } from "../world/loot-spots.js";
import { underMapLight } from "../render/map-light.js";
import { FRAG_PAINT } from "../weapons/grenade-model.js";

// Linear colours and finishes [roughness, metalness] read off the export's own vertices: `skin` for
// the part that opens, `trim` for the frame round it.
export const PAINTS = {
  acid: { skin: [0.615, 0.78, 0.009], trim: [0.035, 0.042, 0.05], finish: [0.46, 0.08, 0] },
  lime: { skin: [0.52, 0.79, 0.011], trim: [0.035, 0.042, 0.05], finish: [0.42, 0.05, 0] },
  bone: { skin: [0.8, 0.82, 0.79], trim: [0.035, 0.042, 0.05], finish: [0.52, 0.08, 0] },
  frost: { skin: [0.79, 0.84, 0.88], trim: [0.06, 0.068, 0.078], finish: [0.54, 0.06, 0] },
  white: { skin: [0.77, 0.755, 0.69], trim: [0.24, 0.24, 0.225], finish: [0.5, 0, 0] },
  grey: { skin: [0.44, 0.452, 0.425], trim: [0.16, 0.165, 0.158], finish: [0.55, 0, 0] },
  steel: { skin: [0.185, 0.21, 0.242], trim: [0.06, 0.07, 0.083], finish: [0.6, 0.1, 0] },
  indigo: { skin: [0.075, 0.077, 0.58], trim: [0.034, 0.036, 0.26], finish: [0.5, 0, 0] },
  concrete: { skin: [0.215, 0.222, 0.21], trim: [0.1, 0.104, 0.1], finish: [0.7, 0, 0] },
  slate: { skin: [0.084, 0.091, 0.098], trim: [0.034, 0.037, 0.041], finish: [0.7, 0.05, 0] },
  iron: { skin: [0.105, 0.112, 0.112], trim: [0.05, 0.054, 0.055], finish: [0.6, 0.3, 0] },
  dark: { skin: [0.034, 0.042, 0.054], trim: [0.016, 0.019, 0.025], finish: [0.5, 0.15, 0] },
  ink: { skin: [0.021, 0.024, 0.029], trim: [0.044, 0.049, 0.057], finish: [0.58, 0.1, 0] },
  black: { skin: [0.014, 0.017, 0.022], trim: [0.034, 0.04, 0.05], finish: [0.52, 0.12, 0] },
};
const SEAM = [0.004, 0.005, 0.006], LINING = [0.013, 0.015, 0.018], STEEL = [0.34, 0.36, 0.38], GUN = [0.03, 0.033, 0.038];
const PLATE = [0.52, 0.53, 0.5], INK = [0.012, 0.014, 0.017], RUBBER = [0.012, 0.013, 0.014], FOAM = [0.075, 0.08, 0.086];

const FRAME = 0.03; // width of the frame round an opening
const GAP = 0.005; // the seam between frame and leaf
const LEAF = [0.005, 0.021]; // the leaf's back and face, metres off the surface it is let into
const SPEED = { lid: 1 / 0.5, door: 1 / 0.45, drawer: 1 / 0.4, tote: 1 / 0.6 };

let paint = null;
// Finish travels with the vertices (roughness, metalness, own light): one program, one material.
function material() {
  if (paint) return paint;
  paint = new MeshStandardMaterial({ name: "loot-stash", vertexColors: true, roughness: 1, metalness: 1 });
  paint.onBeforeCompile = (shader, renderer) => {
    underMapLight(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSurface;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vColor.rgb * vSurface.z;");
  };
  paint.customProgramCacheKey = () => "loot-stash";
  return paint;
}
// What the builder makes and what it is painted with serve the echo posts too (echo-models.js).
export { material as lootPaint, geometryOf as stashGeometry };

// ------------------------------------------------------------------ building

const PAINTED = [0.52, 0.12, 0], METAL = [0.34, 0.85, 0], MATTE = [0.86, 0, 0], PLASTIC = [0.6, 0, 0];

const EULER = new Euler();

// Collects triangles in the panel's frame. at() places what is built inside its callback.
export function createBuilder() {
  const positions = [], normals = [], colors = [], surfaces = [], index = [];
  const matrix = new Matrix4(), stack = [], p = new Vector3(), n = new Vector3(), a = new Vector3(), b = new Vector3();
  // `round`: the way each corner faces, for a face of something curved
  function polygon(points, color, finish, round = null) {
    const first = positions.length / 3;
    n.set(0, 0, 0);
    // Newell's sum: right for any flat polygon, however its first corner lies
    for (let i = 0; i < points.length; i++) {
      a.fromArray(points[i]); b.fromArray(points[(i + 1) % points.length]);
      n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y);
    }
    if (n.lengthSq() < 1e-16) return;
    n.transformDirection(matrix);
    for (const [i, point] of points.entries()) {
      p.fromArray(point).applyMatrix4(matrix);
      if (round) n.fromArray(round[i]).transformDirection(matrix);
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      colors.push(...color);
      surfaces.push(...finish);
    }
    for (let i = 1; i + 1 < points.length; i++) index.push(first, first + i, first + i + 1);
  }
  const lighter = (color) => color.map((c) => Math.min(0.9, c * 1.22 + 0.012)); // paint worn thin on an edge
  const api = {
    polygon,
    at(x, y, z, build, turn = null, scale = 1) {
      stack.push(matrix.clone());
      const local = new Matrix4();
      if (turn) local.makeRotationFromEuler(EULER.set(turn[0], turn[1], turn[2], "XYZ"));
      if (scale !== 1) local.scale(p.setScalar(scale));
      matrix.multiply(local.setPosition(x, y, z));
      build();
      matrix.copy(stack.pop());
    },
    // A box from corner to corner, its edges taken off by `c`.
    box(x0, y0, z0, x1, y1, z1, color, finish = PAINTED, c = 0) {
      const lo = [x0, y0, z0], hi = [x1, y1, z1];
      c = Math.min(c, (x1 - x0) / 2.01, (y1 - y0) / 2.01, (z1 - z0) / 2.01);
      const edge = c ? lighter(color) : color;
      const corner = (s, flat) => s.map((sign, k) => (sign > 0 ? hi[k] : lo[k]) - (k === flat ? 0 : sign * c));
      for (let axis = 0; axis < 3; axis++) {
        const u = (axis + 1) % 3, v = (axis + 2) % 3;
        for (const sign of [-1, 1]) {
          const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => {
            const s = [0, 0, 0]; s[axis] = sign; s[u] = su; s[v] = sv;
            return corner(s, axis);
          });
          polygon(sign > 0 ? quad : quad.reverse(), color, finish);
        }
        if (!c) continue;
        // the four edges that run along `axis`
        for (const su of [-1, 1]) for (const sv of [-1, 1]) {
          const s0 = [0, 0, 0], s1 = [0, 0, 0];
          s0[axis] = -1; s1[axis] = 1; s0[u] = s1[u] = su; s0[v] = s1[v] = sv;
          const quad = [corner(s0, u), corner(s1, u), corner(s1, v), corner(s0, v)];
          polygon(su * sv > 0 ? quad.reverse() : quad, edge, finish);
        }
      }
      if (!c) return;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const s = [sx, sy, sz], tri = [corner(s, 0), corner(s, 1), corner(s, 2)];
        polygon(sx * sy * sz > 0 ? tri : tri.reverse(), edge, finish);
      }
    },
    // A round bar along `axis`, from `from` to `to`, about (u, v) on the other two (in x, y, z order).
    bar(axis, u, v, r, from, to, color, finish = METAL, sides = 8, taper = 1) {
      const ring = (h, radius, cu, cv) => Array.from({ length: sides }, (_, i) => {
        const t = ((i + 0.5) / sides) * Math.PI * 2, a = cu + Math.cos(t) * radius, b = cv + Math.sin(t) * radius;
        return axis === "x" ? [h, a, b] : axis === "y" ? [a, h, b] : [a, b, h];
      });
      const low = ring(from, r, u, v), high = ring(to, r * taper, u, v), flip = axis === "y";
      const facing = sides > 6 ? ring((r - r * taper) / (to - from), 1, 0, 0) : null; // a nut keeps its corners
      const face = (points, round = null) => polygon(flip ? points.reverse() : points, color, finish, round && flip ? round.reverse() : round);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        face([low[i], low[j], high[j], high[i]], facing && [facing[i], facing[j], facing[j], facing[i]]);
      }
      face(high.slice()); face(low.slice().reverse());
    },
    // The inside of a box, open towards +z: walls and floor facing in.
    well(x0, y0, z0, x1, y1, z1, color, finish = MATTE) {
      const q = (...points) => polygon(points, color, finish);
      q([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]);
      q([x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]);
      q([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]);
      q([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]);
      q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    },
    // Stencilled block figures, `size` high, centred on (x, y), just proud of z.
    digits(text, x, y, z, size, color) {
      const s = size / 5, step = s * 4, left = x - ((text.length * step - s) / 2);
      for (const [i, char] of [...text].entries()) {
        for (const [cell, on] of [...(GLYPHS[char] || "")].entries()) {
          if (on !== "1") continue;
          const cx = left + i * step + (cell % 3) * s, cy = y + size / 2 - (Math.floor(cell / 3) + 1) * s;
          polygon([[cx, cy, z], [cx + s, cy, z], [cx + s, cy + s, z], [cx, cy + s, z]], color, MATTE);
        }
      }
    },
    data: () => ({ positions, normals, colors, surfaces, index }),
  };
  return api;
}
const GLYPHS = {
  0: "111101101101111", 1: "010110010010111", 2: "111001111100111", 3: "111001111001111", 4: "101101111001001",
  5: "111100111001111", 6: "111100111101111", 7: "111001001001001", 8: "111101111101111", 9: "111101111001111", "-": "000000111000000",
};

function geometryOf({ positions, normals, colors, surfaces, index }) {
  const geometry = new BufferGeometry();
  for (const [name, list] of [["position", positions], ["normal", normals], ["color", colors], ["surface", surfaces]])
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

// ------------------------------------------------------------------ frame, lining, leaf

const screw = (b, x, y, z, r = 0.006) => b.bar("z", x, y, r, z - 0.002, z + 0.0025, STEEL, METAL, 6);

function plate(b, x, y, z, number, scale = 1) {
  const w = 0.055 * scale, h = 0.019 * scale;
  b.box(x - w, y - h, z - 0.001, x + w, y + h, z + 0.0025, PLATE, [0.5, 0.4, 0], 0.001);
  b.digits(number, x - w * 0.35, y, z + 0.0032, 0.021 * scale, INK);
  for (let i = 0; i < 3; i++) b.polygon([[x + w * 0.3, y - h * 0.5 + i * h * 0.45, z + 0.0032], [x + w * 0.85, y - h * 0.5 + i * h * 0.45, z + 0.0032],
    [x + w * 0.85, y - h * 0.32 + i * h * 0.45, z + 0.0032], [x + w * 0.3, y - h * 0.32 + i * h * 0.45, z + 0.0032]], INK, MATTE);
}

// The frame is let 1 cm into the surface, so its foot never lies in the same plane as anything.
function buildFrame(b, { w, h, colours }) {
  const x = w / 2, y = h / 2, top = 0.015;
  b.box(-x, y - FRAME, -0.01, x, y, top, colours.trim, colours.finish, 0.004);
  b.box(-x, -y, -0.01, x, -y + FRAME, top, colours.trim, colours.finish, 0.004);
  b.box(-x, -y + FRAME, -0.01, -x + FRAME, y - FRAME, top, colours.trim, colours.finish, 0.004);
  b.box(x - FRAME, -y + FRAME, -0.01, x, y - FRAME, top, colours.trim, colours.finish, 0.004);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(b, sx * (x - FRAME / 2), sy * (y - FRAME / 2), top, 0.0055);
}

// What shows through the seam while it is shut.
function buildSeam(b, { w, h }) {
  const x = w / 2 - FRAME + 0.002, y = h / 2 - FRAME + 0.002, z = LEAF[0] - 0.0005;
  b.polygon([[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], SEAM, MATTE);
}

function buildLining(b, { w, h, depth, stash }) {
  const x = w / 2 - FRAME + 0.001, y = h / 2 - FRAME + 0.001;
  b.well(-x, -y, -depth, x, y, 0.004, LINING);
  // a rubber lip round the mouth
  for (const s of [-1, 1]) {
    b.box(-x, s > 0 ? y - 0.008 : -y, -0.006, x, s > 0 ? y : -y + 0.008, 0.008, RUBBER, MATTE);
    b.box(s > 0 ? x - 0.008 : -x, -y, -0.006, s > 0 ? x : -x + 0.008, y, 0.008, RUBBER, MATTE);
  }
  // a cold strip under the far edge, so there is something to see by in a cellar
  if (stash === "door" || stash === "lid") b.box(-x * 0.7, y - 0.012, -0.03, x * 0.7, y - 0.004, -0.018, [0.62, 0.78, 0.8], [0.5, 0, 0.9]);
  if (stash === "door") {
    b.box(-x, -0.008, -depth, x, 0.004, -0.035, GUN, [0.5, 0.6, 0], 0.002); // the shelf
    b.box(-x, -0.008, -0.04, x, 0.02, -0.034, GUN, [0.5, 0.6, 0], 0.002); // and its lip
  }
}

// The leaf, shut. Every kind has its own fittings; the sheet they sit on is the same.
function buildLeaf(b, { w, h, stash, colours, number, seed }) {
  const x = w / 2 - FRAME - GAP, y = h / 2 - FRAME - GAP, [back, face] = LEAF, { skin, trim, finish } = colours;
  b.box(-x, -y, back, x, y, face, skin, finish, 0.004);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(b, sx * (x - 0.018), sy * (y - 0.018), face);
  if (stash !== "drawer") {
    // the side nobody sees until it swings: a dark liner with stiffeners across it, and a rubber seal
    const ix = x - 0.035, iy = y - 0.035, ribs = stash === "lid" ? 2 : 3;
    b.box(-ix, -iy, back - 0.005, ix, iy, back + 0.001, LINING.map((c) => c * 1.8), PLASTIC, 0.004);
    for (let i = 0; i < ribs; i++) {
      const at = ((i + 1) / (ribs + 1)) * 2 - 1;
      if (stash === "lid") b.box(at * ix - 0.012, -iy + 0.03, back - 0.011, at * ix + 0.012, iy - 0.03, back - 0.003, GUN, [0.5, 0.4, 0], 0.004);
      else b.box(-ix + 0.03, at * iy - 0.012, back - 0.011, ix - 0.03, at * iy + 0.012, back - 0.003, GUN, [0.5, 0.4, 0], 0.004);
    }
    for (const s of [-1, 1]) {
      b.box(s * (ix + 0.016) - 0.005, -iy - 0.02, back - 0.004, s * (ix + 0.016) + 0.005, iy + 0.02, back + 0.001, RUBBER, MATTE);
      b.box(-ix - 0.02, s * (iy + 0.016) - 0.005, back - 0.004, ix + 0.02, s * (iy + 0.016) + 0.005, back + 0.001, RUBBER, MATTE);
    }
  }
  if (stash === "lid") {
    // two pressed ribs, two over-centre latches on the near edge, hinges on the far one
    for (const s of [-1, 1]) {
      b.box(s * x * 0.62 - 0.028, -y + 0.075, face - 0.004, s * x * 0.62 + 0.028, y - 0.06, face + 0.006, skin, finish, 0.005);
      b.box(s * x * 0.62 - 0.026, -y - 0.012, face - 0.003, s * x * 0.62 + 0.026, -y + 0.05, face + 0.007, GUN, [0.42, 0.6, 0], 0.003);
      b.box(s * x * 0.62 - 0.014, -y - 0.006, face + 0.004, s * x * 0.62 + 0.014, -y + 0.034, face + 0.012, STEEL, METAL, 0.002);
      b.bar("x", y + 0.004, face - 0.001, 0.0085, s * x * 0.62 - 0.045, s * x * 0.62 + 0.045, GUN, METAL, 8);
    }
    b.box(-0.075, -y + 0.016, face - 0.002, 0.075, -y + 0.056, face + 0.0015, SEAM, MATTE);
    b.bar("x", -y + 0.036, face + 0.004, 0.006, -0.062, 0.062, STEEL, METAL, 8);
    plate(b, 0, y - 0.045, face, number, 1.15);
  } else if (stash === "door") {
    // a raised field, louvres above, a paddle latch on the side that swings
    const lx = x - 0.055;
    b.box(-x + 0.05, -y + 0.05, face - 0.004, x - 0.11, y - 0.05, face + 0.004, skin, finish, 0.004);
    const slots = seed % 3 === 2 ? 0 : 4, mid = (-x + 0.05 + x - 0.11) / 2, half = (2 * x - 0.16) / 2;
    for (let i = 0; i < slots; i++) {
      const at = y - 0.13 - i * 0.026;
      b.box(mid - half * 0.7, at - 0.005, face, mid + half * 0.7, at + 0.005, face + 0.0045, SEAM, MATTE);
      b.box(mid - half * 0.7, at + 0.005, face + 0.002, mid + half * 0.7, at + 0.0085, face + 0.0085, trim, finish);
    }
    b.box(lx - 0.024, -0.085, face - 0.002, lx + 0.024, 0.085, face + 0.003, SEAM, MATTE, 0.001);
    b.box(lx - 0.012, -0.066, face, lx + 0.012, 0.04, face + 0.014, STEEL, METAL, 0.004);
    b.bar("z", lx, 0.062, 0.009, face, face + 0.006, STEEL, METAL, 8);
    for (const s of [-1, 1]) b.bar("y", -x - 0.002, face - 0.001, 0.0085, s * y * 0.7 - 0.04, s * y * 0.7 + 0.04, GUN, METAL, 8);
    plate(b, mid, -y + 0.088, face + 0.004, number);
  } else {
    // a drawer: a cup handle across the middle, a lock, a plate
    const up = Math.max(0, y - 0.07), wide = Math.min(0.13, x * 0.32);
    b.box(-wide, up - 0.03, face - 0.002, wide, up + 0.03, face + 0.0015, SEAM, MATTE);
    b.box(-wide + 0.005, up + 0.006, face, wide - 0.005, up + 0.026, face + 0.018, STEEL, METAL, 0.004);
    b.bar("z", x - 0.045, up, 0.009, face, face + 0.006, STEEL, METAL, 8);
    plate(b, -x + 0.095, up, face, number, 0.95);
    if (y > 0.09) for (const s of [-1, 1]) b.box(-x + 0.04, s * 0.028 - y * 0.35 - 0.007, face - 0.003, x - 0.04, s * 0.028 - y * 0.35 + 0.007, face + 0.005, skin, finish, 0.004);
  }
}

// The box a drawer pulls out behind its front, with its floor high enough to look down on over it.
const trayFloor = (h) => h / 2 - FRAME - 0.092;
function buildTray(b, { w, h, depth }) {
  const x = w / 2 - FRAME - 0.012, y = h / 2 - FRAME - 0.01, back = -depth + 0.015, t = 0.006, finish = [0.5, 0.6, 0], floor = trayFloor(h);
  b.box(-x, -y, back, x, -y + t, LEAF[0], GUN, finish);
  b.box(-x, -y, back, -x + t, y * 0.7, LEAF[0], GUN, finish);
  b.box(x - t, -y, back, x, y * 0.7, LEAF[0], GUN, finish);
  b.box(-x, -y, back, x, y * 0.7, back + t, GUN, finish);
  b.box(-x + t, floor - 0.006, back + t, x - t, floor, LEAF[0], FOAM, MATTE);
}

// A lidded shelf box, its front at z = 0 and its body behind it.
const LIP = 0.05;
function buildTote(b, { w, h, depth, colours, number }) {
  const x = w / 2, y = h / 2, t = 0.016, { skin, trim, finish } = colours, top = y - 0.018, back = -depth;
  b.box(-x, -y, back, x, -y + t, 0, skin, finish, 0.006);
  b.box(-x, -y + t, -t, x, top, 0, skin, finish, 0.004);
  b.box(-x, -y + t, back, x, top, back + t, skin, finish, 0.004);
  b.box(-x, -y + t, back + t, -x + t, top, -t, skin, finish);
  b.box(x - t, -y + t, back + t, x, top, -t, skin, finish);
  // The lining, a hair inside the walls, with a false floor, so that what is in it can be reached.
  const lx = x - t - 0.002, lz = -back / 2 - t - 0.002;
  b.at(0, 0, back / 2, () => b.well(-lx, -lz, y - 0.24, lx, lz, top - 0.002, LINING), [-Math.PI / 2, 0, 0]);
  // the lip, posts at the corners, and two bands across the front
  b.box(-x - 0.006, top - LIP, -0.004, x + 0.006, top, 0.008, trim, finish, 0.004);
  for (const s of [-1, 1]) {
    b.box(s > 0 ? x - 0.004 : -x - 0.006, top - LIP, back, s > 0 ? x + 0.006 : -x + 0.004, top, 0, trim, finish, 0.003);
    b.box(s * (x - 0.03) - 0.018, -y + 0.004, -0.004, s * (x - 0.03) + 0.018, top - LIP, 0.007, skin, finish, 0.004);
  }
  b.box(-x + 0.05, -y + 0.02, -0.004, x - 0.05, -y + 0.045, 0.006, skin, finish, 0.004);
  // the hand hold, a label holder and its card
  b.box(-0.075, top - LIP - 0.075, -0.002, 0.075, top - LIP - 0.03, 0.0035, SEAM, MATTE);
  b.box(-0.08, top - LIP - 0.036, 0, 0.08, top - LIP - 0.026, 0.012, trim, finish, 0.003);
  plate(b, -x + 0.15, -0.055, 0.002, number, 1.7);
  buildToteLid(b, { x, y, z0: back, z1: back / 2 - 0.0015, colours });
}
function buildToteLid(b, { x, y, z0, z1, colours }) {
  b.box(-x - 0.004, y - 0.018, z0, x + 0.004, y, z1, colours.skin, colours.finish, 0.004);
  b.box(-x + 0.05, y - 0.004, z0 + 0.03, x - 0.05, y + 0.005, z1 - 0.03, colours.skin, colours.finish, 0.004);
}
// The near half of the lid, which folds back; built about its hinge line.
function buildToteFlap(b, { w, h, depth, colours }) {
  const x = w / 2;
  b.at(0, -h / 2, 0, () => buildToteLid(b, { x, y: h / 2, z0: 0.0015, z1: depth / 2 + 0.006, colours }));
  for (const s of [-1, 1]) {
    b.box(s * x * 0.6 - 0.025, -0.03, depth / 2 + 0.004, s * x * 0.6 + 0.025, 0.004, depth / 2 + 0.016, GUN, [0.42, 0.6, 0], 0.003);
    b.bar("x", 0.001, 0, 0.007, s * x * 0.6 - 0.05, s * x * 0.6 + 0.05, GUN, METAL, 8);
  }
}

// ------------------------------------------------------------------ what is inside

const TEAL = [0.035, 0.3, 0.27], CLOTH = [0.62, 0.62, 0.56], AMBER = [0.5, 0.16, 0.015], OLIVE = [0.085, 0.1, 0.05], BRASS = [0.6, 0.38, 0.1];
const RED = [0.4, 0.03, 0.02], TAN = [0.32, 0.25, 0.15], WATER = [0.12, 0.28, 0.4], CIRCUIT = [0.015, 0.13, 0.06], COPPER = [0.5, 0.2, 0.08], CELL = [0.55, 0.62, 0.02];
const [PINK, ROSE, WHITE] = [FRAG_PAINT.pink, FRAG_PAINT.deep, FRAG_PAINT.white].map((hex) => new Color(hex).toArray());

// Each thing lies on z = 0 about its own centre, its long side along y: seen from above in a case,
// and standing with its face out when it is put on a shelf. [half width, half height] is its room.
const THINGS = {
  kit: [0.13, 0.095, (b) => {
    b.box(-0.13, -0.095, 0, 0.13, 0.095, 0.075, TEAL, PLASTIC, 0.012);
    b.box(-0.132, -0.004, 0.03, 0.132, 0.004, 0.045, INK, MATTE);
    b.box(-0.045, -0.012, 0.074, 0.045, 0.012, 0.0785, CLOTH, PLASTIC);
    b.box(-0.012, -0.045, 0.074, 0.012, 0.045, 0.0787, CLOTH, PLASTIC);
    for (const s of [-1, 1]) b.box(s * 0.08 - 0.014, -0.101, 0.03, s * 0.08 + 0.014, -0.09, 0.06, STEEL, METAL, 0.002);
  }],
  vial: [0.026, 0.055, (b) => {
    b.bar("y", 0, 0.024, 0.023, -0.055, 0.032, AMBER, [0.2, 0, 0], 10);
    b.bar("y", 0, 0.024, 0.0235, -0.036, 0.012, CLOTH, MATTE, 10);
    b.bar("y", 0, 0.024, 0.019, 0.032, 0.055, CLOTH, PLASTIC, 10);
  }],
  pens: [0.055, 0.075, (b) => {
    b.box(-0.055, -0.075, 0, 0.055, 0.02, 0.012, GUN, PLASTIC, 0.003);
    for (const [i, tint] of [TEAL, AMBER, TEAL].entries()) {
      const x = (i - 1) * 0.034;
      b.bar("y", x, 0.021, 0.0105, -0.066, 0.045, CLOTH, PLASTIC, 8);
      b.bar("y", x, 0.021, 0.0115, 0.04, 0.072, tint, PLASTIC, 8);
    }
  }],
  roll: [0.034, 0.034, (b) => {
    b.bar("z", 0, 0, 0.034, 0, 0.055, CLOTH, MATTE, 12);
    b.bar("z", 0, 0, 0.012, 0.05, 0.0565, TAN, MATTE, 8);
  }],
  can: [0.075, 0.13, (b) => {
    b.box(-0.07, -0.13, 0, 0.07, 0.13, 0.085, OLIVE, PAINTED, 0.008);
    b.box(-0.075, -0.134, 0.085, 0.075, 0.134, 0.105, OLIVE, PAINTED, 0.006);
    b.bar("y", 0, 0.111, 0.005, -0.055, 0.055, STEEL, METAL, 6);
    for (const s of [-1, 1]) b.box(-0.007, s * 0.055 - 0.005, 0.1, 0.007, s * 0.055 + 0.005, 0.115, STEEL, METAL);
    b.box(-0.04, -0.1, 0.104, 0.04, -0.075, 0.1065, CELL, MATTE);
  }],
  mags: [0.066, 0.06, (b) => {
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 0.044;
      b.box(x - 0.017, -0.06, 0, x + 0.017, 0.045, 0.026, GUN, [0.5, 0.35, 0], 0.004);
      b.box(x - 0.019, -0.064, 0, x + 0.019, -0.052, 0.029, INK, PLASTIC, 0.002);
      b.bar("y", x, 0.013, 0.007, 0.04, 0.06, BRASS, METAL, 6, 0.4);
    }
  }],
  shells: [0.062, 0.036, (b) => {
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.0245;
      b.bar("y", x, 0.011, 0.0105, -0.018, 0.036, RED, PLASTIC, 8);
      b.bar("y", x, 0.011, 0.0112, -0.036, -0.016, BRASS, METAL, 8);
    }
  }],
  carton: [0.055, 0.036, (b) => {
    b.box(-0.055, -0.036, 0, 0.055, 0.036, 0.05, TAN, MATTE, 0.002);
    b.box(-0.0555, -0.014, 0.012, 0.0555, 0.014, 0.0508, RED, MATTE);
    b.digits("9", -0.03, 0, 0.0514, 0.02, CLOTH);
  }],
  armour: [0.12, 0.15, (b) => {
    const p = [[-0.075, 0.15], [0.075, 0.15], [0.12, 0.09], [0.12, -0.15], [-0.12, -0.15], [-0.12, 0.09]].reverse();
    b.polygon(p.map(([x, y]) => [x, y, 0.03]), OLIVE, MATTE);
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
      b.polygon([[x0, y0, 0], [x1, y1, 0], [x1, y1, 0.03], [x0, y0, 0.03]], OLIVE.map((c) => c * 0.6), MATTE);
    }
    b.box(-0.05, 0.035, 0.029, 0.05, 0.075, 0.0325, INK, MATTE);
    for (const y of [-0.03, -0.075]) b.box(-0.1, y - 0.012, 0.029, 0.1, y + 0.012, 0.034, OLIVE.map((c) => c * 0.7), MATTE);
  }],
  pistol: [0.07, 0.1, (b) => {
    b.box(-0.04, -0.09, 0.006, 0.0, 0.1, 0.03, GUN, METAL, 0.004); // slide, along y
    b.box(0.0, -0.075, 0.008, 0.012, 0.075, 0.028, INK, PLASTIC, 0.002);
    b.at(0.03, -0.055, 0.018, () => b.box(-0.045, -0.022, -0.013, 0.045, 0.022, 0.013, INK, PLASTIC, 0.006), [0, 0, -0.22]);
    b.bar("y", -0.02, 0.018, 0.007, 0.095, 0.103, INK, METAL, 8);
  }],
  frag: [0.034, 0.05, (b) => {
    // a smooth ball with a weld round it, a small fuze, and the lever over the top of both
    const foot = -0.0135, r = 0.0325, at = (i) => -Math.PI / 2 + (i / 8) * Math.PI;
    for (let i = 0; i < 8; i++) {
      const [low, high] = [at(i), at(i + 1)], wide = r * Math.max(0.02, Math.cos(low));
      b.bar("y", 0, r, wide, foot + r * Math.sin(low), foot + r * Math.sin(high), PINK, PAINTED, 14, (r * Math.max(0.02, Math.cos(high))) / wide);
    }
    b.bar("y", 0, r, r + 0.0006, foot - 0.001, foot + 0.001, ROSE, PAINTED, 14);
    b.bar("y", 0, r, 0.0125, 0.0155, 0.022, WHITE, PAINTED, 10);
    b.bar("y", 0, r, 0.0095, 0.022, 0.03, STEEL, METAL, 10);
    b.box(-0.007, 0.029, r - 0.009, 0.007, 0.0425, r + 0.009, STEEL, METAL, 0.002);
    b.box(-0.007, 0.041, r - 0.008, 0.007, 0.0435, r + 0.012, WHITE, PAINTED);
    for (const [y, z, long, tilt] of [[0.032, r + 0.0185, 0.026, -0.62], [0.009, r + 0.0295, 0.026, -0.42], [-0.0135, r + 0.0345, 0.022, 0], [-0.031, r + 0.0312, 0.0155, 0.42]])
      b.at(0, y, z, () => b.box(-0.007, -long / 2, -0.0008, 0.007, long / 2, 0.0008, WHITE, PAINTED), [tilt, 0, 0]);
  }],
  can2: [0.02, 0.085, (b) => {
    b.bar("y", 0, 0.02, 0.019, -0.085, 0.085, INK, [0.4, 0.7, 0], 10);
    for (const y of [-0.05, 0, 0.05]) b.bar("y", 0, 0.02, 0.0205, y - 0.006, y + 0.006, GUN, METAL, 10);
  }],
  board: [0.075, 0.1, (b) => {
    b.box(-0.075, -0.1, 0.004, 0.075, 0.1, 0.01, CIRCUIT, [0.45, 0.1, 0]);
    for (const [x, y, w, h, z] of [[-0.03, 0.05, 0.03, 0.03, 0.02], [0.035, 0.045, 0.018, 0.035, 0.017], [-0.035, -0.03, 0.02, 0.022, 0.017], [0.03, -0.045, 0.028, 0.016, 0.024]])
      b.box(x - w, y - h, 0.009, x + w, y + h, z, INK, PLASTIC, 0.002);
    b.box(-0.07, -0.1, 0.009, 0.07, -0.088, 0.0125, BRASS, METAL);
  }],
  cells: [0.05, 0.05, (b) => {
    for (const x of [-0.033, 0, 0.033]) {
      b.bar("y", x, 0.016, 0.0152, -0.05, 0.04, CELL, PLASTIC, 10);
      b.bar("y", x, 0.016, 0.0155, 0.018, 0.036, INK, PLASTIC, 10);
      b.bar("y", x, 0.016, 0.006, 0.04, 0.047, STEEL, METAL, 6);
    }
  }],
  coil: [0.045, 0.045, (b) => {
    b.bar("z", 0, 0, 0.045, 0, 0.008, INK, PLASTIC, 14);
    b.bar("z", 0, 0, 0.037, 0.008, 0.042, COPPER, METAL, 14);
    b.bar("z", 0, 0, 0.045, 0.042, 0.05, INK, PLASTIC, 14);
    b.bar("z", 0, 0, 0.014, 0.048, 0.0515, STEEL, METAL, 8);
  }],
  wrench: [0.028, 0.1, (b) => {
    b.box(-0.01, -0.07, 0.004, 0.01, 0.065, 0.014, STEEL, METAL, 0.003);
    for (const s of [-1, 1]) b.box(s * 0.019 - 0.008, 0.06, 0.002, s * 0.019 + 0.008, 0.1, 0.017, STEEL, METAL, 0.003);
    b.box(-0.025, 0.052, 0.002, 0.025, 0.07, 0.017, STEEL, METAL, 0.003);
    b.bar("z", 0, -0.08, 0.02, 0.003, 0.015, STEEL, METAL, 6);
  }],
  ration: [0.075, 0.055, (b) => {
    b.box(-0.075, -0.055, 0, 0.075, 0.055, 0.04, TAN, MATTE, 0.01);
    b.box(-0.045, -0.02, 0.0395, 0.045, 0.026, 0.042, OLIVE, MATTE);
    b.box(-0.073, -0.052, 0.018, 0.073, -0.047, 0.0415, INK, MATTE);
  }],
  bottle: [0.035, 0.1, (b) => {
    b.bar("y", 0, 0.034, 0.033, -0.1, 0.055, WATER, [0.18, 0, 0], 12);
    b.bar("y", 0, 0.034, 0.033, 0.055, 0.08, WATER, [0.18, 0, 0], 12, 0.5);
    b.bar("y", 0, 0.034, 0.017, 0.08, 0.1, CLOTH, PLASTIC, 10);
    b.bar("y", 0, 0.034, 0.0338, -0.03, 0.02, CLOTH, MATTE, 12);
  }],
  radio: [0.036, 0.085, (b) => {
    b.box(-0.036, -0.085, 0, 0.036, 0.055, 0.034, INK, PLASTIC, 0.005);
    b.bar("y", -0.022, 0.018, 0.006, 0.05, 0.115, INK, PLASTIC, 6);
    b.bar("y", 0.018, 0.018, 0.009, 0.05, 0.066, STEEL, METAL, 8);
    b.box(-0.026, 0.012, 0.033, 0.026, 0.042, 0.0355, [0.1, 0.16, 0.1], [0.25, 0, 0]);
    for (let i = 0; i < 4; i++) b.box(-0.024, -0.066 + i * 0.016, 0.033, 0.024, -0.059 + i * 0.016, 0.0355, GUN, MATTE);
  }],
  tin: [0.04, 0.05, (b) => {
    b.bar("y", 0, 0.04, 0.0385, -0.05, 0.044, STEEL, METAL, 14);
    b.bar("y", 0, 0.04, 0.0392, -0.034, 0.03, RED, MATTE, 14);
    b.bar("y", 0, 0.04, 0.04, 0.044, 0.05, STEEL, METAL, 14);
  }],
};

// What a tier keeps, in the order it is put away: the big thing first.
const SETS = {
  medical: ["kit", "vial", "pens", "vial", "roll", "vial", "roll", "pens", "vial"],
  ammo: ["can", "mags", "carton", "shells", "carton", "mags", "shells", "carton"],
  military: ["armour", "pistol", "can2", "frag", "mags", "frag", "can2", "mags"],
  salvage: ["board", "coil", "cells", "wrench", "coil", "cells", "wrench", "board"],
  supply: ["ration", "bottle", "radio", "tin", "ration", "bottle", "tin", "radio"],
};

// Puts the set away in rows, left to right. `rows` are [y of the row's foot, its height, how far off
// the back it stands]; on a shelf things stand on that foot, in a case they lie about the middle of
// the row. Each row takes its share of what is left; what fits nowhere is left out. `big` is a
// little larger than life, so that it reads from a standing man's eye.
function buildGoods(b, tier, x, rows, standing, seed, big = 1) {
  const queue = SETS[tier].slice();
  let turn = seed;
  for (const [n, [foot, height, z]] of rows.entries()) {
    const row = [], share = Math.ceil(queue.length / (rows.length - n));
    let used = 0;
    for (let i = 0; i < queue.length && row.length < share;) {
      const [hw, hh] = THINGS[queue[i]];
      if (hh * big * 2 > height || used + hw * big * 2 + 0.018 > x * 2) { i++; continue; }
      used += hw * big * 2 + 0.018;
      row.push(queue.splice(i, 1)[0]);
    }
    const spare = (x * 2 - used) / (row.length + 1);
    let at = -x + spare;
    for (const name of row) {
      const [hw, hh, build] = THINGS[name];
      at += hw * big + 0.009;
      turn = (turn * 7 + 3) % 11;
      // nobody packs quite straight
      const slack = standing ? 0 : (height / 2 - hh * big) * (turn - 5) * 0.08, skew = standing ? 0 : (turn - 5) * 0.012;
      b.at(at, standing ? foot + hh * big : foot + height / 2 + slack, z, () => build(b), [0, 0, skew], big);
      at += hw * big + 0.009 + spare;
    }
  }
}

function buildInside(b, { w, h, depth, stash, tier, seed }) {
  if (stash === "door") {
    const x = w / 2 - FRAME - 0.012, y = h / 2 - FRAME, big = w > 0.5 ? 1.15 : 1;
    buildGoods(b, tier, x, [[-y + 0.002, y - 0.014, -depth + 0.03], [0.005, y - 0.02, -depth + 0.03]], true, seed, big);
  } else if (stash === "lid") {
    // cut foam in the bottom, things let into it
    const x = w / 2 - FRAME - 0.006, y = h / 2 - FRAME - 0.006, floor = -depth + 0.045;
    b.box(-x, -y, -depth + 0.002, x, y, floor, FOAM, MATTE);
    const rows = y > 0.21 ? [[-0.05, y + 0.03, floor - 0.006], [-y + 0.01, y - 0.05, floor - 0.006]] : [[-y + 0.02, 2 * y - 0.04, floor - 0.006]];
    buildGoods(b, tier, x - 0.02, rows, false, seed, 1.12);
  } else {
    // looked into from above: the same rows, laid on the floor of the tray or the box
    const tote = stash === "tote", x = tote ? w / 2 - 0.03 : w / 2 - FRAME - 0.022;
    const floor = tote ? h / 2 - 0.238 : trayFloor(h), room = tote ? depth / 2 - 0.03 : depth - 0.05;
    const middle = tote ? -depth / 4 - 0.004 : -depth / 2 + 0.01;
    b.at(0, floor, middle, () => buildGoods(b, tier, x, [[-room / 2, room, 0]], false, seed, tote ? 1.12 : 1), [-Math.PI / 2, 0, 0]);
  }
}

// ------------------------------------------------------------------ geometry shared by what is open

const SHAPES = new Map(); // key -> { geometry, users }

function borrow(key, build) {
  let shape = SHAPES.get(key);
  if (!shape) {
    const b = createBuilder();
    build(b);
    SHAPES.set(key, (shape = { geometry: geometryOf(b.data()), users: 0 }));
  }
  shape.users++;
  return shape.geometry;
}
function giveBack(key) {
  const shape = SHAPES.get(key);
  if (!shape || --shape.users) return;
  shape.geometry.dispose();
  SHAPES.delete(key);
}

// ------------------------------------------------------------------ all that are shut, in one mesh

const POOLS = new WeakMap(); // parent -> pool
const NAMES = ["position", "normal", "color", "surface"];

function createPool(parent) {
  let mesh = null, vertices = 0, indices = 0, users = 0;
  const pool = {
    // Adds a cover, in world space. Returns the handle that shows, hides and removes it.
    add(data, matrix) {
      const count = data.positions.length / 3, need = data.index.length;
      grow(vertices + count, indices + need);
      const { attributes, index } = mesh.geometry, p = new Vector3(), first = vertices, start = indices;
      for (let i = 0; i < count; i++) {
        p.fromArray(data.positions, i * 3).applyMatrix4(matrix).toArray(attributes.position.array, (first + i) * 3);
        p.fromArray(data.normals, i * 3).transformDirection(matrix).toArray(attributes.normal.array, (first + i) * 3);
      }
      attributes.color.array.set(data.colors, first * 3);
      attributes.surface.array.set(data.surfaces, first * 3);
      for (const name of NAMES) attributes[name].needsUpdate = true;
      vertices += count;
      indices += need;
      users++;
      let shown = false;
      const show = (on) => {
        if (on === shown || !mesh) return;
        shown = on;
        const { index: now } = mesh.geometry;
        for (let i = 0; i < need; i++) now.array[start + i] = on ? first + data.index[i] : 0;
        now.addUpdateRange(start, need);
        now.needsUpdate = true;
      };
      show(true);
      index.needsUpdate = true;
      return {
        show,
        remove() {
          show(false);
          if (--users) return;
          parent.remove(mesh);
          mesh.geometry.dispose();
          mesh = null;
          POOLS.delete(parent);
        },
      };
    },
  };
  function grow(needVertices, needIndices) {
    const old = mesh?.geometry, room = old ? old.attributes.position.count : 0;
    if (old && needVertices <= room && needIndices <= old.index.count) return;
    const size = Math.max(needVertices, room * 2, 16384), length = Math.max(needIndices, (old?.index.count || 0) * 2, 32768);
    const geometry = new BufferGeometry();
    for (const name of NAMES) {
      const array = new Float32Array(size * 3);
      if (old) array.set(old.attributes[name].array);
      geometry.setAttribute(name, new BufferAttribute(array, 3));
    }
    const list = new Uint32Array(length);
    if (old) list.set(old.index.array);
    geometry.setIndex(new BufferAttribute(list, 1));
    if (!mesh) {
      mesh = new Mesh(geometry, material());
      mesh.name = "loot-stashes";
      mesh.receiveShadow = true; // two centimetres proud: nothing to cast
      mesh.frustumCulled = false; // spread over the whole map
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    } else mesh.geometry = geometry;
    old?.dispose();
  }
  return pool;
}

// ------------------------------------------------------------------ one of them

function numberOf(point) {
  const written = /\d+/.exec(point.label || "")?.[0];
  if (written) return written.padStart(2, "0");
  let hash = 7;
  for (const char of String(point.id)) hash = (hash * 31 + char.charCodeAt(0)) % 8999;
  return String(1 + (hash % 98)).padStart(2, "0");
}

/**
 * point: an entry of level.supplyPoints ({ pos, mark, out, stash, size, tier, label, spot, cut }).
 * `cut` (src/world/loot-cuts.js) may be missing: then the map's own surface stays behind the cover.
 * setOpened(open, snap): starts it moving, or puts it there at once. setEmpty(empty): nothing left in
 * it. update(dt) costs nothing while nothing moves.
 */
export function mountStash(point, parent) {
  const at = point.mark ? [point.mark.x, point.mark.y, point.mark.z] : point.spot.at;
  const panel = panelOf({ at, out: point.out, size: point.size, stash: point.stash });
  const { w, h, depth } = panel, { stash, tier } = point, number = numberOf(point), seed = Number(number) % 11;
  const paintName = PAINTS[point.spot?.paint] ? point.spot.paint : "steel";
  const spec = { w, h, depth, stash, tier, number, seed, colours: PAINTS[paintName] };
  const size = `${stash}|${w}|${h}|${depth}|${paintName}`;

  const group = new Group();
  group.name = `stash-${point.id}`;
  group.matrixAutoUpdate = false;
  group.matrix.makeBasis(new Vector3(...panel.x), new Vector3(...panel.y), new Vector3(...panel.z)).setPosition(...at);
  group.matrix.decompose(group.position, group.quaternion, group.scale);
  group.visible = false;
  parent.add(group);

  // hinge line of the part that turns, in the panel's frame
  const hinge = stash === "lid" ? [0, h / 2 - FRAME - 0.001, LEAF[1] - 0.001] : stash === "door" ? [-w / 2 + FRAME + 0.003, 0, LEAF[1] - 0.001] : [0, 0, 0];

  let pool = POOLS.get(parent);
  if (!pool) POOLS.set(parent, (pool = createPool(parent)));
  const shut = createBuilder();
  if (stash === "tote") {
    buildTote(shut, spec);
    shut.at(0, h / 2, -depth / 2, () => buildToteFlap(shut, spec));
  } else {
    buildFrame(shut, spec);
    buildSeam(shut, spec);
    buildLeaf(shut, spec);
  }
  const cover = pool.add(shut.data(), group.matrix);
  point.cut?.set(1);

  let opened = false, empty = false, t = 0, moving = false;
  let parts = null; // { keys, still, mover, flap, goods }

  function take(key, build, under) {
    const mesh = new Mesh(borrow(key, build), material());
    mesh.castShadow = mesh.receiveShadow = true;
    under.add(mesh);
    parts.keys.push(key);
    return mesh;
  }
  function build() {
    parts = { keys: [], mover: null, flap: null, goods: null };
    if (stash === "tote") {
      parts.mover = take(`body|${size}|${number}`, (b) => buildTote(b, spec), group);
      parts.flap = take(`flap|${size}`, (b) => buildToteFlap(b, spec), parts.mover);
      parts.flap.position.set(0, h / 2, -depth / 2);
    } else {
      take(`well|${size}`, (b) => { buildFrame(b, spec); buildLining(b, spec); }, group);
      parts.mover = take(`leaf|${size}|${number}`, (b) => b.at(-hinge[0], -hinge[1], -hinge[2], () => {
        buildLeaf(b, spec);
        if (stash === "drawer") buildTray(b, spec);
      }), group);
      parts.mover.position.set(...hinge);
    }
    parts.goods = take(`goods|${size}|${tier}|${seed}`, (b) => buildInside(b, spec), stash === "door" || stash === "lid" ? group : parts.mover);
    parts.goods.visible = !empty;
  }
  function pose() {
    const k = 1 - (1 - t) ** 3;
    if (stash === "lid") parts.mover.rotation.x = -1.85 * k;
    else if (stash === "door") parts.mover.rotation.y = -1.95 * k;
    else if (stash === "drawer") parts.mover.position.z = (depth - 0.1) * k;
    else {
      // out from under the shelf above first, then the lid
      const slide = Math.min(1, t / 0.6), lift = Math.max(0, (t - 0.45) / 0.55);
      parts.mover.position.z = (depth / 2 + 0.035) * (1 - (1 - slide) ** 3);
      parts.flap.rotation.x = -1.5 * (1 - (1 - lift) ** 2);
    }
  }
  function settle() {
    moving = false;
    if (t > 0) return;
    // shut again: back among the others
    group.visible = false;
    cover.show(true);
    point.cut?.set(1);
  }

  return {
    pos: point.pos.clone(),
    mark: new Vector3(...at),
    tier: tier || "supply",
    label: point.label || "储物箱",
    code: point.code || "STORAGE // SEARCH",
    kind: stash,
    group,
    get opened() { return opened; },
    setOpened(open, snap = false) {
      open = Boolean(open);
      if (open === opened && !snap) return;
      opened = open;
      if (open && !parts) build();
      if (!parts) return;
      if (open) {
        group.visible = true;
        cover.show(false);
        point.cut?.set(2);
      }
      moving = true;
      if (snap) t = open ? 1 : 0;
      pose();
      if (snap) settle();
    },
    setEmpty(value) {
      empty = Boolean(value);
      if (parts) parts.goods.visible = !empty;
    },
    update(dt) {
      if (!moving) return;
      t = opened ? Math.min(1, t + dt * SPEED[stash]) : Math.max(0, t - dt * SPEED[stash]);
      pose();
      if (t === (opened ? 1 : 0)) settle();
    },
    dispose() {
      if (!group.parent) return;
      cover.remove();
      point.cut?.set(0);
      parent.remove(group);
      if (parts) for (const key of parts.keys) giveBack(key);
      parts = null;
      moving = false;
    },
  };
}
