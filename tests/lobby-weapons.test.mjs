import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Vector3 } from "../src/vendor/three-r180.js";
import { ARSENAL, buildWeaponModel, hasWeaponSource } from "../src/weapons/arsenal.js";
import { portraitPose } from "../src/ui/portrait-poses.js";
import { KITS } from "../src/raid/kits.js";
import { createOperator, updateHumanShell } from "../src/enemies/human-shells.js";

// Exercise the real shipped GLBs, including their transform hierarchy. Node
// lacks browser image decoding, so stub only the bitmap upload.
test("each kit serves the lobby and first person from one GLB without sharing poses", async (t) => {
  const network = globalThis.fetch;
  const requests = [];
  const baseURI = "http://localhost/game/";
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
    if (url === baseURI + "wolves/sentinel.glb") {
      return new Response(await readFile(new URL("../public/wolves/sentinel.glb", import.meta.url)));
    }
    assert.ok(url.startsWith(baseURI + "weapons/"));
    requests.push(url);
    if (requests.length === 1) return new Response(null, { status: 503 });
    return new Response(await readFile(new URL("../public/" + url.slice(baseURI.length), import.meta.url)));
  });

  const seat = createOperator({ id: "seat", style: "warden", team: "alpha", unarmed: true });
  assert.equal(await seat.lookReady, true);
  const actor = { alive: true, mode: "idle", anim: { portrait: true }, archetype: "warden" };
  const real = (def) => buildWeaponModel(def, { allowProxy: false });
  const first = ARSENAL.find((entry) => entry.id === KITS[0].primary);
  await assert.rejects(real(first), /503/);
  assert.equal(hasWeaponSource(first), false, "a failed source can be retried");
  for (const kit of KITS) {
    seat.setWeapon(null);
    assert.equal(seat.rifle.children.length, 0, "no fabricated rifle while loading");
    updateHumanShell(seat, 1 / 60, actor);
    const gun = ARSENAL.find((entry) => entry.id === kit.primary);
    const count = requests.length;
    const [a, b] = await Promise.all([real(gun), real(gun)]);
    const equipped = await real(gun);
    assert.equal(requests.length, count + 1);
    assert.ok(hasWeaponSource(gun));
    assert.notEqual(a.root, b.root);
    assert.notEqual(a.bolt, equipped.bolt);
    assert.notEqual(a.mag, equipped.mag);
    const meshes = (model) => {
      const parts = [];
      model.root.traverse((obj) => { if (obj.isMesh) parts.push(obj); });
      return parts;
    };
    const preview = meshes(a), view = meshes(equipped);
    assert.ok(preview.length > (gun.id === "magnum" ? 0 : 5), gun.id); // the pistol is a few parts, the long guns many
    assert.equal(preview[0].geometry, view[0].geometry);
    seat.setWeapon(gun.id, a);
    assert.equal(seat.weaponId, gun.id);
    assert.equal(a.root.parent, seat.rifle);
    assert.equal(equipped.root.parent, null);
    const angles = new Set();
    for (let i = 0; i < 6; i++) {
      const pose = portraitPose(Math.floor(i / 3), i % 3, gun.id);
      actor.anim.portraitPose = pose;
      Object.assign(actor, { tyaw: pose.chest, hyaw: pose.look, hpitch: pose.chin });
      for (const mode of ["idle", "engage", "idle"]) {
        actor.mode = mode;
        for (let frame = 0; frame < 60; frame++) {
          updateHumanShell(seat, 1 / 60, actor);
          assert.ok(seat.lastReachError < 0.001, gun.id + " " + pose.name);
        }
      }
      const tucked = (i === 0 || i === 2) && gun.id !== "magnum";
      assert.equal(Boolean(pose.stock), tucked);
      if (tucked) {
        // Check the actual GLB rear face in chest space after the ready animation.
        const pad = seat.pose.stock.clone().sub(new Vector3(...seat.pose.mount))
          .applyQuaternion(seat.rifle.userData.aimBase.clone().invert());
        const { chest, arms } = seat.bones;
        const local = chest.worldToLocal(seat.rifle.localToWorld(pad));
        assert.ok(local.distanceTo(new Vector3(...pose.stock)) < 0.001, gun.id);
        assert.ok(local.distanceTo(arms.R.upper.position) < 0.15);
        const palm = arms.R.hand.getWorldPosition(new Vector3());
        assert.ok(palm.distanceTo(seat.rifle.getWorldPosition(new Vector3())) < 0.002);
        const support = arms.L.hand.getWorldPosition(new Vector3());
        assert.ok(support.distanceTo(seat.rifle.localToWorld(new Vector3(...a.anchors.fore))) < 0.002);
      }
      const orientation = seat.rifle.quaternion.toArray();
      assert.ok(orientation.every(Number.isFinite));
      angles.add(orientation.map(x => x.toFixed(2)).join(","));
    }
    assert.equal(angles.size, 6, "each seat gives the kit a distinct resting angle");
  }
});
