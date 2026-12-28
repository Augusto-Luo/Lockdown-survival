// What a hunt says without words: that a Mini-Boss does not give itself away, how an echo and the way out
// sound with distance, the torch's disturbances, and that no rule has slipped into the game's copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOUNTY, HUNT_LINE } from "../src/match/bounty-config.js";
import { beaconPace, createHuntSigns, echoBeats, wayOut } from "../src/raid/hunt-signs.js";
import { createTorchState } from "../src/raid/torch-state.js";
import { ROPES } from "../src/world/ropes.js";

test("no bell from afar: a match in which nothing happens is silent, however long it lasts", () => {
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { sweep() {}, wave: () => heard.push("wave"), answer() {}, draw() {} };
  const context = { audio: { play: (name) => heard.push(name) }, camera: { position: at }, player: { pos: at }, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props), state = { time: 0, over: null, gate: { state: "sealed", left: 0 }, elites: [{ id: "elite-1", alive: true, pos: { x: 60, y: 0, z: 0 }, title: "matin" }], boss: { stage: "whole", alive: true } };
  signs.begin({ team: "alpha", sites: { gates: [] }, roster: { get: () => null }, rules: { state, view: () => ({ extraction: null }) } });
  for (; state.time < 120; state.time += 0.5) signs.update(0.5, { extraction: null });
  assert.deepEqual(heard, []);
});

test("an echo beats who it is, and beats faster the nearer it is", () => {
  for (const beats of [1, 2, 3]) {
    const [near, middling, far] = [0, 1, 2].map((band) => echoBeats(beats, band));
    assert.ok(near.length > middling.length && middling.length > far.length);
    for (const strokes of [near, middling, far]) {
      assert.equal(strokes.length % beats, 0, "whole groups");
      assert.ok(strokes.every((at, i) => at < BOUNTY.echo.showSeconds && (!i || at > strokes[i - 1])));
    }
  }
});

test("the way out ticks faster the closer it is, and starts at a rope from down in the hall", () => {
  const pace = [250, 200, 120, 60, 20, 5, 0].map((distance) => beaconPace(distance).every);
  assert.equal(pace[0], BOUNTY.beacon.far[1]);
  assert.ok(pace.every((every, i) => !i || every <= pace[i - 1]));
  assert.ok(Math.abs(pace.at(-1) - BOUNTY.beacon.near[1]) < 1e-9);
  const exit = { x: 20, z: -100 };
  assert.deepEqual(wayOut({ x: 0, y: 0, z: 0 }, exit), { ...exit, distance: Math.hypot(20, 100) });
  const below = wayOut({ x: -60, y: -12, z: -30 }, exit);
  assert.ok(ROPES.some((rope) => rope.foot[0] === below.x && rope.foot[2] === below.z));
});

test("what is meant for one squad is not played for the other, not even on the page that referees for both", () => {
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { sweep: () => heard.push("sweep"), wave() {}, answer() {}, draw() {} };
  const context = { audio: { play: (name) => heard.push(name) }, camera: { position: at }, player: { pos: at }, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props);
  signs.begin({ team: "alpha", sites: { gates: [] }, roster: { get: () => null }, rules: { state: {} } });
  const echo = { post: "p", pos: at, title: null, beats: 1, bearing: 0, band: 0 };
  signs.event("permit:unlocked", { team: "hounds", private: true });
  signs.event("permit:gained", { team: "hounds", private: true, halves: 2 });
  signs.event("echo:sent", { team: "hounds", private: true, ...echo });
  assert.deepEqual(heard, []);
  signs.event("permit:unlocked", { team: "alpha", private: true });
  signs.event("clock:added", { team: "hounds", post: "p", pos: at, title: "matin" });
  signs.event("echo:read", { team: "hounds", ...echo });
  assert.deepEqual(heard, ["hunt_unlock", "hunt_bell", "sweep"]);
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
