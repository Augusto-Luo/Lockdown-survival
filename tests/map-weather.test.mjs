import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../src/vendor/three-r180.js';
import { createWeather } from '../src/campus-weather/weather.js';

const map = JSON.parse(readFileSync(new URL('../public/campus/map.json', import.meta.url)));

function setup(t, shelters = map.shelters) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const renderer = { shadowMap: { needsUpdate: false } };
  const weather = createWeather({ THREE, scene, camera, renderer, shelters });
  t.after(() => weather.dispose());
  return { scene, camera, renderer, weather };
}

function standardShader() {
  return {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
}

test('every exported shelter volume reaches the rain shader, including the final ladder landing and the stadium roof', t => {
  const { scene, weather } = setup(t);
  const rain = scene.getObjectByName('gpu-rain');
  const uniforms = rain.material.uniforms;
  assert.equal(map.shelters.length, map.build.shelters);
  assert.ok(map.shelters.length <= 64, 'rain shader holds at most 64 shelters');
  // the three demolished guard-house roofs are gone, the underground stadium roof is new
  for (const id of ['V49_南门门岗_平屋顶', 'V49_东侧小平房_平屋顶', 'V49_西侧守卫房_平屋顶'])
    assert.ok(!map.shelters.some(s => s.id === id), id);
  const stadium = map.shelters.find(s => s.id === 'UG_STADIUM_顶板');
  assert.ok(stadium, 'stadium roof shelter');
  assert.equal(weather.shelterCount, map.shelters.length);
  assert.equal(uniforms.uShelterCount.value, map.shelters.length);
  assert.equal(uniforms.uShelterMin.value.length, 64);
  assert.equal(uniforms.uShelterMax.value.length, 64);
  assert.match(rain.material.vertexShader, /uShelterMin\[64\],uShelterMax\[64\]/);
  assert.match(rain.material.vertexShader, /for\(int i=0;i<64;i\+\+\)/);
  for (const [i, shelter] of map.shelters.entries()) {
    assert.deepEqual(uniforms.uShelterMin.value[i].toArray(), shelter.min, shelter.id);
    assert.deepEqual(uniforms.uShelterMax.value[i].toArray(), shelter.max, shelter.id);
  }
  const landing = map.shelters.find(s => /东直梯顶部落脚/.test(s.id));
  assert.ok(landing, 'final ladder landing shelter');
  const x = (landing.min[0] + landing.max[0]) / 2;
  const z = (landing.min[2] + landing.max[2]) / 2;
  assert.ok(weather.exposureAt(x, z, 8) < 0.6, 'the narrow final landing attenuates rain');
  assert.equal(weather.exposureAt(x, z, 11.27), 1);
  const hx = (stadium.min[0] + stadium.max[0]) / 2, hz = (stadium.min[2] + stadium.max[2]) / 2;
  assert.equal(weather.exposureAt(hx, hz, -12), 0, 'no rain inside the underground hall');
  weather.setShelters(map.shelters.slice(0, 1));
  assert.equal(uniforms.uShelterCount.value, 1);
  assert.deepEqual(uniforms.uShelterMin.value[51].toArray(), [1e6, 1e6, 1e6]);
  assert.deepEqual(uniforms.uShelterMax.value[51].toArray(), [-1e6, -1e6, -1e6]);
});

test('the actual upper deck shelters its underside while its top and open courtyard remain exposed', t => {
  const { weather } = setup(t);
  const deck = map.shelters.filter(shelter => /UpperDeck_R05_|YW_环廊_/.test(shelter.id));
  assert.equal(deck.length, 10);
  for (const shelter of deck.filter(shelter => /环廊_\d|转接梯顶_平台|北环廊接驳_平台/.test(shelter.id))) {
    const x = (shelter.min[0] + shelter.max[0]) / 2;
    const z = (shelter.min[2] + shelter.max[2]) / 2;
    assert.equal(weather.exposureAt(x, z, 8), 0, `under ${shelter.id}`);
    assert.equal(weather.exposureAt(x, z, 11.27), 1, `above ${shelter.id}`);
  }
  // Between the north edge and the middle crosswalk, above the original low roofs.
  assert.equal(weather.exposureAt(-82, -39, 5), 1);
  assert.equal(weather.exposureAt(-82, -39, 11.27), 1);
  assert.equal(weather.exposureAt(-82, -33.5, 8), 0, 'the middle crosswalk still provides cover');
});

test('wet deck shaders use fragment height above roof tops while retaining shelter below a higher roof', t => {
  const shelters = [
    { min: [-4, 0.1, -4], max: [-1, 9.4, 4] },
    { min: [1, 0.1, -4], max: [4, 9.4, 4] },
    { min: [-4, 0.1, -4], max: [-1, 12.8, 4] },
  ];
  const { weather } = setup(t, shelters);
  const pavement = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  const deckGeometry = new THREE.PlaneGeometry(3, 8).rotateX(-Math.PI / 2);
  const material = new THREE.MeshStandardMaterial();
  material.name = 'WET_LOWRISE_石墨黑平台';
  const root = new THREE.Group();
  const ground = new THREE.Mesh(pavement, material);
  ground.position.y = 0.4;
  root.add(ground);
  for (const x of [-2.5, 2.5]) {
    const deck = new THREE.Mesh(deckGeometry, material);
    deck.position.set(x, 9.6, 0);
    root.add(deck);
  }
  t.after(() => { pavement.dispose(); deckGeometry.dispose(); material.dispose(); });
  const stats = weather.applyMaterials(root);
  assert.equal(stats.groundTriangles, 2, 'the reflection/splash field remains at pavement height');
  const shader = standardShader();
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /cwSurfaceExposure=mix\(cwGround\.b,1\.,step\(cwGround\.a\+\.1,vCwWorld\.y\)\)/);
  assert.match(shader.fragmentShader, /float cwExposure=cwSurfaceExposure;/);
  assert.match(shader.fragmentShader, /abs\(vCwWorld\.y-cwReflectionPlane\)/, 'the reflection remains limited to the mirror plane');
  assert.equal(shader.uniforms.cwReflectionPlane.value, 0.46, 'which is the pavement until a hall floor takes it');
  for (const [x, top] of [[2.5, 9.4], [-2.5, 12.8]]) {
    const field = weather.groundAt(x, 0);
    assert.ok(Math.abs(field.height - 0.4) < 1e-5);
    assert.equal(field.exposure, 0);
    assert.ok(Math.abs(field.shelterTop - top) < 1e-5);
    // Evaluate the height comparison carried by the real Standard shader above.
    const surfaceExposure = y => y >= field.shelterTop + 0.1 ? 1 : field.exposure;
    for (const y of [1.8, 8, 9.6, 13.2]) {
      assert.equal(surfaceExposure(y), weather.exposureAt(x, 0, y), `x=${x}, fragment y=${y}`);
    }
  }
  assert.equal(weather.exposureAt(2.5, 0, 9.6), 1, 'exposed deck gets wet');
  assert.equal(weather.exposureAt(-2.5, 0, 9.6), 0, 'a taller roof still shelters a second-floor deck');
  assert.equal(weather.groundAt(0, 0).exposure, 1, 'the courtyard stays open');
  assert.equal(weather.groundAt(0, 0).shelterTop, -1e6);
});

test('authored coatings keep their PBR inputs and wet response without legacy wall streaks', t => {
  const { weather } = setup(t, []);
  const geometry = new THREE.BoxGeometry();
  const maps = {
    map: new THREE.Texture(),
    normalMap: new THREE.Texture(),
    roughnessMap: new THREE.Texture(),
    metalnessMap: new THREE.Texture(),
  };
  maps.map.colorSpace = THREE.SRGBColorSpace;
  const coating = new THREE.MeshStandardMaterial({
    ...maps, color: 0x416d35, roughness: 1, metalness: 0.48,
  });
  coating.name = 'DRY_STUDY_酸性绿涂装板';
  coating.userData.weatherProfile = 'coated';
  coating.normalScale.set(0.4, 0.7);
  const originalColor = coating.color.clone();
  const colorSpaces = Object.fromEntries(Object.entries(maps).map(([key, texture]) => [key, texture.colorSpace]));
  let previousCompileCalls = 0;
  coating.onBeforeCompile = () => previousCompileCalls++;
  coating.customProgramCacheKey = () => 'authored-pbr';
  const legacy = new THREE.MeshStandardMaterial();
  legacy.name = 'DRY_酸性绿主墙';
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geometry, coating), new THREE.Mesh(geometry, legacy));
  t.after(() => {
    geometry.dispose(); coating.dispose(); legacy.dispose();
    Object.values(maps).forEach(texture => texture.dispose());
  });
  weather.applyMaterials(root);
  const shader = standardShader();
  coating.onBeforeCompile(shader);
  assert.equal(previousCompileCalls, 1);
  for (const [key, texture] of Object.entries(maps)) {
    assert.equal(coating[key], texture, key);
    assert.equal(texture.colorSpace, colorSpaces[key], `${key} color space`);
  }
  assert.ok(coating.color.equals(originalColor));
  assert.deepEqual(coating.normalScale.toArray(), [0.4, 0.7]);
  assert.equal(coating.roughness, 1);
  assert.equal(coating.metalness, 0.48);
  assert.doesNotMatch(shader.fragmentShader, /cwStreak|cwBroad|cwRun=/);
  assert.match(shader.fragmentShader, /#include <map_fragment>/);
  assert.match(shader.fragmentShader, /#include <roughnessmap_fragment>/);
  assert.match(shader.fragmentShader, /#include <metalnessmap_fragment>/);
  assert.match(shader.fragmentShader, /#include <normal_fragment_maps>/);
  assert.match(shader.fragmentShader, /max\(\.28,roughnessFactor\*\.82\)/);
  assert.ok(shader.uniforms.cwField.value.isDataTexture);
  assert.match(coating.customProgramCacheKey(), /^authored-pbr:campus-weather-v6:coated$/);
  const legacyShader = standardShader();
  legacy.onBeforeCompile(legacyShader);
  assert.match(legacyShader.fragmentShader, /float cwStreak/);
  assert.notEqual(coating.customProgramCacheKey(), legacy.customProgramCacheKey());
});

test('authored decals preserve label maps, alpha and shader without rain staining', t => {
  const { weather } = setup(t, []);
  const geometry = new THREE.BoxGeometry();
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  const decal = new THREE.MeshStandardMaterial({
    map: texture, alphaTest: 0.45, color: 0xe7e3d7, roughness: 0.66, metalness: 0.2,
  });
  decal.name = 'DRY_STUDY_酸性绿功能贴花';
  decal.userData.weatherProfile = 'decal';
  const color = decal.color.clone();
  const compile = decal.onBeforeCompile;
  const cacheKey = decal.customProgramCacheKey;
  t.after(() => { geometry.dispose(); decal.dispose(); texture.dispose(); });
  weather.applyMaterials(new THREE.Mesh(geometry, decal));
  assert.equal(decal.onBeforeCompile, compile);
  assert.equal(decal.customProgramCacheKey, cacheKey);
  const shader = standardShader();
  decal.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader, THREE.ShaderLib.standard.fragmentShader);
  assert.equal(shader.uniforms.cwWet, undefined);
  assert.equal(decal.map, texture);
  assert.equal(texture.colorSpace, THREE.SRGBColorSpace);
  assert.ok(decal.color.equals(color));
  assert.equal(decal.roughness, 0.66);
  assert.equal(decal.metalness, 0.2);
  assert.equal(decal.alphaTest, 0.45);
  assert.equal(decal.polygonOffset, true);
  assert.equal(decal.polygonOffsetFactor, -1);
  assert.equal(decal.polygonOffsetUnits, -1);
  assert.equal(decal.envMapIntensity, 0.55);
});
