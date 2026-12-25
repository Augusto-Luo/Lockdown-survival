// Who may open a room. The admin entrance asks for a passphrase; whoever holds the room (today
// the page's own transport, later a relay) asks this gate.
//
// The passphrase is never in this repository or in the bundle. A deployment is given a key made
// from it by `node scripts/host-key.mjs`:
//
//   pbkdf2-sha256$<iterations>$<salt>$<hash>      (salt and hash in base64url)
//
// at build time as VITE_HOST_KEY. The gate then stretches what was typed the same way and compares.
//
//   key set              the passphrase has to match it, on any host
//   no key, local run    any passphrase opens a room (development and local testing)
//   no key, deployed     nobody can open a room until the deployment is given a key
//
// What this is and is not: with a static site the check runs in the visitor's browser, and the
// room it guards lives in that same page. It keeps friends from opening rooms by accident; it does
// not stop someone who edits the script. When rooms move to a relay, the relay keeps the key (not
// the pages) and asks this same gate, and the check becomes a real one.
//
// Plain JavaScript on purpose: crypto.subtle is missing on a page served over plain http, and the
// same code makes the key in Node (scripts/host-key.mjs). tests/host-key.test.mjs holds it against
// node:crypto.

const SCHEME = "pbkdf2-sha256";
export const HOST_KEY_ITERATIONS = 120000;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const W = new Uint32Array(64);

// One 64-byte block into the state `h` (eight words).
function compress(h, block, at) {
  for (let i = 0; i < 16; i++) W[i] = (block[at + i * 4] << 24) | (block[at + i * 4 + 1] << 16) | (block[at + i * 4 + 2] << 8) | block[at + i * 4 + 3];
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15], b = W[i - 2];
    W[i] = (W[i - 16] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + W[i - 7] + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0;
  }
  let [a, b, c, d, e, f, g, k] = h;
  for (let i = 0; i < 64; i++) {
    const t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
}

// SHA-256 of `bytes`, continuing from `state` after `done` bytes already hashed (a whole number of
// blocks): the two HMAC pads are hashed once and reused for every round.
function digest(bytes, state = IV, done = 0) {
  const h = new Int32Array(state), total = done + bytes.length;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(total / 0x20000000));
  view.setUint32(padded.length - 4, (total << 3) >>> 0);
  for (let at = 0; at < padded.length; at += 64) compress(h, padded, at);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) new DataView(out.buffer).setInt32(i * 4, h[i]);
  return out;
}
export const sha256 = (bytes) => digest(bytes);

// PBKDF2-HMAC-SHA256, one block of output (32 bytes).
export function pbkdf2(password, salt, iterations) {
  let key = password.length > 64 ? sha256(password) : password;
  const inner = new Uint8Array(64).fill(0x36), outer = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < key.length; i++) { inner[i] ^= key[i]; outer[i] ^= key[i]; }
  const innerState = new Int32Array(IV), outerState = new Int32Array(IV);
  compress(innerState, inner, 0);
  compress(outerState, outer, 0);
  const hmac = (message) => digest(digest(message, innerState, 64), outerState, 64);
  const first = new Uint8Array(salt.length + 4);
  first.set(salt);
  first[salt.length + 3] = 1;
  let u = hmac(first);
  const out = u.slice();
  for (let n = 1; n < iterations; n++) {
    u = hmac(u);
    for (let i = 0; i < 32; i++) out[i] ^= u[i];
  }
  return out;
}

const utf8 = (text) => new TextEncoder().encode(text);
const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function fromBase64Url(text) {
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}
// What is typed and what was set are compared in one form: no stray spaces, one way to write a letter.
const clean = (passphrase) => String(passphrase ?? "").normalize("NFKC").trim();

// The key a deployment is given. `salt`: 16 random bytes.
export function makeHostKey(passphrase, salt, iterations = HOST_KEY_ITERATIONS) {
  const given = clean(passphrase);
  if (!given) throw new Error("口令不能为空");
  return [SCHEME, iterations, toBase64Url(salt), toBase64Url(pbkdf2(utf8(given), salt, iterations))].join("$");
}

function parseHostKey(key) {
  const [scheme, rounds, salt, hash] = String(key || "").trim().split("$");
  const iterations = Number(rounds);
  if (scheme !== SCHEME || !Number.isInteger(iterations) || iterations < 1000 || iterations > 5_000_000 || !salt || !hash) return null;
  try {
    const parsed = { iterations, salt: fromBase64Url(salt), hash: fromBase64Url(hash) };
    return parsed.salt.length >= 8 && parsed.hash.length === 32 ? parsed : null;
  } catch {
    return null;
  }
}
export const isHostKey = (key) => Boolean(parseHostKey(key));

export function checkHostKey(passphrase, key) {
  const parsed = parseHostKey(key), given = clean(passphrase);
  if (!parsed || !given) return false;
  const hash = pbkdf2(utf8(given), parsed.salt, parsed.iterations);
  let differ = 0;
  for (let i = 0; i < 32; i++) differ |= hash[i] ^ parsed.hash[i];
  return differ === 0;
}

// key: the deployment's VITE_HOST_KEY ("" when none). local: a development or same-machine run.
// The gate answers { ok } or { ok: false, error }; `mode` says which of the three cases it is.
export function createHostGate({ key = "", local = false } = {}) {
  const set = String(key || "").trim();
  const mode = set ? (isHostKey(set) ? "key" : "broken") : local ? "open" : "closed";
  const gate = (passphrase) => {
    if (mode === "closed") return { ok: false, error: "这个部署还没有配置建房口令，暂时不能建房。" };
    if (mode === "broken") return { ok: false, error: "这个部署的建房口令配置无效，请联系部署的人。" };
    if (!clean(passphrase)) return { ok: false, error: "请输入建房口令。" };
    if (mode === "open") return { ok: true };
    return checkHostKey(passphrase, set) ? { ok: true } : { ok: false, error: "建房口令不正确。" };
  };
  gate.mode = mode;
  return gate;
}

// A page opened from this machine: the dev server, a local preview, a file.
export function isLocalHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "" || host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1" || host.endsWith(".localhost");
}
