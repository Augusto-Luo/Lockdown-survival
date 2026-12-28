// What the lobby's group portrait shows, fetched while the player is still on the title: the six
// suits, a primary for each Wolf kit and the two Hound guns. The stage (squad-stage.js) asks the
// same loaders for them, so whatever is here already is there at once.
//
//   fetchSquad()    the downloads only, quietly: nothing is parsed, the opening keeps its frames.
//                   Not on a connection that asks to save data, unless they are needed `now`
//   decodeSquad()   parse them, one after another (once the title has printed in)
//   squadProgress() 0..1 of the downloads
//
// Nothing here can fail the lobby: a file that did not come is asked for again by the stage.
import { hasArrived, hold, progressOf } from "../app/preload.js";
import { SQUAD_ROLES } from "../enemies/bodies/operator-palette.js";
import { hasSquadMesh, loadSquadMesh, squadMeshUrl } from "../enemies/bodies/squad-models.js";
import { KITS } from "../raid/kits.js";
import { ARSENAL, hasWeaponSource, loadWeaponSource, weaponUrl } from "../weapons/arsenal.js";

const suits = [
  ...["wolves", "hounds"].flatMap((squad) => SQUAD_ROLES.map((role) => [squad, role])),
  ["hounds", "revolver"], ["hounds", "lever"],
];
const guns = () => [...new Set(KITS.map((kit) => kit.primary))].map((id) => ARSENAL.find((def) => def.id === id)).filter(Boolean);

// Smallest first: the suits, then the guns.
export const squadFiles = () => [
  ...suits.map(([squad, name]) => ({ url: squadMeshUrl(squad, name), taken: () => hasSquadMesh(squadMeshUrl(squad, name)), load: () => loadSquadMesh(squad, name) })),
  ...guns().map((def) => ({ url: weaponUrl(def), taken: () => hasWeaponSource(def), load: () => loadWeaponSource(def) })),
];

export function fetchSquad({ now = false } = {}) {
  if (!now && globalThis.navigator?.connection?.saveData) return;
  // (one a loader already has, or has had, is not downloaded again)
  for (const { url, taken } of squadFiles()) if (!taken() && !hasArrived(url)) hold(url, { priority: now ? "auto" : "low" });
}

let decoding = null;
export function decodeSquad() {
  return (decoding ??= (async () => {
    for (const { load } of squadFiles()) await load().catch(() => {});
  })().finally(() => { decoding = null; }));
}

export const squadProgress = () => progressOf(squadFiles().map((file) => file.url));
