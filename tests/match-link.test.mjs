// Two pages of one networked match, wired back to back in Node: the real enemy pool, bots, rules
// and link (src/net/match-link.js) on each side, a queue standing in for the relay's channel.
import test from "node:test";
import assert from "node:assert/strict";
import { arena, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";
import { createHunterBots } from "../src/enemies/hunter-bots.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { weaponShotProfile } from "../src/weapons/damage.js";
import { createThrowables } from "../src/weapons/throwables.js";
import { createRandom } from "../src/core/random.js";
import { createMatchLink } from "../src/net/match-link.js";
import { seatId } from "../src/net/sync.js";
import { createLootLedger } from "../src/raid/loot-ledger.js";

// What the relay's channel does: to everybody else, or to one player, as JSON, in order.
function wire() {
  const clients = new Map(), queue = [];
  const log = [];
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

const sites = { lair: { pos: v(160), zone: "UG", label: "巢穴" },
  elites: [{ id: "elite-N1", zone: "N1", pos: v(-120), perk: "swift", key: true, label: "据点" }],
  gates: [{ id: "UG01", pos: v(100), label: "闸门" }],
  extractions: ["alpha", "hounds"].map((team, i) => ({ id: "exit-" + team, team, pos: v(100 + i * 20), label: "撤离" })) };
// The garrison is awake from the start, except where a test hangs it up.
const awake = { ...BOUNTY, protectSeconds: 0, hanging: null, garrison: { ...BOUNTY.garrison, bossSquad: [], eliteSquad: [], patrols: 2 } };
// The room at launch: "h" opened it and sits in alpha, "g" and "k" walked in and sit in hounds.
const lineup = [
  { id: "alpha", start: 0, seats: [["human", "h"], ["bot", "sentinel"], ["bot", "vanguard"]] },
  { id: "hounds", start: 120, seats: [["human", "g"], ["human", "k"], ["bot", "vulture"]] },
];
const setupFor = (me) => ({
  match: 3, host: "h", seed: 7, own: lineup.find((team) => team.seats.some(([, id]) => id === me)).id,
  teams: lineup.map((team) => ({ id: team.id, members: team.seats.map(([kind, id], seat) => kind === "human"
    ? { seat, kind, id, name: id.toUpperCase(), local: id === me, archetype: "sentinel" } : { seat, kind, id: null, name: id, local: false, archetype: id }) })),
});

// One page, set up the way src/raid/raid.js sets a networked match up.
async function page(me, net, clock, config, sites) {
  const context = await arena([v(70), v(-100), v(240)]);
  Object.assign(context.player, { yaw: 0, pitch: 0, health: 100, maxHealth: 100, crouching: false, sprinting: false, downed: false });
  context.time = { t: 0 };
  context.throwables = createThrowables(context);
  const setup = setupFor(me), hurts = [], replayed = [];
  const state = { active: true };
  let boxes = null, bots = null;
  const link = createMatchLink(context, { channel: net.client(me), me, setup, clock, hooks: {
    event(type, payload) { replayed.push({ type, ...payload }); context.events.emit("bounty:event", { type, ...payload }); },
    hurt: (...args) => hurts.push(args),
    replaced: () => { state.replaced = true; },
    loot: () => boxes,
    muster: () => bots.muster(),
    active: () => state.active && context.player.alive,
  } });
  const roster = createRoster();
  roster.add({ id: "player", team: setup.own, kind: "player", name: "你", body: context.player });
  const teams = setup.teams.map((team) => ({ id: team.id, start: { pos: v(lineup.find((entry) => entry.id === team.id).start), yaw: 0 },
    members: team.members.map((member, index) => member.local ? { id: "player", slot: "player", name: "你" }
      : { id: seatId(team.id, index), slot: member.archetype, name: member.name, human: member.kind === "human" ? member.id : null }) }));
  const events = [];
  const rules = createBountyRules({ roster, sites, config, mirror: !link.host, opensBoxes: (id) => id === "player" || Boolean(roster.get(id)?.human), emit(type, payload) {
    events.push({ type, ...payload });
    link.announce(type, payload);
    context.events.emit("bounty:event", { type, ...payload });
  } });
  context.raid = { roster };
  boxes = createLootLedger({ authority: link.host, ask: (...request) => link.askBox(...request), tell: (records, to) => link.tellBoxes(records, to) });
  bots = createHunterBots(context);
  const counts = bots.begin({ teams, sites, rules, roster, config, rng: createRandom(setup.seed), net: link });
  const spot = teams.find((team) => team.id === setup.own).spot;
  context.player.pos.copy(spot);
  link.begin({ roster, rules, sites, spot, weapon: "m77" });
  function step(dt = 0.05, wants = false) {
    context.time.t = rules.state.time;
    const intents = bots.update(dt);
    link.update(intents, wants);
    rules.update(dt, intents);
    link.flush();
    context.enemies.update(dt);
    context.throwables.update(dt);
    return intents;
  }
  return { me, context, setup, link, roster, rules, boxes, bots, counts, teams, events, hurts, replayed, state, step, body: (id) => roster.get(id).body };
}

// Three pages and a clock they share (each page's own in life; one will do here).
async function table(config = awake, places = sites) {
  const net = wire();
  let t = 100;
  const clock = () => t;
  const pages = {};
  for (const id of ["h", "g", "k"]) pages[id] = await page(id, net, clock, config, places);
  const all = Object.values(pages);
  // Everybody's frame, then the relay, for `seconds` of the match. holding: who keeps F down.
  const run = (seconds, only = all, holding = []) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) {
      t += 0.05;
      for (const one of only) one.step(0.05, holding.includes(one.me));
      net.pump();
    }
  };
  net.pump();
  return { ...pages, net, run, all, tick: (seconds) => { t += seconds; } };
}
const spot = (pos) => [pos.x, pos.y, pos.z].map((n) => +n.toFixed(2));
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test("a time core out of a box goes to the guest the host heard first, and every page hears who has it", async () => {
  const { h, g, k, run } = await table();
  run(0.5);
  const at = g.context.player.pos.clone();
  k.context.player.pos.copy(at).x += 1;
  h.rules.eliteKilled({ site: "elite-N1", by: null, pos: at });
  run(0.6);
  const core = (page) => page.rules.state.cores[0];
  assert.deepEqual([h, g, k].map((page) => core(page).state), ["ground", "ground", "ground"]);
  run(1.5, undefined, ["g"]);
  assert.equal(core(h).state, "ground", "holding F does nothing to it");
  assert.equal(g.rules.takeCore("player", "core-elite-N1"), false, "a mirror decides nothing");
  g.link.takeCore("core-elite-N1");
  k.link.takeCore("core-elite-N1");
  run(0.6);
  assert.deepEqual([core(h).carrier, core(g).carrier, core(k).carrier], ["hounds-1", "player", "hounds-1"]);
  assert.deepEqual(g.replayed.filter((event) => event.type === "core:picked").map((event) => event.by), ["player"]);
});

test("a guest starts its squad's beacon: what comes down hangs over the same ground everywhere, and whoever is taken along is gone from every page", async () => {
  const { h, g, k, run } = await table({ ...awake, garrison: { ...awake.garrison, patrols: 1 }, hanging: BOUNTY.hanging });
  run(0.5);
  const at = v(120, 0, 0); // the hounds' own point
  h.rules.eliteKilled({ site: "elite-N1", by: null, pos: g.context.player.pos.clone() });
  run(0.4);
  g.link.takeCore("core-elite-N1");
  run(0.4);
  assert.equal(g.rules.earned("hounds"), true);
  g.context.player.pos.copy(at);
  k.context.player.pos.set(300, 0, 200);
  run(BOUNTY.extraction.operateSeconds + 0.6, undefined, ["g"]);
  for (const page of [h, g, k]) assert.equal(page.rules.state.beacons.has("hounds"), true, page.me);
  const drop = (page) => page.roster.members("garrison").map((entry) => entry.id).filter((id) => id.startsWith("drop-1"));
  for (const page of [h, g, k]) {
    assert.deepEqual(drop(page), ["drop-1-0", "drop-1-1", "drop-1-2"], page.me);
    assert.equal(page.link.snapshot().mismatch, false, page.me);
    if (page !== h) assert.equal(page.body("drop-1-0").remote.owner, "h");
  }
  for (const id of drop(h)) h.body(id).damage(99999, h.body(id).pos, null, "body");
  h.rules.state.beacons.get("hounds").left = 1;
  run(2);
  assert.deepEqual([h.rules.statusOf("hounds-1"), g.rules.statusOf("player"), k.rules.statusOf("hounds-1")], ["gone", "gone", "gone"]);
  const bodies = [h.body("hounds-1"), k.body("hounds-1")];
  for (const body of bodies) assert.deepEqual([body.active, body.alive, Boolean(body.leaving)], [true, false, true], "on its way up, out of everybody's reach");
  run(BOUNTY.extraction.lift.seconds);
  for (const body of bodies) assert.deepEqual([body.active, body.leaving, body.hover], [false, null, 0]);
  assert.equal(k.rules.statusOf("player"), "up", "the other human of the squad was elsewhere");
  assert.deepEqual(k.rules.outcome("hounds"), h.rules.outcome("hounds"));
});

test("a time core put down by a guest lies there for everybody", async () => {
  const { h, g, k, run } = await table();
  run(0.3);
  h.rules.eliteKilled({ site: "elite-N1", by: null, pos: g.context.player.pos.clone() });
  run(0.4);
  g.link.takeCore("core-elite-N1");
  run(0.4);
  assert.equal(g.rules.coresOf("player").length, 1);
  g.link.leaveCore("core-elite-N1");
  run(0.4);
  assert.deepEqual([h, g, k].map((page) => page.rules.state.cores[0].state), ["ground", "ground", "ground"]);
});

test("a box is one box for everybody: whose hands are in it, what is left of it, and what somebody puts down", async () => {
  const { h, g, k, run } = await table();
  run(0.2);
  assert.equal(g.boxes.claim("crate:4"), null, "a guest asks");
  assert.equal(k.boxes.claim("crate:4"), null);
  run(0.2);
  assert.deepEqual([g.boxes.claim("crate:4"), k.boxes.claim("crate:4"), h.boxes.claim("crate:4")], [true, false, false], "first come");
  g.boxes.release("crate:4", [{ id: "bandage", qty: 1 }]); // and the rest is in its pack
  run(0.2);
  for (const page of [h, g, k]) assert.deepEqual(page.boxes.peek("crate:4").items, [{ id: "bandage", qty: 1 }], page.me);
  assert.equal(k.boxes.claim("crate:4"), null);
  run(0.2);
  assert.equal(k.boxes.holds("crate:4"), true, "free again");
  k.boxes.put([{ key: "loose:k:1", items: [{ id: "medkit", qty: 1 }], place: { x: 1, y: 0, z: 2, yaw: 0 } }]);
  run(0.2);
  assert.equal(h.boxes.claim("loose:k:1"), true, "one page drops it, another picks it up");
  h.boxes.release("loose:k:1", []);
  run(0.2);
  for (const page of [h, g, k]) assert.equal(page.boxes.peek("loose:k:1"), null, page.me);
});

test("the squad that turns up in the middle of a match stands in the same place on every page and is the host's to move", async () => {
  const spots = [v(-400, 0, 300), v(-300, 0, -400), v(500, 0, 380)].map((pos) => ({ id: "elite-2", zone: "S1", label: "据点", title: "tide", pos }));
  const places = { ...sites, late: { id: "elite-2", title: "tide", spots } };
  const { h, g, k, run, net } = await table({ ...awake, garrison: { ...awake.garrison, eliteSquad: ["elite", "rifleman"], patrols: 1 }, hanging: BOUNTY.hanging }, places);
  const late = (page) => page.roster.members("garrison").map((entry) => entry.id).filter((id) => id.startsWith("elite-2"));
  run(0.5);
  assert.deepEqual([h, g, k].map((page) => late(page).length), [0, 0, 0]);
  h.rules.state.injected = 1;
  h.rules.eliteKilled({ site: "elite-N1", by: "alpha-2", pos: v(5) });
  Object.assign(h.rules.state.cores[0], { state: "carried", carrier: "alpha-2", team: "alpha" });
  h.rules.state.echoes.push({ id: "echo-1", pos: h.body("alpha-2").pos.clone() });
  for (let i = 0; i < 75; i++) h.rules.update(0.1, { "alpha-2": { interact: true } });
  net.pump();
  run(1);
  assert.equal(h.rules.state.injected, 2);
  for (const page of [h, g, k]) {
    assert.deepEqual(late(page), ["elite-2-0", "elite-2-1"], page.me);
    assert.equal(page.link.snapshot().mismatch, false, page.me);
    for (const id of late(page)) {
      assert.deepEqual(spot(page.body(id).pos), spot(h.body(id).pos), `${page.me} ${id}`);
      assert.ok(page.body(id).hang?.asleep, "hanging, like all of them");
    }
    if (page !== h) assert.equal(page.body("elite-2-0").remote.owner, "h");
  }
  const target = k.body("elite-2-0");
  target.damage(5, target.pos.clone(), null, "body");
  run(2.5);
  for (const page of [h, g, k]) assert.ok(!page.body("elite-2-0").hang?.asleep, `${page.me}: a guest's hit wakes it everywhere`);
});

test("every page deals the same match from the room's seed, whichever seat is its own", async () => {
  const { h, g, k } = await table();
  assert.equal(h.link.host, true);
  assert.deepEqual([g.link.host, k.link.host], [false, false]);
  assert.deepEqual([h.link.seat, g.link.seat, k.link.seat], ["alpha-1", "hounds-1", "hounds-2"]);
  // The guests heard the host's hello and found nothing different.
  for (const guest of [g, k]) {
    const status = guest.link.snapshot();
    assert.equal(status.hostDigest, h.link.status.digest);
    assert.equal(status.mismatch, false);
    assert.equal(status.table, 5, "the host drives three bots and two patrols");
  }
  // Each page's human stands where the other pages put that seat's body.
  assert.deepEqual(spot(g.body("alpha-1").pos), spot(h.context.player.pos));
  assert.deepEqual(spot(h.body("hounds-1").pos), spot(g.context.player.pos));
  assert.deepEqual(spot(k.body("hounds-1").pos), spot(g.context.player.pos));
  assert.deepEqual(spot(h.body("hounds-2").pos), spot(k.context.player.pos));
  for (const id of ["alpha-2", "alpha-3", "hounds-3", "patrol-0", "patrol-1"]) {
    assert.deepEqual(spot(g.body(id).pos), spot(h.body(id).pos), id);
    assert.deepEqual(spot(k.body(id).pos), spot(h.body(id).pos), id);
  }
  // Who moves what: on the host only the humans' bodies are puppets; on a guest every body is.
  assert.equal(h.body("alpha-2").remote, null);
  assert.equal(h.body("hounds-1").remote.player, true);
  assert.equal(h.body("hounds-1").remote.owner, "g");
  assert.equal(g.body("alpha-2").remote.owner, "h");
  assert.equal(g.body("alpha-2").remote.player, false);
  assert.equal(g.body("alpha-1").remote.player, true);
  assert.equal(g.body("hounds-2").remote.owner, "k");
});

test("a player moves on their own page and the others draw them a moment later", async () => {
  const { h, g, k, run, tick } = await table();
  const me = g.context.player;
  const from = me.pos.clone();
  // The guest walks 3 m in a second, crouched, turning as they go.
  for (let i = 0; i < 20; i++) {
    me.pos.x += 0.15;
    me.yaw += 0.02;
    me.crouching = true;
    run(0.05);
  }
  for (const other of [h, k]) {
    const body = other.body("hounds-1");
    const lag = apart(body.pos, me.pos);
    assert.ok(lag > 0.05 && lag < 0.6, `drawn ${lag.toFixed(2)} m behind`);
    assert.ok(apart(body.pos, from) > 2.3);
    assert.equal(body.crouching, true);
  }
  // Standing still, the picture catches up exactly.
  run(0.5);
  for (const other of [h, k]) {
    assert.ok(apart(other.body("hounds-1").pos, me.pos) < 0.011);
    assert.ok(Math.abs(Math.sin(other.body("hounds-1").yaw - (me.yaw + Math.PI))) < 0.01, "facing the way the player looks");
  }
  // Their reports stop (the tab froze): they stay where they were last seen, nobody guesses.
  g.state.active = false;
  tick(3);
  run(0.2, [h, k]);
  assert.ok(apart(h.body("hounds-1").pos, me.pos) < 0.011);
});

test("only the host thinks for the bots and the garrison; the guests are shown where they went", async () => {
  const { h, g, k, run } = await table();
  const start = Object.fromEntries(["alpha-2", "alpha-3", "hounds-3", "patrol-0", "patrol-1"].map((id) => [id, h.body(id).pos.clone()]));
  // The host's human walks off; its two bots follow on the host's page.
  for (let i = 0; i < 80; i++) {
    h.context.player.pos.x -= 0.2;
    h.context.player.eye.copy(h.context.player.pos).y += 1.68;
    run(0.05);
  }
  assert.ok(apart(h.body("alpha-2").pos, start["alpha-2"]) > 5, "the companion followed");
  // Long enough for a companion that set off as the human stopped to arrive: a guest shows a
  // walking bot a snapshot behind (about 0.6 m at a run), a standing one where it stands.
  run(1.6);
  for (const guest of [g, k]) {
    assert.deepEqual(guest.bots.update(0.05), {}, "a guest's bots want nothing");
    for (const id of Object.keys(start)) {
      assert.ok(apart(guest.body(id).pos, h.body(id).pos) < 0.35, `${id} is ${apart(guest.body(id).pos, h.body(id).pos).toFixed(2)} m off on ${guest.me}`);
      assert.equal(guest.body(id).hunt.target, null);
    }
    assert.ok(apart(guest.body("alpha-1").pos, h.context.player.pos) < 0.011);
  }
});

test("a hit on somebody else's body is settled by its owner, and the kill comes back to the shooter", async () => {
  const { h, g, k, net, run } = await table();
  run(0.2);
  const target = g.body("patrol-0");
  // On the guest's page the shot lands (the hit shows at once) but decides nothing.
  assert.equal(target.damage(40, target.pos.clone(), null, "body"), false);
  assert.equal(target.alive, true);
  assert.equal(target.hp, target.maxHp);
  run(0.1);
  assert.ok(h.body("patrol-0").hp < h.body("patrol-0").maxHp, "the host took it off the unit's health");
  assert.equal(h.body("patrol-0").alive, true);
  run(0.3);
  assert.equal(Math.ceil(h.body("patrol-0").hp), g.body("patrol-0").hp, "and told everyone what is left");
  // The killing shot: the host's unit dies, every page sees it, only the shooter counts it.
  g.body("patrol-0").damage(5000, target.pos.clone(), null, "weak");
  run(0.1);
  for (const one of [h, g, k]) assert.equal(one.body("patrol-0").alive, false, one.me);
  assert.deepEqual([h, g, k].map((one) => one.context.combat.stats.kills), [0, 1, 0]);
  assert.ok(net.log.some((entry) => entry.type === "h" && entry.to === "h"), "the hit went to the host alone");
  assert.ok(net.log.some((entry) => entry.type === "k" && entry.to === null));
});

test("a shot at another human goes to that human's page; whether they go down is the host's call", async () => {
  const { h, g, k, net, run } = await table();
  run(0.2);
  // The host's own player shoots the guest's hunter.
  h.body("hounds-1").damage(30, h.body("hounds-1").pos.clone(), null, "body");
  run(0.05);
  assert.equal(g.hurts.length, 1);
  assert.deepEqual(g.hurts[0].slice(0, 2), [30, "alpha-1"], "the guest is told how much and by whom, in its own names");
  assert.equal(k.hurts.length, 0);
  // One of the host's bots does the same: its bullet is the host's to report.
  h.body("hounds-2").damage(12, h.body("hounds-2").pos.clone(), null, "body", h.body("alpha-2"));
  run(0.05);
  assert.deepEqual(k.hurts[0].slice(0, 2), [12, "alpha-2"]);
  // A guest does not report what the host's units do on its own screen.
  const before = net.log.length;
  g.body("hounds-2").damage(12, g.body("hounds-2").pos.clone(), null, "body", g.body("alpha-2"));
  run(0.05);
  assert.equal(net.log.slice(before).filter((entry) => entry.type === "h").length, 0);
  // The guest's health runs out: it asks, the host's rules answer for every page.
  g.link.lethal("alpha-1");
  run(0.1);
  assert.equal(h.rules.statusOf("hounds-1"), "downed");
  assert.equal(h.body("hounds-1").downed, true);
  assert.deepEqual(g.replayed.filter((event) => event.type === "hunter:downed").map((event) => event.id), ["player"]);
  assert.equal(g.rules.statusOf("player"), "downed", "the mirror was brought up to date before the event was replayed");
  assert.equal(k.body("hounds-1").downed, true);
  assert.deepEqual(k.replayed.filter((event) => event.type === "hunter:downed").map((event) => event.id), ["hounds-1"]);
  // Finished off after the grace period: the death carries the killer's seat, so only they count it.
  run(BOUNTY.downed.grace + 0.2);
  g.link.lethal("alpha-1");
  run(0.1);
  assert.equal(h.rules.statusOf("hounds-1"), "dead");
  assert.equal(h.events.at(-1).cause, "player");
  assert.equal(g.replayed.find((event) => event.type === "hunter:dead").cause, "alpha-1");
  for (const one of [h, k]) assert.equal(one.body("hounds-1").alive, false);
  assert.deepEqual([h, g, k].map((one) => one.context.combat.stats.kills), [1, 0, 0]);
});

test("a human holding F somewhere else revives through the host's rules", async () => {
  const { h, g, k, run } = await table();
  run(0.2);
  // k goes down; g walks over and holds the key on their own page.
  k.link.lethal(null);
  run(0.1);
  assert.equal(h.rules.statusOf("hounds-2"), "downed");
  g.context.player.pos.copy(k.context.player.pos).x += 0.8;
  run(0.3);
  assert.equal(g.rules.prompt("player").kind, "revive", "the mirror offers what the host would");
  run(BOUNTY.downed.reviveSeconds - 1, undefined, ["g"]);
  assert.equal(h.rules.statusOf("hounds-2"), "downed");
  assert.ok(g.rules.prompt("player").progress > 0.3, "and shows the hold filling as the host counts it");
  run(1.5, undefined, ["g"]);
  assert.equal(h.rules.statusOf("hounds-2"), "up");
  assert.deepEqual(k.replayed.filter((event) => event.type === "hunter:revived").map((event) => [event.id, event.by]), [["player", "hounds-1"]]);
  assert.equal(g.rules.statusOf("hounds-2"), "up");
});

test("a grenade is thrown on one page and flies on all of them", async () => {
  const { h, g, k, run } = await table();
  run(0.2);
  const from = g.context.player.pos.clone().add(v(0, 1.5, 0));
  assert.equal(g.context.throwables.toss({ kind: "frag", from, dir: v(1, 0.2, 0).normalize(), by: "player" }), true);
  run(0.05);
  assert.deepEqual([h, g, k].map((one) => one.context.throwables.live), [1, 1, 1], "one each: a page does not echo what it was told");
  // A bot's grenade is the host's to tell.
  h.context.throwables.toss({ kind: "flashbang", from, target: v(60), by: "alpha-2" });
  run(0.05);
  assert.deepEqual([h, g, k].map((one) => one.context.throwables.live), [2, 2, 2]);
});

test("the ring of a grenade is heard on every other page from where its thrower stands, and not told again", async () => {
  const { h, g, k, run } = await table();
  run(0.3);
  const heard = [];
  for (const page of [h, g, k]) page.context.events.on("throwable:pin", (e) => heard.push([page.me, e.by, e.pos && apart(e.pos, page.body(e.by).pos)]));
  g.context.events.emit("throwable:pin", { kind: "frag", by: "player", pos: null });
  run(0.1);
  assert.deepEqual(heard.map(([me]) => me), ["g", "h", "k"]);
  for (const [, by, off] of heard.slice(1)) {
    assert.equal(by, "hounds-1");
    assert.ok(off < 1.5);
  }
  h.context.events.emit("throwable:pin", { kind: "flashbang", by: "alpha-2", pos: v() }); // a bot of the host's
  run(0.1);
  assert.deepEqual(heard.slice(3).map(([me, by]) => [me, by]), [["h", "alpha-2"], ["g", "alpha-2"], ["k", "alpha-2"]]);
});

test("a human who leaves the room is played by the host's AI from where they stood", async () => {
  const { h, g, k, net, run } = await table();
  k.context.player.pos.x += 4;
  run(0.5);
  const body = h.body("hounds-2");
  body.weaponId = "m77"; // picked up in the field before disconnecting
  const stood = body.pos.clone();
  assert.equal(h.link.snapshot().table, 5);
  // The relay says k is gone. On a guest that is nothing to act on; on the host the seat changes hands.
  const room = { players: { h: {}, g: {} } };
  assert.equal(g.link.onRoom(room), null);
  assert.equal(h.link.onRoom(room), null);
  assert.equal(body.remote, null, "the host's AI has it now");
  assert.equal(body.weaponId, "lever");
  assert.equal(body.issuedWeapon, body.pair.lever.gun);
  assert.ok(apart(body.pos, stood) < 0.011);
  assert.equal(h.link.snapshot().table, 6);
  net.pump();
  assert.equal(g.link.snapshot().table, 6);
  assert.equal(g.body("hounds-2").remote.owner, "h");
  assert.equal(g.body("hounds-2").remote.player, false);
  // The bot walks on for everybody; what k's page still says is no longer listened to.
  k.context.player.pos.x += 30;
  run(3, [h, g, k]);
  assert.ok(apart(g.body("hounds-2").pos, h.body("hounds-2").pos) < 0.35);
  assert.ok(apart(h.body("hounds-2").pos, k.context.player.pos) > 10);
  assert.equal(k.state.replaced, true, "and k's own page, were it still there, is told its seat was taken");
  // A hit on it now goes to the host.
  const before = net.log.length;
  g.body("hounds-2").damage(1, g.body("hounds-2").pos.clone(), null, "body");
  assert.equal(net.log.length, before);
  // (g and hounds-2 are squadmates: nothing is sent for a hit that cannot count)
  h.link.end();
  assert.equal(h.context.throwables.toss({ kind: "frag", from: v(0, 1, 0), dir: v(1, 0, 0), by: "player" }), true);
  net.pump();
  assert.equal(g.context.throwables.live, 0, "a link that has ended says nothing more");
});

test("the host leaving the room is the end of the match for the pages left; one who says they are out is replaced", async () => {
  const { h, g, k, net, run } = await table();
  run(0.2);
  // k's page drops out of the match (it could not load, or gave up) but stays in the room.
  k.link.quit();
  net.pump();
  assert.equal(h.body("hounds-2").remote, null);
  assert.equal(h.link.anyoneLeft, true);
  // The host's own player dies and g's hunter too: nobody is playing any more.
  h.state.active = false;
  assert.equal(h.link.anyoneLeft, true, "g is still in it");
  g.link.lethal(null);
  net.pump();
  h.rules.lethal("hounds-1");
  run(BOUNTY.downed.grace + 0.2, [h]);
  h.rules.lethal("hounds-1");
  assert.equal(h.rules.statusOf("hounds-1"), "dead");
  assert.equal(h.link.anyoneLeft, false);
  // And the other way round: the room without its host.
  assert.equal(g.link.onRoom({ players: { g: {}, k: {} } }), "host");
});

test("PvP wire preserves the shooter's scaled hit, vest state and finishing headshot", async () => {
  const { h, g, k, net, tick } = await table();
  const profile = weaponShotProfile(ARSENAL.find(gun => gun.id === "m77"));
  const target = h.body("hounds-1");
  g.context.raid.armor = { durability: 10 };
  g.link.update({});
  net.pump();
  assert.equal(target.remote.armored, true);
  tick(0.06);
  g.context.raid.armor.durability = 0;
  g.link.update({});
  net.pump();
  assert.equal(target.remote.armored, false);
  h.context.enemies.raycast = () => ({ enemy: target, dist: 12, point: target.pos.clone(), part: "weak" });
  const hit = h.context.combat.playerShot(v(0), v(1), profile);
  assert.equal(hit.killed, false, "the predicted hit is not a kill");
  net.pump();
  assert.equal(g.hurts.length, 1);
  const [amount, by, , headshot] = g.hurts[0];
  assert.equal(amount, 26.5);
  assert.equal(by, "alpha-1");
  assert.equal(headshot, true);
  // A headshot that only downs the victim cannot turn a later body finish into a headshot.
  g.link.lethal(by, headshot);
  net.pump();
  assert.equal(h.events.at(-1).type, "hunter:downed");
  assert.ok(!h.events.at(-1).headshot);
  h.rules.update(BOUNTY.downed.grace + 0.1, {});
  g.link.lethal(by, false);
  net.pump();
  assert.equal(h.events.at(-1).type, "hunter:dead");
  assert.ok(!h.events.at(-1).headshot);
  // Direct lethal on the last standing squad member, relayed to every page.
  h.rules.lethal("hounds-3", { cause: "left" });
  k.link.lethal(by, true);
  net.pump();
  h.link.flush();
  net.pump();
  const death = h.events.find(e => e.type === "hunter:dead" && e.id === "hounds-2");
  assert.equal(death.cause, "player");
  assert.equal(death.headshot, true);
  assert.equal(k.replayed.find(e => e.type === "hunter:dead" && e.id === "player").headshot, true);
});

test("garrison headshot confirmation keeps the hit location for a guest shooter", async () => {
  const { g, k, net } = await table();
  const confirms = [];
  for (const page of [g, k]) page.context.events.on("player:hitEnemy", e => confirms.push([page.me, e.weak, e.killed]));
  const target = g.body("patrol-0");
  target.damage(5000, target.pos.clone(), null, "weak");
  net.pump();
  assert.deepEqual(confirms, [["g", true, true]]);
});

test("a garrison threat reaches only the guest it targets, before any shot", async () => {
  const { h, g, k, net } = await table();
  const calls = [];
  for (const page of [h, g, k]) page.context.events.on("enemy:threat", ({ enemy, action }) => {
    calls.push([page.me, enemy.hunt.id, action]);
  });
  const enemy = h.body("patrol-0");
  enemy.hunt.target = h.body("alpha-2");
  h.context.events.emit("enemy:spotted", { enemy });
  h.context.events.emit("enemy:telegraph", { enemy });
  net.pump();
  assert.deepEqual(calls, []);
  // Point a patrol at the guest. With a wall in the way, being close
  // cannot cause discovery. Once it clears, let the real target choice run.
  const target = h.body("hounds-1");
  target.pos.set(60, 0, 8);
  enemy.pos.set(60, 0, 0);
  enemy.yaw = 0;
  const clear = h.context.physics.lineOfSight;
  h.context.physics.lineOfSight = () => false;
  enemy.hunt.thinkAt = 0;
  h.bots.update(.05);
  net.pump();
  assert.deepEqual(calls, []);
  h.context.physics.lineOfSight = clear;
  enemy.hunt.thinkAt = 0;
  h.bots.update(.05);
  assert.equal(enemy.hunt.target === target, true);
  h.context.events.emit("enemy:telegraph", { enemy });
  net.pump();
  assert.deepEqual(calls, [["g", "patrol-0", "entry"], ["g", "patrol-0", "lock"]]);
  assert.deepEqual(net.log.filter(m => m.type === "t").map(m => m.to), ["g", "g"]);
});

test("the hanging garrison wakes on every page: a guest's hit at once on its own, the rest when the host says so", async () => {
  const { h, g, k, net, run } = await table({ ...awake, hanging: BOUNTY.hanging });
  const pages = [h, g, k], sleeping = () => pages.map((one) => ["patrol-0", "patrol-1"].filter((id) => one.body(id).hang?.asleep).length);
  const heard = [];
  for (const one of pages) one.context.events.on("enemy:wake", ({ enemy }) => heard.push(one.me + " " + enemy.hunt.id));
  for (const [id, x] of [["patrol-0", 600], ["patrol-1", 610]]) h.body(id).pos.set(x, 0, 600);
  run(1);
  assert.deepEqual(sleeping(), [2, 2, 2], "nobody is near");
  const target = g.body("patrol-0");
  target.damage(5, target.pos.clone(), null, "body");
  assert.deepEqual(sleeping(), [2, 1, 2], "the shooter does not wait for the round trip");
  net.pump();
  assert.equal(sleeping()[0], 0, "the host wakes it, and the one beside it");
  run(2.5);
  assert.deepEqual(sleeping(), [0, 0, 0]);
  assert.deepEqual(heard.sort(), pages.flatMap((one) => ["patrol-0", "patrol-1"].map((id) => one.me + " " + id)).sort(), "one shriek each on each page");
  for (const one of pages) for (const id of ["patrol-0", "patrol-1"]) assert.ok(!one.body(id).hang);
});

test("a page animates what another page moves only while its own player can see it", async () => {
  const { g, h, run } = await table();
  g.context.player.pos.set(0, 0, 0);
  for (const [x, distant] of [[30, false], [400, true]]) {
    h.body("patrol-0").pos.set(x, 0, 0);
    h.body("patrol-0").dropTarget();
    g.context.player.pos.set(0, 0, 0);
    run(0.6);
    assert.equal(g.body("patrol-0").hunt.distant, distant, `at ${x} m`);
  }
});

test("frag contact travels privately from the NPC or player owner to the thrower, without a second damage packet", async () => {
  const { h, g, k, net } = await table();
  const hits = [];
  for (const page of [h, g, k])
    page.context.events.on("player:hitEnemy", hit => hits.push([page.me, hit.source, hit.material]));
  const unit = h.body("patrol-0");
  unit.pos.set(60, 0, 0);
  const hp = unit.hp;
  h.context.combat.explode(v(60, .3, 0), 4, 10, h.body("hounds-1"));
  assert.ok(unit.hp < hp);
  assert.equal(hits.length, 0);
  net.pump();
  assert.deepEqual(hits, [["g", "frag", unit.armorDurability > 0 ? "armor" : "flesh"]]);
  const player = g.context.player;
  player.damage = amount => { player.health -= amount; };
  g.context.combat.explode(player.pos.clone().setY(1), 3, 20, g.body("alpha-1"));
  net.pump();
  assert.equal(player.health, 90);
  assert.equal(hits.length, 2);
  assert.deepEqual(hits[1], ["h", "frag", "flesh"]);
  assert.deepEqual([h.hurts.length, g.hurts.length, k.hurts.length], [0, 0, 0]);
});
