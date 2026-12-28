import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { squadBody, loadSquadMesh } from "../src/enemies/bodies/squad-models.js";
import { operatorMaterial, TEAM_COLORS } from "../src/enemies/operator-mesh.js";
import { portraitSuitMaterial } from "../src/ui/squad-stage.js";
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
    assert.ok(url.startsWith(globalThis.document.baseURI));
    requests.push(url);
    if (url.includes("/retry/") && requests.filter((x) => x === url).length === 1) throw new Error("offline");
    url = url.replace("/retry/", "/");
    return new Response(await readFile(new URL("../public/" + url.slice(baseURI.length), import.meta.url)));
  });

  const actor = (style, team = "hounds") => createOperator({ id: style, style, team });
  assert.equal(squadBody("boss", "alpha"), null);
  assert.equal(squadBody("warden", null), null);
  const swapped = actor("vanguard");
  const pending = swapped.lookReady;
  swapped.setStyle("warden", "alpha");
  assert.equal(swapped.skin.material, operatorMaterial());
  assert.equal(await pending, false);
  assert.equal(await swapped.lookReady, true);
  assert.equal(swapped.skin.geometry, (await loadSquadMesh("wolves", "sentinel")).geometry);

  for (const [role, wolfStyle, houndStyle] of [
    ["vanguard", "quartermaster", "warden"],
    ["vulture", "ghost", "ghost"],
    ["sentinel", "warden", "quartermaster"],
  ]) {
    const seen = new Set();
    for (const team of ["hounds", "alpha"]) {
      const bot = actor(role, team), player = actor(team === "alpha" ? wolfStyle : houndStyle, TEAM_COLORS[team]);
      assert.deepEqual(await Promise.all([bot.lookReady, player.lookReady]), [true, true]);
      const { geometry, material } = bot.skin;
      assert.equal(player.skin.geometry, geometry);
      assert.ok(!seen.has(geometry));
      seen.add(geometry);
      assert.notEqual(player.skeleton, bot.skeleton);
      assert.ok(material.map && material.normalMap && material.roughnessMap);
      const originalHook = material.onBeforeCompile;
      const portrait = portraitSuitMaterial(material);
      assert.notEqual(portrait, material);
      assert.equal(portraitSuitMaterial(player.skin.material), portrait);
      for (const map of ["map", "roughnessMap", "metalnessMap", "normalMap"]) {
        assert.equal(portrait[map], material[map]);
      }
      assert.equal(material.onBeforeCompile, originalHook);
      assert.notEqual(portrait.customProgramCacheKey(), material.customProgramCacheKey());
      const { skinIndex, skinWeight } = geometry.attributes;
      assert.ok(geometry.index.count / 3 <= (role === "vanguard" ? 40000 : 35000));
      assert.ok(skinIndex.array.every((n) => n < bot.bones.list.length));
      for (let i = 0; i < skinWeight.count; i++) {
        const sum = skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i);
        assert.ok(Math.abs(sum - 1) < 1e-5);
      }
      updateHumanShell(bot, 0.05, { alive: true, archetype: role, anim: { crouch: 1 } });
      assert.ok(bot.bones.hem.rotation.z < 0);
      assert.equal(player.bones.hem.rotation.z, 0);
      assert.equal(bot.weaponId, "m77");
      bot.setStyle(role, null);
      assert.equal(bot.skin.material, operatorMaterial());
      assert.equal(bot.lookReady, null);
    }
  }
  for (const id of ["lever", "revolver"]) {
    const { geometry, material } = await loadSquadMesh("hounds", id);
    assert.ok(material.map && !geometry.attributes.skinIndex);
    assert.ok(geometry.boundingBox.min.z < -0.35);
    assert.ok(geometry.boundingBox.max.z > 0);
  }
  assert.equal(requests.length, 8);
  assert.equal(new Set(requests).size, 8);

  // A network failure retains the live rig and must not poison the shared cache.
  globalThis.document.baseURI = baseURI + "retry/";
  const warn = t.mock.method(console, "warn", () => {});
  const failed = actor("ghost", "alpha");
  assert.equal(await failed.lookReady, false);
  assert.equal(failed.skin.material, operatorMaterial());
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(await actor("ghost", "alpha").lookReady, true);
});
