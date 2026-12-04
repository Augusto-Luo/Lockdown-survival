// Fixed-slot inventory cells, armour and the two-slot field kit.
import { itemDef, RARITY } from "./items.js";

const ICONS = {
  weapon: '<svg viewBox="0 0 64 28"><path d="M3 9h35V5h12v4h9v5h-9v4H38l-4-4H23l-3 10h-9l2-12H7v4H3z"/></svg>',
  armor: '<svg viewBox="0 0 32 32"><path d="M16 3l11 5v8c0 7-4 11-11 14C9 27 5 23 5 16V8zM11 16l3 3 7-7"/></svg>',
  armor_kit: '<svg viewBox="0 0 32 32"><path d="M16 3l11 5v8c0 7-4 11-11 14C9 27 5 23 5 16V8zM16 10v12M10 16h12"/></svg>',
  medical: '<svg viewBox="0 0 32 32"><path d="M11 3h10v8h8v10h-8v8H11v-8H3V11h8z"/></svg>',
  ammo: '<svg viewBox="0 0 32 32"><path d="M8 25V9l3-6 3 6v16zM18 25V9l3-6 3 6v16zM6 25h20"/></svg>',
  valuable: '<svg viewBox="0 0 32 32"><path d="M16 3l12 13-12 13L4 16zM10 16l6 6 6-6-6-6z"/></svg>',
};

export function itemCell(entry, index = 0, action = "") {
  const attributes = action.replaceAll("${index}", String(index));
  if (!entry) return `<div class="inv-cell empty" ${attributes}><span>${String(index + 1).padStart(2, "0")}</span></div>`;
  const def = itemDef(entry.id);
  if (!def) return "";
  const rarity = RARITY[def.rarity] || RARITY.common;
  const tag = def.class || ({ armor_kit: "KIT", medical: "MED", ammo: "AMMO", valuable: "VAL", armor: "ARM" }[def.kind] || "ITEM");
  const durability = def.kind === "armor" ? ` · 耐久 ${Math.ceil(entry.durability ?? def.durability)} / ${def.durability}` : "";
  return `<button type="button" class="inv-cell rarity-${def.rarity} kind-${def.kind}" ${attributes} data-draggable="true" title="${def.name} · ${rarity.name}${durability}">
    <span class="inv-cell-index">${String(index + 1).padStart(2, "0")}</span><span class="inv-cell-qty">×${entry.qty}</span>
    <span class="inv-cell-icon">${ICONS[def.kind] || ICONS.valuable}</span><span class="inv-cell-tag">${tag}</span><span class="inv-cell-name">${def.name}</span>
    ${def.kind === "armor" ? `<span class="inv-cell-armor"><i style="width:${Math.max(0, Math.min(1, (entry.durability ?? def.durability) / def.durability)) * 100}%"></i></span>` : ""}
  </button>`;
}

export function inventoryGrid(items, slots = 12, action = "") {
  return Array.from({ length: slots }, (_, index) => itemCell(items[index], index, action)).join("");
}

export function kitCards(carry = [], active = 0) {
  return [0, 1].map((slot) => {
    const id = carry[slot];
    const def = id ? itemDef(id) : null;
    return `<div class="inv-kit-slot${def ? " equipped" : " empty"}${active === slot && def ? " active" : ""}" data-drop-slot="${slot}" data-drag-slot="${slot}" data-select-zone="slot" data-select-index="${slot}"${def ? ' data-draggable="true"' : ""} aria-label="${slot ? "副" : "主"}武器 ${def?.name || "空槽"}">
      <div class="inv-kit-meta"><span>0${slot + 1} // ${slot ? "SECONDARY" : "PRIMARY"}</span><i>${active === slot && def ? "IN HAND" : def ? "READY" : "FIELD PICKUP"}</i></div>
      <div class="inv-kit-weapon">${def ? ICONS.weapon : '<span class="inv-kit-plus">+</span>'}</div>
      <b>${def?.name || "空武器槽"}</b><small>${def ? `${def.class} · ${RARITY[def.rarity].name}` : "将背包武器拖到这里"}</small>
    </div>`;
  }).join("");
}

export function armorCard(armor) {
  const def = armor?.id ? itemDef(armor.id) : null;
  const ratio = def?.durability ? Math.max(0, Math.min(1, armor.durability / def.durability)) : 0;
  return `<div class="inv-armor-slot${def ? " equipped" : " empty"}" data-drop-armor data-drag-armor data-select-zone="armor" data-select-index="0"${def ? ' data-draggable="true"' : ""}>
    <div class="inv-kit-meta"><span>03 // BODY ARMOR</span><i>${def ? `${Math.round(def.reduction * 100)}% 减伤` : "NO PROTECTION"}</i></div>
    <div class="inv-armor-icon">${def ? ICONS.armor : '<span class="inv-kit-plus">+</span>'}</div>
    <div class="inv-armor-copy"><b>${def?.name || "未装备护甲"}</b><small>${def ? `耐久 ${Math.ceil(armor.durability)} / ${def.durability}` : "将背包护甲拖到这里"}</small><div class="inv-armor-meter"><i style="width:${ratio * 100}%"></i></div></div>
  </div>`;
}
