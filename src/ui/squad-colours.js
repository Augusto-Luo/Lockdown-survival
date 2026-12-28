// Front-end accents for the lobby, portrait lights and deployment sequence.
import { HOUND_PORTRAIT, TEAM_COLORS, isHound } from "../enemies/bodies/operator-palette.js";
import { BOUNTY } from "../match/bounty-config.js";

const DEFAULTS = [0x00d1e0, HOUND_PORTRAIT];

// 0xRRGGBB, for the models and the stage lights.
export function squadHex(id) {
  if (isHound(id)) return HOUND_PORTRAIT;
  if (TEAM_COLORS[id] !== undefined) return TEAM_COLORS[id];
  const index = BOUNTY.teams.findIndex((team) => team.id === id);
  return DEFAULTS[Math.max(0, index) % DEFAULTS.length];
}
// "#RRGGBB", for CSS.
export const squadColour = (id) => `#${squadHex(id).toString(16).padStart(6, "0").toUpperCase()}`;
export const squadInk = (id) => squadHex(id) === HOUND_PORTRAIT ? "#FFFFFF" : "#0B0C0D";
export const squadNumber = (id) => String(BOUNTY.teams.findIndex((team) => team.id === id) + 1).padStart(2, "0");
