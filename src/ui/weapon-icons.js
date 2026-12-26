// One side-on outline per gun, muzzle to the left, in a 120 x 40 box. The outlines are traced from
// the weapon models themselves (scripts/bake-weapon-icons.mjs writes weapon-icon-paths.js), so a
// slot in the bag or on the HUD shows the gun the player is holding. Pure strings: safe in Node.
import { WEAPON_ICON_BOX, WEAPON_ICON_PATHS } from "./weapon-icon-paths.js";

export { WEAPON_ICON_BOX };
export const weaponPath = (id) => WEAPON_ICON_PATHS[id] || WEAPON_ICON_PATHS.m77;
export const weaponIcon = (id) => `<svg viewBox="${WEAPON_ICON_BOX}" aria-hidden="true"><path d="${weaponPath(id)}"/></svg>`;
export const WEAPON_ICON_IDS = Object.keys(WEAPON_ICON_PATHS);
