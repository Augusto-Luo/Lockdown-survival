// The throw as the player sees it: the gun drops (weapon.js lowers it while the hands are busy),
// the free arm comes up beside the head with the grenade, whips forward and follows through, and
// the view leans back and snaps down with it. The pose is a plain function of the throw's phase so
// it can be tested without a scene; nothing here touches the legs.
import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from "../vendor/three-r180.js";
import { zc } from "../core/config.js";
import { damp } from "../core/math.js";
import { SHAPES, fitGrip, surfacePoints } from "./hand-pose.js";
import { aimLineArm, createLineArm, dressLineArm } from "./linearms.js";

// Hand positions in camera space (x right, y up, -z ahead) and the view's lean at each: [pitch, yaw, roll].
const KEYS = {
  rest: { hand: [-0.3, -0.56, -0.24], view: [0, 0, 0] },
  cock: { hand: [-0.24, 0.03, -0.42], view: [0.016, 0.012, -0.034] },
  swing: { hand: [-0.03, 0.07, -0.64], view: [-0.046, -0.014, 0.026] },
  follow: { hand: [0.12, -0.3, -0.5], view: [-0.02, -0.004, 0.012] },
};
// How much of the wind-up is spent bringing the arm up; the rest is the whip forward.
export const COCK_SHARE = 0.6;
const ELBOW = [-0.46, -0.52, 0.06];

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
// Returns { hand: [x, y, z], view: [pitch, yaw, roll], held } - held while the grenade is still in the hand.
export function throwPose(phase, u, out = { hand: [0, 0, 0], view: [0, 0, 0], held: false }) {
  u = unit(u);
  out.held = phase === "windup";
  if (phase === "windup") {
    if (u < COCK_SHARE) return blend(out, KEYS.rest, KEYS.cock, outCubic(u / COCK_SHARE));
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
  const arm = createLineArm("left");
  const grenades = {
    frag: new Group(),
    flashbang: new Group(),
  };
  const dark = new MeshBasicMaterial({ color: 0x3d4a2c }), pale = new MeshBasicMaterial({ color: 0xcfd6c4 });
  const lime = new MeshBasicMaterial({ color: 0xb4ff33 }), ink = new MeshBasicMaterial({ color: 0x14181c });
  const part = (group, geometry, material, y = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.y = y;
    group.add(mesh);
  };
  part(grenades.frag, new SphereGeometry(0.036, 10, 8), dark);
  part(grenades.frag, new CylinderGeometry(0.037, 0.037, 0.012, 10), lime);
  part(grenades.frag, new CylinderGeometry(0.013, 0.013, 0.03, 8), ink, 0.044);
  part(grenades.flashbang, new CylinderGeometry(0.024, 0.024, 0.086, 10), pale);
  part(grenades.flashbang, new CylinderGeometry(0.0255, 0.0255, 0.012, 10), ink, 0.024);
  part(grenades.flashbang, new CylinderGeometry(0.0255, 0.0255, 0.012, 10), ink, -0.024);
  part(grenades.flashbang, new CylinderGeometry(0.012, 0.012, 0.026, 8), ink, 0.054);
  const held = new Group();
  held.add(grenades.frag, grenades.flashbang);
  // Each lies in the palm with the fingers closed on it as far as it lets them.
  const curls = {};
  for (const [kind, grenade] of Object.entries(grenades)) {
    grenade.position.z = -0.012;
    const grip = fitGrip(surfacePoints(grenade, held, [[0, 0, -0.012]]), [0, 0, 0], { point: [0, 0, -1], back: [0, 1, 0], thumb: 0.75, reach: 0.06 });
    grenade.position.y = -grip.offset.y;
    curls[kind] = grip.curl;
  }
  arm.userData.palm.add(held);
  root.add(arm);
  root.visible = false;
  root.traverse((object) => {
    object.layers.set(zc);
    object.frustumCulled = false;
    object.castShadow = object.receiveShadow = false;
  });
  context.camera.add(root);

  const pose = { hand: [0, 0, 0], view: [0, 0, 0], held: false };
  const elbow = new Vector3();
  const kick = [0, 0, 0];
  let sinceOpen = 0;

  function lean(dt, target) {
    const view = context.player?.viewKick;
    for (let i = 0; i < 3; i++) kick[i] = damp(kick[i], target[i], 26, dt);
    if (view) [view.pitch, view.yaw, view.roll] = kick;
  }

  return {
    root,
    setArmKit(kit) {
      dressLineArm(arm, kit);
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
      const { curl } = arm.userData.pose, shut = curls[current.kind] || curls.flashbang, open = pose.held ? 0 : 1 - Math.exp(-(sinceOpen += dt) * 40);
      if (pose.held) sinceOpen = 0;
      for (let i = 0; i < curl.length; i++) curl[i] = shut[i] + (SHAPES.open[i] - shut[i]) * open;
      aimLineArm(arm, elbow.fromArray(ELBOW));
      held.visible = pose.held;
      grenades.frag.visible = current.kind === "frag";
      grenades.flashbang.visible = current.kind !== "frag";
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
