#!/usr/bin/env node
// The relay: one room, up to six players, over WebSocket. It does three things and no gameplay:
//
//   keeps the room      the same pure reducer the page runs (src/net/room.js), behind the same hub
//                       (src/net/local-transport.js): it stamps `by`, keeps the launch countdown
//                       and puts a seed on every launch
//   checks the door     the admin entrance asks src/net/host-key.js for the passphrase; the key
//                       lives here (HOST_KEY), not in the pages
//   passes messages     whatever players of a match send each other ("m") goes on untouched: the
//                       relay never looks inside, runs no rules and judges nothing
//
// The room is here and not in the host's page because the relay has to know who is in it anyway
// (to check the door, to pass messages, to notice a closed socket), the reducer is forty lines of
// seat bookkeeping, and a room kept by the host would die with the host's connection and put two
// hops between every other player and their own lobby clicks.
//
// Wire format: one JSON object per WebSocket text message.
//
//   client -> relay
//     { t: "join", v, name, role?, passphrase?, character?, kit? }     first message, once
//     { t: "act", n, action }                 a room action; `by` is stamped here, `cid` passes through
//     { t: "m", d, to? }                      match traffic for everyone else in the room, or for `to`
//     { t: "leave" }
//   relay -> client
//     { t: "joined", id, room }               the id this player was given, and the room as it is
//     { t: "refused", code, error }           "host" (the passphrase), "closed" (no room open yet),
//                                             "join" (name, full, a match in progress), "version", "busy"
//     { t: "room", room, action }             after every change, to everyone in the room
//     { t: "ack", n, ok, error }              the answer to "act", sent after the change it caused
//     { t: "m", from, d }
//     { t: "bye", error }                     before the relay closes a socket on its own
//
// A room opens when somebody comes in by the admin entrance and closes when the last player has
// left; the next one starts from scratch. A socket that closes is a player who left: in the lobby
// the seat goes back to its bot, in a match the pages decide what that means (src/net/match-link.js).
//
// Run it:   HOST_KEY='pbkdf2-sha256$...' node server/relay.mjs        (see README, 部署到公网前)
//
//   PORT              8787
//   HOST              127.0.0.1: put a TLS proxy in front, or set 0.0.0.0 to listen on every address
//   HOST_KEY          the key `node scripts/host-key.mjs` prints (without the VITE_HOST_KEY= prefix)
//   RELAY_OPEN=1      no key: any passphrase opens a room. For a local test, never on a public address
//   ALLOWED_ORIGINS   comma-separated page origins that may connect (https://example.com); empty: any
import http from "node:http";
import { randomInt } from "node:crypto";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { createLocalTransport } from "../src/net/local-transport.js";
import { createHostGate } from "../src/net/host-key.js";
import { ROOM } from "../src/net/room.js";

export const PROTOCOL = 1;
const LIMITS = {
  payload: 64 * 1024, // bytes in one message; a full match snapshot is a few kB
  sockets: 24, // open at once, players and people still at the door
  joinMs: 10_000, // a socket has this long to say who it is
  gateMs: 1000, // between two passphrase checks: each one is a quarter second of hashing
  burst: 600, // messages a socket may send in one second (a player sends about forty)
  heartbeatMs: 20_000,
};
const ERRORS = {
  closed: "房间还没有开：等管理员从管理员入口建房后再进。",
  busy: "中继正忙，请稍后再试。",
  version: "页面和中继的版本对不上，请刷新页面。",
  gate: "口令尝试过于频繁，请稍后再试。",
  first: "先加入房间。",
  format: "无法识别的消息。",
};

// hostKey: the key (HOST_KEY). open: without a key, any passphrase opens a room.
// countdownMs: tests pass a short one. log(line): where the relay says what happens (never a passphrase).
export function createRelay({ hostKey = "", open = false, origins = [], countdownMs = ROOM.countdownSeconds * 1000, log = () => {}, limits = {} } = {}) {
  const limit = { ...LIMITS, ...limits };
  const hostGate = createHostGate({ key: hostKey, local: open });
  const newHub = () => createLocalTransport({ hostGate: () => ({ ok: true }), countdownMs, seed: () => randomInt(1, 2 ** 32) });
  let hub = newHub();
  const sockets = new Set(); // every open connection: { ws, client, id, ... }
  let lastGate = -Infinity;

  const server = http.createServer((request, response) => {
    // Something to point a health check at. Nothing about who is playing.
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify({ ok: true, protocol: PROTOCOL, phase: hub.room.phase, players: hub.room.order.length, door: hostGate.mode }));
      return;
    }
    response.writeHead(426, { "content-type": "text/plain; charset=utf-8" });
    response.end("This is the Lockdown relay: connect with a WebSocket.\n");
  });
  const wss = new WebSocketServer({
    server,
    maxPayload: limit.payload,
    verifyClient: ({ origin }) => !origins.length || origins.includes(origin),
  });

  const send = (conn, message) => {
    if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(message));
  };
  function refuse(conn, code, error) {
    send(conn, { t: "refused", code, error });
    conn.ws.close(1008, code);
  }

  async function join(conn, message) {
    if (conn.client || conn.joining) return;
    if (message.v !== PROTOCOL) return refuse(conn, "version", ERRORS.version);
    const admin = message.role === "admin";
    // A player needs a room to walk into; only the admin entrance makes one.
    if (!admin && !hub.room.order.length) return refuse(conn, "closed", ERRORS.closed);
    if (admin) {
      // Before any hashing: nobody joins a match in progress, whatever they type.
      if (hub.room.phase === "launching") return refuse(conn, "join", "对局进行中，结束后再进。");
      const now = Date.now();
      if (now - lastGate < limit.gateMs) return refuse(conn, "host", ERRORS.gate);
      lastGate = now;
      const allowed = hostGate(message.passphrase);
      if (!allowed.ok) {
        log(`door: refused (${hostGate.mode})`);
        return refuse(conn, "host", allowed.error);
      }
    }
    conn.joining = true;
    try {
      const client = await hub.connect({ name: message.name, role: admin ? "admin" : "player", character: message.character, kit: message.kit });
      conn.client = client;
      conn.id = client.id;
      send(conn, { t: "joined", id: client.id, room: client.room });
      let first = true;
      conn.stop = client.subscribe((room, action) => {
        if (first) return void (first = false); // the room as it is went out with "joined"
        send(conn, { t: "room", room, action });
        // Removed by an admin: the room it just got says so; nothing more is coming.
        if (!room.players[conn.id]) drop(conn, "你已被管理员移出房间。");
      });
      log(`room: ${client.id} joined as ${admin ? "admin" : "player"} (${hub.room.order.length} in the room)`);
    } catch (error) {
      refuse(conn, error.code === "join" ? "join" : "busy", error.message);
    } finally {
      conn.joining = false;
    }
  }

  async function act(conn, message) {
    if (!conn.client) return send(conn, { t: "ack", n: message.n, ok: false, error: ERRORS.first });
    const action = message.action;
    if (!action || typeof action !== "object" || typeof action.type !== "string") return send(conn, { t: "ack", n: message.n, ok: false, error: ERRORS.format });
    // The hub stamps `by`: a client cannot speak for someone else, nor send the hub's own `launch`.
    let answer;
    try {
      answer = await conn.client.send(action);
    } catch (error) {
      log(`room: an action from ${conn.id} threw (${error.message})`); // never the relay's problem to die of
      answer = { ok: false, error: ERRORS.format };
    }
    send(conn, { t: "ack", n: message.n, ok: answer.ok, error: answer.error });
  }

  // Match traffic: from one player to the others in the room. Not read, not kept.
  function pass(conn, message) {
    if (!conn.client || message.d === undefined) return;
    const text = JSON.stringify({ t: "m", from: conn.id, d: message.d });
    for (const other of sockets) {
      if (other === conn || !other.client || other.ws.readyState !== 1) continue;
      if (message.to == null || other.id === message.to) other.ws.send(text);
    }
  }

  async function gone(conn) {
    if (!sockets.delete(conn)) return;
    clearTimeout(conn.door);
    conn.stop?.();
    const client = conn.client;
    conn.client = null;
    if (!client) return;
    await client.leave();
    log(`room: ${conn.id} left (${hub.room.order.length} in the room)`);
    // The last one out closes the room: the next admin opens a new one.
    if (!hub.room.order.length && ![...sockets].some((other) => other.client)) hub = newHub();
  }
  function drop(conn, error) {
    send(conn, { t: "bye", error });
    conn.ws.close(1000, "bye");
  }

  wss.on("connection", (ws) => {
    const conn = { ws, client: null, id: null, stop: null, joining: false, alive: true, count: 0, second: 0, door: null };
    if (sockets.size >= limit.sockets) {
      ws.send(JSON.stringify({ t: "refused", code: "busy", error: ERRORS.busy }));
      return ws.close(1013, "busy");
    }
    sockets.add(conn);
    conn.door = setTimeout(() => { if (!conn.client) ws.close(1008, "no join"); }, limit.joinMs);
    conn.door.unref?.();
    ws.on("pong", () => { conn.alive = true; });
    ws.on("message", (data, binary) => {
      const second = Math.floor(Date.now() / 1000);
      if (second !== conn.second) { conn.second = second; conn.count = 0; }
      if (++conn.count > limit.burst || binary) return ws.close(1008, "flood");
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return ws.close(1007, "json");
      }
      if (!message || typeof message !== "object") return ws.close(1007, "json");
      if (message.t === "m") pass(conn, message);
      else if (message.t === "act") act(conn, message);
      else if (message.t === "join") join(conn, message);
      else if (message.t === "leave") ws.close(1000, "left");
    });
    ws.on("close", () => gone(conn));
    ws.on("error", () => ws.terminate());
  });

  // A socket that stopped answering is a player who is gone, even if the connection never said so.
  const heartbeat = setInterval(() => {
    for (const conn of sockets) {
      if (!conn.alive) { conn.ws.terminate(); continue; }
      conn.alive = false;
      conn.ws.ping();
    }
  }, limit.heartbeatMs);
  heartbeat.unref?.();

  return {
    server,
    get room() { return hub.room; },
    get door() { return hostGate.mode; },
    get sockets() { return sockets.size; },
    listen(port = 0, host = "127.0.0.1") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address().port));
      });
    },
    async close() {
      clearInterval(heartbeat);
      for (const conn of sockets) drop(conn, "中继正在关闭。");
      await new Promise((resolve) => wss.close(resolve));
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

// node server/relay.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const stamp = () => new Date().toISOString().slice(11, 19);
  const relay = createRelay({
    hostKey: env.HOST_KEY || "",
    open: env.RELAY_OPEN === "1",
    origins: (env.ALLOWED_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean),
    log: (line) => console.log(`${stamp()} ${line}`),
  });
  const host = env.HOST || "127.0.0.1";
  const port = await relay.listen(Number(env.PORT) || 8787, host);
  const doors = {
    key: "管理员入口需要口令（HOST_KEY）",
    open: "管理员入口不校验口令（RELAY_OPEN=1，只用于本机测试）",
    closed: "没有配置 HOST_KEY：现在谁也不能建房",
    broken: "HOST_KEY 的格式不对：现在谁也不能建房",
  };
  console.log(`封锁区中继已启动：ws://${host}:${port} · ${doors[relay.door]}`);
  if (relay.door === "open" && host !== "127.0.0.1" && host !== "localhost") console.warn("警告：RELAY_OPEN=1 且监听的不是本机地址，任何人都能建房。");
  const stop = async () => {
    await relay.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
