// What a fallen hunter leaves behind: the field radio their things are packed in, with a thin light
// over it that says how good the best of it is, and single items lying where somebody dropped them.
// Only the looks: when they appear, how many there may be and who picks them up is the caller's.
//
//   createDeathRadio()          { group, setGrade(grade, colour), setOpened(open), update(dt, distance), dispose() }
//   createGroundItem(id, opts)  { group, ready, dispose() }
//   gradeOf(items)              the best rarity in a pile, or null
//   preloadGroundGuns(ids), createDropWarmup()   ahead of time, so that nothing hitches in a fight
//
// A group's origin is on the floor. Geometry and materials belong to this module and are shared by
// every instance (disposeDropModels drops them all); an instance only owns its few scene objects.
import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Euler, ExtrudeGeometry, Float32BufferAttribute,
  Group, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Path, Quaternion, ShaderMaterial, Shape, ShapeUtils, Sphere, TorusGeometry, TubeGeometry,
  Vector2, Vector3,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { loadBuffer } from "../app/preload.js";
import { underMapLight } from "../render/map-light.js";
import { WEAPON_ICON_PATHS } from "../ui/weapon-icon-paths.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { itemDef, RARITY } from "./items.js";

// ---------------------------------------------------------------- grades

/** Rarities from the plainest to the best. */
export const GRADES = ["common", "uncommon", "rare", "epic"];

/** The best rarity among `items` ({ id, qty }), or null when there is nothing in it. */
export function gradeOf(items) {
  let best = -1;
  for (const entry of items || []) {
    if (!entry || !((entry.qty ?? 1) > 0)) continue;
    best = Math.max(best, GRADES.indexOf(itemDef(entry.id)?.rarity));
  }
  return GRADES[best] ?? null;
}

// ---------------------------------------------------------------- paint

// One material for everything built here. What a part is made of rides on its vertices, so a whole
// radio is one draw call: `finish` is [roughness, metalness, light, grain]. Grain 1 is the stipple
// of moulded polymer, 2 the weave of cloth; both fade out before they are finer than a pixel.
const ink = (color, rough, metal, grain = 0, light = 0) => ({ color, rough, metal, grain, light });
const POLYMER = 1, WEAVE = 2;
const INK = {
  shell: ink(0x7c8478, 0.6, 0.04, POLYMER), shellDark: ink(0x363d3d, 0.64, 0.05, POLYMER), rubber: ink(0x1b1f20, 0.9, 0, POLYMER),
  metal: ink(0xb4babb, 0.4, 0.75), panel: ink(0x525b5b, 0.46, 0.45), steel: ink(0x6b7274, 0.42, 0.75), dark: ink(0x0c0f11, 0.8, 0.1),
  bone: ink(0xcfcabb, 0.6, 0, POLYMER), glass: ink(0x0a1013, 0.12, 0.1), web: ink(0x2f3532, 0.92, 0, WEAVE),
  glow: ink(0x101416, 0.35, 0, 0, 1), dim: ink(0x101416, 0.35, 0, 0, 0.35),
  brass: ink(0xc39a4e, 0.3, 0.9), copper: ink(0xb4693c, 0.34, 0.9), amber: ink(0xe0992e, 0.55, 0.05, POLYMER),
};

const paints = new Map(); // light colour and strength -> material
const HOUSE_LIGHT = 0x9fb0b4;

function paint(colour = HOUSE_LIGHT, strength = 1) {
  const key = `${colour}:${strength}`;
  if (paints.has(key)) return paints.get(key);
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  const light = new Color(colour).multiplyScalar(strength);
  material.onBeforeCompile = (shader, renderer) => {
    underMapLight(shader, renderer);
    shader.uniforms.kitLight = { value: light };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 finish;\nvarying vec4 vFinish;\nvarying vec3 vSolid;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = finish;\nvSolid = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform vec3 kitLight;
varying vec4 vFinish;
varying vec3 vSolid;
float kitHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float kitGrain(float kind) {
  if (kind < 0.5) return 0.0;
  vec3 at = vSolid * (kind < 1.5 ? 900.0 : 420.0), step = fwidth(at);
  float fade = 1.0 - smoothstep(0.35, 1.1, max(step.x, max(step.y, step.z)));
  if (fade <= 0.0) return 0.0;
  if (kind < 1.5) return (kitHash(floor(at)) - 0.5) * fade;
  vec3 wave = sin(at * 3.14159265);
  return (abs(wave.x) + abs(wave.y) + abs(wave.z) - 1.9) * 0.6 * fade;
}`)
      .replace("#include <roughnessmap_fragment>", `float kitNoise = kitGrain(vFinish.w);
diffuseColor.rgb *= 1.0 + 0.34 * kitNoise;
float roughnessFactor = clamp(vFinish.x + 0.22 * kitNoise, 0.05, 1.0);`)
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += kitLight * vFinish.z;");
  };
  material.customProgramCacheKey = () => "drop-kit";
  paints.set(key, material);
  return material;
}

// ---------------------------------------------------------------- the kit parts are built with

const spot = new Vector3(), facing = new Vector3(), tint = new Color();
const placed = (x = 0, y = 0, z = 0, r = [0, 0, 0]) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(...r)), new Vector3(1, 1, 1));

// Collects parts into one geometry. Sizes in metres, `r` a part's own turn (radians, XYZ).
class Kit {
  position = []; normal = []; color = []; finish = []; index = [];
  matrix = new Matrix4();

  // Everything added inside `build` sits in a frame of its own.
  at(x, y, z, r, build) {
    const outer = this.matrix.clone();
    this.matrix.multiply(placed(x, y, z, r));
    build();
    this.matrix.copy(outer);
    return this;
  }

  add(geometry, paintwork, x, y, z, r) {
    const world = this.matrix.clone().multiply(placed(x, y, z, r)), turn = new Matrix3().getNormalMatrix(world);
    const { position, normal } = geometry.attributes, first = this.position.length / 3, shade = geometry.userData.shade;
    for (let i = 0; i < position.count; i++) {
      this.position.push(...spot.fromBufferAttribute(position, i).applyMatrix4(world).toArray());
      this.normal.push(...facing.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray());
      tint.setHex(paintwork.color).multiplyScalar(shade ? shade[i] : 1);
      this.color.push(tint.r, tint.g, tint.b);
      this.finish.push(paintwork.rough, paintwork.metal, paintwork.light, paintwork.grain);
    }
    const order = geometry.index ? geometry.index.array : Array.from({ length: position.count }, (_, i) => i);
    for (const i of order) this.index.push(first + i);
    geometry.dispose();
    return this;
  }

  // A box whose edges are cut at 45 degrees. The cut takes the normals of the faces beside it, so it
  // reads as a small radius, and it is a little lighter: that is where paint wears off first.
  box(paintwork, w, h, d, x = 0, y = 0, z = 0, { b = 0.003, r } = {}) {
    const half = [w / 2, h / 2, d / 2], position = [], normal = [], shade = [], index = [];
    b = Math.min(b, ...half);
    const corner = (axis, signs) => {
      const p = [0, 1, 2].map((k) => signs[k] * (k === axis ? half[k] : half[k] - b));
      const n = [0, 1, 2].map((k) => (k === axis ? signs[k] : 0));
      return [p, n];
    };
    const face = (points, worn) => {
      const first = shade.length;
      for (const [p, n] of points) { position.push(...p); normal.push(...n); shade.push(worn); }
      const [a, c, e] = points.map(([p]) => new Vector3(...p)), out = points.reduce((sum, [, n]) => sum.add(new Vector3(...n)), new Vector3());
      const flip = c.sub(a).cross(e.sub(a)).dot(out) < 0;
      for (let i = 2; i < points.length; i++) index.push(first, ...(flip ? [first + i, first + i - 1] : [first + i - 1, first + i]));
    };
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      const signs = (a, s, t) => { const out = [0, 0, 0]; out[axis] = a; out[u] = s; out[v] = t; return out; };
      for (const a of [-1, 1]) {
        face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => corner(axis, signs(a, s, t))), 1);
        if (b > 0) for (const s of [-1, 1]) {
          face([corner(axis, signs(a, s, -1)), corner(axis, signs(a, s, 1)), corner(u, signs(a, s, 1)), corner(u, signs(a, s, -1))], 1.25);
        }
      }
    }
    if (b > 0) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) face([0, 1, 2].map((axis) => corner(axis, [sx, sy, sz])), 1.25);
    const geometry = new BufferGeometry().setIndex(index);
    geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
    geometry.userData.shade = shade;
    return this.add(geometry, paintwork, x, y, z, r);
  }

  // A turned part around Y: `profile` is [radius, height] from the bottom up, hard at every step.
  turn(paintwork, profile, x = 0, y = 0, z = 0, { seg = 16, r, facets = false } = {}) {
    const position = [], normal = [], index = [];
    for (let i = 1; i < profile.length; i++) {
      const [r0, h0] = profile[i - 1], [r1, h1] = profile[i], slope = Math.hypot(h1 - h0, r1 - r0) || 1;
      const ny = (r0 - r1) / slope, nr = (h1 - h0) / slope;
      for (let s = 0; s < seg; s++) {
        const first = position.length / 3;
        for (const [e, rad, h] of [[0, r0, h0], [1, r0, h0], [1, r1, h1], [0, r1, h1]]) {
          const a = ((s + e) / seg) * Math.PI * 2, n = facets ? ((s + 0.5) / seg) * Math.PI * 2 : a;
          position.push(Math.cos(a) * rad, h, Math.sin(a) * rad);
          normal.push(Math.cos(n) * nr, ny, Math.sin(n) * nr);
        }
        if (r0 > 0) index.push(first, first + 2, first + 1);
        if (r1 > 0) index.push(first, first + 3, first + 2);
      }
    }
    const geometry = new BufferGeometry().setIndex(index);
    geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
    return this.add(geometry, paintwork, x, y, z, r);
  }

  // A closed cylinder around Y with its rims cut, centred.
  rod(paintwork, radius, height, x = 0, y = 0, z = 0, { b = Math.min(radius, height) * 0.16, ...more } = {}) {
    const h = height / 2;
    return this.turn(paintwork, [[0, -h], [radius - b, -h], [radius, b - h], [radius, h - b], [radius - b, h], [0, h]], x, y, z, more);
  }

  // A flat shape ([x, y] corners) given thickness along Z, centred on it.
  slab(paintwork, outline, depth, x = 0, y = 0, z = 0, { b = 0.003, holes = [], r } = {}) {
    const shape = new Shape(outline.map(([px, py]) => new Vector2(px, py)));
    shape.holes = holes.map((hole) => new Path(hole.map(([px, py]) => new Vector2(px, py))));
    const geometry = new ExtrudeGeometry(shape, { depth: depth - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 6 });
    return this.add(geometry.translate(0, 0, b - depth / 2), paintwork, x, y, z, r);
  }

  pipe(paintwork, points, radius, { seg = 20, sides = 7, tension = 0.35 } = {}) {
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "catmullrom", tension);
    return this.add(new TubeGeometry(curve, seg, radius, sides), paintwork);
  }

  ring(paintwork, radius, wire, x = 0, y = 0, z = 0, { r, arc = Math.PI * 2, seg = 18, sides = 6 } = {}) {
    return this.add(new TorusGeometry(radius, wire, sides, seg, arc), paintwork, x, y, z, r);
  }

  // Webbing: a flat band along `points`, `across` the way its width runs.
  strap(paintwork, points, width, thick = 0.002, across = [0, 0, 1]) {
    const side = new Vector3(...across).normalize().multiplyScalar(width / 2), position = [], normal = [], index = [];
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "catmullrom", 0.4), count = points.length * 4;
    for (let i = 0; i <= count; i++) {
      const p = curve.getPoint(i / count), up = side.clone().cross(curve.getTangent(i / count)).normalize();
      for (const [s, t] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        position.push(...p.clone().addScaledVector(side, s).addScaledVector(up, (t * thick) / 2).toArray());
        normal.push(...up.clone().multiplyScalar(t).toArray());
      }
      if (!i) continue;
      const a = i * 4 - 4, b = i * 4;
      index.push(a, a + 1, b + 1, a, b + 1, b, a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
      index.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1, a + 3, a, b, a + 3, b, b + 3);
    }
    const geometry = new BufferGeometry().setIndex(index);
    geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
    return this.add(geometry, paintwork);
  }

  // `stand`: let the lowest point touch the floor.
  build(stand = false) {
    if (stand) {
      let low = Infinity;
      for (let i = 1; i < this.position.length; i += 3) low = Math.min(low, this.position[i]);
      for (let i = 1; i < this.position.length; i += 3) this.position[i] -= low;
    }
    const geometry = new BufferGeometry().setIndex(this.index);
    geometry.setAttribute("position", new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    geometry.setAttribute("finish", new Float32BufferAttribute(this.finish, 4));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

// A rectangle with its corners cut off.
const cut = (w, h, c) => [[-w / 2 + c, -h / 2], [w / 2 - c, -h / 2], [w / 2, -h / 2 + c], [w / 2, h / 2 - c], [w / 2 - c, h / 2], [-w / 2 + c, h / 2], [-w / 2, h / 2 - c], [-w / 2, -h / 2 + c]];
const QUARTER = Math.PI / 2;
export { cut, Kit }; // the beacon is built with them too (beacon-model.js)

const shapes = new Map(); // name -> geometry
const shape = (name, build) => {
  if (!shapes.has(name)) shapes.set(name, build());
  return shapes.get(name);
};

// ---------------------------------------------------------------- the radio

// Front towards +Z. A polymer body between two metal end frames that carry the handle; the whole
// front plate, speaker, display and knobs with it, is a door hinged along its lower edge.
const HINGE = [0, 0.036, 0.0555], DOOR_OPEN = 1.78;

function radioBody() {
  const kit = new Kit(), { shell, shellDark, rubber, metal, steel, dark, bone, web, glow, dim, panel } = INK;
  kit.slab(shell, cut(0.262, 0.176, 0.02), 0.052, 0, 0.11, -0.022);
  kit.slab(shell, cut(0.262, 0.176, 0.02), 0.048, 0, 0.11, 0.027, { holes: [cut(0.218, 0.132, 0.01)] });
  kit.box(dark, 0.222, 0.136, 0.004, 0, 0.11, 0.0055, { b: 0 });
  // what is packed in it
  kit.box(web, 0.074, 0.05, 0.03, -0.064, 0.076, 0.022, { b: 0.008 }).box(bone, 0.05, 0.012, 0.004, -0.064, 0.084, 0.038, { b: 0.001 });
  kit.box(shellDark, 0.066, 0.038, 0.026, -0.066, 0.131, 0.02, { b: 0.004 });
  for (let i = 0; i < 3; i++) kit.rod(i === 1 ? INK.amber : steel, 0.013, 0.084, 0.008 + i * 0.031, 0.094, 0.024, { seg: 12 });
  kit.box(dim, 0.09, 0.006, 0.006, 0.038, 0.158, 0.012, { b: 0.001 });
  // end frames, their bolts and the rubber they stand on
  for (const s of [-1, 1]) {
    kit.slab(metal, cut(0.122, 0.2, 0.022), 0.013, s * 0.137, 0.113, 0.001, { r: [0, QUARTER, 0], b: 0.0025, holes: [cut(0.082, 0.15, 0.014)] });
    kit.box(shellDark, 0.008, 0.154, 0.088, s * 0.133, 0.112, 0.001, { b: 0 });
    for (const y of [0.03, 0.196]) for (const z of [-0.031, 0.033]) kit.rod(steel, 0.0055, 0.004, s * 0.1445, y, z, { seg: 6, r: [0, 0, QUARTER], facets: true });
    kit.box(rubber, 0.02, 0.016, 0.1, s * 0.137, 0.008, 0.001, { b: 0.004 });
    // lug and ring for the strap
    kit.box(steel, 0.012, 0.016, 0.03, s * 0.147, 0.158, 0, { b: 0.003 });
    kit.ring(metal, 0.015, 0.0026, s * 0.153, 0.143, 0, { r: [0, QUARTER, 0], seg: 14 });
  }
  // handle: a bent tube with a grip on it
  kit.pipe(metal, [[-0.137, 0.205, 0], [-0.136, 0.228, 0], [-0.112, 0.25, 0], [0, 0.252, 0], [0.112, 0.25, 0], [0.136, 0.228, 0], [0.137, 0.205, 0]], 0.0062, { seg: 26 });
  kit.rod(rubber, 0.0118, 0.124, 0, 0.252, 0, { seg: 12, r: [0, 0, QUARTER], b: 0.003 });
  for (let i = -2; i <= 2; i++) kit.rod(shellDark, 0.0132, 0.006, i * 0.022, 0.252, 0, { seg: 12, r: [0, 0, QUARTER], b: 0.0015 });
  // top: a strip of light along the front edge, a lamp, sockets and the aerial
  kit.box(steel, 0.176, 0.006, 0.014, -0.012, 0.2, 0.034, { b: 0.0015 }).box(glow, 0.164, 0.005, 0.007, -0.012, 0.2028, 0.036, { b: 0.0015 });
  for (const x of [-0.088, -0.058]) kit.turn(steel, [[0.0105, 0], [0.0105, 0.007], [0.009, 0.009], [0.006, 0.009], [0.006, 0.004], [0, 0.004]], x, 0.198, -0.014, { seg: 12 });
  kit.turn(metal, [[0.013, 0], [0.013, 0.006], [0.0095, 0.01], [0.0095, 0.02], [0.007, 0.024], [0, 0.024]], 0.094, 0.197, -0.018, { seg: 8, facets: true });
  kit.at(0.094, 0.219, -0.018, [0.05, 0, -0.1], () => {
    for (let i = 0; i < 4; i++) kit.rod(steel, 0.0058, 0.0046, 0, 0.004 + i * 0.0056, 0, { seg: 10, b: 0.0014 });
    kit.turn(rubber, [[0.0046, 0.022], [0.0032, 0.05], [0.0024, 0.166], [0.0044, 0.168], [0.0044, 0.178], [0.002, 0.181], [0, 0.181]], 0, 0, 0, { seg: 8 });
  });
  // back: battery, its two catches, a lamp to be found by from behind
  kit.slab(shellDark, cut(0.196, 0.118, 0.012), 0.022, 0, 0.104, -0.057, { b: 0.004 });
  for (let i = -2; i <= 2; i++) kit.box(dark, 0.1, 0.004, 0.002, 0, 0.104 + i * 0.013, -0.0685, { b: 0 });
  for (const s of [-1, 1]) kit.box(metal, 0.016, 0.034, 0.008, s * 0.078, 0.158, -0.062, { b: 0.002 });
  kit.box(glow, 0.03, 0.006, 0.004, 0, 0.176, -0.049, { b: 0.001 });
  // bone tape on two cut corners, and the strap lying where it fell
  for (const s of [-1, 1]) kit.box(bone, 0.022, 0.0016, 0.03, s * 0.1205, 0.1883, -0.024, { r: [0, 0, -s * QUARTER / 2], b: 0.0005 });
  kit.box(panel, 0.24, 0.012, 0.008, 0, 0.03, 0.0525, { b: 0.002 });
  kit.strap(web, [[-0.154, 0.13, 0], [-0.166, 0.08, 0.004], [-0.176, 0.02, 0.01], [-0.196, 0.0022, 0.018], [-0.23, 0.0018, 0.036], [-0.256, 0.0018, 0.07]], 0.022, 0.0028, [0.25, 0, 1]);
  kit.box(steel, 0.024, 0.006, 0.03, -0.247, 0.0032, 0.056, { b: 0.0015, r: [0, -0.8, 0] });
  return kit.build();
}

function radioDoor() {
  const kit = new Kit(), { panel, shellDark, metal, steel, dark, bone, glass, glow, dim } = INK;
  kit.slab(panel, cut(0.232, 0.146, 0.012), 0.011, 0, 0.075, 0, { b: 0.002 });
  kit.slab(shellDark, cut(0.2, 0.118, 0.01), 0.003, 0, 0.075, -0.0065, { b: 0.0005 });
  // speaker: a round well behind slats
  kit.at(-0.057, 0.078, 0.0055, [QUARTER, 0, 0], () => {
    kit.turn(dark, [[0.045, 0.0012], [0, 0.0012]], 0, 0, 0, { seg: 24 });
    kit.turn(metal, [[0.0525, 0], [0.0525, 0.004], [0.05, 0.0065], [0.046, 0.0065], [0.0445, 0.004], [0.0445, 0.001]], 0, 0, 0, { seg: 24 });
  });
  for (let i = -3; i <= 3; i++) kit.box(steel, 2 * Math.sqrt(0.0448 ** 2 - (i * 0.0122) ** 2), 0.0052, 0.004, -0.057, 0.078 + i * 0.0122, 0.0085, { b: 0.001 });
  kit.box(steel, 0.006, 0.088, 0.003, -0.057, 0.078, 0.0085, { b: 0.0008 });
  // display: a lit field with a few bars on it
  kit.box(steel, 0.088, 0.05, 0.007, 0.055, 0.112, 0.0065, { b: 0.002 }).box(glass, 0.078, 0.04, 0.002, 0.055, 0.112, 0.0098, { b: 0 });
  kit.box(dim, 0.07, 0.032, 0.0008, 0.055, 0.112, 0.0112, { b: 0 });
  for (let i = 0; i < 6; i++) kit.box(glow, 0.0055, 0.006 + ((i * 5) % 7) * 0.0026, 0.0008, 0.0285 + i * 0.0085, 0.1 + (0.006 + ((i * 5) % 7) * 0.0026) / 2, 0.0118, { b: 0 });
  kit.box(glow, 0.006, 0.022, 0.0008, 0.0845, 0.111, 0.0118, { b: 0 });
  // knobs, a guarded switch and three lamps
  for (const [x, radius] of [[0.03, 0.0148], [0.069, 0.0115]]) {
    kit.at(x, 0.057, 0.0055, [QUARTER, 0, 0], () => {
      kit.turn(steel, [[radius + 0.004, 0], [radius + 0.004, 0.002], [radius + 0.002, 0.003], [0, 0.003]], 0, 0, 0, { seg: 18 });
      kit.turn(metal, [[radius, 0.003], [radius, 0.014], [radius - 0.002, 0.0165], [0, 0.0165]], 0, 0, 0, { seg: 14, facets: true });
      kit.box(bone, 0.0022, 0.0012, radius * 0.8, 0, 0.0167, -radius * 0.45, { b: 0 });
    });
  }
  kit.box(INK.amber, 0.009, 0.016, 0.01, 0.097, 0.057, 0.0105, { b: 0.002 });
  for (const s of [-1, 1]) kit.box(metal, 0.0025, 0.024, 0.014, 0.097 + s * 0.0075, 0.057, 0.0115, { b: 0.0008 });
  for (let i = 0; i < 3; i++) kit.rod(i ? dim : glow, 0.0034, 0.004, 0.022 + i * 0.013, 0.024, 0.0065, { seg: 8, r: [QUARTER, 0, 0] });
  kit.box(bone, 0.036, 0.004, 0.0012, 0.083, 0.024, 0.0058, { b: 0 });
  for (const sx of [-1, 1]) for (const y of [0.011, 0.139]) kit.rod(metal, 0.0042, 0.003, sx * 0.101, y, 0.0062, { seg: 6, r: [QUARTER, 0, 0], facets: true });
  // hinge barrels and the catch on top
  for (const s of [-1, 1]) kit.rod(steel, 0.0052, 0.05, s * 0.07, 0, -0.001, { seg: 10, r: [0, 0, QUARTER], b: 0.001 });
  kit.box(metal, 0.04, 0.014, 0.008, 0, 0.143, 0.005, { b: 0.002 });
  return kit.build();
}

// The light over a radio: one upright strip that always turns to the eye, and a faint pool on the
// floor under it, in one draw. Every beam shares the material; what differs is set as it is drawn.
const BEAM = {
  common: { height: 1.6, level: 0.28 }, uncommon: { height: 1.85, level: 0.35 },
  rare: { height: 2.1, level: 0.43 }, epic: { height: 2.4, level: 0.54 },
};
const FAR = [45, 58], NEAR = [0.9, 3.6], NEAR_LEVEL = 0.45; // metres; and what is left of it right beside it
const BASE = 0.2; // the strip rises from the lid
let beamMaterial = null;

function beamPaint() {
  return (beamMaterial ||= new ShaderMaterial({
    uniforms: { colour: { value: new Color() }, level: { value: 0 }, height: { value: 2 }, clock: { value: 0 } },
    vertexShader: `
      uniform float height;
      varying vec3 vAt;
      void main() {
        vec4 world = modelMatrix * vec4(position.xy, 0.0, 1.0);
        if (position.z > 0.5) {
          vec3 foot = modelMatrix[3].xyz;
          vec2 look = cameraPosition.xz - foot.xz;
          float away = max(length(look), 1e-3);
          // never thinner than about a pixel and a half: it is there to be seen from down the street
          float width = 0.046 + 0.0032 * away;
          world.xyz = foot + vec3(-look.y / away, 0.0, look.x / away) * position.x * width * -1.0;
          world.y += ${BASE.toFixed(2)} + position.y * height;
        } else world = modelMatrix * vec4(position.x, 0.012, position.y, 1.0);
        vAt = position;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 colour;
      uniform float level, clock;
      varying vec3 vAt;
      void main() {
        float light;
        if (vAt.z > 0.5) {
          float side = abs(vAt.x), up = vAt.y;
          float core = exp(-side * side * 26.0) * 0.6 + exp(-side * side * 5.0) * 0.4 - 0.0027;
          float drift = 0.93 + 0.07 * sin(up * 11.0 - clock * 1.7);
          light = core * pow(1.0 - up, 1.45) * smoothstep(0.0, 0.05, up) * drift;
        } else {
          float r = length(vAt.xy) / 0.5;
          light = 0.16 * pow(max(0.0, 1.0 - r), 2.0);
        }
        gl_FragColor = vec4(colour * (light * level), 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false, toneMapped: false,
  }));
}

function beamShape() {
  // z tells the two apart: 1 for the strip, 0 for the pool
  const position = [-1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1], index = [0, 1, 2, 0, 2, 3], rim = 20;
  position.push(0, 0, 0);
  for (let i = 0; i < rim; i++) {
    const a = (i / rim) * Math.PI * 2;
    position.push(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0);
    index.push(4, 5 + i, 5 + ((i + 1) % rim));
  }
  const geometry = new BufferGeometry().setIndex(index);
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.boundingSphere = new Sphere(new Vector3(0, 1.3, 0), 1.5);
  return geometry;
}

function drawBeam() {
  const { uniforms } = this.material, { look } = this.userData;
  uniforms.colour.value.copy(look.colour);
  uniforms.level.value = look.level;
  uniforms.height.value = look.height;
  uniforms.clock.value = look.clock;
  this.material.uniformsNeedUpdate = true;
}

const ramp = (from, to, value) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const LAMP = { closed: 1.5, opened: 0.5, empty: 0.22 };

export function createDeathRadio() {
  const group = new Group();
  group.name = "death-radio";
  const body = new Mesh(shape("radio-body", radioBody), paint(HOUSE_LIGHT, LAMP.empty));
  const door = new Mesh(shape("radio-door", radioDoor), body.material);
  door.position.set(...HINGE);
  for (const mesh of [body, door]) mesh.castShadow = mesh.receiveShadow = true;
  const beam = new Mesh(shape("beam", beamShape), beamPaint());
  beam.name = "grade-beam";
  beam.onBeforeRender = drawBeam;
  beam.visible = false;
  const look = { colour: new Color(HOUSE_LIGHT), level: 0, height: 1.6, clock: 0 };
  beam.userData.look = look;
  group.add(body, door, beam);
  let grade = null, light = HOUSE_LIGHT, opened = false, swing = 0, shown = false, distance = 8;

  function dress() {
    body.material = door.material = paint(light, grade ? (opened ? LAMP.opened : LAMP.closed) : LAMP.empty);
    shine();
  }
  function shine() {
    if (!grade) { beam.visible = false; return; }
    look.height = BEAM[grade].height;
    look.level = BEAM[grade].level * (opened ? 0.55 : 1) * (1 - ramp(FAR[0], FAR[1], distance)) * (NEAR_LEVEL + (1 - NEAR_LEVEL) * ramp(NEAR[0], NEAR[1], distance));
    beam.visible = look.level > 0.004;
  }

  return {
    group,
    /** grade: one of GRADES, or null for "nothing left in it". colour: 0xRRGGBB instead of the grade's own. */
    setGrade(next, colour = null) {
      grade = next in BEAM ? next : null;
      light = grade ? colour ?? parseInt(RARITY[grade].color.slice(1), 16) : HOUSE_LIGHT;
      look.colour.setHex(light);
      dress();
    },
    // The front falls open and the lamps go down. Before the first update it is simply so.
    setOpened(next) {
      opened = Boolean(next);
      if (!shown) door.rotation.x = (swing = opened ? 1 : 0) * DOOR_OPEN;
      dress();
    },
    /** Once a frame while it is in the world. distance: metres from the eye. */
    update(dt, away = distance) {
      shown = true;
      distance = away;
      look.clock += dt;
      const target = opened ? 1 : 0;
      if (swing !== target) {
        swing = target > swing ? Math.min(1, swing + dt / 0.32) : Math.max(0, swing - dt / 0.26);
        // it drops, and knocks once on the floor
        door.rotation.x = DOOR_OPEN * (swing < 0.8 ? (swing / 0.8) ** 2 : 1 - 0.07 * Math.sin(((swing - 0.8) / 0.2) * Math.PI));
      }
      shine();
    },
    dispose() {
      group.removeFromParent();
      group.clear();
    },
  };
}

// ---------------------------------------------------------------- supplies

const CLOTH = {
  gauze: ink(0xded9c9, 0.95, 0, WEAVE), gauzeDark: ink(0xa39d8c, 0.95, 0, WEAVE), sage: ink(0x868d7a, 0.94, 0, WEAVE), sageDark: ink(0x5f6757, 0.94, 0, WEAVE),
  olive: ink(0x666f48, 0.92, 0, WEAVE), oliveDark: ink(0x474f36, 0.92, 0, WEAVE), navy: ink(0x38424e, 0.9, 0, WEAVE),
};
const MEDIC = ink(0x1f9a6b, 0.5, 0.02, POLYMER), CASE = ink(0xd6d3c6, 0.52, 0.02, POLYMER), SEAM = ink(0x23302d, 0.8, 0);

const cross = (kit, paintwork, size, thick, x, y, z) => kit.box(paintwork, size, thick, size * 0.34, x, y, z, { b: 0.0008 }).box(paintwork, size * 0.34, thick * 0.98, size, x, y, z, { b: 0.0008 });

// a roll of gauze with its end trailing, and the injector that goes with it
function bandage(kit) {
  kit.turn(CLOTH.gauze, [[0, -0.036], [0.027, -0.036], [0.0285, -0.034], [0.0285, 0.034], [0.027, 0.036], [0, 0.036]], 0, 0.0285, -0.022, { seg: 20, r: [0, 0, QUARTER] });
  for (const s of [-1, 1]) for (const radius of [0.0225, 0.0165, 0.0105]) kit.ring(CLOTH.gauzeDark, radius, 0.0009, s * 0.0362, 0.0285, -0.022, { r: [0, QUARTER, 0], sides: 4, seg: 16 });
  kit.turn(MEDIC, [[0.0291, -0.011], [0.0296, -0.01], [0.0296, 0.01], [0.0291, 0.011]], 0, 0.0285, -0.022, { seg: 20, r: [0, 0, QUARTER] });
  cross(kit, CASE, 0.014, 0.0012, 0, 0.0584, -0.022);
  kit.strap(CLOTH.gauze, [[0, 0.004, -0.03], [0, 0.0012, -0.008], [0, 0.0012, 0.03], [0, 0.007, 0.052], [0, 0.0014, 0.074], [0, 0.0012, 0.088]], 0.07, 0.0018, [1, 0, 0]);
  kit.at(0.063, 0.0105, 0.014, [QUARTER, 0, 0.18], () => {
    kit.turn(CASE, [[0, -0.05], [0.0085, -0.05], [0.0105, -0.048], [0.0105, 0.012], [0.009, 0.014]], 0, 0, 0, { seg: 12 });
    kit.turn(INK.amber, [[0.009, 0.013], [0.0108, 0.0135], [0.0108, 0.036], [0.008, 0.04], [0, 0.04]], 0, 0, 0, { seg: 12 });
    kit.turn(MEDIC, [[0.0107, -0.03], [0.0109, -0.0295], [0.0109, -0.012], [0.0107, -0.0115]], 0, 0, 0, { seg: 12 });
  });
}

// a hard case lying shut
function medkit(kit) {
  kit.box(CASE, 0.25, 0.038, 0.176, 0, 0.022, 0, { b: 0.008 }).box(CASE, 0.25, 0.036, 0.176, 0, 0.064, 0, { b: 0.009 });
  kit.box(SEAM, 0.243, 0.008, 0.169, 0, 0.0425, 0, { b: 0 });
  kit.box(MEDIC, 0.13, 0.003, 0.13, 0, 0.0822, 0, { b: 0.0012 });
  cross(kit, CASE, 0.088, 0.0032, 0, 0.0846, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(MEDIC, 0.032, 0.088, 0.032, sx * 0.1125, 0.044, sz * 0.0755, { b: 0.009 });
  for (const s of [-1, 1]) kit.box(INK.metal, 0.026, 0.03, 0.007, s * 0.066, 0.044, 0.0895, { b: 0.002 }).box(INK.steel, 0.02, 0.008, 0.005, s * 0.066, 0.054, 0.093, { b: 0.001 });
  kit.pipe(INK.rubber, [[-0.036, 0.034, 0.086], [-0.035, 0.034, 0.108], [-0.022, 0.034, 0.113], [0.022, 0.034, 0.113], [0.035, 0.034, 0.108], [0.036, 0.034, 0.086]], 0.0055, { seg: 14 });
}

// spare plates strapped together, with the cartridge of resin that sets them
function armorKit(kit) {
  const plate = [[-0.062, -0.1], [0.062, -0.1], [0.085, -0.075], [0.085, 0.045], [0.048, 0.1], [-0.048, 0.1], [-0.085, 0.045], [-0.085, -0.075]];
  const ceramic = ink(0x46606d, 0.42, 0.35), patch = ink(0x6f8f9c, 0.36, 0.4);
  const smaller = plate.map(([x, y]) => [x * 0.9, y * 0.9]);
  kit.slab(INK.amber, plate, 0.006, 0, 0.004, 0, { r: [-QUARTER, 0, 0], b: 0.001 });
  kit.slab(ceramic, smaller, 0.018, 0, 0.015, 0, { r: [-QUARTER, 0, 0], b: 0.005 });
  kit.slab(patch, smaller.map(([x, y]) => [x * 0.72, y * 0.66]), 0.013, 0.006, 0.0302, 0.012, { r: [-QUARTER, 0, 0.22], b: 0.004 });
  for (const z of [-0.052, 0.052]) {
    kit.strap(INK.web, [[-0.088, 0.002, z], [-0.086, 0.024, z], [-0.05, 0.03, z], [0, 0.0395, z], [0.05, 0.03, z], [0.086, 0.024, z], [0.088, 0.002, z]], 0.02, 0.0026, [0, 0, 1]);
    kit.box(INK.metal, 0.024, 0.006, 0.026, -0.052, 0.033, z, { b: 0.0015, r: [0, 0, 0.2] });
  }
  kit.at(0.03, 0.0525, 0, [QUARTER, 0, -0.1], () => {
    kit.turn(INK.amber, [[0, -0.062], [0.0125, -0.062], [0.0145, -0.06], [0.0145, 0.03], [0.012, 0.034]], 0, 0, 0, { seg: 14 });
    kit.turn(INK.shellDark, [[0.0148, -0.03], [0.0152, -0.0295], [0.0152, 0.004], [0.0148, 0.0045]], 0, 0, 0, { seg: 14 });
    kit.turn(INK.shellDark, [[0.012, 0.033], [0.009, 0.042], [0.0045, 0.046], [0.003, 0.074], [0, 0.074]], 0, 0, 0, { seg: 10 });
  });
}

// `whole`: its foot shows too, not only what stands out of a tray.
function round(kit, radius, length, x, y, z, r, { seg = 8, tip = INK.copper, whole = true } = {}) {
  kit.at(x, y, z, r, () => {
    const c = length * 0.62, foot = whole ? [[0, 0], [radius * 1.08, 0], [radius * 1.08, length * 0.04], [radius, length * 0.07]] : [[radius, length * 0.3]];
    kit.turn(INK.brass, [...foot, [radius, c], [radius * 0.8, c + length * 0.07]], 0, 0, 0, { seg });
    kit.turn(tip, [[radius * 0.8, c + length * 0.07], ...(whole || seg > 6 ? [[radius * 0.74, length * 0.84]] : []), [radius * 0.4, length * 0.96], [0, length]], 0, 0, 0, { seg });
  });
}

// An open box of rounds, standing. Small and many, or big and few in a taller, banded one.
function ammoBox(kit, { w, h, d, wall, body, band, columns, rows, radius, length, rise, loose, tip }) {
  kit.box(body, w, 0.008, d, 0, 0.004, 0, { b: 0.002 });
  for (const s of [-1, 1]) {
    kit.box(body, w, h, wall, 0, h / 2, s * (d - wall) / 2, { b: 0.002 }).box(body, wall, h, d - wall, s * (w - wall) / 2, h / 2, 0, { b: 0.002 });
    kit.box(band, w + 0.002, h * 0.24, 0.002, 0, h * 0.5, s * (d / 2 + 0.0002), { b: 0.0005 }).box(band, 0.002, h * 0.24, d + 0.002, s * (w / 2 + 0.0002), h * 0.5, 0, { b: 0.0005 });
    kit.box(INK.steel, 0.006, h * 0.5, d * 0.36, s * (w / 2 + 0.003), h * 0.62, 0, { b: 0.002 });
  }
  kit.box(INK.dark, w - 2 * wall, 0.002, d - 2 * wall, 0, h + rise - length * 0.8, 0, { b: 0 });
  for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
    round(kit, radius, length, (i - (columns - 1) / 2) * ((w - 2 * wall) / columns), h + rise - length, (j - (rows - 1) / 2) * ((d - 2 * wall) / rows), [0, 0, 0], { seg: radius > 0.008 ? 10 : 6, tip, whole: false });
  }
  for (const [x, z, a] of loose) round(kit, radius, length, x, radius * 1.08, z, [QUARTER, 0, a], { tip });
}
const ammoLight = (kit) => ammoBox(kit, {
  w: 0.142, h: 0.056, d: 0.082, wall: 0.004, body: INK.shell, band: INK.bone, columns: 8, rows: 5, radius: 0.0058, length: 0.045, rise: 0.012,
  loose: [[0.03, 0.05, 0.9], [0.058, 0.057, -0.4]],
});
const ammoHeavy = (kit) => ammoBox(kit, {
  w: 0.168, h: 0.078, d: 0.092, wall: 0.005, body: ink(0x5e4c41, 0.5, 0.3), band: ink(0xc4452c, 0.55, 0.05, POLYMER), columns: 4, rows: 2, radius: 0.0138, length: 0.082, rise: 0.03,
  loose: [[-0.036, 0.062, 1.15]], tip: INK.steel,
});

// the lever and the ring that both grenades have on top
function fuze(kit, height, reach) {
  kit.turn(INK.steel, [[0.0125, height - 0.002], [0.0125, height + 0.008], [0.0095, height + 0.011], [0.0095, height + 0.02], [0, height + 0.02]], 0, 0, 0, { seg: 10 });
  kit.strap(INK.metal, [[-0.008, height + 0.021, 0], [0.01, height + 0.022, 0], [reach * 0.86, height + 0.01, 0], [reach + 0.003, height - 0.02, 0], [reach + 0.004, height - 0.062, 0]], 0.013, 0.0016, [0, 0, 1]);
  kit.ring(INK.metal, 0.0125, 0.0014, -0.004, height + 0.013, 0.0215, { r: [0.5, 0, 0], seg: 16, sides: 5 });
}

function flashbang(kit) {
  const body = ink(0xb9c0b2, 0.4, 0.45), cap = ink(0x20262a, 0.5, 0.4, POLYMER);
  kit.at(0, 0.027, 0, [0.25, 0.35, QUARTER], () => {
    kit.turn(body, [[0.0225, -0.045], [0.0225, 0.045]], 0, 0, 0, { seg: 18 });
    for (const y of [-0.05, 0.05]) kit.rod(cap, 0.027, 0.014, 0, y, 0, { seg: 6, facets: true, b: 0.003 });
    kit.turn(INK.amber, [[0.0228, 0.034], [0.0232, 0.0345], [0.0232, 0.041], [0.0228, 0.0415]], 0, 0, 0, { seg: 18 });
    // the ports it bursts through
    for (let row = 0; row < 3; row++) for (let i = 0; i < 8; i++) {
      kit.at(0, -0.029 + row * 0.0225, 0, [0, (i / 8) * Math.PI * 2, 0], () => kit.box(INK.dark, 0.0016, 0.0145, 0.0072, 0.0222, 0, 0, { b: 0 }));
    }
    fuze(kit, 0.057, 0.027);
  });
}

function frag(kit) {
  const iron = ink(0x4a5630, 0.55, 0.3), lime = ink(0xa8e63a, 0.5, 0.05, POLYMER);
  kit.at(0, 0.036, 0, [0.4, -0.5, QUARTER * 0.94], () => {
    kit.turn(INK.dark, [[0, -0.034], [0.018, -0.032], [0.0315, -0.016], [0.033, 0], [0.0315, 0.016], [0.018, 0.033], [0.0125, 0.036]], 0, 0, 0, { seg: 16 });
    // cast squares, smaller towards the poles
    for (const [row, radius, y, tilt] of [[0, 0.0205, -0.0255, -0.85], [1, 0.0318, -0.0095, -0.27], [2, 0.0318, 0.0095, 0.27], [3, 0.0205, 0.0255, 0.85]]) {
      const middle = row === 1 || row === 2;
      for (let i = 0; i < 8; i++) kit.at(0, 0, 0, [0, (i / 8) * Math.PI * 2, 0], () =>
        kit.box(iron, 0.0075, middle ? 0.0155 : 0.0135, middle ? 0.0205 : 0.0125, radius, y, 0, { b: 0.0026, r: [0, 0, tilt] }));
    }
    kit.turn(lime, [[0.0128, 0.029], [0.0152, 0.03], [0.0152, 0.037], [0.0128, 0.038]], 0, 0, 0, { seg: 14 });
    fuze(kit, 0.039, 0.034);
  });
}

// ---------------------------------------------------------------- vests

// Lying on their backs, folded shut: x across, z down the body (collar at -Z).
const outline = (w, h, neck) => {
  const s = w / 2;
  const right = [[s * 0.9, -h * 0.5], [s, -h * 0.45], [s, h * 0.06], [s * 0.86, h * 0.12], [s * 0.74, h * 0.22], [s * 0.7, h * 0.34], [s * 0.74, h * 0.47], [s * 0.7, h * 0.5], [neck, h * 0.5], [neck * 0.94, h * 0.41], [neck * 0.6, h * 0.345]];
  return [...right, ...right.map(([x, y]) => [-x, y]).reverse()];
};
const FLAT = [-QUARTER, 0, 0];

function panels(kit, cloth, edge, { w, h, neck, thick, gap }) {
  kit.slab(cloth, outline(w, h, neck), thick, 0, thick / 2, 0, { r: FLAT, b: 0.006 });
  kit.slab(edge, outline(w * 0.955, h * 0.965, neck * 1.06), gap, 0, thick + gap / 2, 0, { r: FLAT, b: 0 });
  kit.slab(cloth, outline(w, h, neck), thick, 0, thick * 1.5 + gap, 0.004, { r: FLAT, b: 0.006 });
  const top = thick * 2 + gap;
  // the shoulder straps run over the fold at the collar
  for (const s of [-1, 1]) kit.strap(edge, [[s * (w * 0.37 + neck) / 2, top + 0.002, -h * 0.28], [s * (w * 0.37 + neck) / 2, top + 0.004, -h * 0.47], [s * (w * 0.37 + neck) / 2, top * 0.62, -h * 0.53], [s * (w * 0.37 + neck) / 2, 0.006, -h * 0.485]], w * 0.12, 0.005, [1, 0, 0]);
  return top;
}

// soft, thin, plain
function vestLight(kit) {
  const top = panels(kit, CLOTH.sage, CLOTH.sageDark, { w: 0.34, h: 0.42, neck: 0.062, thick: 0.017, gap: 0.008 });
  for (let i = 0; i < 4; i++) kit.box(CLOTH.sageDark, 0.25, 0.0022, 0.013, 0, top + 0.0008, 0.03 + i * 0.034, { b: 0.0006 });
  kit.box(CLOTH.sageDark, 0.13, 0.002, 0.044, 0, top + 0.0008, -0.03, { b: 0.0006 }).box(INK.bone, 0.05, 0.002, 0.018, -0.03, top + 0.002, -0.03, { b: 0.0005 });
  for (const s of [-1, 1]) kit.box(CLOTH.sageDark, 0.05, 0.004, 0.09, s * 0.138, top + 0.001, 0.1, { b: 0.0015 }).box(INK.shellDark, 0.018, 0.006, 0.026, s * 0.112, top + 0.003, 0.1, { b: 0.0015 });
}

// a plate carrier: plate bag, three magazines, buckles
function vestTactical(kit) {
  const top = panels(kit, CLOTH.olive, CLOTH.oliveDark, { w: 0.36, h: 0.44, neck: 0.06, thick: 0.022, gap: 0.014 });
  kit.slab(CLOTH.olive, [[-0.125, -0.15], [0.125, -0.15], [0.125, 0.07], [0.085, 0.125], [-0.085, 0.125], [-0.125, 0.07]], 0.026, 0, top + 0.01, 0.03, { r: FLAT, b: 0.008 });
  for (let i = 0; i < 2; i++) kit.box(CLOTH.oliveDark, 0.2, 0.003, 0.014, 0, top + 0.0235, -0.025 + i * 0.026, { b: 0.0008 });
  for (let i = -1; i <= 1; i++) {
    kit.box(CLOTH.oliveDark, 0.07, 0.03, 0.1, i * 0.077, top + 0.034, 0.104, { b: 0.008 });
    kit.box(INK.shellDark, 0.05, 0.02, 0.03, i * 0.077, top + 0.034, 0.043, { b: 0.004 });
    kit.box(CLOTH.olive, 0.06, 0.004, 0.05, i * 0.077, top + 0.05, 0.075, { b: 0.0015 }).box(ink(0x7fe06a, 0.55, 0, POLYMER), 0.014, 0.004, 0.02, i * 0.077, top + 0.0525, 0.104, { b: 0.001 });
  }
  for (const s of [-1, 1]) {
    kit.box(INK.shellDark, 0.046, 0.013, 0.034, s * 0.097, top + 0.008, -0.138, { b: 0.003 }).box(INK.metal, 0.03, 0.004, 0.008, s * 0.097, top + 0.015, -0.138, { b: 0.001 });
    kit.box(CLOTH.oliveDark, 0.036, top + 0.012, 0.17, s * 0.176, (top + 0.012) / 2, 0.095, { b: 0.012 });
  }
}

// hard shell over a dark carrier: split chest plate, lames down the belly, shoulder caps, a collar
function vestHeavy(kit) {
  const shell = ink(0x7d95a5, 0.42, 0.3), shellDark = ink(0x4a5a67, 0.46, 0.3), trim = ink(0x57c8ff, 0.45, 0.05, POLYMER);
  const top = panels(kit, CLOTH.navy, INK.web, { w: 0.39, h: 0.46, neck: 0.066, thick: 0.028, gap: 0.018 });
  for (const s of [-1, 1]) {
    kit.slab(shell, [[0.004, -0.075], [0.15, -0.055], [0.156, 0.03], [0.112, 0.09], [0.052, 0.07], [0.004, 0.045]].map(([x, y]) => [x * s, y]), 0.034, 0, top + 0.014, -0.06, { r: [-QUARTER, s * -0.07, 0], b: 0.009 });
    kit.box(trim, 0.052, 0.004, 0.007, s * 0.092, top + 0.0345, -0.045, { r: [0, s * 0.18, s * -0.07], b: 0.001 });
    kit.box(shell, 0.092, 0.05, 0.095, s * 0.125, top * 0.6 + 0.014, -0.218, { b: 0.018, r: [0.35, 0, s * -0.12] }).box(shellDark, 0.066, 0.012, 0.05, s * 0.125, top + 0.018, -0.196, { b: 0.005, r: [0.35, 0, s * -0.12] });
    kit.box(shellDark, 0.052, top + 0.018, 0.2, s * 0.178, (top + 0.018) / 2, 0.092, { b: 0.014 }).box(shell, 0.03, 0.01, 0.15, s * 0.178, top + 0.019, 0.092, { b: 0.004 });
    for (let i = 0; i < 2; i++) kit.rod(INK.metal, 0.007, 0.005, s * 0.178, top + 0.026, 0.036 + i * 0.112, { seg: 6, facets: true });
  }
  for (let i = 0; i < 3; i++) kit.slab(i % 2 ? shellDark : shell, cut(0.286 - i * 0.022, 0.062, 0.016), 0.03, 0, top + 0.02 - i * 0.004, 0.056 + i * 0.054, { r: [-QUARTER - 0.12, 0, 0], b: 0.008 });
  kit.box(INK.metal, 0.05, 0.012, 0.03, 0, top + 0.034, 0.056, { b: 0.003 }).box(trim, 0.03, 0.004, 0.012, 0, top + 0.0405, 0.056, { b: 0.001 });
  kit.box(shellDark, 0.13, 0.036, 0.024, 0, top * 0.72, -0.176, { b: 0.009, r: [-0.4, 0, 0] });
}

// ---------------------------------------------------------------- the core of a Mini-Boss

// A cell of light in a cage. It has as many ribs of light around its foot as its title has beats.
function core(kit, beats) {
  const { metal, steel, shellDark, glow, dim } = INK;
  for (const s of [0, 1]) kit.at(0, s * 0.15, 0, [s * Math.PI, 0, 0], () => {
    kit.turn(shellDark, [[0, 0], [0.05, 0], [0.056, 0.006], [0.056, 0.016], [0.05, 0.022]], 0, 0, 0, { seg: 8, facets: true });
    kit.turn(metal, [[0.05, 0.022], [0.046, 0.03], [0.034, 0.034], [0, 0.034]], 0, 0, 0, { seg: 8, facets: true });
  });
  for (let i = 0; i < 4; i++) kit.at(0, 0, 0, [0, (i / 4) * Math.PI * 2 + Math.PI / 4, 0], () => kit.box(steel, 0.009, 0.108, 0.012, 0.0475, 0.075, 0, { b: 0.003 }));
  kit.turn({ ...glow, light: 0.5 }, [[0, 0.036], [0.026, 0.068]], 0, 0, 0, { seg: 6, facets: true });
  kit.turn({ ...glow, light: 0.7 }, [[0.026, 0.068], [0.026, 0.082]], 0, 0, 0, { seg: 6, facets: true });
  kit.turn(glow, [[0.026, 0.082], [0, 0.114]], 0, 0, 0, { seg: 6, facets: true });
  kit.ring(dim, 0.036, 0.0022, 0, 0.075, 0, { r: [QUARTER, 0, 0], seg: 24, sides: 5 });
  // on two sides, so that they can be counted from either
  for (const side of [QUARTER, -QUARTER]) for (let i = 0; i < beats; i++) {
    kit.at(0, 0.011, 0, [0, side + (i - (beats - 1) / 2) * 0.34, 0], () => kit.box(glow, 0.004, 0.011, 0.01, 0.0545, 0, 0, { b: 0.0008 }));
  }
}

const BUILD = {
  bandage, medkit, armor_kit: armorKit, ammo_light: ammoLight, ammo_heavy: ammoHeavy, flashbang, frag,
  vest_1: vestLight, vest_2: vestTactical, vest_3: vestHeavy,
};
// From this many on, a second one lies beside the first: [quantity, x, z, turn].
const PILE = {
  bandage: [2, -0.11, 0.02, 0.9], medkit: [2, 0.02, -0.21, 0.12], armor_kit: [2, 0.2, 0.03, 0.5], ammo_light: [60, 0.02, -0.105, 0.16], ammo_heavy: [16, 0.03, -0.125, -0.2],
  flashbang: [2, 0.03, 0.085, 0.8], frag: [2, 0.07, 0.07, -0.9],
};

function supplies(id, def, pile) {
  return shape(`${id}:${pile ? 2 : 1}`, () => {
    const kit = new Kit(), one = def.kind === "core" ? () => core(kit, def.beats) : BUILD[id] ? () => BUILD[id](kit) : () => kit.box(INK.shell, 0.2, 0.12, 0.14, 0, 0.06, 0, { b: 0.008 });
    one();
    if (pile) kit.at(PILE[id][1], 0, PILE[id][2], [0, PILE[id][3], 0], one);
    return kit.build(true);
  });
}

// ---------------------------------------------------------------- guns

// Each gun has a small twin for the ground, baked from its own model (scripts/bake-ground-guns.mjs):
// one mesh of 5-7k triangles and one set of textures, lying as it would settle, 250-450 KB. Until
// it has arrived the gun is its own outline (the one in the bag) cut out of a dark slab.
const guns = new Map(); // id -> promise of { geometry, material }, null when there is none to be had
let era = 0;

const groundUrl = (id) => new URL(`${import.meta.env?.BASE_URL || "./"}weapons/ground/${id}.glb`, document.baseURI).href;

const release = ({ geometry, material }) => {
  geometry.dispose();
  for (const map of new Set([material.map, material.normalMap, material.roughnessMap, material.metalnessMap])) map?.dispose();
  material.dispose();
};

function loadGun(id) {
  if (guns.has(id)) return guns.get(id);
  if (typeof document === "undefined") return Promise.resolve(null);
  const born = era, loading = loadBuffer(groundUrl(id))
    .then((bytes) => new GLTFLoader().parseAsync(bytes, ""))
    .then(({ scene }) => {
      const { geometry, material } = scene.getObjectByName(id);
      if (born !== era) { release({ geometry, material }); return null; }
      return { geometry, material };
    })
    .catch((error) => {
      if (guns.get(id) === loading) guns.delete(id); // the next one dropped asks again
      console.warn(`[drops] ${id}: ground model unavailable, using its outline (${error?.message})`);
      return null;
    });
  guns.set(id, loading);
  return loading;
}

/** Fetch ground models ahead of time, for example the guns that are in play. Never rejects. */
export const preloadGroundGuns = (ids) => Promise.all(ids.map(loadGun)).then(() => {});

function gunOutline(id) {
  return shape("gun:" + id, () => {
    const loops = (WEAPON_ICON_PATHS[id] || WEAPON_ICON_PATHS.m77).split("z").filter(Boolean)
      .map((loop) => loop.match(/-?[\d.]+/g).map(Number)).map((flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]));
    let left = Infinity, right = -Infinity, up = Infinity, down = -Infinity;
    for (const [x, y] of loops.flat()) { left = Math.min(left, x); right = Math.max(right, x); up = Math.min(up, y); down = Math.max(down, y); }
    const k = (ARSENAL.find((gun) => gun.id === id)?.length ?? 0.9) / (right - left);
    const solid = loops.map((loop) => loop.map(([x, y]) => [(x - (left + right) / 2) * k, ((up + down) / 2 - y) * k]));
    const areaOf = (loop) => Math.abs(ShapeUtils.area(loop.map(([x, y]) => ({ x, y }))));
    const inside = ([x, y], loop) => loop.reduce((odd, [ax, ay], i) => {
      const [bx, by] = loop[(i + 1) % loop.length];
      return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
    }, false);
    const kit = new Kit(), sorted = solid.sort((a, b) => areaOf(b) - areaOf(a)), outer = [];
    for (const loop of sorted) {
      const around = outer.find((piece) => inside(loop[0], piece.loop));
      if (around) around.holes.push(loop); else outer.push({ loop, holes: [] });
    }
    // the outline has its muzzle to the left and its top up: on the floor, muzzle to -Z
    kit.at(0, 0.02, 0, [0, -QUARTER, 0], () => {
      for (const { loop, holes } of outer) kit.slab(INK.shellDark, loop, 0.04, 0, 0, 0, { r: FLAT, b: 0, holes });
    });
    return kit.build(true);
  });
}

// ---------------------------------------------------------------- one thing on the ground

/**
 * `id` as it lies on the floor, life size. A gun has its muzzle to -Z; turn the group for variety.
 * `qty` only shows as a second one beside the first where there are several. `ready` settles when it
 * looks its best: true, or false if a gun has to stay an outline. It never rejects.
 */
export function createGroundItem(id, { qty = 1 } = {}) {
  const def = itemDef(id), group = new Group();
  group.name = `ground-${id}`;
  const gun = def?.kind === "weapon", glow = def?.kind === "core" ? paint(def.colour, 1.7) : paint();
  const mesh = new Mesh(gun ? gunOutline(id) : supplies(id, def || {}, qty >= (PILE[id]?.[0] ?? Infinity)), glow);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  let gone = false;
  const ready = !gun ? Promise.resolve(true) : loadGun(id).then((model) => {
    if (!model || gone) return false;
    mesh.geometry = model.geometry;
    mesh.material = model.material;
    return true;
  });
  return {
    group,
    ready,
    dispose() {
      gone = true;
      group.removeFromParent();
      group.clear();
    },
  };
}

/**
 * One of every material used here and every shape built, for the scene to hold (hidden will do) while
 * the renderer compiles it: then the first body to fall does not wait for a shader. Dispose it afterwards.
 */
export function createDropWarmup() {
  const group = new Group(), radio = createDeathRadio(), gun = createGroundItem("magnum");
  group.name = "drop-warmup";
  group.visible = false;
  radio.setGrade("epic");
  group.add(radio.group, gun.group);
  for (const id of Object.keys(BUILD)) supplies(id, itemDef(id), false);
  return {
    group,
    ready: gun.ready,
    dispose() {
      radio.dispose();
      gun.dispose();
      group.removeFromParent();
    },
  };
}

/** Free everything shared. What is still on stage must go too; the next one made builds it all anew. */
export function disposeDropModels() {
  era++;
  for (const geometry of shapes.values()) geometry.dispose();
  for (const material of paints.values()) material.dispose();
  for (const loading of guns.values()) loading.then((model) => model && release(model));
  beamMaterial?.dispose();
  beamMaterial = null;
  shapes.clear();
  paints.clear();
  guns.clear();
}
