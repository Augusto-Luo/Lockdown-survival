// The frontal shield the garrison's ranking units carry (elites, the Boss). It comes up when the
// unit first finds something to fight, takes every hit that arrives from the front in place of the
// body, and when its charge is gone it shatters for good: nothing recharges it. Hits from the side
// or behind, and a knife, never touch it. The rules are plain functions over the unit so they run
// in Node; the panel drawn in front of the body is built on demand.
import {
  AdditiveBlending, CylinderGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
} from "../vendor/three-r180.js";

// arc: degrees of the front it covers. raiseAfter: seconds between finding a target and the shield
// standing. Charge per role is in ENEMY_DIFFICULTY (src/enemies/difficulty.js).
export const SHIELD = { arc: 150, raiseAfter: 0.6, radius: 0.95, height: 1.8, lift: 0.1 };
export const SHIELD_COLOURS = { elite: 0x9a7bff, boss: 0xff7a2e };
const COS_HALF_ARC = Math.cos((SHIELD.arc / 2) * (Math.PI / 180));

// Give a unit its shield (or none) for a new life.
export function fitShield(enemy, charge = 0) {
  enemy.shield = charge > 0 ? { max: charge, hp: charge, up: false, broken: false, seen: 0, flash: 0, burst: 0 } : null;
  return enemy.shield;
}

export const shieldUp = (enemy) => Boolean(enemy.shield && enemy.shield.up && !enemy.shield.broken);

// The unit has had a target for `dt` more seconds (0 when it has none): the shield comes up once
// that adds up to SHIELD.raiseAfter. Returns true on the frame it does.
export function tickShield(enemy, dt, engaged) {
  const shield = enemy.shield;
  if (!shield || shield.up || shield.broken) return false;
  shield.seen = engaged ? shield.seen + Math.max(0, dt) : 0;
  if (shield.seen < SHIELD.raiseAfter) return false;
  shield.up = true;
  return true;
}

// dir: the way the hit travels (from the attacker towards the unit). True when that is into the
// unit's front. No direction (a knife, a fall) is never covered.
export function shieldCovers(enemy, dir) {
  if (!shieldUp(enemy) || !dir) return false;
  const length = Math.hypot(dir.x, dir.z);
  if (length < 1e-6) return false;
  return -(dir.x * Math.sin(enemy.yaw) + dir.z * Math.cos(enemy.yaw)) / length >= COS_HALF_ARC;
}

// Take a hit on the shield. Returns { blocked, through, broke }: how much it soaked, how much goes
// on to the body (only the remainder of the hit that breaks it), and whether this hit broke it.
export function shieldAbsorb(enemy, amount, dir) {
  const incoming = Math.max(0, amount);
  if (!shieldCovers(enemy, dir)) return { blocked: 0, through: incoming, broke: false };
  const shield = enemy.shield;
  const blocked = Math.min(shield.hp, incoming);
  shield.hp -= blocked;
  shield.flash = 1;
  const broke = shield.hp <= 0;
  if (broke) {
    shield.broken = true;
    shield.up = false;
    shield.burst = 1;
  }
  return { blocked, through: incoming - blocked, broke };
}

// ---------------------------------------------------------------- the panel

let panelGeometry = null, ribGeometry = null;
function geometries() {
  if (!panelGeometry) {
    const arc = (SHIELD.arc * Math.PI) / 180;
    // theta 0 is +Z, which is the way the body faces
    panelGeometry = new CylinderGeometry(SHIELD.radius, SHIELD.radius, SHIELD.height, 12, 3, true, -arc / 2, arc);
    ribGeometry = new EdgesGeometry(panelGeometry, 1);
  }
  return { panelGeometry, ribGeometry };
}

// A curved pane of light with ribs, parented to the unit's body group. update(dt, enemy) each frame.
export function createShieldPanel(parent, role) {
  const { panelGeometry: panel, ribGeometry: ribs } = geometries();
  const colour = SHIELD_COLOURS[role] || SHIELD_COLOURS.elite;
  const glass = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false });
  const lines = new LineBasicMaterial({ color: colour, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false });
  const group = new Group();
  group.name = "front-shield";
  group.position.y = SHIELD.height / 2 + SHIELD.lift;
  const pane = new Mesh(panel, glass), frame = new LineSegments(ribs, lines);
  for (const object of [pane, frame]) {
    object.castShadow = object.receiveShadow = false;
    object.frustumCulled = false;
    object.renderOrder = 3;
    group.add(object);
  }
  group.visible = false;
  parent.add(group);
  let rise = 0, clock = 0;

  return {
    group,
    update(dt, enemy) {
      const shield = enemy.shield;
      if (!shield || !enemy.alive || (!shield.up && shield.burst <= 0)) {
        group.visible = false;
        rise = 0;
        return;
      }
      clock += dt;
      group.visible = true;
      if (shield.burst > 0) {
        // shattered: the pane swells and goes out
        shield.burst = Math.max(0, shield.burst - dt / 0.4);
        const k = 1 - shield.burst;
        group.scale.set(1 + k * 0.5, 1 + k * 0.12, 1 + k * 0.5);
        glass.opacity = 0.7 * shield.burst;
        lines.opacity = shield.burst;
        return;
      }
      rise = Math.min(1, rise + dt / 0.25);
      shield.flash = Math.max(0, shield.flash - dt / 0.16);
      const left = shield.max > 0 ? shield.hp / shield.max : 0;
      // nearly spent, it stutters
      const stutter = left < 0.3 && Math.sin(clock * 38) > 0.2 ? 0.45 : 1;
      group.scale.set(1, rise, 1);
      glass.opacity = (0.1 + 0.1 * left + 0.5 * shield.flash) * stutter;
      lines.opacity = (0.35 + 0.4 * left + 0.25 * shield.flash) * stutter;
    },
    dispose() {
      parent.remove(group);
      glass.dispose();
      lines.dispose();
    },
  };
}
