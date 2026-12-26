// DOM menus, persisted settings and controls panels.
import { PLAYER_DIMENSIONS, QUALITY_PRESETS } from "../core/config.js";
import { decode, shutter } from "./shutter.js";
import { createAsciiMap } from "./ascii-map.js";
import { ROOM } from "../net/room.js";
import { uiCues, wireHover } from "./ui-cues.js";

// Slab faces of a deployment when the caller names none.
const DEPLOY_FACES = [
  { color: "var(--ax-paper)", big: "GO", text: "DEPLOYING // 部署中" },
  { kind: "grid", text: "INSERTION · SECTOR FOLD" },
  { kind: "dither", color: "var(--ax-paper)" },
  { color: "var(--ax-ink)", ink: "var(--ax-paper)", text: "3V3 // 封锁区" },
];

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
    <div><dt>切换武器</dt><dd><kbd>1</kbd><kbd>2</kbd> 或鼠标滚轮</dd></div>
    <div><dt>左右探头</dt><dd>按住 <kbd>Q</kbd> / <kbd>E</kbd></dd></div>
    <div><dt>搜刮 / 拾取</dt><dd>靠近容器或掉落物，按 <kbd>F</kbd></dd></div>
    <div><dt>插钥 / 捡密钥和赏金 / 救人</dt><dd>靠近后按住 <kbd>F</kbd></dd></div>
    <div><dt>投掷物</dt><dd><kbd>G</kbd> 投出，<kbd>Z</kbd> 切换闪光弹 / 破片手雷</dd></div>
    <div><dt>地图</dt><dd><kbd>M</kbd></dd></div>
    <div><dt>背包</dt><dd><kbd>TAB</kbd></dd></div>
    <div><dt>技能 / 绷带 / 修甲</dt><dd><kbd>X</kbd> / <kbd>4</kbd> / <kbd>6</kbd></dd></div>
    <div><dt>攀爬直梯</dt><dd>靠近梯脚或顶端按 <kbd>F</kbd>，<kbd>W</kbd> / <kbd>S</kbd> 上下，<kbd>Space</kbd> 松手</dd></div>
    <div><dt>跳跃 / 二段跳</dt><dd><kbd>Space</kbd>，空中再按一次（冷却 10 秒）· 落地不受伤</dd></div>
    <div><dt>冲刺 / 蹲伏</dt><dd><kbd>Shift</kbd> / <kbd>C</kbd> 或 <kbd>Ctrl</kbd></dd></div>
    <div><dt>暂停 / 释放鼠标</dt><dd><kbd>Esc</kbd> 或 <kbd>P</kbd></dd></div>
  </dl>`;

var CONTROLS_NOTES_HTML = `        <p class="panel-note">罗盘上的红色光斑提示附近敌人大致方向，两侧箭头提醒侧后方来敌；小三角提示较高或较低的位置。</p>
        <p class="panel-note">按 M 打开战区地图：红色三角是精英据点（旁边写着那里掉的特性），黄色方框是八道地堡闸门（东1–东4 在东侧地堡入口下一层楼梯的 -1 层平台，西1–西4 在西缘下沉台地的崖壁门口），一把密钥全开，红叉是地下的 Boss，绿色方框是本队的撤离点（在地面，离所有地堡出口都远），闪烁的菱形是赏金最近一次暴露的位置。靠近地上的密钥、芯片、赏金、闸门终端或倒地的队友时按住 F。带着赏金从任意一个地堡出口回到地面，走进本队撤离点会自动开始撤离，站满时间即获胜。</p>
`;

// The settings form, for as many places as show it (the entrance's panel, the lobby's popover):
// one state, every copy in step (createMenus: `forms`). `k` keeps the ids of the copies apart.
const settingsHTML = (k) => `        <div class="row"><label id="${k}l-q">画质</label><div class="seg" role="group" aria-labelledby="${k}l-q">${QUALITY_NAMES.map((U, i) => `<button data-q="${U}" aria-pressed="false">${["低", "中", "高", "极高"][i]}</button>`).join("")}</div></div>
        <div class="row"><label for="${k}s-sens">鼠标灵敏度</label><div class="slider"><input id="${k}s-sens" type="range" min="0.2" max="3" step="0.05"><output data-o="sens"></output></div></div>
        <div class="row"><label id="${k}l-inv">反转 Y 轴</label><button class="toggle" data-act="invert" aria-labelledby="${k}l-inv" aria-pressed="false"><i></i><span>关闭</span></button></div>
        <div class="row"><label for="${k}s-vol">主音量</label><div class="slider"><input id="${k}s-vol" type="range" min="0" max="100" step="1"><output data-o="vol"></output></div></div>
        <div class="row"><label for="${k}s-fov">视野范围</label><div class="slider"><input id="${k}s-fov" type="range" min="60" max="95" step="1"><output data-o="fov"></output></div></div>
        <div class="row" data-row="fs"><label id="${k}l-fs">显示</label><button class="btn small" data-act="fullscreen" aria-labelledby="${k}l-fs ${k}fs-t"><span id="${k}fs-t">进入全屏</span></button></div>
        <p class="panel-note" data-f="qnote"></p>
`;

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
    <section class="m-screen m-title mx-title" data-s="title" data-auth="out" aria-label="封锁区">
      <i class="mx-reg tl"></i><i class="mx-reg tr"></i><i class="mx-reg bl"></i><i class="mx-reg br"></i>
      <header class="mx-top"><span><b>LOCKDOWN</b> PROTOCOL</span><span>OPERATOR TERMINAL</span><span class="mx-live"><i></i>本地房间 · 最多 6 名真人</span></header>
      <div class="mx-title-main">
        <button class="mx-notice" type="button" role="alert" data-f="login-notice" title="点击关闭" hidden></button>
        <p class="mx-eyebrow">猎 · 夺 · 带着赏金撤出去 <em>//</em> BOUNTY EXTRACTION</p>
        <h1 class="mx-word" aria-label="封锁区"><span>封</span><span>锁</span><span>区</span></h1>
        <p class="mx-latin" aria-hidden="true">L O C K D O W N</p>
        <p class="mx-premise">两支三人队进入封锁区。从精英手里夺下闸门密钥，打开地下入口，击杀 Boss 拿到赏金；先带着赏金撤出的阵营获胜。</p>
        <form class="mx-login" data-login data-role="player" novalidate aria-label="进入封锁区">
          <div class="ax-doors" role="radiogroup" aria-label="选择入口">
            <button class="ax-door" type="button" role="radio" aria-checked="true" data-door="player"><i>01</i><b>玩家入口</b><span>PLAYER</span><small>选干员和装备，加入阵营，准备后出击</small></button>
            <button class="ax-door" type="button" role="radio" aria-checked="false" tabindex="-1" data-door="admin"><i>02</i><b>管理员入口</b><span>ADMIN</span><small>凭口令建房，另可设置时长、调度阵营、移出玩家</small></button>
          </div>
          <label class="mx-login-label" for="mx-callsign"><span data-f="login-label">代号 // CALLSIGN</span><small data-f="login-hint">输入代号即可进入，不需要密码 · 最多 ${ROOM.nameMax} 个字</small></label>
          <div class="mx-login-row">
            <input id="mx-callsign" name="callsign" type="text" maxlength="${ROOM.nameMax}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例如：夜枭" aria-describedby="mx-login-error mx-login-note">
            <input id="mx-hostkey" name="hostkey" type="password" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="建房口令" aria-label="建房口令" aria-describedby="mx-login-error" hidden>
            <button class="mx-btn mx-primary" type="submit"><b data-f="login-go">进入大厅</b><span>ENTER →</span></button>
          </div>
          <p class="mx-login-error" id="mx-login-error" role="alert" data-f="login-error"></p>
          <p class="mx-login-note" id="mx-login-note">不存档：代号、干员、装备包和战绩只在本次打开页面时有效，关闭或刷新页面即全部清除。房间最多 6 名真人，空位由 AI 补齐。</p>
          <button class="mx-login-link" type="button" data-act="settings">设置</button>
        </form>
        <nav class="mx-nav" aria-label="主菜单">
          <button class="mx-nav-item mx-primary" data-act="deploy"><i>01</i><b>进入大厅</b><span>LOBBY</span></button>
          <button class="mx-nav-item" data-act="settings"><i>02</i><b>设置</b><span>SETTINGS</span></button>
          <button class="mx-nav-item" data-act="controls"><i>03</i><b>操作</b><span>CONTROLS</span></button>
          <button class="mx-nav-item" data-act="logout"><i>04</i><b>退出登录</b><span>LOG OUT</span></button>
        </nav>
      </div>
      <aside class="mx-profile" aria-label="玩家">
        <div class="mx-profile-runner"><span data-f="p-name">玩家</span><b data-f="p-runner">守望者</b><em data-f="p-kit">突袭包</em></div>
        <dl>
          <div><dt>小队</dt><dd class="cjk" data-f="p-mate">—</dd></div>
          <div><dt>场次</dt><dd data-f="p-raids">0</dd></div>
          <div><dt>获胜</dt><dd data-f="p-ext">0</dd></div>
          <div><dt>击杀</dt><dd data-f="p-kills">0</dd></div>
        </dl>
      </aside>
      <footer class="mx-foot"><span><kbd>WASD</kbd> 移动</span><span><kbd>左键</kbd> 射击</span><span><kbd>右键</kbd> 瞄准</span><span><kbd>F</kbd> 搜刮 / 插钥 / 救人</span><span><kbd>G</kbd> 投掷</span><span><kbd>M</kbd> 地图</span><span><kbd>ESC</kbd> 暂停</span><span class="mx-plate" aria-hidden="true"></span><span class="mx-barcode" aria-hidden="true"></span></footer>
    </section>
    <section class="m-screen mx-pause" data-s="paused" aria-label="已暂停">
      <div class="mx-pause-card">
        <span class="mx-k">MATCH ON HOLD // 对局暂停</span>
        <h2 class="mx-h">已暂停</h2>
        <dl class="mx-stats mx-stats-row">
          <div><dt>对局时间</dt><dd data-f="pause-time">00:00</dd></div>
          <div><dt>剩余时间</dt><dd data-f="pause-left">—</dd></div>
          <div><dt>存活队伍</dt><dd data-f="pause-teams">—</dd></div>
        </dl>
        <p class="mx-line" data-f="pause-bounty"></p>
        <p class="mx-line" data-f="lookmode"></p>
        <div class="mx-actions col">
          <button class="mx-btn mx-primary" data-act="resume"><b>继续行动</b><span>RESUME</span></button>
          <button class="mx-btn" data-act="settings"><b>设置</b><span>SETTINGS</span></button>
          <button class="mx-btn" data-act="controls"><b>操作说明</b><span>CONTROLS</span></button>
          <button class="mx-btn mx-danger" data-act="abandon"><b>放弃对局</b><span>记为一场失败</span></button>
        </div>
      </div>
    </section>
    <section class="m-screen mx-debrief mx-dead" data-s="dead" aria-label="失败">
      <div class="mx-sting" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b data-f="dead-sting">任务失败</b><span data-f="dead-code">SIGNAL LOST // BOUNTY GONE</span></div>
      <div class="mx-debrief-body">
        <i class="mx-reg tl"></i><i class="mx-reg tr"></i><i class="mx-reg bl"></i><i class="mx-reg br"></i>
        <header class="mx-debrief-head"><span class="mx-k" data-f="dead-kicker">DEBRIEF // 对局报告 · 失败</span>
          <h2 class="mx-hero cjk"><b data-f="dead-title">小队全灭</b></h2>
          <p class="mx-line" data-f="dead-line"></p></header>
        <dl class="mx-stats">
          <div><dt>对局时间</dt><dd data-f="dead-time">00:00</dd></div>
          <div><dt>击杀</dt><dd data-f="dead-kills">0</dd></div>
          <div><dt>命中率</dt><dd data-f="dead-accuracy">—</dd></div>
          <div><dt data-f="dead-held-k">经手赏金</dt><dd data-f="dead-held">0</dd></div>
        </dl>
        <div class="mx-haul" data-f="dead-log"></div>
        <div class="mx-actions">
          <button class="mx-btn mx-watch" data-act="spectate" data-f="dead-spectate" hidden><b>自由视角观战</b><span>FREE CAM · 对局仍在进行</span></button>
          <button class="mx-btn mx-primary" data-act="retry"><b>返回房间</b><span>ROOM →</span></button>
          <button class="mx-btn" data-act="title"><b>主菜单</b><span>TERMINAL</span></button>
        </div>
      </div>
    </section>
    <section class="m-screen mx-debrief mx-won" data-s="won" aria-label="获胜">
      <div class="mx-sting" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b data-f="won-sting">赏金已撤出</b><span data-f="won-code">BOUNTY EXTRACTED // CONTRACT CLOSED</span></div>
      <div class="mx-debrief-body">
        <i class="mx-reg tl"></i><i class="mx-reg tr"></i><i class="mx-reg bl"></i><i class="mx-reg br"></i>
        <header class="mx-debrief-head"><span class="mx-k">DEBRIEF // 对局报告 · 获胜</span>
          <h2 class="mx-hero cjk"><b data-f="won-title">赏金撤出</b></h2>
          <p class="mx-line" data-f="won-line"></p></header>
        <dl class="mx-stats">
          <div><dt>对局时间</dt><dd data-f="won-time">00:00</dd></div>
          <div><dt>击杀</dt><dd data-f="won-kills">0</dd></div>
          <div><dt>命中率</dt><dd data-f="won-accuracy">—</dd></div>
          <div><dt data-f="won-held-k">撤出赏金</dt><dd data-f="won-held">0</dd></div>
        </dl>
        <div class="mx-haul" data-f="won-log"></div>
        <div class="mx-actions">
          <button class="mx-btn mx-primary" data-act="retry"><b>返回房间</b><span>ROOM →</span></button>
          <button class="mx-btn" data-act="title"><b>主菜单</b><span>TERMINAL</span></button>
        </div>
      </div>
    </section>
    <div class="panel" role="dialog" aria-modal="true" aria-label="设置与操作" tabindex="-1" hidden>
      <header class="panel-h"><div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="settings" aria-selected="true">设置</button>
        <button class="tab" role="tab" data-tab="controls" aria-selected="false">操作</button>
      </div><button class="btn small" data-act="close-panel">关闭</button></header>
      <div class="panel-b" data-pane="settings">
${settingsHTML("")}      </div>
      <div class="panel-b" data-pane="controls" hidden><h3>桌面键鼠</h3>${KEYBOARD_CONTROLS_HTML}
${CONTROLS_NOTES_HTML}      </div>
    </div>
    <div class="loc-card" aria-hidden="true"><i></i><b>封锁区</b><span>夺钥 · 开闸 · 带出赏金 // 按 M 查看目标</span></div>
  `),
    t.appendChild(s));
  // The pictures behind the entrance, as ASCII (src/ui/ascii-map.js): under the scrim, and only
  // there while the title is the screen. The garrison's Boss squad is the one the entrance
  // resolves; the others print over it in turn, and the footer names the one that is up.
  const plateBase = `${import.meta.env?.BASE_URL || "./"}ui/`;
  // (a still and a seven second film of each, twelve frames a second, cut out on black)
  const PLATES = [
    { src: `${plateBase}plate-squad.jpg`, clip: `${plateBase}plate-squad.webm`, label: "守军编制", gamma: 0.5, white: 0.3, zoom: 1.12, anchor: [0.2, 0.5] },
    { src: `${plateBase}plate-tower.jpg`, clip: `${plateBase}plate-tower.webm`, label: "中继塔", gamma: 0.7, white: 0.06, fill: 0.75 },
    // (the hall is white and evenly lit: it is drawn by its outlines, over a thin fill)
    { src: `${plateBase}plate-hall.jpg`, clip: `${plateBase}plate-hall.webm`, label: "地下掩体", gamma: 0.85, white: 0.012, edge: 0.1, fill: 0.32 },
  ];

  const plateTag = s.querySelector(".mx-plate");
  const plateText = (index) => `PLATE ${String(index + 1).padStart(2, "0")}/${String(PLATES.length).padStart(2, "0")} // ${PLATES[index].label}`;
  plateTag.textContent = plateText(0);
  const sector = createAsciiMap({ plates: PLATES, onPlate: (index) => decode(plateTag, plateText(index), 420) });
  s.prepend(sector.canvas);
  let o = (U) => s.querySelector(U),
    r = (U) => [...s.querySelectorAll(U)],
    a = o(".panel"),
    l = o(".loc-card"),
    c = (U) => s.querySelector(`[data-f="${U}"]`),
    forms = [], // every copy of the settings form
    cues = uiCues(context),
    p = "none",
    d = null,
    fxRun = null,
    wait = (ms) => new Promise((done) => setTimeout(done, ms)),
    calm = () => typeof matchMedia == "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The print-slab shutter covers the screen, `work` runs while it is covered, then the slabs
  // fall away. `faces` dresses the slabs (src/ui/shutter.js); a deployment passes its squad's.
  function transition(work, faces) {
    if (fxRun) return fxRun;
    let quick = calm();
    fxRun = (async () => {
      let cover = shutter(t, { cols: 4, faces: faces || DEPLOY_FACES, hold: quick ? 0 : 140 });
      await cover.covered;
      try {
        await (work && work());
      } catch (error) {
        console.error("[menus] transition work failed", error);
      }
      // a few frames of the level behind the slabs before they lift
      await wait(quick ? 60 : 380);
      await cover.open();
      fxRun = null;
    })();
    return fxRun;
  }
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
    for (let form of forms) {
      let F = (q) => form.root.querySelector(q);
      for (let D of form.root.querySelectorAll(".seg button"))
        D.setAttribute("aria-pressed", String(D.dataset.q === U));
      form.sens.value = n.sens;
      form.vol.value = Math.round(n.volume * 100);
      form.fov.value = n.fov;
      F('[data-o="sens"]').textContent = n.sens.toFixed(2) + "\xD7";
      F('[data-o="vol"]').textContent = Math.round(n.volume * 100) + "%";
      F('[data-o="fov"]').textContent = Math.round(n.fov) + "\xB0";
      let T = F('[data-act="invert"]');
      T.setAttribute("aria-pressed", String(n.invertY));
      T.querySelector("span").textContent = n.invertY ? "开启" : "关闭";
      F('[data-f="qnote"]').textContent =
        n.quality === "auto"
          ? "已自动选择适合当前设备的画质。帧率不足时可降低画质。"
          : "画质立即生效，阴影和反射需要片刻更新。";
    }
  }
  function bindForm(root) {
    let form = {
      root,
      sens: root.querySelector('input[id$="s-sens"]'),
      vol: root.querySelector('input[id$="s-vol"]'),
      fov: root.querySelector('input[id$="s-fov"]'),
      full: root.querySelector('[data-act="fullscreen"] span'),
    };
    form.sens.addEventListener("input", () => {
      ((n.sens = +form.sens.value), v("sens"), g(), saveSettings(n));
    });
    form.vol.addEventListener("input", () => {
      ((n.volume = +form.vol.value / 100), v("volume"), g(), saveSettings(n));
    });
    form.fov.addEventListener("input", () => {
      ((n.fov = +form.fov.value), v("fov"), g(), saveSettings(n));
    });
    root.querySelector('[data-row="fs"]').hidden = !canFullscreen;
    forms.push(form);
  }
  // A button of a settings form was pressed. True when it was one.
  function formClick(T) {
    if (T.dataset.q) ((n.quality = T.dataset.q), v("quality"));
    else if (T.dataset.act === "invert") ((n.invertY = !n.invertY), v("invertY"));
    else if (T.dataset.act === "fullscreen") return (M(), !0);
    else return !1;
    g();
    saveSettings(n);
    return !0;
  }
  let b = () =>
      document.fullscreenElement || document.webkitFullscreenElement || null,
    m = document.getElementById("app") || document.documentElement;
  let canFullscreen = Boolean(
    m &&
      (m.requestFullscreen || m.webkitRequestFullscreen) &&
      document.fullscreenEnabled !== !1 &&
      document.webkitFullscreenEnabled !== !1,
  );
  let fullText = (text) => forms.forEach((form) => (form.full.textContent = text));
  function _() {
    fullText("当前浏览器无法全屏");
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
    fullText(b() ? "退出全屏" : "进入全屏");
  };
  bindForm(o('[data-pane="settings"]'));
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
  let title = o('.m-title'),
    login = o("[data-login]"),
    callsign = o("#mx-callsign"),
    hostkey = o("#mx-hostkey");
  // Opening a room takes a passphrase. What the entrance says about it depends on the deployment
  // (src/net/host-key.js): a key set, none on a local run, none on a deployed one.
  const HOST_HINTS = {
    key: "建房需要口令，向部署的人索取",
    relay: "建房口令由中继校验，向部署的人索取；朋友从玩家入口进同一个房间",
    open: "本地测试：随便输入一个口令就能建房",
    closed: "这个部署还没有配置建房口令，暂时不能建房",
    broken: "这个部署的建房口令配置无效，暂时不能建房",
  };
  login.addEventListener("submit", async (U) => {
    U.preventDefault();
    if (!e.login) return;
    let T = login.querySelector('button[type="submit"]');
    T.disabled = !0;
    let asHost = login.dataset.role === "admin";
    let D = await e.login(callsign.value, login.dataset.role, asHost ? hostkey.value : "");
    T.disabled = !1;
    c("login-error").textContent = D && !D.ok ? D.error || "" : "";
    // what was wrong gets the cursor: the passphrase when that is what was refused
    if (D && !D.ok) (asHost && D.field === "passphrase" ? hostkey : callsign).select();
    else hostkey.value = "";
  });
  for (let field of [callsign, hostkey])
    field.addEventListener("input", () => {
      c("login-error").textContent = "";
    });
  c("login-notice").addEventListener("click", (event) => {
    event.currentTarget.hidden = !0;
  });
  // Two entrances, one form: the door picked says which role the name asks for.
  let doors = [...login.querySelectorAll("[data-door]")];
  function pickDoor(role, focus) {
    login.dataset.role = role;
    for (let door of doors) {
      let on = door.dataset.door === role;
      door.setAttribute("aria-checked", String(on));
      door.tabIndex = on ? 0 : -1;
      on && focus && door.focus();
    }
    let host = role === "admin";
    c("login-go").textContent = host ? "建房并进入" : "进入大厅";
    c("login-label").textContent = host ? "代号 + 建房口令 // HOST KEY" : "代号 // CALLSIGN";
    c("login-hint").textContent = host ? HOST_HINTS[e.hostMode || "open"] : `输入代号即可进入，不需要密码 · 最多 ${ROOM.nameMax} 个字`;
    hostkey.hidden = !host;
    host || (hostkey.value = "");
  }
  for (let door of doors) {
    door.addEventListener("click", () => {
      pickDoor(door.dataset.door);
      try {
        callsign.focus({ preventScroll: !0 });
      } catch {}
    });
    door.addEventListener("keydown", (U) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(U.code)) return;
      U.preventDefault();
      U.stopPropagation();
      pickDoor(login.dataset.role === "admin" ? "player" : "admin", !0);
    });
  }
  function H() {
    if (p === "title" && title.dataset.auth === "out") {
      try {
        callsign.focus({ preventScroll: !0 });
      } catch {}
      return;
    }
    let U = s.querySelector(`.m-screen[data-s="${p}"] .mx-primary`);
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
    cues.cue("click"); // what the click does may say more (src/ui/ui-cues.js: one sound)
    if (formClick(T)) return;
    if (T.dataset.tab) {
      z(T.dataset.tab);
      return;
    }
    let D = T.dataset.act;
    D === "settings" || D === "controls"
      ? (w(D), cues.cue("open"))
      : D === "close-panel"
        ? S() && cues.cue("close")
        : D && e[D] && e[D](U);
  }),
    wireHover(s, cues),
    s.addEventListener("keydown", (U) => {
      if (
        (U.code === "Escape" &&
          !a.hidden &&
          (S() && cues.cue("close"), U.stopPropagation(), U.preventDefault()),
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
        if (U === p) return;
        p = U;
        s.dataset.screen = U;
        S();
        s.classList.toggle("open", U !== "none");
        U === "title" ? sector.show() : sector.hide();
        if (U === "title") q.setProfile(e.profile && e.profile());
        U !== "none"
          ? (g(), setTimeout(H, U === "dead" || U === "won" ? 1500 : 30))
          : document.activeElement &&
            s.contains(document.activeElement) &&
            document.activeElement.blur();
      },
      transition,
      // The first time the entrance is seen (src/app/boot-screen.js runs it as the loader leaves):
      // `arm` empties the screen behind the loader, `play` resolves the map and then prints the
      // title in over it, `skip` hurries what is left. Coming back to the title later, the map
      // is simply there.
      entrance: {
        ready: sector.ready,
        arm() {
          s.dataset.intro = "hold";
          sector.prime();
        },
        play(onTitle) {
          return sector.play(() => {
            onTitle && onTitle();
            if (s.dataset.intro !== "hold") return;
            s.dataset.intro = "in";
            setTimeout(() => s.dataset.intro === "in" && delete s.dataset.intro, 1400);
            p === "title" && setTimeout(H, 30);
          });
        },
        skip: () => sector.skip(),
        map: sector,
      },
      get transitioning() {
        return !!fxRun;
      },
      // null: logged out, the title shows the login form. Otherwise { name }.
      setAuth(player, notice = "") {
        title.dataset.auth = player ? "in" : "out";
        // Why you are back here (removed from the room, say) goes in a banner over the title, not in the form.
        let banner = c("login-notice");
        banner.textContent = player ? "" : notice;
        banner.hidden = player || !notice;
        if (!player) {
          callsign.value = "";
          hostkey.value = "";
          c("login-error").textContent = "";
          pickDoor("player");
        }
        p === "title" && setTimeout(H, 30);
      },
      setProfile(profile) {
        if (!profile) return;
        c("p-name").textContent = profile.name || "玩家";
        c("p-runner").textContent = profile.runner || "—";
        c("p-kit").textContent = profile.kit || "";
        c("p-mate").textContent = profile.squad || "—";
        c("p-raids").textContent = String(profile.matches || 0);
        c("p-ext").textContent = String(profile.wins || 0);
        c("p-kills").textContent = String(profile.kills || 0);
      },
      setPaused({ time = 0, left = 0, teams = 0, total = 0, bounty = "" } = {}) {
        c("pause-time").textContent = O(time);
        c("pause-left").textContent = O(left);
        c("pause-teams").textContent = `${teams} / ${total}`;
        c("pause-bounty").textContent = bounty;
      },
      locationCard(U) {
        l.classList.toggle("on", !!U);
      },
      setLookMode(U) {
        c("lookmode").textContent = U || "";
      },
      // Both debriefs: { title, line, time, kills, accuracy, held, log: [{ text, tone }] }
      // draw: nobody won. It uses the defeat screen with its own labels; code replaces the line
      // under the sting (a match called off is not a time-out).
      // spectate: this player is out and the match goes on: the defeat screen offers the free camera.
      // heldLabel, heldText: another fourth figure than the bounty count (3v3 对抗: the round score);
      // a win may bring its own sting and code too.
      setDebrief(won, { sting = "", title = "", line = "", time = 0, kills = 0, accuracy = null, held = 0, log = [], draw = false, code = "", spectate = false, heldLabel = "", heldText = "", mode = "", kicker = "" }) {
        const k = won ? "won" : "dead";
        c(k + "-title").closest(".m-screen").dataset.mode = mode; // "skirmish": the stamp is not the contract's
        if (won) {
          c("won-sting").textContent = sting || "赏金已撤出";
          c("won-code").textContent = code || "BOUNTY EXTRACTED // CONTRACT CLOSED";
        }
        c(k + "-held-k").textContent = heldLabel || (won ? "撤出赏金" : "经手赏金");
        c("dead-spectate").hidden = won || !spectate;
        if (!won && sting) c("dead-sting").textContent = sting;
        if (!won) {
          c("dead-code").textContent = code || (draw ? "TIME OUT // NO CONTRACT CLOSED" : "SIGNAL LOST // BOUNTY GONE");
          c("dead-kicker").textContent = kicker || `DEBRIEF // 对局报告 · ${draw ? "流局" : "失败"}`;
        }
        c(k + "-title").textContent = title;
        c(k + "-line").textContent = line;
        c(k + "-time").textContent = O(time);
        c(k + "-kills").textContent = String(kills);
        c(k + "-accuracy").textContent = accuracy == null ? "—" : `${Math.round(accuracy * 100)}%`;
        c(k + "-held").textContent = heldText || `${held} 份`;
        const chips = log.map((entry) => {
          const chip = document.createElement("span");
          chip.className = "mx-chip" + (entry.tone ? " " + entry.tone : "");
          chip.textContent = entry.text;
          return chip;
        });
        c(k + "-log").replaceChildren(...chips);
      },
      applySettings: v,
      // The lobby shows the same settings and the same key list in its own popovers
      // (src/ui/prep.js): `mount` fills an element with the form and keeps it in step.
      lobby: {
        mount(root) {
          root.innerHTML = settingsHTML("lb-");
          bindForm(root);
          g();
          E();
        },
        sync: g,
        press: formClick,
        get fullscreen() { return canFullscreen ? (b() ? "on" : "off") : ""; },
        toggleFullscreen: M,
        get volume() { return n.volume; },
        logout: () => e.logout && e.logout(),
      },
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
  CONTROLS_NOTES_HTML,
  TOUCH_CONTROLS_HTML,
};
