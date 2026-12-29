// DOM HUD, objective markers, damage feedback and radio subtitles.
import { Vector3 } from "../vendor/three-r180.js";
import { weaponPath } from "./weapon-icons.js";
import { itemIcon } from "./item-icons.js";
import { ammoFor, itemDef } from "../raid/items.js";
import {
  compassThreatSectors,
  COMPASS_THREAT_TUNING,
} from "./compass-threats.js";

var tx = 4;

var nx = -90;

var WC = 450;

var GC = {
  0: "N",
  45: "NE",
  90: "E",
  135: "SE",
  180: "S",
  225: "SW",
  270: "W",
  315: "NW",
};

var ix = 2 * Math.PI * 19;

function createElement(i, e, t) {
  let n = document.createElement(i);
  return (e && (n.className = e), t != null && (n.innerHTML = t), n);
}

// A pixel skull, 11 x 11 cells: it pops under the crosshair when the player downs or kills someone.
const SKULL_ROWS = [
  "..#######..",
  ".#########.",
  "###########",
  "##...#...##",
  "##...#...##",
  "##...#...##",
  "#####.#####",
  ".####.####.",
  "..#######..",
  "..#.#.#.#..",
  "..#.#.#.#..",
];
const SKULL_SVG = `<svg viewBox="0 0 11 11" aria-hidden="true"><path d="${SKULL_ROWS.map((row, y) =>
  row.replace(/[.]|#+/g, (run, x) => (run[0] === "#" ? `M${x} ${y}h${run.length}v1h-${run.length}z` : ""))).join("")}"/></svg>`;
const SKULL_SECONDS = { down: 0.75, kill: 1.05 }; // matches the animations in src/ui/acid-hud.css
let skullTimer = 0;

function createHUD(context) {
  let e = document.getElementById("ui"),
    t = createElement("div", "hud");
  t.setAttribute("aria-hidden", "true");
  let n = createElement("div", "h-compass"),
    s = createElement("div", "h-tape"),
    o = "";
  for (let k = nx; k <= WC; k += 5) {
    let ce = (k - nx) * tx,
      ve = ((k % 360) + 360) % 360,
      _e = ve % 45 === 0,
      Te = ve % 15 === 0;
    ((o += `<i class="${_e ? "mj" : Te ? "md" : "mn"}" style="left:${ce}px"></i>`),
      _e
        ? (o += `<b class="${ve % 90 === 0 ? "card" : "ic"}" style="left:${ce}px">${GC[ve]}</b>`)
        : ve % 15 === 0 &&
          (o += `<b class="num" style="left:${ce}px">${String(ve).padStart(3, "0")}</b>`));
  }
  s.innerHTML = o;
  let r = createElement("div", "h-tape-wrap");
  r.appendChild(s);
  let a = createElement("div", "h-cmarks"),
    l = createElement("div", "h-heading", "000");
  const threatLayer = createElement("div", "h-threats");
  const threatSlots = Array.from(
    { length: COMPASS_THREAT_TUNING.maxMarkers },
    () => {
      const el = createElement("div", "h-threat", "<i></i>");
      threatLayer.appendChild(el);
      return { el, key: null, stamp: "" };
    },
  );
  let threatClock = 0;
  n.append(r, createElement("i", "h-needle"), threatLayer, a, l);
  let c = createElement(
      "div",
      "h-obj",
      '<div class="h-obj-head"><span class="h-obj-glyph">◇</span><div class="h-k">安全区</div><span class="h-obj-code">SAFE ZONE</span></div><div class="h-obj-t"></div><div class="h-relays" hidden><span>波次</span><b>0</b></div><div class="h-obj-foot">LOOT · ROTATE · SURVIVE</div>',
    ),
    u = c.querySelector(".h-obj-t"),
    h = c.querySelector(".h-relays"),
    f = h.querySelector("b"),
    p = [...h.querySelectorAll("i")],
    d = createElement("div", "h-warn"),
    v = createElement(
      "div",
      "h-cross",
      '<i class="c-t"></i><i class="c-b"></i><i class="c-l"></i><i class="c-r"></i><i class="c-dot"></i>',
    ),
    g = v.querySelectorAll("i"),
    x = createElement("div", "h-hit", "<i></i><i></i><i></i><i></i>"),
    y = createElement("div", "h-arcs"),
    b = [];
  for (let k = 0; k < 4; k++) {
    let ce = createElement(
      "div",
      "h-arc",
      '<svg viewBox="-100 -100 200 200"><path d="M -38 -84 A 92 92 0 0 1 38 -84" /><path class="tip" d="M -7 -97 L 0 -106 L 7 -97" /></svg>',
    );
    (y.appendChild(ce),
      b.push({
        el: ce,
        life: 0,
        src: new Vector3(),
        op: -1,
        rot: 1e9,
      }));
  }
  let m = createElement(
      "div",
      "h-prompt",
      `<svg viewBox="-24 -24 48 48"><circle class="bg" r="19"/><circle class="fg" r="19" stroke-dasharray="${ix.toFixed(2)}" stroke-dashoffset="${ix.toFixed(2)}" transform="rotate(-90)"/></svg><span class="h-key">F</span><span class="h-plabel"></span>`,
    ),
    A = m.querySelector(".fg"),
    _ = m.querySelector(".h-key"),
    M = m.querySelector(".h-plabel"),
    E = createElement("div", "h-feed"),
    w = createElement("div", "h-msg"),
    S = createElement(
      "div",
      "h-health",
      '<div class="h-vitals-head"><span class="h-k">VITALS // OPERATOR</span><span>01</span></div><div class="h-hp-row"><div class="h-hp-track"><div class="h-hp-bar">' +
        "<i></i>".repeat(10) +
        '</div></div><b class="h-hp-n">100</b><span class="h-hp-unit">HP</span></div><div class="h-vitals-foot"><span>NEURAL LINK</span><b>ONLINE</b></div>',
    ),
    z = S.querySelector(".h-hp-n"),
    H = [...S.querySelectorAll(".h-hp-bar i")],
    O = createElement(
      "div",
      "h-ammo",
      '<div class="h-cue"></div><div class="h-ammo-top"><div class="h-wname"></div><span>PRIMARY</span></div><div class="h-coil"><i></i></div><div class="h-ammo-row"><span class="h-slot-n">1</span><div class="h-ammo-mag"><b class="h-ammo-n">30</b><span class="h-ammo-unit">MAG</span></div><div class="h-reserve"><span class="h-ammo-r">120</span><span class="h-caliber"></span></div><svg class="h-gun-icon" viewBox="0 0 120 40" aria-hidden="true"><path d=""/></svg></div><div class="h-pips"></div><div class="h-ammo-foot"><span>RESERVE</span><span>FIRE CONTROL</span></div>',
    ),
    q = O.querySelector(".h-ammo-n"),
    U = O.querySelector(".h-ammo-r"),
    ammoLabel = O.querySelector(".h-caliber"),
    T = O.querySelector(".h-pips"),
    D = O.querySelector(".h-wname"),
    C = O.querySelector(".h-cue"),
    slotChip = O.querySelector(".h-slot-n"),
    coilBar = O.querySelector(".h-coil i"),
    gunPath = O.querySelector(".h-gun-icon path"),
    // a charge weapon's coil, under the crosshair: fills while the trigger is held
    charge = createElement("div", "h-charge", "<i></i>"),
    skull = createElement("div", "h-skull", SKULL_SVG),
    chargeBar = charge.querySelector("i"),
    G = createElement("div", "h-marks");
  const survival = createElement(
    "div",
    "h-survival",
    '<div><span>区域</span><b data-survival="wave">01</b></div><div><span>敌兵</span><b data-survival="alive">0</b></div><div><span>击倒</span><b data-survival="kills">0</b></div><div><span>行动</span><b data-survival="time">00:00</b></div><p data-survival="phase"></p>',
  );
  const countdown = createElement(
    "div",
    "h-countdown",
    "<span>首波来袭</span><b>5</b><small>WASD 移动 · 鼠标瞄准 · Space 跳跃</small>",
  );
  const survivalFields = Object.fromEntries(
    [...survival.querySelectorAll("[data-survival]")].map((el) => [
      el.dataset.survival,
      el,
    ]),
  );
  (t.append(G, n, c, survival, countdown, d, y, v, charge, skull, x, m, E, w, S, O),
    e.appendChild(t));
  let j = createElement(
    "div",
    "comms",
    '<span class="comms-who">战况</span><span class="comms-t"></span>',
  );
  (j.setAttribute("role", "status"), j.setAttribute("aria-live", "polite"));
  let N = j.querySelector(".comms-t");
  e.appendChild(j);
  let Q = !1,
    K = 420,
    ie = innerWidth,
    F = innerHeight,
    X = {
      ammo: -1,
      mag: -1,
      reserve: -1,
      name: null,
      cue: null,
      low: null,
      hp: -1,
      hpSeg: -1,
      hurt: null,
      head: -1,
      tapeX: 1e9,
      gap: -1,
      crossOn: null,
      promptOn: null,
      promptText: null,
      promptT: -1,
      promptKey: null,
      marksOn: null,
      done: -1,
      total: -1,
      coil: -2,
      slotN: -1,
    },
    ne = [],
    re = "",
    $ = 0,
    ue = 0,
    me = [],
    ee = null,
    B = 0,
    P = 0,
    V = 0,
    Y = 0,
    L = 0,
    Z = [],
    J = [],
    oe = new Vector3(),
    fe = null,
    le = -1;
  const objectiveClock = createElement("span", "h-obj-count", "<b></b><span> 后开启</span>");
  c.insertBefore(objectiveClock, h);
  objectiveClock.hidden = true;
  function clearThreatCompass() {
    threatClock = 0;
    for (const slot of threatSlots) {
      slot.key = null;
      slot.stamp = "";
      slot.el.classList.remove("on");
    }
  }
  function R() {
    ((ie = innerWidth),
      (F = innerHeight),
      (K = n.clientWidth || Math.min(420, ie * 0.6)),
      (X.tapeX = 1e9),
      (X.gap = -1));
    threatClock = 0;
    for (let k of J) ((k.lastC = 1e9), (k.lastW = ""));
  }
  (addEventListener("resize", R),
    context.events.on("player:hitEnemy", (k) => {
      (I.hitmarker(
        k && k.killed
          ? "kill"
          : k?.material === "shield" ? "shield"
          : k?.source === "frag" ? "frag"
          : k?.weak || k?.part === "weak" ? "weak" : "hit",
      ),
        k &&
          k.killed &&
          k.weak &&
          fe &&
          le === context.time.frame &&
          !fe.weak &&
          ((fe.weak = !0), (fe.el.innerHTML += "<em>弱点命中</em>")));
    }),
    context.events.on("enemy:killed", (k) => {
      const enemy = k?.enemy, archetype = enemy?.archetype;
      const label = enemy?.title ? `「${enemy.title}」` : enemy?.squadRole === "leader" || archetype === "boss" ? "Boss" : archetype === "guard" ? "护卫" : archetype === "heavy" ? "重甲兵" : archetype === "raider" ? "步枪兵" : "掠袭者";
      const name = enemy?.callsign;
      // Hunters and the garrison also fall to each other; only named deaths are worth a line.
      if (k.cause !== "player") {
        if (!name) return;
        I.feed(k.cause === "bleed" ? `<em>${name}</em> 流血身亡` : `<em>${k.killer?.callsign || "守军"}</em> 击杀 <em>${name}</em>`).el.classList.add("other");
        return;
      }
      ((fe = I.feed(name ? `你击杀了 <em>${name}</em>` : `<b>${label}</b> 已击杀`)),
        (le = context.time.frame));
    }),
    // The player put someone down (pale skull) or killed them (red; lime for an elite or the Boss).
    context.events.on("player:takedown", (k) => {
      const kind = k?.kind === "down" ? "down" : "kill";
      skull.className = "h-skull";
      void skull.offsetWidth; // restart the pop when two land back to back
      skull.className = `h-skull on ${kind}${k?.major ? " major" : ""}`;
      clearTimeout(skullTimer);
      skullTimer = setTimeout(() => (skull.className = "h-skull"), SKULL_SECONDS[kind] * 1000);
    }),
    context.events.on("player:hit", (k) => {
      if (!k || !k.fromPos) return;
      let ce = b[0];
      for (let ve of b) {
        if (ve.life <= 0) {
          ce = ve;
          break;
        }
        ve.life < ce.life && (ce = ve);
      }
      (ce.src.copy(k.fromPos), (ce.life = 1.5), (ce.max = 1.5));
    }));
  let I = {
    root: t,
    show(k) {
      k = !!k;
      if (!k) clearThreatCompass();
      if (k === Q) return;
      Q = k;
      t.classList.toggle("on", k);
      if (k) R();
    },
    setSurvival({
      wave = 0,
      alive = 0,
      kills = 0,
      time = 0,
      phase = "countdown",
      seconds = 0,
      remaining = 0,
    }) {
      survivalFields.wave.textContent = String(Math.max(1, wave)).padStart(
        2,
        "0",
      );
      survivalFields.alive.textContent = String(alive);
      survivalFields.kills.textContent = String(kills);
      survivalFields.time.textContent = `${String(Math.floor(time / 60)).padStart(2, "0")}:${String(Math.floor(time % 60)).padStart(2, "0")}`;
      survivalFields.phase.textContent =
        phase === "supply"
          ? `补给间歇 · ${seconds} 秒后下一波`
          : phase === "countdown"
            ? "准备迎战"
            : `本波待增援 ${remaining}`;
      survival.dataset.phase = phase;
      countdown.classList.toggle("on", phase === "countdown" && seconds > 0);
      countdown.querySelector("b").textContent = String(seconds);
    },
    setObjective(k) {
      objectiveClock.hidden = true;
      ((k = k || ""),
        k !== re &&
          ((re = k),
          ($ = 0),
          (ue = 0),
          (u.textContent = ""),
          c.classList.toggle("has", !!k),
          c.classList.remove("flash"),
          c.offsetWidth,
          c.classList.add("flash")));
    },
    setObjectiveCountdown(seconds, suffix = "后开启") {
      const value = Math.max(0, Math.ceil(seconds));
      const clock = `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
      objectiveClock.hidden = false;
      objectiveClock.querySelector("b").textContent = clock;
      const label = objectiveClock.querySelector("span");
      if (label.textContent !== " " + suffix) label.textContent = " " + suffix;
    },
    setRelays(k, ce) {
      ce = Math.min(24, Math.max(0, ce | 0));
      if (!(k === X.done && ce === X.total)) {
        if (ce !== X.total) {
          (p.forEach((ve) => ve.remove()), (p = []));
          for (let ve = 0; ve < ce; ve++) {
            let _e = document.createElement("i");
            (h.insertBefore(_e, f), p.push(_e));
          }
        }
        ((X.done = k),
          (X.total = ce),
          p.forEach((ve, _e) => ve.classList.toggle("cut", _e < k)),
          (f.textContent = `${k}/${ce}`),
          h.classList.toggle("all", k >= ce && ce > 0));
      }
    },
    setMarkers(k) {
      for (let ce of J) (ce.cEl.remove(), ce.wEl?.remove());
      J = (k || []).map((ce) => {
        let ve = createElement(
            "div",
            "h-cm " + (ce.kind || "relay"),
            `<i></i><b>${ce.short || ""}</b><span></span>`,
          ),
          _e = ce.compassOnly ? null : createElement(
            "div",
            "h-wm " + (ce.kind || "relay"),
            `<i></i><b>${ce.short || ""}</b><span></span>`,
          );
        return (
          a.appendChild(ve),
          _e && G.appendChild(_e),
          {
            ...ce,
            cEl: ve,
            wEl: _e,
            cDist: ve.querySelector("span"),
            wDist: _e?.querySelector("span"),
            lastD: -1,
            lastC: 1e9,
            lastW: "",
            vis: null,
          }
        );
      });
    },
    setPrompt(k, ce = 0, key = null) {
      let ve = !!k;
      if (
        (ve !== X.promptOn &&
          ((X.promptOn = ve),
          m.classList.toggle("on", ve),
          context.input.setPrompt && context.input.setPrompt(ve)),
        !ve)
      )
        return;
      let _e =
        key ||
        (context.input.touch
          ? "USE"
          : context.input.gamepad && !context.input.locked
            ? "Y"
            : "F");
      _e !== X.promptKey &&
        ((X.promptKey = _e),
        (_.textContent = _e),
        _.classList.toggle("wide", _e.length > 1));
      let Te = `按 ${_e} · ${k}`;
      Te !== X.promptText && ((X.promptText = Te), (M.textContent = Te));
      let Pe = Math.round(ce * 200) / 200;
      Pe !== X.promptT &&
        ((X.promptT = Pe),
        A.setAttribute("stroke-dashoffset", (ix * (1 - Pe)).toFixed(2)),
        m.classList.toggle("busy", Pe > 0));
    },
    radio(k, ce = 4.5) {
      if (!k || me.some((line) => line.text === k)) return;
      while (me.length >= 3) me.shift();
      me.push({ text: k, secs: Math.min(8, Math.max(1, ce)) });
    },
    clearRadio() {
      ((me.length = 0), (ee = null), j.classList.remove("on"));
    },
    warn(k, ce = 3) {
      ((d.textContent = k),
        (Y = ce),
        d.classList.remove("on"),
        d.offsetWidth,
        d.classList.add("on"));
    },
    message(k, ce = 3) {
      ((w.textContent = k || ""),
        (L = k ? ce : 0),
        w.classList.toggle("on", !!k));
    },
    feed(k) {
      let ce = createElement("div", "h-fl", k);
      E.appendChild(ce);
      let ve = {
        el: ce,
        life: 4.2,
        weak: !1,
      };
      for (Z.push(ve); Z.length > 4;) Z.shift().el.remove();
      return ve;
    },
    hitmarker(k = "hit") {
      x.className = "h-hit " + k;
      let ce = k === "weak" || k === "kill" ? 1.5 : 1.15;
      try {
        x.animate(
          [
            {
              opacity: 1,
              transform: `translate(-50%,-50%) scale(${ce})`,
            },
            {
              opacity: 1,
              transform: "translate(-50%,-50%) scale(1)",
              offset: 0.35,
            },
            {
              opacity: 0,
              transform: "translate(-50%,-50%) scale(0.92)",
            },
          ],
          {
            duration: k === "kill" ? 420 : 240,
            easing: "ease-out",
          },
        );
      } catch {}
    },
    reset() {
      clearThreatCompass();
      countdown.classList.remove("on");
      ((me.length = 0), (ee = null), j.classList.remove("on"));
      for (let k of Z) k.el.remove();
      Z.length = 0;
      for (let k of b) k.life = 0;
      ((Y = 0),
        d.classList.remove("on"),
        I.message(""),
        I.setPrompt(null),
        I.setObjective(""),
        (X.hp = -1));
    },
    update: se,
  };
  function updateThreatCompass(dt) {
    threatClock -= dt;
    if (threatClock > 1e-6) return;
    threatClock = Math.max(
      0,
      threatClock + 1 / COMPASS_THREAT_TUNING.updatesPerSecond,
    );
    const markers = compassThreatSectors(
      context.player,
      context.enemies?.list || [],
      {
        halfAngle: (K / 2 - 14) / tx,
      },
    );
    const activeKeys = new Set(markers.map((marker) => marker.key));
    for (const slot of threatSlots) {
      if (activeKeys.has(slot.key)) continue;
      slot.key = null;
      slot.stamp = "";
      slot.el.classList.remove("on");
    }
    for (const marker of markers) {
      const slot =
        threatSlots.find((item) => item.key === marker.key) ||
        threatSlots.find((item) => item.key === null);
      if (!slot) break;
      slot.key = marker.key;
      const x = Math.round(marker.offsetDegrees * tx);
      const stamp = `${x}:${marker.edge}:${marker.elevation}`;
      if (stamp !== slot.stamp) {
        slot.stamp = stamp;
        slot.el.style.transform = `translate3d(${x}px,0,0)`;
        slot.el.dataset.edge = marker.edge;
        slot.el.dataset.elevation =
          marker.elevation > 0 ? "up" : marker.elevation < 0 ? "down" : "flat";
      }
      slot.el.classList.add("on");
    }
  }
  function se(k) {
    if ((ae(k), !Q)) return;
    // a hunt gives nobody away on the compass (src/raid/raid.js: hunting)
    context.raid?.hunting ? clearThreatCompass() : updateThreatCompass(k);
    let ce = context.player,
      ve = context.weapon || {},
      _e = context.camera,
      Te = ce.ads || 0,
      Pe = ((-ce.yaw * 180) / Math.PI) % 360;
    Pe < 0 && (Pe += 360);
    let Re = Math.round((K / 2 - (Pe - nx) * tx) * 2) / 2;
    Re !== X.tapeX &&
      ((X.tapeX = Re), (s.style.transform = `translate3d(${Re}px,0,0)`));
    let Fe = Math.round(Pe) % 360;
    Fe !== X.head &&
      ((X.head = Fe), (l.textContent = String(Fe).padStart(3, "0")));
    let ze = Te < 0.5;
    if (
      (ze !== X.marksOn && ((X.marksOn = ze), G.classList.toggle("off", !ze)),
      J.length)
    ) {
      (_e.updateMatrixWorld(),
        _e.matrixWorldInverse.copy(_e.matrixWorld).invert());
      let we = K / 2 - 14;
      for (let be of J) {
        let Oe = be.pos.x - ce.pos.x,
          pt = be.pos.z - ce.pos.z,
          ut = Math.round(Math.hypot(Oe, pt));
        if (ut !== be.lastD) {
          be.lastD = ut;
          let Un = ut + " 米";
          be.cDist.textContent = Un;
          if (be.wDist) be.wDist.textContent = Un;
        }
        let nn = (Math.atan2(Oe, -pt) * 180) / Math.PI - Pe;
        nn = ((nn + 540) % 360) - 180;
        let bt = Math.round(Math.max(-we, Math.min(we, nn * tx)));
        if (bt !== be.lastC) {
          be.lastC = bt;
          be.cEl.style.transform = `translate3d(${bt}px,0,0)`;
          be.cEl.classList.toggle("edge", Math.abs(bt) >= we);
        }
        if (!be.wEl) continue;
        oe
          .set(
            be.pos.x,
            be.pos.y + 1.9,
            be.pos.z,
          )
          .project(_e);
        let Os,
          pn,
          Ti = !1;
        if (
          (oe.z > 1 && ((Ti = !0), (oe.x = -oe.x), (oe.y = -oe.y)),
          Ti || Math.abs(oe.x) > 0.9 || Math.abs(oe.y) > 0.82)
        ) {
          Ti = !0;
          let Un = Math.max(Math.abs(oe.x) / 0.9, Math.abs(oe.y) / 0.82, 0.001);
          if (((oe.x /= Un), (oe.y /= Un), oe.z > 1)) {
            let zo = Math.max(Math.abs(oe.x) / 0.9, Math.abs(oe.y) / 0.82);
            zo < 0.999 && ((oe.x /= zo), (oe.y /= zo));
          }
        }
        ((Os = Math.round((oe.x * 0.5 + 0.5) * ie)),
          (pn = Math.round((-oe.y * 0.5 + 0.5) * F)));
        let ho = !Ti && Math.hypot(oe.x, oe.y * 0.6) < 0.16,
          Rs =
            Os +
            "," +
            pn +
            (Ti ? "o" : "") +
            (ut < 3 ? "n" : "") +
            (ho ? "d" : "");
        Rs !== be.lastW &&
          ((be.lastW = Rs),
          (be.wEl.style.transform = `translate3d(${Os}px,${pn}px,0)`),
          be.wEl.classList.toggle("offscreen", Ti),
          be.wEl.classList.toggle("near", ut < 3),
          be.wEl.classList.toggle("dim", ho));
      }
    }
    let We = Te <= 0.6 && ce.alive && ve.state !== "reloading_hidden";
    if (
      (We !== X.crossOn && ((X.crossOn = We), v.classList.toggle("off", !We)),
      We)
    ) {
      let we = typeof ve.spread == "number" ? ve.spread : 0.012,
        be = (_e.fov * Math.PI) / 360,
        Oe =
          (Math.tan(we) / Math.tan(be)) * (F / 2) + 4 + (ce.sprinting ? 10 : 0);
      ((Oe = Math.round(Math.max(4, Math.min(70, Oe)) * 2) / 2),
        Oe !== X.gap &&
          ((X.gap = Oe),
          (g[0].style.transform = `translate3d(-50%,${-Oe}px,0) translateY(-100%)`),
          (g[1].style.transform = `translate3d(-50%,${Oe}px,0)`),
          (g[2].style.transform = `translate3d(${-Oe}px,-50%,0) translateX(-100%)`),
          (g[3].style.transform = `translate3d(${Oe}px,-50%,0)`)));
    }
    let Ne = Math.max(1, Math.min(60, ve.magSize | 0 || 30)),
      dt = Math.max(0, ve.ammo | 0),
      xe = Math.max(0, ve.reserve | 0);
    if (
      (Ne !== X.mag &&
        ((X.mag = Ne),
        (T.innerHTML = "<i></i>".repeat(Ne)),
        (ne = [...T.children]),
        (X.ammo = -1)),
      dt !== X.ammo)
    ) {
      ((X.ammo = dt), (q.textContent = String(dt).padStart(2, "0")));
      for (let we = 0; we < ne.length; we++)
        ne[we].className = we < dt ? "" : "off";
    }
    let slotN = (ve.slot | 0) + 1,
      coil = ve.charge == null || !We ? -1 : Math.round(ve.charge * 50);
    (slotN !== X.slotN && ((X.slotN = slotN), (slotChip.textContent = String(slotN))),
      coil !== X.coil &&
        ((X.coil = coil),
        O.classList.toggle("coil", ve.charge != null),
        charge.classList.toggle("on", coil > 0),
        charge.classList.toggle("full", coil >= 50),
        O.classList.toggle("full", coil >= 50),
        (chargeBar.style.transform = coilBar.style.transform = `scaleX(${Math.max(0, coil) / 50})`)));
    const ammoId = ammoFor(ve.id);
    if (X.ammoId !== ammoId) {
      X.ammoId = ammoId;
      ammoLabel.innerHTML = ammoId ? `${itemIcon(ammoId)}${itemDef(ammoId).name}` : "";
    }
    (xe !== X.reserve &&
      ((X.reserve = xe), (U.textContent = String(xe).padStart(3, "0"))),
      ve.name !== X.name &&
        ((X.name = ve.name), (D.textContent = ve.name || ""), gunPath.setAttribute("d", weaponPath(ve.id))));
    let Ie = dt <= Math.ceil(Ne * 0.27),
      Be =
        ve.state === "reloading"
          ? "换弹中"
          : dt === 0
            ? xe > 0
              ? context.input.touch
                ? "换弹"
                : "R · 换弹"
              : "弹匣已空"
            : Ie
              ? "弹药不足"
              : "";
    (Be !== X.cue &&
      ((X.cue = Be),
      (C.textContent = Be),
      (C.className =
        "h-cue" +
        (Be ? " on" : "") +
        (dt === 0 && ve.state !== "reloading" ? " urgent" : ""))),
      Ie !== X.low && ((X.low = Ie), O.classList.toggle("low", Ie)));
    let Xe = Math.max(0, Math.ceil(ce.health)),
      Me = ce.health < ce.maxHealth - 0.5;
    if (Xe !== X.hp) {
      ((X.hp = Xe), (z.textContent = String(Xe)));
      let we = Math.ceil((Xe / ce.maxHealth) * H.length);
      if (we !== X.hpSeg) {
        X.hpSeg = we;
        for (let be = 0; be < H.length; be++)
          H[be].className = be < we ? "" : "off";
        S.classList.toggle("crit", we <= 3);
      }
    }
    Me !== X.hurt && ((X.hurt = Me), S.classList.toggle("on", Me));
    for (let we of b) {
      if (we.life <= 0) {
        we.op !== 0 && ((we.op = 0), (we.el.style.opacity = "0"));
        continue;
      }
      we.life -= k;
      let be = Math.atan2(we.src.x - ce.pos.x, -(we.src.z - ce.pos.z)) + ce.yaw,
        Oe = Math.round((be * 180) / Math.PI);
      Oe !== we.rot &&
        ((we.rot = Oe),
        (we.el.style.transform = `translate(-50%,-50%) rotate(${Oe}deg)`));
      let pt = Math.round(Math.min(1, Math.max(0, we.life / 0.6)) * 20) / 20;
      pt !== we.op && ((we.op = pt), (we.el.style.opacity = String(pt)));
    }
    if ($ < re.length) {
      ue += k * 46;
      let we = Math.min(re.length, Math.floor(ue));
      we !== $ && (($ = we), (u.textContent = re.slice(0, we)));
    }
    (Y > 0 && ((Y -= k), Y <= 0 && d.classList.remove("on")),
      L > 0 && ((L -= k), L <= 0 && w.classList.remove("on")));
    for (let we = Z.length - 1; we >= 0; we--) {
      let be = Z[we];
      ((be.life -= k),
        be.life <= 0
          ? (be.el.remove(), Z.splice(we, 1))
          : be.life < 0.6 &&
            !be.out &&
            ((be.out = !0), be.el.classList.add("out")));
    }
  }
  function ae(k) {
    if (!ee) {
      if (!me.length) return;
      ((ee = me.shift()),
        (B = 0),
        (P = 0),
        (V = ee.secs),
        (N.textContent = ""),
        j.classList.add("on"),
        context.events.emit("radio:line", {
          text: ee.text,
        }));
    }
    let ce = ee.text;
    if (B < ce.length) {
      P += k * 58;
      let ve = Math.min(ce.length, Math.floor(P));
      ve !== B && ((B = ve), (N.textContent = ce.slice(0, ve)));
    } else
      ((V -= k),
        V <= 0 && ((ee = null), me.length || j.classList.remove("on")));
  }
  return (R(), I);
}

export { createHUD, createElement };
