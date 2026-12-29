import test from "node:test";
import assert from "node:assert/strict";
import { arena, startMatch, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";
import { GARRISON } from "../src/match/teams.js";
import { combatBound } from "../src/enemies/hunt-evasion.js";
import { chooseTarget, resolveDistantShot, updateVolley } from "../src/enemies/hunt-perception.js";
import { advanceTravel } from "../src/enemies/hunt-navigation.js";
import { CLOCK, hunterPlan, squadState } from "../src/enemies/hunt-plans.js";
import { currentTarget } from "../src/combat/combatants.js";
import { BOT_PACE } from "../src/enemies/hunter-bots.js";
import { Vector3 } from "../src/vendor/three-r180.js";

const team = (id, start, ...slots) => ({ id, start: { pos: v(start), yaw: 0 },
  members: slots.map((slot, i) => ({ id: slot === "player" ? slot : id + i, slot, name: id + i })) });
const sites = { lair: { pos: v(160), zone: "UG", label: "巢穴" },
  elites: [{ id: "elite-N1", zone: "N1", pos: v(-120), title: "matin", label: "据点" }],
  echoes: [{ id: "echo-1", pos: v(-300) }],
  gates: [{ id: "UG01", pos: v(100), label: "闸门" }],
  extractions: ["alpha", "hounds"].map((team, i) => ({ id: "exit-" + team, team, pos: v(100 + i * 20), label: "撤离" })) };
const hounds = team("hounds", 120, "vanguard", "sentinel", "vulture");
const teams = [team("alpha", 0, "player", "sentinel", "vanguard"), hounds];
// Both squads played by bots, the human's too.
const botTeams = [team("alpha", -200, "vanguard", "sentinel", "vulture"), hounds];
// The one time core there is here given to the bunker (tests/bounty-rules.test.mjs has how).
const unseal = (rules) => {
  Object.assign(rules.state.cores[0], { state: "given" });
  rules.state.given.push(rules.state.cores[0].id);
  Object.assign(rules.state.gate, { state: "opening", left: BOUNTY.gate.openSeconds });
};
// The Boss down twice, its core on the ground at `pos`.
function bossDies(rules, by, pos) {
  rules.bossBroken({ pos });
  rules.update(BOUNTY.boss.chargeSeconds + 0.1, {});
  rules.bossKilled({ by, pos });
}
async function game(garrison = {}, lineup = teams, selectedSites = sites) {
  const context = await arena([v(70), v(-100), v(240)]);
  // awake from the start: how they wait and wake is tests/hanging.test.mjs
  const config = { ...BOUNTY, protectSeconds: 0, hanging: null, gate: { ...BOUNTY.gate, needs: 1 }, garrison: { ...BOUNTY.garrison, bossSquad: [], eliteSquad: [], patrols: 0, ...garrison } };
  const match = startMatch(context, { teams: lineup, sites: selectedSites }, config);
  const body = id => match.roster.get(id).body;
  const move = (id, x, z = 0) => {
    const unit = body(id);
    unit.pos.set(x, 0, z);
    unit.eye.copy(unit.pos).y += 1.4;
  };
  function run(t) { for (let i = 0; i < Math.round(t * 20); i++) match.step(); }
  return { ...match, config, body, move, run };
}

test("spawn on the same component in distinct slots with the kit's gun and armour", async () => {
  const { counts, roster, bots, context } = await game({ bossSquad: BOUNTY.garrison.bossSquad, patrols: 2 });
  assert.deepEqual(counts, { hunters: 5, garrison: 6 });
  for (const t of teams) for (const m of roster.members(t.id).filter(m => m.kind === "bot")) {
    const d = m.body.pos.distanceTo(t.start.pos);
    assert.ok(d >= 2 && d <= 4);
    // Kits only issue tier 1–2 guns and at most a tactical vest (src/raid/kits.js).
    const gear = { sentinel: ["m77", 40], vanguard: ["magnum", 65], vulture: ["bully", 40] };
    assert.deepEqual([m.body.weaponId, m.body.armorDurability], t.id === "hounds" ? ["lever", 40] : gear[m.archetype]);
    assert.equal(m.body.hunter.id, m.id);
    assert.deepEqual([m.body.rangeMin, m.body.rangeMax], BOUNTY.archetypes[m.archetype].engage);
  }
  for (const p of roster.members(GARRISON).filter(m => !m.body.squadId)) {
    assert.ok(teams.every(t => t.start.pos.distanceTo(p.body.pos) >= BOUNTY.garrison.patrolClearOfStart));
    assert.ok(p.body.pos.distanceTo(sites.lair.pos) >= 25);
  }
  bots.reset();
  assert.deepEqual(roster.list.map(m => m.id), ["player"]);
  assert.deepEqual(bots.status(), []);
  assert.equal(context.enemies.list.length, 0);
});

test("target selection respects allies, sight and standing threats before wounded enemies", async () => {
  const { context, move, body, rules } = await game({ patrols: 1 });
  for (const [id, x] of [["player", 0], ["alpha1", 1], ["patrol-0", 90], ["hounds0", 92], ["hounds1", 100], ["hounds2", 104], ["alpha2", -1]]) move(id, x);
  assert.equal(chooseTarget(body("alpha1"), context), null);
  assert.equal(currentTarget(body("alpha1"), context.player), null);
  const patrol = body("patrol-0");
  assert.equal(chooseTarget(patrol, context), body("hounds0"));
  rules.lethal("hounds0");
  rules.update(2);
  assert.equal(chooseTarget(patrol, context), body("hounds1"));
  move("hounds1", 255); move("hounds2", 260);
  assert.equal(chooseTarget(patrol, context), body("hounds0"));
  context.physics.lineOfSight = () => false;
  assert.equal(chooseTarget(patrol, context), null);
});

test("real bullets, direct hits, explosions and distant exchanges cannot hurt allies", async () => {
  const { context, body, move } = await game({ patrols: 2 });
  const mate = body("alpha1"), initial = [mate.hp, mate.armorDurability];
  context.enemies.raycast = () => ({ enemy: mate, dist: 2, part: "body", point: mate.pos });
  context.combat.playerShot(v(), v(1), { damage: 999 });
  context.combat.explode(mate.pos.clone(), 6, 999);
  assert.deepEqual([mate.hp, mate.armorDurability], initial);
  assert.equal(context.combat.stats.hits, 0);
  let hurt = 0;
  context.player.damage = () => hurt++;
  context.enemies.raycast = () => null;
  context.combat.enemyShot(v(0, 1, -2), v(0, 0, 1), { shooter: mate, damage: 90 });
  assert.equal(hurt, 0);
  for (const [a, b] of [["hounds0", "hounds1"], ["patrol-0", "patrol-1"]]) {
    move(a, 18); move(b, 20);
    const enemy = body(b);
    assert.equal(enemy.damage(999, enemy.pos, null, "body", body(a)), false);
    assert.equal(resolveDistantShot(body(a), enemy, () => 0, 999), false);
    assert.equal(enemy.hp, enemy.maxHp);
  }
  // the last one standing, all the others dead and gone from the list: still not by their own hand
  const { rules, roster } = body("alpha1").hunt.match;
  context.raid = { rules, roster };
  context.enemies.list.length = 0;
  context.combat.explode(context.player.pos.clone().setY(1), 6, 999);
  assert.equal(hurt, 0);
});

test("downed rigs stop, flinch protection, revive health and once-only kill attribution", async () => {
  const { context, body, move, run, rules } = await game();
  const victim = body("hounds0"), foe = body("alpha1"), deaths = [];
  context.events.on("enemy:killed", e => deaths.push([e.victimId, e.killerId, e.cause]));
  const hit = (n, who) => victim.damage(n, victim.pos, null, "body", who);
  assert.equal(hit(999, foe), false);
  const spot = victim.pos.clone(), from = foe.pos.clone(), gap = spot.distanceTo(from);
  run(1);
  // down, it neither fights nor walks: it drags itself away from where it was shot from, at the crawl's pace
  const crawled = victim.pos.distanceTo(spot);
  assert.ok(Math.abs(crawled - BOUNTY.downed.crawlSpeed) < 0.15, `crawled ${crawled}`);
  assert.ok(victim.pos.distanceTo(from) > gap + 0.5, `away from the shooter: ${gap} -> ${victim.pos.distanceTo(from)}`);
  assert.ok(victim.crawl.left > 5 && victim.crawl.left < 6.2, "it has only so far to go");
  spot.copy(victim.pos);
  assert.equal(victim.hp, 1);
  // the head it can be shot in lies low with it (the pose itself: tests/human-motion.test.mjs)
  const headHeight = () => victim.headPos.y - victim.pos.y;
  assert.ok(headHeight() < 0.6 && victim.alive, `head at ${headHeight()}`);
  assert.equal(hit(1, foe), false);
  move("hounds1", spot.x, spot.z);
  for (let i = 0; i < 85; i++) rules.update(0.05, { hounds1: { interact: true } });
  assert.equal(victim.downed, false);
  assert.ok(headHeight() > 1.2, `back on its feet: head at ${headHeight()}`);
  assert.equal(victim.hp, BOUNTY.downed.reviveHealth);
  hit(999, null);
  hit(999, null);
  assert.deepEqual(deaths, [["hounds0", "player", "player"]]);
  const other = body("alpha1");
  other.damage(999, other.pos, null, "body", body("hounds1"));
  rules.update(BOUNTY.downed.grace + 0.1);
  assert.equal(other.damage(0.1, other.pos, null, "body", body("hounds1")), true);
  assert.deepEqual(deaths.at(-1), ["alpha1", "hounds1", "bot"]);
  body("alpha2").damage(999, spot, null, "body", body("hounds1"));
  rules.update(31);
  assert.deepEqual(deaths.at(-1), ["alpha2", null, "bleed"]);
  assert.equal(context.combat.stats.kills, 1);
});

test("a companion follows, escorts the player and holds only the revive interaction", async () => {
  const { body, move, run, rules, step, bots } = await game();
  move("alpha1", 0); move("alpha2", 300); move("player", 65);
  run(10);
  const mate = body("alpha1");
  assert.ok(mate.pos.distanceTo(body("player").pos) < 30);
  assert.equal(bots.status().find(u => u.id === "alpha1").plan, "follow");
  move("player", -120); move("alpha1", -120);
  run(1);
  // It walks past everything there is to find out about: a time core, a post, a terminal, the core.
  rules.eliteKilled({ site: "elite-N1", by: "player", pos: v(-118) });
  run(4);
  assert.equal(rules.coreOf("alpha1"), null, "the time core is the player's to pick up");
  bossDies(rules, "player", body("player").pos.clone());
  run(1);
  assert.deepEqual(rules.carrying("alpha1"), []);
  rules.update(1, {});
  rules.update(3, { player: { interact: true } });
  run(1);
  assert.equal(mate.hunt.plan, "escort");
  rules.lethal("player");
  move("alpha2", -600); // the other bot is out of reach: this one goes
  const intents = [];
  for (let i = 0; i < 200 && !rules.isUp("player"); i++) intents.push(step().alpha1);
  assert.ok(intents.filter(Boolean).length >= 80);
  assert.equal(rules.isUp("player"), true);
  assert.deepEqual(rules.carrying("alpha1"), []);
});

test("a Mini-Boss's time core wakes the nearest post first and is then given to the bunker", async () => {
  const { body, move, run, rules, log } = await game({ eliteSquad: ["elite"] }, teams, { ...sites, echoes: [{ id: "echo-1", pos: v(90) }] });
  move("hounds0", -120); move("elite-N1-0", -119);
  body("elite-N1-0").damage(9999, v(-119), null, "body", body("hounds0"));
  const fell = log.find(e => e.type === "elite:killed");
  assert.deepEqual([fell.site, fell.title], ["elite-N1", "matin"]);
  run(3);
  assert.equal(rules.coreOf("hounds0")?.id, "core-elite-N1");
  assert.equal(body("hounds0").hunt.plan, "wake");
  const before = rules.state.deadline;
  move("hounds0", 90); run(BOUNTY.echo.wakeSeconds + 1.5);
  assert.deepEqual(log.filter(e => e.type === "echo:woken").map(e => e.by), ["hounds0"], "once: the squad keeps its free chance");
  assert.equal(rules.state.deadline, before + BOUNTY.clock.addSeconds);
  assert.equal(rules.view("hounds").free, 1);
  assert.equal(body("hounds0").hunt.plan, "give");
  move("hounds0", 100); run(BOUNTY.gate.giveSeconds + 1.5);
  assert.equal(rules.view("hounds").gate.state, "opening");
  assert.equal(rules.state.deadline, before + BOUNTY.clock.addSeconds, "it was worth its time already");
});

test("with the cores in other hands a squad asks a post where, with the chance it has left, and goes there", async () => {
  const { body, move, run, rules, log } = await game({}, botTeams, { ...sites, echoes: [{ id: "echo-1", pos: v(140) }] });
  rules.eliteKilled({ site: "elite-N1", by: "alpha0", pos: v(-200) });
  Object.assign(rules.state.cores[0], { state: "carried", carrier: "alpha0", team: "alpha", woke: new Set(["alpha"]) });
  move("alpha0", -260); move("alpha1", -262); move("alpha2", -264);
  run(1);
  assert.equal(body("hounds0").hunt.plan, "wake");
  move("hounds0", 140); run(BOUNTY.echo.wakeSeconds + 1);
  const { target } = log.find(e => e.type === "echo:woken" && e.team === "hounds");
  assert.deepEqual([target.kind, target.id], ["core", "core-elite-N1"]);
  assert.equal(rules.view("hounds").free, 0);
  assert.equal(body("hounds0").hunt.plan, "chase");
  assert.ok(body("hounds0").hunt.destination.x < -200);
});

test("the Boss falls once, comes up again far off and faster, and only then dies; nobody can hurt it in between", async () => {
  const g = await game({ bossSquad: ["boss"] }, teams, { ...sites, lair: { ...sites.lair, spots: [v(160), v(175), v(190), v(205)] } });
  const { body, move, run, rules, log } = g, boss = body("lair-0"), foe = body("hounds0");
  move("hounds0", 158); move("hounds1", 400); move("hounds2", 404);
  const hit = () => boss.damage(99999, boss.pos, null, "body", foe);
  const speed = boss.speed;
  assert.equal(hit(), false);
  assert.equal(boss.alive, true);
  assert.equal(rules.state.bounties[0].state, "locked");
  const at = boss.pos.clone();
  hit(); run(1); hit();
  assert.ok(boss.alive && boss.pos.distanceTo(at) < 0.1, "it stands there and takes it");
  run(BOUNTY.boss.chargeSeconds);
  assert.ok(boss.pos.distanceTo(at) >= BOUNTY.boss.shiftMin - 0.1);
  assert.equal(rules.state.blackout, true);
  assert.equal(boss.hp, Math.round(boss.maxHp * BOUNTY.boss.health));
  if (speed) assert.ok(boss.speed > speed);
  assert.equal(hit(), true);
  assert.equal(rules.state.bounties[0].state, "ground");
  assert.equal(log.filter(e => e.type === "boss:killed").length, 1);
});

test("a flashed hunter and guard cannot fire until recovered", async () => {
  const { body, move, run, context } = await game({ patrols: 1 });
  move("hounds0", 0); move("patrol-0", 10); move("hounds1", 100); move("hounds2", 105);
  const hunter = body("hounds0"), guard = body("patrol-0");
  hunter.blindUntil = guard.blindUntil = 5;
  let fired = 0;
  context.events.on("enemy:fire", e => { if (e.enemy === hunter || e.enemy === guard) fired++; });
  run(4); assert.equal(fired, 0);
  run(15); assert.ok(fired > 0);
});

test("who stands in the dark is noticed late, unless a torch or a shot gives them away; bots light theirs", async () => {
  const { context, body, move, run, rules } = await game({ patrols: 1 });
  for (const id of ["alpha2", "hounds1", "hounds2"]) move(id, -400);
  context.level.gloomAt = x => (x > 20 ? 1 : 0); // the research station's part, played by everything east of x 20
  const bot = body("alpha1"), guard = body("patrol-0"), foe = body("hounds0"), far = 30;
  for (const unit of [bot, guard]) Object.assign(unit, { sightRange: 40, hearRadius: 5, yaw: Math.PI / 2 });
  const sees = (from, to, y = 0, who = bot) => {
    move("alpha1", -350); move("patrol-0", 400); move("player", -300);
    move(who === bot ? "alpha1" : "patrol-0", from); move("hounds0", to);
    who.pos.y = foe.pos.y = y;
    return chooseTarget(who, context) === foe;
  };
  foe.torch = false;
  assert.equal(sees(0, 15), true, "in the light as ever");
  assert.equal(sees(0, far), false, "in the dark not from here");
  assert.equal(sees(0, far, 0, guard), true, "the garrison does not mind the dark");
  assert.equal(sees(far - 40 * BOUNTY.blackout.sight + 1, far), true, "but from closer up");
  foe.torch = true;
  assert.equal(sees(0, far), true, "a torch is seen from afar");
  foe.torch = false;
  foe.hunt.firedAt = rules.state.time;
  assert.equal(sees(0, far), true, "so is a muzzle");
  foe.hunt.firedAt = -9;
  bot.yaw = -Math.PI / 2;
  assert.equal(sees(45, 15), true, "out of the dark into the light one sees as well as ever");
  bot.yaw = Math.PI / 2;
  // down in the bunker it takes the power cut
  assert.equal(sees(0, far, -17), true);
  rules.state.blackout = true;
  assert.equal(sees(0, far, -17), false);
  assert.equal(sees(0, far, -17, guard), true);
  rules.state.blackout = false;

  move("alpha1", -350); move("patrol-0", 400); move("hounds0", far); run(1);
  assert.equal(foe.torch, true, "a squad bot switches its torch on in there");
  move("hounds0", -50); run(1);
  assert.equal(foe.torch, false, "and off again outside");
});

test("a companion prioritizes threats to the player and enemies along their recent shot", async () => {
  const { context, body, move } = await game();
  move("alpha1", 0); move("player", 2);
  move("alpha2", -60); move("hounds2", 90);
  move("hounds0", 12); move("hounds1", 0, 14);
  const mate = body("alpha1");
  assert.equal(chooseTarget(mate, context), body("hounds0"));
  body("hounds1").hunt.target = body("player");
  assert.equal(chooseTarget(mate, context), body("hounds1"));
  body("hounds1").hunt.target = null;
  context.events.emit("weapon:fire", { origin: body("player").eye.clone(), dir: v(0, 0, 1) });
  assert.equal(chooseTarget(mate, context), body("hounds1"));
});

test("camera-side hunters use the real muzzle, tracer and hit geometry against rivals", async () => {
  const { context, body, move, run } = await game();
  move("alpha1", 1, -4); move("hounds0", 1, 10); move("hounds1", 130); move("hounds2", 133); move("alpha2", -120);
  let tracers = 0, wounds = 0;
  const patterns = new Map();
  context.fx.tracer = () => tracers++;
  context.events.on("enemy:fire", ({ enemy }) => {
    if (!enemy.hunt.distant) patterns.set(enemy.weaponId, tracers);
    tracers = 0;
  });
  context.events.on("enemy:hit", e => { if (e.enemy === body("hounds0")) wounds++; });
  run(20);
  assert.equal(body("alpha1").hunt.distant, false);
  assert.equal(patterns.get("m77"), 1); // the sentinel mate fires single tracers
  assert.equal(patterns.get("lever") ?? patterns.get("revolver"), 1); // single Hound shot
  assert.ok(wounds > 0);
});

test("a patroller shoots a visible bot and its squad can flank a bot observer's contact", async () => {
  const { context, body, move, run } = await game({ patrols: 1, eliteSquad: ["elite", "guard", "guard"] });
  move("hounds0", 149); move("hounds1", 210); move("hounds2", 214); move("patrol-0", 146);
  move("elite-N1-0", 160); move("elite-N1-1", 162); move("elite-N1-2", 158);
  let patrolShots = 0, flanks = 0;
  context.events.on("enemy:fire", ({ enemy }) => {
    if (enemy === body("patrol-0") && enemy.hunt.target?.hunter?.team === "hounds") patrolShots++;
  });
  for (let i = 0; i < 32; i++) {
    run(0.25);
    if (context.enemies.list.some(e => e.squadTarget?.hunter?.team === "hounds" && e.squadOrder === "flank")) flanks++;
  }
  assert.ok(patrolShots > 0);
  assert.ok(flanks > 0);
});

test("the companion follows the route through a gap and faces the player from overwatch", async () => {
  const { context, body, move, run } = await game({}, [teams[0]]);
  move("player", 65); move("alpha1", 0); move("alpha2", 62, 4);
  context.physics.nav.findPath = (from, goal) => {
    if (from.x <= 8 && goal.x >= 12) return [v(8, 0, 10), v(12, 0, 10), goal.clone()];
    return [goal.clone()];
  };
  let crossed = false;
  for (let i = 0; i < 400; i++) {
    run(0.05);
    const pos = body("alpha1").pos;
    if (pos.x > 8 && pos.x < 12) {
      assert.ok(pos.z >= 9.9);
      crossed = true;
    }
  }
  const mate = body("alpha1"), lead = body("player").pos;
  assert.ok(crossed);
  assert.ok(mate.pos.distanceTo(lead) >= 14 && mate.pos.distanceTo(lead) <= 26);
  const bearing = Math.atan2(lead.x - mate.pos.x, lead.z - mate.pos.z);
  assert.ok(Math.cos(mate.yaw - bearing) > 0.98);
});

test("acquiring another target preserves the remaining offscreen volley cooldown", async () => {
  const { context, body, move, run } = await game({}, botTeams);
  move("hounds0", 0); move("alpha0", 6); move("hounds1", 150); move("hounds2", 154); move("alpha1", 165); move("alpha2", 230);
  const shooter = body("hounds0");
  shooter.hunt.shotAt = 10;
  let shots = 0;
  context.events.on("enemy:fire", e => { if (e.enemy === shooter) shots++; });
  run(1);
  assert.equal(shooter.hunt.target, body("alpha0"));
  move("alpha0", 120); move("alpha1", 5);
  run(1);
  assert.equal(shooter.hunt.target, body("alpha1"));
  assert.equal(shots, 0);
  assert.ok(shooter.hunt.shotAt >= 10);
});

test("sealed gates prevent hunters choosing an underground destination", async () => {
  const { body, run } = await game();
  run(3);
  for (const id of ["hounds0", "hounds1", "hounds2", "alpha1", "alpha2"]) {
    const goal = body(id).hunt.destination;
    assert.ok(!goal || goal.y >= BOUNTY.gate.belowY);
  }
});

test("with nothing left to hunt on the surface both squads make for a gate, and a carrier for its own exit", async () => {
  const { rules, move, body, run } = await game({}, botTeams);
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(-120) });
  unseal(rules);
  bossDies(rules, "hounds0", v(100));
  move("hounds0", 100);
  rules.update(1.6, { hounds0: { interact: true } });
  assert.equal(rules.carrying("hounds0").length, 1);
  run(1);
  assert.equal(body("hounds0").hunt.plan, "extract");
  assert.equal(body("hounds0").hunt.destination.x, 120);
});

// Two ways up out of a pretend bunker: A on the side of the hounds' way out (x 120), B away from it.
const shafts = [{ id: "A", inside: v(30, -3.6), door: v(30, 0, 6) }, { id: "B", inside: v(-30, -3.6), door: v(-30, 0, 6) }];
async function opened() {
  const g = await game({}, botTeams, { ...sites, shafts });
  const { rules, move } = g;
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(-120) });
  unseal(rules);
  for (let i = 0; i < 22; i++) rules.update(1, {});
  assert.equal(rules.view("hounds").gate.state, "open");
  return g;
}
const think = (unit, team) => hunterPlan(unit, team, squadState(team, unit.hunt.match));

test("a carrier in the bunker comes up by the way it reckons safest, then runs for its way out on the surface", async () => {
  const { rules, move, body } = await opened();
  bossDies(rules, "hounds0", v(0));
  move("hounds0", 0); rules.update(1.6, { hounds0: { interact: true } });
  assert.equal(rules.carrying("hounds0").length, 1);
  const carrier = body("hounds0"), team = { id: "hounds", opening: "elite", report: null };
  carrier.pos.y = -10;
  let plan = think(carrier, team);
  assert.equal(plan.plan, "extract");
  assert.ok(plan.destination.distanceTo(shafts[0].inside) < 0.01, "the way up on the side of home");
  team.seen = new Map([["alpha0", { pos: v(30, 0, 9), time: rules.state.time }]]);
  team.exit.until = 0;
  plan = think(carrier, team);
  assert.ok(plan.destination.distanceTo(shafts[1].inside) < 0.01, "not the one a rival was just seen at");
  carrier.pos.set(-30, 0.4, 8);
  plan = think(carrier, team);
  assert.equal(plan.destination.x, 120, "up on the surface it runs for home");
  move("hounds1", -60, 30);
  const escort = think(body("hounds1"), team);
  assert.ok(escort.destination.distanceTo(carrier.pos) < 14, "a squadmate runs with the carrier, not ahead to the way out");
});

test("nothing gives a carrier away: a squad goes by where it last saw them, and with nothing to go on watches the doors", async () => {
  const { rules, body, move } = await opened();
  bossDies(rules, "hounds0", v(0));
  const now = rules.state.time, team = { id: "alpha", opening: "elite", report: { pos: v(-25, -12), time: now } };
  const hunter = body("alpha0");
  move("alpha0", 10, 40);
  let plan = think(hunter, team);
  assert.equal(plan.plan, "intercept");
  assert.ok(plan.destination.distanceTo(shafts[1].door) < 16, `holds near door B: ${plan.destination.toArray()}`);
  hunter.pos.y = -12;
  plan = think(hunter, team);
  assert.ok(plan.destination.distanceTo(team.report.pos) < 0.01, "already down there, it goes for the fix itself");
  hunter.pos.y = 0;
  team.report = { pos: v(-30, 0, 20), time: now };
  plan = think(hunter, team);
  assert.ok(plan.destination.distanceTo(team.report.pos) < 0.01, "the carrier is out: chase it");
  team.report = null;
  plan = think(hunter, team);
  assert.ok(shafts.some(shaft => plan.destination.distanceTo(shaft.door) < 16), "no fix: a door");
});

test("only a rival seen carrying it is a fix on the core", async () => {
  const { rules, body, move, run, match } = await opened();
  bossDies(rules, "hounds0", v(0));
  move("hounds0", 0); rules.update(1.6, { hounds0: { interact: true } });
  assert.equal(rules.carrying("hounds0").length, 1);
  move("hounds0", 200); move("hounds1", 600); move("hounds2", 604);
  for (const id of ["alpha0", "alpha1", "alpha2"]) move(id, -400);
  run(1);
  const team = body("alpha0").hunt.team ?? null;
  for (const [i, id] of ["alpha0", "alpha1", "alpha2"].entries()) assert.notEqual(body(id).hunt.target, body("hounds0"), `${id} ${i}`);
  assert.ok(!team?.report, "out of sight, out of mind");
});

test("sealed gates let a route down to the -1 landing through and stop one past the gate", async () => {
  const { body } = await game();
  const hunter = body("hounds0"), before = hunter.pos.clone();
  const landing = v(before.x + 6, -3.6, before.z);
  hunter.hunt.destination = landing.clone();
  hunter.nextPath = 0;
  advanceTravel(hunter, { findPath: () => [v(before.x + 3, -1.8, before.z), landing.clone()] }, { take: () => true }, 1, 1, 3);
  assert.ok(hunter.pos.distanceTo(before) > 2, "walks down the first flight to the gate");
  const at = hunter.pos.clone();
  hunter.hunt.destination = v(at.x + 20, 0, at.z);
  hunter.nextPath = 0;
  advanceTravel(hunter, { findPath: () => [v(at.x + 4, -5.5, at.z), hunter.hunt.destination] }, { take: () => true }, 2, 1, 3);
  assert.deepEqual(hunter.pos, at, "but not past it");
});

test("a hurt squad pulls back from the next stronghold, heals and patches its vest before going in", async () => {
  const { body, move, run } = await game();
  move("hounds0", -95); move("hounds1", -90, 6); move("hounds2", -88, -6); move("player", 300); move("alpha1", 310); move("alpha2", 306);
  const point = body("hounds0");
  point.hp = point.maxHp * 0.5;
  point.armorDurability = 0;
  assert.ok(point.medical.length > 0 && point.repairs > 0, "the kit gives the bot something to mend with");
  run(1);
  assert.equal(point.hunt.plan, "regroup");
  assert.ok(Math.abs(point.hunt.destination.x + 120) > Math.abs(point.pos.x + 120), "it backs away from the stronghold");
  run(25);
  assert.ok(point.hp > point.maxHp * 0.6, `healed to ${point.hp}`);
  assert.ok(point.armorDurability > 0, "patched its vest");
  run(5);
  assert.equal(point.hunt.plan, "elite", "and then goes in");
});

test("a bot losing to an elite squad falls back instead of trading to the death", async () => {
  const { body, move, run } = await game({ eliteSquad: ["elite"] });
  move("hounds0", -104); move("hounds1", -96, 8); move("hounds2", -94, -8);
  const point = body("hounds0"), elite = body("elite-N1-0");
  point.hp = point.maxHp * 0.3;
  const from = point.pos.distanceTo(elite.pos);
  run(1.5);
  assert.equal(point.hunt.plan, "retreat");
  assert.ok(point.hunt.destination.distanceTo(elite.pos) > from + 5, "it falls back from the elite");
  assert.ok(point.pos.distanceTo(elite.pos) > from + 2, "and is already moving away");
});

test("bots carry their kit's grenades and put a frag into a bunched elite squad", async () => {
  const { body, move, run, context } = await game({ eliteSquad: ["elite", "guard", "guard"] });
  const thrown = [];
  context.events.on("throwable:thrown", e => thrown.push(e));
  assert.deepEqual(body("hounds0").grenades, { flashbang: 0, frag: 0 });
  assert.deepEqual(body("hounds1").grenades, { flashbang: 0, frag: 1 });
  assert.deepEqual(body("hounds2").grenades, { flashbang: 2, frag: 1 });
  const elite = body("elite-N1-0");
  move("hounds1", elite.pos.x + 16, elite.pos.z); move("hounds0", 300); move("hounds2", 304);
  run(6);
  assert.ok(thrown.some(e => e.kind === "frag" && e.by === "hounds1"), JSON.stringify(thrown));
  assert.equal(body("hounds1").grenades.frag, 0);
});

test("a bot's grenade is heard before it flies: the ring first; blinded in between, it keeps the grenade", async () => {
  const setup = async () => {
    const one = await game({ eliteSquad: ["elite", "guard", "guard"] });
    const log = [];
    for (const type of ["throwable:pin", "throwable:thrown"])
      one.context.events.on(type, e => e.by === "hounds1" && log.push({ type: type.slice(10), at: one.rules.state.time, pos: e.pos }));
    const elite = one.body("elite-N1-0");
    one.move("hounds1", elite.pos.x + 16, elite.pos.z); one.move("hounds0", 300); one.move("hounds2", 304);
    return { ...one, log };
  };
  const a = await setup();
  a.run(6);
  assert.deepEqual(a.log.map(e => e.type), ["pin", "thrown"]);
  const { motion } = BOUNTY.throwables, gap = a.log[1].at - a.log[0].at;
  assert.ok(Math.abs(gap - motion.windup.frag * (1 - motion.pin)) <= 0.11, `${gap} s between them`);
  assert.ok(a.log[0].pos.distanceTo(a.body("hounds1").pos) < 12, "from where it stands");

  const b = await setup(), thrower = b.body("hounds1");
  for (let i = 0; i < 120 && !b.log.length; i++) b.run(0.05);
  assert.deepEqual(b.log.map(e => e.type), ["pin"]);
  thrower.blindUntil = b.rules.state.time + 1.2;
  b.run(1.2);
  assert.equal(b.log.length, 1, "nothing thrown blind");
  assert.equal(thrower.grenades.frag, 1);
});

test("a bot whose nearest nav node lies across a wall steps back to the node it last passed", async () => {
  const { body } = await game();
  const hunter = body("hounds0"), before = hunter.pos.clone();
  const node = v(before.x + 3, 0, before.z), stop = v(before.x + 6, 0, before.z);
  hunter.hunt.destination = stop.clone();
  hunter.nextPath = 0;
  advanceTravel(hunter, { findPath: () => [node.clone(), stop.clone()] }, { take: () => true }, 1, 2, 3);
  assert.ok(hunter.pos.distanceTo(stop) < 0.01, "walked through the node to its stop by the wall");
  // From here the graph starts on the far side of the wall: only the node it walked through joins up.
  const goal = v(before.x + 3, 0, before.z + 20);
  const nav = { findPath: (from, to) => from.distanceTo(node) < 0.01 ? [to.clone()] : null };
  hunter.hunt.destination = goal.clone();
  hunter.nextPath = 0;
  advanceTravel(hunter, nav, { take: () => true }, 2, 0.5, 3);
  assert.ok(hunter.path, "a route from the node it passed");
  assert.ok(hunter.pos.distanceTo(node) < 1.6, "and it heads back there");
  for (let t = 3; t < 15; t++) advanceTravel(hunter, nav, { take: () => true }, t, 1, 3);
  assert.ok(hunter.pos.distanceTo(goal) < 0.6, `then on to the goal (arrived within .5 m), at ${hunter.pos.toArray()}`);
});

test("sealed gates reject routes that cut through the underground", async () => {
  const { body } = await game();
  const hunter = body("hounds0"), before = hunter.pos.clone();
  hunter.hunt.destination = before.clone().add(v(20));
  hunter.nextPath = 0;
  const nav = { findPath: () => [v(before.x, -8, before.z), hunter.hunt.destination] };
  advanceTravel(hunter, nav, { take: () => true }, 1, 1, 3);
  assert.deepEqual(hunter.pos, before);
  assert.equal(hunter.path, null);
});

// ---- three to a squad

const gap = (a, b) => a.pos.distanceTo(b.pos);

test("two companions keep their own places around the player and never stand on each other", async () => {
  // both of one type: the same band, the same spot if nothing kept them apart
  const { body, move, run } = await game({}, [team("alpha", 0, "player", "vanguard", "vanguard")]);
  const [one, two] = [body("alpha1"), body("alpha2")];
  move("alpha1", -20); move("alpha2", -20);
  for (const [x, z] of [[0, 0], [40, 0], [40, 35], [-30, 10]]) {
    move("player", x, z);
    run(16);
    for (const mate of [one, two]) {
      const d = gap(mate, body("player"));
      assert.ok(d >= 3.4 && d <= 11, `follows at ${d.toFixed(1)} m`);
    }
    assert.ok(gap(one, two) >= 2, `stacked at ${gap(one, two).toFixed(2)} m around ${x},${z}`);
    const slots = [one, two].map(mate => mate.hunt.destination || mate.pos);
    assert.ok(slots[0].distanceTo(slots[1]) >= 2, "and are not sent to one spot");
  }
});

test("squadmates sharing a route walk in file, not inside one another", async () => {
  const { body, move, run } = await game({}, [team("alpha", 0, "player", "vanguard", "vanguard")]);
  move("player", 200); move("alpha1", 0); move("alpha2", 0.3);
  run(8);
  assert.ok(gap(body("alpha1"), body("alpha2")) >= 1.4, `${gap(body("alpha1"), body("alpha2")).toFixed(2)} m apart on the move`);
  assert.ok(body("alpha1").pos.x > 20 && body("alpha2").pos.x > 20, "and both keep coming");
});

test("a bot squad sends one to a downed squadmate and the other covers", async () => {
  const { body, move, step, rules } = await game({}, [hounds, botTeams[0]]);
  for (const [i, id] of ["alpha0", "alpha1", "alpha2"].entries()) move(id, -400 - i * 4);
  move("hounds0", 0); move("hounds1", 14); move("hounds2", -9, 4);
  assert.equal(rules.lethal("hounds1"), "downed");
  const helped = new Set();
  let covered = 0;
  for (let i = 0; i < 400 && !rules.isUp("hounds1"); i++) {
    const intents = step();
    const busy = Object.keys(intents).filter(id => intents[id].interact);
    assert.ok(busy.length <= 1, "only one works on the body");
    busy.forEach(id => helped.add(id));
    const plans = ["hounds0", "hounds2"].map(id => body(id).hunt.plan);
    if (plans.includes("revive") && plans.includes("cover")) covered++;
  }
  assert.equal(rules.isUp("hounds1"), true);
  assert.equal(helped.size, 1, "the job does not change hands");
  assert.ok(covered > 60, `one goes while the other covers (${covered} steps)`);
});

test("the one carrying the bounty is asked last to go back for a downed squadmate", async () => {
  const { body, move, rules, run } = await game({}, botTeams);
  for (const [i, id] of ["alpha0", "alpha1", "alpha2"].entries()) move(id, -400 - i * 4);
  move("hounds0", 0); move("hounds1", 3); move("hounds2", 20);
  bossDies(rules, "hounds0", v(0));
  rules.update(1.6, { hounds0: { interact: true } });
  assert.equal(rules.carrying("hounds0").length, 1);
  rules.lethal("hounds1");
  run(1);
  assert.equal(body("hounds2").hunt.plan, "revive", "further off, but its hands are free");
  assert.equal(body("hounds0").hunt.plan, "cover");
});

test("when the player goes down one companion revives and the other covers; a downed companion is fetched by the other", async () => {
  const { body, move, step, rules } = await game();
  move("hounds0", 500); move("hounds1", 504); move("hounds2", 508);
  move("player", 0); move("alpha1", 16); move("alpha2", -6);
  rules.lethal("player");
  const plans = new Set();
  for (let i = 0; i < 400 && !rules.isUp("player"); i++) {
    const intents = step();
    assert.ok(Object.values(intents).filter(intent => intent.interact).length <= 1);
    plans.add(`${body("alpha1").hunt.plan}+${body("alpha2").hunt.plan}`);
  }
  assert.equal(rules.isUp("player"), true);
  assert.ok(plans.has("cover+revive"), [...plans].join(" "));
  rules.lethal("alpha1");
  for (let i = 0; i < 400 && !rules.isUp("alpha1"); i++) step();
  assert.equal(rules.isUp("alpha1"), true, "without the player lifting a finger");
});

test("in a fight beside the body one still goes when nobody is shooting at it, and stays out when somebody is", async () => {
  const { body, move, rules } = await game({}, botTeams);
  move("hounds0", 0); move("hounds1", 5); move("hounds2", 0, 6); move("alpha0", 18);
  rules.lethal("hounds1");
  const squad = { id: "hounds", opening: "elite", report: null }, match = body("hounds0").hunt.match;
  body("hounds0").hunt.target = body("alpha0");
  body("alpha0").hunt.target = body("hounds0");
  assert.equal(squadState(squad, match).reviver.id, "hounds0", "the nearest, but it is the one under fire");
  assert.equal(squadState(squad, match).rescue, false);
  body("alpha0").hunt.target = body("hounds2");
  assert.equal(squadState(squad, match).rescue, true);
  body("hounds0").hunt.target = null;
  body("alpha0").pos.x = 90;
  body("hounds1").pos.x = 900;
  assert.equal(squadState(squad, match).rescue, false, "nobody runs for someone they cannot reach in time");
  rules.lethal("hounds2");
  const state = squadState(squad, match);
  assert.deepEqual([state.rescue, state.down.id, state.reviver.id], [true, "hounds2", "hounds0"], "but the other one down is in reach");
});

test("the vanguard leads a bot squad whatever the seat order, the scout keeps to its side", async () => {
  const { body, match, run } = await (async () => {
    const g = await game({}, [team("hounds", 0, "vulture", "sentinel", "vanguard"), team("alpha", -900, "vanguard", "sentinel", "vulture")]);
    return { ...g, match: g.roster.get("hounds0").body.hunt.match };
  })();
  assert.equal(squadState({ id: "hounds", opening: "elite" }, match).runner.id, "hounds2");
  run(20);
  const [scout, , point] = ["hounds0", "hounds1", "hounds2"].map(body);
  assert.ok(gap(scout, point) >= 2 && gap(scout, point) <= 14, `${gap(scout, point).toFixed(1)} m`);
});

test("on the way to a stronghold the scout wakes an echo post it passes once the clock runs down, then catches up", async () => {
  const post = v(56, 0, 9);
  const { body, run, rules } = await game({}, [team("hounds", 60, "vanguard", "sentinel", "vulture"), team("alpha", -900, "vanguard", "sentinel", "vulture")],
    { ...sites, echoes: [{ id: "echo-1", pos: post }] });
  const scout = body("hounds2"), plans = new Set();
  rules.state.deadline = rules.state.time + CLOCK.low - 1;
  for (let i = 0; i < 60; i++) {
    run(0.25);
    plans.add(scout.hunt.plan);
    assert.equal(body("hounds0").hunt.plan, "elite", "the squad does not wait for it");
  }
  assert.ok(plans.has("echo"));
  assert.equal(rules.view("hounds").free, 0);
  assert.equal(scout.hunt.plan, "elite", "and it is back with them");
  assert.ok(gap(scout, body("hounds0")) < 16);
});

test("with the last human of a squad gone its bots take the hunt over", async () => {
  const { body, move, run, rules } = await game();
  move("player", 0); move("alpha1", 4); move("alpha2", -4); move("hounds0", 800); move("hounds1", 804); move("hounds2", 808);
  run(1);
  assert.equal(body("alpha1").hunt.plan, "follow");
  rules.forfeit("player");
  run(1);
  assert.equal(body("alpha1").hunt.plan, "elite");
});

test("the scout leaves the Boss squad alone until a squadmate is in that fight", async () => {
  const { context, body, move } = await game({ bossSquad: ["boss"] }, botTeams);
  move("lair-0", 0); move("hounds2", 12); move("hounds0", 14, 3); move("hounds1", 300);
  assert.equal(chooseTarget(body("hounds2"), context), null);
  body("hounds0").hunt.target = body("lair-0");
  assert.equal(chooseTarget(body("hounds2"), context), body("lair-0"));
});

test("under fire a companion strafes across the lane, even on path cooldown, and avoids the blocked side", async () => {
  const { body, move, context, run } = await game({ eliteSquad: ["elite"] }, [teams[0]]);
  move("player", -9, -12); move("alpha1", 200); move("alpha2", 0); move("elite-N1-0", 14);
  const point = body("alpha2"), foe = body("elite-N1-0");
  point.yaw = Math.PI / 2;
  foe.hunt.anchor = foe.pos.clone();
  foe.yaw = -Math.PI / 2;
  context.physics.nav.clearLine = (_, goal) => goal.z > 0;
  point.nextPath = 99;
  run(0.8);
  assert.equal(point.hunt.target, foe);
  assert.ok(point.pos.z > 1, "moved sideways out of the first burst");
  assert.ok(Math.sin(point.yaw) > 0.9, "still facing its attacker");
  assert.equal(point.grenades.flashbang, 2, "avoids blinding itself at close range");
});

test("combat steps prefer a firing lane when healthy and shelter when reloading", async () => {
  const { body, move, context } = await game({ patrols: 1 });
  move("alpha2", 0); move("alpha1", 80); move("player", -20); move("patrol-0", 10);
  const point = body("alpha2"), foe = body("patrol-0");
  const step = () => combatBound(point, foe, [6, 14]);
  context.physics.lineOfSight = from => from.z < 0;
  const first = step();
  assert.ok(first.pos.z < 0);
  assert.equal(step(), first, "stays committed across successive sight samples");
  point.hunt.bound = null;
  point.reloadLeft = 1.3;
  assert.ok(step().pos.z > 0);
  point.hunt.bound = null;
  context.physics.nav.clearLine = () => false;
  assert.equal(step(), null, "no straight step through a wall");
});

test("distant rounds strike a raised frontal shield and still bypass it from behind", async () => {
  const { body, move } = await game({ bossSquad: ["boss"] }, botTeams);
  move("hounds1", 0, 12); move("lair-0", 0);
  const shooter = body("hounds1"), boss = body("lair-0");
  boss.yaw = 0;
  boss.shield.up = true;
  const shot = () => resolveDistantShot(shooter, boss, () => 0, 14);
  assert.ok(shot());
  assert.equal(boss.hp, boss.maxHp);
  const charge = boss.shield.hp;
  assert.ok(charge < boss.shield.max);
  move("hounds1", 0, -12);
  assert.ok(shot());
  assert.equal(boss.shield.hp, charge);
  assert.ok(boss.hp < boss.maxHp);
});

test("a detailed burst spends one cartridge per shot, a short magazine stops mid-burst", async () => {
  const { body, move, context } = await game({ eliteSquad: ["elite"] });
  move("alpha1", 0); move("elite-N1-0", 12);
  const shooter = body("alpha1"), hunt = shooter.hunt;
  Object.assign(hunt, { distant: false, target: body("elite-N1-0"), winding: true });
  shooter.fireAt = () => true;
  updateVolley(shooter, context, 0);
  assert.equal(hunt.magRounds, 1);
  assert.ok(hunt.rounds > 0);
  hunt.magRounds = shooter.issuedWeapon.magSize - 1;
  updateVolley(shooter, context, hunt.shotAt);
  assert.equal(hunt.magRounds, 0);
  assert.equal(hunt.rounds, 0);
  assert.ok(shooter.reloadLeft > 0);
});

test("Boss aim trails a strafing bot, resets on lost contact and excludes human targets", async () => {
  const { body, move, context, run } = await game({ bossSquad: ["boss"] }, [teams[0]]);
  move("player", 128, -10); move("alpha1", 146); move("alpha2", 400); move("lair-0", 160);
  const boss = body("lair-0"), bot = body("alpha1"), hunt = boss.hunt;
  boss.yaw = -Math.PI / 2;
  run(0.5);
  assert.equal(hunt.tracked, bot);
  const z = hunt.tracking.z;
  move("alpha1", 146, z + 1);
  context.enemies.update(0.05);
  assert.ok(hunt.tracking.z > z && hunt.tracking.z < z + 1);
  boss.dropTarget();
  assert.equal(hunt.tracked, null);
  hunt.target = body("player");
  boss.los = true;
  context.enemies.update(0.05);
  assert.equal(hunt.tracked, null);
});

test("automatic gunners extend detailed bursts only against the Boss, respecting magazine size", async () => {
  const { body, move, context } = await game({ bossSquad: ["boss"], eliteSquad: ["elite"] }, botTeams);
  move("lair-0", 12); move("elite-N1-0", 12);
  for (const [id, eliteRounds, bossRounds] of [["alpha1", 7, 11], ["alpha2", 10, 16]]) {
    move(id, 0);
    const shooter = body(id), hunt = shooter.hunt;
    shooter.fireAt = () => true;
    for (const [target, count] of [["elite-N1-0", eliteRounds], ["lair-0", bossRounds]]) {
      Object.assign(hunt, { distant: false, target: body(target), winding: true, rounds: 0, shotAt: 0 });
      updateVolley(shooter, context, 0);
      assert.equal(hunt.rounds, count - 1);
      if (target === "lair-0") assert.ok(hunt.shotAt >= 60 / shooter.issuedWeapon.rpm);
      else assert.equal(hunt.shotAt, 0.09);
    }
    hunt.magRounds = shooter.issuedWeapon.magSize - 1;
    updateVolley(shooter, context, hunt.shotAt);
    assert.equal(hunt.rounds, 0);
    assert.ok(shooter.reloadLeft > 0);
  }
});

test("the Boss still throws at humans only and follows a frag with a delayed flash", async () => {
  const { body, move, run, context, rules } = await game({ bossSquad: ["boss"] }, [teams[0]]);
  move("player", 145);
  move("alpha1", 400); move("alpha2", 405);
  const boss = body("lair-0");
  boss.pos.set(160, 0, 0);
  boss.yaw = -Math.PI / 2;
  const throws = [];
  context.events.on("throwable:thrown", e => {
    if (e.by === "lair-0") throws.push({ kind: e.kind, time: rules.state.time });
  });
  run(9);
  assert.deepEqual(throws.map(e => e.kind), ["frag", "flashbang"]);
  assert.ok(throws[0].time >= BOUNTY.garrison.bossThrows.first);
  assert.ok(throws[1].time - throws[0].time >= BOUNTY.garrison.bossThrows.gap);

  const botsOnly = await game({ bossSquad: ["boss"] }, botTeams);
  botsOnly.move("hounds0", 146);
  botsOnly.move("hounds1", 400); botsOnly.move("hounds2", 405);
  botsOnly.context.events.on("throwable:thrown", e => {
    if (e.by === "lair-0") throws.push(e);
  });
  botsOnly.run(9);
  assert.equal(throws.length, 2);
});

// (a body is never handed to assert.equal here: a failure would print the whole match)
// ---- how quickly a squad bot notices and answers (src/enemies/hunter-bots.js BOT_PACE) ----

test("a target lost for a moment and found again keeps the gun up; a new one costs the time to bring it round", async () => {
  const { context, body, move, run, rules } = await game({}, botTeams);
  move("hounds0", 0); move("alpha0", 12); move("hounds1", 150); move("hounds2", 154); move("alpha1", 165); move("alpha2", 230);
  const shooter = body("hounds0"), mark = body("alpha0");
  run(0.5);
  assert.ok(shooter.hunt.target === mark, "seen within half a second, from standing with nobody in sight");
  const sight = context.physics.lineOfSight;
  context.physics.lineOfSight = () => false; // a pillar between them
  run(0.5);
  assert.ok(shooter.hunt.target === null);
  const due = shooter.hunt.lost.shotAt;
  context.physics.lineOfSight = sight;
  run(0.5);
  assert.ok(shooter.hunt.target === mark);
  assert.ok(shooter.hunt.shotAt <= Math.max(due, rules.state.time) + 3, "no new wait was put on top of the cadence it had");
  // gone for longer than the grace, it is a new target again
  context.physics.lineOfSight = () => false;
  run(BOT_PACE.regain + 0.8);
  context.physics.lineOfSight = sight;
  run(0.5);
  assert.ok(shooter.hunt.target === mark);
  assert.ok(shooter.hunt.lost.body === mark);
});

test("a bot hit from behind turns on whoever did it, and gunfire in earshot makes it look up", async () => {
  const { context, body, move, run, rules } = await game({}, botTeams);
  move("hounds0", 0); move("alpha0", -40); move("hounds1", 150); move("hounds2", 154); move("alpha1", 165); move("alpha2", 230);
  const bot = body("hounds0"), rival = body("alpha0");
  bot.yaw = Math.PI / 2; // facing +X: the rival is 40 m behind it
  bot.hunt.thinkAt = bot.hunt.beatAt = rules.state.time + 30;
  rival.hunt.thinkAt = rival.hunt.beatAt = rules.state.time + 30;
  run(0.3);
  assert.ok(bot.hunt.target === null, "nothing has happened: it is not looking that way");
  const before = bot.hunt.thinkAt;
  bot.damage(5, bot.pos.clone(), new Vector3(1, 0, 0), "body", rival);
  assert.ok(bot.hunt.thinkAt < rules.state.time + 0.2 && bot.hunt.thinkAt < before, "the hit wakes it");
  run(0.25);
  assert.ok(bot.hunt.target === rival, "and it has turned on the one who hit it");

  // gunfire: a rival shoots somebody else, 40 m behind a bot with nobody in sight
  const other = body("hounds1"), shooter = body("alpha1");
  move("hounds1", 300); move("alpha1", 260);
  other.yaw = Math.PI / 2;
  other.hunt.target = null;
  other.hunt.thinkAt = other.hunt.beatAt = rules.state.time + 30;
  shooter.hunt.thinkAt = shooter.hunt.beatAt = rules.state.time + 30;
  context.events.emit("enemy:fire", { enemy: shooter, pos: shooter.pos.clone(), dir: new Vector3(0, 0, 1), type: "hound" });
  assert.ok(other.hunt.thinkAt < rules.state.time + 0.4, "the shot is heard");
  const woke = other.hunt.thinkAt;
  other.hunt.thinkAt = rules.state.time + 30;
  context.events.emit("enemy:fire", { enemy: shooter, pos: shooter.pos.clone(), dir: new Vector3(0, 0, 1), type: "hound" });
  assert.equal(other.hunt.thinkAt, rules.state.time + 30, "one wake per burst of fire, not one per round");
  other.hunt.thinkAt = woke;
  run(0.5);
  assert.ok(other.hunt.target === shooter, "and whoever fired is noticed, wherever the bot was facing");
});

test("a bot somebody is on does not stand still with a syringe", async () => {
  const { body, move, run, rules, context } = await game();
  move("hounds0", -95); move("hounds1", -90, 6); move("hounds2", -88, -6); move("player", 300); move("alpha1", 310); move("alpha2", 306);
  const point = body("hounds0");
  point.hp = point.maxHp * 0.5;
  const doses = point.medical.length;
  assert.ok(doses > 0);
  run(1);
  assert.ok(point.hunt.healUntil > rules.state.time, "left alone it starts on its medicine");
  // a human's sight comes onto it, 40 m off with nothing in between
  move("player", -55);
  context.player.yaw = Math.PI / 2; // looking down -X, at the bot
  context.player.pitch = 0;
  point.hunt.thinkAt = point.hunt.beatAt = rules.state.time + 30; // (so that only the sight on it can be what stops the medicine)
  run(0.1);
  assert.equal(point.hunt.healUntil, null, "the medicine is dropped");
  assert.ok(point.hunt.thinkAt < rules.state.time + 0.2, "and it thinks at once");
  assert.equal(point.medical.length, doses, "nothing was used");
  // looked away: it goes back to it
  context.player.yaw = -Math.PI / 2;
  move("player", 300);
  run(8);
  assert.ok(point.medical.length < doses, `left alone again it heals (${point.hp})`);
});

test("a squad out of time leaves with what it has: it starts its beacon, fights what comes down on it from inside the ring, and is gone at the end", async () => {
  const { rules, body, move, run, roster, log } = await game({}, botTeams);
  for (const id of ["alpha0", "alpha1", "alpha2"]) move(id, -900, 500);
  ["hounds0", "hounds1", "hounds2"].forEach((id, i) => move(id, 116 + i * 3));
  rules.eliteKilled({ site: "elite-N1", by: "hounds0", pos: v(116) });
  rules.update(1.2, { hounds0: { interact: true } });
  assert.equal(rules.earned("hounds"), true);
  rules.state.deadline = rules.state.time + 25; // too late to take the core anywhere
  run(5);
  assert.ok(rules.view("hounds").beacon, "started without a word from anybody");
  const drop = roster.members(GARRISON).filter((entry) => entry.id.startsWith("drop-1"));
  assert.equal(drop.length, BOUNTY.extraction.drop.squad.length);
  assert.equal(drop[0].body.title, BOUNTY.extraction.drop.name);
  assert.ok(drop.every(({ body }) => !body.hang?.asleep), "awake from the start");
  assert.equal(rules.state.cores.length, 1, "and none of them has a time core");
  assert.equal(body("hounds1").hunt.plan, "guard");
  // (how that fight goes is not the point here)
  for (const { body: guard } of drop) guard.damage(99999, guard.pos, null, "body", body("hounds0"));
  run(BOUNTY.extraction.seconds);
  assert.ok(log.some((event) => event.type === "beacon:closed" && event.who.length));
  run(BOUNTY.extraction.lift.seconds);
  const gone = ["hounds0", "hounds1", "hounds2"].filter((id) => rules.statusOf(id) === "gone");
  assert.ok(gone.length);
  for (const id of gone) assert.equal(body(id).active, false, `${id} has left the world`);
  assert.equal(rules.outcome("hounds").result, "partial");
});

test("with the Boss dead its core goes out by a beacon nothing comes down on", async () => {
  const { rules, move, run, roster } = await game({}, botTeams);
  for (const id of ["alpha0", "alpha1", "alpha2"]) move(id, -900, 500);
  bossDies(rules, "hounds0", v(116));
  ["hounds0", "hounds1", "hounds2"].forEach((id, i) => move(id, 116 + i * 3));
  rules.update(1.6, { hounds0: { interact: true } });
  run(5);
  assert.ok(rules.view("hounds").beacon);
  assert.equal(roster.members(GARRISON).filter((entry) => entry.id.startsWith("drop-")).length, 0);
  run(BOUNTY.extraction.seconds);
  assert.equal(rules.outcome("hounds").result, "full");
});
