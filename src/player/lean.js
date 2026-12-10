import { Vector3 } from "../vendor/three-r180.js";

export const LEAN_TUNING = Object.freeze({
  distance: 0.48,
  drop: 0.08,
  roll: Math.PI / 15,
  response: 14,
  headRadius: 0.14,
  clearance: 0.018,
});

// Sweep a small head volume. Proxy boxes catch edges and corners; the existing
// triangle BVH also catches thin visible surfaces missing a movement proxy.
export function createLeanController() {
  let amount = 0;
  const eye = new Vector3(),
    delta = new Vector3(),
    direction = new Vector3();
  const origin = new Vector3(),
    nearby = [];
  const bounds = { min: new Vector3(), max: new Vector3() };
  const offsets = [
    [0, 0],
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];
  function boxEntry(start, ray, box, radius, length) {
    let near = 0,
      far = length;
    for (const axis of ["x", "y", "z"]) {
      const min = box.min[axis] - radius,
        max = box.max[axis] + radius;
      if (Math.abs(ray[axis]) < 1e-10) {
        if (start[axis] < min || start[axis] > max) return Infinity;
        continue;
      }
      let a = (min - start[axis]) / ray[axis],
        b = (max - start[axis]) / ray[axis];
      if (a > b) {
        const swap = a;
        a = b;
        b = swap;
      }
      near = Math.max(near, a);
      far = Math.min(far, b);
      if (near > far) return Infinity;
    }
    return far >= 0 ? near : Infinity;
  }
  return {
    reset() {
      amount = 0;
    },
    update(dt, target, baseEye, yaw, physics) {
      const tune = LEAN_TUNING;
      target = Math.max(-1, Math.min(1, target || 0));
      amount +=
        (target - amount) * (1 - Math.exp(-tune.response * Math.max(0, dt)));
      if (Math.abs(amount) < 0.0001) amount = 0;
      eye.copy(baseEye);
      delta.set(
        Math.cos(yaw) * amount * tune.distance,
        -Math.abs(amount) * tune.drop,
        -Math.sin(yaw) * amount * tune.distance,
      );
      const length = delta.length();
      if (length > 0.00001) {
        direction.copy(delta).multiplyScalar(1 / length);
        let allowed = length;
        const radius = tune.headRadius;
        if (physics?.queryAABB) {
          bounds.min
            .copy(baseEye)
            .min(eye.copy(baseEye).add(delta))
            .addScalar(-radius);
          bounds.max.copy(baseEye).max(eye).addScalar(radius);
          physics.queryAABB(bounds, nearby);
          for (const box of nearby)
            if (!box.bulletOnly)
              allowed = Math.min(
                allowed,
                boxEntry(baseEye, direction, box, radius, length) -
                  tune.clearance,
              );
        }
        if (physics?.raycast) {
          for (const [forward, up] of offsets) {
            origin.copy(baseEye);
            origin.x += Math.sin(yaw) * forward * radius;
            origin.y += up * radius;
            origin.z += Math.cos(yaw) * forward * radius;
            const hit = physics.raycast(origin, direction, length + radius);
            if (hit)
              allowed = Math.min(allowed, hit.dist - radius - tune.clearance);
          }
        }
        const world = physics?.bounds;
        if (world?.min && world?.max)
          for (const axis of ["x", "z"]) {
            if (direction[axis] > 1e-8)
              allowed = Math.min(
                allowed,
                (world.max[axis] - radius - baseEye[axis]) / direction[axis],
              );
            else if (direction[axis] < -1e-8)
              allowed = Math.min(
                allowed,
                (world.min[axis] + radius - baseEye[axis]) / direction[axis],
              );
          }
        const ratio = Math.max(0, Math.min(1, allowed / length));
        amount *= ratio;
        eye.copy(baseEye).addScaledVector(delta, ratio);
      }
      return { eye, amount, roll: -amount * tune.roll };
    },
  };
}
