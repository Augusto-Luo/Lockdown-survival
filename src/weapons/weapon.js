// Weapon state, firing, reloading, view model and animation integration.
// Marathon arsenal edition: GLB view models, line arms, per-weapon handling.
import {
  Euler,
  Group,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  WebGLRenderTarget,
  defineModuleExports,
} from "../vendor/three-r180.js";
import { vf, zc } from "../core/config.js";
import { clamp, damp, lerp, smoothstep } from "../core/math.js";
import { createRandom } from "../core/random.js";
import { ARSENAL, buildWeaponModel } from "./arsenal.js";
import { ELBOWS, aimLineArm, armKit, createLineArm, dressLineArm } from "./linearms.js";
import { createAimReticle } from "./reticle.js";
import { buildGrips, buildLoad } from "./grips.js";
import { blendHand, playHand, setHand } from "./hand-pose.js";
import { beginHoundReload, advanceHoundReload, moveAction, muzzleKick, poseHound } from "./hound-action.js";
import { boltCues, crossedCues, reloadCues } from "./handling-cues.js";
import { createMuzzleSmoke } from "./muzzle-smoke.js";
import { weaponShotProfile } from "./damage.js";
import { N_, Wv } from "./rig.js";
import {
  HIP_SPREAD,
  createSpreadState,
  resetSpreadState,
  sampleShotDirection,
  updateSpread,
} from "./spread.js";

var weaponShowcaseModule = {};

defineModuleExports(weaponShowcaseModule, {
  create: () => createWeapon,
  showcase: () => showcaseWeapon,
});

const SMOKE = [0.62, 0.64, 0.67];
var gi = Vector3;
var fm = Quaternion;

// Hip / sprint / reload poses shared by every weapon (grip-anchored models).
var eu = {
  p: [0.1, -0.2, -0.4],
  r: [0.034, 0.085, -0.03],
};
var tu = {
  p: [-0.035, 0.004, 0.03],
  r: [-0.04, 0.62, 0.26],
};
var nu = {
  p: [-0.03, 0.1, -0.02],
  r: [0.46, 0.22, -0.8],
};
// Reload presentation per feed system. "mag" keeps the shared pose above;
// tube-fed guns roll further to expose the loading port and revolvers tip
// muzzle-up so the cylinder can be emptied.
var RELOAD_POSES = {
  mag: nu,
  tube: { p: [-0.19, 0.088, 0.036], r: [0.38, 0.33, 0.61], fixed: true },
  shells: { p: [-0.025, 0.075, -0.03], r: [0.3, 0.2, -1.02] },
  drum: { p: [0, 0, 0], r: [0, 0, 0], fixed: true }, // keyed in poseHound
  cylinder: { p: [-0.07, 0.06, 0.03], r: [0.72, 0.12, -0.5] },
  // A break-action is swung across the body, muzzle to the left, so the barrels drop in profile
  // and the open breech faces the eye and the loading hand. `fixed`: the pose is where the gun
  // goes, with no shift toward RELOAD_FOCUS (the breech is nowhere near a magazine well).
  break: { p: [-0.034, 0.083, 0.08], r: [-0.012, 0.526, -0.146], fixed: true },
};
var reloadStyle = (def) =>
  def.reloadStyle || (def.magParts && def.magParts.length ? "mag" : def.pellets ? "shells" : "cylinder");
var add3 = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];
// Where the magazine well should sit in camera space while reloading. Each
// weapon gets its own offset so bullpups and pistols present the work too.
var RELOAD_FOCUS = [-0.03, -0.13, -0.46];
function reloadShift(model) {
  let rp = RELOAD_POSES[reloadStyle(model.def)] || nu;
  if (rp.fixed) return [0, 0, 0];
  let well = new Vector3()
      .fromArray(model.anchors.mag)
      .applyEuler(new Euler(rp.r[0], rp.r[1], rp.r[2], "YXZ")),
    shift = [];
  for (let c = 0; c < 3; c++)
    shift[c] = clamp(RELOAD_FOCUS[c] - (eu.p[c] + rp.p[c] + well.getComponent(c)), -0.16, 0.16);
  return shift;
}

var Yo = (i) => ((i = clamp(i, 0, 1)), i * i * i * (i * (6 * i - 15) + 10));
var pa = (i, e) => ({ x: 0, v: 0, k: i, c: e });

function ma(i, e, t) {
  let n = t > 0.012 ? Math.ceil(t / 0.008) : 1,
    s = t / n;
  for (let o = 0; o < n; o++)
    ((i.v += ((e - i.x) * i.k - i.v * i.c) * s), (i.x += i.v * s));
  return i.x;
}

// Optical magnification scales projected height (the cotangent of half FOV).
function zoomFov(fov, zoom) {
  return zoom === 1 ? fov : Math.atan(Math.tan(fov * Math.PI / 360) / zoom) * 360 / Math.PI;
}

async function createWeapon(context) {
  const initialFov = context.camera.fov;
  let e = new Group();
  e.name = "viewmodel-marathon";
  const armMatrix = new Matrix4(),
    armElbow = new Vector3(),
    armRest = new Vector3().fromArray(eu.p),
    holoAt = new Vector3(), holoRest = new Vector3(), holoTurn = new Euler();

  // Lazily build models: only the active primary loads up front so GPU memory
  // and texture units stay bounded; other guns load when first equipped.
  const models = new Map();
  async function ensureModel(def) {
    if (!models.has(def.id)) {
      const loading = buildWeaponModel(def).catch(error => {
        models.delete(def.id);
        throw error;
      });
      models.set(def.id, loading);
    }
    return models.get(def.id);
  }
  let scopeRT = null,
    scopeCam = null,
    scopeSlot = null;

  function ensureScope(slot) {
    if (!slot.model.scopeMaterial) return;
    if (!scopeRT) {
      scopeRT = new WebGLRenderTarget(512, 512);
      scopeCam = new PerspectiveCamera(context.camera.fov, 1, 0.05, 300);
      scopeCam.layers.set(vf);
    }
    scopeSlot = slot;
    slot.model.scopeMaterial.uniforms.uScene.value = scopeRT.texture;
  }
  let arms = armKit();
  function createSlot(model) {
    let root = model.root;
    root.visible = false;
    let armR = createLineArm("right", arms);
    armR.position.set(0, -0.03, 0);
    root.add(armR);
    let armL = createLineArm("left", arms);
    armL.position.fromArray(model.anchors.fore);
    const grips = (root.userData.grips = model.grips ||= buildGrips(model));
    setHand(armR, grips.grip);
    setHand(armL, grips.fore);
    root.add(armL);
    const load = buildLoad(model.def);
    if (load) root.add(load);
    aimLineArm(armR, armElbow.fromArray(ELBOWS.right).sub(armRest));
    aimLineArm(armL, armElbow.fromArray(ELBOWS.left).sub(armRest));
    let flash = N_();
    flash.position.fromArray(model.anchors.muzzle);
    flash.visible = false;
    root.add(flash);
    e.add(root);
    e.traverse((obj) => obj.layers.set(zc));
    ensureScope({ model });
    return {
      model,
      def: model.def,
      reloadShift: reloadShift(model),
      shotProfile: weaponShotProfile(model.def),
      stroke: null,
      root,
      armR,
      armL,
      grips,
      load,
      flash,
      mag: model.mag,
      bolt: model.bolt,
      breech: model.breech || null,
      ammo: model.def.magSize,
      reserve: model.def.reserve,
    };
  }
  // Standalone weapon previews have no backpack. A raid always reads the live stacks.
  const reserveOf = (slot) => context.raid?.ammo?.count(slot.def.id) ?? slot.reserve;
  let slots = [];
  const initialDef =
    ARSENAL.find((d) => d.id === ((context.loadout && context.loadout.primary) || "m77")) ||
    ARSENAL[0];
  slots.push(createSlot(await ensureModel(initialDef)));

  e.traverse((obj) => obj.layers.set(zc));
  context.camera.add(e);
  let reticle = createAimReticle(context);

  // Render the optic after every world update, in the same frame as the eye.
  // The renderer deliberately disables autoClear, so renderWorld also clears
  // the target's depth buffer: retaining it would leave ghost geometry behind.
  context.render?.addPrePass?.(() => {
    const s = cur();
    // A hidden or lowering optic must never keep showing its previous target.
    // All inactive slots fall back to tinted glass, including weapon switches.
    for (const slot of slots) {
      const material = slot.model.scopeMaterial;
      if (material?.uniforms.uActive)
        material.uniforms.uActive.value = slot === s && e.visible ? k.adsE : 0;
    }
    if (!e.visible || !s.model.scopeMaterial || k.adsE <= 0.02) return;
    if (scopeSlot !== s) ensureScope(s);
    const r = context.render;
    const camera = context.camera;
    camera.updateMatrixWorld();
    scopeCam.fov = camera.fov;
    scopeCam.aspect = camera.aspect;
    scopeCam.near = camera.near;
    scopeCam.far = camera.far;
    scopeCam.updateProjectionMatrix();
    scopeCam.position.setFromMatrixPosition(camera.matrixWorld);
    scopeCam.quaternion.setFromRotationMatrix(camera.matrixWorld);
    scopeCam.updateMatrixWorld(true);
    const resolution = s.model.scopeMaterial.uniforms.uResolution.value;
    if (r.advanced && r.resolution) resolution.copy(r.resolution);
    else r.renderer.getDrawingBufferSize(resolution);
    // Match the target's aspect to the eye camera; no stretched intermediary.
    const height = Math.min(512, Math.max(2, Math.round(resolution.y)));
    const width = Math.min(1024, Math.max(2, Math.round(height * camera.aspect)));
    if (scopeRT.width !== width || scopeRT.height !== height)
      scopeRT.setSize(width, height);
    r.renderWorld(scopeCam, scopeRT);
  });

  let ae = context.rng && context.rng.fork ? context.rng.fork() : Math.random,
    spreadState = createSpreadState(),
    smoke = createMuzzleSmoke(createRandom(811)),
    initialPrimary = (context.loadout && context.loadout.primary) || "m77",
    k = {
      t: 0,
      slot: 0,
      primary: initialPrimary,
      carry: [initialPrimary, null],
      switch: null,
      cooldown: 0,
      prevFire: !1,
      dryDone: !1,
      autoReload: -1,
      reload: null,
      burst: 0,
      burstQueue: 0,
      // charge weapons: 0..1, and whether the trigger that built it is still down
      charge: 0,
      charging: !1,
      lastShot: -9,
      bloom: 0,
      heat: 0,
      adsLin: 0,
      adsE: 0,
      sprintT: 0,
      finger: 1,
      reloadW: 0,
      bobPhase: 0,
      bobAmt: 0,
      boltT: 9,
      boltLocked: !1,
      boltSound: -1,
      flashT: 0,
      flashDur: 0.05,
      recPhase: 0,
      wasGround: !0,
      lastVy: 0,
      spreadS: HIP_SPREAD.base,
      idleT: 0,
      inspect: -1,
      useT: 0,
      useActive: false,
      kZ: pa(520, 30),
      kP: pa(380, 26),
      kY: pa(300, 22),
      kR: pa(300, 20),
      swY: pa(110, 15),
      swP: pa(110, 15),
      jY: pa(140, 13),
      jP: pa(140, 13),
      bump: pa(600, 30),
    },
    ce = {
      freeze: !1,
      reloadT: null,
      empty: !1,
      flash: !1,
      noFire: !1,
    },
    cur = () => slots.find((s) => s.def.id === k.carry[k.slot]) || slots[0],
    refreshVisibility = () => {
      for (let s of slots) s.root.visible = s.def.id === k.carry[k.slot];
    },
    ve = {
      root: e,
      debug: ce,
      update: Xe,
      reset: _e,
      setVisible(Me) {
        e.visible = !!Me;
        if (!e.visible) { cancelAim(); ve.interrupt(); }
      },
      muzzleWorld: Re,
      reloadNow: Fe,
      addAmmo(Me) {
        if (context.raid?.ammo) return context.raid.ammo.add(cur().def.id, Me);
        cur().reserve += Me;
        return Me;
      },
      select(Me) {
        if (typeof Me === "number") return Qe(Me);
        let i = k.carry.indexOf(Me);
        if (i >= 0) Qe(i);
        else if (ARSENAL.some((d) => d.id === Me)) this.equip(Me);
      },
      setArmKit(kit) {
        arms = kit;
        for (const s of slots) {
          dressLineArm(s.armL, kit);
          dressLineArm(s.armR, kit);
        }
      },
      async setPrimary(Me, secondary = null) {
        const def = ARSENAL.find((d) => d.id === Me) || ARSENAL[0];
        const model = await ensureModel(def);
        let slot = slots.find((s) => s.def.id === def.id);
        if (!slot) {
          slot = createSlot(model);
          slots.push(slot);
        }
        if (secondary) await this.preload([secondary]);
        cancelAim();
        k.switch = null;
        k.secondary = secondary;
        k.primary = def.id;
        k.carry = [def.id, secondary];
        k.slot = 0;
        refreshVisibility();
      },
      // 3v3 对抗 (src/match/skirmish-rules.js): the guns of the ladder are built ahead of time, so
      // that taking the next one in hand does not wait on a download.
      async preload(ids) {
        for (const id of ids) {
          const def = ARSENAL.find((d) => d.id === id);
          if (!def || slots.some((s) => s.def.id === id)) continue;
          const model = await ensureModel(def);
          if (slots.some((s) => s.def.id === id)) continue;
          slots.push(createSlot(model));
          refreshVisibility();
        }
      },
      // The gun in hand is taken away and `id` comes up in its place: one gun carried, its
      // magazine full, `reserve` rounds spare. With `draw` it is lowered and raised like a switch;
      // without, it is simply there (the player is being put back on their feet).
      async issue(Me, reserve = null, draw = !0) {
        const def = ARSENAL.find((d) => d.id === Me);
        if (!def) return !1;
        let slot = slots.find((s) => s.def.id === Me);
        if (!slot) {
          const model = await ensureModel(def);
          slot = slots.find((s) => s.def.id === Me);
          if (!slot) slots.push((slot = createSlot(model)));
        }
        slot.ammo = def.magSize;
        if (context.raid?.ammo) context.raid.ammo.issue(Me, reserve ?? def.reserve);
        else slot.reserve = reserve ?? def.reserve;
        dropCharge();
        this.interrupt();
        k.burstQueue = 0;
        k.autoReload = -1;
        if (draw && e.visible && k.carry[k.slot] !== Me) {
          k.switch = { t: 0, to: 0, duration: def.switchTime, swapped: !1, issue: Me };
          cur().flash.visible = !1;
        } else {
          cancelAim();
          k.switch = null;
          k.primary = Me;
          k.carry = [Me, null];
          k.slot = 0;
          k.boltLocked = !1;
          refreshVisibility();
        }
        context.events.emit("weapon:switch", { slot: 0, weapon: Me });
        return !0;
      },
      async equip(Me) {
        const def = ARSENAL.find((d) => d.id === Me);
        if (!def) return;
        const model = await ensureModel(def);
        let slot = slots.find((s) => s.def.id === Me);
        if (!slot) {
          slot = createSlot(model);
          slots.push(slot);
        }
        let i = k.carry.indexOf(Me);
        if (i >= 0) return Qe(i);
        let empty = k.carry.indexOf(null);
        if (empty < 0) cancelAim();
        k.carry[empty >= 0 ? empty : k.slot] = Me;
        Qe(empty >= 0 ? empty : k.slot);
      },
      async setLoadout(Me, active = 0) {
        if (!Array.isArray(Me) || Me.length !== 2 || !Me[0]) return !1;
        const ids = Me.filter(Boolean);
        if (ids.some((id) => !ARSENAL.some((d) => d.id === id))) return !1;
        // Resolve every model before touching the current kit. The inventory
        // transaction only commits after this complete loadout is accepted.
        for (const id of ids) {
          const def = ARSENAL.find((d) => d.id === id);
          if (slots.some((s) => s.def.id === id)) continue;
          const model = await ensureModel(def);
          if (!slots.some((s) => s.def.id === id)) slots.push(createSlot(model));
        }
        this.interrupt();
        cancelAim();
        k.carry = [...Me];
        k.primary = k.carry[0];
        k.slot = k.carry[active] ? active : 0;
        k.switch = null;
        k.burstQueue = 0;
        k.reload = null;
        k.reloadW = 0;
        k.boltLocked = cur().ammo <= 0;
        refreshVisibility();
        context.events.emit("weapon:switch", { slot: k.slot, weapon: k.carry[k.slot] });
        return !0;
      },
      // The gun is lowered (healing, repairing, throwing): no fire, aim, reload or switch.
      setUsing(active) {
        k.useActive = !!active;
      },
      // A throw takes the hand off the gun: a reload in progress or a queued burst is dropped.
      // Rounds already seated by the reload stay in the magazine.
      interrupt() {
        let s = cur();
        k.burstQueue = 0;
        k.autoReload = -1;
        k.buffer = 0;
        if (!k.reload) return !1;
        k.reload = null;
        k.reloadW = 0;
        ce.reloadT = null;
        s.mag.position.set(0, 0, 0);
        s.mag.rotation.set(0, 0, 0);
        s.bolt.position.set(0, 0, 0);
        s.armL.position.fromArray(s.model.anchors.fore);
        if (s.def.hound) poseHound(s, null, eu.r);
        context.events.emit("weapon:reload", { phase: "cancel", weapon: s.def.id });
        return !0;
      },
      setWetness(Me) {
        Wv.value = Math.max(0, Math.min(1, +Me || 0));
      },
      snap() {
        k.adsLin = context.input.ads ? 1 : 0;
        for (let Me of ["kZ", "kP", "kY", "kR", "swY", "swP", "jY", "jP", "bump"])
          ((k[Me].x = 0), (k[Me].v = 0));
        k.sprintT = context.player.sprinting ? 1 : 0;
      },
    };

  Object.defineProperties(ve, {
    name: { get: () => cur().def.name },
    id: { get: () => cur().def.id },
    slot: { get: () => k.slot },
    slots: { get: () => k.carry },
    ammo: { get: () => cur().ammo },
    magSize: { get: () => cur().def.magSize },
    reserve: { get: () => reserveOf(cur()) },
    damage: { get: () => cur().def.damage },
    skillRounds: { get: () => cur().def.skillRounds },
    moveScale: { get: () => lerp(cur().def.moveScale, cur().def.adsMoveScale, k.adsE) },
    rpm: { get: () => cur().def.rpm },
    state: {
      get: () =>
        k.useActive
          ? "using"
          : k.reload
            ? "reloading"
          : k.switch
            ? "switching"
            : k.inspect >= 0
              ? "inspect"
              : k.sprintT > 0.5
                ? "sprinting"
                : k.t - k.lastShot < 0.14
                  ? "firing"
                  : "idle",
    },
    ads: { get: () => k.adsE },
    zoom: { get: () => lerp(1, cur().def.zoom, k.adsE) },
    // A charge weapon's coil, 0..1 (1 = ready to let go); null for every other gun.
    charge: { get: () => (cur().def.charge ? k.charge : null) },
    spread: { get: () => Math.max(cur().def.pelletCone || 0, k.spreadS * lerp(cur().def.spreadHip, cur().def.spreadAds, k.adsE)) },
    info: {
      get: () => {
        let tris = 0,
          meshes = 0;
        cur().root.traverse((obj) => {
          if (obj.isMesh) {
            meshes++;
            let g = obj.geometry;
            tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
          }
        });
        return { tris: Math.round(tris), meshes };
      },
    },
  });

  // The coil lets go of what it held (death, a reset): no shot, and the hum stops.
  function dropCharge() {
    if (!(k.charge > 0) && !k.charging) return;
    ((k.charge = 0), (k.charging = !1));
    context.events.emit("weapon:charge", { weapon: null, level: 0, phase: "end" });
  }

  function applyZoom() {
    if (context.params?.fov) return; // Explicit showcase camera override.
    // Magnify the sights as the stock settles. Keep world FOV and mouse
    // sensitivity independent of this close-up on the first-person layer.
    const view = context.viewCamera;
    const viewZoom = lerp(1, cur().def.adsViewZoom ?? 1, k.adsE * k.adsE);
    if (view?.isPerspectiveCamera && view.zoom !== viewZoom) {
      view.zoom = viewZoom;
      view.updateProjectionMatrix();
    }
    const base = context.player?.baseFov ?? initialFov;
    const hip = context.player?.hipFov ?? base;
    const target = zoomFov(lerp(hip, base, k.adsE), ve.zoom);
    if (context.camera.fov !== target) {
      context.camera.fov = target;
      context.camera.updateProjectionMatrix();
    }
  }

  function cancelAim() {
    if (!k.adsLin && !k.adsE) return;
    k.adsLin = k.adsE = 0;
    applyZoom();
    reticle.setVisible(false);
  }

  function _e() {
    cancelAim();
    dropCharge();
    k.carry = [k.primary, k.secondary ?? null];
    k.buffer = 0;
    for (let s of slots) {
      s.stroke = null;
      ((s.ammo = s.def.magSize),
        (s.reserve = s.def.reserve),
        s.mag.position.set(0, 0, 0),
        s.mag.rotation.set(0, 0, 0),
        s.mag.visible = !0,
        s.bolt.position.set(0, 0, 0),
        s.armL.position.fromArray(s.model.anchors.fore),
        s.armL.quaternion.identity(),
        (s.flash.visible = !1));
    }
    Object.assign(k, {
      slot: 0,
      switch: null,
      cooldown: 0,
      prevFire: !1,
      dryDone: !1,
      autoReload: -1,
      reload: null,
      burst: 0,
      burstQueue: 0,
      charge: 0,
      charging: !1,
      lastShot: -9,
      bloom: 0,
      heat: 0,
      adsLin: 0,
      adsE: 0,
      spreadS: HIP_SPREAD.base,
      sprintT: 0,
      finger: 1,
      reloadW: 0,
      boltT: 9,
      boltLocked: !1,
      boltSound: -1,
      flashT: 0,
      idleT: 0,
      inspect: -1,
      useActive: false,
      useT: 0,
    });
    smoke.reset();
    refreshVisibility();
    resetSpreadState(spreadState);
    for (let Me of ["kZ", "kP", "kY", "kR", "swY", "swP", "jY", "jP", "bump"])
      ((k[Me].x = 0), (k[Me].v = 0));
    reticle.setVisible(!1);
  }

  // ---- weapon switching -------------------------------------------------
  function Qe(i) {
    if (i === k.slot || k.switch || k.useActive || !k.carry[i]) return;
    ve.interrupt();
    k.switch = { t: 0, to: i, duration: slots.find((slot) => slot.def.id === k.carry[i]).def.switchTime, swapped: !1 };
    cur().flash.visible = !1;
    context.events.emit("weapon:switch", { slot: i, weapon: k.carry[i] });
  }
  if (typeof window !== "undefined" && window.addEventListener)
    window.addEventListener(
      "wheel",
      (Me) => {
        if (!e.visible || !context.player || !context.player.alive) return;
        if (context.input?.gameplay === false) return;
        if (context.input && context.input.locked === !1 && context.input.mode === "lock") return;
        let dir = Me.deltaY > 0 ? 1 : -1;
        for (let step = 1; step <= 2; step++) {
          let next = (k.slot + dir * step + 4) % 2;
          if (k.carry[next]) return Qe(next);
        }
      },
      { passive: !0 },
    );

  let Te = new gi(),
    We = new gi(),
    Ne = new gi(),
    dt = new gi(),
    xe = new gi(),
    Ie = new gi(),
    ze = new gi();

  function Pe(Me, we) {
    (e.updateMatrix(), we.fromArray(Me).applyMatrix4(e.matrix));
    let be = context.camera,
      Oe =
        (context.viewCamera.zoom ?? 1) * Math.tan((be.fov * Math.PI) / 360) /
        Math.tan((context.viewCamera.fov * Math.PI) / 360);
    return (
      (we.x *= Oe),
      (we.y *= Oe),
      we.applyQuaternion(be.quaternion).add(be.position)
    );
  }
  // Muzzle anchor is expressed in the *weapon root* frame; add the root's
  // local transform (animated pose) before mapping through the view model.
  function Re(Me = new gi()) {
    let s = cur();
    s.root.updateMatrix();
    Te.fromArray(s.model.anchors.muzzle).applyMatrix4(s.root.matrix);
    return Pe(Te.toArray(), Me);
  }

  // ---- reload ------------------------------------------------------------
  function Fe() {
    let s = cur();
    if (k.reload || k.switch || k.useActive || s.ammo >= s.def.magSize || reserveOf(s) <= 0) return !1;
    let empty = s.ammo <= 0;
    if (s.def.hound) {
      if (s.stroke) { k.autoReload = 0.05; return false; }
      const count = Math.min(s.def.magSize - s.ammo, reserveOf(s));
      k.reload = beginHoundReload(s, count, 1);
      k.autoReload = -1;
      k.buffer = 0;
      context.events.emit("weapon:reload", { phase: "start", empty, weapon: s.def.id });
      return true;
    }
    return (
      (k.reload = {
        t: 0,
        T: (empty ? s.def.reloadEmptyT : s.def.reloadT),
        empty,
        shells: Math.min(s.def.magSize - s.ammo, reserveOf(s)),
        f: {},
        slot: k.slot,
      }),
      (k.autoReload = -1),
      context.events.emit("weapon:reload", { phase: "start", empty, weapon: s.def.id }),
      !0
    );
  }

  // Left-hand keyframes are rebuilt per reload from the weapon's anchors.
  // Event phases (magout / magin / bolt) keep their share of the reload time,
  // so audio cues and ammo accounting are untouched by the choreography.
  function reloadKeys(s, reload) {
    let A = s.model.anchors,
      G = s.grips,
      T = reload.T,
      magout = T * 0.22,
      magin = T * 0.64,
      boltT = T * 0.86,
      style = reloadStyle(s.def),
      // Belt pouch: below the view, on the support-hand side.
      belt = add3(A.mag, -0.05, -0.44, 0.12),
      keys;
    if (style === "break") {
      // Thumb the latch and let the barrels drop (magout), then one trip to the belt per empty
      // barrel, the last shell seated at magin; the snap shut is the "bolt" beat.
      magout = T * 0.2;
      magin = T * 0.72;
      boltT = T * 0.86;
      let trips = clamp(reload.shells || 1, 1, 2),
        span = (magin - magout) / trips,
        { at, out } = G.chamber,
        // `d` behind the open barrels, on their own line
        port = (x, d) => [at.x + x, at.y + out.y * d, at.z + out.z * d];
      keys = [[0, A.fore, G.fore], [magout, add3(A.fore, 0, -0.035, 0.03), G.fore]];
      for (let i = 0; i < trips; i++) {
        let t0 = magout + i * span,
          x = i ? 0.022 : -0.022;
        keys.push(
          [t0 + span * 0.16, i ? add3(port(-x, 0.03), -0.05, 0.02, 0.03) : add3(A.fore, -0.03, -0.06, 0.05), i ? G.open : G.foreOpen],
          [t0 + span * 0.42, belt, G.loose],
          [t0 + span * 0.5, belt, G.shell],
          [t0 + span * 0.82, port(x, 0.075), G.shell],
          [t0 + span * 0.88, port(x, 0.058), G.shell],
          [t0 + span, port(x, -0.012), G.shell],
        );
      }
      keys.push([magin + 0.07, add3(port(0, 0.03), -0.04, 0.03, 0.02), G.shellOpen],
        [boltT - 0.17, add3(A.fore, 0, -0.06, 0.02), G.foreOpen], [boltT - 0.08, add3(A.fore, 0, -0.05, 0.02), G.fore], [boltT, A.fore, G.fore]);
    } else if (style === "shells") {
      // Thumb shells into the port: short dips between belt and receiver.
      let dips = 3,
        span = (magin - magout) / dips,
        low = add3(A.mag, -0.03, -0.2, 0.08);
      keys = [[0, A.fore], [magout, add3(A.mag, 0, -0.04, 0.02)]];
      for (let i = 0; i < dips; i++) {
        let t0 = magout + i * span;
        keys.push([t0 + span * 0.5, low], [t0 + span * 0.92, add3(A.mag, 0, -0.01, -0.015)]);
      }
      keys.push([magin, A.mag]);
    } else if (style === "cylinder") {
      // The empty one drops out by itself while the hand is already at the belt; the fresh one comes
      // up on the palm and the heel of the hand drives it into the grip.
      let foot = G.gripFloor;
      belt = add3(foot, -0.07, -0.36, 0.06);
      keys = [
        [0, A.fore, G.fore],
        [0.08, add3(A.fore, -0.01, -0.01, 0.005), G.foreOpen],
        [magout, add3(foot, -0.08, -0.07, 0.03), G.magOpen],
        [magout + 0.3, belt, G.loose],
        [magin - 0.32, belt, G.palm],
        [magin - 0.12, add3(foot, -0.008, -0.105, 0.03), G.palm],
        [magin, foot, G.palm],
        [magin + 0.07, foot, G.palm],
        [magin + 0.17, add3(foot, -0.03, -0.05, 0.01), G.palm],
        [magin + 0.34, add3(A.fore, -0.05, -0.05, 0.02), G.foreOpen],
      ];
    } else {
      // Let go of the guard, come up open round the magazine, close on it, tug it out.
      keys = [
        [0, A.fore, G.fore],
        [0.09, add3(A.fore, -0.012, -0.012, 0.01), G.foreOpen],
        [magout - 0.13, add3(A.mag, -0.035, -0.05, 0.02), G.magOpen],
        [magout - 0.03, A.mag, G.mag],
        [magout, A.mag, G.mag],
        [magout + 0.14, add3(A.mag, 0, -0.15, 0.035), G.mag],
        [magout + 0.34, belt, G.mag],
        [magin - 0.3, belt, G.mag],
        [magin - 0.1, add3(A.mag, 0, -0.13, 0.02), G.mag],
        [magin, A.mag, G.mag],
      ];
      // Where the sound has a second tap, the palm is there to give it.
      const tap = reloadCues(s.def.id, reload, { magout, magin, boltT }).find((entry) => entry.cue === "tap")?.t;
      if (tap) {
        const under = add3(A.mag, 0, G.magFloor, 0);
        keys.push([tap - 0.04, add3(under, -0.012, -0.05, 0), G.palm], [tap, under, G.palm], [tap + 0.07, add3(under, -0.02, -0.045, 0), G.palm]);
      } else keys.push([magin + 0.1, add3(A.mag, -0.03, -0.03, 0.01), G.magOpen]);
    }
    if (reload.empty && style !== "cylinder" && style !== "break")
      keys.push(
        [boltT - 0.23, add3(A.bolt, -0.03, 0.012, -0.012), G.handleOpen],
        [boltT - 0.14, A.bolt, G.handle],
        [boltT - 0.03, add3(A.bolt, 0, 0, 0.08), G.handle],
        [boltT + 0.05, add3(A.bolt, -0.035, 0.015, 0.07), G.handleOpen],
      );
    keys.push([T - 0.22, add3(A.fore, -0.008, -0.01, 0.006), G.foreOpen], [T - 0.02, A.fore, G.fore], [T + 0.01, A.fore, G.fore]);
    return { keys, magout, magin, boltT, style };
  }
  // The magazine or the shells the gun's model does not have (grips.js, buildLoad).
  function poseLoad(s, { keys, magout, magin, style }, t, shells) {
    const { load, grips } = s;
    load.rotation.set(0, 0, 0);
    if (style === "break") {
      const trips = clamp(shells || 1, 1, 2), span = (magin - magout) / trips;
      const trip = Math.floor((t - magout) / span), u = (t - magout) / span - trip;
      // in the fingers from the belt to the chamber; then the breech has it
      load.visible = trip >= 0 && trip < trips && u > 0.44;
      load.position.fromArray(Yv);
      load.rotation.x = -grips.chamber.angle;
      return;
    }
    const [x, y, z] = grips.gripFloor, fall = t - magout;
    if (fall >= 0 && fall < 0.4) {
      load.visible = true;
      load.position.set(x, y + 0.05 - 0.35 * fall - 4.9 * fall * fall, z + 0.05 * fall);
      load.rotation.x = -1.4 * fall;
    } else if (t > magin - 0.34 && t < magin) {
      load.visible = true;
      load.position.set(Yv[0], Yv[1] + 0.052, Yv[2]);
    } else load.visible = false;
  }
  // A smooth path through the keys: the hand travels in arcs and eases at each contact instead of
  // ping-ponging along straight segments. It never swings past a key, so a long way to a small
  // handle still ends on the handle.
  function slope(a, b) {
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a + b) / 2, 2 * Math.abs(a), 2 * Math.abs(b));
  }
  function sampleKeys(keys, t, out) {
    let i = 0;
    for (; i < keys.length - 2 && t > keys[i + 1][0];) i++;
    let p0 = keys[Math.max(0, i - 1)][1],
      p1 = keys[i][1],
      p2 = keys[i + 1][1],
      p3 = keys[Math.min(keys.length - 1, i + 2)][1],
      u = clamp((t - keys[i][0]) / Math.max(1e-4, keys[i + 1][0] - keys[i][0]), 0, 1);
    u = lerp(u, u * u * (3 - 2 * u), 0.7);
    let u2 = u * u,
      u3 = u2 * u;
    for (let c = 0; c < 3; c++) {
      const d = p2[c] - p1[c];
      out[c] = p1[c] + d * (3 * u2 - 2 * u3) + slope(p1[c] - p0[c], d) * (u3 - 2 * u2 + u) + slope(d, p3[c] - p2[c]) * (u3 - u2);
    }
    return out;
  }

  // ---- firing ------------------------------------------------------------
  const smokeAt = new Vector3(), smokeOut = new Vector3(), smokeVel = new Vector3();
  function drawSmoke(puffs) {
    if (!puffs.length || !context.fx?.smoke) return;
    Re(smokeAt);
    const turn = context.camera.quaternion, vel = context.player.vel;
    for (const { out, forward, up, size, life, alpha, rise } of puffs) {
      smokeVel.set(out, up, -forward).applyQuaternion(turn);
      if (vel) smokeVel.addScaledVector(vel, 0.5); // it is born moving with the gun
      // the sides of the brake, not the middle of the bore: what is aimed at stays in sight
      smokeOut.set(Math.sign(out) * Math.min(0.07, Math.abs(out) * 0.05), 0, -0.12).applyQuaternion(turn).add(smokeAt);
      context.fx.smoke(smokeOut, { size, life, rise, count: 1, alpha, vel: smokeVel, color: SMOKE });
    }
  }
  function Be() {
    let s = cur(),
      def = s.def,
      Me = context.player,
      we = context.camera;
    (s.ammo--,
      k.burst++,
      (k.lastShot = k.t),
      (k.heat = Math.min(1.3, k.heat + 0.05)));
    if (def.hound) {
      s.stroke = { t: Math.max(0, -k.cooldown) };
    }
    let nn = context.fx;
    // One trigger pull can fire several pellets; each rolls its own ray.
    for (let pi = 0, shots = def.pellets || 1; pi < shots; pi++) {
      sampleShotDirection(ze, ve.spread, ae, we.quaternion);
      Ie.copy(Me.eye || we.position);
      let ut = null;
      try {
        ut = context.combat.playerShot(Ie, ze, s.shotProfile);
      } catch {}
      (ut && ut.point ? Ne.copy(ut.point) : Ne.copy(Ie).addScaledVector(ze, def.range),
        Re(We),
        nn && nn.tracer && nn.tracer(We, Ne, def.tracer));
    }
    (nn &&
      (nn.tracer && nn.tracer(We, Ne, def.tracer),
      nn.shell &&
        !def.hound && def.reloadStyle !== "break" && // a break-action keeps its cases until it is opened
        (Pe(Te.fromArray(s.model.anchors.eject).applyMatrix4(s.root.matrix).toArray(), dt),
        xe
          .set(2 + ae() * 1.2, 1.2 + ae() * 0.8, 0.5 - ae() * 0.6)
          .applyQuaternion(we.quaternion),
        Me.vel && xe.add(Me.vel),
        nn.shell(dt, xe))),
      context.render &&
        context.render.lightPool &&
        context.render.lightPool.flash(We, def.flashColor || 16756832, def.charge ? 80 : 45, def.charge ? 14 : 9, def.charge ? 0.09 : 0.05),
      context.events.emit("weapon:fire", {
        origin: Ie,
        dir: ze,
        muzzle: We,
        ads: k.adsE,
        weapon: def.id,
        sound: { pitch: def.pitch, gain: def.gain },
      }));
    drawSmoke(smoke.shot(def.id, k.adsE));
    let rc = def.recoil,
      bt = lerp(1, 0.55, k.adsE) * (Me.crouching ? 0.85 : 1),
      Os = k.burst,
      climb = 1 + Math.min(8, Math.max(0, Os - 1)) * def.recoilClimb,
      pn = Os <= 9 ? 1 : (def.recoilSustain ?? 0.38),
      Ti =
        (Os < 4
          ? (ae() - 0.5) * 0.0022
          : Math.sin(Os * 0.57 + k.recPhase) * 0.0042 + (ae() - 0.5) * 0.002) *
        bt *
        rc * def.recoilYaw * climb;
    const pulse = def.recoilPulse;
    const pitch = pulse ? pulse.pitch * bt : 0.0068 * pn * bt * rc * def.recoilPitch * climb * (0.85 + ae() * 0.3);
    const yaw = pulse?.yaw ? Ti + (Ti < 0 ? -1 : 1) * pulse.yaw * bt : Ti;
    Me.addRecoil?.(pitch, yaw, pulse);
    // Hound animates its own muzzle stroke. The bolt rifle keeps its
    // mechanical springs in addition to the slower camera recovery.
    if (!def.hound) {
      const shake = pulse?.shake ?? (0.12 * bt * Math.min(2.2, rc) * def.recoilPitch);
      const calm = pulse?.shake && globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      Me.addShake?.(calm ? shake * 0.4 : shake);
      k.kZ.v += 1.5 * lerp(1, 0.6, k.adsE) * rc * def.recoilKick;
      k.kP.v += 1.5 * bt * rc * def.recoilPitch * climb;
      k.kY.v += (ae() - 0.5) * 1 * bt * rc * def.recoilYaw * climb;
      k.kR.v += (ae() - 0.5) * 1.8 * bt * rc * def.recoilRoll;
    }
    ((k.bloom = Math.min(1, k.bloom + def.bloom)),
      (k.flashT = k.flashDur = 0.036 + ae() * 0.02));
    let ho = s.flash.material.uniforms;
    ((ho.uSeed.value = ae() * 100),
      (ho.uJet.value = 0.6 + ae() * 0.6),
      (s.flash.rotation.z = (ae() - 0.5) * 0.4));
    let Rs = (0.8 + ae() * 0.5) * lerp(1, 0.62, k.adsE) * (def.boltAction || def.pellets ? 1.5 : 1);
    (s.flash.scale.set(Rs, Rs, Rs * (0.8 + ae() * 0.5)),
      (k.boltT = 0),
      def.boltAction && (k.boltSound = 0.32),
      s.ammo <= 0 && (k.boltLocked = !0));
  }

  let Yv = [0, 0, 0];
  // The fingers of both hands, over whatever moved the hands themselves.
  function poseHands(s, action, firing, dt) {
    const { armL, armR, grips } = s, { curl } = armR.userData.pose;
    const busy = Math.max(k.reloadW, k.sprintT, k.useT, k.switch ? 1 : 0);
    k.finger = damp(k.finger, busy > 0.3 ? 0 : 1, 16, dt);
    blendHand(armR, grips.safe, grips.grip, k.finger);
    // The trigger: taken up while it is held, all the way back as each round goes.
    const pull = Math.max(firing ? 0.5 : 0, 1 - (k.t - k.lastShot) / 0.075) * k.finger;
    curl[5] += 0.1 * pull;
    curl[6] += 0.34 * pull;
    if (action?.hands) {
      const { right, left } = action.hands;
      if (right[2] > 0) blendHand(armR, grips[right[0]], grips[right[1]], right[2]);
      blendHand(armL, grips[left[0]], grips[left[1]], left[2]);
    } else if (!k.reload) {
      if (k.switch?.swapped) {
        // The support hand meets the gun on its way up and closes on it finger by finger.
        const u = clamp((k.switch.t - 0.21) / 0.21, 0, 1);
        blendHand(armL, grips.foreOpen, grips.fore, (u - 0.35) / 0.65);
        armL.position.fromArray(s.model.anchors.fore);
        armL.position.x -= 0.05 * (1 - Yo(u / 0.6));
        armL.position.y -= 0.09 * (1 - Yo(u / 0.6));
      } else setHand(armL, grips.fore);
      // Nothing to do for a while: the fingers lift off the guard one after another and settle.
      const wait = (k.idleT - 3.5) % 8;
      if (k.idleT > 3.5 && wait < 1.3) {
        const support = armL.userData.pose.curl;
        for (let f = 1; f < 5; f++) {
          const u = clamp((wait - (4 - f) * 0.14) / 0.42, 0, 1), lift = Math.sin(Math.PI * u) ** 2;
          support[f * 4 + 1] -= 0.3 * lift;
          support[f * 4 + 2] -= 0.22 * lift;
        }
      }
    }
  }
  function Xe(Me) {
    let we = context.player,
      be = context.input;
    if (!we || !be || !we.alive) {
      cancelAim();
      ((k.prevFire = !1), cur().flash.visible = !1);
      dropCharge();
      return;
    }
    k.t += Me;
    let s = cur(),
      def = s.def;
    // Sounds of the hands on the gun. Nothing is scheduled ahead: a cue is emitted by the frame
    // that reaches it, so a reload that stops has no cues left to come.
    const handling = (cue) => context.events.emit("weapon:handling", { weapon: def.id, cue });
    const handle = (cues, from, to) => crossedCues(cues, from, to).forEach(handling);

    // slot hotkeys
    if (be.pressed)
      for (let i = 0; i < slots.length && i < 3; i++)
        be.pressed("slot" + (i + 1)) && Qe(i);
    if (k.switch) {
      let sw = k.switch;
      if (!sw.t) handling("holster");
      sw.t += Me * 0.42 / sw.duration;
      if (!sw.swapped && sw.t >= 0.21) {
        cancelAim();
        ((cur().root.visible = !1),
          // (an issued gun replaces what was carried: see issue())
          sw.issue && ((k.primary = sw.issue), (k.carry = [sw.issue, null])),
          (k.slot = sw.to),
          (cur().root.visible = !0),
          (cur().mag.visible = !0),
          cur().mag.position.set(0, 0, 0),
          cur().mag.rotation.set(0, 0, 0),
          cur().bolt.position.set(0, 0, 0),
          cur().armL.position.fromArray(cur().model.anchors.fore),
          (sw.swapped = !0),
          (s = cur()),
          (def = s.def),
          (k.boltLocked = s.ammo <= 0),
          (k.cooldown = Math.max(k.cooldown, 0.1)));
        k.boltT = 9;
        handling("draw");
      }
      sw.t >= 0.42 && (k.switch = null);
    }
    let switchW = k.switch ? Yo(k.switch.t / 0.21) - Yo((k.switch.t - 0.21) / 0.21) : 0;

    let Oe = !!be.fire && e.visible && !ce.noFire && !k.useActive && !we.climbing && !k.switch,
      pt = Oe && !k.prevFire;
    ((k.prevFire = Oe), Oe || (k.dryDone = !1));
    const cue = phase => context.events.emit("weapon:reload", { phase, weapon: def.id });
    const eject = () => {
      if (!context.fx?.shell) return;
      Pe(Te.fromArray(s.model.anchors.eject).applyMatrix4(s.root.matrix).toArray(), dt);
      xe.set(0.8 + ae(), 0.7 + ae(), 0.45 + ae()).applyQuaternion(context.camera.quaternion);
      if (we.vel) xe.add(we.vel);
      context.fx.shell(dt, xe);
    };
    if (s.stroke && !k.switch && !k.useActive && e.visible) moveAction(s, Me, cue, eject);
    let ut = !!we.sprinting && !Oe && !be.ads && !k.reload && !k.switch;
    ((k.sprintT = damp(k.sprintT, ut ? 1 : 0, 9, Me)),
      be.pressed && be.pressed("reload") && Fe(),
      k.autoReload >= 0 && ((k.autoReload -= Me), k.autoReload < 0 && Fe()));

    // ---- reload timeline ----
    let rack = 0,
      boltView = 0,
      breakOpen = 0;
    if (ce.reloadT != null && !k.reload) {
      let empty = ce.empty;
      k.reload = {
        t: 0,
        T: (empty ? def.reloadEmptyT : def.reloadT),
        empty,
        shells: empty ? def.magSize : 1,
        f: {},
        slot: k.slot,
      };
    }
    if (k.reload && def.hound) {
      const reload = k.reload;
      if (ce.reloadT != null) {
        reload.speed = 1;
        reload.t = ce.reloadT;
        reload.seated = Math.max(0, Math.floor((reload.t - 0.3) / 0.43));
      } else {
        if (pt && def.id === "lever") reload.stop = true;
        const take = count => {
          if (context.raid?.ammo) return context.raid.ammo.take(def.id, count);
          const n = Math.min(count, s.reserve);
          s.reserve -= n;
          return n;
        };
        const heard = reload.t / reload.speed;
        const over = advanceHoundReload(s, reload, Me, reload.stop, take, cue);
        reload.cues ||= reloadCues(def.id, { ...reload, T: reload.T / reload.speed });
        if (!reload.closing) handle(reload.cues, heard, reload.t / reload.speed);
        if (over) {
          k.reload = null;
          k.boltLocked = !s.ammo;
          if (reload.stop && s.ammo) k.buffer = Me + 0.06;
          cue("done");
        }
      }
    } else if (k.reload) {
      let Je = k.reload;
      ce.reloadT != null ? (Je.t = ce.reloadT) : (Je.t += Me);
      let Pt = Je.t,
        timeline = Je.timeline || (Je.timeline = reloadKeys(s, Je)),
        Vt = (Tt, Ai) =>
          Pt >= Ai && !Je.f[Tt]
            ? ((Je.f[Tt] = 1),
              context.events.emit("weapon:reload", { phase: Tt, empty: Je.empty, weapon: def.id }),
              !0)
            : !1;
      let broke = timeline.style === "break";
      if (ce.reloadT == null) handle((Je.cues ||= reloadCues(def.id, Je, timeline)), Je.heard ?? 0, Pt);
      Je.heard = Pt;
      if (Vt("magout", timeline.magout)) {
        k.bump.v -= 0.25;
        // The barrels drop and the spent cases come out over the hand.
        if (broke && context.fx?.shell)
          for (let i = 0, spent = def.magSize - s.ammo; i < spent; i++) {
            Pe(Te.fromArray(s.model.anchors.eject).applyMatrix4(s.root.matrix).toArray(), dt);
            xe.set((i ? 0.5 : -0.3) + ae() * 0.4, 1.1 + ae() * 0.5, 1.5 + ae() * 0.6).applyQuaternion(context.camera.quaternion);
            we.vel && xe.add(we.vel);
            context.fx.shell(dt, xe);
          }
      }
      if (Vt("magin", timeline.magin)) {
        k.bump.v += 0.55;
        const missing = def.magSize - s.ammo;
        const rounds = context.raid?.ammo?.take(def.id, missing) ?? Math.min(missing, s.reserve);
        if (!context.raid?.ammo) s.reserve -= rounds;
        s.ammo += rounds;
        if (rounds && !Je.empty) k.boltLocked = !1;
      }
      if (broke) {
        // Open by magout, shut with a snap on the "bolt" beat.
        Vt("bolt", timeline.boltT) && ((k.boltLocked = !1), (k.bump.v += 0.45), (k.kP.v += 0.6));
        breakOpen = Yo((Pt - (timeline.magout - 0.2)) / 0.2) * (1 - Yo((Pt - (timeline.boltT - 0.11)) / 0.11));
      } else if (
        (Je.empty &&
          Vt("bolt", timeline.boltT) &&
          ((k.boltLocked = !1), (k.bump.v += 0.3), (k.kZ.v -= 0.5)),
        Je.empty && Pt >= timeline.boltT - 0.14 && Pt <= timeline.boltT)
      )
        rack = Yo((Pt - (timeline.boltT - 0.14)) / 0.14) * (1 - Yo((Pt - (timeline.boltT - 0.03)) / 0.03));
      // While racking, roll the weapon back so the charging handle is in view.
      Je.empty && !broke && timeline.style !== "cylinder" &&
        (boltView = Yo((Pt - (timeline.boltT - 0.36)) / 0.22) * (1 - Yo((Pt - (timeline.boltT + 0.1)) / 0.2)));
      sampleKeys(timeline.keys, Pt, Yv);
      s.armL.position.fromArray(Yv);
      playHand(s.armL, timeline.keys, Pt);
      // The palm that drives it home rocks the whole gun.
      const tap = Je.cues?.find((entry) => entry.cue === "tap")?.t;
      if (tap && Pt >= tap && !Je.f.tap) {
        Je.f.tap = 1;
        k.bump.v += 0.28;
        k.kR.v -= 0.55;
      }
      if (s.load) poseLoad(s, timeline, Pt, Je.shells);
      // The magazine travels with the hand between magout and magin, rocking
      // out of the well and straightening again as it is seated.
      if (timeline.style === "mag" && Pt >= timeline.magout && Pt < timeline.magin) {
        let A = s.model.anchors,
          rock = Yo((Pt - timeline.magout) / 0.14) * (1 - Yo((Pt - (timeline.magin - 0.1)) / 0.1));
        s.mag.position.set(Yv[0] - A.mag[0], Yv[1] - A.mag[1], Yv[2] - A.mag[2]);
        s.mag.rotation.set(-0.38 * rock, 0, 0.1 * rock);
      } else (s.mag.position.set(0, 0, 0), s.mag.rotation.set(0, 0, 0));
      let ss = Yo(Pt / 0.3),
        Hs = 1 - Yo((Pt - (Je.T - 0.46)) / 0.4);
      ((k.reloadW = Math.min(ss, Hs)),
        Pt >= Je.T &&
          ce.reloadT == null &&
          ((k.reload = null),
          (k.reloadW = 0),
          (k.bump.v += 0.16),
          s.mag.position.set(0, 0, 0),
          s.mag.rotation.set(0, 0, 0),
          s.bolt.position.set(0, 0, 0),
          s.armL.position.fromArray(s.model.anchors.fore),
          s.load && (s.load.visible = !1),
          context.events.emit("weapon:reload", { phase: "done", weapon: def.id })));
    }

    // ---- trigger ----
    // Keep fractional frames at the cyclic limit, never bank time spent idle.
    k.cooldown = k.cooldown > 0 ? k.cooldown - Me : 0;
    if (Math.abs(k.cooldown) < 1e-7) k.cooldown = 0;
    let bt = be.gameplay !== false && !k.reload && !k.switch && !k.useActive && !we.climbing && e.visible && !ce.noFire && k.sprintT < 0.45;
    if (!bt) k.burstQueue = 0;
    if (def.hound) {
      // Buffer an early click, never repeat a held trigger or bank inputs during a switch.
      k.buffer = bt ? Math.max(0, k.buffer - Me) : 0;
      if (pt && bt) k.buffer = 0.09;
      pt = k.buffer > 0 && !s.stroke && k.cooldown <= 0;
      if (pt) k.buffer = 0;
      else if (k.cooldown < 0) k.cooldown = 0;
    }
    if (def.burst > 1 && pt && bt && k.burstQueue <= 0 && s.ammo > 0)
      k.burstQueue = Math.min(def.burst, s.ammo);
    let triggerNow = def.burst > 1 ? k.burstQueue > 0 || (pt && !s.ammo) : def.auto ? Oe : pt;
    if (def.charge) {
      // Hold to charge, keep holding to keep it, let go to fire. Anything that takes the gun
      // away (a reload, a switch, a sprint, a ladder) drops the charge without a shot.
      let building = bt && Oe && s.ammo > 0 && k.cooldown <= 0,
        was = k.charge,
        phase = "hold";
      if (building) {
        ((k.charge = Math.min(1, k.charge + Me / def.charge.time)), (k.charging = !0));
        was <= 0 && (phase = "start");
        was < 1 && k.charge >= 1 && ((phase = "full"), (k.bump.v += 0.22));
      } else {
        if (k.charging && k.charge >= 1 && bt && !be.fire && s.ammo > 0)
          (Be(), (k.cooldown = def.charge.recover), (k.charge = 0), (phase = "fire"));
        else k.charge = Math.max(0, k.charge - Me / def.charge.bleed);
        k.charging = !1;
        phase !== "fire" && (phase = k.charge > 0 ? "bleed" : "end");
      }
      (was > 0 || k.charge > 0) &&
        context.events.emit("weapon:charge", { weapon: def.id, level: k.charge, phase });
      // a charged coil hums in the hands
      k.charge > 0 &&
        ((k.kR.v += Math.sin(k.t * 83) * 0.3 * k.charge * Me * 60),
        (k.kP.v += Math.sin(k.t * 61) * 0.12 * k.charge * Me * 60));
      triggerNow = pt && !s.ammo; // an empty coil still clicks and calls for the reload
    } else dropCharge(); // switched away with a charge on the coil
    if (bt && triggerNow)
      if (s.ammo > 0) {
        let Je = 0;
        for (; k.cooldown <= 0 && s.ammo > 0 && Je < 3;) {
          (Be(), k.burstQueue > 0 && k.burstQueue--,
            (k.cooldown += def.burst > 1 && k.burstQueue <= 0 ? def.burstCooldown : 60 / def.rpm),
            Je++);
          if (def.burst > 1 && k.burstQueue <= 0) break;
          if (!def.auto && !(def.burst > 1)) break;
        }
      } else
        k.dryDone ||
          ((k.dryDone = !0),
          context.events.emit("weapon:dry", { weapon: def.id }),
          (k.bump.v -= 0.08),
          reserveOf(s) > 0 && (k.autoReload = 0.32));
    (k.t - k.lastShot > 0.24 &&
        (k.burst > 0 && (k.recPhase = ae() * 6.28), (k.burst = 0)),
      (k.bloom = Math.max(0, k.bloom - Me * 1.5)),
      drawSmoke(smoke.update(Me, k.adsE)),
      (k.heat = Math.max(0, k.heat - Me * 0.2)));

    // bolt-action cycle sound + animation
    if (k.boltSound >= 0) {
      k.boltSound -= Me;
      if (k.boltSound < 0)
        context.events.emit("weapon:reload", { phase: "bolt", weapon: def.id });
    }
    if (def.boltAction) handle(boltCues(s.ammo), k.boltT, k.boltT + Me);
    k.boltT += Me;
    let cycle = 0;
    if (def.boltAction && k.boltT < 0.62 && s.ammo > 0) {
      let u = k.boltT / 0.62;
      cycle = u < 0.35 ? Yo(u / 0.35) : 1 - Yo((u - 0.35) / 0.65);
    }

    k.useT = damp(k.useT, k.useActive ? 1 : 0, 14, Me);
    let Os = e.visible && !we.downed && !!be.ads && !k.useActive && !we.climbing && !k.reload && !k.switch && k.sprintT < 0.35;
    let adsWas = k.adsLin;
    if (Os ? !adsWas : adsWas >= 1) handling(Os ? "aim" : "lower");
    // Finish lowering the old optic by the midpoint of a fast swap.
    const aimTime = k.switch ? Math.min(def.adsTime, k.switch.duration / 2) : def.adsTime;
    ((k.adsLin = clamp(k.adsLin + (Os ? Me : -Me) / aimTime, 0, 1)),
      // The stock seats into the shoulder with a small bump when fully aimed.
      adsWas < 1 && k.adsLin >= 1 && ((k.bump.v += 0.1), (k.kZ.v += 0.18)),
      (k.adsE = Yo(k.adsLin)),
      (k.spreadS = updateSpread(spreadState, we, k.bloom, k.adsE, Me)));
    if (adsWas || k.adsE) applyZoom();
    let pn = we.speed || 0;
    (Oe ||
    !!be.ads ||
    !!k.reload ||
    k.useActive ||
    pn > 0.2 ||
    (be.look && Math.abs(be.look.dx) + Math.abs(be.look.dy) > 0.002) ||
    k.sprintT > 0.1
      ? ((k.idleT = 0), k.inspect >= 0 && (k.inspect = Math.max(k.inspect, 2.9)))
      : (k.idleT += Me),
      k.inspect < 0 && k.idleT > 24 && (k.inspect = 0));
    let Un = 0,
      zo = 0,
      $i = 0;
    if (k.inspect >= 0) {
      let Je = (k.inspect += Me);
      ((Un = Yo(Je / 0.5) * (1 - Yo((Je - 1.4) / 0.5))),
        (zo = Yo(Je - 1.5 > 0 ? (Je - 1.5) / 0.5 : 0) * (1 - Yo((Je - 2.8) / 0.5))),
        ($i = Yo(Je / 0.5) * (1 - Yo((Je - 2.9) / 0.5))),
        Je > 3.5 && ((k.inspect = -1), (k.idleT = 0)));
    }

    // muzzle flash + heat
    reticle.setMode(def.reticle);
    reticle.setVisible(
      !!def.reticle && k.adsE > 0.55 && !k.useActive && !k.reload && !k.switch && e.visible,
    );
    let Hn = s.flash.material.uniforms;
    (ce.flash && ((k.flashT = k.flashDur = 0.05), (Hn.uSeed.value = 3.7)),
      (k.flashT -= Me),
      (Hn.uInt.value = k.flashT > 0 ? 9.5 * Math.sqrt(Math.max(0, k.flashT / k.flashDur)) : 0),
      (Hn.uHeat.value = Math.max(clamp((k.heat - 0.45) / 0.8, 0, 1) * 2.2, def.charge ? k.charge * k.charge * 1.7 : 0)),
      (s.flash.visible = Hn.uInt.value > 0 || Hn.uHeat.value > 0.02));

    // bolt/charging handle: reload rack beats the bolt-action cycle
    let boltTravel = Math.max(rack, cycle) * 0.085;
    k.boltLocked && (boltTravel = Math.max(boltTravel, 0.05));
    s.bolt.position.z = boltTravel;
    // A break-action's barrels drop about the hinge (muzzle down) while it is open.
    s.breech && (s.breech.rotation.x = -breakOpen * (def.breakAngle || 0.5));
    // On pump guns the support hand rides the fore-end as it cycles.
    !k.reload && def.pellets && (s.armL.position.z = s.model.anchors.fore[2] + boltTravel);

    if (ce.freeze) return;

    // ---- sway, bob, springs (unchanged feel framework) ----
    let fo = we.onGround !== !1,
      ln = we.vel ? we.vel.y : 0;
    ((k.bobAmt = damp(k.bobAmt, fo ? clamp(pn / 3.6, 0, 1) : 0, 8, Me)),
      (k.bobPhase += Me * (pn > 0.3 && fo ? 5.2 + pn * 1.55 : 0)));
    let Zo = k.bobPhase,
      yr = k.bobAmt * lerp(1, 0.12, k.adsE) * (1 + k.sprintT * 1.4),
      lu = Math.sin(Zo) * 0.006 * yr,
      de =
        (Math.sin(2 * Zo) * 0.0042 -
          Math.pow(0.5 + 0.5 * Math.cos(2 * Zo + 0.6), 4) * 0.0048) *
        yr,
      te = lerp(1, 0.3, k.adsE),
      he = k.t,
      pe = lerp(1, 0.4, k.adsE);
    ((k.swY.v += clamp(be.look ? be.look.dx : 0, -0.2, 0.2) * 3.2 * pe),
      (k.swP.v += clamp(be.look ? be.look.dy : 0, -0.2, 0.2) * 2.6 * pe),
      ma(k.swY, 0, Me),
      ma(k.swP, 0, Me),
      (k.swY.x = clamp(k.swY.x, -0.09, 0.09)),
      (k.swP.x = clamp(k.swP.x, -0.07, 0.07)));
    if (k.wasGround && !fo && ln > 1) {
      ((k.jY.v -= 0.22), (k.jP.v += 0.7));
    }
    if (!k.wasGround && fo) {
      let Je = clamp(-k.lastVy * 0.06, 0, 0.6);
      ((k.jY.v -= Je), (k.jP.v -= Je * 3.2), (k.kR.v += (ae() - 0.5) * Je * 2));
    }
    ((k.wasGround = fo),
      fo || (k.lastVy = ln),
      ma(k.jY, fo ? 0 : clamp(-ln * 0.0045, -0.02, 0.024), Me),
      ma(k.jP, fo ? 0 : clamp(ln * 0.012, -0.06, 0.06), Me),
      ma(k.kZ, 0, Me),
      ma(k.kP, 0, Me),
      ma(k.kY, 0, Me),
      ma(k.kR, 0, Me),
      ma(k.bump, 0, Me));
    const action = def.hound ? poseHound(s, k.reload, eu.r) : null;
    if (action) k.reloadW = action.weight;
    let ge = be.move ? be.move.x : 0,
      ye = be.move ? be.move.y : 0,
      Le = 1 - k.adsE,
      ke = k.adsE,
      Ue = k.sprintT,
      ct = k.reloadW,
      run = def.sprintPose || tu,
      rp = RELOAD_POSES[reloadStyle(def)] || nu,
      // Raising or lowering the sights follows a shallow arc: the weapon dips
      // and cants through the middle of the move instead of sliding on a rail.
      adsArc = Math.sin(Math.PI * k.adsLin),
      optic = s.model.adsCenter,
      adsY = -(optic ? optic[1] : s.model.sightAboveGrip),
      it =
        lerp(eu.p[0], optic ? -optic[0] : 0, ke) +
        (def.hipX || 0) * Le +
        run.p[0] * Ue +
        (rp.p[0] + s.reloadShift[0]) * ct +
        lu +
        Math.sin(he * 0.85 + 1) * 0.0012 * te -
        k.swY.x * 0.06 -
        ge * 0.004 * Le -
        0.035 * $i,
      gt =
        lerp(eu.p[1], adsY, ke) +
        (def.hipY || 0) * Le +
        run.p[1] * Ue +
        (rp.p[1] + s.reloadShift[1]) * ct -
        0.014 * adsArc +
        de +
        Math.sin(he * 1.7) * 0.0016 * te +
        k.swP.x * 0.05 +
        k.jY.x +
        k.bump.x * 0.6 +
        0.045 * $i -
        0.32 * switchW,
      Ot =
        lerp(eu.p[2], optic ? (def.adsZ ?? -0.2) - optic[2] : (def.adsZ ?? -0.2), ke) +
        (def.hipZ || 0) * Le +
        run.p[2] * Ue +
        (rp.p[2] + s.reloadShift[2]) * ct +
        k.kZ.x * 0.55 +
        ye * 0.004 * Le * (1 - Ue),
      xn =
        eu.r[0] * Le +
        run.r[0] * Ue +
        rp.r[0] * ct -
        0.1 * boltView +
        0.03 * adsArc +
        Math.sin(he * 1.7 + 0.8) * 0.0035 * te +
        Math.sin(2 * Zo + 0.5) * 0.008 * yr +
        k.swP.x +
        k.jP.x +
        k.kP.x +
        k.bump.x * 1.5 +
        0.3 * $i +
        0.5 * switchW,
      $t =
        eu.r[1] * Le +
        run.r[1] * Ue +
        rp.r[1] * ct +
        0.1 * boltView +
        Math.sin(he * 0.6) * 0.002 * te +
        Math.sin(Zo) * 0.01 * yr +
        k.swY.x +
        k.kY.x +
        0.18 * $i +
        0.25 * zo,
      Ht =
        eu.r[2] * Le +
        run.r[2] * Ue +
        rp.r[2] * ct +
        0.5 * boltView -
        0.09 * adsArc +
        Math.sin(Zo) * 0.014 * yr +
        k.swY.x * 0.7 -
        ge * 0.035 * Le +
        k.kR.x -
        0.75 * Un +
        0.55 * zo +
        Math.sin(he * 0.5) * 0.004 * te;
    if (action) {
      const { stroke } = action;
      const lever = def.id === "lever";
      const kick = s.stroke ? muzzleKick(k.t - k.lastShot, def.recoilPulse) : 0;
      if (lever) {
        // Look along the receiver in hip fire. Bring the grip closer while
        // keeping the existing sight line and hand positions for ADS and reload.
        const hip = Le * (1 - ct) * (1 - Ue) * (1 - k.useT) * (1 - $i);
        it -= 0.039 * hip;
        gt += 0.111 * hip;
        Ot += 0.249 * hip;
        xn += 0.005 * hip;
        $t -= 0.059 * hip;
        Ht += 0.018 * hip;
        // The physical post is the only reticle. Settle it on the shot ray
        // before adding the firing animation, even while tracking a target.
        const sight = ke * (1 - ct) * (1 - switchW) * (1 - k.useT);
        it = lerp(it, 0, sight);
        gt = lerp(gt, adsY, sight);
        xn *= 1 - sight;
        $t *= 1 - sight;
        Ht *= 1 - sight;
      } else {
        const [, x, y, z, pitch, yaw, roll] = action.pose;
        it += x;
        gt += y;
        Ot += z;
        xn += pitch;
        $t += yaw;
        Ht += roll;
      }
      // Keep the front sight in view during the recoil and lever stroke.
      const travel = 1 / (context.viewCamera?.zoom ?? 1);
      xn += (kick * def.recoilPulse.muzzlePitch * (1 - 0.38 * ke) - stroke * 0.074) * travel;
      gt -= stroke * 0.056 * travel;
      Ot += stroke * 0.037 + kick * .021 * def.recoil * def.recoilKick * (1 - .4 * ke);
      Ht += stroke * 0.13 - kick * 0.046;
      if (def.holoZ) {
        // Recoil alone moves the dot: breathing and steps are left out, so once the gun has
        // settled the dot is on the shot ray again, before the next round can be fired.
        const back = (def.adsZ ?? -0.2) + k.kZ.x * 0.55 + kick * .021 * def.recoil * def.recoilKick * (1 - .4 * ke);
        holoTurn.set(k.kP.x + kick * def.recoilPulse.muzzlePitch * (1 - 0.38 * ke) * travel, k.kY.x, k.kR.x - kick * 0.046, "YXZ");
        reticle.place(holoAt.set(0, s.model.sightAboveGrip, def.holoZ).applyEuler(holoTurn).add(holoRest.set(0, adsY, back)));
      }
    }
    const pulse = def.recoilPulse;
    if (pulse?.sight && k.boltT < pulse.end) {
      // Let the etched cross rise inside the scope during the bolt cycle.
      const rise = smoothstep(0, .04, k.boltT) * (1 - smoothstep(pulse.hold, pulse.end, k.boltT));
      reticle.place(holoAt.set(0, pulse.sight * rise, -1));
    } else if (!def.holoZ) reticle.place();
    ((gt -= k.useT * 0.3),
      (Ot += k.useT * 0.08),
      (xn -= k.useT * 0.5),
      ($t += k.useT * 0.16),
      (Ht -= k.useT * 0.22),
      e.position.set(it, gt, Ot),
      e.rotation.set(xn, $t, Ht, "YXZ"));
    s.root.scale.setScalar(lerp(def.hipScale ?? 1, 1, k.adsE));
    poseHands(s, action, Oe, Me);
    // Line arms pivot about elbows fixed in camera space.
    (e.updateMatrix(), s.root.updateMatrix());
    armMatrix.multiplyMatrices(e.matrix, s.root.matrix).invert();
    armElbow.fromArray(ELBOWS.right);
    if (def.id === "revolver") armElbow.set(.43, -.35, .02);
    aimLineArm(s.armR, armElbow.applyMatrix4(armMatrix));
    aimLineArm(s.armL, armElbow.fromArray(ELBOWS.left).applyMatrix4(armMatrix));
  }
  return (_e(), ve);
}

async function showcaseWeapon(context) {
  let e = await createWeapon(context);
  context.weapon = e;
  if (context.params.wslot != null) {
    e.select(isNaN(+context.params.wslot) ? context.params.wslot : +context.params.wslot);
    e.update(0.5);
  }
  let t = e.root,
    n = new gi(0, 1.68, 4),
    s = {
      south: [0.28, -0.01, 1],
      east: [1, 0, 0.25],
      north: [-0.2, -0.01, -1],
      west: [-1, 0, 0.1],
      nw: [-0.75, -0.01, -0.65],
    },
    o = {
      side: [Math.PI, [1.12, 1.3, 0.11], [0, 1.235, 0.11], 30],
      right: [0, [1.12, 1.3, -0.11], [0, 1.235, -0.11], 30],
      top: [Math.PI * 0.86, [0.62, 1.8, -0.42], [0, 1.24, 0.12], 32],
      hands: [Math.PI, [0.4, 1.4, 0.02], [0.02, 1.215, 0.25], 30],
    },
    r = window.__setShot,
    a = null;
  function l(u, h = {}) {
    a = u;
    let f = o[u],
      p = context.input,
      d = context.player;
    ((p.ads = !1),
      (p.fire = !1),
      (d.sprinting = !1),
      (d.speed = 0),
      (e.debug.reloadT = null),
      (e.debug.flash = !1),
      (e.debug.empty = !1),
      (e.debug.freeze = !!f));
    let slotAmmo = e.ammo;
    e.reset();
    if (context.params.wslot != null)
      e.select(isNaN(+context.params.wslot) ? context.params.wslot : +context.params.wslot);
    let v, g, x;
    if (f) {
      (context.scene.add(t),
        t.position.set(0, 1.25, 0),
        t.rotation.set(0, f[0], 0, "YXZ"),
        t.traverse((y) => y.layers.set(0)),
        (v = f[1]),
        (g = f[2]),
        (x = f[3]),
        h.wt != null && ((e.debug.reloadT = +h.wt), (e.debug.empty = !!h.wempty)));
    } else {
      context.camera.add(t);
      t.traverse((b) => b.layers.set(zc));
      let y = s[h.wlook] || s.south;
      ((v = [n.x, n.y, n.z]),
        (g = [n.x + y[0] * 50, n.y + y[1] * 50, n.z + y[2] * 50]),
        (x = 74),
        u === "ads" && (p.ads = !0),
        u === "sprint" && ((d.sprinting = !0), (d.speed = 6)),
        u === "fire" && ((e.debug.flash = !0), h.wads && (p.ads = !0)),
        (u === "reload" || u === "empty") &&
          ((e.debug.reloadT = h.wt != null ? +h.wt : 0.62),
          (e.debug.empty = u === "empty")),
        u === "empty" && (e.debug.empty = !0));
    }
    void slotAmmo;
    return (
      e.snap(),
      e.update(0.016),
      e.snap(),
      r &&
        r({
          cam: h.cam || [...v, ...g].join(","),
          fov: h.fov || zoomFov(x, e.zoom),
          exposure: h.exposure,
        }),
      { cam: v, target: g }
    );
  }
  window.__setShot = (u) => {
    u && u.wpose ? l(u.wpose, u) : r && r(u);
  };
  let c = l(context.params.wpose || "hip", context.params);
  return {
    cam: c.cam,
    target: c.target,
    update(u) {
      (e.update(u), a === "fire" && (e.debug.flash = !0));
    },
  };
}

export { createWeapon, weaponShowcaseModule, showcaseWeapon };
