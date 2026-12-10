// The pre-raid screen. The loadout is the main view (operator, kit, weapon, armour, weight); the
// room is a sidebar beside it (three squads of two seats, who is human, who is ready, moving seats,
// tuning the bots in your squad). A brief tab explains the match. The ready button is the only way
// out: the raid starts by itself once every human in the room is ready.
//
// Reads nothing but the room it is given and writes nothing but room actions through `send`:
// it works the same over the local transport and over a network one.
import { itemDef, RARITY, TIER_NAMES } from "../raid/items.js";
import { carriedLoad, weightEffects, WEIGHT } from "../raid/weight.js";
import { CHARACTERS } from "../raid/characters.js";
import { KITS, kitDef } from "../raid/kits.js";
import { BOUNTY, BOUNTY_NAMES } from "../match/bounty-config.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { ROOM, canEditBot, humans, seatOf } from "../net/room.js";
import { createOperatorFigure } from "./operatorFigure.js";

const VIEWS = [
  { id: "loadout", name: "备战", code: "LOADOUT" },
  { id: "brief", name: "简报", code: "BRIEF" },
];

const RUNNER_NOTES = {
  warden: { code: "WARDEN", role: "生存", skill: "立即恢复 34 点生命。" },
  ghost: { code: "GHOST", role: "侦察", skill: "标记 48 米内的敌人 4 秒。" },
  quartermaster: { code: "QUARTERMASTER", role: "补给", skill: "为当前武器补充半包备弹。" },
};
const OPENING = { elite: "AI 开局直取最近的精英据点", loot: "AI 先搜物资，警报响了再下地" };

const STAT_MAX = { damage: 152, rpm: 1080, range: 80, mag: 32, handling: 0.4 };
const REG = '<i class="mx-reg tl"></i><i class="mx-reg tr"></i><i class="mx-reg bl"></i><i class="mx-reg br"></i>';
const ARCHETYPE_IDS = Object.keys(BOUNTY.archetypes);
const mmss = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const kitGear = (kit) => `${itemDef(kit.primary).name.split(" ")[0]} · ${itemDef(kit.armor).name}`;
const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const next = (list, current) => list[(list.indexOf(current) + 1) % list.length];

function weaponStats(id) {
  const def = ARSENAL.find((entry) => entry.id === id);
  if (!def) return [];
  const pellets = def.pellets || 1;
  return [
    { name: "伤害", value: pellets > 1 ? `${def.damage}×${pellets}` : String(def.damage), ratio: (def.damage * pellets) / STAT_MAX.damage },
    { name: "射速", value: `${def.rpm} RPM`, ratio: def.rpm / STAT_MAX.rpm },
    { name: "有效射程", value: `${def.falloff.start} m`, ratio: def.falloff.start / STAT_MAX.range },
    { name: "弹匣", value: `${def.magSize} 发`, ratio: def.magSize / STAT_MAX.mag },
    { name: "抵肩", value: `${def.adsTime.toFixed(2)} s`, ratio: 1 - def.adsTime / STAT_MAX.handling },
  ];
}
const meters = (bars, min = 0) => `<dl class="mx-meters">${bars.map((bar) => `<div><dt>${bar.name}</dt><dd><i style="--v:${Math.max(min, Math.min(1, bar.ratio)).toFixed(2)}"></i></dd><b>${bar.value}</b></div>`).join("")}</dl>`;

// session: { room, me, record, send(action) -> Promise<{ ok, error }> }
export function createPrepUI(context, { session, onBack, menus }) {
  const root = document.createElement("div");
  root.className = "mx-prep mx-roomscreen";
  root.hidden = true;
  document.getElementById("ui").appendChild(root);
  const figure = createOperatorFigure();
  let open = false;
  let view = "loadout";
  let notice = "";
  let noticeTimer = 0;

  const room = () => session.room;
  const me = () => room()?.players[session.me] || null;

  function loadoutView(player) {
    const def = CHARACTERS[player.character] || CHARACTERS.warden;
    const note = RUNNER_NOTES[player.character] || RUNNER_NOTES.warden;
    const kit = kitDef(player.kit);
    const weapon = itemDef(kit.primary);
    const armor = itemDef(kit.armor);
    const load = carriedLoad({ carry: [kit.primary], armor: kit.armor, bag: kit.supplies });
    const effects = weightEffects(load.load);
    const users = Object.values(BOUNTY.archetypes).filter((entry) => entry.kit === kit.id).map((entry) => entry.name);
    return `
      <section class="mx-kitroom" style="--runner:${def.color}">
        <div class="mx-col mx-pick">
          <div class="mx-col-h"><b>干员</b><span>RUNNER · 三选一</span></div>
          <div class="mx-pick-list" role="listbox" aria-label="选择干员">
            ${Object.entries(CHARACTERS).map(([id, item], index) => `<button class="mx-runner-card${id === player.character ? " sel" : ""}" role="option" aria-selected="${id === player.character}" data-runner="${id}" style="--runner:${item.color}">
              <i>0${index + 1}</i><b>${item.name}</b><span>${RUNNER_NOTES[id].code}</span><em>${RUNNER_NOTES[id].role} · ${item.skill}</em></button>`).join("")}
          </div>
          <div class="mx-col-h sub"><b>装备包</b><span>KIT · ${KITS.length} 选一</span></div>
          <div class="mx-pick-list" role="listbox" aria-label="装备包">
            ${KITS.map((preset) => `<button class="mx-kit${preset.id === kit.id ? " sel" : ""}" role="option" data-kit="${preset.id}" aria-selected="${preset.id === kit.id}">
              <span>${preset.code}</span><b>${preset.name}</b><em>${itemDef(preset.primary).class} · T${itemDef(preset.primary).tier}</em>
              <small>${kitGear(preset)} · ${carriedLoad({ carry: [preset.primary], armor: preset.armor, bag: preset.supplies }).load.toFixed(1)} kg</small></button>`).join("")}
          </div>
          <p class="mx-hint">装备包只有 T1–T2 武器和轻、中甲。T3–T4 武器和重甲要去高危区搜，或从精英小队身上拿。</p>
        </div>
        <div class="mx-col mx-focus">
          <div class="mx-runner-stage">
            <div class="mx-stage-ring" aria-hidden="true"></div>
            <div class="mx-figure-slot"></div>
            <div class="mx-runner-name"><span>${note.code} // ${note.role}</span><h2>${def.name}</h2></div>
          </div>
          <dl class="mx-skill-row">
            <div><dt>主动 <kbd>X</kbd></dt><dd>${def.skill}<small>${note.skill} 冷却 ${def.cooldown} 秒</small></dd></div>
            <div><dt>被动</dt><dd>${def.passiveText}</dd></div>
          </dl>
          <div class="mx-weapon">
            <div class="mx-weapon-id"><span style="color:${RARITY[weapon.rarity].color}">${TIER_NAMES[weapon.tier]} // ${weapon.class}</span><h3>${weapon.name}</h3><small>主武器 · 第二把只能在战区内拾取</small></div>
            ${meters(weaponStats(kit.primary), 0.04)}
          </div>
        </div>
        <div class="mx-col mx-kit-side">
          <div class="mx-col-h"><b>护甲</b><span>ARMOR</span></div>
          <dl class="mx-manifest-list">
            <div><dt>型号</dt><dd>${armor.name}</dd></div>
            <div><dt>减伤</dt><dd>${Math.round(armor.reduction * 100)}%</dd></div>
            <div><dt>耐久</dt><dd>${armor.durability}</dd></div>
          </dl>
          <div class="mx-col-h sub"><b>负重</b><span>LOAD</span></div>
          <div class="mx-load-card level-${effects.level}">
            <b>${load.load.toFixed(1)}<small> / ${WEIGHT.free} kg</small></b><em>${effects.name}</em>
            <span>${effects.over > 0 ? `移速 −${((1 - effects.speed) * 100).toFixed(1)}% · 急停更慢` : "不影响机动"}</span>
          </div>
          <div class="mx-col-h sub"><b>随包携带</b><span>SUPPLIES</span></div>
          <div class="mx-chips">${kit.supplies.map((entry) => `<span class="mx-chip">${itemDef(entry.id).name} ×${entry.qty}</span>`).join("")}</div>
          <p class="mx-kit-note">${kit.description}</p>
          ${users.length ? `<p class="mx-hint">AI 里的${users.join("、")}默认也带这一包。</p>` : ""}
        </div>
      </section>`;
  }

  function briefView(state) {
    const { gate, elites, extraction, downed, matchSeconds } = BOUNTY;
    const ownId = seatOf(state, session.me)?.squad;
    return `
      <section class="mx-brief">
        <div class="mx-col mx-brief-zone">
          <span class="mx-k">BOUNTY BRIEF // 赏金简报</span>
          <h2 class="mx-brief-title">赏金撤离<small>THREE TEAMS · ONE KEY · ONE BOUNTY</small></h2>
          <ol class="mx-timeline" aria-label="一局的流程">
            <li><b>插入</b><span>三支双人队从相距最远的三处进场</span></li>
            <li><b>夺钥</b><span>${elites.zones.length} 处精英据点里有 ${elites.keys} 把${BOUNTY_NAMES.key}，每处还掉一种全队特性。这一段没有任何播报</span></li>
            <li><b>开闸</b><span>把密钥插进任一地堡终端，${gate.openSeconds} 秒后四个入口同时打开，全图警报</span></li>
            <li><b>地下</b><span>击杀地下掩体的 Boss 掉${BOUNTY_NAMES.boss}，持有者每 ${BOUNTY.bounty.revealEvery} 秒在地图上现形</span></li>
            <li class="hot"><b>撤离</b><span>带着赏金从任意一个地堡出口冲回地面，在本队的地面撤离点站满 ${extraction.seconds} 秒。别的队伍看不到你的撤离点</span></li>
          </ol>
          <ol class="mx-risks mx-squads">
            ${state.squads.map((squad) => `<li data-level="${squad.id === ownId ? 1 : 3}"><i>${squad.id === ownId ? "◆" : "▲"}</i><b>${squad.name}</b><span>${squad.callsign}</span><p>${squad.seats.map((seat) => seat.player ? escape(state.players[seat.player].name) : `${BOUNTY.archetypes[seat.bot.archetype].name}（AI）`).join(" + ")}。${squad.id === ownId ? "你的小队，你来决定先打哪处据点。" : OPENING[squad.opening] || OPENING.elite}</p></li>`).join("")}
          </ol>
        </div>
        <div class="mx-col mx-manifest">
          <div class="mx-stakes">
            <div class="pos"><b>获胜</b><p>你或队友带着任意一份赏金撤出。第一支撤出的队伍获胜，对局立刻结束。</p></div>
            <div class="neg"><b>失败</b><p>别的队先撤出、你阵亡，或 ${mmss(matchSeconds)} 到时没人撤出。倒地后 ${downed.bleedSeconds} 秒内队友可以救你，每局只有一次。</p></div>
          </div>
          <p class="mx-hint">不存档：代号、干员和装备包只在这次打开页面时有效，关闭或刷新页面即全部清除。</p>
        </div>
      </section>`;
  }

  function seatRow(state, squad, seat, index) {
    const human = seat.player && state.players[seat.player];
    const mine = seat.player === session.me;
    const editable = !human && canEditBot(state, session.me, squad.id);
    const target = `${squad.id}:${index}`;
    if (human) {
      const kit = kitDef(human.kit);
      const tags = [mine ? "你" : "真人", seat.player === state.host ? "房主" : ""].filter(Boolean);
      return `<div class="mx-seat human${mine ? " me" : ""}${human.ready ? " ready" : ""}">
        <i class="mx-dot" title="${human.ready ? "已准备" : "未准备"}"></i>
        <div class="mx-seat-id"><b>${escape(human.name)}</b><span>${tags.map((tag) => `<em>${tag}</em>`).join("")}</span>
          <small>${CHARACTERS[human.character]?.name || ""} · ${kit.name}包 · ${human.ready ? "已准备" : "未准备"}</small></div>
        ${mine ? "" : `<button class="mx-seat-btn" data-move="${target}" title="和 ${escape(human.name)} 互换座位">换位</button>`}
      </div>`;
    }
    const bot = BOUNTY.archetypes[seat.bot.archetype];
    return `<div class="mx-seat bot ready">
      <i class="mx-dot" title="AI 始终就绪"></i>
      <div class="mx-seat-id"><b>${bot.name}</b><span><em class="ai">AI</em></span>
        ${editable
          ? `<span class="mx-bot-tune"><button data-bot-type="${target}" title="切换 AI 类型：${bot.trait}">${bot.name} ▸</button><button data-bot-kit="${target}" title="切换这名 AI 的装备包">${kitDef(seat.bot.kit).name}包 ▸</button></span>`
          : `<small>${kitDef(seat.bot.kit).name}包 · 始终就绪</small>`}</div>
      <button class="mx-seat-btn" data-move="${target}" title="坐到这个位置，AI 让位">坐这里</button>
    </div>`;
  }

  function roomView(state) {
    const ownId = seatOf(state, session.me)?.squad;
    const people = humans(state);
    return `
      <aside class="mx-room" aria-label="房间">
        <div class="mx-col-h"><b>房间</b><span>ROOM · 本地 · 真人 ${people.length}/${ROOM.maxHumans}</span></div>
        ${state.squads.map((squad) => `<section class="mx-squad${squad.id === ownId ? " own" : ""}">
          <header><b>${squad.name}</b><span>${squad.callsign}</span>${squad.id === ownId ? "<em>你的小队</em>" : ""}</header>
          ${squad.seats.map((seat, index) => seatRow(state, squad, seat, index)).join("")}
        </section>`).join("")}
        <p class="mx-hint">点“坐这里”换队或换位，碰到真人就互换。空位由 AI 补齐，AI 始终就绪；你可以调整自己小队里 AI 的类型和装备包${state.host === session.me ? "，房主可以调整所有 AI" : ""}。</p>
      </aside>`;
  }

  function render() {
    const state = room();
    const player = me();
    if (!state || !player) return;
    const people = humans(state);
    const readyCount = people.filter((entry) => entry.ready).length;
    const character = CHARACTERS[player.character] || CHARACTERS.warden;
    const kit = kitDef(player.kit);
    const own = state.squads.find((squad) => squad.id === seatOf(state, session.me)?.squad);
    const mates = own ? own.seats.filter((seat) => seat.player !== session.me).map((seat) => seat.player ? `${escape(state.players[seat.player].name)}（真人）` : `${BOUNTY.archetypes[seat.bot.archetype].name}（AI）`) : [];
    const record = session.record || { wins: 0, matches: 0 };
    root.dataset.view = view;
    root.innerHTML = `
      ${REG}
      <header class="mx-prep-top">
        <button class="mx-back" data-act="back">← 主菜单</button>
        <ol class="mx-steps">${VIEWS.map((entry, i) => `<li><button data-view="${entry.id}" class="${entry.id === view ? "on" : ""}" ${entry.id === view ? 'aria-current="page"' : ""}><i>0${i + 1}</i><b>${entry.name}</b><span>${entry.code}</span></button></li>`).join("")}</ol>
        <div class="mx-credits"><span>${escape(player.name)} · 本次战绩</span><b>${record.wins} 胜<small> / ${record.matches} 场</small></b></div>
      </header>
      <main class="mx-prep-body mx-room-body">
        <div class="mx-room-main">${view === "brief" ? briefView(state) : loadoutView(player)}</div>
        ${roomView(state)}
      </main>
      <footer class="mx-prep-foot">
        <div class="mx-quote"><span>本局配置</span><b>${character.name} · ${kit.name}包</b><em>${own ? `${own.name}小队 · 队友：${mates.join("、") || "无"}` : ""}</em></div>
        <p class="mx-ready-state${notice ? " warn" : ""}" role="status">${notice ? escape(notice) : `真人 ${readyCount}/${people.length} 已准备 · 全员准备后自动出击`}</p>
        <button class="mx-btn mx-primary mx-deploy${player.ready ? " is-ready" : ""}" data-act="ready" aria-pressed="${player.ready}">
          <b>${player.ready ? "取消准备" : "准备出击"}</b><span>${player.ready ? `等待 ${people.length - readyCount} 名玩家` : "READY →"}</span></button>
      </footer>`;
    const slot = root.querySelector(".mx-figure-slot");
    if (slot) {
      figure.setStyle(player.character);
      slot.appendChild(figure.canvas);
      figure.start();
    } else figure.stop();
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

  function focusPrimary() {
    const target = root.querySelector(".mx-prep-foot .mx-primary");
    try {
      target && target.focus({ preventScroll: true });
    } catch {}
  }

  root.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    context.events.emit("ui:click", {});
    const state = room(), player = me();
    if (!state || !player) return;
    const { kit, runner, view: to, move, botType, botKit, act: what } = button.dataset;
    const seatAt = (value) => {
      const [squad, index] = value.split(":");
      const entry = state.squads.find((item) => item.id === squad)?.seats[Number(index)];
      return { squad, seat: Number(index), entry };
    };
    if (kit) act({ type: "setLoadout", kit });
    else if (runner) act({ type: "setLoadout", character: runner });
    else if (move) {
      const at = seatAt(move);
      act({ type: "move", squad: at.squad, seat: at.seat });
    }
    else if (botType) {
      const at = seatAt(botType);
      act({ type: "setBot", squad: at.squad, seat: at.seat, archetype: next(ARCHETYPE_IDS, at.entry.bot.archetype) });
    } else if (botKit) {
      const at = seatAt(botKit);
      act({ type: "setBot", squad: at.squad, seat: at.seat, kit: next(KITS.map((item) => item.id), at.entry.bot.kit) });
    } else if (to) {
      view = to;
      render();
    } else if (what === "ready") act({ type: "setReady", ready: !player.ready });
    else if (what === "back") api.close();
  });
  root.addEventListener("mouseover", (event) => {
    const button = event.target.closest("button");
    if (button && event.relatedTarget && !button.contains(event.relatedTarget)) context.events.emit("ui:hover", {});
  });
  root.addEventListener("keydown", (event) => {
    if (event.code !== "Escape") return;
    event.stopPropagation();
    event.preventDefault();
    api.close();
  });

  const api = {
    get isOpen() { return open; },
    open(to = "loadout") {
      if (!me()) return;
      open = true;
      view = VIEWS.some((entry) => entry.id === to) ? to : "loadout";
      root.hidden = false;
      context.renderHold = true;
      context.events.emit("music:scene", { scene: "prep" });
      render();
      menus && menus.show("none");
      context.input.setGameplay && context.input.setGameplay(false);
      setTimeout(focusPrimary, 30);
    },
    // Leave the screen without navigating: a deployment takes over.
    hide() {
      open = false;
      root.hidden = true;
      context.renderHold = false;
      figure.stop();
    },
    close() {
      api.hide();
      onBack ? onBack() : menus && menus.show("title");
    },
    // The room changed (any client's action): redraw if showing.
    refresh() {
      if (open) render();
    },
  };
  return api;
}
