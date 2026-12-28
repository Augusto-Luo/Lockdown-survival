import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster, GARRISON } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";

const P = (x = 0, z = 0) => ({ x, y: 0, z });
function match(overrides = {}, opens = new Set(), { late = null, elites = 3, rng = () => 0.5 } = {}) {
  const roster = createRoster();
  const at = (x, z) => ({ pos: P(x, z) });
  for (const [id, team, x] of [["player", "alpha", 0], ["mate", "alpha", 2], ["scout", "alpha", 1], ["h1", "hounds", 200], ["h2", "hounds", 202], ["h3", "hounds", 201]])
    roster.add({ id, team, kind: id === "player" ? "player" : "bot", name: id.toUpperCase(), body: at(x, 0) });
  roster.add({ id: "lair-0", team: GARRISON, kind: GARRISON, body: at(100, 0) });
  const events = [];
  const rules = createBountyRules({
    roster, rng, opensBoxes: (id) => opens.has(id),
    config: { ...BOUNTY, ...overrides },
    emit: (type, payload) => events.push({ type, ...payload }),
    sites: {
      lair: { pos: P(100), label: "地下掩体", spots: [P(100), P(108), P(60, 4), P(140), P(210), P(218, 6)] },
      late,
      elites: [["N1", 0, "matin"], ["W1", 60, "nightjar"], ["E2", 120, "tide"]].map(([zone, x, title]) => ({ id: "elite-" + zone, zone, pos: P(x, 100), label: zone, title })).slice(0, elites),
      gates: [{ id: "UG01", label: "一号入口", pos: P(50) }, { id: "UG02", label: "二号入口", pos: P(50, -30) }],
      injectors: [{ id: "inject-UG01", pos: P(50, 20) }],
      echoes: [0, 1, 2, 3, 4, 5].map((i) => ({ id: "echo-" + (i + 1), pos: P(-40 * (i + 1), 200) })),
      extractions: [{ id: "exit-alpha", team: "alpha", pos: P(0, -100) }, { id: "exit-hounds", team: "hounds", pos: P(300) }],
    },
  });
  const move = (id, x, z = 0) => Object.assign(roster.get(id).body.pos, { x, z });
  const run = (seconds, intents = {}, step = 0.1) => { for (let t = 0; t < seconds - 1e-9; t += step) rules.update(step, intents); };
  const hold = (id, seconds) => run(seconds + 0.25, { [id]: { interact: true } });
  const of = (type) => events.filter((event) => event.type === type);
  // A Mini-Boss brought down by `team`, `by` one of its hunters.
  const fell = (site, by, team = roster.get(by).team) => {
    rules.eliteHit({ site, team, amount: 100 });
    rules.eliteKilled({ site, by, pos: rules.state.elites.find((elite) => elite.id === site).pos });
  };
  const read = (id, ...posts) => posts.forEach((n) => { move(id, -40 * n, 200); hold(id, BOUNTY.echo.readSeconds); });
  const bossDies = (by) => {
    assert.equal(rules.bossBroken({ pos: P(100) }), true);
    run(BOUNTY.boss.chargeSeconds + 0.2);
    rules.bossKilled({ by, pos: P(104, 3) });
  };
  // `count` cores picked off dead Mini-Bosses and put in by h3, who then goes back to its corner
  const inject = (count) => {
    for (const core of rules.state.cores.filter((entry) => entry.state === "held").slice(0, count)) {
      fell(core.id.slice(5), "h3");
      move("h3", core.pos.x, core.pos.z);
      hold("h3", BOUNTY.pickup.seconds);
      move("h3", 50, 20);
      hold("h3", BOUNTY.timeCore.injectSeconds);
    }
    move("h3", 201);
  };
  return { roster, rules, events, move, run, hold, of, fell, read, bossDies, inject };
}

test("teams fight each other and the garrison, never their own side", () => {
  const { roster } = match();
  assert.equal(roster.hostile("player", "mate"), false);
  assert.equal(roster.hostile("player", "h1"), true);
  assert.equal(roster.hostile("h1", "lair-0"), true);
  assert.deepEqual(roster.teams, ["alpha", "hounds"]);
  assert.deepEqual(roster.mates("player").map((c) => c.id), ["mate", "scout"]);
});

test("one clock for everybody: only a core held into a post adds to it, three times at most, and at zero both squads lose", () => {
  const { rules, move, run, hold, of, fell } = match();
  const { startSeconds, injectSeconds, maxSeconds } = BOUNTY.clock;
  assert.equal(rules.timeLeft(), startSeconds);
  for (const [n, [site, x]] of [["elite-N1", 0], ["elite-W1", 60], ["elite-E2", 120]].entries()) {
    fell(site, "h1");
    move("player", x, 100);
    assert.equal(rules.prompt("player").label, "拾取");
    hold("player", BOUNTY.pickup.seconds);
    assert.equal(rules.coreOf("player")?.id, "core-" + site);
    assert.equal(rules.state.deadline, startSeconds + injectSeconds * n, "picking it up buys nothing");
    move("player", 50, 20);
    assert.equal(rules.prompt("player").label, "操作");
    hold("player", BOUNTY.timeCore.injectSeconds);
    assert.equal(rules.coreOf("player"), null);
    assert.equal(rules.state.deadline, startSeconds + injectSeconds * (n + 1), "whoever did it, everyone has it");
  }
  assert.equal(rules.state.deadline, maxSeconds);
  assert.equal(of("clock:added").length, 3);
  run(maxSeconds - rules.state.time + 0.3, {}, 0.5);
  assert.deepEqual(rules.state.over, { winner: null, reason: "timeout" });
});

test("a time core is dropped by whoever goes down or dies with it, one to a hunter, and can change hands", () => {
  const { rules, move, hold, of, fell } = match();
  fell("elite-N1", "h1");
  fell("elite-W1", "h1");
  assert.deepEqual(rules.view("hounds").items.map((item) => item.id), ["core-elite-N1", "core-elite-W1"], "the squad that killed them knows");
  assert.deepEqual(rules.view("alpha").items, [], "the other one does not, until somebody walks up");
  move("h1", 0, 100);
  hold("h1", BOUNTY.pickup.seconds);
  move("h1", 60, 100);
  assert.equal(rules.prompt("h1"), null, "its hands are full");
  move("h1", 20, 60);
  assert.equal(rules.lethal("h1"), "downed");
  const core = rules.state.cores[0];
  assert.deepEqual([core.state, core.pos.x, core.pos.z], ["ground", 20, 60]);
  assert.equal(of("core:dropped").length, 1);
  move("player", 21, 60);
  hold("player", BOUNTY.pickup.seconds);
  assert.equal(rules.coreOf("player")?.id, core.id);
});

test("whoever opens boxes by hand is offered no hold for a time core: it is asked for by name, one to a hunter, first come first served", () => {
  const { rules, move, hold, of, fell } = match({}, new Set(["player", "mate"]));
  fell("elite-N1", "player");
  fell("elite-W1", "player");
  move("player", 1, 100);
  move("mate", 2, 100);
  assert.equal(rules.prompt("player"), null, "no hold on it");
  hold("player", BOUNTY.pickup.seconds);
  assert.equal(rules.coreOf("player"), null);
  assert.equal(rules.takeCore("player", "core-elite-W1"), false, "too far off");
  assert.equal(rules.takeCore("player", "core-elite-E2"), false, "still on a living Mini-Boss");
  assert.equal(rules.takeCore("player", "core-elite-N1"), true);
  assert.equal(rules.takeCore("mate", "core-elite-N1"), false, "gone already");
  assert.deepEqual(of("core:picked").map((event) => [event.core, event.by]), [["core-elite-N1", "player"]]);
  move("player", 60, 100);
  assert.equal(rules.takeCore("player", "core-elite-W1"), false, "its hands are full");
  rules.lethal("player");
  move("mate", 60, 100);
  assert.equal(rules.takeCore("player", "core-elite-N1"), false, "not from the ground up");
  assert.equal(rules.takeCore("mate", "core-elite-N1"), true, "dropped where it went down");
});

test("letting go or walking off starts an injection over, and the squad that finishes one gets an answer of its own", () => {
  const { rules, move, run, hold, of, fell } = match();
  fell("elite-N1", "player");
  move("player", 0, 100);
  hold("player", BOUNTY.pickup.seconds);
  move("player", 50, 20);
  run(BOUNTY.timeCore.injectSeconds - 0.3, { player: { interact: true } });
  run(0.1);
  assert.equal(rules.prompt("player").progress, 0);
  hold("player", BOUNTY.timeCore.injectSeconds);
  const [sent] = of("echo:sent");
  assert.equal(sent.team, "alpha");
  assert.equal(sent.private, true);
  assert.equal(sent.title, "nightjar", "the nearest Mini-Boss still up");
  assert.equal(sent.beats, 2);
  assert.equal(rules.halvesOf("alpha"), 2, "which counts for nothing towards the diamonds");
});

test("an echo names a direction and a distance band, never a place, and is read once per squad", () => {
  const { rules, move, hold, of, read } = match();
  read("player", 1);
  const [echo] = of("echo:read");
  assert.deepEqual(Object.keys(echo).sort(), ["band", "bearing", "beats", "by", "pos", "post", "team", "title", "type"]);
  assert.deepEqual(echo.pos, P(-40, 200), "where the post is, not where the answer is");
  const step = Math.PI / 4;
  assert.ok(Math.abs(echo.bearing / step - Math.round(echo.bearing / step)) < 1e-9, "to the nearest eighth of the compass");
  assert.equal(echo.band, 1);
  assert.equal(rules.prompt("player"), null, "read already");
  move("h1", -40, 200);
  assert.equal(rules.prompt("h1").label, "读取", "the other squad has not");
  hold("h1", BOUNTY.echo.readSeconds);
  assert.equal(rules.halvesOf("alpha"), 1);
  assert.equal(rules.halvesOf("hounds"), 1);
});

test("a part in a Mini-Boss's death is a diamond for each squad that had one, a graze is not", () => {
  const { rules, run, of } = match();
  rules.eliteHit({ site: "elite-N1", team: "alpha", amount: 300 });
  rules.eliteHit({ site: "elite-N1", team: "hounds", amount: 100 });
  rules.eliteKilled({ site: "elite-N1", by: "h1", pos: P(0, 100) });
  assert.deepEqual([rules.halvesOf("alpha"), rules.halvesOf("hounds")], [2, 2]);
  rules.eliteHit({ site: "elite-W1", team: "alpha", amount: 10 });
  rules.eliteHit({ site: "elite-W1", team: "hounds", amount: 400 });
  rules.eliteKilled({ site: "elite-W1", by: "h1", pos: P(60, 100) });
  assert.deepEqual([rules.halvesOf("alpha"), rules.halvesOf("hounds")], [2, 4]);
  rules.eliteHit({ site: "elite-E2", team: "alpha", amount: 400 });
  run(BOUNTY.permit.window + 1);
  rules.eliteHit({ site: "elite-E2", team: "hounds", amount: 100 });
  rules.eliteKilled({ site: "elite-E2", by: "h1", pos: P(120, 100) });
  assert.deepEqual([rules.halvesOf("alpha"), rules.halvesOf("hounds")], [2, 6], "long ago does not count");
  assert.deepEqual(of("permit:unlocked"), [{ type: "permit:unlocked", team: "hounds", private: true }]);
});

test("the posts alone can earn a squad its leave", () => {
  const { rules, read, of } = match();
  read("player", 1, 2, 3, 4, 5);
  assert.equal(rules.unlocked("alpha"), false);
  assert.equal(rules.view("alpha").extraction, null, "until then it is not told of a way out");
  read("player", 6);
  assert.equal(rules.unlocked("alpha"), true);
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha");
  assert.equal(rules.unlocked("hounds"), false);
  assert.equal(of("permit:unlocked").length, 1);
});

test("the terminals are dead until two time cores are in, whoever put them there; then anyone opens every door from any of them, with empty hands and a wait", () => {
  const { rules, move, run, hold, of, inject } = match();
  move("h2", 50, -30);
  for (const cores of [0, 1]) {
    assert.equal(rules.state.injected, cores);
    assert.equal(rules.prompt("h2"), null, `${cores} in: nothing to work there`);
    assert.equal(rules.view("alpha").gate.locked, true);
    hold("h2", BOUNTY.gate.operateSeconds + 1);
    assert.equal(rules.state.gate.state, "sealed");
    inject(1);
  }
  assert.equal(rules.state.injected, BOUNTY.gate.needs);
  assert.equal(rules.view("alpha").gate.locked, false);
  assert.equal(rules.prompt("h2").label, "操作");
  hold("h2", BOUNTY.gate.operateSeconds);
  assert.equal(rules.state.gate.state, "opening");
  move("h2", 500, 500);
  run(BOUNTY.gate.openSeconds - 1);
  assert.equal(rules.state.gate.state, "opening", "walking away does not stop it");
  run(1.5);
  assert.equal(rules.state.gate.state, "open");
  assert.equal(of("gate:open").length, 1);
  move("player", 50);
  assert.equal(rules.prompt("player"), null, "nothing left to do there");
});

test("the last Mini-Boss turns up once two cores are in: far from every human, bot mates or not, out of everybody's sight, once", () => {
  const spots = [[0, -40], [60, 0], [150, 150], [260, 120], [-150, 0]].map(([x, z], i) => ({ id: "elite-3", zone: "S1", label: "S" + i, title: "tide", pos: P(x, z) }));
  const late = { id: "elite-3", title: "tide", spots };
  const chosen = new Set();
  for (const roll of [0, 0.3, 0.6, 0.99]) {
    const { rules, roster, of, move, inject } = match({}, new Set(), { late, elites: 2, rng: () => roll });
    roster.get("h1").human = true; // a friend's page: h1 at 200, the player at 0
    move("mate", -150, 20); // a bot mate of the player's, right by one of the places
    assert.equal(rules.state.elites.length, 2);
    inject(1);
    assert.equal(rules.state.elites.length, 2, "one core is not enough");
    assert.equal(of("elite:arrived").length, 0);
    inject(1);
    const [arrived] = of("elite:arrived");
    assert.deepEqual([arrived.site, arrived.title], ["elite-3", "tide"]);
    assert.equal(rules.state.elites.length, 3);
    assert.equal(rules.state.cores.at(-1).id, "core-elite-3");
    for (const id of ["player", "h1"]) {
      const { x, z } = roster.get(id).body.pos;
      assert.ok(Math.hypot(arrived.pos.x - x, arrived.pos.z - z) >= BOUNTY.elites.later.clear, `${id}, ${JSON.stringify(arrived.pos)}`);
    }
    assert.notEqual(arrived.pos.x, -150, "a bot does not count for the distance, but nothing appears before its eyes");
    chosen.add(arrived.pos.x);
    inject(1);
    assert.equal(rules.state.injected, 3, "its core goes in like the others");
    assert.equal(of("elite:arrived").length, 1);
    assert.equal(rules.timeLeft() + rules.state.time, BOUNTY.clock.maxSeconds);
  }
  assert.ok(chosen.size > 1, "any of the places that will do");
});

test("while the terminals are dead an echo with nobody left to name points at a core somebody still has to bring in", () => {
  const { rules, fell, read, of } = match();
  for (const site of ["elite-N1", "elite-W1", "elite-E2"]) fell(site, "h1");
  read("player", 1);
  assert.ok(of("echo:read")[0].title, "one of the cores lying about");
  assert.equal(rules.state.injected, 0);
});

test("the Boss does not die the first time: it cannot be hurt, then is far off in the dark for good, and only the second death gives up the core", () => {
  const { rules, run, of } = match();
  rules.bossKilled({ by: "player", pos: P(100) });
  assert.equal(rules.state.boss.alive, true, "no short cut");
  assert.equal(rules.bossBroken({ pos: P(100) }), true);
  assert.equal(rules.bossBroken({ pos: P(100) }), true, "still charging: still not dead");
  assert.equal(of("boss:charging").length, 1);
  assert.equal(rules.state.bounties[0].state, "locked");
  assert.equal(rules.state.blackout, false);
  run(BOUNTY.boss.chargeSeconds + 0.2);
  const [shift] = of("boss:shifted");
  assert.ok(Math.abs(shift.pos.x - 100) >= BOUNTY.boss.shiftMin);
  assert.equal(rules.state.blackout, true);
  run(BOUNTY.boss.settle - 1, {}, 0.1);
  assert.equal(of("boss:roar").length, 0, "time to get used to the dark");
  assert.equal(rules.state.boss.goal, null);
  run(BOUNTY.boss.roar[1] * 2, {}, 0.1);
  assert.ok(of("boss:roar").length >= 1);
  assert.ok(rules.state.boss.goal, "it does not stay put");
  assert.equal(rules.bossBroken({ pos: P(110) }), false, "now it can die");
  rules.bossKilled({ by: "player", pos: P(110) });
  assert.equal(rules.state.boss.alive, false);
  assert.equal(rules.state.bounties[0].state, "ground");
  run(5);
  assert.equal(rules.state.blackout, true, "and the power does not come back");
});

test("the Boss shifts far from where it first stood as well as from where it fell, and being found ends the quiet", () => {
  for (const roll of [0, 0.5, 0.99]) {
    const { rules, run, of } = match({}, new Set(), { rng: () => roll });
    rules.bossBroken({ pos: P(170) }); // it had wandered: 100 is where the hunters came in on it
    run(BOUNTY.boss.chargeSeconds + 0.2);
    const { x } = of("boss:shifted")[0].pos;
    assert.ok(Math.abs(x - 100) >= BOUNTY.boss.shiftMin && Math.abs(x - 170) >= BOUNTY.boss.shiftMin, `at ${x}`);
    rules.bossFound();
    run(0.2);
    assert.equal(of("boss:roar").length, 1);
  }
});

test("a carrier who goes down drops the Boss's core on the spot and it can change hands", () => {
  const { rules, move, hold, of, bossDies } = match();
  bossDies("h1");
  move("h1", 104, 4);
  hold("h1", BOUNTY.bounty.pickupSeconds);
  assert.deepEqual(rules.carrying("h1"), ["boss"]);
  move("h1", 140, 20);
  assert.equal(rules.lethal("h1"), "downed");
  assert.deepEqual([of("bounty:dropped")[0].pos.x, of("bounty:dropped")[0].pos.z], [140, 20]);
  move("player", 141, 20);
  hold("player", BOUNTY.bounty.pickupSeconds);
  assert.deepEqual(rules.carrying("player"), ["boss"]);
});

test("without its leave a squad stands on its own way out for nothing, and nothing says so; with it, it wins there and nowhere else", () => {
  const { rules, events, move, run, hold, of, bossDies, fell, read } = match();
  fell("elite-N1", "player"); fell("elite-W1", "player");
  bossDies("player");
  move("player", 104, 3);
  hold("player", BOUNTY.bounty.pickupSeconds);
  move("player", 1, -100);
  const quiet = events.length;
  run(3);
  assert.equal(rules.state.extracting.size, 0);
  assert.equal(rules.prompt("player"), null);
  assert.equal(events.length, quiet);
  read("mate", 1, 2);
  assert.equal(rules.unlocked("alpha"), true);
  move("mate", 0, -100);
  move("player", 300);
  run(1);
  assert.equal(rules.state.extracting.size, 0, "not a mate without it, not on another squad's ground");
  const before = of("extract:started").length;
  move("player", 1, -100);
  run(BOUNTY.extraction.seconds / 2);
  assert.deepEqual(of("extract:started").slice(before), [{ type: "extract:started", team: "alpha", point: "exit-alpha", private: true }]);
  assert.equal(rules.prompt("player").kind, "extract");
  assert.equal(rules.prompt("player").label, "", "a ring that fills, no words");
  move("player", 30, -100);
  run(0.3);
  assert.equal(rules.state.extracting.size, 0);
  move("player", 1, -100);
  run(BOUNTY.extraction.seconds + 0.5);
  assert.deepEqual(rules.state.over, { winner: "alpha", reason: "extract" });
  assert.equal(events.at(-1).type, "match:over");
});

test("nothing the rules announce is a message for the screen", () => {
  const { events, move, hold, run, inject, read, bossDies } = match();
  inject(2);
  read("player", 1);
  move("player", 50);
  hold("player", BOUNTY.gate.operateSeconds);
  run(BOUNTY.gate.openSeconds);
  bossDies("player");
  assert.ok(events.length > 8);
  for (const event of events) assert.ok(!("text" in event) && !event.broadcast, event.type);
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

test("one squad gone, the other still has to bring the core out; both gone, both lose", () => {
  const { rules, events, run } = match();
  rules.lethal("player");
  rules.lethal("scout");
  assert.equal(rules.lethal("mate"), "dead");
  assert.deepEqual([rules.statusOf("player"), rules.statusOf("scout")], ["dead", "dead"]);
  assert.ok(events.some((event) => event.type === "team:wiped" && event.team === "alpha"));
  assert.equal(rules.state.over, null);
  for (const id of ["h1", "h2", "h3"]) {
    rules.lethal(id);
    run(BOUNTY.downed.grace + 0.1);
    rules.lethal(id);
  }
  assert.deepEqual(rules.state.over, { winner: null, reason: "wipe" });
});
