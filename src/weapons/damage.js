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

// Bounty only. Per-ray damage before armour, including per-pellet values.
// Keep the original ladder and garrison profiles independent of bounty tuning.
const BOUNTY_HITS = {
  // PvP body, PvP head, PvE weak point
  lever: [54, 108, 156], revolver: [39, 74, 108],
  m77: [13.2, 26.4, 38.5], bully: [9.1, 15, 22], magnum: [35, 46, 80],
  twin_tap: [28, 49, 78], b33: [18, 34, 54], wstr: [13.25, 16, 30],
  longshot: [87, 216, 288], zeus: [110, 170, 264],
};

export function bountyWeapon(def) {
  const values = BOUNTY_HITS[def.id];
  if (!values) return def;
  const [body, head, weak] = values;
  return { ...def, pvpScale: body / def.damage, pvpHeadshot: head / body, headshot: weak / def.damage };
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
