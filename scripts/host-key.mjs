#!/usr/bin/env node
// Makes the key a deployment needs so that only people with the passphrase can open a room
// (src/net/host-key.js). The passphrase is typed here and goes nowhere else: not into a file, not
// into the shell history, not into the build. Only the key is printed.
//
//   node scripts/host-key.mjs                 asks for the passphrase (not shown while typing)
//   printf '%s' "$PASS" | node scripts/host-key.mjs    reads it from a pipe
//
// Give the build the line it prints, for example in .env.production.local (ignored by git):
//
//   VITE_HOST_KEY=pbkdf2-sha256$120000$...$...
//
// A new passphrase is a new key and a new build. The key alone opens nothing.
import { randomBytes } from "node:crypto";
import { makeHostKey } from "../src/net/host-key.js";

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stderr } = process;
    stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let text = "";
    const done = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stderr.write("\n");
      error ? reject(error) : resolve(text);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return done();
        if (ch === "\u0003") return done(new Error("已取消"));
        if (ch === "\u007f" || ch === "\b") text = [...text].slice(0, -1).join("");
        else if (ch >= " ") text += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function readPiped() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text.replace(/\r?\n$/, "");
}

try {
  let passphrase;
  if (process.stdin.isTTY) {
    passphrase = await readHidden("建房口令：");
    const again = await readHidden("再输一次：");
    if (again !== passphrase) throw new Error("两次输入不一致");
  } else {
    passphrase = await readPiped();
  }
  if ([...passphrase.trim()].length < 8) console.error("提示：口令少于 8 个字，容易被猜到。");
  console.log(`VITE_HOST_KEY=${makeHostKey(passphrase, randomBytes(16))}`);
} catch (error) {
  console.error(`没有生成：${error.message}`);
  process.exit(1);
}
