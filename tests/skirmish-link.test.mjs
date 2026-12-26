// 3v3 对抗 over the link: three pages of one match wired back to back (as tests/match-link.test.mjs
// does for a bounty match), the skirmish rules on the host, mirrors on the guests. A new round is
// dealt by every page from the round's own seed; what src/raid/raid.js does on `round:start`
// (redeploy) is done here by `deal`.
import test from "node:test";
import assert from "node:assert/strict";
import { arena, v } from "./bounty-arena.mjs";
import { createRoster } from "../src/match/teams.js";
import { createSkirmishRules } from "../src/match/skirmish-rules.js";
import { SKIRMISH, skirmishConfig } from "../src/match/skirmish-config.js";
import { createHunterBots } from "../src/enemies/hunter-bots.js";
import { createThrowables } from "../src/weapons/throwables.js";
import { createRandom } from "../src/core/random.js";
import { createMatchLink } from "../src/net/match-link.js";
import { roundSeed, seatId } from "../src/net/sync.js";

function wire() {
  const clients = new Map(), queue = [], log = [];
  return {
    log,
    client(id) {
      const listeners = new Set();
      clients.set(id, listeners);
      return {
        send(data, to = null) { queue.push({ from: id, to, data: JSON.parse(JSON.stringify(data)) }); },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      };
    },
    pump() {
      while (queue.length) {
        const { from, to, data } = queue.shift();
        log.push({ from, to, type: data[1], data });
        for (const [id, listeners] of clients) if (id !== from && (!to || to === id)) for (const listener of [...listeners]) listener(from, data);
      }
    },
  };
}

// A flat field for an arena: two ends 120 m apart, nothing outside it to walk to.
const ENDS = [{ pos: v(0), yaw: 0 }, { pos: v(120), yaw: 0 }];
const field = { id: "bunker", name: "场地", contains: () => true, points: [v(60), v(30), v(90)], spawns: ENDS, centre: v(60), fence: null };
const sites = { lair: { pos: v(60), label: "场地" }, elites: [], extractions: [], gates: [], shafts: [], arena: field };
const config = skirmishConfig({ arena: "bunker", roundsToWin: 2 });
const lineup = [
  { id: "alpha", seats: [["human", "h"], ["bot", "sentinel"], ["bot", "vanguard"]] },
  { id: "hounds", seats: [["human", "g"], ["human", "k"], ["bot", "vulture"]] },
];
const setupFor = (me) => ({
  match: 5, host: "h", seed: 11, own: lineup.find((team) => team.seats.some(([, id]) => id === me)).id,
  teams: lineup.map((team) => ({ id: team.id, members: team.seats.map(([kind, id], seat) => kind === "human"
    ? { seat, kind, id, name: id.toUpperCase(), local: id === me, archetype: "sentinel" } : { seat, kind, id: null, name: id, local: false, archetype: id }) })),
});

async function page(me, net, clock) {
  const context = await arena([v(60), v(30), v(90)]);
  Object.assign(context.player, { yaw: 0, pitch: 0, health: 100, maxHealth: 100, crouching: false, sprinting: false, downed: false });
  context.time = { t: 0 };
  context.throwables = createThrowables(context);
  const setup = setupFor(me), replayed = [], state = { active: true, dealt: [] };
  let bots = null, rules = null, teams = null;
  const link = createMatchLink(context, { channel: net.client(me), me, setup, clock, hooks: {
    event(type, payload) { replayed.push({ type, ...payload }); heard(type, payload); },
    hurt() {}, replaced: () => { state.replaced = true; },
    active: () => state.active && context.player.alive,
  } });
  // What every page does when a round starts (src/raid/raid.js redeploy).
  function deal({ round, sides }) {
    for (const team of teams) {
      team.start = { ...ENDS[sides[team.id]], pos: ENDS[sides[team.id]].pos.clone() };
      team.spot = null;
    }
    bots.redeal(createRandom(roundSeed(setup.seed, round)));
    link.redeal();
    state.dealt.push(round);
    state.active = true;
    context.player.pos.copy(teams.find((team) => team.id === setup.own).spot);
  }
  function heard(type, payload) {
    context.events.emit("bounty:event", { type, ...payload });
    if (type === "round:start") deal(payload);
  }
  const roster = createRoster();
  roster.add({ id: "player", team: setup.own, kind: "player", name: "你", body: context.player });
  teams = setup.teams.map((team, index) => ({ id: team.id, start: { ...ENDS[index], pos: ENDS[index].pos.clone() },
    members: team.members.map((member, seat) => member.local ? { id: "player", slot: "player", name: "你" }
      : { id: seatId(team.id, seat), slot: member.archetype, name: member.name, human: member.kind === "human" ? member.id : null }) }));
  rules = createSkirmishRules({ roster, sites, config, mirror: !link.host, emit(type, payload) {
    link.announce(type, payload);
    heard(type, payload);
  } });
  context.raid = { roster };
  bots = createHunterBots(context);
  const counts = bots.begin({ teams, sites, rules, roster, config, rng: createRandom(setup.seed), net: link });
  const spot = teams.find((team) => team.id === setup.own).spot;
  context.player.pos.copy(spot);
  link.begin({ roster, rules, sites, spot, weapon: "m77" });
  function step(dt = 0.05) {
    context.time.t = rules.state.time;
    const intents = bots.update(dt);
    link.update(intents, false);
    rules.update(dt, intents);
    link.flush();
    context.enemies.update(dt);
    context.throwables.update(dt);
  }
  return { me, context, setup, link, roster, rules, bots, counts, teams, replayed, state, step, body: (id) => roster.get(id).body };
}

async function table() {
  const net = wire();
  let t = 100;
  const pages = {};
  for (const id of ["h", "g", "k"]) pages[id] = await page(id, net, () => t);
  const all = Object.values(pages);
  const run = (seconds, only = all) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) {
      t += 0.05;
      for (const one of only) one.step(0.05);
      net.pump();
    }
  };
  net.pump();
  return { ...pages, net, run, all };
}
// The host's rules take a squad out: a first shot downs whoever still has a mate standing, a
// second after the grace finishes them.
function wipe(host, ids, run, only) {
  for (let pass = 0; pass < 4 && host.rules.phase === "live"; pass++) {
    for (const id of ids) if (host.rules.statusOf(id) !== "dead" && host.rules.phase === "live") host.rules.lethal(id, { cause: "combat" });
    if (host.rules.phase === "live") run(config.downed.grace + 0.1, only);
  }
}
const spot = (pos) => [pos.x, pos.y, pos.z].map((n) => +n.toFixed(2));
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("a skirmish deals alike on every page, and the guests mirror the host's round", async () => {
  const { h, g, k, run } = await table();
  assert.deepEqual(h.counts, { hunters: 5, garrison: 0 }, "two squads and nobody else");
  for (const guest of [g, k]) {
    assert.equal(guest.link.snapshot().hostDigest, h.link.status.digest);
    assert.equal(guest.link.snapshot().mismatch, false);
    assert.equal(guest.link.snapshot().table, 3, "the host drives the three bots");
  }
  assert.deepEqual(spot(h.body("hounds-1").pos), spot(g.context.player.pos));
  assert.deepEqual(spot(g.body("alpha-1").pos), spot(h.context.player.pos));
  for (const id of ["alpha-2", "alpha-3", "hounds-3"]) assert.deepEqual(spot(g.body(id).pos), spot(h.body(id).pos), id);
  // frozen everywhere, then live everywhere: the phase travels in the host's snapshots
  run(1);
  assert.deepEqual([h, g, k].map((one) => one.rules.phase), ["freeze", "freeze", "freeze"]);
  assert.ok([h, g, k].every((one) => one.rules.truce));
  run(SKIRMISH.freezeSeconds);
  assert.deepEqual([h, g, k].map((one) => one.rules.phase), ["live", "live", "live"]);
  assert.ok(g.replayed.some((event) => event.type === "round:live"), "the guests replay the host's announcement");
});

test("a new round is dealt on every page: sides swapped, the same spots, the humans still their own", async () => {
  const { h, g, k, run, net } = await table();
  run(SKIRMISH.freezeSeconds + 0.5);
  const version = g.link.snapshot().table;
  // The hounds are wiped (the host's rules say so). Their two humans are out for the round and
  // report nothing for longer than the host waits before it plays a silent seat.
  g.state.active = k.state.active = false;
  wipe(h, ["hounds-1", "hounds-2", "hounds-3"], run);
  assert.equal(h.rules.phase, "result");
  assert.deepEqual(h.rules.state.score, { alpha: 1, hounds: 0 });
  run(SKIRMISH.resultSeconds - 0.5);
  assert.equal(h.body("hounds-1").remote.owner, "g", "dead for the round is not gone: the seat is still g's");
  run(1.5);
  // round 2 on every page
  for (const one of [h, g, k]) {
    assert.deepEqual(one.state.dealt, [2], `${one.me} dealt round 2 once`);
    assert.equal(one.rules.state.round.n, 2);
    assert.deepEqual(one.rules.state.score, { alpha: 1, hounds: 0 });
    for (const id of ["alpha-2", "alpha-3", "hounds-3"]) assert.ok(one.body(id).alive, `${one.me}: ${id} is back`);
    assert.equal(one.rules.statusOf(one === h ? "hounds-1" : "alpha-1"), "up");
  }
  assert.equal(version, 3);
  // the squads swapped ends: alpha now starts at the far one
  assert.ok(h.context.player.pos.x > 100 && g.context.player.pos.x < 20 && k.context.player.pos.x < 20);
  // each page's human stands where the other pages put that seat, and the bots where the host put them
  run(1);
  assert.ok(apart(g.body("alpha-1").pos, h.context.player.pos) < 0.05);
  assert.ok(apart(h.body("hounds-1").pos, g.context.player.pos) < 0.05);
  assert.ok(apart(h.body("hounds-2").pos, k.context.player.pos) < 0.05);
  for (const id of ["alpha-2", "alpha-3", "hounds-3"]) {
    assert.ok(apart(g.body(id).pos, h.body(id).pos) < 0.5, `${id} on g's page follows the host's`);
    assert.equal(g.body(id).remote.owner, "h");
    assert.equal(h.body(id).remote, null, "the host's own");
  }
  // nobody was replaced for having been silent while dead
  assert.equal(h.body("hounds-1").remote.player, true);
  assert.equal(h.body("hounds-2").remote.owner, "k");
  assert.equal(g.state.replaced, undefined);
  assert.equal(k.state.replaced, undefined);
  assert.equal(h.link.anyoneLeft, true);
  // the frozen bots have not moved off their spots, the round goes live for everybody
  run(SKIRMISH.freezeSeconds);
  assert.deepEqual([h, g, k].map((one) => one.rules.phase), ["live", "live", "live"]);
  void net;
});

test("a seat the host's AI took over stays the AI's in the next round, on every page", async () => {
  const { h, g, k, run, net } = await table();
  run(SKIRMISH.freezeSeconds + 0.5);
  // k leaves the room: the host plays hounds-2 from here on
  const room = { players: { h: {}, g: {} } };
  h.link.onRoom(room);
  net.pump();
  assert.equal(h.body("hounds-2").remote, null);
  assert.equal(g.body("hounds-2").remote.owner, "h");
  wipe(h, ["alpha-2", "alpha-3", "player"], run, [h, g]);
  assert.equal(h.rules.phase, "result");
  run(SKIRMISH.resultSeconds + 1, [h, g]);
  assert.deepEqual(h.state.dealt, [2]);
  assert.deepEqual(g.state.dealt, [2]);
  assert.equal(h.body("hounds-2").remote, null, "still the host's bot after the deal");
  assert.equal(g.body("hounds-2").remote.owner, "h", "and g's page knows it");
  assert.equal(g.body("hounds-2").remote.player, false);
  assert.equal(h.link.snapshot().table, 4);
  assert.equal(g.link.snapshot().table, 4);
  run(1, [h, g]);
  assert.ok(apart(g.body("hounds-2").pos, h.body("hounds-2").pos) < 0.5);
});
