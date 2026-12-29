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

// Human vs human uses the same per-ray damage in both modes. Armour is
// absorbed on the victim's page. WSTR values are for a single pellet.
const HITS = {
  // PvP body, PvP head, bounty PvE weak point
  lever:    [46,   80,   156],
  revolver: [34,   62,   108],
  m77:      [16.5, 26.5,  68],
  bully:    [7.25, 10.4,  22],
  magnum:   [34.8, 42,    80],
  twin_tap: [21.5, 32,    78],
  b33:      [13,   20.5,  54],
  wstr:     [12,   13.2,  30],
  longshot: [80,   130,  288],
  zeus:     [96,   128,  264],
};

export function pvpDamage(def, distance, part) {
  const hits = HITS[def.id];
  if (hits) return hits[part === "weak" ? 1 : 0] * rangeScale(def, distance);
  return damageAtRange(def, distance) * 0.64 * (part === "weak" ? def.headshot : 1);
}

export function bountyWeapon(def) {
  const hits = HITS[def.id];
  return hits ? { ...def, headshot: hits[2] / def.damage } : def;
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
