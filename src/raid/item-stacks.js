// Immutable stack operations shared by backpacks and containers.
// A capacity failure never partially consumes or merges the source items.
import { itemDef } from "./items.js";

export const cloneItems = (items) => items.map((entry) => ({ ...entry }));
const durabilityOf = (entry) => entry.durability ?? null;
const canStack = (a, b) => a.id === b.id && durabilityOf(a) === durabilityOf(b);

// Capacity for quick transfers. addItem below still commits exact quantities atomically.
export function roomFor(items, entry, limit, targetIndex = null) {
  const def = itemDef(entry.id);
  if (!def) return 0;
  const stack = def.stack || 1;
  const free = (other) => canStack(other, entry) ? Math.max(0, stack - other.qty) : 0;
  if (targetIndex != null) return items[targetIndex] ? free(items[targetIndex]) : items.length < limit ? stack : 0;
  return items.reduce((n, other) => n + free(other), Math.max(0, limit - items.length) * stack);
}

export function addItem(items, entry, limit = 12, targetIndex = null) {
  const def = itemDef(entry?.id);
  const qty = Math.floor(entry?.qty || 0);
  if (!def || qty < 1) return { ok: false, reason: "物品数据无效" };
  const next = cloneItems(items);
  let remaining = qty;
  const stack = def.stack || 1;
  if (targetIndex != null && next[targetIndex]) {
    const target = next[targetIndex];
    const room = canStack(target, entry) ? stack - target.qty : 0;
    if (room < qty) return { ok: false, reason: room > 0 ? "目标格无法容纳整组物品" : "目标格已有其他物品" };
    target.qty += qty;
    return { ok: true, items: next };
  }
  if (targetIndex == null) {
    for (const target of next) {
      if (!canStack(target, entry) || target.qty >= stack) continue;
      const moved = Math.min(stack - target.qty, remaining);
      target.qty += moved;
      remaining -= moved;
      if (!remaining) return { ok: true, items: next };
    }
  }
  while (remaining > 0) {
    if (next.length >= limit) return { ok: false, reason: "空间不足，物品未移动" };
    const moved = Math.min(stack, remaining);
    next.push({ ...entry, qty: moved });
    remaining -= moved;
  }
  return { ok: true, items: next };
}

export function removeItem(items, index, quantity = null) {
  if (!Number.isInteger(index) || !items[index]) return null;
  const next = cloneItems(items);
  const entry = next[index];
  const qty = quantity == null ? entry.qty : Math.floor(quantity);
  if (qty < 1 || qty > entry.qty) return null;
  if (qty === entry.qty) next.splice(index, 1);
  else next[index].qty -= qty;
  return { entry: { ...entry, qty }, items: next };
}

export function armorEntry(armor) {
  return armor?.id ? { id: armor.id, qty: 1, durability: armor.durability } : null;
}

// Tidy order for the backpack: time cores, guns, vests, then what is used most in a fight. Stacks of the same
// item (and the same durability) are merged as far as their stack size allows.
const KIND_ORDER = ["core", "weapon", "armor", "medical", "armor_kit", "ammo", "throwable"];
export function sortItems(items, limit = 12) {
  const rank = (entry) => {
    const def = itemDef(entry.id);
    const kind = KIND_ORDER.indexOf(def?.kind);
    return [kind < 0 ? KIND_ORDER.length : kind, -(def?.tier ?? 0), -(def?.heal ?? def?.repair ?? 0), entry.id, -(entry.durability ?? 0)];
  };
  const compare = (a, b) => {
    const ra = rank(a), rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i] ? -1 : 1;
    return 0;
  };
  let merged = [];
  for (const entry of cloneItems(items).sort(compare)) {
    const result = addItem(merged, entry, Infinity);
    if (result.ok) merged = result.items;
  }
  return merged.length <= limit ? merged : cloneItems(items);
}
