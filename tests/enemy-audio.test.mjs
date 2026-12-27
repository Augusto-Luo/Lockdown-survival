import test from "node:test";
import assert from "node:assert/strict";
import { createEventBus } from "../src/core/events.js";
import { ENEMY_DIFFICULTY } from "../src/enemies/difficulty.js";
import { Go } from "../src/audio/library.js";
import { ao, Kb, Qb, em, ml, tn } from "../src/audio/synthesis.js";
import { createEnemyAudio } from "../src/audio/enemy-audio.js";
import { addEntryTexture, MACHINES } from "../src/audio/enemy-sounds.js";

function render(id, take = 0) {
  const def = Go[id];
  const data = def.gen(def.sr, ao(Kb(id) + take * 7919), take);
  em(data, def.sr, .0003, .012);
  return ml(data, def.peak / Qb(data));
}

test("all garrison roles have positional, finite cues, varied boots and distinct motor frequencies", () => {
  const frequencies = new Set();
  for (const role of Object.keys(ENEMY_DIFFICULTY)) {
    frequencies.add(MACHINES[role].alarm);
    const actions = ["step", "entry", "lock", "down", "reload"];
    if (ENEMY_DIFFICULTY[role].shield) actions.push("shield");
    if (role === "boss") actions.push("throw");
    for (const action of actions) {
      const id = `mech_${role}_${action}`;
      assert.equal(Go[id].bus, "world");
      for (let i = 0; i < Go[id].n; i++) {
        const sound = render(id, i);
        assert.ok(sound.every(Number.isFinite), id);
        assert.ok(Qb(sound) > .1 && Qb(sound) < .9, id);
        assert.ok(Math.abs(sound.at(-1)) < .001);
      }
    }
    const step = `mech_${role}_step`;
    assert.notDeepEqual(render(step, 0), render(step, 1));
  }
  assert.equal(frequencies.size, Object.keys(ENEMY_DIFFICULTY).length);
});

test("boots grow heavier and motors deepen across tiers", () => {
  const roles = ["scav", "raider", "guard", "heavy", "elite", "boss"];
  for (let i = 1; i < roles.length; i++) {
    const prev = roles[i - 1], next = roles[i];
    assert.ok(MACHINES[prev].drive < MACHINES[next].drive);
    assert.ok(MACHINES[prev].alarm > MACHINES[next].alarm);
    assert.ok(MACHINES[prev].boot > MACHINES[next].boot);
    const a = render(`mech_${prev}_step`), b = render(`mech_${next}_step`);
    const energy = data => data.reduce((sum, x) => sum + x * x, 0);
    assert.ok(a.length < b.length && energy(a) < energy(b), next + " step");
  }
});

test("detection hits immediately and carries low-end energy, ordinary units have a single strike", () => {
  const energy = data => data.reduce((sum, x) => sum + x * x, 0);
  for (const role of Object.keys(MACHINES)) {
    const id = `mech_${role}_entry`, sr = Go[id].sr;
    const clip = render(id);
    assert.ok(Qb(clip.subarray(0, sr * .01)) > Qb(clip) * .9, id);
    assert.ok(energy(tn(clip.slice(), "lp", 250, .707, sr)) > energy(clip) * .55, id);
    if (role === "elite") continue;
    const window = Math.round(clip.length / 5);
    const attack = energy(clip.subarray(0, window));
    for (let i = window; i < clip.length; i += window) {
      assert.ok(energy(clip.subarray(i, i + window)) < attack * .4, id);
    }
  }
});

test("elite has two short impacts, boss has a single long rumble and the locks match", () => {
  const peak = (x, from, to) => Qb(x.subarray(Math.round(from * 32000), Math.round(to * 32000)));
  const elite = render("mech_elite_entry"), boss = render("mech_boss_entry");
  assert.ok(peak(elite, 0, .02) > .6 && peak(elite, .16, .18) > .55);
  assert.equal(peak(elite, .13, .16), 0);
  assert.ok(peak(boss, .13, .16) > .3);
  assert.ok(elite.length < 32000 * .7 && boss.length > 32000 * 1.7);
  assert.ok(peak(boss, 1, 1.3) > .04);
  for (const take of [0, 1]) {
    const pair = render("mech_elite_lock", take), slam = render("mech_boss_lock", take);
    assert.ok(peak(pair, .073, .095) > peak(pair, .049, .07) * 1.8);
    assert.ok(slam.length > pair.length * 1.5);
  }
});

test("recorded leader layers preserve the synthetic fallback's peak and fade", () => {
  const data = Float32Array.from({length: 16000 * 7}, (_, i) => Math.sin(i / 7));
  const zone = { sampleRate: 16000, numberOfChannels: 2, getChannelData: () => data };
  for (const role of ["elite", "boss"]) {
    const dry = render(`mech_${role}_entry`);
    const wet = addEntryTexture(dry.slice(), 32000, zone, role);
    assert.notDeepEqual(dry, wet);
    if (role === "elite") assert.equal(Qb(wet.subarray(4200, 5100)), 0);
    assert.ok(Math.abs(Qb(wet) - Qb(dry)) < .00001);
    assert.ok(Math.abs(wet.at(-1)) < .001);
  }
});

const unit = (archetype, x = 6) => ({
  id: 1, human: true, alive: true, archetype, pos: { x, y: 0, z: 0 }, hunt: {}, anim: {},
});
function mixer() {
  const listener = { x: 0, y: 1.6, z: 0 };
  const bus = createEventBus();
  const m = { calls: [], time: 0, enabled: true, listener, player: {}, emit: bus.emit };
  m.audio = createEnemyAudio({ listener, player: () => m.player, on: bus.on.bind(bus),
    enabled: () => m.enabled, clock: () => m.time,
    play: (id, options) => m.calls.push({id, ...options}) });
  m.frame = (...units) => m.audio.update(units);
  m.ids = () => m.calls.map(c => c.id);
  return m;
}

test("proximity, noise, attacks on bots and gunfire never announce a player threat", () => {
  const m = mixer(), boss = unit("boss"), guard = unit("guard");
  m.frame(boss, guard);
  boss.hunt.target = guard;
  for (const event of ["spotted", "alert", "telegraph", "fire"]) m.emit("enemy:" + event, { enemy: boss });
  m.emit("enemy:alert", { enemy: { ...guard, hunt: null }, noise: true });
  m.frame(boss, guard);
  assert.deepEqual(m.ids(), []);
  boss.hunt.target = m.player;
  m.emit("enemy:spotted", { enemy: boss });
  m.emit("enemy:alert", { enemy: boss });
  m.frame(boss);
  assert.deepEqual(m.ids(), ["mech_boss_entry"]);
  assert.equal(m.calls[0].pos, boss.pos);
  m.time = .12;
  m.emit("enemy:telegraph", { enemy: boss });
  m.frame(boss);
  assert.deepEqual(m.ids(), ["mech_boss_entry", "mech_boss_lock"]);
  m.time = .2;
  m.emit("enemy:telegraph", { enemy: boss });
  m.emit("enemy:spotted", { enemy: boss });
  m.frame(boss);
  assert.equal(m.calls.length, 2);
  m.time = 6;
  m.frame(boss);
  assert.equal(m.calls.length, 2);
  m.emit("enemy:spotted", { enemy: boss });
  m.frame(boss);
  assert.equal(m.calls.length, 3);
});

test("one discovery per group, excludes hunters and the bunker, survives reuse and pause", () => {
  const m = mixer(), guard = unit("guard"), boss = unit("boss"), elite = unit("elite");
  const hunter = { ...unit("boss"), hunter: { team: "alpha" } };
  const list = [hunter, guard, elite, boss];
  boss.pos.y = -13;
  const detect = enemy => {
    enemy.hunt.target = m.player;
    m.emit("enemy:spotted", { enemy });
  };
  m.enabled = false;
  detect(elite);
  m.frame(...list);
  assert.equal(m.calls.length, 0);
  m.enabled = true;
  list.forEach(detect);
  m.frame(...list);
  assert.deepEqual(m.ids(), ["mech_elite_entry"]);
  m.listener.y = -11;
  detect(boss);
  m.frame(...list);
  assert.equal(m.calls.at(-1).id, "mech_boss_entry");
  m.time = 1;
  boss.id++;
  detect(boss);
  m.frame(boss);
  assert.equal(m.calls.length, 3);
  boss.anim.reload = .2;
  m.frame(boss);
  boss.anim.reload = .8;
  m.frame(boss);
  assert.equal(m.calls.filter(c => c.id.endsWith("_reload")).length, 1);
});

test("standalone visual contact and targeted guest warnings use both phases", () => {
  const m = mixer(), enemy = { ...unit("guard"), hunt: null };
  m.emit("enemy:alert", { enemy });
  m.emit("enemy:telegraph", { enemy });
  m.frame(enemy);
  assert.deepEqual(m.ids(), ["mech_guard_entry", "mech_guard_lock"]);
  const remote = { ...unit("elite"), remote: {} };
  m.emit("enemy:fire", { enemy: remote });
  m.frame(remote);
  assert.equal(m.calls.length, 2);
  for (const action of ["entry", "lock"]) m.emit("enemy:threat", { enemy: remote, action });
  m.frame(remote);
  assert.deepEqual(m.ids().slice(2), ["mech_elite_entry", "mech_elite_lock"]);
});

test("the shared command opens abruptly and rises into a thinner, quieter high register", () => {
  const { sr, n, bus, max } = Go.mech_command;
  assert.deepEqual([n, bus, max], [1, "world", 1]);
  const data = render("mech_command");
  assert.ok(data.every(Number.isFinite));
  const attack = data.subarray(0, sr * .1);
  const tail = data.subarray(sr * .99, sr * 1.14);
  const power = x => x.reduce((sum, v) => sum + v * v, 0) / x.length;
  const highShare = x => power(tn(x.slice(), "hp", 1300, .707, sr)) / power(x);
  assert.ok(Qb(data.subarray(0, sr * .015)) > .5 && Qb(data) < .8);
  assert.ok(highShare(attack) < .2 && highShare(tail) > .55);
  assert.ok(power(tail) < power(attack) * .3 && power(tail) > power(attack) * .04);
  assert.ok(Math.abs(data.at(-1)) < .001);
});

test("only leaders bark after identification, yielding to lock and sharing a cooldown", () => {
  const m = mixer();
  const see = enemy => {
    enemy.hunt.target = m.player;
    m.emit("enemy:spotted", { enemy });
    m.frame(enemy);
  };
  const elite = unit("elite"), boss = unit("boss");
  see(unit("guard"));
  m.time = .45;
  m.frame();
  assert.deepEqual(m.ids(), ["mech_guard_entry"]);
  see(elite);
  m.time = .84;
  m.emit("enemy:telegraph", { enemy: elite });
  m.frame(elite);
  assert.deepEqual(m.ids().slice(1), ["mech_elite_entry", "mech_elite_lock"]);
  m.time = 1.1;
  m.frame(elite);
  assert.equal(m.ids().at(-1), "mech_command");
  assert.equal(m.calls.at(-1).pos, elite.pos);
  m.time = 2;
  see(boss);
  m.time = 2.4;
  m.frame(boss);
  assert.equal(m.ids().at(-1), "mech_boss_entry");
  m.time = 12;
  see(boss);
  m.time = 12.4;
  m.frame(boss);
  assert.equal(m.ids().at(-1), "mech_command");
  assert.equal(m.calls.at(-1).pos, boss.pos);
});

test("pending commands expire on death, retarget, body reuse or match reset", () => {
  for (const interrupt of [
    (m, e) => { e.alive = false; },
    (m, e) => { e.hunt.target = unit("guard"); },
    (m, e) => { e.id++; },
    m => m.audio.reset(),
  ]) {
    const m = mixer(), enemy = unit("elite");
    enemy.hunt.target = m.player;
    m.emit("enemy:spotted", { enemy });
    m.frame(enemy);
    interrupt(m, enemy);
    m.time = .4;
    m.frame(enemy);
    assert.deepEqual(m.ids(), ["mech_elite_entry"]);
  }
  const m = mixer(), enemy = { ...unit("boss"), remote: {} };
  m.emit("enemy:threat", { enemy, action: "entry" });
  m.frame(enemy);
  m.time = .4;
  m.frame(enemy);
  assert.deepEqual(m.ids(), ["mech_boss_entry", "mech_command"]);
});
