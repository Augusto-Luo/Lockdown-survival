// Extraction raid: loot containers, AI archetypes, extraction, settlement.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "../vendor/three-r180.js";
import { mountContainer } from "./container-models.js";
import { createMenus } from "../ui/menus.js";
import { createStashUI } from "../ui/stash.js";
import { createRaidOverlay } from "./overlay.js";
import { createInventory } from "./inventory.js";
import { itemDef, rollLoot, LOOT } from "./items.js";
import { createArmorState, equipVest, absorbDamage, repairArmor } from "./armor.js";
import { characterDef } from "./characters.js";
import { moveRaidItem } from "./equipment.js";
import { chooseSpawnPoint, isSafeGroundPoint, placeSquad, selectDistributedSpawns, selectReinforcements } from "./spawning.js";
import { updateExtraction } from "./extraction.js";
import { applyEnemyDifficulty, ENEMY_DIFFICULTY } from "../enemies/difficulty.js";
import { createUseAction } from "./use-action.js";

const TUNE = {
  extractSeconds: 8,
  extractUnlock: 120,
  reinforcementInterval: 120,
  reinforcementBatch: 4,
  searchSeconds: 1.8,
  interactRange: 2.4,
  maxEnemies: 14,
  squadSize: 4,
  minSpawnDistance: 28,
  squadMinDistance: 32,
  patrolRadius: 5.5,
};

function createRaidFlow(context) {
  const { player, input, enemies, hud, level, events } = context;
  // Patrols limit simultaneous attacks; an engaged Boss squad adds one token.
  // Archetype hearing keeps gunfire alerts local without a global aggro radius.
  Object.assign(enemies.TUNE, {
    sightRange: 22,
    hearRadius: 26,
    rallyRadius: 14,
    maxTokens: 2,
    maxTokensCrowd: 3,
  });
  const inventory = createInventory();
  const armor = createArmorState();
  const raid = {
    time: 0, raidId: 0, state: "title", skillCd: 0, search: null, extract: -1, armor,
    nextReinforcement: TUNE.reinforcementInterval, reinforcements: 0,
    extractionAnnounced: false, objectiveSecond: -1,
  };
  const useActions = createUseAction();
  context.raid = raid;
  const overlay = createRaidOverlay(context, {
    async onMoveEquipment(source, target) {
      const result = await moveRaidItem({ weapon: context.weapon, backpack: inventory.backpack, armor, container: raid.container ? { items: raid.container.loot } : null }, source, target);
      if (result.ok) {
        if (result.dropped?.length) createGroundDrop(result.dropped, player.pos);
        overlay.bag(inventory.backpack.items);
        overlay.toast(target.type === "ground" ? "已丢到地面，可按 F 重新搜回" : target.type === "container" ? "物品已存入容器" : source.type === "container" ? "物品已拾取" : "装备与背包已更新");
      }
      return result;
    },
    onUseItem: (id) => useConsumable(id),
    onCloseBag: () => toggleBag(false),
  });
  const rawDamage = player.damage.bind(player);
  const lootGroup = new Group();
  lootGroup.name = "raid-loot";
  context.scene.add(lootGroup);
  const containers = [];
  const drops = [];
  const dropMat = new MeshBasicMaterial({ color: 0x57c8ff });

  const menus = createMenus(context, {
    deploy: () => start(),
    resume: () => resume(),
    restart: () => start(),
    retry: () => start(),
    redeploy: () => start(),
    stash: () => stash.open(),
  });
  const stash = createStashUI(context, inventory, { onDeploy: () => start(), menus });

  const flow = {
    state: "title",
    inventory,
    stash,
    menus,
    start,
    update,
    pause,
    resume,
    snapshot: () => ({
      state: flow.state,
      time: raid.time,
      kills: context.combat?.stats.kills || 0,
      backpack: inventory.backpack.items.length,
      credits: inventory.state.credits,
      reinforcements: raid.reinforcements,
      nextReinforcementIn: Math.max(0, raid.nextReinforcement - raid.time),
      extractionUnlocked: raid.time >= TUNE.extractUnlock,
      extractionUnlockIn: Math.max(0, TUNE.extractUnlock - raid.time),
      boss: raid.squad ? {
        id: raid.squad.id,
        alive: enemies.list.filter((enemy) => enemy.alive && enemy.squadId === raid.squad.id).length,
        leaderAlive: enemies.list.some((enemy) => enemy.alive && enemy.squadId === raid.squad.id && enemy.squadRole === "leader"),
        phase: enemies.debug?.squads?.get(raid.squad.id)?.phase || "patrol",
        members: enemies.list.filter((enemy) => enemy.squadId === raid.squad.id).map((enemy) => ({
          id: enemy.id,
          role: enemy.squadRole,
          archetype: enemy.archetype,
          pos: enemy.pos.toArray().map((value) => +value.toFixed(2)),
          hp: +enemy.hp.toFixed(1),
          armor: +(enemy.armorDurability || 0).toFixed(1),
          mode: enemy.mode,
          order: enemy.squadOrder,
        })),
      } : null,
    }),
  };
  context.game = flow;

  function setState(state) {
    flow.state = state;
    events.emit("game:state", { state });
  }

  function clearLoot() {
    for (const c of containers) c.dispose();
    for (const d of drops) {
      lootGroup.remove(d.group);
      d.mesh.geometry.dispose();
    }
    containers.length = 0;
    drops.length = 0;
  }

  function placeContainers() {
    for (const point of level.supplyPoints || []) containers.push(mountContainer(point, lootGroup));
  }

  function classify(enemy, type) {
    applyEnemyDifficulty(enemy, type);
    enemy.setWeapon?.(ENEMY_DIFFICULTY[type].weapon);
    return enemy;
  }

  function spawnArchetypes() {
    const random = context.rng || Math.random;
    const startPos = raid.spawnPoint?.pos || player.pos;
    const candidates = (level.enemySpawns || []).filter((sp) =>
      sp.type === "ground" && sp.pos.distanceTo(startPos) >= TUNE.minSpawnDistance &&
      isSafeGroundPoint(context.physics, sp.pos) &&
      (!context.physics?.nav?.canReach || context.physics.nav.canReach(sp.pos, startPos)));
    const east = selectDistributedSpawns(candidates.filter((sp) => sp.pos.x > 60), random, 5, {
      sectorSize: 44, minSpacing: 18,
    });
    const remaining = candidates.filter((sp) => east.every((other) => other.pos.distanceTo(sp.pos) >= 18));
    const chosen = [...east, ...selectDistributedSpawns(remaining, random, TUNE.maxEnemies - east.length, {
      sectorSize: 44, minSpacing: 18,
    })];
    const roles = ["scav", "raider", "scav", "heavy", "raider", "scav", "raider", "heavy", "scav", "raider", "raider", "scav", "heavy", "raider"];
    for (let index = 0; index < chosen.length; index++) {
      const sp = chosen[index];
      const enemy = enemies.spawn("hound", sp.pos.clone(), { patrolRadius: TUNE.patrolRadius });
      if (enemy) classify(enemy, roles[index % roles.length]);
    }
    const squadPool = [...(level.enemySpawns || []), ...(level.coverPoints || [])]
      .map((entry) => entry.pos ? entry : { pos: entry })
      .filter((sp) => !sp.type || sp.type === "ground")
      .filter((sp) => isSafeGroundPoint(context.physics, sp.pos) &&
        (!context.physics?.nav?.canReach || context.physics.nav.canReach(sp.pos, startPos)))
      .filter((sp) => (level.playerStarts || []).every((start) => sp.pos.distanceTo(start.pos) >= TUNE.minSpawnDistance))
      .filter((sp) => chosen.every((other) => other.pos.distanceTo(sp.pos) >= 16));
    const squadSites = selectDistributedSpawns(squadPool, random, 16, {
      sectorSize: 44, minSpacing: 10,
    });
    let squadPoints = placeSquad(squadSites, startPos, random, context.physics, {
      size: TUNE.squadSize, minPlayerDistance: TUNE.squadMinDistance,
    });
    if (squadPoints.length < TUNE.squadSize) squadPoints = placeSquad(squadPool, startPos, random, context.physics, {
      size: TUNE.squadSize, minPlayerDistance: TUNE.squadMinDistance,
    });
    raid.squad = {
      id: `boss-squad-${raid.raidId}`,
      members: [],
      leaderId: null,
      center: squadPoints[0]?.clone() || null,
    };
    const squadRoles = ["boss", "guard", "guard", "guard"];
    squadPoints.forEach((pos, index) => {
      const squadRole = index === 0 ? "leader" : "guard";
      const enemy = enemies.spawn("hound", pos, {
        patrolRadius: 2.4,
        squadId: raid.squad.id,
        squadRole,
        squadSlot: [0, -1, 1, 2][index],
      });
      if (!enemy) return;
      classify(enemy, squadRoles[index]);
      if (index === 0) raid.squad.leaderId = enemy.id;
      raid.squad.members.push(enemy.id);
    });
  }

  function spawnReinforcements() {
    const regulars = enemies.list.filter((enemy) => enemy.alive && !enemy.squadId).length;
    const count = Math.min(TUNE.reinforcementBatch, TUNE.maxEnemies - regulars);
    if (count <= 0) return 0;
    const random = context.rng || Math.random;
    const chosen = selectReinforcements(level.enemySpawns || [], player.pos, context.physics, random, count, enemies.list);
    const roles = ["raider", "scav", "raider", "heavy"];
    let spawned = 0;
    for (const point of chosen) {
      const enemy = enemies.spawn("hound", point.pos.clone(), { patrolRadius: 6 });
      if (!enemy) continue;
      classify(enemy, roles[(raid.reinforcements + spawned) % roles.length]);
      enemy.reinforcement = true;
      enemy.issueMoveOrder?.(player.pos, player.pos);
      spawned++;
    }
    if (spawned > 0) {
      raid.reinforcements += spawned;
      overlay.toast(`敌方增援抵达 · ${spawned} 名敌人正在推进`);
    }
    return spawned;
  }

  function makeDrop(pos, table, items = null) {
    const group = new Group();
    const mesh = new Mesh(new BoxGeometry(0.28, 0.28, 0.28), dropMat);
    mesh.position.y = 0.2;
    group.add(mesh);
    group.position.copy(pos);
    lootGroup.add(group);
    const drop = {
      pos: pos.clone(), table, tier: table, group, mesh,
      loot: items ? items.map((entry) => ({ ...entry })) : null,
      ground: Boolean(items), opened: false,
      label: items ? "地面物资袋" : "敌方遗留物资",
      code: "FIELD // DROPPED EQUIPMENT",
      setOpened() {},
    };
    drops.push(drop);
    return drop;
  }

  function dropLoot(pos, table) {
    makeDrop(pos, table);
  }

  function createGroundDrop(items, pos) {
    const existing = drops.find((drop) => drop.ground && drop.loot && drop.pos.distanceTo(pos) < 1.2 && drop.loot.length + items.length <= 12);
    if (existing) {
      existing.loot.push(...items.map((entry) => ({ ...entry })));
      if (raid.container === existing) overlay.searchRefresh();
      return existing;
    }
    return makeDrop(pos, "supply", items);
  }

  function removeDrop(drop) {
    const index = drops.indexOf(drop);
    if (index < 0) return;
    lootGroup.remove(drop.group);
    drop.mesh.geometry.dispose();
    drops.splice(index, 1);
  }

  function nearest(list, range) {
    let best = null;
    let bestDist = range;
    for (const entry of list) {
      const dist = entry.pos.distanceTo(player.pos);
      if (dist < bestDist && Math.abs(entry.pos.y - player.pos.y) < 2.2) {
        best = entry;
        bestDist = dist;
      }
    }
    return best;
  }

  function cancelUseAction() {
    useActions.cancel();
    context.weapon.setUsing?.(false);
    if (context.weapon.debug) context.weapon.debug.noFire = false;
  }

  function closeContainer() {
    const target = raid.container;
    if (target) {
      target.opened = !target.loot?.length;
      target.setOpened?.(target.opened);
      if (target.ground && target.opened) removeDrop(target);
    }
    raid.container = null;
    overlay.closeSearch();
    if (flow.state === "playing") input.setGameplay && input.setGameplay(true);
    input.endFrame && input.endFrame();
  }

  function toggleBag(show) {
    if (raid.container) return;
    if (show) cancelUseAction();
    overlay.toggleBag(show);
    input.setGameplay && input.setGameplay(!show);
    if (show) input.exitLock && input.exitLock();
    else input.endFrame && input.endFrame();
  }

  function openContainer(target) {
    cancelUseAction();
    raid.container = target;
    if (!target.loot) {
      const count = 2 + Math.floor((context.rng ? context.rng() : Math.random()) * 2);
      const table = target.tier || target.table || "supply";
      target.loot = Array.from({ length: count }, () => ({ id: rollLoot(LOOT[table] || LOOT.supply, context.rng || Math.random), qty: 1 }));
    }
    target.opened = false;
    target.setOpened?.(true);
    input.setGameplay && input.setGameplay(false);
    input.exitLock && input.exitLock();
    overlay.openSearch({
      items: target.loot,
      label: target.label,
      code: target.code,
      onTakeAll: takeAllContainer,
      onClose: closeContainer,
    });
  }

  function takeAllContainer() {
    const target = raid.container;
    if (!target) return;
    let moved = 0;
    for (let index = target.loot.length - 1; index >= 0; index--) {
      if (!inventory.lootEntry(target.loot[index])) {
        overlay.toast("背包已满，剩余物品仍在容器中");
        break;
      }
      target.loot.splice(index, 1);
      moved++;
    }
    if (!moved && !target.loot.length) overlay.toast("容器是空的，可拖入物品存放");
    overlay.bag(inventory.backpack.items);
  }

  function start() {
    cancelUseAction();
    raid.container = null;
    overlay.closeSearch();
    stash.isOpen && stash.close();
    menus.show("none");
    enemies.clear();
    clearLoot();
    context.combat.reset();
    context.weapon.reset();
    const loadout = inventory.startRaid();
    const character = characterDef(loadout.character);
    raid.character = character;
    raid.spawnPoint = chooseSpawnPoint(level.playerStarts, context.rng || Math.random, context.physics) || level.playerStart;
    player.enabled = true;
    player.reset(raid.spawnPoint);
    player.maxHealth = 100 + (character.maxHealthBonus || 0);
    player.heal(player.maxHealth);
    equipVest(armor, loadout.armor);
    player.damage = (amount, source) => rawDamage(absorbDamage(armor, amount), source);
    for (const supply of loadout.supplies || [{ id: "bandage", qty: 2 }]) {
      inventory.loot(supply.id, supply.qty);
    }
    // Reset directly to the selected primary; select() would otherwise fill the
    // second slot with the newly chosen weapon after reset kept the old primary.
    context.weapon.setPrimary(loadout.primary);
    placeContainers();
    raid.raidId++;
    spawnArchetypes();
    Object.assign(raid, {
      time: 0, skillCd: 0, search: null, extract: -1, extractPoint: null,
      extractedAt: null, deadHandled: false, protectUntil: 6,
      nextReinforcement: TUNE.reinforcementInterval, reinforcements: 0,
      extractionAnnounced: false, objectiveSecond: -1,
    });
    player.invulnerable = true;
    overlay.bag(inventory.backpack.items, (id) => itemDef(id)?.name || id);
    overlay.setVisible(true);
    const extractionMarkers = (level.extractions || []).map((point) => ({
      id: point.id, kind: "extract", short: point.short, label: `${point.label} · 2 分钟后开启`, pos: point.pos,
    }));
    hud.setMarkers(extractionMarkers);
    hud.show(true);
    input.setGameplay && input.setGameplay(true);
    context.weapon.setVisible(true);
    hud.setObjective("搜刮战利品并坚守 · 撤离点");
    hud.setObjectiveCountdown?.(TUNE.extractUnlock);
    setState("playing");
    if (raid.squad?.members.length === TUNE.squadSize) hud.radio("Boss 卫队已进入战区：队长负责压制，三名护卫正在侧翼巡逻");
  }

  function pause() {
    if (flow.state !== "playing") return;
    setState("paused");
    input.setGameplay && input.setGameplay(false);
    input.exitLock && input.exitLock();
    context.audio.setPaused && context.audio.setPaused(true);
    menus.show("paused");
  }

  function resume() {
    if (flow.state !== "paused") return;
    menus.show("none");
    context.audio.setPaused && context.audio.setPaused(false);
    input.setGameplay && input.setGameplay(true);
    setState("playing");
  }

  function die() {
    cancelUseAction();
    const { lost } = inventory.die();
    overlay.setVisible(false);
    input.setGameplay && input.setGameplay(false);
    context.weapon.setVisible(false);
    menus.setDead({
      time: raid.time,
      kills: context.combat.stats.kills,
      accuracy: context.combat.stats.shots ? context.combat.stats.hits / context.combat.stats.shots : null,
    });
    setState("dead");
    menus.show("dead");
    inventory.recordKills(context.combat.stats.kills);
    overlay.toast(`阵亡，丢失 ${lost.length} 组物品`);
  }

  function extract() {
    cancelUseAction();
    const summary = inventory.extract();
    inventory.recordKills(context.combat.stats.kills);
    overlay.setVisible(false);
    input.setGameplay && input.setGameplay(false);
    context.weapon.setVisible(false);
    menus.setExtracted({
      time: raid.time,
      kills: context.combat.stats.kills,
      credits: summary.credits,
      items: summary.items.map((entry) => ({ ...entry, name: itemDef(entry.id)?.name || entry.id })),
      accuracy: context.combat.stats.shots ? context.combat.stats.hits / context.combat.stats.shots : null,
    });
    setState("extracted");
    menus.show("extracted");
  }

  function consumableIssue(def) {
    if (def.kind === "medical" && player.health >= player.maxHealth) return "生命值已满";
    if (def.kind === "armor_kit" && !armor.id) return "未装备护甲";
    if (def.kind === "armor_kit" && armor.durability >= armor.maxDurability) return "护甲耐久已满";
    return "";
  }

  function finishConsumable(id) {
    const def = itemDef(id);
    const entry = inventory.backpack.items.find((item) => item.id === id);
    if (!def || !entry) return;
    const issue = consumableIssue(def);
    if (issue) return overlay.toast(issue);
    entry.qty--;
    if (def.kind === "medical") {
      player.heal(def.heal);
      overlay.toast(`${def.name} +${def.heal} 生命`);
    } else if (def.kind === "armor_kit") {
      repairArmor(armor, def.repair);
      overlay.toast(`${def.name} +${def.repair} 耐久`);
    } else if (def.kind === "ammo") {
      context.weapon.addAmmo(def.rounds);
      overlay.toast(`${def.name} +${def.rounds} 备弹`);
    } else return;
    inventory.backpack.items = inventory.backpack.items.filter((item) => item.qty > 0);
    overlay.bag(inventory.backpack.items, (id2) => itemDef(id2)?.name || id2);
  }

  function useConsumable(id) {
    const def = itemDef(id);
    if (!def || useActions.current || raid.search || raid.extract >= 0) return;
    const entry = inventory.backpack.items.find((item) => item.id === id);
    if (!entry) return overlay.toast(`没有${def.name}`);
    const issue = consumableIssue(def);
    if (issue) return overlay.toast(issue);
    if (raid.container) closeContainer();
    if (["medical", "armor_kit"].includes(def.kind)) {
      useActions.begin(id, def.useTime);
      if (overlay.bagOpen) toggleBag(false);
      if (context.weapon.debug) context.weapon.debug.noFire = true;
    } else if (def.kind === "ammo") finishConsumable(id);
  }

  const projected = new Vector3();
  function updateSkillAndMarks(dt) {
    raid.skillCd = Math.max(0, raid.skillCd - dt);
    if (input.pressed && input.pressed("skill") && raid.skillCd <= 0) {
      raid.skillCd = raid.character.cooldown;
      raid.character.activate(context);
      overlay.toast(raid.character.skill + " 已发动");
    }
    // Ghost scan markers projected to screen space (only set by the pulse).
    const marks = [];
    for (const enemy of enemies.list) {
      if (!enemy.alive || !(enemy.markedUntil > raid.time)) continue;
      projected.copy(enemy.pos).setY(enemy.pos.y + 1.4).project(context.camera);
      if (projected.z < 1)
        marks.push([((projected.x * 0.5 + 0.5) * 100).toFixed(1), ((-projected.y * 0.5 + 0.5) * 100).toFixed(1)]);
    }
    overlayMarks(marks);
  }

  let markEls = [];
  function overlayMarks(marks) {
    while (markEls.length < marks.length) {
      const el = document.createElement("div");
      el.className = "r-mark";
      overlay.root.appendChild(el);
      markEls.push(el);
    }
    markEls.forEach((el, i) => {
      if (i < marks.length) {
        el.style.display = "";
        el.style.left = marks[i][0] + "%";
        el.style.top = marks[i][1] + "%";
      } else el.style.display = "none";
    });
  }

  function update(dt) {
    if (overlay.bagOpen && input.pressed && input.pressed("pause")) {
      toggleBag(false);
      return;
    }
    if (raid.container && input.pressed && input.pressed("pause")) {
      closeContainer();
      return;
    }
    if (input.pressed && input.pressed("pause")) {
      flow.state === "playing" ? pause() : flow.state === "paused" && resume();
      return;
    }
    if (flow.state !== "playing") return;
    raid.time += dt;
    if (raid.protectUntil && raid.time > raid.protectUntil) {
      player.invulnerable = false;
      raid.protectUntil = 0;
    }
    if (raid.time >= raid.nextReinforcement) {
      const cycles = Math.floor((raid.time - raid.nextReinforcement) / TUNE.reinforcementInterval) + 1;
      raid.nextReinforcement += cycles * TUNE.reinforcementInterval;
      spawnReinforcements();
    }
    const unlockIn = Math.max(0, TUNE.extractUnlock - raid.time);
    const unlockSecond = Math.ceil(unlockIn);
    if (unlockSecond > 0) {
      if (raid.objectiveSecond !== unlockSecond) {
        raid.objectiveSecond = unlockSecond;
        hud.setObjectiveCountdown?.(unlockSecond);
      }
    } else if (raid.objectiveSecond !== 0) {
      raid.objectiveSecond = 0;
      hud.setObjective("撤离点已开启 · 前往任一撤离点");
    }
    if (unlockIn === 0 && !raid.extractionAnnounced) {
      raid.extractionAnnounced = true;
      hud.radio("撤离点已开启，可以开始撤离");
      hud.setMarkers((level.extractions || []).map((point) => ({
        id: point.id, kind: "extract", short: point.short, label: point.label, pos: point.pos,
      })));
    }
    updateSkillAndMarks(dt);
    if (!player.alive) cancelUseAction();
    const useTick = useActions.update(dt);
    if (useTick?.completed) finishConsumable(useTick.action.id);
    context.weapon.setUsing?.(Boolean(useActions.current));
    if (context.weapon.debug) context.weapon.debug.noFire = Boolean(useActions.current);

    const crate = nearest(containers, TUNE.interactRange);
    const drop = nearest(drops, TUNE.interactRange);
    const transition = updateExtraction({
      points: level.extractions || [], position: player.pos,
      activePoint: raid.extractPoint, elapsed: raid.extract,
      interact: !useActions.current && !crate && !drop && !raid.container && !raid.search && (input.pressed?.("interact") || false),
      dt: Math.min(dt, Math.max(0, raid.time - TUNE.extractUnlock)),
      duration: TUNE.extractSeconds,
      enabled: raid.time >= TUNE.extractUnlock,
      unlockIn: Math.max(0, TUNE.extractUnlock - raid.time),
    });
    raid.extractPoint = transition.activePoint;
    raid.extract = transition.elapsed;
    if (transition.cancelled) overlay.toast("撤离中断");
    if (transition.completed) {
      raid.extractedAt = transition.activePoint?.id || null;
      raid.extract = -1;
      raid.extractPoint = null;
      extract();
      return;
    }
    let prompt = transition.prompt;
    let progress = transition.progress;
    const using = useActions.current;
    if (using) {
      const def = itemDef(using.id);
      prompt = `${def.kind === "armor_kit" ? "修复护甲" : `使用${def.name}`} · ${(using.duration - using.t).toFixed(1)}s`;
      progress = using.t / using.duration;
    } else if (raid.container) {
      // The search panel owns input; the simulation and AI keep running.
    } else if (raid.search) {
      raid.search.t += dt;
      progress = raid.search.t / raid.search.dur;
      prompt = "搜刮中…";
      if (raid.search.t >= raid.search.dur) {
        const target = raid.search.target;
        raid.search = null;
        openContainer(target);
      }
    } else if (raid.extract >= 0) {
      // An owned extraction always cancels and reports progress, even beside loot.
    } else if (crate) {
      prompt = crate.loot?.length ? `按 F 继续搜刮${crate.label}` : `按 F 搜索${crate.label}`;
      if (input.pressed && input.pressed("interact")) {
        if (crate.loot?.length) openContainer(crate);
        else {
          const speed = 1 + (raid.character.lootSpeedBonus || 0);
          raid.search = { target: crate, t: 0, dur: TUNE.searchSeconds / speed };
        }
      }
    } else if (drop) {
      prompt = `按 F 搜索${drop.label}`;
      if (input.pressed && input.pressed("interact")) openContainer(drop);
    }

    if (input.pressed && !raid.container) {
      input.pressed("use_bandage") && useConsumable("bandage");
      input.pressed("use_medkit") && useConsumable("medkit");
      input.pressed("use_armor") && useConsumable("armor_kit");
      !useActions.current && input.pressed("inventory") && toggleBag(!overlay.bagOpen);
    }

    if (!player.alive && !raid.deadHandled) {
      raid.deadHandled = true;
      die();
      return;
    }

    hud.setSurvival({
      wave: 1,
      alive: enemies.list.reduce((count, enemy) => count + (enemy.alive ? 1 : 0), 0),
      kills: context.combat.stats.kills,
      time: raid.time,
      phase: "raid",
    });
    overlay.update(dt, {
      armorId: armor.id,
      armor: armor.durability,
      armorMax: armor.maxDurability,
      armorRatio: armor.maxDurability ? armor.durability / armor.maxDurability : 0,
      skillName: raid.character.skill,
      skillCooldown: raid.skillCd,
      skillRatio: raid.character.cooldown ? 1 - raid.skillCd / raid.character.cooldown : 1,
      skillReady: raid.skillCd <= 0,
      bandages: inventory.backpack.items.filter((item) => item.id === "bandage").reduce((sum, item) => sum + item.qty, 0),
      armorKits: inventory.backpack.items.filter((item) => item.id === "armor_kit").reduce((sum, item) => sum + item.qty, 0),
      packText: `${String(inventory.backpack.items.length).padStart(2, "0")} / 12 · ₡ ${inventory.backpackValue()}`,
      prompt,
      progress,
      useId: using?.id || null,
      useKind: using ? itemDef(using.id)?.kind : null,
    });
  }

  events.on("enemy:killed", ({ enemy }) => {
    if (flow.state !== "playing" || !enemy) return;
    const type = enemy.archetype || "scav";
    dropLoot(enemy.pos.clone(), LOOT[type] ? type : "scav");
    if (type === "boss") {
      overlay.toast("Boss 队长已击杀，护卫失去协同指挥");
      hud.radio("敌方队长阵亡，剩余护卫正在独立交战");
    }
  });
  events.on("enemy:alert", ({ enemy, noise }) => {
    if (!noise && flow.state === "playing" && enemy?.archetype === "boss")
      hud.radio("Boss 队长已发现你：注意正面压制与两侧推进");
  });

  // Title uses an authored campus camera, never the live first-person view model.
  function showTitleCamera() {
    const shot = level.cinematicPath?.[0];
    if (shot?.pos && shot?.look) {
      context.camera.position.set(...shot.pos);
      context.camera.lookAt(...shot.look);
      context.camera.fov = 60;
      context.camera.updateProjectionMatrix();
    }
    player.enabled = false;
    input.setGameplay?.(false);
    context.weapon.setVisible(false);
    hud.show(false);
  }
  context.render.exposure = 1.25;
  context.scene.environmentIntensity = 1.1;
  context.ground.setRain?.(false);
  showTitleCamera();
  menus.show("title");
  return flow;
}

export { createRaidFlow };
