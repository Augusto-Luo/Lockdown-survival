import test from "node:test";
import assert from "node:assert/strict";
import { DEPLOY, deploySet } from "../src/ui/deploy-intro.js";
import { ROOM } from "../src/net/room.js";
import { squadColour, squadInk } from "../src/ui/squad-colours.js";

test("Hound carries the scarlet and white lobby palette into deployment, independently of Wolf", () => {
  const hound = deploySet({ squad: { id: "hounds", callsign: "HOUND", colour: squadColour("hounds") } });
  assert.equal(hound.colors.field, "#D40721");
  assert.equal(hound.colors.onField, "#FFFFFF");
  assert.equal(hound.colors.onField, squadInk("hounds"));
  assert.deepEqual(deploySet({ squad: { callsign: "hound" } }).colors, hound.colors);
  const wolf = deploySet({ squad: { id: "alpha", callsign: "WOLF" } });
  assert.equal(wolf.colors.field, "#00D1E0");
  assert.equal(wolf.colors.onField, "#0B0C0D");
  assert.equal(wolf.colors.hot, "#C1FE04");
  assert.ok(!Object.values(hound.colors).includes(wolf.colors.hot));
});

test("the deployment sequence counts exactly the room's countdown, and its beats come in order", () => {
  assert.equal(DEPLOY.zero, ROOM.countdownSeconds, "the clock on screen reaches zero when the room launches");
  const beats = ["card", "map", "push", "marks", "zero", "solid", "hold", "hide", "breakAt", "dissolve", "wipe", "reveal", "clear", "end"];
  for (let i = 1; i < beats.length; i++) assert.ok(DEPLOY[beats[i]] > DEPLOY[beats[i - 1]], `${beats[i]} after ${beats[i - 1]}`);
  // the level deploys under flat colour: the colour is there before the clock is allowed to stop
  assert.ok(DEPLOY.hold - DEPLOY.solid >= 0.2);
  // the match is uncovered within a second and a half of the level being ready
  assert.ok(DEPLOY.reveal - DEPLOY.hold < 1.5);
});

test("a sequence takes its colour and words from the squad, and falls back when they are missing", () => {
  const set = deploySet({ squad: { callsign: "wolf", name: "苍狼", colour: "#00D1E0" }, lines: ["a"], gates: [[1, 2]] });
  assert.equal(set.callsign, "WOLF");
  assert.equal(set.colors.field, "#00D1E0");
  assert.deepEqual(set.lines, ["a", ""]);
  assert.deepEqual(set.gates, [[1, 2]]);
  const bare = deploySet();
  assert.equal(bare.callsign, "SQUAD");
  assert.match(bare.colors.field, /^#[0-9A-F]{6}$/i);
  assert.equal(deploySet({ squad: { colour: "red" } }).colors.field, bare.colors.field, "only #RRGGBB is taken");
});
