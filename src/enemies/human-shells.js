// Human operator shells with runtime skeletal binding. Blender-computed weights
// are mapped back to each original GLB vertex, preserving its surface topology
// while driving independent arm, spine and leg chains for each enemy.
import {
  Bone,
  Box3,
  BoxGeometry,
  BufferAttribute,
  Group,
  Euler,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { ARSENAL, buildWeaponModel } from "../weapons/arsenal.js";

import { createGripSolver, operatorAimAngles, solveArmPose } from "./human-pose.js";

const rifleAssets = {};
const SHELLS = ["warden", "ghost", "quartermaster"];
const damp = (current, target, speed, dt) => current + (target - current) * (1 - Math.exp(-speed * dt));

const BONE_NAMES = [
  "root", "pelvis", "spine", "chest", "neck", "head",
  "upperArm.L", "forearm.L", "hand.L", "upperArm.R", "forearm.R", "hand.R",
  "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R",
];

export function normalizedGeometry(source, box, center, scale, rigging) {
  const geometry = source.clone();
  const position = geometry.attributes.position;
  if (!rigging || rigging.indices?.length !== position.count * 4 || rigging.weights?.length !== position.count * 4) {
    throw new Error("Operator weight count does not match the original GLB vertices");
  }
  if (!BONE_NAMES.every((name, index) => rigging.bones?.[index] === name)) {
    throw new Error("Operator bone order is incompatible with the runtime skeleton");
  }
  for (let index = 0; index < position.count; index++) {
    position.setXYZ(
      index,
      (position.getX(index) - center.x) * scale,
      (position.getY(index) - box.min.y) * scale,
      (position.getZ(index) - center.z) * scale,
    );
  }
  position.needsUpdate = true;
  // Source GLBs already use +X forward and +Z anatomical right. Preserve
  // that surface frame: it matches both the weight map and the runtime bones.
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(rigging.indices), 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(new Float32Array(rigging.weights), 4));
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeRifle(weaponId = "m77") {
  const asset = rifleAssets[weaponId] || rifleAssets.m77;
  let rifle;
  if (asset) {
    rifle = asset.root.clone(true);
    rifle.name = "human-rifle";
    // View models point down -Z; human-local forward is +X.
    rifle.rotation.y = -Math.PI / 2;
  } else {
    rifle = new Group();
    rifle.name = "human-rifle";
    const metal = new MeshStandardMaterial({ color: 0x151d24, roughness: 0.38, metalness: 0.72 });
    const accent = new MeshStandardMaterial({ color: 0x9fd32c, roughness: 0.45, metalness: 0.35 });
    const parts = [
      [new BoxGeometry(0.42, 0.1, 0.09), metal, 0.04, 0, 0],
      [new BoxGeometry(0.34, 0.035, 0.035), metal, 0.38, 0.02, 0],
      [new BoxGeometry(0.18, 0.12, 0.1), metal, -0.25, -0.01, 0],
      [new BoxGeometry(0.08, 0.17, 0.07), metal, 0.02, -0.12, 0],
      [new BoxGeometry(0.11, 0.035, 0.06), accent, 0.08, 0.075, 0],
    ];
    for (const [geometry, material, x, y, z] of parts) {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      rifle.add(mesh);
    }
  }
  rifle.userData.weaponId = weaponId;
  rifle.userData.solveGrip = createGripSolver(rifle, asset);
  const flashMat = new MeshStandardMaterial({ color: 0xffd75e, emissive: 0xffb32e, emissiveIntensity: 4 });
  const flash = new Mesh(new BoxGeometry(0.07, 0.07, 0.12), flashMat);
  flash.name = "human-muzzle-flash";
  // The flash is a child of the unrotated view-model asset. Its anchor uses
  // view-model coordinates; the rifle's own yaw then turns it down the barrel.
  if (asset?.anchors?.muzzle) flash.position.fromArray(asset.anchors.muzzle);
  else flash.position.set(0, 0.02, -0.59);
  flash.visible = false;
  rifle.add(flash);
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
  // The source weight labels are opposite to the model's actual anatomy.
  // Preserve their names/indices for binding, but expose true anatomical sides
  // to the IK solver: source L is the right arm at +Z, source R is the left.
  for (const [label, source, side, upperIndex, foreIndex, handIndex] of [["R", "L", 1, 6, 7, 8], ["L", "R", -1, 9, 10, 11]]) {
    const upper = add(`upperArm.${source}`, chest, 0, -0.04, side * 0.28);
    const fore = add(`forearm.${source}`, upper, 0, -0.04, side * 0.28);
    const hand = add(`hand.${source}`, fore, 0, -0.04, side * 0.27);
    arms[label] = { upper, fore, hand, side, upperIndex, foreIndex, handIndex };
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
  let skin = null;
  for (const part of template.parts) {
    const mesh = new SkinnedMesh(part.geometry, part.material);
    mesh.name = `human-skin-${template.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.add(bones.root);
    mesh.bind(new Skeleton(bones.list));
    mesh.normalizeSkinWeights();
    body.add(mesh);
    skin = mesh;
  }
  const rifle = makeRifle();
  // The weapon mount follows aim, not the bladed shoulder chain.
  body.add(rifle);
  body.rotation.y = -Math.PI / 2;
  return { root, body, bones, skin, rifle };
}

function createTemplate(gltfScene, id, rigging) {
  const box = new Box3().setFromObject(gltfScene);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const scale = 1.8 / Math.max(0.01, size.y);
  const parts = [];
  gltfScene.traverse((object) => {
    if (object.isMesh) parts.push({
      geometry: normalizedGeometry(object.geometry, box, center, scale, rigging),
      material: object.material,
    });
  });
  return { id, parts };
}

export async function loadHumanShells() {
  const loader = new GLTFLoader();
  const loadouts = ["m77", "bully", "wstr"];
  const [templates, ...assets] = await Promise.all([
    Promise.all(SHELLS.map(async (id) => {
      const [gltf, rigging] = await Promise.all([
        loader.loadAsync(`/operators/${id}.glb`),
        fetch(`/operators/${id}-weights.json`).then((response) => {
          if (!response.ok) throw new Error(`Missing operator weights: ${id}`);
          return response.json();
        }),
      ]);
      return createTemplate(gltf.scene, id, rigging);
    })),
    ...loadouts.map((id) => buildWeaponModel(ARSENAL.find((def) => def.id === id)).catch(() => null)),
  ]);
  loadouts.forEach((id, index) => { rifleAssets[id] = assets[index]; });
  return templates;
}

export function attachHumanShell(rig, template, variant = 0) {
  if (!template) return null;
  rig.mesh.visible = false;
  if (rig.extraMesh) rig.extraMesh.visible = false;
  const instance = createRigInstance(template);
  rig.group.add(instance.root);
  const human = {
    group: instance.root,
    body: instance.body,
    bones: instance.bones,
    skin: instance.skin,
    skeleton: instance.skin.skeleton,
    rifle: instance.rifle,
    solveGrip: instance.rifle.userData.solveGrip,
    weaponId: "m77",
    pelvisY: instance.bones.pelvis.position.y,
    phase: variant * 1.73,
    aim: 0,
    recoil: 0,
    fall: 0,
    lastReachError: 0,
  };
  human.setWeapon = (weaponId) => {
    if (human.weaponId === weaponId || !["m77", "bully", "wstr"].includes(weaponId)) return;
    human.rifle.parent?.remove(human.rifle);
    human.rifle = makeRifle(weaponId);
    human.solveGrip = human.rifle.userData.solveGrip;
    human.body.add(human.rifle);
    human.weaponId = weaponId;
  };
  rig.human = human;
  return human;
}

const mountEuler = new Euler();

export function updateHumanShell(human, dt, enemy) {
  if (!human) return;
  const { bones } = human;
  human.phase += dt * (2.2 + enemy.speed * 3.4);
  if (!enemy.alive) {
    human.fall = Math.min(1, human.fall + dt * 2.4);
    const direction = enemy.dieRoll < 0 ? -1 : 1;
    bones.pelvis.rotation.z = direction * human.fall * 1.28;
    bones.pelvis.position.y = human.pelvisY - human.fall * 0.42;
    bones.chest.rotation.z = (enemy.tpitch || 0) * 0.18 + human.fall * 0.22;
    human.rifle.position.y = (human.aliveMountY ?? 1.25) - human.fall * 0.42;
    human.rifle.rotation.z = (human.aliveMountRoll || 0) + direction * human.fall * 1.1;
    return;
  }
  human.fall = Math.max(0, human.fall - dt * 5);
  const aimTarget = enemy.mode === "engage" ? 1 : 0.42;
  human.aim = damp(human.aim, aimTarget, 8, dt);
  human.recoil = Math.max(human.recoil, enemy.flare || 0);
  human.recoil = Math.max(0, human.recoil - dt * 9);
  const stride = Math.min(1, enemy.speed / 2.5);
  const step = Math.sin(human.phase);
  const aim = human.aim;
  const recoil = human.recoil;
  bones.pelvis.position.y = human.pelvisY + Math.abs(Math.sin(human.phase * 2)) * 0.018 * stride;
  const aimFrame = operatorAimAngles(enemy, recoil, step * 0.012 * stride, aim);
  bones.pelvis.rotation.set(0, aimFrame.pelvis[1], step * 0.018 * stride);
  bones.spine.rotation.set(0, aimFrame.spine[1], -step * 0.022 * stride);
  bones.chest.rotation.set(...aimFrame.chest);
  bones.neck.rotation.set(...aimFrame.neck);
  bones.head.rotation.set(...aimFrame.head);
  const pose = human.solveGrip(aim, recoil);
  human.pose = pose;
  human.rifle.position.fromArray(pose.mount);
  const aimBase = human.rifle.userData.aimBase ||
    (human.rifle.userData.aimBase = human.rifle.quaternion.clone());
  human.rifle.quaternion.setFromEuler(mountEuler.set(...aimFrame.mount)).multiply(aimBase);
  human.aliveMountY = pose.mount[1];
  human.aliveMountRoll = human.rifle.rotation.z;
  human.lastReachError = 0;
  // IK must include every torso link, not just the chest's local yaw.
  const chestInverse = bones.pelvis.quaternion.clone()
    .multiply(bones.spine.quaternion).multiply(bones.chest.quaternion).invert();
  for (const [label, arm] of Object.entries(bones.arms)) {
    const pole = label === "L" ? [0.34, 0.98, -0.42] : [-0.06, 0.96, 0.42];
    const contact = new Vector3(...pose.hands[label]);
    const wrist = label === "L" ? contact.clone().lerp(new Vector3(0, 1.36, arm.side * 0.28), 0.32 - 0.10 * aim) : contact;
    const ik = solveArmPose(arm.side, wrist.toArray(), pole, chestInverse);
    arm.upper.quaternion.copy(ik.upper);
    arm.fore.quaternion.copy(ik.fore);
    arm.hand.quaternion.identity();
    human.lastReachError = Math.max(human.lastReachError, ik.reachError);
  }
  for (const leg of Object.values(bones.legs)) {
    const swing = leg.side > 0 ? step : -step;
    leg.thigh.rotation.z = swing * 0.42 * stride;
    leg.shin.rotation.z = Math.max(0, -swing) * 0.58 * stride;
    leg.foot.rotation.z = -swing * 0.16 * stride;
  }
  const flash = human.rifle.getObjectByName("human-muzzle-flash");
  if (flash) {
    flash.visible = (enemy.flare || 0) > 0.08;
    flash.scale.setScalar(0.8 + (enemy.flare || 0) * 0.7);
  }
}
