// The fingers of a first-person hand: where their joints are, the shapes they take, and how they
// close on a real thing.
//
// A hand lives in its arm's own space, metres: -Z towards the finger tips, +Y the back of the hand,
// +X the thumb. Its origin is the middle of what it holds. The right hand is this one mirrored, so
// everything here is written once, for the left.
//
// A pose is { turn, offset, curl }: which way the hand faces, how far its origin stands off the
// thing it was fitted to, and four angles for each finger: [spread, knuckle, middle, tip], radians,
// 0 straight, positive closing. `turn: null` lets the hand go on in line with the forearm.
import { Matrix4, Quaternion, Vector3 } from "../vendor/three-r180.js";

export const WRIST = 0.066; // from the origin back to the wrist
export const PALM = 0.004;  // the palm's skin stands this far over the origin
export const FINGERS = ["thumb", "index", "middle", "ring", "little"];
// base: the first joint. length and radius of each bone. rest: the way it points when straight.
export const LAYOUT = [
  { base: [0.03, 0.007, 0.024], length: [0.037, 0.03, 0.025], radius: [0.0135, 0.0115, 0.01], rest: [0.62, -0.2, -0.76] },
  { base: [0.029, 0.017, -0.032], length: [0.041, 0.026, 0.021], radius: [0.0105, 0.0095, 0.0083], rest: [0, 0, -1] },
  { base: [0.0095, 0.019, -0.036], length: [0.045, 0.029, 0.022], radius: [0.011, 0.0098, 0.0086], rest: [0, 0, -1] },
  { base: [-0.0105, 0.018, -0.034], length: [0.041, 0.027, 0.021], radius: [0.0106, 0.0095, 0.0083], rest: [0, 0, -1] },
  { base: [-0.0285, 0.015, -0.027], length: [0.032, 0.021, 0.018], radius: [0.0094, 0.0085, 0.0075], rest: [0, 0, -1] },
];
const OPEN = [0, -0.1, 0.02, 0.02], CLOSED = [0, 1.5, 1.75, 1.15];
const THUMB_OPEN = [0.5, -0.15, 0.02, 0.02], THUMB_CLOSED = [0.5, 0.75, 0.95, 0.95];
const AXIS_X = new Vector3(1, 0, 0), AXIS_Y = new Vector3(0, 1, 0), AXIS_Z = new Vector3(0, 0, 1);
const THUMB_WAY = new Vector3(...LAYOUT[0].rest).normalize();
// It closes across the palm, towards the first two fingers.
const THUMB_AXIS = THUMB_WAY.clone().cross(new Vector3(-0.75, -0.45, -0.5)).normalize();
const turnA = new Quaternion(), turnB = new Quaternion();

// The rotation of joint `j` of finger `f` for the four angles at curl[at…].
export function jointTurn(f, j, curl, at, out) {
  if (f) {
    out.setFromAxisAngle(AXIS_X, -curl[at + 1 + j]);
    return j ? out : out.premultiply(turnA.setFromAxisAngle(AXIS_Y, curl[at]));
  }
  out.setFromAxisAngle(THUMB_AXIS, curl[at + 1 + j]);
  // the thumb's spread is its swing under the palm, opposite the fingers
  return j ? out : out.premultiply(turnA.setFromAxisAngle(AXIS_Z, -curl[at]));
}

const fill = (thumb, ...fingers) => Float32Array.from([thumb, ...fingers].flat());
// Shapes that hold nothing, or nothing worth measuring.
export const SHAPES = {
  // on its way to something: the fingers are out before they get there
  open: fill([0.15, -0.2, 0.05, 0.05], [-0.17, -0.12, 0.2, 0.12], [-0.03, -0.1, 0.22, 0.14], [0.1, -0.06, 0.26, 0.16], [0.24, -0.02, 0.3, 0.18]),
  loose: fill([0.45, 0.1, 0.25, 0.2], [-0.06, 0.35, 0.5, 0.3], [-0.01, 0.45, 0.6, 0.35], [0.03, 0.55, 0.68, 0.4], [0.08, 0.62, 0.72, 0.42]),
  flat: fill([0.1, 0.05, 0.05, 0], [-0.03, 0.02, 0.1, 0.06], [0, 0.02, 0.1, 0.06], [0.01, 0.03, 0.12, 0.07], [0.03, 0.05, 0.14, 0.08]),
  fist: fill([0.95, 0.45, 0.7, 0.55], [0, 1.4, 1.6, 0.9], [0, 1.42, 1.62, 0.92], [0, 1.45, 1.64, 0.94], [0, 1.48, 1.65, 0.95]),
  // two fingers round a handle, the thumb laid along it
  hook: fill([0.3, 0.1, 0.35, 0.2], [-0.02, 0.5, 1.35, 0.75], [0, 0.55, 1.38, 0.78], [0.02, 0.75, 1.45, 0.8], [0.05, 0.95, 1.5, 0.85]),
  // the first finger through a ring, the others out of the way
  ring: fill([0.7, 0.3, 0.55, 0.4], [-0.04, 0.3, 1.3, 0.8], [0, 1.25, 1.5, 0.88], [0, 1.4, 1.6, 0.92], [0, 1.46, 1.64, 0.95]),
  pinch: fill([0.85, 0.28, 0.3, 0.2], [0.02, 0.85, 0.7, 0.35], [0, 0.95, 0.85, 0.45], [0.02, 1.15, 1.15, 0.6], [0.05, 1.25, 1.25, 0.7]),
};

// Rotation of a hand whose fingers point along `point` with its back towards `back`.
const px = new Vector3(), py = new Vector3(), pz = new Vector3(), basis = new Matrix4();
export function faceHand(point, back, out = new Quaternion()) {
  pz.fromArray(point).normalize().negate();
  py.fromArray(back);
  py.addScaledVector(pz, -py.dot(pz)).normalize();
  px.crossVectors(py, pz);
  return out.setFromRotationMatrix(basis.makeBasis(px, py, pz));
}

// The three bones of a finger for its angles: seven numbers a bone would do, but the ends are all the
// fit needs. ends: Vector3[4], the base and the far end of each bone.
const joint = new Quaternion(), step = new Vector3();
function fingerEnds(f, curl, ends) {
  const { base, length } = LAYOUT[f];
  ends[0].fromArray(base);
  joint.identity();
  for (let j = 0; j < 3; j++) {
    joint.multiply(jointTurn(f, j, curl, 0, turnB));
    step.copy(f ? AXIS_Z : THUMB_WAY).multiplyScalar(f ? -length[j] : length[j]).applyQuaternion(joint);
    ends[j + 1].copy(ends[j]).add(step);
  }
}

// Where finger and thumb meet, and the crook of the first two fingers: in the hand's own space.
const tips = Array.from({ length: 2 }, () => Array.from({ length: 4 }, () => new Vector3()));
export function pinchPoint(curl, out = new Vector3()) {
  tips.forEach((ends, f) => fingerEnds(f, curl.subarray(f * 4, f * 4 + 4), ends));
  return out.addVectors(tips[0][3], tips[1][3]).multiplyScalar(0.5);
}
export function crookPoint(curl, out = new Vector3()) {
  fingerEnds(1, curl.subarray(4, 8), tips[1]);
  return out.addVectors(tips[1][1], tips[1][2]).multiplyScalar(0.5).add(step.set(-0.01, -0.004, 0.017));
}
// Moves the hand so that `point` of it lies at `at`, off what the pose is measured from.
export function holdAt(pose, point, at = [0, 0, 0]) {
  pose.offset.copy(point).applyQuaternion(pose.turn).negate();
  pose.offset.x += at[0];
  pose.offset.y += at[1];
  pose.offset.z += at[2];
  return pose;
}

// The thumb's four angles that put its tip at `at` (the hand's own space), bent no more than it has
// to be. Found by trying, coarse steps then fine: it is asked for once, when something is built.
const THUMB_LIMITS = [[-0.9, 1.2], [-0.6, 0.9], [0, 1.2], [-0.15, 1]];
export function reachThumb(at, from = [0, 0, 0.3, 0.2]) {
  const best = [...from], ends = tips[0];
  const miss = angles => {
    fingerEnds(0, angles, ends);
    return ends[3].distanceTo(at) + 0.0012 * (angles[1] ** 2 + angles[2] ** 2 + angles[3] ** 2);
  };
  let least = miss(best);
  for (let size = 0.4; size > 0.01; size *= 0.6) {
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < 4; i++) for (const way of [-size, size]) {
        const was = best[i];
        best[i] = Math.max(THUMB_LIMITS[i][0], Math.min(THUMB_LIMITS[i][1], was + way));
        const now = miss(best);
        if (now < least - 1e-6) { least = now; again = true; } else best[i] = was;
      }
    }
  }
  return best;
}

const ab = new Vector3(), ap = new Vector3();
function touches(points, a, b, reach) {
  ab.subVectors(b, a);
  const span = ab.lengthSq(), limit = reach * reach;
  for (const p of points) {
    ap.subVectors(p, a);
    const u = Math.max(0, Math.min(1, ap.dot(ab) / span));
    if (ap.addScaledVector(ab, -u).lengthSq() < limit) return true;
  }
  return false;
}

// Closes a hand on a surface: `points` lie all over it, in the arm's space. The hand comes in along
// its own palm until that meets something, then each finger closes joint by joint, each joint
// stopping when what lies beyond it touches. So a thick guard, a thin magazine and a sloping grip
// all get the hand they need, and none of the guns has a table of angles.
export function fitGrip(points, anchor, { point, back, thumb = 0.6, reach = 0.03, tight = 0 }) {
  const turn = faceHand(point, back), inverse = turn.clone().invert();
  const at = new Vector3().fromArray(anchor);
  const local = [];
  for (const p of points) {
    const q = p.clone().sub(at).applyQuaternion(inverse);
    if (q.lengthSq() < 0.13 ** 2) local.push(q);
  }
  // Under the palm: how far up does it come? Not from further than a hand would shift for it.
  let top = -Infinity;
  for (const { x, y, z } of local) if (Math.abs(x) < 0.03 && z > -0.03 && z < 0.034 && y < reach && y > top) top = y;
  const lift = Number.isFinite(top) ? Math.max(-0.05, top) - PALM - tight : 0;
  for (const p of local) p.y -= lift;
  const curl = new Float32Array(20), ends = Array.from({ length: 4 }, () => new Vector3());
  for (let f = 0; f < 5; f++) {
    const { length, radius } = LAYOUT[f];
    const open = f ? OPEN : THUMB_OPEN, closed = f ? CLOSED : THUMB_CLOSED;
    const angles = Float32Array.from(open);
    if (!f) angles[0] = thumb;
    const span = length[0] + length[1] + length[2] + 0.02, root = new Vector3().fromArray(LAYOUT[f].base);
    const near = local.filter(p => p.distanceTo(root) < span);
    for (let j = 0; j < 3; j++) {
      for (let a = open[j + 1]; a <= closed[j + 1]; a += 0.06) {
        angles[j + 1] = a;
        fingerEnds(f, angles, ends);
        let hit = false;
        for (let k = j; k < 3 && !hit; k++) hit = touches(near, ends[k], ends[k + 1], radius[k] * 0.92);
        if (hit) break;
      }
    }
    curl.set(angles, f * 4);
  }
  return { turn, offset: new Vector3(0, lift, 0).applyQuaternion(turn), curl };
}

// Points all over the triangles of `object` that lie within `reach` of one of `around`: [[x, y, z]].
// In the space of `space`, x turned over for the right hand. A big triangle gets as many as it needs.
const ta = new Vector3(), tb = new Vector3(), tc = new Vector3();
export function surfacePoints(target, space, around, { mirrored = false, reach = 0.13, spacing = 0.009 } = {}) {
  space.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(space.matrixWorld).invert(), matrix = new Matrix4();
  const spots = around.map(p => new Vector3().fromArray(p)), points = [];
  const close = (p, more = 0) => spots.some(spot => spot.distanceToSquared(p) < (reach + more) ** 2);
  const seen = new Set(), q = new Vector3();
  target.traverse(object => {
    const { position } = object.geometry?.attributes ?? {};
    if (!object.isMesh || object.isSkinnedMesh || !position) return;
    const { index } = object.geometry, count = index ? index.count : position.count;
    matrix.multiplyMatrices(inverse, object.matrixWorld);
    for (let i = 0; i < count; i += 3) {
      const [a, b, c] = [ta, tb, tc].map((v, k) => v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(matrix));
      const long = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      if (!close(a, long)) continue;
      const n = Math.min(60, Math.ceil(long / spacing));
      for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) {
        q.set(0, 0, 0).addScaledVector(a, u / n).addScaledVector(b, w / n).addScaledVector(c, (n - u - w) / n);
        if (!close(q)) continue;
        // one in each small cube is enough
        const key = (Math.round(q.x / 0.005) + 512) * 1048576 + (Math.round(q.y / 0.005) + 512) * 1024 + Math.round(q.z / 0.005) + 512;
        if (seen.has(key)) continue;
        seen.add(key);
        points.push(mirrored ? new Vector3(-q.x, q.y, q.z) : q.clone());
      }
    }
  });
  return points;
}

// A shape as a pose: hanging in line with the forearm unless it is told which way to face.
export function shapePose(name, point, back) {
  return { turn: point ? faceHand(point, back) : null, offset: new Vector3(), curl: SHAPES[name] };
}

const unit = v => Math.max(0, Math.min(1, v));
const ease = u => u * u * (3 - 2 * u);
// Puts the hand of `arm` `u` of the way from one pose to the next. The fingers do not move as one:
// closing, the little finger leads and the index comes last; opening, the other way about.
const LAG = [0.16, 0.22, 0.12, 0.06, 0];
export function blendHand(arm, from, to, u) {
  const { pose } = arm.userData, all = ease(unit(u));
  pose.offset.lerpVectors(from.offset, to.offset, all);
  // `follow`: how much of the way it faces is the forearm's own.
  if (from.turn && to.turn) pose.turn.slerpQuaternions(from.turn, to.turn, all);
  else if (from.turn || to.turn) pose.turn.copy(from.turn || to.turn);
  pose.follow = (from.turn ? 0 : 1 - all) + (to.turn ? 0 : all);
  for (let f = 0; f < 5; f++) {
    const closing = to.curl[f * 4 + 2] >= from.curl[f * 4 + 2];
    const late = closing ? LAG[f] : 0.22 - LAG[f], w = ease(unit((u - late) / 0.78));
    for (let k = f * 4; k < f * 4 + 4; k++) pose.curl[k] = from.curl[k] + (to.curl[k] - from.curl[k]) * w;
  }
}

export function setHand(arm, pose) {
  blendHand(arm, pose, pose, 1);
}

// keys: [[t, position, pose], …] with t rising; a key without a pose keeps the last one.
export function playHand(arm, keys, t) {
  let from = null, to = null;
  for (const key of keys) {
    if (!key[2]) continue;
    if (key[0] <= t) from = key;
    else { to = key; break; }
  }
  if (!from && !to) return;
  from ||= to;
  to ||= from;
  blendHand(arm, from[2], to[2], to === from ? 1 : (t - from[0]) / (to[0] - from[0]));
}
