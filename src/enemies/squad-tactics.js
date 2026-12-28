import { Vector3 } from "../vendor/three-r180.js";
import { atLadder, groundPoint } from "./tactical-navigation.js";

const candidate = new Vector3();

function clearOrder(enemy) {
  enemy.squadOrder = null;
  enemy.squadGoal = null;
  enemy.squadTarget = null;
}

function fieldTeam(enemy, groups) {
  const current = groups.get(enemy.fieldTeam);
  if (current && current.length < 3 && current[0].pos.distanceToSquared(enemy.pos) <= 36 ** 2)
    return enemy.fieldTeam;
  let nearest = 32 ** 2;
  let team = null;
  for (const [id, members] of groups) {
    if (!members[0].fieldTeam || members.length >= 3) continue;
    const d = members[0].pos.distanceToSquared(enemy.pos);
    if (d < nearest) { nearest = d; team = id; }
  }
  return enemy.fieldTeam = team || `field-${enemy.id}`;
}

function flankPoint(context, enemy, anchor, target, slot, members, guard) {
  const dx = target.x - anchor.pos.x, dz = target.z - anchor.pos.z;
  const length = Math.hypot(dx, dz) || 1;
  // Keep the guards within one bound of their commander, including the rear
  // guard. Regular movers take a longer approach when the player is exposed.
  const side = slot < 0 ? -1 : 1;
  const advance = guard ? slot === 2 ? -3 : Math.min(4, length * 0.35)
    : Math.min(length * 0.65, enemy.archetype === "scav" ? 13 : 9);
  for (const width of [6.5, 4, 8.5]) {
    const lateral = width * side * (slot === 2 ? 0.55 : 1);
    candidate.set(anchor.pos.x + (dx * advance + dz * lateral) / length, anchor.pos.y,
      anchor.pos.z + (dz * advance - dx * lateral) / length);
    const point = groundPoint(context.physics, enemy.pos, candidate, 1.5);
    if (point && !atLadder(point, context.level?.ladders) && members.every(other =>
        other === enemy || (other.pos.distanceToSquared(point) > 2.25 &&
          (!other.squadGoal || other.squadGoal.distanceToSquared(point) > 2.25)))) return point;
  }
  return null;
}

function assign(enemy, order, goal, target) {
  const changed = order !== enemy.squadOrder || goal &&
    (!enemy.squadGoal || enemy.squadGoal.distanceToSquared(goal) > 4);
  enemy.squadOrder = order;
  enemy.squadGoal = goal;
  if (changed && goal) enemy.issueMoveOrder?.(goal, target);
  if (changed && !goal && enemy.es === "move" && !enemy.reloadLeft) enemy.hasGoal = false;
}

function ready(enemy, time) {
  return enemy.los && !(enemy.laneBlockedUntil > time) && !enemy.reloadLeft && (enemy.suppression || 0) < 0.75 &&
    !["toCover", "hidden", "wind", "lunge", "recover"].includes(enemy.es) &&
    enemy.pos.distanceToSquared(enemy.lastKnown) < (enemy.fireRange || 38) ** 2;
}

export function createSquadTactics(context, enemies, rng = Math.random) {
  const states = new Map();
  let time = 0, scanClock = 0;

  function update(dt) {
    time += dt;
    scanClock -= dt;
    if (scanClock > 0) return;
    scanClock = 0.2;
    const groups = new Map();
    for (const unit of enemies) {
      if (unit.hunter || unit.hunt && !unit.squadId || !unit.alive || unit.passive || unit.hang || !unit.squadId && !unit.archetype) continue;
      const id = unit.squadId || fieldTeam(unit, groups);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(unit);
    }
    for (const id of states.keys()) if (!groups.has(id)) states.delete(id);

    for (const [id, members] of groups) {
      let state = states.get(id);
      if (!state) {
        state = { id, phase: "patrol", nextPlan: 0, plans: 0, support: null };
        states.set(id, state);
      }
      const leader = members.find(unit => unit.squadRole === "leader");
      const guards = members.some(unit => unit.squadRole === "guard");
      let observer = null;
      for (const unit of members) {
        if (unit.mode === "engage" && unit.los && (!observer || unit.evidenceAt > observer.evidenceAt)) observer = unit;
      }
      if (!observer) {
        state.target = null;
        state.phase = members.some(unit => unit.mode !== "patrol") ? "search" : "patrol";
        const independent = guards && !leader && members.some(unit => unit.mode === "engage");
        if (independent) state.phase = "assault";
        state.support = null;
        for (const unit of members) {
          unit.squadTarget = null;
          assign(unit, independent ? "assault" : null, null);
        }
        continue;
      }
      // All orders in a bound use one observed opponent.
      const target = observer.lastKnown;
      state.target = observer.hunt?.target || null;
      const active = members.filter(unit => unit.pos.distanceToSquared(target) < (unit.sightRange || 26) ** 2 &&
        (unit === observer || unit.pos.distanceToSquared(observer.pos) < 32 ** 2));
      for (const unit of members) if (!active.includes(unit)) clearOrder(unit);
      for (const unit of active) {
        unit.squadTarget = state.target;
        if (unit.hunt && unit.hunt.target !== state.target) continue;
        if (unit.los || unit === observer || unit.evidenceAt > observer.evidenceAt) continue;
        unit.lastKnown.copy(target);
        if (unit.lastEye && observer.lastEye) unit.lastEye.copy(observer.lastEye);
        unit.evidenceAt = observer.evidenceAt;
        unit.listening = false;
        if (unit.mode !== "engage") {
          unit.mode = "engage";
          unit.noSeeT = unit.rangeLostT = 0;
        }
      }
      let support = null;
      let phase;
      const available = active.filter(unit => ready(unit, time));
      if (leader && active.includes(leader)) {
        const withdrawing = leader.hp < leader.maxHp * 0.35;
        phase = withdrawing ? "withdraw" : "pincer";
        support = !withdrawing && ready(leader, time) ? leader :
          available.find(unit => unit !== leader) || leader;
      } else if (guards) phase = "assault";
      else {
        support = available.find(unit => unit === state.support) ||
          available.find(unit => unit.archetype === "raider") || available[0];
        if (support && active.length > 1) {
          const covering = support.es === "tele" || support.es === "burst" || time - support.lastFiredAt <= 1;
          phase = covering ? "bound" : "prepare";
        } else phase = "contact";
      }
      if (state.phase === phase && state.support === support && time < state.nextPlan) continue;
      state.phase = phase;
      state.support = support;
      state.plans++;
      state.nextPlan = time + 2.2 + rng() * 0.6;
      let slot = -1;
      for (const unit of active) {
        if (phase === "withdraw" && unit === leader) {
          assign(unit, "withdraw", null, target);
        } else if (unit === support && phase !== "contact") {
          assign(unit, "suppress", null, target);
        } else if (phase === "prepare") {
          assign(unit, "hold", null, target);
        } else if (phase === "pincer" || phase === "withdraw" || phase === "bound") {
          const goal = flankPoint(context, unit, leader || support, target, unit.squadSlot || slot, active, !!leader);
          assign(unit, goal ? "flank" : "hold", goal, target);
          slot = -slot;
        } else assign(unit, phase === "assault" ? "assault" : null, null, target);
      }
    }
  }

  function casualty(dead) {
    if (dead.hunter) return;
    for (const unit of enemies) {
      if (unit.hunter || unit.hunt && !unit.squadId || unit === dead || !unit.alive || unit.passive || unit.type !== "hound" ||
          unit.pos.distanceToSquared(dead.pos) > (unit.rallyRadius || 12) ** 2) continue;
      unit.casualtyUntil = time + 2.4;
      if (unit.mode === "patrol" || unit.mode === "investigate") {
        const clue = Number.isFinite(dead.evidenceAt) ? dead.lastKnown : dead.pos;
        unit.lastKnown.copy(clue);
        unit.lastEye.copy(clue).y += 1.25;
        unit.evidenceAt = time;
        unit.mode = "investigate";
        unit.modeT = unit.searchTime || 5;
        unit.listening = false;
      }
      const state = states.get(unit.squadId || unit.fieldTeam);
      if (state) state.nextPlan = 0;
    }
  }

  return { states, update, casualty, clear() {
    states.clear();
    for (const unit of enemies) clearOrder(unit);
  } };
}
