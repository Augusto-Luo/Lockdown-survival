export function damageAtRange(def, distance) {
  const falloff = def.falloff;
  if (!falloff || !(falloff.end > falloff.start)) return def.damage;
  const t = Math.max(0, Math.min(1, (distance - falloff.start) / (falloff.end - falloff.start)));
  return def.damage * (1 - (1 - falloff.min) * t);
}

export function volleyDamage(def, distance = 0) {
  return damageAtRange(def, distance) * (def.pellets || 1);
}

// Only a human firing at another human uses this profile. Scale each ray
// before the victim applies perks and vest absorption on their own page.
export function pvpDamage(def, distance, part) {
  const head = part === "weak" ? (def.pvpHeadshot ?? def.headshot) : 1;
  return damageAtRange(def, distance) * (def.pvpScale ?? 0.64) * head;
}

// Created once per equipped model and reused by every ray, including pellets.
export function weaponShotProfile(def) {
  return {
    damage: (distance) => damageAtRange(def, distance),
    pvpDamage: (distance, part) => pvpDamage(def, distance, part),
    headshot: def.headshot,
    penetration: def.penetration,
    range: def.range,
  };
}
