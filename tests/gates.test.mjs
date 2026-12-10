import test from "node:test";
import assert from "node:assert/strict";
import { behindGate, behindGates } from "../src/match/gates.js";
import { BOUNTY } from "../src/match/bounty-config.js";

const p = (x, y, z) => ({ x, y, z });

test("the east shafts: everything under the -1 landing's gate line is behind the gates", () => {
  const east = [{ id: "UG01", pos: p(-29.5, -3.6, -5.4) }];
  assert.equal(behindGates(east, p(-29.5, -3.6, -5.4)), false, "the landing in front of the gate");
  assert.equal(behindGates(east, p(-30, 0.4, 12)), false, "the street");
  assert.equal(behindGates(east, p(-29, BOUNTY.gate.belowY - 0.1, 0)), true, "the second flight");
  assert.equal(behindGates(east, p(-70, -13.6, -30)), true, "the hall");
  assert.equal(behindGates(east, null), false);
});

test("a gate in a wall at ground level closes the flat passage behind it, not the ground in front", () => {
  // A west door in the cliff of the sunken terrace (y -2.8), facing west: inward is east.
  const inward = [0.97, -0.25], len = Math.hypot(...inward);
  const west = { id: "WG01", pos: p(-97.7, -2.8, 18.5),
    behind: { centre: [-95.75, 18.05], inward: inward.map((n) => n / len), depth: 20, halfWidth: 4, below: -0.5 } };
  const at = (d, side = 0, y = -2.8) => p(-95.75 + inward[0] / len * d - inward[1] / len * side, y, 18.05 + inward[1] / len * d + inward[0] / len * side);
  assert.equal(behindGate(west, at(-2)), false, "the terrace in front of the door");
  assert.equal(behindGate(west, at(3)), true, "the passage behind it, as high as the terrace");
  assert.equal(behindGate(west, at(3, 6)), false, "beside the passage, in the rock");
  assert.equal(behindGate(west, at(25)), false, "past its depth");
  assert.equal(behindGate(west, at(3, 0, 0.4)), false, "the campus above the passage");
  assert.equal(behindGates([west], at(3)), true);
  assert.equal(behindGates([west], at(-2)), false);
});
