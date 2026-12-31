// What somebody who left a hunt early, by a beacon and without the Boss's core, goes into the next one
// with: what they came out with, time cores aside. The player's own page says what that is, the room
// keeps it for them (src/net/room.js), and the next hunt hands it out again (src/raid/raid.js).
//
//   gear { guns: [id, id | null], armor: [id, durability] | null, items: [[id, qty, durability?], …] }
import { itemDef } from "../raid/items.js";

const SLOTS = 12; // cells of a pack
const whole = (value, least, most) => Number.isInteger(value) && value >= least && value <= most;
const isKind = (id, ...kinds) => typeof id === "string" && kinds.includes(itemDef(id)?.kind);

/** The gear of a hunter as they stand: `slots` of the weapon, `armor` (armor.js) and `items` of the pack. */
export function packGear({ slots, armor, items }) {
  const guns = (slots || []).filter(Boolean);
  return {
    guns: [guns[0] ?? null, guns[1] ?? null],
    armor: armor?.id ? [armor.id, Math.round(armor.durability)] : null,
    items: items.filter(({ id }) => !isKind(id, "core")).map(({ id, qty, durability }) => (durability == null ? [id, qty] : [id, qty, Math.round(durability)])),
  };
}

/** The same, out of what a page sent: only what a pack can hold, in a new object; null for anything else. */
export function readGear(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.guns) || !Array.isArray(raw.items)) return null;
  const [first, second = null] = raw.guns, vest = raw.armor ?? null;
  if (raw.guns.length > 2 || !isKind(first, "weapon") || (second !== null && !isKind(second, "weapon"))) return null;
  const worn = (id, durability) => isKind(id, "armor") && whole(durability, 0, itemDef(id).durability);
  if (vest !== null && !(Array.isArray(vest) && worn(vest[0], vest[1]))) return null;
  if (raw.items.length > SLOTS) return null;
  const items = [];
  for (const entry of raw.items) {
    if (!Array.isArray(entry)) return null;
    const [id, qty, durability = null] = entry;
    if (!isKind(id, "weapon", "armor", "medical", "armor_kit", "ammo", "throwable") || !whole(qty, 1, itemDef(id).stack || 1)) return null;
    if (durability !== null && !worn(id, durability)) return null;
    items.push(durability === null ? [id, qty] : [id, qty, durability]);
  }
  return { guns: [first, second], armor: vest && [vest[0], vest[1]], items };
}

/** The cells of the pack it comes in. */
export const gearItems = (gear) => gear.items.map(([id, qty, durability = null]) => (durability === null ? { id, qty } : { id, qty, durability }));
