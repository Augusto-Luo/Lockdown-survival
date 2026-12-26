// Operators share the same rigid skeleton. Class kits define their role at a
// distance while the squad selects headgear, armour, fabrics and equipment.
import { isHound, operatorPalette } from "./operator-palette.js";
import { BONE, FOREARM, REST, UPPER_ARM, sideBones } from "./rig.js";
import { SURFACE, frameBetween, paintSurface, placement, shade } from "./shape-builder.js";

const SHOULDER = [0, REST.shoulderY, REST.shoulderZ];
const ELBOW = [0, REST.elbowY, REST.elbowZ];
const WRIST = [0, REST.wristY, REST.wristZ];
const HAND_END = [0, 2 * REST.wristY - REST.elbowY, 2 * REST.wristZ - REST.elbowZ];
const HIP = REST.hipZ;

const BALACLAVA = 0x262a31;
const SOLE = 0x121316;
const GLASS = 0x1b2a34; // visor glass; GLINT is its lit facet
const GLINT = 0x33505f;
const LENS = 0xc4d6e0; // lit optics: neutral, so only team marks carry colour
const WEB = 0x1e2125; // webbing, buckles, rubber
const STEEL = 0x858b92;
const FELT = { marshal: 0x322326, sentinel: 0xd1ac76, plain: 0x7b4930 }; // the hounds' hats
const CASE = 0xe9e6da; // the white of a medic's case and its cross plates
const CANISTER = 0xa33a26;
const SHELL = { hound: 0xae3923, wolf: 0x457593 }; // shotgun shells in their loops
const BRASS = 0xc9a24a;

// What the fixed colours are made of; the uniforms' own slots are named in operator-palette.js.
// Every vertex of a body then carries a named surface for the body material (operator-mesh.js),
// as the garrison's robots do (robot-body.js).
paintSurface(SURFACE.cloth, BALACLAVA, FELT.marshal, FELT.sentinel, FELT.plain);
paintSurface(SURFACE.webbing, WEB);
paintSurface(SURFACE.rubber, SOLE);
paintSurface(SURFACE.glass, GLASS, GLINT);
paintSurface(SURFACE.steel, STEEL);
paintSurface(SURFACE.polymer, CASE, SHELL.hound, SHELL.wolf);
paintSurface(SURFACE.plate, CANISTER);
paintSurface(SURFACE.brass, BRASS);

// Team inks: tinted with the team colour after the build (see tintTeam).
const TEAM_CLOTH = { team: 1, color: 0xffffff, glow: 0.4 };
const TEAM_LIGHT = { team: 1, color: 0xffffff, glow: 2.8 };

// A class retains its proportions and loadout on either squad.
export const OPERATOR_SPECS = Object.freeze({
  warden: {
    accent: 0x7fe06a, bulk: 1.1, limb: 1.08, kit: "warden", knee: "hard",
  },
  ghost: {
    accent: 0x57c8ff, bulk: 0.9, limb: 0.9, kit: "ghost", knee: "soft",
  },
  quartermaster: {
    accent: 0xffc977, bulk: 1, limb: 1, kit: "quartermaster", knee: "soft",
  },
  // Hunter bots (BOUNTY.archetypes).
  vanguard: {
    accent: 0xff8a3d, bulk: 1.12, limb: 1.1, kit: "vanguard", knee: "hard",
  },
  sentinel: {
    accent: 0xc8d86a, bulk: 0.98, limb: 0.98, kit: "sentinel", knee: "soft",
  },
  vulture: {
    accent: 0xe07a5f, bulk: 0.92, limb: 0.93, kit: "vulture", knee: "odd",
  },
});

export function buildOperator(b, role, team) {
  const spec = { ...role, western: isHound(team), colors: operatorPalette(role.kit, team) };
  body(b, spec);
  KITS[spec.kit](b, spec);
  if (spec.western) trailGear(b, spec);
  else assaultGear(b, spec);
}

// Belt-line ellipse radius at plan angle `a` (0 = front, +pi/2 = +Z).
const ellipse = (rx, rz, a) => 1 / Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz);

// A pouch facing local +X with a flap lid; (x, y, z) is the centre of its back face.
function pouch(b, x, y, z, depth, height, width, color, flap = WEB) {
  b.rbox(x + depth / 2, y, z, depth, height, width, Math.min(0.012, depth * 0.3), { color });
  b.rbox(x + depth / 2 + 0.004, y + height * 0.3, z, depth + 0.006, height * 0.42, width + 0.008, 0.006, { color: flap });
}

// Run `fn` rotated about the body's vertical axis: local +X points at plan angle `a`.
const facing = (b, a, fn) => b.at(placement(0, 0, 0, 0, -a, 0), fn);

// A cloth flap hanging at plan angle `a`, radius `r`, height `y`: `outline` is
// drawn in the tangent plane (x across, y up) and `tilt` swings its foot outward.
function flap(b, a, r, y, tilt, outline, thick, over) {
  facing(b, a, () => b.at(placement(r, y, 0, 0, 0, tilt), () => {
    b.at(placement(0, 0, 0, 0, Math.PI / 2, 0), () => b.extrude(outline, thick, over));
  }));
}

// --- the shared body ----------------------------------------------------------
function body(b, spec) {
  const { boot: BOOT, glove: GLOVE } = spec.colors;
  const c = spec.colors, k = spec.bulk, L = spec.limb;
  const seam = shade(c.cloth, 0.78), patch = shade(c.legs, 0.86);

  // Hips and belt.
  b.set({ bone: BONE.pelvis, color: c.legs, glow: 0, team: 0 });
  b.loft([
    { y: 0.765, rx: 0.07 * k, rz: 0.08 * k, n: 2.2 },
    { y: 0.82, rx: 0.104 * k, rz: 0.17 * k, n: 2.3 },
    { y: 0.88, rx: 0.116 * k, rz: 0.222 * k, n: 2.5 },
    { y: 0.95, rx: 0.114 * k, rz: 0.214 * k, n: 2.5 },
    { y: 1.0, rx: 0.106 * k, rz: 0.188 * k, n: 2.4 },
    { y: 1.04, rx: 0.1 * k, rz: 0.178 * k, n: 2.3 },
  ], { sides: 12 });
  b.loft([
    { y: 0.962, rx: 0.116 * k, rz: 0.202 * k, n: 2.6 },
    { y: 1.008, rx: 0.114 * k, rz: 0.198 * k, n: 2.6 },
  ], { sides: 12, smooth: false, over: { color: WEB } });
  b.rbox(0.116 * k, 0.985, 0, 0.014, 0.04, 0.055, 0.005, { color: STEEL });

  // Abdomen: tucks up inside the jacket so the waist can twist and bend.
  b.set({ bone: BONE.spine, color: c.cloth });
  b.loft([
    { y: 0.985, rx: 0.1 * k, rz: 0.176 * k, n: 2.4 },
    { y: 1.1, rx: 0.099 * k, rz: 0.17 * k, n: 2.3 },
    { y: 1.22, rx: 0.106 * k, rz: 0.184 * k, n: 2.3 },
    { y: 1.34, rx: 0.1 * k, rz: 0.18 * k },
  ], { sides: 12, capA: false });

  // Jacket: hem, ribs, chest, shoulder slope and a stand collar.
  b.set({ bone: BONE.chest, color: c.cloth });
  b.loft([
    { y: 1.165, rx: 0.113 * k, rz: 0.192 * k, n: 2.4, color: seam },
    { y: 1.185, rx: 0.116 * k, rz: 0.197 * k, n: 2.4 },
    { y: 1.27, rx: 0.127 * k, rxb: 0.118 * k, rz: 0.216 * k, n: 2.4 },
    { y: 1.38, rx: 0.136 * k, rxb: 0.122 * k, rz: 0.238 * k, n: 2.5 },
    { y: 1.47, rx: 0.123 * k, rxb: 0.12 * k, rz: 0.234 * k, n: 2.6 },
    { y: 1.525, rx: 0.092, rxb: 0.102, rz: 0.15 * k, n: 2.2, color: seam },
    { y: 1.575, rx: 0.07, rxb: 0.075, rz: 0.082, color: seam },
  ], { sides: 14 });
  b.block(0.132 * k, 1.44, 0, 0.012, 0.16, 0.012, { color: WEB });

  // Neck and head: a balaclava under every kind of headgear.
  b.set({ bone: BONE.neck, color: BALACLAVA });
  b.tube([0, 1.5, 0], [0, 1.67, 0], 0.056, 0.052, { sides: 8 });
  b.set({ bone: BONE.head, color: BALACLAVA });
  b.ball(0.012, 1.7, 0, 0.102, 0.126, 0.09, { sides: 10, bands: 6 });

  b.mirror((side) => {
    const bones = sideBones(side);
    // Shoulder yoke covers the seam between the moving upper arm and jacket.
    if (spec.kit !== "sentinel") {
      b.set({ bone: BONE.chest, color: spec.western ? c.pouch : c.gear });
      b.loft([
        { y: 1.353, rx: 0.098 * L, rz: 0.086 * L, cz: 0.254 },
        { y: 1.433, rx: 0.105 * L, rz: 0.098 * L, cz: 0.242, color: spec.western ? c.gear : c.hard },
        { y: 1.48, rx: 0.091 * L, rz: 0.094 * L, cz: 0.209 },
        { y: 1.511, rx: 0.069 * L, rz: 0.082 * L, cz: 0.166 },
      ], { sides: 10, smooth: false, capA: false });
    }
    // Arm: deltoid, sleeve with a team armband, elbow, forearm, glove.
    b.at(frameBetween(SHOULDER, ELBOW), () => {
      b.set({ bone: bones.upper, color: c.cloth });
      b.ball(0, 0.005, 0, 0.083 * L, 0.086 * L, 0.083 * L, { sides: 10, over: { color: seam } });
      b.loft([
        { y: 0.0, rx: 0.07 * L },
        { y: 0.12, rx: 0.066 * L },
        { y: 0.2, rx: 0.06 * L, color: seam },
        { y: UPPER_ARM, rx: 0.056 * L },
      ], { sides: 10 });
      b.loft([{ y: 0.125, rx: 0.07 * L }, { y: 0.18, rx: 0.068 * L }], { sides: 10, smooth: false, over: TEAM_CLOTH });
      b.rbox(0, 0.07, -0.076 * L, 0.06, 0.05, 0.012, 0.004, TEAM_CLOTH);
    });
    b.at(frameBetween(ELBOW, WRIST), () => {
      b.set({ bone: bones.fore, color: c.cloth });
      b.ball(0, 0, 0, 0.061 * L, 0.061 * L, 0.061 * L, { sides: 8, over: { color: seam } });
      b.rbox(-0.036 * L, 0.005, 0, 0.036, 0.1, 0.085 * L, 0.014, { color: spec.knee === "hard" ? c.hard : c.gear });
      b.loft([
        { y: 0.0, rx: 0.058 * L },
        { y: 0.1, rx: 0.056 * L, rz: 0.054 * L },
        { y: 0.19, rx: 0.047 * L, rz: 0.045 * L, color: GLOVE },
        { y: 0.2, rx: 0.051 * L, rz: 0.049 * L, color: GLOVE },
        { y: FOREARM + 0.01, rx: 0.042 * L, rz: 0.044 * L, color: GLOVE },
      ], { sides: 10 });
    });
    b.at(frameBetween(WRIST, HAND_END), () => {
      b.set({ bone: bones.hand, color: GLOVE });
      b.loft([
        { y: -0.012, rx: 0.03, rz: 0.038 },
        { y: 0.02, rx: 0.033, rz: 0.047, n: 3 },
        { y: 0.072, rx: 0.033, rz: 0.047, n: 3 },
        { y: 0.1, rx: 0.024, rz: 0.04, n: 3 },
      ], { sides: 8 });
      b.rbox(-0.033, 0.05, 0.002, 0.012, 0.045, 0.07, 0.005, { color: WEB });
      b.rbox(0.012, 0.038, -0.05, 0.032, 0.062, 0.024, 0.008, { color: GLOVE });
    });

    // Leg: hip, thigh, knee, shin, boot.
    b.set({ bone: bones.thigh, color: c.legs });
    b.ball(0, REST.pelvis[1] - 0.01, HIP - 0.012, 0.1 * L, 0.1 * L, 0.1 * L, { sides: 10 });
    b.loft([
      { y: 0.9, rx: 0.096 * L, rxb: 0.102 * L, rz: 0.098 * L, cz: HIP - 0.012 },
      { y: 0.76, rx: 0.097 * L, rxb: 0.103 * L, rz: 0.1 * L, cz: HIP - 0.012 },
      { y: 0.6, rx: 0.086 * L, rz: 0.088 * L, cz: HIP - 0.008, color: patch },
      { y: 0.455, rx: 0.072 * L, rz: 0.073 * L, cz: HIP - 0.002, color: patch },
    ], { sides: 10 });
    b.block(0, 0.7, HIP + 0.086 * L, 0.014, 0.2, 0.008, { color: patch });
    b.set({ bone: bones.shin, color: c.legs });
    b.ball(0, REST.kneeY, HIP, 0.074 * L, 0.074 * L, 0.073 * L, { sides: 8, over: { color: patch } });
    if (spec.knee === "hard") {
      b.rbox(0.062 * L, 0.452, HIP, 0.042, 0.13, 0.115 * L, 0.018, { color: spec.colors.hard }, [0.82, 0.86]);
      b.block(0.084 * L, 0.47, HIP, 0.006, 0.02, 0.06, { color: WEB });
    } else if (spec.knee === "soft" || side < 0) {
      b.rbox(0.058 * L, 0.452, HIP, 0.034, 0.115, 0.108 * L, 0.016, { color: spec.colors.gear }, [0.84, 0.88]);
    }
    b.loft([
      { y: 0.46, rx: 0.07 * L, rz: 0.073 * L, cz: HIP - 0.002, color: patch },
      { y: 0.4, rx: 0.065 * L, rxb: 0.077 * L, rz: 0.077 * L, cz: HIP },
      { y: 0.33, rx: 0.061 * L, rxb: 0.08 * L, rz: 0.076 * L, cz: HIP },
      { y: 0.26, rx: 0.057 * L, rxb: 0.066 * L, rz: 0.064 * L, cz: HIP },
      { y: 0.26, rx: 0.066, rxb: 0.07, rz: 0.066, cz: HIP, color: BOOT },
      { y: 0.08, rx: 0.058, rxb: 0.06, rz: 0.058, cz: HIP, color: BOOT },
    ], { sides: 10 });
    b.block(0.064, 0.17, HIP, 0.008, 0.14, 0.03, { color: SOLE });
    b.loft([{ y: 0.262, rx: 0.069, rxb: 0.073, rz: 0.069, cz: HIP }, { y: 0.236, rx: 0.068, rxb: 0.072, rz: 0.068, cz: HIP }], { sides: 10, smooth: false, over: { color: SOLE } });
    b.set({ bone: bones.foot, color: BOOT });
    b.ball(0, REST.ankleY, HIP, 0.06, 0.058, 0.06, { sides: 8, bands: 4 });
    b.at(frameBetween([-0.096, 0, HIP], [0.2, 0, HIP], [0, 1, 0]), () => {
      b.loft([
        { y: 0.0, cx: 0.05, rx: 0.04, rxb: 0.036, rz: 0.044, n: 2.6 },
        { y: 0.03, cx: 0.055, rx: 0.078, rxb: 0.046, rz: 0.058, n: 2.6 },
        { y: 0.11, cx: 0.055, rx: 0.084, rxb: 0.046, rz: 0.062, n: 2.6 },
        { y: 0.17, cx: 0.05, rx: 0.056, rxb: 0.041, rz: 0.065, n: 2.8 },
        { y: 0.255, cx: 0.044, rx: 0.042, rxb: 0.035, rz: 0.066, n: 3 },
        { y: 0.312, cx: 0.036, rx: 0.026, rxb: 0.027, rz: 0.052, n: 3 },
      ], { sides: 10 });
    });
    b.rbox(0.06, 0.014, HIP, 0.32, 0.028, 0.134, 0.01, { color: SOLE });
    b.rbox(-0.056, 0.03, HIP, 0.075, 0.03, 0.112, 0.008, { color: SOLE });
  });
}

// --- shared kit pieces ----------------------------------------------------------
// Plate carrier: front and back plates, cummerbund, shoulder straps.
function plateCarrier(b, spec, { thick = 0.055, lit = true } = {}) {
  const c = spec.colors, k = spec.bulk;
  const front = 0.126 * k + thick; // x of the front plate's outer face
  b.set({ bone: BONE.chest, color: c.gear });
  b.loft([
    { y: 1.19, rx: 0.134 * k, rxb: 0.13 * k, rz: 0.224 * k, n: 2.8 },
    { y: 1.33, rx: 0.142 * k, rxb: 0.132 * k, rz: 0.244 * k, n: 2.8 },
  ], { sides: 14, smooth: false });
  b.rbox(front - thick / 2, 1.36, 0, thick, 0.31, 0.31 * k, 0.018, null, [1, 0.8]);
  b.rbox(-0.118 * k - thick / 2, 1.375, 0, thick, 0.31, 0.32 * k, 0.018, null, [1, 0.84]);
  b.mirror(() => {
    b.rbox(0.005, 1.538, 0.118 * k, 0.27 * k, 0.03, 0.07, 0.01, { color: c.gear });
    b.block(0.1 * k, 1.552, 0.118 * k, 0.03, 0.012, 0.074, { color: WEB });
  });
  if (lit) {
    b.block(front, 1.462, -0.085 * k, 0.008, 0.024, 0.06, TEAM_LIGHT);
    b.block(-0.118 * k - thick, 1.47, 0, 0.008, 0.024, 0.1, TEAM_LIGHT);
  }
  return front;
}

// Low-profile chest rig for the light classes.
function chestRig(b, spec, { harness = true } = {}) {
  const c = spec.colors, k = spec.bulk;
  const front = 0.132 * k + 0.022;
  b.set({ bone: BONE.chest, color: c.gear });
  b.rbox(front - 0.018, 1.33, 0, 0.036, 0.17, 0.3 * k, 0.012);
  if (harness) b.mirror(() => {
    // Harness: straps over the shoulders and down the back.
    b.rbox(0.005, 1.535, 0.115 * k, 0.26 * k, 0.022, 0.05, 0.008, { color: c.gear });
    b.block(0.128 * k, 1.47, 0.115 * k, 0.014, 0.13, 0.05, { color: c.gear });
    b.block(-0.124 * k, 1.42, 0.115 * k, 0.014, 0.24, 0.05, { color: c.gear });
  });
  b.block(-0.128 * k, 1.33, 0, 0.014, 0.05, 0.3 * k, { color: c.gear });
  if (harness) {
    b.block(front, 1.468, -0.115 * k, 0.03, 0.022, 0.052, TEAM_LIGHT);
    b.block(-0.134 * k, 1.47, 0, 0.012, 0.022, 0.09, TEAM_LIGHT);
  }
  return front;
}

// Helmet shell rings (dome over the head); `s` scales it, `low` lowers the rim.
function helmetRings(s = 1, rim = 1.61) {
  return [
    { y: rim, rx: 0.117 * s, rxb: 0.128 * s, rz: 0.118 * s, n: 2.3 },
    { y: 1.69, rx: 0.128 * s, rxb: 0.136 * s, rz: 0.126 * s, n: 2.3 },
    { y: 1.77, rx: 0.124 * s, rxb: 0.13 * s, rz: 0.12 * s, n: 2.2 },
    { y: 1.825, rx: 0.096 * s, rxb: 0.1 * s, rz: 0.092 * s },
    { y: 1.852, rx: 0.048 * s, rxb: 0.05 * s, rz: 0.046 * s },
  ];
}

// Centre-line profile of a ring stack from the back rim over the crown to the front rim.
function crestLine(rings, backFrom = 0, frontTo = 0) {
  const back = rings.slice(backFrom).map((r) => [(r.cx || 0) - (r.rxb ?? r.rx), r.y]);
  const front = rings.slice(frontTo).reverse().map((r) => [(r.cx || 0) + r.rx, r.y]);
  return [...back, ...front];
}

// Team stripe over the crown of a ring stack.
function crownStripe(b, rings, half = 0.02, backFrom = 1, frontTo = 2) {
  b.ribbon(crestLine(rings, backFrom, frontTo), half, 0.007, TEAM_CLOTH);
}

function antenna(b, base, tip, color) {
  b.tube(base, tip, 0.006, 0.0035, { sides: 4, smooth: false, over: { color } });
  b.block(tip[0], tip[1], tip[2], 0.012, 0.03, 0.012, { color: WEB });
}

// Squad-specific equipment ---------------------------------------------------
function insignia(b, spec, y, z) {
  b.at(placement(0, y, z), () => {
    b.block(0, 0, 0, 0.108, 0.121, 0.011, { color: spec.colors.gear });
    if (spec.western) {
      b.at(placement(0, 0, -0.008, 0, 0, Math.PI / 4), () => {
        b.block(0, 0, 0, 0.071, 0.071, 0.008, { color: spec.colors.trim });
        b.block(0, 0, -0.006, 0.049, 0.049, 0.008, TEAM_CLOTH);
      });
    } else {
      for (const sign of [-1, 1]) {
        b.at(placement(0.022 * sign, 0, -0.007, 0, 0, sign * 0.46), () => {
          b.block(0, -0.019, 0, 0.051, 0.019, 0.006, TEAM_LIGHT);
          b.block(0, 0.013, 0, 0.051, 0.016, 0.006, { color: spec.colors.trim });
        });
      }
    }
  });
}

// A folded brim is a two-sided strip with a thin binding. Curl the sides and
// dip the brow independently of the hatband, so the eye stays visible.
function stetson(b, spec) {
  const c = spec.colors;
  const marshal = spec.kit === "vanguard";
  const felt = marshal ? FELT.marshal : spec.kit === "sentinel" ? FELT.sentinel : FELT.plain;
  b.set({ bone: BONE.head, color: felt });
  b.at(placement(0, marshal ? 1.77 : 1.749, 0, marshal ? -0.072 : 0.045, 0, -0.065, marshal ? 1.13 : 1), () => {
    const brim = [];
    for (let i = 0; i < 20; i++) {
      const a = i * Math.PI / 10, x = Math.cos(a), z = Math.sin(a);
      const curl = Math.pow(z, 4) * (marshal ? 0.054 : 0.041);
      brim.push([
        b.P(0.098 * x, -0.008, 0.096 * z),
        b.P(0.222 * x, curl - 0.01, 0.205 * z),
        b.P(0.222 * x, curl, 0.205 * z),
        b.P(0.098 * x, 0, 0.096 * z),
      ]);
    }
    brim.forEach((points, i) => {
      const next = brim[(i + 1) % brim.length];
      const center = points[0].map((value, axis) => (value + next[2][axis]) / 2);
      for (let j = 0; j < 3; j++) {
        const paint = { bone: BONE.head, color: j === 1 ? c.trim : j ? felt : shade(felt, 0.66) };
        b.flat(points[j], next[j], points[j + 1], center, paint);
        b.flat(points[j + 1], next[j], next[j + 1], center, paint);
      }
    });
    b.loft([
      { y: -0.01, rx: 0.127, rz: 0.122, n: 2.2, color: c.gear },
      { y: 0.01, rx: 0.126, rz: 0.121, n: 2.2, ...TEAM_CLOTH },
      { y: 0.026, rx: 0.124, rz: 0.119, n: 2.2, color: c.gear },
      { y: 0.043, rx: 0.12, rz: 0.115, n: 2.2 },
      { y: 0.113, rx: 0.104, rz: 0.094, n: 2.6 },
      { y: 0.128, rx: 0.082, rz: 0.078, n: 2.6, color: shade(felt, 0.7) },
      { y: 0.116, rx: 0.062, rz: 0.04 },
    ], { sides: 12 });
    b.at(placement(0.127, 0.021, 0, 0, Math.PI / 2), () => {
      const star = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? 0.012 : 0.028;
        return [Math.sin(i * Math.PI / 5) * r, Math.cos(i * Math.PI / 5) * r];
      });
      b.extrude(star, 0.008, { color: c.trim });
    });
  });
}

// Gun belt, cartridge loops, cutaway coat tails and tall riding boots.
function trailGear(b, spec) {
  const c = spec.colors, k = spec.bulk, L = spec.limb;
  b.set({ bone: BONE.pelvis, color: c.gear });
  b.loft([
    { y: 0.938, rx: 0.129 * k, rz: 0.222 * k, n: 2.6 },
    { y: 0.999, rx: 0.124 * k, rz: 0.209 * k, n: 2.6 },
  ], { sides: 12, capA: false, capB: false, smooth: false });
  // A back yoke covers the split between the moving coat panels.
  b.rbox(-0.115 * k, 0.894, 0, 0.08, 0.158, 0.423 * k, 0.019, { color: shade(c.cloth, 0.73) }, [0.93, 0.9]);
  b.block(-0.159 * k, 0.934, 0, 0.014, 0.038, 0.357 * k, { color: c.gear });
  b.tube([0.124 * k, 0.969, 0], [0.148 * k, 0.969, 0], 0.045, 0.042, { sides: 8, over: { color: c.trim } });
  b.block(0.15 * k, 0.969, 0, 0.009, 0.022, 0.023, { color: c.gear });
  b.mirror((side) => {
    b.set({ bone: BONE.pelvis });
    for (let i = 0; i < 3; i++) {
      const z = 0.074 + 0.028 * i, x = (0.126 - 1.27 * z * z) * k;
      b.tube([x, 0.938, z], [x, 1.006, z], 0.01, 0.01, { sides: 5, over: { color: c.trim } });
      b.block(x, 0.968, z, 0.027, 0.034, 0.024, { color: c.pouch });
    }
    // Follow the thigh in a sprint, with the long edge behind the knee.
    b.set({ bone: sideBones(side).thigh });
    const hem = spec.kit === "vanguard" || spec.kit === "ghost" ? 0.43 : 0.514;
    if (spec.kit !== "quartermaster") b.rbox(0.019, 0.95, HIP + 0.069 * L, 0.133, 0.095, 0.077, 0.012, { color: c.pouch });
    b.at(placement(-0.038, 0.962, HIP + 0.078 * L, -0.052, -0.36, 0), () => {
      b.extrude([[-0.105, 0], [0.102, 0], [0.117, -0.22], [0.018, -hem], [-0.146, -hem]], 0.025, { color: shade(c.cloth, 0.88) });
      b.block(-0.061, 0.035 - hem, 0, 0.174, 0.018, 0.028, { color: c.gear });
      b.block(-0.062, 0.019 - hem, 0, 0.17, 0.008, 0.028, { color: c.trim });
    });
    b.at(placement(-0.127, 0.962, HIP - 0.036, 0, Math.PI / 2, 0.12), () => {
      b.extrude([[-0.092, 0], [0.107, 0], [0.073, -hem], [-0.145, -hem]], 0.028, { color: shade(c.cloth, 0.73) });
    });
    b.loft([{ y: 0.634, rx: 0.099 * L, cz: HIP - 0.008 }, { y: 0.67, rx: 0.1 * L, cz: HIP - 0.008 }], { sides: 10, capA: false, capB: false, over: { color: c.gear } });
    b.block(0.095 * L, 0.652, HIP + 0.018, 0.016, 0.026, 0.045, { color: c.trim });
    b.set({ bone: sideBones(side).shin });
    b.loft([
      { y: 0.11, rx: 0.064, rz: 0.063, cz: HIP },
      { y: 0.305, rx: 0.073 * L, rxb: 0.086 * L, rz: 0.081 * L, cz: HIP, color: c.pouch },
      { y: 0.374, rx: 0.078 * L, rxb: 0.09 * L, rz: 0.088 * L, cz: HIP, color: c.trim },
      { y: 0.385, rx: 0.079 * L, rxb: 0.091 * L, rz: 0.089 * L, cz: HIP },
    ], { sides: 10, capA: false, over: { color: c.boot } });
    b.block(0.067, 0.154, HIP, 0.016, 0.027, 0.086, { color: c.pouch });
    b.block(0.077, 0.154, HIP, 0.007, 0.022, 0.03, { color: c.trim });
    b.at(frameBetween(ELBOW, WRIST), () => {
      b.set({ bone: sideBones(side).fore });
      for (const y of [0.048, 0.168]) {
        b.loft([{ y, rx: 0.063 * L }, { y: y + 0.025, rx: 0.061 * L }], { sides: 8, capA: false, capB: false, over: { color: c.gear } });
        b.block(0.062 * L, y + 0.012, 0, 0.008, 0.017, 0.025, { color: c.trim });
      }
    });
  });
  if (spec.kit !== "ghost" && spec.kit !== "vulture") {
    stetson(b, spec);
    if (spec.kit !== "sentinel") kerchief(b, spec, spec.kit === "quartermaster" ? 0.177 : 0.211);
  }
}

// A triangular kerchief folded over the carrier. Brass slide at the knot.
function kerchief(b, spec, front) {
  const c = spec.colors;
  b.set({ bone: BONE.chest, color: c.cloak });
  b.loft([
    { y: 1.49, rx: front, rxb: 0.135, rz: 0.19 },
    { y: 1.55, rx: 0.15, rxb: 0.14, rz: 0.176, color: shade(c.cloak, 0.74) },
    { y: 1.59, rx: 0.139, rxb: 0.135, rz: 0.15 },
    { y: 1.61, rx: 0.121, rxb: 0.118, rz: 0.132 },
  ], { sides: 12, capA: false });
  const tail = spec.kit === "warden" ? 0.061 : 0.112;
  flap(b, 0, front + 0.001, 1.494, 0.12, [[-0.128, 0], [0.095, 0], [0.055, -0.034], [-0.042, -tail]], 0.014, { color: c.cloak });
  b.tube([front, 1.478, 0.081], [front + 0.025, 1.478, 0.081], 0.022, 0.022, { sides: 6, over: { color: c.trim } });
}

// Segmented waist guard, drop harness, forearm shells and helmet optics.
function assaultGear(b, spec) {
  const c = spec.colors, k = spec.bulk, L = spec.limb;
  b.set({ bone: BONE.spine, color: c.gear });
  for (let i = 0; i < 3; i++) {
    const x = (0.105 + i * 0.005) * k, y = 1.046 + i * 0.053;
    b.rbox(x, y, 0, 0.037, 0.06, 0.278 * k, 0.009, { color: i % 2 ? c.pouch : c.gear }, [1, 1.12]);
  }
  b.set({ bone: BONE.pelvis });
  b.rbox(0.126 * k, 0.98, 0, 0.033, 0.059, 0.111, 0.01, { color: WEB });
  b.block(0.145 * k, 0.98, 0, 0.008, 0.012, 0.062, TEAM_LIGHT);
  b.mirror((side) => {
    const bones = sideBones(side);
    b.set({ bone: BONE.pelvis });
    b.block(0.092 * k, 0.973, 0.134 * k, 0.056, 0.098, 0.06, { color: c.pouch });
    b.block(0.124 * k, 0.978, 0.134 * k, 0.012, 0.028, 0.057, { color: c.hard });
    b.set({ bone: bones.thigh });
    for (const y of [0.61, 0.762]) {
      const r = (y < 0.7 ? 0.096 : 0.107) * L;
      b.loft([{ y, rx: r, cz: HIP - 0.009 }, { y: y + 0.036, rx: r + 0.001, cz: HIP - 0.009 }], { sides: 10, capA: false, capB: false, smooth: false, over: { color: WEB } });
    }
    b.rbox(0.065 * L, 0.704, HIP + 0.067 * L, 0.082, 0.186, 0.083, 0.012, { color: c.pouch });
    b.block(0.109 * L, 0.753, HIP + 0.067 * L, 0.016, 0.033, 0.09, { color: c.gear });
    b.block(0.118 * L, 0.756, HIP + 0.069 * L, 0.008, 0.011, 0.05, TEAM_CLOTH);
    b.set({ bone: bones.shin });
    b.block(0.064 * L, 0.38, HIP, 0.034, 0.048, 0.11 * L, { color: WEB });
    b.block(0.083 * L, 0.38, HIP, 0.01, 0.011, 0.064 * L, TEAM_CLOTH);
    if (spec.kit !== "vanguard") b.rbox(0.059 * L, 0.292, HIP, 0.035, 0.142, 0.077 * L, 0.011, { color: shade(c.hard, 0.67) }, [1, 1.32]);
    b.block(0.068, 0.156, HIP, 0.016, 0.031, 0.088, { color: c.pouch });
    b.at(frameBetween(ELBOW, WRIST), () => {
      b.set({ bone: bones.fore });
      b.rbox(0.047 * L, 0.112, 0, 0.036, 0.144, 0.075 * L, 0.012, { color: c.hard }, [0.83, 0.77]);
      b.block(0.066 * L, 0.097, 0, 0.009, 0.066, 0.034, { color: c.gear });
      b.block(0.071 * L, 0.097, 0, 0.006, 0.043, 0.009, TEAM_LIGHT);
    });
  });
  if (spec.kit === "quartermaster") return;
  b.set({ bone: BONE.head, color: c.gear });
  b.rbox(0.111, 1.784, 0, 0.048, 0.064, 0.088, 0.011);
  b.block(0.138, 1.788, 0, 0.016, 0.034, 0.061, { color: WEB });
  b.block(0.149, 1.788, 0, 0.008, 0.015, 0.044, TEAM_LIGHT);
  b.mirror(() => {
    b.block(0, 1.732, 0.125, 0.151, 0.035, 0.023, { color: c.gear });
    b.block(-0.02, 1.732, 0.139, 0.062, 0.013, 0.009, TEAM_CLOTH);
  });
}

// --- class kits ---------------------------------------------------------------------
const KITS = {
  // Survival / medic: heavy carrier, shoulder guards, full helmet with a face
  // shield, medical pack.
  warden(b, spec) {
    const c = spec.colors, k = spec.bulk, L = spec.limb;
    const front = plateCarrier(b, spec);
    b.set({ bone: BONE.chest, color: c.gear });
    b.rbox(front + 0.004, 1.43, 0.02 * k, 0.014, 0.085, 0.17 * k, 0.005, { color: c.hard });
    const badge = front + 0.015;
    b.block(badge, 1.43, 0.074, 0.01, 0.064, 0.023, { color: c.gear });
    b.block(badge, 1.43, 0.074, 0.01, 0.022, 0.063, { color: c.gear });
    for (let i = 0; i < 3; i++) b.block(badge, 1.45 - i * 0.02, -0.018, 0.009, 0.009, 0.066, i === 0 ? TEAM_LIGHT : { color: c.gear });
    for (const z of [-0.095, 0, 0.095]) {
      pouch(b, front - 0.004, 1.27, z * k, 0.045, 0.13, 0.08, c.pouch);
      b.block(front + 0.05, 1.296, z * k, 0.006, 0.045, 0.019, { color: c.trim });
    }
    // Gorget: a raised collar guard.
    b.rbox(-0.082, 1.6, 0, 0.03, 0.095, 0.19, 0.012, { color: c.hard }, [1, 0.8]);
    b.mirror(() => b.rbox(-0.01, 1.585, 0.108, 0.15, 0.07, 0.026, 0.01, { color: c.hard }, [0.7, 1]));
    // Medical pack with a cross panel, a bedded splint roll and a grab handle.
    const px = -0.118 * k - 0.055 - 0.07;
    b.rbox(px, 1.365, 0, 0.14, 0.31, 0.3, 0.028, { color: c.pack }, [0.92, 0.9]);
    b.rbox(px - 0.072, 1.4, 0, 0.012, 0.15, 0.15, 0.005, { color: CASE });
    b.block(px - 0.08, 1.4, 0, 0.008, 0.105, 0.034, { color: 0x2fc46e, glow: 0.9 });
    b.block(px - 0.08, 1.4, 0, 0.008, 0.034, 0.105, { color: 0x2fc46e, glow: 0.9 });
    b.tube([px - 0.005, 1.185, -0.13], [px - 0.005, 1.185, 0.13], 0.044, 0.044, { sides: 8, over: { color: shade(c.cloth, 1.15) } });
    b.mirror(() => b.block(px - 0.005, 1.185, 0.07, 0.094, 0.094, 0.018, { color: WEB }));
    b.rbox(px, 1.535, 0, 0.03, 0.03, 0.1, 0.008, { color: WEB });
    b.mirror(() => pouch(b, px - 0.03, 1.34, 0.15, 0.05, 0.16, 0.05, c.pouch));
    // Shoulder guards: two overlapping plates on each arm.
    b.mirror((side) => {
      b.at(frameBetween(SHOULDER, ELBOW), () => {
        b.set({ bone: sideBones(side).upper, color: c.hard });
        b.rbox(0, 0.035, -0.088 * L, 0.18, 0.17, 0.04, 0.015, null, [0.84, 1]);
        b.rbox(0, 0.135, -0.08 * L, 0.155, 0.09, 0.03, 0.01, { color: shade(c.hard, 0.82) }, [0.84, 1]);
        insignia(b, spec, 0.03, -0.088 * L - 0.022);
      });
    });
    // Thigh medical pouch.
    b.set({ bone: sideBones(-1).thigh });
    b.at(placement(0, 0, 0, 0, 0, 0, [1, 1, -1]), () => {
      facing(b, Math.PI / 2, () => pouch(b, HIP + 0.088 * L, 0.68, -0.01, 0.05, 0.15, 0.12, c.pouch));
      b.block(0.01, 0.65, HIP + 0.088 * L + 0.052, 0.022, 0.06, 0.006, { color: CASE });
      b.block(0.01, 0.65, HIP + 0.088 * L + 0.052, 0.06, 0.022, 0.006, { color: CASE });
    });
    // Full helmet: shell, face shield, brow ridge, comms pods.
    b.set({ bone: BONE.head, color: c.hard });
    const rings = helmetRings(1.04, 1.6);
    if (!spec.western) b.loft(rings, { sides: 12 });
    const glass = (i, angle) => (Math.cos(angle) > 0.3 && i > 0 ? { color: Math.sin(angle) > 0.2 ? GLINT : GLASS, glow: 0.1 } : null);
    b.loft([
      { y: 1.548, cx: 0.03, rx: 0.07, rz: 0.075, n: 2.4 },
      { y: 1.6, cx: 0.034, rx: 0.108, rz: 0.104, n: 2.4 },
      { y: 1.69, cx: 0.034, rx: 0.116, rz: 0.112, n: 2.4 },
      { y: 1.755, cx: 0.03, rx: 0.106, rz: 0.106, n: 2.4 },
    ], { sides: 12, smooth: false, paint: glass, phase: 0.5, over: { color: shade(c.hard, 0.8) } });
    if (!spec.western) b.rbox(0.11, 1.765, 0, 0.07, 0.024, 0.21, 0.008, { color: shade(c.hard, 0.8) });
    // Respirator: a chin block with a filter pod on each cheek.
    b.rbox(0.118, 1.6, 0, 0.06, 0.06, 0.1, 0.014, { color: shade(c.hard, 0.8) });
    for (let i = 0; i < 3; i++) b.block(0.15, 1.585 + i * 0.015, 0, 0.006, 0.006, 0.06, { color: WEB });
    b.mirror(() => {
      b.tube([0.1, 1.6, 0.06], [0.125, 1.592, 0.1], 0.03, 0.03, { sides: 8, over: { color: c.gear } });
      b.rbox(-0.01, 1.675, 0.128, 0.085, 0.085, 0.03, 0.012, { color: c.gear });
    });
    b.mirror(() => {
      b.at(placement(0.149, 1.7, 0.044, -0.18, -0.12), () => {
        b.block(0, 0, 0, 0.017, 0.012, 0.08, TEAM_LIGHT);
        b.block(0, -0.018, 0.023, 0.014, 0.006, 0.03, TEAM_CLOTH);
      });
    });
    if (!spec.western) {
      crownStripe(b, rings, 0.022, 1, 2);
      b.block(-0.142, 1.7, 0, 0.008, 0.022, 0.07, TEAM_LIGHT);
    }
  },

  // Recon: slim, peaked hood over a light helmet, lens cluster, scarf, half
  // cape, minimal rig, whip antenna.
  ghost(b, spec) {
    const c = spec.colors, k = spec.bulk, L = spec.limb;
    const front = chestRig(b, spec);
    b.set({ bone: BONE.chest, color: c.gear });
    for (const z of [-0.07, 0, 0.07]) pouch(b, front - 0.004, 1.31, z, 0.03, 0.11, 0.058, c.pouch);
    b.rbox(front + 0.008, 1.42, 0.085, 0.02, 0.1, 0.028, 0.006, { color: WEB });
    // Scarf: a thick wrap at the throat with a tail on the chest.
    b.loft([
      { y: 1.49, rx: 0.1, rxb: 0.105, rz: 0.135 },
      { y: 1.545, rx: 0.118, rxb: 0.112, rz: 0.14 },
      { y: 1.6, rx: 0.105, rxb: 0.1, rz: 0.118 },
      { y: 1.625, rx: 0.08, rz: 0.09 },
    ], { sides: 10, over: { color: c.cloak } });
    b.at(placement(0.125 * k, 1.5, -0.085, -0.12, 0, -0.1), () => {
      b.rbox(0.012, -0.1, 0, 0.022, 0.2, 0.075, 0.008, { color: c.cloak }, [1, 1]);
      b.rbox(0.02, -0.215, 0.004, 0.018, 0.05, 0.06, 0.006, { color: shade(c.cloak, 0.82) });
    });
    // Half cape off the support-side shoulder: a stiff angled panel down the back.
    const cx = -0.125 * k - 0.014;
    b.at(placement(cx, 0, 0, 0, -Math.PI / 2, 0), () => {
      b.extrude([[-0.3, 1.5], [0.1, 1.54], [0.14, 1.4], [-0.02, 1.2], [-0.33, 1.26]], 0.016, { color: c.cloak });
    });
    b.set({ bone: BONE.spine });
    b.at(placement(cx - 0.008, 0, 0, 0, -Math.PI / 2, 0), () => {
      b.extrude([[-0.33, 1.3], [0.0, 1.24], [-0.1, 1.04], [-0.3, 0.98]], 0.014, { color: shade(c.cloak, 0.86) });
    });
    b.set({ bone: BONE.chest });
    b.rbox(-0.01, 1.515, -0.2, 0.2, 0.03, 0.16, 0.012, { color: c.cloak });
    // Radio and whip antenna behind the firing shoulder.
    b.rbox(-0.125 * k - 0.04, 1.43, 0.11, 0.06, 0.15, 0.1, 0.014, { color: c.pouch });
    antenna(b, [-0.125 * k - 0.045, 1.5, 0.14], [-0.2, 2.04, 0.17], WEB);
    // Wrist computer on the support forearm.
    b.set({ bone: sideBones(-1).fore });
    b.at(placement(0, 0, 0, 0, 0, 0, [1, 1, -1]), () => {
      b.at(frameBetween(ELBOW, WRIST), () => {
        b.rbox(0, 0.11, -0.052 * L, 0.05, 0.085, 0.016, 0.005, { color: WEB });
        b.block(0, 0.11, -0.052 * L - 0.009, 0.036, 0.06, 0.004, { color: LENS, glow: 0.9 });
      });
    });
    // Thigh holster.
    b.set({ bone: sideBones(1).thigh });
    b.rbox(0.01, 0.68, HIP + 0.085 * L, 0.07, 0.17, 0.035, 0.01, { color: c.gear });
    b.rbox(0.0, 0.74, HIP + 0.092 * L, 0.035, 0.09, 0.035, 0.008, { color: WEB });
    for (const y of [0.72, 0.62]) b.loft([{ y: y + 0.015, rx: 0.088 * L, cz: HIP }, { y: y - 0.015, rx: 0.086 * L, cz: HIP }], { sides: 10, smooth: false, over: { color: WEB } });
    // Hood: peaked to the rear, open at the face.
    b.set({ bone: BONE.head, color: c.cloak });
    const hood = [
      { y: 1.575, rx: 0.085, rxb: 0.112, rz: 0.108 },
      { y: 1.65, rx: 0.12, rxb: 0.138, rz: 0.128 },
      { y: 1.745, rx: 0.126, rxb: 0.152, rz: 0.128 },
      { y: 1.82, cx: -0.012, rx: 0.092, rxb: 0.15, rz: 0.098 },
      { y: 1.868, cx: -0.06, rx: 0.03, rxb: 0.09, rz: 0.045 },
      { y: 1.885, cx: -0.1, rx: 0.008, rxb: 0.03, rz: 0.012 },
    ];
    const face = (i, angle) => (i === 1 && Math.cos(angle) > 0.8 ? { color: BALACLAVA } : null);
    b.loft(hood, { sides: 16, paint: face, phase: 0.5 });
    b.rbox(0.106, 1.768, 0, 0.05, 0.03, 0.15, 0.008, { color: c.hard });
    // Lens cluster: four optics of different sizes on a brow bar.
    b.rbox(0.116, 1.705, 0, 0.03, 0.056, 0.16, 0.01, { color: c.hard });
    for (const [y, z, r, len] of [[1.705, 0.046, 0.028, 0.062], [1.716, -0.014, 0.018, 0.046], [1.692, -0.056, 0.015, 0.04], [1.744, 0.006, 0.011, 0.034]]) {
      b.tube([0.125, y, z], [0.125 + len, y, z], r, r * 1.08, { sides: 8, over: { color: c.gear } });
      b.tube([0.125 + len - 0.008, y, z], [0.125 + len, y, z], r * 1.2, r * 1.2, { sides: 8, over: { color: c.trim } });
      b.block(0.125 + len, y, z, 0.006, r * 1.05, r * 1.05, r > 0.02 ? TEAM_LIGHT : { color: LENS, glow: 0.9 });
    }
    crownStripe(b, hood.slice(0, 5), 0.018, 2, 3);
    b.block(-0.152, 1.7, 0, 0.008, 0.02, 0.06, TEAM_LIGHT);
  },

  // Supply: tall cargo pack with bedroll and canister, pouches everywhere,
  // billed cap with a headset and a one-eye display.
  quartermaster(b, spec) {
    const c = spec.colors, k = spec.bulk, L = spec.limb;
    const front = chestRig(b, spec);
    b.set({ bone: BONE.chest, color: c.gear });
    [-0.108, -0.036, 0.036, 0.108].forEach((z, i) => pouch(b, front - 0.004, 1.295, z, 0.05, 0.12, 0.064, i % 2 ? c.pouch : shade(c.pouch, 0.8)));
    pouch(b, front - 0.006, 1.42, 0.075, 0.035, 0.075, 0.1, c.pouch);
    b.rbox(front + 0.012, 1.43, -0.075, 0.03, 0.1, 0.05, 0.008, { color: WEB });
    antenna(b, [front + 0.012, 1.48, -0.09], [front, 1.66, -0.12], WEB);
    // Cargo pack: main bag, lid, rear pocket, side pouch, canister, bedroll.
    const px = -0.126 * k - 0.11;
    b.rbox(px, 1.365, 0, 0.21, 0.5, 0.36, 0.035, { color: c.pack }, [0.9, 0.9]);
    b.rbox(px, 1.63, 0, 0.2, 0.07, 0.33, 0.024, { color: shade(c.pack, 0.8) });
    b.rbox(px - 0.115, 1.31, 0, 0.05, 0.25, 0.26, 0.018, { color: shade(c.pack, 0.86) });
    b.block(px - 0.142, 1.385, 0, 0.008, 0.016, 0.27, { color: WEB });
    b.block(px - 0.142, 1.25, 0, 0.008, 0.016, 0.27, { color: WEB });
    b.block(px - 0.142, 1.47, 0, 0.008, 0.024, 0.1, TEAM_LIGHT);
    facing(b, Math.PI / 2, () => pouch(b, 0.178, 1.29, -px, 0.06, 0.2, 0.13, c.pouch));
    b.tube([px, 1.17, -0.222], [px, 1.47, -0.222], 0.05, 0.05, { sides: 10, over: { color: CANISTER } });
    b.tube([px, 1.47, -0.222], [px, 1.505, -0.222], 0.03, 0.026, { sides: 8, over: { color: STEEL } });
    b.block(px, 1.3, -0.222, 0.106, 0.02, 0.106, { color: WEB });
    b.block(px, 1.41, -0.224, 0.104, 0.03, 0.104, { color: CASE });
    b.tube([px, 1.735, -0.21], [px, 1.735, 0.21], 0.072, 0.072, { sides: 10, over: { color: c.roll } });
    b.mirror(() => b.block(px, 1.735, 0.11, 0.152, 0.152, 0.024, { color: WEB }));
    b.mirror(() => {
      b.rbox(0.005, 1.54, 0.118, 0.27, 0.03, 0.08, 0.01, { color: c.pack });
      b.block(0.134 * k, 1.5, 0.118, 0.016, 0.07, 0.08, { color: c.pack });
    });
    // Belt pouches all round, a dump pouch at the back, drop pouches on both thighs.
    b.set({ bone: BONE.pelvis });
    for (const a of [-2.3, -1.45, -0.62, 0.62, 1.45, 2.3]) {
      facing(b, a, () => pouch(b, ellipse(0.114 * k, 0.2 * k, a) - 0.004, 0.975, 0, 0.045, 0.1, 0.085, Math.abs(a) > 2 ? c.pack : c.pouch));
    }
    b.mirror((side) => {
      b.set({ bone: sideBones(side).thigh });
      facing(b, Math.PI / 2, () => pouch(b, HIP + 0.086 * L, 0.675, -0.008, 0.06, 0.17, 0.125, c.pouch));
      b.loft([{ y: 0.745, rx: 0.094 * L, cz: HIP }, { y: 0.715, rx: 0.093 * L, cz: HIP }], { sides: 10, smooth: false, over: { color: WEB } });
    });
    // Cap with a bill, headset over it, goggles and a one-eye display.
    b.set({ bone: BONE.head, color: c.hard });
    if (!spec.western) {
      const cap = [
        { y: 1.728, rx: 0.114, rxb: 0.116, rz: 0.108, n: 2.4 },
        { y: 1.8, rx: 0.11, rxb: 0.112, rz: 0.104, n: 2.4 },
        { y: 1.838, rx: 0.092, rxb: 0.094, rz: 0.088, n: 2.6 },
        { y: 1.848, rx: 0.06, rxb: 0.06, rz: 0.058, n: 2.6 },
      ];
      b.loft(cap, { sides: 12 });
      crownStripe(b, cap, 0.02, 0, 1);
      b.at(placement(0.125, 1.738, 0, 0, 0, -0.16), () => b.rbox(0.045, 0, 0, 0.13, 0.014, 0.18, 0.006, { color: shade(c.hard, 0.8) }, [1, 1]));
    }
    b.rbox(0.098, 1.7, 0, 0.04, 0.05, 0.175, 0.014, { color: WEB });
    b.block(0.119, 1.7, -0.045, 0.006, 0.03, 0.066, { color: GLINT, glow: 0.1 });
    b.block(0.119, 1.7, 0.045, 0.006, 0.03, 0.066, { color: GLASS, glow: 0.1 });
    if (!spec.western) {
      // Headset.
      b.mirror(() => {
        b.tube([-0.005, 1.685, 0.088], [-0.005, 1.685, 0.124], 0.044, 0.038, { sides: 8, over: { color: c.gear } });
        b.at(placement(-0.005, 0, 0, 0, -Math.PI / 2, 0), () => {
          b.ribbon([[0.116, 1.71], [0.114, 1.79], [0.096, 1.838], [0.058, 1.86], [0, 1.866]], 0.014, 0.01, { color: WEB });
        });
      });
    }
    if (spec.western) {
      b.tube([-0.005, 1.685, 0.079], [-0.005, 1.685, 0.128], 0.045, 0.042, { sides: 8, over: { color: c.gear } });
    }
    b.tube([0.01, 1.66, 0.125], [0.1, 1.622, 0.07], 0.006, 0.006, { sides: 4, over: { color: WEB } });
    b.block(0.105, 1.62, 0.065, 0.02, 0.016, 0.022, { color: WEB });
    // One-eye display on a boom from the firing-side ear cup.
    b.tube([0.02, 1.71, 0.125], [0.125, 1.712, 0.075], 0.007, 0.007, { sides: 4, over: { color: WEB } });
    b.rbox(0.13, 1.708, 0.048, 0.022, 0.044, 0.062, 0.006, { color: WEB });
    b.block(0.142, 1.708, 0.048, 0.004, 0.03, 0.046, TEAM_LIGHT);
    if (!spec.western) b.block(-0.119, 1.765, 0, 0.008, 0.02, 0.06, TEAM_LIGHT);
  },

  // Breacher bot: warden build, slit-visor ballistic mask, shell bandolier,
  // forearm and shin guards, a breaching bar across the back.
  vanguard(b, spec) {
    const c = spec.colors, k = spec.bulk, L = spec.limb;
    const front = plateCarrier(b, spec, { thick: 0.06 });
    b.set({ bone: BONE.chest, color: c.gear });
    // Shell bandolier across the plate.
    b.at(placement(front, 1.39, 0, -0.28, 0, 0), () => {
      b.rbox(0.004, 0, 0, 0.014, 0.06, 0.3 * k, 0.004, { color: WEB });
      for (let i = 0; i < 7; i++) {
        const z = (-0.12 + i * 0.04) * k;
        b.tube([0.02, -0.03, z], [0.02, 0.022, z], 0.013, 0.013, { sides: 6, over: { color: spec.western ? SHELL.hound : SHELL.wolf } });
        b.tube([0.02, 0.022, z], [0.02, 0.034, z], 0.013, 0.013, { sides: 6, over: { color: c.trim } });
      }
    });
    for (const z of [-0.08, 0.08]) pouch(b, front - 0.004, 1.26, z * k, 0.05, 0.11, 0.11, c.pouch);
    b.set({ bone: BONE.pelvis });
    b.rbox(0.116 * k, 0.895, 0, 0.03, 0.15, 0.16, 0.01, { color: c.gear }, [1, 1.2]);
    // Charge satchel and a breaching bar slung diagonally.
    b.set({ bone: BONE.chest });
    const px = -0.118 * k - 0.06 - 0.05;
    b.rbox(px, 1.34, 0, 0.1, 0.26, 0.28, 0.02, { color: c.pack });
    b.rbox(px - 0.052, 1.36, 0, 0.012, 0.1, 0.18, 0.004, { color: c.pouch });
    b.tube([px - 0.07, 1.13, -0.17], [px - 0.07, 1.68, 0.19], 0.017, 0.017, { sides: 6, over: { color: STEEL } });
    b.at(frameBetween([px - 0.07, 1.13, -0.17], [px - 0.07, 1.68, 0.19]), () => {
      b.rbox(0, 0.66, 0, 0.03, 0.07, 0.085, 0.008, { color: WEB });
      b.rbox(0, 0.72, 0.03, 0.02, 0.08, 0.02, 0.005, { color: STEEL });
      b.rbox(0, 0.72, -0.03, 0.02, 0.08, 0.02, 0.005, { color: STEEL });
      b.rbox(0, -0.01, 0, 0.022, 0.05, 0.05, 0.006, { color: WEB });
    });
    // Asymmetric shoulders: a big guard on the support side, a small cap on the firing side.
    b.mirror((side) => {
      const bones = sideBones(side);
      b.at(frameBetween(SHOULDER, ELBOW), () => {
        b.set({ bone: bones.upper, color: c.hard });
        if (side < 0) {
          b.rbox(0, 0.04, -0.092 * L, 0.2, 0.2, 0.045, 0.016, null, [0.82, 1]);
          b.rbox(0, 0.155, -0.082 * L, 0.17, 0.1, 0.03, 0.01, { color: shade(c.hard, 0.8) }, [0.84, 1]);
          insignia(b, spec, 0.035, -0.092 * L - 0.025);
        } else {
          b.rbox(0, 0.03, -0.084 * L, 0.14, 0.12, 0.03, 0.012, null, [0.84, 1]);
          b.rbox(0, 0.03, -0.084 * L - 0.017, 0.06, 0.055, 0.008, 0.003, TEAM_CLOTH);
        }
      });
      b.at(frameBetween(ELBOW, WRIST), () => {
        b.set({ bone: bones.fore, color: c.hard });
        b.rbox(0, 0.115, -0.05 * L, 0.085, 0.15, 0.03, 0.01, null, [0.8, 1]);
      });
      b.set({ bone: bones.shin, color: c.hard });
      b.rbox(0.058 * L, 0.3, HIP, 0.03, 0.2, 0.09, 0.012, null, [1.1, 1.15]);
    });
    // Helmet with a solid mask, a visor slit and a side lamp.
    b.set({ bone: BONE.head, color: c.hard });
    const rings = helmetRings(1.05, 1.6);
    if (!spec.western) b.loft(rings, { sides: 12 });
    b.loft([
      { y: 1.545, cx: 0.03, rx: 0.075, rz: 0.08, n: 3 },
      { y: 1.6, cx: 0.036, rx: 0.112, rz: 0.106, n: 3 },
      { y: 1.7, cx: 0.036, rx: 0.12, rz: 0.114, n: 3 },
      { y: 1.76, cx: 0.03, rx: 0.108, rz: 0.108, n: 3 },
    ], { sides: 12, smooth: false, phase: 0.5, over: { color: shade(c.hard, 0.78) } });
    if (spec.western) b.rbox(-0.078, 1.68, 0, 0.056, 0.166, 0.151, 0.02, { color: c.gear });
    b.rbox(0.143, 1.706, 0, 0.022, 0.034, 0.17, 0.006, { color: WEB });
    b.block(0.155, 1.706, 0, 0.006, 0.014, 0.15, TEAM_LIGHT);
    b.mirror(() => {
      for (let i = 0; i < 3; i++) b.block(0.132, 1.61 + i * 0.018, 0.05, 0.03, 0.008, 0.035, { color: WEB });
      b.rbox(-0.01, 1.675, 0.132, 0.09, 0.09, 0.03, 0.012, { color: c.gear });
    });
    if (!spec.western) {
      b.rbox(0.03, 1.8, 0.118, 0.07, 0.04, 0.04, 0.008, { color: WEB });
      b.block(0.067, 1.8, 0.118, 0.006, 0.026, 0.026, { color: LENS, glow: 1.2 });
      b.rbox(0.0, 1.86, 0, 0.16, 0.014, 0.03, 0.004, { color: WEB });
      crownStripe(b, rings, 0.022, 1, 2);
      b.block(-0.144, 1.7, 0, 0.008, 0.022, 0.07, TEAM_LIGHT);
    }
  },

  // Marksman bot: brimmed hat, long single optic, shoulder poncho with a
  // ragged hem, cartridge bandolier, a long rifle case rising over one shoulder.
  sentinel(b, spec) {
    const c = spec.colors, L = spec.limb;
    const front = chestRig(b, spec, { harness: false });
    b.set({ bone: BONE.chest, color: c.gear });
    for (const z of [-0.085, 0.085]) pouch(b, front - 0.004, 1.3, z, 0.04, 0.12, 0.1, c.pouch);
    for (let i = 0; i < 5; i++) {
      b.tube([front + 0.012, 1.295, -0.036 + i * 0.018], [front + 0.012, 1.37, -0.036 + i * 0.018], 0.007, 0.007, { sides: 5, over: { color: BRASS } });
    }
    // Poncho over the shoulders with a ragged hem.
    const mantle = [
      { y: 1.615, rx: 0.085, rxb: 0.09, rz: 0.095 },
      { y: 1.555, rx: 0.125, rxb: 0.13, rz: 0.17, n: 2.2 },
      { y: 1.475, rx: 0.16, rxb: 0.165, rz: 0.315, n: 2.5 },
      { y: 1.459, rx: 0.166, rxb: 0.17, rz: 0.324, n: 2.5, color: c.gear },
      { y: 1.444, rx: 0.168, rxb: 0.171, rz: 0.332, n: 2.5, color: c.trim },
      { y: 1.435, rx: 0.169, rxb: 0.173, rz: 0.336, n: 2.5, color: c.gear },
      { y: 1.416, rx: 0.171, rxb: 0.175, rz: 0.343, n: 2.5 },
      { y: 1.405, rx: 0.172, rxb: 0.176, rz: 0.345, n: 2.6 },
    ];
    b.loft(mantle, { sides: 14, smooth: false, over: { color: c.cloak } });
    if (!spec.western) {
      b.mirror(() => {
        b.at(placement(0.149, 1.5, 0.087, -0.32, -0.14), () => {
          b.rbox(0, 0, 0, 0.026, 0.071, 0.169, 0.009, { color: c.hard });
          b.block(0.014, 0, 0, 0.01, 0.021, 0.13, { color: c.gear });
          b.block(0.02, 0, 0, 0.007, 0.01, 0.101, TEAM_LIGHT);
        });
      });
    } else {
      for (let i = -3; i <= 3; i++) {
        const z = 0.072 * i;
        b.at(placement(0.158 - 0.61 * z * z, 1.498, z, Math.PI / 4, -z * 1.2), () => {
          b.block(0, 0, 0, 0.007, 0.046, 0.046, { color: c.gear });
          b.block(0.005, 0, 0, 0.007, 0.022, 0.022, i % 2 ? { color: c.trim } : TEAM_CLOTH);
        });
      }
      for (let i = 0; i < 14; i++) {
        const a = ((i + 0.5) / 14) * Math.PI * 2;
        const r = ellipse(0.17, 0.34, a);
        const drop = 0.07 + 0.05 * ((i * 7) % 5) / 4;
        flap(b, a, r - 0.012, 1.41, 0.12, [[-0.05, 0], [0.05, 0], [0.012 * ((i % 3) - 1), -drop]], 0.012, { color: shade(c.cloak, i % 2 ? 0.84 : 0.94) });
      }
    }
    b.block(-0.178, 1.44, 0.09, 0.008, 0.022, 0.08, TEAM_LIGHT);
    if (!spec.western) b.block(0.174, 1.44, -0.1, 0.008, 0.022, 0.06, TEAM_LIGHT);
    // Soft rifle case slung across the back, its narrow end high over the support shoulder.
    const lo = [-0.215, 1.0, 0.17], hi = [-0.235, 1.86, -0.16];
    b.at(frameBetween(lo, hi), () => {
      b.rbox(0, 0.3, 0, 0.06, 0.6, 0.15, 0.02, { color: c.gear }, [1, 0.72]);
      b.rbox(0, 0.76, 0, 0.05, 0.32, 0.105, 0.016, { color: c.gear }, [1, 0.6]);
      b.rbox(-0.036, 0.3, 0, 0.022, 0.3, 0.1, 0.008, { color: c.pouch });
      b.block(0, 0.14, 0, 0.066, 0.022, 0.156, { color: WEB });
      b.block(0, 0.56, 0, 0.066, 0.022, 0.118, { color: WEB });
      b.rbox(0, 0.93, 0, 0.04, 0.03, 0.05, 0.006, { color: c.hard });
    });
    // Gaiters.
    b.mirror((side) => {
      b.set({ bone: sideBones(side).shin });
      b.loft([
        { y: 0.36, rx: 0.062 * L, rxb: 0.076 * L, rz: 0.07 * L, cz: HIP },
        { y: 0.24, rx: 0.06, rxb: 0.066, rz: 0.062, cz: HIP },
      ], { sides: 10, smooth: false, over: { color: c.cloak } });
    });
    // Brimmed hat, face wrap, rangefinder on the firing-side eye.
    b.set({ bone: BONE.head, color: c.cloak });
    if (!spec.western) {
      const rings = helmetRings(0.98);
      b.loft(rings, { sides: 12, over: { color: c.hard } });
      crownStripe(b, rings);
      b.rbox(0.119, 1.709, 0, 0.033, 0.074, 0.186, 0.011, { color: WEB });
      b.block(0.137, 1.715, -0.041, 0.004, 0.014, 0.069, TEAM_LIGHT);
    }
    b.loft([
      { y: 1.56, rx: 0.09, rxb: 0.1, rz: 0.1 },
      { y: 1.63, cx: 0.012, rx: 0.119, rxb: 0.1, rz: 0.113, color: c.gear },
      { y: 1.685, cx: 0.012, rx: 0.106, rxb: 0.098, rz: 0.097 },
    ], { sides: 10, over: { color: shade(c.cloak, 0.78) } });
    b.rbox(0.1, 1.712, -0.03, 0.034, 0.04, 0.1, 0.012, { color: GLASS });
    b.tube([0.07, 1.712, 0.05], [0.215, 1.712, 0.05], 0.025, 0.031, { sides: 8, over: { color: WEB } });
    b.tube([0.189, 1.712, 0.05], [0.218, 1.712, 0.05], 0.033, 0.032, { sides: 8, over: { color: c.trim } });
    b.tube([0.217, 1.712, 0.05], [0.221, 1.712, 0.05], 0.022, 0.022, { sides: 8, over: TEAM_LIGHT });
    b.rbox(0.09, 1.712, 0.086, 0.07, 0.03, 0.03, 0.006, { color: c.gear });
    b.rbox(0.13, 1.745, 0.05, 0.05, 0.016, 0.02, 0.004, { color: c.gear });
  },

  // Scavenger bot: ghost build, hood with round goggles and a beak filter, a
  // ruff of pointed flaps, a loot sack, mismatched salvage armour.
  vulture(b, spec) {
    const c = spec.colors, k = spec.bulk, L = spec.limb;
    const front = chestRig(b, spec, { harness: spec.western });
    b.set({ bone: BONE.chest, color: c.gear });
    pouch(b, front - 0.004, 1.3, -0.07, 0.04, 0.12, 0.09, c.pouch);
    pouch(b, front - 0.004, 1.31, 0.06, 0.03, 0.1, 0.06, shade(c.cloak, 0.7));
    // Ruff: a collar of pointed flaps over the shoulders.
    b.loft([
      { y: 1.6, rx: 0.09, rxb: 0.095, rz: 0.1 },
      { y: 1.545, rx: 0.125, rxb: 0.125, rz: 0.165 },
      { y: 1.515, rx: 0.13, rxb: 0.13, rz: 0.19 },
    ], { sides: 12, over: { color: shade(c.cloak, 0.8) } });
    if (!spec.western) {
      b.loft([
        { y: 1.442, rx: 0.148, rxb: 0.14, rz: 0.27, n: 3, color: c.gear },
        { y: 1.467, rx: 0.15, rxb: 0.148, rz: 0.268, n: 3 },
        { y: 1.535, rx: 0.14, rxb: 0.134, rz: 0.189, n: 3 },
        { y: 1.553, rx: 0.13, rxb: 0.123, rz: 0.168, n: 3 },
      ], { sides: 12, smooth: false, over: { color: c.hard } });
      b.mirror(() => b.at(placement(0.152, 1.483, 0.041, -0.47), () => b.block(0, 0, 0, 0.01, 0.019, 0.093, TEAM_LIGHT)));
    } else {
      for (let i = 0; i < 11; i++) {
        const a = ((i + 0.5) / 11) * Math.PI * 2;
        const r = ellipse(0.12, 0.17, a);
        const length = 0.15 + 0.05 * ((i * 3) % 4) / 3;
        flap(b, a, r, 1.545, 0.85, [[-0.055, 0.01], [0.055, 0.01], [0, -length]], 0.014, { color: shade(c.cloak, i % 2 ? 1 : 0.86) });
      }
    }
    b.block(-0.128 * k - 0.006, 1.4, 0, 0.012, 0.022, 0.09, TEAM_LIGHT);
    // Loot sack slung low across the back, with its strap over the chest.
    b.set({ bone: BONE.spine });
    b.at(frameBetween([-0.2, 1.06, -0.22], [-0.21, 1.14, 0.2]), () => {
      b.loft([
        { y: 0, rx: 0.05, rz: 0.05 },
        { y: 0.06, rx: 0.095, rz: 0.09 },
        { y: 0.3, rx: 0.105, rz: 0.1 },
        { y: 0.38, rx: 0.07, rz: 0.07 },
        { y: 0.42, rx: 0.03, rz: 0.03 },
        { y: 0.45, rx: 0.045, rz: 0.045 },
      ], { sides: 9, over: { color: c.cloak } });
      b.block(0, 0.4, 0, 0.07, 0.02, 0.07, { color: WEB });
    });
    b.set({ bone: BONE.chest });
    b.at(placement(0.132 * k + 0.004, 1.36, 0, 0.6, 0, 0), () => {
      b.block(0, 0, 0, 0.012, spec.western ? 0.44 : 0.274, 0.045, { color: WEB });
    });
    // Salvage armour: one rust pauldron on the firing side.
    b.at(frameBetween(SHOULDER, ELBOW), () => {
      b.set({ bone: sideBones(1).upper, color: c.hard });
      b.rbox(0, 0.04, -0.086 * L, 0.16, 0.17, 0.035, 0.014, null, [0.8, 1]);
      insignia(b, spec, 0.04, -0.086 * L - 0.019);
    });
    // Forearm wraps.
    b.mirror((side) => {
      b.at(frameBetween(ELBOW, WRIST), () => {
        b.set({ bone: sideBones(side).fore });
        for (const y of [0.06, 0.1, 0.14]) {
          b.loft([{ y: y - 0.014, rx: 0.06 * L }, { y: y + 0.014, rx: 0.058 * L }], { sides: 10, smooth: false, over: { color: c.cloak } });
        }
      });
    });
    // Belt trinkets.
    b.set({ bone: BONE.pelvis });
    for (const a of [-1.1, 0.9, 2.2]) facing(b, a, () => pouch(b, ellipse(0.114 * k, 0.2 * k, a) - 0.004, 0.955, 0, 0.05, 0.12, 0.09, a > 2 ? c.cloak : c.pouch));
    // Hood, round goggles, beak filter.
    b.set({ bone: BONE.head, color: c.cloak });
    const hood = [
      { y: 1.575, rx: 0.085, rxb: 0.112, rz: 0.108 },
      { y: 1.65, rx: 0.122, rxb: 0.136, rz: 0.13 },
      { y: 1.75, rx: 0.13, rxb: 0.14, rz: 0.13 },
      { y: 1.825, cx: -0.005, rx: 0.1, rxb: 0.115, rz: 0.1 },
      { y: 1.862, cx: -0.01, rx: 0.045, rxb: 0.06, rz: 0.05 },
    ];
    const face = (i, angle) => (i === 1 && Math.cos(angle) > 0.8 ? { color: BALACLAVA } : null);
    b.loft(hood, { sides: 16, paint: face, phase: 0.5 });
    b.mirror(() => {
      b.tube([0.1, 1.715, 0.043], [0.14, 1.715, 0.045], 0.03, 0.031, { sides: 8, over: { color: c.gear } });
      b.tube([0.134, 1.715, 0.045], [0.143, 1.715, 0.045], 0.034, 0.034, { sides: 8, over: { color: c.trim } });
      b.tube([0.143, 1.715, 0.045], [0.151, 1.715, 0.045], 0.028, 0.028, { sides: 8, over: { color: GLASS } });
      b.tube([0.151, 1.715, 0.045], [0.154, 1.715, 0.045], 0.017, 0.017, { sides: 8, over: TEAM_LIGHT });
      b.block(0.155, 1.725, 0.053, 0.004, 0.008, 0.01, { color: LENS, glow: 1.2 });
    });
    b.block(0.125, 1.715, 0, 0.02, 0.014, 0.03, { color: WEB });
    // Beak: a long respirator snout angled down, with a filter cap.
    b.at(frameBetween([0.09, 1.66, 0], [0.225, 1.585, 0], [0, 1, 0]), () => {
      b.loft([
        { y: 0, rx: 0.05, rz: 0.056, n: 2.4 },
        { y: 0.07, rx: 0.038, rz: 0.038, n: 2.4 },
        { y: 0.125, rx: 0.026, rz: 0.024 },
      ], { sides: 8, smooth: false, over: { color: c.gear } });
      b.tube([0, 0.12, 0], [0, 0.15, 0], 0.03, 0.026, { sides: 8, over: { color: STEEL } });
    });
    b.mirror(() => b.tube([0.08, 1.63, 0.04], [0.075, 1.63, 0.09], 0.026, 0.026, { sides: 6, over: { color: WEB } }));
    crownStripe(b, hood, 0.018, 2, 3);
    b.block(-0.14, 1.7, 0, 0.008, 0.02, 0.06, TEAM_LIGHT);
  },
};
