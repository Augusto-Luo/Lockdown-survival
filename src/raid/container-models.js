// Environmental loot fixtures. These are architectural props, not floating
// reward markers: the closest solid fixture owns the search interaction.
import { BoxGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D } from "../vendor/three-r180.js";
import { mergeGeometries } from "../vendor/BufferGeometryUtils.js";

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

// A fixture is three parts: body, lid, indicator. The panels of each are merged into one
// vertex-coloured geometry that every fixture of the same shape shares, and all of them are painted
// by one material. Mounted fixtures are drawn instanced on top of that: per shape one InstancedMesh
// of bodies and one of lids, plus two of lamps (ready, spent), so the forty fixtures of a match are
// eight draw calls in each of the main, shadow and reflection passes. They used to be four hundred
// little boxes with a material apiece.
const PAINT = new MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.72 });
const READY = new MeshStandardMaterial({ color: 0x75c5a4, emissive: 0x316f55, emissiveIntensity: 0.35, roughness: 0.45 });
const SPENT = new MeshStandardMaterial({ color: 0x455153, emissive: 0x101719, emissiveIntensity: 0.1, roughness: 0.45 });
const LAMP = new BoxGeometry(0.065, 0.065, 0.028);
const SHAPES = new Map();

function shapeOf(kind) {
  const bin = ["recycling", "waste"].includes(kind);
  const wall = ["wall", "bunker"].includes(kind);
  const crate = ["military", "health", "ammo"].includes(kind);
  const key = bin ? kind : wall ? "wall" : crate ? (kind === "health" ? "case-health" : "case") : "case-tall";
  if (SHAPES.has(key)) return SHAPES.get(key);
  const parts = { body: [], lid: [] };
  const tint = new Color();
  function box(part, w, h, d, x, y, z, color) {
    const geometry = new BoxGeometry(w, h, d).translate(x, y, z);
    tint.setHex(PALETTE[color]);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([tint.r, tint.g, tint.b], i);
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    parts[part].push(geometry);
  }
  let hinge;
  let openAxis = "x";
  if (bin) {
    box("body", 1.18, 0.94, 0.76, 0, 0.52, 0, "shell");
    box("body", 1.08, 0.12, 0.64, 0, 0.1, 0, "dark");
    box("body", 1.2, 0.07, 0.79, 0, 0.98, 0, "edge");
    hinge = [0, 1.03, -0.36];
    box("lid", 1.22, 0.085, 0.8, 0, 0.015, 0.36, "panel");
    box("lid", 0.4, 0.065, 0.08, 0, 0.085, 0.62, "edge");
    for (let i = 0; i < (kind === "recycling" ? 3 : 2); i++) {
      const x = (i - (kind === "recycling" ? 1 : 0.5)) * 0.32;
      box("body", 0.25, 0.07, 0.018, x, 0.76, 0.389, "dark");
      box("body", 0.22, 0.028, 0.024, x, 0.65, 0.393, kind === "recycling" ? (i === 1 ? "amber" : "recycle") : "white");
    }
    box("body", 0.025, 0.64, 0.026, 0, 0.4, 0.395, "edge");
  } else if (wall) {
    box("body", 0.92, 1.02, 0.13, 0, 1.06, 0, "dark");
    box("body", 0.85, 0.94, 0.16, 0, 1.06, 0.035, "panel");
    box("body", 0.73, 0.68, 0.04, 0, 1.04, 0.13, "dark");
    hinge = [-0.4, 1.05, 0.18];
    box("lid", 0.78, 0.82, 0.038, 0.39, 0, 0, "shell");
    box("lid", 0.48, 0.23, 0.012, 0.39, 0.2, 0.026, "dark");
    box("lid", 0.37, 0.025, 0.016, 0.39, 0.23, 0.035, "recycle");
    box("lid", 0.24, 0.015, 0.016, 0.34, 0.17, 0.035, "white");
    box("lid", 0.045, 0.22, 0.065, 0.69, -0.1, 0.045, "edge");
    openAxis = "y";
  } else {
    box("body", 0.88, 0.42, 0.6, 0, 0.23, 0, "shell");
    box("body", 0.94, 0.055, 0.65, 0, 0.06, 0, "dark");
    for (const x of [-0.32, 0.32]) box("body", 0.055, 0.43, 0.63, x, 0.23, 0, "edge");
    hinge = [0, 0.46, -0.28];
    box("lid", 0.89, 0.065, 0.6, 0, 0.01, 0.28, "panel");
    box("lid", 0.26, 0.02, 0.36, 0, 0.048, 0.28, kind === "health" ? "recycle" : "amber");
  }
  const weld = (list) => {
    const merged = mergeGeometries(list);
    for (const geometry of list) geometry.dispose();
    return merged;
  };
  const shape = {
    key,
    body: weld(parts.body),
    lid: weld(parts.lid),
    hinge,
    openAxis,
    lamp: [0.34, wall ? 1.51 : crate ? 0.36 : 0.85, wall ? 0.225 : 0.402],
  };
  SHAPES.set(key, shape);
  return shape;
}

// Instance pools, per parent group. A slot is one fixture's instance of one part.
const POOLS = new WeakMap();
const MOVED = new Matrix4();
const PLACED = new Matrix4();

function poolOf(parent, key, geometry, material, castShadow) {
  let pools = POOLS.get(parent);
  if (!pools) POOLS.set(parent, (pools = new Map()));
  let pool = pools.get(key);
  if (!pool) pools.set(key, (pool = { key, parent, geometry, material, castShadow, mesh: null, slots: [] }));
  return pool;
}

function claim(pool) {
  if (!pool.mesh || pool.slots.length >= pool.mesh.instanceMatrix.count) {
    const mesh = new InstancedMesh(pool.geometry, pool.material, Math.max(16, pool.slots.length * 2));
    mesh.name = `loot-${pool.key}`;
    mesh.castShadow = pool.castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // the fixtures of a pool are spread over the whole map
    if (pool.mesh) {
      mesh.instanceMatrix.array.set(pool.mesh.instanceMatrix.array);
      pool.parent.remove(pool.mesh);
      pool.mesh.dispose();
    }
    pool.mesh = mesh;
    pool.parent.add(mesh);
  }
  const slot = { pool, index: pool.slots.length };
  pool.slots.push(slot);
  pool.mesh.count = pool.slots.length;
  return slot;
}

function place(slot, matrix) {
  slot.pool.mesh.setMatrixAt(slot.index, matrix);
  slot.pool.mesh.instanceMatrix.needsUpdate = true;
}

function release(slot) {
  const { pool } = slot;
  const last = pool.slots.pop();
  if (last !== slot) {
    pool.mesh.getMatrixAt(last.index, MOVED);
    last.index = slot.index;
    pool.slots[slot.index] = last;
    place(last, MOVED);
  }
  pool.mesh.count = pool.slots.length;
  if (!pool.slots.length) {
    pool.parent.remove(pool.mesh);
    pool.mesh.dispose();
    pool.mesh = null;
    POOLS.get(pool.parent)?.delete(pool.key);
  }
}

// A stand-alone model with meshes of its own, for a fixture shown outside a pool.
export function createContainerModel(kind = "military") {
  const shape = shapeOf(kind);
  const group = new Group();
  group.name = `environment-loot-${kind}`;
  const body = new Mesh(shape.body, PAINT);
  const lid = new Mesh(shape.lid, PAINT);
  lid.position.set(...shape.hinge);
  body.castShadow = body.receiveShadow = lid.castShadow = lid.receiveShadow = true;
  const indicator = new Mesh(LAMP, READY);
  indicator.position.set(...shape.lamp);
  indicator.receiveShadow = true;
  indicator.userData.states = { ready: READY, spent: SPENT };
  group.add(body, lid, indicator);
  group.userData.containerModel = true;
  group.userData.lid = lid;
  group.userData.indicator = indicator;
  group.userData.openAxis = shape.openAxis;
  // geometry and materials belong to the module: they outlive any one fixture
  group.userData.dispose = () => {};
  return group;
}

export function mountContainer(point, parent) {
  let group = point.object;
  let owned = false;
  let instanced = null;
  if (!group) {
    // the group carries the fixture's place and its hinge; the pools draw it
    const kind = point.container || point.kind || "military";
    const shape = shapeOf(kind);
    group = new Group();
    group.name = `environment-loot-${kind}`;
    const lid = new Object3D();
    lid.position.set(...shape.hinge);
    const lamp = new Object3D();
    lamp.position.set(...shape.lamp);
    group.add(lid, lamp);
    group.userData.containerModel = true;
    group.userData.lid = lid;
    group.userData.openAxis = shape.openAxis;
    group.position.copy(point.pos);
    if (point.yaw) group.rotation.y = point.yaw;
    parent.add(group);
    owned = true;
    instanced = {
      lampNode: lamp,
      body: claim(poolOf(parent, `body-${shape.key}`, shape.body, PAINT, true)),
      lid: claim(poolOf(parent, `lid-${shape.key}`, shape.lid, PAINT, true)),
      lamp: null,
    };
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
      if (instanced) {
        group.updateMatrix();
        lid.updateMatrix();
        instanced.lampNode.updateMatrix();
        place(instanced.body, group.matrix);
        place(instanced.lid, PLACED.multiplyMatrices(group.matrix, lid.matrix));
        const pool = poolOf(parent, opened ? "lamp-spent" : "lamp-ready", LAMP, opened ? SPENT : READY, false);
        if (instanced.lamp?.pool !== pool) {
          if (instanced.lamp) release(instanced.lamp);
          instanced.lamp = claim(pool);
        }
        place(instanced.lamp, PLACED.multiplyMatrices(group.matrix, instanced.lampNode.matrix));
      } else if (indicator?.userData.states) {
        indicator.material = opened ? indicator.userData.states.spent : indicator.userData.states.ready;
      } else if (indicator) {
        indicator.material.color.setHex(opened ? 0x455153 : 0x75c5a4);
        indicator.material.emissive.setHex(opened ? 0x101719 : 0x316f55);
        indicator.material.emissiveIntensity = opened ? 0.1 : 0.35;
      }
    },
    dispose() {
      if (owned) {
        parent.remove(group);
        if (instanced) {
          for (const slot of [instanced.body, instanced.lid, instanced.lamp]) if (slot) release(slot);
          instanced = null;
        }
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
