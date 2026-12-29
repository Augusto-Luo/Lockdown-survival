// Procedural garrison meshes and third-person weapons. Squad bodies come
// exclusively from squad-models.js and use the same skeleton as the robots.
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import { MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Sphere, Vector3 } from "../vendor/three-r180.js";
import { underMapLight } from "../render/map-light.js";
import { TEAM_COLORS, SQUAD_ROLES } from "./bodies/operator-palette.js";
import { ROBOT_SPECS, buildRobot } from "./bodies/robot-body.js";
import { BOUNTY } from "../match/bounty-config.js";
import { SURFACE, ShapeBuilder, paintSurface } from "./bodies/shape-builder.js";

export { BONE_NAMES, FOREARM, REST, SHIN, THIGH, UPPER_ARM } from "./bodies/rig.js";
export { ShapeBuilder };

export const HUNTER_STYLES = Object.freeze(Object.fromEntries(SQUAD_ROLES.map(id => [id, id])));

export const OPERATOR_STYLES = Object.freeze({
  ...Object.fromEntries(Object.keys(ROBOT_SPECS).map(id => [id, { family: "robot" }])),
  ...Object.fromEntries(["warden", "ghost", "quartermaster", ...SQUAD_ROLES].map(id => [id, { family: "operator" }])),
});

// Team colours by team id. A match may register its own with setTeamColor;
// any call that takes a team also takes a plain 0xRRGGBB number.
// alpha and hounds are the two squads of a match (the lobby reads the same values, see
// ui/squad-colours.js); bravo is the showcase's second colour.
export { TEAM_COLORS };

export function setTeamColor(teamId, hex) {
  TEAM_COLORS[teamId] = hex;
}

// Team id or colour -> colour; null when the team is unknown or not given.
export function teamColor(team) {
  if (typeof team === "number") return team;
  return team != null && TEAM_COLORS[team] !== undefined ? TEAM_COLORS[team] : null;
}

const bodyCache = new Map();

// A grade's body, built once and cached. `lamp` is a Mini-Boss's colour (BOUNTY.elites.titles): all
// of the body's lamps and trim take it.
export function buildRobotGeometry(id, lamp = null) {
  const spec = ROBOT_SPECS[id];
  if (!spec) throw new Error(`Unknown robot grade: ${id}`);
  const key = lamp === null ? id : `${id}:${lamp}`;
  if (!bodyCache.has(key)) {
    const builder = new ShapeBuilder(true);
    buildRobot(builder, lamp === null ? spec : { ...spec, palette: { ...spec.palette, light: lamp, trim: lamp } });
    const geometry = builder.build();
    geometry.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9);
    geometry.userData.style = id;
    bodyCache.set(key, geometry);
  }
  return bodyCache.get(key);
}

// Third-person weapon silhouettes in view-model space: grip at the origin,
// muzzle down -Z. Anchors mirror the keys the grip solver reads from real assets.
const RIFLE_SPECS = Object.freeze({
  m77: { length: 0.98, body: 0.34, guard: 0.26, barrel: 0.2, barrelR: 0.011, stock: 0.17, mag: 0.15, pump: 0 },
  bully: { length: 0.62, body: 0.26, guard: 0.12, barrel: 0.09, barrelR: 0.013, stock: 0.1, mag: 0.19, pump: 0 },
  wstr: { length: 0.92, body: 0.3, guard: 0.22, barrel: 0.24, barrelR: 0.019, stock: 0.16, mag: 0, pump: 1 },
  magnum: { length: 0.45, body: 0.2, guard: 0.07, barrel: 0.1, barrelR: 0.016, stock: 0, mag: 0, pump: 0 },
});
const rifleCache = new Map();

export function buildRifleGeometry(weaponId = "m77") {
  const id = RIFLE_SPECS[weaponId] ? weaponId : "m77";
  if (rifleCache.has(id)) return rifleCache.get(id);
  const spec = RIFLE_SPECS[id];
  const b = new ShapeBuilder(false);
  const metal = 0x414b53, dark = 0x1a2026, grip = spec.pump ? 0x805133 : 0x2c353d;
  paintSurface(SURFACE.gunmetal, metal);
  paintSurface(SURFACE.polymer, dark, 0x2c353d);
  paintSurface(SURFACE.leather, 0x805133); // the oiled wood of the break-action's furniture
  const y = 0.085;
  const bodyFront = -spec.body * 0.62;
  const guardFront = bodyFront - spec.guard;
  const muzzleZ = guardFront - spec.barrel;
  b.box(0, y, bodyFront / 2 + spec.body * 0.19, 0.05, 0.085, spec.body, 0, metal);
  b.box(0, y - 0.005, bodyFront - spec.guard / 2, 0.044, 0.06, spec.guard, 0, dark);
  b.prism([0, y + 0.005, guardFront], [0, y + 0.005, muzzleZ], spec.barrelR, spec.barrelR, 5, 0, metal);
  if (spec.stock) b.box(0, y - 0.012, spec.body * 0.38 + spec.stock / 2, 0.036, 0.075, spec.stock, 0, grip, 0, [1, 0.8]);
  b.box(0, -0.04, 0.012, 0.034, 0.11, 0.045, 0, dark);
  b.box(0, y + 0.058, -0.039, 0.037, 0.035, 0.087, 0, dark);
  b.box(0, y + 0.058, -0.072, 0.04, 0.022, 0.012, 0, 0xb4ff33, 0.65);
  b.prism([0, y + 0.005, muzzleZ + 0.06], [0, y + 0.005, muzzleZ - 0.018], 0.024, 0.023, 5, 0, dark);
  if (spec.mag) b.box(0, y - 0.04 - spec.mag / 2, bodyFront + 0.07, 0.03, spec.mag, 0.058, 0, dark);
  if (spec.pump) b.box(0, y - 0.04, bodyFront - spec.guard * 0.55, 0.052, 0.045, spec.guard * 0.6, 0, grip);
  const geometry = b.build();
  geometry.userData.anchors = {
    muzzle: [0, y + 0.005, muzzleZ - 0.02],
    fore: [0, y - 0.03, bodyFront - spec.guard * 0.55],
    mag: [0, y - 0.1, bodyFront + 0.07],
    bolt: [0.03, y + 0.02, bodyFront / 2 + 0.06],
  };
  rifleCache.set(id, geometry);
  return geometry;
}

// What a hand carries from the belt to the gun: the gun's own magazine, two shells, or a loader.
// Centred on itself, in the weapon's frame (muzzle down -Z).
const magazineCache = new Map();
export function buildMagazineGeometry(weaponId) {
  const id = weaponId === "wstr" || weaponId === "revolver" || weaponId === "magnum" ? weaponId : "mag";
  if (magazineCache.has(id)) return magazineCache.get(id);
  const b = new ShapeBuilder(false);
  const dark = 0x1a2026, brass = 0xb98a3e;
  paintSurface(SURFACE.polymer, dark);
  paintSurface(SURFACE.gunmetal, brass);
  if (id === "wstr") for (const x of [-0.014, 0.014]) b.prism([x, 0, 0.035], [x, 0, -0.035], 0.012, 0.012, 6, 0, brass);
  else if (id === "revolver") b.prism([0, 0, 0.022], [0, 0, -0.022], 0.03, 0.03, 8, 0, brass);
  else b.box(0, 0, 0, 0.03, id === "magnum" ? 0.1 : 0.16, 0.056, 0, dark);
  const geometry = b.build();
  magazineCache.set(id, geometry);
  return geometry;
}

const BODY_FILL = 0.2; // share of the surface colour a body shows with no light on it

function injectGlow(shader, renderer) {
  underMapLight(shader, renderer);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float glow;\nattribute vec2 surface;\nvarying float vGlow;\nvarying vec2 vSurface;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;\nvSurface = surface;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vGlow;\nvarying vec2 vSurface;")
    // What each part is made of, from the geometry (shape-builder.js SURFACE): the map's surfaces
    // carry their roughness and metalness per vertex too, so cloth, plate and bare metal take the
    // same light differently on a body as they do on a wall. A geometry without the attribute
    // reads zero and keeps the material's own values.
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nif (vSurface.x > 0.) roughnessFactor = vSurface.x;")
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nif (vSurface.x > 0.) metalnessFactor = vSurface.y;")
    // Besides the lit marks, every body keeps a little of its own colour, a touch more on faces
    // that look up: against the sun or in a bunker it would otherwise go to a black cut-out and
    // the class and grade details would not read.
    .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (vGlow + ${BODY_FILL.toFixed(2)} * (0.65 + 0.35 * normal.y));`);
}

const materials = new Map();

// The one look of every body, third-person weapon and first-person arm, as one material per use:
// "skin" for the skinned bodies, "rigid" for the weapons they carry, "view" for the first-person
// arms. They are the same material in everything but name. three.js keeps one program per
// material and looks it up again whenever the next object drawn with it differs in skinning or
// in the lights that reach it (the view model is lit by none), so one shared instance had its
// program swapped some twenty times a frame.
export function operatorMaterial(use = "skin") {
  let material = materials.get(use);
  if (material) return material;
  material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18, flatShading: false });
  material.name = use === "skin" ? "operator-flat" : `operator-flat-${use}`;
  material.onBeforeCompile = injectGlow;
  material.customProgramCacheKey = () => `operator-flat-glow-surface-${BODY_FILL}`;
  materials.set(use, material);
  return material;
}

let skinDepth = null;

// The depth material the skinned bodies cast their shadow with. Without one they share the
// renderer's own with every rigid caster, and its program is swapped at each change from one kind
// to the other in the shadow pass. Same settings as the renderer's.
export function operatorDepthMaterial() {
  return (skinDepth ||= new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
}

export function prewarmRobots() {
  for (const id of Object.keys(ROBOT_SPECS)) buildRobotGeometry(id);
  for (const grade of ["elite", "guard"]) for (const { colour } of BOUNTY.elites.titles) buildRobotGeometry(grade, colour);
}
