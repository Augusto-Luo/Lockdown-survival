// The lobby. The group portrait of both squads (src/ui/squad-stage.js) is the screen; the rail on
// the left (src/ui/lobby-rail.js) opens one popover at a time over it: room settings, operator,
// teams, weapon kit, brief, and the system's own (settings, controls, identity, the SYS drawer).
// The portrait slides over instead of going away. The ready button is the only way into a
// raid: it starts by itself once every human in the room is ready.
//
// Reads nothing but the room it is given and writes nothing but room actions through `send`:
// it works the same over the local transport and over a network one. What a player may change is
// the room's decision (src/net/room.js); this screen only hides what would be refused.
import { itemIcon } from "./item-icons.js";
import { itemDef, RARITY, TIER_NAMES } from "../raid/items.js";
import { carriedLoad, weightEffects, WEIGHT } from "../raid/weight.js";
import { CHARACTERS } from "../raid/characters.js";
import { KITS, HOUND_SUPPLIES, kitDef, kitReserve } from "../raid/kits.js";
import { BOUNTY, HUNT_LINE } from "../match/bounty-config.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { OPERATOR_STYLES } from "../enemies/operator-mesh.js";
import { ROOM, canEditBot, canMoveTo, createRoom, humans, isAdmin, keepsGear, seatOf } from "../net/room.js";
import { MODES, SKIRMISH, arenaDef, killsToWin } from "../match/skirmish-config.js";
import { skirmishBrief } from "../match/skirmish-view.js";
import { decodeSquad, fetchSquad, squadProgress } from "./squad-preload.js";
import { createSquadStage } from "./squad-stage.js";
import { squadColour, squadInk } from "./squad-colours.js";
import { STRIPS, SYSTEM, railHTML, railIcon } from "./lobby-rail.js";
import { createFlyout } from "./flyout.js";
import { createLobbyIdle } from "./lobby-idle.js";
import { createModeShift } from "./mode-shift.js";
import { CONTROLS_NOTES_HTML, KEYBOARD_CONTROLS_HTML } from "./menus.js";
import { patch } from "./patch.js";
import { uiCues, wireHover } from "./ui-cues.js";
import { wirePressFx } from "./press-fx.js";
import { createLobbyEcho } from "./lobby-echo.js";
import { gearItems } from "../match/kept-gear.js";

// Everything the rail can open. A strip's popover is headed in the strip's colour, the system's in paper.
const LAYERS = [
  ...STRIPS.map((entry, index) => ({ ...entry, chip: `0${index + 1}` })),
  ...SYSTEM.map((entry) => ({ ...entry, chip: railIcon(entry.id), system: true })),
  { id: "sys", name: "系统", code: "SYSTEM", chip: "SYS", system: true, cols: 1 },
];
const LAYER_IDS = LAYERS.map((entry) => entry.id);
const GAP = 8; // px between a popover and what is around it

const RUNNER_NOTES = {
  warden: { code: "WARDEN", role: "生存", skill: "立即恢复 34 点生命。" },
  ghost: { code: "GHOST", role: "侦察", skill: "标记 48 米内的敌人 4 秒。" },
  quartermaster: { code: "QUARTERMASTER", role: "补给", skill: "向背包补充当前枪械适用的弹药，数量依枪型而定。" },
};
// What stands where a kit's name does while a player goes in with what they brought back.
const KEPT = "上局装备";
// Which body a bot seat shows.

const STAT_MAX = { damage: 96, rpm: 1080, range: 80, mag: 32, handling: 0.4 };
const ARCHETYPE_IDS = Object.keys(BOUNTY.archetypes);
const KIT_IDS = KITS.map((kit) => kit.id);
const mmss = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const next = (list, current) => list[(list.indexOf(current) + 1) % list.length];
const colourOf = (state, squad) => squadColour(squad.id);
// A human wears the chosen class, a bot the look of its archetype: both are body styles.
const lookOf = (id) => (OPERATOR_STYLES[id] ? id : "vanguard");

function weaponStats(id, reserve) {
  const def = ARSENAL.find((entry) => entry.id === id);
  if (!def) return [];
  const pellets = def.pellets || 1;
  const damage = def.damage * pellets;
  return [
    { name: "躯干伤害", value: String(damage), ratio: damage / STAT_MAX.damage },
    { name: "射速", value: `${def.rpm} RPM`, ratio: def.rpm / STAT_MAX.rpm },
    { name: "有效射程", value: `${def.falloff.start} m`, ratio: def.falloff.start / STAT_MAX.range },
    { name: "弹匣 + 备弹", value: `${def.magSize} + ${reserve} 发`, ratio: def.magSize / STAT_MAX.mag },
    { name: "抵肩", value: `${def.adsTime.toFixed(2)} s`, ratio: 1 - def.adsTime / STAT_MAX.handling },
  ];
}
const meters = (bars) => `<dl class="lb-meters">${bars.map((bar) => `<div><dt>${bar.name}</dt><dd><i style="--v:${Math.max(0.04, Math.min(1, bar.ratio)).toFixed(2)}"></i></dd><b>${bar.value}</b></div>`).join("")}</dl>`;
const section = (title, code, body, extra = "") => `<section class="lb-sec${extra}"><h3><b>${title}</b><span>${code}</span></h3>${body}</section>`;

const PORTRAIT_WAIT = 20000; // ms: the longest the title waits for the six figures of the lobby

// session: { room, me, record, send(action) -> Promise<{ ok, error }> }
export function createPrepUI(context, { session, menus }) {
  const root = document.createElement("div");
  root.className = "lb";
  root.hidden = true;
  root.dataset.panel = "none";
  root.innerHTML = `
    <div class="lb-warp">
      <div class="lb-back">
        <div class="lb-back-in">
          <div class="lb-looks" aria-hidden="true"><s class="bounty"></s><s class="skirmish"></s></div>
          <div class="lb-side a"><div class="lb-squad"></div><span class="lb-word" aria-hidden="true"></span></div>
          <div class="lb-side b"><div class="lb-squad"></div><span class="lb-word" aria-hidden="true"></span></div>
          <div class="lb-versus" aria-hidden="true"><b>3</b><i>VS</i><b>3</b></div>
        </div>
        <pre class="lb-lane l1" aria-hidden="true"></pre><pre class="lb-lane l2" aria-hidden="true"></pre><pre class="lb-lane l3" aria-hidden="true"></pre>
        <i class="ax-reg tr"></i><i class="ax-reg br"></i>
      </div>
      <div class="lb-stage"><div class="lb-pins"></div></div>
      <header class="lb-top"></header>
      <s class="lb-edge top" aria-hidden="true"></s><s class="lb-edge foot" aria-hidden="true"></s><s class="lb-edge rail" aria-hidden="true"></s>
      ${LAYERS.map((entry) => `<aside class="lb-fly${entry.system ? " system" : ""}" id="lb-fly-${entry.id}" data-for="${entry.id}" aria-label="${entry.name}"><div class="lb-fly-in">
        <header class="lb-fly-h"><i>${entry.chip}</i><h2>${entry.name}</h2><span></span><button class="lb-close" data-nav="" aria-label="收起${entry.name}">×</button></header>
        <div class="lb-fly-b"></div></div></aside>`).join("")}
      <nav class="lb-rail" aria-label="大厅导航"></nav>
      <footer class="lb-foot"></footer>
    </div>`;
  document.getElementById("ui").appendChild(root);
  const part = (name) => root.querySelector(name);
  const top = part(".lb-top"), rail = part(".lb-rail"), foot = part(".lb-foot"), pins = part(".lb-pins"), sides = root.querySelectorAll(".lb-side");
  const stage = createSquadStage(setData, () => context.quality.name);
  part(".lb-stage").prepend(stage.canvas, stage.overlay);
  const plates = new Map(); // "squad:seat" -> pin element
  stage.bind(plates, pins);
  const cues = uiCues(context); // one sound for an action (src/ui/ui-cues.js)
  wireHover(root, cues);
  wirePressFx(root);

  const layers = new Map(LAYERS.map((entry) => {
    const element = part(`#lb-fly-${entry.id}`), body = element.querySelector(".lb-fly-b");
    return [entry.id, { entry, element, body, code: element.querySelector(".lb-fly-h span"), fly: createFlyout(element, element.firstElementChild, { cols: entry.cols || 2 }) }];
  }));
  layers.get("settings").body.classList.add("panel", "lb-form");
  menus.lobby.mount(layers.get("settings").body);
  layers.get("controls").body.classList.add("panel", "lb-form");
  layers.get("controls").body.innerHTML = KEYBOARD_CONTROLS_HTML + CONTROLS_NOTES_HTML;

  const shift = createModeShift(root, part(".lb-warp"));
  let look = null; // the mode the lobby is dressed for, or on its way to
  let dressedFor = null; // whose lobby that was: another login starts over
  let settled = false; // open, and the shutter over it is gone: a change of mode may play
  const idle = createLobbyIdle(root, {
    idle: () => open && !covered && !panel && !shift.playing && !echo.isOpen,
    glitch: () => stage.glitch(),
  });

  const echo = createLobbyEcho(root, { closed: () => foot.querySelector(".lb-ready")?.focus({ preventScroll: true }) });

  let open = false;
  let covered = false; // the deployment sequence is over the lobby: no keys, no drawing
  let panel = null; // which popover is open, or null: the lobby alone
  let placing = null; // admin: the player being moved to another seat
  let notice = "";
  let noticeTimer = 0;

  const room = () => session.room;
  const me = () => room()?.players[session.me] || null;
  // What this player carries into the next match, in words: a kit, or what they brought back.
  const packName = (state, player, squad) => (keepsGear(state, player) ? KEPT : `${kitDef(player.kit, squad, isSkirmish(state)).name}包`);
  const ownSquad = (state) => state.squads.find((squad) => squad.id === seatOf(state, session.me)?.squad) || null;

  // ------------------------------------------------------------------ the portrait and its captions

  function pin(key, className) {
    let element = plates.get(key);
    if (!element) {
      element = document.createElement("div");
      element.className = "lb-pin";
      element.innerHTML = `<button class="${className}"></button>`;
      pins.appendChild(element);
      plates.set(key, element);
    }
    return element.firstElementChild;
  }

  function renderPortrait(state) {
    const slots = [];
    state.squads.forEach((squad, team) => {
      const colour = colourOf(state, squad);
      const own = squad === ownSquad(state);
      const people = squad.seats.filter((seat) => seat.player).length;
      const side = sides[team];
      side.style.setProperty("--squad", colour);
      root.style.setProperty(`--side-${team}`, colour);
      side.lastElementChild.textContent = squad.callsign;
      patch(side.firstElementChild, `<b>${squad.name}</b>${own ? "<em>你的阵营</em>" : ""}<small>真人 ${people} · AI ${squad.seats.length - people}</small>`);

      squad.seats.forEach((seat, index) => {
        const key = `${squad.id}:${index}`;
        const human = seat.player && state.players[seat.player];
        const mine = seat.player === session.me;
        const kit = kitDef(human ? human.kit : seat.bot.kit, squad.id, isSkirmish(state));
        const ready = human ? human.ready : true;
        const plate = pin(key, "lb-plate");
        plate.style.setProperty("--squad", colour);
        plate.style.setProperty("--on-squad", squadInk(squad.id));
        plate.dataset.seat = key;
        plate.dataset.kind = human ? "human" : "bot";
        plate.dataset.state = ready ? "ready" : "wait";
        plate.dataset.me = mine ? "1" : "";
        plate.setAttribute("aria-label", `${squad.name} ${index + 1} 号位`);
        const tags = human
          ? `<em>${mine ? "你" : "真人"}</em>${human.role === "admin" ? '<em class="admin">管理员</em>' : ""}`
          : '<em class="ai">AI</em>';
        const name = human ? escape(human.name) : BOUNTY.archetypes[seat.bot.archetype].name;
        const look = human ? CHARACTERS[human.character]?.name || "" : "AI 队员";
        const kept = human && keepsGear(state, human);
        patch(plate, `<span class="lb-plate-tags">${tags}</span><b>${name}</b><small>${look} · ${kept ? KEPT : `${kit.name}包`}</small><i class="lb-led">${ready ? "READY" : "STANDBY"}</i>`);
        slots.push({
          key, team, seat: index, color: colour, ready, me: mine, own,
          style: lookOf(human ? human.character : seat.bot.archetype),
          weapon: kept ? human.gear.guns[0] : kit.primary,
        });
      });
    });
    stage.set(slots);
  }

  // ------------------------------------------------------------------ the bars

  // The room's mode (src/match/skirmish-config.js): the bounty match, or 3v3 对抗 in one of its arenas.
  const isSkirmish = (state) => state.settings.mode === "skirmish";
  const modeLabel = (state) => (isSkirmish(state) ? "3V3 对抗" : "3V3 赏金撤离");

  function renderTop(state, player) {
    const people = humans(state);
    const record = session.record || { wins: 0, matches: 0 };
    const admin = player.role === "admin";
    const own = ownSquad(state);
    const slab = top.querySelector(".lb-slab");
    const changed = slab && own && slab.dataset.squad !== own.id;
    patch(top, `
      <div class="lb-slab${changed ? " swap" : ""}" data-squad="${own ? own.id : ""}" style="--squad:${own ? colourOf(state, own) : "var(--ax-paper)"}">
        <b class="lb-slab-n ax-dots">${own ? own.callsign : "—"}</b>
        <div><em>YOUR SQUAD // 你的阵营</em><strong>${own ? own.name : "—"}</strong></div>
      </div>
      <dl class="lb-facts">
        <div class="lb-fact-mode"><dt>模式</dt><dd>${modeLabel(state)}</dd></div>
        ${isSkirmish(state)
          ? `<div><dt>战场 · 赛制</dt><dd>${arenaDef(state.settings.arena).name} · ${SKIRMISH.ladder.length} 把武器 · 每级 ${state.settings.killsPerLevel} 杀</dd></div>`
          : ""}
        <div><dt>真人玩家</dt><dd class="ax-led">${people.length}<small> / ${ROOM.maxHumans}</small></dd></div>
        <div><dt>阵营</dt><dd>${state.settings.lockTeams ? "已锁定" : "自由换边"}</dd></div>
      </dl>
      <div class="lb-me" data-role="${player.role}"><span>${admin ? "ADMIN // 管理员" : "PLAYER // 玩家"}</span><b>${escape(player.name)}</b><small>本次战绩 ${record.wins} 胜 / ${record.matches} 场</small></div>`);
  }

  // A strip's colour is what it is about: the room's mode, your squad, the other one, your gear.
  // Keep scarlet saturated under white type. The lighter strips use dark type.
  const stripColour = (squad) => {
    if (!squad) return "var(--ax-paper)";
    const colour = squadColour(squad.id);
    return squad.id === "hounds" ? colour : `oklch(from ${colour} max(l, 0.74) max(c, 0.21) h)`;
  };
  const stripColours = (state) => {
    const own = ownSquad(state), other = state.squads.find((squad) => squad !== own);
    return {
      room: "var(--lb-mode)",
      operator: stripColour(own),
      teams: stripColour(other),
      kit: "var(--lb-kit, var(--ax-accent))",
      brief: "var(--ax-paper)",
    };
  };
  function renderRail(state, player) {
    const people = humans(state);
    const at = seatOf(state, session.me);
    const mode = MODES.find((entry) => entry.id === state.settings.mode) || MODES[0];
    const colours = stripColours(state);
    const scarlet = at?.squad === "hounds" ? "operator" : "teams";
    patch(rail, railHTML({
      fullscreen: menus.lobby.fullscreen,
      open: panel,
      colours,
      scarlet,
      supplies: at?.squad === "hounds" && !isSkirmish(state),
      data: {
        room: `${people.length}/${ROOM.maxHumans}`,
        operator: at ? `P${at.seat + 1}` : "—",
        teams: state.squads.map((squad) => squad.seats.filter((seat) => seat.player).length).join(":"),
        kit: keepsGear(state, player) ? "—" : `K${KIT_IDS.indexOf(kitDef(player.kit, ownSquad(state)?.id, isSkirmish(state)).id) + 1}`,
        brief: isSkirmish(state) ? `×${SKIRMISH.ladder.length}` : "—",
      },
      mode: { id: mode.id, name: mode.name, short: isSkirmish(state) ? "对抗" : "赏金" },
      people,
      seats: ROOM.maxHumans,
    }));
    for (const entry of STRIPS) {
      const layer = layers.get(entry.id).element;
      layer.style.setProperty("--c", colours[entry.id]);
      layer.classList.toggle("scarlet", entry.id === scarlet);
    }
  }

  function renderFoot(state, player) {
    const people = humans(state);
    const readyCount = people.filter((entry) => entry.ready).length;
    const character = CHARACTERS[player.character] || CHARACTERS.warden;
    const kit = kitDef(player.kit, ownSquad(state)?.id, isSkirmish(state));
    const own = ownSquad(state);
    const waiting = people.length - readyCount;
    const launching = state.phase === "launching";
    // The room launches the moment the last human is ready: when that is you, the button says so.
    const last = !player.ready && waiting === 1;
    // Back in the room from a networked match the others are still playing (this page's hunter
    // died or left it): the room opens again when that match is over.
    const game = context.game;
    const away = launching && Boolean(session.channel) && session.launched === state.match &&
      game?.state === "title" && !game.deploying && !game.staged;
    const label = away ? "对局进行中" : launching ? "出击中" : player.ready ? "取消准备" : last ? "开始出击" : "准备出击";
    const sub = away ? "IN PROGRESS" : launching ? "DEPLOYING" : player.ready ? (waiting ? `等待 ${waiting} 名玩家` : "即将出击") : last ? "START →" : "READY →";
    const status = away ? "这一局还在进行 · 结束后回到这里就能再次准备"
      : launching ? "全员已准备 · 正在出击"
      : last ? (people.length === 1 ? `只有你一名真人 · 点下后 ${ROOM.countdownSeconds} 秒出击，Esc 可取消` : `其他真人都已准备 · 你点下后 ${ROOM.countdownSeconds} 秒出击`)
        : `真人 <b class="ax-led">${readyCount}/${people.length}</b> 已准备 · 全员准备后 ${ROOM.countdownSeconds} 秒出击`;
    const kept = keepsGear(state, player) ? player.gear : null;
    const guns = isSkirmish(state) ? `武器随等级发放 · 起手 ${itemDef(SKIRMISH.ladder[0]).name}`
      : kept ? kept.guns.filter(Boolean).map((id) => itemDef(id).name).join(" + ")
        : kit.secondary ? "杠杆步枪 + 左轮 · 共享重型弹" : itemDef(kit.primary).name;
    patch(foot, `
      <div class="lb-loadout"><span>本局配置<i class="lb-data" data-state="${dataState()}">${dataText()}</i></span><b>${character.name} · ${packName(state, player, own?.id)}</b><em>${own ? `${own.name}阵营 · ${guns}` : ""}</em></div>
      <p class="lb-status${notice ? " warn" : ""}" role="status">${notice ? escape(notice) : status}</p>
      <button class="ax-btn ax-primary lb-ready${player.ready && !launching ? " is-ready" : ""}" data-act="ready" aria-pressed="${player.ready}"${launching ? " disabled" : ""}>
        <b>${label}</b><span>${sub}</span>
        <i class="lb-ready-seg" aria-hidden="true">${people.map((entry) => `<s${entry.ready ? ' class="on"' : ""}></s>`).join("")}</i></button>`);
  }

  // ------------------------------------------------------------------ what the popovers hold

  function roomPanel(state, player) {
    const admin = player.role === "admin";
    const people = humans(state);
    const off = admin ? "" : " disabled";
    return `
      ${admin ? "" : '<p class="lb-locked">房间设置由管理员调整，你可以在这里查看。要自己调整：在左栏“身份”里退出登录，再从“管理员入口”进入。</p>'}
      ${section("对局模式", "MODE", `
        <div class="lb-seg lb-seg-text" role="radiogroup" aria-label="对局模式">
          ${MODES.map((mode) => `<button role="radio" aria-checked="${mode.id === state.settings.mode}" data-mode="${mode.id}"${off}><b>${mode.name}</b><span>${mode.code}</span></button>`).join("")}
        </div>
        <p class="lb-note">${MODES.find((mode) => mode.id === state.settings.mode)?.line || ""}。改动模式后所有人需要重新准备。</p>`)}
      ${isSkirmish(state) ? `
      ${section("战场", "ARENA", `
        <div class="lb-seg lb-seg-text" role="radiogroup" aria-label="战场">
          ${ROOM.arenas.map((id) => `<button role="radio" aria-checked="${id === state.settings.arena}" data-arena="${id}"${off}><b>${arenaDef(id).name}</b><span>${arenaDef(id).code}</span></button>`).join("")}
        </div>
        <p class="lb-note">${arenaDef(state.settings.arena).line}。战场以外的区域本局不开放。</p>`)}
      ${section("每级击杀", "KILLS PER GUN", `
        <div class="lb-seg" role="radiogroup" aria-label="每级击杀">
          ${ROOM.killsPerLevel.map((kills) => `<button role="radio" aria-checked="${kills === state.settings.killsPerLevel}" data-kills="${kills}"${off}><b class="ax-led">${kills}</b><span>击杀</span></button>`).join("")}
        </div>
        <p class="lb-note">武器共 ${SKIRMISH.ladder.length} 把，小队每击杀 ${state.settings.killsPerLevel} 人全队换下一把，共需 ${killsToWin(state.settings.killsPerLevel)} 次击杀。一局最长 ${mmss(SKIRMISH.matchSeconds)}。</p>`)}` : ""}
      ${section("阵营锁定", "TEAM LOCK", `
        <button class="lb-switch" role="switch" aria-checked="${state.settings.lockTeams}" data-lock${off}><i></i><b>${state.settings.lockTeams ? "已锁定" : "未锁定"}</b><span>${state.settings.lockTeams ? "只有管理员可以调度阵营" : "玩家可以自己换阵营"}</span></button>`)}
      ${section("玩家", `PLAYERS ${people.length}/${ROOM.maxHumans}`, `
        <ul class="lb-people">
          ${people.map((entry) => {
            const at = seatOf(state, entry.id);
            const squad = state.squads.find((item) => item.id === at?.squad);
            return `<li class="${entry.ready ? "ready" : ""}"><i class="lb-dot"></i><b>${escape(entry.name)}</b>${entry.role === "admin" ? '<em class="admin">管理员</em>' : ""}
              <span>${squad ? squad.name : "—"} · ${entry.ready ? "已准备" : "未准备"}</span>
              ${admin && entry.id !== player.id ? `<button class="ax-btn ax-quiet" data-kick="${entry.id}">移出</button>` : ""}</li>`;
          }).join("")}
        </ul>
        <p class="lb-note">房间最多 ${ROOM.maxHumans} 名真人，空位由 AI 补齐，AI 始终就绪。</p>`)}
      ${section("房间", "ROOM", `
        <dl class="lb-dl">
          <div><dt>模式</dt><dd>${modeLabel(state)}</dd></div>
          <div><dt>连接</dt><dd>本地</dd></div>
          <div><dt>存档</dt><dd>不保存，关闭页面即清除</dd></div>
        </dl>`)}`;
  }

  function operatorPanel(player, state) {
    const def = CHARACTERS[player.character] || CHARACTERS.warden;
    const note = RUNNER_NOTES[player.character] || RUNNER_NOTES.warden;
    return `
      <div class="lb-cards" role="listbox" aria-label="选择干员">
        ${Object.entries(CHARACTERS).map(([id, item], index) => `<button class="lb-card${id === player.character ? " sel" : ""}" role="option" aria-selected="${id === player.character}" data-runner="${id}">
          <i>0${index + 1}</i><b>${item.name}</b><span>${RUNNER_NOTES[id].code}</span><em>${RUNNER_NOTES[id].role}</em><small>${item.skill} · ${item.passiveText}</small></button>`).join("")}
      </div>
      ${section(def.name, `${note.code} // ${note.role}`, `
        <dl class="lb-dl lb-skill">
          <div><dt>主动 <kbd>X</kbd></dt><dd><b>${def.skill}</b>${note.skill}冷却 ${def.cooldown} 秒。</dd></div>
          <div><dt>被动</dt><dd><b>${def.passiveText}</b>整局生效。</dd></div>
        </dl>`)}
      <p class="lb-note">干员只决定技能和外观。${ownSquad(state)?.id === "hounds" && !isSkirmish(state) ? "猎犬携带双枪，在“出击补给”里选物资。" : "武器、护甲和补给在“武器配置”里选。"}</p>`;
  }

  function houndPanel(kit) {
    const guns = [kit.primary, kit.secondary];
    const load = carriedLoad({ carry: guns, armor: kit.armor, bag: kit.supplies });
    const rounds = pack => pack.supplies.find(entry => entry.id === "ammo_heavy").qty;
    const supplies = pack => pack.supplies.filter(entry => entry.id !== "ammo_heavy");
    return `
      <div class="lb-dual">
        ${guns.map((id, i) => {
          const gun = ARSENAL.find(item => item.id === id);
          return `<div><span>0${i + 1} / ${id.toUpperCase()}</span>${itemIcon(id)}
            <b>${itemDef(id).name.split(" ").pop()}</b><small>${gun.magSize} 发 · ${gun.rpm} RPM</small></div>`;
        }).join("")}
      </div>
      <div class="lb-pool"><b>共享重型弹 ×${rounds(kit)}</b><span>轻甲 · ${load.load.toFixed(1)} kg</span></div>
      ${section("选择初始补给", "HOUND / SUPPLY", `<div class="lb-cards" role="listbox" aria-label="出击补给">
        ${HOUND_SUPPLIES.map((pack, i) => `<button class="lb-card${pack === kit ? " sel" : ""}" role="option" aria-selected="${pack === kit}" data-kit="${pack.id}">
          <i>0${i + 1}</i><b>${pack.name}</b><span>${pack.code}</span><em>重型弹 ×${rounds(pack)}</em>
          <small>${supplies(pack).map(item => itemDef(item.id).name + " ×" + item.qty).join(" · ")}</small></button>`).join("")}
      </div>`)}
      ${section("随包携带", kit.supplies.length + " 格", `<div class="lb-chips">${kit.supplies.map(entry => `<span>${itemIcon(entry.id)}${itemDef(entry.id).name} ×${entry.qty}</span>`).join("")}</div>
        <p class="lb-note">${kit.description}双枪已装满，背包备弹由两枪共用。</p>`)}`;
  }

  // What this player came out of the last hunt with goes into the next one as it is: nothing to pick here.
  function gearPanel({ guns, armor: vest, items }) {
    const bag = gearItems({ items }), armor = vest && itemDef(vest[0]), load = carriedLoad({ carry: guns, armor: vest?.[0], bag }), effects = weightEffects(load.load);
    return `
      <p class="lb-locked">上一局的装备还在身上，换不了装备包。</p>
      <div class="lb-dual kept">
        ${guns.filter(Boolean).map((id, i) => {
          const gun = ARSENAL.find((item) => item.id === id), def = itemDef(id);
          return `<div style="--tier:${RARITY[def.rarity].color}"><span>0${i + 1} / ${TIER_NAMES[def.tier]}</span>${itemIcon(id)}
            <b>${def.name}</b><small>${gun.magSize} 发 · ${gun.rpm} RPM</small></div>`;
        }).join("")}
      </div>
      ${section("护甲与负重", "ARMOR · LOAD", `
        <dl class="lb-dl">
          <div><dt>护甲</dt><dd>${armor ? `${itemIcon(vest[0])}${armor.name} · 减伤 ${Math.round(armor.reduction * 100)}% · 耐久 ${vest[1]} / ${armor.durability}` : "无"}</dd></div>
          <div><dt>负重</dt><dd class="lb-load level-${effects.level}"><b class="ax-led">${load.load.toFixed(1)}</b> kg · ${effects.name}${effects.over > 0 ? ` · 移速 −${((1 - effects.speed) * 100).toFixed(1)}%` : ""}</dd></div>
        </dl>`)}
      ${section("背包", `${bag.length} 格`, bag.length ? `<div class="lb-chips">${bag.map((entry) => `<span>${itemIcon(entry.id)}${itemDef(entry.id).name} ×${entry.qty}</span>`).join("")}</div>` : '<p class="lb-note">背包是空的。</p>')}`;
  }

  function kitPanel(player, state) {
    if (keepsGear(state, player)) return gearPanel(player.gear);
    const kit = kitDef(player.kit, ownSquad(state)?.id, isSkirmish(state));
    if (kit.secondary) return houndPanel(kit);
    const ladder = isSkirmish(state); // 3v3 对抗: the squad's rung says which gun, the kit only what else
    const primary = ladder ? SKIRMISH.ladder[0] : kit.primary;
    const weapon = itemDef(primary);
    const firstReserve = ladder ? kitReserve(ARSENAL.find((gun) => gun.id === primary).reserve) : null;
    const suppliesFor = (preset) => ladder ? preset.supplies.map((entry) =>
      itemDef(entry.id).kind === "ammo" ? { id: weapon.ammo, qty: firstReserve } : entry) : preset.supplies;
    const supplies = suppliesFor(kit);
    const armor = itemDef(kit.armor);
    const load = carriedLoad({ carry: [primary], armor: kit.armor, bag: supplies });
    const effects = weightEffects(load.load);
    return `
      <div class="lb-cards" role="listbox" aria-label="装备包">
        ${KITS.map((preset, index) => {
          const gun = ladder ? weapon : itemDef(preset.primary);
          const weight = carriedLoad({ carry: [ladder ? primary : preset.primary], armor: preset.armor, bag: suppliesFor(preset) }).load;
          return `<button class="lb-card${preset.id === kit.id ? " sel" : ""}" role="option" aria-selected="${preset.id === kit.id}" data-kit="${preset.id}">
            <i>0${index + 1}</i><b>${preset.name}包</b><span>${preset.code} · ${gun.class} · T${gun.tier}</span><em>${weight.toFixed(1)} kg</em><small>${gun.name} · ${itemDef(preset.armor).name}</small></button>`;
        }).join("")}
      </div>
      ${ladder ? `<p class="lb-note lb-note-hot">3v3 对抗里武器随小队等级发放，从 ${itemDef(SKIRMISH.ladder[0]).name} 起手，一路换到 ${itemDef(SKIRMISH.ladder[SKIRMISH.ladder.length - 1]).name}。装备包决定护甲、药品和投掷物。下方显示起手武器和备弹。</p>` : ""}
      ${ownSquad(state)?.id === "hounds" ? '<p class="lb-note">猎犬在大厅固定持展示枪。下方为本局起手武器。</p>' : ""}
      ${section(weapon.name, `<i style="color:${RARITY[weapon.rarity].color}">${TIER_NAMES[weapon.tier]}</i> // ${weapon.class}`, meters(weaponStats(primary, supplies.find((entry) => entry.id === weapon.ammo).qty)))}
      ${section("护甲与负重", "ARMOR · LOAD", `
        <dl class="lb-dl">
          <div><dt>护甲</dt><dd>${itemIcon(kit.armor)}${armor.name} · 减伤 ${Math.round(armor.reduction * 100)}% · 耐久 ${armor.durability}</dd></div>
          <div><dt>负重</dt><dd class="lb-load level-${effects.level}"><b class="ax-led">${load.load.toFixed(1)}</b> kg · ${effects.name}${effects.over > 0 ? ` · 移速 −${((1 - effects.speed) * 100).toFixed(1)}%` : ""}<small>${WEIGHT.free} kg 以内不减速</small></dd></div>
        </dl>`)}
      ${section("随包携带", "SUPPLIES", `<div class="lb-chips">${supplies.map((entry) => `<span>${itemIcon(entry.id)}${itemDef(entry.id).name} ×${entry.qty}</span>`).join("")}</div>
        ${ladder ? "" : `<p class="lb-note">${kit.description}</p>`}`)}
      ${ladder ? "" : `<p class="lb-note">装备包只有 T1–T2 武器和轻、中甲。T3–T4 武器、重甲和第二把枪只能在战区内拾取。</p>`}`;
  }

  function seatRow(state, squad, seat, index) {
    const human = seat.player && state.players[seat.player];
    const mine = seat.player === session.me;
    const admin = isAdmin(state, session.me);
    const target = `${squad.id}:${index}`;
    const mayMove = canMoveTo(state, session.me, squad.id);
    if (placing) {
      // an admin is seating somebody: every other seat is a destination
      const taken = seat.player === placing;
      const who = human ? escape(human.name) : `${BOUNTY.archetypes[seat.bot.archetype].name} · AI`;
      return `<div class="lb-seat${taken ? " placing" : human ? "" : " bot ready"}${human?.ready ? " ready" : ""}"><i class="lb-dot"></i><div class="lb-seat-id"><b>${who}</b><small>${taken ? "正在调度" : human ? "真人 · 调到这里会互换座位" : "AI 让位"}</small></div>
        ${taken ? '<button class="ax-btn ax-quiet" data-place="">取消</button>' : `<button class="ax-btn" data-move="${target}">调到这里</button>`}</div>`;
    }
    if (human) {
      const tags = [mine ? "你" : "真人", human.role === "admin" ? "管理员" : ""].filter(Boolean);
      return `<div class="lb-seat human${mine ? " me" : ""}${human.ready ? " ready" : ""}">
        <i class="lb-dot" title="${human.ready ? "已准备" : "未准备"}"></i>
        <div class="lb-seat-id"><b>${escape(human.name)}${tags.map((tag) => `<em${tag === "管理员" ? ' class="admin"' : ""}>${tag}</em>`).join("")}</b>
          <small>${CHARACTERS[human.character]?.name || ""} · ${packName(state, human, squad.id)} · ${human.ready ? "已准备" : "未准备"}</small></div>
        ${admin && !mine ? `<button class="ax-btn ax-quiet" data-place="${human.id}" title="把 ${escape(human.name)} 调到别的座位">调度</button>` : ""}
        ${mine || !mayMove ? "" : `<button class="ax-btn ax-quiet" data-move="${target}" title="和 ${escape(human.name)} 互换座位">换位</button>`}
      </div>`;
    }
    const bot = BOUNTY.archetypes[seat.bot.archetype];
    const editable = canEditBot(state, session.me, squad.id);
    return `<div class="lb-seat bot ready">
      <i class="lb-dot" title="AI 始终就绪"></i>
      <div class="lb-seat-id"><b>${bot.name}<em class="ai">AI</em></b>
        ${editable
          ? `<span class="lb-tune"><button data-bot-type="${target}" title="点一下换成下一种 AI 类型，装备包跟着换成该类型的默认包。当前：${bot.trait}">${bot.name} ↻</button><button data-bot-kit="${target}" title="点一下换成下一个装备包">${kitDef(seat.bot.kit, squad.id, isSkirmish(state)).name}包 ↻</button></span>`
          : `<small>${kitDef(seat.bot.kit, squad.id, isSkirmish(state)).name}包 · 始终就绪</small>`}</div>
      ${mayMove ? `<button class="ax-btn ax-quiet" data-move="${target}" title="坐到这个位置，AI 让位">坐这里</button>` : ""}
    </div>`;
  }

  function teamsPanel(state, player) {
    const admin = player.role === "admin";
    const own = ownSquad(state);
    const moving = placing && state.players[placing];
    return `
      <p class="lb-locked${state.settings.lockTeams && !admin ? "" : " open"}">${moving
        ? `正在调度 <b>${escape(moving.name)}</b>：选一个座位，或按 Esc 取消。`
        : state.settings.lockTeams
          ? admin ? "阵营已锁定：玩家不能自己换边，由你调度。" : "阵营已锁定：换阵营请找管理员，同阵营内可以换位。"
          : admin ? "点“调度”把玩家放到任意座位；碰到真人就互换。" : "点“坐这里”换阵营或换位，碰到真人就互换。"}</p>
      ${state.squads.map((squad) => `<section class="lb-team${squad === own ? " own" : ""}" data-squad="${squad.id}" style="--squad:${colourOf(state, squad)}">
        <h3><b>${squad.name}</b><span>${squad.callsign}</span>${squad === own ? "<em>你的阵营</em>" : ""}</h3>
        ${squad.seats.map((seat, index) => seatRow(state, squad, seat, index)).join("")}
      </section>`).join("")}
      <p class="lb-note">空位由 AI 补齐。你可以调整自己阵营里 AI 的类型和装备包${admin ? "，管理员可以调整所有 AI" : ""}：点一下换成下一种，换类型时装备包跟着换成该类型的默认包。先锋冲在前面，哨兵隔着 25–45 米架枪，秃鹫贴着侧翼打。</p>`;
  }

  function briefPanel(state) {
    if (isSkirmish(state)) {
      const brief = skirmishBrief(state.settings);
      return `
      ${section("3v3 对抗", `${arenaDef(brief.arena).code} · ${brief.guns.length} GUNS`, `
        <ol class="lb-timeline" aria-label="一局的流程">
          ${brief.timeline.map((step, index) => `<li${index === 1 ? ' class="hot"' : ""}><b>${step.t}</b><span>${step.d}</span></li>`).join("")}
        </ol>`)}
      <div class="lb-stakes">
        <div class="pos"><b>获胜</b><p>你的小队先用最后一把 ${brief.guns[brief.guns.length - 1].name} 完成击杀。</p></div>
        <div class="neg"><b>失败</b><p>对面先做到。阵亡不出局：${SKIRMISH.respawnSeconds} 秒后在战场一端重新部署，等待时视角倒在原地，屏幕上有重新部署倒计时；结算在整局结束后。</p></div>
        <div class="draw"><b>平局</b><p>${mmss(SKIRMISH.matchSeconds)} 到时，双方武器等级和本级击杀都相同。</p></div>
      </div>
      <p class="lb-note">升级顺序：${brief.guns.map((gun) => gun.name).join(" → ")}。</p>
      <p class="lb-note">战场：${brief.arenaName}（${brief.arenaLine}）。没有守军、精英、Boss、赏金和搜刮，也不开背包：装备包只决定护甲和补给，武器随小队等级发放。没有倒地和救援。不能伤害队友。</p>`;
    }
    // A hunt is not explained, here or anywhere: working it out is the game.
    return section("赏金撤离", "BOUNTY EXTRACTION", `<p class="lb-hunt">${HUNT_LINE}</p>`);
  }

  // The identity panel owns the explicit logout action.
  function identityPanel(state, player) {
    const own = ownSquad(state), at = seatOf(state, session.me);
    const record = session.record || { wins: 0, matches: 0, kills: 0 };
    return `
      <div class="lb-id" style="--squad:${own ? colourOf(state, own) : "var(--ax-paper)"}"><span>CALLSIGN // 代号</span><b>${escape(player.name)}</b><em class="${player.role}">${player.role === "admin" ? "管理员" : "玩家"}</em></div>
      <dl class="lb-dl">
        <div><dt>阵营</dt><dd>${own ? `${own.name} · ${own.callsign} · ${at.seat + 1} 号位` : "—"}</dd></div>
        <div><dt>配置</dt><dd>${(CHARACTERS[player.character] || CHARACTERS.warden).name} · ${packName(state, player, own?.id)}</dd></div>
        <div><dt>本次战绩</dt><dd>${record.wins} 胜 / ${record.matches} 场 · 击杀 ${record.kills || 0}</dd></div>
      </dl>
      <p class="lb-note">不存档：代号、配置和战绩只在这次打开页面时有效。代号在进入时确定，要换代号就退出登录再进。</p>
      <div class="lb-rows">
        <button class="lb-row danger" data-act="logout">${railIcon("identity")}<b>退出登录</b><small>离开房间，座位交给 AI，战绩清零</small></button>
      </div>`;
  }

  function sysPanel(state) {
    const people = humans(state);
    const full = menus.lobby.fullscreen;
    return `
      <dl class="lb-sysdata">
        <div><dt>已准备</dt><dd>${people.filter((entry) => entry.ready).length}/${people.length}</dd></div>
        <div><dt>房间人数</dt><dd>${people.length}/${ROOM.maxHumans}</dd></div>
        <div><dt>展示模型</dt><dd>${weaponFailed ? "失败" : `${data}%`}</dd></div>
        <div><dt>主音量</dt><dd>${Math.round(menus.lobby.volume * 100)}%</dd></div>
      </dl>
      <div class="lb-rows">
        ${SYSTEM.map((entry) => `<button class="lb-row" data-nav="${entry.id}">${railIcon(entry.id)}<b>${entry.name}</b><small>${{ settings: "画质、灵敏度、音量、视野", controls: "键位和地图标记", identity: "代号、战绩、退出登录" }[entry.id]}</small></button>`).join("")}
        ${full ? `<button class="lb-row" data-act="fullscreen">${railIcon("full")}<b>${full === "on" ? "退出全屏" : "进入全屏"}</b><small>${full === "on" ? "回到窗口" : "铺满整个屏幕"}</small></button>` : ""}
      </div>`;
  }

  // An open popover covers this many pixels of the stage: the figures and the ground make room.
  function cover(pixels) {
    const width = pins.clientWidth || 1;
    root.style.setProperty("--inset", `${pixels}px`);
    root.style.setProperty("--free", ((width - pixels) / width).toFixed(4));
    stage.setInset(pixels);
  }

  // A popover hangs from what opened it, and moves up as far as it must to fit.
  function place(layer) {
    const { element, entry } = layer;
    const from = top.offsetHeight + GAP, to = root.clientHeight - foot.offsetHeight - GAP;
    element.style.maxHeight = `${to - from}px`;
    let y = 0;
    for (let node = rail.querySelector(`[data-nav="${entry.id}"]`); node && node !== root; node = node.offsetParent) y += node.offsetTop;
    element.style.top = `${Math.max(from, Math.min(y, to - element.offsetHeight))}px`;
    markMore(layer);
  }

  const CONTENT = {
    room: (state, player) => roomPanel(state, player),
    operator: (state, player) => operatorPanel(player, state),
    teams: (state, player) => teamsPanel(state, player),
    kit: (state, player) => kitPanel(player, state),
    brief: (state) => briefPanel(state),
    identity: (state, player) => identityPanel(state, player),
    sys: (state) => sysPanel(state),
  };
  const CAPTION = {
    room: (state) => `ROOM // ${humans(state).length} 名真人`,
    settings: () => "SETTINGS // 保存在本机",
    controls: () => "CONTROLS // 键盘和鼠标",
  };

  function renderLayer(state, player) {
    root.dataset.panel = panel || "none";
    const layer = layers.get(panel);
    if (layer) {
      patch(layer.code, CAPTION[panel] ? CAPTION[panel](state) : layer.entry.code);
      if (panel === "kit") {
        const title = ownSquad(state)?.id === "hounds" && !isSkirmish(state) ? "出击补给" : layer.entry.name;
        layer.element.querySelector("h2").textContent = title;
        layer.element.setAttribute("aria-label", title);
        layer.element.querySelector(".lb-close").setAttribute("aria-label", "收起" + title);
      }
      if (CONTENT[panel]) patch(layer.body, CONTENT[panel](state, player));
      place(layer);
    }
    // (a wide one on a small screen may stand over the edge of the ground: six figures need the room)
    cover(layer ? Math.min(layer.element.offsetWidth + GAP, pins.clientWidth * 0.3) : 0);
  }

  // The mode dresses the lobby: its colour, the light on the portrait and the ground behind it.
  function dress(mode, now) {
    root.dataset.look = mode;
    stage.setMood(mode, now);
  }
  // Every page in the room sees the change in its own room state, so every player gets the shift.
  function renderMode(state) {
    const mode = state.settings.mode;
    if (mode === look) return;
    if (look === null || (!settled && dressedFor !== session.me)) {
      look = mode;
      dress(mode, true);
    } else if (settled && !covered) {
      look = mode;
      const def = MODES.find((entry) => entry.id === mode) || MODES[0];
      const facts = mode === "skirmish"
        ? [arenaDef(state.settings.arena).name, `${SKIRMISH.ladder.length} 把武器`, `每级 ${state.settings.killsPerLevel} 杀`]
        : [];
      cues.cue("mode");
      shift.play({ ...def, facts }, () => dress(mode));
    }
  }

  function render() {
    const state = room();
    const player = me();
    if (!state || !player) return;
    if (placing && !state.players[placing]) placing = null;
    root.dataset.role = player.role;
    const own = ownSquad(state);
    root.dataset.own = own?.id || "";
    root.style.setProperty("--on-squad", squadInk(own?.id));
    root.style.setProperty("--own", own ? colourOf(state, own) : "var(--ax-paper)");
    renderTop(state, player);
    renderRail(state, player);
    renderPortrait(state);
    renderFoot(state, player);
    renderLayer(state, player);
    renderMode(state);
    if (settled && !covered) echo.tell(session.me, lastLeft(player));
  }
  // The last hunt this player's squad left early: this page saw it happen, or the room says so (it does
  // once that match is over for everybody, and also to somebody who did not make it out).
  const lastLeft = (player) => [session.out, player.out].filter(Boolean).sort((a, b) => b.match - a.match)[0] || null;

  // Count a seat once its body and showcase weapon are mounted.
  let data = 0, weaponFailed = false;
  const dataState = () => weaponFailed ? "failed" : data >= 100 ? "ready" : "loading";
  function dataText() {
    if (weaponFailed) return "展示模型 加载失败";
    return data >= 100 ? "展示模型 就绪" : `展示模型 ${String(data).padStart(2, "0")}%`;
  }
  function setData(fraction, failed) {
    const next = Math.round(fraction * 100);
    if (next === data && weaponFailed === failed) return;
    data = next;
    weaponFailed = failed;
    if (open && panel === "sys") render();
    const node = foot.querySelector(".lb-data");
    if (!node) return;
    node.textContent = dataText();
    node.dataset.state = dataState();
  }

  function say(text) {
    notice = text || "";
    clearTimeout(noticeTimer);
    if (notice) noticeTimer = setTimeout(() => { notice = ""; open && render(); }, 2600);
    render();
  }

  async function act(action) {
    const result = await session.send(action);
    if (!result.ok && result.error) say(result.error);
    return result;
  }

  // Open a popover, or close the open one (its own name again, or none).
  function show(id) {
    const from = panel;
    const to = LAYER_IDS.includes(id) && id !== panel ? id : null;
    if (to !== "teams") placing = null;
    if (to === from) return;
    panel = to;
    if (to === "settings") menus.lobby.sync();
    if (to) layers.get(to).body.scrollTop = 0;
    render();
    layers.get(from)?.fly.set(false);
    layers.get(to)?.fly.set(true);
    cues.state("lobby.layer", to, to ? "open" : "close");
    if (to) layers.get(to).body.querySelector("button:not([disabled]), input")?.focus({ preventScroll: true });
    else rail.querySelector(`[data-nav="${from}"]`)?.focus({ preventScroll: true });
  }

  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button) || button.disabled) return;
    cues.cue("click"); // what comes of it may say more
    const state = room(), player = me();
    if (button.dataset.echo !== undefined) return echo.close();
    if (!state || !player) return;
    const { nav, kit, runner, move, place, botType, botKit, kick, seat, act: what, mode, arena, kills } = button.dataset;
    const seatAt = (value) => {
      const [squad, index] = value.split(":");
      const entry = state.squads.find((item) => item.id === squad)?.seats[Number(index)];
      return { squad, seat: Number(index), entry };
    };
    if (nav !== undefined) show(nav);
    else if (menus.lobby.press(button)) return;
    else if (kit) {
      if (kit !== player.kit) cues.cue("pick");
      act({ type: "setLoadout", kit });
    } else if (runner) {
      if (runner !== player.character) cues.cue("pick");
      act({ type: "setLoadout", character: runner });
    }
    else if (mode) act({ type: "setSettings", mode });
    else if (arena) act({ type: "setSettings", arena });
    else if (kills) act({ type: "setSettings", killsPerLevel: Number(kills) });
    else if ("lock" in button.dataset) act({ type: "setSettings", lockTeams: !state.settings.lockTeams });
    else if (kick) act({ type: "kick", player: kick });
    else if (place !== undefined) {
      placing = place || null;
      render();
    } else if (move) {
      const at = seatAt(move);
      if (placing) {
        const who = placing;
        placing = null;
        act({ type: "assign", player: who, squad: at.squad, seat: at.seat }).then(() => open && render());
      } else act({ type: "move", squad: at.squad, seat: at.seat });
    } else if (botType) {
      const at = seatAt(botType);
      act({ type: "setBot", squad: at.squad, seat: at.seat, archetype: next(ARCHETYPE_IDS, at.entry.bot.archetype) });
    } else if (botKit) {
      const at = seatAt(botKit);
      act({ type: "setBot", squad: at.squad, seat: at.seat, kit: next(KIT_IDS, at.entry.bot.kit) });
    } else if (seat) {
      // a figure's caption: your own opens the operator, any other the teams
      const to = seatAt(seat).entry?.player === session.me ? "operator" : "teams";
      if (panel !== to) show(to);
    } else if (what === "ready") {
      cues.cue(player.ready ? "unready" : "ready");
      act({ type: "setReady", ready: !player.ready });
    } else if (what === "logout") menus.lobby.logout();
  });
  // On the window, not the lobby element: the focus may be anywhere, or nowhere.
  window.addEventListener("keydown", (event) => {
    if (!open || root.hidden || covered) return;
    if (event.target instanceof Element && !root.contains(event.target) && event.target.closest("input, textarea, select")) return;
    if (echo.isOpen) {
      if (event.code === "Tab") event.preventDefault(); // it has one button, and the lobby waits
      if (event.code !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      cues.cue("click");
      return echo.close();
    }
    if (event.code === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      if (event.repeat) return;
      if (placing) {
        placing = null;
        render();
      } else if (panel) show(null);
      else show("sys");
      return;
    }
    const digit = /^Digit([1-5])$/.exec(event.code);
    if (digit && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.stopPropagation();
      event.preventDefault();
      show(STRIPS[Number(digit[1]) - 1].id);
    }
  }, true);
  // A popover scrolls; a strip at its foot says so while there is more below.
  function markMore({ element, body }) {
    element.classList.toggle("more", body.scrollHeight - body.scrollTop - body.clientHeight > 8);
  }
  for (const layer of layers.values()) layer.body.addEventListener("scroll", () => markMore(layer), { passive: true });
  window.addEventListener("resize", () => open && render());
  document.addEventListener("fullscreenchange", () => open && render());

  let settling = 0;
  const api = {
    get isOpen() { return open; },
    // Ahead of the lobby, from the title: its models are downloaded, then decoded and put on the
    // GPU at leisure with a room of bots, which has every suit and gun in it. The login then has
    // little left to wait for.
    fetch: () => fetchSquad(),
    async warm() {
      await decodeSquad();
      if (open || me()) return; // somebody is in already: prepare() has taken over
      renderPortrait(createRoom());
      await stage.prime(window.innerWidth, window.innerHeight, 80).catch((error) => console.warn("[lobby] stage not warmed", error));
    },
    // The player is in the room and still looks at the title: get the portrait ready to be there
    // in the lobby's first frame. report(0..1) while it takes. It never holds anybody longer than
    // PORTRAIT_WAIT; whoever is late then appears in the lobby when they are ready.
    async prepare(report = () => {}) {
      if (open || !me()) return;
      let leave = null, share = 0;
      const gone = new Promise((resolve) => { leave = resolve; }), late = setTimeout(leave, PORTRAIT_WAIT);
      // The downloads are most of it; the last stretch is decoding, dressing and the first frame.
      const tell = () => {
        if (!me()) return leave(); // the room went away meanwhile
        report((share = Math.max(share, 0.9 * squadProgress() + 0.1 * (data / 100))));
      };
      const beat = setInterval(tell, 100);
      try {
        fetchSquad({ now: true });
        renderPortrait(room());
        await Promise.race([stage.prime(window.innerWidth, window.innerHeight), gone]);
      } catch (error) {
        console.warn("[lobby] portrait not ready ahead of time", error);
      } finally {
        clearInterval(beat);
        clearTimeout(late);
      }
    },
    open(to = null) {
      if (!me()) return;
      open = true;
      panel = LAYER_IDS.includes(to) ? to : null;
      placing = null;
      settled = false;
      if (dressedFor !== session.me) look = null;
      root.hidden = false;
      root.classList.add("lb-enter", "lb-hold");
      setTimeout(() => root.classList.remove("lb-hold"), 150);
      setTimeout(() => root.classList.remove("lb-enter"), 1400);
      context.renderHold = true;
      context.events.emit("music:scene", { scene: "prep" });
      stage.start();
      idle.start();
      render();
      cues.forget("lobby.");
      cues.state("lobby.layer", panel);
      for (const [id, layer] of layers) layer.fly.set(id === panel, { now: true });
      clearTimeout(settling);
      settling = setTimeout(() => {
        dressedFor = session.me;
        settled = true;
        if (open) render(); // the mode may have changed while the lobby was away
      }, 600);
      menus && menus.show("none");
      context.input.setGameplay && context.input.setGameplay(false);
      setTimeout(() => {
        try {
          root.querySelector(".lb-ready")?.focus({ preventScroll: true });
        } catch {}
      }, 30);
    },
    // The deployment sequence covers the lobby while it counts down: nothing is drawn under it,
    // and everything comes back if the count is called off.
    cover(on) {
      const was = covered;
      covered = Boolean(on) && open;
      if (!open) return;
      if (on) echo.close();
      if (on) stage.stop();
      else {
        if (was) cues.cue("unready"); // called off, by whoever: Esc on the countdown says nothing itself
        stage.start();
        render();
      }
    },
    // Leave the screen without navigating: a deployment takes over.
    hide() {
      open = false;
      covered = false;
      echo.close();
      root.hidden = true;
      context.renderHold = false;
      clearTimeout(settling);
      settled = false;
      if (shift.playing) {
        shift.stop();
        dress(look, true);
      }
      idle.stop();
      stage.stop();
    },
    // The room changed (any client's action): redraw if showing.
    refresh() {
      if (open) render();
    },
    // A line on the status row for a few seconds (a deployment that could not go ahead).
    say,
    get weaponProgress() { return data / 100; },
    idle, // idle.play("data" | "edge" | "slip"): one of the idle effects, now
  };
  return api;
}
