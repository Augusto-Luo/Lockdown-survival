// Persistent stash, credits, loadout and the per-raid backpack.
// The stash lives in localStorage; raid loot only joins it after extraction.
import { itemDef } from "./items.js";
import { kitDef } from "./kits.js";
import { addItem } from "./item-stacks.js";

const STORAGE_KEY = "lockdown.extraction.v1";
const BACKPACK_SLOTS = 12;

const DEFAULT_STATE = {
  credits: 1500,
  stash: [
    { id: "m77", qty: 1 },
    { id: "bully", qty: 1 },
    { id: "vest_1", qty: 1 },
    { id: "bandage", qty: 2 },
  ],
  loadout: { kit: "assault", primary: "m77", armor: "vest_1", character: "warden" },
  raids: 0,
  extractions: 0,
  kills: 0,
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createInventory(storage) {
  const store =
    storage ||
    (typeof localStorage !== "undefined"
      ? localStorage
      : { getItem: () => null, setItem: () => {} });

  let state = clone(DEFAULT_STATE);
  try {
    const saved = JSON.parse(store.getItem(STORAGE_KEY) || "null");
    if (saved && Array.isArray(saved.stash)) {
      state = { ...clone(DEFAULT_STATE), ...saved };
      state.loadout = { ...clone(DEFAULT_STATE.loadout), ...(saved.loadout || {}) };
    }
  } catch {}

  const save = () => {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  };

  const backpack = { items: [], slots: BACKPACK_SLOTS };

  function countIn(list, id) {
    const entry = list.find((item) => item.id === id);
    return entry ? entry.qty : 0;
  }

  function addTo(list, id, qty = 1, slotLimit = null, durability = undefined) {
    const result = addItem(list, { id, qty, ...(durability == null ? {} : { durability }) }, slotLimit ?? Number.MAX_SAFE_INTEGER);
    if (result.ok) list.splice(0, list.length, ...result.items);
    return result.ok;
  }

  return {
    state,
    backpack,
    loadout: () => state.loadout,
    save,
    addToStash(id, qty = 1) {
      const ok = addTo(state.stash, id, qty);
      if (ok) save();
      return ok;
    },
    takeFromStash(id, qty = 1) {
      const have = countIn(state.stash, id);
      if (have < qty) return false;
      let remaining = qty;
      for (let i = state.stash.length - 1; i >= 0 && remaining > 0; i--) {
        const entry = state.stash[i];
        if (entry.id !== id) continue;
        const take = Math.min(entry.qty, remaining);
        entry.qty -= take;
        remaining -= take;
        if (entry.qty <= 0) state.stash.splice(i, 1);
      }
      save();
      return true;
    },
    applyKit(id) {
      const kit = kitDef(id);
      state.loadout.kit = kit.id;
      state.loadout.primary = kit.primary;
      state.loadout.armor = kit.armor;
      save();
      return true;
    },
    equip(slot, id) {
      if (slot === "character") {
        state.loadout.character = id;
        save();
        return true;
      }
      if (id && !itemDef(id)) return false;
      // Kit-provided weapons and armour can be customised independently of the
      // warehouse; other equipment still requires an owned stash entry.
      if (!["primary", "armor"].includes(slot) && id && countIn(state.stash, id) < 1) return false;
      state.loadout[slot] = id;
      save();
      return true;
    },
    sell(id, qty = 1) {
      const def = itemDef(id);
      if (!def) return false;
      if (!this.takeFromStash(id, qty)) return false;
      state.credits += def.value * qty;
      save();
      return true;
    },
    buy(id) {
      const def = itemDef(id);
      if (!def || state.credits < def.value) return false;
      state.credits -= def.value;
      this.addToStash(id, 1);
      save();
      return true;
    },
    startRaid() {
      backpack.items = [];
      state.raids++;
      const supplies = kitDef(state.loadout.kit).supplies.map((entry) => ({ ...entry }));
      save();
      return { ...state.loadout, supplies };
    },
    loot(id, qty = 1) {
      return addTo(backpack.items, id, qty, BACKPACK_SLOTS);
    },
    lootEntry(entry) {
      const result = addItem(backpack.items, entry, BACKPACK_SLOTS);
      if (result.ok) backpack.items = result.items;
      return result.ok;
    },
    backpackValue() {
      return backpack.items.reduce((sum, entry) => {
        const def = itemDef(entry.id);
        return sum + (def && def.kind === "valuable" ? def.value * entry.qty : 0);
      }, 0);
    },
    // Successful extraction: valuables convert to credits, the rest is stashed.
    extract() {
      let credits = 0;
      for (const entry of backpack.items) {
        const def = itemDef(entry.id);
        if (!def) continue;
        if (def.kind === "valuable") credits += def.value * entry.qty;
        else addTo(state.stash, entry.id, entry.qty, null, entry.durability);
      }
      state.credits += credits;
      state.extractions++;
      const summary = { credits, items: backpack.items.map((entry) => ({ ...entry })) };
      backpack.items = [];
      save();
      return summary;
    },
    die() {
      const lost = backpack.items.map((entry) => ({ ...entry }));
      backpack.items = [];
      save();
      return { lost };
    },
    recordKills(count) {
      state.kills += count;
      save();
    },
  };
}
