// The long coats and capes of the Hound suits. The rigs were exported with one joint for everything
// that hangs below the belt ("hem"); a chain of three more is grown under it here, so cloth can
// bend, curl and trail: hem -> mid -> a left and a right tail.
//
// Every joint is a weight on a string in the wind the body makes for itself. Which way it hangs is
// gravity, plus the air going past (running, strafing, falling, turning on the spot), plus what it
// has left over from the last start or stop. A spring carries it there late and past the mark; the
// further down the chain, the later. All of it is in operator space: +X forward, +Y up, +Z right.
import { Euler, Quaternion } from "../vendor/three-r180.js";
import { BONE, BONE_NAMES, REST } from "./bodies/rig.js";
import { springTo } from "./tactical-motion.js";

// [name, parent, x, y, z], after the last joint of the exported rig. Set on the cloth, a little
// behind the legs, so that it folds where it hangs.
export const CAPE_BONES = [
  ["cape.mid", "hem", -0.19, -0.3, 0],
  ["cape.L", "cape.mid", -0.05, -0.28, 0.14],
  ["cape.R", "cape.mid", -0.05, -0.28, -0.14],
];
const HEM = BONE.hem, MID = BONE_NAMES.length, LEFT = MID + 1, RIGHT = MID + 2;
const HEM_Y = REST.pelvis[1] + 0.1;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (current, target, speed, dt) => current + (target - current) * (1 - Math.exp(-speed * dt));

// Hands the hem's share of every vertex on to the joints below it, by how far down it hangs.
// Done once to a suit's own buffers; its levels of detail share them.
export function rigCape(geometry) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const joints = skinIndex.array, weights = skinWeight.array;
  const whole = !(weights instanceof Float32Array);
  let moved = 0;
  for (let i = 0; i < position.count; i++) {
    const at = i * 4;
    let own = -1;
    for (let k = 0; k < 4; k++) if (joints[at + k] === HEM && weights[at + k] > 0) own = k;
    if (own < 0) continue;
    const total = weights[at + own], down = HEM_Y - position.getY(i);
    const toMid = smooth(0.14, 0.42, down), toTail = smooth(0.42, 0.7, down);
    if (toMid <= 0) continue;
    const left = smooth(-0.13, 0.13, position.getZ(i));
    const shares = [[HEM, 1 - toMid], [MID, toMid * (1 - toTail)], [LEFT, toMid * toTail * left], [RIGHT, toMid * toTail * (1 - left)]]
      .filter(([, share]) => share > 0.004).sort((a, b) => b[1] - a[1]);
    const slots = [own];
    for (let k = 0; k < 4; k++) if (k !== own && !weights[at + k]) slots.push(k);
    shares.length = Math.min(shares.length, slots.length);
    const sum = shares.reduce((n, [, share]) => n + share, 0);
    let rest = total;
    for (let n = shares.length - 1; n >= 0; n--) { // the largest last: it takes what rounding leaves
      const share = n ? total * shares[n][1] / sum : rest;
      const weight = whole ? Math.round(share) : share;
      joints[at + slots[n]] = shares[n][0];
      weights[at + slots[n]] = weight;
      rest -= weight;
    }
    moved++;
  }
  return moved;
}

// How each joint answers: its share of the wind, its spring (radians per second, damping), how much
// it ripples, how far behind the one above, and how steeply the floor turns it.
const JOINTS = [
  { wind: 0.7, w: 10.5, z: 0.46, ripple: 0.05, lag: 0, floor: 0.85, ahead: -0.03 },
  { wind: 1.02, w: 8.6, z: 0.36, ripple: 0.12, lag: 1.15, floor: 1.1, ahead: -0.1 },
  { wind: 1.3, w: 7.6, z: 0.3, ripple: 0.22, lag: 2.3, floor: 1.3, ahead: -0.2 },
  { wind: 1.24, w: 7, z: 0.3, ripple: 0.22, lag: 3.5, floor: 1.3, ahead: -0.2 },
];
const LENGTH = 0.97, SLOPE = 0.3; // from the belt to the lowest edge, and how far behind plumb that lies
const GRAVITY = 9.8, ARM = 0.42; // metres the cloth hangs behind the axis a body turns on
const LIFT = 2.05; // radians: as high as it goes, over the horizontal

const hang = () => ({ back: { x: 0.03, v: 0 }, side: { x: 0, v: 0 } });
export function createCape(seed = 0) {
  return { joints: JOINTS.map(hang), twist: { x: 0, v: 0 }, y: null, vy: 0, ay: 0, clock: seed * 1.7, gust: 0 };
}
export function resetCape(cape) {
  for (const { back, side } of cape.joints) back.x = back.v = side.x = side.v = 0;
  cape.twist.x = cape.twist.v = cape.vy = cape.ay = cape.gust = 0;
  cape.y = null;
}

function blow(cape, dt, motion) {
  const { velF, velR, accF, accR, yawRate, y } = motion;
  // A respawn, a lift or a correction from the network is not a fall.
  const rise = y == null || cape.y == null || Math.abs(y - cape.y) > 1.6 ? 0 : (y - cape.y) / dt;
  cape.y = y ?? null;
  const before = cape.vy;
  cape.vy = damp(cape.vy, clamp(rise, -13, 8), 14, dt);
  cape.ay = damp(cape.ay, clamp((cape.vy - before) / dt, -30, 30), 16, dt);

  const ax = -velF, ay = -cape.vy, az = -velR - yawRate * ARM; // the air, as the cloth meets it
  const speed = Math.hypot(ax, ay, az), push = 0.9 + 0.38 * speed;
  cape.gust = damp(cape.gust, clamp(speed / 6, 0, 1.2), 6, dt);
  cape.clock += dt * (2.2 + 15 * Math.min(1, cape.gust));
  const fx = ax * push - accF * 0.62 - yawRate * yawRate * ARM * 0.5;
  const fy = ay * push - cape.ay * 0.3;
  const fz = az * push - accR * 0.55;
  const { floor = 0 } = motion;
  JOINTS.forEach((joint, n) => {
    const { back, side } = cape.joints[n];
    const down = GRAVITY - fy * joint.wind;
    // Coming down, it goes up behind the shoulders and not over the face.
    const behind = Math.max(-fx * joint.wind, 0.3 * Math.max(0, fy) * joint.wind);
    let to = Math.min(LIFT, Math.atan2(-fx > 0 || fy > 0 ? behind : -fx * joint.wind, down));
    if (to < 0) to *= 0.4; // the legs are in the way
    springTo(back, Math.max(to, floor * joint.floor, 0.025), joint.w, joint.z, dt);
    springTo(side, clamp(Math.atan2(fz * joint.wind, Math.hypot(down, behind)), -0.85, 0.85), joint.w, joint.z + 0.06, dt);
  });
  cape.twist.v -= yawRate * dt * 5.5; // it keeps its heading while the body turns under it
  springTo(cape.twist, 0, 7.5, 0.34, dt);
}

const euler = new Euler();
const world = [new Quaternion(), new Quaternion(), new Quaternion(), new Quaternion()];
const inverse = new Quaternion(), none = new Quaternion();

// `motion`: { velF, velR, accF, accR, yawRate, y, phase, moveW, run, prone }, `y` the height of the feet.
export function stepCape(human, dt, motion) {
  const { cape, bones } = human;
  const { pelvis } = bones, { prone, phase, moveW, run } = motion;
  // How far the lowest edge has to swing back to stay off the floor at this hip height.
  const room = clamp((pelvis.position.y + 0.1 - 0.05) / LENGTH, 0, 1);
  const floor = motion.floor = clamp(Math.acos(room) - SLOPE, 0, 1.15);
  if (dt > 0) blow(cape, dt, motion);

  const gust = Math.min(1, cape.gust), calm = 0.13 + 0.87 * gust;
  const stride = Math.sin(phase * Math.PI * 4) * 0.09 * moveW, sway = Math.sin(phase * Math.PI * 2) * (0.05 + 0.05 * run) * moveW;
  euler.setFromQuaternion(pelvis.quaternion, "XYZ");
  const heading = euler.y;
  JOINTS.forEach((joint, n) => {
    const { back, side } = cape.joints[n];
    const wave = Math.sin(cape.clock - joint.lag) * 0.72 + Math.sin(cape.clock * 1.63 - joint.lag * 1.4 + 0.8) * 0.42;
    const depth = Math.min(n, 2) / 2;
    let pitch = back.x + wave * joint.ripple * calm + stride * (0.4 + 0.6 * depth);
    // Thrown forward by a stop it cannot go through the legs: it parts round them instead.
    const parted = clamp(joint.ahead - pitch, 0, 0.6);
    pitch = clamp(pitch, Math.max(joint.ahead, floor * joint.floor * 0.92), LIFT + 0.2);
    const outward = n < 2 ? 0 : (n === 2 ? 1 : -1) * (0.75 * parted + 0.12 * gust);
    const lean = clamp(side.x + outward + sway * (0.3 + 0.7 * depth) + Math.sin(cape.clock * 0.77 - joint.lag) * joint.ripple * 0.5 * calm, -1.1, 1.1);
    const turn = heading + clamp(cape.twist.x, -0.8, 0.8) * (0.35 + 0.65 * depth);
    world[n].setFromEuler(euler.set(-lean, turn, -pitch, "YZX"));
  });
  // From the way each hangs in the open to the turn it takes on the joint above it.
  const chain = [bones.hem, ...bones.cape];
  inverse.copy(pelvis.quaternion).invert();
  chain.forEach((bone, n) => {
    if (n) inverse.copy(world[Math.min(n - 1, 1)]).invert();
    bone.quaternion.copy(inverse).multiply(world[n]);
    if (prone > 0) bone.quaternion.slerp(none, prone); // flat along the back
  });
}

// Whatever moves the body now moves the cloth with it: `weight` of the way back to how it was cut.
export function layCape(human, weight) {
  for (const bone of [human.bones.hem, ...human.bones.cape]) bone.quaternion.slerp(none, clamp(weight, 0, 1));
}
