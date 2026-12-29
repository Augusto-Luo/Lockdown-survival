// What a hunt left early is worth to the next one: seconds on its opening clock. The room keeps the
// number for each player (src/net/room.js), for as long as the room is there and no longer.
import { BOUNTY } from "./bounty-config.js";

/**
 * The seconds a player has after a match that went `outcome` for their squad, from the `credit` they
 * went in with: more for every time core carried out without the Boss's, up to a limit that also
 * holds over any number of matches; back to none after a win or a loss.
 */
export function creditAfter(credit, outcome, { perCore, max } = BOUNTY.carryover) {
  if (outcome?.result !== "partial") return 0;
  const cores = Math.max(0, Math.min(9, Math.floor(Number(outcome.cores) || 0)));
  return Math.min(max, Math.max(0, Number(credit) || 0) + perCore * cores);
}
