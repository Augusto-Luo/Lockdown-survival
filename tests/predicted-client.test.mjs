import test from "node:test";
import assert from "node:assert/strict";
import { createLocalTransport } from "../src/net/local-transport.js";
import { predict } from "../src/net/predicted-client.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LAG = 30;

test("far from the authority a player's own action shows at once and is confirmed later", async () => {
  const hub = createLocalTransport({ countdownMs: 0, lagMs: LAG });
  const raw = await hub.connect({ name: "Alpha" });
  const me = predict(raw);
  const seen = [];
  me.subscribe((room) => seen.push(room.players[me.id].kit));
  assert.deepEqual(seen, ["assault"]);

  const answer = me.send({ type: "setLoadout", kit: "recon" });
  // before the action has even left: this side already shows it, the authority knows nothing
  assert.equal(me.room.players[me.id].kit, "recon");
  assert.equal(me.pending, 1);
  assert.equal(hub.room.players[me.id].kit, "assault");
  assert.equal(raw.room.players[me.id].kit, "assault", "the unpredicted client still waits");
  assert.deepEqual(seen, ["assault", "recon"]);

  assert.deepEqual(await answer, { ok: true, error: null });
  assert.equal(hub.room.players[me.id].kit, "recon");
  assert.equal(me.pending, 0);
  assert.equal(me.room.players[me.id].kit, "recon");
  // the kit never flickered back while the answer was on its way
  assert.ok(seen.every((kit, index) => index === 0 || kit === "recon"), seen.join(","));
  await me.leave();
});

test("what the reducer refuses is answered here, without a round trip", async () => {
  const hub = createLocalTransport({ countdownMs: 0, lagMs: LAG });
  const me = predict(await hub.connect({ name: "Alpha" }));
  const started = Date.now();
  const answer = await me.send({ type: "setSettings", matchMinutes: 30 });
  assert.equal(answer.ok, false, "a player is not the admin");
  assert.ok(Date.now() - started < LAG, "no trip to the authority");
  assert.equal(me.pending, 0);
  await me.leave();
});

test("a guess the authority does not share is taken back", async () => {
  const hub = createLocalTransport({ countdownMs: 0, lagMs: LAG });
  const one = predict(await hub.connect({ name: "Alpha" }));
  const two = predict(await hub.connect({ name: "Bravo" }));
  await one.send({ type: "setReady", ready: true });
  await wait(LAG * 2 + 10); // each has seen the other, and Alpha ready
  const kits = [];
  one.subscribe((room) => kits.push(room.players[one.id].kit));
  // In the same instant Bravo readies (the last one: the room starts counting, and nothing may
  // change while it counts) and Alpha, who cannot know yet, takes another kit.
  const ready = two.send({ type: "setReady", ready: true });
  const kit = one.send({ type: "setLoadout", kit: "recon" });
  assert.equal(one.room.players[one.id].kit, "recon", "Alpha sees the kit at once");
  assert.equal((await ready).ok, true);
  assert.equal((await kit).ok, false, "the authority was already counting");
  await wait(LAG * 2 + 10);
  // both pages show what the authority decided, and Alpha's kit went back
  for (const client of [one, two]) {
    assert.deepEqual(client.room, hub.room);
    assert.equal(client.pending, 0);
  }
  assert.equal(hub.room.phase, "countdown");
  assert.equal(one.room.players[one.id].kit, "assault");
  assert.deepEqual(kits, ["assault", "recon", "assault"]);
});

test("everyone ready: the countdown starts on the clicking side at once and the launch still comes from the authority", async () => {
  const hub = createLocalTransport({ countdownMs: 0, lagMs: LAG });
  const me = predict(await hub.connect({ name: "Alpha" }));
  const phases = [];
  me.subscribe((room) => phases.push(room.phase));
  const answer = me.send({ type: "setReady", ready: true });
  assert.equal(me.room.phase, "countdown", "counting here before the authority has heard");
  assert.equal(hub.room.phase, "lobby");
  await answer;
  assert.equal(hub.room.phase, "countdown");
  // a client cannot launch, also not in its own guess
  assert.equal((await me.send({ type: "launch", arm: me.room.arm })).ok, false);
  assert.equal(me.room.phase, "countdown");
  hub.launchNow();
  await wait(LAG + 10);
  assert.equal(me.room.phase, "launching");
  assert.deepEqual([...new Set(phases)], ["lobby", "countdown", "launching"]);
});

test("without lag the predicted client behaves like the plain one", async () => {
  const hub = createLocalTransport({ countdownMs: 0 });
  const me = predict(await hub.connect({ name: "Alpha", role: "admin", passphrase: "x" }));
  const actions = [];
  me.subscribe((room, action) => actions.push(action?.type ?? "now"));
  assert.deepEqual(await me.send({ type: "setLoadout", kit: "breacher" }), { ok: true, error: null });
  assert.equal(hub.room.players[me.id].kit, "breacher");
  assert.deepEqual(me.room, hub.room);
  assert.deepEqual(actions, ["now", "setLoadout"], "one change, told once");
  await me.leave();
  assert.equal(hub.room.order.length, 0);
});
