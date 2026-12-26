// The same fabrics, plates, leather and hardware on the body and view model.
// Lobby seats can supply a numeric squad colour while match actors use ids.
import { SURFACE, paintSurface } from "./shape-builder.js";

export const TEAM_COLORS = { alpha: 0x00d1e0, hounds: 0xff6a1a, bravo: 0xff6a1a };

export function isHound(team) {
  return team === "hounds" || team === "bravo" ||
    (typeof team === "number" && (team === TEAM_COLORS.hounds || team === TEAM_COLORS.bravo));
}

const wolf = {
  gear: 0x202f3b, pouch: 0x354956, pack: 0x304652, roll: 0x5b7378,
  glove: 0x1a232d, boot: 0x202831, trim: 0xcadddf,
};
const hound = {
  gear: 0x462d24, pouch: 0x815139, pack: 0x673a23, roll: 0x988059,
  glove: 0x49291e, boot: 0x43271d, trim: 0xe2b467,
};

// Shades are chosen per role so squads stay recognisable even in silhouette
// lighting. The team stripes still use the match's configurable colour.
const uniform = (base, cloth, legs, hard, cloak) => ({ ...base, cloth, legs, hard, cloak });
const wolves = {
  warden: uniform(wolf, 0x405a68, 0x263440, 0xb6ccd3, 0x526c79),
  ghost: uniform(wolf, 0x293a48, 0x202b38, 0x7492a3, 0x48596c),
  quartermaster: uniform(wolf, 0x627782, 0x343e4a, 0x8da8ad, 0x465a6a),
  vanguard: uniform(wolf, 0x253544, 0x273540, 0x66849b, 0x3a5467),
  sentinel: uniform(wolf, 0x354653, 0x293a4d, 0x8ca3b7, 0x516879),
  vulture: uniform(wolf, 0x334657, 0x1f2d39, 0x91a8b8, 0x617b8a),
};
const hounds = {
  warden: uniform(hound, 0x8d412d, 0x45342b, 0xac7949, 0xb5532c),
  ghost: uniform(hound, 0x59362c, 0x3d3029, 0x93633f, 0x913c28),
  quartermaster: uniform(hound, 0xb18b55, 0x5e4734, 0xae723d, 0xb65028),
  vanguard: uniform(hound, 0x81352a, 0x322c2d, 0x6e4733, 0xb34329),
  sentinel: uniform(hound, 0x9a6537, 0x473a32, 0x845337, 0xbc915d),
  vulture: uniform(hound, 0x704033, 0x46332a, 0x985231, 0xa36338),
};

// What each slot is made of: the body material reads it per vertex (shape-builder.js SURFACE).
for (const outfit of [...Object.values(wolves), ...Object.values(hounds)]) {
  paintSurface(SURFACE.cloth, outfit.cloth, outfit.legs, outfit.cloak, outfit.roll);
  paintSurface(SURFACE.webbing, outfit.gear, outfit.pouch, outfit.pack);
  paintSurface(SURFACE.leather, outfit.glove, outfit.boot);
  paintSurface(SURFACE.plate, outfit.hard);
  paintSurface(SURFACE.polymer, outfit.trim);
}

export function operatorPalette(styleId, team) {
  const outfits = isHound(team) ? hounds : wolves;
  return outfits[styleId] ?? outfits.warden;
}
