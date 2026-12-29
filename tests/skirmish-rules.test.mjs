// 3v3 对抗: the weapon-ladder state machine on its own (src/match/skirmish-rules.js). No world, no bots.
import test from "node:test";
import assert from "node:assert/strict";
import { createRoster } from "../src/match/teams.js";
import { createSkirmishRules } from "../src/match/skirmish-rules.js";
import { SKIRMISH, skirmishConfig, killsToWin, ladderDef, isConvex, arenaDef } from "../src/match/skirmish-config.js";
import { matchConfig } from "../src/match/squad-view.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { ITEMS } from "../src/raid/items.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { HUNTER_ROUND } from "../src/enemies/hunt-perception.js";
import { ladderOf, skirmishScore, scoreText, skirmishRows, skirmishGoal, skirmishStatus, skirmishVerdict, ladderChips, skirmishBrief } from "../src/match/skirmish-view.js";

const LAST = SKIRMISH.ladder.length - 1;

// Two squads of three, alpha around x = 0 and hounds around x = 50; the arena's ends are at 0 and 50.
function match(settings = {}, { mirror = false, rng = () => 0, ends = [0, 50], sides = null } = {}) {
  const roster = createRoster();
  const body = (x) => ({ pos: { x, y: 0, z: 0 }, hp: 100, armorDurability: 50 });
  for (const [team, x] of [["alpha", 0], ["hounds", 50]])
    for (let i = 0; i < 3; i++) roster.add({ id: `${team}-${i}`, team, name: `${team}${i}`, body: body(x + i) });
  const events = [];
  const rules = createSkirmishRules({
    roster, config: skirmishConfig(settings), mirror, rng,
    sites: { lair: { pos: { x: 25, y: 0, z: 0 }, label: "场地" }, gates: [], arena: { spawns: ends.map((x, i) => ({ pos: { x, y: 0, z: 0 }, ...(sides && { side: sides[i] }) })) } },
    emit: (type, payload) => events.push({ type, ...payload }),
  });
  const run = (seconds) => { for (let t = 0; t < seconds - 1e-9; t += 0.1) rules.update(0.1); };
  const live = () => { while (rules.phase !== "live" && !rules.state.over) rules.update(0.1); };
  // `team` kills `count` of the other squad: whoever of them is up is shot, the dead are waited for
  const kills = (team, count = 1) => {
    const other = team === "alpha" ? "hounds" : "alpha";
    for (let done = 0; done < count && !rules.state.over; done++) {
      let victim = roster.members(other).find((member) => rules.isUp(member.id) && !rules.shielded(member.id));
      for (let wait = 0; !victim && wait < 200; wait++) {
        rules.update(0.1);
        victim = roster.members(other).find((member) => rules.isUp(member.id) && !rules.shielded(member.id));
      }
      rules.lethal(victim.id);
    }
  };
  const of = (type) => events.filter((event) => event.type === type);
  return { roster, rules, events, run, live, kills, of };
}

test("the ladder is every gun of the game once, weakest tier first, and every rung is a gun the bots can fire", () => {
  assert.deepEqual([...SKIRMISH.ladder].sort(), ARSENAL.map((def) => def.id).sort());
  const tiers = SKIRMISH.ladder.map((id) => ITEMS[id].tier);
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), "tiers never go down along the ladder");
  assert.equal(ITEMS[SKIRMISH.ladder[LAST]].tier, Math.max(...tiers));
  for (const id of SKIRMISH.ladder) assert.ok(HUNTER_ROUND[id] > 0, `${id} has a bot round`);
  assert.deepEqual(ladderDef(0), { id: SKIRMISH.ladder[0], name: ITEMS[SKIRMISH.ladder[0]].name, tier: 1 });
  assert.equal(ladderDef(99).id, SKIRMISH.ladder[LAST]);
  assert.equal(killsToWin(), SKIRMISH.ladder.length);
  assert.equal(killsToWin(3), SKIRMISH.ladder.length * 3);
});

test("a match opens frozen, goes live after the freeze, and nobody can be killed before that", () => {
  const { rules, run, of } = match();
  assert.equal(rules.phase, "freeze");
  assert.equal(rules.truce, true);
  assert.equal(rules.timeLeft(), SKIRMISH.matchSeconds);
  assert.equal(rules.lethal("alpha-0"), "up", "the freeze is a truce");
  assert.equal(rules.statusOf("alpha-0"), "up");
  run(SKIRMISH.freezeSeconds - 0.2);
  assert.equal(rules.phase, "freeze");
  run(0.3);
  assert.equal(rules.phase, "live");
  assert.equal(rules.truce, false);
  assert.equal(of("ladder:live").length, 1);
  assert.equal(of("ladder:live")[0].broadcast, true);
  assert.ok(Math.abs(rules.timeLeft() - SKIRMISH.matchSeconds) < 0.2);
  for (const team of ["alpha", "hounds"]) {
    assert.equal(rules.levelOf(team), 0);
    assert.equal(rules.weaponOf(team), SKIRMISH.ladder[0]);
  }
});

test("a kill puts the whole squad on the next gun, with a grenade drawn for the step", () => {
  const draws = [0, 0.99];
  const { rules, live, of } = match({}, { rng: () => draws.shift() ?? 0 });
  live();
  assert.equal(rules.lethal("hounds-1", { cause: "player", headshot: true }), "dead", "there is no going down");
  const [dead] = of("hunter:dead");
  assert.deepEqual([dead.id, dead.team, dead.cause, dead.headshot, dead.seconds], ["hounds-1", "hounds", "player", true, SKIRMISH.respawnSeconds]);
  const [up] = of("ladder:up");
  assert.deepEqual([up.team, up.level, up.weapon, up.gift, up.broadcast], ["alpha", 1, SKIRMISH.ladder[1], SKIRMISH.gifts[0], true]);
  assert.match(up.text, /2\/10/);
  assert.equal(rules.levelOf("alpha"), 1);
  assert.equal(rules.weaponOf("alpha"), SKIRMISH.ladder[1]);
  assert.equal(rules.levelOf("hounds"), 0, "the ladder is a squad's own");
  rules.lethal("alpha-0");
  assert.equal(rules.weaponOf("hounds"), SKIRMISH.ladder[1]);
  assert.equal(of("ladder:up")[1].gift, SKIRMISH.gifts[SKIRMISH.gifts.length - 1], "the grenade is drawn afresh each step");
  assert.deepEqual(rules.state.score, { alpha: 1, hounds: 1 });
  // a second shot at somebody already dead is nothing
  assert.equal(rules.lethal("hounds-1"), "dead");
  assert.equal(of("hunter:dead").length, 2);
  assert.equal(rules.levelOf("alpha"), 1);
});

test("with more kills a rung, the squad steps up only when the rung is full", () => {
  const { rules, live, kills, of } = match({ killsPerLevel: 2 });
  live();
  kills("alpha");
  assert.equal(rules.levelOf("alpha"), 0);
  assert.equal(of("ladder:up").length, 0);
  assert.deepEqual(rules.state.ladder.alpha, { level: 0, kills: 1 });
  kills("alpha");
  assert.deepEqual(rules.state.ladder.alpha, { level: 1, kills: 0 });
  assert.equal(of("ladder:up").length, 1);
  assert.equal(rules.state.score.alpha, 2);
});

test("the dead are put back after the wait, at their own end, and cannot be hurt at first", () => {
  const { rules, live, run, of, roster } = match();
  live();
  rules.lethal("hounds-0");
  assert.equal(rules.statusOf("hounds-0"), "dead");
  assert.ok(Math.abs(rules.respawnLeft("hounds-0") - SKIRMISH.respawnSeconds) < 1e-9);
  run(SKIRMISH.respawnSeconds - 0.3);
  assert.equal(rules.statusOf("hounds-0"), "dead");
  assert.equal(of("hunter:respawn").length, 0);
  run(0.4);
  assert.equal(rules.statusOf("hounds-0"), "up");
  assert.equal(rules.respawnLeft("hounds-0"), 0);
  const [back] = of("hunter:respawn");
  assert.deepEqual([back.id, back.team, back.side], ["hounds-0", "hounds", 1]);
  assert.equal(rules.shielded("hounds-0"), true);
  assert.equal(rules.shielded("hounds-1"), false);
  run(SKIRMISH.shieldSeconds + 0.1);
  assert.equal(rules.shielded("hounds-0"), false);
  // rivals standing on a squad's own end: the other end, if it is the clearer one
  for (const member of roster.members("alpha")) member.body.pos.x = 48;
  rules.lethal("hounds-1");
  run(SKIRMISH.respawnSeconds + 0.1);
  assert.equal(of("hunter:respawn")[1].side, 0);
  assert.equal(rules.sideOf("hounds"), 1, "the squad's own end is unchanged");
});

test("an arena with more than two ends puts the dead back at any end clear of the rivals, drawn by the referee", () => {
  // the tower court: the two starts, then the other places of its floors
  // (every death is also a step up the other squad's ladder, whose grenade is drawn first)
  const draws = [0, 0, 0, 0.99, 0, 0.5];
  const { roster, rules, run, live, of } = match({}, { ends: [0, 50, 100, 150], rng: () => draws.shift() ?? 0 });
  live();
  const die = (id) => { rules.lethal(id); run(SKIRMISH.respawnSeconds + 0.1); return of("hunter:respawn").at(-1).side; };
  // alpha stands on end 0 (x 0-2): ends 1, 2 and 3 are clear, the draw picks among those three
  assert.equal(die("hounds-0"), 1, "the first of the clear ends");
  assert.equal(die("hounds-1"), 3, "the last of them");
  assert.equal(die("hounds-2"), 2, "the middle one");
  // rivals within reach of every end: the one they are furthest from, no draw
  const spots = [0, 50, 100, 141];
  roster.members("hounds").forEach((member, index) => { member.body.pos.x = spots[index]; });
  roster.add({ id: "hounds-3", team: "hounds", name: "hounds3", body: { pos: { x: 141, y: 0, z: 0 }, hp: 100, armorDurability: 50 } });
  assert.equal(die("alpha-0"), 3, "9 m is the most room there is");
  assert.equal(rules.sideOf("alpha"), 0, "a squad's own end is still its start");
});

test("where the places belong to the squads (the gallery), the dead come back at one of their own, whoever stands there", () => {
  const draws = [0, 0, 0, 0.99, 0, 0.5];
  const { roster, rules, run, live, of } = match({}, { ends: [0, 50, 5, 55], sides: [0, 1, 0, 1], rng: () => draws.shift() ?? 0 });
  live();
  const die = (id) => { rules.lethal(id); run(SKIRMISH.respawnSeconds + 0.1); return of("hunter:respawn").at(-1).side; };
  for (const member of roster.members("alpha")) member.body.pos.x = 50; // on top of the hounds' own places
  const back = [die("hounds-0"), die("hounds-1"), die("hounds-2"), die("alpha-0")];
  assert.ok(back.slice(0, 3).every((index) => index === 1 || index === 3), `the hounds' own: ${back}`);
  assert.equal(new Set(back.slice(0, 3)).size, 2, "both of them are used");
  assert.ok(back[3] === 0 || back[3] === 2, "and alpha's for alpha");
});

test("a kill with the last gun takes the match", () => {
  const { rules, live, kills, of } = match();
  live();
  kills("hounds", 2);
  kills("alpha", LAST);
  assert.equal(rules.levelOf("alpha"), LAST);
  assert.equal(rules.weaponOf("alpha"), SKIRMISH.ladder[LAST]);
  assert.match(of("ladder:up").filter((event) => event.team === "alpha").at(-1).text, /最后一把/);
  assert.equal(rules.state.over, null, "being on the last gun is not the win");
  kills("alpha");
  assert.deepEqual(rules.state.over, { winner: "alpha", reason: "ladder", score: { alpha: LAST + 1, hounds: 2 }, levels: { alpha: LAST, hounds: 2 } });
  assert.equal(of("match:over").length, 1);
  assert.equal(of("ladder:up").filter((event) => event.team === "alpha").length, LAST, "the last kill is the win, not a step");
  // nothing happens after the match
  const dead = of("hunter:dead").length;
  rules.lethal("alpha-0");
  rules.update(10);
  assert.equal(of("hunter:dead").length, dead);
});

test("time-out: the squad further up the ladder has it, then kills on the rung, else a draw", () => {
  const ahead = match();
  ahead.live();
  ahead.kills("hounds");
  ahead.run(SKIRMISH.matchSeconds + 1);
  assert.deepEqual([ahead.rules.state.over.winner, ahead.rules.state.over.reason], ["hounds", "timeout"]);

  const rung = match({ killsPerLevel: 2 });
  rung.live();
  rung.kills("alpha");
  rung.run(SKIRMISH.matchSeconds + 1);
  assert.deepEqual([rung.rules.state.over.winner, rung.rules.state.over.reason], ["alpha", "timeout"]);

  const level = match();
  level.live();
  level.kills("alpha");
  level.kills("hounds");
  level.run(SKIRMISH.matchSeconds + 1);
  assert.deepEqual([level.rules.state.over.winner, level.rules.state.over.reason], [null, "timeout"]);
  assert.equal(level.rules.timeLeft(), 0);
});

test("walking out gives the other squad nothing and nobody is put back; a squad of leavers loses", () => {
  const { rules, live, run, of } = match();
  live();
  rules.forfeit("hounds-0");
  assert.equal(rules.statusOf("hounds-0"), "dead");
  assert.equal(rules.left("hounds-0"), true);
  assert.equal(rules.levelOf("alpha"), 0, "no kill was made");
  assert.equal(of("hunter:dead")[0].cause, "left");
  run(SKIRMISH.respawnSeconds + 1);
  assert.equal(rules.statusOf("hounds-0"), "dead");
  assert.equal(of("hunter:respawn").length, 0);
  // dead and waiting when they leave: not put back either
  rules.lethal("hounds-1");
  rules.forfeit("hounds-1");
  run(SKIRMISH.respawnSeconds + 1);
  assert.equal(rules.statusOf("hounds-1"), "dead");
  assert.equal(rules.state.over, null);
  rules.forfeit("hounds-2");
  assert.deepEqual([rules.state.over.winner, rules.state.over.reason], ["alpha", "forfeit"]);
});

test("a mirror restores the referee's snapshot and coasts its clocks; it decides nothing", () => {
  const host = match();
  host.live();
  host.kills("alpha", 2);
  host.rules.lethal("alpha-2");
  host.run(1);
  const mirror = match({}, { mirror: true });
  mirror.rules.restore(JSON.parse(JSON.stringify(host.rules.snapshot())));
  assert.equal(mirror.rules.phase, "live");
  assert.deepEqual(mirror.rules.state.ladder, host.rules.state.ladder);
  assert.deepEqual(mirror.rules.state.score, host.rules.state.score);
  assert.equal(mirror.rules.weaponOf("alpha"), SKIRMISH.ladder[2]);
  assert.equal(mirror.rules.statusOf("alpha-2"), "dead");
  assert.ok(Math.abs(mirror.rules.respawnLeft("alpha-2") - (SKIRMISH.respawnSeconds - 1)) < 0.11);
  const left = mirror.rules.timeLeft();
  mirror.rules.update(2);
  assert.ok(Math.abs(mirror.rules.timeLeft() - (left - 2)) < 1e-6);
  assert.ok(Math.abs(mirror.rules.respawnLeft("alpha-2") - (SKIRMISH.respawnSeconds - 3)) < 0.11);
  mirror.rules.update(60);
  assert.equal(mirror.rules.statusOf("alpha-2"), "dead", "only the referee puts anybody back");
  assert.equal(mirror.rules.lethal("hounds-2"), "up", "and only the referee says who is dead");
  mirror.rules.forfeit("hounds-2");
  assert.equal(mirror.rules.statusOf("hounds-2"), "up");
  assert.equal(mirror.events.length, 0);
  // the shield and who has left travel too
  host.run(SKIRMISH.respawnSeconds);
  host.rules.forfeit("hounds-2");
  mirror.rules.restore(JSON.parse(JSON.stringify(host.rules.snapshot())));
  assert.equal(mirror.rules.shielded("alpha-2"), true);
  assert.equal(mirror.rules.left("hounds-2"), true);
});

test("the bounty fields are there and inert", () => {
  const { rules, live } = match();
  live();
  const view = rules.view("alpha");
  assert.equal(view.gate.state, "sealed");
  assert.deepEqual([view.elites, view.cores, view.items, view.bounties, view.echoes, view.beacon], [[], [], [], [], [], null]);
  assert.equal(view.extraction, null);
  assert.equal(view.ladder, rules.state.ladder);
  assert.equal(rules.prompt("alpha-0"), null);
  assert.deepEqual([rules.carrying("alpha-0"), rules.coreOf("alpha-0"), rules.graceLeft("alpha-0"), rules.bleedLeft("alpha-0"), rules.revivesLeft("alpha-0")], [[], null, 0, 0, 0]);
  rules.eliteKilled();
  rules.bossKilled();
  rules.stop();
  assert.deepEqual([rules.state.over.winner, rules.state.over.reason], [null, "aborted"]);
});

test("settings become a config: the mode, the arena, kills a rung; a bounty room is untouched", () => {
  assert.equal(matchConfig({ mode: "bounty" }), BOUNTY);
  const config = matchConfig({ mode: "skirmish", arena: "tower", killsPerLevel: 3 });
  assert.equal(config.mode, "skirmish");
  assert.equal(config.arena, "tower");
  assert.equal(config.skirmish.killsPerLevel, 3);
  assert.equal(config.matchSeconds, SKIRMISH.matchSeconds, "the room's clock does not apply");
  assert.equal(config.protectSeconds, 0);
  assert.equal(skirmishConfig({ killsPerLevel: 9 }).skirmish.killsPerLevel, SKIRMISH.killsPerLevel);
  assert.equal(SKIRMISH.killsPerLevel, 1, "one kill a gun unless the room says otherwise");
  assert.equal(skirmishConfig({ arena: "moon" }).arena, SKIRMISH.arenaDefault);
  assert.ok(isConvex(arenaDef("tower").ring));
  assert.equal(isConvex([[0, 0], [4, 0], [1, 1], [0, 4]]), false);
});

test("what the HUD, the lobby and the end screens say about a skirmish", () => {
  const { roster, rules, live, kills } = match();
  const name = (index) => ITEMS[SKIRMISH.ladder[index]].name;
  assert.match(skirmishScore(rules, "alpha").kicker, /共 10 把/);
  assert.deepEqual(skirmishScore(rules, "hounds").teams.map((team) => [team.id, team.wins, team.own, team.of, team.progress, team.gun]),
    [["alpha", 1, false, 10, 0, name(0)], ["hounds", 1, true, 10, 0, name(0)]]);
  assert.equal(skirmishRows(rules, roster, "alpha")[0].tone, "free");
  assert.match(skirmishGoal(rules, roster, "alpha"), /^预备/);
  live();
  kills("alpha", 2);
  kills("hounds");
  assert.deepEqual(ladderOf(rules, "alpha"), { level: 2, step: 3, of: 10, kills: 0, need: 1, gun: ladderDef(2), next: ladderDef(3), progress: 2 / 10 });
  assert.equal(scoreText(rules), "苍狼 3 : 2 猎犬".replace("苍狼", rules.config.teams[0].name).replace("猎犬", rules.config.teams[1].name));
  const rows = skirmishRows(rules, roster, "alpha");
  assert.deepEqual(rows.map((row) => [row.id, row.tone]), [["round", ""], ["ours", "own"], ["theirs", "hot"]]);
  assert.equal(rows[1].text, `${name(2)} · 3/10`);
  assert.equal(rows[2].text, `${name(1)} · 2/10`);
  assert.equal(skirmishGoal(rules, roster, "alpha"), `再击杀 1 人 · 全队换装 ${name(3)}`);
  assert.equal(skirmishGoal(rules, roster, "alpha", { dead: true, respawn: 3.2 }), "你已阵亡 · 4 秒后重新部署");
  assert.match(skirmishStatus(rules, roster, "9:12"), /武器升级 · .+ 3\/10 · .+ 2\/10 · 剩余 9:12/);
  assert.deepEqual(ladderChips(rules, "alpha").map((chip) => chip.tone), ["pos", "neg"]);
  kills("alpha", LAST - 2);
  assert.equal(skirmishGoal(rules, roster, "alpha"), `最后一把 · 用 ${name(LAST)} 再击杀 1 人获胜`);
  assert.equal(ladderOf(rules, "alpha").next, null);
  kills("alpha");
  const [won, report] = skirmishVerdict(rules.state.over, rules, "alpha");
  assert.equal(won, true);
  assert.match(report.line, new RegExp(name(LAST).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(report.code, /^ARMS RACE \/\/ 10 : 2 \/\/ 10 GUNS$/);
  const [lost, other] = skirmishVerdict(rules.state.over, rules, "hounds");
  assert.equal(lost, false);
  assert.ok(!other.draw);
  assert.deepEqual(skirmishVerdict({ winner: null, reason: "timeout" }, rules, "alpha")[1].draw, true);
  assert.equal(skirmishVerdict({ winner: null, reason: "aborted" }, rules, "alpha"), null);

  const two = match({ killsPerLevel: 2 });
  two.live();
  two.kills("alpha");
  assert.equal(skirmishRows(two.rules, two.roster, "alpha")[1].text, `${name(0)} · 1/10 · 本级 1/2`);
  assert.equal(ladderOf(two.rules, "alpha").progress, 1 / 20);

  const brief = skirmishBrief({ arena: "tower", killsPerLevel: 2 });
  assert.deepEqual([brief.mode, brief.arena, brief.kills, brief.total, brief.guns.length], ["skirmish", "tower", 2, 20, 10]);
  assert.equal(brief.timeline.length, 4);
  assert.match(brief.intro.head, /ARMS RACE \| 10 GUNS/);
  assert.equal(skirmishBrief({ killsPerLevel: 7 }).kills, SKIRMISH.killsPerLevel);
});
