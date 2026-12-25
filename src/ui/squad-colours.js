// One colour per squad, shared by the lobby, the transitions and the team marks on the models.
// The values live with the models (TEAM_COLORS); a team the models do not know takes a default
// by its place in the match config.
import { TEAM_COLORS } from "../enemies/operator-mesh.js";
import { BOUNTY } from "../match/bounty-config.js";

const DEFAULTS = [0x00d1e0, 0xff6a1a];

// 0xRRGGBB, for the models and the stage lights.
export function squadHex(id) {
  if (TEAM_COLORS[id] !== undefined) return TEAM_COLORS[id];
  const index = BOUNTY.teams.findIndex((team) => team.id === id);
  return DEFAULTS[Math.max(0, index) % DEFAULTS.length];
}
// "#RRGGBB", for CSS.
export const squadColour = (id) => `#${squadHex(id).toString(16).padStart(6, "0").toUpperCase()}`;
export const squadNumber = (id) => String(BOUNTY.teams.findIndex((team) => team.id === id) + 1).padStart(2, "0");
