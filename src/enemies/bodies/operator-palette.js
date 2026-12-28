// First-person arm colours and the class-to-suit mapping shared by both views.
// Lobby seats can supply a numeric squad colour while match actors use ids.
import { SURFACE, paintSurface } from "./shape-builder.js";

export const HOUND_PORTRAIT = 0xd40721;
export const TEAM_COLORS = { alpha: 0x00d1e0, hounds: HOUND_PORTRAIT, bravo: HOUND_PORTRAIT };

export function isHound(team) {
  return team === "hounds" || team === "bravo" || team === HOUND_PORTRAIT ||
    (typeof team === "number" && (team === TEAM_COLORS.hounds || team === TEAM_COLORS.bravo));
}

const wolf = {
  gear: 0x151924, pouch: 0x202635, pack: 0x102598, roll: 0x39405b,
  glove: 0x101116, boot: 0x12141b, trim: 0xf3f5f8,
};
const hound = {
  gear: 0x151519, pouch: 0x9c061c, pack: 0x27252d, roll: 0x55081c,
  glove: 0x1e1d24, boot: 0x18161c, trim: 0xedeef3,
};

// Shades are chosen per role so squads stay recognisable even in silhouette
// lighting. The team stripes still use the match's configurable colour.
const uniform = (base, cloth, legs, hard, cloak) => ({ ...base, cloth, legs, hard, cloak });
// The view arms follow the three Meshy suits.
const vanguard = uniform(wolf, 0x111d54, 0x10121a, 0x153fff, 0x132990);
const sentinel = uniform(wolf, 0x161b2b, 0x141622, 0x292e3c, 0x243fbc);
const vulture = uniform(wolf, 0x101429, 0x16192e, 0xebeef6, 0x172a85);
const wolves = { vanguard, sentinel, vulture };
export const SQUAD_ROLES = Object.freeze(Object.keys(wolves));
const hounds = {
  vanguard: uniform(hound, 0x29252c, 0x211e24, 0xe61029, 0xb20823),
  sentinel: uniform(hound, 0x39343b, 0x24232a, 0xe5e6ea, 0xc3041b),
  vulture: uniform(hound, 0x191922, 0x17171f, 0xb40825, 0x940619),
};

// What each slot is made of: the body material reads it per vertex (shape-builder.js SURFACE).
for (const outfit of [...Object.values(wolves), ...Object.values(hounds)]) {
  paintSurface(SURFACE.cloth, outfit.cloth, outfit.legs, outfit.cloak, outfit.roll);
  paintSurface(SURFACE.webbing, outfit.gear, outfit.pouch, outfit.pack);
  paintSurface(SURFACE.leather, outfit.glove, outfit.boot);
  paintSurface(SURFACE.plate, outfit.hard);
  paintSurface(SURFACE.polymer, outfit.trim);
}

// Wolf's shield and ammunition carrier distinguish the default player from the Vanguard bot.
export function operatorRole(style, team) {
  switch (style) {
    case "warden": return isHound(team) ? "vanguard" : "sentinel";
    case "quartermaster": return isHound(team) ? "sentinel" : "vanguard";
    case "ghost": return "vulture";
    case "vanguard": case "sentinel": case "vulture": return style;
    default: return null;
  }
}

export function operatorPalette(styleId, team) {
  const outfits = isHound(team) ? hounds : wolves;
  return outfits[operatorRole(styleId, team) ?? operatorRole("warden", team)];
}
