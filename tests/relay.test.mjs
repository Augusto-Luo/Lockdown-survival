import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket as RawSocket } from "ws";
import { createRelay, PROTOCOL } from "../server/relay.mjs";
import { createWsTransport, resolveRelayUrl, PROTOCOL as CLIENT_PROTOCOL } from "../src/net/ws-transport.js";
import { predict } from "../src/net/predicted-client.js";
import { makeHostKey } from "../src/net/host-key.js";

// A relay on a free port for one test, closed when the test is over.
async function relayFor(t, options = {}) {
  const relay = createRelay({ open: true, countdownMs: 25, limits: { gateMs: 0 }, ...options });
  const port = await relay.listen(0);
  t.after(() => relay.close());
  return { relay, url: `ws://127.0.0.1:${port}`, transport: createWsTransport({ url: `ws://127.0.0.1:${port}`, timeoutMs: 3000 }) };
}
const until = async (check, what = "condition", ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
// One raw socket speaking the wire format by hand.
function raw(url, options) {
  const socket = new RawSocket(url, options);
  const inbox = [];
  socket.on("message", (data) => inbox.push(JSON.parse(data.toString())));
  const opened = new Promise((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  const closed = new Promise((resolve) => socket.once("close", (code) => resolve(code)));
  return { socket, inbox, opened, closed, say: (message) => socket.send(JSON.stringify(message)), next: (t) => until(() => inbox.some((m) => m.t === t), `a "${t}" message`).then(() => inbox.find((m) => m.t === t)) };
}

test("the page and the relay speak the same protocol version", () => {
  assert.equal(CLIENT_PROTOCOL, PROTOCOL);
});

test("a relay address is taken as given, as its WebSocket twin, or on the page's own host", () => {
  assert.equal(resolveRelayUrl("ws://localhost:8787"), "ws://localhost:8787/");
  assert.equal(resolveRelayUrl("https://play.example.com/relay"), "wss://play.example.com/relay");
  assert.equal(resolveRelayUrl("/relay", "https://play.example.com/game/"), "wss://play.example.com/relay");
  assert.equal(resolveRelayUrl("/relay", "http://localhost:5173/"), "ws://localhost:5173/relay");
  assert.equal(resolveRelayUrl(""), "");
  assert.equal(resolveRelayUrl("ftp://example.com"), "", "only a WebSocket address is one");
});

test("the room opens by the admin entrance; a player walks into an open room and both see the same one", async (t) => {
  const { relay, transport } = await relayFor(t);
  await assert.rejects(transport.connect({ name: "早到" }), (error) => error.code === "relay" && /还没有开/.test(error.message));
  const host = await transport.connect({ name: "房主", role: "admin", passphrase: "anything" });
  const guest = await transport.connect({ name: "朋友" });
  assert.notEqual(host.id, guest.id);
  assert.equal(guest.room.players[host.id].role, "admin", "the relay stamped the role the door allowed");
  assert.equal(guest.room.players[guest.id].role, "player");
  await until(() => host.room.order.length === 2, "the host to see the guest");
  assert.deepEqual(host.room, guest.room);
  assert.deepEqual(relay.room, host.room);
  // one squad each: the room spreads newcomers
  assert.equal(host.room.squads[0].seats[0].player, host.id);
  assert.equal(host.room.squads[1].seats[0].player, guest.id);
  await guest.leave();
  await until(() => host.room.order.length === 1, "the seat to go back to its bot");
  assert.equal(host.room.squads[1].seats[0].player, null);
  await host.leave();
  await until(() => relay.room.order.length === 0 && relay.sockets === 0, "the room to close");
  await assert.rejects(transport.connect({ name: "又来" }), /还没有开/, "the last one out closed the room");
});

test("the relay stamps `by`, passes `cid` through and answers after the change", async (t) => {
  const { transport } = await relayFor(t);
  const host = await transport.connect({ name: "房主", role: "admin", passphrase: "x" });
  const guest = await transport.connect({ name: "朋友" });
  const heard = [];
  host.subscribe((room, action) => heard.push(action));
  const seenFirst = [];
  guest.subscribe((room, action) => action && seenFirst.push(`room:${action.type}`));
  // a client cannot speak for someone else: `by` is whoever the socket belongs to
  const answer = guest.send({ type: "setLoadout", kit: "recon", by: host.id, cid: 41 }).then((result) => { seenFirst.push("ack"); return result; });
  assert.deepEqual(await answer, { ok: true, error: null });
  assert.deepEqual(seenFirst, ["room:setLoadout", "ack"], "the room that holds the action arrives before its answer");
  assert.equal(guest.room.players[guest.id].kit, "recon");
  assert.equal(guest.room.players[host.id].kit, "assault");
  await until(() => heard.some((action) => action?.type === "setLoadout"), "the host to hear it");
  const action = heard.find((entry) => entry?.type === "setLoadout");
  assert.equal(action.by, guest.id);
  assert.equal(action.cid, 41);
  // what the reducer refuses comes back as an answer, and the room does not change
  assert.equal((await guest.send({ type: "setSettings", killsPerLevel: 2 })).ok, false);
  assert.equal((await guest.send({ type: "launch", arm: 0 })).ok, false, "the launch is the relay's own");
  assert.equal((await guest.send({ type: "assign", player: "constructor", squad: "alpha", seat: 0 })).ok, false);
  assert.equal((await host.send({ type: "move", squad: "alpha", seat: "__proto__" })).ok, false);
  assert.equal([].player, undefined, "a seat is a number, not a way into the relay's objects");
  await host.leave();
  await guest.leave();
});

test("everyone ready: the relay counts down, then launches once with a seed and names the host", async (t) => {
  const { transport } = await relayFor(t);
  const host = predict(await transport.connect({ name: "房主", role: "admin", passphrase: "x" }));
  const guest = predict(await transport.connect({ name: "朋友" }));
  const phases = [];
  guest.subscribe((room) => phases.at(-1) !== room.phase && phases.push(room.phase));
  // predicted: the guest's own ready shows before the relay has heard of it
  const ready = guest.send({ type: "setReady", ready: true });
  assert.equal(guest.room.players[guest.id].ready, true);
  assert.equal((await ready).ok, true);
  assert.equal((await host.send({ type: "setReady", ready: true })).ok, true);
  await until(() => guest.room.phase === "launching" && host.room.phase === "launching", "the launch");
  assert.deepEqual(phases, ["lobby", "countdown", "launching"]);
  assert.equal(guest.room.match, 1);
  assert.equal(guest.room.host, host.id, "the admin's browser runs the match");
  assert.ok(Number.isInteger(guest.room.seed) && guest.room.seed > 0, `a seed: ${guest.room.seed}`);
  assert.equal(host.room.seed, guest.room.seed, "one number for everyone");
  assert.equal((await guest.send({ type: "setLoadout", kit: "recon" })).ok, false, "the room is locked for the match");
  assert.equal((await host.send({ type: "endMatch" })).ok, true);
  await until(() => guest.room.phase === "lobby", "the room to come back");
  assert.equal(guest.room.players[guest.id].ready, false);
  // the next launch draws another number
  const before = guest.room.seed;
  await guest.send({ type: "setReady", ready: true });
  await host.send({ type: "setReady", ready: true });
  await until(() => guest.room.match === 2, "the second launch");
  assert.notEqual(guest.room.seed, before);
  await host.leave();
  await guest.leave();
});

test("match traffic goes to the others unread, or to one of them", async (t) => {
  const { transport } = await relayFor(t);
  const a = await transport.connect({ name: "甲", role: "admin", passphrase: "x" });
  const b = await transport.connect({ name: "乙" });
  const c = await transport.connect({ name: "丙" });
  const got = { a: [], b: [], c: [] };
  a.channel.subscribe((from, data) => got.a.push([from, data]));
  b.channel.subscribe((from, data) => got.b.push([from, data]));
  const stop = c.channel.subscribe((from, data) => got.c.push([from, data]));
  a.channel.send(["p", 1.5, -2, 3]);
  b.channel.send({ hit: "alpha-2", amount: 28 }, a.id);
  await until(() => got.b.length === 1 && got.c.length === 1 && got.a.length === 1, "the messages");
  assert.deepEqual(got.b, [[a.id, ["p", 1.5, -2, 3]]]);
  assert.deepEqual(got.c, [[a.id, ["p", 1.5, -2, 3]]], "to everyone but the sender");
  assert.deepEqual(got.a, [[b.id, { hit: "alpha-2", amount: 28 }]], "to the one it names");
  stop();
  a.channel.send("again");
  await until(() => got.b.length === 2, "the second message");
  assert.equal(got.c.length, 1, "an unsubscribed listener hears nothing more");
  for (const client of [a, b, c]) await client.leave();
});

test("with a key only the passphrase opens a room; the player entrance needs none", async (t) => {
  const passphrase = `relay-test-${Math.random().toString(36).slice(2)}`; // made here, used here
  const { relay, transport, url } = await relayFor(t, { open: false, hostKey: makeHostKey(passphrase, new Uint8Array(16).fill(9), 2000) });
  assert.equal(relay.door, "key");
  await assert.rejects(transport.connect({ name: "房主", role: "admin", passphrase: "not it" }), (error) => error.code === "host" && /口令不正确/.test(error.message));
  await assert.rejects(transport.connect({ name: "房主", role: "admin" }), (error) => error.code === "host");
  assert.equal(relay.room.order.length, 0);
  const host = await transport.connect({ name: "房主", role: "admin", passphrase });
  const guest = await transport.connect({ name: "朋友", passphrase: "ignored" });
  assert.equal(guest.room.players[guest.id].role, "player");
  // the room a client is sent never carries what was typed at the door
  assert.ok(!JSON.stringify(guest.room).includes(passphrase));
  const health = await (await fetch(url.replace("ws:", "http:") + "/health")).json();
  assert.deepEqual(health, { ok: true, protocol: PROTOCOL, phase: "lobby", players: 2, door: "key" });
  await host.leave();
  await guest.leave();
});

test("without a key and not opened for testing, nobody can open a room", async (t) => {
  const { relay, transport } = await relayFor(t, { open: false });
  assert.equal(relay.door, "closed");
  await assert.rejects(transport.connect({ name: "房主", role: "admin", passphrase: "x" }), (error) => error.code === "host" && /没有配置建房口令/.test(error.message));
});

test("passphrase checks are spaced out", async (t) => {
  const { transport } = await relayFor(t, { open: false, hostKey: makeHostKey("spaced-out-test", new Uint8Array(16).fill(3), 2000), limits: { gateMs: 60_000 } });
  await assert.rejects(transport.connect({ name: "房主", role: "admin", passphrase: "first" }), /口令不正确/);
  await assert.rejects(transport.connect({ name: "房主", role: "admin", passphrase: "second" }), /过于频繁/);
});

test("a socket that closes is a player who left, and the others are told who", async (t) => {
  const { url, transport } = await relayFor(t);
  const host = await transport.connect({ name: "房主", role: "admin", passphrase: "x" });
  const drifter = raw(url);
  await drifter.opened;
  drifter.say({ t: "join", v: PROTOCOL, name: "掉线的人" });
  const joined = await drifter.next("joined");
  await until(() => host.room.order.length === 2, "the join");
  const actions = [];
  host.subscribe((room, action) => action && actions.push(action));
  drifter.socket.terminate(); // no goodbye: the cable was pulled
  await until(() => host.room.order.length === 1, "the relay to notice");
  assert.deepEqual(actions.map((action) => [action.type, action.by]), [["leave", joined.id]]);
  await host.leave();
});

test("the connection lost: unanswered actions are answered and the client is told once", async (t) => {
  const { relay, transport } = await relayFor(t);
  const host = await transport.connect({ name: "房主", role: "admin", passphrase: "x" });
  const told = [];
  host.onClose((error) => told.push(error));
  await relay.close();
  await until(() => told.length === 1, "the close");
  assert.match(told[0], /中继/);
  assert.deepEqual(await host.send({ type: "setReady", ready: true }), { ok: false, error: "与中继的连接断开了。" });
  await host.leave();
  assert.equal(told.length, 1, "leaving afterwards is not a second loss");
});

test("a player the admin removes gets the room that says so, then the relay hangs up", async (t) => {
  const { transport } = await relayFor(t);
  const host = await transport.connect({ name: "房主", role: "admin", passphrase: "x" });
  const guest = await transport.connect({ name: "朋友" });
  const told = [];
  guest.onClose((error) => told.push(error));
  assert.equal((await host.send({ type: "kick", player: guest.id })).ok, true);
  await until(() => told.length === 1, "the relay to hang up");
  assert.equal(guest.room.players[guest.id], undefined);
  assert.match(told[0], /移出房间/);
  await host.leave();
});

test("the relay refuses what it does not understand and whoever it was not told to expect", async (t) => {
  const { url, relay } = await relayFor(t, { origins: ["https://play.example.com"], limits: { gateMs: 0, burst: 20 } });
  // an origin that is not on the list never gets a socket
  const stranger = raw(url, { origin: "https://elsewhere.example" });
  await assert.rejects(stranger.opened);
  const old = raw(url, { origin: "https://play.example.com" });
  await old.opened;
  old.say({ t: "join", v: PROTOCOL + 1, name: "旧页面", role: "admin", passphrase: "x" });
  assert.equal((await old.next("refused")).code, "version");
  await old.closed;
  // traffic before joining goes nowhere; nonsense closes the socket
  const mute = raw(url, { origin: "https://play.example.com" });
  await mute.opened;
  mute.say({ t: "m", d: "hello" });
  mute.say({ t: "act", n: 1, action: { type: "setReady", ready: true } });
  assert.equal((await mute.next("ack")).ok, false);
  mute.socket.send("not json");
  assert.equal(await mute.closed, 1007);
  // a socket that floods is cut off
  const loud = raw(url, { origin: "https://play.example.com" });
  await loud.opened;
  loud.say({ t: "join", v: PROTOCOL, name: "话痨", role: "admin", passphrase: "x" });
  await loud.next("joined");
  for (let i = 0; i < 40; i++) loud.say({ t: "m", d: i });
  assert.equal(await loud.closed, 1008);
  await until(() => relay.room.order.length === 0, "the flooder's seat to be freed");
});

test("gear a guest got out with crosses the relay, waits for the host's results and is on every page's room after them", async (t) => {
  const { transport } = await relayFor(t);
  const host = predict(await transport.connect({ name: "房主", role: "admin", passphrase: "x" }));
  const guest = predict(await transport.connect({ name: "朋友" }));
  await guest.send({ type: "setReady", ready: true });
  await host.send({ type: "setReady", ready: true });
  await until(() => guest.room.phase === "launching" && host.room.phase === "launching", "the launch");
  const gear = { guns: ["b33", "magnum"], armor: ["vest_2", 30], items: [["bandage", 2]] };
  assert.equal((await guest.send({ type: "keep", match: 1, gear })).ok, true, "while the others still play");
  assert.equal(guest.room.players[guest.id].gear, null);
  await host.send({ type: "endMatch", results: { alpha: { result: "lost", cores: 0 }, hounds: { result: "partial", cores: 2 } } });
  await until(() => guest.room.phase === "lobby" && host.room.players[guest.id].gear, "the results");
  assert.deepEqual(guest.room.players[guest.id].gear, gear);
  assert.deepEqual(host.room.players[guest.id].out, { match: 1, cores: 2 });
  assert.equal((await guest.send({ type: "setLoadout", kit: "recon" })).ok, false);
  assert.equal((await host.send({ type: "setLoadout", kit: "recon" })).ok, true);
});
