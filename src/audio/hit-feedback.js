// Personal feedback is kept separate from world debris. A pellet striking a
// wall, or a nearby rival shooting, must never consume the shooter's hit cue.
export function bindHitFeedback(on, play, clock) {
  let lastHit = -1, lastFrag = -1, lastBlock = -1, lastOtherBlock = -1;
  on("impact", ({ enemy, material, part, from }) => {
    if (!enemy || from !== "player" || material === "shield") return;
    const now = clock();
    if (now - lastHit < 0.022) return; // one close hit sound per shotgun discharge
    lastHit = now;
    const sound = part === "weak" ? "impact_head" : material === "armor" ? "impact_armor" : "impact_flesh";
    play(sound, { delay: 0.027, jitter: 0.035 });
  });

  on("player:hitEnemy", ({ source, material, remote }) => {
    // Local shield impacts already have a dedicated cue. A blast can be
    // confirmed by multiple peers, so coalesce their reports over a short window.
    if (source !== "frag" || (material === "shield" && !remote)) return;
    const now = clock();
    if (now - lastFrag < 0.12) return;
    lastFrag = now;
    play("impact_" + material, { delay: 0.075, gain: 1.25, jitter: 0.02 });
  });

  on("enemy:shield", ({ point, pos, raised, broke, byPlayer }) => {
    const at = point || pos;
    if (raised) return; // Deployment is a positional enemy action, not a hit.
    // A shield breaking on the last pellet must cut through the impact cooldown.
    const now = clock();
    if (!broke && now - (byPlayer ? lastBlock : lastOtherBlock) < 0.022) return;
    if (byPlayer) lastBlock = now;
    else lastOtherBlock = now;
    play(broke ? "shield_break" : "impact_shield", {
      pos: byPlayer ? undefined : at, gain: byPlayer && !broke ? 1.15 : 1,
      delay: byPlayer ? 0.027 : 0, jitter: 0.027,
    });
  });

  // The rules confirm the result. A predicted hit may be blocked, or down
  // the victim rather than kill them, especially on another player's page.
  on("player:takedown", ({ kind, headshot }) => {
    const sound = kind === "down" ? "confirm_down" : headshot ? "confirm_headshot" : "confirm_kill";
    play(sound, { delay: 0.055, jitter: 0 });
  });
}
