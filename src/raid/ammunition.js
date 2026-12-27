import { ammoFor, itemDef } from "./items.js";
import { addItem, roomFor } from "./item-stacks.js";

// Keep the backpack itself as the only reserve. Moves and sorts can replace its items array.
export function createAmmoStore(backpack) {
  function count(weapon) {
    const id = ammoFor(weapon);
    return backpack.items.reduce((sum, entry) => entry.id === id ? sum + entry.qty : sum, 0);
  }

  // Called at magazine insertion. Empty small stacks first to free a slot when possible.
  function take(weapon, rounds) {
    const id = ammoFor(weapon);
    if (!id || !Number.isInteger(rounds) || rounds <= 0) return 0;
    let remaining = rounds;
    const stacks = backpack.items.filter((entry) => entry.id === id).sort((a, b) => a.qty - b.qty);
    for (const entry of stacks) {
      const n = Math.min(entry.qty, remaining);
      remaining -= n;
      entry.qty -= n;
      if (!entry.qty) backpack.items.splice(backpack.items.indexOf(entry), 1);
      if (!remaining) break;
    }
    return rounds - remaining;
  }

  function add(weapon, rounds) {
    const id = ammoFor(weapon);
    if (!id || !Number.isInteger(rounds) || rounds <= 0) return 0;
    const qty = Math.min(rounds, roomFor(backpack.items, { id }, backpack.slots));
    if (!qty) return 0;
    backpack.items = addItem(backpack.items, { id, qty }, backpack.slots).items;
    return qty;
  }

  // Only used in skirmish: a new rung replaces the previous gun and its ammunition.
  function issue(weapon, rounds) {
    backpack.items = backpack.items.filter((entry) => itemDef(entry.id).kind !== "ammo");
    return add(weapon, rounds);
  }

  return { count, take, add, issue };
}
