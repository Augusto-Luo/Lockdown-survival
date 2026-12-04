// Minecraft-style block arms: one plain skin-tone cuboid plus a dark cuff.
// No palm, finger or thumb pieces — the cuboid end simply meets the grip.
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "../vendor/three-r180.js";

const SKIN = new MeshStandardMaterial({ color: 0xd9b38c, roughness: 0.95 });
const CUFF = new MeshStandardMaterial({ color: 0x1d2126, roughness: 0.95 });

// A straight block limb between two points, Minecraft style.
function limb(parent, from, to, width, material) {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mesh = new Mesh(new BoxGeometry(width, width, len), material);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), dir.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

export function createBlockArm(side) {
  const group = new Group();
  group.name = "block-arm-" + side;
  if (side === "right") {
    limb(group, [0, -0.01, 0.01], [0.05, -0.24, 0.26], 0.085, SKIN);
    limb(group, [0.05, -0.24, 0.26], [0.08, -0.32, 0.35], 0.092, CUFF);
  } else {
    limb(group, [0, -0.03, 0], [-0.07, -0.24, 0.22], 0.085, SKIN);
    limb(group, [-0.07, -0.24, 0.22], [-0.12, -0.31, 0.31], 0.092, CUFF);
  }
  return group;
}
