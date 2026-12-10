// Carried weight: guns and vests slow the player down and make a run harder to stop; supplies ride
// in pouches and barely count. Pure functions: safe to import from Node unit tests.
//
//   gear     = every weapon (both slots and any in the pack) + worn vest + any vest in the pack
//   supplies = meds, armour repair, ammo and grenades, of which the first `pouch` kg are free
//   load     = gear + max(0, supplies - pouch)
//   over     = clamp(load - free, 0, maxOver)
//   speed    = 1 - over * slowPerKg            (top speed, walk / sprint / crouch / ADS alike)
//   accel    = 1 / (1 + over * accelPerKg)     (how quickly a run builds up)
//   decel    = 1 / (1 + over * decelPerKg)     (how quickly a run stops: the inertia)
import { itemDef } from "./items.js";

export const WEIGHT = {
  free: 7, // a kit's gun and light vest weigh under this: no penalty at the start
  pouch: 4, // kg of supplies carried for free: about a full pack of meds, ammo and repair kits
  slowPerKg: 0.018,
  accelPerKg: 0.035,
  decelPerKg: 0.12,
  maxOver: 14, // past this, more weight changes nothing (speed bottoms out at 1 - 14 * 0.018 = 0.748)
  // Labels for the HUD, by kg over the free load.
  levels: [
    { over: 0, name: "轻装", code: "LIGHT" },
    { over: 0.01, name: "适中", code: "LOADED" },
    { over: 5, name: "负重", code: "HEAVY" },
    { over: 10, name: "超重", code: "OVERLOADED" },
  ],
};

const GEAR = new Set(["weapon", "armor"]);

export function itemWeight(id) {
  return itemDef(id)?.weight ?? 0;
}

// carry: the two weapon slot ids; armor: the worn vest id (or { id }); bag: backpack entries.
export function carriedLoad({ carry = [], armor = null, bag = [] } = {}, tune = WEIGHT) {
  let gear = 0;
  let supplies = 0;
  for (const id of carry) if (id) gear += itemWeight(id);
  const vest = typeof armor === "string" ? armor : armor?.id;
  if (vest) gear += itemWeight(vest);
  for (const entry of bag) {
    const def = itemDef(entry?.id);
    if (!def) continue;
    const kg = (def.weight ?? 0) * (entry.qty || 1);
    if (GEAR.has(def.kind)) gear += kg;
    else supplies += kg;
  }
  const load = gear + Math.max(0, supplies - tune.pouch);
  return { gear: round(gear), supplies: round(supplies), load: round(load) };
}

export function weightEffects(load, tune = WEIGHT) {
  const over = Math.max(0, Math.min(tune.maxOver, load - tune.free));
  let level = tune.levels[0];
  for (const entry of tune.levels) if (over >= entry.over) level = entry;
  return {
    load: round(load),
    free: tune.free,
    over: round(over),
    speed: 1 - over * tune.slowPerKg,
    accel: 1 / (1 + over * tune.accelPerKg),
    decel: 1 / (1 + over * tune.decelPerKg),
    level: tune.levels.indexOf(level),
    name: level.name,
    code: level.code,
  };
}

export function loadEffects(state, tune = WEIGHT) {
  const load = carriedLoad(state, tune);
  return { ...weightEffects(load.load, tune), gear: load.gear, supplies: load.supplies };
}

function round(value) {
  return Math.round(value * 100) / 100;
}
