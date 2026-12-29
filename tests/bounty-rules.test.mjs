import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster, GARRISON } from "../src/match/teams.js";
import { PROMPT, createBountyRules } from "../src/match/bounty-rules.js";

const P = (x = 0, z = 0) => ({ x, y: 0, z });
function match(overrides = {}, opens = new Set(), { late = null, elites = 3, rng = () => 0.5, bonus = 0 } = {}) {
  const roster = createRoster();
  const at = (x, z) => ({ pos: P(x, z) });
  for (const [id, team, x] of [["player", "alpha", 0], ["mate", "alpha", 2], ["scout", "alpha", 1], ["h1", "hounds", 200], ["h2", "hounds", 202], ["h3", "hounds", 201]])
    roster.add({ id, team, kind: id === "player" ? "player" : "bot", name: id.toUpperCase(), body: at(x, 0) });
  roster.add({ id: "lair-0", team: GARRISON, kind: GARRISON, body: at(100, 0) });
  const events = [];
  const sites = {
    lair: { pos: P(100), label: "地下掩体", spots: [P(100), P(108), P(60, 4), P(140), P(210), P(218, 6)] },
    late,
    elites: [["N1", 0, "matin"], ["W1", 60, "nightjar"], ["E2", 120, "tide"]].map(([zone, x, title]) => ({ id: "elite-" + zone, zone, pos: P(x, 100), label: zone, title })).slice(0, elites),
    gates: [{ id: "UG01", label: "一号入口", pos: P(50) }, { id: "UG02", label: "二号入口", pos: P(50, -30) }],
    echoes: [0, 1, 2, 3, 4, 5].map((i) => ({ id: "echo-" + (i + 1), pos: P(-40 * (i + 1), 200) })),
    extractions: [{ id: "exit-alpha", team: "alpha", pos: P(0, -100) }, { id: "exit-hounds", team: "hounds", pos: P(300) }],
  };
  const rules = createBountyRules({
    roster, rng, sites, bonus, opensBoxes: (id) => opens.has(id),
    config: { ...BOUNTY, ...overrides },
    emit: (type, payload) => events.push({ type, ...payload }),
  });
  const move = (id, x, z = 0) => Object.assign(roster.get(id).body.pos, { x, z });
  const run = (seconds, intents = {}, step = 0.1) => { for (let t = 0; t < seconds - 1e-9; t += step) rules.update(step, intents); };
  const hold = (id, seconds) => run(seconds + 0.25, { [id]: { interact: true } });
  const of = (type) => events.filter((event) => event.type === type);
  const fell = (site, by) => {
    rules.eliteKilled({ site, by, pos: rules.state.elites.find((elite) => elite.id === site).pos });
  };
  // `id` holds the key at one post after another
  const wake = (id, ...posts) => posts.forEach((n) => { move(id, -40 * n, 200); hold(id, BOUNTY.echo.wakeSeconds); run(0.1); });
  const bossDies = (by) => {
    assert.equal(rules.bossBroken({ pos: P(100) }), true);
    run(BOUNTY.boss.chargeSeconds + 0.2);
    rules.bossKilled({ by, pos: P(104, 3) });
  };
  // `id` picks the core of a dead Mini-Boss up off the ground
  const take = (id, site) => {
    const { pos } = rules.state.cores.find((core) => core.id === "core-" + site);
    move(id, pos.x, pos.z);
    hold(id, BOUNTY.pickup.seconds);
  };
  // ...and gives everything it has to the bunker, core by core
  const give = (id) => {
    move(id, 50);
    while (rules.coreOf(id) && rules.state.gate.state === "sealed") hold(id, BOUNTY.gate.giveSeconds);
  };
  // `count` cores picked off dead Mini-Bosses and given by h3, who then goes back to its corner
  const deliver = (count) => {
    for (const core of rules.state.cores.filter((entry) => entry.state === "held").slice(0, count)) {
      fell(core.id.slice(5), "h3");
      take("h3", core.id.slice(5));
      give("h3");
    }
    move("h3", 201);
  };
  // `id` starts its squad's beacon, from right beside it
  const light = (id, x = 1, z = -100) => { move(id, x, z); hold(id, BOUNTY.extraction.operateSeconds); };
  return { roster, rules, sites, events, move, run, hold, of, fell, take, wake, give, bossDies, deliver, light };
}

test("teams fight each other and the garrison, never their own side", () => {
  const { roster } = match();
  assert.equal(roster.hostile("player", "mate"), false);
  assert.equal(roster.hostile("player", "h1"), true);
  assert.equal(roster.hostile("h1", "lair-0"), true);
  assert.deepEqual(roster.teams, ["alpha", "hounds"]);
  assert.deepEqual(roster.mates("player").map((c) => c.id), ["mate", "scout"]);
});

test("one clock for everybody: every post that is woken adds the same to it, a squad's free one too, and at zero both squads lose", () => {
  const { rules, run, of, wake, fell, take } = match();
  const { startSeconds, addSeconds } = BOUNTY.clock;
  assert.equal(rules.timeLeft(), startSeconds);
  wake("player", 1);
  wake("h1", 1);
  assert.equal(rules.state.deadline, startSeconds + addSeconds * 2, "whoever did it, everyone has it");
  fell("elite-N1", "h1");
  take("player", "elite-N1");
  assert.equal(rules.state.deadline, startSeconds + addSeconds * 2, "picking a core up buys nothing");
  wake("player", 1);
  assert.equal(rules.state.deadline, startSeconds + addSeconds * 3);
  assert.deepEqual(of("clock:added").map((event) => [event.team, event.post, event.core, event.title, event.seconds, event.count]),
    [["alpha", "echo-1", null, null, addSeconds, 1], ["hounds", "echo-1", null, null, addSeconds, 2], ["alpha", "echo-1", "core-elite-N1", "matin", addSeconds, 3]]);
  run(rules.timeLeft() + 0.3, {}, 0.5);
  assert.deepEqual(rules.state.over, { winner: null, reason: "timeout" });
});

test("what the last hunts were worth is on the clock from the start", () => {
  const { rules, wake } = match({}, new Set(), { bonus: BOUNTY.carryover.max });
  assert.equal(rules.timeLeft(), BOUNTY.clock.startSeconds + BOUNTY.carryover.max);
  wake("player", 1);
  assert.equal(rules.state.deadline, BOUNTY.clock.startSeconds + BOUNTY.carryover.max + BOUNTY.clock.addSeconds);
});

test("a hunter carries as many time cores as it finds, drops them all when it goes down, and can put one down itself", () => {
  const { rules, move, hold, of, fell, take } = match();
  fell("elite-N1", "h1");
  fell("elite-W1", "h1");
  assert.deepEqual(rules.view("hounds").items.map((item) => item.id), ["core-elite-N1", "core-elite-W1"], "the squad that killed them knows");
  assert.deepEqual(rules.view("alpha").items, [], "the other one does not, until somebody walks up");
  take("h1", "elite-N1");
  take("h1", "elite-W1");
  assert.deepEqual(rules.coresOf("h1").map((core) => core.id), ["core-elite-N1", "core-elite-W1"]);
  move("h1", 20, 60);
  assert.equal(rules.leaveCore("h1", "core-elite-W1"), true);
  assert.equal(rules.leaveCore("h1", "core-elite-W1"), false, "it has gone already");
  assert.deepEqual([rules.state.cores[1].state, rules.state.cores[1].pos.x], ["ground", 20]);
  take("h1", "elite-W1");
  move("h1", 30, 60);
  assert.equal(rules.lethal("h1"), "downed");
  for (const core of rules.state.cores.slice(0, 2)) assert.deepEqual([core.state, core.pos.x, core.pos.z], ["ground", 30, 60]);
  assert.equal(of("core:dropped").length, 3);
  move("player", 31, 60);
  hold("player", BOUNTY.pickup.seconds);
  hold("player", BOUNTY.pickup.seconds);
  assert.equal(rules.coresOf("player").length, 2);
});

test("whoever opens boxes by hand is offered no hold for a time core: it is asked for by name, first come first served", () => {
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
  assert.equal(rules.takeCore("player", "core-elite-W1"), true, "a second one, if there is room for it");
  rules.lethal("player");
  move("mate", 60, 100);
  assert.equal(rules.takeCore("player", "core-elite-N1"), false, "not from the ground up");
  assert.equal(rules.takeCore("mate", "core-elite-N1"), true, "dropped where it went down");
});

test("a squad has one chance at a post for nothing, whoever uses it; after that it takes a core, and each core is good for one", () => {
  const { rules, move, run, hold, of, fell, take, wake } = match();
  move("player", -40, 200);
  assert.equal(rules.prompt("player").kind, "echo");
  assert.equal(rules.prompt("player").label, PROMPT.use);
  run(BOUNTY.echo.wakeSeconds - 0.3, { player: { interact: true } });
  run(0.1);
  assert.equal(rules.prompt("player").progress, 0, "letting go starts it over");
  assert.equal(rules.view("alpha").free, 1);
  hold("player", BOUNTY.echo.wakeSeconds);
  run(0.1);
  assert.equal(rules.view("alpha").free, 0);
  assert.equal(rules.prompt("player"), null);
  move("mate", -80, 200);
  assert.deepEqual([rules.prompt("mate"), rules.canWake("mate")], [null, false], "it was the whole squad's");
  assert.equal(rules.canWake("h1"), true, "the other squad has its own");
  for (const site of ["elite-N1", "elite-W1"]) { fell(site, "h1"); take("player", site); }
  assert.equal(rules.canWake("mate"), false, "a core serves whoever has it on them");
  assert.deepEqual(rules.view("alpha").cores.map((core) => core.fresh), [true, true]);
  move("player", -40, 200);
  hold("player", BOUNTY.echo.wakeSeconds * 3);
  assert.equal(of("echo:woken").length, 2, "the same post again; and the key has to come up before the next chance goes");
  assert.equal(rules.prompt("player"), null);
  run(0.1);
  hold("player", BOUNTY.echo.wakeSeconds);
  run(0.1);
  assert.equal(of("echo:woken").length, 3);
  assert.deepEqual([rules.canWake("player"), rules.coresOf("player").length], [false, 2], "it keeps them, and they are used up");
  assert.deepEqual(of("clock:added").map((event) => event.core), [null, "core-elite-N1", "core-elite-W1"]);
  rules.leaveCore("player", "core-elite-N1");
  hold("player", BOUNTY.pickup.seconds);
  assert.equal(rules.canWake("player"), false, "putting it down and taking it up again changes nothing");
  rules.leaveCore("player", "core-elite-N1");
  move("player", 0);
  move("h1", -40, 200);
  hold("h1", BOUNTY.pickup.seconds);
  hold("h1", BOUNTY.echo.wakeSeconds);
  assert.equal(of("clock:added").at(-1).core, "core-elite-N1", "in the other squad's hands it is good for one more");
  assert.equal(rules.view("hounds").free, 1, "and is used before what they have for nothing");
});

test("a post shows where a time core is that this squad has not got: Mini-Bosses first, then the ground and the other squad, never the Boss", () => {
  const { rules, roster, move, of, fell, take, wake } = match();
  const free = () => { rules.state.intel.get("alpha").free = 1; };
  const shown = () => { wake("player", 1); free(); return of("echo:woken").at(-1).target; };
  assert.deepEqual(shown(), { kind: "elite", id: "elite-N1", title: "matin", pos: P(0, 100) });
  assert.equal(shown().id, "elite-W1", "one it has not been shown yet first");
  wake("h1", 1);
  assert.equal(of("echo:woken").at(-1).target.id, "elite-N1", "the other squad is told what is news to it");
  fell("elite-E2", "h1");
  assert.equal(shown().id, "elite-N1", "none like that left: the nearest one alive, whatever lies about");
  fell("elite-N1", "h1");
  fell("elite-W1", "h1");
  assert.deepEqual(shown(), { kind: "core", id: "core-elite-N1", title: "matin", pos: P(0, 100) });
  take("h1", "elite-N1");
  move("h1", -60, 180);
  assert.deepEqual(shown(), { kind: "core", id: "core-elite-N1", title: "matin", pos: { ...P(-60, 180) } }, "on somebody of the other squad: where they are now");
  move("h1", 90, 90);
  assert.deepEqual([shown().pos.x, roster.get("h1").body.pos.x], [60, 90], "the nearer one lies on the ground");
  take("player", "elite-W1");
  take("mate", "elite-E2");
  assert.equal(shown().id, "core-elite-N1", "never what is in its own hands");
  rules.lethal("h1");
  take("player", "elite-N1");
  assert.equal(shown(), null, "it has them all: nothing to show");
  assert.equal(of("clock:added").length, of("echo:woken").length, "but the time it is worth all the same");
});

test("the bunker takes time cores and nothing else, one by one, at any terminal and from either squad; the last one opens every door after a wait", () => {
  const { rules, move, run, hold, of, fell, take } = match();
  move("h2", 50, -30);
  assert.equal(rules.prompt("h2"), null, "empty hands: nothing to do there");
  for (const site of ["elite-N1", "elite-W1"]) { fell(site, "player"); take("player", site); }
  move("player", 50);
  assert.equal(rules.prompt("player").label, PROMPT.use);
  hold("player", BOUNTY.gate.giveSeconds);
  assert.deepEqual([rules.state.given, rules.coresOf("player").map((core) => core.id)], [["core-elite-N1"], ["core-elite-W1"]]);
  assert.equal(rules.view("hounds").gate.missing, 2);
  move("player", 0);
  fell("elite-E2", "h1");
  take("h1", "elite-E2");
  move("h1", 50, -30);
  hold("h1", BOUNTY.gate.giveSeconds);
  assert.equal(rules.state.gate.state, "sealed");
  move("player", 50);
  hold("player", BOUNTY.gate.giveSeconds);
  assert.deepEqual(of("core:given").map((event) => [event.team, event.gate, event.title, event.count]),
    [["alpha", "UG01", "matin", 1], ["hounds", "UG02", "tide", 2], ["alpha", "UG01", "nightjar", 3]]);
  assert.equal(rules.state.gate.state, "opening", "by itself");
  move("player", 500, 500);
  run(BOUNTY.gate.openSeconds - 1);
  assert.equal(rules.state.gate.state, "opening", "walking away does not stop it");
  run(1.5);
  assert.equal(rules.state.gate.state, "open");
  assert.equal(of("gate:open").length, 1);
  move("player", 50);
  assert.equal(rules.prompt("player"), null, "nothing left to do there");
  assert.deepEqual([rules.earned("alpha"), rules.earned("hounds")], [true, true], "what they gave away they have had");
});

test("a core given to the bunker is worth the time its squad has not had out of it yet", () => {
  const { rules, of, fell, take, wake, give } = match();
  const { startSeconds, addSeconds } = BOUNTY.clock;
  fell("elite-N1", "player");
  take("player", "elite-N1");
  give("player");
  assert.equal(rules.state.deadline, startSeconds + addSeconds, "never used");
  assert.deepEqual([of("clock:added")[0].gate, of("clock:added")[0].post], ["UG01", undefined]);
  fell("elite-W1", "player");
  take("player", "elite-W1");
  wake("player", 1);
  give("player");
  assert.equal(rules.state.deadline, startSeconds + addSeconds * 2, "used at a post: nothing more");
  fell("elite-E2", "player");
  take("player", "elite-E2");
  wake("player", 1);
  rules.lethal("player");
  take("h1", "elite-E2");
  give("h1");
  assert.equal(rules.state.deadline, startSeconds + addSeconds * 4, "the other squad had not used it");
  assert.equal(rules.view("alpha").free, 1);
});

test("how far a squad is: the cores the bunker has been given, whoever gave them, and the Boss's core once it was in its own hands", () => {
  const { rules, move, hold, fell, take, deliver, bossDies } = match();
  assert.deepEqual(rules.task("alpha"), { done: 0, of: 4 });
  deliver(2);
  assert.deepEqual([rules.task("alpha").done, rules.task("hounds").done], [2, 2]);
  fell("elite-E2", "h3");
  take("h3", "elite-E2");
  assert.equal(rules.task("hounds").done, 2, "having one is not having given it");
  move("h3", 50);
  hold("h3", BOUNTY.gate.giveSeconds);
  bossDies("player");
  assert.equal(rules.task("alpha").done, 3, "killing it is not having it");
  move("player", 104, 3);
  hold("player", BOUNTY.bounty.pickupSeconds);
  rules.lethal("player");
  assert.deepEqual([rules.task("alpha").done, rules.task("hounds").done], [4, 3]);
});

test("the last Mini-Boss turns up once two cores have been found: far from every human, bot mates or not, out of everybody's sight, once", () => {
  const spots = [[0, -40], [60, 0], [150, 150], [260, 120], [-150, 0]].map(([x, z], i) => ({ id: "elite-3", zone: "S1", label: "S" + i, title: "tide", pos: P(x, z) }));
  const late = { title: "tide", spots };
  const chosen = new Set();
  for (const roll of [0, 0.3, 0.6, 0.99]) {
    const { rules, roster, of, move, fell, take, deliver } = match({}, new Set(), { late, elites: 2, rng: () => roll });
    roster.get("h1").human = true; // a friend's page: h1 at 200, the player at 0
    move("mate", -150, 20); // a bot mate of the player's, right by one of the places
    assert.equal(rules.state.elites.length, 2);
    deliver(1);
    fell("elite-W1", "h3");
    assert.equal(rules.state.elites.length, 2, "one core is not enough, and the second is still on the ground");
    take("h3", "elite-W1");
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
    rules.leaveCore("h3", "core-elite-W1");
    take("h3", "elite-W1");
    deliver(1);
    assert.equal(rules.state.gate.state, "opening", "its core is as good as the others");
    assert.equal(of("elite:arrived").length, 1);
  }
  assert.ok(chosen.size > 1, "any of the places that will do");
});

test("time cores that leave the match come back on new Mini-Bosses of their colour, as long as there is a human left in it", () => {
  const spots = [[150, 150], [260, 120], [-200, 40], [60, 300], [-60, 320]].map(([x, z], i) => ({ id: "elite-3", zone: "S1", label: "S" + i, title: "tide", pos: P(x, z) }));
  const play = (human) => {
    const game = match({}, new Set(), { late: { title: "tide", spots }, elites: 2 });
    game.roster.get("h1").human = human;
    for (const site of ["elite-N1", "elite-W1"]) { game.fell(site, "player"); game.take("player", site); }
    assert.equal(game.of("elite:arrived").length, 1);
    game.light("player");
    game.run(BOUNTY.extraction.seconds);
    assert.deepEqual(game.rules.state.cores.slice(0, 2).map((core) => core.state), ["out", "out"]);
    return game;
  };
  const { rules, of, sites, fell, take, give } = play(true);
  assert.deepEqual(of("elite:arrived").map((event) => [event.site, event.title]), [["elite-3", "tide"], ["elite-4", "matin"], ["elite-5", "nightjar"]]);
  const places = of("elite:arrived").map((event) => `${event.pos.x},${event.pos.z}`);
  assert.equal(new Set(places).size, 3, "each in a room of its own");
  assert.equal(rules.view("hounds").gate.reachable, true);
  const mirror = createBountyRules({ roster: match().roster, sites, mirror: true });
  mirror.restore(JSON.parse(JSON.stringify(rules.snapshot())));
  assert.deepEqual(mirror.state.elites, rules.state.elites, "a page that comes in late has them in the same places");
  assert.deepEqual(mirror.state.cores.map((core) => core.id), rules.state.cores.map((core) => core.id));
  for (const site of ["elite-3", "elite-4", "elite-5"]) { fell(site, "h1"); take("h1", site); }
  give("h1");
  assert.equal(rules.state.gate.state, "opening", "three are three, wherever they came from");
  assert.equal(of("elite:arrived").length, 3);

  const bots = play(false);
  assert.equal(bots.of("elite:arrived").length, 1, "bots among themselves get no more");
  assert.equal(bots.rules.view("hounds").gate.reachable, false, "and cannot open the bunker any more");
  assert.equal(bots.rules.state.over, null, "but one is still out there, and with it a way out");
});

test("with nothing left to open the bunker with and nothing to leave by, it is over for bots among themselves", () => {
  const { rules, run, fell, take, light } = match();
  for (const site of ["elite-N1", "elite-W1", "elite-E2"]) { fell(site, "player"); take("player", site); }
  light("player");
  run(BOUNTY.extraction.seconds);
  assert.deepEqual(rules.state.over, { winner: null, reason: "partial" });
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

test("a squad knows its way out once it has had a core in its hands, for good, and nobody else does", () => {
  const { rules, move, of, fell, take } = match();
  move("player", 1, -100);
  assert.equal(rules.prompt("player"), null, "nothing there for it yet");
  assert.equal(rules.view("alpha").extraction, null);
  fell("elite-N1", "player");
  assert.equal(rules.earned("alpha"), false, "killing is not having");
  take("mate", "elite-N1");
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha");
  assert.equal(rules.view("hounds").extraction, null);
  assert.deepEqual(of("leave:earned"), [{ type: "leave:earned", team: "alpha", private: true }]);
  rules.lethal("mate");
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha", "whatever becomes of the core");
  move("player", 1, -100);
  assert.equal(rules.prompt("player").kind, "beacon");
  assert.equal(rules.prompt("player").label, PROMPT.use);
  move("h1", 1, -100);
  assert.equal(rules.prompt("h1"), null, "whoever has earned nothing finds a dead thing");
});

test("the other squad's beacon is on no map of ours, but whoever comes across it can leave by it; it serves one squad at a time", () => {
  const { rules, roster, move, run, hold, of, fell, take, light } = match();
  for (const id of ["mate", "scout", "h2", "h3"]) roster.get(id).human = true;
  fell("elite-N1", "player");
  take("player", "elite-N1");
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha", "it is told of its own and nothing else");
  move("player", 300);
  assert.equal(rules.prompt("player").kind, "beacon");
  light("player", 301, 0);
  const [started] = of("beacon:started");
  assert.deepEqual([started.team, started.point, started.pos.x], ["alpha", "exit-hounds", 300]);
  assert.equal(rules.view("alpha").beacon.point, "exit-hounds");
  assert.equal(rules.view("alpha").extraction.id, "exit-alpha");
  fell("elite-W1", "h1");
  take("h1", "elite-W1");
  move("h1", 302);
  assert.equal(rules.prompt("h1"), null, "somebody is leaving by it already");
  run(BOUNTY.extraction.seconds);
  assert.deepEqual(of("beacon:closed").map((event) => [event.team, event.who]), [["alpha", ["player"]]], "and it takes nobody but them");
  assert.equal(rules.statusOf("h1"), "up");
  assert.equal(rules.prompt("h1").kind, "beacon", "then it is free again");
  hold("h1", BOUNTY.extraction.operateSeconds);
  assert.equal(rules.view("hounds").beacon.point, "exit-hounds");
});

test("with the Boss dead a beacon brings nothing down", () => {
  const { rules, of, bossDies, light, deliver } = match();
  deliver(3);
  light("h1", 300, 1);
  assert.equal(rules.state.drops.length, 1);
  bossDies("player");
  rules.state.intel.set("alpha", { earned: true, prize: false, free: 0, shown: new Set() });
  light("player");
  assert.deepEqual(of("beacon:started").map((event) => event.drop), ["drop-1", null]);
  assert.equal(rules.state.drops.length, 1);
});

test("a beacon runs its fifty seconds whatever happens, brings one squad down on it, and takes along who stands by it at the end", () => {
  const { rules, roster, move, run, of, fell, take, light } = match();
  roster.get("mate").human = roster.get("scout").human = true;
  fell("elite-N1", "player");
  take("player", "elite-N1");
  light("player");
  const [started] = of("beacon:started");
  assert.deepEqual([started.team, started.point, started.seconds, started.drop], ["alpha", "exit-alpha", 50, "drop-1"]);
  assert.deepEqual(rules.state.drops, [{ id: "drop-1", team: "alpha", pos: P(0, -100) }]);
  assert.equal(rules.view("hounds").beacon, null, "nobody tells the others");
  assert.equal(rules.prompt("player"), null, "it cannot be started twice");
  move("player", 500, 500);
  run(20);
  assert.ok(Math.abs(rules.view("alpha").beacon.left - 29.75) < 0.3, "walking off does not stop it");
  run(30.2);
  assert.deepEqual(of("beacon:closed").map((event) => event.who), [[]], "and nobody was there");
  assert.equal(rules.view("alpha").beacon, null);
  assert.equal(rules.statusOf("player"), "up");
  light("player");
  move("mate", 3, -103);
  run(BOUNTY.extraction.seconds);
  assert.deepEqual(of("beacon:closed")[1].who, ["player", "mate"]);
  assert.deepEqual(["player", "mate", "scout"].map(rules.statusOf), ["gone", "gone", "up"], "whoever was elsewhere is still in it");
  assert.deepEqual(rules.outcome("alpha"), { result: "partial", cores: 1, who: ["player", "mate"], through: false });
  assert.equal(rules.state.over, null);
  light("scout");
  run(BOUNTY.extraction.seconds);
  assert.deepEqual(rules.outcome("alpha"), { result: "partial", cores: 1, who: ["player", "mate", "scout"], through: true });
  assert.equal(of("team:left").length, 1);
  assert.equal(rules.state.drops.length, 3);
});

test("a downed hunter by the beacon goes along, alone if need be; bots go with the last of their humans", () => {
  const { rules, move, run, fell, take, light } = match();
  fell("elite-N1", "player");
  take("player", "elite-N1");
  light("player");
  move("mate", 2, -100);
  rules.lethal("mate");
  run(BOUNTY.downed.bleedSeconds + 1);
  assert.equal(rules.statusOf("mate"), "dead", "thirty seconds on the ground are thirty seconds");
  move("scout", 400);
  run(BOUNTY.extraction.seconds - BOUNTY.downed.bleedSeconds);
  assert.deepEqual(["player", "scout"].map(rules.statusOf), ["gone", "gone"], "no human of theirs is left to follow");
  const other = match();
  other.fell("elite-N1", "player");
  other.take("player", "elite-N1");
  other.light("player");
  other.run(BOUNTY.extraction.seconds - 5);
  other.move("mate", 2, -100);
  other.rules.lethal("player");
  other.run(5);
  assert.deepEqual(["player", "mate"].map(other.rules.statusOf), ["gone", "gone"]);
  const alone = match();
  alone.roster.get("mate").human = alone.roster.get("scout").human = true;
  alone.fell("elite-N1", "player");
  alone.take("player", "elite-N1");
  alone.light("player");
  alone.run(BOUNTY.extraction.seconds - 5);
  alone.move("mate", 400);
  alone.move("scout", 402);
  alone.rules.lethal("player");
  alone.run(5);
  assert.deepEqual(["player", "mate", "scout"].map(alone.rules.statusOf), ["gone", "up", "up"], "nobody has to stand by them");
  const [left] = alone.of("hunter:left");
  assert.deepEqual([left.id, left.pos], ["player", P(0, -100)]);
});

test("the Boss's core out is the hunt won; the others play on for what they can get, and with nothing left to get it is over", () => {
  const { rules, events, move, run, hold, bossDies, light, deliver } = match();
  deliver(3);
  bossDies("player");
  move("player", 104, 3);
  hold("player", BOUNTY.bounty.pickupSeconds);
  light("player");
  run(BOUNTY.extraction.seconds);
  assert.equal(rules.outcome("alpha").result, "full");
  assert.equal(rules.state.over, null, "the hounds have had cores: they can still leave");
  light("h1", 300, 1);
  run(BOUNTY.extraction.seconds);
  assert.deepEqual(rules.state.over, { winner: "alpha", reason: "extract" });
  assert.equal(rules.outcome("hounds").result, "partial");
  assert.equal(events.at(-1).type, "match:over");
  const bare = match();
  for (const site of ["elite-N1", "elite-W1", "elite-E2"]) { bare.fell(site, "player"); bare.take("player", site); }
  bare.give("player");
  bare.bossDies("player");
  bare.move("player", 104, 3);
  bare.hold("player", BOUNTY.bounty.pickupSeconds);
  bare.light("player");
  bare.run(BOUNTY.extraction.seconds);
  assert.deepEqual(bare.rules.state.over, { winner: "alpha", reason: "extract" }, "nothing is left to earn a way out by");
});

test("a beacon that runs outlasts the match's clock; without one the clock is the end", () => {
  const { rules, run, fell, take, light } = match();
  fell("elite-N1", "player");
  take("player", "elite-N1");
  run(rules.timeLeft() - 10);
  light("player");
  run(12);
  assert.equal(rules.timeLeft(), 0);
  assert.equal(rules.state.over, null);
  run(BOUNTY.extraction.seconds - 12);
  assert.equal(rules.statusOf("player"), "gone");
  assert.deepEqual(rules.state.over, { winner: null, reason: "timeout" }, "and it is up for whoever is still there");
  assert.equal(rules.outcome("alpha").result, "partial");
  assert.equal(rules.outcome("hounds").result, "lost");
  const late = match();
  late.fell("elite-N1", "player");
  late.take("player", "elite-N1");
  late.run(late.rules.timeLeft() - 0.5);
  late.light("player");
  assert.equal(late.rules.state.over.reason, "timeout", "too late to start one");
});

test("a mirror fed by snapshots reads like the match itself", () => {
  const real = match();
  real.fell("elite-N1", "player");
  real.fell("elite-W1", "player");
  real.take("player", "elite-N1");
  real.wake("player", 1, 2);
  real.give("player");
  real.take("player", "elite-W1");
  real.light("player");
  real.run(4);
  const mirror = createBountyRules({ roster: real.roster, rng: () => 0.5, config: BOUNTY, mirror: true, sites: match().sites });
  mirror.restore(JSON.parse(JSON.stringify(real.rules.snapshot())));
  for (const team of ["alpha", "hounds"]) assert.deepEqual(JSON.parse(JSON.stringify(mirror.view(team))), JSON.parse(JSON.stringify(real.rules.view(team))));
  assert.deepEqual(mirror.state.drops, real.rules.state.drops);
  assert.equal(mirror.timeLeft(), real.rules.timeLeft());
  real.run(BOUNTY.extraction.seconds);
  mirror.restore(JSON.parse(JSON.stringify(real.rules.snapshot())));
  assert.equal(mirror.statusOf("player"), "gone");
  assert.deepEqual(mirror.outcome("alpha"), real.rules.outcome("alpha"));
});

test("nothing the rules announce is a message for the screen", () => {
  const { events, run, deliver, wake, bossDies } = match();
  wake("player", 1);
  deliver(3);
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
  assert.equal(rules.prompt("mate").label, PROMPT.help);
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
