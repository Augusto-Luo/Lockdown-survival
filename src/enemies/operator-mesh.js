// Procedural operator bodies and third-person weapons.
//
// Every operator is ONE rigid-skinned mesh: a faceted torso/helmet plus thin
// "line" limbs, each vertex bound to exactly one bone. Faction colour and glow
// are baked into vertex attributes so the whole squad shares a single material
// and each body costs one draw call (the old Tripo shells plus cloned view
// model rifles cost ~45 draw calls and ~70k triangles per enemy).
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  MeshStandardMaterial,
  Sphere,
  Vector3,
} from "../vendor/three-r180.js";

export const BONE_NAMES = [
  "root", "pelvis", "spine", "chest", "neck", "head",
  "upperArm.L", "forearm.L", "hand.L", "upperArm.R", "forearm.R", "hand.R",
  "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R",
];
const BONE = Object.fromEntries(BONE_NAMES.map((name, index) => [name, index]));

// Rest-pose joint centres shared by the skeleton, the mesh and the IK solver.
export const REST = Object.freeze({
  pelvis: [0, 0.88, 0],
  spine: [0, 1.13, 0],
  chest: [0, 1.4, 0],
  neck: [0, 1.56, 0],
  head: [0, 1.66, 0],
  shoulderY: 1.36,
  shoulderZ: 0.28,
  elbowY: 1.32,
  elbowZ: 0.56,
  wristY: 1.28,
  wristZ: 0.83,
  hipZ: 0.15,
  kneeY: 0.45,
  ankleY: 0.09,
});
export const UPPER_ARM = Math.hypot(REST.shoulderY - REST.elbowY, REST.elbowZ - REST.shoulderZ);
export const FOREARM = Math.hypot(REST.elbowY - REST.wristY, REST.wristZ - REST.elbowZ);
export const THIGH = REST.pelvis[1] - REST.kneeY;
export const SHIN = REST.kneeY - REST.ankleY;

const INK = 0x14181c;
const PLATE = 0x2a3138;
const LIMB = 0xdfe6dc;

// Silhouette + palette per enemy archetype. `glow` is the faction signal the
// player reads at range; `limb` is the emissive strength of the line limbs.
export const OPERATOR_STYLES = Object.freeze({
  scav: { accent: 0xff8a1f, plate: 0x30281f, chest: 0.92, limbR: 0.9, pack: 0, pauldron: 0, crest: 0 },
  raider: { accent: 0xff3b30, plate: PLATE, chest: 1, limbR: 1, pack: 1, pauldron: 0, crest: 0 },
  heavy: { accent: 0xffc21a, plate: 0x3a3f45, chest: 1.24, limbR: 1.35, pack: 1, pauldron: 1, crest: 0 },
  guard: { accent: 0xff2d78, plate: 0x241c2a, chest: 1.06, limbR: 1.05, pack: 1, pauldron: 1, crest: 0 },
  boss: { accent: 0xf4f7ff, plate: 0x3a1418, chest: 1.14, limbR: 1.15, pack: 1, pauldron: 1, crest: 1 },
  // Player-side operators (menu preview only).
  warden: { accent: 0xb4ff33, plate: 0x26302a, chest: 1.12, limbR: 1.1, pack: 1, pauldron: 1, crest: 0 },
  ghost: { accent: 0x5ce1ff, plate: 0x1c242c, chest: 0.94, limbR: 0.9, pack: 0, pauldron: 0, crest: 1 },
  quartermaster: { accent: 0xffb000, plate: 0x33291a, chest: 1.04, limbR: 1, pack: 2, pauldron: 0, crest: 0 },
});

const va = new Vector3();
const vb = new Vector3();
const vc = new Vector3();
const vn = new Vector3();
const tmpColor = new Color();

export class ShapeBuilder {
  constructor(skinned) {
    this.skinned = skinned;
    this.position = [];
    this.normal = [];
    this.color = [];
    this.glow = [];
    this.skinIndex = [];
    this.skinWeight = [];
  }

  // Flat-shaded triangle wound to face away from `center`.
  tri(a, b, c, center, bone, color, glow) {
    va.fromArray(a);
    vb.fromArray(b);
    vc.fromArray(c);
    vn.copy(vb).sub(va).cross(vc.sub(va));
    if (vn.lengthSq() < 1e-14) return;
    vn.normalize();
    const outward = (a[0] - center[0]) * vn.x + (a[1] - center[1]) * vn.y + (a[2] - center[2]) * vn.z;
    const order = outward >= 0 ? [a, b, c] : [a, c, b];
    if (outward < 0) vn.negate();
    tmpColor.setHex(color);
    for (const point of order) {
      this.position.push(point[0], point[1], point[2]);
      this.normal.push(vn.x, vn.y, vn.z);
      this.color.push(tmpColor.r, tmpColor.g, tmpColor.b);
      this.glow.push(glow);
      if (this.skinned) {
        this.skinIndex.push(bone, 0, 0, 0);
        this.skinWeight.push(1, 0, 0, 0);
      }
    }
  }

  quad(a, b, c, d, center, bone, color, glow) {
    this.tri(a, b, c, center, bone, color, glow);
    this.tri(a, c, d, center, bone, color, glow);
  }

  // Axis-aligned block; `top` scales the +Y face to taper plates and helmets.
  box(cx, cy, cz, sx, sy, sz, bone, color, glow = 0, top = [1, 1]) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const corner = (ix, iy, iz) => [
      cx + ix * hx * (iy > 0 ? top[0] : 1),
      cy + iy * hy,
      cz + iz * hz * (iy > 0 ? top[1] : 1),
    ];
    const p = [
      corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1),
      corner(-1, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(-1, 1, 1),
    ];
    const center = [cx, cy, cz];
    for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
      this.quad(p[a], p[b], p[c], p[d], center, bone, color, glow);
    }
  }

  // Thin limb segment: an n-gon prism between two joints.
  prism(from, to, r0, r1, sides, bone, color, glow = 0) {
    va.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
    vb.set(Math.abs(va.y) > 0.9 ? 1 : 0, Math.abs(va.y) > 0.9 ? 0 : 1, 0);
    const u = new Vector3().crossVectors(va, vb).normalize();
    const v = new Vector3().crossVectors(va, u).normalize();
    const ring = (point, radius) => Array.from({ length: sides }, (_, index) => {
      const angle = (index / sides) * Math.PI * 2;
      const c = Math.cos(angle) * radius, s = Math.sin(angle) * radius;
      return [point[0] + u.x * c + v.x * s, point[1] + u.y * c + v.y * s, point[2] + u.z * c + v.z * s];
    });
    const a = ring(from, r0), b = ring(to, r1);
    const center = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
    for (let index = 0; index < sides; index++) {
      const next = (index + 1) % sides;
      this.quad(a[index], a[next], b[next], b[index], center, bone, color, glow);
    }
    for (let index = 1; index < sides - 1; index++) {
      this.tri(a[0], a[index], a[index + 1], center, bone, color, glow);
      this.tri(b[0], b[index], b[index + 1], center, bone, color, glow);
    }
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(this.color), 3));
    geometry.setAttribute("glow", new BufferAttribute(new Float32Array(this.glow), 1));
    if (this.skinned) {
      geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(this.skinIndex), 4));
      geometry.setAttribute("skinWeight", new BufferAttribute(new Float32Array(this.skinWeight), 4));
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const bodyCache = new Map();

export function buildOperatorGeometry(styleId = "raider") {
  if (bodyCache.has(styleId)) return bodyCache.get(styleId);
  const style = OPERATOR_STYLES[styleId] || OPERATOR_STYLES.raider;
  const b = new ShapeBuilder(true);
  const k = style.chest;
  const r = style.limbR;
  const accent = style.accent;

  // Torso: hips, waist and a wedge chest plate that widens to the shoulders.
  b.box(0, 0.9, 0, 0.16, 0.16, 0.3 * k, BONE.pelvis, INK, 0, [0.9, 0.86]);
  b.box(0, 1.08, 0, 0.13, 0.2, 0.22 * k, BONE.spine, INK, 0, [1.08, 1.14]);
  b.box(0, 1.33, 0, 0.19 * k, 0.3, 0.3 * k, BONE.chest, style.plate, 0, [1.05, 1.36]);
  // Faction signal: a chest bar and a spine light the player can read at range.
  b.box(0.1 * k, 1.36, 0, 0.012, 0.035, 0.2 * k, BONE.chest, accent, 2.2);
  b.box(-0.1 * k, 1.3, 0, 0.012, 0.18, 0.035, BONE.chest, accent, 1.6);
  if (style.pack) {
    b.box(-0.15 * k, 1.3, 0, 0.1, 0.26 * style.pack, 0.2 * k, BONE.chest, INK, 0, [0.8, 0.86]);
  }
  // Helmet: two stacked frusta read as a faceted shell; the visor is the eye.
  b.prism(REST.neck, [0, 1.6, 0], 0.036, 0.034, 5, BONE.neck, INK);
  b.box(0.005, 1.66, 0, 0.19, 0.11, 0.17, BONE.head, style.plate, 0, [1.06, 1.08]);
  b.box(0.005, 1.765, 0, 0.2, 0.1, 0.184, BONE.head, style.plate, 0, [0.62, 0.66]);
  b.box(0.1, 1.7, 0, 0.014, 0.034, 0.13, BONE.head, accent, 3.2);
  if (style.crest) {
    b.box(-0.02, 1.86, 0, 0.16, 0.09, 0.016, BONE.head, accent, 1.8, [0.4, 1]);
  }

  for (const side of [1, -1]) {
    const arm = side > 0 ? "L" : "R"; // source labels: L sits at +Z
    const shoulder = [0, REST.shoulderY, side * REST.shoulderZ];
    const elbow = [0, REST.elbowY, side * REST.elbowZ];
    const wrist = [0, REST.wristY, side * REST.wristZ];
    const upper = BONE[`upperArm.${arm}`], fore = BONE[`forearm.${arm}`], hand = BONE[`hand.${arm}`];
    b.box(0, REST.shoulderY + 0.005, side * (REST.shoulderZ - 0.03), 0.1 * k, 0.085, 0.1,
      upper, style.pauldron ? style.plate : INK, 0, [0.8, 0.8]);
    if (style.pauldron) {
      b.box(0, REST.shoulderY + 0.055, side * (REST.shoulderZ + 0.02), 0.13 * k, 0.03, 0.13, upper, accent, 0.9, [0.85, 0.85]);
    }
    b.prism(shoulder, elbow, 0.027 * r, 0.023 * r, 4, upper, LIMB, 0.5);
    b.prism(elbow, wrist, 0.023 * r, 0.019 * r, 4, fore, LIMB, 0.5);
    b.box(elbow[0], elbow[1], elbow[2], 0.05 * r, 0.05 * r, 0.05 * r, fore, INK);
    b.box(wrist[0], wrist[1] - 0.005, wrist[2] + side * 0.03, 0.05, 0.065, 0.075, hand, INK);

    const hipZ = side * REST.hipZ;
    const hip = [0, REST.pelvis[1], hipZ];
    const knee = [0, REST.kneeY, hipZ];
    const ankle = [0, REST.ankleY, hipZ];
    const thigh = BONE[`thigh.${arm}`], shin = BONE[`shin.${arm}`], foot = BONE[`foot.${arm}`];
    b.prism(hip, knee, 0.034 * r, 0.028 * r, 4, thigh, LIMB, 0.5);
    b.prism(knee, ankle, 0.028 * r, 0.022 * r, 4, shin, LIMB, 0.5);
    b.box(0.005, REST.kneeY, hipZ, 0.07 * r, 0.075, 0.062 * r, shin, style.plate);
    b.box(0.045, 0.04, hipZ, 0.24, 0.08, 0.085, foot, INK, 0, [0.72, 0.9]);
  }

  const geometry = b.build();
  // Fixed culling volume: covers every pose including a body lying on the ground.
  geometry.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9);
  geometry.userData.style = styleId;
  bodyCache.set(styleId, geometry);
  return geometry;
}

// Third-person weapon silhouettes in view-model space: grip at the origin,
// muzzle down -Z. Anchors mirror the keys the grip solver reads from real assets.
const RIFLE_SPECS = Object.freeze({
  m77: { length: 0.98, body: 0.34, guard: 0.26, barrel: 0.2, barrelR: 0.011, stock: 0.17, mag: 0.15, pump: 0 },
  bully: { length: 0.62, body: 0.26, guard: 0.12, barrel: 0.09, barrelR: 0.013, stock: 0.1, mag: 0.19, pump: 0 },
  wstr: { length: 0.92, body: 0.3, guard: 0.22, barrel: 0.24, barrelR: 0.019, stock: 0.16, mag: 0, pump: 1 },
});
const rifleCache = new Map();

export function buildRifleGeometry(weaponId = "m77") {
  const id = RIFLE_SPECS[weaponId] ? weaponId : "m77";
  if (rifleCache.has(id)) return rifleCache.get(id);
  const spec = RIFLE_SPECS[id];
  const b = new ShapeBuilder(false);
  const metal = 0x20262c, dark = 0x101316, accent = 0xb4ff33;
  const y = 0.085;
  const bodyFront = -spec.body * 0.62;
  const guardFront = bodyFront - spec.guard;
  const muzzleZ = guardFront - spec.barrel;
  b.box(0, y, bodyFront / 2 + spec.body * 0.19, 0.05, 0.085, spec.body, 0, metal);
  b.box(0, y - 0.005, bodyFront - spec.guard / 2, 0.044, 0.06, spec.guard, 0, dark);
  b.prism([0, y + 0.005, guardFront], [0, y + 0.005, muzzleZ], spec.barrelR, spec.barrelR, 5, 0, metal);
  b.box(0, y - 0.012, spec.body * 0.38 + spec.stock / 2, 0.036, 0.075, spec.stock, 0, dark, 0, [1, 0.8]);
  b.box(0, -0.04, 0.012, 0.034, 0.11, 0.045, 0, dark);
  b.box(0, y + 0.058, bodyFront / 2 + 0.03, 0.018, 0.026, spec.body * 0.5, 0, accent, 1.2);
  if (spec.mag) b.box(0, y - 0.04 - spec.mag / 2, bodyFront + 0.07, 0.03, spec.mag, 0.058, 0, dark);
  if (spec.pump) b.box(0, y - 0.04, bodyFront - spec.guard * 0.55, 0.052, 0.045, spec.guard * 0.6, 0, metal);
  const geometry = b.build();
  geometry.userData.anchors = {
    muzzle: [0, y + 0.005, muzzleZ - 0.02],
    fore: [0, y - 0.03, bodyFront - spec.guard * 0.55],
    mag: [0, y - 0.1, bodyFront + 0.07],
    bolt: [0.03, y + 0.02, bodyFront / 2 + 0.06],
  };
  rifleCache.set(id, geometry);
  return geometry;
}

function injectGlow(shader) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vGlow;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;");
}

let sharedMaterial = null;

// One material for every operator body and weapon; skinning is a per-object
// program variant so skinned bodies and rigid rifles can share it.
export function operatorMaterial() {
  if (sharedMaterial) return sharedMaterial;
  sharedMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18, flatShading: false });
  sharedMaterial.name = "operator-flat";
  sharedMaterial.onBeforeCompile = injectGlow;
  sharedMaterial.customProgramCacheKey = () => "operator-flat-glow";
  return sharedMaterial;
}
