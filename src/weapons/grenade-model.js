// The grenades as they are held up to the eye (throw-view.js). Each lies along X with its fuze at +X,
// the thumb's end of the hand; the lever runs down the side that faces the player and the ring hangs
// out to the fingers' side, where the other hand comes for it. The ring is a piece of its own.
import { ShapeBuilder, SURFACE, paintSurface, placement } from "../enemies/bodies/shape-builder.js";

const iron = 0x4a5630, cast = 0x2f3822, pale = 0xb9c0b2, dark = 0x20262a, lime = 0xa8e63a, amber = 0xe0a03a, steel = 0xc4ccd6, metal = 0x7a828e;
paintSurface(SURFACE.gunmetal, iron, cast, metal);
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

export const RING_AT = { frag: [0.0465, -0.001, -0.02], flashbang: [0.0635, -0.001, -0.02] };

export function grenadeGeometry(kind) {
  const b = new ShapeBuilder(false);
  if (kind === "frag") {
    b.set({ color: cast });
    b.ball(0, 0, 0, 0.034, 0.0325, 0.0325, { sides: 14, bands: 9 });
    // cast squares, smaller towards the poles
    for (const [radius, x, tilt, size] of [[0.0215, -0.0245, 0.85, 0.7], [0.0318, -0.009, 0.27, 1], [0.0318, 0.009, -0.27, 1], [0.0215, 0.0245, -0.85, 0.7]]) {
      for (let i = 0; i < 8; i++) b.at(placement(0, 0, 0, (i / 8) * Math.PI * 2), () => b.at(placement(x, radius, 0, 0, 0, tilt), () =>
        b.rbox(0, 0, 0, 0.0145, 0.005, 0.0205 * size, 0.0018, { color: iron })));
    }
    b.prism([0.029, 0, 0], [0.036, 0, 0], 0.0155, 0.015, 12, 0, lime);
    fuze(b, 0.034, 0.039);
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
