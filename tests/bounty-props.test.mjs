// The gate props against a stand-in physics world: shut gates have bodies that stop bullets,
// open ones do not, and only our own way out is drawn.
import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "../src/vendor/three-r180.js";
import { createBountyProps } from "../src/raid/bounty-props.js";

const v = (x, y, z) => new Vector3(x, y, z);
function world() {
  const boxes = [];
  return {
    boxes,
    addBox(min, max, options) { const box = { min, max, ...options }; boxes.push(box); return box; },
    removeBox(box) { const index = boxes.indexOf(box); if (index >= 0) boxes.splice(index, 1); },
  };
}
const sites = {
  gates: [0, 1, 2, 3].map((n) => ({
    id: `UG0${n + 1}`, short: `${n + 1}`, pos: v(-31 - n * 5.7, 0.4, 12 - n * 24),
    door: { a: [-31.72 - n * 5.688, 10.92 - n * 24], b: [-29.28 - n * 5.688, 10.36 - n * 24], minY: 0.35, maxY: 2.72 },
  })),
  extractions: [
    { id: "exit-alpha", team: "alpha", pos: v(-60, -13.6, -60), radius: 3.6 },
    { id: "exit-hounds", team: "hounds", pos: v(-80, -13.6, -20), radius: 3.6 },
    { id: "exit-vultures", team: "vultures", pos: v(-70, -13.6, 10), radius: 3.6 },
  ],
};
const state = (gate) => ({ gate: { state: gate, left: 0 }, bounties: [], extracting: new Map() });

test("shut gates put bullet-stopping bodies across every door frame and take them away when they open", () => {
  const physics = world(), props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics });
  assert.equal(props.sealed, true);
  assert.ok(physics.boxes.length >= 4 && physics.boxes.every((box) => box.ballistic === true));
  for (const gate of sites.gates) {
    const mine = physics.boxes.filter((box) => box.gate === gate.id);
    assert.ok(mine.length >= 1, gate.id);
    const { a, b, minY, maxY } = gate.door;
    // the row of boxes spans the frame from jamb to jamb and from floor to lintel
    assert.ok(Math.min(...mine.map((box) => box.min[0])) <= Math.min(a[0], b[0]) && Math.max(...mine.map((box) => box.max[0])) >= Math.max(a[0], b[0]));
    assert.ok(Math.min(...mine.map((box) => box.min[2])) <= Math.min(a[1], b[1]) && Math.max(...mine.map((box) => box.max[2])) >= Math.max(a[1], b[1]));
    assert.ok(mine.every((box) => box.min[1] <= minY && box.max[1] >= maxY));
    // and stays a thin slab, not a block that fills the doorway's approach
    assert.ok(mine.every((box) => box.max[0] - box.min[0] < 1 && box.max[2] - box.min[2] < 0.5));
  }
  props.update(0.1, state("sealed"), { items: [] });
  props.update(0.1, state("opening"), { items: [] });
  assert.equal(props.sealed, true, "the countdown does not open anything");
  props.update(0.1, state("open"), { items: [] });
  assert.equal(props.sealed, false);
  assert.equal(physics.boxes.length, 0);
});

test("a new match seals the gates again and a reset leaves nothing behind", () => {
  const physics = world(), props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics });
  props.update(0.1, state("open"), { items: [] });
  props.begin(sites, { team: "alpha", physics });
  assert.equal(props.sealed, true);
  props.reset();
  assert.equal(physics.boxes.length, 0);
  assert.equal(props.root.children.length, 0);
});

test("only our own way out and the things our team knows about are drawn", () => {
  const props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics: world() });
  const near = (pos) => props.root.children.filter((child) => child.position.distanceTo(pos) < 0.01).length;
  assert.equal(near(sites.extractions[0].pos), 1);
  assert.equal(near(sites.extractions[1].pos) + near(sites.extractions[2].pos), 0);
  const before = props.root.children.length;
  const key = { id: "key-elite-N1", kind: "key", perk: null, pos: { x: 5, y: 0.4, z: -140 } };
  props.update(0.1, state("sealed"), { items: [key] });
  assert.equal(props.root.children.length, before + 1);
  const token = props.root.children.at(-1);
  assert.equal(token.visible, true);
  props.update(0.1, state("sealed"), { items: [] });
  assert.equal(token.visible, false, "a key our team no longer knows about is not shown");
});
