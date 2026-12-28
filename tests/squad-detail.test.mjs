import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3, Texture } from "../src/vendor/three-r180.js";
import { squadLevel, projectedHeight, readSquadLevels, applySquadDetail } from "../src/enemies/bodies/squad-detail.js";

test("tier thresholds keep high near geometry, upgrade immediately on ADS and resist chatter", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, .08, 900);
  const target = new Vector3(0, 0, -25);
  for (const [tier, levels] of Object.entries({
    low: [1, 2, 3], medium: [0, 1, 3], high: [0, 1, 2], ultra: [0, 0, 1],
  })) {
    assert.deepEqual([.35, tier === "high" ? .07 : .11, .01].map(h => squadLevel(tier, h)), levels);
  }
  assert.equal(squadLevel("high", .095, 0), 0);
  assert.equal(squadLevel("high", .085, 0), 1);
  assert.equal(squadLevel("high", .095, 1), 1);
  assert.equal(squadLevel("high", .037, 1), 1);
  assert.equal(squadLevel("high", projectedHeight(camera, target)), 1);
  camera.fov = 28;
  camera.updateProjectionMatrix();
  assert.equal(squadLevel("high", projectedHeight(camera, target), 1), 0);
  assert.equal(squadLevel("high", projectedHeight(camera, new Vector3(0, 0, 6))), 0);
});

test("corrupt or stale indices cannot be bound to another character", () => {
  const base = { attributes: { position: { count: 10 } } };
  const bytes = new ArrayBuffer(20 + 2 * 18);
  new Uint32Array(bytes, 0, 5).set([101, 10, 9, 6, 3]);
  assert.throws(() => readSquadLevels(base, 100, bytes), /Mismatched/);
  new Uint16Array(bytes, 20)[0] = 10;
  assert.throws(() => readSquadLevels(base, 101, bytes), /Invalid/);
});

test("low portraits downsample once per suit and switching back restores the original sources", t => {
  let draws = 0, releases = 0;
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage: () => draws++ }) }) };
  t.after(() => { delete globalThis.document; });
  const maps = [2048, 1024, 1024].map(n => new Texture({ width: n, height: n }));
  const original = maps.map(tex => tex.source);
  for (const map of maps) map.addEventListener("dispose", () => releases++);
  const [map, normalMap, roughnessMap] = maps;
  const suit = { material: { map, normalMap, roughnessMap, metalnessMap: roughnessMap }, levels: [{}, {}, {}, {}], low: false };
  const human = { skin: {}, suit };
  applySquadDetail(human, "low");
  applySquadDetail({ skin: {}, suit }, "low");
  assert.equal(draws, 3);
  assert.deepEqual(maps.map(tex => tex.image.width), [1024, 512, 512]);
  assert.equal(human.skin.geometry, suit.levels[1]);
  applySquadDetail(human, "high");
  assert.equal(human.skin.geometry, suit.levels[0]);
  maps.forEach((tex, i) => assert.equal(tex.source, original[i]));
  assert.equal(releases, 6);
});
