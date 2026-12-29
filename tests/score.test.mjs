import test from "node:test";
import assert from "node:assert/strict";
import { BOOT_CUE, CHARGE, MATCH_SCENES, SCENE_MIX, SCORE, SCORE_STEMS, sceneMix } from "../src/audio/score.js";
import { Go } from "../src/audio/library.js";
import { ao } from "../src/audio/synthesis.js";

function render(id, sr) {
  let result = Go[id].gen(sr, ao(977), 0);
  if (result && typeof result.next === "function") {
    let step;
    do step = result.next(); while (!step.done);
    result = step.value;
  }
  return Array.isArray(result) ? result : [result];
}

test("the five stems are the same length, finite and audible, so they loop in phase", () => {
  const sr = 8000, samples = Math.round(SCORE.bar * SCORE.loopBars * sr);
  assert.equal(SCORE_STEMS.length, 5);
  for (const id of SCORE_STEMS) {
    assert.equal(Go[id].loop, 1, `${id} must loop`);
    assert.equal(Go[id].music, 1, `${id} must be a music layer`);
    for (const channel of render(id, sr)) {
      assert.equal(channel.length, samples, `${id} is not one loop long`);
      let peak = 0;
      for (const value of channel) {
        assert.ok(Number.isFinite(value), `${id} contains invalid samples`);
        peak = Math.max(peak, Math.abs(value));
      }
      assert.ok(peak > 0.01, `${id} is silent`);
    }
  }
});

test("looting is silent, the chase builds, and a firefight adds rhythm only inside a match", () => {
  assert.deepEqual(sceneMix("search", 0), [0, 0, 0, 0, 0]);
  const sum = (mix) => mix.reduce((total, value) => total + value, 0);
  assert.ok(sum(sceneMix("hunt")) < sum(sceneMix("hunted")));
  assert.ok(sum(sceneMix("hunted")) < sum(sceneMix("extract")));
  // 3v3 对抗 has the chase's music and never its siren, however hot the fight
  assert.ok(sum(sceneMix("arena")) < sum(sceneMix("arenaEnd")));
  for (const scene of ["arena", "arenaEnd"]) for (const heat of [0, 0.5, 1]) assert.equal(sceneMix(scene, heat)[4], 0, `${scene}: no siren`);
  // the chase layer only plays once a bounty is loose
  for (const scene of Object.keys(SCENE_MIX)) {
    const chase = ["hunt", "hunted", "extract", "downed"].includes(scene);
    assert.equal(SCENE_MIX[scene][4] > 0, chase, `${scene} pulse layer`);
    assert.equal(SCENE_MIX[scene].length, SCORE_STEMS.length);
  }
  const fight = sceneMix("search", 1);
  assert.ok(fight[2] > 0.4 && fight[3] > 0.4, "a firefight brings bass and drums in");
  assert.equal(fight[0] + fight[1] + fight[4], 0);
  assert.deepEqual(sceneMix("title", 1), SCENE_MIX.title, "menus ignore combat intensity");
  assert.ok(MATCH_SCENES.has("search") && !MATCH_SCENES.has("title"));
  // the menus do not sound alike
  assert.notDeepEqual(SCENE_MIX.title, SCENE_MIX.prep);
  assert.notDeepEqual(SCENE_MIX.won, SCENE_MIX.lost);
});

test("every broadcast and result cue is registered, finite and short", () => {
  for (const id of ["cue_info", "cue_own", "cue_hot", "cue_hunt", "cue_alarm", "cue_mate_down", "deploy_launch", "deploy_boot", "complete", "death", "objective"]) {
    assert.equal(typeof Go[id]?.gen, "function", `${id} is not registered`);
    const [data] = render(id, 8000);
    assert.ok(data.length / 8000 < 6, `${id} is too long`);
    assert.ok(data.every(Number.isFinite), `${id} contains invalid samples`);
    assert.ok(data.some((value) => Math.abs(value) > 0.01), `${id} is silent`);
  }
});

test("the start-up phrase swells into its stab, breaks up on the way, and fits the hand-over", async () => {
  const { DEPLOY } = await import("../src/ui/deploy-intro.js");
  // the stab falls when the controls go live: the gap between the level being ready and that moment
  assert.ok(Math.abs(BOOT_CUE.hit - (DEPLOY.dissolve - DEPLOY.hold)) < 0.02);
  const sr = 16000, [data] = render("deploy_boot", sr);
  assert.ok(Math.abs(data.length / sr - BOOT_CUE.seconds) < 0.01);
  const rms = (from, to) => {
    let sum = 0;
    const a = Math.round(from * sr), b = Math.round(to * sr);
    for (let i = a; i < b; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / (b - a));
  };
  // a crescendo: each third of the build is louder than the one before, and the stab tops them all
  const third = BOOT_CUE.hit / 3, parts = [0, 1, 2].map((index) => rms(index * third, (index + 1) * third));
  assert.ok(parts[1] > parts[0] * 1.3 && parts[2] > parts[1] * 1.3, parts.map((v) => v.toFixed(3)).join(" < "));
  assert.ok(rms(BOOT_CUE.hit, BOOT_CUE.hit + 0.15) > parts[2] * 1.2);
  // the glitches: a dead hole in the build, and a stutter that repeats a slice sample for sample
  const hole = data.slice(Math.round(0.62 * sr), Math.round(0.64 * sr));
  assert.ok(hole.every((value) => value === 0));
  const size = Math.round(0.027 * sr), from = Math.round(0.46 * sr);
  for (let i = 0; i < size; i++) assert.equal(data[from + size + i], data[from + i]);
  // it ends in silence, not on a step
  assert.ok(rms(BOOT_CUE.seconds - 0.05, BOOT_CUE.seconds) < 0.01);
});

test("a launch silences the lobby's music and its own loop winds up over four bars", () => {
  // the lobby's layers are all out: the launch has its own loop, which is not a mixer layer
  assert.deepEqual(SCENE_MIX.launch, [0, 0, 0, 0, 0]);
  assert.ok(!MATCH_SCENES.has("launch"));
  assert.equal(Go.deploy_charge.loop, 1);
  assert.ok(!Go.deploy_charge.music && !SCORE_STEMS.includes("deploy_charge"));
  const sr = 16000, channels = render("deploy_charge", sr), seconds = SCORE.bar * CHARGE.bars;
  assert.equal(channels.length, 2);
  for (const data of channels) {
    assert.equal(data.length, Math.round(seconds * sr));
    assert.ok(data.every(Number.isFinite));
    const rms = (from, to) => {
      let sum = 0;
      const a = Math.round(from * sr), b = Math.round(to * sr);
      for (let i = a; i < b; i++) sum += data[i] * data[i];
      return Math.sqrt(sum / (b - a));
    };
    // it builds: after the hit on the first beat has rung out, each bar is louder than the last
    const bars = [0, 1, 2, 3].map((bar) => rms(bar * SCORE.bar + 0.8, (bar + 1) * SCORE.bar - 0.15));
    assert.ok(bars[1] > bars[0] && bars[2] > bars[1] * 1.1 && bars[3] > bars[2] * 1.1, bars.map((v) => v.toFixed(3)).join(" < "));
    // and holds its breath before the bar line, where the loop falls onto its first beat again
    assert.ok(rms(seconds - 0.1, seconds - 0.02) < bars[3] * 0.6);
    assert.ok(rms(0, 0.12) > bars[0], "the first beat is a hit");
    // the seam: no step between the last sample and the first
    assert.ok(Math.abs(data[data.length - 1] - data[0]) < 0.08);
  }
});
