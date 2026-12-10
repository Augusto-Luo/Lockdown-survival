// The pre-raid room as plain data and one pure reducer. Three squads of two seats (BOUNTY.teams),
// up to six humans, bots in every seat without one. Nothing here touches the DOM, the clock or any
// storage: a transport (src/net/local-transport.js today, a socket server later) owns one room,
// runs `applyAction` on every request and hands the new room to everyone in it.
//
//   room    { id, phase: "lobby" | "launching", host, players: { [id]: player }, order: [id], squads, match }
//   player  { id, name, character, kit, ready }
//   squad   { id, name, callsign, opening, seats: [seat, seat] }
//   seat    { player: id | null, bot: { archetype, kit } }   the bot plays the seat while it is empty
//
// Actions carry `by`, the acting player's id, which the transport stamps (never the client):
//   join { name, character?, kit? }   leave   move { squad, seat }   setLoadout { character?, kit? }
//   setBot { squad, seat, archetype?, kit? }   setReady { ready }   start   endMatch
// A launch happens by itself the moment every human is ready; bots are always ready.
import { BOUNTY } from "../match/bounty-config.js";
import { KITS } from "../raid/kits.js";
import { CHARACTERS } from "../raid/characters.js";

export const ROOM = {
  maxHumans: 6,
  seatsPerSquad: 2,
  nameMax: 12, // characters, not bytes: 12 CJK characters fit as well as 12 letters
  // The bot each seat falls back to, by the slot BOUNTY.teams names for it.
  seatBot: { player: "sentinel", mate: BOUNTY.mateDefault },
};

export const ROOM_ERRORS = {
  nameEmpty: "请输入代号",
  nameLong: `代号最多 ${ROOM.nameMax} 个字`,
  nameBad: "代号不能包含控制字符",
  nameTaken: "这个代号已经有人用了",
  full: `房间已满（最多 ${ROOM.maxHumans} 名真人玩家）`,
  inMatch: "对局进行中，结束后再操作",
  noPlayer: "你不在这个房间里",
  badSeat: "没有这个座位",
  sameSeat: "你已经在这个座位上",
  badLoadout: "没有这个干员或装备包",
  notAllowed: "只有房主或同队玩家可以调整这名 AI",
  notReady: "还有玩家没有准备",
  notHost: "只有房主可以开始",
  unknown: "未知操作",
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const KIT_IDS = KITS.map((kit) => kit.id);
const CHARACTER_IDS = Object.keys(CHARACTERS);
const ARCHETYPE_IDS = Object.keys(BOUNTY.archetypes);

export function createRoom({ id = "local", config = BOUNTY } = {}) {
  return {
    id,
    phase: "lobby",
    host: null,
    players: {},
    order: [],
    match: 0, // launches so far: a new value tells every client a raid is starting
    squads: config.teams.map((team) => ({
      id: team.id,
      name: team.name,
      callsign: team.callsign,
      opening: team.opening || null,
      seats: team.members.slice(0, ROOM.seatsPerSquad).map((slot) => {
        const archetype = config.archetypes[slot] ? slot : ROOM.seatBot[slot] || config.mateDefault;
        return { player: null, bot: { archetype, kit: config.archetypes[archetype].kit } };
      }),
    })),
  };
}

// Trimmed, 1..nameMax characters, no control characters, unique among the room's humans
// (case- and width-insensitive).
export function validateName(raw, room = null, self = null) {
  const name = String(raw ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: ROOM_ERRORS.nameEmpty };
  if ([...name].length > ROOM.nameMax) return { ok: false, error: ROOM_ERRORS.nameLong };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return { ok: false, error: ROOM_ERRORS.nameBad };
  const key = name.toLowerCase();
  if (room && Object.values(room.players).some((player) => player.id !== self && player.name.toLowerCase() === key))
    return { ok: false, error: ROOM_ERRORS.nameTaken };
  return { ok: true, name };
}

export const humans = (room) => room.order.map((id) => room.players[id]).filter(Boolean);
export const allReady = (room) => humans(room).length > 0 && humans(room).every((player) => player.ready);

export function seatOf(room, playerId) {
  for (const squad of room.squads)
    for (let index = 0; index < squad.seats.length; index++)
      if (squad.seats[index].player === playerId) return { squad: squad.id, seat: index };
  return null;
}

// Who may change a bot: the host, or a human in the same squad.
export function canEditBot(room, by, squadId) {
  if (by === room.host) return true;
  return seatOf(room, by)?.squad === squadId;
}

// Seats for a newcomer: the squad with the fewest humans first, then the earlier squad and seat.
function freeSeat(room) {
  let best = null;
  room.squads.forEach((squad, order) => {
    const taken = squad.seats.filter((seat) => seat.player).length;
    squad.seats.forEach((seat, index) => {
      if (seat.player) return;
      const score = taken * 100 + order * 10 + index;
      if (!best || score < best.score) best = { squad, index, score };
    });
  });
  return best;
}

function squadById(room, id) {
  return room.squads.find((squad) => squad.id === id) || null;
}

function unready(room, ...ids) {
  for (const id of ids) if (room.players[id]) room.players[id].ready = false;
}

function launchIfReady(room) {
  if (room.phase === "lobby" && allReady(room)) {
    room.phase = "launching";
    room.match++;
  }
}

const fail = (room, error) => ({ ok: false, room, error });

// The reducer. Returns { ok, room, error }; the input room is never modified.
export function applyAction(current, action) {
  if (!action || typeof action.type !== "string") return fail(current, ROOM_ERRORS.unknown);
  const room = clone(current);
  const by = action.by;
  const me = room.players[by];
  const locked = room.phase !== "lobby";

  switch (action.type) {
    case "join": {
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (!by || me) return fail(current, ROOM_ERRORS.unknown);
      const named = validateName(action.name, room);
      if (!named.ok) return fail(current, named.error);
      if (humans(room).length >= ROOM.maxHumans) return fail(current, ROOM_ERRORS.full);
      const seat = freeSeat(room);
      if (!seat) return fail(current, ROOM_ERRORS.full);
      const character = CHARACTER_IDS.includes(action.character) ? action.character : CHARACTER_IDS[0];
      const kit = KIT_IDS.includes(action.kit) ? action.kit : KIT_IDS[0];
      room.players[by] = { id: by, name: named.name, character, kit, ready: false };
      room.order.push(by);
      seat.squad.seats[seat.index].player = by;
      if (!room.host) room.host = by;
      break;
    }
    case "leave": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      const at = seatOf(room, by);
      if (at) squadById(room, at.squad).seats[at.seat].player = null;
      delete room.players[by];
      room.order = room.order.filter((id) => id !== by);
      if (room.host === by) room.host = room.order[0] || null;
      if (!room.order.length) room.phase = "lobby";
      else launchIfReady(room); // the last one not ready left
      break;
    }
    case "move": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const squad = squadById(room, action.squad);
      const target = squad?.seats[action.seat];
      if (!target) return fail(current, ROOM_ERRORS.badSeat);
      const from = seatOf(room, by);
      if (from.squad === squad.id && from.seat === action.seat) return fail(current, ROOM_ERRORS.sameSeat);
      // Bots belong to their seat; a human in the way swaps places with the mover.
      const other = target.player;
      squadById(room, from.squad).seats[from.seat].player = other;
      target.player = by;
      unready(room, by, other);
      break;
    }
    case "setLoadout": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const character = action.character ?? me.character;
      const kit = action.kit ?? me.kit;
      if (!CHARACTER_IDS.includes(character) || !KIT_IDS.includes(kit)) return fail(current, ROOM_ERRORS.badLoadout);
      if (character === me.character && kit === me.kit) return { ok: true, room: current };
      Object.assign(me, { character, kit, ready: false });
      break;
    }
    case "setBot": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const squad = squadById(room, action.squad);
      const seat = squad?.seats[action.seat];
      if (!seat) return fail(current, ROOM_ERRORS.badSeat);
      if (!canEditBot(room, by, squad.id)) return fail(current, ROOM_ERRORS.notAllowed);
      const archetype = action.archetype ?? seat.bot.archetype;
      if (!ARCHETYPE_IDS.includes(archetype)) return fail(current, ROOM_ERRORS.badLoadout);
      // A new bot type brings its own kit unless one is named.
      const kit = action.kit ?? (action.archetype ? BOUNTY.archetypes[archetype].kit : seat.bot.kit);
      if (!KIT_IDS.includes(kit)) return fail(current, ROOM_ERRORS.badLoadout);
      seat.bot = { archetype, kit };
      break;
    }
    case "setReady": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      me.ready = Boolean(action.ready);
      launchIfReady(room);
      break;
    }
    case "start": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (by !== room.host) return fail(current, ROOM_ERRORS.notHost);
      if (!allReady(room)) return fail(current, ROOM_ERRORS.notReady);
      launchIfReady(room);
      break;
    }
    case "endMatch": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (room.phase !== "launching") return { ok: true, room: current };
      room.phase = "lobby";
      unready(room, ...room.order);
      break;
    }
    default:
      return fail(current, ROOM_ERRORS.unknown);
  }
  return { ok: true, room, error: null };
}

// What a launch hands the raid: every squad with its two seats resolved to a human or a bot, and
// which one is this client. A human seat that is not this client is played by a bot with that
// player's kit until a network layer carries the real player.
export function matchSetup(room, localId) {
  const local = room.players[localId] || null;
  const own = seatOf(room, localId)?.squad || null;
  const teams = room.squads.map((squad) => ({
    id: squad.id,
    name: squad.name,
    callsign: squad.callsign,
    opening: squad.opening,
    members: squad.seats.map((seat, index) => {
      const player = seat.player && room.players[seat.player];
      if (player) {
        return {
          seat: index, kind: "human", id: player.id, name: player.name, local: player.id === localId,
          character: player.character, kit: player.kit, archetype: archetypeForKit(player.kit),
        };
      }
      return { seat: index, kind: "bot", id: null, name: BOUNTY.archetypes[seat.bot.archetype].name, local: false, character: null, ...seat.bot };
    }),
  }));
  return { match: room.match, own, local: local && { ...local }, teams };
}

// The bot behaviour that stands in for a remote human: the archetype that carries that kit.
export function archetypeForKit(kit) {
  return ARCHETYPE_IDS.find((id) => BOUNTY.archetypes[id].kit === kit) || BOUNTY.mateDefault;
}
