// Procedural bodies and third-person weapons.
//
// Every body is ONE rigid-skinned mesh: each vertex is bound to exactly one
// bone, and paint, team colour and glow are baked into vertex attributes, so
// all bodies share a single material and each costs one draw call. Two
// families are modelled on the same rig (bodies/rig.js):
//   - operators (bodies/operator-body.js): the human hunters, by class;
//   - garrison robots (bodies/robot-body.js): the security units, by grade.
//
// Operator coordinates: +X forward, +Y up, +Z anatomical right.
import { MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Sphere, Vector3 } from "../vendor/three-r180.js";
import { OPERATOR_SPECS, buildOperator } from "./bodies/operator-body.js";
import { ROBOT_SPECS, buildRobot } from "./bodies/robot-body.js";
import { ShapeBuilder, tintTeam } from "./bodies/shape-builder.js";

export { BONE_NAMES, FOREARM, REST, SHIN, THIGH, UPPER_ARM } from "./bodies/rig.js";
export { ShapeBuilder };

// Every look a body can take. `family` picks the builder; `accent` is the
// colour an operator's team marks take when no team is given (menu figures).
export const OPERATOR_STYLES = Object.freeze({
  ...Object.fromEntries(Object.entries(ROBOT_SPECS).map(([id, spec]) => [id, { family: "robot", accent: spec.palette.light, spec }])),
  ...Object.fromEntries(Object.entries(OPERATOR_SPECS).map(([id, spec]) => [id, { family: "operator", accent: spec.accent, spec }])),
});

// The look a hunter bot archetype (BOUNTY.archetypes) wears.
export const HUNTER_STYLES = Object.freeze({ vanguard: "vanguard", sentinel: "sentinel", vulture: "vulture" });

// Team colours by team id. A match may register its own with setTeamColor;
// any call that takes a team also takes a plain 0xRRGGBB number.
// alpha and hounds are the two squads of a match (the lobby reads the same values, see
// ui/squad-colours.js); bravo is the showcase's second colour.
export const TEAM_COLORS = { alpha: 0x00d1e0, hounds: 0xff6a1a, bravo: 0xff6a1a };

export function setTeamColor(teamId, hex) {
  TEAM_COLORS[teamId] = hex;
}

// Team id or colour -> colour; null when the team is unknown or not given.
export function teamColor(team) {
  if (typeof team === "number") return team;
  return team != null && TEAM_COLORS[team] !== undefined ? TEAM_COLORS[team] : null;
}

const bodyCache = new Map();

// Geometry for a style, built once and cached. Operators carry team marks
// (armbands, shoulder patches, helmet stripe, lit markers): `team` is a team id
// from TEAM_COLORS or a 0xRRGGBB colour and defaults to the style's accent.
// Variants of one style share every buffer except colour. Robots ignore it.
export function buildOperatorGeometry(styleId = "raider", team = null) {
  const id = OPERATOR_STYLES[styleId] ? styleId : "raider";
  const style = OPERATOR_STYLES[id];
  let base = bodyCache.get(id);
  if (!base) {
    const b = new ShapeBuilder(true);
    if (style.family === "robot") buildRobot(b, style.spec);
    else buildOperator(b, style.spec);
    base = b.build();
    // Fixed culling volume: covers every pose including a body lying on the ground.
    base.boundingSphere = new Sphere(new Vector3(0, 0.9, 0), 1.9);
    base.userData.style = id;
    bodyCache.set(id, base);
  }
  if (!base.userData.teamMask) return base;
  const hex = teamColor(team) ?? style.accent;
  const key = `${id}|${hex}`;
  let tinted = bodyCache.get(key);
  if (!tinted) {
    tinted = tintTeam(base, hex);
    bodyCache.set(key, tinted);
  }
  return tinted;
}

// Third-person weapon silhouettes in view-model space: grip at the origin,
// muzzle down -Z. Anchors mirror the keys the grip solver reads from real assets.
const RIFLE_SPECS = Object.freeze({
  m77: { length: 0.98, body: 0.34, guard: 0.26, barrel: 0.2, barrelR: 0.011, stock: 0.17, mag: 0.15, pump: 0 },
  bully: { length: 0.62, body: 0.26, guard: 0.12, barrel: 0.09, barrelR: 0.013, stock: 0.1, mag: 0.19, pump: 0 },
  wstr: { length: 0.92, body: 0.3, guard: 0.22, barrel: 0.24, barrelR: 0.019, stock: 0.16, mag: 0, pump: 1 },
});
const rifleCache = new Map();

export function buildRifleGeometry(weaponId = "m77") {
  const id = RIFLE_SPECS[weaponId] ? weaponId : "m77";
  if (rifleCache.has(id)) return rifleCache.get(id);
  const spec = RIFLE_SPECS[id];
  const b = new ShapeBuilder(false);
  const metal = 0x20262c, dark = 0x101316, accent = 0xb4ff33;
  const y = 0.085;
  const bodyFront = -spec.body * 0.62;
  const guardFront = bodyFront - spec.guard;
  const muzzleZ = guardFront - spec.barrel;
  b.box(0, y, bodyFront / 2 + spec.body * 0.19, 0.05, 0.085, spec.body, 0, metal);
  b.box(0, y - 0.005, bodyFront - spec.guard / 2, 0.044, 0.06, spec.guard, 0, dark);
  b.prism([0, y + 0.005, guardFront], [0, y + 0.005, muzzleZ], spec.barrelR, spec.barrelR, 5, 0, metal);
  b.box(0, y - 0.012, spec.body * 0.38 + spec.stock / 2, 0.036, 0.075, spec.stock, 0, dark, 0, [1, 0.8]);
  b.box(0, -0.04, 0.012, 0.034, 0.11, 0.045, 0, dark);
  b.box(0, y + 0.058, bodyFront / 2 + 0.03, 0.018, 0.026, spec.body * 0.5, 0, accent, 1.2);
  if (spec.mag) b.box(0, y - 0.04 - spec.mag / 2, bodyFront + 0.07, 0.03, spec.mag, 0.058, 0, dark);
  if (spec.pump) b.box(0, y - 0.04, bodyFront - spec.guard * 0.55, 0.052, 0.045, spec.guard * 0.6, 0, metal);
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

const BODY_FILL = 0.2; // share of the surface colour a body shows with no light on it

function injectGlow(shader) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float glow;\nvarying float vGlow;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = glow;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vGlow;")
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
  material.customProgramCacheKey = () => `operator-flat-glow-${BODY_FILL}`;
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

// Builds every body style ahead of time (about 70 ms for the twelve of them), so that the first
// fighter of a grade or class to wake up in a match does not build its mesh in the middle of a frame.
export function prewarmBodies() {
  for (const id of Object.keys(OPERATOR_STYLES)) buildOperatorGeometry(id);
}
