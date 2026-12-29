import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createEventBus } from "../src/core/events.js";
import { createCombat } from "../src/combat/combat.js";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { damageAtRange, weaponShotProfile } from "../src/weapons/damage.js";
import { bindHitFeedback } from "../src/audio/hit-feedback.js";
import { fitShield, shieldAbsorb } from "../src/enemies/shield.js";
import { duel } from "./pvp-ttk.mjs";

const guns = Object.fromEntries(ARSENAL.map(gun => [gun.id, gun]));
const forward = new Vector3(0, 0, -1);
function range() {
  const events = createEventBus(), sounds = [];
  let now = 0;
  bindHitFeedback(events.on.bind(events), (id) => sounds.push(id), () => now);
  const enemy = {
    pos: new Vector3(), yaw: 0, armorDurability: 40,
    damage(hit, point, dir) {
      this.amount = hit.amount ?? hit;
      const { blocked, broke } = shieldAbsorb(this, this.amount, dir);
      if (blocked) events.emit("enemy:shield", { enemy, point, broke, byPlayer: true });
    },
  };
  const contact = { enemy, part: "body", dist: 12, point: new Vector3(0, 1.2, 0) };
  const combat = createCombat({ events, physics: { raycast: () => null }, enemies: { raycast: () => contact } });
  const shoot = (gun = guns.m77, dir = forward) => combat.playerShot(new Vector3(), dir, weaponShotProfile(gun));
  return { events, sounds, enemy, contact, shoot, advance() { now += 0.06; } };
}

test("players and local or remote NPCs receive the same per-ray damage after falloff", () => {
  const { enemy, contact, shoot } = range();
  for (const gun of ARSENAL) for (const part of ["body", "weak"]) {
    contact.part = part;
    contact.dist = 33;
    for (const remote of [null, { player: false }, { player: true }]) {
      enemy.remote = remote;
      shoot(gun);
      assert.equal(enemy.amount, damageAtRange(gun, 33) * (part === "body" ? 1 : gun.headshot));
    }
  }
});

test("opening kits allow time to react, burst guns cannot erase light plates in one trigger", () => {
  for (const id of ["m77", "bully", "magnum", "b33", "twin_tap"]) {
    const gun = guns[id], body = duel(gun);
    assert.ok(body.seconds >= 1 && body.seconds <= 1.35, id);
    assert.ok(duel(gun, { vest: "vest_3" }).seconds > body.seconds);
    assert.ok(duel(gun, { part: "weak" }).shots > (gun.burst || 1));
    assert.ok(duel(gun, { part: "weak" }).seconds < body.seconds);
  }
  for (const id of ["longshot", "zeus", "wstr"]) {
    assert.equal(duel(guns[id]).shots, 2);
    assert.equal(duel(guns[id], { part: "weak" }).shots, 2);
  }
  for (const gun of ARSENAL) {
    const times = [null, "vest_1", "vest_2", "vest_3"].map(vest => duel(gun, { vest }).seconds);
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.ok(duel(gun, { hp: 118 }).seconds >= duel(gun).seconds);
  }
});

test("full heavy armour leaves time to react and a carried load can still finish the duel", () => {
  for (const gun of ARSENAL) {
    for (const part of ["weak", "body"]) {
      const close = duel(gun, { distance: 12, vest: "vest_3", part });
      assert.ok(close.seconds >= (gun.pellets ? .5 : .9), gun.id);
    }
    for (const distance of [12, 30, 60]) {
      if (distance > gun.range) continue;
      const result = duel(gun, { distance, hp: 118, vest: "vest_3" });
      assert.ok(Number.isFinite(result.seconds), gun.id + " at " + distance + " m");
    }
  }
});

test("shield contact never doubles as a flesh hit, even when pellets break it", () => {
  const { sounds, enemy, shoot, advance } = range();
  fitShield(enemy, 30);
  enemy.shield.up = true;
  for (let i = 0; i < 3; i++) shoot(guns.wstr);
  assert.deepEqual(sounds, ["impact_shield", "shield_break"]);
  assert.equal(enemy.shield.broken, true);
  advance();
  shoot();
  assert.equal(sounds.at(-1), "impact_armor");
  fitShield(enemy, 60);
  enemy.shield.up = true;
  advance();
  shoot(guns.m77, forward.clone().negate());
  assert.equal(sounds.at(-1), "impact_armor");
  assert.equal(enemy.shield.hp, 60);
});

test("legs, vest, unarmored targets and head get independent cues, not one per pellet", () => {
  const { sounds, events, contact, enemy, shoot, advance } = range();
  events.emit("impact", { from: "enemy", surface: "metal" });
  for (let i = 0; i < 8; i++) shoot(guns.wstr);
  advance();
  contact.point.y = 0.35;
  shoot();
  advance();
  contact.point.y = 1.2;
  enemy.remote = { player: true, armored: false };
  shoot();
  advance();
  contact.part = "weak";
  shoot();
  assert.deepEqual(sounds, ["impact_armor", "impact_flesh", "impact_flesh", "impact_head"]);
});

test("only a personal confirmed result plays a down, kill or headshot", () => {
  const { sounds, events } = range();
  events.emit("enemy:killed", { cause: "bot" });
  events.emit("player:hitEnemy", { killed: false, weak: true });
  events.emit("player:takedown", { kind: "down", headshot: true });
  events.emit("player:takedown", { kind: "kill" });
  events.emit("player:takedown", { kind: "kill", headshot: true });
  assert.deepEqual(sounds, ["confirm_down", "confirm_kill", "confirm_headshot"]);
});

test("overlapping shield and weak collider report shield until the next unblocked shot", () => {
  const { events, enemy, contact, shoot } = range();
  const hits = [];
  events.on("player:hitEnemy", hit => hits.push(hit));
  fitShield(enemy, 40);
  enemy.shield.up = true;
  contact.part = "weak";
  shoot(); shoot(); shoot();
  assert.deepEqual(hits.map(h => [h.material, h.weak]), [
    ["shield", false], ["shield", false], ["head", true],
  ]);
});

test("a frag only confirms real contacts, once for a group, without counting firearm hits", () => {
  const events = createEventBus(), cues = [], hits = [];
  bindHitFeedback(events.on.bind(events), id => cues.push(id), () => 1);
  events.on("player:hitEnemy", h => hits.push(h));
  const enemy = x => ({
    pos: new Vector3(x, 0, 0), hp: 150, alive: true,
    damage(amount) { this.hp -= amount; },
  });
  const targets = [enemy(1), enemy(2), enemy(7), enemy(3)];
  targets[3].remote = { player: true };
  let clear = false;
  const combat = createCombat({
    events, enemies: { list: targets }, physics: { lineOfSight: () => clear },
  });
  const frag = () => combat.explode(new Vector3(), 6, 110, "player");
  frag();
  assert.equal(hits.length, 0);
  clear = true;
  frag();
  assert.deepEqual(hits.map(h => h.source), ["frag"]);
  assert.deepEqual(cues, ["impact_flesh"]);
  assert.ok(targets[0].hp > 0 && targets[0].hp < 150 && targets[1].hp < 150);
  assert.equal(targets[2].hp, 150);
  assert.equal(targets[3].hp, 150);
  assert.equal(combat.stats.hits, 0);
  combat.explode(new Vector3(), 6, 10, "enemy");
  assert.equal(hits.length, 1);
});
