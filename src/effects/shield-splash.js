// A round spent on an energy shield (src/enemies/shield.js): a light spray of short-lived motes in
// the shield's own colour, thrown back off the pane where the round met it. The hit itself is found
// on the body behind, so the point is first walked back to the pane. A round on a gallery's curtain
// (src/raid/gallery-shell.js) shows the same way, on the spot and in the `colour` it comes with.
import { Vector3 } from "../vendor/three-r180.js";
import { SHIELD, SHIELD_COLOURS } from "../enemies/shield.js";

const MOTES = 12, PELLET = 4, SHATTER = 28; // a round, each further pellet of one shot, the hit that breaks it

// Where a round travelling along `dir` crossed the pane on its way to `point`, and which way the
// pane faces there.
export function shieldContact(enemy, point, dir, at = new Vector3(), normal = new Vector3()) {
  const x = point.x - enemy.pos.x, z = point.z - enemy.pos.z;
  const flat = dir.x * dir.x + dir.z * dir.z, along = x * dir.x + z * dir.z;
  const root = along * along - flat * (x * x + z * z - SHIELD.radius ** 2);
  // back along the shot: the nearer crossing of the pane's circle
  const back = flat > 1e-6 && root > 0 ? Math.max(0, (along + Math.sqrt(root)) / flat) : 0;
  at.copy(point).addScaledVector(dir, -back);
  normal.set(at.x - enemy.pos.x, 0, at.z - enemy.pos.z);
  if (normal.lengthSq() < 1e-6) normal.set(-dir.x, 0, -dir.z);
  normal.normalize();
  return { at, normal };
}

// The way one mote leaves: round the point like a crown (`turn`, radians), so the spray also shows to
// the shooter looking straight at it, `lift` off the pane, leaning the way the round glanced.
export function moteDirection(normal, glance, turn, lift, out = new Vector3()) {
  const side = Math.cos(turn);
  return out.set(-normal.z * side, Math.sin(turn), normal.x * side)
    .addScaledVector(normal, lift).addScaledVector(glance, 0.35).normalize();
}

// spray(at, normal, glance, count, colour, force): the motes. glow(at, colour, force): the wink of light under
// them. clock(): the effects' own time, by which the pellets of one shot are told from the next.
export function createShieldSplash({ spray, glow, clock }) {
  const at = new Vector3(), normal = new Vector3(), glance = new Vector3();
  let last = -1;
  return function splash({ enemy, point, dir, normal: facing, colour: own }) {
    if (!point || !dir) return;
    if (enemy?.pos) shieldContact(enemy, point, dir, at, normal);
    else if (own && facing) at.copy(point), normal.copy(facing);
    else return;
    glance.copy(dir).addScaledVector(normal, -2 * dir.dot(normal)).normalize();
    at.addScaledVector(normal, 0.03);
    const colour = own ?? SHIELD_COLOURS[enemy.archetype] ?? SHIELD_COLOURS.elite;
    const broke = Boolean(enemy?.shield?.broken), first = clock() !== last;
    last = clock();
    spray(at, normal, glance, broke ? SHATTER : first ? MOTES : PELLET, colour, broke ? 1.5 : 1);
    if (first || broke) glow(at, colour, broke ? 1.8 : 1);
  };
}
