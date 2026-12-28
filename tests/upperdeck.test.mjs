import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { Vector3 } from "../src/vendor/three-r180.js";
import { PLAYER_DIMENSIONS } from "../src/core/config.js";
import { CAMPUS_ARENA } from "../src/world/campus-level.js";
import { createCampusPhysics } from "../src/world/campus-physics.js";
import { decodeBallistic } from "../src/world/ballistic-data.js";

const asset = (name) => new URL(`../public/campus/${name}`, import.meta.url);
const map = JSON.parse(fs.readFileSync(asset("map.json")));
const ballistic = await decodeBallistic(fs.readFileSync(asset("ballistic.bin")));
const campus = createCampusPhysics(
  {},
  { ...map, bounds: CAMPUS_ARENA },
  ballistic,
);
const vector = (point) => new Vector3(...point);
const north = [-75.1, 9.6, -45.5];
const connection = [
  [-64.25, 7.36, -41.55],
  [-68.3, 7.36, -41.75],
  [-70.05, 7.36, -41.75],
  [-75.1, 9.6, -41.75],
  north,
];
const ring = [
  north,
  [-90.1, 9.6, -45.5],
  [-90.1, 9.6, -21.4],
  [-55.9, 9.6, -21.4],
  [-55.9, 9.6, -45.5],
  north,
];
const crosswalk = [
  [-90.1, 9.6, -33.5],
  [-55.9, 9.6, -33.5],
];

function walk(points) {
  const pos = vector(points[0]),
    velocity = new Vector3();
  let grounded = true;
  for (const target of points.slice(1)) {
    let frames = 0;
    while (
      Math.hypot(target[0] - pos.x, target[2] - pos.z) > 0.035 &&
      frames++ < 1500
    ) {
      const dx = target[0] - pos.x,
        dz = target[2] - pos.z;
      const length = Math.hypot(dx, dz),
        speed = Math.min(3.5, length * 60);
      velocity.set(
        (dx / length) * speed,
        velocity.y - 21 / 120,
        (dz / length) * speed,
      );
      const state = campus.moveCapsule(
        pos,
        velocity,
        1 / 60,
        PLAYER_DIMENSIONS.radius,
        PLAYER_DIMENSIONS.height,
        grounded,
      );
      grounded = state.onGround;
      if (!grounded) velocity.y -= 21 / 120;
      assert.equal(grounded, true, `lost support at ${pos.toArray()}`);
    }
    assert.ok(frames < 1500, `stuck before ${target}, at ${pos.toArray()}`);
    assert.ok(
      Math.abs(pos.y - target[1]) < 0.21,
      `wrong floor near ${target}: ${pos.y}`,
    );
  }
  return pos;
}

test("real V41 entrance reaches the R05 upper ring and returns down the short stair", () => {
  for (const route of [connection, [...connection].reverse()]) walk(route);
});

test("the standing player walks the entire upper ring and crosswalk in both directions", () => {
  for (const route of [
    ring,
    [...ring].reverse(),
    crosswalk,
    [...crosswalk].reverse(),
  ])
    walk(route);
});

test("ground enemies reach every upper corridor through supported stairs, without crossing holes or aliasing layers", () => {
  campus.build();
  const yard = vector([-88, 0.4, -14]);
  for (const point of [...ring.slice(0, -1), [-82, 9.6, -33.5]]) {
    const top = vector(point);
    assert.equal(
      campus.nav.canReach(yard, top),
      true,
      `disconnected upper point ${point}`,
    );
    for (const [from, to] of [
      [yard, top],
      [top, yard],
    ]) {
      const path = campus.nav.findPath(from, to);
      assert.ok(path?.length > 1, `missing layered path to ${to.toArray()}`);
      assert.ok(
        path.some((p) => p.y > 2 && p.y < 7),
        "route retains the intermediate stairs",
      );
      assert.ok(
        Math.abs(path.at(-1).y - to.y) < 0.2,
        "route ends on the requested floor",
      );
    }
  }
  assert.equal(
    campus.nav.clearLine(vector([-82, 9.6, -33.5]), vector([-82, 9.6, -45.5])),
    false,
    "open court cannot become a walk edge",
  );
  assert.equal(
    campus.nav.clearLine(vector([-82, 0.4, -33.5]), vector([-82, 9.6, -33.5])),
    false,
    "stacked floors cannot become a vertical edge",
  );
  assert.ok(
    campus.groundHeight(-82, -38, 10) < 9,
    "the open court has no synthetic upper support",
  );
});

test("the upper ring inner and outer guards stop the standing player", () => {
  // yard_works.py widened the ring to one side (north on this side, west on that): those rails stand further out
  for (const [start, direction, axis, limit, positive] of [
    [[-85, 9.6, -21.4], [0, 0, 1], "z", -20.8, true],
    [[-85, 9.6, -21.4], [0, 0, -1], "z", -23.1, false],
    [[-90.1, 9.6, -39], [-1, 0, 0], "x", -92.5, false],
    [[-90.1, 9.6, -39], [1, 0, 0], "x", -89.5, true],
  ]) {
    const pos = vector(start),
      velocity = new Vector3();
    let blocked = false;
    for (let i = 0; i < 120; i++) {
      velocity.set(direction[0] * 6.4, -21 / 120, direction[2] * 6.4);
      const state = campus.moveCapsule(
        pos,
        velocity,
        1 / 60,
        PLAYER_DIMENSIONS.radius,
        PLAYER_DIMENSIONS.height,
        true,
      );
      blocked ||= state.hitWall;
      assert.equal(
        state.onGround,
        true,
        `guard allowed a fall at ${pos.toArray()}`,
      );
    }
    assert.equal(blocked, true);
    assert.ok(
      positive ? pos[axis] < limit : pos[axis] > limit,
      `passed guard at ${pos.toArray()}`,
    );
    assert.ok(Math.abs(pos.y - 9.6) < 0.03);
  }
});

test("accepted GLB bullet geometry blocks the slab and visible rails while preserving openings above them", () => {
  // Bullets are baked from the full export; campus.glb is that same model after scripts/diet-map.mjs.
  const diet = JSON.parse(fs.readFileSync(asset("diet-report.json")));
  assert.equal(
    ballistic.sourceSHA256,
    diet.source.sha256,
    "ballistic data must match the accepted model",
  );
  assert.equal(
    diet.output.sha256,
    createHash("sha256")
      .update(fs.readFileSync(asset("campus.glb")))
      .digest("hex"),
    "campus.glb must be the accepted model, slimmed",
  );
  for (const [origin, direction] of [
    [
      [-85, 10.7, -21.4],
      [0, 0, 1],
    ],
    [
      [-85, 10.7, -22.3],
      [0, 0, -1],
    ],
    [
      [-91.7, 10.7, -39],
      [-1, 0, 0],
    ],
    [
      [-90.1, 10.7, -39],
      [1, 0, 0],
    ],
  ]) {
    const hit = campus.raycast(vector(origin), vector(direction), 2);
    assert.ok(
      hit && hit.dist > 0.8 && hit.dist < 1,
      `visible rail missed from ${origin}`,
    );
  }
  const slab = campus.raycast(vector([-82, 12, -33.5]), vector([0, -1, 0]), 3);
  assert.ok(slab && Math.abs(slab.point.y - 9.6) < 0.001);
  const underside = campus.raycast(
    vector([-82, 7, -33.5]),
    vector([0, 1, 0]),
    3,
  );
  assert.ok(underside && underside.point.y > 9 && underside.point.y < 9.6);
  assert.equal(
    campus.raycast(vector([-82, 11.25, -33.5]), vector([0, 0, 1]), 2),
    null,
    "movement guard proxies must not fill the gap above the real rail",
  );
});
