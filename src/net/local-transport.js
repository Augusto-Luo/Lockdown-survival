// In-page transport for the room: one authority (this hub) runs the room reducer, every client
// sees the same room. A network transport keeps the client side of this contract and moves the hub
// to a server (WebSocket) or the host's page (WebRTC):
//
//   transport.connect({ name, role?, passphrase?, character?, kit? }) -> Promise<client>   rejects with the join error
//                                                 role "admin" is the admin entrance, the one that opens a room: the
//                                                 authority asks its host gate (./host-key.js) for the passphrase
//   client.id                                     the id the authority gave this player
//   client.room                                   the latest room it has seen
//   client.send({ type, ...fields }) -> Promise<{ ok, error }>   `by` is stamped by the authority
//   client.subscribe((room, action) => {}) -> unsubscribe        called now and after every change
//   client.leave() -> Promise
//
// The UI only ever talks to a client. Nothing is stored: when the page closes the room is gone.
import { applyAction, createRoom, ROOM } from "./room.js";
import { createHostGate } from "./host-key.js";

// `countdownMs`: how long the hub lets a countdown run before it launches (tests pass 0 and call
// `transport.launchNow()` themselves). `hostGate(passphrase) -> { ok, error }` says who may come in
// by the admin entrance; without one any passphrase will do (a local run).
// `lagMs`: stands in for the distance to a remote authority. Every client's actions take that long
// to reach the hub and every room change that long to come back (?lag=200 in the address, for
// trying the lobby as it will feel over a network). 0: everything happens at once, as before.
// `seed() -> number`: the number put on every launch, for an authority whose clients have to deal
// the same match (server/relay.mjs). Without one the launch carries none and the page uses its own.
export function createLocalTransport({ room = createRoom(), countdownMs = ROOM.countdownSeconds * 1000, hostGate = createHostGate({ local: true }), lagMs = 0, seed = null } = {}) {
  let state = room;
  let nextId = 1;
  const listeners = new Map(); // client id -> Set of callbacks
  const lag = Math.max(0, Number(lagMs) || 0);
  const later = (run) => { setTimeout(run, lag); };
  const launch = (arm) => dispatch(seed ? { type: "launch", arm, seed: seed() } : { type: "launch", arm });
  // The authority keeps the launch clock: one timer per countdown, dropped when it is called off.
  let clock = null, clockArm = -1;

  function dispatch(action) {
    const result = applyAction(state, action);
    if (result.ok && result.room !== state) {
      state = result.room;
      for (const set of listeners.values()) for (const listener of set) listener(state, action);
      keepClock();
    }
    return { ok: result.ok, error: result.error || null };
  }

  function keepClock() {
    const counting = state.phase === "countdown";
    if (counting && clockArm === state.arm) return;
    if (clock) clearTimeout(clock);
    clock = null;
    clockArm = counting ? state.arm : -1;
    if (!counting || !(countdownMs > 0)) return;
    const arm = state.arm;
    clock = setTimeout(() => {
      clock = null;
      launch(arm);
    }, countdownMs);
    clock.unref?.(); // a test process does not wait for a countdown nobody is watching
  }

  function client(id) {
    const own = new Set();
    let gone = false;
    if (!lag) {
      listeners.set(id, own);
      return {
        id,
        get room() { return state; },
        async send(action) {
          if (gone) return { ok: false, error: "已离开房间" };
          return dispatch({ ...action, by: id });
        },
        subscribe(listener) {
          own.add(listener);
          listener(state, null);
          return () => own.delete(listener);
        },
        async leave() {
          if (gone) return;
          gone = true;
          dispatch({ type: "leave", by: id });
          listeners.delete(id);
        },
      };
    }
    // Far from the hub: this client sees the room `lag` late and its actions arrive `lag` late.
    // Timers fire in the order they were set, so changes and answers come back in order.
    let seen = state;
    listeners.set(id, new Set([(room, action) => later(() => {
      if (gone) return;
      seen = room;
      for (const listener of [...own]) listener(room, action);
    })]));
    return {
      id,
      get room() { return seen; },
      send(action) {
        if (gone) return Promise.resolve({ ok: false, error: "已离开房间" });
        return new Promise((resolve) => later(() => {
          const answer = gone ? { ok: false, error: "已离开房间" } : dispatch({ ...action, by: id });
          later(() => resolve(answer)); // after the room change it caused, set just before
        }));
      },
      subscribe(listener) {
        own.add(listener);
        listener(seen, null);
        return () => own.delete(listener);
      },
      async leave() {
        if (gone) return;
        gone = true;
        dispatch({ type: "leave", by: id });
        listeners.delete(id);
      },
    };
  }

  return {
    kind: "local",
    get room() { return state; },
    // The count ends now (a test, or a host that keeps its own clock).
    launchNow() {
      return state.phase === "countdown" ? launch(state.arm) : { ok: false, error: null };
    },
    async connect({ name, role, passphrase, character, kit } = {}) {
      if (role === "admin") {
        const allowed = hostGate(passphrase);
        if (!allowed.ok) throw Object.assign(new Error(allowed.error), { code: "host" });
      }
      const id = `p${nextId++}`;
      const result = dispatch({ type: "join", by: id, name, role, character, kit });
      if (!result.ok) throw Object.assign(new Error(result.error), { code: "join" });
      return client(id);
    },
  };
}
