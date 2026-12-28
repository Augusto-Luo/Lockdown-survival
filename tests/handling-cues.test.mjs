import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { FALLBACKS } from "../src/core/fallbacks.js";
import { createEventBus } from "../src/core/events.js";
import { createRandom } from "../src/core/random.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { boltCues, crossedCues, reloadCues } from "../src/weapons/handling-cues.js";
import { createWeapon } from "../src/weapons/weapon.js";
import { HANDLING_CUTS, HANDLING_SECONDS } from "../src/audio/handling-cuts.js";
import { createHandlingClips, HANDLING_STANDS } from "../src/audio/handling-clips.js";

const beats = (T) => ({ magout: T * 0.22, magin: T * 0.64, boltT: T * 0.86 });
const cuesOf = (def, scale = 1, empty = true) => {
  const T = (def.id === "lever" ? 0.59 + 0.43 * 4 : empty ? def.reloadEmptyT ?? def.reloadT : def.reloadT) * scale;
  return { T, cues: reloadCues(def.id, { T, empty, shells: def.id === "lever" ? 4 : 2 }, beats(T)) };
};

function setup() {
  const camera = new PerspectiveCamera(74, 16 / 9, 0.05, 300);
  const heard = [], events = createEventBus();
  const context = {
    camera, events, viewCamera: new PerspectiveCamera(54, 16 / 9, 0.01, 10),
    mats: FALLBACKS.mats(), rng: createRandom(4207),
    input: { fire: false, ads: false, look: { dx: 0, dy: 0 } },
    player: { alive: true, eye: camera.position.clone(), vel: new Vector3(), speed: 0, onGround: true, addRecoil() {}, addShake() {} },
    combat: { playerShot: () => null },
  };
  events.on("weapon:handling", ({ weapon, cue }) => heard.push(`${weapon}.${cue}`));
  return { context, heard };
}

test("every gun has its own sound for each cue it can play, two takes of the main ones", () => {
  for (const def of ARSENAL) {
    const cuts = HANDLING_CUTS[def.id];
    const used = [...cuesOf(def).cues, ...cuesOf(def, 1, false).cues].map(({ cue }) => cue);
    if (def.boltAction) used.push(...boltCues(1).map(({ cue }) => cue));
    for (const cue of [...used, "draw", "holster", "aim", "lower", "dry"]) assert.ok(cuts?.[cue]?.length, `${def.id} ${cue}`);
    for (const cue of [...new Set(used)].filter((cue) => cue !== "spin")) assert.ok(cuts[cue].length >= 2, `${def.id} ${cue} has one take`);
  }
});

test("the cuts lie inside the sprite, apart from each other", () => {
  const cuts = Object.values(HANDLING_CUTS).flatMap((cues) => Object.values(cues).flat()).sort((a, b) => a[0] - b[0]);
  let end = 0;
  for (const [offset, seconds] of cuts) {
    assert.ok(seconds > 0.01 && seconds < 1, `${seconds} s at ${offset}`);
    assert.ok(offset - end > 0.03, `cut at ${offset} touches the one before`);
    end = offset + seconds;
  }
  assert.ok(end <= HANDLING_SECONDS);
  assert.ok(readFileSync(new URL("../public/audio/handling.ogg", import.meta.url)).length < 600 * 1024);
});

test("cues keep their order at every handling speed and fall before the end", () => {
  for (const def of ARSENAL) {
    for (const scale of def.hound ? [1] : [1, 0.7, 0.4]) {
      const { T, cues } = cuesOf(def, scale);
      assert.ok(cues.every(({ t }, i) => t > 0 && t < T && (!i || t >= cues[i - 1].t)), `${def.id} x${scale}`);
      const at = (cue) => cues.find((entry) => entry.cue === cue)?.t;
      if (at("seat")) assert.ok(at("release") < at("stow") && at("stow") < at("knock") && at("knock") < at("seat"), `${def.id} x${scale}`);
      // the main beats move with the reload
      if (at("seat")) assert.ok(Math.abs(at("seat") - T * 0.64) < 1e-9);
    }
    if (!def.hound && def.id !== "wstr") {
      const partial = cuesOf(def, 1, false).cues.map(({ cue }) => cue);
      assert.ok(!partial.includes("home") && !partial.includes("lock"), `${def.id} racks a loaded gun`);
    }
  }
});

test("a clock passes each cue once, whatever the frame rate", () => {
  const { T, cues } = cuesOf(ARSENAL.find(({ id }) => id === "zeus"));
  for (const step of [1 / 240, 1 / 60, 0.1, T]) {
    const heard = [];
    for (let t = 0; t < T; t += step) heard.push(...crossedCues(cues, t, t + step));
    assert.deepEqual(heard, cues.map(({ cue }) => cue));
  }
});

test("the gun in hand emits its reload cues, and none after it is interrupted, dead or put away", async () => {
  const { context, heard } = setup();
  const weapon = await createWeapon(context);
  const tick = (seconds) => { for (let i = 0; i < seconds * 60; i++) weapon.update(1 / 60); };
  const shoot = () => { context.input.fire = true; tick(0.1); context.input.fire = false; tick(0.8); heard.length = 0; };
  for (const id of ["m77", "bully", "wstr", "revolver"]) {
    await weapon.setPrimary(id);
    weapon.reset();
    shoot();
    weapon.reloadNow();
    tick(4);
    const cues = heard.map((name) => name.split(".")[1]);
    assert.ok(heard.length && heard.every((name) => name.startsWith(`${id}.`)), id);
    assert.equal(cues[0], "start", id);
    assert.ok(cues.includes({ wstr: "snap", revolver: "knock" }[id] || "seat"), `${id}: ${cues}`);
    assert.equal(cues.filter((cue) => cue === "end").length, 1, `${id}: ${cues}`);

    shoot();
    weapon.reloadNow();
    tick(0.3);
    assert.ok(heard.length, id);
    weapon.interrupt();
    heard.length = 0;
    tick(4);
    assert.deepEqual(heard, [], `${id} goes on after a cancel`);
  }
  await weapon.setPrimary("m77");
  weapon.reset();
  shoot();
  weapon.reloadNow();
  tick(0.3);
  context.player.alive = false;
  heard.length = 0;
  tick(3);
  assert.deepEqual(heard, []);
});

test("the player starts takes on the clock, stands aside without the file and cuts what rings", async () => {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  const started = [], stopped = [];
  const audio = {
    currentTime: 1,
    decodeAudioData: async () => ({ duration: HANDLING_SECONDS }),
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    createBufferSource: () => ({ playbackRate: param(), connect() {}, start: (...at) => started.push(at), stop: (at) => stopped.push(at) }),
  };
  const clips = createHandlingClips(audio, {}, { load: async () => new ArrayBuffer(8), random: () => 0.5 });
  assert.equal(clips.play("m77", "seat"), false);
  await clips.ready;
  assert.equal(clips.play("m77", "seat"), true);
  assert.equal(clips.play("m77", "seat"), true);
  assert.notEqual(started[0][1], started[1][1], "the same take twice running");
  assert.equal(clips.play("m77", "no such cue"), false);
  clips.cut();
  assert.equal(stopped.length, 2);
  for (const cue of ["release", "seat", "home", "start", "dry", "snap", "shell"]) assert.ok(HANDLING_STANDS[cue], cue);
});
