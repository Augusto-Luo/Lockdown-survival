// Every place that can be searched, against the map as shipped: it can be walked to, stood at and
// seen, it lies on something solid, and between them they reward going indoors.
import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3 } from "../src/vendor/three-r180.js";
import { LOOT_SPOTS, STAND, panelOf } from "../src/world/loot-spots.js";
import { createLootCuts } from "../src/world/loot-cuts.js";
import { PAINTS, mountStash } from "../src/raid/stash-models.js";
import { isSafeGroundPoint } from "../src/raid/spawning.js";
import { bunkerRoomAt } from "../src/world/bunker-rooms.js";
import { zoneAt } from "../src/world/region-query.js";
import { LOOT } from "../src/raid/items.js";
import { campus } from "./bounty-arena.mjs";

const EYE = 1.62;
const context = await campus(7);
const { physics, level } = context, points = level.supplyPoints;
const underground = (point) => point.pos.y < -8;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("every spot is well formed and has somewhere to stand", () => {
  assert.equal(points.length, LOOT_SPOTS.length, "none was dropped for want of a stand");
  assert.equal(new Set(LOOT_SPOTS.map((spot) => spot.id)).size, LOOT_SPOTS.length);
  assert.equal(new Set(LOOT_SPOTS.map((spot) => spot.label)).size, LOOT_SPOTS.length);
  for (const spot of LOOT_SPOTS) {
    assert.ok(LOOT[spot.tier], `${spot.id}: tier`);
    assert.ok(PAINTS[spot.paint], `${spot.id}: paint`);
    assert.ok(["lid", "door", "drawer", "tote"].includes(spot.stash), `${spot.id}: stash`);
    assert.ok(Math.abs(Math.hypot(...spot.out) - 1) < 2e-3, `${spot.id}: out is a unit vector`);
    assert.ok(spot.size.length === 3 && spot.size.every((n) => n > 0.08 && n < 1.2), `${spot.id}: size`);
  }
  for (const point of points) {
    assert.ok(isSafeGroundPoint(physics, point.pos), `${point.id}: stand`);
    const away = flat(point.pos, point.mark);
    assert.ok(away >= STAND.near - 0.01 && away <= 1.6, `${point.id}: ${away.toFixed(2)} m away`);
    assert.ok((point.pos.x - point.mark.x) * point.out[0] + (point.pos.z - point.mark.z) * point.out[1] > 0.6, `${point.id}: on its own side`);
  }
});

test("each lies on a real surface, in plain sight of whoever stands there", () => {
  const eye = new Vector3(), dir = new Vector3(), from = new Vector3();
  for (const point of points) {
    // straight at the face from just off it
    const { z } = panelOf(point.spot);
    from.copy(point.mark).add(dir.fromArray(z).multiplyScalar(0.3));
    const hit = physics.raycast(from, dir.fromArray(z).negate(), 0.42);
    assert.ok(hit, `${point.id}: nothing solid within 12 cm behind the mark`);
    assert.ok(hit.point.distanceTo(point.mark) <= 0.12, `${point.id}: surface ${hit.point.distanceTo(point.mark).toFixed(3)} m off`);
    // and from the eye: the first thing hit is the thing itself, give or take 5 cm
    eye.copy(point.pos).y += EYE;
    const length = dir.subVectors(point.mark, eye).length();
    const seen = physics.raycast(eye, dir.divideScalar(length), length - 0.05);
    assert.ok(!seen, `${point.id}: hidden by something ${seen && seen.point.distanceTo(point.mark).toFixed(2)} m in front`);
  }
});

test("all can be walked to, and stand apart", () => {
  const surface = points.filter((point) => !underground(point)), bunker = points.filter(underground);
  for (const point of surface) for (const start of level.playerStarts) assert.ok(physics.nav.canReach(start.pos, point.pos), `${start.label} -> ${point.id}`);
  for (const point of bunker) assert.ok(physics.nav.canReach(level.hall[0].pos, point.pos), `hall -> ${point.id}`);
  for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) {
    assert.ok(a.pos.distanceTo(b.pos) >= 6, `${a.id} and ${b.id}: ${a.pos.distanceTo(b.pos).toFixed(1)} m`);
  }
  const rooms = bunker.map((point) => bunkerRoomAt(point.pos.x, point.pos.z, point.pos.y)?.code);
  assert.ok(rooms.every(Boolean) && new Set(rooms).size === rooms.length, "a bunker room each: " + rooms);
});

test("most are indoors, every insertion has some near, and the mix of kinds holds", (t) => {
  const surface = points.filter((point) => !underground(point)), bunker = points.filter(underground);
  assert.equal(points.length, 40, "few enough that what is in them is worth having");
  assert.ok(bunker.length >= 6 && bunker.length <= 8, `${bunker.length} in the bunker`);
  const indoors = points.filter((point) => point.spot.indoor);
  assert.ok(indoors.length / points.length >= 0.7, `${indoors.length} of ${points.length} indoors`);
  // "indoors" is what the map says: something overhead
  const up = new Vector3(0, 1, 0), eye = new Vector3();
  for (const point of indoors) {
    eye.copy(point.pos).y += EYE;
    assert.ok(physics.raycast(eye, up, 30), `${point.id}: open sky`);
  }
  for (const start of level.playerStarts) {
    const near = surface.filter((point) => start.pos.distanceTo(point.pos) <= 45);
    assert.ok(near.length >= 2, `${start.label}: ${near.length} within 45 m`);
  }
  // shares of the list this replaced, give or take: 9 supply, 9 medical, 8 ammo, 8 military, 6 salvage of 40
  const share = Object.fromEntries(["supply", "medical", "ammo", "military", "salvage"].map((tier) =>
    [tier, points.filter((point) => point.tier === tier).length / points.length]));
  for (const [tier, was] of Object.entries({ supply: 0.225, medical: 0.225, ammo: 0.2, military: 0.2, salvage: 0.15 })) {
    assert.ok(Math.abs(share[tier] - was) <= 0.05, `${tier}: ${share[tier].toFixed(3)}, was ${was}`);
  }
  const zones = points.reduce((sum, point) => { const code = zoneAt(point.pos.x, point.pos.z, point.pos.y)?.code; sum[code] = (sum[code] || 0) + 1; return sum; }, {});
  t.diagnostic(`${indoors.length} of ${points.length} indoors; ${JSON.stringify(zones)}`);
});

test("a stash opens, empties, shuts and leaves nothing behind", () => {
  const root = new Group(), calls = [];
  const stashes = points.map((point) => mountStash({ ...point, cut: { set: (state) => calls.push([point.id, state]) } }, root));
  assert.ok(stashes.every((stash) => !stash.opened && !stash.group.visible), "shut ones are drawn by the shared mesh");
  assert.equal(root.children.filter((child) => child.isMesh).length, 1, "one mesh for every shut stash");
  for (const [i, stash] of stashes.entries()) {
    assert.equal(stash.mark.distanceTo(points[i].mark), 0);
    assert.equal(stash.pos.distanceTo(points[i].pos), 0);
    stash.setOpened(true);
    for (let n = 0; n < 90; n++) stash.update(1 / 60);
    assert.ok(stash.opened && stash.group.visible, points[i].id);
    let meshes = 0, full = 0, empty = 0;
    const count = () => { let n = 0; stash.group.traverseVisible((object) => { if (object.isMesh) n++; }); return n; };
    meshes = full = count();
    assert.ok(meshes <= 3, `${points[i].id}: ${meshes} meshes`);
    stash.setEmpty(true);
    empty = count();
    assert.equal(empty, full - 1, `${points[i].id}: what was in it is gone`);
    stash.setOpened(false, true);
    assert.ok(!stash.opened && !stash.group.visible, points[i].id);
  }
  assert.deepEqual(new Set(calls.map(([id]) => id)), new Set(points.map((point) => point.id)));
  for (const stash of stashes) stash.dispose();
  assert.equal(root.children.length, 0);
});

test("the opening behind a cover is there only while it is wanted", () => {
  // a crate's top one metre square with a raised number on it, seen by a lid in the middle
  const spot = { id: "crate", stash: "lid", at: [0, 1, 0], out: [0, 1], size: [0.6, 0.17, 0.5] };
  const quad = (half, y) => [[-half, y, -half], [-half, y, half], [half, y, half], [half, y, -half]];
  const position = [...quad(0.5, 1), ...quad(0.05, 1.01)].flat(), normal = position.map((_, i) => (i % 3 === 1 ? 1 : 0));
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const cut = createLootCuts([new Mesh(geometry)], [spot]).get("crate");
  const area = () => {
    const { position: p } = geometry.attributes, index = geometry.index.array, a = new Vector3(), b = new Vector3(), c = new Vector3();
    let sum = 0;
    for (let i = 0; i < index.length; i += 3) {
      a.fromBufferAttribute(p, index[i]); b.fromBufferAttribute(p, index[i + 1]).sub(a); c.fromBufferAttribute(p, index[i + 2]).sub(a);
      sum += b.cross(c).y / 2;
    }
    return sum;
  };
  const near = (value) => assert.ok(Math.abs(area() - value) < 1e-5, `${area()} is not ${value}`);
  near(1.01);
  cut.set(1); near(1); // the number under the cover is gone
  cut.set(2); near(1 - 0.56 * 0.46); // and the surface, but for the rim the frame covers
  cut.set(0); near(1.01);
});
