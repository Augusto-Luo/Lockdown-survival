// Location-owned extraction state: entering another zone never transfers a hold.
export function nearestExtraction(points, position, range = 4) {
  let nearest = null, distance = range;
  for (const point of points || []) {
    const next = point.pos.distanceTo(position);
    if (next < Math.min(distance, point.radius ?? range) && Math.abs(point.pos.y - position.y) < 2.2) {
      nearest = point;
      distance = next;
    }
  }
  return nearest;
}

export function updateExtraction({ points, position, activePoint = null, elapsed = -1, interact = false, dt = 0, duration = 8, enabled = true, unlockIn = 0 }) {
  const nearby = nearestExtraction(points, position);
  let cancelled = false, completed = false;
  if (!enabled) {
    const seconds = Math.max(0, Math.ceil(unlockIn));
    const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    return {
      activePoint: null, elapsed: -1,
      cancelled: Boolean(activePoint || elapsed >= 0), completed: false, progress: null,
      prompt: nearby ? `撤离点 ${clock} 后开启 · ${nearby.label}` : "",
    };
  }
  if (elapsed < 0 && nearby && interact) { activePoint = nearby; elapsed = 0; }
  if (elapsed >= 0) {
    if (!activePoint || activePoint.pos.distanceTo(position) > 5) {
      activePoint = null; elapsed = -1; cancelled = true;
    } else {
      elapsed += dt;
      if (elapsed >= duration) completed = true;
    }
  }
  return {
    activePoint, elapsed, cancelled, completed,
    progress: elapsed >= 0 ? Math.min(1, elapsed / duration) : null,
    prompt: elapsed >= 0 ? `撤离中 ${Math.max(0, Math.ceil(duration - elapsed))}s · ${activePoint?.label || ""}` :
      nearby ? `按 F 撤离 · ${nearby.label}（${duration} 秒）` : "",
  };
}
