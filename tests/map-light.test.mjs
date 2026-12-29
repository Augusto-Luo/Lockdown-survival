import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../src/vendor/three-r180.js';
import { createMapLight, underMapLight } from '../src/render/map-light.js';
import { AS_IT_WAS, SKY_TUNE, mergeBlockers, skyDirections } from '../src/render/sky-reach.js';
import { INTERIOR_ROOMS } from '../src/world/interior-rooms.js';

const direction = new THREE.Vector3(-0.6758, 0.4067, -0.6148).normalize();
const renderer = { capabilities: { maxTextureSize: 8192 } };

test("the sun's picture of the map holds every point it is aimed at, and a live map's points find their place in it", t => {
  const light = createMapLight({ renderer, direction });
  t.after(() => light.dispose());
  const points = [];
  for (const room of INTERIOR_ROOMS) {
    const n = Math.hypot(...room.along), [ax, az] = room.along.map(v => v / n);
    for (const x of room.x) for (const z of room.z) for (const y of room.y)
      points.push(new THREE.Vector3(room.at[0] + ax * x - az * z, y, room.at[1] + az * x + ax * z));
  }
  light.aim(points);
  for (const point of points) {
    const p = point.clone().applyMatrix4(light.matrix);
    assert.ok([p.x, p.y, p.z].every(v => v > 0 && v < 1), `${p.toArray()}`);
  }
  // a smaller box looking the same way (shadows.js followSun)
  const live = light.matrix.clone().premultiply(new THREE.Matrix4().makeScale(3, 2, 1.5).setPosition(-0.4, 0.2, -0.1));
  light.follow(live);
  const { slSunScale: scale, slSunShift: shift } = light.uniforms;
  for (const point of points) {
    const there = point.clone().applyMatrix4(light.matrix),
      here = point.clone().applyMatrix4(live).multiply(scale.value).add(shift.value);
    assert.ok(there.distanceTo(here) < 1e-6);
  }
});

test('only the renderer that owns the light hands it to its materials', t => {
  const light = createMapLight({ renderer, direction });
  t.after(() => light.dispose());
  const shader = () => ({ uniforms: {}, vertexShader: '', fragmentShader: 'void main() {}' });
  const own = shader(), other = shader();
  underMapLight(own, renderer);
  underMapLight(own, renderer); // a material's own handler may call it once more
  underMapLight(other, {});
  assert.equal(own.fragmentShader.match(/SL_MAP_LIGHT/g).length, 1);
  assert.equal(own.uniforms.slSky, light.uniforms.slSky);
  assert.equal(other.fragmentShader, 'void main() {}');
});

test('the sky is looked at evenly from above, and an open place adds up to the open sky', () => {
  const ways = skyDirections();
  assert.ok(ways.every(w => w.y > 0 && Math.abs(w.length() - 1) < 1e-9));
  const sum = ways.reduce((s, w) => s.add(w), new THREE.Vector3()).divideScalar(ways.length);
  // the numbers sky-reach.js takes for "all of it": half the sphere, leaning straight up
  assert.ok(Math.abs(sum.y - 0.5) < 0.01 && Math.hypot(sum.x, sum.z) < 0.03, `${sum.toArray()}`);
  // rooms written into the grid as lit by eye come out as they went in
  const [darkest, , , outdoors] = SKY_TUNE;
  assert.ok(Math.abs((darkest + (1 - darkest) * AS_IT_WAS) * outdoors - 1) < 1e-9);
});

test('what blocks the light: no glass, no leaves, nothing that is left out', t => {
  const root = new THREE.Group();
  const box = (x, material) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); mesh.position.x = x; root.add(mesh); };
  box(0, new THREE.MeshStandardMaterial());
  box(500, new THREE.MeshStandardMaterial());
  box(5, new THREE.MeshStandardMaterial({ transparent: true }));
  box(9, new THREE.MeshStandardMaterial({ alphaTest: 0.4 }));
  const merged = mergeBlockers(root, m => !m.transparent, x => x < 100);
  t.after(() => merged.dispose());
  assert.equal(merged.index.count, 36);
  assert.ok(Array.from(merged.index.array).every(i => merged.attributes.position.getX(i) <= 0.5));
});
