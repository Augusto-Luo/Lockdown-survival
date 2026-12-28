// The gate props against a stand-in physics world: shut gates have bodies that stop bullets,
// open ones do not, and only our own way out is drawn.
import test from "node:test";
import assert from "node:assert/strict";
import { Box3, Scene, Vector3 } from "../src/vendor/three-r180.js";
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
  ],
};
const state = (gate, extra = {}) => ({ gate: { state: gate, left: 0 }, bounties: [], cores: [], extracting: new Map(), ...extra });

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

test("our way out shows only once earned and from close by; theirs never", () => {
  const props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics: world() });
  const at = (pos) => props.root.children.filter((child) => child.position.distanceTo(pos) < 0.01);
  const [exit] = at(sites.extractions[0].pos);
  assert.equal(at(sites.extractions[1].pos).length, 0);
  const show = (extraction, away) => {
    props.update(0.1, state("open"), { items: [], extraction }, { eye: sites.extractions[0].pos.clone().add(v(away, 0, 0)) });
    return exit.visible;
  };
  assert.equal(show(null, 3), false, "not earned: nothing there");
  assert.equal(show(sites.extractions[0], 40), false, "too far");
  assert.equal(show(sites.extractions[0], 3), true);
});

test("a time core has no body of its own here: it lies in a box", () => {
  const props = createBountyProps(new Scene());
  props.begin(sites, { team: "alpha", physics: world() });
  const before = props.root.children.length;
  props.update(0.1, state("sealed"), { items: [{ id: "core-elite-N1", title: "tide", pos: { x: 5, y: 0.4, z: -140 } }] });
  assert.equal(props.root.children.length, before);
  const box = new Box3();
  for (const child of props.root.children) assert.ok(box.setFromObject(child).max.y - child.position.y < 4, "no beams");
});

test("every terminal and post says where the hand goes on it, the terminals on the side people come from", () => {
  const props = createBountyProps(new Scene());
  props.begin({ ...sites, injectors: [{ id: "p1", pos: v(0, 0, 0) }], echoes: [{ id: "e1", pos: v(9, 0, 9) }] }, { team: "alpha", physics: world() });
  assert.deepEqual([...props.marks.keys()], ["gate:UG01", "gate:UG02", "gate:UG03", "gate:UG04", "inject:p1", "echo:e1"]);
  for (const gate of sites.gates) {
    const { mark, out } = props.marks.get(`gate:${gate.id}`);
    assert.ok(Math.hypot(mark.x - gate.pos.x, mark.z - gate.pos.z) < 2.8, "in reach of where it is worked from");
    assert.ok((gate.pos.x - mark.x) * out[0] + (gate.pos.z - mark.z) * out[1] > 0);
  }
  props.reset();
  assert.equal(props.marks.size, 0);
});

test("an injection post fills one slot per core that went in, on every post", () => {
  const props = createBountyProps(new Scene());
  props.begin({ ...sites, elites: [{ id: "a" }, { id: "b" }, { id: "c" }], injectors: [{ id: "p1", pos: v(0, 0, 0) }, { id: "p2", pos: v(30, 0, 0) }], echoes: [{ id: "e1", pos: v(9, 0, 9) }] }, { team: "alpha", physics: world() });
  const lit = () => { const colours = []; props.root.traverse((o) => { if (o.isMesh && o.material.color?.getHex() === 0xffb03a) colours.push(o); }); return colours.length; };
  const none = lit();
  props.answer("p1", 0xffb03a);
  props.sweep("e1", Math.PI / 2, { seconds: 2, beats: [0.5] });
  for (let i = 0; i < 40; i++) props.update(0.1, state("sealed", { cores: [{ id: "x", state: "used", title: "matin" }, { id: "y", state: "held", title: "tide" }] }), { items: [], echoes: [{ id: "e1", read: true }] });
  assert.equal(lit() - none >= 8, true, "four faces of one slot on both posts");
});
