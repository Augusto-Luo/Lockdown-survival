import { Vector3 } from "../vendor/three-r180.js";
import { besides, placeSquad, spreadSquad, isSafeGroundPoint } from "../raid/spawning.js";
import { kitDef } from "../raid/kits.js";
import { itemDef } from "../raid/items.js";
import { ARSENAL } from "../weapons/arsenal.js";
import { GARRISON } from "../match/teams.js";
import { zoneAt } from "../world/region-query.js";
import { titleDef } from "../match/bounty-config.js";
import { createRandom } from "../core/random.js";
import { applyEnemyDifficulty } from "./difficulty.js";
import { fitShield } from "./shield.js";
import { hangHeight, hangUp, startle } from "./hanging.js";

const horizontal = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export const INSERTION_SPACING = 2.4; // metres between two hunters put down together

function insertion(physics, center, occupied, rng) {
  const angle = rng() * Math.PI * 2;
  for (const radius of [3, 2.2, 3.9]) {
    for (let sector = 0; sector < 16; sector++) {
      const yaw = angle + sector * Math.PI / 8;
      const raw = new Vector3(center.x + radius * Math.cos(yaw), center.y, center.z + radius * Math.sin(yaw));
      raw.y = physics.groundHeight(raw.x, raw.z, center.y + 0.6);
      for (const point of [raw, physics.nav.nearestPoint?.(raw, 1.5)]) {
        if (!isSafeGroundPoint(physics, point)) continue;
        const distance = horizontal(point, center);
        if (distance >= 2 && distance <= 4 && occupied.every(p => p.distanceTo(point) >= INSERTION_SPACING) &&
            (!physics.nav.canReach || physics.nav.canReach(center, point))) return point;
      }
    }
  }
  throw new Error("No reachable hunter insertion within 2–4 m of team start");
}

// Where a squad's bots stand at its insertion: `count` spots in a ring around `center`, which is the
// player's own when there is one.
export function insertSquad(physics, center, count, rng) {
  const spots = [];
  while (spots.length < count) spots.push(insertion(physics, center, spots, rng));
  return spots;
}

// The gun a hunter body holds and fires: the kit's, or in 3v3 对抗 the squad's rung of the ladder.
export function armHunter(enemy, weaponId) {
  const def = ARSENAL.find(entry => entry.id === weaponId);
  if (!def) return;
  enemy.issuedWeapon = def;
  enemy.weaponId = def.id;
  enemy.setWeapon?.(def.id);
  enemy.reloadLeft = 0;
  if (enemy.hunt) Object.assign(enemy.hunt, { magRounds: 0, rounds: 0, winding: false });
}

// A kit's supplies as a bot carries them: medicine, armour kits, grenades.
function supply(enemy, kit) {
  enemy.medical = kit.supplies.filter(item => item.id === "bandage" || item.id === "medkit").flatMap(item =>
    Array.from({ length: item.qty }, () => item.id));
  // The rest of the kit a bot can use: armour kits between fights, grenades in them.
  const count = id => kit.supplies.filter(item => item.id === id).reduce((sum, item) => sum + item.qty, 0);
  enemy.repairs = count("armor_kit");
  enemy.grenades = { flashbang: count("flashbang"), frag: count("frag") };
}
// 3v3 对抗, a step up the ladder: the kit's supplies again, and the grenade that came with the step.
export function resupplyHunter(enemy, kitId, gift = null) {
  const kept = enemy.grenades || { flashbang: 0, frag: 0 };
  supply(enemy, kitDef(kitId));
  for (const kind of ["flashbang", "frag"]) enemy.grenades[kind] = Math.max(enemy.grenades[kind], kept[kind]);
  if (gift && gift in enemy.grenades) enemy.grenades[gift]++;
}

function equip(enemy, role, team, arena) {
  applyEnemyDifficulty(enemy, role.profile);
  const kit = kitDef(role.kit, team, arena), armor = itemDef(kit.armor);
  enemy.issuedWeapon = ARSENAL.find(def => def.id === kit.primary);
  enemy.pair = kit.secondary ? {
    lever: { gun: enemy.issuedWeapon, used: 0 },
    revolver: { gun: ARSENAL.find(def => def.id === kit.secondary), used: 0 },
  } : null;
  supply(enemy, kit);
  enemy.weaponId = kit.primary;
  enemy.setWeapon?.(kit.primary);
  enemy.maxArmor = enemy.armorDurability = armor.durability;
  enemy.armorReduction = armor.reduction;
  [enemy.rangeMin, enemy.rangeMax] = role.engage;
  enemy.sightRange = Math.max(enemy.sightRange, role.engage[1] + 12);
  enemy.fireRange = Math.max(enemy.fireRange, role.engage[1] + 4);
  enemy.pursuitRange = Math.max(enemy.pursuitRange, enemy.sightRange);
}

function drawPatrol(mix, rng) {
  let roll = rng() * mix.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [id, weight] of mix) if ((roll -= weight) < 0) return id;
  return mix[0][0];
}

// One seat's body: put down at `pos`, wearing the seat's kit. In 3v3 对抗 the gun is the squad's
// rung of the ladder, whatever the kit issues.
export function deployHunter(context, match, team, member, pos, yaw) {
  const enemy = context.enemies.spawn("hound", pos, { yaw });
  if (!enemy) throw new Error("Hound pool exhausted during deployment");
  enemy.markedUntil = 0;
  enemy.blindUntil = 0;
  enemy.daze = null;
  const archetype = member.slot;
  // A seat may carry its own kit (the room lets bots and stand-ins pick one).
  const role = match.config.archetypes[archetype];
  equip(enemy, member.kit ? { ...role, kit: member.kit } : role, team.id, Boolean(match.arena));
  enemy.kitId = member.kit || role.kit;
  if (match.arena && match.rules.weaponOf) armHunter(enemy, match.rules.weaponOf(team.id));
  enemy.callsign = member.name;
  // `character` is the class a human picked for this seat: the body wears it (human-shells.js).
  enemy.hunter = { id: member.id, team: team.id, archetype, character: member.character || null };
  return enemy;
}

export function deployHunt(context, match, teams, register) {
  const { physics, level, enemies } = context;
  const { config, sites, rng, roster, rules } = match;
  function spawn(pos, options) {
    const enemy = enemies.spawn("hound", pos, options);
    if (!enemy) throw new Error("Hound pool exhausted during deployment");
    // Late in a match the pool hands out the body of somebody long dead: their seat keeps a stand-in.
    for (const entry of roster.list) if (entry.body === enemy) entry.body = { alive: false, active: false, downed: false, pos: enemy.pos.clone(), hp: 0, maxHp: 1 };
    enemy.markedUntil = 0;
    enemy.blindUntil = 0;
    enemy.daze = null;
    return enemy;
  }
  for (const team of teams) {
    const bots = team.members.filter(member => member.slot !== "player");
    // In a networked match every page must draw the same numbers whichever seat is its own: a
    // spot for each seat, and this page's human stands on theirs (`team.spot`) instead of the centre.
    const seats = match.shared ? team.members : bots;
    const spots = insertSquad(physics, team.start.pos, seats.length, rng);
    if (match.shared) team.spot = spots[team.members.findIndex(member => member.slot === "player")] || null;
    for (const member of bots) {
      const enemy = deployHunter(context, match, team, member, spots[seats.indexOf(member)], team.start.yaw);
      // `human`: the room player whose seat this is, when a real one plays it from another page.
      register(roster.add({ ...enemy.hunter, kind: "bot", name: member.name, body: enemy, human: member.human || null }));
    }
  }

  const lair = new Vector3().copy(sites.lair.pos);
  const field = [...(level.enemySpawns || []).filter(p => p.type !== "air").map(p => p.pos || p),
    ...(level.coverPoints || [])].filter(p => isSafeGroundPoint(physics, p));
  match.field = field;
  // 3v3 对抗: the two squads and nobody else (no Boss squad, no strongholds, no patrols).
  if (match.arena) return;
  function garrison(id, profile, pos, options, anchor, leash) {
    const enemy = spawn(pos, options);
    applyEnemyDifficulty(enemy, profile);
    if (options.squadId === "lair") {
      enemy.damageMultiplier *= 0.5;
      enemy.sightRange = Math.min(enemy.sightRange, 40);
      enemy.pursuitRange = Math.min(enemy.pursuitRange, 45);
    }
    if (options.squadId?.startsWith("elite-")) {
      // Everything about one Mini-Boss speaks one colour: its own lamps and its guards' (human-shells.js).
      const title = titleDef(rules.state.elites.find(site => site.id === options.squadId)?.title, config);
      enemy.lamp = title?.colour ?? null;
      if (options.squadRole === "leader") {
        const { health, shield } = config.elites.leader;
        enemy.title = title?.name || null;
        enemy.hp = enemy.maxHp = Math.round(enemy.maxHp * health);
        fitShield(enemy, Math.round((enemy.difficulty.shield || 0) * shield));
      }
      enemy.sightRange *= config.elites.watch;
      enemy.reply = config.elites.reply; // src/enemies/enemies.js `alarm`
    }
    enemy.watch = enemy.sightRange;
    enemy.weaponId = enemy.difficulty.weapon;
    enemy.setWeapon?.(enemy.weaponId);
    register(roster.add({ id, team: GARRISON, kind: GARRISON, name: enemy.title || enemy.difficulty.label, archetype: profile, body: enemy }));
    Object.assign(enemy.hunt, { anchor, leash });
    if (config.hanging) hangUp(enemy, id, physics, config.hanging);
  }

  // `apart`: the squad hangs that far (least, most) from its leader where the place allows. dice: a
  // squad that comes later brings its own, the same on every page. led: the first of them is in charge.
  function deploySquad(id, profiles, center, { apart = null, dice = rng, led = true } = {}) {
    if (!profiles.length) return;
    // Somebody may hang there already: the last Mini-Boss does not mind strays in its room.
    const others = roster.members(GARRISON).filter(({ body }) => body.alive && horizontal(body.pos, center) < 20).map(({ body }) => body.pos);
    const middle = besides(center, others, physics);
    const wide = apart ? spreadSquad(middle, profiles.length, dice, physics, { apart, others }) : [];
    const formation = wide.length ? wide : huddle(id, profiles, middle, dice);
    profiles.forEach((profile, i) => garrison(`${id}-${i}`, profile, formation[i], {
      squadId: id, squadRole: !led ? null : i ? "guard" : "leader", squadSlot: [0, -1, 1, 2][i],
    }, center, 30));
  }
  // Shoulder to shoulder, bent round whatever stands there.
  function huddle(id, profiles, center, dice) {
    const nearby = field.filter(p => p.distanceToSquared(center) < 16 ** 2 && Math.abs(p.y - center.y) < 2);
    for (let turn = 0; turn < 12; turn++) {
      const raw = center.clone().add(new Vector3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(3 + turn / 2));
      const point = physics.nav.nearestPoint?.(raw, 2) || raw;
      if (Math.abs(point.y - center.y) < 2 && (!physics.nav.canReach || physics.nav.canReach(center, point))) nearby.push(point);
    }
    const options = { size: profiles.length, minPlayerDistance: 0 };
    const exact = placeSquad([center], center, dice, physics, options);
    const formation = exact.length ? exact : placeSquad(nearby, center, dice, physics, { ...options, gatherAt: center });
    if (formation.length !== profiles.length) throw new Error(`No reachable formation around ${id}`);
    return formation;
  }
  // The squad a beacon brings down on itself (src/match/bounty-rules.js `light`): a Mini-Boss without a
  // time core and its guards, all round it, awake and falling from high up one after the other.
  function deployDrop({ id, pos }) {
    const { squad, name, colour, ring: [least, most], height, after: [soon, late] } = config.extraction.drop;
    const center = new Vector3().copy(pos), dice = createRandom(7000 + 131 * Number(id.split("-")[1])), taken = [];
    const turn = dice() * Math.PI * 2;
    squad.forEach((profile, i) => {
      let spot = null;
      for (let attempt = 0; attempt < 24 && !spot; attempt++) {
        const yaw = turn + (i / squad.length + (attempt >> 1) * (attempt % 2 ? 0.04 : -0.04)) * Math.PI * 2, far = least + (most - least) * dice();
        const raw = new Vector3(center.x + Math.cos(yaw) * far, center.y, center.z + Math.sin(yaw) * far);
        raw.y = physics.groundHeight(raw.x, raw.z, center.y + 1.5);
        const point = isSafeGroundPoint(physics, raw) ? raw : physics.nav.nearestPoint?.(raw, 2.5);
        if (!point || !isSafeGroundPoint(physics, point) || Math.abs(point.y - center.y) > 3 || taken.some(other => other.distanceTo(point) < 3)) continue;
        if (!physics.nav.canReach || physics.nav.canReach(point, center)) spot = new Vector3().copy(point);
      }
      const wait = soon + (late - soon) * dice();
      if (!spot) return; // (no room for it round here: the others come)
      taken.push(spot);
      const leader = !i;
      try {
        garrison(`${id}-${i}`, profile, spot, { squadId: id, squadRole: leader ? "leader" : "guard", squadSlot: [0, -1, 1, 2][i] }, center, 30);
      } catch (error) {
        return console.warn("[hunt] a drop squad is one short:", error.message);
      }
      const { body } = roster.get(`${id}-${i}`);
      body.lamp = colour;
      if (leader) {
        body.title = roster.get(`${id}-0`).name = name;
        body.hp = body.maxHp = Math.round(body.maxHp * config.elites.leader.health);
        fitShield(body, Math.round((body.difficulty.shield || 0) * config.elites.leader.shield));
      }
      if (!body.hang) return;
      body.hover = body.hang.from = hangHeight(physics, body.pos, height, config.hanging);
      body.poseHanging?.();
      startle(body, { pos: center }, leader ? soon : wait);
    });
  }

  // Strays (BOUNTY.strays): nobody leads them, and they carry nothing (src/raid/raid.js).
  function deployStrays({ id, squad, pos }) {
    const { squads, spread } = config.strays;
    try {
      deploySquad(id, squads[squad], new Vector3().copy(pos), { apart: spread, dice: createRandom(9000 + 131 * Number(id.split("-")[1])), led: false });
    } catch (error) {
      console.warn("[hunt] a squad of strays is short:", error.message);
    }
  }

  // A squad the rules have but the ground has not: the Mini-Bosses there from the start, the one that
  // comes later (src/match/bounty-rules.js `reinforce`), what comes down on a beacon, and the strays.
  match.muster = () => {
    for (const site of rules.state.elites) {
      if (roster.get(`${site.id}-0`)) continue;
      const dice = rules.state.late == null ? rng : createRandom(1 + rules.state.late * 7919);
      deploySquad(site.id, config.garrison.eliteSquad, new Vector3().copy(site.pos), { apart: config.garrison.eliteApart, dice });
    }
    for (const drop of rules.state.drops) {
      if (mustered.has(drop.id)) continue;
      mustered.add(drop.id);
      deployDrop(drop);
    }
    for (const squad of rules.state.strays) {
      if (squad.gone || mustered.has(squad.id)) continue; // (gone before this page came to the match)
      mustered.add(squad.id);
      deployStrays(squad);
    }
  };
  const mustered = new Set();
  deploySquad("lair", config.garrison.bossSquad, lair);
  match.muster();
  const stations = field.filter(p => p.y > -2 && zoneAt(p.x, p.z, p.y)?.code !== "UG" &&
    sites.elites.every(site => horizontal(p, site.pos) >= 25) &&
    teams.every(t => horizontal(p, t.start.pos) >= config.garrison.patrolClearOfStart));
  const used = [];
  for (let i = 0; i < config.garrison.patrols; i++) {
    let best = null, score = -Infinity;
    for (const point of stations) {
      const separation = used.reduce((d, p) => Math.min(d, p.distanceToSquared(point)), 100 ** 2);
      const value = separation * (0.5 + rng());
      if (value > score && separation >= 4) { score = value; best = point; }
    }
    if (!best) throw new Error("Too few distinct patrol stations clear of team starts");
    used.push(best);
    garrison("patrol-" + i, drawPatrol(config.garrison.patrolMix, rng), best, {}, best, 60);
  }
}
