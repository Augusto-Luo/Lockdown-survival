// First-person line arms. Each arm is a glove on the weapon plus one thin
// forearm segment that pivots about an elbow fixed in camera space, so the arm
// swings naturally while the weapon tilts, recoils or reloads instead of
// sweeping across the view as a rigid block.
import { Group, Mesh, Vector3 } from "../vendor/three-r180.js";
import { ShapeBuilder, operatorMaterial } from "../enemies/operator-mesh.js";

const INK = 0x14181c;
const LIMB = 0xdfe6dc;
const ACCENT = 0xb4ff33;
const AXIS = new Vector3(0, 0, 1);
const direction = new Vector3();

let gloveGeometry = null;
let forearmGeometry = null;

function geometries() {
  if (!gloveGeometry) {
    const glove = new ShapeBuilder(false);
    glove.box(0, 0, 0.02, 0.05, 0.056, 0.085, 0, INK, 0, [0.88, 0.88]);
    glove.box(0, 0.03, 0.03, 0.01, 0.005, 0.05, 0, ACCENT, 1.4);
    glove.box(0, 0, 0.085, 0.056, 0.06, 0.04, 0, INK);
    gloveGeometry = glove.build();
    // Unit-length forearm along +Z, stretched to the elbow every frame.
    const forearm = new ShapeBuilder(false);
    forearm.prism([0, 0, 0.09], [0, 0, 1], 0.017, 0.024, 5, 0, LIMB, 0.35);
    forearmGeometry = forearm.build();
  }
  return { gloveGeometry, forearmGeometry };
}

// Elbow anchors in camera space (metres): just outside the bottom corners.
export const ELBOWS = Object.freeze({
  right: Object.freeze([0.3, -0.46, 0.02]),
  left: Object.freeze([-0.27, -0.44, -0.14]),
});

export function createLineArm(side) {
  const { gloveGeometry: glove, forearmGeometry: forearm } = geometries();
  const group = new Group();
  group.name = "line-arm-" + side;
  const hand = new Mesh(glove, operatorMaterial("view"));
  const limb = new Mesh(forearm, operatorMaterial("view"));
  for (const mesh of [hand, limb]) {
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  group.userData.limb = limb;
  group.userData.side = side;
  return group;
}

// Point the arm from its hand (group origin, parent space) at `elbow`, given
// in the same parent space.
export function aimLineArm(arm, elbow) {
  direction.copy(elbow).sub(arm.position);
  const length = direction.length();
  if (length < 1e-4) return;
  arm.quaternion.setFromUnitVectors(AXIS, direction.multiplyScalar(1 / length));
  arm.userData.limb.scale.z = Math.max(0.2, length);
}
