import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { houndRole, loadHoundMesh } from "../src/enemies/bodies/hound-models.js";
import { operatorMaterial } from "../src/enemies/operator-mesh.js";
import { portraitPose } from "../src/ui/portrait-poses.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { KITS } from "../src/raid/kits.js";

test("only Hound portraits lock their guns, independent of kit and field arsenal", () => {
  for (const { primary } of KITS) {
    for (const [seat, prop] of ["revolver", "lever", "lever"].entries()) {
      assert.equal(portraitPose(0, seat).prop ?? primary, primary);
      assert.equal(portraitPose(1, seat).prop ?? primary, prop);
      assert.ok(!ARSENAL.some(({ id }) => id === prop));
    }
  }
});

test("Meshy bodies fit independent live rigs and stale loads cannot repaint a Wolf", async (t) => {
  const network = globalThis.fetch;
  const baseURI = "http://localhost/game/";
  const requests = [];
  globalThis.document = { baseURI };
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.self;
    delete globalThis.createImageBitmap;
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("blob:")) return network(url, options);
    assert.ok(url.startsWith(baseURI + "hounds/"));
    requests.push(url);
    return new Response(await readFile(new URL("../public/" + url.slice(baseURI.length), import.meta.url)));
  });

  const actor = (style) => createOperator({ id: style, style, team: "hounds" });
  const swapped = actor("vanguard");
  const pending = swapped.lookReady;
  swapped.setStyle("warden", "alpha");
  assert.equal(await pending, false);
  assert.equal(swapped.skin.material, operatorMaterial());

  for (const [style, role] of [["warden", "vanguard"], ["ghost", "vulture"], ["quartermaster", "sentinel"]]) {
    assert.equal(houndRole(style, "alpha"), undefined);
    const bot = actor(role), player = actor(style);
    assert.deepEqual(await Promise.all([bot.lookReady, player.lookReady]), [true, true]);
    const { geometry, material } = bot.skin;
    assert.equal(player.skin.geometry, geometry);
    assert.notEqual(player.skeleton, bot.skeleton);
    assert.ok(material.map && material.normalMap && material.roughnessMap);
    const { skinIndex, skinWeight } = geometry.attributes;
    assert.ok(geometry.index.count / 3 <= 40000);
    assert.ok(skinIndex.array.every((n) => n < bot.bones.list.length));
    for (let i = 0; i < skinWeight.count; i++) {
      const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
      assert.ok(Math.abs(sum - 1) < 1e-5);
    }
    updateHumanShell(bot, 0.05, { alive: true, archetype: role, anim: { crouch: 1 } });
    assert.ok(bot.bones.hem.rotation.z < 0);
    assert.equal(player.bones.hem.rotation.z, 0);
    assert.equal(bot.weaponId, "m77");
    bot.setStyle(role, "alpha");
    assert.equal(bot.skin.material, operatorMaterial());
  }
  for (const id of ["lever", "revolver"]) {
    const { geometry, material } = await loadHoundMesh(id);
    assert.ok(material.map && !geometry.attributes.skinIndex);
    assert.ok(geometry.boundingBox.min.z < -0.35);
    assert.ok(geometry.boundingBox.max.z > 0);
  }
  assert.equal(requests.length, 5);
});
