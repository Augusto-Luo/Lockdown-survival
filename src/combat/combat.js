import { Vector3 } from "../vendor/three-r180.js";
import { canHit, combatantId } from "./combatants.js";
import { shieldCovers } from "../enemies/shield.js";
import { rayPlayerDistance } from "./targeting.js";

// Sample the material before damage can break the last plate or shatter a
// shield. The body collider includes legs. This split is for sound only.
function hitMaterial({ enemy, point, part }, dir) {
  if (shieldCovers(enemy, dir)) return "shield";
  if (part === "weak") return "head";
  const plated = enemy.remote?.armored ?? (enemy.armorDurability > 0);
  const belowVest = enemy.pos && point && !enemy.downed &&
    point.y - enemy.pos.y < 0.82 - 0.4 * (enemy.anim?.crouch || 0);
  return plated && !belowVest ? "armor" : "flesh";
}

function createCombat(context) {
  let e = {
    shots: 0,
    hits: 0,
    kills: 0,
  };
  return (
    context.events.on("enemy:killed", (event) => {
      if (event?.cause === "player") e.kills++;
    }),
    {
      stats: e,
      reset() {
        e.shots = e.hits = e.kills = 0;
      },
      playerShot(
        n,
        s,
        { damage: o = 28, range: r = 300, headshot = 2.2, penetration = 0, pvpDamage } = {},
      ) {
        e.shots++;
        let l = context.physics.raycast(n, s, r),
          c = context.enemies.raycast(n, s, l ? l.dist : r);
        if (c) {
          if (!canHit(c.enemy.hunt?.match, "player", c.enemy.hunt?.id)) return null;
          e.hits++;
          const material = hitMaterial(c, s);
          const amount = c.enemy.remote?.player && pvpDamage
            ? pvpDamage(c.dist, c.part)
            : (typeof o === "function" ? o(c.dist) : o) * (c.part === "weak" ? headshot : 1);
          const impact = penetration && c.enemy.armorDurability > 0 ? { amount, penetration } : amount;
          let h = c.enemy.damage(impact, c.point, s, c.part) === !0,
            f = {
              point: c.point,
              normal: c.normal || s.clone().negate(),
              dist: c.dist,
              surface: "enemy",
              material,
              enemy: c.enemy,
              part: c.part,
              dir: s,
              from: "player",
              killed: h,
            };
          return (
            context.events.emit("impact", f),
            context.events.emit("player:hitEnemy", {
              enemy: c.enemy,
              part: c.part,
              killed: h,
              weak: c.part === "weak",
            }),
            f
          );
        }
        if (l) {
          let u = {
            point: l.point,
            normal: l.normal,
            dist: l.dist,
            surface: l.surface,
            enemy: null,
            dir: s,
            from: "player",
          };
          return (context.events.emit("impact", u), u);
        }
        return null;
      },
      enemyShot(n, s, { damage: o = 6, range: r = 200, shooter = null, worldHit = context.physics.raycast(n, s, r) } = {}) {
        let a = worldHit,
          l = a ? a.dist : r,
          c = context.player;
        const hunt = shooter?.hunt;
        const playerDist = c?.alive && (!hunt || hunt.match.player === c) ? rayPlayerDistance(n, s, c, l) : null;
        const contact = hunt && context.enemies.raycast(n, s, playerDist ?? l, shooter);
        if (contact) {
          if (!canHit(hunt.match, hunt.id, contact.enemy.hunt?.id)) return false;
          contact.enemy.damage(o, contact.point, s, contact.part, shooter);
          return true;
        }
        if (playerDist !== null && canHit(hunt?.match, hunt?.id, "player")) {
          c.damage(o, n, false, shooter);
          return true;
        }
        return (
          a &&
            context.events.emit("impact", {
              point: a.point,
              normal: a.normal,
              dist: a.dist,
              surface: a.surface,
              enemy: null,
              dir: s,
              from: "enemy",
            }),
          !1
        );
      },
      explode(n, s = 5, o = 80, r = "player") {
        for (let l of context.enemies.list) {
          const sourceId = typeof r === "string" ? r : combatantId(l.hunt?.match, r);
          // A blast is settled by whoever owns each body: every page of a networked match sees the
          // same grenade go off and hurts only its own (src/net/match-link.js).
          if (!l.alive || l.remote || !canHit(l.hunt?.match, sourceId, l.hunt?.id)) continue;
          const lift = l.hover || 0; // one that still hangs is up there, not where it will land
          let c = nm.copy(l.pos).setY(l.pos.y + lift).distanceTo(n);
          c < s &&
            context.physics.lineOfSight(
              n,
              nm.copy(l.pos).setY(l.pos.y + lift + 0.5),
            ) &&
            l.damage(
              o * (1 - c / s),
              l.pos,
              zf.copy(l.pos).sub(n).normalize(),
              "body",
              r === "player" ? null : l.hunt?.match.roster.get(sourceId)?.body,
            );
        }
        let a = context.player;
        // (the dead leave the list: with everybody else gone the raid still knows the match)
        const match = context.enemies.list.find(unit => unit.hunt)?.hunt.match ?? (context.raid?.rules ? context.raid : undefined);
        if (a && a.alive && canHit(match, typeof r === "string" ? r : combatantId(match, r), "player")) {
          let l = nm
            .copy(a.pos)
            .setY(a.pos.y + 1)
            .distanceTo(n);
          l < s &&
            context.physics.lineOfSight(n, nm.copy(a.pos).setY(a.pos.y + 1)) &&
            a.damage(o * 0.5 * (1 - l / s), n, false, r);
        }
      },
    }
  );
}

var nm = new Vector3();

var zf = new Vector3();

export { createCombat };
