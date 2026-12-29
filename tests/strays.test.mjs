// The small squads that hang in rooms no Mini-Boss is in (BOUNTY.strays): there from the start, and
// another somewhere else some time after one has fallen, never next to anybody nor in their sight.
import test from "node:test";
import assert from "node:assert/strict";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster, GARRISON } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";
import { inSight } from "../src/raid/spawning.js";
import { createRandom } from "../src/core/random.js";
import { campus, campusSetup, startMatch } from "./bounty-arena.mjs";

const P = (x = 0, z = 0) => ({ x, y: 0, z });
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const { clear, apart, clearOfElites, clearOfStart, again, squads, opening } = BOUNTY.strays;

function match({ rooms, start = [{ index: 0, squad: 0 }], watched = () => false, seed = 1 }) {
  const roster = createRoster(), events = [];
  for (const [id, team, x] of [["player", "alpha", 0], ["mate", "alpha", 2], ["h1", "hounds", 400], ["h2", "hounds", 402]])
    roster.add({ id, team, kind: id === "player" ? "player" : "bot", name: id, body: { pos: P(x) } });
  const sites = {
    lair: { pos: P(100), label: "", spots: [P(100), P(160)] }, late: null, gates: [], echoes: [],
    elites: [{ id: "elite-1", zone: "N1", label: "", title: "matin", pos: P(200, 200) }],
    extractions: [{ id: "exit-alpha", team: "alpha", pos: P(0, -100) }, { id: "exit-hounds", team: "hounds", pos: P(300) }],
    strays: { spots: rooms.map((pos) => ({ pos })), opening: start },
  };
  const deploy = ({ id, squad }) => squads[squad].forEach((_, i) => roster.add({ id: `${id}-${i}`, team: GARRISON, kind: GARRISON, body: { alive: true, pos: P() } }));
  const rules = createBountyRules({ roster, sites, rng: createRandom(seed), watched, config: { ...BOUNTY, strays: { ...BOUNTY.strays, opening: 1 } }, emit(type, payload) {
    events.push({ type, ...payload });
    if (type === "strays:arrived") deploy(rules.state.strays.at(-1));
  } });
  rules.state.strays.forEach(deploy);
  return { rules, roster, sites, events, run: (seconds) => { for (let t = 0; t < seconds; t += 0.5) rules.update(0.5); },
    fell: (id, from = 0) => { for (const entry of roster.list) if (entry.id.startsWith(id + "-") && Number(entry.id.split("-")[2]) >= from) entry.body.alive = false; } };
}

test("after a squad has fallen another turns up in a room none has been in: far from both squads, off the Mini-Bosses and out of sight", () => {
  const rooms = [P(120, 120), P(30, 20), P(200, 215), P(380, 30), P(150, -150), P(-90, 40)], turnedUp = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const { rules, run, fell, events } = match({ rooms, seed, watched: (pos) => pos.x === 150 });
    run(again[1] + 5);
    assert.equal(rules.state.strays.length, 1, "nobody comes while one of the first is standing");
    fell("stray-1", 1);
    run(again[1] + 5);
    assert.equal(rules.state.strays.length, 1);
    fell("stray-1");
    run(again[0] - 2);
    assert.equal(rules.state.strays.length, 1, "it takes a while");
    run(again[1] - again[0] + 5);
    assert.deepEqual(events.filter(({ type }) => type === "strays:arrived").map(({ squad }) => squad), ["stray-2"]);
    turnedUp.add(rules.state.strays[1].index);
    fell("stray-2");
    run(again[1] + 60);
    assert.equal(rules.state.strays.length, 2, "nowhere left that will do: none comes");
    assert.ok(rules.state.strays.every((squad) => squad.gone));
  }
  assert.deepEqual([...turnedUp], [5], "by the player, by a bot, by the Mini-Boss, in plain sight or a second time: never");
});

test("a squad that found no room comes as soon as there is one; none comes once the Boss is dead", () => {
  const rooms = [P(120, 120), P(30, 20)];
  const { rules, roster, run, fell } = match({ rooms });
  fell("stray-1");
  run(again[1] + 30);
  assert.equal(rules.state.strays.length, 1);
  roster.get("player").body.pos.x = roster.get("mate").body.pos.x = -60;
  run(3);
  assert.equal(rules.state.strays.length, 2);
  assert.ok(flat(rules.state.strays[1].pos, roster.get("player").body.pos) >= clear);

  const done = match({ rooms: [P(120, 120), P(-90, 40)] });
  done.fell("stray-1");
  done.rules.state.boss.alive = false;
  done.run(again[1] + 30);
  assert.equal(done.rules.state.strays.length, 1);
});

test("a squad the deal had no room for comes a little later, by the same rules", () => {
  const { rules, run } = match({ rooms: [P(30, 20), P(-90, 40)], start: [] });
  run(again[0] - 2);
  assert.equal(rules.state.strays.length, 0);
  run(6);
  assert.deepEqual(rules.state.strays.map((squad) => squad.index), [1]);
});

test("a mirror knows of the same squads, and which of them are gone", () => {
  const rooms = [P(120, 120), P(-90, 40)];
  const real = match({ rooms });
  real.fell("stray-1");
  real.run(again[1] + 5);
  const mirror = createBountyRules({ roster: real.roster, sites: real.sites, mirror: true });
  mirror.restore(JSON.parse(JSON.stringify(real.rules.snapshot())));
  assert.deepEqual(mirror.state.strays, real.rules.state.strays);
  assert.deepEqual(mirror.state.strays.map((squad) => squad.gone), [true, false]);
});

test("on the map: the lowest grades hanging without a leader, off both insertions and every Mini-Boss, and the next one nowhere near anybody", async () => {
  const context = await campus(22), setup = campusSetup(context);
  const { sites } = setup, starts = setup.teams.map((team) => team.start.pos);
  const sim = startMatch(context, setup), { rules, roster } = sim;
  assert.equal(rules.state.strays.length, opening);
  const bodiesOf = (squad) => roster.list.filter((entry) => entry.id.startsWith(squad.id + "-")).map((entry) => entry.body);
  for (const [n, squad] of rules.state.strays.entries()) {
    const bodies = bodiesOf(squad);
    assert.deepEqual(bodies.map((body) => body.archetype), squads[squad.squad], squad.id);
    for (const body of bodies) assert.ok(body.hang?.asleep && !body.squadRole && !body.title && !body.shield, squad.id);
    for (const start of starts) assert.ok(flat(start, squad.pos) >= clearOfStart, squad.id);
    for (const elite of sites.elites) assert.ok(flat(elite.pos, squad.pos) >= clearOfElites, squad.id);
    for (const other of rules.state.strays.slice(n + 1)) assert.ok(flat(other.pos, squad.pos) >= apart, squad.id);
  }
  const [first] = rules.state.strays;
  for (const body of bodiesOf(first)) body.die("player", null);
  const hunters = () => roster.hunters.map((entry) => entry.body);
  let arrived = null;
  for (let t = 0; t < again[1] + 40 && !arrived; t += 0.5) {
    rules.update(0.5);
    arrived = rules.state.strays[opening] || null;
  }
  assert.ok(arrived && bodiesOf(arrived).length === squads[arrived.squad].length, "it is on the ground, not only in the rules");
  for (const body of hunters()) assert.ok(flat(body.pos, arrived.pos) >= clear);
  assert.equal(inSight(context.physics, hunters(), arrived.pos), false);
});

test("the last Mini-Boss may come to a room strays have, and then nobody hangs in anybody", async () => {
  const context = await campus(22), setup = campusSetup(context), { late, strays } = setup.sites;
  const shared = late.spots.filter((site) => strays.spots.some(({ pos }) => pos.equals(site.pos))).slice(0, 3);
  strays.opening = shared.map((site) => ({ index: strays.spots.findIndex(({ pos }) => pos.equals(site.pos)), squad: 1 }));
  assert.ok(shared.length > 2);
  const { rules, roster } = startMatch(context, setup);
  for (const [n, site] of shared.entries()) {
    // (as the rules do it, once in each of the rooms)
    rules.state.elites.push({ ...site, id: `elite-${5 + n}`, alive: true });
    context.events.emit("bounty:event", { type: "elite:arrived" });
    const squad = [0, 1, 2].map((i) => roster.get(`elite-${5 + n}-${i}`)?.body);
    const there = roster.list.filter((entry) => entry.id.startsWith("stray-") && entry.body.alive).map((entry) => entry.body);
    for (const body of squad) {
      assert.ok(body && flat(body.pos, site.pos) < 16);
      for (const other of there) assert.ok(flat(body.pos, other.pos) > 1.6 || Math.abs(body.pos.y - other.pos.y) > 2, `${site.label}: ${flat(body.pos, other.pos)}`);
    }
  }
});
