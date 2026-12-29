function rangeScale(def, distance) {
  const falloff = def.falloff;
  if (!falloff || !(falloff.end > falloff.start)) return 1;
  const t = Math.max(0, Math.min(1, (distance - falloff.start) / (falloff.end - falloff.start)));
  return 1 - (1 - falloff.min) * t;
}

export function damageAtRange(def, distance) {
  return def.damage * rangeScale(def, distance);
}

export function volleyDamage(def, distance = 0) {
  return damageAtRange(def, distance) * (def.pellets || 1);
}

// All player-fired rays share the same pre-armour profile. Each target
// resolves its own shield and armour after the hit.
export function weaponShotProfile(def) {
  return {
    damage: (distance) => damageAtRange(def, distance),
    headshot: def.headshot,
    penetration: def.penetration,
    range: def.range,
  };
}
