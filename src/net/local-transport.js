// In-page transport for the room: one authority (this hub) runs the room reducer, every client
// sees the same room. A network transport keeps the client side of this contract and moves the hub
// to a server (WebSocket) or the host's page (WebRTC):
//
//   transport.connect({ name, character?, kit? }) -> Promise<client>   rejects with the join error
//   client.id                                     the id the authority gave this player
//   client.room                                   the latest room it has seen
//   client.send({ type, ...fields }) -> Promise<{ ok, error }>   `by` is stamped by the authority
//   client.subscribe((room, action) => {}) -> unsubscribe        called now and after every change
//   client.leave() -> Promise
//
// The UI only ever talks to a client. Nothing is stored: when the page closes the room is gone.
import { applyAction, createRoom } from "./room.js";

export function createLocalTransport({ room = createRoom() } = {}) {
  let state = room;
  let nextId = 1;
  const listeners = new Map(); // client id -> Set of callbacks

  function dispatch(action) {
    const result = applyAction(state, action);
    if (result.ok && result.room !== state) {
      state = result.room;
      for (const set of listeners.values()) for (const listener of set) listener(state, action);
    }
    return { ok: result.ok, error: result.error || null };
  }

  function client(id) {
    const own = new Set();
    listeners.set(id, own);
    let gone = false;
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

  return {
    kind: "local",
    get room() { return state; },
    async connect({ name, character, kit } = {}) {
      const id = `p${nextId++}`;
      const result = dispatch({ type: "join", by: id, name, character, kit });
      if (!result.ok) throw Object.assign(new Error(result.error), { code: "join" });
      return client(id);
    },
  };
}
