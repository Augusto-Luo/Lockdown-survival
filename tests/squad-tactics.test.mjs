import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../src/vendor/three-r180.js";
import { createSquadTactics } from "../src/enemies/squad-tactics.js";

function enemy(id, role, x, z, slot = 0) {
  return {
    id,
    alive: true,
    passive: false,
    pos: new Vector3(x, 0, z),
    lastKnown: new Vector3(),
    sightRange: 32,
    mode: "patrol",
    los: false,
    squadId: "boss-1",
    squadRole: role,
    squadSlot: slot,
    orders: [],
    issueMoveOrder(goal, target) {
      this.orders.push({ goal: goal.clone(), target: target.clone() });
    },
  };
}

function setup() {
  const leader = enemy("leader", "leader", 0, -8);
  const left = enemy("left", "guard", -2, -8, -1);
  const right = enemy("right", "guard", 2, -8, 1);
  const context = {
    player: { pos: new Vector3(), alive: true },
    physics: {
      groundHeight: () => 0,
      nav: {
        nearestPoint: (point) => point.clone(),
        isWalkable: () => true,
        canReach: () => true,
      },
    },
  };
  const list = [leader, left, right];
  const tactics = createSquadTactics(context, list, () => 0.5);
  return { context, list, leader, left, right, tactics };
}

test("Boss leader shares contact and guards path to opposite flanks", () => {
  const { context, leader, left, right, tactics } = setup();
  leader.mode = "engage";
  leader.los = true;
  tactics.update(0.2);
  assert.equal(tactics.states.get("boss-1").phase, "pincer");
  assert.equal(leader.squadOrder, "suppress");
  assert.equal(left.squadOrder, "flank");
  assert.equal(right.squadOrder, "flank");
  assert.equal(left.mode, "engage");
  assert.equal(right.mode, "engage");
  assert.equal(left.orders.length, 1);
  assert.equal(right.orders.length, 1);
  assert.ok(left.orders[0].goal.x < -4);
  assert.ok(right.orders[0].goal.x > 4);
  assert.ok(left.orders[0].target.distanceTo(context.player.pos) < 0.001);
  tactics.update(0.2);
  assert.equal(left.orders.length, 1, "unchanged orders do not trigger replanning");
  assert.equal(right.orders.length, 1);
});

test("squad contact never recruits a guard outside its own sight range", () => {
  const { leader, right, tactics } = setup();
  right.pos.z = -40;
  right.sightRange = 20;
  leader.mode = "engage";
  leader.los = true;
  tactics.update(0.2);
  assert.equal(right.mode, "patrol");
  assert.equal(right.squadOrder, null);
  assert.equal(right.orders.length, 0);
});

test("leader death ends pincer orders and pooled state can be cleared", () => {
  const { list, leader, left, right, tactics } = setup();
  leader.mode = "engage";
  leader.los = true;
  tactics.update(0.2);
  leader.alive = false;
  leader.los = false;
  tactics.update(3);
  assert.equal(tactics.states.get("boss-1").phase, "assault");
  assert.equal(left.squadOrder, "assault");
  assert.equal(right.squadOrder, "assault");
  tactics.clear();
  assert.equal(tactics.states.size, 0);
  assert.ok(list.every((member) => member.squadOrder === null && member.squadGoal === null));
});
