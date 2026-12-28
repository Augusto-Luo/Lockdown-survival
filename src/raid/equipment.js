// Atomic equipment, backpack, container and ground-transfer transactions.
// The UI proposes a plan; weapon/armour state commits only after it is accepted.
import { itemDef } from "./items.js";
import { addItem, cloneItems, removeItem, armorEntry, roomFor } from "./item-stacks.js";
import { equipVest } from "./armor.js";

const BAG_SLOTS = 12;
const CONTAINER_SLOTS = 12;
const equipmentKind = (type) => type === "slot" ? "weapon" : type === "armor" ? "armor" : null;
const validZone = (type) => ["bag", "slot", "armor", "container", "ground"].includes(type);
const sameCell = (a, b) => a.type === b.type && (a.index ?? null) === (b.index ?? null);

function reorder(items, source, target) {
  const next = cloneItems(items);
  if (target.index != null && target.index < next.length) {
    [next[source.index], next[target.index]] = [next[target.index], next[source.index]];
  } else {
    const [entry] = next.splice(source.index, 1);
    next.push(entry);
  }
  return next;
}

// source.qty (bag or container only) moves part of a stack; a bag-to-bag move with a part of a
// stack splits it into a new cell.
export function planRaidMove(state, source, target) {
  const { carry, bag, container = null, armor = null } = state;
  if (!Array.isArray(carry) || carry.length !== 2 || !Array.isArray(bag) || !source || !target || !validZone(source.type) || !validZone(target.type)) return { ok: false, reason: "战备状态无效" };
  if (source.type === "ground" || source.type === "container" && !Array.isArray(container) || target.type === "container" && !Array.isArray(container)) return { ok: false, reason: "拖放位置无效" };
  if (sameCell(source, target)) return { ok: false, reason: "" };
  // A time core never enters the pack: whoever takes it out of the box has it on them, and the
  // match's rules say who that is (`core`: nothing here has moved, src/raid/raid.js asks them).
  const lying = source.type === "container" ? container[source.index] : null;
  if (itemDef(lying?.id)?.kind === "core") return ["container", "ground"].includes(target.type) ? { ok: false, reason: target.type === "ground" ? "请先拾取容器物品" : "" }
    : { ok: true, core: lying.id, carry: [...carry], bag: cloneItems(bag), container: cloneItems(container), armor, active: carry[0] ? 0 : 1, moved: { ...lying }, dropped: [] };
  if (target.type === "container" && itemDef(container[target.index]?.id)?.kind === "core") target = { type: "container" };
  let partial = source.qty != null && ["bag", "container"].includes(source.type) ? Math.floor(source.qty) : null;
  const stack = source.type === "bag" ? bag[source.index] : source.type === "container" ? container?.[source.index] : null;
  if (partial != null && (!stack || !Number.isInteger(partial) || partial < 1 || partial > stack.qty)) return { ok: false, reason: "拆分数量无效" };
  const destination = target.type === "bag" ? bag : target.type === "container" ? container : null;
  if (stack && destination) {
    const next = { ok: true, carry: [...carry], bag: cloneItems(bag), container: container && cloneItems(container), armor, active: carry[0] ? 0 : 1, moved: { ...stack } };
    const other = destination[target.index];
    const limit = target.type === "bag" ? BAG_SLOTS : CONTAINER_SLOTS;
    const same = source.type === target.type;
    const space = roomFor(destination, stack, limit, target.index);
    if (other && space > 0) {
      // Merge into exactly the stack under the pointer, even if both grids are full.
      const qty = Math.min(partial ?? stack.qty, space);
      next[target.type][target.index].qty += qty;
      next[source.type][source.index].qty -= qty;
      if (!next[source.type][source.index].qty) next[source.type].splice(source.index, 1);
      next.moved.qty = qty;
      return next;
    }
    if (partial == null || partial === stack.qty) {
      if (same) {
        next[source.type] = reorder(destination, source, target);
        return next;
      }
      if (other && other.id !== stack.id) {
        next[target.type][target.index] = { ...stack };
        next[source.type][source.index] = { ...other };
        next.swapped = { ...other };
        return next;
      }
    } else if (same) {
      if (destination.length >= limit) return { ok: false, reason: "没有空格可以拆分" };
      next[source.type][source.index].qty -= partial;
      next.moved.qty = partial;
      next[source.type].push({ ...next.moved });
      return next;
    }
    if (!same && target.index == null && partial == null && space > 0 && space < stack.qty) {
      partial = space;
    }
  }
  if (source.type === target.type && destination) return { ok: false, reason: "此格为空" };
  if (source.type === "slot" && target.type === "slot") {
    if (![0, 1].includes(source.index) || ![0, 1].includes(target.index) || !carry[source.index]) return { ok: false, reason: "此战备槽为空" };
    const nextCarry = [...carry];
    [nextCarry[source.index], nextCarry[target.index]] = [nextCarry[target.index], nextCarry[source.index]];
    return { ok: true, carry: nextCarry, bag: cloneItems(bag), container: container && cloneItems(container), armor, active: target.index, moved: { id: carry[source.index], qty: 1 } };
  }

  let entry = null;
  if (source.type === "bag") entry = bag[source.index];
  else if (source.type === "container") entry = container[source.index];
  else if (source.type === "slot") entry = carry[source.index] ? { id: carry[source.index], qty: 1 } : null;
  else if (source.type === "armor") entry = armor?.id ? { ...armor, qty: 1 } : null;
  if (!entry || !itemDef(entry.id)) return { ok: false, reason: "没有可移动的物品" };
  if (partial != null) entry = { ...entry, qty: partial };
  if (source.type === "slot" && carry.filter(Boolean).length <= 1) return { ok: false, reason: "至少保留一把战备武器" };
  const targetKind = equipmentKind(target.type);
  if (targetKind && itemDef(entry.id).kind !== targetKind) return { ok: false, reason: targetKind === "armor" ? "这里只能放入护甲" : "此物品不能放入武器战备槽" };
  if (target.type === "slot" && ![0, 1].includes(target.index)) return { ok: false, reason: "拖放位置无效" };
  if (target.type === "ground" && source.type === "container") return { ok: false, reason: "请先拾取容器物品" };

  let nextCarry = [...carry];
  let nextBag = cloneItems(bag);
  let nextContainer = container && cloneItems(container);
  let nextArmor = armor ? { ...armor } : null;
  if (source.type === "bag" || source.type === "container") {
    const removed = removeItem(source.type === "bag" ? nextBag : nextContainer, source.index, partial);
    if (!removed) return { ok: false, reason: "物品已不在原位置" };
    if (source.type === "bag") nextBag = removed.items;
    else nextContainer = removed.items;
  } else if (source.type === "slot") {
    nextCarry[source.index] = null;
    if (!nextCarry[0]) [nextCarry[0], nextCarry[1]] = [nextCarry[1], null];
  } else if (source.type === "armor") nextArmor = null;

  if (targetKind) {
    const displaced = target.type === "slot" ? nextCarry[target.index] : nextArmor?.id;
    if (displaced) {
      const old = target.type === "armor" ? { ...nextArmor, qty: 1 } : { id: displaced, qty: 1 };
      const restored = addItem(nextBag, old, BAG_SLOTS);
      if (!restored.ok) return { ok: false, reason: "背包已满，无法放回被替换的装备" };
      nextBag = restored.items;
    }
    if (target.type === "slot") nextCarry[target.index] = entry.id;
    else nextArmor = { ...entry, qty: 1 };
  } else if (target.type === "bag" || target.type === "container") {
    const destination = target.type === "bag" ? nextBag : nextContainer;
    const result = addItem(destination, entry, target.type === "bag" ? BAG_SLOTS : CONTAINER_SLOTS, target.index ?? null);
    if (!result.ok) return { ok: false, reason: result.reason };
    if (target.type === "bag") nextBag = result.items;
    else nextContainer = result.items;
  }
  if (!nextCarry[0]) return { ok: false, reason: "至少保留一把战备武器" };
  return {
    ok: true,
    carry: nextCarry,
    bag: nextBag,
    container: nextContainer,
    armor: nextArmor,
    moved: { ...entry },
    dropped: target.type === "ground" ? [{ ...entry }] : [],
    active: target.type === "slot" ? target.index : nextCarry[0] ? 0 : 1,
  };
}

// Compatibility wrapper for the original two-slot weapon transaction tests.
export function planEquipmentMove(carry, items, source, target) {
  const plan = planRaidMove({ carry, bag: items }, source, target);
  return plan.ok ? { ...plan, items: plan.bag } : plan;
}

export async function moveEquipment(weapon, backpack, source, target) {
  const plan = planEquipmentMove(weapon.slots, backpack.items, source, target);
  if (!plan.ok) return plan;
  if (!(await weapon.setLoadout(plan.carry, plan.active))) return { ok: false, reason: "武器装配失败，物品未改变" };
  backpack.items = plan.items;
  return plan;
}

export async function moveRaidItem({ weapon, backpack, armor, container = null }, source, target) {
  const containerItems = Array.isArray(container) ? container : container?.items || null;
  const plan = planRaidMove({ carry: weapon.slots, bag: backpack.items, container: containerItems, armor: armorEntry(armor) }, source, target);
  if (!plan.ok || plan.core) return plan;
  const loadoutChanged = plan.carry.some((id, index) => id !== weapon.slots[index]);
  if (loadoutChanged && !(await weapon.setLoadout(plan.carry, plan.active))) return { ok: false, reason: "武器装配失败，物品未改变" };
  backpack.items = plan.bag;
  if (source.type === "armor" || target.type === "armor")
    equipVest(armor, plan.armor?.id, plan.armor?.durability);
  if (containerItems && plan.container) containerItems.splice(0, containerItems.length, ...plan.container);
  return plan;
}
