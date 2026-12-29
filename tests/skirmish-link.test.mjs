// 3v3 对抗 over the link: three pages of one match wired back to back (as tests/match-link.test.mjs
// does for a bounty match), the skirmish rules on the host, mirrors on the guests. A seat the rules
// put back gets a new body on every page; what src/raid/raid.js does on `hunter:respawn` and
// `ladder:up` (respawn, ladderUp) is done here by `back` and in `heard`.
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
import { seatId } from "../src/net/sync.js";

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
const field = { id: "gallery", name: "场地", contains: () => true, points: [v(60), v(30), v(90)], spawns: ENDS, centre: v(60), fence: null };
const sites = { lair: { pos: v(60), label: "场地" }, elites: [], extractions: [], gates: [], shafts: [], arena: field };
const config = skirmishConfig({ arena: "gallery" });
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
  const setup = setupFor(me), replayed = [], state = { active: true, back: [] };
  let bots = null, rules = null, teams = null;
  const link = createMatchLink(context, { channel: net.client(me), me, setup, clock, hooks: {
    event(type, payload) { replayed.push({ type, ...payload }); heard(type, payload); },
    hurt() {}, replaced: () => { state.replaced = true; },
    active: () => state.active && context.player.alive,
  } });
  // What every page does when the rules put a seat back (src/raid/raid.js respawn).
  function back({ id, side }) {
    const end = ENDS[side];
    state.back.push(id);
    if (id === "player") {
      state.active = true;
      context.player.pos.copy(end.pos);
    } else if (bots.respawn(id, v(end.pos.x + 3 + state.back.length), end.yaw)) link.revived(id);
  }
  function heard(type, payload) {
    context.events.emit("bounty:event", { type, ...payload });
    if (type === "hunter:dead" && payload.id === "player") state.active = false; // watching: nothing to report
    if (type === "hunter:respawn") back(payload);
    if (type === "ladder:up") bots.arm(payload.team, payload.weapon, payload.gift);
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
const grenades = (body) => body.grenades.frag + body.grenades.flashbang;
const spot = (pos) => [pos.x, pos.y, pos.z].map((n) => +n.toFixed(2));
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("a skirmish deals alike on every page, everybody holds the first gun, and the guests mirror the host", async () => {
  const { h, g, k, run } = await table();
  assert.deepEqual(h.counts, { hunters: 5, garrison: 0 }, "two squads and nobody else");
  for (const guest of [g, k]) {
    assert.equal(guest.link.snapshot().hostDigest, h.link.status.digest);
    assert.equal(guest.link.snapshot().mismatch, false);
    assert.equal(guest.link.snapshot().table, 3, "the host drives the three bots");
  }
  assert.deepEqual(spot(h.body("hounds-1").pos), spot(g.context.player.pos));
  assert.deepEqual(spot(g.body("alpha-1").pos), spot(h.context.player.pos));
  for (const id of ["alpha-2", "alpha-3", "hounds-3"]) {
    assert.deepEqual(spot(g.body(id).pos), spot(h.body(id).pos), id);
    for (const one of [h, g, k]) assert.equal(one.body(id).weaponId, SKIRMISH.ladder[0], `${one.me}: ${id} holds the first gun, whatever its kit issues`);
  }
  // frozen everywhere, then live everywhere: the phase travels in the host's snapshots
  run(1);
  assert.deepEqual([h, g, k].map((one) => one.rules.phase), ["freeze", "freeze", "freeze"]);
  assert.ok([h, g, k].every((one) => one.rules.truce));
  run(SKIRMISH.freezeSeconds);
  assert.deepEqual([h, g, k].map((one) => one.rules.phase), ["live", "live", "live"]);
  assert.ok(g.replayed.some((event) => event.type === "ladder:live"), "the guests replay the host's announcement");
});

test("a kill steps the squad up on every page, and whoever died is put back on every page", async () => {
  const { h, g, k, run } = await table();
  run(SKIRMISH.freezeSeconds + 0.5);
  const carried = grenades(h.body("alpha-2"));
  // a bot of the hounds falls: alpha is on the second gun, everywhere
  const fallen = h.body("hounds-3");
  h.rules.lethal("hounds-3", { cause: "combat" });
  run(0.4);
  for (const one of [h, g, k]) {
    assert.equal(one.rules.levelOf("alpha"), 1, one.me);
    assert.equal(one.rules.weaponOf("alpha"), SKIRMISH.ladder[1]);
    assert.equal(one.rules.statusOf("hounds-3"), "dead");
    assert.equal(one.body("hounds-3").alive, false, `${one.me}: the body fell`);
    for (const id of ["alpha-2", "alpha-3"]) assert.equal(one.body(id).weaponId, SKIRMISH.ladder[1], `${one.me}: ${id} holds the next gun`);
    assert.equal(one.body("hounds-3").weaponId, SKIRMISH.ladder[0]);
  }
  assert.equal(grenades(h.body("alpha-2")), carried + 1, "the step came with a grenade for the bots the host thinks for");
  assert.equal(grenades(g.body("alpha-2")), carried, "a puppet carries nothing of its own");
  // put back: a new body on every page, the host's own, at the hounds' end
  run(SKIRMISH.respawnSeconds + 0.5);
  for (const one of [h, g, k]) {
    assert.deepEqual(one.state.back, ["hounds-3"], `${one.me} put hounds-3 back once`);
    assert.equal(one.rules.statusOf("hounds-3"), "up");
    assert.ok(one.body("hounds-3").alive);
    assert.equal(one.body("hounds-3").weaponId, SKIRMISH.ladder[0], "with its own squad's gun");
  }
  assert.notEqual(h.body("hounds-3"), fallen, "the wreck is nobody's");
  assert.equal(fallen.hunter, null);
  assert.equal(h.body("hounds-3").remote, null);
  assert.equal(g.body("hounds-3").remote.owner, "h");
  assert.equal(g.link.snapshot().table, 3);
  run(1);
  // (it is on the move again: a puppet shows its owner's body a moment ago)
  assert.ok(apart(g.body("hounds-3").pos, h.body("hounds-3").pos) < 1.5, `g's page follows the host's new body (${apart(g.body("hounds-3").pos, h.body("hounds-3").pos).toFixed(2)} m)`);
  assert.ok(h.body("hounds-3").pos.x > 100);

  // a human falls: their page stops reporting, and is not replaced for it; they come back their own
  h.rules.lethal("hounds-1", { cause: "combat" });
  run(0.4);
  assert.equal(g.state.active, false);
  for (const one of [h, k]) assert.equal(one.body("hounds-1").alive, false);
  assert.equal(h.rules.levelOf("alpha"), 2);
  run(SKIRMISH.respawnSeconds + 0.5);
  assert.deepEqual(g.state.back, ["hounds-3", "player"]);
  assert.equal(g.state.active, true);
  for (const one of [h, k]) {
    assert.ok(one.body("hounds-1").alive, `${one.me}: g's seat has a body again`);
    assert.equal(one.body("hounds-1").remote.owner, "g");
    assert.equal(one.body("hounds-1").remote.player, true);
  }
  run(1);
  assert.ok(apart(h.body("hounds-1").pos, g.context.player.pos) < 0.05);
  assert.ok(apart(k.body("hounds-1").pos, g.context.player.pos) < 0.05);
  assert.equal(g.state.replaced, undefined);
  assert.equal(h.link.anyoneLeft, true);
  for (const one of [h, g, k]) assert.equal(one.rules.weaponOf("alpha"), SKIRMISH.ladder[2]);
});

test("a seat the host's AI took over stays the AI's when it is put back, on every page", async () => {
  const { h, g, run, net } = await table();
  run(SKIRMISH.freezeSeconds + 0.5);
  // k leaves the room: the host plays hounds-2 from here on
  const room = { players: { h: {}, g: {} } };
  h.link.onRoom(room);
  net.pump();
  assert.equal(h.body("hounds-2").remote, null);
  assert.equal(g.body("hounds-2").remote.owner, "h");
  h.rules.lethal("hounds-2", { cause: "combat" });
  run(SKIRMISH.respawnSeconds + 0.5, [h, g]);
  assert.deepEqual(h.state.back, ["hounds-2"]);
  assert.deepEqual(g.state.back, ["hounds-2"]);
  assert.ok(h.body("hounds-2").alive && g.body("hounds-2").alive);
  assert.equal(h.body("hounds-2").remote, null, "still the host's bot after it was put back");
  assert.equal(g.body("hounds-2").remote.owner, "h", "and g's page knows it");
  assert.equal(g.body("hounds-2").remote.player, false);
  assert.equal(h.link.snapshot().table, 4);
  assert.equal(g.link.snapshot().table, 4);
  run(1, [h, g]);
  assert.ok(apart(g.body("hounds-2").pos, h.body("hounds-2").pos) < 0.5);
});
