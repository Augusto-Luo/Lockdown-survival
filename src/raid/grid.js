// Fixed-slot inventory cells, armour and the two-slot field kit.
import { itemDef, RARITY, TIER_NAMES } from "./items.js";
import { WEIGHT } from "./weight.js";
import { itemIcon } from "../ui/item-icons.js";
export { itemIcon };

// Keep full names in the inspector and tooltip, use the model on narrow tiles.
const shortName = (def) => def.kind === "weapon" ? def.name.replace(/ [一-鿿]+$/, "") : def.name;
// What a double-click (or F over the cell) does to an item in the backpack.
export const QUICK_HINT = { medical: "双击使用", armor_kit: "双击修甲", ammo: "入包自动计入备弹", throwable: "双击设为投掷物", weapon: "双击装备", armor: "双击穿戴" };

export const kg = (value) => value > 0 && value < 1 ? `${Math.round(value * 1000)} g` : `${(Math.round(value * 10) / 10).toFixed(1)} kg`;
const escape = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

export function itemCell(entry, index = 0, action = "", { zone = "bag", ready = null } = {}) {
  const attributes = action.replaceAll("${index}", String(index));
  if (!entry) return `<div class="inv-cell empty" ${attributes}><span>${String(index + 1).padStart(2, "0")}</span></div>`;
  const def = itemDef(entry.id);
  if (!def) return "";
  const rarity = RARITY[def.rarity] || RARITY.common;
  const durability = def.kind === "armor" ? ` · 耐久 ${Math.ceil(entry.durability ?? def.durability)} / ${def.durability}` : "";
  const weight = (def.weight ?? 0) * entry.qty;
  const gear = def.kind === "weapon" || def.kind === "armor";
  const hint = zone === "container" ? "双击拾取 · Shift+点击快速转移" : `${QUICK_HINT[def.kind] || ""}${zone === "bag" ? " · 右键更多操作" : ""}`;
  const title = `${def.name} · ${rarity.name}${def.tier ? ` · ${TIER_NAMES[def.tier]}` : ""}${durability}${weight ? ` · ${kg(weight)}` : ""}\n${hint}`;
  return `<button type="button" class="inv-cell rarity-${def.rarity} kind-${def.kind}${gear ? " gear" : ""}${ready === entry.id ? " ready" : ""}" ${attributes} data-draggable="true" data-item-id="${entry.id}" aria-label="${escape(def.name)} ×${entry.qty}" title="${escape(title)}">
    <span class="inv-cell-index">${String(index + 1).padStart(2, "0")}</span><span class="inv-cell-qty">${def.kind === "ammo" ? `${entry.qty} 发` : `×${entry.qty}`}</span>
    ${def.tier ? `<span class="inv-cell-tier tier-${def.tier}">T${def.tier}</span>` : ""}
    <span class="inv-cell-icon">${itemIcon(entry.id)}</span><span class="inv-cell-name">${shortName(def)}</span>
    <span class="inv-cell-kg${gear ? " heavy" : ""}">${weight ? kg(weight) : ""}</span>
    ${ready === entry.id ? '<span class="inv-cell-ready">G</span>' : ""}
    ${def.kind === "armor" ? `<span class="inv-cell-armor"><i style="width:${Math.max(0, Math.min(1, (entry.durability ?? def.durability) / def.durability)) * 100}%"></i></span>` : ""}
  </button>`;
}

export function inventoryGrid(items, slots = 12, action = "", options = {}) {
  return Array.from({ length: slots }, (_, index) => itemCell(items[index], index, action, options)).join("");
}

export function kitCards(carry = [], active = 0) {
  return [0, 1].map((slot) => {
    const id = carry[slot];
    const def = id ? itemDef(id) : null;
    return `<div class="inv-kit-slot${def ? " equipped" : " empty"}${active === slot && def ? " active" : ""}${def ? ` tier-${def.tier}` : ""}" data-drop-slot="${slot}" data-drag-slot="${slot}" data-select-zone="slot" data-select-index="${slot}"${def ? ' data-draggable="true"' : ""} aria-label="${slot ? "副" : "主"}武器 ${def?.name || "空槽"}"${def ? ` title="${escape(`${def.name} · ${TIER_NAMES[def.tier]} · ${kg(def.weight)}\n双击切到手上 · 拖出面板丢弃`)}"` : ""}>
      <div class="inv-kit-meta"><span>0${slot + 1} // ${slot ? "副武器" : "主武器"}</span><i>${active === slot && def ? "手持" : def ? "READY" : "FIELD PICKUP"}</i></div>
      <div class="inv-kit-weapon">${def ? itemIcon(id) : '<span class="inv-kit-plus">+</span>'}</div>
      <b>${def ? shortName(def) : "空武器槽"}</b><small>${def ? `<em class="tier-${def.tier}">T${def.tier}</em> · ${itemDef(def.ammo).name}` : "拖入武器"}</small>
    </div>`;
  }).join("");
}

export function armorCard(armor) {
  const def = armor?.id ? itemDef(armor.id) : null;
  const ratio = def?.durability ? Math.max(0, Math.min(1, armor.durability / def.durability)) : 0;
  return `<div class="inv-armor-slot${def ? " equipped" : " empty"}" data-drop-armor data-drag-armor data-select-zone="armor" data-select-index="0"${def ? ' data-draggable="true"' : ""}>
    <div class="inv-kit-meta"><span>03 // 护甲</span><i>${def ? `${Math.round(def.reduction * 100)}% 减伤 · ${kg(def.weight)}` : "NO PROTECTION"}</i></div>
    <div class="inv-armor-icon">${def ? itemIcon(armor.id) : '<span class="inv-kit-plus">+</span>'}</div>
    <div class="inv-armor-copy"><b>${def?.name || "未装备护甲"}</b><small>${def ? `耐久 ${Math.ceil(armor.durability)} / ${def.durability}` : "拖入护甲"}</small><div class="inv-armor-meter"><i style="width:${ratio * 100}%"></i></div></div>
  </div>`;
}

// The load bar shown at the top of the backpack and next to the search panel's pack.
export function loadMeter(load) {
  if (!load) return "";
  const scale = load.free * 2.6; // the bar's right edge, in kg
  const fill = Math.min(1, load.load / scale);
  const free = Math.min(1, load.free / scale);
  const slow = Math.round((1 - load.speed) * 100);
  const drift = Math.round((1 / load.decel - 1) * 100);
  return `<div class="inv-load level-${load.level}" title="武器和护甲计入负重；药品、弹药、修甲包和投掷物前 ${WEIGHT.pouch} kg 不计">
    <div class="inv-load-head"><span>负重 // ${load.code}</span><b>${load.load.toFixed(1)} <small>/ ${load.free} kg</small></b><em>${load.name}</em></div>
    <div class="inv-load-bar"><i style="width:${(fill * 100).toFixed(1)}%"></i><s style="left:${(free * 100).toFixed(1)}%"></s></div>
    <div class="inv-load-foot"><span>机动 ${slow ? `−${slow}%` : "不受影响"}</span><span>急停惯性 ${drift ? `+${drift}%` : "正常"}</span></div>
  </div>`;
}
