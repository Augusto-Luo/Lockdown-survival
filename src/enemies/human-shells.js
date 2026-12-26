// Procedural bodies (operators and garrison robots, see operator-mesh.js): one
// rigid-skinned mesh each, animated by layered procedural clips (gait, low-ready, shouldered aim, fire, reload,
// melee, stagger, peek, crouch and three death falls). All clips are driven by
// continuous weights so every transition blends instead of popping.
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import {
  Bone,
  BoxGeometry,
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "../vendor/three-r180.js";

import { createGripSolver } from "./human-pose.js";
import {
  FOREARM,
  HUNTER_STYLES,
  OPERATOR_STYLES,
  REST,
  SHIN,
  THIGH,
  UPPER_ARM,
  buildOperatorGeometry,
  buildRifleGeometry,
  operatorDepthMaterial,
  operatorMaterial,
  prewarmBodies,
} from "./operator-mesh.js";

const LOADOUTS = ["m77", "bully", "wstr", "magnum"];
const ARM_REACH = (UPPER_ARM + FOREARM) * 0.985;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (current, target, speed, dt) => current + (target - current) * (1 - Math.exp(-speed * dt));
const smooth = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

let flashGeometry = null;
let flashMaterial = null;

// The stage starts unarmed and mounts a real, independently posed GLB once
// available. The lightweight, single-mesh replicas remain for field actors.
function makeRifle(id = "m77", model = null) {
  const rifle = new Group();
  rifle.name = "human-rifle";
  rifle.userData.weaponId = id;
  let anchors = {};
  if (model) {
    rifle.add(model.root);
    anchors = model.anchors;
  } else if (id) {
    const geometry = buildRifleGeometry(id);
    const mesh = new Mesh(geometry, operatorMaterial("rigid"));
    mesh.castShadow = true;
    rifle.add(mesh);
    anchors = geometry.userData.anchors;
  }
  // createGripSolver yaws the rifle so the view-model -Z barrel points down +X.
  rifle.userData.solveGrip = createGripSolver(rifle, { def: { id }, anchors });
  rifle.userData.aimBase = rifle.quaternion.clone();
  const toOperator = (point = []) => new Vector3(...point).applyQuaternion(rifle.userData.aimBase);
  rifle.userData.foreLocal = toOperator(anchors.fore);
  rifle.userData.magLocal = toOperator(anchors.mag);
  rifle.userData.boltLocal = toOperator(anchors.bolt);
  if (!id || model) return rifle;
  flashGeometry ||= new BoxGeometry(0.07, 0.07, 0.12);
  flashMaterial ||= new MeshBasicMaterial({ color: 0xffd98a });
  const flash = new Mesh(flashGeometry, flashMaterial);
  flash.name = "human-muzzle-flash";
  flash.position.fromArray(anchors.muzzle);
  flash.visible = false;
  rifle.add(flash);
  rifle.userData.flash = flash;
  return rifle;
}

function createSkeleton() {
  const list = [];
  const add = (name, parent, x, y, z) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    if (parent) parent.add(bone);
    list.push(bone);
    return bone;
  };
  const root = add("root", null, 0, 0, 0);
  const pelvis = add("pelvis", root, 0, 0.88, 0);
  const spine = add("spine", pelvis, 0, 0.25, 0);
  const chest = add("chest", spine, 0, 0.27, 0);
  const neck = add("neck", chest, 0, 0.16, 0);
  const head = add("head", neck, 0, 0.1, 0);
  const arms = {};
  // Bone labels keep the historical order (label L sits at +Z); the solver is
  // handed true anatomical sides: R is the firing arm at +Z, L the support arm.
  for (const [label, source, side] of [["R", "L", 1], ["L", "R", -1]]) {
    const upper = add(`upperArm.${source}`, chest, 0, -0.04, side * 0.28);
    const fore = add(`forearm.${source}`, upper, 0, -0.04, side * 0.28);
    const hand = add(`hand.${source}`, fore, 0, -0.04, side * 0.27);
    arms[label] = { upper, fore, hand, side };
  }
  const legs = {};
  for (const [label, side] of [["L", 1], ["R", -1]]) {
    const thigh = add(`thigh.${label}`, pelvis, 0, 0, side * 0.15);
    const shin = add(`shin.${label}`, thigh, 0, -0.43, 0);
    const foot = add(`foot.${label}`, shin, 0, -0.36, 0);
    legs[label] = { thigh, shin, foot, side };
  }
  return { list, root, pelvis, spine, chest, neck, head, arms, legs };
}

function createRigInstance(template) {
  const root = new Group();
  root.name = `human-${template.id}`;
  const body = new Group();
  body.name = "human-body";
  root.add(body);
  const bones = createSkeleton();
  const skin = new SkinnedMesh(buildOperatorGeometry(template.style, template.team), operatorMaterial());
  skin.name = `human-skin-${template.id}`;
  skin.castShadow = true;
  skin.customDepthMaterial = operatorDepthMaterial();
  skin.receiveShadow = false;
  // A fixed bound keeps frustum culling on without re-skinning on the CPU.
  skin.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9);
  skin.add(bones.root);
  skin.bind(new Skeleton(bones.list));
  body.add(skin);
  const rifle = makeRifle(template.unarmed ? null : "m77");
  // The weapon mount follows aim, not the bladed shoulder chain.
  body.add(rifle);
  body.rotation.y = -Math.PI / 2;
  return { root, body, bones, skin, rifle };
}

// Kept async: callers await it during boot, and bodies no longer need any
// download — geometry is generated on first use and cached per archetype.
export async function loadHumanShells() {
  prewarmBodies();
  return [{ id: "operator", style: "raider" }];
}

export function attachHumanShell(rig, template, variant = 0) {
  if (!template) return null;
  rig.mesh.visible = false;
  if (rig.extraMesh) rig.extraMesh.visible = false;
  const human = createOperator(template, variant);
  rig.group.add(human.group);
  rig.human = human;
  return human;
}

export function createOperator(template = { id: "operator", style: "raider" }, variant = 0) {
  const instance = createRigInstance(template);
  const human = {
    group: instance.root,
    body: instance.body,
    bones: instance.bones,
    skin: instance.skin,
    skeleton: instance.skin.skeleton,
    rifle: instance.rifle,
    solveGrip: instance.rifle.userData.solveGrip,
    weaponId: instance.rifle.userData.weaponId,
    style: template.style,
    team: template.team ?? null,
    variant,
    pelvisY: instance.bones.pelvis.position.y,
    headHeight: 1.62,
    phase: (variant * 0.37) % 1,
    clock: variant * 1.73,
    moveW: 0,
    run: 0,
    velF: 0,
    velR: 0,
    dirF: 1,
    dirR: 0,
    lastPos: null,
    lastYaw: 0,
    aim: 0.42,
    recoil: 0,
    crouch: 0,
    reload: 0,
    reloadW: 0,
    melee: 0,
    peek: 0,
    stagger: 0,
    staggerV: 0,
    staggerSide: variant % 2 ? 1 : -1,
    lastHp: null,
    fall: 0,
    deadT: 0,
    deathVariant: 0,
    deathSide: 1,
    deathFrom: null,
    lastReachError: 0,
  };
  human.setWeapon = (weaponId, model = null) => {
    if (weaponId !== null && !model && !LOADOUTS.includes(weaponId)) return;
    if (human.weaponId === weaponId && !model) return;
    const rifle = makeRifle(weaponId, model);
    human.rifle.parent?.remove(human.rifle);
    human.rifle = rifle;
    human.solveGrip = human.rifle.userData.solveGrip;
    human.body.add(human.rifle);
    human.weaponId = weaponId;
  };
  // Swap the look without rebuilding the rig. `team` is a team id or a colour
  // (see buildOperatorGeometry); leave it out to keep the current one.
  human.setStyle = (style, team = human.team) => {
    if (!style || (human.style === style && human.team === team)) return;
    human.style = style;
    human.team = team;
    human.skin.geometry = buildOperatorGeometry(style, team);
  };
  return human;
}

// --- allocation-free solver scratch -----------------------------------------
const DOWN = new Vector3(0, -1, 0);
const ARM_REST = { 1: new Vector3(0, -0.04, 0.28).normalize(), [-1]: new Vector3(0, -0.04, -0.28).normalize() };
const vAxis = new Vector3();
const vBend = new Vector3();
const vElbow = new Vector3();
const vTip = new Vector3();
const vTarget = new Vector3();
const vPole = new Vector3();
const vTmp = new Vector3();
const vTmp2 = new Vector3();
const vChest = new Vector3();
const vPelvis = new Vector3();
const vMount = new Vector3();
const vGrip = new Vector3();
const vSupport = new Vector3();
const vBelt = new Vector3();
const qPelvisInv = new Quaternion();
const qChest = new Quaternion();
const qChestInv = new Quaternion();
const qMount = new Quaternion();
const qLower = new Quaternion();
const qFoot = new Quaternion();
const qTmp = new Quaternion();
const mountEuler = new Euler(0, 0, 0, "YZX");
const footEuler = new Euler();

// Two-bone IK in the parent joint's local space. `pole` is a bend direction.
// Writes the first bone's local rotation and the second bone's rotation
// relative to it; returns how far the target sat beyond full extension.
export function solveLimb(upperOut, lowerOut, origin, target, pole, l1, l2, rest1, rest2) {
  vAxis.copy(target).sub(origin);
  const requested = vAxis.length();
  const distance = clamp(requested, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  if (requested > 1e-6) vAxis.multiplyScalar(1 / requested);
  else vAxis.copy(rest1);
  const along = (l1 * l1 + distance * distance - l2 * l2) / (2 * distance);
  const height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  vBend.copy(pole).addScaledVector(vAxis, -pole.dot(vAxis));
  if (vBend.lengthSq() < 1e-8) vBend.set(vAxis.y, -vAxis.x, 0.01);
  vBend.normalize();
  vElbow.copy(vAxis).multiplyScalar(along).addScaledVector(vBend, height);
  vTip.copy(vAxis).multiplyScalar(distance).sub(vElbow).normalize();
  vElbow.normalize();
  upperOut.setFromUnitVectors(rest1, vElbow);
  qLower.setFromUnitVectors(rest2, vTip);
  lowerOut.copy(upperOut).invert().multiply(qLower);
  return Math.max(0, requested - l1 - l2);
}

// One leg of the gait cycle. Stance drags the foot backwards at ground speed
// (no sliding); swing lifts and carries it forward. Returns values in `out`.
export function gaitFoot(out, phase, stanceFraction, stride, lift) {
  const p = ((phase % 1) + 1) % 1;
  if (p < stanceFraction) {
    const u = p / stanceFraction;
    out.along = stride * (0.5 - u);
    out.lift = 0;
    out.pitch = lerp(0.16, -0.2, u);
  } else {
    const u = (p - stanceFraction) / (1 - stanceFraction);
    const eased = u * u * (3 - 2 * u);
    out.along = stride * (eased - 0.5);
    out.lift = Math.sin(Math.PI * u) * lift;
    out.pitch = lerp(-0.55, 0.22, eased);
  }
  return out;
}

const foot = { along: 0, lift: 0, pitch: 0 };
const NO_ANIM = Object.freeze({});
const RELOAD_KEYS = [0, 0.14, 0.3, 0.5, 0.68, 0.76, 0.9, 1];

function trackEnemyMotion(human, dt, enemy) {
  const pos = enemy.pos;
  const yaw = enemy.yaw || 0;
  let forward = 0, right = 0, yawRate = 0;
  if (pos && human.lastPos && dt > 1e-4) {
    const dx = pos.x - human.lastPos.x, dz = pos.z - human.lastPos.z;
    if (dx * dx + dz * dz < 9) {
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      forward = (dx * sin + dz * cos) / dt;
      right = (-dx * cos + dz * sin) / dt;
      yawRate = Math.atan2(Math.sin(yaw - human.lastYaw), Math.cos(yaw - human.lastYaw)) / dt;
    }
  } else if (!pos) forward = enemy.speed || 0;
  if (pos) (human.lastPos ||= new Vector3()).copy(pos);
  human.lastYaw = yaw;
  human.velF = damp(human.velF, forward, 12, dt);
  human.velR = damp(human.velR, right, 12, dt);
  return yawRate;
}

function resetAfterRespawn(human, enemy) {
  human.deadT = 0;
  human.fall = 0;
  human.deathFrom = null;
  human.lastPos = null;
  human.velF = human.velR = human.moveW = human.run = 0;
  human.stagger = human.staggerV = 0;
  human.lastHp = enemy.hp ?? null;
  human.rifle.visible = true;
  human.bones.pelvis.position.x = 0;
  human.bones.pelvis.position.z = 0;
  human.bones.spine.rotation.set(0, 0, 0);
}

export function syncHumanLook(human, enemy) {
  // Look: an explicit `enemy.look = { style, team }` wins; a hunter wears its
  // operator look in its team's colour; the garrison wears its grade.
  const hunter = enemy.hunter;
  if (enemy.look) human.setStyle(enemy.look.style, enemy.look.team);
  else if (hunter) human.setStyle(OPERATOR_STYLES[hunter.character] ? hunter.character : HUNTER_STYLES[hunter.archetype] || "vanguard", hunter.team);
  else if (enemy.archetype) human.setStyle(enemy.archetype);
}

export function updateHumanShell(human, dt, enemy) {
  if (!human) return;
  syncHumanLook(human, enemy);
  const { bones } = human;
  const flash = human.rifle.userData.flash;
  if (!enemy.alive) {
    if (flash) flash.visible = false;
    updateDeath(human, dt, enemy);
    return;
  }
  if (human.deadT > 0) resetAfterRespawn(human, enemy);
  const anim = enemy.anim || NO_ANIM;
  human.clock += dt;

  // --- inputs -> smoothed clip weights -------------------------------------
  const yawRate = trackEnemyMotion(human, dt, enemy);
  const speed = Math.hypot(human.velF, human.velR);
  if (speed > 0.12) {
    human.dirF = damp(human.dirF, human.velF / speed, 14, dt);
    human.dirR = damp(human.dirR, human.velR / speed, 14, dt);
  }
  const run = (human.run = damp(human.run, smooth(2.4, 4.6, speed), 8, dt));
  const turning = Math.min(1, Math.abs(yawRate) * 0.4);
  human.moveW = damp(human.moveW, clamp(Math.max(speed / 0.55, turning * 0.7), 0, 1), 10, dt);
  const moveW = human.moveW;

  const engaged = enemy.mode === "engage";
  const sprinting = anim.sprint ?? (!engaged && run > 0.5);
  const reloadT = clamp(anim.reload || 0, 0, 1);
  human.reloadW = damp(human.reloadW, reloadT > 0 ? 1 : 0, 12, dt);
  if (reloadT > 0) human.reload = reloadT;
  const aimTarget = reloadT > 0 ? 0.5 : engaged ? 1 : sprinting ? 0.16 : 0.42;
  const aim = (human.aim = damp(human.aim, aimTarget, engaged ? 9 : 6, dt));
  human.recoil = Math.max(0, Math.max(human.recoil, enemy.flare || 0) - dt * 9);
  const recoil = human.recoil;
  const crouch = (human.crouch = damp(human.crouch, clamp(anim.crouch || 0, 0, 1), 9, dt));
  human.peek = damp(human.peek, clamp(anim.peek || 0, -1, 1), 9, dt);
  const peek = human.peek;
  const meleeTarget = enemy.es === "wind" ? -1 : enemy.es === "lunge" ? 1 : Math.max(anim.melee || 0, 0);
  human.melee = damp(human.melee, meleeTarget, enemy.es === "lunge" ? 30 : 14, dt);
  const melee = human.melee;

  // Hits kick a critically damped spring; the AI may add its own stagger.
  if (human.lastHp != null && enemy.hp < human.lastHp - 0.5) {
    human.staggerV += clamp((human.lastHp - enemy.hp) / 34, 0.25, 1.1) * 13;
    human.staggerSide = -human.staggerSide;
  }
  human.lastHp = enemy.hp ?? null;
  human.staggerV += (-95 * human.stagger - 13 * human.staggerV) * dt;
  human.stagger = clamp(human.stagger + human.staggerV * dt, -0.2, 1.2);
  const stagger = Math.max(human.stagger, anim.stagger || 0);

  // --- gait ---------------------------------------------------------------
  const stanceFraction = lerp(0.62, 0.4, run);
  const stride = lerp(0.3, 0.62, clamp(speed / 1.8, 0, 1)) + 0.34 * run;
  const cadence = Math.max(speed > 0.08 ? (stanceFraction * speed) / stride : 0, turning * 1.5);
  human.phase = (human.phase + dt * cadence) % 1;
  const phase = human.phase;
  const liftHeight = 0.07 + 0.14 * run;
  const breath = Math.sin(human.clock * 1.7);
  const forwardness = human.dirF * moveW;

  // --- pelvis -------------------------------------------------------------
  const bob = moveW * (0.016 + 0.032 * run) * Math.cos(2 * TAU * (phase - stanceFraction / 2));
  const drop = 0.05 * moveW + 0.05 * run + 0.37 * crouch + 0.05 * stagger + 0.03 * Math.max(0, melee);
  const pelvisPitch = -(0.05 * moveW + 0.2 * run) * human.dirF - 0.16 * crouch - 0.12 * Math.max(0, melee);
  const blade = 0.28 * clamp(aim, 0, 1);
  const twist = Math.sin(TAU * phase) * (0.05 + 0.07 * run) * moveW;
  bones.pelvis.position.set(
    0.02 * forwardness + 0.12 * Math.max(0, melee) - 0.05 * stagger,
    human.pelvisY - drop + bob + breath * 0.004,
    0.13 * peek + Math.sin(TAU * phase) * 0.012 * moveW,
  );
  bones.pelvis.rotation.set(
    0.14 * peek + 0.05 * human.dirR * moveW,
    -blade * 0.2 + twist,
    pelvisPitch,
  );
  bones.spine.rotation.set(-0.06 * peek, -blade * 0.25 - twist * 0.6, 0);

  // --- torso / head -------------------------------------------------------
  const tyaw = enemy.tyaw || 0;
  const tpitch = enemy.tpitch || 0;
  const hyaw = enemy.hyaw || 0;
  const hpitch = enemy.hpitch || 0;
  const sway = Math.sin(TAU * phase) * 0.012 * moveW + breath * 0.004;
  const aimPitch = -tpitch + recoil * 0.035 + sway;
  // The chest stays on target: it cancels most of the pelvis lean while aiming.
  const upright = -pelvisPitch * lerp(0.35, 0.85, aim);
  bones.chest.rotation.set(
    -0.07 * peek,
    tyaw - blade * 0.55 - twist * 0.5 + human.staggerSide * 0.2 * stagger,
    aimPitch + upright + 0.28 * stagger - 0.14 * Math.max(0, melee),
  );
  bones.neck.rotation.set(0, hyaw - tyaw + blade, -0.1 * stagger);
  bones.head.rotation.set(0, 0, tpitch - hpitch - upright * 0.3);

  // Chest frame in operator space (pelvis -> spine -> chest).
  const qPelvis = bones.pelvis.quaternion;
  vPelvis.copy(bones.pelvis.position);
  qChest.copy(qPelvis).multiply(bones.spine.quaternion);
  vChest.set(0, 0.27, 0).applyQuaternion(qChest);
  vTmp.set(0, 0.25, 0).applyQuaternion(qPelvis);
  vChest.add(vTmp).add(vPelvis);
  qChest.multiply(bones.chest.quaternion);
  qChestInv.copy(qChest).invert();
  human.headHeight = vChest.y + 0.24;

  // --- weapon mount -------------------------------------------------------
  const pose = human.solveGrip(aim, recoil);
  human.pose = pose;
  const lowReady = 1 - smooth(0.42, 0.95, aim);
  const carry = 1 - smooth(0.16, 0.42, aim);
  const reloadW = human.reloadW * smooth(0, 0.1, human.reload) * (1 - smooth(0.9, 1, human.reload));
  const seat = human.reloadW * (smooth(0.68, 0.72, human.reload) - smooth(0.72, 0.8, human.reload));
  const thrust = melee > 0 ? melee * 0.3 : melee * 0.13;
  const cosYaw = Math.cos(tyaw), sinYaw = Math.sin(tyaw);
  // Orbit the mount with the torso turn so the stock stays seated in the shoulder.
  // In the lobby the rifle rests across the chest. Raising it blends back to
  // the normal shouldered pose, with both hands still following the same IK.
  const portrait = anim.portrait ? lowReady : 0;
  const ox = pose.mount[0] + portrait * 0.055 - REST.chest[0] + thrust - 0.05 * stagger - 0.04 * carry;
  const oy = pose.mount[1] + portrait * 0.04 - REST.chest[1] - 0.05 * reloadW - 0.06 * carry + 0.04 * Math.abs(melee) +
    Math.cos(2 * TAU * phase) * 0.012 * moveW * (1 + run);
  const oz = pose.mount[2] - portrait * 0.092 - REST.chest[2] + 0.04 * carry;
  vMount.set(vChest.x + ox * cosYaw + oz * sinYaw, vChest.y + oy, vChest.z - ox * sinYaw + oz * cosYaw);
  // Never ask an arm for more than its length: pull the weapon in first.
  vTmp.set(0, -0.04, 0.28).applyQuaternion(qChest).add(vChest);
  const gripReach = vMount.distanceTo(vTmp);
  if (gripReach > ARM_REACH) vMount.lerp(vTmp, 1 - ARM_REACH / gripReach);
  human.rifle.position.copy(vMount);
  mountEuler.set(
    0.3 * reloadW + 0.22 * carry + Math.sin(TAU * phase) * 0.03 * moveW,
    tyaw + 0.18 * carry * lowReady + portrait * 1.07,
    aimPitch - 0.4 * lowReady - 0.22 * carry + 0.34 * reloadW + 0.22 * stagger + 0.05 * seat,
  );
  qMount.setFromEuler(mountEuler);
  human.rifle.quaternion.copy(qMount).multiply(human.rifle.userData.aimBase);
  human.aliveMountY = vMount.y;

  // --- arms ---------------------------------------------------------------
  const hands = pose.hands;
  vGrip.copy(vMount);
  vSupport.set(hands.L[0] - hands.R[0], hands.L[1] - hands.R[1], hands.L[2] - hands.R[2]);
  if (portrait) vSupport.lerp(human.rifle.userData.foreLocal, portrait);
  vSupport.applyQuaternion(qMount).add(vMount);
  if (human.reloadW > 0.01) {
    // Support hand: handguard -> magazine -> belt pouch -> magazine -> bolt -> handguard.
    const r = human.reload;
    const data = human.rifle.userData;
    vTmp.copy(data.magLocal).applyQuaternion(qMount).add(vMount);
    vTmp2.copy(data.boltLocal).applyQuaternion(qMount).add(vMount);
    vBelt.set(0.04, -0.46, -0.2).applyQuaternion(qChest).add(vChest);
    let segment = 0;
    while (segment < RELOAD_KEYS.length - 2 && r > RELOAD_KEYS[segment + 1]) segment++;
    const u = smooth(RELOAD_KEYS[segment], RELOAD_KEYS[segment + 1], r);
    const stops = [vSupport, vTmp, vBelt, vBelt, vTmp, vTmp, vTmp2, vSupport];
    vTarget.copy(stops[segment]).lerp(stops[segment + 1], u);
    vTarget.y -= 0.03 * Math.sin(Math.PI * u) * (segment === 1 || segment === 3 ? 1 : 0);
    vSupport.lerp(vTarget, human.reloadW);
  }
  // Slide the support hand back along the handguard until it is reachable.
  vTmp.set(0, -0.04, -0.28).applyQuaternion(qChest).add(vChest);
  for (let pass = 0; pass < 3; pass++) {
    const reach = vSupport.distanceTo(vTmp);
    if (reach <= ARM_REACH) break;
    if (pass < 2) vSupport.sub(vMount).multiplyScalar(ARM_REACH / reach).add(vMount);
    else vSupport.lerp(vTmp, 1 - ARM_REACH / reach);
  }
  human.lastReachError = 0;
  for (const label of ["R", "L"]) {
    const arm = bones.arms[label];
    const side = arm.side;
    vTarget.copy(label === "R" ? vGrip : vSupport).sub(vChest).applyQuaternion(qChestInv);
    vTmp.set(0, -0.04, side * 0.28);
    if (label === "R") vPole.set(-0.25, -0.75, 0.6);
    else vPole.set(0.15, -0.9, -0.38);
    vPole.applyQuaternion(qChestInv);
    const miss = solveLimb(arm.upper.quaternion, arm.fore.quaternion, vTmp, vTarget, vPole,
      UPPER_ARM, FOREARM, ARM_REST[side], ARM_REST[side]);
    arm.hand.quaternion.identity();
    human.lastReachError = Math.max(human.lastReachError, miss);
  }

  // --- legs ---------------------------------------------------------------
  qPelvisInv.copy(qPelvis).invert();
  const stance = smooth(0.5, 1, aim) * (1 - moveW);
  for (const label of ["L", "R"]) {
    const leg = bones.legs[label];
    const side = leg.side;
    gaitFoot(foot, phase + (side > 0 ? 0 : 0.5), stanceFraction, stride, liftHeight);
    // Shooter's stance: support-side foot leads, firing-side foot braces back.
    const restX = -side * (0.1 * stance + 0.07 * crouch) + 0.02;
    const restZ = side * (REST.hipZ + 0.03 * stance + 0.04 * crouch);
    vTarget.set(
      restX + human.dirF * foot.along * moveW,
      REST.ankleY + foot.lift * moveW,
      restZ + human.dirR * foot.along * moveW,
    ).sub(vPelvis).applyQuaternion(qPelvisInv);
    vTmp.set(0, 0, side * REST.hipZ);
    vPole.set(1, 0, side * (0.12 + 0.25 * crouch)).applyQuaternion(qPelvisInv);
    solveLimb(leg.thigh.quaternion, leg.shin.quaternion, vTmp, vTarget, vPole, THIGH, SHIN, DOWN, DOWN);
    // Keep the sole level with the ground apart from heel-strike / toe-off.
    footEuler.set(0, 0, foot.pitch * moveW * human.dirF);
    qFoot.setFromEuler(footEuler);
    qTmp.copy(qPelvis).multiply(leg.thigh.quaternion).multiply(leg.shin.quaternion).invert();
    leg.foot.quaternion.copy(qTmp).multiply(qFoot);
  }

  if (flash) {
    flash.visible = (enemy.flare || 0) > 0.08;
    if (flash.visible) flash.scale.setScalar(0.8 + (enemy.flare || 0) * 0.7);
  }
}

// --- death ------------------------------------------------------------------
const key = (t, from, to) => smooth(from, to, t);
const qArm = new Quaternion();
// Where each hand comes to rest relative to its shoulder: [forward, outward].
const DEATH_ARMS = [
  [0.2, 0.42], // on the back: arms thrown wide
  [0.32, 0.3], // face down: arms up beside the head
  [0.4, -0.12], // on the side: arms spill forward
];

function beginDeath(human, enemy) {
  const roll = enemy.dieRoll || 0;
  human.deathSide = roll < 0 ? -1 : 1;
  human.deathVariant = Math.abs(Math.round(roll * 1000) + human.variant) % 3;
  const { bones } = human;
  human.deathFrom = {
    pelvis: bones.pelvis.position.clone(),
    pelvisQ: bones.pelvis.quaternion.clone(),
    spineQ: bones.spine.quaternion.clone(),
    chestQ: bones.chest.quaternion.clone(),
    neckQ: bones.neck.quaternion.clone(),
    headQ: bones.head.quaternion.clone(),
    limbs: [bones.arms.R, bones.arms.L].map((arm) => [arm.upper.quaternion.clone(), arm.fore.quaternion.clone()]),
    legs: [bones.legs.L, bones.legs.R].map((leg) => [leg.thigh.quaternion.clone(), leg.shin.quaternion.clone(), leg.foot.quaternion.clone()]),
    rifle: human.rifle.position.clone(),
    rifleQ: human.rifle.quaternion.clone(),
  };
}

const deathEuler = new Euler();
const qDeath = new Quaternion();

function blendBone(bone, from, x, y, z, weight) {
  deathEuler.set(x, y, z);
  qDeath.setFromEuler(deathEuler);
  bone.quaternion.copy(from).slerp(qDeath, weight);
}

function updateDeath(human, dt, enemy) {
  const { bones } = human;
  if (!human.deathFrom) beginDeath(human, enemy);
  human.deadT += dt;
  human.fall = Math.min(1, human.deadT / 0.85);
  const t = human.deadT;
  const from = human.deathFrom;
  const side = human.deathSide;
  const variant = human.deathVariant;
  const buckle = key(t, 0, 0.22);
  const drop = key(t, 0.1, 0.72);
  const gravity = drop * drop;
  const settle = key(t, 0.72, 1.05);
  const bounce = Math.sin(settle * Math.PI) * 0.03;
  const limp = key(t, 0.04, 0.55);
  const kneel = buckle * (1 - gravity);

  let px = 0, py = 0.13, pz = 0, rx = 0, ry = 0, rz = 0;
  let headYaw = 0, headPitch = 0, chestPitch = 0;
  let thighA = 0, shinA = 0, thighB = 0, shinB = 0;
  if (variant === 0) {
    // Knocked backwards: knees give, torso lands flat on its back.
    px = -0.34 * gravity;
    rz = 0.22 * buckle + (Math.PI / 2 - 0.26) * gravity;
    chestPitch = 0.2 * kneel - 0.08 * gravity;
    headPitch = 0.32 * gravity;
    thighA = 0.9 * kneel + 0.62 * gravity; shinA = -1.3 * kneel - 1.05 * gravity;
    thighB = 0.5 * kneel + 0.08 * gravity; shinB = -0.9 * kneel - 0.16 * gravity;
  } else if (variant === 1) {
    // Crumples forward onto its face.
    px = 0.3 * gravity;
    py = 0.14;
    rz = -0.3 * buckle - (Math.PI / 2 - 0.34) * gravity;
    chestPitch = -0.25 * kneel + 0.06 * gravity;
    headYaw = side * 0.95 * gravity;
    thighA = 0.8 * kneel - 0.02 * gravity; shinA = -1.5 * kneel - 0.35 * gravity;
    thighB = 0.6 * kneel - 0.05 * gravity; shinB = -1.2 * kneel - 0.1 * gravity;
  } else {
    // Spun by the hit: twists and drops onto one side.
    py = 0.25;
    pz = side * 0.28 * gravity;
    rx = side * (Math.PI / 2 - 0.12) * gravity;
    ry = side * (0.35 * buckle + 0.4 * gravity);
    rz = 0.16 * kneel;
    headPitch = 0.2 * gravity;
    thighA = 0.6 * kneel + 0.75 * gravity; shinA = -1.1 * kneel - 1.1 * gravity;
    thighB = 0.4 * kneel + 0.28 * gravity; shinB = -0.8 * kneel - 0.5 * gravity;
  }

  const standing = lerp(from.pelvis.y, 0.52, buckle);
  bones.pelvis.position.set(
    from.pelvis.x + px,
    lerp(standing, py, gravity) + bounce,
    from.pelvis.z + pz,
  );
  const poseW = Math.max(buckle * 0.6, gravity);
  blendBone(bones.pelvis, from.pelvisQ, rx, ry, rz, poseW);
  blendBone(bones.spine, from.spineQ, 0, 0, chestPitch * 0.5, limp);
  blendBone(bones.chest, from.chestQ, 0, side * 0.12 * gravity, chestPitch, limp);
  blendBone(bones.neck, from.neckQ, 0, headYaw, 0, limp);
  blendBone(bones.head, from.headQ, 0, 0, headPitch, limp);

  // Limp arms settle onto the ground wherever the torso ended up.
  qChest.copy(bones.pelvis.quaternion).multiply(bones.spine.quaternion);
  vChest.set(0, 0.27, 0).applyQuaternion(qChest);
  vTmp.set(0, 0.25, 0).applyQuaternion(bones.pelvis.quaternion);
  vChest.add(vTmp).add(bones.pelvis.position);
  qChest.multiply(bones.chest.quaternion);
  qChestInv.copy(qChest).invert();
  const arms = [bones.arms.R, bones.arms.L];
  const reachOut = DEATH_ARMS[variant];
  for (let index = 0; index < 2; index++) {
    const arm = arms[index];
    const s = arm.side;
    vTmp2.set(0, -0.04, s * 0.28).applyQuaternion(qChest).add(vChest);
    const lower = vTmp2.y < vChest.y ? 0.7 : 1;
    vTarget.set(
      vTmp2.x + (reachOut[0] + (index ? 0.08 : -0.05)) * lower,
      0.05,
      vTmp2.z + (variant === 2 ? side * reachOut[1] : s * reachOut[1]) * lower,
    ).sub(vChest).applyQuaternion(qChestInv);
    vPole.set(0, 1, 0).applyQuaternion(qChestInv);
    vTmp.set(0, -0.04, s * 0.28);
    solveLimb(qArm, qTmp, vTmp, vTarget, vPole, UPPER_ARM, FOREARM, ARM_REST[s], ARM_REST[s]);
    arm.upper.quaternion.copy(from.limbs[index][0]).slerp(qArm, limp);
    arm.fore.quaternion.copy(from.limbs[index][1]).slerp(qTmp, limp);
  }

  const legs = [bones.legs.L, bones.legs.R];
  for (let index = 0; index < 2; index++) {
    const leg = legs[index];
    const lead = (index === 0) === (side > 0);
    const legW = Math.max(buckle, limp);
    blendBone(leg.thigh, from.legs[index][0], leg.side * 0.08 * gravity, 0, lead ? thighA : thighB, legW);
    blendBone(leg.shin, from.legs[index][1], 0, 0, lead ? shinA : shinB, legW);
    blendBone(leg.foot, from.legs[index][2], 0, 0, 0.5 * gravity, legW);
  }

  // The weapon leaves the hands and clatters to the ground beside the body.
  const release = key(t, 0.05, 0.5);
  const fallen = release * release;
  human.rifle.position.set(
    from.rifle.x + 0.22 * fallen + px * 0.4,
    lerp(from.rifle.y, 0.06, fallen) + Math.sin(key(t, 0.5, 0.75) * Math.PI) * 0.025,
    from.rifle.z + side * 0.3 * fallen,
  );
  deathEuler.set(side * (Math.PI / 2 - 0.1), 0.6 * side, -0.1);
  qDeath.setFromEuler(deathEuler).multiply(human.rifle.userData.aimBase);
  human.rifle.quaternion.copy(from.rifleQ).slerp(qDeath, fallen);
  human.headHeight = lerp(1.62, 0.25, gravity);
}
