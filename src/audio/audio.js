import { createInterfaceClips, INTERFACE_CUES } from "./interface-clips.js";
import { createHandlingClips, HANDLING_STANDS } from "./handling-clips.js";
import { Kb, Qb, ao, em, ml } from "./synthesis.js";
import { Go, i_, s_ } from "./library.js";
import { GUNFIRE_CUTS, GUNFIRE_SECONDS } from "./gunfire-cuts.js";
import { WAKE_CUTS, WAKE_SECONDS } from "./wake-cuts.js";
import { createShotSpace, probeShotDepth, probeShotSpace } from "./shot-space.js";
import { createEnemyAudio, machineProfile } from "./enemy-audio.js";
import { addEntryTexture } from "./enemy-sounds.js";
import { bindHitFeedback } from "./hit-feedback.js";
import { WEAPON_SOUND_BY_ID, relationOf, shotSound } from "./combat-sounds.js";
import { BOOT_CUE, MATCH_SCENES, SCENE_MIX, SCORE_STEMS, sceneMix } from "./score.js";

function o_(i, e, t) {
  let n = Array.isArray(e) ? e : [e];
  if (!i.loop) for (let r of n) em(r, t, i.ir ? 0 : 3e-4, i.ir ? 0.05 : 0.012);
  let s = 0;
  for (let r of n) s = Math.max(s, Qb(r));
  let o = s > 0 ? i.peak / s : 1;
  for (let r of n) ml(r, o);
  return {
    sr: t,
    ch: n,
    loop: !!i.loop,
  };
}

function r_(i, e = 0, t) {
  let n = Go[i];
  if (!n) return null;
  let s = t || n.sr,
    o = e % n.n,
    r = n.gen(s, ao(Kb(i) + o * 7919), o);
  if (s_(r)) {
    let a;
    do a = r.next();
    while (!a.done);
    r = a.value;
  }
  return o_(n, r, s);
}

function a_(i, e = 0, t) {
  let n = Go[i];
  if (!n) return null;
  let s = t || n.sr,
    o = e % n.n,
    r = n.gen(s, ao(Kb(i) + o * 7919), o),
    a = null;
  return {
    step() {
      if (a) return a;
      if (s_(r)) {
        let l = r.next();
        if (!l.done) return null;
        r = l.value;
      }
      return (a = o_(n, r, s));
    },
  };
}

var pi = (i, e, t) => Math.min(t, Math.max(e, i));

var Pv = (i, e, t) => {
  let n = pi((t - i) / (e - i), 0, 1);
  return n * n * (3 - 2 * n);
};

var l_ = {
  metal: "impact_metal",
  concrete: "impact_concrete",
  wood: "impact_wood",
  water: "impact_water",
  glass: "impact_glass",
  dirt: "impact_dirt",
  rubber: "impact_rubber",
  curtain: "impact_glass", // the light in the gallery's mouths (src/raid/gallery-shell.js)
};

var Iv = {
  metal: "step_metal",
  water: "step_water",
  concrete: "step_concrete",
  wood: "step_concrete",
  dirt: "step_concrete",
  glass: "step_concrete",
  rubber: "step_concrete",
};

var tC = new Set([
  "deploy_boot",
  "thunder",
  "foghorn",
  "objective",
  "objective_all",
  "complete",
  "death",
  "cue_info",
  "cue_own",
  "cue_hot",
  "cue_hunt",
  "cue_alarm",
  "cue_mate_down",
  "explosion",
  "gull_die",
  "hound_die",
  "relay_cut",
  "container_bang",
  "ear_ring",
  "hunt_pulse",
  "hunt_bell",
  "hunt_unlock",
  "hunt_charge",
  "hunt_dark",
  "hunt_roar",
  "hunt_wake",
]);

var nC = [
  "ir_outdoor",
  "ir_shed",
  "rain",
  "whiz",
  "reload_magout",
  "reload_magin",
  "reload_bolt",
  "shell_bounce",
  "impact_concrete",
  "impact_metal",
  "land",
  "jump",
  "hurt",
  "music_pad",
  "wind",
  "music_arp",
  "impact_flesh",
  "impact_armor",
  "impact_head",
  "impact_shield",
  "shield_break",
  "confirm_down",
  "confirm_kill",
  "confirm_headshot",
  ...Object.values(WEAPON_SOUND_BY_ID),
  "impact_wood",
  "impact_water",
  "impact_glass",
  "ricochet",
  "gull_rotor",
  "hound_servo",
  "alert",
  "telegraph",
  "gull_fire",
  "hound_fire",
  "hound_step",
  "ui_click",
  "ui_hover",
  "deploy_boot",
  "sea",
  "rain_interior",
  "relay_hum",
  "gull_die",
  "hound_die",
  "explosion",
  "ear_ring",
  "death",
  "music_bass",
  "music_drums",
  "music_pulse",
  "deploy_launch",
  "deploy_charge",
  "relay_cut",
  "objective",
  "cue_hunt",
  "cue_hot",
  "cue_own",
  "cue_info",
  "cue_alarm",
  "cue_mate_down",
  "hunt_pulse",
  "hunt_bell",
  "hunt_unlock",
  "hunt_charge",
  "hunt_dark",
  "hunt_roar",
  "hunt_wake",
  "thunder",
  "objective_all",
  "complete",
  "gull_cry",
  "halyard",
  "foghorn",
  "container_bang",
];

var tm = SCORE_STEMS;

function iC() {
  let i = () => {},
    e = {
      setPos: i,
      setGain: i,
      setPitch: i,
      stop: i,
    };
  return {
    silent: !0,
    update: i,
    resume: i,
    play: i,
    loop: () => e,
    setIntensity: i,
    setInterior: i,
    setVolume: i,
    setPaused: i,
    debug: () => ({
      state: "none",
    }),
    names: Object.keys(Go),
    ready: Promise.resolve(),
  };
}

async function createAudio(context) {
  let e =
      typeof window < "u" && (window.AudioContext || window.webkitAudioContext),
    t = null;
  try {
    e &&
      (t = new e({
        latencyHint: "interactive",
      }));
  } catch {
    t = null;
  }
  return t
    ? u_(context, t, null)
    : (console.warn("[audio] WebAudio unavailable \u2014 running silent"),
      iC());
}

function u_(i, e, t) {
  let n = i.events,
    s = Math.random,
    o = () => (t ? !0 : e.state === "running"),
    r = t ? t.bufs : new Map(),
    a = new Map(),
    l = 0,
    c = 0,
    u = 0;
  function h(te, he) {
    let pe = e.createBuffer(he.ch.length, he.ch[0].length, he.sr);
    for (let ye = 0; ye < he.ch.length; ye++)
      pe.getChannelData(ye).set(he.ch[ye]);
    if (!r.has(te)) c++;
    r.set(te, pe);
    let ge = a.get(te);
    if (ge) {
      a.delete(te);
      for (let ye of ge)
        try {
          ye(pe);
        } catch (Le) {
          console.error("[audio] ready callback", Le);
        }
    }
    return pe;
  }
  let f = (te) => (Go[te].ir ? e.sampleRate : void 0);
  function p(te, he) {
    let pe = performance.now(),
      ge = h(te + "#" + he, r_(te, he, f(te)));
    return ((l += performance.now() - pe), ge);
  }
  let d = [],
    v = new Set();
  for (let te of [...nC, ...Object.keys(Go)]) {
    let he = Go[te];
    if (!(!he || v.has(te))) {
      v.add(te);
      for (let pe = 0; pe < he.n; pe++)
        r.has(te + "#" + pe) ||
          (he.boot
            ? p(te, pe)
            : d.push({
                name: te,
                v: pe,
                k: te + "#" + pe,
                steps: null,
              }));
    }
  }
  u = l;
  let g,
    x = new Promise((te) => {
      g = te;
    });
  function y() {
    let te = performance.now();
    for (; d.length;) {
      let he = d[0];
      if (r.has(he.k)) {
        d.shift();
        continue;
      }
      he.steps || (he.steps = a_(he.name, he.v, f(he.name)));
      let pe = null;
      try {
        pe = he.steps.step();
      } catch (ge) {
        (console.error("[audio] synthesis failed for " + he.k, ge), d.shift());
        continue;
      }
      if (
        (pe && (h(he.k, pe), d.shift(), be(he.name)),
        performance.now() - te > 6)
      )
        break;
    }
    ((l += performance.now() - te), d.length ? setTimeout(y, 12) : g());
  }
  t ? g() : setTimeout(y, 120);
  function b(te, he, pe) {
    let ge = te + "#" + he,
      ye = r.get(ge);
    if (ye) {
      pe(ye);
      return;
    }
    (a.has(ge) || a.set(ge, []), a.get(ge).push(pe));
    let Le = d.findIndex((ke) => ke.k === ge);
    if (Le > 0 && !d[Le].steps) {
      let [ke] = d.splice(Le, 1);
      d.splice(d[0] && d[0].steps ? 1 : 0, 0, ke);
    }
  }
  let m = (te) => {
      let he = e.createGain();
      return ((he.gain.value = te), he);
    },
    A = m(1),
    _ = e.createDynamicsCompressor(),
    M = m(0.45),
    E = e.createWaveShaper(),
    w = m(0.9);
  ((_.threshold.value = -10),
    (_.knee.value = 6),
    (_.ratio.value = 6),
    (_.attack.value = 0.002),
    (_.release.value = 0.14));
  {
    let he = new Float32Array(2049);
    for (let pe = 0; pe < 2049; pe++) {
      let ge = ((pe / 2048) * 2 - 1) * 2,
        ye = Math.abs(ge);
      he[pe] =
        Math.sign(ge) *
        (ye <= 0.6 ? ye : 0.6 + 0.4 * Math.tanh((ye - 0.6) / 0.4));
    }
    E.curve = he;
    try {
      E.oversample = "2x";
    } catch {}
  }
  (A.connect(_),
    _.connect(M),
    M.connect(E),
    E.connect(w),
    w.connect(e.destination));
  let S = e.createBiquadFilter();
  ((S.type = "lowpass"), (S.frequency.value = 2e4), (S.Q.value = 0.5));
  let z = m(1);
  (S.connect(z), z.connect(A));
  let H = {
    world: m(1),
    near: m(0.95),
    amb: m(0.55),
    dry: m(1),
    music: m(0.62),
    // The gun in the player's own hands. It goes round the compressor: there it would only push the
    // rest down and come out no louder itself.
    gun: m(0.56),
  };
  (H.world.connect(S), H.near.connect(S), H.dry.connect(A));
  let O = m(1);
  (H.music.connect(O), O.connect(A));
  const over = m(1);
  over.connect(E);
  // Low end is what fills the shaper first; hold it back a little so the crack stays on top.
  const gunLow = e.createBiquadFilter();
  ((gunLow.type = "lowshelf"), (gunLow.frequency.value = 120), (gunLow.gain.value = -2));
  (H.gun.connect(gunLow), gunLow.connect(over));
  // Rain, wind and score step back for a shot and come up again behind its echo.
  const under = m(1);
  (H.amb.connect(under), under.connect(S));
  function duck(depth) {
    const now = e.currentTime, { gain } = under;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(depth, now, 0.014);
    gain.setTargetAtTime(1, now + 0.24, 0.42);
  }
  let q = m(1),
    U = m(1),
    T = m(0),
    D = e.createConvolver(),
    C = e.createConvolver(),
    G = m(0.75),
    j = m(0.95),
    N = m(0.9),
    Q = m(0.32),
    K = m(0.2);
  (H.world.connect(N),
    N.connect(q),
    H.near.connect(Q),
    Q.connect(q),
    q.connect(U),
    q.connect(T),
    U.connect(D),
    T.connect(C),
    D.connect(G),
    C.connect(j),
    G.connect(S),
    j.connect(S),
    H.music.connect(K),
    K.connect(C),
    b("ir_outdoor", 0, (te) => {
      D.buffer = te;
    }),
    b("ir_shed", 0, (te) => {
      C.buffer = te;
    }));
  function ie(te, he, pe, ge) {
    te.positionX
      ? ((te.positionX.value = he),
        (te.positionY.value = pe),
        (te.positionZ.value = ge))
      : te.setPosition(he, pe, ge);
  }
  function F(te) {
    let he = e.createPanner();
    return (
      (he.panningModel = te ? "HRTF" : "equalpower"),
      (he.distanceModel = "inverse"),
      (he.refDistance = 3),
      (he.rolloffFactor = 0.6),
      (he.maxDistance = 400),
      (he.coneInnerAngle = 360),
      he
    );
  }
  let X = {
    world: [],
    near: [],
    gun: [],
    dry: [],
    music: [],
  };
  function ne(te, he) {
    let pe = {
      g: m(0),
      pan: null,
      src: null,
      end: 0,
      start: 0,
      name: "",
      pri: 0,
    };
    (he
      ? ((pe.pan = F(!1)), pe.g.connect(pe.pan), pe.pan.connect(H[te]),
        // past the compressor: what a sound with `over` adds where the others stop getting louder
        (pe.over = m(0)), pe.pan.connect(pe.over), pe.over.connect(over))
      : pe.g.connect(H[te]),
      X[te].push(pe));
  }
  for (let te = 0; te < 22; te++) ne("world", !0);
  for (let te = 0; te < 12; te++) ne("near", !1);
  for (let te = 0; te < 10; te++) ne("gun", !1);
  for (let te = 0; te < 8; te++) ne("dry", !1);
  for (let te = 0; te < 3; te++) ne("music", !1);
  const clips = t ? null : createInterfaceClips(e, H.dry, {
    load: () => fetch(`${import.meta.env?.BASE_URL || "./"}audio/interface.ogg`).then((file) => {
      if (!file.ok) throw new Error(`interface.ogg: ${file.status}`);
      return file.arrayBuffer();
    }),
  });
  let re = {
      x: 0,
      y: 1.7,
      z: 0,
    },
    $ = !1,
    ue = !1,
    me = 0.9,
    ee = (i.game && i.game.state) || "title",
    B = 0,
    P = 0,
    V = 0,
    Y = 0,
    L = 0,
    Z = 0,
    J = 1,
    oe = 1,
    fe = 0,
    lastWorldHit = -9,
    lastEnemyImpact = -9,
    ae = -9,
    k = -9,
    ce = -9,
    ve = -9,
    _e = -9,
    Te = -9,
    Pe = {},
    Re = {
      autoIntensity: !0,
    };
  function Fe(te, he, pe, ge) {
    let ye = null,
      Le = 0,
      ke = null,
      Ue = null;
    for (let ct = 0; ct < te.length; ct++) {
      let De = te[ct];
      if (De.end <= ge) {
        ye || (ye = De);
        continue;
      }
      (De.name === he && (Le++, (!ke || De.start < ke.start) && (ke = De)),
        (!Ue ||
          De.pri < Ue.pri ||
          (De.pri === Ue.pri && De.start < Ue.start)) &&
          (Ue = De));
    }
    return Le >= (pe.max || 4)
      ? ke
      : ye || (Ue && Ue.pri <= pe.pri ? Ue : null);
  }
  function ze(te, he) {
    ((he = he || {}),
      (te = i_[te] || te),
      he.surface &&
        (te === "impact_concrete"
          ? (te = l_[he.surface] || te)
          : te === "step_concrete" && (te = Iv[he.surface] || te)));
    let pe = Go[te];
    if (!pe || pe.loop || pe.ir || !o()) return !1;
    let ge = he.variant;
    ge == null
      ? (ge = Pe[te] =
          ((Pe[te] || 0) + 1 + (pe.n > 2 && s() < 0.3 ? 1 : 0)) % pe.n)
      : (ge %= pe.n);
    let ye = r.get(te + "#" + ge);
    if (!ye) {
      if (tC.has(te)) {
        let Ht = e.currentTime;
        return (
          b(te, ge, () => {
            e.currentTime - Ht < 2.5 &&
              ze(
                te,
                Object.assign({}, he, {
                  variant: ge,
                }),
              );
          }),
          !1
        );
      }
      ye = p(te, ge);
    }
    let Le = e.currentTime,
      ke = he.pos,
      Ue = !!ke && pe.bus === "world",
      ct = Ue ? X.world : X[pe.bus === "world" ? "near" : pe.bus],
      De = Fe(ct, te, pe, Le);
    if (!De) return !1;
    let it = Le + (he.delay || 0),
      gt = De.g.gain;
    if ((gt.cancelScheduledValues(Le), De.end > Le && De.src)) {
      gt.setTargetAtTime(0, Le, 0.004);
      try {
        De.src.stop(Le + 0.025);
      } catch {}
      it = Math.max(it, Le + 0.025);
    }
    let Ot = he.jitter != null ? he.jitter : 0.035,
      xn = pi((he.pitch || 1) * (1 + (s() * 2 - 1) * Ot), 0.25, 4);
    const volume = (he.gain ?? 1) * (1 - s() * 0.08);
    gt.setValueAtTime(volume, it);
    if (Ue) {
      shotSpace.spatial(De, he.weapon, B > .5, it);
      let Ht = Array.isArray(ke)
        ? {
            x: ke[0],
            y: ke[1],
            z: ke[2],
          }
        : ke;
      (ie(De.pan, Ht.x || 0, Ht.y || 0, Ht.z || 0),
        (De.over.gain.value = pe.over || 0),
        (De.pan.refDistance = he.ref || pe.ref || 3),
        (De.pan.rolloffFactor =
          he.roll != null ? he.roll : pe.roll != null ? pe.roll : 0.6));
    }
    let $t = e.createBufferSource();
    return (
      ($t.buffer = ye),
      ($t.playbackRate.value = xn),
      $t.connect(De.g),
      he.space && shotSpace.reflect($t, he.weapon, volume, he.space, it),
      ($t.onended = () => {
        try {
          $t.disconnect();
        } catch {}
      }),
      $t.start(it),
      (De.src = $t),
      (De.start = it),
      (De.end = it + ye.duration / xn + 0.03),
      (De.name = te),
      (De.pri = pe.pri || 0),
      !0
    );
  }
  let We = new Set(),
    Ne = new Set(),
    dt = () => {},
    xe = !1,
    Ie = {
      setPos: dt,
      setGain: dt,
      setPitch: dt,
      stop: dt,
      alive: !1,
    };
  function Be(te, he) {
    he = he || {};
    let pe = Go[te];
    if (!pe || !pe.loop) return Ie;
    let ge = (te === "gull_rotor" || te === "hound_servo") && !he._auto;
    ge &&
      !he.hrtf &&
      (he = Object.assign(
        {
          hrtf: !0,
        },
        he,
      ));
    let ye = {
        name: te,
        alive: !0,
        vT: 1,
        vC: 1,
        px: 0,
        py: 0,
        pz: 0,
        gT: he.gain != null ? he.gain : 1,
        gC: 0,
        pT: he.pitch || 1,
        pC: he.pitch || 1,
        src: null,
        g: m(0),
        pan: null,
        rate: he.fade || 6,
      },
      Le = ye.g;
    if (
      (he.pos &&
        ((ye.pan = F(!!he.hrtf)),
        (ye.pan.refDistance = he.ref || pe.ref || 3),
        (ye.pan.rolloffFactor =
          he.roll != null ? he.roll : pe.roll != null ? pe.roll : 0.6),
        ye.g.connect(ye.pan),
        (Le = ye.pan)),
      Le.connect(H[he.bus || (he.pos ? "world" : pe.music ? "music" : "amb")]),
      (ye.setPos = (ke) => {
        ye.pan &&
          ke &&
          (Array.isArray(ke)
            ? ((ye.px = ke[0]), (ye.py = ke[1]), (ye.pz = ke[2]))
            : ((ye.px = ke.x || 0), (ye.py = ke.y || 0), (ye.pz = ke.z || 0)),
          Number.isFinite(ye.px + ye.py + ye.pz) &&
            ie(ye.pan, ye.px, ye.py, ye.pz));
      }),
      (ye.setGain = (ke) => {
        ye.gT = Math.max(0, +ke || 0);
      }),
      (ye.setPitch = (ke) => {
        ye.pT = pi(+ke || 1, 0.25, 4);
      }),
      (ye.stop = (ke) => {
        if (!ye.alive) return;
        ((ye.alive = !1), We.delete(ye), Ne.delete(ye));
        let Ue = ke ?? 0.18,
          ct = e.currentTime;
        try {
          (ye.g.gain.setValueAtTime(ye.gC, ct),
            ye.g.gain.linearRampToValueAtTime(0, ct + Ue),
            ye.src && ye.src.stop(ct + Ue + 0.03));
        } catch {}
        setTimeout(
          () => {
            try {
              (ye.src && ye.src.disconnect(),
                ye.g.disconnect(),
                ye.pan && ye.pan.disconnect());
            } catch {}
          },
          (Ue + 0.3) * 1e3,
        );
      }),
      he.pos && ye.setPos(he.pos),
      b(te, 0, (ke) => {
        if (!ye.alive) return;
        let Ue = e.createBufferSource();
        ((Ue.buffer = ke),
          (Ue.loop = !0),
          (Ue.playbackRate.value = ye.pC),
          Ue.connect(ye.g),
          Ue.start(0, he.offset != null ? he.offset : s() * ke.duration),
          (ye.src = Ue));
      }),
      We.add(ye),
      ge && (Ne.add(ye), !xe))
    ) {
      xe = !0;
      for (let ke of [...pn.keys()]) Rs(ke);
    }
    return ye;
  }
  let Xe = {
    on: !1,
    layers: {},
  };
  function Me() {
    if (Xe.on || !o()) return;
    for (let he of tm) if (!r.has(he + "#0")) return;
    let te = e.currentTime + 0.08;
    for (let he of tm) {
      let pe = m(0),
        ge = e.createBufferSource();
      ((ge.buffer = r.get(he + "#0")),
        (ge.loop = !0),
        ge.connect(pe),
        pe.connect(H.music),
        ge.start(te),
        (Xe.layers[he] = {
          g: pe,
          s: ge,
          c: 0,
        }));
    }
    ((Xe.on = !0), (Xe.t0 = te));
  }
  // Which part of the score plays: a SCENE_MIX key. Menus and results follow the game state; inside
  // a match the raid names the scene (music:scene) as bounties change hands.
  let scene = "title",
    lift = 1;
  // The charge loop of a launch (deploy:charge), and the scene to go back to if it is called off.
  let charge = null,
    chargeFrom = "prep";
  function we(te) {
    return sceneMix(scene, te);
  }
  function be(te) {
    Go[te].music && Me();
  }
  let Oe = {
      rain: Be("rain", {
        gain: 0,
        fade: 2,
      }),
      rainIn: Be("rain_interior", {
        gain: 0,
        fade: 2,
      }),
      wind: Be("wind", {
        gain: 0,
        fade: 2,
      }),
      sea: Be("sea", {
        gain: 0,
        pos: [33, -1, 0],
        fade: 2,
        bus: "amb",
      }),
    },
    pt = 0.4,
    ut = 0.4,
    nn = 2,
    bt = {
      fog: 14 + s() * 14,
      gull: 5 + s() * 8,
      hal: 4 + s() * 6,
      bang: 20 + s() * 25,
    };
  function Os(te, he) {
    let pe = 1 - 0.7 * P;
    if ((bt.fog -= te) <= 0 && !i.campus) {
      bt.fog = 40 + s() * 30;
      let ge = re.z + (s() * 2 - 1) * 250;
      ze("foghorn", {
        pos: [re.x + 320, 8, ge],
        ref: 400,
        gain: 0.34 * he * pe,
        pitch: s() < 0.3 ? 0.89 : 1,
        jitter: 0.01,
      });
    }
    if ((bt.gull -= te) <= 0 && !i.campus) {
      bt.gull = 9 + s() * 16;
      let ge = s() * 6.283,
        ye = 35 + s() * 50;
      ze("gull_cry", {
        pos: [
          re.x + Math.cos(ge) * ye,
          14 + s() * 18,
          re.z + Math.sin(ge) * ye,
        ],
        ref: ye,
        roll: 1,
        gain: (0.16 + s() * 0.16) * he * pe,
        jitter: 0.1,
      });
    }
    if (
      ((bt.hal -= te) <= 0 &&
        ((bt.hal = 6 + s() * 11),
        ze("halyard", {
          pos: [29 + s() * 8, 3 + s() * 6, -8 + s() * 32],
          ref: 16,
          roll: 0.5,
          gain: (0.3 + s() * 0.3) * he * pe,
          jitter: 0.08,
        })),
      (bt.bang -= te) <= 0)
    ) {
      bt.bang = 28 + s() * 34;
      let ge = 1.6 + s() * 3.2;
      ze("container_bang", {
        pos: [re.x + Math.cos(ge) * 150, 4, re.z + Math.sin(ge) * 150],
        ref: 150,
        gain: (0.2 + s() * 0.16) * he * pe,
        jitter: 0.12,
      });
    }
  }
  let pn = new Map(),
    Ti = 0;
  function ho(te) {
    !te ||
      xe ||
      pn.has(te) ||
      te.alive === !1 ||
      pn.set(te, {
        h: null,
        type: te.human ? "human" : te.type === "hound" ? "hound" : "gull",
        lx: te.pos ? te.pos.x : 0,
        ly: te.pos ? te.pos.y : 0,
        lz: te.pos ? te.pos.z : 0,
        sp: 0,
        d: 1e9,
        tune: 0.96 + s() * 0.1,
      });
  }
  function Rs(te) {
    let he = pn.get(te);
    he && (he.h && he.h.stop(0.12), pn.delete(te));
  }
  let Un = [];
  function zo(te) {
    if (((Ti -= te), Ti <= 0 && xe)) {
      ((Ti = 0.25), (Un.length = 0));
      for (let he of Ne)
        ((he.d = Math.hypot(he.px - re.x, he.py - re.y, he.pz - re.z)),
          Un.push(he));
      Un.sort((he, pe) => he.d - pe.d);
      for (let he = 0; he < Un.length; he++)
        Un[he].vT = he < 6 && Un[he].d < 90 ? 1 : 0;
    }
    if (Ti <= 0) {
      Ti = 0.25;
      let he = i.enemies && i.enemies.list;
      if (Array.isArray(he))
        for (let pe = 0; pe < he.length; pe++) {
          let ge = he[pe];
          ge && ge.alive !== !1 && !ge.human && !pn.has(ge) && ho(ge);
        }
      Un.length = 0;
      for (let [pe, ge] of pn) {
        if (pe.alive === !1 || (Array.isArray(he) && he.indexOf(pe) < 0)) {
          Rs(pe);
          continue;
        }
        let ye = pe.pos;
        ye &&
          ((ge.d = Math.hypot(ye.x - re.x, ye.y - re.y, ye.z - re.z)),
          Un.push(ge));
      }
      Un.sort((pe, ge) => pe.d - ge.d);
      for (let pe = 0; pe < Un.length; pe++) {
        let ge = Un[pe],
          ye = pe < 6 && ge.d < 90 && ge.type !== "human";
        ye && !ge.h
          ? (ge.h = Be(ge.type === "gull" ? "gull_rotor" : "hound_servo", {
              pos: [ge.lx, ge.ly, ge.lz],
              gain: 0,
              hrtf: !0,
              fade: 5,
              _auto: !0,
            }))
          : !ye && ge.h && (ge.h.stop(0.25), (ge.h = null));
      }
    }
    for (let [he, pe] of pn) {
      let ge = he.pos;
      if (ge) {
        if (te > 0) {
          let ye = Math.hypot(ge.x - pe.lx, ge.y - pe.ly, ge.z - pe.lz) / te;
          pe.sp += (Math.min(ye, 30) - pe.sp) * Math.min(1, te * 5);
        }
        if (((pe.lx = ge.x), (pe.ly = ge.y), (pe.lz = ge.z), !!pe.h))
          if ((pe.h.setPos(ge), pe.type === "gull"))
            (pe.h.setGain(1),
              pe.h.setPitch(pe.tune * (0.94 + 0.3 * pi(pe.sp / 10, 0, 1))));
          else {
            let ye = pi(pe.sp / 3, 0, 1);
            (pe.h.setGain(0.3 + 0.5 * ye),
              pe.h.setPitch(pe.tune * (0.88 + 0.3 * ye)));
          }
      }
    }
  }
  let $i = [];
  function ya() {
    for (let he of $i) he.h.stop(0.2);
    $i = [];
    let te = i.level && i.level.objectives;
    Array.isArray(te) &&
      te.forEach((he, pe) => {
        he &&
          he.pos &&
          $i.push({
            id: he.id,
            index: pe,
            pos: {
              x: he.pos.x,
              y: (he.pos.y || 0) + 1.2,
              z: he.pos.z,
            },
            h: Be("relay_hum", {
              pos: [he.pos.x, (he.pos.y || 0) + 1.2, he.pos.z],
              gain: 0.9,
            }),
          });
      });
  }
  function ba(te) {
    te = te || {};
    let he = $i.findIndex((pe) => te.id != null && pe.id === te.id);
    if (
      (he < 0 &&
        te.index != null &&
        (he = $i.findIndex((pe) => pe.index === te.index)),
      he >= 0)
    ) {
      let pe = $i[he];
      (pe.h.stop(0.08),
        $i.splice(he, 1),
        ze("relay_cut", {
          pos: pe.pos,
          gain: 1,
        }));
    } else
      ze("relay_cut", {
        gain: 0.8,
      });
  }
  let Hn = (te) => (te && typeof te.x == "number" ? te : null);
  const shotSpace = createShotSpace(e, S);
  let ln = (te, he) => {
    n &&
      n.on &&
      n.on(te, (pe) => {
        try {
          he(pe || {});
        } catch (ge) {
          console.error("[audio] " + te, ge);
        }
      });
  };
  bindHitFeedback(ln, ze, () => e.currentTime);
  const machines = createEnemyAudio({
    on: ln, player: () => i.player, play: ze, listener: re, clock: () => e.currentTime,
    duckCommand() {
      // Leave other world sounds and the positional attack tell untouched.
      const now = e.currentTime;
      const voice = X.world.find(v => v.name === "mech_command" && v.end > now);
      if (!voice) return;
      const gain = voice.g.gain, volume = gain.value;
      gain.setTargetAtTime(volume * .36, now, .009);
      gain.setTargetAtTime(volume, now + .2, .052);
    },
    enabled: () => !ue && o() && (ee === "playing" || ee === "spectating"),
  });
  // Optional recording, behind the UI preload. Without Ogg support or while
  // loading, the same positional calls already work as fully synthetic cues.
  if (clips) clips.ready.then(async () => {
    const file = await fetch(`${import.meta.env?.BASE_URL || "./"}audio/zone-entry.ogg`);
    if (!file.ok) throw new Error(`zone-entry.ogg: ${file.status}`);
    const zone = await e.decodeAudioData(await file.arrayBuffer());
    for (const role of ["elite", "boss"]) {
      const id = `mech_${role}_entry`, rendered = r_(id);
      addEntryTexture(rendered.ch[0], rendered.sr, zone, role);
      h(id + "#0", rendered);
    }
  }).catch((error) => console.warn("[audio] using synthetic entry cues", error));
  // Mono sprite, half a second per cue. Keep synthesized low end and
  // individual tails. Positional voices retain their own filtered reports.
  if (clips) clips.ready.then(async () => {
    const file = await fetch(`${import.meta.env?.BASE_URL || "./"}audio/hound.ogg`);
    if (!file.ok) throw new Error(`hound.ogg: ${file.status}`);
    const recording = await e.decodeAudioData(await file.arrayBuffer());
    const source = recording.getChannelData(0);
    if (recording.duration < 4.4) throw new Error("Truncated Hound sprite");
    const cues = ["shot_lever", "shot_revolver", "lever_open", "lever_close", "lever_insert",
      "revolver_open", "revolver_eject", "revolver_insert", "revolver_close"];
    cues.forEach((id, index) => {
      for (let variant = 0; variant < Go[id].n; variant++) {
        const { ch: [dry], sr } = r_(id, variant);
        const ratio = recording.sampleRate / sr;
        const start = index * recording.sampleRate / 2;
        for (let j = 0; j < Math.min(dry.length, sr * .4); j++) {
          const offset = start + j * ratio, a = Math.floor(offset);
          const sample = source[a] + (source[a+1] - source[a]) * (offset-a);
          dry[j] += sample * (index < 2 ? 1.05 : .92);
        }
        h(id + "#" + variant, o_(Go[id], dry, sr));
      }
    });
  }).catch(error => console.warn("[audio] using synthesized Hound cues", error));
  // Whole sounds cut from recordings, one mono file each. Until a file is there, and where it cannot be
  // decoded, the synthesized ones stand in. cuts: [[sound, variant, offset, seconds], ...]
  const useRecording = (name, length, cuts) => clips?.ready.then(async () => {
    const file = await fetch(`${import.meta.env?.BASE_URL || "./"}audio/${name}.ogg`);
    if (!file.ok) throw new Error(`${name}.ogg: ${file.status}`);
    const recording = await e.decodeAudioData(await file.arrayBuffer());
    if (recording.duration < length - 0.05) throw new Error(`truncated ${name} sprite`);
    const source = recording.getChannelData(0), sr = recording.sampleRate;
    for (const [id, variant, offset, seconds] of cuts) {
      const from = Math.round(offset * sr);
      h(id + "#" + variant, { sr, ch: [source.slice(from, from + Math.round(seconds * sr))] });
    }
  }).catch(error => console.warn(`[audio] ${name}.ogg unavailable, using the synthesized sounds`, error));
  // The eight guns that are not the Hounds' (scripts/build-gunfire.py), and what the garrison shrieks as
  // it comes awake (scripts/build-wake.py).
  useRecording("gunfire", GUNFIRE_SECONDS, Object.entries(GUNFIRE_CUTS).flatMap(([weapon, cuts]) =>
    cuts.map((cut, variant) => [WEAPON_SOUND_BY_ID[weapon], variant, ...cut])));
  useRecording("wake", WAKE_SECONDS, WAKE_CUTS.map((cut, variant) => ["hunt_wake", variant, ...cut]));
  // The hands on the gun, behind the UI preload as well.
  const handling = clips && createHandlingClips(e, H.near, {
    load: () => clips.ready.then(() => fetch(`${import.meta.env?.BASE_URL || "./"}audio/handling.ogg`)).then((file) => {
      if (!file.ok) throw new Error(`handling.ogg: ${file.status}`);
      return file.arrayBuffer();
    }),
  });
  function handle(weapon, cue) {
    if (!o() || handling?.play(weapon, cue)) return;
    const stand = HANDLING_STANDS[cue];
    stand && ze(...stand);
  }
  // The charge weapon's coil: one loop whose pitch and level follow the charge.
  let coil = null,
    coilAt = 0;
  // How far the ambience drops for one shot. The fast one is held down by the next anyway.
  const DUCK = { bully: 0.34, m77: 0.28, longshot: 0.18, wstr: 0.2, zeus: 0.18, lever: 0.22 };
  // The Hounds keep their own reports, which are sharper and leave more room under the ceiling than
  // the others: this fills it, so that they stand level with them.
  const TRIM = { lever: 1.75, revolver: 1.7 };
  // A burst comes from one place: look round again only after a step or a turn.
  const depthAt = { x: Infinity, y: 0, z: 0, fx: 0, fz: 0, t: -1, value: null };
  function shotDepth(origin, facing, space) {
    const fx = facing?.[0] ?? 1, fz = facing?.[2] ?? 0, now = e.currentTime;
    if (depthAt.value && now - depthAt.t < 1.2 && depthAt.inside === space.inside && fx * depthAt.fx + fz * depthAt.fz > 0.97 &&
        Math.hypot(origin.x - depthAt.x, origin.y - depthAt.y, origin.z - depthAt.z) < 0.7) return depthAt.value;
    Object.assign(depthAt, { x: origin.x, y: origin.y, z: origin.z, fx, fz, t: now, inside: space.inside });
    return (depthAt.value = probeShotDepth(i.physics, origin, facing, space));
  }
  (ln("weapon:fire", (ev) => {
    const origin = Hn(ev.origin) || re, facing = i.camera?.matrixWorld?.elements;
    const space = probeShotSpace(i.physics, origin, facing, B > .5);
    space.depth = shotDepth(origin, facing, space);
    duck(DUCK[ev.weapon] ?? 0.3);
    ze(WEAPON_SOUND_BY_ID[ev.weapon] || "rifle_shot", {
      gain: (ev.sound?.gain || 1) * (TRIM[ev.weapon] ?? 1),
      pitch: ev.sound?.pitch || 1,
      jitter: 0.012,
      weapon: ev.weapon,
      space,
    });
    ((J = Math.min(J, 0.4)),
      Y > 0.3 && (Y = Math.min(1, Y + 0.015)));
  }),
    ln("weapon:dry", (ev) => handle(ev.weapon, "dry")),
    ln("weapon:handling", (ev) => handle(ev.weapon, ev.cue)),
    ln("weapon:charge", (ev) => {
      coilAt = e.currentTime;
      if (ev.phase === "end" || ev.phase === "fire" || !(ev.level > 0)) {
        (coil && coil.stop(0.05), (coil = null));
        return;
      }
      (coil && coil.alive) ||
        (coil = Be("coil_hum", { gain: 0, pitch: 0.5, bus: "near", fade: 26, offset: 0 }));
      (coil.setGain(0.2 + 0.8 * ev.level),
        coil.setPitch(0.5 + 1.1 * ev.level * ev.level),
        ev.phase === "full" && ze("coil_full", { jitter: 0 }));
    }),
    ln("weapon:reload", (te) => {
      if (te.weapon === "lever" || te.weapon === "revolver") {
        const id = te.weapon + "_" + te.phase;
        if (Go[id]) ze(id, { jitter: .022 });
      }
      te.phase === "cancel" && handling?.cut();
    }),
    ln("weapon:melee", () =>
      ze("jump", {
        gain: 0.9,
        pitch: 1.2,
      }),
    ),
    ln("shell:bounce", (te) => {
      let he = e.currentTime;
      he - ce < 0.04 ||
        ((ce = he),
        te.surface === "water"
          ? ze("impact_water", {
              pos: Hn(te.pos),
              gain: 0.25,
              pitch: 1.7,
            })
          : ze("shell_bounce", {
              pos: Hn(te.pos),
              gain: te.surface === "metal" ? 1 : 0.8,
              pitch: te.surface === "metal" ? 1.12 : 1,
            }));
    }),
    ln("impact", (te) => {
      let he = e.currentTime;
      if (te.enemy) return;
      const other = te.from === "enemy";
      if (he - (other ? lastEnemyImpact : lastWorldHit) < 0.022) return;
      if (other) lastEnemyImpact = he;
      else lastWorldHit = he;
      let pe = Hn(te.point),
        ge = te.surface;
      if (
        other &&
        pe &&
        te.dir &&
        typeof te.dir.x == "number" &&
        he - Te > 0.09
      ) {
        let ye = te.dir,
          Le = ye.x * ye.x + ye.y * ye.y + ye.z * ye.z || 1,
          ke =
            ((re.x - pe.x) * ye.x +
              (re.y - pe.y) * ye.y +
              (re.z - pe.z) * ye.z) /
            Le;
        if (ke < -1.5) {
          let Ue = pe.x + ye.x * ke,
            ct = pe.y + ye.y * ke,
            De = pe.z + ye.z * ke,
            it = Math.hypot(re.x - Ue, re.y - ct, re.z - De);
          it < 3.2 &&
            ((Te = he),
            ze("whiz", {
              pos: {
                x: Ue,
                y: ct,
                z: De,
              },
              gain: pi(1.15 - it / 3.5, 0.3, 1),
              jitter: 0.1,
            }));
        }
      }
      (ze(l_[ge] || "impact_concrete", {
        pos: pe,
        gain: other ? 0.8 : 0.9,
        delay: te.from === "player" ? Math.min(0.045, (te.dist || 0) / 343) : 0,
        jitter: 0.07,
      }),
        he - ae > 0.22 &&
          ((ge === "metal" && s() < 0.24) ||
            (ge === "concrete" && s() < 0.07)) &&
          ((ae = he),
          ze("ricochet", {
            pos: pe,
            gain: 0.75,
            delay: 0.012,
            jitter: 0.12,
          })));
    }),
    ln("player:step", (te) => {
      let he = te.surface || "concrete";
      try {
        te.pos &&
          i.ground &&
          i.ground.isPuddle &&
          i.ground.isPuddle(te.pos.x, te.pos.z) &&
          (he = "water");
      } catch {}
      ze(Iv[he] || "step_concrete", {
        gain: (te.sprint ? 0.8 : 0.55) * (he === "water" ? 0.9 : 1),
        pitch: (te.sprint ? 1.05 : 1) * (he === "wood" ? 1.18 : 1),
        jitter: 0.06,
      });
    }),
    ln("player:jump", (te) =>
      ze("jump", te?.air ? { gain: 1, pitch: 1.4 } : {
        gain: 0.8,
      }),
    ),
    ln("player:land", (te) => {
      let he = pi(0.35 + (Math.abs(te.speed) || 4) / 10, 0.35, 1);
      (ze("land", {
        gain: he,
      }),
        (te.surface === "water" || te.surface === "metal") &&
          ze(Iv[te.surface], {
            gain: he * 0.8,
            pitch: 0.9,
          }));
    }),
    ln("player:hit", (te) => {
      let he = +te.amount || 10,
        pe = e.currentTime;
      (ze("hurt", {
        gain: pi(0.5 + he / 40, 0.5, 1),
        jitter: 0.08,
      }),
        he >= 6 &&
          pe - k > 1.8 &&
          ((k = pe),
          ze("ear_ring", {
            gain: pi(he / 28, 0.3, 1),
            jitter: 0.02,
          })),
        (Z = Math.max(Z, pi(he / 40, 0.2, 0.7))),
        (Y = Math.min(1, Math.max(Y, 0.6) + 0.15)));
    }),
    ln("player:dead", () => {
      handling?.cut();
      (e.currentTime - _e > 1 &&
        ((_e = e.currentTime),
        ze("death", {
          gain: 1,
          jitter: 0,
        })),
        (Z = 1));
    }),
    ln("enemy:spawn", (te) => ho(te.enemy)),
    ln("enemy:shield", ({ enemy, pos, raised }) => {
      if (!raised) return;
      if (machineProfile(enemy)?.rank >= 3) machines.sound(enemy, "shield", .84, pos);
      else ze("telegraph", { pos, gain: .7, pitch: .62, jitter: .02 });
    }),
    ln("enemy:alert", (te) => {
      Y = Math.max(Y, 0.6);
      if (machineProfile(te.enemy)) return;
      let he = e.currentTime;
      if (he - ve < 0.12) return;
      ve = he;
      let pe = te.enemy || {},
        side = relationOf(pe);
      // a mate spotting something is not a threat call
      side !== "ally" &&
        ze(pe.human ? "human_radio" : "alert", {
          pos: Hn(pe.pos) || Hn(te.pos),
          variant: pe.type === "hound" ? 1 : 0,
          pitch: side === "garrison" && pe.human ? 0.78 : pe.archetype === "heavy" ? 0.88 : pe.archetype === "scav" ? 1.08 : 1,
          gain: 0.9,
        });
    }),
    ln("enemy:fire", (te) => {
      let he = te.type || (te.enemy && te.enemy.type),
        pe = Hn(te.pos) || (te.enemy && Hn(te.enemy.pos)),
        side = relationOf(te.enemy),
        weapon = te.weapon || te.enemy?.weaponId,
        sound = shotSound(weapon, side),
        role = te.enemy && te.enemy.archetype;
      ze(sound || (he === "hound" ? "hound_fire" : "gull_fire"), {
        pos: pe,
        weapon,
        gain: side === "ally" ? 0.8 : role === "heavy" || role === "boss" ? 1.1 : 0.95,
        pitch: role === "boss" ? 0.84 : role === "heavy" ? 0.9 : role === "scav" ? 1.06 : 1,
        jitter: 0.025,
      });
      // a mate's covering fire should not start the combat music on its own
      side !== "ally" && (Y = Math.min(1, Math.max(Y, 0.6) + 0.05));
    }),
    ln("enemy:step", (te) => {
      if (machineProfile(te.enemy)) {
        if (!te.crash) machines.sound(te.enemy, "step", pi(.53 + (te.speed || 0) * .095, .55, 1), te.pos);
        return;
      }
      if (te.enemy && te.enemy.human) {
        let side = relationOf(te.enemy),
          pace = pi(0.55 + (+te.speed || 2) * 0.08, 0.5, 0.95);
        if (side === "ally") {
          ze("ally_step", { pos: Hn(te.pos), gain: te.crash ? 0.9 : pace * 0.8, variant: Math.floor(s() * 3) });
          return;
        }
        ze(side === "garrison" ? "garrison_step" : "human_step", {
          pos: Hn(te.pos),
          gain: te.crash ? 1 : pace,
          pitch: te.crash ? 0.7 : te.enemy.archetype === "boss" ? 0.82 : 1,
          variant: Math.floor(s() * 4),
          // a rival's boots carry further than anyone else's
          ref: side === "rival" ? 7 : void 0,
          roll: side === "rival" ? 0.6 : void 0,
        });
        side === "rival" &&
          ze("human_gear", {
            pos: Hn(te.pos),
            gain: te.crash ? 1.3 : 0.85,
            delay: 0.025,
            variant: Math.floor(s() * 4),
            ref: 6,
          });
        te.crash && ze("impact_concrete", { pos: Hn(te.pos), gain: 0.7, pitch: 0.75 });
        return;
      }
      if (te.crash) {
        (ze("hound_step", {
          pos: Hn(te.pos),
          gain: 1,
          pitch: 0.72,
        }),
          ze("impact_metal", {
            pos: Hn(te.pos),
            gain: 0.8,
            pitch: 0.55,
          }));
        return;
      }
      te.type !== "gull" &&
        ze("hound_step", {
          pos: Hn(te.pos),
          gain: pi(0.6 + (+te.speed || 2) * 0.1, 0.6, 1),
          jitter: 0.06,
        });
    }),
    ln("enemy:telegraph", (te) => {
      let he = te.enemy || {},
        pe = te.type || he.type,
        ge = pi(+te.time || 0.55, 0.15, 1.5);
      if (relationOf(he) === "ally") return;
      if (machineProfile(he)) {
        Y = Math.max(Y, .6);
        return;
      }
      (ze(he.human ? "human_radio" : "telegraph", {
        pos: Hn(te.pos) || Hn(he.pos),
        variant: pe === "hound" ? 1 : 0,
        pitch: he.human ? (relationOf(he) === "garrison" ? 0.7 : 0.82) : 0.55 / ge,
        gain: te.melee ? 0.7 : he.human ? 0.55 : 1,
        jitter: 0,
      }),
        (Y = Math.max(Y, 0.6)));
    }),
    ln("enemy:melee", (te) => {
      let he = Hn(te.pos) || (te.enemy && Hn(te.enemy.pos)),
        human = te.enemy && te.enemy.human;
      if (machineProfile(te.enemy)) machines.sound(te.enemy, "step", 1.15);
      else ze(human ? "human_step" : "hound_step", { pos: he, gain: 1, pitch: .8 });
      ze(human ? "impact_concrete" : "impact_metal", { pos: he, gain: .9, pitch: .7 });
      ze("hurt", { gain: .6 });
    }),
    ln("enemy:killed", (te) => {
      let he = te.enemy,
        pe = te.type || (he && he.type),
        ge = Hn(te.pos) || (he && Hn(he.pos));
      if (he) Rs(he);
      if (machineProfile(he)) return machines.sound(he, "down");
      ze(he && he.human ? "human_down" : pe === "hound" ? "hound_die" : "gull_die", {
        pos: ge,
        gain: 1,
        pitch: he && he.archetype === "heavy" ? 0.83 : 1,
        jitter: 0.05,
      });
    }),
    ln("explosion", (te) => {
      let he = pi(+te.size || 1, 0.3, 3),
        pe = Hn(te.pos);
      if (
        (ze("explosion", {
          pos: pe,
          gain: pi(0.6 + 0.25 * he, 0.5, 1.1),
          pitch: pi(1.12 - 0.1 * he, 0.8, 1.15),
          jitter: 0.04,
        }),
        pe)
      ) {
        let ge = Math.hypot(pe.x - re.x, pe.y - re.y, pe.z - re.z);
        Z = Math.max(Z, pi(1 - (ge - 5) / 10, 0, 0.8));
      }
      ((Y = Math.max(Y, 0.6)), (J = Math.min(J, 0.4)));
    }),
    ln("objective:done", (te) => {
      (ba(te),
        ze("objective", {
          delay: 0.35,
          gain: 1,
          jitter: 0,
        }));
    }),
    ln("objective:all", () =>
      ze("objective_all", {
        delay: 2.2,
        gain: 1,
        jitter: 0,
      }),
    ));
  let Zo = () => {
    let te = e.currentTime;
    te - _e > 6 &&
      ((_e = te),
      ze("complete", {
        gain: 1,
        jitter: 0,
      }));
  };
  (ln("extraction:reached", Zo),
    // a map-wide bounty broadcast: the objective chime, without its delay
    ln("bounty:broadcast", (te) => {
      let he = te || {};
      ze(he.type === "boss:killed" ? "cue_hunt" : he.type === "gate:opening" ? "cue_alarm" : he.tone === "hot" ? "cue_hot" : he.tone === "own" ? "cue_own" : "cue_info", { gain: 1, jitter: 0 });
    }),
    ln("thunder", (te) => {
      let he = pi(te.intensity != null ? +te.intensity : 0.6, 0.1, 1);
      ze("thunder", {
        variant: he > 0.6 ? 1 : 0,
        delay: 0.5 + (1 - he) * 2 + s() * 0.6,
        gain: 0.35 + 0.65 * he,
        jitter: 0.1,
      });
    }),
    // The level is ready under the deployment sequence: the start-up phrase, timed so that its
    // stab lands as the controls go live (`lead` seconds from now).
    ln("deploy:boot", (te) => {
      const lead = te?.lead ?? BOOT_CUE.hit;
      ze("deploy_boot", { gain: 1, jitter: 0, delay: Math.max(0, lead - BOOT_CUE.hit) });
      // the charge loop gives way as the phrase climbs and is gone when its stab lands
      charge && charge.stop(Math.max(0.3, lead));
      charge = null;
    }),
    // The room launched (ui/deploy-intro.js): the lobby's music is cut off and the charge loop
    // winds up under the count and the loading screen. Called off, the lobby's music comes back.
    ln("deploy:charge", (te) => {
      const on = Boolean(te && te.on);
      if (on === Boolean(charge)) return;
      if (on) {
        chargeFrom = scene === "launch" ? chargeFrom : scene;
        scene = "launch";
        ze("deploy_launch", { gain: 1, jitter: 0 });
        charge = Be("deploy_charge", { gain: 0.95, fade: 1.4, bus: "music", offset: 0 });
      } else {
        charge.stop(0.5);
        charge = null;
        if (scene === "launch") scene = chargeFrom;
      }
    }),
    // the interface's cues (src/ui/ui-cues.js sends one per action): the recorded cut, or the
    // synthesised cue while the file is not in
    ln("ui:cue", (te) => {
      const cue = te && te.cue;
      if (o() && INTERFACE_CUES[cue] && !clips?.play(cue)) ze(INTERFACE_CUES[cue].stand);
    }),
    ln("game:state", (te) => {
      let he = ee;
      if (((ee = te.state || ee), ee === "playing" && he !== "paused")) {
        if (he !== "spectating") machines.reset();
        ((Y = 0), (Z = 0), ya());
        for (let pe of [...pn.keys()]) pe.alive === !1 && Rs(pe);
      }
      (ee === "complete" && Zo(),
        ee === "paused" ? (ue = !0) : he === "paused" && (ue = !1));
      if (ee === "title" || ee === "intro") scene = "title";
      else if (ee === "won" || ee === "complete") scene = "won";
      else if (ee === "dead") {
        scene = "lost";
        // a loss without a death (a rival got out, or time ran out) still gets its cue
        if (he !== "dead" && e.currentTime - _e > 3) {
          _e = e.currentTime;
          ze("death", { gain: 1, jitter: 0 });
        }
      } else if (ee === "playing" && he !== "paused" && !MATCH_SCENES.has(scene)) scene = "search";
    }),
    ln("music:scene", (te) => {
      let he = te && te.scene;
      // a launch keeps the floor: a menu scene named meanwhile is where a called-off launch returns
      if (charge && SCENE_MIX[he] && !MATCH_SCENES.has(he)) {
        chargeFrom = he;
        return;
      }
      // menu scenes only apply outside a match, match scenes only inside one
      if (SCENE_MIX[he] && (MATCH_SCENES.has(he) || he === "downed") === (ee === "playing" || ee === "paused")) scene = he;
    }),
    // A flashbang is a sharp, high crack.
    ln("throwable:burst", (te) => {
      te && te.kind === "flashbang" && ze("explosion", { pos: Hn(te.pos) || void 0, gain: 0.8, pitch: 1.6, jitter: 0.03 });
    }),
    // The player's own throw: the grenade comes off the vest, the ring out of it, the arm swings on
    // release. Of anybody else's only the ring is heard, from where they stand.
    ln("throwable:windup", (te) => {
      te && te.by === "player" && handle("b33", "grip");
    }),
    ln("throwable:pin", (te) => {
      te && ze("grenade_pin", { pos: Hn(te.pos) || void 0, gain: te.pos ? 1 : 0.7, pitch: te.kind === "frag" ? 1 : 1.12, jitter: 0.03 });
    }),
    ln("throwable:thrown", (te) => {
      if (te.by === "player") return ze("jump", { gain: 0.55, pitch: 0.75, jitter: 0.04 });
      const boss = i.enemies?.list?.find(unit => unit.archetype === "boss" && unit.hunt?.id === te.by);
      if (boss) machines.sound(boss, "throw", 1, te.from);
    }),
    // Close to a grenade: the ears ring, and hear little else until it wears off (raid.dazed, below).
    ln("player:dazed", (te) => {
      const strength = pi(+te?.strength || 0, 0, 1);
      ze("ear_ring", { gain: 0.3 + 0.7 * strength, jitter: 0.02 });
      Z = Math.max(Z, 0.9 * strength);
    }),
    ln("audio:cue", (te) => {
      te && te.cue && ze(te.cue, { gain: te.gain != null ? te.gain : 1, jitter: 0, pos: Hn(te.pos) || void 0 });
    }));
  function yr() {
    if ((($ = !0), e.state !== "running" && e.state !== "closed"))
      try {
        let te = e.resume();
        te && te.catch && te.catch(() => {});
      } catch {}
  }
  if (typeof window < "u" && !t) {
    let te = () => {
      if ((yr(), o()))
        for (let he of ["pointerdown", "keydown", "touchend", "mousedown"])
          window.removeEventListener(he, te, !0);
    };
    for (let he of ["pointerdown", "keydown", "touchend", "mousedown"])
      window.addEventListener(he, te, {
        capture: !0,
        passive: !0,
      });
    document.addEventListener("visibilitychange", () => {
      try {
        document.hidden ? e.suspend() : $ && e.resume();
      } catch {}
    });
  }
  function lu(te) {
    te = Math.min(Math.max(+te || 0, 0), 0.25);
    // nothing has reported the coil for a while (a pause, a menu): it does not hum on its own
    coil && e.currentTime - coilAt > 0.3 && (coil.stop(0.08), (coil = null));
    let he = i.camera,
      pe = e.listener;
    if (he && he.matrixWorld) {
      let De = he.matrixWorld.elements;
      ((re.x = De[12]),
        (re.y = De[13]),
        (re.z = De[14]),
        Number.isFinite(re.x + re.y + re.z + De[8] + De[4]) &&
          (pe.positionX
            ? ((pe.positionX.value = re.x),
              (pe.positionY.value = re.y),
              (pe.positionZ.value = re.z),
              (pe.forwardX.value = -De[8]),
              (pe.forwardY.value = -De[9]),
              (pe.forwardZ.value = -De[10]),
              (pe.upX.value = De[4]),
              (pe.upY.value = De[5]),
              (pe.upZ.value = De[6]))
            : (pe.setPosition(re.x, re.y, re.z),
              pe.setOrientation(
                -De[8],
                -De[9],
                -De[10],
                De[4],
                De[5],
                De[6],
              ))));
    }
    let ge = i.level && i.level.interiorBoxes;
    if (Array.isArray(ge) && ge.length) {
      let De = 0;
      for (let it = 0; it < ge.length; it++) {
        let gt = ge[it];
        if (
          gt &&
          gt.min &&
          gt.max &&
          re.x > gt.min.x &&
          re.x < gt.max.x &&
          re.y > gt.min.y - 0.5 &&
          re.y < gt.max.y &&
          re.z > gt.min.z &&
          re.z < gt.max.z
        ) {
          De = 1;
          break;
        }
      }
      B = De;
    }
    let ye = (De) => 1 - Math.exp(-te * De);
    if (
      ((P += (B - P) * ye(3)),
      (U.gain.value = 1 - 0.9 * P),
      (T.gain.value = P),
      !o())
    )
      return;
    Me();
    machines.update(i.enemies?.list);
    let Le = e.currentTime;
    let ke = ee === "playing" || ee === "intro";
    const deaf = ke ? pi(i.raid?.dazed || 0, 0, 1) : 0;
    ((fe +=
      ((ue ? 0 : ee === "title" ? 0.6 : ee === "dead" ? 0.7 : 1) - fe) *
      ye(1.2)),
      (oe += ((ue ? 0 : 1) - oe) * ye(12)),
      (z.gain.value = oe * (1 - 0.45 * deaf)),
      (over.gain.value = oe * Math.pow(0.3, pi(Z, 0, 1))),
      (Z += ((ee === "dead" ? 0.85 : Math.max(scene === "downed" ? 0.6 : 0, 0.8 * deaf)) - Z) * ye(ee === "dead" ? 3 : 0.9)),
      (S.frequency.value = 2e4 * Math.pow(0.03, pi(Z, 0, 1))),
      (w.gain.value = me),
      (nn -= te) <= 0 && ((nn = 3 + s() * 6), (ut = 0.12 + s() * 0.88)),
      (pt += (ut - pt) * ye(0.5)),
      Oe.rain.setGain(fe * (1 - 0.93 * P) * 0.95),
      Oe.rainIn.setGain(fe * P * 0.95),
      Oe.wind.setGain(fe * (0.3 + 0.7 * pt) * (1 - 0.65 * P) * 0.75),
      Oe.wind.setPitch(0.9 + 0.25 * pt),
      Oe.sea.setGain(i.campus ? 0 : fe * (1 - 0.5 * P) * 1),
      Oe.sea.setPos([33, -1, pi(re.z, -28, 26)]),
      !ue &&
        (ke || ee === "title" || ee === "complete") &&
        Os(te, ee === "title" ? 0.7 : 1),
      ue || zo(te),
      (Y = Math.max(0, Y - te * (pn.size ? 0.045 : 0.14))));
    let ct =
      ke || ue ? Math.max(V, Re.autoIntensity ? Math.max(0.15, Y) : 0) : 0;
    if (
      ((L += (ct - L) * ye(2)),
      (J += (1 - J) * ye(3.5)),
      (O.gain.value = J * (ue ? 0.45 : 1)),
      Xe.on)
    ) {
      let De = we(L),
        it = ye(1 / 0.5);
      // The whole score climbs a semitone while a team is extracting. Every stem gets the same
      // rate in the same tick, so they stay in phase.
      lift += ((scene === "extract" ? 1.0595 : 1) - lift) * ye(0.8);
      for (let gt = 0; gt < tm.length; gt++) {
        let Ot = Xe.layers[tm[gt]];
        ((Ot.c += (De[gt] - Ot.c) * it), (Ot.g.gain.value = Ot.c), (Ot.s.playbackRate.value = lift));
      }
    }
    for (let De of We)
      ((De.vC += (De.vT - De.vC) * ye(4)),
        (De.gC += (De.gT * De.vC - De.gC) * ye(De.rate)),
        (De.g.gain.value = De.gC),
        De.src &&
          Math.abs(De.pT - De.pC) > 1e-4 &&
          ((De.pC += (De.pT - De.pC) * ye(8)),
          (De.src.playbackRate.value = De.pC)));
  }
  async function de(te) {
    ((te = te || {}), await x);
    let he = e.sampleRate,
      pe = te.seconds || 10,
      ge = new OfflineAudioContext(2, he * pe, he),
      ye = new Map(),
      Le = {
        on(Tt, Ai) {
          (ye.has(Tt) || ye.set(Tt, []), ye.get(Tt).push(Ai));
        },
        emit(Tt, Ai) {
          for (let sn of ye.get(Tt) || []) sn(Ai);
        },
      },
      ke = new Float32Array(16);
    ((ke[0] = ke[5] = ke[10] = ke[15] = 1), (ke[13] = 1.7));
    let Ue = [
        {
          type: "gull",
          alive: !0,
          pos: {
            x: 6,
            y: 4,
            z: -9,
          },
        },
        {
          type: "hound",
          alive: !0,
          pos: {
            x: -8,
            y: 0,
            z: -14,
          },
        },
        {
          type: "gull",
          alive: !0,
          pos: {
            x: 0,
            y: 5,
            z: -30,
          },
        },
      ],
      ct = {
        min: {
          x: -99,
          y: -9,
          z: -99,
        },
        max: {
          x: 99,
          y: 99,
          z: 99,
        },
      },
      De = {
        events: Le,
        params: {},
        camera: {
          matrixWorld: {
            elements: ke,
          },
        },
        enemies: {
          list: [],
        },
        level: {
          interiorBoxes: te.interior
            ? [ct]
            : [
                {
                  min: {
                    x: 500,
                    y: 0,
                    z: 500,
                  },
                  max: {
                    x: 501,
                    y: 1,
                    z: 501,
                  },
                },
              ],
          objectives: [
            {
              id: "A",
              pos: {
                x: 4,
                y: 0,
                z: 3,
              },
            },
          ],
        },
      },
      it = u_(De, ge, {
        bufs: r,
      }),
      gt = 0.02,
      Ot = 0,
      xn = (Tt) => {
        let Ai = Tt * gt;
        if (
          (Tt === 0 &&
            Le.emit("game:state", {
              state: "playing",
            }),
          Ai < 3 &&
            Tt % 23 === 0 &&
            Le.emit("player:step", {
              surface: "concrete",
              sprint: !1,
            }),
          Tt === 150)
        ) {
          for (let sn of Ue)
            (De.enemies.list.push(sn),
              Le.emit("enemy:spawn", {
                enemy: sn,
              }));
          (Le.emit("enemy:alert", {
            enemy: Ue[0],
          }),
            it.setIntensity(1));
        }
        (Ai >= 3 &&
          Ai < 6 &&
          (Tt % 4 === 0 &&
            (Ai < 4.2 || Ai > 4.8) &&
            (Le.emit("weapon:fire", {}),
            Le.emit("impact", {
              point: {
                x: 4,
                y: 1,
                z: -12,
              },
              surface: Tt % 8 ? "metal" : "concrete",
              from: "player",
            }),
            Le.emit("shell:bounce", {
              pos: {
                x: 0.6,
                y: 0,
                z: 0.2,
              },
              surface: "concrete",
            })),
          Tt % 13 === 0 &&
            Le.emit("enemy:fire", {
              enemy: Ue[0],
              pos: Ue[0].pos,
              type: "gull",
            }),
          Tt % 17 === 0 &&
            Le.emit("enemy:fire", {
              enemy: Ue[1],
              pos: Ue[1].pos,
              type: "hound",
            }),
          Tt % 25 === 0 &&
            Le.emit("enemy:step", {
              pos: Ue[1].pos,
              type: "hound",
            })),
          Tt === 300 &&
            Le.emit("explosion", {
              pos: {
                x: 3,
                y: 0,
                z: -5,
              },
              size: 1.5,
            }),
          Tt === 350 &&
            Le.emit("player:hit", {
              amount: 20,
            }),
          Tt === 360 &&
            ((Ue[0].alive = !1),
            Le.emit("enemy:killed", {
              enemy: Ue[0],
              pos: Ue[0].pos,
              type: "gull",
            })),
          Tt === 400 &&
            (Le.emit("objective:done", {
              id: "A",
              index: 0,
              total: 3,
            }),
            it.setIntensity(0.15)));
      };
    for (let Tt = 1; Tt * gt < pe - 0.01; Tt++)
      ge.suspend(Tt * gt).then(() => {
        (xn(Tt), it.update(gt), Ot++, ge.resume());
      });
    (xn(0), it.update(gt));
    let $t = performance.now(),
      Ht = await ge.startRendering(),
      Je = performance.now() - $t,
      Pt = {
        interior: !!te.interior,
        renderMs: Math.round(Je),
        steps: Ot,
        peak: 0,
        over: 0,
        nan: 0,
        rmsDb: [],
        inst: it.debug(),
      },
      Vt = Ht.getChannelData(0),
      ss = Ht.getChannelData(1),
      Hs = Math.round(he / 2);
    for (let Tt = 0; Tt * Hs < Vt.length; Tt++) {
      let Ai = 0;
      for (let sn = Tt * Hs; sn < (Tt + 1) * Hs && sn < Vt.length; sn++) {
        let os = Vt[sn],
          rs = ss[sn];
        (!(Math.abs(os) < 1e9) || !(Math.abs(rs) < 1e9)) && Pt.nan++;
        let Ni = Math.max(Math.abs(os), Math.abs(rs));
        (Ni > Pt.peak && (Pt.peak = Ni),
          Ni >= 0.999 && Pt.over++,
          (Ai += os * os + rs * rs));
      }
      Pt.rmsDb.push(+(10 * Math.log10(Ai / (2 * Hs) + 1e-12)).toFixed(1));
    }
    return ((Pt.peak = +Pt.peak.toFixed(3)), Pt);
  }
  return (
    Object.assign(Re, {
      ctx: e,
      resume: yr,
      play: ze,
      loop: Be,
      update: lu,
      ready: x,
      // The score's five stems, moved ahead of everything still waiting to be synthesised: the
      // entrance holds its picture until the music is in (src/app/boot-screen.js).
      scoreReady: () => Promise.all(tm.map((name) => new Promise((done) => b(name, 0, done)))),
      selfTest: de,
      setIntensity(te) {
        V = pi(+te || 0, 0, 1);
      },
      setInterior(te) {
        B = pi(+te || 0, 0, 1);
      },
      setVolume(te) {
        ((me = pi(+te, 0, 1)),
          Number.isFinite(me) || (me = 0.9),
          (w.gain.value = me));
      },
      setPaused(te) {
        ue = !!te;
      },
      names: Object.keys(Go).filter((te) => !Go[te].ir),
      get intensity() {
        return L;
      },
      get interior() {
        return P;
      },
      debug() {
        let te = 0,
          he = e.currentTime;
        for (let pe in X) for (let ge of X[pe]) ge.end > he && te++;
        return {
          state: e.state,
          sampleRate: e.sampleRate,
          buffers: c,
          queued: d.length,
          genMs: Math.round(l),
          bootMs: Math.round(u),
          voices: te,
          loops: We.size,
          tracked: pn.size,
          music: Xe.on,
          intensity: +L.toFixed(2),
          interior: +P.toFixed(2),
          gameState: ee,
          scene,
          mix: we(L).map((value) => +value.toFixed(2)),
          layers: tm.map((name) => (Xe.layers[name] ? +Xe.layers[name].c.toFixed(2) : 0)),
          lift: +lift.toFixed(3),
          reverb: [!!D.buffer, !!C.buffer],
        };
      },
    }),
    Re
  );
}

export { createAudio };
