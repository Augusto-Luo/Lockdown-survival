import test from "node:test";
import assert from "node:assert/strict";
import { createHash, pbkdf2Sync, randomBytes } from "node:crypto";
import { checkHostKey, createHostGate, isHostKey, isLocalHost, makeHostKey, pbkdf2, sha256 } from "../src/net/host-key.js";

const bytes = (text) => new TextEncoder().encode(text);

test("the plain-JavaScript SHA-256 and PBKDF2 agree with node:crypto", () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const input = randomBytes(length);
    assert.deepEqual(Buffer.from(sha256(input)), createHash("sha256").update(input).digest(), `sha256 of ${length} bytes`);
  }
  for (const [password, salt, rounds] of [["口令 passphrase", randomBytes(16), 1], ["x", randomBytes(8), 2], ["a".repeat(200), randomBytes(32), 37], ["correct horse", randomBytes(16), 1500]]) {
    assert.deepEqual(Buffer.from(pbkdf2(bytes(password), salt, rounds)), pbkdf2Sync(password, salt, rounds, 32, "sha256"), `${rounds} rounds`);
  }
});

test("a host key holds no passphrase and only the right passphrase matches it", () => {
  const key = makeHostKey("夜枭-2026 open sesame", randomBytes(16), 2000);
  assert.match(key, /^pbkdf2-sha256\$2000\$[\w-]{22}\$[\w-]{43}$/);
  assert.ok(!key.includes("sesame"));
  assert.equal(isHostKey(key), true);
  assert.equal(checkHostKey("夜枭-2026 open sesame", key), true);
  assert.equal(checkHostKey("  夜枭-2026 open sesame  ", key), true, "spaces around it do not count");
  assert.equal(checkHostKey("夜枭-2026 open sesamE", key), false);
  assert.equal(checkHostKey("", key), false);
  // the same passphrase salted again is another key
  assert.notEqual(makeHostKey("夜枭-2026 open sesame", randomBytes(16), 2000), key);
  assert.throws(() => makeHostKey("   ", randomBytes(16)), /不能为空/);
  for (const broken of ["", "sesame", "pbkdf2-sha256$10$AAAA$BBBB", "sha1$2000$AAAAAAAAAAAA$BBBB", `pbkdf2-sha256$2000$AAAAAAAAAAAA$short`]) assert.equal(isHostKey(broken), false, broken);
});

test("the gate: any passphrase locally, the key's passphrase once one is set, nobody on a deployment without one", () => {
  const open = createHostGate({ local: true });
  assert.equal(open.mode, "open");
  assert.deepEqual(open("whatever"), { ok: true });
  assert.equal(open("").ok, false, "still a passphrase, not an empty field");
  assert.equal(open("   ").ok, false);

  const key = makeHostKey("friends only", randomBytes(16), 2000);
  for (const local of [true, false]) {
    const gate = createHostGate({ key, local });
    assert.equal(gate.mode, "key");
    assert.deepEqual(gate("friends only"), { ok: true });
    assert.match(gate("friends").error, /不正确/);
    assert.match(gate("").error, /请输入/);
  }

  const closed = createHostGate({ local: false });
  assert.equal(closed.mode, "closed");
  assert.match(closed("whatever").error, /还没有配置/);
  const broken = createHostGate({ key: "not-a-key", local: true });
  assert.equal(broken.mode, "broken");
  assert.equal(broken("whatever").ok, false, "a key that cannot be read opens nothing, also locally");

  for (const host of ["localhost", "127.0.0.1", "[::1]", "game.localhost", ""]) assert.equal(isLocalHost(host), true, host);
  for (const host of ["example.com", "localhost.example.com", "10.0.0.8", "192.168.1.20"]) assert.equal(isLocalHost(host), false, host);
});
