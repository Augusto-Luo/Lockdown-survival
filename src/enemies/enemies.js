import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
  defineModuleExports,
} from "../vendor/three-r180.js";
import { currentTarget } from "../combat/combatants.js";
import { createRandom } from "../core/random.js";
import { mergeGeometries } from "../core/geometry.js";
import { createDroneModel, createWalkerModel } from "./models.js";
import { WALKER_TUNING, createWalker } from "./walker.js";
import { DRONE_TUNING, createDrone } from "./drone.js";
import { bodyLooks, loadHumanShells, syncHumanLook } from "./human-shells.js";
import { DISSOLVE, createDissolve } from "../effects/dissolve.js";
import { applySquadDetail } from "./bodies/squad-detail.js";
import { createRobotThreats } from "./bodies/robot-threats.js";
import { showcaseBodies } from "./bodies/showcase.js";
import { createSquadTactics } from "./squad-tactics.js";
import { rouse } from "./hanging.js";

import { createQueryBudget } from "./tactical-navigation.js";
import { resetPerception, observePlayer, queueSound, deliverSound } from "./perception.js";

var enemiesShowcaseModule = {};

defineModuleExports(enemiesShowcaseModule, {
  TUNE: () => ENEMY_TUNING,
  create: () => createEnemies,
  showcase: () => showcaseEnemies,
});

var ENEMY_TUNING = {
  gull: WALKER_TUNING,
  hound: DRONE_TUNING,
  sightRange: 26,
  sightCone: 200,
  loseSight: 2,
  searchTime: 3.5,
  investigateTime: 5,
  hearRadius: 22,
  rallyRadius: 12,
  forgetOutsideSeconds: 1.5,
  maxTokens: 2,
  maxTokensCrowd: 3,
  tokenGap: 0.8,
  exposureUp: 0.1,
  exposureDown: 0.45,
  poolGulls: 10,
  poolHounds: 45, // both squads, the garrison with its last Mini-Boss, the strays, and the squads down on beacons
  maxWrecks: DISSOLVE.bodies, // the dead that are still coming apart; one more and the oldest is cut short
  maxBolts: 32,
};

var BC = Math.cos(((ENEMY_TUNING.sightCone / 2) * Math.PI) / 180);

const enemySightRange = (enemy) => enemy.sightRange || ENEMY_TUNING.sightRange;
const enemyPursuitRange = (enemy) => enemy.pursuitRange || enemySightRange(enemy);

var oM = new Vector3();

var pz = new Vector3();

var Qv = new Vector3();

var rM = new Quaternion();

var aM = new Matrix4();

var lM = new Vector3(1, 1, 1);

var OC = new Vector3(0, 0, 1);

var mz = new Vector3(0, -1, 0);

var cM = new Vector3();

var uM = new Vector3();

async function createEnemies(context) {
  let e = createRandom(+((context.params && context.params.eseed) || 9001)),
    t = [],
    n = [],
    s = new Group();
  ((s.name = "enemies"), context.scene.add(s));
  let o = context.mats.emissive(16777215, 1),
    r = o && o.isMeshBasicMaterial ? o.clone() : new MeshBasicMaterial();
  (r.color.setRGB(1, 1, 1), (r.vertexColors = !0), (r.needsUpdate = !0));
  let a = context.mats.emissive(16752704, 6),
    l =
      a && a.isMeshBasicMaterial
        ? a
        : new MeshBasicMaterial({
            color: 16752704,
          }),
    c = o && o.toneMapped !== void 0 ? o.toneMapped : !0,
    u = {
      shell: context.mats.get("armor_white", {
        triplanar: !0,
        vertexColors: !0,
      }),
      metal: context.mats.get("gunmetal", {
        triplanar: !0,
        vertexColors: !0,
      }),
      glow: r,
      lensBase: l,
      disc: new MeshBasicMaterial({
        color: 789775,
        transparent: !0,
        opacity: 0.42,
        depthWrite: !1,
        side: DoubleSide,
        toneMapped: c,
      }),
      cone: new ShaderMaterial({
        uniforms: {
          uColor: {
            value: new Color(1, 0.9, 0.74),
          },
          uGain: {
            value: 0.085,
          },
        },
        vertexShader: `
        #include <common>
        #include <skinning_pars_vertex>
        varying float vT; varying vec3 vN; varying vec3 vV;
        void main() {
          #include <beginnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
          vN = normalMatrix * objectNormal; vV = -mv.xyz; vT = 1.0 - uv.y;
          gl_Position = projectionMatrix * mv;
        }`,
        fragmentShader: `
        uniform vec3 uColor; uniform float uGain;
        varying float vT; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = abs(dot(normalize(vN), normalize(vV)));
          f = f * f * (3.0 - 2.0 * f);
          float t = clamp(vT, 0.0, 1.0);
          float k = pow(1.0 - t, 1.7) * (0.35 + 0.65 * smoothstep(0.0, 0.06, t));
          gl_FragColor = vec4(uColor * (uGain * f * k), 1.0);
        }`,
        transparent: !0,
        blending: AdditiveBlending,
        depthWrite: !1,
        side: DoubleSide,
        fog: !1,
      }),
    },
    h = {
      G: context,
      rng: e,
      list: t,
      t: 0,
      playerSpeed: 0,
      pathBudget: createQueryBudget(),
      coverBudget: createQueryBudget(),
      investigateTime: ENEMY_TUNING.investigateTime,
      tokens: 0,
      tokenT: -9,
      lastType: "",
      wantT: {
        gull: -9,
        hound: -9,
      },
      mergeSimple: (T) => mergeGeometries(T, !1),
      inCombatRange(T) {
        const player = currentTarget(T, context.player);
        return (
          !!player &&
          player.alive !== false &&
          T.pos.distanceToSquared(player.pos) < enemyPursuitRange(T) ** 2
        );
      },
      inFireRange(T) {
        const player = currentTarget(T, context.player);
        const range = T.fireRange || ENEMY_TUNING[T.type]?.fireRange || ENEMY_TUNING.sightRange;
        return !!player && player.alive !== false && T.pos.distanceToSquared(player.pos) < range * range;
      },
      forget(T) {
        h.releaseToken(T);
        T.mode = "patrol";
        T.modeT = T.seeT = T.noSeeT = T.exposure = T.rangeLostT = 0;
        T.los = false;
        T.home.copy(T.pos);
        T.lastKnown.copy(T.pos);
        resetPerception(T);
        T.reportUntil = 0;
        T.hasGoal = false;
        T.path = null;
        T.speed = T.maxSpeed = 0;
        T.vel?.set(0, 0, 0);
        T.push?.set(0, 0, 0);
        T.atk = "idle";
        T.es = "move";
        T.atkT = T.esT = T.shots = 0;
      },
      requestToken(T) {
        if (!h.inFireRange(T)) {
          h.releaseToken(T);
          return false;
        }
        // Independent duels never consume the player-facing volley budget.
        if (T.hunt?.target && T.hunt.target !== context.player) return true;
        if (T.hasToken) return !0;
        let D = 0;
        for (let Q of t) Q.alive && D++;
        let C = (D > 5 ? ENEMY_TUNING.maxTokensCrowd : ENEMY_TUNING.maxTokens) +
            (t.some((enemy) => enemy.alive && enemy.squadRole === "leader" && enemy.mode === "engage") ? 1 : 0),
          G = h.t - h.tokenT,
          j = T.type === "gull" ? "hound" : "gull",
          N =
            h.lastType === T.type &&
            h.t - h.wantT[j] < 0.5 &&
            G < ENEMY_TUNING.tokenGap * 2.2;
        return h.tokens >= C || G < ENEMY_TUNING.tokenGap || N
          ? ((h.wantT[T.type] = h.t), !1)
          : (h.tokens++,
            (h.tokenT = h.t),
            (h.lastType = T.type),
            (T.hasToken = !0),
            !0);
      },
      releaseToken(T) {
        T.hasToken &&
          ((T.hasToken = !1), (h.tokens = Math.max(0, h.tokens - 1)));
      },
      think(T, D, C) {
        let G = currentTarget(T, context.player);
        if (T.passive || !G) {
          T.los = !1;
          return;
        }
        T.suppression = Math.max(0, T.suppression - D * 0.75);
        if (!T.hunt && deliverSound(T, h.t)) {
          T.modeT = ENEMY_TUNING.investigateTime + e();
          if (T.mode !== "engage") T.mode = "investigate";
          context.events.emit("enemy:alert", { enemy: T, noise: true });
        }
        // Check the leash every update, independently of the staggered sight
        // sample. A cached ray cannot extend an attack beyond this enemy's range.
        const withinLeash = h.inCombatRange(T);
        if (!withinLeash) {
          T.los = false;
          // A soldier cannot infer a hidden player's escape across the leash.
          // Retire the pursuit when its own evidence expires or lies too far away.
          const remembered = T.archetype && T.pos.distanceToSquared(T.lastKnown) < enemyPursuitRange(T) ** 2;
          T.rangeLostT = remembered ? 0 : (T.rangeLostT || 0) + D;
          if (
            G.alive === false ||
            (T.mode !== "patrol" && !(T.reportUntil > h.t) &&
              T.rangeLostT >= ENEMY_TUNING.forgetOutsideSeconds)
          ) {
            h.forget(T);
            return;
          }
        } else T.rangeLostT = 0;
        if (T.los && T.pos.distanceToSquared(G.pos) >= enemySightRange(T) ** 2) T.los = false;
        if (((T.senseT -= D), T.senseT <= 0)) {
          T.senseT = 0.075 + e() * 0.04;
          let j = !1;
          if (withinLeash) {
            let N = G.eye || G.pos,
              Q = N.x - T.sensor.x,
              K = N.y - T.sensor.y,
              ie = N.z - T.sensor.z,
              F = Math.hypot(Q, K, ie);
            if (F < enemySightRange(T)) {
              let X = Math.hypot(Q, ie) || 1e-4,
                ne = (Q * T.fwd.x + ie * T.fwd.z) / X;
              (ne > BC || F < 3.5) &&
                (j = context.physics.lineOfSight(T.sensor, N));
            }
          }
          if (j) observePlayer(T, G, G === context.player ? context.weapon : null, h.t);
          if (T.los !== j) T.bursts = 0;
          T.los = j;
        }
        (T.los
          ? ((T.seeT += D),
            (T.noSeeT = 0),
            (T.exposure = Math.min(
              1,
              T.exposure + D * (T.aimSpeed || ENEMY_TUNING.exposureUp),
            )))
          : ((T.noSeeT += D),
            (T.seeT = Math.max(0, T.seeT - D * 0.6)),
            (T.exposure = Math.max(
              0,
              T.exposure - D * ENEMY_TUNING.exposureDown,
            ))),
          T.mode === "engage"
            ? (T.noSeeT > (T.loseSight || ENEMY_TUNING.loseSight) || G.alive === !1) &&
              ((T.mode = "search"),
              (T.modeT = (T.searchTime || ENEMY_TUNING.searchTime) + e()),
              h.releaseToken(T))
            : T.los && T.seeT > C * (T.reactionMultiplier || 1) * (T.mode === "patrol" ? 1 : 0.45)
              ? ((T.mode = "engage"),
                (T.noSeeT = 0),
                context.events.emit("enemy:alert", {
                  enemy: T,
                }),
                h.rally(T.pos, T.rallyRadius || ENEMY_TUNING.rallyRadius, T.lastKnown, T))
              : T.mode !== "patrol" && !T.listening &&
                ((T.modeT -= D), T.modeT <= 0 && h.forget(T)));
      },
      rally(T, D, C, G) {
        if (G?.hunt) return;
        const radius = Math.min(G?.rallyRadius || ENEMY_TUNING.rallyRadius, Math.max(0, D));
        for (const ally of t) {
          if (ally.hunt || ally === G || !ally.alive || ally.passive || ally.mode === "engage" ||
              ally.pos.distanceToSquared(T) > radius * radius ||
              ally.pos.distanceToSquared(C) >= enemySightRange(ally) ** 2) continue;
          ally.lastKnown.copy(C);
          ally.lastEye.copy(C).y += 1.25;
          ally.evidenceAt = h.t;
          ally.listening = false;
          ally.mode = "investigate";
          ally.rangeLostT = 0;
          ally.modeT = ENEMY_TUNING.investigateTime + e();
        }
      },
      provoke(T) {
        if (T.passive || !T.alive || !h.inCombatRange(T)) return;
        T.suppression = 1;
        if (T.mode === "patrol") {
          // An impact is information about the victim's location only.
          T.lastKnown.copy(T.pos);
          T.lastEye.copy(T.pos).y += 1.25;
          T.mode = "investigate";
          T.modeT = ENEMY_TUNING.investigateTime;
        }
        h.rally(T.pos, T.rallyRadius || ENEMY_TUNING.rallyRadius,
          Number.isFinite(T.evidenceAt) ? T.lastKnown : T.pos, T);
      },
      // One of the hanging garrison is woken by `source`, and the ones around it with it (hanging.js).
      rouse(T, source) {
        const match = T.hunt?.match;
        return match?.config.hanging && !T.remote ? rouse(T, source, t, match.config.hanging, match.rng) : 0;
      },
      // A squad on a short watch (BOUNTY.elites.reply) answers a hit from beyond it. Everyone in
      // the squad learns where the shot came from and can see and shoot that far for a while; the
      // first thing they do with it is get behind something (drone.js `strained`).
      alarm(T, source) {
        const tune = T.reply, match = T.hunt?.match;
        if (!tune || !match || !source?.pos || !T.alive) return;
        const now = match.rules.state.time;
        for (const unit of t) {
          if (!unit.alive || unit.passive || !unit.hunt || unit.reply !== tune || unit.squadId !== T.squadId) continue;
          const distance = unit.pos.distanceTo(source.pos);
          // `post`: where it stood when the shot came, to step back out to after the duck.
          unit.alarm = { by: source, until: now + tune.time, end: now + tune.hold, post: unit.alarm?.post || unit.pos.clone() };
          unit.sightRange = Math.max(unit.watch, Math.min(unit.pursuitRange, distance + tune.margin));
          unit.fireRange = Math.max(unit.difficulty.fireRange, Math.min(unit.pursuitRange, distance + tune.margin / 2));
          if (unit.hunt.target !== source) {
            unit.lastKnown.copy(source.pos);
            unit.lastEye.copy(source.eye || source.pos);
            if (!source.eye) unit.lastEye.y += 1.25;
            unit.evidenceAt = h.t;
            unit.hunt.thinkAt = 0;
            if (unit.mode === "patrol") {
              unit.mode = "investigate";
              unit.modeT = ENEMY_TUNING.investigateTime;
            }
          }
          if (distance > unit.watch && now >= (unit.hunt.duckRest || 0)) {
            unit.casualtyUntil = Math.max(unit.casualtyUntil, h.t + tune.duck);
            unit.hunt.duckUntil = now + tune.duck;
            unit.hunt.duckRest = now + tune.rest;
          }
        }
      },
      fireBolt(T, D, C) {
        let G = null;
        for (let j = 0; j < g.length; j++)
          if (!g[j].on) {
            G = g[j];
            break;
          }
        G &&
          ((G.on = !0),
          (G.life = 1.3),
          G.pos.copy(T),
          G.dir.copy(D),
          G.from.copy(T),
          (G.len = 0));
      },
      addWreck(T) {
        for (n.push(T); n.length > ENEMY_TUNING.maxWrecks;) {
          let D = n.shift();
          D.cut = D.active; // (not here: whoever killed this one may be going through the list)
        }
      },
      // Out of the world and back into the pool. `spent`: the how manieth to go (0: rested). Its seat
      // in the match may still be waiting for a new body (3v3 对抗) and until then means this one
      // (see spawn).
      retire(T) {
        T._retired?.();
        T._deactivate();
        T.spent = ++retired;
        let D = t.indexOf(T);
        (D >= 0 && t.splice(D, 1),
          (D = n.indexOf(T)),
          D >= 0 && n.splice(D, 1));
      },
    },
    f = createDroneModel(),
    p = createWalkerModel(),
    dissolve = (h.dissolve = createDissolve(context, s)),
    d = [],
    v = [],
    humanShells =
      context.campus && !context.showcase
        ? await loadHumanShells().catch((error) => {
            console.warn(`[enemies] human shells unavailable: ${error?.message || error}`);
            return [];
          })
        : [];
  for (let T = 0; T < ENEMY_TUNING.poolGulls; T++) {
    let D = createWalker(h, f, u, T);
    ((D.spent = 0), d.push(D), s.add(D.rig.group));
  }
  for (let T = 0; T < ENEMY_TUNING.poolHounds; T++) {
    let D = createDrone(h, p, u, T, humanShells[T % Math.max(1, humanShells.length)] || null);
    ((D.spent = 0), v.push(D), s.add(D.rig.group));
  }
  if (humanShells.length) dissolve.warm(await bodyLooks(), v[0].rig.human);
  let threats = null;
  const squadTactics = createSquadTactics(context, t, e);
  let g = [];
  for (let T = 0; T < ENEMY_TUNING.maxBolts; T++)
    g.push({
      on: !1,
      life: 0,
      len: 0,
      pos: new Vector3(),
      dir: new Vector3(),
      from: new Vector3(),
    });
  let x = new CylinderGeometry(0.016, 0.03, 1, 6, 1);
  (x.rotateX(Math.PI / 2), x.translate(0, 0, -0.5));
  let y = context.mats.emissive(16738858, 14),
    b =
      y && y.isMeshBasicMaterial
        ? y
        : new MeshBasicMaterial({
            color: new Color(16738858).multiplyScalar(14),
          }),
    m = new InstancedMesh(x, b, ENEMY_TUNING.maxBolts);
  ((m.frustumCulled = !1),
    (m.castShadow = !1),
    (m.receiveShadow = !1),
    (m.count = 0),
    m.instanceMatrix.setUsage(DynamicDrawUsage),
    s.add(m));
  let A = {
    point: new Vector3(),
    normal: new Vector3(),
    dist: 0,
    surface: "concrete",
    enemy: null,
    part: null,
    dir: new Vector3(),
    from: "enemy",
  };
  function _(T) {
    let D = context.player,
      C = 0;
    for (let G = 0; G < g.length; G++) {
      let j = g[G];
      if (!j.on) continue;
      let N = ENEMY_TUNING.gull.boltSpeed * T;
      j.life -= T;
      let Q = context.physics.raycast(j.pos, j.dir, N),
        K = Q ? Q.dist : N,
        ie = !1;
      if (
        (D &&
          D.alive !== !1 &&
          (oM.copy(j.pos).addScaledVector(j.dir, K),
          cM.set(D.pos.x, D.pos.y + 0.35, D.pos.z),
          uM.set(D.pos.x, D.pos.y + (D.crouching ? 1 : 1.5), D.pos.z),
          // Keep the body's swept capsule and test the displaced exposed head
          // against the same world-clipped segment. The head radius is .18 m;
          // expanding it by the bolt's .08 m radius catches grazing projectiles.
          (HC(j.pos, oM, cM, uM) < 0.36 * 0.36 ||
            (Math.abs(D.lean || 0) > 0.02 &&
              D.eye &&
              HC(j.pos, oM, D.eye, D.eye) < (0.18 + 0.08) ** 2)) &&
            (ie = !0)),
        ie)
      ) {
        (D.damage(ENEMY_TUNING.gull.boltDamage, j.from), (j.on = !1));
        continue;
      }
      if (Q) {
        (A.point.copy(Q.point),
          A.normal.copy(Q.normal),
          (A.dist = Q.dist),
          (A.surface = Q.surface),
          A.dir.copy(j.dir),
          context.events.emit("impact", A),
          (j.on = !1));
        continue;
      }
      if (j.life <= 0) {
        j.on = !1;
        continue;
      }
      (j.pos.addScaledVector(j.dir, N),
        (j.len = Math.min(1.5, j.len + N)),
        rM.setFromUnitVectors(OC, j.dir),
        lM.set(1, 1, Math.max(0.2, j.len)),
        aM.compose(j.pos, rM, lM),
        m.setMatrixAt(C++, aM));
    }
    (C || m.count) && ((m.count = C), (m.instanceMatrix.needsUpdate = !0));
  }
  let M = null,
    E = !1,
    w = 0,
    S = new Vector3(),
    z = 0;
  function H(T) {
    if (!E) {
      E = !0;
      try {
        M =
          context.render &&
          context.render.lightPool &&
          context.render.lightPool.acquire
            ? context.render.lightPool.acquire()
            : null;
      } catch {
        M = null;
      }
      M &&
        M.light &&
        (M.light.color.setRGB(1, 0.9, 0.75), (M.light.distance = 9));
    }
    if (!M || !M.light) return;
    let D = null,
      C = 3600,
      G = context.camera ? context.camera.position : null;
    for (let N of t) {
      if (N.type !== "gull" || !N.alive) continue;
      let Q = G ? N.pos.distanceToSquared(G) : 0;
      Q < C && ((C = Q), (D = N));
    }
    let j = 0;
    if (D) {
      if (((w -= T), w <= 0)) {
        w = 0.1;
        let N = D.yaw + D.gy,
          Q = Math.cos(D.gp);
        Qv.set(Math.sin(N) * Q, -Math.sin(D.gp), Math.cos(N) * Q).normalize();
        let K = context.physics.raycast(D.sensor, Qv, 14);
        (S.copy(D.sensor).addScaledVector(Qv, (K ? K.dist : 8) - 0.6),
          (z = K ? 1 : 0.3));
      }
      ((j = 26 * z), M.light.position.lerp(S, 1 - Math.exp(-12 * T)));
    }
    M.light.intensity += (j - M.light.intensity) * (1 - Math.exp(-8 * T));
  }
  let lastLoot = null;
  let O = 1,
    retired = 0,
    q = 0,
    U = {
      list: t,
      TUNE: ENEMY_TUNING,
      spawn(T, D, C = {}) {
        let G = T === "gull" ? d : T === "hound" ? v : null;
        if (!G) return null;
        let j = null;
        for (let N of G) {
          if (N.active) continue;
          // The one that has been out the longest: whoever still looks at a body that fell a moment
          // ago must not see it get up as somebody else. One that is still a seat's (retire) goes last.
          let last = Boolean(N.spent && N.hunt) - Boolean(j?.spent && j.hunt);
          if (!j || last < 0 || (!last && N.spent < j.spent)) j = N;
        }
        if (!j && T === "hound" && n.length) {
          let N = n[0];
          (h.retire(N), (j = N));
        }
        if (
          C.state === "alert" &&
          D.distanceToSquared(C.target || D) >=
            (C.sightRange || ENEMY_TUNING.sightRange) ** 2
        ) {
          C = { ...C, state: "patrol", target: D };
        }
        return j
          ? ((j.id = O++),
            (j.spent = 0),
            t.push(j),
            j._activate(D, C),
            resetPerception(j),
            C.state === "alert" && C.target && (j.evidenceAt = h.t),
            (j.rangeLostT = 0),
            context.events.emit("enemy:spawn", {
              enemy: j,
            }),
            j)
          : null;
      },
      raycast(T, D, C = 300, ignore = null) {
        let G = null;
        for (let j = 0; j < t.length; j++) {
          let N = t[j];
          if (!N.alive || N.absent || N === ignore) continue;
          let Q = N.pos.x - T.x,
            K = N.pos.y + (N.hang ? 1 + N.hover : N.type === "hound" ? 0.6 : 0) - T.y,
            ie = N.pos.z - T.z,
            F = Q * D.x + K * D.y + ie * D.z;
          F < -1.5 ||
            F > C + 1.5 ||
            Q * Q + K * K + ie * ie - F * F > (N.hang ? 2.4 : 1.7) ||
            (G ||
              (G = {
                dist: 1 / 0,
                point: new Vector3(),
                normal: new Vector3(),
                enemy: null,
                part: "body",
              }),
            N._raycast(T, D, C, G));
        }
        return G && G.enemy ? G : null;
      },
      updateSquadDetail(camera, quality) {
        for (const enemy of t) {
          const human = enemy.rig.human;
          if (human?.suit && enemy.rig.group.visible) applySquadDetail(human, quality, camera, enemy.pos);
        }
      },
      rouse: (enemy, source) => h.rouse(enemy, source),
      // One leaves the world alive: nobody killed it, and nothing of it stays. At once, or up in the
      // light of a beacon at `centre`.
      retire: (enemy) => enemy.active && h.retire(enemy),
      depart: (enemy, centre, tune) => { if (enemy.active && enemy.alive) enemy._depart(centre, tune); },
      aliveCount() {
        let T = 0;
        for (let D of t) D.alive && T++;
        return T;
      },
      clear() {
        for (let T of [...d, ...v]) {
          T.active && T._deactivate();
          T.spent = 0;
        }
        dissolve.clear();
        ((t.length = 0), (n.length = 0), (h.tokens = 0));
        threats?.clear();
        squadTactics.clear();
        h.pathBudget.clear();
        h.coverBudget.clear();
        h.tokenT = h.wantT.gull = h.wantT.hound = -9;
        h.lastType = "";
        q = 0;
        lastLoot = null;
        for (let T of g) T.on = !1;
        ((m.count = 0), M && M.light && (M.light.intensity = 0));
      },
      alert(T, D = ENEMY_TUNING.hearRadius) {
        const radius = Math.min(ENEMY_TUNING.hearRadius, Math.max(0, D));
        if (!radius) return;
        for (const enemy of t) {
          if (enemy.alive && !enemy.passive && !enemy.hunt) queueSound(enemy, T, radius, h.t, e);
        }
      },
      update(T) {
        if (T <= 0) return;
        (T > 0.05 && (T = 0.05), (h.t += T), (q -= T));
        let D = context.player;
        if (D) {
          let C = D.vel ? Math.hypot(D.vel.x, D.vel.z) : D.speed || 0;
          h.playerSpeed += (C - h.playerSpeed) * (1 - Math.exp(-6 * T));
        }
        const loot = context.raid?.search?.target || context.raid?.container;
        if (loot && loot !== lastLoot && loot.pos) U.alert(loot.pos, 8);
        lastLoot = loot;
        h.pathBudget.beginFrame();
        h.coverBudget.beginFrame();
        squadTactics.update(T);
        dissolve.update(T);
        for (let C = t.length - 1; C >= 0; C--) {
          // Nobody near: it stands still. One that is dead or on its way down goes on regardless.
          const unit = t[C];
          if (!unit.hunt?.standby || !unit.alive || (unit.hang && !unit.hang.asleep)) unit._update(T);
        }
        threats?.clear();
        if (humanShells.length && context.camera) {
          threats ??= createRobotThreats(s, ENEMY_TUNING.poolHounds);
          for (const enemy of t) {
            const human = enemy.rig.human;
            if (!human || !enemy.alive || enemy.absent || !enemy.rig.group.visible) continue;
            // Distant rigs skip animation. Give them their new look even if
            // the pooled body's previous role was on a different team.
            if (enemy.hunt?.distant || enemy.hunt?.standby) syncHumanLook(human, enemy);
            else if (!enemy.hunter && !enemy.passive && !enemy.hang) threats.add(human, context.camera, context.physics);
          }
        }
        (_(T), H(T));
      },
      debug: {
        ctx: h,
        gulls: d,
        hounds: v,
        wrecks: n,
        bolts: g,
        squads: squadTactics.states,
        dissolve,
        mats: u,
        tris: {
          gull: f.tris + f.extra.tris,
          hound: p.tris,
        },
      },
    };
  return (
    context.events.on("weapon:fire", (T) => {
      if (q > 0) return;
      q = 0.3;
      let D =
        (T && (T.origin || T.muzzle)) || (context.player && context.player.pos);
      if (D) {
        // The shot event carries eye/muzzle height. Search on its floor.
        pz.copy(D);
        pz.y = context.player?.pos.y ?? D.y;
        U.alert(pz, ENEMY_TUNING.hearRadius);
        if (T?.dir) {
          let wallDistance;
          for (const enemy of t) {
            if (!enemy.alive || enemy.passive) continue;
            Qv.subVectors(enemy.sensor, D);
            const along = Qv.dot(T.dir);
            if (along <= 0 || along > 65 || Qv.lengthSq() - along * along > 2.25) continue;
            wallDistance ??= context.physics.raycast(D, T.dir, 65)?.dist ?? Infinity;
            if (along <= wallDistance + 0.15) enemy.suppression = 1;
          }
        }
      }
    }),
    // The telegraph flare can stay lit for several rounds. Drive the kick
    // from individual shots, including those relayed by a remote player.
    context.events.on("enemy:fire", ({ enemy }) => {
      const human = enemy?.rig?.human;
      if (human) {
        human.shot = 0.45;
        human.recoil = 1;
      }
    }),
    context.events.on("enemy:killed", ({ enemy }) => squadTactics.casualty(enemy)),
    context.events.on("player:step", (event) => {
      if (event?.pos) U.alert(event.pos, context.player?.crouching ? 3 : event.sprint ? 14 : 8);
    }),
    context.events.on("explosion", (T) => {
      T && T.pos && U.alert(T.pos, ENEMY_TUNING.hearRadius);
    }),
    context.events.on("game:state", (T) => {
      T && T.state === "title" && U.clear();
    }),
    U
  );
}

var o0 = new Vector3();

var r0 = new Vector3();

var a0 = new Vector3();

function HC(i, e, t, n) {
  (o0.copy(e).sub(i), r0.copy(n).sub(t), a0.copy(i).sub(t));
  let s = o0.dot(o0),
    o = r0.dot(r0),
    r = r0.dot(a0),
    a,
    l;
  if (s <= 1e-9 && o <= 1e-9) return a0.dot(a0);
  if (s <= 1e-9) ((a = 0), (l = Math.min(1, Math.max(0, r / o))));
  else {
    let f = o0.dot(a0);
    if (o <= 1e-9) ((l = 0), (a = Math.min(1, Math.max(0, -f / s))));
    else {
      let p = o0.dot(r0),
        d = s * o - p * p;
      ((a = d > 1e-9 ? Math.min(1, Math.max(0, (p * r - f * o) / d)) : 0),
        (l = (p * a + r) / o),
        l < 0
          ? ((l = 0), (a = Math.min(1, Math.max(0, -f / s))))
          : l > 1 && ((l = 1), (a = Math.min(1, Math.max(0, (p - f) / s)))));
    }
  }
  let c = a0.x + o0.x * a - r0.x * l,
    u = a0.y + o0.y * a - r0.y * l,
    h = a0.z + o0.z * a - r0.z * l;
  return c * c + u * u + h * h;
}

async function showcaseEnemies(context) {
  // The procedural body sheet needs no enemy pool: see bodies/showcase.js.
  if (context.params.eshow === "bodies") return showcaseBodies(context);
  let e = await createEnemies(context);
  context.enemies = e;
  let t = (l, c, u) => new Vector3(l, c, u),
    n = context.params.eshow || "both",
    s = [3, 1.45, 3.9],
    o = [0.5, 0.95, 0],
    r = 2.6;
  if (n === "gull")
    (e.spawn("gull", t(0, 1.6, 0), {
      passive: !0,
      hover: 1.6,
      patrolRadius: 0.02,
      yaw: 0.7,
    }),
      (s = [1.25, 1.95, 1.45]),
      (o = [0, 1.52, 0]),
      (r = 1.2));
  else if (n === "hound")
    (e.spawn("hound", t(0, 0, 0), {
      passive: !0,
      yaw: 0.9,
      patrolLine: [t(1.6, 0, 1.3), t(-1.6, 0, -1.3)],
    }),
      (s = [2.1, 1, 2.3]),
      (o = [0.5, 0.62, 0.4]),
      (r = 1.25));
  else if (n === "fight")
    (e.spawn("hound", t(-7, 0, -9), {
      state: "alert",
    }),
      e.spawn("hound", t(8, 0, -7), {
        state: "alert",
      }),
      e.spawn("hound", t(0, 0, -14), {
        state: "alert",
      }),
      e.spawn("gull", t(-5, 6, -13), {
        state: "alert",
      }),
      e.spawn("gull", t(9, 6, -11), {
        state: "alert",
      }),
      (s = [5, 2.6, 10]),
      (o = [0, 2.2, -5]),
      (r = 7));
  else if (n === "dead") {
    let l = e.spawn("hound", t(0, 0, 0), {
        passive: !0,
        yaw: 0.8,
      }),
      c = e.spawn("gull", t(-1.6, 3.4, -0.5), {
        passive: !0,
        hover: 3.4,
        patrolRadius: 0.02,
      });
    e.spawn("hound", t(2.2, 0, -1.6), {
      passive: !0,
      yaw: -0.6,
      patrolLine: [t(2.2, 0, -1.6), t(3.4, 0, -3)],
    });
    for (let u = 0; u < 30; u++) e.update(1 / 60);
    l.damage(999, l.pos, t(0.6, 0, -0.8), "body");
    for (let u = 0; u < 110; u++) e.update(1 / 60);
    (c.damage(999, c.pos, t(0, 0, 1), "body"),
      (s = [2.6, 1.3, 3.2]),
      (o = [0, 0.5, 0]),
      (r = 0.42));
  } else
    (e.spawn("gull", t(-0.9, 2.2, -0.2), {
      passive: !0,
      hover: 2.2,
      patrolRadius: 0.25,
      yaw: 0.5,
    }),
      e.spawn("hound", t(0.2, 0, 0.6), {
        passive: !0,
        yaw: 1.2,
        patrolLine: [t(2.6, 0, 1.2), t(-1.8, 0, 0.2)],
      }));
  context.params.epre != null && (r = +context.params.epre);
  for (let l = 0, c = Math.round(r * 60); l < c; l++) e.update(1 / 60);
  let a = !!context.params.efreeze;
  return {
    cam: s,
    target: o,
    update(l) {
      a || e.update(l);
    },
  };
}

export { createEnemies, enemiesShowcaseModule, showcaseEnemies, ENEMY_TUNING };
