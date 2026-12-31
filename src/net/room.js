// The pre-raid room as plain data and one pure reducer. Two squads of three seats (BOUNTY.teams),
// up to six humans, bots in every seat without one. Nothing here touches the DOM, the clock or any
// storage: a transport (src/net/local-transport.js today, a socket server later) owns one room,
// runs `applyAction` on every request and hands the new room to everyone in it.
//
//   room      { id, phase: "lobby" | "countdown" | "launching", players: { [id]: player }, order: [id], squads, settings, match, arm, seed, host }
//   player    { id, name, role: "admin" | "player", character, kit, ready, credit, gear, out }
//             credit: seconds a hunt left early has earned them for the next one (src/match/carryover.js)
//             gear: what they came out of it with and go into the next hunt with, instead of a kit
//             (src/match/kept-gear.js); null without any
//             out: { match, cores } of the hunt their squad left early, null after any other
//   squad     { id, name, callsign, opening, seats: [seat, seat, seat] }
//   seat      { player: id | null, bot: { archetype, kit } }   the bot plays the seat while it is empty
//   settings  { lockTeams, mode, arena, killsPerLevel }
//             mode "bounty" (赏金撤离) or "skirmish" (3v3 对抗: a shared weapon ladder in one arena, src/match/skirmish-config.js);
//             arena and killsPerLevel are the skirmish's, kept while the room plays bounty
//
// There are two ways in. A player picks an operator and a kit, readies up, and may change seats
// unless the teams are locked. An admin is a player who also runs the room: its settings, who sits
// where, every bot, removing a player and starting the raid. Which entrance a client may use is
// the transport's decision: it stamps `role` on join, as it stamps `by` on everything; the in-page
// transport grants what the title screen asked for.
//
// Actions carry `by`, the acting player's id (never set by the client):
//   join { name, role?, character?, kit? }   leave   setLoadout { character?, kit? }   setReady { ready }
//   move { squad, seat }                       your own seat
//   setBot { squad, seat, archetype?, kit? }   an admin, or a human in that squad
//   assign { player, squad, seat }   setSettings { lockTeams?, mode?, arena?, killsPerLevel? }   kick { player }   start   (admin)
//   keep { match, gear }                       what this player got out of that hunt with, from their own page:
//                                              theirs once the host's results say their squad left early
//   endMatch { results? }                      results: how it went, { [squad]: { result, cores } }; only the
//                                              match's host is believed, once a match, also when it is late
//   launch { arm, seed? }                      the transport's own, never a client's (it carries no `by`)
// The moment every human is ready (bots always are) the room starts counting down: phase
// "countdown", `arm` one higher. The transport keeps the clock and sends `launch` for that `arm`
// ROOM.countdownSeconds later. Until then a ready taken back returns the room to the lobby;
// nothing else can change while it counts.
//
// A launch also fixes two things every client of a networked match has to agree on: `seed`, the
// number the authority drew for this match (every client deals the same insertions, strongholds
// and loot from it; null when the transport gives none, and the page uses its own), and `host`, the
// player whose browser runs the garrison, the bots and the rules for everyone (matchHost()).
import { BOUNTY } from "../match/bounty-config.js";
import { creditAfter } from "../match/carryover.js";
import { readGear } from "../match/kept-gear.js";
import { MODES, SKIRMISH } from "../match/skirmish-config.js";
import { KITS } from "../raid/kits.js";
import { CHARACTERS } from "../raid/characters.js";

export const ROOM = {
  maxHumans: 6,
  seatsPerSquad: 3,
  nameMax: 12, // characters, not bytes: 12 CJK characters fit as well as 12 letters
  // The bot each seat falls back to, by the slot BOUNTY.teams names for it.
  seatBot: { player: "sentinel", mate: BOUNTY.mateDefault },
  countdownSeconds: 3, // from everyone ready to the launch; a ready taken back in that time calls it off
  modes: MODES.map((mode) => mode.id),
  arenas: Object.keys(SKIRMISH.arenas),
  killsPerLevel: SKIRMISH.killsOptions,
  settings: { lockTeams: false, mode: MODES[0].id, arena: SKIRMISH.arenaDefault, killsPerLevel: SKIRMISH.killsPerLevel },
};
// Settings that change what match everyone readied for: changing one takes every ready back.
const MATCH_SETTINGS = ["mode", "arena", "killsPerLevel"];

export const ROOM_ERRORS = {
  nameEmpty: "请输入代号",
  nameLong: `代号最多 ${ROOM.nameMax} 个字`,
  nameBad: "代号不能包含控制字符",
  nameTaken: "这个代号已经有人用了",
  full: `房间已满（最多 ${ROOM.maxHumans} 名真人玩家）`,
  inMatch: "对局进行中，结束后再操作",
  counting: "正在出击倒计时，取消准备后才能调整",
  noPlayer: "你不在这个房间里",
  noTarget: "房间里没有这名玩家",
  badSeat: "没有这个座位",
  sameSeat: "已经在这个座位上",
  badLoadout: "没有这个干员或装备包",
  gearKept: "上一局的装备还在身上，换不了装备包",
  badSetting: "没有这个房间设置",
  notAllowed: "只有管理员或同队玩家可以调整这名 AI",
  teamsLocked: "阵营已锁定，换阵营请找管理员",
  notAdmin: "只有管理员可以这样做",
  kickSelf: "不能把自己移出房间",
  notReady: "还有玩家没有准备",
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
    players: {},
    order: [],
    settings: { ...ROOM.settings },
    match: 0, // launches so far: a new value tells every client a raid is starting
    arm: 0, // countdowns so far: a new value tells every client one has begun
    seed: null, // the launched match's seed, from the authority (null: each page deals its own)
    host: null, // the launched match's host: the player whose browser runs its world
    settled: 0, // the last match whose results are in the players' credits
    brought: {}, // player id -> gear they say they got out of this match with, until it is settled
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

// Whether this player goes into the next match with what they brought back, so that no kit is theirs to
// pick. 3v3 对抗 hands out its own guns and a kit's supplies: there they pick as ever, and what they
// brought back waits.
export const keepsGear = (room, player) => Boolean(player?.gear) && room.settings.mode === "bounty";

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
export const isAdmin = (room, playerId) => room?.players[playerId]?.role === "admin";
// Whose browser runs a match's world: the admin who has been in the room longest, else whoever has.
export const matchHost = (room) => room.order.find((id) => room.players[id]?.role === "admin") || room.order[0] || null;

export function seatOf(room, playerId) {
  for (const squad of room.squads)
    for (let index = 0; index < squad.seats.length; index++)
      if (squad.seats[index].player === playerId) return { squad: squad.id, seat: index };
  return null;
}

// Who may change a bot: an admin, or a human in the same squad.
export function canEditBot(room, by, squadId) {
  if (isAdmin(room, by)) return true;
  return seatOf(room, by)?.squad === squadId;
}

// Whether `by` may take a seat in `squadId` itself: always inside its own squad, and across squads
// unless the admin locked the teams.
export function canMoveTo(room, by, squadId) {
  if (isAdmin(room, by) || !room.settings.lockTeams) return true;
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
// What an action names is looked up as the room's own: a seat by its number, a player by an id the
// room holds. Over a network the fields are whatever a client sent.
const seatAt = (squad, index) => (squad && Number.isInteger(index) ? squad.seats[index] || null : null);
const playerOf = (room, id) => (typeof id === "string" && Object.hasOwn(room.players, id) ? room.players[id] : null);

function unready(room, ...ids) {
  for (const id of ids) if (room.players[id]) room.players[id].ready = false;
}

// Everyone ready starts the count; anyone not ready any more calls it off.
function launchIfReady(room) {
  if (room.phase === "lobby" && allReady(room)) {
    room.phase = "countdown";
    room.arm++;
  } else if (room.phase === "countdown" && !allReady(room)) {
    room.phase = "lobby";
  }
}

// Put a human on a seat. Bots belong to their seat; a human in the way swaps places with the mover.
function seatPlayer(room, playerId, squad, index) {
  const from = seatOf(room, playerId);
  const target = squad.seats[index];
  const other = target.player;
  squadById(room, from.squad).seats[from.seat].player = other;
  target.player = playerId;
  unready(room, playerId, other);
}

function removePlayer(room, playerId) {
  const at = seatOf(room, playerId);
  if (at) squadById(room, at.squad).seats[at.seat].player = null;
  delete room.players[playerId];
  room.order = room.order.filter((id) => id !== playerId);
  if (!room.order.length) room.phase = "lobby";
  else launchIfReady(room); // the last one not ready is gone
}

// What the match just played leaves each player for the next one. A squad's own result counts for all
// of it, whoever of them got out; their gear is their own. True when anything was written.
function settle(room, by, results) {
  if (!results || typeof results !== "object" || by !== room.host || room.settled === room.match) return false;
  room.settled = room.match;
  for (const player of humans(room)) {
    const squad = seatOf(room, player.id)?.squad;
    if (!squad || !Object.hasOwn(results, squad)) continue;
    const outcome = results[squad], early = outcome?.result === "partial";
    player.credit = creditAfter(player.credit, outcome);
    player.out = early ? { match: room.match, cores: Math.max(0, Math.min(9, Math.floor(Number(outcome.cores) || 0))) } : null;
    player.gear = (early && room.brought[player.id]) || null;
  }
  room.brought = {};
  return true;
}

const fail = (room, error) => ({ ok: false, room, error });

// The reducer. Returns { ok, room, error }; the input room is never modified.
export function applyAction(current, action) {
  if (!action || typeof action.type !== "string") return fail(current, ROOM_ERRORS.unknown);
  const room = clone(current);
  const by = action.by;
  const me = room.players[by];
  const admin = me?.role === "admin";
  // Counting down, only a ready taken back or somebody leaving gets through; in a match, nothing.
  const counting = room.phase === "countdown";
  const calm = counting && (action.type === "setReady" || action.type === "leave" || action.type === "launch");
  if (counting && !calm && action.type !== "endMatch") return fail(current, ROOM_ERRORS.counting);
  const locked = room.phase === "launching";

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
      const role = action.role === "admin" ? "admin" : "player";
      room.players[by] = { id: by, name: named.name, role, character, kit, ready: false, credit: 0, gear: null, out: null };
      room.order.push(by);
      seat.squad.seats[seat.index].player = by;
      break;
    }
    case "leave": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      removePlayer(room, by);
      break;
    }
    case "move": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const squad = squadById(room, action.squad);
      if (!seatAt(squad, action.seat)) return fail(current, ROOM_ERRORS.badSeat);
      const from = seatOf(room, by);
      if (from.squad === squad.id && from.seat === action.seat) return fail(current, ROOM_ERRORS.sameSeat);
      if (!canMoveTo(room, by, squad.id)) return fail(current, ROOM_ERRORS.teamsLocked);
      seatPlayer(room, by, squad, action.seat);
      break;
    }
    case "assign": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (!admin) return fail(current, ROOM_ERRORS.notAdmin);
      const who = playerOf(room, action.player);
      if (!who) return fail(current, ROOM_ERRORS.noTarget);
      const squad = squadById(room, action.squad);
      if (!seatAt(squad, action.seat)) return fail(current, ROOM_ERRORS.badSeat);
      const from = seatOf(room, who.id);
      if (from.squad === squad.id && from.seat === action.seat) return fail(current, ROOM_ERRORS.sameSeat);
      seatPlayer(room, who.id, squad, action.seat);
      break;
    }
    case "setLoadout": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const character = action.character ?? me.character;
      const kit = action.kit ?? me.kit;
      if (!CHARACTER_IDS.includes(character) || !KIT_IDS.includes(kit)) return fail(current, ROOM_ERRORS.badLoadout);
      if (character === me.character && kit === me.kit) return { ok: true, room: current };
      if (kit !== me.kit && keepsGear(room, me)) return fail(current, ROOM_ERRORS.gearKept);
      Object.assign(me, { character, kit, ready: false });
      break;
    }
    case "setBot": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      const squad = squadById(room, action.squad);
      const seat = seatAt(squad, action.seat);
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
    case "setSettings": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (!admin) return fail(current, ROOM_ERRORS.notAdmin);
      const next = { ...room.settings };
      if (action.lockTeams !== undefined) next.lockTeams = Boolean(action.lockTeams);
      for (const [key, allowed] of [["mode", ROOM.modes], ["arena", ROOM.arenas], ["killsPerLevel", ROOM.killsPerLevel]]) {
        if (action[key] === undefined) continue;
        if (!allowed.includes(action[key])) return fail(current, ROOM_ERRORS.badSetting);
        next[key] = action[key];
      }
      const changed = Object.keys(next).filter((key) => next[key] !== room.settings[key]);
      if (!changed.length) return { ok: true, room: current };
      // Nobody is launched into a raid whose mode or arena changed after they readied.
      if (changed.some((key) => MATCH_SETTINGS.includes(key))) unready(room, ...room.order);
      room.settings = next;
      break;
    }
    case "kick": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (!admin) return fail(current, ROOM_ERRORS.notAdmin);
      if (action.player === by) return fail(current, ROOM_ERRORS.kickSelf);
      if (!playerOf(room, action.player)) return fail(current, ROOM_ERRORS.noTarget);
      removePlayer(room, action.player);
      break;
    }
    case "setReady": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      me.ready = Boolean(action.ready);
      launchIfReady(room);
      break;
    }
    // The admin's own go: it counts as the admin's ready, and needs everyone else's.
    case "start": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      if (locked) return fail(current, ROOM_ERRORS.inMatch);
      if (!admin) return fail(current, ROOM_ERRORS.notAdmin);
      me.ready = true;
      if (!allReady(room)) return fail(current, ROOM_ERRORS.notReady);
      launchIfReady(room);
      break;
    }
    // The count ran out. Only the transport says so, and only for the count it started.
    case "launch": {
      if (by != null) return fail(current, ROOM_ERRORS.unknown);
      if (room.phase !== "countdown" || action.arm !== room.arm) return { ok: true, room: current };
      room.phase = "launching";
      room.match++;
      room.seed = Number.isFinite(action.seed) ? action.seed >>> 0 : null;
      room.host = matchHost(room);
      room.brought = {};
      break;
    }
    // It may come before the host's results or just after them, and once they are in it is only taken
    // from somebody whose squad did leave early.
    case "keep": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      const gear = readGear(action.gear), settled = room.settled === room.match;
      if (!gear || !room.match || action.match !== room.match || counting) return fail(current, ROOM_ERRORS.unknown);
      if (!settled && locked) room.brought[by] = gear;
      else if (settled && me.out?.match === room.match && !me.gear) me.gear = gear;
      else return fail(current, ROOM_ERRORS.unknown);
      break;
    }
    case "endMatch": {
      if (!me) return fail(current, ROOM_ERRORS.noPlayer);
      const news = settle(room, by, action.results);
      if (room.phase !== "launching") return { ok: true, room: news ? room : current };
      room.phase = "lobby";
      unready(room, ...room.order);
      break;
    }
    default:
      return fail(current, ROOM_ERRORS.unknown);
  }
  return { ok: true, room, error: null };
}

// What a launch hands the raid: both squads with their three seats resolved to a human or a bot,
// which one is this client, the room's settings, the match's seed and host, and the seconds its
// clock opens with on top (`bonus`: the best any of its players has earned). A human seat that
// is not this client is the real player when the transport carries a match (src/net/match-link.js),
// and is played by a bot with that player's kit when it does not.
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
  const bonus = room.settings.mode === "bounty" ? Math.max(0, ...humans(room).map((player) => player.credit || 0)) : 0;
  return { match: room.match, bonus, own, local: local && { ...local, gear: keepsGear(room, local) ? local.gear : null }, teams, settings: { ...room.settings }, seed: room.seed ?? null, host: room.host ?? null };
}

// The bot behaviour that stands in for a remote human: the archetype that carries that kit.
export function archetypeForKit(kit) {
  return ARCHETYPE_IDS.find((id) => BOUNTY.archetypes[id].kit === kit) || BOUNTY.mateDefault;
}
