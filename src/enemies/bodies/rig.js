// The skeleton every procedural body is modelled on. The bone order, the rest
// joint centres and the limb lengths are a contract with the animation in
// human-shells.js, the arm IK in human-pose.js and the hit volumes: bodies may
// change shape freely, the rig may not move.
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
export const BONE_NAMES = [
  "root", "pelvis", "spine", "chest", "neck", "head",
  "upperArm.L", "forearm.L", "hand.L", "upperArm.R", "forearm.R", "hand.R",
  "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R",
];
export const BONE = Object.freeze(Object.fromEntries(BONE_NAMES.map((name, index) => [name, index])));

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

// Bone indices of one side. The bone labels keep their historical order: label
// "L" sits at +Z, which is the anatomical right (the firing arm).
export function sideBones(side) {
  const label = side > 0 ? "L" : "R";
  return {
    upper: BONE[`upperArm.${label}`], fore: BONE[`forearm.${label}`], hand: BONE[`hand.${label}`],
    thigh: BONE[`thigh.${label}`], shin: BONE[`shin.${label}`], foot: BONE[`foot.${label}`],
  };
}
