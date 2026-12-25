// Garrison security robots: hard modular shells over a black mechanical frame.
//
// Every grade is the same chassis (sensor head on a neck joint, slab chest and
// back module, ball joints, forearm and shin shells, block feet) dressed by a
// spec: paint scheme, bulk, head, and the accessories that make a grade
// readable at range. Sizes grow by bulkier shells, crests and back units; the
// joints stay on the shared rig.
import { FOREARM, REST, UPPER_ARM, BONE, sideBones } from "./rig.js";
import { frameBetween, placement, shade } from "./shape-builder.js";

const MECH = 0x15171b; // frame, struts, soles
const JOINT = 0x2b3038; // ball joints and hinges
const STEEL = 0x8d939b; // piston rods, bare metal

const SHOULDER = [0, REST.shoulderY, REST.shoulderZ];
const ELBOW = [0, REST.elbowY, REST.elbowZ];
const WRIST = [0, REST.wristY, REST.wristZ];
const HAND_END = [0, 2 * REST.wristY - REST.elbowY, 2 * REST.wristZ - REST.elbowZ];
const HIP = REST.hipZ;

// Paint schemes. `paint` is the saturated shell colour, `second` the armour
// slab colour, `trim` the painted graphics, `light` the emissive indicators.
const VERMILION = { paint: 0xd8421c, second: 0x3a3f47, trim: 0xece6d6, light: 0xffb347, glow: 1 };
export const ROBOT_SPECS = Object.freeze({
  scav: {
    palette: { paint: 0xa9573a, second: 0x7b7f76, trim: 0xb9b29d, light: 0xff9838, glow: 0.7 },
    bulk: 0.92, limb: 0.9, head: "scout", stripped: true,
  },
  raider: { palette: VERMILION, bulk: 1, limb: 1, head: "box" },
  heavy: {
    palette: { ...VERMILION, trim: 0xf2c21a },
    bulk: 1.2, limb: 1.22, head: "bunker", slabs: true,
  },
  guard: {
    palette: { ...VERMILION, second: 0xe6e1d2, light: 0xfff1d0 },
    bulk: 1.04, limb: 1.05, head: "box", riot: true,
  },
  elite: {
    palette: { paint: 0xe6e3d8, second: 0x23262c, trim: 0xff2d78, light: 0xff2d78, glow: 1.25 },
    bulk: 1.08, limb: 1.08, head: "wedge", pylons: true, mast: true,
  },
  boss: {
    palette: { paint: 0x2b2e36, second: 0xe0a312, trim: 0xe0a312, light: 0xff3b24, glow: 1.5, sheen: 0.3 },
    bulk: 1.3, limb: 1.3, head: "crown", towers: true, reactor: true, skirts: true,
  },
});

const accentInk = (spec) => ({ color: spec.palette.second, glow: spec.palette.sheen || 0 });

export function buildRobot(b, spec) {
  const { paint, second, trim, light } = spec.palette;
  const glow = spec.palette.glow;
  const k = spec.bulk, L = spec.limb;
  const lamp = (g = 2.4) => ({ color: light, glow: g * glow });
  // Second paint colour; `sheen` keeps it readable in unlit rooms (the boss's gold).
  const accent = accentInk(spec);
  const dark = shade(paint, 0.72);

  // --- pelvis ---------------------------------------------------------------
  b.set({ bone: BONE.pelvis, color: MECH, glow: 0, team: 0 });
  b.rbox(0, 0.895, 0, 0.17, 0.15, 0.25 * k, 0.025);
  b.rbox(0, 0.985, 0, 0.19 * k, 0.04, 0.275 * k, 0.012, { color: JOINT });
  b.rbox(0.088, 0.885, 0, 0.04, 0.16, 0.12 * k, 0.012, { color: paint }, [1, 1.35]);
  b.rbox(-0.088, 0.9, 0, 0.035, 0.12, 0.17 * k, 0.01, { color: spec.stripped ? MECH : dark });
  b.block(0.11, 0.93, 0, 0.006, 0.018, 0.07 * k, { color: trim });
  if (spec.skirts) {
    // Layered tassets hang from the waist ring: front, back and both flanks.
    for (const [x, tilt] of [[0.125, -0.22], [-0.125, 0.22]]) {
      b.at(placement(x, 0.97, 0, 0, 0, tilt), () => {
        b.rbox(0, -0.07, 0, 0.03, 0.16, 0.22, 0.01, { color: paint });
        b.rbox(0.006 * Math.sign(x), -0.15, 0, 0.03, 0.14, 0.17, 0.01, accent);
        b.block(0.018 * Math.sign(x), -0.06, 0, 0.006, 0.02, 0.12, lamp(1.6));
      });
    }
  }

  // --- waist: bellows spine and pistons ---------------------------------------
  b.set({ bone: BONE.spine, color: MECH });
  const bellows = [];
  for (let i = 0; i < 5; i++) {
    const y = 0.985 + i * 0.05, wide = i % 2 === 0;
    const r = (wide ? 0.076 : 0.062) * Math.sqrt(k);
    bellows.push({ y, rx: r, rz: r * 1.25 }, { y: y + 0.05, rx: r, rz: r * 1.25 });
  }
  b.loft(bellows, { sides: 10, smooth: false, over: { color: MECH } });
  b.mirror(() => {
    b.tube([-0.035, 1.0, 0.105 * k], [-0.02, 1.22, 0.125 * k], 0.013, 0.013, { sides: 6, over: { color: STEEL } });
    b.tube([-0.035, 0.99, 0.105 * k], [-0.03, 1.09, 0.114 * k], 0.02, 0.02, { sides: 6, over: { color: JOINT } });
  });
  if (!spec.stripped) b.rbox(0.07 * Math.sqrt(k), 1.1, 0, 0.03, 0.13, 0.13 * k, 0.01, { color: paint }, [1, 1.2]);

  // --- chest slab -------------------------------------------------------------
  b.set({ bone: BONE.chest, color: paint });
  const cz = 0.44 * k, cf = 0.015 + 0.13 * Math.sqrt(k); // chest width and front face x
  const cback = 0.015 - 0.13 * Math.sqrt(k);
  b.rbox(0.015, 1.4, 0, cf - cback, 0.28, cz, 0.032, null, [1, 0.94]);
  b.rbox(0.015, 1.245, 0, (cf - cback) * 0.9, 0.07, cz * 0.8, 0.014, { color: MECH });
  b.rbox(0, 1.548, 0, 0.16, 0.035, 0.2 * k, 0.01, { color: JOINT });
  // Painted graphics: a broad stripe, a row of bar marks and an indicator.
  b.block(cf, 1.405, -0.115 * k, 0.008, 0.19, 0.04 * k, { color: trim });
  if (!spec.stripped) b.block(cf, 1.405, -0.063 * k, 0.008, 0.19, 0.012 * k, { color: trim });
  [0.05, 0.03, 0.06, 0.04].forEach((h, i) => {
    b.block(cf, 1.44 + h / 2, (0.075 + i * 0.026) * k, 0.008, h, 0.014 * k, { color: MECH });
  });
  for (let i = 0; i < 3; i++) b.block(cf, 1.33 + i * 0.024, 0.115 * k, 0.008, 0.011, 0.1 * k, { color: MECH });
  b.block(cf, 1.485, 0, 0.008, 0.02, 0.045, lamp());
  if (spec.stripped) {
    // A replaced panel in primer grey and an open service bay.
    b.rbox(cf - 0.004, 1.37, 0.1 * k, 0.02, 0.15, 0.16 * k, 0.006, accent);
    b.block(cf, 1.34, -0.03, 0.008, 0.07, 0.06, { color: MECH });
  }
  if (spec.slabs) {
    // Add-on armour: an angled glacis over the chest and a belly plate.
    b.at(placement(cf + 0.012, 1.42, 0, 0, 0, -0.12), () => {
      b.rbox(0, 0, 0, 0.035, 0.2, cz * 0.86, 0.012, accent);
      for (const z of [-0.13, 0.13]) {
        b.at(placement(0.019, 0.02, z * k, z > 0 ? -0.6 : 0.6, 0, 0), () => {
          for (let i = 0; i < 3; i++) b.block(0, -0.05 + i * 0.045, 0, 0.006, 0.022, 0.11, { color: trim });
        });
      }
    });
    b.rbox(cf - 0.01, 1.255, 0, 0.05, 0.1, cz * 0.6, 0.012, accent);
  }
  if (spec.reactor) {
    // Chest core: a lit diamond in a gold bezel.
    b.at(placement(cf, 1.41, 0, Math.PI / 4, 0, 0), () => {
      b.rbox(0, 0, 0, 0.03, 0.15, 0.15, 0.01, accent);
      b.block(0.014, 0, 0, 0.008, 0.085, 0.085, lamp(3));
    });
    b.mirror(() => b.block(cf, 1.5, 0.15 * k, 0.008, 0.016, 0.1, lamp(2)));
  }

  // --- back module --------------------------------------------------------------
  const bx = cback - 0.045;
  b.rbox(bx, 1.395, 0, 0.11, 0.25, 0.32 * k, 0.022, { color: MECH });
  if (!spec.stripped) {
    b.rbox(bx - 0.052, 1.4, 0, 0.022, 0.2, 0.22 * k, 0.008, { color: paint });
    for (const z of [-0.05, 0.05]) b.block(bx - 0.064, 1.385, z * k, 0.006, 0.11, 0.022, { color: MECH });
    b.block(bx - 0.064, 1.475, 0, 0.006, 0.016, 0.1 * k, lamp(1.8));
  } else {
    // Cover missing: cable runs over the bare module.
    b.tube([bx - 0.05, 1.3, -0.08], [bx - 0.06, 1.5, 0.02], 0.012, 0.012, { sides: 5, over: { color: STEEL } });
    b.tube([bx - 0.05, 1.3, 0.07], [bx - 0.058, 1.48, 0.09], 0.012, 0.012, { sides: 5, over: { color: JOINT } });
    b.block(bx - 0.056, 1.45, -0.07, 0.006, 0.014, 0.04, lamp(1.4));
  }
  if (spec.pylons) {
    // Shoulder pylons: tall fins standing on the chest corners, lit at the tip.
    b.mirror(() => {
      b.at(placement(-0.02, 1.52, 0.2 * k, 0.2, 0, 0), () => {
        b.rbox(0, 0.02, 0, 0.17, 0.05, 0.07, 0.012, accent);
        b.extrude([[-0.075, 0.03], [0.07, 0.03], [0.03, 0.3], [-0.06, 0.36]], 0.045, { color: paint });
        b.extrude([[-0.064, 0.3], [0.02, 0.26], [0.024, 0.3], [-0.062, 0.362]], 0.05, lamp(3));
        b.block(-0.005, 0.15, 0.024, 0.05, 0.14, 0.006, { color: trim });
        b.block(-0.005, 0.15, -0.024, 0.05, 0.14, 0.006, { color: trim });
      });
    });
  }
  if (spec.mast) {
    // Sensor mast: a tall offset pole with a crossbar and a beacon.
    b.rbox(bx - 0.03, 1.56, -0.1 * k, 0.06, 0.1, 0.07, 0.01, accent);
    b.tube([bx - 0.03, 1.6, -0.1 * k], [bx - 0.05, 2.06, -0.1 * k], 0.012, 0.008, { sides: 6, over: accent });
    b.block(bx - 0.045, 1.93, -0.1 * k, 0.012, 0.012, 0.15, accent);
    b.rbox(bx - 0.045, 1.93, -0.1 * k - 0.085, 0.03, 0.045, 0.025, 0.006, { color: paint });
    b.rbox(bx - 0.045, 1.93, -0.1 * k + 0.085, 0.03, 0.045, 0.025, 0.006, { color: paint });
    b.rbox(bx - 0.05, 2.075, -0.1 * k, 0.026, 0.035, 0.026, 0.006, lamp(3));
    b.rbox(bx - 0.03, 1.55, 0.09 * k, 0.07, 0.09, 0.1, 0.012, { color: paint });
    b.block(bx - 0.067, 1.55, 0.09 * k, 0.006, 0.05, 0.02, lamp(2));
  }
  if (spec.reactor) {
    // Back unit: a reactor block with twin exhaust stacks that top the head.
    b.rbox(bx - 0.07, 1.43, 0, 0.13, 0.34, 0.4 * k, 0.03, { color: paint });
    b.rbox(bx - 0.14, 1.42, 0, 0.03, 0.2, 0.16, 0.01, accent);
    for (let i = 0; i < 4; i++) b.block(bx - 0.157, 1.35 + i * 0.045, 0, 0.006, 0.02, 0.11, lamp(2.2));
    b.mirror(() => {
      b.at(placement(bx - 0.06, 1.6, 0.17 * k, 0.16, 0, 0.1), () => {
        b.rbox(0, 0.12, 0, 0.1, 0.36, 0.1, 0.02, { color: paint }, [0.8, 0.8]);
        b.rbox(0, 0.01, 0, 0.115, 0.05, 0.115, 0.012, accent);
        b.rbox(0, 0.22, 0, 0.1, 0.03, 0.1, 0.008, accent);
        b.block(0, 0.305, 0, 0.05, 0.012, 0.05, lamp(3.2));
        b.block(0.048, 0.13, 0, 0.006, 0.13, 0.018, lamp(2));
      });
    });
  }

  // --- neck and head ------------------------------------------------------------
  b.set({ bone: BONE.neck, color: MECH });
  b.tube([0, 1.52, 0], [0, 1.65, 0], 0.04, 0.034, { sides: 8 });
  b.rbox(0, 1.585, 0, 0.1, 0.022, 0.1, 0.008, { color: JOINT });
  b.mirror(() => b.tube([-0.03, 1.53, 0.045], [-0.02, 1.65, 0.04], 0.009, 0.009, { sides: 5, over: { color: STEEL } }));
  b.set({ bone: BONE.head, color: paint });
  b.ball(0, 1.652, 0, 0.046, 0.04, 0.046, { sides: 8, bands: 4, over: { color: JOINT } });
  HEADS[spec.head](b, spec, lamp);

  // --- arms -----------------------------------------------------------------------
  b.mirror((side) => {
    const bones = sideBones(side);
    const shield = spec.riot && side < 0; // the support-side shoulder carries the riot shield
    b.at(frameBetween(SHOULDER, ELBOW), () => {
      b.set({ bone: bones.upper, color: paint });
      b.ball(0, 0, 0, 0.074 * L, 0.074 * L, 0.074 * L, { over: { color: JOINT } });
      b.tube([0, 0.03, 0], [0, UPPER_ARM, 0], 0.036 * L, 0.032 * L, { sides: 8, over: { color: MECH } });
      b.rbox(0, 0.19, -0.004, 0.1 * L, 0.14, 0.09 * L, 0.014);
      b.block(0, 0.135, -0.004, 0.104 * L, 0.014, 0.094 * L, { color: MECH });
      if (!spec.stripped || side > 0) {
        // Shoulder cap: sits over the top and outside of the joint.
        b.rbox(0, 0.03, -0.04 * L, 0.16 * L, 0.17, 0.115 * L, 0.022);
        b.block(0, 0.03, -0.04 * L - 0.058 * L, 0.05 * L, 0.17 * 0.72, 0.008, { color: trim });
        b.block(0.082 * L, 0.03, -0.04 * L, 0.006, 0.11, 0.028, { color: MECH });
      }
      if (spec.slabs) {
        b.rbox(0, 0.045, -0.115 * L, 0.2 * L, 0.2, 0.035, 0.012, accent, [0.86, 1]);
        for (let i = 0; i < 3; i++) {
          b.at(placement(-0.05 * L + i * 0.05 * L, 0.045, -0.134 * L, 0, 0, 0.5), () => b.block(0, 0, 0, 0.02, 0.13, 0.006, { color: trim }));
        }
      }
      if (spec.towers) {
        // Shoulder tower: three stacked tiers, each smaller and higher.
        const tiers = [[0.22, 0.24, -0.1, second], [0.18, 0.2, -0.165, paint], [0.13, 0.15, -0.225, second]];
        for (const [sx, sy, z, color] of tiers) b.rbox(0, 0.04, z * L * 0.82, sx * L * 0.85, sy, 0.05, 0.014, { color }, [0.9, 1]);
        b.block(0, 0.04, -0.21 * L, 0.06, 0.1, 0.012, lamp(2.6));
        b.block(0.095 * L, 0.04, -0.085 * L, 0.006, 0.16, 0.014, lamp(1.8));
      }
    });
    b.at(frameBetween(ELBOW, WRIST), () => {
      b.set({ bone: bones.fore, color: paint });
      b.ball(0, 0, 0, 0.054 * L, 0.054 * L, 0.054 * L, { over: { color: JOINT } });
      b.rbox(0, 0.125, 0, 0.1 * L, 0.2, 0.1 * L, 0.018, null, [0.8, 0.8]);
      b.block(0, 0.12, -0.046 * L, 0.05 * L, 0.11, 0.012, { color: MECH });
      b.block(0, 0.175, -0.046 * L, 0.03, 0.012, 0.016, lamp(2));
      b.block(0, 0.045, 0, 0.104 * L, 0.014, 0.104 * L, { color: trim });
      b.tube([0, 0.2, 0], [0, FOREARM + 0.005, 0], 0.031 * L, 0.03 * L, { sides: 8, over: { color: MECH } });
      if (spec.slabs || spec.towers) b.rbox(0, 0.13, -0.062 * L, 0.11 * L, 0.19, 0.025, 0.008, accent, [0.8, 1]);
    });
    b.at(frameBetween(WRIST, HAND_END), () => {
      b.set({ bone: bones.hand, color: MECH });
      b.rbox(0, 0.038, 0, 0.046 * L, 0.095, 0.086 * L, 0.012);
      b.rbox(-0.006, 0.04, -0.047 * L, 0.05 * L, 0.06, 0.016, 0.005, { color: paint });
      b.rbox(0.03 * L, 0.03, -0.02, 0.022, 0.055, 0.03, 0.006, { color: JOINT });
      for (const z of [-0.022, 0.006, 0.032]) b.block(0, 0.088, z * L, 0.047 * L, 0.01, 0.004, { color: JOINT });
    });
    if (shield) {
      // Riot shield: a tall plate bent round the support shoulder, rigid with the chest.
      b.set({ bone: BONE.chest, color: second });
      const sz = cz / 2 + 0.2;
      b.rbox(0.03, 1.5, sz - 0.09, 0.09, 0.06, 0.18, 0.012, { color: MECH });
      b.at(placement(0.05, 1.45, sz, 0.06, 0, 0), () => {
        b.rbox(0, 0, 0, 0.3, 0.6, 0.032, 0.014, null, [0.92, 1]);
        b.rbox(0, 0.3, 0, 0.26, 0.035, 0.046, 0.01, { color: MECH });
        for (let i = 0; i < 3; i++) {
          b.at(placement(-0.07 + i * 0.07, -0.14, 0.018, 0, 0, 0.6), () => b.block(0, 0, 0, 0.03, 0.17, 0.008, { color: paint }));
        }
        [0.05, 0.03, 0.06].forEach((h, i) => b.block(-0.08 + i * 0.03, 0.2 - h / 2, 0.018, 0.014, h, 0.008, { color: MECH }));
        // Front return with a lit vision slit.
        b.at(placement(0.15, 0, 0, 0, 1.0, 0), () => {
          b.rbox(0.075, 0, 0, 0.16, 0.6, 0.032, 0.014, null, [0.92, 1]);
          b.block(0.075, 0.13, 0.018, 0.11, 0.05, 0.008, { color: MECH });
          b.block(0.075, 0.13, 0.021, 0.085, 0.02, 0.008, lamp(2.4));
          b.block(0.075, -0.18, 0.018, 0.12, 0.03, 0.008, { color: paint });
        });
      });
    }
  });
  if (spec.riot) {
    // Armoured collar: a raised gorget around the neck joint.
    b.set({ bone: BONE.chest, color: second });
    b.rbox(0.085, 1.6, 0, 0.03, 0.11, 0.2, 0.01, null, [1, 0.8]);
    b.mirror(() => b.rbox(0, 1.59, 0.105, 0.19, 0.09, 0.028, 0.01, null, [0.8, 1]));
    b.rbox(-0.085, 1.585, 0, 0.03, 0.08, 0.2, 0.01, null, [1, 0.8]);
    b.block(0.102, 1.605, 0, 0.006, 0.02, 0.12, { color: paint });
  }

  // --- legs -----------------------------------------------------------------------
  b.mirror((side) => {
    const bones = sideBones(side);
    b.set({ bone: bones.thigh, color: paint });
    b.ball(0, REST.pelvis[1], HIP, 0.082 * L, 0.082 * L, 0.082 * L, { over: { color: JOINT } });
    b.tube([0, 0.86, HIP], [0, REST.kneeY, HIP], 0.05 * L, 0.042 * L, { sides: 8, over: { color: MECH } });
    if (!spec.stripped || side < 0) {
      b.rbox(0.01, 0.665, HIP + 0.004, 0.135 * L, 0.26, 0.125 * L, 0.022, null, [1.1, 1.1]);
      b.block(0.01, 0.565, HIP + 0.004, 0.142 * L, 0.024, 0.132 * L, { color: trim });
      [0.05, 0.03, 0.04].forEach((h, i) => {
        b.block(-0.03 + i * 0.03, 0.73 - h / 2, HIP + 0.004 + 0.066 * L, 0.014, h, 0.01, { color: MECH });
      });
    } else {
      b.rbox(0.045, 0.68, HIP, 0.03, 0.2, 0.09, 0.008, accent);
    }
    if (spec.slabs) b.rbox(0.085 * L, 0.68, HIP + 0.004, 0.03, 0.24, 0.13 * L, 0.01, accent, [1.1, 1.1]);
    if (spec.skirts) {
      b.at(placement(0, 0.9, HIP + 0.085 * L, -0.12, 0, 0), () => {
        b.rbox(0, -0.07, 0, 0.2, 0.17, 0.03, 0.01, { color: paint });
        b.rbox(0, -0.16, 0.006, 0.16, 0.14, 0.03, 0.01, accent);
      });
    }
    b.set({ bone: bones.shin, color: paint });
    b.ball(0, REST.kneeY, HIP, 0.064 * L, 0.064 * L, 0.064 * L, { over: { color: JOINT } });
    b.rbox(0.06 * L, 0.455, HIP, 0.035, 0.1, 0.09 * L, 0.012, { color: spec.slabs || spec.towers ? second : paint });
    b.rbox(0.006, 0.265, HIP, 0.115 * L, 0.27, 0.11 * L, 0.02, null, [1.14, 1.12]);
    b.block(0.006, 0.17, HIP, 0.118 * L, 0.02, 0.113 * L, { color: MECH });
    b.block(0.006 + 0.064 * L, 0.3, HIP, 0.008, 0.1, 0.03, spec.reactor || spec.mast ? lamp(2) : { color: trim });
    b.tube([-0.065 * L, 0.4, HIP], [-0.05 * L, 0.13, HIP], 0.014, 0.014, { sides: 6, over: { color: STEEL } });
    b.tube([0, 0.16, HIP], [0, REST.ankleY, HIP], 0.036 * L, 0.036 * L, { sides: 8, over: { color: MECH } });
    b.set({ bone: bones.foot, color: paint });
    b.ball(0, REST.ankleY, HIP, 0.05 * L, 0.05 * L, 0.05 * L, { over: { color: JOINT } });
    b.rbox(0.05, 0.02, HIP, 0.27 * Math.sqrt(L), 0.04, 0.118 * L, 0.01, { color: MECH });
    b.rbox(0.115, 0.068, HIP, 0.14 * Math.sqrt(L), 0.06, 0.112 * L, 0.016, null, [0.72, 0.9]);
    b.rbox(-0.04, 0.07, HIP, 0.1, 0.065, 0.1 * L, 0.012, { color: MECH }, [0.8, 0.9]);
    b.block(0.118, 0.1, HIP, 0.07, 0.006, 0.05 * L, { color: trim });
  });
}

// --- heads ------------------------------------------------------------------------
// Each head sits on the neck ball at y = 1.65 and must show an emissive sensor
// on its +X face.
const HEADS = {
  // Standard unit: a sensor box with a visor bar and ear pods.
  box(b, spec, lamp) {
    const accent = accentInk(spec);
    const { paint, trim } = spec.palette;
    b.rbox(0.02, 1.735, 0, 0.23, 0.15, 0.2, 0.024, { color: paint });
    b.rbox(0.13, 1.73, 0, 0.022, 0.1, 0.165, 0.008, { color: MECH });
    b.block(0.142, 1.745, 0, 0.008, 0.03, 0.135, lamp(3.4));
    b.tube([0.13, 1.703, 0.05], [0.15, 1.703, 0.05], 0.014, 0.014, { sides: 6, over: { color: JOINT } });
    b.block(0.151, 1.703, 0.05, 0.004, 0.012, 0.012, lamp(2.4));
    b.rbox(0.06, 1.657, 0, 0.1, 0.03, 0.12, 0.008, { color: MECH });
    b.mirror(() => b.tube([0, 1.73, 0.095], [0, 1.73, 0.122], 0.042, 0.036, { sides: 8, over: { color: MECH } }));
    b.block(0.01, 1.811, 0, 0.17, 0.006, 0.04, { color: trim });
    b.rbox(-0.095, 1.735, 0, 0.012, 0.09, 0.12, 0.005, { color: MECH });
    b.block(-0.103, 1.755, 0, 0.006, 0.012, 0.06, lamp(1.6));
    b.tube([-0.06, 1.8, 0.07], [-0.065, 1.89, 0.07], 0.006, 0.004, { sides: 4, over: { color: MECH } });
  },
  // Stripped unit: a small camera pod, one lens, no ear pods.
  scout(b, spec, lamp) {
    const accent = accentInk(spec);
    const { paint, second } = spec.palette;
    b.rbox(0.015, 1.725, 0, 0.19, 0.12, 0.16, 0.02, { color: paint });
    b.rbox(0.105, 1.722, 0, 0.022, 0.09, 0.13, 0.008, { color: MECH });
    b.tube([0.1, 1.728, -0.02], [0.142, 1.728, -0.02], 0.034, 0.03, { sides: 8, over: { color: JOINT } });
    b.block(0.143, 1.728, -0.02, 0.006, 0.03, 0.03, lamp(3.4));
    b.block(0.117, 1.71, 0.04, 0.006, 0.014, 0.014, lamp(1.6));
    b.rbox(-0.03, 1.795, 0.03, 0.08, 0.025, 0.07, 0.006, accent);
    b.tube([-0.05, 1.78, -0.05], [-0.06, 1.9, -0.05], 0.006, 0.004, { sides: 4, over: { color: MECH } });
  },
  // Heavy unit: a low head sunk behind a brow guard.
  bunker(b, spec, lamp) {
    const accent = accentInk(spec);
    const { paint, second, trim } = spec.palette;
    b.rbox(0.01, 1.72, 0, 0.24, 0.13, 0.24, 0.024, { color: paint });
    b.rbox(0.125, 1.715, 0, 0.022, 0.07, 0.2, 0.008, { color: MECH });
    b.block(0.137, 1.715, 0, 0.008, 0.022, 0.17, lamp(3.4));
    b.rbox(0.06, 1.795, 0, 0.19, 0.04, 0.27, 0.012, accent);
    b.mirror(() => b.rbox(0.02, 1.71, 0.132, 0.18, 0.12, 0.03, 0.01, accent));
    b.block(0.06, 1.817, 0, 0.12, 0.006, 0.05, { color: trim });
    b.rbox(0.07, 1.655, 0, 0.12, 0.035, 0.16, 0.008, { color: MECH });
  },
  // Elite: a long wedge with a full-width visor band and a crest.
  wedge(b, spec, lamp) {
    const accent = accentInk(spec);
    const { paint, second, trim } = spec.palette;
    b.at(placement(0, 1.74, 0), () => {
      b.hexa([
        [-0.12, -0.075, -0.1], [0.15, -0.055, -0.085], [0.15, -0.055, 0.085], [-0.12, -0.075, 0.1],
        [-0.13, 0.085, -0.09], [0.1, 0.04, -0.07], [0.1, 0.04, 0.07], [-0.13, 0.085, 0.09],
      ], { color: paint });
    });
    b.rbox(0.105, 1.72, 0, 0.1, 0.034, 0.19, 0.008, accent);
    b.block(0.152, 1.72, 0, 0.012, 0.022, 0.17, lamp(3.6));
    b.mirror(() => b.block(0.1, 1.72, 0.096, 0.09, 0.02, 0.006, lamp(2.4)));
    b.rbox(0.03, 1.668, 0, 0.16, 0.03, 0.13, 0.008, { color: MECH });
    // Crest fin along the crown.
    b.at(placement(-0.03, 1.8, 0), () => {
      b.extrude([[-0.12, -0.02], [0.13, -0.035], [0.05, 0.06], [-0.14, 0.11]], 0.022, accent);
      b.extrude([[-0.1, 0.03], [0.03, 0.03], [-0.02, 0.07], [-0.125, 0.095]], 0.028, { color: trim });
    });
    b.mirror(() => b.rbox(-0.03, 1.74, 0.1, 0.12, 0.07, 0.02, 0.006, accent));
  },
  // Boss: a tall mask under a spread crown of blades, with a lit chevron eye.
  crown(b, spec, lamp) {
    const accent = accentInk(spec);
    const { paint, second } = spec.palette;
    b.hexa([
      [-0.11, 1.65, -0.1], [0.1, 1.65, -0.075], [0.1, 1.65, 0.075], [-0.11, 1.65, 0.1],
      [-0.12, 1.86, -0.12], [0.14, 1.83, -0.1], [0.14, 1.83, 0.1], [-0.12, 1.86, 0.12],
    ], { color: paint });
    // Mask plate and the chevron eye.
    b.hexa([
      [0.1, 1.655, -0.06], [0.125, 1.66, -0.05], [0.125, 1.66, 0.05], [0.1, 1.655, 0.06],
      [0.14, 1.8, -0.085], [0.165, 1.8, -0.075], [0.165, 1.8, 0.075], [0.14, 1.8, 0.085],
    ], accent);
    b.mirror(() => {
      b.at(placement(0.158, 1.755, 0.04, -0.5, 0, 0.19), () => b.block(0, 0, 0, 0.01, 0.022, 0.085, lamp(4)));
    });
    b.block(0.15, 1.7, 0, 0.01, 0.05, 0.014, lamp(2.6));
    // Crown: a centre blade and two swept side blades.
    b.at(placement(-0.02, 1.85, 0), () => {
      b.extrude([[-0.1, -0.02], [0.14, -0.03], [0.1, 0.05], [-0.04, 0.2], [-0.13, 0.22]], 0.03, accent);
    });
    b.mirror(() => {
      b.at(placement(-0.03, 1.8, 0.115, 0.38, 0, 0), () => {
        b.extrude([[-0.1, -0.06], [0.13, -0.04], [0.06, 0.04], [-0.09, 0.2], [-0.15, 0.2]], 0.024, accent);
        b.block(-0.11, 0.185, 0, 0.05, 0.02, 0.028, lamp(3));
      });
      b.rbox(0, 1.72, 0.115, 0.13, 0.1, 0.03, 0.008, { color: paint });
    });
    b.block(-0.1, 2.05, 0, 0.05, 0.02, 0.034, lamp(3));
  },
};
