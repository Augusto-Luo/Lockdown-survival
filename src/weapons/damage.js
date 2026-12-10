export function damageAtRange(def, distance) {
  const falloff = def.falloff;
  if (!falloff || !(falloff.end > falloff.start)) return def.damage;
  const t = Math.max(0, Math.min(1, (distance - falloff.start) / (falloff.end - falloff.start)));
  return def.damage * (1 - (1 - falloff.min) * t);
}

export function volleyDamage(def, distance = 0) {
  return damageAtRange(def, distance) * (def.pellets || 1);
}

// Created once per equipped model and reused by every ray, including pellets.
export function weaponShotProfile(def) {
  return {
    damage: (distance) => damageAtRange(def, distance),
    headshot: def.headshot,
    penetration: def.penetration,
    range: def.range,
  };
}
