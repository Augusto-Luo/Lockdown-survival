// Meshy squad meshes, fitted offline to the same bind pose as the procedural bodies.
// Keep the existing live skeleton (including any IK, fall or reload in progress).
import { loadBuffer } from "../../app/preload.js";
import { GLTFLoader } from "../../vendor/GLTFLoader.js";
import { PropertyBinding } from "../../vendor/three-r180.js";
import { BONE_NAMES } from "./rig.js";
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
    SQUAD_ROLES.map(role => loadSquadMesh(squad, role))));
}

// The lobby and field share one decoded material per suit. Lift mirror-like
// texels after sampling the map, keeping its already matte areas intact.
function satinFinish(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <roughnessmap_fragment>",
    "#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, 0.43 + 0.33 * roughnessFactor);",
  );
}

const sources = new Map();
export const hasSquadMesh = (url) => sources.has(url);

export function loadSquadMesh(squad, name) {
  const url = new URL(`${import.meta.env?.BASE_URL || "./"}${squad}/${name}.glb`, document.baseURI).href;
  if (!sources.has(url)) {
    const source = loadBuffer(url)
      .then((bytes) => new GLTFLoader().parseAsync(bytes, ""))
      .then(({ scene }) => {
        const mesh = scene.getObjectByName(name);
        if (!mesh?.isMesh || !mesh.material.map) throw new Error(`Missing squad mesh or texture: ${squad}/${name}`);
        if (operatorRole(name, squad)) {
          if (BONE_NAMES.some((bone, i) => mesh.skeleton?.bones[i]?.name !== PropertyBinding.sanitizeNodeName(bone))) {
            throw new Error(`Incompatible skeleton: ${squad}/${name}`);
          }
          mesh.material.onBeforeCompile = satinFinish;
        }
        return { geometry: mesh.geometry, material: mesh.material };
      })
      .catch((error) => {
        sources.delete(url);
        throw error;
      });
    sources.set(url, source);
  }
  return sources.get(url);
}
