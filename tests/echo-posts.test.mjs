// The body of the echo posts: where the hand goes, the glint that gives one away, the picture it throws
// up and the light in its lens while it is awake. No renderer: what is made, shown, lit and let go.
import test from "node:test";
import assert from "node:assert/strict";
import { Group } from "../src/vendor/three-r180.js";
import { BOUNTY } from "../src/match/bounty-config.js";
import { createEchoPosts, glintLevel, postSeed } from "../src/raid/echo-posts.js";
import { onPicture, placeText } from "../src/raid/echo-picture.js";
import { ECHO_SPOTS } from "../src/world/indoor-spots.js";

const some = ["wall", "desk", "panel"].map((body, i) => ({ id: `echo-${i + 1}`, ...ECHO_SPOTS.find((spot) => spot.body === body) }));
const { glint, showSeconds } = BOUNTY.echo;
const ELITE = { kind: "elite", title: "nightjar", pos: { x: 52.5, y: 0.5, z: -12 } }, CORE = { kind: "core", title: "tide", pos: { x: -60, y: 8, z: -20 } };
const make = (echoes = some) => {
  const parent = new Group(), posts = createEchoPosts(parent);
  posts.begin(echoes, {});
  const eye = { x: 0, y: 0, z: 0 };
  const stand = (index) => { const { at, out } = some[index]; Object.assign(eye, { x: at[0] + out[0] * 3, y: at[1], z: at[2] + out[1] * 3 }); };
  let time = 0;
  stand(0);
  const run = (seconds, each = () => {}) => { for (let t = 0; t < seconds; t += 1 / 60) { time += 1 / 60; posts.update(1 / 60, { eye, time }); each(time); } };
  const pictures = () => posts.root.children.filter((child) => child.name === "echo-picture");
  return { parent, posts, run, pictures, stand, stars: () => posts.root.getObjectByName("echo-glints") };
};

test("the mark is the socket of each kind, and a post without a body still has one", () => {
  const { posts } = make([...some, { id: "bare", pos: { x: 1, y: 2, z: 3 } }]);
  assert.deepEqual([...posts.marks.keys()], ["echo-1", "echo-2", "echo-3", "bare"]);
  for (const { id, at, out } of some) {
    const { mark, out: side } = posts.marks.get(id);
    assert.ok(Math.hypot(mark.x - at[0], mark.y - at[1], mark.z - at[2]) < 0.2, id);
    assert.deepEqual(side, out);
  }
  assert.equal(posts.marks.get("bare").out, null);
  assert.ok(posts.marks.get("bare").mark.y > 2);
  posts.show("bare", ELITE);
  posts.wake("bare", 0xffffff);
  posts.show("nobody", ELITE);
  posts.update(1 / 60, { eye: { x: 0, y: 2, z: 0 }, time: 1 });
});

test("a glint falls every few seconds, briefly, off the beat, and at the same moment for everybody", () => {
  const [least, most] = glint.every, seeds = some.map(({ id, pos }) => postSeed(id, pos));
  assert.equal(new Set(seeds).size, some.length);
  for (const seed of seeds) {
    const starts = [];
    let lit = 0, before = 0;
    for (let i = 0; i < 60000; i++) {
      const level = glintLevel(seed, i / 100);
      assert.ok(level >= 0 && level <= 1);
      if (level > 0 && !before) starts.push(i / 100);
      if (level > 0) lit++;
      before = level;
    }
    const gaps = starts.slice(1).map((at, i) => at - starts[i]);
    assert.ok(Math.min(...gaps) >= least - 0.02 && Math.max(...gaps) <= most + 0.02, `${Math.min(...gaps)} .. ${Math.max(...gaps)}`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) > 1.5);
    assert.ok(lit / 100 / starts.length <= glint.lasts + 0.01);
  }
});

test("the glint is drawn near by only", () => {
  const { posts, run, stars } = make();
  let seen = 0;
  run(20, () => { seen += stars().visible; });
  assert.ok(seen > 10);
  seen = 0;
  for (let t = 0; t < 20; t += 0.05) { posts.update(0.05, { eye: { x: 500, y: 0, z: 0 }, time: 100 + t }); seen += stars().visible; }
  assert.equal(seen, 0);
});

test("a picture comes up, stands and is gone after its time; with nothing to show there is a moment of static", () => {
  const { posts, run, pictures, stand } = make();
  run(0.2);
  const made = posts.root.children.length;
  assert.ok(pictures().every((picture) => !picture.visible));
  posts.show("echo-1", ELITE);
  run(1);
  assert.deepEqual(pictures().map((picture) => picture.visible), [true, false, false]);
  const { look } = pictures()[0].children[0].userData;
  assert.ok(look.grow === 1 && look.colour.getHex() === 0xff4fd0);
  posts.show("echo-2", CORE);
  run(showSeconds - 1.5);
  assert.ok(pictures()[0].visible && !pictures()[1].visible, "drawn where somebody is");
  assert.equal(pictures()[1].children[0].userData.look.colour.getHex(), 0x35e0ff);
  run(0.6);
  assert.ok(!pictures()[0].visible);
  stand(2);
  posts.show("echo-3", null);
  run(0.5);
  assert.ok(pictures()[2].visible && pictures()[2].children[0].userData.look.tear > 0.5);
  assert.equal(pictures()[2].children[1].geometry.drawRange.count, 0, "it shows no place");
  run(1.5);
  assert.ok(!pictures()[2].visible);
  assert.equal(posts.root.children.length, made, "nothing is made while a match runs");
});

test("the picture says exactly where: north up, the readout's own digits, in broken lines for a core that is out", () => {
  assert.equal(placeText(ELITE.pos), "X 52.5  Y 0.5  Z -12.0");
  const [x0, y0] = onPicture(0, 0, 0), [x1, y1] = onPicture(50, 0, -50);
  assert.ok(x1 > x0 && y1 > y0);
  const { posts, pictures } = make(), most = 300 * 6;
  const drawn = [ELITE, CORE, { ...ELITE, pos: CORE.pos }, { ...CORE, pos: { x: -108.8, y: -3.4, z: -128.8 } }].map((target) => {
    posts.show("echo-1", target);
    const { drawRange } = pictures()[0].children[1].geometry;
    assert.ok(drawRange.count > 300 && drawRange.count < most, `${drawRange.count}`);
    return drawRange.count / 6;
  });
  assert.ok(drawn[1] > drawn[2] + 8, "the same place, in dashes");
});

test("the lens is lit while the post is awake, in the colour of what woke it, bone for a free chance", () => {
  const { posts, run, stars, stand } = make(), lens = () => posts.root.children.filter((child) => child.material?.type === "MeshBasicMaterial");
  run(0.2);
  assert.ok(lens().every((mesh) => !mesh.visible));
  stand(1);
  posts.wake("echo-2", 0x35e0ff);
  run(0.1);
  assert.ok(stars().visible, "a flash");
  assert.deepEqual(lens().map((mesh) => mesh.visible), [false, true, false]);
  assert.equal(lens()[1].material.color.getHex(), 0x35e0ff);
  run(showSeconds);
  assert.ok(lens().every((mesh) => !mesh.visible), "and dark again after it");
  posts.wake("echo-2");
  run(0.1);
  assert.equal(lens()[1].material.color.getHex(), 0xfff1c2);
});

test("reset clears the match, dispose the rest", () => {
  const { parent, posts, run } = make();
  posts.reset();
  assert.equal(posts.root.children.length, 0);
  assert.equal(posts.marks.size, 0);
  run(0.1);
  posts.begin([], {});
  posts.begin(some, {});
  assert.equal(posts.marks.size, 3);
  posts.dispose();
  assert.equal(parent.children.length, 0);
});
