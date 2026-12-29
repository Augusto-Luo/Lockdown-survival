// The echo posts, three kinds of the same thing: a call box off some works telephone line bolted to a
// wall, the same maker's module set into a control desk, and its unit let into the face of a cabinet or
// a crane's leg. Each has a dead dial, a card without a word on it and a socket the size of a time core,
// dark until one is in it. It has been painted over with whatever it is part of (src/world/indoor-spots.js
// has the coats), is lit like everything around it and has no light of its own.
//
// One material (stash-models.js: colour and finish travel with the vertices), one mesh for all of them.
// What comes and goes on them (the light in the socket, the glint, the picture) is echo-posts.js.
import { Mesh } from "../vendor/three-r180.js";
import { createBuilder, lootPaint, stashGeometry } from "./stash-models.js";

const ENAMEL = [0.52, 0.12, 0], WORN = [0.7, 0.05, 0], METAL = [0.42, 0.75, 0], MATTE = [0.88, 0, 0], BAKELITE = [0.45, 0, 0];
const DARK = [0.012, 0.014, 0.016], SHELL = [0.02, 0.022, 0.024], ZINC = [0.24, 0.25, 0.25], CARD = [0.36, 0.35, 0.31];

// ------------------------------------------------------------------ parts they share

export const SOCKET = 0.052; // metres from its middle to its wall: a time core goes in end first
const COLLAR = 0.03; // how far it stands out

// An eight-sided collar round a dark floor, on a face at z.
function socket(b, x, y, z) {
  const inner = SOCKET, outer = SOCKET + 0.017, lip = z + COLLAR, count = 8;
  const at = (r, i, h) => { const t = ((i + 0.5) / count) * Math.PI * 2; return [x + Math.cos(t) * r, y + Math.sin(t) * r, h]; };
  for (let i = 0; i < count; i++) {
    const j = i + 1;
    b.polygon([at(outer, i, z - 0.004), at(outer, j, z - 0.004), at(outer, j, lip - 0.005), at(outer, i, lip - 0.005)], ZINC, METAL);
    b.polygon([at(outer, i, lip - 0.005), at(outer, j, lip - 0.005), at(outer - 0.005, j, lip), at(outer - 0.005, i, lip)], ZINC, METAL);
    b.polygon([at(outer - 0.005, i, lip), at(outer - 0.005, j, lip), at(inner, j, lip), at(inner, i, lip)], ZINC, METAL);
    b.polygon([at(inner, i, lip), at(inner, j, lip), at(inner, j, z), at(inner, i, z)], SHELL, BAKELITE);
  }
  b.polygon(Array.from({ length: count }, (_, i) => at(inner, i, z + 0.0008)), DARK, MATTE);
  for (let i = 0; i < 4; i++) b.at(x, y, z, () => b.box(inner - 0.012, -0.006, 0, inner + 0.001, 0.006, COLLAR - 0.004, ZINC, METAL, 0.002), [0, 0, (i / 4) * Math.PI * 2]);
}

// A gauge that reads nothing, its needle on the pin.
function dial(b, x, y, z, r, trim) {
  b.bar("z", x, y, r, z, z + 0.012, trim, WORN, 20);
  b.bar("z", x, y, r * 0.83, z + 0.0115, z + 0.0125, CARD, WORN, 20);
  for (let i = 0; i < 7; i++) b.at(x, y, z + 0.0127, () => b.box(-0.0011, r * 0.55, 0, 0.0011, r * 0.72, 0.0005, DARK, MATTE), [0, 0, 1.1 - i * 0.367]);
  b.at(x, y, z + 0.0131, () => b.box(-0.0009, -0.006, 0, 0.0009, r * 0.64, 0.0005, DARK, MATTE), [0, 0, 1.18]);
  b.bar("z", x, y, 0.0045, z + 0.0125, z + 0.0155, ZINC, METAL, 8);
}

// A stamped plate without a word on it.
function card(b, x0, y0, x1, y1, z) {
  b.box(x0, y0, z, x1, y1, z + 0.0018, ZINC, [0.55, 0.5, 0], 0.001);
  const lines = Math.max(1, Math.floor((y1 - y0 - 0.008) / 0.008));
  for (let i = 0; i < lines; i++) b.box(x0 + 0.008, y1 - 0.0085 - i * 0.008, z + 0.0016, x1 - 0.008 - ((i * 7) % 3) * 0.006, y1 - 0.006 - i * 0.008, z + 0.0022, DARK, MATTE);
}

function button(b, x, y, z, pressed) {
  b.bar("z", x, y, 0.0125, z, z + 0.004, ZINC, METAL, 12);
  b.bar("z", x, y, 0.009, z + 0.004, z + (pressed ? 0.0065 : 0.009), SHELL, BAKELITE, 12);
}

const screw = (b, x, y, z, r = 0.007) => b.bar("z", x, y, r, z - 0.002, z + 0.004, ZINC, METAL, 6);

// ------------------------------------------------------------------ on a wall

const W = 0.17, H = 0.25, D = 0.066; // half the width and height of the case, and how far it stands out

// In the wall's frame: x to the right of whoever faces it, y up, z out of the wall.
function callBox(b, { skin, trim }) {
  // back plate with its four bolts, case, and a drip edge over it
  b.box(-W - 0.025, -H - 0.025, -0.012, W + 0.025, H + 0.025, 0.012, trim, WORN, 0.004);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.bar("z", sx * (W + 0.012), sy * (H + 0.012), 0.008, 0.01, 0.019, ZINC, METAL, 6);
  b.box(-W, -H, 0.01, W, H, D, skin, ENAMEL, 0.012);
  b.box(-W - 0.012, H - 0.006, 0.01, W + 0.012, H + 0.012, D + 0.018, trim, WORN, 0.005);
  // the door of it: a seam all round, two hinges, a lock
  const x0 = -W + 0.02, x1 = W - 0.02, y0 = -H + 0.02, y1 = H - 0.028;
  for (const [a, c, d, e] of [[x0, y0, x1, y0 + 0.003], [x0, y1 - 0.003, x1, y1], [x0, y0, x0 + 0.003, y1], [x1 - 0.003, y0, x1, y1]])
    b.box(a, c, D - 0.002, d, e, D + 0.0006, DARK, MATTE);
  for (const y of [y0 + 0.06, y1 - 0.06]) b.bar("y", x0 - 0.006, D + 0.003, 0.007, y - 0.022, y + 0.022, ZINC, METAL, 8);
  b.bar("z", x1 - 0.022, 0.05, 0.009, D, D + 0.006, ZINC, METAL, 10);
  b.box(x1 - 0.0235, 0.044, D + 0.006, x1 - 0.0205, 0.056, D + 0.0066, DARK, MATTE);
  // speaker: seven slots in a plate
  b.box(-0.112, 0.045, D, 0.052, 0.19, D + 0.005, trim, WORN, 0.002);
  for (let i = 0; i < 7; i++) b.box(-0.098, 0.06 + i * 0.0175, D + 0.0045, 0.038, 0.0675 + i * 0.0175, D + 0.0056, DARK, MATTE);
  dial(b, -0.098, -0.02, D, 0.036, trim);
  socket(b, 0.036, -0.082, D);
  for (const [i, x] of [-0.116, -0.086].entries()) button(b, x, -0.098, D, !i);
  card(b, -0.128, -0.172, -0.062, -0.138, D);
  // the receiver on its hook at the right side, its cord hanging into the case
  const rx = W + 0.034, rz = 0.036;
  b.box(W - 0.002, 0.058, rz - 0.012, rx + 0.014, 0.068, rz + 0.012, ZINC, METAL, 0.002);
  b.box(rx - 0.013, -0.078, rz - 0.012, rx + 0.013, 0.1, rz + 0.014, SHELL, BAKELITE, 0.008);
  for (const y of [-0.088, 0.108]) {
    b.box(rx - 0.021, y - 0.026, rz - 0.018, rx + 0.021, y + 0.026, rz + 0.02, SHELL, BAKELITE, 0.012);
    b.bar("z", rx, y, 0.018, rz + 0.018, rz + 0.032, SHELL, BAKELITE, 14, 0.9);
  }
  let from = [rx, -0.112, rz];
  for (let i = 1; i <= 10; i++) {
    const t = i / 10, to = [rx + (W - 0.05 - rx) * t, -0.112 - Math.sin(t * Math.PI) * 0.15 - 0.138 * t, rz];
    cord(b, from, to);
    from = to;
  }
  // conduit: out of the top, up the wall, held by two saddles, and round a box into it
  b.bar("y", -0.09, 0.028, 0.02, H + 0.01, H + 0.034, ZINC, METAL, 12);
  b.bar("y", -0.09, 0.028, 0.0125, H + 0.03, 0.86, trim, WORN, 10);
  for (const y of [0.42, 0.7]) {
    b.box(-0.124, y - 0.011, -0.004, -0.056, y + 0.011, 0.004, ZINC, METAL, 0.001);
    b.box(-0.107, y - 0.011, 0.002, -0.073, y + 0.011, 0.044, ZINC, METAL, 0.006);
  }
  b.box(-0.14, 0.85, -0.012, -0.04, 0.95, 0.05, trim, WORN, 0.006);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.bar("z", -0.09 + sx * 0.037, 0.9 + sy * 0.037, 0.0045, 0.048, 0.053, ZINC, METAL, 6);
}

function cord(b, [x0, y0, z0], [x1, y1]) {
  const length = Math.hypot(x1 - x0, y1 - y0), turn = Math.atan2(-(x1 - x0), y1 - y0);
  b.at(x0, y0, z0, () => b.bar("y", 0, 0, 0.0045, -0.001, length + 0.001, SHELL, MATTE, 6), [0, 0, turn]);
}

// ------------------------------------------------------------------ in a desk

const DESK = { w: 0.16, front: 0.105, back: -0.105, low: 0.062, high: 0.148 }; // half its width; along z; its front and back edge over the desk
const SLOPE = Math.atan2(DESK.high - DESK.low, DESK.front - DESK.back);
const FACE = [0, (DESK.high + DESK.low) / 2, 0]; // the middle of its sloping face
const LEAN = SLOPE - Math.PI / 2; // turns the frame of a wall onto that face

// In the desk's frame: x to the right of whoever sits at it, y up, z towards them. The foot goes well
// into the desk, whose top may itself slope.
function deskModule(b, { skin, trim }) {
  const { w, front, back, low, high } = DESK, foot = -0.07, half = Math.hypot(high - low, front - back) / 2;
  // a flange round it, then the wedge: two cheeks, front, back and the face
  b.box(-w - 0.014, foot, back - 0.014, w + 0.014, 0.006, front + 0.014, trim, WORN, 0.004);
  const side = [[front, foot], [front, low - 0.006], [front - 0.006, low], [back + 0.006, high], [back, high - 0.004], [back, foot]];
  for (const s of [-1, 1]) {
    const cheek = side.map(([z, y]) => [s * w, y, z]);
    b.polygon(s > 0 ? cheek : cheek.reverse(), skin, ENAMEL);
  }
  side.forEach(([z0, y0], i) => {
    const [z1, y1] = side[(i + 1) % side.length];
    b.polygon([[-w, y0, z0], [w, y0, z0], [w, y1, z1], [-w, y1, z1]], i === 1 || i === 3 ? trim : skin, ENAMEL);
  });
  b.at(...FACE, () => {
    // the face plate, its screws, and what is on it
    b.box(-w + 0.008, -half + 0.012, -0.004, w - 0.008, half - 0.012, 0.004, trim, WORN, 0.003);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(b, sx * (w - 0.02), sy * (half - 0.022), 0.004, 0.0055);
    socket(b, 0.058, 0, 0.004);
    dial(b, -0.083, 0.034, 0.004, 0.034, skin);
    for (let i = 0; i < 3; i++) { // toggles, all down
      const x = -0.113 + i * 0.03;
      b.bar("z", x, -0.034, 0.008, 0.004, 0.01, ZINC, METAL, 6);
      b.at(x, -0.034, 0.01, () => b.bar("z", 0, 0, 0.0028, 0, 0.018, ZINC, METAL, 8, 1.25), [0.45, 0, 0]);
    }
    card(b, -0.118, -0.072, -0.048, -0.054, 0.004);
  }, [LEAN, 0, 0]);
  // a guard rail over the top edge, and the lead that goes down behind it into the desk
  for (const s of [-1, 1]) b.bar("y", s * (w - 0.03), back + 0.012, 0.005, high - 0.012, high + 0.026, ZINC, METAL, 8);
  b.bar("x", high + 0.026, back + 0.012, 0.006, -w + 0.022, w - 0.022, ZINC, METAL, 8);
  b.bar("y", -0.07, back - 0.014, 0.011, foot, 0.075, SHELL, BAKELITE, 10);
  b.box(-0.09, 0.066, back - 0.028, -0.05, 0.094, back + 0.004, ZINC, METAL, 0.004);
}

// ------------------------------------------------------------------ in a cabinet

const PW = 0.19, PH = 0.145, PD = 0.016; // half the width and height of the unit, and how far its plate stands out

function panelUnit(b, { skin, trim }) {
  // the frame it is let into, its plate, four screws
  b.box(-PW - 0.012, -PH - 0.012, -0.02, PW + 0.012, PH + 0.012, 0.006, trim, WORN, 0.003);
  b.box(-PW, -PH, -0.01, PW, PH, PD, skin, ENAMEL, 0.004);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(b, sx * (PW - 0.014), sy * (PH - 0.016), PD, 0.006);
  // a handle down either side
  for (const s of [-1, 1]) {
    const x = s * (PW - 0.036);
    b.bar("y", x, PD + 0.034, 0.0065, -0.088, 0.088, ZINC, METAL, 10);
    for (const y of [-0.08, 0.08]) b.bar("z", x, y, 0.0065, PD, PD + 0.034, ZINC, METAL, 10);
  }
  // a darker field, and on it the socket, the dial, two buttons, slots and the card
  b.box(-0.132, -PH + 0.026, PD - 0.002, 0.132, PH - 0.026, PD + 0.003, trim, WORN, 0.002);
  const z = PD + 0.003;
  socket(b, 0.052, 0.006, z);
  dial(b, -0.072, 0.054, z, 0.036, skin);
  for (const [i, x] of [-0.094, -0.064].entries()) button(b, x, -0.014, z, i);
  for (let i = 0; i < 4; i++) b.box(-0.112, -0.052 - i * 0.012, z - 0.001, -0.032, -0.046 - i * 0.012, z + 0.001, DARK, MATTE);
  card(b, 0.012, -0.108, 0.092, -0.082, z);
}

// ------------------------------------------------------------------ all of them

// In the thing's own frame. slot: where the socket's mouth is; lens: its floor; lean: how far the face
// it is in is turned back from upright; edge: a bright metal edge that can catch the light.
const lying = (x, y, z) => [FACE[0] + x, FACE[1] + y * Math.cos(LEAN) - z * Math.sin(LEAN), FACE[2] + y * Math.sin(LEAN) + z * Math.cos(LEAN)];
export const BODIES = {
  wall: { build: callBox, slot: [0.036, -0.082, D + COLLAR], lens: [0.036, -0.082, D + 0.004], lean: 0, edge: [W - 0.03, H + 0.012, D + 0.02] },
  desk: { build: deskModule, slot: lying(0.058, 0, 0.004 + COLLAR), lens: lying(0.058, 0, 0.008), lean: LEAN, edge: [0.06, DESK.high + 0.032, DESK.back + 0.014] },
  panel: { build: panelUnit, slot: [0.052, 0.006, PD + 0.003 + COLLAR], lens: [0.052, 0.006, PD + 0.007], lean: 0, edge: [PW - 0.036, 0.07, PD + 0.042] },
};
export const bodyOf = (post) => BODIES[post.body] || BODIES.wall;

/** A point of a post's own frame out in the world. */
export function onPost({ at, out }, [x, y, z]) {
  return [at[0] + out[1] * x + out[0] * z, at[1] + y, at[2] - out[0] * x + out[1] * z];
}

// The paint it is over, a little dirtier, and a darker one for the edges.
const COAT = [0.44, 0.452, 0.425];
const over = (coat) => ({ skin: coat.map((c) => c * 0.86 + 0.014), trim: coat.map((c) => c * 0.5 + 0.01) });

/**
 * The furniture's paint under the daylight the map's own surfaces get in its rooms (roomSun:
 * src/campus-weather/room-sun.js, the live one): without it a post stands dark on a bright console.
 */
export function echoPaint(roomSun) {
  const plain = lootPaint(), paint = plain.clone();
  paint.name = "echo-post";
  paint.onBeforeCompile = (shader, renderer) => {
    plain.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, roomSun.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRoomAt, vRoomNormal;")
      .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
        vRoomAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vRoomNormal = inverseTransformDirection(transformedNormal, viewMatrix);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vRoomAt, vRoomNormal;${roomSun.glsl}`)
      .replace("#include <lights_fragment_begin>", "cwRoom(vRoomAt, normalize(vRoomNormal));\n#include <lights_fragment_begin>")
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
          iblIrradiance = iblIrradiance * cwDayFill + cwDay;
        #endif
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          radiance *= mix(1.0, 0.35, cwIndoors);
        #endif`);
  };
  paint.customProgramCacheKey = () => "echo-post";
  return paint;
}

// posts: [{ body, at: [x, y, z] on the thing, out: [x, z] away from it, coat: its paint }]. One mesh, standing still.
export function createEchoBoxes(posts, paint = lootPaint()) {
  const b = createBuilder();
  for (const post of posts) b.at(...post.at, () => bodyOf(post).build(b, over(post.coat || COAT)), [0, Math.atan2(post.out[0], post.out[1]), 0]);
  const mesh = new Mesh(stashGeometry(b.data()), paint);
  mesh.name = "echo-boxes";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
