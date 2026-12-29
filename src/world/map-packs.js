// What a match needs of the map. The campus is one set of files, 32 MB of them; an arena that is closed off
// from the rest of it can come with a set of its own, cut out of the same files (scripts/cut-map.mjs):
// the same triangles, walls and nav nodes, only fewer. A page loads the smallest set that holds the
// match it is about to play, and the campus replaces it when a match asks for more (src/app/runtime.js).
import { SKIRMISH, isSkirmish } from "../match/skirmish-config.js";

export const MAP_FILES = ["campus.glb", "map.json", "ballistic.bin", "nav.bin"];
// id -> where its files are, under public/. `campus` holds everything.
export const MAP_PACKS = Object.freeze({ campus: "campus/", station: "campus/station/" });

// The set a match with these settings is played on.
export function packFor(settings) {
  const pack = isSkirmish(settings) ? SKIRMISH.arenas[settings.arena]?.pack : null;
  return MAP_PACKS[pack] ? pack : "campus";
}
// Whether what is loaded (a pack's id, or null) will do for a match that wants `wanted`.
export const packHolds = (loaded, wanted) => loaded === wanted || loaded === "campus";
