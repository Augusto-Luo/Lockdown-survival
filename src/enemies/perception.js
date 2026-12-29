// Observations belong to an individual enemy. Positions from the player and event
// bus are mutable, so only copy them on a confirmed sight sample or sound delivery.
import { Vector3 } from "../vendor/three-r180.js";
import { hearingLeft } from "../combat/blast.js";
import { BOUNTY } from "../match/bounty-config.js";

export function resetPerception(enemy) {
  enemy.lastEye ??= new Vector3();
  enemy.campAnchor ??= new Vector3();
  enemy.lastEye.copy(enemy.lastKnown).y += 1.25;
  enemy.evidenceAt = enemy.lastSightAt = -Infinity;
  enemy.pressureUntil = enemy.campSince = -Infinity;
  enemy.pendingSound = null;
  enemy.listening = false;
  enemy.suppression = 0;
}

export function observePlayer(enemy, player, weapon, now) {
  if (now - enemy.lastSightAt > 0.45 || enemy.campAnchor.distanceToSquared(player.pos) > 2.25) {
    enemy.campSince = now;
    enemy.campAnchor.copy(player.pos);
  }
  enemy.lastSightAt = enemy.evidenceAt = now;
  enemy.lastKnown.copy(player.pos);
  enemy.lastEye.copy(player.eye || player.pos);
  enemy.listening = false;
  enemy.pendingSound = null;
  if (now - enemy.campSince >= 3.5 || weapon?.state === "reloading" ||
      weapon?.state === "using" || player.health <= player.maxHealth * 0.3) {
    enemy.pressureUntil = now + 1.6;
  }
}

export function queueSound(enemy, origin, radius, now, rng) {
  const distance = enemy.pos.distanceTo(origin);
  const hears = hearingLeft(enemy.shaken || 0, BOUNTY.throwables.daze); // its ears ring after a grenade
  if (distance > Math.min(radius, enemy.hearRadius || radius) * hears || enemy.los) return;
  // Preserve the first delivery time under automatic fire. A fresh sighting
  // always wins over a sound that was still travelling through this queue.
  if (enemy.pendingSound) return;
  const due = now + 0.18 + 0.25 * distance / radius + rng() * 0.12;
  const error = 0.35 + distance * 0.045;
  enemy.pendingSound = {
    due, at: now, point: new Vector3(origin.x + (rng() - 0.5) * error * 2,
      origin.y, origin.z + (rng() - 0.5) * error * 2),
  };
  if (enemy.mode === "patrol") {
    enemy.listening = true;
    enemy.mode = "investigate";
  }
}

export function deliverSound(enemy, now) {
  const sound = enemy.pendingSound;
  if (!sound || sound.due > now) return false;
  enemy.pendingSound = null;
  enemy.listening = false;
  if (sound.at < enemy.evidenceAt || enemy.los) return false;
  enemy.lastKnown.copy(sound.point);
  enemy.lastEye.copy(sound.point).y += 1.25;
  enemy.evidenceAt = sound.at;
  return true;
}
