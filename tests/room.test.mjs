import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOM, ROOM_ERRORS, allReady, applyAction, canMoveTo, createRoom, humans, isAdmin, matchSetup, seatOf, validateName } from "../src/net/room.js";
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
const admin = (by, name = by) => ({ type: "join", by, name, role: "admin" });
const seats = (room) => room.squads.map((squad) => squad.seats.map((seat) => seat.player || `bot:${seat.bot.archetype}`));

test("an empty room is two squads of three seats, every seat a ready bot with its default kit", () => {
  const room = createRoom();
  assert.equal(room.squads.length, 2);
  assert.deepEqual(room.squads.map((squad) => squad.id), BOUNTY.teams.map((team) => team.id));
  for (const squad of room.squads) assert.equal(squad.seats.length, ROOM.seatsPerSquad);
  assert.equal(ROOM.seatsPerSquad * room.squads.length, ROOM.maxHumans, "six humans can fill the room");
  // both squads field one of each bot; the first human's default mate (vanguard) sits next to it
  assert.deepEqual(seats(room), [["bot:sentinel", "bot:vanguard", "bot:vulture"], ["bot:vanguard", "bot:sentinel", "bot:vulture"]]);
  for (const squad of room.squads) for (const seat of squad.seats) assert.equal(seat.bot.kit, BOUNTY.archetypes[seat.bot.archetype].kit);
  assert.deepEqual(room.settings, { lockTeams: false, mode: "bounty", arena: "gallery", killsPerLevel: 1 });
  assert.equal(allReady(room), false, "nobody to start without a human");
  const setup = matchSetup(room, null);
  assert.ok(setup.teams.every((team) => team.members.length === 3 && team.members.every((member) => member.kind === "bot")));
  assert.deepEqual(setup.settings, room.settings);
});

test("up to six humans join, spread over the two squads; a seventh is turned away", () => {
  let room = createRoom();
  for (let i = 1; i <= 6; i++) room = run(room, join(`p${i}`, `玩家${i}`));
  assert.equal(humans(room).length, 6);
  assert.deepEqual(seats(room), [["p1", "p3", "p5"], ["p2", "p4", "p6"]]);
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
  assert.deepEqual(seats(room), [["a", "bot:vanguard", "bot:vulture"], ["b", "bot:sentinel", "bot:vulture"]]);
  room = run(room, { type: "setReady", by: "b", ready: true });
  // a joins b's squad: the hounds' second bot steps aside, a's old seat gets its bot back
  room = run(room, { type: "move", by: "a", squad: "hounds", seat: 1 });
  assert.deepEqual(seats(room), [["bot:sentinel", "bot:vanguard", "bot:vulture"], ["b", "a", "bot:vulture"]]);
  assert.deepEqual(seatOf(room, "a"), { squad: "hounds", seat: 1 });
  assert.equal(room.players.b.ready, true, "a move onto a bot seat does not touch anyone else");
  // swap seats with a human: both unready
  room = run(room, { type: "move", by: "a", squad: "hounds", seat: 0 });
  assert.deepEqual(seats(room)[1], ["a", "b", "bot:vulture"]);
  assert.equal(room.players.b.ready, false);
  // swap across squads
  room = run(room, { type: "move", by: "b", squad: "alpha", seat: 2 }, { type: "move", by: "a", squad: "alpha", seat: 2 });
  assert.deepEqual(seats(room)[1], ["b", "bot:sentinel", "bot:vulture"], "b took a's old seat");
  assert.deepEqual(seats(room)[0], ["bot:sentinel", "bot:vanguard", "a"]);
  assert.deepEqual(seatOf(room, "b"), { squad: "hounds", seat: 0 });
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "alpha", seat: 2 }).error, ROOM_ERRORS.sameSeat);
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "nowhere", seat: 0 }).error, ROOM_ERRORS.badSeat);
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "alpha", seat: 3 }).error, ROOM_ERRORS.badSeat);
});

test("bots fill every empty seat, stay ready, and only an admin or a squadmate re-tunes them", () => {
  let room = run(createRoom(), admin("boss"), join("guest"));
  // bots never count against readiness
  room = run(room, { type: "setReady", by: "boss", ready: true });
  assert.equal(room.phase, "lobby", "the guest is not ready yet");
  room = run(room, { type: "setReady", by: "boss", ready: false });
  // the guest re-tunes a bot in its own squad, not one in the other
  room = run(room, { type: "setBot", by: "guest", squad: "hounds", seat: 1, archetype: "vulture" });
  assert.deepEqual(room.squads[1].seats[1].bot, { archetype: "vulture", kit: "recon" }, "a new type brings its own kit");
  room = run(room, { type: "setBot", by: "guest", squad: "hounds", seat: 1, kit: "breacher" });
  assert.deepEqual(room.squads[1].seats[1].bot, { archetype: "vulture", kit: "breacher" });
  assert.equal(applyAction(room, { type: "setBot", by: "guest", squad: "alpha", seat: 1, archetype: "sentinel" }).error, ROOM_ERRORS.notAllowed);
  room = run(room, { type: "setBot", by: "boss", squad: "hounds", seat: 2, archetype: "sentinel" });
  assert.equal(applyAction(room, { type: "setBot", by: "boss", squad: "alpha", seat: 1, archetype: "boss" }).error, ROOM_ERRORS.badLoadout);
  // a seat a human leaves goes back to its bot
  room = run(room, { type: "leave", by: "guest" });
  assert.deepEqual(seats(room)[1], ["bot:vanguard", "bot:vulture", "bot:sentinel"]);
  const setup = matchSetup(room, "boss");
  const bots = setup.teams.flatMap((team) => team.members).filter((member) => member.kind === "bot");
  assert.equal(bots.length, 5);
  assert.ok(bots.every((bot) => bot.archetype && bot.kit && BOUNTY.archetypes[bot.archetype]));
});

test("the two entrances: a player runs its own seat, an admin runs the room", () => {
  let room = run(createRoom(), admin("boss", "管理员"), join("a"), join("b"));
  assert.equal(room.players.boss.role, "admin");
  assert.equal(room.players.a.role, "player");
  assert.equal(isAdmin(room, "boss"), true);
  assert.equal(isAdmin(room, "a"), false);
  assert.equal(run(createRoom(), { type: "join", by: "x", name: "x", role: "root" }).players.x.role, "player", "an unknown role is a player");
  assert.deepEqual(seats(room), [["boss", "b", "bot:vulture"], ["a", "bot:sentinel", "bot:vulture"]]);

  // settings, seating others, removing a player and the start button are the admin's alone
  for (const action of [
    { type: "setSettings", by: "a", killsPerLevel: 2 },
    { type: "assign", by: "a", player: "b", squad: "hounds", seat: 1 },
    { type: "kick", by: "a", player: "b" },
    { type: "start", by: "a" },
  ]) assert.equal(applyAction(room, action).error, ROOM_ERRORS.notAdmin, action.type);

  // what a room can be set to: only the offered values, and everyone readies again when the match changes
  room = run(room, { type: "setReady", by: "a", ready: true });
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", killsPerLevel: 7 }).error, ROOM_ERRORS.badSetting);
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", matchMinutes: 20 }).room, room, "a hunt's clock is not a setting");
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", mode: "bounty" }).room, room, "the same value changes nothing");
  room = run(room, { type: "setSettings", by: "boss", mode: "skirmish" });
  assert.equal(room.players.a.ready, false);
  assert.equal(matchSetup(room, "a").settings.mode, "skirmish");
  room = run(room, { type: "setSettings", by: "boss", mode: "bounty" });

  // locked teams: a player still moves inside its squad, not across; the admin seats anyone anywhere
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setSettings", by: "boss", lockTeams: true });
  assert.equal(room.players.a.ready, true, "locking the teams does not take back a ready");
  assert.equal(canMoveTo(room, "a", "alpha"), false);
  assert.equal(applyAction(room, { type: "move", by: "a", squad: "alpha", seat: 2 }).error, ROOM_ERRORS.teamsLocked);
  room = run(room, { type: "move", by: "a", squad: "hounds", seat: 2 });
  assert.deepEqual(seats(room)[1], ["bot:vanguard", "bot:sentinel", "a"]);
  room = run(room, { type: "move", by: "boss", squad: "hounds", seat: 0 }, { type: "assign", by: "boss", player: "a", squad: "alpha", seat: 0 });
  assert.deepEqual(seats(room), [["a", "b", "bot:vulture"], ["boss", "bot:sentinel", "bot:vulture"]]);
  // seating one human on another swaps them and takes back both readies
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setReady", by: "b", ready: true });
  room = run(room, { type: "assign", by: "boss", player: "a", squad: "alpha", seat: 1 });
  assert.deepEqual(seats(room)[0], ["b", "a", "bot:vulture"]);
  assert.equal(room.players.a.ready || room.players.b.ready, false);
  assert.equal(applyAction(room, { type: "assign", by: "boss", player: "a", squad: "alpha", seat: 1 }).error, ROOM_ERRORS.sameSeat);
  assert.equal(applyAction(room, { type: "assign", by: "boss", player: "nobody", squad: "alpha", seat: 0 }).error, ROOM_ERRORS.noTarget);
  assert.equal(applyAction(room, { type: "assign", by: "boss", player: "a", squad: "alpha", seat: 5 }).error, ROOM_ERRORS.badSeat);

  // removing a player gives the seat back to its bot; an admin cannot remove itself
  assert.equal(applyAction(room, { type: "kick", by: "boss", player: "boss" }).error, ROOM_ERRORS.kickSelf);
  assert.equal(applyAction(room, { type: "kick", by: "boss", player: "nobody" }).error, ROOM_ERRORS.noTarget);
  room = run(room, { type: "kick", by: "boss", player: "b" });
  assert.deepEqual(seats(room)[0], ["bot:sentinel", "a", "bot:vulture"]);
  assert.equal(applyAction(room, { type: "setReady", by: "b", ready: true }).error, ROOM_ERRORS.noPlayer);

  // start is the admin's ready: it waits for everyone else
  assert.equal(applyAction(room, { type: "start", by: "boss" }).error, ROOM_ERRORS.notReady);
  assert.equal(room.players.boss.ready, false, "a refused start changes nothing");
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "start", by: "boss" });
  assert.equal(room.phase, "countdown");
});

test("everyone ready starts a countdown that a ready taken back calls off; the launch locks the room until the match ends", () => {
  let room = run(createRoom(), join("a"), join("b"), join("c"));
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setReady", by: "b", ready: true });
  assert.equal(room.phase, "lobby");
  // a loadout change takes back a ready
  room = run(room, { type: "setLoadout", by: "b", kit: "recon" });
  assert.equal(room.players.b.ready, false);
  room = run(room, { type: "setReady", by: "b", ready: true }, { type: "setReady", by: "c", ready: true });
  // everyone ready starts the count, not the raid
  assert.equal(room.phase, "countdown");
  assert.equal(room.arm, 1);
  assert.equal(room.match, 0);
  // while it counts nothing changes but a ready taken back
  for (const action of [join("d"), { type: "move", by: "a", squad: "alpha", seat: 1 }, { type: "setLoadout", by: "a", kit: "recon" }, { type: "setSettings", by: "a", killsPerLevel: 2 }])
    assert.equal(applyAction(room, action).error, ROOM_ERRORS.counting, action.type);
  // a client cannot end the count itself, and a launch for another count does nothing
  assert.equal(applyAction(room, { type: "launch", by: "a", arm: 1 }).error, ROOM_ERRORS.unknown);
  assert.equal(applyAction(room, { type: "launch", arm: 7 }).room, room);
  room = run(room, { type: "setReady", by: "c", ready: false });
  assert.equal(room.phase, "lobby");
  assert.equal(applyAction(room, { type: "launch", arm: 1 }).room, room, "a count that was called off never launches");
  room = run(room, { type: "setReady", by: "c", ready: true });
  assert.equal(room.arm, 2, "a new count");
  // the count runs out: the raid launches and the room locks
  room = run(room, { type: "launch", arm: 2 });
  assert.equal(room.phase, "launching");
  assert.equal(room.match, 1);
  for (const action of [join("d"), { type: "move", by: "a", squad: "alpha", seat: 1 }, { type: "setLoadout", by: "a", kit: "recon" }, { type: "setReady", by: "a", ready: false }])
    assert.equal(applyAction(room, action).error, ROOM_ERRORS.inMatch, action.type);
  assert.equal(applyAction(room, { type: "launch", arm: 2 }).room, room, "one launch per count");
  room = run(room, { type: "endMatch", by: "a" });
  assert.equal(room.phase, "lobby");
  assert.ok(humans(room).every((player) => !player.ready), "everyone readies again for the next raid");
  // the one player still missing leaving also starts the count, and a ready one leaving does not stop it
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setReady", by: "b", ready: true }, { type: "leave", by: "c" });
  assert.equal(room.phase, "countdown");
  room = run(room, { type: "leave", by: "b" });
  assert.equal(room.phase, "countdown");
  assert.equal(room.arm, 3);
  room = run(room, { type: "launch", arm: 3 });
  assert.equal(room.match, 2);
  // the last player walking out of a count leaves an empty lobby
  room = run(createRoom(), join("x"), { type: "setReady", by: "x", ready: true }, { type: "leave", by: "x" });
  assert.equal(room.phase, "lobby");
});

test("alone with bots, one ready starts the count, with or without an admin in the room", () => {
  let room = run(createRoom(), join("solo"));
  room = run(room, { type: "setReady", by: "solo", ready: true });
  assert.equal(room.phase, "countdown");
  // the admin leaving does not hand the role on: the entrance decides it
  room = run(createRoom(), admin("a"), join("b"), { type: "leave", by: "a" });
  assert.equal(isAdmin(room, "b"), false);
  assert.equal(applyAction(room, { type: "start", by: "a" }).error, ROOM_ERRORS.noPlayer);
  assert.equal(applyAction(room, { type: "start", by: "b" }).error, ROOM_ERRORS.notAdmin);
  room = run(room, { type: "setReady", by: "b", ready: true }, { type: "launch", arm: 1 }, { type: "endMatch", by: "b" }, { type: "setReady", by: "b", ready: true });
  assert.equal(room.phase, "countdown");
  assert.equal(room.arm, 2);
});

test("the launch setup carries the squads, the local seat and every seat's kit into the raid", () => {
  let room = run(createRoom(), join("me", "我"), join("pal", "队友"));
  room = run(room,
    { type: "setLoadout", by: "me", character: "ghost", kit: "breacher" },
    { type: "setLoadout", by: "pal", kit: "recon" },
    { type: "move", by: "me", squad: "alpha", seat: 2 },
    { type: "setBot", by: "me", squad: "alpha", seat: 0, archetype: "vanguard", kit: "assault" },
    { type: "setReady", by: "me", ready: true }, { type: "setReady", by: "pal", ready: true }, { type: "launch", arm: 1 });
  assert.equal(room.phase, "launching");
  const setup = matchSetup(room, "me");
  assert.equal(setup.own, "alpha");
  assert.deepEqual(setup.local, { id: "me", name: "我", role: "player", character: "ghost", kit: "breacher", ready: true, credit: 0, gear: null, out: null });
  const alpha = setup.teams.find((team) => team.id === "alpha");
  assert.deepEqual(alpha.members.map((m) => [m.kind, m.local, m.kit, m.archetype]),
    [["bot", false, "assault", "vanguard"], ["bot", false, "breacher", "vanguard"], ["human", true, "breacher", "vanguard"]]);
  // the other human is in hounds; until there is a network, a bot carries that player's kit
  const hounds = setup.teams.find((team) => team.id === "hounds");
  assert.deepEqual(hounds.members[0], { seat: 0, kind: "human", id: "pal", name: "队友", local: false, character: "warden", kit: "recon", archetype: "vulture" });
  assert.equal(setup.teams.flatMap((team) => team.members).filter((member) => member.local).length, 1);
});

test("the local transport shares one room between clients and stamps who acted", async () => {
  const hub = createLocalTransport();
  // the admin entrance opens with a passphrase: any will do locally, none will not
  await assert.rejects(hub.connect({ name: "Alpha", kit: "recon", role: "admin" }), { code: "host", message: /请输入建房口令/ });
  assert.equal(humans(hub.room).length, 0, "a refused host is not in the room");
  const me = await hub.connect({ name: "Alpha", kit: "recon", role: "admin", passphrase: "anything" });
  assert.equal(hub.room.players[me.id].role, "admin", "the in-page transport grants the entrance asked for");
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
  assert.equal(hub.room.phase, "countdown");
  // a client cannot launch: the hub stamps `by` on it like on everything else
  assert.equal((await me.send({ type: "launch", arm: hub.room.arm })).ok, false);
  assert.equal(hub.launchNow().ok, true);
  assert.equal(hub.room.phase, "launching");
  assert.deepEqual(seen, ["now", "join", "setLoadout", "setReady", "leave", "launch"]);
  assert.equal((await pal.send({ type: "setReady", ready: true })).ok, false);
});

test("the local transport keeps the launch clock: it launches when the count runs out, not when it was called off", async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const hub = createLocalTransport({ countdownMs: 30 });
  const me = await hub.connect({ name: "Alpha" });
  await me.send({ type: "setReady", ready: true });
  assert.equal(hub.room.phase, "countdown");
  await me.send({ type: "setReady", ready: false });
  await wait(60);
  assert.equal(hub.room.phase, "lobby", "the clock of a count that was called off is dropped");
  assert.equal(hub.room.match, 0);
  await me.send({ type: "setReady", ready: true });
  await wait(60);
  assert.equal(hub.room.phase, "launching");
  assert.equal(hub.room.match, 1);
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

test("the admin picks the mode, the arena and the kills a gun; only offered values, and everyone readies again", () => {
  let room = run(createRoom(), admin("boss"), join("a"), { type: "setReady", by: "a", ready: true });
  assert.deepEqual(ROOM.modes, ["bounty", "skirmish"]);
  assert.deepEqual(ROOM.arenas, ["gallery", "tower", "station"]);
  assert.deepEqual(ROOM.killsPerLevel, [1, 2, 3]);
  for (const bad of [{ mode: "deathmatch" }, { arena: "moon" }, { killsPerLevel: 9 }, { killsPerLevel: "2" }, { mode: null }])
    assert.equal(applyAction(room, { type: "setSettings", by: "boss", ...bad }).error, ROOM_ERRORS.badSetting, JSON.stringify(bad));
  assert.equal(applyAction(room, { type: "setSettings", by: "a", mode: "skirmish" }).error, ROOM_ERRORS.notAdmin);
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", mode: "bounty", arena: "gallery", killsPerLevel: 1 }).room, room, "the same values change nothing");

  room = run(room, { type: "setSettings", by: "boss", mode: "skirmish" });
  assert.equal(room.settings.mode, "skirmish");
  assert.equal(room.players.a.ready, false, "a new mode takes every ready back");
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setSettings", by: "boss", arena: "tower" });
  assert.equal(room.settings.arena, "tower");
  assert.equal(room.players.a.ready, false);
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setSettings", by: "boss", killsPerLevel: 3 });
  assert.equal(room.settings.killsPerLevel, 3);
  assert.equal(room.players.a.ready, false);
  // locking the teams is not about the match: nobody is unreadied for it
  room = run(room, { type: "setReady", by: "a", ready: true }, { type: "setSettings", by: "boss", lockTeams: true });
  assert.equal(room.players.a.ready, true);
  // one bad field refuses the whole action
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", arena: "gallery", killsPerLevel: 7 }).error, ROOM_ERRORS.badSetting);
  assert.deepEqual(matchSetup(room, "a").settings, { lockTeams: true, mode: "skirmish", arena: "tower", killsPerLevel: 3 });
  // counting down, the settings are frozen like everything else
  room = run(room, { type: "start", by: "boss" });
  assert.equal(room.phase, "countdown");
  assert.equal(applyAction(room, { type: "setSettings", by: "boss", mode: "bounty" }).error, ROOM_ERRORS.counting);
});

test("cores carried out without the Boss's are seconds on the next hunt's clock, for as long as a squad keeps doing it", () => {
  let room = run(createRoom(), admin("me"), join("pal"));
  const play = (results, by = "me") => {
    room = run(room, { type: "setReady", by: "me", ready: true }, { type: "setReady", by: "pal", ready: true });
    room = run(room, { type: "launch", arm: room.arm });
    room = run(room, { type: "endMatch", by, results });
  };
  const partial = (cores) => ({ result: "partial", cores }), lost = { result: "lost", cores: 0 }, { perCore, max } = BOUNTY.carryover;
  const credits = () => ["me", "pal"].map((id) => room.players[id].credit);
  assert.equal(matchSetup(room, "me").bonus, 0);
  play({ alpha: partial(1), hounds: lost });
  assert.deepEqual(credits(), [perCore, 0]);
  assert.equal(matchSetup(room, "pal").bonus, perCore, "the better squad's is on everybody's clock");
  play({ alpha: partial(2), hounds: partial(1) });
  assert.deepEqual(credits(), [max, perCore], "added up, to a limit");
  assert.equal(matchSetup({ ...room, settings: { ...room.settings, mode: "skirmish" } }, "me").bonus, 0);
  play({ alpha: { result: "full", cores: 1 }, hounds: partial(9) });
  assert.deepEqual(credits(), [0, max], "a hunt that was won, or lost, starts over");
  play(undefined);
  assert.deepEqual(credits(), [0, max], "one that was called off changes nothing");
});

test("whoever got out of a hunt left early goes into the next one with what they had on them, and picks no kit", () => {
  const gear = { guns: ["zeus", "m77"], armor: ["vest_3", 41], items: [["medkit", 1], ["ammo_light", 60]] }, other = { ...gear, guns: ["bully", null] };
  const partial = { result: "partial", cores: 1 }, lost = { result: "lost", cores: 0 };
  let room = run(createRoom(), admin("me"), join("pal"), join("mate"));
  const launch = () => { room = run(room, ...["me", "pal", "mate"].map((by) => ({ type: "setReady", by, ready: true }))); room = run(room, { type: "launch", arm: room.arm }); };
  const keep = (by, what = gear, match = room.match) => ({ type: "keep", by, match, gear: what });
  const kept = () => ["me", "pal", "mate"].map((id) => room.players[id].gear?.guns[0] ?? null);
  assert.deepEqual([seatOf(room, "me").squad, seatOf(room, "pal").squad, seatOf(room, "mate").squad], ["alpha", "hounds", "alpha"]);

  assert.equal(applyAction(room, keep("me")).ok, false, "nothing was played yet");
  launch();
  assert.equal(applyAction(room, keep("me", gear, room.match - 1)).ok, false, "not that match");
  for (const bad of [null, {}, { ...gear, guns: ["core_matin"] }, { ...gear, guns: [] }, { ...gear, armor: ["vest_3", 900] }, { ...gear, items: [["medkit", 50]] }, { ...gear, items: [["core_matin", 1]] }, { ...gear, items: Array(13).fill(["bandage", 1]) }])
    assert.equal(applyAction(room, keep("me", bad)).ok, false, JSON.stringify(bad));
  room = run(room, keep("me"), keep("pal", other));
  assert.deepEqual(kept(), [null, null, null], "not before the host says how it went");
  room = run(room, { type: "endMatch", by: "me", results: { alpha: partial, hounds: lost } });
  assert.deepEqual(kept(), ["zeus", null, null], "a squad that did not get out keeps nothing, nor does a mate left behind");
  assert.deepEqual(["me", "pal", "mate"].map((id) => room.players[id].out), [{ match: 1, cores: 1 }, null, { match: 1, cores: 1 }]);
  room = run(room, keep("mate", other));
  assert.deepEqual(kept(), ["zeus", null, "bully"], "word that comes just after the results still counts");
  assert.equal(applyAction(room, keep("pal")).ok, false);

  // in the lobby: no kit, but another operator, and 3v3 对抗 with a kit of one's own
  assert.equal(applyAction(room, { type: "setLoadout", by: "me", kit: "recon" }).error, ROOM_ERRORS.gearKept);
  room = run(room, { type: "setLoadout", by: "me", character: "ghost" }, { type: "setLoadout", by: "pal", kit: "recon" });
  assert.deepEqual(matchSetup(room, "me").local.gear, gear);
  room = run(room, { type: "setSettings", by: "me", mode: "skirmish" }, { type: "setLoadout", by: "me", kit: "recon" });
  assert.equal(matchSetup(room, "me").local.gear, null, "a skirmish hands out its own");
  launch();
  room = run(room, { type: "endMatch", by: "me" }, { type: "setSettings", by: "me", mode: "bounty" });
  assert.deepEqual(kept(), ["zeus", null, "bully"], "and what they brought back is still there after it");

  launch();
  room = run(room, { type: "endMatch", by: "me" });
  assert.deepEqual(kept(), ["zeus", null, "bully"], "a hunt that was called off changes nothing");
  launch();
  room = run(room, keep("me", other), { type: "endMatch", by: "me", results: { alpha: partial, hounds: partial } });
  assert.deepEqual(kept(), ["bully", null, null], "as they stood this time; and a mate who fell has lost theirs");
  launch();
  room = run(room, keep("me"), { type: "endMatch", by: "me", results: { alpha: { result: "full", cores: 0 }, hounds: lost } });
  assert.deepEqual(kept(), [null, null, null], "a hunt that was won starts everybody over");
  room = run(room, { type: "setLoadout", by: "me", kit: "assault" });
});
