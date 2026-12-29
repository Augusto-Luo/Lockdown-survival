// How much of the sky, and how much sunlight thrown back by the walls and ground around it, reaches
// each place of the map.
//
// The sky's light alone comes from everywhere at one strength, so a wall in a narrow lane, the ground
// under a deck and an open roof are all equally bright and nothing has weight. The map never moves, so
// both answers are worked out once, when the level loads, on a coarse grid over it:
//  - the sky: the map is drawn from `DIRECTIONS` directions of the upper half, and each cell counts the
//    ones it can see out to, and which way they lie;
//  - the bounce: the sunlit surfaces are read from a small picture taken from the sun, with their
//    colours, and each patch of them lights the cells in front of it. The map's lamps do the same from
//    where they hang, past walls and floors: by day it is not shown, at dusk (dusk.js) it is what
//    there is to see by under a deck.
// A surface looks the grid up a step off itself, the way it faces (map-light.js has the switch).
import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  Data3DTexture,
  DataUtils,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NoBlending,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
} from "../vendor/three-r180.js";

const DIRECTIONS = 72;
export const CELL = [1.25, 1.5, 1.25]; // metres
const LOW = -1.75; // the lowest cells' centre; the bunker below has its own light
const LAYERS = 20;
const TILES = 5; // layers side by side in the counting picture
const BOUNCE_REACH = 11; // metres
const LAMP_REACH = 14;
const SCARCELY = 0.0005; // light of one lamp in one cell that is not worth looking after
const BOUNCE_FULL = 1; // how bright the bounce texture's white is (irradiance over pi)
// What is left of the sky in the darkest corner, and how much stronger than the scene's own sky the
// outdoors has it, so that open ground in shade stays readable while the corners go down.
const DARKEST = 0.15;
const OUTDOORS = 1.55;
// The share at which the two cancel out: rooms that are lit by eye are written into the grid with it.
export const AS_IT_WAS = (1 / OUTDOORS - DARKEST) / (1 - DARKEST);

// Leaves out the parts of the map where `keeps` (GLSL, of the world position vAt) is false.
export function cutAway(material, keeps) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vAt;")
      .replace("#include <map_fragment>", `if (!(${keeps})) discard;\n#include <map_fragment>`);
  };
  return material;
}

// One geometry of everything that blocks light, so a direction costs one draw.
export function mergeBlockers(root, blocks, keeps) {
  const meshes = [];
  let vertices = 0,
    indices = 0;
  root.updateMatrixWorld(true);
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.attributes.position) return;
    if (![mesh.material].flat().every((m) => blocks(m) && !(m.alphaTest > 0))) return;
    meshes.push(mesh);
    vertices += mesh.geometry.attributes.position.count;
    indices += mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count;
  });
  const position = new Float32Array(vertices * 3),
    index = new Uint32Array(indices),
    at = new Vector3();
  let v = 0,
    k = 0;
  for (const mesh of meshes) {
    const source = mesh.geometry.attributes.position,
      own = mesh.geometry.index,
      kept = new Uint8Array(source.count);
    for (let i = 0; i < source.count; i++) {
      at.fromBufferAttribute(source, i).applyMatrix4(mesh.matrixWorld);
      at.toArray(position, (v + i) * 3);
      kept[i] = keeps(at.x, at.y, at.z) ? 1 : 0;
    }
    const count = own?.count ?? source.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = own ? own.getX(i) : i,
        b = own ? own.getX(i + 1) : i + 1,
        c = own ? own.getX(i + 2) : i + 2;
      if (kept[a] | kept[b] | kept[c]) ((index[k++] = v + a), (index[k++] = v + b), (index[k++] = v + c));
    }
    v += source.count;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setIndex(new BufferAttribute(index.subarray(0, k), 1));
  return geometry;
}

// Evenly spread over the upper half of the sky.
export function skyDirections(count = DIRECTIONS) {
  return Array.from({ length: count }, (_, i) => {
    const y = (i + 0.5) / count,
      r = Math.sqrt(1 - y * y),
      a = i * 2.39996323;
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });
}

function look(camera, way, points) {
  const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
  camera.up.set(0, Math.abs(way.y) > 0.99 ? 0 : 1, Math.abs(way.y) > 0.99 ? 1 : 0);
  camera.position.copy(middle).addScaledVector(way, 600);
  camera.lookAt(middle);
  camera.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(camera.matrixWorld).invert(),
    lo = new Vector3(1e9, 1e9, 1e9),
    hi = new Vector3(-1e9, -1e9, -1e9),
    seen = new Vector3();
  for (const p of points) ((seen.copy(p).applyMatrix4(inverse)), lo.min(seen), hi.max(seen));
  Object.assign(camera, { left: lo.x - 1, right: hi.x + 1, bottom: lo.y - 1, top: hi.y + 1, near: 1, far: 2 - lo.z });
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return new Matrix4()
    .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(camera.projectionMatrix)
    .multiply(camera.matrixWorldInverse);
}

const SCREEN = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";

// `keeps(x, y, z)` and `keepsGLSL` (of vec3 vAt): the parts of the map that count.
export function bakeSkyReach({ renderer, root, blocks, keeps, keepsGLSL, area, sun, sunColor, isOpen = () => false, lamps = [] }) {
  const { minX, maxX, minZ, maxZ } = area;
  const nx = Math.ceil((maxX - minX) / CELL[0]),
    nz = Math.ceil((maxZ - minZ) / CELL[2]),
    ny = LAYERS;
  const cellAt = (i, j, k) => [minX + (i + 0.5) * CELL[0], LOW + j * CELL[1], minZ + (k + 0.5) * CELL[2]];
  const corners = [];
  for (const x of [minX, maxX]) for (const y of [LOW - 1, LOW + ny * CELL[1]]) for (const z of [minZ, maxZ]) corners.push(new Vector3(x, y, z));

  const saved = {
    target: renderer.getRenderTarget(),
    autoClear: renderer.autoClear,
    shadows: renderer.shadowMap.needsUpdate,
  };
  renderer.shadowMap.needsUpdate = false;
  renderer.autoClear = false;

  const blockers = mergeBlockers(root, blocks, keeps);
  const flat = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  const mesh = new Mesh(blockers, flat);
  mesh.frustumCulled = false;
  const stage = new Scene();
  stage.add(mesh);
  const picture = (width, height) => {
    const target = new WebGLRenderTarget(width, height, {
      format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false,
      depthTexture: new DepthTexture(width, height, UnsignedIntType),
    });
    target.depthTexture.minFilter = target.depthTexture.magFilter = NearestFilter;
    return target;
  };
  const camera = new OrthographicCamera();
  camera.layers.enableAll();

  // ---- the sky ----
  const depth = picture(1024, 1024);
  const wide = nx * TILES,
    high = nz * Math.ceil(ny / TILES);
  const counted = new WebGLRenderTarget(wide, high, {
    type: HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter,
    generateMipmaps: false, depthBuffer: false,
  });
  const count = new ShaderMaterial({
    uniforms: {
      tDepth: { value: depth.depthTexture }, uView: { value: new Matrix4() }, uWay: { value: new Vector3() },
      uLo: { value: new Vector3(minX, LOW, minZ) }, uCell: { value: new Vector3(...CELL) },
      uGrid: { value: new Vector3(nx, nz, TILES) }, uSlack: { value: 0.0005 },
    },
    vertexShader: SCREEN,
    fragmentShader: `
      uniform highp sampler2D tDepth; uniform mat4 uView; uniform vec3 uWay, uLo, uCell, uGrid; uniform float uSlack;
      void main() {
        vec2 px = floor(gl_FragCoord.xy), tile = floor(px / uGrid.xy), in_ = px - tile * uGrid.xy;
        float open = 0.;
        // four places in the cell: a cell that a wall cuts through is half open, not one or the other
        for (int i = 0; i < 4; i++) {
          vec3 part = vec3(i < 2 ? .28 : .72, i == 0 || i == 3 ? -.2 : .2, (i & 1) == 0 ? .28 : .72);
          vec3 p = vec3(uLo.x + (in_.x + part.x) * uCell.x, uLo.y + (tile.x + tile.y * uGrid.z + part.y) * uCell.y, uLo.z + (in_.y + part.z) * uCell.z);
          vec3 s = (uView * vec4(p, 1.)).xyz;
          open += step(s.z - uSlack, texture2D(tDepth, s.xy).r);
        }
        gl_FragColor = vec4(1., uWay) * open * .25;
      }`,
    // plain addition, alpha included
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
    depthTest: false, depthWrite: false, transparent: true,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), count);
  quad.frustumCulled = false;
  const screen = new Scene();
  screen.add(quad);
  renderer.setRenderTarget(counted);
  const clear = renderer.getClearColor(new Color());
  const clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, false, false);
  const ways = skyDirections();
  for (const way of ways) {
    count.uniforms.uView.value.copy(look(camera, way, corners));
    count.uniforms.uWay.value.copy(way);
    count.uniforms.uSlack.value = 0.35 / (camera.far - camera.near);
    renderer.setRenderTarget(depth);
    renderer.clear(true, true, false);
    renderer.render(stage, camera);
    renderer.setRenderTarget(counted);
    renderer.render(screen, camera);
  }
  const raw = new Uint16Array(wide * high * 4);
  renderer.readRenderTargetPixels(counted, 0, 0, wide, high, raw);

  // ---- the bounce ----
  const lit = sunlitPatches({ renderer, root, blocks, keepsGLSL, camera, corners, sun, picture, stage, screen, quad });

  renderer.setClearColor(clear, clearAlpha);
  renderer.autoClear = saved.autoClear;
  renderer.shadowMap.needsUpdate = saved.shadows;
  renderer.setRenderTarget(saved.target);
  depth.depthTexture.dispose();
  const air = lamps.length ? thickAir(blockers, { minX, maxX, minZ, maxZ, minY: LOW - CELL[1], maxY: LOW + ny * CELL[1] }) : null;
  for (const thing of [depth, counted, count, flat, blockers, quad.geometry]) thing.dispose();

  const cells = nx * ny * nz,
    sky = new Float32Array(cells * 4), // how much, and which way
    truth = new Float32Array(cells * 4), // the same with the open rooms as dark as they are, for dusk
    bounce = new Float32Array(cells * 4), // r, g, b, and how far from above (of its brightness)
    lamplight = new Float32Array(cells * 4);
  for (let j = 0; j < ny; j++)
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        const from = ((Math.floor(j / TILES) * nz + k) * wide + (j % TILES) * nx + i) * 4,
          to = ((j * nz + k) * nx + i) * 4;
        truth[to] = DataUtils.fromHalfFloat(raw[from]) / (2 * ways.length);
        for (let c = 1; c < 4; c++) truth[to + c] = (DataUtils.fromHalfFloat(raw[from + c]) * 3) / (2 * ways.length);
        const [x, y, z] = cellAt(i, j, k);
        if (isOpen(x, y, z)) {
          sky[to] = 0.5 * AS_IT_WAS;
          sky[to + 2] = 0.75 * AS_IT_WAS;
          continue;
        }
        for (let c = 0; c < 4; c++) sky[to + c] = truth[to + c];
      }
  const grid = { nx, ny, nz, minX, minZ };
  scatter(lit, bounce, { ...grid, sunColor });
  scatter(lamps, lamplight, { ...grid, sunColor: [Math.PI, Math.PI, Math.PI], reach: LAMP_REACH, clear: air });

  // four storeys of one texture: sky, bounce with whether it comes from above or below, sky at dusk, lamps
  const data = new Uint8Array(cells * 4 * 4),
    byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let c = 0; c < cells; c++) {
    data[c * 4] = byte(sky[c * 4]);
    data[(cells * 2 + c) * 4] = byte(truth[c * 4]);
    for (let a = 1; a < 4; a++) {
      data[c * 4 + a] = byte(sky[c * 4 + a] / 1.5 + 0.5);
      data[(cells * 2 + c) * 4 + a] = byte(truth[c * 4 + a] / 1.5 + 0.5);
    }
    for (const [thrown, storey] of [[bounce, 1], [lamplight, 3]]) {
      const b = (cells * storey + c) * 4,
        light = thrown[c * 4] * 0.2126 + thrown[c * 4 + 1] * 0.7152 + thrown[c * 4 + 2] * 0.0722;
      for (let a = 0; a < 3; a++) data[b + a] = byte(Math.sqrt(thrown[c * 4 + a] / BOUNCE_FULL));
      data[b + 3] = byte((light > 1e-5 ? thrown[c * 4 + 3] / (light * 3) : 0) / 2 + 0.5);
    }
  }
  const texture = new Data3DTexture(data, nx, nz, ny * 4);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = ClampToEdgeWrapping;
  texture.unpackAlignment = 4;
  texture.needsUpdate = true;
  return {
    texture,
    lo: new Vector3(minX, LOW - CELL[1] / 2, minZ),
    size: new Vector3(nx * CELL[0], ny * CELL[1], nz * CELL[2]),
    layers: ny,
    patches: lit.length,
    sky,
    grid: [nx, ny, nz],
  };
}

// What the sun shines on: a small picture from the sun with the colours of the map, another with its
// depth, and from the two a list of patches { place, way it faces, colour, size }.
function sunlitPatches({ renderer, root, blocks, keepsGLSL, camera, corners, sun, picture, stage, screen, quad }) {
  const W = 320,
    H = 224;
  const view = look(camera, sun, corners);
  const back = view.clone().invert();
  const depth = picture(W, H);
  renderer.setRenderTarget(depth);
  renderer.clear(true, true, false);
  renderer.render(stage, camera);
  const read = new WebGLRenderTarget(W, H, { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false });
  const pack = new ShaderMaterial({
    uniforms: { tDepth: { value: depth.depthTexture } },
    vertexShader: SCREEN,
    fragmentShader: `uniform highp sampler2D tDepth; varying vec2 vUv;
      void main() { float d = min(texture2D(tDepth, vUv).r, .999999); vec3 e = fract(d * vec3(1., 255., 65025.)); e.xy -= e.yz / 255.; gl_FragColor = vec4(e, 1.); }`,
    blending: NoBlending, depthTest: false, depthWrite: false,
  });
  const was = quad.material;
  quad.material = pack;
  renderer.setRenderTarget(read);
  renderer.render(screen, camera);
  quad.material = was;
  const depths = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(read, 0, 0, W, H, depths);

  // the same view in the map's own colours, unlit
  const colour = new WebGLRenderTarget(W, H, { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  const plain = new Map(),
    shown = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    shown.push([object, object.material, object.visible]);
    const materials = [object.material].flat();
    object.visible = materials.some(blocks);
    const paint = (m) => {
      if (!plain.has(m))
        plain.set(m, cutAway(new MeshBasicMaterial({ color: m.color, map: m.map || null, vertexColors: m.vertexColors, alphaTest: m.alphaTest, side: DoubleSide, fog: false, toneMapped: false }), keepsGLSL));
      return plain.get(m);
    };
    object.material = Array.isArray(object.material) ? materials.map(paint) : paint(object.material);
  });
  const world = new Scene();
  world.children = [root];
  world.matrixWorldAutoUpdate = false;
  renderer.setRenderTarget(colour);
  renderer.clear(true, true, false);
  renderer.render(world, camera);
  world.children = [];
  for (const [object, material, visible] of shown) ((object.material = material), (object.visible = visible));
  const colours = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(colour, 0, 0, W, H, colours);
  for (const m of plain.values()) m.dispose();
  depth.depthTexture.dispose();
  for (const thing of [depth, read, colour, pack]) thing.dispose();

  const place = (i, j) => {
    const o = (j * W + i) * 4,
      d = depths[o] / 255 + depths[o + 1] / 65025 + depths[o + 2] / 16581375;
    return d > 0.9999 ? null : new Vector3((i + 0.5) / W, (j + 0.5) / H, d).applyMatrix4(back);
  };
  const size = ((camera.right - camera.left) / W) * ((camera.top - camera.bottom) / H);
  const patches = [];
  for (let j = 1; j < H - 1; j++)
    for (let i = 1; i < W - 1; i++) {
      const at = place(i, j);
      if (!at) continue;
      // the nearer neighbour on each axis, so an edge does not tilt the patch
      const pick = (a, b) => (!a ? b : !b ? a : a.distanceToSquared(at) < b.distanceToSquared(at) ? a : b);
      const l = place(i - 1, j), r = place(i + 1, j), d = place(i, j - 1), u = place(i, j + 1);
      const across = pick(l, r), along = pick(d, u);
      if (!across || !along) continue;
      const dx = across === l ? at.clone().sub(l) : r.clone().sub(at),
        dy = along === d ? at.clone().sub(d) : u.clone().sub(at);
      const way = dx.cross(dy).normalize();
      if (way.dot(sun) < 0) way.negate();
      const o = (j * W + i) * 4;
      patches.push({ at, way, colour: [colours[o] / 255, colours[o + 1] / 255, colours[o + 2] / 255], size });
    }
  return patches;
}

// The map's own lamps as patches of the same kind: what shines by itself, cut up and gathered into
// pieces of about `piece` metres that face one way. `shines(material)`: its light [r, g, b], or null.
export function lampPatches(root, shines, piece = 2) {
  const found = new Map(),
    a = new Vector3(), b = new Vector3(), c = new Vector3(), way = new Vector3();
  const add = (p, q, r, light, name) => {
    const pq = p.distanceTo(q), qr = q.distanceTo(r), rp = r.distanceTo(p),
      most = Math.max(pq, qr, rp);
    if (most > piece) {
      const [s, t, u] = most === pq ? [p, q, r] : most === qr ? [q, r, p] : [r, p, q],
        half = s.clone().add(t).multiplyScalar(0.5);
      add(s, half, u, light, name);
      add(half, t, u, light, name);
      return;
    }
    way.copy(q).sub(p).cross(new Vector3().copy(r).sub(p));
    const size = way.length() / 2;
    if (size < 1e-5) return;
    way.normalize();
    const at = new Vector3().add(p).add(q).add(r).divideScalar(3),
      key = [name, ...at.toArray().map((v) => Math.floor(v / piece)), ...way.toArray().map(Math.round)].join();
    const one = found.get(key) || { at: new Vector3(), way: new Vector3(), colour: light, size: 0 };
    one.at.addScaledVector(at, size);
    one.way.addScaledVector(way, size);
    one.size += size;
    found.set(key, one);
  };
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh) return;
    const materials = [mesh.material].flat(),
      { index, groups, attributes: { position } } = mesh.geometry,
      count = index?.count ?? position.count,
      corner = (i, to) => to.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (const { start, count: n, materialIndex } of groups.length ? groups : [{ start: 0, count, materialIndex: 0 }]) {
      const material = materials[materialIndex || 0],
        light = material && shines(material, mesh);
      if (!light) continue;
      for (let i = start; i + 2 < Math.min(count, start + n); i += 3) add(corner(i, a).clone(), corner(i + 1, b).clone(), corner(i + 2, c).clone(), light, material.name);
    }
  });
  return [...found.values()].filter((one) => one.way.lengthSq() > 1e-12).map((one) => ({ ...one, at: one.at.divideScalar(one.size), way: one.way.normalize() }));
}

// The map as blocks of air, each as thick as the surfaces in it would fill its face. Answers how much
// of a light at one place comes through to another (0..1): walls and floors stop it, a railing hardly
// does. Coarse, and quick enough to be asked millions of times.
export function thickAir(geometry, { minX, maxX, minY, maxY, minZ, maxZ }, block = 0.65) {
  const nx = Math.ceil((maxX - minX) / block),
    ny = Math.ceil((maxY - minY) / block),
    nz = Math.ceil((maxZ - minZ) / block),
    thick = new Float32Array(nx * ny * nz),
    face = block * block,
    position = geometry.attributes.position.array,
    index = geometry.index.array;
  // each triangle by a net of points closer than a block, sharing out its area
  const close = block * 0.55;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3,
      ax = position[a], ay = position[a + 1], az = position[a + 2],
      ux = position[b] - ax, uy = position[b + 1] - ay, uz = position[b + 2] - az,
      vx = position[c] - ax, vy = position[c + 1] - ay, vz = position[c + 2] - az;
    if (ay + Math.max(0, uy, vy) < minY || ay + Math.min(0, uy, vy) > maxY) continue;
    const size = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (size < 0.004) continue; // too small to stop anything
    const m = Math.ceil(Math.sqrt(ux * ux + uy * uy + uz * uz) / close),
      n = Math.ceil(Math.sqrt(vx * vx + vy * vy + vz * vz) / close),
      part = (2 * size) / (m * n * face);
    for (let p = 0; p < m; p++)
      for (let q = 0; q < n; q++) {
        let s = (p + 0.5) / m, r = (q + 0.5) / n;
        // a parallelogram's worth of points, folded back onto the triangle
        if (s + r > 1) ((s = 1 - s), (r = 1 - r));
        const i = ((ax + ux * s + vx * r - minX) / block) | 0,
          j = ((ay + uy * s + vy * r - minY) / block) | 0,
          k = ((az + uz * s + vz * r - minZ) / block) | 0;
        if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) thick[(j * nz + k) * nx + i] += part / 2;
      }
  }
  const step = block * 0.8;
  // the first and the last block's worth of the way is left out: a lamp is let into something, and what
  // is lit is a surface itself
  return (x, y, z, tx, ty, tz) => {
    const dx = tx - x, dy = ty - y, dz = tz - z,
      far = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let through = 1, last = -1;
    for (let d = block * 1.2; d < far - block * 0.9; d += step) {
      const s = d / far,
        i = ((x + dx * s - minX) / block) | 0,
        j = ((y + dy * s - minY) / block) | 0,
        k = ((z + dz * s - minZ) / block) | 0;
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
      const at = (j * nz + k) * nx + i;
      if (at === last) continue;
      last = at;
      const solid = thick[at];
      if (solid >= 0.85) return 0;
      through *= 1 - solid;
      if (through < 0.05) return 0;
    }
    return through;
  };
}

// `clear(from, to)`: how much of the light gets there past what stands in between (thickAir); without
// it all of it does.
function scatter(patches, bounce, { nx, ny, nz, minX, minZ, sunColor, reach: most = BOUNCE_REACH, clear = null }) {
  const [cx, cy, cz] = CELL,
    reach2 = most ** 2;
  for (const { at, way, colour, size } of patches) {
    // light thrown back per square metre at a metre, straight ahead
    const power = colour.map((c, i) => (c * sunColor[i] * size) / Math.PI);
    const bright = power[0] * 0.2126 + power[1] * 0.7152 + power[2] * 0.0722;
    if (bright < 0.004) continue;
    // no farther than a lamp is worth following
    const reach = clear ? Math.min(most, Math.sqrt((bright * 0.0796) / SCARCELY)) : most;
    const i0 = Math.max(0, Math.floor((at.x - reach - minX) / cx)), i1 = Math.min(nx - 1, Math.floor((at.x + reach - minX) / cx)),
      j0 = Math.max(0, Math.ceil((at.y - reach - LOW) / cy)), j1 = Math.min(ny - 1, Math.floor((at.y + reach - LOW) / cy)),
      k0 = Math.max(0, Math.floor((at.z - reach - minZ) / cz)), k1 = Math.min(nz - 1, Math.floor((at.z + reach - minZ) / cz));
    for (let j = j0; j <= j1; j++) {
      const dy = LOW + j * cy - at.y;
      for (let k = k0; k <= k1; k++) {
        const dz = minZ + (k + 0.5) * cz - at.z;
        for (let i = i0; i <= i1; i++) {
          const dx = minX + (i + 0.5) * cx - at.x,
            d2 = dx * dx + dy * dy + dz * dz,
            ahead = dx * way.x + dy * way.y + dz * way.z;
          if (ahead <= 0 || d2 > reach2) continue;
          const d = Math.sqrt(d2),
            fade = clear ? 1 - (d2 / reach2) ** 2 : 1 - d2 / reach2;
          let f = (ahead / d / (d2 + size)) * fade * fade * 0.0795775; // over 4 pi
          const c = ((j * nz + k) * nx + i) * 4;
          if (clear) {
            if (bright * f < SCARCELY) continue;
            f *= clear(at.x, at.y, at.z, at.x + dx, at.y + dy, at.z + dz);
            if (!f) continue;
          }
          bounce[c] += power[0] * f;
          bounce[c + 1] += power[1] * f;
          bounce[c + 2] += power[2] * f;
          bounce[c + 3] -= (3 * bright * f * dy) / d; // toward the patch
        }
      }
    }
  }
}

// GLSL: what the grid says about a surface. `slSkyReach` answers with the share of the sky's soft light
// (x), the share of its mirror image (y) and the light thrown back from around (`thrown`, an irradiance).
export const SKY_TUNE = [DARKEST, 1.3, 0.8, OUTDOORS];
// Unlit rooms (`slUnlit`, set by map-light.js setUnlit: boxes, each turned about the upright axis) are
// as dark as the grid says and no less: no floor under the light, no sky in what shines, none of the
// sunlit walls' light, which knows nothing of the walls between. The grid is coarser than a wall is
// thick, so in there it is asked at a place well clear of the walls (`ask`), not right beside them.
export const UNLIT_ROOMS = 9; // room for this many boxes
export const SKY_REACH_GLSL = `
uniform mediump sampler3D slSky;
uniform vec4 slSkyLo; // w: is there one
uniform vec4 slSkySize; // w: layers
uniform vec4 slSkyTune; // darkest corner, bounce, how much the mirror obeys, how much sky outdoors
uniform vec4 slUnlitFrame[ ${UNLIT_ROOMS} ], slUnlitPlan[ ${UNLIT_ROOMS} ];
uniform vec3 slUnlitRise[ ${UNLIT_ROOMS} ]; // from, to, metres over which the far end opens to the day
uniform vec4 slUnlitLo, slUnlitHi; // around all of them; Lo.w: what the darkest corner keeps in there
float slUnlit( vec3 p, inout vec3 ask ) {
	if ( any( lessThan( p, slUnlitLo.xyz ) ) || any( greaterThan( p, slUnlitHi.xyz ) ) ) return 0.0;
	float dark = 0.0;
	vec3 inside = ask;
	for ( int i = 0; i < ${UNLIT_ROOMS}; i ++ ) {
		vec4 f = slUnlitFrame[ i ], b = slUnlitPlan[ i ];
		vec2 d = p.xz - f.xy, q = vec2( dot( d, f.zw ), d.y * f.z - d.x * f.w );
		vec3 r = slUnlitRise[ i ];
		float edge = min( min( min( q.x - b.x, q.y - b.z ), b.w - q.y ), min( p.y - r.x, r.y - p.y ) );
		float it = smoothstep( 0.0, 0.25, edge ) * smoothstep( 0.0, r.z, b.y - q.x );
		if ( it <= dark ) continue;
		dark = it;
		d = ask.xz - f.xy;
		q = vec2( dot( d, f.zw ), d.y * f.z - d.x * f.w );
		q = vec2( min( q.x, b.y - 2.2 ), clamp( q.y, min( b.z + 2.2, 0.0 ), max( b.w - 2.2, 0.0 ) ) );
		inside = vec3( f.xy + q.x * f.zw + q.y * vec2( - f.w, f.z ), clamp( ask.y, r.x + 1.2, max( r.x + 1.2, r.y - 1.9 ) ) ).xzy;
	}
	if ( dark > 0.0 ) ask = mix( ask, inside, dark );
	return dark;
}
uniform vec3 slSkyDusk; // how much the listed rooms go by the sky that truly reaches them, what is left underground, lamps
vec2 slSkyReach( vec3 view, vec3 facing, vec3 bent, vec3 eye, out vec3 thrown ) {
	thrown = vec3( 0.0 );
	vec2 was = vec2( 1.0 );
	if ( slSkyLo.w < 0.5 ) return was;
	vec3 p = cameraPosition - ( vec4( view, 0.0 ) * viewMatrix ).xyz;
	vec3 flat_ = ( vec4( facing, 0.0 ) * viewMatrix ).xyz, n = ( vec4( bent, 0.0 ) * viewMatrix ).xyz;
	vec3 ask = p + flat_ * 1.55;
	float unlit = slUnlit( p, ask );
	vec3 at = ( ask - slSkyLo.xyz ) / slSkySize.xyz;
	#ifndef SL_OWN_LIGHT
	was = vec2( mix( slSkyDusk.y, 1.0, smoothstep( - 1.6, - 0.4, p.y ) ) );
	#endif
	// outside the grid, and down in the bunker, the light is as it was
	vec3 rim = min( at, 1.0 - at );
	float here = smoothstep( 0.0, 0.02, min( rim.x, rim.z ) ) * smoothstep( - 1.6, - 0.4, p.y );
	if ( here <= 0.0 ) return was;
	float half_ = 0.5 / slSkySize.w, h = clamp( at.y, half_, 1.0 - half_ );
	vec4 s = texture( slSky, vec3( at.x, at.z, h / 4.0 ) );
	if ( slSkyDusk.x > 0.0 ) s = mix( s, texture( slSky, vec3( at.x, at.z, ( h + 2.0 ) / 4.0 ) ), slSkyDusk.x );
	vec3 way = ( s.yzw - 0.5 ) * 1.5;
	// against an open sky, both with a little light from the ground: it is dark where the sky does not reach it
	float down = 0.5 - 0.5 * n.y, ground = 0.3 * down;
	float seen = max( s.x + 0.6667 * dot( way, n ), 0.0 ) + ground * min( s.x * 2.0, 1.0 );
	float share = min( seen / ( 1.0 - down + ground ), 1.15 );
	vec3 r = ( vec4( reflect( - eye, bent ), 0.0 ) * viewMatrix ).xyz;
	float mirror = clamp( ( s.x + dot( way, r ) ) / ( ( 0.5 + 0.75 * max( r.y, 0.0 ) ) * ${AS_IT_WAS.toFixed(4)} ), 0.0, 1.0 );
	vec4 b = texture( slSky, vec3( at.x, at.z, ( h + 1.0 ) / 4.0 ) );
	thrown = b.rgb * b.rgb * ${(BOUNCE_FULL * Math.PI).toFixed(4)} * max( 1.0 + 4.0 * ( b.a - 0.5 ) * n.y, 0.0 ) * slSkyTune.y * here;
	thrown *= 1.0 - unlit;
	if ( slSkyDusk.z > 0.0 ) {
		b = texture( slSky, vec3( at.x, at.z, ( h + 3.0 ) / 4.0 ) );
		thrown += b.rgb * b.rgb * ${(BOUNCE_FULL * Math.PI).toFixed(4)} * max( 1.0 + 4.0 * ( b.a - 0.5 ) * n.y, 0.0 ) * slSkyDusk.z * here;
	}
	return mix( was, vec2( mix( mix( slSkyTune.x, slUnlitLo.w, unlit ), 1.0, share ) * slSkyTune.w, mix( 1.0, mirror, mix( slSkyTune.z, 1.0, unlit ) ) ), here );
}
`;
