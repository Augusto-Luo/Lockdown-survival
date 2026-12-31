// The player's own squad on the HUD, and a room's launch settings turned into a match.
import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";
import { applyAction, createRoom, matchSetup } from "../src/net/room.js";
import { deathLine, distinctNames, leaveReport, matchConfig, rescueLine, squadmates } from "../src/match/squad-view.js";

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

test("the downed screen says who is helping and how long they need, and nothing else", () => {
  const own = match(), { rules } = own;
  rules.lethal("player");
  assert.equal(rescueLine(own), "", "nobody is told what to wait for");
  own.roster.get("alpha-2").body.pos.x = 1;
  rules.update(1, { "alpha-2": { interact: true } });
  assert.equal(rescueLine(own), "先锋 · 3.0s");
  rules.lethal("alpha-2");
  assert.equal(rescueLine(own), "");
});

test("a death leaves one fact: what did it", () => {
  assert.equal(deathLine({ cause: "combat", by: { name: "先锋" }, title: "晨钟" }), "被「晨钟」击杀");
  assert.equal(deathLine({ cause: "hounds-1", by: { name: "猎犬-1" } }), "被 猎犬-1 击杀");
  assert.equal(deathLine({ cause: "bleed", title: "晨钟" }), "流血身亡");
  assert.equal(deathLine({ over: "timeout" }), "计时归零");
  assert.equal(deathLine({ cause: "combat" }), "阵亡");
});

test("a squadmate who got out is neither alive on the field nor dead", () => {
  const own = match();
  own.rules.statusOf = (id) => (id === "alpha-2" ? "gone" : "up");
  assert.deepEqual([squadmates(own)[0].state, squadmates(own)[0].health, squadmates(own)[0].note], ["gone", 0, "已撤离"]);
});

test("getting out without the Boss's core reads as out, and as not done, with something to think about and no word of what it is worth", () => {
  const report = leaveReport({ name: "苍狼", cores: 2, riddles: ["一", "二"] });
  assert.equal(report.title, "撤离成功");
  assert.match(report.kicker + report.line, /真相未揭示/);
  assert.deepEqual(report.riddles, ["一", "二"]);
  assert.ok(!/秒|下一局/.test(report.line));
  assert.equal(report.heldText, "2 枚");
  assert.equal(leaveReport({ name: "苍狼", there: false }).title, "小队已撤离");
});

test("squadmates of one kind are told apart", () => {
  assert.deepEqual(distinctNames(["你", "先锋", "先锋"]), ["你", "先锋 1", "先锋 2"]);
  assert.deepEqual(distinctNames(["你", "先锋", "秃鹫"]), ["你", "先锋", "秃鹫"]);
});

test("a hunt runs on its own clock: no room setting touches it", () => {
  const { room } = applyAction(createRoom(), { type: "join", by: "me", name: "我", role: "admin" });
  const config = matchConfig(matchSetup(room, "me").settings);
  assert.equal(config, BOUNTY);
  const { rules } = match(config), { startSeconds } = BOUNTY.clock;
  assert.equal(rules.timeLeft(), startSeconds);
  rules.update(startSeconds - 1);
  assert.equal(rules.state.over, null);
  rules.update(1);
  assert.deepEqual(rules.state.over, { winner: null, reason: "timeout" });
  assert.equal(matchConfig(undefined), BOUNTY, "a raid without a room keeps the default");
});
