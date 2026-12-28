// Meshy LOD0 v2, fitted offline to the same bind pose as the procedural bodies.
// Keep the existing live skeleton (including any IK, fall or reload in progress).
import { loadBuffer } from "../../app/preload.js";
import { GLTFLoader } from "../../vendor/GLTFLoader.js";
import { PropertyBinding } from "../../vendor/three-r180.js";
import { BONE_NAMES } from "./rig.js";
import { isHound } from "./operator-palette.js";

const roles = new Map([
  ["vanguard", "vanguard"], ["sentinel", "sentinel"], ["vulture", "vulture"],
  ["warden", "vanguard"], ["quartermaster", "sentinel"], ["ghost", "vulture"],
]);

export function houndRole(style, team) {
  return isHound(team) ? roles.get(style) : undefined;
}

const sources = new Map();

export function loadHoundMesh(name) {
  const url = new URL(`${import.meta.env?.BASE_URL || "./"}hounds/${name}.glb`, document.baseURI).href;
  if (!sources.has(url)) {
    const source = loadBuffer(url)
      .then((bytes) => new GLTFLoader().parseAsync(bytes, ""))
      .then(({ scene }) => {
        const mesh = scene.getObjectByName(name);
        if (!mesh?.isMesh || !mesh.material.map) throw new Error(`Missing Hound mesh or texture: ${name}`);
        if (roles.has(name) && BONE_NAMES.some((bone, i) => mesh.skeleton?.bones[i]?.name !== PropertyBinding.sanitizeNodeName(bone))) {
          throw new Error(`Incompatible Hound skeleton: ${name}`);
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
