// Standing marks in the group portrait, centre / inner / outer. Angles are
// radians. The grip is in the same +X forward, +Z right frame as the rig.
// Hounds carry fixed display props. Wolves carry their kit primary.
const wolf = [
  {
    name: "high-ready",
    turn: 0.17,
    chest: 0.12,
    look: 0.15,
    chin: -0.04,
    yaw: 1.29,
    pitch: 0.42,
    grip: [0.31, 1.13, 0.17],
    width: 0.047,
    step: 0.105,
    shift: 0.025,
  },
  {
    name: "radio",
    turn: 0.58,
    chest: 0.07,
    look: -0.22,
    chin: 0.11,
    yaw: 0.85,
    pitch: -1.16,
    grip: [0.22, 1.01, 0.32],
    width: 0.09,
    step: -0.06,
    shift: -0.048,
    hand: [0.085, 0.27, -0.17],
  },
  {
    name: "sentry",
    turn: 0.46,
    chest: -0.02,
    look: 0.26,
    chin: 0.03,
    yaw: 1.13,
    pitch: -0.62,
    grip: [0.32, 1.22, 0.18],
    width: 0.03,
    step: 0.134,
    shift: -0.035,
  },
];
const hound = [
  {
    name: "marshal",
    prop: "revolver",
    turn: -0.34,
    chest: -0.17,
    look: 0.2,
    chin: 0.06,
    yaw: 0.493,
    pitch: 1.38,
    grip: [0.2, 1.27, 0.33],
    width: 0.082,
    step: 0.09,
    shift: -0.05,
    hand: [0.03, -0.43, -0.28],
  },
  {
    name: "trail",
    prop: "lever",
    turn: -0.61,
    chest: 0.18,
    look: -0.22,
    chin: -0.07,
    yaw: 1.69,
    pitch: -0.23,
    grip: [0.31, 1.1, 0.16],
    width: 0.051,
    step: -0.126,
    shift: 0.03,
  },
  {
    name: "watch",
    prop: "lever",
    turn: -0.23,
    chest: -0.16,
    look: -0.18,
    chin: 0.07,
    yaw: 1.23,
    pitch: -0.7,
    grip: [0.32, 1.16, 0.19],
    width: 0.045,
    step: 0.095,
    shift: 0.052,
  },
];

// Two-handed Wolf carries pivot on the butt pad, relative to the chest.
// Leave the one-handed radio pose and the stockless Magnum on their grips.
const wolfLongGun = [
  { ...wolf[0], yaw: 0.95, pitch: 0.28, stock: [0.073, -0.145, 0.255] },
  wolf[1],
  { ...wolf[2], yaw: 0.915, pitch: -0.255, stock: [0.105, -0.11, 0.25] },
];

export function portraitPose(team, seat, weapon) {
  if (team) return hound[seat];
  return (weapon === "m77" || weapon === "bully" ? wolfLongGun : wolf)[seat];
}
