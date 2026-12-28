import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "../src/vendor/three-r180.js";
import { createEventBus } from "../src/core/events.js";
import { createPlayer } from "../src/player/player.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { KITS } from "../src/raid/kits.js";
import { ITEMS } from "../src/raid/items.js";
import { WEIGHT, carriedLoad, loadEffects, weightEffects } from "../src/raid/weight.js";

const kitLoad = (kit) => loadEffects({ carry: [kit.primary, null], armor: kit.armor, bag: kit.supplies });

test("every item has a weight; guns and vests are heavy, supplies are light", () => {
  for (const [id, def] of Object.entries(ITEMS)) {
    if (def.kind === "core") { // carried on the body, not in the pack
      assert.equal(def.weight, 0, id);
      continue;
    }
    assert.ok(def.weight > 0, id);
    if (["weapon", "armor"].includes(def.kind)) assert.ok(def.weight >= 1.3, id);
    else assert.ok(def.weight <= 0.35, id);
  }
  // higher tiers weigh more inside each class
  assert.ok(ITEMS.vest_1.weight < ITEMS.vest_2.weight && ITEMS.vest_2.weight < ITEMS.vest_3.weight);
  assert.ok(ITEMS.zeus.weight > ITEMS.m77.weight && ITEMS.longshot.weight > ITEMS.m77.weight);
});

test("starting kits run free or nearly free; a second gun or a heavy plate costs mobility", () => {
  for (const kit of KITS) {
    const effects = kitLoad(kit);
    assert.ok(effects.speed >= 0.95, `${kit.id}: ${effects.load} kg, speed ${effects.speed}`);
  }
  assert.equal(kitLoad(KITS.find((kit) => kit.id === "assault")).over, 0);
  assert.equal(kitLoad(KITS.find((kit) => kit.id === "recon")).over, 0);
  const assault = { carry: ["m77", null], armor: "vest_1", bag: [] };
  const base = loadEffects(assault);
  const twoGuns = loadEffects({ ...assault, carry: ["m77", "b33"] });
  const heavyPlate = loadEffects({ ...assault, armor: "vest_3" });
  const everything = loadEffects({ carry: ["m77", "zeus"], armor: "vest_3", bag: [{ id: "longshot", qty: 1 }, { id: "vest_2", qty: 1 }] });
  assert.ok(twoGuns.speed < base.speed && twoGuns.speed < 0.96, `two guns ${twoGuns.speed}`);
  assert.ok(heavyPlate.speed < 0.92, `vest_3 ${heavyPlate.speed}`);
  assert.ok(heavyPlate.decel < 0.65, "a heavy plate makes a run much harder to stop");
  assert.ok(everything.speed >= 1 - WEIGHT.maxOver * WEIGHT.slowPerKg - 1e-9, "the penalty is capped");
  assert.ok(everything.speed < 0.8 && everything.level === 3);
  // spare guns in the pack weigh the same as in a slot
  assert.equal(loadEffects({ ...assault, bag: [{ id: "b33", qty: 1 }] }).load, twoGuns.load);
});

test("a pack full of meds, ammo and armour repair barely slows anyone down", () => {
  const bag = [
    { id: "bandage", qty: 4 }, { id: "bandage", qty: 4 }, { id: "medkit", qty: 2 }, { id: "medkit", qty: 2 },
    { id: "ammo_light", qty: 60 }, { id: "ammo_light", qty: 60 }, { id: "ammo_light", qty: 60 }, { id: "armor_kit", qty: 2 },
    { id: "armor_kit", qty: 2 }, { id: "flashbang", qty: 2 }, { id: "frag", qty: 2 }, { id: "ammo_light", qty: 60 },
  ];
  const load = carriedLoad({ carry: ["m77", null], armor: "vest_1", bag });
  assert.ok(load.supplies > WEIGHT.pouch, "a full pack of supplies does weigh something");
  assert.ok(load.load - load.gear <= 1.2, `only ${(load.load - load.gear).toFixed(2)} kg of it counts`);
  // even on the breacher, who is already past the free load
  for (const kit of KITS) {
    const full = loadEffects({ carry: [kit.primary, null], armor: kit.armor, bag });
    const empty = loadEffects({ carry: [kit.primary, null], armor: kit.armor, bag: [] });
    assert.ok(empty.speed - full.speed <= 0.025, `${kit.id}: a full pack costs ${((empty.speed - full.speed) * 100).toFixed(1)}%`);
  }
});

test("weight effects follow the documented formula", () => {
  const e = weightEffects(12);
  assert.equal(e.over, 5);
  assert.ok(Math.abs(e.speed - (1 - 5 * WEIGHT.slowPerKg)) < 1e-9);
  assert.ok(Math.abs(e.accel - 1 / (1 + 5 * WEIGHT.accelPerKg)) < 1e-9);
  assert.ok(Math.abs(e.decel - 1 / (1 + 5 * WEIGHT.decelPerKg)) < 1e-9);
  assert.equal(e.name, "负重");
  assert.equal(weightEffects(3).over, 0);
  assert.equal(weightEffects(3).speed, 1);
  assert.equal(weightEffects(100).over, WEIGHT.maxOver);
});

// A flat 120 m floor, the player running +Z and then letting go.
function floor(y, s) {
  return [-s, y, -s, -s, y, s, s, y, s, -s, y, -s, s, y, s, s, y, -s];
}
function runner(motion) {
  const context = {
    params: {},
    camera: new PerspectiveCamera(74, 1.7, 0.08, 300),
    events: createEventBus(),
    render: { post: {} },
    level: { ladders: [], killY: -30 },
    raid: { motion },
    input: { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, lean: 0, sprint: false, pressed: () => false },
  };
  context.physics = createCampusPhysics(context, { bounds: { minX: -60, maxX: 60, minZ: -60, maxZ: 60 }, floorTriangles: floor(0, 60), ladders: [] });
  context.player = createPlayer(context);
  context.player.reset({ pos: new Vector3(0, context.physics.groundHeight(0, 0, 0.42), 0), yaw: 0 });
  const speed = () => Math.hypot(context.player.vel.x, context.player.vel.z);
  const step = (frames) => {
    for (let i = 0; i < frames; i++) context.player.update(1 / 60);
  };
  return { context, speed, step };
}

test("a heavy load lowers top speed and makes the player slide further when they stop", () => {
  const measure = (motion) => {
    const r = runner(motion);
    r.context.input.move.y = 1;
    r.step(120);
    const top = r.speed();
    r.context.input.move.y = 0;
    const from = r.context.player.pos.clone();
    let frames = 0;
    while (r.speed() > 0.05 && frames < 300) { r.step(1); frames++; }
    return { top, frames, slide: r.context.player.pos.distanceTo(from) };
  };
  const light = measure(null);
  const heavy = loadEffects({ carry: ["m77", "zeus"], armor: "vest_3", bag: [] });
  const loaded = measure({ speed: heavy.speed, accel: heavy.accel, decel: heavy.decel });
  assert.ok(light.top > 1, `runs at ${light.top}`);
  assert.ok(Math.abs(loaded.top / light.top - heavy.speed) < 0.03, `top speed ×${(loaded.top / light.top).toFixed(3)}`);
  assert.ok(loaded.frames > light.frames * 1.5, `stops in ${loaded.frames} frames vs ${light.frames}`);
  assert.ok(loaded.slide > light.slide, `slides ${loaded.slide.toFixed(2)} m vs ${light.slide.toFixed(2)} m`);
  // a throw forbids sprinting and jumping
  const r = runner({ speed: 0.55, sprint: false, jump: false });
  r.context.input.move.y = 1;
  r.context.input.sprint = true;
  r.step(120);
  assert.ok(r.speed() < light.top * 0.6, "no sprint while throwing");
});
