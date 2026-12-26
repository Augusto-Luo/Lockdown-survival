// 3v3 对抗: the limit of an arena that has no walls of its own, as something to see. One strip of
// quads along the ring, standing on the ground, drawn by one shader: a hazard band at the foot,
// scan lines climbing above it, both stronger near the eye. Collision is not here: the same ring
// goes to src/world/campus-physics.js (setFence) and the nav mesh (setFence).
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, NormalBlending, ShaderMaterial } from "../vendor/three-r180.js";

export const FENCE = Object.freeze({
  height: 20, // metres above the ground it stands on
  sink: 0.6, // and below it, so a slope never shows a gap under the strip
  step: 3, // metres between two columns of the strip
  colour: 0xc1fe04, // --ax-accent
});

// The strip's columns: [{ x, z, along }] every `step` metres round the closed ring (corners kept).
export function fenceColumns(ring, step = FENCE.step) {
  const corners = ring.map((corner) => (Array.isArray(corner) ? { x: corner[0], z: corner[1] } : corner));
  const columns = [];
  let along = 0;
  corners.forEach((a, index) => {
    const b = corners[(index + 1) % corners.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z), parts = Math.max(1, Math.round(length / step));
    for (let i = 0; i < parts; i++) columns.push({ x: a.x + (b.x - a.x) * (i / parts), z: a.z + (b.z - a.z) * (i / parts), along: along + length * (i / parts) });
    along += length;
  });
  columns.push({ x: corners[0].x, z: corners[0].z, along }); // closed: the first corner again
  return columns;
}

const VERTEX = `
attribute vec2 fence; // metres along the ring, metres above the foot
varying vec2 vFence;
varying vec3 vWorld;
void main() {
  vFence = fence;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const FRAGMENT = `
uniform float time;
uniform float height;
uniform vec3 tint;
varying vec2 vFence;
varying vec3 vWorld;
void main() {
  float h = vFence.y, u = vFence.x;
  float near = 1.0 - smoothstep(5.0, 42.0, distance(cameraPosition, vWorld));
  // the foot: a solid line on the ground, hazard stripes above it
  float line = 1.0 - smoothstep(0.1, 0.16, h);
  float hazard = step(0.5, fract((u + h) * 0.55 - time * 0.12)) * (1.0 - smoothstep(0.55, 0.62, h)) * step(0.16, h);
  // the wall: scan lines climbing, a slow sweep, posts every six metres
  float scan = smoothstep(0.86, 0.98, fract(h * 0.8 - time * 0.3));
  float sweep = smoothstep(0.0, 0.5, 1.0 - abs(fract(h / height - time * 0.07) - 0.5) * 6.0);
  float post = 1.0 - smoothstep(0.04, 0.09, abs(fract(u / 6.0 + 0.5) - 0.5) * 6.0);
  float fade = pow(1.0 - clamp(h / height, 0.0, 1.0), 1.7);
  float body = (0.06 + scan * 0.26 + sweep * 0.1 + post * 0.2) * fade;
  // glitch: now and then a band of the wall drops out for a moment
  float band = floor(h * 0.8), tick = floor(time * 7.0);
  float drop = step(0.965, fract(sin(band * 91.7 + tick * 13.1) * 43758.5453));
  body *= 1.0 - drop * 0.8;
  float alpha = max(line * 0.95, hazard * 0.8) * (0.45 + 0.55 * near) + body * (0.2 + 0.65 * near);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(tint * (1.0 + line * 0.6 + scan * 0.35), alpha);
}`;

// scene: where the strip goes. Returns { show(arena, physics), hide(), update(dt), mesh }.
export function createArenaFence(scene) {
  const material = new ShaderMaterial({
    uniforms: { time: { value: 0 }, height: { value: FENCE.height }, tint: { value: new Color(FENCE.colour) } },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, side: DoubleSide, blending: NormalBlending, fog: false, toneMapped: false,
  });
  let mesh = null;

  function hide() {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh = null;
  }

  // arena: { fence: [[x, z], ...] | null, centre } (src/raid/skirmish-arena.js). An arena inside
  // walls has no fence and nothing is drawn.
  function show(arena, physics) {
    hide();
    if (!arena?.fence?.length) return;
    const columns = fenceColumns(arena.fence);
    const from = (arena.centre?.y ?? 0) + 1.5;
    const position = new Float32Array(columns.length * 6), fence = new Float32Array(columns.length * 4);
    const index = [];
    columns.forEach((column, i) => {
      const ground = physics?.groundHeight ? physics.groundHeight(column.x, column.z, from) : 0;
      const foot = (Number.isFinite(ground) ? Math.min(ground, from) : 0) - FENCE.sink;
      position.set([column.x, foot, column.z, column.x, foot + FENCE.sink + FENCE.height, column.z], i * 6);
      fence.set([column.along, -FENCE.sink, column.along, FENCE.height], i * 4);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("fence", new BufferAttribute(fence, 2));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    mesh = new Mesh(geometry, material);
    mesh.name = "arena-fence";
    mesh.renderOrder = 6;
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }

  return {
    show, hide,
    update(dt) { if (mesh) material.uniforms.time.value = (material.uniforms.time.value + dt) % 3600; },
    get mesh() { return mesh; },
    dispose() { hide(); material.dispose(); },
  };
}
