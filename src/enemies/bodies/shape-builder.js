// Geometry kit for the procedural bodies and weapons.
//
// Everything is emitted as non-indexed triangles with a colour, a glow strength
// and (for bodies) exactly one bone per vertex, so a whole body is one rigid-
// skinned mesh on one shared material. Hard parts are flat shaded; soft parts
// are lofts with smooth normals. A transform stack lets a part be authored in
// its own frame (a limb along +Y, a mirrored side) and winding is always
// derived from the solid's centre, so mirrored frames stay outward facing.
import { BufferAttribute, BufferGeometry, Color, Euler, Matrix4, Quaternion, Vector3 } from "../../vendor/three-r180.js";

const va = new Vector3();
const vb = new Vector3();
const vc = new Vector3();
const vn = new Vector3();
const tmpColor = new Color();
const TAU = Math.PI * 2;

// What a colour is made of, as [roughness, metalness]. Bodies are painted by colour alone, so each
// palette says once what its colours are (paintSurface) and a shade of a colour stays the same
// stuff. Every vertex then carries the pair for the body material (operator-mesh.js), the way the
// map's merged materials carry theirs in _pbr: cloth stays matt beside a plate that takes the light.
export const SURFACE = Object.freeze({
  cloth: [0.88, 0], webbing: [0.76, 0.02], leather: [0.58, 0.04], polymer: [0.5, 0.06],
  plate: [0.36, 0.28], frame: [0.5, 0.55], joint: [0.42, 0.7], steel: [0.28, 0.9],
  gunmetal: [0.4, 0.75], lamp: [0.3, 0.1],
  rubber: [0.92, 0], glass: [0.16, 0.04], brass: [0.34, 0.85],
});
const PLAIN = [0.62, 0.18]; // anything nobody has named
const surfaces = new Map();

export function paintSurface(surface, ...colors) {
  for (const color of colors) if (Number.isFinite(color)) surfaces.set(color, surface);
}
const inherit = (from, to) => {
  const surface = surfaces.get(from);
  if (surface && !surfaces.has(to)) surfaces.set(to, surface);
  return to;
};

// Matrix with its origin at `from`, +Y running to `to` and +X as close to
// `forward` as that allows. Limbs are modelled in such a frame.
export function frameBetween(from, to, forward = [1, 0, 0]) {
  const y = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
  const x = new Vector3(...forward);
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new Vector3().crossVectors(x, y);
  return new Matrix4().makeBasis(x, y, z).setPosition(from[0], from[1], from[2]);
}

// Translation, XYZ Euler rotation (radians) and scale (number or [x, y, z]).
export function placement(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, scale = 1) {
  const s = Array.isArray(scale) ? scale : [scale, scale, scale];
  return new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz)),
    new Vector3(s[0], s[1], s[2]),
  );
}

export class ShapeBuilder {
  constructor(skinned) {
    this.skinned = skinned;
    this.position = [];
    this.normal = [];
    this.color = [];
    this.glow = [];
    this.surfaceValues = [];
    this.skinIndex = [];
    this.skinWeight = [];
    this.teamMask = [];
    this.hasTeam = false;
    this.matrix = new Matrix4();
    this.stack = [];
    // Current paint: used by every primitive that is not given its own.
    // `team` marks vertices whose colour is multiplied by a team colour later.
    this.ink = { bone: 0, color: 0xffffff, glow: 0, team: 0 };
  }

  // --- paint and transform state --------------------------------------------
  set(style) {
    Object.assign(this.ink, style);
    return this;
  }

  // Run `fn` with a temporary paint and/or transform.
  with(style, fn) {
    const saved = { ...this.ink };
    Object.assign(this.ink, style);
    fn();
    this.ink = saved;
    return this;
  }

  at(matrix, fn) {
    this.stack.push(this.matrix.clone());
    this.matrix.multiply(matrix);
    fn();
    this.matrix.copy(this.stack.pop());
    return this;
  }

  // Both sides of a symmetric body: `fn(side)` runs once as written (+Z) and
  // once mirrored across the sagittal plane.
  mirror(fn) {
    fn(1);
    this.at(new Matrix4().makeScale(1, 1, -1), () => fn(-1));
    return this;
  }

  P(x, y, z) {
    va.set(x, y, z).applyMatrix4(this.matrix);
    return [va.x, va.y, va.z];
  }

  vertex(point, nx, ny, nz, style) {
    this.position.push(point[0], point[1], point[2]);
    this.normal.push(nx, ny, nz);
    tmpColor.setHex(style.color);
    this.color.push(tmpColor.r, tmpColor.g, tmpColor.b);
    this.glow.push(style.glow || 0);
    // (a team mark that is not a light is dyed cloth: an armband, a patch, a painted stripe)
    const surface = style.glow > 0.5 ? SURFACE.lamp : style.surface || (style.team ? SURFACE.cloth : surfaces.get(style.color)) || PLAIN;
    this.surfaceValues.push(surface[0], surface[1]);
    this.teamMask.push(style.team ? 1 : 0);
    if (style.team) this.hasTeam = true;
    if (this.skinned) {
      this.skinIndex.push(style.bone, 0, 0, 0);
      this.skinWeight.push(1, 0, 0, 0);
    }
  }

  style(over) {
    return over ? { ...this.ink, ...over } : this.ink;
  }

  // Flat-shaded triangle wound to face away from `center`. Points are final.
  tri(a, b, c, center, bone, color, glow) {
    const style = bone === undefined ? this.ink : { bone, color, glow, team: 0 };
    this.flat(a, b, c, center, style);
  }

  flat(a, b, c, center, style) {
    va.fromArray(a);
    vb.fromArray(b);
    vc.fromArray(c);
    vn.copy(vb).sub(va).cross(vc.sub(va));
    if (vn.lengthSq() < 1e-14) return;
    vn.normalize();
    const outward = ((a[0] + b[0] + c[0]) / 3 - center[0]) * vn.x + ((a[1] + b[1] + c[1]) / 3 - center[1]) * vn.y +
      ((a[2] + b[2] + c[2]) / 3 - center[2]) * vn.z;
    const order = outward >= 0 ? [a, b, c] : [a, c, b];
    if (outward < 0) vn.negate();
    for (const point of order) this.vertex(point, vn.x, vn.y, vn.z, style);
  }

  quad(a, b, c, d, center, bone, color, glow) {
    this.tri(a, b, c, center, bone, color, glow);
    this.tri(a, c, d, center, bone, color, glow);
  }

  // --- hard primitives --------------------------------------------------------
  // Axis-aligned block; `top` scales the +Y face to taper plates and helmets.
  box(cx, cy, cz, sx, sy, sz, bone, color, glow = 0, top = [1, 1]) {
    this.block(cx, cy, cz, sx, sy, sz, bone === undefined ? null : { bone, color, glow, team: 0 }, top);
  }

  // The same block painted with the current ink (plus `over`).
  block(cx, cy, cz, sx, sy, sz, over, top = [1, 1]) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const corner = (ix, iy, iz) => [
      cx + ix * hx * (iy > 0 ? top[0] : 1),
      cy + iy * hy,
      cz + iz * hz * (iy > 0 ? top[1] : 1),
    ];
    this.hexa([
      corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1),
      corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1),
    ], over);
  }

  // Eight corners (bottom ring then top ring, same winding) as a flat solid.
  hexa(points, over) {
    const style = this.style(over);
    const p = points.map((point) => this.P(point[0], point[1], point[2]));
    const center = [0, 0, 0];
    for (const point of p) for (let k = 0; k < 3; k++) center[k] += point[k] / 8;
    for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
      this.flat(p[a], p[b], p[c], center, style);
      this.flat(p[a], p[c], p[d], center, style);
    }
  }

  // Chamfered block: reads as a machined or moulded part instead of a crate.
  // `top` tapers the +Y end like `box`; `bevel` is the chamfer width.
  rbox(cx, cy, cz, sx, sy, sz, bevel = 0.012, over, top = [1, 1]) {
    const style = this.style(over);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const b = Math.min(bevel, hx * 0.9, hy * 0.9, hz * 0.9);
    const half = [hx, hy, hz];
    // Corner `i` (sign triple) seen from face `axis`: pulled in along the other two axes.
    const point = (signs, axis) => {
      const q = [0, 0, 0];
      for (let k = 0; k < 3; k++) q[k] = signs[k] * (half[k] - (k === axis ? 0 : b));
      const t = (q[1] + hy) / (2 * hy);
      return this.P(cx + q[0] * (1 + (top[0] - 1) * t), cy + q[1], cz + q[2] * (1 + (top[1] - 1) * t));
    };
    const center = this.P(cx, cy, cz);
    const S = [-1, 1];
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      for (const s of S) {
        const corner = (su, sv) => {
          const signs = [0, 0, 0];
          signs[axis] = s; signs[u] = su; signs[v] = sv;
          return point(signs, axis);
        };
        const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
        this.flat(q[0], q[1], q[2], center, style);
        this.flat(q[0], q[2], q[3], center, style);
      }
      // Edges parallel to `axis`: one chamfer strip per sign pair of the other two axes.
      for (const su of S) for (const sv of S) {
        const lo = [0, 0, 0], hi = [0, 0, 0];
        lo[axis] = -1; hi[axis] = 1;
        lo[u] = hi[u] = su; lo[v] = hi[v] = sv;
        const q = [point(lo, u), point(hi, u), point(hi, v), point(lo, v)];
        this.flat(q[0], q[1], q[2], center, style);
        this.flat(q[0], q[2], q[3], center, style);
      }
    }
    for (const sx2 of S) for (const sy2 of S) for (const sz2 of S) {
      const signs = [sx2, sy2, sz2];
      this.flat(point(signs, 0), point(signs, 1), point(signs, 2), center, style);
    }
  }

  // Thin limb segment: an n-gon prism between two joints (flat shaded).
  prism(from, to, r0, r1, sides, bone, color, glow = 0) {
    const style = bone === undefined ? this.ink : { bone, color, glow, team: 0 };
    va.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    vb.set(Math.abs(va.y) > 0.9 ? 1 : 0, Math.abs(va.y) > 0.9 ? 0 : 1, 0);
    const u = new Vector3().crossVectors(va, vb).normalize();
    const v = new Vector3().crossVectors(va, u).normalize();
    const ring = (point, radius) => Array.from({ length: sides }, (_, index) => {
      const angle = (index / sides) * TAU;
      const c = Math.cos(angle) * radius, s = Math.sin(angle) * radius;
      return this.P(point[0] + u.x * c + v.x * s, point[1] + u.y * c + v.y * s, point[2] + u.z * c + v.z * s);
    });
    const a = ring(from, r0), b = ring(to, r1);
    const center = this.P((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
    for (let index = 0; index < sides; index++) {
      const next = (index + 1) % sides;
      this.flat(a[index], a[next], b[next], center, style);
      this.flat(a[index], b[next], b[index], center, style);
    }
    for (let index = 1; index < sides - 1; index++) {
      this.flat(a[0], a[index], a[index + 1], center, style);
      this.flat(b[0], b[index], b[index + 1], center, style);
    }
  }

  // Polygon in the local XY plane (convex, or star shaped about its centroid)
  // extruded along local Z, centred on z = 0. Panels, fins, crests, chevrons.
  extrude(outline, depth, over) {
    const style = this.style(over);
    const n = outline.length;
    let mx = 0, my = 0;
    for (const [x, y] of outline) { mx += x / n; my += y / n; }
    const front = outline.map(([x, y]) => this.P(x, y, depth / 2));
    const back = outline.map(([x, y]) => this.P(x, y, -depth / 2));
    const center = this.P(mx, my, 0), cf = this.P(mx, my, depth / 2), cb = this.P(mx, my, -depth / 2);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.flat(front[i], front[j], cf, center, style);
      this.flat(back[i], back[j], cb, center, style);
      this.flat(front[i], front[j], back[j], center, style);
      this.flat(front[i], back[j], back[i], center, style);
    }
  }

  // Strap or stripe: a flat band of half width `half` (local Z) following a
  // polyline in the local XY plane, `thick` proud of it on its left side.
  ribbon(points, half, thick, over) {
    const n = points.length;
    const outer = points.map((point, i) => {
      const a = points[Math.max(0, i - 1)], c = points[Math.min(n - 1, i + 1)];
      const tx = c[0] - a[0], ty = c[1] - a[1], length = Math.hypot(tx, ty) || 1;
      return [point[0] - (ty / length) * thick, point[1] + (tx / length) * thick];
    });
    for (let i = 0; i < n - 1; i++) {
      const p0 = points[i], p1 = points[i + 1], q0 = outer[i], q1 = outer[i + 1];
      this.hexa([
        [p0[0], p0[1], -half], [p1[0], p1[1], -half], [p1[0], p1[1], half], [p0[0], p0[1], half],
        [q0[0], q0[1], -half], [q1[0], q1[1], -half], [q1[0], q1[1], half], [q0[0], q0[1], half],
      ], over);
    }
  }

  // --- soft primitives --------------------------------------------------------
  // A grid of final points as a surface. `styles(i, j)` paints the cell between
  // rows i, i+1 and columns j, j+1; `centers[i]` is the inside of row i.
  surface(rows, centers, { closed = true, smooth = true, styles }) {
    const R = rows.length, C = rows[0].length;
    const cells = closed ? C : C - 1;
    const acc = smooth ? rows.map((row) => row.map(() => [0, 0, 0])) : null;
    const faces = [];
    for (let i = 0; i < R - 1; i++) {
      const center = [0, 1, 2].map((k) => (centers[i][k] + centers[i + 1][k]) / 2);
      for (let j = 0; j < cells; j++) {
        const j2 = (j + 1) % C;
        for (const [ia, ib, ic] of [[[i, j], [i, j2], [i + 1, j2]], [[i, j], [i + 1, j2], [i + 1, j]]]) {
          const a = rows[ia[0]][ia[1]], b = rows[ib[0]][ib[1]], c = rows[ic[0]][ic[1]];
          va.fromArray(a);
          vn.fromArray(b).sub(va).cross(vc.fromArray(c).sub(va));
          if (vn.lengthSq() < 1e-16) continue;
          const outward = ((a[0] + b[0] + c[0]) / 3 - center[0]) * vn.x + ((a[1] + b[1] + c[1]) / 3 - center[1]) * vn.y +
            ((a[2] + b[2] + c[2]) / 3 - center[2]) * vn.z;
          const flip = outward < 0;
          if (flip) vn.negate();
          const normal = [vn.x, vn.y, vn.z];
          if (smooth) for (const [r, q] of [ia, ib, ic]) for (let k = 0; k < 3; k++) acc[r][q][k] += normal[k];
          faces.push({ order: flip ? [ia, ic, ib] : [ia, ib, ic], normal, i, j });
        }
      }
    }
    for (const face of faces) {
      const style = styles(face.i, face.j);
      vn.fromArray(face.normal).normalize();
      for (const [r, q] of face.order) {
        if (smooth) {
          vb.fromArray(acc[r][q]).normalize();
          this.vertex(rows[r][q], vb.x, vb.y, vb.z, style);
        } else this.vertex(rows[r][q], vn.x, vn.y, vn.z, style);
      }
    }
  }

  // Tube through cross-sections along local +Y. A ring is
  //   { y, rx, rz = rx, rxb = rx, cx = 0, cz = 0, n = 2, ...paint }
  // rx/rxb are the +X/-X half depths, rz the half width, n the superellipse
  // exponent (2 round, 4+ boxy). A ring's paint covers the band that starts
  // at it. Repeat a ring's y to crease; `paint(i, angle)` overrides the cell of
  // band i whose middle sits at plan `angle` (0 = +X, pi/2 = +Z).
  loft(rings, { sides = 10, smooth = true, capA = true, capB = true, phase = 0, paint = null, over = null } = {}) {
    const base = this.style(over);
    const rows = [], centers = [], styles = [];
    for (const ring of rings) {
      const { y, rx, rz = rx, rxb = rx, cx = 0, cz = 0, n = 2, ...own } = ring;
      const e = 2 / n;
      const row = [];
      for (let j = 0; j < sides; j++) {
        const angle = ((j + phase) / sides) * TAU;
        const c = Math.cos(angle), s = Math.sin(angle);
        const x = Math.sign(c) * Math.abs(c) ** e * (c >= 0 ? rx : rxb);
        const z = Math.sign(s) * Math.abs(s) ** e * rz;
        row.push(this.P(cx + x, y, cz + z));
      }
      rows.push(row);
      centers.push(this.P(cx + (rx - rxb) / 2, y, cz));
      styles.push(Object.keys(own).length ? { ...base, ...own } : base);
    }
    const cell = (i, j) => {
      const custom = paint ? paint(i, ((j + phase + 0.5) / sides) * TAU) : null;
      return custom ? { ...styles[i], ...custom } : styles[i];
    };
    this.surface(rows, centers, { closed: true, smooth, styles: cell });
    const mid = [0, 1, 2].map((k) => (centers[0][k] + centers[centers.length - 1][k]) / 2);
    const cap = (row, center, style) => {
      for (let j = 0; j < sides; j++) this.flat(row[j], row[(j + 1) % sides], center, mid, style);
    };
    if (capA) cap(rows[0], centers[0], styles[0]);
    if (capB) cap(rows[rows.length - 1], centers[centers.length - 1], styles[Math.max(0, styles.length - 2)]);
  }

  // Ellipsoid; n > 2 squares its plan off.
  ball(cx, cy, cz, rx, ry = rx, rz = rx, { sides = 8, bands = 5, smooth = true, n = 2, over = null } = {}) {
    const rings = [];
    for (let i = 0; i <= bands; i++) {
      const phi = -Math.PI / 2 + (i / bands) * Math.PI;
      const k = Math.max(0, Math.cos(phi));
      rings.push({ y: cy + Math.sin(phi) * ry, rx: rx * k, rz: rz * k, cx, cz, n });
    }
    this.loft(rings, { sides, smooth, capA: false, capB: false, over });
  }

  // Round bar between two local points.
  tube(from, to, r0, r1 = r0, { sides = 8, smooth = true, caps = true, over = null } = {}) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const vertical = Math.abs(to[1] - from[1]) > length * 0.9;
    this.at(frameBetween(from, to, vertical ? [1, 0, 0] : [0, 1, 0]), () => {
      this.loft([{ y: 0, rx: r0 }, { y: length, rx: r1 }], { sides, smooth, capA: caps, capB: caps, over });
    });
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(this.color), 3));
    geometry.setAttribute("glow", new BufferAttribute(new Float32Array(this.glow), 1));
    geometry.setAttribute("surface", new BufferAttribute(new Float32Array(this.surfaceValues), 2));
    if (this.skinned) {
      geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(this.skinIndex), 4));
      geometry.setAttribute("skinWeight", new BufferAttribute(new Float32Array(this.skinWeight), 4));
    }
    if (this.hasTeam) geometry.userData.teamMask = new Uint8Array(this.teamMask);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

// A copy of `base` whose team-marked vertices carry `hex`. Everything but the
// colour buffer is shared with the base geometry.
export function tintTeam(base, hex) {
  const mask = base.userData.teamMask;
  if (!mask) return base;
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(base.attributes)) {
    if (name !== "color") geometry.setAttribute(name, attribute);
  }
  const color = base.attributes.color.array.slice();
  tmpColor.setHex(hex);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    color[i * 3] *= tmpColor.r;
    color[i * 3 + 1] *= tmpColor.g;
    color[i * 3 + 2] *= tmpColor.b;
  }
  geometry.setAttribute("color", new BufferAttribute(color, 3));
  geometry.boundingBox = base.boundingBox?.clone() || null;
  geometry.boundingSphere = base.boundingSphere?.clone() || null;
  Object.assign(geometry.userData, base.userData, { team: hex });
  return geometry;
}

// Scale a colour's brightness: darker seams, sun-faded panels.
export function shade(hex, factor) {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * factor));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * factor));
  const b = Math.min(255, Math.round((hex & 255) * factor));
  return inherit(hex, (r << 16) | (g << 8) | b);
}

export function mix(a, b, t) {
  const ch = (shift) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return inherit(t < 0.5 ? a : b, (ch(16) << 16) | (ch(8) << 8) | ch(0));
}
