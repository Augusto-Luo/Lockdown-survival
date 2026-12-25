import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster, GARRISON } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";

function match(overrides = {}) {
  const roster = createRoster();
  const at = (x, z) => ({ pos: { x, y: 0, z } });
  for (const [id, team, x] of [["player", "alpha", 0], ["mate", "alpha", 2], ["scout", "alpha", 1], ["h1", "hounds", 200], ["h2", "hounds", 202], ["h3", "hounds", 201]])
    roster.add({ id, team, kind: id === "player" ? "player" : "bot", name: id.toUpperCase(), body: at(x, 0) });
  roster.add({ id: "g1", team: GARRISON, kind: GARRISON, body: at(50, 50) });
  const events = [];
  const rules = createBountyRules({
    roster,
    config: { ...BOUNTY, ...overrides },
    emit: (type, payload) => events.push({ type, ...payload }),
    sites: {
      lair: { pos: { x: 100, y: 0, z: 0 }, label: "地下掩体" },
      elites: [
        { id: "elite-N1", zone: "N1", pos: { x: 0, y: 0, z: 100 }, label: "研究站", perk: "swift", key: true },
        { id: "elite-W1", zone: "W1", pos: { x: 60, y: 0, z: 100 }, label: "阵列场", perk: "heart", key: true },
        { id: "elite-E2", zone: "E2", pos: { x: 120, y: 0, z: 100 }, label: "二教", perk: "plating", key: false },
      ],
      gates: [{ id: "UG01", label: "一号入口", pos: { x: 50, y: 0, z: 0 } }, { id: "UG02", label: "二号入口", pos: { x: 50, y: 0, z: -30 } }],
      extractions: [
        { id: "exit-alpha", team: "alpha", label: "本队撤离点", pos: { x: 0, y: 0, z: -100 } },
        { id: "exit-hounds", team: "hounds", label: "本队撤离点", pos: { x: 300, y: 0, z: 0 } },
      ],
    },
  });
  const move = (id, x, z) => Object.assign(roster.get(id).body.pos, { x, z });
  const run = (seconds, intents = {}, step = 0.1) => { for (let t = 0; t < seconds - 1e-9; t += step) rules.update(step, intents); };
  const types = () => events.map((event) => event.type);
  return { roster, rules, events, move, run, types };
}

test("teams fight each other and the garrison, never their own side", () => {
  const { roster } = match();
  assert.equal(roster.hostile("player", "mate"), false);
  assert.equal(roster.hostile("player", "h1"), true);
  assert.equal(roster.hostile("h1", "g1"), true);
  assert.equal(roster.hostile("g1", "g1"), false);
  assert.deepEqual(roster.teams, ["alpha", "hounds"]);
  assert.deepEqual(roster.mates("player").map((c) => c.id), ["mate", "scout"]);
});

test("the Boss's core lies where it fell, is picked up with a hold and announced to everyone", () => {
  const { rules, events, move, run } = match();
  rules.bossKilled({ by: "h1", pos: { x: 104, y: 0, z: 3 } });
  assert.equal(events.at(-1).type, "boss:killed");
  assert.equal(events.at(-1).broadcast, true);
  assert.match(events.at(-1).text, /猎犬/);
  move("player", 104, 4);
  assert.equal(rules.prompt("player").kind, "pickup");
  run(BOUNTY.bounty.pickupSeconds - 0.3, { player: { interact: true } });
  assert.deepEqual(rules.carrying("player"), []);
  run(0.5, { player: { interact: true } });
  assert.deepEqual(rules.carrying("player"), ["boss"]);
  const picked = events.find((event) => event.type === "bounty:picked");
  assert.equal(picked.team, "alpha");
  assert.equal(picked.broadcast, true);
  run(BOUNTY.bounty.revealEvery * 2 + 0.2);
  assert.ok(events.filter((event) => event.type === "bounty:revealed").length >= 2);
});

test("an elite's key and chip fall silently, and only the team that was there knows", () => {
  const { rules, events, move, run } = match();
  rules.eliteKilled({ site: "elite-N1", by: "h1", pos: { x: 2, y: 0, z: 101 } });
  assert.ok(events.every((event) => !event.broadcast), "nothing about an elite goes out map-wide");
  assert.equal(events.at(-1).team, "hounds");
  assert.deepEqual(rules.view("hounds").items.map((item) => item.kind).sort(), ["chip", "key"]);
  assert.equal(rules.view("hounds").elites[0].cleared, true);
  assert.deepEqual(rules.view("alpha").items, []);
  assert.equal(rules.view("alpha").elites[0].cleared, false);
  // walking up to the stronghold tells the story
  move("player", 2, 110);
  run(0.2);
  assert.equal(rules.view("alpha").elites[0].cleared, true);
  assert.equal(rules.view("alpha").items.length, 2);
  move("player", 2, 101);
  assert.equal(rules.prompt("player").kind, "take");
  run(BOUNTY.pickup.seconds + 0.2, { player: { interact: true } });
  assert.equal(rules.holdsKey("player"), true);
  assert.deepEqual(rules.view("alpha").keys, [{ id: "key-elite-N1", carrier: "player" }]);
  run(BOUNTY.pickup.seconds + 0.2, { player: { interact: true } });
  assert.deepEqual(rules.perksOf("alpha"), ["swift"]);
  assert.equal(rules.perkValue("mate", "speed"), BOUNTY.perks.swift.speed, "a perk is the whole team's");
  assert.ok(events.every((event) => !event.broadcast));
  // the hounds still believe the key is there until one of them looks
  assert.equal(rules.view("hounds").items.length, 2);
  move("h1", 3, 105);
  run(0.2);
  assert.deepEqual(rules.view("hounds").items, []);
});

test("a key in a terminal opens every door twenty seconds later, announced without who or where", () => {
  const { rules, events, move, run } = match();
  rules.eliteKilled({ site: "elite-N1", by: "player", pos: { x: 0, y: 0, z: 100 } });
  move("player", 50, 1);
  assert.equal(rules.prompt("player").kind, "locked", "no key, no way in");
  move("player", 0, 100);
  run(BOUNTY.pickup.seconds + 0.2, { player: { interact: true } });
  move("player", 50, 1);
  run(0.1);
  assert.equal(rules.prompt("player").kind, "gate");
  run(BOUNTY.gate.insertSeconds + 0.2, { player: { interact: true } });
  assert.equal(rules.state.gate.state, "opening");
  assert.equal(rules.holdsKey("player"), false, "the key is spent");
  const alarm = events.find((event) => event.type === "gate:opening");
  assert.equal(alarm.broadcast, true);
  assert.deepEqual(Object.keys(alarm).sort(), ["broadcast", "seconds", "text", "type"], "the alarm names no team, no hunter and no door");
  move("player", 500, 500);
  run(BOUNTY.gate.openSeconds - 1);
  assert.equal(rules.state.gate.state, "opening", "walking away does not stop it");
  run(1.5);
  assert.equal(rules.state.gate.state, "open");
  assert.equal(events.filter((event) => event.type === "gate:open" && event.broadcast).length, 1);
  // the second key is now scrap
  rules.eliteKilled({ site: "elite-W1", by: "h1", pos: { x: 60, y: 0, z: 100 } });
  move("h1", 60, 100);
  run(BOUNTY.pickup.seconds + 0.2, { h1: { interact: true } });
  move("h1", 50, -30);
  run(0.1);
  assert.equal(rules.prompt("h1"), null);
});

test("a key carrier who goes down leaves the key on the ground without a broadcast", () => {
  const { rules, events, move, run } = match();
  rules.eliteKilled({ site: "elite-N1", by: "h1", pos: { x: 0, y: 0, z: 100 } });
  move("h1", 0, 100);
  run(BOUNTY.pickup.seconds + 0.2, { h1: { interact: true } });
  move("h1", 20, 60);
  assert.equal(rules.lethal("h1"), "downed");
  const key = rules.state.items.find((item) => item.id === "key-elite-N1");
  assert.equal(key.state, "ground");
  assert.deepEqual([key.pos.x, key.pos.z], [20, 60]);
  assert.ok(events.every((event) => !event.broadcast));
  assert.equal(rules.view("hounds").items.some((item) => item.kind === "key"), true);
  assert.equal(rules.view("alpha").items.some((item) => item.kind === "key"), false);
});

test("a carrier who goes down drops the bounty on the spot and it can change hands", () => {
  const { rules, events, move, run } = match();
  rules.bossKilled({ by: "h1", pos: { x: 100, y: 0, z: 0 } });
  move("h1", 100, 1);
  run(2, { h1: { interact: true } });
  assert.deepEqual(rules.carrying("h1"), ["boss"]);
  move("h1", 140, 20);
  assert.equal(rules.lethal("h1"), "downed");
  const dropped = events.find((event) => event.type === "bounty:dropped");
  assert.deepEqual([dropped.pos.x, dropped.pos.z], [140, 20]);
  assert.equal(rules.state.bounties[0].state, "ground");
  move("player", 141, 20);
  run(2, { player: { interact: true } });
  assert.deepEqual(rules.carrying("player"), ["boss"]);
});

test("a team wins on its own way out and nobody else's; leaving the point resets it", () => {
  const { rules, events, move, run } = match();
  rules.bossKilled({ by: "player", pos: { x: 100, y: 0, z: 0 } });
  move("player", 100, 0);
  run(2, { player: { interact: true } });
  move("mate", 0, -100);
  run(3);
  assert.equal(rules.state.extracting.size, 0, "a mate without the bounty cannot start the extraction");
  move("player", 300, 0);
  run(1);
  assert.equal(rules.state.extracting.size, 0, "another team's way out does nothing for you");
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha");
  move("player", 1, -100);
  run(BOUNTY.extraction.seconds / 2);
  const started = events.filter((event) => event.type === "extract:started");
  assert.equal(started.length, 1);
  assert.equal(started[0].pos, undefined, "the broadcast names the team, not the place");
  assert.equal(rules.prompt("player").kind, "extract");
  move("player", 30, -100);
  run(0.3);
  assert.equal(rules.state.extracting.size, 0);
  move("player", 1, -100);
  run(BOUNTY.extraction.seconds + 0.5);
  assert.deepEqual(rules.state.over, { winner: "alpha", reason: "extract" });
  assert.equal(rules.state.bounties[0].state, "extracted");
  assert.equal(events.at(-1).type, "match:over");
});

test("a downed hunter is revived once by a mate and dies the second time", () => {
  const { rules, events, run } = match();
  assert.equal(rules.lethal("player"), "downed");
  assert.equal(rules.statusOf("player"), "downed");
  assert.equal(rules.lethal("player"), "downed", "the grace period ignores the burst that dropped them");
  assert.equal(rules.prompt("mate").kind, "revive");
  const bleed = rules.bleedLeft("player");
  run(BOUNTY.downed.reviveSeconds - 0.5, { mate: { interact: true } });
  assert.ok(Math.abs(rules.bleedLeft("player") - bleed) < 0.3, "the bleed-out pauses during a revive");
  run(0.8, { mate: { interact: true } });
  assert.equal(rules.statusOf("player"), "up");
  assert.equal(events.find((event) => event.type === "hunter:revived").health, BOUNTY.downed.reviveHealth);
  assert.equal(rules.revivesLeft("player"), 0);
  assert.equal(rules.lethal("player"), "dead");
  assert.equal(rules.statusOf("mate"), "up");
});

test("with three on a side two can be down at once and the third picks both up", () => {
  const { rules, run } = match();
  assert.equal(rules.lethal("player"), "downed");
  assert.equal(rules.lethal("mate"), "downed", "one is still standing");
  run(BOUNTY.downed.reviveSeconds + 0.3, { scout: { interact: true } });
  run(BOUNTY.downed.reviveSeconds + 0.3, { scout: { interact: true } });
  assert.deepEqual(["player", "mate", "scout"].map(rules.statusOf), ["up", "up", "up"]);
  assert.equal(rules.lethal("scout"), "downed");
  assert.equal(rules.lethal("mate"), "dead", "its one revive is spent");
  assert.equal(rules.statusOf("scout"), "downed", "the player can still pick it up");
  assert.equal(rules.lethal("player"), "dead");
  assert.equal(rules.statusOf("scout"), "dead", "nobody is left standing");
  assert.ok(rules.state.wiped.has("alpha"));
});

test("a downed hunter bleeds out, can be finished after the grace period, and a lone survivor never goes down", () => {
  const { rules, events, run } = match();
  rules.lethal("h1");
  run(BOUNTY.downed.grace + 0.2);
  assert.equal(rules.lethal("h1"), "dead");
  rules.lethal("h2");
  run(BOUNTY.downed.bleedSeconds + 0.5);
  assert.equal(rules.statusOf("h2"), "dead", "nobody came");
  assert.equal(rules.lethal("h3"), "dead", "nobody is left to revive the last hound");
  assert.equal(events.at(-1).type, "team:wiped");
  assert.equal(events.at(-1).team, "hounds");
});

test("when the last one standing dies the downed go with them, the team is out and the other plays on", () => {
  const { rules, events } = match();
  rules.lethal("player");
  rules.lethal("scout");
  assert.equal(rules.lethal("mate"), "dead");
  assert.deepEqual([rules.statusOf("player"), rules.statusOf("scout")], ["dead", "dead"]);
  assert.ok(events.some((event) => event.type === "team:wiped" && event.team === "alpha"));
  assert.equal(rules.state.over, null, "a wipe is not a win: the other squad still has to bring the bounty out");
});

test("the match ends without a winner when the clock runs out or everyone is dead", () => {
  const timed = match({ matchSeconds: 5 });
  timed.run(5.2);
  assert.deepEqual(timed.rules.state.over, { winner: null, reason: "timeout" });
  const wiped = match();
  for (const id of ["player", "mate", "scout", "h1", "h2", "h3"]) {
    wiped.rules.lethal(id);
    wiped.run(BOUNTY.downed.grace + 0.1);
    wiped.rules.lethal(id);
  }
  assert.deepEqual(wiped.rules.state.over, { winner: null, reason: "wipe" });
});

test("the heart perk buys bleed-out time and a healthier revive", () => {
  const { rules, events, move, run } = match();
  rules.eliteKilled({ site: "elite-W1", by: "player", pos: { x: 60, y: 0, z: 100 } });
  move("player", 60, 100);
  run(BOUNTY.pickup.seconds * 2 + 0.4, { player: { interact: true } });
  assert.deepEqual(rules.perksOf("alpha"), ["heart"]);
  move("mate", 60, 101);
  rules.lethal("player");
  assert.equal(rules.bleedLeft("player"), BOUNTY.downed.bleedSeconds + BOUNTY.perks.heart.bleedBonus);
  run(BOUNTY.downed.reviveSeconds + 0.3, { mate: { interact: true } });
  assert.equal(events.find((event) => event.type === "hunter:revived").health, BOUNTY.perks.heart.reviveHealth);
  rules.lethal("h2");
  assert.ok(events.find((event) => event.type === "team:wiped") === undefined);
});
