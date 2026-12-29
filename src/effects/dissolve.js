// How a body goes for good: it gives way for a moment, then comes apart into small hard blocks from
// where it was hit (or from the feet up), which fly off with the shot, drop, bounce, tumble to a
// stop, and shrink and fade out. Nothing is left on the ground.
//
// The blocks of every body are one instanced draw. A block is written once, when its body starts to
// come apart: where it starts, how it is thrown, how high its centre comes to rest, when it is gone.
// The vertex shader works out the rest from one clock, so a frame costs the CPU a few uniforms.
//
// The body itself is worn away by the same front the blocks are released by: it is drawn with a
// copy of its own material that drops whatever the front has passed, cell by cell, and every block
// lets go at the moment the cell it sits in is dropped. The shared materials are never touched.
//
// Who calls it: src/enemies/drone.js (the timing of a death) and src/enemies/enemies.js (the pool).
import {
  BoxGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  SkinnedMesh,
  Vector3,
} from "../vendor/three-r180.js";
import { createRandom } from "../core/random.js";
import { underMapLight } from "../render/map-light.js";

export const DISSOLVE = Object.freeze({
  // Seconds from `enemy:killed` to `enemy:dissolve`, when the first block lets go. One that is killed
  // hanging in the air falls first; the count starts when it lands.
  delay: 0.42,
  spread: 0.5, // seconds the front takes to cross the body
  length: 2.45, // seconds from the first block letting go to the last one gone
  life: [1.8, 2.45], // when a block is gone, counted from the same moment
  fade: 0.55, // the last of it, spent shrinking and fading
  body: 280, // blocks of a body
  gun: 28, // ...and of the gun in its hands
  bodies: 8, // at once; one more takes the place of the oldest
  size: [0.025, 0.06],
  far: 90, // metres (as seen without a scope) beyond which a body only wears away
});

const BLOCKS = DISSOLVE.body + DISSOLVE.gun;
const STRIDE = 20; // floats per block: five vec4, see SHARD_VERTEX
const GRAVITY = 9.8, BOUNCE = 0.34, GRIP = 0.5, SLIDE = 0.16;
const CELL = 0.047; // metres of the bind pose that wear away as one piece
const JITTER = 0.17; // metres by which neighbouring cells are out of step with the front
const QUARTER = Math.PI / 2;
const HAND = new Vector3(0, 1.28, 0.83); // the firing hand in the bind pose (rig.js REST.wrist)

// ---------------------------------------------------------------- the front

// The same number for the same cell here and in the shader: a block leaves with the cell it is in.
function cellNoise(x, y, z) {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) & 1023) / 1023;
}

// Metres the front has to travel from `origin` to reach a point of the bind pose.
export function frontDistance(x, y, z, origin) {
  const i = Math.floor(x / CELL), j = Math.floor(y / CELL), k = Math.floor(z / CELL);
  return Math.hypot((i + 0.5) * CELL - origin.x, (j + 0.5) * CELL - origin.y, (k + 0.5) * CELL - origin.z) +
    (cellNoise(i, j, k) - 0.5) * JITTER;
}

const CELL_FRONT = `
varying vec3 vRest;
uniform vec3 uOrigin;
uniform float uFront;
uniform vec3 uRim;
float frontDistance(vec3 rest) {
  vec3 cell = floor(rest / ${CELL});
  ivec3 c = ivec3(cell);
  uint h = uint(c.x * 73856093) ^ uint(c.y * 19349663) ^ uint(c.z * 83492791);
  h = (h ^ (h >> 13u)) * 1274126177u;
  float noise = float((h ^ (h >> 16u)) & 1023u) / 1023.;
  return length((cell + .5) * ${CELL} - uOrigin) + (noise - .5) * ${JITTER};
}`;

// A body's own material, worn away behind the front. One program per kind of body, shared by every
// copy (the cache key) and compiled with the scene (warm below).
function wornMaterial(base) {
  const material = base.clone();
  const uniforms = { uOrigin: { value: new Vector3() }, uFront: { value: 0 }, uRim: { value: new Color() } };
  material.name = `${base.name || "body"}-dissolve`;
  material.side = DoubleSide; // the far side shows through the gaps
  material.userData = { uniforms };
  material.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
      // just under the skin: a flat plate that lies on a cell boundary would flicker between two
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position - normal * .004;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${CELL_FRONT}`)
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nfloat ahead = frontDistance(vRest) - uFront;\nif (ahead < 0.) discard;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb *= .2;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nif (gl_FrontFacing) totalEmissiveRadiance += uRim * (1. - smoothstep(0., .06, ahead));");
  };
  material.customProgramCacheKey = () => `${base.customProgramCacheKey()}|dissolve`;
  return material;
}

// ---------------------------------------------------------------- the blocks

const SHARD_VERTEX = `
attribute vec4 aFrom;  // where it starts, when it lets go
attribute vec4 aFling; // its velocity, the height its centre rests at
attribute vec4 aShape; // its size, the way the body faced
attribute vec4 aTint;  // its colour, how much of that it gives off by itself
attribute vec4 aRoll;  // tumble (whole quarter turns: it lands on a face), turn, tilt, when it is gone
uniform float uClock;
varying vec4 vTint;
varying float vFade;
vec3 shardAt, shardSize;
mat3 shardTurn;
void throwShard() {
  float age = uClock - aFrom.w, t = max(age, 0.), left = aRoll.w - uClock;
  float rest = aFling.w, top = max(aFrom.y, rest), up = aFling.y;
  // down, and two bounces, each ${BOUNCE} as hard as the one before
  float hit = sqrt(up * up + 2. * ${GRAVITY} * (top - rest));
  float t1 = (up + hit) / ${GRAVITY}, t2 = 2. * ${BOUNCE} * hit / ${GRAVITY}, t3 = ${BOUNCE} * t2;
  float u = t - t1, w = u - t2;
  float y = u < 0. ? top + (up - .5 * ${GRAVITY} * t) * t :
    w < 0. ? rest + (${BOUNCE} * hit - .5 * ${GRAVITY} * u) * u :
    rest + max(0., (${BOUNCE * BOUNCE} * hit - .5 * ${GRAVITY} * w) * w) * step(w, t3);
  // along the ground: slower after every touch, then it slides to a stop
  float far = t1 + ${GRIP} * t2 + ${GRIP ** 2} * t3 + ${GRIP ** 3 * SLIDE};
  float run = min(t, t1) + ${GRIP} * clamp(u, 0., t2) + ${GRIP ** 2} * clamp(w, 0., t3) +
    ${GRIP ** 3 * SLIDE} * (1. - exp(-max(w - t3, 0.) / ${SLIDE.toFixed(3)}));
  float done = run / far;
  vFade = smoothstep(0., ${DISSOLVE.fade}, left);
  float size = age < 0. || left <= 0. ? 0. : mix(.35, 1., vFade);
  shardSize = aShape.xyz * size;
  shardAt = vec3(aFrom.x + aFling.x * run, y - (1. - size) * .5 * aShape.y, aFrom.z + aFling.z * run);
  float a = aShape.w + aRoll.y * smoothstep(0., .45, done), b = aRoll.x * done, c = aRoll.z * 4. * done * (1. - done);
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b), cc = cos(c), sc = sin(c);
  shardTurn = mat3(ca, 0., -sa, 0., 1., 0., sa, 0., ca) * mat3(1., 0., 0., 0., cb, sb, 0., -sb, cb) * mat3(cc, sc, 0., -sc, cc, 0., 0., 0., 1.);
  // its own light goes out on the way down; what a body keeps of its colour in the dark stays
  float own = min(aTint.w, .14);
  vTint = vec4(aTint.rgb, own + (aTint.w - own) * (1. - .9 * smoothstep(.25, 1.5, age)) + .3 * exp(-9. * t));
}`;

function shardMaterial(clock) {
  const material = new MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, transparent: true });
  material.name = "fx_dissolve";
  material.onBeforeCompile = (shader, renderer) => {
    underMapLight(shader, renderer);
    shader.uniforms.uClock = clock;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${SHARD_VERTEX}`)
      .replace("#include <beginnormal_vertex>", "throwShard();\nvec3 objectNormal = shardTurn * normal;")
      .replace("#include <begin_vertex>", "vec3 transformed = shardAt + shardTurn * (position * shardSize);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vTint;\nvarying float vFade;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor *= vec4(vTint.rgb, vFade);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vTint.rgb * vTint.a;");
  };
  material.customProgramCacheKey = () => "fx-dissolve";
  return material;
}

// ---------------------------------------------------------------- where the blocks sit on a body

// Averages a colour map down to a grid the CPU can read; null without a canvas or an image.
function readMap(map) {
  const image = map?.image;
  if (!image?.width || typeof document === "undefined") return null;
  const size = 256, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.drawImage(image, 0, 0, size, size);
  return { size, flip: map.flipY, data: pen.getImageData(0, 0, size, size).data };
}

const corner = [new Vector3(), new Vector3(), new Vector3()];
const edge = new Vector3(), normal = new Vector3(), point = new Vector3();
const shade = new Color(), base = new Color();

// `count` points spread evenly over a surface, with the colour found there. `lit` of them are taken
// from what glows. A point keeps the skin weights of the vertex next to it: skinning is linear, so
// it moves with the body as if it were a vertex itself.
function scatter(geometry, material, count, lit = 0) {
  const position = geometry.attributes.position, index = geometry.index;
  const corners = index ? index.count : position?.count || 0;
  if (!corners) return null;
  const { color, glow, uv } = geometry.attributes;
  const map = readMap(material.map), rng = createRandom(4177);
  const read = (triangle) => {
    for (let c = 0; c < 3; c++) {
      const at = triangle + c;
      corner[c].fromBufferAttribute(position, index ? index.getX(at) : at);
    }
    normal.subVectors(corner[1], corner[0]).cross(edge.subVectors(corner[2], corner[0]));
    return normal.length() / 2;
  };
  let area = 0;
  for (let i = 0; i + 2 < corners; i += 3) area += read(i);
  if (!(area > 0)) return null;
  // candidates by area, a dozen for every point wanted, then the ones furthest from each other
  const most = count * 12, spots = new Float32Array(most * 3), owner = new Uint32Array(most);
  const tints = new Float32Array(most * 4);
  let found = 0, passed = 0;
  for (let i = 0; i + 2 < corners && found < most; i += 3) {
    const size = read(i);
    passed += size;
    while (found < most && passed / area > (found + 0.5) / most) {
      let a = rng(), b = rng();
      if (a + b > 1) [a, b] = [1 - a, 1 - b];
      const vertex = index ? index.getX(i) : i;
      point.copy(corner[0]).multiplyScalar(1 - a - b).addScaledVector(corner[1], a).addScaledVector(corner[2], b);
      point.addScaledVector(normal, -0.01 / (size * 2 || 1)); // set into the surface
      point.toArray(spots, found * 3);
      owner[found] = vertex;
      shade.copy(base.copy(material.color || shade.set(0x4a5058)));
      if (color) shade.setRGB(base.r * color.getX(vertex), base.g * color.getY(vertex), base.b * color.getZ(vertex));
      else if (map && uv) {
        const u = uv.getX(vertex), v = map.flip ? 1 - uv.getY(vertex) : uv.getY(vertex);
        const wrap = (x) => Math.min(map.size - 1, Math.floor((x - Math.floor(x)) * map.size));
        const texel = (wrap(v) * map.size + wrap(u)) * 4;
        shade.setRGB(map.data[texel] / 255, map.data[texel + 1] / 255, map.data[texel + 2] / 255, SRGBColorSpace).multiply(base);
      }
      shade.toArray(tints, found * 4);
      tints[found * 4 + 3] = glow ? glow.getX(vertex) : 0;
      found++;
    }
  }
  const chosen = [], gap = new Float32Array(found).fill(Infinity);
  const take = (id) => {
    chosen.push(id);
    for (let i = 0; i < found; i++) {
      const d = (spots[i * 3] - spots[id * 3]) ** 2 + (spots[i * 3 + 1] - spots[id * 3 + 1]) ** 2 + (spots[i * 3 + 2] - spots[id * 3 + 2]) ** 2;
      if (d < gap[i]) gap[i] = d;
    }
  };
  const furthest = (only) => {
    let best = -1, reach = 1e-8;
    for (let i = 0; i < found; i++) if (gap[i] > reach && (!only || tints[i * 4 + 3] > 0.5)) { best = i; reach = gap[i]; }
    return best;
  };
  for (const [only, until] of [[true, lit], [false, count]]) {
    while (chosen.length < until) {
      const next = furthest(only);
      if (next < 0) break;
      take(next);
    }
  }
  const points = new Float32Array(chosen.length * 3), tint = new Float32Array(chosen.length * 4), vertex = new Uint32Array(chosen.length);
  chosen.forEach((id, i) => {
    points.set(spots.subarray(id * 3, id * 3 + 3), i * 3);
    tint.set(tints.subarray(id * 4, id * 4 + 4), i * 4);
    vertex[i] = owner[id];
  });
  return { count: chosen.length, points, tint, vertex };
}

// Found once per geometry and kept: every level of detail of a suit shares its position attribute.
const bodies = new WeakMap(), guns = new WeakMap();

function bodySpots(skin) {
  const key = skin.geometry?.attributes.position;
  if (!key) return null;
  if (!bodies.has(key)) bodies.set(key, scatter(skin.geometry, skin.material, DISSOLVE.body, 24));
  return bodies.get(key);
}

const inverse = new Matrix4(), local = new Matrix4();
// A gun is one or several rigid meshes; the points are in the frame of the group that is held.
function gunSpots(rifle) {
  if (guns.has(rifle)) return guns.get(rifle);
  let best = null;
  rifle.traverse((part) => {
    if (!part.isMesh || part.name === "human-muzzle-flash") return;
    const count = part.geometry.index?.count || part.geometry.attributes.position?.count || 0;
    if (!best || count > best.count) best = { part, count };
  });
  let spots = null;
  if (best) {
    const { part } = best, material = Array.isArray(part.material) ? part.material[0] : part.material;
    // (the same few guns over and over: found once per geometry, placed once per gun)
    const key = part.geometry.attributes.position;
    if (!bodies.has(key)) bodies.set(key, scatter(part.geometry, material, DISSOLVE.gun));
    const found = bodies.get(key);
    if (found) {
      rifle.updateWorldMatrix(true, true);
      local.multiplyMatrices(inverse.copy(rifle.matrixWorld).invert(), part.matrixWorld);
      const points = new Float32Array(found.points.length);
      for (let i = 0; i < found.count; i++) point.fromArray(found.points, i * 3).applyMatrix4(local).toArray(points, i * 3);
      spots = { ...found, points };
    }
  }
  guns.set(rifle, spots);
  return spots;
}

// ---------------------------------------------------------------- the ground they land on

const SIDES = 8;
const wall = new Float32Array(SIDES), floors = new Float32Array(SIDES), ray = new Vector3(), from = new Vector3();

// What is around the body, once for all its blocks: how far a wall is each way, and how high the
// ground lies there.
function survey(physics, x, y, z) {
  const ground = (px, pz) => {
    const height = physics?.groundHeight?.(px, pz, y + 0.6);
    return Number.isFinite(height) && height > y - 12 ? height : y;
  };
  for (let side = 0; side < SIDES; side++) {
    const angle = (side / SIDES) * Math.PI * 2;
    ray.set(Math.sin(angle), 0, Math.cos(angle));
    from.set(x, y + 0.45, z);
    wall[side] = physics?.raycast?.(from, ray, 3)?.dist ?? 3;
    const out = Math.min(0.9, Math.max(0, wall[side] - 0.1));
    floors[side] = ground(x + ray.x * out, z + ray.z * out);
  }
  return ground(x, z);
}
const sideOf = (x, z) => (Math.round((Math.atan2(x, z) / (Math.PI * 2)) * SIDES) + SIDES) % SIDES;

// ----------------------------------------------------------------

const world = new Vector3(), middle = new Vector3(), away = new Vector3(), scale = new Vector3();
const reachOf = new Float32Array(DISSOLVE.body), places = new Float32Array(DISSOLVE.body * 3);
const theme = new Color();
const RESET = 600; // seconds of clock after which it goes back to zero: a float has only so many digits

export function createDissolve(context, parent) {
  const rng = createRandom(9241); // its own dice: a page that draws a death must not move the match's
  const between = (low, high) => low + (high - low) * rng();
  const clock = { value: 0 };
  const data = new InstancedInterleavedBuffer(new Float32Array(DISSOLVE.bodies * BLOCKS * STRIDE), STRIDE, 1);
  data.setUsage(DynamicDrawUsage);
  const box = new BoxGeometry(1, 1, 1), geometry = new InstancedBufferGeometry();
  geometry.setIndex(box.index);
  geometry.setAttribute("position", box.attributes.position);
  geometry.setAttribute("normal", box.attributes.normal);
  ["aFrom", "aFling", "aShape", "aTint", "aRoll"].forEach((name, i) =>
    geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4)));
  const material = shardMaterial(clock);
  const mesh = new Mesh(geometry, material);
  mesh.name = "fx_dissolve";
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);

  // One for each body that is coming apart: `human` until the front has crossed it, its blocks
  // until `until`.
  const slots = Array.from({ length: DISSOLVE.bodies }, () => ({ human: null, worn: null, look: null, at: 0, until: 0, reach: 1, gun: null, gunAt: 0 }));
  const live = () => slots.some((slot) => slot.human || slot.until > clock.value);

  // Drawn once with nothing to show, so that the first death does not wait for the driver either.
  // By the player's camera: the driver builds a pipeline for each kind of target, and the reflection
  // probe, which comes first, is another kind.
  const unseen = new Set([mesh]);
  function seen(_renderer, _scene, camera) {
    if (camera !== context.camera) return;
    this.onAfterRender = Mesh.prototype.onAfterRender;
    unseen.delete(this);
    if (this !== mesh) parent.remove(this);
    else if (!live()) this.visible = false;
  }
  mesh.onAfterRender = seen;
  geometry.instanceCount = 1;

  function show() {
    let last = 0;
    slots.forEach((slot, i) => { if (slot.until > clock.value) last = i + 1; });
    geometry.instanceCount = Math.max(1, last * BLOCKS);
    mesh.visible = last > 0 || unseen.has(mesh);
  }

  const spare = new Map(); // a body's material -> the worn copies of it that nobody is using
  function wear(look) {
    if (!spare.has(look)) spare.set(look, []);
    return spare.get(look).pop() || wornMaterial(look);
  }

  // The blocks go on without the body: the front has crossed it, or the pool wants it back.
  // (human-shells.js resetHumanMotion gives it its own look again when it is next used.)
  function release(slot) {
    if (slot.human) {
      slot.human.skin.visible = false;
      slot.gun.visible = false;
      spare.get(slot.look).push(slot.worn);
    }
    slot.human = slot.worn = slot.look = slot.gun = null;
  }

  // Which point of its bind pose a shot landed on: the nearest of the points its blocks sit at.
  // The soles when it was no shot, or one from nowhere near: it then goes from the feet up.
  function locate(human, at, out) {
    out.set(0, 0, 0);
    const spots = at && bodySpots(human.skin);
    if (!spots) return out;
    let best = 0.6 ** 2;
    for (let i = 0; i < spots.count; i++) {
      human.skin.applyBoneTransform(spots.vertex[i], world.fromArray(spots.points, i * 3));
      const d = world.applyMatrix4(human.skin.matrixWorld).distanceToSquared(at);
      if (d >= best) continue;
      best = d;
      out.fromArray(spots.points, i * 3);
    }
    return out;
  }

  // One block: from (x, y, z), let go at `at`, with `force` of the shot's push.
  function fling(offset, x, y, z, at, dir, force, under, yaw, size, until) {
    away.set(x - middle.x, (y - middle.y) * 0.4, z - middle.z);
    away.multiplyScalar(1 / Math.max(0.12, away.length()));
    const loose = between(0.3, 1.05), carried = dir ? 2.5 * force * between(0.55, 1.3) : 0;
    let vx = away.x * loose + between(-0.3, 0.3) + (dir ? dir.x * carried : 0);
    let vz = away.z * loose + between(-0.3, 0.3) + (dir ? dir.z * carried : 0);
    const vy = between(0.1, 1.5) + away.y * 0.5 + (dir ? Math.max(-0.3, dir.y) * carried * 0.4 : 0);
    // How far that would take it (throwShard), held to what is in the way.
    const hit = Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, y - under));
    const far = (vy + hit) / GRAVITY + ((GRIP * 2 * BOUNCE * hit) / GRAVITY) * (1 + GRIP * BOUNCE) + GRIP ** 3 * SLIDE;
    const ex = x + vx * far - middle.x, ez = z + vz * far - middle.z, out = Math.hypot(ex, ez), side = sideOf(ex, ez);
    const room = Math.max(0, wall[side] - 0.08), start = Math.hypot(x - middle.x, z - middle.z);
    if (out > room) {
      const keep = Math.max(0, Math.min(1, (room - start) / Math.max(1e-3, out - start)));
      vx *= keep;
      vz *= keep;
    }
    const ground = out > 0.5 ? floors[side] : under;
    const sx = size * between(0.65, 1), sy = size * between(0.65, 1), sz = size * between(0.75, 1);
    // It rolls the way it travels, whole quarter turns of it: it stops lying on a face.
    const speed = Math.hypot(vx, vz), turns = Math.max(1, Math.round(between(1, 2) + speed * 1.6));
    const twist = speed > 0.05 ? Math.atan2(vx, vz) - yaw : between(-3, 3);
    const to = data.array;
    to[offset] = x;
    to[offset + 1] = y;
    to[offset + 2] = z;
    to[offset + 3] = at;
    to[offset + 4] = vx;
    to[offset + 5] = vy;
    to[offset + 6] = vz;
    to[offset + 7] = ground + (turns % 2 ? sz : sy) / 2;
    to[offset + 8] = sx;
    to[offset + 9] = sy;
    to[offset + 10] = sz;
    to[offset + 11] = yaw;
    to[offset + 16] = turns * QUARTER;
    to[offset + 17] = Math.atan2(Math.sin(twist), Math.cos(twist));
    to[offset + 18] = between(-1.2, 1.2);
    to[offset + 19] = until;
  }
  function paint(offset, r, g, b, glow) {
    data.array[offset + 12] = r;
    data.array[offset + 13] = g;
    data.array[offset + 14] = b;
    data.array[offset + 15] = glow;
  }

  // As far off as it looks: a scope brings it closer.
  function near(at) {
    const camera = context.camera;
    if (!camera?.position) return true;
    const zoom = (camera.projectionMatrix?.elements[5] || 1.327) / 1.327;
    return camera.position.distanceTo(at) < DISSOLVE.far * Math.max(1, zoom);
  }

  // Take `human` apart as it stands (its world matrices up to date, and nothing moves it from here
  // on). origin: a point of its bind pose (locate); dir: the way the shot went, or null; yaw: the
  // way it faces; y: the ground under it; colour: of its lamps, or its squad.
  // Returns whether there are blocks to see: too far off it only wears away, and a body whose suit
  // has not arrived has nothing to take apart.
  function start(human, { origin, dir = null, yaw = 0, y = 0, colour = 0xffffff }) {
    const { skin, rifle } = human, spots = bodySpots(skin);
    if (!spots) return false;
    let slot = null;
    for (const candidate of slots) {
      if (!candidate.human && candidate.until <= clock.value) {
        slot = candidate;
        break;
      }
      if (!slot || candidate.at < slot.at) slot = candidate;
    }
    release(slot);
    const now = clock.value;
    let reach = 0.1;
    middle.set(0, 0, 0);
    for (let i = 0; i < spots.count; i++) {
      world.fromArray(spots.points, i * 3);
      reach = Math.max(reach, (reachOf[i] = Math.max(0, frontDistance(world.x, world.y, world.z, origin))));
      skin.applyBoneTransform(spots.vertex[i], world);
      middle.add(world.applyMatrix4(skin.matrixWorld));
      world.toArray(places, i * 3);
    }
    middle.multiplyScalar(1 / spots.count);

    theme.set(colour);
    const look = skin.material, worn = wear(look), { uOrigin, uFront, uRim } = worn.userData.uniforms;
    uOrigin.value.copy(origin);
    uFront.value = 0;
    uRim.value.copy(theme).multiplyScalar(0.35);
    skin.material = worn;
    // the gun goes all at once, when the front is at the hand that holds it
    const gunAt = Math.max(0, Math.min(1, frontDistance(HAND.x, HAND.y, HAND.z, origin) / reach)) * DISSOLVE.spread;
    const seen = near(middle);
    Object.assign(slot, { human, worn, look, reach, gunAt, gun: rifle, at: now, until: seen ? now + DISSOLVE.length : now });
    if (!seen) return false;

    const first = slots.indexOf(slot) * BLOCKS * STRIDE, lamps = Boolean(skin.geometry.attributes.glow);
    const under = survey(context.physics, middle.x, y, middle.z);
    const big = scale.setFromMatrixScale(skin.matrixWorld).y, [least, most] = DISSOLVE.size;
    const own = lamps ? 0.13 : 0; // operator-mesh.js BODY_FILL, as it averages out over a body
    data.array.fill(0, first, first + BLOCKS * STRIDE);
    for (let i = 0; i < spots.count; i++) {
      const at = i * 3, ink = i * 4, offset = first + i * STRIDE, lit = spots.tint[ink + 3];
      const marked = !lamps && i % 12 === 5; // a suit has no lamps: some of it goes in its squad's colour
      const size = (least + (most - least) * rng() ** 0.85) * big * (lit > 0.5 || marked ? 0.8 : 1);
      // the shot carries what it hit, less the further off it is
      const force = 0.35 + 0.9 * Math.exp(-((reachOf[i] / 0.5) ** 2));
      fling(offset, places[at], places[at + 1], places[at + 2], now + (reachOf[i] / reach) * DISSOLVE.spread,
        dir, force, under, yaw, size, now + between(...DISSOLVE.life));
      if (marked) paint(offset, theme.r, theme.g, theme.b, 1);
      else paint(offset, spots.tint[ink], spots.tint[ink + 1], spots.tint[ink + 2], own + Math.min(1.5, lit));
    }
    const held = rifle && gunSpots(rifle);
    for (let i = 0; i < (held?.count || 0); i++) {
      const ink = i * 4, offset = first + (DISSOLVE.body + i) * STRIDE;
      world.fromArray(held.points, i * 3).applyMatrix4(rifle.matrixWorld);
      fling(offset, world.x, world.y, world.z, now + gunAt, dir, 0.3, under, yaw, between(0.028, 0.05) * big, now + between(...DISSOLVE.life));
      paint(offset, held.tint[ink], held.tint[ink + 1], held.tint[ink + 2], own);
    }
    data.addUpdateRange(first, BLOCKS * STRIDE);
    data.needsUpdate = true;
    show();
    return true;
  }

  function update(dt) {
    if (!live()) {
      if (mesh.visible) show();
      if (clock.value < RESET) return;
      clock.value = 0;
      for (const slot of slots) slot.at = slot.until = 0;
      data.array.fill(0);
      data.clearUpdateRanges();
      data.needsUpdate = true;
      return;
    }
    clock.value += dt;
    for (const slot of slots) {
      if (!slot.human) continue;
      const t = clock.value - slot.at;
      slot.worn.userData.uniforms.uFront.value = (slot.reach * t) / DISSOLVE.spread;
      if (t >= slot.gunAt) slot.gun.visible = false;
      if (t >= DISSOLVE.spread * 0.5) slot.human.skin.castShadow = false;
      if (t >= DISSOLVE.spread) release(slot);
    }
    show();
  }

  // The pool takes the body back early: what is in the air already stays there.
  function detach(human) {
    for (const slot of slots) if (slot.human === human) release(slot);
  }

  function clear() {
    clock.value += DISSOLVE.length; // past the end of every block there is
    for (const slot of slots) {
      release(slot);
      slot.at = slot.until = 0;
    }
    show();
  }

  // Everything a first death would otherwise wait for: where the blocks of each look sit, and a copy
  // of its material for the scene's compilation (render.onLevelReady) and its first frame to find.
  // looks: [{ geometry, material }]; human: any body, for its skeleton.
  function warm(looks, human) {
    for (const { geometry: shape, material: look } of looks) {
      const skin = new SkinnedMesh(shape, look);
      bodySpots(skin);
      if (spare.has(look)) continue;
      const worn = wear(look);
      spare.get(look).push(worn);
      worn.userData.uniforms.uFront.value = 1e6; // all of it behind the front
      skin.name = "fx_dissolve_warm";
      skin.material = worn;
      skin.bind(human.skeleton, human.skin.bindMatrix);
      skin.frustumCulled = false;
      skin.onAfterRender = seen;
      unseen.add(skin);
      parent.add(skin);
    }
    if (human.rifle) gunSpots(human.rifle);
  }

  function dispose() {
    clear();
    for (const skin of unseen) parent.remove(skin);
    parent.remove(mesh);
    geometry.dispose();
    material.dispose();
    for (const copies of spare.values()) for (const copy of copies) copy.dispose();
    spare.clear();
  }

  return { locate, start, update, detach, clear, warm, dispose, mesh, slots, get clock() { return clock.value; } };
}
