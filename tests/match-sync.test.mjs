// The arithmetic of match networking (src/net/sync.js) and the rules' mirror (src/match/bounty-rules.js).
import test from "node:test";
import assert from "node:assert/strict";
import { FLAG, createTrack, hashText, matchDigest, packFlags, quitNote, seatId, subSeed, swapIds, turnTo } from "../src/net/sync.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createRoster, GARRISON } from "../src/match/teams.js";
import { createBountyRules } from "../src/match/bounty-rules.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test("a track draws a remote body between two reports, a little in the past", () => {
  const track = createTrack({ delay: 0.1 });
  assert.equal(track.sample(0), null, "nothing heard yet");
  // The sender's clock is 1000 s ahead of ours; reports take 30 ms.
  track.push(1000.0, 0.03, { x: 0, y: 0, z: 0, yaw: 0 });
  track.push(1000.1, 0.13, { x: 1, y: 0, z: 0, yaw: 0.2, flags: FLAG.crouch });
  track.push(1000.2, 0.23, { x: 2, y: 0, z: 0, yaw: 0.4, flags: FLAG.sprint });
  // At 0.28 on our clock we draw the sender's 1000.15: halfway between the last two reports.
  const at = track.sample(0.28);
  near(at.x, 1.5, 1e-9);
  near(at.yaw, 0.3, 1e-9);
  assert.equal(track.sample(0.3).flags, FLAG.sprint, "flags are the nearer report's");
  assert.equal(track.sample(0.2).flags, FLAG.crouch);
  // Before the first report's moment it stands at the first one; after the last, at the last.
  near(track.sample(0.05).x, 0);
  const late = track.sample(5);
  near(late.x, 2);
  assert.ok(late.age > 4, "and says how stale that is");
});

test("a track survives late, bunched and repeated reports and never blends across a teleport", () => {
  const track = createTrack({ delay: 0.1, snap: 8, drift: 0 });
  track.push(10.0, 0.02, { x: 0, y: 0, z: 0, yaw: 0 });
  // Two reports held up and delivered together: they still lie 100 ms apart on our time.
  track.push(10.1, 0.30, { x: 1, y: 0, z: 0, yaw: 0 });
  track.push(10.2, 0.30, { x: 2, y: 0, z: 0, yaw: 0 });
  near(track.sample(0.27).x, 1.5, 1e-9);
  track.push(10.1, 0.31, { x: 99, y: 0, z: 0, yaw: 0 }); // an old one again: ignored
  assert.equal(track.size, 3);
  near(track.latest.x, 2);
  // A respawn 50 m away is a cut, not a sprint.
  track.push(10.3, 0.33, { x: 52, y: 0, z: 0, yaw: 0 });
  assert.ok([2, 52].includes(track.sample(0.38).x));
  track.clear();
  assert.equal(track.sample(1), null);
});

test("a track keeps up with a sender whose clock runs slow", () => {
  // Their clock loses 1% on ours; reports take 30 ms. The fastest report seen is the best guess
  // at the gap between the clocks, and that guess has to creep or the body falls ever further behind.
  const feed = (track) => {
    for (let real = 0; real <= 100; real += 0.05) track.push(1000 + 0.99 * real, real + 0.03, { x: real, y: 0, z: 0, yaw: 0 });
    return track.sample(100.03 + track.delay);
  };
  const stuck = feed(createTrack({ delay: 0.1, drift: 0 }));
  assert.ok(stuck.age > 0.8, `without the creep it is drawn ${stuck.age.toFixed(2)} s late`);
  const kept = feed(createTrack({ delay: 0.1 }));
  assert.ok(kept.age < 0.05, `with it, ${kept.age.toFixed(3)} s`);
  near(kept.x, 100, 0.2);
});

test("headings turn the short way round", () => {
  near(turnTo(3.1, -3.1, 0.5), Math.PI, 0.05);
  near(turnTo(0, 1, 0.25), 0.25);
  // a heading that has wound past a full turn is the same heading
  near(Math.sin(turnTo(0.1 + Math.PI * 4, 0.3, 0.5)), Math.sin(0.2), 1e-9);
});

test("flags pack into one small integer", () => {
  const bits = packFlags({ crouch: true, downed: 1, interact: true, sprint: false });
  assert.equal(bits, FLAG.crouch | FLAG.downed | FLAG.interact);
  assert.equal(packFlags({}), 0);
});

test("ids are rewritten wherever they sit in a message, and only whole values", () => {
  const message = ["hunter:dead", { id: "player", cause: "player", team: "alpha", pos: { x: 1, y: 2, z: 3 }, list: ["player", "players", null, 4] }];
  const wire = swapIds(message, "player", "alpha-2");
  assert.deepEqual(wire, ["hunter:dead", { id: "alpha-2", cause: "alpha-2", team: "alpha", pos: { x: 1, y: 2, z: 3 }, list: ["alpha-2", "players", null, 4] }]);
  assert.deepEqual(swapIds(wire, "alpha-2", "player"), message, "and back again on the page that sits there");
  assert.equal(message[1].id, "player", "the original is left alone");
  assert.equal(swapIds(undefined, "player", "x"), undefined);
});

test("a seed gives every crate and every body its own stable seed", () => {
  assert.equal(subSeed(42, "crate:3"), subSeed(42, "crate:3"));
  assert.notEqual(subSeed(42, "crate:3"), subSeed(42, "crate:4"));
  assert.notEqual(subSeed(42, "crate:3"), subSeed(43, "crate:3"));
  assert.ok(subSeed(0, "") > 0 && Number.isInteger(subSeed(7, "drop:alpha-2")));
  assert.equal(hashText("abc"), 0x1a47e90b, "FNV-1a, the same in every engine");
  assert.equal(seatId("alpha", 1), "alpha-2");
  assert.deepEqual(quitNote(5), [5, "x"]);
});

test("the digest of a deal changes when anything in it does", () => {
  const sites = () => ({
    lair: { pos: { x: 100, y: -12, z: 0 } },
    elites: [{ id: "elite-N1", pos: { x: 0, y: 0, z: 100 }, title: "matin" }, { id: "elite-W1", pos: { x: 60, y: 0, z: 100 }, title: "tide" }],
    echoes: [{ id: "echo-1", pos: { x: 5, y: 0, z: 5 } }],
    extractions: [{ id: "exit-alpha", pos: { x: 0, y: 0, z: -100 } }],
  });
  const ids = ["alpha-1@0,0", "alpha-2@2,1"];
  const base = matchDigest(sites(), ids);
  assert.equal(base, matchDigest(sites(), [...ids]));
  const moved = sites();
  moved.elites[1].pos.x = 75;
  assert.notEqual(base, matchDigest(moved, ids));
  const renamed = sites();
  renamed.elites[1].title = "nightjar";
  assert.notEqual(base, matchDigest(renamed, ids));
  const echoed = sites();
  echoed.echoes[0].pos.x = 25;
  assert.notEqual(base, matchDigest(echoed, ids));
  assert.notEqual(base, matchDigest(sites(), ["alpha-1@0,0", "alpha-2@3,1"]));
});

// ---------------------------------------------------------------- the rules and their mirror

function table(mirror = false) {
  const roster = createRoster();
  const at = (x, z) => ({ pos: { x, y: 0, z } });
  for (const [id, team, x] of [["alpha-1", "alpha", 0], ["alpha-2", "alpha", 2], ["alpha-3", "alpha", 1], ["bravo-1", "bravo", 200], ["bravo-2", "bravo", 202], ["bravo-3", "bravo", 201]])
    roster.add({ id, team, kind: "bot", name: id.toUpperCase(), body: at(x, 0) });
  roster.add({ id: "g1", team: GARRISON, kind: GARRISON, body: at(50, 50) });
  const events = [];
  const rules = createBountyRules({
    roster, mirror, config: { ...BOUNTY, protectSeconds: 0 },
    emit: (type, payload) => events.push({ type, ...payload }),
    sites: {
      lair: { pos: { x: 100, y: 0, z: 0 }, label: "地下掩体" },
      elites: [
        { id: "elite-N1", zone: "N1", pos: { x: 0, y: 0, z: 100 }, label: "研究站", title: "matin" },
        { id: "elite-W1", zone: "W1", pos: { x: 60, y: 0, z: 100 }, label: "阵列场", title: "tide" },
      ],
      gates: [{ id: "UG01", label: "一号入口", pos: { x: 50, y: 0, z: 0 } }],
      echoes: [{ id: "echo-1", pos: { x: 0, y: 0, z: 50 } }],
      extractions: [
        { id: "exit-alpha", team: "alpha", label: "本队撤离点", pos: { x: 0, y: 0, z: -100 } },
        { id: "exit-bravo", team: "bravo", label: "本队撤离点", pos: { x: 300, y: 0, z: 0 } },
      ],
    },
  });
  const move = (id, x, z) => Object.assign(roster.get(id).body.pos, { x, z });
  const run = (seconds, intents = {}, step = 0.1) => { for (let t = 0; t < seconds - 1e-9; t += step) rules.update(step, intents); };
  return { roster, rules, events, move, run };
}

test("a mirror restored from the referee's snapshot answers as the referee does", () => {
  const host = table(), guest = table(true);
  // A Mini-Boss falls to alpha and its time core is picked up, a post is woken, the gate is opening,
  // the Boss is in its second half; bravo loses one hunter and has one down.
  host.rules.eliteKilled({ site: "elite-N1", by: "alpha-1", pos: { x: 1, y: 0, z: 99 } });
  host.move("alpha-1", 1, 99);
  host.run(3, { "alpha-1": { interact: true } });
  host.move("alpha-2", 0, 50);
  host.move("alpha-3", 50, 0);
  Object.assign(host.rules.state.cores[1], { state: "carried", carrier: "alpha-3", team: "alpha" });
  host.rules.state.given.push("core-elsewhere", "core-further-off"); // the third is the last one it wants
  host.run(3, { "alpha-2": { interact: true }, "alpha-3": { interact: true } });
  assert.equal(host.rules.state.gate.state, "opening");
  host.rules.bossBroken({ pos: { x: 100, y: 0, z: 0 } });
  host.run(BOUNTY.boss.chargeSeconds + 1);
  assert.equal(host.rules.lethal("bravo-1"), "downed");
  host.rules.lethal("bravo-2");
  host.rules.lethal("bravo-2");
  host.run(0.5);
  const snap = JSON.parse(JSON.stringify(host.rules.snapshot())); // as it crosses the wire
  guest.move("alpha-1", 1, 99);
  guest.rules.restore(snap);
  assert.equal(guest.events.length, 0, "a restore announces nothing");
  for (const id of ["alpha-1", "alpha-2", "bravo-1", "bravo-2", "bravo-3"]) {
    assert.equal(guest.rules.statusOf(id), host.rules.statusOf(id), id);
    near(guest.rules.bleedLeft(id), host.rules.bleedLeft(id), 0.011);
    near(guest.rules.graceLeft(id), host.rules.graceLeft(id), 0.011);
  }
  assert.equal(host.rules.coreOf("alpha-1")?.id, "core-elite-N1");
  assert.deepEqual(guest.rules.coreOf("alpha-1"), host.rules.coreOf("alpha-1"));
  assert.deepEqual([host.rules.earned("alpha"), guest.rules.earned("alpha"), guest.rules.earned("bravo")], [true, true, false]);
  assert.deepEqual([guest.rules.view("alpha").free, guest.rules.canWake("alpha-1"), guest.rules.canWake("alpha-2")], [0, true, false]);
  assert.deepEqual(guest.rules.state.given, host.rules.state.given);
  assert.equal(guest.rules.state.blackout, true, "a page that comes in late is in the dark too");
  assert.equal(guest.rules.state.boss.stage, "dark");
  near(guest.rules.timeLeft(), host.rules.timeLeft(), 0.011);
  assert.deepEqual(JSON.parse(JSON.stringify(guest.rules.view("alpha"))), JSON.parse(JSON.stringify(host.rules.view("alpha"))));
  assert.deepEqual(guest.rules.prompt("alpha-1"), host.rules.prompt("alpha-1"));
  assert.deepEqual(JSON.parse(JSON.stringify(guest.rules.snapshot())), snap, "and its own snapshot is the same one");
});

test("a mirror decides nothing: it only lets the clocks on screen run between snapshots", () => {
  const host = table(), guest = table(true);
  assert.equal(host.rules.mirror, false);
  assert.equal(guest.rules.mirror, true);
  host.rules.lethal("bravo-1");
  guest.rules.restore(JSON.parse(JSON.stringify(host.rules.snapshot())));
  const bleed = guest.rules.bleedLeft("bravo-1"), left = guest.rules.timeLeft();
  // Asked about a death, it answers what it last heard and changes nothing.
  assert.equal(guest.rules.lethal("bravo-2"), "up");
  assert.equal(guest.rules.lethal("bravo-1"), "downed");
  guest.rules.eliteKilled({ site: "elite-N1", by: "alpha-1", pos: { x: 0, y: 0, z: 100 } });
  guest.rules.bossKilled({ by: "alpha-1", pos: { x: 100, y: 0, z: 0 } });
  guest.run(BOUNTY.downed.bleedSeconds + 5, { "alpha-1": { interact: true } });
  assert.equal(guest.events.length, 0, "no event ever comes from a mirror's own clock");
  assert.equal(guest.rules.statusOf("bravo-1"), "downed", "bled out on screen, still down until the host says dead");
  assert.equal(guest.rules.bleedLeft("bravo-1"), 0);
  assert.ok(bleed > 0 && guest.rules.timeLeft() < left);
  assert.equal(guest.rules.state.boss.alive, true);
});

test("a match can be called off from outside, and a hunter can walk out of it", () => {
  const { rules, events } = table();
  rules.forfeit("alpha-1");
  assert.equal(rules.statusOf("alpha-1"), "dead");
  assert.deepEqual(events.at(-1), { type: "hunter:dead", id: "alpha-1", team: "alpha", cause: "left" });
  rules.forfeit("g1"); // the garrison is not in the match that way
  assert.equal(rules.statusOf("g1"), "up");
  rules.stop("host");
  assert.deepEqual(rules.state.over, { winner: null, reason: "host" });
  assert.equal(events.at(-1).type, "match:over");
  rules.stop("aborted");
  assert.equal(rules.state.over.reason, "host", "once over it stays as it ended");
  const mirror = table(true);
  mirror.rules.forfeit("alpha-1");
  assert.equal(mirror.rules.statusOf("alpha-1"), "up", "a mirror cannot take anybody out");
  mirror.rules.stop("host");
  assert.equal(mirror.rules.state.over.reason, "host", "but a guest whose host is gone ends its own view of the match");
});
