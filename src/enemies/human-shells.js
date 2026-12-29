// Procedural and imported bodies share one skinned mesh per actor and layered
// procedural clips (gait, low-ready, shouldered aim, fire, reload,
// melee, stagger, peek, crouch, collapse, crawl, recovery and death). All clips are driven by
// continuous weights so every transition blends instead of popping. What the whole body does in a
// tactical action (reload, strike, throw, hit, cover, jump, swap) is the layer in tactical-motion.js.
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import {
  Bone,
  BoxGeometry,
  BufferGeometry,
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

import { houndDisplayGun } from "../weapons/hound-guns.js";
import { CAPE_BONES, createCape, layCape, resetCape, stepCape } from "./cape.js";
import { createGripSolver } from "./human-pose.js";
import { SWAP_HIDE, THROW_SECONDS, createTactics, placeFoot, propInHand, resetTactics, springTo, stepTactics, supportHand } from "./tactical-motion.js";
import { SQUAD_ROLES, TEAM_COLORS, operatorRole } from "./bodies/operator-palette.js";
import { ROBOT_SPECS } from "./bodies/robot-body.js";
import { squadBody, loadSquadMesh } from "./bodies/squad-models.js";
import {
  FOREARM,
  HUNTER_STYLES,
  OPERATOR_STYLES,
  REST,
  SHIN,
  THIGH,
  UPPER_ARM,
  buildMagazineGeometry,
  buildRobotGeometry,
  buildRifleGeometry,
  operatorDepthMaterial,
  operatorMaterial,
  prewarmRobots,
  teamColor,
} from "./operator-mesh.js";
import { BOUNTY } from "../match/bounty-config.js";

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
    legs[label] = { thigh, shin, foot, side, ankle: new Vector3(), takeoff: new Vector3() };
  }
  // The rig's last joint only affects the imported back panels, clear of the leg IK. The cloth's own
  // joints (cape.js) go on after it.
  const hem = add("hem", pelvis, 0, 0.1, 0);
  const cape = [];
  for (const [name, parent, x, y, z] of CAPE_BONES) cape.push(add(name, parent === "hem" ? hem : cape[0], x, y, z));
  return { list, root, pelvis, spine, chest, neck, head, arms, legs, hem, cape };
}

const emptySkin = new BufferGeometry();

function createRigInstance(template) {
  const root = new Group();
  root.name = `human-${template.id}`;
  const body = new Group();
  body.name = "human-body";
  root.add(body);
  const bones = createSkeleton();
  const skin = new SkinnedMesh(emptySkin, operatorMaterial());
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

export async function loadHumanShells() {
  prewarmRobots();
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
    ground: 0,
    crawlPhase: 0,
    turn: 0,
    shot: 0,
    moveW: 0,
    travel: new Vector3(),
    strideActive: false,
    plantTime: 0,
    firstStep: 0,
    run: 0, // 0 walking .. 1 running
    full: 0, // 1 flat out
    velF: 0,
    velR: 0,
    dirF: 1,
    dirR: 0,
    lastPos: null,
    lastYaw: 0,
    aim: 0.42,
    recoil: 0,
    crouch: 0,
    aimS: { x: 0.42, v: 0 },
    crouchS: { x: 0, v: 0 },
    peekS: { x: 0, v: 0 },
    tactics: createTactics(variant),
    cape: createCape(variant),
    stowed: null, // the gun being put away while the next one comes up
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
    if (human.weaponId === weaponId && !model) return;
    if (!model && (weaponId === "lever" || weaponId === "revolver") && typeof document !== "undefined") {
      human.weaponId = weaponId;
      human.weaponReady = houndDisplayGun(weaponId).then(gun => {
        if (human.weaponId === weaponId) human.setWeapon(weaponId, gun);
      }).catch(error => console.warn("[operator] weapon unavailable", error));
      return;
    }
    if (weaponId !== null && !model && !LOADOUTS.includes(weaponId)) return;
    const rifle = makeRifle(weaponId, model);
    dropStowed(human);
    // Changed in the field: the old gun goes down first. Dressing a fresh or a lobby body is instant.
    if (human.drawn > 0.4 && human.weaponId && weaponId) {
      human.stowed = human.rifle;
      if (human.stowed.userData.flash) human.stowed.userData.flash.visible = false;
      rifle.visible = false;
      human.tactics.swap = 0;
    } else human.rifle.parent?.remove(human.rifle);
    human.rifle = rifle;
    human.solveGrip = human.rifle.userData.solveGrip;
    human.body.add(human.rifle);
    human.weaponId = weaponId;
  };
  human.drawn = 0; // seconds it has been seen in the field with a gun in its hands
  function fitBody() {
    const look = squadBody(human.style, human.team);
    human.lookReady = null;
    human.suit = null;
    human.level = undefined;
    // Hide the whole mount, including its weapon, while changing suits.
    // Pooled robots must never stand in for a hunter, even for one frame.
    human.body.visible = !look;
    human.skin.material = operatorMaterial();
    if (!look) {
      human.skin.geometry = buildRobotGeometry(OPERATOR_STYLES[human.style]?.family === "robot" ? human.style : "raider", typeof human.team === "number" ? human.team : null);
      return;
    }
    human.skin.geometry = emptySkin;
    if (typeof document === "undefined") return;
    const { squad, role } = look;
    const pending = loadSquadMesh(squad, role).then(suit => {
      if (human.lookReady !== pending) return false;
      human.suit = suit;
      human.skin.geometry = suit.geometry;
      human.skin.material = suit.material;
      human.body.visible = true;
      return true;
    }).catch((error) => {
      if (human.lookReady === pending) console.warn(`[operator] ${squad}/${role} unavailable`, error);
      return false;
    });
    human.lookReady = pending;
  }
  human.reloadLook = fitBody;
  fitBody();
  // Swap the look without rebuilding the rig. `team` is a team id or a colour
  // and defaults to the current team.
  human.setStyle = (style, team = human.team) => {
    if (!style || (human.style === style && human.team === team)) return;
    human.style = style;
    human.team = team;
    fitBody();
  };
  return human;
}

function dropStowed(human) {
  human.stowed?.parent?.remove(human.stowed);
  human.stowed = null;
  human.rifle.visible = true;
}

// The fresh magazine between the belt and the gun: one small mesh, made the first time it is needed.
function showProp(human, wrist, qMount) {
  const shown = propInHand(human.tactics, human);
  if (!shown) {
    if (human.prop) human.prop.visible = false;
    return;
  }
  if (!human.prop) {
    human.prop = new Mesh(undefined, operatorMaterial("rigid"));
    human.prop.name = "human-magazine";
    human.body.add(human.prop);
  }
  human.prop.geometry = buildMagazineGeometry(human.weaponId);
  human.prop.visible = true;
  human.prop.quaternion.copy(qMount).multiply(human.rifle.userData.aimBase);
  human.prop.position.set(0.055, 0.05, 0.055).applyQuaternion(qMount).add(wrist);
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
const vFore = new Vector3();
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
// `drive` 0 walks, 1 runs: the heel is thrown up behind first and the boot then swings through high.
export function gaitFoot(out, phase, stanceFraction, stride, lift, drive = 0) {
  const p = ((phase % 1) + 1) % 1;
  if (p < stanceFraction) {
    const u = p / stanceFraction;
    out.along = stride * (0.5 - u);
    out.lift = 0;
    out.pitch = 0.16 * (1 - smooth(0, 0.2, u)) - 0.28 * smooth(0.62, 1, u);
  } else {
    const u = (p - stanceFraction) / (1 - stanceFraction);
    const eased = u * u * (3 - 2 * u);
    out.along = stride * (eased - 0.5);
    out.lift = Math.sin(Math.PI * u ** (1 - 0.3 * drive)) * lift;
    out.pitch = lerp(-0.28, 0.16, eased) - (0.2 + 0.85 * drive) * Math.sin(Math.PI * u ** (1 - 0.42 * drive));
  }
  return out;
}

// Ankle marks in metres. Positive step leads with the support foot. Keep
// them independent of aim so shouldering the gun transfers weight in place.
const READY_STANCES = {
  vanguard: { step: 0.175, width: 0.091, shift: -0.036, drop: 0.058 },
  sentinel: { step: 0.196, width: 0.059, shift: 0.028, drop: 0.054 },
  vulture: { step: 0.205, width: 0.071, shift: -0.046, drop: 0.063 },
};

const foot = { along: 0, lift: 0, pitch: 0 };
const footPlace = { x: 0, y: 0, z: 0, pitch: 0, turnout: 0 };
const NO_ANIM = Object.freeze({});
const frame = { fore: vFore, chest: vChest, chestQ: qChest, mount: vMount, mountQ: qMount };

function trackEnemyMotion(human, dt, enemy) {
  if (dt <= 0) return human.turn; // zero-time muzzle query, preserve the last sample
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
  human.travel.set(forward * dt, 0, right * dt);
  human.velF = damp(human.velF, forward, 12, dt);
  human.velR = damp(human.velR, right, 12, dt);
  // Filter network corrections and wraparound before driving the feet.
  human.turn = damp(human.turn, clamp(yawRate, -5, 5), 10, dt);
  return human.turn;
}

// Use measured displacement here. The filtered velocity still drives the
// torso and gait, but lags behind the moment a boot should stop travelling.
function trackFootPlant(human, dt, turning, stanceFraction) {
  if (dt <= 0) return;
  const walking = human.travel.lengthSq() > (0.08 * dt) ** 2 || turning > 0.12;
  const { L, R } = human.bones.legs;
  if (walking && !human.strideActive) {
    // Phase zero belongs to the firing leg. Start it in swing when going forward.
    human.firstStep = 0;
    const distance = human.travel.length();
    if (distance > 0.08 * dt && human.moveW < 0.45 && L.ankle.y > 0 && R.ankle.y > 0) {
      human.dirF = human.travel.x / distance;
      human.dirR = human.travel.z / distance;
      human.firstStep = Math.abs(human.dirF) >= Math.abs(human.dirR) ?
        Math.sign(human.dirF) : Math.sign(human.dirR);
      const support = human.firstStep > 0 ? R : L;
      support.takeoff.copy(support.ankle);
      human.phase = stanceFraction - (human.firstStep < 0 ? 0.5 : 0);
    }
  } else if (!walking && human.strideActive) {
    human.firstStep = L.ankle.y >= R.ankle.y ? 1 : -1;
    for (const leg of [L, R]) {
      leg.takeoff.copy(leg.ankle);
      leg.startPitch = leg.pitch;
      leg.startTurn = leg.turnout;
    }
    human.plantTime = 0;
  }
  human.strideActive = walking;
  if (!walking && human.firstStep) {
    human.plantTime += dt;
    if (human.plantTime >= 0.36 && human.moveW < 0.0001) human.firstStep = 0;
  }
}

// Its feet have just come down from a height (a guard that hung in the air, drone.js): the knees
// take it, and from there the body comes up by itself.
export function landHuman(human) {
  human.crouchS.x = human.crouch = 1;
  human.crouchS.v = 0;
  human.tactics.dip.v += 1.6;
}

export function resetHumanMotion(human, enemy) {
  human.ground = human.crawlPhase = human.turn = human.shot = 0;
  human.aim = 0.42;
  human.recoil = human.crouch = human.peek = 0;
  human.aimS.x = 0.42;
  human.crouchS.x = human.peekS.x = human.aimS.v = human.crouchS.v = human.peekS.v = 0;
  resetTactics(human.tactics);
  human.tactics.last.hp = enemy.hp ?? null;
  human.drawn = 0;
  dropStowed(human);
  if (human.prop) human.prop.visible = false;
  human.travel.set(0, 0, 0);
  human.strideActive = false;
  for (const leg of Object.values(human.bones.legs)) leg.ankle.set(0, 0, 0);
  human.plantTime = human.firstStep = 0;
  human.dirF = 1;
  human.dirR = 0;
  human.deadT = 0;
  human.fall = 0;
  human.deathFrom = null;
  human.lastPos = null;
  human.velF = human.velR = human.moveW = human.run = human.full = 0;
  resetCape(human.cape);
  human.stagger = human.staggerV = 0;
  human.lastHp = enemy.hp ?? null;
  // Its last death took it apart (src/effects/dissolve.js): its own look again, all of it there.
  human.skin.material = human.suit?.material || operatorMaterial();
  human.skin.visible = human.skin.castShadow = true;
  human.rifle.visible = true;
  human.bones.pelvis.position.x = 0;
  human.bones.pelvis.position.z = 0;
  human.bones.spine.rotation.set(0, 0, 0);
}

// Every look a body can have in a match, for what has to be ready before the first of them dies:
// [{ geometry, material }]. The suits are loaded by then (squad-models.js preloadSquadBodies).
export async function bodyLooks() {
  const looks = Object.keys(ROBOT_SPECS).map((id) => ({ geometry: buildRobotGeometry(id), material: operatorMaterial() }));
  for (const grade of ["elite", "guard"]) {
    for (const { colour } of BOUNTY.elites.titles) looks.push({ geometry: buildRobotGeometry(grade, colour), material: operatorMaterial() });
  }
  if (typeof document === "undefined") return looks;
  const suits = await Promise.allSettled(["wolves", "hounds"].flatMap((squad) => SQUAD_ROLES.map((role) => loadSquadMesh(squad, role))));
  for (const { value } of suits) if (value) looks.push({ geometry: value.geometry, material: value.material });
  return looks;
}

// The colour a body is known by: its squad's, or that of its lamps.
export function bodyColour(human) {
  const spec = ROBOT_SPECS[human.style];
  if (spec) return typeof human.team === "number" ? human.team : spec.palette.light;
  return teamColor(human.team) ?? TEAM_COLORS.alpha;
}

export function syncHumanLook(human, enemy) {
  // Look: an explicit `enemy.look = { style, team }` wins; a hunter wears its
  // operator look in its team's colour; the garrison wears its grade, with a Mini-Boss's colour in
  // its lamps when it belongs to one (`enemy.lamp`).
  const hunter = enemy.hunter;
  if (enemy.look) human.setStyle(enemy.look.style, enemy.look.team);
  else if (hunter) human.setStyle(OPERATOR_STYLES[hunter.character] ? hunter.character : HUNTER_STYLES[hunter.archetype] || "vanguard", hunter.team);
  else if (enemy.archetype) human.setStyle(enemy.archetype, OPERATOR_STYLES[enemy.archetype]?.family === "robot" ? enemy.lamp ?? null : human.team);
}

export function updateHumanShell(human, dt, enemy) {
  if (!human) return;
  const { bones } = human;
  const flash = human.rifle.userData.flash;
  if (!enemy.alive && !enemy.leaving) {
    if (flash) flash.visible = false;
    if (human.prop) human.prop.visible = false;
    if (human.stowed) dropStowed(human);
    updateDeath(human, dt, enemy);
    return;
  }
  // Redeploy can detach a hunter from the old body before its fall ends.
  syncHumanLook(human, enemy);
  if (human.deadT > 0) resetHumanMotion(human, enemy);
  const anim = enemy.anim || NO_ANIM;
  const still = anim.portrait && anim.portraitPose;
  human.clock += dt;

  // --- inputs -> smoothed clip weights -------------------------------------
  const yawRate = trackEnemyMotion(human, dt, enemy);
  const speed = Math.hypot(human.velF, human.velR);
  if (speed > 0.12) {
    human.dirF = damp(human.dirF, human.velF / speed, 14, dt);
    human.dirR = damp(human.dirR, human.velR / speed, 14, dt);
  }
  // People break into a run a little over two metres a second. Squad bots cover most of their ground
  // at 3 to 3.4 (hunt-plans.js), so that already has to read as one, and flat out as more than that.
  // On target the legs stay under the gun.
  const held = 1 - 0.4 * smooth(0.5, 1, human.aim);
  const run = (human.run = damp(human.run, smooth(1.9, 3.1, speed) * held, 8, dt));
  const full = (human.full = damp(human.full, smooth(3.7, 5.7, speed) * held, 7, dt));
  const turning = Math.min(1, Math.abs(yawRate) * 0.4);
  human.moveW = damp(human.moveW, clamp(Math.max(speed / 0.55, turning * 0.7), 0, 1), 10, dt);
  // One reversible timeline: buckle, catch the body's weight, fold the
  // trailing leg, then drag forward. Reversing halfway never resets the pose.
  const ground = human.ground = clamp(human.ground + dt * (enemy.downed ? 1 / 0.66 : -1 / 0.84), 0, 1);
  const kneel = smooth(0, 0.47, ground);
  const brace = smooth(0.22, 0.78, ground);
  const prone = smooth(0.57, 1, ground);
  const moveW = human.moveW * (1 - kneel);
  const crawl = prone * smooth(0.03, 0.8, speed);
  human.crawlPhase = (human.crawlPhase + dt * Math.min(speed, 1.5) * prone * TAU * 1.12) % TAU;
  const pull = Math.sin(human.crawlPhase) * crawl;
  const reach = Math.cos(human.crawlPhase) * crawl;

  human.shot = Math.max(0, human.shot - dt);
  const engaged = enemy.mode === "engage" || Boolean(anim.aiming) || human.shot > 0;
  const sprinting = anim.sprint ?? (!engaged && run > 0.5);
  const reloading = anim.reload > 0;
  // Up onto the target with a little overshoot, down again without hurry.
  const aimTarget = reloading ? 0.72 : engaged ? 1 : sprinting ? 0.16 : 0.42;
  const rising = aimTarget > human.aimS.x;
  if (anim.portrait) human.aimS.x = damp(human.aimS.x, aimTarget, engaged ? 9 : 6, dt);
  else springTo(human.aimS, aimTarget, rising ? 13 : 8, rising ? 0.74 : 0.95, dt);
  const aim = (human.aim = clamp(human.aimS.x, 0, 1));
  const overshoot = human.aimS.x - aim;
  human.recoil = Math.max(0, human.recoil - dt * 9);
  const recoil = human.recoil;
  springTo(human.crouchS, enemy.downed ? 0 : clamp(anim.crouch || 0, 0, 1), 12.5, 0.72, dt);
  const crouch = (human.crouch = clamp(human.crouchS.x, 0, 1.12));
  springTo(human.peekS, clamp(anim.peek || 0, -1, 1), 12, 0.72, dt);
  const peek = (human.peek = human.peekS.x);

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
  const marks = !anim.portrait && READY_STANCES[operatorRole(human.style, human.team)];
  // Running, both boots are off the ground between steps.
  const stanceFraction = lerp(0.62, 0.37, run) - 0.08 * full;
  if (marks && !ground) trackFootPlant(human, dt, turning, stanceFraction);
  else {
    human.firstStep = 0;
    human.strideActive = false;
  }
  const stride = lerp(0.3, 0.62, clamp(speed / 1.8, 0, 1)) + 0.3 * run + 0.1 * full;
  const cadence = Math.max(speed > 0.08 ? (stanceFraction * speed) / stride : 0, turning * 1.5);
  human.phase = (human.phase + dt * cadence) % 1;
  const phase = human.phase;
  const liftHeight = 0.07 + 0.13 * run + 0.12 * full;
  const robot = OPERATOR_STYLES[human.style]?.family === "robot";
  const heavy = human.style === "boss" || human.style === "heavy";
  const breath = Math.sin(human.clock * (robot ? 1.1 : 1.7)) * (robot ? 0.45 : 1);
  const rest = (1 - moveW) * (1 - smooth(0.42, 0.9, aim)) * (1 - kneel);
  const planted = marks ? (1 - moveW) * (1 - kneel) : 0;
  const uprightWeight = planted * (1 - crouch);
  const load = smooth(0.42, 1, aim);
  const bias = marks ? lerp(marks.shift, -0.043, load) : 0;
  const shift = still ? still.shift : planted * bias + rest * Math.sin(human.clock * 0.89) * (marks ? 0.012 : robot ? 0.013 : 0.027);
  const hipTurn = -0.2 * planted;
  const hipTilt = bias * uprightWeight * 0.58;
  const pivot = yawRate * (heavy ? 0.054 : 0.038);
  const transfer = Math.cos(TAU * (phase - stanceFraction / 2)) * moveW;
  const forwardness = human.dirF * moveW;
  const tac = human.tactics;
  // On target the chest still has to finish its own turn: rest offsets are all zero.
  const L = stepTactics(tac, human, enemy, dt, {
    speed, run, full, moveW, crouch, crouchV: human.crouchS.v, aim, engaged, yawRate, rest, phase, up: 1 - smooth(0, 0.3, ground),
  });
  const knee = tac.knee.x;
  if (!anim.portrait) human.drawn = human.weaponId ? human.drawn + dt : 0;
  if (human.stowed && tac.swap >= SWAP_HIDE) dropStowed(human);

  // --- pelvis -------------------------------------------------------------
  // Walking vaults over the planted leg; running drops onto it and flies between the two.
  const bob = moveW * (0.016 * (1 - run) - run * (0.034 + 0.02 * full)) * Math.cos(2 * TAU * (phase - stanceFraction / 2));
  // Leave enough leg reach for a staggered stance even at the top of a breath.
  const settle = still ? 0.023 : marks ? uprightWeight * (marks.drop + 0.015 * load) : 0;
  const drop = settle + 0.05 * moveW + 0.045 * run + 0.02 * full + 0.37 * crouch + 0.37 * knee * (1 - Math.min(1, crouch)) + 0.05 * stagger;
  const pelvisPitch = -(0.05 * moveW + 0.17 * run + 0.13 * full) * human.dirF - 0.16 * crouch;
  const blade = 0.28 * clamp(aim, 0, 1);
  const twist = Math.sin(TAU * phase) * (0.05 + 0.08 * run + 0.07 * full) * moveW;
  bones.pelvis.position.set(
    -bias * uprightWeight + 0.02 * forwardness - 0.05 * stagger + L.px,
    human.pelvisY - drop + bob + breath * 0.004 + L.py,
    0.15 * peek + shift + transfer * (heavy ? 0.044 : 0.029) + L.pz,
  );
  bones.pelvis.rotation.set(
    hipTilt + 0.14 * peek + 0.05 * human.dirR * moveW + L.hr,
    hipTurn - blade * 0.2 + twist - pivot + L.hy,
    pelvisPitch + L.hp,
  );
  // Counter-rotate above the belt so the muzzle still tracks the aim frame.
  bones.spine.rotation.set(
    -hipTilt + 0.05 * peek - shift + L.sr,
    -hipTurn - blade * 0.25 - twist * 0.6 + pivot * 0.6 + L.sy,
    -rest * breath * 0.016 - uprightWeight * (0.035 + 0.05 * load) + L.sp,
  );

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
    0.06 * peek - transfer * 0.04 + shift * 0.65 + L.cr,
    tyaw - blade * 0.55 - twist * 0.5 + human.staggerSide * 0.1 * stagger + pivot * 0.4 + L.cy,
    aimPitch + upright + 0.2 * stagger + L.cp,
  );
  const scan = Math.sin(human.clock * 0.83);
  const glance = still ? 0 : robot ? Math.tanh(scan * 2.5) * 0.24 : scan * 0.14;
  bones.neck.rotation.set(-shift - 0.14 * peek + L.nr, hyaw - tyaw + blade + glance * rest + L.ny, -0.1 * stagger + L.np);
  bones.head.rotation.set(0, 0, tpitch - hpitch - upright * 0.3);

  if (ground > 0) {
    // Hold the hips above the planted knee until the second foot is clear.
    // The shoulders take the load before the pelvis settles.
    const sink = Math.sin(prone * Math.PI) * 0.045;
    vTmp.set(-0.08 - 0.33 * prone + 0.032 * pull, 0.54 - 0.235 * prone + 0.012 * breath * prone, 0.04 * reach);
    bones.pelvis.position.lerp(vTmp, kneel);
    const { pelvis, spine, chest, neck, head } = bones;
    blendBone(pelvis, pelvis.quaternion, 0.04 * pull, -0.12 * reach, -0.48 - 0.91 * brace, kneel);
    blendBone(spine, spine.quaternion, 0, 0.15 * reach, -0.12 + 0.19 * brace - sink, kneel);
    blendBone(chest, chest.quaternion, 0.07 * pull, 0.12 * reach, 0.13 * brace + 0.04 * breath, kneel);
    blendBone(neck, neck.quaternion, 0, 0.07 * breath, 0.28 + 0.41 * brace, kneel);
    blendBone(head, head.quaternion, 0, 0, 0.22 * brace, kneel);
  }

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
  // Revive restores damage instantly. Its visual recovery must not leave
  // a prone head hitbox behind during that first fraction of a second.
  if (!enemy.downed && kneel > 0) human.headHeight = lerp(human.headHeight, human.pelvisY - drop + 0.76, kneel);

  // --- weapon mount -------------------------------------------------------
  const pose = human.solveGrip(aim, recoil);
  human.pose = pose;
  const lowReady = 1 - smooth(0.42, 0.95, aim);
  const carry = 1 - smooth(0.16, 0.42, aim);
  const cosYaw = Math.cos(tyaw), sinYaw = Math.sin(tyaw);
  // Orbit the mount with the torso turn so the stock stays seated in the shoulder.
  // Each seat in the lobby has a resting pose. Raising the gun blends back to
  // the normal shouldered pose, with both hands still following the same IK.
  const portrait = anim.portrait ? lowReady : 0;
  const ox = pose.mount[0] + portrait * 0.055 - REST.chest[0] - 0.05 * stagger - 0.04 * carry + L.gx;
  const oy = pose.mount[1] + portrait * 0.04 - REST.chest[1] - 0.06 * carry + L.gy +
    Math.cos(2 * TAU * phase) * 0.012 * moveW * (1 + run);
  const oz = pose.mount[2] - portrait * 0.092 - REST.chest[2] + 0.04 * carry + L.gz;
  vMount.set(vChest.x + ox * cosYaw + oz * sinYaw, vChest.y + oy, vChest.z - ox * sinYaw + oz * cosYaw);
  if (still && portrait) {
    if (still.stock) {
      // Seat the measured butt pad under the firing arm. Rotate the offset
      // from the pad to the palm before blending back to the aiming pose.
      vTmp.fromArray(still.stock).applyQuaternion(qChest).add(vChest);
      qTmp.setFromEuler(mountEuler.set(0, still.yaw, still.pitch));
      vTmp.add(vTmp2.fromArray(pose.mount).sub(pose.stock).applyQuaternion(qTmp));
    } else {
      const [x, y, z] = still.grip;
      vTmp.set(x, y + vChest.y - REST.chest[1], z);
    }
    vMount.lerp(vTmp, portrait);
  }
  if (brace > 0) {
    vMount.lerp(vTmp.set(0.23 + 0.15 * reach, 0.115 + 0.08 * Math.max(0, -pull), 0.39), brace);
  }
  // Never ask an arm for more than its length: pull the weapon in first.
  vTmp.set(0, -0.04, 0.28).applyQuaternion(qChest).add(vChest);
  const gripReach = vMount.distanceTo(vTmp);
  if (gripReach > ARM_REACH) vMount.lerp(vTmp, 1 - ARM_REACH / gripReach);
  human.rifle.position.copy(vMount);
  mountEuler.set(
    0.22 * carry + Math.sin(TAU * phase) * 0.03 * moveW + 0.1 * peek + L.gr,
    tyaw + 0.18 * carry * lowReady + portrait * 1.07 + L.gw,
    aimPitch - 0.4 * lowReady - 0.22 * carry + 0.12 * stagger + 0.6 * overshoot + L.gp,
  );
  if (still && portrait) {
    mountEuler.y = lerp(tyaw, still.yaw, portrait);
    mountEuler.z = lerp(aimPitch, still.pitch, portrait);
  }
  if (brace > 0) {
    mountEuler.x = lerp(mountEuler.x, 1.3, brace);
    mountEuler.y = lerp(mountEuler.y, -0.12, brace);
    mountEuler.z = lerp(mountEuler.z, 0.02, brace);
  }
  qMount.setFromEuler(mountEuler);
  human.rifle.quaternion.copy(qMount).multiply(human.rifle.userData.aimBase);
  if (human.stowed) {
    human.stowed.position.copy(human.rifle.position);
    human.stowed.quaternion.copy(human.rifle.quaternion);
  }
  human.aliveMountY = vMount.y;

  // --- arms ---------------------------------------------------------------
  const hands = pose.hands;
  vGrip.copy(vMount);
  if (L.fx || L.fy) vGrip.add(vTmp.set(L.fx, L.fy, 0).applyQuaternion(qMount));
  vSupport.set(hands.L[0] - hands.R[0], hands.L[1] - hands.R[1], hands.L[2] - hands.R[2]);
  if (portrait) vSupport.lerp(human.rifle.userData.foreLocal, portrait);
  vSupport.applyQuaternion(qMount).add(vMount);
  if (still?.hand && portrait) {
    vSupport.lerp(vTmp.fromArray(still.hand).applyQuaternion(qChest).add(vChest), portrait);
  }
  vFore.copy(vSupport);
  const offGun = anim.portrait || brace > 0 ? 0 : supportHand(tac, human, vSupport, frame);
  if (brace > 0) {
    vSupport.lerp(vTmp.set(0.27 - 0.16 * reach, 0.095 + 0.095 * Math.max(0, pull), -0.34), brace);
  }
  // Slide the support hand back along the handguard until it is reachable.
  vTmp.set(0, -0.04, -0.28).applyQuaternion(qChest).add(vChest);
  for (let pass = 0; pass < 3; pass++) {
    const reach = vSupport.distanceTo(vTmp);
    if (reach <= ARM_REACH) break;
    if (pass < 2 && !brace && offGun < 0.05) vSupport.sub(vMount).multiplyScalar(ARM_REACH / reach).add(vMount);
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
    // The elbow rides high and wide through a throw.
    if (label === "L" && tac.toss < THROW_SECONDS) {
      vPole.lerp(vTmp2.set(-0.6, -0.05, -0.95), smooth(0, 0.07, tac.toss) * (1 - smooth(0.3, 0.6, tac.toss)));
    }
    if (brace > 0) vPole.lerp(vTmp2.set(-0.8, 0.15, side * 0.6), brace);
    vPole.applyQuaternion(qChestInv);
    const miss = solveLimb(arm.upper.quaternion, arm.fore.quaternion, vTmp, vTarget, vPole,
      UPPER_ARM, FOREARM, ARM_REST[side], ARM_REST[side]);
    arm.hand.quaternion.identity();
    human.lastReachError = Math.max(human.lastReachError, miss);
  }

  showProp(human, vSupport, qMount);

  // --- legs ---------------------------------------------------------------
  qPelvisInv.copy(qPelvis).invert();
  const stance = smooth(0.5, 1, aim) * (1 - moveW);
  const step = still ? still.step : marks ? marks.step * planted : 0.1 * stance + 0.07 * crouch;
  const width = still ? still.width : marks ? marks.width * planted : 0.03 * stance + 0.04 * crouch;
  const pivotStep = turning * (1 - smooth(0.05, 0.8, speed));
  for (const label of ["L", "R"]) {
    const leg = bones.legs[label];
    const side = leg.side;
    gaitFoot(foot, phase + (side > 0 ? 0 : 0.5), stanceFraction, stride, liftHeight, 0.7 * run + 0.3 * full);
    const restX = 0.02 - side * step;
    const restZ = side * (REST.hipZ + width);
    // The forward knee tracks the sights. The trailing knee opens over its toes.
    const toeAngle = side > 0 ? 0.46 : 0.095;
    let turnout = planted * toeAngle;
    const stepF = lerp(human.dirF, side * Math.sign(yawRate), pivotStep);
    let pitch = foot.pitch * moveW * stepF;
    const rollLift = Math.max(0, -pitch) * 0.19 + Math.max(0, pitch) * 0.075;
    vTarget.set(
      restX + stepF * foot.along * moveW,
      REST.ankleY + rollLift + foot.lift * moveW + (side > 0 ? 0.34 * kneel * (1 - kneel) : 0),
      restZ + (1 - pivotStep) * human.dirR * foot.along * moveW,
    );
    if (human.firstStep && !human.strideActive) {
      // Finish the airborne step, then bring the other boot back under load.
      const u = smooth(0, 0.18, human.plantTime - (side === human.firstStep ? 0 : 0.18));
      vTarget.set(0.02 - side * marks.step, REST.ankleY, side * (REST.hipZ + marks.width));
      const lift = Math.min(0.058, leg.takeoff.distanceTo(vTarget) * 0.23);
      vTarget.lerp(leg.takeoff, 1 - u);
      vTarget.y += lift * 4 * u * (1 - u);
      pitch = lerp(leg.startPitch, 0, u);
      turnout = lerp(leg.startTurn, toeAngle, u);
    } else if (human.firstStep && side !== human.firstStep) {
      if (dt > 0) leg.takeoff.sub(human.travel);
      // Let go smoothly if a sprint carries the hip beyond the planted foot.
      const distance = Math.hypot(leg.takeoff.x, leg.takeoff.z - side * REST.hipZ);
      const swing = Math.max(smooth(0, 0.055, foot.lift), smooth(0.22, 0.42, distance));
      if (swing === 1) human.firstStep = 0;
      vTarget.lerp(leg.takeoff, 1 - swing);
      vTarget.y += 0.12 * swing * (1 - swing);
      pitch *= swing;
      turnout = lerp(toeAngle, turnout, swing);
    }
    // Kneeling, leaning out, in the air: the boot goes where the posture puts it.
    Object.assign(footPlace, { x: vTarget.x, y: vTarget.y, z: vTarget.z, pitch, turnout });
    placeFoot(tac, footPlace, side, peek * (1 - moveW));
    vTarget.set(footPlace.x, footPlace.y, footPlace.z);
    ({ pitch, turnout } = footPlace);
    leg.ankle.copy(vTarget);
    leg.pitch = pitch;
    leg.turnout = turnout;
    vTarget.sub(vPelvis).applyQuaternion(qPelvisInv);
    vTmp.set(0, 0, side * REST.hipZ);
    vPole.set(1, 0, side * (0.12 + 0.25 * crouch + turnout)).applyQuaternion(qPelvisInv);
    solveLimb(leg.thigh.quaternion, leg.shin.quaternion, vTmp, vTarget, vPole, THIGH, SHIN, DOWN, DOWN);
    // Keep the sole level with the ground apart from heel-strike / toe-off.
    footEuler.set(0, -side * turnout, pitch);
    qFoot.setFromEuler(footEuler);
    qTmp.copy(qPelvis).multiply(leg.thigh.quaternion).multiply(leg.shin.quaternion).invert();
    leg.foot.quaternion.copy(qTmp).multiply(qFoot);
    if (kneel > 0) groundLeg(leg, qPelvis, ground, kneel, reach, pull);
  }

  if (flash) {
    flash.visible = !enemy.downed && human.recoil > 0.45;
    if (flash.visible) flash.scale.setScalar(0.8 + (enemy.flare || 0) * 0.7);
  }
  if (!robot) {
    stepCape(human, dt, {
      velF: human.velF, velR: human.velR, accF: tac.accF, accR: tac.accR, yawRate, y: enemy.pos?.y,
      phase, moveW, run, prone,
    });
  }
  if (enemy.hang) poseHang(human, enemy.hang);
}

// --- hanging ----------------------------------------------------------------
// The garrison before it wakes (hanging.js): a dead weight held up by nothing. The torso folds or
// opens the way it was left, everything below a joint hangs plumb, toes down, the gun dangling from
// one hand. Angles in radians, forward positive; `arms` and `legs` are world directions, so gravity
// is right whatever the torso does. One row per way of hanging, varied by the unit's seed.
const LIMP = [
  // bowed: head on the chest, shoulders rolled over it
  { pelvis: 0.2, spine: 0.3, chest: 0.36, neck: 0.5, head: 0.34, tilt: 0.07, loll: 0.16, arms: 0.1, spreadArms: 0.1, elbow: 0.16, thighs: [0.16, -0.05], knees: [0.42, 0.2], toes: 0.95 },
  // opened: held up by the breastbone, head fallen back, arms trailing behind
  { pelvis: -0.2, spine: -0.2, chest: -0.24, neck: -0.42, head: -0.34, tilt: 0.05, loll: 0.2, arms: -0.42, spreadArms: 0.3, elbow: 0.2, thighs: [0.34, 0.06], knees: [0.72, 0.38], toes: 1.05 },
  // lolling: nearly upright, head on one shoulder, one side lower than the other
  { pelvis: 0.04, spine: 0.1, chest: 0.18, neck: 0.4, head: 0.24, tilt: 0.2, loll: 0.55, arms: 0.03, spreadArms: 0.09, elbow: 0.1, thighs: [0.06, -0.1], knees: [0.16, 0.34], toes: 1.0 },
  // folded: bent over at the waist, everything dangling off it
  { pelvis: 0.46, spine: 0.44, chest: 0.36, neck: 0.42, head: 0.2, tilt: 0.06, loll: 0.14, arms: 0.05, spreadArms: 0.07, elbow: 0.1, thighs: [-0.08, 0.1], knees: [0.3, 0.52], toes: 1.0 },
];
// What the waking does to it: arched like a drawn bow, limbs thrown out, face up.
const JOLT = { pelvis: -0.12, spine: -0.3, chest: -0.34, neck: -0.36, head: -0.26, tilt: 0, loll: 0.1, arms: -0.35, spreadArms: 1.15, elbow: 0.75, thighs: [0.5, -0.22], knees: [1.05, 0.62], toes: 0.6 };
const hangPelvis = new Quaternion();
const hangSpine = new Quaternion();
const hangChest = new Quaternion();
const hangBone = new Quaternion();
const hangFrame = new Quaternion();
const hangInverse = new Quaternion();
const hangEuler = new Euler();
const hangUpper = new Vector3();
const hangFore = new Vector3();
const hangHand = new Vector3();

// Lays the hanging pose over whatever the bones hold, `hang.weight` of it. Returns the head's
// height over the soles. Everything it touches the live pose sets anew each frame.
function poseHang(human, hang) {
  const { bones } = human;
  const { seed, limp, jolt, weight } = hang;
  const rest = LIMP[hang.kind] || LIMP[0];
  const of = (key) => rest[key] * limp + JOLT[key] * jolt;
  const pair = (key, index) => rest[key][index] * limp + JOLT[key][index] * jolt;
  // the unit's own numbers, -1..1
  const vary = (n) => 2 * ((seed * 7919 * (n + 1.37)) % 1) - 1;
  const side = vary(0) < 0 ? -1 : 1;
  // rigid is not still: it shakes, less and less
  const shake = jolt * 0.075 * Math.exp(-2.2 * hang.t);
  const tremor = (n) => shake * Math.sin(hang.t * (83 + 11 * n) + n * 2.1);
  const loose = limp * 0.09;

  const slack = (bone, out, x, y, z) => {
    out.setFromEuler(hangEuler.set(x, y, z));
    bone.quaternion.slerp(out, weight);
    return out;
  };
  const tilt = side * of("tilt"), loll = side * of("loll");
  slack(bones.pelvis, hangPelvis, tilt * 0.6, 0, -of("pelvis") - loose * vary(1) + tremor(0));
  slack(bones.spine, hangSpine, tilt * 0.5, loose * vary(2), -of("spine") - loose * vary(3) + tremor(1));
  slack(bones.chest, hangChest, tilt, loose * 1.6 * vary(4), -of("chest") - loose * vary(5) + tremor(2));
  slack(bones.neck, hangBone, loll * 0.65, side * 0.2 * limp, -of("neck") - loose * vary(6) + tremor(3));
  slack(bones.head, hangBone, loll * 0.45, 0, -of("head") + tremor(4) * 1.6);
  layCape(human, weight);

  vPelvis.set(0, 0.92, 0);
  bones.pelvis.position.lerp(vPelvis, weight);
  // the hanging torso's own chest frame, not the blended one: the arms hang off that
  hangFrame.copy(hangPelvis);
  vChest.set(0, 0.25, 0).applyQuaternion(hangFrame).add(vPelvis);
  hangFrame.multiply(hangSpine);
  vChest.add(vTmp.set(0, 0.27, 0).applyQuaternion(hangFrame));
  hangFrame.multiply(hangChest);

  for (const label of ["R", "L"]) {
    const arm = bones.arms[label], s = arm.side;
    const swing = of("arms") + limp * 0.1 * vary(s > 0 ? 7 : 8);
    const out = of("spreadArms") * (1 + 0.4 * limp * vary(s > 0 ? 9 : 10)), bend = of("elbow");
    // plumb, plus how far the arm swings forward and stands off the body
    hangUpper.set(Math.sin(swing), -Math.cos(swing) * Math.cos(out), s * Math.sin(out)).normalize();
    hangFore.set(Math.sin(swing + bend), -Math.cos(swing + bend) * Math.cos(out * 0.7), s * Math.sin(out * 0.7)).normalize();
    hangInverse.copy(hangFrame).invert();
    if (label === "R") {
      hangHand.set(0, -0.04, s * 0.28).applyQuaternion(hangFrame).add(vChest)
        .addScaledVector(hangUpper, UPPER_ARM).addScaledVector(hangFore, FOREARM);
    }
    hangBone.setFromUnitVectors(ARM_REST[s], hangUpper.applyQuaternion(hangInverse));
    arm.upper.quaternion.slerp(hangBone, weight);
    hangInverse.copy(hangBone).invert().multiply(qTmp.copy(hangFrame).invert());
    hangBone.setFromUnitVectors(ARM_REST[s], hangFore.applyQuaternion(hangInverse));
    arm.fore.quaternion.slerp(hangBone, weight);
    // the wrist gives too
    arm.hand.quaternion.slerp(hangBone.setFromEuler(hangEuler.set(0, 0, -0.25 * limp * s)), weight);
  }

  for (const label of ["L", "R"]) {
    const leg = bones.legs[label], front = (leg.side === side) ? 0 : 1;
    const thigh = pair("thighs", front) + limp * 0.07 * vary(11 + front);
    const knee = pair("knees", front) * (1 + 0.35 * limp * vary(13 + front));
    const lean = -of("pelvis") - loose * vary(1); // what the pelvis already turned them by
    leg.thigh.quaternion.slerp(hangBone.setFromEuler(hangEuler.set(-tilt * 0.6 - leg.side * 0.04, leg.side * -0.12, thigh - lean)), weight);
    leg.shin.quaternion.slerp(hangBone.setFromEuler(hangEuler.set(0, 0, -knee)), weight);
    leg.foot.quaternion.slerp(hangBone.setFromEuler(hangEuler.set(0, 0, -of("toes") + 0.35 * knee * limp)), weight);
  }

  // The gun hangs off the right hand, muzzle down; thrown up with the arm when it wakes.
  human.rifle.position.lerp(hangHand, weight);
  mountEuler.set(0.5 * vary(15) * limp, 0.35 * vary(16) * limp, -1.42 * limp - 0.35 * jolt);
  hangBone.setFromEuler(mountEuler).multiply(human.rifle.userData.aimBase);
  human.rifle.quaternion.slerp(hangBone, weight);
  if (human.rifle.userData.flash) human.rifle.userData.flash.visible = false;
}

// A kneeling foot can be behind the hips while the knee stays on the
// floor. Solve from knee height instead of asking the upright ankle IK to
// bend through the floor. Rotate the whole chain outward during each pull.
function groundLeg(leg, pelvis, ground, weight, reach, pull) {
  const side = leg.side;
  const support = side < 0 ? 1 - smooth(0.34, 0.57, ground) : 0;
  const hipY = vTmp.set(0, 0, REST.hipZ * side).applyQuaternion(pelvis).y + vPelvis.y;
  const kneeY = 0.105 + 0.065 * Math.max(0, side * pull);
  // Ease the knee into its stop. acos near a straight thigh otherwise
  // produces a visible snap when the hip first crosses knee height + THIGH.
  const ratio = clamp((hipY - kneeY) / THIGH, 0, 1);
  const thigh = lerp(-Math.acos(ratio) * smooth(1, 0.91, ratio), 1.16, support);
  const ankleY = lerp(0.232 + 0.18 * (1 - weight), REST.ankleY, support) + 0.27 * support * (1 - support);
  const shin = -Math.acos(clamp((hipY - THIGH * Math.cos(thigh) - ankleY) / SHIN, -1, 1));
  const toe = lerp(-1.3, 0, support);
  footEuler.set(0, side * (0.28 + 0.21 * side * reach), thigh, "YZX");
  qTmp.copy(qPelvisInv).multiply(qFoot.setFromEuler(footEuler));
  leg.thigh.quaternion.slerp(qTmp, weight);
  blendBone(leg.shin, leg.shin.quaternion, 0, 0, shin - thigh, weight);
  blendBone(leg.foot, leg.foot.quaternion, 0, 0, toe - shin, weight);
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
  const prone = human.ground > 0.3;
  if (prone) human.deathVariant = 1;
  human.deathFrom = {
    prone,
    headHeight: human.headHeight,
    pelvis: bones.pelvis.position.clone(),
    pelvisQ: bones.pelvis.quaternion.clone(),
    spineQ: bones.spine.quaternion.clone(),
    chestQ: bones.chest.quaternion.clone(),
    neckQ: bones.neck.quaternion.clone(),
    headQ: bones.head.quaternion.clone(),
    palms: prone && [bones.arms.R, bones.arms.L].map(arm => human.body.worldToLocal(arm.hand.getWorldPosition(new Vector3()))),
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
  layCape(human, 1 - Math.exp(-3.5 * dt));
  const t = human.deadT;
  const from = human.deathFrom;
  const side = human.deathSide;
  const variant = human.deathVariant;
  const buckle = key(t, 0, 0.22);
  const drop = from.prone ? key(t, 0, 0.46) : key(t, 0.1, 0.72);
  const gravity = drop * drop;
  const settle = key(t, 0.72, 1.05);
  const bounce = from.prone ? 0 : Math.sin(settle * Math.PI) * 0.03;
  const limp = key(t, 0.04, 0.55);
  const kneel = buckle * (1 - gravity);

  let px = 0, py = 0.13, pz = 0, rx = 0, ry = 0, rz = 0;
  let headYaw = 0, headPitch = 0, chestPitch = 0;
  let thighA = 0, shinA = 0, thighB = 0, shinB = 0;
  if (from.prone) {
    // An incapacitated hunter loses support in place. Never lift the body
    // back to a standing fall, even if the finishing hit came mid-crawl.
    py = 0.232;
    px = 0.06 * gravity;
    rz = -1.56;
    headYaw = side * 0.92;
    chestPitch = 0.04;
    thighA = 0.08; shinA = -0.20;
    thighB = 0.04; shinB = -0.13;
  } else if (variant === 0) {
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

  const standing = from.prone ? from.pelvis.y : lerp(from.pelvis.y, 0.52, buckle);
  bones.pelvis.position.set(
    from.pelvis.x + px,
    lerp(standing, py, gravity) + bounce,
    from.pelvis.z + pz,
  );
  const poseW = from.prone ? drop : Math.max(buckle * 0.6, gravity);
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
    const lower = 0.7 + 0.3 * smooth(-0.1, 0.02, vTmp2.y - vChest.y);
    vTarget.set(
      vTmp2.x + (reachOut[0] + (index ? 0.08 : -0.05)) * lower,
      from.prone ? 0.1 : 0.05,
      vTmp2.z + (variant === 2 ? side * reachOut[1] : s * reachOut[1]) * lower,
    );
    // Interpolate the planted hands in body space. Interpolating elbow angles
    // alone drives them through the ground as the torso rolls forward.
    if (from.prone) vTarget.lerp(from.palms[index], 1 - limp);
    vTarget.sub(vChest).applyQuaternion(qChestInv);
    if (from.prone) vPole.set(-0.8, 0.15, s * 0.6);
    else vPole.set(0, 1, 0);
    vPole.applyQuaternion(qChestInv);
    vTmp.set(0, -0.04, s * 0.28);
    solveLimb(qArm, qTmp, vTmp, vTarget, vPole, UPPER_ARM, FOREARM, ARM_REST[s], ARM_REST[s]);
    const releaseArm = from.prone ? key(t, 0, 0.1) : limp;
    arm.upper.quaternion.copy(from.limbs[index][0]).slerp(qArm, releaseArm);
    arm.fore.quaternion.copy(from.limbs[index][1]).slerp(qTmp, releaseArm);
  }

  const legs = [bones.legs.L, bones.legs.R];
  for (let index = 0; index < 2; index++) {
    const leg = legs[index];
    const lead = (index === 0) === (side > 0);
    const legW = from.prone ? drop : Math.max(buckle, limp);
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
  mountEuler.set((from.prone ? 1 : side) * (Math.PI / 2 - 0.1), 0.6 * side, -0.015);
  qDeath.setFromEuler(mountEuler).multiply(human.rifle.userData.aimBase);
  human.rifle.quaternion.copy(from.rifleQ).slerp(qDeath, fallen);
  human.headHeight = lerp(from.headHeight, 0.25, gravity);
}
