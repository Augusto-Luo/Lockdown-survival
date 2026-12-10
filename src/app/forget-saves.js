// Players are never saved: no account, no loadout, no tally survive the page. Earlier builds kept
// the loadout and a match tally in localStorage; this drops those keys once at boot. Device
// settings (src/ui/menus.js: graphics, sensitivity, invert Y, volume, FOV) are not player data and
// stay where they are.
const LEGACY_PLAYER_SAVES = ["lockdown.bounty.v1", "lockdown.extraction.v1"];

export function forgetPlayerSaves(storage = globalThis.localStorage) {
  try {
    for (const key of LEGACY_PLAYER_SAVES) storage?.removeItem?.(key);
  } catch {}
}
