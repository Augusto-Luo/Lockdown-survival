// Marathon arsenal: weapon definitions, GLB loading, normalization and anchors.
// Coordinates in the definitions use the *Blender* frame of the split files
// (long axis Y, muzzle towards -Y, up Z). They are converted once into the
// Three.js view model frame (muzzle towards -Z, up Y) by anchor() below.
import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";
import { loadBuffer } from "../app/preload.js";
import { buildHoundGun, HOUND_GUNS } from "./hound-guns.js";
import { hasSquadMesh } from "../enemies/bodies/squad-models.js";
import { applyScopeGlass } from "./scope.js";

export const ARSENAL = [
  {
    id: "m77",
    name: "M77 ASSAULT RIFLE",
    url: "/weapons/M77_Assault_Rifle.glb",
    length: 0.98,
    auto: true,
    rpm: 640,
    damage: 26,
    headshot: 2.15,
    penetration: 0.2,
    falloff: { start: 26, end: 80, min: 0.52 },
    magSize: 30,
    reserve: 30,
    skillRounds: 12,
    range: 125,
    reloadT: 2.1,
    reloadEmptyT: 2.72,
    adsTime: 0.2,
    zoom: 1.55,
    moveScale: 0.98,
    adsMoveScale: 0.92,
    switchTime: 0.43,
    recoil: 1.42,
    recoilPitch: 1.08,
    recoilYaw: 0.92,
    recoilKick: 1.1,
    recoilRoll: 0.78,
    recoilClimb: 0.08,
    recoilSustain: 0.78,
    bloom: 0.2,
    spreadHip: 1,
    spreadAds: 1.05,
    pitch: 1,
    gain: 1,
    grip: [-0.0102, 0.15, -0.03],
    muzzle: [-0.0102, -0.716, 0.128],
    fore: [-0.0102, -0.34, 0.07],
    mag: [-0.0102, 0.4158, -0.0209],
    magParts: ["mag_low"],
    bolt: [0.0745, -0.0133, 0.1579],
    boltParts: ["chargingB_low", "chargingD_low"],
    eject: [-0.0394, 0.4169, 0.1347],
    sightZ: 0.232,
  },
  {
    id: "longshot",
    name: "LONGSHOT DMR",
    url: "/weapons/Longshot.glb",
    reticle: "cross",
    length: 1.18,
    auto: false,
    boltAction: true,
    rpm: 48,
    damage: 136,
    headshot: 2.65,
    penetration: 0.64,
    falloff: { start: 80, end: 180, min: 0.74 },
    magSize: 5,
    reserve: 5,
    skillRounds: 2,
    range: 240,
    reloadT: 3.05,
    reloadEmptyT: 3.85,
    adsTime: 0.38,
    zoom: 3.2,
    moveScale: 0.84,
    adsMoveScale: 0.66,
    switchTime: 0.68,
    recoil: 3.5,
    recoilPitch: 1.3,
    recoilYaw: 0.45,
    recoilKick: 1.45,
    recoilRoll: 0.6,
    recoilClimb: 0,
    recoilSustain: 0.38,
    bloom: 0.48,
    spreadHip: 2.1,
    spreadAds: 0.3,
    pitch: 1,
    gain: 1,
    grip: [-0.0055, 0.52, -0.15],
    muzzle: [-0.0055, -1.08, 0.033],
    fore: [-0.0055, -0.15, -0.06],
    mag: [-0.0055, 0.7592, -0.1226],
    magParts: ["mag_low.001", "decals001"],
    bolt: [0.0499, 0.415, 0.0221],
    boltParts: ["variant_charging_handle", "a_frame_default_bolt"],
    eject: [0.02, 0.3661, 0.0299],
    sightZ: 0.126,
    // Real eye relief behind the rear lens cap, not inside the optic housing.
    adsZ: -0.18,
  },
  {
    id: "bully",
    name: "BULLY SMG",
    url: "/weapons/Bully_SMG.glb",
    reticle: "holo",
    length: 0.68,
    auto: true,
    rpm: 1080,
    damage: 18,
    headshot: 1.65,
    penetration: 0.05,
    falloff: { start: 14, end: 48, min: 0.45 },
    magSize: 32,
    reserve: 32,
    skillRounds: 15,
    range: 70,
    reloadT: 1.55,
    reloadEmptyT: 2.05,
    adsTime: 0.13,
    zoom: 1.25,
    moveScale: 1.05,
    adsMoveScale: 1.1,
    switchTime: 0.32,
    recoil: 0.8,
    recoilPitch: 0.94,
    recoilYaw: 1.75,
    recoilKick: 0.82,
    recoilRoll: 1.22,
    recoilClimb: 0.065,
    recoilSustain: 0.82,
    bloom: 0.15,
    spreadHip: 0.76,
    spreadAds: 1.4,
    pitch: 1,
    gain: 1,
    grip: [0.0017, -0.07, 0.02],
    muzzle: [0.0017, -0.472, 0.185],
    fore: [0.0017, -0.4083, -0.05],
    mag: [0.0017, 0.1695, -0.0995],
    magParts: ["mag1_low", "mag2_low", "mag3_low", "decals.001"],
    bolt: [0.0573, -0.2296, 0.1883],
    boltParts: ["charging_handle_low", "charging_handle_base_low"],
    eject: [-0.0381, 0.0923, 0.1714],
    sightZ: 0.268,
    // Bullpup rear sight sits far back: push the weapon forward on ADS so the
    // camera stays behind the sight instead of inside the receiver.
    adsZ: -0.3,
  },
  {
    id: "magnum",
    name: "MAGNUM MC",
    url: "/weapons/Magnum_MC.glb",
    length: 0.45,
    auto: false,
    rpm: 240,
    damage: 51,
    headshot: 2.55,
    pvpScale: 0.7, // four close body hits through a light vest in a six-shot cylinder
    penetration: 0.34,
    falloff: { start: 18, end: 65, min: 0.52 },
    magSize: 6,
    reserve: 6,
    skillRounds: 4,
    range: 90,
    reloadT: 1.65,
    reloadEmptyT: 2.18,
    adsTime: 0.11,
    zoom: 1.35,
    moveScale: 1.08,
    adsMoveScale: 1.16,
    switchTime: 0.25,
    recoil: 2.35,
    recoilPitch: 1.2,
    recoilYaw: 0.68,
    recoilKick: 1.05,
    recoilRoll: 0.94,
    recoilClimb: 0,
    recoilSustain: 0.38,
    bloom: 0.38,
    spreadHip: 0.78,
    spreadAds: 0.72,
    pitch: 1,
    gain: 1,
    grip: [0, 0.13, -0.08],
    muzzle: [0, -0.3195, 0.13],
    fore: [0, -0.05, -0.1],
    mag: [0, 0.13, -0.08],
    magParts: [],
    bolt: [0, -0.05, 0.16],
    boltParts: [],
    eject: [0.03, -0.05, 0.14],
    sightZ: 0.18,
    adsZ: -0.2,
    hipX: 0.055,
    hipY: -0.065,
  },
  {
    id: "twin_tap",
    name: "TWIN TAP HBR",
    url: "/weapons/Twin_Tap_HBR.glb",
    length: 1.0,
    auto: false,
    burst: 2,
    burstCooldown: 0.36,
    rpm: 900,
    damage: 54,
    headshot: 2.25,
    pvpHeadshot: 2, // a full light vest survives a single two-round burst
    penetration: 0.52,
    falloff: { start: 50, end: 130, min: 0.66 },
    magSize: 18,
    reserve: 18,
    skillRounds: 6,
    range: 155,
    reloadT: 2.28,
    reloadEmptyT: 2.9,
    adsTime: 0.24,
    zoom: 2,
    moveScale: 0.94,
    adsMoveScale: 0.86,
    switchTime: 0.48,
    recoil: 1.08,
    recoilPitch: 1.0,
    recoilYaw: 0.43,
    recoilKick: 0.88,
    recoilRoll: 0.46,
    recoilClimb: 0.04,
    recoilSustain: 0.38,
    bloom: 0.17,
    spreadHip: 1.14,
    spreadAds: 0.58,
    pitch: 1,
    gain: 1,
    grip: [-0.0096, 0.22, -0.07],
    muzzle: [-0.0096, -0.723, 0.0886],
    fore: [-0.0096, -0.28, 0.05],
    mag: [-0.0096, 0.4674, -0.0419],
    magParts: ["mag", "heavyAmmo", "heavyAmmo1"],
    bolt: [0.0459, 0.0851, 0.1101],
    boltParts: ["bolt.001", "bolt_handle"],
    eject: [0.0159, 0.0232, 0.1094],
    sightZ: 0.19,
    adsZ: -0.25,
  },
  {
    id: "wstr",
    name: "WSTR COMBAT SHOTGUN",
    url: "/weapons/WSTR_Combat_Shotgun.glb",
    length: 0.85,
    auto: false,
    // A break-action double: two barrels side by side, one shell in each and nothing to work
    // between them, so the second follows the first as fast as the trigger. Then the barrels drop,
    // the spent cases come out and fresh shells go in by hand (`reloadT` with one barrel fired,
    // `reloadEmptyT` with both).
    reloadStyle: "break",
    breakParts: ["Barrel_low", "BarrelConnect_low", "TopCase_low", "InnerGrip_low", "FrontGrip_low", "FrontGripConnect_low", "ModConnect_low", "ModConnectTab_low"],
    hinge: [0, 0.1219, 0.0897],
    breakAngle: 0.56,
    pellets: 8,
    rpm: 190,
    damage: 24,
    headshot: 1.25,
    penetration: 0.07,
    falloff: { start: 14, end: 42, min: 0.35 },
    magSize: 2,
    reserve: 10,
    skillRounds: 3,
    range: 55,
    reloadT: 1.9,
    reloadEmptyT: 2.3,
    adsTime: 0.21,
    zoom: 1.15,
    moveScale: 0.94,
    adsMoveScale: 0.91,
    switchTime: 0.49,
    recoil: 3.05,
    recoilPitch: 1.22,
    recoilYaw: 0.62,
    recoilKick: 1.5,
    recoilRoll: 0.9,
    recoilClimb: 0,
    recoilSustain: 0.38,
    bloom: 0.58,
    spreadHip: 1.6,
    spreadAds: 2.0,
    pelletCone: 0.018,
    pitch: 1,
    gain: 1,
    grip: [0, 0.36, -0.02],
    muzzle: [0, -0.5485, 0.1658],
    fore: [0, -0.16, 0.06],
    // `mag` is the breech, where the shells go in and the cases come out.
    mag: [0, 0.15, 0.165],
    magParts: [],
    bolt: [0, -0.16, 0.0837],
    boltParts: [],
    eject: [0, 0.17, 0.17],
    sightZ: 0.23,
    adsZ: -0.22,
    hipY: -0.1,
    hipX: 0.08,
  },
  {
    id: "zeus",
    name: "V00 ZEUS RG",
    url: "/weapons/V00_Zeus_RG.glb",
    reticle: "holo",
    length: 1.25,
    auto: false,
    // Hold the trigger to charge the coil, keep holding to keep it, let go to fire. Letting go
    // before it is full fires nothing and the charge bleeds off. rpm is the whole cycle
    // (charge + recover), for the balance sheets.
    charge: { time: 0.85, recover: 0.4, bleed: 0.35 },
    rpm: 48,
    damage: 176,
    headshot: 1.5,
    penetration: 0.9,
    falloff: { start: 38, end: 96, min: 0.61 },
    magSize: 4,
    reserve: 4,
    skillRounds: 1,
    range: 140,
    tracer: { color: [0.5, 0.92, 1], intensity: 34, width: 0.075, speed: 520 },
    flashColor: 0x7fe8ff,
    reloadT: 3.05,
    reloadEmptyT: 3.85,
    adsTime: 0.34,
    zoom: 2.6,
    moveScale: 0.83,
    adsMoveScale: 0.7,
    switchTime: 0.64,
    recoil: 2.9,
    recoilPitch: 1.22,
    recoilYaw: 0.5,
    recoilKick: 1.5,
    recoilRoll: 0.7,
    recoilClimb: 0,
    recoilSustain: 0.38,
    bloom: 0.4,
    spreadHip: 1.48,
    spreadAds: 0.4,
    pitch: 1,
    gain: 1,
    grip: [0.05, 0.3, -0.1],
    muzzle: [0.03, -1.01, 0.04],
    fore: [0, -0.33, 0],
    mag: [0.1479, -0.2167, -0.1519],
    magParts: ["fusion_bat_default_low002", "mag_plate", "mag_back_clamp"],
    bolt: [0.1005, -0.5316, 0.0408],
    boltParts: ["bolt", "bolt_latch"],
    eject: [0.1303, 0.2697, 0.2462],
    sightZ: 0.2,
    adsZ: -0.3,
    hipScale: 0.88,
    // The front-most display quad was exported as an opaque vignette. Use its
    // bounds for the sight line and replace only that surface with the live view.
    opticParts: ["vignette"],
    scopeNode: "vignette",
  },
  {
    id: "b33",
    name: "B33 VOLLEY RIFLE",
    url: "/weapons/B33_Volley_Rifle.glb",
    reticle: "holo",
    length: 1.05,
    auto: false,
    burst: 3,
    burstCooldown: 0.27,
    rpm: 960,
    damage: 39,
    headshot: 1.85,
    pvpScale: 0.59, // two full bursts leave a light vest wearer just standing
    penetration: 0.52,
    falloff: { start: 35, end: 90, min: 0.57 },
    magSize: 24,
    reserve: 24,
    skillRounds: 8,
    range: 135,
    reloadT: 2.47,
    reloadEmptyT: 3.1,
    adsTime: 0.27,
    zoom: 1.75,
    moveScale: 0.91,
    adsMoveScale: 0.8,
    switchTime: 0.54,
    recoil: 1.24,
    recoilPitch: 1.04,
    recoilYaw: 0.8,
    recoilKick: 1.04,
    recoilRoll: 0.66,
    recoilClimb: 0.1,
    recoilSustain: 0.38,
    bloom: 0.23,
    spreadHip: 1.28,
    spreadAds: 0.8,
    pitch: 1,
    gain: 1,
    grip: [-0.0006, 0.15, -0.06],
    muzzle: [-0.0006, -0.765, 0.1383],
    fore: [-0.0006, -0.28, 0.07],
    mag: [-0.0006, 0.4436, -0.1228],
    magParts: ["magazine_burst_light_01_default", "lightAmmo", "lightAmmo1", "mag2_low.001", "mag3_low.001"],
    bolt: [0.0571, 0.0288, 0.159],
    boltParts: ["charginghandle_low", "charginginside_low", "handlebase_low"],
    eject: [-0.0513, 0.3652, 0.1177],
    sightZ: 0.245,
    adsZ: -0.28,
  },
  ...HOUND_GUNS,
];

const normName = (name) => String(name || "").replace(/[^a-z0-9]/gi, "").toLowerCase();

// Blender (x, y, z) -> view model space: glTF +Y-up conversion, then a PI yaw
// so the muzzle points to -Z, scaled to the weapon's target length.
function anchor(point, scale) {
  return [-point[0] * scale, point[2] * scale, point[1] * scale];
}

function proxyModel(def) {
  // Stand-in used when the GLB cannot be fetched (unit tests, missing assets).
  const group = new Group();
  const mat = new MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.55, metalness: 0.5 });
  const accent = new MeshStandardMaterial({ color: 0x14161a, roughness: 0.8, metalness: 0.2 });
  const add = (parent, w, h, d, x, y, z, material = mat) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const len = def.length;
  const scale = len / 1.2; // keep proxy anchors visually plausible
  const grip = anchor(def.grip, scale);
  add(group, 0.055, 0.09, len * 0.62, 0, 0.09 - grip[1], -len * 0.18);
  add(group, 0.03, 0.03, len * 0.34, 0, 0.1 - grip[1], -len * 0.6);
  add(group, 0.05, 0.1, len * 0.2, 0, 0.05 - grip[1], len * 0.32, accent);
  add(group, 0.04, 0.11, 0.05, 0, -0.03, 0.01, accent);
  const mag = new Group();
  add(mag, 0.035, 0.12, 0.06, 0, 0, 0, accent);
  const magAnchor = anchor(def.mag, scale);
  mag.position.set(magAnchor[0] - grip[0], magAnchor[1] - grip[1], magAnchor[2] - grip[2]);
  group.add(mag);
  const bolt = new Group();
  add(bolt, 0.02, 0.02, 0.05, 0, 0, 0, accent);
  const boltAnchor = anchor(def.bolt, scale);
  bolt.position.set(boltAnchor[0] - grip[0], boltAnchor[1] - grip[1], boltAnchor[2] - grip[2]);
  group.add(bolt);
  return { group, mag, bolt, scale };
}

// A gun's file by address. `def.url` is written from the site's root; the game may be served from
// a folder (GitHub Pages, a sub-path behind a proxy), so it is resolved against the page instead.
export function weaponUrl(def) {
  return new URL(`${import.meta.env?.BASE_URL || "./"}${def.url.replace(/^\//, "")}`, document.baseURI).href;
}

// Rigid GLBs can share geometry, textures and materials. Each lobby seat and the
// first-person rig need their own hierarchy (magazine, bolt, live optic and pose).
// Keep only the source scene, not the GLTF parser or the downloaded bytes.
const weaponSources = new Map();

export function hasWeaponSource(def) {
  return def.hound ? hasSquadMesh(weaponUrl(def)) : weaponSources.has(weaponUrl(def));
}

// (also ahead of time, by the title: src/ui/squad-preload.js)
export function loadWeaponSource(def) {
  const url = weaponUrl(def);
  if (!weaponSources.has(url)) {
    const source = loadBuffer(url)
      .then((bytes) => new GLTFLoader().parseAsync(bytes, ""))
      .then((gltf) => gltf.scene)
      .catch((error) => {
        weaponSources.delete(url); // a later refresh / deployment can retry
        throw error;
      });
    weaponSources.set(url, source);
  }
  return weaponSources.get(url);
}

async function loadGLB(def) {
  const scene = (await loadWeaponSource(def)).clone(true);
  scene.rotation.y = Math.PI;

  const box = new Box3().setFromObject(scene);
  const scale = def.length / Math.max(1e-5, box.max.z - box.min.z);
  scene.scale.setScalar(scale);

  const inner = new Group();
  inner.add(scene);
  const outer = new Group();
  outer.add(inner);
  const grip = anchor(def.grip, scale);
  inner.position.set(-grip[0], -grip[1], -grip[2]);

  // Detach magazine and bolt meshes into animatable groups, keeping world pose.
  const collect = (names) => {
    const wanted = new Set((names || []).map(normName));
    const found = [];
    scene.traverse((obj) => {
      if (obj.isMesh && wanted.has(normName(obj.name))) found.push(obj);
    });
    return found;
  };
  const detach = (meshes) => {
    const group = new Group();
    inner.add(group);
    inner.updateMatrixWorld(true);
    for (const mesh of meshes) group.attach(mesh);
    return group;
  };
  const mag = detach(collect(def.magParts));
  const bolt = detach(collect(def.boltParts));
  // A break-action's barrels (and what rides on them) swing about the hinge pin: a group there.
  let breech = null;
  if (def.breakParts?.length) {
    breech = new Group();
    breech.name = "breech";
    breech.position.fromArray(anchor(def.hinge, scale));
    inner.add(breech);
    inner.updateMatrixWorld(true);
    for (const mesh of collect(def.breakParts)) breech.attach(mesh);
  }
  const scopeMaterial =
    def.scopeNode || def.id === "longshot" ? applyScopeGlass(outer, def.scopeNode) : null;
  let adsCenter = scopeMaterial?.userData.adsCenter || null;
  if (def.opticParts?.length) {
    const wanted = new Set(def.opticParts.map(normName));
    const parts = [];
    outer.traverse((object) => {
      if (wanted.has(normName(object.name))) parts.push(object);
    });
    if (parts.length) {
      const bounds = new Box3();
      outer.updateMatrixWorld(true);
      for (const object of parts) bounds.union(new Box3().setFromObject(object));
      adsCenter = bounds.getCenter(new Vector3()).toArray();
    }
  }

  outer.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    }
  });
  return { group: outer, mag, bolt, breech, scale, scopeMaterial, adsCenter };
}

export async function buildWeaponModel(def, { allowProxy = true } = {}) {
  let built = null;
  if (!allowProxy || (typeof window !== "undefined" && typeof document !== "undefined")) {
    try {
      if (def.hound) return await buildHoundGun(def);
      built = await loadGLB(def);
    } catch (error) {
      if (!allowProxy) throw error;
      console.warn(`[weapon] ${def.id}: GLB unavailable, using proxy (${error && error.message})`);
    }
  }
  if (!built) built = proxyModel(def);
  const grip = anchor(def.grip, built.scale);
  const rel = (point) => {
    const a = anchor(point, built.scale);
    return [a[0] - grip[0], a[1] - grip[1], a[2] - grip[2]];
  };
  return {
    def,
    root: built.group,
    mag: built.mag,
    bolt: built.bolt,
    breech: built.breech || null,
    scopeMaterial: built.scopeMaterial || null,
    adsCenter: built.adsCenter || null,
    anchors: {
      muzzle: rel(def.muzzle),
      fore: rel(def.fore),
      mag: rel(def.mag),
      bolt: rel(def.bolt),
      eject: rel(def.eject),
    },
    // Sight line above the grip, used to center the weapon while aiming.
    sightAboveGrip: (def.sightZ - def.grip[2]) * built.scale,
  };
}
