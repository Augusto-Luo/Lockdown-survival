// The loadout picked before a match and the backpack carried during it. Everything lives in memory
// for as long as the page is open: no account, no save, no stash, no money. The room
// (src/net/room.js) owns the choice of operator and kit; the raid copies it in with setLoadout.
// The match tally is for this session only.
import { itemDef } from "./items.js";
import { KITS, kitDef } from "./kits.js";
import { CHARACTERS } from "./characters.js";
import { createAmmoStore } from "./ammunition.js";
import { addItem, cloneItems, roomFor } from "./item-stacks.js";
import { gearItems } from "../match/kept-gear.js";

const BACKPACK_SLOTS = 12;

export function createInventory() {
  const state = {
    loadout: { kit: KITS[0].id, character: Object.keys(CHARACTERS)[0] },
    record: { matches: 0, wins: 0, kills: 0 },
  };

  const backpack = { items: [], slots: BACKPACK_SLOTS };
  let inMatch = false;

  function choose(field, id, valid) {
    if (!valid) return false;
    state.loadout[field] = id;
    return true;
  }

  return {
    state,
    backpack,
    ammo: createAmmoStore(backpack),
    loadout: () => state.loadout,
    selectKit: (id) => choose("kit", id, kitDef(id).id === id),
    selectCharacter: (id) => choose("character", id, Boolean(CHARACTERS[id])),
    // The room's choice for this player ({ character, kit }); anything unknown is ignored.
    setLoadout({ character, kit } = {}) {
      if (character != null) choose("character", character, Boolean(CHARACTERS[character]));
      if (kit != null) choose("kit", kit, kitDef(kit).id === kit);
      return state.loadout;
    },
    // What the player walks in with: the kit's weapon and armour worn, its supplies in the pack. Or, with
    // `gear` (src/match/kept-gear.js), what they got out of the last hunt with, as worn as it was.
    startMatch(kit = kitDef(state.loadout.kit), gear = null) {
      inMatch = true;
      const supplies = gear ? gearItems(gear) : kit.supplies, [primary, secondary] = gear ? gear.guns : [kit.primary, kit.secondary];
      const [armor, durability = null] = gear ? gear.armor || [null] : [kit.armor];
      backpack.items = cloneItems(supplies);
      state.record.matches++;
      return {
        kit: kit.id, primary, ...(secondary && { secondary }), armor, ...(durability != null && { durability }), supplies: cloneItems(supplies),
        character: state.loadout.character,
      };
    },
    // 3v3 对抗: the kit's supplies again when the player is put back (nothing else changes hands there).
    restock() {
      if (inMatch) backpack.items = cloneItems(kitDef(state.loadout.kit).supplies);
    },
    // 3v3 对抗, a step up the ladder: every supply of the kit topped up to what the kit issues
    // (what is carried beyond that is kept), and one `extra` on top.
    resupply(extra = null) {
      if (!inMatch) return;
      for (const item of kitDef(state.loadout.kit).supplies) {
        if (itemDef(item.id).kind === "ammo") continue;
        const have = backpack.items.reduce((n, entry) => n + (entry.id === item.id ? entry.qty : 0), 0);
        if (have < item.qty) this.loot(item.id, item.qty - have);
      }
      if (extra) this.loot(extra, 1);
    },
    // Collect what fits, leaving excess rounds and unselected equipment in the container. `keep`: cells
    // to leave free for something that is on its way.
    takeAll(items, filter = null, keep = 0) {
      let blocked = false, moved = 0;
      for (let i = items.length - 1; i >= 0; i--) {
        const entry = items[i];
        if (filter && !filter(entry)) continue;
        const qty = Math.min(entry.qty, roomFor(backpack.items, entry, backpack.slots - keep));
        if (qty && this.lootEntry({ ...entry, qty })) {
          moved++;
          entry.qty -= qty;
        }
        if (entry.qty) blocked = true;
        else items.splice(i, 1);
      }
      return { moved, blocked };
    },
    consume(id) {
      if (itemDef(id)?.kind === "ammo") return false;
      const index = backpack.items.findIndex((entry) => entry.id === id);
      if (index < 0) return false;
      if (--backpack.items[index].qty === 0) backpack.items.splice(index, 1);
      return true;
    },
    loot(id, qty = 1) {
      if (!itemDef(id)) return false;
      const result = addItem(backpack.items, { id, qty }, BACKPACK_SLOTS);
      if (result.ok) backpack.items = result.items;
      return result.ok;
    },
    lootEntry(entry) {
      const result = addItem(backpack.items, entry, BACKPACK_SLOTS);
      if (result.ok) backpack.items = result.items;
      return result.ok;
    },
    // The match is over, won or lost: the pack is gone either way.
    endMatch({ won = false, kills = 0 } = {}) {
      if (!inMatch) return state.record;
      inMatch = false;
      backpack.items = [];
      if (won) state.record.wins++;
      state.record.kills += Math.max(0, kills | 0);
      return state.record;
    },
  };
}
