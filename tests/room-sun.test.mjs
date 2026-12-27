import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three-r180.js';
import { createWeather } from '../src/campus-weather/weather.js';
import { createRoomSun } from '../src/campus-weather/room-sun.js';
import { INTERIOR_ROOMS } from '../src/world/interior-rooms.js';

const direction = new THREE.Vector3(-0.72, 0.225, -0.655);

function setup(t) {
  const roomSun = createRoomSun({ THREE, renderer: { capabilities: { maxTextureSize: 4096 } }, rooms: INTERIOR_ROOMS, direction });
  const weather = createWeather({
    THREE, roomSun, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    renderer: { shadowMap: { needsUpdate: false } }, shelters: [],
  });
  t.after(() => { weather.dispose(); roomSun.dispose(); });
  return { roomSun, weather };
}

function compiled(weather, set) {
  const material = Object.assign(new THREE.MeshStandardMaterial(), { name: set.name || '' });
  Object.assign(material.userData, set.userData);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  weather.applyMaterials(root);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader);
  return { shader, key: material.customProgramCacheKey() };
}

test("the sun's depth picture holds every corner of every listed room", t => {
  const { roomSun } = setup(t);
  for (const room of INTERIOR_ROOMS) {
    const n = Math.hypot(...room.along), [ax, az] = room.along.map(v => v / n);
    for (const x of room.x) for (const z of room.z) for (const y of room.y) {
      const p = new THREE.Vector3(room.at[0] + ax * x - az * z, y, room.at[1] + az * x + ax * z)
        .applyMatrix4(roomSun.uniforms.cwSunVP.value);
      assert.ok([p.x, p.y, p.z].every(v => Math.abs(v) < 1), `${room.id} ${p.toArray()}`);
    }
  }
});

test('walls, paints, decals and glass all ask the rooms for the sun; the sealed bunker does not', t => {
  const { roomSun, weather } = setup(t);
  for (const set of [
    { name: 'DRY_wall' },
    { name: 'DRY_paint', userData: { weatherProfile: 'recipe' } },
    { name: 'DRY_label', userData: { weatherProfile: 'decal' } },
    { name: 'GLASS_pane' },
  ]) {
    const { shader, key } = compiled(weather, set);
    assert.match(shader.fragmentShader, /directLight\.color\*=cwSunIn;/, set.name);
    assert.match(shader.vertexShader, /vCwWorld=/, set.name);
    assert.equal(shader.uniforms.cwSunMap, roomSun.uniforms.cwSunMap, set.name);
    assert.match(key, /rooms/, set.name);
  }
  const { shader } = compiled(weather, { name: 'DRY_hall', userData: { hallLight: [0.35, 1, 1, 1] } });
  assert.doesNotMatch(shader.fragmentShader, /cwSunIn/);
});
