// What a hunt left early has to say: riddles that fit how far the squad came, and the lobby's word on it.
import test from "node:test";
import assert from "node:assert/strict";
import { ECHOES, RIDDLES, echoFor, riddlesFor } from "../src/match/whispers.js";

const fresh = { open: false, posts: 0, dark: false, fallen: false, cores: 1, rival: false };
const idOf = (line) => RIDDLES.find((riddle) => riddle.lines.includes(line)).id;

test("two different riddles for every way a hunt can be left, and only ones that fit it", () => {
  const seen = new Set();
  for (const open of [false, true]) for (const posts of [0, 2]) for (const [dark, fallen] of [[false, false], [true, false], [true, true], [false, true]])
    for (const cores of [0, 2]) for (const rival of [false, true]) for (let n = 0; n < 24; n++) {
      const knows = { open, posts, dark: dark && !fallen, fallen, cores, rival }, said = riddlesFor(knows, n);
      const ids = said.map(idOf);
      assert.ok(ids.length === 2 || (open && ids.length >= 1), JSON.stringify(knows));
      assert.equal(new Set(ids).size, ids.length);
      for (const id of ids) assert.ok(RIDDLES.find((riddle) => riddle.id === id).when(knows), id);
      if (open) assert.ok(!ids.includes("lamps"), "nothing on doors that stand open");
      said.forEach((line) => seen.add(line));
    }
  for (const { lines } of RIDDLES) for (const line of lines) assert.ok(seen.has(line), line);
});

test("two of a squad, and two hunts in a row, are not told the same", () => {
  for (let n = 0; n < 12; n++) assert.notDeepEqual(riddlesFor(fresh, n), riddlesFor(fresh, n + 1));
});

test("the lobby has something else to say every time, and does not say it outright", () => {
  const said = ECHOES.cores.map((_, n) => echoFor(2, n).text);
  assert.equal(new Set(said).size, ECHOES.cores.length);
  assert.notEqual(echoFor(0, 3).title, echoFor(1, 3).title, "empty hands turn nothing back");
  const plain = /时间|世界|回拨|下一局|改变|秒|时核|开局/;
  for (const [title, text] of [...ECHOES.cores, ...ECHOES.none]) assert.ok(!plain.test(title + text), title);
  for (const { lines } of RIDDLES) for (const line of lines) assert.ok(!/秒|撤离|\d/.test(line), line);
});
