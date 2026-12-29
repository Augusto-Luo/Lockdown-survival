import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three-r180.js';
import { STATION_FLOOR, STATION_LEDGES, STATION_PORTALS, STATION_ROOMS, behindMast, fromFrame, gloomAt, stationRoomAt, stationZoneAt, throughWell } from '../src/world/station-rooms.js';
import { createStationView, splitStation } from '../src/world/station-shell.js';
import { UNLIT_ROOMS } from '../src/render/sky-reach.js';
import { createMapLight } from '../src/render/map-light.js';
import { INTERIOR_ROOMS } from '../src/world/interior-rooms.js';

const arm = STATION_ROOMS.find(room => room.id === 'north-arm');
const at = (u, v, y) => { const [x, z] = fromFrame(arm, u, v); return new THREE.Vector3(x, y, z); };
const eyeLevel = STATION_FLOOR + 1.65;
const EYE = { hub: at(6, 3.6, eyeLevel), arm: at(40, 3.4, eyeLevel), stair: at(15, 0, 3.5), yard: at(26, 0, 1.9) };

test('the station is dark through and through, and the day comes back down the stairs', () => {
  assert.equal(stationRoomAt(...EYE.hub).kind, 'hub');
  assert.equal(stationRoomAt(...EYE.arm).zone, 'north');
  assert.equal(stationRoomAt(...EYE.stair).kind, 'stair');
  assert.equal(stationRoomAt(...EYE.yard), null);
  assert.equal(gloomAt(...EYE.hub), 1);
  assert.equal(gloomAt(...EYE.arm), 1);
  assert.equal(gloomAt(...EYE.yard), 0);
  const down = [9, 13, 15, 17, 18.4].map(u => gloomAt(...at(u, 0, 3)));
  assert.ok(down.every((v, i) => !i || v <= down[i - 1]) && down[0] === 1 && down.at(-1) === 0, `${down}`);
  assert.ok(stationZoneAt(...at(18, 0, 1)) && !stationZoneAt(...at(19, 0, 1)), 'what stands before a gate is the yard\'s');
  assert.ok(INTERIOR_ROOMS.every(room => !room.id.startsWith('station')), 'no daylight is made up for it');
  const light = createMapLight({ renderer: { capabilities: { maxTextureSize: 8192 } }, direction: new THREE.Vector3(-0.68, 0.41, -0.61) });
  assert.ok(STATION_ROOMS.length <= UNLIT_ROOMS);
  light.setUnlit(STATION_ROOMS);
  const { slUnlitLo: lo, slUnlitHi: hi } = light.uniforms;
  for (const eye of [EYE.hub, EYE.arm, EYE.stair]) for (const axis of 'xyz') assert.ok(eye[axis] > lo.value[axis] && eye[axis] < hi.value[axis]);
  light.dispose();
});

test('an opening is in view only where the walls let it be', () => {
  const portal = id => STATION_PORTALS.find(p => p.id === id);
  // at the far end of an arm the mast hides the window across the hub; beside it, it does not
  assert.ok(behindMast(EYE.arm, portal('east-window').corners));
  assert.ok(!behindMast(EYE.hub, portal('north-window').corners));
  const gate = portal('north-gate');
  assert.ok(!throughWell(gate.through, EYE.arm, gate.corners), 'no gate through the floor');
  assert.ok(throughWell(gate.through, at(8, 0, eyeLevel), gate.corners), 'down the stairwell');
  assert.ok(throughWell(gate.through, EYE.stair, gate.corners));
  // the mirror's ledges are seen from below
  for (const [a, b, , d] of STATION_LEDGES) {
    const u = b.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]);
    assert.ok(u[2] * w[0] - u[0] * w[2] < 0);
  }
});

test('the map is split at the walls: nothing is lost, nothing glows, and only what can be seen is drawn', () => {
  const tiles = [], add = (u, v, y, size = 0.5) => tiles.push([at(u, v, y), at(u + size, v, y), at(u, v + size, y)]);
  add(20, 0, STATION_FLOOR); add(40, -3, STATION_FLOOR); add(2, 5, STATION_FLOOR); // rooms
  add(26, 0, 0.5); add(20, 9, 8); // the yard, an outer wall
  add(12, -1, 0.5, 30); // the yard's ground passing under a stair
  const geometry = new THREE.BufferGeometry().setFromPoints(tiles.flat());
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(tiles.flatMap(() => [0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  geometry.setIndex([...tiles.flat().keys()]);
  const root = new THREE.Group(), scene = new THREE.Scene().add(root);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'DRY_wall', emissive: 0xffffff, emissiveIntensity: 0.4 }));
  root.add(mesh);
  const inside = splitStation(root);
  const count = parts => parts.reduce((n, part) => n + part.geometry.index.count / 3, 0);
  assert.equal(count(inside), 3);
  assert.equal(count([mesh]), 3);
  assert.deepEqual([...new Set(inside.map(part => part.userData.station))].sort(), ['hub', 'north']);
  assert.ok(inside.every(part => part.material.emissiveIntensity === 0 && part.material.userData.indoors));
  assert.equal(mesh.material.emissiveIntensity, 0.4);

  const view = createStationView(inside, [mesh], scene), camera = new THREE.PerspectiveCamera(74, 16 / 9, 0.05, 400);
  const look = (eye, target) => {
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    view.update(camera);
    return [mesh.visible, inside.some(part => part.visible), view.visibility.sealed];
  };
  assert.deepEqual(look(EYE.arm, at(46, 0, 8)), [false, true, true], 'facing the end of an arm');
  assert.deepEqual(look(EYE.arm, at(0, 0, 8)), [false, true, true], 'the mast is in the way');
  assert.deepEqual(look(EYE.stair, at(26, 0, 0.5)), [true, true, false], 'out of a gate');
  assert.deepEqual(look(EYE.yard, at(60, 0, 2)), [true, false, false], 'turned away from it');
  view.update(camera, { all: true });
  assert.ok(mesh.visible && inside.every(part => part.visible));
  view.dispose();
  assert.equal(scene.children.length, 1);
});
