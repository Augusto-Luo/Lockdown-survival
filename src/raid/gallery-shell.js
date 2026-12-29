// 3v3 对抗 in the gallery (src/world/gallery-rooms.js): what the match puts up there. The shutters in its
// four doors; the curtains at the corridor's mouths and on the terrace, a thin film to whoever stands
// behind one and a blank wall to everybody outside; and, in the rooms behind them, a few arrows on the floor and beside the
// mouth that run towards the way out. The collision is not here: src/raid/skirmish-arena.js.
import { BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3 } from "../vendor/three-r180.js";
import { GALLERY_FLOOR } from "../world/gallery-rooms.js";
import { rollerShutters } from "../world/station-shell.js";

const OWN = new Color(0xb4ff33), RIVAL = new Color(0xff3b2f);
const FLOOR_LINE = { half: 0.17, pitch: 0.95, lift: 0.02, from: 1.3, to: 0.35 }; // metres; `from` the start, `to` the curtain
const WALL_LINE = { half: 0.23, pitch: 0.62, height: 1.85, off: 0.025 };

const shader = (attributes, fragment) => ({
  vertexShader: `
${attributes.map(([type, name]) => `attribute ${type} ${name};\nvarying ${type} v_${name};`).join("\n")}
varying vec3 vWorld;
void main() {
  ${attributes.map(([, name]) => `v_${name} = ${name};`).join("\n  ")}
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
  fragmentShader: `
uniform float time;
${attributes.map(([type, name]) => `varying ${type} v_${name};`).join("\n")}
varying vec3 vWorld;
${fragment}`,
});

const CURTAIN = shader([["vec2", "place"], ["vec2", "span"], ["vec3", "way"], ["vec3", "tint"]], `
float line(float at, float half_, float x) { float w = fwidth(x); return 1.0 - smoothstep(half_, half_ + max(w, 0.004), abs(x - at)); }
void main() {
  float u = v_place.x, h = v_place.y;
  bool outside = dot(cameraPosition - vWorld, v_way) > 0.0;
  float edge = min(min(u, v_span.x - u), min(h, v_span.y - h)); // metres to the frame
  // hangs in strips; light runs down some of them
  float strip = floor(u / 0.22), seed = fract(sin(strip * 91.7) * 43758.5453);
  float seam = line(0.0, 0.006, abs(fract(u / 0.22 + 0.5) - 0.5) * 0.22);
  float run = fract(h * (0.16 + 0.12 * seed) + time * (0.16 + 0.3 * seed) + seed * 7.0);
  float drop_ = pow(run, 14.0) * step(0.35, seed);
  float rim = 1.0 - smoothstep(0.0, 0.09, edge);
  vec3 colour; float alpha;
  if (outside) {
    // a wall: nothing of the room behind it, a barred band at the height of the eye
    float band = step(1.18, h) * step(h, 1.92), bar = step(0.5, fract((u + h) * 1.35 - time * 0.1));
    float rail = max(line(1.12, 0.018, h), line(1.98, 0.018, h));
    float weave = 0.5 + 0.5 * sin(h * 52.0 + strip * 1.7);
    float light = 0.05 + 0.035 * weave * (0.4 + 0.6 * seed) + 0.3 * drop_ + band * bar * 0.5 + rail * 0.9 + rim * 0.95 - seam * 0.04;
    colour = v_tint * max(light, 0.0) + vec3(0.012, 0.014, 0.016);
    alpha = 1.0;
  } else {
    // a film: the corridor shows through it
    float scan = line(0.0, 0.01, abs(fract(h / 0.55 + time * 0.22) - 0.5) * 0.55 - 0.27);
    alpha = 0.03 + 0.09 * drop_ + 0.03 * scan + 0.035 * seam + 0.55 * rim;
    colour = v_tint;
  }
  gl_FragColor = vec4(colour, alpha);
}`);

const ARROWS = shader([["vec4", "line_"], ["float", "ends"]], `
uniform vec3 tint;
void main() {
  // metres from the line's beginning, -1..1 across it, half its width, metres from one arrow to the next
  float along = v_line_.x, across = abs(v_line_.y), half_ = v_line_.z, pitch = v_line_.w, left = v_ends;
  float at = fract((along + across * half_) / pitch - time * 0.75); // the point ahead of its two sides
  float w = max(fwidth(along) / pitch, 0.004) * 1.4;
  float arrow = smoothstep(0.0, w, at) * (1.0 - smoothstep(0.2, 0.2 + w, at)) * (1.0 - smoothstep(0.9, 1.0, across));
  // and a wave of light over all of them, reaching the way out together
  float wave = pow(fract(-(left + time * -5.5) / 11.0), 5.0);
  float fade = smoothstep(0.0, 1.0, along) * smoothstep(0.0, 0.5, left);
  float alpha = arrow * (0.34 + 0.66 * wave) * fade;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(tint * (0.8 + 0.7 * wave), alpha);
}`);

function curtainGeometry(curtains, own) {
  const position = [], place = [], span = [], way = [], tint = [], index = [];
  for (const { a, b, minY, maxY, out, side } of curtains) {
    const first = position.length / 3, length = Math.hypot(b[0] - a[0], b[1] - a[1]), colour = side === own ? OWN : RIVAL;
    for (const [end, u, y] of [[a, 0, minY], [b, length, minY], [b, length, maxY], [a, 0, maxY]]) {
      position.push(end[0], y, end[1]);
      place.push(u, y - minY);
      span.push(length, maxY - minY);
      way.push(out[0], 0, out[1]);
      tint.push(colour.r, colour.g, colour.b);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return geometry({ position: [position, 3], place: [place, 2], span: [span, 2], way: [way, 3], tint: [tint, 3] }, index);
}

function arrowGeometry({ floor, walls }) {
  const position = [], line = [], ends = [], index = [];
  // a ribbon through `points`; `side(i)` the way across it
  const ribbon = (points, side, { half, pitch }) => {
    const total = points.slice(1).reduce((sum, p, i) => sum + p.distanceTo(points[i]), 0);
    let along = 0;
    points.forEach((p, i) => {
      if (i) along += p.distanceTo(points[i - 1]);
      const across = side(i), n = position.length / 3;
      for (const s of [-1, 1]) {
        position.push(p.x + across.x * half * s, p.y + across.y * half * s, p.z + across.z * half * s);
        line.push(along, s, half, pitch);
        ends.push(total - along);
      }
      if (i) index.push(n - 2, n - 1, n, n, n - 1, n + 1);
    });
  };
  for (const way of floor) {
    const bend = new CatmullRomCurve3(way.map((p) => new Vector3(p.x, GALLERY_FLOOR + FLOOR_LINE.lift, p.z)), false, "catmullrom", 0.25);
    const length = bend.getLength(), steps = Math.ceil(length / 0.3), points = [];
    for (let i = 0; i <= steps; i++) points.push(bend.getPointAt((FLOOR_LINE.from + (length - FLOOR_LINE.from - FLOOR_LINE.to) * (i / steps)) / length));
    ribbon(points, (i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return new Vector3(-(b.z - a.z) / length, 0, (b.x - a.x) / length);
    }, FLOOR_LINE);
  }
  for (const { from, to, facing } of walls) {
    const on = ([x, z]) => new Vector3(x + facing[0] * WALL_LINE.off, GALLERY_FLOOR + WALL_LINE.height, z + facing[1] * WALL_LINE.off);
    ribbon([on(from), on(to)], () => new Vector3(0, 1, 0), WALL_LINE);
  }
  return geometry({ position: [position, 3], line_: [line, 4], ends: [ends, 1] }, index);
}

function geometry(attributes, index) {
  const made = new BufferGeometry().setIndex(index);
  for (const [name, [values, size]] of Object.entries(attributes)) made.setAttribute(name, new Float32BufferAttribute(values, size));
  made.computeBoundingBox();
  made.computeBoundingSphere();
  return made;
}

// scene: where it all goes. Returns { show(arena, own), hide(), update(dt), dispose() }; an arena without
// curtains puts up nothing. own: which of the arena's sides (0 or 1) this page's squad has.
export function createGalleryShell(scene) {
  const time = { value: 0 }, look = { transparent: true, depthWrite: false, side: DoubleSide, fog: false, toneMapped: false };
  const curtain = new ShaderMaterial({ ...CURTAIN, ...look, uniforms: { time } });
  const arrows = new ShaderMaterial({ ...ARROWS, ...look, uniforms: { time, tint: { value: OWN } }, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  let up = [];

  function hide() {
    for (const mesh of up) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      if (mesh.material !== curtain && mesh.material !== arrows) mesh.material.dispose();
    }
    up = [];
  }
  function show(arena, own = 0) {
    hide();
    if (!arena?.curtains) return;
    const film = new Mesh(curtainGeometry([...arena.curtains, ...arena.screens], own), curtain), lines = new Mesh(arrowGeometry(arena.guides), arrows);
    film.name = "gallery-curtains";
    lines.name = "gallery-arrows";
    lines.renderOrder = 5;
    film.renderOrder = 20; // over whatever else is see-through, so a room is blank from outside
    up = [film, lines, rollerShutters(arena.shut, { name: "gallery_shutters", band: [0.52, 0.79, 0.011] })];
    for (const mesh of up) {
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
  }

  return {
    show, hide,
    update(dt) { if (up.length) time.value = (time.value + dt) % 3600; },
    get meshes() { return up; },
    dispose() { hide(); curtain.dispose(); arrows.dispose(); },
  };
}
