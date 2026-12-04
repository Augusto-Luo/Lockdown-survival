// Marathon-inspired loadout: large static operator card, kit presets, custom
// equipment and a warehouse column. Every raid starts with exactly one weapon.
import { ITEMS, itemDef, RARITY } from "../raid/items.js";
import { CHARACTERS } from "../raid/characters.js";
import { KITS, kitDef } from "../raid/kits.js";
import { inventoryGrid } from "../raid/grid.js";

export function createStashUI(context, inventory, { onDeploy, menus }) {
  const root = document.createElement("div");
  root.className = "stash";
  root.hidden = true;
  document.getElementById("ui").appendChild(root);
  let open = false;

  function kitWeapon(id) {
    if (!id) return `<div class="kit-slot empty"><span>02 // FIELD PICKUP</span><b>第二武器槽</b><p>未装备 · 在战区内搜刮获取</p></div>`;
    const def = itemDef(id);
    return `<div class="kit-slot equipped"><span>01 // PRIMARY</span><b>${def.name}</b><p>${def.class} · ${RARITY[def.rarity].name}</p><i></i></div>`;
  }

  function render() {
    const state = inventory.state;
    const loadout = state.loadout;
    const kit = kitDef(loadout.kit);
    const character = CHARACTERS[loadout.character] || CHARACTERS.warden;
    const isPreset = loadout.primary === kit.primary && loadout.armor === kit.armor;
    const others = state.stash.filter((entry) => !["weapon", "armor"].includes(itemDef(entry.id)?.kind));
    const weaponOptions = Object.values(ITEMS).filter((def) => def.kind === "weapon");
    const armorOptions = Object.values(ITEMS).filter((def) => def.kind === "armor");
    root.innerHTML = `
      <header class="stash-h"><div><h2>整备 // LOADOUT</h2><p>RUNNER KIT · EXTRACTION PROTOCOL</p></div><div class="credits">₡ ${state.credits.toLocaleString()}</div></header>
      <div class="marathon-loadout">
        <aside class="loadout-left">
          <div class="loadout-section-title"><span>角色外壳</span><small>OPERATOR</small></div>
          <div class="operator-tabs">${Object.entries(CHARACTERS).map(([id, def]) => `<button class="operator-tab${loadout.character === id ? " sel" : ""}" data-eq="character:${id}"><b>${def.name}</b><small>${def.skill}</small></button>`).join("")}</div>
          <div class="loadout-section-title"><span>装备方案</span><small>KIT PRESETS</small></div>
          <div class="kit-presets">${KITS.map((preset) => `<button class="kit-preset${loadout.kit === preset.id && isPreset ? " sel" : ""}" data-kit="${preset.id}"><span>${preset.code}</span><b>${preset.name} KIT</b><small>${preset.description}</small></button>`).join("")}</div>
          <div class="operator-stats"><div><span>最大生命</span><b>${100 + (character.maxHealthBonus || 0)}</b></div><div><span>移动修正</span><b>+${Math.round((character.speedBonus || 0) * 100)}%</b></div><div><span>技能冷却</span><b>${character.cooldown}s</b></div><div><span>搜刮修正</span><b>+${Math.round((character.lootSpeedBonus || 0) * 100)}%</b></div></div>
        </aside>
        <section class="operator-stage">
          <div class="operator-stage-top"><span>SELECTED OPERATOR</span><b>0${Object.keys(CHARACTERS).indexOf(loadout.character) + 1}</b></div>
          <img class="operator-hero" src="/operators/${loadout.character}-card.png" alt="${character.name}持枪姿态" />
          <div class="operator-hero-info"><span>${character.skill}</span><h2>${character.name}</h2><p>${character.passiveText}</p><i></i></div>
        </section>
        <section class="loadout-equipment">
          <div class="loadout-section-title"><span>${isPreset ? `${kit.name} KIT` : "CUSTOM KIT"}</span><small>MAX 2 WEAPONS</small></div>
          <div class="kit-slots">${kitWeapon(loadout.primary)}${kitWeapon(null)}</div>
          <p class="kit-rule">出击携带 1 把主武器；第二把武器只能在局内拾取。</p>
          <label class="loadout-select"><span>主武器 // PRIMARY</span><select data-loadout="primary">${weaponOptions.map((def) => `<option value="${Object.keys(ITEMS).find((id) => ITEMS[id] === def)}" ${loadout.primary === Object.keys(ITEMS).find((id) => ITEMS[id] === def) ? "selected" : ""}>${def.name} · ${def.class}</option>`).join("")}</select></label>
          <label class="loadout-select"><span>护甲 // ARMOR</span><select data-loadout="armor">${armorOptions.map((def) => `<option value="${Object.keys(ITEMS).find((id) => ITEMS[id] === def)}" ${loadout.armor === Object.keys(ITEMS).find((id) => ITEMS[id] === def) ? "selected" : ""}>${def.name} · 减伤 ${Math.round(def.reduction * 100)}%</option>`).join("")}</select></label>
          <div class="loadout-section-title supplies"><span>初始物资</span><small>INCLUDED</small></div>
          <div class="kit-supplies inv-grid">${inventoryGrid(kit.supplies, 4)}</div>
        </section>
        <aside class="loadout-warehouse">
          <div class="loadout-section-title"><span>仓库</span><small>${others.length} GROUPS</small></div>
          <div class="stash-items">${others.length ? others.map((entry) => `<div class="stash-item"><span>${itemDef(entry.id).name} ×${entry.qty}</span><button data-sell="${entry.id}">出售 ₡${itemDef(entry.id).value}</button></div>`).join("") : '<p class="stash-empty">暂无杂物。</p>'}</div>
        </aside>
      </div>
      <footer class="stash-actions"><div><b>${isPreset ? `${kit.code} READY` : "CUSTOM KIT READY"}</b><span>${itemDef(loadout.primary)?.name || "未选择主武器"} · ${character.name} · ${kit.supplies.length} 组初始物资</span></div><button data-act="back">返回</button><button class="deploy" data-act="deploy">出击 →</button></footer>`;
  }

  root.addEventListener("click", (event) => {
    const kitButton = event.target.closest("[data-kit]");
    const eq = event.target.closest("[data-eq]");
    const sell = event.target.closest("[data-sell]");
    const act = event.target.closest("[data-act]");
    if (kitButton) inventory.applyKit(kitButton.dataset.kit);
    else if (eq) {
      const [slot, id] = eq.dataset.eq.split(":");
      inventory.equip(slot, id);
    } else if (sell) inventory.sell(sell.dataset.sell, 1);
    else if (act) {
      if (act.dataset.act === "deploy") onDeploy();
      else if (act.dataset.act === "back") api.close();
      return;
    } else return;
    render();
  });
  root.addEventListener("change", (event) => {
    const select = event.target.closest("[data-loadout]");
    if (!select) return;
    inventory.equip(select.dataset.loadout, select.value);
    render();
  });

  const api = {
    get isOpen() { return open; },
    open() {
      open = true;
      root.hidden = false;
      render();
      menus && menus.show("none");
      context.input.setGameplay && context.input.setGameplay(false);
    },
    close() {
      open = false;
      root.hidden = true;
      menus && menus.show("title");
    },
    refresh: render,
  };
  return api;
}
