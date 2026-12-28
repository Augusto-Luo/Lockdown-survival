// Hound GLBs are already in the palm frame (-Z down the bore, +Y up).
// Only first person needs moving parts. Lobby/remote meshes stay immutable.
import { BoxGeometry, BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from "../vendor/three-r180.js";
import { loadSquadMesh } from "../enemies/bodies/squad-models.js";

const common = {
  hound: true, reticle: "holo", auto: false, headshot: 2, recoilClimb: 0, recoilSustain: 1,
  gain: 1, pitch: 1, skillRounds: 5, grip: [0, 0, 0], magParts: [], boltParts: [],
};

export const HOUND_GUNS = [
  {
    ...common, id: "lever", name: "LEVER 杠杆步枪", url: "/hounds/lever.glb",
    rpm: 120, magSize: 12, reserve: 12, damage: 78, penetration: 0.5,
    falloff: { start: 48, end: 100, min: 0.68 }, range: 160,
    reloadStyle: "tube", reloadT: 5.75, reloadEmptyT: 5.75,
    adsTime: 0.21, zoom: 1.8, switchTime: 0.37, moveScale: 0.98, adsMoveScale: 0.93,
    recoil: 2.2, recoilPitch: 1.07, recoilYaw: 0.46, recoilKick: 1.08, recoilRoll: 0.65,
    bloom: 0.32, spreadHip: 1.08, spreadAds: 0.48,
    length: 0.984, sightZ: 0.125, adsZ: -0.32, hipY: -0.066, hipX: 0.038,
    muzzle: [0, -0.686, 0.088], fore: [0, -0.34, 0.038], mag: [-0.026, -0.108, 0.057],
    bolt: [0, -0.08, 0.07], eject: [-0.029, -0.083, 0.083],
  },
  {
    ...common, id: "revolver", name: "REVOLVER 七发左轮", url: "/hounds/revolver.glb",
    rpm: 140, magSize: 7, reserve: 7, damage: 54, penetration: 0.35,
    falloff: { start: 22, end: 66, min: 0.56 }, range: 100,
    reloadStyle: "cylinder", reloadT: 2.85, reloadEmptyT: 2.85,
    adsTime: 0.12, zoom: 1.35, switchTime: 0.23, moveScale: 1.06, adsMoveScale: 1.1,
    recoil: 2.45, recoilPitch: 1.22, recoilYaw: 0.54, recoilKick: 0.88, recoilRoll: 0.9,
    bloom: 0.37, spreadHip: 0.8, spreadAds: 0.71,
    length: 0.443, sightZ: 0.169, adsZ: -0.33, hipX: 0.048, hipY: -0.027,
    muzzle: [0, -0.389, 0.112], fore: [0.03, -0.041, -0.012], mag: [0.084, -0.065, 0.084],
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

// Split only the index buffer of the drum. Keep the original baked UVs,
// normals and texture atlas on both parts; cover the exposed rear with a
// machined seven-chamber insert. Dimensions are local to revolver.glb.
const parts = new WeakMap();
function cylinderParts(source) {
  if (parts.has(source)) return parts.get(source);
  const { position } = source.attributes, indices = source.index.array;
  const fixed = [], moving = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    const drum = z > -0.162 && z < -0.064 && y > 0.049 && y < 0.131;
    (drum ? moving : fixed).push(a, b, c);
  }
  const pieces = [fixed, moving].map(index => {
    const geometry = new BufferGeometry();
    for (const [key, value] of Object.entries(source.attributes)) geometry.setAttribute(key, value);
    geometry.setIndex(index);
    return geometry;
  });
  parts.set(source, pieces);
  return pieces;
}

const steel = new MeshStandardMaterial({ color: 0x33363d, metalness: 0.52, roughness: 0.47 });
const brass = new MeshStandardMaterial({ color: 0xe0ae54, metalness: 0.55, roughness: 0.36 });
const bridge = new BoxGeometry(.033, .012, .114);
const hinge = new BoxGeometry(.094, .012, .016);
const drumCore = new CylinderGeometry(0.032, 0.032, 0.102, 32).rotateX(Math.PI / 2);
const round = new CylinderGeometry(0.0068, 0.0068, 0.028, 12).rotateX(Math.PI / 2);

export async function buildHoundGun(def) {
  const { geometry, material } = await loadSquadMesh("hounds", def.id);
  const root = new Group(), mag = new Group(), bolt = new Group();
  const anchors = houndAnchors(def);
  root.add(mag, bolt);
  const model = { def, root, mag, bolt, anchors, sightAboveGrip: def.sightZ };
  if (def.id === "lever") {
    const gun = new Mesh(geometry, material);
    gun.scale.setScalar(0.92);
    const cartridge = new Mesh(round, brass);
    cartridge.visible = false;
    root.add(gun, cartridge);
    model.cartridge = cartridge;
  } else {
    const [frame, drum] = cylinderParts(geometry);
    const rotor = new Group(), sleeve = new Mesh(drum, material);
    rotor.position.set(0, 0.09, -0.113);
    sleeve.position.copy(rotor.position).negate();
    rotor.add(sleeve, new Mesh(drumCore, steel));
    const lowerFrame = new Mesh(bridge, steel);
    lowerFrame.position.set(0, .047, -.113);
    const yoke = new Mesh(hinge, steel);
    yoke.position.set(0, .054, -.152);
    root.add(new Mesh(frame, material), rotor, lowerFrame, yoke);
    model.yoke = yoke;
    model.rotor = rotor;
    model.rounds = Array.from({ length: 7 }, (_, index) => {
      const shell = new Mesh(round, brass);
      const angle = index * Math.PI * 2 / 7;
      shell.position.set(Math.sin(angle) * 0.019, Math.cos(angle) * 0.019, 0.038);
      rotor.add(shell);
      return shell;
    });
  }
  return model;
}
