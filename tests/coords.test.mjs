import test from "node:test";
import assert from "node:assert/strict";
import { coordsText, headingOf, mountCoords } from "../src/ui/coords.js";

test("the heading reads as the compass strip does: north is -Z, clockwise, yaw grows to the left", () => {
  assert.deepEqual(headingOf(0), { degrees: 0, point: "N" });
  assert.deepEqual(headingOf(-Math.PI / 2), { degrees: 90, point: "E" });
  assert.deepEqual(headingOf(Math.PI / 2), { degrees: 270, point: "W" });
  assert.deepEqual(headingOf(Math.PI), { degrees: 180, point: "S" });
  assert.deepEqual(headingOf(-Math.PI / 4 - 4 * Math.PI), { degrees: 45, point: "NE" });
  assert.deepEqual(headingOf(0.004), { degrees: 0, point: "N" }, "359.8 rounds to 0, not 360");
});

test("one line: X, Y, Z to a decimetre and the heading", () => {
  assert.equal(coordsText({ x: -123.44, y: 0.01, z: 56.78 }, Math.PI), "X -123.4  Y 0.0  Z 56.8  ·  180° S");
  assert.equal(coordsText({ x: -0.02, y: -4.5, z: 0 }, 0), "X 0.0  Y -4.5  Z 0.0  ·  000° N", "no minus zero");
});

test("without a page there is nothing to mount", () => {
  assert.equal(mountCoords({ player: { pos: { x: 0, y: 0, z: 0 }, yaw: 0 } }), null);
});
