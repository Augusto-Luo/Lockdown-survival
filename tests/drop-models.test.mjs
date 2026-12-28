import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Box3 } from "../src/vendor/three-r180.js";
import { BOUNTY, titleDef } from "../src/match/bounty-config.js";
import { createDeathRadio, createDropWarmup, createGroundItem, disposeDropModels, gradeOf, GRADES, preloadGroundGuns } from "../src/raid/drop-models.js";
import { coreItemId, coreTitle, DRAWS, GUARANTEED, ITEMS, LOOT, RARITY } from "../src/raid/items.js";
import { ARSENAL } from "../src/weapons/arsenal.js";

const boxOf = (object) => { object.updateMatrixWorld(true); return new Box3().setFromObject(object, true); };
const triangles = (mesh) => (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
const drawn = (group) => { const list = []; group.traverseVisible((object) => object.isMesh && list.push(object)); return list; };

test("a pile is as good as the best thing in it", () => {
  assert.deepEqual(GRADES, Object.keys(RARITY));
  assert.equal(gradeOf([]), null);
  assert.equal(gradeOf(null), null);
  assert.equal(gradeOf([{ id: "nothing", qty: 1 }, { id: "zeus", qty: 0 }]), null);
  assert.equal(gradeOf([{ id: "bandage", qty: 2 }]), "common");
  assert.equal(gradeOf([{ id: "vest_3", qty: 1 }, { id: "bandage", qty: 4 }, { id: "medkit", qty: 1 }]), "rare");
  assert.equal(gradeOf([{ id: "frag", qty: 1 }, { id: coreItemId("tide"), qty: 1 }]), "epic");
});

test("each Mini-Boss title has its core, and none comes out of a draw", () => {
  const cores = BOUNTY.elites.titles.map(({ id }) => coreItemId(id));
  for (const { id, colour, beats, name } of BOUNTY.elites.titles) {
    const def = ITEMS[coreItemId(id)];
    assert.equal(coreTitle(coreItemId(id)), id);
    assert.deepEqual([def.kind, def.rarity, def.stack, def.weight, def.colour, def.beats, def.name], ["core", "epic", 1, 0, colour, beats, `${name}之核`]);
  }
  for (const id of ["zeus", "bandage", "core_nobody", null, undefined]) assert.equal(coreTitle(id), null);
  const drawnFrom = [...Object.values(LOOT).flat().map(([id]) => id), ...Object.values(GUARANTEED).flat().map(({ id }) => id)];
  for (const id of cores) assert.ok(!drawnFrom.includes(id) && !(id in DRAWS), id);
});

test("everything that can be dropped lies on the floor at its own size", () => {
  const seen = new Set();
  for (const [id, def] of Object.entries(ITEMS)) for (const qty of [1, 999]) {
    const item = createGroundItem(id, { qty }), size = boxOf(item.group), [w, h, d] = size.max.clone().sub(size.min).toArray();
    const [mesh, ...more] = drawn(item.group);
    assert.equal(more.length, 0, id + " is one draw");
    assert.ok(mesh.castShadow && mesh.receiveShadow, id);
    assert.ok(Math.abs(size.min.y) <= 0.01, `${id} stands at ${size.min.y}`);
    assert.ok(h > 0.03 && h < 0.2, `${id} is ${h} m high`);
    const long = Math.max(w, d), [least, most] = { weapon: [0.4, 1.3], armor: [0.35, 0.55] }[def.kind] || [0.08, 0.45];
    assert.ok(long > least && long < most, `${id} is ${long} m long`);
    assert.ok(triangles(mesh) < 5500, `${id}: ${triangles(mesh)}`);
    if (qty === 1) { assert.ok(!seen.has(mesh.geometry), id + " has a shape of its own"); seen.add(mesh.geometry); }
    item.dispose();
    assert.equal(item.group.children.length, 0);
  }
  const several = createGroundItem("ammo_light", { qty: 90 }), few = createGroundItem("ammo_light", { qty: 30 });
  assert.equal(triangles(several.group.children[0]), 2 * triangles(few.group.children[0]));
});

test("a radio is two draws and its light a third, all shared", () => {
  const a = createDeathRadio(), b = createDeathRadio();
  assert.equal(drawn(a.group).length, 2, "no light before it has a grade");
  a.setGrade("rare");
  b.setGrade("rare");
  const [body, door, beam] = drawn(a.group);
  assert.equal(drawn(a.group).length, 3);
  assert.ok(triangles(body) + triangles(door) < 6500);
  assert.deepEqual(drawn(b.group).map((mesh) => mesh.geometry), [body, door, beam].map((mesh) => mesh.geometry));
  assert.deepEqual(drawn(b.group).map((mesh) => mesh.material), [body, door, beam].map((mesh) => mesh.material));
  assert.ok(!beam.material.depthWrite && !beam.material.fog && !beam.castShadow);

  const size = boxOf(body);
  assert.ok(Math.abs(size.min.y) <= 0.01 && size.max.y < 0.45);

  const { look } = beam.userData;
  a.update(0.016, 10);
  const near = look.level, tall = look.height;
  a.update(0.016, 1);
  assert.ok(look.level < near, "it does not dazzle from beside it");
  a.setGrade("epic");
  a.update(0.016, 10);
  assert.ok(look.level > near && look.height > tall, "better is a little brighter and taller");
  assert.equal(look.colour.getHexString(), RARITY.epic.color.slice(1));
  a.setGrade("epic", titleDef("matin").colour);
  assert.equal(look.colour.getHex(), titleDef("matin").colour);
  a.update(0.016, 70);
  assert.ok(!beam.visible, "gone from far off");
  a.update(0.016, 10);
  assert.ok(beam.visible);
  a.setGrade(null);
  a.update(0.016, 10);
  assert.deepEqual(drawn(a.group), [body, door], "nothing left in it: the radio stays, its light goes");
});

test("the front of a radio falls open to the floor and shuts again", () => {
  const radio = createDeathRadio();
  radio.setGrade("common");
  const door = radio.group.children[1], shut = door.material;
  radio.update(0.016, 5);
  radio.setOpened(true);
  assert.notEqual(door.material, shut, "its lamps go down");
  assert.equal(door.rotation.x, 0);
  for (let i = 0; i < 40; i++) radio.update(1 / 60, 5);
  assert.ok(door.rotation.x > 1.5);
  assert.ok(Math.abs(boxOf(door).min.y) <= 0.01, `the door lies at ${boxOf(door).min.y}`);
  radio.setOpened(false);
  for (let i = 0; i < 40; i++) radio.update(1 / 60, 5);
  assert.equal(door.rotation.x, 0);
  assert.equal(door.material, shut);
  const late = createDeathRadio(); // one that was opened before this page first saw it
  late.setOpened(true);
  assert.ok(late.group.children[1].rotation.x > 1.5);
});

test("the baked ground guns are small, one draw each, and lie on the floor", async () => {
  for (const def of ARSENAL) {
    const file = await readFile(new URL(`../public/weapons/ground/${def.id}.glb`, import.meta.url));
    const json = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12))), [mesh, ...others] = json.meshes;
    const [part, ...rest] = mesh.primitives, at = json.accessors[part.attributes.POSITION];
    assert.ok(!others.length && !rest.length && json.materials.length === 1 && json.images.length === 3, def.id);
    assert.ok(json.accessors[part.indices].count / 3 <= 8000, def.id);
    assert.ok(file.length < 520 * 1024, def.id);
    assert.equal(at.min[1], 0, def.id);
    assert.ok(Math.abs(at.max[2] - at.min[2] - def.length) < 0.03, `${def.id}: ${at.max[2] - at.min[2]} m`);
  }
});

// Node has no image decoding, so only the bitmap upload is stubbed; the files are the shipped ones.
test("a gun turns from its outline into its model, shared by every copy, and can be built again after a clean-up", async (t) => {
  const network = globalThis.fetch, asked = [], warned = t.mock.method(console, "warn", () => {});
  globalThis.document = { baseURI: "http://localhost/game/" };
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  t.after(() => { delete globalThis.document; delete globalThis.self; delete globalThis.createImageBitmap; });
  let down = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("blob:")) return network(url, options);
    asked.push(url);
    if (down) return new Response(null, { status: 503 });
    return new Response(await readFile(new URL("../public/" + url.slice("http://localhost/game/".length), import.meta.url)));
  });

  const early = createGroundItem("magnum"), outline = early.group.children[0].geometry;
  assert.equal(await early.ready, false, "it stays an outline when the file cannot be had");
  assert.equal(early.group.children[0].geometry, outline);
  assert.equal(warned.mock.callCount(), 1);
  down = false;

  const a = createGroundItem("magnum"), b = createGroundItem("magnum"), gone = createGroundItem("magnum");
  assert.equal(a.group.children[0].geometry, outline);
  gone.dispose();
  assert.deepEqual(await Promise.all([a.ready, b.ready, gone.ready]), [true, true, false]);
  assert.equal(asked.length, 2, "one download for all of them, and one that failed");
  const [first] = a.group.children, [second] = b.group.children;
  assert.notEqual(first.geometry, outline);
  assert.equal(first.geometry, second.geometry);
  assert.equal(first.material, second.material);
  assert.ok(first.material.map && first.material.normalMap);
  assert.ok(Math.abs(boxOf(a.group).min.y) <= 0.01);

  const radio = createDeathRadio();
  const freed = new Set(), kept = [first.geometry, first.material, first.material.map, radio.group.children[0].geometry, radio.group.children[0].material];
  for (const thing of kept) thing.addEventListener("dispose", () => freed.add(thing));
  a.dispose();
  radio.dispose();
  assert.equal(freed.size, 0, "one of them going takes nothing from the others");
  disposeDropModels();
  await new Promise((done) => setTimeout(done));
  assert.equal(freed.size, kept.length);

  const again = createGroundItem("magnum"), warm = createDropWarmup();
  assert.deepEqual([await again.ready, await warm.ready], [true, true]);
  assert.notEqual(again.group.children[0].geometry, first.geometry);
  assert.notEqual(createDeathRadio().group.children[0].geometry, kept[3]);
  await preloadGroundGuns(["magnum", "wstr"]);
  assert.equal(asked.length, 4);
  warm.dispose();
  disposeDropModels();
});
