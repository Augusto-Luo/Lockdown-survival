import test from "node:test";
import assert from "node:assert/strict";
import { createUseAction } from "../src/raid/use-action.js";

test("consumable actions progress once and complete only at their authored duration", () => {
  const actions = createUseAction();
  assert.ok(actions.begin("bandage", 1.6));
  assert.equal(actions.begin("armor_kit", 2.5), null);
  const halfway = actions.update(0.8);
  assert.equal(halfway.completed, false);
  assert.equal(halfway.action.t, 0.8);
  const complete = actions.update(0.8);
  assert.equal(complete.completed, true);
  assert.equal(complete.action.id, "bandage");
  assert.equal(actions.current, null);
  assert.equal(actions.update(1), null);
});

test("armor repair can be cancelled without completing and a new action can start", () => {
  const actions = createUseAction();
  actions.begin("armor_kit", 2.5);
  actions.update(1.2);
  assert.equal(actions.cancel().id, "armor_kit");
  assert.equal(actions.current, null);
  assert.ok(actions.begin("medkit", 3));
  assert.equal(actions.update(3).completed, true);
});
