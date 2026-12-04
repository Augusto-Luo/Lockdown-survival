import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";


export const CAMPUS_ARENA = Object.freeze({
  minX: -103,
  maxX: -28,
  minZ: -54,
  maxZ: 24,
});

// This index is for choosing supported, unobstructed spawn points at load time.
// Runtime movement and projectiles use the dedicated campus physics service.
export function createCampusFloorQuery(map, bounds = CAMPUS_ARENA) {
  const cellSize = 8,
    floorCells = new Map(),
    obstacleCells = new Map();
  const triangles = map.floorTriangles || [];
  const key = (x, z) => `${x},${z}`;
  function insert(table, item, x0, x1, z0, z1) {
    if (
      x1 < bounds.minX - 3 ||
      x0 > bounds.maxX + 3 ||
      z1 < bounds.minZ - 3 ||
      z0 > bounds.maxZ + 3
    )
      return;
    for (
      let z = Math.floor(Math.max(z0, bounds.minZ - 3) / cellSize);
      z <= Math.floor(Math.min(z1, bounds.maxZ + 3) / cellSize);
      z++
    )
      for (
        let x = Math.floor(Math.max(x0, bounds.minX - 3) / cellSize);
        x <= Math.floor(Math.min(x1, bounds.maxX + 3) / cellSize);
        x++
      ) {
        const id = key(x, z);
        if (!table.has(id)) table.set(id, []);
        table.get(id).push(item);
      }
  }
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const ax = triangles[i],
      az = triangles[i + 2],
      bx = triangles[i + 3],
      bz = triangles[i + 5],
      cx = triangles[i + 6],
      cz = triangles[i + 8];
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(denominator) < 1e-8) continue;
    insert(
      floorCells,
      { i, denominator },
      Math.min(ax, bx, cx),
      Math.max(ax, bx, cx),
      Math.min(az, bz, cz),
      Math.max(az, bz, cz),
    );
  }
  for (const box of map.colliders || [])
    insert(obstacleCells, box, box.minX, box.maxX, box.minZ, box.maxZ);
  function sampleFloor(x, z, maxY = Infinity) {
    let height = -Infinity;
    for (const { i, denominator } of floorCells.get(
      key(Math.floor(x / cellSize), Math.floor(z / cellSize)),
    ) || []) {
      const u =
        ((triangles[i + 5] - triangles[i + 8]) * (x - triangles[i + 6]) +
          (triangles[i + 6] - triangles[i + 3]) * (z - triangles[i + 8])) /
        denominator;
      const v =
        ((triangles[i + 8] - triangles[i + 2]) * (x - triangles[i + 6]) +
          (triangles[i] - triangles[i + 6]) * (z - triangles[i + 8])) /
        denominator;
      if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue;
      const y =
        u * triangles[i + 1] +
        v * triangles[i + 4] +
        (1 - u - v) * triangles[i + 7];
      if (y <= maxY + 0.025 && y > height) height = y;
    }
    return height;
  }
  function isClear(x, y, z, radius = 0.36, height = 1.65) {
    const touched = new Set();
    for (
      let iz = Math.floor((z - radius) / cellSize);
      iz <= Math.floor((z + radius) / cellSize);
      iz++
    )
      for (
        let ix = Math.floor((x - radius) / cellSize);
        ix <= Math.floor((x + radius) / cellSize);
        ix++
      )
        for (const b of obstacleCells.get(key(ix, iz)) || []) {
          if (touched.has(b)) continue;
          touched.add(b);
          if (
            b.maxY <= y + 0.1 ||
            b.minY >= y + height ||
            x + radius <= b.minX ||
            x - radius >= b.maxX ||
            z + radius <= b.minZ ||
            z - radius >= b.maxZ
          )
            continue;
          return false;
        }
    return true;
  }
  function supported(x, z, maxY = 1, radius = 0.38) {
    const y = sampleFloor(x, z, maxY);
    if (!Number.isFinite(y) || !isClear(x, y, z, radius)) return null;
    for (const [dx, dz] of [
      [radius, 0],
      [-radius, 0],
      [0, radius],
      [0, -radius],
    ]) {
      const edge = sampleFloor(x + dx, z + dz, y + 0.12);
      if (!Number.isFinite(edge) || y - edge > 0.28 || edge - y > 0.14)
        return null;
    }
    return new Vector3(x, y + 0.025, z);
  }
  function findSupport(x, z, maxY = 1, radius = 0.38, search = 3) {
    let point = supported(x, z, maxY, radius);
    if (point) return point;
    for (let ring = 0.5; ring <= search; ring += 0.5)
      for (let step = 0; step < 12; step++) {
        const a = (step * Math.PI) / 6;
        point = supported(
          x + Math.cos(a) * ring,
          z + Math.sin(a) * ring,
          maxY,
          radius,
        );
        if (point) return point;
      }
    return null;
  }
  return {
    sampleFloor,
    isClear,
    supported,
    findSupport,
    cellCount: floorCells.size,
  };
}

export function createCampusGroundField(query, bounds, colliders = []) {
  const clearOfExpansion = (pos) => colliders.every((box) =>
    box.maxY <= pos.y + 0.1 || box.minY >= pos.y + 1.75 ||
    pos.x + 0.42 <= box.minX || pos.x - 0.42 >= box.maxX ||
    pos.z + 0.42 <= box.minZ || pos.z - 0.42 >= box.maxZ);
  const points = [];
  const fieldStep = 18;
  let row = 0;
  for (let z = bounds.minZ + 9; z <= bounds.maxZ - 6; z += fieldStep, row++) {
    for (let x = bounds.minX + 9 + (row % 2) * 4; x <= bounds.maxX - 6; x += fieldStep) {
      const pos = query.findSupport(x, z, 1, 0.45, 1.2);
      if (!pos || !clearOfExpansion(pos)) continue;
      const sectorX = Math.floor((pos.x - bounds.minX) / 44);
      const sectorZ = Math.floor((pos.z - bounds.minZ) / 44);
      points.push({
        id: `field-${sectorX}-${sectorZ}-${points.length}`,
        type: "ground",
        zone: `field-${sectorX}-${sectorZ}`,
        pos,
        spawnRadius: 0,
      });
    }
  }
  return points;
}

export function createCampusRaidPoints(query) {
  function chooseOpen(x, z, maxY = 1, occupied = [], clearance = 0) {
    for (let ring = 0; ring <= 6; ring += 0.75) {
      const steps = ring === 0 ? 1 : 16;
      for (let step = 0; step < steps; step++) {
        const angle = step * Math.PI / 8;
        const pos = query.supported(x + Math.cos(angle) * ring, z + Math.sin(angle) * ring, maxY, 0.45);
        if (pos && occupied.every((other) => other.distanceToSquared(pos) >= clearance ** 2)) return pos;
      }
    }
    return null;
  }
  const playerStarts = [
    { id: "dock", label: "西侧装卸场", short: "A", x: -88, z: -14 },
    { id: "gate", label: "北门岗哨", short: "B", x: -98, z: -48 },
    { id: "boulevard", label: "北侧林荫道", short: "C", x: -11, z: -85 },
    { id: "link", label: "B12 连廊", short: "D", x: 4, z: 73 },
  ].map((point) => {
    const pos = chooseOpen(point.x, point.z);
    if (!pos) return null;
    return { ...point, pos, yaw: Math.atan2(pos.x + 45, pos.z + 15) };
  }).filter(Boolean).filter((point, index, list) =>
    list.findIndex((other) => other.pos.distanceToSquared(point.pos) < 64) === index);
  const extractions = [
    { id: "recycling", label: "回收分选区撤离点", short: "A", x: -65, z: 23 },
    { id: "north", label: "北部林区撤离点", short: "B", x: -20, z: -145 },
    { id: "link", label: "B12 连廊撤离点", short: "C", x: 4, z: 73 },
    { id: "east", label: "东部道路撤离点", short: "D", x: 115, z: 72 },
  ].map((point) => {
    const pos = chooseOpen(point.x, point.z);
    return pos ? { id: point.id, label: point.label, short: point.short, pos, radius: 3.6 } : null;
  }).filter(Boolean);
  const lootPoints = [];
  for (const point of [
    { id: "yard-salvage", label: "回收分选箱", container: "recycling", tier: "salvage", x: -62, z: 20 },
    { id: "boulevard-ammo", label: "林荫道弹药箱", container: "ammo", tier: "ammo", x: -8, z: -82 },
    { id: "gate-military", label: "北门军规箱", container: "military", tier: "military", x: -101, z: -44 },
    { id: "upper-military", label: "R05 环廊军规箱", container: "military", tier: "military", x: -82, z: -33.5, maxY: 10 },
    { id: "link-salvage", label: "B12 回收箱", container: "recycling", tier: "salvage", x: 7, z: 70 },
    { id: "north-medical", label: "北部林区医疗箱", container: "health", tier: "medical", x: -17, z: -142 },
    { id: "east-military", label: "东部道路军规箱", container: "military", tier: "military", x: 112, z: 69 },
    { id: "east-supply", label: "东南部补给箱", container: "military", tier: "supply", x: 90, z: 60 },
    { id: "checkpoint-ammo", label: "北部检查站弹药箱", container: "ammo", tier: "ammo", x: 88, z: -87 },
  ]) {
    const occupied = [...playerStarts, ...extractions, ...lootPoints].map((entry) => entry.pos);
    const pos = chooseOpen(point.x, point.z, point.maxY ?? 1, occupied, 2.4);
    if (pos) lootPoints.push({ ...point, pos, radius: 1.4 });
  }
  return { playerStarts, extractions, lootPoints };
}

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`Campus data failed: ${response.status} ${url}`);
  return response.json();
}

export function addCampusOriginalSolids(mapConfig) {
  const solids = [{
    id: "original-north-green-block",
    minX: 35, maxX: 69.9, minZ: -143.8, maxZ: -112.4,
    minY: 0.25, maxY: 20.4,
    walkable: false, surface: "concrete",
  }];
  for (const box of solids) {
    if (mapConfig.colliders.some((entry) => entry.id === box.id)) continue;
    mapConfig.colliders.push(box);
  }
}

export async function createCampusLevel(context) {
  const started = performance.now();
  const asset = (name) =>
    new URL(
      `${import.meta.env?.BASE_URL || "./"}campus/${name}`,
      document.baseURI,
    ).href;
  const [gltf, mapConfig, ballisticData] = await Promise.all([
    new GLTFLoader().loadAsync(asset("campus.glb")),
    fetchJSON(asset("map.json")),
    fetchJSON(asset("ballistic.json")),
  ]);
  addCampusOriginalSolids(mapConfig);
  const root = new Group();
  root.name = "campus-level";
  root.add(gltf.scene);
  context.scene.add(root);
  root.updateMatrixWorld(true);
  const worldBounds = mapConfig.bounds || CAMPUS_ARENA;
  const query = createCampusFloorQuery(mapConfig, worldBounds);
  const stats = {
    meshes: 0,
    instanceGroups: 0,
    instances: 0,
    triangles: 0,
    shadowCasters: 0,
    materials: 0,
    floorCells: query.cellCount,
  };
  const materials = new Set(),
    textures = new Set(),
    geometries = new Set();
  const shadowBounds = new Box3(
    new Vector3(-132, -5, -88),
    new Vector3(-18, 32, 37),
  );
  const receiverBounds = new Box3(
    new Vector3(-106, -5, -57),
    new Vector3(-25, 32, 27),
  );
  const meshBounds = new Box3();
  const maxAnisotropy = Math.min(
    4,
    context.render.renderer.capabilities.getMaxAnisotropy(),
  );
  root.traverse((object) => {
    if (object.isMesh) {
      stats.meshes++;
      geometries.add(object.geometry);
      object.geometry.computeBoundingBox();
      object.geometry.computeBoundingSphere();
      if (object.isInstancedMesh) {
        object.computeBoundingBox();
        object.computeBoundingSphere();
        stats.instanceGroups++;
        stats.instances += object.count;
      }
      meshBounds
        .copy(
          object.isInstancedMesh
            ? object.boundingBox
            : object.geometry.boundingBox,
        )
        .applyMatrix4(object.matrixWorld);
      object.userData.campusBounds = meshBounds.clone();
      const mats = Array.isArray(object.material)
        ? object.material
        : [object.material];
      // Preserve the export's cells and tree instances; shadowing far foliage
      // would redraw most of the campus without affecting the arena's light.
      object.castShadow =
        meshBounds.intersectsBox(shadowBounds) &&
        mats.some((m) => !/^(WET_|LEAF_|GLASS_)/i.test(m.name));
      object.receiveShadow = meshBounds.intersectsBox(receiverBounds);
      if (object.castShadow) stats.shadowCasters++;
      const copies = object.isInstancedMesh ? object.count : 1;
      stats.triangles +=
        ((object.geometry.index?.count ||
          object.geometry.attributes.position.count) /
          3) *
        copies;
      for (const material of mats) {
        materials.add(material);
        for (const texture of Object.values(material))
          if (texture?.isTexture && !textures.has(texture)) {
            textures.add(texture);
            texture.anisotropy = maxAnisotropy;
          }
        if (material.transmission > 0) material.transmission = 0;
      }
    }
    // Every object is static. Enemies, particles and supply indicators live in
    // their own dynamic groups and are not frozen here.
    object.matrixAutoUpdate = false;
  });
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    object.matrixWorldAutoUpdate = false;
  });
  stats.materials = materials.size;

  const choose = (x, z, maxY = 1, search = 3) =>
    query.findSupport(x, z, maxY, 0.38, search);
  const playerPos = choose(-88, -14, 1, 5) || choose(-98, -48, 1, 3);
  if (!playerPos) throw new Error("Campus arena has no supported player spawn");
  const enemySpawns = [];
  const groundCandidates = [
    [-98, -48],
    [-100, -12],
    [-88, 20],
    [-61, 20],
    [-39, 12],
    [-58, -49],
    [-96, 3],
    [-74, -15],
    [-59, -22],
    [-36, -30],
    [-80, -50],
    [-54, 14],
    [-53, -44.34, 5.08],
    [-64.25, -41.55, 7.45],
    [-49.5, -44, 8.58],
    [-33.5, -40, 8.58],
    [-90.1, -45.5, 9.7],
    [-55.9, -45.5, 9.7],
    [-90.1, -21.4, 9.7],
    [-55.9, -21.4, 9.7],
    [-82, -33.5, 9.7],
  ];
  for (let i = 0; i < groundCandidates.length; i++) {
    const [x, z, maxY = 1] = groundCandidates[i];
    const pos = choose(x, z, maxY, i >= 12 ? 0.5 : 2.5);
    if (pos && (i < 12 || pos.y > 3))
      enemySpawns.push({
        type: "ground",
        pos,
        zone: pos.y > 3 ? "upper" : "yard",
        spawnRadius: 0,
      });
  }
  for (const [x, z, y] of [
    [-96, -42, 8],
    [-94, 15, 9],
    [-59, 17, 10],
    [-32, -24, 12],
    [-49, -49, 14],
    [-76, -14, 9],
  ]) {
    if (query.isClear(x, y, z, 0.8, 2))
      enemySpawns.push({
        type: "air",
        pos: new Vector3(x, y, z),
        zone: "yard",
        spawnRadius: 0,
      });
  }
  // Cover samples sit beside the already exported sorting stations, rather
  // than adding another collection of collision boxes to the map.
  const coverPoints = [];
  for (const [x, z] of [
    [-91, -16],
    [-93.2, -28],
    [-83, -31],
    [-79.8, -39],
    [-76.5, -20],
    [-67, -25],
    [-84, 9],
    [-77, 7],
    [-88, -4],
    [-68, 12],
    [-59, 6],
    [-72, -7],
    [-51, 10],
    [-43, -4],
    [-56, -13],
  ]) {
    const pos = choose(x, z, 1, 2);
    if (pos) coverPoints.push(pos);
  }
  const supplyRoot = new Group();
  supplyRoot.name = "campus-supplies";
  context.scene.add(supplyRoot);
  const supplyGeometry = new BoxGeometry(0.86, 0.48, 0.58);
  const markGeometry = new BoxGeometry(0.12, 0.018, 0.42);
  const supplyMaterials = [],
    supplyPoints = [];
  for (const [i, x, z, kind, label, color] of [
    [0, -89, -14, "health", "医疗补给", 0x79dbc1],
    [1, -56, 15, "ammo", "弹药补给", 0xffbc60],
  ]) {
    const pos = choose(x, z, 1, 3);
    if (!pos) continue;
    const object = new Group();
    object.name = `supply-${kind}`;
    object.position.copy(pos);
    const material = new MeshStandardMaterial({
      color: 0x283d3b,
      metalness: 0.35,
      roughness: 0.34,
    });
    const markMaterial = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.6,
      roughness: 0.4,
    });
    supplyMaterials.push(material, markMaterial);
    const crate = new Mesh(supplyGeometry, material);
    crate.position.y = 0.24;
    crate.castShadow = crate.receiveShadow = true;
    object.add(crate);
    for (const angle of kind === "health" ? [0, Math.PI / 2] : [Math.PI / 2]) {
      const mark = new Mesh(markGeometry, markMaterial);
      mark.position.y = 0.49;
      mark.rotation.y = angle;
      object.add(mark);
    }
    object.userData.supply = kind;
    supplyRoot.add(object);
    // Supply cases are pickup markers, not movement obstacles.
    supplyPoints.push({
      id: `campus-${kind}-${i}`,
      label,
      kind,
      pos: pos.clone(),
      radius: 2.1,
      object,
    });
  }
  const groundField = createCampusGroundField(query, worldBounds);
  enemySpawns.push(...groundField);
  const { playerStarts, extractions, lootPoints } = createCampusRaidPoints(query);
  supplyPoints.push(...lootPoints);
  stats.loadedMs = performance.now() - started;
  stats.enemySpawns = enemySpawns.length;
  stats.groundField = groundField.length;
  stats.originalMap = true;
  stats.lootFixtures = supplyPoints.length;
  console.info("[campus] level", stats);
  return {
    root,
    mapConfig,
    ballisticData,
    arena: worldBounds,
    arenaBounds: worldBounds,
    playerStart: playerStarts[0] || { pos: playerPos, yaw: -Math.PI / 2 },
    playerStarts,
    extractions,
    enemySpawns,
    coverPoints,
    supplyPoints,
    ladders: (mapConfig.ladders || []).filter(
      (ladder) =>
        [ladder.x, ladder.exitX].every(
          (x) => x > worldBounds.minX && x < worldBounds.maxX,
        ) &&
        [ladder.z, ladder.exitZ].every(
          (z) => z > worldBounds.minZ && z < worldBounds.maxZ,
        ),
    ),
    objectives: [],
    extraction: { pos: playerPos.clone(), radius: 0 },
    zones: [
      { name: "yard", min: [-103, -54], max: [-28, 24] },
      { name: "upper", min: [-93, -53], max: [-28, -19] },
      { name: "b12", min: [-28, 24], max: [120, 126] },
      { name: "north", min: [-60, -150], max: [100, -54] },
    ],
    interiorBoxes: [],
    skylights: [],
    shedLights: [],
    placed: [],
    vantage: {
      stairsFoot: new Vector3(-53, 0.45, -32.3),
      roof: new Vector3(-53, 8.5, -44),
    },
    cinematicPath: [
      { pos: [-92, 6.8, 18], look: [-72, 1.2, -20] },
      { pos: [-62, 10, -18], look: [-52, 3, -42] },
      { pos: [-32, 13, -44], look: [-70, 3, -28] },
    ],
    sampleFloor: query.sampleFloor,
    isSpawnClear: query.isClear,
    groundSurfaceAt: () => "concrete",
    stats,
    update() {},
    dispose() {
      context.scene.remove(root, supplyRoot);
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      supplyGeometry.dispose();
      markGeometry.dispose();
      for (const material of supplyMaterials) material.dispose();
    },
  };
}
