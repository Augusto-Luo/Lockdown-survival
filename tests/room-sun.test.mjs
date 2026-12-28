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

test("a room's daylight comes in through openings that lie in its own walls and roof", t => {
  const { roomSun, weather } = setup(t);
  const sides = { west: ['x', 0], east: ['x', 1], floor: ['y', 0], top: ['y', 1], north: ['z', 0], south: ['z', 1] };
  let count = 0;
  for (const room of INTERIOR_ROOMS) for (const o of room.daylight?.openings || []) {
    const [axis, end] = sides[o.face], [u, v] = ['x', 'y', 'z'].filter(a => a !== axis);
    count++;
    assert.ok(Math.abs(o.at - room[axis][end]) < 1.5, `${room.id} ${o.face}`);
    for (const [name, [a, b]] of [[u, o.u], [v, o.v]])
      assert.ok(a < b && a >= room[name][0] - 0.1 && b <= room[name][1] + 0.1, `${room.id} ${o.face} ${name}`);
  }
  assert.ok(count > 0);
  assert.equal(roomSun.uniforms.cwDayAt.value.length, count);
  // a room that asks for nothing keeps the light it had
  INTERIOR_ROOMS.forEach((room, i) => {
    const [first, end, fill] = roomSun.uniforms.cwDaySpan.value[i].toArray();
    assert.equal(end - first, room.daylight?.openings?.length ?? 0, room.id);
    if (!room.daylight) assert.equal(fill, 1, room.id);
  });
  const { shader } = compiled(weather, { name: 'DRY_wall' });
  assert.match(shader.fragmentShader, /iblIrradiance=iblIrradiance\*cwDayFill\+cwDay;/);
});
