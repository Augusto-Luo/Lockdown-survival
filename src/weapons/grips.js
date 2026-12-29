// How the hands take hold of each gun. Which way a hand comes to a part is said here; where it stops
// and how far each finger closes is measured on the model itself (fitGrip), once, when it is built.
import { Mesh, Vector3 } from "../vendor/three-r180.js";
import { SURFACE, ShapeBuilder, paintSurface } from "../enemies/bodies/shape-builder.js";
import { buildMagazineGeometry, operatorMaterial } from "../enemies/operator-mesh.js";
import { SHAPES, crookPoint, faceHand, fitGrip, holdAt, pinchPoint, shapePose, surfacePoints } from "./hand-pose.js";

// point: where the fingers go. back: where the back of the hand looks. In the weapon's space, muzzle
// down -Z; the right hand's with x turned over.
const WAYS = {
  // cupped under a guard from its near side, the thumb along it and the fingers round underneath
  under: { point: [0.48, 0.36, -0.8], back: [-0.68, -0.7, -0.2], thumb: 0.2 },
  // round an upright grip from its near side
  post: { point: [0.22, -0.06, -1], back: [-1, 0.05, 0.12], thumb: 0.55 },
  // the firing hand: the web high on the back strap, three fingers round the front
  grip: { point: [0.2, -0.24, -0.95], back: [-1, 0.06, -0.12], thumb: 0.45 },
  // up from the belt onto a magazine behind the grip
  mag: { point: [0.62, 0.3, -0.72], back: [-0.72, -0.62, -0.3], thumb: 0.35 },
  // over a breech from the near side, with a shell between finger and thumb
  port: { point: [0.78, -0.12, -0.62], back: [-0.15, 0.98, -0.1] },
  handle: { point: [0.62, 0.36, -0.7], back: [-0.6, 0.8, 0] },
  palm: { point: [0.72, 0.1, -0.68], back: [-0.12, -1, 0.1] },
  // up to a loading gate, in the firing hand's own mirrored space
  gate: { point: [0.45, 0.62, -0.64], back: [-0.72, 0.64, 0.1] },
};
// Which way the support hand takes the front of each gun, where it is not from under a guard.
const FORE = { bully: "post", magnum: "post", revolver: "post" };
const MAG = {
  bully: { ...WAYS.mag, point: [0.5, 0.16, -0.85], back: [-0.85, -0.3, -0.45] },
  zeus: { ...WAYS.mag, point: [0.55, 0.42, -0.72], back: [-0.68, -0.73, 0] },
};

const shifted = (pose, x, y, z) => {
  pose.offset.set(x, y, z).applyQuaternion(pose.turn);
  return pose;
};
// The firing finger along the guard, off the trigger, and on it.
const FINGER_OFF = [-0.1, 0.12, 0.22, 0.12], FINGER_ON = [-0.05, 0.5, 0.95, 0.5];

export function buildGrips(model) {
  const { def, root, anchors, mag, drum } = model;
  const fit = (object, at, way, options) => fitGrip(surfacePoints(object, root, [at], options), at, way);
  const grip = fit(root, [0, -0.03, 0], WAYS.grip, { mirrored: true });
  grip.curl.set(FINGER_ON, 4);
  const fore = fit(root, anchors.fore, WAYS[FORE[def.id] || "under"]);
  const grips = {
    grip,
    // Held while nothing is being shot at: running, reloading, changing guns.
    safe: { ...grip, curl: Float32Array.from(grip.curl) },
    fore,
    // the same places with the fingers off them, a little back: what a hand passes through on its way
    foreOpen: { ...fore, offset: fore.offset.clone().add(new Vector3(0, 0.022, 0).applyQuaternion(fore.turn)), curl: SHAPES.open },
    open: shapePose("open"),
    loose: shapePose("loose"),
    handle: holdAt(shapePose("hook", WAYS.handle.point, WAYS.handle.back), crookPoint(SHAPES.hook)),
    handleOpen: holdAt(shapePose("open", WAYS.handle.point, WAYS.handle.back), crookPoint(SHAPES.hook), [-0.012, 0.012, 0]),
    palm: shifted(shapePose("flat", WAYS.palm.point, WAYS.palm.back), 0, -0.004, 0.012),
    shell: holdAt(shapePose("pinch", WAYS.port.point, WAYS.port.back), pinchPoint(SHAPES.pinch)),
    shellOpen: holdAt(shapePose("open", WAYS.port.point, WAYS.port.back), pinchPoint(SHAPES.pinch)),
    // where hound-action.js has the cartridge, beside the hand
    round: holdAt(shapePose("pinch", WAYS.gate.point, WAYS.gate.back), pinchPoint(SHAPES.pinch), [0.022, 0.009, 0]),
  };
  grips.safe.curl.set(FINGER_OFF, 4);
  const way = MAG[def.id] || WAYS.mag;
  // The magazine alone, so that the fingers close on it and not on the stock round it.
  if (mag?.children.length || mag?.isMesh) {
    grips.mag = fit(mag, anchors.mag, way);
    let low = 0;
    for (const p of surfacePoints(mag, root, [anchors.mag])) low = Math.min(low, p.y - anchors.mag[1]);
    grips.magFloor = low; // how far under the anchor its base plate is
  } else {
    grips.mag = { turn: faceHand(way.point, way.back), offset: new Vector3(), curl: SHAPES.loose };
    grips.magFloor = -0.06;
  }
  grips.magOpen = { ...grips.mag, offset: grips.mag.offset.clone().add(new Vector3(0, 0.024, 0).applyQuaternion(grips.mag.turn)), curl: SHAPES.open };
  grips.chamber = chamberOf(model);
  // Under the grip, where a pistol's magazine goes in.
  let foot = null;
  for (const p of surfacePoints(root, root, [[0, -0.08, 0.03]], { reach: 0.09 })) if (!foot || p.y < foot.y) foot = p;
  grips.gripFloor = foot ? [0, foot.y, foot.z] : [0, -0.11, 0.03];
  grips.drum = drum ? fit(drum, [-0.058, 0.081, -0.09], { point: [0.75, -0.2, -0.62], back: [-0.62, 0.72, -0.3], thumb: 0.4, reach: 0.05 }) : grips.mag;
  return grips;
}

// The back of the open barrels: where a shell goes in, and the way it goes, `x` to the side for
// each barrel. In the weapon's space with the action broken all the way.
function chamberOf({ def, root, breech, anchors }) {
  if (!breech) return { at: new Vector3().fromArray(anchors.mag), out: new Vector3(0, 0, 1), angle: 0 };
  const angle = def.breakAngle || 0.5, points = surfacePoints(breech, root, [[0, anchors.muzzle[1], breech.position.z]], { reach: 0.25 });
  let back = -Infinity;
  for (const { x, y, z } of points) if (Math.abs(y - anchors.muzzle[1]) < 0.03 && z > back) back = z;
  if (!Number.isFinite(back)) back = anchors.mag[2];
  const hinge = root.worldToLocal(breech.getWorldPosition(new Vector3()));
  const turn = v => v.applyAxisAngle(new Vector3(1, 0, 0), -angle);
  const at = turn(new Vector3(0, anchors.muzzle[1], back).sub(hinge)).add(hinge);
  return { at, out: turn(new Vector3(0, 0, 1)), angle };
}

// What the support hand brings when the gun's own model has no such part: a magazine for a pistol
// that hides its own in the grip, a shell for the break-action. Origin where the hand holds it.
export function buildLoad(def) {
  let geometry = null;
  if (def.id === "magnum") geometry = buildMagazineGeometry("magnum");
  else if (def.reloadStyle === "break") {
    const b = new ShapeBuilder(false), brass = 0xb98a3e, hull = 0x9c1d14;
    paintSurface(SURFACE.brass, brass);
    paintSurface(SURFACE.polymer, hull);
    b.prism([0, 0, 0.012], [0, 0, -0.05], 0.0105, 0.0105, 10, 0, hull);
    b.prism([0, 0, 0.026], [0, 0, 0.011], 0.0112, 0.0112, 10, 0, brass);
    b.prism([0, 0, 0.0275], [0, 0, 0.026], 0.0125, 0.0125, 10, 0, brass);
    geometry = b.build();
  }
  if (!geometry) return null;
  const mesh = new Mesh(geometry, operatorMaterial("rigid"));
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
