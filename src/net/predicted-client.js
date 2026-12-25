// The room, without waiting for the authority. A click (a kit, a seat, ready) is applied here at
// once with the same reducer the authority runs, and shown; the action goes out in the background.
// When the authority's room comes back it replaces the guess: actions still on their way are laid
// over it again, a refused one is dropped and the screen goes back to what the authority says.
//
// So the delay to wherever the authority lives (a relay, the host's page) is not felt in the
// lobby: only other people's changes take that long to show.
//
//   predict(client) -> client      same contract as the transport's (src/net/local-transport.js)
//
// Every action sent carries `cid`, a number of this client's own; the authority passes actions
// through to subscribers untouched, so the room that already contains an action can be told from
// one that does not, and nothing is applied twice.
//
// What a network transport adds to its client (`channel`, `onClose`: src/net/ws-transport.js) is
// handed on as it is: match traffic is not the room's and nothing here guesses at it.
import { applyAction } from "./room.js";

export function predict(client) {
  let base = client.room; // the last room the authority sent
  let pending = []; // { cid, action }: sent, not yet in `base`
  let view = base; // base with the pending actions laid over it
  let nextCid = 1;
  const listeners = new Set();

  function rebuild() {
    let room = base;
    for (const { action } of pending) {
      const result = applyAction(room, action);
      if (result.ok) room = result.room; // one that no longer fits waits for the authority's word
    }
    return room;
  }
  // Subscribers hear of a room only when it reads differently: a guess the authority confirms is
  // the same room again, and the lobby is not drawn twice for one click.
  let shown = JSON.stringify(view);
  function show(action) {
    const next = rebuild(), text = JSON.stringify(next);
    view = next;
    if (text === shown) return;
    shown = text;
    for (const listener of [...listeners]) listener(view, action);
  }
  const settle = (cid) => { pending = pending.filter((entry) => entry.cid !== cid); };

  const stop = client.subscribe((room, action) => {
    base = room;
    // our own action has arrived in the authority's room: it is no longer a guess
    if (action?.by === client.id && action.cid != null) settle(action.cid);
    show(action);
  });

  return {
    id: client.id,
    get room() { return view; },
    get pending() { return pending.length; },
    async send(action) {
      const mine = { ...action, by: client.id, cid: nextCid++ };
      // What the reducer refuses here the authority would refuse too: answered without a round trip.
      const guess = applyAction(view, mine);
      if (!guess.ok) return { ok: false, error: guess.error || null };
      pending.push({ cid: mine.cid, action: mine });
      show(mine);
      let answer;
      try {
        answer = await client.send({ ...action, cid: mine.cid });
      } catch (error) {
        answer = { ok: false, error: error.message };
      }
      // Refused, or accepted without changing the room: either way it is not pending any more.
      settle(mine.cid);
      show(null);
      return answer;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(view, null);
      return () => listeners.delete(listener);
    },
    async leave() {
      stop();
      pending = [];
      return client.leave();
    },
    channel: client.channel || null,
    onClose: (listener) => (client.onClose ? client.onClose(listener) : () => {}),
  };
}
