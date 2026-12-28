// Index-only LODs. The rig, pose, materials and all vertex attributes are shared.
// The main camera chooses once per frame, before reflections, sights and shadows.
import { BufferAttribute, BufferGeometry, Source } from "../../vendor/three-r180.js";
import { loadBuffer } from "../../app/preload.js";

// Minimum standing height as a fraction of the viewport for near/mid detail.
// Levels 0..3 are original, ~20k, ~12k and ~8k triangles.
const ranges = {
  low:    { near: 0.20, mid: 0.08, levels: [1, 2, 3] },
  medium: { near: 0.16, mid: 0.06, levels: [0, 1, 3] },
  high:   { near: 0.10, mid: 0.04, levels: [0, 1, 2] },
  ultra:  { near: 0.06, mid: 0,    levels: [0, 0, 1] },
};

export function squadLevel(quality, height, previous) {
  const { near, mid, levels } = ranges[quality] || ranges.high;
  // Keep detail a little longer while moving away. Zooming in upgrades immediately.
  const nearLimit = previous === levels[0] ? near * 0.88 : near;
  const midLimit = previous === levels[1] ? mid * 0.88 : mid;
  if (height >= nearLimit) return levels[0];
  if (mid && height >= midLimit) return levels[1];
  return levels[2];
}

export function projectedHeight(camera, position) {
  const m = camera.matrixWorldInverse.elements;
  const depth = -(m[2] * position.x + m[6] * position.y + m[10] * position.z + m[14]);
  // Nearby actors behind the eye can still cast shadows or appear in reflections.
  // Use their distance instead of dropping to the coarsest level as we turn.
  const distance = camera.position.distanceTo(position);
  const z = depth > 0 ? Math.max(depth, distance * 0.5) : distance;
  return 0.9 * camera.projectionMatrix.elements[5] / Math.max(camera.near, z);
}

export function readSquadLevels(base, byteLength, bytes) {
  const [size, vertices, near, mid, far] = new Uint32Array(bytes, 0, 5);
  if (size !== byteLength || vertices !== base.attributes.position.count ||
      bytes.byteLength !== 20 + 2 * (near + mid + far) || !(near > mid && mid > far && far > 0))
    throw Error("Mismatched squad LOD data");
  let offset = 20;
  const levels = [base];
  for (const count of [near, mid, far]) {
    const indices = new Uint16Array(bytes, offset, count);
    if (count % 3 || indices.some(index => index >= vertices)) throw Error("Invalid squad indices");
    const geometry = new BufferGeometry();
    for (const [key, attribute] of Object.entries(base.attributes)) geometry.setAttribute(key, attribute);
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.boundingBox = base.boundingBox;
    geometry.boundingSphere = base.boundingSphere;
    levels.push(geometry);
    offset += indices.byteLength;
  }
  return levels;
}

export function loadSquadLevels(suit) {
  return suit.loading ||= loadBuffer(suit.lodUrl)
    .then(bytes => { suit.levels = readSquadLevels(suit.geometry, suit.byteLength, bytes); })
    .catch(error => console.warn("[squad] using original Meshy geometry", suit.lodUrl, error));
}

// Change only the GPU sources. Keep the original decoded maps intact for
// returning to high quality. The roughness and metalness slots share a texture.
const originals = new WeakMap();
function setMapSize(material, low) {
  for (const map of [material.map, material.normalMap, material.roughnessMap]) {
    if (!map?.image) continue;
    const original = originals.get(map);
    if (low === !!original) continue;
    if (low) {
      const canvas = document.createElement("canvas");
      canvas.width = map.image.width / 2;
      canvas.height = map.image.height / 2;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(map.image, 0, 0, canvas.width, canvas.height);
      originals.set(map, map.source);
      map.dispose();
      map.source = new Source(canvas);
    } else {
      map.dispose();
      map.source = original;
      originals.delete(map);
    }
    map.needsUpdate = true;
  }
}

export function applySquadDetail(human, quality, camera = null, position = null) {
  const suit = human.suit;
  if (!suit) return;
  const low = quality === "low";
  if (suit.low !== low) {
    setMapSize(suit.material, low);
    suit.low = low;
  }
  const level = camera ? squadLevel(quality, projectedHeight(camera, position), human.level) : +low;
  if (level && !suit.levels) loadSquadLevels(suit);
  human.level = level;
  human.skin.geometry = suit.levels?.[level] || suit.geometry;
}
