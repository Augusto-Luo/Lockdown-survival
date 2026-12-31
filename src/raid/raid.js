// Bounty extraction match: two teams of three insert, hunt the Mini-Bosses for the time cores that keep the
// one clock running, open the bunker, kill the Boss in the hall below twice over and carry its core
// up to their own way out. None of that is ever explained on screen (a count and one word: squad-view.js): what
// the rules announce becomes light and sound here (hunt-signs.js), not words.
// This file is the glue: it picks the sites, builds the roster and the rules, feeds them the
// player's intent, and turns what the rules announce into HUD, props and the end screens.
import { Group, Vector3 } from "../vendor/three-r180.js";
import { createFieldLoot } from "./field-loot.js";
import { createLootLedger } from "./loot-ledger.js";
import { REACH, aimScore, createSight, pickTarget, reachOf } from "./reach.js";
import { createRaidOverlay } from "./overlay.js";
import { coreItemId, coreTitle, itemDef } from "./items.js";
import { createArmorState, equipVest, absorbDamage, repairArmor } from "./armor.js";
import { characterDef } from "./characters.js";
import { kitDef, kitReserve } from "./kits.js";
import { moveRaidItem } from "./equipment.js";
import { formationFits, inSight, isSafeGroundPoint } from "./spawning.js";
import { RISK_NAMES, zoneRisk, enemyLoot, containerLoot } from "./risk.js";
import { createUseAction } from "./use-action.js";
import { createItemWheel, WHEEL_ITEMS } from "./item-wheel.js";
import { roomFor, sortItems } from "./item-stacks.js";
import { loadEffects } from "./weight.js";
import { createThrowAction } from "../weapons/throw-action.js";
import { armKit } from "../weapons/linearms.js";
import { createThrowView } from "../weapons/throw-view.js";
import { createUseView } from "../weapons/use-view.js";
import { createBountyProps } from "./bounty-props.js";
import { createHuntSigns } from "./hunt-signs.js";
import { createTorches } from "./torches.js";
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { matchConfig, distinctNames, squadmates, rescueLine, deathLine, leaveReport, taskLine, LEAVE_LINE } from "../match/squad-view.js";
import { packGear } from "../match/kept-gear.js";
import { riddlesFor } from "../match/whispers.js";
import { createRoster } from "../match/teams.js";
import { PROMPT, createBountyRules } from "../match/bounty-rules.js";
import { chooseMatchSites, clearDisc } from "../match/sites.js";
import { createHunterBots } from "../enemies/hunter-bots.js";
import { createThrowables } from "../weapons/throwables.js";
import { dazed, paceLeft } from "../combat/blast.js";
import { createBountyHud, clock } from "../ui/bounty-hud.js";
import { createInteractRings } from "../ui/interact-rings.js";
import { locationLabel, zoneAt } from "../world/region-query.js";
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
import { createGalleryShell } from "./gallery-shell.js";
import { ROPE, ROPES, ropeAt } from "../world/ropes.js";
import { liftAt, liftCentre } from "../effects/ascent.js";

const TUNE = {
  searchSeconds: 1.8,
  searchSlack: 0.9, // metres past arm's length before a search is given up
  answerSeconds: 4, // a box asked for over the relay and not answered by then is let go of
};
const PLAYER = "player";
const FRAG_WARN = 15; // metres: a hostile frag nearer than this is marked on the HUD
// The local player's squad: set from the room's launch setup at every deployment.
let OWN = BOUNTY.teams[0].id;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isCore = (entry) => itemDef(entry.id)?.kind === "core";
const OUT = new Set(["dead", "gone"]); // of a match: killed, or left it alive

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
    throwKind: "flashbang",
    // Out by a beacon: this player on the way up in its light, and when the last squad went.
    lift: null, partedAt: -Infinity,
    // A hunt says nothing about itself: no blobs on the compass (src/ui/hud.js), a torch in hand.
    get hunting() { return Boolean(raid.rules) && !raid.arena; },
    lastFoe: null, // whoever hurt this player last: { name, title }
    // carried weight (src/raid/weight.js) and what the legs may do this frame: read by player.js
    load: null, motion: null, dazed: 0,
    // A match shared with other pages (src/net/match-link.js): the link while this page is in it
    // or hosts it, `live` once it runs, the room's seed and the stream the deal is drawn from.
    net: null, live: false, seed: null, matchRng: null, attacker: null,
    // Who has which box open and what is left in it, for the whole match (src/raid/loot-ledger.js).
    boxes: createLootLedger(),
    // 3v3 对抗 (src/match/skirmish-rules.js): the arena the world is closed around, whether the
    // squads stand frozen before the match, whether this player is dead and waiting to be put
    // back (and watching), and the gun of the squad's ladder this player was last handed.
    arena: null, frozen: false, respawning: false, ladderGun: null,
  };
  const bots = createHunterBots(context);
  const bountyHud = createBountyHud(context);
  const props = createBountyProps(context.scene);
  const signs = createHuntSigns(context, props);
  const torches = createTorches(context);
  const fence = createArenaFence(context.scene), shell = createGalleryShell(context.scene); // what an arena puts up
  const throwables = createThrowables(context);
  context.throwables = throwables;
  const useActions = createUseAction();
  const throwAction = createThrowAction();
  const throwArm = createThrowView(context);
  const useArm = createUseView(context);
  const wheel = createItemWheel();
  let equipmentMove = null;
  context.raid = raid;
  const overlay = createRaidOverlay(context, {
    async onMoveEquipment(source, target) {
      if (equipmentMove || useActions.current || raid.downed) return { ok: false, reason: "请先完成当前操作" };
      const box = raid.container;
      equipmentMove = moveRaidItem({ weapon: context.weapon, backpack: inventory.backpack, armor, container: raid.container ? { items: raid.container.loot } : null }, source, target);
      let result;
      try {
        result = await equipmentMove;
      } finally {
        equipmentMove = null;
      }
      if (result.ok) {
        if (result.core) {
          result.leave ? leaveCore(result.core) : takeCore(result.core); // nothing has moved: the rules say who has it
          return result;
        }
        if (result.dropped?.length) putDown(result.dropped);
        if (box && box === raid.container && [source.type, target.type].includes("container")) raid.boxes.set(box.key, box.loot);
        overlay.bag(inventory.backpack.items);
        const moved = result.moved;
        const label = `${itemDef(moved.id).name} ×${moved.qty}`;
        if (target.type === "ground") overlay.toast(`已丢下 ${label}`);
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
    onTakeSupplies: () => takeAllContainer((entry) => !["weapon", "armor", "core"].includes(itemDef(entry.id)?.kind)),
    onSelectWeapon(slot) {
      if (equipmentMove || raid.downed || throwAction.active || !context.weapon.slots[slot]) return;
      context.weapon.select(slot);
    },
  });
  const rawDamage = player.damage.bind(player);
  const lootGroup = new Group();
  lootGroup.name = "raid-loot";
  context.scene.add(lootGroup);
  // In a networked match a drawer or a body holds the same on every page that looks into it.
  const lootRandom = (seedKey) => raid.seed != null && seedKey ? createRandom(subSeed(raid.seed, seedKey)) : context.rng || Math.random;
  const field = createFieldLoot({ parent: lootGroup, physics: context.physics, roll: (table, seedKey) => enemyLoot(table, lootRandom(seedKey)), peek: (key) => raid.boxes.peek(key) });
  const rings = createInteractRings(context, overlay.root);
  context.rings = rings; // placed by src/app/runtime.js once the camera has moved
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
      if (!raid.afterlife || flow.state !== raid.screen || raid.arena) return;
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
          boss: { alive: rules.state.boss.alive, stage: rules.state.boss.stage || null, pos: round(rules.state.boss.pos), label: rules.state.boss.label },
          blackout: Boolean(rules.state.blackout), added: rules.state.added || 0, given: [...(rules.state.given || [])],
          squads: raid.arena ? {} : Object.fromEntries(raid.teams.map((team) => [team.id, { earned: rules.earned(team.id), ...rules.outcome(team.id) }])),
          gate: { state: rules.state.gate.state, left: +rules.state.gate.left.toFixed(1), sealed: props.sealed, points: rules.state.gates.map((gate) => ({ id: gate.id, pos: round(gate.pos) })) },
          elites: rules.state.elites.map((elite) => ({ id: elite.id, zone: elite.zone, alive: elite.alive, title: elite.title, pos: round(elite.pos) })),
          cores: (rules.state.cores || []).map((core) => ({ id: core.id, title: core.title, state: core.state, carrier: core.carrier, pos: round(core.pos) })),
          echoes: (rules.state.echoes || []).map((post) => ({ id: post.id, pos: round(post.pos) })),
          bounties: rules.state.bounties.map((bounty) => ({ id: bounty.id, state: bounty.state, carrier: bounty.carrier, team: bounty.team, pos: round(bounty.pos) })),
          extractions: rules.state.extractions.map((point) => ({ id: point.id, team: point.team, pos: round(point.pos) })),
          beacons: [...rules.state.beacons].map(([team, beacon]) => ({ team, point: beacon.point, left: +beacon.left.toFixed(1) })),
          drops: rules.state.drops.map((drop) => ({ id: drop.id, team: drop.team, pos: round(drop.pos) })),
          strays: (rules.state.strays || []).map((squad) => ({ id: squad.id, pos: round(squad.pos), gone: squad.gone })),
          wiped: [...rules.state.wiped],
          player: { status: rules.statusOf(PLAYER), carrying: rules.carrying(PLAYER), cores: rules.coresOf(PLAYER).map((core) => core.id), bleed: +rules.bleedLeft(PLAYER).toFixed(1), revivesLeft: rules.revivesLeft(PLAYER) },
          teams: raid.teams.map((team) => ({ id: team.id, start: round(team.start.pos), members: team.members.map((member) => ({ ...member, status: rules.statusOf(member.id) })) })),
          skirmish: raid.arena ? { arena: raid.arena.id, phase: rules.state.phase, left: +rules.state.left.toFixed(1), ladder: Object.fromEntries(raid.teams.map((team) => [team.id, { ...rules.state.ladder[team.id], weapon: rules.weaponOf(team.id) }])), score: { ...rules.state.score }, frozen: raid.frozen, respawning: raid.respawning, respawnLeft: +rules.respawnLeft(PLAYER).toFixed(1), gun: context.weapon.id } : null,
        } : null,
        bots: bots.status().map((bot) => ({ ...bot, pos: round(bot.pos), health: +bot.health.toFixed(1) })),
        garrison: enemies.list.filter((enemy) => enemy.alive && !enemy.hunter).length,
        net: raid.net ? raid.net.snapshot() : null,
      };
    },
    // Debug and test handles (window.__G.game.debug): the live match objects.
    debug: { raid, bots, bountyHud, props, signs, torches, fence, shell, throwables, throwAction, inventory, overlay, session, field, rings, conclude: (won, report) => conclude(won, report) },
  };
  context.game = flow;

  function setState(state) {
    flow.state = state;
    events.emit("game:state", { state });
  }

  function clearLoot() {
    field.clear();
    sight.clear();
    rings.clear();
  }

  function placeContainers() {
    field.place(level.supplyPoints || []);
    for (const stash of field.stashes) stash.risk = zoneRisk(stash.pos);
  }

  // The echo posts near enough to be marked on the HUD, and which of them have nothing left to tell this
  // squad. One that is marked stays so until it is a little further off again.
  function nearPosts() {
    const { marked, unmarked } = BOUNTY.echo, posts = raid.arena ? [] : raid.rules.view(OWN).echoes;
    raid.posts = posts.filter(({ id, pos }) =>
      Math.hypot(pos.x - player.pos.x, pos.y - player.pos.y, pos.z - player.pos.z) <= (raid.posts?.some((post) => post.id === id) ? unmarked : marked));
    return raid.posts;
  }

  // On the compass and in the world there are only the squadmates, somebody else's frag about to go off,
  // and the echo posts close by. What there is to hunt is found by ear and eye. Rebuilt only when that
  // set changes.
  function refreshMarkers(force = false) {
    const rules = raid.rules;
    if (!rules) return;
    const mates = squad().map((mate) => ({ ...mate, status: rules.statusOf(mate.id) }));
    const frags = throwables.grenades.filter((grenade) => grenade.kind === "frag" && grenade.by !== PLAYER &&
      raid.roster.hostile(grenade.by, PLAYER) && grenade.pos.distanceToSquared(player.pos) < FRAG_WARN ** 2);
    const posts = nearPosts();
    const key = [frags.map((grenade) => grenade.id).join(","), mates.map((mate) => mate.status).join(","), posts.map((post) => post.id + post.asked).join(",")].join("|");
    if (!force && key === raid.markerKey) return;
    raid.markerKey = key;
    const markers = [];
    for (const grenade of frags) markers.push({ id: `frag-${grenade.id}`, kind: "threat frag", short: "手雷", label: "手雷", pos: grenade.pos });
    for (const mate of mates) if (!OUT.has(mate.status)) markers.push({
      id: `mate-${mate.id}`, kind: mate.status === "downed" ? "mate down" : "mate", short: mate.status === "downed" ? `${mate.name}倒地` : mate.name, label: mate.name, pos: mate.body.pos,
    });
    // a sign without a name, on the thing itself (the HUD draws a marker 1.9 m over what it is given)
    for (const { id, pos, asked } of posts) {
      const { x, y, z } = props.marks.get(`echo:${id}`)?.mark || above(pos, 1.2);
      markers.push({ id: `post-${id}`, kind: asked ? "post spent" : "post", short: "", label: "", pos: { x, y: y - 1.9, z } });
    }
    hud.setMarkers(markers);
  }

  // Out of the pack and onto the floor, in front of the player and never through a wall.
  function putDown(items) {
    raid.boxes.put(field.putDown(items, player.pos, { yaw: player.yaw, owner: raid.net?.seat || PLAYER, clear: (from, to) => context.physics.lineOfSight(from, to) }));
  }

  // One ledger a match. Over a relay the host's decides and the other pages ask it.
  function openLedger(net) {
    raid.boxes = createLootLedger({
      me: PLAYER, authority: !net || net.host,
      ask: (...request) => net?.askBox(...request),
      tell: (records, to) => net?.tellBoxes(records, to),
      changed(record) {
        const opened = field.apply(record, record.holder === PLAYER);
        if (opened) context.audio.play?.("reload_bolt", { pos: opened.mark, pitch: opened.spot === "radio" ? 0.7 : 0.5, gain: 0.8 });
      },
    });
  }

  // Off the floor: a gun goes into an empty hand, a vest onto a bare chest, the rest into the pack.
  // Over a relay it is whoever's hand the host heard of first: `raid.grab` waits for the answer.
  function updateGrab(dt) {
    const grab = raid.grab;
    if (!grab) return;
    const mine = raid.boxes.claim(grab.thing.key);
    if (mine && !equipmentMove && !useActions.current) {
      raid.grab = null;
      return void pickUp(grab.thing);
    }
    if (mine === false || (grab.t += dt) > TUNE.answerSeconds || raid.downed || !player.alive || !field.loose.includes(grab.thing)) {
      raid.boxes.release(grab.thing.key);
      raid.grab = null;
    }
  }

  async function pickUp(thing) {
    const [entry] = thing.loot, { kind, name } = itemDef(entry.id), empty = context.weapon.slots.findIndex((id) => !id);
    const target = kind === "weapon" && empty >= 0 ? { type: "slot", index: empty } : kind === "armor" && !armor.id ? { type: "armor", index: 0 } : { type: "bag" };
    context.weapon.interrupt?.();
    equipmentMove = moveRaidItem({ weapon: context.weapon, backpack: inventory.backpack, armor, container: { items: thing.loot } }, { type: "container", index: 0 }, target);
    let result;
    try {
      result = await equipmentMove;
    } finally {
      equipmentMove = null;
      raid.boxes.release(thing.key, thing.loot); // taken whole, it is gone from every page
    }
    if (!result.ok) return void (result.reason && overlay.toast(result.reason));
    overlay.bag(inventory.backpack.items);
    overlay.toast(`已拾取 ${name}${result.moved.qty > 1 ? ` ×${result.moved.qty}` : ""}`);
    context.audio.play?.("reload_magin", { pitch: 0.8, gain: 0.7 });
  }

  // A time core out of the box it lies in: the rules hand it over (over a relay the host's do) and
  // announce it; it is in the pack and out of the box from then on (packCores). It needs a cell.
  function takeCore(itemId) {
    const { rules } = raid, title = coreTitle(itemId), { items, slots } = inventory.backpack;
    const core = rules.state.cores?.find((entry) => entry.state === "ground" && entry.title === title);
    if (!core) return;
    if (roomFor(items, { id: itemId, qty: 1 }, slots) < 1) return overlay.toast("背包已满");
    rules.mirror ? raid.net?.takeCore(core.id) : rules.takeCore(PLAYER, core.id);
  }
  // ...and one put down again, where the player stands.
  function leaveCore(itemId) {
    const { rules } = raid, core = rules.coresOf(PLAYER).find((entry) => entry.title === coreTitle(itemId));
    if (core) rules.mirror ? raid.net?.leaveCore(core.id) : rules.leaveCore(PLAYER, core.id);
  }
  // The cores the rules say this player has are in the pack, a cell each, and no others. One that
  // finds the pack full by the time it comes (a guest's, answered late) is put down again.
  let refused = null;
  function packCores() {
    if (raid.arena || equipmentMove) return;
    const { backpack } = inventory, held = raid.rules.coresOf(PLAYER), has = backpack.items.filter(isCore);
    if (refused && !held.some((core) => core.id === refused)) refused = null;
    const missing = held.filter((core) => core.id !== refused && !has.some((entry) => entry.id === coreItemId(core.title)));
    const stale = has.some((entry) => !held.some((core) => entry.id === coreItemId(core.title)));
    if (!missing.length && !stale) return;
    if (stale) backpack.items = backpack.items.filter((entry) => !isCore(entry) || held.some((core) => entry.id === coreItemId(core.title)));
    for (const core of missing) {
      const id = coreItemId(core.title);
      if (inventory.loot(id)) overlay.toast(`已拾取 ${itemDef(id).name}`);
      else {
        refused = core.id;
        leaveCore(id);
        overlay.toast("背包已满");
      }
    }
    overlay.bag(backpack.items);
  }

  function cancelUseAction() {
    useActions.cancel();
    context.weapon.setUsing?.(false);
    if (context.weapon.debug) context.weapon.debug.noFire = raid.downed;
  }

  function closeContainer() {
    const target = raid.container, { boxes } = raid;
    if (target) {
      const letGo = () => boxes.release(target.key, target.loot);
      field.shut(target);
      equipmentMove ? equipmentMove.then(letGo, letGo) : letGo(); // a gun on its way out of it is counted first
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

  // Stop looking for what is in a box: somebody else may.
  function endSearch() {
    if (raid.search) raid.boxes.release(raid.search.target.key);
    raid.search = null;
  }

  // This player is out of it, whatever they were at: the match may go on without them.
  function letGoOfBoxes() {
    endSearch();
    if (raid.container) raid.boxes.release(raid.container.key, raid.container.loot);
    if (raid.grab) raid.boxes.release(raid.grab.thing.key);
    raid.container = raid.grab = null;
  }

  function openContainer(target) {
    cancelUseAction();
    context.weapon.interrupt?.();
    raid.container = target;
    target.loot ||= containerLoot(target.tier, target.risk, lootRandom(target.seedKey));
    field.opened(target);
    context.audio.play?.("reload_bolt", { pos: target.mark, pitch: target.spot === "radio" ? 0.7 : 0.5, gain: 0.8 });
    bountyHud.toggleMap(false);
    input.setGameplay && input.setGameplay(false);
    overlay.openSearch({
      items: target.loot,
      label: target.risk == null ? target.label : `${target.label} · ${RISK_NAMES[target.risk]}`,
      code: target.code,
      onTakeAll: takeAllContainer,
      onClose: closeContainer,
    });
  }

  function takeAllContainer(filter = null) {
    const target = raid.container;
    if (!target || equipmentMove) return;
    const wanted = typeof filter === "function" ? filter : () => true;
    // The cores first, and a cell kept for each one the host has yet to answer for.
    const cores = target.loot.filter((entry) => isCore(entry) && wanted(entry)), before = inventory.backpack.items.length;
    for (const core of cores) takeCore(core.id);
    packCores();
    const due = Math.max(0, cores.length - (inventory.backpack.items.length - before));
    const { moved, blocked } = inventory.takeAll(target.loot, (entry) => !isCore(entry) && wanted(entry), due);
    if (blocked) overlay.toast("背包已满，剩余物品仍在容器中");
    else if (!moved && !cores.length && !target.loot.length) overlay.toast("容器是空的，可拖入物品存放");
    else if (!moved && typeof filter === "function") overlay.toast("容器里没有补给");
    if (moved) raid.boxes.set(target.key, target.loot);
    overlay.bag(inventory.backpack.items);
  }

  // ---------------------------------------------------------------- match setup

  // An insertion per team on the surface, the strongholds and the echo posts inside the buildings, the
  // lair in the hall and a way out per team back on the surface, all on ground a body can reach (the
  // nav mesh is baked with the gates open).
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
    const config = matchConfig(setup.settings); // the hunt's numbers, or another mode's
    // 3v3 对抗: no sites to pick. The world closes around the arena and each squad starts at one end.
    const skirmish = isSkirmish(config);
    setArena(skirmish ? openArena(config.arena, { physics: context.physics, gates: level.gates || [], rng }) : null, config.teams.findIndex((team) => team.id === OWN));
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
      : { lair: picked.lair, elites: picked.elites, late: picked.late, gates: picked.gates, shafts: picked.shafts, extractions: picked.extractions,
        echoes: picked.echoes, strays: picked.strays };
    // One page referees a networked match; the others mirror what it decides.
    const mirror = Boolean(net && !net.host);
    const rules = skirmish
      ? createSkirmishRules({ roster, sites, config, emit: onRulesEvent, mirror })
      : createBountyRules({ roster, sites, config, emit: onRulesEvent, mirror, rng: Math.random, bonus: setup.bonus || 0,
        opensBoxes: (id) => id === PLAYER || Boolean(roster.get(id)?.human),
        watched: (pos) => inSight(context.physics, roster.hunters.filter(({ id }) => rules.isIn(id)).map(({ body }) => body), pos) });
    Object.assign(raid, { rules, roster, sites, teams, config, grab: null });
    openLedger(net);
    bots.begin({ roster, rules, teams, sites, rng, config, net });
    props.begin(sites, { team: OWN, physics: context.physics, roomSun: context.ground?.roomSun, terminals: !skirmish });
    signs.begin(skirmish ? null : { team: OWN, rules, roster, sites, config });
    torches.begin(!skirmish || raid.arena.dark); // (of the arenas only the station is dark)
    fixed = skirmish ? [] : fixedTargets();
    raid.power = 1;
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
  // fence or the curtains to see, the map batches out of sight switched off); null opens it again.
  // own: which of the arena's two sides this page's squad has.
  function setArena(arena, own = 0) {
    if (!arena && raid.arena) closeArena(context.physics);
    raid.arena = arena;
    raid.frozen = false;
    fence.show(arena, context.physics);
    shell.show(arena, own);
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
    useArm.reset();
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
    useArm.reset();
    wheel.reset();
    if (raid.container) closeContainer();
    if (overlay.bagOpen) toggleBag(false);
    Object.assign(raid, { motion: null, dazed: 0, downed: false, search: null });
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
    active: () => inMatch() && player.alive && raid.rules.statusOf(PLAYER) !== "gone",
    loot: () => (raid.arena ? null : raid.boxes),
    muster: () => bots.muster(),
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
    const gear = isSkirmish(setup.settings) ? null : setup.local.gear || null; // out of the last hunt, instead of a kit
    prep.isOpen && prep.hide();
    menus.show("none");
    try {
      if (equipmentMove) await equipmentMove;
      // 3v3 对抗 hands everybody the first gun of the ladder, whatever the kit issues.
      const ladder = isSkirmish(setup.settings) ? SKIRMISH.ladder : null;
      const [first, second = null] = ladder ? [ladder[0], kit.secondary] : gear ? gear.guns : [kit.primary, kit.secondary];
      await context.weapon.setPrimary(first, second);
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
    const loadout = inventory.startMatch(kit, gear);
    if (isSkirmish(setup.settings)) inventory.ammo.issue(SKIRMISH.ladder[0], ladderReserve(SKIRMISH.ladder[0]));
    const character = characterDef(loadout.character);
    raid.character = character;
    const arms = armKit(setup.own, loadout.character);
    context.weapon.setArmKit(arms);
    throwArm.setArmKit(arms);
    useArm.setArmKit(arms);
    Object.assign(raid, { time: 0, skillCd: 0, search: null, downed: false, held: 0, log: [], markerKey: "", fate: null, scene: null, screen: "dead", told: false, protectUntil: BOUNTY.protectSeconds, lift: null, partedAt: -Infinity, lastFoe: null, load: null, motion: null, posts: null, riddles: null });
    throwAction.cancel();
    throwArm.reset();
    useArm.reset();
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
    equipVest(armor, loadout.armor, loadout.durability);
    player.damage = hurtPlayer;
    player.invulnerable = true;
    if (!raid.arena) placeContainers(); // 3v3 对抗 is kits only: nothing to search
    overlay.bag(inventory.backpack.items, (id) => itemDef(id)?.name || id);
    overlay.setVisible(true);
    overlay.toast(gear ? "上局装备就绪" : `${kit.name}包就绪`);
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
      const mates = squad().map((mate) => mate.name).join("和");
      if (raid.arena) {
        const { freezeSeconds, killsPerLevel, ladder } = raid.config.skirmish;
        hud.radio(`已进入${raid.arena.name}。${mates ? mates + "和你同队。" : ""}${raid.arena.dark ? "室内没有照明，按 L 开手电。" : ""}${freezeSeconds} 秒预备后开战：小队每击杀 ${killsPerLevel} 人，全队换下一把武器，共 ${ladder.length} 把，用最后一把完成击杀获胜`, 8);
      }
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
  // by: whoever did it, a body or a roster id, for the one line the end has to say.
  function hurtPlayer(amount, source, headshot = false, by = null) {
    const rules = raid.rules;
    if (!player.alive || player.invulnerable || !rules || !inMatch()) return;
    raid.lastFoe = foeOf(raid.attacker || by) || raid.lastFoe;
    // A human on another page did this: their seat is the cause, so their page can count the kill.
    const attacker = raid.attacker || (by?.remote?.player ? by.hunt?.id : null);
    const cause = attacker && raid.roster.get(attacker)?.human ? attacker : "combat";
    // On a page that mirrors the rules the host says whether this is down or dead; its event follows.
    const lethal = () => (rules.mirror ? (raid.net?.lethal(cause, headshot), "asked") : rules.lethal(PLAYER, { cause, headshot }));
    if (raid.downed) {
      lethal(); // past the grace period this is the finishing shot
      return;
    }
    const dealt = absorbDamage(armor, amount);
    if (player.health - dealt > 0) return rawDamage(dealt, source);
    const outcome = lethal();
    if (outcome === "downed" || outcome === "asked") rawDamage(Math.max(0, player.health - 1), source); // one point until the answer
    else if (player.alive) rawDamage(dealt, source);
  }

  // Somebody as the last line knows them: their name, or a Mini-Boss's title.
  function foeOf(who) {
    const id = typeof who === "string" ? who : who?.hunt?.id;
    const entry = id && id !== PLAYER ? raid.roster?.get(id) : null;
    if (!entry) return null;
    const { body } = entry;
    const site = body?.squadRole === "leader" && raid.rules.state.elites.find((elite) => elite.id === body.squadId);
    return { name: entry.name || "", title: site ? titleDef(site.title)?.name || null : null, boss: body?.archetype === "boss" };
  }

  function goDown() {
    raid.downed = true;
    player.downed = true;
    player.health = 1;
    endSearch();
    if (raid.container) closeContainer();
    if (overlay.bagOpen) toggleBag(false);
    setMap(false);
    cancelUseAction();
    throwAction.cancel(); // a grenade still in the hand stays in the pack
    context.weapon.setVisible(false);
    if (raid.arena) hud.warn("你已倒地");
  }

  function getUp(health) {
    raid.downed = false;
    player.downed = false;
    player.health = Math.min(player.maxHealth, health);
    context.weapon.setVisible(true);
    if (context.weapon.debug) context.weapon.debug.noFire = false;
  }

  // The one line a death in a hunt leaves: what did it.
  function huntDeath(cause) {
    const foe = foeOf(cause) || raid.lastFoe;
    return deathLine({ cause, by: foe, title: foe?.title });
  }

  function playerDied(cause) {
    if (raid.arena) {
      const by = raid.roster?.get(cause);
      raid.fate = raid.fate || { sting: "你已阵亡", title: "阵亡", line: by && by.id !== PLAYER ? `被 ${by.name} 击杀` : "" };
    }
    raid.fate = raid.fate || { sting: "你已阵亡", title: "阵亡", line: huntDeath(cause) };
    raid.downed = false;
    player.downed = false;
    if (player.alive) {
      player.invulnerable = false;
      rawDamage(player.health + 1);
    }
  }

  // What the score should be doing. The hunt on the surface is silent; the alarm starts the chase, harder
  // when the core is ours or the clock is nearly out; our own extraction under way is the peak.
  function musicScene() {
    if (raid.downed) return "downed";
    const { state } = raid.rules;
    if (raid.arena) {
      // 3v3 对抗: quiet while the squads stand ready, music without a siren once the match is live, harder when
      // either squad is on the last gun or the clock is nearly out.
      if (state.phase !== "live") return "search";
      const last = raid.config.skirmish.ladder.length - 1;
      return state.left <= 60 || raid.teams.some((team) => raid.rules.levelOf(team.id) >= last) ? "arenaEnd" : "arena";
    }
    if (state.beacons.has(OWN)) return "extract";
    if (state.bounties.some((bounty) => bounty.state === "carried" && bounty.team === OWN) || raid.rules.timeLeft() <= 60) return "hunted";
    return state.gate.state === "sealed" ? "search" : "hunt";
  }

  // Everything the rules announce lands here once, then goes out to the bots and the HUD.
  // In a networked match the host's rules announce and every other page replays it here.
  function onRulesEvent(type, payload) {
    raid.net?.announce(type, payload);
    events.emit("bounty:event", { type, ...payload });
    const rules = raid.rules;
    const mine = payload.team === OWN;
    if (!raid.arena) signs.event(type, payload); // a hunt speaks in light and sound
    if (payload.broadcast) {
      const against = !mine && type === "ladder:up";
      const tone = mine && type !== "team:wiped" ? "own" : against ? "hot" : "";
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
        events.emit("audio:cue", { cue: "cue_mate_down" });
      }
    } else if (type === "hunter:revived") {
      if (payload.id === PLAYER) getUp(payload.health);
    } else if (type === "hunter:dead") {
      if (payload.id === PLAYER) playerDied(payload.cause);
      else if (raid.arena && isMate(payload.id)) hud.radio(`${raid.roster.get(payload.id).name}阵亡 · ${Math.ceil(payload.seconds || 0)} 秒后重新部署`, 3);
    } else if (type === "bounty:picked") {
      if (payload.by === PLAYER) raid.held++;
    } else if (type === "core:picked" || type === "core:dropped") {
      if (payload.by === PLAYER) packCores();
    } else if (type === "beacon:closed") {
      if (payload.who.length) raid.partedAt = raid.time;
    } else if (type === "hunter:left") {
      if (payload.id === PLAYER && inMatch()) startLift(payload.pos);
    } else if (type === "hunter:respawn") {
      respawn(payload);
    } else if (type === "ladder:up") {
      ladderUp(payload);
    } else if (type === "ladder:live" && inMatch()) {
      hud.warn("交战开始");
    }
  }

  // ---------------------------------------------------------------- pause, end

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
    endSearch(); // an online match keeps ticking underneath the pause screen
    wheel.update(0, { allow: false });
    input.setGameplay && input.setGameplay(false);
    context.audio.setPaused && context.audio.setPaused(true);
    bountyHud.toggleMap(false);
    menus.setPaused({
      time: raid.time,
      left: raid.rules.timeLeft(),
      teams: teamsAlive(),
      total: BOUNTY.teams.length,
      bounty: raid.arena ? skirmishRows(raid.rules, raid.roster, OWN).map((row) => `${row.name}：${row.text}`).join("\n") : taskLine(raid.rules.task(OWN)),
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
    useArm.reset();
    raid.motion = null;
    raid.dazed = 0;
    letGoOfBoxes();
    raid.downed = false;
    player.downed = false;
    bountyHud.toggleMap(false);
    overlayMarks([]);
    rings.clear();
    overlay.setVisible(false);
    input.setGameplay && input.setGameplay(false);
    context.weapon.setVisible(false);
    throwables.reset();
    hud.setMarkers([]);
    hud.show(false);
  }

  // What the room keeps of this match: how it went for each squad (src/match/carryover.js). A match
  // called off, or a skirmish, leaves it nothing.
  function sendBack() {
    const { rules } = raid, told = rules && !raid.arena && !["host", "aborted"].includes(rules.state.over?.reason);
    const results = told ? Object.fromEntries(raid.roster.teams.map((team) => {
      const { result, cores } = rules.outcome(team);
      return [team, { result, cores }];
    })) : null;
    session.send({ type: "endMatch", ...(results && { results }) });
  }

  // Out of a hunt by a beacon, and not done: what this player has on them is theirs in the next one. It
  // is on its way to the room before the results that say so (src/net/room.js).
  function keepGear() {
    const { match } = raid.setup || {};
    session.send({ type: "keep", match, gear: packGear({ slots: context.weapon.slots, armor, items: inventory.backpack.items }) });
    session.out = { match, cores: raid.rules.outcome(OWN).cores }; // for the lobby, ahead of the room's word
  }

  // The one way a match ends on screen. report: { sting, title, line, partial? (out, but not done) }.
  // quit: this player walked out of a networked match that goes on (the host's AI takes the seat).
  function conclude(won, report, { quit = false } = {}) {
    if (flow.state !== "playing" && flow.state !== "paused") return;
    if (flow.state === "paused") context.audio.setPaused?.(false);
    raid.respawning = false;
    const kills = context.combat.stats.kills;
    const stats = context.combat.stats;
    const left = raid.rules.statusOf(PLAYER) === "gone";
    if (left && report.partial && !raid.arena) keepGear();
    inventory.endMatch({ won: won && !report.partial, kills });
    endMatch();
    hud.clearRadio();
    if (won) events.emit("extraction:reached", {});
    // This player is out of it and the others are still at it: the match runs on behind the debrief
    // (background()) for as long as this page stays on it, and the debrief offers the free camera.
    // A squad that got out of a match of one's own has nobody left to wait for.
    const goesOn = !quit && !raid.rules.state.over && (left ? Boolean(raid.net) : !won && !player.alive);
    raid.screen = won ? "won" : "dead";
    raid.told = left;
    debrief(won, report, goesOn && !raid.arena); // (3v3 对抗 has no free camera)
    setState(raid.screen);
    menus.show(raid.screen);
    if (goesOn) {
      raid.afterlife = true;
      return;
    }
    const net = raid.net;
    if (!net) {
      // everyone goes back to the room, unready, for the next raid
      sendBack();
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

  // Back from the free camera to the end screen. The state changes without its event: the end was
  // announced once already (the audio plays its cue on the way into "dead").
  function stopSpectating() {
    if (flow.state !== "spectating") return;
    spectator.stop();
    input.setGameplay?.(false);
    flow.state = raid.screen;
    menus.show(raid.screen);
  }

  // This page stops following a match its player died in: by leaving the debrief, or because the
  // match is over. What conclude() held back happens now.
  function endAfterlife() {
    if (!raid.afterlife) return;
    raid.afterlife = false;
    stopSpectating();
    const net = raid.net;
    if (!net) sendBack(); // everyone goes back to the room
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
    retell(won, report);
  }
  function retell(won, report, spectate = false) {
    const news = won && raid.screen !== "won";
    raid.screen = won ? "won" : "dead";
    debrief(won, report, spectate);
    if (flow.state === "spectating") return; // it is there when they come back to it
    news ? setState("won") : (flow.state = raid.screen);
    menus.show(raid.screen);
  }
  // Our squad got out, or was wiped out, after this player had been killed: what became of it is what
  // the screen says. Without anybody to share the match with, that is also the end of it.
  function followSquad() {
    const mine = raid.rules.outcome(OWN);
    if (raid.told || raid.arena || !mine.through || mine.result === "lost") return;
    raid.told = true;
    if (!raid.net) return afterlifeOver();
    retell(...verdict(null), true);
  }

  // The units the free camera steps through: this player's squad first, then the others.
  function watchTargets() {
    const { roster, rules } = raid;
    if (!roster || !rules) return [];
    return roster.hunters
      .filter((entry) => entry.id !== PLAYER && entry.body?.pos && !OUT.has(rules.statusOf(entry.id)))
      .sort((a, b) => (b.team === OWN) - (a.team === OWN))
      .map((entry) => ({ name: entry.name, team: teamName(entry.team), pos: entry.body.pos, yaw: entry.body.yaw }));
  }
  function watchStatus() {
    const { roster, rules } = raid;
    if (!roster || !rules) return "";
    if (raid.arena) return skirmishStatus(rules, roster, clock(Math.max(0, rules.timeLeft())));
    const squads = roster.teams.map((team) => {
      const members = roster.members(team).filter((entry) => entry.kind !== "garrison");
      return `${teamName(team)} ${members.filter((entry) => !OUT.has(rules.statusOf(entry.id))).length}/${members.length}`;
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
    if (net.host) sendBack();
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
    shell.update(dt);
    const intents = bots.update(dt) || {};
    net?.update(intents, false);
    rules.update(dt, intents);
    // 3v3 对抗: a page that mirrors the rules and missed being put back (it was not listening) does it now.
    if (raid.respawning && rules.mirror && rules.statusOf(PLAYER) === "up") respawn({ id: PLAYER, side: rules.sideOf(OWN) });
    const view = rules.view(OWN);
    if (!raid.arena) context.dusk?.set(duskAt(rules.state.time));
    props.update(dt, rules.state, view, { eye: context.camera.position });
    signs.update(dt);
    torches.update(dt, { roster: raid.roster, held: false });
    if (!raid.arena) field.update(dt, { cores: rules.state.cores, eye: context.camera.position });
    updatePower(dt);
    throwables.update(dt);
    net?.flush();
    if (net?.host && !rules.state.over && !net.anyoneLeft && !raid.afterlife) rules.stop("deserted"); // nobody is playing it any more
    if (parting()) return;
    if (rules.state.over) raid.afterlife ? afterlifeOver() : closeNet();
    else if (raid.afterlife) followSquad();
  }

  // How far this squad has come in the hunt, for the riddles it leaves with (src/match/whispers.js).
  function knowledge(cores) {
    const { gate, boss, echoes, cores: all, blackout } = raid.rules.state;
    return {
      cores, open: gate.state !== "sealed", posts: echoes.filter((post) => post.asked.has(OWN)).length,
      dark: blackout && boss.alive, fallen: !boss.alive, rival: all.some((core) => core.state === "carried" && core.team !== OWN),
    };
  }
  // Two of a squad are left with different ones.
  const mySeat = () => Math.max(0, raid.setup?.teams?.find((team) => team.id === OWN)?.members.findIndex((member) => member.local) ?? 0);

  // What the rules decided, in the player's terms.
  const CALLED_OFF = "MATCH CALLED OFF // NO RESULT";
  function verdict(over) {
    if (raid.arena) {
      const result = skirmishVerdict(over, raid.rules, OWN); // null: called off, as below
      if (result) return result;
    }
    // Out is out, whatever becomes of the match afterwards: with the core, or only alive.
    const mine = raid.rules.outcome(OWN), there = mine.who.includes(PLAYER);
    if (mine.result !== "lost" && (there || mine.through || over)) {
      if (mine.result === "full") return [true, { sting: "已撤离", title: "已撤离", line: `真相已揭示：${teamName(OWN)}带着核心离开封锁区。` }];
      raid.riddles ||= riddlesFor(knowledge(mine.cores), (raid.setup?.match || 0) + mySeat());
      return [true, leaveReport({ name: teamName(OWN), cores: mine.cores, riddles: raid.riddles, there })];
    }
    if (!over) return [false, raid.fate || { sting: "你已阵亡", title: "阵亡", line: "" }];
    if (over.reason === "extract") return [false, { sting: "核心被带走", title: `${teamName(over.winner)}撤离`, line: raid.fate?.line || `${teamName(over.winner)}带着核心离开封锁区。` }];
    if (over.reason === "host") return [false, { draw: true, code: CALLED_OFF, sting: "对局中止", title: "房主掉线", line: "房主离开了房间，裁定对局的那一端不在了。本局中止，没有胜者。" }];
    if (over.reason === "aborted" || over.reason === "deserted") return [false, { draw: true, code: CALLED_OFF, sting: "对局中止", title: "对局中止", line: over.reason === "deserted" ? "场上已经没有真人玩家，本局中止。" : "房间收回了这一局，没有胜者。" }];
    // One plain fact about how it ended: what killed this player, or that the clock ran out.
    if (over.reason === "timeout") return [false, { sting: "计时归零", title: "计时归零", line: raid.fate?.line || deathLine({ over: "timeout" }) }];
    return [false, { sting: "全员阵亡", title: over.reason === "partial" ? "小队覆没" : "无人生还", line: raid.fate?.line || "" }];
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
    useActions.begin(id, def.useTime);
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
      projected.copy(enemy.pos).setY(enemy.pos.y + (enemy.hover || 0) + 1.4).project(context.camera);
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

  // Everything F can be for, and the white ring on it (src/ui/interact-rings.js). What stands where
  // it stands all match is listed once, with when there is something to be done with it.
  let fixed = [];
  const targets = [], lookDir = new Vector3();
  const sight = createSight((from, to) => context.physics.lineOfSight(from, to), () => raid.time);
  function fixedTargets() {
    const { state } = raid.rules, list = [];
    const when = {
      gate: () => state.gate.state === "sealed" && Boolean(raid.rules.coreOf(PLAYER)),
      echo: (id) => raid.rules.canWake(PLAYER, id),
      // any beacon that stands free, once this squad has earned its way out: also one it was not told of
      beacon: (id) => Boolean(raid.view?.extraction) && !raid.view.beacon && ![...state.beacons.values()].some((beacon) => beacon.point === id),
    };
    for (const [key, { mark, out }] of props.marks) {
      const [kind, id] = key.split(":");
      list.push({ key, spot: "hold", kind, id, mark, out, live: () => when[kind](id) });
    }
    // the core of the Boss, wherever it lies
    for (const bounty of state.bounties) list.push({ key: `pickup:${bounty.id}`, spot: "hold", kind: "pickup", id: bounty.id, out: null,
      get mark() { return above(bounty.pos, 0.7); }, live: () => bounty.state === "ground" });
    for (const mate of squad()) list.push({ key: `revive:${mate.id}`, spot: "hold", kind: "revive", id: mate.id, out: null,
      get mark() { return above(mate.body.pos, 0.45); }, live: () => raid.rules.statusOf(mate.id) === "downed" });
    for (const rope of ROPES) for (const end of ["top", "foot"]) list.push({ key: `rope:${rope.id}:${end}`, spot: "rope", reach: ROPE.range, out: null,
      mark: { x: rope.rope[0], y: rope[end][1] + 1.25, z: rope.rope[1] }, live: () => true });
    return list;
  }
  const above = (pos, y) => ({ x: pos.x, y: pos.y + y, z: pos.z });

  // The search key and the hold key are the same F: it is for what is being looked at. A hold the
  // rules offer (a mate to revive, a post or a terminal to work) and a box side by side are told
  // apart that way too. The screen shows the key and one of three words (PROMPT), never what for;
  // `hold` marks the key as one to keep down.
  function interaction(dt, hold) {
    if (throwAction.active) return { prompt: "", progress: null }; // the arm says it: no bar for a throw
    const using = useActions.current;
    if (using) {
      const def = itemDef(using.id);
      return { prompt: `${def.kind === "armor_kit" ? "修复护甲" : `使用${def.name}`} · ${(using.duration - using.t).toFixed(1)}s`, progress: using.t / using.duration };
    }
    if (raid.downed || raid.container || raid.rope || !player.alive) return { prompt: "", progress: 0 }; // the search panel owns input
    const eye = context.camera.position, visible = (target) => sight.visible(target, eye);
    const pressed = Boolean(input.pressed && input.pressed("interact")), down = Boolean(input.down && input.down("interact"));
    targets.length = 0;
    field.targets(targets);
    for (const target of fixed) if (target.live()) targets.push(target);
    context.camera.getWorldDirection(lookDir);
    if (raid.search) {
      const { target } = raid.search;
      raid.search.t += dt;
      const mine = raid.boxes.claim(target.key), { t, dur } = raid.search;
      const progress = Math.min(1, dur ? t / dur : 1);
      if (reachOf(target, player.pos) > REACH.range + TUNE.searchSlack || mine === false || t > dur + TUNE.answerSeconds) endSearch();
      else if (progress >= 1 && mine) {
        raid.search = null;
        openContainer(target);
        return { prompt: "", progress: 0 };
      } else {
        rings.feed(targets, { eye, focus: target, progress, visible }); // the ring is the bar
        return { prompt: PROMPT.search, key: "F", progress: null };
      }
    }
    // At hand and looked at. What the rules hold is theirs to say: theirs is only ever `hold`.
    const holdTarget = hold && targets.find((target) => target.spot === "hold" && target.kind === hold.kind && target.id === hold.target);
    let focus = pickTarget(targets.filter((target) => target.spot !== "hold" && (target.spot !== "rope" || !player.climbing)), { pos: player.pos, eye, dir: lookDir, visible });
    if (hold && (!focus || hold.progress > 0 || !holdTarget || aimScore(holdTarget, eye, lookDir) <= aimScore(focus, eye, lookDir))) {
      rings.feed(targets, { eye, focus: holdTarget, progress: hold.progress, visible });
      return {
        prompt: hold.label,
        key: "F",
        hold: true,
        progress: holdTarget ? null : hold.progress,
        intent: down,
      };
    }
    const rope = focus?.spot === "rope" ? ropeAt(player.pos) : null;
    if (focus?.spot === "rope" && !rope) focus = null;
    rings.feed(targets, { eye, focus, visible });
    // A ladder at hand is the player's own affair (src/player/ladder.js): it only has no word yet.
    if (!focus) return player.ladderHint && !player.climbing ? { prompt: PROMPT.use, key: "F", progress: null } : { prompt: "", progress: null };
    if (rope) {
      if (pressed) raid.rope = { ...rope, t: 0, moved: false };
      return { prompt: PROMPT.use, key: "F", progress: null };
    }
    if (focus.spot === "loose") {
      if (pressed && !raid.grab && !equipmentMove && !useActions.current) {
        raid.grab = { thing: focus, t: 0 };
        updateGrab(0);
      }
      return { prompt: PROMPT.use, key: "F", progress: null };
    }
    if (pressed) {
      // What has been gone through once opens at once; over a relay as soon as the host says so.
      if (focus.loot && raid.boxes.claim(focus.key)) openContainer(focus);
      else {
        raid.search = { target: focus, t: 0, dur: focus.loot ? 0 : TUNE.searchSeconds / (1 + (raid.character.lootSpeedBonus || 0)) };
        raid.boxes.claim(focus.key);
        if (!focus.loot) context.audio.play?.("reload_magout", { pos: focus.mark, pitch: 0.55, gain: 0.8 });
      }
    }
    return { prompt: PROMPT.search, key: "F", progress: null };
  }

  // Out by a beacon (src/effects/ascent.js). The rules have let go of this player: hands empty, nothing
  // to be hurt by, and the light takes them up. `centre`: the beacon, or null when this page never heard.
  function startLift(centre) {
    if (raid.lift) return;
    endSearch();
    if (raid.container) closeContainer();
    if (overlay.bagOpen) toggleBag(false);
    if (raid.rope && context.render?.post) context.render.post.fade = 0;
    raid.rope = null;
    setMap(false);
    cancelUseAction();
    throwAction.cancel();
    raid.downed = player.downed = false;
    raid.dazed = 0;
    player.daze = null;
    player.invulnerable = true;
    raid.protectUntil = 0;
    context.weapon.setVisible(false);
    const { lift, radius } = BOUNTY.extraction, from = player.pos.clone();
    raid.lift = { t: 0, from, centre: centre ? liftCentre(from, new Vector3(centre.x, centre.y, centre.z), radius) : from, ...lift };
    player.carried = from.clone();
  }
  // True once they are gone. white: how far the light has taken the view.
  function updateLift(dt) {
    const { lift } = raid;
    lift.t += dt;
    liftAt(lift.t, lift, player.carried);
    lift.white = Math.min(1, Math.max(0, (lift.t - lift.seconds + 0.55) / 0.5)) ** 2;
    return lift.t >= lift.seconds;
  }
  // A squad is on its way up at this moment: nothing ends before it is through.
  const parting = () => raid.time - raid.partedAt < BOUNTY.extraction.lift.seconds + 0.2;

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
    if (tick.pin) events.emit("throwable:pin", { kind: tick.pin, by: PLAYER, pos: null });
    if (tick.release) releaseThrow(tick.release);
    throwArm.update(dt, throwAction.current);
    useArm.update(dt, useActions.current);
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
    // A grenade went off close by: slower for as long as the head rings (src/combat/blast.js). The view
    // shakes (player.js) and everything sounds dull (audio.js) by the same number.
    raid.dazed = dazed(player, context.time?.t ?? 0);
    raid.motion = { speed: load.speed * paceLeft(raid.dazed, BOUNTY.throwables.daze), accel: load.accel, decel: load.decel, crawl: BOUNTY.downed.crawlSpeed };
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

  // The bunker's light: whole, unsteady while the Boss draws it in, then gone for the rest of the match.
  function setPower(level) {
    raid.power = level;
    context.level?.setHallPower?.(level);
    const { power, tune } = context.render || {};
    if (power) power.view = Math.max(level, torches.own.on ? 0.4 : 0.03);
    // the eye does not get used to the dark, and black is black in it: what lights it is the torch
    const night = context.level?.visibility?.inHall ? 1 - level : 0;
    raid.night = night;
    if (tune) {
      tune.maxExposure = 2 - 0.9 * night;
      tune.lift = 1 - 0.8 * night;
    }
  }
  function updatePower(dt) {
    const { boss, blackout } = raid.rules.state, { fadeSeconds } = BOUNTY.blackout;
    if (blackout) setPower(Math.max(0, raid.power - dt / fadeSeconds));
    else if (boss.alive && boss.stage === "charging") {
      const k = 1 - boss.left / BOUNTY.boss.chargeSeconds;
      setPower(1 - (0.25 + 0.45 * k) * (0.5 + 0.5 * Math.sin(raid.time * (17 + 30 * k)) * Math.sin(raid.time * 7.3)));
    } else if (raid.power !== 1) setPower(1);
  }

  // The match's own hour (src/render/dusk.js): 0 as it opens, 1 at the bottom of the blue hour.
  function duskAt(time) {
    const { from, to } = BOUNTY.dusk;
    return Math.max(0, Math.min(1, (time - from) / (to - from)));
  }

  // What this player has to lose, as glyphs: a time core in its owner's colour, hollow once this squad
  // has woken a post with it, and the Boss's core in bone.
  function heldGlyphs() {
    const out = [];
    for (const core of raid.rules.coresOf(PLAYER)) out.push({ kind: "time", colour: titleDef(core.title)?.colour ?? 0xffffff, beats: titleDef(core.title)?.beats || 1, hollow: core.woke.has(OWN) });
    if (raid.rules.carrying(PLAYER).length) out.push({ kind: "core", colour: 0xfff1c2, beats: 1 });
    return out;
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
      shell.update(dt);
      // The squad's rung decides the gun in hand: a step up, or a mirror of the rules catching up.
      const gun = rules.weaponOf(OWN);
      if (gun !== raid.ladderGun && player.alive) takeGun(gun);
    }

    // Bots think, then the rules take everyone's intent for this frame at once.
    const intents = bots.update(dt) || {};
    const hold = rules.statusOf(PLAYER) === "up" ? rules.prompt(PLAYER) : null;
    updateRope(dt);
    updateGrab(dt);
    rings.clear(); // whatever can be worked now is fed again (interaction)
    const action = interaction(dt, hold);
    if (bountyHud.mapOpen || overlay.bagOpen) rings.clear();
    if (action.intent) intents[PLAYER] = { interact: true };
    // Over a relay: this player's report goes out, the other humans' held keys come in (the host
    // referees with them), and what the rules then announce leaves with this frame.
    net?.update(intents, Boolean(action.intent));
    rules.update(dt, intents);
    net?.flush();
    if (net?.host && !rules.state.over && !net.anyoneLeft) rules.stop("deserted");
    // 3v3 对抗: a page that mirrors the rules and missed being put back (it was not listening) does it now.
    if (raid.respawning && rules.mirror && rules.statusOf(PLAYER) === "up") respawn({ id: PLAYER, side: rules.sideOf(OWN) });
    const view = raid.view = rules.view(OWN);
    if (!raid.arena) context.dusk?.set(duskAt(rules.state.time));
    packCores();
    if (!raid.arena && field.update(dt, { cores: rules.state.cores, eye: context.camera.position }) && raid.container) overlay.searchRefresh();
    props.update(dt, rules.state, view, { eye: context.camera.position });
    signs.update(dt);
    if (input.pressed?.("torch") && player.alive) torches.toggle();
    torches.update(dt, { roster: raid.roster, held: player.alive, dark: Math.max(raid.night || 0, context.level?.visibility?.gloom || 0) });
    updatePower(dt);
    updateThrowing(dt);
    throwables.update(dt);
    updateMotion();
    if (raid.frozen || raid.rope) Object.assign(raid.motion, { speed: 0, crawl: 0, sprint: false, jump: false });
    refreshMarkers();

    // 3v3 对抗: dead is not out. The player lies where they fell until the rules put them back
    // (fall), unless the match is decided or this player walked out of it.
    let fallen = false;
    if (rules.statusOf(PLAYER) === "gone") { // out by a beacon: up in its light first, then that is that
      if (!raid.lift) startLift(null);
      if (updateLift(dt) && !equipmentMove) {
        conclude(...verdict(rules.state.over));
        return false;
      }
      fallen = true;
    }
    if (!player.alive) {
      const waits = raid.arena && !rules.state.over && !rules.left(PLAYER);
      if (!waits || equipmentMove) {
        if (!equipmentMove) conclude(...(rules.state.over && raid.arena ? verdict(rules.state.over) : [false, raid.fate || { sting: "你已阵亡", title: "阵亡", line: "" }]));
        return false;
      }
      fall();
      fallen = true;
    }
    if (rules.state.over && !equipmentMove && !raid.lift) {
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

    const scene = musicScene();
    if (scene !== raid.scene) {
      raid.scene = scene;
      events.emit("music:scene", { scene });
    }
    const mates = squadmates(own());
    const hudState = {
      timeLeft: rules.timeLeft(),
      kills: context.combat.stats.kills,
      goal: raid.arena ? "" : taskLine(rules.task(OWN)),
      aside: !raid.arena && view.extraction ? LEAVE_LINE : "",
      held: raid.arena ? [] : heldGlyphs(),
      mates,
      down: downView(),
      bigLine: clock(rules.timeLeft()),
      throwable: throwView(),
      flash: Math.max(throwables.blind || 0, raid.lift?.white || 0),
      // our beacon's own seconds, which are nobody else's
      gate: view.beacon ? { left: view.beacon.left, total: view.beacon.seconds, label: "", tone: "beacon" } : null,
      map: {
        mates: mates.filter((mate) => !OUT.has(mate.state)).map((mate) => ({ pos: mate.pos, state: mate.state })),
        // our own, or the one we have running, wherever we found that
        posts: raid.posts || [],
        exit: view.extraction ? { pos: (view.beacon || view.extraction).pos, progress: view.beacon ? 1 - view.beacon.left / view.beacon.seconds : null } : null,
      },
    };
    if (raid.arena) {
      // 3v3 对抗: the contract column is both squads' place on the ladder, the gate plate the
      // countdown before the match, and the maps show the arena's limit instead of the doors.
      Object.assign(hudState, {
        hotAt: 60,
        goal: skirmishGoal(rules, raid.roster, OWN),
        bigLine: skirmishStatus(rules, raid.roster, clock(rules.timeLeft())),
        score: skirmishScore(rules, OWN),
        gate: rules.state.phase === "freeze" ? { left: rules.state.left, total: raid.config.skirmish.freezeSeconds, label: "READY // 武器升级 · 预备" } : null,
        redeploy: fallen ? redeployView() : null,
        map: { ...hudState.map, ring: raid.arena.ring },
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
      promptKey: action.key || "",
      promptHold: Boolean(action.hold),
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
  events.on("enemy:killed", ({ enemy, cause, headshot }) => {
    if (!inMatch() || !enemy) return;
    // a hunter's fall is announced by the rules (onRulesEvent); the garrison's only here
    if (cause === "player" && !enemy.hunter) events.emit("player:takedown", { kind: "kill", enemy, headshot, major: enemy.archetype === "elite" || enemy.archetype === "boss" });
    // A hunter drops what its profile carries; the garrison drops by role.
    // Nothing at all in 3v3 对抗, which is kits only, nor from strays.
    if (raid.arena || enemy.squadId?.startsWith("stray-")) return;
    const table = enemy.hunter ? archetypeOf(enemy.hunter.archetype).profile : enemy.archetype || "scav";
    field.killed({ enemy, pos: enemy.pos, table, seedKey: enemy.hunt ? `drop:${enemy.hunt.id}` : null });
  });
  // …and it lies there once the body has come apart (src/effects/dissolve.js).
  events.on("enemy:dissolve", ({ enemy, pos }) => field.fallen(enemy, pos));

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
    signs.reset();
    torches.reset();
    setPower(1);
    context.dusk?.set(0);
    throwables.reset();
    clearLoot();
  }
  function leaveMatch() {
    if (flow.state === "paused") context.audio.setPaused?.(false);
    if (flow.state === "spectating") spectator.stop();
    endAfterlife();
    letGoOfBoxes();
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
