// The grenades as they are held up to the eye (throw-view.js) and as they fly (throwables.js). Each lies
// along X with its fuze at +X, the thumb's end of the hand; the lever runs down the side that faces the
// player and the ring hangs out to the fingers' side, where the other hand comes for it. The ring is a
// piece of its own. The frag is an M67: a smooth steel ball with a weld round its middle, a small fuze
// and a lever that follows the ball down.
import { ShapeBuilder, SURFACE, paintSurface, placement } from "../enemies/bodies/shape-builder.js";

// The frag's paint, wherever one is drawn: also on the floor (raid/drop-models.js) and in an opened case
// (raid/stash-models.js).
export const FRAG_PAINT = Object.freeze({ pink: 0xf27fb2, deep: 0xc94f88, white: 0xf6f1ee });

const pale = 0xb9c0b2, dark = 0x20262a, amber = 0xe0a03a, steel = 0xc4ccd6, metal = 0x7a828e;
const { pink, deep, white } = FRAG_PAINT;
const ENAMEL = [0.38, 0.06];
paintSurface(ENAMEL, pink, deep, white);
paintSurface(SURFACE.gunmetal, metal);
paintSurface(SURFACE.polymer, dark);
paintSurface(SURFACE.steel, steel, pale);

// From the shoulder of the body at `x`: the fuze, its cap, and the lever over the top and down the side.
function fuze(b, x, side) {
  b.prism([x, 0, 0], [x + 0.012, 0, 0], 0.0125, 0.0118, 12, 0, dark);
  b.prism([x + 0.012, 0, 0], [x + 0.021, 0, 0], 0.0095, 0.0088, 12, 0, metal);
  b.rbox(x + 0.0225, -0.006, 0, 0.0028, 0.03, 0.013, 0.001, { color: steel });
  // down from the cap to where it lies along the body
  const dx = -0.0245, dy = 0.0195 - side;
  b.at(placement(x + 0.0225 + dx / 2, -0.0195 + dy / 2, 0, 0, 0, Math.atan2(-dy, -dx)), () =>
    b.rbox(0, 0, 0, Math.hypot(dx, dy) + 0.003, 0.0026, 0.013, 0.001, { color: steel }));
  b.rbox(x - 0.031, -side, 0, 0.062, 0.0026, 0.013, 0.001, { color: steel });
  b.rbox(x - 0.03, -side - 0.0016, 0, 0.04, 0.0012, 0.005, 0.0005, { color: metal });
}

const BALL = 0.0325; // the radius of an M67, 64 mm across

// A mark painted on the ball: `along` it from the middle towards the fuze and `round` it (radians),
// `long` round and `wide` along, laid on in short pieces so that it keeps to the curve.
function mark(b, along, round, long, wide, color) {
  const radius = BALL * Math.cos(along), pieces = Math.max(1, Math.round(long / 0.004)), turn = long / radius / pieces;
  for (let i = 0; i < pieces; i++) {
    b.at(placement(0, 0, 0, round + (i - (pieces - 1) / 2) * turn), () => b.at(placement(0, 0, 0, 0, 0, along), () =>
      b.block(0, -BALL, 0, wide, 0.0007, (long / pieces) * 1.04, { color })));
  }
}

function m67(b, lever) {
  // Two halves pressed from sheet, welded round the middle.
  const rings = [], bands = 20;
  for (let i = 0; i <= bands; i++) {
    const at = -Math.PI / 2 + (i / bands) * Math.PI;
    if (i === bands / 2) for (const [y, r] of [[-0.0013, 0], [-0.0008, 0.0006], [0.0008, 0.0006], [0.0013, 0]]) rings.push({ y, rx: BALL + r, color: deep });
    else rings.push({ y: Math.sin(at) * BALL, rx: Math.max(0, Math.cos(at)) * BALL, color: pink });
  }
  rings[bands / 2 + 3].color = pink;
  b.at(placement(0, 0, 0, 0, 0, -Math.PI / 2), () => b.loft(rings, { sides: 28, capA: false, capB: false }));
  // what is stencilled on it, on both sides of the lever
  for (const side of [-1, 1]) {
    mark(b, 0.42, side * 1.02, 0.021, 0.0026, white);
    mark(b, 0.26, side * 1.02, 0.0145, 0.0026, white);
    mark(b, 0.1, side * 1.02, 0.018, 0.0026, white);
  }
  // the fuze: its thread, a cast neck, the housing the striker and the lever hang in
  b.prism([0.029, 0, 0], [0.0345, 0, 0], 0.0128, 0.0122, 18, 0, white);
  b.prism([0.0345, 0, 0], [0.0425, 0, 0], 0.0098, 0.0092, 16, 0, metal);
  b.rbox(0.0475, 0.0005, 0, 0.0125, 0.019, 0.0135, 0.0022, { color: metal });
  b.prism([0.0505, 0.0072, -0.0082], [0.0505, 0.0072, 0.0082], 0.0016, 0.0016, 8, 0, steel);
  if (!lever) return;
  // Over the top from its hinge, off the shoulder and down along the ball.
  const down = [[0.0535, 0.0095], [0.0562, 0.006], [0.0562, -0.006], [0.0525, -0.0125], [0.0405, -0.0225]];
  for (let i = 0; i <= 8; i++) {
    const at = 0.72 - (i / 8) * 1.42, radius = BALL + 0.0024 + (i === 8 ? 0.0016 : 0);
    down.push([Math.sin(at) * radius, -Math.cos(at) * radius]);
  }
  b.ribbon(down, 0.0068, 0.0013, { color: white });
  // the rib pressed into it to stiffen it
  b.ribbon(down.slice(4, -1).map(([x, y]) => { const k = 1 + 0.0012 / Math.hypot(x, y); return [x * k, y * k]; }), 0.002, 0.0009, { color: pink });
}

// Far enough out that the finger in the ring clears the lever and the other fingers the body.
export const RING_AT = { frag: [0.0465, -0.001, -0.028], flashbang: [0.0635, -0.001, -0.028] };

// `lever: false`: as it flies, the lever gone with the hand that let go of it.
export function grenadeGeometry(kind, { lever = true } = {}) {
  const b = new ShapeBuilder(false);
  if (kind === "frag") {
    m67(b, lever);
  } else {
    b.prism([-0.045, 0, 0], [0.045, 0, 0], 0.0225, 0.0225, 16, 0, pale);
    for (const x of [-0.05, 0.05]) b.prism([x - 0.0065, 0, 0], [x + 0.0065, 0, 0], 0.0262, 0.0262, 6, 0, dark);
    b.prism([0.034, 0, 0], [0.0405, 0, 0], 0.0232, 0.0232, 16, 0, amber);
    // the ports it bursts through
    for (let row = 0; row < 3; row++) for (let i = 0; i < 8; i++) b.at(placement(0, 0, 0, ((i + 0.5) / 8) * Math.PI * 2), () =>
      b.rbox(-0.029 + row * 0.0215, 0.0222, 0, 0.0135, 0.002, 0.007, 0.0006, { color: dark }));
    fuze(b, 0.0515, 0.031);
  }
  return b.build();
}

// Lies in the X-Z plane round its own middle, its pin towards +Z, where the fuze is.
export function ringGeometry(radius = 0.0145, wire = 0.0013) {
  const b = new ShapeBuilder(false), n = 14;
  b.set({ color: steel });
  const at = (i) => [Math.sin((i / n) * Math.PI * 2) * radius, 0, Math.cos((i / n) * Math.PI * 2) * radius];
  for (let i = 0; i < n; i++) b.prism(at(i), at(i + 1), wire, wire, 6, 0, steel);
  b.prism([0, 0, radius], [0, 0, radius + 0.02], wire * 0.9, wire * 0.9, 6, 0, steel);
  return b.build();
}
