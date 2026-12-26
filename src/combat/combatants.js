// Unregistered enemies also drive the model showcase and the survival scenarios.
export function combatantId(match, body) {
  if (!body || !match) return null;
  if (body.hunt?.match === match) return body.hunt.id;
  if (body === match.player) return "player";
  return match.roster.list.find(entry => entry.body === body)?.id ?? null;
}

export function canHit(match, sourceId, victimId) {
  if (!match) return true;
  const { rules, roster } = match;
  // `truce`: 3v3 对抗 between rounds (src/match/skirmish-rules.js); a bounty match has none.
  if (rules.state.over || rules.truce || rules.state.time < rules.config.protectSeconds ||
      !roster.hostile(sourceId, victimId) || !rules.isUp(sourceId)) return false;
  if (rules.shielded?.(victimId)) return false; // 3v3 对抗: just put back at an end of the arena
  const status = rules.statusOf(victimId);
  return status === "up" || status === "downed" && rules.graceLeft(victimId) <= 0;
}

export function currentTarget(enemy, player) {
  if (!enemy.hunt) return player;
  const { match, target, id } = enemy.hunt;
  if (!target || target.alive === false) return null;
  return canHit(match, id, combatantId(match, target)) ? target : null;
}
