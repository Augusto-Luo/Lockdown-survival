import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three-r180.js';
import { lightAt } from '../src/render/dusk.js';
import { lampPatches, thickAir } from '../src/render/sky-reach.js';
import { isDaylit } from '../src/campus-weather/material-kinds.js';

test('a match opens in the light the map always had, and only ever grows darker', () => {
  const day = lightAt(0);
  for (const name of ['sun', 'dayLight', 'under', 'panes', 'room', 'fog', 'lift', 'air']) assert.equal(day[name], 1, name);
  for (const name of ['sky', 'duskLight', 'ember', 'height', 'true', 'lamps']) assert.equal(day[name], 0, name);
  assert.deepEqual(lightAt(-1), day);
  assert.deepEqual(lightAt(2), lightAt(1));
  let last = day;
  for (let k = 0.01; k <= 1; k += 0.01) {
    const now = lightAt(k);
    for (const name of ['sun', 'dayLight', 'floor', 'under', 'panes', 'room', 'eye', 'lift']) assert.ok(now[name] <= last[name] + 1e-12, `${name} at ${k}`);
    for (const name of ['sky', 'duskLight', 'height', 'true', 'lamps', 'fog']) assert.ok(now[name] >= last[name] - 1e-12, `${name} at ${k}`);
    last = now;
  }
  assert.equal(last.sun, 0);
  assert.ok(lightAt(1).height > 1, 'the sun ends below the horizon');
});

test("the map's lamps are gathered into patches that face where they shine, daylight behind a pane is none", t => {
  const lamp = new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 3 }),
    wall = new THREE.MeshStandardMaterial();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.5).rotateX(Math.PI / 2), lamp);
  panel.position.set(4, 5, 4);
  const root = new THREE.Group().add(panel, new THREE.Mesh(new THREE.BoxGeometry(), wall));
  root.updateMatrixWorld(true);
  t.after(() => panel.geometry.dispose());
  const patches = lampPatches(root, m => (m.emissiveIntensity > 1.5 ? [3, 3, 3] : null));
  assert.ok(patches.length >= 3 && patches.length <= 12, `${patches.length}`);
  assert.ok(Math.abs(patches.reduce((s, p) => s + p.size, 0) - 3) < 1e-3);
  assert.ok(patches.every(p => p.way.y < -0.99 && Math.abs(p.at.y - 5) < 1e-6));
  assert.ok(isDaylit('DRY_MX_幕墙内衬_发光') && !isDaylit('DRY_MIX2_MX_灯带_白'));
});

test('a wall stops the light of a lamp, a thin rail hardly any, open air none', t => {
  const wall = new THREE.PlaneGeometry(10, 10).rotateY(Math.PI / 2).translate(5, 5, 5),
    rail = new THREE.BoxGeometry(0.06, 0.06, 10).translate(5, 5, 5),
    box = { minX: 0, maxX: 10, minY: 0, maxY: 10, minZ: 0, maxZ: 10 };
  t.after(() => [wall, rail].forEach(g => g.dispose()));
  assert.equal(thickAir(wall, box)(1, 5, 5, 9, 5, 5), 0);
  assert.equal(thickAir(wall, box)(1, 5, 5, 4, 8, 7), 1);
  const past = thickAir(rail, box)(1, 5, 5, 9, 5, 5);
  assert.ok(past > 0.5 && past < 1, `${past}`);
});
