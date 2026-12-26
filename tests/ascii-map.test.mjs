import test from "node:test";
import assert from "node:assert/strict";
import { BURST, CAROUSEL, INK, REVEAL, createReveal } from "../src/ui/ascii-map.js";

// A picture to reveal: every cell filled, so a blank cell can only come from the timing.
function picture(cols, rows) {
  const final = new Uint16Array(cols * rows), coarse = new Uint16Array(cols * rows);
  for (let k = 0; k < final.length; k++) {
    final[k] = (INK.paper << 7) | (1 + (k % 90));
    coarse[k] = (INK.lime << 7) | 3;
  }
  return { cols, rows, final, coarse };
}
function frame(model, e) {
  const out = new Uint16Array(model.cols * model.rows);
  for (let j = 0; j < model.rows; j++) for (let i = 0; i < model.cols; i++) out[j * model.cols + i] = model.at(i, j, e);
  return out;
}
const differing = (a, b) => a.reduce((n, value, k) => n + (value !== b[k] ? 1 : 0), 0);

test("the reveal starts empty and ends on the settled picture", () => {
  const source = picture(120, 44), model = createReveal({ ...source, seed: 7 });
  assert.equal(differing(frame(model, 0), new Uint16Array(120 * 44)), 0, "nothing is printed at the start");
  assert.equal(differing(frame(model, REVEAL.end), source.final), 0);
  assert.equal(differing(frame(model, 60), source.final), 0);
});

test("a frame is a function of the time alone", () => {
  const source = picture(96, 40);
  const a = createReveal({ ...source, seed: 3 }), b = createReveal({ ...source, seed: 3 });
  for (const e of [0.2, 0.61, 1.07, 1.9, 2.7]) assert.equal(differing(frame(a, e), frame(b, e)), 0, `at ${e} s`);
  assert.ok(differing(frame(a, 0.8), frame(createReveal({ ...source, seed: 4 }), 0.8)) > 0, "another seed, another static");
});

test("the map prints from the top, and is all there before the title prints over it", () => {
  const source = picture(120, 44), model = createReveal({ ...source, seed: 7 });
  const early = frame(model, 0.5);
  const filled = (from, to) => {
    let n = 0;
    for (let j = from; j < to; j++) for (let i = 0; i < 30; i++) n += early[j * 120 + i] ? 1 : 0;
    return n;
  };
  assert.ok(filled(0, 6) > 0, "the first slab has started");
  assert.equal(filled(38, 44), 0, "its last rows have not");
  // by the time the title is released only the wrong block (and nothing else) is still off
  const late = frame(model, REVEAL.ui + 0.25), { wrong } = model;
  let offOutside = 0;
  for (let j = 0; j < 44; j++)
    for (let i = 0; i < 120; i++) {
      const inside = i >= wrong.x && i < wrong.x + wrong.w && j >= wrong.y && j < wrong.y + wrong.h;
      if (!inside && late[j * 120 + i] !== source.final[j * 120 + i]) offOutside++;
    }
  assert.equal(offOutside, 0);
  assert.ok(differing(late, source.final) > 0, "the wrong block is corrected last");
  assert.ok(REVEAL.fix + REVEAL.fixSweep < REVEAL.end);
});

test("a burst at rest touches only its rectangles and leaves the picture as it was", () => {
  const source = picture(120, 44), model = createReveal({ ...source, seed: 7 });
  for (const n of [0, 1, 5]) {
    const event = model.burst(n);
    const inside = (i, j) => event.rects.some((r) => i >= r.x && i < r.x + r.w && j >= r.y && j < r.y + r.h);
    let touched = 0;
    for (const b of [0.02, 0.08, 0.16, 0.24, 0.33])
      for (let j = 0; j < 44; j++)
        for (let i = 0; i < 120; i++) {
          if (event.at(i, j, b) === source.final[j * 120 + i]) continue;
          assert.ok(inside(i, j), `burst ${n} changed a cell outside its rectangles at ${b} s`);
          touched++;
        }
    assert.ok(touched > 0, `burst ${n} shows`);
    for (let j = 0; j < 44; j++) for (let i = 0; i < 120; i++) assert.equal(event.at(i, j, BURST.end), source.final[j * 120 + i]);
  }
});

test("a plate prints over the one that is there: the old picture until the head, the new one at the end", () => {
  const cols = 120, rows = 44, next = picture(cols, rows);
  const before = new Uint16Array(cols * rows).fill((INK.violet << 7) | 40);
  const model = createReveal({ ...next, before, seed: 11 });
  assert.equal(differing(frame(model, 0), before), 0, "nothing has changed at the start");
  const early = frame(model, 0.5);
  let kept = 0;
  for (let j = 38; j < rows; j++) for (let i = 0; i < 30; i++) kept += early[j * cols + i] === before[j * cols + i] ? 1 : 0;
  assert.equal(kept, 6 * 30, "the last rows of the first slab still show the old plate");
  assert.ok(differing(early, before) > 0, "the top of it does not");
  assert.equal(differing(frame(model, REVEAL.end), next.final), 0);
  // and with nothing there before, a cell the head has not reached is empty, as on the way in
  assert.equal(frame(createReveal({ ...next, seed: 11 }), 0.5)[(rows - 1) * cols], 0);
});

test("a plate's turn is seven seconds, with room in it for the print and the burst", () => {
  assert.equal(CAROUSEL.every, 7);
  assert.ok(CAROUSEL.print > 1 && CAROUSEL.print < REVEAL.end, "printing over is quicker than the entrance's reveal");
  assert.ok(BURST.at > CAROUSEL.print + 1, "the burst comes on a settled picture");
  assert.ok(BURST.at + BURST.end < CAROUSEL.every - 1, "and is over well before the next plate");
});

test("a reveal shows its picture as it changes under it: a film goes on playing", () => {
  const cols = 120, rows = 44, next = picture(cols, rows);
  const model = createReveal({ ...next, seed: 5 });
  const cell = 20 * cols + 60, was = next.final[cell], now = (INK.acid << 7) | 33;
  assert.notEqual(was, now);
  assert.equal(model.at(60, 20, REVEAL.end), was);
  next.final[cell] = now; // the frame after
  assert.equal(model.at(60, 20, REVEAL.end), now);
  assert.equal(model.burst(0).at(60, 20, 1), now);
});
