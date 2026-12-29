// Meshy squad meshes, fitted offline to the same bind pose as the procedural bodies.
// Keep the existing live skeleton (including any IK, fall or reload in progress).
import { loadBuffer } from "../../app/preload.js";
import { GLTFLoader } from "../../vendor/GLTFLoader.js";
import { PropertyBinding } from "../../vendor/three-r180.js";
import { underMapLight } from "../../render/map-light.js";
import { loadSquadLevels } from "./squad-detail.js";
import { BONE_NAMES } from "./rig.js";
import { rigCape } from "../cape.js";
import { isHound, operatorRole, SQUAD_ROLES } from "./operator-palette.js";

export function squadBody(style, team) {
  const role = operatorRole(style, team);
  if (!role) return null;
  // Unassigned showcase actors use the Wolf suit, like their first-person arms.
  return { squad: isHound(team) ? "hounds" : "wolves", role };
}

// A match may use any seat. Reuse the lobby promises and reject deployment
// before spawning actors if a required suit could not be decoded.
export function preloadSquadBodies() {
  return Promise.all(["wolves", "hounds"].flatMap(squad =>
    SQUAD_ROLES.map(async role => {
      const suit = await loadSquadMesh(squad, role);
      // Optional. An index file must never delay or block a deployment.
      loadSquadLevels(suit);
      return suit;
    })));
}

// The lobby and field share one decoded material per suit. Lift mirror-like
// texels after sampling the map, keeping its already matte areas intact.
function satinFinish(shader, renderer) {
  underMapLight(shader, renderer);
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <roughnessmap_fragment>",
    "#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, 0.43 + 0.33 * roughnessFactor);",
  );
}

const sources = new Map();
const decoded = new Set();

// The transparent lobby and opaque world have separate WebGL contexts.
// At the hand-off neither is drawing. Dispose GPU handles in BOTH contexts
// while retaining the decoded images, vertex data and loader promises.
export function releaseSquadGpu() {
  for (const { geometry, levels, material } of decoded) {
    for (const mesh of levels || [geometry]) mesh.dispose();
    for (const map of new Set(Object.values(material).filter(value => value?.isTexture))) map.dispose();
  }
}

export const hasSquadMesh = (url) => sources.has(url);

export const squadMeshUrl = (squad, name) => new URL(`${import.meta.env?.BASE_URL || "./"}${squad}/${name}.glb`, document.baseURI).href;

export function loadSquadMesh(squad, name) {
  const url = squadMeshUrl(squad, name);
  if (!sources.has(url)) {
    const source = loadBuffer(url)
      .then(async (bytes) => {
        const { scene } = await new GLTFLoader().parseAsync(bytes, "");
        const mesh = scene.getObjectByName(name);
        if (!mesh?.isMesh || !mesh.material.map) throw new Error(`Missing squad mesh or texture: ${squad}/${name}`);
        const asset = { geometry: mesh.geometry, material: mesh.material };
        if (operatorRole(name, squad)) {
          if (BONE_NAMES.some((bone, i) => mesh.skeleton?.bones[i]?.name !== PropertyBinding.sanitizeNodeName(bone))) {
            throw new Error(`Incompatible skeleton: ${squad}/${name}`);
          }
          rigCape(mesh.geometry);
          mesh.material.onBeforeCompile = satinFinish;
          asset.lodUrl = url.replace(/\.glb$/, ".lod.bin");
          asset.byteLength = bytes.byteLength;
          asset.low = false;
        }
        decoded.add(asset);
        return asset;
      })
      .catch((error) => {
        sources.delete(url);
        throw error;
      });
    sources.set(url, source);
  }
  return sources.get(url);
}
