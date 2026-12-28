import test from "node:test";
import assert from "node:assert/strict";
import { itemIcon } from "../src/ui/item-icons.js";
import { weaponIcon } from "../src/ui/weapon-icons.js";
import { coreItemId, ITEMS } from "../src/raid/items.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { itemCell, kg } from "../src/raid/grid.js";
import { WHEEL_ITEMS, wheelSector } from "../src/raid/item-wheel.js";
import { wheelMarkup } from "../src/raid/wheel-view.js";

test("each field item has distinct artwork, and guns use the baked model silhouettes", () => {
  const icons = new Set([itemIcon("unknown")]);
  for (const [id, def] of Object.entries(ITEMS)) {
    const icon = itemIcon(id);
    assert.ok(!icons.has(icon), id);
    icons.add(icon);
    assert.ok(itemCell({ id, qty: 1 }).includes(icon), id);
    if (def.kind === "weapon") assert.equal(icon, weaponIcon(id));
    else assert.match(icon, /class="item-glyph"/);
  }
});

test("a time core carries its title's colour and one mark for every beat", () => {
  for (const { id, colour, beats } of BOUNTY.elites.titles) {
    const icon = itemIcon(coreItemId(id)), [, ring, marks] = icon.match(/<path opacity="\.62" d="([^"]+)"\/><path d="([^"]+)"/);
    assert.ok(icon.includes(`fill="#${colour.toString(16).padStart(6, "0")}"`), id);
    assert.equal(marks.match(/M/g).length, beats, id);
    assert.equal(ring.match(/M/g).length, beats, id);
    assert.doesNotMatch(icon, /<text|NaN/);
  }
});

test("all wheel sectors match the displayed order and only include usable supplies", () => {
  const markup = wheelMarkup();
  assert.deepEqual([...markup.matchAll(/data-id="(\w+)"/g)].map((m) => m[1]), WHEEL_ITEMS);
  WHEEL_ITEMS.forEach((id, i) => {
    const angle = 2 * Math.PI * i / WHEEL_ITEMS.length;
    assert.equal(wheelSector(100 * Math.sin(angle), -100 * Math.cos(angle), WHEEL_ITEMS.length), i);
    assert.ok(ITEMS[id].useTime > 0 && markup.includes(itemIcon(id)));
  });
});

test("a single round shows grams and explains the passive reserve", () => {
  for (const id of ["ammo_light", "ammo_heavy"]) {
    assert.match(kg(ITEMS[id].weight), /^[1-9]\d* g$/);
    const cell = itemCell({ id, qty: 1 });
    assert.match(cell, /1 发/);
    assert.match(cell, /自动计入备弹/);
    assert.doesNotMatch(cell, /双击装填|双击使用/);
  }
});
