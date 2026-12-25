// The room over a WebSocket: the client side of the contract in ./local-transport.js, with the
// authority in the relay (server/relay.mjs; the wire format is written at the top of that file).
//
//   transport.connect({ name, role?, passphrase?, character?, kit? }) -> Promise<client>
//   client.id   client.room   client.send(action)   client.subscribe(listener)   client.leave()
//
// exactly as the in-page transport gives them: the relay stamps `by` and passes `cid` through, so
// predict() (./predicted-client.js) wraps this client like the other. Two things a network adds:
//
//   client.channel                         match traffic between the players of the room. The relay
//     .send(data, to?)                     passes it on unread, to everyone else or to player `to`.
//     .subscribe((from, data) => {})       -> unsubscribe
//   client.onClose((error) => {})          the connection ended and this side did not ask for it
//
// A passphrase typed at the admin entrance goes to the relay in the join message and nowhere else:
// it is not kept here, not logged, and never part of an address.
export const PROTOCOL = 1;

const ERRORS = {
  unreachable: "连不上中继，请确认地址和网络后再试。",
  timeout: "中继没有回应，请稍后再试。",
  lost: "与中继的连接断开了。",
  gone: "已离开房间",
};

// Where the relay is, from what the build or the address was given: a ws(s):// address as it is,
// an http(s):// one as its WebSocket twin, a path ("/relay") on the page's own host.
export function resolveRelayUrl(raw, base = globalThis.location?.href) {
  const text = String(raw || "").trim();
  if (!text) return "";
  let url;
  try {
    url = new URL(text, base || undefined);
  } catch {
    return "";
  }
  if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol === "https:") url.protocol = "wss:";
  return url.protocol === "ws:" || url.protocol === "wss:" ? url.href : "";
}

export function createWsTransport({ url, WebSocketImpl = globalThis.WebSocket, timeoutMs = 8000 } = {}) {
  return {
    kind: "ws",
    url,
    connect({ name, role, passphrase, character, kit } = {}) {
      return new Promise((resolve, reject) => {
        let socket;
        try {
          socket = new WebSocketImpl(url);
        } catch {
          return reject(Object.assign(new Error(ERRORS.unreachable), { code: "relay" }));
        }
        let client = null; // set once the relay let us in
        let room = null, id = null, gone = false, closed = false;
        let nextN = 1;
        const waiting = new Map(); // n -> resolve, for actions the relay has not answered
        const listeners = new Set(), matchListeners = new Set(), closeListeners = new Set();
        const post = (message) => {
          if (socket.readyState === 1) socket.send(JSON.stringify(message));
        };
        const timer = setTimeout(() => fail("relay", ERRORS.timeout), timeoutMs);

        // Before we are in: the promise rejects. After: every unanswered action gets its answer
        // and whoever asked to hear about a lost connection is told once.
        function fail(code, error) {
          clearTimeout(timer);
          if (!client) {
            if (!closed) reject(Object.assign(new Error(error), { code }));
          } else if (!gone) {
            for (const listener of [...closeListeners]) listener(error);
          }
          finish();
        }
        function finish() {
          closed = true;
          for (const done of waiting.values()) done({ ok: false, error: gone ? ERRORS.gone : ERRORS.lost });
          waiting.clear();
          try {
            socket.close();
          } catch { /* already closed */ }
        }

        socket.onopen = () => post({ t: "join", v: PROTOCOL, name, role, passphrase, character, kit });
        socket.onerror = () => { if (!client && !closed) fail("relay", ERRORS.unreachable); };
        let said = null; // what the relay gave as its reason before closing
        socket.onclose = () => { if (!closed) fail("relay", said || (client ? ERRORS.lost : ERRORS.unreachable)); };
        socket.onmessage = (event) => {
          let message;
          try {
            message = JSON.parse(event.data);
          } catch {
            return;
          }
          if (message.t === "m") {
            for (const listener of [...matchListeners]) listener(message.from, message.d);
          } else if (message.t === "room") {
            room = message.room;
            for (const listener of [...listeners]) listener(room, message.action || null);
          } else if (message.t === "ack") {
            const done = waiting.get(message.n);
            waiting.delete(message.n);
            done?.({ ok: Boolean(message.ok), error: message.error || null });
          } else if (message.t === "joined" && !client) {
            clearTimeout(timer);
            id = message.id;
            room = message.room;
            client = makeClient();
            resolve(client);
          } else if (message.t === "refused") {
            fail(message.code === "host" ? "host" : message.code === "join" ? "join" : "relay", message.error || ERRORS.unreachable);
          } else if (message.t === "bye") {
            said = message.error || null;
          }
        };

        function makeClient() {
          return {
            id,
            get room() { return room; },
            send(action) {
              if (gone) return Promise.resolve({ ok: false, error: ERRORS.gone });
              if (closed || socket.readyState !== 1) return Promise.resolve({ ok: false, error: ERRORS.lost });
              return new Promise((done) => {
                const n = nextN++;
                waiting.set(n, done);
                post({ t: "act", n, action });
              });
            },
            subscribe(listener) {
              listeners.add(listener);
              listener(room, null);
              return () => listeners.delete(listener);
            },
            async leave() {
              if (gone) return;
              gone = true;
              post({ t: "leave" });
              finish();
            },
            channel: {
              send(data, to = null) {
                if (!gone && !closed) post(to == null ? { t: "m", d: data } : { t: "m", d: data, to });
              },
              subscribe(listener) {
                matchListeners.add(listener);
                return () => matchListeners.delete(listener);
              },
            },
            onClose(listener) {
              closeListeners.add(listener);
              return () => closeListeners.delete(listener);
            },
          };
        }
      });
    },
  };
}
