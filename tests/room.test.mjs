import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOM, ROOM_ERRORS, allReady, applyAction, createRoom, humans, matchSetup, seatOf, validateName } from "../src/net/room.js";
import { createLocalTransport } from "../src/net/local-transport.js";
import { createInventory } from "../src/raid/inventory.js";
import { BOUNTY } from "../src/match/bounty-config.js";

// Apply a list of actions, failing loudly on the first rejected one.
function run(room, ...actions) {
  for (const action of actions) {
    const result = applyAction(room, action);
    assert.equal(result.ok, true, `${action.type} by ${action.by}: ${result.error}`);
    room = result.room;
  }
  return room;
}
const join = (by, name = by) => ({ type: "join", by, name });
const seats = (room) => room.squads.map((squad) => squad.seats.map((seat) => seat.player || `bot:${seat.bot.archetype}`));

test("an empty room is three squads of two seats, every seat a ready bot with its default kit", () => {
  const room = createRoom();
  assert.equal(room.squads.length, 3);
  assert.deepEqual(room.squads.map((squad) => squad.id), BOUNTY.teams.map((team) => team.id));
  for (const squad of room.squads) assert.equal(squad.seats.length, ROOM.seatsPerSquad);
  // the player's old default mate (vanguard) sits next to the first human
  assert.deepEqual(seats(room), [["bot:sentinel", "bot:vanguard"], ["bot:vanguard", "bot:sentinel"], ["bot:vulture", "bot:sentinel"]]);
  for (const squad of room.squads) for (const seat of squad.seats) assert.equal(seat.bot.kit, BOUNTY.archetypes[seat.bot.archetype].kit);
  assert.equal(allReady(room), false, "nobody to start without a human");
  const setup = matchSetup(room, null);
  assert.ok(setup.teams.every((team) => team.members.every((member) => member.kind === "bot")));
});

test("up to six humans join, spread over the squads; a seventh is turned away", () => {
  let room = createRoom();
  for (let i = 1; i <= 6; i++) room = run(room, join(`p${i}`, `玩家${i}`));
  assert.equal(humans(room).length, 6);
  assert.equal(room.host, "p1");
  assert.deepEqual(seats(room), [["p1", "p4"], ["p2", "p5"], ["p3", "p6"]]);
  const seventh = applyAction(room, join("p7", "第七人"));
  assert.equal(seventh.ok, false);
  assert.equal(seventh.error, ROOM_ERRORS.full);
  assert.equal(seventh.room, room, "a rejected action leaves the room as it was");
});

test("names are trimmed, bounded and unique in the room", () => {
  assert.deepEqual(validateName("  鹰眼  "), { ok: true, name: "鹰眼" });
  assert.equal(validateName("   ").error, ROOM_ERRORS.nameEmpty);
  assert.equal(validateName("").error, ROOM_ERRORS.nameEmpty);
  assert.equal(validateName("a".repeat(ROOM.nameMax + 1)).error, ROOM_ERRORS.nameLong);
  assert.equal(validateName("长".repeat(ROOM.nameMax)).ok, true, "CJK names count characters");
  assert.equal(validateName("bad\u0007name").error, ROOM_ERRORS.nameBad);
  let room = run(createRoom(), join("p1", "Raven"));
  for (const name of ["Raven", "raven", " RAVEN ", "Ｒａｖｅｎ"]) {
    const result = applyAction(room, join("p2", name));
    assert.equal(result.ok, false, name);
    assert.equal(result.error, ROOM_ERRORS.nameTaken, name);
  }
  room = run(room, join("p2", "Crow"));
  assert.deepEqual(humans(room).map((player) => player.name), ["Raven", "Crow"]);
});

test("moving to a bot seat leaves your old seat to its bot; moving onto a human swaps you", () => {
  let room = run(createRoom(), join("a"), join("b"));
  assert.deepEqual(seats(room), [["a", "bot:vanguard"], ["b", "bot:sentinel"], ["bot:vulture", "bot:sentinel"]]);
  room = run(room, { type: "setReady", by: "b", ready: true });
  // a joins b's squad: the hounds' second bot steps aside, a's old seat gets its bot back
  room = run(room, { type: "move", by: "a", squad: "hounds", seat: 1 });
  assert.deepEqual(seats(room), [["bot:sentinel", "bot:vanguard"], ["b", "a"], ["bot:vulture", "bot:sentinel"]]);
  assert.deepEqual(seatOf(room, "a"), { squad: "hounds", seat: 1 });
  assert.equal(room.players.b.ready, true, "a move onto a bot seat does not touch anyone else");
  // swap seats with a human: both unready
  room = run(room, { type: "move", by: "a", squad: "hounds", seat: 0 });
  assert.deepEqual(seats(room)[1], ["a", "b"]);
  assert.equal(room.players.b.ready, false);
  // swap across squads
  room = run(room, { type: "move", by: "b", squad: "vultures", seat: 0 }, { type: "move", by: "a", squad: "vultures", seat: 0 });
  assert.deepEqual(seats(room)[1], ["b", "bot:sentinel"], "b took a's old seat");
  assert.deepEqual(seats(room)[2], ["a", "bot:sentinel"]);
  assert.deepEqual(seatOf(room, "b"), { squad: "hounds", seat: 0 });
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "vultures", seat: 0 }).error, ROOM_ERRORS.sameSeat);
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "nowhere", seat: 0 }).error, ROOM_ERRORS.badSeat);
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "alpha", seat: 2 }).error, ROOM_ERRORS.badSeat);
});

test("bots fill every empty seat, stay ready, and only the host or a squadmate re-tunes them", () => {
  let room = run(createRoom(), join("host"), join("guest"));
  // bots never count against readiness
  room = run(room, { type: "setReady", by: "host", ready: true });
  assert.equal(room.phase, "lobby", "the guest is not ready yet");
  room = run(room, { type: "setReady", by: "host", ready: false });
  // the guest re-tunes the bot in its own squad, not one elsewhere
  room = run(room, { type: "setBot", by: "guest", squad: "hounds", seat: 1, archetype: "vulture" });
  assert.deepEqual(room.squads[1].seats[1].bot, { archetype: "vulture", kit: "recon" }, "a new type brings its own kit");
  room = run(room, { type: "setBot", by: "guest", squad: "hounds", seat: 1, kit: "breacher" });
  assert.deepEqual(room.squads[1].seats[1].bot, { archetype: "vulture", kit: "breacher" });
  assert.equal(applyAction(room, { type: "setBot", by: "guest", squad: "vultures", seat: 0, archetype: "sentinel" }).error, ROOM_ERRORS.notAllowed);
  room = run(room, { type: "setBot", by: "host", squad: "vultures", seat: 0, archetype: "sentinel" });
  assert.equal(applyAction(room, { type: "setBot", by: "host", squad: "alpha", seat: 1, archetype: "boss" }).error, ROOM_ERRORS.badLoadout);
  // a seat a human leaves goes back to its bot
  room = run(room, { type: "leave", by: "guest" });
  assert.deepEqual(seats(room)[1], ["bot:vanguard", "bot:vulture"]);
  const setup = matchSetup(room, "host");
  const bots = setup.teams.flatMap((team) => team.members).filter((member) => member.kind === "bot");
  assert.equal(bots.length, 5);
  assert.ok(bots.every((bot) => bot.archetype && bot.kit && BOUNTY.archetypes[bot.archetype]));
});

test("the raid launches only when every human is ready, then the room locks until the match ends", () => {
  let room = run(createRoom(), join("a"), join("b"), join("c"));
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setReady", by: "b", ready: true });
  assert.equal(room.phase, "lobby");
  assert.equal(applyAction(room, { type: "start", by: "a" }).error, ROOM_ERRORS.notReady);
  // a loadout change takes back a ready
  room = run(room, { type: "setLoadout", by: "b", kit: "recon" });
  assert.equal(room.players.b.ready, false);
  room = run(room, { type: "setReady", by: "b", ready: true }, { type: "setReady", by: "c", ready: true });
  assert.equal(room.phase, "launching");
  assert.equal(room.match, 1);
  for (const action of [join("d"), { type: "move", by: "a", squad: "alpha", seat: 1 }, { type: "setLoadout", by: "a", kit: "recon" }, { type: "setReady", by: "a", ready: false }])
    assert.equal(applyAction(room, action).error, ROOM_ERRORS.inMatch, action.type);
  room = run(room, { type: "endMatch", by: "a" });
  assert.equal(room.phase, "lobby");
  assert.ok(humans(room).every((player) => !player.ready), "everyone readies again for the next raid");
  // the one player still missing leaving also launches it
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setReady", by: "b", ready: true }, { type: "leave", by: "c" });
  assert.equal(room.phase, "launching");
  assert.equal(room.match, 2);
});

test("alone with bots, one ready launches; the host passes on when it leaves", () => {
  let room = run(createRoom(), join("solo"));
  room = run(room, { type: "setReady", by: "solo", ready: true });
  assert.equal(room.phase, "launching");
  room = run(createRoom(), join("a"), join("b"), { type: "leave", by: "a" });
  assert.equal(room.host, "b");
  assert.equal(applyAction(room, { type: "start", by: "a" }).error, ROOM_ERRORS.noPlayer);
  room = run(room, { type: "setReady", by: "b", ready: true }, { type: "endMatch", by: "b" }, { type: "setReady", by: "b", ready: true });
  assert.equal(room.phase, "launching");
});

test("the launch setup carries the squads, the local seat and every seat's kit into the raid", () => {
  let room = run(createRoom(), join("me", "我"), join("pal", "队友"));
  room = run(room,
    { type: "setLoadout", by: "me", character: "ghost", kit: "breacher" },
    { type: "setLoadout", by: "pal", kit: "recon" },
    { type: "move", by: "me", squad: "vultures", seat: 1 },
    { type: "setBot", by: "me", squad: "vultures", seat: 0, archetype: "vanguard", kit: "assault" },
    { type: "setReady", by: "me", ready: true }, { type: "setReady", by: "pal", ready: true });
  assert.equal(room.phase, "launching");
  const setup = matchSetup(room, "me");
  assert.equal(setup.own, "vultures");
  assert.deepEqual(setup.local, { id: "me", name: "我", character: "ghost", kit: "breacher", ready: true });
  const vultures = setup.teams.find((team) => team.id === "vultures");
  assert.deepEqual(vultures.members.map((m) => [m.kind, m.local, m.kit, m.archetype]), [["bot", false, "assault", "vanguard"], ["human", true, "breacher", "vanguard"]]);
  // the other human is in hounds; until there is a network, a bot carries that player's kit
  const hounds = setup.teams.find((team) => team.id === "hounds");
  assert.deepEqual(hounds.members[0], { seat: 0, kind: "human", id: "pal", name: "队友", local: false, character: "warden", kit: "recon", archetype: "vulture" });
  assert.equal(setup.teams.flatMap((team) => team.members).filter((member) => member.local).length, 1);
});

test("the local transport shares one room between clients and stamps who acted", async () => {
  const hub = createLocalTransport();
  const me = await hub.connect({ name: "Alpha", kit: "recon" });
  const seen = [];
  me.subscribe((room, action) => seen.push(action?.type ?? "now"));
  await assert.rejects(hub.connect({ name: "alpha" }), { message: ROOM_ERRORS.nameTaken });
  const pal = await hub.connect({ name: "Bravo" });
  assert.equal(me.room, pal.room);
  // a client cannot act for somebody else: `by` is overwritten
  const forged = await pal.send({ type: "setLoadout", by: me.id, kit: "breacher" });
  assert.equal(forged.ok, true);
  assert.equal(hub.room.players[me.id].kit, "recon");
  assert.equal(hub.room.players[pal.id].kit, "breacher");
  assert.equal((await me.send({ type: "move", squad: "alpha", seat: 9 })).error, ROOM_ERRORS.badSeat);
  await me.send({ type: "setReady", ready: true });
  await pal.leave();
  assert.equal(hub.room.phase, "launching");
  assert.deepEqual(seen, ["now", "join", "setLoadout", "setReady", "leave"]);
  assert.equal((await pal.send({ type: "setReady", ready: true })).ok, false);
});

test("nothing about players, rooms or loadouts is written to browser storage", async () => {
  const writes = [];
  const spy = { getItem: () => null, setItem: (key) => writes.push(key), removeItem: () => {}, clear: () => {} };
  const saved = { local: globalThis.localStorage, session: globalThis.sessionStorage };
  Object.defineProperty(globalThis, "localStorage", { value: spy, configurable: true, writable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: spy, configurable: true, writable: true });
  try {
    const hub = createLocalTransport();
    const client = await hub.connect({ name: "Ghost" });
    await client.send({ type: "setLoadout", character: "ghost", kit: "breacher" });
    await client.send({ type: "move", squad: "hounds", seat: 1 });
    await client.send({ type: "setReady", ready: true });
    const inventory = createInventory();
    inventory.setLoadout(matchSetup(hub.room, client.id).local);
    inventory.startMatch();
    inventory.endMatch({ won: true, kills: 2 });
    await client.send({ type: "endMatch" });
    await client.leave();
    assert.deepEqual(writes, []);
  } finally {
    Object.defineProperty(globalThis, "localStorage", { value: saved.local, configurable: true, writable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: saved.session, configurable: true, writable: true });
  }
  // and no game module reaches for storage except the device settings in the menus
  const root = new URL("../src/", import.meta.url).pathname;
  const users = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== "vendor") walk(file); continue; }
      if (!file.endsWith(".js")) continue;
      const text = fs.readFileSync(file, "utf8");
      if (/\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/.test(text)) users.push(path.relative(root, file));
    }
  };
  walk(root);
  assert.deepEqual(users.sort(), ["app/forget-saves.js", "ui/menus.js"]);
});
