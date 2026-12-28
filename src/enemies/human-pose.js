// Two-bone arm IK and weapon-mounted shoulder/grip/foregrip constraints.
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import { Box3, Quaternion, Vector3 } from "../vendor/three-r180.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const CHEST_Y = 1.4;
const SHOULDER_STOCK = new Vector3(-0.12, 1.355, 0.255);
const HIP_STOCK = new Vector3(0.08, 1.19, 0.18);

// +X is the barrel direction. The torso blades into a rifle stance while the
// independent weapon mount stays on target; the head compensates the full turn.
export function operatorAimAngles(enemy, recoil = 0, sway = 0, aim = 1) {
  const tyaw = enemy.tyaw || 0;
  const tpitch = enemy.tpitch || 0;
  const hyaw = enemy.hyaw || 0;
  const hpitch = enemy.hpitch || 0;
  const blade = 0.28 * clamp(aim, 0, 1);
  const pitch = -tpitch + recoil * 0.035 + sway;
  return {
    pelvis: [0, -blade * 0.2, 0],
    spine: [0, -blade * 0.25, 0],
    chest: [0, tyaw - blade * 0.55, pitch],
    neck: [0, hyaw - tyaw + blade, 0],
    head: [0, 0, tpitch - hpitch],
    mount: [0, tyaw, pitch],
  };
}

// Keep aim yaw unchanged while the feet absorb every excess degree. The hard
// cap prevents even a single transition frame from turning the torso inside out.
export function operatorTurretLimit(aim) {
  const shouldered = clamp((clamp(aim, 0, 1) - 0.42) / 0.58, 0, 1);
  return 0.35 + 0.4 * shouldered;
}

export function recenterOperatorYaw(yaw, turretYaw, maxTurret = 1.05) {
  const wrapped = Math.atan2(Math.sin(turretYaw), Math.cos(turretYaw));
  if (Math.abs(wrapped) <= maxTurret) return { yaw, turretYaw: wrapped };
  const clamped = clamp(wrapped, -maxTurret, maxTurret);
  return { yaw: yaw + wrapped - clamped, turretYaw: clamped };
}

function unit(from, to) {
  const direction = to.clone().sub(from);
  return direction.lengthSq() > 1e-10 ? direction.normalize() : new Vector3(0, 0, 1);
}

export function solveArmPose(side, wristTarget, poleTarget, chestInverse = null) {
  const shoulder = new Vector3(0, 1.36, side * 0.28);
  const sourceElbow = new Vector3(0, 1.32, side * 0.56);
  const sourceWrist = new Vector3(0, 1.28, side * 0.83);
  const upperLength = sourceElbow.distanceTo(shoulder);
  const foreLength = sourceWrist.distanceTo(sourceElbow);
  const chestCenter = new Vector3(0, CHEST_Y, 0);
  const inChestSpace = (point) => new Vector3(...point).sub(chestCenter)
    .applyQuaternion(chestInverse || new Quaternion()).add(chestCenter);
  const goal = inChestSpace(wristTarget);
  const pole = inChestSpace(poleTarget);
  const axis = unit(shoulder, goal);
  const requestedDistance = shoulder.distanceTo(goal);
  const distance = clamp(requestedDistance, Math.abs(upperLength - foreLength) + 0.001, upperLength + foreLength - 0.001);
  const along = (upperLength ** 2 + distance ** 2 - foreLength ** 2) / (2 * distance);
  const bendHeight = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  const bend = pole.sub(shoulder);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-8) bend.set(0, -1, side * 0.15);
  bend.normalize();
  const elbow = shoulder.clone().addScaledVector(axis, along).addScaledVector(bend, bendHeight);
  const wrist = elbow.clone().addScaledVector(unit(elbow, goal), foreLength);
  const upper = new Quaternion().setFromUnitVectors(unit(shoulder, sourceElbow), unit(shoulder, elbow));
  const foreWorld = new Quaternion().setFromUnitVectors(unit(sourceElbow, sourceWrist), unit(elbow, wrist));
  const fore = upper.clone().invert().multiply(foreWorld);
  return { upper, fore, wrist, elbow, shoulder, upperLength, foreLength, reachError: Math.max(0, requestedDistance - upperLength - foreLength) };
}

function measureStock(rifle, bounds) {
  // The butt pad is a measured rear surface, not the height of the handguard.
  // A rear-face average avoids anchoring the shoulder to a sight or magazine.
  rifle.updateMatrixWorld(true);
  const rearX = Number.isFinite(bounds.min.x) ? bounds.min.x : -0.3;
  const point = new Vector3();
  let count = 0, y = 0, z = 0;
  rifle.traverse((object) => {
    const positions = object.geometry?.attributes?.position;
    if (!positions) return;
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld);
      if (point.x > rearX + 0.035) continue;
      y += point.y;
      z += point.z;
      count++;
    }
  });
  return new Vector3(rearX, count ? y / count : 0, count ? z / count : 0);
}

export function createGripSolver(rifle, asset) {
  rifle.rotation.set(0, -Math.PI / 2, 0);
  rifle.position.set(0, 0, 0);
  rifle.updateMatrixWorld(true);
  // Measure before attaching muzzle FX so a flash cannot move the stock anchor.
  const bounds = new Box3().setFromObject(rifle);
  const stock = measureStock(rifle, bounds);
  // A pistol has no butt to seat: it is held out in both hands, its grip as far ahead of the
  // shoulder as a rifle's.
  if (asset?.def?.id === "magnum" || asset?.def?.id === "revolver") stock.x -= 0.24;
  const fore = asset?.anchors?.fore
    ? new Vector3(...asset.anchors.fore).applyQuaternion(rifle.quaternion)
    : new Vector3(0.18, 0.02, 0);
  // A support hand holds the reachable handguard/receiver, never the muzzle.
  const supportLimit = { bully: 0.12, magnum: 0.08, revolver: 0.08 }[asset?.def?.id] ?? 0.2;
  const supported = clamp(fore.x, 0.07, supportLimit);
  if (fore.x > 1e-6) fore.y *= supported / fore.x;
  fore.x = supported;
  return function solveGrip(aim, recoil = 0) {
    // Shoulder and weapon share the same untwisted forward frame. The butt pad
    // seats behind the right pectoral; neither the neck nor shoulders scale.
    const stockTarget = HIP_STOCK.clone().lerp(SHOULDER_STOCK, aim);
    const right = stockTarget.clone().sub(stock);
    right.x -= recoil * 0.025;
    // Low-ready keeps the support hand near the receiver. It travels forward
    // along the handguard as the rifle rises instead of overreaching sideways.
    const support = fore.clone().multiplyScalar(0.3 + 0.7 * clamp(aim, 0, 1));
    const left = right.clone().add(support);
    // The wrist stops short of the palm contact point. This preserves the real
    // arm lengths instead of stretching the support shoulder to a distant grip.
    left.z -= 0.08 * aim;
    const shoulderStock = right.clone().add(stock);
    const gun = right.clone();
    gun.y -= CHEST_Y;
    return {
      gun,
      mount: [gun.x, gun.y + CHEST_Y, gun.z],
      stock: shoulderStock,
      hands: { R: right.toArray(), L: left.toArray() },
      fore: left,
      muzzleLocal: asset?.anchors?.muzzle ? new Vector3(...asset.anchors.muzzle).applyQuaternion(rifle.quaternion).add(gun) : null,
    };
  };
}
