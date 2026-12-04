// Environmental loot fixtures. These are architectural props, not floating
// reward markers: the closest solid fixture owns the search interaction.
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "../vendor/three-r180.js";

const PALETTE = {
  shell: 0x29383a,
  panel: 0x405153,
  edge: 0x74827a,
  dark: 0x0b1417,
  recycle: 0x65bca7,
  amber: 0xdbad57,
  white: 0xbac9c0,
};

function material(color, metalness = 0.25, roughness = 0.72) {
  return new MeshStandardMaterial({ color, metalness, roughness });
}

export function createContainerModel(kind = "military") {
  const group = new Group();
  group.name = `environment-loot-${kind}`;
  const mats = {};
  for (const [name, color] of Object.entries(PALETTE)) mats[name] = material(color, name === "edge" ? 0.58 : 0.22);
  const resources = new Set(Object.values(mats));
  function box(parent, w, h, d, x, y, z, mat) {
    const geometry = new BoxGeometry(w, h, d);
    resources.add(geometry);
    const mesh = new Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  let lid = null;
  let openAxis = "x";
  if (["recycling", "waste"].includes(kind)) {
    box(group, 1.18, 0.94, 0.76, 0, 0.52, 0, mats.shell);
    box(group, 1.08, 0.12, 0.64, 0, 0.1, 0, mats.dark);
    box(group, 1.2, 0.07, 0.79, 0, 0.98, 0, mats.edge);
    lid = new Group();
    lid.position.set(0, 1.03, -0.36);
    box(lid, 1.22, 0.085, 0.8, 0, 0.015, 0.36, mats.panel);
    box(lid, 0.4, 0.065, 0.08, 0, 0.085, 0.62, mats.edge);
    group.add(lid);
    for (let i = 0; i < (kind === "recycling" ? 3 : 2); i++) {
      const x = (i - (kind === "recycling" ? 1 : 0.5)) * 0.32;
      box(group, 0.25, 0.07, 0.018, x, 0.76, 0.389, mats.dark);
      box(group, 0.22, 0.028, 0.024, x, 0.65, 0.393, kind === "recycling" ? (i === 1 ? mats.amber : mats.recycle) : mats.white);
    }
    box(group, 0.025, 0.64, 0.026, 0, 0.4, 0.395, mats.edge);
  } else if (["wall", "bunker"].includes(kind)) {
    box(group, 0.92, 1.02, 0.13, 0, 1.06, 0, mats.dark);
    box(group, 0.85, 0.94, 0.16, 0, 1.06, 0.035, mats.panel);
    box(group, 0.73, 0.68, 0.04, 0, 1.04, 0.13, mats.dark);
    lid = new Group();
    lid.position.set(-0.4, 1.05, 0.18);
    box(lid, 0.78, 0.82, 0.038, 0.39, 0, 0, mats.shell);
    box(lid, 0.48, 0.23, 0.012, 0.39, 0.2, 0.026, mats.dark);
    box(lid, 0.37, 0.025, 0.016, 0.39, 0.23, 0.035, mats.recycle);
    box(lid, 0.24, 0.015, 0.016, 0.34, 0.17, 0.035, mats.white);
    box(lid, 0.045, 0.22, 0.065, 0.69, -0.1, 0.045, mats.edge);
    group.add(lid);
    openAxis = "y";
  } else {
    box(group, 0.88, 0.42, 0.6, 0, 0.23, 0, mats.shell);
    box(group, 0.94, 0.055, 0.65, 0, 0.06, 0, mats.dark);
    for (const x of [-0.32, 0.32]) box(group, 0.055, 0.43, 0.63, x, 0.23, 0, mats.edge);
    lid = new Group();
    lid.position.set(0, 0.46, -0.28);
    box(lid, 0.89, 0.065, 0.6, 0, 0.01, 0.28, mats.panel);
    box(lid, 0.26, 0.02, 0.36, 0, 0.048, 0.28, kind === "health" ? mats.recycle : mats.amber);
    group.add(lid);
  }
  const indicatorMaterial = new MeshStandardMaterial({ color: 0x75c5a4, emissive: 0x316f55, emissiveIntensity: 0.35, roughness: 0.45 });
  resources.add(indicatorMaterial);
  const wallMounted = ["wall", "bunker"].includes(kind);
  const indicator = box(group, 0.065, 0.065, 0.028, 0.34, wallMounted ? 1.51 : ["military", "health", "ammo"].includes(kind) ? 0.36 : 0.85, wallMounted ? 0.225 : 0.402, indicatorMaterial);
  group.userData.containerModel = true;
  group.userData.lid = lid;
  group.userData.indicator = indicator;
  group.userData.openAxis = openAxis;
  group.userData.dispose = () => { for (const resource of resources) resource.dispose(); };
  return group;
}

export function mountContainer(point, parent) {
  let group = point.object;
  let owned = false;
  if (!group) {
    group = createContainerModel(point.container || point.kind);
    group.position.copy(point.pos);
    if (point.yaw) group.rotation.y = point.yaw;
    parent.add(group);
    owned = true;
  }
  // Existing level props are adopted once. Their original geometry stays put;
  // no duplicate crate is placed inside the medical or ammunition case.
  let attachments = null;
  if (!group.userData.containerModel) {
    if (group.userData.raidHardware) {
      attachments = group.userData.raidHardware;
    } else {
      attachments = new Group();
      attachments.name = "supply-hardware";
      const lid = new Group();
      lid.position.set(0, 0.5, -0.27);
      const hinge = new Mesh(new BoxGeometry(0.86, 0.04, 0.56), material(0x324744, 0.45, 0.42));
      hinge.position.z = 0.27;
      lid.add(hinge);
      const indicator = new Mesh(new BoxGeometry(0.065, 0.065, 0.024), new MeshStandardMaterial({ color: 0x75c5a4, emissive: 0x316f55, emissiveIntensity: 0.35 }));
      indicator.position.set(0.31, 0.36, 0.304);
      attachments.add(lid, indicator);
      attachments.userData.lid = lid;
      attachments.userData.indicator = indicator;
      attachments.userData.openAxis = "x";
      group.add(attachments);
      group.userData.raidHardware = attachments;
    }
  }
  const visual = group.userData.containerModel ? group : attachments;
  const lid = visual.userData.lid;
  const indicator = visual.userData.indicator;
  const axis = visual.userData.openAxis || "x";
  const baseRotation = lid?.rotation[axis] || 0;
  const target = {
    pos: point.pos.clone(),
    tier: point.tier || (["wall", "bunker"].includes(point.container) ? "military" : point.kind === "recycling" || point.kind === "waste" ? "salvage" : point.kind || "supply"),
    label: point.label || "场景物资",
    code: point.code || "ENVIRONMENT // RECOVER",
    kind: point.container || point.kind || "military",
    group,
    owned,
    opened: false,
    setOpened(opened) {
      if (lid) lid.rotation[axis] = baseRotation + (opened ? (axis === "y" ? -1.35 : -1.18) : 0);
      if (indicator) {
        indicator.material.color.setHex(opened ? 0x455153 : 0x75c5a4);
        indicator.material.emissive.setHex(opened ? 0x101719 : 0x316f55);
        indicator.material.emissiveIntensity = opened ? 0.1 : 0.35;
      }
    },
    dispose() {
      if (owned) {
        parent.remove(group);
        group.userData.dispose?.();
      } else if (attachments) {
        group.remove(attachments);
        delete group.userData.raidHardware;
        attachments.traverse((object) => { object.geometry?.dispose(); object.material?.dispose(); });
      }
    },
  };
  target.setOpened(false);
  return target;
}
