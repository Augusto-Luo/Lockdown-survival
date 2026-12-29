// A hand with jointed fingers on the weapon, a cuff turning at its wrist and a sleeve stretching to
// an elbow in camera space. Grenades and supplies use the same pair. In the arm's space the origin is
// the middle of what is held and +Z runs from the fingers to the wrist (hand-pose.js).
// Hand and sleeve are two meshes on one skeleton: fingers cost bones, not draw calls.
import { Bone, Group, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3 } from "../vendor/three-r180.js";
import { ShapeBuilder, operatorMaterial, teamColor } from "../enemies/operator-mesh.js";
import { isHound, operatorPalette } from "../enemies/bodies/operator-palette.js";
import { SURFACE, frameBetween, mix, paintSurface, placement, shade } from "../enemies/bodies/shape-builder.js";
import { LAYOUT, SHAPES, WRIST, jointTurn } from "./hand-pose.js";

const AXIS = new Vector3(0, 0, 1);
const direction = new Vector3(), local = new Vector3(), wrist = new Vector3();
const inLine = new Quaternion(), facing = new Quaternion(), turnBack = new Quaternion(), partWay = new Quaternion();
const CUFF = 0.043; // from the wrist to where the sleeve begins
const BEND = 1.05;  // the furthest a wrist gives, radians
// Bones: the palm, three to a finger, then the cuff and the sleeve.
const PALM_BONE = 0, CUFF_BONE = 16, LIMB_BONE = 17;
const boneOf = (finger, joint) => 1 + finger * 3 + joint;
// Where each bone rests while the geometry is built, metres.
const RESTS = [[0, 0, 0]];
for (const { base, length, rest } of LAYOUT) {
  const size = Math.hypot(...rest);
  for (let j = 0, far = 0; j < 3; far += length[j++]) RESTS.push(base.map((v, k) => v + rest[k] / size * far));
}
RESTS.push([0, 0, WRIST], [0, 0, 0]);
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
    for (const y of [80, 104]) b.prism([x, y, 37], [x, y, 40], 2.5, 2, 7, CUFF_BONE, c.trim);
    for (let y = 84; y < 102; y += 5) b.block(x, y, 39, 1.2, 3, 1, { color: c.hard });
  }
  // Brass concho, dark enamel and a raised six-point star.
  b.prism([0, 92, 37], [0, 92, 41], 16, 15, 16, CUFF_BONE, c.trim);
  b.prism([0, 92, 41], [0, 92, 42], 13, 13, 16, CUFF_BONE, c.gear);
  const star = Array.from({ length: 12 }, (_, i) => {
    const r = i % 2 ? 6 : 12;
    return [r * Math.sin(i * Math.PI / 6), r * Math.cos(i * Math.PI / 6)];
  });
  b.at(placement(0, 92, 43), () => b.extrude(star, 2, { color: c.trim }));
  b.prism([0, 92, 44], [0, 92, 45], 3, 3, 8, CUFF_BONE, mark.color, mark.glow);
}

// One bone of a finger, along +Y from its joint; +X is its back.
function phalanx(b, c, western, mark, finger, j, length, r0, r1) {
  const last = j === 2, skin = c.skin;
  b.loft([
    { y: -r0 * 0.62, rx: r0 * 0.5 },
    { y: -r0 * 0.2, rx: r0 * 0.96 },
    { y: length * 0.3, rx: r0 * 0.95, color: j === 1 ? shade(skin, 0.8) : skin },
    { y: length * 0.72, rx: r1 * 1.02, color: last ? c.gear : skin },
    { y: length + (last ? -r1 * 0.2 : 0), rx: r1 },
    { y: length + (last ? r1 * 0.55 : r1 * 0.3), rx: r1 * 0.5 },
  ], { sides: 8, over: { color: skin } });
  if (western) {
    // stitched leather: a welt along the back, a brass stud on each knuckle
    b.block(r0 * 0.94, length * 0.5, 0, 1.4, length * 0.62, r0 * 0.5, { color: c.pouch });
    if (!j) b.prism([r0 * 0.8, 1, 0], [r0 * 1.2, 1, 0], 4, 3, 7, boneOf(finger, j), c.trim);
    return;
  }
  // a plate on the back of each bone, the knuckle's own a little proud and pale
  b.rbox(r0 * 0.86, length * 0.5, 0, 5, length * (last ? 0.5 : 0.64), r0 * 1.24, 1.6, { color: last ? c.gear : c.guard }, [0.95, 0.88]);
  if (!j) b.rbox(r0 * 0.98, 0, 0, 5.5, 10, r0 * 1.2, 2, { color: c.knuckle });
  if (j === 1 && finger < 3) b.block(r0 * 0.86 + 2.8, length * 0.5, 0, 0.8, length * 0.34, 1.8, mark);
}

function glove(c, western, mark) {
  // A step lighter than the rest of the suit: fingers that cannot be told from the gun might as
  // well not move.
  c = { ...c, skin: mix(c.glove, 0x7f8798, western ? 0.2 : 0.3), guard: mix(c.hard, c.trim, 0.3), knuckle: mix(c.hard, c.trim, 0.75) };
  if (western) c.skin = mix(c.skin, c.pouch, 0.3);
  const b = new ShapeBuilder(true);
  b.set({ color: c.glove, bone: PALM_BONE });
  b.at(frame, () => {
    const { skin } = c;
    // The palm: a slab over what is held, down to a ball in the cuff.
    b.loft([
      { y: -41, rx: 33, rz: 8, cz: 18, n: 3, color: skin },
      { y: -33, rx: 40, rz: 12.5, cz: 17.5, n: 3.4 },
      { y: -8, rx: 41, rz: 13.5, cz: 17.5, n: 3.2 },
      { y: 22, rx: 37, rz: 14.5, cz: 17, n: 2.8 },
      { y: 44, rx: 31, rz: 16, cz: 12, n: 2.4 },
      { y: 58, rx: 28, rz: 19, cz: 5 },
      { y: 72, rx: 27, rz: 24 },
      { y: 86, rx: 17, rz: 16 },
    ], { sides: 12 });
    // the ball of the thumb and the heel of the hand
    b.ball(25, 20, 9, 17, 24, 13, { sides: 8, bands: 5, over: { color: skin } });
    b.ball(-22, 24, 8, 14, 24, 11, { sides: 8, bands: 5, over: { color: skin } });
    if (western) {
      b.rbox(0, 14, 30, 58, 46, 7, 3, { color: c.pouch }, [0.82, 0.9]);
      for (const x of [-15, 0, 15]) b.block(x, 14, 34, 1.6, 38, 1, { color: c.trim });
    } else {
      b.rbox(0, 12, 30, 62, 50, 9, 4, { color: c.guard }, [0.8, 0.85]);
      b.rbox(0, 10, 35, 40, 28, 4, 1.6, { color: c.gear });
      b.block(0, 18, 37.3, 22, 3, 1, mark);
    }
    LAYOUT.forEach(({ base, length, radius, rest }, finger) => {
      const mm = ([x, y, z]) => [x * 1000, z * 1000, y * 1000]; // the arm's space back to the drawing's
      const way = mm(rest), size = Math.hypot(...way), start = mm(base);
      let at = start;
      for (let j = 0; j < 3; j++) {
        const long = length[j] * 1000, end = at.map((v, k) => v + way[k] / size * long);
        // its back faces the back of the hand; the thumb's faces out and up
        const back = finger ? [0, 0, 1] : [0.55, 0, 0.85];
        b.with({ bone: boneOf(finger, j) }, () => b.at(frameBetween(at, end, back), () => {
          phalanx(b, c, western, mark, finger, j, long, radius[j] * 1000, (radius[j + 1] ?? radius[j] * 0.86) * 1000);
        }));
        at = end;
      }
    });
    b.set({ bone: CUFF_BONE });
    b.at(face, () => {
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
  const b = new ShapeBuilder(true);
  b.set({ color: c.cloth, bone: LIMB_BONE });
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
          b.prism([side * 21, y, 50], [side * 21, y, 53], 5, 4, 8, LIMB_BONE, c.trim);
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
        for (const y of [140, 230]) b.prism([x, y, 50], [x, y, 52], 3, 2, 6, LIMB_BONE, c.gear);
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
    kits.set(key, { hand: glove(c, western, mark), limb: sleeve(c, western, mark), outfit: c, mark, western });
  }
  return kits.get(key);
}

export const ELBOWS = Object.freeze({
  right: Object.freeze([0.3, -0.46, 0.02]),
  // Low and forward: from the eye the forearm comes up under the hand instead of hiding it.
  left: Object.freeze([-0.32, -0.55, -0.4]),
});

export function createLineArm(side, kit = armKit()) {
  const group = new Group();
  group.name = "line-arm-" + side;
  if (side === "right") group.scale.x = -1;
  const bones = RESTS.map(() => new Bone());
  const inverses = RESTS.map(([x, y, z]) => new Matrix4().makeTranslation(-x, -y, -z));
  const skeleton = new Skeleton(bones, inverses);
  const material = operatorMaterial("view");
  const [hand, limb] = [kit.hand, kit.limb].map((geometry) => {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.bind(skeleton, new Matrix4());
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
  hand.add(bones[PALM_BONE], bones[CUFF_BONE], bones[LIMB_BONE]);
  for (let f = 0; f < LAYOUT.length; f++) {
    for (let j = 0; j < 3; j++) {
      const bone = bones[boneOf(f, j)], before = j ? RESTS[boneOf(f, j - 1)] : [0, 0, 0];
      bone.position.fromArray(RESTS[boneOf(f, j)].map((v, k) => v - before[k]));
      (j ? bones[boneOf(f, j - 1)] : bones[PALM_BONE]).add(bone);
    }
  }
  // What the fingers do: written by hand-pose.js, or by whoever holds the arm; read by aimLineArm.
  const pose = { turn: new Quaternion(), follow: 1, offset: new Vector3(), curl: Float32Array.from(SHAPES.loose) };
  Object.assign(group.userData, {
    hand, limb, side, pose, bones, palm: bones[PALM_BONE], cuff: bones[CUFF_BONE], sleeve: bones[LIMB_BONE],
  });
  return group;
}

export function dressLineArm(arm, kit) {
  arm.userData.hand.geometry = kit.hand;
  arm.userData.limb.geometry = kit.limb;
}

// Hangs the arm between its hand and `elbow` (in the arm's parent's space): the hand faces the way
// its pose says, the forearm runs from the wrist to the elbow, and the fingers take their angles.
export function aimLineArm(arm, elbow) {
  const { bones, pose, palm, cuff, sleeve: limb } = arm.userData;
  local.copy(elbow).sub(arm.position);
  local.x *= arm.scale.x; // the right arm is the left one mirrored
  direction.copy(local);
  if (direction.lengthSq() < 1e-8) return;
  inLine.setFromUnitVectors(AXIS, direction.normalize());
  facing.copy(pose.follow >= 1 ? inLine : pose.turn);
  if (pose.follow > 0 && pose.follow < 1) facing.slerp(inLine, pose.follow);
  // A wrist only gives so far; past that the hand has to come round with the arm.
  const bend = wrist.set(0, 0, 1).applyQuaternion(facing).angleTo(direction);
  if (bend > BEND) {
    turnBack.setFromUnitVectors(wrist, direction);
    facing.premultiply(partWay.identity().slerp(turnBack, 1 - BEND / bend));
  }
  palm.position.copy(pose.offset);
  palm.quaternion.copy(facing);
  wrist.set(0, 0, WRIST).applyQuaternion(facing).add(pose.offset);
  direction.copy(local).sub(wrist);
  const length = direction.length() || 1e-4;
  direction.multiplyScalar(1 / length);
  cuff.position.copy(wrist);
  cuff.quaternion.setFromUnitVectors(AXIS, direction);
  limb.position.copy(wrist).addScaledVector(direction, CUFF);
  limb.quaternion.copy(cuff.quaternion);
  limb.scale.z = Math.max(0.08, length - CUFF);
  for (let f = 0; f < LAYOUT.length; f++) {
    for (let j = 0; j < 3; j++) jointTurn(f, j, pose.curl, f * 4, bones[boneOf(f, j)].quaternion);
  }
}
