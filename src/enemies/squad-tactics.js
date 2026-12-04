import { Vector3 } from "../vendor/three-r180.js";

export function createSquadTactics(context, enemies, rng = Math.random) {
  const states = new Map();
  const candidate = new Vector3();
  let time = 0;
  let scanClock = 0;

  function validFlankPoint(enemy, point, members) {
    const nav = context.physics?.nav;
    if (!Number.isFinite(point.y)) return false;
    if (nav?.isWalkable && !nav.isWalkable(point.x, point.z, point.y)) return false;
    if (nav?.canReach && !nav.canReach(enemy.pos, point)) return false;
    return members.every((other) =>
      other === enemy || !other.alive || other.pos.distanceToSquared(point) > 9);
  }

  function flankPoint(enemy, leader, target, members) {
    const nav = context.physics?.nav;
    const side = enemy.squadSlot || 1;
    const base = Math.atan2(leader.pos.z - target.z, leader.pos.x - target.x);
    for (const radius of [7, 10, 5]) {
      for (const spread of [Math.PI / 2, Math.PI * 0.34]) {
        const angle = base + side * spread;
        candidate.set(
          target.x + Math.cos(angle) * radius,
          target.y,
          target.z + Math.sin(angle) * radius,
        );
        const floor = context.physics?.groundHeight?.(candidate.x, candidate.z, target.y + 1);
        candidate.y = Number.isFinite(floor) ? floor : target.y;
        const nearest = nav?.nearestPoint?.(candidate, 2.5);
        const point = nearest || candidate;
        if (validFlankPoint(enemy, point, members)) return point.clone();
      }
    }
    return null;
  }

  function update(dt) {
    time += dt;
    scanClock -= dt;
    if (scanClock > 0) return;
    scanClock = 0.2;
    const groups = new Map();
    for (const enemy of enemies) {
      if (!enemy.alive || !enemy.squadId) continue;
      if (!groups.has(enemy.squadId)) groups.set(enemy.squadId, []);
      groups.get(enemy.squadId).push(enemy);
    }
    for (const id of states.keys()) if (!groups.has(id)) states.delete(id);
    for (const [id, members] of groups) {
      let state = states.get(id);
      if (!state) {
        state = { id, phase: "patrol", nextPlan: 0, plans: 0 };
        states.set(id, state);
      }
      const contact = members.find((enemy) => enemy.mode === "engage" && enemy.los) ||
        members.find((enemy) => enemy.mode !== "patrol");
      if (!contact) {
        state.phase = "patrol";
        for (const enemy of members) enemy.squadOrder = null;
        continue;
      }
      const target = contact.los && context.player?.alive !== false
        ? context.player.pos
        : contact.lastKnown;
      if (!target) continue;
      for (const enemy of members) {
        const sight = enemy.sightRange || 26;
        if (enemy.passive || enemy.pos.distanceToSquared(target) >= sight * sight) continue;
        enemy.lastKnown.copy(target);
        if (enemy.mode !== "engage") {
          enemy.mode = "engage";
          enemy.noSeeT = 0;
          enemy.rangeLostT = 0;
        }
      }
      const leader = members.find((enemy) => enemy.alive && enemy.squadRole === "leader");
      const nextPhase = leader ? "pincer" : "assault";
      if (state.phase === nextPhase && time < state.nextPlan) continue;
      state.nextPlan = time + 2.6 + rng() * 0.8;
      state.phase = nextPhase;
      state.plans++;
      if (leader) leader.squadOrder = leader.mode === "engage" ? "suppress" : null;
      for (const enemy of members) {
        if (enemy.squadRole !== "guard") continue;
        if (enemy.passive || enemy.mode !== "engage") {
          enemy.squadOrder = null;
          continue;
        }
        if (!leader) {
          enemy.squadOrder = "assault";
          continue;
        }
        const goal = flankPoint(enemy, leader, target, members);
        if (!goal) {
          enemy.squadOrder = "suppress";
          continue;
        }
        enemy.squadOrder = "flank";
        const changed = !enemy.squadGoal || enemy.squadGoal.distanceToSquared(goal) > 4;
        if (!enemy.squadGoal) enemy.squadGoal = goal.clone();
        else enemy.squadGoal.copy(goal);
        if (changed) enemy.issueMoveOrder?.(goal, target);
      }
    }
  }

  return {
    states,
    update,
    clear() {
      states.clear();
      for (const enemy of enemies) {
        enemy.squadOrder = null;
        enemy.squadGoal = null;
      }
    },
  };
}
