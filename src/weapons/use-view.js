// Using a supply as the player sees it: the gun drops (weapon.js lowers it while the hands are
// busy), the free hand comes up with the thing, and the player's own chest is there to use it on.
// Armour: a charger is switched on, pressed against the vest, and plates close over it cell by cell
// outwards from where it touches while its lamps run down. Medicine: the cap is flicked off an
// injector, it goes into the torso, and the thumb pushes the plunger home.
// The pose is a plain function of how far the use has got, so it can be tested without a scene.
import {
  AdditiveBlending, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3,
} from "../vendor/three-r180.js";
import { zc } from "../core/config.js";
import { damp } from "../core/math.js";
import { SURFACE, ShapeBuilder, mix, paintSurface, placement, shade } from "../enemies/bodies/shape-builder.js";
import { operatorMaterial } from "../enemies/operator-mesh.js";
import { faceHand, fitGrip, reachThumb, surfacePoints } from "./hand-pose.js";
import { aimLineArm, armKit, createLineArm, dressLineArm } from "./linearms.js";

const unit = (u) => Math.max(0, Math.min(1, u));
const ease = (u) => { u = unit(u); return u * u * (3 - 2 * u); };
const span = (p, a, b) => unit((p - a) / (b - a));
// Up at `on`, down again at `off`, each over `soft`.
const pulse = (p, on, off, soft) => ease(span(p, on, on + soft)) * (1 - ease(span(p, off - soft, off)));

// Down the front of the vest, as its wearer sees it, in camera space (x right, y up, -z ahead).
// u: -1 left … 1 right. v: 0 the collar … 1 the belly.
export function chestPoint(u, v, out = []) {
  out[0] = u * (0.25 - 0.02 * v);
  out[1] = -0.112 - 0.022 * v - 0.075 * u * u - 0.05 * v * v;
  out[2] = -0.18 - 0.29 * v + 0.05 * u * u;
  return out;
}
const DOCK = chestPoint(-0.1, 0.5), PORT = chestPoint(0.14, 0.56);
// Which way the hand faces: `point` along the fingers, `back` the back of the hand.
const facing = {
  show: { point: [0.86, 0.28, -0.42], back: [-0.42, 0.1, -0.9] },   // held up to be looked at
  press: { point: [0.92, -0.08, -0.25], back: [0.05, 0.88, -0.46] }, // the palm down on the vest
  ready: { point: [0.95, 0.1, -0.28], back: [-0.2, -0.24, -0.95] },  // the needle down and in
  stab: { point: [0.95, 0.02, -0.3], back: [-0.27, -0.36, -0.88] },
};
for (const way of Object.values(facing)) way.turn = faceHand(way.point, way.back);
const REST = [-0.34, -0.6, -0.3];
const over = (at, x, y, z) => [at[0] + x, at[1] + y, at[2] + z];

// A key: [phase, where the working end is, facing]. The working end is the charger's contacts or the
// needle's point, so what touches the vest is what should, however the hand has hold of it.
const KEYS = {
  charger: [
    [0, REST, "show"], [0.15, [-0.09, -0.13, -0.41], "show"], [0.29, [-0.09, -0.122, -0.41], "show"],
    [0.37, over(DOCK, -0.02, 0.075, -0.03), "press"], [0.42, DOCK, "press"],
    [0.86, DOCK, "press"], [0.92, over(DOCK, -0.03, 0.07, -0.03), "press"], [1, REST, "show"],
  ],
  injector: [
    [0, REST, "show"], [0.17, [-0.035, -0.19, -0.45], "show"], [0.3, [-0.03, -0.18, -0.45], "show"],
    [0.4, over(PORT, 0, 0.1, -0.05), "ready"], [0.45, over(PORT, 0, -0.012, 0.004), "stab"],
    [0.82, over(PORT, 0, -0.014, 0.004), "stab"], [0.89, over(PORT, -0.02, 0.09, -0.05), "ready"], [1, REST, "show"],
  ],
};
export const USE_KINDS = Object.freeze({ armor_kit: "charger", medkit: "injector", bandage: "injector" });
const DOCKED = 0.42, FULL = 0.85, STRUCK = 0.45;

export function usePose(id, p, out = {}) {
  const kind = USE_KINDS[id];
  p = unit(p);
  out.kind = kind;
  out.hand ||= [0, 0, 0];
  out.view ||= [0, 0, 0];
  out.turn ||= new Quaternion();
  const keys = KEYS[kind];
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1][0]) i++;
  const [t0, a, from] = keys[i], [t1, b, to] = keys[i + 1], u = span(p, t0, t1);
  // It goes in fast and lands hard; everything else is eased at both ends.
  const strike = t1 === DOCKED || t1 === STRUCK, w = strike ? u ** 2.4 : ease(u);
  for (let k = 0; k < 3; k++) out.hand[k] = a[k] + (b[k] - a[k]) * w;
  out.turn.slerpQuaternions(facing[from].turn, facing[to].turn, w);
  // The chest is looked down at, for as long as there is something to see on it.
  const down = pulse(p, 0.1, 0.97, 0.16);
  out.chest = down;
  const hit = p - (kind === "charger" ? DOCKED : STRUCK), jolt = hit > 0 ? Math.exp(-hit * 26) : 0;
  out.view[0] = -0.05 * down - 0.03 * jolt;
  out.view[1] = 0.012 * down;
  out.view[2] = 0.02 * down + 0.012 * jolt;
  out.held = p > 0.02 && p < 0.985;
  if (kind === "charger") {
    out.lamp = span(p, 0.21, 0.24);              // switched on with the index finger
    out.fill = ease(span(p, DOCKED + 0.01, FULL)) * 0.5 + span(p, DOCKED + 0.01, FULL) * 0.5;
    out.charge = 1 - out.fill;
    out.shake = p > DOCKED && p < FULL ? 1 : 0;
    out.press = pulse(p, 0.18, 0.27, 0.035);
    out.shine = p >= FULL ? Math.exp(-(p - FULL) * 22) : 0;
    out.cap = 0;
  } else {
    // A click of the thumb throws the cap, then it pushes the plunger home: the big one's in two goes.
    const twice = id === "medkit";
    out.cap = span(p, 0.23, 0.3);
    const first = ease(span(p, 0.48, twice ? 0.58 : 0.7)), second = twice ? ease(span(p, 0.64, 0.76)) : first;
    out.fill = (first + second) / 2;
    out.charge = 1 - out.fill;
    out.press = pulse(p, 0.19, 0.27, 0.035);
    out.lamp = 1;
    out.shake = 0;
    out.shine = 0;
  }
  return out;
}

// Sounds of the hands, from the guns' own set (handling-cues.js): [phase, gun, cue].
const CUES = {
  charger: [[0.05, "b33", "grip"], [0.22, "zeus", "unclamp"], [DOCKED, "zeus", "clamp"], [DOCKED + 0.03, "zeus", "spin"], [FULL, "b33", "seat"], [0.92, "b33", "stow"]],
  injector: [[0.05, "magnum", "release"], [0.24, "bully", "release"], [STRUCK, "bully", "tap"], [0.5, "m77", "home"], [0.64, "twin_tap", "home"], [0.9, "m77", "stow"]],
};
export function useCues(id, before, after) {
  const cues = CUES[USE_KINDS[id]] || [];
  return cues.filter(([p, , cue]) => p > before && p <= after && !(id === "bandage" && p === 0.64 && cue === "home"));
}

const metal = 0x59616e, black = 0x14181e, pale = 0xdfe5ea, steel = 0xc4ccd6;
paintSurface(SURFACE.gunmetal, metal);
paintSurface(SURFACE.polymer, black, pale);
paintSurface(SURFACE.steel, steel);

// Everything held lies along X: the thumb's end is +X, the end that meets the body is what faces
// away from the palm (the charger's head) or the little finger's end (the needle).
function chargerGeometry(mark) {
  const b = new ShapeBuilder(false);
  b.set({ color: black });
  b.rbox(0, 0, 0, 0.112, 0.034, 0.05, 0.007);                          // the grip, in the fist
  b.rbox(0.07, -0.002, -0.004, 0.044, 0.046, 0.062, 0.009, { color: pale }); // the cell housing over the thumb
  b.rbox(0.07, 0.023, -0.004, 0.03, 0.006, 0.044, 0.002, { color: metal });
  b.rbox(0.091, -0.002, -0.004, 0.005, 0.034, 0.05, 0.002, { color: black }); // its gauge: on the end, towards the eye once it is docked,
  b.rbox(0.07, -0.0255, -0.004, 0.03, 0.004, 0.05, 0.0015, { color: black }); // and beside the contacts, for when it is held up
  b.rbox(-0.066, -0.002, 0, 0.028, 0.044, 0.06, 0.007, { color: pale });
  // the head: a cup with two contacts
  b.rbox(0.006, -0.03, -0.004, 0.09, 0.022, 0.058, 0.006, { color: metal });
  b.rbox(0.006, -0.044, -0.004, 0.066, 0.01, 0.042, 0.003, { color: black });
  for (const x of [-0.016, 0.028]) b.rbox(x, -0.051, -0.004, 0.012, 0.012, 0.02, 0.002, { color: steel });
  b.block(0.07, 0, 0.0275, 0.032, 0.004, 0.002, mark);
  b.block(-0.066, 0.021, 0, 0.018, 0.002, 0.034, mark);
  return b.build();
}

function injectorGeometry(big, mark) {
  const b = new ShapeBuilder(false), r = big ? 0.0175 : 0.0135, half = big ? 0.062 : 0.052;
  b.set({ color: pale });
  // The barrel is open along its back so the dose shows.
  b.prism([-half, 0, 0], [-half * 0.52, 0, 0], r * 1.12, r * 1.12, 12, 0, black);
  b.prism([half * 0.5, 0, 0], [half, 0, 0], r * 1.1, r * 1.1, 12, 0, pale);
  for (const [y, z] of [[1, 0], [-1, 0], [0, -1]]) b.rbox(0, y * r * 0.94, z * r * 0.94, half * 1.1, y ? 0.004 : r * 0.9, z ? 0.004 : r * 0.9, 0.0012, { color: big ? pale : metal });
  b.prism([-half - 0.012, 0, 0], [-half, 0, 0], r * 0.5, r * 0.85, 10, 0, metal);
  b.block(half * 0.76, r * 1.1, 0, 0.012, 0.0015, r * 0.9, mark);
  if (big) b.rbox(half * 0.76, 0, r * 1.1, 0.02, r * 1.2, 0.006, 0.002, { color: 0xd22b2b });
  b.prism([-half - 0.034, 0, 0], [-half - 0.012, 0, 0], 0.0008, 0.0014, 6, 0, steel);
  return b.build();
}

const pa = [], pb = [], pc = [];
function chestNormal(u, v, out) {
  chestPoint(u, v, pa);
  chestPoint(u + 0.02, v, pb);
  chestPoint(u, v + 0.02, pc);
  const ax = pb[0] - pa[0], ay = pb[1] - pa[1], az = pb[2] - pa[2], bx = pc[0] - pa[0], by = pc[1] - pa[1], bz = pc[2] - pa[2];
  out.set(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx).normalize();
  return out.y < 0 ? out.negate() : out;
}

function chestGeometry(c, mark) {
  const b = new ShapeBuilder(false), rows = [], centers = [];
  for (let i = 0; i <= 8; i++) {
    const row = [];
    for (let j = 0; j <= 12; j++) row.push([...chestPoint(j / 6 - 1, i / 8)]);
    rows.push(row);
    centers.push([0, -0.6, -0.3]);
  }
  b.set({ color: shade(c.cloth, 1.25) });
  b.surface(rows, centers, { closed: false, smooth: true, styles: (i, j) => ({ ...b.style({ color: Math.abs(j - 5.5) > 4 ? shade(c.cloth, 1.25) : c.gear }) }) });
  // straps, a placket and the lamp the injector goes in beside
  const n = new Vector3();
  const pad = (u, v, sx, sy, sz, over, lift = 0.004) => {
    chestNormal(u, v, n);
    const [x, y, z] = chestPoint(u, v);
    b.at(placement(x + n.x * lift, y + n.y * lift, z + n.z * lift, Math.atan2(n.z, n.y), 0, -Math.atan2(n.x, n.y)), () => b.rbox(0, 0, 0, sx, sy, sz, 0.003, over));
  };
  for (const u of [-0.62, 0.62]) for (let v = 0.06; v < 1; v += 0.18) pad(u, v, 0.044, 0.01, 0.052, { color: c.pouch });
  for (let v = 0.1; v < 1; v += 0.2) pad(0, v, 0.012, 0.008, 0.05, { color: c.trim }, 0.002);
  pad(0.16, 0.56, 0.05, 0.01, 0.036, { color: c.hard });
  pad(0.16, 0.56, 0.024, 0.004, 0.01, mark, 0.0105);
  return b.build();
}

const TRAVEL = 0.022; // of a plunger
const CELL = 0.0245;
// The plates: hexagons over the vest, in the order the charge reaches them.
export function plateCells() {
  const cells = [], n = new Vector3(), up = new Vector3(0, 1, 0), at = new Vector3(), dock = new Vector3(...DOCK);
  for (let row = 0; row < 8; row++) {
    for (let k = -5; k <= 5; k++) {
      const u = (k + (row % 2 ? 0.5 : 0)) * 0.186, v = 0.1 + row * 0.118;
      if (Math.abs(u) > 0.92 || v > 1) continue;
      chestNormal(u, v, n);
      const p = new Vector3(...chestPoint(u, v)).addScaledVector(n, 0.006);
      cells.push({ p, q: new Quaternion().setFromUnitVectors(up, n), far: at.copy(p).sub(dock).length() });
    }
  }
  const reach = Math.max(...cells.map((cell) => cell.far));
  for (const cell of cells) cell.order = cell.far / reach;
  return cells.sort((a, b) => a.order - b.order);
}

function hexGeometry({ outfit: c, western } = {}, glow) {
  const b = new ShapeBuilder(false);
  if (glow) b.prism([0, 0, 0], [0, 0.009, 0], CELL * 1.02, CELL * 0.98, 6, 0, 0xffffff);
  else {
    b.prism([0, 0, 0], [0, 0.006, 0], CELL * 0.95, CELL * 0.95, 6, 0, western ? shade(c.hard, 0.5) : mix(c.hard, c.trim, 0.25));
    b.prism([0, 0.006, 0], [0, 0.0085, 0], CELL * 0.8, CELL * 0.72, 6, 0, western ? c.hard : mix(c.hard, c.trim, 0.55));
  }
  return b.build();
}

const kits = new WeakMap();
function partsFor(kit) {
  if (!kits.has(kit)) {
    const { outfit: c, mark } = kit;
    kits.set(kit, {
      chest: chestGeometry(c, mark), plate: hexGeometry(kit), charger: chargerGeometry(mark),
      medkit: injectorGeometry(true, mark), bandage: injectorGeometry(false, mark), glow: new Color(mark.color),
    });
  }
  return kits.get(kit);
}

export function createUseView(context) {
  const root = new Group();
  root.name = "use-view";
  const arm = createLineArm("left");
  const rigid = operatorMaterial("rigid");
  const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  let parts = partsFor(armKit());

  const torso = new Group(), chest = new Mesh(parts.chest, rigid);
  const cells = plateCells();
  const plates = new InstancedMesh(parts.plate, rigid, cells.length);
  const light = new MeshBasicMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false });
  const sparks = new InstancedMesh(hexGeometry({}, true), light, cells.length);
  torso.add(chest, plates, sparks);

  const held = new Group();
  const things = {};
  for (const id of Object.keys(USE_KINDS)) {
    const thing = new Group(), body = new Mesh(parts[USE_KINDS[id] === "charger" ? "charger" : id], rigid);
    thing.add(body);
    // Lamps on the charger, or the dose in the injector: what runs down as it is used.
    const glow = new MeshBasicMaterial({ color: id === "armor_kit" ? 0xffffff : id === "medkit" ? 0xff5a3c : 0x8dffb0 });
    const level = new Group(), b = new ShapeBuilder(false), big = id === "medkit";
    if (id === "armor_kit") {
      for (let i = 0; i < 4; i++) {
        const bar = new ShapeBuilder(false);
        bar.block(0.0938, -0.002, 0.0135 - i * 0.0117, 0.0014, 0.026, 0.0082, { color: 0xffffff });
        bar.block(0.07, -0.0278, 0.0135 - i * 0.0117, 0.022, 0.0014, 0.0082, { color: 0xffffff });
        level.add(new Mesh(bar.build(), glow));
      }
    } else {
      const r = big ? 0.0125 : 0.0095, half = big ? 0.062 : 0.052;
      b.prism([0, 0, 0], [half * 1.02, 0, 0], r, r, 10, 0, 0xffffff);
      const dose = new Mesh(b.build(), glow);
      dose.position.x = -half * 0.52;
      level.add(dose);
      const p = new ShapeBuilder(false);
      p.prism([0, 0, 0], [0.026, 0, 0], r * 0.6, r * 0.6, 8, 0, steel);
      p.prism([0.026, 0, 0], [0.032, 0, 0], r * 1.35, r * 1.2, 10, 0, big ? 0xd22b2b : metal);
      thing.userData.plunger = new Mesh(p.build(), rigid);
      thing.userData.plunger.userData.home = half;
      thing.add(thing.userData.plunger);
      const c = new ShapeBuilder(false);
      c.prism([-0.04, 0, 0], [0, 0, 0], r * 0.8, r * 0.95, 10, 0, big ? 0xd22b2b : 0x3b4a58);
      thing.userData.cap = new Mesh(c.build(), rigid);
      thing.userData.cap.userData.home = -half - 0.01;
      thing.add(thing.userData.cap);
    }
    thing.add(level);
    Object.assign(thing.userData, { body, level, glow });
    // The fingers close on the thing itself, as they do on a gun.
    const grip = fitGrip(surfacePoints(body, thing, [[0, 0, 0]]), [0, 0, 0], { point: [0, 0, -1], back: [0, 1, 0], thumb: 0.35 });
    thing.userData.curl = grip.curl;
    thing.position.y = -grip.offset.y;
    // its working end, from the palm
    thing.userData.end = id === "armor_kit" ? new Vector3(0.006, -0.057, -0.004) : new Vector3(big ? -0.096 : -0.086, 0, 0);
    thing.userData.end.y += thing.position.y;
    if (id !== "armor_kit") {
      // The thumb on the plunger, from all the way out to all the way in.
      let near;
      thing.userData.push = [0, 0.25, 0.5, 0.75, 1].map((s) => (near = reachThumb(new Vector3((big ? 0.062 : 0.052) + 0.041 - TRAVEL * s, thing.position.y, 0), near)));
    }
    thing.visible = false;
    things[id] = thing;
    held.add(thing);
  }
  arm.userData.palm.add(held);
  root.add(arm, torso);
  root.visible = false;
  root.traverse((object) => {
    object.layers.set(zc);
    object.frustumCulled = false;
    object.castShadow = object.receiveShadow = false;
  });
  context.camera.add(root);

  const pose = {}, elbow = new Vector3(), matrix = new Matrix4(), scale = new Vector3(), at = new Vector3(), tint = new Color();
  const kick = [0, 0, 0], ELBOW = [-0.4, -0.5, -0.16];
  let last = null, before = 0, weight = 0, clock = 0;

  function drawPlates({ fill, shine }) {
    // The front is a band: a cell flares as it is reached, snaps to size, then goes out.
    const front = fill * 1.22;
    cells.forEach(({ p, q, order }, i) => {
      const u = unit((front - order) / 0.2), size = u <= 0 ? 0 : 1 + 0.35 * Math.sin(Math.PI * u) * (1 - u) - (1 - u) ** 3;
      plates.setMatrixAt(i, matrix.compose(p, q, scale.setScalar(Math.max(1e-4, size))));
      const hot = u > 0 && u < 1 ? 1 - u : 0;
      sparks.setMatrixAt(i, matrix.compose(at.copy(p), q, scale.setScalar(hot || shine > 0.02 ? 1.04 : 1e-4)));
      sparks.setColorAt(i, tint.copy(parts.glow).lerp(WHITE, 0.35 * hot).multiplyScalar(hot * 1.5 + shine * 0.7));
    });
    plates.instanceMatrix.needsUpdate = sparks.instanceMatrix.needsUpdate = true;
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  }

  function lean(dt, target) {
    const view = context.player?.viewKick;
    for (let i = 0; i < 3; i++) kick[i] = damp(kick[i], calm.matches ? 0 : target[i], 18, dt);
    // On top of the throw's own lean, which writes the three of them every frame.
    if (view) {
      view.pitch += kick[0];
      view.yaw += kick[1];
      view.roll += kick[2];
    }
  }

  return {
    root,
    setArmKit(kit) {
      dressLineArm(arm, kit);
      parts = partsFor(kit);
      chest.geometry = parts.chest;
      plates.geometry = parts.plate;
      for (const [id, thing] of Object.entries(things)) thing.userData.body.geometry = parts[USE_KINDS[id] === "charger" ? "charger" : id];
    },
    // current: the use in progress (src/raid/use-action.js), or null. Call it after the throw's.
    update(dt, current) {
      clock += dt;
      if (current && USE_KINDS[current.id]) {
        if (last !== current) before = -1e-6;
        last = current;
        const p = current.t / current.duration;
        usePose(current.id, p, pose);
        for (const [, weapon, cue] of useCues(current.id, before, p)) context.events?.emit("weapon:handling", { weapon, cue });
        before = p;
        weight = 1;
      } else if (last) {
        // Finished, or broken off: whatever was up goes down with the gun coming back.
        weight -= dt / 0.16;
        if (weight <= 0) last = null;
      }
      if (!last) {
        root.visible = false;
        lean(dt, ZERO);
        return;
      }
      root.visible = true;
      const w = ease(weight), { hand, fill, charge, press, cap, lamp, shake } = pose, thing = things[last.id], { curl } = arm.userData.pose;
      for (const key of Object.keys(things)) things[key].visible = pose.held && things[key] === thing;
      arm.userData.pose.turn.copy(pose.turn);
      at.copy(thing.userData.end).applyQuaternion(pose.turn);
      const tremble = calm.matches ? 0 : shake * 0.0012;
      arm.position.set(
        REST[0] + (hand[0] - at.x - REST[0]) * w + Math.sin(clock * 151) * tremble,
        REST[1] + (hand[1] - at.y - REST[1]) * w + Math.sin(clock * 187 + 1) * tremble,
        REST[2] + (hand[2] - at.z - REST[2]) * w,
      );
      arm.userData.pose.follow = 1 - w;
      curl.set(thing.userData.curl);
      // One finger works: the index on the charger's switch, the thumb on the plunger.
      if (pose.kind === "charger") {
        curl[5] += 0.28 * press - 0.3 * pulse(before, 0.12, 0.2, 0.05);
        curl[6] += 0.3 * press - 0.35 * pulse(before, 0.12, 0.2, 0.05);
      } else {
        const over = pulse(before, 0.15, 0.86, 0.07); // the thumb leaves the barrel and stands on its end
        const s = unit(1 - charge + (cap < 1 ? 0.2 * press : 0)) * 4, i = Math.min(3, Math.floor(s)), { push } = thing.userData;
        for (let k = 0; k < 4; k++) curl[k] += (push[i][k] + (push[i + 1][k] - push[i][k]) * (s - i) - curl[k]) * over;
      }
      aimLineArm(arm, elbow.fromArray(ELBOW));

      const { level, plunger, cap: lid } = thing.userData;
      if (pose.kind === "charger") {
        thing.userData.glow.color.copy(parts.glow).lerp(WHITE, 0.25).multiplyScalar(lamp * (0.75 + 0.25 * Math.sin(clock * 30) * shake));
        level.children.forEach((bar, i) => { bar.visible = charge * 4 > i + 0.05; });
      } else {
        level.children[0].scale.x = Math.max(0.02, charge);
        plunger.position.x = plunger.userData.home - TRAVEL * (1 - charge);
        lid.visible = cap < 1;
        // flicked off: away, over and down
        lid.position.set(lid.userData.home - 0.1 * cap, 0.05 * Math.sin(Math.PI * cap) - 0.16 * cap * cap, 0.03 * cap);
        lid.rotation.z = 7 * cap;
      }
      const rise = pose.chest * w;
      torso.visible = rise > 0.01;
      torso.position.set(0, -0.16 * (1 - rise), 0.05 * (1 - rise) + (calm.matches ? 0 : 0.0035 * Math.sin(clock * 2.1)));
      torso.rotation.x = 0.3 * (1 - rise);
      plates.visible = sparks.visible = pose.kind === "charger" && fill > 0;
      if (plates.visible) drawPlates(pose);
      lean(dt, weight >= 1 ? pose.view : ZERO);
    },
    reset() {
      root.visible = false;
      last = null;
      weight = 0;
      kick.fill(0);
    },
  };
}
const WHITE = new Color(1, 1, 1), ZERO = [0, 0, 0];
