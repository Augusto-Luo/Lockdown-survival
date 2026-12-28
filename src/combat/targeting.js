/** Match enemy hits to the player's current capsule, including crouch and vertical separation. */
export function playerCapsuleHeight(player) {
  return player.crouching ? 1.15 : 1.8;
}

export function rayPlayerDistance(
  origin,
  direction,
  player,
  maxDistance = Infinity,
) {
  const radius = 0.32,
    height = playerCapsuleHeight(player);
  const x = origin.x - player.pos.x,
    z = origin.z - player.pos.z;
  const lower = player.pos.y + radius,
    upper = player.pos.y + height - radius;
  let hit = Infinity;
  const a = direction.x ** 2 + direction.z ** 2;
  const b = x * direction.x + z * direction.z;
  const c = x * x + z * z - radius * radius;
  const determinant = b * b - a * c;
  if (a > 1e-10 && determinant >= 0) {
    for (const distance of [
      (-b - Math.sqrt(determinant)) / a,
      (-b + Math.sqrt(determinant)) / a,
    ]) {
      const y = origin.y + direction.y * distance;
      if (distance >= 0 && y >= lower && y <= upper)
        hit = Math.min(hit, distance);
    }
  }
  for (const centerY of [lower, upper]) {
    const y = origin.y - centerY;
    const projection = x * direction.x + y * direction.y + z * direction.z;
    const d =
      projection * projection - (x * x + y * y + z * z - radius * radius);
    if (d < 0) continue;
    const near = -projection - Math.sqrt(d),
      far = -projection + Math.sqrt(d);
    if (near >= 0) hit = Math.min(hit, near);
    else if (far >= 0) hit = 0;
  }
  // Leaning keeps the feet/body at the original cover position, but the exposed
  // head moves with the camera and can still be hit from that side.
  if (Math.abs(player.lean || 0) > 0.02 && player.eye) {
    const dx = origin.x - player.eye.x,
      dy = origin.y - player.eye.y,
      dz = origin.z - player.eye.z;
    const projection = dx * direction.x + dy * direction.y + dz * direction.z;
    const d =
      projection * projection - (dx * dx + dy * dy + dz * dz - 0.18 * 0.18);
    if (d >= 0) {
      const near = -projection - Math.sqrt(d),
        far = -projection + Math.sqrt(d);
      if (near >= 0) hit = Math.min(hit, near);
      else if (far >= 0) hit = 0;
    }
  }
  return hit < maxDistance ? hit : null;
}

export function canMeleePlayer(attacker, player, physics, reach = 1.35) {
  if (!player?.alive || Math.abs(attacker.y - player.pos.y) > 0.9) return false;
  if (Math.hypot(attacker.x - player.pos.x, attacker.z - player.pos.z) >= reach)
    return false;
  const from = { x: attacker.x, y: attacker.y + 0.65, z: attacker.z };
  const to = {
    x: player.pos.x,
    y: player.pos.y + playerCapsuleHeight(player) * 0.5,
    z: player.pos.z,
  };
  return physics.lineOfSight(from, to);
}

// Angular half-width of the AI's aiming error. The final hit still has to
// intersect the exposed capsule before the first world surface.
export function enemyShotSpread(enemy, player, distance, targetSpeed, tuning) {
  const settle = Math.max(0, Math.min(1, enemy.exposure));
  const base = tuning.spreadFar + (tuning.spreadNear - tuning.spreadFar) * settle;
  const range = Math.min(1, distance / (enemy.fireRange || tuning.fireRange));
  const ownMotion = Math.min(1, Math.max(enemy.aimMotion || 0, enemy.speed ?? enemy.vel?.length() ?? 0) / 4.5);
  const posture = 1 + (player.crouching ? 0.4 : 0) + Math.abs(player.lean || 0) * 0.35;
  return base * (enemy.spreadMultiplier || 1) * (0.65 + range * 0.65) *
    (1 + Math.min(8, targetSpeed) * 0.21 + ownMotion * 0.65 + (enemy.suppression || 0) * 1.2) * posture;
}

export function playerAimPoint(player, out) {
  if ((player.downed || player.type === "hound" && !player.human) && player.eye) return out.copy(player.eye);
  if (Math.abs(player.lean || 0) > 0.05 && player.eye) return out.copy(player.eye);
  return out.set(player.pos.x, player.pos.y + (player.hover || 0) + (player.crouching ? 0.72 : 1), player.pos.z);
}

// Check immediately before emitting a shot, even if the previous sight sample
// was positive. A long animated rifle can project its muzzle through a corner.
export function visibleAimPoint(physics, sensor, muzzle, yaw, player, out) {
  if (!physics.lineOfSight(sensor, muzzle)) return false;
  playerAimPoint(player, out);
  const dx = out.x - muzzle.x, dz = out.z - muzzle.z;
  if (dx * Math.sin(yaw) + dz * Math.cos(yaw) < Math.hypot(dx, dz) * Math.cos(0.42)) return false;
  if (physics.lineOfSight(sensor, out) && physics.lineOfSight(muzzle, out)) return true;
  if (!player.eye || out.distanceToSquared(player.eye) < 0.001) return false;
  out.copy(player.eye);
  return physics.lineOfSight(sensor, out) && physics.lineOfSight(muzzle, out);
}
