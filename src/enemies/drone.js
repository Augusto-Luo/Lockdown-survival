import { Mesh, OctahedronGeometry, PlaneGeometry, Quaternion, Vector3 } from "../vendor/three-r180.js";
import { $v, pm, q_ } from "./models.js";
import { canMeleePlayer, enemyShotSpread, visibleAimPoint } from "../combat/targeting.js";
import { attachHumanShell, bodyColour, landHuman, resetHumanMotion, updateHumanShell } from "./human-shells.js";
import { DISSOLVE } from "../effects/dissolve.js";
import { operatorTurretLimit, recenterOperatorYaw } from "./human-pose.js";
import { advanceTravel } from "./hunt-navigation.js";
import { ropeStep } from "../world/ropes.js";
import { canHit, combatantId, currentTarget } from "../combat/combatants.js";
import { sampleShotDirection } from "../weapons/spread.js";
import { absorbEnemyDamage } from "./difficulty.js";
import { BOUNTY } from "../match/bounty-config.js";
import { dazed, paceLeft } from "../combat/blast.js";
import { hangSeed, startle, stepHanging } from "./hanging.js";
import { liftAt } from "../effects/ascent.js";
import { worthDrawing } from "./hunt-perception.js";
import { createShieldPanel, fitShield, shieldAbsorb, shieldCovers, shieldUp, tickShield } from "./shield.js";

import { atLadder, doorwayPost, findNearbyCover, groundPoint, movementStalled, safeGoal, searchPoint, sidestepPoint } from "./tactical-navigation.js";

function idleAnimation() {
  return { crouch: 0, sprint: false, reload: 0, stagger: 0, melee: 0, cover: false, peek: 0, throwing: 0 };
}

var DRONE_TUNING = {
  hp: 140,
  shotDamage: 8,
  burst: 4,
  burstGap: 0.11,
  bossBotTrackingTime: 0.096,
  telegraph: 0.38,
  cooldown: [1.1, 1.8],
  runSpeed: 4.5,
  stalkSpeed: 2,
  patrolSpeed: 1.5,
  accel: 7,
  turnRate: 2.5,
  rangeMin: 8,
  rangeMax: 18,
  fireRange: 26,
  spreadFar: 0.12,
  spreadNear: 0.045,
  lungeRange: 3,
  lungeDamage: 24,
  lungeCooldown: 2.6,
  lungeTelegraph: 0.24,
  lungeSpeed: 9.5,
  replan: 0.6,
  smokeBelow: 0.4,
};

var Gt = DRONE_TUNING;

var ni = $v;

// A downed hunter's crawl: metres it may cover, seconds between looks, how far ahead it feels for a
// wall, the step up or down it can manage, and the headings it tries (radians off straight away).
const CRAWL = { reach: 7, every: 0.35, probe: 0.8, rise: 0.35, turns: [0, 0.7, -0.7, 1.4, -1.4] };
var ps = new Vector3();

var ru = new Vector3();

var Po = new Vector3();

var Io = new Vector3();

var eM = new Vector3();

var Vf = new Vector3();
const pelletDirection = new Vector3(), pelletRotation = new Quaternion();
const gunForward = new Vector3(0, 0, -1);


var jv = new Vector3(0, 1, 0);

var bm = {
  abd: 0,
  hip: 0,
  knee: 0,
  reach: 0,
};

var _m = [8, 4, 0.7];

var NC = [14, 1, 0.35];

var Mm = (i, e) => {
  let t = (i - e) % (Math.PI * 2);
  return (
    t > Math.PI ? (t -= Math.PI * 2) : t < -Math.PI && (t += Math.PI * 2),
    t
  );
};

var uo = (i, e, t) => (i < e ? e : i > t ? t : i);

var wm = [
  [0, 3],
  [1, 2],
];

function xa(i, e, t, n, s) {
  return ((i.v += ((e - i.x) * t - i.v * n) * s), (i.x += i.v * s), i.x);
}

function createDrone(i, e, t, n, humanTemplate = null) {
  let s = i.G,
    o = i.rng,
    r = t.lensBase.clone(),
    a = pm(
      e,
      {
        shell: t.shell,
        metal: t.metal,
        glow: t.glow,
        lens: r,
      },
      {
        radius: 1.5,
        center: [0, 0.6, 0],
      },
    ),
    l = a.bones,
    human = attachHumanShell(a, humanTemplate, n);
  a.group.visible = !1;
  const bossMark = new Mesh(new OctahedronGeometry(0.11, 0), r);
  bossMark.position.set(0, 2.35, 0); // clears the elite's mast (2.09) and the boss's crest
  bossMark.visible = false;
  a.group.add(bossMark);
  // The Boss with its hit points gone for the first time (src/match/bounty-rules.js): it stands where
  // it is, nothing hurts it and it hurts nobody, until the referee has it somewhere else.
  const charging = () => m.squadId === "lair" && m.squadRole === "leader" && m.hunt?.match.rules.state.boss?.stage === "charging";
  function updateCharging(dt) {
    i.releaseToken(m);
    m.es = "move";
    m.shots = m.bursts = m.esT = 0;
    m.hasGoal = false;
    m.path = m.coverPlan = null;
    m.speed = m.maxSpeed = 0;
    m.anim.melee = m.anim.peek = 0;
    m.anim.cover = false;
    m.anim.crouch = m.anim.reload = 0;
    m.anim.stagger = Math.max(0.35, m.anim.stagger - dt);
    H(dt);
    O(dt);
    m.sensor.copy(m.headPos);
  }
  // Waiting in the air, or on its way down (src/enemies/hanging.js). Asleep it costs nothing: it was
  // posed when it was hung up and does not move. On a page that is only shown this body the flags
  // its owner sends wake it (match-link.js); everything after that runs here the same.
  let hungGun = null;
  const chestPos = new Vector3(), liftSpot = new Vector3();
  function poseHanging(dt = 0) {
    bossMark.position.y = 2.35 + m.hover;
    a.group.rotation.y = m.yaw;
    if (!human) {
      m.headPos.copy(m.pos).y += ni.stand + 0.3;
      return void m.sensor.copy(m.headPos);
    }
    human.group.position.y = m.hover;
    updateHumanShell(human, dt, m);
    hungGun = human.rifle;
    a.group.updateMatrixWorld(true);
    m.headPos.set(0, 0.04, 0).applyMatrix4(human.bones.head.matrixWorld);
    chestPos.setFromMatrixPosition(human.bones.chest.matrixWorld);
    m.sensor.copy(m.headPos);
  }
  function updateHanging(dt) {
    const hang = m.hang;
    if (hang.asleep || hang.wait > dt) {
      hang.wait = Math.max(0, hang.wait - (hang.asleep ? 0 : dt));
      // (its gun can finish loading after it was hung up)
      if (human && hungGun !== human.rifle) poseHanging();
      return;
    }
    const tune = m.hunt.match.config.hanging;
    m.anim.stagger = 0;
    m.anim.crouch = 1; // the live pose underneath is the crouch it lands in
    if (hang.by && !m.remote) {
      const yaw = Math.atan2(hang.by.pos.x - m.pos.x, hang.by.pos.z - m.pos.z);
      m.yaw += Mm(yaw, m.yaw) * (1 - Math.exp(-7 * dt));
    }
    const now = stepHanging(m, dt, tune);
    poseHanging(dt);
    if (now === "wake") {
      m.flare = 1;
      s.render?.lightPool?.flash?.(m.headPos, m.lamp || 0xff2a18, 16, 7, 0.22);
      s.events.emit("enemy:wake", { enemy: m, pos: m.headPos });
    } else if (now === "land") {
      m.anim.crouch = 0;
      if (human) landHuman(human); // knees take it, then it comes up
      s.fx.dust(m.pos, jv);
      s.events.emit("enemy:drop", { enemy: m, pos: m.pos });
      m.hunt.wakeFeet = true;
      if (m.remote) return;
      // An ordinary guard from here on, turned to whoever woke it.
      m.mode = "investigate";
      m.modeT = m.searchTime || i.investigateTime;
      if (hang.by) {
        m.lastKnown.copy(hang.by.pos);
        m.lastEye.copy(hang.by.eye || hang.by.pos);
        m.evidenceAt = i.t;
      }
      m.cool = Math.max(m.cool, tune.ready);
      const clock = m.hunt.match.rules.state.time;
      m.hunt.shotAt = Math.max(m.hunt.shotAt || 0, clock + tune.ready);
      m.hunt.thinkAt = 0;
    }
  }
  // Killed up there: it stays as limp as it was and drops; the fall it would have had on its feet
  // starts when it hits the ground. True while it is still in the air.
  function dropDead(dt) {
    if (!(m.hover > 0)) return false;
    m.hang ||= { v: 0 };
    m.hang.v = (m.hang.v || 0) + 17 * dt;
    m.hover = Math.max(0, m.hover - m.hang.v * dt);
    if (human) human.group.position.y = m.hover;
    m.headPos.y = m.pos.y + m.hover + 1.2;
    if (m.hover > 0) return true;
    m.hang = null;
    s.fx.dust(m.pos, jv);
    s.events.emit("enemy:drop", { enemy: m, pos: m.pos, dead: true });
    return false;
  }
  // Out of the match by a beacon (src/effects/ascent.js): limp in the light, up, and gone. To everybody
  // else it has left already: nothing hits it, sees it or counts it.
  function updateLift(dt) {
    const lift = m.leaving, { tune } = lift;
    lift.t += dt;
    const left = liftAt(lift.t, { from: lift.from, centre: lift.centre, ...tune }, liftSpot);
    m.pos.set(liftSpot.x, lift.from.y, liftSpot.z);
    m.hover = liftSpot.y - lift.from.y;
    m.yaw += dt * (0.6 + 1.6 * (lift.t / tune.seconds));
    m.hang.weight = Math.min(1, lift.t / 0.4);
    m.hang.t = lift.t;
    if (human) poseHanging(dt);
    a.group.scale.set(Math.max(0.03, left), 1 + 1.4 * (1 - left), Math.max(0.03, left));
    if (lift.t >= tune.seconds) i.retire(m);
  }
  // The frontal shield of an elite or the Boss (src/enemies/shield.js), built the first time this body needs one.
  let shieldPanel = null, shieldRole = null;
  function updateShield(dt) {
    const shield = m.shield;
    if (!shield) {
      if (shieldPanel) shieldPanel.group.visible = false;
      return;
    }
    // On a guest's page the host says whether it stands (src/net/match-link.js).
    if (!m.remote && m.alive && tickShield(m, dt, Boolean(currentTarget(m, s.player))))
      s.events.emit("enemy:shield", { enemy: m, pos: m.pos, raised: true });
    if (!shieldPanel || shieldRole !== m.archetype) {
      if (!shield.up && shield.burst <= 0) return;
      shieldPanel?.dispose();
      shieldPanel = createShieldPanel(a.group, (shieldRole = m.archetype));
    }
    shieldPanel.update(dt, m);
  }
  let c = [],
    u = [],
    h = [];
  for (let T = 0; T < 4; T++)
    (c.push(l["abd" + ni.legs[T]]),
      u.push(l["thigh" + ni.legs[T]]),
      h.push(l["shin" + ni.legs[T]]));
  let f = s.mats.label("H-" + String(n + 3).padStart(2, "0"), {
      color: "black",
      font: "stencil",
      distress: 0.3,
    }),
    p = 0.2,
    d = Math.min(0.085, p / (f.aspect || 3)),
    v = new PlaneGeometry(p, d);
  (v.rotateY(Math.PI / 2), v.translate(0.1675, 0.03, -0.085));
  let g = new PlaneGeometry(p, d);
  (g.rotateY(-Math.PI / 2), g.translate(-0.1675, 0.03, -0.085));
  let x = i.mergeSimple([v, g]),
    y = new Mesh(x, f.material);
  ((y.castShadow = !1), (y.receiveShadow = !0), l.body.add(y));
  let b = [0, 1, 2, 3].map(() => ({
      p: new Vector3(),
      from: new Vector3(),
      to: new Vector3(),
      slide: new Vector3(),
    })),
    m = {
      id: 0,
      type: "hound",
      pos: a.group.position,
      alive: !1,
      hp: Gt.hp,
      active: !1,
      rig: a,
      lens: r,
      feet: b,
      yaw: 0,
      speed: 0,
      yawRate: 0,
      moveYaw: 0,
      home: new Vector3(),
      lastKnown: new Vector3(),
      goal: new Vector3(),
      anim: idleAnimation(),
      progressOrigin: new Vector3(),
      failedFlank: new Vector3(),
      searchAnchor: new Vector3(),
      peekStart: new Vector3(),
      firePos: new Vector3(),
      firePlayer: new Vector3(),
      sensor: new Vector3(),
      fwd: new Vector3(0, 0, 1),
      muzzle: new Vector3(),
      headPos: new Vector3(),
      push: new Vector3(),
      hang: null, // src/enemies/hanging.js
      leaving: null, // on its way out of the match: src/effects/ascent.js
      hover: 0, // metres its feet are off the ground it belongs to
      poseHanging,
      mode: "patrol",
      los: !1,
      seeT: 0,
      noSeeT: 0,
      senseT: 0,
      exposure: 0,
      modeT: 0,
      passive: !1,
      hasToken: !1,
      es: "move",
      esT: 0,
      cool: 1,
      shots: 0,
      bursts: 0,
      lungeCd: 0,
      path: null,
      wp: 0,
      hasGoal: !1,
      waitT: 0,
      moveT: 0,
      stuckT: 0,
      sw: -1,
      swT: 0,
      swDur: 0.2,
      lastPair: 1,
      idleT: 0,
      lift: 0.08,
      sY: {
        x: 0,
        v: 0,
      },
      sP: {
        x: 0,
        v: 0,
      },
      sR: {
        x: 0,
        v: 0,
      },
      sL: {
        x: 0,
        v: 0,
      },
      sA: {
        x: 0,
        v: 0,
      },
      sA2: {
        x: 0,
        v: 0,
      },
      crouch: 0,
      tyaw: 0,
      tpitch: 0,
      hyaw: 0,
      hpitch: 0,
      flare: 0,
      lensC: [_m[0], _m[1], _m[2]],
      smokeT: 0,
      phase: 0,
      scan: 0,
      dieT: 0,
      vy: 0,
      dieRoll: 0,
      diePitch: 0,
      apart: false, // enemy:dissolve has been told
      goneAt: 0, // dieT at which nothing of it is left
      cut: false, // too many dead at once: it goes at its next update (enemies.js addWreck)
      wound: new Vector3(), // where the shot that killed it went in, on its bind pose (dissolve.js)
      struck: { at: new Vector3(), dir: new Vector3(), t: -Infinity }, // the last shot that hit it
      loop: null,
      prevSpeed: 0,
      maxSpeed: Gt.patrolSpeed,
      issueMoveOrder(T, D) {
        if (m.reloadLeft > 0 || m.hurtUntil > i.t || m.es === "hidden" || m.es === "toCover") return;
        i.releaseToken(m);
        m.coverPlan = null;
        m.firePos.copy(T);
        m.firePlayer.copy(D);
        setGoal(T, true);
        m.es = "move";
        m.esT = m.moveT = m.bursts = 0;
      },
      get eye() { return m.headPos; },
      get crouching() { return m.anim.crouch > 0.5; },
      dropTarget() {
        i.forget(m);
        if (m.hunt?.tracked) m.hunt.tracked = null;
        m.coverPlan = null;
        m.modeSeen = "patrol";
      },
      setDowned(downed) {
        if (downed === m.downed) return;
        m.crawl = null;
        m.dropTarget();
        m.downed = downed;
        if (m.hunt) m.hunt.target = null;
        m.anim.crouch = downed ? 1 : 0;
        m.headPos.copy(m.pos).y += downed ? 0.55 : 1.5;
        if (downed) {
          m.hp = 1;
          m.loop?.setGain(0);
        }
        a.group.updateMatrixWorld(true);
      },
      die: q,
      fireAt: fireShot,
      damage(T, D, C, G, attacker = null) {
        const match = m.hunt?.match;
        const killerId = attacker ? combatantId(match, attacker) : "player";
        if (!m.alive || m.absent || !canHit(match, killerId, m.hunt?.id)) return false;
        if (charging()) return false;
        // A hit is what wakes one that hangs, and those around it. On another page's body only this
        // one stirs at once: its owner says who else does.
        if (m.hang?.asleep) {
          if (m.remote) startle(m);
          else i.rouse(m, attacker || s.player);
        }
        // Somebody else's body (src/net/match-link.js): whoever owns it settles the hit. Here it
        // flinches and the hit is sent on; a kill comes back as an event.
        m.hitYaw = C ? Math.atan2(C.x, C.z) : null; // which way the shot was going (tactical-motion.js)
        if (C && D) {
          m.struck.at.copy(D);
          m.struck.dir.copy(C).normalize();
          m.struck.t = i.t;
        }
        if (m.remote) {
          const amount = typeof T === "object" ? T.amount : T;
          // its owner settles what the shield takes; here it only lights up
          if (shieldCovers(m, C)) {
            m.shield.flash = 1;
            s.events.emit("enemy:shield", { enemy: m, pos: m.pos, point: D, dir: C, blocked: amount, byPlayer: !attacker, remote: true });
          } else m.anim.stagger = 1;
          s.events.emit("enemy:hit", { enemy: m, point: D, part: G || "body", damage: amount, absorbed: 0, armorDurability: m.armorDurability, remote: true });
          m.remote.hit(m, { amount, penetration: (typeof T === "object" && T.penetration) || 0, point: D, dir: C, part: G || "body", attacker });
          return false;
        }
        // A human, on this page or another: their hits stagger and provoke as the player's do.
        const byHuman = !attacker || Boolean(attacker.remote?.player);
        if (m.reply) i.alarm(m, attacker || s.player);
        let adjusted = typeof T === "object" ? { ...T } : T;
        // A hit into the front of a standing shield is spent on it; only what breaks it goes on.
        if (shieldUp(m)) {
          const struck = shieldAbsorb(m, typeof adjusted === "object" ? adjusted.amount : adjusted, C);
          if (struck.blocked > 0) {
            s.events.emit("enemy:shield", { enemy: m, pos: m.pos, point: D, dir: C, blocked: struck.blocked, left: m.shield.hp, max: m.shield.max, broke: struck.broke, byPlayer: !attacker, by: attacker || s.player });
            if (struck.through <= 0) {
              if (byHuman) i.provoke(m);
              return false;
            }
            adjusted = typeof adjusted === "object" ? { ...adjusted, amount: struck.through } : struck.through;
          }
        }
        const hit = absorbEnemyDamage(m, adjusted, G);
        m.lastAbsorbed = hit.absorbed;
        m.hp -= hit.damage;
        m.anim.stagger = 1;
        // A rival's automatic burst can interrupt once, leaving a window to
        // return fire. Player hits keep their normal stagger.
        if (byHuman) m.hurtUntil = i.t + 0.75;
        else if (i.t > m.hurtUntil + 1.5) m.hurtUntil = i.t + 0.18;
        s.events.emit("enemy:hit", {
          enemy: m,
          point: D,
          part: G || "body",
          damage: hit.damage,
          absorbed: hit.absorbed,
          armorDurability: m.armorDurability,
          by: attacker || s.player, // whose shot (src/enemies/hunter-bots.js turns the bot to them)
        });
        if (C) {
          let j = Math.cos(m.yaw),
            N = Math.sin(m.yaw),
            Q = Math.min(1.6, hit.damage / 28),
            K = C.x * N + C.z * j,
            ie = C.x * j - C.z * N;
          ((m.sL.v += ie * 1.4 * Q),
            (m.sR.v += -ie * 3.2 * Q),
            (m.sP.v += K * 2.4 * Q * (G === "weak" ? 1.6 : 1)),
            (m.sY.v -= 0.5 * Q));
        }
        if (byHuman) i.provoke(m);
        if (hit.damage <= 0 || m.hp > 0 && !m.downed) return false;
        const cause = killerId === "player" ? "player" : "bot";
        if (m.hunter) {
          // lethal emits hunter:dead synchronously, including deaths of stranded mates.
          // A remote human's kill is told by their seat, so their own page can count it.
          m.hunt.attacker = attacker;
          const state = match.rules.lethal(m.hunter.id, { cause: attacker?.remote?.player ? killerId : cause, headshot: G === "weak" });
          if (state === "downed") {
            m.setDowned(true);
            // it drags itself away from whoever did this (crawlDowned below)
            m.crawl = { from: (attacker?.pos || s.player.pos).clone(), left: CRAWL.reach, check: 0, yaw: m.yaw, go: false };
          }
          if (state === "dead") q(cause, attacker);
          m.hunt.attacker = null;
          return state === "dead";
        }
        // The Boss does not die the first time: the referee keeps it on its feet (rules.bossBroken).
        if (m.squadId === "lair" && m.squadRole === "leader" && match?.rules.bossBroken({ pos: m.pos })) {
          m.hp = 1;
          return false;
        }
        q(cause, attacker, G === "weak");
        return true;
      },
      _activate(T, D = {}) {
        ((m.active = !0),
          (m.alive = !0),
          (m.apart = m.cut = false),
          (m.maxHp = Gt.hp),
          (m.hp = Gt.hp),
          (m.archetype = null),
          fitShield(m, 0),
          (m.throwT = 0),
          (m.shaken = 0),
          (m.daze = null),
          (m.difficulty = null),
          (m.maxArmor = m.armorDurability = m.armorReduction = 0),
          (m.weakArmorFactor = 0.3),
          (m.sightRange = m.pursuitRange = m.hearRadius = 0),
          (m.spreadMultiplier = m.damageMultiplier = m.cooldownMultiplier = 1),
          (m.reactionMultiplier = m.telegraphMultiplier = m.speedMultiplier = 1),
          (m.pursuitMultiplier = 1),
          (m.aimSpeed = m.loseSight = m.searchTime = m.rallyRadius = 0),
          (m.rangeMin = Gt.rangeMin),
          (m.rangeMax = Gt.rangeMax),
          (m.fireRange = Gt.fireRange),
          (m.burstCount = Gt.burst),
          (m.burstGap = Gt.burstGap),
          (m.burstChain = 0),
          (m.lastAbsorbed = 0),
          (m.hunt = m.hunter = m.callsign = null),
          (m.lamp = null),
          (m.torch = false),
          (m.flicker = false),
          (m.remote = null),
          (m.absent = false),
          (m.hang = null),
          (m.hover = 0),
          (m.downed = false),
          (m.issuedWeapon = null),
          (m.pair = null),
          (m.fieldTeam = null),
          (m.coverPlan = m.avoidCover = m.doorPost = null),
          (m.coverScan = m.searchLeg = m.stalls = m.stuckT = 0),
          (m.nextCover = m.nextPath = m.nextSearch = m.nextPosition = m.reportUntil = 0),
          (m.aimMotion = m.peekDirection = m.avoidUntil = 0),
          (m.lastFiredAt = m.laneBlockedUntil = m.retryFlankAt = -Infinity),
          (m.hurtUntil = m.casualtyUntil = -Infinity),
          (m.reloadLeft = m.roundsUsed = 0),
          (m.esT = m.moveT = m.bursts = m.shots = 0),
          Object.assign(m.anim, idleAnimation()),
          (m.squadId = D.squadId || null),
          (m.squadRole = D.squadRole || null),
          (m.squadSlot = D.squadSlot || 0),
          (m.squadOrder = null),
          (m.squadGoal = m.squadTarget = null),
          (m.peekSide = m.id % 2 ? 1 : -1),
          (m.peekCount = 0),
          a.group.scale.setScalar(1),
          (m.passive = !!D.passive),
          (m.struck.t = -Infinity),
          m.pos.copy(T),
          (m.pos.y = s.physics.groundHeight(T.x, T.z, T.y + 1)),
          !Number.isFinite(m.pos.y) && (m.pos.y = T.y),
          m.home.copy(m.pos),
          m.progressOrigin.copy(m.pos),
          m.searchAnchor.set(Infinity, Infinity, Infinity),
          (m.yaw = D.yaw ?? o() * 6.283),
          (m.speed = 0),
          (m.yawRate = 0),
          m.push.set(0, 0, 0),
          (m.mode = D.state === "alert" ? "investigate" : "patrol"),
          (m.modeT = i.investigateTime),
          (m.modeSeen = m.mode),
          m.lastKnown.copy(D.state === "alert" && D.target ? D.target : m.pos),
          (m.los = !1),
          (m.seeT = m.noSeeT = 0),
          (m.exposure = 0),
          (m.senseT = o() * 0.2),
          (m.hasToken = !1),
          (m.patrolR = D.patrolRadius ?? 7),
          (m.patrolLine = D.patrolLine || null),
          (m.patrolI = 0),
          (m.es = "move"),
          (m.cool = 0.35 + o() * 0.55),
          (m.lungeCd = 0.3),
          (m.path = null),
          (m.hasGoal = !1),
          (m.waitT = o() * 1.5),
          (m.sw = -1),
          (m.idleT = 0),
          (m.crouch = 0),
          (m.feelT = 0),
          (m.blocked = !1),
          (m.flare = 0),
          (m.phase = o() * 6.283),
          (m.dieT = 0),
          (m.tyaw = m.hyaw = 0),
          (m.tpitch = m.hpitch = 0));
        if (human) {
          resetHumanMotion(human, m);
          human.group.position.y = 0;
        }
        bossMark.position.y = 2.35;
        for (let C of [m.sY, m.sP, m.sR, m.sL, m.sA, m.sA2])
          ((C.x = 0), (C.v = 0));
        for (let C = 0; C < 4; C++) {
          const foot = b[C].p;
          A(foot, C, m.pos.x, m.pos.z, m.yaw);
          const ground = s.physics.groundHeight(foot.x, foot.z, m.pos.y + 0.6);
          foot.y = Number.isFinite(ground) ? ground : m.pos.y;
        }
        if (
          (l.neck.rotation.set(0, 0, 0),
          l.gun.rotation.set(0, 0, 0),
          (a.group.visible = !0),
          O(0.016),
          !human && s.audio && s.audio.loop && !m.loop)
        )
          try {
            m.loop = s.audio.loop("hound_servo", {
              pos: m.pos,
              gain: 0,
            });
          } catch {
            m.loop = null;
          }
      },
      // The pool takes the body away (enemies.js retire), before its time or at the end of it.
      _retired() {
        if (!m.alive && !m.leaving) tellApart();
      },
      // It leaves the match, alive. centre: the middle of the light. tune: BOUNTY.extraction.lift.
      _depart(centre, tune) {
        m.leaving = { t: 0, tune, from: { x: m.pos.x, y: m.pos.y, z: m.pos.z }, centre: { x: centre.x, y: centre.y, z: centre.z } };
        m.hang = { asleep: false, wait: 0, t: 0, v: 0, by: null, seed: hangSeed(m.hunt?.id ?? m.id), kind: 1, limp: 1, jolt: 0, weight: 0, from: 0 };
        m.alive = m.downed = m.torch = false;
        m.anim.crouch = m.anim.reload = m.anim.interact = 0;
        m.anim.sprint = m.anim.aiming = m.anim.air = m.anim.cover = false;
        i.releaseToken(m);
        m.loop?.setGain(0);
        a.group.visible = true;
      },
      _deactivate() {
        if (human) i.dissolve.detach(human);
        Object.assign(m.anim, idleAnimation());
        if (m.leaving) {
          m.leaving = m.hang = null;
          m.hover = 0;
          a.group.scale.setScalar(1);
        }
        if (
          ((m.active = !1),
          (m.alive = !1),
          (a.group.visible = !1),
          i.releaseToken(m),
          m.loop)
        ) {
          try {
            m.loop.stop();
          } catch {}
          m.loop = null;
        }
      },
      _raycast(T, D, C, G) {
        if (m.downed) {
          ps.copy(m.pos).y += 0.24;
          ru.copy(m.headPos);
          if (!nM(T, D, ps, ru, 0.3, C, G)) return false;
          // Same low capsule and finishing rule. Its upper cap identifies
          // a head finish for the shooter's confirmation.
          G.part = G.point.y >= ru.y ? "weak" : "body";
          G.enemy = m;
          return true;
        }
        let j = !1;
        sM(T, D, m.headPos, human ? 0.19 : 0.155, C, G) &&
          ((G.part = "weak"), (G.enemy = m), (j = !0));
        if (human) {
          ps.set(m.pos.x, m.pos.y + 0.38, m.pos.z);
          ru.set(m.pos.x, m.pos.y + 1.36 - 0.5 * m.anim.crouch, m.pos.z);
          if (m.hang) {
            // legs straight down under it, the torso whichever way it hangs
            ps.y += m.hover;
            ru.copy(chestPos).lerp(ps, 0.08); // short of the shoulders, so a head thrown back is still a head
          }
          // A head sunk between the shoulders is still a head, unless the torso is well in front of it.
          const spared = m.hang && j ? 0.16 : 0;
          G.dist -= spared;
          if (nM(T, D, ps, ru, 0.33, C, G)) ((G.part = "body"), (G.enemy = m), (j = !0));
          else G.dist += spared;
          return j;
        }
        let N = Math.cos(m.yaw),
          Q = Math.sin(m.yaw),
          K = m.pos.y + ni.stand + m.sY.x - m.crouch;
        return (
          ps.set(m.pos.x - Q * 0.45, K + 0.03, m.pos.z - N * 0.45),
          ru.set(m.pos.x + Q * 0.47, K + 0.03, m.pos.z + N * 0.47),
          nM(T, D, ps, ru, 0.27, C, G) &&
            ((G.part = "body"), (G.enemy = m), (j = !0)),
          (ps.y = ru.y = m.pos.y + (K - m.pos.y) * 0.45),
          nM(T, D, ps, ru, 0.25, C, G) &&
            ((G.part = "body"), (G.enemy = m), (j = !0)),
          j
        );
      },
      _update(T) {
        bossMark.visible = m.alive && m.squadRole === "leader";
        if (m.lamp && bossMark.visible) r.color.setHex(m.lamp).multiplyScalar(2.2);
        bossMark.rotation.y += T * 2.4;
        m.shaken = dazed(m, s.time?.t ?? i.t);
        updateShield(T);
        if (m.cut) i.retire(m);
        else if (m.leaving) updateLift(T);
        else if (!m.alive) dropDead(T) || (human ? updateFallen(T) : U(T));
        else if (m.remote) updateRemote(T);
        else if (m.hang) updateHanging(T);
        else if (m.downed) {
          crawlDowned(T);
          poseDowned(T);
        } else if (charging()) updateCharging(T);
        else if (!m.hunt?.match.rules.state.over) {
          if ((s.time?.t ?? i.t) < (m.blindUntil || 0)) {
            m.dropTarget();
            if (m.hunt) { m.hunt.target = null; m.hunt.destination = null; }
            standBlind(T);
          } else updateAlive(T);
        }
      },
    };
  if (human) {
    m.human = true;
    m.weaponId = "m77";
    m.setWeapon = (weaponId) => {
      human.setWeapon(weaponId);
      m.weaponId = weaponId;
    };
    a.human = human;
  }
  function A(T, D, C, G, j) {
    let N = ni.side[D] * ni.footX,
      Q = ni.footZ[D],
      K = Math.cos(j),
      ie = Math.sin(j);
    return (T.set(C + N * K + Q * ie, 0, G - N * ie + Q * K), T);
  }
  function setGoal(point, force) {
    if (!safeGoal(m, point)) return;
    if (!force && m.hasGoal && m.goal.distanceToSquared(point) < 0.25) return;
    m.goal.copy(point);
    m.hasGoal = true;
    m.path = null;
  }

  // Blinded: it stops where it is and shakes. Nothing else of it goes on meanwhile.
  function standBlind(dt) {
    m.speed = m.prevSpeed = m.maxSpeed = m.yawRate = 0;
    if (!human || m.hunt?.distant) return;
    m.anim.sprint = false;
    m.anim.peek = m.anim.melee = 0;
    m.anim.stagger = Math.max(0, m.anim.stagger - dt * 3);
    m.throwT = Math.max(0, m.throwT - dt * 2.2);
    m.flare = Math.max(0, m.flare - dt * 3);
    H(dt);
    O(dt);
  }

  function followPath(speed) {
    speed *= paceLeft(m.shaken, BOUNTY.throwables.daze);
    if (!m.hasGoal) return true;
    if (m.goal.distanceToSquared(m.pos) < 0.45 ** 2) {
      m.hasGoal = false;
      return true;
    }
    if (!m.path && i.t >= m.nextPath && i.pathBudget.take(m)) {
      m.nextPath = i.t + Gt.replan;
      const path = s.physics.nav.findPath(m.pos, m.goal);
      m.path = path?.length ? path : null;
      m.wp = 0;
    }
    if (!m.path) return false;
    while (m.wp < m.path.length - 1 && m.path[m.wp].distanceToSquared(m.pos) < 0.5 ** 2) m.wp++;
    const wp = m.path[m.wp];
    if (ropeStep(m.pos, wp)) { // down or up a rope: at its other end
      m.pos.copy(wp);
      m.speed = m.maxSpeed = 0;
      return false;
    }
    const distance = wp.distanceTo(m.pos);
    if (m.wp === m.path.length - 1 && distance < 0.42) {
      m.hasGoal = false;
      return true;
    }
    m.wantYaw = m.moveYaw = Math.atan2(wp.x - m.pos.x, wp.z - m.pos.z);
    const strafe = m.mode === "engage";
    const turn = strafe ? 0 : Math.abs(Mm(m.moveYaw, m.yaw));
    m.maxSpeed = turn > 1.1 ? 0 : Math.min(speed * (1 - turn * 0.5), 0.4 + distance * 3.5);
    return false;
  }

  function strained() {
    return m.reloadLeft > 0 || m.hurtUntil > i.t || m.casualtyUntil > i.t ||
      m.squadRole === "leader" && m.hp < m.maxHp * 0.35;
  }

  function committedFlank() {
    if (m.squadOrder !== "flank" || !m.squadGoal || m.pos.distanceToSquared(m.squadGoal) <= 2.25) return false;
    return !(i.t < m.retryFlankAt && m.squadGoal.distanceToSquared(m.failedFlank) < 4);
  }

  function preferredPosition() {
    if (committedFlank() && !strained()) return m.squadGoal;
    const target = m.lastKnown;
    const dx = m.pos.x - target.x, dz = m.pos.z - target.z;
    const distance = Math.hypot(dx, dz) || 1;
    const aggressive = m.pressureUntil > i.t && m.squadOrder !== "suppress" && m.squadOrder !== "hold";
    let range = (m.rangeMin + m.rangeMax) / 2;
    if (aggressive || m.archetype === "scav") range = m.rangeMin + 1;
    if (m.archetype === "heavy") range = m.rangeMin + (aggressive ? 0 : 2);
    if (strained() || m.squadRole === "leader") range = m.rangeMax * 0.9;
    const advance = uo(distance - range, -5, 10);
    const side = m.peekSide * (m.archetype === "scav" ? 3.2 : 1.8);
    Io.set(m.pos.x + (-dx * advance + dz * side) / distance, m.pos.y,
      m.pos.z + (-dz * advance - dx * side) / distance);
    const point = groundPoint(s.physics, m.pos, Io, 1.5);
    if (safeGoal(m, point) && !atLadder(point, s.level?.ladders)) return point;
    return sidestepPoint(s.physics, m) || m.pos;
  }

  function moveToFiringPosition() {
    i.releaseToken(m);
    m.firePos.copy(preferredPosition());
    m.firePlayer.copy(m.lastKnown);
    setGoal(m.firePos, true);
    m.es = "move";
    m.esT = m.moveT = m.bursts = 0;
    m.nextPosition = i.t + 0.8;
  }

  function takeCover() {
    i.releaseToken(m);
    setGoal(m.coverPlan.hide, true);
    m.es = "toCover";
    m.esT = m.bursts = m.shots = 0;
  }

  function updateCover() {
    if (m.coverPlan || i.t < m.nextCover || !Number.isFinite(m.evidenceAt) || !i.coverBudget.take(m)) return;
    if (i.t > m.avoidUntil) m.avoidCover = null;
    m.nextCover = i.t + 0.65 + o() * 0.25;
    const preferred = preferredPosition();
    if (m.archetype === "heavy" && !strained() && !committedFlank() && m.pressureUntil <= i.t) {
      m.doorPost = [m.pos, preferred].find(point => doorwayPost(s.physics, m, point, s.level?.ladders))?.clone();
    } else m.doorPost = null;
    const plan = findNearbyCover(s.physics, s.level, m, i.list, preferred, strained());
    if (!plan && m.doorPost) {
      if (m.doorPost.distanceToSquared(m.pos) > 1) {
        setGoal(m.doorPost);
        m.es = "move";
      }
      return;
    }
    if (!plan || committedFlank() && !strained() &&
        plan.hide.distanceTo(m.squadGoal) > m.pos.distanceTo(m.squadGoal) - 1) return;
    m.coverPlan = plan;
    takeCover();
  }

  function startPeek() {
    const plan = m.coverPlan;
    if (!plan && !m.los) return false;
    const dx = m.lastKnown.x - m.pos.x, dz = m.lastKnown.z - m.pos.z;
    const distance = Math.hypot(dx, dz) || 1;
    const sign = plan?.sign || m.peekSide;
    Io.set(m.pos.x + dz * sign * 1.9 / distance, m.pos.y, m.pos.z - dx * sign * 1.9 / distance);
    const point = plan?.peek || groundPoint(s.physics, m.pos, Io);
    if (!safeGoal(m, point) || atLadder(point, s.level?.ladders)) return false;
    setGoal(point, true);
    m.peekStart.copy(m.pos);
    m.peekDirection = sign;
    m.peekSide = -sign;
    m.peekCount++;
    m.es = "peek";
    m.esT = m.bursts = 0;
    return true;
  }

  function investigate() {
    if (m.listening) return;
    if (m.searchAnchor.distanceToSquared(m.lastKnown) > 4) {
      m.searchAnchor.copy(m.lastKnown);
      m.searchLeg = 0;
      m.nextSearch = 0;
      m.hasGoal = false;
    }
    if (!m.hasGoal && i.t >= m.nextSearch) {
      const point = searchPoint(s.physics, m, m.searchLeg++, s.level?.ladders);
      if (point) setGoal(point, true);
      m.nextSearch = i.t + 0.65;
    }
    if (m.hasGoal) {
      const speed = m.pos.distanceToSquared(m.lastKnown) > 64 ? Gt.runSpeed : Gt.stalkSpeed;
      if (followPath(speed * m.speedMultiplier * m.pursuitMultiplier)) m.nextSearch = i.t + 0.55;
    } else {
      // Inspect the inside corner from this sector before taking another leg.
      m.wantYaw = Math.atan2(m.lastKnown.x - m.pos.x, m.lastKnown.z - m.pos.z);
    }
  }

  function beginFireWindup() {
    m.hasGoal = false;
    const duration = Math.max(m.bursts ? 0.12 : 0.28, Gt.telegraph * m.telegraphMultiplier);
    m.es = "tele";
    m.esT = duration;
    s.events.emit("enemy:telegraph", {
      enemy: m, type: "hound", time: duration, pos: m.pos,
    });
    return true;
  }

  function finishTravel() {
    wakeFeet();
    m.hunt.moving = false;
    m.hunt.footing = null; // it moves under physics now: the last travel node no longer joins it up
    m.path = null;
    m.hasGoal = false;
    m.modeSeen = null;
  }

  function wakeFeet() {
    if (!m.hunt.wakeFeet) return;
    for (let leg = 0; leg < b.length; leg++) A(b[leg].p, leg, m.pos.x, m.pos.z, m.yaw).y = m.pos.y;
    m.sw = -1;
    m.hunt.wakeFeet = false;
  }

  // Keep the on-screen rig animated during a strategic move. Occluded
  // operators need only their navigation position, heading and hit proxy.
  function updateTravel(dt) {
    const bot = m.hunt;
    if (!bot.moving) {
      i.releaseToken(m);
      m.path = m.coverPlan = null;
      m.hasGoal = false;
      m.es = "move";
      bot.motion = null;
      bot.moving = true;
    }
    const speed = bot.working ? 0 : bot.travelSpeed * paceLeft(m.shaken, BOUNTY.throwables.daze);
    advanceTravel(m, s.physics.nav, i.pathBudget, i.t, dt, speed);
    const rival = currentTarget(m, s.player);
    const aim = rival?.pos || (!m.speed && bot.watch);
    const facing = aim ? Math.atan2(aim.x - m.pos.x, aim.z - m.pos.z) : m.speed ? m.moveYaw : m.yaw;
    m.yaw += uo(Mm(facing, m.yaw), -Gt.turnRate * dt, Gt.turnRate * dt);
    m.tyaw = m.hyaw = 0;
    m.anim.melee = m.anim.peek = 0;
    m.anim.cover = Boolean(bot.hold && !m.speed);
    m.anim.crouch = m.anim.cover ? 1 : 0;
    m.anim.sprint = m.speed > 2.8;
    m.reloadLeft = Math.max(0, m.reloadLeft - dt);
    m.anim.reload = m.reloadLeft ? 1 - m.reloadLeft / m.reloadDuration : 0;
    m.anim.stagger = Math.max(0, m.anim.stagger - dt * 3);
    m.anim.interact = !bot.working ? 0 : bot.interact === "revive" || bot.interact === "take" || bot.interact === "pickup" ? 1 : 2;
    m.throwT = Math.max(0, m.throwT - dt * 2.2);
    m.flare = Math.max(0, m.flare - dt * 3);
    if (bot.distant) {
      if (human?.ground > 0) updateHumanShell(human, dt, m);
      a.group.rotation.y = m.yaw;
      m.headPos.copy(m.pos).y += human ? 1.6 : ni.stand + 0.3;
      m.sensor.copy(m.headPos);
      bot.wakeFeet = true;
      if (human) human.drawn = 0; // out of sight a gun just changes
    } else {
      wakeFeet();
      H(dt);
      O(dt);
    }
  }

  // Somebody else's body: another player's own, or on a guest's page a unit the host runs
  // (src/net/match-link.js). Where it is and how it stands come from their reports, laid over
  // time by `remote.drive`; this side only moves the rig. Until the first report it is not there.
  // Downed, a hunter drags itself away from its shooter: straight back if the way is clear, else
  // to one side. It stops once that spot can no longer see it, or after CRAWL.reach metres.
  function crawlDowned(dt) {
    const plan = m.crawl;
    m.speed = 0;
    if (!plan || plan.left <= 0 || m.hunt?.match.rules.state.over) return;
    plan.check -= dt;
    if (plan.check <= 0) {
      plan.check = CRAWL.every;
      ps.copy(m.pos).y += 0.35;
      ru.copy(plan.from).y += 1.5;
      if (!s.physics.lineOfSight(ru, ps)) return void (plan.left = 0); // behind something: far enough
      const away = Math.atan2(m.pos.x - plan.from.x, m.pos.z - plan.from.z);
      plan.go = false;
      for (const turn of CRAWL.turns) {
        const yaw = away + turn;
        ru.set(Math.sin(yaw), 0, Math.cos(yaw));
        if (s.physics.raycast(ps, ru, CRAWL.probe)) continue; // a wall
        const floor = s.physics.groundHeight(m.pos.x + ru.x * CRAWL.probe, m.pos.z + ru.z * CRAWL.probe, m.pos.y + 0.5);
        if (!Number.isFinite(floor) || Math.abs(floor - m.pos.y) > CRAWL.rise) continue; // a drop or a ledge
        plan.yaw = yaw;
        plan.go = true;
        break;
      }
      if (!plan.go) return void (plan.left = 0); // boxed in
    }
    if (!plan.go) return;
    const pace = m.hunt?.match.config.downed.crawlSpeed || 1, step = pace * dt;
    const x = m.pos.x + Math.sin(plan.yaw) * step, z = m.pos.z + Math.cos(plan.yaw) * step;
    const floor = s.physics.groundHeight(x, z, m.pos.y + 0.5);
    if (!Number.isFinite(floor) || Math.abs(floor - m.pos.y) > CRAWL.rise) return void (plan.check = 0);
    m.pos.set(x, floor, z);
    plan.left -= step;
    m.speed = pace;
    m.yaw += Mm(plan.yaw, m.yaw) * Math.min(1, dt * 4); // it turns to face the way it crawls
    m.fwd.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
  }

  // Even a stationary or remote casualty needs its full fall and breathing
  // cycle. Keep the downed target proxy independent of the visual transition.
  function poseDowned(dt) {
    a.group.rotation.y = m.yaw;
    if (human) updateHumanShell(human, dt, m);
    m.headPos.copy(m.pos).y += 0.55;
    m.sensor.copy(m.headPos);
  }

  let drawIn = 0;
  function updateRemote(dt) {
    const x = m.pos.x, z = m.pos.z, yaw = m.yaw;
    const here = m.remote.drive(m, dt);
    if (m.absent !== !here) {
      m.absent = !here;
      a.group.visible = here;
    }
    if (!here) return;
    if (m.hang) return updateHanging(dt);
    const dx = m.pos.x - x, dz = m.pos.z - z;
    m.speed = dt > 0 ? Math.min(8, Math.hypot(dx, dz) / dt) : 0;
    if (m.speed > 0.2) m.moveYaw = Math.atan2(dx, dz);
    m.yawRate = dt > 0 ? uo(Mm(m.yaw, yaw) / dt, -8, 8) : 0;
    m.tyaw = m.hyaw = 0;
    m.anim.melee = m.anim.peek = 0;
    m.anim.cover = false;
    m.anim.stagger = Math.max(0, m.anim.stagger - dt * 3);
    m.throwT = Math.max(0, m.throwT - dt * 2.2);
    m.flare = Math.max(0, m.flare - dt * 3);
    m.fwd.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    if (m.downed) return poseDowned(dt);
    // Its plans are made on another page, so nobody here says how much of it to animate but this.
    if (m.hunt && (drawIn -= dt) <= 0) {
      drawIn = 0.25;
      m.hunt.distant = !worthDrawing(s, m);
    }
    if (m.hunt?.distant) {
      if (human?.ground > 0) updateHumanShell(human, dt, m);
      a.group.rotation.y = m.yaw;
      m.headPos.copy(m.pos).y += human ? 1.6 : ni.stand + 0.3;
      m.hunt.wakeFeet = true;
      if (human) human.drawn = 0;
    } else {
      if (m.hunt) wakeFeet();
      H(dt);
      O(dt);
    }
    m.sensor.copy(m.headPos);
  }

  function updateAlive(T) {
    const D = currentTarget(m, s.player);
    m.fwd.set(Math.sin(m.yaw + m.hyaw), 0, Math.cos(m.yaw + m.hyaw));
    m.sensor.copy(m.headPos);
    const bot = m.hunt;
    if (bot && (bot.distant || m.hunter || !D || bot.returning)) {
      if (bot.tracked) bot.tracked = null;
      updateTravel(T);
      return;
    }
    i.think(m, T, 0.35);
    if (bot?.moving) finishTravel();
    // Let a strafing bot outrun Boss aim during a burst. Start on target
    // when acquiring a new sight line, then follow with a short delay.
    if (bot && m.archetype === "boss" && D.hunter && !D.remote && m.los) {
      const aim = bot.tracking ??= new Vector3();
      if (bot.tracked !== D) aim.copy(D.pos);
      else aim.lerp(D.pos, T / (Gt.bossBotTrackingTime + T));
      bot.tracked = D;
    } else if (bot?.tracked) bot.tracked = null;
    if (bot && m.hasGoal && !safeGoal(m, m.goal)) {
      m.hasGoal = false;
      m.path = null;
    }
    if (bot && m.coverPlan && (!safeGoal(m, m.coverPlan.hide) ||
        m.coverPlan.peek && !safeGoal(m, m.coverPlan.peek))) {
      m.coverPlan = null;
      m.es = "move";
    }
    m.reloadLeft = Math.max(0, m.reloadLeft - T);
    m.anim.stagger = Math.max(0, m.anim.stagger - 3 * T);
    m.wantYaw = m.yaw;
    m.maxSpeed = 0;
    m.cool -= T;
    m.lungeCd -= T;
    if (m.mode !== m.modeSeen) {
      m.modeSeen = m.mode;
      m.hasGoal = false;
      m.path = m.coverPlan = null;
      m.waitT = 0;
      m.searchAnchor.set(Infinity, Infinity, Infinity);
      i.releaseToken(m);
      m.es = "move";
      if (m.mode === "engage") moveToFiringPosition();
    }
    const canFight = m.archetype && !m.los ? D?.alive &&
      m.pos.distanceToSquared(m.lastKnown) < m.pursuitRange ** 2 : i.inCombatRange(m);
    if ((!canFight || !m.los || m.hurtUntil > i.t) && ["tele", "burst", "wind", "lunge"].includes(m.es)) {
      i.releaseToken(m);
      m.es = "move";
      m.esT = m.shots = m.bursts = 0;
      if (m.coverPlan) takeCover();
    }
    let G = null, j = null, N = 0, Q = false;
    // Decisions turn toward confirmed observations between sensor samples.
    const K = Math.hypot(m.lastKnown.x - m.pos.x, m.lastKnown.z - m.pos.z);
    if (m.mode === "patrol") {
      if (m.hasGoal) followPath(Gt.patrolSpeed * m.speedMultiplier) && (m.waitT = 1.5 + o() * 3);
      else if (((m.waitT -= T), m.waitT <= 0))
        if (m.patrolLine)
          ((m.patrolI = (m.patrolI + 1) % m.patrolLine.length),
            setGoal(m.patrolLine[m.patrolI], !0));
        else {
          const angle = o() * 2 * Math.PI, radius = Math.sqrt(o()) * m.patrolR;
          Io.set(m.home.x + Math.cos(angle) * radius, m.home.y, m.home.z + Math.sin(angle) * radius);
          const point = groundPoint(s.physics, m.pos, Io);
          if (safeGoal(m, point) && !atLadder(point, s.level?.ladders)) setGoal(point, true);
          else m.waitT = 1;
        }
    } else if (m.mode === "investigate" || m.mode === "search" || !canFight ||
        !m.los && m.noSeeT > 0.35 && !m.coverPlan && !committedFlank()) {
      j = m.listening ? null : m.lastKnown;
      investigate();
    } else if (D) {
      G = j = m.lastKnown;
      let I = Math.atan2(G.x - m.pos.x, G.z - m.pos.z);
      if (!["wind", "lunge", "recover"].includes(m.es)) {
        if (m.coverPlan && m.lastEye.distanceToSquared(m.coverPlan.threat) > 25) {
          m.coverPlan = null;
          moveToFiringPosition();
        }
        if (!["tele", "burst"].includes(m.es) || strained()) updateCover();
        if (strained() && m.coverPlan && !["toCover", "hidden"].includes(m.es)) takeCover();
      }
      switch (
        ((m.es === "move" || m.es === "aim" || m.es === "cool") &&
          m.los && !m.reloadLeft && m.hurtUntil <= i.t && K < Gt.lungeRange &&
          m.lungeCd <= 0 && D.alive &&
          canMeleePlayer(m.pos, D, s.physics, Gt.lungeRange) &&
          ((m.es = "wind"),
          (m.esT = Gt.lungeTelegraph),
          i.releaseToken(m),
          s.events.emit("enemy:telegraph", {
            enemy: m,
            type: "hound",
            time: Gt.lungeTelegraph,
            pos: m.pos,
            melee: !0,
          })),
        m.es)
      ) {
        case "toCover":
          if (followPath(Gt.runSpeed * m.speedMultiplier)) {
            m.es = "hidden";
            m.esT = 0.45 + o() * 0.3;
          }
          break;
        case "hidden":
          m.esT -= T;
          if (m.esT <= 0 && m.reloadLeft <= 0 && m.hurtUntil <= i.t && m.casualtyUntil <= i.t) {
            if (!m.coverPlan.peek || m.coverPlan.cycles >= 2 || m.coverPlan.cycles && m.pressureUntil > i.t) {
              m.avoidCover = m.coverPlan.hide;
              m.avoidUntil = i.t + 2.4;
              m.coverPlan = null;
              m.nextCover = i.t;
              moveToFiringPosition();
            } else startPeek();
          }
          break;
        case "move": {
          m.moveT += T;
          const arrived = followPath(Gt.runSpeed * m.speedMultiplier * m.pursuitMultiplier);
          const flank = committedFlank() && !strained();
          const pressing = m.pressureUntil > i.t && m.squadOrder !== "suppress" && m.squadOrder !== "hold" && K > m.rangeMin + 2;
          const advancing = (m.archetype === "scav" || m.archetype === "heavy") && K > m.rangeMin + 3;
          const retreating = m.squadRole === "leader" && m.hp < m.maxHp * 0.35 && K < m.rangeMax * 0.8;
          const approachingPost = m.doorPost && m.doorPost.distanceToSquared(m.pos) > 1;
          const holdFireUntilArrival = flank || retreating || approachingPost;
          const movingBound = pressing || strained() || advancing;
          const readyToStop = arrived || !holdFireUntilArrival && (!movingBound || m.moveT > (advancing ? 0.38 : 1.2));
          if (m.los && !m.reloadLeft && m.hurtUntil <= i.t && K < m.fireRange &&
              readyToStop && m.moveT > 0.12) {
            m.es = "aim";
            m.esT = 0;
            m.hasGoal = false;
          } else if (arrived && !m.los && !flank) investigate();
          else if (i.t >= m.nextPosition && (arrived || m.lastKnown.distanceToSquared(m.firePlayer) > 25)) moveToFiringPosition();
          break;
        }
        case "peek": {
          m.esT += T;
          const arrived = followPath(Gt.runSpeed * m.speedMultiplier * 0.9);
          if (arrived || !m.coverPlan && m.pos.distanceToSquared(m.peekStart) >= 0.65 ** 2) {
            m.es = "aim";
            m.esT = 0;
            m.hasGoal = false;
          } else if (m.esT > 2.5 && m.coverPlan) takeCover();
          break;
        }
        case "aim":
        case "cool": {
          m.esT += T;
          if (m.los && m.squadOrder !== "hold" && !m.reloadLeft && !m.hunt?.toss && m.hurtUntil <= i.t && m.cool <= 0 &&
              Math.abs(Mm(I - m.yaw, m.tyaw)) < 0.16 && i.requestToken(m)) beginFireWindup();
          else if (m.coverPlan && (!m.los && m.esT > 0.35 || m.esT > 1.5)) {
            m.coverPlan.cycles++;
            takeCover();
          } else if (!m.coverPlan && (m.reloadLeft || m.esT > 0.8)) moveToFiringPosition();
          break;
        }
        case "tele":
          m.esT -= T;
          m.flare = Math.min(1, m.flare + T * 5);
          N = 0.05;
          if (m.esT <= 0) {
            m.es = "burst";
            m.shots = m.burstCount;
            m.esT = 0;
          }
          break;
        case "burst": {
          m.esT -= T;
          m.flare = 1;
          N = 0.05;
          if (m.esT > 0) break;
          if (!fireShot(D)) {
            m.laneBlockedUntil = i.t + 0.6;
            i.releaseToken(m);
            m.bursts = 0;
            if (m.coverPlan) takeCover();
            else moveToFiringPosition();
            break;
          }
          m.esT = m.burstGap || Gt.burstGap;
          m.lastFiredAt = i.t;
          m.roundsUsed++;
          if (m.roundsUsed >= m.burstCount * 3) {
            m.roundsUsed = 0;
            m.reloadDuration = m.archetype === "heavy" ? 2.2 : 1.65;
            m.reloadLeft = m.reloadDuration;
          }
          if (--m.shots > 0 && !m.reloadLeft) break;
          i.releaseToken(m);
          m.cool = (Gt.cooldown[0] + o() * (Gt.cooldown[1] - Gt.cooldown[0])) * m.cooldownMultiplier;
          m.bursts++;
          if (m.coverPlan) {
            m.coverPlan.cycles++;
            takeCover();
          } else if (m.reloadLeft || committedFlank() || m.pressureUntil > i.t || strained() ||
              m.archetype === "scav" && K > m.rangeMin + 3 || m.archetype === "heavy" && !m.doorPost) moveToFiringPosition();
          else if (m.doorPost || m.squadOrder === "suppress" && m.bursts < m.burstChain) {
            m.es = "cool";
            m.esT = 0;
          } else if (!startPeek()) moveToFiringPosition();
          break;
        }
        case "wind": {
          ((m.wantYaw = I),
            (m.esT -= T),
            (N = 0.16),
            (m.sP.v += 3 * T),
            m.esT <= 0 &&
              ((m.es = "lunge"),
              (m.esT = 0.36),
              (m.speed = Gt.lungeSpeed),
              (m.yaw = I)));
          break;
        }
        case "lunge": {
          ((Q = !0),
            (m.esT -= T),
            (m.wantYaw = I),
            (m.maxSpeed = Gt.lungeSpeed),
            (m.speed = Gt.lungeSpeed),
            K < 1.35 &&
              canMeleePlayer(m.pos, D, s.physics) &&
              D.alive &&
              (D.damage(Gt.lungeDamage * m.damageMultiplier, m.pos, null, "body", m),
              s.events.emit("enemy:melee", {
                enemy: m,
                pos: m.pos,
              }),
              (m.esT = 0),
              (m.sP.v -= 4)),
            m.esT <= 0 &&
              ((m.es = "recover"),
              (m.esT = 0.55),
              (m.lungeCd = Gt.lungeCooldown),
              (m.speed *= 0.3)));
          break;
        }
        case "recover": {
          ((m.esT -= T), (m.wantYaw = I), m.esT <= 0 && moveToFiringPosition());
          break;
        }
      }
    }
    if (G) m.wantYaw = Math.atan2(G.x - m.pos.x, G.z - m.pos.z);
    let ie = Mm(m.wantYaw, m.yaw),
      F = uo(ie * 6, -Gt.turnRate, Gt.turnRate) * (Q ? 2 : 1);
    ((m.yawRate += (F - m.yawRate) * (1 - Math.exp(-10 * T))),
      (m.yaw += m.yawRate * T));
    let X = m.maxSpeed > m.speed ? Gt.accel : -Gt.accel * 1.4;
    ((m.prevSpeed = m.speed),
      (m.speed = Q ? m.speed : uo(m.speed + X * T, 0, Math.max(m.maxSpeed, 0))),
      !Q && X < 0 && m.speed < m.maxSpeed && (m.speed = m.maxSpeed));
    const beforeX = m.pos.x, beforeZ = m.pos.z;
    const movementYaw = m.mode === "engage" && !Q && m.path && m.maxSpeed > 0 ? m.moveYaw : m.yaw;
    let ne = Math.sin(movementYaw),
      re = Math.cos(movementYaw);
    for (let I of i.list) {
      if (
        I === m ||
        I.type !== "hound" ||
        !I.alive ||
        Math.abs(I.pos.y - m.pos.y) > 0.9
      )
        continue;
      let se = m.pos.x - I.pos.x,
        ae = m.pos.z - I.pos.z,
        k = Math.hypot(se, ae);
      if (k < 1.7 && m.hasGoal && I.hasGoal && m.path && I.path &&
          m.path[m.wp].distanceToSquared(I.path[I.wp]) < 1.5 ** 2) {
        const sameDirection = Math.cos(m.moveYaw - I.moveYaw) > 0;
        if (sameDirection ? se * ne + ae * re < 0 : m.id > I.id) m.speed *= 0.35;
      }
      if (k <= 0.001) m.push.x += (m.id < I.id ? -1 : 1) * T * 10;
      if (k < 1.7 && k > 0.001) {
        let ce = ((1.7 - k) * 2.2) / k;
        ((m.push.x += se * ce * T * 6), (m.push.z += ae * ce * T * 6));
      }
    }
    if (m.los && D && !Q && K < 1.25 && K > 0.001 && Math.abs(D.pos.y - m.pos.y) < 0.9) {
      let I = ((1.25 - K) * 3) / K;
      ((m.push.x += (m.pos.x - D.pos.x) * I * T * 6),
        (m.push.z += (m.pos.z - D.pos.z) * I * T * 6));
    }
    m.push.multiplyScalar(Math.exp(-5 * T));
    let $ = m.pos.x + (ne * m.speed + m.push.x) * T,
      ue = m.pos.z + (re * m.speed + m.push.z) * T,
      me = s.physics.nav;
    if (((m.feelT -= T), m.feelT <= 0 && m.speed > 0.3)) {
      ((m.feelT = 0.12),
        Io.set(m.pos.x, m.pos.y + 0.55, m.pos.z),
        Po.set(ne, 0, re));
      let I = s.physics.raycast(Io, Po, 0.75 + m.speed * 0.12);
      m.blocked = !!I;
    } else m.speed <= 0.3 && (m.blocked = !1);
    (((($ !== m.pos.x || ue !== m.pos.z) && me.isWalkable && !me.isWalkable($, ue, m.pos.y)) ||
      (m.blocked && !Q) ||
      (m.blocked && Q && m.esT < 0.3)) &&
      (m.blocked
        ? (($ = m.pos.x + m.push.x * T),
          (ue = m.pos.z + m.push.z * T),
          (m.yawRate += (m.phase > 3.14 ? 1 : -1) * 4 * T))
        : me.isWalkable($, m.pos.z, m.pos.y)
          ? (ue = m.pos.z)
          : me.isWalkable(m.pos.x, ue, m.pos.y)
            ? ($ = m.pos.x)
            : (($ = m.pos.x), (ue = m.pos.z)),
      (m.speed *= 0.6)),
      (s.physics.moveCapsule && Math.hypot($ - m.pos.x, ue - m.pos.z) > 1e-6 &&
        (ps.copy(m.pos),
        ru.set(($ - m.pos.x) / T, 0, (ue - m.pos.z) / T),
        s.physics.moveCapsule(ps, ru, T, 0.32, 1.75, true),

        ($ = ps.x),
        (ue = ps.z))),
      (m.pos.x = $),
      (m.pos.z = ue),
      (m.pos.y += (() => {
        const floor = s.physics.groundHeight($, ue, m.pos.y + 0.4);
        return Number.isFinite(floor) && floor > m.pos.y - 0.65
          ? (floor - m.pos.y) * (1 - Math.exp(-18 * T))
          : 0;
      })()),
      (m.speed = Math.min(m.speed, Math.hypot(m.pos.x - beforeX, m.pos.z - beforeZ) / T)),
      H(T),
      (m.crouch += (N - m.crouch) * (1 - Math.exp(-12 * T))));
    if (movementStalled(m, T, m.hasGoal && (m.maxSpeed > 0 || !m.path))) {
      m.path = null;
      if (m.stalls >= 2) {
        const escape = sidestepPoint(s.physics, m);
        if (committedFlank()) {
          m.failedFlank.copy(m.squadGoal);
          m.retryFlankAt = i.t + 3;
        }
        if (m.coverPlan) {
          m.avoidCover = m.coverPlan.hide;
          m.avoidUntil = i.t + 2.4;
        }
        m.coverPlan = null;
        m.es = "move";
        m.hasGoal = false;
        m.nextCover = i.t + 1.2;
        m.stalls = 0;
        if (escape) setGoal(escape, true);
      }
    }
    m.aimMotion += (m.speed - m.aimMotion) * (1 - Math.exp(-3 * T));
    m.anim.cover = m.es === "hidden" || !!m.coverPlan && m.es === "toCover" &&
      m.pos.distanceToSquared(m.coverPlan.hide) < 0.7 ** 2;
    m.anim.crouch += ((m.anim.cover ? 1 : 0) - m.anim.crouch) * (1 - Math.exp(-12 * T));
    m.anim.peek = m.es === "peek" || m.coverPlan && ["aim", "tele", "burst"].includes(m.es) ? m.peekDirection : 0;
    m.anim.sprint = !m.anim.cover && m.speed > 2.8;
    m.anim.reload = m.reloadLeft ? Math.max(0.001, 1 - m.reloadLeft / m.reloadDuration) : 0;
    m.anim.melee = m.es === "wind" ? 1 - m.esT / Gt.lungeTelegraph :
      m.es === "lunge" ? 1 : m.es === "recover" ? m.esT / 0.55 : 0;
    // a grenade leaving the hand (src/enemies/hunter-bots.js); the rig times the arm from its start
    m.throwT = Math.max(0, (m.throwT || 0) - T * 2.2);
    if (m.anim.interact) m.anim.interact = 0; // it stopped working to fight
    let ee = Math.cos(m.yaw),
      B = Math.sin(m.yaw),
      P = 0,
      V = 0,
      Y = 0,
      L = 0.05,
      Z = m.pos.y + ni.stand + m.sY.x - m.crouch;
    if (G) {
      let I = m.lastEye.x - m.pos.x,
        se = m.lastEye.z - m.pos.z,
        ae = m.lastEye.y - (Z + 0.25);
      ((P = Math.atan2(I * ee - se * B, I * B + se * ee)),
        (V = uo(Math.atan2(-ae, Math.hypot(I, se)), -0.9, 0.35)));
    } else ((m.scan += T * 0.5), (P = Math.sin(m.scan * 0.9 + m.phase) * 1.1));
    if (j) {
      let I = m.lastEye.x - m.pos.x,
        se = m.lastEye.z - m.pos.z,
        ae = m.lastEye.y - (Z + 0.2);
      ((Y = uo(Math.atan2(I * ee - se * B, I * B + se * ee), -1.2, 1.2)),
        (L = uo(Math.atan2(-ae, Math.hypot(I, se)), -0.6, 0.5)));
    } else
      Y = Math.sin(i.t * 0.7 + m.phase) * 0.5 + uo(m.yawRate * 0.25, -0.6, 0.6);
    let J = uo(4.5 * T, 0, 1);
    ((m.tyaw += uo(Mm(P, m.tyaw), -J, J)),
      (m.tpitch += (V - m.tpitch) * (1 - Math.exp(-10 * T))));
    if (human) {
      const turn = recenterOperatorYaw(m.yaw, m.tyaw, operatorTurretLimit(human.aim));
      // Body + turret yaw is preserved, so tracking and live muzzle direction
      // stay aligned while the feet absorb an otherwise impossible torso twist.
      m.yaw = turn.yaw;
      m.tyaw = turn.turretYaw;
    }
    let oe = 1 - Math.exp(-7 * T);
    ((m.hyaw += (Y - m.hyaw) * oe), (m.hpitch += (L - m.hpitch) * oe), O(T));
    let fe = (i.t * (m.mode === "patrol" ? 0.8 : 2.2) + m.phase) % 1;
    l.beacon.scale.setScalar(fe < 0.12 || (fe > 0.22 && fe < 0.3) ? 1 : 1e-4);
    let le = m.mode === "engage" ? NC : _m,
      R = 1 + m.flare * 3.5;
    for (let I = 0; I < 3; I++)
      m.lensC[I] += (le[I] - m.lensC[I]) * (1 - Math.exp(-8 * T));
    (r.color.setRGB(m.lensC[0] * R, m.lensC[1] * R, m.lensC[2] * R),
      (m.flare = Math.max(0, m.flare - T * 2)),
      m.hp < (m.maxHp || Gt.hp) * Gt.smokeBelow &&
        ((m.smokeT -= T),
        m.smokeT <= 0 &&
          ((m.smokeT = 0.2),
          ps.set(m.pos.x - ne * 0.3, Z + 0.2, m.pos.z - re * 0.3),
          s.fx.smoke(ps, {
            size: 0.35,
            life: 1.3,
            color: 2303272,
            rise: 0.9,
          }),
          o() < 0.2 && s.fx.sparks(ps, jv, 3))),
      m.loop &&
        (m.loop.setPos(m.pos),
        m.loop.setGain(
          uo(0.12 + m.speed * 0.12 + Math.abs(m.yawRate) * 0.1, 0, 0.8),
        ),
        m.loop.setPitch(0.8 + m.speed * 0.08)));
  }
  function fireShot(T, baseDamage = Gt.shotDamage, spreadScale = 1) {
    let D = Math.cos(m.yaw + m.tyaw),
      C = Math.sin(m.yaw + m.tyaw);
    if (human) {
      O(0);
      const flash = human.rifle.getObjectByName("human-muzzle-flash");
      if (flash) flash.getWorldPosition(Io);
      else Io.set(m.pos.x + C * 0.7, m.pos.y + 1.3, m.pos.z + D * 0.7);
    } else {
      Io.setFromMatrixPosition(l.gun.matrixWorld);
      if (Io.lengthSq() < 1e-6 || Math.abs(Io.x - m.pos.x) > 2)
        Io.set(m.pos.x, m.pos.y + ni.stand + 0.25, m.pos.z);
    }
    m.muzzle.copy(Io);
    if (!T || !i.inFireRange(m) || !visibleAimPoint(s.physics, m.sensor, m.muzzle, m.yaw + m.tyaw, T, Vf)) return false;
    if (m.hunt?.tracked === T) {
      Vf.x = m.hunt.tracking.x;
      Vf.z = m.hunt.tracking.z;
    }
    Po.copy(Vf).sub(m.muzzle).normalize();
    // Close-range units track bot movement more tightly than their base spread.
    if (m.hunt && !m.hunter && T.hunter && !T.remote) {
      if (m.archetype === "heavy") spreadScale *= 0.58;
      if (m.archetype === "scav") spreadScale *= 0.48;
    }
    // A reply to a far shot (enemies.js `alarm`) reaches past the squad's watch, and scatters.
    if (m.reply && m.muzzle.distanceToSquared(Vf) > m.watch ** 2) spreadScale *= m.reply.spread;
    spreadScale *= 1 + BOUNTY.throwables.daze.sway * m.shaken;
    const G = spreadScale * enemyShotSpread(m, T, m.muzzle.distanceTo(Vf), T === s.player ? i.playerSpeed : T.speed || 0, Gt);
    ((Po.x += (o() - 0.5) * 2 * G),
      (Po.y += (o() - 0.5) * 2 * G),
      (Po.z += (o() - 0.5) * 2 * G),
      Po.normalize());

    const pellets = m.issuedWeapon?.pellets || 1;
    const damage = baseDamage * m.damageMultiplier / pellets;
    if (pellets > 1) pelletRotation.setFromUnitVectors(gunForward, Po);
    for (let pellet = 0; pellet < pellets; pellet++) {
      const dir = pellets > 1 ? sampleShotDirection(pelletDirection, m.issuedWeapon.pelletCone, o, pelletRotation) : Po;
      const wall = s.physics.raycast(m.muzzle, dir, m.fireRange);
      const limit = wall?.dist ?? m.fireRange;
      const hit = s.combat.enemyShot(m.muzzle, dir, { damage, range: m.fireRange, shooter: m, worldHit: wall ?? null });
      eM.copy(m.muzzle).addScaledVector(dir, hit ? Math.min(limit, m.muzzle.distanceTo(Vf)) : limit);
      s.fx.tracer(m.muzzle, eM, { color: 16760944, speed: 260, width: 0.035 });
    }
    (s.fx.muzzleFlash(m.muzzle, Po, {
        scale: 0.9,
      }),
      s.render &&
        s.render.lightPool &&
        s.render.lightPool.flash(m.muzzle, 16756832, 22, 7, 0.05),
      s.events.emit("enemy:fire", {
        enemy: m,
        pos: m.muzzle,
        dir: Po,
        type: "hound",
      }),
      (m.sP.v += 1.1),
      (m.sY.v -= 0.25));
    return true;
  }
  function H(T) {
    let D = Math.sin(m.yaw) * m.speed + m.push.x,
      C = Math.cos(m.yaw) * m.speed + m.push.z,
      G = m.speed > 0.15 || Math.abs(m.yawRate) > 0.25;
    if (m.sw < 0) {
      m.idleT = G ? 0 : m.idleT + T;
      let j = m.speed + Math.abs(m.yawRate) * 0.5,
        N = uo(0.27 - j * 0.026, 0.14, 0.27),
        Q = -1,
        K = 0;
      for (let F = 0; F < 2; F++) {
        let X = 0;
        for (let ne of wm[F]) {
          A(ps, ne, m.pos.x + D * N, m.pos.z + C * N, m.yaw + m.yawRate * N);
          let re = Math.hypot(ps.x - b[ne].p.x, ps.z - b[ne].p.z);
          re > X && (X = re);
        }
        (F !== m.lastPair && (X *= 1.25), X > K && ((K = X), (Q = F)));
      }
      let ie = G ? 0.09 : m.idleT > 0.25 ? 0.035 : 1e9;
      if (Q >= 0 && K > ie) {
        ((m.sw = Q),
          (m.swT = 0),
          (m.swDur = N),
          (m.lift = 0.065 + Math.min(0.09, j * 0.02)));
        for (let F of wm[Q]) {
          let X = b[F];
          (X.from.copy(X.p),
            A(
              X.to,
              F,
              m.pos.x + D * N * 1.5,
              m.pos.z + C * N * 1.5,
              m.yaw + m.yawRate * N * 1.5,
            ),
            (X.to.y = s.physics.groundHeight(X.to.x, X.to.z, m.pos.y + 0.6)));
          if (!Number.isFinite(X.to.y)) X.to.y = m.pos.y;
        }
      }
    } else {
      m.swT += T / m.swDur;
      let j = m.swT >= 1 ? 1 : m.swT,
        N = j * j * (3 - 2 * j);
      for (let Q of wm[m.sw]) {
        let K = b[Q];
        // Ease off and onto the floor with the same curve as the swing.
        // The quadruped tucks each lifted foot outward past its planted pair.
        const lift = Math.sin(Math.PI * N) * m.lift;
        K.p.lerpVectors(K.from, K.to, N);
        K.p.y += lift;
        if (!human) {
          K.p.x += Math.cos(m.yaw) * ni.side[Q] * lift * 0.42;
          K.p.z -= Math.sin(m.yaw) * ni.side[Q] * lift * 0.42;
        }
      }
      if (m.swT >= 1) {
        let Q = b[wm[m.sw][0]];
        (!human && s.events.emit("enemy:step", {
          pos: Q.p,
          type: "hound",
          enemy: m,
          speed: m.speed,
        }),
          (m.sY.v -= 0.12 + m.speed * 0.03),
          (m.lastPair = m.sw),
          (m.sw = -1));
      }
    }
  }
  function O(T) {
    let D = Math.cos(m.yaw),
      C = Math.sin(m.yaw),
      G = (b[0].p.y + b[1].p.y) * 0.5,
      j = (b[2].p.y + b[3].p.y) * 0.5,
      N = (b[0].p.y + b[2].p.y) * 0.5,
      Q = (b[1].p.y + b[3].p.y) * 0.5,
      K = (G + j) * 0.5 - m.pos.y,
      ie = T > 0 ? (m.speed - m.prevSpeed) / T : 0,
      F = Math.atan2(j - G, 0.8) * 0.6 + uo(ie * 0.006, -0.07, 0.07),
      X =
        Math.atan2(N - Q, 0.55) * 0.6 +
        uo(m.yawRate * m.speed * 0.02, -0.12, 0.12),
      ne = K * 0.45 - Math.min(0.05, m.speed * 0.011);
    (m.alive || ((F = m.diePitch), (X = m.dieRoll), (ne = 0)),
      m.alive &&
        (xa(m.sY, ne, 160, 17, T),
        xa(m.sP, F, 130, 15, T),
        xa(m.sR, X, 130, 15, T),
        xa(m.sL, 0, 110, 13, T)));
    let re = m.alive ? Math.sin(i.t * 1.7 + m.phase) * 0.004 : 0,
      $ = m.sL.x,
      ue = ni.stand + m.sY.x - m.crouch + re,
      me = m.sP.x,
      ee = m.sR.x;
    ((a.group.rotation.y = m.yaw),
      l.body.position.set($, ue, 0),
      l.body.rotation.set(me, 0, ee),
      (l.turret.rotation.y = m.tyaw),
      (l.gun.rotation.x = m.tpitch - me * 0.5),
      l.head.rotation.set(m.hpitch, m.hyaw, 0),
      xa(m.sA, uo(-ie * 0.03 - me, -0.6, 0.6), 60, 5, T),
      xa(m.sA2, uo(m.yawRate * 0.12 - ee, -0.6, 0.6), 60, 5, T),
      l.antenna.rotation.set(m.sA.x, 0, m.sA2.x));
    let B = Math.cos(me),
      P = Math.sin(me),
      V = Math.cos(ee),
      Y = Math.sin(ee);
    for (let L = 0; L < 4; L++) {
      let Z = b[L].p,
        J = Z.x - m.pos.x,
        oe = Z.y + ni.footR * 0.6 - m.pos.y,
        fe = Z.z - m.pos.z,
        le = J * D - fe * C - $,
        R = oe - ue,
        I = J * C + fe * D,
        se = R * B + I * P,
        ae = -R * P + I * B,
        k = le * V + se * Y,
        ce = -le * Y + se * V;
      (q_(
        bm,
        k - ni.side[L] * ni.hipX,
        ce - ni.hipY,
        ae - ni.fore[L] * ni.hipZ,
        ni.side[L],
        ni.l0,
        ni.L1,
        ni.L2 - ni.footR * 0.6,
      ),
        (c[L].rotation.z = bm.abd),
        (u[L].rotation.x = bm.hip),
        (h[L].rotation.x = bm.knee));
    }
    a.group.updateMatrixWorld(true);
    if (human) {
      // The biped and quadruped have independent gait clocks. Contact
      // alternates at phase 0 and 0.5, including on remote bodies.
      const left = human.phase < .5;
      updateHumanShell(human, T, m);
      if (m.alive && !m.downed && left !== (human.phase < .5) && human.moveW > .2)
        s.events.emit("enemy:step", { enemy: m, type: m.type, pos: m.pos, speed: m.speed });
      m.headPos.set(m.pos.x, m.pos.y + human.headHeight, m.pos.z);
    } else m.headPos.setFromMatrixPosition(l.head.matrixWorld);
  }
  function q(cause, killer = null, headshot = false) {
    if (!m.alive) return;
    m.hp = 0;
    Object.assign(m.anim, idleAnimation());
    ((m.alive = !1),
      i.releaseToken(m),
      (m.dieT = 0),
      (m.vy = 0),
      (m.es = "move"),
      l.beacon.scale.setScalar(1e-4),
      (m.dieRoll = (o() < 0.5 ? -1 : 1) * (0.25 + o() * 0.3)),
      (m.diePitch = (o() - 0.5) * 0.25),
      (m.sR.v += m.dieRoll * 3),
      (m.sP.v += (o() - 0.5) * 2));
    for (let D = 0; D < 4; D++) {
      let C = b[D];
      m.sw >= 0 && (C.p.y = m.pos.y);
      let G = m.yaw,
        j = ni.side[D] * (0.16 + o() * 0.2),
        N = ni.fore[D] * (0.05 + o() * 0.22) + (o() - 0.5) * 0.1;
      C.slide.set(
        j * Math.cos(G) + N * Math.sin(G),
        0,
        -j * Math.sin(G) + N * Math.cos(G),
      );
    }
    if (human) {
      // On another page's body the word of its death comes a moment after the shot.
      const shot = cause !== "bleed" && i.t - m.struck.t < 1;
      if (!shot) m.struck.t = -Infinity;
      i.dissolve.locate(human, shot ? m.struck.at : null, m.wound);
    }
    ((m.sw = -1),
      (m.speed *= 0.3),
      ps.copy(m.headPos),
      s.fx.sparks(ps, jv, 16),
      s.fx.debris(ps, {
        count: 4,
      }),
      i.addWreck(m),
      s.events.emit("enemy:killed", {
        enemy: m, cause, killer, headshot,
        killerId: cause === "player" ? "player" : combatantId(m.hunt?.match, killer),
        victimId: m.hunt?.id ?? null,
        pos: m.pos,
        type: "hound",
      }));
  }
  // The fall slows down on the way and has all but stopped by DISSOLVE.delay: the body sags, hangs
  // there for a moment, and it is that shape that comes apart. Seconds of the fall after `t`.
  const SAG = 0.36, KNEES = 0.2;
  const sagged = (t) => SAG * (1 - (1 - Math.min(1, t / DISSOLVE.delay)) ** 2);
  function updateFallen(dt) {
    const before = m.dieT;
    m.dieT += dt;
    if (m.apart) {
      if (m.dieT >= m.goneAt) i.retire(m);
      return;
    }
    const step = sagged(m.dieT) - sagged(before);
    m.pos.x += Math.sin(m.yaw) * m.speed * step;
    m.pos.z += Math.cos(m.yaw) * m.speed * step;
    m.speed *= Math.exp(-5 * step);
    a.group.rotation.y = m.yaw;
    updateHumanShell(human, step, m);
    a.group.updateMatrixWorld(true);
    m.headPos.set(m.pos.x, m.pos.y + human.headHeight, m.pos.z);
    if (before < KNEES && m.dieT >= KNEES) {
      s.events.emit("enemy:step", { pos: m.pos, type: "hound", enemy: m, speed: 5, crash: true });
      s.fx.dust(m.pos, jv);
    }
    if (m.dieT >= DISSOLVE.delay) comeApart();
  }
  function comeApart() {
    const blocks = i.dissolve.start(human, {
      origin: m.wound,
      dir: m.struck.t > -Infinity ? m.struck.dir : null,
      yaw: m.yaw, y: m.pos.y, colour: bodyColour(human),
    });
    m.goneAt = m.dieT + (blocks ? DISSOLVE.length : DISSOLVE.spread);
    tellApart();
  }
  // Once for every death, whatever became of the body: what it leaves behind waits for this.
  function tellApart() {
    if (m.apart) return;
    m.apart = true;
    s.events.emit("enemy:dissolve", { enemy: m, pos: m.pos });
  }
  // A machine without a human shell (the model showcase, matches played in Node) falls over, smokes,
  // and is taken away when a human one would be.
  function U(T) {
    m.dieT += T;
    let D = m.dieT;
    if (D < 2.2) {
      let C = 0.215 - ni.stand;
      ((m.vy -= 9.8 * T * (D < 0.12 ? 0.3 : 1)),
        (m.sY.x += m.vy * T),
        m.sY.x < C &&
          ((m.sY.x = C),
          m.vy < -1.2 &&
            (s.events.emit("enemy:step", {
              pos: m.pos,
              type: "hound",
              enemy: m,
              speed: 5,
              crash: !0,
            }),
            s.fx.dust(m.pos, jv)),
          (m.vy = -m.vy * 0.22)),
        xa(m.sP, m.diePitch, 60, 9, T),
        xa(m.sR, m.dieRoll, 60, 9, T),
        xa(m.sL, 0, 40, 8, T));
      let G = Math.exp(-3.2 * T);
      for (let N = 0; N < 4; N++) {
        let Q = b[N];
        ((Q.p.x += Q.slide.x * (1 - G)),
          (Q.p.z += Q.slide.z * (1 - G)),
          Q.slide.multiplyScalar(G));
      }
      ((m.pos.x += Math.sin(m.yaw) * m.speed * T),
        (m.pos.z += Math.cos(m.yaw) * m.speed * T),
        (m.speed *= Math.exp(-5 * T)),
        (m.hpitch += (0.55 - m.hpitch) * (1 - Math.exp(-5 * T))),
        (m.hyaw += (m.dieRoll - m.hyaw) * (1 - Math.exp(-3 * T))),
        (m.tpitch += (0.3 - m.tpitch) * (1 - Math.exp(-4 * T))));
      let j = D < 1.2 ? (Math.sin(D * 60) > 0.2 ? 1 - D / 1.2 : 0.05) : 0.02;
      (r.color.setRGB(6 * j + 0.05, 0.6 * j + 0.01, 0.2 * j), O(T));
    }
    if (D >= DISSOLVE.delay) tellApart();
    if (D < DISSOLVE.delay + DISSOLVE.length)
      ((m.smokeT -= T),
        m.smokeT <= 0 &&
          ((m.smokeT = D < 2 ? 0.09 : 0.2),
          ps.set(
            m.pos.x + (o() - 0.5) * 0.4,
            m.pos.y + 0.42,
            m.pos.z + (o() - 0.5) * 0.4,
          ),
          s.fx.smoke(ps, {
            size: 0.5 + o() * 0.3,
            life: 1.8,
            color: 1513499,
            rise: 1.1,
          }),
          D < 4 &&
            o() < 0.55 &&
            (ru.set(o() - 0.5, 1, o() - 0.5).normalize(),
            s.fx.sparks(ps, ru, D < 1 ? 8 : 3)),
          D < 3.5 &&
            o() < 0.4 &&
            s.fx.smoke(ps, {
              size: 0.22,
              life: 0.45,
              color: 16742946,
              rise: 1.6,
            })));
    else return void i.retire(m); // (its servo loop stops with it)
    m.loop && m.loop.setGain(Math.max(0, 0.4 - D * 0.3));
  }
  return m;
}

function sM(i, e, t, n, s, o) {
  let r = i.x - t.x,
    a = i.y - t.y,
    l = i.z - t.z,
    c = r * e.x + a * e.y + l * e.z,
    u = r * r + a * a + l * l - n * n,
    h = c * c - u;
  if (h < 0) return !1;
  let f = -c - Math.sqrt(h);
  return f < 0 || f > s || f >= o.dist
    ? !1
    : ((o.dist = f),
      o.point.copy(i).addScaledVector(e, f),
      o.normal.copy(o.point).sub(t).normalize(),
      !0);
}

var au = new Vector3();

var Jv = new Vector3();

var tM = new Vector3();

function nM(i, e, t, n, s, o, r) {
  (au.copy(n).sub(t), Jv.copy(i).sub(t));
  let a = au.dot(au),
    l = au.dot(e),
    c = au.dot(Jv),
    u = e.dot(Jv),
    h = a - l * l,
    f = h > 1e-8 ? (c - l * u) / h : 0;
  return (
    (f = f < 0 ? 0 : f > 1 ? 1 : f),
    tM.copy(t).addScaledVector(au, f),
    sM(i, e, tM, s, o, r)
  );
}

export { DRONE_TUNING, createDrone };
