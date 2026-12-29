// The research station's inside, taken apart from the rest of the map when the level loads.
//
// The export batches the map by material and by 64 m cells, so a laboratory wall and the freight yard
// two streets away can be one mesh. Two things follow from splitting off what lies in the rooms:
//  - it gets materials of its own: without power (nothing in there glows), dry, with a polished floor
//    (src/campus-weather/weather.js, `indoors`);
//  - only what an eye can see is drawn. The station meets the outside at three windows and three gates,
//    and nowhere else, so from inside only the batches behind one of those are drawn, and from outside
//    its rooms are drawn only through them.
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, Frustum, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Plane, Sphere, Vector3 } from "../vendor/three-r180.js";
import { STATION_FLOOR, STATION_GATES, STATION_LEDGES, STATION_PORTALS, STATION_SHEETS, STATION_WINDOWLESS, behindMast, gloomAt, stationRoomAt, stationZoneAt, throughWell } from "./station-rooms.js";

const NEAR = 1.2; // metres: this close to an opening everything beyond it may be in view
const SEEN_IN = 70; // metres from which the unlit rooms are made out through a window

export function splitStation(root) {
  const inside = [], copies = new Map(), found = [];
  root.traverse((mesh) => {
    if (mesh.isMesh && !mesh.isInstancedMesh && !/^play[hu]/.test(mesh.name) && mesh.geometry.index && !mesh.geometry.groups.length && !Array.isArray(mesh.material)) found.push(mesh);
  });
  const reach = new Box3(new Vector3(-22, 0, -124), new Vector3(78, 12, -23));
  for (const mesh of found) {
    const { geometry } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!reach.intersectsBox(geometry.boundingBox)) continue;
    const zones = sortTriangles(geometry);
    if (!zones) continue;
    let material = copies.get(mesh.material);
    if (!material) copies.set(mesh.material, (material = unlit(mesh.material)));
    for (const [zone, triangles] of zones.in) {
      const part = new Mesh(gather(geometry, triangles), material);
      part.name = `station_${zone}_${mesh.name}`;
      part.receiveShadow = mesh.receiveShadow;
      part.matrixAutoUpdate = part.matrixWorldAutoUpdate = false;
      part.matrix.copy(mesh.matrix);
      part.matrixWorld.copy(mesh.matrixWorld);
      part.layers.mask = mesh.layers.mask;
      part.userData = { ...mesh.userData, campusBounds: part.geometry.boundingBox.clone(), station: zone };
      mesh.parent.add(part);
      inside.push(part);
    }
    if (!zones.out.length) {
      mesh.parent.remove(mesh);
      continue;
    }
    geometry.setIndex(new BufferAttribute(new geometry.index.array.constructor(zones.out), 1));
    bound(geometry);
    mesh.userData.campusBounds = geometry.boundingBox.clone();
  }
  return inside;
}

// The mesh's triangles by where their middle lies: in which part of the station, or out of it. The yard's
// large ones, which only pass through under a stair, stay with the yard.
function sortTriangles({ attributes: { position }, index: { array } }) {
  const P = position.array, inside = new Map(), out = [];
  for (let i = 0; i + 2 < array.length; i += 3) {
    const a = array[i] * 3, b = array[i + 1] * 3, c = array[i + 2] * 3,
      zone = stationZoneAt((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3);
    if (!zone || [a, b, c].some((v) => !stationRoomAt(P[v], P[v + 1], P[v + 2], 0.7))) out.push(array[i], array[i + 1], array[i + 2]);
    else {
      if (!inside.has(zone)) inside.set(zone, []);
      inside.get(zone).push(array[i], array[i + 1], array[i + 2]);
    }
  }
  return inside.size ? { in: inside, out } : null;
}

// A geometry of its own from some of another's triangles.
function gather(source, triangles) {
  const to = new Map(), from = [], index = new Uint32Array(triangles.length);
  for (const [i, v] of triangles.entries()) {
    let n = to.get(v);
    if (n === undefined) {
      to.set(v, (n = from.length));
      from.push(v);
    }
    index[i] = n;
  }
  const geometry = new BufferGeometry();
  for (const [name, { array, itemSize, normalized }] of Object.entries(source.attributes)) {
    const own = new array.constructor(from.length * itemSize);
    for (const [n, v] of from.entries()) for (let k = 0; k < itemSize; k++) own[n * itemSize + k] = array[v * itemSize + k];
    geometry.setAttribute(name, new BufferAttribute(own, itemSize, normalized));
  }
  geometry.setIndex(new BufferAttribute(from.length > 65535 ? index : new Uint16Array(index), 1));
  bound(geometry);
  return geometry;
}

// Round the triangles that are drawn, not round every vertex the buffers hold.
function bound(geometry) {
  const { position } = geometry.attributes, { array } = geometry.index, box = new Box3(), p = new Vector3();
  for (let i = 0; i < array.length; i++) box.expandByPoint(p.fromBufferAttribute(position, array[i]));
  geometry.boundingBox = box;
  geometry.boundingSphere = box.getBoundingSphere(new Sphere());
}

function unlit(material) {
  const copy = material.clone();
  copy.name = material.name; // the weather pass sorts materials by name
  copy.userData = { ...material.userData, indoors: STATION_WINDOWLESS };
  if (copy.emissive) copy.emissiveIntensity = 0;
  return copy;
}

function sheets() {
  const at = [], index = [];
  for (const corners of [...STATION_SHEETS, ...STATION_LEDGES]) {
    const n = at.length / 3;
    at.push(...corners.flat());
    index.push(n, n + 1, n + 2, n, n + 2, n + 3); // a ledge faces down
    if (!STATION_LEDGES.includes(corners)) index.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }
  const geometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(at, 3)).setIndex(index);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: 0, fog: false }));
  mesh.name = "station_sheets";
  mesh.visible = false;
  return mesh;
}

// Roller shutters that close an arena's doors for a match fought inside (3v3 对抗): corrugated slats
// between two rails, with a band of colour. One mesh for all of `gates`, each { a, b, minY, maxY }.
const SLAT = 0.122, SLATS = [[0, 0], [0.018, 0.026], [0.086, 0.026], [0.104, 0]]; // one slat: metres up, metres out
const PAINT = { slat: [0.3, 0.32, 0.35], rail: [0.09, 0.095, 0.11], foot: [0.62, 0.63, 0.6] };
export function rollerShutters(gates, { name, band }) {
  const position = [], normal = [], color = [], index = [];
  for (const { a, b, minY, maxY } of gates) {
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]), ax = (b[0] - a[0]) / width, az = (b[1] - a[1]) / width;
    // across the opening, up, and out of the station
    const quad = (corners, [ny, no], paint) => {
      const n = position.length / 3;
      for (const [s, y, o] of corners) {
        position.push(a[0] + ax * s + az * o, y, a[1] + az * s - ax * o);
        normal.push(az * no, ny, -ax * no);
        color.push(...paint);
      }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const strip = (s0, s1, y0, o0, y1, o1, paint) => {
      const length = Math.hypot(y1 - y0, o1 - o0) || 1;
      quad([[s0, y0, o0], [s1, y0, o0], [s1, y1, o1], [s0, y1, o1]], [-(o1 - o0) / length, (y1 - y0) / length], paint);
    };
    const count = Math.floor((maxY - minY - 0.16) / SLAT);
    for (let i = 0; i < count; i++) {
      const y = minY + 0.16 + i * SLAT, paint = i >= 11 && i < 15 ? band : PAINT.slat;
      for (const [k, [up, out]] of SLATS.entries()) {
        const [next, far] = SLATS[k + 1] || [SLAT, 0];
        strip(0, width, y + up, out, y + next, far, paint);
      }
    }
    // the bar at the foot and the rails at the sides, boxes with their two faces
    for (const [s0, s1, y0, y1, deep, paint] of [[0, width, minY - 0.05, minY + 0.16, 0.05, PAINT.foot], [-0.02, 0.1, minY, maxY, 0.075, PAINT.rail], [width - 0.1, width + 0.02, minY, maxY, 0.075, PAINT.rail]]) {
      strip(s0, s1, y0, deep, y1, deep, paint);
      strip(s0, s1, y0, -deep, y1, -deep, paint);
      quad([[s0, y1, -deep], [s1, y1, -deep], [s1, y1, deep], [s0, y1, deep]], [1, 0], paint);
    }
  }
  const geometry = new BufferGeometry();
  for (const [name, values] of [["position", position], ["normal", normal], ["color", color]]) geometry.setAttribute(name, new Float32BufferAttribute(values, 3));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new MeshStandardMaterial({ name, vertexColors: true, roughness: 0.52, metalness: 0.4, side: DoubleSide });
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

// The station's three, in its blue. On nobody's list: they are in the level or they are not
// (campus-level.js sealStation). Nothing about them is lit.
export function stationShutters() {
  const mesh = rollerShutters(STATION_GATES, { name: "station_shutters", band: [0.035, 0.055, 0.32] });
  mesh.material.userData.indoors = STATION_WINDOWLESS;
  mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
  mesh.userData = { station: "gates", campusBounds: mesh.geometry.boundingBox.clone() };
  return mesh;
}

// Which of the map's batches can be on screen. `outside`: the surface batches; the station's own are `inside`.
export function createStationView(inside, outside, scene) {
  const backing = sheets();
  scene.add(backing);
  const visibility = { station: null, sealed: false, gloom: 0 };
  const portals = STATION_PORTALS.map(({ id, corners, out, through, foot = [] }) => {
    const points = corners.map((c) => new Vector3(...c)), middle = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(4);
    const ball = new Sphere().setFromPoints([...points, ...foot.map((c) => new Vector3(...c))]);
    return { gate: id.endsWith("gate"), corners: [...corners, ...foot], points, through, middle, out: new Vector3(...out), ball, frame: new Sphere(ball.center, ball.radius + 0.8) };
  });
  const frustum = new Frustum(), matrix = new Matrix4(), corner = new Vector3(), under = new Vector3();
  const views = Array.from({ length: portals.length * 2 }, () => Array.from({ length: 5 }, () => new Plane()));
  let shown = null; // how the batches were last set, null: not touched
  let shut = false; // the gates are down: no daylight on the stairs, nothing to see through them

  // What lies beyond an opening as seen from an eye: four planes through its edges, one of its own.
  function beyond(planes, eye, { points, middle, out }, way) {
    for (let i = 0; i < 4; i++) {
      planes[i].setFromCoplanarPoints(eye, points[i], points[(i + 1) % 4]);
      if (planes[i].distanceToPoint(middle) < 0) planes[i].negate();
      planes[i].constant += 0.05;
    }
    planes[4].setFromNormalAndCoplanarPoint(corner.copy(out).multiplyScalar(way), middle);
  }
  const reaches = (planes, { min, max }) => planes.every(({ normal, constant }) =>
    normal.x * (normal.x > 0 ? max.x : min.x) + normal.y * (normal.y > 0 ? max.y : min.y) + normal.z * (normal.z > 0 ? max.z : min.z) + constant >= 0);

  function set(meshes, visible) {
    for (const mesh of meshes) mesh.visible = typeof visible === "function" ? visible(mesh.userData.campusBounds) : visible;
  }

  // camera: a three camera with its world matrix up to date. all: draw everything (a picture of the
  // whole map is being taken). surface: whether the surface is drawn at all.
  function update(camera, { all = false, surface = true } = {}) {
    const eye = camera.position, place = all ? null : stationRoomAt(eye.x, eye.y, eye.z);
    visibility.station = place?.kind ?? null;
    visibility.gloom = all ? 0 : shut && place ? 1 : gloomAt(eye.x, eye.y, eye.z);
    visibility.sealed = false;
    backing.visible = place !== null && surface;
    if (!surface) {
      shown = "none"; // the caller has switched the surface batches off
      return set(inside, false);
    }
    if (all || !camera.projectionMatrix) {
      if (shown !== "all") set(inside, true), set(outside, true);
      shown = "all";
      return;
    }
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const way = place ? 1 : -1;
    let count = 0, wide = false;
    for (const portal of portals) {
      if (shut && portal.gate) continue;
      const away = eye.distanceTo(portal.middle), off = corner.copy(eye).sub(portal.middle).dot(portal.out) * -way;
      if (away < portal.ball.radius + NEAR) wide = true; // standing in it
      if (wide || off < 0.05 || (!place && away > SEEN_IN)) continue; // seen from behind, or too far
      // an opening out of the picture still shows in the polished floor, which is seen from below it
      const mirrored = place && place.kind !== "stair";
      if (place?.kind !== "stair" && !frustum.intersectsSphere(place ? portal.ball : portal.frame) && !(mirrored && inFloor(portal))) continue;
      if (place && (portal.through ? !throughWell(portal.through, eye, portal.corners) : behindMast(eye, portal.corners))) continue;
      beyond(views[count++], eye, portal, way);
      if (mirrored && !portal.through) beyond(views[count++], under.set(eye.x, 2 * STATION_FLOOR - eye.y, eye.z), portal, way);
    }
    visibility.sealed = Boolean(place) && !count && !wide;
    const seen = (box) => { for (let i = 0; i < count; i++) if (reaches(views[i], box)) return true; return false; };
    if (place) {
      if (shown !== "in") set(inside, true), first(true);
      set(outside, wide ? true : count ? seen : false);
      shown = "in";
    } else {
      if (shown !== "out") set(outside, true), first(false);
      set(inside, wide ? true : count ? seen : false);
      shown = "out";
    }
  }
  // The rooms are drawn before the world outside them while the eye is in them. The batches all have the
  // map's origin for theirs, so nothing else puts the near before the far, and the whole yard would be
  // shaded only to be covered by a wall.
  function first(rooms) {
    for (const mesh of [backing, ...inside]) if (!mesh.material.transparent) mesh.renderOrder = rooms ? -1 : 0;
  }
  const mirror = new Sphere();
  function inFloor({ ball }) {
    mirror.copy(ball).center.y = 2 * STATION_FLOOR - ball.center.y;
    return frustum.intersectsSphere(mirror);
  }

  return {
    visibility,
    update,
    seal(on) { shut = on; },
    dispose() {
      scene.remove(backing);
      backing.geometry.dispose();
      backing.material.dispose();
    },
  };
}
