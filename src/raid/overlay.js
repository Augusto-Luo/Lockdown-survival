// Raid inventory: pointer-captured drag/drop plus explicit item actions.
// DOM is only a view; every transfer uses the same atomic equipment service.
//
// Gestures, in the backpack and in a search:
//   double-click / F over a cell   quick action: use a med, repair or ammo pack, ready a grenade,
//                                  equip a gun or vest, take from a container, draw a slot's gun
//   right-click                    the item's full action menu at the pointer
//   Shift+click                    quick transfer between the container and the pack
//   drag out of the panel / Del    drop to the ground (recoverable, a bag appears at your feet)
import { inventoryGrid, itemIcon, kitCards, armorCard, loadMeter, kg } from "./grid.js";
import { WHEEL_ITEMS } from "./item-wheel.js";
import { itemDef, RARITY, TIER_NAMES } from "./items.js";
import { WEIGHT, loadEffects } from "./weight.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { throwTimeline } from "../weapons/throw-action.js";
import { BOUNTY } from "../match/bounty-config.js";

const BAG_ACTION = 'data-select-zone="bag" data-select-index="${index}" data-bag-index="${index}" data-drop-bag="${index}"';
const LOOT_ACTION = 'data-select-zone="container" data-select-index="${index}" data-loot-index="${index}" data-drop-container="${index}"';
const SUPPLY_KINDS = new Set(["medical", "armor_kit", "ammo", "throwable"]);
const USE_KINDS = new Set(["medical", "armor_kit", "ammo"]);
const USE_LABEL = { medical: "使用", armor_kit: "修甲", ammo: "装填" };
const FOOT = `<span class="inv-hints"><i><kbd>双击</kbd>使用 / 装备</i><i><kbd>右键</kbd>更多操作</i><i><kbd>拖出面板</kbd>丢弃</i><i><kbd>F</kbd>快速使用</i><i><kbd>Del</kbd>丢弃</i></span>`;
const SEARCH_FOOT = `<span class="inv-hints"><i><kbd>双击</kbd>拾取</i><i><kbd>Shift</kbd>+点击 快速转移</i><i><kbd>右键</kbd>更多操作</i><i><kbd>拖出面板</kbd>丢弃</i></span>`;

export function createRaidOverlay(context, {
  onMoveEquipment, onUseItem, onCloseBag, onReadyThrowable, onSort, onTakeSupplies, onSelectWeapon,
} = {}) {
  const root = document.createElement("div");
  root.id = "raid-hud";
  root.innerHTML = `
    <div class="r-vitals" data-grade="0">
      <div class="r-vit-main">
        <div class="r-pack"><span class="r-pack-glyph">▦</span><span class="r-pack-text"></span><span class="r-load"></span><kbd>TAB</kbd></div>
        <div class="r-armor" aria-label="护甲"><i></i></div>
        <div class="r-hp" aria-label="生命"><u></u><i></i></div>
        <div class="r-vit-id"><span class="r-vit-tag"></span><b class="r-vit-name"></b><span class="r-vit-nums"><b class="r-hp-n">100</b><em class="r-armor-n"></em></span></div>
      </div>
      <div class="r-quick" aria-label="快捷道具"><span class="r-quick-icon"></span><em class="r-quick-count"></em><span class="r-slot-key">4</span></div>
    </div>
    <div class="r-wheel" hidden aria-hidden="true">
      <div class="r-wheel-ring"></div>
      <div class="r-wheel-hand"><i></i></div>
      ${WHEEL_ITEMS.map((id, index) => `<div class="r-wheel-item" data-id="${id}" style="--a:${index}"><span class="r-wheel-icon">${itemIcon(id)}</span><b>${itemDef(id).name}</b><em></em></div>`).join("")}
      <div class="r-wheel-core"><b></b><small>松开 <kbd>4</kbd> 选定</small></div>
    </div>
    <div class="r-consumables" aria-label="技能">
      <div class="r-slot r-skill-slot"><span class="r-slot-key">X</span><svg viewBox="0 0 32 32"><path d="M16 4v24M4 16h24M8 8l16 16M24 8L8 24"/></svg><div class="r-slot-copy"><b class="r-skill-name"></b><small class="r-skill-state"></small></div><div class="r-slot-meter"><i></i></div></div>
    </div>
    <div class="r-center"><div class="r-prompt"></div><div class="r-progress"><i></i></div></div>
    <div class="r-toast"></div>
    <div class="r-bag inv-panel" hidden>
      <div class="inv-panel-head"><div><span>OPERATOR // FIELD LOADOUT</span><h3>战备与背包</h3></div><button type="button" data-bag-act="close">关闭 <kbd>TAB</kbd></button></div>
      <div class="inv-load-slot"></div>
      <div class="inv-bag-top"><section><div class="inv-section-label inv-kit-label"><span>武器战备</span><b>02 SLOTS</b></div><div class="inv-kit"></div><div class="inv-section-label"><span>护具</span><b>DURABILITY</b></div><div class="r-armor-kit"></div></section><section class="inv-detail" aria-live="polite"></section></div>
      <div class="inv-section-label"><span>背包物品</span><span class="inv-label-tools"><button type="button" class="inv-tool" data-bag-act="sort" title="按类别排序并合并同类堆叠">整理</button><b class="r-bag-count">00 / 12</b></span></div><div class="r-bag-grid inv-grid"></div>
      <div class="inv-drop-ground" data-drop-ground><span>↓</span><b>丢弃到地面</b><small>拖到这里或拖出面板 · 可按 F 重新搜回</small></div>
      <div class="inv-panel-foot">${FOOT}<span>TAB 关闭</span></div>
    </div>
    <div class="r-search inv-panel" hidden>
      <div class="inv-panel-head"><div><span class="r-search-code">ENVIRONMENT // RECOVER</span><h3 class="r-search-title">场景物资</h3></div><button type="button" data-search-act="close">关闭 <kbd>ESC</kbd></button></div>
      <div class="r-search-layout">
        <section class="r-search-source"><div class="inv-section-label"><span>容器内物品</span><b class="r-search-count">双向转移</b></div><div class="r-search-grid inv-grid" data-drop-container></div>
          <div class="inv-take-row"><button type="button" class="inv-take-all" data-search-act="all">全部拾取 <span>→</span></button><button type="button" class="inv-take-all inv-take-supplies" data-search-act="supplies" title="只拿药品、修甲包、弹药和投掷物，不拿枪和护甲">拾取补给 <span>+</span></button></div>
          <p class="inv-container-note">可拖入物品存放。取空后保持打开，关闭时可从原处继续搜索。</p><div class="inv-drop-ground" data-drop-ground><span>↓</span><b>丢弃到地面</b><small>拖出面板也会丢弃 · 生成可重新拾取的物资袋</small></div></section>
        <section class="r-search-carried"><div class="inv-load-slot"></div><div class="inv-section-label"><span>武器战备</span><b>02 SLOTS</b></div><div class="inv-kit r-search-kit"></div><div class="r-armor-kit"></div><div class="inv-section-label"><span>随身背包</span><span class="inv-label-tools"><button type="button" class="inv-tool" data-bag-act="sort">整理</button><b class="r-search-pack-count">00 / 12</b></span></div><div class="r-search-pack-grid inv-grid"></div><section class="inv-detail" aria-live="polite"></section></section>
      </div>
      <div class="inv-panel-foot">${SEARCH_FOOT}<span>ESC 关闭</span></div>
    </div>
    <div class="inv-menu" role="menu" hidden></div>
    <div class="inv-discard-hint" aria-hidden="true"><b>松开 · 丢弃到地面</b><small>可在原地按 F 搜回</small></div>
    `;
  document.getElementById("ui").appendChild(root);
  const q = (sel) => root.querySelector(sel);
  const qa = (sel) => [...root.querySelectorAll(sel)];
  const vitals = q(".r-vitals");
  const armorBar = q(".r-armor i"), armorText = q(".r-armor-n");
  const hpBar = q(".r-hp i"), hpGhost = q(".r-hp u"), hpText = q(".r-hp-n");
  const vitTag = q(".r-vit-tag"), vitName = q(".r-vit-name");
  const quickBox = q(".r-quick"), quickIcon = q(".r-quick-icon"), quickCount = q(".r-quick-count");
  const wheelEl = q(".r-wheel"), wheelHand = q(".r-wheel-hand"), wheelCore = q(".r-wheel-core b");
  const wheelItems = qa(".r-wheel-item").map((el) => ({ el, id: el.dataset.id, count: el.querySelector("em"), shown: -1 }));
  const shown = { hp: -1, hpMax: -1, armor: -1, grade: -1, name: null, tag: null, quickId: null, quickCount: -1, wheel: false, hover: undefined };
  let ghost = 1;
  const skillName = q(".r-skill-name");
  const skillState = q(".r-skill-state");
  const skillSlot = q(".r-skill-slot");
  const skillMeter = q(".r-slot-meter i");
  const packEl = q(".r-pack-text");
  const loadChip = q(".r-load");
  const promptEl = q(".r-prompt");
  const progress = q(".r-progress");
  const progressBar = q(".r-progress i");
  const toastEl = q(".r-toast");
  const bag = q(".r-bag");
  const bagGrid = q(".r-bag-grid");
  const search = q(".r-search");
  const searchGrid = q(".r-search-grid");
  const searchPackGrid = q(".r-search-pack-grid");
  const menu = q(".inv-menu");
  const discardHint = q(".inv-discard-hint");
  let toastTimer = 0;
  let lastBagItems = [];
  let searchState = null;
  let currentArmor = null;
  let armorSignature = "";
  let loadView = null;
  let loadSignature = "";
  let readyThrowable = null;
  let selection = null;
  let hoverCell = null;
  let drag = null;
  let moving = false;
  let hovered = null;
  let suppressClickUntil = 0;
  root.style.display = "none";

  const panelOpen = () => !bag.hidden || !search.hidden;
  const openPanel = () => (!search.hidden ? search : !bag.hidden ? bag : null);

  function entryAt(zone, index) {
    if (zone === "bag") return lastBagItems[index] || null;
    if (zone === "container") return searchState?.items[index] || null;
    if (zone === "slot") return context.weapon?.slots[index] ? { id: context.weapon.slots[index], qty: 1 } : null;
    if (zone === "armor") return currentArmor?.id ? { ...currentArmor, qty: 1 } : null;
    return null;
  }

  function selectedEntry() {
    if (!selection) return null;
    const entry = entryAt(selection.zone, selection.index);
    if (!entry || (selection.id && selection.id !== entry.id)) { selection = null; return null; }
    return entry;
  }

  function select(zone, index) {
    const entry = entryAt(zone, index);
    selection = entry ? { zone, index, id: entry.id } : null;
    return entry;
  }

  // ---- what can be done to an item, by where it sits

  function actionsFor(zone, index, entry) {
    const def = itemDef(entry.id);
    const list = [];
    if (zone === "bag") {
      if (USE_KINDS.has(def.kind)) list.push({ act: "use", label: USE_LABEL[def.kind], primary: true });
      if (def.kind === "throwable") list.push({ act: "ready", label: readyThrowable === entry.id ? "已设为投掷物" : "设为投掷物 (G)", primary: true, disabled: readyThrowable === entry.id });
      if (def.kind === "weapon") list.push({ act: "equip", label: "装备", primary: true });
      if (def.kind === "armor") list.push({ act: "equip", label: "穿戴", primary: true });
      if (searchState) list.push({ act: "store", label: "存入容器" });
      if (entry.qty > 1) list.push({ act: "split", label: "拆分一半" });
      if (entry.qty > 1) list.push({ act: "drop1", label: "丢弃 1 个", danger: true });
      list.push({ act: "drop", label: entry.qty > 1 ? "全部丢弃" : "丢弃", danger: true });
    } else if (zone === "container") {
      list.push({ act: "take", label: "拾取", primary: true });
      if (def.kind === "weapon" || def.kind === "armor") list.push({ act: "equip", label: def.kind === "weapon" ? "直接装备" : "直接穿戴" });
      if (entry.qty > 1) list.push({ act: "take1", label: "拾取 1 个" });
    } else if (zone === "slot") {
      if (context.weapon?.slot !== index) list.push({ act: "draw", label: "切到手上", primary: true });
      list.push({ act: "unequip", label: "卸下到背包" });
      if (searchState) list.push({ act: "store", label: "存入容器" });
      list.push({ act: "drop", label: "丢弃", danger: true });
    } else if (zone === "armor") {
      list.push({ act: "unequip", label: "脱下到背包" });
      if (searchState) list.push({ act: "store", label: "存入容器" });
      list.push({ act: "drop", label: "丢弃", danger: true });
    }
    return list;
  }

  // double-click and F: the first thing an item is for
  function quickAction(zone, entry) {
    const def = itemDef(entry.id);
    if (zone === "container") return "take";
    if (zone === "slot") return "draw";
    if (zone !== "bag") return null;
    if (USE_KINDS.has(def.kind)) return "use";
    if (def.kind === "throwable") return "ready";
    return "equip";
  }

  // ---- stats for the inspect panel

  function statRows(zone, entry) {
    const def = itemDef(entry.id);
    const rows = [];
    if (def.kind === "weapon") {
      const gun = ARSENAL.find((item) => item.id === entry.id);
      rows.push(["等级", TIER_NAMES[def.tier]]);
      if (gun) {
        rows.push(["伤害", gun.pellets ? `${gun.damage}×${gun.pellets}` : String(gun.damage)]);
        rows.push(["射速", gun.burst ? `${gun.rpm} RPM · ${gun.burst} 连发` : `${gun.rpm} RPM`]);
        rows.push(["有效射程", `${gun.falloff.start} m`]);
        rows.push(["穿甲", `${Math.round(gun.penetration * 100)}%`]);
        rows.push(["弹匣", `${gun.magSize} 发 · 弹药包 +${gun.ammoPerPack}`]);
        rows.push(["抵肩", `${gun.adsTime.toFixed(2)} s`]);
      }
    } else if (def.kind === "armor") {
      rows.push(["减伤", `${Math.round(def.reduction * 100)}%`]);
      rows.push(["耐久", `${Math.ceil(entry.durability ?? def.durability)} / ${def.durability}`]);
    } else if (def.kind === "medical") {
      rows.push(["恢复", `+${def.heal} 生命`], ["用时", `${def.useTime} s`]);
    } else if (def.kind === "armor_kit") {
      rows.push(["修复", `+${def.repair} 耐久`], ["用时", `${def.useTime} s`]);
    } else if (def.kind === "ammo") {
      rows.push(["补给", `当前武器 +${context.weapon?.ammoPerPack ?? def.rounds} 发`]);
    } else if (def.kind === "throwable") {
      const tune = BOUNTY.throwables[entry.id] || {};
      const timeline = throwTimeline(entry.id);
      rows.push(["引信", `${tune.fuse ?? "-"} s`], ["半径", `${tune.radius ?? "-"} m`]);
      rows.push(["动作", `前摇 ${timeline.windup.toFixed(2)} · 硬直 ${timeline.stagger.toFixed(2)} · 收手 ${timeline.recovery.toFixed(2)} s`]);
    }
    rows.push(["重量", `${kg((def.weight ?? 0) * entry.qty)}${def.kind === "weapon" || def.kind === "armor" ? " · 计入负重" : ` · 补给 ${WEIGHT.pouch} kg 内不计`}`]);
    // What picking up or dropping this does to the load.
    if (loadView && (def.kind === "weapon" || def.kind === "armor")) {
      const state = { carry: context.weapon?.slots || [], armor: currentArmor?.id || null, bag: lastBagItems };
      const after = zone === "container" ? loadEffects({ ...state, bag: [...state.bag, entry] }) : null;
      if (after) rows.push(["拾取后", `${after.load.toFixed(1)} kg · 机动 ${after.speed < 1 ? `−${Math.round((1 - after.speed) * 100)}%` : "不受影响"}`]);
    }
    return rows;
  }

  // ---- rendering

  function renderKit() {
    const markup = kitCards(context.weapon?.slots || [], context.weapon?.slot || 0);
    qa(".inv-kit").forEach((element) => { element.innerHTML = markup; });
  }
  function renderArmor(force = false) {
    const signature = currentArmor ? `${currentArmor.id}:${currentArmor.durability}` : "none";
    if (!force && signature === armorSignature) return;
    armorSignature = signature;
    qa(".r-armor-kit").forEach((element) => { element.innerHTML = armorCard(currentArmor); });
  }
  function renderLoad(force = false) {
    const signature = loadView ? `${loadView.load}:${loadView.level}` : "";
    if (!force && signature === loadSignature) return;
    loadSignature = signature;
    const markup = loadMeter(loadView);
    qa(".inv-load-slot").forEach((element) => { element.innerHTML = markup; });
    loadChip.textContent = loadView ? `${loadView.load.toFixed(1)} kg${loadView.speed < 0.995 ? ` · −${Math.round((1 - loadView.speed) * 100)}%` : ""}` : "";
    loadChip.className = `r-load level-${loadView?.level ?? 0}`;
  }
  function renderCounts() {
    const text = `${String(lastBagItems.length).padStart(2, "0")} / 12`;
    q(".r-bag-count").textContent = text;
    q(".r-search-pack-count").textContent = text;
    if (searchState) q(".r-search-count").textContent = `${String(searchState.items.length).padStart(2, "0")} / 12`;
  }
  function renderDetail() {
    const entry = selectedEntry();
    qa("[data-select-zone]").forEach((element) => element.classList.toggle("selected", Boolean(selection && element.dataset.selectZone === selection.zone && Number(element.dataset.selectIndex) === selection.index)));
    if (!entry) {
      qa(".inv-detail").forEach((element) => { element.innerHTML = '<div class="inv-detail-empty"><span>ITEM INSPECT</span><b>选择一件物品</b><small>双击直接使用或装备，右键查看全部操作，拖出面板即丢弃。</small></div>'; });
      return;
    }
    const def = itemDef(entry.id);
    const rarity = RARITY[def.rarity] || RARITY.common;
    const actions = actionsFor(selection.zone, selection.index, entry)
      .map((item) => `<button type="button" class="${item.primary ? "primary" : item.danger ? "danger" : ""}" data-item-act="${item.act}"${item.disabled ? " disabled" : ""}>${item.label}</button>`);
    const rows = statRows(selection.zone, entry).map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("");
    const markup = `<div class="inv-detail-head"><span style="color:${rarity.color}">${rarity.name} // ${def.kind.toUpperCase()}</span><b>×${entry.qty}</b></div><h4>${def.name}</h4><dl class="inv-stats">${rows}</dl><div class="inv-detail-actions">${actions.join("")}</div>`;
    qa(".inv-detail").forEach((element) => { element.innerHTML = markup; });
  }
  function renderSearch() {
    if (!searchState) return;
    searchGrid.innerHTML = inventoryGrid(searchState.items, 12, LOOT_ACTION, { zone: "container" });
    searchPackGrid.innerHTML = inventoryGrid(lastBagItems, 12, BAG_ACTION, { zone: "bag", ready: readyThrowable });
    renderKit();
    renderArmor(true);
    renderLoad(true);
    renderCounts();
    renderDetail();
  }
  function renderAll() {
    closeMenu();
    bagGrid.innerHTML = inventoryGrid(lastBagItems, 12, BAG_ACTION, { zone: "bag", ready: readyThrowable });
    if (searchState) renderSearch();
    renderKit();
    renderArmor(true);
    renderLoad(true);
    renderCounts();
    renderDetail();
  }

  // ---- context menu

  function closeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.innerHTML = "";
  }
  function openMenu(zone, index, x, y) {
    const entry = select(zone, index);
    renderDetail();
    if (!entry) return closeMenu();
    const def = itemDef(entry.id);
    const items = actionsFor(zone, index, entry);
    menu.innerHTML = `<div class="inv-menu-head"><b>${def.name}</b><span>×${entry.qty} · ${kg((def.weight ?? 0) * entry.qty)}</span></div>` +
      items.map((item) => `<button type="button" role="menuitem" class="${item.primary ? "primary" : item.danger ? "danger" : ""}" data-item-act="${item.act}"${item.disabled ? " disabled" : ""}>${item.label}</button>`).join("");
    menu.hidden = false;
    const width = menu.offsetWidth || 180, height = menu.offsetHeight || 160;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, x + 4))}px`;
    menu.style.top = `${Math.max(8, Math.min(window.innerHeight - height - 8, y + 4))}px`;
  }

  // ---- transactions

  function clearDrag() {
    const current = drag;
    drag = null;
    current?.ghost?.remove();
    try { if (current?.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId); } catch {}
    root.classList.remove("dragging", "drag-discard");
    hovered?.classList.remove("drag-over");
    hovered = null;
  }
  function closeSearch() {
    search.hidden = true;
    searchState = null;
    selection = null;
    closeMenu();
    clearDrag();
  }
  function closeBag() {
    onCloseBag?.();
  }
  async function performMove(source, target) {
    if (moving) return { ok: false, reason: "正在处理上一次移动" };
    moving = true;
    closeMenu();
    root.classList.add("moving");
    try {
      const result = await onMoveEquipment?.(source, target);
      if (result && !result.ok && result.reason) toast(result.reason);
      if (result?.ok) selection = null;
      return result;
    } finally {
      moving = false;
      root.classList.remove("moving");
      renderAll();
    }
  }
  function runAction(action, zone = selection?.zone, index = selection?.index) {
    const entry = zone ? entryAt(zone, index) : null;
    closeMenu();
    if (!entry || !action) return;
    const def = itemDef(entry.id);
    const source = { type: zone, index };
    if (action === "drop") performMove(source, { type: "ground" });
    else if (action === "drop1") performMove({ ...source, qty: 1 }, { type: "ground" });
    else if (action === "split") performMove({ ...source, qty: Math.floor(entry.qty / 2) }, { type: "bag", index: lastBagItems.length });
    else if (action === "use") onUseItem?.(entry.id, index);
    else if (action === "ready") { onReadyThrowable?.(entry.id); renderAll(); }
    else if (action === "store") performMove(source, { type: "container" });
    else if (action === "take") performMove(source, { type: "bag" });
    else if (action === "take1") performMove({ ...source, qty: 1 }, { type: "bag" });
    else if (action === "unequip") performMove(source, { type: "bag" });
    else if (action === "draw") { onSelectWeapon?.(index); setTimeout(renderAll, 0); }
    else if (action === "equip") {
      const slots = context.weapon.slots;
      const empty = slots.findIndex((id) => !id);
      const slot = empty >= 0 ? empty : context.weapon.slot;
      performMove(source, { type: def.kind === "weapon" ? "slot" : "armor", index: def.kind === "weapon" ? slot : 0 });
    }
  }
  function quick(zone, index) {
    const entry = entryAt(zone, index);
    if (!entry) return;
    select(zone, index);
    runAction(quickAction(zone, entry), zone, index);
  }
  function transfer(zone, index) {
    if (!searchState) return false;
    if (zone === "container") runAction("take", zone, index);
    else if (zone === "bag" || zone === "slot" || zone === "armor") runAction("store", zone, index);
    else return false;
    return true;
  }
  function cellOf(target) {
    const cell = target?.closest?.("[data-select-zone]");
    return cell && root.contains(cell) ? { zone: cell.dataset.selectZone, index: Number(cell.dataset.selectIndex), element: cell } : null;
  }

  root.addEventListener("click", (event) => {
    if (performance.now() < suppressClickUntil) return;
    const action = event.target.closest("[data-item-act]");
    const searchAction = event.target.closest("[data-search-act]");
    const bagAction = event.target.closest("[data-bag-act]");
    if (action) { if (!action.disabled) runAction(action.dataset.itemAct); return; }
    if (!event.target.closest(".inv-menu")) closeMenu();
    if (bagAction) {
      if (bagAction.dataset.bagAct === "sort") { onSort?.(); renderAll(); }
      else closeBag();
      return;
    }
    if (searchAction && searchState) {
      if (searchAction.dataset.searchAct === "all") searchState.onTakeAll();
      else if (searchAction.dataset.searchAct === "supplies") onTakeSupplies?.();
      else searchState.onClose();
      return;
    }
    const cell = cellOf(event.target);
    if (!cell) return;
    if (event.shiftKey && transfer(cell.zone, cell.index)) return;
    select(cell.zone, cell.index);
    renderDetail();
  });
  root.addEventListener("dblclick", (event) => {
    const cell = cellOf(event.target);
    if (!cell || event.shiftKey) return;
    quick(cell.zone, cell.index);
  });
  root.addEventListener("contextmenu", (event) => {
    if (!panelOpen()) return;
    event.preventDefault();
    const cell = cellOf(event.target);
    if (cell && entryAt(cell.zone, cell.index)) openMenu(cell.zone, cell.index, event.clientX, event.clientY);
    else closeMenu();
  });
  root.addEventListener("pointerover", (event) => {
    const cell = cellOf(event.target);
    hoverCell = cell ? { zone: cell.zone, index: cell.index } : null;
  });
  root.addEventListener("pointerleave", () => { hoverCell = null; });

  function dropTarget(x, y) {
    const element = document.elementFromPoint(x, y);
    const target = element?.closest("[data-drop-ground], [data-drop-slot], [data-drop-armor], [data-drop-container], [data-drop-bag]");
    if (!target || !root.contains(target)) return null;
    if (target.hasAttribute("data-drop-ground")) return { type: "ground", element: target };
    if (target.hasAttribute("data-drop-slot")) return { type: "slot", index: Number(target.dataset.dropSlot), element: target };
    if (target.hasAttribute("data-drop-armor")) return { type: "armor", index: 0, element: target };
    if (target.hasAttribute("data-drop-container")) {
      const cell = target.closest("[data-loot-index]") || element?.closest("[data-loot-index]");
      return { type: "container", index: cell ? Number(cell.dataset.lootIndex) : null, element: target };
    }
    return { type: "bag", index: Number(target.dataset.dropBag), element: target };
  }
  // Outside whichever panel is open: the item goes on the ground. A container's own items have to
  // be taken first, so dragging them out does nothing.
  function outsidePanel(x, y) {
    const panel = openPanel();
    if (!panel) return false;
    const bounds = panel.getBoundingClientRect();
    return x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
  }
  function moveGhost(event) {
    if (!drag?.ghost) return;
    drag.ghost.style.left = `${event.clientX + 14}px`;
    drag.ghost.style.top = `${event.clientY + 12}px`;
    discardHint.style.left = `${event.clientX}px`;
    discardHint.style.top = `${event.clientY - 34}px`;
  }
  root.addEventListener("dragstart", (event) => event.preventDefault());
  root.addEventListener("pointerdown", (event) => {
    if (event.button !== 2 && !event.target.closest(".inv-menu")) closeMenu();
    if (moving || drag || event.button !== 0 || !event.isPrimary || event.shiftKey || event.target.closest("[data-item-act], [data-search-act], [data-bag-act]")) return;
    const bagCell = event.target.closest("[data-bag-index]");
    const kitCell = event.target.closest("[data-drag-slot]");
    const armorCell = event.target.closest("[data-drag-armor]");
    const lootCell = event.target.closest("[data-loot-index]");
    const element = bagCell || kitCell || armorCell || lootCell;
    const source = bagCell && lastBagItems[Number(bagCell.dataset.bagIndex)] ? { type: "bag", index: Number(bagCell.dataset.bagIndex) }
      : kitCell && context.weapon?.slots[Number(kitCell.dataset.dragSlot)] ? { type: "slot", index: Number(kitCell.dataset.dragSlot) }
        : armorCell && currentArmor?.id ? { type: "armor", index: 0 }
          : lootCell && searchState?.items[Number(lootCell.dataset.lootIndex)] ? { type: "container", index: Number(lootCell.dataset.lootIndex) } : null;
    if (!source || !root.contains(element)) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    drag = { ...source, element, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false, ghost: null };
  });
  root.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId || moving) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    event.preventDefault();
    if (!drag.active) {
      drag.active = true;
      const bounds = drag.element.getBoundingClientRect();
      drag.ghost = drag.element.cloneNode(true);
      drag.ghost.className = `${drag.element.className} inv-drag-ghost`;
      drag.ghost.style.width = `${bounds.width}px`;
      drag.ghost.style.height = `${bounds.height}px`;
      root.appendChild(drag.ghost);
      root.classList.add("dragging");
      context.events.emit("ui:click", { action: "equipment-drag" });
    }
    moveGhost(event);
    const target = dropTarget(event.clientX, event.clientY);
    const discarding = drag.type !== "container" && (target?.type === "ground" || (!target && outsidePanel(event.clientX, event.clientY)));
    root.classList.toggle("drag-discard", discarding);
    hovered?.classList.remove("drag-over");
    hovered = target?.element || null;
    hovered?.classList.add("drag-over");
  });
  root.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const source = { type: drag.type, index: drag.index };
    const active = drag.active;
    const target = active ? dropTarget(event.clientX, event.clientY) : null;
    const outside = active && !target && outsidePanel(event.clientX, event.clientY);
    clearDrag();
    if ((!target && !outside) || moving) return;
    suppressClickUntil = performance.now() + 300;
    event.preventDefault();
    if (outside && source.type === "container") return void toast("请先拾取容器物品");
    if (outside || target?.type === "ground") performMove(source, { type: "ground" });
    else performMove(source, target);
  });
  root.addEventListener("pointercancel", clearDrag);
  root.addEventListener("lostpointercapture", (event) => { if (drag?.pointerId === event.pointerId) clearDrag(); });
  window.addEventListener("blur", clearDrag);
  window.addEventListener("keydown", (event) => {
    if (!panelOpen()) return;
    const stop = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (event.code === "Tab") {
      stop();
      if (searchState) searchState.onClose();
      else closeBag();
      return;
    }
    if (event.code === "Escape" && !menu.hidden) return void (stop(), closeMenu());
    if (event.repeat || moving || drag) return;
    const target = hoverCell && entryAt(hoverCell.zone, hoverCell.index) ? hoverCell : selection;
    if (!target) return;
    if (event.code === "KeyF") { stop(); quick(target.zone, target.index); }
    else if (event.code === "Delete" || event.code === "Backspace") {
      stop();
      if (target.zone !== "container") runAction("drop", target.zone, target.index);
    }
  }, true);

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove("on");
    void toastEl.offsetWidth;
    toastEl.classList.add("on");
    toastTimer = 2.4;
  }

  return {
    root,
    setVisible(visible) {
      root.style.display = visible ? "" : "none";
      root.classList.toggle("on", visible);
      if (!visible) { closeSearch(); bag.hidden = true; }
    },
    toast,
    bag(items) {
      lastBagItems = items;
      if (!drag) renderAll();
    },
    toggleBag(show) {
      bag.hidden = !show;
      clearDrag();
      closeMenu();
      selection = null;
      if (show) renderAll();
    },
    get bagOpen() { return !bag.hidden; },
    openSearch({ items, onTakeAll, onClose, label = "场景物资", code = "ENVIRONMENT // RECOVER" }) {
      bag.hidden = true;
      searchState = { items, onTakeAll, onClose };
      selection = null;
      q(".r-search-title").textContent = label;
      q(".r-search-code").textContent = code;
      search.hidden = false;
      renderSearch();
    },
    closeSearch,
    searchRefresh: renderSearch,
    update(dt, view) {
      if (toastTimer > 0 && (toastTimer -= dt) <= 0) toastEl.classList.remove("on");
      // bottom left: armour as the big segmented bar in its grade's colour, health as the white bar under it
      const armorNow = Math.ceil(view.armor || 0), grade = view.armorId ? view.armorGrade || 1 : 0;
      if (armorNow !== shown.armor || grade !== shown.grade) {
        shown.armor = armorNow;
        shown.grade = grade;
        vitals.dataset.grade = String(grade);
        armorBar.style.width = `${(Math.max(0, Math.min(1, view.armorRatio || 0)) * 100).toFixed(1)}%`;
        armorText.textContent = grade ? `+${armorNow}` : "";
        vitals.classList.toggle("broken", grade > 0 && armorNow <= 0);
      }
      const hpMax = Math.max(1, view.healthMax || 100), hpRatio = Math.max(0, Math.min(1, (view.health ?? hpMax) / hpMax));
      const hpNow = Math.max(0, Math.ceil(view.health ?? hpMax));
      if (hpNow !== shown.hp || hpMax !== shown.hpMax) {
        shown.hp = hpNow;
        shown.hpMax = hpMax;
        hpBar.style.width = `${(hpRatio * 100).toFixed(1)}%`;
        hpText.textContent = String(hpNow);
        vitals.classList.toggle("crit", hpRatio <= 0.3);
      }
      // what was just lost stays red for a moment, then drains to the bar
      if (ghost < hpRatio) ghost = hpRatio;
      else if (ghost > hpRatio) {
        ghost = Math.max(hpRatio, ghost - dt * 0.55);
        hpGhost.style.width = `${(ghost * 100).toFixed(1)}%`;
      }
      if (view.name !== shown.name) vitName.textContent = shown.name = view.name || "";
      if (view.role !== shown.tag) vitTag.textContent = shown.tag = view.role || "";
      const quickId = view.quick?.id || null, quickN = view.quick?.count || 0;
      if (quickId !== shown.quickId) {
        shown.quickId = quickId;
        quickIcon.innerHTML = quickId ? itemIcon(quickId) : "";
        quickBox.title = quickId ? itemDef(quickId).name : "";
      }
      if (quickN !== shown.quickCount) {
        shown.quickCount = quickN;
        quickCount.textContent = String(quickN);
        quickBox.classList.toggle("empty", !quickN);
      }
      quickBox.classList.toggle("busy", view.useId != null && view.useId === quickId);
      // the wheel held open on key 4
      const wheel = view.wheel;
      if (Boolean(wheel) !== shown.wheel) {
        shown.wheel = Boolean(wheel);
        wheelEl.hidden = !wheel;
        shown.hover = undefined;
      }
      if (wheel) {
        for (const item of wheelItems) {
          const n = wheel.counts[item.id] || 0;
          if (n !== item.shown) {
            item.shown = n;
            item.count.textContent = `×${n}`;
            item.el.classList.toggle("empty", !n);
          }
        }
        if (wheel.hover !== shown.hover) {
          shown.hover = wheel.hover;
          for (const item of wheelItems) {
            item.el.classList.toggle("hover", item.id === wheel.hover);
            item.el.classList.toggle("current", item.id === quickId);
          }
          wheelCore.textContent = itemDef(wheel.hover || quickId)?.name || "";
          wheelEl.classList.toggle("aim", Boolean(wheel.hover));
        }
        const { x, y } = wheel.pointer;
        wheelHand.style.transform = `rotate(${Math.atan2(x, -y).toFixed(3)}rad)`;
        wheelHand.style.setProperty("--len", `${Math.hypot(x, y).toFixed(1)}px`);
      }
      currentArmor = view.armorId ? { id: view.armorId, durability: view.armor } : null;
      if (!drag) renderArmor();
      if (view.load) {
        loadView = view.load;
        if (!drag) renderLoad();
      }
      if (view.throwKind !== undefined && view.throwKind !== readyThrowable) {
        readyThrowable = view.throwKind;
        if (panelOpen() && !drag) renderAll();
      }
      skillName.textContent = view.skillName || view.skillText || "";
      skillState.textContent = view.skillReady ? "" : String(Math.ceil(view.skillCooldown || 0));
      skillSlot.classList.toggle("ready", view.skillReady);
      skillMeter.style.width = `${Math.max(0, Math.min(1, view.skillRatio ?? (view.skillReady ? 1 : 0))) * 100}%`;
      packEl.textContent = view.packText;
      promptEl.textContent = view.prompt || "";
      const center = q(".r-center");
      center.classList.toggle("active", Boolean(view.prompt));
      center.classList.toggle("use-medical", view.useKind === "medical");
      center.classList.toggle("use-armor", view.useKind === "armor_kit");
      if (view.progress != null) {
        progress.classList.add("on");
        progressBar.style.width = `${Math.min(100, view.progress * 100)}%`;
      } else progress.classList.remove("on");
    },
  };
}
