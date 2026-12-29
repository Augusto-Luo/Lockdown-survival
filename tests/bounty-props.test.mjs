// The gate props against a stand-in physics world: shut gates have bodies that stop bullets,
// open ones do not; a beacon stands at both ways out and comes to life for whoever may use it.
import test from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "../src/vendor/three-r180.js";
import { createBountyProps } from "../src/raid/bounty-props.js";
import { ECHO_SPOTS } from "../src/world/indoor-spots.js";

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
    { id: "exit-alpha", team: "alpha", pos: v(-60, 0.4, -160), radius: 7 },
    { id: "exit-hounds", team: "hounds", pos: v(80, 0.4, 120), radius: 7 },
  ],
};
const state = (gate, extra = {}) => ({ gate: { state: gate, left: 0 }, bounties: [], cores: [], beacons: new Map(), ...extra });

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
  const count = ({ root }) => { let n = 0; root.traverse(() => n++); return n; };
  assert.equal(count(props), count(createBountyProps(new Scene())));
});

test("a beacon stands at both ways out all match, dark: ours blinks once we may use it, a running one puts up its ring for everybody", () => {
  const props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics: world() });
  for (const { id, pos } of sites.extractions) {
    const { mark } = props.marks.get(`beacon:${id}`);
    assert.ok(Math.hypot(mark.x - pos.x, mark.z - pos.z) < 2.6, "in reach of the point itself");
  }
  const drawn = () => { let n = 0; props.root.traverseVisible((o) => { if (o.isMesh) n++; }); return n; };
  const show = (extraction, beacons = new Map()) => { for (let i = 0; i < 20; i++) props.update(0.1, state("sealed", { beacons }), { items: [], echoes: [], extraction }, { eye: v(0, 1.7, 0), time: i * 0.1 }); return drawn(); };
  const dark = show(null);
  assert.equal(show(sites.extractions[0]) >= dark, true);
  const running = show(null, new Map([["hounds", { point: "exit-hounds", pos: sites.extractions[1].pos, left: 20, seconds: 40 }]]));
  assert.ok(running > dark, "the other squad's is there to be seen");
  assert.equal(show(null), dark, "and gone when it is through");
  props.reset();
  assert.equal(props.marks.size, 0);
});

test("a time core has no body of its own here: it lies in a box", () => {
  const props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics: world() });
  const count = () => { let n = 0; props.root.traverse(() => n++); return n; };
  const before = count();
  props.update(0.1, state("sealed"), { items: [{ id: "core-elite-N1", title: "tide", pos: { x: 5, y: 0.4, z: -140 } }] });
  assert.equal(count(), before);
});

test("every terminal and post says where the hand goes on it, the terminals on the side people come from", () => {
  const props = createBountyProps(new Scene()), spot = ECHO_SPOTS[0];
  props.begin({ ...sites, echoes: [{ id: "echo-1", ...spot }] }, { team: "alpha", physics: world() });
  assert.deepEqual([...props.marks.keys()].sort(), ["beacon:exit-alpha", "beacon:exit-hounds", "echo:echo-1", "gate:UG01", "gate:UG02", "gate:UG03", "gate:UG04"]);
  for (const gate of sites.gates) {
    const { mark, out } = props.marks.get(`gate:${gate.id}`);
    assert.ok(Math.hypot(mark.x - gate.pos.x, mark.z - gate.pos.z) < 2.8, "in reach of where it is worked from");
    assert.ok((gate.pos.x - mark.x) * out[0] + (gate.pos.z - mark.z) * out[1] > 0);
  }
  props.reset();
  assert.equal(props.marks.size, 0);
});
