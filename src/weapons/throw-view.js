// The throw as the player sees it: the gun drops (weapon.js lowers it while the hands are busy), the
// free arm brings the grenade up in front of the chest, the gun hand comes over, hooks a finger into
// the ring and tears it out; then the arm goes back beside the head, whips forward and follows
// through, and the view leans back and snaps down with it. The pose is a plain function of the
// throw's phase so it can be tested without a scene; nothing here touches the legs.
import { Group, Mesh, Vector3 } from "../vendor/three-r180.js";
import { zc } from "../core/config.js";
import { damp } from "../core/math.js";
import { BOUNTY } from "../match/bounty-config.js";
import { operatorMaterial } from "../enemies/operator-mesh.js";
import { SHAPES, crookPoint, faceHand, fitGrip, holdAt, surfacePoints } from "./hand-pose.js";
import { RING_AT, grenadeGeometry, ringGeometry } from "./grenade-model.js";
import { aimLineArm, createLineArm, dressLineArm } from "./linearms.js";

// Hand positions in camera space (x right, y up, -z ahead) and the view's lean at each: [pitch, yaw, roll].
const KEYS = {
  rest: { hand: [-0.3, -0.56, -0.24], view: [0, 0, 0] },
  hold: { hand: [-0.062, -0.128, -0.4], view: [-0.012, 0.004, 0.006] },
  torn: { hand: [-0.112, -0.118, -0.39], view: [-0.004, 0.012, -0.012] },
  cock: { hand: [-0.24, 0.03, -0.42], view: [0.016, 0.012, -0.034] },
  swing: { hand: [-0.03, 0.07, -0.64], view: [-0.046, -0.014, 0.026] },
  follow: { hand: [0.12, -0.3, -0.5], view: [-0.02, -0.004, 0.012] },
};
// Shares of the wind-up: the grenade is up, a finger is in the ring, the ring is out, the arm is
// back; what is left is the whip forward.
export const PIN_SHARE = BOUNTY.throwables.motion.pin;
export const COCK_SHARE = 0.7;
const HELD_UP = 0.24, HOOKED = 0.28, TORN = PIN_SHARE + 0.07, AWAY = PIN_SHARE + 0.12, GONE = 0.78;
const ELBOW = [-0.46, -0.52, 0.06], GUN_ELBOW = [0.44, -0.5, 0.0];
// The gun hand: where it comes from and goes back to, and where the pull ends.
const GUN_REST = [0.34, -0.58, -0.24], PULLED = [0.17, -0.055, -0.3];
// The grenade held up: fingers to the right, the palm to the eye. The other hand's finger comes in
// from the right (its own space is mirrored).
const SHOW = faceHand([0.9, 0.2, -0.38], [-0.36, 0.1, -0.93]);
const HOOK = faceHand([0.86, 0.12, -0.5], [-0.42, 0.62, -0.66]);

const outCubic = (u) => 1 - (1 - u) ** 3;
const inCubic = (u) => u ** 3;
const inOut = (u) => u * u * (3 - 2 * u);
const unit = (u) => Math.max(0, Math.min(1, u));

function blend(out, a, b, w) {
  for (let i = 0; i < 3; i++) {
    out.hand[i] = a.hand[i] + (b.hand[i] - a.hand[i]) * w;
    out.view[i] = a.view[i] + (b.view[i] - a.view[i]) * w;
  }
  return out;
}

// phase: "windup" | "stagger" | "recovery"; u: 0..1 through that phase.
// Returns { hand: [x, y, z], view: [pitch, yaw, roll], held, follow, reach, pull }
//   held    while the grenade is still in the hand
//   follow  0 the grenade is held up to be seen, 1 the hand goes on in line with the forearm
//   reach   0 the gun hand is on the gun, 1 it is at the ring
//   pull    0 the ring is in, 1 as far away as it is torn
export function throwPose(phase, u, out = { hand: [0, 0, 0], view: [0, 0, 0] }) {
  u = unit(u);
  out.held = phase === "windup";
  out.follow = out.held ? inOut(unit((u - PIN_SHARE) / (COCK_SHARE - PIN_SHARE))) : 1;
  out.reach = out.held ? inOut(unit((u - 0.03) / (HOOKED - 0.03))) * (1 - inOut(unit((u - AWAY) / (GONE - AWAY)))) : 0;
  out.pull = out.held ? outCubic(unit((u - PIN_SHARE) / (AWAY - PIN_SHARE))) : 1;
  if (phase === "windup") {
    if (u < HELD_UP) return blend(out, KEYS.rest, KEYS.hold, outCubic(u / HELD_UP));
    if (u < PIN_SHARE) return blend(out, KEYS.hold, KEYS.torn, -0.12 * inOut((u - HELD_UP) / (PIN_SHARE - HELD_UP))); // it takes the strain
    if (u < TORN) return blend(out, KEYS.hold, KEYS.torn, -0.12 + 1.12 * outCubic((u - PIN_SHARE) / (TORN - PIN_SHARE)));
    if (u < COCK_SHARE) return blend(out, KEYS.torn, KEYS.cock, inOut((u - TORN) / (COCK_SHARE - TORN)));
    return blend(out, KEYS.cock, KEYS.swing, inCubic((u - COCK_SHARE) / (1 - COCK_SHARE)));
  }
  if (phase === "stagger") return blend(out, KEYS.swing, KEYS.follow, outCubic(u));
  if (phase === "recovery") return blend(out, KEYS.follow, KEYS.rest, inOut(u));
  return blend(out, KEYS.rest, KEYS.rest, 0);
}

// Where a throw in progress is inside its current phase.
export function throwPhaseTime(current) {
  if (!current) return 0;
  const { windup, stagger, recovery } = current.timeline;
  if (current.phase === "windup") return unit(current.t / windup);
  if (current.phase === "stagger") return unit((current.t - windup) / stagger);
  return unit((current.t - windup - stagger) / recovery);
}

export function createThrowView(context) {
  const root = new Group();
  root.name = "throw-view";
  const arm = createLineArm("left"), gunArm = createLineArm("right");
  const rigid = operatorMaterial("rigid"), ring = ringGeometry();
  const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  const held = new Group(), grenades = {}, curls = {};
  // Each lies in the palm with the fingers closed on it as far as it lets them.
  for (const kind of ["frag", "flashbang"]) {
    const grenade = grenades[kind] = new Group(), body = new Mesh(grenadeGeometry(kind), rigid), pin = new Mesh(ring, rigid);
    pin.position.fromArray(RING_AT[kind]);
    grenade.add(body, pin);
    held.add(grenade);
    grenade.position.set(-0.004, 0, -0.012);
    const grip = fitGrip(surfacePoints(body, held, [[0, 0, -0.012]]), [0, 0, 0], { point: [0, 0, -1], back: [0, 1, 0], thumb: 0.4, reach: 0.06 });
    grenade.position.y = -grip.offset.y;
    grenade.userData.pin = pin;
    curls[kind] = grip.curl;
  }
  // The gun hand, a finger through the ring. Once it is out the ring goes with it.
  const hook = holdAt({ turn: HOOK.clone(), offset: new Vector3() }, crookPoint(SHAPES.ring));
  gunArm.userData.pose.follow = 0;
  gunArm.userData.pose.turn.copy(hook.turn);
  gunArm.userData.pose.offset.copy(hook.offset);
  gunArm.userData.pose.curl.set(SHAPES.ring);
  const torn = new Mesh(ring, rigid);
  torn.position.copy(crookPoint(SHAPES.ring));
  torn.rotation.set(0.5, 0.4, 1.1);
  gunArm.userData.palm.add(torn);
  arm.userData.palm.add(held);
  root.add(arm, gunArm);
  root.visible = false;
  root.traverse((object) => {
    object.layers.set(zc);
    object.frustumCulled = false;
    object.castShadow = object.receiveShadow = false;
  });
  context.camera.add(root);

  const pose = { hand: [0, 0, 0], view: [0, 0, 0] };
  const elbow = new Vector3(), at = new Vector3(), from = new Vector3().fromArray(GUN_REST), end = new Vector3().fromArray(PULLED);
  arm.userData.pose.turn.copy(SHOW);
  const kick = [0, 0, 0];
  let sinceOpen = 0;

  function lean(dt, target) {
    const view = context.player?.viewKick;
    for (let i = 0; i < 3; i++) kick[i] = damp(kick[i], calm.matches ? 0 : target[i], 26, dt);
    if (view) [view.pitch, view.yaw, view.roll] = kick;
  }

  return {
    root,
    setArmKit(kit) {
      dressLineArm(arm, kit);
      dressLineArm(gunArm, kit);
    },
    // current: the throw in progress (src/weapons/throw-action.js), or null.
    update(dt, current) {
      if (!current) {
        root.visible = false;
        lean(dt, KEYS.rest.view);
        return;
      }
      throwPose(current.phase, throwPhaseTime(current), pose);
      root.visible = true;
      arm.position.fromArray(pose.hand);
      // It leaves as the fingers fly open.
      arm.userData.pose.follow = pose.follow;
      const { curl } = arm.userData.pose, shut = curls[current.kind] || curls.flashbang, open = pose.held ? 0 : 1 - Math.exp(-(sinceOpen += dt) * 40);
      if (pose.held) sinceOpen = 0;
      for (let i = 0; i < curl.length; i++) curl[i] = shut[i] + (SHAPES.open[i] - shut[i]) * open;
      aimLineArm(arm, elbow.fromArray(ELBOW));
      held.visible = pose.held;
      const grenade = current.kind === "frag" ? grenades.frag : grenades.flashbang;
      grenades.frag.visible = grenade === grenades.frag;
      grenades.flashbang.visible = grenade === grenades.flashbang;
      const out = pose.pull > 0;
      grenade.userData.pin.visible = !out;
      torn.visible = out;
      gunArm.visible = pose.reach > 0.001;
      if (gunArm.visible) {
        // At the ring, wherever the other hand has it; then away with it.
        const { palm } = arm.userData;
        at.copy(grenade.position).add(grenade.userData.pin.position).applyQuaternion(palm.quaternion).add(palm.position).add(arm.position);
        at.lerp(end, pose.pull);
        gunArm.position.lerpVectors(from, at, pose.reach);
        aimLineArm(gunArm, elbow.fromArray(GUN_ELBOW));
      }
      lean(dt, pose.view);
    },
    reset() {
      root.visible = false;
      kick.fill(0);
      const view = context.player?.viewKick;
      if (view) view.pitch = view.yaw = view.roll = 0;
    },
  };
}
