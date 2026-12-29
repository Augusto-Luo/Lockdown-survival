// What a hunt says without words: that a Mini-Boss does not give itself away, how a post and a beacon
// sound and who hears them, the torch's disturbances, and that no rule has slipped into the game's copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOUNTY, HUNT_LINE } from "../src/match/bounty-config.js";
import { createHuntSigns, hornPace, showBeats } from "../src/raid/hunt-signs.js";
import { createTorchState } from "../src/raid/torch-state.js";

test("no bell from afar: a match in which nothing happens is silent, however long it lasts", () => {
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { show() {}, wave: () => heard.push("wave"), answer() {}, draw() {} };
  const context = { audio: { play: (name) => heard.push(name) }, camera: { position: at }, player: { pos: at }, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props), state = { time: 0, over: null, gate: { state: "sealed", left: 0 }, elites: [{ id: "elite-1", alive: true, pos: { x: 60, y: 0, z: 0 }, title: "matin" }], boss: { stage: "whole", alive: true }, beacons: new Map() };
  signs.begin({ team: "alpha", sites: { gates: [] }, rules: { state } });
  for (; state.time < 120; state.time += 0.5) signs.update(0.5);
  assert.deepEqual(heard, []);
});

test("a post gives out the beats of whoever it shows, twice, while it shows them", () => {
  for (const beats of [1, 2, 3]) {
    const strokes = showBeats(beats);
    assert.equal(strokes.length, 2 * beats);
    assert.ok(strokes.every((at, i) => at < BOUNTY.echo.showSeconds && (!i || at > strokes[i - 1])));
  }
});

test("a running beacon's horn is heard by both squads from where it stands, quicker towards the end", () => {
  const paces = [40, 20, 9, 5, 3, 1].map(hornPace);
  assert.ok(paces.every((pace, i) => !i || pace <= paces[i - 1]) && paces.at(-1) < paces[0] / 3);
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { show() {}, wave() {}, answer() {}, draw() {} };
  const context = { audio: { play: (name, { pos } = {}) => heard.push([name, pos?.x]) }, camera: { position: at }, player: { pos: at }, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props), beacon = { pos: { x: 50, y: 0, z: 0 }, left: 40 };
  const state = { over: null, gate: { state: "sealed", left: 0 }, beacons: new Map([["hounds", beacon]]) };
  signs.begin({ team: "alpha", sites: { gates: [] }, rules: { state } });
  const during = (seconds) => { heard.length = 0; for (let t = 0; t < seconds; t += 0.1) { signs.update(0.1); beacon.left -= 0.1; } return heard.length; };
  const early = during(10);
  assert.ok(early >= 3 && heard.every(([name, x]) => name === "hunt_alarm" && x === 50));
  beacon.left = 10;
  assert.ok(during(10) > early * 2);
  state.beacons.clear();
  assert.equal(during(10), 0);
});

test("what is meant for one squad is not played for the other, not even on the page that referees for both", () => {
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { show: (post, target) => heard.push(["show", post, target.id]), wave() {}, answer() {}, draw() {} };
  const context = { audio: { play: (name) => heard.push(name) }, camera: { position: at }, player: { pos: at }, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props);
  signs.begin({ team: "alpha", sites: { gates: [] }, rules: { state: { over: null, gate: { state: "sealed" }, beacons: new Map() } } });
  signs.event("leave:earned", { team: "hounds", private: true });
  signs.update(5);
  assert.deepEqual(heard, []);
  signs.event("leave:earned", { team: "alpha", private: true });
  signs.update(5);
  assert.deepEqual(heard, ["hunt_facet", "hunt_facet", "hunt_facet"]);
  heard.length = 0;
  signs.event("clock:added", { team: "hounds", post: "p", pos: at, title: "matin" });
  signs.event("echo:read", { team: "hounds", post: "p", pos: at, target: { kind: "elite", id: "elite-1", title: "tide", pos: at } });
  assert.deepEqual(heard, ["hunt_bell", ["show", "p", "elite-1"]], "whoever stands by the post sees it");
});

test("a shaken torch never goes out, comes back by itself, and then has peace", () => {
  const tune = BOUNTY.torch;
  let seed = 7;
  const torch = createTorchState({ rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
  assert.equal(torch.event("roar"), false, "off: nothing to shake");
  torch.update(0.1);
  assert.equal(torch.state.level, 0);
  torch.toggle();
  for (const kind of ["fire", "hurt", "jump", "land", "roar"]) {
    let shook = false;
    for (let i = 0; i < 2000 && !shook; i++) shook = torch.event(kind, { speed: 12 });
    assert.ok(shook, kind);
    let seconds = 0;
    while (torch.state.disturbed && seconds < 5) {
      torch.update(1 / 60);
      seconds += 1 / 60;
      assert.ok(torch.state.level >= tune.floor && torch.state.on);
    }
    assert.ok(seconds < 2, `${kind} is over soon`);
    assert.deepEqual([torch.state.level, torch.state.yaw, torch.state.pitch], [1, 0, 0]);
    for (let i = 0; i < 500; i++) assert.equal(torch.event("roar"), false, "peace");
    for (let t = 0; t < tune.immune; t += 1 / 60) torch.update(1 / 60);
  }
});

test("a hunt's own screens say one thing: hunt", () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  // words that would explain a rule; comments are for whoever works on this
  const rule = /时核|注入|回声桩|余响|菱形|信标|闸门开启|密钥|加时|解锁|特性芯片|据点|流局|平局/;
  for (const file of ["raid/raid.js", "ui/bounty-hud.js", "raid/hunt-signs.js", "raid/bounty-props.js", "ui/menus.js", "raid/front.js"]) {
    const code = read(file).split("\n").map((line) => line.replace(/(^|\s)\/\/.*$/, "")).filter((line) => !/skirmish|arena/.test(line));
    for (const line of code) assert.ok(!rule.test(line), `${file}: ${line.trim()}`);
  }
  assert.match(HUNT_LINE, /猎杀/);
});
