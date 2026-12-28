// Which side of the bunker gates a point is on: the one rule bot routing, bot plans and the raid's
// HUD share. Pure, safe to import from Node unit tests.
//
// Everything lower than BOUNTY.gate.belowY is behind the gates: the east shafts (UG01, UG04) close
// the head of each second flight under the -1 landing, and the hall lies under it all. A gate in a
// wall at ground level (the west doors, WG02 and WG03, on the sunken terrace) also closes the flat
// passage behind it, which is no lower than the ground outside; such a gate says so with
//   behind: { centre: [x, z], inward: [nx, nz], depth, halfWidth, below }
// a box from the door line `depth` metres inward (unit vector `inward`), `halfWidth` to each side
// along the door, lower than `below`.
import { BOUNTY } from "./bounty-config.js";

export function behindGate(gate, pos) {
  const region = gate?.behind;
  if (!region) return false;
  if (pos.y >= region.below) return false;
  const dx = pos.x - region.centre[0], dz = pos.z - region.centre[1];
  const depth = dx * region.inward[0] + dz * region.inward[1];
  const side = -dx * region.inward[1] + dz * region.inward[0];
  return depth > 0 && depth < region.depth && Math.abs(side) < region.halfWidth;
}

export function behindGates(gates, pos, config = BOUNTY) {
  if (!pos) return false;
  return pos.y < config.gate.belowY || (gates || []).some((gate) => behindGate(gate, pos));
}
