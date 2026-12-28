// The echo posts: a call box off some works telephone line, bolted to a wall indoors. A slotted
// speaker, a dead dial, a hook with its receiver, and a conduit that runs up the wall and into it. It
// has been painted over with the wall it hangs on (src/world/indoor-spots.js has the coats), is lit
// like everything around it, has no light of its own and nothing on it moves: it is found by looking
// at the wall.
//
// One material (stash-models.js: colour and finish travel with the vertices), one mesh for all of them.
import { Mesh } from "../vendor/three-r180.js";
import { createBuilder, lootPaint, stashGeometry } from "./stash-models.js";

const ENAMEL = [0.52, 0.12, 0], WORN = [0.7, 0.05, 0], METAL = [0.42, 0.75, 0], MATTE = [0.88, 0, 0], BAKELITE = [0.45, 0, 0];
const DARK = [0.012, 0.014, 0.016], SHELL = [0.02, 0.022, 0.024], ZINC = [0.24, 0.25, 0.25], CARD = [0.36, 0.35, 0.31];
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
  b.bar("z", x1 - 0.022, -0.02, 0.009, D, D + 0.006, ZINC, METAL, 10);
  b.box(x1 - 0.0235, -0.026, D + 0.006, x1 - 0.0205, -0.014, D + 0.0066, DARK, MATTE);
  // speaker: seven slots in a plate
  b.box(-0.112, 0.045, D, 0.052, 0.19, D + 0.005, trim, WORN, 0.002);
  for (let i = 0; i < 7; i++) b.box(-0.098, 0.06 + i * 0.0175, D + 0.0045, 0.038, 0.0675 + i * 0.0175, D + 0.0056, DARK, MATTE);
  // a gauge that reads nothing, its needle on the pin
  b.bar("z", -0.03, -0.045, 0.047, D, D + 0.012, trim, WORN, 20);
  b.bar("z", -0.03, -0.045, 0.039, D + 0.0115, D + 0.0125, CARD, WORN, 20);
  for (let i = 0; i < 7; i++) {
    const turn = -1.1 + i * 0.367;
    b.at(-0.03, -0.045, D + 0.0127, () => b.box(-0.0011, 0.026, 0, 0.0011, 0.034, 0.0005, DARK, MATTE), [0, 0, -turn]);
  }
  b.at(-0.03, -0.045, D + 0.0131, () => b.box(-0.0009, -0.006, 0, 0.0009, 0.03, 0.0005, DARK, MATTE), [0, 0, 1.18]);
  b.bar("z", -0.03, -0.045, 0.0045, D + 0.0125, D + 0.0155, ZINC, METAL, 8);
  // two push buttons and a stamped plate without a word on it
  for (const [i, x] of [-0.085, -0.055].entries()) {
    b.bar("z", x, -0.155, 0.0125, D, D + 0.004, ZINC, METAL, 12);
    b.bar("z", x, -0.155, 0.009, D + 0.004, D + (i ? 0.009 : 0.0065), SHELL, BAKELITE, 12);
  }
  b.box(-0.03, -0.172, D, 0.055, -0.138, D + 0.0018, ZINC, [0.55, 0.5, 0], 0.001);
  for (const [i, end] of [0.044, 0.03, 0.038].entries()) b.box(-0.02, -0.148 - i * 0.008, D + 0.0016, end, -0.1455 - i * 0.008, D + 0.0022, DARK, MATTE);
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

export const ECHO_MARK = 0.075; // metres off the wall the ring for F sits: on the face of the case

// The wall's paint a little dirtier, and a darker one for the edges.
const COAT = [0.44, 0.452, 0.425];
const over = (coat) => ({ skin: coat.map((c) => c * 0.86 + 0.014), trim: coat.map((c) => c * 0.5 + 0.01) });

// posts: [{ at: [x, y, z] on the wall, out: [x, z] away from it, coat: its paint }]. One mesh, standing still.
export function createEchoBoxes(posts) {
  const b = createBuilder();
  for (const { at, out, coat = COAT } of posts) b.at(at[0], at[1], at[2], () => callBox(b, over(coat)), [0, Math.atan2(out[0], out[1]), 0]);
  const mesh = new Mesh(stashGeometry(b.data()), lootPaint());
  mesh.name = "echo-boxes";
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
