import test from "node:test";
import assert from "node:assert/strict";
import { MATCH_SCENES, SCENE_MIX, SCORE, SCORE_STEMS, sceneMix } from "../src/audio/score.js";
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
  for (const id of ["cue_info", "cue_own", "cue_hot", "cue_hunt", "cue_alarm", "cue_mate_down", "complete", "death", "objective"]) {
    assert.equal(typeof Go[id]?.gen, "function", `${id} is not registered`);
    const [data] = render(id, 8000);
    assert.ok(data.length / 8000 < 6, `${id} is too long`);
    assert.ok(data.every(Number.isFinite), `${id} contains invalid samples`);
    assert.ok(data.some((value) => Math.abs(value) > 0.01), `${id} is silent`);
  }
});
