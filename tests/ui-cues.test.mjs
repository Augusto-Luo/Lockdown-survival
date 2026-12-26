import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createCueDispatcher, CUE_RANK } from "../src/ui/ui-cues.js";
import { createInterfaceClips, INTERFACE_CUES, INTERFACE_CUTS } from "../src/audio/interface-clips.js";

// One call of `act` is one user action: everything it asks for happens in one task, then the task ends.
function bench() {
  const played = [], tasks = [];
  let clock = 1000;
  const cues = createCueDispatcher({ play: (cue) => played.push(cue), now: () => clock, defer: (run) => tasks.push(run) });
  const act = (run, ms = 200) => {
    clock += ms;
    const from = played.length;
    run();
    while (tasks.length) tasks.shift()();
    return played.slice(from);
  };
  return { cues, act, played };
}

test("a setter that writes the same value again makes no sound", () => {
  const { cues, act } = bench();
  const panel = (value) => cues.state("lobby.layer", value, (now) => (now ? "open" : "close"));
  assert.deepEqual(act(() => panel(null)), [], "the first value is where it starts, not a change");
  assert.deepEqual(act(() => panel("kit")), ["open"]);
  // the observer fires for its own write, the room is confirmed, the screen is drawn again
  for (let i = 0; i < 5; i++) assert.deepEqual(act(() => panel("kit")), []);
  assert.deepEqual(act(() => { panel("kit"); panel("kit"); panel("teams"); panel("teams"); }), ["open"]);
  assert.deepEqual(act(() => panel(null)), ["close"]);
  assert.deepEqual(act(() => panel(null)), []);
  cues.forget("lobby.");
  assert.deepEqual(act(() => panel("room")), [], "a screen opened again starts over");
});

test("a click that opens something is one sound, the opening's, whichever is asked for first", () => {
  const { cues, act } = bench();
  assert.deepEqual(act(() => { cues.cue("click"); cues.cue("open"); }), ["open"]);
  assert.deepEqual(act(() => { cues.cue("open"); cues.cue("click"); }), ["open"]);
  assert.deepEqual(act(() => { cues.cue("click"); cues.cue("close"); }, 5), ["close"], "the action before does not hold it back");
  assert.deepEqual(act(() => { cues.cue("click"); cues.cue("click"); }, 5), ["click"]);
  // the host changes the mode: a click, the ready it takes back and the mode itself
  assert.deepEqual(act(() => { cues.cue("click"); cues.cue("unready"); cues.cue("mode"); }), ["mode"]);
  // two actions are two sounds, however quick
  assert.deepEqual([...act(() => cues.cue("open"), 10), ...act(() => cues.cue("close"), 10), ...act(() => cues.cue("open"), 10)], ["open", "close", "open"]);
  assert.deepEqual(act(() => cues.cue("toString")), []);
});

test("a hover is the pointer entering a control, not the page being drawn again under it", () => {
  const { cues, act } = bench();
  assert.deepEqual(act(() => cues.enter("a", 10, 10)), [], "nothing is known of the pointer yet");
  assert.deepEqual(act(() => cues.enter("b", 10, 60)), ["hover"]);
  // a click re-renders: another element (or another control) turns up under a pointer that is still
  assert.deepEqual(act(() => { cues.enter(null, 10, 60); cues.enter("b", 10, 60); }), []);
  assert.deepEqual(act(() => cues.enter("c", 10, 60)), []);
  // moving on within what is there now is not an entry either
  assert.deepEqual(act(() => cues.enter("c", 14, 61)), []);
  assert.deepEqual(act(() => { cues.pointer(20, 70); cues.enter("d", 20, 70); }), [], "pointer already reported there");
  assert.deepEqual(act(() => cues.enter("a", 20, 90)), ["hover"]);
  assert.deepEqual(act(() => { cues.enter(null, 20, 120); }), []);
  assert.deepEqual(act(() => cues.enter("a", 20, 90)), ["hover"], "left and came back");
});

test("a tick right after an action belongs to it, and never outranks one", () => {
  const { cues, act } = bench();
  assert.deepEqual(act(() => { cues.cue("hover"); cues.cue("ready"); }), ["ready"]);
  assert.deepEqual(act(() => cues.cue("hover"), 30), [], "the count's first tick");
  assert.deepEqual(act(() => cues.cue("hover"), 1000), ["hover"]);
  assert.deepEqual(act(() => cues.cue("hover"), 20), []);
});

test("every cue has a cut, the cuts do not overlap, and the file is decoded once", async () => {
  assert.deepEqual(Object.keys(INTERFACE_CUES).sort(), Object.keys(CUE_RANK).sort());
  const spans = Object.values(INTERFACE_CUTS).map(([at, seconds, variants]) => [at, at + variants * (seconds + 0.05) - 0.05]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] - spans[i - 1][1] > 0.049);
  assert.ok(spans.at(-1)[1] <= 7.6, "inside the file");

  const file = await readFile(new URL("../public/audio/interface.ogg", import.meta.url));
  assert.equal(file.subarray(0, 4).toString(), "OggS");
  const started = [], out = {};
  let decodes = 0, loads = 0;
  const node = () => ({ gain: { value: 1 }, connect(to) { this.to = to; }, disconnect() {} });
  const audio = {
    currentTime: 3,
    createGain: node,
    createBufferSource: () => ({ ...node(), start(...args) { started.push({ args, to: this.to }); } }),
    decodeAudioData: async (data) => { decodes++; assert.equal(data, file); return { duration: 7.6 }; },
  };
  const clips = createInterfaceClips(audio, out, { load: async () => { loads++; return file; }, random: () => 0.99 });
  assert.equal(clips.play("open"), false, "not there yet: the caller has a stand-in");
  await clips.ready;
  for (const cue of Object.keys(INTERFACE_CUES)) assert.equal(clips.play(cue), true, cue);
  assert.equal(clips.play("nope"), false);
  assert.deepEqual([loads, decodes, started.length], [1, 1, Object.keys(INTERFACE_CUES).length]);
  assert.ok(started.every((entry) => entry.to.to === out && entry.args[1] + entry.args[2] <= 7.6));
  assert.ok(Math.abs(started[1].args[1] - 0.55) < 1e-9, "the third blip");
});
