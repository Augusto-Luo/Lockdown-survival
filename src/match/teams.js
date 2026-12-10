// Who is in the match and who may shoot whom. A combatant is a slot, not a brain: a bot slot can be
// taken by a networked player later without the rules noticing.
//   { id, team, kind: "player" | "bot" | "garrison", archetype, name, body }
// `body` is whatever carries the live position (`body.pos` with x, y, z).

export const GARRISON = "garrison";

export function createRoster() {
  const byId = new Map();
  const roster = {
    add(entry) {
      if (!entry?.id || byId.has(entry.id)) throw new Error(`roster: bad or duplicate id ${entry?.id}`);
      const combatant = { kind: "bot", archetype: null, name: entry.id, body: null, ...entry };
      byId.set(combatant.id, combatant);
      return combatant;
    },
    remove(id) { byId.delete(id); },
    clear() { byId.clear(); },
    get: (id) => byId.get(id) || null,
    get list() { return [...byId.values()]; },
    // Everyone who can win: garrison units are never hunters.
    get hunters() { return roster.list.filter((c) => c.kind !== GARRISON); },
    get teams() { return [...new Set(roster.hunters.map((c) => c.team))]; },
    members: (team) => roster.list.filter((c) => c.team === team),
    mates: (id) => {
      const self = byId.get(id);
      return self ? roster.list.filter((c) => c.team === self.team && c.id !== id && c.kind !== GARRISON) : [];
    },
    // The garrison fights every team but not itself; teams fight each other and the garrison.
    hostile(a, b) {
      const one = typeof a === "string" ? byId.get(a) : a, other = typeof b === "string" ? byId.get(b) : b;
      return Boolean(one && other && one !== other && one.team !== other.team);
    },
  };
  return roster;
}
