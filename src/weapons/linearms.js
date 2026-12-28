// A rigid mitt and cuff on the weapon, a sleeve stretching to an elbow in
// camera space. Grenades use the same pair. +Z runs from grip to elbow.
import { Group, Mesh, Vector3 } from "../vendor/three-r180.js";
import { ShapeBuilder, operatorMaterial, teamColor } from "../enemies/operator-mesh.js";
import { isHound, operatorPalette } from "../enemies/bodies/operator-palette.js";
import { SURFACE, paintSurface, placement, shade } from "../enemies/bodies/shape-builder.js";

const AXIS = new Vector3(0, 0, 1);
const direction = new Vector3();
const WRIST = 0.109;
const kits = new Map();
const DISPLAY = 0x0a202b; // the dark glass of the wrist computer
paintSurface(SURFACE.glass, DISPLAY);

// Author in millimetres with +Y down the arm and +Z on the back of the
// hand. Roll the detail towards the eye; the other arm mirrors this one.
const frame = placement(0, 0, 0, Math.PI / 2, 0, 0, [0.001, 0.001, -0.001]);
const face = placement(0, 0, 0, 0, -0.1);

function wristComputer(b, c, mark) {
  b.rbox(0, 94, 33, 58, 43, 17, 5, { color: c.hard });
  b.rbox(0, 94, 41, 49, 34, 6, 2, { color: c.gear });
  b.block(0, 94, 44, 37, 24, 1, { color: DISPLAY });
  for (const x of [-1, 1]) {
    b.block(x * 13, 94, 45, 1.8, 17, 1, mark);
    b.block(x * 26, 94, 38, 4, 13, 4, { color: c.pouch });
  }
  // Two luminous chevrons inset in the black display.
  for (const y of [89, 97]) {
    b.at(placement(0, y, 45), () => b.extrude([[-9, 1], [0, -4], [9, 1], [9, 5], [0, 0], [-9, 5]], 1, mark));
  }
}

function leatherCuff(b, c, mark) {
  b.rbox(0, 92, 31, 56, 42, 12, 4, { color: c.pouch });
  b.rbox(0, 92, 36, 48, 35, 5, 2, { color: c.glove });
  for (const x of [-20, 20]) {
    for (const y of [80, 104]) b.prism([x, y, 37], [x, y, 40], 2.5, 2, 7, 0, c.trim);
    for (let y = 84; y < 102; y += 5) b.block(x, y, 39, 1.2, 3, 1, { color: c.hard });
  }
  // Brass concho, dark enamel and a raised six-point star.
  b.prism([0, 92, 37], [0, 92, 41], 16, 15, 16, 0, c.trim);
  b.prism([0, 92, 41], [0, 92, 42], 13, 13, 16, 0, c.gear);
  const star = Array.from({ length: 12 }, (_, i) => {
    const r = i % 2 ? 6 : 12;
    return [r * Math.sin(i * Math.PI / 6), r * Math.cos(i * Math.PI / 6)];
  });
  b.at(placement(0, 92, 43), () => b.extrude(star, 2, { color: c.trim }));
  b.prism([0, 92, 44], [0, 92, 45], 3, 3, 8, 0, mark.color, mark.glow);
}

function glove(c, western, mark) {
  const b = new ShapeBuilder(false);
  b.set({ color: c.glove });
  b.at(frame, () => {
    b.loft([
      { y: -26, rx: 23, rz: 20, n: 3 },
      { y: -15, rx: 34, rz: 31, n: 3 },
      { y: 12, rx: 40, rz: 34, n: 2.6 },
      { y: 40, rx: 35, rz: 31, n: 2.6 },
      { y: 64, rx: 33, rz: 29 },
      { y: 83, rx: 37, rz: 33 },
    ], { sides: 12 });
    b.at(face, () => {
      b.rbox(0, 23, 30, 54, 46, 14, 6, { color: c.pouch }, [0.8, 0.85]);
      for (const x of [-14, 0, 14]) b.rbox(x, 15, 36, 11, 22, 6, 2, { color: western ? c.glove : c.gear });
      b.block(0, 36, 37, 24, 3, 2, mark);
      b.loft([
        { y: 58, rx: 34, rz: 30 },
        { y: 61, rx: 39, rz: 34, color: c.pouch },
        { y: 67, rx: 39, rz: 34 },
        { y: 72, rx: 38, rz: 33, color: c.gear },
        { y: 76, rx: 41, rz: 37, ...mark },
        { y: 87, rx: 42, rz: 37, color: c.gear },
        { y: 109, rx: 43, rz: 38, color: c.pouch },
        { y: 115, rx: 42, rz: 37 },
      ], { sides: 12, smooth: western });
      if (western) leatherCuff(b, c, mark);
      else wristComputer(b, c, mark);
    });
  });
  return b.build();
}

function sleeve(c, western, mark) {
  const b = new ShapeBuilder(false);
  b.set({ color: c.cloth });
  b.at(frame, () => b.at(face, () => {
    const seam = shade(c.cloth, 0.62);
    b.loft([
      { y: 0, rx: 39, rz: 34, color: c.glove },
      { y: 22, rx: 40, rz: 35, color: seam },
      { y: 28, rx: 45, rz: 39, color: western ? c.pouch : c.cloth },
      { y: 70, rx: 48, rz: 42, color: seam },
      { y: 78, rx: 47, rz: 41, ...mark },
      { y: 112, rx: 49, rz: 43, color: seam },
      { y: 121, rx: 49, rz: 43, color: c.cloth },
      { y: 203, rx: 53, rz: 47, color: c.gear },
      { y: 212, rx: 55, rz: 49, color: western ? c.pouch : c.gear },
      { y: 263, rx: 56, rz: 50, color: seam },
      { y: 271, rx: 54, rz: 48 },
      { y: 290, rx: 59, rz: 53 },
      { y: 316, rx: 56, rz: 50, color: shade(c.cloth, 0.82) },
      { y: 323, rx: 55, rz: 49 },
      { y: 349, rx: 60, rz: 54 },
      { y: 430, rx: 59, rz: 52, color: seam },
      { y: 458, rx: 57, rz: 51 },
      { y: 478, rx: 60, rz: 53 },
      { y: 1000, rx: 61, rz: 54 },
    ], { sides: 12 });
    if (western) {
      // Lace the two sides of the gauntlet across a recessed leather tongue.
      b.rbox(0, 167, 44, 48, 88, 10, 4, { color: c.glove });
      for (const side of [-1, 1]) {
        b.rbox(side * 23, 167, 42, 19, 95, 18, 5, { color: c.pouch });
        for (const y of [135, 167, 199]) {
          b.prism([side * 21, y, 50], [side * 21, y, 53], 5, 4, 8, 0, c.trim);
          if (y < 199) b.tube([side * 21, y, 53], [-side * 21, y + 32, 53], 2.8, 2.8, { sides: 5, over: { color: c.hard } });
        }
      }
      b.rbox(0, 234, 46, 44, 40, 10, 4, { color: c.trim });
      b.block(0, 234, 51, 33, 28, 2, { color: c.gear });
      b.block(0, 225, 52, 30, 22, 3, { color: c.pouch });
      b.block(0, 241, 53, 5, 19, 3, { color: c.trim });
    } else {
      b.rbox(0, 187, 42, 64, 142, 18, 8, { color: c.hard }, [1.12, 1]);
      b.rbox(0, 190, 52, 40, 116, 7, 3, { color: c.pouch });
      for (const y of [154, 181, 208]) b.block(0, y, 56, 29, 11, 2, { color: c.glove });
      for (const x of [-24, 24]) {
        for (const y of [140, 230]) b.prism([x, y, 50], [x, y, 52], 3, 2, 6, 0, c.gear);
      }
      b.block(0, 234, 56, 20, 5, 1, mark);
    }
  }));
  return b.build();
}

// Resolve once per deployment. All slots, including weapons picked up later,
// and the throwing hand share geometry and the existing view material.
export function armKit(team = "alpha", character = "warden") {
  const color = teamColor(team) ?? teamColor("alpha");
  const key = `${team}:${character}:${color}`;
  if (!kits.has(key)) {
    const c = operatorPalette(character, team);
    const western = isHound(team);
    const mark = { color: team === "alpha" ? 0x153fff : color, glow: western ? 0.55 : 1.25 };
    kits.set(key, { hand: glove(c, western, mark), limb: sleeve(c, western, mark) });
  }
  return kits.get(key);
}

export const ELBOWS = Object.freeze({
  right: Object.freeze([0.3, -0.46, 0.02]),
  left: Object.freeze([-0.27, -0.44, -0.14]),
});

export function createLineArm(side, kit = armKit()) {
  const group = new Group();
  group.name = "line-arm-" + side;
  if (side === "right") group.scale.x = -1;
  const hand = new Mesh(kit.hand, operatorMaterial("view"));
  const limb = new Mesh(kit.limb, operatorMaterial("view"));
  limb.position.z = WRIST;
  for (const mesh of [hand, limb]) {
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  Object.assign(group.userData, { hand, limb, side });
  return group;
}

export function dressLineArm(arm, kit) {
  arm.userData.hand.geometry = kit.hand;
  arm.userData.limb.geometry = kit.limb;
}

export function aimLineArm(arm, elbow) {
  direction.copy(elbow).sub(arm.position);
  const length = direction.length();
  if (length < 1e-4) return;
  arm.quaternion.setFromUnitVectors(AXIS, direction.multiplyScalar(1 / length));
  arm.userData.limb.scale.z = Math.max(0.08, length - WRIST);
}
