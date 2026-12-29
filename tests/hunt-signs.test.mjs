// What a hunt says without words: that a Mini-Boss does not give itself away, how a post and a beacon
// sound and who hears them, the torch's disturbances, and that no rule has slipped into the game's copy.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOUNTY, HUNT_LINE } from "../src/match/bounty-config.js";
import { createHuntSigns, hornPace, showBeats } from "../src/raid/hunt-signs.js";
import { modeDef } from "../src/match/skirmish-config.js";
import { taskLine } from "../src/match/squad-view.js";
import { createTorchState } from "../src/raid/torch-state.js";
import { HUNT_SOUNDS } from "../src/audio/hunt-sounds.js";
import { WAKE_CUTS, WAKE_SECONDS } from "../src/audio/wake-cuts.js";

test("no bell from afar: a match in which nothing happens is silent, however long it lasts", () => {
  const heard = [], at = { x: 0, y: 0, z: 0 };
  const props = { show() {}, wave: () => heard.push("wave"), wake() {}, draw() {} };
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
  const props = { show() {}, wave() {}, wake() {}, draw() {} };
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
  const props = { show: (post, target) => heard.push(["show", post, target.id]), wave() {}, wake: (post) => heard.push(["wake", post]), draw() {} };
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
  signs.event("echo:woken", { team: "hounds", post: "p", pos: at, target: { kind: "elite", id: "elite-1", title: "tide", pos: at } });
  assert.deepEqual(heard, ["hunt_bell", ["wake", "p"], ["show", "p", "elite-1"]], "whoever stands by the post sees it");
  heard.length = 0;
  signs.event("clock:added", { team: "hounds", gate: "UG01", pos: at, title: "matin" });
  assert.deepEqual(heard, ["hunt_bell"], "time made at the bunker wakes no post");
});

test("a time core given to the bunker clacks at the gate nearest to whoever listens, higher with every one", () => {
  const lamps = [], props = { wave() {}, wake() {}, show() {} };
  const context = { audio: { play: (name, { pos, pitch } = {}) => { if (name === "hunt_lamp") lamps.push([pos.x, pitch]); } }, camera: { position: { x: 90, y: 0, z: 0 } }, player: {}, events: { emit() {}, on() {} } };
  const signs = createHuntSigns(context, props), gates = [0, 100].map((x) => ({ id: `UG${x}`, pos: { x, y: 0, z: 0 } }));
  signs.begin({ team: "alpha", sites: { gates }, rules: { state: { over: null, gate: { state: "sealed" }, beacons: new Map() } } });
  for (const count of [1, 2, 3]) signs.event("core:given", { team: "hounds", gate: "UG0", title: "tide", pos: gates[0].pos, count });
  assert.ok(lamps.length === 3 && lamps.every(([x]) => x === 100));
  assert.ok(lamps[0][1] < lamps[1][1] && lamps[1][1] < lamps[2][1]);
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

test("a hunt's own screens say one thing: find out", () => {
  const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  // words that would explain a rule; comments are for whoever works on this
  const rule = /时核|注入|回声桩|余响|菱形|信标|闸门开启|密钥|加时|解锁|特性芯片|据点|流局|平局/;
  for (const file of ["raid/raid.js", "ui/bounty-hud.js", "raid/hunt-signs.js", "raid/bounty-props.js", "ui/menus.js", "raid/front.js"]) {
    const code = read(file).split("\n").map((line) => line.replace(/(^|\s)\/\/.*$/, "")).filter((line) => !/skirmish|arena/.test(line));
    for (const line of code) assert.ok(!rule.test(line), `${file}: ${line.trim()}`);
  }
  // and what it is for has one name, from the entrance to the end screen
  assert.match(HUNT_LINE, /揭示.*真相/);
  assert.match(taskLine({ done: 0, of: 4 }), /揭示真相/);
  assert.match(modeDef("bounty").line, /揭秘/);
  for (const file of ["ui/menus.js", "ui/prep.js", "ui/bounty-hud.js", "match/skirmish-config.js", "match/squad-view.js", "raid/front.js", "raid/raid.js"])
    assert.ok(!/猎杀|任务未完成|CONTRACT/.test(read(file)), file);
});

test("what wakes is up at once and long in dying down, recorded or synthesized", () => {
  const { gen, n, sr } = HUNT_SOUNDS.hunt_wake;
  assert.equal(WAKE_CUTS.length, n, "a recording for every take");
  WAKE_CUTS.forEach(([from, seconds], i) => {
    assert.ok(from >= (i ? WAKE_CUTS[i - 1][0] + WAKE_CUTS[i - 1][1] : 0) && from + seconds <= WAKE_SECONDS);
    assert.ok(seconds > 1.8 && seconds < 2.6);
  });
  assert.equal(readFileSync(new URL("../public/audio/wake.ogg", import.meta.url)).toString("latin1", 0, 4), "OggS");
  const render = (take) => {
    let seed = 7;
    const work = gen(sr, () => (seed = (seed * 16807) % 2147483647) / 2147483647, take);
    let step = work.next();
    while (!step.done) step = work.next();
    return step.value;
  };
  const rms = (wave, from, to) => Math.sqrt(wave.slice(from * sr, to * sr).reduce((sum, v) => sum + v * v, 0) / ((to - from) * sr));
  const long = render(0), loud = (from, to) => rms(long, from, to);
  const top = loud(0.2, 0.5);
  assert.ok(loud(0, 0.1) > top * 0.6, "no run-up");
  assert.ok(loud(1, 1.3) > top * 0.3 && loud(1, 1.3) < top, "it drags on");
  assert.ok(loud(1.75, 1.9) < top * 0.35, "and is not cut off");
  // the high ones jam at the top, three times on a beat of 240 a minute; the edge of the sound, not its floor
  const edge = render(2).map((v, i, all) => v - (all[i - 1] || 0)), start = 0.144, beat = 60 / 240;
  for (let n = 0; n < 3; n++) {
    const at = start + n * beat;
    assert.ok(rms(edge, at + 0.175, at + 0.235) < rms(edge, at + 0.02, at + 0.14) * 0.4, `stuck, beat ${n + 1}`);
  }
  assert.ok(rms(edge, start + 3 * beat + 0.175, start + 3 * beat + 0.235) > rms(edge, start + 0.02, start + 0.14) * 0.6, "and it runs on");
});
