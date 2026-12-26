// A single depth-tested billboard batch for the garrison. The centre comes from
// the animated optical port, not the (deliberately coarser) damage volumes.
import {
  DynamicDrawUsage, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector3,
} from "../../vendor/three-r180.js";
import { REST } from "./rig.js";
import { ROBOT_SPECS } from "./robot-body.js";

export function createRobotThreats(parent, capacity) {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    vertexShader: `
      varying vec2 vPoint;
      varying float vPower;
      void main() {
        // The diagonal packs width, height and pulse strength.
        vec4 centre = viewMatrix * instanceMatrix[3];
        // Keep the halo just ahead of the visor on oblique views.
        centre.xyz *= 1. - .055 / max(length(centre.xyz), .25);
        centre.xy += position.xy * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
        vPower = instanceMatrix[2].z;
        vPoint = position.xy * 2.;
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: `
      varying vec2 vPoint;
      varying float vPower;
      void main() {
        vec2 p = abs(vPoint);
        float r = length(p * vec2(2.0, 1.0));
        float core = 1. - smoothstep(.15, .36, r);
        float bloom = pow(max(1. - r, 0.), 2.) * 1.6;
        float line = (1. - smoothstep(.0, .045, p.y)) * (1. - p.x);
        float alpha = min(1., core + bloom + line) * vPower;
        gl_FragColor = vec4(2.8 + core + 2. * line, .006 + line * .12, .03 + core * .05, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const batch = new InstancedMesh(new PlaneGeometry(), material, capacity);
  batch.name = "robot-threats";
  batch.frustumCulled = false;
  batch.instanceMatrix.setUsage(DynamicDrawUsage);
  parent.add(batch);
  const centre = new Vector3(), forward = new Vector3(), direction = new Vector3();
  const transform = new Matrix4();

  function clear() {
    batch.count = 0;
    batch.visible = false;
  }
  clear();

  function add(human, camera, physics) {
    const eye = camera?.position;
    const spec = ROBOT_SPECS[human?.style];
    if (!spec || !eye || !human.group.visible || !human.skin.visible) return;
    const head = human.bones.head;
    head.updateWorldMatrix(true, false);
    const [x, y, z] = spec.sight;
    centre.set(x, y - REST.head[1], z).applyMatrix4(head.matrixWorld);
    direction.subVectors(eye, centre);
    const distance = direction.length();
    if (distance < 0.01 || distance > 70) return;
    forward.setFromMatrixColumn(head.matrixWorld, 0); // +X is the sensor axis
    const scale = forward.length();
    const cosine = forward.dot(direction) / (scale * distance);
    // Fade at the edge of a 50 degree cone. Slightly offset each unit's pulse.
    if (cosine <= 0.905) return;
    // Depth testing clips the streak. Check the lens too so that a hidden
    // head cannot leak red light around a corner. Reject offscreen rays first.
    if (physics) {
      forward.copy(centre).project(camera);
      if (forward.z < -1 || forward.z > 1 || Math.abs(forward.x) > 1.1 || Math.abs(forward.y) > 1.1) return;
      if (physics.raycast(eye, direction.multiplyScalar(-1 / distance), distance - 0.005)) return;
    }
    const facing = Math.min(1, (cosine - 0.905) / 0.065);
    const pulse = 0.79 + 0.21 * Math.sin(human.clock * 10);
    const size = scale * spec.bulk * (0.88 + 0.22 * pulse);
    transform.makeScale(size * 0.96, size * 0.46, facing * pulse).setPosition(centre);
    batch.setMatrixAt(batch.count++, transform);
    batch.visible = true;
    if (batch.count === 1) batch.instanceMatrix.needsUpdate = true;
  }
  return { clear, add };
}
