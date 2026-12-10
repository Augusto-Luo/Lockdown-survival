// Coarse compass bearings only: the HUD never receives exact enemy distances.
export const COMPASS_THREAT_TUNING = Object.freeze({
  radius: 28,
  sectorDegrees: 18,
  maxMarkers: 9,
  updatesPerSecond: 10,
});

export function wrapDegrees(degrees) {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

export function relativeBearing(origin, target, yaw = 0) {
  const absolute =
    (Math.atan2(target.x - origin.x, origin.z - target.z) * 180) / Math.PI;
  // Player yaw increases leftward; the compass heading increases clockwise.
  return wrapDegrees(absolute + (yaw * 180) / Math.PI);
}

export function compassThreatSectors(player, enemies = [], options = {}) {
  if (!player?.pos || player.alive === false) return [];
  const { radius, sectorDegrees, maxMarkers } = {
    ...COMPASS_THREAT_TUNING,
    ...options,
  };
  const halfAngle = Math.max(1, options.halfAngle ?? 49);
  const heading = (-player.yaw * 180) / Math.PI || 0;
  const sectors = new Map();
  for (const enemy of enemies) {
    if (!enemy?.alive || !enemy.pos) continue;
    const dx = enemy.pos.x - player.pos.x;
    const dy = enemy.pos.y - player.pos.y;
    const dz = enemy.pos.z - player.pos.z;
    if (
      ![dx, dy, dz].every(Number.isFinite) ||
      dx * dx + dy * dy + dz * dz > radius * radius
    )
      continue;
    // At the exact same XZ, there is no meaningful compass direction.
    if (dx * dx + dz * dz < 0.01) continue;
    const absolute = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const sector =
      Math.round(absolute / sectorDegrees) % Math.round(360 / sectorDegrees);
    const elevation = dy > 2.5 ? 1 : dy < -2.5 ? -1 : 0;
    const previous = sectors.get(sector);
    if (previous) {
      if (previous.elevation !== elevation) previous.elevation = 0;
    } else sectors.set(sector, { elevation });
  }
  const markers = new Map();
  function add(key, offsetDegrees, edge, elevation) {
    const previous = markers.get(key);
    if (previous) {
      if (previous.elevation !== elevation) previous.elevation = 0;
      return;
    }
    markers.set(key, { key, offsetDegrees, edge, elevation });
  }
  for (const [sector, { elevation }] of sectors) {
    const delta = wrapDegrees(sector * sectorDegrees - heading);
    if (Math.abs(delta) >= 180 - sectorDegrees / 2) {
      // Directly behind: both ends glow instead of arbitrarily choosing a side.
      add("edge:left", -halfAngle, "left", 0);
      add("edge:right", halfAngle, "right", 0);
    } else if (delta < -halfAngle) add("edge:left", -halfAngle, "left", 0);
    else if (delta > halfAngle) add("edge:right", halfAngle, "right", 0);
    else add(`sector:${sector}`, delta, "", elevation);
  }
  return [...markers.values()]
    .sort(
      (a, b) =>
        Math.abs(a.offsetDegrees) - Math.abs(b.offsetDegrees) ||
        a.offsetDegrees - b.offsetDegrees,
    )
    .slice(0, maxMarkers);
}
