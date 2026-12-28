import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";
import { squadBody, loadSquadMesh, preloadSquadBodies } from "../src/enemies/bodies/squad-models.js";
import { operatorMaterial, TEAM_COLORS } from "../src/enemies/operator-mesh.js";
import { portraitPose } from "../src/ui/portrait-poses.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { buildHoundGun } from "../src/weapons/hound-guns.js";
import { poseHound } from "../src/weapons/hound-action.js";
import { Euler, Group, Quaternion } from "../src/vendor/three-r180.js";
import { KITS } from "../src/raid/kits.js";

test("only Hound portraits lock their guns, independent of supplies, using the same guns as in the field", () => {
  for (const { primary } of KITS) {
    for (const [seat, prop] of ["revolver", "lever", "lever"].entries()) {
      assert.equal(portraitPose(0, seat, primary).prop ?? primary, primary);
      assert.equal(portraitPose(1, seat, primary).prop ?? primary, prop);
      assert.ok(ARSENAL.some(({ id, hound }) => id === prop && hound));
    }
  }
});

test("Meshy bodies fit independent live rigs and stale loads cannot repaint a Wolf", async (t) => {
  const network = globalThis.fetch;
  const baseURI = "http://localhost/game/";
  const requests = [], lodRequests = [];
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
    if (url.endsWith(".lod.bin")) lodRequests.push(url);
    else requests.push(url);
    if (url.includes("/retry/") && (url.endsWith(".lod.bin") || requests.filter((x) => x === url).length === 1)) throw new Error("offline");
    url = url.replace("/retry/", "/");
    return new Response(await readFile(new URL("../public/" + url.slice(baseURI.length), import.meta.url)));
  });

  const actor = (style, team = "hounds") => createOperator({ id: style, style, team });
  assert.equal(squadBody("boss", "alpha"), null);
  assert.deepEqual(squadBody("warden", null), { squad: "wolves", role: "sentinel" });
  const swapped = actor("vanguard");
  const pending = swapped.lookReady;
  swapped.setStyle("warden", "alpha");
  assert.equal(swapped.body.visible, false);
  assert.equal(swapped.skin.geometry.attributes.position, undefined);
  assert.equal(await pending, false);
  assert.equal(await swapped.lookReady, true);
  assert.ok(swapped.body.visible);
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
      assert.equal(player.skin.material, material);
      assert.equal((await loadSquadMesh(team === "alpha" ? "wolves" : "hounds", role)).material, material);
      const shader = { fragmentShader: "#include <roughnessmap_fragment>" };
      material.onBeforeCompile(shader);
      assert.match(shader.fragmentShader, /<roughnessmap_fragment>\s+roughnessFactor = max/);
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
      assert.equal(await bot.lookReady, true);
      assert.equal(bot.skin.geometry, (await loadSquadMesh("wolves", role)).geometry);
      bot.setStyle("heavy");
      assert.ok(bot.body.visible);
      assert.equal(bot.skin.material, operatorMaterial());
      assert.equal(bot.lookReady, null);
    }
  }
  assert.equal(lodRequests.length, 0, "high portraits need only the original GLBs");
  const suits = await preloadSquadBodies();
  await Promise.all(suits.map(suit => suit.loading));
  assert.equal(lodRequests.length, 6);
  for (const suit of suits) {
    assert.equal(suit.levels[0], suit.geometry);
    for (const [i, target] of [20000, 12000, 8000].entries()) {
      const reduced = suit.levels[i + 1];
      assert.ok(Math.abs(reduced.index.count / 3 - target) < target * .04);
      for (const key of ["position", "uv", "skinIndex", "skinWeight", "normal"])
        assert.equal(reduced.attributes[key], suit.geometry.attributes[key]);
    }
  }
  assert.equal(requests.length, 6, "deployment reuses all six lobby models");
  const pooled = actor("raider");
  pooled.setStyle("ghost", "alpha");
  assert.equal(pooled.body.visible, false);
  const late = pooled.lookReady;
  pooled.setStyle("heavy");
  assert.equal(await late, false);
  assert.equal(pooled.skin.geometry.userData.style, "heavy");
  assert.ok(pooled.body.visible);
  for (const id of ["lever", "revolver"]) {
    const { geometry, material } = await loadSquadMesh("hounds", id);
    assert.ok(material.map && !geometry.attributes.skinIndex);
    const shader = { fragmentShader: "#include <roughnessmap_fragment>" };
    material.onBeforeCompile(shader);
    assert.equal(shader.fragmentShader, "#include <roughnessmap_fragment>");
    assert.ok(geometry.boundingBox.min.z < -0.35);
    assert.ok(geometry.boundingBox.max.z > 0);
  }
  // The scaled front post, rather than the ring around it, sets the sight line.
  const rifle = await buildHoundGun(ARSENAL.find(gun => gun.id === "lever"));
  const barrel = rifle.root.children.find(child => child.isMesh);
  const vertices = barrel.geometry.attributes.position;
  let tip = 0;
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getZ(i) < -.67 && Math.abs(vertices.getX(i)) < .002) {
      tip = Math.max(tip, vertices.getY(i) * barrel.scale.y);
    }
  }
  assert.ok(Math.abs(tip - rifle.sightAboveGrip) < .0001);

  // Exercise the actual GLB cut and the first-person rig with no extra fetch.
  const def = ARSENAL.find(gun => gun.id === "revolver");
  const model = await buildHoundGun(def);
  const slot = { model, def, armL: new Group(), armR: new Group() };
  const { drum } = model;
  const base = [.034, .085, -.03];
  assert.equal(drum.children.length, 2); // textured shell and sealed core
  assert.equal(drum.children[0].material, (await loadSquadMesh("hounds", def.id)).material);
  for (const t of [0, .07, .2, .35]) {
    slot.stroke = { t };
    poseHound(slot, null, base);
    assert.equal(drum.position.length(), 0);
    assert.equal(drum.quaternion.w, 1);
  }
  function orientation(t) {
    const { pose } = poseHound(slot, { t, speed: 1, T: 2.85 }, base);
    const view = new Euler(...base.map((a, i) => a + pose[i + 4]), "YXZ");
    return new Quaternion().setFromEuler(view).multiply(drum.quaternion);
  }
  assert.ok(orientation(.75).angleTo(orientation(.9)) < 1e-6);
  orientation(1.2);
  assert.equal(drum.visible, false);
  orientation(1.7);
  assert.ok(drum.visible && drum.position.x < -.08);
  orientation(1.92);
  assert.equal(drum.position.length(), 0);
  assert.equal(drum.quaternion.w, 1);
  assert.equal(requests.length, 8);
  assert.equal(new Set(requests).size, 8);

  // A network failure retains the live rig and must not poison the shared cache.
  globalThis.document.baseURI = baseURI + "retry/";
  const warn = t.mock.method(console, "warn", () => {});
  const failed = actor("ghost", "alpha");
  assert.equal(await failed.lookReady, false);
  assert.equal(failed.body.visible, false);
  assert.equal(failed.skin.geometry.attributes.position, undefined);
  assert.equal(warn.mock.callCount(), 1);
  await assert.rejects(preloadSquadBodies(), /offline/);
  const retry = await preloadSquadBodies();
  await Promise.all(retry.map(suit => suit.loading));
  assert.ok(retry.every(suit => !suit.levels), "missing LOD data leaves the original mesh usable");
  failed.reloadLook();
  assert.equal(await failed.lookReady, true);
  assert.ok(failed.body.visible && failed.skin.material.map);
  assert.equal(requests.filter(url => url.includes("/retry/")).length, 12);
});
