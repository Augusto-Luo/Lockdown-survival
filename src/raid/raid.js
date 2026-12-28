// Bounty extraction match: two teams of three insert, take a gate key off an elite squad, open the bunker
// gates, kill the Boss in the hall below and carry its core up out of the bunker to their own way
// out on the surface.
// This file is the glue: it picks the sites, builds the roster and the rules, feeds them the
// player's intent, and turns what the rules announce into HUD, props and the end screens.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "../vendor/three-r180.js";
import { mountContainer } from "./container-models.js";
import { createRaidOverlay } from "./overlay.js";
import { itemDef } from "./items.js";
import { createArmorState, equipVest, absorbDamage, repairArmor } from "./armor.js";
import { characterDef } from "./characters.js";
import { kitDef, kitReserve } from "./kits.js";
import { moveRaidItem } from "./equipment.js";
import { formationFits, isSafeGroundPoint, upperSquadPoints } from "./spawning.js";
import { RISK_NAMES, zoneRisk, enemyLoot, containerLoot } from "./risk.js";
import { createUseAction } from "./use-action.js";
import { createItemWheel, WHEEL_ITEMS } from "./item-wheel.js";
import { sortItems } from "./item-stacks.js";
import { loadEffects } from "./weight.js";
import { createThrowAction } from "../weapons/throw-action.js";
import { armKit } from "../weapons/linearms.js";
import { createThrowView } from "../weapons/throw-view.js";
import { createBountyProps } from "./bounty-props.js";
import { BOUNTY } from "../match/bounty-config.js";
import { matchConfig, distinctNames, squadmates, rescueLine, lossLine } from "../match/squad-view.js";
import { createRoster } from "../match/teams.js";
import { createBountyRules } from "../match/bounty-rules.js";
import { chooseMatchSites, clearDisc } from "../match/sites.js";
import { createHunterBots } from "../enemies/hunter-bots.js";
import { createThrowables } from "../weapons/throwables.js";
import { createBountyHud, clock } from "../ui/bounty-hud.js";
import { locationLabel, zoneAt } from "../world/region-query.js";
import { behindGates } from "../match/gates.js";
import { canHit } from "../combat/combatants.js";
import { createRandom } from "../core/random.js";
import { createMatchLink } from "../net/match-link.js";
import { createSpectator } from "./spectate.js";
import { CAMPUS_ARENA } from "../world/campus-level.js";
import { quitNote, seatId, subSeed } from "../net/sync.js";
import { SKIRMISH, isSkirmish } from "../match/skirmish-config.js";
import { createSkirmishRules } from "../match/skirmish-rules.js";
import { skirmishGoal, skirmishRows, skirmishScore, skirmishStatus, skirmishVerdict, ladderChips, ladderOf } from "../match/skirmish-view.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { insertSquad } from "../enemies/hunt-deployment.js";
import { openArena, closeArena, skirmishSites } from "./skirmish-arena.js";
import { createArenaFence } from "./arena-fence.js";
import { ROPE, ropeAt } from "../world/ropes.js";

const TUNE = {
  searchSeconds: 1.8,
  interactRange: 2.4,
};
const PLAYER = "player";
const FRAG_WARN = 13; // metres: a hostile frag nearer than this is marked on the HUD
// The local player's squad: set from the room's launch setup at every deployment.
let OWN = BOUNTY.teams[0].id;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function createRaidFlow(context, front) {
  const { player, input, enemies, hud, level, events } = context;
  // Attack tokens limit how many opponents press the player at once.
  // Archetype hearing keeps gunfire alerts local without a global aggro radius.
  Object.assign(enemies.TUNE, {
    sightRange: 22,
    hearRadius: 26,
    rallyRadius: 14,
    maxTokens: 2,
    maxTokensCrowd: 3,
  });
  const inventory = front.inventory;
  const armor = createArmorState();
  const raid = {
    ammo: inventory.ammo,
    time: 0, raidId: 0, state: "title", skillCd: 0, search: null, armor,
    rules: null, roster: null, sites: null, teams: [], config: BOUNTY,
    downed: false, held: 0, log: [], markerKey: "", fate: null, deploying: false, staged: false, afterlife: false,
    // what our team's perks do to the player: read by player.js, weapon.js and the use timers
    perkSpeed: 0, handling: 1,
    throwKind: "flashbang", gateOurs: false,
    // carried weight (src/raid/weight.js) and what the legs may do this frame: read by player.js
    load: null, motion: null,
    // A match shared with other pages (src/net/match-link.js): the link while this page is in it
    // or hosts it, `live` once it runs, the room's seed and the stream the deal is drawn from.
    net: null, live: false, seed: null, matchRng: null, attacker: null,
    // 3v3 对抗 (src/match/skirmish-rules.js): the arena the world is closed around, whether the
    // squads stand frozen before the match, whether this player is dead and waiting to be put
    // back (and watching), and the gun of the squad's ladder this player was last handed.
    arena: null, frozen: false, respawning: false, ladderGun: null,
  };
  const bots = createHunterBots(context);
  const bountyHud = createBountyHud(context);
  const props = createBountyProps(context.scene);
  const fence = createArenaFence(context.scene);
  const throwables = createThrowables(context);
  context.throwables = throwables;
  const useActions = createUseAction();
  const throwAction = createThrowAction();
  const throwArm = createThrowView(context);
  const wheel = createItemWheel();
  let equipmentMove = null;
  context.raid = raid;
  const overlay = createRaidOverlay(context, {
    async onMoveEquipment(source, target) {
      if (equipmentMove || useActions.current || raid.downed) return { ok: false, reason: "请先完成当前操作" };
      equipmentMove = moveRaidItem({ weapon: context.weapon, backpack: inventory.backpack, armor, container: raid.container ? { items: raid.container.loot } : null }, source, target);
      let result;
      try {
        result = await equipmentMove;
      } finally {
        equipmentMove = null;
      }
      if (result.ok) {
        if (result.dropped?.length) createGroundDrop(result.dropped, player.pos);
        overlay.bag(inventory.backpack.items);
        const moved = result.moved;
        const label = `${itemDef(moved.id).name} ×${moved.qty}`;
        if (target.type === "ground") overlay.toast(`已丢下 ${label} · 按 F 搜回`);
        else if (result.swapped) overlay.toast(`已交换 ${label} ↔ ${itemDef(result.swapped.id).name} ×${result.swapped.qty}`);
        else if (target.type === source.type) overlay.toast("物品位置已更新");
        else if (target.type === "container") overlay.toast(`已存入 ${label}`);
        else if (source.type === "container") overlay.toast(`已拾取 ${label}`);
        else overlay.toast("装备与背包已更新");
      }
      return result;
    },
    onUseItem: (id) => useConsumable(id),
    onCloseBag: () => toggleBag(false),
    onReadyThrowable(id) {
      if (!THROWN.includes(id) || !packCount(id)) return;
      raid.throwKind = id;
      overlay.toast(`投掷物：${itemDef(id).name} · 按 G 投出`);
    },
    onSort() {
      if (equipmentMove) return;
      inventory.backpack.items = sortItems(inventory.backpack.items, inventory.backpack.slots);
      overlay.bag(inventory.backpack.items);
      overlay.toast("背包已整理");
    },
    onTakeSupplies: () => takeAllContainer((entry) => itemDef(entry.id)?.kind !== "weapon" && itemDef(entry.id)?.kind !== "armor"),
    onSelectWeapon(slot) {
      if (equipmentMove || raid.downed || throwAction.active || !context.weapon.slots[slot]) return;
      context.weapon.select(slot);
    },
  });
  const rawDamage = player.damage.bind(player);
  const lootGroup = new Group();
  lootGroup.name = "raid-loot";
  context.scene.add(lootGroup);
  const containers = [];
  const drops = [];
  const dropMat = new MeshBasicMaterial({ color: 0x57c8ff });
  // What a match is dealt from: the room's seed when the authority sent one (every page of a
  // networked match then deals the same), else the page's own stream (?seed= keeps a solo run repeatable).
  const rngOf = () => raid.matchRng || context.rng || Math.random;
  const teamName = (id) => BOUNTY.teams.find((team) => team.id === id)?.name || id;
  const archetypeOf = (id) => BOUNTY.archetypes[id] || BOUNTY.archetypes[BOUNTY.mateDefault];

  // The entrance, the room, the lobby and the deployment sequence were there before the world
  // (src/raid/front.js): the match reaches the screens and the room through them.
  const { session, menus, prep, intro } = front;
  const openRoom = () => front.openRoom();

  const round = (pos) => [pos.x, pos.y, pos.z].map((value) => +value.toFixed(2));
  const flow = {
    state: "title",
    inventory,
    prep,
    menus,
    session,
    intro,
    start,
    update,
    pause,
    resume,
    openRoom,
    leaveMatch,
    // Leave a paused match for good: it counts as lost.
    abandon() {
      if (flow.state !== "paused") return;
      context.audio.setPaused && context.audio.setPaused(false);
      const report = { sting: "放弃对局", title: "放弃对局", line: "你中途离开了封锁区，记为一场失败。" };
      if (raid.net?.host) {
        // This page goes on refereeing for the others: only its own hunter leaves the match.
        raid.fate = report;
        raid.rules.forfeit(PLAYER);
        return;
      }
      conclude(false, report, { quit: true });
    },
    // A networked match is running through this page: the world keeps simulating whatever this
    // player's own screen shows (paused, dead, or the host back in the lobby). src/app/runtime.js
    get simulating() { return Boolean(raid.afterlife || (raid.net && raid.live)); },
    // Out of a match that goes on: the free camera, from the defeat screen (Esc comes back to it).
    spectate() {
      if (!raid.afterlife || flow.state !== "dead" || raid.arena) return;
      menus.show("none");
      spectator.start();
      input.setGameplay?.(true);
      setState("spectating");
    },
    // The room changed (src/raid/front.js). A match whose host has left the room is off for
    // everyone; the host hands the seat of a human who left to its AI.
    onRoom(room) {
      const setup = raid.setup;
      if (!setup?.host) return;
      const ours = room.phase === "launching" && room.match === setup.match;
      if (ours && !room.players[setup.host]) {
        if (raid.net) callOff("host");
        session.send({ type: "endMatch" });
      } else if (ours) raid.net?.onRoom(room);
      else if (raid.net && raid.live && !raid.rules.state.over) callOff("aborted"); // the room called the match back
    },
    // This player is leaving the room for good.
    left() {
      raid.afterlife = false;
      const net = raid.net;
      if (!net) return;
      raid.net = null;
      raid.live = false;
      net.host ? net.end() : net.quit();
    },
    get deploying() { return raid.deploying; },
    // A match is set up in the world (from start() until the way back to the lobby): the world
    // is drawn, also under the deployment sequence before the match goes live.
    get staged() { return raid.staged; },
    snapshot: () => {
      const rules = raid.rules;
      return {
        state: flow.state,
        time: raid.time,
        kills: context.combat?.stats.kills || 0,
        backpack: inventory.backpack.items.length,
        load: raid.load ? { kg: raid.load.load, over: raid.load.over, speed: +raid.load.speed.toFixed(3), decel: +raid.load.decel.toFixed(3), level: raid.load.name } : null,
        throw: throwAction.current ? { kind: throwAction.current.kind, phase: throwAction.phase, t: +throwAction.current.t.toFixed(2) } : null,
        record: { ...inventory.state.record },
        room: session.room ? { phase: session.room.phase, match: session.room.match, me: session.me, own: OWN, humans: session.room.order.length } : null,
        match: rules ? {
          timeLeft: +rules.timeLeft().toFixed(1),
          over: rules.state.over,
          boss: { alive: rules.state.boss.alive, pos: round(rules.state.boss.pos), label: rules.state.boss.label },
          gate: { state: rules.state.gate.state, left: +rules.state.gate.left.toFixed(1), sealed: props.sealed, points: rules.state.gates.map((gate) => ({ id: gate.id, pos: round(gate.pos) })) },
          elites: rules.state.elites.map((elite) => ({ id: elite.id, zone: elite.zone, alive: elite.alive, perk: elite.perk, pos: round(elite.pos) })),
          items: rules.state.items.map((item) => ({ id: item.id, kind: item.kind, state: item.state, carrier: item.carrier, pos: round(item.pos) })),
          perks: rules.perksOf(OWN),
          bounties: rules.state.bounties.map((bounty) => ({ id: bounty.id, state: bounty.state, carrier: bounty.carrier, team: bounty.team, pos: round(bounty.pos) })),
          extractions: rules.state.extractions.map((point) => ({ id: point.id, team: point.team, pos: round(point.pos) })),
          extracting: [...rules.state.extracting].map(([team, entry]) => ({ team, point: entry.point, progress: +entry.progress.toFixed(2) })),
          wiped: [...rules.state.wiped],
          player: { status: rules.statusOf(PLAYER), carrying: rules.carrying(PLAYER), key: rules.holdsKey(PLAYER), bleed: +rules.bleedLeft(PLAYER).toFixed(1), revivesLeft: rules.revivesLeft(PLAYER) },
          teams: raid.teams.map((team) => ({ id: team.id, start: round(team.start.pos), members: team.members.map((member) => ({ ...member, status: rules.statusOf(member.id) })) })),
          skirmish: raid.arena ? { arena: raid.arena.id, phase: rules.state.phase, left: +rules.state.left.toFixed(1), ladder: Object.fromEntries(raid.teams.map((team) => [team.id, { ...rules.state.ladder[team.id], weapon: rules.weaponOf(team.id) }])), score: { ...rules.state.score }, frozen: raid.frozen, respawning: raid.respawning, respawnLeft: +rules.respawnLeft(PLAYER).toFixed(1), gun: context.weapon.id } : null,
        } : null,
        bots: bots.status().map((bot) => ({ ...bot, pos: round(bot.pos), health: +bot.health.toFixed(1) })),
        garrison: enemies.list.filter((enemy) => enemy.alive && !enemy.hunter).length,
        net: raid.net ? raid.net.snapshot() : null,
      };
    },
    // Debug and test handles (window.__G.game.debug): the live match objects.
    debug: { raid, bots, bountyHud, props, fence, throwables, throwAction, inventory, overlay, session, conclude: (won, report) => conclude(won, report) },
  };
  context.game = flow;

  function setState(state) {
    flow.state = state;
    events.emit("game:state", { state });
  }

  function clearLoot() {
    for (const c of containers) c.dispose?.();
    for (const d of drops) {
      lootGroup.remove(d.group);
      d.mesh.geometry.dispose();
    }
    containers.length = 0;
    drops.length = 0;
  }

  function placeContainers() {
    for (const [index, point] of (level.supplyPoints || []).entries()) {
      const container = mountContainer(point, lootGroup);
      container.seedKey = `crate:${index}`;
      container.risk = zoneRisk(point.pos);
      container.label += " · " + RISK_NAMES[container.risk];
      containers.push(container);
    }
  }

  // Compass and world markers follow the match, and only ever show what our team knows: the
  // strongholds while the gates are sealed, the bunker doors once a key is in play, then the lair,
  // the bounty, our own way out and the squadmates. Rebuilt only when that set changes.
  function refreshMarkers(force = false) {
    const rules = raid.rules;
    if (!rules) return;
    const { state } = rules, view = rules.view(OWN);
    const carrying = state.bounties.some((bounty) => bounty.state === "carried" && bounty.team === OWN);
    const holdsKey = view.keys.length > 0, sealed = view.gate.state === "sealed", open = view.gate.state === "open";
    const below = behindGates(raid.sites.gates, player.pos); // past the gates
    const mates = squad().map((mate) => ({ ...mate, status: rules.statusOf(mate.id) }));
    // somebody else's frag close enough to hurt: it gets a warning mark until it goes off
    const frags = throwables.grenades.filter((grenade) => grenade.kind === "frag" && grenade.by !== PLAYER &&
      raid.roster.hostile(grenade.by, PLAYER) && grenade.pos.distanceToSquared(player.pos) < FRAG_WARN ** 2);
    const key = [
      frags.map((grenade) => grenade.id).join(","),
      view.gate.state, state.boss.alive, carrying, holdsKey, below, mates.map((mate) => mate.status).join(","), view.perks.join(","),
      view.elites.map((elite) => +elite.cleared).join(""),
      ...view.items.map((item) => `${item.id}:${item.pos.x.toFixed(1)},${item.pos.z.toFixed(1)}`),
      ...state.bounties.map((bounty) => `${bounty.state}:${bounty.team}:${bounty.pos.x.toFixed(1)},${bounty.pos.z.toFixed(1)}`),
    ].join("|");
    if (!force && key === raid.markerKey) return;
    raid.markerKey = key;
    const markers = [];
    const perkName = (perk) => BOUNTY.perks[perk]?.name || "特性";
    if (!below) {
      for (const elite of view.elites) {
        if (elite.cleared) continue;
        markers.push({ id: elite.id, kind: "elite", short: `精英·${perkName(elite.perk)}`, label: `精英据点 · ${elite.label}`, pos: elite.pos, compassOnly: holdsKey || !sealed });
      }
      // the doors matter once somebody can open them
      if (holdsKey || !sealed) for (const gate of view.gate.points) markers.push({ id: gate.id, kind: "gate", short: `闸门${gate.short || ""}`, label: gate.label, pos: gate.pos });
    }
    for (const item of view.items) {
      if (item.kind === "key" ? !sealed : view.perks.includes(item.perk)) continue;
      markers.push({ id: item.id, kind: item.kind === "key" ? "key" : "chip", short: item.kind === "key" ? "密钥" : perkName(item.perk), label: item.kind === "key" ? "闸门密钥" : `特性芯片 · ${perkName(item.perk)}`, pos: item.pos });
    }
    if (open && state.boss.alive) markers.push({ id: "lair", kind: "lair", short: "BOSS", label: `Boss · ${state.boss.label || "地下掩体"}`, pos: state.boss.pos, compassOnly: !below });
    for (const bounty of state.bounties) {
      if (bounty.state === "ground") markers.push({ id: bounty.id, kind: "prize", short: "赏金", label: bounty.name, pos: bounty.pos });
      // someone else's: the spot where they were last given away
      else if (bounty.state === "carried" && bounty.team !== OWN) markers.push({ id: bounty.id, kind: "threat", short: "赏金", label: bounty.name, pos: bounty.pos });
    }
    // Our way out is ours alone: on the compass once the gates are open, in the world once we hold the core.
    if (view.extraction && open) markers.push({ id: view.extraction.id, kind: "exit", short: "撤离", label: view.extraction.label, pos: view.extraction.pos, compassOnly: !carrying });
    for (const grenade of frags) markers.push({ id: `frag-${grenade.id}`, kind: "threat frag", short: "手雷", label: "手雷", pos: grenade.pos });
    for (const mate of mates) if (mate.status !== "dead") markers.push({
      id: `mate-${mate.id}`, kind: mate.status === "downed" ? "mate down" : "mate", short: mate.status === "downed" ? `${mate.name}倒地` : mate.name, label: mate.name, pos: mate.body.pos,
    });
    hud.setMarkers(markers);
  }

  function makeDrop(pos, table, items = null, seedKey = null) {
    const group = new Group();
    const mesh = new Mesh(new BoxGeometry(0.28, 0.28, 0.28), dropMat);
    mesh.position.y = 0.2;
    group.add(mesh);
    group.position.copy(pos);
    lootGroup.add(group);
    const drop = {
      pos: pos.clone(), table, tier: table, group, mesh, seedKey,
      loot: items ? items.map((entry) => ({ ...entry })) : null,
      ground: Boolean(items), opened: false,
      label: items ? "地面物资袋" : "敌方遗留物资",
      code: "FIELD // DROPPED EQUIPMENT",
      setOpened() {},
    };
    drops.push(drop);
    return drop;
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
    if (context.weapon.debug) context.weapon.debug.noFire = raid.downed;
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
    if (raid.container || (show && throwAction.active)) return;
    // 3v3 对抗: the gun is the ladder's and nothing changes hands, so there is no pack to manage.
    if (show && raid.arena) return overlay.toast("3v3 对抗不开背包：武器随等级发放 · 4 用补给 · G 投掷");
    if (show) {
      cancelUseAction();
      context.weapon.interrupt?.();
    }
    overlay.toggleBag(show);
    input.setGameplay?.(!show && flow.state === "playing");
    if (!show) input.endFrame?.();
  }

  function openContainer(target) {
    cancelUseAction();
    context.weapon.interrupt?.();
    raid.container = target;
    if (!target.loot) {
      // In a networked match a crate or a body holds the same on every page that opens it.
      const random = raid.seed != null && target.seedKey ? createRandom(subSeed(raid.seed, target.seedKey)) : context.rng || Math.random;
      target.loot = target.table ? enemyLoot(target.table, random) : containerLoot(target.tier, target.risk, random);
    }
    target.opened = false;
    target.setOpened?.(true);
    bountyHud.toggleMap(false);
    input.setGameplay && input.setGameplay(false);
    overlay.openSearch({
      items: target.loot,
      label: target.label,
      code: target.code,
      onTakeAll: takeAllContainer,
      onClose: closeContainer,
    });
  }

  function takeAllContainer(filter = null) {
    const target = raid.container;
    if (!target || equipmentMove) return;
    const { moved, blocked } = inventory.takeAll(target.loot, typeof filter === "function" ? filter : null);
    if (blocked) overlay.toast("背包已满，剩余物品仍在容器中");
    else if (!moved && !target.loot.length) overlay.toast("容器是空的，可拖入物品存放");
    else if (!moved && filter) overlay.toast("容器里没有补给");
    overlay.bag(inventory.backpack.items);
  }

  // ---------------------------------------------------------------- match setup

  // An insertion per team and the elite strongholds on the surface, the lair in the hall and a way out
  // per team back on the surface, all on ground a body can reach (the nav mesh is baked with the
  // gates open).
  // Where our squad went in over the last few matches of this page: the next insertion is elsewhere.
  const recentStarts = [];
  function pickSites(rng, shared = false) {
    const physics = context.physics;
    const anchor = level.playerStart?.pos;
    const reachable = (pos) => isSafeGroundPoint(physics, pos) && (!anchor || !physics.nav?.canReach || physics.nav.canReach(anchor, pos));
    const starts = (level.playerStarts || []).filter((point) => reachable(point.pos));
    const candidates = (level.enemySpawns || []).filter((entry) => entry.type !== "air" && reachable(entry.pos));
    return chooseMatchSites({
      starts,
      candidates,
      upper: upperSquadPoints(physics, anchor, { minY: BOUNTY.elites.upper.minY, size: BOUNTY.garrison.eliteSquad.length }),
      hall: (level.hall || []).filter((point) => reachable(point.pos)),
      gates: level.gates || [],
      shafts: level.shafts || [],
      zoneOf: (pos) => zoneAt(pos.x, pos.z, pos.y)?.code,
      labelOf: (pos) => locationLabel(pos.x, pos.z, pos.y),
      squadFits: (pos) => clearDisc((point) => isSafeGroundPoint(physics, point), pos),
      lairFits: (pos) => clearDisc((point) => isSafeGroundPoint(physics, point), pos, BOUNTY.lairClear) &&
        formationFits(physics, pos, BOUNTY.garrison.bossSquad.length),
      rng,
      // What one page remembers must not sway a deal every page has to make alike.
      own: shared ? null : OWN,
      recent: shared ? [] : recentStarts,
    });
  }

  // The room's squads, seat by seat: the local human is the player, every other seat a body with
  // that seat's behaviour and kit. Over a relay the other humans play their own seats from their
  // own pages (src/net/match-link.js); in a room of one's own a bot carries their kit.
  function buildMatch(setup) {
    OWN = setup.own;
    const channel = session.channel;
    const net = channel && setup.host && setup.seed != null
      ? createMatchLink(context, { channel, me: session.me, setup, hooks: netHooks }) : null;
    raid.seed = net ? setup.seed : null;
    raid.matchRng = setup.seed != null ? createRandom(setup.seed) : null;
    const rng = rngOf();
    const config = matchConfig(setup.settings); // the room sets the clock, or another mode
    // 3v3 对抗: no sites to pick. The world closes around the arena and each squad starts at one end.
    const skirmish = isSkirmish(config);
    setArena(skirmish ? openArena(config.arena, { physics: context.physics, gates: level.gates || [], rng }) : null);
    const picked = skirmish ? { teams: config.teams.map((team, index) => ({ id: team.id, start: arenaStart(raid.arena.spawns[index]) })) } : pickSites(rng, Boolean(net));
    const roster = createRoster();
    roster.add({ id: PLAYER, team: OWN, kind: "player", name: "你", body: player });
    const teams = picked.teams.map(({ id, start }) => {
      const team = setup.teams.find((entry) => entry.id === id);
      const names = distinctNames(team.members.map((member, index) => member.local ? "你"
        : member.kind === "human" ? (net ? member.name : `${member.name}（AI 代打）`) : id === OWN ? member.name : `${team.name}-${index + 1}`));
      const members = team.members.map((member, index) => member.local
        ? { id: PLAYER, slot: "player", name: "你" }
        : { id: seatId(id, index), slot: member.archetype, kit: member.kit, character: member.character || null, name: names[index],
          human: net && member.kind === "human" ? member.id : null });
      return { id, opening: team.opening, start: { ...start, pos: start.pos.clone() }, members };
    });
    const sites = skirmish ? skirmishSites(raid.arena, { gates: level.gates || [], shafts: level.shafts || [] })
      : { lair: picked.lair, elites: picked.elites, gates: picked.gates, shafts: picked.shafts, extractions: picked.extractions };
    // One page referees a networked match; the others mirror what it decides.
    const mirror = Boolean(net && !net.host);
    const rules = skirmish
      ? createSkirmishRules({ roster, sites, config, emit: onRulesEvent, mirror })
      : createBountyRules({ roster, sites, config, emit: onRulesEvent, mirror });
    Object.assign(raid, { rules, roster, sites, teams, config });
    bots.begin({ roster, rules, teams, sites, rng, config, net });
    props.begin(sites, { team: OWN, physics: context.physics, terminals: !skirmish });
    const ours = teams.find((team) => team.id === OWN);
    // Dealt for everybody, each human stands on their own spot of the ring; alone, in its middle.
    const spawn = ownSpawn(ours, net);
    if (net) {
      net.begin({ roster, rules, sites, spot: spawn.pos, weapon: skirmish ? rules.weaponOf(OWN) : context.weapon.id });
      raid.net = net;
    } else if (!skirmish) {
      recentStarts.unshift(ours.start.pos.clone());
      recentStarts.length = Math.min(recentStarts.length, 3);
    }
    return spawn;
  }

  // Where this page's player stands when the squad is put down (`look`: an arena's end, see arenaStart).
  const ownSpawn = (ours, net) => ({ ...ours.start, pos: (net && ours.spot ? ours.spot : ours.start.pos).clone(), yaw: ours.start.look ?? ours.start.yaw });

  // ---------------------------------------------------------------- 3v3 对抗 (src/match/skirmish-rules.js)

  // An arena's end as a squad's start. Bodies face +z at yaw 0, the player's camera -z: `look` is the player's.
  const arenaStart = (spawn) => ({ pos: spawn.pos.clone(), yaw: spawn.yaw + Math.PI, look: spawn.yaw });
  // The gun a rung of the ladder puts in the hand comes with a kit gun's reserve (src/raid/kits.js).
  const ladderReserve = (id) => kitReserve(ARSENAL.find((def) => def.id === id)?.reserve || 0);

  // The world closes around a skirmish's arena (its limit on the nav mesh and for every body, the
  // fence to see, the map batches out of sight switched off); null opens it again.
  function setArena(arena) {
    if (!arena && raid.arena) closeArena(context.physics);
    raid.arena = arena;
    raid.frozen = false;
    fence.show(arena, context.physics);
    level.cullArena?.(arena);
    spectator.confine(arena?.box || null);
  }

  // Where one body is put back: a spot of its own around that end of the arena.
  function respawnPoint(side) {
    const end = arenaStart(raid.arena.spawns[side] || raid.arena.spawns[0]);
    try {
      end.pos.copy(insertSquad(context.physics, end.pos, 1, Math.random)[0]);
    } catch {
      // the end's own middle will do
    }
    return end;
  }

  // The squad's rung of the ladder says which gun this player holds: `draw` lowers the old one
  // and brings the new one up; without it the gun is simply there (the player is being put back).
  function takeGun(gun, draw = true) {
    raid.ladderGun = gun;
    context.weapon.issue(gun, ladderReserve(gun), draw);
  }

  // The rules put a seat back on its feet. Every page gives the bodies it shows a new one at that
  // end of the arena (a puppet is then moved by its owner's reports) and puts its own player back.
  function respawn({ id, side }) {
    const arena = raid.arena;
    if (!arena || !raid.rules) return;
    raid.markerKey = "";
    if (id !== PLAYER) {
      const at = respawnPoint(side);
      if (bots.respawn(id, at.pos, at.yaw)) raid.net?.revived(id);
      return;
    }
    // This page's player may be out of the match for good (the host back in its lobby).
    if (!(raid.respawning || inMatch()) || raid.rules.left(PLAYER)) return;
    const at = respawnPoint(side);
    raid.spawnPoint = { ...at, yaw: at.look };
    if (raid.respawning) {
      // up from where they fell: the view is the player's own again (player.reset rights it)
      raid.respawning = false;
      overlay.setVisible(true);
    }
    cancelUseAction();
    throwAction.cancel();
    throwArm.reset();
    wheel.reset();
    player.detached = false;
    player.downed = false;
    player.reset(raid.spawnPoint);
    player.maxHealth = 100 + (raid.character.maxHealthBonus || 0);
    player.heal(player.maxHealth);
    player.damage = hurtPlayer;
    equipVest(armor, kitDef(inventory.state.loadout.kit).armor);
    context.weapon.reset();
    inventory.restock();
    takeGun(raid.rules.weaponOf(OWN), false);
    context.weapon.setVisible(true);
    if (context.weapon.debug) context.weapon.debug.noFire = false;
    overlay.bag(inventory.backpack.items, (id) => itemDef(id)?.name || id);
    Object.assign(raid, { skillCd: 0, search: null, downed: false, fate: null, motion: null });
    setMap(false);
    refreshMarkers(true);
  }

  // A squad stepped up the ladder: its bodies hold the next gun (this player's own comes up in
  // update(), which reads the rung); ours also get their kit's supplies topped up and the grenade
  // the rules drew.
  function ladderUp({ team, weapon, gift }) {
    bots.arm(team, weapon, gift);
    if (team !== OWN) return;
    const gun = itemDef(weapon)?.name || weapon;
    hud.warn(`武器升级 · ${gun}`);
    if (!player.alive || !inMatch()) return;
    inventory.resupply(gift);
    overlay.bag(inventory.backpack.items, (id) => itemDef(id)?.name || id);
    overlay.toast(`换装 ${gun} · 补给已补满${gift ? ` · 补发${itemDef(gift)?.name || gift}` : ""}`);
  }

  // Dead in a match that goes on (3v3 对抗): no screen comes up. The view goes down with the body
  // (the dead player's own camera drops and rolls onto its side: src/player/player.js), the HUD
  // counts the wait (bountyHud's redeploy plate), and the rules put this player back (respawn).
  // The report waits for the end of the match. Esc still pauses, and leaving from there gives the
  // match up.
  function fall() {
    if (raid.respawning) return;
    raid.respawning = true;
    cancelUseAction();
    throwAction.cancel();
    throwArm.reset();
    wheel.reset();
    if (raid.container) closeContainer();
    if (overlay.bagOpen) toggleBag(false);
    Object.assign(raid, { motion: null, downed: false, search: null });
    player.downed = false;
    setMap(false);
    overlayMarks([]);
    overlay.setVisible(false);
    context.weapon.setVisible(false);
    if (context.weapon.debug) context.weapon.debug.noFire = true;
    hud.setMarkers([]);
  }

  // What the redeploy plate shows while this player lies there.
  function redeployView() {
    return {
      left: raid.rules.respawnLeft(PLAYER),
      total: raid.config.skirmish.respawnSeconds || 5,
      gun: ladderOf(raid.rules, OWN).gun.name,
      line: raid.fate?.line || "",
    };
  }

  // What the link asks of the match (src/net/match-link.js).
  const netHooks = {
    event: (type, payload) => onRulesEvent(type, payload),
    // 3v3 对抗: the host's snapshot says a seat is up again and this page has no body for it (it
    // was not listening when the seat was put back).
    revive(id) {
      const entry = raid.arena && raid.roster?.get(id);
      if (entry) respawn({ id, side: raid.rules.sideOf(entry.team) });
    },
    // Somebody on another page hit this player: armour and health are settled here.
    hurt(amount, attackerId, from, headshot) {
      if (!raid.rules || !canHit({ rules: raid.rules, roster: raid.roster }, attackerId, PLAYER)) return;
      raid.attacker = attackerId;
      try {
        hurtPlayer(amount, from || undefined, headshot);
      } finally {
        raid.attacker = null;
      }
    },
    replaced() {
      if (inMatch()) conclude(false, { sting: "失去联系", title: "座位已由 AI 接手", line: "这一页太久没有向房主报告，你的座位已由 AI 接手。" });
    },
    active: () => inMatch() && player.alive,
  };
  // This page's player is in a running match (a networked one does not stop for a pause menu).
  const inMatch = () => flow.state === "playing" || Boolean(raid.net && raid.live && flow.state === "paused");

  // Our squadmates as the roster has them, in seat order; the player is not one of them.
  const squad = () => raid.roster ? raid.roster.mates(PLAYER) : [];
  const isMate = (id) => id !== PLAYER && squad().some((mate) => mate.id === id);
  const own = () => ({ rules: raid.rules, roster: raid.roster, id: PLAYER });

  // setup: matchSetup() of the room that launched. Anything else (the boot's autostart options)
  // deploys a solo room. With `hold` everything is in place but the match does not run yet: the
  // function it resolves to starts it (null when the deployment failed).
  async function start(setup, { hold = false } = {}) {
    if (raid.deploying) return null;
    if (!setup?.teams || !setup.own || !setup.local) setup = front.soloSetup();
    const client = session.client;
    raid.deploying = true;
    inventory.setLoadout(setup.local);
    const kit = kitDef(inventory.state.loadout.kit, setup.own, isSkirmish(setup.settings));
    prep.isOpen && prep.hide();
    menus.show("none");
    try {
      if (equipmentMove) await equipmentMove;
      // 3v3 对抗 hands everybody the first gun of the ladder, whatever the kit issues.
      const ladder = isSkirmish(setup.settings) ? SKIRMISH.ladder : null;
      await context.weapon.setPrimary(ladder ? ladder[0] : kit.primary, kit.secondary ?? null, !ladder);
      if (ladder) context.weapon.preload(ladder).catch((error) => console.warn("无法预载升级武器", error));
    } catch (error) {
      if (session.client !== client) return null;
      console.error("无法载入出击装备", error);
      input.exitLock?.();
      intro.drop();
      // A match shared with others goes on without this player (the host's AI takes the seat);
      // a room of one's own, or the host's own failure, calls it back.
      if (session.channel && setup.host && setup.host !== session.me) session.channel.send(quitNote(setup.match), setup.host);
      else session.send({ type: "endMatch" });
      openRoom();
      return null;
    } finally {
      raid.deploying = false;
    }
    if (session.client !== client) return null;
    cancelUseAction();
    raid.container = null;
    overlay.closeSearch();
    raid.net?.end();
    raid.net = null;
    raid.live = false;
    bots.reset();
    enemies.clear();
    clearLoot();
    context.combat.reset();
    context.weapon.reset();
    const loadout = inventory.startMatch(kit);
    if (isSkirmish(setup.settings)) inventory.ammo.issue(SKIRMISH.ladder[0], ladderReserve(SKIRMISH.ladder[0]));
    const character = characterDef(loadout.character);
    raid.character = character;
    const arms = armKit(setup.own, loadout.character);
    context.weapon.setArmKit(arms);
    throwArm.setArmKit(arms);
    Object.assign(raid, { time: 0, skillCd: 0, search: null, downed: false, held: 0, log: [], markerKey: "", fate: null, scene: null, protectUntil: BOUNTY.protectSeconds, perkSpeed: 0, handling: 1, gateOurs: false, load: null, motion: null });
    throwAction.cancel();
    throwArm.reset();
    wheel.reset();
    throwables.reset();
    raid.raidId++;
    // The player has to exist where the bots expect a body before the roster is built.
    raid.afterlife = false;
    spectator.stop();
    player.detached = false;
    player.enabled = true;
    player.reset(level.playerStart);
    raid.setup = setup;
    Object.assign(raid, { respawning: false, ladderGun: null });
    raid.spawnPoint = buildMatch(setup);
    if (raid.arena) {
      raid.protectUntil = 0; // a skirmish has its own truce: nobody is hurt before the match is live
      raid.ladderGun = raid.rules.weaponOf(OWN);
    }
    player.reset(raid.spawnPoint);
    player.maxHealth = 100 + (character.maxHealthBonus || 0);
    player.heal(player.maxHealth);
    equipVest(armor, loadout.armor);
    player.damage = hurtPlayer;
    player.invulnerable = true;
    if (!raid.arena) placeContainers(); // 3v3 对抗 is kits only: nothing to search
    overlay.bag(inventory.backpack.items, (id) => itemDef(id)?.name || id);
    overlay.setVisible(true);
    overlay.toast(`${kit.name}包就绪`);
    hud.reset();
    bountyHud.reset();
    refreshMarkers(true);
    hud.show(true);
    context.weapon.setVisible(true);
    raid.staged = true;
    const raidId = raid.raidId;
    const go = () => {
      if (session.client !== client || raid.raidId !== raidId || flow.state === "playing") return;
      input.setGameplay && input.setGameplay(true);
      raid.live = Boolean(raid.net);
      setState("playing");
      const where = locationLabel(raid.spawnPoint.pos.x, raid.spawnPoint.pos.z, raid.spawnPoint.pos.y);
      const mates = squad().map((mate) => mate.name).join("和");
      // Bots follow the player of the page that runs them: on a guest's page the squad's bots
      // (the host's) work the contract on their own.
      const company = !mates ? "" : raid.net && !raid.net.host ? `${mates}和你同队。` : `${mates}跟着你。`;
      if (raid.arena) {
        const { freezeSeconds, killsPerLevel, ladder } = raid.config.skirmish;
        hud.radio(`已进入${raid.arena.name}。${mates ? mates + "和你同队。" : ""}${freezeSeconds} 秒预备后开战：小队每击杀 ${killsPerLevel} 人，全队换下一把武器，共 ${ladder.length} 把，用最后一把完成击杀获胜`, 8);
      } else hud.radio(`已插入${where ? " " + where : ""}。${company}三处精英据点里藏着两把闸门密钥，Boss 在地下掩体，撤离点在地面`, 8);
    };
    if (hold) {
      input.setGameplay && input.setGameplay(false); // nothing moves until the sequence uncovers the match
      return go;
    }
    go();
    return go;
  }

  // ---------------------------------------------------------------- downed, revived, dead

  // Armour first; a hit that would kill asks the rules whether a mate can still pick us up.
  function hurtPlayer(amount, source, headshot = false) {
    const rules = raid.rules;
    if (!player.alive || player.invulnerable || !rules || !inMatch()) return;
    // A human on another page did this: their seat is the cause, so their page can count the kill.
    const cause = raid.attacker && raid.roster.get(raid.attacker)?.human ? raid.attacker : "combat";
    // On a page that mirrors the rules the host says whether this is down or dead; its event follows.
    const lethal = () => (rules.mirror ? (raid.net?.lethal(cause, headshot), "asked") : rules.lethal(PLAYER, { cause, headshot }));
    if (raid.downed) {
      lethal(); // past the grace period this is the finishing shot
      return;
    }
    const dealt = absorbDamage(armor, amount * (1 + rules.perkValue(PLAYER, "damageTaken")));
    if (player.health - dealt > 0) return rawDamage(dealt, source);
    const outcome = lethal();
    if (outcome === "downed" || outcome === "asked") rawDamage(Math.max(0, player.health - 1), source); // one point until the answer
    else if (player.alive) rawDamage(dealt, source);
  }

  function goDown() {
    raid.downed = true;
    player.downed = true;
    player.health = 1;
    raid.search = null;
    if (raid.container) closeContainer();
    if (overlay.bagOpen) toggleBag(false);
    setMap(false);
    cancelUseAction();
    throwAction.cancel(); // a grenade still in the hand stays in the pack
    context.weapon.setVisible(false);
    hud.warn("你已倒地");
  }

  function getUp(health) {
    raid.downed = false;
    player.downed = false;
    player.health = Math.min(player.maxHealth, health);
    context.weapon.setVisible(true);
    if (context.weapon.debug) context.weapon.debug.noFire = false;
    overlay.toast("已被救起 · 本局不能再被救");
  }

  function playerDied(cause) {
    if (raid.arena) {
      const by = raid.roster?.get(cause);
      raid.fate = raid.fate || { sting: "你已阵亡", title: "阵亡", line: by && by.id !== PLAYER ? `被 ${by.name} 击杀` : "" };
    }
    raid.fate = raid.fate || (cause === "bleed"
      ? { sting: "你已阵亡", title: "流血身亡", line: "倒地后没能等到救援。" }
      : raid.downed
        ? { sting: "你已阵亡", title: "被补枪", line: "倒地后保护期一过就被补了枪。" }
        : { sting: "你已阵亡", title: "阵亡", line: raid.rules.revivesLeft(PLAYER) ? "倒下时队友已经不在，没有人能救你。" : "这一局的救援机会已经用掉了。" });
    raid.downed = false;
    player.downed = false;
    if (player.alive) {
      player.invulnerable = false;
      rawDamage(player.health + 1);
    }
  }

  // What the score should be doing. The key hunt is silent; the alarm starts the chase, harder when
  // the core is ours; an extraction under way is the peak.
  function musicScene() {
    if (raid.downed) return "downed";
    const { state } = raid.rules;
    if (raid.arena) {
      // 3v3 对抗: quiet while the squads stand ready, the chase once the match is live, harder when
      // either squad is on the last gun or the clock is nearly out.
      if (state.phase !== "live") return "search";
      const last = raid.config.skirmish.ladder.length - 1;
      return state.left <= 60 || raid.teams.some((team) => raid.rules.levelOf(team.id) >= last) ? "hunted" : "hunt";
    }
    if (state.extracting.size) return "extract";
    if (state.bounties.some((bounty) => bounty.state === "carried" && bounty.team === OWN)) return "hunted";
    return state.gate.state === "sealed" ? "search" : "hunt";
  }

  // Our team's perks, as the numbers the player's own systems read.
  function applyPerks() {
    raid.perkSpeed = raid.rules.perkValue(OWN, "speed");
    raid.handling = Math.max(0.4, 1 + raid.rules.perkValue(OWN, "handling"));
  }

  // Everything the rules announce lands here once, then goes out to the bots and the HUD.
  // In a networked match the host's rules announce and every other page replays it here.
  function onRulesEvent(type, payload) {
    raid.net?.announce(type, payload);
    events.emit("bounty:event", { type, ...payload });
    const rules = raid.rules;
    const mine = payload.team === OWN;
    if (payload.broadcast) {
      const against = type.startsWith("gate:") || (!mine && ["bounty:picked", "extract:started", "ladder:up"].includes(type));
      const tone = mine && type !== "team:wiped" && type !== "bounty:dropped" ? "own" : against ? "hot" : "";
      bountyHud.broadcast(payload.text, tone);
      events.emit("bounty:broadcast", { type, tone });
      raid.log.push({ time: rules ? rules.state.time : 0, text: payload.text, tone: mine ? "pos" : against ? "neg" : "" });
    }
    // The local player's shot did it (every page reads its own seat as PLAYER): skull and hit-stop.
    if ((type === "hunter:downed" || type === "hunter:dead") && payload.cause === PLAYER && payload.id !== PLAYER && !isMate(payload.id)) {
      events.emit("player:takedown", { kind: type === "hunter:dead" ? "kill" : "down", headshot: payload.headshot === true, enemy: raid.roster.get(payload.id)?.body || null, major: false });
    }
    if (type === "hunter:downed") {
      if (payload.id === PLAYER) goDown();
      else if (isMate(payload.id)) {
        hud.warn("队友倒地");
        events.emit("audio:cue", { cue: "cue_mate_down" });
        hud.radio(`${raid.roster.get(payload.id).name}倒地了，${Math.round(payload.seconds)} 秒内靠近按住 F 救起`, 6);
      }
    } else if (type === "hunter:revived") {
      if (payload.id === PLAYER) getUp(payload.health);
      else if (isMate(payload.id)) hud.radio(`${raid.roster.get(payload.id).name}已救起`, 4);
    } else if (type === "hunter:dead") {
      if (payload.id === PLAYER) playerDied(payload.cause);
      else if (isMate(payload.id)) hud.radio(raid.arena ? `${raid.roster.get(payload.id).name}阵亡 · ${Math.ceil(payload.seconds || 0)} 秒后重新部署` : lossLine(own(), payload.id), raid.arena ? 3 : 6);
    } else if (type === "elite:killed" && mine) {
      hud.warn("精英已清除");
      hud.radio(payload.key ? "精英倒下：掉了闸门密钥和一枚特性芯片，按住 F 拾取" : "精英倒下：没有密钥，只掉了一枚特性芯片", 6);
    } else if (type === "elite:found" && mine) {
      const site = rules.state.elites.find((elite) => elite.id === payload.site);
      hud.radio(`${site?.label || "这处据点"}已经被对手清掉了`, 5);
    } else if (type === "item:picked" && mine && payload.kind === "key") {
      if (payload.by === PLAYER) {
        hud.warn("密钥到手");
        hud.radio("去任意一道地堡闸门：东侧入口下到 -1 层平台，或西缘台地的崖壁门。在闸门终端按住 F 插入密钥。对手不知道密钥在你手里", 7);
      } else hud.radio(`${raid.roster.get(payload.by).name}拿到了闸门密钥`, 5);
    } else if (type === "item:dropped" && mine && payload.kind === "key") {
      hud.radio("闸门密钥掉了，就在倒下的位置", 5);
    } else if (type === "perk:gained" && mine) {
      applyPerks();
      const perk = BOUNTY.perks[payload.perk];
      overlay.toast(`全队特性 · ${perk.name}：${perk.line}`);
    } else if (type === "gate:inserted" && mine) {
      raid.gateOurs = true;
    } else if (type === "gate:opening") {
      hud.warn("地下闸门开启中");
      hud.radio(raid.gateOurs ? `密钥已插入。${payload.seconds} 秒后四道闸门同时打开，全图都听得到警报` : `有队伍插入了密钥。${payload.seconds} 秒后四道地堡闸门同时打开`, 7);
    } else if (type === "gate:open") {
      hud.warn("地下闸门已开启");
      hud.radio("四道地堡闸门已打开。Boss 在地下掩体，杀掉它拿赏金核心", 7);
    } else if (type === "bounty:picked" && mine) {
      if (payload.by === PLAYER) raid.held++;
      hud.warn("赏金到手");
      hud.radio(`你的位置每 5 秒暴露一次。从任意一个地堡出口冲回地面，去本队撤离点站满 ${BOUNTY.extraction.seconds} 秒`, 7);
    } else if (type === "bounty:dropped" && mine) {
      hud.radio("赏金掉了，谁都能捡", 5);
    } else if (type === "extract:started" && mine) {
      hud.warn("撤离中 · 守住撤离点");
    } else if (type === "extract:started" && !mine) {
      hud.radio(`${teamName(payload.team)}正在撤离，只剩 ${BOUNTY.extraction.seconds} 秒。去他们暴露的位置`, 6);
    } else if (type === "extract:cancelled" && mine) {
      hud.radio("撤离中断：持有者离开了撤离点", 4);
    } else if (type === "hunter:respawn") {
      respawn(payload);
    } else if (type === "ladder:up") {
      ladderUp(payload);
    } else if (type === "ladder:live" && inMatch()) {
      hud.warn("交战开始");
    }
  }

  // ---------------------------------------------------------------- pause, end

  const metres = (pos) => `${Math.round(flat(pos, player.pos))} 米`;
  const closest = (list) => list.reduce((best, entry) => (!best || flat(entry.pos, player.pos) < flat(best.pos, player.pos) ? entry : best), null);

  function goalText() {
    const rules = raid.rules, { state } = rules, view = rules.view(OWN);
    if (raid.downed) return "等待队友救援 · WASD 爬行";
    const ours = state.bounties.filter((bounty) => bounty.state === "carried" && bounty.team === OWN);
    if (ours.length) {
      const leaving = state.extracting.get(OWN);
      if (leaving) return `撤离中 · 还要守 ${Math.ceil((1 - leaving.progress) * BOUNTY.extraction.seconds)} 秒`;
      const carrier = raid.roster.get(ours[0].carrier);
      // The way out is on the surface: from the bunker, any door up will do.
      if (carrier.id === PLAYER && behindGates(raid.sites.gates, player.pos)) return `带着赏金冲回地面 · 撤离点在地面 ${metres(view.extraction.pos)}`;
      return carrier.id === PLAYER ? `带着赏金去本队撤离点 · ${metres(view.extraction.pos)}` : `护送${carrier.name}去本队撤离点`;
    }
    const theirs = state.bounties.find((bounty) => bounty.state === "carried");
    if (theirs) return `截住${teamName(theirs.team)}：他们带着${theirs.name}`;
    const loose = state.bounties.find((bounty) => bounty.state === "ground");
    if (loose) return `${loose.name}在地上 · 去捡`;
    const door = closest(view.gate.points);
    if (view.gate.state === "open") return behindGates(raid.sites.gates, player.pos) ? `击杀 Boss · ${metres(state.boss.pos)}` : `穿过闸门下到地下掩体 · 最近闸门 ${metres(door.pos)}`;
    if (view.gate.state === "opening") return `闸门开启中 · ${Math.ceil(view.gate.left)} 秒 · 最近闸门 ${metres(door.pos)}`;
    const holder = view.keys[0] && raid.roster.get(view.keys[0].carrier);
    if (holder) return holder.id === PLAYER ? `去最近的地堡闸门，把密钥插进终端 · ${metres(door.pos)}` : `护送${holder.name}去地堡入口`;
    const key = view.items.find((item) => item.kind === "key");
    if (key) return `闸门密钥在地上 · ${metres(key.pos)}`;
    const stronghold = closest(view.elites.filter((elite) => !elite.cleared));
    if (stronghold) return `击杀精英小队，找出闸门密钥 · 最近据点 ${metres(stronghold.pos)}`;
    return teamsAlive() > 1 ? "三处据点都空了：密钥在对手手里，守住地堡入口" : "三处据点都空了，对手已全灭：密钥掉在他们倒下的地方";
  }

  // The contract, step by step: key, gate, Boss and bounty, plus what our team has picked up.
  function bountyRows() {
    const rules = raid.rules, { state } = rules, view = rules.view(OWN);
    const rows = [];
    const sealed = view.gate.state === "sealed";
    const holder = view.keys[0] && raid.roster.get(view.keys[0].carrier);
    const key = view.items.find((item) => item.kind === "key");
    const checked = view.elites.filter((elite) => elite.cleared).length;
    rows.push(!sealed ? { id: "key", name: "闸门密钥", text: "已插入", tone: "done" }
      : holder ? { id: "key", name: "闸门密钥", text: holder.id === PLAYER ? "在你手里" : `在${holder.name}手里`, tone: "own" }
        : key ? { id: "key", name: "闸门密钥", text: `掉在地上 · ${metres(key.pos)}`, tone: "free" }
          : { id: "key", name: "闸门密钥", text: `未找到 · 已查 ${checked} / ${view.elites.length} 处据点`, tone: "" });
    rows.push(view.gate.state === "open" ? { id: "gate", name: "地下闸门", text: "已开启", tone: "done" }
      : view.gate.state === "opening" ? { id: "gate", name: "地下闸门", text: `开启中 · ${Math.ceil(view.gate.left)} 秒`, tone: "hot" }
        : { id: "gate", name: "地下闸门", text: "封闭 · 需要密钥", tone: "" });
    for (const bounty of state.bounties) {
      const far = metres(bounty.pos);
      if (bounty.state === "extracted") rows.push({ id: bounty.id, name: bounty.name, text: "已被带出战区", tone: "done" });
      else if (bounty.state === "ground") rows.push({ id: bounty.id, name: bounty.name, text: `掉在地上 · ${far}`, tone: "free" });
      else if (bounty.state === "carried") rows.push(bounty.team === OWN
        ? { id: bounty.id, name: bounty.name, text: bounty.carrier === PLAYER ? "在你手里" : `在${raid.roster.get(bounty.carrier).name}手里`, tone: "own" }
        : { id: bounty.id, name: bounty.name, text: `${teamName(bounty.team)}持有 · 上次暴露 ${far}`, tone: "hot" });
      else rows.push({ id: bounty.id, name: bounty.name, text: view.gate.state === "open" ? `Boss 存活 · ${far}` : "Boss 在地下掩体", tone: "" });
    }
    return rows;
  }

  function teamsAlive() {
    return raid.roster.teams.filter((team) => !raid.rules.state.wiped.has(team)).length;
  }

  function setMap(open) {
    if (open === bountyHud.mapOpen) return;
    bountyHud.toggleMap(open);
    input.setGameplay?.(!open && flow.state === "playing");
  }

  function pause() {
    if (flow.state !== "playing") return;
    setState("paused");
    raid.search = null; // an online match keeps ticking underneath the pause screen
    wheel.update(0, { allow: false });
    input.setGameplay && input.setGameplay(false);
    context.audio.setPaused && context.audio.setPaused(true);
    bountyHud.toggleMap(false);
    menus.setPaused({
      time: raid.time,
      left: raid.rules.timeLeft(),
      teams: teamsAlive(),
      total: BOUNTY.teams.length,
      bounty: (raid.arena ? skirmishRows(raid.rules, raid.roster, OWN) : bountyRows()).map((row) => `${row.name}：${row.text}`).join("\n"),
    });
    menus.show("paused");
  }

  function resume() {
    if (flow.state !== "paused") return;
    menus.show("none");
    context.audio.setPaused && context.audio.setPaused(false);
    input.setGameplay && input.setGameplay(true);
    setState("playing");
  }

  function endMatch() {
    cancelUseAction();
    throwAction.cancel();
    throwArm.reset();
    raid.motion = null;
    raid.container = raid.search = null;
    raid.downed = false;
    player.downed = false;
    bountyHud.toggleMap(false);
    overlayMarks([]);
    overlay.setVisible(false);
    input.setGameplay && input.setGameplay(false);
    context.weapon.setVisible(false);
    throwables.reset();
    hud.setMarkers([]);
    hud.show(false);
  }

  // The one way a match ends on screen. report: { sting, title, line }.
  // quit: this player walked out of a networked match that goes on (the host's AI takes the seat).
  function conclude(won, report, { quit = false } = {}) {
    if (flow.state !== "playing" && flow.state !== "paused") return;
    if (flow.state === "paused") context.audio.setPaused?.(false);
    raid.respawning = false;
    const kills = context.combat.stats.kills;
    const stats = context.combat.stats;
    inventory.endMatch({ won, kills });
    endMatch();
    hud.clearRadio();
    if (won) events.emit("extraction:reached", {});
    // This player is dead and the others are still at it: the match runs on behind the debrief
    // (background()) for as long as this page stays on it, and the debrief offers the free camera.
    const goesOn = !won && !quit && !player.alive && !raid.rules.state.over;
    debrief(won, report, goesOn && !raid.arena); // (3v3 对抗 has no free camera)
    setState(won ? "won" : "dead");
    menus.show(won ? "won" : "dead");
    if (goesOn) {
      raid.afterlife = true;
      return;
    }
    const net = raid.net;
    if (!net) {
      // everyone goes back to the room, unready, for the next raid
      session.send({ type: "endMatch" });
    } else if (raid.rules.state.over) closeNet();
    else if (!net.host) {
      // Out of a match the others are still playing: this page has nothing more to tell them.
      raid.net = null;
      raid.live = false;
      quit ? net.quit() : net.end();
    }
    // The host's page goes on running the match behind the debrief: background().
  }

  function debrief(won, report, spectate = false) {
    const stats = context.combat.stats;
    menus.setDebrief(won, {
      ...report,
      spectate,
      time: raid.time,
      kills: stats.kills,
      accuracy: stats.shots ? stats.hits / stats.shots : null,
      held: won ? raid.rules.state.bounties.filter((bounty) => bounty.state === "extracted").length : raid.held,
      log: raid.log.slice(-8).map((entry) => ({ text: `${clock(entry.time)} ${entry.text}`, tone: entry.tone })),
      // 3v3 对抗: the rungs the squads reached (ours first) where the bounty count stands, their ladders as the log
      ...(raid.arena && {
        mode: "skirmish",
        heldLabel: "武器等级",
        heldText: [OWN, ...raid.roster.teams.filter((team) => team !== OWN)].map((team) => ladderOf(raid.rules, team).step).join(" : "),
        log: ladderChips(raid.rules, OWN),
      }),
    });
  }

  // ---------------------------------------------------------------- after this player's death

  // Back from the free camera to the defeat screen. The state changes without its event: the
  // death was announced once already (the audio plays its cue on the way into "dead").
  function stopSpectating() {
    if (flow.state !== "spectating") return;
    spectator.stop();
    input.setGameplay?.(false);
    flow.state = "dead";
    menus.show("dead");
  }

  // This page stops following a match its player died in: by leaving the debrief, or because the
  // match is over. What conclude() held back happens now.
  function endAfterlife() {
    if (!raid.afterlife) return;
    raid.afterlife = false;
    stopSpectating();
    const net = raid.net;
    if (!net) session.send({ type: "endMatch" }); // everyone goes back to the room
    else if (raid.rules.state.over) closeNet();
    else if (!net.host) {
      raid.net = null;
      raid.live = false;
      net.end();
    }
    // (the host's page goes on refereeing behind the lobby: background())
  }

  // The match ended while this player watched (or sat on the debrief): the screen says how.
  function afterlifeOver() {
    const [won, report] = verdict(raid.rules.state.over);
    endAfterlife();
    debrief(won, report);
    if (won) setState("won");
    menus.show(won ? "won" : "dead");
  }

  // The units the free camera steps through: this player's squad first, then the others.
  function watchTargets() {
    const { roster, rules } = raid;
    if (!roster || !rules) return [];
    return roster.hunters
      .filter((entry) => entry.id !== PLAYER && entry.body?.pos && rules.statusOf(entry.id) !== "dead")
      .sort((a, b) => (b.team === OWN) - (a.team === OWN))
      .map((entry) => ({ name: entry.name, team: teamName(entry.team), pos: entry.body.pos, yaw: entry.body.yaw }));
  }
  function watchStatus() {
    const { roster, rules } = raid;
    if (!roster || !rules) return "";
    if (raid.arena) return skirmishStatus(rules, roster, clock(Math.max(0, rules.timeLeft())));
    const squads = roster.teams.map((team) => {
      const members = roster.members(team).filter((entry) => entry.kind !== "garrison");
      return `${teamName(team)} ${members.filter((entry) => rules.statusOf(entry.id) !== "dead").length}/${members.length}`;
    });
    return `${squads.join(" · ")} · 剩余 ${clock(Math.max(0, rules.timeLeft()))}`;
  }
  const spectator = createSpectator(context, {
    host: document.getElementById("ui") || document.body,
    arena: CAMPUS_ARENA,
    targets: watchTargets,
    status: watchStatus,
  });

  // A networked match is over for everybody: the host sends the room back to the lobby.
  function closeNet() {
    const net = raid.net;
    if (!net) return;
    raid.net = null;
    raid.live = false;
    net.end(); // the last events go out first
    if (net.host) session.send({ type: "endMatch" });
    if (flow.state === "title") teardown(); // it ran on behind the lobby: nothing of it is on screen
  }

  // The match is called off from outside the rules (the host left, the room took it back).
  function callOff(reason) {
    const running = raid.live;
    raid.rules.stop(reason);
    // Deploying or on screen, the next frame of update() ends it with the verdict; otherwise now.
    if (running && !inMatch()) raid.afterlife ? afterlifeOver() : closeNet();
  }

  // The host's page keeps a networked match running while its own player is out of it (dead, or
  // back in the lobby): the AI, the rules and the link go on, nothing of the player's does.
  // The same loop carries any match this page's dead player still follows (raid.afterlife): a
  // match without a link, and a guest's mirror of the host's. Somebody watching counts as somebody
  // there: the host does not call the match off under its own spectator.
  function background(dt) {
    const net = raid.live ? raid.net : null, rules = raid.rules;
    raid.time += dt;
    fence.update(dt);
    const intents = bots.update(dt) || {};
    net?.update(intents, false);
    rules.update(dt, intents);
    // 3v3 对抗: a page that mirrors the rules and missed being put back (it was not listening) does it now.
    if (raid.respawning && rules.mirror && rules.statusOf(PLAYER) === "up") respawn({ id: PLAYER, side: rules.sideOf(OWN) });
    props.update(dt, rules.state, rules.view(OWN));
    throwables.update(dt);
    net?.flush();
    if (net?.host && !rules.state.over && !net.anyoneLeft && !raid.afterlife) rules.stop("deserted"); // nobody is playing it any more
    if (rules.state.over) raid.afterlife ? afterlifeOver() : closeNet();
  }

  // What the rules decided, in the player's terms.
  const CALLED_OFF = "MATCH CALLED OFF // NO RESULT";
  function verdict(over) {
    const { state } = raid.rules;
    if (raid.arena) {
      const result = skirmishVerdict(over, raid.rules, OWN); // null: called off, as below
      if (result) return result;
    }
    if (over.reason === "extract") {
      const names = state.bounties.filter((bounty) => bounty.state === "extracted").map((bounty) => bounty.name).join("和");
      if (over.winner === OWN) return [true, { title: "赏金撤出", line: `你的小队第一个带着${names}离开封锁区。` }];
      return [false, { sting: "赏金被带走", title: `${teamName(over.winner)}撤出`, line: `${teamName(over.winner)}带着${names}先一步撤离，对局结束。` }];
    }
    if (over.reason === "host") return [false, { draw: true, code: CALLED_OFF, sting: "对局中止", title: "房主掉线", line: "房主离开了房间，裁定对局的那一端不在了。本局中止，没有胜者。" }];
    if (over.reason === "aborted" || over.reason === "deserted") return [false, { draw: true, code: CALLED_OFF, sting: "对局中止", title: "对局中止", line: over.reason === "deserted" ? "场上已经没有真人玩家，本局中止。" : "房间收回了这一局，没有胜者。" }];
    if (over.reason === "timeout") return [false, { draw: true, sting: "流局", title: "无人撤出", line: `${clock(raid.config.matchSeconds)} 到时没有队伍带出赏金。本局流局，没有胜者。` }];
    return [false, { sting: "全员阵亡", title: "无人生还", line: "两支队伍都没能活着离开。" }];
  }

  // ---------------------------------------------------------------- consumables, skill

  function consumableIssue(def) {
    if (def.kind === "medical" && player.health >= player.maxHealth) return "生命值已满";
    if (def.kind === "armor_kit" && !armor.id) return "未装备护甲";
    if (def.kind === "armor_kit" && armor.durability >= armor.maxDurability) return "护甲耐久已满";
    return "";
  }

  function finishConsumable(id) {
    const def = itemDef(id);
    const entry = inventory.backpack.items.find((item) => item.id === id);
    if (!entry || !["medical", "armor_kit"].includes(def?.kind)) return;
    const issue = consumableIssue(def);
    if (issue) return overlay.toast(issue);
    inventory.consume(id);
    if (def.kind === "medical") {
      player.heal(def.heal);
      overlay.toast(`${def.name} +${def.heal} 生命`);
    } else if (def.kind === "armor_kit") {
      repairArmor(armor, def.repair);
      overlay.toast(`${def.name} +${def.repair} 耐久`);
    }
    overlay.bag(inventory.backpack.items, (id2) => itemDef(id2)?.name || id2);
  }

  function useConsumable(id) {
    const def = itemDef(id);
    if (!["medical", "armor_kit"].includes(def?.kind) || equipmentMove || useActions.current || throwAction.active || raid.search || raid.downed) return;
    const entry = inventory.backpack.items.find((item) => item.id === id);
    if (!entry) return overlay.toast(`没有${def.name}`);
    const issue = consumableIssue(def);
    if (issue) return overlay.toast(issue);
    if (raid.container) closeContainer();
    useActions.begin(id, def.useTime * raid.handling);
    if (overlay.bagOpen) toggleBag(false);
    if (context.weapon.debug) context.weapon.debug.noFire = true;
  }

  const projected = new Vector3();
  function updateSkillAndMarks(dt) {
    raid.skillCd = Math.max(0, raid.skillCd - dt);
    if (!raid.downed && !raid.frozen && !throwAction.active && input.pressed && input.pressed("skill") && raid.skillCd <= 0) {
      if (!equipmentMove && raid.character.activate(context) !== false) {
        raid.skillCd = raid.character.cooldown;
        overlay.bag(inventory.backpack.items);
      }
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

  // ---------------------------------------------------------------- frame

  // The search key and the hold key are the same F: a rules action in reach (a mate to revive, a
  // bounty, key or chip to pick up, a terminal to put the key in) comes first, a crate after that.
  function interaction(dt, hold) {
    if (throwAction.active) return { prompt: "", progress: null }; // the arm says it: no bar for a throw
    const using = useActions.current;
    if (using) {
      const def = itemDef(using.id);
      return { prompt: `${def.kind === "armor_kit" ? "修复护甲" : `使用${def.name}`} · ${(using.duration - using.t).toFixed(1)}s`, progress: using.t / using.duration };
    }
    if (raid.downed || raid.container || raid.rope) return { prompt: "", progress: 0 }; // the search panel owns input
    // A sealed terminal only has something to say when there is nothing else to do here.
    const locked = hold?.kind === "locked" ? hold : null;
    if (hold && !locked) {
      raid.search = null;
      if (hold.passive) return { prompt: `${hold.label} · ${((1 - hold.progress) * BOUNTY.extraction.seconds).toFixed(1)}s`, progress: hold.progress };
      const held = hold.progress > 0;
      return {
        prompt: held ? `${hold.label} · ${((1 - hold.progress) * hold.seconds).toFixed(1)}s` : `按住 F ${hold.label}`,
        progress: hold.progress,
        intent: Boolean(input.down && input.down("interact")),
      };
    }
    if (raid.search) {
      raid.search.t += dt;
      const progress = raid.search.t / raid.search.dur;
      if (raid.search.t >= raid.search.dur) {
        const target = raid.search.target;
        raid.search = null;
        openContainer(target);
      }
      return { prompt: "搜刮中…", progress };
    }
    const crate = nearest(containers, TUNE.interactRange);
    const drop = !crate && nearest(drops, TUNE.interactRange);
    const rope = player.alive && !player.climbing && ropeAt(player.pos);
    if (rope && !crate && !(drop && drop.pos.distanceTo(player.pos) < rope.distance)) {
      if (input.pressed && input.pressed("interact")) raid.rope = { ...rope, t: 0, moved: false };
      return { prompt: rope.end === "top" ? "按 F 沿绳索下到地下掩体" : "按 F 沿绳索上到闸门", progress: 0 };
    }
    if (crate) {
      if (input.pressed && input.pressed("interact")) {
        if (crate.loot?.length) openContainer(crate);
        else raid.search = { target: crate, t: 0, dur: TUNE.searchSeconds / (1 + (raid.character.lootSpeedBonus || 0)) };
      }
      return { prompt: crate.loot?.length ? `按 F 继续搜刮${crate.label}` : `按 F 搜索${crate.label}`, progress: 0 };
    }
    if (drop) {
      if (input.pressed && input.pressed("interact")) openContainer(drop);
      return { prompt: `按 F 搜索${drop.label}`, progress: 0 };
    }
    return locked ? { prompt: locked.label, progress: locked.progress } : { prompt: "", progress: 0 };
  }

  // On a rope (src/world/ropes.js): the view goes dark, the body stands at the other end, the view
  // comes back. Hit hard enough on the way and it stays where it was.
  function updateRope(dt) {
    const ride = raid.rope, post = context.render?.post;
    if (!ride) return;
    ride.t += dt;
    if (!player.alive || raid.downed) ride.t = Infinity;
    else if (!ride.moved && ride.t >= ROPE.out) {
      ride.moved = true;
      ride.t = ROPE.out;
      player.place(new Vector3(...ride.to), ride.yaw);
      events.emit("player:land", { speed: 3 });
    }
    const dark = ride.moved ? 1 - (ride.t - ROPE.out) / ROPE.back : ride.t / ROPE.out;
    if (post) post.fade = Math.max(0, Math.min(1, dark || 0));
    if (ride.moved ? dark <= 0 : ride.t === Infinity) {
      if (post) post.fade = 0;
      raid.rope = null;
    }
  }

  // G throws, Z changes which kind is in hand. They come out of the pack like anything else.
  const THROWN = ["flashbang", "frag"];
  const packCount = (id) => inventory.backpack.items.filter((item) => item.id === id).reduce((sum, item) => sum + item.qty, 0);
  function throwView() {
    const counts = THROWN.map(packCount);
    if (!counts[THROWN.indexOf(raid.throwKind)]) raid.throwKind = THROWN[counts[0] ? 0 : counts[1] ? 1 : THROWN.indexOf(raid.throwKind)];
    const index = THROWN.indexOf(raid.throwKind);
    return { kind: raid.throwKind, name: itemDef(raid.throwKind).name, count: counts[index], other: counts[1 - index] };
  }

  // G starts a throw: wind-up (the grenade leaves at its end), a stagger, then the gun comes back
  // up (src/weapons/throw-action.js). The gun is out of use meanwhile; the legs are not slowed.
  const throwDir = new Vector3(), throwFrom = new Vector3();
  function updateThrowing(dt) {
    const tick = throwAction.update(dt);
    if (tick.release) releaseThrow(tick.release);
    throwArm.update(dt, throwAction.current);
    if (!input.pressed || !player.alive || raid.downed || raid.frozen || raid.container || overlay.bagOpen) return;
    if (input.pressed("throw_swap") && !throwAction.active) {
      const other = THROWN[1 - THROWN.indexOf(raid.throwKind)];
      if (packCount(other)) {
        raid.throwKind = other;
        overlay.toast(`投掷物：${itemDef(other).name}`);
      }
    }
    if (!input.pressed("throw") || throwAction.active || useActions.current || equipmentMove || player.climbing) return;
    const held = throwView();
    if (!held.count) return void overlay.toast("没有投掷物");
    throwAction.begin(held.kind);
    context.weapon.interrupt?.();
    events.emit("throwable:windup", { kind: held.kind, by: PLAYER });
  }

  function releaseThrow(kind) {
    if (!packCount(kind) || !player.alive || raid.downed) return;
    context.camera.getWorldDirection(throwDir);
    throwFrom.copy(context.camera.position).addScaledVector(throwDir, 0.45);
    throwFrom.y -= 0.12;
    if (!throwables.toss({ kind, from: throwFrom, dir: throwDir, by: PLAYER })) return;
    inventory.consume(kind);
    overlay.bag(inventory.backpack.items);
  }

  // Weight is cheap to add up (a dozen entries), so it is recomputed every frame. A throw does
  // not touch the legs.
  function updateMotion() {
    const load = loadEffects({ carry: context.weapon.slots || [], armor: armor.id, bag: inventory.backpack.items });
    raid.load = load;
    raid.motion = { speed: load.speed, accel: load.accel, decel: load.decel, crawl: BOUNTY.downed.crawlSpeed };
  }

  // Key 4 (src/raid/item-wheel.js): a tap uses the chosen supply, holding it opens the wheel. While
  // the wheel is up the mouse points at a sector instead of turning the view.
  function updateWheel(dt) {
    const look = input.look;
    const counts = Object.fromEntries(WHEEL_ITEMS.map((id) => [id, packCount(id)]));
    const tick = wheel.update(dt, {
      down: Boolean(input.down && input.down("use_item")),
      dx: look?.dx || 0,
      dy: (look?.dy || 0) * (input.invertY ? -1 : 1),
      counts,
      allow: flow.state === "playing" && !bountyHud.mapOpen && !raid.container && !raid.downed && !overlay.bagOpen,
    });
    if (wheel.open && look) look.dx = look.dy = 0;
    if (tick.use) useConsumable(tick.use);
    if (tick.picked) overlay.toast(`道具：${itemDef(tick.picked).name} · 按 4 使用`);
    if (tick.missing) overlay.toast(`没有${itemDef(tick.missing).name}`);
    return counts;
  }

  function downView() {
    if (!raid.downed) return null;
    return { left: raid.rules.bleedLeft(PLAYER), max: BOUNTY.downed.bleedSeconds, text: rescueLine(own()) };
  }

  function update(dt) {
    if (bountyHud.mapOpen && input.pressed?.("pause")) {
      setMap(false);
      return;
    }
    if (overlay.bagOpen && input.pressed && input.pressed("pause")) {
      toggleBag(false);
      return;
    }
    if (raid.container && input.pressed && input.pressed("pause")) {
      closeContainer();
      return;
    }
    if (flow.state === "spectating" && input.pressed("pause")) {
      stopSpectating();
      return;
    }
    if (input.pressed && input.pressed("pause")) {
      flow.state === "playing" ? pause() : flow.state === "paused" && resume();
      return;
    }
    const net = raid.live ? raid.net : null;
    if (!inMatch()) {
      if (net || raid.afterlife) background(dt);
      spectator.update(dt);
      return;
    }
    const rules = raid.rules;
    raid.time += dt;
    if (raid.protectUntil && raid.time > raid.protectUntil) {
      player.invulnerable = false;
      raid.protectUntil = 0;
    }
    if (raid.downed) player.health = Math.min(player.health, 1);
    if (raid.arena) {
      // 3v3 对抗: nobody is hurt before the match is live or just after being put back, nobody
      // moves or fires before it.
      player.invulnerable = rules.truce || rules.shielded(PLAYER);
      raid.frozen = rules.phase === "freeze";
      fence.update(dt);
      // The squad's rung decides the gun in hand: a step up, or a mirror of the rules catching up.
      const gun = rules.weaponOf(OWN);
      if (gun !== raid.ladderGun && player.alive) takeGun(gun);
    }

    // Bots think, then the rules take everyone's intent for this frame at once.
    const intents = bots.update(dt) || {};
    const hold = rules.statusOf(PLAYER) === "up" ? rules.prompt(PLAYER) : null;
    updateRope(dt);
    const action = interaction(dt, hold);
    if (action.intent) intents[PLAYER] = { interact: true };
    // Over a relay: this player's report goes out, the other humans' held keys come in (the host
    // referees with them), and what the rules then announce leaves with this frame.
    net?.update(intents, Boolean(action.intent));
    rules.update(dt, intents);
    net?.flush();
    if (net?.host && !rules.state.over && !net.anyoneLeft) rules.stop("deserted");
    // 3v3 对抗: a page that mirrors the rules and missed being put back (it was not listening) does it now.
    if (raid.respawning && rules.mirror && rules.statusOf(PLAYER) === "up") respawn({ id: PLAYER, side: rules.sideOf(OWN) });
    const view = rules.view(OWN);
    props.update(dt, rules.state, view);
    updateThrowing(dt);
    throwables.update(dt);
    updateMotion();
    if (raid.frozen || raid.rope) Object.assign(raid.motion, { speed: 0, crawl: 0, sprint: false, jump: false });
    refreshMarkers();

    // 3v3 对抗: dead is not out. The player lies where they fell until the rules put them back
    // (fall), unless the match is decided or this player walked out of it.
    let fallen = false;
    if (!player.alive) {
      const waits = raid.arena && !rules.state.over && !rules.left(PLAYER);
      if (!waits || equipmentMove) {
        if (!equipmentMove) conclude(...(rules.state.over && raid.arena ? verdict(rules.state.over) : [false, raid.fate || { sting: "你已阵亡", title: "阵亡", line: "" }]));
        return false;
      }
      fall();
      fallen = true;
    }
    if (rules.state.over && !equipmentMove) {
      conclude(...verdict(rules.state.over));
      return;
    }
    if (!fallen) updateSkillAndMarks(dt);
    const useTick = fallen ? null : useActions.update(dt);
    if (useTick?.completed) finishConsumable(useTick.action.id);
    const handsBusy = Boolean(useActions.current) || throwAction.active;
    context.weapon.setUsing?.(handsBusy || !!equipmentMove);
    const supplies = fallen ? {} : updateWheel(dt);
    if (context.weapon.debug) context.weapon.debug.noFire = fallen || handsBusy || raid.downed || wheel.open || raid.frozen || Boolean(raid.rope);

    if (input.pressed && !raid.container && !raid.downed && !fallen) {
      input.pressed("use_medkit") && useConsumable("medkit");
      input.pressed("use_armor") && useConsumable("armor_kit");
      !useActions.current && !throwAction.active && input.pressed("inventory") && toggleBag(!overlay.bagOpen);
      if (flow.state === "playing" && !overlay.bagOpen && !throwAction.active && input.pressed("map")) {
        setMap(!bountyHud.mapOpen);
      }
    }

    const { state } = rules;
    const scene = musicScene();
    if (scene !== raid.scene) {
      raid.scene = scene;
      events.emit("music:scene", { scene });
    }
    const mates = squadmates(own());
    const hudState = {
      timeLeft: rules.timeLeft(),
      kills: context.combat.stats.kills,
      goal: goalText(),
      bounties: bountyRows(),
      mates,
      down: downView(),
      bigLine: `剩余 ${clock(rules.timeLeft())} · 存活队伍 ${teamsAlive()} / ${BOUNTY.teams.length}`,
      perks: view.perks.map((perk) => ({ id: perk, name: BOUNTY.perks[perk].name, line: BOUNTY.perks[perk].line })),
      throwable: throwView(),
      flash: throwables.blind,
      gate: view.gate.state === "opening" ? { left: view.gate.left, total: BOUNTY.gate.openSeconds } : null,
      map: {
        lair: view.gate.state === "open" ? { pos: state.boss.pos, alive: state.boss.alive } : null,
        elites: view.elites.map((elite) => ({ pos: elite.pos, cleared: elite.cleared, perk: BOUNTY.perks[elite.perk].name })),
        gates: view.gate.points.map((gate) => ({ short: gate.short || "", pos: gate.pos })),
        gateState: view.gate.state,
        items: view.items.filter((item) => (item.kind === "key" ? view.gate.state === "sealed" : !view.perks.includes(item.perk))).map((item) => ({ kind: item.kind, pos: item.pos })),
        exit: view.extraction ? { pos: view.extraction.pos, busy: state.extracting.has(OWN) } : null,
        bounties: state.bounties.filter((bounty) => bounty.state === "ground" || bounty.state === "carried").map((bounty) => {
          const own = bounty.state === "carried" && bounty.team === OWN;
          return {
            state: bounty.state, own,
            // ours is drawn where it is now; theirs only where it was last given away
            pos: own ? raid.roster.get(bounty.carrier).body.pos : bounty.pos,
            age: BOUNTY.bounty.revealEvery - bounty.reveal,
          };
        }),
        mates: mates.filter((mate) => mate.state !== "dead").map((mate) => ({ pos: mate.pos, state: mate.state })),
      },
    };
    if (raid.arena) {
      // 3v3 对抗: the contract column is both squads' place on the ladder, the gate plate the
      // countdown before the match, and the maps show the arena's limit instead of the doors.
      Object.assign(hudState, {
        hotAt: 60,
        goal: skirmishGoal(rules, raid.roster, OWN),
        bounties: [], // the score plate's two bars say where each squad is on the ladder
        bigLine: skirmishStatus(rules, raid.roster, clock(rules.timeLeft())),
        score: skirmishScore(rules, OWN),
        gate: state.phase === "freeze" ? { left: state.left, total: raid.config.skirmish.freezeSeconds, label: "READY // 武器升级 · 预备" } : null,
        redeploy: fallen ? redeployView() : null,
        map: { ...hudState.map, gates: [], ring: raid.arena.ring },
      });
    }
    bountyHud.update(dt, hudState);
    // Nothing of the player's own to show until they are back. (Not `false`: that would stop the
    // frame's player update, and with it the dead player's camera going down: src/app/runtime.js.)
    if (fallen) return;
    const using = useActions.current;
    overlay.update(dt, {
      armorId: armor.id,
      armor: armor.durability,
      armorMax: armor.maxDurability,
      armorRatio: armor.maxDurability ? armor.durability / armor.maxDurability : 0,
      skillName: raid.character.skill,
      skillCooldown: raid.skillCd,
      skillRatio: raid.character.cooldown ? 1 - raid.skillCd / raid.character.cooldown : 1,
      skillReady: raid.skillCd <= 0,
      armorGrade: itemDef(armor.id)?.grade || 0,
      health: player.health,
      healthMax: player.maxHealth,
      name: raid.roster?.get(PLAYER)?.name || "",
      role: raid.character.name,
      quick: { id: wheel.selected, count: supplies[wheel.selected] || 0 },
      wheel: wheel.open ? { hover: wheel.hover, pointer: wheel.pointer, counts: supplies } : null,
      packText: `${String(inventory.backpack.items.length).padStart(2, "0")} / ${inventory.backpack.slots}`,
      prompt: action.prompt,
      progress: action.progress,
      useId: using?.id || throwAction.current?.kind || null,
      useKind: using ? itemDef(using.id)?.kind : null,
      throwKind: throwView().count ? raid.throwKind : null,
      load: raid.load,
    });
  }

  events.on("input:interrupt", () => {
    if (flow.state === "spectating") stopSpectating();
    else pause();
  });
  events.on("raid:skill", ({ text }) => overlay.toast(text));
  // A ranking unit's shield (src/enemies/shield.js): say so when one comes up nearby, and when yours breaks it.
  events.on("enemy:shield", ({ enemy, raised, broke, byPlayer }) => {
    if (!inMatch() || !enemy) return;
    const label = enemy.archetype === "boss" ? "Boss" : "精英";
    if (raised && enemy.pos.distanceToSquared(player.pos) < 45 ** 2) overlay.toast(`${label}展开正面护盾 · 绕到侧后或将其击碎`);
    else if (broke && (byPlayer || enemy.pos.distanceToSquared(player.pos) < 45 ** 2)) overlay.toast(`${label}护盾已碎裂`);
  });
  events.on("enemy:killed", ({ enemy, cause, headshot }) => {
    if (!inMatch() || !enemy) return;
    // a hunter's fall is announced by the rules (onRulesEvent); the garrison's only here
    if (cause === "player" && !enemy.hunter) events.emit("player:takedown", { kind: "kill", enemy, headshot, major: enemy.archetype === "elite" || enemy.archetype === "boss" });
    // A hunter drops what its profile carries; the garrison drops by role.
    if (raid.arena) return; // 3v3 对抗 is kits only: nothing drops
    const table = enemy.hunter ? archetypeOf(enemy.hunter.archetype).profile : enemy.archetype || "scav";
    makeDrop(enemy.pos.clone(), table, null, enemy.hunt ? `drop:${enemy.hunt.id}` : null);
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
  function teardown() {
    bots.reset();
    enemies.clear();
    setArena(null);
    props.reset();
    throwables.reset();
    clearLoot();
  }
  function leaveMatch() {
    if (flow.state === "paused") context.audio.setPaused?.(false);
    if (flow.state === "spectating") spectator.stop();
    endAfterlife();
    raid.container = raid.search = null;
    player.detached = false;
    // A networked match this page hosts runs on behind the lobby until it is over (background()).
    if (!raid.net) teardown();
    bountyHud.reset();
    hud.setMarkers([]);
    overlay.setVisible(false);
    showTitleCamera();
    raid.staged = false;
    setState("title");
  }
  context.render.exposure = 1.25;
  context.scene.environmentIntensity = 1.1;
  context.ground.setRain?.(false);
  // The screens are the front's: created while a match deploys, this leaves them as they are.
  showTitleCamera();
  return flow;
}

export { createRaidFlow };
