// Hound GLBs are already in the palm frame (-Z down the bore, +Y up).
// Only first person needs moving parts. Lobby/remote meshes stay immutable.
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshStandardMaterial, Vector2 } from "../vendor/three-r180.js";
import { loadSquadMesh } from "../enemies/bodies/squad-models.js";

const common = {
  hound: true, auto: false, recoilClimb: 0, recoilSustain: 1,
  gain: 1, pitch: 1, skillRounds: 5, grip: [0, 0, 0], magParts: [], boltParts: [],
};

export const HOUND_GUNS = [
  {
    ...common, id: "lever", name: "LEVER 杠杆步枪", url: "/hounds/lever.glb",
    rpm: 120, magSize: 12, reserve: 12, damage: 46, headshot: 80 / 46, penetration: 0.5,
    falloff: { start: 48, end: 100, min: 0.68 }, range: 160,
    reloadStyle: "tube", reloadT: 5.75, reloadEmptyT: 5.75,
    adsTime: 0.21, zoom: 1.8, switchTime: 0.37, moveScale: 0.98, adsMoveScale: 0.93,
    recoilPulse: { pitch: .048, hold: .065, end: .36, muzzlePitch: .152, muzzleEnd: .19 },
    recoil: 2.2, recoilPitch: 1.07, recoilYaw: 0.46, recoilKick: 1.08, recoilRoll: 0.65,
    bloom: 0.32, spreadHip: 1.08, spreadAds: 0.48,
    // Front post tip on the GLB, including the display scale below.
    length: 0.984, sightZ: 0.12995 * 0.92, adsZ: -0.22, adsViewZoom: 2.8, hipY: -0.066, hipX: 0.038,
    muzzle: [0, -0.686, 0.088], fore: [0, -0.34, 0.038], mag: [-0.026, -0.108, 0.057],
    bolt: [0, -0.08, 0.07], eject: [-0.029, -0.083, 0.083],
  },
  {
    ...common, id: "revolver", reticle: "holo", name: "REVOLVER 七发左轮", url: "/hounds/revolver.glb",
    rpm: 140, magSize: 7, reserve: 7, damage: 34, headshot: 62 / 34, penetration: 0.35,
    falloff: { start: 22, end: 66, min: 0.56 }, range: 100,
    reloadStyle: "drum", reloadT: 2.85, reloadEmptyT: 2.85,
    adsTime: 0.12, zoom: 1.35, switchTime: 0.23, moveScale: 1.06, adsMoveScale: 1.1,
    recoilPulse: { pitch: .059, hold: .073, end: .32, muzzlePitch: .34, muzzleEnd: .31 },
    recoil: 2.45, recoilPitch: 1.22, recoilYaw: 0.54, recoilKick: 0.88, recoilRoll: 0.9,
    bloom: 0.37, spreadHip: 0.8, spreadAds: 0.71,
    length: 0.443, sightZ: 0.169, adsZ: -0.33, hipX: 0.048, hipY: 0.009, hipZ: -0.115,
    // The dot hangs over the projector block and is thrown up with it by every shot.
    holoZ: -0.095,
    // Running: both hands keep the grip and the wrists come up, muzzle to the sky.
    sprintPose: { p: [0.012, -0.036, -0.055], r: [0.84, 0.2, 0.04] },
    muzzle: [0, -0.389, 0.112], fore: [0.029, -0.025, 0.021], mag: [0.084, -0.065, 0.084],
    bolt: [0, -0.06, 0.095], eject: [0.084, -0.05, 0.084],
  },
];

export function houndAnchors(def) {
  const anchors = {};
  for (const name of ["muzzle", "fore", "mag", "bolt", "eject"]) {
    const [x, z, y] = def[name];
    anchors[name] = [-x, y, z];
  }
  return anchors;
}

// Remote bodies and lobby portraits use the complete rigid gun.
export async function houndDisplayGun(id) {
  const def = HOUND_GUNS.find(gun => gun.id === id);
  const { geometry, material } = await loadSquadMesh("hounds", id);
  const root = new Mesh(geometry, material);
  if (id === "lever") root.scale.setScalar(0.92);
  return { root, anchors: houndAnchors(def) };
}

// The GLB is a welded shell. The circular cassette faces sideways (axis X).
// Cut straddling triangles at the rim, interpolating the original atlas and
// normals. Both halves use the very same seam. Never edit the shared mesh.
const parts = new WeakMap();
const centerY = .09, centerZ = -.113;
function cylinderParts(source) {
  if (parts.has(source)) return parts.get(source);
  const { position, normal, uv } = source.attributes;
  const distance = new Float32Array(position.count);
  for (let i = 0; i < distance.length; i++) {
    distance[i] = Math.hypot(position.getY(i) - centerY, position.getZ(i) - centerZ) - .042;
  }
  const attributes = [position, normal, uv].map(attr => Array.from(attr.array));
  function cut(a, b) {
    const t = distance[a] / (distance[a] - distance[b]);
    const index = attributes[0].length / 3;
    attributes.forEach((values, k) => {
      const size = k === 2 ? 2 : 3;
      for (let i = 0; i < size; i++) {
        values.push(values[a * size + i] * (1 - t) + values[b * size + i] * t);
      }
    });
    return index;
  }
  const frame = [], drum = [], indices = source.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    let a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const A = distance[a] < 0, B = distance[b] < 0, C = distance[c] < 0;
    if (A === B && B === C) {
      (A ? drum : frame).push(a, b, c);
      continue;
    }
    // Rotate the lone vertex to a without reversing the winding.
    if (A === B) [a, b, c] = [c, a, b];
    else if (A === C) [a, b, c] = [b, c, a];
    const ab = cut(a, b), ac = cut(a, c);
    const inside = distance[a] < 0;
    (inside ? drum : frame).push(a, ab, ac);
    (inside ? frame : drum).push(ab, b, c, ab, c, ac);
  }
  const [xyz, normals, tex] = attributes.map((data, k) => new Float32BufferAttribute(data, k === 2 ? 2 : 3));
  const pieces = [frame, drum].map(index => new BufferGeometry()
    .setAttribute("position", xyz).setAttribute("normal", normals).setAttribute("uv", tex).setIndex(index));
  parts.set(source, pieces);
  return pieces;
}

const steel = new MeshStandardMaterial({ color: 0x33363d, metalness: 0.52, roughness: 0.47 });
const brass = new MeshStandardMaterial({ color: 0xe0ae54, metalness: 0.55, roughness: 0.36 });
const leverRound = new CylinderGeometry(0.0068, 0.0068, 0.028, 12).rotateX(Math.PI / 2);
// Profiles in millimetres, around X. The socket stays with the frame, the
// entire sealed drum with its printed side plates slides out to the left.
function profile(points) {
  return new LatheGeometry(points.map(([r, x]) => new Vector2(r / 1000, x / 1000)), 48)
    .rotateZ(-Math.PI / 2).translate(0, centerY, centerZ);
}
const socket = profile([[0, 33], [35, 33], [37, 31], [40, 31], [40, -26], [41, -30], [43, -30], [44, -26],
  [44, 30], [42, 34], [0, 34]]);
const drumCore = profile([[0, -32], [38, -32], [41, -30], [41, -26], [39, -24],
  [39, 24], [41, 26], [41, 30], [38, 32], [0, 32]]);

export async function buildHoundGun(def) {
  const { geometry, material } = await loadSquadMesh("hounds", def.id);
  const root = new Group(), mag = new Group(), bolt = new Group();
  const anchors = houndAnchors(def);
  root.add(mag, bolt);
  const model = { def, root, mag, bolt, anchors, sightAboveGrip: def.sightZ };
  if (def.id === "lever") {
    const gun = new Mesh(geometry, material);
    gun.scale.setScalar(0.92);
    const cartridge = new Mesh(leverRound, brass);
    cartridge.visible = false;
    root.add(gun, cartridge);
    model.cartridge = cartridge;
  } else {
    const [frame, drum] = cylinderParts(geometry);
    const cassette = new Group();
    cassette.add(new Mesh(drum, material), new Mesh(drumCore, steel));
    root.add(new Mesh(frame, material), new Mesh(socket, steel), cassette);
    model.drum = cassette;
  }
  return model;
}
