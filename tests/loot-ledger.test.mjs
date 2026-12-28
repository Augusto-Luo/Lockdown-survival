// One pile of things for a whole match: two pages and the one that settles between them.
import test from "node:test";
import assert from "node:assert/strict";
import { LEDGER, createLootLedger } from "../src/raid/loot-ledger.js";
import { swapIds } from "../src/net/sync.js";

// The host "h" and two guests, their messages held until pump().
function table() {
  const queue = [], pages = {};
  const seat = { h: "alpha-1", g: "hounds-1", k: "hounds-2" };
  const over = (value, from, to) => swapIds(swapIds(JSON.parse(JSON.stringify(value)), "player", seat[from]), seat[to], "player");
  for (const id of ["h", "g", "k"]) {
    const seen = [];
    pages[id] = Object.assign(createLootLedger({
      authority: id === "h",
      ask: (...request) => queue.push(() => pages.h.request(seat[id], ...over(request, id, "h"))),
      tell: (records, to) => { for (const other of ["g", "k"]) if (!to || to === seat[other]) queue.push(() => pages[other].receive(over(records, "h", other))); },
      changed: (record) => seen.push({ ...record }),
    }), { seen });
  }
  return { ...pages, pump() { while (queue.length) queue.shift()(); } };
}
const med = { id: "medkit", qty: 1 }, ammo = { id: "bandage", qty: 2 };

test("two reach for one box: the first the host hears of gets it, and what they took is gone for all", () => {
  const { h, g, k, pump } = table();
  assert.equal(g.claim("stash:a"), null, "nobody has answered yet");
  assert.equal(k.claim("stash:a"), null);
  pump();
  assert.deepEqual([g.claim("stash:a"), k.claim("stash:a"), h.claim("stash:a")], [true, false, false]);
  g.set("stash:a", [med, ammo]);
  pump();
  assert.equal(k.peek("stash:a").items.length, 2);
  g.release("stash:a", [ammo]);
  pump();
  assert.deepEqual([h, g, k].map((page) => [page.peek("stash:a").holder, page.peek("stash:a").items]), Array(3).fill([null, [ammo]]));
  assert.equal(h.claim("stash:a"), true, "free again");
  pump();
  assert.deepEqual([h.peek("stash:a").items, g.claim("stash:a")], [[ammo], false]);
});

test("a page's own news coming back does not undo what it has done since", () => {
  const { h, g, pump } = table();
  g.claim("stash:a"); pump();
  g.set("stash:a", [med, ammo]);
  g.set("stash:a", [ammo]);
  g.release("stash:a", []);
  assert.equal(g.claim("stash:a"), null, "reached for again before any of it has gone round");
  pump();
  assert.deepEqual([g.claim("stash:a"), g.peek("stash:a").items], [true, []]);
  g.release("stash:a", []);
  pump();
  // let go of before the answer came: the host does not keep it for them
  g.claim("stash:b");
  g.release("stash:b");
  pump();
  assert.deepEqual([g.holds("stash:b"), h.peek("stash:b").holder, h.claim("stash:b")], [false, null, true]);
});

test("one gun on the floor goes to one pair of hands; the floor holds so many", () => {
  const { h, g, k, pump } = table(), place = { x: 1, y: 0, z: 2, yaw: 0 };
  g.put([{ key: "loose:hounds-1:1", items: [{ id: "m77", qty: 1 }], place }]);
  pump();
  assert.ok([h, g, k].every((page) => page.peek("loose:hounds-1:1")?.place.x === 1));
  h.claim("loose:hounds-1:1");
  k.claim("loose:hounds-1:1");
  h.release("loose:hounds-1:1", []);
  pump();
  assert.ok([h, g, k].every((page) => !page.peek("loose:hounds-1:1")), "gone from every page");
  k.claim("loose:hounds-1:1");
  pump();
  assert.ok(!k.holds("loose:hounds-1:1"), "and cannot be taken twice");
  for (let i = 0; i <= LEDGER.guns; i++) (i % 2 ? g : k).put([{ key: `loose:x:${i}`, items: [{ id: "m77", qty: 1 }], place }]);
  pump();
  assert.deepEqual([h, g, k].map((page) => page.all().length), Array(3).fill(LEDGER.guns));
  assert.equal(h.peek("loose:x:0"), null, "the oldest went");
});

test("a page that comes in late is told, one that leaves lets go, and nonsense is ignored", () => {
  const { h, g, k, pump } = table();
  g.claim("stash:a"); pump();
  g.set("stash:a", [med]); pump();
  h.leave("hounds-1"); pump();
  assert.equal(k.claim("stash:a"), null); pump();
  assert.deepEqual([k.holds("stash:a"), k.peek("stash:a").items], [true, [med]]);
  h.request("hounds-1", "set", "stash:a", []);
  h.request("hounds-2", "set", "stash:a", [{ id: "no-such-thing", qty: 1 }]);
  h.request("hounds-1", "put", "loose:y:1", [med], { x: 0, y: "up", z: 0 });
  assert.deepEqual([h.peek("stash:a").items, h.peek("loose:y:1")], [[med], null]);
  const late = createLootLedger({ authority: false });
  late.receive(h.all());
  assert.deepEqual([late.claim("stash:a"), late.peek("stash:a").items], [false, [med]]);
});
