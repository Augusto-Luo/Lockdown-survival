// 3v3 对抗: the round state machine on its own (src/match/skirmish-rules.js). No world, no bots.
import test from "node:test";
import assert from "node:assert/strict";
import { createRoster } from "../src/match/teams.js";
import { createSkirmishRules } from "../src/match/skirmish-rules.js";
import { SKIRMISH, skirmishConfig, roundCap, isConvex, arenaDef } from "../src/match/skirmish-config.js";
import { matchConfig } from "../src/match/squad-view.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { skirmishScore, scoreText, skirmishRows, skirmishGoal, skirmishStatus, skirmishVerdict, roundChips, skirmishBrief } from "../src/match/skirmish-view.js";

function match(settings = {}, { mirror = false } = {}) {
  const roster = createRoster();
  const body = (x) => ({ pos: { x, y: 0, z: 0 }, hp: 100, armorDurability: 50 });
  for (const [team, x] of [["alpha", 0], ["hounds", 50]])
    for (let i = 0; i < 3; i++) roster.add({ id: `${team}-${i}`, team, name: `${team}${i}`, body: body(x + i) });
  const events = [];
  const rules = createSkirmishRules({
    roster, config: skirmishConfig(settings), mirror,
    sites: { lair: { pos: { x: 25, y: 0, z: 0 }, label: "地下掩体" }, gates: [] },
    emit: (type, payload) => events.push({ type, ...payload }),
  });
  const run = (seconds, intents) => { for (let t = 0; t < seconds - 1e-9; t += 0.1) rules.update(0.1, intents); };
  const live = () => { while (rules.phase !== "live" && !rules.state.over) rules.update(0.1); };
  // every member of `team` shot until dead (a mate still up: one shot downs, a second finishes)
  const wipe = (team) => {
    for (const member of roster.members(team)) {
      for (let shot = 0; shot < 3 && rules.statusOf(member.id) !== "dead"; shot++) {
        if (rules.statusOf(member.id) === "downed") run(BOUNTY.downed.grace + 0.1);
        rules.lethal(member.id);
      }
    }
  };
  const of = (type) => events.filter((event) => event.type === type);
  return { roster, rules, events, run, live, wipe, of };
}

test("a match opens frozen, goes live after the freeze, and the clock is the round's", () => {
  const { rules, run, of } = match();
  assert.equal(rules.phase, "freeze");
  assert.equal(rules.truce, true);
  assert.equal(rules.timeLeft(), SKIRMISH.roundSeconds);
  run(SKIRMISH.freezeSeconds - 0.5);
  assert.equal(rules.phase, "freeze");
  run(0.6);
  assert.equal(rules.phase, "live");
  assert.equal(rules.truce, false);
  assert.equal(of("round:live").length, 1);
  assert.ok(of("round:live")[0].broadcast);
  run(10);
  assert.ok(Math.abs(rules.timeLeft() - (SKIRMISH.roundSeconds - 10)) < 0.2);
});

test("a round is won by leaving nobody of the other squad standing", () => {
  const { rules, live, wipe, of } = match();
  live();
  wipe("hounds");
  assert.equal(rules.phase, "result");
  assert.deepEqual(rules.state.score, { alpha: 1, hounds: 0 });
  const over = of("round:over")[0];
  assert.equal(over.winner, "alpha");
  assert.equal(over.reason, "wipe");
  assert.match(over.text, /第 1 回合 · 苍狼胜/);
  assert.equal(rules.state.over, null);
  assert.equal(rules.truce, true);
});

test("down and revive work as in a bounty match; the last one standing dies outright", () => {
  const { rules, live, run, of } = match();
  live();
  assert.equal(rules.lethal("alpha-0"), "downed");
  assert.equal(rules.statusOf("alpha-0"), "downed");
  // alpha-1 stands next to alpha-0 (x 0 and 1): holding interact picks them up
  run(BOUNTY.downed.reviveSeconds + 0.2, { "alpha-1": { interact: true } });
  assert.equal(rules.statusOf("alpha-0"), "up");
  assert.equal(of("hunter:revived")[0].health, BOUNTY.downed.reviveHealth);
  assert.equal(rules.lethal("alpha-0"), "dead", "one revive a round");
  assert.equal(rules.lethal("alpha-1"), "downed");
  assert.equal(rules.lethal("alpha-2"), "dead", "no mate standing");
  assert.equal(rules.statusOf("alpha-1"), "dead", "the downed mate goes with them");
  assert.equal(rules.phase, "result");
  assert.equal(rules.state.round.winner, "hounds");
});

test("the next round: everyone is up again and the squads have swapped sides", () => {
  const { rules, live, wipe, run, of } = match();
  assert.deepEqual([rules.sideOf("alpha"), rules.sideOf("hounds")], [0, 1]);
  live();
  wipe("alpha");
  run(SKIRMISH.resultSeconds + 0.2);
  assert.equal(rules.state.round.n, 2);
  assert.equal(rules.phase, "freeze");
  const start = of("round:start")[0];
  assert.equal(start.round, 2);
  assert.deepEqual(start.sides, { alpha: 1, hounds: 0 });
  assert.deepEqual([rules.sideOf("alpha"), rules.sideOf("hounds")], [1, 0]);
  for (const id of ["alpha-0", "alpha-1", "alpha-2", "hounds-0"]) assert.equal(rules.statusOf(id), "up");
  assert.equal(rules.revivesLeft("alpha-0"), BOUNTY.downed.revives);
  assert.equal(rules.state.wiped.size, 0);
  live();
  assert.equal(rules.sideOf("alpha", 3), 0);
});

test("nobody can be downed for the round while it is frozen or decided: the truce flag says so", () => {
  const { rules, live, wipe } = match();
  assert.equal(rules.truce, true);
  assert.equal(rules.prompt("alpha-0"), null);
  live();
  wipe("hounds");
  assert.equal(rules.truce, true);
  // a stray death during the result changes nothing about the round that was decided
  rules.lethal("alpha-0");
  rules.lethal("alpha-1");
  rules.lethal("alpha-2");
  assert.deepEqual(rules.state.score, { alpha: 1, hounds: 0 });
  assert.equal(rules.state.history.length, 1);
});

test("time-out: more members standing wins the round", () => {
  const { rules, live, run, of } = match();
  live();
  rules.lethal("hounds-0"); // downed: not standing
  run(SKIRMISH.roundSeconds + 0.3, { "hounds-9": {} });
  // the downed hound bled out long before; either way hounds stand fewer
  const over = of("round:over")[0];
  assert.equal(over.winner, "alpha");
  assert.equal(over.reason, "timeout");
});

test("time-out with equal numbers: more health and armour wins, a dead heat is a drawn round", () => {
  const first = match();
  first.live();
  first.roster.get("alpha-1").body.hp = 40;
  first.run(SKIRMISH.roundSeconds + 0.3);
  assert.equal(first.of("round:over")[0].winner, "hounds");
  assert.equal(first.of("round:over")[0].reason, "vitals");

  const second = match();
  second.live();
  second.run(SKIRMISH.roundSeconds + 0.3);
  const over = second.of("round:over")[0];
  assert.equal(over.winner, null);
  assert.equal(over.reason, "draw");
  assert.deepEqual(second.rules.state.score, { alpha: 0, hounds: 0 }, "no point for a drawn round");
  second.run(SKIRMISH.resultSeconds + 0.2);
  assert.equal(second.rules.state.round.n, 2, "and another round is played");
});

test("the raid's own vitals are asked for at time-out", () => {
  const roster = createRoster();
  for (const team of ["alpha", "hounds"]) roster.add({ id: team, team, body: { pos: { x: 0, y: 0, z: 0 }, hp: 100 } });
  const events = [];
  const rules = createSkirmishRules({
    roster, sites: { lair: { pos: { x: 0, y: 0, z: 0 }, label: "" } },
    vitals: (combatant) => (combatant.id === "alpha" ? 180 : 100),
    emit: (type, payload) => events.push({ type, ...payload }),
  });
  for (let t = 0; t < SKIRMISH.freezeSeconds + SKIRMISH.roundSeconds + 1; t += 0.1) rules.update(0.1);
  assert.equal(events.find((event) => event.type === "round:over").winner, "alpha");
});

test("first to N rounds takes the match", () => {
  for (const roundsToWin of SKIRMISH.roundsOptions) {
    const { rules, live, wipe, run, of } = match({ roundsToWin });
    for (let n = 1; n <= roundsToWin; n++) {
      live();
      assert.equal(rules.state.round.n, n);
      wipe("alpha");
      if (n < roundsToWin) run(SKIRMISH.resultSeconds + 0.2);
    }
    assert.deepEqual(rules.state.over, { winner: "hounds", reason: "rounds", score: { alpha: 0, hounds: roundsToWin } });
    assert.equal(of("match:over").length, 1);
    assert.equal(of("round:over").length, roundsToWin);
    rules.update(1);
    assert.equal(rules.state.round.n, roundsToWin, "nothing moves after the match");
  }
});

test("the round cap: 2N + 2 rounds at most, then most rounds wins, else a draw", () => {
  assert.equal(roundCap(3), 8);
  const play = (wins) => {
    const game = match({ roundsToWin: 3 });
    let n = 0;
    while (!game.rules.state.over) {
      game.live();
      const winner = wins[n++];
      if (winner) game.wipe(winner === "alpha" ? "hounds" : "alpha");
      else game.run(SKIRMISH.roundSeconds + 0.3); // nobody hurt: a drawn round
      if (!game.rules.state.over) game.run(SKIRMISH.resultSeconds + 0.2);
    }
    return game.rules.state;
  };
  const drawn = play([null, null, null, null, null, null, null, null]);
  assert.deepEqual(drawn.over, { winner: null, reason: "cap", score: { alpha: 0, hounds: 0 } });
  assert.equal(drawn.round.n, 8);
  const ahead = play(["alpha", null, "hounds", null, "alpha", null, null, null]);
  assert.equal(ahead.over.winner, "alpha");
  assert.equal(ahead.over.reason, "cap");
  assert.deepEqual(ahead.over.score, { alpha: 2, hounds: 1 });
  const level = play(["alpha", "hounds", null, null, null, null, null, null]);
  assert.equal(level.over.winner, null);
});

test("a hunter who left the match stays dead in later rounds; a squad of leavers loses each round at once", () => {
  const { rules, live, wipe, run } = match();
  live();
  rules.forfeit("alpha-0");
  assert.equal(rules.statusOf("alpha-0"), "dead");
  assert.ok(rules.left("alpha-0") && !rules.left("alpha-1"), "gone for the match, unlike one who is only dead for the round");
  wipe("hounds");
  run(SKIRMISH.resultSeconds + 0.2);
  assert.equal(rules.statusOf("alpha-0"), "dead");
  assert.equal(rules.statusOf("alpha-1"), "up");
  live();
  rules.forfeit("alpha-1");
  rules.forfeit("alpha-2");
  assert.equal(rules.state.round.winner, "hounds");
  run(SKIRMISH.resultSeconds + 0.2);
  run(SKIRMISH.freezeSeconds + 0.2);
  assert.equal(rules.phase, "result", "round 3 is over the moment it goes live");
  assert.deepEqual(rules.state.score, { alpha: 1, hounds: 2 });
});

test("a mirror restores the referee's snapshot and coasts its clocks", () => {
  const host = match();
  host.live();
  host.rules.lethal("alpha-0");
  host.run(3);
  const snap = JSON.parse(JSON.stringify(host.rules.snapshot()));
  assert.equal(snap.mode, "skirmish");
  const guest = match({}, { mirror: true });
  guest.rules.restore(snap);
  assert.equal(guest.rules.phase, "live");
  assert.equal(guest.rules.statusOf("alpha-0"), "downed");
  assert.equal(guest.rules.lethal("alpha-1"), "up", "a mirror decides nothing");
  const before = guest.rules.timeLeft();
  guest.rules.update(1);
  assert.ok(Math.abs(before - guest.rules.timeLeft() - 1) < 0.01);
  host.wipe("alpha");
  guest.rules.restore(JSON.parse(JSON.stringify(host.rules.snapshot())));
  assert.equal(guest.rules.phase, "result");
  assert.deepEqual(guest.rules.state.score, { alpha: 0, hounds: 1 });
  assert.deepEqual(guest.rules.state.history, [{ n: 1, winner: "hounds", reason: "wipe" }]);
  assert.equal(guest.events.length, 0, "restore announces nothing");
});

test("the bounty fields are there and inert", () => {
  const { rules } = match();
  const view = rules.view("alpha");
  assert.equal(view.gate.state, "sealed");
  assert.deepEqual([view.elites, view.items, view.bounties, view.keys, view.perks, view.extracting], [[], [], [], [], [], []]);
  assert.equal(view.extraction, null);
  assert.equal(view.boss.alive, false);
  assert.deepEqual(rules.carrying("alpha-0"), []);
  assert.equal(rules.holdsKey("alpha-0"), false);
  assert.equal(rules.perkValue("alpha-0", "speed"), 0);
  assert.equal(rules.hostile("alpha-0", "hounds-0"), true);
  assert.equal(rules.hostile("alpha-0", "alpha-1"), false);
});

test("settings become a config: the mode, the arena, the rounds; a bounty room is untouched", () => {
  assert.ok(matchConfig({ matchMinutes: 20 }) === BOUNTY || matchConfig({ matchMinutes: 20 }).mode === undefined);
  assert.equal(matchConfig({ mode: "bounty", matchMinutes: 15 }).matchSeconds, 900);
  const config = matchConfig({ mode: "skirmish", arena: "tower", roundsToWin: 4, matchMinutes: 15 });
  assert.equal(config.mode, "skirmish");
  assert.equal(config.arena, "tower");
  assert.equal(config.skirmish.roundsToWin, 4);
  assert.equal(config.skirmish.cap, 10);
  assert.equal(config.matchSeconds, SKIRMISH.roundSeconds, "the room's clock does not apply");
  assert.equal(config.protectSeconds, 0);
  assert.equal(skirmishConfig({ roundsToWin: 9, arena: "moon" }).skirmish.roundsToWin, SKIRMISH.roundsToWin);
  assert.equal(skirmishConfig({ arena: "moon" }).arena, SKIRMISH.arenaDefault);
  assert.ok(isConvex(arenaDef("tower").ring));
  assert.equal(isConvex([[0, 0], [4, 0], [1, 1], [0, 4]]), false);
});

test("what the HUD, the lobby and the end screens say about a skirmish", () => {
  const { roster, rules, live, wipe, run } = match({ roundsToWin: 2 });
  assert.equal(skirmishScore(rules, "alpha").kicker, "ROUND 01 // 先取 2 分");
  assert.deepEqual(skirmishScore(rules, "hounds").teams.map((team) => [team.id, team.wins, team.own]), [["alpha", 0, false], ["hounds", 0, true]]);
  assert.match(skirmishGoal(rules, roster, "alpha"), /^预备 · \d 秒后开战/);
  assert.equal(skirmishRows(rules, roster, "alpha")[0].tone, "free");
  live();
  assert.equal(skirmishGoal(rules, roster, "alpha"), "歼灭猎犬小队 · 对手还站着 3 人");
  assert.equal(skirmishGoal(rules, roster, "alpha", { dead: true }), "你已阵亡 · 下一回合自动重新部署");
  assert.deepEqual(skirmishRows(rules, roster, "hounds").map((row) => row.text), ["交战中", "站立 3 / 3", "站立 3 / 3"]);
  wipe("hounds");
  assert.equal(scoreText(rules), "苍狼 1 : 0 猎犬");
  assert.equal(skirmishRows(rules, roster, "alpha")[0].text, "苍狼胜");
  assert.equal(skirmishStatus(rules, roster, "02:30"), "第 1 回合 · 苍狼 1 : 0 猎犬 · 苍狼 3/3 · 猎犬 0/3 · 回合结束");
  assert.equal(skirmishVerdict({ reason: "aborted" }, rules, "alpha"), null, "a match called off is not the skirmish's to word");
  run(SKIRMISH.resultSeconds + 0.2);
  live();
  wipe("hounds");
  const over = rules.state.over;
  assert.deepEqual([over.winner, over.reason], ["alpha", "rounds"]);
  const [won, report] = skirmishVerdict(over, rules, "alpha");
  assert.ok(won && report.title === "拿下对局" && report.line.startsWith("苍狼 2 : 0 猎犬"));
  assert.equal(report.code, "SKIRMISH // 2 : 0 // 2 ROUNDS");
  const [lost, theirs] = skirmishVerdict(over, rules, "hounds");
  assert.ok(!lost && theirs.title === "苍狼获胜" && !theirs.draw);
  assert.deepEqual(roundChips(rules, "hounds"), [{ text: "R1 苍狼 · 全歼", tone: "neg" }, { text: "R2 苍狼 · 全歼", tone: "neg" }]);
  // the lobby's words follow the room's settings, and fall back on the defaults for anything odd
  const brief = skirmishBrief({ mode: "skirmish", arena: "tower", roundsToWin: 4 });
  assert.deepEqual([brief.arenaName, brief.rounds, brief.cap], ["信号塔区", 4, 10]);
  assert.equal(brief.intro.head, "3V3 SQUAD SKIRMISH | FIRST TO 4 | RELAY YARD");
  assert.deepEqual([skirmishBrief({ arena: "moon", roundsToWin: 9 }).arena, skirmishBrief({}).rounds], ["bunker", 3]);
});
