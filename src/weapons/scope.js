// Live optics: retain the source weapon and glass, adding only a display surface.
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "../vendor/three-r180.js";

function liveLensMaterial(side) {
  return new ShaderMaterial({
    side,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uScene: { value: null },
      uResolution: { value: new Vector2(1, 1) },
      uActive: { value: 0 },
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN;
      varying vec3 vV;
      uniform sampler2D uScene;
      uniform vec2 uResolution;
      uniform float uActive;
      void main() {
        vec2 suv = gl_FragCoord.xy / uResolution;
        vec3 scene = texture2D(uScene, suv).rgb;
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float fres = pow(1.0 - facing, 3.0);
        vec3 reflected = vec3(0.014, 0.025, 0.031) + vec3(0.09, 0.15, 0.17) * fres;
        vec3 optical = scene * vec3(1.15, 1.18, 1.2) + vec3(0.004, 0.007, 0.01) * fres;
        vec3 col = mix(reflected, optical, smoothstep(0.02, 0.7, uActive));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function applyScopeGlass(root, nodeName = "sight_glass_low") {
  let glass = null;
  root.traverse((obj) => {
    if (obj.isMesh && obj.name === nodeName) glass = obj;
  });
  if (!glass) return null;

  const material = liveLensMaterial(glass.material?.side ?? DoubleSide);
  if (nodeName !== "sight_glass_low") {
    // ZEUS already has a dedicated, planar optical display. Do not alter any
    // other glass or the surrounding housing.
    glass.material = material;
    return material;
  }

  // Longshot's source glass contains its complete lens volume, not a sight
  // plane. Its rearmost planar cap (negative Blender Y) is the eyepiece. Copy
  // exactly those source triangles so neither the lens volume nor its housing
  // is cut away. The original glass remains visible beneath this live layer.
  const geometry = glass.geometry;
  const position = geometry.attributes.position;
  const index = geometry.index;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const epsilon = Math.max(1e-7, (maxY - minY) * 1e-6);
  const positions = [];
  const normals = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const edge = new Vector3();
  const normal = new Vector3();
  for (let i = 0; i < (index ? index.count : position.count); i += 3) {
    const ids = [0, 1, 2].map((offset) => index ? index.getX(i + offset) : i + offset);
    a.fromBufferAttribute(position, ids[0]);
    b.fromBufferAttribute(position, ids[1]);
    c.fromBufferAttribute(position, ids[2]);
    if (a.y > minY + epsilon || b.y > minY + epsilon || c.y > minY + epsilon) continue;
    normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
    for (const id of ids) {
      positions.push(position.getX(id), position.getY(id), position.getZ(id));
      normals.push(normal.x, normal.y, normal.z);
    }
  }
  if (!positions.length) {
    material.dispose();
    return null;
  }
  const surface = new BufferGeometry();
  surface.setAttribute("position", new Float32BufferAttribute(positions, 3));
  surface.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  surface.computeBoundingBox();
  const display = new Mesh(surface, material);
  display.name = "longshot-live-eyepiece";
  glass.add(display);
  root.updateMatrixWorld(true);
  const center = surface.boundingBox.getCenter(new Vector3());
  center.applyMatrix4(root.matrixWorld.clone().invert().multiply(display.matrixWorld));
  material.userData.adsCenter = center.toArray();
  return material;
}
