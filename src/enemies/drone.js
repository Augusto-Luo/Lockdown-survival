import { Mesh, OctahedronGeometry, PlaneGeometry, Vector3 } from "../vendor/three-r180.js";
import { $v, pm, q_ } from "./models.js";
import { canMeleePlayer } from "../combat/targeting.js";
import { attachHumanShell, updateHumanShell } from "./human-shells.js";
import { operatorTurretLimit, recenterOperatorYaw } from "./human-pose.js";
import { absorbEnemyDamage } from "./difficulty.js";

var DRONE_TUNING = {
  hp: 140,
  shotDamage: 8,
  burst: 4,
  burstGap: 0.11,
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

var ps = new Vector3();

var ru = new Vector3();

var Po = new Vector3();

var Io = new Vector3();

var eM = new Vector3();

var Vf = new Vector3();
var pursuitEye = new Vector3();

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
  bossMark.position.set(0, 2.2, 0);
  bossMark.visible = false;
  a.group.add(bossMark);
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
      peekStart: new Vector3(),
      firePos: new Vector3(),
      firePlayer: new Vector3(),
      sensor: new Vector3(),
      fwd: new Vector3(0, 0, 1),
      muzzle: new Vector3(),
      headPos: new Vector3(),
      push: new Vector3(),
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
      planT: 0,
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
      wreck: !1,
      sink: 0,
      loop: null,
      prevSpeed: 0,
      maxSpeed: Gt.patrolSpeed,
      issueMoveOrder(T, D) {
        i.releaseToken(m);
        m.firePos.copy(T);
        m.firePlayer.copy(D);
        m.lastKnown.copy(D);
        _(T, true);
        m.es = "move";
        m.esT = m.moveT = m.bursts = 0;
      },
      damage(T, D, C, G) {
        if (!m.alive) return !1;
        const hit = absorbEnemyDamage(m, T, G);
        m.lastAbsorbed = hit.absorbed;
        m.hp -= hit.damage;
        s.events.emit("enemy:hit", {
          enemy: m,
          point: D,
          part: G || "body",
          damage: hit.damage,
          absorbed: hit.absorbed,
          armorDurability: m.armorDurability,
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
        return (i.provoke(m), m.hp <= 0 ? (q(C), !0) : !1);
      },
      _activate(T, D = {}) {
        ((m.active = !0),
          (m.alive = !0),
          (m.wreck = !1),
          (m.maxHp = Gt.hp),
          (m.hp = Gt.hp),
          (m.archetype = null),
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
          (m.squadId = D.squadId || null),
          (m.squadRole = D.squadRole || null),
          (m.squadSlot = D.squadSlot || 0),
          (m.squadOrder = null),
          (m.squadGoal = null),
          (m.peekSide = m.id % 2 ? 1 : -1),
          (m.peekCount = 0),
          (m.peekT = 0),
          a.group.scale.setScalar(1),
          (m.passive = !!D.passive),
          (m.sink = 0),
          m.pos.copy(T),
          (m.pos.y = s.physics.groundHeight(T.x, T.z, T.y + 1)),
          !Number.isFinite(m.pos.y) && (m.pos.y = T.y),
          m.home.copy(m.pos),
          (m.yaw = D.yaw ?? o() * 6.283),
          (m.speed = 0),
          (m.yawRate = 0),
          m.push.set(0, 0, 0),
          (m.mode = D.state === "alert" ? "investigate" : "patrol"),
          (m.modeT = i.investigateTime),
          (m.modeSeen = m.mode),
          m.lastKnown.copy(D.target || (s.player ? s.player.pos : T)),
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
          (m.planT = 0),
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
      _deactivate() {
        if (
          ((m.active = !1),
          (m.alive = !1),
          (m.wreck = !1),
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
        let j = !1;
        sM(T, D, m.headPos, human ? 0.19 : 0.155, C, G) &&
          ((G.part = "weak"), (G.enemy = m), (j = !0));
        if (human) {
          ps.set(m.pos.x, m.pos.y + 0.38, m.pos.z);
          ru.set(m.pos.x, m.pos.y + 1.36, m.pos.z);
          nM(T, D, ps, ru, 0.33, C, G) &&
            ((G.part = "body"), (G.enemy = m), (j = !0));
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
        bossMark.rotation.y += T * 2.4;
        m.alive ? S(T) : U(T);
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
  function _(T, D) {
    (!D && m.hasGoal && m.goal.distanceToSquared(T) < 0.25) ||
      (m.goal.copy(T), (m.hasGoal = !0), (m.planT = 0), (m.stuckT = 0));
  }
  function M() {
    m.planT = Gt.replan + o() * 0.15;
    let T = null;
    try {
      T = s.physics.nav.findPath(m.pos, m.goal);
    } catch {
      T = null;
    }
    ((m.path = T && T.length ? T : null),
      (m.wp = 0),
      m.path &&
        m.path.length > 1 &&
        m.path[0].distanceToSquared(m.pos) < 0.36 &&
        (m.wp = 1));
  }
  function E(T, D) {
    if (!m.hasGoal) return ((m.maxSpeed = 0), !0);
    ((m.planT -= T), m.planT <= 0 && M());
    if (!m.path) {
      m.maxSpeed = 0;
      return false;
    }
    let C = m.goal;
    if (m.path) {
      for (
        ;
        m.wp < m.path.length - 1 &&
        Math.hypot(m.path[m.wp].x - m.pos.x, m.path[m.wp].z - m.pos.z) < 0.38 &&
        Math.abs(m.path[m.wp].y - m.pos.y) < 0.42;
      )
        m.wp++;
      C = m.path[Math.min(m.wp, m.path.length - 1)];
    }
    let G = m.goal.x - m.pos.x,
      j = m.goal.z - m.pos.z,
      N = Math.hypot(G, j);
    if (N < 0.45 && Math.abs(m.goal.y - m.pos.y) < 0.45)
      return ((m.hasGoal = !1), (m.maxSpeed = 0), !0);
    let Q = C.x - m.pos.x,
      K = C.z - m.pos.z;
    m.wantYaw = Math.atan2(Q, K);
    m.moveYaw = m.wantYaw;
    let ie = Math.abs(Mm(m.wantYaw, m.yaw));
    return (
      (m.maxSpeed = ie > 1.1 ? 0 : Math.min(D * (1 - ie * 0.5), 0.4 + N * 2.6)),
      !1
    );
  }
  function advanceFirePos(target) {
    m.firePos.copy(m.pos);
    const dx = target.x - m.pos.x, dz = target.z - m.pos.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= m.rangeMax * 0.85 || distance < 0.001) return;
    const step = distance - m.rangeMax * 0.8;
    Io.set(m.pos.x + dx / distance * step, target.y, m.pos.z + dz / distance * step);
    Io.y = s.physics.groundHeight(Io.x, Io.z, target.y + 1);
    const nav = s.physics.nav;
    const point = nav?.nearestPoint?.(Io, 2.5) || Io;
    if (!Number.isFinite(point.y) || nav?.isWalkable && !nav.isWalkable(point.x, point.z, point.y) ||
        nav?.canReach && !nav.canReach(m.pos, point)) return;
    m.firePos.copy(point);
  }

  function w() {
    let T = s.player;
    if (!T || !i.inCombatRange(m)) return;
    const target = m.los ? T.pos : m.lastKnown;
    let D = 1 / 0,
      C = m.los ? T.eye || T.pos : pursuitEye.set(target.x, target.y + 0.95, target.z),
      G = (Q, K) => {
        let ie = Math.hypot(Q.x - target.x, Q.z - target.z);
        if (
          !Number.isFinite(Q.y) ||
          ie < m.rangeMin ||
          ie > m.rangeMax ||
          (s.physics.nav.isWalkable &&
            !s.physics.nav.isWalkable(Q.x, Q.z, Q.y)) ||
          (s.physics.nav.canReach && !s.physics.nav.canReach(m.pos, Q))
        )
          return;
        let F = Math.hypot(Q.x - m.pos.x, Q.z - m.pos.z) * 0.9 + K + o() * 3,
          X = Q.x - target.x,
          ne = Q.z - target.z;
        for (let re of i.list) {
          if (
            re === m ||
            !re.alive ||
            re.type !== "hound" ||
            re.mode !== "engage"
          )
            continue;
          let $ = re.es === "move" ? re.firePos : re.pos,
            ue = $.x - target.x,
            me = $.z - target.z,
            ee =
              (X * ue + ne * me) /
              (Math.hypot(X, ne) * Math.hypot(ue, me) + 1e-4);
          (ee > 0.86 && (F += (14 * (ee - 0.86)) / 0.14),
            Math.hypot(Q.x - $.x, Q.z - $.z) < 3 && (F += 16));
        }
        F >= D ||
          (Vf.set(Q.x, Q.y + 0.95, Q.z),
          s.physics.lineOfSight(Vf, C) || (F += 22),
          F < D && ((D = F), m.firePos.set(Q.x, Q.y, Q.z)));
      },
      j = s.level && s.level.coverPoints;
    if (j) for (let Q = 0; Q < j.length; Q++) G(j[Q], -2);
    for (let Q = 0; Q < 7; Q++) {
      let K = s.physics.nav.randomPoint(target, m.rangeMax);
      K && G(K, 0);
    }
    let N = Math.atan2(m.pos.z - target.z, m.pos.x - target.x);
    for (let Q = 0; Q < 5; Q++) {
      let K = N + (o() - 0.5) * 2.6,
        ie = m.rangeMin + 1 + o() * (m.rangeMax - m.rangeMin - 2);
      (Io.set(target.x + Math.cos(K) * ie, target.y, target.z + Math.sin(K) * ie),
        (Io.y = s.physics.groundHeight(Io.x, Io.z, target.y + 1)),
        G(Io, 1));
    }
    (D === 1 / 0 && advanceFirePos(target),
      m.firePlayer.copy(target),
      _(m.firePos, !0),
      (m.es = "move"),
      (m.esT = 0),
      (m.moveT = 0),
      (m.bursts = 0));
  }
  function startPeek() {
    if (!s.player || !m.los) return false;
    const target = m.los ? s.player.pos : m.lastKnown;
    const dx = target.x - m.pos.x, dz = target.z - m.pos.z;
    const distance = Math.hypot(dx, dz) || 1;
    const side = m.peekSide || 1;
    const stride = Math.min(2.4, 1.35 + distance * 0.07);
    const nav = s.physics.nav;
    for (const sign of [side, -side]) {
      Io.set(m.pos.x + dz / distance * stride * sign, target.y, m.pos.z - dx / distance * stride * sign);
      Io.y = s.physics.groundHeight(Io.x, Io.z, target.y + 1);
      const point = nav?.nearestPoint?.(Io, 0.9) || Io;
      if (!Number.isFinite(point.y) || point.distanceToSquared(m.pos) < 0.16 ||
          nav?.isWalkable && !nav.isWalkable(point.x, point.z, point.y) ||
          nav?.canReach && !nav.canReach(m.pos, point) ||
          s.physics.canStand && !s.physics.canStand(point, 0.32, 1.75)) continue;
      pursuitEye.set(point.x, point.y + 1.15, point.z);
      if (s.physics.lineOfSight && !s.physics.lineOfSight(pursuitEye, s.player.eye || target)) continue;
      _(point, true);
      m.firePos.copy(point);
      m.peekStart.copy(m.pos);
      m.es = "peek";
      m.esT = 0;
      m.peekT = 0.5 + o() * 0.25;
      m.peekSide = -sign;
      m.peekCount++;
      m.bursts = 0;
      return true;
    }
    return false;
  }

  function beginFireWindup() {
    const duration = Gt.telegraph * m.telegraphMultiplier * (m.bursts > 0 ? 0.35 : 1);
    m.es = "tele";
    m.esT = duration;
    s.events.emit("enemy:telegraph", {
      enemy: m, type: "hound", time: duration, pos: m.pos,
    });
    return true;
  }

  function S(T) {
    let D = s.player,
      C = i.t;
    (m.fwd.set(Math.sin(m.yaw), 0, Math.cos(m.yaw)),
      m.sensor.copy(m.headPos),
      i.think(m, T, 0.35),
      m.mode !== m.modeSeen &&
        ((m.modeSeen = m.mode),
        (m.hasGoal = !1),
        (m.path = null),
        (m.waitT = 0),
        m.mode === "engage"
          ? m.squadOrder === "flank" && m.squadGoal
            ? m.issueMoveOrder(m.squadGoal, m.lastKnown)
            : w()
          : (m.es === "tele" || m.es === "burst") &&
            (i.releaseToken(m), (m.es = "move"))),
      (m.wantYaw = m.yaw),
      (m.maxSpeed = 0),
      (m.cool -= T),
      (m.lungeCd -= T));
    const canFight = i.inCombatRange(m);
    if (
      (!canFight || !m.los && (m.es === "tele" || m.es === "burst")) &&
      (m.es === "tele" ||
        m.es === "burst" ||
        m.es === "wind" ||
        m.es === "lunge" ||
        m.es === "recover")
    ) {
      i.releaseToken(m);
      m.es = "move";
      m.esT = m.shots = 0;
      m.speed = 0;
    }
    let G = null,
      j = null,
      N = 0,
      Q = !1,
      K = D ? Math.hypot(D.pos.x - m.pos.x, D.pos.z - m.pos.z) : 1e9;
    if (m.mode === "patrol") {
      if (m.hasGoal) E(T, Gt.patrolSpeed * m.speedMultiplier) && (m.waitT = 1.5 + o() * 3);
      else if (((m.waitT -= T), m.waitT <= 0))
        if (m.patrolLine)
          ((m.patrolI = (m.patrolI + 1) % m.patrolLine.length),
            _(m.patrolLine[m.patrolI], !0));
        else {
          let I = s.physics.nav.randomPoint(m.home, m.patrolR);
          I ? _(I, !0) : (m.waitT = 1);
        }
    } else if (m.mode === "investigate" || m.mode === "search" || !canFight) {
      j = m.lastKnown;
      let I = Math.hypot(m.lastKnown.x - m.pos.x, m.lastKnown.z - m.pos.z);
      I > 2.2 || Math.abs(m.lastKnown.y - m.pos.y) > 0.6
        ? (_(m.lastKnown), E(T, (I < 8 ? Gt.stalkSpeed : Gt.runSpeed) * m.speedMultiplier * m.pursuitMultiplier))
        : ((m.hasGoal = !1),
          (m.scan += T),
          (m.wantYaw = m.yaw + Math.sin(m.scan * 0.8) * 0.9),
          (j = null));
    } else if (D) {
      G = m.los ? D.pos : m.lastKnown;
      j = G;
      let I = Math.atan2(G.x - m.pos.x, G.z - m.pos.z);
      switch (
        ((m.es === "move" || m.es === "aim" || m.es === "cool") &&
          K < Gt.lungeRange &&
          canMeleePlayer(m.pos, D, s.physics, Gt.lungeRange) &&
          m.lungeCd <= 0 &&
          D.alive &&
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
        case "move": {
          m.moveT += T;
          let se = E(T, Gt.runSpeed * m.speedMultiplier * m.pursuitMultiplier),
            ae = K > m.rangeMin - 1 && K < m.rangeMax + 2;
          if (m.los && ae && m.cool <= 0 && m.moveT > 0.12) {
            m.es = "aim";
            m.esT = 0;
            m.hasGoal = false;
          } else se || (m.moveT > 0.8 && m.los && ae && o() < T * 1.4) || m.moveT > 4.5
            ? startPeek() || ((m.es = "aim"), (m.esT = 0), (m.hasGoal = !1))
            : D.pos.distanceToSquared(m.firePlayer) > 49 && w();
          break;
        }
        case "peek": {
          m.esT += T;
          const arrived = E(T, Gt.runSpeed * m.speedMultiplier * 0.9);
          m.wantYaw = I;
          if (!arrived && m.path) m.maxSpeed = Gt.runSpeed * m.speedMultiplier * 0.9;
          if (m.los && (arrived || m.pos.distanceToSquared(m.peekStart) >= 0.35 ** 2) && m.cool <= 0 && D.alive &&
              Math.abs(Mm(I - m.yaw, m.tyaw)) < 0.18 && i.requestToken(m)) {
            beginFireWindup();
          } else if (arrived || m.esT >= m.peekT) {
            m.es = "aim";
            m.esT = 0;
            m.hasGoal = false;
          }
          break;
        }
        case "aim":
        case "cool": {
          ((m.wantYaw = I),
            (m.esT += T),
            m.los
              ? K < m.rangeMin - 3 && m.esT > 0.8
                ? w()
                : m.cool <= 0 &&
                  D.alive &&
                  Math.abs(Mm(I - m.yaw, m.tyaw)) < 0.14 &&
                  i.requestToken(m) && beginFireWindup()
              : (m.noSeeT > 1.1 || m.esT > 3) && w());
          break;
        }
        case "tele": {
          ((m.wantYaw = I),
            (m.esT -= T),
            (m.flare = Math.min(1, m.flare + T * 5)),
            (N = 0.05),
            m.esT <= 0 &&
              ((m.es = "burst"), (m.shots = m.burstCount), (m.esT = 0)));
          break;
        }
        case "burst": {
          ((m.wantYaw = I),
            (m.esT -= T),
            (m.flare = 1),
            (N = 0.05),
            m.esT <= 0 && ((m.esT = m.burstGap || Gt.burstGap), m.shots--, z(D)),
            m.shots <= 0 &&
              (i.releaseToken(m),
              (m.cool =
                (Gt.cooldown[0] + o() * (Gt.cooldown[1] - Gt.cooldown[0])) * m.cooldownMultiplier),
              m.bursts++,
              m.bursts >= (m.burstChain || 1 + (o() < 0.4 ? 1 : 0))
                ? startPeek() || w()
                : ((m.es = "cool"), (m.esT = 0))));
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
              (D.damage(Gt.lungeDamage * m.damageMultiplier, m.pos),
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
          ((m.esT -= T), (m.wantYaw = I), m.esT <= 0 && w());
          break;
        }
      }
    }
    let ie = Mm(m.wantYaw, m.yaw),
      F = uo(ie * 6, -Gt.turnRate, Gt.turnRate) * (Q ? 2 : 1);
    ((m.yawRate += (F - m.yawRate) * (1 - Math.exp(-10 * T))),
      (m.yaw += m.yawRate * T));
    let X = m.maxSpeed > m.speed ? Gt.accel : -Gt.accel * 1.4;
    ((m.prevSpeed = m.speed),
      (m.speed = Q ? m.speed : uo(m.speed + X * T, 0, Math.max(m.maxSpeed, 0))),
      !Q && X < 0 && m.speed < m.maxSpeed && (m.speed = m.maxSpeed));
    const movementYaw = m.es === "peek" && m.hasGoal && m.path ? m.moveYaw : m.yaw;
    let ne = Math.sin(movementYaw),
      re = Math.cos(movementYaw);
    for (let I of i.list) {
      if (
        I === m ||
        I.type !== "hound" ||
        !I.active ||
        Math.abs(I.pos.y - m.pos.y) > 0.9
      )
        continue;
      let se = m.pos.x - I.pos.x,
        ae = m.pos.z - I.pos.z,
        k = Math.hypot(se, ae);
      if (k < 1.7 && k > 0.001) {
        let ce = ((1.7 - k) * 2.2) / k;
        ((m.push.x += se * ce * T * 6), (m.push.z += ae * ce * T * 6));
      }
    }
    if (D && !Q && K < 1.25 && K > 0.001 && Math.abs(D.pos.y - m.pos.y) < 0.9) {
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
    (((me.isWalkable && !me.isWalkable($, ue, m.pos.y)) ||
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
      (m.speed *= 0.6),
      (m.stuckT += T),
      m.stuckT > 0.5 &&
        ((m.stuckT = 0),
        (m.planT = 0),
        m.mode === "engage" && m.es === "move"
          ? w()
          : m.mode === "patrol" && (m.hasGoal = !1))),
      (s.physics.moveCapsule && Math.hypot($ - m.pos.x, ue - m.pos.z) > 1e-6 &&
        (ps.copy(m.pos),
        ru.set(($ - m.pos.x) / T, 0, (ue - m.pos.z) / T),
        s.physics.moveCapsule(ps, ru, T, 0.32, 1.75, true),
        Math.abs(ps.x - $) + Math.abs(ps.z - ue) > 0.01 && (m.planT = 0),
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
      H(T),
      (m.crouch += (N - m.crouch) * (1 - Math.exp(-12 * T))));
    let ee = Math.cos(m.yaw),
      B = Math.sin(m.yaw),
      P = 0,
      V = 0,
      Y = 0,
      L = 0.05,
      Z = m.pos.y + ni.stand + m.sY.x - m.crouch;
    if (G) {
      const eye =
        D && G === D.pos && Math.abs(D.lean || 0) > 0.05 ? D.eye : null;
      let I = (eye || G).x - m.pos.x,
        se = (eye || G).z - m.pos.z,
        ae = (eye ? eye.y : G.y + 1) - (Z + 0.25);
      ((P = Math.atan2(I * ee - se * B, I * B + se * ee)),
        (V = uo(Math.atan2(-ae, Math.hypot(I, se)), -0.9, 0.35)));
    } else ((m.scan += T * 0.5), (P = Math.sin(m.scan * 0.9 + m.phase) * 1.1));
    if (j) {
      const eye =
        D && j === D.pos && Math.abs(D.lean || 0) > 0.05 ? D.eye : null;
      let I = (eye || j).x - m.pos.x,
        se = (eye || j).z - m.pos.z,
        ae = (eye ? eye.y : j.y + 1.2) - (Z + 0.2);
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
  function z(T) {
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
    (Math.abs(T.lean || 0) > 0.05 && T.eye
      ? Vf.copy(T.eye)
      : Vf.set(T.pos.x, T.pos.y + 1, T.pos.z),
      Po.copy(Vf).sub(Io).normalize(),
      m.muzzle.copy(Io));
    let G =
      (Gt.spreadFar + (Gt.spreadNear - Gt.spreadFar) * m.exposure) *
      m.spreadMultiplier * (1 + i.playerSpeed * 0.3);
    ((Po.x += (o() - 0.5) * 2 * G),
      (Po.y += (o() - 0.5) * 2 * G),
      (Po.z += (o() - 0.5) * 2 * G),
      Po.normalize());
    if (!i.inFireRange(m)) return;
    let j = s.physics.raycast(m.muzzle, Po, m.fireRange),
      Q = s.combat.enemyShot(m.muzzle, Po, {
        damage: Gt.shotDamage * m.damageMultiplier,
        range: m.fireRange,
      })
        ? m.muzzle.distanceTo(Vf)
        : j
          ? j.dist
          : m.fireRange;
    (eM.copy(m.muzzle).addScaledVector(Po, Q),
      s.fx.tracer(m.muzzle, eM, {
        color: 16760944,
        speed: 260,
        width: 0.035,
      }),
      s.fx.muzzleFlash(m.muzzle, Po, {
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
        (K.p.lerpVectors(K.from, K.to, N),
          (K.p.y += Math.sin(Math.PI * j) * m.lift));
      }
      if (m.swT >= 1) {
        let Q = b[wm[m.sw][0]];
        (s.events.emit("enemy:step", {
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
    (a.group.updateMatrixWorld(!0),
      human
        ? (updateHumanShell(human, T, m),
          m.headPos.set(m.pos.x, m.pos.y + 1.62, m.pos.z))
        : m.headPos.setFromMatrixPosition(l.head.matrixWorld));
  }
  function q(T) {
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
    ((m.sw = -1),
      (m.speed *= 0.3),
      ps.copy(m.headPos),
      s.fx.sparks(ps, jv, 16),
      s.fx.debris(ps, {
        count: 4,
      }),
      s.events.emit("enemy:killed", {
        enemy: m,
        pos: m.pos,
        type: "hound",
      }),
      i.addWreck(m));
  }
  function U(T) {
    if (m.sink > 0) {
      ((m.sink += T), (m.pos.y -= 0.22 * T), m.sink > 3.2 && i.retire(m));
      return;
    }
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
    if (D < 6.5)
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
    else if (!m.wreck && ((m.wreck = !0), m.loop)) {
      try {
        m.loop.stop();
      } catch {}
      m.loop = null;
    }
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
