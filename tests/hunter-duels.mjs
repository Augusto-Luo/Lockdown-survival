// node tests/hunter-duels.mjs [trials per pairing] [near|far] [seed] [hz]
// Real raid controllers, campus muzzles and hit capsules on a flat range. An absent,
// non-firing human beside the companion keeps both units in the detailed simulation.
import { arena, startMatch, v } from "./bounty-arena.mjs";
import { BOUNTY } from "../src/match/bounty-config.js";

const [trials = "40", mode = "near", first = "1", hz = "20"] = process.argv.slice(2);
if (!["near", "far"].includes(mode) || !Number.isInteger(+trials) || +trials < 1 ||
    !Number.isInteger(+first) || !Number.isInteger(+hz) || +hz < 20) {
  throw new Error("Expected: trials >= 1, near|far, integer seed, integer Hz >= 20");
}
const near = mode === "near";
const roles = Object.keys(BOUNTY.archetypes);
const grades = ["scav", "raider", "heavy", "guard", "elite", "boss"];
const rows = Object.fromEntries(grades.map(grade => [grade, { wins: 0, draws: 0, time: 0 }]));
const at = v(0), up = v(0, 1);
const sites = {
  lair: { pos: at, zone: "UG", label: "巢穴" },
  elites: [{ id: "elite-N1", zone: "N1", pos: at, perk: "swift", key: true, label: "据点" }],
  gates: [{ id: "UG01", pos: v(100), label: "闸门" }],
  extractions: [{ id: "exit-alpha", team: "alpha", pos: v(-100), label: "撤离" }],
};
const team = { id: "alpha", start: { pos: v(-65), yaw: 0 } };
const percent = (n, total) => (100 * n / total).toFixed(1) + "%";
for (let i = 0; i < +trials; i++) {
  const ctx = await arena([at], +first + i, true);
  ctx.player.absent = true;
  ctx.physics.raycast = (origin, dir, max) => {
    if (dir.y >= 0 || origin.y > -dir.y * max) return null;
    const dist = -origin.y / dir.y;
    return { dist, normal: up, point: origin.clone().addScaledVector(dir, dist) };
  };
  for (const grade of grades) for (const slot of roles) {
    const patrol = ["scav", "raider", "heavy"].includes(grade);
    const config = { ...BOUNTY, protectSeconds: 0, garrison: { ...BOUNTY.garrison,
      eliteSquad: patrol || grade === "boss" ? [] : [grade], bossSquad: grade === "boss" ? [grade] : [],
      patrols: Number(patrol), patrolMix: [[grade, 1]] } };
    team.members = [{ id: "bot", slot, name: slot }];
    if (near) team.members.unshift({ id: "player", slot: "player" });
    const { step, roster, rules, bots } = startMatch(ctx, { teams: [team], sites: { ...sites, elites: patrol ? [] : sites.elites } }, config);
    const bot = roster.get("bot").body, foe = roster.members("garrison")[0].body;
    if (!bot.human || !foe.human) throw new Error("Missing campus rigs");
    if (grade === "guard") foe.squadRole = "guard";
    const distance = [6, 12, 18, 24][i % 4], yaw = ctx.rng() * Math.PI * 2;
    bot.pos.set(-Math.sin(yaw) * distance, 0, -Math.cos(yaw) * distance);
    bot.yaw = yaw;
    foe.pos.copy(at);
    foe.yaw = yaw + Math.PI;
    ctx.player.pos.copy(bot.pos).add(v(Math.cos(yaw) * 8, 0, -Math.sin(yaw) * 8));
    for (const body of [ctx.player, bot, foe]) body.eye.copy(body.pos).y += 1.6;
    const row = rows[grade];
    while (bot.alive && !bot.downed && foe.alive && !rules.state.over && rules.state.time < (near ? 45 : 240)) step(1 / +hz);
    const win = !foe.alive && bot.alive && !bot.downed;
    row.wins += +win;
    row[slot] = (row[slot] || 0) + +win;
    row.draws += +(foe.alive && bot.alive && !bot.downed);
    row.time += rules.state.time;
    ctx.throwables.reset();
    bots.reset();
  }
}
const n = +trials * roles.length;
console.log(mode, hz + " Hz,", n, "duels per grade");
console.table(Object.fromEntries(grades.map(grade => {
  const row = rows[grade];
  return [grade, { ...Object.fromEntries(roles.map(role => [role, percent(row[role], +trials)])),
    wins: row.wins, draws: row.draws, rate: percent(row.wins, n), seconds: (row.time / n).toFixed(1) }];
})));
console.log("Below elite:", percent(grades.slice(0, 4).reduce((sum, grade) => sum + rows[grade].wins, 0), n * 4));
