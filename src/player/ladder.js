import { Vector3 } from "../vendor/three-r180.js";

export const LADDER_TUNING = Object.freeze({
  speed: 2.2,
  sweepStep: 0.08,
  endpointTolerance: 0.42,
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Mounts only at an authored endpoint; movement remains in that ladder's clear shaft. */
export function createLadderController(
  context,
  { radius = 0.32, height = 1.8 } = {},
) {
  let active = null;
  const start = new Vector3(),
    target = new Vector3(),
    sample = new Vector3(),
    origin = new Vector3(),
    direction = new Vector3(),
    standingOrigin = new Vector3(),
    up = new Vector3(0, 1, 0);
  const valid = (ladder) =>
    ladder &&
    [
      ladder.x,
      ladder.z,
      ladder.bottom,
      ladder.top,
      ladder.exitX,
      ladder.exitZ,
      ladder.radius,
    ].every(Number.isFinite) &&
    ladder.top > ladder.bottom &&
    ladder.radius > 0;
  const ladders = () => context.level?.ladders ?? context.ladders ?? [];
  function endpoint(ladder, top, out) {
    const x = top ? ladder.exitX : ladder.x,
      z = top ? ladder.exitZ : ladder.z,
      expected = top ? ladder.top : ladder.bottom;
    const y = context.physics.groundHeight(
      x,
      z,
      expected + LADDER_TUNING.endpointTolerance,
    );
    if (
      !Number.isFinite(y) ||
      Math.abs(y - expected) > LADDER_TUNING.endpointTolerance
    )
      return false;
    out.set(x, y, z);
    return clearAt(out);
  }
  function clearAt(position) {
    if (
      context.physics.canStand &&
      !context.physics.canStand(position, radius, height)
    )
      return false;
    if (context.physics.raycast)
      for (const [ox, oz] of [
        [0, 0],
        [0.7, 0],
        [-0.7, 0],
        [0, 0.7],
        [0, -0.7],
      ]) {
        standingOrigin.copy(position);
        standingOrigin.x += ox * radius;
        standingOrigin.z += oz * radius;
        standingOrigin.y += 0.05;
        if (context.physics.raycast(standingOrigin, up, height - 0.04))
          return false;
      }
    return true;
  }
  function clearSweep(from, to) {
    direction.subVectors(to, from);
    const length = direction.length();
    if (length < 1e-8) return clearAt(to);
    const count = Math.ceil(length / LADDER_TUNING.sweepStep);
    for (let step = 1; step <= count; step++) {
      sample.copy(from).lerp(to, step / count);
      if (!clearAt(sample)) return false;
    }
    // Check thin ballistic surfaces between steps as well as movement proxies.
    // All rays stay inside the actor's shaft, away from its visible wall-side rungs.
    if (context.physics.raycast) {
      direction.multiplyScalar(1 / length);
      for (const [ox, oz] of [
        [0, 0],
        [0.7, 0],
        [-0.7, 0],
        [0, 0.7],
        [0, -0.7],
      ]) {
        for (const y of [0.1, height * 0.5, height + 0.01]) {
          origin.copy(from);
          origin.x += ox * radius;
          origin.z += oz * radius;
          origin.y += y;
          const hit = context.physics.raycast(
            origin,
            direction,
            length + 0.005,
          );
          if (hit && hit.dist <= length + 0.005) return false;
        }
      }
    }
    return true;
  }
  function availability(player) {
    if (
      !player?.alive ||
      player.enabled === false ||
      active ||
      player.onGround === false
    )
      return null;
    let closest = null,
      distance = Infinity;
    for (const ladder of ladders()) {
      if (!valid(ladder)) continue;
      for (const top of [false, true]) {
        const x = top ? ladder.exitX : ladder.x,
          z = top ? ladder.exitZ : ladder.z,
          y = top ? ladder.top : ladder.bottom;
        const separation = Math.hypot(player.pos.x - x, player.pos.z - z);
        if (
          separation >= ladder.radius ||
          separation >= distance ||
          Math.abs(player.pos.y - y) > (top ? 0.3 : 0.45)
        )
          continue;
        if (!endpoint(ladder, top, target)) continue;
        start.set(ladder.x, top ? ladder.top : target.y, ladder.z);
        if (!clearSweep(player.pos, start)) continue;
        closest = {
          ladder,
          endpoint: top ? "top" : "bottom",
          label: `攀爬${ladder.id}`,
          key: "G",
        };
        distance = separation;
      }
    }
    return closest;
  }
  function applyMounted(player) {
    player.climbing = true;
    player.onGround = false;
    player.sprinting = false;
    player.crouching = false;
    player.ads = 0;
    player.speed = 0;
    player.lean = 0;
    player.vel.set(0, 0, 0);
    player.ladderHint = {
      label: "W / S 上下 · 空格离梯",
      key: "G",
      ladder: active,
      climbing: true,
    };
  }
  function reset(player) {
    active = null;
    if (player) {
      player.climbing = false;
      player.ladderHint = null;
    }
  }
  return {
    get ladder() {
      return active;
    },
    mountAvailability: availability,
    reset,
    update(dt, player, input) {
      if (!player.alive) {
        reset(player);
        return { handled: false };
      }
      if (!active) {
        player.ladderHint = availability(player);
        if (!player.ladderHint || !input.pressed?.("interact"))
          return { handled: false };
        active = player.ladderHint.ladder;
        const top = player.ladderHint.endpoint === "top";
        endpoint(active, top, target);
        player.pos.set(
          active.x,
          top ? active.top : Math.max(active.bottom, target.y),
          active.z,
        );
      }
      applyMounted(player);
      if (player.enabled === false || !Number.isFinite(dt) || dt <= 0)
        return { handled: true };
      if (input.pressed?.("jump")) {
        reset(player);
        return { handled: true, detached: true };
      }
      const rise = clamp(input.move?.y || 0, -1, 1);
      if (!rise) return { handled: true };
      // Limit a delayed frame and sweep every 8 cm, never teleport through a slab.
      const amount = rise * LADDER_TUNING.speed * Math.min(dt, 0.25);
      start.copy(player.pos);
      target.set(
        active.x,
        clamp(player.pos.y + amount, active.bottom, active.top),
        active.z,
      );
      if (!clearSweep(start, target)) {
        player.ladderHint.blocked = true;
        return { handled: true, blocked: true };
      }
      player.pos.copy(target);
      const top = rise > 0 && player.pos.y >= active.top - 1e-6;
      const bottom = rise < 0 && player.pos.y <= active.bottom + 1e-6;
      if (top || bottom) {
        start.copy(player.pos);
        if (!endpoint(active, top, target) || !clearSweep(start, target)) {
          player.ladderHint.blocked = true;
          return { handled: true, blocked: true };
        }
        player.pos.copy(target);
        reset(player);
        player.onGround = true;
        return { handled: true, landed: true };
      }
      return { handled: true };
    },
  };
}
