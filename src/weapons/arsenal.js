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
import { applyScopeGlass } from "./scope.js";

export const ARSENAL = [
  {
    id: "m77",
    name: "M77 ASSAULT RIFLE",
    url: "/weapons/M77_Assault_Rifle.glb",
    length: 0.98,
    auto: true,
    rpm: 650,
    damage: 26,
    magSize: 30,
    reserve: 150,
    range: 300,
    reloadT: 2.1,
    reloadEmptyT: 2.72,
    recoil: 1.35,
    recoilPitch: 1.05,
    recoilYaw: 0.9,
    recoilKick: 1.1,
    recoilRoll: 0.75,
    recoilClimb: 0.075,
    recoilSustain: 0.72,
    bloom: 0.17,
    spreadHip: 1,
    spreadAds: 1,
    pitch: 0.96,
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
    rpm: 38,
    damage: 130,
    magSize: 5,
    reserve: 30,
    range: 600,
    reloadT: 2.9,
    reloadEmptyT: 3.7,
    recoil: 3.4,
    recoilPitch: 1.25,
    recoilYaw: 0.4,
    recoilKick: 1.35,
    recoilRoll: 0.55,
    recoilClimb: 0,
    bloom: 0.45,
    spreadHip: 1.8,
    spreadAds: 0.35,
    pitch: 0.68,
    gain: 1.28,
    grip: [-0.0055, 0.52, -0.15],
    muzzle: [-0.0055, -1.08, 0.033],
    fore: [-0.0055, -0.15, -0.06],
    mag: [-0.0055, 0.7592, -0.1226],
    magParts: ["mag_low.001", "decals001"],
    bolt: [0.0499, 0.415, 0.0221],
    boltParts: ["variant_charging_handle", "a_frame_default_bolt"],
    eject: [0.02, 0.3661, 0.0299],
    sightZ: 0.126,
    zoom: 3.2,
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
    rpm: 1050,
    damage: 18,
    falloff: { start: 14, end: 48, min: 0.45 },
    magSize: 32,
    reserve: 160,
    range: 180,
    reloadT: 1.8,
    reloadEmptyT: 2.4,
    recoil: 0.82,
    recoilPitch: 0.95,
    recoilYaw: 1.65,
    recoilKick: 0.85,
    recoilRoll: 1.25,
    recoilClimb: 0.055,
    recoilSustain: 0.78,
    bloom: 0.12,
    spreadHip: 1.15,
    spreadAds: 1.25,
    pitch: 1.28,
    gain: 0.74,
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
    rpm: 145,
    damage: 55,
    magSize: 6,
    reserve: 36,
    range: 200,
    reloadT: 1.9,
    reloadEmptyT: 2.5,
    recoil: 2.45,
    recoilPitch: 1.22,
    recoilYaw: 0.75,
    recoilKick: 1.1,
    recoilRoll: 1,
    recoilClimb: 0,
    bloom: 0.4,
    spreadHip: 1.4,
    spreadAds: 0.8,
    pitch: 0.86,
    gain: 1.18,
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
    burstCooldown: 0.42,
    rpm: 1050,
    damage: 30,
    magSize: 24,
    reserve: 96,
    range: 300,
    reloadT: 2.1,
    reloadEmptyT: 2.7,
    recoil: 0.85,
    recoilPitch: 0.88,
    recoilYaw: 0.45,
    recoilKick: 0.78,
    recoilRoll: 0.45,
    recoilClimb: 0.035,
    bloom: 0.12,
    spreadHip: 1,
    spreadAds: 0.9,
    pitch: 1.1,
    gain: 0.9,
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
    boltAction: true,
    pellets: 8,
    rpm: 55,
    damage: 11,
    magSize: 6,
    reserve: 30,
    range: 45,
    reloadT: 2.6,
    reloadEmptyT: 3.2,
    recoil: 3.15,
    recoilPitch: 1.18,
    recoilYaw: 0.6,
    recoilKick: 1.5,
    recoilRoll: 0.85,
    recoilClimb: 0,
    bloom: 0.6,
    spreadHip: 3.2,
    spreadAds: 1.8,
    pitch: 0.6,
    gain: 1.32,
    grip: [0, 0.36, -0.02],
    muzzle: [0, -0.5485, 0.1658],
    fore: [0, -0.16, 0.06],
    mag: [0, 0.05, 0.08],
    magParts: [],
    bolt: [0, -0.16, 0.0837],
    boltParts: ["FrontGrip_low", "FrontGripConnect_low"],
    eject: [0.03, 0.1, 0.16],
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
    auto: true,
    rpm: 480,
    damage: 32,
    magSize: 30,
    reserve: 120,
    range: 320,
    reloadT: 2.4,
    reloadEmptyT: 3,
    recoil: 1.05,
    recoilPitch: 0.9,
    recoilYaw: 0.45,
    recoilKick: 1.05,
    recoilRoll: 0.4,
    recoilClimb: 0.05,
    recoilSustain: 0.68,
    bloom: 0.16,
    spreadHip: 1.1,
    spreadAds: 0.85,
    pitch: 1.08,
    gain: 0.9,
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
    burstCooldown: 0.5,
    rpm: 950,
    damage: 26,
    magSize: 33,
    reserve: 99,
    range: 300,
    reloadT: 2.2,
    reloadEmptyT: 2.8,
    recoil: 1.12,
    recoilPitch: 1,
    recoilYaw: 0.6,
    recoilKick: 0.92,
    recoilRoll: 0.55,
    recoilClimb: 0.09,
    bloom: 0.15,
    spreadHip: 1.05,
    spreadAds: 0.9,
    pitch: 0.96,
    gain: 1.02,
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

async function loadGLB(def) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(def.url);
  const scene = gltf.scene;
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
  return { group: outer, mag, bolt, scale, scopeMaterial, adsCenter };
}

export async function buildWeaponModel(def) {
  let built = null;
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    try {
      built = await loadGLB(def);
    } catch (error) {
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
