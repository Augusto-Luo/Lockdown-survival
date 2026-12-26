// Boot loader: progress bar, ring, percentage readout and a short step log.
var bootElement = document.getElementById("boot");

var bootMessage = document.getElementById("boot-msg");

var bootProgress = document.getElementById("boot-fill");

var bootPercent = document.getElementById("boot-pct");

var bootArc = document.getElementById("boot-arc");

var bootLog = document.getElementById("boot-log");

var yieldToBrowser = () => new Promise((i) => setTimeout(i, 0));

var lastMessage = "";

async function setBootProgress(i, e) {
  let percent = Math.round(Math.min(1, Math.max(0, e)) * 100);
  if (bootMessage) bootMessage.textContent = i;
  if (bootProgress) bootProgress.style.width = percent + "%";
  if (bootPercent) bootPercent.textContent = String(percent).padStart(2, "0");
  if (bootArc) bootArc.style.strokeDashoffset = String(100 - percent);
  if (bootLog && i !== lastMessage) {
    // Finished steps scroll up as a three-line log above the bar.
    if (lastMessage) {
      let line = document.createElement("li");
      line.textContent = lastMessage;
      bootLog.appendChild(line);
      while (bootLog.children.length > 3) bootLog.firstChild.remove();
    }
    lastMessage = i;
  }
  await yieldToBrowser();
}

// ---------------------------------------------------------------- the loader's last act
//
// Loading is done. What follows is one sequence with no cut in it:
//
//   gate     only when the browser has not let sound start: the loader ends on a key that says
//            so, and the press that answers it is the gesture the AudioContext needs
//   music    the title scene of the score comes in (src/audio/audio.js starts it as soon as the
//            context runs and the stems are there); everything else is counted from that moment
//   0.0 s    the loader's parts print away one by one, the wordmark last
//   1.0 s    two beats in, the first plate starts to resolve (src/ui/ascii-map.js)
//   3.0 s    the title prints in over it; the plate settles on the downbeat at 4.0 s
//
// A press or a key from half a second in hurries the rest. With reduced motion the gate and the
// music still lead, then the finished entrance fades in.
const ENTRANCE = Object.freeze({ lead: 1.0, skipFrom: 0.5, scoreWait: 4, musicWait: 0.6 });

// What happened when, in ms since the page opened: { ready, gate, linked, music, out, map, title, settled }
var entranceLog = {};
if (typeof window < "u") window.__entrance = entranceLog;

var wait = (ms) => new Promise((done) => setTimeout(done, ms));

var calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

var mark = (name) => {
  entranceLog[name] = Math.round(performance.now());
};

// Resolves true as soon as `test` holds, false after `seconds`.
function until(test, seconds) {
  return new Promise((done) => {
    let end = performance.now() + seconds * 1000;
    (function poll() {
      if (test()) return done(true);
      if (performance.now() >= end) return done(false);
      setTimeout(poll, 30);
    })();
  });
}

function say(text) {
  if (bootMessage) bootMessage.textContent = text;
}

// The loader as it always left: wiped upward off whatever is behind it.
function wipeBoot() {
  bootElement.classList.add("done");
  setTimeout(() => {
    bootElement.hidden = !0;
  }, 900);
}

// Keys that are not an answer to "press any key": modifiers, and the ones that move focus or leave.
var PASSIVE_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "Escape", "ContextMenu"]);

// The loader ends on a key. Resolves on the press that answers it, or when sound starts by itself
// (a tab opened in the background and then looked at).
function openGate(audioContext, audio, forced) {
  let key = document.getElementById("boot-gate");
  bootElement.dataset.gate = "wait";
  say("终端就绪 · 等待接入");
  try {
    key && key.focus({ preventScroll: !0 });
  } catch {}
  return new Promise((done) => {
    let pass = (event) => {
      if (event && event.type === "keydown" && (event.repeat || PASSIVE_KEYS.has(event.key))) return;
      window.removeEventListener("pointerdown", pass, !0);
      window.removeEventListener("keydown", pass, !0);
      audioContext.removeEventListener("statechange", onState);
      try {
        audio.resume();
      } catch {}
      bootElement.dataset.gate = "linked";
      if (key) {
        key.querySelector("b").textContent = "已接入";
        key.querySelector("span").textContent = "LINKED";
      }
      done();
    };
    let onState = () => {
      !forced && audioContext.state === "running" && pass();
    };
    window.addEventListener("pointerdown", pass, !0);
    window.addEventListener("keydown", pass, !0);
    audioContext.addEventListener("statechange", onState);
  });
}

// audio: the game's audio system. entrance: the title's (src/ui/menus.js `entrance`), or null when
// the page does not open on the title (a match, the lobby, a showcase): then the loader just leaves.
// gate: show the gate even where sound is already allowed (?gate=1, to look at it).
async function leaveBoot({ audio = null, entrance = null, gate = !1 } = {}) {
  if (!bootElement) return;
  if (!entrance) {
    await setBootProgress("终端就绪", 1);
    return wipeBoot();
  }
  mark("ready");
  entrance.arm();
  // (window.__entrance.plates: the pictures behind the title, for a look from the console)
  Object.defineProperty(entranceLog, "plates", { value: entrance.map, enumerable: !1, configurable: !0 });
  let audioContext = audio && !audio.silent && audio.ctx ? audio.ctx : null;
  // the score goes to the head of the synthesis queue: it is what the entrance opens with
  let score = audioContext && audio.scoreReady ? audio.scoreReady().then(() => mark("score")) : null;
  if (document.hidden) {
    // nobody is looking: no sequence to show. Sound starts when the page is looked at, if it may.
    try {
      audioContext && audio.resume();
    } catch {}
    await setBootProgress("终端就绪", 1);
    await entrance.play();
    return wipeBoot();
  }
  let locked = !1;
  if (audioContext) {
    if (audioContext.state !== "running") {
      // allowed but not started yet, or locked: ask once, and see
      try {
        audio.resume();
      } catch {}
      await until(() => audioContext.state === "running", 0.15);
    }
    locked = gate || audioContext.state !== "running";
    // Sound may start: the score is the last thing loaded, a second or so of synthesis once the
    // first screen is up. (Behind the gate it is ready long before anybody presses.)
    if (!locked && score) {
      await setBootProgress("合成配乐", 0.94);
      await Promise.race([score, wait(ENTRANCE.scoreWait * 1000)]);
    }
  }
  await Promise.race([entrance.ready, wait(2500)]);
  await setBootProgress("终端就绪", 1);
  if (audioContext) {
    if (locked) {
      mark("gate");
      await openGate(audioContext, audio, gate);
      mark("linked");
      await until(() => audioContext.state === "running", 0.4);
    }
    if (audioContext.state === "running") {
      say("信号接入");
      score && (await Promise.race([score, wait(ENTRANCE.scoreWait * 1000)]));
      if (await until(() => audio.debug().music, ENTRANCE.musicWait)) mark("music");
    }
  }
  if (calm()) {
    await wait(audioContext ? 500 : 0);
    mark("map");
    await entrance.play();
    mark("title");
    bootElement.classList.add("done");
    setTimeout(() => {
      bootElement.hidden = !0;
    }, 400);
    return;
  }
  mark("out");
  bootElement.classList.add("out");
  let hurry = null,
    hurried = new Promise((done) => {
      hurry = done;
    }),
    armed = performance.now() + ENTRANCE.skipFrom * 1000,
    skip = (event) => {
      if (performance.now() < armed || (event.type === "keydown" && (event.repeat || PASSIVE_KEYS.has(event.key)))) return;
      bootElement.classList.add("cut");
      entrance.skip();
      hurry(!0);
    };
  window.addEventListener("pointerdown", skip, !0);
  window.addEventListener("keydown", skip, !0);
  let early = await Promise.race([wait(ENTRANCE.lead * 1000), hurried]);
  mark("map");
  let settled = entrance.play(() => mark("title"));
  early && entrance.skip();
  setTimeout(() => {
    bootElement.hidden = !0;
  }, 220);
  await settled;
  mark("settled");
  window.removeEventListener("pointerdown", skip, !0);
  window.removeEventListener("keydown", skip, !0);
}

export {
  bootElement,
  setBootProgress,
  leaveBoot,
  ENTRANCE,
  entranceLog,
  bootMessage,
  bootProgress,
  yieldToBrowser,
};
