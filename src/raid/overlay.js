// Raid inventory: pointer-captured drag/drop plus explicit item actions.
// DOM is only a view; every transfer uses the same atomic equipment service.
import { inventoryGrid, kitCards, armorCard } from "./grid.js";
import { itemDef, RARITY } from "./items.js";

const BAG_ACTION = 'data-select-zone="bag" data-select-index="${index}" data-bag-index="${index}" data-drop-bag="${index}"';
const LOOT_ACTION = 'data-select-zone="container" data-select-index="${index}" data-loot-index="${index}" data-drop-container="${index}"';

export function createRaidOverlay(context, { onMoveEquipment, onUseItem, onCloseBag } = {}) {
  const root = document.createElement("div");
  root.id = "raid-hud";
  root.innerHTML = `
    <div class="r-armor"><div class="r-armor-head"><span class="r-label">ARMOR // 护甲</span><b>0</b></div><div class="r-bar"><i></i><span></span></div></div>
    <div class="r-consumables" aria-label="技能与补给">
      <div class="r-slot r-skill-slot"><span class="r-slot-key">X</span><svg viewBox="0 0 32 32"><path d="M16 4v24M4 16h24M8 8l16 16M24 8L8 24"/></svg><div class="r-slot-copy"><b class="r-skill-name"></b><small class="r-skill-state"></small></div><div class="r-slot-meter"><i></i></div></div>
      <div class="r-slot"><span class="r-slot-key">4</span><svg viewBox="0 0 32 32"><path d="M11 4h10v7h7v10h-7v7H11v-7H4V11h7z"/></svg><div class="r-slot-copy"><b>绷带 <em class="r-bandage-count">0</em></b><small>FIELD DRESSING</small></div></div>
      <div class="r-slot"><span class="r-slot-key">6</span><svg viewBox="0 0 32 32"><path d="M16 3l11 5v8c0 7-4 11-11 14C9 27 5 23 5 16V8zM11 16l3 3 7-7"/></svg><div class="r-slot-copy"><b>修甲 <em class="r-armor-kit-count">0</em></b><small>ARMOR REPAIR</small></div></div>
    </div>
    <div class="r-pack"><span class="r-pack-glyph">▦</span><span class="r-pack-text"></span><kbd>TAB</kbd></div>
    <div class="r-center"><div class="r-prompt"></div><div class="r-progress"><i></i></div></div>
    <div class="r-toast"></div>
    <div class="r-bag inv-panel" hidden>
      <div class="inv-panel-head"><div><span>RUNNER // FIELD LOADOUT</span><h3>战备与背包</h3></div><button type="button" data-bag-act="close">关闭 <kbd>TAB</kbd></button></div>
      <div class="inv-bag-top"><section><div class="inv-section-label inv-kit-label"><span>武器战备</span><b>02 SLOTS</b></div><div class="inv-kit"></div><div class="inv-section-label"><span>护具</span><b>DURABILITY</b></div><div class="r-armor-kit"></div></section><section class="inv-detail" aria-live="polite"></section></div>
      <div class="inv-section-label"><span>背包物品</span><b class="r-bag-count">00 / 12</b></div><div class="r-bag-grid inv-grid"></div>
      <div class="inv-drop-ground" data-drop-ground><span>↓</span><b>丢弃到地面</b><small>拖放物品到这里 · 可重新搜索拾取</small></div>
      <div class="inv-panel-foot"><span><i class="inv-drag-dot"></i>拖动整理装备 · 拖出背包即可丢弃</span><span>TAB 关闭</span></div>
    </div>
    <div class="r-search inv-panel" hidden>
      <div class="inv-panel-head"><div><span class="r-search-code">ENVIRONMENT // RECOVER</span><h3 class="r-search-title">场景物资</h3></div><button type="button" data-search-act="close">关闭 <kbd>ESC</kbd></button></div>
      <div class="r-search-layout">
        <section class="r-search-source"><div class="inv-section-label"><span>容器内物品</span><b>双向转移</b></div><div class="r-search-grid inv-grid" data-drop-container></div><button type="button" class="inv-take-all" data-search-act="all">全部拾取 <span>→</span></button><p class="inv-container-note">可拖入物品存放。取空后保持打开，关闭时可从原处继续搜索。</p><div class="inv-drop-ground" data-drop-ground><span>↓</span><b>丢弃到地面</b><small>生成可重新拾取的物资袋</small></div></section>
        <section class="r-search-carried"><div class="inv-section-label"><span>武器战备</span><b>02 SLOTS</b></div><div class="inv-kit r-search-kit"></div><div class="r-armor-kit"></div><div class="inv-section-label"><span>随身背包</span><b class="r-search-pack-count">00 / 12</b></div><div class="r-search-pack-grid inv-grid"></div><section class="inv-detail" aria-live="polite"></section></section>
      </div>
    </div>
    `;
  document.getElementById("ui").appendChild(root);
  const q = (sel) => root.querySelector(sel);
  const qa = (sel) => [...root.querySelectorAll(sel)];
  const armorBar = q(".r-armor .r-bar i");
  const armorText = q(".r-armor b");
  const skillName = q(".r-skill-name");
  const skillState = q(".r-skill-state");
  const skillSlot = q(".r-skill-slot");
  const skillMeter = q(".r-slot-meter i");
  const bandageCount = q(".r-bandage-count");
  const armorKitCount = q(".r-armor-kit-count");
  const packEl = q(".r-pack-text");
  const promptEl = q(".r-prompt");
  const progress = q(".r-progress");
  const progressBar = q(".r-progress i");
  const toastEl = q(".r-toast");
  const bag = q(".r-bag");
  const bagGrid = q(".r-bag-grid");
  const search = q(".r-search");
  const searchGrid = q(".r-search-grid");
  const searchPackGrid = q(".r-search-pack-grid");
  let toastTimer = 0;
  let lastBagItems = [];
  let searchState = null;
  let currentArmor = null;
  let armorSignature = "";
  let selection = null;
  let drag = null;
  let moving = false;
  let hovered = null;
  let suppressClickUntil = 0;
  root.style.display = "none";

  function selectedEntry() {
    if (!selection) return null;
    let entry = null;
    if (selection.zone === "bag") entry = lastBagItems[selection.index];
    else if (selection.zone === "container") entry = searchState?.items[selection.index];
    else if (selection.zone === "slot") entry = context.weapon?.slots[selection.index] ? { id: context.weapon.slots[selection.index], qty: 1 } : null;
    else if (selection.zone === "armor") entry = currentArmor?.id ? { ...currentArmor, qty: 1 } : null;
    if (!entry || (selection.id && selection.id !== entry.id)) { selection = null; return null; }
    return entry;
  }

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
  function renderCounts() {
    const text = `${String(lastBagItems.length).padStart(2, "0")} / 12`;
    q(".r-bag-count").textContent = text;
    q(".r-search-pack-count").textContent = text;
  }
  function renderDetail() {
    const entry = selectedEntry();
    qa("[data-select-zone]").forEach((element) => element.classList.toggle("selected", Boolean(selection && element.dataset.selectZone === selection.zone && Number(element.dataset.selectIndex) === selection.index)));
    if (!entry) {
      qa(".inv-detail").forEach((element) => { element.innerHTML = '<div class="inv-detail-empty"><span>ITEM INSPECT</span><b>选择一件物品</b><small>查看属性、装备、使用、存放或丢弃。</small></div>'; });
      return;
    }
    const def = itemDef(entry.id);
    const rarity = RARITY[def.rarity] || RARITY.common;
    const source = selection.zone;
    const canEquip = source === "bag" || source === "container";
    const stats = def.kind === "armor"
      ? `耐久 ${Math.ceil(entry.durability ?? def.durability)} / ${def.durability} · 减伤 ${Math.round(def.reduction * 100)}%`
      : def.kind === "weapon" ? `${def.class} · ${rarity.name}` : `${def.name} · ${rarity.name}`;
    const actions = [];
    if (canEquip && ["weapon", "armor"].includes(def.kind)) actions.push('<button type="button" class="primary" data-item-act="equip">装备</button>');
    if (source === "bag" && ["medical", "armor_kit", "ammo"].includes(def.kind)) actions.push('<button type="button" class="primary" data-item-act="use">使用</button>');
    if (source === "container") actions.push('<button type="button" class="primary" data-item-act="take">拾取</button>');
    if (source === "bag" && searchState) actions.push('<button type="button" data-item-act="store">存入容器</button>');
    actions.push('<button type="button" class="danger" data-item-act="drop">丢弃</button>');
    const markup = `<div class="inv-detail-head"><span>${rarity.name} // ${def.kind.toUpperCase()}</span><b>×${entry.qty}</b></div><h4>${def.name}</h4><p>${stats}</p><div class="inv-detail-actions">${actions.join("")}</div>`;
    qa(".inv-detail").forEach((element) => { element.innerHTML = markup; });
  }
  function renderSearch() {
    if (!searchState) return;
    searchGrid.innerHTML = inventoryGrid(searchState.items, 12, LOOT_ACTION);
    searchPackGrid.innerHTML = inventoryGrid(lastBagItems, 12, BAG_ACTION);
    renderKit();
    renderArmor(true);
    renderCounts();
    renderDetail();
  }
  function renderAll() {
    bagGrid.innerHTML = inventoryGrid(lastBagItems, 12, BAG_ACTION);
    if (searchState) renderSearch();
    renderKit();
    renderArmor(true);
    renderCounts();
    renderDetail();
  }
  function clearDrag() {
    const current = drag;
    drag = null;
    current?.ghost?.remove();
    try { if (current?.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId); } catch {}
    root.classList.remove("dragging");
    hovered?.classList.remove("drag-over");
    hovered = null;
  }
  function closeSearch() {
    search.hidden = true;
    searchState = null;
    selection = null;
    clearDrag();
  }
  function closeBag() {
    onCloseBag?.();
  }
  async function performMove(source, target) {
    if (moving) return { ok: false, reason: "正在处理上一次移动" };
    moving = true;
    root.classList.add("moving");
    try {
      const result = await onMoveEquipment?.(source, target);
      if (result && !result.ok && result.reason) toast(result.reason);
      if (result?.ok) {
        selection = null;
      }
      return result;
    } finally {
      moving = false;
      root.classList.remove("moving");
      renderAll();
    }
  }
  function itemAction(action) {
    const entry = selectedEntry();
    if (!entry) return;
    const source = { type: selection.zone, index: selection.index };
    if (action === "drop") performMove(source, { type: "ground" });
    else if (action === "use") onUseItem?.(entry.id, source.index);
    else if (action === "store") performMove(source, { type: "container" });
    else if (action === "take") performMove(source, { type: "bag" });
    else if (action === "equip") {
      const kind = itemDef(entry.id).kind;
      const index = kind === "weapon" ? (context.weapon.slots.findIndex((id) => !id) >= 0 ? context.weapon.slots.findIndex((id) => !id) : context.weapon.slot) : 0;
      performMove(source, { type: kind === "weapon" ? "slot" : "armor", index });
    }
  }
  root.addEventListener("click", (event) => {
    if (performance.now() < suppressClickUntil) return;
    const action = event.target.closest("[data-item-act]");
    const searchAction = event.target.closest("[data-search-act]");
    const bagAction = event.target.closest("[data-bag-act]");
    if (action) { itemAction(action.dataset.itemAct); return; }
    if (bagAction) { closeBag(); return; }
    if (searchAction && searchState) {
      if (searchAction.dataset.searchAct === "all") searchState.onTakeAll();
      else searchState.onClose();
      return;
    }
    const cell = event.target.closest("[data-select-zone]");
    if (!cell || !root.contains(cell)) return;
    selection = { zone: cell.dataset.selectZone, index: Number(cell.dataset.selectIndex), id: null };
    const entry = selectedEntry();
    if (entry) selection.id = entry.id;
    renderDetail();
  });
  root.addEventListener("dblclick", (event) => {
    const cell = event.target.closest("[data-select-zone]");
    if (!cell) return;
    selection = { zone: cell.dataset.selectZone, index: Number(cell.dataset.selectIndex), id: null };
    const entry = selectedEntry();
    if (!entry) return;
    selection.id = entry.id;
    const def = itemDef(entry.id);
    itemAction(selection.zone === "container" && !["weapon", "armor"].includes(def.kind) ? "take" : ["medical", "armor_kit", "ammo"].includes(def.kind) && selection.zone === "bag" ? "use" : selection.zone === "container" ? "take" : "equip");
  });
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
  function moveGhost(event) {
    if (!drag?.ghost) return;
    drag.ghost.style.left = `${event.clientX + 14}px`;
    drag.ghost.style.top = `${event.clientY + 12}px`;
  }
  root.addEventListener("dragstart", (event) => event.preventDefault());
  root.addEventListener("pointerdown", (event) => {
    if (moving || drag || event.button !== 0 || !event.isPrimary || event.target.closest("[data-item-act], [data-search-act], [data-bag-act]")) return;
    const bagCell = event.target.closest("[data-bag-index]");
    const kitCell = event.target.closest("[data-drag-slot]");
    const armorCell = event.target.closest("[data-drag-armor]");
    const lootCell = event.target.closest("[data-loot-index]");
    const element = bagCell || kitCell || armorCell || lootCell;
    const source = bagCell ? { type: "bag", index: Number(bagCell.dataset.bagIndex) }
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
    hovered?.classList.remove("drag-over");
    hovered = target?.element || null;
    hovered?.classList.add("drag-over");
  });
  root.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const source = { type: drag.type, index: drag.index };
    const active = drag.active;
    const target = active ? dropTarget(event.clientX, event.clientY) : null;
    const bounds = active && !bag.hidden ? bag.getBoundingClientRect() : null;
    const outsideBag = bounds && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
    clearDrag();
    if ((!target && !outsideBag) || moving) return;
    suppressClickUntil = performance.now() + 300;
    event.preventDefault();
    if (outsideBag || target?.type === "ground") performMove(source, { type: "ground" });
    else performMove(source, target);
  });
  root.addEventListener("pointercancel", clearDrag);
  root.addEventListener("lostpointercapture", (event) => { if (drag?.pointerId === event.pointerId) clearDrag(); });
  window.addEventListener("blur", clearDrag);
  window.addEventListener("keydown", (event) => {
    if (event.code !== "Tab") return;
    if (searchState) { event.preventDefault(); event.stopImmediatePropagation(); searchState.onClose(); }
    else if (!bag.hidden) { event.preventDefault(); event.stopImmediatePropagation(); closeBag(); }
  }, true);

  return {
    root,
    setVisible(visible) {
      root.style.display = visible ? "" : "none";
      root.classList.toggle("on", visible);
      if (!visible) { closeSearch(); bag.hidden = true; }
    },
    toast(text) {
      toastEl.textContent = text;
      toastEl.classList.remove("on");
      void toastEl.offsetWidth;
      toastEl.classList.add("on");
      toastTimer = 2.4;
    },
    bag(items) {
      lastBagItems = items;
      if (!drag) renderAll();
    },
    toggleBag(show) {
      bag.hidden = !show;
      clearDrag();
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
      armorBar.style.width = `${(view.armorRatio * 100).toFixed(0)}%`;
      q(".r-armor").classList.toggle("crit", view.armorRatio <= 0.35);
      armorText.textContent = `${Math.ceil(view.armor).toString().padStart(2, "0")} / ${view.armorMax}`;
      currentArmor = view.armorId ? { id: view.armorId, durability: view.armor } : null;
      if (!drag) renderArmor();
      skillName.textContent = view.skillName || view.skillText || "";
      skillState.textContent = view.skillReady ? "READY // 就绪" : `RECHARGE ${Math.ceil(view.skillCooldown || 0)}s`;
      skillSlot.classList.toggle("ready", view.skillReady);
      skillMeter.style.width = `${Math.max(0, Math.min(1, view.skillRatio ?? (view.skillReady ? 1 : 0))) * 100}%`;
      bandageCount.textContent = `×${view.bandages || 0}`;
      armorKitCount.textContent = `×${view.armorKits || 0}`;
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
