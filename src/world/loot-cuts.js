// The holes behind what can be searched. The map is one sealed skin: a crate is a box with nothing
// in it, so a lid that lifts needs an opening under it. Each spot's opening is cut out of the
// render meshes once, at load, and kept ready beside the original triangles; which of the two is
// drawn is a matter of a few indices. Until something is mounted the map is exactly as exported.
//
//   0  as exported
//   1  covered: what stood proud of the surface where the cover sits is gone (stencilled numbers,
//      a locker's own handle), or the shelf box the "tote" replaces
//   2  open: the surface behind the cover too
//
// Only what is drawn changes. Collision, bullets and the sun's shadow keep the solid original.
import { Box3, BufferAttribute, Vector3 } from "../vendor/three-r180.js";
import { outsideBox } from "./map-cuts.js";
import { panelOf } from "./loot-spots.js";

const RIM = 0.02; // the opening is this much smaller than the cover all round: the frame hides its edge
const PROUD = [0.003, 0.09]; // metres off the surface: what a cover would run into

const dot = (a, x, y, z) => a[0] * x + a[1] * y + a[2] * z;

function regionOf(spot) {
  const panel = panelOf(spot), { w, h, depth } = panel;
  if (spot.stash === "tote") {
    // the box it takes the place of, with a hand's breadth to spare: only what lies wholly inside
    // goes, so neither the shelf nor the boxes beside it are touched
    const whole = { min: [-w / 2 - 0.12, -h / 2 - 0.03, -depth - 0.12], max: [w / 2 + 0.12, h / 2 + 0.12, 0.05] };
    return { spot, panel, whole, reach: whole };
  }
  // a drawer sits in the middle of a crate's stencilled number: the whole of the number goes, but
  // not the straps above and below it, which stand further off
  const [sx, sy, sz] = spot.stash === "drawer" ? [0.25, 0.03, 0.018] : [0, 0, PROUD[1]];
  const cover = { min: [-w / 2 - sx, -h / 2 - sy, PROUD[0]], max: [w / 2 + sx, h / 2 + sy, sz] };
  const hole = { min: [-w / 2 + RIM, -h / 2 + RIM, -depth - 0.02], max: [w / 2 - RIM, h / 2 - RIM, PROUD[0] + 0.001] };
  return { spot, panel, cover, hole, reach: { min: [cover.min[0], cover.min[1], hole.min[2]], max: cover.max } };
}

function worldBox({ panel, reach }) {
  const box = new Box3(), p = new Vector3();
  for (const x of [reach.min[0], reach.max[0]]) for (const y of [reach.min[1], reach.max[1]]) for (const z of [reach.min[2], reach.max[2]]) {
    p.fromArray(panel.at);
    for (const [axis, n] of [[panel.x, x], [panel.y, y], [panel.z, z]]) { p.x += axis[0] * n; p.y += axis[1] * n; p.z += axis[2] * n; }
    box.expandByPoint(p);
  }
  return box;
}

// Every piece of `pieces` with the inside of the box taken away.
function without(pieces, { min, max }) {
  const out = [];
  for (const piece of pieces) out.push(...(outsideBox(piece, min, max) || [piece]));
  return out;
}

/**
 * meshes: the level's static, indexed, world-space meshes. Returns Map(spot id -> { set(state) }).
 * Call it after everything that copies the geometry (the shadow proxies).
 */
export function createLootCuts(meshes, spots) {
  const cuts = new Map(spots.map((spot) => [spot.id, { parts: [], state: 0 }]));
  const regions = spots.map(regionOf);
  for (const region of regions) region.box = worldBox(region);
  for (const mesh of meshes) {
    const { geometry } = mesh, { position } = geometry.attributes;
    if (mesh.isInstancedMesh || !position || !geometry.index || geometry.groups.length) continue;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const near = regions.filter(({ box }) => box.intersectsBox(geometry.boundingBox));
    if (near.length) cutMesh(geometry, near, cuts);
  }
  for (const cut of cuts.values()) {
    cut.set = (state) => {
      if (state === cut.state) return;
      cut.state = state;
      for (const part of cut.parts) part.write(state);
    };
  }
  return cuts;
}

function cutMesh(geometry, near, cuts) {
  const { position } = geometry.attributes, P = position.array, source = geometry.index.array;
  const names = Object.keys(geometry.attributes).filter((name) => name !== "position");
  const rest = names.map((name) => geometry.attributes[name]);
  const added = []; // vertices the cuts make: world position first, then the other attributes
  // position in the panel's frame, everything else riding along
  const local = ({ at, x, y, z }, i) => {
    const dx = P[i * 3] - at[0], dy = P[i * 3 + 1] - at[1], dz = P[i * 3 + 2] - at[2];
    const out = [dot(x, dx, dy, dz), dot(y, dx, dy, dz), dot(z, dx, dy, dz)];
    for (const attribute of rest) for (let k = 0; k < attribute.itemSize; k++) out.push(attribute.array[i * attribute.itemSize + k]);
    return out;
  };
  const fan = ({ at, x, y, z }, pieces, out) => {
    for (const piece of pieces) {
      const first = position.count + added.length;
      for (const point of piece) {
        const [a, b, c] = point, world = point.slice();
        for (let k = 0; k < 3; k++) world[k] = at[k] + x[k] * a + y[k] * b + z[k] * c;
        added.push(world);
      }
      for (let k = 1; k + 1 < piece.length; k++) out.push(first, first + k, first + k + 1);
    }
  };
  const work = near.map((region) => ({ region, slots: [], states: [[], [], []] }));
  for (let i = 0; i + 2 < source.length; i += 3) {
    // half a million triangles come by here: all but a few hundred leave on the next three lines
    const a = source[i] * 3, b = source[i + 1] * 3, c = source[i + 2] * 3;
    const ax = P[a], bx = P[b], cx = P[c], x0 = ax < bx ? (ax < cx ? ax : cx) : bx < cx ? bx : cx, x1 = ax > bx ? (ax > cx ? ax : cx) : bx > cx ? bx : cx;
    const az = P[a + 2], bz = P[b + 2], cz = P[c + 2], z0 = az < bz ? (az < cz ? az : cz) : bz < cz ? bz : cz, z1 = az > bz ? (az > cz ? az : cz) : bz > cz ? bz : cz;
    for (let n = 0; n < work.length; n++) {
      const { region, slots, states } = work[n], { min, max } = region.box;
      if (x1 < min.x || x0 > max.x || z1 < min.z || z0 > max.z) continue;
      if (Math.max(P[a + 1], P[b + 1], P[c + 1]) < min.y || Math.min(P[a + 1], P[b + 1], P[c + 1]) > max.y) continue;
      const { panel, whole, cover, hole } = region, corners = [source[i], source[i + 1], source[i + 2]];
      const triangle = corners.map((n) => local(panel, n));
      let covered = [], open = [];
      if (whole) {
        if (!triangle.every((p) => p.every((n, k) => k > 2 || (n > whole.min[k] && n < whole.max[k])))) continue;
      } else {
        covered = without([triangle], cover);
        open = without(covered, hole);
        if (open.length === 1 && open[0] === triangle) continue;
      }
      slots.push(i);
      states[0].push(...corners);
      if (covered.length === 1 && covered[0] === triangle) states[1].push(...corners);
      else fan(panel, covered, states[1]);
      fan(panel, open, states[2]);
      break; // a triangle belongs to one spot: they stand metres apart
    }
  }
  const used = work.filter(({ slots }) => slots.length);
  if (!used.length) return;

  const total = position.count + added.length;
  let offset = 0;
  for (const name of ["position", ...names]) {
    const attribute = geometry.attributes[name], size = attribute.itemSize;
    const array = new attribute.array.constructor(total * size);
    array.set(attribute.array.subarray(0, position.count * size));
    for (const [n, point] of added.entries()) for (let k = 0; k < size; k++) array[(position.count + n) * size + k] = point[offset + k];
    geometry.setAttribute(name, new BufferAttribute(array, size, attribute.normalized));
    offset += size;
  }
  // The cut triangles take the places of the ones they are cut from, and what does not fit goes to
  // the end, where a place not in use is a triangle of no size.
  let length = source.length;
  for (const entry of used) {
    const most = Math.max(...entry.states.map((list) => list.length / 3));
    while (entry.slots.length < most) { entry.slots.push(length); length += 3; }
  }
  const array = new (total > 65535 ? Uint32Array : source.constructor)(length);
  array.set(source);
  const index = new BufferAttribute(array, 1);
  geometry.setIndex(index);
  for (const { region, slots, states } of used) {
    cuts.get(region.spot.id).parts.push({
      write(state) {
        const list = states[state];
        for (const [n, slot] of slots.entries()) {
          for (let k = 0; k < 3; k++) array[slot + k] = list[n * 3 + k] ?? 0;
          index.addUpdateRange(slot, 3);
        }
        index.needsUpdate = true;
      },
    });
  }
}
