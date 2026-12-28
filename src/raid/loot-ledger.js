// One pile of things for everybody in a match: who has which box open, and what is left in it.
// A box is a container of the place, the radio of one of the dead, or a single thing lying on the
// floor; each has a key every page of the match makes alike. One hunter has their hands in a box at
// a time; what they took is gone for all the others.
//
// Two pages can reach for the same box at once, so one of them settles it: the host's ledger is the
// authority, the others ask and are told (src/net/match-link.js carries it). Alone on one page the
// ledger is its own authority and every answer is immediate.
//
// A box nobody has touched is not in here: its contents come from the match's seed, the same on
// every page. Time cores never are: the rules say where they lie and who has them.
import { itemDef } from "./items.js";

export const LEDGER = { guns: 12 }; // guns lying loose at once: past that the one that has lain longest is gone

const isCore = (entry) => itemDef(entry.id)?.kind === "core";
const goods = (items) => items.filter((entry) => !isCore(entry)).map((entry) => ({ ...entry }));
// What another page says is in a box, if it can be believed to be a list of things.
const listed = (items) => Array.isArray(items) && items.length <= 24 && items.every((entry) => itemDef(entry?.id) && entry.qty >= 1) ? goods(items) : null;

// me: this page's hunter. authority: whether this ledger decides. ask(op, key, items, place): tell the
// authority what this page wants ("open", "set", "shut", "put"). tell(records, to): the authority's
// word to every page, or to one. changed(record): something about a box is different here.
//   record: { key, holder: hunter id | null, items: [...] | null (untouched), place: null | { x, y, z, yaw } }
export function createLootLedger({ me = "player", authority = true, ask = () => {}, tell = () => {}, changed = () => {} } = {}) {
  const records = new Map();
  const asked = new Set(); // boxes this page has reached for and has had no answer about
  const leaving = new Set(); // boxes this page is done with, while its own earlier news may still come back

  const wire = (record) => [record.key, record.holder, record.items, record.place];
  const open = (key) => {
    if (!records.has(key)) records.set(key, { key, holder: null, items: null, place: null });
    return records.get(key);
  };
  const gone = (record) => Boolean(record.place && record.items && !record.items.length);

  function publish(record) {
    if (gone(record)) records.delete(record.key);
    changed(record);
    if (authority) tell([wire(record)]);
  }

  function write(record, items) {
    const list = items && goods(items);
    if (list) record.items = list;
  }

  // Of too many loose guns the oldest goes, unless somebody has a hand on it.
  function thin() {
    const guns = [...records.values()].filter((record) => record.place && !record.holder && itemDef(record.items?.[0]?.id)?.kind === "weapon");
    for (const record of guns.slice(0, Math.max(0, guns.length - LEDGER.guns))) {
      record.items = [];
      publish(record);
    }
  }

  const ledger = {
    peek: (key) => records.get(key) || null,
    holds: (key) => records.get(key)?.holder === me && !leaving.has(key),
    /** Reach for a box: true once it is this page's to open, false when somebody else has it, null while nobody has answered. */
    claim(key) {
      const record = records.get(key);
      if (record?.holder === me && !leaving.has(key)) return true;
      if (record?.holder && record.holder !== me) return false;
      if (authority) {
        open(key).holder = me;
        publish(records.get(key));
        return true;
      }
      if (!asked.has(key)) {
        asked.add(key);
        ask("open", key);
      }
      return null;
    },
    /** What is in the box this page holds is now this. */
    set(key, items) {
      const record = records.get(key);
      if (record?.holder !== me) return;
      write(record, items);
      authority ? publish(record) : ask("set", key, record.items);
    },
    /** Hands off. items: what is left (none given: nothing was touched). Safe to call for a box never got. */
    release(key, items = null) {
      const record = records.get(key), mine = record?.holder === me && !leaving.has(key);
      if (!mine && !asked.has(key)) return;
      if (!authority) {
        if (mine || asked.has(key)) leaving.add(key);
        asked.delete(key);
        ask("shut", key, mine && items ? goods(items) : null);
      }
      if (!mine) return;
      write(record, items);
      record.holder = null;
      publish(record);
    },
    /** Things put down on the floor: [{ key, items, place }]. */
    put(things) {
      for (const { key, items, place } of things) {
        const record = open(key);
        Object.assign(record, { items: goods(items), place });
        publish(record);
        if (!authority) ask("put", key, record.items, place);
      }
      if (authority) thin();
    },
    // ---------------------------------------------------------------- between pages
    /** The authority hears what another page's hunter wants. */
    request(from, op, key, items = null, place = null) {
      if (!authority || typeof key !== "string" || !from) return;
      const list = listed(items);
      if (op === "put") {
        const { x, y, z, yaw = 0 } = place || {};
        if (records.has(key) || !list?.length || ![x, y, z, yaw].every(Number.isFinite)) return;
        ledger.put([{ key, items: list, place: { x, y, z, yaw } }]);
        return;
      }
      // Something loose that is not on the list any more has been taken.
      if (op === "open" && !records.has(key) && key.startsWith("loose:")) return void tell([[key, null, [], { x: 0, y: 0, z: 0, yaw: 0 }]], from);
      const record = op === "open" ? open(key) : records.get(key);
      if (!record) return;
      if (op === "open") {
        if (record.holder && record.holder !== from) return void tell([wire(record)], from);
        record.holder = from;
      } else {
        if (record.holder !== from) return;
        if (list) record.items = list;
        if (op === "shut") record.holder = null;
      }
      publish(record);
    },
    /** What the authority says. */
    receive(list) {
      if (authority || !Array.isArray(list)) return;
      for (const [key, holder, items, place] of list) {
        const mine = holder === me;
        if (leaving.has(key)) {
          if (mine) continue; // from before this page let go of it
          leaving.delete(key);
        }
        const granted = mine && asked.has(key), record = open(key);
        if (asked.has(key) && (holder || (items && !items.length))) asked.delete(key);
        // While it is open here, what is in it is this page's to say.
        if (!mine || granted || record.holder !== me) record.items = items;
        Object.assign(record, { holder, place });
        publish(record);
      }
    },
    /** For a page that has just come in. */
    all: () => [...records.values()].map(wire),
    /** That hunter is gone: whatever they had open is free again. */
    leave(id) {
      if (!authority) return;
      for (const record of [...records.values()]) if (record.holder === id) {
        record.holder = null;
        publish(record);
      }
    },
  };
  return ledger;
}
