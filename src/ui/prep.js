// The lobby. The group portrait of both squads (src/ui/squad-stage.js) is the screen; a rail on the
// left opens one side panel at a time over it (room settings, operator, teams, weapon kit, brief)
// and the portrait slides over instead of going away. The ready button is the only way into a
// raid: it starts by itself once every human in the room is ready.
//
// Reads nothing but the room it is given and writes nothing but room actions through `send`:
// it works the same over the local transport and over a network one. What a player may change is
// the room's decision (src/net/room.js); this screen only hides what would be refused.
import { itemDef, RARITY, TIER_NAMES } from "../raid/items.js";
import { carriedLoad, weightEffects, WEIGHT } from "../raid/weight.js";
import { CHARACTERS } from "../raid/characters.js";
import { KITS, kitDef, kitReserve } from "../raid/kits.js";
import { BOUNTY, BOUNTY_NAMES } from "../match/bounty-config.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { OPERATOR_STYLES } from "../enemies/operator-mesh.js";
import { ROOM, canEditBot, canMoveTo, humans, isAdmin, seatOf } from "../net/room.js";
import { MODES, SKIRMISH, arenaDef, killsToWin } from "../match/skirmish-config.js";
import { skirmishBrief } from "../match/skirmish-view.js";
import { createSquadStage } from "./squad-stage.js";
import { squadColour } from "./squad-colours.js";

const ICON = {
  lobby: '<path d="M3 20h18M5 20V9l7-5 7 5v11M10 20v-6h4v6"/>',
  room: '<path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
  operator: '<circle cx="12" cy="7" r="3.2"/><path d="M5 21v-3.5A4.5 4.5 0 0 1 9.5 13h5a4.5 4.5 0 0 1 4.5 4.5V21"/>',
  teams: '<path d="M3 5h7v14H3zM14 5h7v14h-7zM12 3v18"/>',
  kit: '<path d="M2 10h14l2-2h4v4h-3l-2 3h-5l-1 4H7l1-4H2z"/>',
  brief: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/>',
  back: '<path d="M10 6l-6 6 6 6M4 12h16"/>',
};
const icon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg>`;

const NAV = [
  { id: "room", name: "房间设置", code: "ROOM" },
  { id: "operator", name: "角色选择", code: "OPERATOR" },
  { id: "teams", name: "阵营管理", code: "TEAMS" },
  { id: "kit", name: "武器配置", code: "KIT" },
  { id: "brief", name: "任务简报", code: "BRIEF" },
];
const PANEL_IDS = NAV.map((entry) => entry.id);

const RUNNER_NOTES = {
  warden: { code: "WARDEN", role: "生存", skill: "立即恢复 34 点生命。" },
  ghost: { code: "GHOST", role: "侦察", skill: "标记 48 米内的敌人 4 秒。" },
  quartermaster: { code: "QUARTERMASTER", role: "补给", skill: "为当前武器补充半包备弹。" },
};
// Which body a bot seat shows.

const STAT_MAX = { damage: 152, rpm: 1080, range: 80, mag: 32, handling: 0.4 };
const ARCHETYPE_IDS = Object.keys(BOUNTY.archetypes);
const KIT_IDS = KITS.map((kit) => kit.id);
const mmss = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const next = (list, current) => list[(list.indexOf(current) + 1) % list.length];
const colourOf = (state, squad) => squadColour(squad.id);
// A human wears the chosen class, a bot the look of its archetype: both are body styles.
const lookOf = (id) => (OPERATOR_STYLES[id] ? id : "vanguard");

function weaponStats(id) {
  const def = ARSENAL.find((entry) => entry.id === id);
  if (!def) return [];
  const pellets = def.pellets || 1;
  return [
    { name: "伤害", value: pellets > 1 ? `${def.damage}×${pellets}` : String(def.damage), ratio: (def.damage * pellets) / STAT_MAX.damage },
    { name: "射速", value: `${def.rpm} RPM`, ratio: def.rpm / STAT_MAX.rpm },
    { name: "有效射程", value: `${def.falloff.start} m`, ratio: def.falloff.start / STAT_MAX.range },
    { name: "弹匣 + 备弹", value: `${def.magSize} + ${kitReserve(def.reserve)} 发`, ratio: def.magSize / STAT_MAX.mag },
    { name: "抵肩", value: `${def.adsTime.toFixed(2)} s`, ratio: 1 - def.adsTime / STAT_MAX.handling },
  ];
}
const meters = (bars) => `<dl class="lb-meters">${bars.map((bar) => `<div><dt>${bar.name}</dt><dd><i style="--v:${Math.max(0.04, Math.min(1, bar.ratio)).toFixed(2)}"></i></dd><b>${bar.value}</b></div>`).join("")}</dl>`;
const section = (title, code, body, extra = "") => `<section class="lb-sec${extra}"><h3><b>${title}</b><span>${code}</span></h3>${body}</section>`;

// session: { room, me, record, send(action) -> Promise<{ ok, error }> }
export function createPrepUI(context, { session, onBack, menus }) {
  const root = document.createElement("div");
  root.className = "lb";
  root.hidden = true;
  root.dataset.panel = "none";
  root.innerHTML = `
    <div class="lb-back">
      <div class="lb-back-in">
        <div class="lb-side a"><div class="lb-squad"></div><span class="lb-word" aria-hidden="true"></span></div>
        <div class="lb-side b"><div class="lb-squad"></div><span class="lb-word" aria-hidden="true"></span></div>
        <div class="lb-versus" aria-hidden="true"><b>3</b><i>VS</i><b>3</b></div>
      </div>
      <i class="ax-reg tr"></i><i class="ax-reg br"></i>
    </div>
    <div class="lb-stage"><div class="lb-pins"></div></div>
    <header class="lb-top"></header>
    <nav class="lb-rail" aria-label="大厅导航"></nav>
    <aside class="lb-panel" aria-hidden="true"><header class="lb-panel-h"></header><div class="lb-panel-b"></div></aside>
    <footer class="lb-foot"></footer>`;
  document.getElementById("ui").appendChild(root);
  const part = (name) => root.querySelector(name);
  const top = part(".lb-top"), rail = part(".lb-rail"), aside = part(".lb-panel"), panelHead = part(".lb-panel-h"),
    panelBody = part(".lb-panel-b"), foot = part(".lb-foot"), pins = part(".lb-pins"), sides = root.querySelectorAll(".lb-side");
  const stage = createSquadStage(setData);
  part(".lb-stage").prepend(stage.canvas);
  const plates = new Map(); // "squad:seat" -> pin element
  stage.bind(plates, pins);

  let open = false;
  let covered = false; // the deployment sequence is over the lobby: no keys, no drawing
  let panel = null; // which side panel shows, or null: the lobby alone
  let placing = null; // admin: the player being moved to another seat
  let notice = "";
  let noticeTimer = 0;

  const room = () => session.room;
  const me = () => room()?.players[session.me] || null;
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
      side.lastElementChild.textContent = squad.callsign;
      side.firstElementChild.innerHTML = `<b>${squad.name}</b>${own ? "<em>你的阵营</em>" : ""}<small>真人 ${people} · AI ${squad.seats.length - people}</small>`;

      squad.seats.forEach((seat, index) => {
        const key = `${squad.id}:${index}`;
        const human = seat.player && state.players[seat.player];
        const mine = seat.player === session.me;
        const kit = kitDef(human ? human.kit : seat.bot.kit);
        const ready = human ? human.ready : true;
        const plate = pin(key, "lb-plate");
        plate.style.setProperty("--squad", colour);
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
        plate.innerHTML = `<span class="lb-plate-tags">${tags}</span><b>${name}</b><small>${look} · ${kit.name}包</small><i class="lb-led">${ready ? "READY" : "STANDBY"}</i>`;
        slots.push({
          key, team, seat: index, color: colour, ready, me: mine, own,
          style: lookOf(human ? human.character : seat.bot.archetype),
          weapon: kit.primary,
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
    top.innerHTML = `
      <div class="lb-slab${changed ? " swap" : ""}" data-squad="${own ? own.id : ""}" style="--squad:${own ? colourOf(state, own) : "var(--ax-paper)"}">
        <b class="lb-slab-n ax-dots">${own ? own.callsign : "—"}</b>
        <div><em>YOUR SQUAD // 你的阵营</em><strong>${own ? own.name : "—"}</strong></div>
      </div>
      <dl class="lb-facts">
        <div><dt>模式</dt><dd>${modeLabel(state)}</dd></div>
        ${isSkirmish(state)
          ? `<div><dt>战场 · 赛制</dt><dd>${arenaDef(state.settings.arena).name} · ${SKIRMISH.ladder.length} 把武器 · 每级 ${state.settings.killsPerLevel} 杀</dd></div>`
          : `<div><dt>对局时长</dt><dd class="ax-led">${mmss(state.settings.matchMinutes * 60)}</dd></div>`}
        <div><dt>真人玩家</dt><dd class="ax-led">${people.length}<small> / ${ROOM.maxHumans}</small></dd></div>
        <div><dt>阵营</dt><dd>${state.settings.lockTeams ? "已锁定" : "自由换边"}</dd></div>
      </dl>
      <div class="lb-me" data-role="${player.role}"><span>${admin ? "ADMIN // 管理员" : "PLAYER // 玩家"}</span><b>${escape(player.name)}</b><small>本次战绩 ${record.wins} 胜 / ${record.matches} 场</small></div>`;
  }

  function renderRail() {
    rail.innerHTML = `
      <div class="lb-brand"><b>LKDN</b><span>封锁区</span></div>
      <button class="lb-nav${panel ? "" : " on"}" data-nav="lobby" ${panel ? "" : 'aria-current="page"'}><i>00</i>${icon("lobby")}<b>大厅</b></button>
      ${NAV.map((entry, index) => `<button class="lb-nav${panel === entry.id ? " on" : ""}" data-nav="${entry.id}" aria-expanded="${panel === entry.id}" aria-controls="lb-panel" title="${entry.name}（${index + 1}）"><i>0${index + 1}</i>${icon(entry.id)}<b>${entry.name}</b></button>`).join("")}
      <span class="lb-rail-gap"></span>
      <button class="lb-nav lb-nav-back" data-act="back" title="回到主菜单（Esc）">${icon("back")}<b>主菜单</b></button>`;
  }

  function renderFoot(state, player) {
    const people = humans(state);
    const readyCount = people.filter((entry) => entry.ready).length;
    const character = CHARACTERS[player.character] || CHARACTERS.warden;
    const kit = kitDef(player.kit);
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
    foot.innerHTML = `
      <div class="lb-loadout"><span>本局配置<i class="lb-data" data-state="${dataState()}">${dataText()}</i></span><b>${character.name} · ${kit.name}包</b><em>${own ? `${own.name}阵营 · ${isSkirmish(state) ? `武器随等级发放 · 起手 ${itemDef(SKIRMISH.ladder[0]).name}` : itemDef(kit.primary).name}` : ""}</em></div>
      <p class="lb-status${notice ? " warn" : ""}" role="status">${notice ? escape(notice) : status}</p>
      <button class="ax-btn ax-primary lb-ready${player.ready && !launching ? " is-ready" : ""}" data-act="ready" aria-pressed="${player.ready}"${launching ? " disabled" : ""}>
        <b>${label}</b><span>${sub}</span>
        <i class="lb-ready-seg" aria-hidden="true">${people.map((entry) => `<s${entry.ready ? ' class="on"' : ""}></s>`).join("")}</i></button>`;
  }

  // ------------------------------------------------------------------ side panels

  function roomPanel(state, player) {
    const admin = player.role === "admin";
    const people = humans(state);
    const off = admin ? "" : " disabled";
    return `
      ${admin ? "" : '<p class="lb-locked">房间设置由管理员调整，你可以在这里查看。要自己调整：回主菜单退出登录，再从“管理员入口”进入。</p>'}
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
        <p class="lb-note">武器共 ${SKIRMISH.ladder.length} 把，小队每击杀 ${state.settings.killsPerLevel} 人全队换下一把，共需 ${killsToWin(state.settings.killsPerLevel)} 次击杀。一局最长 ${mmss(SKIRMISH.matchSeconds)}，上面的对局时长设置在这个模式里不生效。</p>`)}` : `
      ${section("对局时长", "MATCH LENGTH", `
        <div class="lb-seg" role="radiogroup" aria-label="对局时长">
          ${ROOM.matchMinutes.map((minutes) => `<button role="radio" aria-checked="${minutes === state.settings.matchMinutes}" data-minutes="${minutes}"${off}><b class="ax-led">${minutes}</b><span>分钟</span></button>`).join("")}
        </div>
        <p class="lb-note">到时没有队伍带着赏金撤出，这一局记为流局。改动时长后所有人需要重新准备。</p>`)}`}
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

  function operatorPanel(player) {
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
      <p class="lb-note">干员只决定技能和外观。武器、护甲和补给在“武器配置”里选。</p>`;
  }

  function kitPanel(player, state) {
    const kit = kitDef(player.kit);
    const ladder = isSkirmish(state); // 3v3 对抗: the squad's rung says which gun, the kit only what else
    const weapon = itemDef(kit.primary);
    const armor = itemDef(kit.armor);
    const load = carriedLoad({ carry: [kit.primary], armor: kit.armor, bag: kit.supplies });
    const effects = weightEffects(load.load);
    return `
      <div class="lb-cards" role="listbox" aria-label="装备包">
        ${KITS.map((preset, index) => {
          const gun = itemDef(preset.primary);
          const weight = carriedLoad({ carry: [preset.primary], armor: preset.armor, bag: preset.supplies }).load;
          return `<button class="lb-card${preset.id === kit.id ? " sel" : ""}" role="option" aria-selected="${preset.id === kit.id}" data-kit="${preset.id}">
            <i>0${index + 1}</i><b>${preset.name}包</b><span>${preset.code} · ${gun.class} · T${gun.tier}</span><em>${weight.toFixed(1)} kg</em><small>${gun.name} · ${itemDef(preset.armor).name}</small></button>`;
        }).join("")}
      </div>
      ${ladder ? `<p class="lb-note lb-note-hot">3v3 对抗里武器随小队等级发放，从 ${itemDef(SKIRMISH.ladder[0]).name} 起手，一路换到 ${itemDef(SKIRMISH.ladder[SKIRMISH.ladder.length - 1]).name}。装备包在这个模式里只决定护甲和补给，下面这把枪不会带进场。</p>` : ""}
      ${section(weapon.name, `<i style="color:${RARITY[weapon.rarity].color}">${TIER_NAMES[weapon.tier]}</i> // ${weapon.class}`, meters(weaponStats(kit.primary)))}
      ${section("护甲与负重", "ARMOR · LOAD", `
        <dl class="lb-dl">
          <div><dt>护甲</dt><dd>${armor.name} · 减伤 ${Math.round(armor.reduction * 100)}% · 耐久 ${armor.durability}</dd></div>
          <div><dt>负重</dt><dd class="lb-load level-${effects.level}"><b class="ax-led">${load.load.toFixed(1)}</b> kg · ${effects.name}${effects.over > 0 ? ` · 移速 −${((1 - effects.speed) * 100).toFixed(1)}%` : ""}<small>${WEIGHT.free} kg 以内不减速</small></dd></div>
        </dl>`)}
      ${section("随包携带", "SUPPLIES", `<div class="lb-chips">${kit.supplies.map((entry) => `<span>${itemDef(entry.id).name} ×${entry.qty}</span>`).join("")}</div>
        <p class="lb-note">${kit.description}</p>`)}
      <p class="lb-note">装备包只有 T1–T2 武器和轻、中甲。T3–T4 武器和重甲要去高危区搜，或从精英小队身上拿；第二把枪只能在战区内拾取。</p>`;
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
          <small>${CHARACTERS[human.character]?.name || ""} · ${kitDef(human.kit).name}包 · ${human.ready ? "已准备" : "未准备"}</small></div>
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
          ? `<span class="lb-tune"><button data-bot-type="${target}" title="点一下换成下一种 AI 类型，装备包跟着换成该类型的默认包。当前：${bot.trait}">${bot.name} ↻</button><button data-bot-kit="${target}" title="点一下换成下一个装备包">${kitDef(seat.bot.kit).name}包 ↻</button></span>`
          : `<small>${kitDef(seat.bot.kit).name}包 · 始终就绪</small>`}</div>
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
      ${state.squads.map((squad) => `<section class="lb-team${squad === own ? " own" : ""}" style="--squad:${colourOf(state, squad)}">
        <h3><b>${squad.name}</b><span>${squad.callsign}</span>${squad === own ? "<em>你的阵营</em>" : ""}</h3>
        ${squad.seats.map((seat, index) => seatRow(state, squad, seat, index)).join("")}
      </section>`).join("")}
      <p class="lb-note">空位由 AI 补齐。你可以调整自己阵营里 AI 的类型和装备包${admin ? "，管理员可以调整所有 AI" : ""}：点一下换成下一种，换类型时装备包跟着换成该类型的默认包。先锋冲在前面，哨兵隔着 25–45 米架枪，秃鹫边走边搜。</p>`;
  }

  function briefPanel(state) {
    const { gate, elites, extraction, downed } = BOUNTY;
    if (isSkirmish(state)) {
      const brief = skirmishBrief(state.settings);
      return `
      ${section("3v3 对抗", `${brief.arena === "bunker" ? "BUNKER HALL" : "RELAY YARD"} · ${brief.guns.length} GUNS`, `
        <ol class="lb-timeline" aria-label="一局的流程">
          ${brief.timeline.map((step, index) => `<li${index === 1 ? ' class="hot"' : ""}><b>${step.t}</b><span>${step.d}</span></li>`).join("")}
        </ol>`)}
      <div class="lb-stakes">
        <div class="pos"><b>获胜</b><p>你的小队先用最后一把 ${brief.guns[brief.guns.length - 1].name} 完成击杀。</p></div>
        <div class="neg"><b>失败</b><p>对面先做到。阵亡不出局：${SKIRMISH.respawnSeconds} 秒后在战场一端重新部署，等待时看到的是阵亡报告。</p></div>
        <div class="draw"><b>平局</b><p>${mmss(SKIRMISH.matchSeconds)} 到时，双方武器等级和本级击杀都相同。</p></div>
      </div>
      <p class="lb-note">升级顺序：${brief.guns.map((gun) => gun.name).join(" → ")}。</p>
      <p class="lb-note">战场：${brief.arenaName}（${brief.arenaLine}）。没有守军、精英、Boss、密钥、赏金和搜刮，也不开背包：装备包只决定护甲和补给，武器随小队等级发放。没有倒地和救援。不能伤害队友。</p>`;
    }
    return `
      ${section("赏金撤离", "TWO SQUADS · ONE KEY · ONE BOUNTY", `
        <ol class="lb-timeline" aria-label="一局的流程">
          <li><b>插入</b><span>两支三人队从相距最远的两处进场</span></li>
          <li><b>夺钥</b><span>${elites.zones.length} 处精英据点里有 ${elites.keys} 把${BOUNTY_NAMES.key}，每处还掉一种全队特性。这一段没有任何播报</span></li>
          <li><b>开闸</b><span>把密钥插进任一地堡终端，${gate.openSeconds} 秒后所有入口同时打开，全图警报</span></li>
          <li><b>地下</b><span>击杀地下掩体的 Boss 掉${BOUNTY_NAMES.boss}，持有者每 ${BOUNTY.bounty.revealEvery} 秒在地图上现形</span></li>
          <li class="hot"><b>撤离</b><span>带着赏金从任意一个地堡出口冲回地面，在本队的地面撤离点站满 ${extraction.seconds} 秒。对面看不到你的撤离点</span></li>
        </ol>`)}
      <div class="lb-stakes">
        <div class="pos"><b>获胜</b><p>你或队友带着赏金撤出。先撤出的阵营获胜，对局立刻结束。</p></div>
        <div class="neg"><b>失败</b><p>对面先撤出，或你阵亡。倒地后 ${downed.bleedSeconds} 秒内队友可以救你，每局只有一次。</p></div>
        <div class="draw"><b>流局</b><p>${mmss(state.settings.matchMinutes * 60)} 到时没有队伍带着赏金撤出，不分胜负。</p></div>
      </div>
      <p class="lb-note">守军对两个阵营都开火。不存档：代号、干员和装备包只在这次打开页面时有效。</p>`;
  }

  // The open panel covers this many pixels of the stage: the figures and the ground make room.
  function cover(pixels) {
    const width = pins.clientWidth || 1;
    root.style.setProperty("--inset", `${pixels}px`);
    root.style.setProperty("--free", ((width - pixels) / width).toFixed(4));
    stage.setInset(pixels);
  }

  function renderPanel(state, player) {
    const entry = NAV.find((item) => item.id === panel);
    aside.setAttribute("aria-hidden", String(!entry));
    root.dataset.panel = entry ? entry.id : "none";
    cover(entry ? aside.offsetWidth : 0);
    if (!entry) return;
    const scroll = panelBody.dataset.for === entry.id ? panelBody.scrollTop : 0;
    panelHead.innerHTML = `<span>0${NAV.indexOf(entry) + 1} // ${entry.code}</span><h2>${entry.name}</h2><button class="lb-close" data-nav="lobby" aria-label="收起面板">×</button>`;
    panelBody.innerHTML = {
      room: () => roomPanel(state, player),
      operator: () => operatorPanel(player),
      teams: () => teamsPanel(state, player),
      kit: () => kitPanel(player, state),
      brief: () => briefPanel(state),
    }[entry.id]();
    panelBody.dataset.for = entry.id;
    panelBody.scrollTop = scroll;
    markMore();
  }

  function render() {
    const state = room();
    const player = me();
    if (!state || !player) return;
    if (placing && !state.players[placing]) placing = null;
    root.dataset.role = player.role;
    const own = ownSquad(state);
    root.style.setProperty("--own", own ? colourOf(state, own) : "var(--ax-paper)");
    renderTop(state, player);
    renderRail();
    renderPortrait(state);
    renderPanel(state, player);
    renderFoot(state, player);
  }

  // Progress counts visible kit weapons, including GLB decoding and mounting.
  let data = 0, weaponFailed = false;
  const dataState = () => weaponFailed ? "failed" : data >= 100 ? "ready" : "loading";
  function dataText() {
    if (weaponFailed) return "武器模型 加载失败";
    return data >= 100 ? "武器模型 就绪" : `武器模型 ${String(data).padStart(2, "0")}%`;
  }
  function setData(fraction, failed) {
    const next = Math.round(fraction * 100);
    if (next === data && weaponFailed === failed) return;
    data = next;
    weaponFailed = failed;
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

  function show(id) {
    const to = PANEL_IDS.includes(id) && id !== panel ? id : null;
    if (to !== "teams") placing = null;
    // a fresh open plays the panel's entrance; switching panels only swaps what is inside
    root.classList.toggle("lb-swap", Boolean(panel && to));
    panel = to;
    render();
    if (to) panelBody.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
    else rail.querySelector('[data-nav="lobby"]')?.focus({ preventScroll: true });
  }

  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button) || button.disabled) return;
    context.events.emit("ui:click", {});
    const state = room(), player = me();
    if (!state || !player) return;
    const { nav, kit, runner, move, place, botType, botKit, minutes, kick, seat, act: what, mode, arena, kills } = button.dataset;
    const seatAt = (value) => {
      const [squad, index] = value.split(":");
      const entry = state.squads.find((item) => item.id === squad)?.seats[Number(index)];
      return { squad, seat: Number(index), entry };
    };
    if (nav) show(nav);
    else if (kit) act({ type: "setLoadout", kit });
    else if (runner) act({ type: "setLoadout", character: runner });
    else if (minutes) act({ type: "setSettings", matchMinutes: Number(minutes) });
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
    } else if (what === "ready") act({ type: "setReady", ready: !player.ready });
    else if (what === "back") api.close();
  });
  root.addEventListener("mouseover", (event) => {
    const button = event.target.closest("button");
    if (button && event.relatedTarget && !button.contains(event.relatedTarget)) context.events.emit("ui:hover", {});
  });
  // On the window, not the lobby element: a re-render replaces the focused button and the focus
  // falls to the body, from where a key would never reach the lobby.
  window.addEventListener("keydown", (event) => {
    if (!open || root.hidden || covered) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    if (event.code === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      if (placing) {
        placing = null;
        render();
      } else if (panel) show(null);
      else api.close();
      return;
    }
    const digit = /^Digit([1-5])$/.exec(event.code);
    if (digit && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.stopPropagation();
      event.preventDefault();
      show(NAV[Number(digit[1]) - 1].id);
    }
  }, true);
  // The panel scrolls; a strip at its foot says so while there is more below.
  function markMore() {
    aside.classList.toggle("more", panelBody.scrollHeight - panelBody.scrollTop - panelBody.clientHeight > 8);
  }
  panelBody.addEventListener("scroll", markMore, { passive: true });
  window.addEventListener("resize", () => {
    if (!open) return;
    cover(panel ? aside.offsetWidth : 0);
    markMore();
  });

  const api = {
    get isOpen() { return open; },
    open(to = null) {
      if (!me()) return;
      open = true;
      panel = PANEL_IDS.includes(to) ? to : null;
      placing = null;
      root.hidden = false;
      root.classList.remove("lb-swap");
      root.classList.add("lb-enter", "lb-hold");
      setTimeout(() => root.classList.remove("lb-hold"), 150);
      setTimeout(() => root.classList.remove("lb-enter"), 1400);
      context.renderHold = true;
      context.events.emit("music:scene", { scene: "prep" });
      stage.start();
      render();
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
      covered = Boolean(on) && open;
      if (!open) return;
      if (on) stage.stop();
      else {
        stage.start();
        render();
      }
    },
    // Leave the screen without navigating: a deployment takes over.
    hide() {
      open = false;
      covered = false;
      root.hidden = true;
      context.renderHold = false;
      stage.stop();
    },
    // `onBack(hide)` leaves when and how the owner likes (behind a transition); it must call hide.
    close() {
      if (onBack) return onBack(() => api.hide());
      api.hide();
      menus && menus.show("title");
    },
    // The room changed (any client's action): redraw if showing.
    refresh() {
      if (open) render();
    },
    // A line on the status row for a few seconds (a deployment that could not go ahead).
    say,
    get weaponProgress() { return data / 100; },
  };
  return api;
}
