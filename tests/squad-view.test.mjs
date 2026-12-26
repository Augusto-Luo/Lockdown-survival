// The player's own squad on the HUD, and a room's launch settings turned into a match.
import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";
import { applyAction, createRoom, matchSetup } from "../src/net/room.js";
import { distinctNames, lossLine, matchConfig, rescueLine, squadmates } from "../src/match/squad-view.js";

function match(config = BOUNTY) {
  const roster = createRoster();
  const add = (id, team, name, x, extra) => roster.add({ id, team, name, kind: id === "player" ? "player" : "bot", body: { pos: { x, y: 0, z: 0 }, ...extra } });
  add("player", "alpha", "你", 0);
  add("alpha-2", "alpha", "先锋", 6, { hp: 82, maxHp: 164 });
  add("alpha-3", "alpha", "秃鹫", 2, { hp: 96, maxHp: 96, maxArmor: 65, armorDurability: 26 });
  add("hounds-1", "hounds", "猎犬-1", 200, { hp: 1, maxHp: 1 });
  const rules = createBountyRules({ roster, config, sites: { lair: { pos: { x: 90, y: 0, z: 0 }, label: "" }, elites: [], gates: [], extractions: [] } });
  return { roster, rules, id: "player" };
}

test("the HUD state carries both squadmates with name, distance, health, armour and state", () => {
  const own = match();
  assert.deepEqual(squadmates(own).map(({ pos, ...mate }) => mate), [
    { id: "alpha-2", name: "先锋", state: "up", health: 0.5, armor: null, armorGrade: 0, note: "6 米" },
    { id: "alpha-3", name: "秃鹫", state: "up", health: 1, armor: 0.4, armorGrade: 2, note: "2 米" },
  ]);
  assert.equal(squadmates(own)[0].pos, own.roster.get("alpha-2").body.pos, "the map draws them where they are");
  own.rules.lethal("alpha-2");
  assert.equal(squadmates(own)[0].state, "downed");
  assert.match(squadmates(own)[0].note, /^倒地 30 秒/);
  assert.equal(squadmates(own)[1].state, "up");
  own.rules.update(BOUNTY.downed.grace + 0.1);
  own.rules.lethal("alpha-2");
  assert.deepEqual([squadmates(own)[0].state, squadmates(own)[0].health, squadmates(own)[0].note], ["dead", 0, "阵亡"]);
});

test("the downed screen names whoever is helping, else the nearest squadmate standing", () => {
  const own = match(), { rules } = own;
  rules.lethal("player");
  assert.equal(rescueLine(own), "等待秃鹫救援 · 2 米");
  own.roster.get("alpha-2").body.pos.x = 1;
  rules.update(1, { "alpha-2": { interact: true } });
  assert.equal(rescueLine(own), "先锋正在救你 · 3.0s");
  rules.lethal("alpha-2");
  assert.equal(rescueLine(own), "等待秃鹫救援 · 2 米");
  rules.lethal("alpha-3");
  assert.equal(rescueLine(own), "没有人能来救你");
});

test("losing one squadmate names the one left; losing both says so", () => {
  const own = match();
  assert.equal(lossLine(own, "alpha-2"), "先锋阵亡，队里还有你和秃鹫");
  own.rules.lethal("alpha-3");
  own.rules.update(BOUNTY.downed.grace + 0.1);
  own.rules.lethal("alpha-3");
  assert.equal(lossLine(own, "alpha-2"), "先锋阵亡，接下来只有你一个人");
  assert.deepEqual(distinctNames(["你", "先锋", "先锋"]), ["你", "先锋 1", "先锋 2"]);
  assert.deepEqual(distinctNames(["你", "先锋", "秃鹫"]), ["你", "先锋", "秃鹫"]);
});

test("the room's match length sets the match clock, and only the clock", () => {
  let room = createRoom();
  const act = (action) => { const result = applyAction(room, action); assert.ok(result.ok, result.error); room = result.room; };
  act({ type: "join", by: "me", name: "我", role: "admin" });
  for (const minutes of [15, 20, 25]) {
    act({ type: "setSettings", by: "me", matchMinutes: minutes });
    const config = matchConfig(matchSetup(room, "me").settings);
    assert.deepEqual(config, { ...BOUNTY, matchSeconds: minutes * 60 });
    const { rules } = match(config);
    assert.equal(rules.timeLeft(), minutes * 60);
    rules.update(minutes * 60 - 1);
    assert.equal(rules.state.over, null);
    rules.update(1);
    assert.deepEqual(rules.state.over, { winner: null, reason: "timeout" });
  }
  assert.equal(matchConfig(undefined), BOUNTY, "a raid without a room keeps the default");
});
