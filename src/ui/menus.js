// DOM menus, persisted settings and controls panels.
import { PLAYER_DIMENSIONS, QUALITY_PRESETS } from "../core/config.js";

var SETTINGS_KEY = "campus-survival.settings.v1";

var DEFAULT_SETTINGS = {
  quality: "auto",
  sens: 1,
  invertY: !1,
  volume: 0.8,
  fov: PLAYER_DIMENSIONS.fov,
};

var QUALITY_NAMES = ["low", "medium", "high", "ultra"];

function loadSettings() {
  let i = {
    ...DEFAULT_SETTINGS,
  };
  try {
    let e = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    e &&
      typeof e == "object" &&
      ((e.quality === "auto" || QUALITY_NAMES.includes(e.quality)) &&
        (i.quality = e.quality),
      Number.isFinite(e.sens) && (i.sens = Math.min(3, Math.max(0.2, e.sens))),
      (i.invertY = !!e.invertY),
      Number.isFinite(e.volume) &&
        (i.volume = Math.min(1, Math.max(0, e.volume))),
      Number.isFinite(e.fov) && (i.fov = Math.min(95, Math.max(60, e.fov))));
  } catch {}
  return i;
}

function saveSettings(i) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(i));
  } catch {}
}

var KEYBOARD_CONTROLS_HTML = `
  <dl class="keys">
    <div><dt>移动 / 视角</dt><dd><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / 鼠标</dd></div>
    <div><dt>射击 / 瞄准</dt><dd>鼠标左键 / 右键</dd></div>
    <div><dt>换弹</dt><dd><kbd>R</kbd></dd></div>
    <div><dt>切换武器</dt><dd><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 或鼠标滚轮（M77 / LONGSHOT / BULLY）</dd></div>
    <div><dt>左右探头</dt><dd>按住 <kbd>Q</kbd> / <kbd>E</kbd></dd></div>
    <div><dt>领取补给</dt><dd>靠近补给箱，按 <kbd>F</kbd></dd></div>
    <div><dt>攀爬直梯</dt><dd>靠近梯脚或顶端按 <kbd>F</kbd>，<kbd>W</kbd> / <kbd>S</kbd> 上下，<kbd>Space</kbd> 松手</dd></div>
    <div><dt>高跳</dt><dd><kbd>Space</kbd> · 落地不受伤</dd></div>
    <div><dt>冲刺 / 蹲伏</dt><dd><kbd>Shift</kbd> / <kbd>C</kbd> 或 <kbd>Ctrl</kbd></dd></div>
    <div><dt>暂停 / 释放鼠标</dt><dd><kbd>Esc</kbd> 或 <kbd>P</kbd></dd></div>
  </dl>`;

var TOUCH_CONTROLS_HTML = "";

function createMenus(context, e) {
  let t = document.getElementById("ui"),
    n = loadSettings(),
    s = document.createElement("div");
  ((s.className = "menu"),
    (s.dataset.screen = "none"),
    (s.innerHTML = `
    <div class="m-veil"></div>
    <div class="m-bars"><i></i><i></i></div>
    <section class="m-screen m-title" data-s="title" aria-label="封锁区">
      <div class="m-title-main">
        <div class="m-eyebrow"><span class="m-tag">M</span><span>MARATHON // 封锁区 · 雨夜</span><span class="m-dim">无尽生存</span></div>
        <h1 class="m-word">封锁区</h1>
        <div class="m-sub">LOCKDOWN PROTOCOL · TERMINAL 07</div>
        <p class="m-premise">守住封锁区，在高台与地面之间周旋。清除每波敌人，利用间歇补充弹药。M77 突击步枪、LONGSHOT 狙击枪、BULLY 冲锋枪已就位。</p>
        <div class="m-actions">
          <button class="btn primary" data-act="deploy">开始生存</button>
          <button class="btn" data-act="stash">整备</button>
          <button class="btn" data-act="settings">设置</button>
          <button class="btn" data-act="controls">操作说明</button>
        </div>
        <p class="m-note">桌面键鼠 · 1/2 或滚轮切枪 · 高跳 · 无坠落伤害 · 脱战自动回血</p>
      </div>
      <aside class="m-legend" aria-label="操作速览">
        <div><span><kbd>WASD</kbd> 移动</span><span><kbd>鼠标</kbd> 视角</span><span><kbd>左键</kbd> 射击</span><span><kbd>右键</kbd> 瞄准</span><span><kbd>R</kbd> 换弹</span><span><kbd>1-2</kbd> 切枪</span><span><kbd>Q / E</kbd> 探头</span></div>
        <div><span><kbd>F</kbd> 补给 / 挂梯</span><span><kbd>Space</kbd> 高跳</span><span><kbd>Shift</kbd> 冲刺</span><span><kbd>C</kbd> 蹲伏</span><span><kbd>Esc</kbd> 暂停</span></div>
      </aside>
    </section>
    <section class="m-screen m-card" data-s="paused" aria-label="已暂停">
      <div class="m-k">MARATHON // 封锁区</div><h2 class="m-h">已暂停</h2>
      <p class="m-line" data-f="lookmode"></p>
      <div class="m-actions col">
        <button class="btn primary" data-act="resume">继续生存</button>
        <button class="btn" data-act="settings">设置</button>
        <button class="btn" data-act="controls">操作说明</button>
        <button class="btn" data-act="restart">重新开始</button>
      </div>
    </section>
    <section class="m-screen m-card m-dead" data-s="dead" aria-label="本次生存结束">
      <div class="m-k">MARATHON // 封锁区 · 战斗记录</div><h2 class="m-h">防线失守</h2>
      <dl class="m-stats">
        <div><dt>生存时间</dt><dd data-f="dead-time">00:00</dd></div>
        <div><dt>到达波次</dt><dd data-f="dead-wave">1</dd></div>
        <div><dt>清除波次</dt><dd data-f="dead-cleared">0</dd></div>
        <div><dt>击毁敌人</dt><dd data-f="dead-kills">0</dd></div>
        <div><dt>命中率</dt><dd data-f="dead-accuracy">—</dd></div>
      </dl>
      <div class="m-actions col"><button class="btn primary" data-act="retry">再次挑战</button></div>
    </section>
    <section class="m-screen m-card m-extracted" data-s="extracted" aria-label="成功撤离">
      <div class="m-k">MARATHON // 封锁区 · 撤离结算</div><h2 class="m-h">成功撤离</h2>
      <dl class="m-stats">
        <div><dt>行动时间</dt><dd data-f="ext-time">00:00</dd></div>
        <div><dt>击毁敌人</dt><dd data-f="ext-kills">0</dd></div>
        <div><dt>贵重品变现</dt><dd data-f="ext-credits">₡ 0</dd></div>
        <div><dt>命中率</dt><dd data-f="ext-accuracy">—</dd></div>
      </dl>
      <div class="m-ext-items" data-f="ext-items"></div>
      <div class="m-actions col">
        <button class="btn primary" data-act="retry">再次出击</button>
        <button class="btn" data-act="stash">整备</button>
      </div>
    </section>
    <div class="panel" role="dialog" aria-modal="true" aria-label="设置与操作" tabindex="-1" hidden>
      <header class="panel-h"><div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="settings" aria-selected="true">设置</button>
        <button class="tab" role="tab" data-tab="controls" aria-selected="false">操作</button>
      </div><button class="btn small" data-act="close-panel">关闭</button></header>
      <div class="panel-b" data-pane="settings">
        <div class="row"><label id="l-q">画质</label><div class="seg" role="group" aria-labelledby="l-q">${QUALITY_NAMES.map((U, i) => `<button data-q="${U}" aria-pressed="false">${["低", "中", "高", "极高"][i]}</button>`).join("")}</div></div>
        <div class="row"><label for="s-sens">鼠标灵敏度</label><div class="slider"><input id="s-sens" type="range" min="0.2" max="3" step="0.05"><output data-o="sens"></output></div></div>
        <div class="row"><label id="l-inv">反转 Y 轴</label><button class="toggle" data-act="invert" aria-labelledby="l-inv" aria-pressed="false"><i></i><span>关闭</span></button></div>
        <div class="row"><label for="s-vol">主音量</label><div class="slider"><input id="s-vol" type="range" min="0" max="100" step="1"><output data-o="vol"></output></div></div>
        <div class="row"><label for="s-fov">视野范围</label><div class="slider"><input id="s-fov" type="range" min="60" max="95" step="1"><output data-o="fov"></output></div></div>
        <div class="row" data-row="fs"><label id="l-fs">显示</label><button class="btn small" data-act="fullscreen" aria-labelledby="l-fs fs-t"><span id="fs-t">进入全屏</span></button></div>
        <p class="panel-note" data-f="qnote"></p>
      </div>
      <div class="panel-b" data-pane="controls" hidden><h3>桌面键鼠</h3>${KEYBOARD_CONTROLS_HTML}
        <p class="panel-note">罗盘上的红色光斑提示附近敌人大致方向，两侧箭头提醒侧后方来敌；小三角提示较高或较低的位置。</p>
        <p class="panel-note">每波清场后有 12 秒补给时间。备弹最多 210 发；医疗箱恢复 50 生命。每个补给箱领取后独立冷却 35 秒。受伤后寻找掩体，脱战 4 秒自动恢复生命。</p>
      </div>
    </div>
    <div class="loc-card" aria-hidden="true"><i></i><b>封锁区</b><span>清场、补给、坚持到下一波</span></div>
  `),
    t.appendChild(s));
  let o = (U) => s.querySelector(U),
    r = (U) => [...s.querySelectorAll(U)],
    a = o(".panel"),
    l = o(".loc-card"),
    c = (U) => s.querySelector(`[data-f="${U}"]`),
    u = o("#s-sens"),
    h = o("#s-vol"),
    f = o("#s-fov"),
    p = "none",
    d = null;
  function v(U) {
    if (
      ((!U || U === "sens") && (context.input.sensitivity = n.sens),
      (!U || U === "invertY") && (context.input.invertY = n.invertY),
      !U || U === "volume")
    )
      try {
        context.audio &&
          context.audio.setVolume &&
          context.audio.setVolume(n.volume);
      } catch (T) {
        console.error(T);
      }
    if (
      ((!U || U === "fov") &&
        context.player &&
        context.player.setFov &&
        context.player.setFov(n.fov),
      U === "quality" ||
        (!U &&
          n.quality !== "auto" &&
          !context.params.shot &&
          !context.params.q &&
          n.quality !== (context.quality && context.quality.name)))
    ) {
      let T = QUALITY_PRESETS[n.quality];
      if (T)
        try {
          context.render && context.render.setQuality
            ? context.render.setQuality({
                ...T,
              })
            : (context.quality = {
                ...T,
              });
        } catch (D) {
          console.error("[game] setQuality failed", D);
        }
    }
  }
  function g() {
    let U =
      n.quality === "auto"
        ? context.quality && context.quality.name
        : n.quality;
    for (let D of r(".seg button"))
      D.setAttribute("aria-pressed", String(D.dataset.q === U));
    ((u.value = n.sens),
      (h.value = Math.round(n.volume * 100)),
      (f.value = n.fov),
      (o('[data-o="sens"]').textContent = n.sens.toFixed(2) + "\xD7"),
      (o('[data-o="vol"]').textContent = Math.round(n.volume * 100) + "%"),
      (o('[data-o="fov"]').textContent = Math.round(n.fov) + "\xB0"));
    let T = o('[data-act="invert"]');
    (T.setAttribute("aria-pressed", String(n.invertY)),
      (T.querySelector("span").textContent = n.invertY ? "开启" : "关闭"),
      (c("qnote").textContent =
        n.quality === "auto"
          ? "已自动选择适合当前设备的画质。帧率不足时可降低画质。"
          : "画质立即生效，阴影和反射需要片刻更新。"));
  }
  (u.addEventListener("input", () => {
    ((n.sens = +u.value), v("sens"), g(), saveSettings(n));
  }),
    h.addEventListener("input", () => {
      ((n.volume = +h.value / 100), v("volume"), g(), saveSettings(n));
    }),
    f.addEventListener("input", () => {
      ((n.fov = +f.value), v("fov"), g(), saveSettings(n));
    }));
  let x = o('[data-row="fs"]'),
    y = o("#fs-t"),
    b = () =>
      document.fullscreenElement || document.webkitFullscreenElement || null,
    m = document.getElementById("app") || document.documentElement;
  (m &&
    (m.requestFullscreen || m.webkitRequestFullscreen) &&
    document.fullscreenEnabled !== !1 &&
    document.webkitFullscreenEnabled !== !1) ||
    (x.hidden = !0);
  function _() {
    y.textContent = "当前浏览器无法全屏";
  }
  function M() {
    try {
      if (b()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(
          document,
        );
        return;
      }
      let U = (m.requestFullscreen || m.webkitRequestFullscreen).call(m);
      U && U.catch && U.catch(_);
    } catch {
      _();
    }
  }
  let E = () => {
    y.textContent = b() ? "退出全屏" : "进入全屏";
  };
  (document.addEventListener("fullscreenchange", E),
    document.addEventListener("webkitfullscreenchange", E));
  function w(U) {
    ((d = document.activeElement),
      (a.hidden = !1),
      s.classList.add("panel-open"),
      z(U || "settings"));
    try {
      a.focus({
        preventScroll: !0,
      });
    } catch {}
  }
  function S() {
    return a.hidden
      ? !1
      : ((a.hidden = !0),
        s.classList.remove("panel-open"),
        d && d.focus && s.contains(d) ? d.focus() : H(),
        !0);
  }
  function z(U) {
    for (let T of r(".tab"))
      T.setAttribute("aria-selected", String(T.dataset.tab === U));
    for (let T of r(".panel-b")) T.hidden = T.dataset.pane !== U;
  }
  function H() {
    let U = s.querySelector(`.m-screen[data-s="${p}"] .btn.primary`);
    if (U)
      try {
        U.focus({
          preventScroll: !0,
        });
      } catch {}
  }
  (s.addEventListener("click", (U) => {
    let T = U.target.closest("button");
    if (!T || !s.contains(T)) return;
    if ((context.events.emit("ui:click", {}), T.dataset.q)) {
      ((n.quality = T.dataset.q), v("quality"), g(), saveSettings(n));
      return;
    }
    if (T.dataset.tab) {
      z(T.dataset.tab);
      return;
    }
    let D = T.dataset.act;
    D === "settings"
      ? w("settings")
      : D === "controls"
        ? w("controls")
        : D === "close-panel"
          ? S()
          : D === "invert"
            ? ((n.invertY = !n.invertY), v("invertY"), g(), saveSettings(n))
            : D === "fullscreen"
              ? M()
              : D && e[D] && e[D](U);
  }),
    s.addEventListener("mouseover", (U) => {
      let T = U.target.closest("button");
      T &&
        U.relatedTarget &&
        !T.contains(U.relatedTarget) &&
        context.events.emit("ui:hover", {});
    }),
    s.addEventListener("keydown", (U) => {
      if (
        (U.code === "Escape" &&
          !a.hidden &&
          (S(), U.stopPropagation(), U.preventDefault()),
        U.code === "Tab" && !a.hidden)
      ) {
        let T = [...a.querySelectorAll("button, input")].filter(
          (G) => G.offsetParent !== null,
        );
        if (!T.length) return;
        let D = T[0],
          C = T[T.length - 1];
        U.shiftKey && document.activeElement === D
          ? (C.focus(), U.preventDefault())
          : !U.shiftKey &&
            document.activeElement === C &&
            (D.focus(), U.preventDefault());
      }
    }));
  let O = (U) => (
      (U = Math.max(0, Math.floor(U))),
      String(Math.floor(U / 60)).padStart(2, "0") +
        ":" +
        String(U % 60).padStart(2, "0")
    ),
    q = {
      root: s,
      settings: n,
      fmtTime: O,
      get screen() {
        return p;
      },
      get panelOpen() {
        return !a.hidden;
      },
      closePanel: S,
      show(U) {
        U !== p &&
          ((p = U),
          (s.dataset.screen = U),
          S(),
          s.classList.toggle("open", U !== "none"),
          U !== "none"
            ? (g(), setTimeout(H, 30))
            : document.activeElement &&
              s.contains(document.activeElement) &&
              document.activeElement.blur());
      },
      locationCard(U) {
        l.classList.toggle("on", !!U);
      },
      setLookMode(U) {
        c("lookmode").textContent = U || "";
      },
      setDead({
        time = 0,
        wave = 0,
        completedWaves = 0,
        kills = 0,
        accuracy = null,
      }) {
        c("dead-time").textContent = O(time);
        c("dead-wave").textContent = String(Math.max(1, wave));
        c("dead-cleared").textContent = String(completedWaves);
        c("dead-kills").textContent = String(kills);
        c("dead-accuracy").textContent =
          accuracy == null ? "—" : `${Math.round(accuracy * 100)}%`;
      },
      setDebrief() {},
      setExtracted({ time = 0, kills = 0, credits = 0, items = [], accuracy = null }) {
        c("ext-time").textContent = O(time);
        c("ext-kills").textContent = String(kills);
        c("ext-credits").textContent = "₡ " + credits.toLocaleString();
        c("ext-accuracy").textContent =
          accuracy == null ? "—" : `${Math.round(accuracy * 100)}%`;
        c("ext-items").innerHTML = items.length
          ? items.map((entry) => `<span class="m-ext-item">${entry.name || entry.id} ×${entry.qty}</span>`).join("")
          : "<span class='m-ext-item'>未带出物品</span>";
      },
      applySettings: v,
    };
  return (g(), q);
}

export {
  createMenus,
  loadSettings,
  saveSettings,
  SETTINGS_KEY,
  DEFAULT_SETTINGS,
  QUALITY_NAMES,
  KEYBOARD_CONTROLS_HTML,
  TOUCH_CONTROLS_HTML,
};
