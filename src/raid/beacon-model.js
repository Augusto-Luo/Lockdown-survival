// The beacon a squad leaves by: a tripod as tall as a door, 2.2 m to the tips of its crown. Three legs
// in painted shells on brushed tubes, a power cell hung between them, a hub with a panel to work it on
// each side, and a lamp in a cage on top. It is one mesh and one draw call: what a part is made of rides
// on its vertices (drop-models.js' Kit), and the shader does the rest: paint chipped down to the metal
// along the edges, tubes brushed along their length, dust that has settled on it and climbed up its
// feet, a ribbed lens, and the light that runs up the legs into the lamp while it counts down.
import { Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from "../vendor/three-r180.js";
import { underMapLight } from "../render/map-light.js";
import { cut, Kit } from "./drop-models.js";

/** Metres: how tall it stands, how high the panels are worked at, how far out its feet are. */
export const BEACON = { height: 2.2, hand: 1.42, feet: 0.92 };

// What a part is made of, the last number of its `finish`: 1 moulded polymer and 2 cloth are the Kit's own.
const POLYMER = 1, PAINTED = 3, BRUSHED = 4, LENS = 5;
const ink = (color, rough, metal, grain = 0, light = 0) => ({ color, rough, metal, grain, light });
const INK = {
  bone: ink(0xd8d3c3, 0.5, 0.04, PAINTED), acid: ink(0xc3df1c, 0.46, 0.04, PAINTED), graphite: ink(0x2a2f33, 0.52, 0.2, PAINTED),
  orange: ink(0xe2601e, 0.5, 0.04, PAINTED), tube: ink(0xb2b8ba, 0.33, 0.92, BRUSHED), steel: ink(0x6d7476, 0.42, 0.8, BRUSHED),
  rubber: ink(0x191d1e, 0.92, 0, POLYMER), black: ink(0x0b0e10, 0.62, 0.05), glass: ink(0x0a1012, 0.1, 0.1),
  seam: ink(0x0e1314, 0.3, 0, 0, 1), sign: ink(0x0e1314, 0.3, 0, 0, 0.55), lens: ink(0x0c1415, 0.07, 0, LENS, 1),
};
const TURN = (Math.PI * 2) / 3, QUARTER = Math.PI / 2;

// A kit that remembers which faces are cut edges: that is where the paint goes first.
class WornKit extends Kit {
  edge = [];
  add(geometry, ...rest) {
    const shade = geometry.userData.shade, count = geometry.attributes.position.count;
    for (let i = 0; i < count; i++) this.edge.push(shade?.[i] > 1 ? 1 : 0);
    return super.add(geometry, ...rest);
  }
  build() {
    const geometry = super.build();
    geometry.setAttribute("edge", new Float32BufferAttribute(this.edge, 1));
    return geometry;
  }
}

const HINGE = [0.18, 1.46], FOOT = [BEACON.feet, 0.07]; // [out, up]
const LEAN = Math.atan2(FOOT[0] - HINGE[0], HINGE[1] - FOOT[1]), LEG = Math.hypot(FOOT[0] - HINGE[0], HINGE[1] - FOOT[1]);

// One leg in its own upright plane: x out from the middle, y up.
function leg(kit, index) {
  const { bone, graphite, orange, tube, steel, rubber, black, seam, acid } = INK;
  kit.at(HINGE[0], HINGE[1], 0, [0, 0, LEAN], () => { // from here -y runs down the leg
    // the hinge: a pin through two cheeks
    kit.rod(steel, 0.034, 0.17, 0, 0, 0, { seg: 14, r: [QUARTER, 0, 0], b: 0.005 });
    for (const s of [-1, 1]) {
      kit.slab(graphite, [[-0.05, 0.045], [0.03, 0.05], [0.058, 0.01], [0.046, -0.15], [-0.036, -0.15], [-0.058, -0.02]], 0.018, 0, 0, s * 0.063, { b: 0.004 });
      kit.rod(tube, 0.014, 0.008, 0, 0, s * 0.088, { seg: 6, r: [QUARTER, 0, 0], facets: true });
    }
    // the shell, open along both sides over the tube that slides in it
    const shell = [[-0.034, -0.07], [0.036, -0.07], [0.062, -0.17], [0.056, -0.72], [0.034, -0.8], [-0.03, -0.8], [-0.046, -0.72], [-0.048, -0.17]];
    const slot = [[-0.014, -0.3], [0.014, -0.28], [0.014, -0.66], [-0.014, -0.68]];
    kit.slab(bone, shell, 0.092, 0, 0, 0, { b: 0.006, holes: [slot] });
    kit.box(black, 0.03, 0.42, 0.05, 0, -0.48, 0, { b: 0 });
    // light let into its outer face, a black bed under it
    kit.box(black, 0.012, 0.5, 0.034, 0.055, -0.445, 0, { b: 0.003, r: [0, 0, 0.011] });
    kit.box(seam, 0.008, 0.46, 0.014, 0.0605, -0.445, 0, { b: 0.002, r: [0, 0, 0.011] });
    // a block of colour with its number: one bar, two bars, three
    for (const s of [-1, 1]) {
      kit.box(orange, 0.064, 0.07, 0.003, 0.004, -0.205, s * 0.0465, { b: 0.001 });
      for (let i = 0; i <= index; i++) kit.box(black, 0.044, 0.008, 0.002, 0.004, -0.187 - i * 0.017, s * 0.0484, { b: 0 });
    }
    // clamp, its lever, and the tubes below it
    kit.box(graphite, 0.104, 0.075, 0.118, 0.002, -0.83, 0, { b: 0.012 });
    kit.box(acid, 0.02, 0.1, 0.03, 0.064, -0.85, 0, { b: 0.005, r: [0, 0, 0.16] });
    for (const s of [-1, 1]) kit.rod(tube, 0.012, 0.01, 0.002, -0.83, s * 0.061, { seg: 6, r: [QUARTER, 0, 0], facets: true });
    kit.rod(tube, 0.03, 0.42, 0, -1.06, 0, { seg: 16, b: 0.003 });
    for (let i = 0; i < 3; i++) kit.rod(i === 1 ? black : acid, 0.0312, 0.026, 0, -1.05 - i * 0.03, 0, { seg: 16, b: 0.001 });
    kit.rod(graphite, 0.04, 0.05, 0, -1.26, 0, { seg: 8, facets: true, b: 0.006 });
    kit.rod(tube, 0.021, LEG - 1.27, 0, -(LEG + 1.27) / 2, 0, { seg: 14, b: 0.002 });
  });
  // the foot: a ball on a pad with teeth, flat on the ground
  kit.at(FOOT[0], 0, 0, [0, 0, 0], () => {
    kit.turn(rubber, [[0.128, 0], [0.134, 0.012], [0.126, 0.026], [0.09, 0.034]], 0, 0, 0, { seg: 8, facets: true });
    kit.turn(graphite, [[0.098, 0.03], [0.094, 0.042], [0.05, 0.052], [0.04, 0.066], [0, 0.066]], 0, 0, 0, { seg: 8, facets: true });
    kit.turn(steel, [[0.018, 0.05], [0.034, 0.066], [0.036, 0.08], [0.026, 0.1], [0, 0.106]], 0, 0, 0, { seg: 12 });
    for (const s of [-1, 1]) kit.rod(steel, 0.011, 0.03, 0.03, 0.045, s * 0.07, { seg: 6, facets: true });
  });
  // the strut that keeps it from sliding out, with its fork on the leg, and the cable down to the cell
  const at = (HINGE[1] - 0.68) / (HINGE[1] - FOOT[1]), out = HINGE[0] + (FOOT[0] - HINGE[0]) * at;
  kit.pipe(steel, [[0.07, 0.6, 0], [out / 2, 0.64, 0], [out - 0.03, 0.68, 0]], 0.0125, { seg: 2, sides: 8 });
  kit.box(graphite, 0.06, 0.05, 0.05, out - 0.035, 0.68, 0, { b: 0.008, r: [0, 0, LEAN] });
  kit.pipe(rubber, [[0.13, 1.37, 0.06], [0.2, 1.2, 0.085], [0.24, 0.98, 0.07], [0.2, 0.74, 0.05], [0.09, 0.56, 0.03]], 0.009, { seg: 18, sides: 6 });
}

// One side of the hub, between two legs: the panel it is worked on. x runs across, z out of it.
function panel(kit, away) {
  const { graphite, black, glass, seam, sign, tube, orange, steel } = INK;
  kit.at(0, BEACON.hand, away, [-0.2, 0, 0], () => {
    kit.box(graphite, 0.21, 0.19, 0.04, 0, 0, 0.012, { b: 0.012 });
    kit.box(black, 0.17, 0.15, 0.006, 0, 0, 0.033, { b: 0.002 });
    kit.box(glass, 0.092, 0.058, 0.006, -0.03, 0.034, 0.036, { b: 0.002 }); // a display: a level and three bars
    kit.box(sign, 0.07, 0.006, 0.002, -0.03, 0.05, 0.04, { b: 0 });
    for (let i = 0; i < 4; i++) kit.box(sign, 0.011, 0.008 + i * 0.006, 0.002, -0.058 + i * 0.018, 0.018 + i * 0.003, 0.04, { b: 0 });
    // the key in its guard
    kit.turn(steel, [[0.03, 0], [0.03, 0.012], [0.024, 0.015], [0.022, 0.006], [0, 0.006]], 0.051, 0.034, 0.034, { seg: 18, r: [QUARTER, 0, 0] });
    kit.rod(seam, 0.018, 0.01, 0.051, 0.034, 0.044, { seg: 16, r: [QUARTER, 0, 0], b: 0.002 });
    for (let i = 0; i < 3; i++) kit.box(i ? black : orange, 0.028, 0.016, 0.01, -0.05 + i * 0.04, -0.038, 0.038, { b: 0.003 });
    for (const x of [-0.092, 0.092]) for (const y of [-0.082, 0.082]) kit.rod(tube, 0.006, 0.006, x, y, 0.033, { seg: 6, r: [QUARTER, 0, 0], facets: true });
  });
}

function build() {
  const kit = new WornKit(), { bone, acid, graphite, tube, steel, rubber, black, seam, lens } = INK;
  for (let i = 0; i < 3; i++) kit.at(0, 0, 0, [0, i * TURN, 0], () => leg(kit, i));
  // the mast, and the cell that hangs on it and keeps the whole thing down
  kit.rod(tube, 0.033, 0.92, 0, 0.94, 0, { seg: 16 });
  kit.rod(graphite, 0.082, 0.075, 0, 0.6, 0, { seg: 6, facets: true, b: 0.01 });
  kit.turn(graphite, [[0, 0.2], [0.07, 0.2], [0.105, 0.225], [0.105, 0.25], [0.122, 0.262]], 0, 0, 0, { seg: 12, facets: true });
  kit.turn(acid, [[0.122, 0.262], [0.128, 0.27], [0.128, 0.34], [0.118, 0.348]], 0, 0, 0, { seg: 12, facets: true });
  kit.rod(seam, 0.12, 0.018, 0, 0.357, 0, { seg: 12, facets: true, b: 0.002 });
  kit.turn(acid, [[0.118, 0.366], [0.128, 0.374], [0.128, 0.47], [0.1, 0.505]], 0, 0, 0, { seg: 12, facets: true });
  kit.turn(graphite, [[0.1, 0.505], [0.074, 0.52], [0.074, 0.55], [0.034, 0.565]], 0, 0, 0, { seg: 12, facets: true });
  for (let i = 0; i < 3; i++) kit.at(0, 0, 0, [0, i * TURN + TURN / 2, 0], () => kit.box(black, 0.014, 0.23, 0.05, 0.126, 0.368, 0, { b: 0.004 }));
  kit.pipe(rubber, Array.from({ length: 57 }, (_, i) => { // the coiled lead up the mast
    const a = i * 0.9, r = i < 3 || i > 53 ? 0.04 : 0.058;
    return [Math.cos(a) * r, 0.68 + i * 0.0105, Math.sin(a) * r];
  }), 0.0085, { seg: 170, sides: 5, tension: 0.5 });
  // the hub: a triangle with its corners cut off where the legs go in
  const triangle = (out, half) => [0, 1, 2].flatMap((i) => [-half, half].map((side) => {
    const a = i * TURN;
    return [Math.cos(a) * out - Math.sin(a) * side, Math.sin(a) * out + Math.cos(a) * side];
  }));
  const flat = [-QUARTER, 0, 0];
  kit.slab(graphite, triangle(0.175, 0.052), 0.21, 0, 1.46, 0, { b: 0.012, r: flat });
  kit.slab(steel, triangle(0.15, 0.05), 0.03, 0, 1.345, 0, { b: 0.006, r: flat });
  kit.slab(bone, triangle(0.215, 0.068), 0.034, 0, 1.585, 0, { b: 0.008, r: flat });
  for (let i = 0; i < 3; i++) kit.at(0, 0, 0, [0, i * TURN + TURN / 2 + QUARTER, 0], () => panel(kit, 0.128));
  // the lamp: a neck, the lens between two flanges, three bars and a hoop round it
  kit.turn(graphite, [[0.125, 1.602], [0.125, 1.624], [0.078, 1.65], [0.078, 1.69], [0.12, 1.715], [0.132, 1.722], [0.132, 1.744], [0.1, 1.75]], 0, 0, 0, { seg: 12, facets: true });
  kit.turn(lens, [[0.088, 1.746], [0.102, 1.765], [0.106, 1.88], [0.102, 1.995], [0.088, 2.014]], 0, 0, 0, { seg: 28 });
  kit.ring(tube, 0.13, 0.0065, 0, 1.88, 0, { r: [QUARTER, 0, 0], seg: 30, sides: 7 });
  for (let i = 0; i < 3; i++) kit.at(0, 0, 0, [0, i * TURN + TURN / 2, 0], () => {
    kit.slab(tube, [[0.124, 1.722], [0.14, 1.736], [0.146, 1.88], [0.14, 2.024], [0.124, 2.038], [0.127, 1.88]], 0.02, 0, 0, 0, { b: 0.003 });
  });
  kit.turn(graphite, [[0.1, 2.01], [0.134, 2.016], [0.134, 2.036]], 0, 0, 0, { seg: 12, facets: true });
  kit.turn(bone, [[0.134, 2.036], [0.138, 2.042], [0.132, 2.064], [0.09, 2.088], [0.062, 2.092], [0.056, 2.08], [0, 2.08]], 0, 0, 0, { seg: 12, facets: true });
  kit.rod(seam, 0.044, 0.016, 0, 2.088, 0, { seg: 16, b: 0.003 }); // where the light goes up
  for (let i = 0; i < 3; i++) kit.at(0, 0, 0, [0, i * TURN, 0], () => {
    kit.slab(acid, [[0.07, 2.075], [0.118, 2.055], [0.124, 2.12], [0.104, BEACON.height], [0.09, BEACON.height], [0.094, 2.12]], 0.03, 0, 0, 0, { b: 0.004 });
  });
  return kit.build();
}

// ------------------------------------------------------------------ paint

const SURFACE = `
uniform vec3 bcnLight; // its colour, as strong as it is now
uniform vec3 bcnFlow; // how far up the light on its way to the lamp is (m), whether any is, how strong the lamp
varying vec4 vFinish;
varying vec3 vSolid;
varying float vEdge;
float bcnHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float bcnNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bcnHash(i), bcnHash(i + vec3(1, 0, 0)), f.x), mix(bcnHash(i + vec3(0, 1, 0)), bcnHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(bcnHash(i + vec3(0, 0, 1)), bcnHash(i + vec3(1, 0, 1)), f.x), mix(bcnHash(i + vec3(0, 1, 1)), bcnHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// 1 while a pattern of \`scale\` to the metre is wider than a pixel or two, 0 once it is finer
float bcnFade(float scale) { vec3 w = fwidth(vSolid); return 1.0 - smoothstep(0.3, 0.9, max(w.x, max(w.y, w.z)) * scale); }
bool bcnIs(float kind) { return abs(vFinish.w - kind) < 0.5; }`;

// Colour, roughness and metal of the spot, before it is lit.
const WEAR = `
float bcnRough = vFinish.x, bcnMetal = vFinish.y, bcnStreak = 0.0;
float bcnBroad = bcnNoise(vSolid * 7.0);
if (bcnIs(3.0)) {
  float fine = bcnFade(60.0), scale = bcnFade(240.0);
  // chipped along its cut edges, here and there on its faces, and scratched where it is carried
  float spots = bcnNoise(vSolid * 46.0) * 0.7 + bcnNoise(vSolid * 118.0) * 0.3;
  float worn = spots + vEdge * 0.26 + (bcnBroad - 0.5) * 0.22 + smoothstep(0.75, 0.1, vSolid.y) * 0.05;
  float scratch = smoothstep(0.8, 0.86, bcnNoise(vec3(vSolid.x * 210.0 + vSolid.y * 60.0, vSolid.y * 9.0, vSolid.z * 210.0))) * scale;
  float primer = smoothstep(0.7, 0.735, worn) * fine, bare = max(smoothstep(0.745, 0.775, worn) * fine, scratch * 0.55);
  diffuseColor.rgb *= 0.86 + 0.2 * bcnBroad + 0.05 * (bcnHash(floor(vSolid * 700.0)) - 0.5) * bcnFade(700.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.052, 0.05), primer * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.37, 0.37), bare);
  bcnRough = mix(bcnRough + 0.1 * (bcnBroad - 0.5), 0.36, bare);
  bcnMetal = mix(bcnMetal, 0.9, bare);
} else if (bcnIs(4.0)) {
  // drawn along its length: long fine lines that spread the highlight across the tube
  bcnStreak = (bcnNoise(vec3(vSolid.x * 520.0, vSolid.y * 14.0, vSolid.z * 520.0)) - 0.5) * bcnFade(420.0);
  bcnRough += 0.16 * bcnStreak + 0.12 * (bcnBroad - 0.5);
  diffuseColor.rgb *= 0.9 + 0.16 * bcnBroad + 0.22 * bcnStreak;
} else if (bcnIs(1.0)) {
  diffuseColor.rgb *= 1.0 + 0.3 * (bcnHash(floor(vSolid * 800.0)) - 0.5) * bcnFade(800.0);
}
// dust: up from the ground, and on whatever faces the sky
float bcnUp = max(0.0, inverseTransformDirection(normalize(vNormal), viewMatrix).y);
float bcnDust = vFinish.z > 0.0 ? 0.0 : clamp((0.75 * smoothstep(0.42, 0.0, vSolid.y) + 0.4 * bcnUp * bcnUp) * (0.35 + 1.1 * bcnNoise(vSolid * 19.0)), 0.0, 0.8);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.168, 0.142), bcnDust);
bcnRough = mix(bcnRough, 0.95, bcnDust);
bcnMetal *= 1.0 - bcnDust;
float roughnessFactor = clamp(bcnRough, 0.05, 1.0);`;

const GLOW = `
#include <emissivemap_fragment>
if (vFinish.z > 0.0) {
  float behind = bcnFlow.x - vSolid.y;
  float wave = behind > 0.0 ? exp(-behind * 3.6) * smoothstep(0.0, 0.06, behind) : 0.0;
  float level = mix(1.0, 0.22 + 2.4 * wave, bcnFlow.y);
  if (bcnIs(5.0)) {
    // rings ground into the glass, bright where one looks through the middle of it, and a cold rim
    float facing = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
    float rib = 0.5 + 0.5 * cos(vSolid.y * 285.6), fine = bcnFade(90.0);
    diffuseColor.rgb *= 1.0 + 1.5 * rib * fine;
    level = bcnFlow.z * (0.35 + 2.1 * pow(facing, 3.0) + 0.3 * pow(1.0 - facing, 3.0)) * mix(0.8, 0.45 + 0.7 * rib, fine);
  }
  totalEmissiveRadiance += bcnLight * vFinish.z * level;
}`;

function paint(uniforms) {
  const material = new MeshStandardMaterial({ name: "beacon", vertexColors: true, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (shader, renderer) => {
    underMapLight(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 finish;\nattribute float edge;\nvarying vec4 vFinish;\nvarying vec3 vSolid;\nvarying float vEdge;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = finish;\nvSolid = position;\nvEdge = edge;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${SURFACE}`)
      .replace("#include <roughnessmap_fragment>", WEAR)
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = clamp(bcnMetal, 0.0, 1.0);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        if (bcnStreak != 0.0) normal = normalize(normal + bcnStreak * 0.3 * normalize(cross(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz + 1e-4)));`)
      .replace("#include <emissivemap_fragment>", GLOW);
  };
  material.customProgramCacheKey = () => "beacon";
  return material;
}

// ------------------------------------------------------------------

let shape = null; // one for every beacon of every match

/** { mesh, light(), dispose() }: standing on its own origin. dispose() leaves the shared geometry. */
export function createBeaconModel() {
  const uniforms = { bcnLight: { value: new Color(0) }, bcnFlow: { value: new Vector3() } };
  const material = paint(uniforms), mesh = new Mesh((shape ??= build()), material);
  mesh.name = "beacon";
  mesh.castShadow = mesh.receiveShadow = true;
  return {
    mesh,
    /**
     * colour; level: how strong its light is, 0 out; climb: 0..1 how far the light on its way up the legs
     * has got, or null when it stands still.
     */
    light(colour, level, climb = null) {
      uniforms.bcnLight.value.setHex(colour).multiplyScalar(level);
      uniforms.bcnFlow.value.set(climb === null ? 0 : climb * (BEACON.height + 0.05), climb === null ? 0 : 1, 1);
    },
    dispose() { material.dispose(); },
  };
}
