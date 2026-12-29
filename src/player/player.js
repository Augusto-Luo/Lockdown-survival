// Player movement, camera, health, recoil and regeneration.
import { Euler, Vector3 } from "../vendor/three-r180.js";
import { PLAYER_DIMENSIONS, WORLD_BOUNDS } from "../core/config.js";
import { clamp, damp, lerp, saturate, smoothstep } from "../core/math.js";
import { createLeanController } from "./lean.js";
import { createLadderController } from "./ladder.js";

var PLAYER_MOVEMENT = {
  walk: 3.8,
  sprint: 6.4,
  crouch: 1.9,
  ads: 2.4,
  accelGround: 34,
  decelGround: 26,
  accelAir: 9,
  gravity: 21,
  // A plain jump clears a crate; the second one, pressed in the air, is on a cooldown.
  jumpApex: 1.15,
  airJumpApex: 1.5,
  airJumpCooldown: 10,
  coyote: 0.12,
  jumpBuffer: 0.13,
  standHeight: PLAYER_DIMENSIONS.height,
  crouchHeight: 1.15,
  eyeRate: 11,
  stride: {
    walk: 1.55,
    sprint: 2.1,
    crouch: 1.05,
  },
  bobY: 0.024,
  bobX: 0.013,
  bobSprint: 1.9,
  bobAds: 0.22,
  rollStrafe: 0.02,
  landDip: 0.36,
  landDipMax: 0.2,
  fovSprint: 6,
  fovAds: 52,
  adsLook: 0.6,
  regenDelay: 12,
  regenRate: 1,
  recoilKeep: 0.35,
  recoilApply: 34,
  recoilRecover: 6.5,
  recoilHold: 0.09,
  shakeDecay: 1.7,
  shakePitch: 0.03,
  shakeYaw: 0.03,
  shakeRoll: 0.045,
  pitchLimit: 1.5,
};

var JUMP_SPEED = Math.sqrt(
  2 * PLAYER_MOVEMENT.gravity * PLAYER_MOVEMENT.jumpApex,
);
var AIR_JUMP_SPEED = Math.sqrt(
  2 * PLAYER_MOVEMENT.gravity * PLAYER_MOVEMENT.airJumpApex,
);

function createPlayer(context) {
  const leanController = createLeanController();
  let recoilPulse = null;
  const ladderController = createLadderController(context, {
    radius: PLAYER_DIMENSIONS.radius,
    height: PLAYER_MOVEMENT.standHeight,
  });
  let e = context.camera,
    t = () => (context.render && context.render.post) || n,
    n = {},
    s = PLAYER_DIMENSIONS.eye,
    o = PLAYER_MOVEMENT.standHeight,
    r = 0,
    a = 0,
    l = !0,
    c = 0,
    u = 0,
    h = 0,
    f = 0,
    p = 0,
    d = 0,
    v = 0,
    g = {
      x: 0,
      v: 0,
    },
    x = 0,
    y = 0,
    b = 0,
    m = 0,
    A = 0,
    _ = 0,
    M = 0,
    E = 99,
    w = 0,
    S = 0,
    z = 0,
    H = PLAYER_DIMENSIONS.fov,
    O = 0,
    q = "concrete",
    U = new Vector3(),
    T = new Euler(0, 0, 0, "YXZ"),
    D = new Vector3(),
    C = {
      pos: new Vector3(),
      eye: new Vector3(),
      vel: new Vector3(),
      forward: new Vector3(0, 0, -1),
      yaw: 0,
      pitch: 0,
      health: 100,
      maxHealth: 100,
      alive: !0,
      onGround: !0,
      sprinting: !1,
      crouching: !1,
      ads: 0,
      speed: 0,
      enabled: !0,
      // Somebody else holds the camera (src/raid/spectate.js): nothing here moves it or the body.
      detached: !1,
      invulnerable: !1,
      // Bleeding out on the ground: can look around, cannot move, jump or stand up.
      downed: !1,
      carried: null, // where something has them, if something does: no legs, no weight
      // Second jump: seconds until it is ready again (0 = ready), out of airJumpCooldown.
      airJumpLeft: 0,
      baseFov: PLAYER_DIMENSIONS.fov,
      get hipFov() { return H; },
      hurtPulse: 0,
      lookScale: 1,
      lean: 0,
      climbing: false,
      ladderHint: null,
      lastSafe: D,
      tuning: PLAYER_MOVEMENT,
      nearLadder() {
        return ladderController.mountAvailability(C);
      },
      reset(F) {
        recoilPulse = C.daze = null;
        let X = F ||
          (context.level && context.level.playerStart) || {
            pos: new Vector3(),
            yaw: 0,
          };
        (C.pos.copy(X.pos),
          (C.yaw = X.yaw || 0),
          (C.pitch = 0),
          C.vel.set(0, 0, 0),
          (C.health = C.maxHealth),
          (C.alive = !0),
          (C.onGround = !0),
          (C.ads = O = 0),
          (C.lookScale = 1),
          (C.sprinting = !1),
          (C.crouching = !1),
          (C.invulnerable = !1),
          (C.downed = !1),
          (C.carried = null),
          (C.airJumpLeft = 0),
          (C.speed = 0),
          (s = PLAYER_DIMENSIONS.eye),
          (o = PLAYER_MOVEMENT.standHeight),
          (r = 0),
          (a = 0),
          (l = !0),
          (c = 0),
          (u = 0),
          (h = 0),
          (f = 0),
          (p = d = 0),
          (v = 0),
          (g.x = g.v = 0),
          (x = y = b = m = 0),
          (A = 0),
          (_ = 0),
          (E = 99),
          (w = 0),
          (S = 0),
          (z = 0),
          (C.hurtPulse = 0),
          (C.lean = 0),
          ladderController.reset(C),
          leanController.reset(),
          D.copy(C.pos));
        let ne = t();
        ((ne.damage = 0), (ne.lowHealth = 0), (ne.ads = 0), K(0));
      },
      // Put the body somewhere else as it is (the far end of a rope): standing still, on its feet.
      place(pos, yaw = C.yaw) {
        C.pos.copy(pos);
        C.vel.set(0, 0, 0);
        C.yaw = yaw;
        C.pitch = 0;
        C.onGround = l = !0;
        C.sprinting = !1;
        C.speed = d = 0;
        D.copy(C.pos);
      },
      damage(F, X) {
        !C.alive ||
          C.invulnerable ||
          !(F > 0) ||
          ((C.health = Math.max(0, C.health - F)),
          (E = 0),
          (w = Math.min(1, w + 0.35 + F / 40)),
          C.addShake(0.22 + F / 70),
          context.events.emit("player:hit", {
            amount: F,
            fromPos: X,
          }),
          C.health <= 0 &&
            ((C.alive = !1),
            (z = 0),
            (C.sprinting = !1),
            ladderController.reset(C),
            context.events.emit("player:dead", {})));
      },
      heal(F) {
        C.alive && (C.health = Math.min(C.maxHealth, C.health + F));
      },
      addRecoil(F = 0, X = 0, pulse = null) {
        // A timed kick never writes into mouse aim. The next shot starts
        // after this offset has reached exactly zero.
        if (pulse) {
          recoilPulse = { pitch: F, yaw: X, t: 0, hold: pulse.hold, end: pulse.end };
          return;
        }
        let ne = PLAYER_MOVEMENT.recoilKeep;
        ((C.pitch = clamp(
          C.pitch + F * ne,
          -PLAYER_MOVEMENT.pitchLimit,
          PLAYER_MOVEMENT.pitchLimit,
        )),
          (C.yaw += X * ne),
          (x += F * (1 - ne)),
          (y += X * (1 - ne)),
          (x = clamp(x, -0.3, 0.3)),
          (y = clamp(y, -0.2, 0.2)),
          (A = PLAYER_MOVEMENT.recoilHold));
      },
      addShake(F = 0.3) {
        _ = Math.min(1, _ + F);
      },
      // A lean added to the view on top of everything else (radians); the throw sets it (src/weapons/throw-view.js).
      viewKick: { pitch: 0, yaw: 0, roll: 0 },
      setFov(F) {
        C.baseFov = clamp(+F || PLAYER_DIMENSIONS.fov, 55, 100);
      },
      update: N,
    };
  const calm = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  context.events.on("explosion", (F) => {
    if (!F || !F.pos) return;
    let X = C.eye.distanceTo(F.pos),
      ne = F.size || 1,
      re = saturate(1 - X / (14 + ne * 10)) * (0.35 + 0.35 * ne);
    re > 0.01 && C.addShake(re);
  });
  function G() {
    if (context.physics.canStand)
      return context.physics.canStand(
        C.pos,
        PLAYER_DIMENSIONS.radius,
        PLAYER_MOVEMENT.standHeight,
      );
    let F = context.physics && context.physics.boxes;
    if (!F) return !0;
    let X = PLAYER_DIMENSIONS.radius * 0.9,
      ne = C.pos.y + PLAYER_MOVEMENT.crouchHeight - 0.05,
      re = C.pos.y + PLAYER_MOVEMENT.standHeight;
    for (let $ = 0; $ < F.length; $++) {
      let ue = F[$];
      if (
        !ue.bulletOnly &&
        !(
          C.pos.x + X < ue.min.x ||
          C.pos.x - X > ue.max.x ||
          C.pos.z + X < ue.min.z ||
          C.pos.z - X > ue.max.z
        ) &&
        ue.min.y < re &&
        ue.max.y > ne
      )
        return !1;
    }
    return !0;
  }
  function j() {
    let F = C.pos.x,
      X = C.pos.z;
    try {
      if (
        context.ground &&
        context.ground.isPuddle &&
        C.pos.y < 0.05 &&
        context.ground.isPuddle(F, X)
      )
        return "water";
    } catch {}
    if (q && q !== "concrete") return q;
    try {
      return (
        (context.level &&
          context.level.groundSurfaceAt &&
          context.level.groundSurfaceAt(F, X)) ||
        q ||
        "concrete"
      );
    } catch {
      return q || "concrete";
    }
  }
  function N(F) {
    if (C.detached) {
      // the spectator's view carries none of the dead player's screen effects
      let post = t();
      ((post.damage = 0), (post.lowHealth = 0), (post.ads = 0));
      return;
    }
    let X = context.input,
      ne = context.weapon || {};
    if (
      (ne.stub || typeof ne.ads != "number"
        ? ((O = damp(O, C.enabled && X.ads ? 1 : 0, 14, F)), (C.ads = O))
        : (C.ads = saturate(ne.ads)),
      !C.alive)
    ) {
      ((z += F), Q(F), K(F), ie(F));
      return;
    }
    let re = C.enabled;
    C.airJumpLeft > 0 && (C.airJumpLeft = Math.max(0, C.airJumpLeft - F));
    // Match angular sensitivity to the visible span around the crosshair.
    ((C.lookScale = ne.zoom ? 1 / ne.zoom : lerp(1, PLAYER_MOVEMENT.adsLook, C.ads)),
      re &&
        ((C.yaw -= X.look.dx * C.lookScale),
        (C.pitch = clamp(
          C.pitch - X.look.dy * C.lookScale,
          -PLAYER_MOVEMENT.pitchLimit,
          PLAYER_MOVEMENT.pitchLimit,
        )),
        (C.yaw > Math.PI * 4 || C.yaw < -Math.PI * 4) &&
          (C.yaw = C.yaw % (Math.PI * 2))));
    // Carried (src/raid/raid.js, out by a beacon): whoever carries says where; only the view is theirs.
    if (C.carried) {
      C.pos.copy(C.carried);
      C.vel.set(0, 0, 0);
      C.speed = p = d = f = 0;
      C.sprinting = C.crouching = C.onGround = l = !1;
      C.ads = O = 0;
      K(F);
      ie(F);
      return;
    }
    // Downed: no stance, sprint, jump or ladder, but the legs still drag the body along.
    const crawling = re && C.downed;
    re = re && !C.downed;
    const ladderState = C.downed ? { handled: false } : ladderController.update(F, C, X);
    if (ladderState.handled) {
      C.ads = O = 0;
      C.sprinting = C.crouching = false;
      C.speed = 0;
      o = PLAYER_MOVEMENT.standHeight;
      s = PLAYER_DIMENSIONS.eye;
      r = a = c = u = h = f = p = d = v = 0;
      g.x = g.v = 0;
      l = C.onGround;
      leanController.reset();
      if (ladderState.landed) D.copy(C.pos);
      E += F;
      if (E > PLAYER_MOVEMENT.regenDelay && C.health < C.maxHealth)
        C.health = Math.min(
          C.maxHealth,
          C.health + PLAYER_MOVEMENT.regenRate * F,
        );
      K(F);
      ie(F);
      return;
    }
    (re && X.crouch
      ? (C.crouching = !0)
      : C.crouching && G() && (C.crouching = !1),
      C.downed && (C.crouching = !0),
      (o = C.crouching
        ? PLAYER_MOVEMENT.crouchHeight
        : PLAYER_MOVEMENT.standHeight));
    // Carried weight (src/raid/raid.js) scales speed and inertia.
    const motion = context.raid?.motion;
    let ue = re || crawling ? X.move.x : 0,
      me = re || crawling ? X.move.y : 0,
      ee = ue * ue + me * me > 0.01,
      B =
        re &&
        X.sprint &&
        me > 0.55 &&
        Math.abs(ue) < 0.6 &&
        !C.crouching &&
        !X.lean &&
        C.ads < 0.35 &&
        !X.fire &&
        motion?.sprint !== false;
    C.sprinting =
      (B && C.onGround && C.speed > PLAYER_MOVEMENT.walk * 0.6) ||
      (B && !C.onGround && C.sprinting);
    let P = PLAYER_MOVEMENT.walk;
    (C.crouching
      ? (P = PLAYER_MOVEMENT.crouch)
      : B && (P = PLAYER_MOVEMENT.sprint),
      (P = lerp(P, Math.min(P, PLAYER_MOVEMENT.ads), C.ads)),
      me < 0 && (P *= lerp(1, 0.82, -me)));
    P *= (ne.moveScale ?? 1) * (1 + (context.raid?.character?.speedBonus || 0)) * (motion?.speed ?? 1);
    if (crawling) P = motion?.crawl ?? PLAYER_MOVEMENT.crouch * 0.5;
    let V = Math.sin(C.yaw),
      Y = Math.cos(C.yaw);
    U.set(ue * Y - me * V, 0, -ue * V - me * Y).multiplyScalar(P);
    let L = C.onGround
        ? ee
          ? PLAYER_MOVEMENT.accelGround * (motion?.accel ?? 1)
          : PLAYER_MOVEMENT.decelGround * (motion?.decel ?? 1)
        : ee
          ? PLAYER_MOVEMENT.accelAir * (motion?.accel ?? 1)
          : 0.6,
      Z = U.x - C.vel.x,
      J = U.z - C.vel.z;
    !C.onGround && !ee && ((Z = -C.vel.x), (J = -C.vel.z));
    let oe = Math.hypot(Z, J),
      fe = L * F;
    (oe <= fe || oe < 1e-6
      ? (C.onGround || ee) && ((C.vel.x = U.x), (C.vel.z = U.z))
      : ((C.vel.x += (Z / oe) * fe), (C.vel.z += (J / oe) * fe)),
      (r = C.onGround ? PLAYER_MOVEMENT.coyote : Math.max(0, r - F)),
      (a =
        re && motion?.jump !== false && X.pressed("jump")
          ? PLAYER_MOVEMENT.jumpBuffer
          : Math.max(0, a - F)),
      a > 0 &&
        r > 0 &&
        (!C.crouching || G()) &&
        ((C.vel.y = JUMP_SPEED),
        (a = 0),
        (r = 0),
        (C.onGround = !1),
        (C.crouching = !1),
        (o = PLAYER_MOVEMENT.standHeight),
        context.events.emit("player:jump", {
          pos: C.pos,
        })),
      // Second jump: only once the ground (and its coyote time) is gone. It replaces the fall
      // speed instead of adding to it, and turns the run towards where the keys point.
      a > 0 &&
        r <= 0 &&
        !C.onGround &&
        C.airJumpLeft <= 0 &&
        ((C.vel.y = AIR_JUMP_SPEED),
        (a = 0),
        (C.airJumpLeft = PLAYER_MOVEMENT.airJumpCooldown),
        ee && ((C.vel.x = lerp(C.vel.x, U.x, 0.6)), (C.vel.z = lerp(C.vel.z, U.z, 0.6))),
        (u = 0),
        context.events.emit("player:jump", {
          pos: C.pos,
          air: !0,
        })),
      (C.vel.y -= PLAYER_MOVEMENT.gravity * F * 0.5),
      C.vel.y < -40 && (C.vel.y = -40));
    let le = C.vel.y,
      R =
        context.physics.moveCapsule(
          C.pos,
          C.vel,
          F,
          PLAYER_DIMENSIONS.radius,
          o,
          l,
        ) || {};
    R.onGround || (C.vel.y -= PLAYER_MOVEMENT.gravity * F * 0.5);
    let I = context.physics.bounds;
    if (
      (I &&
        ((C.pos.x = clamp(C.pos.x, I.min.x + 0.4, I.max.x - 0.4)),
        (C.pos.z = clamp(C.pos.z, I.min.z + 0.4, I.max.z - 0.4))),
      (C.onGround = !!R.onGround),
      R.surface && (q = R.surface),
      C.onGround)
    ) {
      if (!l && c > 0.12) {
        let ce = Math.max(0, -le, u);
        ((g.v -= Math.min(ce * PLAYER_MOVEMENT.landDip, 3.2)),
          ce > 7.5 && C.addShake(Math.min(0.5, (ce - 7.5) * 0.06)),
          context.events.emit("player:land", {
            speed: ce,
            surface: j(),
            pos: C.pos,
          }),
          (h = 0.35));
      }
      ((c = 0),
        (u = 0),
        C.pos.y > (context.level?.killY ?? -30) && D.copy(C.pos));
    } else ((c += F), (u = Math.max(u, -C.vel.y)));
    ((l = C.onGround),
      C.pos.y < (context.level?.killY ?? -30) &&
        (C.pos.copy(D),
        C.vel.set(0, 0, 0),
        (C.onGround = !0),
        (l = !0),
        (_ = 0.6),
        (C.yaw += Math.PI),
        context.events.emit("player:rescued", {})),
      (C.speed = Math.hypot(C.vel.x, C.vel.z)));
    let se = C.crouching
      ? PLAYER_MOVEMENT.stride.crouch
      : C.sprinting
        ? PLAYER_MOVEMENT.stride.sprint
        : PLAYER_MOVEMENT.stride.walk;
    if (C.onGround && C.speed > 0.5) {
      let ce = h;
      ((h += (C.speed * F) / se),
        Math.floor(h) > Math.floor(ce) &&
          context.events.emit("player:step", {
            surface: j(),
            sprint: C.sprinting,
            pos: C.pos,
          }));
    } else C.onGround && (h = damp(h, Math.round(h), 8, F));
    let ae = C.onGround
      ? saturate(C.speed / PLAYER_MOVEMENT.walk) *
        (C.sprinting ? PLAYER_MOVEMENT.bobSprint : 1) *
        lerp(1, PLAYER_MOVEMENT.bobAds, C.ads) *
        (C.crouching ? 0.7 : 1)
      : 0;
    ((f = damp(f, ae, 9, F)),
      (d = -Math.cos(h * Math.PI * 2) * PLAYER_MOVEMENT.bobY * f),
      (p = Math.sin(h * Math.PI) * PLAYER_MOVEMENT.bobX * f));
    let k = C.vel.x * Y - C.vel.z * V;
    ((v = damp(
      v,
      (-k / PLAYER_MOVEMENT.sprint) *
        PLAYER_MOVEMENT.rollStrafe *
        lerp(1, 0.4, C.ads),
      8,
      F,
    )),
      (E += F),
      E > PLAYER_MOVEMENT.regenDelay &&
        !C.downed &&
        C.health < C.maxHealth &&
        (C.health = Math.min(
          C.maxHealth,
          C.health + PLAYER_MOVEMENT.regenRate * F,
        )),
      K(F),
      ie(F));
  }
  function Q(F) {
    ((C.vel.x = damp(C.vel.x, 0, 5, F)),
      (C.vel.z = damp(C.vel.z, 0, 5, F)),
      (C.vel.y -= PLAYER_MOVEMENT.gravity * F));
    try {
      let X = context.physics.moveCapsule(
        C.pos,
        C.vel,
        F,
        PLAYER_DIMENSIONS.radius,
        0.6,
        l,
      );
      l = !!(X && X.onGround);
    } catch {}
    (C.pos.y < (context.level?.killY ?? -30) &&
      ((C.pos.y = context.level?.killY ?? -30), (C.vel.y = 0)),
      (C.speed = 0),
      (C.sprinting = !1),
      (f = damp(f, 0, 10, F)),
      (p *= 0.9),
      (d *= 0.9));
  }
  function K(F) {
    let X = C.downed ? PLAYER_DIMENSIONS.crouchEye * 0.6 : C.crouching ? PLAYER_DIMENSIONS.crouchEye : PLAYER_DIMENSIONS.eye,
      ne = 0,
      re = 0;
    if (C.alive) F > 0 ? (s = damp(s, X, PLAYER_MOVEMENT.eyeRate, F)) : (s = X);
    else {
      let Z = smoothstep(0, 0.85, z),
        J = Z * Z;
      ((X = lerp(PLAYER_DIMENSIONS.eye, 0.22, J)),
        (s = damp(s, X, 18, F)),
        (ne = 1.15 * J),
        (re = -0.25 * Z + 0.12 * Math.sin(Z * Math.PI)));
    }
    if (F > 0) {
      let Z = -g.x * 150 - g.v * 17;
      ((g.v += Z * F),
        (g.x += g.v * F),
        (g.x = clamp(g.x, -PLAYER_MOVEMENT.landDipMax, 0.05)),
        (A -= F),
        A <= 0 &&
          ((x = damp(x, 0, PLAYER_MOVEMENT.recoilRecover, F)),
          (y = damp(y, 0, PLAYER_MOVEMENT.recoilRecover, F))),
        (b = damp(b, x, PLAYER_MOVEMENT.recoilApply, F)),
        (m = damp(m, y, PLAYER_MOVEMENT.recoilApply, F)),
        (_ = Math.max(0, _ - PLAYER_MOVEMENT.shakeDecay * F)),
        (M += F));
    }
    let $ = Math.sin(C.yaw),
      ue = Math.cos(C.yaw);
    C.eye.set(C.pos.x + p * ue, C.pos.y + s + d + g.x, C.pos.z - p * $);
    const leaning = leanController.update(
      F,
      C.alive && C.enabled && !C.sprinting && !C.climbing
        ? context.input.lean
        : 0,
      C.eye,
      C.yaw,
      context.physics,
    );
    C.lean = leaning.amount;
    C.eye.copy(leaning.eye);
    let pitch = C.pitch + b, yaw = C.yaw + m;
    if (recoilPulse) {
      recoilPulse.t += F;
      const { t, hold, end } = recoilPulse;
      if (t >= end || !C.alive || C.downed) recoilPulse = null;
      else {
        const strength = smoothstep(0, .026, t) * (1 - smoothstep(hold, end, t));
        pitch += recoilPulse.pitch * strength;
        yaw += recoilPulse.yaw * strength;
      }
    }
    // A grenade went off close by (raid.dazed, src/combat/blast.js): the aim wanders, the view trembles.
    const ringing = C.alive ? (context.raid?.dazed || 0) * (calm?.matches ? 0.3 : 1) : 0;
    if (ringing > 0) {
      pitch += ringing * 0.011 * (Math.sin(M * 2.9) + 0.5 * Math.sin(M * 5.3 + 1.2));
      yaw += ringing * 0.013 * (Math.sin(M * 2.3 + 0.8) + 0.5 * Math.sin(M * 4.7));
    }
    let me = clamp(pitch, -1.55, 1.55),
      ee = yaw;
    (T.set(me, ee, 0, "YXZ"), C.forward.set(0, 0, -1).applyEuler(T));
    let B = _ * _,
      P = M,
      V =
        B *
        PLAYER_MOVEMENT.shakePitch *
        (Math.sin(P * 43.1) + 0.6 * Math.sin(P * 71.7 + 1.3)),
      Y =
        B *
        PLAYER_MOVEMENT.shakeYaw *
        (Math.sin(P * 37.3 + 2.1) + 0.6 * Math.sin(P * 83.9)),
      L =
        B *
        PLAYER_MOVEMENT.shakeRoll *
        (Math.sin(P * 29.7 + 0.7) + 0.5 * Math.sin(P * 61.3 + 4));
    if (ringing > 0) {
      V += ringing * 0.0032 * (Math.sin(P * 57) + 0.6 * Math.sin(P * 83 + 1.7));
      Y += ringing * 0.0032 * (Math.sin(P * 67 + 0.6) + 0.6 * Math.sin(P * 47 + 2.9));
      L += ringing * (0.02 * Math.sin(P * 3.1 + 0.4) + 0.004 * Math.sin(P * 71));
    }
    if (
      (e.position.copy(C.eye),
      e.rotation.set(
        me + V + re + g.x * 0.12 + C.viewKick.pitch,
        ee + Y + C.viewKick.yaw,
        v + L + ne + p * 0.35 + leaning.roll + C.viewKick.roll,
        "YXZ",
      ),
      !context.params || !context.params.fov)
    ) {
      // Track hip/sprint separately. A real weapon applies magnification
      // after its ADS animation advances, before the world and scope render.
      const weapon = context.weapon;
      let target = C.baseFov + (C.sprinting ? PLAYER_MOVEMENT.fovSprint : 0);
      if (!weapon?.zoom) target = lerp(target, PLAYER_MOVEMENT.fovAds, C.ads);
      H = F > 0 ? damp(H, target, 7, F) : target;
      if (Math.abs(H - target) < 0.001) H = target;
      if (F > 0 && weapon?.zoom && weapon.ads > 0) return;
      if (e.fov !== H) {
        e.fov = H;
        e.updateProjectionMatrix();
      }
    }
  }
  function ie(F) {
    ((w = Math.max(0, w - F * 1.9)), (C.hurtPulse = w));
    let X = C.alive ? smoothstep(0.55, 0.12, C.health / C.maxHealth) : 1;
    S = damp(S, X, 4, F);
    let ne = t();
    ((ne.damage = w), (ne.lowHealth = S), (ne.ads = C.ads));
  }
  return C;
}

export { createPlayer, PLAYER_MOVEMENT, JUMP_SPEED, AIR_JUMP_SPEED };
