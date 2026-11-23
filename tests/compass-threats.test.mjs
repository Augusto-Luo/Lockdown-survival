import test from "node:test";
import assert from "node:assert/strict";
import {
  compassThreatSectors,
  relativeBearing,
  wrapDegrees,
  COMPASS_THREAT_TUNING,
} from "../src/ui/compass-threats.js";

const player = (yaw = 0) => ({ pos: { x: 0, y: 0, z: 0 }, yaw, alive: true });
const enemy = (x, z, y = 0, alive = true) => ({ pos: { x, y, z }, alive });
const atBearing = (degrees, distance = 10) =>
  enemy(
    Math.sin((degrees * Math.PI) / 180) * distance,
    -Math.cos((degrees * Math.PI) / 180) * distance,
  );

test("north-facing bearings distinguish front, right, left, and rear", () => {
  assert.equal(relativeBearing(player().pos, enemy(0, -10).pos), 0);
  assert.equal(relativeBearing(player().pos, enemy(10, 0).pos), 90);
  assert.equal(relativeBearing(player().pos, enemy(-10, 0).pos), -90);
  assert.equal(Math.abs(relativeBearing(player().pos, enemy(0, 10).pos)), 180);
  assert.equal(
    compassThreatSectors(player(), [enemy(0, -10)])[0].offsetDegrees,
    0,
  );
  assert.equal(compassThreatSectors(player(), [enemy(10, 0)])[0].edge, "right");
  assert.equal(compassThreatSectors(player(), [enemy(-10, 0)])[0].edge, "left");
  assert.deepEqual(
    compassThreatSectors(player(), [enemy(0, 10)]).map((m) => m.edge),
    ["left", "right"],
  );
});

test("turning east keeps north on the left and east straight ahead", () => {
  const east = player(-Math.PI / 2);
  assert.equal(relativeBearing(east.pos, enemy(10, 0).pos, east.yaw), 0);
  assert.equal(relativeBearing(east.pos, enemy(0, -10).pos, east.yaw), -90);
  assert.equal(compassThreatSectors(east, [enemy(10, 0)])[0].offsetDegrees, 0);
  assert.equal(compassThreatSectors(east, [enemy(0, -10)])[0].edge, "left");
});

test("crossing north wraps locally and merges nearby bearings into one rough sector", () => {
  assert.equal(wrapDegrees(359), -1);
  assert.equal(wrapDegrees(-361), -1);
  const sectors = compassThreatSectors(player((-359 * Math.PI) / 180), [
    atBearing(359),
    atBearing(1),
  ]);
  assert.equal(sectors.length, 1);
  assert.equal(sectors[0].edge, "");
  assert.equal(sectors[0].offsetDegrees, 1);
});

test("quantization is eighteen degrees and does not expose range or enemy identity", () => {
  const [marker] = compassThreatSectors(player(), [atBearing(11)]);
  assert.equal(marker.offsetDegrees, 18);
  assert.deepEqual(Object.keys(marker).sort(), [
    "edge",
    "elevation",
    "key",
    "offsetDegrees",
  ]);
  assert.deepEqual(
    compassThreatSectors(player(), [atBearing(11, 8)]),
    compassThreatSectors(player(), [atBearing(11, 20)]),
  );
});

test("only living enemies inside the three-dimensional radius contribute", () => {
  assert.equal(COMPASS_THREAT_TUNING.radius, 28);
  assert.equal(
    compassThreatSectors(player(), [
      enemy(0, -29),
      enemy(0, -10, 0, false),
      enemy(0, -10, 28),
      enemy(NaN, -10),
    ]).length,
    0,
  );
  assert.equal(compassThreatSectors(player(), [enemy(0, -28)]).length, 1);
  assert.equal(
    compassThreatSectors({ ...player(), alive: false }, [enemy(0, -10)]).length,
    0,
  );
  assert.equal(compassThreatSectors(player(), [enemy(0, 0, 5)]).length, 0);
});

test("same-sector mixed heights remove the vertical cue, and edge groups stay sparse", () => {
  assert.equal(
    compassThreatSectors(player(), [enemy(0, -10, 4)])[0].elevation,
    1,
  );
  assert.equal(
    compassThreatSectors(player(), [enemy(0, -10, -4)])[0].elevation,
    -1,
  );
  assert.equal(
    compassThreatSectors(player(), [enemy(0, -10, 4), enemy(0, -10, -4)])[0]
      .elevation,
    0,
  );
  const allDirections = Array.from({ length: 100 }, (_, index) =>
    atBearing(index * 3.6),
  );
  const markers = compassThreatSectors(player(), allDirections);
  assert.ok(markers.length <= 9);
  assert.equal(markers.filter((m) => m.edge === "left").length, 1);
  assert.equal(markers.filter((m) => m.edge === "right").length, 1);
  assert.equal(new Set(markers.map((m) => m.key)).size, markers.length);
});
